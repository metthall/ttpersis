/**
 * Sunucu çıktılarının VERİSİ (PDF/Excel/XML'in içeriği): bordro dökümü, ücret pusulası, icmal (SGK / muhtasar / maliyet),
 * banka listesi, çıkış dökümü ve beyannameler. Bordro dökümü, pusula ve çıkış dökümü PDF'i masaüstüyle AYNI HTML şablonlarından
 * (`@bordro/db/cikti-sablon`) basılır; Excel, icmal ve banka listesinde yalnız veri hazırlanır, biçimlendirmeyi Python işçisi yapar.
 * Beyanname hesabı `@bordro/db/beyanname-saf` ile masaüstüyle AYNI koddur (iki yolun çıktısı aynıdır).
 */
import type { Sorgulayici } from "@bordro/db-pg";
import { aphbVerisiG, aphbXml, iso88599, muhsgkVerisiG, muhsgkXmlG, type BeyannameGirdisi, type PersonelEk } from "@bordro/db/beyanname-saf";
import { cikisDokumuHtml, type CikisBilgi } from "@bordro/db/cikti-cikis";
import { antet, izinleriGrupla, type CiktiIzin, type CiktiPersonel, type CiktiVerisi } from "@bordro/db/cikti-ortak";
import { bordroTasarimHtml, ucretPusulalariHtml } from "@bordro/db/cikti-sablon";
import type { BordroCiktiTasarimi } from "@bordro/db/tipler";
import { D } from "@bordro/motor";
import { HttpHatasi } from "../kimlik.js";
import { markaYukle } from "../rpc/marka.js";
import { CIKISLAR_PG } from "@bordro/db/tazminat-saf";
import { cikisGetir } from "../bordro/cikis.js";
import { bordroGetir, tanimlar, type BordroCikti, type SatirCikti } from "../bordro/servis.js";
import { kurallariOku } from "../rpc/mesai.js";

export const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

export type CiktiTuru = "dokum" | "pusula" | "icmal-sgk" | "icmal-muhtasar" | "icmal-maliyet" | "banka" | "cikis" | "aphb-xml" | "muhsgk-xml";

/** Her tür için gereken izinler (rol izni + alan izni). Firma yetkisi ayrıca denetlenir. */
export const TUR_IZINLERI: Record<CiktiTuru, { bicimler: Array<"pdf" | "xlsx" | "xml">; izinler: string[] }> = {
  dokum: { bicimler: ["pdf", "xlsx"], izinler: ["cikti.dokum", "bordro.oku", "rapor.oku", "alan.ucret"] },
  pusula: { bicimler: ["pdf"], izinler: ["cikti.pusula", "bordro.oku", "rapor.oku", "alan.ucret"] },
  "icmal-sgk": { bicimler: ["pdf", "xlsx"], izinler: ["cikti.icmal", "bordro.oku", "rapor.oku", "alan.ucret"] },
  "icmal-muhtasar": { bicimler: ["pdf", "xlsx"], izinler: ["cikti.icmal", "bordro.oku", "rapor.oku", "alan.ucret"] },
  "icmal-maliyet": { bicimler: ["pdf", "xlsx"], izinler: ["cikti.icmal", "bordro.oku", "rapor.oku", "alan.ucret"] },
  banka: { bicimler: ["pdf", "xlsx"], izinler: ["cikti.banka", "bordro.oku", "rapor.oku", "alan.ucret", "alan.iban"] },
  cikis: { bicimler: ["pdf"], izinler: ["cikti.cikis", "bordro.oku", "rapor.oku", "alan.ucret"] },
  "aphb-xml": { bicimler: ["xml"], izinler: ["cikti.beyanname", "bordro.oku", "rapor.oku", "alan.ucret", "alan.tc"] },
  "muhsgk-xml": { bicimler: ["xml"], izinler: ["cikti.beyanname", "bordro.oku", "rapor.oku", "alan.ucret", "alan.tc"] },
};

export interface CiktiSecenek {
  personelIdler?: number[]; subeId?: number; personelId?: number; tasarim?: BordroCiktiTasarimi;
  /** Çağıranın alan izinleri (istek anında `cikti:baslat` yazar); yoksa çıktıda "—" görünür. */
  tcGoster?: boolean; ibanGoster?: boolean;
}

export interface Uretilen {
  dosyaAdi: string;
  mime: string;
  taslak: boolean;
  /** Python'a verilecek belge (pdf/xlsx) — xml için null */
  belge: Record<string, unknown> | null;
  /** PDF şablonu (varsa `belge` yerine bu basılır) */
  html?: string;
  /** XML türlerinde doğrudan bayt içeriği */
  bayt: Buffer | null;
  uyarilar: string[];
}

const dosyaGuvenli = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80);
const str = (v: unknown) => (v == null ? "0" : String(v));
const r = (s: SatirCikti) => (s.sonuc ?? {}) as Record<string, unknown>;
const topla = (satirlar: SatirCikti[], ...alanlar: string[]) => satirlar.reduce((t, s) => alanlar.reduce((z, a) => z.plus(str(r(s)[a])), t), D(0));
const gosterTarih = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");

interface FirmaSatiri { id: number; kod: string; unvan: string; adres: string | null; vergi_no: string | null; vergi_dairesi: string | null; vergi_dairesi_kodu: string | null; telefon: string | null; eposta: string | null }
interface SubeSatiri { id: number; kod: string; ad: string; sgk_sicil_no: string | null; isveren_istisna_orani: string }

async function firmaGetir(q: Sorgulayici, firmaId: number): Promise<FirmaSatiri> {
  const f = (await q.query<FirmaSatiri>("SELECT id, kod, unvan, adres, vergi_no, vergi_dairesi, vergi_dairesi_kodu, telefon, eposta FROM firma WHERE id = $1", [firmaId])).rows[0];
  if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  return f;
}
const subeler = async (q: Sorgulayici, firmaId: number) =>
  (await q.query<SubeSatiri>("SELECT id, kod, ad, sgk_sicil_no, isveren_istisna_orani FROM sube WHERE firma_id = $1 ORDER BY kod", [firmaId])).rows;

/** Beyanname girdisi (PostgreSQL): masaüstündeki `beyannameGirdisiSqlite` ile aynı alanlar. */
export async function beyannameGirdisi(q: Sorgulayici, firmaId: number, yil: number, ay: number, donem?: BordroCikti): Promise<BeyannameGirdisi> {
  const f = await firmaGetir(q, firmaId);
  const personel = (await q.query<PersonelEk>(
    "SELECT id, tc_kimlik_no, sgk_sicil_no, meslek_kodu, cikis_nedeni, kanun_no, ucret_tipi FROM personel WHERE firma_id = $1", [firmaId])).rows;
  const kd = (await q.query<{ t: string | null }>(
    `SELECT SUM(c.kidem_damga_kurus)::text t FROM ${CIKISLAR_PG} c JOIN personel p ON p.id = c.personel_id
      WHERE p.firma_id = $1 AND to_char(c.cikis_tarihi,'YYYY-MM') = $2`, [firmaId, `${yil}-${String(ay).padStart(2, "0")}`])).rows[0]?.t;
  return {
    firma: { unvan: f.unvan, adres: f.adres, vergi_no: f.vergi_no, vergi_dairesi_kodu: f.vergi_dairesi_kodu, telefon: f.telefon, eposta: f.eposta },
    donem: donem ?? await bordroGetir(q, firmaId, yil, ay),
    personel, subeler: await subeler(q, firmaId), kidemDamgaKurus: Number(kd ?? 0),
  };
}

/** Sayfa altlığı (firma altbilgisi + sayfa no) CSS sayfa kenarı kutularıyla: hem sunucudaki hem kullanıcının tarayıcısındaki baskıda çıkar. */
function sayfaAltligi(html: string, altBilgi: string): string {
  const metin = altBilgi.replace(/[\\"<>]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
  const stil = "font: 7px 'Segoe UI', Arial, sans-serif; color: #666;";
  return html.replace("</style>", `@page { @bottom-left { content: "${metin}"; ${stil} } @bottom-right { content: "Sayfa " counter(page) " / " counter(pages); ${stil} } }</style>`);
}

/** Bordro şablonlarının verisi: masaüstündeki `ciktiVerisi` ile aynı alanlar, yalnız verilen satırlar. */
async function sablonVerisi(q: Sorgulayici, f: FirmaSatiri, donem: BordroCikti, satirlar: SatirCikti[], sb: SubeSatiri[], sec: CiktiSecenek): Promise<CiktiVerisi> {
  const personel = (await q.query<CiktiPersonel>(
    `SELECT id, tc_kimlik_no, sgk_sicil_no, ise_giris, isten_cikis, gorev, iban, kanun_no, grup, engelli_derece
       FROM personel WHERE firma_id = $1 AND id = ANY($2::bigint[])`, [f.id, satirlar.map((s) => s.personelId)])).rows;
  const idler = personel.map((p) => p.id);
  const donemAdi = `${donem.yil}-${String(donem.ay).padStart(2, "0")}`;
  const izinler = (await q.query<CiktiIzin>(
    `SELECT personel_id, tur, to_char(baslangic,'YYYY-MM-DD') baslangic, to_char(bitis,'YYYY-MM-DD') bitis FROM personel_izni
      WHERE personel_id = ANY($1::bigint[]) AND baslangic < ($2::date + interval '1 month') AND bitis >= $2::date`, [idler, `${donemAdi}-01`])).rows;
  const onaylar = (await q.query<{ personel_id: number; fazla_dk: number; tatil_dk: number; tutar_kurus: number }>(
    "SELECT personel_id, fazla_dk, tatil_dk, tutar_kurus FROM mesai_onay WHERE personel_id = ANY($1::bigint[]) AND yil = $2 AND ay = $3", [idler, donem.yil, donem.ay])).rows;
  const kural = await kurallariOku(q as Parameters<typeof kurallariOku>[0]);
  const odemeler = await tanimlar<{ ad: string; net_mi: number }>(q, "odeme_tanimi", f.id, donemAdi);
  return {
    izinler: izinleriGrupla(izinler),
    mesaiOnaylari: new Map(onaylar.map((o) => [Number(o.personel_id), { fazlaDk: Number(o.fazla_dk), tatilDk: Number(o.tatil_dk), tutarKurus: Number(o.tutar_kurus) }])),
    mesaiYuzde: { fazla: kural.fazlaSaatYuzde, tatil: kural.resmiTatilYuzde },
    brutOdemeler: new Set([...odemeler.values()].filter((o) => Number(o.net_mi) === 0).map((o) => o.ad)),
    firma: f, subeler: new Map(sb.map((s) => [s.id, s])),
    personeller: new Map(personel.map((p) => [Number(p.id), { ...p, tc_kimlik_no: sec.tcGoster ? p.tc_kimlik_no : null, iban: sec.ibanGoster ? p.iban : null }])),
    donem: {
      ...donem, satirlar,
      // sunucu zamanı UTC döner; kâğıtta İstanbul saati görünür
      kilitZamani: donem.kilitZamani && new Date(donem.kilitZamani).toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }),
    },
    baslik: `${AYLAR[donem.ay - 1]} ${donem.yil}`, antet: antet(await markaYukle(q, f.id)),
  };
}

const kolon = (ad: string, tur: "metin" | "para" | "sayi" = "metin") => ({ ad, tur });

export async function uret(q: Sorgulayici, tur: CiktiTuru, firmaId: number, yil: number, ay: number, sec: CiktiSecenek, bicim = "pdf"): Promise<Uretilen> {
  const f = await firmaGetir(q, firmaId);
  const donemAdi = `${AYLAR[ay - 1]} ${yil}`;
  const ad = (on: string, uz: string) => `${on}_${dosyaGuvenli(f.kod)}_${yil}-${String(ay).padStart(2, "0")}.${uz}`;
  const uyarilar: string[] = [];

  // ---- beyannameler ----
  if (tur === "aphb-xml" || tur === "muhsgk-xml") {
    const g = await beyannameGirdisi(q, firmaId, yil, ay);
    const taslak = g.donem.durum !== "KİLİTLİ";
    if (tur === "muhsgk-xml") {
      let m: ReturnType<typeof muhsgkXmlG>;
      // eksik firma bilgisi gibi kullanıcının düzeltebileceği durumlar anlaşılır iletiyle döner
      try { m = muhsgkXmlG(g, firmaId, yil, ay); } catch (e) { throw new HttpHatasi(422, "gecersiz-girdi", (e as Error).message); }
      return { dosyaAdi: ad("MUHSGK", "xml"), mime: "application/xml; charset=iso-8859-9", taslak, belge: null, bayt: Buffer.from(iso88599(m.xml)), uyarilar: m.uyarilar };
    }
    const v = aphbVerisiG(g, firmaId, yil, ay);
    const hedef = v.subeler.find((s) => s.subeId === sec.subeId);
    if (!hedef) throw new HttpHatasi(422, "gecersiz-girdi", "Şube seçin (bu ayda bordrosu olan bir şube)");
    return { dosyaAdi: ad(`APHB_${dosyaGuvenli(hedef.subeKod)}`, "xml"), mime: "application/xml; charset=utf-8", taslak, belge: null, bayt: Buffer.from(aphbXml(v, hedef.subeId), "utf8"), uyarilar: [...v.uyarilar, ...hedef.uyarilar] };
  }

  // ---- çıkış dökümü ----
  if (tur === "cikis") {
    const h = await cikisGetir(q, Number(sec.personelId));
    if (!h) throw new HttpHatasi(404, "bulunamadi", "Bu personelin çıkış kaydı yok");
    const p = (await q.query<CikisBilgi["personel"] & { sube_id: number }>(
      "SELECT ad, soyad, tc_kimlik_no, ise_giris, gorev, tahakkuk_sekli, sube_id FROM personel WHERE id = $1", [Number(sec.personelId)])).rows[0]!;
    const sb = (await subeler(q, firmaId)).find((s) => s.id === Number(p.sube_id));
    const a = antet(await markaYukle(q, firmaId));
    return {
      dosyaAdi: `CikisDokumu_${dosyaGuvenli(f.kod)}_${sec.personelId}.pdf`, mime: "application/pdf", taslak: h.bordro?.durum !== "KİLİTLİ", bayt: null, belge: null, uyarilar: h.uyarilar,
      html: sayfaAltligi(cikisDokumuHtml(h, { firma: f, personel: { ...p, tc_kimlik_no: sec.tcGoster ? p.tc_kimlik_no : null }, sube: sb ? { kod: sb.kod, ad: sb.ad } : null }, a), a.altBilgi),
    };
  }

  // ---- bordro tabanlı çıktılar ----
  const donem = await bordroGetir(q, firmaId, yil, ay);
  const secim = (tur === "dokum" || tur === "pusula") && sec.personelIdler?.length ? new Set(sec.personelIdler) : null;
  const sat = donem.satirlar.filter((s) => s.sonuc && (!secim || secim.has(s.personelId)));
  if (!sat.length) throw new HttpHatasi(422, "gecersiz-girdi", secim ? "Seçilen personelin bu ayda hesaplanmış bordro satırı yok" : "Bu ayda hesaplanmış bordro satırı yok");
  const taslak = donem.durum !== "KİLİTLİ";
  const alt = `${f.unvan} — ${donemAdi}${taslak ? " (TASLAK)" : ""} · motor ${donem.motorSurumu} · parametre ${donem.parametreOzeti}`;
  const sb = await subeler(q, firmaId);
  const sube = (id: number) => sb.find((s) => s.id === id);
  const belge = (baslik: string, bolumler: unknown[], ek: Record<string, unknown> = {}): Uretilen["belge"] =>
    ({ baslik, altBaslik: alt, taslak, yatay: true, sayfaBol: false, notlar: donem.uyarilar.slice(0, 20), bolumler, ...ek });
  const dosya = (on: string): Pick<Uretilen, "dosyaAdi" | "mime" | "taslak" | "bayt" | "uyarilar"> =>
    ({ dosyaAdi: ad(secim ? `${on}_secili-${secim.size}-kisi` : on, "pdf"), mime: "application/pdf", taslak, bayt: null, uyarilar });

  if (tur === "pusula") {
    const v = await sablonVerisi(q, f, donem, sat, sb, sec);
    return { ...dosya("UcretPusulasi"), belge: null, html: sayfaAltligi(ucretPusulalariHtml(v), v.antet.altBilgi) };
  }

  if (tur === "dokum" && bicim === "pdf") {
    const v = await sablonVerisi(q, f, donem, sat, sb, sec);
    return { ...dosya("BordroDokumu"), belge: null, html: sayfaAltligi(bordroTasarimHtml(v, sec.tasarim).html, v.antet.altBilgi) };
  }

  if (tur === "dokum") {
    const bolumler = sb.map((s) => {
      const ss = sat.filter((x) => x.subeId === s.id);
      return { s, ss };
    }).filter((x) => x.ss.length).map(({ s, ss }) => ({
      baslik: `Şube ${s.kod} — ${s.ad}`, toplam: true,
      kolonlar: [kolon("Sicil", "sayi"), kolon("Ad Soyad"), kolon("Grup"), kolon("Gün", "sayi"), kolon("Aylık brüt", "para"), kolon("F.Mesai brüt", "para"), kolon("Diğer brüt", "para"), kolon("Brüt toplam", "para"),
        kolon("SGK+İşsizlik", "para"), kolon("GV matrahı", "para"), kolon("Ödenecek GV", "para"), kolon("Damga", "para"), kolon("Sair kesinti", "para"), kolon("Net ödenecek", "para")],
      satirlar: ss.map((x) => [x.personelId, `${x.ad} ${x.soyad}`, x.grup, x.puantaj.primGunu, str(r(x).aylikBrut), str(r(x).fazlaMesaiBrut), str(r(x).sairOdemeBrut), str(r(x).brutToplam),
        D(str(r(x).isciSgk)).plus(str(r(x).isciIssizlik)).toFixed(2), str(r(x).gvMatrahi), str(r(x).odenecekGv), str(r(x).damga), str(r(x).sairKesinti), str(r(x).netOdenecek)]),
    }));
    return { ...dosya("BordroDokumu"), belge: belge("Bordro dökümü", bolumler) };
  }

  if (tur === "icmal-sgk") {
    const g = await beyannameGirdisi(q, firmaId, yil, ay, donem);
    const m = muhsgkVerisiG(g, firmaId, yil, ay);
    return { ...dosya("Icmal_SGK"), uyarilar: m.uyarilar.slice(0, 30), belge: belge("SGK icmali", [
      { baslik: "Şube bazında SGK", toplam: true, kolonlar: [kolon("Şube"), kolon("Kişi", "sayi"), kolon("Gün", "sayi"), kolon("PEK", "para"), kolon("Toplam prim", "para"), kolon("İşveren istisnası", "para"), kolon("Ödenecek", "para")],
        satirlar: m.sgk.map((s) => [`${s.subeKod} ${s.subeAd}`, s.kisi, s.gun, s.pek, s.toplamPrim, s.istisna, s.odenecek]) },
      { baslik: "Mutabakat (bordro ↔ beyan)", toplam: false, kolonlar: [kolon("Kalem"), kolon("Bordro"), kolon("Beyan"), kolon("Fark")], satirlar: m.mutabakat.map((x) => [x.kalem, x.bordro, x.beyan, x.fark]) },
    ]) };
  }

  if (tur === "icmal-muhtasar") {
    const g = await beyannameGirdisi(q, firmaId, yil, ay, donem);
    const m = muhsgkVerisiG(g, firmaId, yil, ay);
    return { ...dosya("Icmal_Muhtasar"), uyarilar: m.uyarilar.slice(0, 30), belge: belge("Muhtasar icmali", [
      { baslik: "Gelir vergisi", toplam: false, kolonlar: [kolon("Kalem"), kolon("Tutar", "para")], satirlar: [
        ["Gayrisafi ücret", m.ucret.gayrisafi], ["GV matrahı", m.ucret.gvMatrahi], ["Hesaplanan GV", m.ucret.hesaplananGv], ["Asgari ücret istisnası", m.ucret.asgariIstisna], ["Ödenecek GV", m.ucret.odenecekGv]] },
      { baslik: "Damga vergisi", toplam: false, kolonlar: [kolon("Kalem"), kolon("Tutar", "para")], satirlar: [["Ücret damgası", m.damga.ucretDamgasi], ["Kıdem damgası", m.damga.kidemDamgasi], ["Toplam", m.damga.toplam]] },
      { baslik: "Çalışanlar", toplam: false, kolonlar: [kolon("Kalem"), kolon("Kişi", "sayi")], satirlar: [["Toplam", m.calisanlar.toplam], ["Asgari ücretli", m.calisanlar.asgariUcretli], ["Diğer", m.calisanlar.diger], ["SGK kapsam dışı", m.calisanlar.sgkKapsamDisi]] },
    ]) };
  }

  if (tur === "icmal-maliyet") {
    const satirlar = sb.map((s) => ({ s, ss: sat.filter((x) => x.subeId === s.id) })).filter((x) => x.ss.length).map(({ s, ss }) => {
      const brut = topla(ss, "brutToplam"), isv = topla(ss, "isverenSgk", "isverenIssizlik"), ist = topla(ss, "isverenIstisna");
      return [`${s.kod} ${s.ad}`, ss.length, brut.toFixed(2), isv.toFixed(2), ist.toFixed(2), brut.plus(isv).minus(ist).toFixed(2)];
    });
    return { ...dosya("Icmal_Maliyet"), belge: belge("Maliyet icmali", [
      { baslik: "Şube bazında işveren maliyeti", toplam: true, kolonlar: [kolon("Şube"), kolon("Kişi", "sayi"), kolon("Brüt", "para"), kolon("İşveren SGK+işsizlik", "para"), kolon("İşveren istisnası", "para"), kolon("Toplam maliyet", "para")], satirlar },
    ]) };
  }

  if (tur === "banka") {
    const ibanlar = new Map((await q.query<{ id: number; iban: string | null }>("SELECT id, iban FROM personel WHERE firma_id = $1", [firmaId])).rows.map((x) => [x.id, x.iban]));
    const bos = sat.filter((x) => !ibanlar.get(x.personelId)).length;
    if (bos) uyarilar.push(`${bos} kişinin IBAN bilgisi yok; listede boş görünür.`);
    const ss = sat.filter((x) => D(str(r(x).netOdenecek)).gt(0));
    return { ...dosya("BankaListesi"), uyarilar, belge: belge("Banka ödeme listesi (net ödenecek)", [
      { baslik: "Ödemeler", toplam: true, kolonlar: [kolon("Sicil", "sayi"), kolon("Ad Soyad"), kolon("IBAN"), kolon("Net ödenecek", "para")],
        satirlar: ss.map((x) => [x.personelId, `${x.ad} ${x.soyad}`, ibanlar.get(x.personelId) ?? "", str(r(x).netOdenecek)]) },
    ], { notlar: [...uyarilar, "Arabuluculuğa giren kişilerin ayrımı ve 2. ödeme ayrımı bu çıktıda uygulanmaz (AÇIK)."] }) };
  }

  throw new HttpHatasi(422, "gecersiz-girdi", "Bilinmeyen çıktı türü");
}

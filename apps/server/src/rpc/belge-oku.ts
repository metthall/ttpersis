/**
 * Belge Okuyucu (`belgeoku:*`): yüklenen ya da klasörden gelen belgeler, şablonlar, önizleme ve onay. Yapay zekâ kullanılmaz; dosya sunucudan çıkmaz.
 * Yazma yolları: ICE hedefleri `ice:denetle/uygula` ile aynı kurallardan geçer (hedefin izni, işlem öncesi yedek, dönem kilidi, denetim izi);
 * DIS hedefler denetlenmiş Excel olarak modülün kendi önizleme ekranına verilir; OZLUK dosyayı kişinin özlük belgelerine ekler.
 * İçerik TC ve ücret taşıyabilir: içerik gösteren her kanal `alan.tc` ve `alan.ucret` ister (yetki/kanal-izin.ts).
 */
import { createHash } from "node:crypto";
import { extname } from "node:path";
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { z } from "zod";
import { islem, type Sorgulayici } from "@bordro/db-pg";
import { OZLUK_TURLERI } from "@bordro/db/belge-saf";
import {
  AD_ALANI, BELGE_HEDEFLERI, belgeSatirlari, hedefTanimi, hucreMetni, sablonEksikleri, sablonUygula, SICIL_ALANI,
  type BelgeDenetimi, type BelgeDenetimSatiri, type BelgeDetayi, type BelgeHedef, type BelgeIcerigi, type BelgeOnaySonucu, type BelgeSablonTanimi, type BelgeSablonu, type BelgeSonucu, type GelenBelge, type HedefTanimi,
} from "@bordro/db/belge-okuyucu";
import { bosMu, hucreCoz, sade, tcKontrol, type AlanTanimi } from "@bordro/db/ice-alanlar";
import type { IceHucre, IceKaynak, IceSecim, IceTur } from "@bordro/db/tipler";
import { adiGizle, bekleyenleriDene, belgeTemizle, gelenEkle, yerlestir } from "../belge-oku/gelen.js";
import { denetimYaz } from "../denetim.js";
import { firmaErisimi, firmaSuzgeci, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { belgeKanallari } from "./belge.js";
import { iceKanallari, sakla } from "./ice.js";
import { yuklemeKimligi } from "./pdks.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const hedefT = z.enum(BELGE_HEDEFLERI.map((h) => h.kod) as [BelgeHedef, ...BelgeHedef[]]);
const yazi = z.string().trim().max(200);
const tanimT = z.object({
  hedef: hedefT, bicim: z.enum(["TABLO", "FORM"]), dosyaDeseni: yazi.nullable(), sayfa: yazi.nullable(), tanima: z.array(yazi).max(10), kayit: z.enum(["DOSYA", "SAYFA"]),
  alanlar: z.record(z.string().max(60), z.discriminatedUnion("yer", [
    z.object({ yer: z.literal("sutun"), baslik: z.string().max(300), sutun: z.number().int().min(0).max(1000) }).strict(),
    z.object({ yer: z.enum(["yan", "alt"]), etiket: yazi, sira: z.number().int().min(1).max(50).optional() }).strict(),
    z.object({ yer: z.literal("sabit"), deger: z.string().max(500) }).strict(),
  ])),
}).strict() as unknown as z.ZodType<BelgeSablonTanimi>;
const secenekT = z.object({ guncelle: z.boolean().optional(), adlaEslestir: z.boolean().optional(), satirFirma: z.record(z.string().max(12), idT).optional() }).strict();
type Secenek = z.infer<typeof secenekT>;

/* ---------------- Belge ---------------- */
interface Kayit { id: number; dosya_adi: string; durum: string; firma_id: number | null; yukleyen_id: number | null; sablon_id: number | null; okuma: BelgeIcerigi | null; tanim: BelgeSablonTanimi | null; sha256: string }
/** Klasörün firması olan belgeyi o firmaya yetkililer görür; firması olmayan belgeyi yalnız yükleyen ve tüm firmalara yetkili kullanıcı. */
const gorur = (k: Kimlik, b: { firma_id: number | null; yukleyen_id: number | null }): boolean =>
  k.tumFirmalar || Number(b.yukleyen_id) === k.kullaniciId || (b.firma_id !== null && firmaErisimi(k, Number(b.firma_id)));

/** Belgedeki alanların kendi ekranlarında istediği izinler (yetki/katalog.ts "Hassas alanlar"). Şablonu olmayan belgede ne olduğu bilinmez: AÇIK, docs/belge-okuyucu.md. */
const ALAN_IZNI: Array<[RegExp, string]> = [[/^(iban|banka_adi)$/, "alan.iban"], [/^(kan_grubu|engelli_derece)$/, "alan.saglik"], [/^(telefon|eposta|adres)$/, "alan.iletisim"], [/^(notlar|kara_liste_nedeni)$/, "alan.notlar"],
  [/^(dogum_tarihi|dogum_yeri|ana_adi|baba_adi)$/, "alan.dogum"], [/^(evli|cocuk_sayisi|cocuk_0_6_sayisi)$/, "alan.aile"]];
const HEDEF_IZNI: Partial<Record<BelgeHedef, string>> = { icra: "alan.icra", ozluk: "personel.oku", izin: "izin.oku", kisi: "kisi.oku", personel: "personel.oku" };
function icerikIzni(k: Kimlik, t: BelgeSablonTanimi): void {
  const gerek = [HEDEF_IZNI[t.hedef], ...(hedefTanimi(t.hedef).kisi || t.hedef === "kisi" || t.hedef === "personel" ? Object.keys(t.alanlar).map((a) => ALAN_IZNI.find(([x]) => x.test(a))?.[1]) : [])];
  const eksik = gerek.find((x) => x !== undefined && !izinVar(k, x));
  if (eksik) throw new HttpHatasi(403, "izin-yok", `Bu belgenin içini görmek için izniniz yok (${eksik})`, { izin: eksik });
}
async function getir(q: Sorgulayici, k: Kimlik, id: number, icerik = false): Promise<Kayit> {
  const b = (await q.query<Kayit>(`SELECT g.id, g.dosya_adi, g.durum, g.firma_id, g.yukleyen_id, g.sablon_id, g.okuma, g.sha256, s.tanim
    FROM belge_gelen g LEFT JOIN belge_okuma_sablonu s ON s.id = g.sablon_id WHERE g.id = $1`, [id])).rows[0];
  if (!b || !gorur(k, b)) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
  if (icerik && b.tanim) icerikIzni(k, b.tanim);
  return b;
}
const okumaGerek = (b: Kayit): BelgeIcerigi => { if (!b.okuma) throw new HttpHatasi(409, "icerik-yok", "Belgenin içeriği okunamadı ya da saklama süresi doldu; dosyayı yeniden yükleyin"); return b.okuma; };
function sonucGerek(b: Kayit): { t: BelgeSablonTanimi; h: HedefTanimi; s: BelgeSonucu } {
  if (!b.tanim) throw new HttpHatasi(409, "sablon-yok", "Bu belge için önce şablon seçin");
  const s = sablonUygula(okumaGerek(b), b.tanim, b.dosya_adi);
  if (s.neden) throw new HttpHatasi(409, "sablon-uymuyor", `Şablon bu belgeye uymuyor: ${s.neden}`);
  return { t: b.tanim, h: hedefTanimi(b.tanim.hedef), s };
}

const LISTE = `SELECT g.id, g.dosya_adi, g.boyut, v.ad AS kaynak, g.firma_id, g.durum, g.neden, g.ocr, g.sablon_id, s.ad AS sablon, s.hedef, g.satir_sayisi, g.sonuc, g.olusturma, g.islem_kullanici, g.islem_zaman
  FROM belge_gelen g LEFT JOIN belge_okuma_sablonu s ON s.id = g.sablon_id LEFT JOIN veri_kaynagi v ON v.id = g.kaynak_id
  WHERE ($1::bigint[] IS NULL OR g.firma_id = ANY($1) OR g.yukleyen_id = $2)`;
const iso = (d: unknown): string => new Date(d as string).toISOString();
const satir = (r: Record<string, unknown>): GelenBelge => ({
  id: Number(r.id), dosyaAdi: r.dosya_adi as string, boyut: Number(r.boyut), kaynak: r.kaynak as string | null, firmaId: r.firma_id === null ? null : Number(r.firma_id), durum: r.durum as GelenBelge["durum"], neden: r.neden as string | null,
  ocr: r.ocr === true, sablonId: r.sablon_id === null ? null : Number(r.sablon_id), sablon: r.sablon as string | null, hedef: r.hedef as BelgeHedef | null, satirSayisi: Number(r.satir_sayisi), sonuc: r.sonuc as string | null,
  olusturma: iso(r.olusturma), islemKullanici: r.islem_kullanici as string | null, islemZaman: r.islem_zaman === null ? null : iso(r.islem_zaman),
});
const birBelge = async (c: Ctx, id: number): Promise<GelenBelge> => satir((await c.db.query(`${LISTE} AND g.id = $3`, [firmaSuzgeci(c.kimlik!), c.kimlik!.kullaniciId, id])).rows[0]!);
const iz = (c: Ctx, tablo: string, kayitId: number, olay: string, yeni: unknown, islem: "EKLE" | "GÜNCELLE" | "SİL" = "GÜNCELLE") =>
  denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo, kayitId, islem, olay, yeni, ip: c.ip });
/** Belgeyi kapatır; durum ve denetim izi birlikte yazılır. */
const bitti = (c: Ctx, id: number, durum: "TAMAM" | "YOKSAYILDI", sonuc: string | null, olay: string, yeni: unknown) => islem(c.db, async (q) => {
  const r = await q.query("UPDATE belge_gelen SET durum = $2, sonuc = $3, islem_kullanici = $4, islem_zaman = now() WHERE id = $1 AND ($2 = 'TAMAM' OR durum <> 'TAMAM')", [id, durum, sonuc, c.kimlik!.kullaniciAdi]);
  if (!r.rowCount) throw new HttpHatasi(409, "belge-kapali", "Bu belge zaten aktarıldı");
  await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "belge_gelen", kayitId: id, islem: "GÜNCELLE", olay, yeni, ip: c.ip });
});

/* ---------------- Kişi bulma ---------------- */
interface Kart { id: number; kisiId: number | null; firmaId: number; firma: string; tc: string | null; sicil: string | null; ad: string; aktif: boolean }
interface Kisi { tc: string | null; kart: Kart | null; hata: string | null; uyari: string | null }
const sifirsiz = (s: string) => s.replace(/^0+(?=\d)/, "");
const adParcalari = (s: string) => sade(s).split(" ").filter(Boolean).sort().join(" ");

async function kisiBulucu(q: Sorgulayici, k: Kimlik, firmaId: number | null): Promise<(tc: IceHucre, sicil: IceHucre, ad: IceHucre) => Kisi> {
  const kartlar = (await q.query(
    "SELECT p.id, p.kisi_id, p.firma_id, f.kod AS firma, p.tc_kimlik_no, p.sicil_no, p.ad || ' ' || p.soyad AS ad, p.isten_cikis IS NULL AS aktif FROM personel p JOIN firma f ON f.id = p.firma_id WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1)) AND ($2::bigint IS NULL OR p.firma_id = $2) ORDER BY p.isten_cikis IS NULL DESC, p.ise_giris DESC, p.id",
    [firmaSuzgeci(k), firmaId])).rows.map((r): Kart => ({ id: Number(r.id), kisiId: r.kisi_id === null ? null : Number(r.kisi_id), firmaId: Number(r.firma_id), firma: r.firma, tc: r.tc_kimlik_no, sicil: r.sicil_no, ad: r.ad, aktif: r.aktif }));
  const grupla = (anahtar: (x: Kart) => string | null) => { const m = new Map<string, Kart[]>(); for (const x of kartlar) { const a = anahtar(x); if (a) m.set(a, [...(m.get(a) ?? []), x]); } return m; };
  const tcyle = grupla((x) => x.tc), sicille = grupla((x) => x.sicil?.trim() || null), sifirsizla = grupla((x) => (x.sicil?.trim() ? sifirsiz(x.sicil.trim()) : null));
  /** Aynı sicil birden çok kişide olabilir: önce çalışanlar arasında, sonra hepsinde tek kişi aranır. */
  const tekKisi = (l: Kart[]): Kart | null => { for (const g of [l.filter((x) => x.aktif), l]) if (g.length) return new Set(g.map((x) => x.tc ?? `#${x.id}`)).size === 1 ? g[0]! : null; return null; };
  return (tcHam, sicilHam, adHam) => {
    const tc = bosMu(tcHam) ? null : hucreMetni(tcHam).replace(/\D/g, ""), sicil = bosMu(sicilHam) ? null : hucreMetni(sicilHam).trim();
    const yok = (hata: string): Kisi => ({ tc: null, kart: null, hata, uyari: null });
    if (tc !== null && !tcKontrol(tc)) return yok(`TC kimlik no «${hucreMetni(tcHam)}» geçersiz`);
    let kart: Kart | null = tc === null ? null : (tcyle.get(tc)?.[0] ?? null);
    if (sicil !== null) {
      const l = sicille.get(sicil) ?? sifirsizla.get(sifirsiz(sicil)) ?? [], s = tekKisi(l);
      if (tc === null) {
        if (!l.length) return yok(`Sicil no «${sicil}» ile personel bulunamadı`);
        if (!s) return yok(`Sicil no «${sicil}» birden çok kişide var; belgede TC gerekli`);
        kart = s;
      } else if (kart && l.length && !l.some((x) => x.tc === tc)) return yok("TC ile sicil no farklı kişileri gösteriyor");
    }
    if (tc === null && sicil === null) return yok("Belgede TC kimlik no ve sicil no boş");
    if (kart && !kart.tc) return yok(`${kart.ad} kartında TC kimlik no yok`);
    const ad = bosMu(adHam) ? null : hucreMetni(adHam);
    return { tc: tc ?? kart?.tc ?? null, kart, hata: null, uyari: ad && kart && adParcalari(ad) !== adParcalari(kart.ad) ? `Belgedeki ad «${ad.trim()}», kayıttaki ad ${kart.ad}` : null };
  };
}

/* ---------------- Denetim ---------------- */
const goster = (a: AlanTanimi, v: string | number): string => {
  if (a.tip === "tarih") return String(v).split("-").reverse().join(".");
  if (a.tip === "donem") return String(v).split("-").reverse().join(".");
  if (a.tip === "tutar") return (Number(v) / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return a.tip === "sayi" || a.tip === "saat" || a.tip === "oran" ? String(v).replace(".", ",") : String(v);
};
type Cozulen = BelgeDenetimSatiri & { v: Record<string, string | number>; kart: Kart | null };

/** DIS ve OZLUK hedefleri: alan tipleri ve kişi burada denetlenir. */
async function satirlariCoz(c: Ctx, h: HedefTanimi, s: BelgeSonucu, firmaId: number | null): Promise<Cozulen[]> {
  const bul = h.kisi ? await kisiBulucu(c.db, c.kimlik!, firmaId) : null, al = (x: BelgeSonucu["satirlar"][number], alan: string): IceHucre => x.h[s.alanlar.indexOf(alan)] ?? null;
  return s.satirlar.map((x) => {
    const r: Cozulen = { id: x.no, yer: x.yer, durum: "YENİ", tc: "", kisi: "", ozet: "", degerler: {}, hatalar: [], uyarilar: [], kontrol: x.supheli.length > 0, v: {}, kart: null };
    if (x.supheli.length) r.uyarilar.push(`Emin olunamadı, belgenin aslıyla karşılaştırın: ${x.supheli.map((a) => h.alanlar.find((y) => y.alan === a)?.ad ?? a).join(", ")}`);
    const k = bul?.(al(x, "tc"), al(x, SICIL_ALANI), al(x, AD_ALANI));
    if (k) {
      if (k.hata) r.hatalar.push(k.hata); else if (!k.kart) r.hatalar.push("Bu TC ile personel bulunamadı");
      if (k.uyari) { r.uyarilar.push(k.uyari); r.kontrol = true; }
      r.kart = k.kart; r.tc = k.tc ?? ""; r.kisi = k.kart?.ad ?? "";
      if (k.kart) { r.firma = k.kart.firma; if (k.kart.kisiId) r.kisiId = k.kart.kisiId; }
    }
    for (const a of h.alanlar) {
      const deger = al(x, a.alan);
      if (!s.alanlar.includes(a.alan)) continue;
      if (bosMu(deger)) { if (a.zorunlu === true) r.hatalar.push(`${a.ad} boş`); continue; }
      if (bul && (a.alan === "tc" || a.alan === SICIL_ALANI || a.alan === AD_ALANI)) { r.degerler[a.alan] = hucreMetni(deger); if (a.alan === SICIL_ALANI) r.v[a.alan] = hucreMetni(deger); continue; }
      const coz = hucreCoz(a, deger);
      if (coz.tamam) { r.v[a.alan] = coz.deger; r.degerler[a.alan] = goster(a, coz.deger); if (coz.uyari) r.uyarilar.push(`${a.ad}: ${coz.uyari}`); }
      else { r.degerler[a.alan] = hucreMetni(deger); r.hatalar.push(`${a.ad} «${hucreMetni(deger)}»: ${coz.hata}`); }
    }
    if (bul && r.tc) r.v.tc = r.tc;
    if (r.hatalar.length) { r.durum = "HATA"; r.ozet = "Alınmayacak"; } else r.ozet = h.yol === "OZLUK" ? `Özlüğe eklenecek: ${r.v.tur as string}` : "Uygun";
    return r;
  });
}

/** ICE hedefi: şablonun alanlarını başlık yapıp mevcut Excel aktarımının denetimine verir. */
async function iceHazirla(c: Ctx, id: number, dosya: string, h: HedefTanimi, s: BelgeSonucu, firmaId: number | null, o: Secenek) {
  const alanlar = s.alanlar.filter((a) => !a.startsWith("_") && !(h.kisi && a === "tc")), kisiler = new Map<number, Kisi>();
  const bul = h.kisi ? await kisiBulucu(c.db, c.kimlik!, firmaId) : null, yer = (a: string) => s.alanlar.indexOf(a);
  const satirlar = s.satirlar.map((x) => {
    const deger = alanlar.map((a) => x.h[yer(a)] ?? null);
    if (!bul) return { no: x.no, h: deger };
    const k = bul(x.h[yer("tc")] ?? null, x.h[yer(SICIL_ALANI)] ?? null, x.h[yer(AD_ALANI)] ?? null);
    kisiler.set(x.no, k);
    return { no: x.no, h: [k.tc, ...deger] };
  });
  const basliklar = bul ? ["tc", ...alanlar] : alanlar;
  const kaynak: IceKaynak = { dosya, sayfalar: ["Belge"], sayfa: "Belge", baslikSatiri: 1, basliklar, satirlar };
  const secim: IceSecim = { tur: h.kod as IceTur, eslesme: Object.fromEntries(basliklar.map((a, i) => [a, { sutun: i }])), guncelle: o.guncelle ?? false, adlaEslestir: o.adlaEslestir ?? false, satirFirma: o.satirFirma as Record<number, number> | undefined };
  const anahtar = `belge:${id}`;
  sakla(c.kimlik!.kullaniciId, anahtar, kaynak);
  return { anahtar, secim, kisiler };
}

async function denetle(c: Ctx, b: Kayit, firmaId: number | null, o: Secenek): Promise<BelgeDenetimi> {
  const d = await denetimSatirlari(c, b, firmaId, o);
  return { ...d, iz: createHash("sha256").update(JSON.stringify([b.tanim, firmaId, d.satirlar])).digest("hex").slice(0, 32) };
}
async function denetimSatirlari(c: Ctx, b: Kayit, firmaId: number | null, o: Secenek): Promise<Omit<BelgeDenetimi, "iz">> {
  const { h, s } = sonucGerek(b), alanlar = h.alanlar.filter((a) => s.alanlar.includes(a.alan)).map((a) => ({ alan: a.alan, ad: a.ad })), ortak = { alanlar, atlanan: s.atlanan, ocr: s.ocr, yol: h.yol };
  if (h.yol !== "ICE") return { ...ortak, genelHatalar: [], satirlar: (await satirlariCoz(c, h, s, firmaId)).map(({ v: _v, kart: _k, ...x }) => x) };
  const { anahtar, secim, kisiler } = await iceHazirla(c, Number(b.id), b.dosya_adi, h, s, firmaId, o);
  const d = await iceKanallari.denetle(c, [firmaId, anahtar, secim]), kaynakSatiri = new Map(s.satirlar.map((x) => [x.no, x]));
  return { ...ortak, genelHatalar: d.genelHatalar, satirlar: d.satirlar.map((x): BelgeDenetimSatiri => {
    const l = x.satirlar.map((no) => kaynakSatiri.get(no)!).filter(Boolean), k = x.satirlar.map((no) => kisiler.get(no)).filter((y): y is Kisi => !!y);
    const supheli = [...new Set(l.flatMap((y) => y.supheli))], kisiHatasi = k.flatMap((y) => (y.hata ? [y.hata] : [])), kisiUyarisi = [...new Set(k.flatMap((y) => (y.uyari ? [y.uyari] : [])))];
    const degerler: Record<string, string> = { ...x.degerler };
    for (const a of [SICIL_ALANI, AD_ALANI]) if (s.alanlar.includes(a) && l[0]) degerler[a] = hucreMetni(l[0].h[s.alanlar.indexOf(a)] ?? null);
    return {
      id: x.id, yer: l.map((y) => y.yer).join(", "), durum: x.durum, tc: x.tc, kisi: x.kisi || (k[0]?.kart?.ad ?? ""), ...(x.firma ? { firma: x.firma } : {}), ...(x.firmaAdaylari ? { firmaAdaylari: x.firmaAdaylari } : {}), ozet: x.ozet, degerler,
      // Kişi bulunamadıysa TC boş gider; asıl neden onun yerine gösterilir
      hatalar: kisiHatasi.length ? [...kisiHatasi, ...x.hatalar.filter((y) => !/^TC kimlik no boş|^Firma belirsiz/.test(y))] : x.hatalar,
      uyarilar: [...kisiUyarisi, ...(supheli.length ? [`Emin olunamadı, belgenin aslıyla karşılaştırın: ${supheli.map((a) => h.alanlar.find((y) => y.alan === a)?.ad ?? a).join(", ")}`] : []), ...x.uyarilar],
      kontrol: supheli.length > 0 || kisiUyarisi.length > 0,
    };
  }) };
}

/** Denetlenen satırları modülün kendi içe aktarma ekranının beklediği başlıklarla Excel'e yazar. */
async function excelYaz(h: HedefTanimi, satirlar: Cozulen[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(h.sayfa ?? "Veri");
  const alanlar = Object.keys(h.basliklar!).filter((a) => h.alanlar.find((x) => x.alan === a)?.zorunlu === true || satirlar.some((s) => s.v[a] !== undefined));
  ws.addRow(alanlar.map((a) => h.basliklar![a]!));
  for (const s of satirlar) {
    const r = ws.addRow(alanlar.map((a) => {
      const v = s.v[a], tip = h.alanlar.find((x) => x.alan === a)?.tip;
      return v === undefined ? null : tip === "tarih" ? new Date(`${v}T00:00:00Z`) : tip === "tutar" ? Number(v) / 100 : tip === "sayi" ? Number(v) : tip === "donem" ? goster({ tip } as AlanTanimi, v) : v;
    }));
    alanlar.forEach((a, i) => { r.getCell(i + 1).numFmt = h.alanlar.find((x) => x.alan === a)?.tip === "tarih" ? "dd.mm.yyyy" : h.alanlar.find((x) => x.alan === a)?.tip === "tutar" ? "#,##0.00" : typeof r.getCell(i + 1).value === "string" ? "@" : "General"; });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ---------------- Kanallar ---------------- */
const TUR: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", csv: "text/csv", txt: "text/plain" };
const EN_COK_SATIR = 400, EN_COK_ONIZLEME = 50;
const kirp = (m: string) => (m.length > 200 ? `${m.slice(0, 199)}…` : m);

export const belgeOkuKanallari = {
  /** `biten`: aktarılan ve yok sayılanlar; aksi halde bekleyenler. */
  async liste(c: Ctx, a: unknown[]): Promise<GelenBelge[]> {
    const [biten] = dogrula(z.tuple([z.boolean()]), a), k = c.kimlik!;
    await belgeTemizle(c.db);
    return (await c.db.query(`${LISTE} AND (g.durum IN ('TAMAM','YOKSAYILDI')) = $3 ORDER BY g.id DESC LIMIT 500`, [firmaSuzgeci(k), k.kullaniciId, biten])).rows.map(satir).map((b) => (izinVar(k, "alan.tc") ? b : { ...b, dosyaAdi: adiGizle(b.dosyaAdi) }));
  },

  /** Elle yüklenen dosya; `hedef` verilirse ("Dosyadan al" düğmesi) yalnız o hedefin şablonları denenir. */
  async yukle(c: Ctx, a: unknown[]): Promise<GelenBelge> {
    const [yol, hedef] = dogrula(z.tuple([z.string(), hedefT.nullable()]), a), k = c.kimlik!;
    const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "belgeOku");
    try {
      const r = (await gelenEkle(c.db, c.isci, { dosyaAdi: g.dosyaAdi, icerik: await readFile(g.yol), kaynakId: null, firmaId: null, yukleyenId: k.kullaniciId, hedef }))!;
      await iz(c, "belge_gelen", r.id, "BELGE_YUKLENDI", { durum: r.durum, uzanti: extname(g.dosyaAdi).slice(1).toLowerCase() }, "EKLE");
      return await birBelge(c, r.id);
    } finally { await g.bitir(); }
  },

  async icerik(c: Ctx, a: unknown[]): Promise<BelgeDetayi> {
    const [id] = dogrula(z.tuple([idT]), a), b = await getir(c.db, c.kimlik!, id, true), o = okumaGerek(b), satirlar = belgeSatirlari(o);
    const once = (await c.db.query("SELECT max(islem_zaman) AS z FROM belge_gelen WHERE sha256 = $1 AND id <> $2 AND durum = 'TAMAM'", [b.sha256, id])).rows[0]?.z;
    return {
      ...await birBelge(c, id), oncekiAktarim: once ? iso(once) : null,
      sayfalar: o.sayfalar.map((s, i) => {
        const l = satirlar.filter((x) => x.sayfa === i);
        return { ad: s.ad, tur: s.tur, ocr: s.tur === "METIN" && s.ocr === true, toplam: l.length,
          satirlar: l.slice(0, EN_COK_SATIR).map((x) => ({ no: x.no, p: x.parcalar.map((p) => ({ m: kirp(p.m), x0: p.x0, x1: p.x1, ...(s.tur === "TABLO" ? { sutun: Math.round(p.x0 / 100) } : {}), ...(p.g !== undefined ? { g: p.g } : {}) })) })) };
      }),
    };
  },

  /** Kaydedilmemiş şablonu belgede dener; hiçbir şey yazmaz. */
  async sablonDene(c: Ctx, a: unknown[]): Promise<BelgeSonucu & { eksikler: string[]; toplam: number }> {
    const [id, t] = dogrula(z.tuple([idT, tanimT]), a), b = await getir(c.db, c.kimlik!, id), eksikler = sablonEksikleri(t);
    const s = sablonUygula(okumaGerek(b), t, b.dosya_adi);
    return { ...s, satirlar: s.satirlar.slice(0, EN_COK_ONIZLEME), atlanan: s.atlanan.slice(0, EN_COK_ONIZLEME), eksikler, toplam: s.satirlar.length };
  },

  async sablonlar(c: Ctx): Promise<BelgeSablonu[]> {
    return (await c.db.query("SELECT id, ad, tanim, aktif, olusturan, guncelleme FROM belge_okuma_sablonu ORDER BY lower(ad)")).rows.map((r) => ({ id: Number(r.id), ad: r.ad, tanim: r.tanim, aktif: r.aktif, olusturan: r.olusturan, guncelleme: iso(r.guncelleme) }));
  },
  /** Kaydeder ve "elle bak" bekleyen belgeleri yeniden dener. */
  async sablonKaydet(c: Ctx, a: unknown[]): Promise<{ id: number; eslesen: number }> {
    const [d] = dogrula(z.tuple([z.object({ id: idT.nullable(), ad: z.string().trim().min(2).max(80), tanim: tanimT, aktif: z.boolean() }).strict()]), a), e = sablonEksikleri(d.tanim);
    if (e.length) throw hata422(e.join(" · "));
    const eski = d.id === null ? null : (await c.db.query("SELECT ad, tanim, aktif FROM belge_okuma_sablonu WHERE id = $1", [d.id])).rows[0];
    if (d.id !== null && !eski) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
    let id: number;
    try {
      id = Number((d.id === null
        ? await c.db.query("INSERT INTO belge_okuma_sablonu (ad, hedef, tanim, aktif, olusturan) VALUES ($1,$2,$3,$4,$5) RETURNING id", [d.ad, d.tanim.hedef, JSON.stringify(d.tanim), d.aktif, c.kimlik!.kullaniciAdi])
        : await c.db.query("UPDATE belge_okuma_sablonu SET ad = $2, hedef = $3, tanim = $4, aktif = $5, guncelleme = now() WHERE id = $1 RETURNING id", [d.id, d.ad, d.tanim.hedef, JSON.stringify(d.tanim), d.aktif])).rows[0]!.id);
    } catch (x) { if ((x as { code?: string }).code === "23505") throw new HttpHatasi(409, "ad-var", "Bu adda bir şablon var"); throw x; }
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "belge_okuma_sablonu", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", ...(eski ? { eski } : {}), yeni: { ad: d.ad, tanim: d.tanim, aktif: d.aktif }, ip: c.ip });
    if (eski) await yenidenYerlestir(c, id);
    return { id, eslesen: await bekleyenleriDene(c.db) };
  },
  async sablonSil(c: Ctx, a: unknown[]): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a), eski = (await c.db.query("SELECT ad, tanim, aktif FROM belge_okuma_sablonu WHERE id = $1", [id])).rows[0];
    if (!eski) return null;
    await c.db.query("UPDATE belge_gelen SET durum = 'ELLE_BAK', neden = 'Şablonu silindi', satir_sayisi = 0 WHERE sablon_id = $1 AND durum = 'HAZIR'", [id]);
    await c.db.query("DELETE FROM belge_okuma_sablonu WHERE id = $1", [id]);
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "belge_okuma_sablonu", kayitId: id, islem: "SİL", eski, ip: c.ip });
    return null;
  },

  /** Şablonu elle seçer; şablon belgeye uymuyorsa kabul edilmez. */
  async sec(c: Ctx, a: unknown[]): Promise<GelenBelge> {
    const [id, sablonId] = dogrula(z.tuple([idT, idT]), a), b = await getir(c.db, c.kimlik!, id);
    onayYok(b);
    if (b.durum === "TAMAM") throw new HttpHatasi(409, "belge-kapali", "Bu belge zaten aktarıldı; önce yeniden açın");
    const t = (await c.db.query<{ tanim: BelgeSablonTanimi }>("SELECT tanim FROM belge_okuma_sablonu WHERE id = $1", [sablonId])).rows[0];
    if (!t) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
    const s = sablonUygula(okumaGerek(b), t.tanim, b.dosya_adi);
    if (s.neden) throw hata422(`Şablon bu belgeye uymuyor: ${s.neden}`);
    await c.db.query("UPDATE belge_gelen SET durum = 'HAZIR', neden = NULL, sablon_id = $2, satir_sayisi = $3, islem_kullanici = NULL, islem_zaman = NULL, sonuc = NULL, bekleme_basi = CASE WHEN durum = 'YOKSAYILDI' THEN now() ELSE bekleme_basi END WHERE id = $1", [id, sablonId, s.satirlar.length]);
    await iz(c, "belge_gelen", id, "BELGE_SABLON_SECILDI", { sablonId });
    return birBelge(c, id);
  },

  async denetle(c: Ctx, a: unknown[]): Promise<BelgeDenetimi> {
    const [id, firmaId, o] = dogrula(z.tuple([idT, idT.nullable(), secenekT]), a), b = await getir(c.db, c.kimlik!, id, true);
    return denetle(c, b, firmaGerek(c.kimlik!, b, firmaId), o);
  },

  /** Onay: yalnız seçilen satırlar alınır. */
  async uygula(c: Ctx, a: unknown[]): Promise<BelgeOnaySonucu> {
    const b = await getir(c.db, c.kimlik!, dogrula(idT, a[0])), { sha256 } = b;
    onayYok(b);
    onaylanan.add(sha256);
    try { return await belgeUygula(c, a); } finally { onaylanan.delete(sha256); }
  },

  async yoksay(c: Ctx, a: unknown[]): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a), b = await getir(c.db, c.kimlik!, id);
    onayYok(b);
    await bitti(c, id, "YOKSAYILDI", null, "BELGE_YOKSAYILDI", { oncekiDurum: b.durum });
    return null;
  },
  /** Kapanmış belgeyi yeniden açar ya da bekleyen belgede şablonları yeniden dener. */
  async yenidenAc(c: Ctx, a: unknown[]): Promise<GelenBelge> {
    const [id] = dogrula(z.tuple([idT]), a), b = await getir(c.db, c.kimlik!, id), o = okumaGerek(b);
    onayYok(b);
    const uyar = b.tanim && !sablonUygula(o, b.tanim, b.dosya_adi).neden;
    const y = uyar ? { durum: "HAZIR", neden: null, sablonId: Number(b.sablon_id), satir: sablonUygula(o, b.tanim!, b.dosya_adi).satirlar.length }
      : yerlestir(o, (await c.db.query("SELECT id, ad, tanim FROM belge_okuma_sablonu WHERE aktif ORDER BY id")).rows.map((x) => ({ id: Number(x.id), ad: x.ad, tanim: x.tanim })), b.dosya_adi);
    await c.db.query("UPDATE belge_gelen SET durum = $2, neden = $3, sablon_id = $4, satir_sayisi = $5, sonuc = NULL, islem_kullanici = NULL, islem_zaman = NULL, bekleme_basi = now() WHERE id = $1", [id, y.durum, y.neden, y.sablonId, y.satir]);
    await iz(c, "belge_gelen", id, "BELGE_YENIDEN_ACILDI", { oncekiDurum: b.durum });
    return birBelge(c, id);
  },

  /** Belgenin aslı. */
  async dosya(c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string }> {
    const [id] = dogrula(z.tuple([idT]), a), b = await getir(c.db, c.kimlik!, id, true);
    const icerik = (await c.db.query<{ icerik: Buffer | null }>("SELECT icerik FROM belge_gelen WHERE id = $1", [id])).rows[0]?.icerik;
    if (!icerik) throw new HttpHatasi(409, "icerik-yok", "Belgenin saklama süresi doldu");
    await iz(c, "belge_gelen", id, "BELGE_GORULDU", {});
    return { dosyaAdi: b.dosya_adi, mime: TUR[extname(b.dosya_adi).slice(1).toLowerCase()] ?? "application/octet-stream", veri: icerik.toString("base64") };
  },
};

/** Klasörün firması varsa belge yalnız o firmaya yazılır; yoksa ekrandaki seçim (boş = satırdan bulunur). */
function firmaGerek(k: Kimlik, b: Kayit, istenen: number | null): number | null {
  const f = b.firma_id === null ? istenen : Number(b.firma_id);
  if (f !== null && !firmaErisimi(k, f)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: f });
  return f;
}
/** Değişen şablona bağlı bekleyen belgeler: hâlâ uyuyorsa satır sayısı tazelenir, uymuyorsa "elle bak"a düşer. */
async function yenidenYerlestir(c: Ctx, sablonId: number): Promise<void> {
  const t = (await c.db.query<{ tanim: BelgeSablonTanimi; aktif: boolean }>("SELECT tanim, aktif FROM belge_okuma_sablonu WHERE id = $1", [sablonId])).rows[0]!;
  for (const { id } of (await c.db.query("SELECT id FROM belge_gelen WHERE sablon_id = $1 AND durum = 'HAZIR'", [sablonId])).rows) {
    const b = (await c.db.query<{ dosya_adi: string; okuma: BelgeIcerigi | null }>("SELECT dosya_adi, okuma FROM belge_gelen WHERE id = $1", [id])).rows[0];
    if (!b?.okuma) continue;
    const s = t.aktif ? sablonUygula(b.okuma, t.tanim, b.dosya_adi) : null;
    if (s && !s.neden) await c.db.query("UPDATE belge_gelen SET satir_sayisi = $2 WHERE id = $1 AND durum = 'HAZIR' AND sablon_id = $3", [id, s.satirlar.length, sablonId]);
    else await c.db.query("UPDATE belge_gelen SET durum = 'ELLE_BAK', neden = $2, sablon_id = NULL, satir_sayisi = 0 WHERE id = $1 AND durum = 'HAZIR' AND sablon_id = $3", [id, s ? s.neden : "Şablon kapatıldı", sablonId]);
  }
}

/** Onaylanmakta olan içerikler (sha256): aynı belge ya da aynı dosyanın ikinci yüklemesi aynı anda onaylanamaz. */
const onaylanan = new Set<unknown>();
function onayYok(b: { sha256?: unknown }): void {
  if (onaylanan.has(b.sha256)) throw new HttpHatasi(409, "belge-kapali", "Bu belge ya da aynı içerikli başka bir belge şu anda onaylanıyor; listeyi yenileyin");
}
async function belgeUygula(c: Ctx, a: unknown[]): Promise<BelgeOnaySonucu> {
  const [id, istenen, o, idler, gorulen] = dogrula(z.tuple([idT, idT.nullable(), secenekT, z.array(idT).min(1).max(20_000), z.string().length(32)]), a), k = c.kimlik!, b = await getir(c.db, k, id, true);
  if (b.durum !== "HAZIR") throw new HttpHatasi(409, "belge-kapali", "Bu belge onaya açık değil; listeyi yenileyin");
  const { h, s } = sonucGerek(b), firmaId = firmaGerek(k, b, istenen);
  // Ekranda görülen ile yazılan aynı olmalı: arada şablon, personel ya da kayıtlar değiştiyse yeniden bakılır
  if ((await denetle(c, b, firmaId, o)).iz !== gorulen) throw new HttpHatasi(409, "belge-degisti", "Siz bakarken belgenin sonucu değişti (şablon ya da kayıtlar güncellendi). Satırlar yenilendi; yeniden bakıp onaylayın");
  let r: BelgeOnaySonucu;
  if (h.yol === "ICE") {
    const { anahtar, secim } = await iceHazirla(c, id, b.dosya_adi, h, s, firmaId, o), x = await iceKanallari.uygula(c, [firmaId, anahtar, secim, idler]);
    r = { mesaj: [`${x.eklenen} kayıt eklendi`, x.guncellenen && `${x.guncellenen} kayıt güncellendi`, x.yenidenGiris && `${x.yenidenGiris} yeniden işe giriş`, x.atlanan && `${x.atlanan} satır atlandı`].filter(Boolean).join(", ") };
  } else {
    const sec = new Set(idler), uygun = (await satirlariCoz(c, h, s, firmaId)).filter((x) => sec.has(x.id) && !x.hatalar.length);
    if (!uygun.length) throw hata422("Alınabilecek satır yok");
    if (h.yol === "OZLUK") {
      if (!izinVar(k, "personel.yaz")) throw new HttpHatasi(403, "izin-yok", "Özlük belgesi eklemek için izniniz yok (personel.yaz)");
      const icerik = (await c.db.query<{ icerik: Buffer | null }>("SELECT icerik FROM belge_gelen WHERE id = $1", [id])).rows[0]?.icerik, x = uygun[0]!;
      if (!icerik) throw new HttpHatasi(409, "icerik-yok", "Belgenin dosyası saklanmıyor; yeniden yükleyin");
      await belgeKanallari.ozlukYaz(c, x.kart!.id, { ad: b.dosya_adi.replace(/\.[A-Za-z0-9]{1,5}$/, ""), tur: dogrula(z.enum(OZLUK_TURLERI), x.v.tur), tarih: String(x.v.tarih), dosyaAdi: b.dosya_adi, icerik });
      r = { mesaj: "Belge kişinin özlüğüne eklendi" };
    } else {
      const firmalar = h.kod === "multinet" ? [...new Set(uygun.map((x) => x.kart!.firmaId))] : [];
      if (firmalar.length > 1) throw hata422("Seçili satırlar birden çok firmanın kişilerine ait. Multinet kartları firma firma alınır: Firma sütununu süzüp bir firmanın satırlarını seçin, sonra belgeyi Biten sekmesinden yeniden açıp öbür firmayı alın");
      const ad = `${b.dosya_adi.replace(/\.[A-Za-z0-9]{1,5}$/, "")} (okunan).xlsx`;
      r = { mesaj: `${uygun.length} satır ilgili ekrana verildi`, dosya: { modul: h.modul!, dosyaAdi: ad, veri: (await excelYaz(h, uygun)).toString("base64"), ...(firmalar[0] ? { firmaId: firmalar[0] } : {}) } };
    }
  }
  await bitti(c, id, "TAMAM", r.mesaj, "BELGE_ONAYLANDI", { hedef: h.kod, secilen: idler.length, sonuc: r.mesaj });
  return r;
}

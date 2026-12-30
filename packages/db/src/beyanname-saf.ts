/**
 * Faz 8 — Beyannameler: SGK Aylık Prim ve Hizmet Belgesi (e-Bildirge V2 XML) ve Muhtasar ve Prim Hizmet
 * Beyannamesi (MuhSGK) özet verisi. Kaynak: firma-ay bordrosu (`bordroGetir`; kilitliyse kayıtlı sonuç).
 *
 * e-Bildirge V2 XML: SGK "EBildirgeV2 XML ŞEMA TANIMI" (dosya başlığında sürüm 3.1, e.sgk.gov.tr E-Bildirge V2 sayfası):
 *   AYLIKBILDIRGELER > ISYERI (ISYERISICIL 21 hane, KONTROLNO, ISYERIARACINO, ISYERIUNVAN ≤50, ISYERIADRES ≤50, ISYERIVERGINO)
 *   > BORDRO (TAHAKKUKNEDEN, BELGEMAHIYET, DONEMAY, DONEMYIL) > BILDIRGELER* (BELGETURU, KANUN 5 hane)
 *   > SIGORTALILAR > SIGORTALI* (SIRA, SIGORTALISICIL, TCKNO, AD ≤18, SOYAD ≤18, ILKSOYAD, PEK, PRIM_IKRAMIYE, GUN,
 *   GIRISGUN, CIKISGUN, EKSIKGUNNEDENI, EKSIKGUNSAYISI, ISTENCIKISNEDENI 0..37 (SGK'nın yayımladığı dosya hâlâ böyle, 2026-12-24), MESLEKKOD ≤9 ...).
 *
 * Kurallar (TZ2026 altın kümesinde sayımla: NORMAL belge 1 / 05510, EMEKLİ belge 2 / 00000 (1.056/1.056),
 * ENGELLİ belge 1 / 14857, ay içi giriş/çıkışta eksik gün nedeni boş):
 * - Belge türü: EMEKLİ 2 (SGDP), ÇIRAK 7 (AÇIK), diğerleri 1; YÖNETİM (SGK'sız) bildirgeye girmez.
 * - Kanun: EMEKLİ 00000; diğerlerinde personel kartındaki kanun; 05510 ve şube istisna oranı 0 ise 00000.
 * - PEK = SGK matrahı; PRIM_IKRAMIYE = PEK − min(aylık brüt + fazla mesai brütü, PEK) (SGK'ya göre ücret = PEK − ikramiye) — AÇIK.
 * - GIRISGUN / CIKISGUN = GGAA, yalnız giriş/çıkış bu aydaysa (AÇIK: Zirve ekranında G.Günü sütunu).
 * - Eksik gün sayısı = varsayılan prim günü (giriş/çıkışa göre fiilî) − prim günü; nedeni izin kayıtlarından.
 * - İşten çıkış nedeni: karttaki kod olduğu gibi yazılır. 38–50 MUHSGK şemasında geçerli; APHB şemasının 0–37 aralığı dışında (AÇIK).
 *   Kullanıcı bildirimi MUHSGK ile verdiğinden uyarı gösterilmez (kullanıcı kararı, 2026-12-24).
 */
import { D, engelliTahakkuk, parametre, r2, type Decimal } from "@bordro/motor";
import { varsayilanPrimGunu, vergiyeEsasSonuc } from "./bordro-saf.js";
import { aphbXml, buyuk, kacis } from "./aphb-xml.js";
import { CIKIS_KODLARI } from "./tipler.js";
import type { AphbVerisi, Bildirge, BordroDonemi, BordroSatiri, IsyeriSicili, MuhsgkVerisi, Sigortali, SubeBildirgesi } from "./tipler.js";

/** 26 haneli SGK işyeri sicil numarasını çözer (boşluk, nokta, tire yok sayılır). */
export function isyeriSiciliCoz(no: string | null | undefined): IsyeriSicili | null {
  const r = (no ?? "").replace(/\D/g, "");
  if (r.length !== 26) return null;
  return { sicil: r.slice(0, 21), kontrolNo: Number(r.slice(21, 23)), araciNo: Number(r.slice(23, 26)) };
}

export interface PersonelEk {
  id: number;
  tc_kimlik_no: string | null;
  sgk_sicil_no: string | null;
  meslek_kodu: string | null;
  cikis_nedeni: string | null;
  kanun_no: string | null;
  ucret_tipi: string;
}

/** Beyanname hesabının ihtiyaç duyduğu TÜM veri: sürücüden (SQLite/PostgreSQL) bağımsız, saf. */
export interface BeyannameGirdisi {
  firma: { unvan: string; adres: string | null; vergi_no: string | null; vergi_dairesi_kodu: string | null; telefon: string | null; eposta: string | null };
  donem: BordroDonemi;
  personel: PersonelEk[];
  subeler: Array<{ id: number; kod: string; ad: string; sgk_sicil_no: string | null; isveren_istisna_orani: string }>;
  /** Çıkış ayı kıdem damgası toplamı (kuruş) */
  kidemDamgaKurus: number;
}

const iki = (n: number) => String(n).padStart(2, "0");
const str = (v: unknown) => (v == null ? "0" : String(v));

export function belgeTuru(grup: string): number | null {
  if (grup === "YÖNETİM") return null;
  if (grup === "EMEKLİ") return 2;
  if (grup === "ÇIRAK") return 7;
  return 1;
}

export function bildirgeKanunu(grup: string, kanunNo: string | null, subeIstisnaOrani: string): string {
  if (grup === "EMEKLİ") return "00000";
  const k = (kanunNo || "05510").replace(/\D/g, "").padStart(5, "0").slice(-5);
  if (k === "05510" && D(subeIstisnaOrani || "0").isZero()) return "00000";
  return k;
}

/** Firma-ay e-Bildirge (APHB) verisi, şube bazlı. Yazmaz. */
/** Firma-ay e-Bildirge verisi (saf; girdi hazır). */
export function aphbVerisiG(g: BeyannameGirdisi, firmaId: number, yil: number, ay: number): AphbVerisi {
  const firma = g.firma;
  const donem = g.donem;
  const uyarilar: string[] = [];
  if (donem.durum !== "KİLİTLİ") uyarilar.push("Bordro kilitli değil; bildirge taslak bordrodan üretildi.");
  if (!firma.adres) uyarilar.push("Firma adresi yok (e-Bildirge'de zorunlu); Firmalar ekranından girin.");
  if (buyuk(firma.unvan).length > 50) uyarilar.push("Firma unvanı 50 karakterden uzun; XML'de kısaltılır.");
  const ek = new Map(g.personel.map((p) => [p.id, p]));
  const subeler = g.subeler;
  const donemKodu = `${yil}-${iki(ay)}`;
  const sonuc: SubeBildirgesi[] = [];

  for (const s of subeler) {
    const satirlar = donem.satirlar.filter((x) => x.subeId === s.id);
    if (!satirlar.length) continue;
    const su: string[] = [];
    const isyeri = isyeriSiciliCoz(s.sgk_sicil_no);
    if (!isyeri) su.push("Şubenin SGK işyeri sicil numarası yok veya 26 hane değil.");
    const gruplar = new Map<string, Bildirge>();
    for (const x of satirlar) {
      const bt = belgeTuru(x.grup);
      if (bt == null) continue;
      if (!x.sonuc) {
        su.push(`Sicil ${x.personelId}: bordro hesaplanamadı; bildirgeye alınmadı.`);
        continue;
      }
      const p = ek.get(x.personelId);
      const kanun = bildirgeKanunu(x.grup, p?.kanun_no ?? null, s.isveren_istisna_orani);
      const anahtar = `${iki(bt)}-${kanun}`;
      let b = gruplar.get(anahtar);
      if (!b) gruplar.set(anahtar, (b = { belgeTuru: bt, kanun, sigortalilar: [], toplamPek: "0", toplamGun: 0 }));
      b.sigortalilar.push(sigortaliKur(x, p, donemKodu, b.sigortalilar.length + 1, su));
    }
    const bildirgeler = [...gruplar.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, b]) => ({
      ...b,
      ...(b.kanun === "14857" && b.belgeTuru === 1 ? {
        tahakkuk14857: engelliTahakkuk(yil, ay, s.isveren_istisna_orani, b.sigortalilar),
      } : {}),
      toplamPek: b.sigortalilar.reduce((t, g) => t.plus(g.pek), D(0)).toFixed(2),
      toplamGun: b.sigortalilar.reduce((t, g) => t + g.gun, 0),
    }));
    sonuc.push({ subeId: s.id, subeKod: s.kod, subeAd: s.ad, isyeri, bildirgeler, uyarilar: uyariGrupla(su) });
  }
  return {
    firmaId, yil, ay, durum: donem.durum, unvan: firma.unvan, adres: firma.adres ?? "", vergiNo: firma.vergi_no,
    subeler: sonuc, uyarilar,
  };
}

/** "Sicil N: metin" uyarılarını metne göre gruplar: "metin — 3 kişi (sicil 1, 2, 5)". */
export function uyariGrupla(liste: string[]): string[] {
  const gruplar = new Map<string, number[]>();
  const diger: string[] = [];
  for (const u of new Set(liste)) {
    const m = /^Sicil (\d+): (.*)$/.exec(u);
    if (!m) diger.push(u);
    else gruplar.set(m[2]!, [...(gruplar.get(m[2]!) ?? []), Number(m[1])]);
  }
  return [...diger, ...[...gruplar.entries()].map(([metin, s]) => s.length === 1
    ? `Sicil ${s[0]}: ${metin}`
    : `${metin.charAt(0).toLocaleUpperCase("tr-TR")}${metin.slice(1)} — ${s.length} kişi (sicil ${s.slice(0, 10).join(", ")}${s.length > 10 ? ", …" : ""})`)];
}

function sigortaliKur(x: BordroSatiri, p: PersonelEk | undefined, donem: string, sira: number, su: string[]): Sigortali {
  const r = x.sonuc as Record<string, unknown>;
  const pek = D(str(r.sgkMatrahi));
  const ucret = Decimal_min(D(str(r.aylikBrut)).plus(str(r.fazlaMesaiBrut)), pek);
  const gun = x.puantaj.primGunu;
  const gg = (t: string | null) => (t && t.slice(0, 7) === donem ? `${t.slice(8, 10)}${t.slice(5, 7)}` : null);
  const cikisBuAy = !!x.istenCikis && x.istenCikis.slice(0, 7) === donem;
  const beklenen = varsayilanPrimGunu(x.iseGiris, x.istenCikis, Number(donem.slice(0, 4)), Number(donem.slice(5, 7)));
  const eksik = Math.max(0, beklenen - gun);
  const kaynak = x.puantaj.zirveAcilis;
  let neden: string | null = eksik > 0 ? (x.izin?.neden ?? (kaynak?.gun === gun ? kaynak?.eksikNeden : null) ?? null) : null;
  if (eksik > 0 && !neden) su.push(`Sicil ${x.personelId}: ${eksik} eksik gün var ama nedeni yok (izin kaydı girin); SGK eksik gün nedeni ister.`);
  let cikisNedeni: string | null = null;
  if (cikisBuAy) {
    const kod = kaynak?.cikisNeden ?? (x.cikisNedeni !== undefined ? x.cikisNedeni : p?.cikis_nedeni);
    const k = kod ? Number(kod) : NaN;
    if (!Number.isInteger(k)) su.push(`Sicil ${x.personelId}: bu ay çıkışı var ama çıkış nedeni kodu yok.`);
    else {
      // Kod olduğu gibi yazılır; başka koda çevrilmez (29 kodu SGK 2021/9 Genelgesiyle kaldırıldı, yerine 42–50 geldi)
      cikisNedeni = iki(k);
      if (!CIKIS_KODLARI.some((c) => c.kod === cikisNedeni)) su.push(`Sicil ${x.personelId}: çıkış kodu ${cikisNedeni} SGK'nın geçerli kod listesinde yok; karttaki çıkış nedenini düzeltin.`);
    }
  }
  if (!p?.tc_kimlik_no) su.push(`Sicil ${x.personelId}: TC kimlik no yok.`);
  for (const [alan, deger] of [["ad", x.ad], ["soyad", x.soyad]] as const) {
    if (buyuk(deger).length > 18) su.push(`Sicil ${x.personelId}: ${alan} 18 karakterden uzun; XML'de kısaltılır.`);
  }
  const meslek = kaynak?.meslek || p?.meslek_kodu?.trim() || null;
  if (!meslek) su.push(`Sicil ${x.personelId}: meslek kodu yok.`);
  neden = neden ? iki(Number(neden)) : null;
  return {
    sira, personelId: x.personelId, anahtar: x.anahtar, sigortaliSicil: p?.sgk_sicil_no?.replace(/\D/g, "") || null, tckno: p?.tc_kimlik_no ?? null,
    ad: buyuk(x.ad), soyad: buyuk(x.soyad), pek: pek.toFixed(2), primIkramiye: pek.minus(ucret).toFixed(2), gun,
    girisGun: gg(x.iseGiris), cikisGun: cikisBuAy ? gg(x.istenCikis) : null, eksikGunSayisi: eksik, eksikGunNedeni: neden,
    istenCikisNedeni: cikisNedeni, meslekKod: meslek ? meslek.slice(0, 9) : null,
  };
}

const Decimal_min = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b);

// APHB XML üretimi arayüzün de kullanabilmesi için node bağımlılığı olmayan `aphb-xml.ts` içindedir (aynı kod).
export { aphbXml };

/* ------------------------------------------------------------------ MuhSGK */

const listeBasliklari = [
  "Mahiyet", "Belge türü", "Kanun", "Yeni ünite", "Eski ünite", "İşyeri sıra no", "İl", "Alt işveren",
  "S. sicil no", "T.C. kimlik no", "Ad", "Soyad", "Prim günü", "Uzaktan çalışma günü", "Ücret", "Ek ödeme",
  "Giriş günü", "Giriş ayı", "Çıkış günü", "Çıkış ayı", "Çıkış nedeni", "Eksik gün", "Eksik gün nedeni", "Meslek",
  "Raporda çalışmadı", "Tahakkuk nedeni", "Ay", "Yıl", "GV muafiyeti", "GV matrahı", "Engellilik oranı",
  "Hesaplanan GV", "AÜ istisnası GV", "GV kesintisi", "AÜ istisnası DV", "Damga kesintisi",
];

/** Bildirim kimlikleri dönem kaynağından, gün ve parasal alanlar bordrodan gelir. */
function muhsgkListesi(aphb: AphbVerisi, satirlar: BordroSatiri[]): MuhsgkVerisi["liste"] {
  const p = parametre(aphb.yil, aphb.ay);
  const kayit = new Map(satirlar.map(x => [x.anahtar, x]));
  const liste: MuhsgkVerisi["liste"] = { basliklar: listeBasliklari, satirlar: [], kaynakli: false };
  for (const s of aphb.subeler) for (const b of s.bildirgeler) for (const g of b.sigortalilar) {
    const x = kayit.get(g.anahtar)!;
    const z = x.puantaj.zirveAcilis;
    const m = z?.bildirim?.subeId === s.subeId ? z.bildirim : undefined;
    if (m) liste.kaynakli = true;
    const sc = s.isyeri?.sicil;
    const para = (alan: string) => D(str(x.sonuc?.[alan])).toFixed(2);
    const dv = x.grup === "KAPICI" ? D(0) : r2(Decimal_min(D(para("brutToplam")), p.asgariBrut).times(p.damgaOrani));
    const tarih = (d: string | null) => [d?.slice(0, 2) ?? null, d?.slice(2) ?? null];
    liste.satirlar.push({ anahtar: g.anahtar, sube: s.subeKod, alanlar: [
      "Asıl", iki(b.belgeTuru), b.kanun, m?.unite ?? sc?.slice(5, 7) ?? null, m?.eski ?? sc?.slice(7, 9) ?? null,
      m?.sira ?? sc?.slice(9, 16) ?? null, m?.il ?? sc?.slice(16, 19) ?? null,
      m?.araci ?? (s.isyeri ? String(s.isyeri.araciNo).padStart(3, "0") : null),
      m?.sicil ?? g.sigortaliSicil, g.tckno, m?.ad ?? g.ad, m?.soyad ?? g.soyad, String(g.gun), null,
      D(g.pek).minus(g.primIkramiye).toFixed(2), g.primIkramiye, ...tarih(g.girisGun), ...tarih(g.cikisGun),
      g.cikisGun ? (z?.cikisNeden ?? x.cikisNedeni ?? g.istenCikisNedeni) : null,
      g.eksikGunSayisi ? String(g.eksikGunSayisi) : null, g.eksikGunNedeni, g.meslekKod, m?.rapor ?? null, "A",
      iki(aphb.ay), String(aphb.yil), x.grup === "ÇIRAK" ? "E" : "H", para("gvMatrahi"),
      z?.engelOrani == null ? null : String(z.engelOrani), para("gelirVergisi"), para("asgariIstisna"),
      para("odenecekGv"), dv.toFixed(2), para("damga"),
    ] });
  }
  return liste;
}

/** Muhtasar, ücret bordrosuna ek olarak Tazminat Bordrosu'ndaki ihbarı da bildirir (SGK tarafı değişmez). */
const muhtasarDonemi = (d: BordroDonemi): BordroDonemi => ({ ...d, satirlar: d.satirlar.map((x) => ({ ...x, sonuc: vergiyeEsasSonuc(x.sonuc) })) });

/** MuhSGK özet verisi (ekran ve mutabakat). GİB XML'i: `muhsgkXml`. */
export function muhsgkVerisiG(g: BeyannameGirdisi, firmaId: number, yil: number, ay: number): MuhsgkVerisi {
  const donem = muhtasarDonemi(g.donem);
  const aphb = aphbVerisiG(g, firmaId, yil, ay);
  const firmaBilgi = g.firma;
  const tipler = new Map(g.personel.map((p) => [p.id, p.ucret_tipi]));
  const top = (alan: string, f: (x: BordroSatiri) => boolean = () => true) =>
    donem.satirlar.filter((x) => x.sonuc && f(x)).reduce((t, x) => t.plus(str((x.sonuc as Record<string, unknown>)[alan])), D(0));
  const hesaplanan = donem.satirlar.filter((x) => x.sonuc);
  const gvli = (x: BordroSatiri) => D(str((x.sonuc as Record<string, unknown>).gvMatrahi)).gt(0) || D(str((x.sonuc as Record<string, unknown>).gelirVergisi)).gt(0);
  const kidemDamga = g.kidemDamgaKurus;
  const ucretDamga = top("damga");
  const kidemD = D(kidemDamga).div(100);
  const sgk = aphb.subeler.map((s) => {
    const satir = donem.satirlar.filter((x) => x.subeId === s.subeId && x.sonuc && belgeTuru(x.grup) != null);
    const t = (a: string) => satir.reduce((z, x) => z.plus(str((x.sonuc as Record<string, unknown>)[a])), D(0));
    let prim = t("toplamSgkPrimi"), istisna = t("isverenIstisna");
    for (const belge of s.bildirgeler) {
      const belgeTutari = belge.tahakkuk14857;
      if (!belgeTutari) continue;
      const idler = new Set(belge.sigortalilar.map(g => g.anahtar));
      for (const x of satir.filter(x => idler.has(x.anahtar))) {
        prim = prim.minus(str(x.sonuc?.toplamSgkPrimi));
        istisna = istisna.minus(str(x.sonuc?.isverenIstisna));
      }
      prim = prim.plus(belgeTutari.prim);
      istisna = istisna.plus(belgeTutari.istisna);
    }
    return {
      subeKod: s.subeKod, subeAd: s.subeAd, kisi: s.bildirgeler.reduce((z, b) => z + b.sigortalilar.length, 0),
      gun: s.bildirgeler.reduce((z, b) => z + b.toplamGun, 0),
      pek: s.bildirgeler.reduce((z, b) => z.plus(b.toplamPek), D(0)).toFixed(2),
      toplamPrim: prim.toFixed(2), istisna: istisna.toFixed(2), odenecek: prim.minus(istisna).toFixed(2),
    };
  });
  const bordroPek = top("sgkMatrahi", (x) => belgeTuru(x.grup) != null);
  const beyanPek = sgk.reduce((z, s) => z.plus(s.pek), D(0));
  const bordroGun = donem.satirlar.filter((x) => x.sonuc && belgeTuru(x.grup) != null).reduce((z, x) => z + x.puantaj.primGunu, 0);
  const beyanGun = sgk.reduce((z, s) => z + s.gun, 0);
  const asgari = hesaplanan.filter((x) => tipler.get(x.personelId) === "ASGARİ").length;
  return {
    firmaId, yil, ay, durum: donem.durum,
    liste: muhsgkListesi(aphb, hesaplanan),
    ucret: {
      kisi: hesaplanan.filter(gvli).length, gayrisafi: top("brutToplam").toFixed(2), gvMatrahi: top("gvMatrahi").toFixed(2),
      hesaplananGv: top("gelirVergisi").toFixed(2), asgariIstisna: top("asgariIstisna").toFixed(2), odenecekGv: top("odenecekGv").toFixed(2),
    },
    damga: { ucretDamgasi: ucretDamga.toFixed(2), kidemDamgasi: kidemD.toFixed(2), toplam: ucretDamga.plus(kidemD).toFixed(2) },
    calisanlar: {
      toplam: hesaplanan.length, asgariUcretli: asgari, diger: hesaplanan.length - asgari,
      sgkKapsamDisi: hesaplanan.filter((x) => belgeTuru(x.grup) == null).length,
    },
    sgk,
    mutabakat: [
      { kalem: "SGK matrahı (PEK)", bordro: bordroPek.toFixed(2), beyan: beyanPek.toFixed(2), fark: bordroPek.minus(beyanPek).toFixed(2) },
      { kalem: "Prim günü", bordro: String(bordroGun), beyan: String(beyanGun), fark: String(bordroGun - beyanGun) },
      { kalem: "Ödenecek GV", bordro: top("odenecekGv").toFixed(2), beyan: top("odenecekGv").toFixed(2), fark: "0.00" },
    ],
    uyarilar: [...aphb.uyarilar, ...donem.uyarilar.filter(u => u.includes("işveren istisnası farklı") || u.includes("birden fazla şubede")), ...muhsgkFirmaEksikleri(firmaBilgi).map((u) => `MuhSGK XML için: ${u}`),
      ...aphb.subeler.flatMap((s) => s.uyarilar.map((u) => `Şube ${s.subeKod}: ${u}`))],
  };
}

/* ------------------------------------------------------------------ MuhSGK XML (GİB) */

/**
 * GİB e-Beyanname MUHSGK XML'i (şema MUHSGK_22.xsd + EBYN.xsd, GİB "Uygulama Hazırlama Kılavuzu").
 * Kodlama ISO-8859-9 (kılavuz); `iso88599` ile byte'a çevrilir. Ondalık ayıracı nokta.
 * - matrahBildirimi: 011 asgari ücretli (kartta ücret tipi ASGARİ), 012 diğer ücretler; kesinti = ödenecek GV.
 *   İhbar tazminatı (Tazminat Bordrosu'ndan ya da istisna olarak ücret bordrosundan) kişinin 012/011 satırında kalır (015 ayrı yazılmıyor — AÇIK).
 *   Kıdem tazminatı GV'den istisna, yalnız damgası yazılır (013 matrah bildirimi yok — AÇIK).
 * - calisanBilgileri: 000 (asgari) / 001 (diğer); gelirVergisiKesintisi = istisna sonrası GV (AÇIK).
 * - sgkCalisanBilgisi: e-Bildirge sigortalıları; işyeri kodları 21 haneli sicilden (M 1, işkolu 4, yeni ünite 2,
 *   eski ünite 2, sıra 7, il 3, ilçe 2), hakEdilenUcret = PEK − prim ikramiye; aUIstisnaDV = min(brüt, asgari brüt) × damga oranı.
 */
export function muhsgkXmlG(gi: BeyannameGirdisi, firmaId: number, yil: number, ay: number): { xml: string; uyarilar: string[] } {
  const firma = gi.firma;
  const eksik = muhsgkFirmaEksikleri(firma);
  if (eksik.length) throw new Error(eksik.join(" "));
  const vd = firma.vergi_dairesi_kodu!.replace(/\D/g, "");
  const vno = firma.vergi_no!.replace(/\D/g, "");
  const tel = telefonCoz(firma.telefon)!;
  const donem = muhtasarDonemi(gi.donem);
  const aphb = aphbVerisiG(gi, firmaId, yil, ay);
  const p = parametre(yil, ay);
  const tipler = new Map(gi.personel.map((x) => [x.id, x.ucret_tipi]));
  const kartCikis = new Map(gi.personel.map((x) => [x.id, x.cikis_nedeni]));
  const satirlar = donem.satirlar.filter((x) => x.sonuc);
  const r = (x: BordroSatiri) => x.sonuc as Record<string, unknown>;
  const dv = (x: BordroSatiri, a: string) => D(str(r(x)[a]));
  const uyarilar: string[] = [];
  if (donem.durum !== "KİLİTLİ") uyarilar.push("Bordro kilitli değil; beyanname taslak bordrodan üretildi.");
  for (const s of aphb.subeler) if (!s.isyeri) throw new Error(`Şube ${s.subeKod}: SGK işyeri sicil numarası eksik/geçersiz (26 hane)`);

  const asgariMi = (x: BordroSatiri) => tipler.get(x.personelId) === "ASGARİ";
  const toplam = (f: (x: BordroSatiri) => boolean, a: string) => satirlar.filter(f).reduce((t, x) => t.plus(dv(x, a)), D(0));
  const auDv = (x: BordroSatiri) => {
    if (dv(x, "damga").isZero() && x.grup === "KAPICI") return D(0);
    const brut = dv(x, "brutToplam");
    return r2(Decimal_min(brut, p.asgariBrut).times(p.damgaOrani));
  };
  const kidemDamga = D(gi.kidemDamgaKurus).div(100);
  const para = (d: Decimal) => d.toFixed(2);

  const y: string[] = ['<?xml version="1.0" encoding="ISO-8859-9"?>',
    '<beyanname kodVer="MUHSGK_22" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="MUHSGK_22.xsd">'];
  const e = (ad: string, v: string | number | null | undefined, girinti = 0) => {
    if (v == null || v === "") return;
    y.push(`${"  ".repeat(girinti)}<${ad}>${kacis(String(v))}</${ad}>`);
  };
  const ac = (ad: string, g: number) => y.push(`${"  ".repeat(g)}<${ad}>`);
  const kapa = (ad: string, g: number) => y.push(`${"  ".repeat(g)}</${ad}>`);

  ac("genel", 1); ac("idari", 2); e("vdKodu", vd, 3);
  ac("donem", 3); e("tip", "aylik", 4); e("yil", yil, 4); e("ay", ay, 4); kapa("donem", 3); kapa("idari", 2);
  ac("mukellef", 2);
  if (vno.length === 10) e("vergiNo", vno, 3);
  const [soyadi, adi] = unvanBol(firma.unvan);
  e("soyadi", soyadi, 3); e("adi", adi, 3);
  if (vno.length === 11) e("tcKimlikNo", vno, 3);
  e("eposta", firma.eposta?.trim().slice(0, 60), 3);
  e("alanKodu", tel.alan, 3); e("telNo", tel.no, 3);
  kapa("mukellef", 2); kapa("genel", 1);

  ac("ozel", 1); e("subeNo", "0", 2); e("beyanimVarYok", satirlar.length ? 1 : 2, 2);
  const matrahlar = ([["011", asgariMi], ["012", (x: BordroSatiri) => !asgariMi(x)]] as const)
    .map(([kod, f]) => ({ kod, brut: toplam(f, "brutToplam"), gv: toplam(f, "odenecekGv") }))
    .filter((m) => m.brut.gt(0));
  if (matrahlar.length) {
    ac("matrahBildirimleri", 2);
    for (const m of matrahlar) {
      ac("matrahBildirimi", 3); e("turKodu", m.kod, 4); e("gayrisafiTutar", para(m.brut), 4); e("kesintiTutari", para(m.gv), 4); kapa("matrahBildirimi", 3);
    }
    kapa("matrahBildirimleri", 2);
  }
  const topBrut = matrahlar.reduce((t, m) => t.plus(m.brut), D(0));
  const topGv = matrahlar.reduce((t, m) => t.plus(m.gv), D(0));
  e("toplamGayrisafiTutar", para(topBrut), 2); e("toplamKesintiTutari", para(topGv), 2);
  const damgaTop = toplam(() => true, "damga").plus(kidemDamga);
  ac("damgaVergileri", 2); e("tevkifatDamgaVergisi", para(damgaTop), 3); kapa("damgaVergileri", 2);

  const calisan = ([["000", asgariMi], ["001", (x: BordroSatiri) => !asgariMi(x)]] as const)
    .map(([kod, f]) => ({ kod, liste: satirlar.filter(f) })).filter((c) => c.liste.length);
  if (calisan.length) {
    ac("calisanIsciler", 2);
    for (const c of calisan) {
      const t = (a: string) => c.liste.reduce((z, x) => z.plus(dv(x, a)), D(0));
      ac("calisanBilgileri", 3);
      e("calisanBilgisi", c.kod, 4); e("toplamCalisan", c.liste.length, 4);
      e("gelirVergisiMatrahi", para(t("gvMatrahi")), 4); e("auIstisnaGV", para(t("asgariIstisna")), 4);
      e("gelirVergisiKesintisi", para(t("odenecekGv")), 4);
      e("auIstisnaDV", para(c.liste.reduce((z, x) => z.plus(auDv(x)), D(0))), 4); e("damgaVergisiKesintisi", para(t("damga")), 4);
      kapa("calisanBilgileri", 3);
    }
    kapa("calisanIsciler", 2);
  }
  e("matrah", para(topGv), 2); e("tahakkukEden", para(topGv), 2); e("odenecek", para(topGv), 2);
  e("odenecekDamgaVergisi", para(damgaTop), 2);

  const sigortalilar = aphb.subeler.flatMap((s) => s.bildirgeler.flatMap((b) => b.sigortalilar.map((g) => ({ s, b, g }))));
  if (sigortalilar.length) {
    const satirBul = new Map(satirlar.map((x) => [`${x.subeId}-${x.anahtar}`, x]));
    ac("sgkBildirgeleri", 2); ac("sgkCalisanBilgileri", 3);
    for (const { s, b, g } of sigortalilar) {
      const x = satirBul.get(`${s.subeId}-${g.anahtar}`)!;
      const sc = s.isyeri!.sicil;
      const yeniUnite = Number(sc.slice(5, 7));
      if (yeniUnite < 1 || yeniUnite > 9) uyarilar.push(`Şube ${s.subeKod}: sicildeki ünite kodu (${sc.slice(5, 7)}) GİB aralığı (1–9) dışında.`);
      const g4 = 5;
      ac("sgkCalisanBilgisi", 4);
      e("belgeMahiyet", "A", g4); e("belgeTuru", iki(b.belgeTuru), g4); e("kanun", Number(b.kanun), g4);
      e("isyeriYeniSubeKod", yeniUnite, g4); e("isyeriEskiSubeKod", Number(sc.slice(7, 9)), g4);
      e("isyeriSiraNo", Number(sc.slice(9, 16)), g4); e("isyeriIlKod", sc.slice(16, 19), g4);
      e("isyeriAraciSiraNo", String(s.isyeri!.araciNo).padStart(3, "0"), g4);
      if (g.sigortaliSicil && Number(g.sigortaliSicil) > 0) e("sigortaliSicil", Number(g.sigortaliSicil), g4);
      e("tckno", g.tckno, g4); e("ad", g.ad.slice(0, 100), g4); e("soyad", g.soyad.slice(0, 100), g4);
      e("gun", g.gun, g4);
      e("hakEdilenUcret", para(D(g.pek).minus(g.primIkramiye)), g4);
      if (!D(g.primIkramiye).isZero()) e("primIkramiye", g.primIkramiye, g4);
      if (g.girisGun) { e("iseGirisGun", Number(g.girisGun.slice(0, 2)), g4); e("iseGirisAy", Number(g.girisGun.slice(2)), g4); }
      if (g.cikisGun) {
        e("istenCikisGun", Number(g.cikisGun.slice(0, 2)), g4); e("istenCikisAy", Number(g.cikisGun.slice(2)), g4);
        // O satırın döneminin çıkış nedeni (çift bordroda önceki dönemin kodu kartta değil)
        const kod = x.cikisNedeni !== undefined ? x.cikisNedeni
          : kartCikis.get(g.personelId);
        if (kod && Number.isInteger(Number(kod))) e("istenCikisNedeni", String(Number(kod)), g4);
      }
      if (g.eksikGunSayisi) {
        e("eksikGunSayisi", g.eksikGunSayisi, g4);
        if (g.eksikGunNedeni) e("eksikGunNedeni", String(Number(g.eksikGunNedeni)), g4);
      }
      e("meslekKod", g.meslekKod, g4);
      e("rapCalisti", "0", g4); e("tahakkukNeden", "A", g4); e("hizmetAy", ay, g4); e("hizmetYil", yil, g4);
      e("gvMuafMi", x.grup === "ÇIRAK" ? "1" : "2", g4);
      e("ilgiliDonemGvMatrah", para(dv(x, "gvMatrahi")), g4);
      e("hgv", para(dv(x, "gelirVergisi")), g4); e("aUIstisnaGV", para(dv(x, "asgariIstisna")), g4);
      e("gvKesinti", para(dv(x, "odenecekGv")), g4); e("aUIstisnaDV", para(auDv(x)), g4); e("damgaVKesinti", para(dv(x, "damga")), g4);
      kapa("sgkCalisanBilgisi", 4);
    }
    kapa("sgkCalisanBilgileri", 3); kapa("sgkBildirgeleri", 2);
  }
  kapa("ozel", 1);
  y.push("</beyanname>", "");
  return { xml: y.join("\r\n"), uyarilar: [...new Set(uyarilar)] };
}

/** MuhSGK XML'i için firma kartında eksik olanlar (boş = tamam). */
export function muhsgkFirmaEksikleri(f: { vergi_no: string | null; vergi_dairesi_kodu: string | null; telefon: string | null }): string[] {
  const m: string[] = [];
  if (!/^\d{6}$/.test((f.vergi_dairesi_kodu ?? "").replace(/\D/g, ""))) m.push("Firma vergi dairesi kodu (6 hane) yok.");
  const v = (f.vergi_no ?? "").replace(/\D/g, "");
  if (v.length !== 10 && v.length !== 11) m.push("Firma vergi no (10 hane) / TC (11 hane) yok.");
  if (!telefonCoz(f.telefon)) m.push("Firma telefonu (alan kodu ile 10 hane) yok.");
  return m;
}

/** "0212 555 12 34" / "+90 212 …" → { alan: "212", no: "5551234" }. */
export function telefonCoz(t: string | null | undefined): { alan: string; no: string } | null {
  let r = (t ?? "").replace(/\D/g, "");
  if (r.length === 12 && r.startsWith("90")) r = r.slice(2);
  if (r.length === 11 && r.startsWith("0")) r = r.slice(1);
  return r.length === 10 ? { alan: r.slice(0, 3), no: r.slice(3) } : null;
}

/** Unvanı GİB soyadi (≤30, unvan) + adi (≤30, devamı) alanlarına sözcük sınırından böler. */
export function unvanBol(unvan: string): [string, string | null] {
  const s = unvan.replace(/\s+/g, " ").trim().toLocaleUpperCase("tr-TR");
  if (s.length <= 30) return [s, null];
  let k = s.lastIndexOf(" ", 30);
  if (k < 2) k = 30;
  const kalan = s.slice(k).trim();
  return [s.slice(0, k).trim(), kalan ? kalan.slice(0, 30).trim() : null];
}

/** ISO-8859-9 (Latin-5) kodlaması: Latin-1 + Ğ İ Ş ğ ı ş; karşılığı olmayan karakter "?". */
export function iso88599(s: string): Uint8Array {
  const ozel: Record<string, number> = { "Ğ": 0xd0, "İ": 0xdd, "Ş": 0xde, "ğ": 0xf0, "ı": 0xfd, "ş": 0xfe };
  const yasak = new Set([0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe]);
  const b = new Uint8Array(s.length);
  let i = 0;
  for (const ch of s) {
    const k = ch.codePointAt(0)!;
    b[i++] = ozel[ch] ?? (k < 0x100 && !yasak.has(k) ? k : 0x3f);
  }
  return b.slice(0, i);
}

// ---- Resmi çıktı dosyaları (firma/işyeri başına ayrı; "Tüm firmalar" da bu işlevlerle üretilir) ----

export interface ResmiDosya { ad: string; icerik: string; tur: "aphb" | "muhsgk"; firmaKod: string; subeKod: string | null }

const dosyaGuvenliAd = (s: string): string => s.replace(/[\\/:*?"<>|\s]/g, "_");

/** GİB yüklemesi için dosya adında Türkçe karakter ve kişisel veri yok. */
export function muhsgkDosyaAdiG(firmaKod: string, yil: number, ay: number): string {
  const ascii = firmaKod.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").replace(/İ/g, "I").replace(/[^A-Za-z0-9_-]/g, "_");
  return `${ascii}_${yil}_${String(ay).padStart(2, "0")}_MUHSGK.xml`;
}

/** Bir firmanın e-Bildirge XML'leri: şube (SGK işyeri) başına bir dosya; yalnız o firmanın verisinden. */
export function aphbDosyalari(firmaKod: string, v: AphbVerisi, subeIdler?: number[]): ResmiDosya[] {
  return v.subeler.filter((s) => !subeIdler || subeIdler.includes(s.subeId)).map((s) => ({
    ad: dosyaGuvenliAd(`${firmaKod}_${v.yil}_${String(v.ay).padStart(2, "0")}_sube${s.subeKod}_eBildirge.xml`),
    icerik: aphbXml(v, s.subeId), tur: "aphb" as const, firmaKod, subeKod: s.subeKod,
  }));
}

/**
 * İşten çıkış (şema v9, `cikis_kaydi`): kıdem, ihbar ve kullanılmayan yıllık izin ücreti.
 *
 * - Kıdem (yalnız damga vergisi; GVK 25/7) ve İHBAR TAZMİNATI (brüt, SGK'sız, GV + damga) Tazminat Bordrosu'na gider.
 *   İhbar yalnız istisna olarak (`ihbar_bordroya_yaz`) ücret bordrosuna yazılır.
 * - Kullanılmayan izin ücreti çıkış ayının ücret bordrosuna otomatik eklenir; hücre elle değiştirilirse puantaj.cikisElle ile otomasyon durur.
 * - Kayıt değişince ya da geri alınınca o ayın kayıtlı bordro satırı eşitlenir (bordro-saf `cikisSatiriniEsitle`).
 * - Kaydetmek personel kartındaki işten çıkış tarihi ve nedenini de yazar; geri almak ikisini temizler.
 * - Varsayılanlar: kıdem başlangıcı karttan (yoksa işe giriş), giydirilmiş brüt son kayıtlı tam aydan
 *   (aylık brüt × 30 / prim günü + her ay tekrarlanan ödemelerin brütü), yoksa karttaki ücretten tahmini;
 *   izin günü izin kayıtlarındaki kalan bakiye; kıdem/ihbar hakkı çıkış kodundan (AÇIK, değiştirilebilir).
 */
import { D, hesapla, hizmetSuresi, ihbarGunu, ihbarTazminati, izinUcreti, kidemTazminati, type Decimal } from "@bordro/motor";
export { IHBAR_TAZMINATI } from "./bordro-saf.js";
import { bordroGetir, puantajKaydet, type CikisDenemesi } from "./bordro.js";
import { CIKIS_ODEMELERI, IHBAR_TAZMINATI, cikisOdemeleri, cikisSatiriniEsitle, tazminatIhbari, tazminatSonucu, type CikisTutarlari } from "./bordro-saf.js";
import { yillikIzinDurumlari } from "./izin.js";
import { denetle } from "./kayitlar.js";
import { personelGuncelle } from "./kisi.js";
import { kurusa, kurustan } from "./para.js";
import { CIKIS_KODLARI, type CikisGirdi, type CikisHesabi, type PuantajGirdi } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export const IZIN_UCRETI_NET = "YILLIK İZİN ÜCRETİ";
export const IZIN_UCRETI_BRUT = "YILLIK İZİN ÜCRETİ (BRÜT)";

interface Personel {
  id: number;
  firma_id: number;
  ise_giris: string;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
  kidem_baslangic: string | null;
  ucret_kurus: number;
  ucret_sekli: "AYLIK" | "GÜNLÜK";
  tahakkuk_sekli: "NET" | "BRÜT";
  grup: string;
  engelli_derece: 1 | 2 | 3 | null;
}

interface CikisKaydi extends CikisTutarlari {
  id: number;
  personel_id: number;
  cikis_tarihi: string;
  cikis_kodu: string;
  kidem_baslangic: string;
  giydirilmis_brut_kurus: number;
  kidem_hak: number;
  ihbar_hak: number;
  ihbar_gun: number | null;
  izin_gun: string;
  aciklama: string | null;
  ihbar_bordroya_yaz: number;
}

const tarihMi = (t: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(t);
const tl = (d: Decimal) => d.toFixed(2);

function personelGetir(vt: Veritabani, id: number): Personel {
  const p = vt.tek<Personel>("SELECT * FROM personel WHERE id = :id", { id });
  if (!p) throw new Error("Personel bulunamadı");
  return p;
}

function kayitGetir(vt: Veritabani, personelId: number): CikisKaydi | undefined {
  return vt.tek<CikisKaydi>("SELECT * FROM cikis_kaydi WHERE personel_id = :p", { p: personelId });
}

/** Giydirilmiş aylık brüt tahmini (kuruş) ve kaynağı. */
function giydirilmisBrutTahmini(vt: Veritabani, p: Personel, cikis: string): { kurus: number; kaynak: string } {
  const [y, a] = [Number(cikis.slice(0, 4)), Number(cikis.slice(5, 7))];
  const son = vt.tek<{ girdi: string; sonuc: string | null; yil: number; ay: number }>(
    `SELECT b.girdi, b.sonuc, d.yil, d.ay FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
     WHERE b.personel_id = :p AND d.puantaj_no = 1 AND d.yil * 100 + d.ay < :ya AND b.sonuc IS NOT NULL
     ORDER BY d.yil * 100 + d.ay DESC LIMIT 1`, { p: p.id, ya: y * 100 + a });
  if (son?.sonuc) {
    const s = JSON.parse(son.sonuc) as { aylikBrut: string; kalemler?: { ad: string; brut: string }[] };
    const gun = (JSON.parse(son.girdi) as { puantaj?: { primGunu?: number } }).puantaj?.primGunu ?? 30;
    const tekrar = new Set(vt.tum<{ ad: string }>(
      "SELECT ad FROM odeme_tanimi WHERE tekrar = 1 AND (firma_id IS NULL OR firma_id = :f)", { f: p.firma_id }).map((r) => r.ad));
    let brut = gun > 0 ? D(s.aylikBrut).times(30).div(gun) : D(s.aylikBrut);
    for (const k of s.kalemler ?? []) if (tekrar.has(k.ad)) brut = brut.plus(k.brut);
    return { kurus: kurusa(brut.toFixed(2)), kaynak: `${son.yil}-${String(son.ay).padStart(2, "0")} bordrosu (aylık brüt × 30 / ${gun} gün + her ay tekrarlanan ödemeler)` };
  }
  if (p.tahakkuk_sekli === "BRÜT") {
    const aylik = p.ucret_sekli === "GÜNLÜK" ? p.ucret_kurus * 30 : p.ucret_kurus;
    return { kurus: aylik, kaynak: "personel kartındaki brüt ücret" };
  }
  const r = hesapla({
    yil: y, ay: a, ucret: kurustan(p.ucret_kurus), grup: p.grup, ucretSekli: p.ucret_sekli, tahakkukSekli: p.tahakkuk_sekli,
    primGunu: 30, engelliDerece: p.grup === "ENGELLİ" ? p.engelli_derece : null,
  });
  return { kurus: kurusa(r.aylikBrut.toFixed(2)), kaynak: "karttaki net ücretten tahmini brüt (devir 0; kontrol edin)" };
}

function girdiTamamla(vt: Veritabani, p: Personel, g: CikisGirdi, uyarilar: string[]): { girdi: Required<CikisGirdi>; brutKaynagi: string; kalanKayit: number } {
  const cikisTarihi = String(g.cikisTarihi ?? "").slice(0, 10);
  if (!tarihMi(cikisTarihi)) throw new Error("Çıkış tarihi geçersiz (YYYY-AA-GG)");
  if (cikisTarihi < p.ise_giris) throw new Error("Çıkış tarihi işe girişten önce olamaz");
  const kod = CIKIS_KODLARI.find((k) => k.kod === g.cikisKodu);
  if (!kod) throw new Error("Çıkış kodu seçin");
  const kidemBaslangic = g.kidemBaslangic || p.kidem_baslangic || p.ise_giris;
  if (!tarihMi(kidemBaslangic) || kidemBaslangic > cikisTarihi) throw new Error("Kıdem başlangıcı geçersiz");
  let brutKaynagi = "elle girildi";
  let giydirilmisBrutKurus = g.giydirilmisBrutKurus ?? null;
  if (giydirilmisBrutKurus == null) {
    const t = giydirilmisBrutTahmini(vt, p, cikisTarihi);
    giydirilmisBrutKurus = t.kurus;
    brutKaynagi = t.kaynak;
  }
  if (!Number.isInteger(giydirilmisBrutKurus) || giydirilmisBrutKurus < 0) throw new Error("Giydirilmiş brüt geçersiz");
  const durum = yillikIzinDurumlari(vt, p.firma_id, cikisTarihi, p.id)[0];
  const kalanKayit = Math.max(0, durum?.kalan ?? 0);
  const izinGun = g.izinGun == null || g.izinGun === "" ? String(kalanKayit) : String(g.izinGun).replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(izinGun)) throw new Error("İzin günü geçersiz");
  if (durum && durum.kalan < 0) uyarilar.push(`İzin kayıtlarına göre bakiye eksi (${durum.kalan} gün); kullanılmayan izin 0 alındı.`);
  const ihbarGun = g.ihbarGun == null || (g.ihbarGun as unknown) === "" ? null : Number(g.ihbarGun);
  if (ihbarGun != null && !(Number.isInteger(ihbarGun) && ihbarGun >= 0)) throw new Error("İhbar günü geçersiz");
  return {
    girdi: {
      cikisTarihi, cikisKodu: kod.kod, kidemBaslangic, giydirilmisBrutKurus,
      kidemHak: g.kidemHak ?? kod.kidem, ihbarHak: g.ihbarHak ?? kod.ihbar, ihbarGun, izinGun, aciklama: g.aciklama ?? null,
      ihbarBordroyaYaz: g.ihbarBordroyaYaz ?? false,
    },
    brutKaynagi, kalanKayit,
  };
}

interface Tutarlar {
  kidem: ReturnType<typeof kidemTazminati> | null;
  ihbar: { gun: number; yasalGun: number; tutar: Decimal } | null;
  izin: { tanim: string; tutar: Decimal; netMi: boolean } | null;
  sure: ReturnType<typeof hizmetSuresi>;
}

function tutarlar(p: Personel, g: Required<CikisGirdi>, uyarilar: string[]): Tutarlar {
  const brut = kurustan(g.giydirilmisBrutKurus!);
  const sure = hizmetSuresi(g.kidemBaslangic!, g.cikisTarihi);
  let kidem: Tutarlar["kidem"] = null;
  if (g.kidemHak) {
    if (sure.yil < 1) uyarilar.push("Hizmet süresi 1 yıldan az; kıdem tazminatı hakkı yok.");
    else kidem = kidemTazminati(g.kidemBaslangic!, g.cikisTarihi, brut);
  }
  const iseGirisSure = hizmetSuresi(p.ise_giris, g.cikisTarihi);
  const ihbar = g.ihbarHak ? (() => {
    const yasal = ihbarGunu(iseGirisSure);
    const r = ihbarTazminati(iseGirisSure, brut, g.ihbarGun);
    return { gun: r.gun, yasalGun: yasal, tutar: r.tutar };
  })() : null;
  let izin: Tutarlar["izin"] = null;
  if (D(g.izinGun!).gt(0)) {
    const aylik = kurustan(p.ucret_sekli === "GÜNLÜK" ? p.ucret_kurus * 30 : p.ucret_kurus);
    const netMi = p.tahakkuk_sekli === "NET";
    izin = { tanim: netMi ? IZIN_UCRETI_NET : IZIN_UCRETI_BRUT, tutar: izinUcreti(aylik, g.izinGun!), netMi };
  }
  return { kidem, ihbar, izin, sure };
}

const kurusYaz = (d: Decimal | undefined) => (d ? kurusa(d.toFixed(2)) : 0);
/** Hesabın kayda yazılacak ihbar ve izin tutarları. */
const kayitTutarlari = (g: Required<CikisGirdi>, t: Tutarlar): CikisTutarlari => ({
  ihbar_kurus: kurusYaz(t.ihbar?.tutar), izin_kurus: kurusYaz(t.izin?.tutar), izin_tanimi: t.izin?.tanim ?? null, ihbar_bordroya_yaz: !!g.ihbarBordroyaYaz,
});

function hesapKur(vt: Veritabani, p: Personel, girdi: CikisGirdi, kayitli: boolean, eski?: CikisKaydi): CikisHesabi {
  const uyarilar: string[] = [];
  const { girdi: g, brutKaynagi, kalanKayit } = girdiTamamla(vt, p, girdi, uyarilar);
  const t = tutarlar(p, g, uyarilar);
  let bordro: CikisHesabi["bordro"] = null;
  let ihbarVergi: NonNullable<CikisHesabi["ihbar"]>["vergi"] = null;
  const ay = g.cikisTarihi.slice(0, 7);
  const [y, a] = ay.split("-").map(Number) as [number, number];
  // Önizleme: satır, çıkış kaydedilmiş gibi hesaplanır (yazmaz)
  const yeni = kayitTutarlari(g, t);
  let ayKilitli = false;
  const kayitliylaAyni = !!eski && eski.cikis_tarihi.slice(0, 10) === g.cikisTarihi && Number(eski.ihbar_kurus) === yeni.ihbar_kurus && Number(eski.izin_kurus) === yeni.izin_kurus
    && (eski.izin_tanimi ?? null) === yeni.izin_tanimi && !!eski.ihbar_bordroya_yaz === yeni.ihbar_bordroya_yaz;
  const deneme: CikisDenemesi | undefined = kayitli ? undefined : {
    personelId: p.id, cikisTarihi: g.cikisTarihi, cikisNedeni: g.cikisKodu, kayit: yeni,
    puantaj: (x) => cikisSatiriniEsitle(x, eski?.cikis_tarihi.slice(0, 7) === ay ? eski : null, yeni, girdi.ihbarBordroyaYaz === true && !eski?.ihbar_bordroya_yaz) ?? x,
  };
  try {
    const bd = bordroGetir(vt, p.firma_id, y, a, deneme);
    const satirB = bd.satirlar.find((x) => x.personelId === p.id && x.istihdamId === null);
    const s = satirB?.sonuc as Record<string, string> | null | undefined;
    ayKilitli = bd.durum === "KİLİTLİ";
    if (ayKilitli && deneme && !kayitliylaAyni) {
      // Kilitli ayın satırı saklı sonuçtur, denenen çıkışı içermez; yanlış net göstermektense boş bırakılır
      uyarilar.push(`${ay.split("-").reverse().join("/")} bordrosu kilitli: çıkış bu aya kaydedilemez, ihbar vergisi ve ücret bordrosu neti gösterilmedi.`);
    } else if (satirB && s) {
      bordro = {
        donem: ay, durum: bd.durum, brutToplam: s.brutToplam!, netOdenecek: s.netOdenecek!,
        gelirVergisi: s.odenecekGv!, damga: s.damga!, isciSgk: D(s.isciSgk!).plus(s.isciIssizlik!).toFixed(2),
      };
      const tz = tazminatSonucu(s);
      if (tz) ihbarVergi = { gelirVergisi: tz.odenecekGv, damga: tz.damga, net: tz.net };
      const beklenen = cikisOdemeleri(yeni);
      const farkli = CIKIS_ODEMELERI.filter((ad) => (satirB.puantaj.odemeler[ad] ?? 0) !== (beklenen[ad] ?? 0));
      if (satirB.puantaj.cikisElle && farkli.length) uyarilar.push(`${ay.split("-").reverse().join("/")} ücret bordrosunda elle değiştirilmiş tutar var, bu hesaptan farklı: ${farkli.join(", ")}.`);
    }
  } catch (e) {
    uyarilar.push(`Çıkış ayı bordrosu hesaplanamadı: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (tazminatIhbari(yeni) && !ihbarVergi && !(ayKilitli && deneme && !kayitliylaAyni)) uyarilar.push("İhbar tazminatının vergisi hesaplanamadı (kişinin çıkış ayında ücret bordrosu satırı yok); toplam ödenecek tutara dahil değil.");
  if (g.ihbarHak && t.ihbar && g.ihbarGun != null && g.ihbarGun !== t.ihbar.yasalGun) {
    uyarilar.push(`İhbar süresi yasal ${t.ihbar.yasalGun} gün yerine ${g.ihbarGun} gün alındı.`);
  }
  const kidemNet = t.kidem?.net ?? D(0);
  return {
    personelId: p.id, girdi: g, kayitli, hizmet: t.sure, brutKaynagi,
    kidem: t.kidem ? { esasUcret: tl(t.kidem.esasUcret), tavan: tl(t.kidem.tavan), brut: tl(t.kidem.brut), damga: tl(t.kidem.damga), net: tl(t.kidem.net) } : null,
    ihbar: t.ihbar ? { gun: t.ihbar.gun, yasalGun: t.ihbar.yasalGun, brut: tl(t.ihbar.tutar), vergi: ihbarVergi } : null,
    izin: t.izin ? { gun: g.izinGun!, tanim: t.izin.tanim, tutar: tl(t.izin.tutar), netMi: t.izin.netMi, kalanKayit } : null,
    bordro,
    toplamOdenecek: tl(kidemNet.plus(ihbarVergi?.net ?? 0).plus(bordro?.netOdenecek ?? 0)),
    uyarilar,
  };
}

const kayittanGirdi = (k: CikisKaydi): CikisGirdi => ({
  cikisTarihi: k.cikis_tarihi, cikisKodu: k.cikis_kodu, kidemBaslangic: k.kidem_baslangic,
  giydirilmisBrutKurus: k.giydirilmis_brut_kurus, kidemHak: k.kidem_hak === 1, ihbarHak: k.ihbar_hak === 1,
  ihbarGun: k.ihbar_gun, izinGun: k.izin_gun, aciklama: k.aciklama, ihbarBordroyaYaz: k.ihbar_bordroya_yaz === 1,
});

/** Kayıtlı çıkışın hesabı (yoksa null). */
export function cikisGetir(vt: Veritabani, personelId: number): CikisHesabi | null {
  const p = personelGetir(vt, personelId);
  const k = kayitGetir(vt, personelId);
  return k ? hesapKur(vt, p, kayittanGirdi(k), true) : null;
}

/** Yazmadan önizleme (boş alanlar varsayılanla). */
export function cikisOnizle(vt: Veritabani, personelId: number, girdi: CikisGirdi): CikisHesabi {
  const eski = kayitGetir(vt, personelId);
  return hesapKur(vt, personelGetir(vt, personelId), { ...girdi, ihbarBordroyaYaz: girdi.ihbarBordroyaYaz ?? (eski ? eski.ihbar_bordroya_yaz === 1 : null) }, false, eski);
}

function ayKilitliMi(vt: Veritabani, firmaId: number, tarih: string): boolean {
  return !!vt.tek(
    `SELECT 1 FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
     WHERE s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.durum = 'KİLİTLİ'`,
    { f: firmaId, y: Number(tarih.slice(0, 4)), a: Number(tarih.slice(5, 7)) });
}

/** Kaydın bordroya ya da Tazminat Bordrosu'na giden tutarları değişti mi. */
const tutarDegisti = (a: CikisTutarlari | null, b: CikisTutarlari | null) =>
  JSON.stringify([cikisOdemeleri(a), tazminatIhbari(a)]) !== JSON.stringify([cikisOdemeleri(b), tazminatIhbari(b)]);

/** Taslak ayın kayıtlı satırını çıkış kaydındaki değişikliğe eşitler (kural: bordro-saf cikisSatiriniEsitle) ve yeniden hesaplar. */
function bordroEsitle(vt: Veritabani, p: Personel, donem: string, eski: CikisTutarlari | null, yeni: CikisTutarlari | null, ihbarYenile = false): void {
  const [yil, ay] = [Number(donem.slice(0, 4)), Number(donem.slice(5, 7))];
  const r = vt.tek<{ girdi: string }>(
    `SELECT b.girdi FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
     WHERE b.personel_id = :p AND b.istihdam_id IS NULL AND s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1`,
    { p: p.id, f: p.firma_id, y: yil, a: ay });
  if (!r) return;
  const kayitli = (JSON.parse(r.girdi) as { puantaj: PuantajGirdi }).puantaj;
  const puantaj = cikisSatiriniEsitle(kayitli, eski, yeni, ihbarYenile);
  if (puantaj || tutarDegisti(eski, yeni)) puantajKaydet(vt, p.firma_id, yil, ay, [{ personelId: p.id, istihdamId: null, puantaj: puantaj ?? kayitli }]);
}

/** Çıkışı kaydeder (varsa günceller), personel kartına çıkış tarihi/nedenini yazar; kayıtlı hesabı döndürür. */
export function cikisKaydet(vt: Veritabani, personelId: number, girdi: CikisGirdi): CikisHesabi {
  const p = personelGetir(vt, personelId);
  const uyarilar: string[] = [];
  const eski = kayitGetir(vt, personelId);
  const { girdi: g } = girdiTamamla(vt, p, { ...girdi, ihbarBordroyaYaz: girdi.ihbarBordroyaYaz ?? (eski ? eski.ihbar_bordroya_yaz === 1 : null) }, uyarilar);
  const t = tutarlar(p, g, uyarilar);
  for (const tarih of new Set([g.cikisTarihi, ...(eski ? [eski.cikis_tarihi] : [])])) {
    if (ayKilitliMi(vt, p.firma_id, tarih)) throw new Error(`${tarih.slice(0, 7)} bordrosu kilitli; çıkış kaydı değiştirilemez (önce kilidi açın).`);
  }
  const satir = {
    personel_id: personelId, cikis_tarihi: g.cikisTarihi, cikis_kodu: g.cikisKodu, kidem_baslangic: g.kidemBaslangic,
    giydirilmis_brut_kurus: g.giydirilmisBrutKurus, kidem_hak: g.kidemHak ? 1 : 0, ihbar_hak: g.ihbarHak ? 1 : 0,
    ihbar_gun: g.ihbarGun, izin_gun: g.izinGun, kidem_brut_kurus: kurusYaz(t.kidem?.brut), kidem_damga_kurus: kurusYaz(t.kidem?.damga),
    ihbar_kurus: kurusYaz(t.ihbar?.tutar), izin_kurus: kurusYaz(t.izin?.tutar), izin_tanimi: t.izin?.tanim ?? null, aciklama: g.aciklama,
    ihbar_bordroya_yaz: g.ihbarBordroyaYaz ? 1 : 0,
  };
  vt.islem(() => {
    if (eski) {
      const alanlar = Object.keys(satir);
      vt.calistir(`UPDATE cikis_kaydi SET ${alanlar.map((a) => `${a} = :${a}`).join(", ")},
        guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :__id`, { ...satir, __id: eski.id });
      denetle(vt, "cikis_kaydi", eski.id, "GÜNCELLE", eski, satir);
    } else {
      const alanlar = Object.keys(satir);
      const { sonId } = vt.calistir(`INSERT INTO cikis_kaydi (${alanlar.join(", ")}) VALUES (${alanlar.map((a) => `:${a}`).join(", ")})`, satir);
      denetle(vt, "cikis_kaydi", sonId, "EKLE", undefined, satir);
    }
    if (p.isten_cikis !== g.cikisTarihi || p.cikis_nedeni !== g.cikisKodu) {
      personelGuncelle(vt, personelId, { isten_cikis: g.cikisTarihi, cikis_nedeni: g.cikisKodu });
    }
    const [yeniAy, eskiAy] = [g.cikisTarihi.slice(0, 7), eski?.cikis_tarihi.slice(0, 7)];
    const yeni = kayitTutarlari(g, t);
    if (eskiAy && eskiAy !== yeniAy) bordroEsitle(vt, p, eskiAy, eski!, null);
    bordroEsitle(vt, p, yeniAy, eskiAy === yeniAy ? eski! : null, yeni, girdi.ihbarBordroyaYaz === true);
  });
  return cikisGetir(vt, personelId)!;
}

/** Çıkışı geri alır: kayıt silinir, karttaki çıkış tarihi ve nedeni temizlenir. */
export function cikisSil(vt: Veritabani, personelId: number): void {
  const p = personelGetir(vt, personelId);
  const eski = kayitGetir(vt, personelId);
  if (!eski) return;
  if (ayKilitliMi(vt, p.firma_id, eski.cikis_tarihi)) throw new Error(`${eski.cikis_tarihi.slice(0, 7)} bordrosu kilitli; çıkış geri alınamaz.`);
  vt.islem(() => {
    vt.calistir("DELETE FROM cikis_kaydi WHERE id = :id", { id: eski.id });
    denetle(vt, "cikis_kaydi", eski.id, "SİL", eski);
    personelGuncelle(vt, personelId, { isten_cikis: null, cikis_nedeni: null });
    bordroEsitle(vt, p, eski.cikis_tarihi.slice(0, 7), eski, null);
  });
}

/**
 * İşten çıkış — PostgreSQL uygulaması (packages/db/src/cikis.ts ile aynı kurallar): kıdem, ihbar, kullanılmayan yıllık izin.
 * Tutarları motor hesaplar (`@bordro/motor`); kıdem bordroya girmez (yalnız damga), ihbar ve izin ücreti çıkış ayı bordrosuna
 * yalnız `bordroya_yaz` doğruysa eklenir (cekirdek.ts: puantaj.cikisElle ile durdurulur). Kayıt kartta isten_cikis/cikis_nedeni de yazar.
 * Kayıt değişince ya da geri alınınca o ayın kayıtlı bordro satırında önceki kayıttan kalan tutarlar da kaldırılır (bordroEsitle).
 */
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { yasi, yildonumu, yillikIzinHakki } from "@bordro/db/izin";
import { cikisOdemeleriniTemizle, type CikisTutarlari } from "@bordro/db/bordro-saf";
import { kurusa, kurustan } from "@bordro/db/para";
import { CIKIS_KODLARI, type CikisGirdi, type CikisHesabi } from "@bordro/db/tipler";
import { D, hesapla, hizmetSuresi, ihbarGunu, ihbarTazminati, izinUcreti, kidemTazminati, type Decimal } from "@bordro/motor";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { oncekiKartlarinIzni } from "../rpc/firma-gecisi.js";
import { DUSEN_YILLIK_SQL } from "../rpc/izin-avans.js";
import { CIKIS_ODEMELERI, type KayitliGirdi } from "./cekirdek.js";
import { bordroGetir, puantajYaz } from "./servis.js";

export const IHBAR_TAZMINATI = "İHBAR TAZMİNATI";
export const IZIN_UCRETI_NET = "YILLIK İZİN ÜCRETİ";
export const IZIN_UCRETI_BRUT = "YILLIK İZİN ÜCRETİ (BRÜT)";

interface Personel {
  id: number; firma_id: number; ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null; kidem_baslangic: string | null;
  ucret_kurus: number; ucret_sekli: "AYLIK" | "GÜNLÜK"; tahakkuk_sekli: "NET" | "BRÜT"; grup: string; engelli_derece: 1 | 2 | 3 | null;
}
interface CikisKaydi extends CikisTutarlari {
  id: number; personel_id: number; cikis_tarihi: string; cikis_kodu: string; kidem_baslangic: string; giydirilmis_brut_kurus: number;
  kidem_hak: boolean; ihbar_hak: boolean; ihbar_gun: number | null; izin_gun: string; aciklama: string | null; bordroya_yaz: boolean;
}

const tarihMi = (t: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(t);
const tl = (d: Decimal) => d.toFixed(2);
const gecersiz = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const PERSONEL = `id, firma_id, to_char(ise_giris,'YYYY-MM-DD') ise_giris, to_char(isten_cikis,'YYYY-MM-DD') isten_cikis, cikis_nedeni,
  to_char(kidem_baslangic,'YYYY-MM-DD') kidem_baslangic, ucret_kurus::float8 ucret_kurus, ucret_sekli, tahakkuk_sekli, grup, engelli_derece`;
const KAYIT = `id, personel_id, to_char(cikis_tarihi,'YYYY-MM-DD') cikis_tarihi, cikis_kodu, to_char(kidem_baslangic,'YYYY-MM-DD') kidem_baslangic,
  giydirilmis_brut_kurus::float8 giydirilmis_brut_kurus, kidem_hak, ihbar_hak, ihbar_gun, izin_gun, aciklama, bordroya_yaz, ihbar_kurus::float8 ihbar_kurus, izin_kurus::float8 izin_kurus, izin_tanimi`;

async function personelGetir(q: Sorgulayici, id: number): Promise<Personel> {
  const p = (await q.query<Personel>(`SELECT ${PERSONEL} FROM personel WHERE id = $1`, [id])).rows[0];
  if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  return p;
}
const kayitGetir = async (q: Sorgulayici, personelId: number) =>
  (await q.query<CikisKaydi>(`SELECT ${KAYIT} FROM cikis_kaydi WHERE personel_id = $1`, [personelId])).rows[0];

/** Yıllık izin bakiyesi (izin.ts yillikIzinDurumlari ile aynı kural). */
async function izinKalan(q: Sorgulayici, p: Personel, tarih: string): Promise<number | null> {
  const r = (await q.query<{ hizmet_tarihi: string | null; kidem_baslangic: string | null; ise_giris: string; dogum_tarihi: string | null; devir_gun: number; devir_tarihi: string | null }>(
    `SELECT to_char(hizmet_tarihi,'YYYY-MM-DD') hizmet_tarihi, to_char(kidem_baslangic,'YYYY-MM-DD') kidem_baslangic, to_char(ise_giris,'YYYY-MM-DD') ise_giris, to_char(dogum_tarihi,'YYYY-MM-DD') dogum_tarihi,
            yillik_izin_devir_gun::float8 devir_gun, to_char(yillik_izin_devir_tarihi,'YYYY-MM-DD') devir_tarihi
       FROM personel WHERE id = $1 AND (isten_cikis IS NULL OR isten_cikis >= $2::date)`, [p.id, tarih])).rows[0];
  if (!r) return null;
  const bas = r.hizmet_tarihi || r.kidem_baslangic || r.ise_giris; // yıllık izin hizmet tarihinden
  let hak = 0, n = 1;
  for (; yildonumu(bas, n) <= tarih; n++) {
    const yd = yildonumu(bas, n);
    if (r.devir_tarihi && yd <= r.devir_tarihi) continue;
    hak += yillikIzinHakki(n, yasi(r.dogum_tarihi, yd));
  }
  const kullanilan = Number((await q.query<{ g: number }>(DUSEN_YILLIK_SQL, [p.id, tarih, r.devir_tarihi ?? "0001-01-01"])).rows[0]!.g)
    + (((await oncekiKartlarinIzni(q, [{ id: p.id, bas, devirT: r.devir_tarihi }], tarih)).get(p.id))?.gun ?? 0); // önceki kartlarda kullanılan izin (firma/işyeri geçişi)
  const devir = r.devir_tarihi && r.devir_tarihi <= tarih ? Number(r.devir_gun) : 0;
  return devir + hak - kullanilan;
}

async function giydirilmisBrutTahmini(q: Sorgulayici, p: Personel, cikis: string): Promise<{ kurus: number; kaynak: string }> {
  const [y, a] = [Number(cikis.slice(0, 4)), Number(cikis.slice(5, 7))];
  const son = (await q.query<{ girdi: { puantaj?: { primGunu?: number } }; sonuc: { aylikBrut: string; kalemler?: { ad: string; brut: string }[] } | null; yil: number; ay: number }>(
    `SELECT b.girdi, b.sonuc, d.yil, d.ay FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
      WHERE b.personel_id = $1 AND d.puantaj_no = 1 AND d.yil * 100 + d.ay < $2 AND b.sonuc IS NOT NULL
      ORDER BY d.yil * 100 + d.ay DESC, b.id DESC LIMIT 1`, [p.id, y * 100 + a])).rows[0];
  if (son?.sonuc) {
    const gun = son.girdi.puantaj?.primGunu ?? 30;
    const tekrar = new Set((await q.query<{ ad: string }>("SELECT ad FROM odeme_tanimi WHERE tekrar AND (firma_id IS NULL OR firma_id = $1)", [p.firma_id])).rows.map((r) => r.ad));
    let brut = gun > 0 ? D(son.sonuc.aylikBrut).times(30).div(gun) : D(son.sonuc.aylikBrut);
    for (const k of son.sonuc.kalemler ?? []) if (tekrar.has(k.ad)) brut = brut.plus(k.brut);
    return { kurus: kurusa(brut.toFixed(2)), kaynak: `${son.yil}-${String(son.ay).padStart(2, "0")} bordrosu (aylık brüt × 30 / ${gun} gün + her ay tekrarlanan ödemeler)` };
  }
  if (p.tahakkuk_sekli === "BRÜT") {
    return { kurus: p.ucret_sekli === "GÜNLÜK" ? p.ucret_kurus * 30 : p.ucret_kurus, kaynak: "personel kartındaki brüt ücret" };
  }
  const r = hesapla({
    yil: y, ay: a, ucret: kurustan(p.ucret_kurus), grup: p.grup, ucretSekli: p.ucret_sekli, tahakkukSekli: p.tahakkuk_sekli,
    primGunu: 30, engelliDerece: p.grup === "ENGELLİ" ? p.engelli_derece : null,
  });
  return { kurus: kurusa(r.aylikBrut.toFixed(2)), kaynak: "karttaki net ücretten tahmini brüt (devir 0; kontrol edin)" };
}

async function girdiTamamla(q: Sorgulayici, p: Personel, g: CikisGirdi, uyarilar: string[]): Promise<{ girdi: Required<CikisGirdi>; brutKaynagi: string; kalanKayit: number }> {
  const cikisTarihi = String(g.cikisTarihi ?? "").slice(0, 10);
  if (!tarihMi(cikisTarihi)) throw gecersiz("Çıkış tarihi geçersiz (YYYY-AA-GG)");
  if (cikisTarihi < p.ise_giris) throw gecersiz("Çıkış tarihi işe girişten önce olamaz");
  const kod = CIKIS_KODLARI.find((k) => k.kod === g.cikisKodu);
  if (!kod) throw gecersiz("Çıkış kodu seçin");
  const kidemBaslangic = g.kidemBaslangic || p.kidem_baslangic || p.ise_giris;
  if (!tarihMi(kidemBaslangic) || kidemBaslangic > cikisTarihi) throw gecersiz("Kıdem başlangıcı geçersiz");
  let brutKaynagi = "elle girildi";
  let giydirilmisBrutKurus = g.giydirilmisBrutKurus ?? null;
  if (giydirilmisBrutKurus == null) {
    const t = await giydirilmisBrutTahmini(q, p, cikisTarihi);
    giydirilmisBrutKurus = t.kurus;
    brutKaynagi = t.kaynak;
  }
  if (!Number.isInteger(giydirilmisBrutKurus) || giydirilmisBrutKurus < 0) throw gecersiz("Giydirilmiş brüt geçersiz");
  const kalan = await izinKalan(q, p, cikisTarihi);
  const kalanKayit = Math.max(0, kalan ?? 0);
  const izinGun = g.izinGun == null || g.izinGun === "" ? String(kalanKayit) : String(g.izinGun).replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(izinGun)) throw gecersiz("İzin günü geçersiz");
  if (kalan !== null && kalan < 0) uyarilar.push(`İzin kayıtlarına göre bakiye eksi (${kalan} gün); kullanılmayan izin 0 alındı.`);
  const ihbarGun = g.ihbarGun == null || (g.ihbarGun as unknown) === "" ? null : Number(g.ihbarGun);
  if (ihbarGun != null && !(Number.isInteger(ihbarGun) && ihbarGun >= 0)) throw gecersiz("İhbar günü geçersiz");
  return {
    girdi: { cikisTarihi, cikisKodu: kod.kod, kidemBaslangic, giydirilmisBrutKurus, kidemHak: g.kidemHak ?? kod.kidem, ihbarHak: g.ihbarHak ?? kod.ihbar, ihbarGun, izinGun, aciklama: g.aciklama ?? null, bordroyaYaz: g.bordroyaYaz ?? true },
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

async function hesapKur(q: Sorgulayici, p: Personel, girdi: CikisGirdi, kayitli: boolean): Promise<CikisHesabi> {
  const uyarilar: string[] = [];
  const { girdi: g, brutKaynagi, kalanKayit } = await girdiTamamla(q, p, girdi, uyarilar);
  const t = tutarlar(p, g, uyarilar);
  let bordro: CikisHesabi["bordro"] = null;
  if (kayitli) {
    const [y, a] = [Number(g.cikisTarihi.slice(0, 4)), Number(g.cikisTarihi.slice(5, 7))];
    try {
      const bd = await bordroGetir(q, p.firma_id, y, a);
      const satirB = bd.satirlar.find((x) => x.personelId === p.id && x.istihdamId === null);
      const kalan = Object.keys(satirB?.puantaj.odemeler ?? {}).filter((ad) => CIKIS_ODEMELERI.includes(ad));
      if (!g.bordroyaYaz && kalan.length) uyarilar.push(`Bordroda elle girilmiş tutar duruyor: ${kalan.join(", ")}. İstemiyorsanız Aylık Bordro'da hücreyi boşaltın.`);
      const s = satirB?.sonuc as Record<string, string> | null | undefined;
      if (s) bordro = { donem: `${y}-${String(a).padStart(2, "0")}`, durum: bd.durum, brutToplam: s.brutToplam!, netOdenecek: s.netOdenecek!, gelirVergisi: s.odenecekGv!, damga: s.damga!, isciSgk: D(s.isciSgk!).plus(s.isciIssizlik!).toFixed(2) };
    } catch (e) {
      uyarilar.push(`Çıkış ayı bordrosu hesaplanamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (g.ihbarHak && t.ihbar && g.ihbarGun != null && g.ihbarGun !== t.ihbar.yasalGun) uyarilar.push(`İhbar süresi yasal ${t.ihbar.yasalGun} gün yerine ${g.ihbarGun} gün alındı.`);
  if (!g.bordroyaYaz && (t.ihbar || t.izin)) uyarilar.push("İhbar tazminatı ve izin ücreti bordroya yazılmıyor; toplam ödenecek tutara dahil değil.");
  const kidemNet = t.kidem?.net ?? D(0);
  return {
    personelId: p.id, girdi: g, kayitli, hizmet: t.sure, brutKaynagi,
    kidem: t.kidem ? { esasUcret: tl(t.kidem.esasUcret), tavan: tl(t.kidem.tavan), brut: tl(t.kidem.brut), damga: tl(t.kidem.damga), net: tl(t.kidem.net) } : null,
    ihbar: t.ihbar ? { gun: t.ihbar.gun, yasalGun: t.ihbar.yasalGun, brut: tl(t.ihbar.tutar) } : null,
    izin: t.izin ? { gun: g.izinGun!, tanim: t.izin.tanim, tutar: tl(t.izin.tutar), netMi: t.izin.netMi, kalanKayit } : null,
    bordro, toplamOdenecek: tl(kidemNet.plus(bordro ? D(bordro.netOdenecek) : D(0))), uyarilar,
  };
}

const kayittanGirdi = (k: CikisKaydi): CikisGirdi => ({
  cikisTarihi: k.cikis_tarihi, cikisKodu: k.cikis_kodu, kidemBaslangic: k.kidem_baslangic, giydirilmisBrutKurus: Number(k.giydirilmis_brut_kurus),
  kidemHak: k.kidem_hak, ihbarHak: k.ihbar_hak, ihbarGun: k.ihbar_gun, izinGun: k.izin_gun, aciklama: k.aciklama, bordroyaYaz: k.bordroya_yaz,
});

export async function cikisGetir(q: Sorgulayici, personelId: number): Promise<CikisHesabi | null> {
  const p = await personelGetir(q, personelId);
  const k = await kayitGetir(q, personelId);
  return k ? hesapKur(q, p, kayittanGirdi(k), true) : null;
}

export async function cikisOnizle(q: Sorgulayici, personelId: number, girdi: CikisGirdi): Promise<CikisHesabi> {
  return hesapKur(q, await personelGetir(q, personelId), girdi, false);
}

async function ayKilitliMi(q: Sorgulayici, firmaId: number, tarih: string): Promise<boolean> {
  return (await q.query(
    `SELECT 1 FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.durum = 'KİLİTLİ'`,
    [firmaId, Number(tarih.slice(0, 4)), Number(tarih.slice(5, 7))])).rowCount! > 0;
}

/** Taslak ayın kayıtlı satırından önceki çıkış kaydının tutarlarını kaldırıp satırı yeniden hesaplar (kural: bordro-saf cikisOdemeleriniTemizle). */
async function bordroEsitle(q: Sorgulayici, kullanici: string, ip: string | null, p: Personel, donem: string, elle: "HEPSİ" | CikisTutarlari | null): Promise<void> {
  const [yil, ay] = [Number(donem.slice(0, 4)), Number(donem.slice(5, 7))];
  const r = (await q.query<{ girdi: KayitliGirdi }>(
    `SELECT b.girdi FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
      WHERE b.personel_id = $1 AND b.istihdam_id IS NULL AND s.firma_id = $2 AND d.yil = $3 AND d.ay = $4 AND d.puantaj_no = 1`, [p.id, p.firma_id, yil, ay])).rows[0];
  const puantaj = r && cikisOdemeleriniTemizle(r.girdi.puantaj, elle);
  if (puantaj) await puantajYaz(q, kullanici, ip, p.firma_id, yil, ay, [{ personelId: p.id, istihdamId: null, puantaj }], false);
}

export function cikisKaydet(havuz: Havuz, kullanici: string, ip: string | null, personelId: number, girdi: CikisGirdi): Promise<CikisHesabi> {
  return islem(havuz, async (q) => {
    const p = await personelGetir(q, personelId);
    const uyarilar: string[] = [];
    const eski = await kayitGetir(q, personelId);
    const { girdi: g } = await girdiTamamla(q, p, { ...girdi, bordroyaYaz: girdi.bordroyaYaz ?? eski?.bordroya_yaz }, uyarilar);
    const t = tutarlar(p, g, uyarilar);
    for (const tarih of new Set([g.cikisTarihi, ...(eski ? [eski.cikis_tarihi] : [])])) {
      if (await ayKilitliMi(q, p.firma_id, tarih)) throw new HttpHatasi(409, "ay-kilitli", `${tarih.slice(0, 7)} bordrosu kilitli; çıkış kaydı değiştirilemez (önce kilidi açın).`);
    }
    const kurus = (d: Decimal | undefined) => (d ? kurusa(d.toFixed(2)) : 0);
    const satir = {
      cikis_tarihi: g.cikisTarihi, cikis_kodu: g.cikisKodu, kidem_baslangic: g.kidemBaslangic, giydirilmis_brut_kurus: g.giydirilmisBrutKurus,
      kidem_hak: g.kidemHak, ihbar_hak: g.ihbarHak, ihbar_gun: g.ihbarGun, izin_gun: g.izinGun, kidem_brut_kurus: kurus(t.kidem?.brut),
      kidem_damga_kurus: kurus(t.kidem?.damga), ihbar_kurus: kurus(t.ihbar?.tutar), izin_kurus: kurus(t.izin?.tutar), izin_tanimi: t.izin?.tanim ?? null, aciklama: g.aciklama, bordroya_yaz: g.bordroyaYaz,
    };
    const alanlar = Object.keys(satir);
    const degerler = Object.values(satir);
    if (eski) {
      await q.query(`UPDATE cikis_kaydi SET ${alanlar.map((a, i) => `${a} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [eski.id, ...degerler]);
      await denetimYaz(q, { kullanici, tablo: "cikis_kaydi", kayitId: Number(eski.id), islem: "GÜNCELLE", eski, yeni: satir, ip });
    } else {
      const id = (await q.query<{ id: number }>(
        `INSERT INTO cikis_kaydi (personel_id, ${alanlar.join(", ")}) VALUES ($1, ${alanlar.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id`, [personelId, ...degerler])).rows[0]!.id;
      await denetimYaz(q, { kullanici, tablo: "cikis_kaydi", kayitId: Number(id), islem: "EKLE", yeni: { personel_id: personelId, ...satir }, ip });
    }
    if (p.isten_cikis !== g.cikisTarihi || p.cikis_nedeni !== g.cikisKodu) {
      await q.query("UPDATE personel SET isten_cikis = $2, cikis_nedeni = $3 WHERE id = $1", [personelId, g.cikisTarihi, g.cikisKodu]);
      await denetimYaz(q, { kullanici, tablo: "personel", kayitId: personelId, islem: "GÜNCELLE", eski: { isten_cikis: p.isten_cikis, cikis_nedeni: p.cikis_nedeni }, yeni: { isten_cikis: g.cikisTarihi, cikis_nedeni: g.cikisKodu }, ip });
    }
    const [yeniAy, eskiAy] = [g.cikisTarihi.slice(0, 7), eski?.cikis_tarihi.slice(0, 7)];
    const eskiTutar = eski?.bordroya_yaz ? eski : null;
    if (eskiAy && eskiAy !== yeniAy) await bordroEsitle(q, kullanici, ip, p, eskiAy, eskiTutar);
    await bordroEsitle(q, kullanici, ip, p, yeniAy, girdi.bordroyaYaz === true ? "HEPSİ" : !g.bordroyaYaz && eskiAy === yeniAy ? eskiTutar : null);
    return (await cikisGetir(q, personelId))!;
  });
}

export function cikisSil(havuz: Havuz, kullanici: string, ip: string | null, personelId: number): Promise<void> {
  return islem(havuz, async (q) => {
    const p = await personelGetir(q, personelId);
    const eski = await kayitGetir(q, personelId);
    if (!eski) return;
    if (await ayKilitliMi(q, p.firma_id, eski.cikis_tarihi)) throw new HttpHatasi(409, "ay-kilitli", `${eski.cikis_tarihi.slice(0, 7)} bordrosu kilitli; çıkış geri alınamaz.`);
    await q.query("DELETE FROM cikis_kaydi WHERE id = $1", [eski.id]);
    await denetimYaz(q, { kullanici, tablo: "cikis_kaydi", kayitId: Number(eski.id), islem: "SİL", eski, ip });
    await q.query("UPDATE personel SET isten_cikis = NULL, cikis_nedeni = NULL WHERE id = $1", [personelId]);
    await denetimYaz(q, { kullanici, tablo: "personel", kayitId: personelId, islem: "GÜNCELLE", eski: { isten_cikis: p.isten_cikis, cikis_nedeni: p.cikis_nedeni }, yeni: { isten_cikis: null, cikis_nedeni: null }, ip });
    await bordroEsitle(q, kullanici, ip, p, eski.cikis_tarihi.slice(0, 7), eski.bordroya_yaz ? eski : null);
  });
}

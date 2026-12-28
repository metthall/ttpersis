/**
 * İstihdam geçmişi (şema v13, Faz 10): aynı işverende önceki çalışma dönemleri. Kart son (içinde bulunulan) dönemi tutar;
 * bitmiş dönemler `istihdam_gecmisi`nde. Bir ay hangi döneme düşüyorsa bordro o dönemin giriş/çıkış tarihini kullanır.
 * Aynı ay içinde çıkıp yeniden girişte (iki dönem aynı aya düşer) her dönem ayrı bordro satırıdır (şema v15, "çift bordro"):
 * önceki dönemin satırı `bordro_satiri.istihdam_id` ile işaretlenir, ayın son dönemi NULL.
 */
import { aydakiDonemler } from "./bordro-saf.js";
import { denetle, ekle, guncelle, type Kayit } from "./kayitlar.js";
import type { Veritabani } from "./veritabani.js";

export interface IstihdamDonemi {
  ise_giris: string;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
}

export interface GecmisSatiri {
  id: number;
  personel_id: number;
  ise_giris: string;
  isten_cikis: string;
  cikis_nedeni: string | null;
  /** Dönemin şube/grup/ücret ve işe giriş devirleri (boş = kart). */
  sube_id: number | null;
  grup: string | null;
  ucret_kurus: number | null;
  ucret_sekli: "AYLIK" | "GÜNLÜK" | null;
  ise_giris_devir_kurus: number | null;
  ise_giris_au_devir_kurus: number | null;
}

const GECMIS_ALANLARI = `g.id, g.personel_id, g.ise_giris, g.isten_cikis, g.cikis_nedeni, g.sube_id, g.grup, g.ucret_kurus, g.ucret_sekli,
  g.ise_giris_devir_kurus, g.ise_giris_au_devir_kurus`;

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Personelin bitmiş dönemleri (eskiden yeniye). */
export function istihdamGecmisi(vt: Veritabani, personelId: number): GecmisSatiri[] {
  return vt.tum<GecmisSatiri>(
    `SELECT ${GECMIS_ALANLARI} FROM istihdam_gecmisi g WHERE g.personel_id = :p ORDER BY g.ise_giris`,
    { p: personelId });
}

/** Firmanın tüm geçmiş dönemleri: personel id -> dönemler (bordro ayı için toplu okuma). */
export function firmaIstihdamGecmisi(vt: Veritabani, firmaId: number): Map<number, GecmisSatiri[]> {
  const m = new Map<number, GecmisSatiri[]>();
  for (const g of vt.tum<GecmisSatiri>(
    `SELECT ${GECMIS_ALANLARI} FROM istihdam_gecmisi g
     JOIN personel p ON p.id = g.personel_id WHERE p.firma_id = :f ORDER BY g.ise_giris`, { f: firmaId })) {
    const l = m.get(g.personel_id) ?? [];
    l.push(g);
    m.set(g.personel_id, l);
  }
  return m;
}

/**
 * [bas, son] aralığına (ay) düşen dönem: kartın dönemi örtüşüyorsa o, değilse örtüşen en son geçmiş dönem; hiçbiri yoksa null.
 */
export function etkinDonem(
  kart: IstihdamDonemi, gecmis: ReadonlyArray<IstihdamDonemi> | undefined, bas: string, son: string,
): IstihdamDonemi | null {
  const ortusur = (d: IstihdamDonemi) => d.ise_giris <= son && (d.isten_cikis === null || d.isten_cikis >= bas);
  if (ortusur(kart)) return kart;
  const g = (gecmis ?? []).filter(ortusur);
  return g.length ? g[g.length - 1]! : null;
}

/**
 * Yeni bir dönem (geçmiş kaydı) eklendiğinde, onun çıkış ayında kart da başlıyorsa o ayın kayıtlı satırı (NULL = ayın son
 * dönemi) artık önceki döneme aittir: istihdam_id ile işaretlenir.
 */
export function satirAnahtariniTasi(vt: Veritabani, personelId: number, gecmisId: number, cikis: string, kartGiris: string): void {
  if (cikis.slice(0, 7) !== kartGiris.slice(0, 7)) return;
  const [yil, ay] = cikis.split("-").map(Number);
  vt.calistir(
    `UPDATE bordro_satiri SET istihdam_id = :g WHERE personel_id = :p AND istihdam_id IS NULL
       AND donem_id IN (SELECT id FROM bordro_donemi WHERE yil = :y AND ay = :a)`,
    { g: gecmisId, p: personelId, y: yil!, a: ay! });
}

/** `istihdam_gecmisi` kaydı kuralları: tarih biçimi, kartın dönemi ve diğer dönemlerle çakışmama. */
export function istihdamKontrol(vt: Veritabani, kayit: Kayit | null, id?: number): void {
  if (!kayit) return;
  const eski = id ? vt.tek<Kayit>("SELECT * FROM istihdam_gecmisi WHERE id = :id", { id }) : undefined;
  if (id && !eski) throw new Error("Kayıt bulunamadı");
  const y = { ...(eski ?? {}), ...kayit };
  if (eski && Number(eski.personel_id) !== Number(y.personel_id)) throw new Error("Dönemin personeli değiştirilemez");
  const p = vt.tek<{ ise_giris: string }>("SELECT ise_giris FROM personel WHERE id = :p", { p: Number(y.personel_id) });
  if (!p) throw new Error("Personel bulunamadı");
  const giris = String(y.ise_giris ?? "");
  const cikis = String(y.isten_cikis ?? "");
  if (!TARIH.test(giris) || !TARIH.test(cikis)) throw new Error("Giriş ve çıkış tarihi gerekli (YYYY-AA-GG)");
  if (cikis < giris) throw new Error("Çıkış tarihi girişten önce olamaz");
  if (cikis >= p.ise_giris) throw new Error(`Önceki dönem, karttaki işe giriş tarihinden (${p.ise_giris}) önce bitmeli`);
  const cakisan = vt.tek<{ ise_giris: string; isten_cikis: string }>(
    `SELECT ise_giris, isten_cikis FROM istihdam_gecmisi WHERE personel_id = :p AND id <> :id
       AND ise_giris <= :c AND isten_cikis >= :g`, { p: Number(y.personel_id), id: id ?? 0, g: giris, c: cikis });
  if (cakisan) throw new Error(`Bu dönem ${cakisan.ise_giris} – ${cakisan.isten_cikis} dönemiyle çakışıyor`);
}

/**
 * Yeniden işe giriş: kartın (çıkışı girilmiş) dönemi geçmişe taşınır, kart yeni girişle açılır. Varsa çıkış kaydı
 * (kıdem/ihbar) o dönemin kaydına JSON olarak saklanıp `cikis_kaydi`ndan kaldırılır. Tek işlem, denetim izli.
 */
export function yenidenIseGiris(vt: Veritabani, personelId: number, yeniGiris: string): void {
  if (!TARIH.test(yeniGiris)) throw new Error("Yeni işe giriş tarihi geçersiz");
  vt.islem(() => {
    const p = vt.tek<{ ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null } & Kayit>(
      `SELECT ise_giris, isten_cikis, cikis_nedeni, sube_id, grup, ucret_kurus, ucret_sekli, ise_giris_devir_kurus,
         ise_giris_au_devir_kurus FROM personel WHERE id = :p`, { p: personelId });
    if (!p) throw new Error("Personel bulunamadı");
    if (!p.isten_cikis) throw new Error("Kartta işten çıkış tarihi yok; yeniden giriş için önce çıkışı girin");
    if (yeniGiris <= p.isten_cikis) throw new Error(`Yeni giriş, çıkış tarihinden (${p.isten_cikis}) sonra olmalı`);
    const ck = vt.tek<Kayit & { id: number }>("SELECT * FROM cikis_kaydi WHERE personel_id = :p", { p: personelId });
    const kayit: Kayit = {
      personel_id: personelId, ise_giris: p.ise_giris, isten_cikis: p.isten_cikis, cikis_nedeni: p.cikis_nedeni,
      cikis_kaydi: ck ? JSON.stringify(ck) : null,
      // Bitmiş dönemin bordro bilgileri: kart yeni dönem için değiştirilebilir (aynı ayda iki satır bunlarla hesaplanır)
      sube_id: p.sube_id ?? null, grup: p.grup ?? null, ucret_kurus: p.ucret_kurus ?? null, ucret_sekli: p.ucret_sekli ?? null,
      ise_giris_devir_kurus: p.ise_giris_devir_kurus ?? null, ise_giris_au_devir_kurus: p.ise_giris_au_devir_kurus ?? null,
    };
    // Yeni dönemin işe giriş devri kartta elle girilir (Zirve "İşe Giriş Dev.Matrahı"); eski dönemin devri taşınmaz
    guncelle(vt, "personel", personelId, { ise_giris: yeniGiris, isten_cikis: null, cikis_nedeni: null,
      ise_giris_devir_kurus: 0, ise_giris_au_devir_kurus: 0 });
    istihdamKontrol(vt, kayit);
    satirAnahtariniTasi(vt, personelId, ekle(vt, "istihdam_gecmisi", kayit), p.isten_cikis, yeniGiris);
    if (ck) {
      vt.calistir("DELETE FROM cikis_kaydi WHERE id = :id", { id: ck.id });
      denetle(vt, "cikis_kaydi", ck.id, "SİL", ck);
    }
  });
}

export { aydakiDonemler };

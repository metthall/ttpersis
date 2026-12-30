/**
 * Veri kaynaklarından kendiliğinden veri çekme: sunucu açıkken çalışır (tarayıcı kapalı olsa da). Her kaynak kendi sıklığında okunur; içerik değişmişse
 * son veri `veri_kaynagi_veri`ye yazılır. İş tablolarına (personel, puantaj, bordro) YAZMAZ. TT_KAYNAK_ZAMANLAYICI=0 ile kapatılır.
 */
import type { Havuz } from "@bordro/db-pg";
import { belgeTemizle } from "../belge-oku/gelen.js";
import { PythonIsci, type Isci } from "../cikti/isci.js";
import type { Log } from "../log.js";
import type { Zamanlayici } from "../yedek-zamanlayici.js";
import { agOturumu, cek, dosyaTuru, hataMetni, type CekimSonucu, type KaynakTuru, type Tanim } from "./baglayici.js";
import { sheetOkuYetkili } from "../google/sheets.js";
import { gizliCoz } from "./gizli.js";
import { okunanHedef, tara, type Hedef } from "./klasor.js";
import { klasorBelgeleriOku } from "../belge-oku/gelen.js";
import { sgkRaporlariOku } from "./sgk-rapor.js";

const GECMIS = 200;
/** Ayrı işçi süreci: yavaş bir kaynak kullanıcıların Excel/PDF işlerini bekletmesin. */
let isci: Isci | null = null;
export const kaynakIscisi = (): Isci => (isci ??= new PythonIsci());

const calisan = new Map<number, Promise<void>>();
export const cekiliyor = (id: number): boolean => calisan.has(id);

export async function baglantiOku(db: Havuz, id: number): Promise<{ ayar: Record<string, unknown>; gizliMetin: string | null }> {
  const b = (await db.query("SELECT ayar, gizli FROM veri_kaynagi_baglanti WHERE kaynak_id = $1", [id])).rows[0];
  return { ayar: b?.ayar ?? { baslikSatiri: 1 }, gizliMetin: b?.gizli ?? null };   // 0040'ta tanımlanan klasörün ayar satırı yoktur
}

/** Kaynağı şimdi okur; aynı kaynak zaten okunuyorsa onun bitmesi beklenir. Bağlantı hatası fırlatılmaz, kaynağın durumuna yazılır. */
export function kaynakCek(db: Havuz, id: number): Promise<void> {
  const suren = calisan.get(id);
  if (suren) return suren;
  const p = calistir(db, id).finally(() => calisan.delete(id));
  calisan.set(id, p);
  return p;
}

async function calistir(db: Havuz, id: number): Promise<void> {
  const k = (await db.query("SELECT tur, hedef, klasor, desen, ayar_surum, durum, baglanti_hatasi FROM veri_kaynagi WHERE id = $1 AND aktif", [id])).rows[0];
  if (!k) return;
  const basla = Date.now(), surum = Number(k.ayar_surum);
  let gizli: string | null = null, sonuc: CekimSonucu | null = null, hata: string | null = null;
  try {
    const b = await baglantiOku(db, id);
    if (b.gizliMetin) gizli = gizliCoz(b.gizliMetin, id);
    const t: Tanim = { tur: k.tur as KaynakTuru, hedef: k.hedef as Hedef | null, klasor: k.klasor, desen: k.desen, ayar: b.ayar };
    const okunan = dosyaTuru(t.tur) && okunanHedef(t.hedef);
    if (okunan) await agOturumu(t, gizli, kaynakIscisi());
    if (dosyaTuru(t.tur)) await tara(db, { id, hedef: t.hedef, klasor: t.klasor!, desen: t.desen, secilen: t.ayar.dosyalar as string[] | null | undefined });
    if (okunan) sonuc = { bos: t.hedef === "belge" ? await klasorBelgeleriOku(db, kaynakIscisi(), id, t.klasor!) : (await sgkRaporlariOku(db, kaynakIscisi(), id, t.klasor!)).bilgi };   // tablo okunmaz: dosyalar kendi tablolarına artımlı yazılır
    else {
      const son = (await db.query("SELECT ozet FROM veri_kaynagi_veri WHERE kaynak_id = $1", [id])).rows[0]?.ozet as string | undefined;
      sonuc = await cek(t, gizli, kaynakIscisi(), son ?? null, {
        googleSheetsOku: (url, sayfaAdi) => sheetOkuYetkili(db, url, sayfaAdi, false),
      });
      if ("ozet" in sonuc && sonuc.ozet === son) sonuc = { ayni: true };
    }
  } catch (e) { hata = hataMetni(e, gizli); }

  if (hata !== null) {
    const r = await db.query("UPDATE veri_kaynagi SET durum = 'HATA', son_deneme = now(), baglanti_hatasi = $3, hata_sayisi = hata_sayisi + 1 WHERE id = $1 AND ayar_surum = $2", [id, surum, hata]);
    if (r.rowCount && !(k.durum === "HATA" && k.baglanti_hatasi === hata)) await gecmis(db, id, Date.now() - basla, "HATA", 0, hata);   // aynı hata her denemede yazılmaz
    return;
  }
  const s = sonuc!, taze = "ozet" in s ? s : null, bilgi = taze ? taze.bilgi : "bos" in s ? s.bos : null;
  // Tek ifade: kaynak bu arada düzenlendiyse (ayar_surum) ne durum ne veri yazılır
  const r = await db.query(`WITH g AS (
      UPDATE veri_kaynagi SET durum = 'BAGLI', son_deneme = now(), son_basari = now(), baglanti_hatasi = NULL, hata_sayisi = 0,
        son_degisim = CASE WHEN $3 THEN now() ELSE son_degisim END, son_satir = CASE WHEN $3 THEN $4 ELSE son_satir END, son_bilgi = COALESCE($5, CASE WHEN $3 THEN NULL ELSE son_bilgi END)
      WHERE id = $1 AND ayar_surum = $2 RETURNING id), v AS (
      INSERT INTO veri_kaynagi_veri (kaynak_id, sutunlar, satirlar, toplam, ozet, dosya_ad, dosya) SELECT id, $6::jsonb, $7::jsonb, $4, $8, $9, $10::bytea FROM g WHERE $3
      ON CONFLICT (kaynak_id) DO UPDATE SET sutunlar = EXCLUDED.sutunlar, satirlar = EXCLUDED.satirlar, toplam = EXCLUDED.toplam, ozet = EXCLUDED.ozet, dosya_ad = EXCLUDED.dosya_ad, dosya = EXCLUDED.dosya, zaman = now())
    SELECT id FROM g`,
    [id, surum, taze !== null, taze?.toplam ?? 0, bilgi, taze ? JSON.stringify(taze.sutunlar) : "[]", taze ? JSON.stringify(taze.satirlar) : "[]", taze?.ozet ?? "", taze?.dosyaAd ?? null, taze?.dosya ?? null]);
  if (r.rowCount && (taze || k.durum !== "BAGLI")) await gecmis(db, id, Date.now() - basla, taze ? "DEGISTI" : "AYNI", taze?.toplam ?? 0, bilgi);
}
async function gecmis(db: Havuz, id: number, sure: number, sonuc: string, satir: number, aciklama: string | null): Promise<void> {
  await db.query("INSERT INTO veri_kaynagi_calisma (kaynak_id, sure_ms, sonuc, satir, aciklama) SELECT id, $2, $3, $4, $5 FROM veri_kaynagi WHERE id = $1", [id, sure, sonuc, satir, aciklama]);
  await db.query(`DELETE FROM veri_kaynagi_calisma WHERE kaynak_id = $1 AND id < (SELECT id FROM veri_kaynagi_calisma WHERE kaynak_id = $1 ORDER BY id DESC OFFSET ${GECMIS - 1} LIMIT 1)`, [id]);
}

/** Sırası gelen kaynakları okur. Uzak kaynak hata verirse arası açılır (yanlış parola hesabı kilitletmesin); klasör her seferinde denenir. */
export async function bekleyenleriCek(db: Havuz): Promise<number> {
  const r = await db.query(`SELECT id FROM veri_kaynagi WHERE aktif AND siklik_dk > 0 AND (son_deneme IS NULL OR son_deneme <= now() - make_interval(secs =>
      CASE WHEN tur IN ('KLASOR','EXCEL_DOSYA') THEN siklik_dk ELSE LEAST(siklik_dk * power(2, LEAST(hata_sayisi, 6)), GREATEST(siklik_dk, 60)) END * 60 - 5)) ORDER BY son_deneme NULLS FIRST`);
  for (const { id } of r.rows) await kaynakCek(db, Number(id)).catch(() => undefined);
  return r.rows.length;
}

export function kaynakZamanlayiciBaslat(db: Havuz, log: Log, env: NodeJS.ProcessEnv = process.env): Zamanlayici | null {
  if (env.TT_KAYNAK_ZAMANLAYICI === "0") { log("bilgi", "veri kaynağı zamanlayıcısı kapalı"); return null; }
  let calisiyor = false, durdu = false, temizlik = 0;
  const kontrol = (): void => {
    if (calisiyor || durdu) return;
    calisiyor = true;
    if (Date.now() - temizlik > 86_400_000) { temizlik = Date.now(); void belgeTemizle(db).catch(() => { temizlik = 0; }); }
    void bekleyenleriCek(db).catch((e) => { if (!durdu) log("hata", "veri kaynakları okunamadı", { hata: (e as Error).message }); }).finally(() => { calisiyor = false; });
  };
  const t = setInterval(kontrol, 20_000); t.unref();
  setTimeout(kontrol, 5_000).unref();
  log("bilgi", "veri kaynağı zamanlayıcısı açık");
  return { durdur: () => { durdu = true; clearInterval(t); isci?.durdur(); isci = null; }, simdiKontrolEt: kontrol };
}

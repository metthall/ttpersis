/**
 * Çalışma alanı takvimi (`alan:takvim*`): alanın etkinlikleri + alandaki görevlerin son tarihleri + resmi tatiller.
 * Etkinliği DUZENLE üye (kişisel alanda sahibi) ekler/değiştirir; görev tarihleri ve tatiller salt okunur görünür.
 * Tek takvimin alana süzülmüş görünümüdür; ofis takvimi aynı tabloyu alan_id boşken kullanacak.
 */
import { type Havuz } from "@bordro/db-pg";
import { tatilMi } from "@bordro/db/tatil";
import { z } from "zod";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { alanKapisi } from "./calisma-alani.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const GUN = /^\d{4}-\d{2}-\d{2}$/;
const ZAMAN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

export interface AlanTakvimOgesi {
  id: string; kaynak: "etkinlik" | "gorev" | "evrak" | "tatil"; baslik: string; baslangic: string; bitis: string | null; tumGun: boolean;
  kayitId: number | null; aciklama: string | null; durum: string | null; renk: string | null; duzenlenebilir: boolean;
}

const gunEkle = (t: string, n: number) => { const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TATIL_ADLARI: Record<string, string> = { "01-01": "Yılbaşı", "04-23": "Ulusal Egemenlik ve Çocuk Bayramı", "05-01": "Emek ve Dayanışma Günü", "05-19": "Atatürk'ü Anma, Gençlik ve Spor Bayramı", "07-15": "Demokrasi ve Millî Birlik Günü", "08-30": "Zafer Bayramı", "10-29": "Cumhuriyet Bayramı" };

export const takvimKanallari = {
  async takvim(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, bas: z.string().regex(GUN), son: z.string().regex(GUN) }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    if (g.son < g.bas || g.son > gunEkle(g.bas, 400)) throw hata422("Tarih aralığı en çok 400 gün olabilir");
    const ogeler: AlanTakvimOgesi[] = [];
    const et = await db.query(
      `SELECT id, baslik, baslangic, bitis, tum_gun, renk, aciklama FROM takvim_etkinligi
        WHERE alan_id = $1 AND substr(baslangic,1,10) <= $3 AND substr(COALESCE(bitis, baslangic),1,10) >= $2 ORDER BY baslangic, id`, [g.alanId, g.bas, g.son]);
    for (const r of et.rows) ogeler.push({ id: `etkinlik:${r.id}`, kaynak: "etkinlik", baslik: r.baslik, baslangic: r.baslangic, bitis: r.bitis, tumGun: r.tum_gun, kayitId: Number(r.id), aciklama: r.aciklama, durum: null, renk: r.renk, duzenlenebilir: true });
    const gv = await db.query(
      `SELECT id, baslik, aciklama, durum, to_char(son_tarih,'YYYY-MM-DD') AS son FROM calisma_gorev
        WHERE alan_id = $1 AND son_tarih BETWEEN $2 AND $3 ORDER BY son_tarih, id`, [g.alanId, g.bas, g.son]);
    for (const r of gv.rows) ogeler.push({ id: `gorev:${r.id}`, kaynak: "gorev", baslik: `Görev: ${r.baslik}`, baslangic: r.son, bitis: null, tumGun: true, kayitId: Number(r.id), aciklama: r.aciklama, durum: r.durum, renk: null, duzenlenebilir: false });
    const ev = await db.query(
      `SELECT id, baslik, durum, tarih FROM calisma_oge WHERE alan_id = $1 AND tur = 'EVRAK' AND tarih BETWEEN $2 AND $3 AND COALESCE(durum,'') NOT IN ('TAMAM','IPTAL') ORDER BY tarih, id`, [g.alanId, g.bas, g.son]);
    for (const r of ev.rows) ogeler.push({ id: `evrak:${r.id}`, kaynak: "evrak", baslik: `Evrak: ${r.baslik}`, baslangic: r.tarih, bitis: null, tumGun: true, kayitId: Number(r.id), aciklama: null, durum: r.durum, renk: null, duzenlenebilir: false });
    for (let t = g.bas; t <= g.son; t = gunEkle(t, 1)) {
      if (tatilMi(t)) ogeler.push({ id: `tatil:${t}`, kaynak: "tatil", baslik: TATIL_ADLARI[t.slice(5)] ?? "Resmi tatil / dini bayram", baslangic: t, bitis: null, tumGun: true, kayitId: null, aciklama: null, durum: null, renk: null, duzenlenebilir: false });
    }
    return ogeler;
  },

  async takvimKaydet(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({
      id: id.optional(), alanId: id, baslik: z.string().trim().min(1).max(200), baslangic: z.string().regex(ZAMAN), bitis: z.string().regex(ZAMAN).nullish(),
      tumGun: z.boolean(), renk: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(), aciklama: z.string().max(2000).nullish(),
    }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    if (g.tumGun !== !g.baslangic.includes("T")) throw hata422("Tüm gün etkinliğinde saat olmaz, saatli etkinlikte saat zorunlu");
    if (g.bitis && g.bitis < g.baslangic) throw hata422("Bitiş başlangıçtan önce olamaz");
    if (g.id) {
      const r = await db.query("UPDATE takvim_etkinligi SET baslik=$3, baslangic=$4, bitis=$5, tum_gun=$6, renk=$7, aciklama=$8, guncelleme=now() WHERE id=$1 AND alan_id=$2",
        [g.id, g.alanId, g.baslik, g.baslangic, g.bitis ?? null, g.tumGun, g.renk ?? null, g.aciklama ?? null]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Etkinlik bulunamadı");
      return { id: g.id };
    }
    const r = (await db.query<{ id: number }>("INSERT INTO takvim_etkinligi (alan_id, baslik, baslangic, bitis, tum_gun, renk, aciklama, olusturan_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
      [g.alanId, g.baslik, g.baslangic, g.bitis ?? null, g.tumGun, g.renk ?? null, g.aciklama ?? null, k.kullaniciId])).rows[0]!;
    return { id: Number(r.id) };
  },

  async takvimSil(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    await db.query("DELETE FROM takvim_etkinligi WHERE id = $1 AND alan_id = $2", [g.id, g.alanId]);
  },
};

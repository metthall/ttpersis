/** Ücret kademeleri, bantlar ve görev → kademe eşlemesi (`ucret:yapi` ve yazma kanalları). Grup genelidir; ücret ve bordro değiştirmez. */
import { islem, type Sorgulayici } from "@bordro/db-pg";
import type { BantKaydi, UcretBandi, UcretKademesi, UcretYapisi } from "@bordro/db/ucret-bant";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { firmaSuzgeci, HttpHatasi } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { anahtarSql, bugun, gorevBul, GOREVLER_SQL } from "./gorev-anahtar.js";
import { dogrula, idT, kurusT, yururlukT } from "./ucret.js";

const kademeT = z.object({ id: idT.optional(), kod: z.string().trim().min(1, "Kademe kodu girin").max(20), ad: z.string().trim().min(1, "Kademe adı girin").max(120), sira: z.number().int().min(0).max(999) }).strict();
const bantT: z.ZodType<UcretBandi> = z.object({ altKurus: kurusT, ortaKurus: kurusT, ustKurus: kurusT }).strict().refine((b) => b.altKurus <= b.ortaKurus && b.ortaKurus <= b.ustKurus, "Alt, orta ve üst küçükten büyüğe olmalı");

/** Kademe, bant ve basamaklar bütün firmaların zam oranını ve terfi önerisini etkiler. */
export function grupYetkisi(c: Ctx): void {
  if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Bu kayıt bütün firmaları etkiler; tüm firmalara yetkili kullanıcı gerekir");
}
async function kademeVar(q: Sorgulayici, id: number): Promise<{ kod: string; ad: string; sira: number }> {
  const r = (await q.query<{ kod: string; ad: string; sira: number }>("SELECT kod, ad, sira FROM ucret_kademesi WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Kademe bulunamadı");
  return r;
}

export const ucretYapiKanallari = {
  async yapi(c: Ctx): Promise<UcretYapisi> {
    const [k, b, g] = [
      (await c.db.query<Omit<UcretKademesi, "bantlar">>("SELECT id, kod, ad, sira FROM ucret_kademesi ORDER BY sira, kod")).rows,
      (await c.db.query<{ kademe_id: number; yururluk: string; t: BantKaydi["tahakkukSekli"]; alt: string; orta: string; ust: string }>(
        "SELECT kademe_id, to_char(yururluk,'YYYY-MM-DD') AS yururluk, tahakkuk_sekli AS t, alt_kurus::text AS alt, orta_kurus::text AS orta, ust_kurus::text AS ust FROM ucret_bandi ORDER BY ucret_bandi.yururluk DESC, tahakkuk_sekli DESC")).rows,
      (await c.db.query<{ anahtar: string; ad: string; kisi: number; kademe_id: number | null }>(
        `SELECT COALESCE(x.anahtar, gk.gorev_anahtar) AS anahtar, COALESCE(x.ad, gk.gorev_ad) AS ad, COALESCE(x.kisi, 0) AS kisi, gk.kademe_id
           FROM (${GOREVLER_SQL}) x FULL JOIN gorev_kademesi gk ON gk.gorev_anahtar = x.anahtar ORDER BY 3 DESC, COALESCE(x.ad, gk.gorev_ad) COLLATE "tr-TR-x-icu"`, [firmaSuzgeci(c.kimlik!), bugun()])).rows,
    ];
    return {
      kademeler: k.map((x) => ({ ...x, id: Number(x.id), bantlar: b.filter((y) => Number(y.kademe_id) === Number(x.id)).map((y) => ({ yururluk: y.yururluk, tahakkukSekli: y.t, altKurus: Number(y.alt), ortaKurus: Number(y.orta), ustKurus: Number(y.ust) })) })),
      gorevler: g.map((x) => ({ anahtar: x.anahtar, ad: x.ad, kisi: x.kisi, kademeId: x.kademe_id === null ? null : Number(x.kademe_id) })),
    };
  },

  async kademeKaydet(c: Ctx, a: unknown[]): Promise<{ id: number }> {
    grupYetkisi(c);
    const g = dogrula(kademeT, a[0]), kullanici = c.kimlik!.kullaniciAdi, yeni = { kod: g.kod, ad: g.ad, sira: g.sira };
    return islem(c.db, async (q) => {
      const eski = g.id ? await kademeVar(q, g.id) : null;
      if ((await q.query("SELECT 1 FROM ucret_kademesi WHERE upper(btrim(kod)) = upper(btrim($1)) AND id IS DISTINCT FROM $2::bigint", [g.kod, g.id ?? null])).rowCount) throw new HttpHatasi(409, "kod-var", `${g.kod} kodlu kademe zaten var`);
      const id = Number((await q.query<{ id: number }>(g.id ? "UPDATE ucret_kademesi SET kod=$1, ad=$2, sira=$3 WHERE id=$4 RETURNING id" : "INSERT INTO ucret_kademesi (kod, ad, sira) VALUES ($1,$2,$3) RETURNING id", g.id ? [g.kod, g.ad, g.sira, g.id] : [g.kod, g.ad, g.sira])).rows[0]!.id);
      await denetimYaz(q, { kullanici, tablo: "ucret_kademesi", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", ...(eski ? { eski } : {}), yeni, ip: c.ip });
      return { id };
    });
  },

  async kademeSil(c: Ctx, a: unknown[]): Promise<null> {
    grupYetkisi(c);
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const eski = await kademeVar(q, id);
      const n = (await q.query("SELECT 1 FROM gorev_kademesi WHERE kademe_id = $1", [id])).rowCount;
      if (n) throw new HttpHatasi(409, "kademe-kullanimda", `Bu kademeye bağlı ${n} görev var; önce görevleri başka kademeye alın`);
      const bantlar = (await q.query("SELECT yururluk::text, tahakkuk_sekli, alt_kurus, orta_kurus, ust_kurus FROM ucret_bandi WHERE kademe_id = $1", [id])).rows;
      await q.query("DELETE FROM ucret_kademesi WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ucret_kademesi", kayitId: id, islem: "SİL", eski: { ...eski, bantlar }, ip: c.ip });
    });
    return null;
  },

  /** bant null: o yürürlükteki bant silinir. */
  async bantKaydet(c: Ctx, a: unknown[]): Promise<null> {
    grupYetkisi(c);
    const id = dogrula(idT, a[0]), yururluk = dogrula(yururlukT, a[1]), t = dogrula(z.enum(["NET", "BRÜT"]), a[2]), bant = a[3] == null ? null : dogrula(bantT, a[3]);
    await islem(c.db, async (q) => {
      await kademeVar(q, id);
      const eski = (await q.query<Record<string, string>>(`SELECT alt_kurus::text AS "altKurus", orta_kurus::text AS "ortaKurus", ust_kurus::text AS "ustKurus" FROM ucret_bandi WHERE kademe_id=$1 AND yururluk=$2 AND tahakkuk_sekli=$3`, [id, yururluk, t])).rows[0];
      if (!bant && !eski) return;
      if (bant) await q.query(`INSERT INTO ucret_bandi (kademe_id, yururluk, tahakkuk_sekli, alt_kurus, orta_kurus, ust_kurus) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (kademe_id, tahakkuk_sekli, yururluk) DO UPDATE SET alt_kurus=$4, orta_kurus=$5, ust_kurus=$6`, [id, yururluk, t, bant.altKurus, bant.ortaKurus, bant.ustKurus]);
      else await q.query("DELETE FROM ucret_bandi WHERE kademe_id=$1 AND yururluk=$2 AND tahakkuk_sekli=$3", [id, yururluk, t]);
      const kunye = { yururluk, tahakkukSekli: t };
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ucret_bandi", kayitId: id, islem: bant ? (eski ? "GÜNCELLE" : "EKLE") : "SİL", ...(eski ? { eski: { ...kunye, ...eski } } : {}), ...(bant ? { yeni: { ...kunye, ...bant } } : {}), ip: c.ip });
    });
    return null;
  },

  async gorevKademe(c: Ctx, a: unknown[]): Promise<null> {
    grupYetkisi(c);
    const ad = dogrula(z.string().min(1).max(200), a[0]), kademeId = a[1] == null ? null : dogrula(idT, a[1]);
    await islem(c.db, async (q) => {
      // Bağ kaldırılırken görev artık hiçbir kartta olmayabilir (son çalışan ayrılmış, adı değişmiş): kayıttaki anahtar yeter.
      const g = kademeId !== null ? await gorevBul(q, ad) : (await q.query<{ anahtar: string; ad: string }>(`SELECT gorev_anahtar AS anahtar, gorev_ad AS ad FROM gorev_kademesi WHERE gorev_anahtar = ${anahtarSql("$1::text")}`, [ad])).rows[0];
      if (!g) return;
      const eski = (await q.query<{ kademe_id: number }>("SELECT kademe_id FROM gorev_kademesi WHERE gorev_anahtar = $1 FOR UPDATE", [g.anahtar])).rows[0];
      if (kademeId === null) await q.query("DELETE FROM gorev_kademesi WHERE gorev_anahtar = $1", [g.anahtar]);
      else {
        await kademeVar(q, kademeId);
        await q.query("INSERT INTO gorev_kademesi (gorev_anahtar, gorev_ad, kademe_id) VALUES ($1,$2,$3) ON CONFLICT (gorev_anahtar) DO UPDATE SET gorev_ad=$2, kademe_id=$3", [g.anahtar, g.ad, kademeId]);
      }
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "gorev_kademesi", kayitId: kademeId ?? Number(eski?.kademe_id ?? 0), islem: kademeId === null ? "SİL" : eski ? "GÜNCELLE" : "EKLE", ...(eski ? { eski: { gorev: g.ad, kademeId: Number(eski.kademe_id) } } : {}), ...(kademeId ? { yeni: { gorev: g.ad, kademeId } } : {}), ip: c.ip });
    });
    return null;
  },
};

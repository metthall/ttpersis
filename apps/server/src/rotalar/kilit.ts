/**
 * Dönem kilidi: aynı firma + dönemi aynı anda tek kullanıcı düzenler. Süreli; her istekte/aralıklı yenilenir; süre dolunca düşer.
 * Model ayarlanabilir (`ayar` tablosu): 'kilit.model' (şimdilik yalnız 'DONEM'), 'kilit.sure_dk' (TTL).
 */
import type { Havuz } from "@bordro/db-pg";
import { jsonYanit } from "../http.js";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";
import { denetimYaz } from "../denetim.js";

async function kilitAyari(db: Havuz, varsayilanDk: number): Promise<number> {
  const r = await db.query<{ anahtar: string; deger: string }>("SELECT anahtar, deger FROM ayar WHERE anahtar IN ('kilit.model','kilit.sure_dk')");
  const m = new Map(r.rows.map((x) => [x.anahtar, x.deger]));
  const model = m.get("kilit.model") ?? "DONEM";
  if (model !== "DONEM") throw new HttpHatasi(501, "kilit-modeli-desteklenmiyor", `Kilit modeli '${model}' henüz uygulanmadı`);
  const sure = Number(m.get("kilit.sure_dk") ?? varsayilanDk);
  return Number.isFinite(sure) && sure > 0 ? sure : varsayilanDk;
}

function donemParam(g: Record<string, unknown>): { firmaId: number; yil: number; ay: number } {
  const firmaId = Number(g.firmaId), yil = Number(g.yil), ay = Number(g.ay);
  if (!Number.isSafeInteger(firmaId) || !Number.isSafeInteger(yil) || !Number.isSafeInteger(ay) || ay < 1 || ay > 12) {
    throw new HttpHatasi(400, "gecersiz-donem", "firmaId, yil, ay gerekli");
  }
  return { firmaId, yil, ay };
}

/** Çağıran bu dönemin süresi dolmamış kilidini tutuyor mu? */
/** 423 yanıtındaki ay etiketi: tek biçim "AA.YYYY" (istemci bu biçimi çözer). */
export const donemEtiketi = (yil: number, ay: number): string => `${String(ay).padStart(2, "0")}.${yil}`;
/** Dönem düzenleme kilidi yok hatası (423): eksik ayları ve firmayı istemciye bildirir, istemci kilidi alıp çağrıyı yineler. */
export const kilitYokHatasi = (firmaId: number, donemler: Array<[number, number]>, mesaj = "Önce dönem düzenleme kilidini alın (başka biri düzenliyor olabilir)"): HttpHatasi =>
  new HttpHatasi(423, "donem-kilidi-yok", mesaj, { firmaId, aylar: donemler.map(([y, a]) => donemEtiketi(y, a)) });

export async function kilitSahibiMi(db: Havuz, k: Kimlik, firmaId: number, yil: number, ay: number): Promise<boolean> {
  const r = await db.query("SELECT 1 FROM donem_kilidi WHERE firma_id=$1 AND yil=$2 AND ay=$3 AND kullanici_id=$4 AND bitis > now()", [firmaId, yil, ay, k.kullaniciId]);
  return r.rowCount === 1;
}

/** Kilidi alır ya da süresini uzatır; başkasındaysa 409. */
export async function donemKilidiAl(c: Ctx, yenileme: boolean, d: { firmaId: number; yil: number; ay: number }): Promise<{ bitis: Date; sureDk: number }> {
  c.firmaKontrol(d.firmaId);
  const sureDk = await kilitAyari(c.db, c.ayar.kilitSureDk);
  const k = c.kimlik!;
  const r = await c.db.query<{ bitis: Date }>(
    `INSERT INTO donem_kilidi (firma_id, yil, ay, kullanici_id, bitis) VALUES ($1,$2,$3,$4, now() + make_interval(mins => $5))
     ON CONFLICT (firma_id, yil, ay) DO UPDATE
        SET kullanici_id = EXCLUDED.kullanici_id, bitis = EXCLUDED.bitis,
            alinma = CASE WHEN donem_kilidi.kullanici_id = EXCLUDED.kullanici_id AND donem_kilidi.bitis > now() THEN donem_kilidi.alinma ELSE now() END
      WHERE donem_kilidi.bitis <= now() OR donem_kilidi.kullanici_id = EXCLUDED.kullanici_id
     RETURNING bitis`, [d.firmaId, d.yil, d.ay, k.kullaniciId, sureDk]);
  if (!r.rowCount) {
    const s = (await c.db.query<{ kullanici_adi: string; bitis: Date }>(
      "SELECT u.kullanici_adi, d.bitis FROM donem_kilidi d JOIN kullanici u ON u.id = d.kullanici_id WHERE firma_id=$1 AND yil=$2 AND ay=$3", [d.firmaId, d.yil, d.ay])).rows[0];
    throw new HttpHatasi(409, "donem-kilitli", "Dönem başka bir kullanıcı tarafından düzenleniyor (salt okunur)", { sahip: s?.kullanici_adi, bitis: s?.bitis });
  }
  if (!yenileme) await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "donem_kilidi", olay: "DONEM_KILIDI_ALINDI", yeni: d, ip: c.ip });
  return { bitis: r.rows[0]!.bitis, sureDk };
}

export const kilitRotalari: Rota[] = [
  { yontem: "POST", desen: "/api/kilit", izin: "bordro.yaz", yurut: async (c) => jsonYanit(c.yanit, 200, await donemKilidiAl(c, false, donemParam(await c.govde()))) },
  {
    yontem: "PUT", desen: "/api/kilit", izin: "bordro.yaz",
    async yurut(c) {
      const d = donemParam(await c.govde());
      if (!(await kilitSahibiMi(c.db, c.kimlik!, d.firmaId, d.yil, d.ay))) throw new HttpHatasi(409, "kilit-yok", "Kilit süresi dolmuş veya size ait değil; yeniden alın");
      jsonYanit(c.yanit, 200, await donemKilidiAl(c, true, d));
    },
  },
  {
    yontem: "DELETE", desen: "/api/kilit", izin: "bordro.yaz",
    async yurut(c) {
      const d = donemParam(Object.fromEntries(c.sorgu));
      c.firmaKontrol(d.firmaId);
      const r = await c.db.query("DELETE FROM donem_kilidi WHERE firma_id=$1 AND yil=$2 AND ay=$3 AND kullanici_id=$4", [d.firmaId, d.yil, d.ay, c.kimlik!.kullaniciId]);
      if (r.rowCount) await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "donem_kilidi", olay: "DONEM_KILIDI_BIRAKILDI", yeni: d, ip: c.ip });
      jsonYanit(c.yanit, 200, { birakildi: r.rowCount === 1 });
    },
  },
];

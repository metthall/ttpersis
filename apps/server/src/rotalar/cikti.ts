/** Çıktı uçları: iş kuyruğuna istek (RPC), durum/liste ve dosya indirme. Her uçta kimlik + rol + alan izni + firma yetkisi + denetim. */
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { aphbVerisiG, muhsgkVerisiG } from "@bordro/db/beyanname-saf";
import { TUR_IZINLERI, beyannameGirdisi, type CiktiTuru } from "../cikti/belgeler.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

const turler = Object.keys(TUR_IZINLERI) as [CiktiTuru, ...CiktiTuru[]];
const baslatSema = z.object({
  firmaId: z.number().int().positive(), yil: z.number().int().min(2000).max(2100), ay: z.number().int().min(1).max(12),
  tur: z.enum(turler), bicim: z.enum(["pdf", "xlsx", "xml"]),
  secenek: z.object({ personelIdler: z.array(z.number().int().positive()).max(2000).optional(), subeId: z.number().int().positive().optional(), personelId: z.number().int().positive().optional(),
    tasarim: z.enum(["klasik_yatay", "ozet_dikey", "detayli_yatay", "kisi_bordro_dikey", "nokta_vuruslu"]).optional() }).strict().nullish(),
}).strict();

function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}

/** `cikti:baslat(firmaId, yil, ay, tur, bicim, secenek?)` → { isId } */
export async function ciktiBaslat(c: Ctx, a: unknown[]): Promise<{ isId: number }> {
  const k = c.kimlik!;
  const g = dogrula(baslatSema, { firmaId: a[0], yil: a[1], ay: a[2], tur: a[3], bicim: a[4], secenek: a[5] });
  const t = TUR_IZINLERI[g.tur];
  for (const iz of t.izinler) if (!izinVar(k, iz)) throw new HttpHatasi(403, "izin-yok", `Bu çıktı için izniniz yok (${iz})`);
  if (!firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: g.firmaId });
  if (!t.bicimler.includes(g.bicim)) throw new HttpHatasi(422, "gecersiz-girdi", `Bu çıktı ${t.bicimler.join("/")} biçiminde alınır`);
  if (g.tur === "cikis") {
    // çıkış dökümü personel bazlı: personelin firması seçilen firmayla aynı olmalı (başka firma varlığı sızmaz → 404)
    const p = (await c.db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [g.secenek?.personelId ?? 0])).rows[0];
    if (!p || Number(p.firma_id) !== g.firmaId) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  }
  if (g.secenek?.personelIdler?.length) {
    const n = Number((await c.db.query<{ n: string }>("SELECT count(*)::text n FROM personel WHERE firma_id = $1 AND id = ANY($2::bigint[])", [g.firmaId, g.secenek.personelIdler])).rows[0]!.n);
    if (n !== new Set(g.secenek.personelIdler).size) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  }
  let isId: number;
  try { isId = await c.kuyruk.ekle(k.kullaniciId, g.firmaId, g.tur, g.bicim, g.yil, g.ay, { ...g.secenek, tcGoster: izinVar(k, "alan.tc"), ibanGoster: izinVar(k, "alan.iban") }); }
  catch (e) { if ((e as { kod?: string }).kod === "cok-istek") throw new HttpHatasi(429, "cok-istek", (e as Error).message); throw e; }
  await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "cikti_isi", kayitId: isId, olay: "CIKTI_ISTENDI", yeni: { tur: g.tur, bicim: g.bicim, firmaId: g.firmaId, yil: g.yil, ay: g.ay }, ip: c.ip });
  return { isId };
}

interface IsSatiri { id: number; kullanici_id: number; firma_id: number; tur: string; bicim: string; durum: string; taslak: boolean; dosya_adi: string | null; hata: string | null; olusturma: string; bitis: string | null; boyut: number | null; var: boolean }
const SUTUN = "id, kullanici_id, firma_id, tur, bicim, durum, taslak, dosya_adi, hata, olusturma, bitis, octet_length(icerik) AS boyut, (icerik IS NOT NULL) AS var";

async function isGetir(c: Ctx, isId: unknown): Promise<IsSatiri> {
  const k = c.kimlik!;
  const id = dogrula(z.number().int().positive(), isId);
  const s = (await c.db.query<IsSatiri>(`SELECT ${SUTUN} FROM cikti_isi WHERE id = $1`, [id])).rows[0];
  // yalnız isteyen kullanıcı (ya da kullanıcı yöneticisi) ve yine firma yetkisi sürüyorsa; aksi "yok"
  if (!s || (Number(s.kullanici_id) !== k.kullaniciId && !izinVar(k, "kullanici.yonet")) || !firmaErisimi(k, Number(s.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Çıktı işi bulunamadı");
  return s;
}
const goster = (s: IsSatiri) => ({ isId: Number(s.id), tur: s.tur, bicim: s.bicim, durum: s.durum, taslak: s.taslak, dosyaAdi: s.dosya_adi, hata: s.hata, olusturma: s.olusturma, bitis: s.bitis, boyut: s.boyut == null ? null : Number(s.boyut), indirilebilir: s.durum === "TAMAM" && s.var });

const donemSema = z.object({ firmaId: z.number().int().positive(), yil: z.number().int().min(2000).max(2100), ay: z.number().int().min(1).max(12) });

/** Beyanname ekran verisi (TC içerir → alan.tc + alan.ucret + bordro.oku + rapor.oku). */
async function beyannameVerisi(c: Ctx, a: unknown[], muhsgk: boolean) {
  const k = c.kimlik!;
  const g = dogrula(donemSema, { firmaId: a[0], yil: a[1], ay: a[2] });
  for (const iz of TUR_IZINLERI["aphb-xml"].izinler) if (!izinVar(k, iz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${iz})`);
  if (!firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: g.firmaId });
  const girdi = await beyannameGirdisi(c.db, g.firmaId, g.yil, g.ay);
  return muhsgk ? muhsgkVerisiG(girdi, g.firmaId, g.yil, g.ay) : aphbVerisiG(girdi, g.firmaId, g.yil, g.ay);
}

export const ciktiKanallari = {
  aphb: (c: Ctx, a: unknown[]) => beyannameVerisi(c, a, false),
  muhsgk: (c: Ctx, a: unknown[]) => beyannameVerisi(c, a, true),
  baslat: ciktiBaslat,
  async durum(c: Ctx, a: unknown[]) { return goster(await isGetir(c, a[0])); },
  async liste(c: Ctx) {
    const k = c.kimlik!;
    const r = await c.db.query<IsSatiri>(`SELECT ${SUTUN} FROM cikti_isi WHERE kullanici_id = $1 ORDER BY id DESC LIMIT 50`, [k.kullaniciId]);
    return r.rows.filter((s) => firmaErisimi(k, Number(s.firma_id))).map(goster);
  },
};

export const ciktiRotalari: Rota[] = [{
  yontem: "GET", desen: "/api/cikti/:id/indir",
  async yurut(c) {
    const s = await isGetir(c, Number(c.params.id));
    if (s.durum !== "TAMAM" || !s.var) throw new HttpHatasi(409, "cikti-hazir-degil", s.durum === "HATA" ? (s.hata ?? "Çıktı üretilemedi") : "Çıktı henüz hazır değil ya da süresi doldu");
    const d = (await c.db.query<{ icerik: Buffer; mime: string; dosya_adi: string }>("SELECT icerik, mime, dosya_adi FROM cikti_isi WHERE id = $1", [s.id])).rows[0]!;
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "cikti_isi", kayitId: Number(s.id), olay: "CIKTI_INDIRILDI", yeni: { tur: s.tur, firmaId: Number(s.firma_id) }, ip: c.ip });
    const ad = encodeURIComponent(d.dosya_adi);
    c.yanit.writeHead(200, { "content-type": d.mime, "content-length": d.icerik.length, "content-disposition": `attachment; filename="cikti"; filename*=UTF-8''${ad}` });
    c.yanit.end(d.icerik);
  },
}];

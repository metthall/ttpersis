/**
 * Dokümanlar (Ofis Araçları): Word, Excel ve PDF dosyalarını sürümlü saklar. Kanallar `dokuman:*`; dosya tarayıcıdan
 * `/api/yukle?amac=dokuman` ile gelir, kanala `yukleme:<kimlik>` olarak verilir; indirme `GET /api/dokuman/:id/:no`.
 * Firma kapsamı: firma_id dolu doküman yalnız o firmaya erişimi olana, boş (genel) doküman `dokuman.oku` izni olan herkese görünür.
 * Sürümler silinmez; eski sürüme dönüş, o içeriği YENİ sürüm olarak ekler (geçmiş korunur). Denetim izine içerik yazılmaz.
 * Web'de "dışarıda aç" = indir, düzenle, "yeni sürüm yükle" (üzerine yazılmaz).
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx, Rota } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

const idT = z.number().int().positive();
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const yaz = (k: Kimlik) => { if (!izinVar(k, "dokuman.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (dokuman.yaz)"); };
const TURLER: Record<string, "DOCX" | "XLSX" | "PDF"> = { docx: "DOCX", xlsx: "XLSX", xlsm: "XLSX", pdf: "PDF" };
const turBul = (dosyaAdi: string): "DOCX" | "XLSX" | "PDF" => {
  const t = TURLER[(/\.([A-Za-z0-9]{1,5})$/.exec(dosyaAdi)?.[1] ?? "").toLowerCase()];
  if (!t) throw hata422("Yalnız Word (.docx), Excel (.xlsx, .xlsm) ve PDF saklanır");
  return t;
};
const klasorTemiz = (s: string | undefined) => (s ?? "").replace(/\\/g, "/").split("/").map((p) => p.trim()).filter(Boolean).join("/").slice(0, 120);
const SUTUN = `d.id, d.firma_id, d.klasor, d.ad, d.tur, d.guncel_no, d.olusturan,
  to_char(d.guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme, s.boyut::int AS boyut, s.kullanici AS son_kullanici, s.aciklama AS son_aciklama`;

export interface DokumanBilgisi {
  id: number; firma_id: number | null; klasor: string; ad: string; tur: "DOCX" | "XLSX" | "PDF"; guncel_no: number;
  olusturan: string; guncelleme: string; boyut: number; son_kullanici: string; son_aciklama: string | null;
}
export interface DokumanSurumu { id: number; no: number; dosya_adi: string; boyut: number; aciklama: string | null; kullanici: string; olusturma: string; guncel: boolean }

async function kayit(q: Sorgulayici, id: number): Promise<{ id: number; firma_id: number | null; guncel_no: number; ad: string; klasor: string; tur: string }> {
  const r = (await q.query("SELECT id, firma_id, guncel_no, ad, klasor, tur FROM dokuman WHERE id = $1", [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Doküman bulunamadı");
  return { ...r, id: Number(r.id), firma_id: r.firma_id === null ? null : Number(r.firma_id) };
}
function okuKapisi(k: Kimlik, firmaId: number | null): void {
  if (!izinVar(k, "dokuman.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (dokuman.oku)");
  if (firmaId !== null && !firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
}
function yazKapisi(k: Kimlik, firmaId: number | null): void {
  yaz(k);
  okuKapisi(k, firmaId);
}

async function yuklemeOku(c: Ctx, yol: string): Promise<{ dosyaAdi: string; icerik: Buffer }> {
  const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "dokuman");
  try { return { dosyaAdi: g.dosyaAdi, icerik: await readFile(g.yol) }; } finally { await g.bitir(); }
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export const dokumanKanallari = {
  /** firmaId verilirse o firmanın + genel dokümanlar; verilmezse erişilebilen bütün firmaların + genel. */
  async liste(c: Ctx, a: unknown[]): Promise<DokumanBilgisi[]> {
    const [firmaId] = dogrula(z.tuple([idT.nullish()]), a);
    const k = c.kimlik!;
    okuKapisi(k, firmaId ?? null);
    const r = (await c.db.query(
      `SELECT ${SUTUN} FROM dokuman d JOIN dokuman_surum s ON s.dokuman_id = d.id AND s.no = d.guncel_no
       WHERE ($1::bigint IS NULL OR d.firma_id IS NULL OR d.firma_id = $1) ORDER BY d.klasor, d.ad`, [firmaId ?? null])).rows;
    return r.filter((x) => x.firma_id === null || firmaErisimi(k, Number(x.firma_id))).map((x) => ({ ...x, id: Number(x.id), firma_id: x.firma_id === null ? null : Number(x.firma_id) }));
  },
  async surumler(c: Ctx, a: unknown[]): Promise<DokumanSurumu[]> {
    const [id] = dogrula(z.tuple([idT]), a);
    const d = await kayit(c.db, id);
    okuKapisi(c.kimlik!, d.firma_id);
    const r = (await c.db.query(
      `SELECT id, no, dosya_adi, boyut::int AS boyut, aciklama, kullanici, to_char(olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS olusturma
       FROM dokuman_surum WHERE dokuman_id = $1 ORDER BY no DESC`, [id])).rows;
    return r.map((x) => ({ ...x, id: Number(x.id), guncel: x.no === d.guncel_no }));
  },
  async ekle(c: Ctx, a: unknown[]): Promise<number> {
    const [firmaId, ayar, yol] = dogrula(z.tuple([idT.nullable(), z.object({ ad: z.string().trim().min(1).max(120).optional(), klasor: z.string().optional(), aciklama: z.string().max(300).optional() }), z.string()]), a);
    const k = c.kimlik!;
    yazKapisi(k, firmaId);
    const { dosyaAdi, icerik } = await yuklemeOku(c, yol);
    const tur = turBul(dosyaAdi);
    const ad = ayar.ad ?? dosyaAdi;
    return await islem(c.db as Havuz, async (q) => {
      const id = Number((await q.query(
        "INSERT INTO dokuman (firma_id, klasor, ad, tur, olusturan) VALUES ($1,$2,$3,$4,$5) RETURNING id", [firmaId, klasorTemiz(ayar.klasor), ad, tur, k.kullaniciAdi])).rows[0]!.id);
      await q.query("INSERT INTO dokuman_surum (dokuman_id, no, dosya_adi, boyut, sha256, icerik, aciklama, kullanici) VALUES ($1,1,$2,$3,$4,$5,$6,$7)",
        [id, dosyaAdi, icerik.length, sha(icerik), icerik, ayar.aciklama ?? null, k.kullaniciAdi]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "dokuman", kayitId: id, islem: "EKLE", yeni: { firma_id: firmaId, ad, tur, boyut: icerik.length }, ip: c.ip });
      return id;
    });
  },
  async surumEkle(c: Ctx, a: unknown[]): Promise<number> {
    const [id, yol, aciklama] = dogrula(z.tuple([idT, z.string(), z.string().max(300).nullish()]), a);
    const k = c.kimlik!;
    const { dosyaAdi, icerik } = await yuklemeOku(c, yol);
    return await islem(c.db as Havuz, async (q) => {
      await q.query("SELECT 1 FROM dokuman WHERE id = $1 FOR UPDATE", [id]);
      const d = await kayit(q, id);
      yazKapisi(k, d.firma_id);
      if (turBul(dosyaAdi) !== d.tur) throw hata422(`Yeni sürüm aynı türde olmalı (${d.tur})`);
      const no = d.guncel_no + 1;
      await q.query("INSERT INTO dokuman_surum (dokuman_id, no, dosya_adi, boyut, sha256, icerik, aciklama, kullanici) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [id, no, dosyaAdi, icerik.length, sha(icerik), icerik, aciklama ?? null, k.kullaniciAdi]);
      await q.query("UPDATE dokuman SET guncel_no = $2, guncelleme = now() WHERE id = $1", [id, no]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "dokuman", kayitId: id, islem: "EKLE", olay: "SURUM_EKLENDI", yeni: { no, boyut: icerik.length }, ip: c.ip });
      return no;
    });
  },
  async geriAl(c: Ctx, a: unknown[]): Promise<number> {
    const [id, no] = dogrula(z.tuple([idT, idT]), a);
    const k = c.kimlik!;
    return await islem(c.db as Havuz, async (q) => {
      await q.query("SELECT 1 FROM dokuman WHERE id = $1 FOR UPDATE", [id]);
      const d = await kayit(q, id);
      yazKapisi(k, d.firma_id);
      if (no === d.guncel_no) throw hata422("Bu zaten şimdiki sürüm");
      const s = (await q.query<{ dosya_adi: string; boyut: string; sha256: string }>("SELECT dosya_adi, boyut, sha256 FROM dokuman_surum WHERE dokuman_id = $1 AND no = $2", [id, no])).rows[0];
      if (!s) throw new HttpHatasi(404, "bulunamadi", "Sürüm bulunamadı");
      const yeni = d.guncel_no + 1;
      await q.query(
        `INSERT INTO dokuman_surum (dokuman_id, no, dosya_adi, boyut, sha256, icerik, aciklama, kullanici)
         SELECT dokuman_id, $3, dosya_adi, boyut, sha256, icerik, $4, $5 FROM dokuman_surum WHERE dokuman_id = $1 AND no = $2`,
        [id, no, yeni, `v${no} sürümüne dönüldü`, k.kullaniciAdi]);
      await q.query("UPDATE dokuman SET guncel_no = $2, guncelleme = now() WHERE id = $1", [id, yeni]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "dokuman", kayitId: id, islem: "EKLE", olay: "SURUME_DONULDU", yeni: { donulen: no, yeniNo: yeni }, ip: c.ip });
      return yeni;
    });
  },
  async guncelle(c: Ctx, a: unknown[]): Promise<void> {
    const [id, ayar] = dogrula(z.tuple([idT, z.object({ ad: z.string().trim().min(1).max(120).optional(), klasor: z.string().optional() })]), a);
    const k = c.kimlik!;
    await islem(c.db as Havuz, async (q) => {
      const d = await kayit(q, id);
      yazKapisi(k, d.firma_id);
      const ad = ayar.ad ?? d.ad, klasor = ayar.klasor === undefined ? d.klasor : klasorTemiz(ayar.klasor);
      await q.query("UPDATE dokuman SET ad = $2, klasor = $3, guncelleme = now() WHERE id = $1", [id, ad, klasor]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "dokuman", kayitId: id, islem: "GÜNCELLE", eski: { ad: d.ad, klasor: d.klasor }, yeni: { ad, klasor }, ip: c.ip });
    });
  },
  async sil(c: Ctx, a: unknown[]): Promise<void> {
    const [id] = dogrula(z.tuple([idT]), a);
    const k = c.kimlik!;
    await islem(c.db as Havuz, async (q) => {
      const d = await kayit(q, id);
      yazKapisi(k, d.firma_id);
      await q.query("DELETE FROM dokuman WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "dokuman", kayitId: id, islem: "SİL", eski: { ad: d.ad, tur: d.tur, firma_id: d.firma_id }, ip: c.ip });
    });
  },
};

export const dokumanRotalari: Rota[] = [{
  yontem: "GET", desen: "/api/dokuman/:id/:no",
  async yurut(c) {
    const k = c.kimlik!;
    const id = Number(c.params.id), no = Number(c.params.no);
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(no) || no <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik");
    const d = await kayit(c.db, id);
    okuKapisi(k, d.firma_id);
    const s = (await c.db.query<{ icerik: Buffer; dosya_adi: string }>("SELECT icerik, dosya_adi FROM dokuman_surum WHERE dokuman_id = $1 AND no = $2", [id, no])).rows[0];
    if (!s) throw new HttpHatasi(404, "bulunamadi", "Sürüm bulunamadı");
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "dokuman", kayitId: id, olay: "DOKUMAN_INDIRILDI", yeni: { no }, ip: c.ip });
    const uzanti = (/\.([A-Za-z0-9]{1,5})$/.exec(s.dosya_adi)?.[1] ?? "").toLowerCase();
    const mime: Record<string, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12" };
    c.yanit.writeHead(200, {
      "content-type": mime[uzanti] ?? "application/octet-stream", "content-length": s.icerik.length, "x-content-type-options": "nosniff",
      "content-disposition": `attachment; filename="dokuman"; filename*=UTF-8''${encodeURIComponent(s.dosya_adi)}`,
    });
    c.yanit.end(s.icerik);
  },
}];

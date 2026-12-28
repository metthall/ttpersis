/**
 * Bordro farkının nedenini ayırır (YALNIZ SAYI çıktısı; ad/TC/firma adı/kişi tutarı yazmaz).
 *  A = SQLite'ta KAYITLI sonuç, B = masaüstü motorunun bugünkü yeniden hesabı (geçici kopya, en yeni şemaya yükseltilmiş), C = sunucu motorunun yeniden hesabı (TT_PG_DATABASE'deki taşınmış veri).
 *  Kullanım: TT_PG_DATABASE=<taşınmış geçici veritabanı> npx tsx scripts/fark-ayir.ts <bordro.db>
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Veritabani, bordroGetir as sqliteGetir } from "@bordro/db";
import { envYukle, havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { fileURLToPath } from "node:url";
import { bordroGetir as pgGetir } from "../src/bordro/servis.js";
import { duzlestir, alanAdi } from "../src/tasima/bordro-dogrula.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const yol = process.argv[2]!;
const klasor = mkdtempSync(join(tmpdir(), "fark-ayir-"));
const kopya = join(klasor, basename(yol));
copyFileSync(yol, kopya); for (const e of ["-wal", "-shm"]) if (existsSync(yol + e)) copyFileSync(yol + e, kopya + e);
const vt = new Veritabani(kopya, { kullanici: "fark-ayir" });
vt.migrasyonUygula();   // yalnız GEÇİCİ kopya yükselir

type Harita = Map<string, number>;
const duz = (o: unknown): Harita => { const m: Harita = new Map(); duzlestir(o, "", m); return m; };
/** x'in yapraklarına göre y'den en az 1 kuruş farklı alanlar (x'te olmayan alan yok sayılır; y'de olmayan = 0 sayılır). */
const farklar = (x: Harita, y: Harita): string[] => { const f: string[] = []; for (const [k, v] of x) { const w = y.get(k); if (Math.round(Math.abs(v - (w ?? 0)) * 100) >= 1) f.push(k); } return f; };

const aylar = vt.tum<{ firma_id: number; yil: number; ay: number }>(
  "SELECT DISTINCT s.firma_id, d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE d.puantaj_no = 1 ORDER BY d.yil, d.ay, s.firma_id");
const havuz = havuzOlustur(pgYapilandirmasi());
const istemci = await havuz.connect();
await istemci.query("BEGIN");

interface Sayac { satir: number; ab: number; bc: number; ac: number; bayat: number; sunucuFarki: number; bcAlan: Map<string, number>; abAlan: Map<string, number> }
const yeni = (): Sayac => ({ satir: 0, ab: 0, bc: 0, ac: 0, bayat: 0, sunucuFarki: 0, bcAlan: new Map(), abAlan: new Map() });
const tablo = new Map<string, Sayac>();
const art = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
let eksikB = 0, eksikC = 0;
const girdiFark = new Map<string, number>();   // B≠C satırlarında FARKLI olan GİRDİ alanlarının adları (değer yazılmaz)
const stripSonuc = (o: unknown) => { const { sonuc: _s, hata: _h, ...r } = o as Record<string, unknown>; return r; };

try {
  for (const { firma_id: f, yil, ay } of aylar) {
    const kayitli = vt.tum<{ personel_id: number; istihdam_id: number | null; kilitli: number; sonuc: string }>(
      `SELECT b.personel_id, b.istihdam_id, (d.durum = 'KİLİTLİ') AS kilitli, b.sonuc FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
        WHERE s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1`, { f, y: yil, a: ay });
    if (!kayitli.length) continue;
    const durumlar = vt.tum<{ id: number; durum: string }>("SELECT d.id, d.durum FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = :f AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1", { f, y: yil, a: ay });
    // B: masaüstü yeniden hesabı (kilitliyse geçici olarak taslak yapılır, sonra eski haline döner)
    vt.db.exec(`UPDATE bordro_donemi SET durum = 'TASLAK' WHERE id IN (${durumlar.map((d) => d.id).join(",")})`);
    const b = sqliteGetir(vt, f, yil, ay);
    for (const d of durumlar) vt.db.prepare("UPDATE bordro_donemi SET durum = ? WHERE id = ?").run(d.durum, d.id);
    const bMap = new Map(b.satirlar.map((s) => [s.anahtar, s]));
    // C: sunucu yeniden hesabı (SAVEPOINT içinde, geri alınır)
    await istemci.query("SAVEPOINT fa");
    let cMap = new Map<string, { sonuc?: unknown; hata?: unknown }>();
    try {
      await istemci.query(`UPDATE bordro_donemi d SET durum = 'TASLAK' FROM sube s WHERE s.id = d.sube_id AND s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1`, [f, yil, ay]);
      const c = await pgGetir(istemci, f, yil, ay);
      cMap = new Map(c.satirlar.map((s) => [s.anahtar, s as { sonuc?: unknown; hata?: unknown }]));
    } finally { await istemci.query("ROLLBACK TO SAVEPOINT fa"); await istemci.query("RELEASE SAVEPOINT fa"); }

    for (const k of kayitli) {
      const anahtar = k.istihdam_id == null ? String(k.personel_id) : `${k.personel_id}-${k.istihdam_id}`;
      const bs = bMap.get(anahtar), cs = cMap.get(anahtar);
      if (!bs || !bs.sonuc) { eksikB++; continue; }
      if (!cs || !cs.sonuc) { eksikC++; continue; }
      const A = duz(JSON.parse(k.sonuc)), B = duz(bs.sonuc), C = duz(cs.sonuc);
      const ab = farklar(A, B), bc = farklar(B, C), ac = farklar(A, C);
      const anah = `${yil}-${String(ay).padStart(2, "0")} ${k.kilitli ? "KİLİTLİ" : "TASLAK"}`;
      const s = tablo.get(anah) ?? yeni(); tablo.set(anah, s);
      s.satir++; if (!ab.length) s.ab++; if (!bc.length) s.bc++; if (!ac.length) s.ac++;
      if (ab.length && !bc.length) s.bayat++;         // B=C, A farklı → kayıtlı değer bayat
      if (bc.length) { s.sunucuFarki++;
        const bg = stripSonuc(bs) as Record<string, unknown>, cg = stripSonuc(cs) as Record<string, unknown>;
        { const bp = (bg.puantaj ?? {}) as Record<string, unknown>, cp = (cg.puantaj ?? {}) as Record<string, unknown>; for (const key of new Set([...Object.keys(bp), ...Object.keys(cp)])) if (JSON.stringify(bp[key]) !== JSON.stringify(cp[key])) art(girdiFark, `puantaj.${key}`); }
        art(girdiFark, `devirKaynagi ${String(bg.devirKaynagi).slice(0, 40)} → ${String(cg.devirKaynagi).slice(0, 40)}`);
        for (const key of new Set([...Object.keys(bg), ...Object.keys(cg)])) if (JSON.stringify(bg[key]) !== JSON.stringify(cg[key])) art(girdiFark, `${yil}-${String(ay).padStart(2, "0")} ${key}`); for (const x of new Set(bc.map(alanAdi))) art(s.bcAlan, x); }
      if (ab.length) for (const x of new Set(ab.map(alanAdi))) art(s.abAlan, x);
    }
  }
} finally { await istemci.query("ROLLBACK"); istemci.release(); await havuz.end(); vt.kapat(); try { rmSync(klasor, { recursive: true, force: true }); } catch { /* kilit */ } }

const ozet = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}×${v}`).join(", ");
console.log("dönem+durum        satır   A=B   B=C   A=C  bayatKayıt(B=C,A≠B)  sunucuFarkı(B≠C)");
for (const [k, s] of [...tablo].sort()) console.log(`${k.padEnd(18)} ${String(s.satir).padStart(5)} ${String(s.ab).padStart(5)} ${String(s.bc).padStart(5)} ${String(s.ac).padStart(5)} ${String(s.bayat).padStart(14)} ${String(s.sunucuFarki).padStart(16)}${s.sunucuFarki ? `   B≠C alanları: ${ozet(s.bcAlan)}` : ""}${s.satir - s.ab ? `   A≠B alanları: ${ozet(s.abAlan)}` : ""}`);
console.log("B≠C satırlarında farklı GİRDİ alanları:", [...girdiFark].map(([k, v]) => `${k}×${v}`).join(", ") || "yok");
console.log(`eksik: masaüstü hesabında ${eksikB}, sunucuda ${eksikC}`);

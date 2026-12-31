/**
 * Norm Kadro Excel şablonu, toplu Excel hedef aktarımı (önizleme + uygula) ve yönetim raporu (Excel / PDF).
 * Formül enjeksiyon korumalıdır (`excelMetin`); ücret sütunları yalnız `alan.ucret` + `bordro.oku` varsa rapora eklenir.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { islem, type Havuz } from "@bordro/db-pg";
import { bolgeBirimKirilimHesapla } from "@bordro/db/norm-kadro-saf";
import type {
  NormCiktiSonuc,
  NormExcelOnizleme,
  NormExcelOnizlemeSatiri,
  NormKirilimSatiri,
} from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaSuzgeci, izinVar } from "../kimlik.js";
import { dosyaAdiTemizle, geciciDosya } from "../rotalar/yukleme.js";
import { anahtarSql } from "../rpc/gorev-anahtar.js";
import { yuklemeKimligi } from "../rpc/pdks.js";
import type { Ctx } from "../sunucu.js";
import { dogrula, normKadroDetay, normTalepListe } from "./norm-servis.js";

const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const iki = (n: number) => String(n).padStart(2, "0");
const excelMetin = (s: string | null | undefined): string => {
  const v = s ?? "";
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
};
const tlMetin = (kurus: number | null | undefined): string | null => (kurus == null ? null : (kurus / 100).toFixed(2));
const yuzdeMetin = (v: number | null | undefined): string => (v == null ? "—" : `%${v.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`);

const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);

export async function normExcelSablon(c: Ctx, a: unknown[]): Promise<NormCiktiSonuc> {
  const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a);
  const ozet = await normKadroDetay(c, yil, ay);

  const wb = new ExcelJS.Workbook();
  const wsLok = wb.addWorksheet("Lokasyon Norm");
  const basLok = ["Lokasyon Kodu", "Lokasyon Adı", "Firma", "Bölge", "Birim", "Mevcut Norm", "Yeni Norm", "Not"];
  const r1 = wsLok.addRow(basLok);
  r1.font = { bold: true };
  r1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8E4DC" } };
  for (const l of ozet.lokasyonlar) {
    wsLok.addRow([
      excelMetin(l.kod),
      excelMetin(l.ad),
      excelMetin(l.firmaKod),
      excelMetin(l.bolge),
      excelMetin(l.birim),
      l.norm ?? "",
      l.norm ?? "",
      excelMetin(l.hedefNot),
    ]);
  }
  wsLok.columns.forEach((col, i) => {
    col.width = [16, 28, 12, 16, 14, 13, 13, 30][i] ?? 16;
  });

  const wsGor = wb.addWorksheet("Görev Norm");
  const r2 = wsGor.addRow(["Lokasyon Kodu", "Lokasyon Adı", "Görev Adı", "Mevcut Norm", "Yeni Norm"]);
  r2.font = { bold: true };
  r2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8E4DC" } };
  for (const l of ozet.lokasyonlar) {
    for (const g of l.gorevKirilimi ?? []) {
      if (g.norm === null) continue;
      wsGor.addRow([
        excelMetin(l.kod),
        excelMetin(l.ad),
        excelMetin(g.gorevAd),
        g.norm,
        g.norm,
      ]);
    }
  }
  wsGor.columns.forEach((col, i) => {
    col.width = [16, 28, 28, 13, 13][i] ?? 16;
  });

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    dosyaAdi: dosyaAdiTemizle(`norm-kadro-sablon-${yil}-${iki(ay)}.xlsx`),
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    veri: buf.toString("base64"),
  };
}

function hucreStr(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && "text" in (v as Record<string, unknown>)) return String((v as { text?: unknown }).text ?? "").trim();
  if (typeof v === "object" && "result" in (v as Record<string, unknown>)) return String((v as { result?: unknown }).result ?? "").trim();
  return String(v).trim();
}

function normSayiOku(v: unknown, ustSinir: number): { ok: true; deger: number | null } | { ok: false; mesaj: string } {
  const s = hucreStr(v);
  if (!s) return { ok: true, deger: null };
  if (!/^\d+$/.test(s)) return { ok: false, mesaj: `Geçersiz norm sayısı: "${s}"` };
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0 || n > ustSinir) return { ok: false, mesaj: `Norm 0–${ustSinir} arasında olmalı` };
  return { ok: true, deger: n };
}

function normKod(s: string): string {
  return s.trim().toLocaleUpperCase("tr-TR");
}

function normBaslik(s: string): string {
  return s.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
}

function kolonBul(basliklar: string[], adaylar: string[]): number {
  const nb = basliklar.map(normBaslik);
  for (const a of adaylar) {
    const idx = nb.findIndex((x) => x === a || x.includes(a));
    if (idx >= 0) return idx;
  }
  return -1;
}

const MAX_EXCEL_SATIR = 10_000;

interface CozulenExcel {
  dosyaAdi: string;
  satirlar: NormExcelOnizlemeSatiri[];
  lokVeri: Array<{ lokasyonId: number; norm: number; eskiNorm: number | null; notMetni: string | null; satirNo: number; kod: string }>;
  gorevVeri: Array<{ lokasyonId: number; gorevAnahtar: string; gorevAd: string; norm: number; eskiNorm: number | null; satirNo: number; kod: string }>;
}

async function excelDosyaCoz(c: Ctx, yol: string, yil: number, ay: number, kalici: boolean): Promise<CozulenExcel> {
  const k = c.kimlik!;
  const f = firmaSuzgeci(k);
  const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "norm-kadro");
  const dosyaAdi = g.dosyaAdi;
  const lokSayfalar: Array<{ satirNo: number; hucreler: unknown[] }> = [];
  let lokBasliklar: string[] = [];
  const gorevSayfalar: Array<{ satirNo: number; hucreler: unknown[] }> = [];
  let gorevBasliklar: string[] = [];

  try {
    const alt = dosyaAdi.toLowerCase();
    if (!alt.endsWith(".xlsx")) {
      throw new HttpHatasi(422, "gecersiz-girdi", "Yalnız .xlsx dosyası yüklenebilir");
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(g.yol);
    const wsLok = wb.getWorksheet("Lokasyon Norm") ?? wb.worksheets[0];
    if (wsLok) {
      if (wsLok.rowCount > MAX_EXCEL_SATIR) throw new HttpHatasi(422, "gecersiz-girdi", `En çok ${MAX_EXCEL_SATIR} satır yüklenebilir`);
      wsLok.eachRow({ includeEmpty: false }, (row, no) => {
        const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
        if (no === 1) lokBasliklar = vals.map(hucreStr);
        else lokSayfalar.push({ satirNo: no, hucreler: vals });
      });
    }
    const wsGor = wb.getWorksheet("Görev Norm");
    if (wsGor) {
      if (wsGor.rowCount > MAX_EXCEL_SATIR) throw new HttpHatasi(422, "gecersiz-girdi", `En çok ${MAX_EXCEL_SATIR} satır yüklenebilir`);
      wsGor.eachRow({ includeEmpty: false }, (row, no) => {
        const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
        if (no === 1) gorevBasliklar = vals.map(hucreStr);
        else gorevSayfalar.push({ satirNo: no, hucreler: vals });
      });
    }
  } finally {
    await g.bitir();
  }

  // Firma kapsamı: kullanıcının erişemediği lokasyonlar hiç okunmaz (ad/varlık sızıntısı önlenir)
  const lokRows = (await c.db.query<{ id: number; firma_id: number; kod: string; ad: string; norm_kadro: number | null; donem_norm: number | null }>(
    `SELECT l.id, l.firma_id, l.kod, l.ad, l.norm_kadro, h.norm AS donem_norm
       FROM lokasyon l
       LEFT JOIN norm_kadro_hedef h ON h.lokasyon_id = l.id AND h.yil = $1 AND h.ay = $2
      WHERE l.aktif AND ($3::bigint[] IS NULL OR l.firma_id = ANY($3::bigint[]))
      ORDER BY l.id`,
    [yil, ay, f],
  )).rows;
  const lokMap = new Map(lokRows.map((l) => [normKod(l.kod), l]));

  const gorevHedefRows = (await c.db.query<{ lokasyon_id: number; gorev_anahtar: string; norm: number }>(
    `SELECT gh.lokasyon_id, gh.gorev_anahtar, gh.norm
       FROM norm_kadro_gorev_hedef gh JOIN lokasyon l ON l.id = gh.lokasyon_id
      WHERE gh.yil = $1 AND gh.ay = $2 AND l.aktif AND ($3::bigint[] IS NULL OR l.firma_id = ANY($3::bigint[]))`,
    [kalici ? 0 : yil, kalici ? 0 : ay, f],
  )).rows;
  const ghMap = new Map(gorevHedefRows.map((r) => [`${r.lokasyon_id}|${r.gorev_anahtar}`, Number(r.norm)]));

  const satirlar: NormExcelOnizlemeSatiri[] = [];
  const lokVeri: CozulenExcel["lokVeri"] = [];
  const gorevVeri: CozulenExcel["gorevVeri"] = [];
  const gorulenLok = new Set<number>();
  const gorulenGorev = new Set<string>();
  const kaliciYetki = !kalici || izinVar(k, "lokasyon.yaz");

  const kodIdx = kolonBul(lokBasliklar, ["lokasyon kodu", "kod"]);
  const yeniIdx = kolonBul(lokBasliklar, ["yeni norm", "norm"]);
  const notIdx = kolonBul(lokBasliklar, ["not", "açıklama"]);

  if (kodIdx >= 0 && yeniIdx >= 0) {
    for (const row of lokSayfalar) {
      const kod = hucreStr(row.hucreler[kodIdx]);
      if (!kod) continue;
      const lok = lokMap.get(normKod(kod));
      if (!lok) {
        satirlar.push({ sayfa: "LOKASYON", satirNo: row.satirNo, kod, lokasyonAd: null, gorevAd: null, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: "Lokasyon kodu bulunamadı" });
        continue;
      }
      if (!kaliciYetki) {
        satirlar.push({
          sayfa: "LOKASYON", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd: null,
          mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "YETKİSİZ",
          mesaj: "Kalıcı norm için lokasyon düzenleme izni gerekir",
        });
        continue;
      }
      const lid = Number(lok.id);
      if (gorulenLok.has(lid)) {
        satirlar.push({ sayfa: "LOKASYON", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd: null, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: "Aynı dosyada yinelenen lokasyon satırı" });
        continue;
      }
      const nRes = normSayiOku(row.hucreler[yeniIdx], 10000);
      if (!nRes.ok) {
        satirlar.push({ sayfa: "LOKASYON", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd: null, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: nRes.mesaj });
        continue;
      }
      if (nRes.deger === null) continue;
      gorulenLok.add(lid);
      const notMetni = notIdx >= 0 ? (hucreStr(row.hucreler[notIdx]).slice(0, 500) || null) : null;
      const mevcut = kalici ? (lok.norm_kadro === null ? null : Number(lok.norm_kadro)) : (lok.donem_norm === null ? null : Number(lok.donem_norm));
      const durum: NormExcelOnizlemeSatiri["durum"] = mevcut === null ? "YENİ" : mevcut === nRes.deger ? "AYNI" : "GÜNCELLENECEK";
      satirlar.push({ sayfa: "LOKASYON", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd: null, mevcutNorm: mevcut, yeniNorm: nRes.deger, notMetni, durum, mesaj: null });
      if (durum !== "AYNI") lokVeri.push({ lokasyonId: lid, norm: nRes.deger, eskiNorm: mevcut, notMetni, satirNo: row.satirNo, kod: lok.kod });
    }
  } else if (lokSayfalar.length) {
    satirlar.push({
      sayfa: "LOKASYON", satirNo: 1, kod: "", lokasyonAd: null, gorevAd: null, mevcutNorm: null, yeniNorm: null, notMetni: null,
      durum: "HATA", mesaj: "“Lokasyon Kodu” ve “Yeni Norm” sütunları bulunamadı",
    });
  }

  const gKodIdx = kolonBul(gorevBasliklar, ["lokasyon kodu", "kod"]);
  const gAdIdx = kolonBul(gorevBasliklar, ["görev adı", "görev"]);
  const gYeniIdx = kolonBul(gorevBasliklar, ["yeni norm", "norm"]);
  if (gKodIdx >= 0 && gAdIdx >= 0 && gYeniIdx >= 0) {
    // Görev anahtarlarını PostgreSQL ICU anahtarSql ile tek sorguda üret (JS/PG tutarlılığı)
    const hamGorevAdlari = [...new Set(gorevSayfalar.map((r) => hucreStr(r.hucreler[gAdIdx]).replace(/\s+/g, " ").slice(0, 120)).filter(Boolean))];
    const anahtarHarita = new Map<string, string>();
    if (hamGorevAdlari.length) {
      const ar = (await c.db.query<{ ham: string; anahtar: string | null }>(
        `SELECT x.ham, ${anahtarSql("x.ham")} AS anahtar FROM unnest($1::text[]) AS x(ham)`,
        [hamGorevAdlari],
      )).rows;
      for (const r of ar) if (r.anahtar) anahtarHarita.set(r.ham, r.anahtar);
    }

    for (const row of gorevSayfalar) {
      const kod = hucreStr(row.hucreler[gKodIdx]);
      const gorevAd = hucreStr(row.hucreler[gAdIdx]).replace(/\s+/g, " ").slice(0, 120);
      if (!kod || !gorevAd) continue;
      const lok = lokMap.get(normKod(kod));
      if (!lok) {
        satirlar.push({ sayfa: "GOREV", satirNo: row.satirNo, kod, lokasyonAd: null, gorevAd, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: "Lokasyon kodu bulunamadı" });
        continue;
      }
      if (!kaliciYetki) {
        satirlar.push({ sayfa: "GOREV", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "YETKİSİZ", mesaj: "Kalıcı görev normu için lokasyon düzenleme izni gerekir" });
        continue;
      }
      const gKey = anahtarHarita.get(gorevAd);
      if (!gKey) {
        satirlar.push({ sayfa: "GOREV", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: "Geçersiz görev adı" });
        continue;
      }
      const lid = Number(lok.id);
      const tekilKey = `${lid}|${gKey}`;
      if (gorulenGorev.has(tekilKey)) {
        satirlar.push({ sayfa: "GOREV", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: "Aynı dosyada yinelenen görev satırı" });
        continue;
      }
      const nRes = normSayiOku(row.hucreler[gYeniIdx], 5000);
      if (!nRes.ok) {
        satirlar.push({ sayfa: "GOREV", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd, mevcutNorm: null, yeniNorm: null, notMetni: null, durum: "HATA", mesaj: nRes.mesaj });
        continue;
      }
      if (nRes.deger === null) continue;
      gorulenGorev.add(tekilKey);
      const mevcut = ghMap.get(tekilKey) ?? null;
      const durum: NormExcelOnizlemeSatiri["durum"] = mevcut === null ? "YENİ" : mevcut === nRes.deger ? "AYNI" : "GÜNCELLENECEK";
      satirlar.push({ sayfa: "GOREV", satirNo: row.satirNo, kod: lok.kod, lokasyonAd: lok.ad, gorevAd, mevcutNorm: mevcut, yeniNorm: nRes.deger, notMetni: null, durum, mesaj: null });
      if (durum !== "AYNI") gorevVeri.push({ lokasyonId: lid, gorevAnahtar: gKey, gorevAd, norm: nRes.deger, eskiNorm: mevcut, satirNo: row.satirNo, kod: lok.kod });
    }
  }

  return { dosyaAdi, satirlar, lokVeri, gorevVeri };
}

export async function normExcelOnizle(c: Ctx, a: unknown[]): Promise<NormExcelOnizleme> {
  const [yol, yil, ay, kalici = false] = dogrula(z.tuple([z.string().min(1), yilT, ayT, z.boolean().optional()]), a);
  const res = await excelDosyaCoz(c, yol, yil, ay, kalici);
  return {
    dosyaAdi: res.dosyaAdi,
    yil,
    ay,
    kalici,
    ozet: {
      yeni: res.satirlar.filter((s) => s.durum === "YENİ").length,
      guncellenecek: res.satirlar.filter((s) => s.durum === "GÜNCELLENECEK").length,
      ayni: res.satirlar.filter((s) => s.durum === "AYNI").length,
      hatali: res.satirlar.filter((s) => s.durum === "HATA").length,
      yetkisiz: res.satirlar.filter((s) => s.durum === "YETKİSİZ").length,
    },
    satirlar: res.satirlar,
  };
}

export async function normExcelUygula(c: Ctx, a: unknown[]): Promise<{ uygulananLokasyon: number; uygulananGorev: number; yetkisiz: number; hatali: number }> {
  const [yol, yil, ay, kalici = false] = dogrula(z.tuple([z.string().min(1), yilT, ayT, z.boolean().optional()]), a);
  const k = c.kimlik!;
  const f = firmaSuzgeci(k);
  const res = await excelDosyaCoz(c, yol, yil, ay, kalici);
  const yetkisiz = res.satirlar.filter((s) => s.durum === "YETKİSİZ").length;
  const hatali = res.satirlar.filter((s) => s.durum === "HATA").length;
  if (kalici && (res.lokVeri.length || res.gorevVeri.length) && !izinVar(k, "lokasyon.yaz")) {
    throw new HttpHatasi(403, "izin-yok", "Kalıcı norm hedefini güncellemek için lokasyon.yaz izni gerekir");
  }
  return islem(c.db as Havuz, async (q) => {
    let lokSayi = 0;
    let gorevSayi = 0;
    if (res.lokVeri.length) {
      if (kalici) {
        const up = await q.query<{ id: number }>(
          `UPDATE lokasyon l SET norm_kadro = x.norm, guncelleme = now()
             FROM unnest($1::bigint[], $2::int[]) AS x(id, norm)
            WHERE l.id = x.id AND ($3::bigint[] IS NULL OR l.firma_id = ANY($3::bigint[]))
          RETURNING l.id`,
          [res.lokVeri.map((x) => x.lokasyonId), res.lokVeri.map((x) => x.norm), f],
        );
        lokSayi = up.rowCount ?? 0;
        for (const item of res.lokVeri) {
          await denetimYaz(q, {
            kullanici: k.kullaniciAdi, tablo: "lokasyon", kayitId: item.lokasyonId, islem: "GÜNCELLE",
            eski: { norm_kadro: item.eskiNorm }, yeni: { norm_kadro: item.norm, kaynak: "EXCEL" }, ip: c.ip,
          });
        }
      } else {
        const up = await q.query<{ id: number; lokasyon_id: number }>(
          `INSERT INTO norm_kadro_hedef (lokasyon_id, yil, ay, norm, not_metni, kullanici)
           SELECT x.lid, $4, $5, x.norm, x.not_metni, $6
             FROM unnest($1::bigint[], $2::int[], $3::text[]) AS x(lid, norm, not_metni)
           ON CONFLICT (lokasyon_id, yil, ay) DO UPDATE
             SET norm = EXCLUDED.norm, not_metni = COALESCE(EXCLUDED.not_metni, norm_kadro_hedef.not_metni),
                 kullanici = EXCLUDED.kullanici, zaman = now()
           RETURNING id, lokasyon_id`,
          [
            res.lokVeri.map((x) => x.lokasyonId),
            res.lokVeri.map((x) => x.norm),
            res.lokVeri.map((x) => x.notMetni),
            yil,
            ay,
            k.kullaniciAdi,
          ],
        );
        const idMap = new Map(up.rows.map((r) => [Number(r.lokasyon_id), Number(r.id)]));
        lokSayi = up.rowCount ?? 0;
        for (const item of res.lokVeri) {
          await denetimYaz(q, {
            kullanici: k.kullaniciAdi, tablo: "norm_kadro_hedef", kayitId: idMap.get(item.lokasyonId) ?? 0,
            islem: item.eskiNorm === null ? "EKLE" : "GÜNCELLE",
            eski: item.eskiNorm === null ? undefined : { norm: item.eskiNorm },
            yeni: { lokasyon_id: item.lokasyonId, yil, ay, norm: item.norm, kaynak: "EXCEL" }, ip: c.ip,
          });
        }
      }
    }
    if (res.gorevVeri.length) {
      const y = kalici ? 0 : yil;
      const m = kalici ? 0 : ay;
      const upG = await q.query<{ id: number; lokasyon_id: number; gorev_anahtar: string }>(
        `INSERT INTO norm_kadro_gorev_hedef (lokasyon_id, yil, ay, gorev_anahtar, gorev_ad, norm, kullanici)
         SELECT x.lid, $5, $6, x.gkey, btrim(x.gorev_ad), x.norm, $7
           FROM unnest($1::bigint[], $2::text[], $3::text[], $4::int[]) AS x(lid, gkey, gorev_ad, norm)
         ON CONFLICT (lokasyon_id, yil, ay, gorev_anahtar) DO UPDATE
           SET gorev_ad = EXCLUDED.gorev_ad, norm = EXCLUDED.norm, kullanici = EXCLUDED.kullanici, zaman = now()
         RETURNING id, lokasyon_id, gorev_anahtar`,
        [
          res.gorevVeri.map((x) => x.lokasyonId),
          res.gorevVeri.map((x) => x.gorevAnahtar),
          res.gorevVeri.map((x) => x.gorevAd),
          res.gorevVeri.map((x) => x.norm),
          y,
          m,
          k.kullaniciAdi,
        ],
      );
      const idMapG = new Map(upG.rows.map((r) => [`${r.lokasyon_id}|${r.gorev_anahtar}`, Number(r.id)]));
      gorevSayi = upG.rowCount ?? 0;
      for (const item of res.gorevVeri) {
        await denetimYaz(q, {
          kullanici: k.kullaniciAdi, tablo: "norm_kadro_gorev_hedef",
          kayitId: idMapG.get(`${item.lokasyonId}|${item.gorevAnahtar}`) ?? 0,
          islem: item.eskiNorm === null ? "EKLE" : "GÜNCELLE",
          eski: item.eskiNorm === null ? undefined : { norm: item.eskiNorm },
          yeni: { lokasyon_id: item.lokasyonId, yil: y, ay: m, gorev_ad: item.gorevAd, norm: item.norm, kaynak: "EXCEL" },
          ip: c.ip,
        });
      }
    }
    return { uygulananLokasyon: lokSayi, uygulananGorev: gorevSayi, yetkisiz, hatali };
  });
}

function kirilimTablosu(baslik: string, etiket: string, satirlar: readonly NormKirilimSatiri[], ucretGorunur: boolean) {
  return {
    baslik,
    kolonlar: [
      { ad: etiket, tur: "metin" },
      { ad: "Lokasyon", tur: "sayi" },
      { ad: "Norm", tur: "sayi" },
      { ad: "Fiili", tur: "sayi" },
      { ad: "Etkin FTE", tur: "sayi" },
      { ad: "Fark", tur: "sayi" },
      { ad: "Doluluk", tur: "metin" },
      { ad: "FM Saat", tur: "sayi" },
      ...(ucretGorunur ? [
        { ad: "Maliyet (TL)", tur: "para" },
        { ad: "Tahmini Fark Maliyeti (TL)", tur: "para" },
      ] : []),
    ],
    satirlar: satirlar.map((s) => [
      s.etiket, s.lokasyonSayisi, s.norm, s.fiili, s.etkinFiili, s.fark,
      yuzdeMetin(s.dolulukOrani), s.fmSaat,
      ...(ucretGorunur ? [tlMetin(s.maliyetKurus ?? 0), tlMetin(s.farkMaliyetiKurus ?? 0)] : []),
    ]),
    toplam: true,
    toplamKolonlari: ucretGorunur ? [1, 2, 3, 5, 7, 8, 9] : [1, 2, 3, 5, 7],
  };
}

export async function normRaporCikti(c: Ctx, a: unknown[]): Promise<NormCiktiSonuc> {
  const [g] = dogrula(
    z.tuple([
      z.object({
        yil: yilT,
        ay: ayT,
        bicim: z.enum(["xlsx", "pdf"]),
        bolge: z.string().max(120).nullish(),
        birim: z.string().max(60).nullish(),
        firmaKod: z.string().max(40).nullish(),
        yalnizSapma: z.boolean().optional(),
      }),
    ]),
    a,
  );
  const ozet = await normKadroDetay(c, g.yil, g.ay);
  const talepler = await normTalepListe(c, [{}]);
  const ucret = ozet.ucretGorunur === true;

  const loklar = ozet.lokasyonlar.filter((l) => {
    if (g.bolge && (l.bolge ?? "") !== g.bolge) return false;
    if (g.birim && (l.birim ?? "") !== g.birim) return false;
    if (g.firmaKod && l.firmaKod !== g.firmaKod) return false;
    if (g.yalnizSapma && l.fark === 0 && !l.gizliAcik) return false;
    return true;
  });

  const filtreLokIds = new Set(loklar.map((l) => l.id));
  const suzuluAcikTalepler = talepler.filter(
    (t) => t.durum !== "KAPANDI" && t.durum !== "İPTAL" && filtreLokIds.has(t.lokasyonId),
  );
  const ozetSatirlar: Array<[string, string | number]> = [
    ["Dönem", `${AY_ADI[g.ay - 1]} ${g.yil}`],
    ["Toplam Lokasyon", loklar.length],
    ["Toplam Norm", loklar.reduce((t, l) => t + (l.norm ?? 0), 0)],
    ["Kayıtlı Fiili", loklar.reduce((t, l) => t + l.fiili, 0)],
    ["Etkin Fiili (FTE)", (Math.round(loklar.reduce((t, l) => t + (l.etkinFiili ?? l.fiili), 0) * 10) / 10)],
    ["Uzun İzinli (≥15 gün)", loklar.reduce((t, l) => t + (l.uzunIzinliSayisi ?? 0), 0)],
    ["Eksik Lokasyon", loklar.filter((l) => l.norm !== null && l.fark < 0).length],
    ["Gizli Pozisyon Açığı", loklar.filter((l) => l.gizliAcik).length],
    ["Yeri Belli Olmayan (Genel)", ozet.kadrosuz.length],
    ["Açık İşe Alım Talebi", suzuluAcikTalepler.reduce((s, t) => s + t.adet, 0)],
    ["Toplam FM Saat", Math.round(loklar.reduce((t, l) => t + (l.fmSaat ?? 0), 0) * 10) / 10],
  ];
  const mVar = ucret ? loklar.filter((l) => l.maliyetKurus !== null && l.maliyetKurus !== undefined) : [];
  if (ucret && mVar.length) {
    ozetSatirlar.push(["Toplam Bordro Maliyeti (TL)", tlMetin(mVar.reduce((t, l) => t + (l.maliyetKurus ?? 0), 0)) ?? "0.00"]);
  }
  const fVar = ucret ? loklar.filter((l) => l.farkMaliyetiKurus !== null && l.farkMaliyetiKurus !== undefined) : [];
  if (ucret && fVar.length) {
    ozetSatirlar.push(["Tahmini Fark Maliyeti (TL)", tlMetin(fVar.reduce((t, l) => t + (l.farkMaliyetiKurus ?? 0), 0)) ?? "0.00"]);
  }

  const bolumler: unknown[] = [
    {
      baslik: "Yönetici Özeti",
      kolonlar: [{ ad: "Gösterge", tur: "metin" }, { ad: "Değer", tur: "metin" }],
      satirlar: ozetSatirlar,
      toplam: false,
    },
    kirilimTablosu("Bölge Kırılımı", "Bölge", bolgeBirimKirilimHesapla(loklar, "bolge"), ucret),
    kirilimTablosu("Birim Kırılımı", "Birim", bolgeBirimKirilimHesapla(loklar, "birim"), ucret),
    {
      baslik: "Lokasyon Detayı",
      kolonlar: [
        { ad: "Kod", tur: "metin" },
        { ad: "Lokasyon", tur: "metin" },
        { ad: "Firma", tur: "metin" },
        { ad: "Bölge", tur: "metin" },
        { ad: "Birim", tur: "metin" },
        { ad: "Norm", tur: "sayi" },
        { ad: "Kaynak", tur: "metin" },
        { ad: "Fiili", tur: "sayi" },
        { ad: "Etkin FTE", tur: "sayi" },
        { ad: "Fark", tur: "sayi" },
        { ad: "Doluluk", tur: "metin" },
        { ad: "Destek Net (gün)", tur: "sayi" },
        { ad: "FM Saat", tur: "sayi" },
        ...(ucret ? [{ ad: "Maliyet (TL)", tur: "para" }, { ad: "Fark Maliyeti (TL)", tur: "para" }] : []),
      ],
      satirlar: loklar.map((l) => [
        l.kod, l.ad, l.firmaKod, l.bolge ?? "", l.birim ?? "",
        l.norm, l.hedefKaynak === "DONEM" ? "Dönem" : l.hedefKaynak === "SABIT" ? "Sabit" : "—",
        l.fiili, l.etkinFiili ?? l.fiili, l.norm === null ? null : l.fark,
        yuzdeMetin(l.dolulukOrani), l.netDestekGun ?? 0, l.fmSaat ?? 0,
        ...(ucret ? [tlMetin(l.maliyetKurus ?? 0), tlMetin(l.farkMaliyetiKurus ?? 0)] : []),
      ]),
      toplam: true,
      toplamKolonlari: ucret ? [5, 7, 9, 12, 13, 14] : [5, 7, 9, 12],
    },
  ];

  const gorevSatirlari = loklar.flatMap((l) =>
    (l.gorevKirilimi ?? [])
      .filter((gr) => gr.norm !== null || l.gizliAcik)
      .map((gr) => [l.kod, l.ad, gr.gorevAd, gr.norm, gr.fiili, gr.etkinFiili, gr.fark, gr.uzunIzinliSayisi]),
  );
  if (gorevSatirlari.length) {
    bolumler.push({
      baslik: "Görev Bazlı Norm",
      kolonlar: [
        { ad: "Kod", tur: "metin" }, { ad: "Lokasyon", tur: "metin" }, { ad: "Görev", tur: "metin" },
        { ad: "Norm", tur: "sayi" }, { ad: "Fiili", tur: "sayi" }, { ad: "Etkin FTE", tur: "sayi" },
        { ad: "Fark", tur: "sayi" }, { ad: "Uzun İzinli", tur: "sayi" },
      ],
      satirlar: gorevSatirlari,
      toplam: false,
    });
  }

  if ((ozet.destekHareketleri ?? []).length) {
    bolumler.push({
      baslik: "Geçici Destek (Ödünç İşgücü)",
      kolonlar: [
        { ad: "Kaynak", tur: "metin" }, { ad: "Hedef", tur: "metin" },
        { ad: "Kişi", tur: "sayi" }, { ad: "Toplam Gün", tur: "sayi" },
      ],
      satirlar: (ozet.destekHareketleri ?? []).map((h) => [
        `${h.kaynakKod} ${h.kaynakAd}`, `${h.hedefKod} ${h.hedefAd}`, h.kisiSayisi, h.toplamGun,
      ]),
      toplam: true,
      toplamKolonlari: [3],
    });
  }

  const acikTalepler = suzuluAcikTalepler;
  if (acikTalepler.length) {
    bolumler.push({
      baslik: "Açık Pozisyon / İşe Alım Talepleri",
      kolonlar: [
        { ad: "Lokasyon", tur: "metin" }, { ad: "Görev", tur: "metin" }, { ad: "Adet", tur: "sayi" },
        { ad: "Öncelik", tur: "metin" }, { ad: "Durum", tur: "metin" }, { ad: "Hedef Tarih", tur: "metin" },
      ],
      satirlar: acikTalepler.map((t) => [
        `${t.lokasyonKod} ${t.lokasyonAd}`, t.gorevAd, t.adet, t.oncelik, t.durum, t.hedefTarih ?? "",
      ]),
      toplam: true,
      toplamKolonlari: [2],
    });
  }

  const belge = {
    baslik: `Norm Kadro Yönetim Raporu — ${AY_ADI[g.ay - 1]} ${g.yil}`,
    altBaslik: `${loklar.length} lokasyon · Etkin FTE ve görev kırılımı`,
    taslak: false,
    yatay: true,
    sayfaBol: true,
    notlar: [
      "Kısmi süreli personel 0,5 FTE sayılır; ay içinde 15 gün ve üzeri rapor/ücretsiz/devamsızlık bulunanların etkin FTE değeri 0 olarak gösterilir.",
      ...(ucret ? ["Tahmini fark maliyeti, lokasyonun (yoksa genel) kişi başı ortalama aylık işveren maliyeti × fark üzerinden yaklaşık hesaplanır."] : []),
      "Norm Kadro ekranındaki öneriler ve analizler bordroya yazmaz.",
    ],
    bolumler,
    marka: null,
  };

  const klasor = await mkdtemp(join(tmpdir(), "ttnorm-"));
  try {
    const yol = join(klasor, `norm-kadro.${g.bicim}`);
    await c.isci.cagir(g.bicim === "xlsx" ? "cikti.xlsx" : "cikti.pdf", { belge, yol }, 180_000);
    const icerik = await readFile(yol);
    await denetimYaz(c.db, {
      kullanici: c.kimlik!.kullaniciAdi,
      tablo: "norm_kadro_hedef",
      kayitId: 0,
      olay: "NORM_RAPOR_CIKTISI",
      yeni: { bicim: g.bicim, yil: g.yil, ay: g.ay, bolge: g.bolge ?? null, birim: g.birim ?? null, firmaKod: g.firmaKod ?? null, yalnizSapma: !!g.yalnizSapma, lokasyonSayisi: loklar.length, ucretDahil: ucret },
      ip: c.ip,
    });
    return {
      dosyaAdi: dosyaAdiTemizle(`norm-kadro-${g.yil}-${iki(g.ay)}.${g.bicim}`),
      mime: g.bicim === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      veri: icerik.toString("base64"),
    };
  } finally {
    await rm(klasor, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined);
  }
}

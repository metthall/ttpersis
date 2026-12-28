/**
 * Rapor çıktıları (`rapor:excel`, `rapor:pdf`): ekrandaki RaporTablosu Python işçisinde (openpyxl / reportlab) Excel ya da PDF'e çevrilir.
 * Tabloyu istemci gönderir (kişisel veri bu uçtan yeni bir yere sızmaz); DB'den yalnız firma unvanı ve marka kiti (logo/renk/altbilgi) okunur. Yalnız rapor.oku ister.
 * Dönüş: `{dosyaAdi, mime, veri(base64)}` — tarayıcı indirir. PDF firma anteti (logo, vurgu rengi, altbilgi) taşır; toplam satırı Excel'de SUM formülüdür.
 * AÇIK: Excel'e logo konmaz; grafik/KPI yok.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { HttpHatasi, firmaErisimi } from "../kimlik.js";
import { markaYukle } from "./marka.js";
import type { Ctx } from "../sunucu.js";

const hucre = z.union([z.string(), z.number(), z.null()]);
const tablo = z.object({
  baslik: z.string().min(1).max(200),
  kolonlar: z.array(z.object({ alan: z.string().max(100), baslik: z.string().max(200), tur: z.enum(["metin", "para", "sayi", "tarih"]) })).min(1).max(80),
  satirlar: z.array(z.record(z.string(), hucre)).max(50_000),
  toplam: z.record(z.string(), hucre).nullable(),
  uyarilar: z.array(z.string().max(1000)).max(100),
}).passthrough();
const girdi = z.tuple([z.number().int().positive().nullable(), tablo, z.array(z.string()).nullish()]);

const trTarih = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).split("-").reverse().join(".") : v);

export async function raporCikti(c: Ctx, a: unknown[], bicim: "xlsx" | "pdf") {
  const k = c.kimlik!;
  const r = girdi.safeParse(a);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  const [firmaId, t, secili] = r.data;
  if (firmaId != null && !firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
  const set = secili?.length ? new Set(secili) : null;
  let kol = set ? t.kolonlar.filter((x) => set.has(x.alan)) : t.kolonlar;
  if (!kol.length) kol = t.kolonlar;
  let firma = "Tüm Firmalar";
  if (firmaId != null) {
    const f = await c.db.query<{ unvan: string }>("SELECT unvan FROM firma WHERE id = $1", [firmaId]);
    firma = f.rows[0]?.unvan ?? firma;
  }
  const deger = (tur: string, v: string | number | null | undefined) => {
    if (v == null || v === "") return null;
    if (tur === "tarih") return trTarih(String(v));
    return String(v);
  };
  const belge = {
    baslik: t.baslik,
    altBaslik: `${firma} · ${t.satirlar.length} satır`,
    yatay: kol.length > 7,
    notlar: t.uyarilar,
    bolumler: [{
      baslik: "",
      kolonlar: kol.map((x) => ({ ad: x.baslik, tur: x.tur === "para" || x.tur === "sayi" ? x.tur : "metin" })),
      satirlar: t.satirlar.map((s) => kol.map((x) => deger(x.tur, s[x.alan]))),
      // toplam satırı Python'da SUM formülü (Excel) / hesap (PDF); yalnız toplamı verilen para/sayı sütunlarında
      toplam: !!t.toplam && kol.some((x) => (x.tur === "para" || x.tur === "sayi") && t.toplam![x.alan] != null),
      toplamKolonlari: t.toplam ? kol.flatMap((x, i) => ((x.tur === "para" || x.tur === "sayi") && t.toplam![x.alan] != null ? [i] : [])) : [],
    }],
    marka: null as null | { logoYolu: string; renk: string | null; altBilgi: string | null },
  };
  const klasor = await mkdtemp(join(tmpdir(), "hrrapor-"));
  try {
    if (bicim === "pdf" && firmaId != null) {
      const m = await markaYukle(c.db, firmaId);
      let logoYolu = "";
      if (m.logo && m.logoTuru) { logoYolu = join(klasor, `logo.${m.logoTuru === "png" ? "png" : "jpg"}`); await writeFile(logoYolu, m.logo); }
      if (logoYolu || m.renk || m.altBilgi) belge.marka = { logoYolu, renk: m.renk, altBilgi: m.altBilgi };
    }
    const yol = join(klasor, `cikti.${bicim}`);
    await c.isci.cagir(bicim === "xlsx" ? "cikti.xlsx" : "cikti.pdf", { belge, yol }, 180_000);
    const icerik = await readFile(yol);
    const ad = `${t.baslik.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80)}.${bicim}`;
    return {
      dosyaAdi: ad,
      mime: bicim === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      veri: icerik.toString("base64"),
    };
  } finally { await rm(klasor, { recursive: true, force: true }); }
}

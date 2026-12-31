/**
 * Görsel rapor üretimi ve saklaması (`ai_gorsel_rapor`).
 * Python işçisindeki `@yontem("grafik.uret")` ile koyu-neon veya açık baskı temalı PNG/PDF üretir.
 * TC ve IBAN `veriSuz` ile temizlenir; ücret içeren raporlarda `alan.ucret`, firmalı raporlarda firma yetkisi ve
 * indirme/gönderme sırasında sahip kontrolü zorlanır.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gizliAlan, veriSuz } from "@bordro/ai";
import { sayiOku, type Oge } from "@bordro/db/akis";
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { PythonHatasi } from "../cikti/isci.js";
import { firmaErisimi, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";

export const EN_BUYUK_GORSEL_RAPOR = 15 * 1024 * 1024;
export const GRAFIK_TURLERI = [
  "cubuk",
  "cizgi_bant",
  "dagilim_bant",
  "kume_aykiri",
  "isi_haritasi",
  "yogunluk",
  "esik_egri",
  "basamak_yol",
  "agac",
  "halka",
  "selale",
  "hedef_halka",
  "akis_agi",
] as const;
export type GrafikTuru = (typeof GRAFIK_TURLERI)[number];
export type GrafikTemasi = "koyu_neon" | "acik_baski";
export type GrafikBicimi = "png" | "pdf";

const kartSema = z.object({
  tur: z.enum(GRAFIK_TURLERI).describe("cubuk | cizgi_bant | dagilim_bant | kume_aykiri | isi_haritasi | yogunluk | esik_egri | basamak_yol | agac | halka | selale | hedef_halka | akis_agi"),
  baslik: z.string().trim().min(1).max(80).describe("Kartın altında gösterilecek kısa başlık"),
  altEtiket: z.string().trim().max(100).optional().describe("Başlığın altındaki renkli açıklama satırı"),
  kpi: z.string().trim().max(30).optional().describe("Sağ üst rozette gösterilecek kısa KPI değeri (ör. '4,3M TL', '+8,4%')"),
  renk: z.number().int().min(0).max(5).optional().describe("Palet renk sırası (0..5)"),
  veri: z.record(z.string(), z.unknown()).describe("Grafik türüne uygun veri nesnesi"),
});

export const gorselRaporGirdiSema = z.object({
  baslik: z.string().trim().min(1).max(160).describe("Raporun ana başlığı"),
  altBaslik: z.string().trim().max(200).optional().describe("Dönem, kapsam veya kısa özet satırı"),
  sagEtiket: z.string().trim().max(50).optional().describe("Sağ üst köşe etiketi (ör. '2026-12')"),
  altNot: z.string().trim().max(220).optional().describe("Alt bilgi notu"),
  tema: z.enum(["koyu_neon", "acik_baski"]).default("koyu_neon").describe("koyu_neon: ekran/Telegram/sunum · acik_baski: yazıcı/baskı"),
  bicim: z.enum(["png", "pdf"]).default("png").describe("Üretilecek dosya biçimi (png veya pdf)"),
  sutun: z.number().int().min(1).max(4).optional().describe("Yan yana kart sayısı (verilmezse otomatik)"),
  firmaId: z.number().int().positive().nullable().optional().describe("Tek firma raporuysa firma kimliği; tüm firmalar için null"),
  ucretIcerir: z.boolean().optional().describe("Rapor ücret/maliyet/prim/tutar bilgisi içeriyorsa true"),
  kartlar: z.array(kartSema).min(1).max(16).describe("1..16 adet grafik kartı"),
});
export type GorselRaporGirdi = z.input<typeof gorselRaporGirdiSema>;

export interface GorselRaporSonucu {
  raporId: string;
  dosyaAdi: string;
  bicim: GrafikBicimi;
  mime: "image/png" | "application/pdf";
  tema: GrafikTemasi;
  baslik: string;
  kartSayisi: number;
  genislikPx: number;
  yukseklikPx: number;
  boyutBayt: number;
}

export interface GorselRaporKaydi {
  id: string;
  kullaniciId: number;
  firmaId: number | null;
  baslik: string;
  tema: GrafikTemasi;
  bicim: GrafikBicimi;
  dosyaAdi: string;
  mime: "image/png" | "application/pdf";
  boyut: number;
  kartSayisi: number;
  spec: Record<string, unknown>;
  icerik: Buffer;
  ucretIcerir: boolean;
}

const UCRET_KOKLERI = [
  "ücret", "ucret", "maaş", "maas", "brüt", "brut", "net", "maliyet", "prim",
  "ikramiye", "tazminat", "avans", "zam", "bütçe", "butce", "sgk", "vergi",
  "₺", "tutar", "harcama", "bordro", "fatura", "ödeme", "odeme", "kıdem",
  "kidem", "ihbar", "nafaka", "icra", "borç", "borc", "kazanç", "kazanc",
  "kesinti", "hakediş", "hakedis", "kuruş", "kurus", "bakiye", "ciro",
];
const UCRET_TL_KALIBI = /(?:^|[^a-zçğıöşü])tl(?:$|[^a-zçğıöşü])/i;
let sonTemizlikMs = 0;
const TEMIZLIK_ARALIGI_MS = 24 * 60 * 60 * 1000;

const dosyaAdiYap = (baslik: string, bicim: GrafikBicimi): string => {
  const temiz = baslik
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return `${temiz || "gorsel-rapor"}.${bicim}`;
};

const mimeTuru = (bicim: GrafikBicimi): "image/png" | "application/pdf" =>
  bicim === "pdf" ? "application/pdf" : "image/png";

export function ucretTespitEt(spec: unknown): boolean {
  const metin = JSON.stringify(spec ?? {}).toLocaleLowerCase("tr");
  return UCRET_KOKLERI.some((k) => metin.includes(k)) || UCRET_TL_KALIBI.test(metin);
}

const specTemizle = (g: z.output<typeof gorselRaporGirdiSema>): Record<string, unknown> => {
  const temiz = veriSuz({
    baslik: g.baslik,
    ...(g.altBaslik ? { altBaslik: g.altBaslik } : {}),
    ...(g.sagEtiket ? { sagEtiket: g.sagEtiket } : {}),
    ...(g.altNot ? { altNot: g.altNot } : {}),
    tema: g.tema,
    ...(g.sutun ? { sutun: g.sutun } : {}),
    kartlar: g.kartlar,
  }) as Record<string, unknown>;
  return temiz;
};

async function pythonGrafikCagir(
  c: Pick<Ctx, "isci">,
  spec: Record<string, unknown>,
  bicim: GrafikBicimi,
): Promise<{ icerik: Buffer; genislikPx: number; yukseklikPx: number }> {
  const klasor = await mkdtemp(join(tmpdir(), "ttgrafik-"));
  try {
    const yol = join(klasor, `rapor.${bicim}`);
    const sonuc = (await c.isci.cagir("grafik.uret", { spec, yol, bicim }, 60_000)) as {
      genislikPx?: number;
      yukseklikPx?: number;
    };
    const icerik = await readFile(yol);
    if (!icerik.length) throw new HttpHatasi(422, "grafik-bos", "Görsel rapor boş üretildi.");
    if (icerik.length > EN_BUYUK_GORSEL_RAPOR) {
      throw new HttpHatasi(422, "dosya-buyuk", "Görsel rapor 15 MB sınırını aştı; kart sayısını azaltın.");
    }
    return {
      icerik,
      genislikPx: Number(sonuc?.genislikPx ?? 0),
      yukseklikPx: Number(sonuc?.yukseklikPx ?? 0),
    };
  } catch (e) {
    if (e instanceof PythonHatasi) {
      throw new HttpHatasi(422, "grafik-girdi", e.message.replace(/^\w+:\s*/, "").slice(0, 300));
    }
    throw e;
  } finally {
    await rm(klasor, { recursive: true, force: true });
  }
}

export async function gorselRaporUret(c: Ctx, hamGirdi: GorselRaporGirdi): Promise<GorselRaporSonucu> {
  const p = gorselRaporGirdiSema.safeParse(hamGirdi);
  if (!p.success) {
    const ilk = p.error.issues[0];
    throw new HttpHatasi(422, "gecersiz-girdi", `Görsel rapor girdisi geçersiz: ${ilk?.path.join(".") || "girdi"} ${ilk?.message ?? ""}`.trim());
  }
  const g = p.data;
  const k = c.kimlik!;
  const firmaId = g.firmaId ?? null;
  if (firmaId !== null && !firmaErisimi(k, firmaId)) {
    throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
  }

  const spec = specTemizle(g);
  const temizBaslik = String(spec.baslik ?? "Görsel Rapor").trim().slice(0, 200) || "Görsel Rapor";
  // İstemci/model ucretIcerir: false gönderse bile otomatik ücret tespiti atlatılamaz.
  const ucretIcerir = Boolean(g.ucretIcerir) || ucretTespitEt(spec);
  if (ucretIcerir && !izinVar(k, "alan.ucret")) {
    throw new HttpHatasi(403, "izin-yok", "Ücret veya tutar içeren görsel rapor için alan.ucret izni gerekir.");
  }

  const { icerik, genislikPx, yukseklikPx } = await pythonGrafikCagir(c, spec, g.bicim);
  const raporId = randomUUID();
  const dosyaAdi = dosyaAdiYap(temizBaslik, g.bicim);
  const mime = mimeTuru(g.bicim);

  await c.db.query(
    `INSERT INTO ai_gorsel_rapor (id, kullanici_id, firma_id, baslik, tema, bicim, dosya_adi, mime, boyut, kart_sayisi, spec, icerik, ucret_icerir)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)`,
    [
      raporId,
      k.kullaniciId,
      firmaId,
      temizBaslik,
      g.tema,
      g.bicim,
      dosyaAdi.slice(0, 200),
      mime,
      icerik.length,
      g.kartlar.length,
      JSON.stringify(spec),
      icerik,
      ucretIcerir,
    ],
  );
  // 90 günden eski görsel raporları günde en çok bir kez, partili ve kilit-dostu temizle
  const simdi = Date.now();
  if (simdi - sonTemizlikMs >= TEMIZLIK_ARALIGI_MS) {
    sonTemizlikMs = simdi;
    void c.db
      .query(
        `DELETE FROM ai_gorsel_rapor
         WHERE id IN (
           SELECT id FROM ai_gorsel_rapor
           WHERE olusturma < now() - interval '90 days'
           ORDER BY olusturma
           LIMIT 100
           FOR UPDATE SKIP LOCKED
         )`,
      )
      .catch((e) => c.log("uyari", "eski görsel raporlar temizlenemedi", { hata: (e as Error).message }));
  }

  return {
    raporId,
    dosyaAdi,
    bicim: g.bicim,
    mime,
    tema: g.tema,
    baslik: temizBaslik,
    kartSayisi: g.kartlar.length,
    genislikPx,
    yukseklikPx,
    boyutBayt: icerik.length,
  };
}

/** BYTEA çekmeden görsel raporun özet meta bilgisini okur; geçersiz UUID veya kayıt yoksa null. */
export async function gorselRaporMeta(
  db: Pick<Havuz, "query">,
  raporId: string,
  kimlik?: Kimlik,
): Promise<{ baslik: string; dosyaAdi: string; ucretIcerir: boolean; bicim: GrafikBicimi; erisimVar: boolean } | null> {
  if (!z.uuid().safeParse(raporId).success) return null;
  const r = (
    await db.query<{
      kullanici_id: string;
      firma_id: string | null;
      baslik: string;
      dosya_adi: string;
      ucret_icerir: boolean;
      bicim: GrafikBicimi;
    }>(
      "SELECT kullanici_id, firma_id, baslik, dosya_adi, ucret_icerir, bicim FROM ai_gorsel_rapor WHERE id = $1",
      [raporId],
    )
  ).rows[0];
  if (!r) return null;
  const firmaId = r.firma_id === null ? null : Number(r.firma_id);
  const sahipMi = kimlik ? Number(r.kullanici_id) === kimlik.kullaniciId : false;
  const firmaTamam = kimlik ? (firmaId === null ? kimlik.tumFirmalar : firmaErisimi(kimlik, firmaId)) : false;
  const ucretTamam = kimlik ? (!r.ucret_icerir || izinVar(kimlik, "alan.ucret")) : false;
  const erisimVar = Boolean(kimlik && sahipMi && firmaTamam && ucretTamam);
  return {
    baslik: erisimVar ? r.baslik : r.ucret_icerir ? "Ücret içerikli görsel rapor" : "Görsel rapor",
    dosyaAdi: erisimVar ? r.dosya_adi : `rapor.${r.bicim}`,
    ucretIcerir: Boolean(r.ucret_icerir),
    bicim: r.bicim,
    erisimVar,
  };
}

/**
 * Onay kutusunda bekleyen/uygulanan ve RAPOR SAHİBİNİN akış/önerisine bağlı bir işte
 * onay yetkili kullanıcının erişim kontrolü. Raporun firma_id'si null ise tumFirmalar zorlanır.
 */
async function onayErisimiVar(
  db: Pick<Havuz, "query">,
  kimlik: Kimlik,
  raporId: string,
  sahipId: number,
  raporFirmaId: number | null,
): Promise<boolean> {
  if (!izinVar(kimlik, "otomasyon.onayla")) return false;
  if (raporFirmaId === null && !kimlik.tumFirmalar) return false;
  const r = await db.query(
    `SELECT 1
     FROM otomasyon_onerisi o
     LEFT JOIN otomasyon_akisi a ON a.id = o.akis_id
     WHERE o.durum IN ('BEKLİYOR', 'UYGULANIYOR')
       AND (lower(o.eylem->>'raporId') = lower($1) OR lower(o.eylem->'girdi'->>'raporId') = lower($1))
       AND (a.sahip_id = $3 OR o.atanan_id = $3)
       AND (o.atanan_id = $2 OR a.sahip_id = $2 OR o.atanan_id IS NULL)
       AND ($4::boolean OR (o.firma_id IS NOT NULL AND o.firma_id = ANY($5::bigint[])))
     LIMIT 1`,
    [raporId, kimlik.kullaniciId, sahipId, kimlik.tumFirmalar, [...kimlik.firmalar]],
  );
  return r.rows.length > 0;
}

export async function gorselRaporOku(db: Pick<Havuz, "query">, kimlik: Kimlik, raporId: string): Promise<GorselRaporKaydi> {
  if (!z.uuid().safeParse(raporId).success) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Görsel rapor numarası geçersiz.");
  }
  const r = (
    await db.query<{
      id: string;
      kullanici_id: string;
      firma_id: string | null;
      baslik: string;
      tema: GrafikTemasi;
      bicim: GrafikBicimi;
      dosya_adi: string;
      mime: "image/png" | "application/pdf";
      boyut: number;
      kart_sayisi: number;
      spec: Record<string, unknown>;
      icerik: Buffer;
      ucret_icerir: boolean;
    }>(
      `SELECT id, kullanici_id, firma_id, baslik, tema, bicim, dosya_adi, mime, boyut, kart_sayisi, spec, icerik, ucret_icerir
       FROM ai_gorsel_rapor WHERE id = $1`,
      [raporId],
    )
  ).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Görsel rapor bulunamadı.");
  const sahipId = Number(r.kullanici_id);
  const firmaId = r.firma_id === null ? null : Number(r.firma_id);
  if (sahipId !== kimlik.kullaniciId && !(await onayErisimiVar(db, kimlik, raporId, sahipId, firmaId))) {
    throw new HttpHatasi(403, "izin-yok", "Bu görsel rapora erişim izniniz yok.");
  }
  if (firmaId !== null && !firmaErisimi(kimlik, firmaId)) {
    throw new HttpHatasi(403, "firma-izni-yok", "Bu raporun firmasına erişim izniniz yok.", { firmaId });
  }
  if (r.ucret_icerir && !izinVar(kimlik, "alan.ucret")) {
    throw new HttpHatasi(403, "izin-yok", "Bu rapor ücret bilgisi içerdiği için alan.ucret izni gerekir.");
  }
  return {
    id: r.id,
    kullaniciId: sahipId,
    firmaId,
    baslik: r.baslik,
    tema: r.tema,
    bicim: r.bicim,
    dosyaAdi: r.dosya_adi,
    mime: r.mime,
    boyut: Number(r.boyut),
    kartSayisi: Number(r.kart_sayisi),
    spec: r.spec,
    icerik: r.icerik,
    ucretIcerir: Boolean(r.ucret_icerir),
  };
}

export async function gorselRaporIndir(
  c: Ctx,
  raporId: string,
  istenenBicim?: GrafikBicimi,
): Promise<{ dosyaAdi: string; mime: "image/png" | "application/pdf"; icerik: Buffer }> {
  if (!z.uuid().safeParse(raporId).success) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Görsel rapor numarası geçersiz.");
  }
  const k = c.kimlik!;
  if (!istenenBicim) {
    const kayit = await gorselRaporOku(c.db, k, raporId);
    return { dosyaAdi: kayit.dosyaAdi, mime: kayit.mime, icerik: kayit.icerik };
  }
  const meta = (
    await c.db.query<{
      id: string;
      kullanici_id: string;
      firma_id: string | null;
      baslik: string;
      bicim: GrafikBicimi;
      dosya_adi: string;
      mime: "image/png" | "application/pdf";
      spec: Record<string, unknown>;
      ucret_icerir: boolean;
    }>(
      `SELECT id, kullanici_id, firma_id, baslik, bicim, dosya_adi, mime, spec, ucret_icerir
       FROM ai_gorsel_rapor WHERE id = $1`,
      [raporId],
    )
  ).rows[0];
  if (!meta) throw new HttpHatasi(404, "bulunamadi", "Görsel rapor bulunamadı.");
  const sahipId = Number(meta.kullanici_id);
  const firmaId = meta.firma_id === null ? null : Number(meta.firma_id);
  if (sahipId !== k.kullaniciId && !(await onayErisimiVar(c.db, k, raporId, sahipId, firmaId))) {
    throw new HttpHatasi(403, "izin-yok", "Bu görsel rapora erişim izniniz yok.");
  }
  if (firmaId !== null && !firmaErisimi(k, firmaId)) {
    throw new HttpHatasi(403, "firma-izni-yok", "Bu raporun firmasına erişim izniniz yok.", { firmaId });
  }
  if (meta.ucret_icerir && !izinVar(k, "alan.ucret")) {
    throw new HttpHatasi(403, "izin-yok", "Bu rapor ücret bilgisi içerdiği için alan.ucret izni gerekir.");
  }
  if (istenenBicim === meta.bicim) {
    const row = (await c.db.query<{ icerik: Buffer }>("SELECT icerik FROM ai_gorsel_rapor WHERE id = $1", [raporId])).rows[0];
    if (!row) throw new HttpHatasi(404, "bulunamadi", "Görsel rapor bulunamadı.");
    return { dosyaAdi: meta.dosya_adi, mime: meta.mime, icerik: row.icerik };
  }
  // Farklı biçim dönüşümünde mevcut `icerik` BYTEA TOAST'tan okunmadan spec'ten üretilir.
  const { icerik } = await pythonGrafikCagir(c, meta.spec, istenenBicim);
  return {
    dosyaAdi: dosyaAdiYap(meta.baslik, istenenBicim),
    mime: mimeTuru(istenenBicim),
    icerik,
  };
}

/** Sayısal değeri güvenle okur; çevrilemezse null. */
function sayisalOku(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined || typeof v === "boolean") return null;
  if (typeof v !== "string") return null;
  const d = sayiOku(v);
  if (!d) return null;
  const n = d.toNumber();
  return Number.isFinite(n) ? n : null;
}

/** Otomasyon `grafikRapor` adımı için akış satırlarını 1 kartlı `grafik.uret` girdisine çevirir. */
export function satirlardanGrafikSpec(
  ogeler: readonly Oge[],
  ayar: Record<string, unknown>,
  bugun: string,
): GorselRaporGirdi {
  if (!ogeler.length) throw new HttpHatasi(422, "gecersiz-girdi", "Grafik üretilecek kayıt yok.");
  const baslik = String(ayar.baslik ?? "Görsel Rapor").trim() || "Görsel Rapor";
  const altBaslik = String(ayar.altBaslik ?? "").trim() || `${bugun.split("-").reverse().join(".")} · ${ogeler.length} kayıt`;
  const tur = (GRAFIK_TURLERI.includes(String(ayar.tur) as GrafikTuru) ? String(ayar.tur) : "cubuk") as GrafikTuru;
  const tema = (ayar.tema === "acik_baski" ? "acik_baski" : "koyu_neon") as GrafikTemasi;
  const bicim = (ayar.bicim === "pdf" ? "pdf" : "png") as GrafikBicimi;

  const etiketAlani = String(ayar.etiketAlani ?? "").trim();
  const degerAlani = String(ayar.degerAlani ?? "").trim();
  const grupAlani = String(ayar.grupAlani ?? "").trim();
  if (!etiketAlani || !degerAlani) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Etiket alanı ve değer alanı seçilmelidir.");
  }
  for (const ad of [etiketAlani, degerAlani, ...(grupAlani ? [grupAlani] : [])]) {
    if (gizliAlan(ad)) {
      throw new HttpHatasi(422, "gecersiz-girdi", `“${ad}” gizli bir alan olduğu için grafiğe aktarılamaz.`);
    }
  }

  const degerler: number[] = [];
  const etiketler: string[] = [];
  const xDeger: number[] = [];
  const gruplar: string[] = [];

  for (const oge of ogeler) {
    const y = sayisalOku(oge[degerAlani]);
    if (y === null) continue;
    degerler.push(y);
    etiketler.push(String(oge[etiketAlani] ?? "—"));
    const x = sayisalOku(oge[etiketAlani]);
    xDeger.push(x ?? degerler.length);
    if (grupAlani) gruplar.push(String(oge[grupAlani] ?? "Diğer"));
  }
  if (!degerler.length) {
    throw new HttpHatasi(422, "gecersiz-girdi", `“${degerAlani}” alanında grafik çizilecek sayısal değer bulunamadı.`);
  }

  let veri: Record<string, unknown>;
  if (tur === "isi_haritasi") {
    const satirAdlari = [...new Set(etiketler)].slice(0, 12);
    const sutunAdlari = grupAlani ? [...new Set(gruplar)].slice(0, 12) : [degerAlani];
    const satirIdx = new Map(satirAdlari.map((s, i) => [s, i]));
    const sutunIdx = new Map(sutunAdlari.map((s, i) => [s, i]));
    const matris = Array.from({ length: satirAdlari.length }, () => Array<number>(sutunAdlari.length).fill(0));
    for (let i = 0; i < degerler.length; i++) {
      const ri = satirIdx.get(etiketler[i]!);
      const ci = sutunIdx.get(grupAlani ? gruplar[i]! : degerAlani);
      if (ri !== undefined && ci !== undefined) matris[ri]![ci] = (matris[ri]![ci] ?? 0) + degerler[i]!;
    }
    veri = { satirlar: satirAdlari, sutunlar: sutunAdlari, matris };
  } else if (tur === "dagilim_bant") {
    veri = { x: xDeger, y: degerler, etiketler, xAd: etiketAlani, yAd: degerAlani };
  } else if (tur === "kume_aykiri") {
    veri = { x: xDeger, y: degerler, gruplar: grupAlani ? gruplar : etiketler.map(() => "Grup 1"), etiketler, xAd: etiketAlani, yAd: degerAlani };
  } else if (tur === "esik_egri") {
    veri = { x: xDeger, y: degerler, xAd: etiketAlani, yAd: degerAlani };
  } else if (tur === "yogunluk") {
    if (grupAlani) {
      const benzersiz = [...new Set(gruplar)].slice(0, 3);
      veri = {
        seriler: benzersiz.map((g) => ({ ad: g, degerler: degerler.filter((_, i) => gruplar[i] === g) })).filter((s) => s.degerler.length),
        xAd: degerAlani,
      };
    } else {
      veri = { degerler, xAd: degerAlani };
    }
  } else if (tur === "cizgi_bant") {
    if (grupAlani) {
      const benzersizEtiket = [...new Set(etiketler)].slice(0, 24);
      const benzersizGrup = [...new Set(gruplar)].slice(0, 5);
      const seriler = benzersizGrup.map((g) => ({
        ad: g,
        degerler: benzersizEtiket.map((et) => {
          let top = 0;
          for (let i = 0; i < degerler.length; i++) if (etiketler[i] === et && gruplar[i] === g) top += degerler[i]!;
          return top;
        }),
      }));
      veri = { etiketler: benzersizEtiket, seriler };
    } else {
      veri = { etiketler: etiketler.slice(0, 36), degerler: degerler.slice(0, 36) };
    }
  } else if (tur === "basamak_yol") {
    veri = { etiketler: etiketler.slice(0, 24), degerler: degerler.slice(0, 24) };
  } else if (tur === "halka") {
    veri = { etiketler: etiketler.slice(0, 20), degerler: degerler.slice(0, 20) };
  } else if (tur === "selale") {
    veri = { etiketler: etiketler.slice(0, 16), degerler: degerler.slice(0, 16) };
  } else if (tur === "hedef_halka") {
    const xKes = xDeger.slice(0, 48);
    const yKes = degerler.slice(0, 48);
    veri = {
      x: xKes,
      y: yKes,
      etiketler: etiketler.slice(0, 48),
      hedefX: xKes.at(-1) ?? 0,
      hedefY: yKes.at(-1) ?? 0,
      xAd: etiketAlani,
      yAd: degerAlani,
    };
  } else {
    veri = { etiketler: etiketler.slice(0, 20), degerler: degerler.slice(0, 20) };
  }

  // Tüm satırlar aynı tek firmadaysa firmaId atanır; eksik veya karma firmalarda null bırakılır.
  const satirFirmalari = ogeler.map((o) => {
    const n = Number(o.firmaId);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  });
  const tekFirma = satirFirmalari.every((f) => f !== null && f === satirFirmalari[0]) ? satirFirmalari[0]! : null;
  const kartBaslik = baslik.slice(0, 80);
  const altEtiket = `${etiketAlani} → ${degerAlani}`.slice(0, 100);
  const ucretIcerir = ucretTespitEt({ baslik, altBaslik, etiketAlani, degerAlani, grupAlani, veri });

  return {
    baslik: baslik.slice(0, 160),
    altBaslik: altBaslik.slice(0, 200),
    sagEtiket: bugun,
    tema,
    bicim,
    sutun: 1,
    firmaId: tekFirma,
    ucretIcerir,
    kartlar: [
      {
        tur: tur === "agac" || tur === "akis_agi" ? "cubuk" : tur,
        baslik: kartBaslik,
        altEtiket,
        veri,
      },
    ],
  };
}

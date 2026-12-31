/**
 * Generative UI, İleri Python Görsel & Ofis Dosyası Üretim araç paketi (30 araç):
 * - 8 Generative UI aracı (`tur: "etkilesimli"`, sandboxed HTML+CSS+JS iframe)
 * - 10 Ofis & Dosya Üretim aracı (`ai_cikti`, `/api/ai/cikti/:id`)
 * - 12 İleri Python Grafik aracı (`analiz.grafik` -> PNG `ai_cikti`)
 */
import { veriSuz } from "@bordro/ai";
import { z } from "zod";
import { aiCiktiKaydet, ucretIcerirMi } from "../cikti.js";
import { pythonSablonYuku, sablonAnaRengi, sablonCozumle, TABLO_TIPLERI } from "../sablon.js";
import { arac, type Arac, type Gorsel } from "../arac-ortak.js";
import { HttpHatasi } from "../../kimlik.js";
import { PythonHatasi } from "../../cikti/isci.js";

const MODUL = "Generative UI & Üretim";

const htmlGorsel = (g: { baslik: string; aciklama?: string; html: string; yukseklik?: number }): Gorsel => ({
  tur: "etkilesimli",
  baslik: g.baslik,
  aciklama: g.aciklama,
  html: g.html,
  yukseklik: g.yukseklik ?? 420,
});

const dosyaGorsel = (g: { baslik: string }, sonuc: unknown): Gorsel | null => {
  const s = sonuc as { ciktiId?: string; baslik?: string; bicim?: string; dosyaAdi?: string; boyut?: number; ozet?: string } | undefined;
  if (!s?.ciktiId) return null;
  return {
    tur: "dosyaCikti",
    ciktiId: s.ciktiId,
    baslik: s.baslik ?? g.baslik,
    bicim: s.bicim ?? "xlsx",
    dosyaAdi: s.dosyaAdi ?? "cikti",
    boyut: s.boyut ?? 0,
    ozet: s.ozet,
  };
};

const ofisCagir = async (c: Parameters<Arac["yurut"]>[0], yontem: string, parametre: Record<string, unknown>) => {
  try {
    return await c.isci.cagir<{ icerikBase64: string } & Record<string, unknown>>(yontem, parametre, 60_000);
  } catch (e) {
    if (e instanceof PythonHatasi) throw new HttpHatasi(422, "uretim-hata", e.message.replace(/^\w+:\s*/, "").slice(0, 400));
    throw e;
  }
};

const guiSema = z.object({
  baslik: z.string().min(1).max(140),
  aciklama: z.string().max(300).optional(),
  html: z.string().min(10).max(120_000).describe("Kendi içinde çalışan temiz HTML+CSS+JS içeriği (dış CDN veya fetch kullanma; TC/IBAN koyma)."),
  yukseklik: z.number().int().min(220).max(900).optional(),
  sablon: z.string().max(80).optional().describe("İsteğe bağlı şablon kodu veya adı"),
  firmaId: z.number().int().positive().nullable().optional(),
});

const guiArac = (ad: string, etiket: string, aciklama: string): [string, Arac] => [
  ad,
  arac({
    modul: MODUL, etiket, sayfa: null, girdi: guiSema, aciklama,
    async yurut(c, g) {
      const sb = await sablonCozumle(c, "ui", g.sablon ?? null, g.firmaId ?? null);
      const anaRenk = sablonAnaRengi(sb);
      const stil = `<style>:root{--primary:${anaRenk};--accent:${anaRenk};}</style>`;
      const hamHtml = String(veriSuz(g.html));
      const html = sb.marka || sb.kod ? `${stil}${hamHtml}` : hamHtml;
      return { gosterildi: true, baslik: g.baslik, aciklama: g.aciklama, html, yukseklik: g.yukseklik ?? 420 };
    },
    gorsel(_g, sonuc) {
      const s = sonuc as { baslik?: string; aciklama?: string; html?: string; yukseklik?: number } | undefined;
      if (!s?.html) return null;
      return htmlGorsel({ baslik: s.baslik ?? _g.baslik, aciklama: s.aciklama, html: s.html, yukseklik: s.yukseklik });
    },
  }),
];

const sablonParam = z.string().max(80).optional().describe("İsteğe bağlı şablon kodu veya adı (verilmezse varsayılan kullanılır)");
const tabloTipiParam = z.enum(TABLO_TIPLERI).optional().describe("İsteğe bağlı tablo düzeni: duz, kpi, gruplu, karsilastirma, pivot, karne, ikikat, coksekme");

const sekmeSema = z.object({
  ad: z.string().min(1).max(31),
  baslik: z.string().max(160).optional(),
  kolonlar: z.array(z.string()).min(1).max(60),
  satirlar: z.array(z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())])).max(10_000),
  toplamSatiri: z.boolean().optional(),
  ustBasliklar: z.array(z.object({ ad: z.string(), span: z.number().int().min(1) })).optional(),
  kpiler: z.array(z.object({ etiket: z.string(), deger: z.union([z.string(), z.number()]) })).max(4).optional(),
});

const bolumSema = z.object({
  baslik: z.string().max(160).optional(),
  metin: z.string().max(20_000).optional(),
  kolonlar: z.array(z.string()).optional(),
  satirlar: z.array(z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())])).optional(),
});

const grafikArac = (ad: string, etiket: string, tur: string, aciklama: string): [string, Arac] => [
  ad,
  arac({
    modul: MODUL, etiket, sayfa: "rapor",
    girdi: z.object({
      baslik: z.string().min(1).max(160),
      tema: z.enum(["acik_baski", "koyu_neon"]).default("acik_baski"),
      veri: z.record(z.string(), z.unknown()),
      firmaId: z.number().int().positive().nullable().optional(),
      sablon: sablonParam,
      ucretIcerir: z.boolean().optional(),
    }),
    aciklama,
    async yurut(c, g) {
      const temiz = veriSuz(g.veri) as Record<string, unknown>;
      const sb = await sablonCozumle(c, "grafik", g.sablon ?? null, g.firmaId ?? null);
      const markaRenk = sb.tema === "marka" || sb.tema === "ozel" ? sablonAnaRengi(sb) : null;
      const altBilgi = sb.ayar.altBilgi ?? sb.marka?.altBilgi ?? null;
      const r = await ofisCagir(c, "analiz.grafik", { tur, baslik: g.baslik, veri: temiz, tema: g.tema, markaRenk, altBilgi });
      return aiCiktiKaydet(c, {
        baslik: g.baslik,
        bicim: "png",
        icerik: Buffer.from(r.icerikBase64, "base64"),
        ozet: `${etiket} (${g.tema}${sb.ad ? ` · ${sb.ad}` : ""})`,
        firmaId: g.firmaId ?? null,
        ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik + " " + JSON.stringify(temiz).slice(0, 500)),
      });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
];

export const URETIM_ARACLARI: Record<string, Arac> = {
  // ── 8 Generative UI Aracı ──
  ...Object.fromEntries([
    guiArac("etkilesimli_ekran", "Etkileşimli HTML+CSS+JS ekran", "Sohbette yalıtılmış iframe içinde canlı HTML+CSS+JS bileşeni (filtreli tablo, hesaplayıcı, simülatör, kartlar) gösterir. Dış ağ ve API çağrısı kapalıdır."),
    guiArac("etkilesimli_dashboard", "Canlı yönetici dashboard'u", "KPI kartları, filtre düğmeleri ve görsel çubuklarla etkileşimli mini dashboard üretir."),
    guiArac("etkilesimli_whatif_zam", "Kaydırıcılı zam/prim simülatörü", "Kullanıcının kaydırıcılarla (slider) oranı değiştirip canlı maliyet etkisini gördüğü etkileşimli what-if aracı üretir."),
    guiArac("etkilesimli_karsilastirma", "Etkileşimli karşılaştırma tablosu", "Sekmeli, aranabilir ve sıralanabilir firma/mağaza/dönem karşılaştırma kartı üretir."),
    guiArac("etkilesimli_org_semasi", "Etkileşimli organizasyon şeması", "Katmanlı, açılıp kapanabilen SVG/HTML organizasyon ağacı gösterir."),
    guiArac("etkilesimli_surec_diyagrami", "Etkileşimli süreç / akış diyagramı", "Bordro, işe alım veya onay sürecini tıklanabilir adımlı diyagram olarak çizer."),
    guiArac("etkilesimli_takvim_cizelgesi", "Etkileşimli takvim / zaman çizelgesi", "Yasal bordro son günleri, tatiller veya vardiya planını görsel zaman çizelgesinde sunar."),
    guiArac("etkilesimli_kontrol_listesi", "İşaretlenebilir kontrol listesi", "Ay sonu bordro/SGK/KVKK kontrol maddelerini kullanıcının canlı işaretleyebileceği etkileşimli kart olarak gösterir."),
  ]),

  // ── 10 Ofis & Dosya Üretim Aracı ──
  excel_uret: arac({
    modul: MODUL, etiket: "Excel (.xlsx) dosyası üret", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), sekmeler: z.array(sekmeSema).min(1).max(20), sablon: sablonParam, tabloTipi: tabloTipiParam, firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "Çok sekmeli, şablon ve Marka Kiti destekli, 8 tablo tipli, otomatik sütun genişlikli ve opsiyonel SUM formüllü indirilebilir Excel (.xlsx) dosyası üretir.",
    async yurut(c, g) {
      const temiz = veriSuz(g.sekmeler) as Array<Record<string, unknown>>;
      const sb = await sablonCozumle(c, "xlsx", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.excel_uret", { baslik: g.baslik, sekmeler: temiz, sablon: pythonSablonYuku(sb, g.tabloTipi), marka: sb.marka });
      return aiCiktiKaydet(c, {
        baslik: g.baslik, bicim: "xlsx", icerik: Buffer.from(r.icerikBase64, "base64"),
        ozet: `${g.sekmeler.length} sekme${sb.ad ? ` · ${sb.ad}` : ""}`, firmaId: g.firmaId ?? null,
        ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik + " " + JSON.stringify(g.sekmeler.map((s) => s.kolonlar))),
      });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  excel_bordro_ozet_uret: arac({
    modul: MODUL, etiket: "Bordro özet Excel'i üret", sayfa: "bordro",
    girdi: z.object({ baslik: z.string().default("Bordro Özeti"), kolonlar: z.array(z.string()).min(1), satirlar: z.array(z.record(z.string(), z.unknown())), sablon: sablonParam, tabloTipi: tabloTipiParam, firmaId: z.number().int().positive().nullable().optional() }),
    aciklama: "Bordro ve maliyet özetini şablonlu ve toplam formüllü hazır Excel çalışma kitabı olarak üretir.",
    async yurut(c, g) {
      const temiz = veriSuz(g.satirlar) as Array<Record<string, unknown>>;
      const sb = await sablonCozumle(c, "xlsx", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.excel_uret", { baslik: g.baslik, sekmeler: [{ ad: "Bordro Ozeti", kolonlar: g.kolonlar, satirlar: temiz, toplamSatiri: true }], sablon: pythonSablonYuku(sb, g.tabloTipi), marka: sb.marka });
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "xlsx", icerik: Buffer.from(r.icerikBase64, "base64"), ozet: `${temiz.length} satır (toplam formüllü${sb.ad ? ` · ${sb.ad}` : ""})`, firmaId: g.firmaId ?? null, ucretIcerir: true });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  excel_karsilastirma_uret: arac({
    modul: MODUL, etiket: "Karşılaştırma Excel'i üret", sayfa: "karsilastirma",
    girdi: z.object({ baslik: z.string().default("Karşılaştırma Raporu"), sekmeler: z.array(sekmeSema).min(1).max(10), sablon: sablonParam, tabloTipi: tabloTipiParam, firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "İki dönem veya iki firma karşılaştırmasını şablonlu çok sekmeli indirilebilir Excel olarak üretir.",
    async yurut(c, g) {
      const temiz = veriSuz(g.sekmeler) as Array<Record<string, unknown>>;
      const sb = await sablonCozumle(c, "xlsx", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.excel_uret", { baslik: g.baslik, sekmeler: temiz, sablon: pythonSablonYuku(sb, g.tabloTipi ?? "karsilastirma"), marka: sb.marka });
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "xlsx", icerik: Buffer.from(r.icerikBase64, "base64"), ozet: `Karşılaştırma (${g.sekmeler.length} sekme${sb.ad ? ` · ${sb.ad}` : ""})`, firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  pdf_rapor_uret: arac({
    modul: MODUL, etiket: "Antetli PDF raporu üret", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), altBaslik: z.string().max(240).optional(), kpiler: z.array(z.object({ etiket: z.string(), deger: z.string() })).max(4).optional(), bolumler: z.array(bolumSema).max(30), sablon: sablonParam, firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "Türkçe karakterli, Marka Kiti logolu/renkli, KPI kutulu ve tablolu indirilebilir PDF raporu üretir.",
    async yurut(c, g) {
      const temiz = veriSuz(g.bolumler) as Array<Record<string, unknown>>;
      const sb = await sablonCozumle(c, "pdf", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.pdf_uret", { baslik: g.baslik, altBaslik: g.altBaslik ?? "", kpiler: veriSuz(g.kpiler ?? []), bolumler: temiz, sablon: pythonSablonYuku(sb), marka: sb.marka });
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "pdf", icerik: Buffer.from(r.icerikBase64, "base64"), ozet: `${g.bolumler.length} bölüm${sb.ad ? ` · ${sb.ad}` : ""}`, firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik + " " + (g.altBaslik ?? "")) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  pdf_yonetici_brifing_uret: arac({
    modul: MODUL, etiket: "Yönetici brifing PDF'i üret", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), donem: z.string().max(60), kpiler: z.array(z.object({ etiket: z.string(), deger: z.string() })).max(4), ozetMaddeleri: z.array(z.string()).max(20), tablolar: z.array(bolumSema).max(10).optional(), sablon: sablonParam, firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "Üst yönetim için Marka Kiti destekli, KPI odaklı brifing PDF'i üretir.",
    async yurut(c, g) {
      const bolumler = [{ baslik: "Yönetici Özeti", metin: g.ozetMaddeleri.map((m) => `• ${m}`).join("\n") }, ...(g.tablolar ?? [])];
      const sb = await sablonCozumle(c, "pdf", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.pdf_uret", { baslik: g.baslik, altBaslik: `Dönem: ${g.donem}`, kpiler: veriSuz(g.kpiler), bolumler: veriSuz(bolumler), sablon: pythonSablonYuku(sb), marka: sb.marka });
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "pdf", icerik: Buffer.from(r.icerikBase64, "base64"), ozet: `Yönetici brifingi (${g.donem}${sb.ad ? ` · ${sb.ad}` : ""})`, firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik + " " + g.ozetMaddeleri.join(" ")) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  docx_rapor_uret: arac({
    modul: MODUL, etiket: "Word (.docx) belgesi üret", sayfa: "belgeStudyosu",
    girdi: z.object({ baslik: z.string().min(1).max(160), altBaslik: z.string().max(240).optional(), bolumler: z.array(bolumSema).max(30), sablon: sablonParam, firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "Düzenlenebilir, Marka Kiti ve opsiyonel iskelet şablon destekli Word (.docx) raporu üretir.",
    async yurut(c, g) {
      const sb = await sablonCozumle(c, "docx", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.docx_uret", { baslik: g.baslik, altBaslik: g.altBaslik ?? "", bolumler: veriSuz(g.bolumler), sablon: pythonSablonYuku(sb), marka: sb.marka });
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "docx", icerik: Buffer.from(r.icerikBase64, "base64"), ozet: `${g.bolumler.length} bölüm${sb.ad ? ` · ${sb.ad}` : ""}`, firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  pptx_sunum_uret: arac({
    modul: MODUL, etiket: "PowerPoint (.pptx) sunumu üret", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), slaytlar: z.array(z.object({ baslik: z.string().min(1).max(140), maddeler: z.array(z.string()).max(10).optional(), metin: z.string().max(3000).optional() })).min(1).max(30), sablon: sablonParam, firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "Çok slaytlı, Marka Kiti renkli ve altbilgili indirilebilir PowerPoint (.pptx) yönetim sunumu üretir.",
    async yurut(c, g) {
      const sb = await sablonCozumle(c, "pptx", g.sablon ?? null, g.firmaId ?? null);
      const r = await ofisCagir(c, "ofis.pptx_uret", { baslik: g.baslik, slaytlar: veriSuz(g.slaytlar), sablon: pythonSablonYuku(sb), marka: sb.marka });
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "pptx", icerik: Buffer.from(r.icerikBase64, "base64"), ozet: `${g.slaytlar.length} slayt${sb.ad ? ` · ${sb.ad}` : ""}`, firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  csv_dosya_uret: arac({
    modul: MODUL, etiket: "CSV dosyası üret", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), kolonlar: z.array(z.string()).min(1), satirlar: z.array(z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())])).max(10_000), ayrac: z.enum([";", ","]).default(";"), firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "UTF-8 BOM'lu (Excel Türkçe uyumlu) indirilebilir CSV dosyası üretir.",
    async yurut(c, g) {
      const kac = (v: unknown) => {
        const ham = String(v ?? "");
        const s = /^[=+\-@\t\r]/.test(ham) ? `'${ham}` : ham;
        return s.includes(g.ayrac) || s.includes('"') || s.includes("\n") || s.includes("\r") ? `"${s.replaceAll('"', '""')}"` : s;
      };
      const temiz = veriSuz(g.satirlar) as Array<unknown[] | Record<string, unknown>>;
      const icerikSatirlari = [g.kolonlar.map(kac).join(g.ayrac), ...temiz.map((r) => (Array.isArray(r) ? r : g.kolonlar.map((k) => r[k])).map(kac).join(g.ayrac))];
      const buf = Buffer.from("\uFEFF" + icerikSatirlari.join("\r\n"), "utf8");
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "csv", icerik: buf, ozet: `${temiz.length} satır`, firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik + " " + g.kolonlar.join(" ")) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  json_dosya_uret: arac({
    modul: MODUL, etiket: "JSON veri dosyası üret", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), veri: z.unknown(), firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "Yapılandırılmış veriyi biçimli indirilebilir JSON dosyası olarak kaydeder.",
    async yurut(c, g) {
      const buf = Buffer.from(JSON.stringify(veriSuz(g.veri) ?? null, null, 2), "utf8");
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "json", icerik: buf, ozet: "JSON veri çıktısı", firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),
  html_rapor_dosyasi_uret: arac({
    modul: MODUL, etiket: "Tek dosya HTML rapor indir", sayfa: "rapor",
    girdi: z.object({ baslik: z.string().min(1).max(160), html: z.string().min(10).max(200_000), firmaId: z.number().int().positive().nullable().optional(), ucretIcerir: z.boolean().optional() }),
    aciklama: "İndirilip tarayıcıda tek başına açılabilen etkileşimli HTML rapor dosyası üretir.",
    async yurut(c, g) {
      const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">`;
      const temizHtml = String(veriSuz(g.html));
      const guvenliHtml = /<head\b[^>]*>/i.test(temizHtml)
        ? temizHtml.replace(/<head\b[^>]*>/i, (m) => `${m}\n${cspMeta}`)
        : `<!doctype html><html lang="tr"><head><meta charset="utf-8">${cspMeta}</head><body>${temizHtml}</body></html>`;
      const buf = Buffer.from(guvenliHtml, "utf8");
      return aiCiktiKaydet(c, { baslik: g.baslik, bicim: "html", icerik: buf, ozet: "Tek dosya HTML raporu", firmaId: g.firmaId ?? null, ucretIcerir: Boolean(g.ucretIcerir) || ucretIcerirMi(g.baslik) });
    },
    gorsel: (g, s) => dosyaGorsel(g, s),
  }),

  // ── 12 İleri Python Görsel Grafik Aracı ──
  ...Object.fromEntries([
    grafikArac("grafik_pareto", "Pareto 80/20 grafiği (PNG)", "pareto", "Sütun + kümülatif %80 eşik eğrili Pareto grafiği üretir. veri: {etiketler, degerler}."),
    grafikArac("grafik_kutu_dagilim", "Kutu (boxplot) dağılım grafiği", "kutu", "Gruplar arası medyan ve uç değer dağılımını kutu grafiğiyle çizer. veri: {gruplar: Record<string, number[]>}."),
    grafikArac("grafik_kohort_isi", "Kohort ısı haritası", "kohort", "Kohort tutunma veya dönem×mağaza matrisini ısı haritasıyla çizer. veri: {matris, satirlar?, etiketler?}."),
    grafikArac("grafik_radar_karne", "Radar (örümcek) karne grafiği", "radar", "Mağaza/bölge KPI karnesini çok eksenli radar grafiğiyle çizer. veri: {etiketler, degerler}."),
    grafikArac("grafik_selale_maliyet", "Şelale maliyet köprüsü (PNG)", "selale", "Başlangıçtan bitişe artış/azalış kalemlerini şelale grafiğiyle gösterir. veri: {etiketler, degerler}."),
    grafikArac("grafik_turkiye_il_haritasi", "İl bazlı mağaza sıralama grafiği", "cubuk", "İl/bölge bazlı maliyet veya ciro değerlerini yatay sıralı grafikle çizer. veri: {etiketler, degerler}."),
    grafikArac("grafik_zaman_serisi_tahmin", "Tahminli zaman serisi grafiği", "tahmin", "Gerçekleşen ve kesikli tahmin çizgisini birlikte çizer. veri: {degerler, tahmin?}."),
    grafikArac("grafik_korelasyon_matrisi", "Korelasyon ısı matrisi (PNG)", "korelasyon", "Korelasyon matrisini renk ölçekli ısı haritası olarak üretir. veri: {matris, satirlar?, etiketler?}."),
    grafikArac("grafik_kume_segment", "Küme segmentasyon grafiği", "kume", "K-means veya segment sonuçlarını renkli saçılım grafiğiyle çizer. veri: {x, y, gruplar?}."),
    grafikArac("grafik_anomali_sacilim", "Anomali saçılım grafiği", "anomali", "Normal ve aykırı noktaları saçılım grafiğinde ayırır. veri: {x, y, gruplar?}."),
    grafikArac("grafik_gantt_plan", "Gantt zaman planı grafiği", "gantt", "Proje/bordro/işe alım adımlarını Gantt çubuklarıyla çizer. veri: {gorevler: {ad, bas, sure}[]}."),
    grafikArac("grafik_coklu_kpi_pano", "Çoklu KPI karşılaştırma panosu", "cubuk", "Özet KPI karşılaştırmasını temiz PNG pano grafiği olarak üretir. veri: {etiketler, degerler}."),
  ]),
};

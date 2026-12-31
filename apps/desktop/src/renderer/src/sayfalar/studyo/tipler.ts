import type { JSONContent } from "@tiptap/core";
import type { SablonTasarimi } from "@bordro/db/tipler";
import { STUDYO_TURLERI } from "@bordro/db/belge-saf";

export const YAZI_TIPLERI = ["Times New Roman", "Inter", "Arial", "Georgia", "Calibri", "Verdana"] as const;

export const VARSAYILAN_TASARIM: SablonTasarimi = {
  tasarimDili: "modern",
  kagitTonu: "white",
  doku: "none",
  vurguSeridi: "left",
  koseYaricapi: 0,
  ustRozet: "KURUMSAL",
  qrGoster: true,
  muhurGoster: false,
  yogunluk: "balanced",
  vurguRengi: "#1E3A5F",
  antetDuzeni: "classic",
  yazi: "Inter",
  boyutPt: 10.5,
  satirAraligi: 1.4,
  kenarMm: 16,
  filigran: "",
  isoAltbilgi: true,
  iletisimAltbilgi: true,
};

export interface HazirTarif {
  id: string;
  ad: string;
  ozel?: boolean;
  dbId?: number;
  tasarim: Partial<SablonTasarimi>;
}

export const HAZIR_TARIFLER: readonly HazirTarif[] = [
  { id: "swiss", ad: "İsviçre Grid", tasarim: { tasarimDili: "grid", kagitTonu: "white", doku: "grid", vurguSeridi: "top", koseYaricapi: 0, vurguRengi: "#1E3A5F", yazi: "Inter", yogunluk: "balanced", ustRozet: "KURUMSAL", qrGoster: true, muhurGoster: false } },
  { id: "editorial", ad: "Lüks Editorial", tasarim: { tasarimDili: "editorial", kagitTonu: "cream", doku: "none", vurguSeridi: "frame", koseYaricapi: 8, vurguRengi: "#854D0E", yazi: "Georgia", yogunluk: "airy", ustRozet: "YÖNETİŞİM", qrGoster: false, muhurGoster: true } },
  { id: "dark-exec", ad: "Koyu Yönetici", tasarim: { tasarimDili: "modern", kagitTonu: "dark", doku: "dots", vurguSeridi: "left", koseYaricapi: 14, vurguRengi: "#D2AC67", yazi: "Inter", yogunluk: "balanced", ustRozet: "YÖNETİCİ ÖZETİ", qrGoster: true, muhurGoster: false } },
  { id: "bauhaus", ad: "Bauhaus Blok", tasarim: { tasarimDili: "modern", kagitTonu: "white", doku: "diag", vurguSeridi: "corner", koseYaricapi: 0, vurguRengi: "#DC2626", yazi: "Inter", yogunluk: "compact", ustRozet: "RESMÎ BELGE", qrGoster: true, muhurGoster: true } },
  { id: "pastel", ad: "Ferah Pastel", tasarim: { tasarimDili: "modern", kagitTonu: "pastel", doku: "dots", vurguSeridi: "left", koseYaricapi: 22, vurguRengi: "#0D9488", yazi: "Inter", yogunluk: "airy", ustRozet: "KURUMSAL", qrGoster: true, muhurGoster: false } },
  { id: "brutalist", ad: "Neo-Brütalist", tasarim: { tasarimDili: "brutalist", kagitTonu: "slate", doku: "grid", vurguSeridi: "brutal", koseYaricapi: 0, vurguRengi: "#4F46E5", yazi: "Arial", yogunluk: "compact", ustRozet: "PROJE / SÜREÇ", qrGoster: true, muhurGoster: true } },
];

export const tasarimBirlestir = (kismi: Partial<SablonTasarimi> | null | undefined): SablonTasarimi => ({
  ...VARSAYILAN_TASARIM,
  ...(kismi ?? {}),
});

export const turBilgisi = (turKodu: string) =>
  STUDYO_TURLERI.find((t) => t.kod === turKodu) ?? STUDYO_TURLERI[0];

/* ---- TipTap düğüm yardımcıları ---- */
const t = (text: string, bold = false): JSONContent => (bold ? { type: "text", text, marks: [{ type: "bold" }] } : { type: "text", text });
const a = (ad: string): JSONContent => ({ type: "alan", attrs: { ad } });
const p = (content: JSONContent[] = [], hiza?: "left" | "center" | "right" | "justify"): JSONContent => ({
  type: "paragraph",
  ...(hiza ? { attrs: { textAlign: hiza } } : {}),
  ...(content.length ? { content } : {}),
});
const h = (level: 1 | 2 | 3, metin: string, hiza?: "left" | "center" | "right"): JSONContent => ({
  type: "heading",
  attrs: { level, ...(hiza ? { textAlign: hiza } : {}) },
  content: [t(metin)],
});
const th = (metin: string): JSONContent => ({ type: "tableHeader", content: [p([t(metin, true)])] });
const td = (content: JSONContent[]): JSONContent => ({ type: "tableCell", content: [p(content)] });
const satir = (hucreler: JSONContent[]): JSONContent => ({ type: "tableRow", content: hucreler });
const tablo = (satirlar: JSONContent[]): JSONContent => ({ type: "table", content: satirlar });

export interface BlokTanimi {
  tip: string;
  kategori: string;
  etiket: string;
  uret: (baslik?: string) => JSONContent;
}

const blokSar = (tip: string, etiket: string, icerik: JSONContent[], hiza = "", zemin = "transparent", altBosluk = 6): JSONContent => ({
  type: "studyoBlok",
  attrs: { blokTipi: tip, etiket, hiza, zemin, altBosluk },
  content: icerik,
});

export const BLOK_KATALOGU: readonly BlokTanimi[] = [
  {
    tip: "title_band",
    kategori: "Üst Bilgi & Başlık",
    etiket: "Belge Başlık Bandı",
    uret: (baslik = "BELGE BAŞLIĞI") => blokSar("title_band", "Belge Başlık Bandı", [h(1, baslik.toLocaleUpperCase("tr"), "center")]),
  },
  {
    tip: "official_letter_head",
    kategori: "Üst Bilgi & Başlık",
    etiket: "Resmî Yazı Üstü (Tarih/Sayı/Konu)",
    uret: () => blokSar("official_letter_head", "Resmî Yazı Üstü", [
      p([t("Tarih: ", true), a("bugun")], "right"),
      p([t("Sayı: ", true), a("belge.evrak_no")]),
      p([t("Konu: ", true), t("...")]),
      p([t("İLGİLİ KURUM / BİRİM", true)], "center"),
    ]),
  },
  {
    tip: "meta_cards",
    kategori: "Üst Bilgi & Başlık",
    etiket: "Özet Meta Bilgi Bandı (2 Sütun)",
    uret: () => blokSar("meta_cards", "Özet Meta Bilgi Bandı", [
      tablo([
        satir([th("Lokasyon / Birim"), td([a("lokasyon.ad")]), th("Sorumlu"), td([a("personel.ad_soyad")])]),
        satir([th("Tarih"), td([a("bugun")]), th("Evrak No"), td([a("belge.evrak_no")])]),
      ]),
    ]),
  },
  {
    tip: "personel_grid",
    kategori: "Veri & Tablolar",
    etiket: "Personel / Bilgi Grid Tablosu",
    uret: () => blokSar("personel_grid", "Personel Bilgileri", [
      h(2, "Personel ve Görev Bilgileri"),
      tablo([
        satir([th("Adı Soyadı"), td([a("personel.ad_soyad")]), th("T.C. Kimlik No"), td([a("personel.tc")])]),
        satir([th("Görev Yeri / Şube"), td([a("lokasyon.ad")]), th("Görev / Unvan"), td([a("personel.gorev")])]),
        satir([th("İşlem Tarihi"), td([a("bugun")]), th("Evrak Referansı"), td([a("belge.evrak_no")])]),
      ]),
    ]),
  },
  {
    tip: "checklist_table",
    kategori: "Veri & Tablolar",
    etiket: "Kontrol Listesi / Teslim Tablosu",
    uret: () => blokSar("checklist_table", "Kontrol Listesi", [
      h(2, "Kontrol / Teslim Listesi"),
      tablo([
        satir([th("No"), th("Kalem / Kontrol Maddesi"), th("Durum"), th("Açıklama")]),
        satir([td([t("1")]), td([t("Kimlik / Özlük Evrak Kontrolü")]), td([t("☐ Tamam / ☐ Eksik")]), td([])]),
        satir([td([t("2")]), td([t("Ekipman / Zimmet Teslimi")]), td([t("☐ Tamam / ☐ Eksik")]), td([])]),
        satir([td([t("3")]), td([t("Sistem ve KVKK Bilgilendirmesi")]), td([t("☐ Tamam / ☐ Eksik")]), td([])]),
      ]),
    ]),
  },
  {
    tip: "eval_matrix",
    kategori: "Veri & Tablolar",
    etiket: "Değerlendirme / Puanlama Matrisi",
    uret: () => blokSar("eval_matrix", "Değerlendirme Matrisi", [
      h(2, "Performans / Değerlendirme Kriterleri"),
      tablo([
        satir([th("Kriter"), th("1"), th("2"), th("3"), th("Not")]),
        satir([td([t("Görev Yetkinliği ve İş Bilgisi")]), td([t("☐")]), td([t("☐")]), td([t("☐")]), td([])]),
        satir([td([t("İletişim ve Ekip Uyumu")]), td([t("☐")]), td([t("☐")]), td([t("☐")]), td([])]),
        satir([td([t("Kurumsal Kurallara Uyum")]), td([t("☐")]), td([t("☐")]), td([t("☐")]), td([])]),
      ]),
    ]),
  },
  {
    tip: "standard_text",
    kategori: "Metin & Vurgu",
    etiket: "Standart Amaç & Kapsam Metni",
    uret: () => blokSar("standard_text", "Amaç ve Kapsam", [
      h(2, "1. Amaç, Kapsam ve Açıklama"),
      p([t("İşbu belge, "), a("lokasyon.ad"), t(" biriminde görev yapan "), a("personel.ad_soyad"), t(" ile ilgili insan kaynakları süreçlerinin şirket standartlarına ve yürürlükteki mevzuata uygun şekilde yürütülmesi amacıyla düzenlenmiştir.")], "justify"),
      p([t("İlgili personel ve birim yöneticisi, bu belgede belirtilen hususların doğruluğunu ve eksiksiz uygulandığını kabul eder.")], "justify"),
    ]),
  },
  {
    tip: "callout_note",
    kategori: "Metin & Vurgu",
    etiket: "Vurgu / Bilgi Kutusu (KVKK)",
    uret: () => blokSar("callout_note", "Bilgi Kutusu", [
      { type: "callout", content: [p([t("ÖNEMLİ BİLGİLENDİRME: ", true), t("Bu belge 6698 sayılı KVKK kapsamında yalnızca ilgili insan kaynakları süreci için düzenlenmiştir.")])] },
    ]),
  },
  {
    tip: "bullet_list",
    kategori: "Metin & Vurgu",
    etiket: "Madde İşaretli Kurallar Listesi",
    uret: () => blokSar("bullet_list", "Uygulama Esasları", [
      h(2, "Uygulama Esasları"),
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [p([t("Tüm belgeler yürürlükteki revizyon numarası ile kullanılır.")])] },
          { type: "listItem", content: [p([t("Islak veya elektronik imza tamamlanmadan özlük dosyasına kaldırılmaz.")])] },
          { type: "listItem", content: [p([t("Güncellemeler Belge Stüdyosu üzerinden sürüm verilerek saklanır.")])] },
        ],
      },
    ]),
  },
  {
    tip: "divider_space",
    kategori: "Metin & Vurgu",
    etiket: "Yatay Ayırıcı Çizgi",
    uret: () => blokSar("divider_space", "Ayırıcı Çizgi", [{ type: "horizontalRule" }]),
  },
  {
    tip: "witness_sign",
    kategori: "Onay & İmza",
    etiket: "3 Tanıklı Tutanak İmza Bloğu",
    uret: () => blokSar("witness_sign", "Tanık İmzaları", [
      h(2, "Tanıklar ve Tespit İmzaları"),
      tablo([
        satir([th("1. Tanık"), th("2. Tanık"), th("3. Tanık")]),
        satir([td([t("Ad Soyad / Ünvan:"), { type: "hardBreak" }, { type: "hardBreak" }, t("İmza:")]), td([t("Ad Soyad / Ünvan:"), { type: "hardBreak" }, { type: "hardBreak" }, t("İmza:")]), td([t("Ad Soyad / Ünvan:"), { type: "hardBreak" }, { type: "hardBreak" }, t("İmza:")])]),
      ]),
    ]),
  },
  {
    tip: "teblig_box",
    kategori: "Onay & İmza",
    etiket: "Tebliğ & Tebellüğ Kutusu",
    uret: () => blokSar("teblig_box", "Tebliğ / Tebellüğ", [
      {
        type: "callout",
        content: [
          p([t("TEBLİĞ / TEBELLÜĞ BEYANI: ", true), t("İşbu belgenin bir nüshasını elden teslim aldım, okudum ve anladım.")]),
          p([t("Adı Soyadı: ", true), a("personel.ad_soyad"), t("    Tarih: ", true), a("bugun"), t("    İmza: ", true), t("........................")]),
        ],
      },
    ]),
  },
  {
    tip: "approval_matrix",
    kategori: "Onay & İmza",
    etiket: "Çoklu Onay Matrisi",
    uret: () => blokSar("approval_matrix", "Onay Matrisi", [
      h(2, "Onay Matrisi"),
      tablo([
        satir([th("Hazırlayan"), th("İK Müdürü"), th("Birim Yöneticisi"), th("Genel Müdür")]),
        satir([td([t("Ad Soyad / İmza")]), td([t("Ad Soyad / İmza")]), td([t("Ad Soyad / İmza")]), td([t("Ad Soyad / İmza")])]),
      ]),
    ]),
  },
  {
    tip: "employee_declaration",
    kategori: "Onay & İmza",
    etiket: "Çalışan Beyanı & Taahhüt",
    uret: () => blokSar("employee_declaration", "Çalışan Beyanı", [
      h(2, "Çalışan Beyanı ve Taahhüt"),
      p([t("Bu formda yer alan tüm bilgilerin doğru ve eksiksiz olduğunu, şirket kurallarına ve KVKK aydınlatma metnine uygun hareket edeceğimi beyan ve taahhüt ederim.")], "justify"),
      p([a("personel.ad_soyad"), { type: "hardBreak" }, t("Tarih: "), a("bugun"), t(" · İmza: ........................")], "right"),
    ]),
  },
];

export function blokUret(tip: string, baslik?: string): JSONContent {
  const b = BLOK_KATALOGU.find((x) => x.tip === tip) ?? BLOK_KATALOGU[6]!;
  return b.uret(baslik);
}

export function turIcinBaslangicBelgesi(turKodu: string, baslik: string): JSONContent {
  const tipler =
    turKodu === "TTN" || turKodu === "SV" || turKodu === "IHT"
      ? ["title_band", "personel_grid", "standard_text", "witness_sign", "teblig_box"]
      : turKodu === "BLG"
        ? ["official_letter_head", "standard_text", "approval_matrix"]
        : turKodu === "YNT" || turKodu === "PRS"
          ? ["title_band", "meta_cards", "standard_text", "bullet_list", "approval_matrix"]
          : turKodu === "SOZ"
            ? ["title_band", "personel_grid", "standard_text", "callout_note", "employee_declaration"]
            : turKodu === "FRM" || turKodu === "IZN" || turKodu === "AVN"
              ? ["title_band", "personel_grid", "checklist_table", "employee_declaration"]
              : ["title_band", "meta_cards", "standard_text", "checklist_table", "approval_matrix"];
  return { type: "doc", content: tipler.map((k) => blokUret(k, baslik)) };
}

export interface HazirSablon {
  id: string;
  ad: string;
  turKodu: string;
  aciklama: string;
  tasarim: Partial<SablonTasarimi>;
  belge: JSONContent;
}

const tarifTasarimi = (tarifId: string, ek: Partial<SablonTasarimi> = {}): Partial<SablonTasarimi> => ({
  ...(HAZIR_TARIFLER.find((x) => x.id === tarifId)?.tasarim ?? {}),
  tarifId,
  ...ek,
});

export const HAZIR_SABLONLAR: readonly HazirSablon[] = [
  {
    id: "hazir-frm",
    ad: "Standart İK Form Şablonu",
    turKodu: "FRM",
    aciklama: "Personel bilgi tablosu, kontrol listesi ve çalışan beyanı.",
    tasarim: tarifTasarimi("pastel", { vurguRengi: "#2563EB" }),
    belge: turIcinBaslangicBelgesi("FRM", "Standart İK Formu"),
  },
  {
    id: "hazir-ttn",
    ad: "Devamsızlık ve Olay Tutanağı",
    turKodu: "TTN",
    aciklama: "3 tanıklı imza bloğu ve tebliğ/tebellüğ kutusu içerir.",
    tasarim: tarifTasarimi("bauhaus", { vurguRengi: "#DC2626" }),
    belge: turIcinBaslangicBelgesi("TTN", "Devamsızlık ve Olay Tutanağı"),
  },
  {
    id: "hazir-blg",
    ad: "Resmî Kurum Yazışma Şablonu",
    turKodu: "BLG",
    aciklama: "Tarih, sayı, konu başlıklı resmî yazışma ve onay matrisi.",
    tasarim: tarifTasarimi("swiss", { vurguRengi: "#1E3A5F" }),
    belge: turIcinBaslangicBelgesi("BLG", "Resmî Kurum Yazısı"),
  },
  {
    id: "hazir-ynt",
    ad: "Kurumsal Prosedür ve Yönetmelik",
    turKodu: "YNT",
    aciklama: "Özet bilgi bandı, uygulama esasları ve onay matrisi.",
    tasarim: tarifTasarimi("editorial", { vurguRengi: "#1B4D3E" }),
    belge: turIcinBaslangicBelgesi("YNT", "Kurumsal Prosedür ve Yönetmelik"),
  },
  {
    id: "hazir-soz",
    ad: "Belirsiz Süreli İş Sözleşmesi",
    turKodu: "SOZ",
    aciklama: "Görev bilgileri, kapsam maddeleri, KVKK uyarısı ve imza beyanı.",
    tasarim: tarifTasarimi("swiss", { vurguRengi: "#7C3AED" }),
    belge: turIcinBaslangicBelgesi("SOZ", "Belirsiz Süreli İş Sözleşmesi"),
  },
];

export interface OrnekEnvanterOgesi {
  kod: string;
  turKodu: string;
  surecKodu: string;
  ad: string;
  durum: "TASLAK" | "INCELEMEDE" | "ONAY_BEKLIYOR" | "YAYINDA" | "REZERV" | "ARSIV";
  revizyon: number;
  duzenleyen: string;
  onaylayan: string;
  ykOnayli?: boolean;
}

export const ORNEK_ENVANTER: readonly OrnekEnvanterOgesi[] = [
  { kod: "İK-PRJ-00001", turKodu: "PRJ", surecKodu: "00", ad: "Kurumsal Belge Mimarisi Proje Şartnamesi", durum: "YAYINDA", revizyon: 1, duzenleyen: "İK Direktörlüğü", onaylayan: "Yönetim Kurulu", ykOnayli: true },
  { kod: "İK-BLG-00001.01", turKodu: "BLG", surecKodu: "00", ad: "Resmî Kurum Yazışma Şablonu", durum: "YAYINDA", revizyon: 0, duzenleyen: "İK Operasyon", onaylayan: "İK Müdürü" },
  { kod: "İK-FRM-01001", turKodu: "FRM", surecKodu: "01", ad: "İş Başvuru Formu", durum: "YAYINDA", revizyon: 2, duzenleyen: "İşe Alım Ekibi", onaylayan: "İK Müdürü" },
  { kod: "İK-LST-01001", turKodu: "LST", surecKodu: "01", ad: "İşe Giriş Evrakları Kontrol Listesi", durum: "YAYINDA", revizyon: 1, duzenleyen: "Özlük Ekibi", onaylayan: "İK Müdürü" },
  { kod: "İK-SOZ-02001", turKodu: "SOZ", surecKodu: "02", ad: "Belirsiz Süreli İş Sözleşmesi", durum: "YAYINDA", revizyon: 1, duzenleyen: "Hukuk & İK", onaylayan: "İK Direktörü" },
  { kod: "İK-IZN-03001", turKodu: "IZN", surecKodu: "03", ad: "Yıllık İzin Talep Formu", durum: "YAYINDA", revizyon: 2, duzenleyen: "Bordro Ekibi", onaylayan: "İK Müdürü" },
  { kod: "İK-TTN-04001.01", turKodu: "TTN", surecKodu: "04", ad: "Devamsızlık Tespit Tutanağı", durum: "YAYINDA", revizyon: 1, duzenleyen: "Hukuk & İK", onaylayan: "İK Müdürü" },
  { kod: "İK-SV-04001", turKodu: "SV", surecKodu: "04", ad: "Savunma İstem Yazısı", durum: "ONAY_BEKLIYOR", revizyon: 0, duzenleyen: "Hukuk & İK", onaylayan: "İK Müdürü" },
  { kod: "İK-IHT-04001", turKodu: "IHT", surecKodu: "04", ad: "Resmî İhtarname Şablonu", durum: "TASLAK", revizyon: 0, duzenleyen: "Hukuk Müşavirliği", onaylayan: "Yönetim Kurulu" },
  { kod: "İK-YNT-11001", turKodu: "YNT", surecKodu: "11", ad: "Prim Uygulama Yönetmeliği", durum: "YAYINDA", revizyon: 2, duzenleyen: "Ücretlendirme", onaylayan: "Yönetim Kurulu", ykOnayli: true },
  { kod: "İK-RPR-13001", turKodu: "RPR", surecKodu: "13", ad: "Personel Devir ve Verimlilik Raporu", durum: "YAYINDA", revizyon: 1, duzenleyen: "İK Analitik", onaylayan: "Genel Müdür" },
];

export const ORNEK_WHITEBOARD = {
  nodes: [
    { id: "f1", type: "frame", position: { x: 20, y: 20 }, style: { width: 290, height: 390 }, data: { title: "1. İŞE ALIM & PROJE", color: "#2563EB" } },
    { id: "f2", type: "frame", position: { x: 350, y: 20 }, style: { width: 290, height: 390 }, data: { title: "2. DİSİPLİN & KARAR", color: "#DC2626" } },
    { id: "f3", type: "frame", position: { x: 680, y: 20 }, style: { width: 280, height: 390 }, data: { title: "3. ARŞİV & RAPORLAMA", color: "#059669" } },
    { id: "n1", type: "doc", position: { x: 45, y: 78 }, data: { title: "Kurumsal Belge Mimarisi Şartnamesi", docCode: "İK-PRJ-00001", docType: "PRJ", note: "Ana Yönetişim Çatısı", color: "#C026D3" } },
    { id: "n2", type: "doc", position: { x: 45, y: 215 }, data: { title: "İş Başvuru Formu", docCode: "İK-FRM-01001", docType: "FRM", note: "Genel · Yayında", color: "#2563EB" } },
    { id: "n3", type: "doc", position: { x: 375, y: 78 }, data: { title: "Devamsızlık Tespit Tutanağı", docCode: "İK-TTN-04001.01", docType: "TTN", note: "3 Tanıklı Tutanak", color: "#DC2626" } },
    { id: "n4", type: "diamond", position: { x: 418, y: 230 }, data: { title: "YK Onayı Gerekli mi?", color: "#D97706" } },
    { id: "n5", type: "cylinder", position: { x: 730, y: 80 }, data: { title: "Özlük & Evrak Arşivi", color: "#0891B2" } },
    { id: "n6", type: "doc", position: { x: 705, y: 235 }, data: { title: "Devir & Verimlilik Raporu", docCode: "İK-RPR-13001", docType: "RPR", note: "Genel Müdürlük Raporu", color: "#0284C7" } },
    { id: "n7", type: "sticky", position: { x: 45, y: 332 }, data: { title: "Kartları sürükleyin, tutamaçlardan ok çekin.", color: "#FEF3C7" } },
  ],
  edges: [
    { id: "e1", source: "n1", target: "n3", label: "Süreç Kuralı", type: "default", data: { color: "#64748B", dashed: false } },
    { id: "e2", source: "n3", target: "n4", label: "İhlal Kontrolü", type: "straight", data: { color: "#DC2626", dashed: false } },
    { id: "e3", source: "n4", target: "n5", label: "Evet → Arşiv", type: "smoothstep", data: { color: "#059669", dashed: true } },
    { id: "e4", source: "n5", target: "n6", label: "KPI Verisi", type: "default", data: { color: "#2563EB", dashed: false } },
  ],
};

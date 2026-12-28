/**
 * Organizasyon ve İş Analizi için Excel içe aktarma + boş şablon (`org:sablon`, `org:excelOnizle`, `org:excelUygula`, `isa:*` karşılıkları).
 * Dosya tarayıcıdan `POST /api/yukle?amac=org|isa` ile yüklenir, kanala `yukleme:<kimlik>` olarak verilir.
 *
 * Çalışma biçimi: önizleme ile uygulama AYNI kodu çalıştırır. Satırlar, mevcut kayıt kanallarıyla (birimKaydet, gorevKaydet, ...) TEK işlem içinde
 * işlenir; her satır kendi SAVEPOINT'inde olduğundan hata o satıra yazılır. Önizlemede işlem her zaman geri alınır; uygulamada ise
 * yalnız HİÇ HATA yoksa işlenir (hep ya da hiç). Böylece kod üretimi, doğrulama ve denetim izi elle girişle birebir aynıdır.
 *
 * Kurallar: kodlar dosyadan değil kısaltmalardan üretilir (kod değişmez); mevcut kayıt kodu/adıyla eşleşirse GÜNCELLENİR, aynıysa AYNI sayılır
 * (aynı dosya ikinci kez kayıt çoğaltmaz); isteğe bağlı bir hücre boşsa mevcut değer KORUNUR (boşaltmaz). "Not" sütununda ÖRNEK yazan satırlar atlanır.
 * Görev tanımı, TASLAK sürüm olarak yazılır (onay akışı ayrıdır). Personele, bordroya HİÇ dokunulmaz.
 */
import { sade } from "@bordro/db/ice-alanlar";
import type { Havuz, Istemci } from "@bordro/db-pg";
import ExcelJS from "exceljs";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { isaKanallari } from "./isa.js";
import { birimKodu, departmanKodu, gorevKodu, kisaltmaGecerli, kodTemizle, metinNormal } from "./org-kod.js";
import { organizasyonKanallari } from "./organizasyon.js";

export type OrgExcelTur = "org" | "isa";
export type OrgExcelDurum = "YENI" | "GUNCELLE" | "AYNI" | "HATA";
export interface OrgExcelSatir { sayfa: string; satir: number; durum: OrgExcelDurum; kod: string; ad: string; mesaj: string }
export interface OrgExcelSonuc {
  dosya: string; uygulandi: boolean;
  ozet: { yeni: number; guncellenen: number; ayni: number; hata: number };
  satirlar: OrgExcelSatir[]; uyarilar: string[];
}

const EN_COK_SATIR = 5000;
const MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/* ------------------------------------------------------------------ sayfa / sütun tanımları */

interface Sutun { anahtar: string; baslik: string; zorunlu?: boolean; esler?: string[]; genislik?: number; liste?: string[]; metin?: boolean }
interface Sayfa { ad: string; sutunlar: Sutun[]; ornek: string[][]; aciklama: string }
const NOT: Sutun = { anahtar: "not", baslik: "Not (ÖRNEK yazılı satırlar atlanır)", esler: ["not", "notu", "aciklama notu"], genislik: 24 };

export const ORG_SAYFALARI: Sayfa[] = [
  {
    ad: "Birimler", aciklama: "Departman ve birimler. 'Üst Departman' boşsa satır DEPARTMAN olur (kod D-<kısaltma>); doluysa o departmanın altında BİRİM (D-<dept>-<kısaltma>).",
    sutunlar: [
      { anahtar: "kisaltma", baslik: "Kısaltma *", zorunlu: true, esler: ["kisaltma", "kisa ad"], genislik: 12, metin: true },
      { anahtar: "ust", baslik: "Üst Departman", esler: ["ust departman", "ust birim", "departman"], genislik: 16, metin: true },
      { anahtar: "ad", baslik: "Ad *", zorunlu: true, esler: ["ad", "birim adi", "departman adi"], genislik: 34 },
      { anahtar: "maliyet", baslik: "Maliyet Merkezi Kodu", esler: ["maliyet merkezi kodu", "maliyet merkezi"], genislik: 20, metin: true },
      { anahtar: "aciklama", baslik: "Açıklama", esler: ["aciklama"], genislik: 34 },
      NOT,
    ],
    ornek: [
      ["LD", "", "Lojistik ve Depo", "MM-100", "Örnek departman", "ÖRNEK"],
      ["TT", "LD", "Transfer ve Tasnif", "", "Örnek birim", "ÖRNEK"],
      ["IK", "", "İnsan Kaynakları", "", "", "ÖRNEK"],
    ],
  },
  {
    ad: "Görevler", aciklama: "Görevler. 'Birim Kodu' departman ya da birim kodudur (ör. D-LD-TT). Görev kodu = <departman kısaltması>-<görev kısaltması> olarak üretilir.",
    sutunlar: [
      { anahtar: "birim", baslik: "Birim Kodu *", zorunlu: true, esler: ["birim kodu", "birim", "departman kodu"], genislik: 16, metin: true },
      { anahtar: "kisaltma", baslik: "Kısaltma *", zorunlu: true, esler: ["kisaltma", "kisa ad"], genislik: 12, metin: true },
      { anahtar: "ad", baslik: "Görev Adı *", zorunlu: true, esler: ["gorev adi", "ad", "gorev"], genislik: 32 },
      { anahtar: "bagli", baslik: "Bağlı Olduğu Görev Kodu", esler: ["bagli oldugu gorev kodu", "bagli gorev kodu", "bagli gorev", "amir gorev kodu"], genislik: 22, metin: true },
      { anahtar: "aile", baslik: "Görev Ailesi", esler: ["gorev ailesi", "aile"], genislik: 22 },
      { anahtar: "seviye", baslik: "Seviye", esler: ["seviye"], genislik: 16, liste: ["UST_YONETIM", "MUDUR", "YONETICI", "SEF_SORUMLU", "KIDEMLI_UZMAN", "UZMAN", "UZMAN_YRD", "OPERASYON", "DESTEK", "OZEL"] },
      { anahtar: "sgk", baslik: "SGK Meslek Kodu", esler: ["sgk meslek kodu", "meslek kodu", "sgk kodu"], genislik: 16, metin: true },
      { anahtar: "sgkYeterli", baslik: "SGK Kodu Yeterli mi (E/H)", esler: ["sgk kodu yeterli mi e h", "sgk yeterli", "sgk kodu yeterli mi"], genislik: 18, liste: ["E", "H"] },
      { anahtar: "sgkNotu", baslik: "SGK Notu", esler: ["sgk notu"], genislik: 28 },
      NOT,
    ],
    ornek: [
      ["D-LD", "MUD", "Depo Müdürü", "", "Depo Yönetimi", "MUDUR", "", "H", "Resmî kodda tam karşılık yok", "ÖRNEK"],
      ["D-LD-TT", "OPR", "Tasnif Operatörü", "LD-MUD", "Depo Operasyon", "OPERASYON", "9333.01", "E", "", "ÖRNEK"],
    ],
  },
  {
    ad: "Görev Tanımı", aciklama: "Görev tanımı maddeleri: her satır bir madde. Aynı 'Görev Kodu' satırları tek TASLAK sürüm olur; amaç/nitelik/koşul/hazırlayan ilk dolu satırdan alınır. Onay ekrandan yapılır.",
    sutunlar: [
      { anahtar: "gorev", baslik: "Görev Kodu *", zorunlu: true, esler: ["gorev kodu", "gorev"], genislik: 14, metin: true },
      { anahtar: "amac", baslik: "Amaç", esler: ["amac"], genislik: 36 },
      { anahtar: "nitelik", baslik: "Nitelikler", esler: ["nitelikler", "nitelik"], genislik: 30 },
      { anahtar: "kosul", baslik: "Çalışma Koşulları", esler: ["calisma kosullari", "kosullar"], genislik: 28 },
      { anahtar: "hazirlayan", baslik: "Hazırlayan", esler: ["hazirlayan"], genislik: 18 },
      { anahtar: "tur", baslik: "Madde Türü *", zorunlu: true, esler: ["madde turu", "tur"], genislik: 14, liste: ["GOREV", "SORUMLULUK", "YETKI"] },
      { anahtar: "madde", baslik: "Madde Metni *", zorunlu: true, esler: ["madde metni", "madde"], genislik: 60 },
      NOT,
    ],
    ornek: [
      ["LD-OPR", "Gelen malın doğru ve hızlı tasnifini sağlamak", "Lise mezunu", "Vardiyalı çalışma", "Örnek Hazırlayan", "GOREV", "Gelen kolileri tasnif eder.", "ÖRNEK"],
      ["LD-OPR", "", "", "", "", "SORUMLULUK", "Tasnif hatalarından sorumludur.", "ÖRNEK"],
    ],
  },
];

export const ISA_SAYFALARI: Sayfa[] = [
  {
    ad: "Süreçler", aciklama: "Süreçler. Kod otomatik verilir (P-<departman>-NN). Aynı birimde aynı ad ikinci kez yazılırsa kayıt güncellenir.",
    sutunlar: [
      { anahtar: "birim", baslik: "Birim Kodu *", zorunlu: true, esler: ["birim kodu", "birim"], genislik: 16, metin: true },
      { anahtar: "ad", baslik: "Süreç Adı *", zorunlu: true, esler: ["surec adi", "ad", "surec"], genislik: 36 },
      { anahtar: "grup", baslik: "Grup", esler: ["grup", "surec grubu"], genislik: 22 },
      { anahtar: "sahip", baslik: "Süreç Sahibi Görev Kodu", esler: ["surec sahibi gorev kodu", "sahip gorev kodu", "sahip"], genislik: 22, metin: true },
      NOT,
    ],
    ornek: [["D-LD-TT", "Gelen Mal Kabul ve Tasnif", "Depo Operasyon", "LD-MUD", "ÖRNEK"]],
  },
  {
    ad: "Threadler", aciklama: "Thread = bir görevin tekrarlayan iş parçası. Süreç: kod ya da ad. Madde kodu boşsa 'gölge iş' sayılır. Aylık saat = süre × hacim / 60.",
    sutunlar: [
      { anahtar: "surec", baslik: "Süreç (Kod veya Ad) *", zorunlu: true, esler: ["surec kod veya ad", "surec", "surec kodu", "surec adi"], genislik: 28 },
      { anahtar: "gorev", baslik: "Görev Kodu *", zorunlu: true, esler: ["gorev kodu", "gorev"], genislik: 14, metin: true },
      { anahtar: "alici", baslik: "Alıcı Görev Kodu", esler: ["alici gorev kodu", "alici gorev", "alici"], genislik: 16, metin: true },
      { anahtar: "madde", baslik: "Görev Maddesi Kodu", esler: ["gorev maddesi kodu", "madde kodu", "madde"], genislik: 18, metin: true },
      { anahtar: "ad", baslik: "Thread Adı *", zorunlu: true, esler: ["thread adi", "ad", "thread"], genislik: 36 },
      { anahtar: "cikti", baslik: "Çıktı Birimi *", zorunlu: true, esler: ["cikti birimi", "cikti"], genislik: 14 },
      { anahtar: "std", baslik: "Standart Süre (dk) *", zorunlu: true, esler: ["standart sure dk", "standart sure", "sure dk", "sure"], genislik: 16 },
      { anahtar: "hacim", baslik: "Aylık Hacim *", zorunlu: true, esler: ["aylik hacim", "hacim"], genislik: 14 },
      { anahtar: "sinif", baslik: "Sınıf *", zorunlu: true, esler: ["sinif"], genislik: 10, liste: ["KD", "IG", "KDS"] },
      { anahtar: "otomasyon", baslik: "Otomasyon *", zorunlu: true, esler: ["otomasyon", "otomasyon potansiyeli"], genislik: 12, liste: ["DUSUK", "ORTA", "YUKSEK"] },
      NOT,
    ],
    ornek: [
      ["Gelen Mal Kabul ve Tasnif", "LD-OPR", "LD-MUD", "", "Koli sayımı ve etiketleme", "koli", "3", "12000", "KD", "ORTA", "ÖRNEK"],
      ["Gelen Mal Kabul ve Tasnif", "LD-OPR", "", "", "Hasarlı koli tutanağı", "tutanak", "10", "150", "IG", "YUKSEK", "ÖRNEK"],
    ],
  },
  {
    ad: "Pipeline", aciklama: "Pipeline = uçtan uca akış; her satır bir adım (sıra = satır sırası). Thread kodu doluysa adım o thread'e bağlanır; birim kodu devir sayımı içindir. Aynı adlı pipeline'ın adımları bütün olarak yenilenir.",
    sutunlar: [
      { anahtar: "pipeline", baslik: "Pipeline Adı *", zorunlu: true, esler: ["pipeline adi", "pipeline", "ad"], genislik: 30 },
      { anahtar: "tetik", baslik: "Başlangıç Tetiği", esler: ["baslangic tetigi", "tetik"], genislik: 26 },
      { anahtar: "bitis", baslik: "Bitiş Çıktısı", esler: ["bitis ciktisi", "bitis"], genislik: 26 },
      { anahtar: "etiket", baslik: "Adım Etiketi *", zorunlu: true, esler: ["adim etiketi", "adim", "etiket"], genislik: 32 },
      { anahtar: "thread", baslik: "Thread Kodu", esler: ["thread kodu", "thread"], genislik: 18, metin: true },
      { anahtar: "birim", baslik: "Birim Kodu", esler: ["birim kodu", "birim"], genislik: 16, metin: true },
      { anahtar: "bekleme", baslik: "Bekleme (saat)", esler: ["bekleme saat", "bekleme"], genislik: 14 },
      NOT,
    ],
    ornek: [
      ["Gelen malın rafa girişi", "Araç kapıya yanaşır", "Mal rafa yerleşir", "Araç boşaltma", "", "D-LD-TT", "0", "ÖRNEK"],
      ["Gelen malın rafa girişi", "", "", "Koli sayımı ve etiketleme", "", "D-LD-TT", "2", "ÖRNEK"],
    ],
  },
];

const sayfalar = (tur: OrgExcelTur): Sayfa[] => (tur === "org" ? ORG_SAYFALARI : ISA_SAYFALARI);

/* ------------------------------------------------------------------ şablon */

export async function orgExcelSablon(tur: OrgExcelTur): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const dolgu = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  for (const s of sayfalar(tur)) {
    const ws = wb.addWorksheet(s.ad, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = s.sutunlar.map((c) => ({ header: c.baslik, width: c.genislik ?? 20, style: c.metin ? { numFmt: "@" } : {} }));
    const baslik = ws.getRow(1);
    baslik.font = { bold: true };
    s.sutunlar.forEach((c, i) => { baslik.getCell(i + 1).fill = dolgu(c.zorunlu ? "FFFDE68A" : "FFE5E7EB"); });
    for (const o of s.ornek) {
      const r = ws.addRow(o);
      r.font = { italic: true, color: { argb: "FF6B7280" } };
    }
    s.sutunlar.forEach((c, i) => {
      if (!c.liste) return;
      for (let r = 2; r <= 300; r++) ws.getCell(r, i + 1).dataValidation = { type: "list", allowBlank: true, formulae: [`"${c.liste.join(",")}"`] };
    });
  }
  const a = wb.addWorksheet("Açıklama");
  a.columns = [{ header: "Konu", width: 26 }, { header: "Açıklama", width: 110 }];
  a.getRow(1).font = { bold: true };
  const genel: [string, string][] = [
    ["Genel", "Sarı başlıklı (*) sütunlar zorunludur. Gri italik satırlar ÖRNEKTİR (Not sütununda ÖRNEK yazar) ve içe aktarmada atlanır; silebilirsiniz."],
    ["Kodlar", "Kodlar dosyadan değil kısaltmalardan üretilir ve bir kez verilince değişmez. Dosyayı ikinci kez yüklerseniz aynı kayıtlar çoğalmaz: aynıysa 'AYNI', farklıysa 'GÜNCELLE' görünür."],
    ["Boş hücre", "İsteğe bağlı bir hücre boşsa mevcut değer korunur (silinmez)."],
    ["Önizleme", "Önce önizleme yapılır; hiçbir şey yazılmaz. Tek bir hata varsa uygulama hiçbir kayıt yazmaz; hatalar düzeltilip dosya yeniden yüklenir."],
    ["Kişisel veri", "Bu dosyada kişi adı, TC, ücret gibi veri bulunmaz; personel kartlarına dokunulmaz."],
  ];
  for (const g of genel) a.addRow(g);
  a.addRow([]);
  for (const s of sayfalar(tur)) a.addRow([`Sayfa: ${s.ad}`, s.aciklama]);
  a.eachRow((r) => { r.getCell(2).alignment = { wrapText: true, vertical: "top" }; r.getCell(1).alignment = { vertical: "top" }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function orgSablonYaniti(buf: Buffer, tur: OrgExcelTur) {
  return { dosyaAdi: tur === "org" ? "Organizasyon aktarım şablonu.xlsx" : "İş analizi aktarım şablonu.xlsx", mime: MIME, veri: buf.toString("base64") };
}

/* ------------------------------------------------------------------ dosya okuma */

interface SatirVeri { no: number; ham: Record<string, ExcelJS.CellValue>; }
type Okunan = Map<string, SatirVeri[]>;

function hucreMetni(v: ExcelJS.CellValue | undefined): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("").trim();
    if ("result" in v) return hucreMetni(v.result as ExcelJS.CellValue);
    if ("text" in v) return hucreMetni(v.text as ExcelJS.CellValue);
    return "";
  }
  return String(v).trim();
}

/** Sayfayı sütun anahtarlarına çevirir. Zorunlu sütun başlığı yoksa HttpHatasi. */
function sayfaOku(ws: ExcelJS.Worksheet, tanim: Sayfa): SatirVeri[] {
  const baslik = ws.getRow(1);
  const harita = new Map<string, number>();
  const bulunan = new Map<number, string>();
  baslik.eachCell((c, no) => bulunan.set(no, sade(hucreMetni(c.value).replace(/\*/g, ""))));
  for (const s of tanim.sutunlar) {
    const adaylar = [sade(s.baslik.replace(/\*/g, "")), ...(s.esler ?? [])];
    for (const [no, b] of bulunan) if (adaylar.includes(b) && !harita.has(s.anahtar) && ![...harita.values()].includes(no)) { harita.set(s.anahtar, no); break; }
    if (s.zorunlu && !harita.has(s.anahtar)) throw new HttpHatasi(422, "gecersiz-girdi", `"${tanim.ad}" sayfasında zorunlu sütun yok: ${s.baslik.replace(/\s*\*/, "")}`);
  }
  const sonuc: SatirVeri[] = [];
  if (ws.rowCount - 1 > EN_COK_SATIR) throw new HttpHatasi(422, "gecersiz-girdi", `"${tanim.ad}" sayfasında en çok ${EN_COK_SATIR} satır olabilir`);
  ws.eachRow({ includeEmpty: false }, (r, no) => {
    if (no === 1) return;
    const ham: Record<string, ExcelJS.CellValue> = {};
    let dolu = false;
    for (const [anahtar, kolon] of harita) {
      const v = r.getCell(kolon).value;
      ham[anahtar] = v;
      if (anahtar !== "not" && hucreMetni(v)) dolu = true;
    }
    if (!dolu) return;
    if (sade(hucreMetni(ham.not)) === "ornek") return;
    sonuc.push({ no, ham });
  });
  return sonuc;
}

async function dosyaOku(yol: string, tur: OrgExcelTur): Promise<{ okunan: Okunan; uyarilar: string[] }> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.readFile(yol); } catch { throw new HttpHatasi(422, "gecersiz-girdi", "Dosya okunamadı; geçerli bir .xlsx olmalı."); }
  const okunan: Okunan = new Map(); const uyarilar: string[] = [];
  for (const t of sayfalar(tur)) {
    const ws = wb.worksheets.find((w) => sade(w.name) === sade(t.ad));
    if (!ws) { uyarilar.push(`"${t.ad}" sayfası dosyada yok; atlandı.`); continue; }
    okunan.set(t.ad, sayfaOku(ws, t));
  }
  if (!okunan.size) throw new HttpHatasi(422, "gecersiz-girdi", `Dosyada tanınan sayfa yok (beklenen: ${sayfalar(tur).map((s) => s.ad).join(", ")}). Önce boş şablonu indirin.`);
  return { okunan, uyarilar };
}

/* ------------------------------------------------------------------ yardımcılar */

const m = (v: ExcelJS.CellValue | undefined): string => hucreMetni(v);
const bos = (s: string | null | undefined): boolean => !s || !s.trim();
const norm = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
function sayiCoz(v: ExcelJS.CellValue | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = m(v).replace(/\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function secenek<T extends string>(v: ExcelJS.CellValue | undefined, harita: Record<string, T>, ad: string): T | null {
  const t = sade(m(v));
  if (!t) return null;
  const r = harita[t];
  if (!r) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} değeri geçersiz: "${m(v)}" (geçerli: ${[...new Set(Object.values(harita))].join(", ")})`);
  return r;
}
type OrgSeviye = "UST_YONETIM" | "MUDUR" | "YONETICI" | "SEF_SORUMLU" | "KIDEMLI_UZMAN" | "UZMAN" | "UZMAN_YRD" | "OPERASYON" | "DESTEK" | "OZEL";
const SEVIYE: Record<string, OrgSeviye> = {
  ust_yonetim: "UST_YONETIM", "ust yonetim": "UST_YONETIM",
  mudur: "MUDUR", "bolge muduru": "MUDUR",
  yonetici: "YONETICI", "magaza muduru": "YONETICI", yonetim: "YONETICI",
  sef_sorumlu: "SEF_SORUMLU", "sef sorumlu": "SEF_SORUMLU", sef: "SEF_SORUMLU", sorumlu: "SEF_SORUMLU", "mudur yrd": "SEF_SORUMLU", "mudur yardimcisi": "SEF_SORUMLU",
  kidemli_uzman: "KIDEMLI_UZMAN", "kidemli uzman": "KIDEMLI_UZMAN", profesyonel: "KIDEMLI_UZMAN",
  uzman: "UZMAN",
  uzman_yrd: "UZMAN_YRD", "uzman yrd": "UZMAN_YRD", "uzman yardimcisi": "UZMAN_YRD",
  operasyon: "OPERASYON", saha: "OPERASYON",
  destek: "DESTEK",
  ozel: "OZEL", "ozel grup": "OZEL",
};
const MADDE_TURU: Record<string, "GOREV" | "SORUMLULUK" | "YETKI"> = { gorev: "GOREV", sorumluluk: "SORUMLULUK", yetki: "YETKI" };
const SINIF: Record<string, "KD" | "IG" | "KDS"> = { kd: "KD", "katma degerli": "KD", ig: "IG", "is geregi": "IG", kds: "KDS", "katma degersiz": "KDS" };
const OTOMASYON: Record<string, "DUSUK" | "ORTA" | "YUKSEK"> = { dusuk: "DUSUK", orta: "ORTA", yuksek: "YUKSEK" };
const EVET_HAYIR: Record<string, "E" | "H"> = { e: "E", evet: "E", "1": "E", h: "H", hayir: "H", "0": "H" };
function sgkBicim(v: ExcelJS.CellValue | undefined): string | null {
  let t = m(v);
  if (!t) return null;
  if (typeof v === "number") t = v.toFixed(2);
  else if (/^\d{4}\.\d$/.test(t)) t += "0";
  return t;
}

class Kayit {
  satirlar: OrgExcelSatir[] = [];
  ozet = { yeni: 0, guncellenen: 0, ayni: 0, hata: 0 };
  ekle(sayfa: string, satir: number, durum: OrgExcelDurum, kod: string, ad: string, mesaj = "") {
    this.satirlar.push({ sayfa, satir, durum, kod, ad, mesaj });
    if (durum === "YENI") this.ozet.yeni++; else if (durum === "GUNCELLE") this.ozet.guncellenen++; else if (durum === "AYNI") this.ozet.ayni++; else this.ozet.hata++;
  }
}

/** Her satırı kendi SAVEPOINT'inde çalıştırır: hata yalnız o satırı geri alır. */
async function satirdaCalistir(q: Istemci, sayfa: string, no: number, kayit: Kayit, ad: string, is: () => Promise<{ durum: Exclude<OrgExcelDurum, "HATA">; kod: string }>): Promise<void> {
  await q.query("SAVEPOINT satir");
  try {
    const s = await is();
    await q.query("RELEASE SAVEPOINT satir");
    kayit.ekle(sayfa, no, s.durum, s.kod, ad);
  } catch (e) {
    await q.query("ROLLBACK TO SAVEPOINT satir");
    if (!(e instanceof HttpHatasi)) throw e;
    kayit.ekle(sayfa, no, "HATA", "", ad, e.message);
  }
}

type Satir = Record<string, any>;
const kapsamKosul = (firmaId: number | null, alias = ""): { sql: string; prm: unknown[] } =>
  firmaId === null ? { sql: `${alias}firma_id IS NULL`, prm: [] } : { sql: `${alias}firma_id = $1`, prm: [firmaId] };

async function birimBul(q: Istemci, firmaId: number | null, ref: string, departmanMi = false): Promise<Satir> {
  const t = ref.trim().toUpperCase();
  if (!t) throw new HttpHatasi(422, "gecersiz-girdi", "Birim kodu boş");
  const k = kapsamKosul(firmaId);
  const adaylar = departmanMi ? [t.startsWith("D-") ? t : `D-${kodTemizle(t)}`] : [t, `D-${kodTemizle(t)}`];
  for (const kod of adaylar) {
    const r = (await q.query(`SELECT * FROM org_birim WHERE ${k.sql} AND upper(kod) = $${k.prm.length + 1}`, [...k.prm, kod])).rows[0];
    if (r) return r as Satir;
  }
  const kisa = (await q.query(`SELECT * FROM org_birim WHERE ${k.sql} AND kisaltma = $${k.prm.length + 1}`, [...k.prm, kodTemizle(t)])).rows.filter((r) => !departmanMi || r.tip === "DEPARTMAN");
  if (kisa.length === 1) return kisa[0] as Satir;      // yalnız kısaltma yazıldı ve tek bir birimde geçiyor
  if (kisa.length > 1) throw new HttpHatasi(422, "gecersiz-girdi", `"${ref}" kısaltması birden çok birimde var; tam kodu yazın (ör. D-LD-${kodTemizle(t)})`);
  throw new HttpHatasi(422, "gecersiz-girdi", `${departmanMi ? "Departman" : "Birim"} bulunamadı: ${ref}`);
}
async function gorevBul(q: Istemci, firmaId: number | null, ref: string, ad: string): Promise<Satir> {
  const k = kapsamKosul(firmaId);
  const r = (await q.query(`SELECT * FROM org_gorev WHERE ${k.sql} AND upper(kod) = $${k.prm.length + 1}`, [...k.prm, ref.trim().toUpperCase()])).rows[0];
  if (!r) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} bulunamadı: ${ref}`);
  return r as Satir;
}

/* ------------------------------------------------------------------ organizasyon */

async function orgIsle(q: Istemci, k: Kimlik, firmaId: number | null, okunan: Okunan, kayit: Kayit, ip: string | null): Promise<void> {
  const kk = kapsamKosul(firmaId);
  // 1) Birimler: önce departmanlar, sonra birimler (dosya sırası korunur).
  const birimler = [...(okunan.get("Birimler") ?? [])].sort((a, b) => Number(!bos(m(a.ham.ust))) - Number(!bos(m(b.ham.ust))));
  for (const s of birimler) {
    const ad = m(s.ham.ad);
    await satirdaCalistir(q, "Birimler", s.no, kayit, ad, async () => {
      const kisaltma = kodTemizle(m(s.ham.kisaltma));
      if (!kisaltmaGecerli(kisaltma)) throw new HttpHatasi(422, "gecersiz-girdi", "Kısaltma 2-4 harf/rakam olmalı (ör. LD, TT)");
      if (bos(ad)) throw new HttpHatasi(422, "gecersiz-girdi", "Ad boş olamaz");
      const ust = bos(m(s.ham.ust)) ? null : await birimBul(q, firmaId, m(s.ham.ust), true);
      const kod = ust ? birimKodu(String(ust.kod), kisaltma) : departmanKodu(kisaltma);
      const var_ = (await q.query(`SELECT * FROM org_birim WHERE ${kk.sql} AND upper(kod) = upper($${kk.prm.length + 1})`, [...kk.prm, kod])).rows[0] as Satir | undefined;
      const maliyet = bos(m(s.ham.maliyet)) ? (var_?.maliyet_merkezi_kodu ?? null) : m(s.ham.maliyet);
      const aciklama = bos(m(s.ham.aciklama)) ? (var_?.aciklama ?? null) : m(s.ham.aciklama);
      if (var_ && norm(var_.ad) === ad.trim() && norm(var_.maliyet_merkezi_kodu) === norm(maliyet) && norm(var_.aciklama) === norm(aciklama)) return { durum: "AYNI", kod };
      await organizasyonKanallari.birimKaydet(q, k, [{ firmaId, ustId: ust ? Number(ust.id) : null, kisaltma, ad, maliyetMerkeziKodu: maliyet, aciklama, amirGorevId: var_?.amir_gorev_id ?? null }, var_ ? Number(var_.id) : null], ip);
      return { durum: var_ ? "GUNCELLE" : "YENI", kod };
    });
  }

  // 2) Görevler: iki geçiş (bağlı görev aynı dosyada sonradan tanımlanmış olabilir).
  const bekleyen: { s: SatirVeri; ad: string; gorevId: number; kod: string; bagli: string }[] = [];
  for (const s of okunan.get("Görevler") ?? []) {
    const ad = m(s.ham.ad);
    await satirdaCalistir(q, "Görevler", s.no, kayit, ad, async () => {
      const kisaltma = kodTemizle(m(s.ham.kisaltma));
      if (!kisaltmaGecerli(kisaltma)) throw new HttpHatasi(422, "gecersiz-girdi", "Kısaltma 2-4 harf/rakam olmalı (ör. MK)");
      if (bos(ad)) throw new HttpHatasi(422, "gecersiz-girdi", "Ad boş olamaz");
      const birim = await birimBul(q, firmaId, m(s.ham.birim));
      const dept = birim.tip === "DEPARTMAN" ? birim : ((await q.query("SELECT * FROM org_birim WHERE id = $1", [birim.ust_id])).rows[0] as Satir);
      const kod = gorevKodu(String(dept.kod), kisaltma);
      const var_ = (await q.query(`SELECT * FROM org_gorev WHERE ${kk.sql} AND upper(kod) = upper($${kk.prm.length + 1})`, [...kk.prm, kod])).rows[0] as Satir | undefined;
      const seviye = secenek(s.ham.seviye, SEVIYE, "Seviye") ?? var_?.seviye ?? null;
      const sgk = sgkBicim(s.ham.sgk) ?? var_?.sgk_meslek_kodu ?? null;
      const yeterliE = secenek(s.ham.sgkYeterli, EVET_HAYIR, "SGK yeterli");
      const sgkYeterli = yeterliE === null ? (var_ && var_.sgk_yeterli !== null ? Number(var_.sgk_yeterli) === 1 : null) : yeterliE === "E";
      const aile = bos(m(s.ham.aile)) ? (var_?.gorev_ailesi ?? null) : m(s.ham.aile);
      const sgkNotu = bos(m(s.ham.sgkNotu)) ? (var_?.sgk_notu ?? null) : m(s.ham.sgkNotu);
      const bagliKod = m(s.ham.bagli);
      const mevcutBagli = var_?.bagli_gorev_id ? Number(var_.bagli_gorev_id) : null;
      const ayni = !!var_ && Number(var_.birim_id) === Number(birim.id) && norm(var_.ad) === ad.trim() && norm(var_.gorev_ailesi) === norm(aile) && norm(var_.seviye) === norm(seviye)
        && norm(var_.sgk_meslek_kodu) === norm(sgk) && norm(var_.sgk_notu) === norm(sgkNotu)
        && (var_.sgk_yeterli === null ? sgkYeterli === null : sgkYeterli !== null && (Number(var_.sgk_yeterli) === 1) === sgkYeterli);
      let gorevId: number;
      if (var_) {
        gorevId = Number(var_.id);
        if (!ayni) await organizasyonKanallari.gorevKaydet(q, k, [{ birimId: Number(birim.id), kisaltma, ad, bagliGorevId: mevcutBagli, gorevAilesi: aile, seviye, sgkMeslekKodu: sgk, sgkYeterli, sgkNotu }, gorevId], ip);
      } else {
        gorevId = await organizasyonKanallari.gorevKaydet(q, k, [{ birimId: Number(birim.id), kisaltma, ad, gorevAilesi: aile, seviye, sgkMeslekKodu: sgk, sgkYeterli, sgkNotu }], ip);
      }
      if (!bos(bagliKod)) bekleyen.push({ s, ad, gorevId, kod, bagli: bagliKod });
      return { durum: !var_ ? "YENI" : ayni ? "AYNI" : "GUNCELLE", kod };
    });
  }
  for (const b of bekleyen) {
    await q.query("SAVEPOINT satir");
    try {
      const hedef = await gorevBul(q, firmaId, b.bagli, "Bağlı olduğu görev");
      const g = (await q.query("SELECT * FROM org_gorev WHERE id = $1", [b.gorevId])).rows[0] as Satir;
      if (Number(g.bagli_gorev_id ?? 0) !== Number(hedef.id)) {
        await organizasyonKanallari.gorevKaydet(q, k, [{
          birimId: Number(g.birim_id), kisaltma: g.kisaltma, ad: g.ad, bagliGorevId: Number(hedef.id), gorevAilesi: g.gorev_ailesi, seviye: g.seviye,
          sgkMeslekKodu: g.sgk_meslek_kodu, sgkYeterli: g.sgk_yeterli === null ? null : Number(g.sgk_yeterli) === 1, sgkNotu: g.sgk_notu,
        }, b.gorevId], ip);
        const satir = kayit.satirlar.find((x) => x.sayfa === "Görevler" && x.satir === b.s.no);
        if (satir && satir.durum === "AYNI") { satir.durum = "GUNCELLE"; kayit.ozet.ayni--; kayit.ozet.guncellenen++; }
      }
      await q.query("RELEASE SAVEPOINT satir");
    } catch (e) {
      await q.query("ROLLBACK TO SAVEPOINT satir");
      if (!(e instanceof HttpHatasi)) throw e;
      const satir = kayit.satirlar.find((x) => x.sayfa === "Görevler" && x.satir === b.s.no);
      if (satir) { if (satir.durum === "YENI") kayit.ozet.yeni--; else if (satir.durum === "GUNCELLE") kayit.ozet.guncellenen--; else if (satir.durum === "AYNI") kayit.ozet.ayni--; satir.durum = "HATA"; satir.mesaj = e.message; kayit.ozet.hata++; }
    }
  }

  // 3) Görev tanımı: görev koduna göre gruplanır, TASLAK sürüm yazılır.
  const gruplar = new Map<string, SatirVeri[]>();
  for (const s of okunan.get("Görev Tanımı") ?? []) {
    const kod = m(s.ham.gorev).toUpperCase();
    gruplar.set(kod, [...(gruplar.get(kod) ?? []), s]);
  }
  for (const [kod, satirlar] of gruplar) {
    const ilk = satirlar[0]!;
    await satirdaCalistir(q, "Görev Tanımı", ilk.no, kayit, `${kod} (${satirlar.length} madde)`, async () => {
      const gorev = await gorevBul(q, firmaId, kod, "Görev");
      const ilkDolu = (a: string): string | null => { for (const x of satirlar) if (!bos(m(x.ham[a]))) return m(x.ham[a]); return null; };
      const maddeler = satirlar.map((x) => {
        const tur = secenek(x.ham.tur, MADDE_TURU, "Madde türü");
        if (!tur) throw new HttpHatasi(422, "gecersiz-girdi", `Madde türü boş (satır ${x.no})`);
        const metin = m(x.ham.madde);
        if (metin.length < 3) throw new HttpHatasi(422, "gecersiz-girdi", `Madde metni en az 3 karakter olmalı (satır ${x.no})`);
        return { tur, metin };
      });
      const alanlar = { amac: ilkDolu("amac"), nitelikler: ilkDolu("nitelik"), calismaKosullari: ilkDolu("kosul"), hazirlayan: ilkDolu("hazirlayan") };
      const son = (await q.query("SELECT * FROM org_gorev_tanimi WHERE gorev_id = $1 ORDER BY surum DESC LIMIT 1", [gorev.id])).rows[0] as Satir | undefined;
      if (son) {
        const eski = (await q.query("SELECT tur, metin FROM org_gorev_madde WHERE tanim_id = $1 ORDER BY sira, id", [son.id])).rows;
        const ayni = eski.length === maddeler.length && eski.every((x, i) => x.tur === maddeler[i]!.tur && norm(x.metin) === maddeler[i]!.metin.trim())
          && norm(son.amac) === norm(alanlar.amac ?? son.amac) && norm(son.nitelikler) === norm(alanlar.nitelikler ?? son.nitelikler)
          && norm(son.calisma_kosullari) === norm(alanlar.calismaKosullari ?? son.calisma_kosullari) && norm(son.hazirlayan) === norm(alanlar.hazirlayan ?? son.hazirlayan);
        if (ayni) return { durum: "AYNI", kod: `GT-${gorev.kod}/v${son.surum}` };
      }
      const taslakId = son && son.durum === "TASLAK" ? Number(son.id) : null;
      const girdi = {
        gorevId: Number(gorev.id), amac: alanlar.amac ?? son?.amac ?? null, nitelikler: alanlar.nitelikler ?? son?.nitelikler ?? null,
        calismaKosullari: alanlar.calismaKosullari ?? son?.calisma_kosullari ?? null, hazirlayan: alanlar.hazirlayan ?? son?.hazirlayan ?? null,
        maddeler: maddeler.map((x) => ({ tur: x.tur, metin: x.metin, surecKodu: null })),
      };
      const id = await organizasyonKanallari.tanimKaydet(q, k, [girdi, taslakId], ip);
      const sv = Number((await q.query("SELECT surum FROM org_gorev_tanimi WHERE id = $1", [id])).rows[0]!.surum);
      return { durum: taslakId ? "GUNCELLE" : "YENI", kod: `GT-${gorev.kod}/v${sv}` };
    });
  }
}

/* ------------------------------------------------------------------ iş analizi */

async function surecBul(q: Istemci, firmaId: number | null, ref: string): Promise<Satir> {
  const t = ref.trim();
  const kk = kapsamKosul(firmaId);
  const kodla = (await q.query(`SELECT * FROM isa_surec WHERE ${kk.sql} AND upper(kod) = upper($${kk.prm.length + 1})`, [...kk.prm, t])).rows[0];
  if (kodla) return kodla as Satir;
  const adla = (await q.query(`SELECT * FROM isa_surec WHERE ${kk.sql}`, kk.prm)).rows.filter((r) => metinNormal(String(r.ad)) === metinNormal(t));
  if (adla.length === 1) return adla[0] as Satir;
  throw new HttpHatasi(422, "gecersiz-girdi", adla.length > 1 ? `"${ref}" adıyla birden çok süreç var; süreç kodunu yazın` : `Süreç bulunamadı: ${ref}`);
}

async function isaIsle(q: Istemci, k: Kimlik, firmaId: number | null, okunan: Okunan, kayit: Kayit, ip: string | null): Promise<void> {
  const kk = kapsamKosul(firmaId);
  for (const s of okunan.get("Süreçler") ?? []) {
    const ad = m(s.ham.ad);
    await satirdaCalistir(q, "Süreçler", s.no, kayit, ad, async () => {
      if (ad.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Süreç adı en az 2 karakter olmalı");
      const birim = await birimBul(q, firmaId, m(s.ham.birim));
      const sahipKod = m(s.ham.sahip);
      const sahip = bos(sahipKod) ? null : await gorevBul(q, firmaId, sahipKod, "Süreç sahibi görev");
      const var_ = (await q.query(`SELECT * FROM isa_surec WHERE ${kk.sql} AND birim_id = $${kk.prm.length + 1}`, [...kk.prm, birim.id])).rows.find((r) => metinNormal(String(r.ad)) === metinNormal(ad)) as Satir | undefined;
      const grup = bos(m(s.ham.grup)) ? (var_?.grup ?? null) : m(s.ham.grup);
      const sahipId = sahip ? Number(sahip.id) : (var_?.sahip_gorev_id ? Number(var_.sahip_gorev_id) : null);
      if (var_ && norm(var_.ad) === ad && norm(var_.grup) === norm(grup) && Number(var_.sahip_gorev_id ?? 0) === (sahipId ?? 0)) return { durum: "AYNI", kod: String(var_.kod) };
      const id = await isaKanallari.surecKaydet(q, k, [{ birimId: Number(birim.id), ad, grup, sahipGorevId: sahipId }, var_ ? Number(var_.id) : null], ip);
      return { durum: var_ ? "GUNCELLE" : "YENI", kod: String((await q.query("SELECT kod FROM isa_surec WHERE id = $1", [id])).rows[0]!.kod) };
    });
  }

  for (const s of okunan.get("Threadler") ?? []) {
    const ad = m(s.ham.ad);
    await satirdaCalistir(q, "Threadler", s.no, kayit, ad, async () => {
      if (ad.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Thread adı en az 2 karakter olmalı");
      const surec = await surecBul(q, firmaId, m(s.ham.surec));
      const gorev = await gorevBul(q, firmaId, m(s.ham.gorev), "Görev");
      const var_ = (await q.query("SELECT * FROM isa_thread WHERE surec_id = $1", [surec.id])).rows.find((r) => metinNormal(String(r.ad)) === metinNormal(ad)) as Satir | undefined;
      const alici = bos(m(s.ham.alici)) ? null : await gorevBul(q, firmaId, m(s.ham.alici), "Alıcı görev");
      let maddeId: number | null = var_?.madde_id ? Number(var_.madde_id) : null;
      if (!bos(m(s.ham.madde))) {
        const md = (await q.query(
          `SELECT m.id FROM org_gorev_madde m JOIN org_gorev_tanimi t ON t.id = m.tanim_id WHERE t.gorev_id = $1 AND upper(m.kod) = upper($2)
            ORDER BY (t.durum = 'YURURLUKTE') DESC, t.surum DESC LIMIT 1`, [gorev.id, m(s.ham.madde)])).rows[0];
        if (!md) throw new HttpHatasi(422, "gecersiz-girdi", `Görev maddesi bu görevde bulunamadı: ${m(s.ham.madde)}`);
        maddeId = Number(md.id);
      }
      const std = sayiCoz(s.ham.std), hacim = sayiCoz(s.ham.hacim);
      if (std === null || hacim === null) throw new HttpHatasi(422, "gecersiz-girdi", "Standart süre ve aylık hacim sayı olmalı");
      const sinif = secenek(s.ham.sinif, SINIF, "Sınıf"), otomasyon = secenek(s.ham.otomasyon, OTOMASYON, "Otomasyon");
      if (!sinif || !otomasyon) throw new HttpHatasi(422, "gecersiz-girdi", "Sınıf ve otomasyon zorunlu");
      const cikti = m(s.ham.cikti);
      if (bos(cikti)) throw new HttpHatasi(422, "gecersiz-girdi", "Çıktı birimi zorunlu");
      const aliciId = alici ? Number(alici.id) : (var_?.alici_gorev_id ? Number(var_.alici_gorev_id) : null);
      if (var_ && Number(var_.gorev_id) === Number(gorev.id) && Number(var_.alici_gorev_id ?? 0) === (aliciId ?? 0) && Number(var_.madde_id ?? 0) === (maddeId ?? 0)
        && norm(var_.ad) === ad && norm(var_.cikti_birimi) === cikti && Number(var_.std_dk) === std && Number(var_.aylik_hacim) === hacim && var_.sinif === sinif && var_.otomasyon === otomasyon) {
        return { durum: "AYNI", kod: String(var_.kod) };
      }
      const id = await isaKanallari.threadKaydet(q, k, [{ surecId: Number(surec.id), gorevId: Number(gorev.id), aliciGorevId: aliciId, maddeId, ad, ciktiBirimi: cikti, stdDk: std, aylikHacim: hacim, sinif, otomasyon }, var_ ? Number(var_.id) : null], ip);
      return { durum: var_ ? "GUNCELLE" : "YENI", kod: String((await q.query("SELECT kod FROM isa_thread WHERE id = $1", [id])).rows[0]!.kod) };
    });
  }

  const gruplar = new Map<string, SatirVeri[]>();
  for (const s of okunan.get("Pipeline") ?? []) {
    const ad = metinNormal(m(s.ham.pipeline));
    gruplar.set(ad, [...(gruplar.get(ad) ?? []), s]);
  }
  for (const satirlar of gruplar.values()) {
    const ilk = satirlar[0]!;
    const ad = m(ilk.ham.pipeline);
    await satirdaCalistir(q, "Pipeline", ilk.no, kayit, `${ad} (${satirlar.length} adım)`, async () => {
      if (ad.length < 2) throw new HttpHatasi(422, "gecersiz-girdi", "Pipeline adı en az 2 karakter olmalı");
      const ilkDolu = (a: string): string | null => { for (const x of satirlar) if (!bos(m(x.ham[a]))) return m(x.ham[a]); return null; };
      const adimlar: { etiket: string; threadId: number | null; birimId: number | null; beklemeSaat: number }[] = [];
      for (const x of satirlar) {
        const etiket = m(x.ham.etiket);
        if (bos(etiket)) throw new HttpHatasi(422, "gecersiz-girdi", `Adım etiketi boş (satır ${x.no})`);
        let threadId: number | null = null;
        if (!bos(m(x.ham.thread))) {
          const t = (await q.query(`SELECT id FROM isa_thread WHERE ${kk.sql} AND upper(kod) = upper($${kk.prm.length + 1})`, [...kk.prm, m(x.ham.thread)])).rows[0];
          if (!t) throw new HttpHatasi(422, "gecersiz-girdi", `Thread bulunamadı: ${m(x.ham.thread)} (satır ${x.no})`);
          threadId = Number(t.id);
        }
        const birimId = bos(m(x.ham.birim)) ? null : Number((await birimBul(q, firmaId, m(x.ham.birim))).id);
        const bekleme = bos(m(x.ham.bekleme)) ? 0 : sayiCoz(x.ham.bekleme);
        if (bekleme === null) throw new HttpHatasi(422, "gecersiz-girdi", `Bekleme sayı olmalı (satır ${x.no})`);
        adimlar.push({ etiket, threadId, birimId, beklemeSaat: bekleme });
      }
      const var_ = (await q.query(`SELECT * FROM isa_pipeline WHERE ${kk.sql}`, kk.prm)).rows.find((r) => metinNormal(String(r.ad)) === metinNormal(ad)) as Satir | undefined;
      const tetik = ilkDolu("tetik") ?? var_?.baslangic_tetigi ?? null, bitis = ilkDolu("bitis") ?? var_?.bitis_ciktisi ?? null;
      if (var_) {
        const eski = (await q.query("SELECT etiket, thread_id, birim_id, bekleme_saat FROM isa_pipeline_adim WHERE pipeline_id = $1 ORDER BY sira", [var_.id])).rows;
        const ayniAdim = eski.length === adimlar.length && eski.every((e, i) => e.etiket === adimlar[i]!.etiket && Number(e.thread_id ?? 0) === (adimlar[i]!.threadId ?? 0)
          && Number(e.birim_id ?? 0) === (adimlar[i]!.birimId ?? 0) && Number(e.bekleme_saat) === adimlar[i]!.beklemeSaat);
        if (ayniAdim && norm(var_.ad) === ad && norm(var_.baslangic_tetigi) === norm(tetik) && norm(var_.bitis_ciktisi) === norm(bitis)) return { durum: "AYNI", kod: String(var_.kod) };
      }
      const id = await isaKanallari.pipelineKaydet(q, k, [{ firmaId, ad, baslangicTetigi: tetik, bitisCiktisi: bitis }, var_ ? Number(var_.id) : null], ip);
      await isaKanallari.adimKaydet(q, k, [id, adimlar], ip);
      return { durum: var_ ? "GUNCELLE" : "YENI", kod: String((await q.query("SELECT kod FROM isa_pipeline WHERE id = $1", [id])).rows[0]!.kod) };
    });
  }
}

/* ------------------------------------------------------------------ kanal girişleri */

const yetkiAd = (tur: OrgExcelTur): string => (tur === "org" ? "org" : "isa");
function yetki(k: Kimlik, tur: OrgExcelTur, islem: "oku" | "yaz"): void {
  const iz = `${yetkiAd(tur)}.${islem}`;
  if (!izinVar(k, iz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${iz})`);
}
function yuklemeKimligi(v: unknown): number {
  const t = typeof v === "number" ? String(v) : typeof v === "string" ? v.replace(/^yukleme:/, "") : "";
  if (!/^\d+$/.test(t)) throw new HttpHatasi(422, "gecersiz-girdi", "Önce Excel dosyasını seçin");
  return Number(t);
}

export async function orgSablonKanali(k: Kimlik, tur: OrgExcelTur) {
  yetki(k, tur, "oku");
  return orgSablonYaniti(await orgExcelSablon(tur), tur);
}

export async function orgExcelCalistir(c: Ctx, tur: OrgExcelTur, a: unknown[], uygula: boolean): Promise<OrgExcelSonuc> {
  const k = c.kimlik!; yetki(k, tur, "yaz");
  const yuklemeId = yuklemeKimligi(a[0]);
  const firmaId = a[1] === undefined || a[1] === null ? null : Number(a[1]);
  if (firmaId !== null) {
    if (!Number.isInteger(firmaId) || firmaId <= 0) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz firma kimliği");
    if (!(k.tumFirmalar || firmaErisimi(k, firmaId))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  }
  const g = await geciciDosya(c.db, k, yuklemeId, tur);
  try {
    const { okunan, uyarilar } = await dosyaOku(g.yol, tur);
    const kayit = new Kayit();
    const db: Havuz = c.db;
    const q = await db.connect();
    let uygulandi = false;
    try {
      await q.query("BEGIN");
      if (tur === "org") await orgIsle(q, k, firmaId, okunan, kayit, c.ip); else await isaIsle(q, k, firmaId, okunan, kayit, c.ip);
      if (uygula && kayit.ozet.hata === 0 && kayit.ozet.yeni + kayit.ozet.guncellenen > 0) {
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yukleme", kayitId: yuklemeId, olay: tur === "org" ? "ORG_EXCEL_UYGULA" : "ISA_EXCEL_UYGULA", yeni: kayit.ozet, ip: c.ip });
        await q.query("COMMIT"); uygulandi = true;
      } else {
        await q.query("ROLLBACK");
      }
    } catch (e) {
      await q.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally { q.release(); }
    if (uygula && !uygulandi && kayit.ozet.hata > 0) uyarilar.push("Hata olduğu için hiçbir kayıt yazılmadı. Hataları düzeltip dosyayı yeniden yükleyin.");
    return { dosya: g.dosyaAdi, uygulandi, ozet: kayit.ozet, satirlar: kayit.satirlar, uyarilar };
  } finally { await g.bitir(); }
}

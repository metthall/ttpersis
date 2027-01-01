/** Widget editörünün istemci/sunucu ortak sözleşmesi. Yalnız sunucunun izinli özet kaynakları. */
import { z } from "zod";

export const SABLONLAR = {
  serbest: "Parçalarla serbest tasarım",
  kpi: "Tek değer / KPI", ozet: "Çoklu özet", cubuk: "Karşılaştırma grafiği",
  cizgi: "Zaman serisi", dagilim: "Dağılım / pay", hedef: "Hedef / ilerleme",
  isi: "Isı haritası", tablo: "Tablo / liste", matris: "Durum kartları",
  takvim: "Takvim / yaklaşanlar", surec: "Süreç / aşamalar", not: "Not / açıklama",
} as const;
export type Sablon = keyof typeof SABLONLAR;
export const KAYNAKLAR = {
  kartOzet: { ad: "Kart göstergeleri (firma / giriş–çıkış)", etiket: "ad", alanlar: { kilitli: "Kilitli firma", toplamFirma: "Aktif firma", acik: "Açık firma", kilitYuzde: "Kilit yüzdesi", giris: "İşe giriş", cikis: "İşten çıkış", net: "Net giriş–çıkış", devirYuzde: "Devir yüzdesi", kisi: "Personel" }, izinler: ["firma.oku"], anahtar: null },
  firmalar: { ad: "Firma özeti", etiket: "unvan", alanlar: { kisi: "Personel", kayitli: "Puantaj kaydı", giris: "İşe giriş", cikis: "İşten çıkış", izin: "İzin", avans: "Avans" }, izinler: ["firma.oku"], anahtar: null },
  trend: { ad: "Aylık bordro eğilimi", etiket: "donem", alanlar: { kisi: "Personel", brutToplamKurus: "Brüt", netOdenecekKurus: "Net ödenecek", maliyetKurus: "Maliyet" }, izinler: ["firma.oku"], anahtar: "trendUzun" },
  subeler: { ad: "Şube durumları", etiket: "ad", alanlar: { kisi: "Personel", kayitli: "Puantaj kaydı" }, izinler: ["firma.oku"], anahtar: "subelerTumu" },
  norm: { ad: "Norm kadro", etiket: "ad", alanlar: { norm: "Norm", fiili: "Fiili", fark: "Fark" }, izinler: ["puantaj.oku", "lokasyon.oku"], anahtar: "normKadro" },
  puantaj: { ad: "Günlük devamsızlık", etiket: "gun", alanlar: { toplam: "Toplam", yillik: "Yıllık izin", rapor: "Rapor", devamsiz: "Devamsızlık", diger: "Diğer" }, izinler: ["puantaj.oku", "izin.oku"], anahtar: "puantajIsi" },
  evrak: { ad: "Eksik evrak türleri", etiket: "tur", alanlar: { eksik: "Eksik evrak" }, izinler: ["personel.oku"], anahtar: "eksikEvrak" },
  tesvik: { ad: "Aylık teşvik kalemleri", etiket: "kod", alanlar: { tutarKurus: "Teşvik kazancı" }, izinler: ["bordro.oku", "alan.ucret"], anahtar: "tesvik" },
  kota: { ad: "Mağaza kota gerçekleşmesi", etiket: "ad", alanlar: { satisKurus: "Satış", kotaKurus: "Kota", oranYuzde: "Gerçekleşme yüzdesi" }, izinler: ["prim.oku", "alan.ucret"], anahtar: "primKota" },
  maliyet: { ad: "Mağaza maliyet / ciro", etiket: "ad", alanlar: { maliyetKurus: "Maliyet", ciroKurus: "Ciro", oranYuzde: "Maliyet yüzdesi" }, izinler: ["muhasebe.oku", "bordro.oku", "alan.ucret"], anahtar: "magazaReel" },
  kidem: { ad: "Kıdem dağılımı", etiket: "etiket", alanlar: { kisi: "Personel", oranYuzde: "Pay yüzdesi" }, izinler: ["personel.oku"], anahtar: "kidemYuku" },
  departman: { ad: "Departman dağılımı", etiket: "ad", alanlar: { kisi: "Personel", maliyetKurus: "Maliyet" }, izinler: ["model.oku"], anahtar: "veriModeli" },
  kariyer: { ad: "Görev yedekleme", etiket: "ad", alanlar: { kritikSayisi: "Kritik görev", yedekliSayisi: "Yedekli görev", oranYuzde: "Yedekleme yüzdesi" }, izinler: ["kariyer.oku"], anahtar: "kariyer" },
  takvim: { ad: "Takvim ve yasal günler", etiket: "baslik", alanlar: { kalanGun: "Kalan gün" }, izinler: ["firma.oku"], anahtar: "takvim" },
  odeme: { ad: "Ödeme takvimi", etiket: "baslik", alanlar: { tutarKurus: "Ödenecek", odenenKurus: "Ödenen" }, izinler: ["finans.oku", "alan.ucret"], anahtar: "odemeTakvimi" },
} as const;
export type Kaynak = keyof typeof KAYNAKLAR;
/** Mevcut hazır-widget kaynaklarının SQL sınırları; genel toplam olarak sunulamaz. */
export const KAYNAK_SINIRLARI: Partial<Record<Kaynak, number>> = {
  subeler: 48, norm: 20, kota: 16, maliyet: 12, departman: 6, kariyer: 8, takvim: 8, odeme: 8,
};
export function sablonKaynaklari(s: Sablon): Kaynak[] {
  if (s === "takvim") return ["takvim", "odeme"];
  if (s === "cizgi") return ["trend", "puantaj"];
  return Object.keys(KAYNAKLAR) as Kaynak[];
}
export const PARA_ALANLARI = ["brutToplamKurus", "netOdenecekKurus", "maliyetKurus", "tutarKurus", "satisKurus", "kotaKurus", "ciroKurus", "odenenKurus"];
export const kaynakSema = z.enum(Object.keys(KAYNAKLAR) as [Kaynak, ...Kaynak[]]);
export const PARCA_TURLERI = { deger: "Değer", oran: "İki değer / oran", halka: "Yüzde halkası", cubuk: "İlerleme çubuğu", rozet: "Rozet", grafik: "Mini grafik", metin: "Metin" } as const;
export const PARCA_RENKLERI = { foreground: "Metin rengi", "muted-foreground": "Soluk", primary: "Ana renk", info: "Mavi", success: "Yeşil", warning: "Sarı", destructive: "Kırmızı" } as const;
export const parcaSema = z.object({
  id: z.string().min(1).max(40), tur: z.enum(Object.keys(PARCA_TURLERI) as [keyof typeof PARCA_TURLERI, ...(keyof typeof PARCA_TURLERI)[]]),
  x: z.number().int().min(0).max(11), y: z.number().int().min(0).max(11), w: z.number().int().min(1).max(12), h: z.number().int().min(1).max(12),
  kaynak: kaynakSema, metrik: z.string().max(40), payda: z.string().max(40), hedef: z.number().int().min(1).max(1_000_000_000),
  renk: z.enum(Object.keys(PARCA_RENKLERI) as [keyof typeof PARCA_RENKLERI, ...(keyof typeof PARCA_RENKLERI)[]]),
  boyut: z.number().int().min(10).max(64), hizalama: z.enum(["sol", "orta", "sag"]),
  metin: z.string().max(200), onEk: z.string().max(40), sonEk: z.string().max(40), isaret: z.boolean(),
}).superRefine((p, c) => {
  const alanlar = KAYNAKLAR[p.kaynak].alanlar;
  if (p.x + p.w > 12 || p.y + p.h > 12) c.addIssue({ code: "custom", message: "Parça kart sınırlarının içinde olmalı." });
  if (p.tur !== "metin" && (!Object.hasOwn(alanlar, p.metrik) || (p.payda && !Object.hasOwn(alanlar, p.payda)))) c.addIssue({ code: "custom", message: "Parçaya uygun veri alanı seçin." });
  if (p.payda && (PARA_ALANLARI.includes(p.metrik) !== PARA_ALANLARI.includes(p.payda) || p.metrik.endsWith("Yuzde") !== p.payda.endsWith("Yuzde"))) c.addIssue({ code: "custom", message: "Oranın iki alanı aynı birimde olmalı." });
});
export type WidgetParcasi = z.infer<typeof parcaSema>;
export function parcaCakisiyor(a: WidgetParcasi, b: WidgetParcasi): boolean { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
export function yeniParca(tur: WidgetParcasi["tur"] = "deger"): WidgetParcasi {
  return { id: crypto.randomUUID(), tur, x: 0, y: 0, w: 4, h: 3, kaynak: "kartOzet", metrik: "giris", payda: "", hedef: 100, renk: "foreground", boyut: 24, hizalama: "sol", metin: "Açıklama", onEk: "", sonEk: "", isaret: false };
}
export const sekmeSema = z.object({
  id: z.string().min(1).max(40), ad: z.string().trim().min(1).max(40),
  sablon: z.enum(Object.keys(SABLONLAR) as [Sablon, ...Sablon[]]), kaynak: kaynakSema,
  metrikler: z.array(z.string().max(40)).min(1).max(6),
  siralama: z.enum(["kaynak", "artan", "azalan"]), limit: z.number().int().min(1).max(100),
  filtre: z.string().max(100), hedef: z.number().int().min(1).max(1_000_000_000),
  gorunum: z.enum(["sade", "yatay", "halka", "alan"]),
  not: z.string().max(2000),
  parcalar: z.array(parcaSema).max(24).optional(),
}).superRefine((s, c) => {
  if (s.sablon === "serbest") {
    const p = s.parcalar ?? [];
    if (!p.length || new Set(p.map((a) => a.id)).size !== p.length || p.some((a, i) => p.slice(i + 1).some((b) => parcaCakisiyor(a, b)))) c.addIssue({ code: "custom", message: "En az bir parça ekleyin; parçalar çakışmamalı ve kimlikleri farklı olmalı." });
  }
  const alanlar = KAYNAKLAR[s.kaynak].alanlar;
  if (new Set(s.metrikler).size !== s.metrikler.length || s.metrikler.some((m) => !Object.hasOwn(alanlar, m))) c.addIssue({ code: "custom", message: "Kaynağa uygun, farklı metrikler seçin", path: ["metrikler"] });
  if (!sablonKaynaklari(s.sablon).includes(s.kaynak)) c.addIssue({ code: "custom", message: "Bu şablona uygun bir veri kaynağı seçin", path: ["kaynak"] });
  if (["kpi", "hedef", "dagilim"].includes(s.sablon) && s.metrikler.length !== 1) c.addIssue({ code: "custom", message: "Bu şablon için tek metrik seçin", path: ["metrikler"] });
  if (["cubuk", "cizgi"].includes(s.sablon)) {
    const birimler = new Set(s.metrikler.map((m) => PARA_ALANLARI.includes(m) ? "para" : m.endsWith("Yuzde") ? "yuzde" : "sayi"));
    if (birimler.size > 1) c.addIssue({ code: "custom", message: "Aynı grafikte aynı birimdeki metrikleri seçin", path: ["metrikler"] });
  }
});
export const tasarimSema = z.object({
  surum: z.literal(1), baslik: z.string().trim().min(1).max(80), aciklama: z.string().max(200),
  renk: z.enum(["primary", "success", "info", "warning", "destructive"]),
  sekmeler: z.array(sekmeSema).min(1).max(8),
}).refine((t) => new Set(t.sekmeler.map((s) => s.id)).size === t.sekmeler.length, "Sekme kimlikleri farklı olmalı");
export type WidgetTasarimi = z.infer<typeof tasarimSema>;
export type WidgetSekmesi = z.infer<typeof sekmeSema>;

/** Kart kimliği yerleşimi, tasarım kimliği aynı widget'ın tüm kullanımlarını tanımlar. */
export function widgetTasarimId(o: { oid: string; ayar: Record<string, unknown> }): string {
  return typeof o.ayar.tasarimId === "string" && o.ayar.tasarimId ? o.ayar.tasarimId : o.oid;
}

export function yeniSekme(): WidgetSekmesi {
  return { id: crypto.randomUUID(), ad: "Özet", sablon: "kpi", kaynak: "firmalar", metrikler: ["kisi"], siralama: "kaynak", limit: 12, filtre: "", hedef: 100, gorunum: "sade", not: "" };
}
export function yeniTasarim(): WidgetTasarimi {
  return { surum: 1, baslik: "Yeni widget", aciklama: "", renk: "primary", sekmeler: [yeniSekme()] };
}

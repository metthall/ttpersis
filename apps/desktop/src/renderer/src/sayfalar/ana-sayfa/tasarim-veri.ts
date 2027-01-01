import type { WidgetBaglami } from "./tipler";
import { KAYNAKLAR, PARA_ALANLARI, type Kaynak, type WidgetSekmesi, type WidgetTasarimi } from "../../../../shared/widget-tasarim";

export type TasarimSatiri = Record<string, string | number | null>;
export function kaynakIzinli(kaynak: Kaynak, izin: (i: string) => boolean): boolean {
  return KAYNAKLAR[kaynak].izinler.every(izin);
}
export function metrikIzinli(m: string, izin: (i: string) => boolean): boolean {
  return !PARA_ALANLARI.includes(m) || izin("alan.ucret");
}
export function tasarimAnahtarlari(t: WidgetTasarimi, izin: (i: string) => boolean): string[] {
  return [...new Set(t.sekmeler.flatMap((s) => s.sablon === "serbest" ? (s.parcalar ?? []).filter((p) => p.tur !== "metin").map((p) => ({ kaynak: p.kaynak, sablon: "kpi", metrikler: [p.metrik, p.payda].filter(Boolean) })) : [s]).filter((s) => s.sablon !== "not" && kaynakIzinli(s.kaynak, izin) && s.metrikler.every((m) => metrikIzinli(m, izin))).flatMap((s) => {
    const a = KAYNAKLAR[s.kaynak].anahtar;
    return a ? [a] : [];
  }))];
}
/** Yalnız mevcut özetlerin gösterimi; yeni sorgu veya bordro hesabı çalıştırmaz. */
export function kaynakSatirlari(k: Kaynak, b: WidgetBaglami): TasarimSatiri[] | null {
  switch (k) {
    case "kartOzet": {
      if (!b.ozet || b.ozet.yil !== b.donem.yil || b.ozet.ay !== b.donem.ay) return null;
      const firmalar = b.ozet.firmalar.filter((f) => !b.firma || f.firmaId === b.firma.id);
      if (!firmalar.length) return [];
      const aktif = firmalar.filter((f) => f.kisi > 0), kilitli = aktif.filter((f) => f.durum === "KİLİTLİ").length;
      const giris = firmalar.reduce((n, f) => n + f.giris, 0), cikis = firmalar.reduce((n, f) => n + f.cikis, 0), kisi = firmalar.reduce((n, f) => n + f.kisi, 0);
      return [{ ad: "Seçili firma ve dönem", kilitli, toplamFirma: aktif.length, acik: aktif.length - kilitli, kilitYuzde: aktif.length ? kilitli / aktif.length * 100 : null, giris, cikis, kisi, net: giris - cikis, devirYuzde: kisi ? cikis / kisi * 100 : null }];
    }
    case "firmalar": return b.ozet && b.ozet.yil === b.donem.yil && b.ozet.ay === b.donem.ay ? b.ozet.firmalar.filter((f) => !b.firma || f.firmaId === b.firma.id).map((f) => ({ ...f })) : null;
    case "trend": return b.veri.trendUzun?.map((r) => ({ ...r, donem: `${r.yil}-${String(r.ay).padStart(2, "0")}` })) ?? null;
    case "subeler": return b.veri.subelerTumu?.map((r) => ({ ...r, ad: `${r.firmaKisa} · ${r.ad}` })) ?? null;
    case "norm": return b.veri.normKadro?.satirlar.map((r) => ({ ...r })) ?? null;
    case "puantaj": return b.veri.puantajIsi?.map((r) => ({ ...r })) ?? null;
    case "evrak": return b.veri.eksikEvrak?.turler.map((r) => ({ ...r })) ?? null;
    case "tesvik": return b.veri.tesvik?.ayKalemler.map((r) => ({ ...r })) ?? null;
    case "kota": return b.veri.primKota?.map((r) => ({ ...r })) ?? null;
    case "maliyet": return b.veri.magazaReel?.map((r) => ({ ...r })) ?? null;
    case "kidem": return b.veri.kidemYuku?.dilimler.map((r) => ({ ...r })) ?? null;
    case "departman": return b.veri.veriModeli?.birimler.map((r) => ({ ...r })) ?? null;
    case "kariyer": return b.veri.kariyer?.roller.map((r) => ({ ...r })) ?? null;
    case "takvim": return b.veri.takvim?.map((r) => ({ ...r })) ?? null;
    case "odeme": return b.veri.odemeTakvimi?.map((r) => ({ ...r })) ?? null;
  }
}
/** Toplamlar limitten önce alınır; görsel satır sınırı KPI toplamını değiştirmez. */
export function satirlariSuz(satirlar: TasarimSatiri[], s: WidgetSekmesi): TasarimSatiri[] {
  const q = s.filtre.trim().toLocaleLowerCase("tr-TR");
  const etiket = KAYNAKLAR[s.kaynak].etiket;
  const sonuc = satirlar.filter((r) => !q || String(r[etiket] ?? "").toLocaleLowerCase("tr-TR").includes(q));
  if (s.siralama !== "kaynak") sonuc.sort((a, b) => (Number(a[s.metrikler[0]!]) - Number(b[s.metrikler[0]!])) * (s.siralama === "artan" ? 1 : -1));
  return sonuc;
}
/** Eksik/yetkisiz değer sıfıra çevrilmez. Para toplamları tam sayı kuruştur. */
export function gostergeDegeri(satirlar: TasarimSatiri[], metrik: string, kaynak: Kaynak): number | null {
  // Yüzdeler ve zaman serileri toplanmaz: son satırdaki mevcut değer gösterilir.
  if (kaynak === "trend") {
    const son = [...satirlar].sort((a, b) => (Number(a.yil) * 12 + Number(a.ay)) - (Number(b.yil) * 12 + Number(b.ay))).at(-1);
    return typeof son?.[metrik] === "number" && Number.isFinite(son[metrik]) ? son[metrik] : null;
  }
  const degerler = satirlar.map((r) => r[metrik]);
  if (!degerler.length || degerler.some((v) => typeof v !== "number" || !Number.isFinite(v))) return null;
  if (metrik.endsWith("Yuzde") || kaynak === "takvim") return degerler.at(-1) as number;
  const toplam = (degerler as number[]).reduce((t, v) => t + v, 0);
  return Number.isSafeInteger(toplam) ? toplam : null;
}

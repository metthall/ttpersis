import { yeniParca, type WidgetParcasi } from "./widget-tasarim";

export function ornekParcalar(tip: "kilit" | "giris"): WidgetParcasi[] {
  const p = (yama: Partial<WidgetParcasi>) => ({ ...yeniParca(), ...yama });
  return tip === "kilit" ? [
    p({ tur: "oran", metrik: "kilitli", payda: "toplamFirma", x: 0, y: 0, w: 8, h: 7, boyut: 28 }),
    p({ tur: "deger", metrik: "acik", sonEk: " firma açık", x: 0, y: 7, w: 8, h: 5, boyut: 12, renk: "muted-foreground" }),
    p({ tur: "halka", metrik: "kilitli", payda: "toplamFirma", x: 8, y: 0, w: 4, h: 12, boyut: 12, renk: "success", hizalama: "sag" }),
  ] : [
    p({ metrik: "giris", isaret: true, renk: "success", x: 0, y: 0, w: 3, h: 6 }),
    p({ tur: "metin", metin: "/", x: 3, y: 0, w: 1, h: 6, renk: "muted-foreground", hizalama: "orta" }),
    p({ metrik: "cikis", onEk: "−", renk: "destructive", x: 4, y: 0, w: 3, h: 6 }),
    p({ tur: "rozet", metrik: "net", onEk: "Net ", isaret: true, renk: "success", x: 8, y: 0, w: 4, h: 6, boyut: 11, hizalama: "sag" }),
    p({ tur: "metin", metin: "İşe giriş / çıkış", x: 0, y: 7, w: 6, h: 5, boyut: 11, renk: "muted-foreground" }),
    p({ metrik: "devirYuzde", onEk: "Devir ", x: 6, y: 7, w: 6, h: 5, boyut: 11, renk: "muted-foreground", hizalama: "sag" }),
  ];
}

/** Eksik ve sıfır payda başarı/ilerleme olarak gösterilmez. */
export function parcaYuzdesi(deger: number | null, payda: number | null): number | null {
  if (deger === null || payda === null || payda <= 0 || !Number.isFinite(deger) || !Number.isFinite(payda)) return null;
  const oran = deger / payda * 100;
  return Number.isFinite(oran) ? oran : null;
}

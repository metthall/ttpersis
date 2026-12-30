/** Ücretlendirme önizlemesinin örnek verisi (uydurmadır). Klasik sayfa ile terminal ekranı aynı kaynağı gösterir. */
import type { RozetTon } from "./YanHaklarOrtak";

export const SKALA = [
  { grup: "Mağaza Satış Danışmanı", k: [3_303_000, 3_500_000, 3_800_000, 4_200_000] },
  { grup: "Mağaza Sorumlusu", k: [4_200_000, 4_600_000, 5_000_000, 5_500_000] },
  { grup: "Depo Personeli", k: [3_303_000, 3_450_000, 3_700_000, 4_000_000] },
  { grup: "Merkez Ofis", k: [4_500_000, 5_200_000, 6_000_000, 7_000_000] },
];

export const CIZELGE = [
  { bas: "01.01.2025", bit: "31.12.2025", ucret: 2_000_000, kaynak: "Aktarım", ton: "notr" as RozetTon },
  { bas: "01.01.2026", bit: "31.10.2026", ucret: 2_500_000, kaynak: "Karar: yıllık zam", ton: "bilgi" as RozetTon },
  { bas: "01.11.2026", bit: "—", ucret: 3_000_000, kaynak: "Karar: sabit zam", ton: "yesil" as RozetTon },
  { bas: "01.02.2027", bit: "—", ucret: 3_600_000, kaynak: "Planlı (öneri)", ton: "uyari" as RozetTon },
];

export const MALIYET = [
  { birim: "Mağaza", kisi: 62, aylik: 4_650_000, yillik: 55_800_000 },
  { birim: "Depo", kisi: 14, aylik: 980_000, yillik: 11_760_000 },
  { birim: "Merkez", kisi: 21, aylik: 2_100_000, yillik: 25_200_000 },
];

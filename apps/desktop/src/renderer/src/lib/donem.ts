/** "2026-03" / "2026-03-15" → "Mart 2026". Boş değer ("TOPLAM" gibi sabit alt satırlarda dönem yoktur) → "" (eskiden undefined.slice ile liste çöküyordu). */
export const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
export const donemAdi = (d: string | null | undefined): string => (d ? `${AY_ADI[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : "");

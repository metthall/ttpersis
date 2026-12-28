/** Resmi tatil takvimi ve işbaşı günü (saf; arayüz de kullanır). */

/** Resmi tatiller (her yıl) ve dini bayramlar (yıla göre; arifeler yarım gün, sayılır). */
const SABIT_TATIL = ["01-01", "04-23", "05-01", "05-19", "07-15", "08-30", "10-29"];
const DINI_BAYRAM: Record<number, string[]> = {
  2025: ["03-30", "03-31", "04-01", "06-06", "06-07", "06-08", "06-09"],
  2026: ["03-20", "03-21", "03-22", "05-27", "05-28", "05-29", "05-30"],
  // 2027: Ramazan Bayramı 9–11 Mart, Kurban Bayramı 16–19 Mayıs (basın haberleri, Diyanet takvimiyle teyit edilmeli: AÇIK)
  2027: ["03-09", "03-10", "03-11", "05-16", "05-17", "05-18", "05-19"],
};

export function tatilMi(t: string): boolean {
  return SABIT_TATIL.includes(t.slice(5)) || (DINI_BAYRAM[Number(t.slice(0, 4))] ?? []).includes(t.slice(5));
}

/** İzin bitişinden sonraki ilk iş günü (Pazar ve resmî tatiller atlanır). */
export function iseDonus(bitis: string): string {
  const d = new Date(`${bitis}T12:00:00Z`);
  for (let i = 0; i < 20; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const t = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && !tatilMi(t)) return t;
  }
  return "";
}

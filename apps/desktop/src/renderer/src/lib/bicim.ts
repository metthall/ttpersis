/** Görüntüleme biçimleri (yalnız gösterim; hesap motorda Decimal ile yapılır). */
const tlBicim = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function tl(deger: string | number | null | undefined): string {
  if (deger === null || deger === undefined || deger === "") return "";
  return tlBicim.format(Number(deger));
}

/**
 * Kullanıcı girdisini motorun beklediği sayı metnine çevirir. Türkçe biçim ("28.076,50") ve
 * nokta ondalık ("28076.50") kabul edilir; virgül varsa noktalar binlik ayırıcı sayılır.
 */
export function sayiMetni(girdi: string): string {
  const s = girdi.trim().replace(/\s/g, "");
  if (s === "") return "0";
  const n = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  if (!/^-?\d+(\.\d+)?$/.test(n)) throw new Error(`Geçersiz tutar: "${girdi}"`);
  return n;
}

export function hataMesaji(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  // Electron IPC hataları "Error invoking remote method 'x': Error: ..." biçiminde gelir
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

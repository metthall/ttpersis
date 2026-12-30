import type { RaporTablosu } from "../../../shared/api";

/**
 * Tazminat Bordrosu dosyaları: muhasebeye giden belge olduğu için "Tüm firmalar" görünümünde de her firma AYRI dosyadır (iki firma aynı dosyada
 * birleşmez). Yalnız o ay kaydı olan firmalar yazılır. Tablo ekrandan alınmaz, yazılırken yeniden okunur; yüklenen eski bir liste dosyaya giremez. Dönüş: kaydedilen dosyaların yolları.
 */
export async function tazminatDosyalari(o: {
  bicim: "excel" | "pdf"; firmaId: number | null; firmalar: ReadonlyArray<{ id: number; kod: string }>;
  getir: (firmaId: number | null) => Promise<RaporTablosu>; kolonlar?: string[];
}): Promise<string[]> {
  const yaz = (firmaId: number, r: RaporTablosu) => window.api[o.bicim === "excel" ? "rapor:excel" : "rapor:pdf"](firmaId, r, o.kolonlar);
  if (o.firmaId !== null) { const y = await yaz(o.firmaId, await o.getir(o.firmaId)); return y ? [y] : []; }
  const kodlar = new Set((await o.getir(null)).satirlar.map((s) => s.firma));
  const yollar: string[] = [];
  for (const f of o.firmalar) {
    if (!kodlar.has(f.kod)) continue;
    const r = await o.getir(f.id);
    const y = await yaz(f.id, { ...r, baslik: `${r.baslik} ${f.kod}` });
    if (y) yollar.push(y);
  }
  return yollar;
}

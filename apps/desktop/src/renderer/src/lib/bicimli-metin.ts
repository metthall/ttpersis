/**
 * Asistan yanıtındaki basit biçimleri (başlık, liste, tablo, kalın, kod) çözer. HTML üretmez, bağlantı ve görsel tanımaz:
 * modelden gelen metin sayfada hiçbir zaman çalıştırılmaz ve dış adrese istek göndermez.
 */
export interface Parca { tur: "metin" | "kalin" | "kod"; metin: string }
export type MetinBlogu =
  | { tur: "paragraf" | "baslik"; parcalar: Parca[] }
  | { tur: "liste"; sirali: boolean; ogeler: Array<{ girinti: number; parcalar: Parca[] }> }
  | { tur: "tablo"; baslik: Parca[][]; satirlar: Parca[][][]; sagda: boolean[] }
  | { tur: "kod"; metin: string };

export function parcala(s: string): Parca[] {
  const p: Parca[] = [];
  let son = 0;
  for (const m of s.matchAll(/\*\*(.+?)\*\*|`([^`]+)`/g)) {
    if (m.index > son) p.push({ tur: "metin", metin: s.slice(son, m.index) });
    p.push(m[1] !== undefined ? { tur: "kalin", metin: m[1] } : { tur: "kod", metin: m[2]! });
    son = m.index + m[0].length;
  }
  if (son < s.length) p.push({ tur: "metin", metin: s.slice(son) });
  return p;
}
const hucreler = (s: string): string[] => s.trim().replace(/^\||\|$/g, "").split("|").map((h) => h.trim());
const AYRAC = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const OGE = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/;
/** Rakam sütunu sağa yaslanır: boş olmayan bütün hücreler sayı, tutar ya da yüzde. */
const sayisal = (s: string): boolean => /^[-+−%]?\s*[\d.,]+\s*(TL|₺|%|gün|kişi|saat)?$/.test(s.replace(/\*\*/g, ""));

export function metniCoz(metin: string): MetinBlogu[] {
  const s = metin.replace(/\r\n/g, "\n").split("\n"), b: MetinBlogu[] = [];
  let paragraf: string[] = [];
  const kapat = () => { if (paragraf.length) b.push({ tur: "paragraf", parcalar: parcala(paragraf.join("\n")) }); paragraf = []; };
  for (let i = 0; i < s.length; i++) {
    const x = s[i]!;
    if (/^\s*```/.test(x)) {
      kapat();
      const kod: string[] = [];
      while (++i < s.length && !/^\s*```/.test(s[i]!)) kod.push(s[i]!);
      b.push({ tur: "kod", metin: kod.join("\n") });
    } else if (x.includes("|") && AYRAC.test(s[i + 1] ?? "") && (s[i + 1] ?? "").includes("|")) {
      kapat();
      const baslik = hucreler(x), satirlar: string[][] = [];
      i++;
      while ((s[i + 1] ?? "").includes("|")) { const h = hucreler(s[++i]!); satirlar.push(baslik.map((_, k) => h[k] ?? "")); }
      const sagda = baslik.map((_, k) => { const d = satirlar.map((r) => r[k]!).filter((h) => h && h !== "-"); return d.length > 0 && d.every(sayisal); });
      b.push({ tur: "tablo", baslik: baslik.map(parcala), satirlar: satirlar.map((r) => r.map(parcala)), sagda });
    } else if (/^#{1,6}\s+/.test(x)) { kapat(); b.push({ tur: "baslik", parcalar: parcala(x.replace(/^#+\s+/, "")) }); }
    else if (OGE.test(x)) {
      kapat();
      const m = OGE.exec(x)!, sirali = m[3] !== undefined, onceki = b.at(-1), oge = { girinti: Math.min(3, Math.floor(m[1]!.length / 2)), parcalar: parcala(m[4]!) };
      if (onceki?.tur === "liste" && (onceki.sirali === sirali || oge.girinti > 0) && s[i - 1]?.trim()) onceki.ogeler.push(oge);
      else b.push({ tur: "liste", sirali, ogeler: [oge] });
    } else if (!x.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(x)) kapat();
    else paragraf.push(x);
  }
  kapat();
  return b;
}

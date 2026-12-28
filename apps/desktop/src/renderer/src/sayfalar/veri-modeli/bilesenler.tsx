/** Pano bileşen kataloğu: 26 tür, gruplar, küçük önizleme simgeleri, varsayılan boyut ve ayarlar. */
import type { BilesenTuru, KartAyari, PanoOgesi, SorguGorunumu } from "@bordro/db/veri-modeli";

export interface Bilesen {
  tur: BilesenTuru;
  ad: string;
  grup: string;
  ipucu: string;
  genislik: PanoOgesi["genislik"];
  yukseklik: PanoOgesi["yukseklik"];
  ayar?: KartAyari;
}

const B = (tur: BilesenTuru, ad: string, grup: string, ipucu: string, genislik: PanoOgesi["genislik"] = 2, yukseklik: PanoOgesi["yukseklik"] = 2, ayar?: KartAyari): Bilesen =>
  ({ tur, ad, grup, ipucu, genislik, yukseklik, ayar });

export const BILESENLER: Bilesen[] = [
  B("tablo", "Tablo", "Tablo", "Satırlar + değerler, toplam satırı; Sütunlar ile pivot."),
  B("isi", "Isı tablosu", "Tablo", "Pivot tablo, hücreler değere göre renklenir (ör. departman × ay)."),
  B("sutun", "Gruplu", "Sütun grafiği", "Her ölçü ayrı sütun."),
  B("sutunYigin", "Yığılmış", "Sütun grafiği", "Ölçüler üst üste (bileşim + toplam)."),
  B("sutunYuzde", "%100 yığılmış", "Sütun grafiği", "Her sütun %100; pay karşılaştırması."),
  B("cubuk", "Gruplu", "Çubuk grafiği", "Yatay çubuklar; uzun adlar için."),
  B("cubukYigin", "Yığılmış", "Çubuk grafiği", "Yatay yığılmış çubuk."),
  B("cubukYuzde", "%100 yığılmış", "Çubuk grafiği", "Yatay %100 yığılmış."),
  B("cizgi", "Çizgi", "Çizgi grafiği", "Zaman içinde değişim."),
  B("cizgiEgri", "Eğri", "Çizgi grafiği", "Yumuşatılmış çizgi."),
  B("alan", "Alan", "Alan grafiği", "Çizginin altı dolu."),
  B("alanYigin", "Yığılmış", "Alan grafiği", "Ölçüler üst üste alan."),
  B("alanYuzde", "%100 yığılmış", "Alan grafiği", "Payların zaman içinde değişimi."),
  B("birlesik", "Sütun + çizgi", "Birleşik", "İlk ölçü sütun (sol eksen), diğerleri çizgi (sağ eksen)."),
  B("halka", "Halka", "Pasta", "İlk ölçünün payları; ortası boş."),
  B("pasta", "Pasta", "Pasta", "İlk ölçünün payları."),
  B("kpi", "KPI", "Değer", "Tek büyük sayı.", 1, 1, { kisa: true }),
  B("kpiTrend", "Trendli KPI", "Değer", "Sayı + küçük trend çizgisi + önceki döneme göre değişim. Satırlar'a dönem koyun.", 1, 1, { kisa: true }),
  B("cokluKpi", "Çoklu KPI", "Değer", "Birden çok ölçü yan yana.", 2, 1, { kisa: true }),
  B("gosterge", "Gösterge", "Değer", "Yarım daire ibre; hedefe göre doluluk.", 1, 2, { kisa: true }),
  B("cizgiselGosterge", "Çizgisel gösterge", "Değer", "Yatay doluluk çubuğu; hedefe göre.", 1, 1, { kisa: true }),
  B("siralama", "Sıralama listesi", "Değer", "En yüksekten sıralı liste + çubuk (ilk N için 'İlk N' ayarı).", 1, 2, { kisa: true }),
  B("dagilim", "Dağılım", "Dağılım", "İki ölçü: x ve y (ör. kişi başına maliyet × kişi sayısı)."),
  B("kabarcik", "Kabarcık", "Dağılım", "Üç ölçü: x, y ve kabarcık büyüklüğü."),
  B("histogram", "Histogram", "Dağılım", "Bir ölçünün dağılımı (ör. Satırlar: personel, Değer: net)."),
  B("metin", "Metin / not", "Diğer", "Başlık, açıklama, not (# başlık, - madde, **kalın**).", 1, 1),
];
export const BILESEN_GRUPLARI = [...new Set(BILESENLER.map((b) => b.grup))];
export const bilesenBul = (tur: string) => BILESENLER.find((b) => b.tur === tur);

/** Keşfet'te açarken kayıtlı sorgu görünümüne en yakın karşılık. */
export function sorguGorunumu(tur: BilesenTuru): SorguGorunumu {
  if (tur.startsWith("sutun") || tur.startsWith("cubuk") || tur === "birlesik" || tur === "histogram") return "bar";
  if (tur.startsWith("cizgi") || tur.startsWith("alan")) return "line";
  if (tur === "halka" || tur === "pasta") return "donut";
  if (tur === "kpi" || tur === "kpiTrend" || tur === "cokluKpi" || tur === "gosterge" || tur === "cizgiselGosterge") return "kpi";
  return "tablo";
}

const M = "#3b82f6";
const C = "#22c3d6";
const T = "#fb923c";
const R = "#f43f5e";

/** Küçük önizleme simgesi (36 × 28). */
export function BilesenIkonu({ tur, className }: { tur: BilesenTuru; className?: string }) {
  const r = (x: number, y: number, w: number, h: number, f: string) => <rect x={x} y={y} width={w} height={h} fill={f} rx={0.6} />;
  let ic: React.ReactNode;
  switch (tur) {
    case "tablo":
      ic = <>{[4, 10, 16, 22].map((y) => <rect key={y} x={4} y={y} width={28} height={4} fill={y === 4 ? M : "currentColor"} fillOpacity={y === 4 ? 1 : 0.25} />)}</>;
      break;
    case "isi":
      ic = <>{[0, 1, 2].flatMap((i) => [0, 1, 2, 3].map((j) => <rect key={`${i}${j}`} x={4 + j * 7.2} y={4 + i * 7.2} width={6.4} height={6.4} fill={M} fillOpacity={0.2 + ((i * 4 + j) % 5) * 0.18} />))}</>;
      break;
    case "sutun": ic = <>{r(5, 14, 4, 10, M)}{r(10, 9, 4, 15, C)}{r(17, 11, 4, 13, M)}{r(22, 5, 4, 19, C)}{r(28, 16, 4, 8, M)}</>; break;
    case "sutunYigin": ic = <>{[5, 12, 19, 26].map((x, i) => <g key={x}>{r(x, 24 - (8 + i * 2), 5, 8 + i * 2, M)}{r(x, 24 - (8 + i * 2) - (5 + (i % 2) * 3), 5, 5 + (i % 2) * 3, C)}{r(x, 24 - (8 + i * 2) - (5 + (i % 2) * 3) - 3, 5, 3, T)}</g>)}</>; break;
    case "sutunYuzde": ic = <>{[5, 12, 19, 26].map((x, i) => <g key={x}>{r(x, 4, 5, 6 + i, T)}{r(x, 10 + i, 5, 6, C)}{r(x, 16 + i, 5, 8 - i, M)}</g>)}</>; break;
    case "cubuk": ic = <>{r(4, 4, 18, 3, M)}{r(4, 8, 24, 3, C)}{r(4, 14, 14, 3, M)}{r(4, 18, 28, 3, C)}</>; break;
    case "cubukYigin": ic = <>{[4, 10, 16, 22].map((y, i) => <g key={y}>{r(4, y, 10 + i * 2, 4, M)}{r(14 + i * 2, y, 7, 4, C)}{r(21 + i * 2, y, 4, 4, T)}</g>)}</>; break;
    case "cubukYuzde": ic = <>{[4, 10, 16, 22].map((y, i) => <g key={y}>{r(4, y, 12 + i * 2, 4, M)}{r(16 + i * 2, y, 9 - i, 4, C)}{r(25 + i, y, 7 - i, 4, T)}</g>)}</>; break;
    case "cizgi": case "cizgiEgri":
      ic = <>
        <polyline points="4,20 11,12 18,16 25,7 32,11" fill="none" stroke={M} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round"
          style={tur === "cizgiEgri" ? { strokeDasharray: "0" } : undefined} />
        <polyline points="4,23 11,19 18,21 25,15 32,17" fill="none" stroke={T} strokeWidth={1.8} strokeLinejoin="round" />
      </>;
      if (tur === "cizgiEgri") ic = <><path d="M4 20 C 9 8, 14 22, 19 13 S 28 6, 32 10" fill="none" stroke={M} strokeWidth={1.8} /><path d="M4 23 C 10 18, 15 24, 21 18 S 28 15, 32 17" fill="none" stroke={T} strokeWidth={1.8} /></>;
      break;
    case "alan": ic = <polygon points="4,24 4,16 11,10 18,14 25,6 32,10 32,24" fill={M} fillOpacity={0.6} stroke={M} />; break;
    case "alanYigin": ic = <><polygon points="4,24 4,14 12,9 20,13 32,6 32,24" fill={T} /><polygon points="4,24 4,18 12,15 20,18 32,13 32,24" fill={C} /><polygon points="4,24 4,21 12,20 20,22 32,19 32,24" fill={M} /></>; break;
    case "alanYuzde": ic = <><rect x={4} y={4} width={28} height={20} fill={T} /><polygon points="4,24 4,10 12,13 20,9 32,12 32,24" fill={C} /><polygon points="4,24 4,17 12,19 20,16 32,18 32,24" fill={M} /></>; break;
    case "birlesik": ic = <>{r(5, 14, 4, 10, M)}{r(12, 10, 4, 14, M)}{r(19, 12, 4, 12, M)}{r(26, 7, 4, 17, M)}<polyline points="7,10 14,6 21,9 28,4" fill="none" stroke={T} strokeWidth={1.8} /></>; break;
    case "halka": ic = <><circle cx={18} cy={14} r={8} fill="none" stroke={M} strokeWidth={5} strokeDasharray="30 100" /><circle cx={18} cy={14} r={8} fill="none" stroke={C} strokeWidth={5} strokeDasharray="0 30 14 100" /><circle cx={18} cy={14} r={8} fill="none" stroke={T} strokeWidth={5} strokeDasharray="0 44 7 100" /></>; break;
    case "pasta": ic = <><circle cx={18} cy={14} r={10} fill={M} /><path d="M18 14 L18 4 A10 10 0 0 1 27.5 17 Z" fill={C} /><path d="M18 14 L27.5 17 A10 10 0 0 1 20 23.8 Z" fill={T} /></>; break;
    case "kpi": ic = <text x={18} y={19} textAnchor="middle" fontSize={11} fontWeight={700} fill="currentColor">KPI</text>; break;
    case "kpiTrend": ic = <><text x={4} y={12} fontSize={8} fontWeight={700} fill="currentColor">31,0</text><polyline points="4,22 9,18 13,21 18,15 23,18 28,12 32,14" fill="none" stroke={M} strokeWidth={1.5} /></>; break;
    case "cokluKpi": ic = <><text x={4} y={11} fontSize={7} fontWeight={700} fill="currentColor">KPI</text>{r(4, 15, 6, 3, "currentColor")}{r(13, 15, 6, 3, "currentColor")}{r(22, 15, 6, 3, "currentColor")}{r(4, 20, 6, 3, "currentColor")}{r(13, 20, 6, 3, "currentColor")}{r(22, 20, 6, 3, "currentColor")}</>; break;
    case "gosterge": ic = <><path d="M6 22 A12 12 0 0 1 30 22" fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={4} /><path d="M6 22 A12 12 0 0 1 24 12" fill="none" stroke={M} strokeWidth={4} /><text x={18} y={23} textAnchor="middle" fontSize={6} fill="currentColor">20</text></>; break;
    case "cizgiselGosterge": ic = <><rect x={15} y={4} width={6} height={20} rx={2} fill="currentColor" fillOpacity={0.2} /><rect x={15} y={11} width={6} height={13} rx={2} fill={M} /></>; break;
    case "siralama": ic = <>{[5, 11, 17, 23].map((y, i) => <g key={y}><rect x={4} y={y - 2} width={3} height={3} fill="currentColor" fillOpacity={0.5} />{r(9, y - 2, 22 - i * 5, 3, i ? C : M)}</g>)}</>; break;
    case "dagilim": ic = <>{[[7, 19], [11, 15], [15, 17], [18, 10], [23, 12], [27, 6], [29, 9], [13, 21]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.8} fill={i % 2 ? C : M} />)}</>; break;
    case "kabarcik": ic = <><circle cx={10} cy={17} r={4} fill={M} fillOpacity={0.8} /><circle cx={20} cy={11} r={6} fill={C} fillOpacity={0.8} /><circle cx={28} cy={19} r={3} fill={T} fillOpacity={0.9} /></>; break;
    case "histogram": ic = <>{r(4, 18, 5, 6, M)}{r(9, 12, 5, 12, M)}{r(14, 6, 5, 18, M)}{r(19, 9, 5, 15, M)}{r(24, 15, 5, 9, M)}{r(29, 20, 3, 4, M)}</>; break;
    case "metin": ic = <>{r(4, 5, 18, 3, "currentColor")}{[11, 15, 19, 23].map((y, i) => <rect key={y} x={4} y={y} width={28 - (i % 2) * 8} height={2} fill="currentColor" fillOpacity={0.35} />)}</>; break;
  }
  return <svg viewBox="0 0 36 28" className={className} aria-hidden>{ic}</svg>;
}

/** Kartlar arası süzme için kullanılmayan renk; uyarı simgesinde. */
export const UYARI_RENGI = R;

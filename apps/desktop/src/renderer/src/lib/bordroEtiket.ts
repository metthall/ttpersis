/** Bordro ve Personel kart/tablo ekranları için renkli grup (Normal/Emekli/Engelli) ve SGK kanun kodu etiket yardımcıları. */
import { trYazimDuzeni } from "@/lib/grid";

export interface RozetBilgisi {
  metin: string;
  sinif: string;
}

export interface KanunRozetBilgisi extends RozetBilgisi {
  kod: string;
  aciklama: string;
}

const KANUN_ACIKLAMALARI: Record<string, string> = {
  "00000": "00000 — Teşviksiz",
  "05510": "05510 — Hazine İndirimi (%5/%2)",
  "5510": "05510 — Hazine İndirimi (%5/%2)",
  "06111": "06111 — Genç/Kadın İstihdam Teşviki",
  "6111": "06111 — Genç/Kadın İstihdam Teşviki",
  "14857": "14857 — Engelli İstihdam Teşviki",
  "17103": "17103 — İlave İstihdam Teşviki",
  "27103": "27103 — İlave İstihdam Teşviki (İmalat/Bilişim)",
  "05746": "05746 — AR-GE Teşviki",
  "5746": "05746 — AR-GE Teşviki",
  "04857": "04857 — Engelli İstihdam Teşviki",
  "00508": "00508 — Bölgesel Teşvik",
  "06486": "06486 — Bölgesel 6 Puan Teşviki",
};

/** NORMAL / EMEKLİ / ENGELLİ (derecesiyle) ve diğer personel grupları için renkli rozet bilgisi üretir. */
export function grupRozet(grup: string | null | undefined, engelliDerece?: number | null): RozetBilgisi {
  const ust = (grup ?? "").trim().toLocaleUpperCase("tr-TR");
  if (ust === "ENGELLİ" || ust === "ENGELLI" || engelliDerece) {
    return {
      metin: engelliDerece ? `Engelli (${engelliDerece}. Der.)` : "Engelli",
      sinif: "border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-400",
    };
  }
  if (ust === "EMEKLİ" || ust === "EMEKLI" || ust === "SGDP") {
    return {
      metin: "Emekli",
      sinif: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400",
    };
  }
  if (!ust || ust === "NORMAL") {
    return {
      metin: "Normal",
      sinif: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
    };
  }
  return {
    metin: trYazimDuzeni(grup ?? ""),
    sinif: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-400",
  };
}

/** SGK kanun kodu için açıklama ve renkli rozet bilgisi üretir. */
export function kanunRozet(kanunNo: string | null | undefined): KanunRozetBilgisi | null {
  const temiz = (kanunNo ?? "").trim();
  if (!temiz) return null;
  const kod5 = /^\d{1,4}$/.test(temiz) ? temiz.padStart(5, "0") : temiz;
  const aciklama = KANUN_ACIKLAMALARI[temiz] ?? KANUN_ACIKLAMALARI[kod5] ?? `Kanun ${kod5}`;
  const tesviksiz = kod5 === "00000";
  return {
    kod: kod5,
    metin: `Kanun ${kod5}`,
    aciklama,
    sinif: tesviksiz
      ? "border-border bg-muted/60 text-muted-foreground"
      : "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-400",
  };
}

/**
 * Terminal görünümü: üst şerit biçimi + yazı tipi (bu tarayıcıya özel). Hazır görünümler, oh-my-zsh dünyasında en çok
 * kullanılan temaların şerit biçimini, renk paketini ve yazı tipini birlikte seçer; üçü ayrı ayrı da değiştirilebilir.
 */
import { useSyncExternalStore } from "react";
import { temaDegistir } from "@/lib/tema";

export type Serit = "agnoster" | "p10k" | "robby" | "spaceship" | "pure" | "bira" | "ys";
export const SERITLER: readonly { id: Serit; ad: string; imge: string }[] = [
  { id: "agnoster", ad: "Agnoster (oklu şerit)", imge: "❯" },
  { id: "p10k", ad: "Powerlevel10k (renkli şerit)", imge: "❯" },
  { id: "robby", ad: "robbyrussell (tek satır, ok işaretli)", imge: "➜" },
  { id: "spaceship", ad: "Spaceship (renkli sözcükler)", imge: "➜" },
  { id: "pure", ad: "Pure (yol gibi, sade)", imge: "❯" },
  { id: "bira", ad: "Bira (kullanıcı@firma)", imge: "$" },
  { id: "ys", ad: "ys (sözcüklü, saatli)", imge: "$" },
];

const SON = '"Cascadia Mono", Consolas, monospace';
export const YAZILAR = [
  { id: "plex", ad: "IBM Plex Mono", css: `"IBM Plex Mono", ${SON}` },
  { id: "meslo", ad: "MesloLGS (Powerlevel10k'nin önerdiği)", css: `"TUI Meslo", ${SON}` },
  { id: "jetbrains", ad: "JetBrains Mono", css: `"TUI JetBrains", ${SON}` },
  { id: "fira", ad: "Fira Code", css: `"TUI Fira", ${SON}` },
  { id: "hack", ad: "Hack", css: `"TUI Hack", ${SON}` },
  { id: "cascadia", ad: "Cascadia Code (Windows Terminal)", css: `"TUI Cascadia", ${SON}` },
] as const;
type Yazi = (typeof YAZILAR)[number]["id"];

export interface Gorunum { serit: Serit; yazi: Yazi }
export const HAZIR: readonly (Gorunum & { id: string; ad: string; paket: string; not: string })[] = [
  { id: "p10k", ad: "Powerlevel10k", serit: "p10k", yazi: "meslo", paket: "onedark", not: "MesloLGS, One Dark" },
  { id: "agnoster", ad: "Agnoster", serit: "agnoster", yazi: "meslo", paket: "solarized", not: "MesloLGS, Solarized Dark" },
  { id: "robbyrussell", ad: "robbyrussell", serit: "robby", yazi: "hack", paket: "monokai", not: "Hack, Monokai" },
  { id: "spaceship", ad: "Spaceship", serit: "spaceship", yazi: "fira", paket: "synthwave", not: "Fira Code, SynthWave '84" },
  { id: "pure", ad: "Pure", serit: "pure", yazi: "jetbrains", paket: "kanagawa", not: "JetBrains Mono, Kanagawa" },
  { id: "bira", ad: "Bira", serit: "bira", yazi: "cascadia", paket: "everforest", not: "Cascadia Code, Everforest" },
  { id: "ys", ad: "ys", serit: "ys", yazi: "jetbrains", paket: "rosepine", not: "JetBrains Mono, Rosé Pine" },
];

const ANAHTAR = "bordro.terminal.gorunum";
const VARSAYILAN: Gorunum = { serit: "agnoster", yazi: "plex" };
const oku = (): Gorunum => {
  try {
    const k = JSON.parse(localStorage.getItem(ANAHTAR) ?? "{}") as Partial<Gorunum>;
    return { serit: SERITLER.find((x) => x.id === k.serit)?.id ?? VARSAYILAN.serit, yazi: YAZILAR.find((x) => x.id === k.yazi)?.id ?? VARSAYILAN.yazi };
  } catch { return VARSAYILAN; }
};
let gorunum = oku();
const dinleyiciler = new Set<() => void>();
export function gorunumDegistir(d: Partial<Gorunum>): void {
  gorunum = { ...gorunum, ...d };
  try { localStorage.setItem(ANAHTAR, JSON.stringify(gorunum)); } catch { /* yalnız bu oturumda geçerli */ }
  dinleyiciler.forEach((f) => f());
}
export function hazirUygula(id: string): void {
  const h = HAZIR.find((x) => x.id === id);
  if (h) { gorunumDegistir({ serit: h.serit, yazi: h.yazi }); temaDegistir({ paket: h.paket }); }
}
export const useGorunum = (): Gorunum => useSyncExternalStore((f) => { dinleyiciler.add(f); return () => { dinleyiciler.delete(f); }; }, () => gorunum);

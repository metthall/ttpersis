/**
 * Görünüm tercihi (bu bilgisayara özel, localStorage): açık / koyu / sistem + renk teması.
 * Renkler index.css'teki formüllerle üretilir; burada yalnız tonu ve doygunluğu belirlenir.
 * Hazır tema (paket) seçilirse zemin, kart ve vurgu renklerinin tümü paketten gelir ve açık/koyu modu paket belirler.
 */
import { useSyncExternalStore } from "react";

export type TemaModu = "acik" | "koyu" | "sistem";

export interface RenkTemasi {
  id: string;
  ad: string;
  /** oklch ton açısı */
  ton: number;
  /** Açık modda ana rengin açıklığı */
  anaL: number;
  /** Ana rengin doygunluğu */
  anaC: number;
  /** Zemin, kenarlık gibi nötr renklere karışan ton miktarı (1 = olağan) */
  kroma: number;
}

/** İlk tema varsayılandır; açık modda index.css'teki :root değerlerini olduğu gibi kullanır. */
export const RENKLER: [RenkTemasi, ...RenkTemasi[]] = [
  { id: "turkuaz", ad: "Editorial (mercan)", ton: 222, anaL: 0.52, anaC: 0.095, kroma: 1 },
  { id: "okyanus", ad: "Okyanus", ton: 260, anaL: 0.5, anaC: 0.17, kroma: 1 },
  { id: "menekse", ad: "Menekşe", ton: 295, anaL: 0.5, anaC: 0.18, kroma: 1 },
  { id: "zumrut", ad: "Zümrüt", ton: 162, anaL: 0.5, anaC: 0.11, kroma: 0.8 },
  { id: "bordo", ad: "Bordo", ton: 14, anaL: 0.44, anaC: 0.15, kroma: 0.7 },
  { id: "kehribar", ad: "Kehribar", ton: 52, anaL: 0.55, anaC: 0.135, kroma: 0.7 },
  { id: "grafit", ad: "Grafit", ton: 258, anaL: 0.36, anaC: 0.025, kroma: 0.3 },
];

/** Hazır tema: tüm yüzey renkleri birlikte seçilmiş palet. */
export interface TemaPaketi {
  id: string;
  ad: string;
  koyu: boolean;
  zemin: string;
  kart: string;
  ikincil: string;
  kenar: string;
  metin: string;
  soluk: string;
  vurgu: string;
  vurguMetin: string;
  hata: string;
  uyari: string;
  basari: string;
}

const p = (id: string, ad: string, koyu: boolean, r: string): TemaPaketi => {
  const [zemin, kart, ikincil, kenar, metin, soluk, vurgu, vurguMetin, hata, uyari, basari] = r.split(" ") as [
    string, string, string, string, string, string, string, string, string, string, string,
  ];
  return { id, ad, koyu, zemin, kart, ikincil, kenar, metin, soluk, vurgu, vurguMetin, hata, uyari, basari };
};

/** Sıra: zemin kart ikincil kenarlık metin soluk-metin vurgu vurgu-üstü-metin hata uyarı başarı */
export const PAKETLER: readonly TemaPaketi[] = [
  p("editorial", "Daylight (mavi)", false, "#F7F5F0 #FFFFFF #F0EDE6 #DDD8CE #182C42 #607080 #1E5B84 #FFFFFF #DC2626 #D97706 #15803D"),
  p("terracotta", "Rose Terracotta", false, "#FAF4F2 #FFFFFF #F4EAE6 #E5D4CD #2D2220 #7C655E #B85F44 #FFFFFF #C83E37 #C97A2B #3E7B5E"),
  p("obsidian", "Warm Obsidian", true, "#12100E #1C1A17 #25221E #36312B #F2ECE4 #A1988C #D2AC67 #141210 #EF5350 #F59E0B #4ADE80"),
  p("gruvbox", "Gruvbox Dark", true, "#282828 #32302F #3C3836 #504945 #EBDBB2 #A89984 #FABD2F #1D2021 #FB4934 #FE8019 #B8BB26"),
  p("nordic", "Nordic Frost", true, "#2E3440 #3B4252 #434C5E #566177 #ECEFF4 #A5B1C2 #88C0D0 #2E3440 #E08088 #EBCB8B #A3BE8C"),
  p("catppuccin", "Catppuccin Mocha", true, "#1E1E2E #26263A #313244 #45475A #CDD6F4 #9399B2 #CBA6F7 #1E1E2E #F38BA8 #F9E2AF #A6E3A1"),
  p("slate", "Corporate Slate", true, "#0F172A #1E293B #273549 #3B4C63 #F8FAFC #94A3B8 #38BDF8 #0F172A #F87171 #FBBF24 #4ADE80"),
  p("dracula", "Dracula", true, "#282A36 #21222C #343746 #44475A #F8F8F2 #8A91B5 #BD93F9 #282A36 #FF5555 #F1FA8C #50FA7B"),
  p("latte", "Catppuccin Latte", false, "#EFF1F5 #FFFFFF #E6E9EF #CCD0DA #4C4F69 #7C7F93 #8839EF #FFFFFF #D20F39 #DF8E1D #40A02B"),
  p("tokyo", "Tokyo Night", true, "#1A1B26 #24283B #2F354D #414868 #C0CAF5 #8A93BC #7AA2F7 #16161E #F7768E #E0AF68 #9ECE6A"),
  p("solarized", "Solarized Dark", true, "#002B36 #073642 #0B4250 #2A5F6B #EEE8D5 #93A1A1 #3A9BE0 #00212B #F0655E #D9A514 #9CB000"),
  p("kanagawa", "Kanagawa", true, "#1F1F28 #2A2A37 #363646 #54546D #DCD7BA #A6A595 #7FB4CA #1F1F28 #FF5D62 #E6C384 #98BB6C"),
  p("synthwave", "SynthWave '84", true, "#262335 #2F2A45 #3B3357 #574C80 #F4EEFF #A79FCB #FF7EDB #241B2F #FE5F6B #FEDE5D #72F1B8"),
  p("everforest", "Everforest", true, "#272E33 #2E383C #374145 #4F5B58 #D3C6AA #9DA9A0 #7FBBB3 #1E2326 #E67E80 #DBBC7F #A7C080"),
  p("onedark", "One Dark", true, "#21252B #282C34 #323844 #4B5263 #D7DAE0 #969EAC #61AFEF #21252B #E8787F #E5C07B #98C379"),
  p("rosepine", "Rosé Pine", true, "#191724 #1F1D2E #26233A #524F67 #E0DEF4 #9D99BA #C4A7E7 #191724 #EB6F92 #F6C177 #9CCFD8"),
  p("nightowl", "Night Owl", true, "#011627 #0B2942 #13344F #2B4C6B #D6DEEB #8BA3B4 #82AAFF #011627 #FF6B68 #FFEB95 #22DA6E"),
  p("monokai", "Monokai", true, "#272822 #31322B #3E3D32 #5B5A4C #F8F8F2 #A8A48F #66D9EF #272822 #FF6188 #FD971F #A6E22E"),
  p("github", "GitHub Dark", true, "#0D1117 #161B22 #21262D #3D444D #E6EDF3 #9198A1 #58A6FF #0D1117 #FF7B72 #E3B341 #56D364"),
  p("githublight", "GitHub Light", false, "#FFFFFF #F6F8FA #EAEEF2 #D0D7DE #1F2328 #59636E #0969DA #FFFFFF #CF222E #9A6700 #1A7F37"),
];

/** Paketin CSS değişkenlerine karşılığı. */
function paketDegiskenleri(t: TemaPaketi): Record<string, string> {
  const yumusak = `color-mix(in srgb, ${t.vurgu} ${t.koyu ? 18 : 12}%, ${t.kart})`;
  return {
    "--background": t.zemin, "--foreground": t.metin, "--card": t.kart, "--card-foreground": t.metin,
    "--popover": t.kart, "--popover-foreground": t.metin, "--primary": t.vurgu, "--primary-foreground": t.vurguMetin,
    "--secondary": t.ikincil, "--secondary-foreground": t.metin, "--muted": t.ikincil, "--muted-foreground": t.soluk,
    "--accent": yumusak, "--accent-foreground": t.metin, "--border": t.kenar, "--input": t.kenar, "--ring": t.vurgu,
    "--sidebar": t.ikincil, "--destructive": t.hata, "--warning": t.uyari, "--success": t.basari,
    "--ed-accent": t.vurgu, "--ed-accent-hover": `color-mix(in srgb, ${t.vurgu} 88%, white)`,
    "--ed-accent-pressed": `color-mix(in srgb, ${t.vurgu} 85%, black)`, "--ed-inverse": t.vurguMetin, "--ed-inset": t.ikincil,
    "--ed-subtle": t.kenar, "--ed-accent-subtle": yumusak,
  };
}

export interface Tema {
  mod: TemaModu;
  renk: string;
  /** Hazır tema kimliği; null = mod + renk */
  paket: string | null;
}

const ANAHTAR = "bordro.tema";
const koyuSorgu = window.matchMedia("(prefers-color-scheme: dark)");
const dinleyiciler = new Set<() => void>();

function oku(): Tema {
  let kayit: Partial<Tema> = {};
  try {
    kayit = JSON.parse(localStorage.getItem(ANAHTAR) ?? "{}") as Partial<Tema>;
  } catch {
    // bozuk kayıt: varsayılana dön
  }
  return {
    mod: kayit.mod === "koyu" || kayit.mod === "sistem" ? kayit.mod : "acik",
    renk: RENKLER.find((r) => r.id === kayit.renk)?.id ?? RENKLER[0].id,
    paket: PAKETLER.find((x) => x.id === kayit.paket)?.id ?? null,
  };
}

interface Durum extends Tema {
  koyu: boolean;
}

const paketBul = (id: string | null) => PAKETLER.find((x) => x.id === id);

const hesapla = (t: Tema): Durum => ({ ...t, koyu: paketBul(t.paket)?.koyu ?? (t.mod === "koyu" || (t.mod === "sistem" && koyuSorgu.matches)) });

let durum = hesapla(oku());

function uygula() {
  const kok = document.documentElement;
  const renk = RENKLER.find((r) => r.id === durum.renk) ?? RENKLER[0];
  kok.classList.toggle("dark", durum.koyu);
  const paket = paketBul(durum.paket);
  if (renk === RENKLER[0] || paket) delete kok.dataset.renk;
  else kok.dataset.renk = renk.id;
  if (paket) kok.dataset.paket = paket.id;
  else delete kok.dataset.paket;
  kok.style.colorScheme = paket ? (paket.koyu ? "dark" : "light") : "";
  for (const ad of Object.keys(paketDegiskenleri(PAKETLER[0]!))) kok.style.removeProperty(ad);
  if (paket) for (const [ad, deger] of Object.entries(paketDegiskenleri(paket))) kok.style.setProperty(ad, deger);
  kok.style.setProperty("--ton", String(renk.ton));
  kok.style.setProperty("--ana-l", String(renk.anaL));
  kok.style.setProperty("--ana-c", String(renk.anaC));
  kok.style.setProperty("--kroma", String(renk.kroma));
}

function yenile(t: Tema) {
  durum = hesapla(t);
  uygula();
  dinleyiciler.forEach((d) => d());
}

/** Pencere başlığı ve sistem pencereleri de aynı modda olsun */
const pencereyeBildir = () => {
  const paket = paketBul(durum.paket);
  const mod: TemaModu = paket ? (paket.koyu ? "koyu" : "acik") : durum.mod;
  void window.api["uygulama:temaModu"](mod).catch(() => undefined);
};

/** Mod ya da renk seçmek hazır temadan çıkar. */
export function temaDegistir(degisiklik: Partial<Tema>) {
  const t: Tema = {
    mod: durum.mod, renk: durum.renk,
    paket: degisiklik.mod || degisiklik.renk ? null : durum.paket,
    ...degisiklik,
  };
  localStorage.setItem(ANAHTAR, JSON.stringify(t));
  yenile(t);
  pencereyeBildir();
}

/** İlk çizimden önce çağrılır (açılışta renk sıçraması olmasın). */
export function temaBaslat() {
  uygula();
  pencereyeBildir();
  koyuSorgu.addEventListener("change", () => yenile({ mod: durum.mod, renk: durum.renk, paket: durum.paket }));
  // Başka pencerede (ör. Persis AI ↔ TT Persis) tema değişince bu pencere de anında uyum sağlar.
  window.addEventListener("storage", (e) => {
    if (e.key === ANAHTAR) yenile(oku());
  });
}

export function useTema(): Durum {
  return useSyncExternalStore(
    (d) => {
      dinleyiciler.add(d);
      return () => dinleyiciler.delete(d);
    },
    () => durum,
  );
}

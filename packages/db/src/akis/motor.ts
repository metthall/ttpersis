/** Akışın saf (veritabanına ve saate dokunmayan) adımları: koşul, dal, süzme, dönüştürme; çizimdeki yollar ve sıra. */
import Decimal from "decimal.js";
import { doldur, formulHesapla, gosterDeger, sayiOku, sayiYaz } from "./formul.js";
import type { AkisCizimi, AkisDugum, Deger, Kosullar, KosulSatiri, Oge } from "./tipler.js";

const buyuk = (s: string) => s.trim().toLocaleUpperCase("tr");
/** "05.12.2026" yazılmışsa ISO'ya çevrilir; tarih karşılaştırması iki yazımla da çalışır. */
const isoTarih = (s: string) => { const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s.trim()); return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : s; };

export function satirTutar(k: KosulSatiri, oge: Oge): boolean {
  const ham = Object.hasOwn(oge, k.alan) ? oge[k.alan]! : null;
  const sol = ham === null ? "" : typeof ham === "boolean" ? (ham ? "EVET" : "HAYIR") : String(ham).trim();
  if (k.op === "boş") return sol === "";
  if (k.op === "dolu") return sol !== "";
  // Değer başka bir alan olabilir: {kidemYili}
  const alan = /^\s*\{([\p{L}_][\p{L}\d_]*)\}\s*$/u.exec(k.deger)?.[1];
  const sag = isoTarih(alan === undefined ? k.deger : String(oge[alan] ?? "")).trim();
  if (k.op === "içerir" || k.op === "içermez") { const v = buyuk(sol).includes(buyuk(sag)); return k.op === "içerir" ? v : !v; }
  if (k.op === "ile başlar") return buyuk(sol).startsWith(buyuk(sag));
  const esit = (b: string): boolean => { const x = sayiOku(ham), y = sayiOku(b, alan === undefined); return x && y ? x.eq(y) : buyuk(sol) === buyuk(b); };
  if (k.op === "şunlardan biri") return sag.split(/[;\n]|,(?!\d)/).some((x) => x.trim() !== "" && esit(x.trim()));
  if (k.op === "=") return esit(sag);
  if (k.op === "≠") return !esit(sag);
  if (sol === "" || sag === "") return false;
  const x = sayiOku(ham), y = sayiOku(sag, alan === undefined);
  // Sayı ile sayı olmayan karşılaştırılamaz; tarih ve dönem metin olarak sıralanır.
  if (!!x !== !!y) return false;
  const c = x && y ? x.cmp(y) : buyuk(sol).localeCompare(buyuk(sag), "tr");
  return k.op === ">" ? c > 0 : k.op === "≥" ? c >= 0 : k.op === "<" ? c < 0 : c <= 0;
}
export const kosulTutar = (k: Kosullar | undefined, oge: Oge): boolean => {
  const l = k?.satirlar ?? [];
  return l.length > 0 && (k!.bagla === "veya" ? l.some((x) => satirTutar(x, oge)) : l.every((x) => satirTutar(x, oge)));
};

export type Cikanlar = Record<string, Oge[]>;
export interface Toplam { alan: string; islem: "toplam" | "ortalama" | "enAz" | "enCok" | "dolu"; ad: string }
export interface FormulAlani { ad: string; tip: string; formul: string }
export interface DalAyari { ad: string; kosullar: Kosullar }

const kimlik = (o: Oge) => (o._id === undefined ? undefined : String(o._id));
/** Aynı kayıt aynı adıma iki yoldan gelirse bir kez işlenir (sonraki yolun alanları eklenir). */
export function ogeleriBirlestir(listeler: readonly Oge[][]): Oge[] {
  const s = new Map<string, Oge>(), sira: Oge[] = [];
  for (const o of listeler.flat()) {
    const id = kimlik(o), eski = id === undefined ? undefined : s.get(id);
    if (eski) { Object.assign(eski, o); continue; }
    const y = { ...o };
    if (id !== undefined) s.set(id, y);
    sira.push(y);
  }
  return sira;
}

/** Saf düğümü çalıştırır; tanımadığı tür için null döner. Kayda bağlı hata `kayitHatasi` ile bildirilir. */
export function safCalistir(d: AkisDugum, ogeler: Oge[], bugun: string, kayitHatasi: (o: Oge, mesaj: string) => void): Cikanlar | null {
  const a = d.data.ayar;
  switch (d.data.tur) {
    case "kosul": return { evet: ogeler.filter((o) => kosulTutar(a.kosullar as Kosullar, o)), hayir: ogeler.filter((o) => !kosulTutar(a.kosullar as Kosullar, o)) };
    case "filtre": return { cikis: ogeler.filter((o) => kosulTutar(a.kosullar as Kosullar, o)) };
    case "dal": {
      const dallar = (a.dallar ?? []) as DalAyari[], c: Cikanlar = Object.fromEntries([...dallar.map((_, i) => [`d${i}`, []]), ["diger", []]]);
      for (const o of ogeler) { const i = dallar.findIndex((x) => kosulTutar(x.kosullar, o)); c[i < 0 ? "diger" : `d${i}`]!.push(o); }
      return c;
    }
    case "birlestir": return { cikis: ogeler };
    case "hesapla": {
      const l: Oge[] = [];
      for (const o of ogeler) {
        const y = { ...o };
        try { for (const f of (a.alanlar ?? []) as FormulAlani[]) { const v = formulHesapla(f.formul, y, bugun), s = f.tip === "para" ? sayiOku(v) : null; y[f.ad] = s ? s.toFixed(2, Decimal.ROUND_HALF_UP) : v; } l.push(y); }
        catch (e) { kayitHatasi(o, (e as Error).message); }
      }
      return { cikis: l };
    }
    case "sinirla": return { cikis: ogeler.slice(0, Math.max(0, Math.round(Number(a.adet ?? 10)))) };
    case "tekille": { const g = new Set<string>(); return { cikis: ogeler.filter((o) => { const k = JSON.stringify(((a.alanlar ?? []) as string[]).map((x) => o[x] ?? null)); return g.has(k) ? false : (g.add(k), true); }) }; }
    case "sirala": {
      const ad = String(a.alan), yon = a.yon === "azalan" ? -1 : 1;
      return { cikis: [...ogeler].sort((x, y) => {
        const p = x[ad] ?? "", q = y[ad] ?? "";
        if (p === "" || q === "") return p === q ? 0 : p === "" ? 1 : -1; // boşlar hep sonda
        const m = sayiOku(p), n = sayiOku(q);
        return yon * (m && n ? m.cmp(n) : String(p).localeCompare(String(q), "tr"));
      }) };
    }
    case "liste": {
      if (!ogeler.length) return { cikis: [] };
      const enCok = Math.max(1, Math.round(Number(a.enCok ?? 100))), satirlar = ogeler.slice(0, enCok).map((o) => doldur(String(a.satir ?? ""), o));
      if (ogeler.length > enCok) satirlar.push(`… ve ${ogeler.length - enCok} kayıt daha`);
      return { cikis: [{ ...ortakAlanlar(ogeler), liste: satirlar.join("\n"), kayitSayisi: ogeler.length }] };
    }
    case "ozetle": {
      if (!ogeler.length) return { cikis: [] };
      const grup = (a.grup ?? []) as string[], gruplar = new Map<string, Oge[]>();
      for (const o of ogeler) { const k = JSON.stringify(grup.map((g) => o[g] ?? null)); gruplar.set(k, [...(gruplar.get(k) ?? []), o]); }
      return { cikis: [...gruplar.values()].map((l) => {
        const y: Oge = { ...ortakAlanlar(l), kayitSayisi: l.length };
        for (const t of (a.toplamlar ?? []) as Toplam[]) y[t.ad] = topla(t, l);
        return y;
      }) };
    }
    default: return null;
  }
}
/** Gruptaki bütün kayıtlarda aynı olan alanlar korunur (ör. firma, dönem); iç alanlar düşer. */
export function ortakAlanlar(l: Oge[]): Oge {
  return Object.fromEntries(Object.entries(l[0]!).filter(([k, v]) => (!k.startsWith("_") || k === "_tarih") && l.every((o) => o[k] === v)));
}
function topla(t: Toplam, l: Oge[]): Deger {
  if (t.islem === "dolu") return l.filter((o) => o[t.alan] !== undefined && o[t.alan] !== null && o[t.alan] !== "").length;
  const sayilar = l.map((o) => sayiOku(o[t.alan])), dolu = sayilar.filter((x): x is Decimal => x !== null);
  if (!dolu.length) {
    const m = l.map((o) => o[t.alan]).filter((x): x is string => typeof x === "string" && x !== "").sort();
    return t.islem === "enAz" ? m[0] ?? null : t.islem === "enCok" ? m[m.length - 1] ?? null : t.islem === "toplam" ? 0 : null;
  }
  if (t.islem === "enAz") return sayiYaz(Decimal.min(...dolu));
  if (t.islem === "enCok") return sayiYaz(Decimal.max(...dolu));
  const top = dolu.reduce((x, y) => x.plus(y), new Decimal(0));
  return sayiYaz(t.islem === "toplam" ? top : top.div(dolu.length).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
}

/** Topolojik sıra (küçük = önce). Döngü varsa null. */
export function siralama(c: AkisCizimi): Map<string, number> | null {
  const giren = new Map(c.nodes.map((n) => [n.id, 0]));
  for (const e of c.edges) if (giren.has(e.target) && giren.has(e.source)) giren.set(e.target, giren.get(e.target)! + 1);
  const hazir = c.nodes.filter((n) => !giren.get(n.id)).map((n) => n.id), sira = new Map<string, number>();
  while (hazir.length) {
    const id = hazir.shift()!;
    sira.set(id, sira.size);
    for (const e of c.edges) if (e.source === id && giren.has(e.target)) { const k = giren.get(e.target)! - 1; giren.set(e.target, k); if (!k) hazir.push(e.target); }
  }
  return sira.size === c.nodes.length ? sira : null;
}
/** Düğüme (dolaylı da olsa) ulaşan düğümler. */
export function oncekiler(c: AkisCizimi, id: string): Set<string> {
  const s = new Set<string>(), k = [id];
  while (k.length) { const x = k.pop()!; for (const e of c.edges) if (e.target === x && !s.has(e.source)) { s.add(e.source); k.push(e.source); } }
  return s;
}
export const cikisKodu = (h: string | null | undefined) => h || "cikis";
export const gorunenAlanlar = (o: Oge): Array<[string, string]> => Object.entries(o).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, gosterDeger(v)]);

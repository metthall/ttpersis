/**
 * Seçili tablo aralığı için görsel editör: ortada canlı tuval, sağda ayar paneli (hazır stiller, renk, kart, tablo, metin, boyut).
 * Çıktı HTML + satır içi CSS → SVG foreignObject → canvas → PNG (panoya / dosyaya). Yalnız satır içi stil kullanıldığı için
 * kopyalanan görüntü tuvalle aynıdır. Ayarlar localStorage'da hatırlanır.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ChevronDown, Download, ImageDown, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface GorselVerisi {
  basliklar: string[];
  satirlar: string[][];
}

type Mod = "acik" | "koyu";
type ZeminTuru = "duz" | "gradyan" | "seffaf" | "kartla";
type BaslikStili = "dolu" | "ton" | "cizgi" | "yalin";
type HucreCizgi = "yatay" | "izgara" | "yok";
type Yogunluk = "sik" | "normal" | "ferah";

interface Ayar {
  mod: Mod;
  vurgu: string; // "uygulama" veya #rrggbb
  zemin: ZeminTuru;
  kartYaricap: number; // 0-28
  kartBosluk: number; // 0-32 (kart içi dolgu)
  disBosluk: number; // 0-60 (tuval kenar boşluğu)
  golge: number; // 0-100
  kenarKalinlik: number; // 0-4
  kenarRengi: "cizgi" | "vurgu";
  ustBant: boolean;
  baslikStili: BaslikStili;
  hucreCizgi: HucreCizgi;
  zebra: boolean;
  yogunluk: Yogunluk;
  yaziBoyutu: number; // 11-18
  sayiKalin: boolean;
  baslikGoster: boolean;
  altBilgiGoster: boolean;
  baslik: string;
  altBaslik: string;
  olcek: number; // 30-150
}

const VARSAYILAN: Ayar = {
  mod: "acik", vurgu: "uygulama", zemin: "duz", kartYaricap: 14, kartBosluk: 18, disBosluk: 26, golge: 35, kenarKalinlik: 1, kenarRengi: "cizgi",
  ustBant: false, baslikStili: "ton", hucreCizgi: "yatay", zebra: true, yogunluk: "normal", yaziBoyutu: 13, sayiKalin: true,
  baslikGoster: true, altBilgiGoster: true, baslik: "", altBaslik: "", olcek: 70,
};

const ONAYARLAR: { ad: string; ayar: Partial<Ayar> }[] = [
  { ad: "Modern kart", ayar: { zemin: "duz", kartYaricap: 14, golge: 35, kenarKalinlik: 1, kenarRengi: "cizgi", ustBant: false, baslikStili: "ton", hucreCizgi: "yatay", zebra: true, yogunluk: "normal" } },
  { ad: "Kurumsal", ayar: { zemin: "kartla", kartYaricap: 6, golge: 0, kenarKalinlik: 1, kenarRengi: "cizgi", ustBant: false, baslikStili: "dolu", hucreCizgi: "yatay", zebra: true, yogunluk: "normal" } },
  { ad: "Yükselen", ayar: { zemin: "duz", kartYaricap: 18, golge: 75, kenarKalinlik: 0, kenarRengi: "cizgi", ustBant: true, baslikStili: "dolu", hucreCizgi: "yatay", zebra: false, yogunluk: "ferah", kartBosluk: 20 } },
  { ad: "Izgara", ayar: { zemin: "kartla", kartYaricap: 4, golge: 0, kenarKalinlik: 1, kenarRengi: "cizgi", ustBant: false, baslikStili: "ton", hucreCizgi: "izgara", zebra: false, yogunluk: "sik", kartBosluk: 10 } },
  { ad: "Minimal", ayar: { zemin: "kartla", kartYaricap: 0, golge: 0, kenarKalinlik: 0, kenarRengi: "cizgi", ustBant: false, baslikStili: "cizgi", hucreCizgi: "yatay", zebra: false, yogunluk: "normal", kartBosluk: 4, disBosluk: 18 } },
  { ad: "Cam", ayar: { zemin: "gradyan", kartYaricap: 20, golge: 55, kenarKalinlik: 1, kenarRengi: "vurgu", ustBant: false, baslikStili: "ton", hucreCizgi: "yatay", zebra: false, yogunluk: "ferah", kartBosluk: 22, disBosluk: 34 } },
  { ad: "Vurgulu", ayar: { zemin: "duz", kartYaricap: 10, golge: 20, kenarKalinlik: 2, kenarRengi: "vurgu", ustBant: false, baslikStili: "dolu", hucreCizgi: "izgara", zebra: true, yogunluk: "normal" } },
  { ad: "Şeffaf", ayar: { zemin: "seffaf", kartYaricap: 12, golge: 25, kenarKalinlik: 1, kenarRengi: "cizgi", ustBant: false, baslikStili: "ton", hucreCizgi: "yatay", zebra: true, yogunluk: "normal", disBosluk: 8 } },
];

const RENK_LISTESI = ["uygulama", "#0369a1", "#047857", "#be185d", "#6d28d9", "#b45309", "#dc2626", "#334155", "#0f766e", "#c2410c"];

/* ---------- renk yardımcıları ---------- */
const sayilar = (c: string): number[] => c.match(/\d+(\.\d+)?/g)?.map(Number) ?? [0, 0, 0];
const hex = (c: number[]) => "#" + [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
const rgbDizi = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const karistir = (a: string, b: string, t: number) => { const x = rgbDizi(a), y = rgbDizi(b); return hex(x.map((v, i) => v * (1 - t) + (y[i] ?? 0) * t)); };
const rgba = (h: string, a: number) => { const [r, g, b] = rgbDizi(h); return `rgba(${r},${g},${b},${a})`; };
function renkCoz(css: string): string {
  const tuval = document.createElement("canvas");
  tuval.width = tuval.height = 1;
  const g = tuval.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#000";
  g.fillStyle = css;
  g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return hex([d[0] ?? 0, d[1] ?? 0, d[2] ?? 0]);
}
const uygulamaVurgusu = () => {
  const el = document.createElement("span");
  el.style.color = "var(--primary, #1e3a8a)";
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return renkCoz(c);
};
const vurguHex = (v: string) => (v === "uygulama" ? uygulamaVurgusu() : v);

interface Palet { zemin: string; kart: string; yazi: string; soluk: string; vurgu: string; vurguYazi: string; cizgi: string; zebra: string; ton: string }
function palet(a: Ayar): Palet {
  const acik = a.mod === "acik";
  const v = vurguHex(a.vurgu);
  const vurgu = acik ? v : karistir(v, "#ffffff", 0.3);
  const kart = acik ? "#ffffff" : "#131a2b";
  return {
    zemin: acik ? karistir("#f3f5f9", vurgu, 0.07) : karistir("#0a0f1c", vurgu, 0.09),
    kart, yazi: acik ? "#0f172a" : "#e8eefb", soluk: acik ? "#64748b" : "#93a4c3", vurgu,
    vurguYazi: acik ? "#ffffff" : "#071018",
    cizgi: acik ? karistir("#e2e8f0", vurgu, 0.1) : karistir("#243049", vurgu, 0.12),
    zebra: acik ? karistir("#ffffff", vurgu, 0.05) : karistir(kart, vurgu, 0.08),
    ton: karistir(kart, vurgu, acik ? 0.13 : 0.22),
  };
}

/* ---------- HTML üretimi ---------- */
const BOS = (m: string) => { const t = m.trim(); return t === "" || t === "-" || t === "—"; };
/** "1.234,50 ₺", "%12", "1234.5" gibi görünen metni sayıya çevirir; sayı değilse null (TC/IBAN gibi uzun rakam dizileri sayı sayılmaz). */
function sayiCoz(m: string): number | null {
  const t = m.replace(/\s|₺|%|TL/gi, "").replace("−", "-");
  if (!t || /^\d{9,}$/.test(t)) return null;
  if (/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^-?\d+\.\d+$/.test(t)) return Number(t);
  return null;
}
const sayiYaz = (n: number, ondalik: boolean) => n.toLocaleString("tr-TR", { minimumFractionDigits: ondalik ? 2 : 0, maximumFractionDigits: 2 });

/* ---------- özet satırı ---------- */
type Islem = "yok" | "toplam" | "ortalama" | "say" | "min" | "max";
const ISLEM_AD: Record<Exclude<Islem, "yok">, string> = { toplam: "Toplam", ortalama: "Ortalama", say: "Say", min: "En küçük", max: "En büyük" };
interface OzetHucre { etiket: string; deger: string }

function ozetHesapla(deg: string[], islem: Islem, boslariDahil: boolean): string | null {
  if (islem === "yok") return null;
  const dolu = deg.filter((x) => !BOS(x));
  if (islem === "say") return String(dolu.length);
  const sayilar = dolu.map(sayiCoz).filter((n): n is number => n !== null);
  if (!sayilar.length) return "—";
  const ekHam = dolu.map((x) => /(₺|TL|%)\s*$/i.exec(x.trim())?.[1]).find(Boolean);
  const ek = ekHam ? (ekHam === "%" ? "%" : ` ${ekHam}`) : "";
  const toplam = sayilar.reduce((x, y) => x + y, 0);
  const n = islem === "toplam" ? toplam
    : islem === "ortalama" ? toplam / (boslariDahil ? deg.length : sayilar.length)
    : islem === "min" ? Math.min(...sayilar) : Math.max(...sayilar);
  return sayiYaz(n, !(sayilar.every(Number.isInteger) && islem !== "ortalama")) + ek;
}

/* ---------- hesaplanmış sütun (+ − * / ve parantez; sütunlar [Ad] ile) ---------- */
type Dugum = { t: "s"; v: number } | { t: "c"; i: number } | { t: "i"; o: string; a: Dugum; b: Dugum } | { t: "n"; a: Dugum };
function formulKur(f: string, adlar: string[]): Dugum | string {
  const norm = adlar.map((x) => x.trim().toLowerCase());
  let p = 0;
  const hata = (m: string): never => { throw new Error(m); };
  const bosluk = () => { while (p < f.length && /\s/.test(f[p]!)) p++; };
  const birim = (): Dugum => {
    bosluk();
    const c = f[p];
    if (c === undefined) return hata("Formül eksik");
    if (c === "-") { p++; return { t: "n", a: birim() }; }
    if (c === "+") { p++; return birim(); }
    if (c === "(") { p++; const d = ifade(); bosluk(); if (f[p] !== ")") return hata("')' eksik"); p++; return d; }
    if (c === "[" || c === "{") {
      const kapat = c === "[" ? "]" : "}";
      const son = f.indexOf(kapat, p);
      if (son < 0) return hata(`'${kapat}' eksik`);
      const ham = f.slice(p + 1, son).trim();
      p = son + 1;
      const i = norm.indexOf(ham.toLowerCase());
      if (i < 0) return hata(`Sütun bulunamadı: ${ham}`);
      return { t: "c", i };
    }
    const m = /^\d+(?:[.,]\d+)?/.exec(f.slice(p));
    if (m) { p += m[0].length; return { t: "s", v: Number(m[0].replace(",", ".")) }; }
    return hata(`Anlaşılmayan karakter: ${c}`);
  };
  const terim = (): Dugum => {
    let sol = birim();
    for (;;) {
      bosluk();
      const c = f[p];
      if (c === "*" || c === "/" || c === "×" || c === "÷") { p++; sol = { t: "i", o: c === "×" ? "*" : c === "÷" ? "/" : c, a: sol, b: birim() }; } else return sol;
    }
  };
  const ifade = (): Dugum => {
    let sol = terim();
    for (;;) {
      bosluk();
      const c = f[p];
      if (c === "+" || c === "-") { p++; sol = { t: "i", o: c, a: sol, b: terim() }; } else return sol;
    }
  };
  try {
    if (!f.trim()) return "Formül boş";
    const d = ifade();
    bosluk();
    if (p < f.length) return hata(`Anlaşılmayan: ${f.slice(p, p + 8)}`);
    return d;
  } catch (e) {
    return e instanceof Error ? e.message : "Formül hatalı";
  }
}
function formulDegerle(d: Dugum, satir: string[]): number {
  switch (d.t) {
    case "s": return d.v;
    case "c": {
      const h = satir[d.i] ?? "";
      if (BOS(h)) return 0;
      const n = sayiCoz(h);
      if (n === null) throw new Error("metin");
      return n;
    }
    case "n": return -formulDegerle(d.a, satir);
    case "i": {
      const x = formulDegerle(d.a, satir), y = formulDegerle(d.b, satir);
      if (d.o === "+") return x + y;
      if (d.o === "-") return x - y;
      if (d.o === "*") return x * y;
      if (y === 0) throw new Error("sıfıra bölme");
      return x / y;
    }
  }
}
interface Hesap { ad: string; formul: string }
function hesapSutunlariEkle(v: GorselVerisi, hesaplar: Hesap[]): { v: GorselVerisi; hatalar: (string | null)[] } {
  const basliklar = [...v.basliklar];
  let satirlar = v.satirlar.map((r) => [...r]);
  const hatalar: (string | null)[] = [];
  hesaplar.forEach((h, k) => {
    const d = formulKur(h.formul, basliklar);
    if (typeof d === "string") { hatalar.push(h.formul.trim() ? d : null); return; }
    const sonuc = satirlar.map((r) => { try { const n = formulDegerle(d, r); return Number.isFinite(n) ? n : null; } catch { return null; } });
    const tam = sonuc.every((n) => n === null || Number.isInteger(n));
    basliklar.push(h.ad.trim() || `Hesap ${k + 1}`);
    satirlar = satirlar.map((r, i) => [...r, sonuc[i] == null ? "#HATA" : sayiYaz(sonuc[i]!, !tam)]);
    hatalar.push(sonuc.some((n) => n === null) ? "Bazı satırlarda hesaplanamadı (metin ya da sıfıra bölme)" : null);
  });
  return { v: { basliklar, satirlar }, hatalar };
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = "'Segoe UI', 'Inter', system-ui, -apple-system, Arial, sans-serif";
const SATIR_SINIRI = 60;
const DIKEY = { sik: 5, normal: 9, ferah: 14 } as const;

function gorselHtml(v: GorselVerisi, a: Ayar, kucuk = false, ozet?: (OzetHucre | null)[]): string {
  const t = palet(a);
  const kes = !kucuk && v.satirlar.length > SATIR_SINIRI;
  const satirlar = kes ? v.satirlar.slice(0, SATIR_SINIRI) : v.satirlar;
  const sag = v.basliklar.map((_, c) => {
    const dolu = v.satirlar.map((r) => (r[c] ?? "").trim()).filter(Boolean);
    return dolu.length > 0 && dolu.every((x) => sayiCoz(x) !== null);
  });
  const son = v.basliklar.length - 1;
  const ic = Math.max(0, a.kartYaricap - 6);
  const golge = a.golge <= 0 ? "none"
    : `0 ${Math.round(1 + a.golge / 25)}px ${Math.round(2 + a.golge / 12)}px ${rgba("#000000", (a.mod === "acik" ? 0.05 : 0.25) + a.golge / 900)}, 0 ${Math.round(4 + a.golge / 6)}px ${Math.round(12 + a.golge * 0.6)}px ${rgba(a.mod === "acik" ? "#0f172a" : "#000000", (a.mod === "acik" ? 0.06 : 0.3) + a.golge / 420)}`;
  const kenar = a.kenarKalinlik <= 0 ? "none" : `${a.kenarKalinlik}px solid ${a.kenarRengi === "vurgu" ? t.vurgu : t.cizgi}`;
  const kartGlass = a.zemin === "gradyan";
  const kartZemin = kartGlass ? (a.mod === "acik" ? "rgba(255,255,255,.74)" : "rgba(19,26,43,.74)") : t.kart;
  const tuvalZemin =
    a.zemin === "seffaf" ? "transparent"
    : a.zemin === "kartla" ? kartZemin
    : a.zemin === "gradyan" ? `radial-gradient(circle at 10% 6%, ${karistir(t.zemin, t.vurgu, 0.3)} 0, transparent 55%), radial-gradient(circle at 94% 94%, ${karistir(t.zemin, t.vurgu, 0.22)} 0, transparent 52%), ${t.zemin}`
    : t.zemin;
  const dikey = DIKEY[a.yogunluk];
  const yazi = a.yaziBoyutu;

  const th = v.basliklar.map((b, c) => {
    let s = `padding:${dikey + 1}px 14px;text-align:${sag[c] ? "right" : "left"};font-size:${Math.max(9, yazi - 2)}px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;white-space:nowrap;`;
    if (a.baslikStili === "dolu") s += `background:${t.vurgu};color:${t.vurguYazi};${c === 0 ? `border-top-left-radius:${ic}px;` : ""}${c === son ? `border-top-right-radius:${ic}px;` : ""}`;
    else if (a.baslikStili === "ton") s += `background:${t.ton};color:${t.vurgu};${c === 0 ? `border-top-left-radius:${Math.min(ic, 10)}px;` : ""}${c === son ? `border-top-right-radius:${Math.min(ic, 10)}px;` : ""}`;
    else if (a.baslikStili === "cizgi") s += `color:${t.vurgu};border-bottom:2px solid ${t.vurgu};`;
    else s += `color:${t.soluk};`;
    if (a.hucreCizgi === "izgara") s += `border:1px solid ${t.cizgi};`;
    return `<th style="${s}">${esc(b)}</th>`;
  }).join("");

  const tr = satirlar.map((r, i) => {
    const td = v.basliklar.map((_, c) => {
      let s = `padding:${dikey}px 14px;font-size:${yazi}px;white-space:nowrap;text-align:${sag[c] ? "right" : "left"};color:${t.yazi};`;
      if (sag[c]) s += `font-variant-numeric:tabular-nums;${a.sayiKalin ? "font-weight:600;" : ""}`;
      if (a.hucreCizgi === "izgara") s += `border:1px solid ${t.cizgi};`;
      else if (a.hucreCizgi === "yatay") s += `border-bottom:1px solid ${t.cizgi};`;
      return `<td style="${s}">${esc(r[c] ?? "")}</td>`;
    }).join("");
    return `<tr style="background:${a.zebra && i % 2 === 1 ? t.zebra : "transparent"};">${td}</tr>`;
  }).join("");

  const tfoot = ozet && ozet.some(Boolean)
    ? `<tfoot><tr>${v.basliklar.map((_, c) => {
        const o = ozet[c];
        let st = `padding:${dikey + 1}px 14px;text-align:${sag[c] ? "right" : "left"};white-space:nowrap;background:${t.ton};color:${t.yazi};`;
        st += a.hucreCizgi === "izgara" ? `border:1px solid ${t.cizgi};border-top:2px solid ${t.vurgu};` : `border-top:2px solid ${t.vurgu};`;
        if (c === 0) st += `border-bottom-left-radius:${Math.min(ic, 10)}px;`;
        if (c === son) st += `border-bottom-right-radius:${Math.min(ic, 10)}px;`;
        const ic2 = o ? `<div style="font-size:${Math.max(8, yazi - 4)}px;letter-spacing:.05em;text-transform:uppercase;font-weight:600;color:${t.soluk};">${esc(o.etiket)}</div><div style="font-size:${yazi}px;font-weight:700;font-variant-numeric:tabular-nums;">${esc(o.deger)}</div>` : "";
        return `<td style="${st}">${ic2}</td>`;
      }).join("")}</tr></tfoot>`
    : "";
  const tarih = new Date().toLocaleDateString("tr-TR", { day: "2-digit", month: "long", year: "numeric" });
  const bant = a.ustBant ? `<div style="height:6px;background:${t.vurgu};margin:-${a.kartBosluk}px -${a.kartBosluk}px ${Math.round(a.kartBosluk * 0.8)}px;border-radius:${a.kartYaricap}px ${a.kartYaricap}px 0 0;"></div>` : "";
  const baslikBlok = a.baslikGoster
    ? `<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:28px;margin:0 2px 12px;"><div><div style="font-size:${yazi + 6}px;font-weight:700;color:${t.yazi};letter-spacing:-.01em;">${esc(a.baslik || "Seçili Alan")}</div>${a.altBaslik ? `<div style="font-size:${Math.max(10, yazi - 1)}px;color:${t.soluk};margin-top:2px;">${esc(a.altBaslik)}</div>` : ""}</div><div style="width:36px;height:5px;border-radius:3px;background:${t.vurgu};margin-bottom:6px;"></div></div>`
    : "";
  const altBilgi = a.altBilgiGoster
    ? `<div style="display:flex;justify-content:space-between;gap:28px;margin:10px 2px 2px;font-size:${Math.max(9, yazi - 2)}px;color:${t.soluk};"><span>${v.satirlar.length} satır · ${v.basliklar.length} sütun${kes ? ` (ilk ${SATIR_SINIRI} satır gösterildi)` : ""}</span><span>${tarih}</span></div>`
    : "";
  return `<div style="display:inline-block;padding:${a.disBosluk}px;background:${tuvalZemin};font-family:${FONT};">
<div style="background:${a.zemin === "kartla" ? "transparent" : kartZemin};border-radius:${a.kartYaricap}px;padding:${a.kartBosluk}px;box-shadow:${a.zemin === "kartla" ? "none" : golge};border:${a.zemin === "kartla" && a.kenarKalinlik > 0 ? kenar : a.zemin === "kartla" ? "none" : kenar};">
${bant}${baslikBlok}<table style="border-collapse:${a.hucreCizgi === "izgara" ? "collapse" : "separate"};border-spacing:0;"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody>${tfoot}</table>${altBilgi}
</div></div>`;
}

async function pngBlob(html: string, genislik: number, yukseklik: number, olcek: number): Promise<Blob> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${genislik}" height="${yukseklik}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${html}</div></foreignObject></svg>`;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const tuval = document.createElement("canvas");
  tuval.width = Math.max(1, Math.round(genislik * olcek));
  tuval.height = Math.max(1, Math.round(yukseklik * olcek));
  const g = tuval.getContext("2d")!;
  g.scale(olcek, olcek);
  g.drawImage(img, 0, 0, genislik, yukseklik);
  return await new Promise<Blob>((ok, hata) => tuval.toBlob((b) => (b ? ok(b) : hata(new Error("Görsel oluşturulamadı"))), "image/png"));
}

/* ---------- panel bileşenleri ---------- */
function Bolum({ ad, acik = true, children }: { ad: string; acik?: boolean; children: ReactNode }) {
  const [a, setA] = useState(acik);
  return (
    <section className="border-b py-2">
      <button type="button" onClick={() => setA(!a)} className="flex w-full items-center justify-between py-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {ad}<ChevronDown className={cn("size-3.5 transition-transform", !a && "-rotate-90")} />
      </button>
      {a && <div className="mt-1.5 flex flex-col gap-2.5">{children}</div>}
    </section>
  );
}
function Satir({ ad, deger, children }: { ad: string; deger?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">{ad}</span>{deger && <span className="tabular font-medium">{deger}</span>}</div>
      {children}
    </div>
  );
}
function Kaydirici({ ad, min, max, deger, birim = "", set }: { ad: string; min: number; max: number; deger: number; birim?: string; set: (n: number) => void }) {
  return (
    <Satir ad={ad} deger={`${deger}${birim}`}>
      <input type="range" min={min} max={max} value={deger} onChange={(e) => set(Number(e.target.value))} className="w-full accent-[var(--primary)]" aria-label={ad} />
    </Satir>
  );
}
function Parca<T extends string>({ deger, secenekler, set }: { deger: T; secenekler: [T, string][]; set: (v: T) => void }) {
  return (
    <div className="flex gap-0.5 rounded-lg bg-muted p-0.5">
      {secenekler.map(([k, ad]) => (
        <button key={k} type="button" onClick={() => set(k)} className={cn("h-7 flex-1 rounded-md px-1.5 text-[11px] transition-colors", deger === k ? "bg-card font-semibold text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}>{ad}</button>
      ))}
    </div>
  );
}
function Anahtar({ ad, deger, set }: { ad: string; deger: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => set(!deger)} className="flex items-center justify-between text-xs">
      <span>{ad}</span>
      <span className={cn("relative h-4.5 w-8 rounded-full transition-colors", deger ? "bg-primary" : "bg-muted-foreground/30")}>
        <span className={cn("absolute top-0.5 size-3.5 rounded-full bg-white shadow transition-all", deger ? "left-[17px]" : "left-0.5")} />
      </span>
    </button>
  );
}

const ANAHTAR = "bordro.gorsel.v2";
const oku = (): Ayar => {
  try { return { ...VARSAYILAN, ...(JSON.parse(localStorage.getItem(ANAHTAR) ?? "{}") as Partial<Ayar>), baslik: "", altBaslik: "" }; } catch { return VARSAYILAN; }
};

export function GorselKopya({ veri, kapat }: { veri: GorselVerisi; kapat: () => void }) {
  const [a, setA] = useState<Ayar>(oku);
  const [mesgul, setMesgul] = useState(false);
  const olcum = useRef<HTMLDivElement>(null);
  const [hesaplar, setHesaplar] = useState<Hesap[]>([]);
  const [islemler, setIslemler] = useState<Record<number, Islem>>({});
  const [ortBoslariSayma, setOrtBoslariSayma] = useState(true);
  const [odak, setOdak] = useState(0);
  const tum = useMemo(() => hesapSutunlariEkle(veri, hesaplar), [veri, hesaplar]);
  const sayisal = useMemo(() => tum.v.basliklar.map((_, c) => {
    const dolu = tum.v.satirlar.map((r) => r[c] ?? "").filter((x) => !BOS(x));
    return dolu.length > 0 && dolu.every((x) => sayiCoz(x) !== null);
  }), [tum]);
  const ozet = useMemo<(OzetHucre | null)[]>(() => tum.v.basliklar.map((_, c) => {
    const islem = islemler[c] ?? "yok";
    if (islem === "yok" || (!sayisal[c] && islem !== "say")) return null;
    const deger = ozetHesapla(tum.v.satirlar.map((r) => r[c] ?? ""), islem, !ortBoslariSayma);
    return deger === null ? null : { etiket: ISLEM_AD[islem], deger };
  }), [tum, islemler, sayisal, ortBoslariSayma]);
  const html = useMemo(() => gorselHtml(tum.v, a, false, ozet), [tum, a, ozet]);

  const hizli = (sayisalIslem: Islem, metinIslem: Islem) =>
    setIslemler(Object.fromEntries(tum.v.basliklar.map((_, c) => [c, sayisal[c] ? sayisalIslem : metinIslem])) as Record<number, Islem>);
  const hesapGuncelle = (i: number, p: Partial<Hesap>) => setHesaplar((h) => h.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const hesapSil = (i: number) => {
    setHesaplar((h) => h.filter((_, j) => j !== i));
    // sütun dizinleri kaydığı için hesaplanmış sütunların özet seçimleri sıfırlanır
    setIslemler((m) => Object.fromEntries(Object.entries(m).filter(([c]) => Number(c) < veri.basliklar.length)));
  };
  const formuleEkle = (ad: string) => {
    const hedef = Math.min(odak, hesaplar.length - 1);
    setHesaplar((h) => h.map((x, j) => (j === hedef ? { ...x, formul: x.formul + (x.formul && !/[\s(+\-*/]$/.test(x.formul) ? " " : "") + `[${ad}]` } : x)));
  };
  const ornek: GorselVerisi = useMemo(() => ({ basliklar: veri.basliklar.slice(0, 3), satirlar: veri.satirlar.slice(0, 3).map((r) => r.slice(0, 3)) }), [veri]);

  const guncelle = (p: Partial<Ayar>) => {
    const y = { ...a, ...p };
    setA(y);
    try { localStorage.setItem(ANAHTAR, JSON.stringify({ ...y, baslik: "", altBaslik: "" })); } catch { /* yok say */ }
  };

  const uret = async () => {
    const el = olcum.current?.firstElementChild as HTMLElement | null;
    if (!el) throw new Error("Önizleme hazır değil");
    return pngBlob(html, Math.ceil(el.offsetWidth), Math.ceil(el.offsetHeight), a.olcek / 100);
  };
  const calistir = async (f: (b: Blob) => Promise<void>, hataEtiketi: string) => {
    setMesgul(true);
    try { await f(await uret()); } catch (e) { toast.error(`${hataEtiketi}: ${e instanceof Error ? e.message : String(e)}`); } finally { setMesgul(false); }
  };
  const kopyala = () => calistir(async (b) => {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]);
    toast.success("Görsel panoya kopyalandı; yapıştırabilirsiniz");
  }, "Kopyalanamadı");
  const kaydet = () => calistir(async (b) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(b);
    link.download = `tablo-gorseli-${new Date().toISOString().slice(0, 10)}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }, "Kaydedilemedi");

  const renkKutusu = a.vurgu === "uygulama" ? uygulamaVurgusu() : a.vurgu;

  return (
    <Dialog open onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="flex h-[90vh] w-[min(97vw,1280px)] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <DialogHeader className="border-b px-5 py-3">
          <DialogTitle className="text-base">Görsel editör</DialogTitle>
          <DialogDescription className="text-xs">Seçili alanı tasarlayıp PNG olarak kopyalayın. Değişiklikler anında tuvale yansır.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 grid-cols-[1fr_330px]">
          {/* tuval */}
          <div className="relative min-h-0 overflow-auto p-6"
            style={{ backgroundColor: "var(--muted)", backgroundImage: "conic-gradient(color-mix(in oklab, var(--foreground) 6%, transparent) 25%, transparent 0 50%, color-mix(in oklab, var(--foreground) 6%, transparent) 0 75%, transparent 0)", backgroundSize: "16px 16px" }}>
            <div className="inline-block" style={{ zoom: a.olcek / 100 }} dangerouslySetInnerHTML={{ __html: html }} />
            <div ref={olcum} aria-hidden style={{ position: "absolute", left: -99999, top: 0, visibility: "hidden" }} dangerouslySetInnerHTML={{ __html: html }} />
          </div>

          {/* ayar paneli */}
          <aside className="flex min-h-0 flex-col border-l bg-card">
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
              <Bolum ad="Hazır stiller">
                <div className="grid grid-cols-2 gap-2">
                  {ONAYARLAR.map((o) => (
                    <button key={o.ad} type="button" onClick={() => guncelle(o.ayar)} className="group overflow-hidden rounded-lg border text-left transition-colors hover:border-primary">
                      <div className="pointer-events-none h-[84px] overflow-hidden" style={{ backgroundColor: "var(--muted)" }}>
                        <div style={{ zoom: 0.3, transformOrigin: "top left" }} dangerouslySetInnerHTML={{ __html: gorselHtml(ornek, { ...a, ...o.ayar, olcek: 100 }, true) }} />
                      </div>
                      <div className="px-2 py-1 text-[11px] font-medium">{o.ad}</div>
                    </button>
                  ))}
                </div>
              </Bolum>

              <Bolum ad="Renk ve mod">
                <Parca deger={a.mod} secenekler={[["acik", "Açık"], ["koyu", "Koyu"]]} set={(mod) => guncelle({ mod })} />
                <Satir ad="Vurgu rengi">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {RENK_LISTESI.map((r) => (
                      <button key={r} type="button" title={r === "uygulama" ? "Uygulama teması" : r} onClick={() => guncelle({ vurgu: r })}
                        className={cn("size-6 rounded-full border-2 transition-transform hover:scale-110", a.vurgu === r ? "border-foreground" : "border-transparent ring-1 ring-border")}
                        style={{ background: r === "uygulama" ? uygulamaVurgusu() : r }} />
                    ))}
                    <label className="relative size-6 cursor-pointer overflow-hidden rounded-full border-2 border-dashed" title="Özel renk">
                      <input type="color" value={renkKutusu} onChange={(e) => guncelle({ vurgu: e.target.value })} className="absolute -inset-2 size-10 cursor-pointer opacity-0" />
                      <span className="flex size-full items-center justify-center text-xs text-muted-foreground">+</span>
                    </label>
                  </div>
                </Satir>
                <Satir ad="Zemin">
                  <Parca deger={a.zemin} secenekler={[["duz", "Düz"], ["gradyan", "Gradyan"], ["kartla", "Kartla"], ["seffaf", "Şeffaf"]]} set={(zemin) => guncelle({ zemin })} />
                </Satir>
              </Bolum>

              <Bolum ad="Kart">
                <Kaydirici ad="Köşe yuvarlaklığı" min={0} max={28} deger={a.kartYaricap} birim=" px" set={(kartYaricap) => guncelle({ kartYaricap })} />
                <Kaydirici ad="Gölge" min={0} max={100} deger={a.golge} birim="%" set={(golge) => guncelle({ golge })} />
                <Kaydirici ad="Kenarlık kalınlığı" min={0} max={4} deger={a.kenarKalinlik} birim=" px" set={(kenarKalinlik) => guncelle({ kenarKalinlik })} />
                <Satir ad="Kenarlık rengi">
                  <Parca deger={a.kenarRengi} secenekler={[["cizgi", "Nötr"], ["vurgu", "Vurgu rengi"]]} set={(kenarRengi) => guncelle({ kenarRengi })} />
                </Satir>
                <Kaydirici ad="Kart iç boşluğu" min={0} max={32} deger={a.kartBosluk} birim=" px" set={(kartBosluk) => guncelle({ kartBosluk })} />
                <Kaydirici ad="Dış boşluk" min={0} max={60} deger={a.disBosluk} birim=" px" set={(disBosluk) => guncelle({ disBosluk })} />
                <Anahtar ad="Üst renk bandı" deger={a.ustBant} set={(ustBant) => guncelle({ ustBant })} />
              </Bolum>

              <Bolum ad="Tablo">
                <Satir ad="Başlık stili">
                  <Parca deger={a.baslikStili} secenekler={[["dolu", "Dolu"], ["ton", "Ton"], ["cizgi", "Çizgi"], ["yalin", "Yalın"]]} set={(baslikStili) => guncelle({ baslikStili })} />
                </Satir>
                <Satir ad="Hücre çizgileri">
                  <Parca deger={a.hucreCizgi} secenekler={[["yatay", "Yatay"], ["izgara", "Izgara"], ["yok", "Yok"]]} set={(hucreCizgi) => guncelle({ hucreCizgi })} />
                </Satir>
                <Satir ad="Satır aralığı">
                  <Parca deger={a.yogunluk} secenekler={[["sik", "Sık"], ["normal", "Normal"], ["ferah", "Ferah"]]} set={(yogunluk) => guncelle({ yogunluk })} />
                </Satir>
                <Kaydirici ad="Yazı boyutu" min={11} max={18} deger={a.yaziBoyutu} birim=" px" set={(yaziBoyutu) => guncelle({ yaziBoyutu })} />
                <Anahtar ad="Çizgili satırlar" deger={a.zebra} set={(zebra) => guncelle({ zebra })} />
                <Anahtar ad="Sayıları kalın yaz" deger={a.sayiKalin} set={(sayiKalin) => guncelle({ sayiKalin })} />
              </Bolum>

              <Bolum ad="Özet satırı (toplam, ortalama, say)">
                <p className="text-[11px] text-muted-foreground">Sütun başına bir işlem seçin; tablonun altına özet satırı eklenir. Metin sütunlarında yalnız “Say” kullanılır.</p>
                <div className="flex flex-wrap gap-1">
                  <button type="button" className="h-7 rounded-md border px-2 text-[11px] hover:bg-accent" onClick={() => hizli("toplam", "say")}>Sayılara toplam, metne say</button>
                  <button type="button" className="h-7 rounded-md border px-2 text-[11px] hover:bg-accent" onClick={() => hizli("ortalama", "yok")}>Sayılara ortalama</button>
                  <button type="button" className="h-7 rounded-md border px-2 text-[11px] hover:bg-accent" onClick={() => setIslemler({})}>Temizle</button>
                </div>
                <Anahtar ad="Ortalamada boş hücreleri sayma" deger={ortBoslariSayma} set={setOrtBoslariSayma} />
                <div className="flex flex-col gap-1.5">
                  {tum.v.basliklar.map((b, c) => (
                    <div key={c} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-xs" title={b}>{b}</span>
                      <select value={islemler[c] ?? "yok"} onChange={(e) => setIslemler((m) => ({ ...m, [c]: e.target.value as Islem }))}
                        className="h-7 w-28 rounded-md border bg-background px-1 text-xs">
                        <option value="yok">—</option>
                        {sayisal[c] && <><option value="toplam">Toplam</option><option value="ortalama">Ortalama</option></>}
                        <option value="say">Say</option>
                        {sayisal[c] && <><option value="min">En küçük</option><option value="max">En büyük</option></>}
                      </select>
                    </div>
                  ))}
                </div>
              </Bolum>

              <Bolum ad="Hesaplanmış sütun">
                <p className="text-[11px] text-muted-foreground">Sütun adlarını [köşeli parantez] içinde yazın; + − * / ve ( ) kullanılır. Örn: [Brüt] - [Kesinti]</p>
                {hesaplar.map((h, i) => (
                  <div key={i} className="flex flex-col gap-1.5 rounded-lg border p-2">
                    <div className="flex gap-1.5">
                      <Input className="h-8 text-xs" placeholder="Sütun adı" value={h.ad} onChange={(e) => hesapGuncelle(i, { ad: e.target.value })} />
                      <Button variant="ghost" size="icon" className="size-8 shrink-0" title="Sütunu sil" onClick={() => hesapSil(i)}><Trash2 className="size-4" /></Button>
                    </div>
                    <Input className="h-8 font-mono text-xs" placeholder="[Sütun A] * 1,2" value={h.formul} onFocus={() => setOdak(i)} onChange={(e) => hesapGuncelle(i, { formul: e.target.value })} />
                    {tum.hatalar[i] && <p className="text-[11px] text-destructive">{tum.hatalar[i]}</p>}
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => { setHesaplar((h) => [...h, { ad: "", formul: "" }]); setOdak(hesaplar.length); }}><Plus className="size-4" /> Sütun ekle</Button>
                {hesaplar.length > 0 && (
                  <Satir ad="Formüle sütun ekle">
                    <div className="flex flex-wrap gap-1">
                      {tum.v.basliklar.map((b, c) => (
                        <button key={c} type="button" onClick={() => formuleEkle(b)} className="max-w-full truncate rounded-md border px-2 py-0.5 text-[11px] hover:bg-accent" title={b}>{b}</button>
                      ))}
                    </div>
                  </Satir>
                )}
              </Bolum>

              <Bolum ad="Metin">
                <Anahtar ad="Başlık göster" deger={a.baslikGoster} set={(baslikGoster) => guncelle({ baslikGoster })} />
                {a.baslikGoster && (
                  <>
                    <Input className="h-8 text-xs" placeholder="Başlık" value={a.baslik} onChange={(e) => guncelle({ baslik: e.target.value })} />
                    <Input className="h-8 text-xs" placeholder="Alt başlık (örn. Kasım 2026)" value={a.altBaslik} onChange={(e) => guncelle({ altBaslik: e.target.value })} />
                  </>
                )}
                <Anahtar ad="Alt bilgi (satır sayısı, tarih)" deger={a.altBilgiGoster} set={(altBilgiGoster) => guncelle({ altBilgiGoster })} />
              </Bolum>

              <Bolum ad="Çıktı boyutu">
                <Kaydirici ad="Boyut" min={30} max={150} deger={a.olcek} birim="%" set={(olcek) => guncelle({ olcek })} />
                <p className="text-[11px] text-muted-foreground">Tuvaldeki boyut kopyalanan PNG ile aynıdır.</p>
              </Bolum>
            </div>
            <div className="flex flex-col gap-2 border-t p-3">
              <Button disabled={mesgul} onClick={() => void kopyala()}><ImageDown className="size-4" /> Görseli kopyala</Button>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" disabled={mesgul} onClick={() => void kaydet()}><Download className="size-4" /> PNG kaydet</Button>
                <Button variant="ghost" size="icon" title="Ayarları sıfırla" onClick={() => guncelle({ ...VARSAYILAN, baslik: a.baslik, altBaslik: a.altBaslik })}><RotateCcw className="size-4" /></Button>
              </div>
            </div>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}

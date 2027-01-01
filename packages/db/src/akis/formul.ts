/**
 * Otomasyon formülleri: Veri Modeli'nin ölçü diliyle AYNI yazım ve aynı fonksiyon adları (olcu-dili.ts çözümleyicisi), burada kayıt üzerinde
 * doğrudan hesaplanır. Alan `{ucret}` ya da `[ucret]` yazılır, parametreler `;` ile ayrılır. Sayılar ondalık olarak tam hesaplanır.
 */
import { KIDEM_TAVANI, PARAMETRE_SETLERI } from "@bordro/motor";
import Decimal from "decimal.js";
import { OlcuHatasi } from "../model-hata.js";
import { cozumle, type Dugum } from "../olcu-dili.js";
import { tatilMi } from "../tatil.js";
import type { Deger, Oge } from "./tipler.js";

type D = Decimal | string | boolean | null;

const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const iki = (n: number) => String(n).padStart(2, "0");
/** Türkiye saati sabit UTC+3 (yaz saati uygulanmıyor). */
export const ISTANBUL_FARKI = 3 * 3_600_000;
export const istanbulTarihi = (d: Date): string => new Date(d.getTime() + ISTANBUL_FARKI).toISOString().slice(0, 10);
export const istanbulSaati = (d: Date): string => new Date(d.getTime() + ISTANBUL_FARKI).toISOString().slice(11, 16);

export const gunEkle = (t: string, n: number): string => { const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Ay ekler; hedef ayda o gün yoksa ayın son günü. */
export function ayEkle(t: string, n: number): string {
  const [y, a, g] = t.split("-").map(Number) as [number, number, number];
  const s = y * 12 + a - 1 + n, yil = Math.floor(s / 12), ay = (s % 12) + 1;
  return `${yil}-${iki(ay)}-${iki(Math.min(g, new Date(Date.UTC(yil, ay, 0)).getUTCDate()))}`;
}
export const donemEkle = (donem: string, n: number): string => ayEkle(`${donem}-01`, n).slice(0, 7);
export const haftaGunu = (t: string): number => new Date(`${t}T12:00:00Z`).getUTCDay() || 7;
/** Pazar ve resmî tatil dışı gün (izin hesabındaki iş günü tanımıyla aynı). */
export const isGunu = (t: string): boolean => haftaGunu(t) !== 7 && !tatilMi(t);

/** Program verisindeki sayı ("28075.50") ya da kullanıcının yazdığı sayı ("28.075,50"). Sayı değilse null; "04", "0012" gibi kodlar sayı değildir. */
export function sayiOku(v: Deger | undefined, elle = false): Decimal | null {
  if (typeof v === "number") return Number.isFinite(v) ? new Decimal(v) : null;
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/\s/g, "");
  if (elle && /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");
  s = s.replace(",", ".");
  return /^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) ? new Decimal(s) : null;
}
export const sayiYaz = (d: Decimal): Deger => (d.isInteger() && d.abs().lte(Number.MAX_SAFE_INTEGER) ? d.toNumber() : d.toFixed());

const hata = (m: string, d?: Dugum): never => { throw new OlcuHatasi(m, d?.bas ?? 0, d?.son); };
const bosMu = (v: D) => v === null || v === "";
const metin = (v: D): string => (v === null ? "" : typeof v === "boolean" ? (v ? "EVET" : "HAYIR") : v instanceof Decimal ? v.toFixed() : v);
const sayi = (v: D, d?: Dugum): Decimal => {
  if (v instanceof Decimal) return v;
  if (v === null || v === "") return hata("Boş değerle hesap yapılamaz; BOŞSA({alan}; 0) kullanın.", d);
  return sayiOku(v as string) ?? hata(`Sayı bekleniyordu: ${metin(v)}`, d);
};
const dogru = (v: D): boolean => (typeof v === "boolean" ? v : v instanceof Decimal ? !v.isZero() : v === "EVET");
const tarih = (v: D, d?: Dugum): string => {
  const s = metin(v).slice(0, 10), t = /^\d{4}-\d{2}$/.test(s) ? `${s}-01` : s;
  return TARIH.test(t) ? t : hata(`Tarih bekleniyordu: ${metin(v) || "boş"}`, d);
};
const gunFarki = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const ayFarki = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) - (b.slice(8) < a.slice(8) ? 1 : 0);
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const n = (x: number) => new Decimal(x);
const parametre = (t: string, l: ReadonlyArray<readonly [string, { toString(): string } | null]>): D => {
  const s = [...l].sort((x, y) => y[0].localeCompare(x[0])).find(([b]) => t.slice(0, 7) >= b);
  return s?.[1] != null ? new Decimal(s[1].toString()) : null;
};

export interface AkisFonksiyonu { ad: string; parametreler: string[]; aciklama: string; ornek: string; enAz: number; enCok: number; hesapla(a: D[], d: Dugum, bugun: string): D }
const f = (ad: string, p: string[], aciklama: string, ornek: string, hesapla: AkisFonksiyonu["hesapla"]): AkisFonksiyonu =>
  ({ ad, parametreler: p, aciklama, ornek, enAz: p.filter((x) => !x.endsWith("?") && x !== "...").length, enCok: p.includes("...") ? 40 : p.length, hesapla });

/** EĞER, VE, VEYA, BOŞSA yalnız gereken argümanı hesaplar; aşağıdaki tabloda yalnız imzaları vardır. */
export const AKIS_FONKSIYONLARI: AkisFonksiyonu[] = [
  f("EĞER", ["koşul", "doğruysa", "yanlışsa?"], "Koşul doğruysa ikinci, değilse üçüncü değer.", 'EĞER({yas} < 45; "BES"; "Yok")', () => null),
  f("VE", ["koşul", "..."], "Bütün koşullar doğruysa doğru.", "VE({yas} >= 18; {kidemYili} < 1)", () => null),
  f("VEYA", ["koşul", "..."], "Koşullardan biri doğruysa doğru.", 'VEYA({grup} = "EMEKLİ"; {yas} > 60)', () => null),
  f("BOŞSA", ["değer", "yerine"], "Değer boşsa ikincisi.", "BOŞSA({net}; 0)", () => null),
  f("DEĞİL", ["koşul"], "Koşulun tersi.", "DEĞİL({kidemHakki})", ([x]) => !dogru(x!)),
  f("BOŞ_MU", ["değer"], "Değer boşsa doğru.", "BOŞ_MU({bitis})", ([x]) => bosMu(x!)),
  f("YUVARLA", ["sayı", "basamak?"], "Yarımı yukarı yuvarlar.", "YUVARLA({ucret} / 30; 2)", ([x, b], d) => sayi(x!, d).toDecimalPlaces(b === undefined ? 0 : sayi(b, d).toNumber(), Decimal.ROUND_HALF_UP)),
  f("YUKARI_YUVARLA", ["sayı"], "Üstteki tam sayı.", "YUKARI_YUVARLA({gun} / 7)", ([x], d) => sayi(x!, d).ceil()),
  f("AŞAĞI_YUVARLA", ["sayı"], "Alttaki tam sayı.", "AŞAĞI_YUVARLA({gun} / 7)", ([x], d) => sayi(x!, d).floor()),
  f("MUTLAK", ["sayı"], "Mutlak değer.", "MUTLAK({fark})", ([x], d) => sayi(x!, d).abs()),
  f("BÖL", ["bölünen", "bölen", "sıfırsa?"], "Güvenli bölme.", "BÖL({toplamNet}; {kisiSayisi}; 0)", ([a, b, s], d) => (bosMu(b!) || sayi(b!, d).isZero() ? s ?? null : sayi(a!, d).div(sayi(b!, d)))),
  f("EN_BÜYÜK", ["değer", "değer", "..."], "En büyüğü.", "EN_BÜYÜK({net}; 0)", (a, d) => Decimal.max(...a.map((x) => sayi(x, d)))),
  f("EN_KÜÇÜK", ["değer", "değer", "..."], "En küçüğü.", "EN_KÜÇÜK({gun}; 14)", (a, d) => Decimal.min(...a.map((x) => sayi(x, d)))),
  f("YÜZDE", ["a", "b"], "a'nın b içindeki yüzdesi.", "YÜZDE({net}; {brut})", ([a, b], d) => (sayi(b!, d).isZero() ? null : sayi(a!, d).mul(100).div(sayi(b!, d)))),
  f("BUGÜN", [], "Bugünün tarihi.", "BUGÜN()", (_a, _d, bugun) => bugun),
  f("YIL", ["tarih"], "Yıl.", "YIL({iseGiris})", ([t], d) => n(Number(tarih(t!, d).slice(0, 4)))),
  f("AY", ["tarih"], "Ay (1-12).", "AY({iseGiris})", ([t], d) => n(Number(tarih(t!, d).slice(5, 7)))),
  f("GÜN", ["tarih"], "Ayın günü.", "GÜN({iseGiris})", ([t], d) => n(Number(tarih(t!, d).slice(8)))),
  f("AY_ADI", ["tarih"], "Ayın adı.", "AY_ADI({donem})", ([t], d) => AYLAR[Number(tarih(t!, d).slice(5, 7)) - 1]!),
  f("HAFTANIN_GÜNÜ", ["tarih"], "1 = Pazartesi, 7 = Pazar.", "HAFTANIN_GÜNÜ(BUGÜN())", ([t], d) => n(haftaGunu(tarih(t!, d)))),
  f("GÜN_FARKI", ["başlangıç", "bitiş"], "Aradaki gün.", "GÜN_FARKI(BUGÜN(); {vade})", ([a, b], d) => n(gunFarki(tarih(a!, d), tarih(b!, d)))),
  f("AY_FARKI", ["başlangıç", "bitiş"], "Tamamlanan ay.", "AY_FARKI({iseGiris}; BUGÜN())", ([a, b], d) => n(ayFarki(tarih(a!, d), tarih(b!, d)))),
  f("YIL_FARKI", ["başlangıç", "bitiş"], "Tamamlanan yıl.", "YIL_FARKI({iseGiris}; BUGÜN())", ([a, b], d) => n(Math.floor(ayFarki(tarih(a!, d), tarih(b!, d)) / 12))),
  f("GÜN_EKLE", ["tarih", "gün"], "Tarihe gün ekler (eksi olabilir).", "GÜN_EKLE({iseGiris}; 50)", ([t, x], d) => gunEkle(tarih(t!, d), sayi(x!, d).toNumber())),
  f("AY_EKLE", ["tarih", "ay"], "Tarihe ay ekler.", "AY_EKLE({iseGiris}; 2)", ([t, x], d) => ayEkle(tarih(t!, d), sayi(x!, d).toNumber())),
  f("AY_SONU", ["tarih"], "Ayın son günü.", "AY_SONU(BUGÜN())", ([t], d) => gunEkle(ayEkle(`${tarih(t!, d).slice(0, 7)}-01`, 1), -1)),
  f("DÖNEM", ["tarih", "ay ekle?"], "Tarihin dönemi (YYYY-AA).", "DÖNEM(BUGÜN(); -1)", ([t, x], d) => donemEkle(tarih(t!, d).slice(0, 7), x === undefined ? 0 : sayi(x, d).toNumber())),
  f("İŞ_GÜNÜ_MÜ", ["tarih"], "Pazar ya da resmî tatil değilse doğru.", "İŞ_GÜNÜ_MÜ(BUGÜN())", ([t], d) => isGunu(tarih(t!, d))),
  f("BİRLEŞTİR", ["metin", "metin", "..."], "Metinleri yan yana ekler.", 'BİRLEŞTİR({sube}; " / "; {gorev})', (a) => a.map(metin).join("")),
  f("BÜYÜK_HARF", ["metin"], "Büyük harf.", "BÜYÜK_HARF({gorev})", ([x]) => metin(x!).toLocaleUpperCase("tr")),
  f("KÜÇÜK_HARF", ["metin"], "Küçük harf.", "KÜÇÜK_HARF({gorev})", ([x]) => metin(x!).toLocaleLowerCase("tr")),
  f("SOL", ["metin", "karakter"], "Soldan n karakter.", "SOL({donem}; 4)", ([x, k], d) => metin(x!).slice(0, Math.max(0, sayi(k!, d).toNumber()))),
  f("SAĞ", ["metin", "karakter"], "Sağdan n karakter.", "SAĞ({donem}; 2)", ([x, k], d) => { const s = sayi(k!, d).toNumber(); return s > 0 ? metin(x!).slice(-s) : ""; }),
  f("UZUNLUK", ["metin"], "Karakter sayısı.", "UZUNLUK({adSoyad})", ([x]) => n(metin(x!).length)),
  f("İÇERİR", ["metin", "aranan"], "Metin parçayı içeriyorsa doğru.", 'İÇERİR({gorev}; "Müdür")', ([x, a]) => metin(x!).toLocaleLowerCase("tr").includes(metin(a!).toLocaleLowerCase("tr"))),
  f("DEĞİŞTİR", ["metin", "eski", "yeni"], "Parçayı değiştirir.", 'DEĞİŞTİR({sube}; "Şb."; "Şubesi")', ([x, e, y]) => metin(x!).split(metin(e!)).join(metin(y!))),
  f("ASGARİ_ÜCRET", ["dönem"], "O dönemin brüt asgari ücreti.", "ASGARİ_ÜCRET({donem})", ([t], d) => parametre(tarih(t!, d), PARAMETRE_SETLERI.map((p) => [p.baslangic, p.asgariBrut] as const))),
  f("SGK_TAVANI", ["dönem"], "O dönemin SGK üst sınırı.", "SGK_TAVANI({donem})", ([t], d) => parametre(tarih(t!, d), PARAMETRE_SETLERI.map((p) => [p.baslangic, p.sgkTavan] as const))),
  f("KIDEM_TAVANI", ["dönem"], "O dönemin kıdem tavanı.", "KIDEM_TAVANI({donem})", ([t], d) => parametre(tarih(t!, d), KIDEM_TAVANI)),
];
const FN = new Map(AKIS_FONKSIYONLARI.map((x) => [x.ad, x]));

/** `{alan}` yazımını çözümleyicinin `[alan]` yazımına çevirir (yerler kaymaz). Tırnak içindeki metne dokunmaz. */
const hazirla = (ifade: string) => ifade.replace(/"(?:[^"]|"")*"|\{([^{}]+)\}/g, (m, ad?: string) => (ad === undefined ? m : `[${ad}]`));

/** Formülü denetler; kullandığı alan adlarını döner. Yazım hatasında OlcuHatasi. */
export function formulAlanlari(ifade: string): string[] {
  const alanlar = new Set<string>();
  const gez = (d: Dugum): void => {
    if (d.t === "alan") alanlar.add(d.ad);
    else if (d.t === "ad") { if (!["DOĞRU", "YANLIŞ", "BOŞ"].includes(d.ad.toLocaleUpperCase("tr"))) hata(`Tanınmayan ad: ${d.ad}. Alan adını {${d.ad}} diye yazın.`, d); }
    else if (d.t === "cagri") {
      const fn = FN.get(d.ad) ?? hata(`Böyle bir fonksiyon yok: ${d.ad}`, d);
      if (d.arg.length < fn.enAz || d.arg.length > fn.enCok) hata(`${d.ad}(${fn.parametreler.join("; ")}) biçiminde yazılır.`, d);
      d.arg.forEach(gez);
    } else if (d.t === "ikili") { gez(d.sol); gez(d.sag); } else if (d.t === "tekli") gez(d.x);
  };
  gez(cozumle(hazirla(ifade)));
  return [...alanlar];
}

const ham = (v: Deger | undefined): D => (v === undefined ? null : typeof v === "number" ? n(v) : v);
function karsilastir(op: string, a: D, b: D): boolean {
  if (op === "=" || op === "<>") {
    let esit: boolean;
    if (bosMu(a) || bosMu(b)) esit = bosMu(a) && bosMu(b);
    else if (a instanceof Decimal || b instanceof Decimal) { const x = a instanceof Decimal ? a : sayiOku(metin(a)), y = b instanceof Decimal ? b : sayiOku(metin(b)); esit = !!x && !!y && x.eq(y); }
    else esit = metin(a).toLocaleUpperCase("tr") === metin(b).toLocaleUpperCase("tr");
    return op === "=" ? esit : !esit;
  }
  if (bosMu(a) || bosMu(b)) return false;
  const x = a instanceof Decimal ? a : sayiOku(metin(a)), y = b instanceof Decimal ? b : sayiOku(metin(b));
  const c = x && y ? x.cmp(y) : metin(a).localeCompare(metin(b), "tr");
  return op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
}

export function formulHesapla(ifade: string, oge: Oge, bugun = istanbulTarihi(new Date())): Deger {
  formulAlanlari(ifade);
  const h = (d: Dugum): D => {
    switch (d.t) {
      case "sayi": return new Decimal(d.v);
      case "metin": return d.v;
      case "alan": if (!Object.hasOwn(oge, d.ad)) return hata(`Kayıtta {${d.ad}} alanı yok.`, d); return ham(oge[d.ad]);
      case "ad": { const a = d.ad.toLocaleUpperCase("tr"); return a === "DOĞRU" ? true : a === "YANLIŞ" ? false : null; }
      case "tekli": return sayi(h(d.x), d.x).neg();
      case "ikili": {
        const a = h(d.sol), b = h(d.sag);
        if (["=", "<>", "<", ">", "<=", ">="].includes(d.op)) return karsilastir(d.op, a, b);
        const x = sayi(a, d.sol), y = sayi(b, d.sag);
        if (d.op === "/") return y.isZero() ? hata("Sıfıra bölme; BÖL(a; b; 0) kullanın.", d) : x.div(y);
        return d.op === "+" ? x.plus(y) : d.op === "-" ? x.minus(y) : x.mul(y);
      }
      case "cagri": {
        if (d.ad === "EĞER") return dogru(h(d.arg[0]!)) ? h(d.arg[1]!) : d.arg[2] ? h(d.arg[2]) : null;
        if (d.ad === "VE") return d.arg.every((x) => dogru(h(x)));
        if (d.ad === "VEYA") return d.arg.some((x) => dogru(h(x)));
        if (d.ad === "BOŞSA") { const v = h(d.arg[0]!); return bosMu(v) ? h(d.arg[1]!) : v; }
        return FN.get(d.ad)!.hesapla(d.arg.map(h), d, bugun);
      }
    }
  };
  const s = h(cozumle(hazirla(ifade)));
  return s instanceof Decimal ? sayiYaz(s) : typeof s === "boolean" ? (s ? "EVET" : "HAYIR") : s;
}

// ---------- Metin içinde alan ----------
const YER = /\{([\p{L}_][\p{L}\d_]*)(:TL)?\}/gu;
export const metindekiAlanlar = (m: string): string[] => [...m.matchAll(YER)].map((x) => x[1]!);
export const tlYaz = (v: Deger): string => { const d = sayiOku(v); if (!d) return ""; const [t, k] = d.toFixed(2, Decimal.ROUND_HALF_UP).split(".") as [string, string]; return `${t.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${k} TL`; };
export const gosterDeger = (v: Deger | undefined): string => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "boolean" ? (v ? "EVET" : "HAYIR") : String(v), t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return t ? `${t[3]}.${t[2]}.${t[1]}` : s;
};
/** "{adSoyad} için {net:TL}" → kayıttaki değerlerle; tarihler GG.AA.YYYY. Kayıtta olmayan alan olduğu gibi kalır (eylem bunu hata sayar). */
export const doldur = (sablon: string, oge: Oge): string =>
  sablon.replace(YER, (m, ad: string, tl?: string) => (!Object.hasOwn(oge, ad) ? m : tl ? tlYaz(oge[ad]!) : gosterDeger(oge[ad])));
/** Ayar değeri: tek başına `{alan}` ise ham değer, değilse doldurulmuş metin (tarihler ham kalır). */
export const ayarDegeri = (v: string, oge: Oge): Deger => {
  const tek = /^\s*\{([\p{L}_][\p{L}\d_]*)\}\s*$/u.exec(v);
  if (tek) return Object.hasOwn(oge, tek[1]!) ? oge[tek[1]!]! : v;
  return v.replace(YER, (m, ad: string) => (Object.hasOwn(oge, ad) ? String(oge[ad] ?? "") : m));
};

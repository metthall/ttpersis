/**
 * Beyanname karşılaştırması (saf: node ya da veritabanı bağımlılığı yok). Zirve'nin ürettiği ya da SGK'ya/GİB'e verilmiş
 * XML dosyası okunur, bordrodan üretilen e-Bildirge verisiyle kişi kişi karşılaştırılır. Dosya tarayıcıda okunur; sunucuya
 * gönderilmez, hiçbir yere yazılmaz. Hesap yapmaz: yalnız farkı gösterir, hangi tarafın doğru olduğuna karar vermez.
 * İki biçim okunur: e-Bildirge V2 (AYLIKBILDIRGELER) ve MuhSGK (sgkCalisanBilgisi satırları).
 */
import { D } from "@bordro/motor";
import type { AphbVerisi, Sigortali } from "./tipler.js";

export interface DosyaSatiri {
  dosya: string;
  /** 21 haneli işyeri sicilinin sıra no + il kısmı ("0001234-034"); iki biçimde de bulunur. */
  isyeri: string | null;
  tckno: string; ad: string; soyad: string; belgeTuru: string; kanun: string;
  pek: string; primIkramiye: string; gun: string; girisGun: string; cikisGun: string;
  eksikGunSayisi: string; eksikGunNedeni: string; istenCikisNedeni: string; meslekKod: string;
}
export interface OkunanDosya { ad: string; bicim: "e-Bildirge" | "MuhSGK"; yil: number | null; ay: number | null; satirlar: DosyaSatiri[] }

export const KARSILASTIRMA_ALANLARI = [
  ["belgeTuru", "Belge türü"], ["kanun", "Kanun"], ["gun", "Prim günü"], ["pek", "PEK"], ["primIkramiye", "Prim / ikramiye"],
  ["girisGun", "Giriş günü"], ["cikisGun", "Çıkış günü"], ["istenCikisNedeni", "Çıkış nedeni"],
  ["eksikGunSayisi", "Eksik gün"], ["eksikGunNedeni", "Eksik gün nedeni"], ["meslekKod", "Meslek kodu"],
] as const;
export type KarsilastirmaAlani = (typeof KARSILASTIRMA_ALANLARI)[number][0];
const PARA_ALANI = new Set<KarsilastirmaAlani>(["pek", "primIkramiye"]);

export interface BeyanFarki { alan: KarsilastirmaAlani; ad: string; bordro: string; dosya: string }
export interface BeyanKarsilastirmaSatiri {
  durum: "FARKLI" | "YALNIZ BORDRO" | "YALNIZ DOSYA";
  sube: string; tckno: string; ad: string; pekBordro: string | null; pekDosya: string | null; farklar: BeyanFarki[];
}
export interface BeyanKarsilastirmasi {
  satirlar: BeyanKarsilastirmaSatiri[];
  ayni: number;
  bordro: { kisi: number; gun: number; pek: string };
  dosya: { kisi: number; gun: number; pek: string };
  uyarilar: string[];
}

const coz = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function ozellikler(etiket: string): Record<string, string> {
  const s: Record<string, string> = {};
  for (const m of etiket.matchAll(/([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) s[m[1]!.toUpperCase()] = coz(m[2] ?? m[3] ?? "").trim();
  return s;
}
const etiketDegeri = (govde: string, ad: string) => {
  const m = new RegExp(`<(?:\\w+:)?${ad}(?:\\s[^>]*)?>([^<]*)</`).exec(govde);
  return m ? coz(m[1]!).trim() : "";
};
/** "5" ve "05" aynı koddur; boş ve 0 aynıdır. */
const kod = (v: string | number | null | undefined) => { const t = String(v ?? "").trim(); return /^\d+$/.test(t) ? (Number(t) ? String(Number(t)) : "") : t; };
const para = (v: string | null | undefined): string => {
  const t = String(v ?? "").trim();
  if (!t) return "0.00";
  // Zirve bazı dosyalarda ondalığı virgülle yazar
  const n = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  // "38.500" binlik mi ondalık mı belli değil: yanlış fark göstermek yerine okunamadı denir
  if (!/^-?\d+(\.\d{1,2})?$/.test(n)) throw new Error(`Tutar okunamadı: ${t}`);
  return D(n).toFixed(2);
};
/** GGAA; tek haneli gün/ay sıfırla doldurulur */
const gunAy = (g: string, a: string) => (Number(g) && Number(a) ? g.padStart(2, "0") + a.padStart(2, "0") : "");
const isyeriAnahtari = (sira: string, il: string) => (sira && il ? `${sira.padStart(7, "0").slice(-7)}-${il.padStart(3, "0")}` : null);

/** Dosyanın baytlarını XML başlığındaki kodlamayla metne çevirir (e-Bildirge UTF-8, MuhSGK ISO-8859-9). */
export function xmlMetni(bayt: Uint8Array): string {
  const bas = String.fromCharCode(...bayt.slice(0, 200));
  const k = /encoding\s*=\s*["']([^"']+)["']/i.exec(bas)?.[1]?.toLowerCase() ?? "utf-8";
  return new TextDecoder(/8859-9|1254/.test(k) ? "windows-1254" : k).decode(bayt);
}

export function beyanXmlOku(ad: string, metin: string): OkunanDosya {
  const xml = metin.replace(/<!--[\s\S]*?-->/g, "");
  if (/<(?:\w+:)?AYLIKBILDIRGELER[\s>]/i.test(xml)) return aphbOku(ad, xml);
  if (/<(?:\w+:)?beyanname[\s>]/.test(xml)) return muhsgkOku(ad, xml);
  throw new Error(`${ad}: e-Bildirge ya da MuhSGK XML dosyası değil`);
}

function aphbOku(ad: string, xml: string): OkunanDosya {
  const satirlar: DosyaSatiri[] = [];
  let isyeri: string | null = null, belgeTuru = "", kanun = "", yil: number | null = null, ay: number | null = null;
  for (const m of xml.matchAll(/<(ISYERI|BORDRO|BILDIRGELER|SIGORTALI)(\s[^>]*?)\/?>/gi)) {
    const o = ozellikler(m[2]!);
    switch (m[1]!.toUpperCase()) {
      case "ISYERI": { const s = (o.ISYERISICIL ?? "").replace(/\D/g, ""); isyeri = s.length >= 19 ? isyeriAnahtari(s.slice(9, 16), s.slice(16, 19)) : null; break; }
      case "BORDRO": yil = Number(o.DONEMYIL) || null; ay = Number(o.DONEMAY) || null; break;
      case "BILDIRGELER": belgeTuru = kod(o.BELGETURU); kanun = kod(o.KANUN); break;
      default: satirlar.push({
        dosya: ad, isyeri, tckno: (o.TCKNO ?? "").replace(/\D/g, ""), ad: o.AD ?? "", soyad: o.SOYAD ?? "", belgeTuru, kanun,
        pek: para(o.PEK), primIkramiye: para(o.PRIM_IKRAMIYE), gun: kod(o.GUN), girisGun: o.GIRISGUN ?? "", cikisGun: o.CIKISGUN ?? "",
        eksikGunSayisi: kod(o.EKSIKGUNSAYISI), eksikGunNedeni: kod(o.EKSIKGUNNEDENI), istenCikisNedeni: kod(o.ISTENCIKISNEDENI), meslekKod: o.MESLEKKOD ?? "",
      });
    }
  }
  return { ad, bicim: "e-Bildirge", yil, ay, satirlar };
}

function muhsgkOku(ad: string, xml: string): OkunanDosya {
  const donem = /<(?:\w+:)?donem>([\s\S]*?)<\/(?:\w+:)?donem>/.exec(xml)?.[1] ?? "";
  const satirlar: DosyaSatiri[] = [];
  for (const m of xml.matchAll(/<(?:\w+:)?sgkCalisanBilgisi(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?sgkCalisanBilgisi>/g)) {
    const e = (a: string) => etiketDegeri(m[1]!, a);
    const prim = para(e("primIkramiye"));
    satirlar.push({
      dosya: ad, isyeri: isyeriAnahtari(e("isyeriSiraNo"), e("isyeriIlKod")), tckno: e("tckno").replace(/\D/g, ""), ad: e("ad"), soyad: e("soyad"),
      belgeTuru: kod(e("belgeTuru")), kanun: kod(e("kanun")), pek: D(para(e("hakEdilenUcret"))).plus(prim).toFixed(2), primIkramiye: prim,
      gun: kod(e("gun")), girisGun: gunAy(e("iseGirisGun"), e("iseGirisAy")), cikisGun: gunAy(e("istenCikisGun"), e("istenCikisAy")),
      eksikGunSayisi: kod(e("eksikGunSayisi")), eksikGunNedeni: kod(e("eksikGunNedeni")), istenCikisNedeni: kod(e("istenCikisNedeni")), meslekKod: e("meslekKod"),
    });
  }
  return { ad, bicim: "MuhSGK", yil: Number(etiketDegeri(donem, "yil")) || null, ay: Number(etiketDegeri(donem, "ay")) || null, satirlar };
}

interface Taraf { isyeri: string | null; sube: string; tckno: string; ad: string; deger: Record<KarsilastirmaAlani, string> }

const bordroSatiri = (g: Sigortali, belgeTuru: number, kanun: string, isyeri: string | null, sube: string): Taraf => ({
  isyeri, sube, tckno: (g.tckno ?? "").replace(/\D/g, ""), ad: `${g.ad} ${g.soyad}`,
  deger: {
    belgeTuru: kod(belgeTuru), kanun: kod(kanun), gun: kod(g.gun), pek: para(g.pek), primIkramiye: para(g.primIkramiye),
    girisGun: g.girisGun ?? "", cikisGun: g.cikisGun ?? "", istenCikisNedeni: kod(g.istenCikisNedeni),
    eksikGunSayisi: kod(g.eksikGunSayisi), eksikGunNedeni: g.eksikGunSayisi ? kod(g.eksikGunNedeni) : "", meslekKod: g.meslekKod ?? "",
  },
});
const topla = (l: Taraf[]) => ({ kisi: l.length, gun: l.reduce((t, x) => t + Number(x.deger.gun || 0), 0), pek: l.reduce((t, x) => t.plus(x.deger.pek), D(0)).toFixed(2) });

/**
 * Eşleştirme: işyeri + TC; aynı kişinin aynı işyerinde birden çok satırı varsa (çift bordro) önce birebir aynı olanlar,
 * sonra belge türü + kanunu tutanlar, en son sıradakiler eşleşir. Yalnız dosyası verilen işyerleri karşılaştırılır.
 */
export function beyanKarsilastir(aphblar: AphbVerisi[], dosyalar: OkunanDosya[]): BeyanKarsilastirmasi {
  const uyarilar: string[] = [];
  const kullan = dosyalar.filter((d) => {
    const v = aphblar[0];
    if (v && (d.yil !== v.yil || d.ay !== v.ay)) {
      uyarilar.push(`${d.ad}: dönemi ${d.ay ?? "?"}/${d.yil ?? "?"}, ekrandaki dönem ${v.ay}/${v.yil}; karşılaştırılmadı.`);
      return false;
    }
    if (!d.satirlar.length) uyarilar.push(`${d.ad}: içinde sigortalı satırı yok.`);
    return true;
  });
  if (new Set(kullan.map((d) => d.bicim)).size > 1) uyarilar.push("e-Bildirge ve MuhSGK dosyaları birlikte seçildi; aynı kişi iki kez sayılır. Bir türü seçin.");

  const bordroHepsi: Taraf[] = [];
  for (const v of aphblar) for (const s of v.subeler) {
    const c = s.isyeri?.sicil;
    const isyeri = c ? isyeriAnahtari(c.slice(9, 16), c.slice(16, 19)) : null;
    for (const b of s.bildirgeler) for (const g of b.sigortalilar) bordroHepsi.push(bordroSatiri(g, b.belgeTuru, b.kanun, isyeri, `${s.subeKod} ${s.subeAd}`.trim()));
  }
  const subeAdi = new Map(bordroHepsi.map((x) => [x.isyeri, x.sube]));
  const dosyaHepsi: Taraf[] = kullan.flatMap((d) => d.satirlar.map((r) => ({
    isyeri: r.isyeri, sube: subeAdi.get(r.isyeri) ?? (r.isyeri ? `İşyeri ${r.isyeri}` : "İşyeri okunamadı"), tckno: r.tckno, ad: `${r.ad} ${r.soyad}`.trim(),
    deger: Object.fromEntries(KARSILASTIRMA_ALANLARI.map(([a]) => [a, r[a]])) as Taraf["deger"],
  })));
  const dosyaIsyerleri = new Set(dosyaHepsi.map((x) => x.isyeri));
  const bordro = bordroHepsi.filter((x) => dosyaIsyerleri.has(x.isyeri));
  const disarida = new Set(bordroHepsi.filter((x) => !dosyaIsyerleri.has(x.isyeri)).map((x) => x.sube));
  if (dosyaHepsi.length && disarida.size) uyarilar.push(`Dosyası verilmeyen ${disarida.size} şube karşılaştırılmadı: ${[...disarida].slice(0, 8).join(", ")}${disarida.size > 8 ? ", …" : ""}`);
  const tcsiz = bordro.filter((x) => !x.tckno).length;
  if (tcsiz) uyarilar.push(`Bordrodaki ${tcsiz} satırda TC kimlik no yok; bunlar eşleşmez.`);

  const anahtar = (x: Taraf) => `${x.isyeri}|${x.tckno}`;
  const kalan = new Map<string, Taraf[]>();
  for (const d of dosyaHepsi) kalan.set(anahtar(d), [...(kalan.get(anahtar(d)) ?? []), d]);
  const farkBul = (b: Taraf, d: Taraf): BeyanFarki[] => KARSILASTIRMA_ALANLARI
    .filter(([a]) => (PARA_ALANI.has(a) ? !D(b.deger[a]).eq(d.deger[a]) : b.deger[a] !== d.deger[a]))
    .map(([alan, ad]) => ({ alan, ad, bordro: b.deger[alan], dosya: d.deger[alan] }));

  const olcutler: Array<(b: Taraf, d: Taraf) => boolean> = [
    (b, d) => farkBul(b, d).length === 0,
    (b, d) => b.deger.belgeTuru === d.deger.belgeTuru && b.deger.kanun === d.deger.kanun,
    () => true,
  ];
  const satirlar: BeyanKarsilastirmaSatiri[] = [];
  let ayni = 0;
  let bekleyen = bordro;
  for (const olcut of olcutler) {
    bekleyen = bekleyen.filter((b) => {
      const l = b.tckno ? kalan.get(anahtar(b)) : undefined;
      const i = l?.findIndex((d) => olcut(b, d)) ?? -1;
      if (i < 0) return true;
      const d = l!.splice(i, 1)[0]!;
      const farklar = farkBul(b, d);
      if (farklar.length) satirlar.push({ durum: "FARKLI", sube: b.sube, tckno: b.tckno, ad: b.ad, pekBordro: b.deger.pek, pekDosya: d.deger.pek, farklar });
      else ayni++;
      return false;
    });
  }
  for (const b of bekleyen) satirlar.push({ durum: "YALNIZ BORDRO", sube: b.sube, tckno: b.tckno, ad: b.ad, pekBordro: b.deger.pek, pekDosya: null, farklar: [] });
  for (const d of [...kalan.values()].flat()) satirlar.push({ durum: "YALNIZ DOSYA", sube: d.sube, tckno: d.tckno, ad: d.ad, pekBordro: null, pekDosya: d.deger.pek, farklar: [] });
  satirlar.sort((a, b) => a.sube.localeCompare(b.sube, "tr") || a.ad.localeCompare(b.ad, "tr"));
  return { satirlar, ayni, bordro: topla(bordro), dosya: topla(dosyaHepsi), uyarilar };
}

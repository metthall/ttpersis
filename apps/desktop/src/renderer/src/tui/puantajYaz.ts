/** Bordro hücresine yazılan metni puantaja işler (saf; klasik Aylık Bordro ekranındaki kuralların aynısı). */
import type { PuantajGirdi } from "@bordro/db/tipler";
import { sayiMetni } from "../lib/bicim";
import { metindenKurus } from "../lib/dogrulama";

export const AVANS = "AVANS KESİNTİSİ", BES = "BES KESİNTİSİ";
export const ICRA: ReadonlySet<string> = new Set(["HACİZ KESİNTİSİ", "NAFAKA KESİNTİSİ"]);
const CIKIS: ReadonlySet<string> = new Set(["İHBAR TAZMİNATI", "YILLIK İZİN ÜCRETİ", "YILLIK İZİN ÜCRETİ (BRÜT)"]);

/** `kolon`: gun, fm1, fm2, "o:ÖDEME" ya da "k:KESİNTİ". Boş metin elle girilen değeri kaldırır, otomatik değer geri gelir; çıkış ödemelerinde (ihbar, izin ücreti) tutarı siler. */
export function puantajYaz(p: PuantajGirdi, kolon: string, t: string, tekrarli: ReadonlySet<string>): PuantajGirdi {
  const y = structuredClone(p);
  if (kolon === "gun") {
    y.primGunuElle = t !== "";
    if (t !== "") y.primGunu = Number(sayiMetni(t));
    return y;
  }
  if (kolon === "fm1") { y.fm1Saat = sayiMetni(t || "0"); return y; }
  if (kolon === "fm2") { y.fm2Saat = sayiMetni(t || "0"); return y; }
  const ad = kolon.slice(2);
  if (tekrarli.has(kolon)) {
    const e = new Set(y.elleTekrar ?? []);
    if (t === "") e.delete(kolon); else e.add(kolon);
    y.elleTekrar = [...e];
  }
  const kurus = metindenKurus(t || "0");
  if (kolon.startsWith("o:")) {
    if (CIKIS.has(ad)) y.cikisElle = true;
    y.odemeler = { ...y.odemeler, [ad]: kurus };
  } else {
    if (ad === AVANS) y.avansElle = t !== "";
    if (ad === BES) y.besElle = t !== "";
    if (ICRA.has(ad)) y.icraElle = t !== "";
    y.kesintiler = { ...y.kesintiler, [ad]: kurus };
  }
  return y;
}
/** Hücredeki değer elle mi girilmiş (değilse izin, avans, BES, icra ya da önceki aydan otomatik gelir). */
export function elleMi(p: PuantajGirdi, kolon: string, tekrarli: ReadonlySet<string>): boolean {
  if (kolon === "gun") return !!p.primGunuElle;
  const ad = kolon.slice(2);
  if (kolon === `k:${AVANS}`) return !!p.avansElle;
  if (kolon === `k:${BES}`) return !!p.besElle;
  if (kolon.startsWith("k:") && ICRA.has(ad)) return !!p.icraElle;
  return tekrarli.has(kolon) ? (p.elleTekrar ?? []).includes(kolon) : true;
}

/**
 * e-Bildirge V2 XML üretimi (saf: node ya da veritabanı bağımlılığı yok). Hem sunucu/masaüstü dosya yazımı hem de
 * arayüzdeki XML önizlemesi bu işlevi kullanır; böylece önizleme üretilen dosyayla birebir aynıdır.
 */
import { D } from "@bordro/motor";
import type { AphbVerisi } from "./tipler.js";

export const buyuk = (s: string) => s.trim().toLocaleUpperCase("tr-TR");
export const kacis = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const ozn = (ad: string, v: string | number | null | undefined) => (v == null || v === "" ? "" : ` ${ad}="${kacis(String(v))}"`);

/** Tek şubenin e-Bildirge V2 XML'i (UTF-8). Sicil yoksa hata. */
export function aphbXml(v: AphbVerisi, subeId: number): string {
  const s = v.subeler.find((x) => x.subeId === subeId);
  if (!s) throw new Error("Bu şubenin bu ay bordrosu yok");
  if (!s.isyeri) throw new Error(`Şube ${s.subeKod}: SGK işyeri sicil numarası eksik/geçersiz (26 hane)`);
  if (!s.bildirgeler.length) throw new Error(`Şube ${s.subeKod}: bildirilecek sigortalı yok`);
  const vergi = (v.vergiNo ?? "").replace(/\D/g, "");
  const y: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', "<AYLIKBILDIRGELER>"];
  y.push(`  <ISYERI${ozn("ISYERISICIL", s.isyeri.sicil)}${ozn("KONTROLNO", s.isyeri.kontrolNo)}${ozn("ISYERIARACINO", s.isyeri.araciNo)}`
    + `${ozn("ISYERIUNVAN", buyuk(v.unvan).slice(0, 50))}${ozn("ISYERIADRES", (v.adres || "-").trim().slice(0, 50))}${ozn("ISYERIVERGINO", vergi || null)}/>`);
  y.push(`  <BORDRO TAHAKKUKNEDEN="A" BELGEMAHIYET="A" DONEMAY="${v.ay}" DONEMYIL="${v.yil}"/>`);
  for (const b of s.bildirgeler) {
    y.push(`  <BILDIRGELER BELGETURU="${b.belgeTuru}" KANUN="${b.kanun}">`, "    <SIGORTALILAR>");
    for (const g of b.sigortalilar) {
      y.push(`      <SIGORTALI${ozn("SIRA", g.sira)}${ozn("SIGORTALISICIL", g.sigortaliSicil)}${ozn("TCKNO", g.tckno)}`
        + `${ozn("AD", g.ad.slice(0, 18))}${ozn("SOYAD", g.soyad.slice(0, 18))}${ozn("PEK", g.pek)}`
        + `${D(g.primIkramiye).isZero() ? "" : ozn("PRIM_IKRAMIYE", g.primIkramiye)}${ozn("GUN", g.gun)}`
        + `${ozn("GIRISGUN", g.girisGun)}${ozn("CIKISGUN", g.cikisGun)}`
        + `${g.eksikGunSayisi ? ozn("EKSIKGUNNEDENI", g.eksikGunNedeni ? Number(g.eksikGunNedeni) : null) + ozn("EKSIKGUNSAYISI", g.eksikGunSayisi) : ""}`
        + `${ozn("ISTENCIKISNEDENI", g.istenCikisNedeni ? Number(g.istenCikisNedeni) : null)}${ozn("MESLEKKOD", g.meslekKod)}/>`);
    }
    y.push("    </SIGORTALILAR>", "  </BILDIRGELER>");
  }
  y.push("</AYLIKBILDIRGELER>", "");
  return y.join("\n");
}


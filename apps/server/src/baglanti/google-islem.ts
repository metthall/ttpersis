/** Kurumsal Google hesabının işleri: Drive, Takvim, Tablolar ve gelen e-posta okuma. Belirteç ve hata düzeni google/oauth.ts'dedir. */
import { gunEkle, istanbulTarihi, type Oge } from "@bordro/db/akis";
import type { Havuz } from "@bordro/db-pg";
import { driveDosyaYukle, driveListele } from "../google/drive.js";
import { baglantiSatiriOku, googleIstek } from "../google/oauth.js";
import { sheetKimligiCoz, sheetOkuYetkili } from "../google/sheets.js";
import { googleEtkinlikleriListele, tumGunBitis } from "../google/takvim.js";
import { hata422 } from "./depo.js";
import { isoTarih, kisalt, tablodanKayitlar } from "./kayit.js";
import { metinAl, satirAl, sayiAl, type Cagri } from "./tipler.js";

export type GoogleIslem = (x: Omit<Cagri, "b" | "s">) => Promise<Oge[]>;
const JSON_BASLIK = { "content-type": "application/json" };

interface Parca { mimeType?: string; filename?: string; body?: { data?: string; size?: number }; parts?: Parca[]; headers?: Array<{ name: string; value: string }> }
interface Ileti { id: string; internalDate?: string; snippet?: string; payload?: Parca }
export interface Eposta { postaId: string; gonderen: string; konu: string; zaman: Date; metin: string; ozet: string; ekler: string[] }
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const htmlDuz = (s: string) => s.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]*>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();
function gez(p: Parca | undefined, l: { duz: string[]; html: string[]; ekler: string[] }): typeof l {
  if (!p) return l;
  if (p.filename) l.ekler.push(p.filename);
  else if (p.body?.data && /^text\/(plain|html)$/i.test(p.mimeType ?? "")) {
    const cs = /charset="?([\w-]+)/i.exec(p.headers?.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "")?.[1] ?? "utf-8", veri = Buffer.from(p.body.data, "base64url");
    let m: string; try { m = new TextDecoder(cs).decode(veri); } catch { m = veri.toString("utf8"); }
    (/plain/i.test(p.mimeType!) ? l.duz : l.html).push(m);
  }
  for (const x of p.parts ?? []) gez(x, l);
  return l;
}
export async function epostaOku(db: Havuz, id: string, tam = true): Promise<Eposta> {
  if (!/^[\w-]{6,40}$/.test(id)) throw hata422("E-posta numarası geçersiz");
  const r = await googleIstek<Ileti>(db, "gmailOku", `${GMAIL}/${id}?${tam ? "format=full" : "format=metadata&metadataHeaders=From&metadataHeaders=Subject"}`);
  const baslik = (ad: string) => r.payload?.headers?.find((h) => h.name.toLowerCase() === ad)?.value ?? "", g = gez(r.payload, { duz: [], html: [], ekler: [] });
  return { postaId: r.id, gonderen: baslik("from"), konu: baslik("subject") || "(Konusuz)", zaman: new Date(Number(r.internalDate ?? Date.now())), ozet: htmlDuz(r.snippet ?? ""), metin: kisalt(g.duz.join("\n").trim() || htmlDuz(g.html.join("\n"))), ekler: g.ekler };
}
export async function epostaAra(db: Havuz, q: string, enCok: number): Promise<string[]> {
  const l: string[] = []; let sayfa: string | undefined;
  do {
    const r = await googleIstek<{ messages?: Array<{ id: string }>; nextPageToken?: string }>(db, "gmailOku", `${GMAIL}?maxResults=${Math.min(100, enCok - l.length)}&q=${encodeURIComponent(q)}${sayfa ? `&pageToken=${encodeURIComponent(sayfa)}` : ""}`);
    l.push(...(r.messages ?? []).map((x) => x.id)); sayfa = r.nextPageToken;
  } while (sayfa && l.length < enCok);
  return l;
}

export const googleIslemleri: Record<string, GoogleIslem> = {
  async drive_ara({ db, g }) {
    return (await driveListele(db, { klasorId: null, arama: metinAl(g, "arama") })).filter((x) => !x.klasor).slice(0, sayiAl(g, "enCok", 50, 100))
      .map((x): Oge => ({ dosyaId: x.id, dosyaAdi: x.ad, adres: x.url, degisme: x.guncelleme?.slice(0, 10) ?? null }));
  },
  async drive_dosya_yaz({ db, kimlik, ip, g }) {
    const ad = metinAl(g, "dosyaAdi", true), csv = /\.csv$/i.test(ad);
    const r = await driveDosyaYukle(db, kimlik, ip, { ad: /\.\w{1,5}$/.test(ad) ? ad : `${ad}.txt`, mimeType: csv ? "text/csv" : "text/plain", icerik: Buffer.from(`${csv ? "\uFEFF" : ""}${metinAl(g, "icerik", true)}`), klasorId: metinAl(g, "klasorId") || null });
    return [{ dosyaId: r.id, dosyaAdi: r.ad, adres: r.url }];
  },
  async google_takvim_oku({ db, g, bugun }) {
    return (await googleEtkinlikleriListele(db, { bas: bugun, son: gunEkle(bugun, sayiAl(g, "gun", 7, 366)) }))
      .map((x): Oge => ({ etkinlik: x.baslik, baslangic: x.baslangic.slice(0, 10), saat: x.tumGun ? "" : x.baslangic.slice(11, 16), bitis: x.bitis ? (x.tumGun ? gunEkle(x.bitis, -1) : x.bitis.slice(0, 10)) : null, adres: x.url }));
  },
  async google_takvime_ekle({ db, g }) {
    const gun = isoTarih(metinAl(g, "tarih", true)).slice(0, 10), saat = metinAl(g, "saat").replace(".", ":");
    if (saat && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(saat)) throw hata422(`Saat anlaşılmadı: ${saat} (09:30 gibi yazın)`);
    const bas = saat ? new Date(`${gun}T${saat.padStart(5, "0")}:00+03:00`) : null, zaman = (d: Date) => ({ dateTime: d.toISOString(), timeZone: "Europe/Istanbul" });
    const takvim = (await baglantiSatiriOku(db))?.varsayilan_takvim_id || "primary";
    const r = await googleIstek<{ htmlLink?: string }>(db, "takvim", `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(takvim)}/events`, { method: "POST", headers: JSON_BASLIK, body: JSON.stringify({
      summary: metinAl(g, "baslik", true), description: metinAl(g, "aciklama"), start: bas ? zaman(bas) : { date: gun }, end: bas ? zaman(new Date(bas.getTime() + sayiAl(g, "dakika", 60, 1440) * 60_000)) : { date: tumGunBitis(gun) },
    }) });
    return [{ adres: r.htmlLink ?? null }];
  },
  async google_tablo_oku({ db, g }) {
    const t = await sheetOkuYetkili(db, metinAl(g, "tablo", true), metinAl(g, "sayfa") || null);
    return tablodanKayitlar(t!.sutunlar, t!.satirlar).slice(0, sayiAl(g, "enCok", 5000, 20_000));
  },
  async google_tabloya_ekle({ db, g }) {
    const { spreadsheetId, gid } = sheetKimligiCoz(metinAl(g, "tablo", true)), kok = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`;
    let sayfa = metinAl(g, "sayfa");
    if (!sayfa) {
      const l = (await googleIstek<{ sheets?: Array<{ properties?: { sheetId?: number; title?: string } }> }>(db, "sheets", `${kok}?fields=sheets.properties(sheetId,title)`)).sheets ?? [];
      sayfa = (l.find((x) => String(x.properties?.sheetId) === gid) ?? l[0])?.properties?.title ?? "";
    }
    // RAW: "=" ile başlayan değer formül olarak çalışmasın
    await googleIstek(db, "sheets", `${kok}/values/${encodeURIComponent(`'${sayfa.replace(/'/g, "''")}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", headers: JSON_BASLIK, body: JSON.stringify({ values: [satirAl(g, "hucreler").map((x) => (/^-?\d{1,15}(\.\d+)?$/.test(x) && !/^-?(0\d|\d{1,3}\.\d{3}$)/.test(x) ? Number(x) : x))] }) });
    return [{ sayfaAdi: sayfa }];
  },
  async gmail_ara({ db, g }) {
    const l: Oge[] = [], idler = await epostaAra(db, metinAl(g, "arama", true), sayiAl(g, "enCok", 20, 100));
    for (let i = 0; i < idler.length; i += 5) l.push(...(await Promise.all(idler.slice(i, i + 5).map((id) => epostaOku(db, id, false)))).map((x): Oge => ({ postaId: x.postaId, gonderen: x.gonderen, konu: x.konu, tarih: istanbulTarihi(x.zaman), ozet: x.ozet })));
    return l;
  },
  async gmail_oku({ db, g }) {
    const x = await epostaOku(db, metinAl(g, "postaId", true));
    return [{ postaId: x.postaId, gonderen: x.gonderen, konu: x.konu, tarih: istanbulTarihi(x.zaman), metin: x.metin, ekler: x.ekler.join(", ") }];
  },
};

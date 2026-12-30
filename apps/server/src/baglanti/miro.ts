/** Miro REST v2: pano arama/okuma/açma, yapışkan not ve kart. */
import type { Oge } from "@bordro/db/akis";
import { hata422, servisIstek, SERVIS_ADRESI, type Sir } from "./depo.js";
import { isoTarih, kisalt } from "./kayit.js";
import { metinAl, satirAl, sayiAl, type Islem } from "./tipler.js";

interface Pano { id: string; name: string; description?: string; viewLink?: string }
interface MiroOge { id: string; type: string; data?: { content?: string; title?: string; description?: string }; position?: { y?: number }; geometry?: { height?: number } }
const istek = <T>(s: Sir, yol: string, yontem = "GET", govde?: unknown): Promise<T> => servisIstek<T>(`${SERVIS_ADRESI.miro}${yol}`, { ad: "Miro", yontem, govde, sirlar: [s.anahtar ?? ""], basliklar: { authorization: `Bearer ${s.anahtar ?? ""}` } });
export function panoNo(v: string): string {
  const x = /\/board\/([^/?#]+)/.exec(v)?.[1] ?? v.trim();
  let id: string; try { id = decodeURIComponent(x); } catch { id = x; }
  if (!/^[\w=+-]{5,60}$/.test(id)) throw hata422("Miro panosu anlaşılmadı; panonun bağlantısını yapıştırın");
  return encodeURIComponent(id);
}
const kacis = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const duz = (s: string) => s.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();

async function ogeler(s: Sir, pano: string, enCok: number): Promise<MiroOge[]> {
  const l: MiroOge[] = []; let imlec: string | undefined;
  do {
    const r = await istek<{ data: MiroOge[]; cursor?: string }>(s, `/boards/${pano}/items?limit=50${imlec ? `&cursor=${encodeURIComponent(imlec)}` : ""}`);
    l.push(...r.data); imlec = r.data.length ? r.cursor : undefined;
  } while (imlec && l.length < enCok);
  return l.slice(0, enCok);
}
/** Yeni öğeler var olanların altına konur; hiçbir şeyin üstünü örtmez. */
const altY = async (s: Sir, pano: string): Promise<number> => (await ogeler(s, pano, 1000)).reduce((y, x) => Math.max(y, (x.position?.y ?? 0) + (x.geometry?.height ?? 200) / 2 + 200), 0);

export const miroIslemleri: Record<string, Islem> = {
  async miro_pano_ara({ s, g }) {
    const enCok = sayiAl(g, "enCok", 20, 200), arama = metinAl(g, "arama").slice(0, 500), l: Oge[] = [];
    for (let bas = 0; l.length < enCok; bas += 50) {
      const r = await istek<{ data: Pano[] }>(s, `/boards?limit=50&offset=${bas}&sort=last_modified${arama ? `&query=${encodeURIComponent(arama)}` : ""}`);
      l.push(...r.data.map((p): Oge => ({ panoId: p.id, panoAdi: p.name, aciklama: p.description ?? "", adres: p.viewLink ?? null })));
      if (r.data.length < 50) break;
    }
    return l.slice(0, enCok);
  },
  async miro_pano_oku({ s, g }) {
    return (await ogeler(s, panoNo(metinAl(g, "panoId", true)), sayiAl(g, "enCok", 200, 2000)))
      .map((x): Oge => ({ ogeId: x.id, ogeTuru: x.type, yazi: kisalt(duz([x.data?.title, x.data?.content, x.data?.description].filter(Boolean).join("\n"))) })).filter((x) => x.yazi);
  },
  async miro_pano_ac({ s, g }) {
    const p = await istek<Pano>(s, "/boards", "POST", { name: metinAl(g, "baslik", true).slice(0, 60), description: metinAl(g, "aciklama").slice(0, 300) });
    return [{ panoId: p.id, panoAdi: p.name, adres: p.viewLink ?? null }];
  },
  async miro_not_ekle({ s, g }) {
    const pano = panoNo(metinAl(g, "panoId", true)), renk = metinAl(g, "renk") || "light_yellow", notlar = satirAl(g, "notlar").filter(Boolean);
    if (notlar.length > 60) throw hata422(`Bir kerede en çok 60 not eklenir (${notlar.length} satır var)`);
    const y0 = await altY(s, pano);
    const govde = notlar.map((n, i) => ({ type: "sticky_note", data: { content: kacis(kisalt(n, 4000)), shape: "square" }, style: { fillColor: renk }, position: { x: (i % 5) * 220, y: y0 + Math.floor(i / 5) * 220 } }));
    for (let i = 0; i < govde.length; i += 20) await istek(s, `/boards/${pano}/items/bulk`, "POST", govde.slice(i, i + 20));
    return [{ notSayisi: notlar.length }];
  },
  async miro_kart_ekle({ s, g }) {
    const pano = panoNo(metinAl(g, "panoId", true)), tarih = metinAl(g, "tarih"), aciklama = metinAl(g, "aciklama");
    const son = tarih ? `${isoTarih(tarih).slice(0, 10)}T09:00:00Z` : null;
    const r = await istek<MiroOge>(s, `/boards/${pano}/cards`, "POST", { data: { title: kacis(metinAl(g, "baslik", true)), ...(aciklama ? { description: kacis(aciklama) } : {}), ...(son ? { dueDate: son } : {}) }, position: { x: 0, y: await altY(s, pano) } });
    return [{ ogeId: r.id }];
  },
};
export const miroDene = async (s: Sir): Promise<string> => { const r = await istek<{ total?: number; data: Pano[] }>(s, "/boards?limit=1"); return `Bağlandı: ${r.total ?? r.data.length} pano görünüyor`; };

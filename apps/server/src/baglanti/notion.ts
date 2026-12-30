/** Notion (API 2026-12-01): arama, sayfa okuma/yazma, tablo okuma/satır ekleme. */
import type { Deger, Oge } from "@bordro/db/akis";
import { hata422, servisHatasi, servisIstek, SERVIS_ADRESI, type Sir } from "./depo.js";
import { alanAdi, isoTarih, kisalt } from "./kayit.js";
import { ciftAl, metinAl, sayiAl, type Islem } from "./tipler.js";

type J = Record<string, unknown>;
interface Zengin { plain_text?: string }
interface Oz { id?: string; name?: string; type: string; [k: string]: unknown }
interface Sayfa { id: string; object: string; url?: string; last_edited_time?: string; title?: Zengin[]; properties?: Record<string, Oz> }

const istek = <T = J>(s: Sir, yol: string, yontem = "GET", govde?: unknown): Promise<T> => servisIstek<T>(`${SERVIS_ADRESI.notion}${yol}`, {
  ad: "Notion", yontem, govde, sirlar: [s.anahtar ?? ""], basliklar: { authorization: `Bearer ${s.anahtar ?? ""}`, "notion-version": "2026-12-01" },
});
/** Bağlantıdan ya da çıplak numaradan UUID */
export function notionNo(v: string): string {
  const yol = v.trim().replace(/[?#].*$/, ""), m = [...yol.replace(/-/g, "").matchAll(/[0-9a-f]{32}(?![0-9a-f])/gi)].at(-1)?.[0].toLowerCase();
  if (!m) throw hata422("Notion bağlantısı anlaşılmadı; sayfanın ya da tablonun bağlantısını yapıştırın");
  return `${m.slice(0, 8)}-${m.slice(8, 12)}-${m.slice(12, 16)}-${m.slice(16, 20)}-${m.slice(20)}`;
}
const yazi = (l: unknown): string => (Array.isArray(l) ? (l as Zengin[]).map((x) => x.plain_text ?? "").join("") : "");
const baslikOku = (p: Sayfa): string => yazi(p.title) || yazi(Object.values(p.properties ?? {}).find((x) => x.type === "title")?.title) || "(Başlıksız)";

/** Notion özelliğini düz değere çevirir. */
export function ozellikOku(o: Oz): Deger {
  const v = o[o.type] as unknown, ad = (x: unknown) => String((x as { name?: string | null } | null)?.name ?? "");
  switch (o.type) {
    case "title": case "rich_text": return kisalt(yazi(v));
    case "number": return v as number | null;
    case "checkbox": return v ? "EVET" : "HAYIR";
    case "select": case "status": return v ? ad(v) : null;
    case "multi_select": case "people": case "files": return (v as unknown[] | null ?? []).map(ad).filter(Boolean).join(", ");
    case "date": return v ? String((v as { start?: string }).start ?? "") : null;
    case "relation": return (v as unknown[] | null ?? []).length;
    case "formula": case "rollup": { const f = v as Oz | null; return f ? (f.type === "array" ? (f.array as Oz[]).map((x) => ozellikOku(x)).join(", ") : f.type === "date" ? ozellikOku({ type: "date", date: f.date }) : f.type === "boolean" ? (f.boolean ? "EVET" : "HAYIR") : (f[f.type] as Deger) ?? null) : null; }
    case "created_by": case "last_edited_by": return ad(v);
    case "unique_id": { const u = v as { prefix?: string | null; number?: number }; return `${u.prefix ? `${u.prefix}-` : ""}${u.number ?? ""}`; }
    default: return v === null || v === undefined ? null : typeof v === "object" ? kisalt(JSON.stringify(v), 2000) : (v as Deger);
  }
}
const PARCA = 2000;
const zengin = (s: string): J[] => { const l: J[] = []; for (let i = 0; i < s.length && l.length < 100; i += PARCA) l.push({ type: "text", text: { content: s.slice(i, i + PARCA) } }); return l; };
/** Yazılan değeri sütunun türüne çevirir. */
export function ozellikYaz(ad: string, tur: string, v: string): J {
  switch (tur) {
    case "title": case "rich_text": return { [tur]: zengin(v) };
    case "number": { const n = Number(/,\d+$/.test(v) ? v.replace(/\./g, "").replace(",", ".") : v); if (!v || !Number.isFinite(n)) throw hata422(`“${ad}” sütunu sayı ister: ${v}`); return { number: n }; }
    case "select": case "status": return { [tur]: { name: v } };
    case "multi_select": return { multi_select: v.split(",").map((x) => x.trim()).filter(Boolean).map((name) => ({ name })) };
    case "date": return { date: { start: isoTarih(v) } };
    case "checkbox": return { checkbox: /^(evet|true|1|x)$/i.test(v) };
    case "url": case "email": case "phone_number": return { [tur]: v };
    default: throw hata422(`“${ad}” sütununa programdan yazılamaz`);
  }
}

interface Kaynak { id: string; properties: Record<string, Oz> }
/** Verilen numara tablonun kendisi (data source) ya da onu taşıyan veritabanı olabilir. */
async function tabloBul(s: Sir, no: string): Promise<Kaynak> {
  try { return await istek<Kaynak>(s, `/data_sources/${no}`); } catch (e) {
    if (!/\((404|400)/.test((e as Error).message)) throw e;
    const d = await istek<{ data_sources?: Array<{ id: string }> }>(s, `/databases/${no}`);
    if (!d.data_sources?.[0]) throw servisHatasi("Notion: bu veritabanında tablo yok");
    return istek<Kaynak>(s, `/data_sources/${d.data_sources[0].id}`);
  }
}
const sonuc = (p: Sayfa): Oge[] => [{ notionId: p.id, adres: p.url ?? null }];

export const notionIslemleri: Record<string, Islem> = {
  async notion_ara({ s, g }) {
    const enCok = sayiAl(g, "enCok", 20, 500), l: Oge[] = []; let imlec: string | undefined;
    do {
      const r = await istek<{ results: Sayfa[]; has_more: boolean; next_cursor: string | null }>(s, "/search", "POST", { query: metinAl(g, "arama"), page_size: Math.min(100, enCok - l.length), sort: { direction: "descending", timestamp: "last_edited_time" }, ...(imlec ? { start_cursor: imlec } : {}) });
      l.push(...r.results.map((x): Oge => ({ notionId: x.id, baslik: baslikOku(x), notionTuru: x.object === "page" ? "SAYFA" : "TABLO", adres: x.url ?? null, degisme: x.last_edited_time?.slice(0, 10) ?? null })));
      imlec = r.has_more ? r.next_cursor ?? undefined : undefined;
    } while (imlec && l.length < enCok);
    return l.slice(0, enCok);
  },
  async notion_sayfa_oku({ s, g }) {
    const id = notionNo(metinAl(g, "sayfaId", true)), r = await istek<{ markdown?: string; truncated?: boolean }>(s, `/pages/${id}/markdown`);
    return [{ notionId: id, icerik: kisalt(r.markdown ?? "") + (r.truncated ? "\n(Sayfa uzun, devamı getirilmedi)" : "") }];
  },
  async notion_tablo_oku({ s, g }) {
    const t = await tabloBul(s, notionNo(metinAl(g, "tabloId", true))), enCok = sayiAl(g, "enCok", 200, 5000), l: Oge[] = []; let imlec: string | undefined;
    const adlar = Object.keys(t.properties), suz = adlar.map((x) => `filter_properties[]=${encodeURIComponent(t.properties[x]!.id ?? x)}`).join("&");
    do {
      const r = await istek<{ results: Sayfa[]; has_more: boolean; next_cursor: string | null }>(s, `/data_sources/${t.id}/query?${suz}`, "POST", { page_size: Math.min(100, enCok - l.length), ...(imlec ? { start_cursor: imlec } : {}) });
      l.push(...r.results.filter((x) => x.object === "page").map((x): Oge => ({ notionId: x.id, adres: x.url ?? null, ...Object.fromEntries(Object.entries(x.properties ?? {}).map(([ad, o]) => [alanAdi(ad), ozellikOku(o)])) })));
      imlec = r.has_more ? r.next_cursor ?? undefined : undefined;
    } while (imlec && l.length < enCok);
    return l.slice(0, enCok);
  },
  async notion_sayfa_ac({ s, g }) {
    const icerik = metinAl(g, "icerik");
    return sonuc(await istek<Sayfa>(s, "/pages", "POST", { parent: { page_id: notionNo(metinAl(g, "ustSayfa", true)) }, properties: { title: { title: zengin(metinAl(g, "baslik", true)) } }, ...(icerik ? { markdown: icerik } : {}) }));
  },
  async notion_sayfaya_ekle({ s, g }) {
    const id = notionNo(metinAl(g, "sayfaId", true));
    await istek(s, `/pages/${id}/markdown`, "PATCH", { type: "insert_content", insert_content: { content: metinAl(g, "icerik", true), position: { type: "end" } } });
    return [{ notionId: id }];
  },
  async notion_tabloya_ekle({ s, g }) {
    const t = await tabloBul(s, notionNo(metinAl(g, "tabloId", true))), oz: J = {}, icerik = metinAl(g, "icerik"), kucuk = (x: string) => x.toLocaleLowerCase("tr");
    const bas = Object.entries(t.properties).find(([, x]) => x.type === "title")?.[0];
    if (!bas) throw servisHatasi("Notion: tabloda başlık sütunu yok");
    oz[bas] = ozellikYaz(bas, "title", metinAl(g, "baslik", true));
    for (const [ad, v] of ciftAl(g, "degerler")) {
      const k = Object.keys(t.properties).find((x) => kucuk(x) === kucuk(ad));
      if (!k) throw hata422(`Notion tablosunda “${ad}” sütunu yok; sütunlar: ${Object.keys(t.properties).join(", ")}`);
      if (v) oz[k] = ozellikYaz(k, t.properties[k]!.type, v);
    }
    return sonuc(await istek<Sayfa>(s, "/pages", "POST", { parent: { type: "data_source_id", data_source_id: t.id }, properties: oz, ...(icerik ? { markdown: icerik } : {}) }));
  },
};
export const notionDene = async (s: Sir): Promise<string> => `Bağlandı: ${(await istek<{ name?: string | null; bot?: { workspace_name?: string | null } }>(s, "/users/me")).bot?.workspace_name ?? "Notion"}`;

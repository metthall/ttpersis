/**
 * Claude bağlantısı: `/api/v1/mcp` (MCP, HTTP). Araçlar API uçlarıyla bire birdir ve AYNI kapıdan geçer (anahtar, grup, sınır, günlük); hesap yapmaz, yazmaz.
 * Durumsuz: her istek kendi başına yetkilenir. Eski (2025) ve yeni (2026-07-28) MCP istemcilerini SDK karşılar.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { jsonGovde } from "../http.js";

export type AracCagrisi = (yol: string) => Promise<{ kod: number; govde: Record<string, unknown> }>;
const no = (aciklama: string) => z.number().int().positive().max(1e14).describe(aciklama);

export function mcpSunucusu(acik: (grup: string) => boolean, cagir: AracCagrisi): McpServer {
  const s = new McpServer({ name: "hr-studio", title: "TT Persis (salt okunur)", version: "1.0.0" }, {
    instructions: "TT Persis bordro programının salt okunur deneme bağlantısı. Para alanları kuruştur (100 kuruş = 1 TL), yanıtta TL yaz. Yalnız araçların döndürdüğü veriyi aktar; bordro, vergi veya tazminat hesabı yapma, eksik veriyi tahmin etme. Personel adı, ücret, TC ve IBAN bu bağlantıda yoktur.",
  });
  const arac = <T extends z.ZodRawShape>(grup: string, ad: string, title: string, description: string, girdi: T, yol: (g: z.output<z.ZodObject<T>>) => string): void => {
    if (!acik(grup)) return;
    s.registerTool(ad, { title, description, inputSchema: z.object(girdi), annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } }, async (g) => {
      const r = await cagir(yol(g as z.output<z.ZodObject<T>>));
      return r.kod === 200 ? { content: [{ type: "text" as const, text: JSON.stringify(r.govde) }] } : { content: [{ type: "text" as const, text: String(r.govde.mesaj) }], isError: true };
    });
  };
  const firma = { firma_id: no("Firma numarası (firma_listesi aracındaki id)") };
  arac("firma", "firma_listesi", "Firma listesi", "Bu anahtarın görebildiği firmalar: id, kod, unvan.", {}, () => "/firmalar");
  arac("firma", "sube_listesi", "Şube listesi", "Bir firmanın şubeleri (SGK işyerleri): id, kod, ad, il, ilçe.", firma, (g) => `/firmalar/${g.firma_id}/subeler`);
  arac("firma", "lokasyon_listesi", "Lokasyon listesi", "Bir firmanın çalışma lokasyonları (mağaza, ofis, depo).", firma, (g) => `/firmalar/${g.firma_id}/lokasyonlar`);
  arac("parametre", "yasal_parametreler", "Yasal parametreler", "Bir yılın asgari ücreti, SGK taban ve tavanı, gelir vergisi dilimleri, damga oranı. Tutarlar kuruştur.", { yil: z.number().int().min(2000).max(2099).describe("Yıl, ör. 2026") }, (g) => `/parametreler/${g.yil}`);
  arac("izin", "izin_bakiyesi", "İzin bakiyesi", "Personel numarasıyla yıllık izin: hak edilen, kullanılan, kalan gün.", { personel_id: no("TT Persis personel numarası") }, (g) => `/personel/${g.personel_id}/izin-bakiye`);
  arac("rapor", "rapor_listesi", "Rapor listesi", "Rapor Merkezi'ndeki raporların adları (içerik yok).", {}, () => "/raporlar");
  return s;
}

export async function mcpIstegi(istek: IncomingMessage, yanit: ServerResponse, acik: (grup: string) => boolean, cagir: AracCagrisi): Promise<void> {
  const govde = istek.method === "POST" ? await jsonGovde(istek) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(istek.headers)) if (v !== undefined && k !== "authorization" && k !== "cookie" && k !== "content-length" && k !== "transfer-encoding") headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  const iptal = new AbortController();
  yanit.once("close", () => { if (!yanit.writableFinished) iptal.abort(); });
  const h = createMcpHandler(() => mcpSunucusu(acik, cagir));
  try {
    const r = await h.fetch(new Request(`http://yerel${istek.url}`, { method: istek.method, headers, signal: iptal.signal, ...(govde ? { body: JSON.stringify(govde) } : {}) }), { parsedBody: govde });
    r.headers.forEach((v, k) => yanit.setHeader(k, v));
    yanit.writeHead(r.status);
    if (r.body) await pipeline(Readable.fromWeb(r.body as ReadableStream), yanit).catch(() => undefined); else yanit.end();   // istemci keserse akış biter
  } finally { await h.close(); }
}

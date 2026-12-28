import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpHatasi } from "./kimlik.js";

export function jsonYanit(y: ServerResponse, durum: number, govde: unknown): void {
  const veri = JSON.stringify(govde);
  y.writeHead(durum, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(veri) });
  y.end(veri);
}

export const GOVDE_SINIRI = 1024 * 1024;

export async function jsonGovde<T = Record<string, unknown>>(istek: IncomingMessage): Promise<T> {
  const tur = istek.headers["content-type"] ?? "";
  if (!/^application\/json\b/i.test(tur)) throw new HttpHatasi(415, "json-gerekli", "Content-Type application/json olmalı");
  const parcalar: Buffer[] = [];
  let boyut = 0;
  for await (const p of istek) {
    boyut += (p as Buffer).length;
    if (boyut > GOVDE_SINIRI) throw new HttpHatasi(413, "govde-cok-buyuk");
    parcalar.push(p as Buffer);
  }
  try {
    const v = JSON.parse(Buffer.concat(parcalar).toString("utf8") || "{}");
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as T;
  } catch {
    throw new HttpHatasi(400, "gecersiz-json");
  }
}

export function cerezOku(istek: IncomingMessage, ad: string): string | null {
  for (const parca of (istek.headers.cookie ?? "").split(";")) {
    const [k, ...v] = parca.trim().split("=");
    if (k === ad) return decodeURIComponent(v.join("="));
  }
  return null;
}

export const sayiParam = (v: string | undefined, ad = "id"): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpHatasi(400, "gecersiz-parametre", `${ad} geçersiz`);
  return n;
};

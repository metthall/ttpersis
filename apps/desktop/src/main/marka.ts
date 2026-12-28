/** Firma marka kiti IPC işleyicileri. */
import { readFileSync, statSync } from "node:fs";
import { LOGO_AZAMI, logoKaydet, markaGetir, markaKaydet, type Veritabani } from "@bordro/db";
import { BrowserWindow, dialog, type OpenDialogOptions } from "electron";
import type { Api, Kanal } from "../shared/api";

type MarkaKanali = Extract<Kanal, `marka:${string}`>;
type Isleyiciler = {
  [K in MarkaKanali]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

export const logoDataUrl = (logo: Uint8Array, tur: string) => `data:image/${tur};base64,${Buffer.from(logo).toString("base64")}`;

export function logoDosyasindan(vt: Veritabani, firmaId: number, yol: string): void {
  if (statSync(yol).size > LOGO_AZAMI) throw new Error("Logo en çok 1 MB olabilir");
  logoKaydet(vt, firmaId, readFileSync(yol));
}

export function markaIsleyicileri(vtAl: () => Veritabani): Isleyiciler {
  return {
    "marka:getir": (firmaId) => {
      const m = markaGetir(vtAl(), firmaId);
      return { renk: m.renk, altBilgi: m.altBilgi, logo: m.logo && m.logoTuru ? logoDataUrl(m.logo, m.logoTuru) : null };
    },
    "marka:kaydet": (firmaId, ayar) => markaKaydet(vtAl(), firmaId, ayar),
    "marka:logoSec": async (firmaId) => {
      const o: OpenDialogOptions = { title: "Firma logosu", properties: ["openFile"], filters: [{ name: "Resim", extensions: ["png", "jpg", "jpeg"] }] };
      const w = BrowserWindow.getFocusedWindow();
      const r = w ? await dialog.showOpenDialog(w, o) : await dialog.showOpenDialog(o);
      if (r.canceled || !r.filePaths[0]) return false;
      logoDosyasindan(vtAl(), firmaId, r.filePaths[0]);
      return true;
    },
    "marka:logoSil": (firmaId) => logoKaydet(vtAl(), firmaId, null),
  };
}

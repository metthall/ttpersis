/**
 * Persis AI 8 uzman araç paketini tek nesnede toplar ve ad çakışmasını açılışta denetler.
 */
import type { Arac } from "../arac-ortak.js";
import { BELGE_ARACLARI } from "./belge.js";
import { IS_HUKUKU_ARACLARI } from "./is-hukuku.js";
import { MEVZUAT_ARACLARI } from "./mevzuat.js";
import { PERAKENDE_ARACLARI } from "./perakende.js";
import { PYTHON_ANALIZ_ARACLARI } from "./python-analiz.js";
import { SGK_ARACLARI } from "./sgk.js";
import { URETIM_ARACLARI } from "./uretim.js";
import { VERGI_ARACLARI } from "./vergi.js";

const PAKETLER = [
  SGK_ARACLARI,
  VERGI_ARACLARI,
  IS_HUKUKU_ARACLARI,
  MEVZUAT_ARACLARI,
  PYTHON_ANALIZ_ARACLARI,
  PERAKENDE_ARACLARI,
  URETIM_ARACLARI,
  BELGE_ARACLARI,
];

const birlesik: Record<string, Arac> = {};
for (const paket of PAKETLER) {
  for (const [ad, def] of Object.entries(paket)) {
    if (ad in birlesik) throw new Error(`Çakışan araç adı: ${ad}`);
    birlesik[ad] = def;
  }
}

export const PAKET_ARACLARI: Record<string, Arac> = birlesik;
export const PAKET_ARAC_SAYISI = Object.keys(PAKET_ARACLARI).length;

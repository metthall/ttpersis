import { readFileSync } from "node:fs";
import { migrasyonDosyalari, uygulananlar } from "@bordro/db-pg";
import { jsonYanit } from "../http.js";
import type { Rota } from "../sunucu.js";

export const SURUM: string = (() => {
  try { return String(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version); } catch { return "?"; }
})();

export const saglikRotasi: Rota = {
  yontem: "GET",
  desen: "/api/saglik",
  oturum: false,
  async yurut({ db, yanit }) {
    try {
      await db.query("SELECT 1");
      const uyg = await uygulananlar(db);
      const beklenen = migrasyonDosyalari().length;
      const surum = uyg.length ? Math.max(...uyg.map((u) => u.surum)) : 0;
      const guncel = surum === beklenen;
      jsonYanit(yanit, guncel ? 200 : 503, { durum: guncel ? "ok" : "sema-geride", surum: SURUM, sema: surum, beklenen, ...(process.env.TT_EV_KOPYASI === "1" ? { ev: true } : {}), ...(process.env.TT_DENEME_VERITABANI === "1" ? { deneme: true } : {}) });
    } catch {
      jsonYanit(yanit, 503, { durum: "veritabani-yok" });
    }
  },
};

/**
 * Beyannameler — SQLite sürücüsüne bağlı ince katman. Hesap ve XML üretimi `beyanname-saf.ts` içindedir
 * (sürücüden bağımsız; PostgreSQL sunucusu da aynı kodu kullanır, böylece iki yolun çıktısı aynıdır).
 */
import { bordroGetir } from "./bordro.js";
import { aphbVerisiG, muhsgkVerisiG, muhsgkXmlG, type BeyannameGirdisi, type PersonelEk } from "./beyanname-saf.js";
import { iki } from "./bordro-saf.js";
import { CIKISLAR_SQLITE } from "./tazminat-saf.js";
import type { AphbVerisi, MuhsgkVerisi } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export * from "./beyanname-saf.js";

export function aphbVerisi(vt: Veritabani, firmaId: number, yil: number, ay: number): AphbVerisi {
  return aphbVerisiG(beyannameGirdisiSqlite(vt, firmaId, yil, ay), firmaId, yil, ay);
}

/** SQLite'tan beyanname girdisi. */
export function beyannameGirdisiSqlite(vt: Veritabani, firmaId: number, yil: number, ay: number): BeyannameGirdisi {
  const firma = vt.tek<BeyannameGirdisi["firma"]>(
    "SELECT unvan, adres, vergi_no, vergi_dairesi_kodu, telefon, eposta FROM firma WHERE id = :f", { f: firmaId });
  if (!firma) throw new Error("Firma bulunamadı");
  return {
    firma, donem: bordroGetir(vt, firmaId, yil, ay),
    personel: vt.tum<PersonelEk>("SELECT id, tc_kimlik_no, sgk_sicil_no, meslek_kodu, cikis_nedeni, kanun_no, ucret_tipi FROM personel WHERE firma_id = :f", { f: firmaId }),
    subeler: vt.tum<BeyannameGirdisi["subeler"][number]>("SELECT id, kod, ad, sgk_sicil_no, isveren_istisna_orani FROM sube WHERE firma_id = :f ORDER BY kod", { f: firmaId }),
    kidemDamgaKurus: vt.tek<{ t: number | null }>(
      `SELECT SUM(c.kidem_damga_kurus) t FROM ${CIKISLAR_SQLITE} c JOIN personel p ON p.id = c.personel_id
       WHERE p.firma_id = :f AND substr(c.cikis_tarihi, 1, 7) = :d`, { f: firmaId, d: `${yil}-${iki(ay)}` })?.t ?? 0,
  };
}

export function muhsgkVerisi(vt: Veritabani, firmaId: number, yil: number, ay: number): MuhsgkVerisi {
  return muhsgkVerisiG(beyannameGirdisiSqlite(vt, firmaId, yil, ay), firmaId, yil, ay);
}

export function muhsgkXml(vt: Veritabani, firmaId: number, yil: number, ay: number): { xml: string; uyarilar: string[] } {
  return muhsgkXmlG(beyannameGirdisiSqlite(vt, firmaId, yil, ay), firmaId, yil, ay);
}


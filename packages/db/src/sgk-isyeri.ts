/**
 * SGK işyeri sicil eşleştirmesi: resmi SGK tahakkuk listesindeki 26 haneli işyeri numarası ↔ program şubesi.
 * Şubenin `sgk_sicil_no` alanına yazılır (denetim izli); dolu alan varsayılan olarak korunur.
 */
import { guncelle } from "./kayitlar.js";
import type { Veritabani } from "./veritabani.js";

export interface SgkIsyeriEslesmesi {
  firmaId: number;
  subeKod: string;
  sgkSicil: string;
}

export function sgkIsyeriEslestir(
  vt: Veritabani, eslesmeler: SgkIsyeriEslesmesi[], ustuneYaz = false,
): { yazilan: number; ayni: number; atlanan: number; bulunamayan: string[] } {
  return vt.islem(() => {
    let yazilan = 0, ayni = 0, atlanan = 0;
    const bulunamayan: string[] = [];
    for (const e of eslesmeler) {
      const sicil = e.sgkSicil.replace(/\D/g, "");
      if (sicil.length < 20) throw new Error(`${e.subeKod}: SGK sicil numarası 26 haneli olmalı`);
      const s = vt.tek<{ id: number; sgk_sicil_no: string | null }>(
        "SELECT id, sgk_sicil_no FROM sube WHERE firma_id = :f AND kod = :k", { f: e.firmaId, k: e.subeKod });
      if (!s) { bulunamayan.push(`${e.firmaId}/${e.subeKod}`); continue; }
      const mevcut = (s.sgk_sicil_no ?? "").replace(/\D/g, "");
      if (mevcut === sicil) { ayni++; continue; }
      if (mevcut && !ustuneYaz) { atlanan++; continue; }
      guncelle(vt, "sube", s.id, { sgk_sicil_no: sicil });
      yazilan++;
    }
    return { yazilan, ayni, atlanan, bulunamayan };
  });
}

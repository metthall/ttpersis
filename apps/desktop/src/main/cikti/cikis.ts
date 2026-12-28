/** İşten çıkış hesap dökümü (A4 dikey PDF); şablon ortak: @bordro/db/cikti-cikis. */
import { writeFile } from "node:fs/promises";
import { cikisGetir, markaGetir, type Veritabani } from "@bordro/db";
import { cikisDokumuHtml, type CikisBilgi } from "@bordro/db/cikti-cikis";
import { antet } from "@bordro/db/cikti-ortak";
import { BrowserWindow, dialog, shell } from "electron";
import { pdfUret } from "./index";

/** Çıkış dökümünü PDF olarak üretir; `hedef` yoksa kaydetme penceresi açar. */
export async function cikisDokumu(
  vt: Veritabani, personelId: number, secenek: { hedef?: string; ac?: boolean; pencere?: BrowserWindow | null } = {},
): Promise<string | null> {
  const h = cikisGetir(vt, personelId);
  if (!h) throw new Error("Bu personelin kayıtlı işten çıkışı yok");
  const personel = vt.tek<CikisBilgi["personel"] & { firma_id: number; sube_id: number }>("SELECT * FROM personel WHERE id = :id", { id: personelId })!;
  const firma = vt.tek<CikisBilgi["firma"]>("SELECT unvan, vergi_dairesi, vergi_no FROM firma WHERE id = :id", { id: personel.firma_id })!;
  const sube = vt.tek<{ kod: string; ad: string }>("SELECT kod, ad FROM sube WHERE id = :id", { id: personel.sube_id }) ?? null;
  let hedef = secenek.hedef;
  if (!hedef) {
    const ops = {
      title: "Çıkış hesap dökümünü PDF olarak kaydet",
      defaultPath: `cikis ${personelId} ${h.girdi.cikisTarihi}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    };
    const r = secenek.pencere ? await dialog.showSaveDialog(secenek.pencere, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    hedef = r.filePath;
  }
  const a = antet(markaGetir(vt, personel.firma_id));
  await writeFile(hedef, await pdfUret(cikisDokumuHtml(h, { firma, personel, sube }, a), false, a.altBilgi));
  if (secenek.ac ?? true) void shell.openPath(hedef);
  return hedef;
}

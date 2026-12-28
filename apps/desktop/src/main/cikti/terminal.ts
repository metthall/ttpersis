/** Terminal çıktısı PDF'i: koyu zemin, monospace, renkli satır türleri (arayüzdeki terminal görünümü). */
import { terminalHtml } from "../../shared/terminal-html";
import { pdfUret } from "./index";

export async function terminalPdf(komut: string, satirlar: Array<{ t: string; m: string }>, secenek: { dikey?: boolean; acik?: boolean } = {}): Promise<Buffer> {
  return pdfUret(terminalHtml(komut, satirlar, secenek), !secenek.dikey, "");
}

/** Terminal çıktısı PDF'inin HTML'i (masaüstü: Electron printToPDF; web: tarayıcı yazdırma → "PDF olarak kaydet"). Saf işlev, bağımlılık yok. */
export interface TerminalSatir { t: string; m: string }
export interface TerminalPdfSecenek { dikey?: boolean; acik?: boolean }

const kacis = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const KOYU = { zemin: "#1f1e1b", yazi: "#c9c5bb", ust: "#8b877d", baslik: "#f2efe8", cizgi: "#4a483f", renk: { komut: "#f2efe8", cikti: "#c9c5bb", uyari: "#f0b44c", ok: "#6fcf97", ipucu: "#8b877d" } };
const ACIK = { zemin: "#faf8f3", yazi: "#3a3834", ust: "#6b675d", baslik: "#1f1e1b", cizgi: "#cfcabd", renk: { komut: "#1f1e1b", cikti: "#3a3834", uyari: "#a8610a", ok: "#1e7a45", ipucu: "#7a766b" } };


export function terminalHtml(komut: string, satirlar: TerminalSatir[], secenek: TerminalPdfSecenek = {}): string {
  const T = secenek.acik ? ACIK : KOYU;
  const govde = satirlar.map((s) => `<div style="color:${(T.renk as Record<string, string>)[s.t] ?? T.renk.cikti};${s.t === "ipucu" ? "font-style:italic;" : ""}">${s.t === "komut" ? '<span style="color:#d97757">❯ </span>' : ""}${kacis(s.m) || "&nbsp;"}</div>`).join("");
  const zaman = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    @page { size: A4 ${secenek.dikey ? "portrait" : "landscape"}; margin: 10mm; }
    html, body { margin: 0; background: ${T.zemin}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: "IBM Plex Mono", Consolas, "Courier New", monospace; font-size: 8.4pt; line-height: 1.45; padding: 8mm; color: ${T.yazi}; }
    .ust { color: ${T.ust}; font-size: 7.4pt; border-bottom: 1px dotted ${T.cizgi}; padding-bottom: 3mm; margin-bottom: 4mm; }
    .ust b { color: ${T.baslik}; }
    .g { white-space: pre-wrap; word-break: break-word; }
  </style></head><body>
    <div class="ust"><b>TT Persis terminal</b> · ${kacis(zaman)} · ${kacis(komut)}</div>
    <div class="g">${govde}</div>
  </body></html>`;
}

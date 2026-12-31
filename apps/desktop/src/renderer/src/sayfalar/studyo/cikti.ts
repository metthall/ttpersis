import { toast } from "sonner";
import a4Css from "./a4-stil.css?inline";

const BASKI_CSS = `
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; font-family: Inter, system-ui, sans-serif; }
.studyo-a4-tuval { box-shadow: none !important; margin: 0 auto !important; transform: none !important; }
.tpl-live-block { border-color: transparent !important; background: transparent !important; padding-left: 0 !important; padding-right: 0 !important; margin-left: 0 !important; margin-right: 0 !important; margin-top: 0 !important; }
.tpl-live-block::before { display: none !important; }
.alan-cip { font-family: inherit !important; font-weight: inherit !important; font-size: 0 !important; background: none !important; border: 0 !important; padding: 0 !important; color: inherit !important; }
.alan-cip::after { content: attr(data-ornek); font-size: var(--sf, 10.5pt); }
`;

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;

function belgeHtmlUret(baslik: string, sayfaHtml: string, onizlemeEkCss = ""): string {
  const guvenliBaslik = baslik.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] ?? c));
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8">${CSP_META}<title>${guvenliBaslik}</title><style>${a4Css}\n${BASKI_CSS}\n${onizlemeEkCss}</style></head><body>${sayfaHtml}</body></html>`;
}

/** CSP-uyumlu yazdırma: gizli sandbox iframe + srcdoc (inline script içermez). */
export function a4Yazdir(baslik: string, sayfaEl: HTMLElement | null): void {
  if (!sayfaEl) return;
  const kopya = sayfaEl.cloneNode(true) as HTMLElement;
  kopya.style.transform = "";
  kopya.style.zoom = "";
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.setAttribute("sandbox", "allow-modals");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 30_000);
    }
  };
  iframe.srcdoc = belgeHtmlUret(baslik, kopya.outerHTML);
  document.body.appendChild(iframe);
}

/** Tek başına tarayıcıda açılabilir, sıkı CSP'li A4 HTML dosyası indirir. */
export function htmlIndir(dosyaAdi: string, sayfaEl: HTMLElement | null): void {
  if (!sayfaEl) return;
  const kopya = sayfaEl.cloneNode(true) as HTMLElement;
  kopya.style.transform = "";
  kopya.style.zoom = "";
  const ekCss = "body{background:#f1f5f9;padding:24px;overflow:auto}.studyo-a4-tuval{box-shadow:0 12px 32px rgba(0,0,0,.15)!important}";
  const html = belgeHtmlUret(dosyaAdi, kopya.outerHTML, ekCss);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const temizAd = dosyaAdi.replace(/[\\/:*?"<>|\r\n\t\s]+/g, "-").slice(0, 100) || "belge";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${temizAd}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Kaydedilmiş şablonun gerçek `.docx` dosyasını indirir; hata olursa uygulama sekmesini bozmadan bildirir. */
export async function sablonDocxIndir(sablonId: number): Promise<void> {
  if (!Number.isSafeInteger(sablonId) || sablonId <= 0) {
    toast.error("Geçersiz şablon kimliği.");
    return;
  }
  try {
    await window.api["sablon:disaAktar"](sablonId);
  } catch {
    toast.error("Şablon indirilemedi. Yetkinizi ve bağlantınızı kontrol edin.");
  }
}

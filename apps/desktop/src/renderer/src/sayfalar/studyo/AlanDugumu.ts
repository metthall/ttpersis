import { Node, mergeAttributes } from "@tiptap/core";
import { alanEtiketi, ornekDeger } from "./alanlar";

/** Önizleme sırasında `alan` çiplerinin gösterdiği canlı sözlüğü dışarıdan beslemek için hafif kayıt. */
let canliVeri: Record<string, string> | null = null;
export function studyoCanliVeriAyarla(veri: Record<string, string> | null): void {
  canliVeri = veri;
}
export function studyoDegerBul(ad: string): string {
  if (canliVeri && Object.prototype.hasOwnProperty.call(canliVeri, ad)) return canliVeri[ad] || "—";
  return ornekDeger(ad);
}

/** İç içe sözlüğü `personel.ad_soyad -> "Deniz Örnek"` biçiminde düzleştirir. */
export function sozlukDuzlestir(veri: Record<string, unknown> | null): Record<string, string> | null {
  if (!veri) return null;
  const sonuc: Record<string, string> = {};
  const gez = (obj: Record<string, unknown>, onek: string) => {
    for (const [k, v] of Object.entries(obj)) {
      const anahtar = onek ? `${onek}.${k}` : k;
      if (v && typeof v === "object" && !Array.isArray(v)) gez(v as Record<string, unknown>, anahtar);
      else if (v !== undefined && v !== null) sonuc[anahtar] = String(v);
    }
  };
  gez(veri, "");
  return sonuc;
}

/** Satır içi alan çipi: Word şablonunda `{{ ad }}` olur. Önizleme kipinde CSS ile `data-ornek` değerini gösterir. */
export const AlanDugumu = Node.create({
  name: "alan",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      ad: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-alan") ?? "",
        renderHTML: (a) => ({ "data-alan": a.ad, "data-ornek": studyoDegerBul(String(a.ad)) }),
      },
    };
  },
  parseHTML() { return [{ tag: "span[data-alan]" }]; },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("span");
      dom.className = "alan-cip";
      dom.contentEditable = "false";
      const ad = String(node.attrs.ad);
      dom.dataset.alan = ad;
      dom.dataset.ornek = studyoDegerBul(ad);
      dom.textContent = alanEtiketi(ad);
      dom.title = ad;
      return {
        dom,
        ignoreMutation: () => true,
        stopEvent: () => false,
        update: (yeni) => {
          if (yeni.type !== node.type) return false;
          const yad = String(yeni.attrs.ad);
          dom.dataset.alan = yad;
          dom.dataset.ornek = studyoDegerBul(yad);
          dom.textContent = alanEtiketi(yad);
          dom.title = yad;
          return true;
        },
      };
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes({ class: "alan-cip" }, HTMLAttributes), alanEtiketi(String(node.attrs.ad))];
  },
});

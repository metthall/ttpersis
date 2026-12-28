import { Node, mergeAttributes } from "@tiptap/core";
import { alanEtiketi, ornekDeger } from "./alanlar";

/** Satır içi alan çipi: Word şablonunda `{{ ad }}` olur. Önizleme kipinde CSS ile örnek değeri gösterir (`data-ornek`). */
export const AlanDugumu = Node.create({
  name: "alan",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { ad: { default: "", parseHTML: (el) => el.getAttribute("data-alan") ?? "", renderHTML: (a) => ({ "data-alan": a.ad, "data-ornek": ornekDeger(String(a.ad)) }) } };
  },
  parseHTML() { return [{ tag: "span[data-alan]" }]; },
  /** Elle yazılan DOM düğümü: tarayıcı yazarken çipin içine metin sokup çift çip üretmesin (atom düğümler için bilinen sorun). */
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("span");
      dom.className = "alan-cip";
      dom.contentEditable = "false";
      dom.dataset.alan = String(node.attrs.ad);
      dom.dataset.ornek = ornekDeger(String(node.attrs.ad));
      dom.textContent = alanEtiketi(String(node.attrs.ad));
      dom.title = String(node.attrs.ad);
      return { dom, ignoreMutation: () => true, stopEvent: () => false };
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes({ class: "alan-cip" }, HTMLAttributes), alanEtiketi(String(node.attrs.ad))];
  },
});

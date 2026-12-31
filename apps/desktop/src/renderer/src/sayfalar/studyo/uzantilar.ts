import { Mark, Node, mergeAttributes } from "@tiptap/core";
import { YAZI_TIPLERI } from "./tipler";

export interface StudyoBlokOzellikleri {
  blokTipi: string;
  etiket: string;
  hiza: "" | "left" | "center" | "right" | "justify";
  zemin: string;
  altBosluk: number;
}

const GECERLI_HIZA = new Set(["", "left", "center", "right", "justify"]);
const GECERLI_YAZI = new Set<string>(YAZI_TIPLERI);
const RENK_RE = /^(?:#[0-9A-Fa-f]{6}|rgb\(\s*(?:25[0-5]|2[0-4]\d|1?\d{1,2})\s*,\s*(?:25[0-5]|2[0-4]\d|1?\d{1,2})\s*,\s*(?:25[0-5]|2[0-4]\d|1?\d{1,2})\s*\))$/;
const PUNTO_RE = /^\d+(?:\.\d+)?pt$/;

const guvenliZemin = (v: unknown): string => {
  const s = String(v ?? "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) || s === "transparent" ? s : "transparent";
};
const guvenliHiza = (v: unknown): StudyoBlokOzellikleri["hiza"] => {
  const s = String(v ?? "").trim();
  return GECERLI_HIZA.has(s) ? (s as StudyoBlokOzellikleri["hiza"]) : "";
};
const guvenliBosluk = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 6;
  return Math.max(0, Math.min(48, Math.round(n)));
};
const guvenliRenk = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return RENK_RE.test(s) ? s : null;
};
const guvenliPunto = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return PUNTO_RE.test(s) ? s : null;
};
const guvenliYazi = (v: unknown): string | null => {
  const s = String(v ?? "").trim().replace(/^['"]|['"]$/g, "");
  return GECERLI_YAZI.has(s) ? s : null;
};

/** Modüler İK içerik bloğu (başlık bandı, personel tablosu, onay matrisi vb.). İçindeki bloklar doğrudan düzenlenir. */
export const StudyoBlokDugumu = Node.create({
  name: "studyoBlok",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      blokTipi: { default: "ozel", parseHTML: (el) => el.getAttribute("data-blok-tipi") ?? "ozel" },
      etiket: { default: "Blok", parseHTML: (el) => el.getAttribute("data-blok-etiket") ?? "Blok" },
      hiza: { default: "", parseHTML: (el) => guvenliHiza(el.getAttribute("data-blok-hiza")) },
      zemin: { default: "transparent", parseHTML: (el) => guvenliZemin(el.getAttribute("data-blok-zemin")) },
      altBosluk: { default: 6, parseHTML: (el) => guvenliBosluk(el.getAttribute("data-blok-bosluk")) },
    };
  },
  parseHTML() { return [{ tag: "div[data-studyo-blok]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    const a = node.attrs as StudyoBlokOzellikleri;
    const zemin = guvenliZemin(a.zemin);
    const hiza = guvenliHiza(a.hiza);
    const bosluk = guvenliBosluk(a.altBosluk);
    const stiller: string[] = [];
    if (hiza) stiller.push(`text-align:${hiza}`);
    if (zemin !== "transparent") stiller.push(`background:${zemin};padding:8px 10px;border-radius:4px`);
    stiller.push(`margin-bottom:${bosluk}px`);
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-studyo-blok": "1",
        "data-blok-tipi": a.blokTipi,
        "data-blok-etiket": a.etiket,
        "data-blok-hiza": hiza,
        "data-blok-zemin": zemin,
        "data-blok-bosluk": String(bosluk),
        class: "tpl-live-block",
        style: stiller.join(";"),
      }),
      0,
    ];
  },
});

/** Vurgu / bilgi kutusu (KVKK bilgilendirmesi, tebliğ/tebellüğ beyanı vb.). */
export const CalloutDugumu = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML() { return [{ tag: "div.a4-callout" }]; },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { class: "a4-callout" }), 0];
  },
});

/** Yazdırırken ve .docx'e aktarırken sayfa sonu oluşturan blok düğümü. */
export const SayfaSonuDugumu = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML() { return [{ tag: "div[data-page-break]" }]; },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-page-break": "1", class: "a4-page-break", contenteditable: "false" }), "— Sayfa Sonu —"];
  },
});

/** Satır içi renk, vurgu rengi, punto ve yazı tipi işareti (CSS enjeksiyonuna karşı beyaz listeli). */
export const MetinBicimMark = Mark.create({
  name: "textStyle",
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => guvenliRenk(el.style.color),
        renderHTML: (a) => {
          const r = guvenliRenk(a.color);
          return r ? { style: `color: ${r}` } : {};
        },
      },
      backgroundColor: {
        default: null,
        parseHTML: (el) => guvenliRenk(el.style.backgroundColor),
        renderHTML: (a) => {
          const r = guvenliRenk(a.backgroundColor);
          return r ? { style: `background-color: ${r}` } : {};
        },
      },
      fontSize: {
        default: null,
        parseHTML: (el) => guvenliPunto(el.style.fontSize),
        renderHTML: (a) => {
          const p = guvenliPunto(a.fontSize);
          return p ? { style: `font-size: ${p}` } : {};
        },
      },
      fontFamily: {
        default: null,
        parseHTML: (el) => guvenliYazi(el.style.fontFamily),
        renderHTML: (a) => {
          const y = guvenliYazi(a.fontFamily);
          return y ? { style: `font-family: '${y}'` } : {};
        },
      },
    };
  },
  parseHTML() {
    return [{
      tag: "span",
      getAttrs: (el) => (el instanceof HTMLElement && (guvenliRenk(el.style.color) || guvenliRenk(el.style.backgroundColor) || guvenliPunto(el.style.fontSize) || guvenliYazi(el.style.fontFamily)) ? {} : false),
    }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes), 0];
  },
});

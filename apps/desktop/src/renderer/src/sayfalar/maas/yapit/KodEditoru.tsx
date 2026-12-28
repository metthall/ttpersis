/** Python kod editörü (CodeMirror 6): renkli söz dizimi, satır numarası, parantez eşleme/kapatma, otomatik tamamlama (veri/maas/kaynak adları). */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { python } from "@codemirror/lang-python";
import { tags as t } from "@lezer/highlight";

export interface KodEditoruAraci { ekle: (metin: string) => void; odak: () => void }
interface Props {
  deger: string; onDeger: (v: string) => void; onCalistir: () => void; onBicimle: () => void;
  /** Otomatik tamamlamada `veri["…"]` olarak önerilecek kaynak adları. */
  kaynakAdlari: string[]; yaziBoyutu: number; kaydir: boolean;
}

const STIL = `
.kod-ed{--k-anahtar:#a626a4;--k-metin:#2f7d32;--k-sayi:#b45309;--k-yorum:#8a8f98;--k-islev:#1d63c4;--k-sinif:#b8860b;--k-islec:#0e7490;--k-yerlesik:#c2410c}
.dark .kod-ed{--k-anahtar:#d58bf0;--k-metin:#9ece6a;--k-sayi:#ffb86b;--k-yorum:#7d8590;--k-islev:#7aa2f7;--k-sinif:#e5c07b;--k-islec:#56b6c2;--k-yerlesik:#ff9e64}
.kod-ed .cm-editor{height:100%;background:var(--ed-inset,transparent);border-radius:6px;border:1px solid var(--border,#ccc)}
.kod-ed .cm-editor.cm-focused{outline:2px solid color-mix(in srgb,var(--primary,#f47d5c) 40%,transparent)}
.kod-ed .cm-scroller{font-family:"IBM Plex Mono",ui-monospace,monospace;line-height:1.55}
.kod-ed .cm-gutters{background:transparent;border:none;color:var(--k-yorum)}
.kod-ed .cm-activeLine,.kod-ed .cm-activeLineGutter{background:color-mix(in srgb,currentColor 6%,transparent)}
.kod-ed .cm-selectionBackground{background:color-mix(in srgb,var(--primary,#f47d5c) 30%,transparent)!important}
.kod-ed .cm-matchingBracket{background:color-mix(in srgb,var(--primary,#f47d5c) 25%,transparent);outline:1px solid var(--k-yorum)}
`;

const vurgu = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.moduleKeyword, t.definitionKeyword], color: "var(--k-anahtar)", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "var(--k-metin)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--k-sayi)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--k-yorum)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: "var(--k-islev)" },
  { tag: [t.className, t.definition(t.className)], color: "var(--k-sinif)" },
  { tag: [t.operator, t.punctuation, t.compareOperator, t.arithmeticOperator], color: "var(--k-islec)" },
  { tag: [t.standard(t.variableName), t.self], color: "var(--k-yerlesik)" },
]);

const SABIT = [
  { label: "veri", detail: "tüm kaynak tablolar", type: "variable" }, { label: "maas", detail: "maaş tablosu (yoksa None)", type: "variable" },
  { label: "cikti", detail: 'cikti["ad"] = tablo', type: "variable" }, { label: "yaz", detail: 'yaz["Yapıt"] = tablo (onayla)', type: "variable" },
  { label: "sonuc", detail: "ekranda gösterilecek tablo", type: "variable" }, { label: "pd", detail: "pandas", type: "namespace" },
  { label: "np", detail: "numpy", type: "namespace" }, { label: "plt", detail: "matplotlib.pyplot", type: "namespace" },
];

export const KodEditoru = forwardRef<KodEditoruAraci, Props>(function KodEditoru({ deger, onDeger, onCalistir, onBicimle, kaynakAdlari, yaziBoyutu, kaydir }, ref) {
  const kok = useRef<HTMLDivElement>(null);
  const gorunum = useRef<EditorView | null>(null);
  const guncel = useRef({ onDeger, onCalistir, onBicimle, kaynakAdlari });
  guncel.current = { onDeger, onCalistir, onBicimle, kaynakAdlari };
  const bolme = useRef(new Compartment());

  useImperativeHandle(ref, () => ({
    ekle: (m) => { const v = gorunum.current; if (!v) return; const a = v.state.selection.main; v.dispatch({ changes: { from: a.from, to: a.to, insert: m }, selection: { anchor: a.from + m.length } }); v.focus(); },
    odak: () => gorunum.current?.focus(),
  }), []);

  const bicimUzantilari = (): Extension => [EditorView.theme({ "&": { fontSize: `${yaziBoyutu}px` } }), kaydir ? EditorView.lineWrapping : []];

  useEffect(() => {
    if (!kok.current) return;
    const tamamla = (c: CompletionContext) => {
      const ver = c.matchBefore(/veri\[["'][^"'\]]*$/);
      if (ver) return { from: ver.from + 6, options: guncel.current.kaynakAdlari.map((a) => ({ label: a, type: "text", apply: `${a}"]` })), validFor: /^[^"'\]]*$/ };
      const s = c.matchBefore(/\w+/);
      if (!s || (s.from === s.to && !c.explicit)) return null;
      return { from: s.from, options: SABIT, validFor: /^\w*$/ };
    };
    const v = new EditorView({
      parent: kok.current,
      state: EditorState.create({
        doc: deger,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
          python(), syntaxHighlighting(vurgu), autocompletion(), EditorState.languageData.of(() => [{ autocomplete: tamamla }]),
          keymap.of([
            { key: "Mod-Enter", run: () => { guncel.current.onCalistir(); return true; } },
            { key: "Shift-Alt-f", run: () => { guncel.current.onBicimle(); return true; } },
            ...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap,
          ]),
          bolme.current.of(bicimUzantilari()),
          EditorView.updateListener.of((u) => { if (u.docChanged) guncel.current.onDeger(u.state.doc.toString()); }),
        ],
      }),
    });
    gorunum.current = v;
    return () => { v.destroy(); gorunum.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { gorunum.current?.dispatch({ effects: bolme.current.reconfigure(bicimUzantilari()) }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [yaziBoyutu, kaydir]);
  // Dışarıdan değişen metin (örnek betik, biçimleme): editörü eşitle
  useEffect(() => {
    const v = gorunum.current;
    if (v && v.state.doc.toString() !== deger) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: deger } });
  }, [deger]);

  return <div className="kod-ed min-h-40 flex-1 overflow-hidden"><style>{STIL}</style><div ref={kok} className="h-full" /></div>;
});

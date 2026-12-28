/**
 * Ölçü dili formül editörü (CodeMirror 6, MIT): renklendirme, eşleşen parantez, otomatik tamamlama (fonksiyonlar, [alanlar],
 * kayıtlı ölçüler, "değerler"), parametre ipucu, fonksiyon/alan üstüne gelince açıklama, hatanın yerini kırmızı çizme.
 * Dilin kendisi @bordro/db/olcu-dili'dedir; bu bileşen yalnız arayüzdür.
 */
import { useEffect, useRef } from "react";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, snippetCompletion, startCompletion,
  type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { Compartment, EditorState, StateField } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, placeholder as yerTutucu, showTooltip, type Tooltip } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { FONKSIYONLAR, buyukHarf, fonksiyonBul, imzaKonumu, imzaMetni } from "@bordro/db/olcu-dili";

export interface EditorAlani { id: string; ad: string; tur: "boyut" | "olcu"; aciklama?: string }
export interface EditorFonksiyonu { ad: string; parametreler: string[]; aciklama?: string | null; ornek?: string }
export interface EditorBaglami {
  alanlar: EditorAlani[];
  /** Kayıtlı ölçü adları (aynı kaynak). */
  olculer: Array<{ ad: string; aciklama?: string | null }>;
  /** Kullanıcı fonksiyonları. */
  fonksiyonlar: EditorFonksiyonu[];
  /** Fonksiyon gövdesi yazılırken parametre adları. */
  yereller?: string[];
  /** "metin" tamamlaması için bir alanın değerleri. */
  degerler?: (alanId: string) => Promise<Array<string | number>>;
  /** Hata (yer bilgisiyle) ya da null. */
  dogrula?: (ifade: string) => { mesaj: string; bas: number; son: number } | null;
}

// ---------- Renklendirme ----------
const AD = /[A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]*/;
const formulDili = StreamLanguage.define<{ x: null }>({
  name: "olcu",
  startState: () => ({ x: null }),
  token(akis) {
    if (akis.eatSpace()) return null;
    if (akis.match("//")) { akis.skipToEnd(); return "yorum"; }
    if (akis.match(/^"(?:[^"]|"")*"?/)) return "metin";
    if (akis.match(/^\[[^\]]*\]?/)) return "alan";
    if (akis.match(/^\d+(?:[.,]\d+)?/)) return "sayi";
    if (akis.match(AD)) {
      const ad = akis.current();
      if (akis.peek() === "(" || /^\s*\(/.test(akis.string.slice(akis.pos))) return fonksiyonBul(ad) ? "fonk" : "kfonk";
      return "yerel";
    }
    if (akis.match(/^(<=|>=|<>|!=|[-+*/=<>])/)) return "islem";
    akis.next();
    return null;
  },
  tokenTable: {
    yorum: tags.comment, metin: tags.string, alan: tags.propertyName, sayi: tags.number,
    fonk: tags.function(tags.variableName), kfonk: tags.special(tags.variableName), yerel: tags.variableName, islem: tags.operator,
  },
});
const vurgu = HighlightStyle.define([
  { tag: tags.function(tags.variableName), color: "var(--primary)", fontWeight: "600" },
  { tag: tags.special(tags.variableName), color: "#7c3aed", fontWeight: "600" },
  { tag: tags.propertyName, color: "#0369a1" },
  { tag: tags.string, color: "#b45309" },
  { tag: tags.number, color: "#15803d" },
  { tag: tags.operator, color: "var(--muted-foreground)" },
  { tag: tags.comment, color: "var(--muted-foreground)", fontStyle: "italic" },
  { tag: tags.variableName, color: "#be185d" },
]);
const tema = EditorView.theme({
  "&": { fontSize: "13px", border: "1px solid var(--border)", borderRadius: "8px", background: "var(--background)" },
  "&.cm-focused": { outline: "2px solid var(--ring)", outlineOffset: "-1px" },
  ".cm-content": { fontFamily: "ui-monospace, Consolas, monospace", padding: "8px 4px", caretColor: "var(--foreground)" },
  ".cm-line": { color: "var(--foreground)" },
  ".cm-scroller": { lineHeight: "1.6" },
  ".cm-matchingBracket": { background: "color-mix(in srgb, var(--primary) 20%, transparent)", outline: "none" },
  ".cm-nonmatchingBracket": { color: "var(--destructive)" },
  ".cm-tooltip": { border: "1px solid var(--border)", background: "var(--popover)", color: "var(--popover-foreground)", borderRadius: "8px",
    boxShadow: "0 6px 20px rgb(0 0 0 / .12)", overflow: "hidden" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "inherit", maxHeight: "16rem" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "2px 8px !important" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { background: "var(--accent)", color: "var(--accent-foreground)" },
  ".cm-completionDetail": { marginLeft: "8px", fontStyle: "normal", opacity: ".6", fontSize: "11px" },
  ".cm-completionInfo": { padding: "6px 8px", maxWidth: "22rem", fontSize: "12px" },
  ".cm-placeholder": { color: "var(--muted-foreground)" },
  ".cm-diagnostic": { fontSize: "12px" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--destructive)", textUnderlineOffset: "3px" },
  ".olcu-ipucu": { padding: "4px 8px", fontSize: "12px", maxWidth: "28rem" },
  ".olcu-ipucu b": { color: "var(--primary)" },
  ".olcu-ipucu .aciklama": { color: "var(--muted-foreground)", marginTop: "2px" },
});

// ---------- Yardımcılar ----------
type Bilgi = { ad: string; parametreler: string[]; aciklama: string; ornek?: string; kullanici?: boolean; grup?: string };
function fonksiyonBilgisi(ad: string, b: EditorBaglami): Bilgi | null {
  const h = fonksiyonBul(ad);
  if (h) return { ad: h.ad, parametreler: h.parametreler, aciklama: h.aciklama, ornek: h.ornek, grup: h.grup };
  const k = b.fonksiyonlar.find((f) => buyukHarf(f.ad) === buyukHarf(ad));
  return k ? { ad: buyukHarf(k.ad), parametreler: k.parametreler, aciklama: k.aciklama ?? "Kullanıcı fonksiyonu", ornek: k.ornek, kullanici: true } : null;
}
function bilgiKutusu(f: Bilgi, vurgulu?: number): HTMLElement {
  const d = document.createElement("div");
  d.className = "olcu-ipucu";
  const imza = document.createElement("div");
  imza.style.fontFamily = "ui-monospace, Consolas, monospace";
  imza.append(`${f.ad}(`);
  f.parametreler.forEach((p, i) => {
    if (i) imza.append("; ");
    const tekrar = f.parametreler.includes("...") ? f.parametreler.indexOf("...") : -1;
    const aktif = vurgulu !== undefined && (vurgulu === i || (tekrar >= 0 && i === tekrar - 1 && vurgulu >= i));
    if (aktif) { const s = document.createElement("b"); s.textContent = p; imza.append(s); } else imza.append(p);
  });
  imza.append(")");
  d.append(imza);
  const a = document.createElement("div");
  a.className = "aciklama";
  a.textContent = `${f.kullanici ? "Kullanıcı · " : f.grup ? `${f.grup} · ` : ""}${f.aciklama}`;
  d.append(a);
  if (f.ornek) {
    const o = document.createElement("div");
    o.className = "aciklama";
    o.style.fontFamily = "ui-monospace, Consolas, monospace";
    o.textContent = `Örnek: ${f.ornek}`;
    d.append(o);
  }
  return d;
}

/** Seçilen öneriyi yazar ve imleci kapanış işaretinin (] ya da ") dışına taşır; kapanış yoksa ekler. */
const kapanisli = (metin: string, kapa: string) => (view: EditorView, _c: Completion, from: number, to: number) => {
  const var_ = view.state.sliceDoc(to, to + 1) === kapa;
  const ek = metin + (var_ ? "" : kapa);
  view.dispatch({ changes: { from, to, insert: ek }, selection: { anchor: from + metin.length + 1 }, userEvent: "input.complete" });
};

function tamamla(bag: () => EditorBaglami) {
  return async (c: CompletionContext): Promise<CompletionResult | null> => {
    const b = bag();
    const satir = c.state.sliceDoc(0, c.pos);
    // [alan / ölçü
    const koseli = /\[([^\]"]*)$/.exec(satir);
    if (koseli) {
      const from = c.pos - koseli[1]!.length;
      const options: Completion[] = [
        ...b.alanlar.map((a) => ({
          label: a.id, detail: a.ad, type: a.tur === "olcu" ? "variable" : "property", apply: kapanisli(a.id, "]"),
          info: a.aciklama ?? `${a.ad} — ${a.tur === "olcu" ? "ölçü (toplam düzeyinde varsayılan toplamasıyla)" : "boyut (koşulda ya da toplama içinde)"}`,
          boost: a.tur === "olcu" ? 1 : 0,
        })),
        ...b.olculer.map((o) => ({ label: o.ad, detail: "kayıtlı ölçü", type: "constant", apply: kapanisli(o.ad, "]"), info: o.aciklama ?? undefined, boost: 2 })),
      ];
      // Ad ile de bulunsun: "maliyet" yazınca bordro.maliyet çıksın.
      return { from, options, filter: true, validFor: /^[^\]"]*$/ };
    }
    // "metin değeri: [alan] = "...
    const tirnak = /\[([^\]]+)\]\s*(?:=|<>|!=)\s*"([^"]*)$/.exec(satir);
    if (tirnak && b.degerler) {
      const alan = b.alanlar.find((a) => a.id === tirnak[1]);
      if (!alan) return null;
      const degerler = await b.degerler(alan.id).catch(() => []);
      const from = c.pos - tirnak[2]!.length;
      return { from, options: degerler.map((v) => ({ label: String(v), type: "text", apply: kapanisli(String(v).replace(/"/g, '""'), '"') })), validFor: /^[^"]*$/ };
    }
    if (/"[^"]*$/.test(satir.replace(/"[^"]*"/g, ""))) return null;
    const kelime = c.matchBefore(/[A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]*/);
    if (!kelime && !c.explicit) return null;
    const from = kelime?.from ?? c.pos;
    const fonk = (f: Bilgi, boost = 0): Completion => snippetCompletion(`${f.ad}(${f.parametreler.length ? "${}" : ""})`, {
      label: f.ad, detail: f.kullanici ? "kullanıcı" : f.grup, type: "function", boost,
      info: () => bilgiKutusu(f),
    });
    const options: Completion[] = [
      ...FONKSIYONLAR.map((f) => fonk({ ad: f.ad, parametreler: f.parametreler, aciklama: f.aciklama, ornek: f.ornek, grup: f.grup })),
      ...b.fonksiyonlar.map((f) => fonk({ ad: buyukHarf(f.ad), parametreler: f.parametreler, aciklama: f.aciklama ?? "Kullanıcı fonksiyonu", ornek: f.ornek, kullanici: true }, 1)),
      ...(b.yereller ?? []).map((p) => ({ label: p, type: "variable", detail: "parametre", boost: 3 })),
    ];
    return { from, options, validFor: /^[A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]*$/ };
  };
}

function imzaIpucu(bag: () => EditorBaglami) {
  const hesapla = (s: EditorState): readonly Tooltip[] => {
    const sec = s.selection.main;
    if (!sec.empty) return [];
    const k = imzaKonumu(s.doc.toString(), sec.head);
    if (!k) return [];
    const f = fonksiyonBilgisi(k.ad, bag());
    if (!f) return [];
    return [{ pos: sec.head, above: true, strictSide: true, arrow: false, create: () => ({ dom: bilgiKutusu(f, k.indeks) }) }];
  };
  return StateField.define<readonly Tooltip[]>({
    create: hesapla,
    update: (d, tr) => (tr.docChanged || tr.selection ? hesapla(tr.state) : d),
    provide: (f) => showTooltip.computeN([f], (s) => s.field(f)),
  });
}

function ustundeBilgi(bag: () => EditorBaglami) {
  return hoverTooltip((view, pos) => {
    const satir = view.state.doc.lineAt(pos);
    const metin = satir.text;
    const i = pos - satir.from;
    // [alan]
    const bas = metin.lastIndexOf("[", i);
    const son = metin.indexOf("]", bas);
    if (bas >= 0 && son >= i && !metin.slice(bas, i).includes("]")) {
      const id = metin.slice(bas + 1, son).trim();
      const b = bag();
      const a = b.alanlar.find((x) => x.id === id);
      const o = b.olculer.find((x) => buyukHarf(x.ad) === buyukHarf(id));
      if (!a && !o) return null;
      return {
        pos: satir.from + bas, end: satir.from + son + 1, above: true,
        create: () => {
          const d = document.createElement("div");
          d.className = "olcu-ipucu";
          d.innerHTML = "";
          const t = document.createElement("b"); t.textContent = a ? a.ad : o!.ad; d.append(t);
          const x = document.createElement("div"); x.className = "aciklama";
          x.textContent = a ? `${a.tur === "olcu" ? "Ölçü" : "Boyut"} · ${a.aciklama ?? a.id}` : `Kayıtlı ölçü${o!.aciklama ? ` · ${o!.aciklama}` : ""}`;
          d.append(x);
          return { dom: d };
        },
      };
    }
    // FONKSİYON
    let s = i, e = i;
    while (s > 0 && /[A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]/.test(metin[s - 1]!)) s--;
    while (e < metin.length && /[A-Za-z0-9ÇĞİÖŞÜçğıöşü_%]/.test(metin[e]!)) e++;
    if (s === e) return null;
    const f = fonksiyonBilgisi(metin.slice(s, e), bag());
    if (!f) return null;
    return { pos: satir.from + s, end: satir.from + e, above: true, create: () => ({ dom: bilgiKutusu(f) }) };
  });
}

/** Çok satırlı ölçü dili editörü. */
export function FormulEditoru({ deger, degisti, baglam, yerTutucu: yer, salt = false, minYukseklik = 96, odak }: {
  deger: string;
  degisti: (v: string) => void;
  baglam: EditorBaglami;
  yerTutucu?: string;
  salt?: boolean;
  minYukseklik?: number;
  /** Dışarıdan metin eklemek için: ref.current?.ekle("...") */
  odak?: React.MutableRefObject<{ ekle: (metin: string) => void } | null>;
}) {
  const kap = useRef<HTMLDivElement>(null);
  const gorunum = useRef<EditorView | null>(null);
  const bagRef = useRef(baglam);
  bagRef.current = baglam;
  const degistiRef = useRef(degisti);
  degistiRef.current = degisti;
  const saltBolme = useRef(new Compartment());

  useEffect(() => {
    const bag = () => bagRef.current;
    const v = new EditorView({
      parent: kap.current!,
      state: EditorState.create({
        doc: deger,
        extensions: [
          history(), bracketMatching(), closeBrackets(), formulDili, syntaxHighlighting(vurgu), tema, EditorView.lineWrapping,
          yerTutucu(yer ?? "ör. BÖL(TOPLAM([bordro.maliyet]); TEKİL([bordro.kisi]); 0)"),
          autocompletion({ override: [tamamla(bag)], activateOnTyping: true, icons: false }),
          imzaIpucu(bag), ustundeBilgi(bag),
          linter((view): Diagnostic[] => {
            const metin = view.state.doc.toString();
            if (!metin.trim()) return [];
            const h = bag().dogrula?.(metin);
            if (!h) return [];
            const uz = metin.length;
            const from = Math.min(Math.max(0, h.bas), uz);
            const to = Math.min(Math.max(from + 1, h.son), uz);
            return [{ from: from === uz ? Math.max(0, uz - 1) : from, to: from === uz ? uz : to, severity: "error", message: h.mesaj }];
          }, { delay: 250 }),
          keymap.of([...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...defaultKeymap]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) degistiRef.current(u.state.doc.toString());
            // "[" yazınca listeyi aç.
            if (u.docChanged && u.transactions.some((t) => t.isUserEvent("input.type"))) {
              const p = u.state.selection.main.head;
              if (u.state.sliceDoc(p - 1, p) === "[" || u.state.sliceDoc(p - 1, p) === '"') startCompletion(u.view);
            }
          }),
          EditorView.theme({ ".cm-content, .cm-gutter": { minHeight: `${minYukseklik}px` } }),
          saltBolme.current.of(EditorState.readOnly.of(salt)),
        ],
      }),
    });
    gorunum.current = v;
    if (odak) {
      odak.current = {
        ekle: (metin) => {
          const s = v.state.selection.main;
          v.dispatch({ changes: { from: s.from, to: s.to, insert: metin }, selection: { anchor: s.from + metin.length } });
          v.focus();
        },
      };
    }
    return () => { v.destroy(); gorunum.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dışarıdan değer değişirse (başka ölçü seçildi) belgeyi değiştir.
  useEffect(() => {
    const v = gorunum.current;
    if (v && v.state.doc.toString() !== deger) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: deger } });
  }, [deger]);
  useEffect(() => {
    gorunum.current?.dispatch({ effects: saltBolme.current.reconfigure(EditorState.readOnly.of(salt)) });
  }, [salt]);

  return <div ref={kap} className="min-w-0" />;
}

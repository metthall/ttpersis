/**
 * Ofis Araçları > Belge Stüdyosu (yalnız sunucu/web sürümü): şablonları Word'e gerek kalmadan görsel editörde hazırlar.
 * Sol: alan ağacı (tıkla, imlecin yerine çip olarak girer). Orta: A4 sayfa (TipTap). Sağ: şablon ayarları ve örnek veriyle önizleme.
 * Kaydedilince kaynak (TipTap JSON) sunucuda Word şablonuna çevrilir ve Belgeler > Şablonlar'da diğer şablonlar gibi kullanılır
 * (belge üretme, özlük dosyası). Word'de hazırlanıp yüklenmiş şablonlar burada açılmaz; onlar Word'de düzenlenir.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Eye, FilePlus2, Heading1, Heading2, Italic, List, ListOrdered, Minus, Redo2, Save, Search, Table2, Underline as UnderlineIcon, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { SablonBilgisi } from "@bordro/db/tipler";
import { BELGE_TURLERI } from "@bordro/db/belge-saf";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { islemIzni } from "../lib/alan-izin";
import { AlanDugumu } from "./studyo/AlanDugumu";
import { GRUP_ADI, alanEtiketi, alanlariAc } from "./studyo/alanlar";

const hata = (e: unknown) => toast.error(hataMesaji(e));
const YAZILAR = ["Arial", "Calibri", "Times New Roman", "Georgia", "Verdana"];
const BOS = { type: "doc", content: [{ type: "paragraph" }] };

const SAYFA_CSS = `
.studyo-sayfa .ProseMirror{outline:none;min-height:100%}
.studyo-sayfa .ProseMirror p{margin:0 0 .6em}
.studyo-sayfa .ProseMirror h1{font-size:1.45em;font-weight:700;margin:0 0 .5em}
.studyo-sayfa .ProseMirror h2{font-size:1.25em;font-weight:700;margin:0 0 .5em}
.studyo-sayfa .ProseMirror h3{font-size:1.1em;font-weight:700;margin:0 0 .5em}
.studyo-sayfa .ProseMirror ul{list-style:disc;padding-left:1.4em;margin:0 0 .6em}
.studyo-sayfa .ProseMirror ol{list-style:decimal;padding-left:1.4em;margin:0 0 .6em}
.studyo-sayfa .ProseMirror table{border-collapse:collapse;width:100%;margin:0 0 .6em}
.studyo-sayfa .ProseMirror td,.studyo-sayfa .ProseMirror th{border:1px solid #444;padding:.25em .5em;vertical-align:top;min-width:2em}
.studyo-sayfa .ProseMirror th{font-weight:700;background:#f2f2f2}
.studyo-sayfa .alan-cip{background:#fde8e0;color:#a8381f;border:1px solid #f4b8a4;border-radius:3px;padding:0 .25em;font:600 .82em "IBM Plex Mono",monospace;white-space:nowrap}
.studyo-sayfa .alan-cip.ProseMirror-selectednode{outline:2px solid #a8381f}
.studyo-sayfa.onizleme .alan-cip{font-family:inherit;font-weight:inherit;font-size:0;background:none;border:0;padding:0;color:inherit}
.studyo-sayfa.onizleme .alan-cip::after{content:attr(data-ornek);font-size:var(--sf)}
`;

interface Ayar { ad: string; tur: string; aciklama: string; kenarMm: number; yazi: string; boyutPt: number }
const VARSAYILAN: Ayar = { ad: "", tur: "DİĞER", aciklama: "", kenarMm: 20, yazi: "Arial", boyutPt: 11 };

export default function BelgeStudyosu() {
  const { firma } = useCalisma();
  const yazar = islemIzni("parametre.yaz");
  const [sablonlar, setSablonlar] = useState<SablonBilgisi[]>([]);
  const [alanlar, setAlanlar] = useState<ReturnType<typeof alanlariAc>>([]);
  const [ara, setAra] = useState("");
  const [id, setId] = useState<number | null>(null);
  const [genel, setGenel] = useState(() => !firma);
  const [ayar, setAyar] = useState<Ayar>(VARSAYILAN);
  const [onizleme, setOnizleme] = useState(false);
  const [kirli, setKirli] = useState(false);
  // Sayfa (210 mm ≈ 794 px) orta alana sığmazsa küçülür; sağdan kesilmez. Kenar boşluğu 2×24 px.
  const orta = useRef<HTMLDivElement>(null);
  const [olcek, setOlcek] = useState(1);
  useEffect(() => {
    const el = orta.current;
    if (!el) return;
    const hesapla = () => setOlcek(Math.max(0.3, Math.min(1, (el.clientWidth - 48) / 794)));
    hesapla();
    const ro = new ResizeObserver(hesapla);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [uyari, setUyari] = useState<string[]>([]);

  const editor = useEditor({
    extensions: [StarterKit, TextAlign.configure({ types: ["heading", "paragraph"] }), Table.configure({ resizable: false }), TableRow, TableHeader, TableCell, AlanDugumu],
    content: BOS,
    editable: yazar,
    onUpdate: () => setKirli(true),
  });
  useEffect(() => { editor?.setEditable(yazar && !onizleme); }, [editor, yazar, onizleme]);

  const yukleListe = useCallback(() => window.api["sablon:liste"](firma?.id ?? null).then(setSablonlar, hata), [firma?.id]);
  useEffect(() => { void yukleListe(); }, [yukleListe]);
  useEffect(() => { window.api["belge:alanlar"]().then((l) => setAlanlar(alanlariAc(l)), hata); }, []);

  const yeni = () => {
    setId(null); setGenel(false); setAyar(VARSAYILAN); setUyari([]); setKirli(false);
    editor?.commands.setContent(BOS, { emitUpdate: false });
  };
  const ac = async (s: SablonBilgisi) => {
    try {
      const r = await window.api["studyo:ac"](s.id);
      if (!r.kaynak) { toast.info("Bu şablon Word'de hazırlanmış; Word'de düzenleyin (Belgeler > Şablonlar). Stüdyoda yeni bir şablon başlatabilirsiniz."); return; }
      setId(r.id); setGenel(r.firmaId === null);
      setAyar((a) => ({ ...a, ad: r.ad, tur: r.tur, aciklama: r.aciklama ?? "" }));
      editor?.commands.setContent(r.kaynak as never, { emitUpdate: false });
      setUyari([]); setKirli(false);
    } catch (e) { hata(e); }
  };
  const kaydet = async () => {
    if (!editor) return;
    if (!ayar.ad.trim()) { toast.error("Şablon adı yazın"); return; }
    if (!genel && !firma) { toast.error("Firma seçin ya da \"Tüm firmalar için\" işaretleyin"); return; }
    try {
      const r = await window.api["studyo:kaydet"]({
        id: id ?? undefined, firmaId: genel ? null : firma!.id, ad: ayar.ad.trim(), tur: ayar.tur, aciklama: ayar.aciklama || null,
        kaynak: editor.getJSON(), sayfa: { kenarMm: ayar.kenarMm, yazi: ayar.yazi, boyutPt: ayar.boyutPt },
      });
      setId(r.id); setKirli(false); setUyari(r.bilinmeyen);
      toast.success(id ? "Şablon güncellendi" : "Şablon kaydedildi");
      void yukleListe();
    } catch (e) { hata(e); }
  };
  const alanEkle = (ad: string) => { editor?.chain().focus().insertContent({ type: "alan", attrs: { ad } }).insertContent(" ").run(); };

  const gruplar = useMemo(() => {
    const k = ara.trim().toLocaleLowerCase("tr");
    return alanlar.map((g) => ({ ...g, alanlar: g.alanlar.filter((a) => !k || a.ad.toLocaleLowerCase("tr").includes(k) || alanEtiketi(a.ad).toLocaleLowerCase("tr").includes(k) || a.aciklama.toLocaleLowerCase("tr").includes(k)) })).filter((g) => g.alanlar.length);
  }, [alanlar, ara]);
  const studyoSablonlar = sablonlar.filter((s) => s.studyo);
  const D = !yazar || onizleme;
  const arac = (etkin: boolean | undefined, onClick: () => void, ikon: React.ReactNode, ad: string) => (
    <Button type="button" size="icon" variant={etkin ? "default" : "ghost"} className="size-8" disabled={D} aria-label={ad} title={ad} onClick={onClick}>{ikon}</Button>
  );

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[32rem] gap-3 p-4">
      <style>{SAYFA_CSS}</style>
      {/* sol: şablonlar + alan ağacı */}
      <aside className="flex w-64 shrink-0 flex-col gap-3 overflow-hidden">
        <div className="rounded border bg-card p-2">
          <div className="mb-1 flex items-center justify-between"><span className="text-xs font-medium uppercase text-muted-foreground">Stüdyo şablonları</span>
            <Button size="sm" variant="ghost" className="h-6 px-1.5" onClick={yeni}><FilePlus2 className="size-3.5" /> Yeni</Button></div>
          <div className="max-h-32 space-y-0.5 overflow-auto">
            {studyoSablonlar.map((s) => (
              <button key={s.id} type="button" onClick={() => void ac(s)} className={cn("block w-full truncate rounded px-2 py-1 text-left text-sm hover:bg-accent", s.id === id && "bg-accent font-medium")}>{s.ad}</button>
            ))}
            {!studyoSablonlar.length && <div className="px-2 py-1 text-xs text-muted-foreground">Henüz stüdyoda hazırlanmış şablon yok.</div>}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col rounded border bg-card p-2">
          <div className="relative mb-2"><Search className="absolute left-2 top-2.5 size-3.5 text-muted-foreground" /><Input className="h-8 pl-7" placeholder="Alan ara…" value={ara} onChange={(e) => setAra(e.target.value)} /></div>
          <div className="min-h-0 flex-1 space-y-2 overflow-auto">
            {gruplar.map((g) => (
              <div key={g.grup}>
                <div className="px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{GRUP_ADI[g.grup] ?? g.grup}</div>
                {g.alanlar.map((a) => (
                  <button key={a.ad} type="button" disabled={D} title={`${a.aciklama} (${a.ad})`} onClick={() => alanEkle(a.ad)} className="block w-full truncate rounded px-2 py-0.5 text-left text-sm hover:bg-accent disabled:opacity-50">{alanEtiketi(a.ad)}</button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* orta: araç çubuğu + A4 */}
      <section className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-0.5 rounded border bg-card px-2 py-1">
          {arac(false, () => editor?.chain().focus().undo().run(), <Undo2 className="size-4" />, "Geri al")}
          {arac(false, () => editor?.chain().focus().redo().run(), <Redo2 className="size-4" />, "Yinele")}
          <span className="mx-1 h-5 w-px bg-border" />
          {arac(editor?.isActive("bold"), () => editor?.chain().focus().toggleBold().run(), <Bold className="size-4" />, "Kalın")}
          {arac(editor?.isActive("italic"), () => editor?.chain().focus().toggleItalic().run(), <Italic className="size-4" />, "İtalik")}
          {arac(editor?.isActive("underline"), () => editor?.chain().focus().toggleUnderline().run(), <UnderlineIcon className="size-4" />, "Altı çizili")}
          <span className="mx-1 h-5 w-px bg-border" />
          {arac(editor?.isActive("heading", { level: 1 }), () => editor?.chain().focus().toggleHeading({ level: 1 }).run(), <Heading1 className="size-4" />, "Başlık 1")}
          {arac(editor?.isActive("heading", { level: 2 }), () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), <Heading2 className="size-4" />, "Başlık 2")}
          <span className="mx-1 h-5 w-px bg-border" />
          {arac(editor?.isActive({ textAlign: "left" }), () => editor?.chain().focus().setTextAlign("left").run(), <AlignLeft className="size-4" />, "Sola")}
          {arac(editor?.isActive({ textAlign: "center" }), () => editor?.chain().focus().setTextAlign("center").run(), <AlignCenter className="size-4" />, "Ortala")}
          {arac(editor?.isActive({ textAlign: "right" }), () => editor?.chain().focus().setTextAlign("right").run(), <AlignRight className="size-4" />, "Sağa")}
          {arac(editor?.isActive({ textAlign: "justify" }), () => editor?.chain().focus().setTextAlign("justify").run(), <AlignJustify className="size-4" />, "İki yana")}
          <span className="mx-1 h-5 w-px bg-border" />
          {arac(editor?.isActive("bulletList"), () => editor?.chain().focus().toggleBulletList().run(), <List className="size-4" />, "Madde işaretli liste")}
          {arac(editor?.isActive("orderedList"), () => editor?.chain().focus().toggleOrderedList().run(), <ListOrdered className="size-4" />, "Numaralı liste")}
          {arac(false, () => editor?.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run(), <Table2 className="size-4" />, "Tablo ekle (2×2)")}
          {arac(false, () => editor?.chain().focus().setHorizontalRule().run(), <Minus className="size-4" />, "Ayraç çizgisi")}
          <div className="ml-auto flex items-center gap-2">
            {kirli && <span className="text-xs text-muted-foreground">kaydedilmedi</span>}
            <Button size="sm" variant={onizleme ? "default" : "outline"} onClick={() => setOnizleme((v) => !v)}><Eye /> Örnek veriyle önizle</Button>
            <Button size="sm" disabled={!yazar} onClick={() => void kaydet()} title={yazar ? "" : "Şablon kaydetmek için parametre.yaz izni gerekir"}><Save /> Kaydet</Button>
          </div>
        </div>
        <div ref={orta} className="min-h-0 flex-1 overflow-auto rounded border bg-muted/40 p-6">
          <div className={cn("studyo-sayfa mx-auto bg-white text-black shadow-md", onizleme && "onizleme")}
            style={{ zoom: olcek, width: "210mm", minHeight: "297mm", padding: `${ayar.kenarMm}mm`, fontFamily: ayar.yazi, fontSize: `${ayar.boyutPt}pt`, lineHeight: 1.35, ["--sf" as string]: `${ayar.boyutPt}pt` }}>
            <EditorContent editor={editor} />
          </div>
        </div>
      </section>

      {/* sağ: şablon ayarları */}
      <aside className="w-64 shrink-0 space-y-3 overflow-auto rounded border bg-card p-3 text-sm">
        <div className="text-xs font-medium uppercase text-muted-foreground">Şablon ayarları</div>
        <div className="space-y-1"><Label htmlFor="st-ad">Ad</Label><Input id="st-ad" value={ayar.ad} onChange={(e) => { setAyar({ ...ayar, ad: e.target.value }); setKirli(true); }} /></div>
        <div className="space-y-1"><Label htmlFor="st-tur">Tür</Label>
          <select id="st-tur" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={ayar.tur} onChange={(e) => { setAyar({ ...ayar, tur: e.target.value }); setKirli(true); }}>
            {BELGE_TURLERI.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={genel} onChange={(e) => { setGenel(e.target.checked); setKirli(true); }} /> Tüm firmalar için (genel)</label>
        {!genel && <div className="text-xs text-muted-foreground">Kapsam: {firma ? firma.unvan ?? firma.kod : "üst çubuktan firma seçin"}</div>}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><Label htmlFor="st-kenar">Kenar (mm)</Label><Input id="st-kenar" type="number" min={5} max={50} value={ayar.kenarMm} onChange={(e) => { setAyar({ ...ayar, kenarMm: Number(e.target.value) || 20 }); setKirli(true); }} /></div>
          <div className="space-y-1"><Label htmlFor="st-boyut">Yazı (pt)</Label><Input id="st-boyut" type="number" min={7} max={24} value={ayar.boyutPt} onChange={(e) => { setAyar({ ...ayar, boyutPt: Number(e.target.value) || 11 }); setKirli(true); }} /></div>
        </div>
        <div className="space-y-1"><Label htmlFor="st-yazi">Yazı tipi</Label>
          <select id="st-yazi" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={ayar.yazi} onChange={(e) => { setAyar({ ...ayar, yazi: e.target.value }); setKirli(true); }}>
            {YAZILAR.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="st-acik">Açıklama</Label><Textarea id="st-acik" rows={3} value={ayar.aciklama} onChange={(e) => { setAyar({ ...ayar, aciklama: e.target.value }); setKirli(true); }} /></div>
        {!!uyari.length && <div className="rounded border border-warning/40 bg-warning/10 p-2 text-xs">Sözlükte olmayan alan: <b>{uyari.join(", ")}</b>. Belge üretirken bu alan boş kalırsa hata verir; adı kontrol edin.</div>}
        <div className="text-xs text-muted-foreground">Alan çipleri belgeyi üretirken personelin, firmanın ve seçilen kaydın bilgisiyle dolar. Hukuki metinlerin kontrolü size aittir.</div>
      </aside>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { EditorContent, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Download,
  FilePlus2,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  Printer,
  Redo2,
  RemoveFormatting,
  Save,
  Search,
  Strikethrough,
  Table2,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { SablonBilgisi, SablonTasarimi } from "@bordro/db/tipler";
import type { Personel } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { A4SayfaOnizleme, type FirmaGorunumBilgisi } from "./A4SayfaOnizleme";
import { sozlukDuzlestir, studyoCanliVeriAyarla } from "./AlanDugumu";
import { alanEtiketi, type AlanGrubu } from "./alanlar";
import { a4Yazdir, sablonDocxIndir } from "./cikti";
import { BLOK_KATALOGU, YAZI_TIPLERI } from "./tipler";

export interface ProA4EditorProps {
  editor: Editor | null;
  yazar: boolean;
  sablonlar: SablonBilgisi[];
  aktifId: number | null;
  ad: string;
  turKodu: string;
  surum: number;
  tasarim: SablonTasarimi;
  alanlar: AlanGrubu[];
  firmaGorunum: FirmaGorunumBilgisi;
  kapsamFirmaId: number | null;
  kirli: boolean;
  aktifBelgeId?: number | null;
  aktifBelgeKod?: string | null;
  aktifRevizyon?: string | null;
  aktifEvrakNo?: string | null;
  onEvrakModalAc?: () => void;
  onEvrakYenile?: () => void;
  onBosYeni?: () => void;
  onSablonAc: (s: SablonBilgisi) => void;
  onKaydet: (surumArtir?: boolean) => Promise<void>;
  onFarkliKaydet: () => Promise<void>;
  onStudyoyaDon: () => void;
  onBlokEkle: (tip: string) => void;
  onAlanEkle: (alanAd: string) => void;
  onCanliYenile: () => void;
  onOnizlemeDegis: (acik: boolean) => void;
}

interface BaslikOgesi {
  seviye: number;
  metin: string;
  pos: number;
}

const SLASH_OGELER = [
  { etiket: "Başlık 1", islem: (e: Editor) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { etiket: "Başlık 2", islem: (e: Editor) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { etiket: "Tablo (3×3)", islem: (e: Editor) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { etiket: "Bilgi Kutusu (KVKK)", tip: "callout_note" },
  { etiket: "Personel Bilgi Tablosu", tip: "personel_grid" },
  { etiket: "3 Tanıklı Tutanak İmzası", tip: "witness_sign" },
  { etiket: "Tebliğ / Tebellüğ Kutusu", tip: "teblig_box" },
  { etiket: "Onay Matrisi", tip: "approval_matrix" },
  { etiket: "Sayfa Sonu", islem: (e: Editor) => e.chain().focus().insertContent({ type: "pageBreak" }).run() },
];

export function ProA4EditorSekmesi(p: ProA4EditorProps) {
  const [ribbonSekme, setRibbonSekme] = useState<"home" | "insert" | "view">("home");
  const [solAcik, setSolAcik] = useState(true);
  const [sagAcik, setSagAcik] = useState(true);
  const [tamEkran, setTamEkran] = useState(false);
  const [olcek, setOlcek] = useState(0.75);
  const [bulAcik, setBulAcik] = useState(false);
  const [aranan, setAranan] = useState("");
  const [yeniMetin, setYeniMetin] = useState("");
  const [ornekOnizle, setOrnekOnizle] = useState(false);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [personelAra, setPersonelAra] = useState("");
  const [seciliPersonelId, setSeciliPersonelId] = useState<number | null>(null);
  const [canliMarka, setCanliMarka] = useState<FirmaGorunumBilgisi | null>(null);
  const [uretiyor, setUretiyor] = useState(false);
  const [evrakKayitVer, setEvrakKayitVer] = useState(false);
  const [slashKonum, setSlashKonum] = useState<{ left: number; top: number } | null>(null);
  const [sayfaEl, setSayfaEl] = useState<HTMLDivElement | null>(null);
  const belgeUretebilir = islemIzni("personel.oku") && islemIzni("alan.tc") && islemIzni("alan.ucret") && islemIzni("alan.iban");
  const ozlukYazabilir = belgeUretebilir && islemIzni("personel.yaz");
  const [dokumanSurum, setDokumanSurum] = useState(0);

  // Personel listesi (önizleme için — firma seçiliyse o firma, değilse tüm erişilenler)
  useEffect(() => {
    const filtre = p.kapsamFirmaId ? { firma_id: p.kapsamFirmaId } : undefined;
    void window.api["kayit:liste"]("personel", filtre, ["soyad", "ad"])
      .then((l) => setPersoneller(l.filter((x) => !x.isten_cikis).slice(0, 500)))
      .catch((e) => {
        setPersoneller([]);
        toast.error(hataMesaji(e));
      });
  }, [p.kapsamFirmaId]);

  // Firma kapsamı değiştiğinde seçili personeli ve canlı veriyi sıfırla
  useEffect(() => {
    setSeciliPersonelId(null);
    setCanliMarka(null);
    studyoCanliVeriAyarla(null);
    p.onCanliYenile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.kapsamFirmaId]);

  // Sekme kapandığında (unmount) modül içi canlı veriyi temizle
  useEffect(() => {
    return () => {
      studyoCanliVeriAyarla(null);
      p.onOnizlemeDegis(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Önizleme açıkken editörü kilitle
  useEffect(() => {
    p.onOnizlemeDegis(ornekOnizle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ornekOnizle]);

  // Editör değişikliklerinde istatistik + outline + "/" slash menü tetiği
  useEffect(() => {
    const ed = p.editor;
    if (!ed) return;
    const guncelle = () => {
      setDokumanSurum((n) => n + 1);
      const { from } = ed.state.selection;
      const $pos = ed.state.doc.resolve(from);
      const metinOnce = $pos.parent.textBetween(0, $pos.parentOffset, "");
      if (metinOnce === "/") {
        const coords = ed.view.coordsAtPos(from);
        setSlashKonum({ left: Math.min(window.innerWidth - 260, coords.left), top: Math.min(window.innerHeight - 300, coords.bottom + 6) });
      } else {
        setSlashKonum(null);
      }
    };
    ed.on("update", guncelle);
    ed.on("selectionUpdate", guncelle);
    return () => {
      ed.off("update", guncelle);
      ed.off("selectionUpdate", guncelle);
    };
  }, [p.editor]);

  // Kısayollar: Ctrl+S, Ctrl+F, Ctrl+Shift+F, Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (p.yazar) void p.onKaydet(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !e.shiftKey) {
        e.preventDefault();
        setBulAcik(true);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setTamEkran((v) => !v);
      } else if (e.key === "Escape") {
        setSlashKonum(null);
        if (tamEkran) setTamEkran(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p, tamEkran]);

  // Gerçek personel seçildiğinde sunucudan yetkiye göre maskelenmiş canlı veriyi getir
  const personelSec = useCallback(async (id: number | null) => {
    setSeciliPersonelId(id);
    if (!id) {
      studyoCanliVeriAyarla(null);
      setCanliMarka(null);
      p.onCanliYenile();
      return;
    }
    try {
      const r = await window.api["studyo:veriOnizle"]({ personelId: id });
      studyoCanliVeriAyarla(sozlukDuzlestir(r.veri));
      const f = r.veri.firma as Record<string, string | number> | undefined;
      setCanliMarka({
        unvan: f?.unvan ? String(f.unvan) : p.firmaGorunum.unvan,
        eposta: f?.eposta ? String(f.eposta) : p.firmaGorunum.eposta,
        adres: f?.adres ? String(f.adres) : p.firmaGorunum.adres,
        telefon: f?.telefon ? String(f.telefon) : p.firmaGorunum.telefon,
        logo: r.marka.logo ?? p.firmaGorunum.logo,
        altBilgi: r.marka.altBilgi ?? p.firmaGorunum.altBilgi,
      });
      setOrnekOnizle(true);
      p.onCanliYenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [p]);

  // Örnek önizleme kapatıldığında canlı veriyi temizle
  useEffect(() => {
    if (!ornekOnizle && seciliPersonelId === null) studyoCanliVeriAyarla(null);
  }, [ornekOnizle, seciliPersonelId]);

  const istatistik = useMemo(() => {
    const metin = p.editor?.getText() ?? "";
    const temiz = metin.trim();
    const kelime = temiz ? temiz.split(/\s+/).length : 0;
    const sayfaSayisi = Math.max(1, Math.ceil((sayfaEl?.querySelector(".ProseMirror")?.scrollHeight ?? 0) / 860));
    return { kelime, karakter: temiz.length, sayfaSayisi };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.editor, dokumanSurum, sayfaEl]);

  const basliklar = useMemo<BaslikOgesi[]>(() => {
    if (!p.editor) return [];
    const l: BaslikOgesi[] = [];
    p.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading") {
        l.push({ seviye: Number(node.attrs.level || 1), metin: node.textContent.trim() || "(Boş başlık)", pos });
      }
    });
    return l;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.editor, dokumanSurum]);

  const kullanilanAlanlar = useMemo(() => {
    if (!p.editor) return [] as string[];
    const set = new Set<string>();
    p.editor.state.doc.descendants((node) => {
      if (node.type.name === "alan" && node.attrs.ad) set.add(String(node.attrs.ad));
    });
    return [...set];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.editor, dokumanSurum]);

  const tumunuDegistir = () => {
    if (!p.editor || !aranan) return;
    let adet = 0;
    p.editor.chain().focus().command(({ tr, state }) => {
      const degisimler: Array<{ from: number; to: number }> = [];
      state.doc.descendants((node, pos) => {
        if (!node.isText || !node.text) return;
        let idx = node.text.indexOf(aranan);
        while (idx !== -1) {
          degisimler.push({ from: pos + idx, to: pos + idx + aranan.length });
          idx = node.text.indexOf(aranan, idx + aranan.length);
        }
      });
      for (let i = degisimler.length - 1; i >= 0; i--) {
        const d = degisimler[i]!;
        tr.insertText(yeniMetin, d.from, d.to);
        adet++;
      }
      return adet > 0;
    }).run();
    toast.success(adet ? `${adet} ifade değiştirildi.` : "Eşleşen metin bulunamadı.");
  };

  const slashCalistir = (oge: (typeof SLASH_OGELER)[number]) => {
    const ed = p.editor;
    if (!ed) return;
    const { from } = ed.state.selection;
    const $pos = ed.state.doc.resolve(from);
    ed.chain().focus().deleteRange({ from: from - $pos.parentOffset, to: from }).run();
    if ("tip" in oge && oge.tip) p.onBlokEkle(oge.tip);
    else if (oge.islem) oge.islem(ed);
    setSlashKonum(null);
  };

  const belgeUret = async (ozluk: boolean) => {
    if (!p.aktifId || !seciliPersonelId) return;
    if (ozluk && p.kirli) {
      toast.warning("Özlük dosyasına kaydetmeden önce şablondaki değişiklikleri kaydedin.");
      return;
    }
    setUretiyor(true);
    try {
      const s = await window.api["belge:uret"]({
        sablonId: p.aktifId,
        personelIdler: [seciliPersonelId],
        pdf: true,
        ozluk,
        evrakKayit: ozlukYazabilir && evrakKayitVer,
        belgeId: p.aktifBelgeId ?? null,
      });
      if (!s) return;
      if (ozlukYazabilir && evrakKayitVer) p.onEvrakYenile?.();
      if (s.hatalar.length) toast.warning(s.hatalar.join(" · "));
      else toast.success(ozluk ? "Belge üretildi ve özlük dosyasına eklendi." : evrakKayitVer ? "Belge üretildi ve evrak sayısı kaydedildi." : "Belge indirildi.");
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setUretiyor(false);
    }
  };

  const yaziRengiAyarla = (color: string) => {
    p.editor?.chain().focus().setMark("textStyle", { color }).run();
  };
  const vurguRengiAyarla = (backgroundColor: string) => {
    p.editor?.chain().focus().setMark("textStyle", { backgroundColor }).run();
  };
  const puntoAyarla = (pt: string) => {
    if (!pt) return;
    p.editor?.chain().focus().setMark("textStyle", { fontSize: `${pt}pt` }).run();
  };
  const yaziTipiAyarla = (fontFamily: string) => {
    p.editor?.chain().focus().setMark("textStyle", { fontFamily }).run();
  };

  const suzulmusPersoneller = useMemo(() => {
    const q = personelAra.trim().toLocaleLowerCase("tr");
    return personeller.filter((x) => !q || `${x.ad} ${x.soyad} ${x.sicil_no ?? ""}`.toLocaleLowerCase("tr").includes(q)).slice(0, 60);
  }, [personeller, personelAra]);

  const ed = p.editor;
  const kilitli = !p.yazar || ornekOnizle;
  const belgeKod = p.aktifBelgeKod || `İK-${p.turKodu}-${String(p.aktifId ?? 1).padStart(5, "0")}`;
  const revizyonMetni = p.aktifRevizyon || `Rev ${String(Math.max(0, p.surum - 1)).padStart(2, "0")}`;
  const evrakNoMetni = p.aktifEvrakNo || "—";

  return (
    <div className={cn("flex h-full min-h-0 w-full max-w-full min-w-0 flex-col overflow-hidden bg-background", tamEkran && "fixed inset-0 z-50")}>
      {/* Ribbon sekmeleri */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-2 pt-1.5">
        {([["home", "Giriş"], ["insert", "Ekle & Bloklar"], ["view", "Görünüm & Sayfa"]] as const).map(([id, et]) => (
          <button
            key={id}
            type="button"
            onClick={() => setRibbonSekme(id)}
            className={cn(
              "rounded-t-md border-b-2 px-2.5 py-1.5 text-xs font-semibold transition-colors",
              ribbonSekme === id ? "border-primary bg-primary/10 text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {et}
          </button>
        ))}
        <button type="button" onClick={() => setBulAcik((v) => !v)} className={cn("rounded-t-md border-b-2 px-2.5 py-1.5 text-xs font-semibold", bulAcik ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
          <Search className="mr-1 inline size-3" /> Bul &amp; Değiştir
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1 pb-1">
          <Button size="sm" variant={solAcik ? "default" : "outline"} className="h-7 px-2 text-[11px]" onClick={() => setSolAcik((v) => !v)}>Sol Panel</Button>
          <Button size="sm" variant={sagAcik ? "default" : "outline"} className="h-7 px-2 text-[11px]" onClick={() => setSagAcik((v) => !v)}>Sağ Panel</Button>
          <Button size="sm" variant={tamEkran ? "default" : "outline"} className="h-7 px-2 text-[11px]" onClick={() => setTamEkran((v) => !v)} title="Ctrl+Shift+F">
            {tamEkran ? <><Minimize2 className="size-3" /> Normal</> : <><Maximize2 className="size-3" /> Odak</>}
          </Button>
          {p.yazar && p.onBosYeni && (
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={p.onBosYeni} title="Sıfırdan boş A4 şablon aç">
              <FilePlus2 className="size-3" /> Boş Şablon
            </Button>
          )}
          {p.yazar && (
            <Button size="sm" className="h-7 px-2.5 text-[11px]" onClick={() => void p.onKaydet(false)}>
              <Save className="size-3" /> Kaydet
            </Button>
          )}
        </div>
      </div>

      {/* Ribbon araç çubuğu */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-3 py-1.5 text-xs">
        {ribbonSekme === "home" ? (
          <>
            <div className="flex items-center gap-0.5 border-r pr-2">
              <Button size="icon" variant="ghost" className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().undo().run()} title="Geri al"><Undo2 className="size-3.5" /></Button>
              <Button size="icon" variant="ghost" className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().redo().run()} title="Yinele"><Redo2 className="size-3.5" /></Button>
            </div>
            <div className="flex items-center gap-1 border-r pr-2">
              <select
                disabled={kilitli}
                className="h-7 rounded border bg-secondary px-1.5 text-xs"
                value={ed?.isActive("heading", { level: 1 }) ? "h1" : ed?.isActive("heading", { level: 2 }) ? "h2" : ed?.isActive("heading", { level: 3 }) ? "h3" : ed?.isActive("blockquote") ? "quote" : "p"}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "p") ed?.chain().focus().setParagraph().run();
                  else if (v === "h1") ed?.chain().focus().toggleHeading({ level: 1 }).run();
                  else if (v === "h2") ed?.chain().focus().toggleHeading({ level: 2 }).run();
                  else if (v === "h3") ed?.chain().focus().toggleHeading({ level: 3 }).run();
                  else if (v === "quote") ed?.chain().focus().toggleBlockquote().run();
                }}
              >
                <option value="p">Normal</option>
                <option value="h1">Başlık 1</option>
                <option value="h2">Başlık 2</option>
                <option value="h3">Başlık 3</option>
                <option value="quote">Alıntı</option>
              </select>
              <select disabled={kilitli} className="h-7 rounded border bg-secondary px-1.5 text-xs" defaultValue={p.tasarim.yazi} onChange={(e) => yaziTipiAyarla(e.target.value)}>
                {YAZI_TIPLERI.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <select disabled={kilitli} className="h-7 rounded border bg-secondary px-1.5 text-xs" defaultValue="" onChange={(e) => puntoAyarla(e.target.value)}>
                <option value="">Punto</option>
                {[9, 10, 10.5, 11, 12, 14, 16, 18].map((pt) => <option key={pt} value={pt}>{pt} pt</option>)}
              </select>
            </div>
            <div className="flex items-center gap-0.5 border-r pr-2">
              <Button size="icon" variant={ed?.isActive("bold") ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().toggleBold().run()} title="Kalın"><Bold className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive("italic") ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().toggleItalic().run()} title="İtalik"><Italic className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive("underline") ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().toggleUnderline().run()} title="Altı çizili"><UnderlineIcon className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive("strike") ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().toggleStrike().run()} title="Üstü çizili"><Strikethrough className="size-3.5" /></Button>
              <input type="color" disabled={kilitli} defaultValue="#111827" title="Yazı rengi" className="h-7 w-7 cursor-pointer rounded border bg-secondary p-0.5" onChange={(e) => yaziRengiAyarla(e.target.value)} />
              <label title="Vurgu rengi" className="relative inline-flex size-7 cursor-pointer items-center justify-center rounded border bg-secondary hover:bg-accent">
                <Highlighter className="size-3.5" />
                <input type="color" disabled={kilitli} defaultValue="#FEF08A" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => vurguRengiAyarla(e.target.value)} />
              </label>
              <Button size="icon" variant="ghost" className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().unsetAllMarks().run()} title="Biçimi temizle"><RemoveFormatting className="size-3.5" /></Button>
            </div>
            <div className="flex items-center gap-0.5">
              <Button size="icon" variant={ed?.isActive({ textAlign: "left" }) ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().setTextAlign("left").run()} title="Sola"><AlignLeft className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive({ textAlign: "center" }) ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().setTextAlign("center").run()} title="Ortala"><AlignCenter className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive({ textAlign: "right" }) ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().setTextAlign("right").run()} title="Sağa"><AlignRight className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive({ textAlign: "justify" }) ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().setTextAlign("justify").run()} title="İki yana"><AlignJustify className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive("bulletList") ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().toggleBulletList().run()} title="Madde listesi"><List className="size-3.5" /></Button>
              <Button size="icon" variant={ed?.isActive("orderedList") ? "default" : "ghost"} className="size-7" disabled={kilitli} onClick={() => ed?.chain().focus().toggleOrderedList().run()} title="Numaralı liste"><ListOrdered className="size-3.5" /></Button>
            </div>
          </>
        ) : ribbonSekme === "insert" ? (
          <>
            <div className="flex items-center gap-1 border-r pr-2">
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 className="size-3.5" /> Tablo (3×3)</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().addRowAfter().run()}>+ Satır</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().addColumnAfter().run()}>+ Sütun</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().deleteRow().run()}>− Satır</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().deleteColumn().run()}>− Sütun</Button>
              <Button size="sm" variant="destructive" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().deleteTable().run()}>Tablo Sil</Button>
            </div>
            <div className="flex items-center gap-1 border-r pr-2">
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().setHorizontalRule().run()}><Minus className="size-3.5" /> Çizgi</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={() => ed?.chain().focus().insertContent({ type: "pageBreak" }).run()}>+ Sayfa Sonu</Button>
            </div>
            <select
              disabled={kilitli}
              className="h-7 rounded border bg-secondary px-2 text-xs"
              defaultValue=""
              onChange={(e) => { if (e.target.value) { p.onBlokEkle(e.target.value); e.target.value = ""; } }}
            >
              <option value="">+ Kurumsal Blok Ekle...</option>
              {BLOK_KATALOGU.map((b) => <option key={b.tip} value={b.tip}>{b.etiket}</option>)}
            </select>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 border-r pr-2">
              <span className="text-muted-foreground">Yakınlaştır:</span>
              <select className="h-7 rounded border bg-secondary px-2 text-xs" value={olcek} onChange={(e) => setOlcek(Number(e.target.value))}>
                {[0.6, 0.75, 0.85, 1, 1.15, 1.3].map((z) => <option key={z} value={z}>%{Math.round(z * 100)}</option>)}
              </select>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setTamEkran((v) => !v)}>{tamEkran ? "Normal Görünüm" : "Tam Ekran Odak"}</Button>
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" className="h-7 text-xs" onClick={() => a4Yazdir(p.ad || belgeKod, sayfaEl)}><Printer className="size-3.5" /> Yazdır / PDF Kaydet</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!p.aktifId} onClick={() => p.aktifId && sablonDocxIndir(p.aktifId)}><Download className="size-3.5" /> DOCX İndir</Button>
              {p.onEvrakModalAc && islemIzni("personel.yaz") && (
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={p.onEvrakModalAc}>Evrak Sayısı Ver</Button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Bul & Değiştir çubuğu */}
      {bulAcik && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-secondary px-3 py-1.5 text-xs">
          <Input className="h-7 w-full bg-card text-xs sm:w-48" placeholder="Belgede ara..." value={aranan} onChange={(e) => setAranan(e.target.value)} />
          <Input className="h-7 w-full bg-card text-xs sm:w-48" placeholder="Yerine yaz..." value={yeniMetin} onChange={(e) => setYeniMetin(e.target.value)} />
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={kilitli} onClick={tumunuDegistir}>Tümünü Değiştir</Button>
          <Button size="icon" variant="ghost" className="ml-auto size-7" onClick={() => setBulAcik(false)}><X className="size-3.5" /></Button>
        </div>
      )}

      {/* 3 Alanlı Editör Gövdesi */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {solAcik && (
          <aside className="flex w-56 min-w-0 shrink-0 flex-col gap-4 overflow-y-auto overflow-x-hidden border-r bg-card p-3 text-xs">
            <div className="min-w-0 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Aktif Şablon</div>
              <select
                className="h-8 w-full min-w-0 rounded-md border bg-secondary px-2 text-xs"
                value={p.aktifId ?? ""}
                onChange={(e) => {
                  const s = p.sablonlar.find((x) => x.id === Number(e.target.value));
                  if (s) p.onSablonAc(s);
                }}
              >
                {!p.aktifId && <option value="">(Yeni Kaydedilmemiş Şablon)</option>}
                {p.sablonlar.map((s) => <option key={s.id} value={s.id}>{s.tur_kodu ?? "FRM"} · {s.ad}</option>)}
              </select>
              {p.yazar && p.onBosYeni && (
                <Button size="sm" variant="outline" className="h-7 w-full justify-start text-[11px]" onClick={p.onBosYeni}>
                  <FilePlus2 className="size-3" /> + Boş Şablon Başlat
                </Button>
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Başlık Ağacı</div>
              {basliklar.length ? basliklar.map((b, i) => (
                <button
                  key={`${b.pos}-${i}`}
                  type="button"
                  onClick={() => ed?.chain().focus(b.pos + 1).scrollIntoView().run()}
                  className="block w-full truncate rounded px-1.5 py-1 text-left hover:bg-accent"
                  style={{ paddingLeft: `${(b.seviye - 1) * 10 + 6}px` }}
                >
                  {b.metin}
                </button>
              )) : <p className="text-muted-foreground">Başlık yok.</p>}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Hızlı Bloklar (veya &ldquo;/&rdquo; yazın)</div>
              {["personel_grid", "witness_sign", "teblig_box", "approval_matrix", "checklist_table"].map((tip) => {
                const tanim = BLOK_KATALOGU.find((x) => x.tip === tip)!;
                return (
                  <Button key={tip} size="sm" variant="outline" className="h-7 w-full min-w-0 justify-start overflow-hidden text-[11px]" disabled={kilitli} onClick={() => p.onBlokEkle(tip)}>
                    <span className="truncate">+ {tanim.etiket}</span>
                  </Button>
                );
              })}
            </div>
          </aside>
        )}

        {/* Merkez: Cetvel + A4 Sayfa */}
        <div className="min-w-0 flex-1 overflow-auto bg-muted/40 p-4 pb-16">
          <div className="inline-flex min-w-full flex-col items-center">
            <div className="ed-ruler" style={{ zoom: olcek }}>
              {Array.from({ length: 19 }, (_, i) => <span key={i}>{i}</span>)}
            </div>
            <A4SayfaOnizleme
              sayfaRef={setSayfaEl}
              tasarim={p.tasarim}
              firma={canliMarka ?? p.firmaGorunum}
              belgeKod={belgeKod}
              revizyon={revizyonMetni}
              yayinTarihi={new Date().toLocaleDateString("tr-TR")}
              evrakNo={evrakNoMetni}
              onizleme={ornekOnizle}
              olcek={olcek}
            >
              <EditorContent editor={p.editor} />
            </A4SayfaOnizleme>
          </div>
        </div>

        {/* Sağ panel */}
        {sagAcik && (
          <aside className="flex w-64 min-w-0 shrink-0 flex-col gap-3 overflow-y-auto overflow-x-hidden border-l bg-card p-3 text-xs">
            <div className="min-w-0 space-y-2 rounded-lg border bg-secondary/40 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Bağlı Şablon</div>
              <div className="truncate font-semibold">{p.ad || "(Adsız Şablon)"}</div>
              <div className="text-[11px] text-muted-foreground">{p.turKodu} · v{p.surum}</div>
              <div className="flex flex-col gap-1.5 pt-1">
                <Button size="sm" variant="outline" className="h-7 w-full min-w-0 overflow-hidden text-[11px]" onClick={p.onStudyoyaDon}>
                  <span className="truncate">Stüdyoda Düzenle</span>
                </Button>
                {p.yazar && (
                  <Button size="sm" className="h-7 w-full min-w-0 overflow-hidden text-[11px]" onClick={() => void p.onFarkliKaydet()}>
                    <span className="truncate">Farklı Kaydet (Yeni)</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="min-w-0 space-y-2 rounded-lg border bg-secondary/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Canlı Önizleme</span>
                <label className="flex shrink-0 cursor-pointer items-center gap-1">
                  <input type="checkbox" checked={ornekOnizle} onChange={(e) => setOrnekOnizle(e.target.checked)} />
                  Önizle
                </label>
              </div>
              <div className="min-w-0 space-y-1">
                <Input className="h-7 w-full min-w-0 bg-card text-xs" placeholder="Personel ara..." value={personelAra} onChange={(e) => setPersonelAra(e.target.value)} />
                <select
                  className="h-8 w-full min-w-0 rounded-md border bg-card px-2 text-xs"
                  value={seciliPersonelId ?? ""}
                  onChange={(e) => void personelSec(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Örnek veri kullan</option>
                  {suzulmusPersoneller.map((per) => (
                    <option key={per.id} value={per.id}>{per.ad} {per.soyad}{per.sicil_no ? ` (${per.sicil_no})` : ""}</option>
                  ))}
                </select>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Hassas alanlar (TC, IBAN, ücret) yalnız yetkiniz varsa önizlemeye gelir.
              </p>
              {seciliPersonelId && p.aktifId && belgeUretebilir && (
                <div className="flex flex-col gap-1.5 pt-1">
                  {ozlukYazabilir && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                      <input type="checkbox" checked={evrakKayitVer} onChange={(e) => setEvrakKayitVer(e.target.checked)} />
                      Resmî evrak sayısı ver
                    </label>
                  )}
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={uretiyor} onClick={() => void belgeUret(false)}>
                    <FilePlus2 className="size-3" /> {uretiyor ? "Üretiliyor..." : "Belge Üret (.docx/.pdf)"}
                  </Button>
                  {ozlukYazabilir && (
                    <Button size="sm" className="h-7 text-[11px]" disabled={uretiyor} onClick={() => void belgeUret(true)}>
                      <Save className="size-3" /> Üret &amp; Özlük Dosyasına Kaydet
                    </Button>
                  )}
                </div>
              )}
              {seciliPersonelId && p.aktifId && !belgeUretebilir && (
                <p className="text-[10px] text-warning">Belge üretmek için TC, ücret ve IBAN görme yetkisi gerekir.</p>
              )}
            </div>

            <div className="space-y-2 rounded-lg border bg-secondary/40 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                Belgedeki Alanlar ({kullanilanAlanlar.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {kullanilanAlanlar.length ? kullanilanAlanlar.map((ad) => (
                  <span key={ad} className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-primary">{alanEtiketi(ad)}</span>
                )) : <span className="text-muted-foreground">Henüz alan çipi eklenmemiş.</span>}
              </div>
              <div className="border-t pt-2">
                <div className="mb-1 text-[10px] font-semibold text-muted-foreground">Hızlı Ekle:</div>
                <div className="flex flex-wrap gap-1">
                  {["personel.ad_soyad", "personel.tc", "personel.gorev", "lokasyon.ad", "firma.unvan", "bugun", "belge.evrak_no"].map((k) => (
                    <button key={k} type="button" disabled={kilitli} onClick={() => p.onAlanEkle(k)} className="rounded border bg-card px-1.5 py-0.5 text-[10px] hover:border-primary hover:text-primary disabled:opacity-50">
                      + {alanEtiketi(k)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Durum çubuğu */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t bg-card px-3 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-3">
          <span>{istatistik.kelime} kelime · {istatistik.karakter} karakter</span>
          <span>~{istatistik.sayfaSayisi} A4 sayfa</span>
          <span className="rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary">{p.turKodu} · v{p.surum}</span>
        </div>
        <div className="flex items-center gap-3">
          <span>Yakınlaştırma: %{Math.round(olcek * 100)}</span>
          <span className={p.kirli ? "text-warning" : "text-success"}>{p.kirli ? "● Kaydedilmedi" : "● Güncel"}</span>
        </div>
      </footer>

      {/* Slash menü */}
      {slashKonum && (
        <div className="fixed z-50 w-60 rounded-lg border bg-card p-1.5 shadow-xl" style={{ left: slashKonum.left, top: slashKonum.top }}>
          {SLASH_OGELER.map((oge) => (
            <button key={oge.etiket} type="button" onClick={() => slashCalistir(oge)} className="block w-full rounded px-2.5 py-1.5 text-left text-xs hover:bg-primary/10 hover:text-primary">
              {oge.etiket}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

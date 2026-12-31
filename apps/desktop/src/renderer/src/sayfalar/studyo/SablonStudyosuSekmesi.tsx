import { useEffect, useMemo, useState } from "react";
import { EditorContent, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  BookmarkPlus,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  Heading1,
  Heading2,
  Italic,
  List,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Shuffle,
  Sparkles,
  Table2,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import type { SablonBilgisi, SablonTasarimi, StudyoTarifi } from "@bordro/db/tipler";
import type { Firma } from "../../../../shared/api";
import { STUDYO_TURLERI } from "@bordro/db/belge-saf";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Onay } from "@/components/Onay";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { A4SayfaOnizleme, type FirmaGorunumBilgisi } from "./A4SayfaOnizleme";
import { alanEtiketi, GRUP_ADI, type AlanGrubu } from "./alanlar";
import { a4Yazdir, htmlIndir, sablonDocxIndir } from "./cikti";
import { BLOK_KATALOGU, HAZIR_SABLONLAR, HAZIR_TARIFLER, YAZI_TIPLERI, turBilgisi, type HazirSablon, type HazirTarif } from "./tipler";
import type { StudyoBlokOzellikleri } from "./uzantilar";

interface AktifBlok {
  pos: number;
  attrs: StudyoBlokOzellikleri;
}

export interface SablonStudyosuProps {
  editor: Editor | null;
  yazar: boolean;
  sablonlar: SablonBilgisi[];
  aktifId: number | null;
  ad: string;
  turKodu: string;
  aciklama: string;
  surum: number;
  kapsamFirmaId: number | null;
  tasarim: SablonTasarimi;
  tarifler: StudyoTarifi[];
  alanlar: AlanGrubu[];
  firmalar: Firma[];
  firmaGorunum: FirmaGorunumBilgisi;
  firmaMarkaRenk: string | null;
  bilinmeyen: string[];
  kirli: boolean;
  onOnizlemeDegis: (acik: boolean) => void;
  onAdDegis: (v: string) => void;
  onAciklamaDegis: (v: string) => void;
  onTurKoduSec: (kod: string) => void;
  onKapsamDegis: (firmaId: number | null) => void;
  onTasarimDegis: (kismi: Partial<SablonTasarimi>) => void;
  onSablonAc: (s: SablonBilgisi) => void;
  onHazirYukle: (h: HazirSablon) => void;
  onHazirlariEkle: () => Promise<void>;
  hazirYukleniyor: boolean;
  onTaslagiSifirla: () => void;
  onBosYeni: () => void;
  onYeni: () => void;
  onKaydet: (surumArtir?: boolean) => Promise<void>;
  onKopyala: (id: number) => Promise<void>;
  onSil: (s: SablonBilgisi) => void;
  onTarifKaydet: (ad: string) => Promise<void>;
  onTarifSil: (id: number) => Promise<void>;
  onEditoreGec: () => void;
  onBlokEkle: (tip: string) => void;
  onAlanEkle: (alanAd: string) => void;
  onMarkaYenile: () => Promise<void>;
  onMarkaSekmesineGit: () => void;
}

function aktifBlokBul(editor: Editor | null): AktifBlok | null {
  if (!editor) return null;
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d >= 1; d--) {
    const node = $from.node(d);
    if (node.type.name === "studyoBlok") {
      return { pos: $from.before(d), attrs: node.attrs as StudyoBlokOzellikleri };
    }
  }
  return null;
}

const rastgele = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;

export function SablonStudyosuSekmesi(p: SablonStudyosuProps) {
  const [solSekme, setSolSekme] = useState<"liste" | "bloklar">("liste");
  const [sagSekme, setSagSekme] = useState<"blok" | "sayfa" | "alan">("sayfa");
  const [sablonAra, setSablonAra] = useState("");
  const [alanAra, setAlanAra] = useState("");
  const [olcek, setOlcek] = useState(0.76);
  const [ornekGoster, setOrnekGoster] = useState(false);
  const [tasarimAcik, setTasarimAcik] = useState(false);
  const [kirtasiyeAcik, setKirtasiyeAcik] = useState(false);
  const [tarifModal, setTarifModal] = useState(false);
  const [tarifAdi, setTarifAdi] = useState("");
  const [altBilgiTaslak, setAltBilgiTaslak] = useState<string | null>(null);
  const [silinecekTarif, setSilinecekTarif] = useState<HazirTarif | null>(null);
  const [sayfaEl, setSayfaEl] = useState<HTMLDivElement | null>(null);
  const [, setSecimTik] = useState(0);
  const markaYazabilir = p.yazar && islemIzni("parametre.yaz");

  useEffect(() => {
    setAltBilgiTaslak(null);
  }, [p.kapsamFirmaId]);

  useEffect(() => {
    p.onOnizlemeDegis(ornekGoster);
    return () => p.onOnizlemeDegis(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ornekGoster]);

  useEffect(() => {
    const ed = p.editor;
    if (!ed) return;
    const guncelle = () => setSecimTik((n) => n + 1);
    ed.on("selectionUpdate", guncelle);
    ed.on("update", guncelle);
    return () => {
      ed.off("selectionUpdate", guncelle);
      ed.off("update", guncelle);
    };
  }, [p.editor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (p.yazar) void p.onKaydet(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p.yazar, p.onKaydet]);

  const aktifBlok = aktifBlokBul(p.editor);
  const aktifBlokPos = aktifBlok?.pos ?? null;
  const belgeKod = `İK-${p.turKodu}-${String(p.aktifId ?? 1).padStart(5, "0")}`;

  // Seçili bloğu A4 üzerinde belirgin çerçeve ve etiket rozetiyle vurgula
  useEffect(() => {
    const ed = p.editor;
    if (!ed?.view?.dom) return;
    ed.view.dom.querySelectorAll(".tpl-live-block.aktif-blok").forEach((el) => el.classList.remove("aktif-blok"));
    if (aktifBlokPos === null) return;
    const nodeEl = ed.view.nodeDOM(aktifBlokPos);
    if (nodeEl instanceof HTMLElement && nodeEl.classList.contains("tpl-live-block")) {
      nodeEl.classList.add("aktif-blok");
    }
    return () => {
      if (nodeEl instanceof HTMLElement) nodeEl.classList.remove("aktif-blok");
    };
  }, [p.editor, aktifBlokPos]);
  const yayinTarihi = new Date().toLocaleDateString("tr-TR");
  const firmaAdHaritasi = useMemo(() => new Map(p.firmalar.map((f) => [f.id, f.kod || f.unvan])), [p.firmalar]);

  const suzulmusSablonlar = useMemo(() => {
    const q = sablonAra.trim().toLocaleLowerCase("tr");
    return p.sablonlar.filter((s) => {
      if (!q) return true;
      const firmaAd = s.firma_id ? firmaAdHaritasi.get(s.firma_id) ?? "" : "genel";
      return `${s.ad} ${s.tur_kodu ?? ""} ${s.tur} ${firmaAd}`.toLocaleLowerCase("tr").includes(q);
    });
  }, [p.sablonlar, sablonAra, firmaAdHaritasi]);

  const suzulmusAlanlar = useMemo(() => {
    const q = alanAra.trim().toLocaleLowerCase("tr");
    return p.alanlar
      .map((g) => ({
        ...g,
        alanlar: g.alanlar.filter((a) => !q || a.ad.toLocaleLowerCase("tr").includes(q) || alanEtiketi(a.ad).toLocaleLowerCase("tr").includes(q) || a.aciklama.toLocaleLowerCase("tr").includes(q)),
      }))
      .filter((g) => g.alanlar.length);
  }, [p.alanlar, alanAra]);

  const tumTarifler: HazirTarif[] = useMemo(
    () => [
      ...HAZIR_TARIFLER,
      ...p.tarifler.map((t) => ({ id: `db-${t.id}`, dbId: t.id, ad: t.ad, ozel: true, tasarim: t.tasarim })),
    ],
    [p.tarifler],
  );

  const kategoriler = useMemo(() => [...new Set(BLOK_KATALOGU.map((b) => b.kategori))], []);

  const blokOzellikGuncelle = (kismi: Partial<StudyoBlokOzellikleri>) => {
    if (!p.editor || !aktifBlok) return;
    p.editor.chain().focus().command(({ tr, state }) => {
      const node = state.doc.nodeAt(aktifBlok.pos);
      if (!node || node.type.name !== "studyoBlok") return false;
      tr.setNodeMarkup(aktifBlok.pos, undefined, { ...node.attrs, ...kismi });
      return true;
    }).run();
  };

  const blokTasi = (yon: -1 | 1) => {
    if (!p.editor || !aktifBlok) return;
    p.editor.chain().focus().command(({ tr, state }) => {
      const idx = state.doc.resolve(aktifBlok.pos + 1).index(0);
      const hedefIdx = idx + yon;
      if (hedefIdx < 0 || hedefIdx >= state.doc.childCount) return false;
      const node = state.doc.child(idx);
      const kaynakBas = aktifBlok.pos;
      const kaynakSon = kaynakBas + node.nodeSize;
      tr.delete(kaynakBas, kaynakSon);
      let yeniPos = 0;
      for (let i = 0; i < hedefIdx; i++) yeniPos += tr.doc.child(i).nodeSize;
      tr.insert(yeniPos, node);
      return true;
    }).run();
  };

  const blokCogalt = () => {
    if (!p.editor || !aktifBlok) return;
    p.editor.chain().focus().command(({ tr, state }) => {
      const node = state.doc.nodeAt(aktifBlok.pos);
      if (!node) return false;
      tr.insert(aktifBlok.pos + node.nodeSize, node.type.create(node.attrs, node.content, node.marks));
      return true;
    }).run();
    toast.success("Blok çoğaltıldı.");
  };

  const blokSil = () => {
    if (!p.editor || !aktifBlok) return;
    if (p.editor.state.doc.childCount <= 1) {
      p.editor.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] }, { emitUpdate: true });
      p.editor.commands.focus("start");
      toast.success("Sayfa temizlendi.");
      return;
    }
    p.editor.chain().focus().command(({ tr, state }) => {
      const node = state.doc.nodeAt(aktifBlok.pos);
      if (!node) return false;
      tr.delete(aktifBlok.pos, aktifBlok.pos + node.nodeSize);
      return true;
    }).run();
  };

  const surprizYap = () => {
    p.onTasarimDegis({
      tarifId: "",
      tasarimDili: rastgele(["modern", "editorial", "grid", "minimal", "brutalist"] as const),
      kagitTonu: rastgele(["white", "pastel", "cream", "slate", "dark"] as const),
      doku: rastgele(["none", "dots", "grid", "diag"] as const),
      vurguSeridi: rastgele(["left", "top", "frame", "corner", "brutal"] as const),
      koseYaricapi: rastgele([0, 8, 14, 22] as const),
      vurguRengi: rastgele(["#1E3A5F", "#0D9488", "#7C3AED", "#DC2626", "#D2AC67", "#4F46E5", "#15803D"]),
      yazi: rastgele(["Times New Roman", "Inter", "Georgia", "Arial"] as const),
      yogunluk: rastgele(["compact", "balanced", "airy"] as const),
      qrGoster: Math.random() > 0.3,
      muhurGoster: Math.random() > 0.5,
    });
    toast.success("Sürpriz tasarım tarifi uygulandı.");
  };

  const hizliAltBilgiKaydet = async () => {
    if (!p.kapsamFirmaId) return;
    try {
      await window.api["marka:kaydet"](p.kapsamFirmaId, {
        renk: p.firmaMarkaRenk,
        altBilgi: (altBilgiTaslak ?? p.firmaGorunum.altBilgi ?? "").trim() || null,
      });
      setAltBilgiTaslak(null);
      await p.onMarkaYenile();
      toast.success("Firma altbilgisi güncellendi.");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const aktifSablon = p.sablonlar.find((s) => s.id === p.aktifId) ?? null;

  return (
    <div className="flex h-full min-h-0 w-full max-w-full min-w-0 flex-col overflow-hidden bg-background">
      {/* Kompakt Üst Başlık ve Aksiyon Çubuğu */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-sm font-bold tracking-tight">Şablon Stüdyosu</h1>
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">
            {p.sablonlar.length} Şablon
          </span>
          <span className="rounded-full border bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            v{p.surum}
          </span>
          {!p.yazar && <span className="rounded-full border bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">Salt okunur</span>}
          {p.yazar && p.kirli && <span className="text-[11px] text-warning">● Kaydedilmedi</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={p.onEditoreGec}><FileText className="size-3.5" /> Pro A4 Editör</Button>
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => a4Yazdir(p.ad || "Belge", sayfaEl)}><Printer className="size-3.5" /> Yazdır</Button>
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => htmlIndir(p.ad || belgeKod, sayfaEl)}><FileCode2 className="size-3.5" /> HTML</Button>
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={!p.aktifId} onClick={() => p.aktifId && void sablonDocxIndir(p.aktifId)} title={p.aktifId ? "Word (.docx) şablonunu indir" : "Önce şablonu kaydedin"}>
            <Download className="size-3.5" /> DOCX
          </Button>
          {p.yazar && (
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={p.onBosYeni} title="Sıfırdan tamamen boş A4 şablon aç">
              <FilePlus2 className="size-3.5" /> Boş Şablon
            </Button>
          )}
          {p.yazar && (
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={p.onYeni} title="Seçili belge türüne uygun hazır bloklarla yeni şablon aç">
              Taslaklı
            </Button>
          )}
          {p.yazar && <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => void p.onKaydet(false)}><Save className="size-3.5" /> Kaydet</Button>}
          {p.yazar && aktifSablon && (
            <Button size="sm" variant="destructive" className="h-7 px-2.5 text-xs" onClick={() => p.onSil(aktifSablon)}><Trash2 className="size-3.5" /> Sil</Button>
          )}
        </div>
      </div>

      {/* Tek Satırlık Kompakt Tasarım, Tür & Tarif Şeridi */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b bg-background px-4 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => setTasarimAcik((v) => !v)}
          className={cn(
            "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors",
            tasarimAcik
              ? "border-primary bg-primary/15 text-primary"
              : "bg-card text-foreground hover:border-primary hover:text-primary",
          )}
        >
          <Sparkles className="size-3.5" />
          Tasarım Oluşturucu
          <ChevronDown className={cn("size-3.5 transition-transform", tasarimAcik && "rotate-180")} />
        </button>

        <select
          aria-label="Belge türü"
          disabled={!p.yazar}
          className="h-7 rounded-md border bg-card px-2 text-xs font-medium disabled:opacity-60"
          value={p.turKodu}
          onChange={(e) => p.onTurKoduSec(e.target.value)}
        >
          {STUDYO_TURLERI.map((tur) => (
            <option key={tur.kod} value={tur.kod}>{tur.kod} — {tur.etiket}</option>
          ))}
        </select>

        <span className="mx-0.5 h-4 w-px bg-border" />

        <div className="flex flex-wrap items-center gap-1">
          {tumTarifler.map((tarif) => (
            <div key={tarif.id} className="inline-flex items-center">
              <button
                type="button"
                disabled={!p.yazar}
                onClick={() => p.onTasarimDegis({ ...tarif.tasarim, tarifId: tarif.id })}
                className={cn(
                  "h-6 border px-2 text-[11px] font-medium transition-colors disabled:opacity-60",
                  tarif.ozel ? "rounded-l-full" : "rounded-full",
                  p.tasarim.tarifId === tarif.id
                    ? "border-primary bg-primary/15 text-primary"
                    : "bg-card text-foreground hover:border-primary hover:text-primary",
                )}
              >
                {tarif.ad}
              </button>
              {tarif.ozel && p.yazar && tarif.dbId && (
                <button
                  type="button"
                  title="Tarifi sil"
                  onClick={() => setSilinecekTarif(tarif)}
                  className="h-6 rounded-r-full border border-l-0 bg-card px-1.5 text-[11px] text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1">
          {p.yazar && (
            <>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={surprizYap}><Shuffle className="size-3" /> Sürpriz</Button>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => { setTarifAdi(""); setTarifModal(true); }}>
                <BookmarkPlus className="size-3" /> Tarifi Kaydet
              </Button>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={!p.aktifId} onClick={() => void p.onKaydet(true)}>
                v{p.surum + 1}
              </Button>
            </>
          )}
          <button
            type="button"
            onClick={() => setKirtasiyeAcik((v) => !v)}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
              kirtasiyeAcik
                ? "border-primary bg-primary/15 text-primary"
                : "bg-card text-muted-foreground hover:border-primary hover:text-foreground",
            )}
          >
            Kırtasiye
            <ChevronDown className={cn("size-3 transition-transform", kirtasiyeAcik && "rotate-180")} />
          </button>
        </div>
      </div>

      {/* Açılır Tasarım Oluşturucu Paneli (varsayılan kapalı) */}
      {tasarimAcik && (
        <fieldset disabled={!p.yazar} className="flex shrink-0 flex-col gap-2.5 border-b bg-card px-4 py-2.5 shadow-sm disabled:opacity-80">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Tasarım Dili</Label>
              <select className="h-7 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.tasarimDili} onChange={(e) => p.onTasarimDegis({ tasarimDili: e.target.value as SablonTasarimi["tasarimDili"] })}>
                <option value="modern">Modern</option>
                <option value="editorial">Editorial</option>
                <option value="grid">İsviçre Grid</option>
                <option value="minimal">Minimalist</option>
                <option value="brutalist">Neo-Brütalist</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Kağıt / Zemin</Label>
              <select className="h-7 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.kagitTonu} onChange={(e) => p.onTasarimDegis({ kagitTonu: e.target.value as SablonTasarimi["kagitTonu"] })}>
                <option value="white">Saf Beyaz</option>
                <option value="pastel">Marka Pastel</option>
                <option value="cream">Krem / Fildişi</option>
                <option value="slate">Soğuk Gri</option>
                <option value="dark">Koyu Yönetici</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Doku / Filigran</Label>
              <select className="h-7 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.doku} onChange={(e) => p.onTasarimDegis({ doku: e.target.value as SablonTasarimi["doku"] })}>
                <option value="none">Düz (Dokusuz)</option>
                <option value="dots">Mikro Nokta</option>
                <option value="grid">İnce Izgara</option>
                <option value="diag">Diyagonal Çizgi</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Vurgu Şeridi</Label>
              <select className="h-7 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.vurguSeridi} onChange={(e) => p.onTasarimDegis({ vurguSeridi: e.target.value as SablonTasarimi["vurguSeridi"] })}>
                <option value="none">Yok</option>
                <option value="left">Sol Şerit</option>
                <option value="top">Üst Şerit</option>
                <option value="frame">İç Çerçeve</option>
                <option value="corner">Köşe Üçgeni</option>
                <option value="brutal">Brütalist Çerçeve</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Köşe / Geometri</Label>
              <select className="h-7 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.koseYaricapi} onChange={(e) => p.onTasarimDegis({ koseYaricapi: Number(e.target.value) as SablonTasarimi["koseYaricapi"] })}>
                <option value={0}>Keskin (0px)</option>
                <option value={8}>Hafif (8px)</option>
                <option value={14}>Orta (14px)</option>
                <option value={22}>Yuvarlak (22px)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Üst Rozet Metni</Label>
              <Input className="h-7 bg-secondary text-xs" value={p.tasarim.ustRozet} placeholder="KURUMSAL" onChange={(e) => p.onTasarimDegis({ ustRozet: e.target.value.slice(0, 40) })} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={p.tasarim.qrGoster} onChange={(e) => p.onTasarimDegis({ qrGoster: e.target.checked })} />
              QR Doğrulama
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={p.tasarim.muhurGoster} onChange={(e) => p.onTasarimDegis({ muhurGoster: e.target.checked })} />
              Kurumsal Onay Mührü
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Yoğunluk:</span>
              <select className="h-6 rounded border bg-secondary px-2 text-xs" value={p.tasarim.yogunluk} onChange={(e) => p.onTasarimDegis({ yogunluk: e.target.value as SablonTasarimi["yogunluk"] })}>
                <option value="compact">Sıkı</option>
                <option value="balanced">Dengeli</option>
                <option value="airy">Ferah</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Vurgu Rengi:</span>
              <input type="color" className="h-6 w-8 cursor-pointer rounded border bg-secondary p-0.5" value={p.tasarim.vurguRengi} onChange={(e) => p.onTasarimDegis({ vurguRengi: e.target.value.toUpperCase() })} />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {STUDYO_TURLERI.map((tur) => (
              <button
                key={tur.kod}
                type="button"
                onClick={() => p.onTurKoduSec(tur.kod)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  p.turKodu === tur.kod
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground hover:border-primary hover:text-foreground",
                )}
              >
                {tur.etiket} ({tur.kod})
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {/* Açılır Kurumsal Kırtasiye Paneli (varsayılan kapalı) */}
      {kirtasiyeAcik && (
        <div className="grid shrink-0 gap-3 border-b bg-card px-4 py-2.5 text-xs md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Kapsam / Firma</Label>
            <select disabled={!p.yazar} className="h-7 w-full rounded-md border bg-secondary px-2 text-xs" value={p.kapsamFirmaId ?? ""} onChange={(e) => p.onKapsamDegis(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Tüm firmalar (Genel)</option>
              {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod} — {f.unvan}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Ticari Unvan (Firmalar)</Label>
            <Input className="h-7 bg-secondary/50 text-xs" readOnly value={p.firmaGorunum.unvan} />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">E-posta / Telefon</Label>
            <Input className="h-7 bg-secondary/50 text-xs" readOnly value={[p.firmaGorunum.eposta, p.firmaGorunum.telefon].filter(Boolean).join(" · ") || "—"} />
          </div>
          <div className="flex items-end gap-2">
            <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={p.onMarkaSekmesineGit}>
              {p.yazar ? "Marka Kitinde Düzenle" : "Marka Kitini Görüntüle"}
            </Button>
          </div>
          {p.kapsamFirmaId && markaYazabilir && (
            <div className="flex items-end gap-2 md:col-span-2 lg:col-span-4">
              <div className="flex-1 space-y-1">
                <Label className="text-[11px] text-muted-foreground">Hızlı Belge Altbilgisi</Label>
                <Input
                  className="h-7 bg-secondary text-xs"
                  maxLength={400}
                  value={altBilgiTaslak ?? p.firmaGorunum.altBilgi ?? ""}
                  placeholder="Adres, e-posta, telefon..."
                  onChange={(e) => setAltBilgiTaslak(e.target.value)}
                />
              </div>
              <Button size="sm" className="h-7 text-xs" onClick={() => void hizliAltBilgiKaydet()}>Altbilgiyi Kaydet</Button>
            </div>
          )}
        </div>
      )}

      {/* 3 Sütunlu Görsel Kurucu — kalan ekranın tamamını doldurur */}
      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[240px_minmax(340px,1fr)_275px] overflow-x-auto overflow-y-hidden">
        {/* SOL SÜTUN: Şablonlar & Blok Paleti */}
        <aside className="flex min-h-0 min-w-0 flex-col overflow-x-hidden border-r bg-card">
          <div className="flex border-b bg-secondary">
            <button type="button" onClick={() => setSolSekme("liste")} className={cn("flex-1 border-b-2 px-2 py-2 text-xs font-semibold", solSekme === "liste" ? "border-primary bg-card text-primary" : "border-transparent text-muted-foreground")}>
              Şablonlar ({p.sablonlar.length})
            </button>
            <button type="button" onClick={() => setSolSekme("bloklar")} className={cn("flex-1 border-b-2 px-2 py-2 text-xs font-semibold", solSekme === "bloklar" ? "border-primary bg-card text-primary" : "border-transparent text-muted-foreground")}>
              + Blok Paleti
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {solSekme === "liste" ? (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
                  <Input className="h-8 pl-8 text-xs" placeholder="Şablon ara..." value={sablonAra} onChange={(e) => setSablonAra(e.target.value)} />
                </div>
                {suzulmusSablonlar.map((s) => {
                  const tur = turBilgisi(s.tur_kodu ?? "FRM");
                  const kapsam = s.firma_id ? firmaAdHaritasi.get(s.firma_id) ?? "Firma" : "Genel";
                  return (
                    <div
                      key={s.id}
                      onClick={() => p.onSablonAc(s)}
                      className={cn(
                        "cursor-pointer rounded-lg border p-2.5 transition-colors",
                        s.id === p.aktifId ? "border-primary bg-primary/10" : "bg-secondary/50 hover:bg-secondary",
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white" style={{ backgroundColor: tur.renk }}>
                          {s.tur_kodu ?? "FRM"}
                        </span>
                        <div className="flex items-center gap-1">
                          <span className="rounded bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground">{kapsam}</span>
                          <span className="rounded bg-card px-1.5 py-0.5 text-[10px] font-semibold">v{s.surum ?? 1}</span>
                        </div>
                      </div>
                      <div className="truncate text-xs font-semibold">{s.ad}</div>
                      {!s.studyo && <div className="mt-0.5 text-[10px] text-muted-foreground">Word (.docx) · Tıkla &amp; Düzenle</div>}
                      {p.yazar && (
                        <div className="mt-2 flex gap-1 border-t pt-1.5" onClick={(e) => e.stopPropagation()}>
                          <Button size="sm" variant="outline" className="h-6 flex-1 text-[11px]" onClick={() => { p.onSablonAc(s); setSagSekme("sayfa"); }}>Düzenle</Button>
                          <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" title="Kopyala" onClick={() => void p.onKopyala(s.id)}><Copy className="size-3" /></Button>
                          <Button size="sm" variant="destructive" className="h-6 px-2 text-[11px]" title="Sil" onClick={() => p.onSil(s)}><Trash2 className="size-3" /></Button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {!suzulmusSablonlar.length && (
                  <p className="py-2 text-center text-xs text-muted-foreground">
                    {p.sablonlar.length ? "Eşleşen şablon yok." : "Henüz kayıtlı şablon yok."}
                  </p>
                )}

                <div className="mt-3 space-y-1.5 border-t pt-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      Hazır Şablonlar ({HAZIR_SABLONLAR.length})
                    </span>
                    {p.yazar && !p.sablonlar.some((s) => s.studyo) && (
                      <Button
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        disabled={p.hazirYukleniyor}
                        onClick={() => void p.onHazirlariEkle()}
                      >
                        {p.hazirYukleniyor ? "Ekleniyor..." : "Hepsini Ekle"}
                      </Button>
                    )}
                  </div>
                  {HAZIR_SABLONLAR.map((h) => {
                    const tur = turBilgisi(h.turKodu);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        disabled={!p.yazar}
                        onClick={() => p.onHazirYukle(h)}
                        className="block w-full rounded-md border bg-secondary/40 px-2 py-1.5 text-left transition-colors hover:border-primary hover:bg-primary/10 disabled:opacity-60"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="rounded px-1 py-0.5 font-mono text-[9px] font-bold text-white" style={{ backgroundColor: tur.renk }}>
                            {h.turKodu}
                          </span>
                          <span className="truncate text-[11px] font-semibold">{h.ad}</span>
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[10px] text-muted-foreground">{h.aciklama}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] text-muted-foreground">Tıklayarak aktif şablona modüler blok ekleyin:</p>
                {kategoriler.map((kat) => (
                  <div key={kat} className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{kat}</div>
                    {BLOK_KATALOGU.filter((b) => b.kategori === kat).map((b) => (
                      <button
                        key={b.tip}
                        type="button"
                        disabled={!p.yazar || ornekGoster}
                        onClick={() => p.onBlokEkle(b.tip)}
                        className="w-full rounded-md border bg-secondary/70 px-2.5 py-2 text-left text-xs font-medium transition-colors hover:border-primary hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                      >
                        + {b.etiket}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* ORTA SÜTUN: Canlı A4 Düzenleyici */}
        <section className="flex min-h-0 min-w-0 flex-col bg-muted/40">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-3 py-1.5 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-foreground">
                {ornekGoster ? "Önizleme Modu (Salt okunur)" : "Canlı A4 Düzenleyici"}
              </span>
              {aktifBlok && p.yazar && !ornekGoster && (
                <div className="ml-2 inline-flex items-center gap-0.5 rounded-md border bg-secondary px-1 py-0.5">
                  <span className="px-1 text-[10px] font-semibold text-primary">{aktifBlok.attrs.etiket}</span>
                  <button type="button" title="Yukarı taşı" onClick={() => blokTasi(-1)} className="rounded p-0.5 hover:bg-card"><ArrowUp className="size-3" /></button>
                  <button type="button" title="Aşağı taşı" onClick={() => blokTasi(1)} className="rounded p-0.5 hover:bg-card"><ArrowDown className="size-3" /></button>
                  <button type="button" title="Çoğalt" onClick={blokCogalt} className="rounded p-0.5 hover:bg-card"><Copy className="size-3" /></button>
                  <button type="button" title="Sil" onClick={blokSil} className="rounded p-0.5 text-destructive hover:bg-destructive/15"><Trash2 className="size-3" /></button>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={ornekGoster} onChange={(e) => setOrnekGoster(e.target.checked)} />
                Örnek Verileri Göster
              </label>
              <select className="h-7 rounded border bg-secondary px-1.5 text-xs" value={olcek} onChange={(e) => setOlcek(Number(e.target.value))}>
                {[0.55, 0.65, 0.76, 0.9, 1].map((z) => <option key={z} value={z}>%{Math.round(z * 100)}</option>)}
              </select>
            </div>
          </div>
          {p.yazar && !ornekGoster && (
            <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b bg-background px-2.5 py-1 text-xs">
              <Button size="icon" variant="ghost" className="size-7" title="Geri al" onClick={() => p.editor?.chain().focus().undo().run()}><Undo2 className="size-3.5" /></Button>
              <Button size="icon" variant="ghost" className="size-7" title="Yinele" onClick={() => p.editor?.chain().focus().redo().run()}><Redo2 className="size-3.5" /></Button>
              <span className="mx-1 h-4 w-px bg-border" />
              <Button size="icon" variant={p.editor?.isActive("bold") ? "default" : "ghost"} className="size-7" title="Kalın" onClick={() => p.editor?.chain().focus().toggleBold().run()}><Bold className="size-3.5" /></Button>
              <Button size="icon" variant={p.editor?.isActive("italic") ? "default" : "ghost"} className="size-7" title="İtalik" onClick={() => p.editor?.chain().focus().toggleItalic().run()}><Italic className="size-3.5" /></Button>
              <Button size="icon" variant={p.editor?.isActive("underline") ? "default" : "ghost"} className="size-7" title="Altı çizili" onClick={() => p.editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon className="size-3.5" /></Button>
              <span className="mx-1 h-4 w-px bg-border" />
              <Button size="icon" variant={p.editor?.isActive("heading", { level: 1 }) ? "default" : "ghost"} className="size-7" title="Başlık 1" onClick={() => p.editor?.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 className="size-3.5" /></Button>
              <Button size="icon" variant={p.editor?.isActive("heading", { level: 2 }) ? "default" : "ghost"} className="size-7" title="Başlık 2" onClick={() => p.editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 className="size-3.5" /></Button>
              <span className="mx-1 h-4 w-px bg-border" />
              <Button size="icon" variant={p.editor?.isActive({ textAlign: "left" }) ? "default" : "ghost"} className="size-7" title="Sola hizala" onClick={() => p.editor?.chain().focus().setTextAlign("left").run()}><AlignLeft className="size-3.5" /></Button>
              <Button size="icon" variant={p.editor?.isActive({ textAlign: "center" }) ? "default" : "ghost"} className="size-7" title="Ortala" onClick={() => p.editor?.chain().focus().setTextAlign("center").run()}><AlignCenter className="size-3.5" /></Button>
              <Button size="icon" variant={p.editor?.isActive({ textAlign: "right" }) ? "default" : "ghost"} className="size-7" title="Sağa hizala" onClick={() => p.editor?.chain().focus().setTextAlign("right").run()}><AlignRight className="size-3.5" /></Button>
              <Button size="icon" variant={p.editor?.isActive({ textAlign: "justify" }) ? "default" : "ghost"} className="size-7" title="İki yana yasla" onClick={() => p.editor?.chain().focus().setTextAlign("justify").run()}><AlignJustify className="size-3.5" /></Button>
              <span className="mx-1 h-4 w-px bg-border" />
              <Button size="icon" variant={p.editor?.isActive("bulletList") ? "default" : "ghost"} className="size-7" title="Madde listesi" onClick={() => p.editor?.chain().focus().toggleBulletList().run()}><List className="size-3.5" /></Button>
              <Button size="icon" variant="ghost" className="size-7" title="Tablo ekle (3×3)" onClick={() => p.editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 className="size-3.5" /></Button>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => p.onBlokEkle("callout_note")}>+ Bilgi Kutusu</Button>
              <div className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => setSolSekme("bloklar")}>+ Blok</Button>
                <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => setSagSekme("alan")}>+ Alan</Button>
              </div>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-auto p-6 pb-16">
            <A4SayfaOnizleme
              sayfaRef={setSayfaEl}
              tasarim={p.tasarim}
              firma={p.firmaGorunum}
              belgeKod={belgeKod}
              revizyon={`Rev ${String(p.surum - 1).padStart(2, "0")}`}
              yayinTarihi={yayinTarihi}
              evrakNo="—"
              onizleme={ornekGoster}
              olcek={olcek}
            >
              <EditorContent editor={p.editor} />
            </A4SayfaOnizleme>
          </div>
        </section>

        {/* SAĞ SÜTUN: Özellik Denetçisi */}
        <aside className="flex min-h-0 min-w-0 flex-col overflow-x-hidden border-l bg-card">
          <div className="flex border-b bg-secondary">
            <button type="button" onClick={() => setSagSekme("blok")} className={cn("flex-1 border-b-2 px-2 py-2 text-xs font-semibold", sagSekme === "blok" ? "border-primary bg-card text-primary" : "border-transparent text-muted-foreground")}>Blok</button>
            <button type="button" onClick={() => setSagSekme("sayfa")} className={cn("flex-1 border-b-2 px-2 py-2 text-xs font-semibold", sagSekme === "sayfa" ? "border-primary bg-card text-primary" : "border-transparent text-muted-foreground")}>Sayfa &amp; Stil</button>
            <button type="button" onClick={() => setSagSekme("alan")} className={cn("flex-1 border-b-2 px-2 py-2 text-xs font-semibold", sagSekme === "alan" ? "border-primary bg-card text-primary" : "border-transparent text-muted-foreground")}>Alanlar</button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            {sagSekme === "blok" ? (
              aktifBlok ? (
                <fieldset disabled={!p.yazar} className="space-y-3 disabled:opacity-75">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Blok Etiketi</Label>
                    <Input className="h-8 text-xs" value={aktifBlok.attrs.etiket} onChange={(e) => blokOzellikGuncelle({ etiket: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Hizalama</Label>
                      <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={aktifBlok.attrs.hiza} onChange={(e) => blokOzellikGuncelle({ hiza: e.target.value as StudyoBlokOzellikleri["hiza"] })}>
                        <option value="">Varsayılan</option>
                        <option value="left">Sola</option>
                        <option value="center">Ortala</option>
                        <option value="right">Sağa</option>
                        <option value="justify">İki Yana</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Alt Boşluk (px)</Label>
                      <Input type="number" min={0} max={48} className="h-8 text-xs" value={aktifBlok.attrs.altBosluk} onChange={(e) => blokOzellikGuncelle({ altBosluk: Number(e.target.value) || 0 })} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Blok Arka Planı</Label>
                    <div className="flex flex-wrap gap-1">
                      {[["Şeffaf", "transparent"], ["Açık Gri", "#F8FAFC"], ["Açık Sarı", "#FEFCE8"], ["Açık Mavi", "#EFF6FF"]].map(([et, renk]) => (
                        <Button key={renk} size="sm" variant={aktifBlok.attrs.zemin === renk ? "default" : "outline"} className="h-7 text-[11px]" onClick={() => blokOzellikGuncelle({ zemin: renk! })}>
                          {et}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Sık Kullanılan Alan Ekle</Label>
                    <div className="flex flex-wrap gap-1">
                      {["personel.ad_soyad", "personel.tc", "lokasyon.ad", "personel.gorev", "bugun", "belge.evrak_no"].map((k) => (
                        <button key={k} type="button" disabled={!p.yazar} onClick={() => p.onAlanEkle(k)} className="rounded border bg-secondary px-1.5 py-0.5 font-mono text-[10px] hover:border-primary hover:text-primary">
                          + {alanEtiketi(k)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-1.5 pt-2">
                    <Button size="sm" variant="outline" className="flex-1" onClick={blokCogalt}>Çoğalt</Button>
                    <Button size="sm" variant="destructive" onClick={blokSil}>Bloğu Sil</Button>
                  </div>
                </fieldset>
              ) : (
                <div className="rounded-lg border border-dashed p-4 text-center text-muted-foreground">
                  <p className="font-semibold text-foreground">Seçili blok yok</p>
                  <p className="mt-1">Özelliklerini düzenlemek için A4 tuvaldeki herhangi bir bloğun içine tıklayın veya sol panelden blok ekleyin.</p>
                </div>
              )
            ) : sagSekme === "sayfa" ? (
              <fieldset disabled={!p.yazar} className="space-y-3 disabled:opacity-75">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Şablon Adı</Label>
                  <Input className="h-8 text-xs" value={p.ad} onChange={(e) => p.onAdDegis(e.target.value)} placeholder="Örn: İş Başvuru Formu" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Firma Kapsamı</Label>
                  <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={p.kapsamFirmaId ?? ""} onChange={(e) => p.onKapsamDegis(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Tüm firmalar (Genel)</option>
                    {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod} — {f.unvan}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Belge Türü</Label>
                    <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={p.turKodu} onChange={(e) => p.onTurKoduSec(e.target.value)}>
                      {STUDYO_TURLERI.map((t) => <option key={t.kod} value={t.kod}>{t.kod} — {t.etiket}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Antet Düzeni</Label>
                    <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.antetDuzeni} onChange={(e) => p.onTasarimDegis({ antetDuzeni: e.target.value as SablonTasarimi["antetDuzeni"] })}>
                      <option value="classic">Klasik</option>
                      <option value="centered">Ortalanmış</option>
                      <option value="minimal">Minimal</option>
                      <option value="none">Antetsiz</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Yazı Tipi</Label>
                    <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={p.tasarim.yazi} onChange={(e) => p.onTasarimDegis({ yazi: e.target.value })}>
                      {YAZI_TIPLERI.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Kenar (mm)</Label>
                    <Input type="number" min={5} max={50} className="h-8 text-xs" value={p.tasarim.kenarMm} onChange={(e) => p.onTasarimDegis({ kenarMm: Math.min(50, Math.max(5, Number(e.target.value) || 16)) })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Punto</Label>
                    <Input type="number" step={0.5} min={7} max={24} className="h-8 text-xs" value={p.tasarim.boyutPt} onChange={(e) => p.onTasarimDegis({ boyutPt: Math.min(24, Math.max(7, Number(e.target.value) || 10.5)) })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Satır Aralığı</Label>
                    <Input type="number" step={0.05} min={1} max={2.5} className="h-8 text-xs" value={p.tasarim.satirAraligi} onChange={(e) => p.onTasarimDegis({ satirAraligi: Math.min(2.5, Math.max(1, Number(e.target.value) || 1.4)) })} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Sayfa Filigranı (isteğe bağlı)</Label>
                  <Input className="h-8 text-xs" value={p.tasarim.filigran} placeholder="TASLAK / GİZLİ" onChange={(e) => p.onTasarimDegis({ filigran: e.target.value.slice(0, 40) })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Açıklama</Label>
                  <Textarea rows={2} className="text-xs" value={p.aciklama} onChange={(e) => p.onAciklamaDegis(e.target.value)} />
                </div>
                <div className="space-y-1.5 pt-1">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={p.tasarim.isoAltbilgi} onChange={(e) => p.onTasarimDegis({ isoAltbilgi: e.target.checked })} />
                    ISO Doküman Bilgi Kartı
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={p.tasarim.iletisimAltbilgi} onChange={(e) => p.onTasarimDegis({ iletisimAltbilgi: e.target.checked })} />
                    Firma İletişim Altbilgisi
                  </label>
                </div>
                <Button size="sm" variant="outline" className="h-7 w-full text-[11px]" onClick={p.onTaslagiSifirla}>
                  <RotateCcw className="size-3" /> Türe Göre Taslağı Sıfırla
                </Button>
              </fieldset>
            ) : (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
                  <Input className="h-8 pl-8 text-xs" placeholder="Alan ara..." value={alanAra} onChange={(e) => setAlanAra(e.target.value)} />
                </div>
                {!!p.bilinmeyen.length && (
                  <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-[11px]">
                    Sözlükte olmayan alan: <b>{p.bilinmeyen.join(", ")}</b>. Belge üretirken hata vermemesi için adı kontrol edin.
                  </div>
                )}
                {suzulmusAlanlar.map((g) => (
                  <div key={g.grup} className="space-y-0.5">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{GRUP_ADI[g.grup] ?? g.grup}</div>
                    {g.alanlar.map((a) => (
                      <button
                        key={a.ad}
                        type="button"
                        disabled={!p.yazar || ornekGoster}
                        title={`${a.aciklama} (${a.ad})`}
                        onClick={() => p.onAlanEkle(a.ad)}
                        className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-primary/10 hover:text-primary disabled:opacity-50"
                      >
                        <span className="truncate font-medium">{alanEtiketi(a.ad)}</span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{a.ad.split(".").pop()}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Tarif kaydet modalı */}
      {tarifModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setTarifModal(false)}>
          <div className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold">Tasarım Tarifini Kaydet</h3>
            <div className="space-y-1">
              <Label>Tarif Adı</Label>
              <Input value={tarifAdi} onChange={(e) => setTarifAdi(e.target.value)} placeholder="Örn: Kurumsal Resmi Form" autoFocus />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setTarifModal(false)}>Vazgeç</Button>
              <Button onClick={() => { if (!tarifAdi.trim()) { toast.error("Tarif adı yazın."); return; } void p.onTarifKaydet(tarifAdi.trim()).then(() => setTarifModal(false)).catch(() => {}); }}>
                Kaydet
              </Button>
            </div>
          </div>
        </div>
      )}

      <Onay
        acik={silinecekTarif !== null}
        kapat={() => setSilinecekTarif(null)}
        baslik="Tasarım Tarifini Sil"
        aciklama={<span><strong>{silinecekTarif?.ad}</strong> tasarım tarifini kalıcı olarak silmek istediğinize emin misiniz?</span>}
        onayMetni="Evet, Sil"
        onayla={() => silinecekTarif?.dbId ? p.onTarifSil(silinecekTarif.dbId) : undefined}
      />
    </div>
  );
}

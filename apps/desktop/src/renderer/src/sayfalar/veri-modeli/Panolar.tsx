/**
 * Veri Modeli > Panolar: gösterge panosu ve pano düzenleyici.
 * - Görüntüleme: 4 sütunlu ızgara, sayfa süzgeçleri + yıl, kartlar arası süzme (grafik/satır tıklayınca diğer kartlar süzülür).
 * - Düzenleme: sağda üç katlanır panel — Süzgeçler (sayfa süzgeçleri), Oluştur (Bileşenler / Kart / Sayfa sekmeleri), Veri (tablolar ve
 *   alanlar). Bileşene tıklamak/sürüklemek kart ekler; alanı karta sürüklemek ya da tıklamak seçili karta ekler. Kart köşesinden
 *   boyutlandırılır, başlığından sürüklenerek sıralanır. Kart kendi sorgusunu taşır (kayıtlı sorgu şartı yok); eski kayıtlı sorgu
 *   öğeleri de çalışır.
 */
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  CalendarDays, Check, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, Copy, Filter, GripVertical, Hash,
  LayoutDashboard, Pencil, Plus, Rows3, Search, Sigma, Sparkles, Trash2, TriangleAlert, X,
} from "lucide-react";
import {
  FILTRE_ADLARI, MODEL_TABLOLARI, TOPLAMA_ADLARI, alanKaynagi, alanTablosu, bilesenTuru, kullanilabilirAlanlar, modelAlani,
  sayfaSuzgecleri, type BilesenTuru, type KayitliSorgu, type ModelAlani, type ModelSonucu, type ModelSorgusu, type Pano, type PanoAyari,
  type PanoOgesi, type SorguFiltresi, type SorguGorunumu, type Toplama,
} from "@bordro/db/veri-modeli";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { LACIVERT_ZEMIN, PALETLER, paletRenkleri } from "@/lib/grafik";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";
import { SonucGorunumu, kisaMi } from "./SonucGorunumu";
import { BILESENLER, BILESEN_GRUPLARI, BilesenIkonu, bilesenBul, sorguGorunumu } from "./bilesenler";
import { Birakma, Cip, KonumSecimi, SuzgecDialog } from "./ortak";

const YUKSEKLIK = { 1: 150, 2: 320, 3: 490, 4: 660 } as const;
const GENISLIK = { 1: "col-span-1", 2: "col-span-2", 3: "col-span-3", 4: "col-span-4" } as const;
const yeniId = () => Math.random().toString(36).slice(2, 10);
const bosSorgu = (kaynak = "bordro"): ModelSorgusu => ({ kaynak, boyutlar: [], olculer: [] });
const bosMu = (s: ModelSorgusu) => !s.boyutlar.length && !s.olculer.length && !s.hesaplananlar?.length;
const tabloAdi = (id: string) => MODEL_TABLOLARI.find((t) => t.id === id)?.ad ?? id;
const ZAMAN = /\.(donem|vadeDonem|tarih|baslangic|vade|iseGiris|cikis|dogumTarihi|yil|ay)$/;

function filtreMetni(f: SorguFiltresi): string {
  const a = modelAlani(f.alan)?.ad ?? f.alan;
  if (f.op === "bos" || f.op === "dolu") return `${a} ${FILTRE_ADLARI[f.op]}`;
  const d = Array.isArray(f.deger) ? (f.op === "arasinda" ? f.deger.join(" – ") : f.deger.join(", ")) : String(f.deger ?? "");
  return `${a} ${FILTRE_ADLARI[f.op]} ${d}`;
}

const DEGER_TURLERI = new Set<BilesenTuru>(["kpi", "kpiTrend", "cokluKpi", "gosterge", "cizgiselGosterge"]);
function otomatikBaslik(s: ModelSorgusu | null, tur?: BilesenTuru): string {
  if (!s || bosMu(s)) return "Yeni kart";
  const olcu = [...s.olculer.map((o) => modelAlani(o.alan)?.ad ?? o.alan), ...(s.hesaplananlar ?? []).map((h) => h.ad)].join(", ");
  if (tur && DEGER_TURLERI.has(tur)) return olcu || "Kart";
  const boyut = s.boyutlar.map((b) => modelAlani(b)?.ad ?? b).join(", ");
  return [olcu, boyut && `${boyut} kırılımında`].filter(Boolean).join(" · ") || "Kart";
}

/** Alanı karta ekler; boş kartta kaynak alanın tablosuna göre seçilir. */
function alanEkle(s: ModelSorgusu, id: string, hedef?: "boyutlar" | "sutunlar" | "olculer"): { sorgu: ModelSorgusu } | { hata: string } {
  const a = modelAlani(id);
  if (!a) return { hata: "Alan bulunamadı." };
  const kullanilir = (k: string) => kullanilabilirAlanlar(k).some((x) => x.id === id);
  if (!kullanilir(s.kaynak)) {
    if (!bosMu(s)) return { hata: `"${a.ad}" bu kartın kaynağından (${tabloAdi(s.kaynak)}) kullanılamaz. Yeni kart ekleyin ya da kartı boşaltın.` };
    const k = a.tur === "olcu" ? alanTablosu(id) : alanKaynagi(id);
    if (!k || !kullanilir(k)) return { hata: `"${a.ad}" için uygun kaynak yok.` };
    s = { ...s, kaynak: k, filtreler: [] };
  }
  const h = hedef ?? (a.tur === "olcu" ? "olculer" : "boyutlar");
  if (h === "olculer") {
    if (a.tur !== "olcu") return { hata: "Değerler'e ölçü bırakılır (Σ işaretli alanlar)." };
    return { sorgu: { ...s, olculer: [...s.olculer, { alan: id, toplama: a.toplama ?? "toplam" }] } };
  }
  if (a.tur !== "boyut") return { hata: "Satırlar / Sütunlar'a boyut bırakılır." };
  if (h === "boyutlar") return { sorgu: { ...s, boyutlar: s.boyutlar.includes(id) ? s.boyutlar : [...s.boyutlar, id], sutunlar: (s.sutunlar ?? []).filter((x) => x !== id) } };
  return { sorgu: { ...s, sutunlar: (s.sutunlar ?? []).includes(id) ? s.sutunlar : [...(s.sutunlar ?? []), id], boyutlar: s.boyutlar.filter((x) => x !== id) } };
}

/** Bir kartın çizim hatası yalnız o kartı etkilesin (bütün ekran boşalmasın). */
class KartSiniri extends Component<{ children: ReactNode; anahtar: string }, { hata: string | null; anahtar: string }> {
  state = { hata: null as string | null, anahtar: this.props.anahtar };
  static getDerivedStateFromError(e: unknown) { return { hata: e instanceof Error ? e.message : String(e) }; }
  static getDerivedStateFromProps(p: { anahtar: string }, s: { anahtar: string }) {
    return p.anahtar !== s.anahtar ? { hata: null, anahtar: p.anahtar } : null;
  }
  componentDidCatch(e: unknown) { console.error("Pano kartı çizilemedi:", e); }
  render() {
    return this.state.hata
      ? <div className="p-3 text-xs text-destructive">Bu kart çizilemedi: {this.state.hata}</div>
      : this.props.children;
  }
}

// ---------- Kart ----------
function PanoKarti({ oge, sorgu, kayitliAd, firmaId, yil, suzgecler, koyu, renkler, zemin, duzenle, secili, sec, degistir, sil, cogalt, ac, detay, surukle }: {
  oge: PanoOgesi; sorgu: ModelSorgusu | null; kayitliAd?: string; firmaId: number | null; yil: number | null; suzgecler: SorguFiltresi[];
  koyu: boolean; renkler: string[]; zemin?: "tema" | "lacivert"; duzenle: boolean; secili: boolean;
  sec: () => void; degistir: (o: PanoOgesi) => void; sil: () => void; cogalt: () => void; ac: () => void;
  detay: (d: Array<{ alan: string; deger: string | number | null }>) => void;
  surukle: { bas: () => void; uzerinde: () => void; birak: () => void };
}) {
  const [sonuc, setSonuc] = useState<ModelSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [ustunde, setUstunde] = useState(false);
  const kutu = useRef<HTMLDivElement>(null);
  const tur = bilesenTuru(oge.gorunum);
  const etkin = useMemo(() => (sorgu && !bosMu(sorgu) ? sayfaSuzgecleri(sorgu, yil, suzgecler) : null), [sorgu, yil, suzgecler]);
  const anahtar = etkin ? JSON.stringify(etkin.sorgu) : "";
  useEffect(() => {
    if (!etkin || tur === "metin") { setSonuc(null); return; }
    let iptal = false;
    setHata(null);
    window.api["model:sorgula"](firmaId, etkin.sorgu).then((s) => !iptal && setSonuc(s), (e) => !iptal && setHata(hataMesaji(e)));
    return () => { iptal = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anahtar, firmaId, tur]);
  const y = YUKSEKLIK[oge.yukseklik];

  const boyutla = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = kutu.current;
    const izgara = el?.parentElement;
    if (!el || !izgara) return;
    const sutun = (izgara.clientWidth - 3 * 12) / 4;
    const bas = { x: e.clientX, y: e.clientY, w: el.offsetWidth, h: el.offsetHeight };
    let son = { g: oge.genislik, y: oge.yukseklik };
    const hareket = (m: PointerEvent) => {
      const g = Math.min(4, Math.max(1, Math.round((bas.w + m.clientX - bas.x + 12) / (sutun + 12)))) as PanoOgesi["genislik"];
      const hedef = bas.h + m.clientY - bas.y;
      const yy = ([1, 2, 3, 4] as const).reduce((a, b) => (Math.abs(YUKSEKLIK[b] - hedef) < Math.abs(YUKSEKLIK[a] - hedef) ? b : a), 1 as PanoOgesi["yukseklik"]);
      if (g !== son.g || yy !== son.y) { son = { g, y: yy }; degistir({ ...oge, genislik: g, yukseklik: yy }); }
    };
    const birak = () => { window.removeEventListener("pointermove", hareket); window.removeEventListener("pointerup", birak); };
    window.addEventListener("pointermove", hareket);
    window.addEventListener("pointerup", birak);
  };

  const govde = tur === "metin"
    ? <SonucGorunumu sonuc={{ kolonlar: [], satirlar: [], sql: "", kesildi: false }} sorgu={bosSorgu()} gorunum="metin" koyu={koyu} ayar={oge.ayar} />
    : !sorgu ? <div className="p-3 text-xs text-muted-foreground">Bu kartın kayıtlı sorgusu silinmiş.</div>
    : !etkin ? (
      <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-xs text-muted-foreground">
        <BilesenIkonu tur={tur} className="h-8 w-10 opacity-60" />
        {duzenle ? "Veri panelinden alanları bu karta sürükleyin." : "Boş kart."}
      </div>
    )
    : hata ? <div className="p-3 text-xs text-destructive">{hata}</div>
    : sonuc ? (
      <KartSiniri anahtar={`${tur}-${oge.yukseklik}-${oge.genislik}-${anahtar}`}>
        <SonucGorunumu sonuc={sonuc} sorgu={etkin.sorgu} gorunum={tur} koyu={koyu} yukseklik={y - 46} kucuk ayar={oge.ayar}
          renkler={renkler} zemin={zemin} detay={duzenle ? undefined : detay} />
      </KartSiniri>
    )
    : <div className="p-3 text-xs text-muted-foreground">Yükleniyor…</div>;

  return (
    <div ref={kutu}
      className={cn("relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm", GENISLIK[oge.genislik],
        duzenle && "cursor-pointer", secili && "ring-2 ring-primary", ustunde && "ring-2 ring-primary/60")}
      style={{ height: y }}
      onClick={duzenle ? sec : undefined}
      onDragOver={(e) => {
        if (!duzenle) return;
        const t = e.dataTransfer.types;
        if (t.includes("text/alan") || t.includes("text/bilesen") || t.includes("text/pano")) { e.preventDefault(); setUstunde(true); if (t.includes("text/pano")) surukle.uzerinde(); }
      }}
      onDragLeave={() => setUstunde(false)}
      onDrop={(e) => {
        if (!duzenle) return;
        e.preventDefault(); setUstunde(false);
        const alan = e.dataTransfer.getData("text/alan");
        const bilesen = e.dataTransfer.getData("text/bilesen");
        if (alan) {
          const r = alanEkle(sorgu ?? bosSorgu(), alan);
          if ("hata" in r) toast.error(r.hata); else degistir({ ...oge, sorgu: r.sorgu, sorguId: undefined });
          sec();
        } else if (bilesen) {
          const b = bilesenBul(bilesen);
          if (b) degistir({ ...oge, gorunum: b.tur, ayar: { ...b.ayar, ...oge.ayar } });
          sec();
        } else surukle.birak();
      }}>
      <div className="flex items-start gap-1.5 px-3 pb-1 pt-2"
        draggable={duzenle} onDragStart={(e) => { e.dataTransfer.setData("text/pano", oge.id); surukle.bas(); }}>
        {duzenle && <GripVertical className="mt-0.5 size-3.5 shrink-0 cursor-grab text-muted-foreground" />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <button type="button" className="truncate text-left text-[13px] font-semibold enabled:hover:underline" title={duzenle ? undefined : "Keşfet'te aç"}
              disabled={duzenle || !sorgu || tur === "metin"} onClick={(e) => { e.stopPropagation(); ac(); }}>
              {oge.baslik || (tur === "metin" ? "" : kayitliAd || otomatikBaslik(sorgu, tur))}
            </button>
            {!!etkin?.uygulanmayan.length && (
              <span title={`Bu kartta uygulanmayan süzgeç: ${etkin.uygulanmayan.join(", ")} (kartın kaynağından ulaşılamıyor)`}>
                <TriangleAlert className="size-3.5 text-amber-500" />
              </span>
            )}
          </div>
          {oge.altBaslik && <div className="truncate text-[11px] text-muted-foreground">{oge.altBaslik}</div>}
        </div>
        {duzenle && (
          <div className="flex shrink-0 items-center">
            <Button size="icon" variant="ghost" className="size-6" aria-label="Çoğalt" title="Çoğalt" onClick={(e) => { e.stopPropagation(); cogalt(); }}><Copy className="size-3.5" /></Button>
            <Button size="icon" variant="ghost" className="size-6" aria-label="Kaldır" title="Kaldır" onClick={(e) => { e.stopPropagation(); sil(); }}><X className="size-3.5" /></Button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1">{govde}</div>
      {duzenle && (
        <div onPointerDown={boyutla} title="Boyutlandır" onClick={(e) => e.stopPropagation()}
          className="absolute bottom-0 right-0 size-4 cursor-se-resize"
          style={{ background: "linear-gradient(135deg, transparent 50%, var(--muted-foreground) 50%)", opacity: 0.5 }} />
      )}
    </div>
  );
}

// ---------- Paneller ----------
function KatlanirPanel({ baslik, acik, degistir, children, className }: { baslik: string; acik: boolean; degistir: () => void; children: ReactNode; className?: string }) {
  if (!acik) {
    return (
      <button type="button" onClick={degistir} title={`${baslik} panelini aç`}
        className="flex w-9 shrink-0 flex-col items-center gap-2 rounded-lg border bg-card py-2 text-xs text-muted-foreground hover:text-foreground">
        <ChevronsLeft className="size-4" />
        <span className="[writing-mode:vertical-rl]">{baslik}</span>
      </button>
    );
  }
  return (
    <div className={cn("flex w-60 shrink-0 flex-col overflow-hidden rounded-lg border bg-card", className)}>
      <div className="flex items-center justify-between border-b px-3 py-2 text-sm font-semibold">
        {baslik}
        <button type="button" onClick={degistir} aria-label="Daralt" className="text-muted-foreground hover:text-foreground"><ChevronsRight className="size-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

function AlanIkonu({ alan }: { alan: ModelAlani }) {
  if (alan.tur === "olcu") return <Sigma className="size-3.5 shrink-0 text-emerald-500" />;
  if (ZAMAN.test(alan.id) && alan.veriTuru !== "sayi") return <CalendarDays className="size-3.5 shrink-0 text-sky-500" />;
  if (alan.veriTuru === "sayi") return <Hash className="size-3.5 shrink-0 text-sky-500" />;
  return <span className="w-3.5 shrink-0 text-[8px] font-bold leading-none text-sky-500">Abc</span>;
}

function VeriPaneli({ seciliSorgu, alanTikla }: { seciliSorgu: ModelSorgusu | null; alanTikla: (id: string) => void }) {
  const [ara, setAra] = useState("");
  const [kapali, setKapali] = useState<Set<string>>(new Set());
  const q = ara.trim().toLocaleLowerCase("tr");
  const kullanilir = useMemo(() => (seciliSorgu && !bosMu(seciliSorgu) ? new Set(kullanilabilirAlanlar(seciliSorgu.kaynak).map((a) => a.id)) : null), [seciliSorgu]);
  return (
    <div className="space-y-1 p-2">
      <div className="relative">
        <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
        <Input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Ara" className="h-7 pl-7 text-xs" />
      </div>
      {MODEL_TABLOLARI.map((t) => {
        const alanlar = t.alanlar.filter((a) => !q || `${a.ad} ${t.ad}`.toLocaleLowerCase("tr").includes(q));
        if (!alanlar.length) return null;
        const kapa = kapali.has(t.id) && !q;
        return (
          <div key={t.id}>
            <button type="button" className="flex w-full items-center gap-1 py-1 text-xs font-semibold"
              onClick={() => setKapali((k) => { const n = new Set(k); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}>
              {kapa ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              {t.ad}
              {t.olgu && <span className="ml-auto text-[9px] font-normal text-muted-foreground">kaynak</span>}
            </button>
            {!kapa && (
              <div className="space-y-0.5 pl-2">
                {alanlar.map((a) => (
                  <button key={a.id} type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/alan", a.id)}
                    onClick={() => alanTikla(a.id)} title={a.aciklama ?? `${a.ad} — seçili karta eklemek için tıklayın ya da sürükleyin`}
                    className={cn("flex w-full items-center gap-1.5 rounded-md border px-1.5 py-1 text-left text-xs hover:bg-accent",
                      kullanilir && !kullanilir.has(a.id) && "opacity-40")}>
                    <AlanIkonu alan={a} />
                    <span className="truncate">{a.ad}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BilesenPaneli({ ekle, sorgular, kayitliEkle }: { ekle: (tur: BilesenTuru) => void; sorgular: KayitliSorgu[]; kayitliEkle: (q: KayitliSorgu) => void }) {
  const [ara, setAra] = useState("");
  const [kapali, setKapali] = useState<Set<string>>(new Set());
  const q = ara.trim().toLocaleLowerCase("tr");
  return (
    <div className="space-y-1 p-2">
      <div className="relative">
        <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
        <Input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Bileşen ara" className="h-7 pl-7 text-xs" />
      </div>
      <p className="px-1 text-[10px] text-muted-foreground">Tıklayın: yeni kart. Bir kartın üstüne sürükleyin: kartın türü değişir.</p>
      {BILESEN_GRUPLARI.map((g) => {
        const liste = BILESENLER.filter((b) => b.grup === g && (!q || `${b.ad} ${b.grup}`.toLocaleLowerCase("tr").includes(q)));
        if (!liste.length) return null;
        const kapa = kapali.has(g) && !q;
        return (
          <div key={g} className="border-b pb-1 last:border-0">
            <button type="button" className="flex w-full items-center gap-1 py-1 text-xs font-semibold"
              onClick={() => setKapali((k) => { const n = new Set(k); if (n.has(g)) n.delete(g); else n.add(g); return n; })}>
              {kapa ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}{g}
            </button>
            {!kapa && (
              <div className="grid grid-cols-3 gap-1.5 pb-1">
                {liste.map((b) => (
                  <button key={b.tur} type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/bilesen", b.tur)}
                    onClick={() => ekle(b.tur)} title={b.ipucu}
                    className="flex flex-col items-center gap-0.5 rounded-md p-1 text-center text-[10px] leading-tight hover:bg-accent">
                    <span className="flex h-9 w-11 items-center justify-center rounded-md border bg-background"><BilesenIkonu tur={b.tur} className="h-7 w-9" /></span>
                    {b.ad}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {sorgular.length > 0 && (
        <div className="pt-1">
          <div className="py-1 text-xs font-semibold">Kayıtlı sorgudan</div>
          {sorgular.filter((s) => !q || s.ad.toLocaleLowerCase("tr").includes(q)).map((s) => (
            <button key={s.id} type="button" onClick={() => kayitliEkle(s)}
              className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-accent">
              <Plus className="size-3 shrink-0 text-muted-foreground" /><span className="truncate">{s.ad}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function KartPaneli({ oge, sorgu, kayitliAd, firmaId, degistir, sil, cogalt }: {
  oge: PanoOgesi | null; sorgu: ModelSorgusu | null; kayitliAd?: string; firmaId: number | null;
  degistir: (o: PanoOgesi) => void; sil: () => void; cogalt: () => void;
}) {
  const [suzgec, setSuzgec] = useState<{ i: number; f: SorguFiltresi } | null>(null);
  if (!oge) return <p className="p-4 text-center text-xs text-muted-foreground">Ayarlarını görmek için panoda bir kart seçin.</p>;
  const tur = bilesenTuru(oge.gorunum);
  const ayar = oge.ayar ?? {};
  const ayarla = (a: Partial<NonNullable<PanoOgesi["ayar"]>>) => degistir({ ...oge, ayar: { ...ayar, ...a } });
  const s = oge.sorgu ?? null;
  const sorguDegis = (y: ModelSorgusu) => degistir({ ...oge, sorgu: y, sorguId: undefined });
  const ekle = (id: string, hedef: "boyutlar" | "sutunlar" | "olculer") => {
    const r = alanEkle(s ?? bosSorgu(), id, hedef);
    if ("hata" in r) toast.error(r.hata); else sorguDegis(r.sorgu);
  };
  const siralar = s ? [
    ...s.boyutlar.map((b, i) => ({ k: `b${i}`, ad: modelAlani(b)?.ad ?? b })),
    ...s.olculer.map((o, i) => ({ k: `o${i}`, ad: modelAlani(o.alan)?.ad ?? o.alan })),
    ...(s.hesaplananlar ?? []).map((h, i) => ({ k: `h${i}`, ad: h.ad })),
  ] : [];
  return (
    <div className="space-y-3 p-3 text-xs">
      <div className="space-y-1"><Label className="text-xs">Başlık</Label>
        <Input value={oge.baslik ?? ""} onChange={(e) => degistir({ ...oge, baslik: e.target.value })} placeholder={otomatikBaslik(sorgu, tur)} className="h-7 text-xs" /></div>
      <div className="space-y-1"><Label className="text-xs">Alt başlık</Label>
        <Input value={oge.altBaslik ?? ""} onChange={(e) => degistir({ ...oge, altBaslik: e.target.value })} placeholder="ör. Aylık, kesintiler sonrası" className="h-7 text-xs" /></div>
      <div className="space-y-1"><Label className="text-xs">Bileşen</Label>
        <Secim deger={tur} degisti={(v) => { const b = v && bilesenBul(v); if (b) degistir({ ...oge, gorunum: b.tur, ayar: { ...b.ayar, ...ayar } }); }}
          secenekler={BILESENLER.map((b) => ({ deger: b.tur, etiket: `${b.grup} · ${b.ad}` }))} /></div>
      {tur !== "metin" && (
        !s && oge.sorguId !== undefined ? (
          <div className="space-y-2 rounded-md border border-dashed p-2">
            <p>Bu kart kayıtlı sorguya bağlı: <b>{kayitliAd ?? "silinmiş sorgu"}</b>. Sorgu değişince kart da değişir.</p>
            {sorgu && <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={() => sorguDegis(structuredClone(sorgu))}>Karta kopyala ve düzenle</Button>}
          </div>
        ) : (
          <>
            <div className="space-y-1"><Label className="text-xs">Kaynak</Label>
              <Secim deger={s?.kaynak ?? "bordro"} degisti={(v) => {
                if (!v) return;
                const k = new Set(kullanilabilirAlanlar(v).map((a) => a.id));
                const e = s ?? bosSorgu();
                sorguDegis({ ...e, kaynak: v, boyutlar: e.boyutlar.filter((b) => k.has(b)), sutunlar: (e.sutunlar ?? []).filter((b) => k.has(b)),
                  olculer: e.olculer.filter((o) => k.has(o.alan)), filtreler: (e.filtreler ?? []).filter((f) => k.has(f.alan)), hesaplananlar: [], sirala: undefined });
              }} secenekler={MODEL_TABLOLARI.filter((t) => t.olgu).map((t) => ({ deger: t.id, etiket: t.ad }))} /></div>
            <Birakma baslik="Satırlar" ikon={Rows3} ipucu="boyut" bos={!s?.boyutlar.length} kabul={(a) => a.tur === "boyut"} birak={(id) => ekle(id, "boyutlar")}>
              {s?.boyutlar.map((id) => <Cip key={id} renk="border-sky-300/60 bg-sky-500/10" sil={() => sorguDegis({ ...s, boyutlar: s.boyutlar.filter((x) => x !== id), sirala: undefined })}>{modelAlani(id)?.ad ?? id}</Cip>)}
            </Birakma>
            <Birakma baslik="Sütunlar" ikon={Columns3} ipucu="pivot" bos={!s?.sutunlar?.length} kabul={(a) => a.tur === "boyut"} birak={(id) => ekle(id, "sutunlar")}>
              {s?.sutunlar?.map((id) => <Cip key={id} renk="border-cyan-300/60 bg-cyan-500/10" sil={() => sorguDegis({ ...s, sutunlar: (s.sutunlar ?? []).filter((x) => x !== id) })}>{modelAlani(id)?.ad ?? id}</Cip>)}
            </Birakma>
            <Birakma baslik="Değerler" ikon={Sigma} ipucu="ölçü" bos={!s?.olculer.length && !s?.hesaplananlar?.length} kabul={(a) => a.tur === "olcu"} birak={(id) => ekle(id, "olculer")}>
              {s?.olculer.map((o, i) => (
                <span key={`${o.alan}-${i}`} className="inline-flex items-center gap-1 rounded-md border border-emerald-300/60 bg-emerald-500/10 px-1.5 py-0.5">
                  <span className="max-w-24 truncate">{modelAlani(o.alan)?.ad ?? o.alan}</span>
                  <select aria-label="Toplama" value={o.toplama} className="rounded bg-transparent text-[10px] text-muted-foreground"
                    onChange={(e) => sorguDegis({ ...s, olculer: s.olculer.map((x, j) => (j === i ? { ...x, toplama: e.target.value as Toplama } : x)) })}>
                    {(Object.keys(TOPLAMA_ADLARI) as Toplama[]).map((t) => <option key={t} value={t}>{TOPLAMA_ADLARI[t]}</option>)}
                  </select>
                  <button type="button" aria-label="Kaldır" className="opacity-60 hover:opacity-100" onClick={() => sorguDegis({ ...s, olculer: s.olculer.filter((_, j) => j !== i), sirala: undefined })}><X className="size-3" /></button>
                </span>
              ))}
              {s?.hesaplananlar?.map((h, i) => <Cip key={`h${i}`} renk="border-violet-300/60 bg-violet-500/10" sil={() => sorguDegis({ ...s, hesaplananlar: s.hesaplananlar!.filter((_, j) => j !== i), sirala: undefined })}>{h.ad}</Cip>)}
            </Birakma>
            <Birakma baslik="Süzgeç" ikon={Filter} ipucu="kart süzgeci" bos={!s?.filtreler?.length} kabul={() => true}
              birak={(id) => {
                const e = s ?? bosSorgu();
                if (!kullanilabilirAlanlar(e.kaynak).some((a) => a.id === id)) { toast.error("Bu alan kartın kaynağından kullanılamaz."); return; }
                setSuzgec({ i: -1, f: { alan: id, op: "esit", deger: "" } });
              }}>
              {s?.filtreler?.map((f, i) => <Cip key={i} renk="border-amber-300/60 bg-amber-500/10" tikla={() => setSuzgec({ i, f })}
                sil={() => sorguDegis({ ...s, filtreler: s.filtreler!.filter((_, j) => j !== i) })}>{filtreMetni(f)}</Cip>)}
            </Birakma>
            {siralar.length > 0 && (
              <div className="grid grid-cols-[1fr_70px] gap-2">
                <div className="space-y-1"><Label className="text-xs">Sırala</Label>
                  <Secim deger={s?.sirala ? `${s.sirala.kolon}:${s.sirala.azalan ? "d" : "a"}` : null} bos="Varsayılan"
                    degisti={(v) => s && sorguDegis({ ...s, sirala: v ? { kolon: v.split(":")[0]!, azalan: v.endsWith(":d") } : undefined })}
                    secenekler={siralar.flatMap((x) => [{ deger: `${x.k}:d`, etiket: `${x.ad} ↓` }, { deger: `${x.k}:a`, etiket: `${x.ad} ↑` }])} /></div>
                <div className="space-y-1"><Label className="text-xs">İlk N</Label>
                  <Input type="number" min={1} max={1000} value={s?.limit ?? ""} className="h-8 text-xs" placeholder="tümü"
                    onChange={(e) => s && sorguDegis({ ...s, limit: e.target.value ? Math.max(1, Math.min(1000, Number(e.target.value))) : undefined })} /></div>
              </div>
            )}
          </>
        )
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1"><Label className="text-xs">Genişlik</Label>
          <Secim deger={String(oge.genislik)} degisti={(v) => v && degistir({ ...oge, genislik: Number(v) as PanoOgesi["genislik"] })}
            secenekler={[1, 2, 3, 4].map((g) => ({ deger: String(g), etiket: `${g}/4` }))} /></div>
        <div className="space-y-1"><Label className="text-xs">Yükseklik</Label>
          <Secim deger={String(oge.yukseklik)} degisti={(v) => v && degistir({ ...oge, yukseklik: Number(v) as PanoOgesi["yukseklik"] })}
            secenekler={[{ deger: "1", etiket: "Kısa" }, { deger: "2", etiket: "Orta" }, { deger: "3", etiket: "Uzun" }, { deger: "4", etiket: "Çok uzun" }]} /></div>
      </div>
      {tur === "metin" ? (
        <div className="space-y-1"><Label className="text-xs">Metin</Label>
          <textarea value={ayar.metin ?? ""} onChange={(e) => ayarla({ metin: e.target.value })} rows={7}
            placeholder={"# Başlık\n- madde\n**kalın** yazı"} className="w-full rounded-md border bg-background p-2 text-xs" /></div>
      ) : (
        <div className="space-y-1.5">
          <label className="flex items-center gap-2"><Checkbox checked={kisaMi(tur, ayar)} onCheckedChange={(v) => ayarla({ kisa: v === true })} /> Kısa sayı (31,0 Mn)</label>
          <label className="flex items-center gap-2"><Checkbox checked={!!ayar.etiket} onCheckedChange={(v) => ayarla({ etiket: v === true })} /> Değer etiketleri</label>
          <label className="flex items-center gap-2"><Checkbox checked={!!ayar.lejantYok} onCheckedChange={(v) => ayarla({ lejantYok: v === true })} /> Lejantı gizle</label>
          {(tur === "gosterge" || tur === "cizgiselGosterge") && (
            <div className="space-y-1 pt-1"><Label className="text-xs">Hedef (boşsa otomatik)</Label>
              <Input type="number" value={ayar.hedef ?? ""} className="h-7 text-xs"
                onChange={(e) => ayarla({ hedef: e.target.value ? Number(e.target.value) : undefined })} /></div>
          )}
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <Button size="sm" variant="outline" className="h-7 flex-1 text-xs" onClick={cogalt}><Copy /> Çoğalt</Button>
        <Button size="sm" variant="outline" className="h-7 flex-1 text-xs text-destructive" onClick={sil}><Trash2 /> Kaldır</Button>
      </div>
      {suzgec && s && (
        <SuzgecDialog kaynak={s.kaynak} firmaId={firmaId} baslangic={suzgec.f} kapat={() => setSuzgec(null)}
          kaydet={(f) => {
            const l = [...(s.filtreler ?? [])];
            if (suzgec.i < 0) l.push(f); else l[suzgec.i] = f;
            sorguDegis({ ...s, filtreler: l });
            setSuzgec(null);
          }} />
      )}
    </div>
  );
}

function SayfaPaneli({ pano, degistir }: { pano: Pano; degistir: (p: Pano) => void }) {
  const ayar = pano.ayar ?? {};
  return (
    <div className="space-y-3 p-3 text-xs">
      <div className="space-y-1"><Label className="text-xs">Pano adı</Label>
        <Input value={pano.ad} onChange={(e) => degistir({ ...pano, ad: e.target.value })} className="h-7 text-xs" /></div>
      <div className="space-y-1"><Label className="text-xs">Açıklama</Label>
        <Input value={pano.aciklama ?? ""} onChange={(e) => degistir({ ...pano, aciklama: e.target.value })} className="h-7 text-xs" /></div>
      <div className="space-y-1.5"><Label className="text-xs">Renk paleti</Label>
        {Object.entries(PALETLER).map(([k, p]) => (
          <button key={k} type="button" onClick={() => degistir({ ...pano, ayar: { ...ayar, palet: k } })}
            className={cn("flex w-full items-center gap-2 rounded-md border px-2 py-1.5 hover:bg-accent", (ayar.palet ?? "varsayilan") === k && "border-primary ring-1 ring-primary")}>
            <span className="flex">{p.renkler.slice(0, 6).map((r) => <span key={r} className="size-3.5 first:rounded-l last:rounded-r" style={{ background: r }} />)}</span>
            <span>{p.ad}</span>
          </button>
        ))}
      </div>
      <div className="space-y-1.5"><Label className="text-xs">Zemin</Label>
        <div className="grid grid-cols-2 gap-2">
          {([["tema", "Uygulama teması"], ["lacivert", "Lacivert (yönetici)"]] as const).map(([k, ad]) => (
            <button key={k} type="button" onClick={() => degistir({ ...pano, ayar: { ...ayar, zemin: k === "tema" ? undefined : k } })}
              className={cn("rounded-md border p-2 text-left hover:bg-accent", (ayar.zemin ?? "tema") === k && "border-primary ring-1 ring-primary")}>
              <span className="mb-1 block h-6 rounded" style={{ background: k === "lacivert" ? "linear-gradient(135deg,#0b1a36,#16306a)" : "var(--background)", border: "1px solid var(--border)" }} />
              {ad}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function AlanSecici({ kapat, sec }: { kapat: () => void; sec: (id: string) => void }) {
  const [ara, setAra] = useState("");
  const q = ara.trim().toLocaleLowerCase("tr");
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader><DialogTitle>Süzgeç alanı</DialogTitle></DialogHeader>
        <Input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Alan ara (ör. departman, dönem)" autoFocus />
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {MODEL_TABLOLARI.map((t) => {
            const l = t.alanlar.filter((a) => a.tur === "boyut" && (!q || `${a.ad} ${t.ad}`.toLocaleLowerCase("tr").includes(q)));
            if (!l.length) return null;
            return (
              <div key={t.id}>
                <div className="px-1 text-[11px] font-semibold text-muted-foreground">{t.ad}</div>
                {l.map((a) => (
                  <button key={a.id} type="button" onClick={() => sec(a.id)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent">
                    <AlanIkonu alan={a} />{a.ad}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SuzgecPaneli({ suzgecler, degistir, firmaId }: { suzgecler: SorguFiltresi[]; degistir: (l: SorguFiltresi[]) => void; firmaId: number | null }) {
  const [secici, setSecici] = useState(false);
  const [duz, setDuz] = useState<{ i: number; f: SorguFiltresi } | null>(null);
  const [ustunde, setUstunde] = useState(false);
  return (
    <div className={cn("space-y-2 p-2 text-xs", ustunde && "bg-primary/5")}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/alan")) { e.preventDefault(); setUstunde(true); } }}
      onDragLeave={() => setUstunde(false)}
      onDrop={(e) => { e.preventDefault(); setUstunde(false); const id = e.dataTransfer.getData("text/alan"); if (id && modelAlani(id)) setDuz({ i: -1, f: { alan: id, op: "esit", deger: "" } }); }}>
      <div className="px-1 font-semibold">Sayfa süzgeçleri</div>
      <p className="px-1 text-[10px] text-muted-foreground">Alanı kullanabilen her karta uygulanır. Veri panelinden buraya sürükleyebilirsiniz.</p>
      {suzgecler.map((f, i) => (
        <div key={i} className="group flex items-start gap-1 rounded-md border bg-background px-2 py-1.5">
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setDuz({ i, f })}>
            <div className="truncate font-medium">{modelAlani(f.alan)?.ad ?? f.alan}</div>
            <div className="truncate text-muted-foreground">{filtreMetni(f).replace(`${modelAlani(f.alan)?.ad ?? f.alan} `, "")}</div>
          </button>
          <button type="button" aria-label="Kaldır" className="opacity-60 hover:opacity-100" onClick={() => degistir(suzgecler.filter((_, j) => j !== i))}><X className="size-3.5" /></button>
        </div>
      ))}
      <Button size="sm" variant="outline" className="h-7 w-full rounded-full text-xs" onClick={() => setSecici(true)}><Plus /> Süzgeç ekle</Button>
      {secici && <AlanSecici kapat={() => setSecici(false)} sec={(id) => { setSecici(false); setDuz({ i: -1, f: { alan: id, op: "esit", deger: "" } }); }} />}
      {duz && (
        <SuzgecDialog kaynak={alanKaynagi(duz.f.alan) ?? "bordro"} firmaId={firmaId} baslangic={duz.f} kapat={() => setDuz(null)}
          kaydet={(f) => { const l = [...suzgecler]; if (duz.i < 0) l.push(f); else l[duz.i] = f; degistir(l); setDuz(null); }} />
      )}
    </div>
  );
}

// ---------- Örnek pano ----------
function ornekPano(firmaId: number | null): Pano {
  const k = (gorunum: BilesenTuru, baslik: string, altBaslik: string, sorgu: ModelSorgusu, genislik: PanoOgesi["genislik"], yukseklik: PanoOgesi["yukseklik"], ayar?: PanoOgesi["ayar"]): PanoOgesi =>
    ({ id: yeniId(), gorunum, baslik, altBaslik, sorgu, genislik, yukseklik, ayar: { ...bilesenBul(gorunum)?.ayar, ...ayar } });
  const donem = ["bordro.donem"];
  return {
    id: 0, firmaId, ad: "Yönetici özeti", aciklama: "Örnek pano: trendli KPI'lar, maliyet ve personel, departman ve şube kırılımları.",
    yil: new Date().getFullYear(), guncelleme: "", ayar: { palet: "okyanus", zemin: "lacivert" },
    ogeler: [
      k("kpiTrend", "", "", { kaynak: "bordro", boyutlar: donem, olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }] }, 1, 1),
      k("kpiTrend", "", "", { kaynak: "bordro", boyutlar: donem, olculer: [{ alan: "bordro.net", toplama: "toplam" }] }, 1, 1),
      k("kpiTrend", "", "", { kaynak: "bordro", boyutlar: donem, olculer: [{ alan: "bordro.kisi", toplama: "tekil" }] }, 1, 1),
      k("kpiTrend", "", "", { kaynak: "izin", boyutlar: ["izin.donem"], olculer: [{ alan: "izin.gun", toplama: "toplam" }] }, 1, 1),
      k("birlesik", "Maliyet ve personel", "Aylık toplam maliyet (sütun) ve bordrolu kişi (çizgi)",
        { kaynak: "bordro", boyutlar: donem, olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }, { alan: "bordro.kisi", toplama: "tekil" }] }, 2, 2),
      k("halka", "Personel grubuna göre maliyet", "Toplam maliyetin payı",
        { kaynak: "bordro", boyutlar: ["personel.grup"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }] }, 1, 2),
      k("gosterge", "Teşvik / işveren SGK", "Yararlanılan teşvik tutarı",
        { kaynak: "bordro", boyutlar: [], olculer: [{ alan: "bordro.tesvik", toplama: "toplam" }] }, 1, 2),
      k("cubukYigin", "Departmana göre ücret bileşenleri", "İlk 8 departman: net, SGK, GV, damga",
        { kaynak: "bordro", boyutlar: ["personel.departman"], olculer: [
          { alan: "bordro.net", toplama: "toplam" }, { alan: "bordro.isciSgk", toplama: "toplam" },
          { alan: "bordro.gv", toplama: "toplam" }, { alan: "bordro.damga", toplama: "toplam" }], sirala: { kolon: "o0", azalan: true }, limit: 8 }, 2, 2),
      k("tablo", "Departman performansı", "Maliyet, kişi ve net",
        { kaynak: "bordro", boyutlar: ["personel.departman"], olculer: [
          { alan: "bordro.maliyet", toplama: "toplam" }, { alan: "bordro.kisi", toplama: "tekil" }, { alan: "bordro.net", toplama: "toplam" }],
          sirala: { kolon: "o0", azalan: true } }, 2, 2, { kisa: true }),
      k("siralama", "En yüksek maliyetli şubeler", "İlk 10",
        { kaynak: "bordro", boyutlar: ["sube.ad"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }], sirala: { kolon: "o0", azalan: true }, limit: 10 }, 1, 2),
      k("isi", "Departman × ay maliyet", "Koyu hücre = yüksek maliyet",
        { kaynak: "bordro", boyutlar: ["personel.departman"], sutunlar: ["bordro.ay"], olculer: [{ alan: "bordro.maliyet", toplama: "toplam" }] }, 3, 2, { kisa: true }),
    ],
  };
}

// ---------- Ana bileşen ----------
type Capraz = { kart: string; filtreler: SorguFiltresi[] };

export function Panolar({ firmaId, koyu, sorguAc, alanId = null, saltOkunur }: {
  firmaId: number | null; koyu: boolean; sorguAc: (sorgu: ModelSorgusu, gorunum: SorguGorunumu, kayitli?: KayitliSorgu) => void;
  /** Verilirse yalnız bu çalışma alanının panoları listelenir ve yeni panolar oraya kaydedilir. */
  alanId?: number | null;
  /** Alanda yalnız görüntüleme yetkisi varsa true. */
  saltOkunur?: boolean;
}) {
  const modulSalt = useSaltOkunur();
  const salt = modulSalt || !!saltOkunur;
  const [panolar, setPanolar] = useState<Pano[]>([]);
  const [sorgular, setSorgular] = useState<KayitliSorgu[]>([]);
  const [seciliId, setSeciliId] = useState<number | null>(null);
  const [taslak, setTaslak] = useState<Pano | null>(null);
  const [seciliKart, setSeciliKart] = useState<string | null>(null);
  const [sekme, setSekme] = useState<"bilesen" | "kart" | "sayfa">("bilesen");
  const [paneller, setPaneller] = useState({ suzgec: true, olustur: true, veri: true });
  const [yeniAcik, setYeniAcik] = useState(false);
  const [silAcik, setSilAcik] = useState(false);
  const [suzgecSecici, setSuzgecSecici] = useState(false);
  const [suzgecDuz, setSuzgecDuz] = useState<{ i: number; f: SorguFiltresi } | null>(null);
  const [suruklenen, setSuruklenen] = useState<string | null>(null);
  const [capraz, setCapraz] = useState<Capraz[]>([]);
  const [tuvalUstunde, setTuvalUstunde] = useState(false);

  const yukle = useCallback(async () => {
    const [p, q] = await Promise.all([window.api["model:panolar"](firmaId, alanId), window.api["model:sorgular"](firmaId, alanId)]);
    setPanolar(p); setSorgular(q);
    setSeciliId((s) => (s !== null && p.some((x) => x.id === s) ? s : p[0]?.id ?? null));
    return p;
  }, [firmaId, alanId]);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useEffect(() => setCapraz([]), [seciliId]);

  const secili = panolar.find((p) => p.id === seciliId) ?? null;
  const gosterilen = taslak ?? secili;
  const duzenle = taslak !== null;
  const ayar: PanoAyari = gosterilen?.ayar ?? {};
  const renkler = useMemo(() => paletRenkleri(ayar.palet), [ayar.palet]);
  const sayfaSuzgec = useMemo(() => ayar.suzgecler ?? [], [ayar.suzgecler]);
  const kayitli = (id?: number) => (id === undefined ? undefined : sorgular.find((q) => q.id === id));
  const kartSorgusu = (o: PanoOgesi) => o.sorgu ?? kayitli(o.sorguId)?.sorgu ?? null;
  const seciliOge = taslak?.ogeler.find((o) => o.id === seciliKart) ?? null;

  const kaydet = async (p: Pano) => {
    try {
      const id = await window.api["model:panoKaydet"]({ id: p.id || undefined, firmaId: p.firmaId, ad: p.ad, aciklama: p.aciklama, ogeler: p.ogeler, yil: p.yil, ayar: p.ayar, alanId: p.alanId ?? alanId });
      await yukle();
      setSeciliId(id);
      setTaslak(null);
      setSeciliKart(null);
      toast.success("Pano kaydedildi.");
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  /** Görüntülemede yıl/süzgeç değişikliği hemen kaydedilir; düzenlemede taslağa yazılır. */
  const panoDegis = (p: Pano) => {
    if (duzenle) setTaslak(p);
    else if (!salt) void kaydet(p);
  };
  const ogeDegis = (o: PanoOgesi) => setTaslak((t) => t && { ...t, ogeler: t.ogeler.map((x) => (x.id === o.id ? o : x)) });
  const ogeSil = (id: string) => { setTaslak((t) => t && { ...t, ogeler: t.ogeler.filter((x) => x.id !== id) }); if (seciliKart === id) setSeciliKart(null); };
  const ogeCogalt = (o: PanoOgesi) => {
    const yeni = { ...structuredClone(o), id: yeniId() };
    setTaslak((t) => { if (!t) return t; const i = t.ogeler.findIndex((x) => x.id === o.id); const l = [...t.ogeler]; l.splice(i + 1, 0, yeni); return { ...t, ogeler: l }; });
    setSeciliKart(yeni.id);
  };
  const kartEkle = (tur: BilesenTuru) => {
    const b = bilesenBul(tur)!;
    const o: PanoOgesi = { id: yeniId(), gorunum: tur, genislik: b.genislik, yukseklik: b.yukseklik, ayar: b.ayar ? { ...b.ayar } : undefined,
      sorgu: tur === "metin" ? undefined : bosSorgu() };
    setTaslak((t) => t && { ...t, ogeler: [...t.ogeler, o] });
    setSeciliKart(o.id);
    setSekme("kart");
  };
  const alanTikla = (id: string) => {
    if (!seciliOge) { toast.info("Önce panoda bir kart seçin ya da Bileşenler'den kart ekleyin."); return; }
    if (bilesenTuru(seciliOge.gorunum) === "metin") { toast.info("Metin kartına alan eklenmez."); return; }
    const r = alanEkle(kartSorgusu(seciliOge) ?? bosSorgu(), id);
    if ("hata" in r) toast.error(r.hata); else ogeDegis({ ...seciliOge, sorgu: r.sorgu, sorguId: undefined });
  };
  const tasi = (hedef: string) => {
    if (!taslak || !suruklenen || suruklenen === hedef) return;
    const l = [...taslak.ogeler];
    const a = l.findIndex((o) => o.id === suruklenen);
    const b = l.findIndex((o) => o.id === hedef);
    if (a < 0 || b < 0) return;
    const [x] = l.splice(a, 1);
    l.splice(b, 0, x!);
    setTaslak({ ...taslak, ogeler: l });
  };
  const detay = (kart: string) => (degerler: Array<{ alan: string; deger: string | number | null }>) => {
    if (!degerler.length) return;
    const filtreler: SorguFiltresi[] = degerler.map((d) => (d.deger === null || d.deger === "—" ? { alan: d.alan, op: "bos" } : { alan: d.alan, op: "esit", deger: d.deger }));
    setCapraz((c) => {
      const onceki = c.find((x) => x.kart === kart);
      const ayni = onceki && JSON.stringify(onceki.filtreler) === JSON.stringify(filtreler);
      const diger = c.filter((x) => x.kart !== kart);
      return ayni ? diger : [...diger, { kart, filtreler }];
    });
  };
  const yillar = useMemo(() => { const y = new Date().getFullYear(); return [y + 1, y, y - 1, y - 2, y - 3]; }, []);

  const tuval = gosterilen && (
    <div className={cn("min-h-0 flex-1 overflow-y-auto rounded-xl", ayar.zemin === "lacivert" && "dark bg-[var(--background)] p-4 text-foreground")}
      style={ayar.zemin === "lacivert" ? (LACIVERT_ZEMIN as React.CSSProperties) : undefined}
      onDragOver={(e) => { if (duzenle && e.dataTransfer.types.includes("text/bilesen")) { e.preventDefault(); setTuvalUstunde(true); } }}
      onDragLeave={() => setTuvalUstunde(false)}
      onDrop={(e) => { setTuvalUstunde(false); const b = e.dataTransfer.getData("text/bilesen"); if (duzenle && b && !e.defaultPrevented) { e.preventDefault(); kartEkle(b as BilesenTuru); } }}
      onClick={(e) => { if (duzenle && e.target === e.currentTarget) setSeciliKart(null); }}>
      <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">{gosterilen.ad}</h2>
          {gosterilen.aciklama && <p className="text-xs text-muted-foreground">{gosterilen.aciklama}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {sayfaSuzgec.map((f, i) => (
            <span key={`s${i}`} className="inline-flex items-center gap-1 rounded-full border bg-card px-2 py-0.5">
              <Filter className="size-3 text-muted-foreground" />
              <button type="button" disabled={salt && !duzenle} onClick={() => setSuzgecDuz({ i, f })}>{filtreMetni(f)}</button>
              {(!salt || duzenle) && <button type="button" aria-label="Kaldır" className="opacity-60 hover:opacity-100"
                onClick={() => panoDegis({ ...gosterilen, ayar: { ...ayar, suzgecler: sayfaSuzgec.filter((_, j) => j !== i) } })}><X className="size-3" /></button>}
            </span>
          ))}
          {capraz.flatMap((c) => c.filtreler.map((f, i) => (
            <span key={`${c.kart}${i}`} className="inline-flex items-center gap-1 rounded-full border border-primary/50 bg-primary/10 px-2 py-0.5">
              <span title="Kartlar arası süzme (geçici)">↳ {filtreMetni(f)}</span>
              <button type="button" aria-label="Kaldır" className="opacity-60 hover:opacity-100" onClick={() => setCapraz((x) => x.filter((y) => y.kart !== c.kart))}><X className="size-3" /></button>
            </span>
          )))}
          {capraz.length > 0 && <button type="button" className="text-muted-foreground underline" onClick={() => setCapraz([])}>Etkileşimi temizle</button>}
          {!duzenle && !salt && <button type="button" className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-muted-foreground hover:text-foreground"
            onClick={() => setSuzgecSecici(true)}><Plus className="size-3" /> Süzgeç</button>}
        </div>
      </div>
      {!gosterilen.ogeler.length && (
        <div className={cn("rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground", tuvalUstunde && "border-primary bg-primary/5")}>
          {duzenle ? "Bileşenler panelinden bir bileşene tıklayın ya da buraya sürükleyin." : "Pano boş. Düzenle'ye basıp kart ekleyin."}
        </div>
      )}
      <div className="grid grid-cols-4 gap-3" onClick={(e) => { if (duzenle && e.target === e.currentTarget) setSeciliKart(null); }}>
        {gosterilen.ogeler.map((o) => {
          const kendi = capraz.filter((c) => c.kart !== o.id).flatMap((c) => c.filtreler);
          return (
            <PanoKarti key={o.id} oge={o} sorgu={kartSorgusu(o)} kayitliAd={kayitli(o.sorguId)?.ad} firmaId={firmaId} yil={gosterilen.yil}
              suzgecler={kendi.length ? [...sayfaSuzgec, ...kendi] : sayfaSuzgec} koyu={koyu} renkler={renkler} zemin={ayar.zemin}
              duzenle={duzenle} secili={seciliKart === o.id}
              sec={() => { setSeciliKart(o.id); setSekme("kart"); }}
              degistir={ogeDegis} sil={() => ogeSil(o.id)} cogalt={() => ogeCogalt(o)}
              ac={() => { const s = kartSorgusu(o); if (s) sorguAc(s, sorguGorunumu(bilesenTuru(o.gorunum)), o.sorgu ? undefined : kayitli(o.sorguId)); }}
              detay={detay(o.id)}
              surukle={{ bas: () => setSuruklenen(o.id), uzerinde: () => tasi(o.id), birak: () => setSuruklenen(null) }} />
          );
        })}
      </div>
      {duzenle && gosterilen.ogeler.length > 0 && (
        <div className={cn("mt-3 rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground", tuvalUstunde && "border-primary bg-primary/5")}>
          Yeni kart için bileşeni buraya sürükleyin.
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!duzenle ? (
          <>
            <Secim deger={seciliId === null ? null : String(seciliId)} yerTutucu="Pano seçin" className="w-64" devreDisi={!panolar.length}
              degisti={(v) => setSeciliId(v ? Number(v) : null)} secenekler={panolar.map((p) => ({ deger: String(p.id), etiket: p.ad }))} />
            <Secim deger={gosterilen?.yil == null ? null : String(gosterilen.yil)} bos="Tüm yıllar" className="w-32" devreDisi={!gosterilen || salt}
              degisti={(v) => gosterilen && panoDegis({ ...gosterilen, yil: v ? Number(v) : null })} secenekler={yillar.map(String)} />
            <Button size="sm" variant="outline" disabled={salt} onClick={() => setYeniAcik(true)}><Plus /> Yeni pano</Button>
            <Button size="sm" variant="outline" disabled={salt || !secili} onClick={() => { if (secili) { setTaslak(structuredClone(secili)); setSekme("bilesen"); } }}><Pencil /> Düzenle</Button>
            <Button size="sm" variant="ghost" disabled={salt} onClick={() => {
              const p = ornekPano(firmaId);
              if (panolar.some((x) => x.ad === p.ad)) p.ad = `${p.ad} ${panolar.length + 1}`;
              void kaydet(p);
            }}><Sparkles /> Örnek pano kur</Button>
            {secili && <Button size="sm" variant="ghost" disabled={salt} onClick={() => setSilAcik(true)}><Trash2 /> Sil</Button>}
          </>
        ) : (
          <>
            <span className="text-sm font-medium">Düzenleniyor: {taslak!.ad}</span>
            <Secim deger={taslak!.yil == null ? null : String(taslak!.yil)} bos="Tüm yıllar" className="w-32"
              degisti={(v) => setTaslak({ ...taslak!, yil: v ? Number(v) : null })} secenekler={yillar.map(String)} />
            <Button size="sm" onClick={() => void kaydet(taslak!)}><Check /> Kaydet</Button>
            <Button size="sm" variant="ghost" onClick={() => { setTaslak(null); setSeciliKart(null); }}>Vazgeç</Button>
            <span className="text-xs text-muted-foreground">Kartı seçin, alanları sürükleyin; köşesinden boyutlandırın, başlığından sıralayın.</span>
          </>
        )}
      </div>

      {!gosterilen ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          <LayoutDashboard className="size-10 opacity-40" />
          Henüz pano yok. Yeni pano açıp bileşenleri sürükleyin ya da örnek panoyu kurun.
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={salt} onClick={() => setYeniAcik(true)}><Plus /> Yeni pano</Button>
            <Button size="sm" disabled={salt} onClick={() => void kaydet(ornekPano(firmaId))}><Sparkles /> Örnek pano kur</Button>
          </div>
        </div>
      ) : duzenle ? (
        <div className="flex min-h-0 flex-1 gap-2">
          {tuval}
          <KatlanirPanel baslik="Süzgeçler" acik={paneller.suzgec} degistir={() => setPaneller((p) => ({ ...p, suzgec: !p.suzgec }))}>
            <SuzgecPaneli suzgecler={sayfaSuzgec} firmaId={firmaId} degistir={(l) => setTaslak({ ...taslak!, ayar: { ...ayar, suzgecler: l } })} />
          </KatlanirPanel>
          <KatlanirPanel baslik="Oluştur" acik={paneller.olustur} degistir={() => setPaneller((p) => ({ ...p, olustur: !p.olustur }))}>
            <div className="sticky top-0 z-10 grid grid-cols-3 gap-1 border-b bg-card p-1.5">
              {([["bilesen", "Bileşenler"], ["kart", "Kart"], ["sayfa", "Sayfa"]] as const).map(([k, ad]) => (
                <button key={k} type="button" onClick={() => setSekme(k)}
                  className={cn("rounded-md py-1 text-xs", sekme === k ? "bg-accent font-semibold" : "text-muted-foreground hover:text-foreground")}>{ad}</button>
              ))}
            </div>
            {sekme === "bilesen" && (
              <BilesenPaneli ekle={kartEkle} sorgular={sorgular}
                kayitliEkle={(q) => {
                  const b = bilesenBul(bilesenTuru(q.gorunum))!;
                  const o: PanoOgesi = { id: yeniId(), sorguId: q.id, gorunum: b.tur, genislik: b.genislik, yukseklik: b.yukseklik, ayar: b.ayar };
                  setTaslak((t) => t && { ...t, ogeler: [...t.ogeler, o] });
                  setSeciliKart(o.id);
                  toast.success(`"${q.ad}" eklendi.`);
                }} />
            )}
            {sekme === "kart" && (
              <KartPaneli oge={seciliOge} sorgu={seciliOge ? kartSorgusu(seciliOge) : null} kayitliAd={kayitli(seciliOge?.sorguId)?.ad} firmaId={firmaId}
                degistir={ogeDegis} sil={() => seciliOge && ogeSil(seciliOge.id)} cogalt={() => seciliOge && ogeCogalt(seciliOge)} />
            )}
            {sekme === "sayfa" && <SayfaPaneli pano={taslak!} degistir={setTaslak} />}
          </KatlanirPanel>
          <KatlanirPanel baslik="Veri" acik={paneller.veri} degistir={() => setPaneller((p) => ({ ...p, veri: !p.veri }))}>
            <VeriPaneli seciliSorgu={seciliOge ? kartSorgusu(seciliOge) : null} alanTikla={alanTikla} />
          </KatlanirPanel>
        </div>
      ) : tuval}

      {yeniAcik && <YeniPano firmaId={firmaId} alanKilitli={alanId !== null} baslangicAlan={alanId} kapat={() => setYeniAcik(false)} olustur={(ad, genel, konum) => {
        setYeniAcik(false);
        setTaslak({ id: 0, firmaId: genel ? null : firmaId, alanId: konum, ad, aciklama: null, ogeler: [], yil: new Date().getFullYear(), ayar: {}, guncelleme: "" });
        setSekme("bilesen");
      }} />}
      {suzgecSecici && <AlanSecici kapat={() => setSuzgecSecici(false)} sec={(id) => { setSuzgecSecici(false); setSuzgecDuz({ i: -1, f: { alan: id, op: "esit", deger: "" } }); }} />}
      {suzgecDuz && gosterilen && (
        <SuzgecDialog kaynak={alanKaynagi(suzgecDuz.f.alan) ?? "bordro"} firmaId={firmaId} baslangic={suzgecDuz.f} kapat={() => setSuzgecDuz(null)}
          kaydet={(f) => {
            const l = [...sayfaSuzgec];
            if (suzgecDuz.i < 0) l.push(f); else l[suzgecDuz.i] = f;
            panoDegis({ ...gosterilen, ayar: { ...ayar, suzgecler: l } });
            setSuzgecDuz(null);
          }} />
      )}
      <Onay acik={silAcik} kapat={() => setSilAcik(false)} baslik={`"${secili?.ad}" panosu silinsin mi?`}
        aciklama="Panodaki kayıtlı sorgular silinmez, yalnız pano kaldırılır. Silme denetim izine yazılır."
        onayla={async () => { try { await window.api["model:panoSil"](secili!.id); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } }} />
    </div>
  );
}

function YeniPano({ kapat, olustur, firmaId, alanKilitli, baslangicAlan }: {
  kapat: () => void; olustur: (ad: string, genel: boolean, alanId: number | null) => void; firmaId: number | null; alanKilitli: boolean; baslangicAlan: number | null;
}) {
  const [ad, setAd] = useState("");
  const [konum, setKonum] = useState<number | null>(baslangicAlan);
  const [genel, setGenel] = useState(firmaId === null);
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Yeni pano</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="space-y-1"><Label>Ad</Label><Input value={ad} onChange={(e) => setAd(e.target.value)} placeholder="ör. Aylık yönetim panosu" autoFocus /></div>
          <label className="flex items-center gap-2 text-xs">
            <Checkbox checked={genel} disabled={firmaId === null} onCheckedChange={(v) => setGenel(v === true)} /> Tüm firmalarda kullanılsın
          </label>
          <KonumSecimi deger={konum} degisti={setKonum} kilitli={alanKilitli} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={!ad.trim()} onClick={() => olustur(ad.trim(), genel, konum)}>Oluştur ve düzenle</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

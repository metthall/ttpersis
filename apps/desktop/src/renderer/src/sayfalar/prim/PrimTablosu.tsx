/** Prim tablosu: mağazaya göre gruplu, Excel gibi hücreden değişir. Boşaltılan hücre kurala döner; sarı hücre elle değişmiştir. Altta seçili kişinin dökümü. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CellClassParams, ColDef, GridApi, PostSortRowsParams } from "ag-grid-community";
import type { AgGridReact } from "ag-grid-react";
import { ChevronDown, ChevronRight, FilterX, Pencil, RotateCcw, Rows3 } from "lucide-react";
import { toast } from "sonner";
import type { PrimAyi, PrimGorevGirdisi, PrimHucreSonucu, PrimKisiSatiri, PrimOzelSatisSatiri } from "../../../../shared/api";
import { CokluSecim } from "@/components/CokluSecim";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { AY_ADI, donemAdi } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { GOREVLER, gorevAdi, GorevRozeti, HUCRELER, hucreBasligi, hucreDegeri, hucreMetni, KisiSec, kurusOku, oran, PRIM_TURLERI, rotasyonGorevleriOlustur, tam, yuzde } from "./ortak";
import { BASARI_BANTLARI, bolgeMagazalari, bolgeSec, BOS_SUZGEC, DURUMLAR, grupDuzeni, magazayaGrupla, oncekiDonemler, sonAylar, suz, tabloSatirlari, type PrimGecmisi, type PrimSuzgeci, type PrimTabloSatiri, type TabloGrubu } from "./tabloSuzgec";
import { TabloSiralama, type SiraDuzeyi } from "./TabloSiralama";

interface Props { veri: PrimAyi; gecmis: PrimGecmisi | null; yaz: boolean; secili: number | null; sec: (id: number) => void; panelAc?: () => void; kisiGeldi: (s: PrimHucreSonucu, personelId: number) => void; yenile: () => Promise<void> }

/** Izgara satırı: kişi ya da mağaza başlığı (ikisinden biri dolu). `grup`: ait olduğu grubun anahtarı. `blokIlk`: grup içinde Satış/İade bloğunun ilk satırı. */
interface IzgaraSatiri { id: string; grup: string; baslik: TabloGrubu | null; r: PrimTabloSatiri | null; blokIlk?: boolean }
const GRUP_ANAHTARI = "prim.tablo.gruplu";
const IADE_GIZLE_ANAHTARI = "prim.tablo.iadeGizle";
const SUZGEC_ANAHTARI = "prim.tablo.suzgec";
/** Sekme değişince süzgeç korunur; başka aya geçince mağaza kimlikleri değiştiği için baştan başlar. */
function ilkSuzgecOku(yil: number, ay: number): PrimSuzgeci {
  try { const d = JSON.parse(sessionStorage.getItem(SUZGEC_ANAHTARI) ?? "") as { yil: number; ay: number; suzgec: PrimSuzgeci }; if (d.yil === yil && d.ay === ay) return { ...BOS_SUZGEC, ...d.suzgec }; } catch { /* kayıt yok */ }
  return BOS_SUZGEC;
}
const tl = (p: { value?: unknown }) => (p.value ? tam(Number(p.value) * 100) : "–");
const yuzdeBicimi = (p: { value?: unknown }) => (p.value === null || p.value === undefined ? "–" : yuzde(String(p.value)));
/** Değeri olmayan satır, sıralama yönü ne olursa olsun sonda kalır. */
const bosSonda = (a: number | null, b: number | null, _x: unknown, _y: unknown, ters: boolean) => (a === b ? 0 : a === null ? (ters ? -1 : 1) : b === null ? (ters ? 1 : -1) : a - b);

const basariSinifi = (b: number | null | undefined) => (b === null || b === undefined ? "text-muted-foreground" : b >= 1 ? "text-emerald-700 dark:text-emerald-400" : b >= 0.8 ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400");
const BASARI_KURALLARI = {
  "text-emerald-700 dark:text-emerald-400": (p: CellClassParams<IzgaraSatiri>) => typeof p.value === "number" && p.value >= 1,
  "text-amber-700 dark:text-amber-400": (p: CellClassParams<IzgaraSatiri>) => typeof p.value === "number" && p.value >= 0.8 && p.value < 1,
  "text-red-700 dark:text-red-400": (p: CellClassParams<IzgaraSatiri>) => typeof p.value === "number" && p.value < 0.8,
};
/** Başarı yüzdesi ve %100'de dolan çubuk. */
function BasariHucresi({ value }: { value?: number | null }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">–</span>;
  return <span className="flex h-full items-center gap-2"><b className={cn("w-11 text-right font-semibold", basariSinifi(value))}>{yuzde(String(value))}</b><span className="h-1.5 w-14 overflow-hidden rounded bg-muted"><i className={cn("block h-full", value >= 1 ? "bg-emerald-600" : value >= 0.8 ? "bg-amber-500" : "bg-red-600")} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></span></span>;
}
/** Mağaza içindeki satış sırası (10.000 TL üstü): ilk sıra koyu. */
function SiraHucresi({ data }: { data?: IzgaraSatiri }) {
  if (data?.baslik) return <span className="font-normal text-muted-foreground">{data.baslik.saticiSayisi ? `${data.baslik.saticiSayisi} satıcı` : ""}</span>;
  const r = data?.r;
  if (!r?.sira) return <span className="text-muted-foreground">–</span>;
  return <span className="flex h-full items-center gap-1"><b className={cn("flex size-5 items-center justify-center rounded-full text-[11px]", r.sira === 1 ? "bg-foreground text-background" : "bg-muted")}>{r.sira}</b><span className="text-muted-foreground">/ {r.siraKisi}</span></span>;
}
/** Kişi hücresi: başta renkli yuvarlak görev rozeti (M/K/D/M/S/K/S/D/S), mağaza başlığında eksik müdür uyarısı, iadede etiket. */
function KisiHucresi({ data }: { data?: IzgaraSatiri }) {
  if (data?.baslik) {
    return (
      <span className="flex h-full items-center gap-2 overflow-hidden">
        <span className="truncate">{data.baslik.ad}</span>
        {data.baslik.mudursuz && (
          <span className="shrink-0 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
            Müdür Atanmamış
          </span>
        )}
      </span>
    );
  }
  const r = data?.r;
  if (!r) return null;
  return (
    <span className="flex h-full items-center gap-1.5 overflow-hidden">
      {r.rozet && <GorevRozeti kod={r.rozet} />}
      <span className="truncate">{r.kisi.adSoyad}</span>
      {r.blok === "IADE" && (
        <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-300">
          İade
        </span>
      )}
    </span>
  );
}

/** Elle değişen hücre sarıdır; tema renklerine bağlı değil ki her temada ayırt edilsin. */
const ELLE_SINIFI = "bg-[#f5c400]/30";

// Sabit nesneler: her çizimde yenisi verilirse tablo sütunları tazeler ve açılan hücre düzenleyicisi odağı kaybeder
const VARSAYILAN_SUTUN: ColDef<IzgaraSatiri> = { resizable: true, sortable: true };
const BASLIK_SINIFI = {
  "border-t-[6px]! border-t-background! bg-primary/10! font-semibold!": (p: { data?: IzgaraSatiri }) => !!p.data?.baslik,
  "bg-purple-500/[0.04]! shadow-[inset_3px_0_0_rgba(147,51,234,0.55)]": (p: { data?: IzgaraSatiri }) => p.data?.r?.blok === "MKD",
  "shadow-[inset_3px_0_0_rgba(16,185,129,0.45)]": (p: { data?: IzgaraSatiri }) => p.data?.r?.blok === "SATIS",
  "border-t-2! border-t-border!": (p: { data?: IzgaraSatiri }) => !!p.data?.blokIlk && p.data?.r?.blok === "SATIS",
  "bg-rose-500/[0.06]! text-muted-foreground! shadow-[inset_3px_0_0_rgba(244,63,94,0.55)]": (p: { data?: IzgaraSatiri }) => p.data?.r?.blok === "IADE",
  "border-t-2! border-t-rose-500/40!": (p: { data?: IzgaraSatiri }) => !!p.data?.blokIlk && p.data?.r?.blok === "IADE",
};

const GRUPLU_SIRALA = (p: PostSortRowsParams<IzgaraSatiri>) => { const d = grupDuzeni(p.nodes, (x) => ({ grup: x.data!.grup, baslik: !!x.data!.baslik })); p.nodes.splice(0, p.nodes.length, ...d); };
const SATIR_KIMLIGI = (p: { data: IzgaraSatiri }) => p.data.id;

export function PrimTablosu({ veri, gecmis, yaz, secili, sec, panelAc, kisiGeldi, yenile }: Props) {
  const { yil, ay } = veri;
  const [suzgec, setSuzgec] = useState(() => ilkSuzgecOku(yil, ay));
  const [sira, setSira] = useState<SiraDuzeyi[]>([]);
  const izgara = useRef<AgGridReact<IzgaraSatiri> | null>(null);
  const [gruplu, setGruplu] = useState(() => localStorage.getItem(GRUP_ANAHTARI) !== "0");
  const [iadeGizle, setIadeGizle] = useState(() => localStorage.getItem(IADE_GIZLE_ANAHTARI) === "1");
  useEffect(() => { try { localStorage.setItem(GRUP_ANAHTARI, gruplu ? "1" : "0"); } catch { /* saklanamazsa yalnız bu ekranda kalır */ } }, [gruplu]);
  useEffect(() => { try { localStorage.setItem(IADE_GIZLE_ANAHTARI, iadeGizle ? "1" : "0"); } catch { /* saklanamazsa yalnız bu ekranda kalır */ } }, [iadeGizle]);
  useEffect(() => { try { sessionStorage.setItem(SUZGEC_ANAHTARI, JSON.stringify({ yil, ay, suzgec })); } catch { /* saklanamazsa yalnız bu ekranda kalır */ } }, [suzgec, yil, ay]);
  const tumSatirlar = useMemo(() => suz(tabloSatirlari(veri), suzgec), [veri, suzgec]);
  const iadeSayisi = useMemo(() => tumSatirlar.filter((r) => r.blok === "IADE").length, [tumSatirlar]);
  const satirlar = useMemo(() => (iadeGizle ? tumSatirlar.filter((r) => r.blok !== "IADE") : tumSatirlar), [tumSatirlar, iadeGizle]);
  const izgaraSatirlari = useMemo<IzgaraSatiri[]>(() => {
    const kisi = (r: PrimTabloSatiri, grup: string, blokIlk = false): IzgaraSatiri => ({ id: r.satirId, grup, baslik: null, r, blokIlk });
    if (!gruplu) return satirlar.map((r) => kisi(r, ""));
    return magazayaGrupla(satirlar, veri).flatMap((g) => {
      let oncekiBlok: string | null = null;
      return [
        { id: `g${g.anahtar}`, grup: g.anahtar, baslik: g, r: null },
        ...g.satirlar.map((r) => {
          const blokIlk = oncekiBlok !== null && oncekiBlok !== r.blok;
          oncekiBlok = r.blok;
          return kisi(r, g.anahtar, blokIlk);
        }),
      ];
    });
  }, [satirlar, veri, gruplu]);
  const suzulu = Object.values(suzgec).some((l) => l.length > 0);
  // Toplam satırı arama kutusunu ve sütun süzgeçlerini de izler: null = tabloda henüz ek süzme yok
  const [gorunen, setGorunen] = useState<ReadonlySet<string> | null>(null);
  const toplanan = useMemo(() => (gorunen ? satirlar.filter((r) => gorunen.has(r.satirId)) : satirlar), [satirlar, gorunen]);
  const gorunenleriOku = (api: GridApi<IzgaraSatiri>) => {
    if (!api.isAnyFilterPresent()) return setGorunen(null);
    const l = new Set<string>();
    api.forEachNodeAfterFilter((d) => { if (d.data?.r) l.add(d.data.r.satirId); });
    setGorunen((e) => (e && e.size === l.size && [...l].every((x) => e.has(x)) ? e : l));
  };
  const ozet = useMemo(() => {
    const topla = (f: (r: PrimTabloSatiri) => number) => toplanan.reduce((t, r) => t + f(r), 0), kota = topla((r) => r.kotaKurus);
    const kisiSayisi = new Set(toplanan.map((r) => r.kisi.personelId)).size;
    return { kisiSayisi, satis: topla((r) => r.satisKurus), kota, basari: kota ? topla((r) => r.kotaliSatisKurus) / kota : null, net: topla((r) => r.satirNetKurus) };
  }, [toplanan]);
  // Dökümü açık kişinin satırı tabloda işaretli durur (kişi sağ panelden ya da "Kişiyi aç" kutusundan da seçilebilir)
  const seciliRef = useRef(secili);
  seciliRef.current = secili;
  useEffect(() => izgara.current?.api?.refreshCells({ columns: ["ad"], force: true }), [secili]);
  const siraDegisti = (d: SiraDuzeyi[]) => { setSira(d); izgara.current?.api.applyColumnState({ state: d.map((x, i) => ({ colId: x.alan, sort: x.yon, sortIndex: i })), defaultState: { sort: null } }); };
  const kisi = veri.kisiler.find((k) => k.personelId === secili) ?? null;

  const hucreYaz = async (k: PrimKisiSatiri, hucre: Parameters<typeof window.api["prim:hucre"]>[3], girdi: string, magazaId = 0) => {
    try { kisiGeldi(await window.api["prim:hucre"](yil, ay, k.personelId, hucre, magazaId, hucreDegeri(hucre, girdi)), k.personelId); }
    catch (e) { toast.error(`${k.adSoyad}: ${hataMesaji(e)}`); }
  };
  const kolonlar = useMemo<Array<ColDef<IzgaraSatiri>>>(() => [
    { colId: "ad", headerName: "Kişi", pinned: "left", minWidth: 185, width: 225, cellClassRules: { "bg-accent font-semibold shadow-[inset_3px_0_0_var(--primary)]": (p) => !!p.data?.r && p.data.r.kisi.personelId === seciliRef.current }, valueGetter: (p) => p.data?.baslik?.ad ?? p.data?.r?.kisi.adSoyad,
      cellRenderer: KisiHucresi,
      tooltipValueGetter: (p) => (p.data?.r?.blok === "IADE" ? "Başka mağazada yapılan iade — kendi priminden düşülmez" : p.data?.r && p.data.r.satirSayisi > 1 ? `${p.data.r.satirSayisi} satırda görünüyor` : undefined),
      // Kişi aranınca mağaza başlığı da görünsün
      getQuickFilterText: (p) => (p.data?.baslik ? [p.data.baslik.ad, ...p.data.baslik.satirlar.map((r) => `${r.kisi.adSoyad} ${r.kisi.gorevler.map((g) => gorevAdi(g.gorev)).join(" ")}`)].join(" ") : String(p.value ?? "")) },
    { colId: "sira", headerName: "Mağaza sırası", headerTooltip: "Mağazadaki 10.000 TL üzeri net satışı olan satıcılar arasında sırası. Süzgeçten etkilenmez.", width: 105, comparator: bosSonda, valueGetter: (p) => p.data?.r?.sira ?? null, valueFormatter: (p) => (p.data?.r?.sira ? `${p.data.r.sira} / ${p.data.r.siraKisi}` : "–"), cellRenderer: SiraHucresi },
    { colId: "gorev", headerName: "Görev", width: 135,
      valueGetter: (p) => {
        if (p.data?.baslik) return "";
        const r = p.data?.r;
        if (!r) return "";
        if (r.blok === "MKD") return gorevAdi(r.mkdGorev ?? r.kisi.gorevler[0]?.gorev ?? "DIGER");
        if (r.blok === "IADE") return "Diğer mağaza iadesi";
        return r.kisi.gorevler.map((g) => gorevAdi(g.gorev)).join(" + ");
      },
      valueFormatter: (p) => (p.data?.baslik?.magaza?.belge ? `belge ort. ${oran(p.data.baslik.magaza.belge)}` : String(p.value ?? "")) },
    { colId: "satis", headerName: "Net satış", headerTooltip: "İadeler düşülmüş satış (TL). MKD satırında gösterilmez; satış varsa ayrı satırdadır. Mağaza satırında mağazanın cirosu.", width: 110, type: "rightAligned",
      valueGetter: (p) => (p.data?.baslik ? (p.data.baslik.magaza?.ciroKurus ?? 0) / 100 : p.data?.r?.blok === "MKD" ? null : (p.data?.r?.satisKurus ?? 0) / 100),
      valueFormatter: (p) => (p.value === null || p.value === undefined ? "" : tl(p)) },
    { colId: "kota", headerName: "Kota", headerTooltip: "Kişisel kota, mağaza satırında mağaza kotası (TL)", width: 110, type: "rightAligned",
      valueGetter: (p) => (p.data?.baslik ? (p.data.baslik.magaza?.kotaKurus ?? 0) / 100 : p.data?.r?.blok === "MKD" ? null : (p.data?.r?.kotaKurus ?? 0) / 100),
      valueFormatter: (p) => (p.value === null || p.value === undefined ? "" : tl(p)) },
    { colId: "basari", headerName: "Başarı", headerTooltip: "Net satış ÷ kişisel kota; mağaza satırında ciro ÷ mağaza kotası", width: 130, comparator: bosSonda, valueGetter: (p) => (p.data?.baslik ? (p.data.baslik.magaza?.kotaKurus ? Number(p.data.baslik.magaza.yuzde) : null) : p.data?.r?.blok === "MKD" ? null : (p.data?.r?.basari ?? null)), valueFormatter: yuzdeBicimi, cellRenderer: BasariHucresi },
    ...oncekiDonemler(yil, ay).map((d, i): ColDef<IzgaraSatiri> => ({
      colId: `ay${i + 1}`, headerName: AY_ADI[Number(d.slice(5)) - 1]!, headerTooltip: `${donemAdi(d)} kişisel başarısı. Boşsa o ayın satışı ya da kotası Satış Geçmişi'nde yok.`, width: 85, type: "rightAligned", comparator: bosSonda,
      valueGetter: (p) => (p.data?.r && p.data.r.blok === "SATIS" && gecmis ? (sonAylar(gecmis, p.data.r.kisi.sicil, yil, ay)[i]?.kayit?.basari ?? null) : null), valueFormatter: (p) => (p.data?.baslik ? "" : yuzdeBicimi(p)), cellClassRules: BASARI_KURALLARI,
    })),
    ...HUCRELER.map((h): ColDef<IzgaraSatiri> => ({
      colId: h.ad, headerName: h.baslik, headerTooltip: `${h.aciklama} ${h.carpan ? (h.ad === "sat" ? "(satışın yüzdesi)" : "(net ücretin katı)") : "(TL)"}`, width: 98, type: "rightAligned", comparator: (a, b) => Number(a ?? -1) - Number(b ?? -1),
      valueGetter: (p) => {
        const r = p.data?.r;
        if (!r || r.blok === "IADE") return null;
        if (r.blok === "MKD") {
          if (h.ad === "sat") return null;
          if (r.satirSayisi > 1 && r.yer !== null) {
            if (h.ad === "mud") return r.magazaMudurSatiri ? Number(r.magazaMudurSatiri.carpan) : null;
            if (h.ad === "kas") return r.magazaKasaKurus ? r.magazaKasaKurus / 100 : (r.anaSatir && r.kisi.sonuc.hucreler.kas ? Number(r.kisi.sonuc.hucreler.kas.deger) / 100 : null);
            if (h.ad === "bel") return r.magazaBelgeKurus ? r.magazaBelgeKurus / 100 : (r.anaSatir && r.kisi.sonuc.hucreler.bel ? Number(r.kisi.sonuc.hucreler.bel.deger) / 100 : null);
            if (!r.anaSatir) return null;
          }
        } else if (r.satirSayisi > 1 && r.yer !== null) {
          if (h.ad === "sat") return r.magazaSatisSatiri ? Number(r.magazaSatisSatiri.carpan) : null;
          if (h.ad === "mud" || h.ad === "kas" || h.ad === "bel") return null;
          if (!r.anaSatir) return null;
        }
        const d = r.kisi.sonuc.hucreler[h.ad]?.deger;
        return d === undefined ? null : Number(d) / (h.carpan ? 1 : 100);
      },
      valueFormatter: (p) => {
        if (p.data?.baslik || p.data?.r?.blok === "IADE") return "";
        const r = p.data?.r;
        if (r && r.satirSayisi > 1 && r.yer !== null && ((h.ad === "sat" && r.blok === "SATIS") || (h.ad === "mud" && r.blok === "MKD"))) {
          return p.value === null || p.value === undefined ? "–" : oran(String(p.value));
        }
        return r?.kisi.sonuc.hucreler[h.ad]?.coklu && h.carpan ? "çoklu" : p.value === null || p.value === undefined ? "–" : h.carpan ? oran(String(p.value)) : tam(Number(p.value) * 100);
      },
      editable: (p) => {
        const r = p.data?.r;
        if (!yaz || !r || r.blok === "IADE") return false;
        if (r.blok === "MKD" && h.ad === "sat") return false;
        if (r.satirSayisi > 1 && r.yer !== null) {
          if (h.ad === "sat") return r.blok === "SATIS" && !!r.magazaSatisSatiri;
          if (h.ad === "mud") return r.blok === "MKD" && !!r.magazaMudurSatiri;
          return r.anaSatir && !!r.kisi.sonuc.hucreler[h.ad];
        }
        return !!r.kisi.sonuc.hucreler[h.ad] && !(h.carpan && r.kisi.sonuc.hucreler[h.ad]?.coklu);
      },
      cellEditor: "agTextCellEditor", cellEditorParams: { useFormatter: true },
      tooltipValueGetter: (p) => {
        const r = p.data?.r;
        if (!r || r.blok === "IADE") return undefined;
        if (r.satirSayisi > 1 && r.yer !== null && ((h.ad === "sat" && r.blok === "SATIS") || (h.ad === "mud" && r.blok === "MKD"))) {
          const sat = h.ad === "sat" ? r.magazaSatisSatiri : r.magazaMudurSatiri;
          const hk = h.ad === "sat" ? "yuz" : "mud";
          const deg = r.kisi.degisiklikler.find((d) => d.hucre === hk && d.magazaId === r.yer);
          if (deg && sat?.kuralCarpan != null) return `Kural: ${hucreMetni(hk, sat.kuralCarpan)}${deg.kuralDegisti ? ". Kural değeri, siz değiştirdikten sonra değişti" : ""}`;
          return undefined;
        }
        const c = r.kisi.sonuc.hucreler[h.ad];
        if (h.carpan && c?.coklu) return "İki mağazada ayrı çarpanı var; alttaki dökümde mağaza satırından değiştirin";
        return c?.elle ? `Kural: ${hucreMetni(h.ad, c.kural)}${r.kisi.degisiklikler.some((d) => d.hucre === h.ad && d.kuralDegisti) ? ". Kural değeri, siz değiştirdikten sonra değişti" : ""}` : undefined;
      },
      cellClassRules: {
        [ELLE_SINIFI]: (p) => {
          const r = p.data?.r;
          if (!r || r.blok === "IADE") return false;
          if (r.blok === "MKD" && h.ad === "sat") return false;
          if (r.satirSayisi > 1 && r.yer !== null && ((h.ad === "sat" && r.blok === "SATIS") || (h.ad === "mud" && r.blok === "MKD"))) {
            const hk = h.ad === "sat" ? "yuz" : "mud";
            return r.kisi.degisiklikler.some((d) => d.hucre === hk && d.magazaId === r.yer);
          }
          if (r.satirSayisi > 1 && !r.anaSatir && !["sat", "mud", "kas", "bel"].includes(h.ad)) return false;
          return !!r.kisi.sonuc.hucreler[h.ad]?.elle;
        },
        "underline decoration-dotted decoration-red-600": (p) => {
          const r = p.data?.r;
          if (!r || r.blok === "IADE") return false;
          if (r.satirSayisi > 1 && r.yer !== null && ((h.ad === "sat" && r.blok === "SATIS") || (h.ad === "mud" && r.blok === "MKD"))) {
            const hk = h.ad === "sat" ? "yuz" : "mud";
            return r.kisi.degisiklikler.some((d) => d.hucre === hk && d.magazaId === r.yer && d.kuralDegisti);
          }
          return !!r.kisi.degisiklikler.some((d) => d.hucre === h.ad && d.kuralDegisti);
        },
        "text-muted-foreground": (p) => !p.value,
      },
    })),
    { colId: "magaza", headerName: "Mağaza", width: 150,
      valueGetter: (p) => p.data?.baslik?.magaza?.ad ?? (p.data?.r?.magazalar.length ? p.data.r.magazalar.join(", ") : p.data?.r?.kisi.kadroLokasyonAd ? `${p.data.r.kisi.kadroLokasyonAd} (eşleşmedi)` : ""),
      cellClassRules: { "text-amber-700 dark:text-amber-400": (p) => !!p.data?.r && !p.data.r.magazalar.length && !!p.data.r.kisi.kadroLokasyonAd } },
    { colId: "bolge", headerName: "Bölge müdürü", width: 130, valueGetter: (p) => p.data?.baslik?.magaza?.bolge ?? p.data?.r?.bolgeler.join(", ") ?? "" },
    { colId: "magazaBasari", headerName: "Mağaza %", headerTooltip: "Mağazanın ciro ÷ kota oranı", width: 95, type: "rightAligned", comparator: bosSonda, valueGetter: (p) => (p.data?.baslik ? null : (p.data?.r?.magazaYuzde ?? null)), valueFormatter: (p) => (p.data?.baslik ? "" : yuzdeBicimi(p)) },
    { colId: "net", headerName: "Net TL", headerTooltip: "Bordroya giden net prim (TL)", pinned: "right", width: 105, type: "rightAligned", cellClass: "font-semibold", valueGetter: (p) => (p.data?.baslik?.netKurus ?? p.data?.r?.satirNetKurus ?? 0) / 100, valueFormatter: (p) => tam(Number(p.value) * 100) },
  ], [yaz, yil, ay, gecmis]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-[340px] flex-1 flex-col">
        <VeriTablosu<IzgaraSatiri>
          baslik="Prim tablosu"
          aramaYerTutucu="Kişi, mağaza ara…"
          araclar={
            <div className="contents">
              <CokluSecim className="w-44" deger={suzgec.bolge} degisti={(b) => setSuzgec(bolgeSec(suzgec, b, veri))} bos="Tüm bölge müdürleri" secenekler={veri.bolgeler.map((b) => b.bolge)} />
              <CokluSecim className="w-48" deger={suzgec.magaza} degisti={(magaza) => setSuzgec({ ...suzgec, magaza })} bos="Tüm mağazalar" secenekler={bolgeMagazalari(veri, suzgec.bolge).map((m) => ({ deger: String(m.id), etiket: m.ad }))} />
              <CokluSecim className="w-36" deger={suzgec.gorev} degisti={(gorev) => setSuzgec({ ...suzgec, gorev })} bos="Tüm görevler" secenekler={GOREVLER.map(([deger, etiket]) => ({ deger, etiket }))} />
              <CokluSecim className="w-36" deger={suzgec.basari} degisti={(basari) => setSuzgec({ ...suzgec, basari })} bos="Her başarı" secenekler={BASARI_BANTLARI.map(([deger, etiket]) => ({ deger, etiket }))} />
              <CokluSecim className="w-32" deger={suzgec.durum} degisti={(durum) => setSuzgec({ ...suzgec, durum })} bos="Herkes" secenekler={DURUMLAR.map(([deger, etiket]) => ({ deger, etiket }))} />
              {suzulu && <Button size="sm" variant="ghost" onClick={() => setSuzgec(BOS_SUZGEC)}><FilterX /> Temizle</Button>}
              <Button size="sm" variant="outline" className={cn("h-8 font-normal", gruplu && "border-primary text-primary")} aria-pressed={gruplu} onClick={() => setGruplu(!gruplu)}><Rows3 /> Mağazaya göre grupla</Button>
              {iadeSayisi > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className={cn("h-8 font-normal", iadeGizle ? "border-rose-500 text-rose-700 dark:text-rose-300" : "")}
                  aria-pressed={iadeGizle}
                  title="Diğer mağaza iade satırlarını gizle / göster"
                  onClick={() => setIadeGizle(!iadeGizle)}
                >
                  {iadeGizle ? `İadeler gizli (${iadeSayisi})` : `İade (${iadeSayisi})`}
                </Button>
              )}
              <TabloSiralama duzeyler={sira} degisti={siraDegisti} alanlar={kolonlar.map((k) => ({ deger: k.colId!, etiket: k.headerName! }))} />
              <KisiSec veri={veri} sec={sec} yerTutucu="Kişiyi aç ya da ekle…" className="w-48" />
              <Secim className={cn("w-60", veri.ozet.sayimKesintisi === null && "border-amber-500")} deger={veri.ozet.sayimKesintisi === null ? null : veri.ozet.sayimKesintisi ? "evet" : "hayir"} yerTutucu="Sayım kesintisi: seçin" devreDisi={!yaz}
                degisti={(v) => v && void window.api["prim:sayimSecimi"](yil, ay, v === "evet").then(yenile).catch((e) => toast.error(hataMesaji(e)))} secenekler={[{ deger: "evet", etiket: "Sayım kesintisi: yap" }, { deger: "hayir", etiket: "Sayım kesintisi: yapma" }]} />
            </div>
          }
          rowData={izgaraSatirlari}
          satirSayilir={(x) => !x.baslik}
          postSortRows={gruplu ? GRUPLU_SIRALA : undefined}
          gridRef={izgara}
          onModelUpdated={(e) => gorunenleriOku(e.api)}
          multiSortKey="ctrl"
          onSortChanged={(e) => setSira(e.api.getColumnState().filter((c) => c.sort).sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0)).map((c) => ({ alan: c.colId, yon: c.sort! })))}
          columnDefs={kolonlar}
          defaultColDef={VARSAYILAN_SUTUN}
          getRowId={SATIR_KIMLIGI}
          rowClassRules={BASLIK_SINIFI}
          readOnlyEdit
          singleClickEdit
          stopEditingWhenCellsLoseFocus
          enterNavigatesVertically
          enterNavigatesVerticallyAfterEdit
          tooltipShowDelay={300}
          onCellEditRequest={(e) => {
            if (String(e.newValue ?? "") === String(e.oldValue ?? "") || !e.data?.r) return;
            const r = e.data.r;
            const colId = e.column.getColId();
            if (r.blok === "SATIS" && r.satirSayisi > 1 && r.yer !== null && colId === "sat") void hucreYaz(r.kisi, "yuz", String(e.newValue ?? ""), r.yer);
            else if (r.blok === "MKD" && r.satirSayisi > 1 && r.yer !== null && colId === "mud") void hucreYaz(r.kisi, "mud", String(e.newValue ?? ""), r.yer);
            else void hucreYaz(r.kisi, colId as never, String(e.newValue ?? ""));
          }}
          onCellFocused={(e) => { const id = e.rowIndex === null ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex)?.data?.r?.kisi.personelId; if (id) sec(id); }}
          onCellClicked={(e) => { if (e.data?.r?.kisi.personelId) panelAc?.(); }}
          overlayNoRowsTemplate="Bu süzgece uyan kişi yok"
        />
        <p className="flex flex-wrap gap-x-5 border-x border-b px-3 py-1.5 text-xs text-muted-foreground tabular" data-prim-tablo-ozet>
          <span><b className="text-foreground">{ozet.kisiSayisi}</b> kişi{toplanan.length !== ozet.kisiSayisi && ` (${toplanan.length} satır)`}{(suzulu || gorunen) && ` (toplam ${veri.kisiler.length})`}</span><span>Net satış <b className="text-foreground">{tam(ozet.satis)}</b></span><span>Kota <b className="text-foreground">{tam(ozet.kota)}</b></span>
          <span>Başarı <b className="text-foreground">{ozet.basari === null ? "–" : yuzde(String(ozet.basari))}</b></span><span>Net prim <b className="text-foreground">{tam(ozet.net)}</b> TL</span>
        </p>
      </div>
      {veri.onlineSatislar.length > 0 && <OzelSatisBlok baslik="Online Satışlar" satirlar={veri.onlineSatislar} testId="prim-online-satislar" />}
      {veri.franchiseSatislar.length > 0 && <OzelSatisBlok baslik="Franchise Mağaza" satirlar={veri.franchiseSatislar} testId="prim-franchise-satislar" />}
      {kisi ? <Dokum key={kisi.personelId} veri={veri} kisi={kisi} yaz={yaz} hucreYaz={hucreYaz} kisiGeldi={kisiGeldi} />
        : secili ? <YeniKisi veri={veri} personelId={secili} yaz={yaz} hucreYazildi={(s) => { kisiGeldi(s, secili); void yenile(); }} />
        : <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">Dökümünü görmek için bir kişiye basın. Hücreyi boşaltınca kural değeri geri gelir.</p>}
    </div>
  );
}

function OzelSatisBlok({ baslik, satirlar, testId }: { baslik: string; satirlar: PrimOzelSatisSatiri[]; testId: string }) {
  const [acik, setAcik] = useState(false);
  const netToplam = satirlar.reduce((t, s) => t + s.netKurus, 0);
  const satisToplam = satirlar.reduce((t, s) => t + s.satisKurus, 0);
  const iadeToplam = satirlar.reduce((t, s) => t + s.iadeKurus, 0);
  return (
    <section className="shrink-0 overflow-hidden rounded-xl border bg-card text-sm" data-testid={testId}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-muted/40"
        onClick={() => setAcik((v) => !v)}
        aria-expanded={acik}
      >
        <span className="flex items-center gap-2 font-medium">
          {acik ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
          <span>{baslik}</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">{satirlar.length} satır</span>
        </span>
        <span className="tabular text-xs text-muted-foreground">
          Toplam Net <b className="text-sm font-semibold text-foreground">{tam(netToplam)} TL</b>
        </span>
      </button>
      {acik && (
        <div className="max-h-56 overflow-auto border-t">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted/70 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-1.5 font-medium">Kanal / Satıcı</th>
                <th className="px-4 py-1.5 font-medium">Mağaza</th>
                <th className="px-4 py-1.5 text-right font-medium">Satış (TL)</th>
                <th className="px-4 py-1.5 text-right font-medium">İade (TL)</th>
                <th className="px-4 py-1.5 text-right font-medium">Net (TL)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {satirlar.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-1.5">{s.sicil && <span className="mr-1.5 font-mono text-muted-foreground">{s.sicil}</span>}{s.ad || "–"}</td>
                  <td className="px-4 py-1.5">{s.magazaAd || "–"}</td>
                  <td className="px-4 py-1.5 text-right tabular">{tam(s.satisKurus)}</td>
                  <td className="px-4 py-1.5 text-right tabular">{tam(s.iadeKurus)}</td>
                  <td className="px-4 py-1.5 text-right font-semibold tabular">{tam(s.netKurus)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/30 font-semibold">
              <tr>
                <td className="px-4 py-1.5" colSpan={2}>Toplam</td>
                <td className="px-4 py-1.5 text-right tabular">{tam(satisToplam)}</td>
                <td className="px-4 py-1.5 text-right tabular">{tam(iadeToplam)}</td>
                <td className="px-4 py-1.5 text-right tabular">{tam(netToplam)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

function YeniKisi({ veri, personelId, yaz, hucreYazildi }: { veri: PrimAyi; personelId: number; yaz: boolean; hucreYazildi: (s: PrimHucreSonucu) => void }) {
  const [gorev, setGorev] = useState(false);
  const ad = veri.digerKisiler.find((k) => k.id === personelId)?.ad ?? "Kişi";
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <span><b>{ad}</b> bu ay prim listesinde değil. Prim vermek için görevini seçin.</span>
      <Button size="sm" disabled={!yaz} onClick={() => setGorev(true)}>Listeye ekle</Button>
      {gorev && <GorevPenceresi veri={veri} personelId={personelId} ad={ad} gorevler={[{ gorev: "SATIS", magazaId: null, bolge: null, ucretKurus: 0, primGunu: 30 }]} elle={false} kapat={() => setGorev(false)} yazildi={hucreYazildi} />}
    </div>
  );
}

function Dokum({ veri, kisi: k, yaz, hucreYaz, kisiGeldi }: { veri: PrimAyi; kisi: PrimKisiSatiri; yaz: boolean; hucreYaz: (k: PrimKisiSatiri, h: "yuz" | "mud" | "myz", girdi: string, magazaId: number) => Promise<void>; kisiGeldi: Props["kisiGeldi"] }) {
  const s = k.sonuc, eskiSebep = k.degisiklikler.find((d) => d.sebep)?.sebep ?? "";
  const [sebep, setSebep] = useState(eskiSebep);
  const [gorev, setGorev] = useState(false);
  const kadroMagazalari = veri.magazalar.filter((m) => m.kotaKurus > 0 && k.gorevler.some((g) => g.magazaId === m.id));
  useEffect(() => setSebep(eskiSebep), [eskiSebep]);
  const sebepYaz = async () => {
    if (sebep.trim() === eskiSebep) return;
    try { kisiGeldi(await window.api["prim:sebep"](veri.yil, veri.ay, k.personelId, sebep.trim()), k.personelId); } catch (e) { toast.error(hataMesaji(e)); }
  };
  const kuralaDon = async () => {
    try {
      let son: PrimHucreSonucu | null = null;
      for (const d of k.degisiklikler) son = await window.api["prim:hucre"](veri.yil, veri.ay, k.personelId, d.hucre, d.magazaId, null);
      if (son) kisiGeldi(son, k.personelId);
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <section className="max-h-[42%] shrink-0 overflow-auto rounded-xl border bg-card text-sm" data-prim-dokum>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <div>
          <h2 className="font-semibold">{k.adSoyad}</h2>
          <p className="text-xs text-muted-foreground">
            {k.firmaAd}{k.sicil && ` · sicil ${k.sicil}`}{k.gorevler.map((g) => ` · ${gorevAdi(g.gorev)}${g.gorev === "BOLGE" ? (g.bolge ? ` (${g.bolge})` : "") : g.magazaId ? ` (${veri.magazalar.find((m) => m.id === g.magazaId)?.ad ?? ""})` : k.kadroLokasyonAd ? ` (${k.kadroLokasyonAd} — eşleşmedi)` : ""}${g.primGunu < 30 ? `, prim günü ${g.primGunu}` : ""}${g.elle ? ", elle" : ""}`)}
          </p>
        </div>
        <div className="flex gap-1.5">
          {yaz && <Button size="sm" variant="outline" onClick={() => setGorev(true)}><Pencil /> Görev ve mağaza</Button>}
          {yaz && k.degisiklikler.length > 0 && <Button size="sm" variant="outline" onClick={() => void kuralaDon()}><RotateCcw /> Kural değerlerine dön</Button>}
        </div>
      </header>
      {k.degisiklikler.length > 0 && (
        <label className="block border-b px-4 py-2.5 text-xs">
          Neden değiştirildi? ({[...new Set(k.degisiklikler.map((d) => hucreBasligi(d.hucre)))].join(", ")})
          <Input className={cn("mt-1 h-8", !eskiSebep && "border-red-400")} value={sebep} disabled={!yaz} maxLength={500} onChange={(e) => setSebep(e.target.value)} onBlur={() => void sebepYaz()} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} placeholder="Sebep yazılmadan bordroya gönderilmez" />
        </label>
      )}
      {k.rotasyonUyarisi && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-300">
          <span>
            <b>%20+ rotasyon:</b> {k.rotasyonUyarisi.yerler.map((y) => `${y.ad} (${y.gun} gün${y.magazaYuzde ? `, ${yuzde(y.magazaYuzde)}` : ""})`).join(" · ")}
          </span>
          {yaz && (
            <div className="flex flex-wrap gap-1.5">
              {k.rotasyonUyarisi.yerler.filter((y) => y.magazaId !== null).length > 1 && (
                <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => void window.api["prim:gorev"](veri.yil, veri.ay, k.personelId, rotasyonGorevleriOlustur(k, "bol")).then((r) => kisiGeldi(r, k.personelId), (e) => toast.error(hataMesaji(e)))}>
                  Gün oranlı böl
                </Button>
              )}
              {k.rotasyonUyarisi.yerler.filter((y) => !y.kadroMu && y.magazaId !== null).map((y) => (
                <Button key={y.lokasyonId} size="sm" variant="outline" className="h-6 text-xs" onClick={() => void window.api["prim:gorev"](veri.yil, veri.ay, k.personelId, rotasyonGorevleriOlustur(k, { magazaId: y.magazaId! })).then((r) => kisiGeldi(r, k.personelId), (e) => toast.error(hataMesaji(e)))}>
                  Tümü: {y.ad}{y.magazaYuzde ? ` (${yuzde(y.magazaYuzde)})` : ""}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      {s.uyarilar.map((u) => <p key={u} className="border-b px-4 py-1.5 text-xs text-amber-700 dark:text-amber-400">{u}</p>)}
      <ul className="divide-y">
        {s.satirlar.map((r, i) => {
          const mudur = r.tur === "MUDUR", h = mudur ? "mud" : "yuz", elle = k.degisiklikler.find((d) => d.hucre === h && d.magazaId === r.magazaId);
          // Tek satırlı satış ve müdür çarpanı tablodaki hücreden değişir; iki mağazası olanda satırdan
          const degisir = r.magazaId !== null && r.kuralCarpan !== null && (["ROTASYON", "KENDI", "CADIR"].includes(r.tur) || !!s.hucreler[mudur ? "mud" : "sat"]?.coklu);
          return (
            <li key={i} className="flex items-center gap-3 px-4 py-2">
              <span className="w-40 shrink-0">{PRIM_TURLERI[r.tur]}</span>
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">{r.matrahKurus ? `${tam(r.matrahKurus)} TL · ` : ""}{r.aciklama.replace(/(\d)\.(\d{1,2})(?!\d)/g, "$1,$2")}{r.kurus !== r.kuralKurus && ` · kural ${tam(r.kuralKurus)} TL`}</span>
              {degisir && <YuzdeHucresi deger={r.carpan ?? "0"} elle={!!elle} yaz={yaz} degisti={(g) => void hucreYaz(k, h, g, r.magazaId!)} etiket={`${PRIM_TURLERI[r.tur]} ${mudur ? "çarpanı" : "yüzdesi"}, ${veri.magazalar.find((m) => m.id === r.magazaId)?.ad ?? ""}`} />}
              <b className="w-24 text-right tabular">{tam(r.kurus)}</b>
            </li>
          );
        })}
        {!s.satirlar.length && <li className="px-4 py-2 text-muted-foreground">Bu ay prim satırı yok.</li>}
        {kadroMagazalari.map((m) => { const e = k.degisiklikler.find((d) => d.hucre === "myz" && d.magazaId === m.id), g = String(Number(e?.verilen ?? m.yuzde) * 100); return (
          <li key={`m${m.id}`} className="flex items-center gap-3 bg-muted/30 px-4 py-2">
            <span className="w-40 shrink-0 text-muted-foreground">Mağaza yüzdesi</span>
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{m.ad}: ciro / kota {yuzde(m.kuralYuzde)}{m.elleYuzde && ` · mağazada elle ${yuzde(m.elleYuzde)}`}. Buradan yalnız bu kişi için değişir.</span>
            <YuzdeHucresi deger={g} elle={!!e} yaz={yaz} degisti={(x) => void hucreYaz(k, "myz", x, m.id)} etiket={`Mağaza yüzdesi, ${m.ad}`} /><span className="w-24" />
          </li>); })}
        {k.sayimBorcKurus > 0 && <li className="flex items-center gap-3 px-4 py-2"><span className="w-40 shrink-0">Sayım kesintisi</span><span className="flex-1 text-xs text-muted-foreground">Borç {tam(k.sayimBorcKurus)} TL, kesintiden sonra kalan {tam(k.sayimBorcKurus - s.sayimKurus)} TL</span><b className="w-24 text-right tabular text-red-700 dark:text-red-400">{s.sayimKurus ? `−${tam(s.sayimKurus)}` : "0"}</b></li>}
      </ul>
      <footer className="flex items-center justify-between border-t bg-muted/40 px-4 py-2.5">
        <span>Bordroya giden net tutar{s.toplamKurus !== s.kuralToplamKurus && <small className="block text-muted-foreground">Kural {tam(s.kuralToplamKurus)} TL, verilen {tam(s.toplamKurus)} TL</small>}{k.onayliKurus !== null && <small className="block text-muted-foreground">Bordroda onaylı {tam(k.onayliKurus)} TL</small>}</span>
        <b className="text-base tabular">{tam(s.netKurus)} TL</b>
      </footer>
      {gorev && <GorevPenceresi veri={veri} personelId={k.personelId} ad={k.adSoyad} elle={k.gorevler.some((g) => g.elle)} kapat={() => setGorev(false)} yazildi={(r) => kisiGeldi(r, k.personelId)}
        gorevler={k.gorevler.length ? k.gorevler.map(({ gorev: g, magazaId, bolge, ucretKurus, primGunu, primYuzdesi }) => ({ gorev: g, magazaId, bolge: bolge ?? null, ucretKurus, primGunu, primYuzdesi: primYuzdesi ?? 100 })) : [{ gorev: "SATIS", magazaId: null, bolge: null, ucretKurus: 0, primGunu: 30, primYuzdesi: 100 }]} />}
    </section>
  );
}

function YuzdeHucresi({ deger, elle, yaz, degisti, etiket }: { deger: string; elle: boolean; yaz: boolean; degisti: (girdi: string) => void; etiket: string }) {
  const [metin, setMetin] = useState(oran(deger));
  useEffect(() => setMetin(oran(deger)), [deger]);
  return <Input className={cn("h-7 w-20 text-right tabular", elle && ELLE_SINIFI)} aria-label={etiket} title="Yüzde. Boşaltınca kural değeri gelir." disabled={!yaz} value={metin} onChange={(e) => setMetin(e.target.value)} onBlur={() => metin !== oran(deger) && degisti(metin)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

function GorevPenceresi({ veri, personelId, ad, gorevler, elle, kapat, yazildi }: { veri: PrimAyi; personelId: number; ad: string; gorevler: PrimGorevGirdisi[]; elle: boolean; kapat: () => void; yazildi: (s: PrimHucreSonucu) => void }) {
  const [l, setL] = useState(() => gorevler.map((g) => ({ ...g, ucret: tam(g.ucretKurus), gun: String(g.primGunu), yuzde: String(g.primYuzdesi ?? 100) })));
  const [mesgul, setMesgul] = useState(false);
  const degis = (i: number, d: Partial<(typeof l)[number]>) => setL(l.map((x, j) => (j === i ? { ...x, ...d } : x)));
  const kaydet = async (liste: typeof l | null) => {
    setMesgul(true);
    try {
      const g = liste?.map((x): PrimGorevGirdisi => ({ gorev: x.gorev, magazaId: x.gorev === "BOLGE" ? null : x.magazaId, bolge: x.gorev === "BOLGE" ? x.bolge : null, ucretKurus: kurusOku(x.ucret), primGunu: Number(x.gun), primYuzdesi: Number(x.yuzde.replace(",", ".")) })) ?? null;
      yazildi(await window.api["prim:gorev"](veri.yil, veri.ay, personelId, g));
      kapat();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader><DialogTitle>{ad}: görev ve mağaza</DialogTitle><DialogDescription>Yalnız bu ayın primi için geçerlidir, personel kartını değiştirmez. Ay içinde iki yerde çalıştıysa iki satır yazın ve günleri bölün.</DialogDescription></DialogHeader>
        <div className="space-y-2">
          {l.map((g, i) => (
            <div key={i} className="grid grid-cols-[1fr_1.4fr_105px_70px_70px_auto] items-end gap-2 text-xs">
              <label>Görev<Secim deger={g.gorev} degisti={(v) => v && degis(i, { gorev: v as never })} secenekler={GOREVLER.map(([deger, etiket]) => ({ deger, etiket }))} /></label>
              {g.gorev === "BOLGE"
                ? <label>Bölge<Secim deger={g.bolge} degisti={(v) => degis(i, { bolge: v })} yerTutucu="Seçin" secenekler={veri.bolgeler.map((b) => b.bolge)} /></label>
                : <label>Mağaza<Secim deger={g.magazaId ? String(g.magazaId) : null} degisti={(v) => degis(i, { magazaId: v ? Number(v) : null })} bos="Seçilmedi" secenekler={veri.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad }))} /></label>}
              <label>Net ücret (TL)<Input className="h-8 text-right tabular" value={g.ucret} onChange={(e) => degis(i, { ucret: e.target.value })} /></label>
              <label>Prim günü<Input className="h-8 text-right tabular" inputMode="numeric" value={g.gun} onChange={(e) => degis(i, { gun: e.target.value })} /></label>
              <label>Prim %<Input className="h-8 text-right tabular" inputMode="decimal" value={g.yuzde} onChange={(e) => degis(i, { yuzde: e.target.value })} /></label>
              <Button size="sm" variant="ghost" disabled={l.length === 1} onClick={() => setL(l.filter((_, j) => j !== i))}>Sil</Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => setL([...l, { gorev: "SATIS", magazaId: null, bolge: null, ucretKurus: 0, primGunu: 0, primYuzdesi: 100, ucret: l[0]?.ucret ?? "0", gun: "0", yuzde: "100" }])}>Satır ekle</Button>
        </div>
        <DialogFooter>
          {elle && <Button variant="outline" disabled={mesgul} onClick={() => void kaydet(null)}>Bordrodaki göreve dön</Button>}
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul} onClick={() => void kaydet(l)}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

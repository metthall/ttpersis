import { useMemo, useState } from "react";
import { Lock } from "lucide-react";
import type { ColDef } from "ag-grid-community";
import type { BordroDonemi, BordroSatiri } from "../../../../shared/api";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { tl } from "@/lib/bicim";
import { kurustanSayi } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";

type Bakiye = NonNullable<BordroSatiri["sgkDevir"]>["gelen"];
const toplam = (liste: Bakiye) => liste.reduce((t, k) => t + k.kurus, 0);
const para = (k: number) => tl(kurustanSayi(k));
const kaynak = (liste: Bakiye) => liste.map(k =>
  `${String(k.ay).padStart(2, "0")}/${k.yil} · ${para(k.kurus)} TL`).join(" + ");

function satir(s: BordroSatiri) {
  const d = s.sgkDevir;
  return {
    id: s.anahtar, sicil: s.personelId, ad: `${s.ad} ${s.soyad}`, sube: s.subeAdi, kilitli: s.kilitli,
    hata: s.hata ?? (!d ? "Bu bordroda SGK devir bilgisi kayıtlı değil." : ""),
    gelen: d?.ilkSatir ? toplam(d.gelen) : 0,
    kullanilan: d?.kullanilanKurus ?? 0, yeni: d?.yeniKurus ?? 0,
    dolan: d?.suresiDolanKurus ?? 0, kalan: d?.sonSatir ? toplam(d.kalan) : 0,
    gelenAy: d?.ilkSatir ? kaynak(d.gelen) : "", kalanAy: d?.sonSatir ? kaynak(d.kalan) : "",
    ilk: d?.ilkSatir, son: d?.sonSatir,
  };
}
type Satir = ReturnType<typeof satir>;
const alanlar = ["gelen", "kullanilan", "yeni", "dolan", "kalan"] as const;
const tutar = (alan: typeof alanlar[number], baslik: string, ipucu: string): ColDef<Satir> => ({
  field: alan, headerName: baslik, headerTooltip: ipucu, ...SAYI_KOLONU, minWidth: 122, flex: 1,
  cellClass: alan === "kalan" ? "tabular font-semibold" : "tabular",
  filterValueGetter: (p) => (p.data?.hata ? null : (p.data?.[alan] ?? 0) / 100),
  valueFormatter: p => {
    if (p.data?.hata || (alan === "gelen" && !p.data?.ilk) || (alan === "kalan" && !p.data?.son)) return "—";
    return para(p.value as number);
  },
  tooltipValueGetter: p => p.data?.hata || (alan === "gelen" ? p.data?.gelenAy : alan === "kalan" ? p.data?.kalanAy : ipucu),
});
const kolonlar: ColDef<Satir>[] = [
  { field: "sicil", headerName: "Sicil", pinned: "left", width: 78, ...ORTA_KOLON, valueFormatter: p => p.node?.rowPinned ? "" : String(p.value) },
  { field: "ad", headerName: "Ad soyad", pinned: "left", width: 180,
    cellRenderer: (p: { data?: Satir; value?: string; node?: { rowPinned?: string | null } }) => <span className="flex h-full min-w-0 items-center gap-1.5">
      {!p.node?.rowPinned && p.data?.kilitli && <Lock aria-label="Kilitli bordro" className="size-3.5 shrink-0 text-amber-700" />}<span className="truncate" title={p.value}>{p.value}</span>
    </span>,
    tooltipValueGetter: p => p.data?.hata || p.data?.sube, cellClass: p => p.data?.hata ? "text-destructive" : "" },
  tutar("gelen", "Devreden", "Önceki iki aydan gelen bakiye"),
  tutar("kullanilan", "Kullanılan", "Bu ay SGK matrahına eklenen tutar"),
  tutar("yeni", "Yeni devir", "Bu ay devre uygun ödemelerden oluşan tavan aşımı"),
  tutar("dolan", "Süresi dolan", "İkinci ay sonunda kullanılamayan tutar"),
  tutar("kalan", "Kalan", "Sonraki aya aktarılacak bakiye"),
  { field: "kalanAy", headerName: "Kaynak ay ve bakiye", minWidth: 195, flex: 1.7, tooltipField: "kalanAy" },
];

export function SgkDevri({ veri }: { veri: BordroDonemi }) {
  const [hareketli, setHareketli] = useState(false);
  const satirlar = useMemo(() => veri.satirlar.map(satir), [veri]);
  const sutunlar = useMemo<ColDef<Satir>[]>(() => new Set(veri.satirlar.map(s => s.subeId)).size > 1
    ? [...kolonlar, { field: "sube", headerName: "Şube", width: 150, ...LISTE_SUZGEC }] : kolonlar, [veri]);
  const liste = useMemo(() => hareketli ? satirlar.filter(s => s.hata || alanlar.some(a => s[a])) : satirlar,
    [hareketli, satirlar]);
  const alt = useMemo(() => {
    if (!liste.length || liste.every(s => s.hata)) return [];
    const t: Satir = { ...liste[0]!, id: "toplam", ad: "TOPLAM", sube: "", hata: "", ilk: true, son: true, gelenAy: "", kalanAy: "" };
    for (const a of alanlar) t[a] = liste.reduce((v, s) => v + s[a], 0);
    return [t];
  }, [liste]);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Kaynak ayları görmek için devreden veya kalan tutarın üzerine gelin. Tutarlar TL cinsindedir.</span>
        <label className="flex items-center gap-2"><input type="checkbox" checked={hareketli}
          onChange={e => setHareketli(e.target.checked)} />Yalnızca hareket olan satırlar</label>
      </div>
      {satirlar.some(s => s.hata) && <p className="text-sm text-destructive">Hatalı veya devir bilgisi kaydedilmemiş satırlar toplama dahil edilmedi.</p>}
      <VeriTablosu<Satir>
        baslik="SGK Devir Takibi"
        aramaYerTutucu="Sicil, ad soyad, şube ara…"
        rowData={liste}
        columnDefs={sutunlar}
        pinnedBottomRowData={alt}
        getRowId={p => p.data.id}
        tooltipShowDelay={250}
        getRowClass={p => p.node.rowPinned ? "font-semibold bg-muted/60" : undefined}
        overlayNoRowsTemplate={hareketli ? "Bu ay SGK devir hareketi yok" : "Bu ay bordro satırı yok"}
      />
      <p className="text-xs text-muted-foreground">Tanımlar → Ek ödemeler bölümünde SGK devrini seçebilirsiniz.
        {" "}Aynı kişinin birden fazla bordrosu varsa açılış ilk satırda, kapanış son satırda gösterilir.</p>
    </>
  );
}

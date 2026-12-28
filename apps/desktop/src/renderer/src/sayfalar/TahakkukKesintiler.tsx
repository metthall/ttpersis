/**
 * Muhasebe > Tahakkuk & Kesintiler (Faz 10d):
 * Beyanname öncesi şube × personel grubu 18 sütunluk tahakkuk icmali ve kişi bazlı kesinti dökümü.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, Building2, ChevronLeft, ChevronRight, FileSpreadsheet, RefreshCw, Search,
} from "lucide-react";
import type { KesintiSatiri, TahakkukKesintiVerisi, TahakkukSatiri } from "../../../shared/api";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { useCalisma, useGosterim, useTumFirmalarSecimi } from "../calisma";
import { useVeriTazele } from "@/lib/tazele";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DONEM_ANAHTARI = "bordro.donem";
const kurusTl = (k: number | null | undefined) => (k == null ? "" : tl((k / 100).toFixed(2)));

function ilkDonem(): { yil: number; ay: number } {
  try {
    const v = JSON.parse(localStorage.getItem(DONEM_ANAHTARI) ?? "null") as { yil: number; ay: number } | null;
    if (v && v.yil > 2000 && v.ay >= 1 && v.ay <= 12) return v;
  } catch { /* yok */ }
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

const paraKolon = <T,>(field: ColDef<T>["field"], headerName: string, width = 122): ColDef<T> => ({
  field,
  headerName,
  width,
  ...SAYI_KOLONU,
  valueFormatter: (p) => kurusTl(p.value as number),
});

const satirYeri = (s: KesintiSatiri) => ({ sgk: s.subeAdi, kadro: s.lokasyonAdi });

export default function TahakkukKesintiler() {
  const { firma, firmalar, git } = useCalisma();
  const [tumFirmalar, setTumFirmalar] = useTumFirmalarSecimi();
  const [gosterim] = useGosterim();
  const [donem, setDonem] = useState(ilkDonem);
  const [sekme, setSekme] = useState("tahakkuk");
  const [ara, setAra] = useState("");
  const [veri, setVeri] = useState<TahakkukKesintiVerisi | null>(null);

  const etkinFirmaId = tumFirmalar || !firma ? null : firma.id;

  const yukle = useCallback(async () => {
    if (!firmalar.length) return;
    setVeri(await window.api["muhasebe:tahakkuk"](etkinFirmaId, donem.yil, donem.ay));
  }, [etkinFirmaId, donem, firmalar.length]);

  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  const ayDegistir = (delta: number) => {
    setDonem((d) => {
      const m = d.yil * 12 + d.ay - 1 + delta;
      return { yil: Math.floor(m / 12), ay: (m % 12) + 1 };
    });
  };

  const excelIndir = async () => {
    try {
      const yol = await window.api["muhasebe:aylikExcel"](etkinFirmaId, donem.yil, donem.ay);
      if (yol) toast.success("Aylık kapanış paketi Excel olarak kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const tahakkukKolonlari = useMemo<ColDef<TahakkukSatiri>[]>(() => [
    ...(etkinFirmaId === null ? [{ field: "firmaKod" as const, headerName: "Firma", width: 92, pinned: "left" as const, ...LISTE_SUZGEC }] : []),
    { field: "subeAdi", headerName: "Şube", minWidth: 160, flex: 1, pinned: "left", ...LISTE_SUZGEC },
    { field: "grup", headerName: "Grup", width: 105, pinned: "left", ...ORTA_KOLON, ...LISTE_SUZGEC },
    { field: "kisiSayisi", headerName: "Kişi", width: 72, ...SAYI_KOLONU },
    paraKolon("aylikBrutKurus", "Aylık Brüt"),
    paraKolon("fazlaMesaiBrutKurus", "Fazla Mesai"),
    paraKolon("sairOdemeBrutKurus", "Sair Ödeme"),
    paraKolon("isverenSgkKurus", "İşv. SGK"),
    paraKolon("isverenIstisnaKurus", "SGK İstisna"),
    paraKolon("netIsverenSgkKurus", "Net İşv. SGK"),
    paraKolon("isverenIssizlikKurus", "İşv. İşsizlik"),
    paraKolon("odenecekGvKurus", "Ödenecek GV"),
    paraKolon("damgaKurus", "Damga Vergisi"),
    paraKolon("netOdenecekKurus", "Ödenecek Net"),
    paraKolon("netSgkPrimiKurus", "Net SGK Primi"),
    paraKolon("sgkMatrahiKurus", "SGK Matrahı"),
    paraKolon("gvMatrahiKurus", "GV Matrahı"),
    paraKolon("besKurus", "BES", 105),
    paraKolon("isverenMaliyetiKurus", "İşveren Maliyeti", 135),
  ], [etkinFirmaId]);

  const kesintiKolonlari = useMemo<ColDef<KesintiSatiri>[]>(() => [
    ...(etkinFirmaId === null ? [{ field: "firmaKod" as const, headerName: "Firma", width: 92, ...LISTE_SUZGEC }] : []),
    { field: "sicilNo", headerName: "Sicil", width: 85, ...ORTA_KOLON },
    { field: "adSoyad", headerName: "Ad Soyad", minWidth: 170, flex: 1 },
    { field: "grup", headerName: "Grup", width: 100, ...ORTA_KOLON, ...LISTE_SUZGEC },
    { field: "subeAdi", headerName: "SGK şube", minWidth: 140, flex: 1, ...LISTE_SUZGEC, ...(gosterim === "sgk" ? { sort: "asc" as const, sortIndex: 1 } : {}) },
    { field: "lokasyonAdi", headerName: "Kadro lokasyon", minWidth: 130, flex: 1, ...LISTE_SUZGEC, ...(gosterim === "kadro" ? { sort: "asc" as const, sortIndex: 1 } : {}) },
    { field: "departman", headerName: "Departman", width: 130, ...LISTE_SUZGEC },
    paraKolon("avansKurus", "Avans", 110),
    paraKolon("besKurus", "BES", 110),
    paraKolon("nafakaKurus", "Nafaka", 110),
    paraKolon("hacizKurus", "Haciz", 110),
    paraKolon("digerKesintiKurus", "Diğer", 110),
    paraKolon("toplamKesintiKurus", "Toplam Kesinti", 130),
  ], [etkinFirmaId, gosterim]);

  const { gecer, secici } = useYerSuzgeci(useMemo(() => (veri?.kesintiler ?? []).map(satirYeri), [veri]));
  const suzulenKesintiler = useMemo(() => {
    const liste = (veri?.kesintiler ?? []).filter((s) => gecer(satirYeri(s)));
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    if (!q) return liste;
    return liste.filter((k) =>
      k.adSoyad.toLocaleLowerCase("tr-TR").includes(q)
      || k.sicilNo.toLocaleLowerCase("tr-TR").includes(q)
      || k.subeAdi.toLocaleLowerCase("tr-TR").includes(q)
      || k.lokasyonAdi.toLocaleLowerCase("tr-TR").includes(q));
  }, [veri, ara, gecer]);

  const varsayilan = useMemo<ColDef>(() => ({ sortable: true, resizable: true }), []);

  if (!firmalar.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Önce bir firma ekleyin. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firmalar</Button>
      </div>
    );
  }

  const top = veri?.tahakkukToplam;
  const kTop = veri?.kesintiToplam;

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Tahakkuk &amp; Kesintiler</h1>
          <p className="text-xs text-muted-foreground">
            Beyanname öncesi Şube × Grup 18 sütunluk tahakkuk icmali ve kişi bazlı bordro kesintileri
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={etkinFirmaId === null ? "default" : "outline"}
            onClick={() => setTumFirmalar((v) => !v)}
            disabled={!firma}
            title="Seçili firma ile tüm firmalar arasında geçiş"
          >
            <Building2 className="size-4" />
            {etkinFirmaId === null ? "Tüm Firmalar" : firma?.kod}
          </Button>
          <div className="flex items-center rounded-md border">
            <Button size="icon-sm" variant="ghost" onClick={() => ayDegistir(-1)}><ChevronLeft /></Button>
            <span className="min-w-28 text-center text-sm font-medium">{AYLAR[donem.ay - 1]} {donem.yil}</span>
            <Button size="icon-sm" variant="ghost" onClick={() => ayDegistir(1)}><ChevronRight /></Button>
          </div>
          <Button size="sm" variant="outline" onClick={() => void yukle()}><RefreshCw className="size-4" /> Yenile</Button>
          <Button size="sm" onClick={() => void excelIndir()}><FileSpreadsheet className="size-4" /> Aylık Paket Excel</Button>
        </div>
      </div>

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">İşveren Maliyeti</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? kurusTl(top.isverenMaliyetiKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">{top?.kisiSayisi ?? 0} kişi</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Ödenecek Net Ücret</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? kurusTl(top.netOdenecekKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">Kesinti sonrası net</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Net SGK Primi</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? kurusTl(top.netSgkPrimiKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">İstisna: {top ? kurusTl(top.isverenIstisnaKurus) : "—"} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Ödenecek Vergi</div>
          <div className="mt-0.5 text-lg font-bold tabular">
            {top ? kurusTl(top.odenecekGvKurus + top.damgaKurus) : "—"} TL
          </div>
          <div className="text-[11px] text-muted-foreground">
            GV {top ? kurusTl(top.odenecekGvKurus) : "—"} · DV {top ? kurusTl(top.damgaKurus) : "—"}
          </div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Toplam Kesintiler</div>
          <div className="mt-0.5 text-lg font-bold tabular">{kTop ? kurusTl(kTop.toplamKesintiKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">{veri?.kesintiler.length ?? 0} kesintili personel</div>
        </div>
      </div>

      {!!veri?.uyarilar.length && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>{veri.uyarilar.join(" · ")}</div>
        </div>
      )}

      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="tahakkuk">Tahakkuk İcmali ({veri?.tahakkuk.length ?? 0})</TabsTrigger>
            <TabsTrigger value="kesintiler">Kesintiler Listesi ({veri?.kesintiler.length ?? 0})</TabsTrigger>
          </TabsList>
          {sekme === "kesintiler" && (
            <div className="flex items-center gap-2">{secici}<AramaIkonu yerTutucu="Personel, sicil, şube ara…" deger={ara} degisti={setAra} /></div>
          )}
        </div>

        <TabsContent value="tahakkuk" className="mt-2 flex min-h-0 flex-1 flex-col">
          <VeriTablosu<TahakkukSatiri>
            baslik={`Tahakkuk İcmali — ${AYLAR[donem.ay - 1]} ${donem.yil}`}
            aramaYerTutucu="Firma, şube, grup ara…"
            rowData={veri?.tahakkuk ?? []}
            columnDefs={tahakkukKolonlari}
            defaultColDef={varsayilan}
            pinnedBottomRowData={top && veri?.tahakkuk.length ? [top] : []}
            getRowClass={(p) => (p.node.rowPinned ? "font-semibold bg-muted/60" : undefined)}
            getRowId={(p) => p.data.firmaId === 0 ? "toplam" : `${p.data.firmaId}-${p.data.subeId}-${p.data.grup}`}
            overlayNoRowsTemplate="Bu dönemde bordro satırı yok"
          />
        </TabsContent>

        <TabsContent value="kesintiler" className="mt-2 flex min-h-0 flex-1 flex-col">
          <VeriTablosu<KesintiSatiri>
            baslik={`Kesintiler Listesi — ${AYLAR[donem.ay - 1]} ${donem.yil}`}
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Personel, sicil, şube ara…"
            rowData={suzulenKesintiler}
            columnDefs={kesintiKolonlari}
            defaultColDef={varsayilan}
            pinnedBottomRowData={kTop && suzulenKesintiler.length ? [{
              firmaId: 0, firmaKod: "", personelId: 0, sicilNo: "", adSoyad: "Toplam",
              grup: "", subeAdi: "", lokasyonAdi: "", departman: "",
              ...Object.fromEntries((Object.keys(kTop) as Array<keyof typeof kTop>).map((a) => [a, suzulenKesintiler.reduce((t, s) => t + s[a], 0)])) as typeof kTop,
            }] : []}
            getRowClass={(p) => (p.node.rowPinned ? "font-semibold bg-muted/60" : undefined)}
            getRowId={(p) => p.data.firmaId === 0 ? "toplam" : `${p.data.firmaId}-${p.data.personelId}`}
            overlayNoRowsTemplate="Bu dönemde kesinti kaydı yok"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

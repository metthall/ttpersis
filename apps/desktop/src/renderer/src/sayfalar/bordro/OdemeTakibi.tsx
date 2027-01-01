/**
 * İkinci ödeme takibi: 1. ödeme (ay sonu) sabitlenir, 2. ödeme = bordro son neti − 1. ödeme.
 * Eksi farkta kişi bazında 196 avans ya da ek ödemeyle tamamlama seçilir.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { AlertTriangle, FileSpreadsheet, Lock, LockOpen, SlidersHorizontal, Undo2 } from "lucide-react";
import type { BankaOdemeTuru, OdemeAyi, OdemeSatiri, OdemeSirasi } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { hataMesaji, tl } from "@/lib/bicim";
import { ORTA_KOLON } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useVeriTazele } from "@/lib/tazele";

const kurusMetni = (k: number) => tl((k / 100).toFixed(2));
const sonrakiAy = (yil: number, ay: number) => (ay === 12 ? `${yil + 1}-01` : `${yil}-${String(ay + 1).padStart(2, "0")}`);

function KalemPenceresi({
  satir, firmaId, yil, ay, kapat, degisti,
}: {
  satir: OdemeSatiri; firmaId: number; yil: number; ay: number; kapat: () => void; degisti: () => Promise<void>;
}) {
  const [mesgul, setMesgul] = useState(false);
  const guncelle = async (kalemAdi: string, sira: OdemeSirasi) => {
    setMesgul(true);
    try {
      await window.api["odeme:kalemSirasi"](firmaId, yil, ay, satir.personelId, kalemAdi, sira);
      await degisti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-lg" data-odeme-kalem>
        <DialogHeader>
          <DialogTitle>{satir.ad} · ödeme zamanı</DialogTitle>
          <DialogDescription>Bu aydaki ek ödemelerin 1. ödemede (ay sonu) mi yoksa 2. ödemede (sonraki ay) mi verileceğini seçin.</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 overflow-auto rounded-md border">
          <table className="w-full text-xs">
            <thead className="bg-muted/80 text-left">
              <tr className="border-b">
                <th className="px-3 py-1.5 font-medium">Kalem</th>
                <th className="px-3 py-1.5 text-right font-medium">Net tutar</th>
                <th className="px-3 py-1.5 font-medium">Ödeme</th>
              </tr>
            </thead>
            <tbody>
              {satir.kalemler.map((k) => (
                <tr key={k.ad} className="border-b last:border-0">
                  <td className="px-3 py-1.5 font-medium">
                    {k.ad}
                    {k.degisti && <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">Değiştirildi</span>}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{kurusMetni(k.netKurus)}</td>
                  <td className="px-3 py-1.5">
                    <div className="flex gap-1">
                      {([1, 2] as const).map((s) => (
                        <Button
                          key={s} size="sm" variant={k.sira === s ? "default" : "outline"} className="h-6 px-2 text-xs"
                          disabled={mesgul} onClick={() => void guncelle(k.ad, s)}
                        >
                          {s}. Ödeme
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
              {!satir.kalemler.length && (
                <tr><td colSpan={3} className="px-3 py-4 text-center text-muted-foreground">Bu ayda ek ödeme / fazla mesai kalemi yok.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <Button onClick={kapat}>Kapat</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EksiCozPenceresi({
  satir, firmaId, yil, ay, netKalemler, kapat, cozuldu,
}: {
  satir: OdemeSatiri; firmaId: number; yil: number; ay: number; netKalemler: string[]; kapat: () => void; cozuldu: () => Promise<void>;
}) {
  const [tur, setTur] = useState<"AVANS" | "TAMAMLA">("AVANS");
  const [kesintiDonemi, setKesintiDonemi] = useState(sonrakiAy(yil, ay));
  const [kalem, setKalem] = useState(netKalemler.includes("EK ÖDEME") ? "EK ÖDEME" : (netKalemler[0] ?? "EK ÖDEME"));
  const [mesgul, setMesgul] = useState(false);

  const gonder = async () => {
    setMesgul(true);
    try {
      await window.api["odeme:eksiCoz"](firmaId, yil, ay, tur === "AVANS"
        ? { personelId: satir.personelId, tur: "AVANS", kesintiDonemi }
        : { personelId: satir.personelId, tur: "TAMAMLA", kalem });
      toast.success(tur === "AVANS" ? "196 avans kaydı oluşturuldu" : "Ek ödeme ile fark tamamlandı");
      await cozuldu();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md" data-odeme-eksi>
        <DialogHeader>
          <DialogTitle>{satir.ad} · eksi fark çözümü</DialogTitle>
          <DialogDescription>
            1. ödemede {kurusMetni(satir.birinciKurus ?? 0)} ödendi; bordronun son neti {kurusMetni(satir.sonNetKurus)}.
            {" "}Fark: <span className="font-semibold text-red-700 dark:text-red-400">{kurusMetni(satir.ikinciKurus)}</span>.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant={tur === "AVANS" ? "default" : "outline"} onClick={() => setTur("AVANS")}>196 Avans hesabına al</Button>
            <Button type="button" variant={tur === "TAMAMLA" ? "default" : "outline"} onClick={() => setTur("TAMAMLA")}>Ek ödemeyle tamamla</Button>
          </div>
          {tur === "AVANS" ? (
            <div className="grid gap-1">
              <Label htmlFor="avans-ay" className="text-xs">Kesinti ayı (YYYY-AA)</Label>
              <Input id="avans-ay" type="month" className="h-8" value={kesintiDonemi} onChange={(e) => setKesintiDonemi(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Seçilen ayın bordrosunda AVANS KESİNTİSİ olarak düşülür; muhasebede 196 hesabına gider.</p>
            </div>
          ) : (
            <div className="grid gap-1">
              <Label className="text-xs">Net ödeme kalemi</Label>
              <Secim deger={kalem} degisti={(v) => v && setKalem(v)} secenekler={netKalemler} />
              <p className="text-[11px] text-muted-foreground">Bordronun son neti 1. ödemeye ulaşana kadar bu kalem artırılıp bordro yeniden hesaplanır (işveren maliyeti artar).</p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul} onClick={() => void gonder()}>Uygula</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface Props {
  firmaId: number;
  yil: number;
  ay: number;
  donemEtiketi: string;
  saltOkunur: boolean;
  bordroYenile: () => Promise<void>;
  kilitliKisiler?: number[];
}

export function OdemeTakibi({ firmaId, yil, ay, donemEtiketi, saltOkunur, bordroYenile, kilitliKisiler = [] }: Props) {
  const [veri, setVeri] = useState<OdemeAyi | null>(null);
  const [ara, setAra] = useState("");
  const [secili, setSecili] = useState<number[]>([]);
  const [kalemSatir, setKalemSatir] = useState<OdemeSatiri | null>(null);
  const [eksiSatir, setEksiSatir] = useState<OdemeSatiri | null>(null);
  const [sabitleOnay, setSabitleOnay] = useState(false);

  const yukle = useCallback(async () => {
    setVeri(await window.api["odeme:ay"](firmaId, yil, ay));
  }, [firmaId, yil, ay]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const hepsiYenile = useCallback(async () => {
    await Promise.all([yukle(), bordroYenile()]);
  }, [yukle, bordroYenile]);

  const kilitli = veri?.bordroKilitli ?? false;
  const duzenlenebilir = !saltOkunur && !kilitli;
  const satirlar = veri?.satirlar ?? [];

  const sabitleHedefi = useMemo(() => {
    if (secili.length) {
      const s = new Set(secili);
      return satirlar.filter((x) => s.has(x.personelId) && x.birinciKurus === null);
    }
    return satirlar.filter((x) => x.birinciKurus === null);
  }, [satirlar, secili]);

  const acHedefi = useMemo(() => {
    const s = new Set(secili);
    return satirlar.filter((x) => s.has(x.personelId) && x.birinciKurus !== null);
  }, [satirlar, secili]);

  const sabitle = async () => {
    if (!sabitleHedefi.length) return;
    try {
      const r = await window.api["odeme:birinciSabitle"](firmaId, yil, ay, sabitleHedefi.map((s) => ({ personelId: s.personelId })));
      toast.success(`${r.sabitlenen} kişinin 1. ödemesi sabitlendi (${kurusMetni(r.toplamKurus)})`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const kilidiAc = async () => {
    if (!acHedefi.length) return;
    try {
      const r = await window.api["odeme:birinciAc"](firmaId, yil, ay, acHedefi.map((s) => s.personelId));
      toast.success(`${r.acilan} kişinin 1. ödeme kilidi açıldı`);
      await hepsiYenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const bankaExcel = async (odeme: BankaOdemeTuru) => {
    try {
      const rapor = await window.api["rapor:getir"](firmaId, { tur: "banka", yil, ay, odeme });
      const yol = await window.api["rapor:excel"](firmaId, rapor);
      if (yol) toast.success("Banka listesi Excel'e kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const kolonlar = useMemo<ColDef<OdemeSatiri>[]>(() => [
    { headerName: "Sicil", field: "sicil", width: 68, pinned: "left", ...ORTA_KOLON },
    { headerName: "Ad soyad", field: "ad", width: 170, pinned: "left",
      cellRenderer: (p: { data?: OdemeSatiri; value?: string; node?: { rowPinned?: string | null } }) => <span className="flex h-full min-w-0 items-center gap-1.5">
        {!p.node?.rowPinned && p.data && kilitliKisiler.includes(p.data.personelId) && <Lock aria-label="Kilitli bordro" className="size-3.5 shrink-0 text-amber-700" />}<span className="truncate" title={p.value}>{p.value}</span>
      </span> },
    { headerName: "Şube", field: "subeAdi", width: 140, ...LISTE_SUZGEC },
    { headerName: "Bordro net", field: "sonNetKurus", width: 112, type: "rightAligned", cellClass: "tabular ag-right-aligned-cell", valueFormatter: (p) => kurusMetni(p.value as number) },
    {
      headerName: "2. ödeme kalemleri", flex: 1, minWidth: 210, sortable: false,
      cellRenderer: (p: { data: OdemeSatiri }) => {
        const s = p.data;
        const ozet = s.kalemler.filter((k) => k.sira === 2).map((k) => `${k.ad} (${kurusMetni(k.netKurus)})`).join(", ");
        return (
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs">{ozet || "—"}</span>
            {s.istisnaSayisi > 0 && (
              <span className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {s.istisnaSayisi} istisna
              </span>
            )}
            {duzenlenebilir && s.birinciKurus === null && s.kalemler.length > 0 && (
              <button type="button" title="Ödeme zamanını değiştir" className="ml-auto shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setKalemSatir(s)}>
                <SlidersHorizontal className="size-3.5" />
              </button>
            )}
          </div>
        );
      },
    },
    {
      headerName: "1. Ödeme", width: 132, pinned: "right", type: "rightAligned", cellClass: "tabular ag-right-aligned-cell",
      valueGetter: (p) => p.data!.birinciKurus ?? p.data!.onerilenBirinciKurus,
      cellRenderer: (p: { data: OdemeSatiri; value: number }) => {
        const s = p.data;
        return (
          <span className={cn(s.birinciKurus !== null ? "font-semibold" : "text-muted-foreground")} title={s.birinciKurus !== null ? `Sabitlendi (${s.birinciKullanici})` : "Önerilen (henüz sabitlenmedi)"}>
            {kurusMetni(p.value)}{s.birinciKurus === null ? " *" : ""}
          </span>
        );
      },
    },
    {
      headerName: "2. Ödeme", field: "ikinciKurus", width: 118, pinned: "right", type: "rightAligned",
      valueFormatter: (p) => kurusMetni(p.value as number),
      cellClass: (p) => cn("tabular ag-right-aligned-cell font-semibold",
        (p.value as number) < 0 ? "text-red-700 dark:text-red-400" : (p.value as number) > 0 ? "text-emerald-700 dark:text-emerald-400" : ""),
    },
    {
      headerName: "Durum / Karar", width: 190, pinned: "right", sortable: false,
      cellRenderer: (p: { data: OdemeSatiri }) => {
        const s = p.data;
        if (s.cozulmemisEksi) {
          return (
            <div className="flex items-center gap-1.5">
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">Eksi fark</span>
              {duzenlenebilir && <Button size="sm" variant="outline" className="h-6 px-2" onClick={() => setEksiSatir(s)}>Çöz</Button>}
            </div>
          );
        }
        if (s.eksiKarar) {
          const metin = s.eksiKarar.tur === "AVANS"
            ? `196 Avans (${s.eksiKarar.avansKesintiDonemi ?? ""})`
            : `Tamamlandı (${s.eksiKarar.tamamlaKalem ?? ""})`;
          return (
            <div className="flex items-center gap-1">
              <span className={cn("truncate rounded px-1.5 py-0.5 text-[10px] font-semibold",
                s.eksiKarar.guncel ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300")}>
                {metin}
              </span>
              {duzenlenebilir && (
                <button
                  type="button" title="Kararı geri al" className="text-muted-foreground hover:text-destructive"
                  onClick={() => void window.api["odeme:eksiGeriAl"](firmaId, yil, ay, [s.personelId]).then(hepsiYenile, (e) => toast.error(hataMesaji(e)))}
                >
                  <Undo2 className="size-3.5" />
                </button>
              )}
            </div>
          );
        }
        return <span className="text-xs text-muted-foreground">{s.birinciKurus !== null ? "Sabit" : "Bekliyor"}</span>;
      },
    },
  ], [duzenlenebilir, firmaId, yil, ay, hepsiYenile, kilitliKisiler]);

  const toplamNet = satirlar.reduce((t, s) => t + s.sonNetKurus, 0);
  const toplamBirinci = satirlar.reduce((t, s) => t + (s.birinciKurus ?? s.onerilenBirinciKurus), 0);
  const toplamIkinci = satirlar.reduce((t, s) => t + s.ikinciKurus, 0);
  const sabitSayisi = satirlar.filter((s) => s.birinciKurus !== null).length;
  const eksiSayisi = satirlar.filter((s) => s.cozulmemisEksi).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <AramaIkonu yerTutucu="Ad, sicil, şube ara…" deger={ara} degisti={setAra} />
        <div className="flex-1" />
        <Button size="sm" variant="outline" disabled={!satirlar.length} onClick={() => void bankaExcel("BIRINCI")}>
          <FileSpreadsheet /> 1. Ödeme Excel
        </Button>
        <Button size="sm" variant="outline" disabled={!satirlar.length} onClick={() => void bankaExcel("IKINCI")}>
          <FileSpreadsheet /> 2. Ödeme Excel
        </Button>
        {duzenlenebilir && (
          <>
            <Button size="sm" variant="outline" disabled={!acHedefi.length} onClick={() => void kilidiAc()}>
              <LockOpen /> 1. Ödeme kilidini aç ({acHedefi.length})
            </Button>
            <Button size="sm" disabled={!sabitleHedefi.length} onClick={() => setSabitleOnay(true)}>
              <Lock /> 1. Ödemeyi sabitle ({sabitleHedefi.length})
            </Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>{satirlar.length} kişi · bordro neti {kurusMetni(toplamNet)} · 1. ödeme {kurusMetni(toplamBirinci)} ({sabitSayisi} sabit) · 2. ödeme {kurusMetni(toplamIkinci)}</span>
        {eksiSayisi > 0 && (
          <span className="flex items-center gap-1 font-medium text-red-700 dark:text-red-400">
            <AlertTriangle className="size-3.5" /> {eksiSayisi} kişide eksi fark var (çözülmeden bordro kilitlenmez)
          </span>
        )}
      </div>

      <VeriTablosu<OdemeSatiri>
        baslik={`Ödeme Takibi — ${donemEtiketi}`}
        arama={ara}
        aramaDegisti={setAra}
        aramaGizle
        aramaYerTutucu="Ad, sicil, şube ara…"
        kapsayiciOzellik={{ "data-odeme-takibi": "" }}
        rowData={satirlar}
        columnDefs={kolonlar}
        defaultColDef={{ sortable: true, resizable: true }}
        getRowId={(p) => String(p.data.personelId)}
        rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false }}
        selectionColumnDef={{ pinned: "left", width: 40 }}
        onSelectionChanged={(e) => setSecili(e.api.getSelectedRows().map((r) => r.personelId))}
        overlayNoRowsTemplate="Bu ayda bordro satırı yok"
      />

      {kalemSatir && (
        <KalemPenceresi
          satir={kalemSatir} firmaId={firmaId} yil={yil} ay={ay}
          kapat={() => setKalemSatir(null)} degisti={yukle}
        />
      )}
      {eksiSatir && veri && (
        <EksiCozPenceresi
          satir={eksiSatir} firmaId={firmaId} yil={yil} ay={ay} netKalemler={veri.netOdemeKalemleri}
          kapat={() => setEksiSatir(null)} cozuldu={hepsiYenile}
        />
      )}
      <Onay
        acik={sabitleOnay}
        kapat={() => setSabitleOnay(false)}
        baslik={`${donemEtiketi} · 1. ödemeyi sabitle`}
        aciklama={`${sabitleHedefi.length} personelin 1. ödemesi (toplam ${kurusMetni(sabitleHedefi.reduce((t, s) => t + s.onerilenBirinciKurus, 0))}) sabitlenecek. Sonradan eklenen mesai veya kesinti farkları 2. ödemeye yansır.`}
        onayMetni="Sabitle"
        onayla={sabitle}
      />
    </div>
  );
}

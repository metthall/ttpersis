/** İkramiye / Merkez – Depo: gerçek bordro motoruyla işveren maliyeti, ay kıyası, kırılımlar ve sunum çıktısı. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Calculator, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import type { ColDef } from "ag-grid-community";
import type { PrimCalismasi, PrimKirilimSatiri, PrimMaliyetAnalizi, PrimMaliyetSatiri } from "@bordro/db/prim-calisma";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin } from "@/lib/dogrulama";
import { AY_ADI } from "@/lib/donem";
import { SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { BilgiSeridi, DurumRozeti } from "../../yanhaklar/YanHaklarOrtak";
import { Bos, Kart } from "../ortak";

function KirilimTablosu({ baslik, satirlar }: { baslik: string; satirlar: PrimKirilimSatiri[] }) {
  return (
    <Kart baslik={baslik}>
      <div className="max-h-64 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted text-muted-foreground">
            <tr>
              <th className="px-3 py-1.5 text-left font-medium">Grup</th>
              <th className="px-2 py-1.5 text-right font-medium">Kişi</th>
              <th className="px-2 py-1.5 text-right font-medium">Net (₺)</th>
              <th className="px-2 py-1.5 text-right font-medium">Ortanca (₺)</th>
              <th className="px-2 py-1.5 text-right font-medium">Pay</th>
              <th className="px-3 py-1.5 text-right font-medium">İşv. Maliyeti (₺)</th>
              <th className="px-2 py-1.5 text-right font-medium">Çarpan</th>
            </tr>
          </thead>
          <tbody>
            {satirlar.map((s) => (
              <tr key={s.anahtar} className="border-t">
                <td className="px-3 py-1.5 font-medium">{s.ad}</td>
                <td className="px-2 py-1.5 text-right tabular">{s.kisiSayisi}</td>
                <td className="px-2 py-1.5 text-right tabular">{kurustanMetin(s.netKurus)}</td>
                <td className="px-2 py-1.5 text-right tabular text-muted-foreground">{kurustanMetin(s.ortancaNetKurus)}</td>
                <td className="px-2 py-1.5 text-right tabular">%{s.payYuzde.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}</td>
                <td className="px-3 py-1.5 text-right tabular font-medium">{kurustanMetin(s.isverenMaliyetFarkKurus ?? 0)}</td>
                <td className="px-2 py-1.5 text-right tabular text-muted-foreground">
                  {s.maliyetCarpani != null ? `${s.maliyetCarpani.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}x` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Kart>
  );
}

export function MaliyetSekmesi({ c }: { c: PrimCalismasi }) {
  const sonrakiAy = useMemo(() => {
    const t = new Date(c.yil, c.ay, 1);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`;
  }, [c.yil, c.ay]);

  const [kiyasDonem, setKiyasDonem] = useState(sonrakiAy);
  const kiyasDonemRef = useRef(kiyasDonem);
  kiyasDonemRef.current = kiyasDonem;
  const [kiyasAktif, setKiyasAktif] = useState(false);
  const [analiz, setAnaliz] = useState<PrimMaliyetAnalizi | null>(null);
  const [hata, setHata] = useState("");
  const [yukleniyor, setYukleniyor] = useState(false);
  const [ciktiMesgul, setCiktiMesgul] = useState(false);

  useEffect(() => {
    setKiyasDonem(sonrakiAy);
    setAnaliz(null);
    setHata("");
    setKiyasAktif(false);
  }, [c.id, sonrakiAy]);

  const hesapla = useCallback(async (ayKiyasli: boolean) => {
    setYukleniyor(true);
    setHata("");
    try {
      const [y, a] = kiyasDonemRef.current.split("-").map(Number) as [number, number];
      const r = await window.api["prim:calismaMaliyet"](c.id, ayKiyasli ? { yil: y, ay: a } : null);
      setAnaliz(r);
      setKiyasAktif(ayKiyasli);
    } catch (e) {
      const m = hataMesaji(e);
      setHata(m);
      toast.error(m);
    } finally {
      setYukleniyor(false);
    }
  }, [c.id]);

  useEffect(() => {
    if (c.kisiSayisi && c.toplamKurus > 0) void hesapla(false);
  }, [c.id, c.kisiSayisi, c.toplamKurus, hesapla]);

  const indir = async (bicim: "xlsx" | "pdf") => {
    setCiktiMesgul(true);
    try {
      const s = await window.api["prim:calismaCikti"](c.id, bicim, { maliyetDahil: true });
      if (s) toast.success(`Yönetim sunumu (${bicim.toUpperCase()}) indirildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setCiktiMesgul(false);
    }
  };

  const kolonlar = useMemo<ColDef<PrimMaliyetSatiri>[]>(() => [
    { field: "ad", headerName: "Personel", width: 170, pinned: "left" },
    { field: "firmaKod", headerName: "Firma", width: 80 },
    { field: "birim", headerName: "Birim", width: 95 },
    { field: "lokasyon", headerName: "Lokasyon", width: 150 },
    { field: "kademeKod", headerName: "Kademe", width: 85 },
    { field: "netKurus", headerName: "Net (₺)", width: 110, ...SAYI_KOLONU, valueFormatter: (p) => kurustanMetin(p.value) },
    { field: "brutFarkKurus", headerName: "Brüt Fark (₺)", width: 115, ...SAYI_KOLONU, valueFormatter: (p) => kurustanMetin(p.value) },
    { field: "gelirVergisiFarkKurus", headerName: "GV Fark (₺)", width: 105, ...SAYI_KOLONU, valueFormatter: (p) => kurustanMetin(p.value) },
    { field: "isverenSgkFarkKurus", headerName: "İşv. SGK (₺)", width: 110, ...SAYI_KOLONU, valueFormatter: (p) => kurustanMetin(p.value) },
    { field: "isverenMaliyetFarkKurus", headerName: "İşv. Maliyeti (₺)", width: 125, pinned: "right", ...SAYI_KOLONU, valueFormatter: (p) => kurustanMetin(p.value) },
    { field: "maliyetCarpani", headerName: "Çarpan", width: 80, ...SAYI_KOLONU, valueFormatter: (p) => (p.value != null ? `${Number(p.value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x` : "—") },
    {
      headerName: "GV Dilim", width: 100,
      valueGetter: (p) => (p.data ? (p.data.gvDilimSonra > p.data.gvDilimOnce ? `%${p.data.gvDilimOnce}→%${p.data.gvDilimSonra}` : `%${p.data.gvDilimOnce}`) : ""),
      cellRenderer: (p: { value: string; data?: PrimMaliyetSatiri }) =>
        p.data && p.data.gvDilimSonra > p.data.gvDilimOnce ? <DurumRozeti ton="uyari">{p.value}</DurumRozeti> : <span>{p.value}</span>,
    },
    {
      field: "sgkTavanAsti", headerName: "SGK Tavan", width: 115,
      cellRenderer: (p: { value: boolean; data?: PrimMaliyetSatiri }) =>
        p.value ? <DurumRozeti ton="tehlike">Aştı{p.data?.sgkDevirArtisKurus ? ` (+${kurustanMetin(p.data.sgkDevirArtisKurus)})` : ""}</DurumRozeti> : null,
    },
  ], []);

  if (!c.kisiSayisi || !c.toplamKurus) {
    return <Kart><Bos>Maliyet analizi için çalışmada tutarı olan en az bir kişi bulunmalıdır.</Bos></Kart>;
  }

  const ozet = analiz?.ozet;
  const kiyas = analiz?.kiyas;
  const maliyetFark = ozet && kiyas ? kiyas.toplamIsverenMaliyetFarkKurus - ozet.toplamIsverenMaliyetFarkKurus : null;

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto pb-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="mk-ay" className="text-xs">Farklı ayla kıyasla (ör. Aralık vs Ocak)</Label>
            <Input id="mk-ay" type="month" className="h-8 w-40" value={kiyasDonem} onChange={(e) => setKiyasDonem(e.target.value)} />
          </div>
          <Button size="sm" variant="outline" className="h-8" disabled={yukleniyor} onClick={() => void hesapla(true)}>
            <Calculator className="size-3.5" /> {kiyasAktif ? "Kıyası yenile" : "Bu ayla kıyasla"}
          </Button>
          <Button size="sm" variant="ghost" className="h-8" disabled={yukleniyor} onClick={() => void hesapla(false)}>
            Yeniden hesapla
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="h-8" disabled={ciktiMesgul} onClick={() => void indir("xlsx")}>
            <FileSpreadsheet className="size-3.5" /> Sunum Excel
          </Button>
          <Button size="sm" className="h-8" disabled={ciktiMesgul} onClick={() => void indir("pdf")}>
            <FileText className="size-3.5" /> Sunum PDF
          </Button>
        </div>
      </div>

      {hata && (
        <Kart>
          <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs text-destructive">
            <span>{hata}</span>
            <Button size="sm" variant="outline" onClick={() => void hesapla(kiyasAktif)}>Yeniden dene</Button>
          </div>
        </Kart>
      )}
      {yukleniyor && !analiz && !hata && <Kart><Bos>Gerçek bordro motoruyla hesaplanıyor…</Bos></Kart>}

      {analiz && ozet && (
        <>
          {!!analiz.uyarilar.length && <BilgiSeridi>{analiz.uyarilar.join(" · ")}</BilgiSeridi>}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
            {[
              ["Net Dağıtılan", `${kurustanMetin(ozet.toplamNetKurus)} ₺`, `${ozet.kisiSayisi} kişi`],
              ["Brüt Karşılık", `${kurustanMetin(ozet.toplamBrutFarkKurus)} ₺`, `GV: ${kurustanMetin(ozet.toplamGelirVergisiFarkKurus)} ₺`],
              ["İşveren SGK+İşs.", `${kurustanMetin(ozet.toplamIsverenSgkFarkKurus + ozet.toplamIsverenIssizlikFarkKurus)} ₺`, `İstisna: -${kurustanMetin(ozet.toplamIsverenIstisnaFarkKurus)} ₺`],
              ["Gerçek Maliyet", `${kurustanMetin(ozet.toplamIsverenMaliyetFarkKurus)} ₺`, `${AY_ADI[ozet.ay - 1]} ${ozet.yil}`],
              ["Maliyet Çarpanı", ozet.maliyetCarpani != null ? `${ozet.maliyetCarpani.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}x` : "—", "Net 1 ₺ → şirket maliyeti"],
              ["Risk Uyarıları", `${ozet.gvDilimAtlayanSayisi} dilim · ${ozet.sgkTavanAsanSayisi} tavan`, ozet.toplamSgkDevirArtisKurus > 0 ? `Devir: ${kurustanMetin(ozet.toplamSgkDevirArtisKurus)} ₺` : "SGK devri yok"],
            ].map(([baslik, deger, alt]) => (
              <div key={baslik} className="rounded-lg border bg-card p-3">
                <div className="text-[11px] text-muted-foreground">{baslik}</div>
                <div className="mt-1 text-base font-semibold tabular">{deger}</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{alt}</div>
              </div>
            ))}
          </div>

          {kiyas && maliyetFark !== null && (
            <div className={cn("rounded-lg border px-4 py-3 text-xs", maliyetFark < 0 ? "border-emerald-500/40 bg-emerald-500/5" : "border-amber-500/40 bg-amber-500/5")}>
              <b>Ay Karşılaştırması:</b> {AY_ADI[ozet.ay - 1]} {ozet.yil} işveren maliyeti{" "}
              <b className="tabular">{kurustanMetin(ozet.toplamIsverenMaliyetFarkKurus)} ₺</b>
              {ozet.maliyetCarpani != null ? ` (çarpan ${ozet.maliyetCarpani.toLocaleString("tr-TR", { maximumFractionDigits: 3 })}x)` : ""} ·{" "}
              {AY_ADI[kiyas.ay - 1]} {kiyas.yil} işveren maliyeti{" "}
              <b className="tabular">{kurustanMetin(kiyas.toplamIsverenMaliyetFarkKurus)} ₺</b>
              {kiyas.maliyetCarpani != null ? ` (çarpan ${kiyas.maliyetCarpani.toLocaleString("tr-TR", { maximumFractionDigits: 3 })}x)` : ""} →{" "}
              <b>
                {maliyetFark < 0
                  ? `${kurustanMetin(Math.abs(maliyetFark))} ₺ tasarruf`
                  : maliyetFark > 0
                    ? `${kurustanMetin(maliyetFark)} ₺ ek maliyet`
                    : "Fark yok"}
              </b>
            </div>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <KirilimTablosu baslik="Firma Kırılımı" satirlar={analiz.kirilim.firma} />
            <KirilimTablosu baslik="Birim Kırılımı" satirlar={analiz.kirilim.birim} />
            <KirilimTablosu baslik="Lokasyon Kırılımı" satirlar={analiz.kirilim.lokasyon} />
            {analiz.kirilim.kademe.some((k) => k.ad !== "Kademesiz") && (
              <KirilimTablosu baslik="Ücret Kademesi Kırılımı" satirlar={analiz.kirilim.kademe} />
            )}
          </div>

          <VeriTablosu<PrimMaliyetSatiri>
            baslik="Kişi Bazlı Gerçek İşveren Maliyeti"
            sinif="h-96"
            rowData={analiz.satirlar}
            columnDefs={kolonlar}
            getRowId={(p) => String(p.data.personelId)}
            defaultColDef={{ sortable: true, filter: true, resizable: true }}
          />
        </>
      )}
    </div>
  );
}

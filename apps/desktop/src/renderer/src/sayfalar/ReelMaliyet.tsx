/**
 * Muhasebe > Mağaza Reel Maliyet (Faz 10d):
 * Lokasyon/mağaza bazlı kişi, norm, ciro/kota başarısı, prim, mesai, personel maliyeti (PM),
 * PM/Ciro % ve görev bazlı kazançlar (Müdür, Satış Mak/Ort, Kasa, Depo).
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, Building2, ChevronLeft, ChevronRight, ClipboardPaste, FileSpreadsheet, RefreshCw, Search,
} from "lucide-react";
import { LOKASYON_DURUMLARI, type LokasyonGrupDetay, type ReelMaliyetDagilimi, type ReelMaliyetSatiri, type ReelMaliyetVerisi } from "../../../shared/api";
import { Secim } from "@/components/Secim";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { metindenKurus } from "@/lib/dogrulama";
import { SAYI_KOLONU } from "@/lib/grid";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DONEM_ANAHTARI = "bordro.donem";
const kurusTl = (k: number | null | undefined) => (k == null ? "" : tl((k / 100).toFixed(2)));
const yuzde = (v: number | null | undefined) => (v == null ? "—" : `%${(v * 100).toFixed(1)}`);

function ilkDonem(): { yil: number; ay: number } {
  try {
    const v = JSON.parse(localStorage.getItem(DONEM_ANAHTARI) ?? "null") as { yil: number; ay: number } | null;
    if (v && v.yil > 2000 && v.ay >= 1 && v.ay <= 12) return v;
  } catch { /* yok */ }
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

const paraKolon = (field: keyof ReelMaliyetSatiri & string, headerName: string, width = 120): ColDef<ReelMaliyetSatiri> => ({
  field,
  headerName,
  width,
  type: "rightAligned",
  cellClass: ["tabular", "ag-right-aligned-cell"],
  valueFormatter: (p) => kurusTl(p.value as number | null),
});

export default function ReelMaliyet() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git } = useCalisma();
  const [tumFirmalar, setTumFirmalar] = useState(true);
  const [donem, setDonem] = useState(ilkDonem);
  const [dagilim, setDagilim] = useState<ReelMaliyetDagilimi>("FIILI");
  const [veri, setVeri] = useState<ReelMaliyetVerisi | null>(null);
  const [gruplar, setGruplar] = useState<LokasyonGrupDetay[]>([]);

  const [konseptFiltre, setKonseptFiltre] = useState<string>("TUMU");
  const [bolgeFiltre, setBolgeFiltre] = useState<string>("TUMU");
  const [grupFiltre, setGrupFiltre] = useState<string>("TUMU");
  const [durumFiltre, setDurumFiltre] = useState<string>("TUMU");
  const [ara, setAra] = useState("");

  const [yapistirAcik, setYapistirAcik] = useState(false);
  const [hedefFirmaId, setHedefFirmaId] = useState<number>(() => firma?.id ?? firmalar[0]?.id ?? 0);
  const [topluMetin, setTopluMetin] = useState("");

  const etkinFirmaId = tumFirmalar || !firma ? null : firma.id;

  useEffect(() => {
    if (etkinFirmaId !== null) setHedefFirmaId(etkinFirmaId);
    else if (!hedefFirmaId && firmalar.length) setHedefFirmaId(firma?.id ?? firmalar[0]!.id);
  }, [etkinFirmaId, firma, firmalar, hedefFirmaId]);

  const yukle = useCallback(async () => {
    if (!firmalar.length) return;
    const [r, g] = await Promise.all([
      window.api["muhasebe:reel"](etkinFirmaId, donem.yil, donem.ay, dagilim),
      window.api["lokasyon:grupListe"](),
    ]);
    setVeri(r);
    setGruplar(g);
  }, [etkinFirmaId, donem, dagilim, firmalar.length]);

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
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const topluKaydet = async () => {
    if (!hedefFirmaId || !topluMetin.trim()) return;
    try {
      const satirlar = topluMetin.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
        const parca = line.split(/\t|;/).map((p) => p.trim());
        const kod = parca[0] ?? "";
        const ciroKurus = metindenKurus(parca[1] ?? "0");
        const kotaKurus = metindenKurus(parca[2] ?? "0");
        const adet = parca[3] ? Math.max(0, Math.round(Number(parca[3].replace(/\./g, "").replace(",", ".")))) : 0;
        return { kod, ciroKurus, kotaKurus, adet };
      });
      const r = await window.api["muhasebe:ticariToplu"](hedefFirmaId, donem.yil, donem.ay, satirlar);
      toast.success(`${r.yazilan} satır işlendi${r.bulunamayan.length ? ` (${r.bulunamayan.length} kod bulunamadı: ${r.bulunamayan.slice(0, 5).join(", ")})` : ""}`);
      setTopluMetin("");
      setYapistirAcik(false);
      await yukle();
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const konseptSecenekleri = useMemo(() => {
    const k = [...new Set((veri?.satirlar ?? []).map((s) => s.konsept).filter((x): x is string => !!x))].sort();
    return [{ deger: "TUMU", etiket: "Tüm Konseptler" }, ...k.map((x) => ({ deger: x, etiket: x }))];
  }, [veri]);

  const bolgeSecenekleri = useMemo(() => {
    const b = [...new Set((veri?.satirlar ?? []).map((s) => s.bolge).filter((x): x is string => !!x))].sort();
    return [{ deger: "TUMU", etiket: "Tüm Bölgeler" }, ...b.map((x) => ({ deger: x, etiket: x }))];
  }, [veri]);

  const grupSecenekleri = useMemo(
    () => [
      { deger: "TUMU", etiket: "Tüm Lokasyon Grupları" },
      ...gruplar.map((g) => ({ deger: String(g.id), etiket: `${g.tipAd}: ${g.ad}` })),
    ],
    [gruplar],
  );

  const seciliGrupUyeleri = useMemo(() => {
    if (grupFiltre === "TUMU") return null;
    const g = gruplar.find((x) => String(x.id) === grupFiltre);
    return g ? new Set(g.uyeIds) : null;
  }, [gruplar, grupFiltre]);

  const suzulen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    return (veri?.satirlar ?? []).filter((s) => {
      if (konseptFiltre !== "TUMU" && s.konsept !== konseptFiltre) return false;
      if (bolgeFiltre !== "TUMU" && s.bolge !== bolgeFiltre) return false;
      if (seciliGrupUyeleri && (s.lokasyonId === null || !seciliGrupUyeleri.has(s.lokasyonId))) return false;
      if (durumFiltre !== "TUMU" && s.durum !== durumFiltre) return false;
      if (q && !s.kod.toLocaleLowerCase("tr-TR").includes(q) && !s.ad.toLocaleLowerCase("tr-TR").includes(q)
        && !(s.il ?? "").toLocaleLowerCase("tr-TR").includes(q)) return false;
      return true;
    });
  }, [veri, konseptFiltre, bolgeFiltre, seciliGrupUyeleri, durumFiltre, ara]);

  const suzulenToplam = useMemo(() => {
    const t = suzulen.reduce((acc, s) => {
      acc.kisiSayisi += s.kisiSayisi;
      acc.normKadro += s.normKadro ?? 0;
      acc.ciroKurus += s.ciroKurus;
      acc.kotaKurus += s.kotaKurus;
      acc.adet += s.adet;
      acc.primNetKurus += s.primNetKurus;
      acc.mesaiNetKurus += s.mesaiNetKurus;
      acc.personelMaliyetiKurus += s.personelMaliyetiKurus;
      return acc;
    }, {
      kisiSayisi: 0, normKadro: 0, ciroKurus: 0, kotaKurus: 0, adet: 0,
      primNetKurus: 0, mesaiNetKurus: 0, personelMaliyetiKurus: 0,
    });
    return {
      ...t,
      basariOrani: t.kotaKurus > 0 ? t.ciroKurus / t.kotaKurus : null,
      pmCiroOrani: t.ciroKurus > 0 ? t.personelMaliyetiKurus / t.ciroKurus : null,
    };
  }, [suzulen]);

  const kolonlar = useMemo<ColDef<ReelMaliyetSatiri>[]>(() => [
    ...(etkinFirmaId === null ? [{ field: "firmaKod" as const, headerName: "Firma", width: 88, pinned: "left" as const, ...LISTE_SUZGEC }] : []),
    { field: "kod", headerName: "Kod", width: 82, pinned: "left" },
    { field: "ad", headerName: "Mağaza / Lokasyon", minWidth: 170, flex: 1, pinned: "left" },
    { field: "birim", headerName: "Birim", width: 98, ...LISTE_SUZGEC, valueFormatter: (p) => (p.node?.rowPinned ? "" : p.value) },
    { field: "konsept", headerName: "Konsept", width: 96, ...LISTE_SUZGEC },
    { field: "kategori", headerName: "Kat.", width: 76, ...LISTE_SUZGEC },
    { field: "bolge", headerName: "Bölge", width: 110, ...LISTE_SUZGEC },
    { field: "il", headerName: "İl", width: 108, ...LISTE_SUZGEC },
    { field: "durum", headerName: "Durum", width: 96, ...LISTE_SUZGEC, valueFormatter: (p) => (p.node?.rowPinned ? "" : p.value) },
    { field: "kisiSayisi", headerName: "Kişi", width: 70, ...SAYI_KOLONU },
    { field: "normKadro", headerName: "Norm", width: 72, ...SAYI_KOLONU },
    paraKolon("ciroKurus", "Ciro"),
    paraKolon("kotaKurus", "Kota"),
    {
      field: "basariOrani", headerName: "Başarı %", width: 92, ...SAYI_KOLONU,
      valueFormatter: (p) => yuzde(p.value as number | null),
    },
    { field: "adet", headerName: "Adet", width: 78, ...SAYI_KOLONU },
    paraKolon("primNetKurus", "Prim (Net)", 115),
    paraKolon("mesaiNetKurus", "Mesai (Net)", 115),
    {
      field: "ortMesaiSaat", headerName: "Ort. Saat", width: 90, ...SAYI_KOLONU,
      valueFormatter: (p) => (p.value == null || p.value === "" ? "" : Number(p.value).toFixed(1)),
    },
    paraKolon("personelMaliyetiKurus", "Personel Maliyeti", 135),
    {
      field: "pmCiroOrani", headerName: "PM / Ciro %", width: 100, ...SAYI_KOLONU,
      valueFormatter: (p) => yuzde(p.value as number | null),
    },
    paraKolon("mudurKurus", "Müdür", 112),
    paraKolon("satisMakKurus", "Satış (Mak)", 112),
    paraKolon("satisOrtKurus", "Satış (Ort)", 112),
    paraKolon("kasaKurus", "Kasa", 112),
    paraKolon("depoKurus", "Depo", 112),
  ], [etkinFirmaId]);

  const varsayilan = useMemo<ColDef>(() => ({ sortable: true, resizable: true }), []);

  if (!firmalar.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Önce bir firma ekleyin. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firmalar</Button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Mağaza Reel Maliyet</h1>
          <p className="text-xs text-muted-foreground">
            Lokasyon bazlı norm kadro, ciro/kota başarısı, personel maliyeti ve görev bazlı kazanç kıyası
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDagilim("FIILI")}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${dagilim === "FIILI" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              Fiili (gün oranlı)
            </button>
            <button
              type="button"
              onClick={() => setDagilim("KADRO")}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${dagilim === "KADRO" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              Norm kadro
            </button>
          </div>
          <Button
            size="sm"
            variant={etkinFirmaId === null ? "default" : "outline"}
            onClick={() => setTumFirmalar((v) => !v)}
            disabled={!firma}
          >
            <Building2 className="size-4" />
            {etkinFirmaId === null ? "Tüm Firmalar" : firma?.kod}
          </Button>
          <div className="flex items-center rounded-md border">
            <Button size="icon-sm" variant="ghost" onClick={() => ayDegistir(-1)}><ChevronLeft /></Button>
            <span className="min-w-28 text-center text-sm font-medium">{AYLAR[donem.ay - 1]} {donem.yil}</span>
            <Button size="icon-sm" variant="ghost" onClick={() => ayDegistir(1)}><ChevronRight /></Button>
          </div>
          {!saltOkunur && (
            <Button size="sm" variant="outline" onClick={() => setYapistirAcik(true)}>
              <ClipboardPaste className="size-4" /> Hızlı Ciro/Kota Yapıştır
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => void yukle()}><RefreshCw className="size-4" /> Yenile</Button>
          <Button size="sm" onClick={() => void excelIndir()}><FileSpreadsheet className="size-4" /> Aylık Paket Excel</Button>
        </div>
      </div>

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Mağaza Cirosu</div>
          <div className="mt-0.5 text-lg font-bold tabular">{kurusTl(suzulenToplam.ciroKurus)} TL</div>
          <div className="text-[11px] text-muted-foreground">Kota: {kurusTl(suzulenToplam.kotaKurus)} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Kota Başarı</div>
          <div className="mt-0.5 text-lg font-bold tabular">{yuzde(suzulenToplam.basariOrani)}</div>
          <div className="text-[11px] text-muted-foreground">{suzulenToplam.adet} adet satış</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Personel Maliyeti (PM)</div>
          <div className="mt-0.5 text-lg font-bold tabular">{kurusTl(suzulenToplam.personelMaliyetiKurus)} TL</div>
          <div className="text-[11px] text-muted-foreground">Prim: {kurusTl(suzulenToplam.primNetKurus)} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">PM / Ciro Oranı</div>
          <div className="mt-0.5 text-lg font-bold tabular">{yuzde(suzulenToplam.pmCiroOrani)}</div>
          <div className="text-[11px] text-muted-foreground">Mesai: {kurusTl(suzulenToplam.mesaiNetKurus)} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Kişi / Norm Kadro</div>
          <div className="mt-0.5 text-lg font-bold tabular">{suzulenToplam.kisiSayisi} / {suzulenToplam.normKadro}</div>
          <div className="text-[11px] text-muted-foreground">{suzulen.length} lokasyon</div>
        </div>
      </div>

      {!!veri?.uyarilar.length && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>{veri.uyarilar.join(" · ")}</div>
        </div>
      )}

      {/* Süzgeçler */}
      <div className="flex flex-wrap items-center gap-2">
        <AramaIkonu yerTutucu="Kod, mağaza, il ara…" deger={ara} degisti={setAra} />
        {gruplar.length > 0 && (
          <Secim className="w-52" deger={grupFiltre} degisti={(v) => setGrupFiltre(v ?? "TUMU")} secenekler={grupSecenekleri} />
        )}
        <Secim className="w-40" deger={konseptFiltre} degisti={(v) => v && setKonseptFiltre(v)} secenekler={konseptSecenekleri} />
        <Secim className="w-40" deger={bolgeFiltre} degisti={(v) => v && setBolgeFiltre(v)} secenekler={bolgeSecenekleri} />
        <Secim
          className="w-36"
          deger={durumFiltre}
          degisti={(v) => v && setDurumFiltre(v)}
          secenekler={[{ deger: "TUMU", etiket: "Tüm Durumlar" }, ...LOKASYON_DURUMLARI.map((d) => ({ deger: d, etiket: d }))]}
        />
      </div>

      <VeriTablosu<ReelMaliyetSatiri>
        baslik={`Mağaza Reel Maliyet — ${AYLAR[donem.ay - 1]} ${donem.yil}`}
        arama={ara}
        aramaDegisti={setAra}
        aramaGizle
        aramaYerTutucu="Kod, mağaza, il ara…"
        rowData={suzulen}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        pinnedBottomRowData={suzulen.length ? [{
          firmaId: 0, firmaKod: "", lokasyonId: null, kod: "", ad: "Toplam",
          birim: "MAĞAZA", konsept: null, kategori: null, bolge: null, derece: null, il: null,
          m2: null, durum: "NORMAL", ortMesaiSaat: 0,
          mudurKurus: null, satisMakKurus: null, satisOrtKurus: null, kasaKurus: null, depoKurus: null,
          ...suzulenToplam,
        }] : []}
        getRowClass={(p) => (p.node.rowPinned ? "font-semibold bg-muted/60" : undefined)}
        getRowId={(p) => p.data.firmaId === 0 ? "toplam" : `${p.data.firmaId}-${p.data.lokasyonId ?? 0}`}
        overlayNoRowsTemplate="Bu dönemde lokasyon maliyeti yok"
      />

      <Dialog open={yapistirAcik} onOpenChange={setYapistirAcik}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Hızlı Ciro / Kota Yapıştır</DialogTitle>
            <DialogDescription>
              {AYLAR[donem.ay - 1]} {donem.yil} · Excel'den <code className="rounded bg-muted px-1">Kod [TAB] Ciro [TAB] Kota [TAB] Adet</code> biçiminde yapıştırın.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {etkinFirmaId === null && (
              <div className="grid gap-1">
                <Label className="text-xs">Firma</Label>
                <Secim
                  className="w-full"
                  deger={String(hedefFirmaId)}
                  degisti={(v) => v && setHedefFirmaId(Number(v))}
                  secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} — ${f.unvan}` }))}
                />
              </div>
            )}
            <textarea
              className="h-44 w-full rounded-md border bg-background p-2 font-mono text-xs"
              placeholder={"KT35\t4.250.000,00\t4.000.000,00\t1122\nONLINE\t12.500.000,00\t0\t0"}
              value={topluMetin}
              onChange={(e) => setTopluMetin(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setYapistirAcik(false)}>İptal</Button>
            <Button size="sm" disabled={!topluMetin.trim()} onClick={() => void topluKaydet()}>Kaydet</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

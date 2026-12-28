/**
 * Muhasebe > Konsolide Maliyet (Faz 10d):
 * - Aylık Konsolide (Seçili Firma / Tüm Firmalar yan yana + Genel Toplam)
 * - Yıllık Trend (Ocak–Aralık + Departman Maliyetleri)
 * - Tazminat & Arabulucu Dökümü (çift sayım korumalı)
 * - Dış Veriler (Multinet / Yan Hak & Aylık Ciro / Kota / Adet)
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, Building2, ChevronLeft, ChevronRight, FileSpreadsheet, Plus, RefreshCw, Trash2,
} from "lucide-react";
import {
  LOKASYON_BIRIMLERI, type KonsolideMaliyetVerisi, type KonsolideMetrik, type LokasyonBirim,
  type MaliyetTicariSatiri, type MaliyetYanHakSatiri, type TazminatDokumSatiri, type YillikMaliyetVerisi,
} from "../../../shared/api";
import { Secim } from "@/components/Secim";
import { TabloKapsayici } from "@/components/TabloKapsayici";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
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

interface SatirTanimi {
  ad: string;
  tur: "para" | "sayi" | "saat" | "yuzde";
  vurgulu?: "ana" | "alt" | "toplam";
  deger: (m: KonsolideMetrik) => number | null;
}

const KONSOLIDE_SATIRLARI: readonly SatirTanimi[] = [
  { ad: "BORDRO", tur: "para", vurgulu: "ana", deger: (m) => m.bordroKurus },
  { ad: "  - Net Ödenen", tur: "para", deger: (m) => m.netOdenecekKurus },
  { ad: "  - SGK Primi", tur: "para", deger: (m) => m.sgkPrimiKurus },
  { ad: "  - Vergi (GV + Damga)", tur: "para", vurgulu: "alt", deger: (m) => m.vergiKurus },
  { ad: "      -- Gelir Vergisi", tur: "para", deger: (m) => m.gvKurus },
  { ad: "      -- Damga Vergisi", tur: "para", deger: (m) => m.damgaKurus },
  { ad: "  - Kesintiler (Avans/BES/İcra)", tur: "para", deger: (m) => m.kesintilerKurus },
  { ad: "MULTİNET / YAN HAK", tur: "para", vurgulu: "ana", deger: (m) => m.yanHakKurus },
  { ad: "  - Mağaza", tur: "para", deger: (m) => m.yanHakMagazaKurus },
  { ad: "  - Merkez", tur: "para", deger: (m) => m.yanHakMerkezKurus },
  { ad: "  - Depo", tur: "para", deger: (m) => m.yanHakDepoKurus },
  { ad: "  - Bölge / Diğer", tur: "para", deger: (m) => m.yanHakDigerKurus },
  { ad: "TAZMİNAT & ARABULUCU", tur: "para", vurgulu: "ana", deger: (m) => m.tazminatKurus },
  { ad: "  - Kıdem Tazminatı", tur: "para", deger: (m) => m.kidemKurus },
  { ad: "  - İhbar Tazminatı (Bordro Dışı)", tur: "para", deger: (m) => m.ihbarKurus },
  { ad: "  - Arabulucu Ücreti", tur: "para", deger: (m) => m.arabulucuUcretKurus },
  { ad: "TOPLAM MALİYET", tur: "para", vurgulu: "toplam", deger: (m) => m.toplamMaliyetKurus },
  { ad: "PRİM ÖDEME (NET) (Mağaza)", tur: "para", deger: (m) => m.magazaPrimNetKurus },
  { ad: "MESAİ TUTARI (NET)", tur: "para", vurgulu: "alt", deger: (m) => m.mesaiNetKurus },
  { ad: "  - Mağaza Mesai", tur: "para", deger: (m) => m.mesaiMagazaNetKurus },
  { ad: "  - Depo Mesai", tur: "para", deger: (m) => m.mesaiDepoNetKurus },
  { ad: "  - Merkez Mesai", tur: "para", deger: (m) => m.mesaiMerkezNetKurus },
  { ad: "ORTALAMA MESAİ (SAAT, PG>25)", tur: "saat", deger: (m) => m.ortMesaiSaat },
  { ad: "KİŞİ SAYISI", tur: "sayi", vurgulu: "alt", deger: (m) => m.kisiSayisi },
  { ad: "GENEL CİRO", tur: "para", vurgulu: "ana", deger: (m) => m.genelCiroKurus },
  { ad: "  - Mağaza Ciro", tur: "para", deger: (m) => m.magazaCiroKurus },
  { ad: "  - Online Ciro", tur: "para", deger: (m) => m.onlineCiroKurus },
  { ad: "VERİLEN KOTA", tur: "para", deger: (m) => m.kotaKurus },
  { ad: "KOTA ALTI (<%80)", tur: "sayi", deger: (m) => m.kotaAlti80Sayisi },
  { ad: "KOTA ÜSTÜ (≥%100)", tur: "sayi", deger: (m) => m.kotaUstu100Sayisi },
  { ad: "KOTA BAŞARI (%)", tur: "yuzde", deger: (m) => m.kotaBasariOrani },
  { ad: "MALİYET / GENEL CİRO (%)", tur: "yuzde", vurgulu: "alt", deger: (m) => m.maliyetCiroOrani },
  { ad: "PRİM / MAĞAZA CİRO (%)", tur: "yuzde", deger: (m) => m.primCiroOrani },
  { ad: "MAĞAZA SAYISI (Normal / Tadilat / Yeni)", tur: "sayi", deger: (m) => m.magazaSayisi },
];

function hucreBicimle(s: SatirTanimi, m: KonsolideMetrik): string {
  const v = s.deger(m);
  if (v == null) return "—";
  if (s.tur === "para") return kurusTl(v);
  if (s.tur === "yuzde") return yuzde(v);
  if (s.tur === "saat") return v.toFixed(2);
  if (s.ad.startsWith("MAĞAZA SAYISI")) {
    return `${m.magazaSayisi} (${m.magazaNormalSayisi}/${m.magazaTadilatSayisi}/${m.magazaYeniSayisi})`;
  }
  return String(v);
}

export default function KonsolideMaliyet() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git } = useCalisma();
  const [tumFirmalar, setTumFirmalar] = useState(true);
  const [donem, setDonem] = useState(ilkDonem);
  const [sekme, setSekme] = useState("konsolide");

  const [kon, setKon] = useState<KonsolideMaliyetVerisi | null>(null);
  const [yilVeri, setYilVeri] = useState<YillikMaliyetVerisi | null>(null);
  const [ticariler, setTicariler] = useState<MaliyetTicariSatiri[]>([]);

  // Dış veri formu durumları
  const [hedefFirmaId, setHedefFirmaId] = useState<number>(() => firma?.id ?? firmalar[0]?.id ?? 0);
  const [yhTur, setYhTur] = useState("MULTİNET");
  const [yhBirim, setYhBirim] = useState<LokasyonBirim>("MAĞAZA");
  const [yhToplam, setYhToplam] = useState("");
  const [yhIndirim, setYhIndirim] = useState("");
  const [yhAck, setYhAck] = useState("");

  const [onlineCiro, setOnlineCiro] = useState("");
  const [topluMetin, setTopluMetin] = useState("");

  const etkinFirmaId = tumFirmalar || !firma ? null : firma.id;

  useEffect(() => {
    if (etkinFirmaId !== null) setHedefFirmaId(etkinFirmaId);
    else if (!hedefFirmaId && firmalar.length) setHedefFirmaId(firma?.id ?? firmalar[0]!.id);
  }, [etkinFirmaId, firma, firmalar, hedefFirmaId]);

  const yukle = useCallback(async () => {
    if (!firmalar.length) return;
    const [k, y, tc] = await Promise.all([
      window.api["muhasebe:konsolide"](etkinFirmaId, donem.yil, donem.ay),
      window.api["muhasebe:yillik"](etkinFirmaId, donem.yil),
      window.api["muhasebe:ticariListe"](etkinFirmaId, donem.yil, donem.ay),
    ]);
    setKon(k);
    setYilVeri(y);
    setTicariler(tc);
  }, [etkinFirmaId, donem, firmalar.length]);

  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  // Seçili hedef firmanın online cirosunu kutuya yansıt
  useEffect(() => {
    const onl = ticariler.find((t) => t.firmaId === hedefFirmaId && t.kanal === "ONLINE");
    setOnlineCiro(onl ? kurustanMetin(onl.ciroKurus) : "");
  }, [ticariler, hedefFirmaId]);

  const ayDegistir = (delta: number) => {
    setDonem((d) => {
      const m = d.yil * 12 + d.ay - 1 + delta;
      return { yil: Math.floor(m / 12), ay: (m % 12) + 1 };
    });
  };

  const aylikExcel = async () => {
    try {
      const yol = await window.api["muhasebe:aylikExcel"](etkinFirmaId, donem.yil, donem.ay);
      if (yol) toast.success("Aylık kapanış paketi Excel olarak kaydedildi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const yillikExcel = async () => {
    try {
      const yol = await window.api["muhasebe:yillikExcel"](etkinFirmaId, donem.yil);
      if (yol) toast.success("Yıllık maliyet raporu Excel olarak kaydedildi");
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const yanHakKaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hedefFirmaId) return;
    try {
      const toplamKurus = metindenKurus(yhToplam || "0");
      const indirimKurus = metindenKurus(yhIndirim || "0");
      await window.api["muhasebe:yanHakKaydet"]({
        firmaId: hedefFirmaId, yil: donem.yil, ay: donem.ay,
        tur: yhTur, birim: yhBirim, toplamKurus, indirimKurus, aciklama: yhAck || null,
      });
      setYhToplam(""); setYhIndirim(""); setYhAck("");
      toast.success("Yan hak kaydedildi");
      await yukle();
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const yanHakSil = async (id: number) => {
    try {
      await window.api["muhasebe:yanHakSil"](id);
      toast.success("Yan hak silindi");
      await yukle();
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const onlineKaydet = async () => {
    if (!hedefFirmaId) return;
    try {
      await window.api["muhasebe:ticariKaydet"]({
        firmaId: hedefFirmaId, yil: donem.yil, ay: donem.ay,
        lokasyonId: null, kanal: "ONLINE", ciroKurus: metindenKurus(onlineCiro || "0"),
      });
      toast.success("Online ciro kaydedildi");
      await yukle();
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const topluTicariKaydet = async () => {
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
      if (!r.bulunamayan.length) setTopluMetin("");
      await yukle();
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const tazminatKolonlari = useMemo<ColDef<TazminatDokumSatiri>[]>(() => [
    { field: "donem", headerName: "Dönem", width: 95, ...ORTA_KOLON, ...LISTE_SUZGEC },
    { field: "firmaKod", headerName: "Firma", width: 92, ...LISTE_SUZGEC },
    { field: "adSoyad", headerName: "Ad Soyad", minWidth: 160, flex: 1 },
    { field: "kaynak", headerName: "Kaynak", width: 120, ...LISTE_SUZGEC },
    { field: "neden", headerName: "Neden", minWidth: 150, flex: 1 },
    { field: "tur", headerName: "Tür", width: 130, ...LISTE_SUZGEC },
    {
      field: "bordroyaDahil", headerName: "Bordro", width: 125, ...ORTA_KOLON, ...LISTE_SUZGEC,
      valueFormatter: (p) => (p.value ? "Bordroda dahil" : "Bordro dışı"),
      cellRenderer: (p: { value?: boolean }) => p.value
        ? <Badge variant="secondary" className="text-[10px]">Bordroda dahil</Badge>
        : <Badge variant="outline" className="text-[10px]">Bordro dışı</Badge>,
    },
    { field: "netKurus", headerName: "Net Ödenen", width: 125, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value) },
    { field: "damgaKurus", headerName: "Damga", width: 105, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value) },
    { field: "toplamKurus", headerName: "Toplam", width: 125, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value) },
  ], []);

  const varsayilan = useMemo<ColDef>(() => ({ sortable: true, resizable: true }), []);

  if (!firmalar.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Önce bir firma ekleyin. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firmalar</Button>
      </div>
    );
  }

  const top = kon?.toplam;
  const firmaSecenekleri = firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} — ${f.unvan}` }));

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Konsolide Maliyet</h1>
          <p className="text-xs text-muted-foreground">
            Aylık firma konsolide, 12 aylık personel maliyet/ciro trendi, departman kırılımı ve dış veri girişi
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <Button size="sm" variant="outline" onClick={() => void yukle()}><RefreshCw className="size-4" /> Yenile</Button>
          <Button size="sm" variant="outline" onClick={() => void aylikExcel()}><FileSpreadsheet className="size-4" /> Aylık Paket</Button>
          <Button size="sm" onClick={() => void yillikExcel()}><FileSpreadsheet className="size-4" /> Yıllık Rapor</Button>
        </div>
      </div>

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Toplam Maliyet ({AYLAR[donem.ay - 1]})</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? kurusTl(top.toplamMaliyetKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">Yan hak: {top ? kurusTl(top.yanHakKurus) : "—"} · Tazm: {top ? kurusTl(top.tazminatKurus) : "—"}</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Bordro Maliyeti</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? kurusTl(top.bordroKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">Net: {top ? kurusTl(top.netOdenecekKurus) : "—"} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Vergi (GV + Damga)</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? kurusTl(top.vergiKurus) : "—"} TL</div>
          <div className="text-[11px] text-muted-foreground">GV {top ? kurusTl(top.gvKurus) : "—"} · DV {top ? kurusTl(top.damgaKurus) : "—"}</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Maliyet / Genel Ciro</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top ? yuzde(top.maliyetCiroOrani) : "—"}</div>
          <div className="text-[11px] text-muted-foreground">Ciro: {top ? kurusTl(top.genelCiroKurus) : "—"} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Kişi &amp; Ort. Mesai</div>
          <div className="mt-0.5 text-lg font-bold tabular">{top?.kisiSayisi ?? 0} kişi</div>
          <div className="text-[11px] text-muted-foreground">Ort. mesai: {top ? top.ortMesaiSaat.toFixed(1) : "0.0"} saat</div>
        </div>
      </div>

      {!!kon?.uyarilar.length && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>{kon.uyarilar.join(" · ")}</div>
        </div>
      )}

      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="w-fit">
          <TabsTrigger value="konsolide">Aylık Konsolide</TabsTrigger>
          <TabsTrigger value="yillik">Yıllık Trend ({donem.yil})</TabsTrigger>
          <TabsTrigger value="tazminat">Tazminat &amp; Arabulucu ({yilVeri?.tazminatlar.length ?? 0})</TabsTrigger>
          <TabsTrigger value="disVeri">Dış Veriler (Multinet &amp; Ciro)</TabsTrigger>
        </TabsList>

        {/* 1) Aylık Konsolide */}
        <TabsContent value="konsolide" className="mt-2 flex min-h-0 flex-1 flex-col">
          {kon && (
            <TabloKapsayici
              baslik={`Aylık Konsolide Maliyet — ${AYLAR[donem.ay - 1]} ${donem.yil}`}
              satirSayisi={KONSOLIDE_SATIRLARI.length}
              sinif="min-h-0 flex-1"
            >
              <table className="tablo">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="min-w-60">Kalem</th>
                    {etkinFirmaId === null && (
                      <th className="sag min-w-32 text-primary">GENEL TOPLAM</th>
                    )}
                    {kon.firmalar.map((f) => (
                      <th key={f.firmaId} className="sag min-w-32">{f.firmaKod}</th>
                    ))}
                    {!kon.firmalar.length && etkinFirmaId !== null && (
                      <th className="sag min-w-32">{firma?.kod}</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {KONSOLIDE_SATIRLARI.map((s) => (
                    <tr
                      key={s.ad}
                      className={cn(
                        s.vurgulu === "toplam" && "toplam text-primary",
                        s.vurgulu === "ana" && "bg-muted/50 font-semibold",
                        s.vurgulu === "alt" && "font-medium",
                      )}
                    >
                      <td className="whitespace-pre">{s.ad}</td>
                      {etkinFirmaId === null && (
                        <td className="sag">{hucreBicimle(s, kon.toplam)}</td>
                      )}
                      {kon.firmalar.map((f) => (
                        <td key={f.firmaId} className="sag">{hucreBicimle(s, f.metrik)}</td>
                      ))}
                      {!kon.firmalar.length && etkinFirmaId !== null && (
                        <td className="sag">{hucreBicimle(s, kon.toplam)}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabloKapsayici>
          )}
        </TabsContent>

        {/* 2) Yıllık Trend + Departman Maliyetleri */}
        <TabsContent value="yillik" className="mt-2 flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
          {yilVeri && (
            <>
              <TabloKapsayici
                baslik={`Yıllık Trend — ${donem.yil}`}
                satirSayisi={KONSOLIDE_SATIRLARI.length}
                sinif="shrink-0"
                icerikSinif="max-h-[420px]"
              >
                <table className="tablo">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="sticky left-0 z-20 min-w-52">Kalem ({donem.yil})</th>
                      <th className="sag min-w-28 text-primary">YIL TOPLAM</th>
                      {yilVeri.aylar.map((a) => (
                        <th key={a.ay} className={cn("sag min-w-24", !a.kayitli && "text-muted-foreground/60")}>
                          {AYLAR[a.ay - 1]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {KONSOLIDE_SATIRLARI.map((s) => (
                      <tr
                        key={s.ad}
                        className={cn(
                          s.vurgulu === "toplam" && "toplam text-primary",
                          s.vurgulu === "ana" && "bg-muted/50 font-semibold",
                          s.vurgulu === "alt" && "font-medium",
                        )}
                      >
                        <td className="sticky left-0 bg-card whitespace-pre">{s.ad}</td>
                        <td className="sag font-semibold">{hucreBicimle(s, yilVeri.toplam)}</td>
                        {yilVeri.aylar.map((a) => (
                          <td key={a.ay} className={cn("sag", !a.kayitli && "text-muted-foreground/50")}>
                            {a.kayitli ? hucreBicimle(s, a.metrik) : "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TabloKapsayici>

              <TabloKapsayici
                baslik="Departman Maliyetleri"
                altBaslik="Maliyet (Kişi)"
                satirSayisi={yilVeri.departmanlar.length}
                sinif="shrink-0"
              >
                <table className="tablo">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="min-w-44">Departman</th>
                      <th className="sag min-w-28">Yıl Toplam</th>
                      <th className="sag min-w-20">Ort. Kişi</th>
                      {AYLAR.map((a) => (
                        <th key={a} className="sag min-w-28">{a}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {yilVeri.departmanlar.map((d) => (
                      <tr key={d.departman}>
                        <td className="font-medium">{d.departman}</td>
                        <td className="sag font-semibold">{kurusTl(d.toplamMaliyetKurus)}</td>
                        <td className="sag">{d.ortKisiSayisi.toFixed(1)}</td>
                        {d.aylar.map((a) => (
                          <td key={a.ay} className="sag">
                            {a.maliyetKurus > 0 ? `${kurusTl(a.maliyetKurus)} (${a.kisiSayisi})` : "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {!yilVeri.departmanlar.length && (
                      <tr><td colSpan={15} className="orta text-muted-foreground">Departman bilgisi girilmiş kayıtlı bordro yok.</td></tr>
                    )}
                  </tbody>
                </table>
              </TabloKapsayici>
            </>
          )}
        </TabsContent>

        {/* 3) Tazminat & Arabulucu */}
        <TabsContent value="tazminat" className="mt-2 flex min-h-0 flex-1 flex-col">
          <VeriTablosu<TazminatDokumSatiri>
            baslik={`Tazminat & Arabulucu Dökümü — ${donem.yil}`}
            aramaYerTutucu="Kişi, neden, tür, firma ara…"
            rowData={yilVeri?.tazminatlar ?? []}
            columnDefs={tazminatKolonlari}
            defaultColDef={varsayilan}
            getRowId={(p) => `${p.data.kaynak}-${p.data.kaynakId}-${p.data.tur}`}
            overlayNoRowsTemplate={`${donem.yil} yılında tazminat veya arabuluculuk kaydı yok`}
          />
        </TabsContent>

        {/* 4) Dış Veriler (Multinet & Ciro/Kota) */}
        <TabsContent value="disVeri" className="mt-2 grid min-h-0 flex-1 gap-3 overflow-auto lg:grid-cols-2">
          {/* Sol: Yan Hak / Multinet */}
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Bordro Dışı Yan Hak (Multinet vb.)</h2>
                <p className="text-[11px] text-muted-foreground">{AYLAR[donem.ay - 1]} {donem.yil} · Toplam − İndirim/İade = Net</p>
              </div>
              {etkinFirmaId === null && (
                <Secim className="w-48" deger={String(hedefFirmaId)} degisti={(v) => v && setHedefFirmaId(Number(v))} secenekler={firmaSecenekleri} />
              )}
            </div>

            {!saltOkunur && (
              <form className="grid grid-cols-2 gap-2 sm:grid-cols-5" onSubmit={(e) => void yanHakKaydet(e)}>
                <div>
                  <Label className="text-[11px]">Tür</Label>
                  <Input className="h-8 text-xs" value={yhTur} onChange={(e) => setYhTur(e.target.value)} placeholder="MULTİNET" />
                </div>
                <div>
                  <Label className="text-[11px]">Birim</Label>
                  <Secim
                    className="w-full"
                    deger={yhBirim}
                    degisti={(v) => v && setYhBirim(v as LokasyonBirim)}
                    secenekler={LOKASYON_BIRIMLERI.map((b) => ({ deger: b, etiket: b }))}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Toplam (TL)</Label>
                  <Input className="h-8 text-xs tabular" value={yhToplam} onChange={(e) => setYhToplam(e.target.value)} placeholder="0,00" />
                </div>
                <div>
                  <Label className="text-[11px]">İndirim / İade</Label>
                  <Input className="h-8 text-xs tabular" value={yhIndirim} onChange={(e) => setYhIndirim(e.target.value)} placeholder="0,00" />
                </div>
                <div className="flex items-end">
                  <Button size="sm" type="submit" className="w-full"><Plus className="size-4" /> Ekle / Güncelle</Button>
                </div>
                <div className="col-span-2 sm:col-span-5">
                  <Input className="h-7.5 text-xs" value={yhAck} onChange={(e) => setYhAck(e.target.value)} placeholder="Açıklama (isteğe bağlı)" />
                </div>
              </form>
            )}

            <div className="min-h-40 flex-1 overflow-auto rounded border">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-muted">
                  <tr className="border-b">
                    <th className="px-2.5 py-1.5 text-left">Firma</th>
                    <th className="px-2.5 py-1.5 text-left">Tür</th>
                    <th className="px-2.5 py-1.5 text-left">Birim</th>
                    <th className="px-2.5 py-1.5 text-right">Toplam</th>
                    <th className="px-2.5 py-1.5 text-right">İndirim</th>
                    <th className="px-2.5 py-1.5 text-right">Net</th>
                    {!saltOkunur && <th className="w-8 px-1" />}
                  </tr>
                </thead>
                <tbody>
                  {(kon?.yanHaklar ?? []).map((y: MaliyetYanHakSatiri) => (
                    <tr key={y.id} className="border-b hover:bg-muted/40">
                      <td className="px-2.5 py-1.5">{y.firmaKod}</td>
                      <td className="px-2.5 py-1.5">{y.tur}</td>
                      <td className="px-2.5 py-1.5">{y.birim}</td>
                      <td className="px-2.5 py-1.5 text-right tabular">{kurusTl(y.toplamKurus)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular">{kurusTl(y.indirimKurus)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular font-semibold">{kurusTl(y.netKurus)}</td>
                      {!saltOkunur && (
                        <td className="px-1 text-center">
                          <button className="text-muted-foreground hover:text-destructive" onClick={() => void yanHakSil(y.id)}>
                            <Trash2 className="size-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {!kon?.yanHaklar.length && (
                    <tr><td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">Bu ayda yan hak girişi yok.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sağ: Aylık Ciro / Kota / Adet */}
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Aylık Ciro / Kota / Satış Adedi</h2>
                <p className="text-[11px] text-muted-foreground">Online ciro ve Excel'den mağaza kodlu toplu yapıştırma</p>
              </div>
              {etkinFirmaId === null && (
                <Secim className="w-48" deger={String(hedefFirmaId)} degisti={(v) => v && setHedefFirmaId(Number(v))} secenekler={firmaSecenekleri} />
              )}
            </div>

            {!saltOkunur && (
              <>
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Label className="text-[11px]">Online Ciro (TL)</Label>
                    <Input className="h-8 text-xs tabular" value={onlineCiro} onChange={(e) => setOnlineCiro(e.target.value)} placeholder="0,00" />
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void onlineKaydet()}>Online Kaydet</Button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label className="text-[11px]">
                    Excel'den Toplu Yapıştır (<code className="rounded bg-muted px-1">Kod [TAB] Ciro [TAB] Kota [TAB] Adet</code>)
                  </Label>
                  <textarea
                    className="h-24 w-full rounded-md border bg-background p-2 font-mono text-xs"
                    placeholder={"KT35\t4.250.000,00\t4.000.000,00\t1122\nONLINE\t12.500.000,00\t0\t0"}
                    value={topluMetin}
                    onChange={(e) => setTopluMetin(e.target.value)}
                  />
                  <div className="flex justify-end">
                    <Button size="sm" disabled={!topluMetin.trim()} onClick={() => void topluTicariKaydet()}>
                      Ciro / Kota İşle
                    </Button>
                  </div>
                </div>
              </>
            )}

            <div className="min-h-36 flex-1 overflow-auto rounded border">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-muted">
                  <tr className="border-b">
                    <th className="px-2.5 py-1.5 text-left">Firma</th>
                    <th className="px-2.5 py-1.5 text-left">Kod</th>
                    <th className="px-2.5 py-1.5 text-left">Mağaza / Kanal</th>
                    <th className="px-2.5 py-1.5 text-right">Ciro</th>
                    <th className="px-2.5 py-1.5 text-right">Kota</th>
                    <th className="px-2.5 py-1.5 text-right">Adet</th>
                  </tr>
                </thead>
                <tbody>
                  {ticariler.map((tc) => (
                    <tr key={tc.id} className="border-b hover:bg-muted/40">
                      <td className="px-2.5 py-1.5">{tc.firmaKod}</td>
                      <td className="px-2.5 py-1.5 font-mono">{tc.lokasyonKod}</td>
                      <td className="px-2.5 py-1.5">{tc.lokasyonAd}</td>
                      <td className="px-2.5 py-1.5 text-right tabular">{kurusTl(tc.ciroKurus)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular">{kurusTl(tc.kotaKurus)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular">{tc.adet}</td>
                    </tr>
                  ))}
                  {!ticariler.length && (
                    <tr><td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">Bu ayda ciro / kota kaydı yok.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

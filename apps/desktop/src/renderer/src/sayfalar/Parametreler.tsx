/**
 * Parametreler: Ortak Lokasyon Tanımları (Tipler & Gruplamalı/Bölgesel),
 * Ödeme/Kesinti Türleri, SGK & Yasal Parametreler ve Puantaj/Mesai Kuralları.
 */
import { FirmaBolumleri } from "@/components/FirmaBolumleri";
import { islemIzni } from "../lib/alan-izin";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";
import type { MesaiKurallari, PuantajAyi, Sube } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { hataMesaji } from "@/lib/bicim";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { LokasyonParametreleri } from "./parametreler/LokasyonParametreleri";
import { OdemeKodlari } from "./parametreler/OdemeKodlari";
import { Onizleme2027 } from "./parametreler/Onizleme2027";
import { TanimListesi, YasalParametreler } from "./Tanimlar";

export default function ParametrelerSayfasi() {
  const [sekme] = useState(() => {
    try {
      const s = sessionStorage.getItem("parametreler.sekme");
      if (s) { sessionStorage.removeItem("parametreler.sekme"); return s; }
    } catch { /* yok */ }
    return "lokasyon";
  });
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Parametreler</h1>
        <p className="text-sm text-muted-foreground">
          Ortak lokasyon kataloğu, lokasyon tipleri ve gruplamaları, ödeme/kesinti türleri, SGK ayarları ve puantaj/mesai kuralları.
        </p>
      </div>
      <Tabs defaultValue={sekme} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="w-fit">
          <TabsTrigger value="lokasyon">Lokasyon Tanımları</TabsTrigger>
          <TabsTrigger value="odeme">Ödeme & Kesinti Türleri</TabsTrigger>
          <TabsTrigger value="odemeKodlari">Ödeme Kodları</TabsTrigger>
          <TabsTrigger value="sgk">SGK & Yasal Parametreler</TabsTrigger>
          <TabsTrigger value="puantaj">Puantaj & Mesai Kuralları</TabsTrigger>
        </TabsList>
        <TabsContent value="lokasyon" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <LokasyonParametreleri />
        </TabsContent>
        <TabsContent value="odeme" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <Tabs defaultValue="ek" className="flex min-h-0 flex-1 flex-col pt-2">
            <TabsList className="w-fit">
              <TabsTrigger value="ek">Ek ödemeler</TabsTrigger>
              <TabsTrigger value="kesinti">Kesintiler</TabsTrigger>
            </TabsList>
            <TabsContent value="ek" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
              <TanimListesi tablo="odeme_tanimi" />
            </TabsContent>
            <TabsContent value="kesinti" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
              <TanimListesi tablo="kesinti_tanimi" />
            </TabsContent>
          </Tabs>
        </TabsContent>
        <TabsContent value="odemeKodlari" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <OdemeKodlari />
        </TabsContent>
        <TabsContent value="sgk" className="min-h-0 flex-1 overflow-auto data-[state=inactive]:hidden">
          <SgkVeYasal />
        </TabsContent>
        <TabsContent value="puantaj" className="min-h-0 flex-1 overflow-auto data-[state=inactive]:hidden">
          <PuantajMesaiKurallari />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SgkVeYasal() {
  const { firmalar } = useCalisma();
  const [subeler, setSubeler] = useState<Array<Sube & { firmaKod: string }>>([]);

  useEffect(() => {
    void (async () => {
      const fMap = new Map(firmalar.map((f) => [f.id, f.kod]));
      const hepsi = await window.api["kayit:liste"]("sube", {}, ["kod"]);
      setSubeler(hepsi.map((s) => ({ ...s, firmaKod: fMap.get(s.firma_id) ?? "" })));
    })().catch((e) => toast.error(hataMesaji(e)));
  }, [firmalar]);

  return (
    <div className="space-y-4 pt-2">
      <YasalParametreler />
      <Onizleme2027 />
      <Card className="gap-2 py-4">
        <CardHeader className="px-4">
          <CardTitle className="text-base">Şube SGK Teşvik / İşveren İstisna Oranları ({subeler.length} işyeri)</CardTitle>
        </CardHeader>
        <CardContent className="max-h-72 overflow-auto px-4">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="py-1.5 pr-3">Firma</th>
                <th className="py-1.5 pr-3">Kod</th>
                <th className="py-1.5 pr-3">SGK İşyeri</th>
                <th className="py-1.5 pr-3">İl</th>
                <th className="py-1.5 text-right">İşveren İstisna</th>
              </tr>
            </thead>
            <tbody>
              {subeler.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="py-1 pr-3 text-muted-foreground">{s.firmaKod}</td>
                  <td className="py-1 pr-3 font-mono text-xs">{s.kod}</td>
                  <td className="py-1 pr-3">{s.ad}</td>
                  <td className="py-1 pr-3 text-muted-foreground">{s.il ?? "—"}</td>
                  <td className="py-1 text-right tabular">%{(Number(s.isveren_istisna_orani) * 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

const PUANTAJ_ALANLARI: Array<[keyof PuantajAyi["kurallar"], string]> = [
  ["normDk", "Günlük norm süresi (dk)"],
  ["calismaEsigiDk", "Çalışma günü eşiği (dk)"],
  ["uzunMolaEsigiDk", "Uzun mola eşiği (dk)"],
  ["uzunMolaDk", "Uzun mola süresi (dk)"],
  ["kisaMolaEsigiDk", "Kısa mola eşiği (dk)"],
  ["kisaMolaDk", "Kısa mola süresi (dk)"],
  ["kisaGunDk", "Kısa gün uyarı eşiği (dk)"],
  ["yuvarlamaDk", "Ay toplam yuvarlama (dk)"],
  ["kirpmaUyariEsigiDk", "Kırpma uyarı eşiği (dk)"],
];

function PuantajMesaiKurallari() {
  const saltOkunur = useSaltOkunur();
  const { firma } = useCalisma();
  const [pk, setPk] = useState<PuantajAyi["kurallar"] | null>(null);
  const [mk, setMk] = useState<MesaiKurallari | null>(null);

  const yukle = useCallback(async () => {
    if (!firma) return;
    const t = new Date();
    const mesaiGorur = islemIzni("bordro.oku") && islemIzni("alan.ucret");   // mesai hesabı ücret verisi içerir
    const [p, m] = await Promise.all([
      window.api["puantaj:ay"](firma.id, t.getFullYear(), t.getMonth() + 1),
      mesaiGorur ? window.api["mesai:ay"](firma.id, t.getFullYear(), t.getMonth() + 1) : Promise.resolve(null),
    ]);
    setPk(p.kurallar);
    setMk(m ? m.kurallar : null);
  }, [firma]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);

  if (!firma) return <FirmaBolumleri Sayfa={PuantajMesaiKurallari} />;

  return (
    <div className="grid gap-4 pt-2 md:grid-cols-2">
      {pk && (
        <Card className="gap-3 py-4">
          <CardHeader className="px-4"><CardTitle className="text-base">Puantaj Kuralları</CardTitle></CardHeader>
          <CardContent className="space-y-2.5 px-4">
            {PUANTAJ_ALANLARI.map(([alan, etiket]) => (
              <div key={alan} className="flex items-center justify-between gap-3">
                <Label className="text-xs text-muted-foreground">{etiket}</Label>
                <Input
                  className="h-8 w-24 text-right tabular"
                  type="number"
                  disabled={saltOkunur}
                  value={pk[alan]}
                  onChange={(e) => setPk({ ...pk, [alan]: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                />
              </div>
            ))}
            {!saltOkunur && (
              <Button size="sm" onClick={() => void window.api["puantaj:kurallarKaydet"](pk).then(() => toast.success("Puantaj kuralları kaydedildi"), (e) => toast.error(hataMesaji(e)))}>
                <Save className="size-3.5" /> Kaydet
              </Button>
            )}
          </CardContent>
        </Card>
      )}
      {mk && (
        <Card className="gap-3 py-4">
          <CardHeader className="px-4"><CardTitle className="text-base">Mesai Hesap Kuralları</CardTitle></CardHeader>
          <CardContent className="space-y-2.5 px-4">
            <div className="flex items-center justify-between gap-3">
              <Label className="text-xs text-muted-foreground">Fazla çalışma çarpanı (%)</Label>
              <Input
                className="h-8 w-24 text-right tabular"
                type="number"
                disabled={saltOkunur}
                value={mk.fazlaSaatYuzde}
                onChange={(e) => setMk({ ...mk, fazlaSaatYuzde: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label className="text-xs text-muted-foreground">Resmi tatil çarpanı (%)</Label>
              <Input
                className="h-8 w-24 text-right tabular"
                type="number"
                disabled={saltOkunur}
                value={mk.resmiTatilYuzde}
                onChange={(e) => setMk({ ...mk, resmiTatilYuzde: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              />
            </div>
            <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              Resmi tatil saatini PDKS'den al
              <Checkbox disabled={saltOkunur} checked={mk.tatilOtomatik ?? false} onCheckedChange={(v) => setMk({ ...mk, tatilOtomatik: v === true })} />
            </label>
            {!saltOkunur && (
              <Button size="sm" onClick={() => void window.api["mesai:kurallarKaydet"](mk).then(() => toast.success("Mesai kuralları kaydedildi"), (e) => toast.error(hataMesaji(e)))}>
                <Save className="size-3.5" /> Kaydet
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** Widget Ayarlar Modalı (⚙️): başlık, boyut presetleri ve karta özel özelleştirmeler. */
import { useEffect, useState } from "react";
import type { AnaWidgetOgesi } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { KISAYOL_SECENEKLERI, WIDGET_HARITASI } from "./katalog";
import type { WidgetId } from "./tipler";

const UYARI_TURLERI = [
  ["iban", "IBAN eksik"],
  ["kadro", "Kadro lokasyonu önerisi"],
  ["mesai", "270s mesai riski"],
  ["evrak", "Eksik özlük evrakı"],
  ["sgk", "Bekleyen SGK PDF"],
  ["eksik", "Eksik gün farkı"],
  ["izin", "Bu ay izin kaydı"],
  ["cikis", "Bu ay işten çıkış"],
] as const;

export function AyarDialog({
  oge,
  kapat,
  onKaydet,
  onKaldir,
}: {
  oge: AnaWidgetOgesi | null;
  kapat: () => void;
  onKaydet: (oid: string, yama: Partial<AnaWidgetOgesi>) => void;
  onKaldir: (oid: string) => void;
}) {
  const [baslik, setBaslik] = useState("");
  const [boyut, setBoyut] = useState<[number, number]>([4, 2]);
  const [ayar, setAyar] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!oge) return;
    const t = WIDGET_HARITASI[oge.wid as WidgetId];
    setBaslik(typeof oge.ayar.baslik === "string" ? oge.ayar.baslik : t?.ad ?? "");
    setBoyut([oge.w, oge.h]);
    setAyar({ ...(t?.varsayilanAyar ?? {}), ...oge.ayar });
  }, [oge]);

  if (!oge) return null;
  const tanim = WIDGET_HARITASI[oge.wid as WidgetId];
  if (!tanim) return null;

  const set = (k: string, v: unknown) => setAyar((a) => ({ ...a, [k]: v }));
  const listeToggle = (k: string, val: string, seciliMi: boolean) => {
    const mevcut = Array.isArray(ayar[k]) ? (ayar[k] as string[]) : [];
    set(k, seciliMi ? [...new Set([...mevcut, val])] : mevcut.filter((x) => x !== val));
  };

  return (
    <Dialog open={Boolean(oge)} onOpenChange={(o) => !o && kapat()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">{tanim.ad}</DialogTitle>
          <DialogDescription className="text-xs">{tanim.kat} · {tanim.aciklama}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <Label className="text-xs">Kart Başlığı</Label>
            <Input value={baslik} onChange={(e) => setBaslik(e.target.value)} className="h-8 text-xs" />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Boyut (Sütun × Yükseklik birimi)</Label>
            <div className="flex flex-wrap gap-1.5">
              {tanim.boyutlar.map(([bw, bh]) => {
                const aktif = boyut[0] === bw && boyut[1] === bh;
                return (
                  <button
                    key={`${bw}x${bh}`}
                    type="button"
                    onClick={() => setBoyut([bw, bh])}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs tabular",
                      aktif ? "bg-primary font-semibold text-primary-foreground" : "border bg-card hover:bg-accent",
                    )}
                  >
                    {bw}×{bh}
                  </button>
                );
              })}
            </div>
          </div>

          {oge.wid === "kpi-personel" && (
            <div className="space-y-1">
              <Label className="text-xs">Gösterilen Metrik</Label>
              <select
                value={String(ayar.metrik ?? "puantaj")}
                onChange={(e) => set("metrik", e.target.value)}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="puantaj">Çalışan &amp; Puantaj %</option>
                <option value="izin">İzin &amp; Avans Sayısı</option>
              </select>
            </div>
          )}

          {oge.wid === "kpi-maliyet" && (
            <div className="space-y-1">
              <Label className="text-xs">Tutar Tipi</Label>
              <select
                value={String(ayar.gosterim ?? "net")}
                onChange={(e) => set("gosterim", e.target.value)}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="net">Net Ödenecek</option>
                <option value="brut">Brüt Toplam</option>
              </select>
            </div>
          )}

          {oge.wid === "trend-grafik" && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Ay Sayısı</Label>
                <select
                  value={Number(ayar.aySayisi ?? 6)}
                  onChange={(e) => set("aySayisi", Number(e.target.value))}
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value={3}>3 ay</option>
                  <option value={6}>6 ay</option>
                  <option value={12}>12 ay</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Varsayılan Grafik</Label>
                <select
                  value={String(ayar.mod ?? "tutar")}
                  onChange={(e) => set("mod", e.target.value)}
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value="tutar">Brüt &amp; Net</option>
                  <option value="maliyet">İşveren Maliyeti</option>
                  <option value="kisi">Personel Sayısı</option>
                </select>
              </div>
            </div>
          )}

          {oge.wid === "magaza-reel-maliyet" && (
            <div className="space-y-1">
              <Label className="text-xs">Hedef Maliyet / Ciro % Eşiği</Label>
              <select
                value={Number(ayar.hedef ?? 12)}
                onChange={(e) => set("hedef", Number(e.target.value))}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value={8}>%8</option>
                <option value={10}>%10</option>
                <option value={12}>%12</option>
                <option value={15}>%15</option>
              </select>
            </div>
          )}

          {oge.wid === "hareketler" && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Varsayılan Sekme</Label>
                <select
                  value={String(ayar.sekme ?? "giris")}
                  onChange={(e) => set("sekme", e.target.value)}
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value="giris">Giriş</option>
                  <option value="cikis">Çıkış</option>
                  <option value="izin">İzin</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Satır Limiti</Label>
                <select
                  value={Number(ayar.limit ?? 5)}
                  onChange={(e) => set("limit", Number(e.target.value))}
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value={3}>3 satır</option>
                  <option value={5}>5 satır</option>
                  <option value={10}>10 satır</option>
                </select>
              </div>
            </div>
          )}

          {oge.wid === "hizli-islemler" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Gösterilecek Kısayollar</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {KISAYOL_SECENEKLERI.map((s) => {
                  const secili = Array.isArray(ayar.secili) && (ayar.secili as string[]).includes(s.id);
                  return (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded border px-2 py-1">
                      <Checkbox checked={secili} onCheckedChange={(v) => listeToggle("secili", s.id, v === true)} />
                      <span className="truncate">{s.ad}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {oge.wid === "dikkat-radari" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Açık Uyarı Türleri</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {UYARI_TURLERI.map(([kod, ad]) => {
                  const secili = Array.isArray(ayar.turler) ? (ayar.turler as string[]).includes(kod) : true;
                  return (
                    <label key={kod} className="flex cursor-pointer items-center gap-2 rounded border px-2 py-1">
                      <Checkbox checked={secili} onCheckedChange={(v) => listeToggle("turler", kod, v === true)} />
                      <span className="truncate">{ad}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {oge.wid === "tesvik-kazanci" && (
            <div className="space-y-1">
              <Label className="text-xs">Varsayılan Dönem</Label>
              <select
                value={String(ayar.donem ?? "ay")}
                onChange={(e) => set("donem", e.target.value)}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="ay">Bu Ay</option>
                <option value="yil">Yıl Toplamı</option>
              </select>
            </div>
          )}

          {oge.wid === "sube-durumlari" && (
            <div className="space-y-1">
              <Label className="text-xs">Varsayılan Filtre</Label>
              <select
                value={String(ayar.filtre ?? "Tümü")}
                onChange={(e) => set("filtre", e.target.value)}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="Tümü">Tümü</option>
                <option value="Açık">Açık</option>
                <option value="Kilitli">Kilitli</option>
              </select>
            </div>
          )}

          {oge.wid === "norm-kadro" && (
            <div className="space-y-1">
              <Label className="text-xs">Varsayılan Filtre</Label>
              <select
                value={String(ayar.filtre ?? "Tümü")}
                onChange={(e) => set("filtre", e.target.value)}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="Tümü">Tümü</option>
                <option value="Eksik">Eksik</option>
                <option value="Fazla">Fazla</option>
              </select>
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
          <Button size="sm" variant="outline" className="text-destructive" onClick={() => { onKaldir(oge.oid); kapat(); }}>
            Ekrandan Kaldır
          </Button>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button>
            <Button size="sm" onClick={() => {
              onKaydet(oge.oid, { w: boyut[0], h: boyut[1], ayar: { ...ayar, baslik: baslik.trim() || tanim.ad } });
              kapat();
            }}>
              Uygula
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

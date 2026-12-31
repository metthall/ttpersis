/**
 * Parametreler > Ödeme Kodları: sayısal veya alfanümerik ödeme tipi kodları (335, 196, 195, HUZ vb.).
 * Benzersiz finans ödeme kodu `FNS-<KOD>-<SICIL>-<SIRA4>` biçiminde üretilir.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import type { OdemeKoduSatiri } from "../../../../shared/api";
import { grupYetkisi, islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";
import { Onay } from "@/components/Onay";
import { TabloKapsayici } from "@/components/TabloKapsayici";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const AKBANK_TIPLERI: ReadonlyArray<[string, string]> = [
  ["00", "Maaş Ödemesi"],
  ["05", "Avans Ödemesi"],
  ["07", "Kıdem Tazminatı"],
  ["10", "Prim Ödemesi"],
  ["14", "İkramiye"],
  ["17", "Mesai"],
  ["24", "İş Avansı"],
  ["36", "İhbar Tazminatı"],
  ["39", "Kıdem & İhbar"],
  ["43", "İzin Ödemesi"],
  ["45", "Huzur Hakkı"],
];

function OdemeKoduFormModal({
  kayit,
  kapat,
  kaydedildi,
}: {
  kayit: OdemeKoduSatiri | null;
  kapat: () => void;
  kaydedildi: () => Promise<void>;
}) {
  const saltOkunur = useSaltOkunur();
  const yazabilir = !saltOkunur && islemIzni("parametre.yaz") && grupYetkisi();
  const [kod, setKod] = useState(kayit?.kod ?? "");
  const [ad, setAd] = useState(kayit?.ad ?? "");
  const [bankaIslemTipi, setBankaIslemTipi] = useState(kayit?.bankaIslemTipi ?? "");
  const [sira, setSira] = useState(String(kayit?.sira ?? 100));
  const [varsayilan, setVarsayilan] = useState(kayit?.varsayilan ?? false);
  const [aktif, setAktif] = useState(kayit?.aktif ?? true);
  const [aciklama, setAciklama] = useState(kayit?.aciklama ?? "");
  const [mesgul, setMesgul] = useState(false);

  const temizKod = kod.trim().toUpperCase();
  const ornek = temizKod ? `FNS-${temizKod}-1226-0001` : "FNS-KOD-1226-0001";

  const kaydet = async () => {
    if (!yazabilir) return;
    if (!/^[A-Z0-9_-]{1,16}$/.test(temizKod)) {
      return void toast.error("Kod 1–16 karakter, yalnız büyük harf, rakam, '-' veya '_' içerebilir (örn. 335, HUZ)");
    }
    if (!ad.trim()) return void toast.error("Ödeme kodu adı zorunlu");
    setMesgul(true);
    try {
      await window.api["odemeKodu:kaydet"]({
        id: kayit?.id,
        kod: temizKod,
        ad: ad.trim(),
        bankaIslemTipi: bankaIslemTipi.trim() || null,
        varsayilan,
        aktif,
        sira: Math.max(0, Math.round(Number(sira) || 0)),
        aciklama: aciklama.trim() || null,
      });
      toast.success(kayit ? "Ödeme kodu güncellendi" : "Ödeme kodu eklendi");
      await kaydedildi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{kayit ? "Ödeme Kodunu Düzenle" : "Yeni Ödeme Kodu"}</DialogTitle>
          <DialogDescription>
            Sayısal veya alfanümerik kod tanımlayabilirsiniz. Örnek işlem kodu: <span className="font-mono font-semibold text-foreground">{ornek}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <Label className="text-xs">Kod *</Label>
              <Input
                className="h-8 font-mono uppercase"
                placeholder="335, 196, HUZ…"
                value={kod}
                maxLength={16}
                disabled={!yazabilir}
                onChange={(e) => setKod(e.target.value.toUpperCase())}
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Sıra</Label>
              <Input
                className="h-8 tabular"
                type="number"
                min={0}
                value={sira}
                disabled={!yazabilir}
                onChange={(e) => setSira(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Ad *</Label>
            <Input className="h-8" placeholder="Örn. Huzur Hakkı" value={ad} disabled={!yazabilir} onChange={(e) => setAd(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Banka İşlem Tipi (isteğe bağlı)</Label>
            <Input
              className="h-8 font-mono"
              placeholder="Örn. 00, 05, 24, 45"
              value={bankaIslemTipi}
              maxLength={10}
              disabled={!yazabilir}
              onChange={(e) => setBankaIslemTipi(e.target.value)}
            />
            <div className="flex flex-wrap gap-1 pt-0.5">
              {AKBANK_TIPLERI.map(([tKod, tAd]) => (
                <button
                  key={tKod}
                  type="button"
                  disabled={!yazabilir}
                  className={cn(
                    "rounded border px-1.5 py-0.5 text-[10px] transition-colors hover:bg-muted",
                    bankaIslemTipi === tKod && "border-primary bg-primary/10 text-primary font-medium",
                  )}
                  onClick={() => setBankaIslemTipi(tKod)}
                >
                  {tKod} {tAd}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Açıklama</Label>
            <Input className="h-8" placeholder="Kısa açıklama" value={aciklama} disabled={!yazabilir} onChange={(e) => setAciklama(e.target.value)} />
          </div>
          <div className="flex items-center gap-5 pt-1">
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={varsayilan} disabled={!yazabilir} onCheckedChange={(v) => setVarsayilan(v === true)} />
              Varsayılan ödeme kodu
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={aktif} disabled={!yazabilir} onCheckedChange={(v) => setAktif(v === true)} />
              Aktif
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>İptal</Button>
          {yazabilir && (
            <Button size="sm" disabled={mesgul} onClick={() => void kaydet()}>
              Kaydet
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OdemeKodlari() {
  const saltOkunur = useSaltOkunur();
  const yazabilir = !saltOkunur && islemIzni("parametre.yaz") && grupYetkisi();
  const [liste, setListe] = useState<OdemeKoduSatiri[]>([]);
  const [duzenlenen, setDuzenlenen] = useState<{ acik: boolean; kayit: OdemeKoduSatiri | null }>({ acik: false, kayit: null });
  const [silinecek, setSilinecek] = useState<OdemeKoduSatiri | null>(null);

  const yukle = useCallback(async () => {
    setListe(await window.api["odemeKodu:liste"]());
  }, []);

  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  const silOnayla = async () => {
    if (!silinecek || !yazabilir) return;
    try {
      await window.api["odemeKodu:sil"](silinecek.id);
      toast.success(`"${silinecek.kod}" ödeme kodu silindi`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSilinecek(null);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          Maaş ödeme listesinde her kayıt <span className="font-mono font-semibold text-foreground">FNS-&lt;KOD&gt;-&lt;SICIL&gt;-&lt;SIRA4&gt;</span> biçiminde benzersiz işlem kodu alır.
        </div>
        {yazabilir && (
          <Button size="sm" onClick={() => setDuzenlenen({ acik: true, kayit: null })}>
            <Plus className="size-3.5" /> Yeni Ödeme Kodu
          </Button>
        )}
      </div>

      <TabloKapsayici baslik="Ödeme Kodları" satirSayisi={liste.length} sinif="min-h-0 flex-1">
        <table className="tablo">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="w-28">Kod</th>
              <th>Ad</th>
              <th className="w-32 orta">Banka Tipi</th>
              <th className="w-52">Örnek İşlem Kodu</th>
              <th className="w-24 orta">Durum</th>
              <th>Açıklama</th>
              {yazabilir && <th className="w-24 sag">İşlem</th>}
            </tr>
          </thead>
          <tbody>
            {liste.length === 0 ? (
              <tr><td colSpan={yazabilir ? 7 : 6} className="orta text-muted-foreground">Tanımlı ödeme kodu yok</td></tr>
            ) : (
              liste.map((k) => (
                <tr key={k.id} className={cn(!k.aktif && "opacity-60")}>
                  <td className="font-mono font-semibold">
                    <span className="inline-flex items-center gap-1">
                      {k.kod}
                      {k.varsayilan && <span title="Varsayılan"><Star className="size-3 fill-amber-400 text-amber-500" /></span>}
                    </span>
                  </td>
                  <td className="font-medium">{k.ad}</td>
                  <td className="orta font-mono text-xs">{k.bankaIslemTipi || "—"}</td>
                  <td className="font-mono text-xs text-muted-foreground">FNS-{k.kod}-1226-0001</td>
                  <td className="orta">
                    <Badge variant={k.aktif ? "secondary" : "outline"} className="text-[10px]">
                      {k.aktif ? "Aktif" : "Pasif"}
                    </Badge>
                  </td>
                  <td className="text-xs text-muted-foreground">{k.aciklama || "—"}</td>
                  {yazabilir && (
                    <td className="sag">
                      <div className="inline-flex items-center gap-0.5">
                        <Button size="icon" variant="ghost" className="size-7" title="Düzenle" onClick={() => setDuzenlenen({ acik: true, kayit: k })}>
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-7 text-destructive" title="Sil" onClick={() => setSilinecek(k)}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TabloKapsayici>

      {duzenlenen.acik && (
        <OdemeKoduFormModal
          kayit={duzenlenen.kayit}
          kapat={() => setDuzenlenen({ acik: false, kayit: null })}
          kaydedildi={yukle}
        />
      )}

      {silinecek && (
        <Onay
          acik
          baslik={`"${silinecek.kod}" ödeme kodunu sil`}
          aciklama={`${silinecek.ad} ödeme kodu silinsin mi? Mevcut ödeme sütunlarında kullanılıyorsa silme reddedilir; pasife alabilirsiniz.`}
          onayMetni="Sil"
          yikici
          kapat={() => setSilinecek(null)}
          onayla={silOnayla}
        />
      )}
    </div>
  );
}

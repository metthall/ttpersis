import { useState } from "react";
import { Building2, ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Firma } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Onay } from "@/components/Onay";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "../../lib/alan-izin";

export interface MarkaKayit {
  renk: string | null;
  altBilgi: string | null;
  logo: string | null;
}

export function MarkaKitiSekmesi({
  firmalar,
  markalar,
  yazar: disYazar,
  yenile,
}: {
  firmalar: Firma[];
  markalar: Record<number, MarkaKayit>;
  yazar: boolean;
  yenile: () => Promise<void>;
}) {
  const yazar = disYazar && islemIzni("parametre.yaz");
  const [duzenlenen, setDuzenlenen] = useState<Firma | null>(null);
  const [silinecekLogoFirma, setSilinecekLogoFirma] = useState<Firma | null>(null);
  const [renk, setRenk] = useState("#1E3A5F");
  const [altBilgi, setAltBilgi] = useState("");
  const [kaydediyor, setKaydediyor] = useState(false);

  const ac = (f: Firma) => {
    const m = markalar[f.id];
    setDuzenlenen(f);
    setRenk(m?.renk ?? "#1E3A5F");
    setAltBilgi(m?.altBilgi ?? "");
  };

  const kaydet = async () => {
    if (!duzenlenen) return;
    setKaydediyor(true);
    try {
      await window.api["marka:kaydet"](duzenlenen.id, { renk: renk.trim() || null, altBilgi: altBilgi.trim() || null });
      await yenile();
      toast.success(`${duzenlenen.kod} marka ayarları kaydedildi.`);
      setDuzenlenen(null);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediyor(false);
    }
  };

  const logoYukle = async (firmaId: number) => {
    try {
      const ok = await window.api["marka:logoSec"](firmaId);
      if (ok) {
        await yenile();
        toast.success("Logo güncellendi.");
      }
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const logoSil = async (firmaId: number) => {
    try {
      await window.api["marka:logoSil"](firmaId);
      await yenile();
      toast.success("Logo kaldırıldı.");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mb-4">
        <h1 className="text-lg font-bold tracking-tight">Marka Kiti &amp; Firma Profilleri</h1>
        <p className="text-xs text-muted-foreground">
          Logo, vurgu rengi ve altbilgiler firmanın ortak marka ayarlarından okunur; şablon ve rapor çıktılarında birlikte kullanılır.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {firmalar.map((f) => {
          const m = markalar[f.id];
          return (
            <div key={f.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  {m?.logo ? (
                    <img src={m.logo} alt={f.unvan} className="h-10 w-16 rounded border bg-white object-contain p-1" />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-secondary text-muted-foreground">
                      <Building2 className="size-5" />
                    </div>
                  )}
                  <div>
                    <div className="font-semibold">{f.kod}</div>
                    <div className="text-xs text-muted-foreground">{f.unvan}</div>
                  </div>
                </div>
                <span className="h-5 w-5 shrink-0 rounded border" style={{ backgroundColor: m?.renk ?? "#1E3A5F" }} title={m?.renk ?? "Varsayılan"} />
              </div>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                {f.adres && <div>{f.adres}</div>}
                <div>{[f.eposta, f.telefon].filter(Boolean).join(" · ") || "İletişim bilgisi Firmalar ekranından girilir."}</div>
                {m?.altBilgi && <div className="mt-1 rounded bg-secondary/70 p-2 text-[11px] text-foreground">{m.altBilgi}</div>}
              </div>
              {yazar && (
                <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                  <Button size="sm" variant="outline" onClick={() => ac(f)}>Düzenle</Button>
                  <Button size="sm" variant="outline" onClick={() => void logoYukle(f.id)}><ImagePlus className="size-3.5" /> Logo</Button>
                  {m?.logo && (
                    <Button size="sm" variant="ghost" className="text-destructive" title="Logoyu kaldır" onClick={() => setSilinecekLogoFirma(f)}><Trash2 className="size-3.5" /></Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {!firmalar.length && <p className="text-sm text-muted-foreground">Erişilebilir firma kaydı bulunamadı.</p>}
      </div>

      {duzenlenen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setDuzenlenen(null)}>
          <div className="w-full max-w-md space-y-3 rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold">{duzenlenen.kod} — Marka &amp; Antet Ayarları</h3>
            <div className="space-y-1">
              <Label>Ticari Unvan (salt okunur)</Label>
              <Input readOnly value={duzenlenen.unvan} className="bg-secondary/50" />
            </div>
            <div className="space-y-1">
              <Label>Vurgu Rengi</Label>
              <div className="flex items-center gap-2">
                <input type="color" className="h-9 w-12 cursor-pointer rounded border bg-secondary p-0.5" value={renk} onChange={(e) => setRenk(e.target.value.toUpperCase())} />
                <Input value={renk} onChange={(e) => setRenk(e.target.value.toUpperCase())} className="font-mono" />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Belge Altbilgisi</Label>
              <Textarea rows={3} maxLength={400} value={altBilgi} onChange={(e) => setAltBilgi(e.target.value)} placeholder="Adres, e-posta, telefon (en çok 400 karakter)" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDuzenlenen(null)}>Vazgeç</Button>
              <Button disabled={kaydediyor} onClick={() => void kaydet()}>{kaydediyor ? "Kaydediliyor..." : "Kaydet"}</Button>
            </div>
          </div>
        </div>
      )}

      <Onay
        acik={silinecekLogoFirma !== null}
        kapat={() => setSilinecekLogoFirma(null)}
        baslik="Logoyu Kaldır"
        aciklama={<span><strong>{silinecekLogoFirma?.kod}</strong> firmasının logosunu kaldırmak istediğinize emin misiniz?</span>}
        onayMetni="Kaldır"
        onayla={() => silinecekLogoFirma ? logoSil(silinecekLogoFirma.id) : undefined}
      />
    </div>
  );
}

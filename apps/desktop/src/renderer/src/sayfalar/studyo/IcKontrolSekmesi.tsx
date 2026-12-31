import { useMemo, useState } from "react";
import { CheckCircle2, FileText, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { STUDYO_TURLERI } from "@bordro/db/belge-saf";
import type { IcKontrolBulgusu, IcKontrolRaporu } from "@bordro/db/tipler";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";

export interface IcKontrolSekmesiProps {
  rapor: IcKontrolRaporu;
  onYenile: () => Promise<void>;
  onIncele: (b: IcKontrolBulgusu) => void;
}

const SEVIYE_SINIF: Record<IcKontrolBulgusu["seviye"], string> = {
  HATA: "bg-destructive/15 text-destructive border-destructive/30",
  EKSIK: "bg-warning/15 text-warning border-warning/30",
  KONTROL: "bg-info/15 text-info border-info/30",
};

const SEVIYE_ETIKET: Record<IcKontrolBulgusu["seviye"], string> = {
  HATA: "Hata",
  EKSIK: "Eksik",
  KONTROL: "Kontrol",
};

export function IcKontrolSekmesi(p: IcKontrolSekmesiProps) {
  const yazar = islemIzni("parametre.yaz");
  const [filtre, setFiltre] = useState<"TUMU" | "HATA" | "EKSIK" | "KONTROL">("TUMU");
  const [islenenId, setIslenenId] = useState<string | null>(null);

  const bulgular = useMemo(
    () => (filtre === "TUMU" ? p.rapor.bulgular : p.rapor.bulgular.filter((x) => x.seviye === filtre)),
    [p.rapor.bulgular, filtre],
  );

  const onayla = async (b: IcKontrolBulgusu) => {
    if (!b.onayTuru) return;
    const anahtar = `${b.belgeId}-${b.onayTuru}`;
    setIslenenId(anahtar);
    try {
      await window.api["studyo:belgeOnayla"]({ id: b.belgeId, tur: b.onayTuru });
      await p.onYenile();
      toast.success(b.onayTuru === "YK" ? `${b.kod} için YK onayı verildi.` : `${b.kod} iç kontrol onayı güncellendi.`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setIslenenId(null);
    }
  };

  const yonetisimTurleri = useMemo(
    () => STUDYO_TURLERI.filter((t) => t.ykOnay || t.evrakNumarali || t.icKontrol),
    [],
  );

  return (
    <div className="flex h-full min-h-0 w-full max-w-full min-w-0 flex-col gap-3 overflow-y-auto bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold tracking-tight">İç Kontrol &amp; Uyum Radarı</h1>
          <p className="text-xs text-muted-foreground">Envanter belgelerinde yayın tarihi, YK onayı, şablon bağı ve SHA-256 parmak izi kontrolleri.</p>
        </div>
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => void p.onYenile()}>
          Yeniden Tara
        </Button>
      </div>

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <button type="button" onClick={() => setFiltre("TUMU")} className={cn("rounded-lg border bg-card p-3 text-left transition-colors", filtre === "TUMU" && "border-primary")}>
          <div className="text-[11px] text-muted-foreground">Toplam / Uyumlu</div>
          <div className="mt-1 text-xl font-bold">{p.rapor.ozet.toplamBelge} <span className="text-sm font-medium text-success">({p.rapor.ozet.uyumlu} uyumlu)</span></div>
        </button>
        <button type="button" onClick={() => setFiltre("HATA")} className={cn("rounded-lg border bg-card p-3 text-left transition-colors", filtre === "HATA" && "border-destructive")}>
          <div className="text-[11px] text-muted-foreground">Kritik Hata</div>
          <div className="mt-1 text-xl font-bold text-destructive">{p.rapor.ozet.hata}</div>
        </button>
        <button type="button" onClick={() => setFiltre("EKSIK")} className={cn("rounded-lg border bg-card p-3 text-left transition-colors", filtre === "EKSIK" && "border-warning")}>
          <div className="text-[11px] text-muted-foreground">Eksik Bilgi / Onay</div>
          <div className="mt-1 text-xl font-bold text-warning">{p.rapor.ozet.eksik}</div>
        </button>
        <button type="button" onClick={() => setFiltre("KONTROL")} className={cn("rounded-lg border bg-card p-3 text-left transition-colors", filtre === "KONTROL" && "border-info")}>
          <div className="text-[11px] text-muted-foreground">İç Kontrol Bekleyen</div>
          <div className="mt-1 text-xl font-bold text-info">{p.rapor.ozet.kontrol}</div>
        </button>
      </div>

      {/* Bulgular */}
      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-2.5 text-xs font-semibold">
          <span>Bulgular ({bulgular.length})</span>
          {filtre !== "TUMU" && (
            <button type="button" className="text-primary hover:underline" onClick={() => setFiltre("TUMU")}>Tümünü Göster</button>
          )}
        </div>
        {bulgular.length ? bulgular.map((b, i) => (
          <div key={`${b.belgeId}-${b.onayTuru ?? b.seviye}-${i}`} className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs first:border-t-0">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold", SEVIYE_SINIF[b.seviye])}>
                {SEVIYE_ETIKET[b.seviye]}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-primary">{b.kod}</span>
                  <span className="truncate font-semibold">{b.ad}</span>
                </div>
                <div className="mt-0.5 text-muted-foreground">{b.mesaj}</div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {yazar && b.onayTuru && (
                <Button
                  size="sm"
                  className="h-7 text-[11px]"
                  disabled={islenenId === `${b.belgeId}-${b.onayTuru}`}
                  onClick={() => void onayla(b)}
                >
                  <CheckCircle2 className="size-3" /> {b.onayTuru === "YK" ? "YK Onayı Ver" : "İç Kontrol Onayla"}
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => p.onIncele(b)}>
                <FileText className="size-3" /> İncele
              </Button>
            </div>
          </div>
        )) : (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-xs">
            <ShieldCheck className="size-8 text-success" />
            <div className="font-semibold text-success">
              {p.rapor.ozet.toplamBelge ? "Tüm aktif belgeler kurumsal uyum kurallarından geçti." : "Henüz envanter belgesi eklenmemiş."}
            </div>
          </div>
        )}
      </div>

      {/* Yönetişim Kural Matrisi */}
      <div className="rounded-lg border bg-card p-3 text-xs">
        <div className="mb-2 font-semibold">Belge Türü Yönetişim Kuralları</div>
        <div className="flex flex-wrap gap-1.5">
          {yonetisimTurleri.map((t) => (
            <div key={t.kod} className="inline-flex items-center gap-1.5 rounded-md border bg-secondary/40 px-2 py-1">
              <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white" style={{ backgroundColor: t.renk }}>{t.kod}</span>
              <span className="font-medium">{t.etiket}</span>
              {t.ykOnay && <span className="rounded bg-warning/20 px-1 text-[10px] text-warning">YK</span>}
              {t.evrakNumarali && <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">Evrak No</span>}
              {t.icKontrol && <span className="rounded bg-info/20 px-1 text-[10px] text-info">İç Kontrol</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

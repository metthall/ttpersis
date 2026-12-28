/** Bordro Çıktı Merkezi: kapsam (seçili kişiler / tüm dönem), çıktı türü ve 5 bordro tasarımı seçici penceresi. */
import { useEffect, useState } from "react";
import {
  Check,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  Printer,
  Receipt,
  Terminal,
  UserSquare2,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { BordroCiktiTasarimi } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TASARIM_ANAHTARI = "bordro.cikti.tasarim";

interface TasarimBilgisi {
  kod: BordroCiktiTasarimi;
  ad: string;
  yon: string;
  ozet: string;
  ikon: LucideIcon;
  mono?: boolean;
}

export const BORDRO_TASARIMLARI: TasarimBilgisi[] = [
  {
    kod: "klasik_yatay",
    ad: "Klasik İcmal",
    yon: "A4 Yatay",
    ozet: "İki satırlı standart bordro tablosu ve şube icmali",
    ikon: LayoutGrid,
  },
  {
    kod: "ozet_dikey",
    ad: "Yönetici Özeti",
    yon: "A4 Dikey",
    ozet: "Üst KPI kartları, kompakt dikey özet tablo ve kısa icmal",
    ikon: FileText,
  },
  {
    kod: "detayli_yatay",
    ad: "Tam Detaylı Döküm",
    yon: "A4 Yatay",
    ozet: "Kanun no, tüm kalem dökümleri, matrah ve SGK devirleri",
    ikon: Printer,
  },
  {
    kod: "kisi_bordro_dikey",
    ad: "Kişi Bazlı Resmi Bordro",
    yon: "A4 Dikey",
    ozet: "Kişi başı tam sayfa resmi döküm, matrahlar ve çift imza",
    ikon: UserSquare2,
  },
  {
    kod: "nokta_vuruslu",
    ad: "Nokta Vuruşlu (ASCII)",
    yon: "A4 Yatay · Consolas",
    ozet: "Klasik sürekli form dot-matrix ASCII kutu tasarım",
    ikon: Terminal,
    mono: true,
  },
];

function sonTasarimOku(): BordroCiktiTasarimi {
  try {
    const v = localStorage.getItem(TASARIM_ANAHTARI) as BordroCiktiTasarimi | null;
    if (v && BORDRO_TASARIMLARI.some((t) => t.kod === v)) return v;
  } catch { /* yok */ }
  return "klasik_yatay";
}

export interface BordroCiktiModalProps {
  acik: boolean;
  kapat: () => void;
  donemEtiketi: string;
  firmaKod: string;
  varsayilanTur: "dokum" | "pusula" | "excel";
  seciliKisiler: Array<{ id: number; ad: string }>;
  toplamKisi: number;
  uretiliyor: boolean;
  olustur: (tur: "dokum" | "pusula" | "excel", personelIdler: number[] | undefined, tasarim: BordroCiktiTasarimi) => Promise<void>;
}

export function BordroCiktiModal({
  acik,
  kapat,
  donemEtiketi,
  firmaKod,
  varsayilanTur,
  seciliKisiler,
  toplamKisi,
  uretiliyor,
  olustur,
}: BordroCiktiModalProps) {
  const [tur, setTur] = useState<"dokum" | "pusula" | "excel">(varsayilanTur);
  const [kapsam, setKapsam] = useState<"secili" | "tumu">(seciliKisiler.length ? "secili" : "tumu");
  const [tasarim, setTasarim] = useState<BordroCiktiTasarimi>(sonTasarimOku);

  useEffect(() => {
    if (!acik) return;
    setTur(varsayilanTur);
    setKapsam(seciliKisiler.length > 0 ? "secili" : "tumu");
  }, [acik, varsayilanTur, seciliKisiler.length]);

  useEffect(() => {
    if (!acik) return;
    const dinle = (e: KeyboardEvent) => {
      if (e.key === "Escape") kapat();
    };
    window.addEventListener("keydown", dinle);
    return () => window.removeEventListener("keydown", dinle);
  }, [acik, kapat]);

  if (!acik) return null;

  const tasarimSec = (kod: BordroCiktiTasarimi) => {
    setTasarim(kod);
    try { localStorage.setItem(TASARIM_ANAHTARI, kod); } catch { /* sessiz */ }
  };

  const gonder = async () => {
    const idler = kapsam === "secili" && seciliKisiler.length > 0
      ? seciliKisiler.map((k) => k.id)
      : undefined;
    await olustur(tur, idler, tasarim);
    kapat();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Bordro Çıktı Merkezi"
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[1px]" onClick={kapat} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b bg-muted/35 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Printer className="size-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold">Bordro Çıktı Merkezi</h2>
              <p className="text-[11px] text-muted-foreground">{firmaKod} · {donemEtiketi}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={kapat}
            className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Kapat (Esc)"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {/* 1. Kapsam */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-foreground">Kapsam</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={!seciliKisiler.length}
                onClick={() => setKapsam("secili")}
                className={cn(
                  "flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-colors",
                  !seciliKisiler.length && "cursor-not-allowed opacity-50",
                  kapsam === "secili" && seciliKisiler.length
                    ? "border-primary bg-primary/[0.08]"
                    : "border-border bg-card hover:bg-accent/50",
                )}
              >
                <div className="flex w-full items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="size-3.5 text-primary" />
                    Seçili Kişiler ({seciliKisiler.length} kişi)
                  </span>
                  {kapsam === "secili" && seciliKisiler.length > 0 && <Check className="size-3.5 text-primary" />}
                </div>
                {seciliKisiler.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {seciliKisiler.slice(0, 4).map((k) => (
                      <span key={k.id} className="rounded bg-muted px-1.5 py-px text-[10.5px] font-medium text-foreground">
                        {k.ad}
                      </span>
                    ))}
                    {seciliKisiler.length > 4 && (
                      <span className="rounded bg-primary/12 px-1.5 py-px text-[10.5px] font-semibold text-primary">
                        +{seciliKisiler.length - 4} kişi
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground">Seçili satır yok; önce kişi seçin veya sağ tıklayın.</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setKapsam("tumu")}
                className={cn(
                  "flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-colors",
                  kapsam === "tumu"
                    ? "border-primary bg-primary/[0.08]"
                    : "border-border bg-card hover:bg-accent/50",
                )}
              >
                <div className="flex w-full items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="size-3.5 text-muted-foreground" />
                    Tüm Dönem ({toplamKisi} kişi)
                  </span>
                  {kapsam === "tumu" && <Check className="size-3.5 text-primary" />}
                </div>
                <span className="text-[11px] text-muted-foreground">Bu dönemdeki tüm personel ve şube toplamları dahil edilir.</span>
              </button>
            </div>
          </div>

          {/* 2. Çıktı Türü */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-foreground">Çıktı Türü</div>
            <div className="grid grid-cols-3 gap-2">
              {([
                ["dokum", "Bordro Dökümü", "PDF", FileText],
                ["pusula", "Ücret Pusulası", "PDF · 2/sayfa", Receipt],
                ["excel", "Excel Tablosu", ".xlsx", FileSpreadsheet],
              ] as const).map(([kod, ad, alt, Ikon]) => (
                <button
                  key={kod}
                  type="button"
                  onClick={() => setTur(kod)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
                    tur === kod
                      ? "border-primary bg-primary/[0.08] text-primary"
                      : "border-border bg-card text-foreground hover:bg-accent/50",
                  )}
                >
                  <Ikon className="size-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{ad}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{alt}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Bordro Tasarımı (sadece döküm için) */}
          {tur === "dokum" && (
            <div>
              <div className="mb-1.5 text-xs font-semibold text-foreground">Bordro Tasarımı</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BORDRO_TASARIMLARI.map((t) => {
                  const Ikon = t.ikon;
                  const secili = tasarim === t.kod;
                  return (
                    <button
                      key={t.kod}
                      type="button"
                      data-cikti-tasarim={t.kod}
                      onClick={() => tasarimSec(t.kod)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors",
                        secili
                          ? "border-primary bg-primary/[0.08]"
                          : "border-border bg-card hover:bg-accent/50",
                        t.mono && "sm:col-span-2",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                          secili ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                        )}
                      >
                        <Ikon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className={cn("text-xs font-semibold text-foreground", t.mono && "font-mono")}>
                            {t.ad}
                          </span>
                          <span className={cn("rounded-full border px-1.5 py-px text-[10px] font-medium", secili ? "border-primary/35 bg-primary/12 text-primary" : "border-border bg-muted/60 text-muted-foreground")}>
                            {t.yon}
                          </span>
                        </div>
                        <p className={cn("mt-0.5 text-[11px] text-muted-foreground", t.mono && "font-mono text-[10.5px]")}>
                          {t.ozet}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t bg-muted/25 px-4 py-2.5">
          <span className="text-[11px] text-muted-foreground">
            {kapsam === "secili" && seciliKisiler.length
              ? `Yalnızca seçili ${seciliKisiler.length} kişi basılacak`
              : `Toplam ${toplamKisi} kişi basılacak`}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={kapat}>İptal</Button>
            <Button size="sm" data-cikti-olustur disabled={uretiliyor} onClick={() => void gonder()}>
              <Printer className="size-3.5" /> {uretiliyor ? "Oluşturuluyor…" : "Çıktı Oluştur"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

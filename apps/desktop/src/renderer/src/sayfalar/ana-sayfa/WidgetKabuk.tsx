/** Ortak Widget Çerçevesi: Hata sınırı (ErrorBoundary), başlık, kapsam rozeti, ⚙️ ayarlar ve Düzenle modu kontrolleri. */
import { Component, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, GripVertical, Settings2, Trash2, X } from "lucide-react";
import type { AnaWidgetOgesi } from "../../../../shared/api";
import { cn } from "@/lib/utils";
import { IZGARA_MAX_SATIR, IZGARA_SUTUN } from "./izgara";
import type { WidgetTanimi } from "./tipler";

class WidgetHataSiniri extends Component<{ children: ReactNode; anahtar: string }, { hata: string | null; anahtar: string }> {
  state = { hata: null as string | null, anahtar: this.props.anahtar };
  static getDerivedStateFromError(e: unknown) {
    return { hata: e instanceof Error ? e.message : String(e) };
  }
  static getDerivedStateFromProps(p: { anahtar: string }, s: { anahtar: string }) {
    return p.anahtar !== s.anahtar ? { hata: null, anahtar: p.anahtar } : null;
  }
  render() {
    if (this.state.hata) {
      return (
        <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-destructive/40 p-3 text-center text-xs text-destructive">
          Bu widget yüklenemedi: {this.state.hata}
        </div>
      );
    }
    return this.props.children;
  }
}

export function WidgetKabuk({
  oge,
  tanim,
  x,
  y,
  duzenleModu,
  masaustuIzgara,
  ilk,
  son,
  surukleniyor,
  suruklemeOfset,
  boyutlaniyor,
  ustRozet,
  kapsamEtiketi,
  onBoyut,
  onYonTasi,
  onAyar,
  onSil,
  onSurukleBasla,
  onBoyutSurukleBasla,
  children,
}: {
  oge: AnaWidgetOgesi;
  tanim: WidgetTanimi;
  x: number;
  y: number;
  duzenleModu: boolean;
  masaustuIzgara: boolean;
  ilk: boolean;
  son: boolean;
  surukleniyor: boolean;
  suruklemeOfset?: { dx: number; dy: number } | null;
  boyutlaniyor?: boolean;
  ustRozet?: ReactNode;
  kapsamEtiketi?: string | null;
  onBoyut: (w: number, h: number) => void;
  onYonTasi: (dx: number, dy: number) => void;
  onAyar: () => void;
  onSil: () => void;
  onSurukleBasla: (e: PointerEvent<HTMLElement>) => void;
  onBoyutSurukleBasla: (e: PointerEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  const Ikon = tanim.ikon;
  const baslik = typeof oge.ayar.baslik === "string" && oge.ayar.baslik.trim() ? oge.ayar.baslik : tanim.ad;
  const mdW = oge.w >= 18 ? 8 : 4;
  const presetVarMi = tanim.boyutlar.some(([bw, bh]) => bw === oge.w && bh === oge.h);

  const izgaraStil = {
    "--gx": x,
    "--gy": y,
    "--gw": oge.w,
    "--gh": oge.h,
    "--mh": Math.max(1, Math.ceil(oge.h / 4)),
    "--mobile-h": `${oge.h * 37 - 12}px`,
    ...(suruklemeOfset ? { transform: `translate3d(${suruklemeOfset.dx}px, ${suruklemeOfset.dy}px, 0)` } : {}),
  } as CSSProperties;

  const suruklemeKontrol = (e: PointerEvent<HTMLElement>) => {
    if (!duzenleModu || !masaustuIzgara) return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    onSurukleBasla(e);
  };

  return (
    <section
      className={cn(
        "ana-bento-card overflow-hidden",
        duzenleModu && "ring-1 ring-border",
        surukleniyor && "surukleniyor",
        boyutlaniyor && "boyutlaniyor",
      )}
      style={izgaraStil}
      data-md-w={mdW}
      data-h={oge.h}
    >
      {duzenleModu && (
        <div
          onPointerDown={suruklemeKontrol}
          className={cn(
            "flex flex-wrap items-center gap-1 border-b bg-muted/45 px-2.5 py-1.5 text-[11px]",
            masaustuIzgara && "cursor-grab active:cursor-grabbing touch-none",
          )}
        >
          <span className="text-muted-foreground" title="İstediğiniz bloğa sürükleyerek taşıyın">
            <GripVertical className="size-3.5" />
          </span>
          {masaustuIzgara ? (
            <>
              <button
                type="button"
                disabled={x <= 1}
                onClick={() => onYonTasi(-1, 0)}
                className="rounded border bg-card p-0.5 hover:bg-accent disabled:opacity-35"
                title="1 sütun sola taşı"
                aria-label="1 sütun sola taşı"
              >
                <ArrowLeft className="size-3" />
              </button>
              <button
                type="button"
                disabled={x + oge.w - 1 >= IZGARA_SUTUN}
                onClick={() => onYonTasi(1, 0)}
                className="rounded border bg-card p-0.5 hover:bg-accent disabled:opacity-35"
                title="1 sütun sağa taşı"
                aria-label="1 sütun sağa taşı"
              >
                <ArrowRight className="size-3" />
              </button>
              <button
                type="button"
                disabled={y <= 1}
                onClick={() => onYonTasi(0, -1)}
                className="rounded border bg-card p-0.5 hover:bg-accent disabled:opacity-35"
                title="1 satır yukarı taşı"
                aria-label="1 satır yukarı taşı"
              >
                <ArrowUp className="size-3" />
              </button>
              <button
                type="button"
                disabled={y >= IZGARA_MAX_SATIR}
                onClick={() => onYonTasi(0, 1)}
                className="rounded border bg-card p-0.5 hover:bg-accent disabled:opacity-35"
                title="1 satır aşağı taşı"
                aria-label="1 satır aşağı taşı"
              >
                <ArrowDown className="size-3" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={ilk}
                onClick={() => onYonTasi(0, -1)}
                className="rounded border bg-card p-0.5 hover:bg-accent disabled:opacity-35"
                title="Öne al"
                aria-label="Öne al"
              >
                <ArrowUp className="size-3" />
              </button>
              <button
                type="button"
                disabled={son}
                onClick={() => onYonTasi(0, 1)}
                className="rounded border bg-card p-0.5 hover:bg-accent disabled:opacity-35"
                title="Sona al"
                aria-label="Sona al"
              >
                <ArrowDown className="size-3" />
              </button>
            </>
          )}
          <div className="ml-1 flex flex-wrap items-center gap-0.5">
            {tanim.boyutlar.map(([bw, bh]) => {
              const aktif = oge.w === bw && oge.h === bh;
              return (
                <button
                  key={`${bw}x${bh}`}
                  type="button"
                  aria-pressed={aktif}
                  aria-label={`${bw} sütun, ${bh} satır boyut`}
                  onClick={() => onBoyut(bw, bh)}
                  className={cn(
                    "rounded px-1.5 py-0.5 tabular",
                    aktif
                      ? "bg-primary font-semibold text-primary-foreground"
                      : "border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {bw}×{bh}
                </button>
              );
            })}
            {!presetVarMi && (
              <span className="rounded bg-primary px-1.5 py-0.5 font-semibold tabular text-primary-foreground">
                {oge.w}×{oge.h}
              </span>
            )}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={onAyar}
              className="rounded border bg-card p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              title="Widget ayarları"
              aria-label="Widget ayarları"
            >
              <Settings2 className="size-3" />
            </button>
            <button
              type="button"
              onClick={onSil}
              className="rounded border bg-card p-1 text-destructive hover:bg-destructive/10"
              title="Ekrandan kaldır"
              aria-label="Ekrandan kaldır"
            >
              <X className="size-3" />
            </button>
          </div>
        </div>
      )}

      <div
        onPointerDown={suruklemeKontrol}
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 px-3.5 pt-2.5 pb-1.5",
          duzenleModu && masaustuIzgara && "cursor-grab active:cursor-grabbing touch-none",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Ikon className="size-3.5 shrink-0 text-primary/80" />
          <h2 className="truncate text-xs font-semibold">{baslik}</h2>
          {kapsamEtiketi && (
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              {kapsamEtiketi}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {ustRozet}
          {!duzenleModu && (
            <button
              type="button"
              onClick={onAyar}
              className="rounded p-1 text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
              title="Bu widget'ı özelleştir"
              aria-label={`${baslik} ayarları`}
            >
              <Settings2 className="size-3.5" />
            </button>
          )}
          {!duzenleModu && <button type="button" onClick={onSil} className="rounded p-1 text-muted-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive" title="Widget’ı kaldır" aria-label={`${baslik} widget’ını kaldır`}><Trash2 className="size-3.5" /></button>}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden px-3.5 pb-3">
        <WidgetHataSiniri anahtar={`${oge.oid}-${oge.w}x${oge.h}-${JSON.stringify(oge.ayar)}`}>{children}</WidgetHataSiniri>
      </div>

      {duzenleModu && masaustuIzgara && (
        <div
          onPointerDown={onBoyutSurukleBasla}
          title="Köşeden sürükleyerek boyutlandır"
          aria-hidden="true"
          className="absolute right-0.5 bottom-0.5 z-20 flex size-5 cursor-nwse-resize items-end justify-end rounded-br-lg p-1 text-muted-foreground/60 transition-colors hover:text-primary touch-none"
        >
          <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
            <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </section>
  );
}

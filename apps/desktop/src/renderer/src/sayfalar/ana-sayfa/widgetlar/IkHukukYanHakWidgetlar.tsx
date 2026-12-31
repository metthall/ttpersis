/** İK, Hukuk, Yan Haklar & Kariyer grubu (8 widget). */
import { useEffect, useState } from "react";
import { CalendarDays, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { AnaWidgetOgesi } from "../../../../../shared/api";
import { kisaTl } from "@/lib/grafik";
import { cn } from "@/lib/utils";
import type { WidgetBaglami } from "../tipler";

const IZIN_TURU: Record<string, string> = {
  YILLIK: "Yıllık",
  MAZERET: "Mazeret",
  RAPOR: "Rapor",
  "ÜCRETSİZ": "Ücretsiz",
  DEVAMSIZLIK: "Devamsızlık",
};

function kisaTarih(t: string): string {
  const p = t.slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}.${p[1]}` : t;
}

export function Hareketler({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [sekme, setSekme] = useState<"giris" | "cikis" | "izin">(
    oge.ayar.sekme === "cikis" ? "cikis" : oge.ayar.sekme === "izin" ? "izin" : "giris",
  );
  useEffect(() => {
    setSekme(oge.ayar.sekme === "cikis" ? "cikis" : oge.ayar.sekme === "izin" ? "izin" : "giris");
  }, [oge.ayar.sekme]);
  const limit = Number(oge.ayar.limit ?? 5);
  const h = b.ayrinti && b.ayrinti.yil === b.donem.yil && b.ayrinti.ay === b.donem.ay ? b.ayrinti.hareketler : null;
  const girisler = h?.girisler ?? [];
  const cikislar = h?.cikislar ?? [];
  const izinler = h?.izinler ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1 rounded-lg border bg-muted/40 p-0.5 text-xs">
        <button type="button" onClick={() => setSekme("giris")} className={cn("flex flex-1 items-center justify-center gap-1 rounded px-2 py-0.5", sekme === "giris" ? "bg-card font-semibold" : "text-muted-foreground")}>
          <UserPlus className="size-3" /> Giriş ({girisler.length})
        </button>
        <button type="button" onClick={() => setSekme("cikis")} className={cn("flex flex-1 items-center justify-center gap-1 rounded px-2 py-0.5", sekme === "cikis" ? "bg-card font-semibold" : "text-muted-foreground")}>
          <UserMinus className="size-3" /> Çıkış ({cikislar.length})
        </button>
        <button type="button" onClick={() => setSekme("izin")} className={cn("flex flex-1 items-center justify-center gap-1 rounded px-2 py-0.5", sekme === "izin" ? "bg-card font-semibold" : "text-muted-foreground")}>
          <CalendarDays className="size-3" /> İzin ({izinler.length})
        </button>
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto ana-ince-kaydir">
        {sekme === "giris" && (girisler.length ? girisler.slice(0, limit).map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <div className="min-w-0">
              <div className="truncate font-semibold">{x.adSoyad}</div>
              <div className="truncate text-[11px] text-muted-foreground">{x.firmaKisa}{x.subeAd ? ` · ${x.subeAd}` : ""}</div>
            </div>
            <span className="shrink-0 rounded bg-green-100 px-1.5 py-0.5 tabular text-green-800 dark:bg-green-950 dark:text-green-300">{kisaTarih(x.tarih)}</span>
          </div>
        )) : <div className="py-4 text-center text-xs text-muted-foreground">Bu ay işe giriş kaydı yok.</div>)}
        {sekme === "cikis" && (cikislar.length ? cikislar.slice(0, limit).map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <div className="min-w-0">
              <div className="truncate font-semibold">{x.adSoyad}</div>
              <div className="truncate text-[11px] text-muted-foreground">{x.firmaKisa}{x.subeAd ? ` · ${x.subeAd}` : ""}</div>
            </div>
            <span className="shrink-0 rounded bg-destructive/15 px-1.5 py-0.5 tabular text-destructive">{kisaTarih(x.tarih)}</span>
          </div>
        )) : <div className="py-4 text-center text-xs text-muted-foreground">Bu ay işten çıkış kaydı yok.</div>)}
        {sekme === "izin" && (izinler.length ? izinler.slice(0, limit).map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <div className="min-w-0">
              <div className="truncate font-semibold">{x.adSoyad}</div>
              <div className="truncate text-[11px] text-muted-foreground">{x.firmaKisa} · {IZIN_TURU[x.tur] ?? x.tur} ({x.gun}g)</div>
            </div>
            <span className="shrink-0 tabular text-muted-foreground">{kisaTarih(x.baslangic)}–{kisaTarih(x.bitis)}</span>
          </div>
        )) : <div className="py-4 text-center text-xs text-muted-foreground">Bu ay izin kaydı yok.</div>)}
      </div>
    </div>
  );
}

export function HukukIcra({ b }: { b: WidgetBaglami }) {
  const v = b.veri.hukukIcra;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Hukuk &amp; icra verisi yok.</div>;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {v.icraDosyaSayisi !== null && (
        <div className="flex shrink-0 items-center justify-between rounded-lg border bg-background/60 px-2.5 py-2 text-xs">
          <span><strong>{v.icraDosyaSayisi}</strong> aktif icra dosyası</span>
          {v.icraAylikKurus !== null && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold tabular text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {kisaTl(v.icraAylikKurus)} ₺/ay
            </span>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 divide-y overflow-y-auto ana-ince-kaydir">
        {v.arabuluculuk.map((x) => (
          <button key={x.id} type="button" onClick={() => b.git("hukuk")} className="flex w-full items-center justify-between gap-2 py-2 text-left hover:bg-accent/40">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">{x.baslik}</div>
              <div className="text-[11px] text-muted-foreground">{x.tip} · {kisaTarih(x.tarih)}</div>
            </div>
            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{x.durum}</span>
          </button>
        ))}
        {!v.arabuluculuk.length && <div className="py-4 text-center text-xs text-muted-foreground">Açık arabuluculuk süreci yok.</div>}
      </div>
    </div>
  );
}

export function DemografiKadro({ b }: { b: WidgetBaglami }) {
  const v = b.veri.demografi;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Demografi verisi yok.</div>;
  const top = Math.max(1, v.belirsiz + v.kismi + v.belirli);
  return (
    <div className="flex h-full min-h-0 flex-col justify-between gap-2">
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto ana-ince-kaydir">
        {v.firmalar.map((f) => {
          const ok = f.mevcutEngelli === null || f.mevcutEngelli >= f.gerekliEngelli;
          return (
            <div key={f.firmaId} className="flex items-center justify-between gap-2 rounded-lg border bg-background/60 px-2.5 py-1.5 text-xs">
              <span className="truncate font-semibold">{f.kod} ({f.calisan})</span>
              <span className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular",
                f.mevcutEngelli === null ? "bg-muted text-muted-foreground"
                  : ok ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-destructive/15 text-destructive",
              )}>
                {f.mevcutEngelli === null ? "Sağlık izni yok" : `Engelli ${f.mevcutEngelli}/${f.gerekliEngelli}`}
              </span>
            </div>
          );
        })}
      </div>
      <div className="shrink-0">
        <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
          <span>Sözleşme Tipi</span>
          <span className="tabular">Belirsiz {v.belirsiz} · Kısmi {v.kismi} · Belirli {v.belirli}</span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
          <div style={{ width: `${Math.round((v.belirsiz / top) * 100)}%`, background: "var(--primary)" }} />
          <div style={{ width: `${Math.round((v.kismi / top) * 100)}%`, background: "var(--warning)" }} />
          <div style={{ width: `${Math.round((v.belirli / top) * 100)}%`, background: "var(--info)" }} />
        </div>
      </div>
    </div>
  );
}

export function TaseronMutabakat({ b }: { b: WidgetBaglami }) {
  const rows = b.veri.taseron ?? [];
  if (!rows.length) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Aktif taşeron ilişkisi yok.</div>;
  const rozet = (ad: string, d: "tamam" | "eksik") => (
    <span className={cn(
      "flex-1 rounded px-2 py-0.5 text-center text-[11px] font-medium",
      d === "tamam" ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-destructive/15 text-destructive",
    )}>
      {ad} {d === "tamam" ? "✓" : "Eksik"}
    </span>
  );
  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto ana-ince-kaydir">
      {rows.map((c) => (
        <button key={c.id} type="button" onClick={() => b.git("taseron")} className="w-full space-y-1.5 rounded-lg border bg-background/60 p-2.5 text-left hover:border-ring">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold">{c.ad} <span className="font-normal text-muted-foreground">({c.kisi} kişi)</span></span>
            {c.tutarKurus !== null && <span className="shrink-0 font-semibold tabular">{kisaTl(c.tutarKurus)} ₺</span>}
          </div>
          <div className="flex items-center gap-1.5">
            {rozet("Puantaj", c.puantaj)}
            <span className="text-xs text-muted-foreground">→</span>
            {rozet("Fatura", c.fatura)}
            <span className="text-xs text-muted-foreground">→</span>
            {rozet("SGK", c.sgk)}
          </div>
        </button>
      ))}
    </div>
  );
}

export function Kutlamalar({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const v = b.veri.kutlamalar;
  const [sekme, setSekme] = useState<"dogum" | "kidem">(oge.ayar.sekme === "dogum" && v?.dogum ? "dogum" : "kidem");
  useEffect(() => {
    setSekme(oge.ayar.sekme === "dogum" && v?.dogum ? "dogum" : "kidem");
  }, [oge.ayar.sekme, v?.dogum]);
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Kutlama verisi yok.</div>;
  const aktifSekme = sekme === "dogum" && v.dogum === null ? "kidem" : sekme;

  const kopyala = (ad: string, metin: string) => {
    void navigator.clipboard?.writeText(metin).then(
      () => toast.success(`${ad} için tebrik metni kopyalandı`),
      () => toast.info(metin),
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1 text-xs">
        <button type="button" onClick={() => setSekme("kidem")} className={cn("rounded px-2 py-0.5", aktifSekme === "kidem" ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
          Kıdem ({v.kidem.length})
        </button>
        {v.dogum !== null && (
          <button type="button" onClick={() => setSekme("dogum")} className={cn("rounded px-2 py-0.5", aktifSekme === "dogum" ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
            Doğum ({v.dogum.length})
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto ana-ince-kaydir">
        {aktifSekme === "kidem" && v.kidem.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <div className="min-w-0">
              <div className="truncate font-semibold">{x.adSoyad} <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">{x.yil}. yıl</span></div>
              <div className="truncate text-[11px] text-muted-foreground">{x.yer} · {x.tarih}</div>
            </div>
            <button type="button" onClick={() => kopyala(x.adSoyad, `Sayın ${x.adSoyad}, ${x.yil}. hizmet yılınız kutlu olsun.`)} className="shrink-0 rounded border px-2 py-0.5 hover:bg-accent">
              Kopyala
            </button>
          </div>
        ))}
        {aktifSekme === "dogum" && (v.dogum ?? []).map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <div className="min-w-0">
              <div className="truncate font-semibold">{x.adSoyad}</div>
              <div className="truncate text-[11px] text-muted-foreground">{x.yer} · {x.tarih}</div>
            </div>
            <button type="button" onClick={() => kopyala(x.adSoyad, `Sayın ${x.adSoyad}, doğum gününüz kutlu olsun.`)} className="shrink-0 rounded border px-2 py-0.5 hover:bg-accent">
              Kopyala
            </button>
          </div>
        ))}
        {((aktifSekme === "kidem" && !v.kidem.length) || (aktifSekme === "dogum" && !(v.dogum?.length))) && (
          <div className="py-4 text-center text-xs text-muted-foreground">Bu ay kayıt yok.</div>
        )}
      </div>
    </div>
  );
}

export function MultinetYanHak({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [sekme, setSekme] = useState(String(oge.ayar.sekme ?? "Multinet"));
  useEffect(() => { setSekme(String(oge.ayar.sekme ?? "Multinet")); }, [oge.ayar.sekme]);
  const v = b.veri.yanhak;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Yan hak verisi yok.</div>;
  const sekmeler = ["Multinet", "Yol", "Sağlık", "Araç/GSM"] as const;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto pb-0.5 text-xs ana-ince-kaydir">
        {sekmeler.map((s) => (
          <button key={s} type="button" onClick={() => setSekme(s)} className={cn("shrink-0 rounded px-2 py-0.5", sekme === s ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
            {s}
          </button>
        ))}
      </div>
      <div className="flex flex-1 flex-col justify-between rounded-lg border bg-background/60 p-3 text-xs">
        {sekme === "Multinet" && (v.multinet ? (
          <>
            <div className="flex justify-between"><strong>{v.multinet.kisi} kişi</strong><span className="text-muted-foreground">{v.multinet.onayli} onaylı / {v.multinet.oneri} öneri</span></div>
            <div className="text-lg font-bold tabular">{v.multinet.tutarKurus !== null ? `${kisaTl(v.multinet.tutarKurus)} ₺` : "Tutar gizli"}</div>
            <button type="button" onClick={() => b.git("yhMultinet")} className="self-end font-medium text-primary hover:underline">Multinet →</button>
          </>
        ) : <span className="text-muted-foreground">Multinet verisi/yetkisi yok.</span>)}
        {sekme === "Yol" && (v.yol ? (
          <>
            <div className="flex justify-between"><strong>{v.yol.kisi} kişi</strong><span className="text-muted-foreground">Aktif hak</span></div>
            <div className="text-lg font-bold tabular">{v.yol.tutarKurus !== null ? `${kisaTl(v.yol.tutarKurus)} ₺` : "Tutar gizli"}</div>
            <button type="button" onClick={() => b.git("yhYolYakit")} className="self-end font-medium text-primary hover:underline">Yol &amp; Yakıt →</button>
          </>
        ) : <span className="text-muted-foreground">Yol hakkı verisi yok.</span>)}
        {sekme === "Sağlık" && (v.saglik ? (
          <>
            <div className="flex justify-between"><strong>{v.saglik.kisi} kişi</strong><span className={v.saglik.yakinBitis ? "text-destructive" : "text-muted-foreground"}>{v.saglik.yakinBitis} yenileme yakın</span></div>
            <div className="text-lg font-bold tabular">{v.saglik.tutarKurus !== null ? `${kisaTl(v.saglik.tutarKurus)} ₺` : "Tutar gizli"}</div>
            <button type="button" onClick={() => b.git("yhSaglik")} className="self-end font-medium text-primary hover:underline">Özel Sağlık →</button>
          </>
        ) : <span className="text-muted-foreground">Sağlık hakkı verisi yok.</span>)}
        {sekme === "Araç/GSM" && (v.aracGsm ? (
          <>
            <div className="flex justify-between"><strong>{v.aracGsm.adet} varlık</strong><span className="text-muted-foreground">Aktif zimmet</span></div>
            <div className="text-lg font-bold tabular">{v.aracGsm.tutarKurus !== null ? `${kisaTl(v.aracGsm.tutarKurus)} ₺` : "Tutar gizli"}</div>
            <button type="button" onClick={() => b.git("yhAracGsm")} className="self-end font-medium text-primary hover:underline">Araç &amp; GSM →</button>
          </>
        ) : <span className="text-muted-foreground">Araç/GSM verisi yok.</span>)}
      </div>
    </div>
  );
}

export function UcretBant({ b }: { b: WidgetBaglami }) {
  const rows = b.veri.ucretBant ?? [];
  if (!rows.length) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Tanımlı NET ücret bandı bulunamadı.</div>;
  const minG = Math.min(...rows.map((r) => Math.min(r.altKurus, r.ortKurus))) * 0.9;
  const maxG = Math.max(...rows.map((r) => Math.max(r.ustKurus, r.ortKurus))) * 1.08;
  const span = Math.max(1, maxG - minG);

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-y-auto pr-1 ana-ince-kaydir">
      <div className="flex shrink-0 justify-between text-[11px] text-muted-foreground">
        <span>Kademe net bant aralığı</span>
        <span>● Ort. · ▬ Bant</span>
      </div>
      {rows.map((r) => {
        const left = ((r.altKurus - minG) / span) * 100;
        const width = Math.max(2, ((r.ustKurus - r.altKurus) / span) * 100);
        const dot = Math.max(1, Math.min(99, ((r.ortKurus - minG) / span) * 100));
        return (
          <div key={r.kademe}>
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold">{r.kademe} <span className="font-normal text-muted-foreground">({r.kisi})</span></span>
              <span className="shrink-0 tabular text-[11px] text-muted-foreground">
                {kisaTl(r.altKurus)}–{kisaTl(r.ustKurus)}
                {r.altinda > 0 && <span className="ml-1 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] text-destructive">{r.altinda} alt</span>}
              </span>
            </div>
            <div className="relative h-2.5 w-full rounded-full bg-muted">
              <div className="absolute top-0 bottom-0 rounded-full border border-primary/50 bg-primary/20" style={{ left: `${left}%`, width: `${width}%` }} />
              <div className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary" style={{ left: `${dot}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function KariyerYedekleme({ b }: { b: WidgetBaglami }) {
  const v = b.veri.kariyer;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Kariyer / yedekleme verisi yok.</div>;
  const harfRenk: Record<string, string> = { A: "var(--success)", B: "var(--info)", C: "var(--warning)", D: "var(--destructive)" };
  return (
    <div className="flex h-full min-h-0 flex-col justify-between gap-2 overflow-y-auto ana-ince-kaydir">
      <div className="space-y-2">
        {v.roller.map((r) => (
          <div key={r.ad}>
            <div className="mb-1 flex justify-between text-xs">
              <span className="truncate font-semibold">{r.ad}</span>
              <span className={cn("shrink-0 tabular", r.oranYuzde >= 80 ? "text-green-600 dark:text-green-400" : "text-warning")}>
                {r.yedekliSayisi}/{r.kritikSayisi} (%{r.oranYuzde})
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${r.oranYuzde}%`, background: r.oranYuzde >= 80 ? "var(--success)" : r.oranYuzde >= 60 ? "var(--warning)" : "var(--destructive)" }} />
            </div>
          </div>
        ))}
        {!v.roller.length && <div className="py-2 text-xs text-muted-foreground">Tanımlı kritik görev yok.</div>}
      </div>
      <div className="border-t pt-2">
        <div className="mb-1 text-[11px] text-muted-foreground">{v.yil} Performans Notu Dağılımı</div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
          {v.dagilim.map((d) => <div key={d.harf} style={{ width: `${d.oranYuzde}%`, background: harfRenk[d.harf] ?? "var(--primary)" }} />)}
        </div>
        <div className="mt-1 flex justify-between text-[11px] tabular text-muted-foreground">
          {v.dagilim.map((d) => <span key={d.harf}>{d.harf}: %{d.oranYuzde}</span>)}
        </div>
      </div>
    </div>
  );
}

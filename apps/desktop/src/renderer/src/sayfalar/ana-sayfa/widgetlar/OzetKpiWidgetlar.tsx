/** Özet & KPI grubu (4 widget): kpi-personel, kpi-maliyet, kpi-kilit, kpi-devir. */
import type { AnaWidgetOgesi, FirmaAyOzeti } from "../../../../../shared/api";
import { kisaTl } from "@/lib/grafik";
import { tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import type { WidgetBaglami } from "../tipler";

function toplamlar(b: WidgetBaglami) {
  const list = b.ozet && b.ozet.yil === b.donem.yil && b.ozet.ay === b.donem.ay ? b.ozet.firmalar : [];
  const hedef = b.firma ? list.filter((f) => f.firmaId === b.firma!.id) : list;
  const topla = (fn: (f: FirmaAyOzeti) => number) => hedef.reduce((t, f) => t + fn(f), 0);
  return { list, hedef, topla };
}

export function KpiPersonel({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const { topla } = toplamlar(b);
  const metrik = String(oge.ayar.metrik ?? "puantaj");
  if (metrik === "izin") {
    const izin = topla((f) => f.izin);
    const avans = topla((f) => f.avans);
    return (
      <div className="flex h-full flex-col justify-between">
        <div className="flex items-end justify-between gap-2">
          <div className="text-2xl font-bold tabular leading-none">
            {izin} <span className="text-xs font-normal text-muted-foreground">izin</span>
          </div>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            {avans} avans
          </span>
        </div>
        <div className="text-xs text-muted-foreground">
          {b.firma ? b.firma.unvan : "Tüm erişilebilir firmalar"}
        </div>
      </div>
    );
  }
  const kisi = topla((f) => f.kisi);
  const kayitli = topla((f) => f.kayitli);
  const oran = kisi ? Math.min(100, Math.round((kayitli / kisi) * 100)) : 0;
  const trendKisiler = (b.ayrinti?.trend ?? []).map((t) => t.kisi);
  let sparkPoints: string | null = null;
  if (trendKisiler.length >= 2) {
    const min = Math.min(...trendKisiler);
    const max = Math.max(...trendKisiler);
    const aralik = Math.max(1, max - min);
    sparkPoints = trendKisiler
      .map((v, i) => `${(2 + (i / (trendKisiler.length - 1)) * 60).toFixed(1)},${(19 - ((v - min) / aralik) * 15).toFixed(1)}`)
      .join(" ");
  }
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-end justify-between gap-2">
        <div className="text-2xl font-bold tabular leading-none">{kisi.toLocaleString("tr-TR")}</div>
        {sparkPoints && (
          <svg viewBox="0 0 64 22" className="h-5 w-16 shrink-0" aria-hidden="true">
            <polyline fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={sparkPoints} />
          </svg>
        )}
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span className="truncate">{kayitli.toLocaleString("tr-TR")} puantaj kayıtlı</span>
          <span className="shrink-0 font-semibold tabular text-foreground">%{oran}</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${oran}%` }} />
        </div>
      </div>
    </div>
  );
}

export function KpiMaliyet({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const m = b.ayrinti && b.ayrinti.yil === b.donem.yil && b.ayrinti.ay === b.donem.ay ? b.ayrinti.maliyet : null;
  if (!m) {
    return <div className="flex h-full items-center text-xs text-muted-foreground">Bordro tutar verisi yükleniyor veya yetkiniz yok.</div>;
  }
  const brutMu = oge.ayar.gosterim === "brut";
  const deger = brutMu ? m.brutToplamKurus : m.netOdenecekKurus;
  const alt = brutMu ? `Net: ${tl(m.netOdenecekKurus / 100)} ₺` : `Brüt: ${tl(m.brutToplamKurus / 100)} ₺`;
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-start justify-between gap-2">
        <div className="text-2xl font-bold tabular leading-none">{kisaTl(deger)} ₺</div>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary tabular">
          {m.kayitSayisi} kişi
        </span>
      </div>
      <div>
        <div className="mb-1 truncate text-xs text-muted-foreground" title={alt}>
          {m.kayitSayisi ? alt : "Henüz bordro kaydı yok"}
        </div>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary" style={{ width: m.brutToplamKurus ? `${Math.min(100, Math.round((m.netOdenecekKurus / m.brutToplamKurus) * 100))}%` : "0%" }} />
        </div>
      </div>
    </div>
  );
}

export function KpiKilit({ b }: { b: WidgetBaglami }) {
  const { hedef } = toplamlar(b);
  const aktifler = hedef.filter((f) => f.kisi > 0);
  const kilitli = aktifler.filter((f) => f.durum === "KİLİTLİ").length;
  const toplam = aktifler.length;
  const pct = toplam ? Math.round((kilitli / toplam) * 100) : 0;
  const circ = 2 * Math.PI * 19;
  const dash = circ * (1 - (toplam ? kilitli / toplam : 0));
  return (
    <div className="flex h-full items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-2xl font-bold tabular leading-none">{kilitli} / {toplam}</div>
        <div className="mt-1.5 truncate text-xs text-muted-foreground">
          {toplam ? `${toplam - kilitli} firma açık` : "Aktif firma yok"}
        </div>
      </div>
      <svg viewBox="0 0 48 48" className="size-12 shrink-0" aria-hidden="true">
        <circle cx="24" cy="24" r="19" fill="none" stroke="var(--muted)" strokeWidth="5" />
        <circle
          cx="24" cy="24" r="19" fill="none" stroke="var(--success)" strokeWidth="5"
          strokeDasharray={circ.toFixed(1)} strokeDashoffset={dash.toFixed(1)}
          strokeLinecap="round" transform="rotate(-90 24 24)"
        />
        <text x="24" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--foreground)">%{pct}</text>
      </svg>
    </div>
  );
}

export function KpiDevir({ b }: { b: WidgetBaglami }) {
  const { topla } = toplamlar(b);
  const giris = topla((f) => f.giris);
  const cikis = topla((f) => f.cikis);
  const kisi = Math.max(1, topla((f) => f.kisi));
  const net = giris - cikis;
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <div className="text-2xl font-bold tabular leading-none">
          <span className="text-green-600 dark:text-green-400">+{giris}</span>
          <span className="font-normal text-muted-foreground"> / </span>
          <span className="text-destructive">-{cikis}</span>
        </div>
        <span className={cn(
          "rounded-full px-2 py-0.5 text-xs font-medium tabular",
          net >= 0 ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-destructive/15 text-destructive",
        )}>
          Net {net >= 0 ? `+${net}` : net}
        </span>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>İşe giriş / çıkış</span>
        <span className="tabular">Devir %{((cikis / kisi) * 100).toFixed(1)}</span>
      </div>
    </div>
  );
}

/** Bordro & Finans grubu (8 widget). Gömülü Hızlı Hesap gerçek TS bordro motorunu çağırır. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { AgCharts } from "ag-charts-react";
import type { AgCartesianChartOptions } from "ag-charts-community";
import { Calculator } from "lucide-react";
import type { AnaWidgetOgesi, FirmaAyOzeti, SonucJson } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji, sayiMetni, tl } from "@/lib/bicim";
import { grafikTemasi, kisaTl } from "@/lib/grafik";
import { useTema } from "@/lib/tema";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../../lib/alan-izin";
import { AYLAR_KISA, type WidgetBaglami } from "../tipler";

const DURUM_AD: Record<FirmaAyOzeti["durum"], string> = {
  "BAŞLANMADI": "Başlanmadı",
  TASLAK: "Taslak",
  "KISMİ": "Kısmen kilitli",
  "KİLİTLİ": "Kilitli",
};

export function AylikAkis({ b }: { b: WidgetBaglami }) {
  const firmalar = b.ozet && b.ozet.yil === b.donem.yil && b.ozet.ay === b.donem.ay ? b.ozet.firmalar : [];
  const secili = firmalar.find((f) => f.firmaId === b.firma?.id) ?? null;
  const kisi = secili ? secili.kisi : firmalar.reduce((t, f) => t + f.kisi, 0);
  const kayitli = secili ? secili.kayitli : firmalar.reduce((t, f) => t + f.kayitli, 0);
  const izin = secili ? secili.izin : firmalar.reduce((t, f) => t + f.izin, 0);
  const avans = secili ? secili.avans : firmalar.reduce((t, f) => t + f.avans, 0);
  const kilitli = secili
    ? secili.durum === "KİLİTLİ"
    : firmalar.filter((f) => f.kisi > 0).length > 0 && firmalar.filter((f) => f.kisi > 0).every((f) => f.durum === "KİLİTLİ");

  const adimlar = [
    { ad: "İzin & Avans", alt: `${izin} izin, ${avans} avans`, git: () => b.git("izin"), durum: "normal" as const },
    { ad: "Puantaj", alt: `${kayitli} / ${kisi} kayıtlı`, git: () => b.donemeGit("puantaj"), durum: kilitli || (kisi > 0 && kayitli >= kisi) ? "tamam" as const : "sirada" as const },
    { ad: "Kontrol & Kilit", alt: secili ? DURUM_AD[secili.durum] : (kilitli ? "Kilitli" : "Açık"), git: () => b.donemeGit("bordro"), durum: kilitli ? "tamam" as const : (kisi > 0 && kayitli >= kisi ? "sirada" as const : "normal" as const) },
    { ad: "Çıktılar", alt: "pusula, döküm", git: () => b.donemeGit("bordro"), durum: "normal" as const },
    { ad: "Beyanname", alt: "APHB, MUHSGK", git: () => b.donemeGit("beyanname"), durum: "normal" as const },
  ];

  return (
    <div className="grid h-full grid-cols-2 items-center gap-2 sm:grid-cols-5">
      {adimlar.map((a) => (
        <button
          key={a.ad}
          type="button"
          onClick={a.git}
          className={cn(
            "rounded-lg border px-2.5 py-2 text-left transition-colors hover:border-ring",
            a.durum === "tamam" && "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950",
            a.durum === "sirada" && "border-ring/60 bg-accent",
          )}
        >
          <span className="block truncate text-xs font-semibold">
            <span className="mr-1 text-primary">{a.durum === "tamam" ? "✓" : a.durum === "sirada" ? "●" : "○"}</span>
            {a.ad}
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">{a.alt}</span>
        </button>
      ))}
    </div>
  );
}

export function TrendGrafik({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const aySayisi = Number(oge.ayar.aySayisi ?? 6);
  const kaynak = (b.veri.trendUzun?.length ? b.veri.trendUzun : null)
    ?? (b.ayrinti && b.ayrinti.yil === b.donem.yil && b.ayrinti.ay === b.donem.ay
      ? b.ayrinti.trend.map((t) => ({ ...t, maliyetKurus: null }))
      : []);
  const dilim = kaynak.slice(-aySayisi);
  const tutarVar = dilim.some((x) => x.brutToplamKurus !== null);
  const maliyetVar = dilim.some((x) => x.maliyetKurus !== null);
  const { koyu } = useTema();
  const [mod, setMod] = useState<"tutar" | "maliyet" | "kisi">(
    oge.ayar.mod === "kisi" ? "kisi" : oge.ayar.mod === "maliyet" ? "maliyet" : "tutar",
  );
  useEffect(() => {
    setMod(oge.ayar.mod === "kisi" ? "kisi" : oge.ayar.mod === "maliyet" ? "maliyet" : "tutar");
  }, [oge.ayar.mod]);
  const aktifMod = mod === "maliyet" && !maliyetVar ? (tutarVar ? "tutar" : "kisi") : mod === "tutar" && !tutarVar ? "kisi" : mod;

  const options = useMemo<AgCartesianChartOptions | null>(() => {
    if (!dilim.length) return null;
    const veri = dilim.map((t) => ({
      ay: `${AYLAR_KISA[t.ay - 1]} ${String(t.yil).slice(2)}`,
      kisi: t.kisi,
      brut: (t.brutToplamKurus ?? 0) / 100,
      net: (t.netOdenecekKurus ?? 0) / 100,
      maliyet: (t.maliyetKurus ?? 0) / 100,
    }));
    const paraModu = aktifMod !== "kisi";
    return {
      theme: grafikTemasi(koyu),
      data: veri,
      padding: { top: 8, right: 12, bottom: 4, left: 4 },
      series: aktifMod === "tutar"
        ? [
            { type: "bar" as const, xKey: "ay", yKey: "brut", yName: "Brüt Toplam (TL)", cornerRadius: 4 },
            { type: "bar" as const, xKey: "ay", yKey: "net", yName: "Net Ödenecek (TL)", cornerRadius: 4 },
          ]
        : aktifMod === "maliyet"
          ? [{ type: "bar" as const, xKey: "ay", yKey: "maliyet", yName: "İşveren Maliyeti (TL)", cornerRadius: 4 }]
          : [{ type: "bar" as const, xKey: "ay", yKey: "kisi", yName: "Çalışan Personel", cornerRadius: 4 }],
      axes: {
        x: { type: "category" as const, position: "bottom" as const },
        y: {
          type: "number" as const,
          position: "left" as const,
          label: { formatter: ({ value }: { value: number }) => (paraModu ? kisaTl(value * 100) : String(Math.round(value))) },
        },
      } as AgCartesianChartOptions["axes"],
      legend: { enabled: aktifMod === "tutar", position: "bottom" as const },
    };
  }, [dilim, aktifMod, koyu]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5 text-xs">
          {tutarVar && (
            <button type="button" onClick={() => setMod("tutar")} className={cn("rounded px-2 py-0.5", aktifMod === "tutar" ? "bg-card font-semibold" : "text-muted-foreground")}>
              Brüt &amp; Net
            </button>
          )}
          {maliyetVar && (
            <button type="button" onClick={() => setMod("maliyet")} className={cn("rounded px-2 py-0.5", aktifMod === "maliyet" ? "bg-card font-semibold" : "text-muted-foreground")}>
              Maliyet
            </button>
          )}
          <button type="button" onClick={() => setMod("kisi")} className={cn("rounded px-2 py-0.5", aktifMod === "kisi" ? "bg-card font-semibold" : "text-muted-foreground")}>
            Personel
          </button>
        </div>
        <span className="text-[11px] tabular text-muted-foreground">{dilim.length} ay</span>
      </div>
      <div className="min-h-0 flex-1">
        {options ? <AgCharts options={options} /> : <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Grafik yükleniyor…</div>}
      </div>
    </div>
  );
}

export function GomuluHizliHesap({ b }: { b: WidgetBaglami }) {
  const [ucret, setUcret] = useState("28076");
  const [gun, setGun] = useState("30");
  const [sonuc, setSonuc] = useState<SonucJson | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const izinli = islemIzni("bordro.oku") && islemIzni("alan.ucret") && islemIzni("motor.hesapla");

  const hesapla = useCallback(() => {
    if (!izinli) return;
    setHata(null);
    try {
      const girdi = {
        yil: b.donem.yil,
        ay: b.donem.ay,
        ucret: sayiMetni(ucret),
        grup: "NORMAL",
        primGunu: Math.max(1, Math.min(30, Number(gun) || 30)),
        engelliDerece: null,
        fm1Saat: "0",
        fm2Saat: "0",
        devirMatrah: "0",
        auDevirMatrah: "0",
        sairKesinti: "0",
        isverenIstisnaOrani: "0.02",
        odemeler: [],
      };
      window.api["motor:hesapla"](girdi).then(setSonuc, (e) => setHata(hataMesaji(e)));
    } catch (e) {
      setHata(hataMesaji(e));
    }
  }, [b.donem.ay, b.donem.yil, gun, izinli, ucret]);

  useEffect(() => { hesapla(); }, [b.donem.yil, b.donem.ay]); // eslint-disable-line react-hooks/exhaustive-deps

  const brut = sonuc?.brutToplam;
  const net = sonuc?.netOdenecek;
  const maliyet = sonuc?.toplamMaliyet;

  return (
    <div className="flex h-full flex-col justify-between gap-2 text-xs">
      <div className="grid grid-cols-[1fr_72px] gap-2">
        <div>
          <label className="mb-1 block text-[11px] text-muted-foreground">Net Ücret (TL · NORMAL · %2)</label>
          <Input value={ucret} onChange={(e) => setUcret(e.target.value)} onKeyDown={(e) => e.key === "Enter" && hesapla()} className="h-8 tabular" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-muted-foreground">Gün</label>
          <Input value={gun} onChange={(e) => setGun(e.target.value)} onKeyDown={(e) => e.key === "Enter" && hesapla()} className="h-8 tabular" />
        </div>
      </div>
      {hata && <div className="truncate text-[11px] text-destructive">{hata}</div>}
      <div className="space-y-1 rounded-lg border bg-background/60 p-2.5">
        <div className="flex justify-between"><span className="text-muted-foreground">Brüt Toplam</span><strong className="tabular">{brut != null ? `${tl(String(brut))} ₺` : "—"}</strong></div>
        <div className="flex justify-between"><span className="text-muted-foreground">Net Ödenecek</span><strong className="tabular text-primary">{net != null ? `${tl(String(net))} ₺` : "—"}</strong></div>
        <div className="flex justify-between"><span className="text-muted-foreground">İşveren Maliyeti</span><strong className="tabular">{maliyet != null ? `${tl(String(maliyet))} ₺` : "—"}</strong></div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-xs" onClick={hesapla}>
          <Calculator className="size-3" /> Hesapla
        </Button>
        <button type="button" onClick={b.hizliHesapAc} className="text-xs font-medium text-primary hover:underline">
          Tam ekran →
        </button>
      </div>
    </div>
  );
}

export function OdemeTakvimi({ b }: { b: WidgetBaglami }) {
  const rows = b.veri.odemeTakvimi ?? [];
  if (!rows.length) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Bu dönem için ödeme planı kaydı yok.</div>;
  }
  return (
    <div className="flex h-full flex-col gap-2.5 overflow-y-auto pr-1 ana-ince-kaydir">
      {rows.map((p) => {
        const pct = p.tutarKurus > 0 ? Math.min(100, Math.round((p.odenenKurus / p.tutarKurus) * 100)) : 0;
        const barRenk = pct === 100 ? "var(--success)" : pct > 0 ? "var(--warning)" : "var(--primary)";
        return (
          <div key={p.tur}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="truncate font-semibold">{p.baslik}</span>
              <span className="ml-2 shrink-0 tabular text-[11px] text-muted-foreground">{p.vadeTarihi.slice(5)} · %{pct}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: barRenk }} />
            </div>
            <div className="mt-0.5 flex justify-between text-[11px] tabular text-muted-foreground">
              <span>Ödenen: {kisaTl(p.odenenKurus)} ₺</span>
              <span>Plan: {kisaTl(p.tutarKurus)} ₺</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const TESVIK_RENK = ["var(--primary)", "var(--info)", "var(--success)", "var(--warning)"];

export function TesvikKazanci({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [donem, setDonem] = useState<"ay" | "yil">(oge.ayar.donem === "yil" ? "yil" : "ay");
  useEffect(() => { setDonem(oge.ayar.donem === "yil" ? "yil" : "ay"); }, [oge.ayar.donem]);
  const v = b.veri.tesvik;
  if (!v) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">SGK teşvik verisi yok.</div>;
  }
  const liste = donem === "yil" ? v.yilKalemler : v.ayKalemler;
  const toplam = donem === "yil" ? v.yilToplamKurus : v.ayToplamKurus;
  const r = 34, circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between">
        <div className="flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5 text-xs">
          <button type="button" onClick={() => setDonem("ay")} className={cn("rounded px-2 py-0.5", donem === "ay" ? "bg-card font-semibold" : "text-muted-foreground")}>Bu Ay</button>
          <button type="button" onClick={() => setDonem("yil")} className={cn("rounded px-2 py-0.5", donem === "yil" ? "bg-card font-semibold" : "text-muted-foreground")}>Yıl Toplamı</button>
        </div>
        <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold tabular text-green-800 dark:bg-green-950 dark:text-green-300">
          {kisaTl(toplam)} ₺
        </span>
      </div>
      {toplam > 0 ? (
        <div className="flex min-h-0 flex-1 items-center gap-3">
          <svg viewBox="0 0 96 96" className="size-24 shrink-0" aria-hidden="true">
            {liste.map((d, idx) => {
              const len = (d.tutarKurus / toplam) * circ;
              const el = (
                <circle
                  key={d.kod} cx="48" cy="48" r={r} fill="none"
                  stroke={TESVIK_RENK[idx % TESVIK_RENK.length]} strokeWidth="14"
                  strokeDasharray={`${len.toFixed(1)} ${circ.toFixed(1)}`}
                  strokeDashoffset={(-offset).toFixed(1)} transform="rotate(-90 48 48)"
                />
              );
              offset += len;
              return el;
            })}
            <text x="48" y="52" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--foreground)">{kisaTl(toplam)}</text>
          </svg>
          <div className="flex-1 space-y-1.5 overflow-y-auto ana-ince-kaydir">
            {liste.map((d, idx) => (
              <div key={d.kod} className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: TESVIK_RENK[idx % TESVIK_RENK.length] }} />
                  <strong>{d.kod}</strong>
                </span>
                <span className="shrink-0 font-semibold tabular">{kisaTl(d.tutarKurus)} ₺</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">Bu dönemde teşvik indirimi kaydı yok.</div>
      )}
    </div>
  );
}

export function MagazaReelMaliyet({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const hedef = Number(oge.ayar.hedef ?? 12);
  const [filtre, setFiltre] = useState<"Tümü" | "Hedef Üstü">(oge.ayar.filtre === "Hedef Üstü" ? "Hedef Üstü" : "Tümü");
  useEffect(() => { setFiltre(oge.ayar.filtre === "Hedef Üstü" ? "Hedef Üstü" : "Tümü"); }, [oge.ayar.filtre]);
  const ham = b.veri.magazaReel ?? [];
  const rows = filtre === "Hedef Üstü" ? ham.filter((x) => x.oranYuzde > hedef) : ham;
  const maxPct = Math.max(hedef + 6, ...ham.map((x) => x.oranYuzde), 16);
  const hedefKonum = Math.min(96, (hedef / maxPct) * 100);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs">
          {(["Tümü", "Hedef Üstü"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setFiltre(t)} className={cn("rounded px-2 py-0.5", filtre === t ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
              {t}
            </button>
          ))}
        </div>
        <span className="text-[11px] tabular text-muted-foreground">Hedef: <strong>%{hedef}</strong></span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 ana-ince-kaydir">
        {rows.map((s) => {
          const ustunde = s.oranYuzde > hedef;
          return (
            <div key={s.lokasyonId}>
              <div className="mb-0.5 flex justify-between text-xs">
                <span className="truncate font-medium">{s.ad}</span>
                <span className={cn("shrink-0 font-semibold tabular", ustunde ? "text-destructive" : "text-green-600 dark:text-green-400")}>
                  %{String(s.oranYuzde).replace(".", ",")}
                </span>
              </div>
              <div className="relative h-2 w-full rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, (s.oranYuzde / maxPct) * 100)}%`, background: ustunde ? "var(--destructive)" : "var(--primary)" }} />
                <div className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-foreground/70" style={{ left: `${hedefKonum}%` }} title={`Hedef %${hedef}`} />
              </div>
            </div>
          );
        })}
        {!rows.length && <div className="py-6 text-center text-xs text-muted-foreground">Onaylı satış eşleşmesi olan mağaza verisi yok.</div>}
      </div>
    </div>
  );
}

export function KidemYuku({ b }: { b: WidgetBaglami }) {
  const v = b.veri.kidemYuku;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Kıdem verisi yok.</div>;
  const renkler = ["var(--info)", "var(--primary)", "var(--warning)", "var(--success)"];
  return (
    <div className="flex h-full flex-col justify-between gap-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border bg-background/60 p-2.5">
          <div className="text-[11px] text-muted-foreground">Tahmini Kıdem Yükü</div>
          <div className="mt-0.5 text-lg font-bold tabular">{v.toplamKidemKurus !== null ? `${kisaTl(v.toplamKidemKurus)} ₺` : "Gizli"}</div>
        </div>
        <div className="rounded-lg border bg-background/60 p-2.5">
          <div className="text-[11px] text-muted-foreground">İzin Devir Günü</div>
          <div className="mt-0.5 text-lg font-bold tabular">{v.toplamIzinGun.toLocaleString("tr-TR")} g</div>
        </div>
      </div>
      <div>
        <div className="mb-1 text-[11px] text-muted-foreground">Kıdem Yılı Dağılımı ({v.aktifKisi} kişi)</div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
          {v.dilimler.map((d, i) => (
            <div key={d.etiket} style={{ width: `${d.oranYuzde}%`, background: renkler[i % renkler.length] }} title={`${d.etiket}: ${d.kisi} kişi`} />
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap justify-between gap-1 text-[11px] tabular text-muted-foreground">
          {v.dilimler.map((d) => <span key={d.etiket}>{d.etiket} %{d.oranYuzde}</span>)}
        </div>
      </div>
    </div>
  );
}

export function BeyannameDurum({ b }: { b: WidgetBaglami }) {
  const rows = b.veri.beyanname ?? [];
  if (!rows.length) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Beyanname özeti yok.</div>;
  const rozet = (d: "Hazır" | "Kontrol" | "Eksik") => (
    <span className={cn(
      "rounded-full px-2 py-0.5 text-[11px] font-medium",
      d === "Hazır" ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300"
        : d === "Kontrol" ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
          : "bg-destructive/15 text-destructive",
    )}>
      {d}
    </span>
  );
  return (
    <div className="flex h-full flex-col overflow-x-auto overflow-y-auto ana-ince-kaydir">
      <table className="w-full min-w-[420px] border-collapse text-xs">
        <thead>
          <tr className="border-b text-muted-foreground">
            <th className="py-1.5 text-left font-semibold">Firma</th>
            <th className="py-1.5 text-center font-semibold">e-Bildirge</th>
            <th className="py-1.5 text-center font-semibold">MUHSGK</th>
            <th className="py-1.5 text-center font-semibold">Karşılaştırma</th>
            <th className="py-1.5 text-center font-semibold">Banka</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr
              key={r.firmaId}
              tabIndex={0}
              role="button"
              className="cursor-pointer hover:bg-accent/40 focus-visible:bg-accent/40"
              onClick={() => b.donemeGit("beyanname")}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.donemeGit("beyanname"); } }}
            >
              <td className="py-2 font-semibold truncate max-w-[160px]" title={r.unvan}>{r.kod} · {r.unvan}</td>
              <td className="py-2 text-center">{rozet(r.eBildirge)}</td>
              <td className="py-2 text-center">{rozet(r.muhsgk)}</td>
              <td className="py-2 text-center">{rozet(r.karsilastirma)}</td>
              <td className="py-2 text-center">{rozet(r.banka)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

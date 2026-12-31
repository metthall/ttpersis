/** Mağaza & Operasyon grubu (6 widget): firmalar-tablo, norm-kadro, prim-kota, puantaj-isi-haritasi, sube-durumlari, pdks-canli. */
import { useEffect, useState } from "react";
import type { AnaWidgetOgesi, FirmaAyOzeti } from "../../../../../shared/api";
import { kisaTl } from "@/lib/grafik";
import { cn } from "@/lib/utils";
import { AYLAR_KISA, type WidgetBaglami } from "../tipler";

const DURUM: Record<FirmaAyOzeti["durum"], { ad: string; sinif: string }> = {
  "BAŞLANMADI": { ad: "Başlanmadı", sinif: "bg-muted text-muted-foreground" },
  TASLAK: { ad: "Taslak", sinif: "bg-accent text-accent-foreground" },
  "KISMİ": { ad: "Kısmen kilitli", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  "KİLİTLİ": { ad: "Kilitli", sinif: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
};

export function FirmalarTablo({ b }: { b: WidgetBaglami }) {
  const firmalar = b.ozet && b.ozet.yil === b.donem.yil && b.ozet.ay === b.donem.ay ? b.ozet.firmalar : [];
  if (!firmalar.length) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        {b.ozet ? "Henüz firma yok." : "Yükleniyor…"}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col overflow-x-auto overflow-y-auto ana-ince-kaydir">
      <table className="w-full min-w-[520px] border-collapse text-xs">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-1.5 pr-2 font-semibold">Firma (tıkla = süz)</th>
            <th className="px-2 py-1.5 text-right font-semibold">Şube</th>
            <th className="px-2 py-1.5 text-right font-semibold">Personel</th>
            <th className="px-2 py-1.5 text-center font-semibold">Giriş / Çıkış</th>
            <th className="px-2 py-1.5 font-semibold">Puantaj %</th>
            <th className="py-1.5 pl-2 text-right font-semibold">Bordro</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {firmalar.map((f) => {
            const oran = f.kisi ? Math.min(100, Math.round((f.kayitli / f.kisi) * 100)) : 0;
            const secili = f.firmaId === b.firma?.id;
            return (
              <tr
                key={f.firmaId}
                tabIndex={0}
                role="button"
                onClick={() => b.firmaSec(secili ? null : f.firmaId)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.firmaSec(secili ? null : f.firmaId); } }}
                className={cn("cursor-pointer transition-colors hover:bg-accent/60 focus-visible:bg-accent/60", secili && "bg-accent")}
              >
                <td className="py-2 pr-2 font-medium" title={f.unvan}>
                  <div className="flex items-center gap-1.5">
                    {secili && <span className="size-2 shrink-0 rounded-full bg-primary" />}
                    <span className="max-w-[200px] truncate">{f.unvan}</span>
                    {f.ibanEksik > 0 && (
                      <span className="shrink-0 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                        {f.ibanEksik} IBAN
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-2 py-2 text-right tabular text-muted-foreground">{f.sube}</td>
                <td className="px-2 py-2 text-right tabular font-medium">{f.kisi}</td>
                <td className="px-2 py-2 text-center tabular">
                  <span className={f.giris ? "text-green-600 dark:text-green-400" : "text-muted-foreground"}>+{f.giris}</span>
                  {" / "}
                  <span className={f.cikis ? "text-destructive" : "text-muted-foreground"}>-{f.cikis}</span>
                </td>
                <td className="px-2 py-2">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 min-w-[50px] flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${oran}%` }} />
                    </div>
                    <span className="w-9 text-right tabular">%{oran}</span>
                  </div>
                </td>
                <td className="py-2 pl-2 text-right">
                  <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px]", DURUM[f.durum].sinif)}>
                    {DURUM[f.durum].ad}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {b.firma && (
        <div className="mt-auto flex justify-end pt-2">
          <button type="button" onClick={() => b.firmaSec(null)} className="text-xs font-medium text-primary hover:underline">
            Tüm firmaları göster ×
          </button>
        </div>
      )}
    </div>
  );
}

export function NormKadroWidget({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [filtre, setFiltre] = useState<"Tümü" | "Eksik" | "Fazla">(
    oge.ayar.filtre === "Eksik" ? "Eksik" : oge.ayar.filtre === "Fazla" ? "Fazla" : "Tümü",
  );
  useEffect(() => {
    setFiltre(oge.ayar.filtre === "Eksik" ? "Eksik" : oge.ayar.filtre === "Fazla" ? "Fazla" : "Tümü");
  }, [oge.ayar.filtre]);
  const v = b.veri.normKadro;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Norm kadro verisi yok.</div>;
  const rows = v.satirlar.filter((s) => (filtre === "Eksik" ? s.fark < 0 : filtre === "Fazla" ? s.fark > 0 : true));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs">
          {(["Tümü", "Eksik", "Fazla"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setFiltre(t)} className={cn("rounded px-2 py-0.5", filtre === t ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
              {t}
            </button>
          ))}
        </div>
        {v.acikTalep > 0 && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            {v.acikTalep} talep
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 ana-ince-kaydir">
        {rows.map((s) => {
          const pct = Math.min(100, Math.round((s.fiili / Math.max(1, s.norm)) * 100));
          const renk = s.fark < 0 ? "var(--destructive)" : s.fark > 0 ? "var(--warning)" : "var(--success)";
          return (
            <button key={s.lokasyonId} type="button" onClick={() => b.git("normKadro")} className="block w-full space-y-1 text-left">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium">{s.ad}</span>
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular" style={{ color: renk }}>
                  {s.fiili}/{s.norm} ({s.fark >= 0 ? `+${s.fark}` : s.fark})
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: renk }} />
              </div>
            </button>
          );
        })}
        {!rows.length && <div className="py-6 text-center text-xs text-muted-foreground">Bu filtrede mağaza kaydı yok.</div>}
      </div>
    </div>
  );
}

export function PrimKota({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [sira, setSira] = useState<"yuksek" | "dusuk">(oge.ayar.sira === "dusuk" ? "dusuk" : "yuksek");
  useEffect(() => { setSira(oge.ayar.sira === "dusuk" ? "dusuk" : "yuksek"); }, [oge.ayar.sira]);
  const ham = b.veri.primKota ?? [];
  const rows = [...ham].sort((a, c) => (sira === "yuksek" ? c.oranYuzde - a.oranYuzde : a.oranYuzde - c.oranYuzde));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1 text-xs">
        <button type="button" onClick={() => setSira("yuksek")} className={cn("rounded px-2 py-0.5", sira === "yuksek" ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>En Yüksek</button>
        <button type="button" onClick={() => setSira("dusuk")} className={cn("rounded px-2 py-0.5", sira === "dusuk" ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>En Düşük</button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 ana-ince-kaydir">
        {rows.map((s) => {
          const renk = s.oranYuzde >= 100 ? "var(--success)" : s.oranYuzde >= 85 ? "var(--warning)" : "var(--destructive)";
          return (
            <div key={s.magazaId}>
              <div className="mb-0.5 flex justify-between gap-2 text-xs">
                <span className="truncate font-medium">{s.ad}</span>
                <span className="shrink-0 font-semibold tabular" style={{ color: renk }}>%{s.oranYuzde}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, s.oranYuzde)}%`, background: renk }} />
              </div>
              <div className="mt-0.5 text-[10px] tabular text-muted-foreground">
                {kisaTl(s.satisKurus)} / {kisaTl(s.kotaKurus)} ₺
              </div>
            </div>
          );
        })}
        {!rows.length && <div className="py-6 text-center text-xs text-muted-foreground">Bu dönem için onaylı satış/kota verisi yok.</div>}
      </div>
    </div>
  );
}

export function PuantajIsiHaritasi({ b }: { b: WidgetBaglami }) {
  const gunler = b.veri.puantajIsi ?? [];
  const [seciliGun, setSeciliGun] = useState(1);
  if (!gunler.length) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Puantaj izin ısı haritası yükleniyor…</div>;
  }
  const secili = gunler.find((g) => g.gun === seciliGun) ?? gunler[0]!;
  const maxToplam = Math.max(1, ...gunler.map((g) => g.toplam));

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="grid shrink-0 grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
        {["1", "2", "3", "4", "5", "6", "7"].map((g) => <span key={g}>G{g}</span>)}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 content-start gap-1 overflow-y-auto ana-ince-kaydir">
        {gunler.map((g) => {
          const oran = g.toplam / maxToplam;
          const level = g.toplam === 0 ? 0 : oran > 0.75 ? 3 : oran > 0.45 ? 2 : 1;
          return (
            <button
              key={g.gun}
              type="button"
              onClick={() => setSeciliGun(g.gun)}
              className={cn(
                "rounded-md border py-1 text-xs font-semibold tabular transition",
                `ana-heat-${level}`,
                secili.gun === g.gun && "ring-2 ring-primary",
              )}
              title={`${g.gun} ${AYLAR_KISA[b.donem.ay - 1]}: ${g.toplam} kayıt`}
            >
              {g.gun}
            </button>
          );
        })}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/60 px-2.5 py-1.5 text-xs">
        <strong>{secili.gun} {AYLAR_KISA[b.donem.ay - 1]}:</strong>
        <span className="tabular">
          Yıllık <strong>{secili.yillik}</strong> · Rapor <strong>{secili.rapor}</strong> · Devamsız{" "}
          <strong className="text-destructive">{secili.devamsiz}</strong>
        </span>
      </div>
    </div>
  );
}

export function SubeDurumlari({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [filtre, setFiltre] = useState<"Tümü" | "Açık" | "Kilitli">(
    oge.ayar.filtre === "Açık" ? "Açık" : oge.ayar.filtre === "Kilitli" ? "Kilitli" : "Tümü",
  );
  useEffect(() => {
    setFiltre(oge.ayar.filtre === "Açık" ? "Açık" : oge.ayar.filtre === "Kilitli" ? "Kilitli" : "Tümü");
  }, [oge.ayar.filtre]);
  const ham = b.veri.subelerTumu ?? [];
  const rows = ham.filter((s) => (filtre === "Açık" ? s.durum !== "KİLİTLİ" : filtre === "Kilitli" ? s.durum === "KİLİTLİ" : true));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs">
          {(["Tümü", "Açık", "Kilitli"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setFiltre(t)} className={cn("rounded px-2 py-0.5", filtre === t ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent")}>
              {t}
            </button>
          ))}
        </div>
        <span className="text-[11px] tabular text-muted-foreground">{rows.length} şube</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto pr-0.5 sm:grid-cols-3 ana-ince-kaydir">
        {rows.map((s) => {
          const pct = s.kisi ? Math.min(100, Math.round((s.kayitli / s.kisi) * 100)) : 0;
          return (
            <button
              key={s.subeId}
              type="button"
              onClick={() => b.donemeGit("bordro")}
              className="rounded-lg border bg-background/60 p-2 text-left transition-colors hover:border-ring hover:bg-accent/40"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] font-semibold">{s.firmaKisa} · {s.kod}</span>
                <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[10px]", DURUM[s.durum].sinif)}>
                  {s.durum === "KİLİTLİ" ? "Kilitli" : s.durum === "TASLAK" ? "Taslak" : "—"}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{s.ad}</div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-[11px] tabular">%{pct}</span>
              </div>
            </button>
          );
        })}
        {!rows.length && <div className="py-6 text-center text-xs text-muted-foreground sm:col-span-3">Bu filtrede şube yok.</div>}
      </div>
    </div>
  );
}

export function PdksCanli({ b }: { b: WidgetBaglami }) {
  const v = b.veri.pdksDurum;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">PDKS verisi yok.</div>;
  return (
    <div className="flex h-full flex-col justify-between gap-2">
      <div className="rounded-lg border bg-background/60 p-2.5 text-xs">
        <div className="text-[11px] text-muted-foreground">Son PDKS Aktarımı</div>
        <div className="mt-0.5 truncate font-semibold">{v.dosyaAdi ?? "Henüz aktarım yapılmadı"}</div>
        {v.sonAktarim && (
          <div className="mt-0.5 text-[11px] tabular text-muted-foreground">
            {v.sonAktarim.slice(0, 16).replace("T", " ")} · {v.lokasyonSayisi} lokasyon
          </div>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg border bg-background/60 p-2">
          <div className="text-base font-bold tabular">{v.toplamBasim.toLocaleString("tr-TR")}</div>
          <div className="text-[10px] text-muted-foreground">Basım</div>
        </div>
        <div className="rounded-lg border bg-background/60 p-2">
          <div className={cn("text-base font-bold tabular", v.eksikCikis > 0 && "text-destructive")}>{v.eksikCikis}</div>
          <div className="text-[10px] text-muted-foreground">Eksik Çıkış</div>
        </div>
        <div className="rounded-lg border bg-background/60 p-2">
          <div className={cn("text-base font-bold tabular", v.eslesmeyenKisi > 0 && "text-warning")}>{v.eslesmeyenKisi}</div>
          <div className="text-[10px] text-muted-foreground">Eşleşmeyen</div>
        </div>
      </div>
      <button type="button" onClick={() => b.git("pdks")} className="self-end text-xs font-medium text-primary hover:underline">
        PDKS ekranına git →
      </button>
    </div>
  );
}

/** Bordro ekranı alt bildirim çubuğu ve önem derecesine göre renklendirilmiş açılır bildirim paneli. */
import { useEffect, useMemo, useState } from "react";
import { AlertOctagon, AlertTriangle, Bell, ChevronRight, Info, X } from "lucide-react";
import type { BordroDonemi, BordroSatiri } from "../../../../shared/api";
import { tl } from "@/lib/bicim";
import { kurustanSayi, metindenKurus } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";

type BildirimSeviye = "hata" | "uyari" | "bilgi";

interface ZirveFarkSatiri {
  satir: BordroSatiri;
  kaynak: number;
  hesap: number;
}

interface BildirimOgesi {
  id: string;
  seviye: BildirimSeviye;
  baslik: string;
  aciklama?: string;
  satir?: BordroSatiri;
  zirveFarklari?: ZirveFarkSatiri[];
}

export interface BordroBildirimleriProps {
  veri: BordroDonemi | null;
  guncel: boolean;
  kayitsiz: number;
  kilitli: boolean;
  toplamNetKurus: number;
  toplamMaliyetKurus: number;
  kisiSayisi: number;
  personelSec?: (satir: BordroSatiri) => void;
}

const kurus = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  try {
    return metindenKurus(String(v));
  } catch {
    return 0;
  }
};

const para = (n: number) => tl(kurustanSayi(n));

export function BordroBildirimleri({
  veri,
  guncel,
  kayitsiz,
  kilitli,
  toplamNetKurus,
  toplamMaliyetKurus,
  kisiSayisi,
  personelSec,
}: BordroBildirimleriProps) {
  const [acik, setAcik] = useState(false);
  const [filtre, setFiltre] = useState<"tumu" | BildirimSeviye>("tumu");

  useEffect(() => {
    if (!acik) return;
    const dinle = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAcik(false);
    };
    window.addEventListener("keydown", dinle);
    return () => window.removeEventListener("keydown", dinle);
  }, [acik]);

  const bildirimler = useMemo<BildirimOgesi[]>(() => {
    const liste: BildirimOgesi[] = [];
    if (veri && guncel) {
      for (const s of veri.satirlar) {
        if (s.hata) {
          liste.push({
            id: `hata:${s.anahtar}`,
            seviye: "hata",
            baslik: `${s.ad} ${s.soyad} (#${s.personelId})`,
            aciklama: s.hata,
            satir: s,
          });
        }
      }

      for (const u of veri.uyarilar) {
        if (u.includes("işveren istisnası farklı")) continue;
        liste.push({
          id: `uyari:${u}`,
          seviye: "uyari",
          baslik: u,
        });
      }

      const farklar = veri.satirlar.flatMap((s) => {
        const z = s.puantaj.zirveAcilis;
        if (!s.sonuc) return [];
        const eski = s.sgkDevir?.kalan
          .filter((k) => k.yil * 12 + k.ay === veri.yil * 12 + veri.ay - 1)
          .reduce((t, k) => t + k.kurus, 0);
        const alanlar: [string, number | undefined, number | undefined][] = [
          ["İşveren istisnası", s.puantaj.zirveIstisnaKurus, kurus(s.sonuc.isverenIstisna)],
          ["Yeni SGK devri", z?.yeniDevirKurus, s.sgkDevir?.yeniKurus],
          ["Önceki aydan kalan SGK", z?.oncekiKalanKurus, eski],
          ["Net ödeme", z?.netKurus, kurus(s.sonuc.netOdenecek)],
        ];
        return alanlar.flatMap(([alan, kaynak, hesap]) =>
          kaynak != null && hesap != null && kaynak !== hesap
            ? [{ alan, satir: s, kaynak, hesap }]
            : [],
        );
      });

      for (const alan of [...new Set(farklar.map((f) => f.alan))]) {
        const grup = farklar.filter((f) => f.alan === alan);
        const toplamFark = grup.reduce((t, f) => t + f.hesap - f.kaynak, 0);
        liste.push({
          id: `zirve:${alan}`,
          seviye: "uyari",
          baslik: `${alan} · ${grup.length} satırda Zirve farkı (${para(toplamFark)} TL)`,
          zirveFarklari: grup.map(({ satir, kaynak, hesap }) => ({ satir, kaynak, hesap })),
        });
      }

      liste.push({
        id: "bilgi:durum",
        seviye: "bilgi",
        baslik: kilitli
          ? `Dönem kilitli${veri.kilitZamani ? ` · ${veri.kilitZamani.slice(0, 16).replace("T", " ")}` : ""}`
          : `Taslak dönem${kayitsiz ? ` · ${kayitsiz} kişi girişsiz (varsayılan puantajla hesaplanıyor)` : ""}`,
        aciklama: kilitli
          ? "Kilitli ayda hücreler ve personel kartı değişiklikleri donar."
          : "Personel kartındaki değişiklikler taslak bordroya anında yansır.",
      });
    }

    liste.push({
      id: "bilgi:ipucu",
      seviye: "bilgi",
      baslik: "Kullanım İpucu",
      aciklama:
        "Vurgulu hücreler giriş alanıdır: tıklayıp yazın veya Excel'den kopyalayıp seçili hücreye Ctrl+V ile yapıştırın. Tutarlar NET girilir (tanımı brüt olan ödeme hariç).",
    });

    return liste;
  }, [veri, guncel, kilitli, kayitsiz]);

  const hataSayisi = bildirimler.filter((b) => b.seviye === "hata").length;
  const uyariSayisi = bildirimler.filter((b) => b.seviye === "uyari").length;
  const bilgiSayisi = bildirimler.filter((b) => b.seviye === "bilgi").length;
  const enKritik = bildirimler[0];
  const suzulen = filtre === "tumu" ? bildirimler : bildirimler.filter((b) => b.seviye === filtre);

  const seviyeIkon = hataSayisi > 0 ? AlertOctagon : uyariSayisi > 0 ? AlertTriangle : Info;
  const SeviyeIkon = seviyeIkon;
  const seviyeIkonRenk =
    hataSayisi > 0
      ? "text-destructive"
      : uyariSayisi > 0
        ? "text-amber-600 dark:text-amber-400"
        : "text-primary";

  return (
    <>
      <footer className="flex h-9 shrink-0 items-center justify-between gap-3 rounded-xl border bg-card px-2.5 shadow-xs">
        <button
          type="button"
          data-bordro-bildirim
          onClick={() => {
            setFiltre("tumu");
            setAcik(true);
          }}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-accent/60"
          title="Uyarı ve bilgi bildirimlerini aç"
        >
          <SeviyeIkon className={cn("size-3.5 shrink-0", seviyeIkonRenk)} />
          <span className="shrink-0 text-xs font-semibold text-foreground">Uyarı / Bilgi</span>
          <div className="flex shrink-0 items-center gap-1">
            {hataSayisi > 0 && (
              <span className="tabular inline-flex items-center gap-0.5 rounded-full border border-destructive/30 bg-destructive/15 px-1.5 py-px text-[10px] font-semibold text-destructive">
                {hataSayisi} hata
              </span>
            )}
            {uyariSayisi > 0 && (
              <span className="tabular inline-flex items-center gap-0.5 rounded-full border border-amber-500/35 bg-amber-500/15 px-1.5 py-px text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                {uyariSayisi} uyarı
              </span>
            )}
            <span className="tabular inline-flex items-center gap-0.5 rounded-full border border-primary/25 bg-primary/12 px-1.5 py-px text-[10px] font-semibold text-primary">
              {bilgiSayisi} bilgi
            </span>
          </div>
          {enKritik && (
            <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground md:inline">
              — {enKritik.baslik}
            </span>
          )}
          <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground md:ml-0" />
        </button>

        <div className="hidden shrink-0 items-center gap-3 border-l pl-3 text-xs sm:flex">
          <span className="tabular text-muted-foreground">
            <b className="font-semibold text-foreground">{kisiSayisi}</b> kişi
          </span>
          <span className="tabular text-muted-foreground">
            Net:{" "}
            <b className="font-semibold text-primary">{para(toplamNetKurus)} ₺</b>
          </span>
          <span className="tabular hidden text-muted-foreground lg:inline">
            Maliyet:{" "}
            <b className="font-semibold text-foreground">{para(toplamMaliyetKurus)} ₺</b>
          </span>
        </div>
      </footer>

      {acik && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Uyarı ve Bilgi Bildirimleri">
          <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px]" onClick={() => setAcik(false)} aria-hidden="true" />
          <div className="relative z-10 flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b bg-muted/35 px-4 py-3">
              <div className="flex items-center gap-2">
                <Bell className="size-4 text-primary" />
                <h2 className="text-sm font-semibold">Uyarı ve Bilgi Bildirimleri</h2>
              </div>
              <button
                type="button"
                onClick={() => setAcik(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                title="Kapat (Esc)"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2 text-xs">
              {([
                ["tumu", `Tümü (${bildirimler.length})`, "border-primary/40 bg-primary/12 text-primary"],
                ["hata", `Hata (${hataSayisi})`, "border-destructive/40 bg-destructive/12 text-destructive"],
                ["uyari", `Uyarı (${uyariSayisi})`, "border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-400"],
                ["bilgi", `Bilgi (${bilgiSayisi})`, "border-primary/35 bg-primary/10 text-primary"],
              ] as const).map(([kod, etiket, aktifSinif]) => (
                <button
                  key={kod}
                  type="button"
                  onClick={() => setFiltre(kod)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 font-medium transition-colors",
                    filtre === kod
                      ? aktifSinif
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {etiket}
                </button>
              ))}
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4">
              {suzulen.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">Bu önem derecesinde bildirim yok.</p>
              ) : (
                suzulen.map((b) => {
                  const Ikon = b.seviye === "hata" ? AlertOctagon : b.seviye === "uyari" ? AlertTriangle : Info;
                  const kartSinif =
                    b.seviye === "hata"
                      ? "border-destructive/35 border-l-destructive bg-destructive/[0.06]"
                      : b.seviye === "uyari"
                        ? "border-amber-500/35 border-l-amber-500 bg-amber-500/[0.07]"
                        : "border-primary/25 border-l-primary bg-primary/[0.05]";
                  const ikonSinif =
                    b.seviye === "hata"
                      ? "text-destructive"
                      : b.seviye === "uyari"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-primary";
                  return (
                    <div key={b.id} className={cn("rounded-xl border border-l-4 px-3 py-2.5 text-xs", kartSinif)}>
                      <div className="flex items-start gap-2">
                        <Ikon className={cn("mt-0.5 size-3.5 shrink-0", ikonSinif)} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">{b.baslik}</span>
                            {b.satir && personelSec && (
                              <button
                                type="button"
                                onClick={() => {
                                  personelSec(b.satir!);
                                  setAcik(false);
                                }}
                                className="rounded-md border border-destructive/30 bg-card px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10"
                              >
                                Kişiye git
                              </button>
                            )}
                          </div>
                          {b.aciklama && <p className="mt-1 leading-relaxed text-muted-foreground">{b.aciklama}</p>}
                          {b.zirveFarklari && b.zirveFarklari.length > 0 && (
                            <details className="mt-2" open={b.baslik.startsWith("İşveren istisnası")}>
                              <summary className="cursor-pointer text-[11px] font-medium text-amber-700 hover:underline dark:text-amber-400">
                                Karşılaştırma tablosunu göster / gizle ({b.zirveFarklari.length} satır)
                              </summary>
                              <div className="mt-1.5 max-h-48 overflow-auto rounded-lg border bg-card">
                                <table className="w-full tabular text-[11px]">
                                  <thead className="bg-muted/60 text-left">
                                    <tr>
                                      <th className="px-2 py-1">Personel</th>
                                      <th className="px-2 py-1">Şube</th>
                                      <th className="px-2 py-1 text-right">Zirve</th>
                                      <th className="px-2 py-1 text-right">Bordro</th>
                                      <th className="px-2 py-1 text-right">Fark</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {b.zirveFarklari.map(({ satir, kaynak, hesap }) => (
                                      <tr key={satir.anahtar} className="border-t">
                                        <td className="px-2 py-1">{satir.ad} {satir.soyad}</td>
                                        <td className="px-2 py-1 text-muted-foreground">{satir.subeAdi}</td>
                                        <td className="px-2 py-1 text-right">{para(kaynak)}</td>
                                        <td className="px-2 py-1 text-right">{para(hesap)}</td>
                                        <td className="px-2 py-1 text-right font-semibold">{para(hesap - kaynak)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </details>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Prim Ödeme Tablosu: bordroya aktarılacak net tutarların özeti ve çift bordrolu kişilerin zorunlu paylaşım ekranı. */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import type { PrimAyi, PrimOdemeHedefi, PrimOdemeSatiri } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { DurumRozeti, KpiKart } from "../yanhaklar/YanHaklarOrtak";
import { Bos, Kart, kurusOku, Tablo, tam, tdN, tdS, thN, thS } from "./ortak";

const hedefKey = (h: Pick<PrimOdemeHedefi, "hedefPersonelId" | "hedefIstihdamId">) => `${h.hedefPersonelId}:${h.hedefIstihdamId ?? 0}`;
const ONERI_DURUM: Record<string, [string, "yesil" | "uyari" | "tehlike" | "notr"]> = {
  onerildi: ["Onay bekliyor", "uyari"],
  onaylandi: ["Onaylandı", "yesil"],
  reddedildi: ["Reddedildi", "tehlike"],
  geri_alindi: ["Geri alındı", "notr"],
  dustu: ["Düştü", "notr"],
};

export function PrimOdemeTablosu({
  veri, yaz, gonderir, gonderAc, yenile, kisiAc,
}: {
  veri: PrimAyi;
  yaz: boolean;
  gonderir: boolean;
  gonderAc: () => void;
  yenile: () => Promise<void>;
  kisiAc: (id: number) => void;
}) {
  const [ara, setAra] = useState("");
  const [firma, setFirma] = useState("");
  const [yalnizCift, setYalnizCift] = useState(false);
  const [taslaklar, setTaslaklar] = useState<Record<number, Record<string, string>>>({});
  const [kaydediliyor, setKaydediliyor] = useState<number | null>(null);

  useEffect(() => {
    setTaslaklar({});
  }, [veri.yil, veri.ay]);

  const satirlar = veri.odemeTablosu;
  const ciftler = satirlar.filter((x) => x.ciftBordro);
  const bekleyenCiftler = ciftler.filter((x) => !x.paylasimTamam);
  const toplamNet = satirlar.reduce((t, x) => t + x.netKurus, 0);
  const toplamSayim = satirlar.reduce((t, x) => t + x.sayimKurus, 0);
  const firmalar = useMemo(() => [...new Set(satirlar.flatMap((x) => x.hedefler.map((h) => h.firmaAd)))].sort((a, b) => a.localeCompare(b, "tr")), [satirlar]);
  const durduran = veri.ozet.kontroller.some((k) => k.seviye === "DURDURUR" && k.adet > 0);
  const gonderGorunur = gonderir && (veri.ozet.durum !== "GÖNDERİLDİ" || veri.ozet.oneri.reddedilen > 0 || veri.ozet.oneri.geriAlinan > 0);

  const suzulu = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return satirlar.filter((x) => {
      if (yalnizCift && !x.ciftBordro) return false;
      if (firma && !x.hedefler.some((h) => h.firmaAd === firma)) return false;
      if (q && !x.adSoyad.toLocaleLowerCase("tr").includes(q) && !x.sicil.toLocaleLowerCase("tr").includes(q)) return false;
      return true;
    });
  }, [satirlar, ara, firma, yalnizCift]);

  const inputDegeri = (s: PrimOdemeSatiri, h: PrimOdemeHedefi): string => {
    const t = taslaklar[s.kaynakPersonelId];
    if (t && hedefKey(h) in t) return t[hedefKey(h)]!;
    return h.tutarKurus ? String(Math.round(h.tutarKurus / 100)) : "0";
  };

  const hucreDegistir = (s: PrimOdemeSatiri, h: PrimOdemeHedefi, deger: string) => {
    setTaslaklar((prev) => {
      const mevcut = prev[s.kaynakPersonelId] ?? Object.fromEntries(s.hedefler.map((x) => [hedefKey(x), String(Math.round(x.tutarKurus / 100))]));
      return { ...prev, [s.kaynakPersonelId]: { ...mevcut, [hedefKey(h)]: deger } };
    });
  };

  const tumuBuraya = (s: PrimOdemeSatiri, hedef: PrimOdemeHedefi) => {
    const yeni: Record<string, string> = {};
    for (const h of s.hedefler) {
      yeni[hedefKey(h)] = hedefKey(h) === hedefKey(hedef) ? String(Math.round(s.netKurus / 100)) : "0";
    }
    setTaslaklar((prev) => ({ ...prev, [s.kaynakPersonelId]: yeni }));
  };

  const taslakToplam = (s: PrimOdemeSatiri): { toplam: number; gecersiz: boolean } => {
    let toplam = 0;
    let gecersiz = false;
    for (const h of s.hedefler) {
      try {
        const kurus = kurusOku(inputDegeri(s, h));
        if (kurus < 0) gecersiz = true;
        toplam += kurus;
      } catch {
        gecersiz = true;
      }
    }
    return { toplam, gecersiz };
  };

  const kaydet = async (s: PrimOdemeSatiri) => {
    try {
      const dagitim = s.hedefler.map((h) => ({
        hedefPersonelId: h.hedefPersonelId,
        hedefIstihdamId: h.hedefIstihdamId,
        tutarKurus: kurusOku(inputDegeri(s, h)),
      }));
      const toplam = dagitim.reduce((t, x) => t + x.tutarKurus, 0);
      if (toplam !== s.netKurus) {
        toast.error(`Paylaşım toplamı net prime eşit olmalı: fark ${tam(s.netKurus - toplam)} TL`);
        return;
      }
      setKaydediliyor(s.kaynakPersonelId);
      await window.api["prim:odemeDagitim"](veri.yil, veri.ay, s.kaynakPersonelId, dagitim);
      setTaslaklar((prev) => {
        const k = { ...prev };
        delete k[s.kaynakPersonelId];
        return k;
      });
      toast.success(`${s.adSoyad}: prim paylaşımı kaydedildi`);
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(null);
    }
  };

  const sifirla = async (s: PrimOdemeSatiri) => {
    try {
      setKaydediliyor(s.kaynakPersonelId);
      await window.api["prim:odemeDagitim"](veri.yil, veri.ay, s.kaynakPersonelId, null);
      setTaslaklar((prev) => {
        const k = { ...prev };
        delete k[s.kaynakPersonelId];
        return k;
      });
      toast.success(`${s.adSoyad}: kayıtlı paylaşım sıfırlandı`);
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(null);
    }
  };

  return (
    <div className="space-y-3 overflow-auto">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Ödeme satırı" deger={`${satirlar.length} kişi`} alt="bordroya gidecek net primler" />
        <KpiKart etiket="Toplam net ödeme" deger={`${tam(toplamNet)} TL`} alt={toplamSayim ? `sayım kesintisi ${tam(toplamSayim)} TL` : "sayım kesintisi yok"} />
        <KpiKart etiket="Çift bordrolu" deger={`${ciftler.length} kişi`} ton={ciftler.length ? "uyari" : undefined} alt={ciftler.length ? `${ciftler.length - bekleyenCiftler.length} kişi paylaşıldı` : "çift bordro yok"} />
        <KpiKart
          etiket="Paylaşım bekleyen"
          deger={bekleyenCiftler.length ? `${bekleyenCiftler.length} kişi` : "Yok"}
          ton={bekleyenCiftler.length ? "uyari" : "yesil"}
          alt={bekleyenCiftler.length ? "çözülmeden bordroya gönderilmez" : "bordroya gönderime uygun"}
        />
      </div>

      {bekleyenCiftler.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            <b>{bekleyenCiftler.length} çift bordrolu kişide</b> prim paylaşımı yapılmadı. Tüm kişiler için bordroya öneri gönderimi kilitlidir.
          </span>
          <Button size="sm" variant="outline" className="ml-auto h-7 border-red-300 text-xs" onClick={() => setYalnizCift(true)}>
            Yalnız çift bordroluları göster
          </Button>
        </div>
      )}

      <Kart
        baslik="Ödeme Tablosu"
        sag={(
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-8 w-44 text-xs" placeholder="Ad veya sicil ara…" value={ara} onChange={(e) => setAra(e.target.value)} />
            <select
              aria-label="Firma süzgeci"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              value={firma}
              onChange={(e) => setFirma(e.target.value)}
            >
              <option value="">Tüm firmalar</option>
              {firmalar.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <Button size="sm" variant={yalnizCift ? "default" : "outline"} className="h-8 text-xs" onClick={() => setYalnizCift((v) => !v)}>
              Yalnız çift bordrolular ({ciftler.length})
            </Button>
            {gonderGorunur && (
              <Button size="sm" className="h-8 text-xs" disabled={durduran || !veri.ozet.primliSayisi} onClick={gonderAc}>
                <Send className="size-3.5" /> Bordroya öner
              </Button>
            )}
          </div>
        )}
      >
        {!suzulu.length ? (
          <Bos>Bu süzgeçle gösterilecek ödeme satırı yok.</Bos>
        ) : (
          <Tablo
            basliklar={(
              <>
                <th className={thS}>Personel</th>
                <th className={thS}>Sicil</th>
                <th className={thN}>Brüt prim</th>
                <th className={thN}>Sayım</th>
                <th className={thN}>Net ödenecek</th>
                <th className={thS}>Hedef bordro / Paylaşım</th>
                <th className={thS}>Durum</th>
              </>
            )}
          >
            {suzulu.map((s) => {
              if (!s.ciftBordro) {
                const h = s.hedefler[0];
                const dBilgi = h?.oneriDurumu ? ONERI_DURUM[h.oneriDurumu] : null;
                return (
                  <tr key={s.kaynakPersonelId}>
                    <td className={tdS}><button type="button" className="font-medium hover:underline" onClick={() => kisiAc(s.kaynakPersonelId)}>{s.adSoyad}</button></td>
                    <td className={tdS}>{s.sicil || "—"}</td>
                    <td className={tdN}>{tam(s.toplamKurus)}</td>
                    <td className={cn(tdN, s.sayimKurus ? "text-red-700 dark:text-red-400" : "text-muted-foreground")}>{s.sayimKurus ? `−${tam(s.sayimKurus)}` : "0"}</td>
                    <td className={cn(tdN, "font-semibold")}>{tam(s.netKurus)}</td>
                    <td className={tdS}>
                      {h ? (
                        <div className="text-xs">
                          <b>{h.firmaAd}</b> · {h.subeAd} <span className="text-muted-foreground">({h.donemEtiketi})</span>
                        </div>
                      ) : (
                        <span className="text-xs text-red-700 dark:text-red-400">Bu ay bordro satırı yok</span>
                      )}
                    </td>
                    <td className={tdS}>
                      {dBilgi ? <DurumRozeti ton={dBilgi[1]}>{dBilgi[0]}</DurumRozeti> : <DurumRozeti ton={h ? "notr" : "tehlike"}>{h ? "Hazır" : "Eksik"}</DurumRozeti>}
                    </td>
                  </tr>
                );
              }

              const { toplam, gecersiz } = taslakToplam(s);
              const fark = s.netKurus - toplam;
              const mesgul = kaydediliyor === s.kaynakPersonelId;
              const degisti = !!taslaklar[s.kaynakPersonelId];
              return (
                <tr key={s.kaynakPersonelId} className={cn(!s.paylasimTamam ? "bg-amber-50/70 dark:bg-amber-950/20" : "bg-muted/20")}>
                  <td className={cn(tdS, "align-top")}>
                    <button type="button" className="font-medium hover:underline" onClick={() => kisiAc(s.kaynakPersonelId)}>{s.adSoyad}</button>
                    <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">Çift bordro ({s.hedefler.length})</div>
                  </td>
                  <td className={cn(tdS, "align-top")}>{s.sicil || "—"}</td>
                  <td className={cn(tdN, "align-top")}>{tam(s.toplamKurus)}</td>
                  <td className={cn(tdN, "align-top", s.sayimKurus ? "text-red-700 dark:text-red-400" : "text-muted-foreground")}>{s.sayimKurus ? `−${tam(s.sayimKurus)}` : "0"}</td>
                  <td className={cn(tdN, "align-top font-semibold")}>{tam(s.netKurus)}</td>
                  <td className={cn(tdS, "align-top")}>
                    <div className="space-y-1.5">
                      {s.hedefler.map((h) => {
                        const dBilgi = h.oneriDurumu ? ONERI_DURUM[h.oneriDurumu] : null;
                        return (
                          <div key={hedefKey(h)} className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="min-w-48">
                              <b>{h.firmaAd}</b> · {h.subeAd} <span className="text-muted-foreground">({h.donemEtiketi}){h.hedefIstihdamId ? ` [#${h.hedefIstihdamId}]` : ""}</span>
                            </span>
                            <Input
                              aria-label={`${s.adSoyad} ${h.firmaAd} ${h.donemEtiketi} TL`}
                              className="h-7 w-28 text-right text-xs tabular"
                              disabled={!yaz || mesgul}
                              value={inputDegeri(s, h)}
                              onChange={(e) => hucreDegistir(s, h, e.target.value)}
                            />
                            <span className="text-muted-foreground">TL</span>
                            {yaz && (
                              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" disabled={mesgul} onClick={() => tumuBuraya(s, h)}>
                                Tümü buraya
                              </Button>
                            )}
                            {dBilgi && <DurumRozeti ton={dBilgi[1]}>{dBilgi[0]}</DurumRozeti>}
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        <span className={cn("tabular", gecersiz || fark !== 0 ? "font-medium text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400")}>
                          {gecersiz ? "Geçersiz sayı var" : fark === 0 ? "Toplam eşit ✓" : `Fark: ${fark > 0 ? "+" : ""}${tam(fark)} TL`}
                        </span>
                        {yaz && (
                          <>
                            <Button size="sm" className="h-7 text-xs" disabled={mesgul || gecersiz || fark !== 0} onClick={() => void kaydet(s)}>
                              Paylaşımı kaydet
                            </Button>
                            {(s.paylasimTamam || degisti) && (
                              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={mesgul} onClick={() => void sifirla(s)}>
                                <RotateCcw className="size-3" /> Sıfırla
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className={cn(tdS, "align-top")}>
                    {s.paylasimTamam ? (
                      <DurumRozeti ton="yesil"><span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3" /> Paylaşıldı</span></DurumRozeti>
                    ) : (
                      <DurumRozeti ton="tehlike">Paylaşım gerekli</DurumRozeti>
                    )}
                  </td>
                </tr>
              );
            })}
          </Tablo>
        )}
      </Kart>
    </div>
  );
}

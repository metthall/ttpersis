/** Açık pozisyon / işe alım talepleri sekmesi. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { NormTalep, NormTalepDurum, NormTalepOncelik } from "@bordro/db/tipler";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { useSaltOkunur } from "../../uygulama";
import { TALEP_DURUMLARI, TALEP_DURUM_ETIKET, TALEP_ONCELIKLERI, TALEP_ONCELIK_ETIKET, fmtTarih } from "./ortak";

export function TalepSekmesi({
  yenileOzet,
  onYeniAc,
  onDuzenleAc,
  yenileAnahtari,
}: {
  yenileOzet: () => Promise<void>;
  onYeniAc: () => void;
  onDuzenleAc: (t: NormTalep) => void;
  yenileAnahtari: number;
}) {
  const saltOkunur = useSaltOkunur();
  const yazar = !saltOkunur && islemIzni("puantaj.yaz") && islemIzni("lokasyon.oku");
  const [talepler, setTalepler] = useState<NormTalep[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgulId, setMesgulId] = useState<number | null>(null);
  const [durumSuzgec, setDurumSuzgec] = useState<NormTalepDurum | "HEPSI" | "ACIK">("ACIK");
  const [oncelikSuzgec, setOncelikSuzgec] = useState<NormTalepOncelik | null>(null);
  const [silinen, setSilinen] = useState<NormTalep | null>(null);
  const istekRef = useRef(0);

  const yukle = useCallback(async () => {
    const no = ++istekRef.current;
    setYukleniyor(true);
    setHata(null);
    try {
      const r = await window.api["norm:talepListe"]();
      if (no === istekRef.current) setTalepler(r);
    } catch (e) {
      if (no === istekRef.current) {
        const msg = hataMesaji(e);
        setHata(msg);
        toast.error(msg);
      }
    } finally {
      if (no === istekRef.current) setYukleniyor(false);
    }
  }, []);

  useEffect(() => { void yukle(); }, [yukle, yenileAnahtari]);
  useVeriTazele(yukle);

  const sayilar = useMemo(() => {
    const m = new Map<NormTalepDurum, number>();
    for (const d of TALEP_DURUMLARI) m.set(d, 0);
    for (const t of talepler) m.set(t.durum, (m.get(t.durum) ?? 0) + t.adet);
    return m;
  }, [talepler]);

  const suzulen = useMemo(() => talepler.filter((t) => {
    if (durumSuzgec === "ACIK" && (t.durum === "KAPANDI" || t.durum === "İPTAL")) return false;
    if (durumSuzgec !== "ACIK" && durumSuzgec !== "HEPSI" && t.durum !== durumSuzgec) return false;
    if (oncelikSuzgec && t.oncelik !== oncelikSuzgec) return false;
    return true;
  }), [talepler, durumSuzgec, oncelikSuzgec]);

  const acikSayi = useMemo(() => talepler.filter((t) => t.durum !== "KAPANDI" && t.durum !== "İPTAL").reduce((s, t) => s + t.adet, 0), [talepler]);

  const durumDegis = async (t: NormTalep, yeniDurum: NormTalepDurum) => {
    if (mesgulId !== null) return;
    setMesgulId(t.id);
    try {
      await window.api["norm:talepKaydet"]({
        id: t.id,
        lokasyonId: t.lokasyonId,
        gorevAd: t.gorevAd,
        adet: t.adet,
        oncelik: t.oncelik,
        durum: yeniDurum,
        hedefTarih: t.hedefTarih,
        aciklama: t.aciklama,
      });
      toast.success(`Talep durumu “${TALEP_DURUM_ETIKET[yeniDurum].ad}” yapıldı`);
      await Promise.all([yukle(), yenileOzet()]);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgulId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Talep durumları">
          <button
            type="button"
            aria-pressed={durumSuzgec === "ACIK"}
            onClick={() => setDurumSuzgec("ACIK")}
            className={cn("rounded-full border px-3 py-1 text-xs", durumSuzgec === "ACIK" ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
          >
            Açıklar ({acikSayi})
          </button>
          <button
            type="button"
            aria-pressed={durumSuzgec === "HEPSI"}
            onClick={() => setDurumSuzgec("HEPSI")}
            className={cn("rounded-full border px-3 py-1 text-xs", durumSuzgec === "HEPSI" ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
          >
            Tümü
          </button>
          {TALEP_DURUMLARI.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={durumSuzgec === d}
              onClick={() => setDurumSuzgec(d)}
              className={cn("rounded-full border px-3 py-1 text-xs", durumSuzgec === d ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
            >
              {TALEP_DURUM_ETIKET[d].ad} ({sayilar.get(d) ?? 0})
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <div className="w-36">
          <Secim
            deger={oncelikSuzgec}
            degisti={(v) => setOncelikSuzgec(v as NormTalepOncelik | null)}
            bos="Tüm öncelikler"
            secenekler={TALEP_ONCELIKLERI.map((o) => ({ deger: o, etiket: TALEP_ONCELIK_ETIKET[o].ad }))}
            etiket="Öncelik"
          />
        </div>
        {yazar && (
          <Button size="sm" onClick={onYeniAc}><Plus className="size-3.5" /> Yeni talep</Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Lokasyon</th>
              <th className="px-3 py-2 text-left font-medium">Görev</th>
              <th className="px-3 py-2 text-right font-medium">Adet</th>
              <th className="px-3 py-2 text-left font-medium">Öncelik</th>
              <th className="px-3 py-2 text-left font-medium">Durum</th>
              <th className="px-3 py-2 text-left font-medium">Hedef Tarih</th>
              <th className="px-3 py-2 text-left font-medium">Açıklama / Kullanıcı</th>
              <th className="px-3 py-2 text-right font-medium">İşlem</th>
            </tr>
          </thead>
          <tbody>
            {yukleniyor ? (
              <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Yükleniyor…</td></tr>
            ) : hata ? (
              <tr><td colSpan={8} className="p-6 text-center text-destructive">{hata} <Button size="sm" variant="outline" className="ml-2" onClick={() => void yukle()}>Yeniden dene</Button></td></tr>
            ) : suzulen.length ? suzulen.map((t) => (
              <tr key={t.id} className="border-t align-top">
                <td className="px-3 py-2">
                  <div className="font-medium"><span className="font-mono text-muted-foreground">{t.lokasyonKod}</span> {t.lokasyonAd}</div>
                  <div className="text-[11px] text-muted-foreground">{t.firmaKod}{t.bolge ? ` · ${t.bolge}` : ""}</div>
                </td>
                <td className="px-3 py-2 font-medium">{t.gorevAd}</td>
                <td className="px-3 py-2 text-right tabular-nums font-medium">{t.adet}</td>
                <td className="px-3 py-2">
                  <Badge variant="outline" className={cn("text-[10px]", TALEP_ONCELIK_ETIKET[t.oncelik].sinif)}>
                    {TALEP_ONCELIK_ETIKET[t.oncelik].ad}
                  </Badge>
                </td>
                <td className="px-3 py-2">
                  {yazar ? (
                    <div className="w-32">
                      <Secim
                        deger={t.durum}
                        devreDisi={mesgulId === t.id}
                        degisti={(v) => v && void durumDegis(t, v as NormTalepDurum)}
                        secenekler={TALEP_DURUMLARI.map((d) => ({ deger: d, etiket: TALEP_DURUM_ETIKET[d].ad }))}
                        etiket="Talep durumu"
                        className="h-7 text-xs"
                      />
                    </div>
                  ) : (
                    <Badge variant="outline" className={cn("text-[10px]", TALEP_DURUM_ETIKET[t.durum].sinif)}>
                      {TALEP_DURUM_ETIKET[t.durum].ad}
                    </Badge>
                  )}
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtTarih(t.hedefTarih)}</td>
                <td className="px-3 py-2">
                  <div>{t.aciklama || "—"}</div>
                  <div className="text-[10.5px] text-muted-foreground">Açan: {t.acanKullanici}</div>
                </td>
                <td className="px-3 py-2 text-right">
                  {yazar && (
                    <div className="inline-flex">
                      <Button size="icon" variant="ghost" className="size-7" title="Düzenle" aria-label="Talebi düzenle" onClick={() => onDuzenleAc(t)}>
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="size-7" title="Sil" aria-label="Talebi sil" onClick={() => setSilinen(t)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            )) : (
              <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Bu süzgece uyan açık pozisyon talebi yok.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <Onay
        acik={silinen !== null}
        kapat={() => setSilinen(null)}
        baslik="Talep silinsin mi?"
        aciklama={`"${silinen?.lokasyonAd ?? ""} — ${silinen?.gorevAd ?? ""}" (${silinen?.adet ?? 0} kişi) talebi silinecek.`}
        onayla={async () => {
          if (!silinen) return;
          try {
            await window.api["norm:talepSil"](silinen.id);
            toast.success("Talep silindi");
            await Promise.all([yukle(), yenileOzet()]);
          } catch (e) {
            toast.error(hataMesaji(e));
          }
        }}
      />
    </div>
  );
}

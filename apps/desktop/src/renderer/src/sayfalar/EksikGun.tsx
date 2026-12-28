/**
 * Eksik gün mutabakatı: puantajdaki eksik gün kodları (R, Üİ, DZ) ile izin kayıtlarının (rapor, ücretsiz izin,
 * devamsızlık) kişi-ay karşılaştırması. İki taraf eşitlenince onaylanır. Bordroya yazmaz.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, ListChecks, Undo2 } from "lucide-react";
import type { MutabakatOzeti, MutabakatSatiri } from "@bordro/db/tipler";
import { Button } from "@/components/ui/button";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { firmalardan, firmayla, topla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";
import { PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { PBaslik, PBos, PSatir } from "@/components/PanelOge";

const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const TURLER = [["RAPOR", "Rapor"], ["ÜCRETSİZ", "Ücretsiz izin"], ["DEVAMSIZLIK", "Devamsızlık"]] as const;
const DURUM: Record<string, { ad: string; sinif: string }> = {
  ESIT: { ad: "Eşit", sinif: "text-emerald-700" },
  FARK: { ad: "Fark var", sinif: "text-red-700 font-medium" },
  YALNIZ_PUANTAJ: { ad: "Yalnız puantajda", sinif: "text-red-700 font-medium" },
  YALNIZ_IZIN: { ad: "Yalnız izin kaydında", sinif: "text-red-700 font-medium" },
  ONAYLI: { ad: "Mutabık", sinif: "text-emerald-800 font-medium" },
  ONAY_BAYAT: { ad: "Onaydan sonra değişti", sinif: "text-amber-700 font-medium" },
};

function sonBitenAy(): { yil: number; ay: number } {
  const b = new Date();
  return b.getMonth() === 0 ? { yil: b.getFullYear() - 1, ay: 12 } : { yil: b.getFullYear(), ay: b.getMonth() };
}

type Satir = MutabakatSatiri & FirmaBilgisi;
interface Ozet { satirlar: Satir[]; sayilar: MutabakatOzeti["sayilar"]; puantajYok: string[]; firmaSayisi: number }
const SAYILAR: ReadonlyArray<keyof MutabakatOzeti["sayilar"]> = ["ESIT", "FARK", "YALNIZ_PUANTAJ", "YALNIZ_IZIN", "ONAYLI", "ONAY_BAYAT"];
const satirYeri = (s: Satir) => ({ sgk: s.subeAd, kadro: s.lokasyonAd });

export default function EksikGun() {
  const panel = useSagPanel("eksik-gun", "ozet", false, true);
  const [odak, setOdak] = useState<number | null>(null);
  const saltOkunur = useSaltOkunur();
  const { firma, gosterim } = useCalisma();
  const hedefler = useHedefFirmalar();
  const istekNo = useRef(0);
  const [donem, setDonem] = useState(sonBitenAy);
  const [veri, setVeri] = useState<Ozet | null>(null);
  const [yalnizFark, setYalnizFark] = useState(false);

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const no = ++istekNo.current;
    const l = await firmalardan(hedefler, (f) => window.api["eksikGun:ay"](f, donem.yil, donem.ay));
    if (no !== istekNo.current) return;
    setVeri({
      satirlar: l.flatMap((x) => firmayla(x.firma, x.veri.satirlar)),
      sayilar: Object.fromEntries(SAYILAR.map((d) => [d, topla(l, (x) => x.veri.sayilar[d])])) as Ozet["sayilar"],
      puantajYok: l.filter((x) => x.veri.puantajYok).map((x) => x.firma.kod), firmaSayisi: l.length,
    });
  }, [hedefler, donem]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const { gecer, secici } = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(satirYeri), [veri]));

  const kaydir = (n: number) => setDonem(({ yil, ay }) => {
    const t = yil * 12 + (ay - 1) + n;
    return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
  });
  const calistir = async (is: () => Promise<void>) => {
    try { await is(); await yukle(); } catch (e) { toast.error(hataMesaji(e)); }
  };

  const satirlar = (veri?.satirlar ?? []).filter((s) => gecer(satirYeri(s))).filter((s) => !yalnizFark || !["ESIT", "ONAYLI"].includes(s.durum));
  const acik = veri ? veri.sayilar.FARK + veri.sayilar.YALNIZ_PUANTAJ + veri.sayilar.YALNIZ_IZIN + veri.sayilar.ONAY_BAYAT : 0;

  const icerik = (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="icon" onClick={() => kaydir(-1)} aria-label="Önceki ay"><ChevronLeft className="size-4" /></Button>
        <div className="min-w-32 text-center font-medium">{AY_ADI[donem.ay - 1]} {donem.yil}</div>
        <Button variant="outline" size="icon" onClick={() => kaydir(1)} aria-label="Sonraki ay"><ChevronRight className="size-4" /></Button>
        {secici}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={yalnizFark} onChange={(e) => setYalnizFark(e.target.checked)} /> Yalnız açık olanlar
        </label>
        {veri && (
          <div className="ml-auto text-sm text-muted-foreground">
            {acik ? <span className="text-red-700">{acik} kişide açık fark</span> : "Açık fark yok"}
            {" · "}{veri.sayilar.ESIT} eşit, onay bekliyor · {veri.sayilar.ONAYLI} mutabık
          </div>
        )}
      </div>
      {!!veri?.puantajYok.length && (
        <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {firma || veri.puantajYok.length === veri.firmaSayisi ? "" : `${veri.puantajYok.join(", ")}: `}Bu ay için puantaj (PDKS) yüklenmemiş; yalnız izin kayıtları görünüyor. Puantajı Puantaj &gt; PDKS İçe Aktar ekranından yükleyin.
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto rounded border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr>
              {!firma && <th className="px-3 py-2">Firma</th>}<th className="px-3 py-2">Sicil</th><th className="px-3 py-2">Personel</th><th className="px-3 py-2">{gosterim === "sgk" ? "SGK şube" : "Kadro lokasyon"}</th>
              {TURLER.map(([, ad]) => <th key={ad} className="px-3 py-2 text-center">{ad}<div className="font-normal normal-case">puantaj / izin</div></th>)}
              <th className="px-3 py-2">Durum</th><th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {satirlar.map((s) => (
              <tr key={s.personelId} className={cn("cursor-pointer border-t hover:bg-accent/40", odak === s.personelId && "bg-accent/60")} onClick={() => { setOdak(s.personelId); panel.satirdan(); }}>
                {!firma && <td className="px-3 py-1.5 text-xs font-medium">{s.firmaKod}</td>}
                <td className="px-3 py-1.5 font-mono text-xs">{s.sicil ?? ""}</td>
                <td className="px-3 py-1.5">{s.ad}</td>
                <td className="px-3 py-1.5 text-muted-foreground">{(gosterim === "sgk" ? s.subeAd : s.lokasyonAd) ?? ""}</td>
                {TURLER.map(([t]) => (
                  <td key={t} className={cn("px-3 py-1.5 text-center tabular-nums", s.fark[t] !== 0 && "bg-red-50 font-medium text-red-700")}>
                    {s.puantaj[t]} / {s.izin[t]}
                  </td>
                ))}
                <td className={cn("px-3 py-1.5", DURUM[s.durum]!.sinif)}>
                  {DURUM[s.durum]!.ad}
                  {s.onay && <div className="text-xs font-normal text-muted-foreground">{s.onay.kullanici}{s.belgeIslendi ? " · belge işlendi" : ""}</div>}
                </td>
                <td className="px-3 py-1.5 text-right">
                  {!saltOkunur && s.durum !== "ONAYLI" && TURLER.every(([t]) => s.fark[t] === 0) && (
                    <Button size="sm" onClick={() => void calistir(async () => { await window.api["eksikGun:onayla"](s.firmaId, s.personelId, donem.yil, donem.ay, true, null); })}>
                      <Check className="mr-1 size-3.5" />Onayla (belge işlendi)
                    </Button>
                  )}
                  {!saltOkunur && s.onay && (
                    <Button size="sm" variant="ghost" onClick={() => void calistir(async () => { await window.api["eksikGun:geriAl"](s.personelId, donem.yil, donem.ay); })}>
                      <Undo2 className="mr-1 size-3.5" />Geri al
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {!satirlar.length && <tr><td colSpan={firma ? 8 : 9} className="px-3 py-8 text-center text-muted-foreground">Bu ay için eksik gün kaydı yok.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Puantaj kodları: R rapor, Üİ ücretsiz izin, DZ devamsız. İzin kayıtları İzin &amp; Avans ekranından ya da Excel Aktarım &gt; İzin ile gelir.
        Eksik gün neden kodlarının SGK karşılığı AÇIK (kontrol edilecek).
      </p>
    </div>
  );

  const odakSatir = odak !== null ? (veri?.satirlar ?? []).find((s) => s.personelId === odak) : undefined;
  return (
    <PanelKabuk panel={panel} className="h-full" genislik={320}
      baglam={odakSatir ? <b>{odakSatir.ad}</b> : <span className="text-muted-foreground">{AY_ADI[donem.ay - 1]} {donem.yil}</span>}
      sekmeler={[{ id: "ozet", ikon: ListChecks, ad: "Mutabakat", icerik: odakSatir ? <EksikGunPanelIcerik s={odakSatir} /> : <PBos>Tablodan bir kişi seçin.</PBos> }]}>
      {icerik}
    </PanelKabuk>
  );
}

/** Sağ panel: seçili kişinin tür bazında puantaj / izin karşılaştırması (ekrandaki satır verisi). */
function EksikGunPanelIcerik({ s }: { s: Satir }) {
  const d = DURUM[s.durum]!;
  return (
    <>
      <span className={cn("font-medium", d.sinif)}>{d.ad}</span>
      <PSatir a="Sicil" b={s.sicil ?? "—"} />
      <PSatir a="SGK şube" b={s.subeAd ?? "—"} />
      <PSatir a="Kadro lokasyonu" b={s.lokasyonAd ?? "—"} />
      <PBaslik>Gün karşılaştırması</PBaslik>
      {TURLER.map(([t, ad]) => (
        <PSatir key={t} a={ad} b={`${s.puantaj[t]} puantaj / ${s.izin[t]} izin`} ton={s.fark[t] !== 0 ? "eksi" : undefined} />
      ))}
      {s.onay && (
        <>
          <PBaslik>Onay</PBaslik>
          <PSatir a="Onaylayan" b={s.onay.kullanici} />
          <PSatir a="Belge" b={s.belgeIslendi ? "İşlendi" : "—"} />
          {s.onay.not && <PBos>{s.onay.not}</PBos>}
        </>
      )}
    </>
  );
}

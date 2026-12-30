/** Excel aktarma yeri: aylık satış dosyaları ve kişisel kotalar birlikte seçilir, sırayla okunur, toplamlar görülüp onaylanınca geçmişe girer. */
import { Fragment, useState } from "react";
import { Check, FileUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { SatisDosyasi, SatisDosyaTuru } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { DosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBekleyenDosya } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { donemAdi } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { Bos, Kart, Tablo, tam, tdN, tdS, thN, thS } from "../prim/ortak";

const TUR: Record<SatisDosyaTuru, string> = { satis: "Satış", kota: "Kişisel kota", magaza: "Mağaza kotası" };
interface Is { yol: string; ad: string; durum: "sirada" | "okunuyor" | "tamam" | "hata"; hata?: string; aySor?: boolean; donem: string }

export function ExcelAktar({ dosyalar, yaz, yenile }: { dosyalar: SatisDosyasi[]; yaz: boolean; yenile: () => Promise<void> }) {
  const [isler, setIsler] = useState<Is[]>([]), [calisiyor, setCalisiyor] = useState(false), [gecmis, setGecmis] = useState(false);
  const bekleyen = dosyalar.filter((d) => d.durum === "BEKLİYOR"), onayli = dosyalar.filter((d) => d.durum === "ONAYLI");
  const degis = (yol: string, d: Partial<Is>) => setIsler((l) => l.map((x) => (x.yol === yol ? { ...x, ...d } : x)));

  const oku = async (l: Is[]) => {
    setCalisiyor(true);
    // Sırayla: sunucu aynı anda tek büyük dosya okur; biri okunamazsa diğerleri devam eder
    for (const i of l) {
      degis(i.yol, { durum: "okunuyor", hata: undefined });
      try { await window.api["satis:dosyaOku"](i.yol, i.donem || null, gecmis || undefined); degis(i.yol, { durum: "tamam" }); }
      catch (e) { const m = hataMesaji(e); degis(i.yol, { durum: "hata", hata: m, aySor: /ayı seçin|ayını seçin/.test(m) }); }
    }
    await yenile();
    setCalisiyor(false);
  };
  const sec = async () => {
    const yollar = await window.api["dosya:excellerSec"]();
    if (yollar.length) await isle(yollar);
  };
  const isle = async (yollar: string[]) => {
    const l = yollar.map((yol): Is => ({ yol, ad: yol.split("/").slice(1).join("/"), durum: "sirada", donem: "" }));
    setIsler(l);
    await oku(l);
  };
  // Belge Okuyucu'dan gelen dosya
  useBekleyenDosya("satisGecmisi", (yol) => isle([yol]));
  const onayla = async () => {
    try { const n = await window.api["satis:onayla"](bekleyen.map((d) => d.id)); toast.success(`${n} kayıt satış geçmişine eklendi`); setIsler([]); } catch (e) { toast.error(hataMesaji(e)); }
    await yenile();
  };
  const biten = isler.filter((i) => i.durum === "tamam" || i.durum === "hata").length;
  return (
    <div className="space-y-3 overflow-auto">
      <Kart baslik="Excel'den aktar" sag={yaz && <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs" title="Bir kitapta birden çok ay varsa ya da bir ay birden çok kitaba bölünmüşse işaretleyin. Her ay ayrı yazılır, aynı ayın başka kitaptan gelen parçası bekleyen aya eklenir, aynı kitap ikinci kez sayılmaz.">
            <input type="checkbox" checked={gecmis} disabled={calisiyor} onChange={(e) => setGecmis(e.target.checked)} /> Geçmiş dosyası (çok aylı / bölünmüş)
          </label>
          <DosyadanAl hedefler={["satis"]} />
          <Button size="sm" disabled={calisiyor} onClick={() => void sec()}><FileUp /> Dosyaları seç</Button>
        </div>}>
        <div className="grid gap-x-8 gap-y-2 px-4 py-3 text-sm md:grid-cols-2">
          <p><b className="font-medium">Satış dosyaları.</b> Her ay hazırladığınız dosyanın kendisi: <i>Data</i> sayfası okunur. Aynı dosyada <i>Kişisel Kota</i> ve <i>Parametre</i> sayfaları varsa kotalar da alınır. Bütün ayları birlikte seçebilirsiniz.</p>
          <p><b className="font-medium">Yalnız kişisel kotalar.</b> Sütunlar: Sicil No, Ad Soyad, Mağaza, Kişisel Kota. Bir dosyada birden çok ay varsa <i>Dönem</i> sütunu ekleyin (örnek: Kasım 2025). Tek aylık dosyada ay, dosya adından da anlaşılır.</p>
          <p className="md:col-span-2"><b className="font-medium">Geçmiş dosyaları (ilk kurulum).</b> Yılların satışını bir kerede yüklerken <i>Geçmiş dosyası</i> kutusunu işaretleyin: kitaptaki her ay ayrı ay olur, bir ay iki kitaba bölünmüşse parçalar birleşir, aynı kitabı yanlışlıkla tekrar seçseniz bile iki kez sayılmaz. Hepsini yükleyip toplamları kontrol ettikten sonra onaylayın.</p>
        </div>
        {isler.length > 0 && (
          <div className="border-t" data-satis-isler>
            <p className="px-4 pt-2.5 text-xs text-muted-foreground" role="status">{calisiyor ? `${isler.length} dosyadan ${biten} tanesi bitti. Bu ekranı kapatmayın.` : `${isler.length} dosya işlendi${isler.some((i) => i.durum === "hata") ? `, ${isler.filter((i) => i.durum === "hata").length} tanesi alınamadı` : ""}.`}</p>
            <ul className="max-h-60 divide-y overflow-auto text-sm">
              {isler.map((i) => (
                <li key={i.yol} className="flex flex-wrap items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1 truncate">{i.ad}{i.hata && <small className="block whitespace-normal text-red-700 dark:text-red-400">{i.hata}</small>}</span>
                  {i.aySor && !calisiyor && <><Input type="month" className="h-8 w-40" aria-label={`${i.ad} ayı`} value={i.donem} onChange={(e) => degis(i.yol, { donem: e.target.value })} /><Button size="sm" variant="outline" disabled={!i.donem} onClick={() => void oku([i])}>Al</Button></>}
                  <span className={cn("w-20 text-right text-xs", i.durum === "hata" ? "text-red-700 dark:text-red-400" : i.durum === "tamam" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{{ sirada: "Sırada", okunuyor: "Okunuyor…", tamam: "Okundu", hata: "Alınamadı" }[i.durum]}</span>
                </li>))}
            </ul>
          </div>
        )}
      </Kart>
      {bekleyen.length > 0 && (
        <Kart baslik={`Onay bekleyen: ${bekleyen.length} kayıt`} sag={yaz && <Button size="sm" disabled={calisiyor} onClick={() => void onayla()}><Check /> Hepsini onayla</Button>}>
          <p className="border-b px-4 py-2 text-xs text-muted-foreground">Toplamları kendi raporunuzla karşılaştırın, satıra basınca mağaza mağaza açılır. Onaylayana kadar performans tablosuna girmez.</p>
          <Liste l={bekleyen} yaz={yaz && !calisiyor} yenile={yenile} />
        </Kart>
      )}
      <Kart baslik={`Geçmişteki aylar: ${new Set(onayli.map((d) => d.donem)).size}`}>
        {onayli.length ? <Liste l={onayli} yaz={yaz && !calisiyor} yenile={yenile} /> : <Bos>Henüz onaylanmış ay yok.</Bos>}
      </Kart>
    </div>
  );
}

function Liste({ l, yaz, yenile }: { l: SatisDosyasi[]; yaz: boolean; yenile: () => Promise<void> }) {
  const [acik, setAcik] = useState<number | null>(null), [magazalar, setMagazalar] = useState<Array<{ magaza: string; kisi: number; toplamKurus: number }> | null>(null), [silinecek, setSilinecek] = useState<SatisDosyasi | null>(null);
  const ac = async (id: number) => {
    if (acik === id) { setAcik(null); return; }
    setAcik(id); setMagazalar(null);
    try { setMagazalar(await window.api["satis:dosyaMagazalari"](id)); } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <>
      <Tablo basliklar={<><th className={thS}>Ay</th><th className={thS}>Tür</th><th className={thN}>Toplam (TL)</th><th className={thN}>Kişi</th><th className={thN}>Mağaza</th><th className={thN}>Satır</th><th className={thS}>Dosya</th><th /></>}>
        {l.map((d) => (
          <Fragment key={d.id}>
            <tr>
              <td className={tdS}><button type="button" className="font-medium hover:underline" aria-expanded={acik === d.id} onClick={() => void ac(d.id)}>{donemAdi(d.donem)}</button></td><td className={tdS}>{TUR[d.tur]}</td>
              <td className={cn(tdN, "font-semibold")}>{tam(d.toplamKurus)}{d.oncekiKurus !== null && <small className="block font-normal text-amber-700 dark:text-amber-400">{d.oncekiKurus === d.toplamKurus ? "kayıtlı ayla aynı" : `kayıtlı ${tam(d.oncekiKurus)} yerine geçer`}</small>}</td>
              <td className={tdN}>{d.kisi || "–"}</td><td className={tdN}>{d.magaza}</td><td className={tdN}>{d.satir.toLocaleString("tr-TR")}</td>
              <td className={cn(tdS, "text-xs text-muted-foreground")}>{d.dosyaAdi}{d.uyari && <small className="block text-amber-700 dark:text-amber-400">{d.uyari}</small>}</td>
              <td className={tdN}>{yaz && <Button size="icon" variant="ghost" className="size-7" aria-label={`${donemAdi(d.donem)} ${TUR[d.tur]} kaydını sil`} onClick={() => setSilinecek(d)}><Trash2 /></Button>}</td>
            </tr>
            {acik === d.id && <tr><td colSpan={8} className="bg-muted/30 px-6 py-3">{!magazalar ? "Yükleniyor…" : <div className="grid max-h-64 gap-x-8 gap-y-1 overflow-auto text-xs sm:grid-cols-2 lg:grid-cols-3">{magazalar.map((m) => <div key={m.magaza} className="flex justify-between gap-3 border-b py-1"><span className="truncate">{m.magaza}</span><b className="tabular">{tam(m.toplamKurus)}</b></div>)}</div>}</td></tr>}
          </Fragment>))}
      </Tablo>
      <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={silinecek ? `${donemAdi(silinecek.donem)} ${TUR[silinecek.tur].toLocaleLowerCase("tr")} kaydı silinsin mi?` : ""} aciklama="Yalnız satış geçmişinden silinir. Primler ekranı ve bordro etkilenmez, dosyayı yeniden yükleyebilirsiniz."
        onayla={() => window.api["satis:sil"](silinecek!.id).then(yenile).catch((e) => toast.error(hataMesaji(e)))} />
    </>
  );
}

/** Kariyer basamakları (görevden göreve, süre ve not koşuluyla) ve koşulları tamamlayan çalışanlar. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EKSIK_ADI, type KariyerAdayi, type KariyerAdimi } from "@bordro/db/kariyer";
import { HARFLER, TERFI_ARTIS, type Harf } from "@bordro/db/ucret-bant";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { grupYetkisi, islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { kurusTl } from "../ucret/ZamSekmesi";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart, OrnekTablo } from "../yanhaklar/YanHaklarOrtak";

const BOS = { id: undefined as number | undefined, kaynak: null as string | null, hedef: null as string | null, minAy: "12", minHarf: "B" as Harf | "", sart: "" };
const sure = (ay: number): string => (ay < 12 ? `${ay} ay` : `${Math.floor(ay / 12)} yıl${ay % 12 ? ` ${ay % 12} ay` : ""}`);

export function BasamakSekmesi() {
  const { firma } = useCalisma();
  const saltOkunur = useSaltOkunur() || !grupYetkisi(), ucretGorur = islemIzni("alan.ucret");
  const [adimlar, setAdimlar] = useState<KariyerAdimi[] | null>(null);
  const [adaylar, setAdaylar] = useState<KariyerAdayi[]>([]);
  const [gorevler, setGorevler] = useState<{ ad: string; kisi: number }[]>([]);
  const [f, setF] = useState(BOS);
  const [sil, setSil] = useState<KariyerAdimi | null>(null);
  const [suz, setSuz] = useState<"HAZIR" | "RISK" | "">("HAZIR");
  const [ara, setAra] = useState("");
  const yukle = useCallback(async () => {
    const [a, k, g] = await Promise.all([window.api["kariyer:adimlar"](), window.api["kariyer:adaylar"](), window.api["kariyer:gorevler"]()]);
    setAdimlar(a); setAdaylar(k); setGorevler(g);
  }, []);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);
  const kapsam = useMemo(() => adaylar.filter((k) => !firma || k.firmaId === firma.id), [adaylar, firma]);
  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return kapsam.filter((k) => (suz === "HAZIR" ? !k.eksikler.length : suz === "RISK" ? k.risk : true) && (!q || `${k.ad} ${k.soyad} ${k.gorev ?? ""} ${k.hedefAd} ${k.lokasyonAd ?? ""}`.toLocaleLowerCase("tr").includes(q)));
  }, [kapsam, suz, ara]);
  if (!adimlar) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;
  const hazir = (id: number): number => kapsam.filter((k) => k.adimId === id && !k.eksikler.length).length;
  const secenekler = [...new Map([...gorevler.map((g) => [g.ad, `${g.ad} (${g.kisi})`] as const), ...[f.kaynak, f.hedef].filter((x): x is string => !!x && !gorevler.some((g) => g.ad === x)).map((x) => [x, x] as const)])].map(([deger, etiket]) => ({ deger, etiket }));
  const minAy = /^\d{1,3}$/.test(f.minAy.trim()) && Number(f.minAy) <= 600 ? Number(f.minAy) : null;
  const kaydet = async () => {
    if (!f.kaynak || !f.hedef || minAy === null) return;
    try {
      await window.api["kariyer:adimKaydet"]({ ...(f.id ? { id: f.id } : {}), kaynak: f.kaynak, hedef: f.hedef, minAy, minHarf: f.minHarf || null, sart: f.sart.trim() || null });
      setF(BOS); await yukle();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <>
      {!saltOkunur && (
        <FiltreCubugu>
          <Secim className="h-7 w-56 text-xs" aramali yerTutucu="Şimdiki görev" deger={f.kaynak} degisti={(d) => setF({ ...f, kaynak: d })} secenekler={secenekler} />
          <span>→</span>
          <Secim className="h-7 w-56 text-xs" aramali yerTutucu="Sonraki görev" deger={f.hedef} degisti={(d) => setF({ ...f, hedef: d })} secenekler={secenekler} />
          <label className="flex items-center gap-1">Görevde en az <Input type="number" min={0} max={600} className="h-7 w-16 text-right text-xs" value={f.minAy} onChange={(e) => setF({ ...f, minAy: e.target.value })} /> ay</label>
          <label className="flex items-center gap-1">Not en az <select className="h-7 rounded-md border bg-background px-2 text-xs" value={f.minHarf} onChange={(e) => setF({ ...f, minHarf: e.target.value as Harf | "" })}><option value="">aranmaz</option>{HARFLER.map((h) => <option key={h}>{h}</option>)}</select></label>
          <Input className="h-7 w-64 text-xs" placeholder="Diğer şart (eğitim, referans…)" maxLength={1000} value={f.sart} onChange={(e) => setF({ ...f, sart: e.target.value })} />
          <Button size="sm" className="h-7 text-xs" disabled={!f.kaynak || !f.hedef || minAy === null} onClick={() => void kaydet()}>{f.id ? "Basamağı güncelle" : "Basamak ekle"}</Button>
          {f.id && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setF(BOS)}>Vazgeç</Button>}
        </FiltreCubugu>
      )}
      <div className="flex max-h-80 shrink-0 flex-col">
        <OrnekTablo baslik="Basamaklar (bütün firmalar için ortak)" basliklar={[{ ad: "Şimdiki görev" }, { ad: "Sonraki görev" }, { ad: "Süre" }, { ad: "Not" }, { ad: "Diğer şart" }, { ad: "Koşulu tamam", sag: true }, { ad: "" }]}>
          {!adimlar.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Henüz basamak yok. Örneğin Satış Danışmanı'ndan Kıdemli Satış Danışmanı'na 12 ay ve B notu ile başlayın. Sonraki görev listede yoksa önce Organizasyon ekranında açın.</td></tr>}
          {adimlar.map((a) => (
            <tr key={a.id} className="hover:bg-accent/40"><td className="px-3 py-1.5 font-medium">{a.kaynakAd}</td><td className="px-3 py-1.5 font-medium">{a.hedefAd}</td><td className="px-3 py-1.5">en az {a.minAy} ay</td><td className="px-3 py-1.5">{a.minHarf ? `${a.minHarf}${a.minHarf === "A" ? "" : " ve üstü"}` : "Aranmaz"}</td><td className="px-3 py-1.5 text-muted-foreground">{a.sart ?? "—"}</td><td className="px-3 py-1.5 text-right tabular">{hazir(a.id)}</td>
              <td className="px-3 py-1.5">{!saltOkunur && <div className="flex justify-end gap-1"><Button size="sm" variant="ghost" className="h-6 px-1" aria-label="Basamağı düzenle" onClick={() => setF({ id: a.id, kaynak: a.kaynakAd, hedef: a.hedefAd, minAy: String(a.minAy), minHarf: a.minHarf ?? "", sart: a.sart ?? "" })}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" className="h-6 px-1" aria-label="Basamağı sil" onClick={() => setSil(a)}><Trash2 className="size-3.5" /></Button></div>}</td></tr>
          ))}
        </OrnekTablo>
      </div>
      {adimlar.length > 0 && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiKart etiket="Koşulu tamam" deger={String(new Set(kapsam.filter((k) => !k.eksikler.length).map((k) => k.personelId)).size)} ton="yesil" alt="Süre ve not koşulunu karşılayan kişi" />
          <KpiKart etiket="Notu eksik" deger={String(new Set(kapsam.filter((k) => k.eksikler.includes("NOT_YOK")).map((k) => k.personelId)).size)} alt="Performans notu girilince değerlendirilir" />
          {ucretGorur && <KpiKart etiket="Ayrılma riski" deger={String(new Set(kapsam.filter((k) => k.risk).map((k) => k.personelId)).size)} ton="uyari" alt="Notu A ya da B, bandının altlarında, 24 aydır aynı görevde" />}
        </div>
        <OrnekTablo baslik="Adaylar" basliklar={[{ ad: "Personel" }, { ad: "Firma" }, { ad: "Görev" }, { ad: "Lokasyon" }, { ad: "Görevde", sag: true }, { ad: "Not" }, { ad: "Sonraki görev" }, { ad: "Durum" }, ...(ucretGorur ? [{ ad: "Aylık ücret (₺)", sag: true }, { ad: "Terfi önerisi (₺)", sag: true }] : [])]}
          altBilgi={<><Input className="h-7 w-56 text-xs" placeholder="Ad, görev, lokasyon ara" value={ara} onChange={(e) => setAra(e.target.value)} /><select aria-label="Aday süzgeci" className="h-7 rounded-md border bg-background px-2 text-xs" value={suz} onChange={(e) => setSuz(e.target.value as typeof suz)}><option value="HAZIR">Koşulu tamam olanlar</option>{ucretGorur && <option value="RISK">Ayrılma riski olanlar</option>}<option value="">Basamağı olan herkes</option></select><span>{gorunen.length} satır{gorunen.length > 500 ? ", ilk 500'ü gösteriliyor" : ""}</span></>}>
          {!gorunen.length && <tr><td colSpan={ucretGorur ? 10 : 8} className="px-3 py-6 text-center text-muted-foreground">Bu süzgece uyan kimse yok.</td></tr>}
          {gorunen.slice(0, 500).map((k) => (
            <tr key={`${k.personelId}-${k.adimId}`} className="hover:bg-accent/40">
              <td className="px-3 py-1.5 font-medium">{k.ad} {k.soyad}</td><td className="px-3 py-1.5 text-muted-foreground">{k.firmaKod}</td><td className="px-3 py-1.5">{k.gorev}</td><td className="px-3 py-1.5 text-muted-foreground">{k.lokasyonAd ?? "—"}</td>
              <td className="px-3 py-1.5 text-right tabular" title={`Başlangıç ${k.gorevBaslangic.split("-").reverse().join(".")}`}>{sure(k.gorevAy)}</td><td className="px-3 py-1.5">{k.harf ? `${k.harf} (${k.harfYil})` : "—"}</td><td className="px-3 py-1.5 font-medium">{k.hedefAd}</td>
              <td className="px-3 py-1.5"><div className="flex flex-wrap gap-1">{k.eksikler.length ? k.eksikler.map((e) => <DurumRozeti key={e} ton="notr">{EKSIK_ADI[e]}</DurumRozeti>) : <DurumRozeti ton="yesil">Süre ve not tamam</DurumRozeti>}{k.sart && !k.eksikler.length && <DurumRozeti ton="bilgi">Kontrol edin: {k.sart}</DurumRozeti>}{k.kismi && <DurumRozeti ton="notr">Kısmi süreli</DurumRozeti>}{k.risk && <DurumRozeti ton="uyari">Ayrılma riski</DurumRozeti>}</div></td>
              {ucretGorur && <><td className="px-3 py-1.5 text-right tabular">{k.ucret ? kurusTl(k.ucret.aylikKurus) : "—"}</td><td className="px-3 py-1.5 text-right font-semibold tabular" title={k.ucret?.hedefAltKurus ? `Yeni bandın altı ${kurusTl(k.ucret.hedefAltKurus)} ₺` : k.kismi ? "Kısmi süreli: bant kullanılmadı, yalnız artış oranı" : "Sonraki görevin bandı yok"}>{k.ucret ? kurusTl(k.ucret.oneriKurus) : "—"}</td></>}
            </tr>
          ))}
        </OrnekTablo>
      </>}
      <BilgiSeridi>Terfi burada yapılmaz: görev personel kartında, ücret Ücretlendirme ekranında değiştirilir. {ucretGorur && `Terfi önerisi, ücretin %${TERFI_ARTIS} fazlası ile sonraki görevin bant altından yüksek olanıdır; kısmi sürelide bant kullanılmaz. `}Görevdeki süre kartın geçmişindeki son görev değişikliğinden, kayıt yoksa kıdem başlangıcından sayılır.</BilgiSeridi>
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Basamak silinsin mi?" aciklama={sil ? `${sil.kaynakAd} görevinden ${sil.hedefAd} görevine giden basamak silinecek.` : ""}
        onayla={async () => { if (!sil) return; try { await window.api["kariyer:adimSil"](sil.id); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } }} />
    </>
  );
}

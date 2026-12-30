/** Yedekleme planı: boş kalmaması gereken görevler ve yerlerine geçebilecek kişiler. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { hazirAdayVar, HAZIRLIK_ADI, yedekGucu, type Hazirlik, type KritikGorev, type PerformansSatiri } from "@bordro/db/kariyer";
import type { LokasyonKatalogSatiri } from "@bordro/db/tipler";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart } from "../yanhaklar/YanHaklarOrtak";

const buYil = (): number => Number(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 4));

export function YedekSekmesi() {
  const { firma, firmalar } = useCalisma();
  const saltOkunur = useSaltOkunur();
  const [liste, setListe] = useState<KritikGorev[] | null>(null);
  const [kisiler, setKisiler] = useState<PerformansSatiri[]>([]);
  const [gorevler, setGorevler] = useState<string[]>([]);
  const [lokasyonlar, setLokasyonlar] = useState<LokasyonKatalogSatiri[]>([]);
  const [f, setF] = useState({ firmaId: null as string | null, lokasyonId: null as string | null, gorev: null as string | null, aciklama: "" });
  const [sil, setSil] = useState<KritikGorev | null>(null);
  const yukle = useCallback(async () => { setListe(await window.api["kariyer:yedekler"]()); }, []);
  useEffect(() => {
    yukle().catch((e) => toast.error(hataMesaji(e)));
    if (saltOkunur) return;
    window.api["kariyer:notlar"](buYil()).then(setKisiler, (e) => toast.error(hataMesaji(e)));
    window.api["kariyer:gorevler"]().then((g) => setGorevler(g.map((x) => x.ad)), (e) => toast.error(hataMesaji(e)));
    if (islemIzni("lokasyon.oku")) window.api["lokasyon:katalog"]().then(setLokasyonlar, () => undefined);
  }, [yukle, saltOkunur]);
  useVeriTazele(yukle);
  const kapsam = useMemo(() => (liste ?? []).filter((k) => !firma || k.firmaId === firma.id), [liste, firma]);
  const kisiSecenek = useMemo(() => kisiler.map((k) => ({ deger: String(k.personelId), etiket: `${k.ad} ${k.soyad} · ${k.firmaKod}${k.gorev ? ` · ${k.gorev}` : ""}${k.harf ? ` · ${k.harf}` : ""}` })), [kisiler]);
  if (!liste) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;
  const firmaId = firma ? String(firma.id) : f.firmaId;
  const yap = async (is: () => Promise<unknown>): Promise<boolean> => { try { await is(); await yukle(); return true; } catch (e) { toast.error(hataMesaji(e)); return false; } };
  const guc = yedekGucu(kapsam), acikta = kapsam.filter((k) => !hazirAdayVar(k)).length;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Yedek gücü" deger={guc === null ? "—" : `%${guc}`} ton={guc === null ? "normal" : guc >= 80 ? "yesil" : guc >= 50 ? "uyari" : "tehlike"} alt="Şimdi hazır en az bir adayı olan kritik görevler" />
        <KpiKart etiket="Kritik görev" deger={String(kapsam.length)} alt={`${acikta} görevin hazır yedeği yok`} />
        <KpiKart etiket="Boş görev" deger={String(kapsam.filter((k) => !k.gorevdekiler.length).length)} ton={kapsam.some((k) => !k.gorevdekiler.length) ? "uyari" : "normal"} alt="Şu an bu görevde çalışan yok" />
        <KpiKart etiket="Aday" deger={String(new Set(kapsam.flatMap((k) => k.adaylar.filter((a) => !a.ayrildi && !a.gorevde).map((a) => a.personelId))).size)} alt="Birden çok göreve aday olan bir kez sayılır" />
      </div>
      {!saltOkunur && (
        <FiltreCubugu>
          <span className="font-medium">Kritik görev ekle:</span>
          {firma ? <span>{firma.kod}</span> : <Secim className="h-7 w-52 text-xs" yerTutucu="Firma" deger={f.firmaId} degisti={(d) => setF({ ...f, firmaId: d, lokasyonId: null })} secenekler={firmalar.map((x) => ({ deger: String(x.id), etiket: `${x.kod} ${x.unvan}` }))} />}
          <Secim className="h-7 w-52 text-xs" bos="Firmanın tamamı" devreDisi={!firmaId} deger={f.lokasyonId} degisti={(d) => setF({ ...f, lokasyonId: d })} secenekler={lokasyonlar.filter((l) => String(l.firma_id) === firmaId).map((l) => ({ deger: String(l.id), etiket: l.ad }))} />
          <Secim className="h-7 w-56 text-xs" aramali yerTutucu="Görev" deger={f.gorev} degisti={(d) => setF({ ...f, gorev: d })} secenekler={gorevler} />
          <Input className="h-7 w-56 text-xs" placeholder="Açıklama (isteğe bağlı)" maxLength={1000} value={f.aciklama} onChange={(e) => setF({ ...f, aciklama: e.target.value })} />
          <Button size="sm" className="h-7 text-xs" disabled={!firmaId || !f.gorev} onClick={() => void yap(() => window.api["kariyer:kritikKaydet"]({ firmaId: Number(firmaId), lokasyonId: f.lokasyonId ? Number(f.lokasyonId) : null, gorev: f.gorev!, aciklama: f.aciklama.trim() || null })).then((ok) => { if (ok) setF({ ...f, gorev: null, aciklama: "" }); })}>Ekle</Button>
        </FiltreCubugu>
      )}
      {!kapsam.length && <div className="rounded-lg border bg-card px-3 py-8 text-center text-sm text-muted-foreground">Henüz kritik görev yok. Boş kalması mağazayı ya da işi durduracak görevlerle başlayın; örneğin mağaza müdürü.</div>}
      <div className="grid gap-3 lg:grid-cols-2">
        {kapsam.map((k) => (
          <div key={k.id} className="space-y-2 rounded-xl border bg-card p-3 text-xs">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{k.gorevAd}</div><div className="text-muted-foreground">{k.firmaKod} · {k.lokasyonAd ?? "Firmanın tamamı"}{k.aciklama ? ` · ${k.aciklama}` : ""}</div></div>
              <DurumRozeti ton={hazirAdayVar(k) ? "yesil" : "tehlike"}>{hazirAdayVar(k) ? "Yedeği hazır" : "Hazır yedeği yok"}</DurumRozeti>
              {!saltOkunur && <Button size="sm" variant="ghost" className="h-6 px-1" aria-label={`${k.gorevAd} kritik görevini sil`} onClick={() => setSil(k)}><Trash2 className="size-3.5" /></Button>}
            </div>
            <div>Görevde: {k.gorevdekiler.length ? <b>{k.gorevdekiler.slice(0, 5).join(", ")}{k.gorevdekiler.length > 5 ? ` ve ${k.gorevdekiler.length - 5}${k.gorevdekiler.length === 20 ? "+" : ""} kişi` : ""}</b> : <DurumRozeti ton="uyari">Boş</DurumRozeti>}</div>
            <ul className="space-y-1">
              {k.adaylar.map((a) => (
                <li key={a.personelId} className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1">
                  <span className="font-medium">{a.ad}</span><span className="text-muted-foreground">{[a.firmaKod, a.gorev, a.lokasyonAd].filter(Boolean).join(" · ")}</span>{a.harf && <DurumRozeti>Not {a.harf}</DurumRozeti>}{a.ayrildi && <DurumRozeti ton="tehlike">İşten ayrıldı</DurumRozeti>}{a.gorevde && !a.ayrildi && <DurumRozeti ton="uyari">Artık bu görevde</DurumRozeti>}{a.aciklama && <span className="text-muted-foreground">{a.aciklama}</span>}
                  <span className="ml-auto flex items-center gap-1">
                    {saltOkunur || a.gorev === null && a.ad === "Başka firmadan aday" ? <DurumRozeti ton={a.hazirlik === "HAZIR" ? "yesil" : "bilgi"}>{HAZIRLIK_ADI[a.hazirlik]}</DurumRozeti> : <>
                      <select aria-label={`${a.ad} hazırlık`} disabled={a.ayrildi} className="h-6 rounded border bg-background px-1" value={a.hazirlik} onChange={(e) => void yap(() => window.api["kariyer:adayKaydet"](k.id, a.personelId, e.target.value as Hazirlik, a.aciklama))}>{(Object.keys(HAZIRLIK_ADI) as Hazirlik[]).map((h) => <option key={h} value={h}>{HAZIRLIK_ADI[h]}</option>)}</select>
                      <Button size="sm" variant="ghost" className="h-6 px-1" aria-label={`${a.ad} adaylıktan çıkar`} onClick={() => void yap(() => window.api["kariyer:adayKaydet"](k.id, a.personelId, null))}><X className="size-3.5" /></Button></>}
                  </span>
                </li>
              ))}
            </ul>
            {!saltOkunur && <Secim className="h-7 text-xs" aramali yerTutucu="Aday ekle" deger={null} degisti={(d) => { if (d) void yap(() => window.api["kariyer:adayKaydet"](k.id, Number(d), "GELISIYOR")); }} secenekler={kisiSecenek.filter((x) => !k.adaylar.some((a) => String(a.personelId) === x.deger))} />}
          </div>
        ))}
      </div>
      <BilgiSeridi>Görevde çalışanları program personel kartlarından bulur. Yeni aday "1-2 yılda hazır" olarak eklenir; hazır olduğunda değiştirin. İşten ayrılan ya da artık bu görevde çalışan aday yedek gücüne sayılmaz.</BilgiSeridi>
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Kritik görev silinsin mi?" aciklama={sil ? `${sil.gorevAd} (${sil.lokasyonAd ?? sil.firmaKod}) ve ${sil.adaylar.length} adayı listeden silinecek.` : ""} onayla={() => sil && yap(() => window.api["kariyer:kritikSil"](sil.id))} />
    </>
  );
}

/** AI > Agentlar: asistanın ve kendi yardımcılarınızın görevi, araçları, skill'leri, modeli, zamanı ve çalışmaları. */
import { useCallback, useEffect, useState } from "react";
import { Bot, Copy, FlaskConical, Loader2, Play, Plus, RefreshCw, Save, Sparkles, Trash2, Wand2 } from "lucide-react";
import { SERBESTLIKLER, type AiAgenti, type AiAgentGirdisi, type AiCalismaOzeti, type AiGelistirme } from "@bordro/db/ai-gelistirme";
import { ayarGorunur, dugumTanimi, sonrakiZaman, varsayilanAyar, zamanSorunu } from "@bordro/db/akis";
import { Onay } from "@/components/Onay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { kullaniciIzinleri } from "../../moduller";
import { istek } from "../../web/api-istemci";
import { AyarGirdisi } from "../otomasyon/AyarPaneli";
import { zamanYaz } from "../otomasyon/ortak";
import { Bos } from "../prim/ortak";
import { Alan, aracOgeleri, ayni, CalismaGorunumu, DenemePenceresi, HalRozeti, IkiBolme, ListeSatiri, ModelSecimi, SecimListesi, skillOgeleri, surer, Surumler, useGecis, useGelistirme, Uyari, YaziylaKur, type GelistirmeVerisi } from "./ortak";
import { useAiDurum } from "./ai-durum";

const YENI: AiAgentGirdisi = { ad: "", aciklama: "", yonerge: "", araclar: { yeni: false, liste: [] }, skiller: { yeni: true, liste: [] }, model: null, bicim: "hizli", serbestlik: "sor", enCokAdim: 25, herkes: false, takvim: null, gorev: "", acik: false };
const girdi = (a: AiAgenti): AiAgentGirdisi => ({ ad: a.ad, aciklama: a.aciklama, yonerge: a.yonerge, araclar: a.araclar, skiller: a.skiller, model: a.model, bicim: a.bicim, serbestlik: a.serbestlik, enCokAdim: a.enCokAdim, herkes: a.herkes, takvim: a.takvim, gorev: a.gorev, acik: a.acik });

export default function Agentlar() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Agentlar yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

function Icerik() {
  const g = useGelistirme(), { v, hata } = g, [id, setId] = useState<number | null>(null), [yeni, setYeni] = useState(false), [t, setT] = useState<AiAgentGirdisi | null>(null), [kur, setKur] = useState(false);
  const secili = yeni ? null : v?.agentlar.find((a) => a.id === id) ?? v?.agentlar[0] ?? null, kirli = Boolean(t && (yeni ? !ayni(t, YENI) : secili && !ayni(t, girdi(secili)))), { gec, pencere } = useGecis(kirli);
  useEffect(() => { if (!yeni) setT(secili ? girdi(secili) : null); }, [yeni, secili?.id, secili?.guncelleme]); // eslint-disable-line react-hooks/exhaustive-deps
  const yeniAc = (x: Partial<AiAgentGirdisi> = {}) => { setYeni(true); setT({ ...YENI, ...x }); };
  return (
    <div className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Bot className="size-5 text-primary" /> Agentlar</h1>
        <p className="mr-auto text-sm text-muted-foreground">Asistanın ve belli bir işi yapan yardımcılarınızın neyi bileceğini, neyi yapabileceğini siz seçersiniz.</p>
        <Button size="sm" variant="outline" onClick={() => gec(() => setKur(true))}><Wand2 /> Yazıyla kur</Button>
        <Button size="sm" onClick={() => gec(() => yeniAc())}><Plus /> Yeni agent</Button>
      </div>
      {hata ? <Bos>{hata}</Bos> : !v ? <Bos>Yükleniyor…</Bos> : (
        <IkiBolme sol={<div className="min-h-0 flex-1 space-y-0.5 overflow-auto p-2">
          {v.agentlar.map((a) => <ListeSatiri key={a.id} secili={secili?.id === a.id} sec={() => gec(() => { setYeni(false); setId(a.id); })} ad={<span className="flex items-center gap-1.5">{a.asistan ? <Sparkles className="size-3.5 text-primary" /> : <Bot className="size-3.5 text-muted-foreground" />}<span className="truncate">{a.ad}</span></span>} alt={a.acik && a.sonraki ? `Sıradaki: ${zamanYaz(a.sonraki)}` : a.aciklama || (a.asistan ? "Persis AI sohbet yardımcısı" : "Elle ya da akıştan çalışır")} sag={a.acik ? <span className="size-2 shrink-0 rounded-full bg-emerald-500" title="Zamanlı çalışma açık" /> : undefined} />)}
          {yeni && <ListeSatiri secili sec={() => {}} ad={t?.ad || "Yeni agent"} alt="Kaydedilmedi" />}
          {v.agentlar.length === 1 && !yeni && <p className="px-2 pt-3 text-xs text-muted-foreground">Henüz kendi agentınız yok. “Yazıyla kur” ile ne yapmasını istediğinizi yazmanız yeter.</p>}
        </div>}>
          {t && <Duzenleyici key={yeni ? "yeni" : secili!.id} g={g} v={v} t={t} setT={setT} a={secili} kirli={kirli || yeni} kaydedildi={(x) => { setYeni(false); setId(x); }} vazgec={() => { setYeni(false); if (secili) setT(girdi(secili)); }} kopyala={() => gec(() => yeniAc({ ...t, ad: `${t.ad} (kopya)`, acik: false }))} />}
        </IkiBolme>
      )}
      {kur && <YaziylaKur<Partial<AiAgentGirdisi>> tur="agent" yer="Örnek: Her ayın 28'inde bütün firmaların bordrosunu denetlesin, eksik IBAN ve puantaj farklarını bulsun, bana görev açsın." kapat={() => setKur(false)} al={(x) => yeniAc({ ...x, takvim: x.takvim ? { ...varsayilanAyar("zaman"), ...x.takvim } : null })} />}
      {pencere}
    </div>
  );
}

function Duzenleyici({ g, v, t, setT, a, kirli, kaydedildi, vazgec, kopyala }: { g: GelistirmeVerisi; v: AiGelistirme; t: AiAgentGirdisi; setT: (t: AiAgentGirdisi) => void; a: AiAgenti | null; kirli: boolean; kaydedildi: (id: number) => void; vazgec: () => void; kopyala: () => void }) {
  const [giden, setGiden] = useState(false), [pencere, setPencere] = useState<"dene" | "calistir" | "duzelt" | "sil" | null>(null), [sekme, setSekme] = useState("gorev"), yaz = (p: Partial<AiAgentGirdisi>) => setT({ ...t, ...p }), asistan = a?.asistan === true;
  const araclar = aracOgeleri(v.araclar, asistan), skiller = skillOgeleri(v.skiller), say = (l: typeof araclar, s: AiAgentGirdisi["araclar"]) => l.filter((o) => s.yeni !== s.liste.includes(o.ad)).length, { durum } = useAiDurum(), model = durum?.modeller.find((m) => m.id === t.model) ?? durum?.modeller[0];
  const kaydet = async () => {
    setGiden(true); let id = a?.id ?? 0;
    if (await g.islem(async () => { id = (await istek<{ id: number }>(a ? "PUT" : "POST", a ? `/api/ai/agentlar/${a.id}` : "/api/ai/agentlar", t)).id; }, asistan ? "Asistan kaydedildi" : "Agent kaydedildi")) kaydedildi(id);
    setGiden(false);
  };
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">{t.ad || "Yeni agent"}</h2>
        {a && <Surumler<AiAgentGirdisi> tur="agent" id={a.id} al={(x) => setT(asistan ? { ...t, yonerge: x.yonerge, araclar: x.araclar, skiller: x.skiller, enCokAdim: x.enCokAdim } : { ...YENI, ...x })} ozet={(x) => x.yonerge || "Yönerge yok"} />}
        {!asistan && <>{a && <><Button size="sm" variant="ghost" onClick={kopyala}><Copy /> Kopyala</Button><Button size="sm" variant="ghost" onClick={() => setPencere("sil")}><Trash2 /> Sil</Button></>}
          <Button size="sm" variant="outline" onClick={() => setPencere("duzelt")}><Wand2 /> AI ile düzelt</Button>
          <Button size="sm" variant="outline" disabled={!t.yonerge.trim()} onClick={() => setPencere("dene")}><FlaskConical /> Dene</Button>
          {a && <Button size="sm" variant="outline" disabled={kirli} title={kirli ? "Önce kaydedin" : undefined} onClick={() => setPencere("calistir")}><Play /> Çalıştır</Button>}</>}
        {kirli && <Button size="sm" variant="ghost" onClick={vazgec}>Vazgeç</Button>}
        <Button size="sm" disabled={!kirli || giden} onClick={() => void kaydet()}>{giden ? <Loader2 className="animate-spin" /> : <Save />} Kaydet</Button>
      </div>
      {a && !asistan && !a.benim && <Uyari>Bu agentı {a.sahip ?? "silinmiş bir kullanıcı"} kaydetti ve kendi başına onun yetkisiyle çalışıyor. Siz kaydederseniz sizin yetkinizle çalışır.</Uyari>}
      <Tabs value={sekme} onValueChange={setSekme}>
        <TabsList className="flex-wrap"><TabsTrigger value="gorev">{asistan ? "Yönerge" : "İş tanımı"}</TabsTrigger><TabsTrigger value="araclar">Araçlar ({say(araclar, t.araclar)})</TabsTrigger><TabsTrigger value="skiller">Skill'ler ({say(skiller, t.skiller)})</TabsTrigger>{!asistan && <TabsTrigger value="zaman">Zaman{t.acik ? " ●" : ""}</TabsTrigger>}{a && !asistan && <TabsTrigger value="calismalar">Çalışmalar</TabsTrigger>}</TabsList>
        <TabsContent value="gorev" className="space-y-4 pt-3">
          {asistan ? <p className="text-sm text-muted-foreground">Asistan yalnız okur, hiçbir kaydı değiştirmez. Modelini her soruda Persis AI sohbetinin altından seçersiniz.</p> : <div className="grid gap-3 sm:grid-cols-2">
            <Alan ad="Ad" icin="ag-ad"><Input id="ag-ad" value={t.ad} maxLength={80} placeholder="Ay sonu denetçisi" onChange={(e) => yaz({ ad: e.target.value })} /></Alan>
            <Alan ad="Kısa açıklama" icin="ag-ac"><Input id="ag-ac" value={t.aciklama} maxLength={1000} placeholder="Ay sonunda eksikleri bulur" onChange={(e) => yaz({ aciklama: e.target.value })} /></Alan></div>}
          <Alan ad={asistan ? "Asistana ek yönerge" : "Ne yapacak, nasıl yapacak"} icin="ag-yon" ipucu={asistan ? "Her soruda geçerli kurallarınız. Örnek: “Tutarları kuruşsuz yaz, mağaza adlarını kısaltma.”" : "Yeni işe başlayan birine anlatır gibi yazın: neye baksın, neyi önemsesin, sonucu nasıl yazsın."}><Textarea id="ag-yon" rows={asistan ? 6 : 12} value={t.yonerge} maxLength={40000} onChange={(e) => yaz({ yonerge: e.target.value })} /></Alan>
          {!asistan && <>
            <fieldset className="space-y-1.5"><legend className="pb-1 text-xs font-medium">Ne kadar serbest</legend><div className="grid gap-2 lg:grid-cols-3" role="radiogroup" aria-label="Ne kadar serbest">{SERBESTLIKLER.map((x) => <button key={x.kod} type="button" role="radio" aria-checked={t.serbestlik === x.kod} onClick={() => yaz({ serbestlik: x.kod })} className={cn("rounded-lg border px-3 py-2 text-left", t.serbestlik === x.kod ? "border-primary bg-primary/5" : "hover:bg-accent")}><span className="block text-sm font-medium">{x.ad}</span><span className="text-[11px] leading-snug text-muted-foreground">{x.aciklama}</span></button>)}</div></fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Alan ad="Kendi başına çalışırken kullanacağı model" ipucu="Persis AI sohbetinde konuşurken modeli yine siz seçersiniz."><ModelSecimi deger={t.model} degisti={(x) => yaz({ model: x })} bos="İlk modelim" /></Alan>
              <Alan ad="En çok adım" icin="ag-adim" ipucu="Araç kullanıp düşünme turu. Uzun işlerde artırın."><Input id="ag-adim" type="number" min={3} max={80} className="w-28" value={t.enCokAdim} onChange={(e) => yaz({ enCokAdim: Math.round(Number(e.target.value)) || 3 })} /></Alan>
            </div>
            {model?.ajan && !model.yalnizAjan && <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={t.bicim === "ajan"} onCheckedChange={(x) => yaz({ bicim: x === true ? "ajan" : "hizli" })} /><span>Uzun iş biçimi (Claude Agent)<span className="block text-[11px] text-muted-foreground">İşi parçalara böler, alt görevleri aynı anda yürütür. Daha yavaş ve pahalıdır.</span></span></label>}
            <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={t.herkes} onCheckedChange={(x) => yaz({ herkes: x === true })} /><span>Asistanı kullanan herkes bu agentla konuşabilsin<span className="block text-[11px] text-muted-foreground">Konuşan kişi yalnız kendi yetkisi kadarını görür. Kapalıysa siz ve AI yöneticileri konuşur.</span></span></label>
          </>}
          {asistan && <Alan ad="Bir soruda en çok adım" icin="ag-adim2"><Input id="ag-adim2" type="number" min={3} max={80} className="w-28" value={t.enCokAdim} onChange={(e) => yaz({ enCokAdim: Math.round(Number(e.target.value)) || 3 })} /></Alan>}
        </TabsContent>
        <TabsContent value="araclar" className="space-y-3 pt-3">{asistan && <p className="text-xs text-muted-foreground">İş yapan araçlar (görev açma, ödeme önerme gibi) asistana verilmez, yalnız agentlarda seçilir.</p>}<SecimListesi ne="araç" ogeler={araclar} secim={t.araclar} degisti={(x) => yaz({ araclar: x })} /></TabsContent>
        <TabsContent value="skiller" className="pt-3"><SecimListesi ne="skill" ogeler={skiller} secim={t.skiller} degisti={(x) => yaz({ skiller: x })} /></TabsContent>
        {!asistan && <TabsContent value="zaman" className="space-y-4 pt-3"><Zaman t={t} yaz={yaz} /></TabsContent>}
        {a && !asistan && <TabsContent value="calismalar" className="pt-3"><Calismalar agentId={a.id} /></TabsContent>}
      </Tabs>
      {pencere === "dene" && <DenemePenceresi baslik={`Dene: ${t.ad || "Yeni agent"}`} aciklama="Ekrandaki hâliyle çalışır, kaydetmeniz gerekmez. Yapacağı işleri gösterir, hiçbirini yapmaz." gorev={t.gorev} kapat={() => setPencere(null)} gonder={(gorev) => istek("POST", "/api/ai/agentlar/dene", { agent: { ...t, ad: t.ad || "Yeni agent" }, gorev })} />}
      {pencere === "calistir" && a && <DenemePenceresi baslik={`Çalıştır: ${a.ad}`} dugme="Çalıştır" aciklama={`Sizin yetkinizle çalışır. ${SERBESTLIKLER.find((x) => x.kod === a.serbestlik)!.aciklama} Pencereyi kapatsanız da sürer.`} gorev={a.gorev} kapat={() => setPencere(null)} gonder={(gorev) => istek("POST", `/api/ai/agentlar/${a.id}/calistir`, { gorev })} />}
      {pencere === "duzelt" && <YaziylaKur<Partial<AiAgentGirdisi>> tur="agent" mevcut={{ ad: t.ad, aciklama: t.aciklama, yonerge: t.yonerge, gorev: t.gorev, serbestlik: t.serbestlik, takvim: t.takvim, araclar: araclar.filter((o) => t.araclar.yeni !== t.araclar.liste.includes(o.ad)).map((o) => o.ad), skiller: skiller.filter((o) => t.skiller.yeni !== t.skiller.liste.includes(o.ad)).map((o) => o.ad) }} yer="Örnek: Finans ödemelerine de baksın, gecikenleri ayrıca yazsın." kapat={() => setPencere(null)} al={(x) => setT({ ...t, ...x, takvim: x.takvim ? { ...varsayilanAyar("zaman"), ...t.takvim, ...x.takvim } : t.takvim })} />}
      <Onay acik={pencere === "sil"} kapat={() => setPencere(null)} baslik={`“${a?.ad}” silinsin mi?`} aciklama="Çalışma geçmişi ve önceki sürümleri de silinir. Bu agentı kullanan otomasyon akışları hata verir." onayla={() => g.islem(() => istek("DELETE", `/api/ai/agentlar/${a!.id}`), "Agent silindi")} />
    </div>
  );
}

const ZAMAN = dugumTanimi("zaman")!;
function Zaman({ t, yaz }: { t: AiAgentGirdisi; yaz: (p: Partial<AiAgentGirdisi>) => void }) {
  const z = { ...varsayilanAyar("zaman"), ...t.takvim }, sorun = zamanSorunu(z), sonraki = !sorun ? sonrakiZaman(z, new Date()) : null;
  return (
    <>
      <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={t.acik} onCheckedChange={(x) => yaz({ acik: x === true, takvim: t.takvim ?? varsayilanAyar("zaman") })} /><span>Kendi başına, zamanı gelince çalışsın<span className="block text-[11px] text-muted-foreground">Sonucu Otomasyon &gt; Onay kutusu'na uyarı olarak yazar. Kapalıyken elle, Persis AI sohbetinden ya da bir akıştan çalışır.</span></span></label>
      {t.acik && <div className="space-y-3 rounded-lg border p-3"><div className="grid gap-3 sm:grid-cols-2">{ZAMAN.ayarlar.filter((x) => ayarGorunur(x, z, ZAMAN.ayarlar)).map((x) => <div key={x.ad} className="space-y-1.5"><Label className="text-xs">{x.etiket}</Label><AyarGirdisi x={x} tur="zaman" ayar={z} yaz={(ad, y) => yaz({ takvim: { ...z, [ad]: y } })} alanlar={[]} secenekler={null} kapali={false} />{x.ipucu && <p className="text-[11px] text-muted-foreground">{x.ipucu}.</p>}</div>)}</div>
        <p className={cn("text-xs", sorun ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>{sorun ?? (sonraki ? `Kaydedince ilk çalışma: ${zamanYaz(sonraki.toISOString())}` : "")}</p></div>}
      <Alan ad="Her çalışmada verilecek görev" icin="ag-gorev" ipucu="Dene ve Çalıştır pencerelerinde de hazır gelir."><Textarea id="ag-gorev" rows={4} value={t.gorev} maxLength={20000} placeholder="Bu ayın bordrosunu bütün firmalarda denetle, eksikleri yaz." onChange={(e) => yaz({ gorev: e.target.value })} /></Alan>
    </>
  );
}

const BASLATAN: Record<AiCalismaOzeti["baslatan"], string> = { elle: "Elle", zaman: "Zamanı gelince", akis: "Akıştan", deneme: "Deneme" };
function Calismalar({ agentId }: { agentId: number }) {
  const [l, setL] = useState<AiCalismaOzeti[] | null>(null), [hata, setHata] = useState(""), [acik, setAcik] = useState<number | null>(null);
  const oku = useCallback(() => { istek<{ liste: AiCalismaOzeti[] }>("GET", `/api/ai/calismalar?agent=${agentId}`).then((r) => { setL(r.liste); setHata(""); }, (e) => setHata(hataMesaji(e))); }, [agentId]);
  useEffect(oku, [oku]);
  const suren = l?.some((x) => surer(x.durum));
  useEffect(() => { if (!suren) return; const s = window.setInterval(oku, 5_000); return () => window.clearInterval(s); }, [suren, oku]);
  if (hata) return <p className="text-sm text-destructive">{hata}</p>;
  if (!l) return <Loader2 className="size-4 animate-spin" />;
  return (
    <div className="space-y-2">
      <div className="flex items-center"><p className="mr-auto text-xs text-muted-foreground">Sizin yetkinizle yürüyen son 100 çalışma. 90 gün saklanır.</p><Button size="sm" variant="ghost" onClick={oku}><RefreshCw /> Yenile</Button></div>
      {!l.length ? <Bos>Henüz çalışmadı.</Bos> : <ul className="divide-y rounded-md border">{l.map((x) => <li key={x.id}>
        <button type="button" aria-expanded={acik === x.id} onClick={() => setAcik(acik === x.id ? null : x.id)} className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"><HalRozeti hal={x.durum} /><span className="min-w-0 flex-1 truncate">{x.gorev}</span>{x.isSayisi > 0 && <Badge variant="secondary">{x.isSayisi} iş</Badge>}<span className="text-xs text-muted-foreground">{BASLATAN[x.baslatan]} · {zamanYaz(x.baslangic)}</span></button>
        {acik === x.id && <div className="border-t bg-muted/20 p-3"><CalismaGorunumu id={x.id} bitti={surer(x.durum) ? oku : undefined} /></div>}</li>)}</ul>}
    </div>
  );
}

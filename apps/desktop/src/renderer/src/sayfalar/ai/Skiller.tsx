/** AI > Skill'ler: yapay zekâya bir işin nasıl yapılacağını anlatan yöntemler. Programla gelenler değiştirilmez; kopyası onların yerine geçer. */
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, Copy, Download, FileUp, FlaskConical, Loader2, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { kisaAd, metindekiAraclar, seciliMi, type AiGelistirme, type AiSkillGirdisi, type AiSkilli } from "@bordro/db/ai-gelistirme";
import { BicimliMetin } from "@/components/asistan/BicimliMetin";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { kullaniciIzinleri } from "../../moduller";
import { istek } from "../../web/api-istemci";
import { Bos } from "../prim/ortak";
import { Alan, AramaKutusu, ayni, DenemePenceresi, IkiBolme, KimlerKullanir, kucult, ListeSatiri, ModelSecimi, Surumler, useGecis, useGelistirme, Uyari, YaziylaKur, type GelistirmeVerisi } from "./ortak";

const BOS: AiSkillGirdisi = { ad: "", baslik: "", aciklama: "", komut: null, metin: "# Amaç\n\n\n# Adımlar\n1. \n2. \n\n# Dikkat\n- \n\n# Yanıt\n" };
const girdi = (s: AiSkilli): AiSkillGirdisi => ({ ad: s.ad, baslik: s.baslik, aciklama: s.aciklama, komut: s.komut, metin: s.metin });

export default function Skiller() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Skill'ler yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

type Acik = { id: number | null; asil: AiSkillGirdisi; t: AiSkillGirdisi };
function Icerik() {
  const g = useGelistirme(), { v, hata } = g, [ad, setAd] = useState<string | null>(null), [yeni, setYeni] = useState<Acik | null>(null), [q, setQ] = useState(""), [kur, setKur] = useState(false), dosya = useRef<HTMLInputElement>(null);
  const secili = v?.skiller.find((s) => s.ad === ad) ?? (yeni ? null : v?.skiller[0] ?? null);
  const [t, setT] = useState<AiSkillGirdisi | null>(null), asil = yeni ? yeni.asil : secili ? girdi(secili) : null, kirli = Boolean(t && asil && !ayni(t, asil)), { gec, pencere } = useGecis(kirli);
  useEffect(() => { setT(yeni ? yeni.t : secili ? girdi(secili) : null); }, [yeni, secili?.ad, secili?.surum, secili?.kaynak]); // eslint-disable-line react-hooks/exhaustive-deps
  const ac = (s: AiSkilli) => gec(() => { setYeni(null); setAd(s.ad); }), yeniAc = (x: Partial<AiSkillGirdisi> = {}) => { setAd(null); setYeni({ id: null, asil: BOS, t: { ...BOS, ...x } }); };
  const dosyaAl = async (f: File) => { try { const s = await istek<AiSkillGirdisi>("POST", "/api/ai/skiller/oku", { dosya: await f.text() }); gec(() => yeniAc(s)); } catch (e) { toast.error(hataMesaji(e)); } };
  const gruplar = (["kendi", "degisik", "program"] as const).map((k) => ({ k, l: (v?.skiller ?? []).filter((s) => s.kaynak === k && kucult(`${s.baslik} ${s.ad} ${s.aciklama}`).includes(kucult(q))) })).filter((x) => x.l.length);
  return (
    <div className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><BookOpenText className="size-5 text-primary" /> Skill'ler</h1>
        <p className="mr-auto text-sm text-muted-foreground">Bir işin sizin istediğiniz gibi nasıl yapılacağını yazarsınız; asistan ve agentlar uygun işte okuyup uygular.</p>
        <input ref={dosya} type="file" accept=".md,text/markdown" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void dosyaAl(f); }} />
        <Button size="sm" variant="outline" onClick={() => dosya.current?.click()}><FileUp /> Dosyadan al</Button>
        <Button size="sm" variant="outline" onClick={() => gec(() => setKur(true))}><Wand2 /> Yazıyla kur</Button>
        <Button size="sm" onClick={() => gec(() => yeniAc())}><Plus /> Yeni skill</Button>
      </div>
      {hata ? <Bos>{hata}</Bos> : !v ? <Bos>Yükleniyor…</Bos> : (
        <IkiBolme sol={<><div className="border-b p-2"><AramaKutusu deger={q} degisti={setQ} yer="Skill ara" /></div><div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
          {yeni && <ListeSatiri secili sec={() => {}} ad={t?.baslik || "Yeni skill"} alt="Kaydedilmedi" />}
          {gruplar.map(({ k, l }) => <div key={k}><h3 className="px-2 pb-1 text-[11px] font-semibold text-muted-foreground">{{ kendi: "Benim yazdıklarım", degisik: "Değiştirdiklerim", program: "Programla gelenler" }[k]}</h3>{l.map((s) => <ListeSatiri key={s.ad} secili={!yeni && secili?.ad === s.ad} sec={() => ac(s)} ad={s.baslik} soluk={s.kapali} alt={s.komut ? `/${s.komut}` : s.aciklama} />)}</div>)}
        </div></>}>
          {t && <Duzenleyici key={yeni ? "yeni" : secili!.ad} g={g} v={v} t={t} setT={setT} s={yeni ? null : secili} kirli={kirli || yeni !== null}
            kaydedildi={(x) => { setYeni(null); setAd(x); }} silindi={() => { setAd(null); }} kopyala={(s) => gec(() => { setAd(null); setYeni({ id: null, asil: girdi(s), t: girdi(s) }); })} vazgec={() => { setYeni(null); setT(secili ? girdi(secili) : null); }} />}
        </IkiBolme>
      )}
      {kur && <YaziylaKur<Omit<AiSkillGirdisi, "ad">> tur="skill" yer="Örnek: Mağaza maliyeti sorulunca son üç ayı karşılaştırsın, bütçeyi aşanları üstte yazsın, nedenini puantajdan bulsun." kapat={() => setKur(false)} al={(x) => yeniAc({ ...x, komut: x.komut ?? null, ad: kisaAd(x.baslik, "-") })} />}
      {pencere}
    </div>
  );
}

function Duzenleyici({ g, v, t, setT, s, kirli, kaydedildi, silindi, kopyala, vazgec }: { g: GelistirmeVerisi; v: AiGelistirme; t: AiSkillGirdisi; setT: (t: AiSkillGirdisi) => void; s: AiSkilli | null; kirli: boolean; kaydedildi: (ad: string) => void; silindi: () => void; kopyala: (s: AiSkilli) => void; vazgec: () => void }) {
  const [giden, setGiden] = useState(false), [onizle, setOnizle] = useState(false), [dene, setDene] = useState(false), [duzelt, setDuzelt] = useState(false), [sil, setSil] = useState(false), [model, setModel] = useState<string | null>(null), kutu = useRef<HTMLTextAreaElement>(null);
  const salt = s?.kaynak === "program", yaz = (p: Partial<AiSkillGirdisi>) => setT({ ...t, ...p }), kopyaMi = !s && v.skiller.some((x) => x.ad === t.ad);
  const adlar = useMemo(() => v.araclar.map((a) => a.ad), [v]), kullanilan = useMemo(() => metindekiAraclar(t.metin, adlar), [t.metin, adlar]), aracBul = (ad: string) => v.araclar.find((a) => a.ad === ad)!;
  const eksikler = s ? v.agentlar.filter((a) => seciliMi(a.skiller, s.ad)).map((a) => ({ a, l: kullanilan.filter((x) => aracBul(x).kapali || !seciliMi(a.araclar, x) || (a.asistan && aracBul(x).yazan)) })).filter((x) => x.l.length) : [];
  const kaydet = async () => {
    setGiden(true);
    const x = { ...t, ad: t.ad || kisaAd(t.baslik, "-") }, id = s?.id;
    if (await g.islem(() => (id ? istek("PUT", `/api/ai/skiller/${id}`, x) : istek("POST", "/api/ai/skiller", x)), "Skill kaydedildi")) kaydedildi(x.ad);
    setGiden(false);
  };
  const aracEkle = (ad: string | null) => { if (!ad) return; const k = kutu.current, b = k?.selectionStart ?? t.metin.length; yaz({ metin: `${t.metin.slice(0, b)}\`${ad}\`${t.metin.slice(b)}` }); };
  const indir = () => { const u = URL.createObjectURL(new Blob([`---\nname: ${t.ad || kisaAd(t.baslik, "-")}\ntitle: ${t.baslik}\ndescription: ${t.aciklama.replace(/\s+/g, " ")}\n${t.komut ? `command: ${t.komut}\n` : ""}---\n\n${t.metin}\n`], { type: "text/markdown" })), a = document.createElement("a"); a.href = u; a.download = `${t.ad || kisaAd(t.baslik, "-") || "skill"}.md`; a.click(); URL.revokeObjectURL(u); };
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">{t.baslik || "Yeni skill"} {s && <Badge variant="outline">{s.kaynak === "program" ? "Programla gelir" : s.kaynak === "degisik" ? `Değiştirilmiş · ${s.surum}. sürüm` : `${s.surum}. sürüm`}</Badge>}</h2>
        {s && <Button size="sm" variant="ghost" onClick={() => void g.islem(() => istek("POST", "/api/ai/kapali", { tur: "skill", adlar: [s.ad], kapali: !s.kapali }), s.kapali ? "Skill açıldı" : "Skill herkese kapatıldı")}>{s.kapali ? "Yeniden aç" : "Herkese kapat"}</Button>}
        {s?.id && <Surumler<AiSkillGirdisi> tur="skill" id={s.id} al={(x) => setT({ ...x, ad: s.ad, komut: x.komut ?? null })} ozet={(x) => x.metin} />}
        <Button size="sm" variant="ghost" onClick={indir}><Download /> İndir</Button>
        {s?.id && <Button size="sm" variant="ghost" onClick={() => setSil(true)}><Trash2 /> {s.kaynak === "degisik" ? "Programdakine dön" : "Sil"}</Button>}
        <Button size="sm" variant="outline" disabled={!t.metin.trim()} onClick={() => setDene(true)}><FlaskConical /> Dene</Button>
        {salt ? <Button size="sm" onClick={() => kopyala(s)}><Copy /> Kopyala ve değiştir</Button> : <>
          <Button size="sm" variant="outline" onClick={() => setDuzelt(true)}><Wand2 /> AI ile düzelt</Button>
          {kirli && <Button size="sm" variant="ghost" onClick={vazgec}>Vazgeç</Button>}
          <Button size="sm" disabled={!kirli || giden} onClick={() => void kaydet()}>{giden ? <Loader2 className="animate-spin" /> : <Save />} Kaydet</Button></>}
      </div>
      {s?.kapali && <Uyari>Bu skill herkese kapalı: ne asistan ne agentlar kullanır.</Uyari>}
      {salt && <Uyari>Programla gelen skill'in kendisi değişmez. “Kopyala ve değiştir” derseniz sizin yazdığınız onun yerine geçer; silerseniz programdaki geri gelir.</Uyari>}
      {kopyaMi && <Uyari>Kaydedince programla gelen “{v.skiller.find((x) => x.ad === t.ad)?.baslik}” yerine bu kullanılır.</Uyari>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Alan ad="Ad" icin="sk-ad"><Input id="sk-ad" value={t.baslik} disabled={salt} maxLength={80} placeholder="Mağaza maliyet yorumu" onChange={(e) => yaz({ baslik: e.target.value, ...(!s && !kopyaMi ? { ad: kisaAd(e.target.value, "-") } : {}) })} /></Alan>
        <Alan ad="Kısa komut (isteğe bağlı)" icin="sk-komut" ipucu="Asistanda / yazınca çıkar. Yalnız küçük İngilizce harf."><Input id="sk-komut" value={t.komut ?? ""} disabled={salt} maxLength={21} placeholder="maliyet" onChange={(e) => yaz({ komut: e.target.value.replace(/^\//, "").toLowerCase() || null })} /></Alan>
      </div>
      <Alan ad="Ne zaman kullanılsın" icin="sk-ne" ipucu="Yapay zekâ skill'i bu cümleye bakarak seçer. Sorulabilecek cümlelerden örnek yazın."><Textarea id="sk-ne" rows={2} value={t.aciklama} disabled={salt} maxLength={1000} placeholder="Mağaza ya da lokasyon maliyeti sorulduğunda kullan. Örnek: “Kasımda hangi mağaza pahalıydı?”" onChange={(e) => yaz({ aciklama: e.target.value })} /></Alan>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-xs"><span className="mr-auto font-medium">Yöntem</span>
          {!salt && !onizle && <Secim className="h-7 w-52 text-xs" deger={null} yerTutucu="Metne araç ekle" aramali degisti={aracEkle} secenekler={v.araclar.map((a) => ({ deger: a.ad, etiket: `${a.etiket} (${a.modul})` }))} />}
          <Button size="sm" variant="ghost" className="h-7" onClick={() => setOnizle(!onizle)}>{onizle ? "Yazıya dön" : "Önizle"}</Button></div>
        {onizle ? <div className="min-h-72 rounded-md border p-3 text-sm"><BicimliMetin metin={t.metin} /></div> : <Textarea ref={kutu} aria-label="Yöntem" rows={18} value={t.metin} readOnly={salt} maxLength={60000} onChange={(e) => yaz({ metin: e.target.value })} className="font-mono text-xs leading-relaxed" />}
      </div>
      <Alan ad="Bu skill'in istediği araçlar" ipucu="Yöntemde adı geçen araçlardan kendiliğinden bulunur."><div className="flex flex-wrap gap-1.5">{kullanilan.length ? kullanilan.map((x) => <Badge key={x} variant="outline" title={aracBul(x).aciklama}>{aracBul(x).etiket}</Badge>) : <span className="text-xs text-muted-foreground">Araç adı geçmiyor.</span>}</div></Alan>
      {s && <Alan ad="Kimler kullansın"><KimlerKullanir tur="skill" ad={s.ad} agentlar={v.agentlar} islem={g.islem} /></Alan>}
      {eksikler.map(({ a, l }) => <Uyari key={a.id}><span className="flex flex-wrap items-center gap-2"><span className="mr-auto">{a.ad}, bu skill'in istediği {l.map((x) => aracBul(x).etiket).join(", ")} aracını kullanamıyor.</span>{l.some((x) => !aracBul(x).kapali && !(a.asistan && aracBul(x).yazan)) && <Button size="sm" variant="outline" className="h-7" onClick={() => void g.islem(() => istek("POST", "/api/ai/dagitim", { agentId: a.id, tur: "arac", adlar: l.filter((x) => !aracBul(x).kapali && !(a.asistan && aracBul(x).yazan)), acik: true }), "Araçlar verildi")}>Araçları ver</Button>}</span></Uyari>)}
      {dene && <DenemePenceresi baslik={`Dene: ${t.baslik || "Yeni skill"}`} aciklama="Ekrandaki hâliyle, asistanın araçlarıyla dener. Kaydetmeniz gerekmez, hiçbir yere yazılmaz." gorev="" kapat={() => setDene(false)} gonder={(gorev) => istek("POST", "/api/ai/skiller/dene", { baslik: t.baslik, metin: t.metin, model, gorev })} />}
      {!salt && <Alan ad="Denemede kullanılacak model" className="max-w-sm"><ModelSecimi deger={model} degisti={setModel} bos="İlk modelim" /></Alan>}
      {duzelt && <YaziylaKur<Omit<AiSkillGirdisi, "ad">> tur="skill" mevcut={{ baslik: t.baslik, aciklama: t.aciklama, komut: t.komut ?? undefined, metin: t.metin }} yer="Örnek: Bir de geçen yılın aynı ayıyla karşılaştırsın." kapat={() => setDuzelt(false)} al={(x) => setT({ ...t, ...x, komut: x.komut ?? t.komut })} />}
      <Onay acik={sil} kapat={() => setSil(false)} baslik={s?.kaynak === "degisik" ? "Programdaki hâline dönülsün mü?" : `“${s?.baslik}” silinsin mi?`} aciklama="Yazdığınız metin ve önceki sürümleri silinir." onayMetni={s?.kaynak === "degisik" ? "Programdakine dön" : "Sil"} onayla={async () => { if (await g.islem(() => istek("DELETE", `/api/ai/skiller/${s!.id}`), "Silindi") && s?.kaynak !== "degisik") silindi(); }} />
    </div>
  );
}

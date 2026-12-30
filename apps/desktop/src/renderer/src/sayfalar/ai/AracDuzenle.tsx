/** Kod yazmadan araç: bir veri kaynağının süzülmüş hâli, girdileri sabitlenmiş hazır araç ya da otomasyon akışı. */
import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { kisaAd, kisiIster, type AiAracGirdisi, type AiGelistirme, type AracGirdiOzeti, type AracTarifi } from "@bordro/db/ai-gelistirme";
import { ayarGorunur, dugumAlanlari, DUGUMLER, dugumTanimi, MODULLER, varsayilanAyar, type AkisSecenekleri, type Alan as KayitAlani, type AyarAlani, type Girdi, sutunlariBilinmez } from "@bordro/db/akis";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { AyarGirdisi, KosulGirdisi } from "../otomasyon/AyarPaneli";
import { Alan } from "./ortak";

type Veri = Extract<AracTarifi, { tur: "veri" }>;
/** Yapay zekâya bırakılması beklenen ayarlar: firma, ay, kişi */
const ONERILEN = ["firma", "donem", "kimin"];
export const yeniVeri = (kaynak = "personeller"): Veri => {
  const adlar = (dugumTanimi(kaynak)?.ayarlar ?? []).map((x) => x.ad), ayar = varsayilanAyar(kaynak);
  if ("firma" in ayar) ayar.firma = "tumu";
  return { tur: "veri", kaynak, ayar, aiDoldurur: ONERILEN.filter((x) => adlar.includes(x)), girdiler: [], kosullar: null, sirala: null, enCok: 200, alanlar: [] };
};
export const YENI_ARAC: AiAracGirdisi = { ad: "", etiket: "", aciklama: "", tanim: yeniVeri() };

const TURLER: Array<{ kod: AracTarifi["tur"]; ad: string; aciklama: string }> = [
  { kod: "veri", ad: "Veri sorgusu", aciklama: "Programın bir listesi, sizin süzdüğünüz hâliyle" },
  { kod: "hazir", ad: "Hazır aracı uyarla", aciklama: "Hazır bir aracın bazı girdilerini sabitleyin" },
  { kod: "akis", ad: "Otomasyon akışı", aciklama: "Kendi kurduğunuz akışı çalıştırır, sonucunu alır" },
];

/** Tek girdi; `karisik` tipte JSON yazılır. */
export function DegerGirdisi({ g, deger, degisti, id }: { g: AracGirdiOzeti; deger: unknown; degisti: (v: unknown) => void; id: string }) {
  const [json, setJson] = useState(deger === undefined || g.tip !== "karisik" ? "" : JSON.stringify(deger, null, 1));
  if (g.tip === "evet") return <Secim id={id} deger={deger === undefined ? null : String(deger)} bos={g.zorunlu ? undefined : "Boş"} yerTutucu="Seçin" degisti={(v) => degisti(v === null ? undefined : v === "true")} secenekler={[{ deger: "true", etiket: "Evet" }, { deger: "false", etiket: "Hayır" }]} />;
  if (g.tip === "secim") return <Secim id={id} deger={deger === undefined ? null : String(deger)} bos={g.zorunlu ? undefined : "Boş"} yerTutucu="Seçin" degisti={(v) => degisti(v ?? undefined)} secenekler={g.secenekler ?? []} />;
  if (g.tip === "karisik") return <Textarea id={id} rows={4} className="font-mono text-xs" value={json} placeholder="{ }" onChange={(e) => { setJson(e.target.value); try { degisti(e.target.value.trim() ? JSON.parse(e.target.value) : undefined); } catch { /* yazım sürüyor */ } }} />;
  return <Input id={id} type={g.tip === "sayi" ? "number" : "text"} value={deger === undefined || deger === null ? "" : String(deger)} onChange={(e) => degisti(e.target.value === "" ? undefined : g.tip === "sayi" ? Number(e.target.value) : e.target.value)} />;
}

export function AracDuzenle({ v, t, degisti, yeni, liste }: { v: AiGelistirme; t: AiAracGirdisi; degisti: (t: AiAracGirdisi) => void; yeni: boolean; liste: AkisSecenekleri | null }) {
  const d = t.tanim, yaz = (p: Partial<AiAracGirdisi>) => degisti({ ...t, ...p });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Alan ad="Ad" icin="ar-ad"><Input id="ar-ad" value={t.etiket} maxLength={80} placeholder="Kıdemli personel" onChange={(e) => yaz({ etiket: e.target.value, ...(yeni ? { ad: kisaAd(e.target.value, "_") } : {}) })} /></Alan>
        <Alan ad="Kısa ad" icin="ar-kisa" ipucu={yeni ? "Skill yazılarında araç bu adla geçer; sonradan değişmez." : "Skill yazılarında bu adla geçer."}><Input id="ar-kisa" value={t.ad} maxLength={50} disabled={!yeni} className="font-mono text-xs" onChange={(e) => yaz({ ad: e.target.value })} /></Alan>
      </div>
      <Alan ad="Ne işe yarar, ne zaman kullanılsın" icin="ar-ne" ipucu="Yapay zekâ aracı buna bakarak seçer; ne getirdiğini açık yazın."><Textarea id="ar-ne" rows={2} value={t.aciklama} maxLength={2000} placeholder="Kıdemi belirli yıldan çok olan çalışanları şubeleriyle listeler." onChange={(e) => yaz({ aciklama: e.target.value })} /></Alan>
      <div role="radiogroup" aria-label="Aracın türü" className="grid gap-2 sm:grid-cols-3">{TURLER.map((x) => (
        <button key={x.kod} type="button" role="radio" aria-checked={d.tur === x.kod} onClick={() => d.tur !== x.kod && yaz({ tanim: x.kod === "veri" ? yeniVeri() : x.kod === "hazir" ? { tur: "hazir", arac: "", sabit: {} } : { tur: "akis", akisId: 0 } })} className={cn("rounded-lg border px-3 py-2 text-left", d.tur === x.kod ? "border-primary bg-primary/5" : "hover:bg-accent")}><span className="block text-sm font-medium">{x.ad}</span><span className="text-[11px] text-muted-foreground">{x.aciklama}</span></button>))}</div>
      {d.tur === "veri" ? <VeriAyari d={d} degisti={(tanim) => yaz({ tanim })} liste={liste} /> : d.tur === "hazir" ? <HazirAyari v={v} d={d} degisti={(tanim) => yaz({ tanim })} /> : (
        <Alan ad="Akış" ipucu="Yalnız “Elle ya da başka akıştan” başlayan, yayımlanmış akışlar. Akışın sorduğu bilgileri yapay zekâ doldurur. Yazan adımı olan akış yalnız agentlara verilir.">
          <Secim deger={d.akisId ? String(d.akisId) : null} yerTutucu="Akış seçin" aramali degisti={(x) => yaz({ tanim: { tur: "akis", akisId: Number(x) || 0 } })} secenekler={(liste?.akislar ?? []).filter((a) => a.tetik === "elle").map((a) => ({ deger: String(a.id), etiket: a.ad }))} />
        </Alan>
      )}
    </div>
  );
}

function HazirAyari({ v, d, degisti }: { v: AiGelistirme; d: Extract<AracTarifi, { tur: "hazir" }>; degisti: (d: AracTarifi) => void }) {
  const a = v.araclar.find((x) => x.ad === d.arac), sabit = (ad: string, x: unknown, sil = false) => { const s = { ...d.sabit, [ad]: x }; if (sil) delete s[ad]; degisti({ ...d, sabit: s }); };
  return (
    <div className="space-y-3">
      <Alan ad="Hangi araç" {...(a ? { ipucu: a.aciklama } : {})}><Secim deger={d.arac || null} yerTutucu="Araç seçin" aramali degisti={(x) => degisti({ tur: "hazir", arac: x ?? "", sabit: {} })} secenekler={v.araclar.filter((x) => x.kaynak === "program" && !x.dis).map((x) => ({ deger: x.ad, etiket: `${x.etiket} (${x.modul})` }))} /></Alan>
      {a && <div className="divide-y rounded-md border">{a.girdiler.map((g) => { const var_ = Object.hasOwn(d.sabit, g.ad); return (
        <div key={g.ad} className="grid gap-2 px-3 py-2 sm:grid-cols-[1fr_16rem] sm:items-start"><div className="text-xs"><span className="font-medium">{g.ad}</span>{g.zorunlu && <span className="text-rose-600">*</span>}{g.aciklama && <p className="line-clamp-2 text-[11px] text-muted-foreground">{g.aciklama}</p>}</div>
          <div className="space-y-1.5"><label className="flex items-center gap-2 text-xs"><Checkbox checked={!var_} onCheckedChange={(x) => sabit(g.ad, g.tip === "evet" ? true : g.tip === "secim" ? g.secenekler?.[0] : g.tip === "sayi" ? 0 : g.tip === "karisik" ? {} : "", x === true)} /> Yapay zekâ doldursun</label>{var_ && <DegerGirdisi id={`sabit-${g.ad}`} g={{ ...g, zorunlu: true }} deger={d.sabit[g.ad]} degisti={(x) => sabit(g.ad, x ?? (g.tip === "metin" ? "" : null))} />}</div></div>); })}
        {!a.girdiler.length && <p className="px-3 py-2 text-xs text-muted-foreground">Bu aracın girdisi yok.</p>}</div>}
    </div>
  );
}

const GIRDILER: AyarAlani = { ad: "girdi", etiket: "Sorular", tip: "girdiler" }, ALANLAR: AyarAlani = { ad: "alanlar", etiket: "Alanlar", tip: "alanListe" };
function VeriAyari({ d, degisti, liste }: { d: Veri; degisti: (d: AracTarifi) => void; liste: AkisSecenekleri | null }) {
  const [bakiyor, setBakiyor] = useState(false), t = dugumTanimi(d.kaynak), yaz = (p: Partial<Veri>) => degisti({ ...d, ...p }), acikUclu = sutunlariBilinmez(d.kaynak);
  const alanlar: KayitAlani[] = dugumAlanlari({ id: "arac", data: { tur: d.kaynak, ayar: d.ayar } }), sorular: KayitAlani[] = d.girdiler.map((g: Girdi) => ({ ad: g.ad, etiket: `Soru: ${g.etiket || g.ad}`, tip: g.tip })), kisi = kisiIster(d);
  const alanlariGetir = async () => { setBakiyor(true); try { const l = await window.api["otomasyon:alanBul"]({ tur: d.kaynak, ayar: { ...d.ayar, firma: "tumu" }, firmaId: null }); yaz({ ayar: { ...d.ayar, bulunanAlanlar: l } }); toast.success(`${l.length} alan bulundu`); } catch (e) { toast.error(hataMesaji(e)); } finally { setBakiyor(false); } };
  return (
    <div className="space-y-4">
      <Alan ad="Veri kaynağı" ipucu={t ? `${t.aciklama}.` : undefined}><Secim deger={d.kaynak || null} aramali yerTutucu="Kaynak seçin" degisti={(x) => degisti(yeniVeri(x ?? "personeller"))} secenekler={DUGUMLER.filter((x) => x.grup === "veri").map((x) => ({ deger: x.kod, etiket: `${x.modul ? `${MODULLER[x.modul]}: ` : ""}${x.ad}` }))} /></Alan>
      {t && t.ayarlar.length > 0 && <div className="divide-y rounded-md border">{t.ayarlar.filter((x) => ayarGorunur(x, d.ayar, t.ayarlar)).map((x) => {
        const ai = d.aiDoldurur.includes(x.ad);
        return <div key={x.ad} className="grid gap-2 px-3 py-2 sm:grid-cols-[10rem_1fr_11rem] sm:items-center"><Label className="text-xs">{x.etiket}{x.zorunlu && !ai && <span className="text-rose-600">*</span>}</Label>
          <div>{ai ? <span className="text-xs text-muted-foreground">{x.ad === "kimin" ? "Soruda kişi geçerse o kişi, yoksa herkes" : "Soruya göre"}</span> : x.tip === "evet" ? <Checkbox aria-label={x.etiket} checked={(d.ayar[x.ad] ?? x.varsayilan) === true} onCheckedChange={(y) => yaz({ ayar: { ...d.ayar, [x.ad]: y === true } })} />
            : x.tip === "metin" ? <Input aria-label={x.etiket} value={String(d.ayar[x.ad] ?? "")} className="h-8 text-xs" onChange={(e) => yaz({ ayar: { ...d.ayar, [x.ad]: e.target.value } })} />
            : <AyarGirdisi x={x} tur={d.kaynak} ayar={d.ayar} yaz={(ad, y) => yaz({ ayar: { ...d.ayar, [ad]: y, ...(acikUclu && ad !== "bulunanAlanlar" ? { bulunanAlanlar: undefined } : {}) } })} alanlar={alanlar} secenekler={liste} kapali={false} kayitsiz />}</div>
          {x.tip !== "sorgu" && x.tip !== "baglanti" ? <label className="flex items-center gap-2 text-xs"><Checkbox checked={ai} onCheckedChange={(y) => yaz({ aiDoldurur: y === true ? [...d.aiDoldurur, x.ad] : d.aiDoldurur.filter((z) => z !== x.ad) })} /> Yapay zekâ doldursun</label> : <span />}</div>;
      })}</div>}
      {kisi === "zorunlu" && <p className="text-xs text-muted-foreground">Bu araç her çağrıda bir kişi ister; yapay zekâ kişiyi önce personel aramasıyla bulur.</p>}
      {acikUclu && <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-xs"><span className="mr-auto text-muted-foreground">{alanlar.length ? `${alanlar.length} alan okundu.` : "Süzmek ve alan seçmek için önce sütunları okuyun."}</span><Button size="sm" variant="outline" className="h-7" disabled={bakiyor} onClick={() => void alanlariGetir()}>{bakiyor ? <Loader2 className="animate-spin" /> : <RefreshCw />} Alanları getir</Button></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Alan ad="Ek sorular" ipucu="Süzmede kullanmak için yapay zekâdan istenecek bilgi. Örnek: “En az kıdem”. Alan adında İngilizce harf kullanın."><AyarGirdisi x={GIRDILER} tur="" ayar={{ girdi: d.girdiler }} yaz={(_a, y) => yaz({ girdiler: y as Girdi[] })} alanlar={[]} secenekler={null} kapali={false} /></Alan>
        <Alan ad="Süz" ipucu="Boşsa bütün kayıtlar gelir. Soruya bağlı değer için “Alan ekle”den soruyu seçin; yanıtı verilmezse o koşul atlanır."><KosulGirdisi deger={d.kosullar ?? { bagla: "ve", satirlar: [] }} degisti={(k) => yaz({ kosullar: k.satirlar.length ? k : null })} alanlar={[...alanlar, ...sorular]} kapali={false} /></Alan>
        <Alan ad="Gösterilecek alanlar" ipucu="Boşsa hepsi gelir. Az alan, daha hızlı ve isabetli yanıt demektir."><AyarGirdisi x={ALANLAR} tur="" ayar={{ alanlar: d.alanlar }} yaz={(_a, y) => yaz({ alanlar: y as string[] })} alanlar={alanlar} secenekler={null} kapali={false} /></Alan>
        <div className="space-y-3"><Alan ad="Sırala"><div className="flex gap-1.5"><Secim className="flex-1" deger={d.sirala?.alan ?? null} bos="Sıralama yok" aramali degisti={(x) => yaz({ sirala: x ? { alan: x, yon: d.sirala?.yon ?? "artan" } : null })} secenekler={alanlar.map((x) => ({ deger: x.ad, etiket: x.etiket }))} />{d.sirala && <Secim className="w-40" deger={d.sirala.yon} degisti={(x) => yaz({ sirala: { ...d.sirala!, yon: x as "artan" } })} secenekler={[{ deger: "artan", etiket: "Küçükten büyüğe" }, { deger: "azalan", etiket: "Büyükten küçüğe" }]} />}</div></Alan>
          <Alan ad="En çok satır" icin="ar-encok"><Input id="ar-encok" type="number" min={1} max={1000} className="w-28" value={d.enCok} onChange={(e) => yaz({ enCok: Math.max(1, Math.min(1000, Math.round(Number(e.target.value)) || 1)) })} /></Alan></div>
      </div>
    </div>
  );
}
/** Sorgu ve akış seçenekleri; otomasyon izni yoksa boş kalır. */
export function useOtomasyonListeleri(): AkisSecenekleri | null {
  const [l, setL] = useState<AkisSecenekleri | null>(null);
  useEffect(() => { window.api["otomasyon:listeler"]().then(setL, () => {}); }, []);
  return l;
}

/** Asistan: sağda açılan sohbet paneli. Yalnız sunucu sürümünde, `ai.kullan` izniyle (sunucudaki karşılığı rotalar/ai.ts). */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { History, ImagePlus, Loader2, Maximize2, Minimize2, Plus, SendHorizontal, Sparkles, Square, SquareArrowOutUpRight, Trash2, X } from "lucide-react";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { ekranBilgisi } from "@/lib/ekran-bilgisi";
import { goruntuEkle, type EklenenGoruntu } from "@/lib/goruntu-ekle";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { modulGorunur } from "../../moduller";
import { akisIstegi, istek } from "../../web/api-istemci";
import type { HazirSorgu } from "../../calisma";
import type { Gorsel } from "./AsistanGrafik";
import { BicimliMetin } from "./BicimliMetin";

// Grafik kitaplığı büyüktür; ilk grafikte yüklenir.
const AsistanGrafik = lazy(() => import("./AsistanGrafik"));
const AsistanGorselRapor = lazy(() => import("./AsistanGorselRapor"));
const sorguyaCevir = (g: Extract<Gorsel, { tur: "grafik" | "ekran" }>): Promise<HazirSorgu> => import("./AsistanGrafik").then((m) => m.hazirSorgu(g));
const EN_COK_GORUNTU = 4;

interface Kaynak { etiket: string; sayfa: string | null }
interface Ileti { rol: "user" | "assistant"; metin: string; araclar: Kaynak[]; altGorevler?: string[]; gorseller?: Gorsel[]; goruntuler?: string[]; hata?: string }
interface Model { id: string; ad: string; servis: string; ajan: boolean; yalnizAjan: boolean; uyelikle: boolean; /** Sunucunun kendi işlemcisinde çalışır, yavaştır */ hafif?: boolean }
interface Komut { komut: string; baslik: string; aciklama: string }
interface Durum { hazir: boolean; modeller: Model[]; komutlar: Komut[]; agentlar: Array<{ id: number; ad: string; aciklama: string; komutlar: Komut[] }> }
interface SohbetOzeti { id: number; baslik: string; son: string; agent: string | null }

/** Son seçilen model bu tarayıcıda hatırlanır. */
const MODEL_KAYDI = "asistan-model";
const sonModel = (): string | null => { try { return localStorage.getItem(MODEL_KAYDI); } catch { return null; } };

const tekil = (l: Kaynak[]): Kaynak[] => [...new Map(l.map((k) => [k.etiket, k])).values()];
const zaman = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Art arda gelen asistan adımlarını (araç, araç, yanıt) tek balonda toplar. */
function birlestir(l: Ileti[]): Ileti[] {
  const s: Ileti[] = [];
  for (const m of l) {
    const o = s.at(-1);
    if (m.rol === "assistant" && o?.rol === "assistant") { o.metin = [o.metin, m.metin].filter(Boolean).join("\n\n"); o.araclar = [...o.araclar, ...m.araclar]; o.gorseller = [...(o.gorseller ?? []), ...(m.gorseller ?? [])]; }
    else s.push({ ...m });
  }
  return s;
}

export default function AsistanPaneli({ acik, kapat, aktif, git }: { acik: boolean; kapat: () => void; aktif: string; git: (modulId: string) => void }) {
  const { firma, veriModeliAc } = useCalisma();
  const [durum, setDurum] = useState<Durum | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [sohbetId, setSohbetId] = useState<number | null>(null);
  const [iletiler, setIletiler] = useState<Ileti[]>([]);
  const [gecmis, setGecmis] = useState<SohbetOzeti[] | null>(null);
  const [metin, setMetin] = useState("");
  const [suruyor, setSuruyor] = useState(false);
  const [modelId, setModelId] = useState(sonModel);
  const [agentId, setAgentId] = useState<number | null>(null);
  const [uzunIs, setUzunIs] = useState(false);
  const [genis, setGenis] = useState(false);
  const [ekler, setEkler] = useState<EklenenGoruntu[]>([]);
  const [hazirlanan, setHazirlanan] = useState(0);
  const [buyuk, setBuyuk] = useState<string | null>(null);
  const [ekHata, setEkHata] = useState<string | null>(null);
  const dosya = useRef<HTMLInputElement>(null), ekran = useRef(aktif);
  useEffect(() => { ekran.current = aktif; });
  const iptal = useRef<AbortController | null>(null);
  const kaydirma = useRef<HTMLDivElement>(null), yazi = useRef<HTMLTextAreaElement>(null), altta = useRef(true);

  useEffect(() => {
    const oku = () => { istek<Durum>("GET", "/api/ai/durum").then(setDurum, (e) => setHata(hataMesaji(e))); };
    oku(); window.addEventListener("ai-modeller", oku);
    return () => { window.removeEventListener("ai-modeller", oku); iptal.current?.abort(); };
  }, []);
  const model = durum?.modeller.find((m) => m.id === modelId) ?? durum?.modeller[0] ?? null;
  const agent = durum?.agentlar.find((a) => a.id === agentId) ?? null, tumKomutlar = agent?.komutlar ?? durum?.komutlar ?? [];
  const uzun = uzunIs && !!model?.ajan && !model.yalnizAjan;
  const modelSec = (id: string | null) => { setModelId(id); try { if (id) localStorage.setItem(MODEL_KAYDI, id); } catch { /* tarayıcı saklamıyor */ } };
  useEffect(() => { if (acik) yazi.current?.focus(); }, [acik, durum]);
  // Kullanıcı yukarı kaydırdıysa yanıt gelirken yerinden oynatılmaz.
  useEffect(() => { const k = kaydirma.current; if (k && altta.current) k.scrollTop = k.scrollHeight; }, [iletiler, acik]);

  const sonIleti = useCallback((f: (m: Ileti) => Ileti) => setIletiler((l) => [...l.slice(0, -1), f(l.at(-1)!)]), []);

  const goruntuAl = async (dosyalar: Iterable<File>) => {
    setEkHata(null);
    const l = [...dosyalar].filter((d) => d.type.startsWith("image/")), yer = EN_COK_GORUNTU - ekler.length - hazirlanan;
    if (l.length > yer) setEkHata(`Bir soruya en çok ${EN_COK_GORUNTU} görüntü eklenir.`);
    for (const d of l.slice(0, Math.max(0, yer))) {
      setHazirlanan((n) => n + 1);
      await goruntuEkle(d).then((g) => setEkler((e) => [...e, g]), (e) => setEkHata(hataMesaji(e)));
      setHazirlanan((n) => n - 1);
    }
  };
  const ekranAc = (g: Gorsel) => { if (g.tur !== "gorselRapor") void sorguyaCevir(g).then(veriModeliAc); };

  const gonder = async (ham: string) => {
    const soru = ham.trim() || (ekler.length ? "Bu görüntüye bak." : ""), gidenler = ekler, sayfa = aktif;
    if (!soru || hazirlanan || suruyor || !durum?.hazir) return;
    const kontrol = new AbortController();
    iptal.current = kontrol; altta.current = true;
    setMetin(""); setEkler([]); setEkHata(null); setGecmis(null); setSuruyor(true);
    setIletiler((l) => [...l, { rol: "user", metin: soru, araclar: [], goruntuler: gidenler.map((g) => g.veri) }, { rol: "assistant", metin: "", araclar: [] }]);
    let bitti = false, aracSonrasi = false;
    try {
      await akisIstegi("/api/ai/sohbet", { sohbetId, agentId: agent?.id ?? null, metin: soru, model: model?.id, bicim: uzun ? "ajan" : "hizli", sayfa, firmaId: firma?.id ?? null, ekran: ekranBilgisi(sayfa), goruntuler: gidenler.map((g) => g.id) }, (o) => {
        if (o.t === "sohbet") setSohbetId(o.id as number);
        else if (o.t === "metin") { const ek = aracSonrasi ? "\n\n" : ""; aracSonrasi = false; sonIleti((m) => ({ ...m, metin: m.metin + (m.metin ? ek : "") + String(o.p) })); }
        else if (o.t === "arac") { aracSonrasi = true; sonIleti((m) => ({ ...m, araclar: [...m.araclar, { etiket: String(o.etiket), sayfa: o.sayfa as string | null }] })); }
        else if (o.t === "gorsel") {
          const g = o.gorsel as Gorsel;
          sonIleti((m) => ({ ...m, gorseller: [...(m.gorseller ?? []), g] }));
          // Kullanıcı bu arada başka ekrana geçtiyse oradaki işi bölünmez; yanıttaki düğmeyle açar.
          if (g.tur === "ekran" && ekran.current === sayfa) ekranAc(g);
        }
        else if (o.t === "altGorev") { aracSonrasi = true; sonIleti((m) => ({ ...m, altGorevler: [...(m.altGorevler ?? []), String(o.ad)] })); }
        else if (o.t === "bitti") { bitti = true; if (o.durma === "ret") sonIleti((m) => ({ ...m, metin: "", hata: String(o.mesaj) })); else if (o.durma === "sinir") sonIleti((m) => ({ ...m, hata: "Yanıt uzunluk sınırına takıldı. \"Devam et\" yazabilirsiniz." })); }
        else if (o.t === "hata") { bitti = true; sonIleti((m) => ({ ...m, hata: String(o.mesaj) })); }
      }, kontrol.signal);
      if (!bitti) sonIleti((m) => ({ ...m, hata: "Bağlantı koptu; yanıt yarım kaldı." }));
    } catch (e) {
      sonIleti((m) => ({ ...m, hata: kontrol.signal.aborted ? "Durduruldu." : hataMesaji(e) }));
    } finally { setSuruyor(false); iptal.current = null; }
  };
  const yeni = () => { setSohbetId(null); setEkler([]); setEkHata(null); setIletiler([]); setGecmis(null); setHata(null); yazi.current?.focus(); };
  // Her sohbet tek yardımcıya aittir; başkasını seçmek yeni sohbet açar.
  const agentSec = (id: string | null) => { setAgentId(id ? Number(id) : null); if (iletiler.length || sohbetId || gecmis) { setSohbetId(null); setIletiler([]); setGecmis(null); } yazi.current?.focus(); };
  const gecmisAc = () => { if (gecmis) setGecmis(null); else istek<{ liste: SohbetOzeti[] }>("GET", "/api/ai/sohbetler").then((r) => setGecmis(r.liste), (e) => setHata(hataMesaji(e))); };
  const sohbetAc = (id: number) => istek<{ agentId: number | null; mesajlar: Ileti[] }>("GET", `/api/ai/sohbetler/${id}`).then((r) => { altta.current = true; setSohbetId(id); setAgentId(r.agentId); setIletiler(birlestir(r.mesajlar)); setGecmis(null); setHata(null); }, (e) => setHata(hataMesaji(e)));
  const sil = (id: number) => istek("DELETE", `/api/ai/sohbetler/${id}`).then(() => { setGecmis((l) => l?.filter((x) => x.id !== id) ?? null); if (id === sohbetId) { setSohbetId(null); setIletiler([]); } }, (e) => setHata(hataMesaji(e)));

  const komutlar = /^\/[a-z]*$/.test(metin) ? tumKomutlar.filter((k) => `/${k.komut}`.startsWith(metin)) : [];
  const komutSec = (k: string) => { setMetin(`/${k} `); yazi.current?.focus(); };

  return (
    <aside aria-label="Asistan" className={cn("flex min-h-0 shrink-0 flex-col border-l bg-card text-sm", genis ? "w-[44rem] max-w-[60vw]" : "w-96", !acik && "hidden")}
      onKeyDown={(e) => { if (e.key === "Escape" && !suruyor && !buyuk) kapat(); }}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
        <Sparkles className="size-4 text-primary" /><span className="mr-auto truncate font-semibold">{agent?.ad ?? "Asistan"}</span>
        <Button size="icon-sm" variant="ghost" title="Yeni sohbet" aria-label="Yeni sohbet" disabled={suruyor} onClick={yeni}><Plus /></Button>
        <Button size="icon-sm" variant="ghost" title="Önceki sohbetler" aria-label="Önceki sohbetler" disabled={suruyor} onClick={gecmisAc}><History /></Button>
        <Button size="icon-sm" variant="ghost" title={genis ? "Daralt" : "Genişlet"} aria-label={genis ? "Daralt" : "Genişlet"} onClick={() => setGenis(!genis)}>{genis ? <Minimize2 /> : <Maximize2 />}</Button>
        <Button size="icon-sm" variant="ghost" title="Kapat (Ctrl I)" aria-label="Kapat" onClick={kapat}><X /></Button>
      </div>

      <div ref={kaydirma} className="min-h-0 flex-1 overflow-y-auto p-3" onScroll={(e) => { const k = e.currentTarget; altta.current = k.scrollHeight - k.scrollTop - k.clientHeight < 40; }}>
        {hata && <p role="alert" className="mb-3 text-destructive">{hata}</p>}
        {gecmis ? (
          <div className="space-y-1">
            {gecmis.map((s) => (
              <div key={s.id} className="group flex items-center gap-1 rounded-lg hover:bg-accent">
                <button className="min-w-0 flex-1 px-2 py-2 text-left" onClick={() => void sohbetAc(s.id)}><span className="block truncate">{s.baslik}</span><span className="text-xs text-muted-foreground">{s.agent && `${s.agent} · `}{zaman.format(new Date(s.son))}</span></button>
                <Button size="icon-sm" variant="ghost" title="Sohbeti sil" aria-label={`Sohbeti sil: ${s.baslik}`} onClick={() => void sil(s.id)}><Trash2 /></Button>
              </div>
            ))}
            {!gecmis.length && <p className="py-6 text-center text-muted-foreground">Henüz sohbet yok.</p>}
          </div>
        ) : durum && !durum.hazir ? (
          <p className="rounded-lg border border-dashed p-3 text-muted-foreground">Asistan bu hesap için henüz açılmadı. {modulGorunur("aiModeller") ? <button className="text-left underline underline-offset-2" onClick={() => git("aiModeller")}>AI &gt; Modeller ekranından bir model ekleyin.</button> : "Yönetici AI > Modeller ekranından bir model ekleyince açılır."}</p>
        ) : !iletiler.length && durum ? (
          <div className="space-y-3">
            <p className="text-muted-foreground">{agent ? `${agent.aciklama || "Bu agenta iş verin."}${/[.!?]$/.test(agent.aciklama || ".") ? "" : "."} Sizin yetkinizle çalışır.` : "Bordro, izin, personel ve raporlar hakkında soru sorun. Yalnız sizin görebildiğiniz verileri okur, hiçbir kaydı değiştirmez."}</p>
            {tumKomutlar.map((k) => (
              <button key={k.komut} className="block w-full rounded-lg border px-3 py-2 text-left hover:border-ring hover:bg-accent" onClick={() => komutSec(k.komut)}>
                <span className="font-medium">{k.baslik}</span> <span className="font-mono text-xs text-muted-foreground">/{k.komut}</span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{k.aciklama}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-4" aria-live="polite">
            {iletiler.map((m, i) => m.rol === "user" ? (
              <div key={i} className="ml-8 whitespace-pre-wrap break-words rounded-xl bg-accent px-3 py-2 text-accent-foreground">
                {!!m.goruntuler?.length && <div className="mb-2 flex flex-wrap gap-1.5">{m.goruntuler.map((g, j) => <img key={j} alt={`Eklenen görüntü ${j + 1}`} src={`data:image/jpeg;base64,${g}`} className="max-h-40 max-w-full rounded border" />)}</div>}
                {m.metin}
              </div>
            ) : (
              <div key={i} className="space-y-2">
                {m.gorseller?.map((g, j) => g.tur === "gorselRapor"
                  ? <Suspense key={g.raporId} fallback={<div role="status" className="grid h-[220px] place-items-center rounded-lg border bg-muted/40"><Loader2 className="size-5 animate-spin text-muted-foreground" /><span className="sr-only">Yükleniyor</span></div>}><AsistanGorselRapor gorsel={g} /></Suspense>
                  : g.tur === "grafik"
                  ? <Suspense key={j} fallback={<div className="h-[300px] rounded-lg border" />}><AsistanGrafik gorsel={g} genis={genis} ac={modulGorunur("veriModeli") ? () => ekranAc(g) : undefined} /></Suspense>
                  : <Button key={j} size="sm" variant="outline" className="max-w-full" onClick={() => ekranAc(g)}><SquareArrowOutUpRight /><span className="truncate">Veri Modeli'nde aç: {g.baslik}</span></Button>)}
                {m.metin && <BicimliMetin metin={m.metin} />}
                {!!m.altGorevler?.length && <ul className="space-y-0.5 border-l-2 pl-2 text-xs text-muted-foreground">{m.altGorevler.map((a, j) => <li key={j}>Alt görev: {a}</li>)}</ul>}
                {suruyor && i === iletiler.length - 1 && <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" />{m.araclar.length && !m.metin ? `${m.araclar.at(-1)!.etiket} okunuyor` : m.metin || !model?.hafif ? "Yazıyor" : "Sunucudaki model okuyor, birkaç dakika sürebilir"}</div>}
                {m.hata && <p className="text-destructive">{m.hata}</p>}
                {m.araclar.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"><span>Kaynak:</span>
                    {tekil(m.araclar).map((k) => k.sayfa && modulGorunur(k.sayfa)
                      ? <button key={k.etiket} className="rounded-full border px-2 py-0.5 hover:border-ring hover:text-foreground" title="Ekranı aç" onClick={() => git(k.sayfa!)}>{k.etiket}</button>
                      : <span key={k.etiket} className="rounded-full border border-dashed px-2 py-0.5">{k.etiket}</span>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="relative shrink-0 border-t p-3">
        {komutlar.length > 0 && (
          <div className="absolute inset-x-3 bottom-full mb-1 overflow-hidden rounded-lg border bg-popover shadow-md">
            {komutlar.map((k) => <button key={k.komut} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent" onClick={() => komutSec(k.komut)}><span className="font-mono text-xs">/{k.komut}</span><span className="truncate text-muted-foreground">{k.baslik}</span></button>)}
          </div>
        )}
        {(ekler.length > 0 || hazirlanan > 0) && (
          <div className="mb-2 flex flex-wrap gap-2">
            {ekler.map((g) => (
              <div key={g.id} className="relative">
                <a href={`data:image/jpeg;base64,${g.veri}`} onClick={(e) => { e.preventDefault(); setBuyuk(g.veri); }} title="Büyüt ve denetle"><img alt="Eklenecek görüntü" src={`data:image/jpeg;base64,${g.veri}`} className="h-16 max-w-32 rounded border object-cover" /></a>
                <button type="button" aria-label="Görüntüyü çıkar" title="Çıkar" className="absolute -right-1.5 -top-1.5 rounded-full border bg-background p-0.5 hover:bg-accent" onClick={() => setEkler((l) => l.filter((x) => x.id !== g.id))}><X className="size-3" /></button>
              </div>
            ))}
            {hazirlanan > 0 && <span className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" />TC ve IBAN karartılıyor</span>}
          </div>
        )}
        {ekler.length > 0 && <p className="mb-2 text-xs text-muted-foreground">Uzun numaralar karartıldı. Göndermeden önce görüntüye tıklayıp açıkta TC ya da IBAN kalmadığına bakın.</p>}
        {ekHata && <p role="alert" className="mb-2 text-xs text-destructive">{ekHata}</p>}
        <div className="flex items-end gap-2">
          <input ref={dosya} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void goruntuAl(l); }} />
          <Button size="icon" variant="ghost" title="Ekran görüntüsü ekle (Ctrl V ile de yapıştırabilirsiniz)" aria-label="Ekran görüntüsü ekle" disabled={!durum?.hazir || suruyor} onClick={() => dosya.current?.click()}><ImagePlus /></Button>
          <textarea ref={yazi} aria-label="Asistana soru" rows={2} maxLength={20000} value={metin} disabled={!durum?.hazir} placeholder="Sorunuzu yazın, / ile hazır işler"
            className="max-h-40 min-h-14 flex-1 resize-none rounded-lg border bg-background px-3 py-2 outline-none [field-sizing:content] focus:border-ring disabled:opacity-50"
            onChange={(e) => setMetin(e.target.value)}
            onPaste={(e) => { const l = [...e.clipboardData.files].filter((d) => d.type.startsWith("image/")); if (l.length) { e.preventDefault(); void goruntuAl(l); } }}
            onKeyDown={(e) => {
              if (e.key === "Tab" && komutlar[0]) { e.preventDefault(); komutSec(komutlar[0].komut); }
              else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void gonder(metin); }
            }} />
          {suruyor
            ? <Button size="icon" variant="outline" title="Durdur" aria-label="Durdur" onClick={() => iptal.current?.abort()}><Square /></Button>
            : <Button size="icon" title="Gönder (Enter)" aria-label="Gönder" disabled={(!metin.trim() && !ekler.length) || hazirlanan > 0 || !durum?.hazir} onClick={() => void gonder(metin)}><SendHorizontal /></Button>}
        </div>
        {!!durum?.agentlar.length && (
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            <label htmlFor="asistan-kim" className="w-12 shrink-0 text-muted-foreground">Kiminle</label>
            <Secim id="asistan-kim" className="h-7 min-w-0 flex-1 text-xs" deger={agentId === null ? null : String(agentId)} bos="Asistan" devreDisi={suruyor} secenekler={durum.agentlar.map((a) => ({ deger: String(a.id), etiket: a.ad }))} degisti={agentSec} />
          </div>
        )}
        {model && (
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            <label htmlFor="asistan-model" className="w-12 shrink-0 text-muted-foreground">Model</label>
            <Secim id="asistan-model" className="h-7 min-w-0 flex-1 text-xs" deger={model.id} devreDisi={suruyor} secenekler={durum!.modeller.map((m) => ({ deger: m.id, etiket: `${m.ad} · ${m.servis}` }))} degisti={modelSec} />
          </div>
        )}
        {model?.ajan && !model.yalnizAjan && (
          <label className="mt-1.5 flex w-fit cursor-pointer items-center gap-1.5 text-xs" title="Çok adımlı işler için: işi parçalara böler, birkaç dakika sürebilir. Bu sırada paneli gizleyebilirsiniz, sayfayı kapatmayın.">
            <input type="checkbox" className="accent-primary" checked={uzunIs} disabled={suruyor} onChange={(e) => setUzunIs(e.target.checked)} />Uzun iş (Claude Agent)
          </label>
        )}
        <p className="mt-1.5 text-[11px] text-muted-foreground">{firma ? firma.unvan : "Tüm firmalar"}{aktif === "veriModeli" ? " · ekrandaki sorgu iletilir" : ""} · {model?.hafif ? "Model sunucuda çalışır, TC ve IBAN gönderilmez" : "TC ve IBAN yapay zekâya gönderilmez"}{model?.uyelikle && (model.yalnizAjan || uzun) ? ` · ${model.yalnizAjan ? model.servis : "Claude üyeliği"}` : ""}</p>
      </div>
      {buyuk && (
        <Dialog open onOpenChange={(a) => !a && setBuyuk(null)}>
          <DialogContent aria-describedby={undefined} className="max-h-[92vh] overflow-auto sm:max-w-[92vw]">
            <DialogHeader><DialogTitle>Asistana gidecek görüntü</DialogTitle></DialogHeader>
            <img alt="Asistana gidecek görüntü" src={`data:image/jpeg;base64,${buyuk}`} />
          </DialogContent>
        </Dialog>
      )}
    </aside>
  );
}

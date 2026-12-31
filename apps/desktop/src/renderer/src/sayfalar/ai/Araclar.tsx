/** AI > Araçlar: yapay zekânın kullanabildiği bütün araçlar, kimde açık oldukları, denemesi ve kod yazmadan yeni araç. */
import { Fragment, useEffect, useMemo, useState } from "react";
import { FlaskConical, Loader2, Play, Plus, Save, Table2, Trash2, Wand2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { kisaAd, seciliMi, type AiAraci, type AiAracGirdisi, type AiGelistirme, type AracGirdiOzeti, type AracTarifi } from "@bordro/db/ai-gelistirme";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { kullaniciIzinleri } from "../../moduller";
import { istek } from "../../web/api-istemci";
import { Bos } from "../prim/ortak";
import { AracDuzenle, DegerGirdisi, useOtomasyonListeleri, YENI_ARAC } from "./AracDuzenle";
import { Alan, AramaKutusu, ayni, IkiBolme, KimlerKullanir, kucult, ListeSatiri, Surumler, useGecis, useGelistirme, Uyari, YAZAN, YaziylaKur, type GelistirmeVerisi } from "./ortak";

const girdi = (a: AiAraci): AiAracGirdisi => ({ ad: a.ad, etiket: a.etiket, aciklama: a.aciklama, tanim: a.tanim! });
type Suzgec = "hepsi" | "kendi" | "yazan" | "kapali" | "kullanilan";

export default function Araclar() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Araçlar yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

function Icerik() {
  const g = useGelistirme(), { v, hata } = g, listeler = useOtomasyonListeleri(), [ad, setAd] = useState<string | null>(null), [yeni, setYeni] = useState(false), [t, setT] = useState<AiAracGirdisi | null>(null), [q, setQ] = useState(""), [suz, setSuz] = useState<Suzgec>("hepsi"), [modulSuz, setModulSuz] = useState<string>("__hepsi__"), [tablo, setTablo] = useState(false), [kur, setKur] = useState(false);
  const secili = v?.araclar.find((a) => a.ad === ad) ?? (yeni ? null : v?.araclar[0] ?? null), kendi = secili?.kaynak === "kendi", kirli = Boolean(t && (yeni ? !ayni(t, YENI_ARAC) : kendi && !ayni(t, girdi(secili!)))), { gec, pencere } = useGecis(kirli);
  useEffect(() => { if (!yeni) setT(kendi ? girdi(secili!) : null); }, [yeni, secili?.ad, secili?.surum]); // eslint-disable-line react-hooks/exhaustive-deps
  const yeniAc = (x: AiAracGirdisi = YENI_ARAC) => { setTablo(false); setAd(null); setYeni(true); setT(x); };
  const modulSayilari = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of v?.araclar ?? []) m.set(a.modul, (m.get(a.modul) ?? 0) + 1);
    return m;
  }, [v?.araclar]);
  const tumModuller = useMemo(() => [...modulSayilari.keys()].sort((x, y) => x.localeCompare(y, "tr")), [modulSayilari]);
  useEffect(() => {
    if (modulSuz !== "__hepsi__" && tumModuller.length > 0 && !modulSayilari.has(modulSuz)) setModulSuz("__hepsi__");
  }, [modulSuz, tumModuller, modulSayilari]);
  const l = (v?.araclar ?? []).filter((a) => (modulSuz === "__hepsi__" || a.modul === modulSuz) && kucult(`${a.etiket} ${a.ad} ${a.modul} ${a.aciklama}`).includes(kucult(q.trim())) && (suz === "hepsi" || (suz === "kendi" ? a.kaynak === "kendi" : suz === "yazan" ? a.yazan : suz === "kapali" ? a.kapali : a.kullanim > 0)));
  const filtreAktif = Boolean(q.trim()) || suz !== "hepsi" || modulSuz !== "__hepsi__";
  const gruplar = useMemo(() => { const m = new Map<string, AiAraci[]>(); for (const a of [...l].sort((x, y) => Number(y.kaynak === "kendi") - Number(x.kaynak === "kendi"))) m.set(a.modul, [...(m.get(a.modul) ?? []), a]); return [...m]; }, [l]);
  return (
    <div className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Wrench className="size-5 text-primary" /> Araçlar {v && <Badge variant="secondary" className="ml-1 tabular-nums">{filtreAktif ? `${l.length} / ${v.araclar.length}` : v.araclar.length}</Badge>}</h1>
        <p className="mr-auto text-sm text-muted-foreground">Yapay zekâ programı bu araçlarla okur, analiz eder, üretir ve iş yapar. Programa eklenen her yeni araç burada kendiliğinden görünür.</p>
        <Button size="sm" variant={tablo ? "secondary" : "outline"} aria-pressed={tablo} onClick={() => gec(() => { setYeni(false); setTablo(!tablo); })}><Table2 /> Kimde hangisi var</Button>
        <Button size="sm" variant="outline" onClick={() => gec(() => setKur(true))}><Wand2 /> Yazıyla kur</Button>
        <Button size="sm" onClick={() => gec(() => yeniAc())}><Plus /> Yeni araç</Button>
      </div>
      {hata ? <Bos>{hata}</Bos> : !v ? <Bos>Yükleniyor…</Bos> : tablo ? <Dagitim g={g} v={v} q={q} setQ={setQ} /> : (
        <IkiBolme sol={<><div className="space-y-1.5 border-b p-2"><AramaKutusu deger={q} degisti={setQ} yer={`${v.araclar.length} araçta ara`} /><Secim etiket="Kategori süzgeci" className="h-8 text-xs" deger={modulSuz} degisti={(x) => setModulSuz(x ?? "__hepsi__")} secenekler={[{ deger: "__hepsi__", etiket: `Tüm kategoriler (${tumModuller.length})` }, ...tumModuller.map((m) => ({ deger: m, etiket: `${m} (${modulSayilari.get(m) ?? 0})` }))]} /><Secim etiket="Durum süzgeci" className="h-8 text-xs" deger={suz} degisti={(x) => setSuz((x ?? "hepsi") as Suzgec)} secenekler={[{ deger: "hepsi", etiket: "Hepsi" }, { deger: "kendi", etiket: "Benim araçlarım" }, { deger: "yazan", etiket: "İş yapanlar" }, { deger: "kullanilan", etiket: "Son 30 günde kullanılan" }, { deger: "kapali", etiket: "Herkese kapalı" }]} /></div>
          <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
            {yeni && <ListeSatiri secili sec={() => {}} ad={t?.etiket || "Yeni araç"} alt="Kaydedilmedi" />}
            {gruplar.map(([m, x]) => <div key={m}><h3 className="px-2 pb-1 text-[11px] font-semibold text-muted-foreground">{m}</h3>{x.map((a) => <ListeSatiri key={a.ad} secili={!yeni && secili?.ad === a.ad} sec={() => gec(() => { setYeni(false); setAd(a.ad); })} ad={a.etiket} soluk={a.kapali} sag={a.sorun ? <Badge variant="outline" className="border-transparent bg-rose-500/15 text-[10px] text-rose-700 dark:text-rose-400">sorunlu</Badge> : a.yazan ? YAZAN : undefined} />)}</div>)}
            {!gruplar.length && <Bos>Uyan araç yok.</Bos>}
          </div></>}>
          {yeni && t ? <KendiAraci key="yeni" g={g} v={v} t={t} setT={setT} a={null} kirli liste={listeler} kaydedildi={(x) => { setYeni(false); setAd(x); }} vazgec={() => setYeni(false)} />
            : secili && kendi && t ? <KendiAraci key={secili.ad} g={g} v={v} t={t} setT={setT} a={secili} kirli={kirli} liste={listeler} kaydedildi={() => {}} vazgec={() => setT(girdi(secili))} />
            : secili ? <HazirArac key={secili.ad} g={g} v={v} a={secili} uyarla={() => yeniAc({ ad: `${secili.ad}_2`.slice(0, 50), etiket: `${secili.etiket} (uyarlanmış)`, aciklama: secili.aciklama, tanim: { tur: "hazir", arac: secili.ad, sabit: {} } })} /> : null}
        </IkiBolme>
      )}
      {kur && <YaziylaKur<Omit<AiAracGirdisi, "ad">> tur="arac" yer="Örnek: Deneme süresi bu ay biten çalışanları şubesiyle getiren bir araç." kapat={() => setKur(false)} al={(x, sorun) => { yeniAc({ ...x, ad: kisaAd(x.etiket, "_") }); if (sorun) toast.warning(`Düzeltilmesi gereken yer var: ${sorun}`); }} />}
      {pencere}
    </div>
  );
}

const TIP = { metin: "yazı", sayi: "sayı", evet: "evet / hayır", secim: "seçenek", karisik: "ayrıntılı" } as const;
function Girdiler({ l }: { l: AracGirdiOzeti[] }) {
  if (!l.length) return <p className="text-xs text-muted-foreground">Bilgi istemez.</p>;
  return <ul className="divide-y rounded-md border text-xs">{l.map((x) => <li key={x.ad} className="px-3 py-1.5"><span className="font-mono">{x.ad}</span> <span className="text-muted-foreground">{TIP[x.tip]}{x.zorunlu ? ", gerekli" : ""}</span>{x.aciklama && <p className="line-clamp-3 text-[11px] text-muted-foreground">{x.aciklama}</p>}</li>)}</ul>;
}
function AcKapat({ g, a }: { g: GelistirmeVerisi; a: AiAraci }) {
  return <Button size="sm" variant={a.kapali ? "default" : "outline"} onClick={() => void g.islem(() => istek("POST", "/api/ai/kapali", { tur: "arac", adlar: [a.ad], kapali: !a.kapali }), a.kapali ? "Araç açıldı" : "Araç herkese kapatıldı")}>{a.kapali ? "Yeniden aç" : "Herkese kapat"}</Button>;
}
function Kullananlar({ v, a }: { v: AiGelistirme; a: AiAraci }) {
  const l = v.skiller.filter((s) => s.araclar.includes(a.ad));
  return l.length ? <Alan ad="Bu aracı isteyen skill'ler"><div className="flex flex-wrap gap-1.5">{l.map((s) => <Badge key={s.ad} variant="outline">{s.baslik}</Badge>)}</div></Alan> : null;
}

function HazirArac({ g, v, a, uyarla }: { g: GelistirmeVerisi; v: AiGelistirme; a: AiAraci; uyarla: () => void }) {
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto text-base font-semibold">{a.etiket} {a.yazan && YAZAN}</h2>{a.kaynak === "program" && !a.dis && <Button size="sm" variant="ghost" onClick={uyarla}><Plus /> Buradan araç üret</Button>}<AcKapat g={g} a={a} /></div>
      {a.kapali && <Uyari>Bu araç herkese kapalı: aşağıda işaretli olsa da kimse kullanamaz.</Uyari>}
      <p className="text-sm text-muted-foreground">{a.aciklama}</p>
      <p className="text-xs text-muted-foreground">{a.modul} · <span className="font-mono">{a.ad}</span> · son 30 günde {a.kullanim} kez kullanıldı</p>
      <Alan ad="Kimler kullansın"><KimlerKullanir tur="arac" ad={a.ad} agentlar={v.agentlar} yazan={a.yazan} islem={g.islem} /></Alan>
      <Kullananlar v={v} a={a} />
      {a.kaynak === "eylem" ? <><Alan ad="İstediği bilgiler"><Girdiler l={a.girdiler} /></Alan><Uyari>İş yapan araçlar burada denenmez. Agentlar ekranındaki “Dene” işi yazmadan gösterir.</Uyari></> : <Deneme girdiler={a.girdiler} gonder={(x) => istek("POST", "/api/ai/araclar/dene", { ad: a.ad, girdi: x })} />}
    </div>
  );
}

function KendiAraci({ g, v, t, setT, a, kirli, liste, kaydedildi, vazgec }: { g: GelistirmeVerisi; v: AiGelistirme; t: AiAracGirdisi; setT: (t: AiAracGirdisi) => void; a: AiAraci | null; kirli: boolean; liste: ReturnType<typeof useOtomasyonListeleri>; kaydedildi: (ad: string) => void; vazgec: () => void }) {
  const [giden, setGiden] = useState(false), [sil, setSil] = useState(false), [duzelt, setDuzelt] = useState(false), [d, setD] = useState<{ sorun: string | null; girdiler: AracGirdiOzeti[] } | null>(null), tanim = JSON.stringify(t.tanim);
  // Tarif her değişince sorun ve deneme formu yenilenir.
  useEffect(() => { let var_ = true; const s = window.setTimeout(() => { istek<{ sorun: string | null; girdiler: AracGirdiOzeti[] }>("POST", "/api/ai/araclar/denetle", { tanim: JSON.parse(tanim) as AracTarifi }).then((x) => { if (var_) setD(x); }, (e) => { if (var_) setD({ sorun: hataMesaji(e), girdiler: [] }); }); }, 400); return () => { var_ = false; window.clearTimeout(s); }; }, [tanim]);
  const kaydet = async () => { setGiden(true); if (await g.islem(() => (a?.id ? istek("PUT", `/api/ai/araclar/${a.id}`, t) : istek("POST", "/api/ai/araclar", t)), "Araç kaydedildi")) kaydedildi(t.ad); setGiden(false); };
  return (
    <div className="space-y-5 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">{t.etiket || "Yeni araç"} {a && <Badge variant="outline">{a.surum}. sürüm</Badge>} {a?.yazan && YAZAN}</h2>
        {a?.id && <><Surumler<AiAracGirdisi> tur="arac" id={a.id} al={(x) => setT({ ...x, ad: a.ad })} ozet={(x) => x.aciklama} /><AcKapat g={g} a={a} /><Button size="sm" variant="ghost" onClick={() => setSil(true)}><Trash2 /> Sil</Button></>}
        {t.tanim.tur === "veri" && <Button size="sm" variant="outline" onClick={() => setDuzelt(true)}><Wand2 /> AI ile düzelt</Button>}
        {kirli && <Button size="sm" variant="ghost" onClick={vazgec}>Vazgeç</Button>}
        <Button size="sm" disabled={!kirli || giden || Boolean(d?.sorun)} onClick={() => void kaydet()}>{giden ? <Loader2 className="animate-spin" /> : <Save />} Kaydet</Button>
      </div>
      {d?.sorun && <Uyari>{d.sorun}.</Uyari>}
      {a?.kapali && <Uyari>Bu araç herkese kapalı.</Uyari>}
      <AracDuzenle v={v} t={t} degisti={setT} yeni={!a} liste={liste} />
      {a ? <><Alan ad="Kimler kullansın"><KimlerKullanir tur="arac" ad={a.ad} agentlar={v.agentlar} yazan={a.yazan} islem={g.islem} /></Alan><Kullananlar v={v} a={a} /></> : <p className="text-xs text-muted-foreground">Kaydedince kimlerin kullanacağını seçersiniz. “Sonradan eklenenler kendiliğinden seçilsin” açık olanlarda hemen açılır.</p>}
      {d && !d.sorun && <Deneme key={d.girdiler.map((x) => x.ad).join()} girdiler={d.girdiler} gonder={(x) => istek("POST", "/api/ai/araclar/dene", { tanim: t.tanim, girdi: x })} />}
      {duzelt && <YaziylaKur<Omit<AiAracGirdisi, "ad">> tur="arac" mevcut={{ etiket: t.etiket, aciklama: t.aciklama, ...t.tanim }} yer="Örnek: Yalnız mağaza personeli gelsin, ücret de görünsün." kapat={() => setDuzelt(false)} al={(x, sorun) => { setT({ ...t, ...x }); if (sorun) toast.warning(sorun); }} />}
      <Onay acik={sil} kapat={() => setSil(false)} baslik={`“${a?.etiket}” silinsin mi?`} aciklama="Asistan ve agentlar bu aracı artık kullanamaz." onayla={() => g.islem(() => istek("DELETE", `/api/ai/araclar/${a!.id}`), "Araç silindi")} />
    </div>
  );
}

interface Sonuc { metin: string; hata: boolean; ms: number }
function Deneme({ girdiler, gonder }: { girdiler: AracGirdiOzeti[]; gonder: (g: Record<string, unknown>) => Promise<Sonuc> }) {
  const [d, setD] = useState<Record<string, unknown>>({}), [s, setS] = useState<Sonuc | null>(null), [giden, setGiden] = useState(false);
  // null kabul eden zorunlu alan (firma) boşsa null gider: "bütün firmalar"
  const calistir = async () => { setGiden(true); try { setS(await gonder(Object.fromEntries(girdiler.flatMap((g) => (d[g.ad] !== undefined ? [[g.ad, d[g.ad]]] : g.zorunlu ? [[g.ad, null]] : []))))); } catch (e) { setS({ metin: hataMesaji(e), hata: true, ms: 0 }); } finally { setGiden(false); } };
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center gap-2"><h3 className="mr-auto flex items-center gap-1.5 text-sm font-semibold"><FlaskConical className="size-4" /> Dene</h3><Button size="sm" variant="outline" disabled={giden} onClick={() => void calistir()}>{giden ? <Loader2 className="animate-spin" /> : <Play />} Çalıştır</Button></div>
      <p className="text-[11px] text-muted-foreground">Yapay zekâya sormadan, sizin yetkinizle çalışır. Sonuç, yapay zekânın göreceği hâliyle gelir: TC ve IBAN görünmez.</p>
      {girdiler.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{girdiler.map((g) => <Alan key={g.ad} icin={`dene-${g.ad}`} ad={`${g.ad}${g.zorunlu ? " *" : ""}`} {...(g.aciklama ? { ipucu: <span className="line-clamp-2">{g.aciklama}</span> } : {})}><DegerGirdisi id={`dene-${g.ad}`} g={g} deger={d[g.ad]} degisti={(v) => setD((x) => ({ ...x, [g.ad]: v }))} /></Alan>)}</div>}
      {s && <SonucGorunumu s={s} />}
    </div>
  );
}
interface TabloSonucu { toplam?: number; kolonlar: string[]; satirlar: unknown[][] }
const tabloMu = (x: unknown): x is TabloSonucu => { const t = x as Partial<TabloSonucu> | null; return Array.isArray(t?.kolonlar) && Array.isArray(t.satirlar); };
const hucre = (x: unknown) => (x === null || x === undefined ? "" : typeof x === "object" ? JSON.stringify(x) : String(x));
const SonucTablosu = ({ t }: { t: TabloSonucu }) => <div className="max-h-96 overflow-auto rounded-md border"><table className="w-full text-xs"><thead className="sticky top-0 bg-card"><tr className="border-b">{t.kolonlar.map((k) => <th key={k} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{k}</th>)}</tr></thead><tbody>{t.satirlar.slice(0, 200).map((r, i) => <tr key={i} className="border-b last:border-0">{r.map((x, j) => <td key={j} className="px-2 py-1 whitespace-nowrap">{hucre(x)}</td>)}</tr>)}</tbody></table></div>;
/** Tablo, içinde tablolar olan nesne ya da düz yazı */
function SonucGorunumu({ s }: { s: Sonuc }) {
  if (s.hata) return <p role="alert" className="text-sm text-destructive">{s.metin}</p>;
  let v: unknown = null; try { v = JSON.parse(s.metin); } catch { /* yazı */ }
  const alanlar = v && typeof v === "object" && !Array.isArray(v) && !tabloMu(v) && Object.values(v).some(tabloMu) ? Object.entries(v) : null;
  return (
    <div className="space-y-2"><p className="text-xs text-muted-foreground">{tabloMu(v) ? `${v.toplam ?? v.satirlar.length} kayıt` : `${s.metin.length.toLocaleString("tr-TR")} karakter`} · {(s.ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} sn</p>
      {tabloMu(v) ? <SonucTablosu t={v} /> : alanlar ? alanlar.map(([k, x]) => <div key={k} className="space-y-1 text-xs"><span className="font-medium">{k}</span>{tabloMu(x) ? <SonucTablosu t={x} /> : <span className="text-muted-foreground">: {hucre(x)}</span>}</div>)
        : <pre className="max-h-96 overflow-auto rounded-md bg-muted/50 p-2 text-[11px] whitespace-pre-wrap break-words">{(v === null ? s.metin : JSON.stringify(v, null, 2)).slice(0, 40_000)}</pre>}</div>
  );
}

/** Araç × kişi tablosu: her kutu hemen kaydedilir. */
function Dagitim({ g, v, q, setQ }: { g: GelistirmeVerisi; v: AiGelistirme; q: string; setQ: (q: string) => void }) {
  const [tur, setTur] = useState<"arac" | "skill">("arac"), [giden, setGiden] = useState(false);
  const ogeler = (tur === "arac" ? v.araclar.map((a) => ({ ad: a.ad, etiket: a.etiket, grup: a.modul, yazan: a.yazan, kapali: a.kapali })) : v.skiller.map((s) => ({ ad: s.ad, etiket: s.baslik, grup: "Skill'ler", yazan: false, kapali: s.kapali }))).filter((x) => kucult(`${x.etiket} ${x.grup} ${x.ad}`).includes(kucult(q.trim())));
  const gruplar = [...new Set(ogeler.map((x) => x.grup))];
  const degis = async (agentId: number, adlar: string[], acik: boolean) => { setGiden(true); await g.islem(() => istek("POST", "/api/ai/dagitim", { agentId, tur, adlar, acik })); setGiden(false); };
  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b p-2"><AramaKutusu deger={q} degisti={setQ} className="w-56" /><Secim className="h-8 w-36 text-xs" deger={tur} degisti={(x) => setTur(x === "skill" ? "skill" : "arac")} secenekler={[{ deger: "arac", etiket: "Araçlar" }, { deger: "skill", etiket: "Skill'ler" }]} /><span className="text-xs text-muted-foreground">İşaretler hemen kaydedilir.</span>{giden && <Loader2 className="size-4 animate-spin" />}</div>
      <div className="min-h-0 flex-1 overflow-auto"><table className="text-sm"><thead className="sticky top-0 z-10 bg-card"><tr className="border-b"><th className="min-w-64 px-3 py-2 text-left font-medium">{tur === "arac" ? "Araç" : "Skill"}</th>{v.agentlar.map((a) => <th key={a.id} className="min-w-28 px-2 py-2 text-center text-xs font-medium">{a.ad}</th>)}</tr></thead>
        <tbody>{gruplar.map((gr) => { const l = ogeler.filter((x) => x.grup === gr); return <Fragment key={gr}>
          <tr className="border-b bg-muted/40"><td className="px-3 py-1 text-xs font-medium">{gr}</td>{v.agentlar.map((a) => { const u = l.filter((x) => !(a.asistan && x.yazan)), n = u.filter((x) => seciliMi(tur === "arac" ? a.araclar : a.skiller, x.ad)).length; return <td key={a.id} className="text-center">{u.length > 0 && <Checkbox aria-label={`${a.ad}: ${gr} hepsi`} disabled={giden} checked={n === 0 ? false : n === u.length ? true : "indeterminate"} onCheckedChange={() => void degis(a.id, u.map((x) => x.ad), n !== u.length)} />}</td>; })}</tr>
          {l.map((x) => <tr key={x.ad} className="border-b last:border-0"><td className={cn("px-3 py-1 pl-6", x.kapali && "text-muted-foreground line-through")}>{x.etiket} {x.yazan && YAZAN}</td>{v.agentlar.map((a) => <td key={a.id} className="text-center">{a.asistan && x.yazan ? <span className="text-xs text-muted-foreground" title="Asistan yalnız okur">–</span> : <Checkbox aria-label={`${a.ad}: ${x.etiket}`} disabled={giden} checked={seciliMi(tur === "arac" ? a.araclar : a.skiller, x.ad)} onCheckedChange={(y) => void degis(a.id, [x.ad], y === true)} />}</td>)}</tr>)}</Fragment>; })}</tbody></table></div>
    </div>
  );
}

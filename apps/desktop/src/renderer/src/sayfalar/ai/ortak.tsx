/** Agentlar, Skill'ler ve Araçlar ekranlarının ortak parçaları: veri, seçim listesi, dağıtım kutuları, çalışma görünümü, sürümler, yazıyla kurma. */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, History, Loader2, Search, Sparkles, Square, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { kipDegistir, secimDegistir, seciliMi, type AiAgenti, type AiAraci, type AiCalismaHali, type AiCalismasi, type AiGelistirme, type AiSecimi, type AiSkilli, type AiSurumu } from "@bordro/db/ai-gelistirme";
import { BicimliMetin } from "@/components/asistan/BicimliMetin";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { istek } from "../../web/api-istemci";
import { sureYaz, zamanYaz } from "../otomasyon/ortak";
import { aiDegisti, useAiDurum } from "./ai-durum";

export interface GelistirmeVerisi { v: AiGelistirme | null; hata: string; yenile: () => Promise<AiGelistirme | null>; /** Kaydeden, dağıtan her işten sonra: listeyi ve asistan panelini yeniler */ islem: (is: () => Promise<unknown>, tamam?: string) => Promise<boolean> }
export function useGelistirme(): GelistirmeVerisi {
  const [v, setV] = useState<AiGelistirme | null>(null), [hata, setHata] = useState("");
  const yenile = useCallback(async () => { try { const y = await istek<AiGelistirme>("GET", "/api/ai/gelistirme"); setV(y); setHata(""); return y; } catch (e) { setHata(hataMesaji(e)); return null; } }, []);
  useEffect(() => { void yenile(); }, [yenile]);
  const islem = useCallback(async (is: () => Promise<unknown>, tamam?: string) => {
    try { await is(); if (tamam) toast.success(tamam); return true; } catch (e) { toast.error(hataMesaji(e)); return false; } finally { await yenile(); aiDegisti(); }
  }, [yenile]);
  return { v, hata, yenile, islem };
}
export const ayni = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
export const kucult = (s: string): string => s.toLocaleLowerCase("tr");
const uyar = (q: string, ...m: Array<string | null>) => { const p = kucult(q).split(/\s+/).filter(Boolean), t = kucult(m.filter(Boolean).join(" ")); return p.every((x) => t.includes(x)); };

/** Kaydedilmemiş değişiklik varken başka kayda geçmeden sorar. */
export function useGecis(kirli: boolean): { gec: (f: () => void) => void; pencere: ReactNode } {
  const [bekleyen, setBekleyen] = useState<{ f: () => void } | null>(null);
  useEffect(() => { if (!kirli) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [kirli]);
  return { gec: (f) => (kirli ? setBekleyen({ f }) : f()), pencere: <Onay acik={bekleyen !== null} kapat={() => setBekleyen(null)} baslik="Kaydedilmemiş değişiklik var" aciklama="Devam ederseniz yazdıklarınız kaybolur." onayMetni="Kaydetmeden geç" onayla={() => bekleyen?.f()} /> };
}

export const Alan = ({ ad, ipucu, children, className, icin }: { ad: string; ipucu?: ReactNode; children: ReactNode; className?: string; icin?: string }) => (
  <div className={cn("space-y-1.5", className)}><Label className="text-xs" htmlFor={icin}>{ad}</Label>{children}{ipucu && <p className="text-[11px] leading-snug text-muted-foreground">{ipucu}</p>}</div>
);
export const AramaKutusu = ({ deger, degisti, yer = "Ara", className }: { deger: string; degisti: (v: string) => void; yer?: string; className?: string }) => (
  <div className={cn("relative", className)}><Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input aria-label={yer} value={deger} onChange={(e) => degisti(e.target.value)} placeholder={yer} className="h-8 pl-7 text-xs" /></div>
);
/** Sol liste + sağ ayrıntı düzeni */
export const IkiBolme = ({ sol, children }: { sol: ReactNode; children: ReactNode }) => (
  <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-[17rem_minmax(0,1fr)]"><aside className="flex max-h-72 min-h-0 flex-col rounded-lg border bg-card md:max-h-none">{sol}</aside><section className="min-h-0 overflow-auto rounded-lg border bg-card">{children}</section></div>
);
export const ListeSatiri = ({ secili, sec, ad, alt, sag, soluk }: { secili: boolean; sec: () => void; ad: ReactNode; alt?: ReactNode; sag?: ReactNode; soluk?: boolean }) => (
  <button type="button" onClick={sec} aria-current={secili} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent", secili && "bg-accent text-accent-foreground")}>
    <span className="min-w-0 flex-1"><span className={cn("block truncate text-sm", soluk && "text-muted-foreground line-through")}>{ad}</span>{alt && <span className="block truncate text-[11px] text-muted-foreground">{alt}</span>}</span>{sag}
  </button>
);
export const Uyari = ({ children }: { children: ReactNode }) => <div className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{children}</div>;
export const YAZAN = <Badge variant="outline" className="border-transparent bg-emerald-600/12 text-[10px] text-emerald-700 dark:text-emerald-400">iş yapar</Badge>;

// ---------- Araç / skill işaretleme ----------
export interface SecilecekOge { ad: string; etiket: string; grup: string; aciklama: string; kapali: boolean; yazan?: boolean; not?: string }
export const aracOgeleri = (l: readonly AiAraci[], asistan: boolean): SecilecekOge[] => l.filter((a) => !(asistan && a.yazan)).map((a) => ({ ad: a.ad, etiket: a.etiket, grup: a.modul, aciklama: a.aciklama, kapali: a.kapali, yazan: a.yazan, ...(a.sorun ? { not: a.sorun } : {}) }));
export const skillOgeleri = (l: readonly AiSkilli[]): SecilecekOge[] => l.map((s) => ({ ad: s.ad, etiket: s.baslik, grup: s.kaynak === "kendi" ? "Benim yazdıklarım" : "Programla gelenler", aciklama: s.aciklama, kapali: s.kapali }));

export function SecimListesi({ ogeler, secim, degisti, ne }: { ogeler: SecilecekOge[]; secim: AiSecimi; degisti: (s: AiSecimi) => void; ne: "araç" | "skill" }) {
  const [q, setQ] = useState(""), [suz, setSuz] = useState<"hepsi" | "acik" | "kapali">("hepsi"), [acik, setAcik] = useState<Set<string>>(new Set());
  const secili = (o: SecilecekOge) => seciliMi(secim, o.ad), l = ogeler.filter((o) => uyar(q, o.etiket, o.grup, o.ad, o.aciklama) && (suz === "hepsi" || secili(o) === (suz === "acik")));
  const gruplar = useMemo(() => { const m = new Map<string, SecilecekOge[]>(); for (const o of l) m.set(o.grup, [...(m.get(o.grup) ?? []), o]); return [...m]; }, [l]);
  const degis = (adlar: string[], v: boolean) => degisti(secimDegistir(secim, adlar, v)), ac = (ad: string) => setAcik((s) => { const y = new Set(s); if (!y.delete(ad)) y.add(ad); return y; });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <AramaKutusu deger={q} degisti={setQ} yer={ne === "araç" ? "Araç ara: puantaj, izin…" : "Skill ara"} className="w-56" />
        <Secim className="h-8 w-32 text-xs" deger={suz} degisti={(v) => setSuz((v ?? "hepsi") as typeof suz)} secenekler={[{ deger: "hepsi", etiket: "Hepsi" }, { deger: "acik", etiket: "Seçili olanlar" }, { deger: "kapali", etiket: "Seçili olmayanlar" }]} />
        <span className="mr-auto text-xs text-muted-foreground">{ogeler.filter(secili).length} / {ogeler.length} seçili</span>
        <Button type="button" size="sm" variant="ghost" onClick={() => degis(l.map((o) => o.ad), true)}>Görünenleri seç</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => degis(l.map((o) => o.ad), false)}>Bırak</Button>
      </div>
      <label className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs"><Checkbox className="mt-0.5" checked={secim.yeni} onCheckedChange={(v) => degisti(kipDegistir(secim, v === true, ogeler.map((o) => o.ad)))} /><span>Sonradan eklenen {ne === "araç" ? "araçlar" : "skill'ler"} kendiliğinden seçilsin<span className="block text-[11px] text-muted-foreground">Kapalıysa yeni eklenenleri burada siz işaretlersiniz.</span></span></label>
      <div className="divide-y rounded-md border">
        {gruplar.map(([grup, g]) => {
          const n = g.filter(secili).length;
          return (
            <div key={grup}>
              <label className="flex cursor-pointer items-center gap-2 bg-muted/40 px-3 py-1.5 text-xs font-medium"><Checkbox aria-label={`${grup}: hepsi`} checked={n === 0 ? false : n === g.length ? true : "indeterminate"} onCheckedChange={() => degis(g.map((o) => o.ad), n !== g.length)} />{grup}<span className="font-normal text-muted-foreground">{n}/{g.length}</span></label>
              {g.map((o) => (
                <div key={o.ad} className="flex items-start gap-2 px-3 py-1.5 pl-6">
                  <Checkbox id={`sec-${ne}-${o.ad}`} className="mt-0.5" checked={secili(o)} onCheckedChange={(v) => degis([o.ad], v === true)} />
                  <div className="min-w-0 flex-1"><label htmlFor={`sec-${ne}-${o.ad}`} className="cursor-pointer text-sm">{o.etiket}</label> {o.yazan && YAZAN} {o.kapali && <Badge variant="secondary" className="text-[10px]">herkese kapalı</Badge>}{o.not && <span className="text-[11px] text-rose-600 dark:text-rose-400"> {o.not}</span>}
                    <p className={cn("text-[11px] leading-snug text-muted-foreground", !acik.has(o.ad) && "line-clamp-1")}>{o.aciklama}</p></div>
                  <button type="button" aria-label={`Açıklama: ${o.etiket}`} aria-expanded={acik.has(o.ad)} onClick={() => ac(o.ad)} className="mt-0.5 text-muted-foreground hover:text-foreground">{acik.has(o.ad) ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button>
                </div>
              ))}
            </div>
          );
        })}
        {!l.length && <p className="px-3 py-6 text-center text-xs text-muted-foreground">Aramaya uyan yok.</p>}
      </div>
    </div>
  );
}

/** Bir araç ya da skill'in kimlerde açık olduğu; işaret hemen kaydedilir. */
export function KimlerKullanir({ tur, ad, agentlar, yazan, islem }: { tur: "arac" | "skill"; ad: string; agentlar: AiAgenti[]; yazan?: boolean; islem: GelistirmeVerisi["islem"] }) {
  const [giden, setGiden] = useState<number | null>(null);
  const degis = async (a: AiAgenti, acik: boolean) => { setGiden(a.id); await islem(() => istek("POST", "/api/ai/dagitim", { agentId: a.id, tur, adlar: [ad], acik })); setGiden(null); };
  return (
    <div className="flex flex-wrap gap-2">
      {agentlar.map((a) => {
        const olmaz = a.asistan && yazan;
        return <label key={a.id} title={olmaz ? "Asistan yalnız okur; iş yapan araçlar agentlara verilir" : undefined} className={cn("flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs", olmaz ? "opacity-50" : "cursor-pointer hover:bg-accent")}>
          {giden === a.id ? <Loader2 className="size-4 animate-spin" /> : <Checkbox checked={!olmaz && seciliMi(tur === "arac" ? a.araclar : a.skiller, ad)} disabled={olmaz || giden !== null} onCheckedChange={(v) => void degis(a, v === true)} />}{a.ad}
        </label>;
      })}
      {agentlar.length === 1 && <span className="self-center text-xs text-muted-foreground">Agent ekledikçe burada görünür.</span>}
    </div>
  );
}

// ---------- Çalışma ----------
const HAL: Record<AiCalismaHali, [string, string]> = {
  SIRADA: ["Sırada", "bg-slate-500/15 text-slate-700 dark:text-slate-300"], "ÇALIŞIYOR": ["Çalışıyor", "bg-sky-500/15 text-sky-700 dark:text-sky-300"], "BİTTİ": ["Bitti", "bg-emerald-600/15 text-emerald-700 dark:text-emerald-400"],
  HATA: ["Hata", "bg-rose-500/15 text-rose-700 dark:text-rose-400"], DURDURULDU: ["Durduruldu", "bg-muted text-muted-foreground"],
};
export const HalRozeti = ({ hal }: { hal: AiCalismaHali }) => <Badge variant="outline" className={cn("border-transparent", HAL[hal][1])}>{HAL[hal][0]}</Badge>;
const IS_HALI = { yapildi: "Yapıldı", onayda: "Onayınızı bekliyor", hazirlandi: "Yalnız hazırlandı" } as const;
export const surer = (h: AiCalismaHali): boolean => h === "SIRADA" || h === "ÇALIŞIYOR";

/** Çalışmayı izler: sonuç, yaptığı işler, baktığı araçlar. */
export function CalismaGorunumu({ id, bitti }: { id: number; bitti?: () => void }) {
  const [c, setC] = useState<AiCalismasi | null>(null), [hata, setHata] = useState("");
  useEffect(() => {
    let saat = 0, sureyor = true;
    const oku = () => istek<AiCalismasi>("GET", `/api/ai/calismalar/${id}`).then((x) => { if (!sureyor) return; setC(x); if (surer(x.durum)) saat = window.setTimeout(() => void oku(), 1200); else bitti?.(); }, (e) => { if (sureyor) setHata(hataMesaji(e)); });
    setC(null); setHata(""); void oku();
    return () => { sureyor = false; window.clearTimeout(saat); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (hata) return <p className="text-sm text-destructive">{hata}</p>;
  if (!c) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Yükleniyor…</p>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><HalRozeti hal={c.durum} />{zamanYaz(c.baslangic)}{c.bitis && ` · ${sureYaz(c.baslangic, c.bitis)}`}{c.model && ` · ${c.model}`}{c.girdi + c.cikti > 0 && ` · ${(c.girdi + c.cikti).toLocaleString("tr-TR")} token`}
        {surer(c.durum) && <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => void istek("POST", `/api/ai/calismalar/${id}/durdur`).catch((e) => toast.error(hataMesaji(e)))}><Square /> Durdur</Button>}</div>
      <p className="rounded-md bg-muted/40 px-3 py-2 text-xs whitespace-pre-wrap">{c.gorev}</p>
      {surer(c.durum) && <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {c.adimlar.length ? `${c.adimlar.at(-1)!.etiket} okundu, sürüyor` : "Düşünüyor"}</p>}
      {c.hata && <p className="text-destructive">{c.hata}</p>}
      {c.sonuc && <BicimliMetin metin={c.sonuc} />}
      {c.isler.length > 0 && <div className="space-y-1.5"><h4 className="text-xs font-semibold">{c.isler.every((x) => x.durum === "hazirlandi") ? "Yapacağı işler" : "Yaptığı işler"}</h4>{c.isler.map((x, i) => (
        <div key={i} className="rounded-md border px-3 py-2 text-xs"><div className="flex flex-wrap items-center gap-2"><span className="mr-auto font-medium">{x.metin}</span><Badge variant="outline" className={cn("border-transparent", x.durum === "yapildi" ? HAL["BİTTİ"][1] : x.durum === "onayda" ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" : HAL.DURDURULDU[1])}>{IS_HALI[x.durum]}</Badge></div>
          {x.aciklama && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{x.aciklama}</p>}{x.ozet.length > 0 && <p className="mt-1 text-muted-foreground">{x.ozet.map(([a, b]) => `${a}: ${b}`).join(" · ")}</p>}{x.durum !== "hazirlandi" && <p className="mt-1 text-muted-foreground">{x.sonuc}</p>}</div>))}</div>}
      {c.adimlar.length > 0 && <details className="rounded-md border px-3 py-2 text-xs"><summary className="cursor-pointer font-medium select-none">Baktığı araçlar ({c.adimlar.length})</summary><ol className="mt-2 space-y-2">{c.adimlar.map((x, i) => (
        <li key={i}><details><summary className={cn("cursor-pointer", x.hata && "text-rose-600 dark:text-rose-400")}>{i + 1}. {x.etiket}{x.ms ? ` · ${(x.ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn` : ""}{x.hata && " · hata"}</summary><pre className="mt-1 max-h-56 overflow-auto rounded bg-muted/50 p-2 text-[11px] whitespace-pre-wrap break-words">{x.girdi}{x.sonuc && `\n\n${x.sonuc}`}</pre></details></li>))}</ol></details>}
    </div>
  );
}

export function ModelSecimi({ deger, degisti, bos, id }: { deger: string | null; degisti: (v: string | null) => void; bos: string; id?: string }) {
  const { durum, hata } = useAiDurum(), l = durum?.modeller ?? [];
  return <><Secim {...(id ? { id } : {})} deger={deger} bos={bos} degisti={degisti} secenekler={[...l.map((m) => ({ deger: m.id, etiket: `${m.ad} · ${m.servis}` })), ...(deger && !l.some((m) => m.id === deger) ? [{ deger, etiket: `${deger} (artık yok)` }] : [])]} />
    {(hata || (durum && !l.length)) && <p className="text-[11px] text-rose-600 dark:text-rose-400">{hata || "Kullanabileceğiniz model yok; Persis AI > Modeller ekranından ekleyin."}</p>}</>;
}

/** Taslağı kaydetmeden dener. `gonder` çalışma numarasını döndürür. */
export function DenemePenceresi({ baslik, aciklama, gorev, gonder, kapat, dugme = "Dene" }: { baslik: string; aciklama: string; gorev: string; gonder: (gorev: string) => Promise<{ calismaId: number }>; kapat: () => void; dugme?: string }) {
  const [metin, setMetin] = useState(gorev), [calisma, setCalisma] = useState<number | null>(null), [giden, setGiden] = useState(false);
  const calistir = async () => { setGiden(true); try { setCalisma((await gonder(metin)).calismaId); } catch (e) { toast.error(hataMesaji(e)); } finally { setGiden(false); } };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{baslik}</DialogTitle><DialogDescription>{aciklama}</DialogDescription></DialogHeader>
        <div className="flex items-end gap-2"><Textarea aria-label="Görev" rows={3} value={metin} onChange={(e) => setMetin(e.target.value)} placeholder="Ne yapsın? Örnek: Kasım 2026'yı denetle" className="flex-1" /><Button disabled={!metin.trim() || giden} onClick={() => void calistir()}>{giden ? <Loader2 className="animate-spin" /> : <Sparkles />} {dugme}</Button></div>
        {calisma !== null && <div className="border-t pt-3"><CalismaGorunumu id={calisma} /></div>}
      </DialogContent>
    </Dialog>
  );
}

/** Önceki hâller; seçilen, düzenleyiciye alınır (kaydedince yeni sürüm olur). */
export function Surumler<T extends object>({ tur, id, al, ozet }: { tur: "skill" | "arac" | "agent"; id: number; al: (icerik: T) => void; ozet: (icerik: T) => string }) {
  const [acik, setAcik] = useState(false), [l, setL] = useState<AiSurumu[] | null>(null);
  const ac = () => { setAcik(true); setL(null); istek<{ liste: AiSurumu[] }>("GET", `/api/ai/surumler/${tur}/${id}`).then((r) => setL(r.liste), (e) => { toast.error(hataMesaji(e)); setAcik(false); }); };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={ac}><History /> Önceki sürümler</Button>
      {acik && <Dialog open onOpenChange={setAcik}><DialogContent className="max-h-[85vh] overflow-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Önceki sürümler</DialogTitle><DialogDescription>Seçtiğiniz sürüm düzenleyiciye gelir; kaydederseniz yeni sürüm olur.</DialogDescription></DialogHeader>
        {!l ? <Loader2 className="size-4 animate-spin" /> : <ul className="divide-y rounded-md border">{l.map((x, i) => (
          <li key={x.no} className="space-y-1 px-3 py-2 text-sm"><div className="flex items-center gap-2"><span className="font-medium">{x.no}. sürüm</span><span className="mr-auto text-xs text-muted-foreground">{zamanYaz(x.zaman)} · {x.yazan}{i === 0 && " · şu anki"}</span><Button size="sm" variant="outline" onClick={() => { al(x.icerik as T); setAcik(false); }}>Düzenleyiciye al</Button></div>
            <p className="line-clamp-3 text-xs whitespace-pre-wrap text-muted-foreground">{ozet(x.icerik as T)}</p></li>))}</ul>}
      </DialogContent></Dialog>}
    </>
  );
}

/** Kullanıcı ne istediğini yazar, alanları yapay zekâ doldurur; kaydetmek kullanıcıya kalır. */
export function YaziylaKur<T>({ tur, mevcut, yer, al, kapat }: { tur: "skill" | "arac" | "agent"; mevcut?: object; yer: string; al: (taslak: T, sorun: string | null) => void; kapat: () => void }) {
  const [metin, setMetin] = useState(""), [model, setModel] = useState<string | null>(null), [giden, setGiden] = useState(false);
  const yaz = async () => { setGiden(true); try { const r = await istek<{ taslak: T; sorun: string | null }>("POST", "/api/ai/taslak", { tur, istek: metin, model, mevcut: mevcut ?? null }); al(r.taslak, r.sorun); kapat(); toast.success("Taslak hazır; bakıp kaydedin"); } catch (e) { toast.error(hataMesaji(e)); } finally { setGiden(false); } };
  return (
    <Dialog open onOpenChange={(a) => !a && !giden && kapat()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{mevcut ? "Yapay zekâ ile düzelt" : "Yazıyla kur"}</DialogTitle><DialogDescription>{mevcut ? "Neyin değişmesini istediğinizi yazın. Söylemediğiniz yerler aynı kalır." : "Ne istediğinizi kendi cümlelerinizle yazın, alanları yapay zekâ doldurur."} Siz kaydedene kadar hiçbir şey değişmez.</DialogDescription></DialogHeader>
        <Textarea autoFocus aria-label="Ne istiyorsunuz" rows={5} value={metin} onChange={(e) => setMetin(e.target.value)} placeholder={yer} />
        <Alan ad="Model"><ModelSecimi deger={model} degisti={setModel} bos="İlk modelim" /></Alan>
        <Button disabled={!metin.trim() || giden} onClick={() => void yaz()}>{giden ? <Loader2 className="animate-spin" /> : <Wand2 />} {giden ? "Yazıyor, bir iki dakika sürebilir" : "Hazırla"}</Button>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Otomasyon: tetikleyici → adımlar akışları. Kurallar `@bordro/db/akis` içindedir, çalıştıran sunucudur (apps/server/src/otomasyon).
 * Bütün firmaların akışları tek listededir. E-posta, ödeme, izin, avans ve bordro adımları her zaman Onay kutusundan geçer.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, History, Inbox, LayoutTemplate, Pencil, Plus, Trash2, Workflow } from "lucide-react";
import { toast } from "sonner";
import { AKIS_SABLONLARI, dugumTanimi, MODULLER, olayBul, type AkisDetayi, type AkisOzeti, type ModulKodu } from "@bordro/db/akis";
import { Onay } from "@/components/Onay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { islemIzni } from "../lib/alan-izin";
import { useSaltOkunur } from "../uygulama";
import { Calismalar } from "./otomasyon/Calismalar";
import { Duzenleyici, type YeniAkis } from "./otomasyon/Duzenleyici";
import { OnayKutusu } from "./otomasyon/OnayKutusu";
import { Bilgi, HalRozeti, SimgeKutusu, zamanYaz } from "./otomasyon/ortak";

type Sekme = "akislar" | "onay" | "calismalar" | "sablonlar";

export default function Otomasyon() {
  const { firma } = useCalisma(), goruntu = useSaltOkunur(), yazar = !goruntu && islemIzni("otomasyon.yaz");
  const [sekme, setSekme] = useState<Sekme>("akislar"), [acik, setAcik] = useState<AkisDetayi | YeniAkis | null>(null), [sayi, setSayi] = useState({ bekliyor: 0, hatali: 0 });
  const sayiYenile = useCallback(() => window.api["otomasyon:acikSayisi"]().then(setSayi, () => undefined), []);
  useEffect(() => { void sayiYenile(); }, [sayiYenile, sekme, acik]);
  useVeriTazele(sayiYenile);
  const ac = async (id: number) => { try { setAcik(await window.api["otomasyon:akis"](id)); } catch (e) { toast.error(hataMesaji(e)); } };
  if (acik) return <Duzenleyici key={"id" in acik ? acik.id : "yeni"} baslangic={acik} yazar={yazar} geri={() => { setAcik(null); setSekme("akislar"); }} onayaGit={() => { setAcik(null); setSekme("onay"); }} />;
  const sekmeler: Array<[Sekme, string, typeof Inbox, number]> = [["akislar", "Akışlar", Workflow, 0], ["onay", "Onay kutusu", Inbox, sayi.bekliyor], ["calismalar", "Çalışmalar", History, sayi.hatali], ["sablonlar", "Şablonlar", LayoutTemplate, 0]];
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Otomasyon</h1>
        <nav className="flex rounded-lg border p-0.5">{sekmeler.map(([k, ad, I, n]) => <Button key={k} size="sm" variant={sekme === k ? "secondary" : "ghost"} aria-current={sekme === k ? "page" : undefined} onClick={() => setSekme(k)}><I /> {ad}{n > 0 && <span className={cn("rounded-full px-1.5 text-[10px] font-semibold text-white", k === "calismalar" ? "bg-rose-500" : "bg-amber-500")}>{n}</span>}</Button>)}</nav>
        <span className="flex-1" />
        {yazar && sekme === "akislar" && <Button size="sm" onClick={() => setAcik({ ad: "Yeni akış", aciklama: null, firmaId: firma?.id ?? null, cizim: { nodes: [], edges: [] } })}><Plus /> Yeni akış</Button>}
      </div>
      {sekme === "akislar" ? <Akislar yazar={yazar} ac={(id) => void ac(id)} kopyala={async (id) => { try { const a = await window.api["otomasyon:akis"](id); setAcik({ ad: `${a.ad} (kopya)`, aciklama: a.aciklama, firmaId: a.firmaId, cizim: a.taslak }); } catch (e) { toast.error(hataMesaji(e)); } }} sablonlara={() => setSekme("sablonlar")} />
        : sekme === "onay" ? <OnayKutusu saltOkunur={goruntu || !islemIzni("otomasyon.onayla")} degisti={() => void sayiYenile()} />
        : sekme === "calismalar" ? <Calismalar yazar={yazar} onayaGit={() => setSekme("onay")} />
        : <Sablonlar yazar={yazar} sec={(s) => setAcik({ ad: s.ad, aciklama: s.aciklama, firmaId: firma?.id ?? null, cizim: structuredClone(s.cizim) })} />}
    </div>
  );
}

function Akislar({ yazar, ac, kopyala, sablonlara }: { yazar: boolean; ac: (id: number) => void; kopyala: (id: number) => void; sablonlara: () => void }) {
  const { firma } = useCalisma(), [l, setL] = useState<AkisOzeti[] | null>(null), [q, setQ] = useState(""), [silinen, setSilinen] = useState<AkisOzeti | null>(null), [mesgul, setMesgul] = useState<number | null>(null);
  const yukle = useCallback(async () => { try { setL(await window.api["otomasyon:akislar"]()); } catch (e) { toast.error(hataMesaji(e)); setL((x) => x ?? []); } }, []);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  const gorunen = useMemo(() => (l ?? []).filter((a) => (!firma || a.firmaId === null || a.firmaId === firma.id) && `${a.ad} ${a.aciklama ?? ""} ${a.sahip ?? ""}`.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr"))), [l, firma, q]);
  const acKapa = async (a: AkisOzeti) => { setMesgul(a.id); try { await window.api["otomasyon:akisAc"](a.id, !a.acik); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(null); } };
  if (!l) return <Bilgi>Yükleniyor…</Bilgi>;
  if (!l.length) return <Bilgi><p>Henüz akış yok. Hazır şablonlardan biriyle başlayabilir ya da boş bir akış çizebilirsiniz.</p><Button className="mt-4" variant="outline" size="sm" onClick={sablonlara}><LayoutTemplate /> Şablonlara bak</Button></Bilgi>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Akış ara" className="h-8 w-64" />
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted text-left text-xs"><tr>{["Açık", "Akış", "Firma", "Ne zaman", "Son çalışma", "Sahibi", ""].map((b, i) => <th key={i} className="px-3 py-2 font-medium">{b}</th>)}</tr></thead>
          <tbody>{gorunen.map((a) => (
            <tr key={a.id} className="border-t hover:bg-accent/40">
              <td className="px-3 py-2"><button type="button" role="switch" aria-checked={a.acik} aria-label={`${a.ad} açık`} disabled={!yazar || a.surum === null || mesgul === a.id} title={a.surum === null ? "Önce yayımlayın" : a.acik ? "Kapat" : "Aç"} onClick={() => void acKapa(a)} className={cn("relative h-5 w-9 rounded-full transition-colors disabled:opacity-40", a.acik ? "bg-emerald-600" : "bg-muted-foreground/30")}><span className={cn("absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform", a.acik && "translate-x-4")} /></button></td>
              <td className="px-3 py-2"><button type="button" className="text-left font-medium hover:underline" onClick={() => ac(a.id)}>{a.ad}</button>{a.surum === null ? <Badge variant="outline" className="ml-2">Taslak</Badge> : a.taslakFarkli && <Badge variant="outline" className="ml-2">Yayımlanmamış değişiklik</Badge>}{a.aciklama && <div className="max-w-xl truncate text-xs text-muted-foreground" title={a.aciklama}>{a.aciklama}</div>}</td>
              <td className="px-3 py-2 text-xs whitespace-nowrap">{a.firma ?? "Bütün firmalar"}</td>
              <td className="px-3 py-2 text-xs">{a.tetik ? (a.tetik === "olay" ? olayBul(a.olay)?.ad : dugumTanimi(a.tetik)?.ad) : ""}{a.acik && a.sonraki && <div className="text-muted-foreground">Sıradaki {zamanYaz(a.sonraki)}</div>}</td>
              <td className="px-3 py-2 text-xs whitespace-nowrap">{a.sonCalisma && <><HalRozeti hal={a.sonCalisma.durum} /> <span className="text-muted-foreground">{zamanYaz(a.sonCalisma.zaman)}</span></>}{(a.bekleyen > 0 || a.hatali > 0) && <div className="mt-0.5">{a.bekleyen > 0 && <span className="mr-2 text-amber-700 dark:text-amber-400">{a.bekleyen} bekleyen</span>}{a.hatali > 0 && <span className="text-rose-600 dark:text-rose-400">{a.hatali} hatalı</span>}</div>}</td>
              <td className="px-3 py-2 text-xs">{a.sahip}</td>
              <td className="px-3 py-2"><div className="flex justify-end"><Button size="icon" variant="ghost" className="size-8" title={yazar ? "Düzenle" : "Aç"} aria-label={`${a.ad} düzenle`} onClick={() => ac(a.id)}><Pencil /></Button>{yazar && <><Button size="icon" variant="ghost" className="size-8" title="Kopyala" aria-label={`${a.ad} kopyala`} onClick={() => kopyala(a.id)}><Copy /></Button><Button size="icon" variant="ghost" className="size-8" title="Sil" aria-label={`${a.ad} sil`} onClick={() => setSilinen(a)}><Trash2 /></Button></>}</div></td>
            </tr>))}</tbody>
        </table>
        {!gorunen.length && <p className="p-6 text-center text-sm text-muted-foreground">Bu süzgece uyan akış yok.</p>}
      </div>
      <Onay acik={silinen !== null} kapat={() => setSilinen(null)} baslik="Akış silinsin mi?" aciklama={`"${silinen?.ad ?? ""}" ve çalışma geçmişi silinir, süren çalışmalar durur. Yapılmış işler kalır.`} onayla={async () => { try { await window.api["otomasyon:akisSil"](silinen!.id); toast.success("Akış silindi"); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } }} />
    </div>
  );
}

function Sablonlar({ yazar, sec }: { yazar: boolean; sec: (s: (typeof AKIS_SABLONLARI)[number]) => void }) {
  const [modul, setModul] = useState<ModulKodu | null>(null), moduller = [...new Set(AKIS_SABLONLARI.map((s) => s.modul))];
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
      <div className="flex flex-wrap gap-1.5">{[null, ...moduller].map((m) => <button key={m ?? "hepsi"} type="button" aria-pressed={modul === m} onClick={() => setModul(m)} className={cn("rounded-full border px-3 py-1 text-xs", modul === m ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>{m ? MODULLER[m] : "Hepsi"}</button>)}</div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {AKIS_SABLONLARI.filter((s) => !modul || s.modul === modul).map((s) => (
          <article key={s.kod} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
            <div className="flex items-start justify-between gap-2"><h2 className="font-semibold">{s.ad}</h2><Badge variant="outline">{MODULLER[s.modul]}</Badge></div>
            <p className="flex-1 text-sm text-muted-foreground">{s.aciklama}</p>
            <div className="flex items-center gap-1">{s.cizim.nodes.slice(0, 7).map((n) => <SimgeKutusu key={n.id} tur={n.data.tur} />)}<span className="flex-1" />{yazar && <Button size="sm" variant="outline" onClick={() => sec(s)}>Kullan</Button>}</div>
          </article>
        ))}
      </div>
    </div>
  );
}

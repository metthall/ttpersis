/** Aylık Bordro üstündeki öneri şeridi ve onay penceresi (yalnız sunucu sürümü): modüllerden (ilk kullanan Prim) gelen net tutarlar burada onaylanır, reddedilir, geri alınır. */
import { useCallback, useEffect, useState } from "react";
import { Inbox } from "lucide-react";
import { toast } from "sonner";
import type { ModulOnerisiSatiri, OneriCakismasi } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin } from "@/lib/dogrulama";
import { kullaniciIzinleri } from "../moduller";
import { DurumRozeti } from "./yanhaklar/YanHaklarOrtak";
import { useVeriTazele } from "@/lib/tazele";

const MODUL_ADI: Record<string, string> = { prim: "Mağaza primi", primcalisma: "İkramiye / merkez-depo primi", yanhak: "Yan haklar", otomasyon: "Otomasyon" };
const DURUM = { onerildi: ["Onay bekliyor", "uyari"], onaylandi: ["Onaylandı", "yesil"], reddedildi: ["Reddedildi", "tehlike"], geri_alindi: ["Geri alındı", "notr"], dustu: ["Düştü", "notr"] } as const;

export function ModulOnerileri({ firmaId, firmaKod, yil, ay, donemEtiketi, kilitli, saltOkunur, degisti }: { firmaId: number; firmaKod?: string; yil: number; ay: number; donemEtiketi: string; kilitli: boolean; saltOkunur: boolean; degisti: () => Promise<unknown> | void }) {
  const web = kullaniciIzinleri() !== null && islemIzni("bordro.oku") && islemIzni("alan.ucret");
  const [liste, setListe] = useState<ModulOnerisiSatiri[]>([]);
  const [acik, setAcik] = useState(false);
  const [gorunum, setGorunum] = useState<"onerildi" | "onaylandi" | "diger">("onerildi");
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [cakisan, setCakisan] = useState<OneriCakismasi[]>([]);
  const [neden, setNeden] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const yukle = useCallback(async () => { if (!web) return; try { setListe(await window.api["oneri:liste"](firmaId, yil, ay)); } catch { setListe([]); } }, [web, firmaId, yil, ay]);
  useEffect(() => { setListe([]); setCakisan([]); setSecili(new Set()); void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  if (!web || !liste.length) return null;
  const bekleyen = liste.filter((o) => o.durum === "onerildi"), onayli = liste.filter((o) => o.durum === "onaylandi");
  const satirlar = gorunum === "onerildi" ? bekleyen : gorunum === "onaylandi" ? onayli : liste.filter((o) => o.durum !== "onerildi" && o.durum !== "onaylandi");
  const sec = satirlar.filter((o) => secili.has(o.id)), idler = sec.map((o) => o.id);
  const yazar = !saltOkunur && !kilitli && islemIzni("bordro.yaz");
  const gorunumSec = (g: typeof gorunum, l: ModulOnerisiSatiri[]) => { setGorunum(g); setCakisan([]); setNeden(""); setSecili(new Set(g === "onerildi" ? l.map((o) => o.id) : [])); };
  const calistir = async (f: () => Promise<void>) => { setMesgul(true); try { await f(); await yukle(); await degisti(); } catch (e) { toast.error(hataMesaji(e), { duration: 8000 }); } finally { setMesgul(false); } };
  const onayla = (ustune: boolean) => calistir(async () => {
    const r = await window.api["oneri:onayla"](firmaId, yil, ay, idler, ustune);
    if (r.cakisan.length) { setCakisan(r.cakisan); return; }
    setCakisan([]); setSecili(new Set());
    toast.success(`${r.onaylanan} kişinin tutarı bordroya yazıldı: net ${kurustanMetin(r.toplamKurus)} TL. ${r.yedek}`);
  });
  const reddet = () => calistir(async () => { const n = await window.api["oneri:reddet"](firmaId, yil, ay, idler, neden); setNeden(""); setSecili(new Set()); toast.success(`${n} öneri reddedildi`); });
  const geriAl = () => calistir(async () => {
    const r = await window.api["oneri:geriAl"](firmaId, yil, ay, idler);
    setSecili(new Set());
    if (r.geriAlinan) toast.success(`${r.geriAlinan} kişinin tutarı bordrodan geri alındı`);
    if (r.degisen.length) toast.warning(`Bordroda sonradan değiştirildiği için geri alınmadı: ${r.degisen.map((d) => d.adSoyad).join(", ")}`, { duration: 12_000 });
  });
  return (
    <>
      <button type="button" data-oneri-seridi onClick={() => { gorunumSec(bekleyen.length ? "onerildi" : "onaylandi", bekleyen); setAcik(true); }}
        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm hover:bg-accent ${bekleyen.length ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40" : "bg-card text-muted-foreground"}`}>
        <Inbox className="size-4 shrink-0" />
        {bekleyen.length ? <span><b>{bekleyen.length} kişinin {[...new Set(bekleyen.map((o) => MODUL_ADI[o.modul] ?? o.modul))].join(", ")} tutarı onayınızı bekliyor:</b> net {kurustanMetin(bekleyen.reduce((t, o) => t + o.netKurus, 0))} TL</span> : <span>Modüllerden gelen tutarlar: {onayli.length} kişi onaylı</span>}
        <span className="ml-auto underline">İncele</span>
      </button>
      <Dialog open={acik} onOpenChange={setAcik}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader><DialogTitle>{firmaKod ? `${firmaKod}: ` : ""}Modüllerden gelen tutarlar, {donemEtiketi}</DialogTitle><DialogDescription>{kilitli ? "Bu ay kilitli; onay ve geri alma için önce kilidi açın." : "Onaylanan net tutar bordro kalemine yazılır; brüt, vergi ve SGK bordroda hesaplanır."}</DialogDescription></DialogHeader>
          <div className="flex gap-1 text-sm">{([["onerildi", `Bekleyen (${bekleyen.length})`], ["onaylandi", `Onaylı (${onayli.length})`], ["diger", `Diğer (${liste.length - bekleyen.length - onayli.length})`]] as const).map(([g, a]) => <Button key={g} size="sm" variant={gorunum === g ? "default" : "outline"} onClick={() => gorunumSec(g, bekleyen)}>{a}</Button>)}</div>
          <div className="max-h-[45vh] overflow-auto rounded border">
            <table className="w-full text-sm"><thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr className="border-b">
              <th className="w-9 p-2"><Checkbox aria-label="Tümünü seç" checked={satirlar.length > 0 && sec.length === satirlar.length} disabled={!yazar || gorunum === "diger"} onCheckedChange={(v) => setSecili(new Set(v === true ? satirlar.map((o) => o.id) : []))} /></th>
              <th className="p-2 text-left font-medium">Kişi</th><th className="p-2 text-left font-medium">Kaynak</th><th className="p-2 text-left font-medium">Kalem</th><th className="p-2 text-right font-medium">Net (TL)</th><th className="p-2 text-left font-medium">Durum</th></tr></thead>
              <tbody>{satirlar.map((o) => { const c = cakisan.find((x) => x.oneriId === o.id); return (
                <tr key={o.id} className="border-b last:border-0">
                  <td className="p-2"><Checkbox aria-label={`${o.adSoyad} seç`} checked={secili.has(o.id)} disabled={!yazar || gorunum === "diger"} onCheckedChange={(v) => { const s = new Set(secili); if (v === true) s.add(o.id); else s.delete(o.id); setSecili(s); }} /></td>
                  <td className="p-2">{o.adSoyad}{o.istihdamId ? <small className="block text-muted-foreground">Önceki çalışma dönemi (#{o.istihdamId})</small> : null}</td><td className="p-2">{MODUL_ADI[o.modul] ?? o.modul}<small className="block text-muted-foreground">sürüm {o.kaynakSurum}, {o.oneren}</small></td><td className="p-2">{o.kalem}</td>
                  <td className="p-2 text-right tabular">{kurustanMetin(o.netKurus)}{c && <small className="block text-red-700 dark:text-red-400">bordroda {kurustanMetin(c.mevcutKurus)}</small>}</td>
                  <td className="p-2"><DurumRozeti ton={DURUM[o.durum][1]}>{DURUM[o.durum][0]}</DurumRozeti>{o.kararVeren && <small className="block text-muted-foreground">{o.kararVeren}</small>}</td>
                </tr>); })}
                {!satirlar.length && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Kayıt yok.</td></tr>}</tbody></table>
          </div>
          {cakisan.length > 0 && <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300">{cakisan.length} kişide bu kalemde başka bir tutar var; hiçbir şey yazılmadı. Üstüne yazarsanız önceki tutar saklanır ve geri alınca döner.</p>}
          <DialogFooter className="items-center">
            <span className="mr-auto text-sm">{sec.length} kişi, net <b className="tabular">{kurustanMetin(sec.reduce((t, o) => t + o.netKurus, 0))} TL</b></span>
            {gorunum === "onerildi" && <><Input className="h-8 w-48" placeholder="Red nedeni" value={neden} onChange={(e) => setNeden(e.target.value)} disabled={!yazar} /><Button variant="outline" size="sm" disabled={!yazar || mesgul || !sec.length || !neden.trim()} onClick={() => void reddet()}>Reddet</Button>
              <Button size="sm" disabled={!yazar || mesgul || !sec.length || !islemIzni("alan.ucret.degistir")} onClick={() => void onayla(cakisan.length > 0)}>{cakisan.length ? "Üstüne yazarak onayla" : "Onayla ve bordroya yaz"}</Button></>}
            {gorunum === "onaylandi" && <Button size="sm" variant="outline" disabled={!yazar || mesgul || !sec.length || !islemIzni("alan.ucret.degistir")} onClick={() => void geriAl()}>Seçilenleri geri al</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

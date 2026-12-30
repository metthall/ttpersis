/** Çalışma geçmişi: liste ve bir çalışmanın tuval üzerindeki izi (nerede durdu, hangi adımdan ne geçti). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { ArrowLeft, Loader2, RotateCw, Square } from "lucide-react";
import { toast } from "sonner";
import { dugumAdi, gelenAlanlar, type Alan, type AkisCizimi, type CalismaDetayi, type CalismaHali, type CalismaOzeti } from "@bordro/db/akis";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { AdimSonucu, izCikar } from "./Adimlar";
import { Bilgi, HalRozeti, sureYaz, zamanYaz } from "./ortak";
import { bagaCevir, kutuyaCevir, Tuval } from "./Tuval";

const surer = (d: CalismaHali) => d === "SIRADA" || d === "ÇALIŞIYOR";
/** Çalışan varken 3, bekleyen varken 20 saniyede bir yenilenir. */
function useYenile(hal: CalismaHali | "" , yukle: () => unknown) {
  useEffect(() => { if (hal !== "ÇALIŞIYOR" && hal !== "BEKLİYOR") return; const t = setInterval(() => void yukle(), hal === "ÇALIŞIYOR" ? 3000 : 20_000); return () => clearInterval(t); }, [hal, yukle]);
}
/** Akıştaki bütün alanların etiketleri */
export const butunAlanlar = (c: AkisCizimi): Map<string, Alan> => new Map(c.nodes.flatMap((n) => gelenAlanlar(c, n.id)).map((a) => [a.ad, a]));

export function Calismalar({ akisId, yazar, acilacak, onayaGit }: { akisId?: number; yazar: boolean; acilacak?: number | null; onayaGit: () => void }) {
  const [l, setL] = useState<CalismaOzeti[] | null>(null), [durum, setDurum] = useState<string | null>(null), [acik, setAcik] = useState<number | null>(acilacak ?? null), [dahasi, setDahasi] = useState(false);
  const getir = useCallback((once?: number) => window.api["otomasyon:calismalar"]({ akisId: akisId ?? null, durum, once: once ?? null }), [akisId, durum]);
  const yukle = useCallback(async () => { try { const y = await getir(); setL(y); setDahasi(y.length === 100); } catch (e) { toast.error(hataMesaji(e)); setL((x) => x ?? []); } }, [getir]);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  useYenile(l?.some((x) => surer(x.durum)) ? "ÇALIŞIYOR" : l?.some((x) => x.durum === "BEKLİYOR") ? "BEKLİYOR" : "", yukle);
  const devam = async () => { try { const y = await getir(l!.at(-1)!.id); setL((x) => [...(x ?? []), ...y]); setDahasi(y.length === 100); } catch (e) { toast.error(hataMesaji(e)); } };
  if (acik !== null) return <CalismaDetay key={acik} id={acik} yazar={yazar} geri={() => { setAcik(null); void yukle(); }} onayaGit={onayaGit} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2"><Secim deger={durum} bos="Bütün durumlar" degisti={setDurum} className="w-48" secenekler={[{ deger: "HATA", etiket: "Hatalı" }, { deger: "BEKLİYOR", etiket: "Bekleyen" }, { deger: "ÇALIŞIYOR", etiket: "Çalışan" }, { deger: "BİTTİ", etiket: "Biten" }, { deger: "DURDURULDU", etiket: "Durdurulan" }]} /></div>
      {!l ? <Bilgi>Yükleniyor…</Bilgi> : !l.length ? <Bilgi>{durum ? "Bu durumda çalışma yok." : "Henüz çalışma yok. Akış yayımlanıp tetiklenince burada görünür."}</Bilgi> : (
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs"><tr><th className="px-3 py-2 font-medium">Durum</th><th className="px-3 py-2 font-medium">Başlangıç</th>{!akisId && <th className="px-3 py-2 font-medium">Akış</th>}<th className="px-3 py-2 font-medium">Neden başladı</th><th className="px-3 py-2 text-right font-medium">Kayıt</th><th className="px-3 py-2 font-medium">Süre</th><th className="px-3 py-2 font-medium">Not</th></tr></thead>
            <tbody>{l.map((x) => (
              <tr key={x.id} tabIndex={0} className="cursor-pointer border-t hover:bg-accent/50 focus-visible:bg-accent" onClick={() => setAcik(x.id)} onKeyDown={(e) => e.key === "Enter" && setAcik(x.id)}>
                <td className="px-3 py-2"><HalRozeti hal={x.durum} /></td><td className="px-3 py-2 whitespace-nowrap tabular-nums">{zamanYaz(x.baslangic)}</td>{!akisId && <td className="px-3 py-2 font-medium">{x.akisAdi}</td>}
                <td className="px-3 py-2 text-muted-foreground">{x.neden}</td><td className="px-3 py-2 text-right tabular-nums">{x.kayitSayisi}</td><td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{sureYaz(x.baslangic, x.bitis)}</td>
                <td className="max-w-96 truncate px-3 py-2 text-xs" title={x.hata ?? ""}>{x.hata ? <span className="text-rose-600 dark:text-rose-400">{x.hata}</span> : x.bekleyenSoru ? `${x.bekleyenSoru} yanıt bekliyor` : x.uyanma ? `${zamanYaz(x.uyanma)} devam edecek` : ""}</td>
              </tr>))}</tbody>
          </table>
          {dahasi && <div className="p-2 text-center"><Button size="sm" variant="outline" onClick={() => void devam()}>Daha eskiler</Button></div>}
        </div>
      )}
    </div>
  );
}

function CalismaDetay({ id, yazar, geri, onayaGit }: { id: number; yazar: boolean; geri: () => void; onayaGit: () => void }) {
  const [d, setD] = useState<CalismaDetayi | null>(null), [secili, setSecili] = useState<string | null>(null), [durdurma, setDurdurma] = useState(false), [calisiyor, setCalisiyor] = useState(false);
  const yukle = useCallback(async () => { try { const y = await window.api["otomasyon:calisma"](id); setD(y); setSecili((s) => s ?? y.hataDugumu ?? y.bekleyenler[0]?.dugum ?? null); } catch (e) { toast.error(hataMesaji(e)); } }, [id]);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  useYenile(d ? (surer(d.durum) ? "ÇALIŞIYOR" : d.durum) : "", yukle);
  const kutular = useMemo(() => (d ? kutuyaCevir(d.cizim) : []), [d]), baglar = useMemo(() => (d ? bagaCevir(d.cizim) : []), [d]), alanlar = useMemo(() => (d ? butunAlanlar(d.cizim) : new Map<string, Alan>()), [d]);
  const izler = useMemo(() => {
    const m = izCikar(d?.adimlar ?? []);
    for (const b of d?.bekleyenler ?? []) { const x = m.get(b.dugum); m.set(b.dugum, { giren: x?.giren ?? b.adet, cikan: x?.cikan ?? {}, durum: "BEKLİYOR" }); }
    if (d?.hataDugumu) { const x = m.get(d.hataDugumu); if (x && d.durum === "HATA") m.set(d.hataDugumu, { ...x, durum: "HATA" }); }
    return m;
  }, [d]);
  if (!d) return <Bilgi><Loader2 className="mx-auto animate-spin" /></Bilgi>;
  const yap = async (f: () => Promise<unknown>, mesaj: string) => { setCalisiyor(true); try { await f(); toast.success(mesaj); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } finally { setCalisiyor(false); } };
  const ad = (k: string) => { const n = d.cizim.nodes.find((x) => x.id === k); return n ? dugumAdi(n) : k; };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={geri}><ArrowLeft /> Çalışmalar</Button><HalRozeti hal={d.durum} />
        <span className="text-sm font-medium">{d.akisAdi}</span><span className="text-xs text-muted-foreground">{zamanYaz(d.baslangic)} · {d.neden} · {d.kayitSayisi} kayıt · {d.surum}. sürüm</span>
        <span className="flex-1" />
        {d.bekleyenSoru > 0 && <Button size="sm" variant="outline" onClick={onayaGit}>Onay kutusuna git ({d.bekleyenSoru})</Button>}
        {yazar && d.durum === "HATA" && <Button size="sm" disabled={calisiyor} onClick={() => void yap(() => window.api["otomasyon:surdur"](id), "Çalışma kaldığı adımdan sürüyor")}><RotateCw /> Kaldığı yerden sürdür</Button>}
        {yazar && !["BİTTİ", "DURDURULDU"].includes(d.durum) && <Button size="sm" variant="outline" disabled={calisiyor} onClick={() => setDurdurma(true)}><Square /> Durdur</Button>}
      </div>
      {d.hata && <p className="rounded-md bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{d.hataDugumu && <b>{ad(d.hataDugumu)}: </b>}{d.hata}</p>}
      {d.bekleyenler.length > 0 && <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{d.bekleyenler.map((b) => `${ad(b.dugum)}: ${b.adet} ${b.tur === "onay" ? "yanıt bekliyor" : b.tur === "alt" ? "kayıt alt akışı bekliyor" : `kayıt ${zamanYaz(b.uyanma)} saatini bekliyor`}`).join(" · ")}</p>}
      <div className="flex min-h-0 flex-1 gap-3">
        <div className="min-w-0 flex-1 rounded-lg border"><ReactFlowProvider><Tuval nodes={kutular.map((n) => ({ ...n, selected: n.id === secili }))} edges={baglar} izler={izler} alanlar={alanlar} nodesDraggable={false} nodesConnectable={false} onNodeClick={(_e, n) => setSecili(n.id)} onPaneClick={() => setSecili(null)} /></ReactFlowProvider></div>
        <aside className="w-96 shrink-0 overflow-y-auto rounded-lg border p-3">{secili ? <><h3 className="mb-3 font-semibold">{ad(secili)}</h3><AdimSonucu key={secili} cizim={d.cizim} dugum={secili} adimlar={d.adimlar} gizli={d.veriGizli} /></> : <p className="text-xs text-muted-foreground">Verisini görmek için bir adıma tıklayın.</p>}</aside>
      </div>
      <Onay acik={durdurma} kapat={() => setDurdurma(false)} baslik="Çalışma durdurulsun mu?" aciklama="Kalan adımlar yapılmaz, bekleyen sorular düşer. Yapılmış işler geri alınmaz." onayMetni="Durdur" onayla={() => yap(() => window.api["otomasyon:calismaDurdur"](id), "Çalışma durduruldu")} />
    </div>
  );
}

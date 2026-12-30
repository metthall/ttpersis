/** Onay kutusu: akışların sorduğu her şey, bütün firmalar tek listede. Onaylanan iş onaylayanın yetkisiyle yapılır. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { dugumTanimi, type AkisKarari, type AkisOnerisi } from "@bordro/db/akis";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { Bilgi, oneriDurumAdi, SimgeKutusu, tarihYaz, zamanYaz } from "./ortak";

const topluOlur = (o: AkisOnerisi) => o.yanitlayabilir && !o.eylem.secenekler;

export function OnayKutusu({ saltOkunur, degisti }: { saltOkunur: boolean; degisti: () => void }) {
  const { personelAc, firma } = useCalisma();
  const [l, setL] = useState<AkisOnerisi[] | null>(null), [tumu, setTumu] = useState(false), [akis, setAkis] = useState<string | null>(null), [secili, setSecili] = useState<ReadonlySet<number>>(new Set()), [notlar, setNotlar] = useState<Record<number, string>>({}), [mesgul, setMesgul] = useState(false), [taslaklar, setTaslaklar] = useState<string[]>([]);
  const yukle = useCallback(async () => { try { setL(await window.api["otomasyon:oneriler"](!tumu)); } catch (e) { toast.error(hataMesaji(e)); setL((x) => x ?? []); } }, [tumu]);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  const akislar = useMemo(() => [...new Set(l?.map((o) => o.akisAdi))].sort((a, b) => a.localeCompare(b, "tr")), [l]);
  const gorunen = useMemo(() => (l ?? []).filter((o) => (!akis || o.akisAdi === akis) && (!firma || o.firmaId === null || o.firmaId === firma.id)), [l, akis, firma]), toplu = gorunen.filter(topluOlur), isaretli = toplu.filter((o) => secili.has(o.id)).map((o) => o.id);
  const bitir = async () => { await yukle(); degisti(); setMesgul(false); };
  const karar = async (o: AkisOnerisi, k: AkisKarari, secenek?: number) => {
    setMesgul(true);
    try {
      const not = notlar[o.id]?.trim(), y = await window.api["otomasyon:karar"](o.id, k, { ...(secenek === undefined ? {} : { secenek }), ...(not ? { not } : {}) });
      if (y.durum === "HATA") toast.error(`Yapılamadı: ${y.sonuc ?? ""}`); else toast.success(k === "geriAl" ? "Yeniden onay bekliyor" : y.sonuc || (k === "reddet" ? "Reddedildi" : "Yapıldı"));
      if (y.baglanti) window.open(y.baglanti, "_self");
    } catch (e) { toast.error(hataMesaji(e)); }
    await bitir();
  };
  const topluKarar = async (k: "onayla" | "reddet") => {
    setMesgul(true);
    try {
      const y = await window.api["otomasyon:topluKarar"](isaretli, k);
      if (y.tamam) toast.success(`${y.tamam} kayıt ${k === "onayla" ? "onaylandı" : "reddedildi"}`);
      if (y.hatalar.length) toast.error(`${y.hatalar.length} kayıt yapılamadı: ${y.hatalar[0]!.mesaj}`);
      setTaslaklar((t) => [...t, ...y.baglantilar]);
      setSecili(new Set());
    } catch (e) { toast.error(hataMesaji(e)); }
    await bitir();
  };
  const isaretle = (id: number) => setSecili((s) => { const y = new Set(s); if (!y.delete(id)) y.add(id); return y; });
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center gap-3 text-sm">
        {!saltOkunur && toplu.length > 0 && <label className="flex items-center gap-2"><Checkbox checked={isaretli.length === toplu.length ? true : isaretli.length ? "indeterminate" : false} onCheckedChange={(v) => setSecili(new Set(v === true ? toplu.map((o) => o.id) : []))} /> Hepsini seç</label>}
        {isaretli.length > 0 && <><Button size="sm" disabled={mesgul} onClick={() => void topluKarar("onayla")}><Check /> {isaretli.length} kaydı onayla</Button><Button size="sm" variant="outline" disabled={mesgul} onClick={() => void topluKarar("reddet")}><X /> Reddet</Button></>}
        <span className="flex-1" />
        {akislar.length > 1 && <Secim deger={akis} bos="Bütün akışlar" degisti={setAkis} secenekler={akislar} className="w-56" />}
        <label className="flex items-center gap-2"><Checkbox checked={tumu} onCheckedChange={(v) => setTumu(v === true)} /> Sonuçlananları da göster</label>
      </div>
      {taslaklar.length > 0 && <div className="flex items-center gap-3 rounded-md bg-sky-500/10 px-3 py-2 text-sm"><span>{taslaklar.length} e-posta taslağı hazır; göndermek sizde.</span><Button size="sm" variant="outline" onClick={() => { window.open(taslaklar[0], "_self"); setTaslaklar((t) => t.slice(1)); }}>Sıradaki taslağı aç</Button></div>}
      {!l ? <Bilgi>Yükleniyor…</Bilgi> : !gorunen.length ? <Bilgi>{tumu ? "Kayıt yok." : "Onay bekleyen iş yok."}</Bilgi> : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {gorunen.map((o) => (
            <article key={o.id} className={cn("flex items-start gap-3 rounded-lg border bg-card p-3", secili.has(o.id) && "border-primary")}>
              {!saltOkunur && topluOlur(o) && <Checkbox className="mt-1.5" aria-label="Seç" checked={secili.has(o.id)} onCheckedChange={() => isaretle(o.id)} />}
              <SimgeKutusu tur={o.eylem.tur} />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><span className="font-medium text-foreground">{dugumTanimi(o.eylem.tur)?.ad ?? o.eylem.tur}</span>{o.firma && <Badge variant="outline">{o.firma}</Badge>}{o.personelId && <button type="button" className="hover:underline" onClick={() => personelAc(o.personelId)}>{o.personelAdi}</button>}
                  <span>{o.akisAdi}</span><span>{zamanYaz(o.olusturma)}</span>{o.vade && <span>Vade {tarihYaz(o.vade)}</span>}{o.sonZaman && o.durum === "BEKLİYOR" && <span className="text-amber-700 dark:text-amber-400">Son yanıt {zamanYaz(o.sonZaman)}</span>}{o.atanan && <span>Sorulan: {o.atanan}</span>}</div>
                <div className="font-medium whitespace-pre-wrap">{o.eylem.metin}</div>
                {o.eylem.aciklama && <div className="text-xs whitespace-pre-wrap text-muted-foreground">{o.eylem.aciklama}</div>}
                {o.eylem.ozet.length > 0 && <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs">{o.eylem.ozet.map(([ad, d]) => <div key={ad} className="flex gap-1.5"><dt className="text-muted-foreground">{ad}</dt><dd className="font-medium tabular-nums">{d}</dd></div>)}</dl>}
                {o.durum !== "BEKLİYOR" && <div className="text-xs"><b>{oneriDurumAdi(o.durum, o.eylem.tur)}</b>{o.kararVeren && ` · ${o.kararVeren} · ${zamanYaz(o.kararZamani)}`}{o.sonuc && o.eylem.tur !== "uyari" && <span className={cn("block", o.durum === "HATA" ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>{o.sonuc}</span>}</div>}
              </div>
              {!saltOkunur && (o.yanitlayabilir || o.geriAlinabilir) && (
                <div className="flex w-60 shrink-0 flex-col items-stretch gap-1.5">
                  {o.yanitlayabilir && <><div className="flex flex-wrap justify-end gap-1.5">{o.eylem.secenekler
                    ? o.eylem.secenekler.map((s, i) => <Button key={i} size="sm" variant={i ? "outline" : "default"} disabled={mesgul} onClick={() => void karar(o, "onayla", i)}>{s}</Button>)
                    : o.eylem.tur === "uyari" ? <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void karar(o, "onayla")}><Check /> Gördüm</Button>
                    : <><Button size="sm" disabled={mesgul} onClick={() => void karar(o, "onayla")}><Check /> Onayla</Button><Button size="sm" variant="outline" disabled={mesgul} onClick={() => void karar(o, "reddet")}><X /> Reddet</Button></>}</div>
                    {o.eylem.tur !== "uyari" && <Input value={notlar[o.id] ?? ""} maxLength={500} placeholder="Not (isteğe bağlı)" onChange={(e) => setNotlar((n) => ({ ...n, [o.id]: e.target.value }))} className="h-7 text-xs" />}</>}
                  {o.geriAlinabilir && <Button size="sm" variant="ghost" disabled={mesgul} onClick={() => void karar(o, "geriAl")}><RotateCcw /> Yeniden sor</Button>}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

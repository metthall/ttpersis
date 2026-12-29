/** Bir denemenin ya da çalışmanın adım sonuçları: tuvaldeki izler ve seçili adımın gelen / çıkan verisi. */
import { useState } from "react";
import { dugumCikislari, gelenAlanlar, dugumAlanlari, type AdimKaydi, type AkisCizimi, type DenemeAdimi } from "@bordro/db/akis";
import { cn } from "@/lib/utils";
import { Bolme, KayitTablosu, sureYaz, zamanYaz } from "./ortak";
import type { AdimIzi } from "./Tuval";

const topla = (a: Record<string, number>, b: Record<string, number>) => { const s = { ...a }; for (const [k, v] of Object.entries(b)) s[k] = (s[k] ?? 0) + v; return s; };
/** Aynı adım birden çok kez işlendiyse sayılar toplanır; hata öne çıkar, yoksa son hali görünür. */
export function izCikar(adimlar: readonly AdimKaydi[]): Map<string, AdimIzi> {
  const m = new Map<string, AdimIzi>();
  for (const x of adimlar) { const o = m.get(x.dugum); m.set(x.dugum, { durum: x.durum, giren: (o?.giren ?? 0) + x.giren, cikan: topla(o?.cikan ?? {}, x.cikan) }); }
  return m;
}

export function AdimSonucu({ cizim, dugum, adimlar, gizli }: { cizim: AkisCizimi; dugum: string; adimlar: ReadonlyArray<AdimKaydi | DenemeAdimi>; gizli?: boolean }) {
  const l = adimlar.filter((x) => x.dugum === dugum), [sira, setSira] = useState(-1), x = l[sira] ?? l.at(-1), n = cizim.nodes.find((y) => y.id === dugum);
  if (!x || !n) return <p className="rounded-md bg-muted/40 px-3 py-4 text-center text-xs text-muted-foreground">Bu adıma sıra gelmedi.</p>;
  const alanlar = [...gelenAlanlar(cizim, dugum), ...dugumAlanlari(n)], cikislar = dugumCikislari(n), isler = (x as Partial<DenemeAdimi>).onizleme ?? [];
  return (
    <div className="space-y-4">
      {l.length > 1 && <div className="flex flex-wrap gap-1">{l.map((y, i) => <button key={y.id} type="button" onClick={() => setSira(i)} className={cn("rounded-md border px-2 py-0.5 text-[11px]", y === x && "border-primary bg-primary/10")}>{i + 1}. kez</button>)}</div>}
      {x.baslangic && <p className="text-[11px] text-muted-foreground">{zamanYaz(x.baslangic)}{x.bitis && ` · ${sureYaz(x.baslangic, x.bitis)}`}</p>}
      {x.mesaj && <p className={cn("rounded-md px-3 py-2 text-xs", x.durum === "HATA" ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : "bg-muted/50")}>{x.mesaj}</p>}
      {isler.length > 0 && (
        <Bolme baslik="Gerçek çalışmada yapılacak">
          {isler.map((y, i) => (
            <div key={i} className="rounded-md border bg-muted/20 p-2 text-xs"><div className="font-medium whitespace-pre-wrap">{y.metin}</div>{y.aciklama && <div className="mt-1 whitespace-pre-wrap text-muted-foreground">{y.aciklama}</div>}
              {y.ozet.length > 0 && <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">{y.ozet.map(([ad, d]) => <div key={ad} className="contents"><dt className="text-muted-foreground">{ad}</dt><dd>{d}</dd></div>)}</dl>}</div>
          ))}
        </Bolme>
      )}
      {gizli && <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">Kayıt içeriğini görmek için akışın kullandığı bütün bilgilere yetkiniz olmalı.</p>}
      <Bolme baslik={`Gelen veri (${x.giren})`}><KayitTablosu kayitlar={x.girenOrnek} toplam={x.giren} alanlar={alanlar} /></Bolme>
      {cikislar.filter((c) => x.cikan[c.kod]).map((c) => <Bolme key={c.kod} baslik={`Çıkan veri${c.ad ? `: ${c.ad}` : ""} (${x.cikan[c.kod]})`}><KayitTablosu kayitlar={x.cikanOrnek[c.kod] ?? []} toplam={x.cikan[c.kod]!} alanlar={alanlar} /></Bolme>)}
      {cikislar.length > 0 && !Object.values(x.cikan).some(Boolean) && x.durum === "TAMAM" && <p className="text-xs text-muted-foreground">Bu adımdan kayıt çıkmadı; akış burada durdu.</p>}
    </div>
  );
}

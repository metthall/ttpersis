/** Simülasyon sekmesi: kota, eşik ve oranları değiştirip gerçek primle farkı toplamda, mağazada ve kişide gösterir. Hiçbir şey kaydedilmez, bordroya gitmez. */
import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { PrimAyi, PrimOnizleme } from "../../../../shared/api";
import { CokluSecim } from "@/components/CokluSecim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { donemAdi } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { Bos, gorevAdi, Kart, oran, sayiOku, Tablo, tam, tdN, tdS, thN, thS, yuzde } from "./ortak";
import { ParametreTablolari } from "./PrimParametreleri";
import { BOS_SENARYO, degisenSayisi, farklar, senaryoDegisen, type Senaryo } from "./simulasyonHesap";
import { bolgeMagazalari, BOS_SUZGEC, suz, tabloSatirlari } from "./tabloSuzgec";

type P = PrimAyi["parametre"];
const Fark = ({ kurus, className }: { kurus: number; className?: string }) => <span className={cn("tabular", kurus > 0 ? "text-emerald-700 dark:text-emerald-400" : kurus < 0 ? "text-red-700 dark:text-red-400" : "text-muted-foreground", className)}>{kurus > 0 ? "+" : kurus < 0 ? "−" : ""}{tam(Math.abs(kurus))}</span>;
const isaretli = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${oran(String(Math.abs(n))).replace(/,00$/, "")}`;

/** Yazılan sayı Enter ya da alandan çıkınca işlenir; değişmişse eski değer yanında görünür. */
function Deger({ etiket, asil, deger, bicim, degisti, dar }: { etiket: string; asil: number; deger: number; bicim: (n: number) => string; degisti: (n: number) => void; dar?: boolean }) {
  const [m, setM] = useState(bicim(deger)), degismis = deger !== asil;
  useEffect(() => setM(bicim(deger)), [deger, bicim]);
  const bitir = () => {
    if (m === bicim(deger)) return;
    try { degisti(m.trim() ? Number(sayiOku(m.replace(/^\+/, ""))) : asil); } catch (e) { toast.error(`${etiket}: ${hataMesaji(e)}`); setM(bicim(deger)); }
  };
  const kutu = <Input className={cn("h-8 text-right tabular", dar ? "h-7 w-16" : "w-24", degismis && "border-primary font-semibold text-primary")} aria-label={etiket} value={m} onChange={(e) => setM(e.target.value)} onBlur={bitir} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
  if (dar) return kutu;
  return <label className="flex items-center justify-between gap-3 border-b border-dotted py-1.5 text-sm last:border-0"><span>{etiket}</span><span className="flex items-center gap-2">{degismis && <span className="text-xs text-muted-foreground tabular">{bicim(asil)}</span>}{kutu}</span></label>;
}
const oranBicimi = (n: number) => oran(String(n)), yuzdeBicimi = (n: number) => oran(String(n)).replace(/,00$/, "");

export function Simulasyon({ veri, senaryo, degistir, kisiAc }: { veri: PrimAyi; senaryo: Senaryo; degistir: (s: Senaryo) => void; kisiAc: (id: number) => void }) {
  const [s, setS] = useState<PrimOnizleme | null>(null), [hata, setHata] = useState(""), [mesgul, setMesgul] = useState(false);
  const [bolge, setBolge] = useState<string[]>([]), [magaza, setMagaza] = useState<string[]>([]), [hepsi, setHepsi] = useState(false), [oranlar, setOranlar] = useState(false);
  const p = senaryo.parametre ?? veri.parametre, n = senaryoDegisen(senaryo, veri.parametre);
  useEffect(() => {
    if (!n) { setS(null); setHata(""); setMesgul(false); return; }
    let iptal = false;
    setMesgul(true);
    const z = setTimeout(() => {
      window.api["prim:onizle"](veri.yil, veri.ay, p, { yuzde: senaryo.kotaYuzde, magazalar: Object.entries(senaryo.magazaKota).map(([id, yuzde]) => ({ magazaId: Number(id), yuzde })) })
        .then((r) => { if (!iptal) { setS(r); setHata(""); } }).catch((e) => { if (!iptal) { setS(null); setHata(hataMesaji(e)); } }).finally(() => { if (!iptal) setMesgul(false); });
    }, 300);
    return () => { iptal = true; clearTimeout(z); };
  }, [veri, p, senaryo, n]);
  const degis = (f: (x: P) => void) => { const x = structuredClone(p); f(x); degistir({ ...senaryo, parametre: degisenSayisi(x, veri.parametre) ? x : null }); };
  const satirlar = useMemo(() => suz(tabloSatirlari(veri), { ...BOS_SUZGEC, bolge, magaza }), [veri, bolge, magaza]);
  const l = useMemo(() => (s ? farklar(veri, s, satirlar) : []), [veri, s, satirlar]);
  const gercek = l.reduce((t, g) => t + g.gercek, 0), deneme = l.reduce((t, g) => t + g.deneme, 0), suzulu = bolge.length + magaza.length > 0;
  const degisenKisi = l.reduce((t, g) => t + g.kisiler.filter((k) => k.gercek !== k.deneme).length, 0);
  const tamKota = p.basamaklar.findIndex((b) => Number(b.esik) === 1);
  const magazaKota = (id: number, y: number) => { const m = { ...senaryo.magazaKota }; if (y === senaryo.kotaYuzde) delete m[id]; else m[id] = y; degistir({ ...senaryo, magazaKota: m }); };
  return (
    <div className="min-h-0 space-y-3 overflow-auto" data-prim-simulasyon>
      <div className="grid items-start gap-3 lg:grid-cols-[380px_1fr]">
        <div className="space-y-3">
          <Kart baslik="Neyi değiştirelim?" sag={n > 0 && <Button size="sm" variant="ghost" onClick={() => degistir(BOS_SENARYO)}><RotateCcw /> Sıfırla</Button>}>
            <div className="px-4 py-2">
              <Deger etiket="Bütün kotalar (%, ör. −5)" asil={0} deger={senaryo.kotaYuzde} bicim={isaretli} degisti={(y) => degistir({ ...senaryo, kotaYuzde: y })} />
              <Deger etiket="Mağaza eşiği (%)" asil={Number(veri.parametre.magazaEsik) * 100} deger={Math.round(Number(p.magazaEsik) * 10000) / 100} bicim={yuzdeBicimi} degisti={(y) => degis((x) => { x.magazaEsik = String(Math.round(y * 100) / 10000); })} />
              {tamKota >= 0 && <>
                <Deger etiket="Kota %100 olunca satış primi (%)" asil={Number(veri.parametre.basamaklar[tamKota]?.satis)} deger={Number(p.basamaklar[tamKota]!.satis)} bicim={oranBicimi} degisti={(y) => degis((x) => { x.basamaklar[tamKota]!.satis = String(y); })} />
                <Deger etiket="Mağaza %100 olunca müdür çarpanı" asil={Number(veri.parametre.basamaklar[tamKota]?.mudur)} deger={Number(p.basamaklar[tamKota]!.mudur)} bicim={oranBicimi} degisti={(y) => degis((x) => { x.basamaklar[tamKota]!.mudur = String(y); })} />
              </>}
            </div>
            <button type="button" className="flex w-full items-center justify-between border-t px-4 py-2 text-left text-sm hover:bg-accent/40" aria-expanded={oranlar} onClick={() => setOranlar(!oranlar)}><span>Bütün oranlar<small className="ml-2 text-muted-foreground">{n ? `${n} değer değişti` : "değişen yok"}</small></span><ChevronDown className={cn("size-4 transition-transform", oranlar && "rotate-180")} /></button>
          </Kart>
          <p className="px-1 text-xs text-muted-foreground">{donemAdi(`${veri.yil}-${String(veri.ay).padStart(2, "0")}`)} verisiyle dener. Hiçbir şey kaydedilmez, bordroya gitmez. Tek mağazanın kotasını denemek için sağdaki listede mağazanın kota kutusuna yazın.</p>
        </div>
        <div className="min-w-0 space-y-3">
          <Kart>
            <div className="grid grid-cols-3 divide-x px-2 py-3 text-center" data-prim-sim-toplam>
              <div><div className="text-xs text-muted-foreground">Gerçek prim{suzulu && " (süzülen)"}</div><b className="text-lg tabular">{tam(s ? gercek : satirlar.reduce((t, r) => t + r.kisi.sonuc.netKurus, 0))}</b></div>
              <div><div className="text-xs text-muted-foreground">Simülasyon</div><b className={cn("text-lg tabular", mesgul && "opacity-50")}>{s ? tam(deneme) : "–"}</b></div>
              <div><div className="text-xs text-muted-foreground">Fark (TL)</div><b className="text-lg">{s ? <Fark kurus={deneme - gercek} /> : "–"}</b></div>
            </div>
          </Kart>
          <Kart baslik={s ? `${degisenKisi} kişinin primi değişiyor` : "Mağaza ve kişi farkı"} sag={<div className="flex flex-wrap items-center gap-2">
            <CokluSecim className="w-44" deger={bolge} degisti={(b) => { setBolge(b); setMagaza([]); }} bos="Tüm bölge müdürleri" secenekler={veri.bolgeler.map((b) => b.bolge)} />
            <CokluSecim className="w-44" deger={magaza} degisti={setMagaza} bos="Tüm mağazalar" secenekler={bolgeMagazalari(veri, bolge).map((m) => ({ deger: String(m.id), etiket: m.ad }))} />
            <Button size="sm" variant="outline" aria-pressed={hepsi} className={cn("h-8 font-normal", hepsi && "border-primary text-primary")} onClick={() => setHepsi(!hepsi)}>Değişmeyenleri de göster</Button>
          </div>}>
            {hata ? <p className="px-4 py-6 text-center text-sm text-red-700 dark:text-red-400">{hata}</p> : !n ? <Bos>Soldan bir değeri değiştirin. Fark burada mağaza mağaza ve kişi kişi görünür.</Bos> : !s ? <Bos>Hesaplanıyor…</Bos> : (
              <Tablo basliklar={<><th className={thS}>Mağaza ve kişi</th><th className={thN}>Kota (%)</th><th className={thN}>Başarı</th><th className={thN}>Gerçek (TL)</th><th className={thN}>Simülasyon (TL)</th><th className={thN}>Fark (TL)</th></>}>
                {l.map((g) => { const kisiler = g.kisiler.filter((k) => hepsi || k.gercek !== k.deneme); if (!kisiler.length && !hepsi && !suzulu && !(g.magazaId !== null && g.magazaId in senaryo.magazaKota)) return null; return (
                  <Fragment key={g.anahtar}>
                    <tr className="bg-muted/60 font-semibold" data-prim-sim-magaza={g.ad}><td className={tdS}>{g.ad}</td>
                      <td className={tdN}>{g.magazaId !== null && g.yuzde !== null && <span className="inline-flex"><Deger dar etiket={`${g.ad} kota değişimi`} asil={senaryo.kotaYuzde} deger={senaryo.magazaKota[g.magazaId] ?? senaryo.kotaYuzde} bicim={isaretli} degisti={(y) => magazaKota(g.magazaId!, y)} /></span>}</td>
                      <td className={cn(tdN, "whitespace-nowrap")}>{g.yuzde === null ? "" : g.yuzde === g.denemeYuzde || g.denemeYuzde === null ? yuzde(g.yuzde) : `${yuzde(g.yuzde)} → ${yuzde(g.denemeYuzde)}`}</td><td className={tdN}>{tam(g.gercek)}</td><td className={tdN}>{tam(g.deneme)}</td><td className={tdN}><Fark kurus={g.deneme - g.gercek} /></td></tr>
                    {kisiler.map(({ r, basari, gercek: x, deneme: y }) => (
                      <tr key={r.kisi.personelId}><td className={cn(tdS, "py-1.5")}><button type="button" className="text-left hover:underline" onClick={() => kisiAc(r.kisi.personelId)}>{r.kisi.adSoyad}</button> <small className="text-muted-foreground">{r.kisi.gorevler.map((q) => gorevAdi(q.gorev)).join(" + ")}</small></td><td />
                        <td className={cn(tdN, "py-1.5 whitespace-nowrap")}>{r.basari === null ? "–" : basari === null || yuzde(String(basari)) === yuzde(String(r.basari)) ? yuzde(String(r.basari)) : `${yuzde(String(r.basari))} → ${yuzde(String(basari))}`}</td><td className={cn(tdN, "py-1.5")}>{tam(x)}</td><td className={cn(tdN, "py-1.5")}>{tam(y)}</td><td className={cn(tdN, "py-1.5")}><Fark kurus={y - x} /></td></tr>))}
                  </Fragment>); })}
                {!degisenKisi && !hepsi && <tr><td colSpan={6} className="px-4 py-5 text-center text-muted-foreground">Bu değişiklikle {suzulu ? "süzülen mağazalarda " : ""}kimsenin primi değişmiyor.</td></tr>}
              </Tablo>)}
          </Kart>
        </div>
      </div>
      {oranlar && <ParametreTablolari p={p} yaz degis={degis} />}
    </div>
  );
}

/** Prim parametreleri: ay bazında dönemler. Ödemesi onaylanmış ayın değerleri değişmez; yeni dönem öncekinin kopyasıyla açılır. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { PrimAyi, PrimParametreDonemi } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { donemAdi } from "@/lib/donem";
import { Kart, kurusOku, oran, sayiOku, Tablo, tam, tdN, tdS, thN, thS, yuzde } from "./ortak";
import { useVeriTazele } from "@/lib/tazele";

type P = PrimParametreDonemi["deger"];
const sonrakiAylar = (son: string): string[] => { let [y, a] = son.split("-").map(Number) as [number, number]; return Array.from({ length: 12 }, () => { a++; if (a > 12) { a = 1; y++; } return `${y}-${String(a).padStart(2, "0")}`; }); };

export function Hucre({ deger, tur, yaz, etiket, degisti }: { deger: string | number; tur: "oran" | "tl"; yaz: boolean; etiket: string; degisti: (d: string | number) => void }) {
  const goster = tur === "tl" ? tam(Number(deger)) : oran(String(deger));
  const [m, setM] = useState(goster);
  useEffect(() => setM(goster), [goster]);
  const bitir = () => {
    if (m === goster) return;
    try { const d = tur === "tl" ? kurusOku(m) : sayiOku(m); if (Number(d) < 0) throw new Error("Sıfır veya daha büyük bir sayı yazın"); degisti(d); } catch (e) { toast.error(`${etiket}: ${hataMesaji(e)}`); setM(goster); }
  };
  return <Input className="ml-auto h-7 w-24 text-right tabular" aria-label={etiket} disabled={!yaz} value={m} onChange={(e) => setM(e.target.value)} onBlur={bitir} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

/** Bütün prim oranlarının tabloları; değişiklik `degis` ile taslağa yazılır (parametre dönemi ve simülasyon ortak kullanır). */
export function ParametreTablolari({ p, yaz, degis }: { p: P; yaz: boolean; degis: (f: (x: P) => void) => void }) {
  const basariAdi = (e: string, i: number, n: number) => (i === 0 ? "En düşük" : `${yuzde(e)}${i === n - 1 ? " ve üstü" : ""}`);
  const h = (deger: string | number, tur: "oran" | "tl", etiket: string, f: (x: P, v: never) => void): ReactNode => <td className={tdN}><Hucre deger={deger} tur={tur} yaz={yaz} etiket={etiket} degisti={(v) => degis((x) => f(x, v as never))} /></td>;
  const tekler: Array<[keyof P, string, "oran" | "tl"]> = [["rotasyonYuzde", "Diğer mağazadaki ve kişisel kotasız satış (%)", "oran"], ["cadirYuzde", "Çadır, garaj ve kotası olmayan mağaza satışı (%)", "oran"], ["onlineUrunKurus", "Online ürün başına (TL)", "tl"], ["onlineKusurluKurus", "Kusurlu sipariş başına (TL)", "tl"], ["sepetEsik", "Bölge sepet eşiği (belge ort.)", "oran"], ["sepetMagazaKurus", "Bölge sepet, mağaza başına (TL)", "tl"], ["sayimUstKurus", "Sayım kesintisi, ayda en çok (TL)", "tl"]];
  return (
    <>
      <Kart baslik="Mağaza ve kişi başarısı">
        <Tablo basliklar={<><th className={thS}>Başarı</th><th className={thN}>Satış (%)</th><th className={thN}>Valmenti satış (%)</th><th className={thN}>Müdür (× ücret)</th><th className={thN}>Kasa ve depo (TL)</th><th className={thN}>Satışlı kasa ve depo (TL)</th></>}>
          {p.basamaklar.map((b, i) => { const a = basariAdi(b.esik, i, p.basamaklar.length); return (
            <tr key={b.esik}><td className={tdS}>{a}</td>{h(b.satis, "oran", `${a} satış`, (x, v) => { x.basamaklar[i]!.satis = v; })}{h(b.valmenti, "oran", `${a} Valmenti`, (x, v) => { x.basamaklar[i]!.valmenti = v; })}{h(b.mudur, "oran", `${a} müdür`, (x, v) => { x.basamaklar[i]!.mudur = v; })}{h(b.kasaKurus, "tl", `${a} kasa ve depo`, (x, v) => { x.basamaklar[i]!.kasaKurus = v; })}{h(b.kasaSatisKurus, "tl", `${a} satışlı kasa ve depo`, (x, v) => { x.basamaklar[i]!.kasaSatisKurus = v; })}</tr>); })}
        </Tablo>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">Mağaza eşiği {yuzde(p.magazaEsik)}: mağaza bunun altındaysa kotalı satış primi verilmez (Valmenti hariç).</p>
      </Kart>
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <Kart baslik="Bölge başarısı"><Tablo basliklar={<><th className={thS}>Başarı</th><th className={thN}>Çarpan (× ücret)</th></>}>{p.bolge.map((b, i) => { const a = basariAdi(b.esik, i, p.bolge.length); return <tr key={b.esik}><td className={tdS}>{a}</td>{h(b.carpan, "oran", `${a} bölge`, (x, v) => { x.bolge[i]!.carpan = v; })}</tr>; })}</Tablo></Kart>
        <Kart baslik="Bölgedeki mağaza sayısı"><Tablo basliklar={<><th className={thS}>Mağaza</th><th className={thN}>Fark (TL)</th><th className={thN}>Sepet sabiti (TL)</th></>}>{p.bolgeMagaza.map((b, i) => { const s = p.bolgeMagaza[i + 1]?.enAz, a = s ? (i === 0 ? `${s - 1} ve altı` : `${b.enAz} – ${s - 1}`) : `${b.enAz} ve üstü`; return <tr key={b.enAz}><td className={tdS}>{a}</td>{h(b.farkKurus, "tl", `${a} mağaza farkı`, (x, v) => { x.bolgeMagaza[i]!.farkKurus = v; })}{h(b.sepetSabitKurus, "tl", `${a} sepet sabiti`, (x, v) => { x.bolgeMagaza[i]!.sepetSabitKurus = v; })}</tr>; })}</Tablo></Kart>
        <Kart baslik="Belge ortalaması (müdür)"><Tablo basliklar={<><th className={thS}>Ortalama</th><th className={thN}>Prim (TL)</th></>}>{p.belge.map((b, i) => <tr key={b.esik}><td className={tdS}>{i ? `${oran(b.esik)} ve üstü` : `${oran(p.belge[1]?.esik ?? "0")} altı`}</td>{h(b.kurus, "tl", `Belge ${b.esik}`, (x, v) => { x.belge[i]!.kurus = v; })}</tr>)}</Tablo></Kart>
        {p.kotasiz.map((k, ki) => <Kart key={ki} baslik={`Kotasız mağaza, ${k.ad}`}><Tablo basliklar={<><th className={thS}>Mağaza başarısı</th><th className={thN}>Satış (%)</th></>}>{k.basamaklar.map((b, i) => { const a = basariAdi(b.esik, i, k.basamaklar.length); return <tr key={b.esik}><td className={tdS}>{a}</td>{h(b.carpan, "oran", `${k.ad} ${a}`, (x, v) => { x.kotasiz[ki]!.basamaklar[i]!.carpan = v; })}</tr>; })}</Tablo></Kart>)}
        <Kart baslik="Tek değerler"><Tablo basliklar={<><th className={thS}>Değer</th><th /></>}>
          <tr><td className={tdS}>Mağaza eşiği (%)</td><td className={tdN}><Hucre deger={String(Math.round(Number(p.magazaEsik) * 10000) / 100)} tur="oran" yaz={yaz} etiket="Mağaza eşiği" degisti={(v) => degis((x) => { x.magazaEsik = String(Math.round(Number(v) * 100) / 10000); })} /></td></tr>
          {tekler.map(([k, ad, tur]) => <tr key={k}><td className={tdS}>{ad}</td>{h(p[k] as string | number, tur, ad, (x, v) => { (x as unknown as Record<string, unknown>)[k] = v; })}</tr>)}
        </Tablo></Kart>
      </div>
    </>
  );
}

export function PrimParametreleri({ veri, yaz, degisti }: { veri: PrimAyi; yaz: boolean; degisti: () => Promise<void> }) {
  const bu = `${veri.yil}-${String(veri.ay).padStart(2, "0")}`;
  const [l, setL] = useState<PrimParametreDonemi[]>([]);
  const [secili, setSecili] = useState(veri.parametreDonemi);
  const [t, setT] = useState<P | null>(null);          // kaydedilmemiş taslak
  const [yeniAy, setYeniAy] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const yukle = useCallback(async () => { try { setL(await window.api["prim:parametreler"]()); } catch (e) { toast.error(hataMesaji(e)); } }, []);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  const d = l.find((x) => x.gecerlilik === secili) ?? l.at(-1);
  if (!d) return null;
  const p = t ?? d.deger, acik = yaz && !d.kilitli;
  const degis = (f: (x: P) => void) => { const x = structuredClone(p); f(x); setT(x); };
  const kaydet = async (donem: string, deger: P, surum: number) => {
    setMesgul(true);
    try {
      const r = await window.api["prim:parametreKaydet"](donem, deger, surum);
      toast.success(r.etkilenen.length ? `Kaydedildi. Yeniden hesaplanan ay: ${r.etkilenen.map(donemAdi).join(", ")}` : "Kaydedildi");
      setT(null); setYeniAy(null); setSecili(donem); await yukle(); await degisti();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  return (
    <div className="space-y-3 overflow-auto">
      <Kart>
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-3">
          <label className="text-xs">Geçerli olduğu dönem<Secim className="w-64" deger={d.gecerlilik} degisti={(v) => { if (v && (!t || window.confirm("Kaydedilmemiş değişiklikler silinsin mi?"))) { setT(null); setSecili(v); } }} secenekler={l.map((x) => ({ deger: x.gecerlilik, etiket: `${donemAdi(x.gecerlilik)} ve sonrası` }))} /></label>
          <div className="flex items-end gap-2">
            {t && <><Button size="sm" variant="outline" onClick={() => setT(null)}>Vazgeç</Button><Button size="sm" disabled={mesgul} onClick={() => void kaydet(d.gecerlilik, t, d.surum)}>Değişiklikleri kaydet</Button></>}
            {yaz && !t && <><Secim className="w-44" deger={yeniAy} yerTutucu="Başlangıç ayı" degisti={setYeniAy} secenekler={sonrakiAylar(l.at(-1)!.gecerlilik).map((a) => ({ deger: a, etiket: donemAdi(a) }))} /><Button size="sm" variant="outline" disabled={!yeniAy || mesgul} onClick={() => void kaydet(yeniAy!, l.at(-1)!.deger, 0)}>Bu aydan itibaren yeni dönem</Button></>}
          </div>
        </div>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          {d.kilitli ? "Bu değerlerle bordroda onaylanmış prim var, değiştirilemez. Yeni değerler için yeni dönem açın." : d.gecerlilik === veri.parametreDonemi ? `${donemAdi(bu)} bu değerlerle hesaplanıyor. Kaydedince tablo da değişir.` : `Bu değerler ${donemAdi(d.gecerlilik)} ile başlar.`}
          {d.guncelleme && ` Son değiştiren: ${d.guncelleyen}, ${new Date(d.guncelleme).toLocaleDateString("tr-TR")}.`}
        </p>
      </Kart>
      <ParametreTablolari p={p} yaz={acik} degis={degis} />
    </div>
  );
}

/** Satış geçmişi (yalnız sunucu sürümü): kişi ve mağaza performansı ile Excel aktarma yeri. Bütün firmaları kapsar. */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { ChartLine } from "lucide-react";
import { toast } from "sonner";
import type { SatisDosyasi, SatisGunUrunu, SatisKisiAyi, SatisKisisi, SatisMagazasi, SatisPerformansi, SatisUrunGrubu, SatisUrunOzeti } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { CokluSecim } from "@/components/CokluSecim";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { bekleyenVar } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { donemAdi } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { kullaniciIzinleri } from "../../moduller";
import { useSaltOkunur } from "../../uygulama";
import { Bos, Kart, Tablo, tam, tdN, tdS, thN, thS } from "../prim/ortak";
import { ExcelAktar } from "./ExcelAktar";
import { useVeriTazele } from "@/lib/tazele";

type Sekme = "kisi" | "magaza" | "urun" | "dosya";
type Olcu = "basari" | "net" | "kota";
const topla = (l: number[]) => l.reduce((t, x) => t + x, 0);
const oran = (net: number, kota: number): number | null => (kota > 0 ? net / kota : null);
const yuzdeMetni = (v: unknown): string => (typeof v === "number" ? `%${Math.floor(v * 100 + 1e-7)}` : "–");
const renk = (v: unknown): string => (typeof v !== "number" ? "text-muted-foreground" : v >= 1 ? "text-emerald-700 dark:text-emerald-400" : v < 0.8 ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400");
const kisaAy = (d: string) => `${donemAdi(d).slice(0, 3)} ${d.slice(2, 4)}`;

const SureSecimi = ({ sure, setSure }: { sure: string | null; setSure: (s: string | null) => void }) => <Secim className="w-32" deger={sure} degisti={setSure} bos="Bütün aylar" secenekler={["3", "6", "12", "24", "36"].map((a) => ({ deger: a, etiket: `Son ${a} ay` }))} />;

export default function SatisGecmisi() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Satış geçmişi yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

function Icerik() {
  const yaz = !useSaltOkunur() && islemIzni("prim.yaz") && islemIzni("alan.ucret");
  const [sekme, setSekme] = useState<Sekme>(() => (bekleyenVar("satisGecmisi") ? "dosya" : "kisi"));
  const [veri, setVeri] = useState<SatisPerformansi | null>(null), [dosyalar, setDosyalar] = useState<SatisDosyasi[]>([]);
  const [hata, setHata] = useState(""), [sure, setSure] = useState<string | null>("12"), [olcu, setOlcu] = useState<Olcu>("basari");
  const [kisi, setKisi] = useState<SatisKisisi | null>(null);
  const yenile = useCallback(async () => {
    try {
      const d = await window.api["satis:dosyalar"]();
      setDosyalar(d);
      const son = d.filter((x) => x.durum === "ONAYLI" && x.tur !== "magaza").map((x) => x.donem).sort().at(-1);
      let bas: string | null = null;
      if (sure && son) { const t = new Date(Number(son.slice(0, 4)), Number(son.slice(5)) - Number(sure), 1); bas = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`; }
      setVeri(await window.api["satis:performans"](bas, null)); setHata("");
    } catch (e) { setHata(hataMesaji(e)); }
  }, [sure]);
  useEffect(() => { void yenile(); }, [yenile]);
  useVeriTazele(yenile);
  const bekleyen = dosyalar.filter((d) => d.durum === "BEKLİYOR").length, bos = veri && !veri.tumAylar.length;
  const araclar = (
    <div className="flex flex-wrap items-center gap-2">
      <Secim className="w-36" deger={olcu} degisti={(v) => v && setOlcu(v as Olcu)} secenekler={[{ deger: "basari", etiket: "Başarı (%)" }, { deger: "net", etiket: "Net satış (TL)" }, { deger: "kota", etiket: "Kota (TL)" }]} />
      <SureSecimi sure={sure} setSure={setSure} />
    </div>
  );
  return (
    <div className="flex h-full flex-col gap-3 p-5">
      <h1 className="flex items-center gap-2 text-lg font-semibold"><ChartLine className="size-5 text-primary" /> Satış Geçmişi</h1>
      <Tabs value={sekme} onValueChange={(v) => setSekme(v as Sekme)}>
        <TabsList>{([["kisi", "Kişiler"], ["magaza", "Mağazalar"], ["urun", "Ürün grupları"], ["dosya", bekleyen ? `Excel aktar (${bekleyen} onay bekliyor)` : "Excel aktar"]] as const).map(([k, a]) => <TabsTrigger key={k} value={k} data-satis-sekme={k}>{a}</TabsTrigger>)}</TabsList>
      </Tabs>
      {hata ? <Kart><Bos>{hata}</Bos></Kart> : sekme === "dosya" ? <ExcelAktar dosyalar={dosyalar} yaz={yaz} yenile={yenile} />
        : !veri ? <Kart><Bos>Yükleniyor…</Bos></Kart>
        : bos ? <Kart><Bos>Henüz satış yok. <button type="button" className="font-medium text-primary underline" onClick={() => setSekme("dosya")}>Excel aktar</button> sekmesinden aylık satış ve kişisel kota dosyalarını yükleyin.</Bos></Kart>
        : sekme === "kisi" ? <Kisiler veri={veri} olcu={olcu} araclar={araclar} ac={setKisi} /> : sekme === "urun" ? <Urunler bas={veri.aylar[0] ?? null} sure={sure} setSure={setSure} /> : <Magazalar veri={veri} olcu={olcu} araclar={araclar} yaz={yaz} yenile={yenile} />}
      {kisi && <KisiPenceresi kisi={kisi} kapat={() => setKisi(null)} />}
    </div>
  );
}

/** Ay sütunları: seçilen ölçünün aylık değeri. */
function aySutunlari<T extends { net: number[]; kota: number[] }>(aylar: string[], olcu: Olcu, basariNeti: (x: T) => number[]): Array<ColDef<T>> {
  return aylar.map((a, i): ColDef<T> => ({
    colId: a, headerName: kisaAy(a), headerTooltip: donemAdi(a), width: olcu === "basari" ? 82 : 112, type: "rightAligned",
    valueGetter: (p) => (!p.data ? null : olcu === "basari" ? oran(basariNeti(p.data)[i]!, p.data.kota[i]!) : (olcu === "net" ? p.data.net : p.data.kota)[i]! / 100 || null),
    valueFormatter: (p) => (olcu === "basari" ? yuzdeMetni(p.value) : p.value == null ? "–" : tam(Number(p.value) * 100)),
    cellClass: (p) => (olcu === "basari" ? renk(p.value) : p.value == null ? "text-muted-foreground" : ""),
    tooltipValueGetter: (p) => (p.data ? `${donemAdi(a)}: net satış ${tam(p.data.net[i]!)} TL, kota ${p.data.kota[i] ? `${tam(p.data.kota[i]!)} TL` : "yok"}` : undefined),
  }));
}
const tlSutunu = <T,>(colId: string, headerName: string, f: (x: T) => number, headerTooltip?: string): ColDef<T> => ({ colId, headerName, headerTooltip, width: 145, type: "rightAligned", valueGetter: (p) => (p.data ? f(p.data) / 100 : null), valueFormatter: (p) => tam(Number(p.value ?? 0) * 100) });

function Kisiler({ veri, olcu, araclar, ac }: { veri: SatisPerformansi; olcu: Olcu; araclar: React.ReactNode; ac: (k: SatisKisisi) => void }) {
  const [durum, setDurum] = useState<string | null>("calisan"), [magaza, setMagaza] = useState<string[]>([]);
  const satirlar = useMemo(() => veri.kisiler.filter((k) => (!magaza.length || magaza.includes(k.magaza)) && (!durum || (durum === "calisan" ? k.calisiyor : durum === "ayrilan" ? k.personelId !== null && !k.calisiyor : k.personelId === null))), [veri.kisiler, durum, magaza]);
  const magazalar = useMemo(() => [...new Set(veri.kisiler.map((k) => k.magaza))].sort((a, b) => a.localeCompare(b, "tr")), [veri.kisiler]);
  const kolonlar = useMemo<Array<ColDef<SatisKisisi>>>(() => [
    { colId: "ad", headerName: "Kişi", pinned: "left", width: 180, valueGetter: (p) => p.data?.ad, cellClass: "font-medium cursor-pointer" },
    { colId: "sicil", headerName: "Sicil", width: 85, valueGetter: (p) => p.data?.sicil },
    { colId: "magaza", headerName: "Son mağazası", width: 150, valueGetter: (p) => p.data?.magaza },
    { colId: "basari", headerName: "Başarı", headerTooltip: "Kotası olan ayların toplam net satışı ÷ toplam kotası", width: 90, type: "rightAligned", valueGetter: (p) => (p.data ? oran(topla(p.data.kotaliNet), topla(p.data.kota)) : null), valueFormatter: (p) => yuzdeMetni(p.value), cellClass: (p) => cn("font-semibold", renk(p.value)) },
    { colId: "tutan", headerName: "Tutturduğu ay", headerTooltip: "Kotasını tutturduğu ay ÷ kotası olan ay", width: 120, type: "rightAligned", valueGetter: (p) => p.data?.kota.filter((k, i) => k > 0 && p.data!.kotaliNet[i]! >= k).length ?? 0, valueFormatter: (p) => { const k = p.data?.kota.filter((x) => x > 0).length ?? 0; return k ? `${p.value} / ${k}` : "–"; } },
    tlSutunu<SatisKisisi>("ort", "Aylık ort. satış", (k) => topla(k.net) / Math.max(1, k.net.filter((x) => x !== 0).length), "Satışı olan ayların ortalaması"),
    tlSutunu<SatisKisisi>("net", "Toplam satış", (k) => topla(k.net)),
    ...aySutunlari<SatisKisisi>(veri.aylar, olcu, (k) => k.kotaliNet),
  ], [veri.aylar, olcu]);
  return (
    <VeriTablosu<SatisKisisi> baslik={`${satirlar.length} kişi`} aramaYerTutucu="Kişi, sicil, mağaza ara…" rowData={satirlar} columnDefs={kolonlar} defaultColDef={{ resizable: true, sortable: true }} getRowId={(p) => p.data.kisi} tooltipShowDelay={300}
      onCellClicked={(e) => { if (e.data) ac(e.data); }} overlayNoRowsTemplate="Bu süzgece uyan kişi yok"
      araclar={<div className="flex flex-wrap items-center gap-2">{araclar}<CokluSecim deger={magaza} degisti={setMagaza} bos="Tüm mağazalar" secenekler={magazalar.map((m) => ({ deger: m, etiket: m }))} /><Secim className="w-40" deger={durum} degisti={setDurum} bos="Herkes" secenekler={[{ deger: "calisan", etiket: "Çalışanlar" }, { deger: "ayrilan", etiket: "Ayrılanlar" }, { deger: "yok", etiket: "Kartı bulunamayan" }]} /></div>} />
  );
}

function Magazalar({ veri, olcu, araclar, yaz, yenile }: { veri: SatisPerformansi; olcu: Olcu; araclar: React.ReactNode; yaz: boolean; yenile: () => Promise<void> }) {
  const [birlestir, setBirlestir] = useState(false), [kaynak, setKaynak] = useState<string | null>(null), [hedef, setHedef] = useState<string | null>(null), [onay, setOnay] = useState(false);
  const kolonlar = useMemo<Array<ColDef<SatisMagazasi>>>(() => [
    { colId: "ad", headerName: "Mağaza", pinned: "left", width: 190, valueGetter: (p) => p.data?.ad, cellClass: "font-medium" },
    { colId: "satici", headerName: "Satıcı", headerTooltip: "Dönemde satışı olan kişi sayısı", width: 85, type: "rightAligned", valueGetter: (p) => p.data?.satici },
    { colId: "basari", headerName: "Başarı", headerTooltip: "Kotası bilinen ayların net satışı ÷ mağaza kotası", width: 90, type: "rightAligned", valueGetter: (p) => (p.data ? oran(topla(p.data.net.filter((_, i) => p.data!.kota[i]! > 0)), topla(p.data.kota)) : null), valueFormatter: (p) => yuzdeMetni(p.value), cellClass: (p) => cn("font-semibold", renk(p.value)) },
    tlSutunu<SatisMagazasi>("net", "Toplam satış", (m) => topla(m.net)),
    ...aySutunlari<SatisMagazasi>(veri.aylar, olcu, (m) => m.net),
  ], [veri.aylar, olcu]);
  const secenek = veri.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad })), ad = (id: string | null) => veri.magazalar.find((m) => String(m.id) === id)?.ad ?? "";
  return (
    <>
      <VeriTablosu<SatisMagazasi> baslik={`${veri.magazalar.length} mağaza`} aramaYerTutucu="Mağaza ara…" rowData={veri.magazalar} columnDefs={kolonlar} defaultColDef={{ resizable: true, sortable: true }} getRowId={(p) => String(p.data.id)} tooltipShowDelay={300}
        araclar={<div className="flex flex-wrap items-center gap-2">{araclar}{yaz && <Button size="sm" variant="outline" onClick={() => setBirlestir(!birlestir)}>Aynı mağazayı birleştir</Button>}</div>} />
      {birlestir && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-4 py-2.5 text-sm">
          <span>Aynı mağaza iki adla geldiyse:</span><Secim className="w-56" deger={kaynak} yerTutucu="Bu kayıt" degisti={setKaynak} secenekler={secenek} /><span>şununla birleşsin</span><Secim className="w-56" deger={hedef} yerTutucu="Kalacak ad" degisti={setHedef} secenekler={secenek} />
          <Button size="sm" disabled={!kaynak || !hedef || kaynak === hedef} onClick={() => setOnay(true)}>Birleştir</Button>
        </div>
      )}
      <Onay acik={onay} kapat={() => setOnay(false)} onayMetni="Birleştir" baslik={`${ad(kaynak)}, ${ad(hedef)} ile birleşsin mi?`} aciklama={`Satış ve kotaların hepsi ${ad(hedef)} altında toplanır. Sonraki dosyalarda da ikisi aynı mağaza sayılır. Bu ekrandan geri ayrılamaz.`}
        onayla={() => window.api["satis:magazaBirlestir"](Number(kaynak), Number(hedef)).then(() => { setKaynak(null); setHedef(null); setBirlestir(false); return yenile(); }).catch((e) => toast.error(hataMesaji(e)))} />
    </>
  );
}

function KisiPenceresi({ kisi, kapat }: { kisi: SatisKisisi; kapat: () => void }) {
  const [l, setL] = useState<SatisKisiAyi[] | null>(null), [ay, setAy] = useState<string | null>(null);
  useEffect(() => { window.api["satis:kisi"](kisi.kisi).then(setL).catch((e) => { toast.error(hataMesaji(e)); setL([]); }); }, [kisi.kisi]);
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader><DialogTitle>{kisi.ad}</DialogTitle><DialogDescription>{kisi.sicil ? `Sicil ${kisi.sicil}` : "Sicili yok"} · {kisi.personelId === null ? "personel kartı bulunamadı" : kisi.calisiyor ? "çalışıyor" : "ayrılmış"} · {ay ? `${donemAdi(ay)}, gün gün sattığı ürünler` : "bütün aylar, mağaza mağaza; gün gün görmek için aya tıklayın"}</DialogDescription></DialogHeader>
        <div className="max-h-[60vh] overflow-auto">
          {ay ? <Gunler kisi={kisi.kisi} donem={ay} geri={() => setAy(null)} /> : !l ? <Bos>Yükleniyor…</Bos> : (
            <Tablo basliklar={<><th className={thS}>Ay</th><th className={thS}>Mağaza</th><th className={thN}>Satış (TL)</th><th className={thN}>İade (TL)</th><th className={thN}>Net (TL)</th><th className={thN}>Kota (TL)</th><th className={thN}>Başarı</th><th className={thN}>Ürün</th><th className={thN}>Belge</th></>}>
              {l.map((x) => { const b = x.basari === null ? null : Number(x.basari); return (
                <tr key={`${x.donem}${x.magaza}`}><td className={tdS}>{x.belge || x.urun || x.netKurus ? <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => setAy(x.donem)}>{donemAdi(x.donem)}</button> : donemAdi(x.donem)}</td><td className={tdS}>{x.magaza}</td><td className={tdN}>{tam(x.satisKurus)}</td><td className={tdN}>{tam(x.iadeKurus)}</td><td className={cn(tdN, "font-medium")}>{tam(x.netKurus)}</td><td className={tdN}>{x.kotaKurus ? tam(x.kotaKurus) : "–"}</td><td className={cn(tdN, "font-semibold", renk(b))}>{yuzdeMetni(b)}</td><td className={tdN}>{x.urun}</td><td className={tdN}>{x.belge}</td></tr>); })}
            </Tablo>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const grupAdi = (g: { grup: string; cinsiyet: string }) => [g.grup || "Grubu yazılmamış", g.cinsiyet].filter(Boolean).join(" · ");

/** Kişinin bir ayı: her gün hangi üründen ne sattı. */
function Gunler({ kisi, donem, geri }: { kisi: string; donem: string; geri: () => void }) {
  const [l, setL] = useState<SatisGunUrunu[] | null>(null);
  useEffect(() => { window.api["satis:kisiGunleri"](kisi, donem).then(setL).catch((e) => { toast.error(hataMesaji(e)); setL([]); }); }, [kisi, donem]);
  const gunler = useMemo(() => { const m = new Map<string, SatisGunUrunu[]>(); for (const x of l ?? []) m.set(x.tarih, [...(m.get(x.tarih) ?? []), x]); return [...m]; }, [l]);
  return (
    <div className="flex flex-col gap-2">
      <Button size="sm" variant="outline" className="self-start" onClick={geri}>Bütün aylar</Button>
      {!l ? <Bos>Yükleniyor…</Bos> : !l.length ? <Bos>Bu ay için ürün ayrıntısı yok.</Bos> : (
        <Tablo basliklar={<><th className={thS}>Gün</th><th className={thS}>Mağaza</th><th className={thS}>Ürün</th><th className={thN}>Adet</th><th className={thN}>İade (TL)</th><th className={thN}>Net (TL)</th></>}>
          {gunler.flatMap(([gun, satirlar]) => [
            <tr key={gun} className="bg-muted/50 font-medium"><td className={tdS} colSpan={3}>{new Date(`${gun}T00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" })}</td><td className={tdN}>{topla(satirlar.map((x) => x.adet))}</td><td className={tdN}>{tam(topla(satirlar.map((x) => x.iadeKurus)))}</td><td className={tdN}>{tam(topla(satirlar.map((x) => x.netKurus)))}</td></tr>,
            ...satirlar.map((x, i) => <tr key={`${gun}${i}`}><td className={tdS} /><td className={tdS}>{x.magaza}</td><td className={tdS}>{grupAdi(x)}{x.urun && <span className="text-muted-foreground"> · {x.urun}</span>}</td><td className={tdN}>{x.adet}</td><td className={tdN}>{x.iadeKurus ? tam(x.iadeKurus) : "–"}</td><td className={tdN}>{tam(x.netKurus)}</td></tr>),
          ])}
        </Tablo>)}
    </div>
  );
}

function Urunler({ bas, sure, setSure }: { bas: string | null; sure: string | null; setSure: (s: string | null) => void }) {
  const [veri, setVeri] = useState<SatisUrunOzeti | null>(null), [olcu, setOlcu] = useState<"net" | "adet">("net");
  useEffect(() => { window.api["satis:urunler"](bas, null).then(setVeri).catch((e) => { toast.error(hataMesaji(e)); setVeri({ aylar: [], gruplar: [] }); }); }, [bas]);
  useVeriTazele(() => window.api["satis:urunler"](bas, null).then(setVeri));
  const kolonlar = useMemo<Array<ColDef<SatisUrunGrubu>>>(() => [
    { colId: "grup", headerName: "Ürün grubu", pinned: "left", width: 200, valueGetter: (p) => p.data?.grup || "Grubu yazılmamış", cellClass: "font-medium" },
    { colId: "cinsiyet", headerName: "Cinsiyet", width: 110, valueGetter: (p) => p.data?.cinsiyet || "–" },
    { colId: "adet", headerName: "Toplam adet", headerTooltip: "Satış eksi iade", width: 120, type: "rightAligned", valueGetter: (p) => topla(p.data?.adet ?? []), valueFormatter: (p) => tam(Number(p.value) * 100) },
    tlSutunu<SatisUrunGrubu>("net", "Toplam satış", (g) => topla(g.net)),
    ...(veri?.aylar ?? []).map((a, i): ColDef<SatisUrunGrubu> => ({ colId: a, headerName: kisaAy(a), headerTooltip: donemAdi(a), width: 112, type: "rightAligned", valueGetter: (p) => (!p.data ? null : olcu === "net" ? p.data.net[i]! / 100 : p.data.adet[i]!) || null, valueFormatter: (p) => (p.value == null ? "–" : tam(Number(p.value) * 100)) })),
  ], [veri, olcu]);
  if (!veri) return <Kart><Bos>Yükleniyor…</Bos></Kart>;
  return (
    <VeriTablosu<SatisUrunGrubu> baslik={`${veri.gruplar.length} ürün grubu`} aramaYerTutucu="Ürün grubu ara…" rowData={veri.gruplar} columnDefs={kolonlar} defaultColDef={{ resizable: true, sortable: true }} getRowId={(p) => `${p.data.grup}|${p.data.cinsiyet}`} tooltipShowDelay={300} overlayNoRowsTemplate="Bu aylarda ürün ayrıntısı yok"
      araclar={<div className="flex flex-wrap items-center gap-2"><Secim className="w-36" deger={olcu} degisti={(v) => v && setOlcu(v as "net" | "adet")} secenekler={[{ deger: "net", etiket: "Net satış (TL)" }, { deger: "adet", etiket: "Adet" }]} /><SureSecimi sure={sure} setSure={setSure} /></div>} />
  );
}

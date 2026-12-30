/**
 * Mesai Hesabı: puantajdan ayın artı / eksi saati, Excel sonucu, çarpan ayarları, eksi saat deposu ve onayla bordroya.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Building2, Check, Timer, ChevronLeft, ChevronRight, FileClock, FileSpreadsheet, Lock, LockOpen, SlidersHorizontal, Undo2, User, X } from "lucide-react";
import { dkMetni } from "@bordro/db/puantaj-hesap";
import type { Firma, MesaiAyi, MesaiKurallari, MesaiSatiri } from "../../../shared/api";
import { FirmaSecimPenceresi } from "@/components/FirmaSecimPenceresi";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji, tl } from "@/lib/bicim";
import { ISLEM_KOLONU, ORTA_KOLON } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { firmalardan, firmayla, topla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useSaltOkunur } from "../uygulama";
import { ExcelYukle } from "./mesai/ExcelYukle";
import { OzelKuralPenceresi, ozelKuralMetni } from "./mesai/OzelKuralPenceresi";
import { OnayPenceresi } from "./mesai/OnayPenceresi";
import { useVeriTazele } from "@/lib/tazele";
import { PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { PBaslik, PBos, PSatir, PUyari } from "@/components/PanelOge";

const AY_ADI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const BICIM = { "ÜCRET": "Ücret", "İZİN": "İzin", ALMAZ: "Almaz", "ÖZEL": "Özel" } as const;
const donemAdi = (d: string) => `${AY_ADI[Number(d.slice(5)) - 1]} ${d.slice(0, 4)}`;
const saat = (dk: number) => (dk ? dkMetni(dk) : "");
const kurusMetni = (k: number) => tl((k / 100).toFixed(2));
const carpanMetni = (yuzde: number) => (yuzde / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");

function sonBitenDonem(bugun = new Date()): string {
  const y = bugun.getMonth() === 0 ? bugun.getFullYear() - 1 : bugun.getFullYear();
  const a = bugun.getMonth() === 0 ? 12 : bugun.getMonth();
  return `${y}-${String(a).padStart(2, "0")}`;
}

const varsayilan: ColDef = { sortable: true, resizable: true, filter: false };

function MahsupPenceresi({ satir, kapat, kaydet }: { satir: MesaiSatiri; kapat: () => void; kaydet: (dk: number) => Promise<void> }) {
  const enCok = Math.max(0, Math.min(satir.mesaiDk, satir.bakiyeDk + satir.mahsupDk));
  const [metin, setMetin] = useState(dkMetni(satir.mahsupDk || enCok));
  const gonder = async () => {
    const m = /^(\d{1,3})(?::([0-5]\d))?$/.exec(metin.trim());
    if (!m) return void toast.error("Saati saat:dakika olarak girin (ör. 4:30)");
    await kaydet(Number(m[1]) * 60 + Number(m[2] ?? 0));
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-sm" data-mesai-mahsup>
        <DialogHeader>
          <DialogTitle>{satir.ad} · mahsup</DialogTitle>
          <DialogDescription>
            Bu ay artı {dkMetni(Math.max(0, satir.mesaiDk))}, depodaki eksi {dkMetni(satir.bakiyeDk + satir.mahsupDk)}. En çok {dkMetni(enCok)} düşülebilir.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1">
          <Label htmlFor="mahsup" className="text-xs">Ödenecek saatten düşülecek (0 = geri al)</Label>
          <Input id="mahsup" className="h-8" value={metin} onChange={(e) => setMetin(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={() => void gonder()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CarpanPenceresi({ kurallar, kapat, kaydet }: { kurallar: MesaiKurallari; kapat: () => void; kaydet: (k: MesaiKurallari) => Promise<void> }) {
  const [fazla, setFazla] = useState(carpanMetni(kurallar.fazlaSaatYuzde));
  const [tatil, setTatil] = useState(carpanMetni(kurallar.resmiTatilYuzde));
  const [otomatik, setOtomatik] = useState(kurallar.tatilOtomatik ?? false);
  const coz = (s: string) => {
    const n = Number(s.trim().replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : -1;
  };
  const gonder = async () => {
    const fazlaSaatYuzde = coz(fazla);
    const resmiTatilYuzde = coz(tatil);
    if (fazlaSaatYuzde < 1 || fazlaSaatYuzde > 500 || resmiTatilYuzde < 1 || resmiTatilYuzde > 500) {
      return void toast.error("Çarpan 0,01 ile 5,00 arasında olmalı (ör. 1,5 ve 1,0)");
    }
    await kaydet({ fazlaSaatYuzde, resmiTatilYuzde, tatilOtomatik: otomatik });
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Mesai çarpanları</DialogTitle>
          <DialogDescription>Tüm firmalar için geçerli. Değişiklik tutar önerisini günceller; onaylı bordroyu değiştirmez.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <Label htmlFor="fazla-carpan" className="text-xs">Fazla saat çarpanı</Label>
            <Input id="fazla-carpan" className="h-8" value={fazla} onChange={(e) => setFazla(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="tatil-carpan" className="text-xs">Resmi tatil çarpanı</Label>
            <Input id="tatil-carpan" className="h-8" value={tatil} onChange={(e) => setTatil(e.target.value)} />
          </div>
        </div>
        <label className="flex items-start gap-2 text-xs">
          <Checkbox className="mt-0.5" checked={otomatik} onCheckedChange={(v) => setOtomatik(v === true)} />
          <span>Resmi tatil saatini PDKS'den al
            <span className="block text-muted-foreground">Tatil günü çalışılan saat günlük norma kadar tatil saati sayılır; normu aşan kısım fazla saattir. Kapalıyken yalnız Excel'den gelir.</span>
          </span>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={() => void gonder()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** kilitli: bordro kilitli ya da mesai ayı kapalı (yazma yok); kapali: yalnız mesai ayı kapanışı */
type Satir = MesaiSatiri & FirmaBilgisi & { kilitli: boolean; kapali: boolean };
type Ay = Omit<MesaiAyi, "satirlar"> & { satirlar: Satir[]; kilitliFirmalar: string[]; kapaliFirmalar: string[] };
const satirYeri = (s: Satir) => ({ sgk: s.subeAd, kadro: s.lokasyon ?? s.kartLokasyonAd });

export default function Mesai() {
  const panel = useSagPanel("mesai", "ozet", false, true);
  const [odak, setOdak] = useState<string | null>(null);
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git, personelAc } = useCalisma();
  const hedefler = useHedefFirmalar();
  const istekNo = useRef(0);
  const [donemler, setDonemler] = useState<string[] | null>(null);
  const [donem, setDonem] = useState<string | null>(null);
  const [veri, setVeri] = useState<Ay | null>(null);
  const [ara, setAra] = useState("");
  const [mahsup, setMahsup] = useState<Satir | null>(null);
  const [depoOnayi, setDepoOnayi] = useState(false);
  const [excelAcik, setExcelAcik] = useState(false);
  const [onayAcik, setOnayAcik] = useState(false);
  const [carpanAcik, setCarpanAcik] = useState(false);
  const [ozel, setOzel] = useState<Satir | null>(null);
  const acabilir = islemIzni("mesai.geriAl");
  const [kapanisSor, setKapanisSor] = useState(false);
  // Tüm firmalar'da tek firmaya yazan işlemler (Excel yükleme, bordroya onay) firmayı işlemin içinde sorar
  const [islemFirma, setIslemFirma] = useState<Firma | null>(null);
  const [firmaSorulan, setFirmaSorulan] = useState<"excel" | "onay" | null>(null);
  const etkinFirma = firma ?? islemFirma;
  const etkinKilitli = !etkinFirma ? false : [...(veri?.kilitliFirmalar ?? []), ...(veri?.kapaliFirmalar ?? [])].includes(etkinFirma.kod);

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const no = ++istekNo.current;
    const kayitli = [...new Set((await firmalardan(hedefler, (f) => window.api["mesai:donemler"](f))).flatMap((x) => x.veri))].sort();
    if (no !== istekNo.current) return;
    const l = [...new Set([...kayitli, sonBitenDonem()])].sort();
    setDonemler(l);
    const d = donem && l.includes(donem) ? donem : (kayitli.at(-1) ?? l.at(-1)!);
    if (d !== donem) return setDonem(d);
    const aylar = await firmalardan(hedefler, (f) => window.api["mesai:ay"](f, Number(d.slice(0, 4)), Number(d.slice(5))));
    if (no !== istekNo.current) return;
    setVeri({
      ...aylar[0]!.veri,
      bordroKilitli: aylar.every((x) => x.veri.bordroKilitli),
      kilitliFirmalar: aylar.filter((x) => x.veri.bordroKilitli).map((x) => x.firma.kod),
      kapaliFirmalar: aylar.filter((x) => x.veri.kapanis).map((x) => x.firma.kod),
      excelAdet: topla(aylar, (x) => x.veri.excelAdet),
      satirlar: aylar.flatMap((x) => firmayla(x.firma, x.veri.satirlar).map((s) => ({ ...s, kilitli: x.veri.bordroKilitli || !!x.veri.kapanis, kapali: !!x.veri.kapanis }))),
    });
  }, [hedefler, donem]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);
  useEffect(() => { setMahsup(null); setOzel(null); setKapanisSor(false); setExcelAcik(false); setOnayAcik(false); setIslemFirma(null); setFirmaSorulan(null); }, [firma]);

  const yer = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(satirYeri), [veri]), "w-full");
  const satirlar = useMemo(() => (veri?.satirlar ?? []).filter((s) => yer.gecer(satirYeri(s))), [veri, yer.gecer]);
  const toplamTutar = satirlar.reduce((t, s) => t + s.tutarKurus, 0);
  const toplamDk = satirlar.reduce((t, s) => t + s.odenecekDk + s.tatilDk, 0);
  const onaylilar = satirlar.filter((s) => s.onay !== null);
  const onayliTutar = onaylilar.reduce((t, s) => t + s.onay!.tutarKurus, 0);
  const degisenSayisi = onaylilar.filter((s) => s.onay!.degisti).length;

  const tumu = veri?.satirlar ?? [];
  const yazilacak = tumu.filter((s) => !s.kapali && s.personelId !== null && !s.eksikBasim && s.eksiDk !== s.depoEksiDk);
  const atlanacak = tumu.filter((s) => !s.kapali && s.personelId !== null && s.eksikBasim > 0 && s.eksiDk !== s.depoEksiDk).length;
  const bekleyenKirpma = tumu.reduce((t, s) => t + s.bekleyenKirpma, 0);
  const eksikBasimli = tumu.filter((s) => s.eksikBasim > 0).length;
  const onaylanabilir = tumu.some((s) => !s.kilitli && s.personelId !== null && !s.uyarilar.includes("Bu ayın bordrosunda yok") && (s.tutarKurus > 0 || s.onay !== null));

  const calistir = useCallback(async (is: () => Promise<void>) => {
    try {
      await is();
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [yukle]);

  const hepsiKapali = !!veri && hedefler.length > 0 && veri.kapaliFirmalar.length === hedefler.length;
  const bordroKilitli = veri?.bordroKilitli ?? false;
  const kilitli = bordroKilitli || hepsiKapali;
  // Kapatmadan önce gösterilir; kapatmayı engellemez
  const onaysiz = tumu.filter((s) => !s.kapali && s.personelId !== null && s.tutarKurus > 0 && !s.onay).length;
  const degisen = tumu.filter((s) => !s.kapali && s.onay?.degisti).length;
  const kolonlar = useMemo<ColDef<Satir>[]>(() => {
    const sure = (headerName: string, field: keyof MesaiSatiri, ek: ColDef<Satir> = {}): ColDef<Satir> => ({
      headerName, field, width: 84, type: "rightAligned", cellClass: "tabular ag-right-aligned-cell", valueFormatter: (p) => saat(p.value as number), ...ek,
    });
    return [
      ...(firma ? [] : [{ headerName: "Firma", field: "firmaKod", width: 84, pinned: "left", ...LISTE_SUZGEC } satisfies ColDef<Satir>]),
      { headerName: "Sicil", field: "sicil", width: 66, pinned: "left", ...ORTA_KOLON },
      { headerName: "Ad soyad", field: "ad", width: 150, pinned: "left" },
      {
        headerName: "Kaynak", field: "kaynak", width: 90, ...LISTE_SUZGEC,
        cellRenderer: (p: { data: Satir }) => {
          const s = p.data;
          if (s.kaynak !== "EXCEL") return <span className="text-xs text-muted-foreground">PDKS</span>;
          return (
            <div className="flex items-center gap-1">
              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-300">Excel</span>
              {!saltOkunur && !s.kilitli && s.personelId !== null && (
                <button
                  type="button" title="Excel sonucunu kaldır (PDKS'ye dön)" className="text-muted-foreground hover:text-destructive"
                  onClick={() => void calistir(async () => {
                    await window.api["mesai:excelSil"](s.firmaId, veri!.yil, veri!.ay, [s.personelId!]);
                    toast.success("Excel kaydı kaldırıldı");
                  })}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          );
        },
      },
      sure("ÇS", "csDk", { width: 68 }),
      sure("Norm", "normDk", { width: 68 }),
      sure("Mola", "molaDk", { width: 62 }),
      sure("Mesai", "mesaiDk", {
        width: 80,
        valueFormatter: (p) => ((p.value as number) > 0 ? `+${dkMetni(p.value as number)}` : dkMetni(p.value as number)),
        cellClass: (p) => cn("tabular ag-right-aligned-cell font-semibold",
          (p.value as number) > 0 ? "text-emerald-700 dark:text-emerald-400" : (p.value as number) < 0 ? "text-red-700 dark:text-red-400" : ""),
      }),
      sure("Mahsup", "mahsupDk", { width: 76 }),
      sure("Ödenecek", "odenecekDk", { width: 88 }),
      sure("Tatil", "tatilDk", { width: 68 }),
      { headerName: "Net maaş", width: 106, type: "rightAligned", cellClass: "tabular ag-right-aligned-cell", valueGetter: (p) => p.data!.netAylikKurus, valueFormatter: (p) => (p.value == null ? "" : kurusMetni(p.value as number)) },
      { headerName: "ÇG", field: "cg", width: 58, type: "rightAligned", cellClass: "tabular ag-right-aligned-cell" },
      { headerName: "Lokasyon", colId: "lokasyon", width: 136, ...LISTE_SUZGEC, valueGetter: (p) => p.data!.lokasyon ?? p.data!.kartLokasyonAd ?? "" },
      { headerName: "SGK şube", field: "subeAd", width: 125, ...LISTE_SUZGEC },
      { headerName: "Biçim", width: 86, ...LISTE_SUZGEC, valueGetter: (p) => (p.data!.bicim ? BICIM[p.data!.bicim] : "") },
      { headerName: "Tutar (net)", field: "tutarKurus", width: 104, pinned: "right", type: "rightAligned", cellClass: "tabular ag-right-aligned-cell font-semibold", valueFormatter: (p) => (p.value ? kurusMetni(p.value as number) : "") },
      { headerName: "Bordro", field: "bordroTutarKurus", width: 96, pinned: "right", type: "rightAligned", cellClass: "tabular ag-right-aligned-cell", valueFormatter: (p) => (p.value ? kurusMetni(p.value as number) : "") },
      {
        headerName: "Durum", width: 118, pinned: "right", sortable: false,
        cellRenderer: (p: { data: Satir }) => {
          const s = p.data;
          if (!s.onay) return null;
          return (
            <div className="flex items-center gap-1" title={s.onay.degisti ? `Onaylanan: ${kurusMetni(s.onay.tutarKurus)} (${s.onay.kullanici})` : `${s.onay.kullanici} · ${s.onay.zaman.slice(0, 16)}`}>
              <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold",
                s.onay.degisti ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300")}>
                {s.onay.degisti ? "Değişti" : "Onaylı"}
              </span>
              {!saltOkunur && !s.kilitli && s.personelId !== null && (
                <button
                  type="button" title="Onayı ve bordrodaki FAZLA MESAİ tutarını geri al" className="text-muted-foreground hover:text-destructive"
                  onClick={() => void calistir(async () => {
                    await window.api["mesai:onayGeriAl"](s.firmaId, veri!.yil, veri!.ay, [s.personelId!]);
                    toast.success("Onay geri alındı");
                  })}
                >
                  <Undo2 className="size-3.5" />
                </button>
              )}
            </div>
          );
        },
      },
      sure("Depo", "bakiyeDk", { width: 68, pinned: "right", valueFormatter: (p) => ((p.value as number) ? `-${dkMetni(p.value as number)}` : "") }),
      {
        headerName: "", colId: "mahsup", width: 88, ...ISLEM_KOLONU,
        cellRenderer: (p: { data: Satir }) => {
          const s = p.data;
          if (saltOkunur || s.kapali || s.bicim !== "ÜCRET" || s.kaynak === "EXCEL" || !(s.mahsupDk > 0 || (s.mesaiDk > 0 && s.bakiyeDk > 0))) return null;
          return <Button size="sm" variant="outline" className="h-6 px-2" onClick={() => setMahsup(s)}>Mahsup</Button>;
        },
      },
      {
        headerName: "Not", flex: 1, minWidth: 220,
        valueGetter: (p) => {
          const s = p.data!;
          return [
            ...s.uyarilar,
            s.eksikBasim ? `${s.eksikBasim} eksik basım` : "",
            s.bekleyenKirpma ? `${s.bekleyenKirpma} gün kırpma bekliyor` : "",
            s.htDk ? `hafta tatili ${dkMetni(s.htDk)} hesap dışı` : "",
            s.kaynak === "PDKS" && s.bicim === "İZİN" && s.mesaiDk > 0 ? "izin olarak (ödenmez)" : "",
            s.bicim === "ÖZEL" ? (s.ozelKural ? `özel: ${ozelKuralMetni(s.ozelKural)}` : "özel hesap kuralı girilmedi (tutar 0)") : "",
            s.excelTutarMi ? "Excel net tutar" : "",
            s.onay?.degisti ? `onaylanan ${kurusMetni(s.onay.tutarKurus)} → değişti` : "",
          ].filter(Boolean).join(" · ");
        },
        tooltipValueGetter: (p) => p.value as string,
      },
    ];
  }, [saltOkunur, calistir, firma, veri]);

  const depoyaYaz = () => calistir(async () => {
    // Her firmanın deposu kendi firmasına yazılır
    let yazilan = 0, atlanan = 0;
    for (const f of hedefler) { if (veri!.kapaliFirmalar.includes(f.kod)) continue; const r = await window.api["mesai:depoyaYaz"](f.id, veri!.yil, veri!.ay); yazilan += r.yazilan; atlanan += r.atlanan; }
    toast.success(`${yazilan} kişinin deposu güncellendi${atlanan ? `, ${atlanan} kişi eksik basım yüzünden atlandı` : ""}`);
  });

  if (!firmalar.length) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Önce bir firma ekleyin.</div>;
  }
  const sira = donem && donemler ? donemler.indexOf(donem) : -1;
  const icerik = (
    <div className="flex h-full min-h-0 flex-col gap-3 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="icon" variant="outline" className="size-8" title="Önceki ay" disabled={sira <= 0} onClick={() => setDonem(donemler![sira - 1]!)}><ChevronLeft /></Button>
        <div className="w-40">
          <Secim deger={donem} degisti={(v) => v && setDonem(v)} secenekler={(donemler ?? []).map((d) => ({ deger: d, etiket: donemAdi(d) }))} />
        </div>
        <Button size="icon" variant="outline" className="size-8" title="Sonraki ay" disabled={!donemler || sira >= donemler.length - 1} onClick={() => setDonem(donemler![sira + 1]!)}><ChevronRight /></Button>
        <div className="flex w-52 items-center gap-1.5">
          <Building2 className="size-4 shrink-0 text-muted-foreground" />
          {yer.secici}
        </div>
        <AramaIkonu yerTutucu="Ad, sicil, lokasyon ara…" deger={ara} degisti={setAra} />
        <div className="flex-1" />
        <Button size="sm" variant="outline" disabled={saltOkunur || !veri} onClick={() => setCarpanAcik(true)}>
          <SlidersHorizontal /> Çarpanlar
        </Button>
        <Button size="sm" variant="outline" disabled={saltOkunur || !veri?.bitti || kilitli} onClick={() => (firma ? setExcelAcik(true) : setFirmaSorulan("excel"))}>
          <FileSpreadsheet /> Excel'den işle{veri?.excelAdet ? ` (${veri.excelAdet})` : ""}
        </Button>
        <Button size="sm" variant="outline" disabled={saltOkunur || yazilacak.length === 0} onClick={() => setDepoOnayi(true)}>
          Eksileri depoya yaz ({yazilacak.length})
        </Button>
        <Button size="sm" variant="outline" disabled={saltOkunur || !veri?.bitti || (hepsiKapali && !acabilir)} title={hepsiKapali && !acabilir ? "Ayı yeniden açma izniniz yok" : undefined} onClick={() => setKapanisSor(true)} data-mesai-kapanis>
          {hepsiKapali ? <><LockOpen /> Ayı yeniden aç</> : <><Lock /> Ayı kapat</>}
        </Button>
        <Button size="sm" disabled={saltOkunur || !veri?.bitti || kilitli || !onaylanabilir} onClick={() => (firma ? setOnayAcik(true) : setFirmaSorulan("onay"))}>
          <Check /> Onayla → bordroya
        </Button>
      </div>

      {veri && !veri.bitti && <p className="text-sm text-muted-foreground">Ay bitmedi; mesai ay sonunda hesaplanır.</p>}
      {veri?.bitti && !tumu.length && (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>Bu ayda PDKS ya da Excel mesai verisi yok.</span>
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => git("pdks")}><FileClock /> PDKS İçe Aktar</Button>
        </div>
      )}
      {veri?.bitti && tumu.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {satirlar.length} kişi · ödenecek {dkMetni(toplamDk)} saat, {kurusMetni(toplamTutar)} net
          {" "}(fazla ×{carpanMetni(veri.kurallar.fazlaSaatYuzde)}, tatil ×{carpanMetni(veri.kurallar.resmiTatilYuzde)}).
          {onaylilar.length > 0 && <span className="text-emerald-700 dark:text-emerald-400"> {onaylilar.length} kişi onaylı ({kurusMetni(onayliTutar)}).</span>}
          {degisenSayisi > 0 && <span className="text-amber-700 dark:text-amber-400"> {degisenSayisi} kişide onaydan sonra değişiklik var.</span>}
          {hepsiKapali && <span> Mesai ayı kapalı{veri.kapanis && firma ? ` (${veri.kapanis.kullanici}, ${veri.kapanis.zaman.slice(0, 16)})` : ""}; değişiklik yapılamaz.</span>}
          {!hepsiKapali && veri.kapaliFirmalar.length > 0 && <span> Mesai ayı kapalı: {veri.kapaliFirmalar.join(", ")}.</span>}
          {bordroKilitli && <span className="text-red-700 dark:text-red-400"> Bordro kilitli; onay ve Excel düzenlemesi kapalı.</span>}
          {!firma && !bordroKilitli && veri.kilitliFirmalar.length > 0 && <span className="text-red-700 dark:text-red-400"> Bordrosu kilitli: {veri.kilitliFirmalar.join(", ")}.</span>}
          {bekleyenKirpma > 0 && <span className="text-amber-700 dark:text-amber-400"> {bekleyenKirpma} gün kırpma onayı bekliyor.</span>}
          {eksikBasimli > 0 && <span className="text-amber-700 dark:text-amber-400"> {eksikBasimli} kişide eksik basım var.</span>}
        </p>
      )}

      <VeriTablosu<Satir>
        baslik={`Mesai Hesabı — ${donem ? donemAdi(donem) : ""}`}
        altBaslik={firma?.kod ?? "Tüm firmalar"}
        arama={ara}
        aramaDegisti={setAra}
        aramaGizle
        aramaYerTutucu="Ad, sicil, lokasyon ara…"
        kapsayiciOzellik={{ "data-mesai": "" }}
        rowData={satirlar}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => p.data.anahtar}
        tooltipShowDelay={300}
        onCellClicked={(e) => { if (e.data && !e.node.rowPinned) { setOdak(e.data.anahtar); panel.satirdan(); } }}
        overlayNoRowsTemplate={veri?.bitti ? "Kayıt yok" : " "}
        satirMenusu={({ satir }) => [
          ...(!saltOkunur && !satir.kapali && satir.bicim === "ÜCRET" && satir.kaynak !== "EXCEL" && (satir.mahsupDk > 0 || (satir.mesaiDk > 0 && satir.bakiyeDk > 0)) ? [{
            etiket: "Mahsup",
            ikon: SlidersHorizontal,
            onClick: () => setMahsup(satir),
          }] : []),
          ...(!saltOkunur && !satir.kilitli && satir.kaynak === "EXCEL" && satir.personelId !== null ? [{
            etiket: "Excel kaydını kaldır (PDKS'ye dön)",
            ikon: X,
            onClick: () => void calistir(async () => {
              await window.api["mesai:excelSil"](satir.firmaId, veri!.yil, veri!.ay, [satir.personelId!]);
              toast.success("Excel kaydı kaldırıldı");
            }),
          }] : []),
          ...(!saltOkunur && !satir.kilitli && satir.onay && satir.personelId !== null ? [{
            etiket: "Onayı geri al",
            ikon: Undo2,
            onClick: () => void calistir(async () => {
              await window.api["mesai:onayGeriAl"](satir.firmaId, veri!.yil, veri!.ay, [satir.personelId!]);
              toast.success("Onay geri alındı");
            }),
          }] : []),
          ...(!saltOkunur && islemIzni("alan.ucret.degistir") && satir.bicim === "ÖZEL" && satir.personelId !== null ? [{
            etiket: "Kişiye özel hesap…",
            ikon: SlidersHorizontal,
            onClick: () => setOzel(satir),
          }] : []),
          ...(satir.personelId !== null ? [{
            etiket: "Personel kartını aç",
            ikon: User,
            onClick: () => personelAc(satir.personelId!),
          }] : []),
        ]}
      />

      {mahsup && veri && (
        <MahsupPenceresi satir={mahsup} kapat={() => setMahsup(null)} kaydet={(dk) => calistir(async () => {
          await window.api["mesai:mahsup"](mahsup.firmaId, mahsup.personelId!, veri.yil, veri.ay, dk);
          setMahsup(null);
        })} />
      )}
      {carpanAcik && veri && (
        <CarpanPenceresi kurallar={veri.kurallar} kapat={() => setCarpanAcik(false)} kaydet={(k) => calistir(async () => {
          await window.api["mesai:kurallarKaydet"](k);
          toast.success("Mesai çarpanları kaydedildi");
          setCarpanAcik(false);
        })} />
      )}
      {ozel && veri && (
        <OzelKuralPenceresi satir={ozel} donem={donem!} kapat={() => setOzel(null)} islem={(is, ileti) => calistir(async () => { await is(); toast.success(ileti); setOzel(null); })} />
      )}
      {kapanisSor && veri && (
        <Dialog open onOpenChange={(a) => !a && setKapanisSor(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{hepsiKapali ? "Mesai ayını yeniden aç" : "Mesai ayını kapat"}</DialogTitle>
              <DialogDescription>
                {donemAdi(donem!)} · {firma?.kod ?? (hepsiKapali ? "tüm firmalar" : hedefler.filter((f) => !veri.kapaliFirmalar.includes(f.kod)).map((f) => f.kod).join(", "))}.{" "}
                {hepsiKapali ? "Açılınca Excel, onay, depo ve mahsup yeniden değiştirilebilir." : "Kapalı ayda Excel, onay, depo ve mahsup değiştirilemez; bordro etkilenmez. "}{!hepsiKapali && (acabilir ? "Ay sonradan yeniden açılabilir." : "Yeniden açma izniniz yok; açmak için yetkili birine gerekir.")}
              </DialogDescription>
            </DialogHeader>
            {!hepsiKapali && (onaysiz > 0 || degisen > 0 || yazilacak.length > 0) && (
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-amber-700 dark:text-amber-400">
                {onaysiz > 0 && <li>{onaysiz} kişinin mesai tutarı bordroya onaylanmadı.</li>}
                {degisen > 0 && <li>{degisen} kişide onaydan sonra değişiklik var.</li>}
                {yazilacak.length > 0 && <li>{yazilacak.length} kişinin eksi saati depoya yazılmadı.</li>}
              </ul>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setKapanisSor(false)}>Vazgeç</Button>
              <Button onClick={() => { setKapanisSor(false); void calistir(async () => {
                for (const f of hedefler) if (hepsiKapali || !veri.kapaliFirmalar.includes(f.kod)) await window.api[hepsiKapali ? "mesai:ac" : "mesai:kapat"](f.id, veri.yil, veri.ay);
                toast.success(hepsiKapali ? "Mesai ayı açıldı" : "Mesai ayı kapatıldı");
              }); }}>{hepsiKapali ? "Yeniden aç" : "Kapat"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {firmaSorulan && (
        <FirmaSecimPenceresi firmalar={firmalar.filter((f) => !tumu.some((s) => s.firmaId === f.id && s.kilitli))} aciklama="Bu işlem tek firmaya yazılır. Bordrosu kilitli ya da mesai ayı kapalı firmalar listelenmez." baslik={firmaSorulan === "excel" ? "Mesai Excel'i hangi firma için?" : "Hangi firmanın mesaisi bordroya işlensin?"}
          kapat={() => setFirmaSorulan(null)}
          sec={(f) => { setIslemFirma(f); if (firmaSorulan === "excel") setExcelAcik(true); else setOnayAcik(true); setFirmaSorulan(null); }} />
      )}
      {etkinFirma && excelAcik && veri && (
        <ExcelYukle
          firmaId={etkinFirma.id} yil={veri.yil} ay={veri.ay} donemEtiketi={donemAdi(donem!)}
          excelAdet={veri.excelAdet} saltOkunur={saltOkunur} kilitli={etkinKilitli}
          kapat={() => { setExcelAcik(false); setIslemFirma(null); }} yuklendi={yukle}
        />
      )}
      {etkinFirma && onayAcik && veri && (
        <OnayPenceresi
          firmaId={etkinFirma.id} yil={veri.yil} ay={veri.ay} donemEtiketi={donemAdi(donem!)}
          satirlar={firma ? satirlar : satirlar.filter((x) => (x as Partial<FirmaBilgisi>).firmaId === etkinFirma.id)} kapat={() => { setOnayAcik(false); setIslemFirma(null); }} onaylandi={yukle}
        />
      )}
      {depoOnayi && veri && (
        <Dialog open onOpenChange={(a) => !a && setDepoOnayi(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Eksi saatleri depoya yaz</DialogTitle>
              <DialogDescription>
                {donemAdi(donem!)}: tüm lokasyonlarda {yazilacak.length} kişinin deposu güncellenecek.
                {atlanacak > 0 && ` ${atlanacak} kişide eksik basım olduğu için yazılmayacak.`}
                {bekleyenKirpma > 0 && " Bekleyen kırpma onayları sonradan verilirse depoyu yeniden yazın."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDepoOnayi(false)}>Vazgeç</Button>
              <Button onClick={() => { setDepoOnayi(false); void depoyaYaz(); }}>Yaz</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );

  const odakSatir = odak ? satirlar.find((s) => s.anahtar === odak) : undefined;
  return (
    <PanelKabuk panel={panel} className="h-full" genislik={340}
      baglam={odakSatir ? <b>{odakSatir.ad}</b> : <span className="text-muted-foreground">{donem ? donemAdi(donem) : "Mesai"}</span>}
      sekmeler={[{ id: "ozet", ikon: Timer, ad: "Mesai özeti", icerik: odakSatir ? <MesaiPanelIcerik s={odakSatir} /> : <PBos>Tablodan bir kişi seçin.</PBos> }]}>
      {icerik}
    </PanelKabuk>
  );
}

/** Sağ panel: seçili kişinin bu ayki mesai ayrıntısı (ekrandaki satır verisi; yeni hesap yok). */
function MesaiPanelIcerik({ s }: { s: Satir }) {
  return (
    <>
      {s.uyarilar.map((u) => <PUyari key={u}>{u}</PUyari>)}
      {s.kilitli && <PUyari>{s.kapali ? "Bu mesai ayı kapalı." : "Bu ayın bordrosu kilitli."}</PUyari>}
      <PSatir a="Kaynak" b={s.kaynak === "EXCEL" ? "Excel" : "PDKS"} />
      <PSatir a="Mesai biçimi" b={s.bicim ? BICIM[s.bicim] : "—"} />
      {s.bicim === "ÖZEL" && <PSatir a="Özel hesap" b={s.ozelKural ? ozelKuralMetni(s.ozelKural) : "Girilmedi"} />}
      <PSatir a="Lokasyon" b={s.lokasyon ?? s.kartLokasyonAd ?? "—"} />
      <PBaslik>Süre (puantaj)</PBaslik>
      <PSatir a="Çalışılan gün" b={s.cg} />
      <PSatir a="Çalışma süresi" b={saat(s.csDk) || "0:00"} />
      <PSatir a="Norm + mola" b={`${saat(s.normDk) || "0:00"} + ${saat(s.molaDk) || "0:00"}`} />
      <PSatir a="Ay mesaisi (artı / eksi)" b={dkMetni(s.mesaiDk)} kalin ton={s.mesaiDk < 0 ? "eksi" : undefined} />
      {s.htDk > 0 && <PSatir a="Hafta tatili (hesap dışı)" b={dkMetni(s.htDk)} />}
      <PBaslik>Ödeme</PBaslik>
      {s.mahsupDk > 0 && <PSatir a="Mahsup" b={`−${dkMetni(s.mahsupDk)}`} ton="eksi" />}
      <PSatir a="Ödenecek saat" b={dkMetni(s.odenecekDk)} />
      {s.tatilDk > 0 && <PSatir a="Resmi tatil saati" b={dkMetni(s.tatilDk)} />}
      <PSatir a="Tutar (net)" b={kurusMetni(s.tutarKurus)} kalin />
      <PSatir a="Bordrodaki fazla mesai" b={kurusMetni(s.bordroTutarKurus)} />
      {s.onay ? <PUyari>Bordroya onaylandı.</PUyari> : <PBos>Henüz bordroya onaylanmadı.</PBos>}
      <PBaslik>Eksi saat deposu</PBaslik>
      <PSatir a="Depodaki bakiye" b={dkMetni(s.bakiyeDk)} />
      <PSatir a="Bu ay depoya yazılacak" b={dkMetni(s.eksiDk)} />
      <PSatir a="Depoya yazılmış" b={dkMetni(s.depoEksiDk)} />
      {(s.eksikBasim > 0 || s.bekleyenKirpma > 0) && (
        <PUyari>{s.eksikBasim > 0 && `${s.eksikBasim} gün eksik basım. `}{s.bekleyenKirpma > 0 && `${s.bekleyenKirpma} gün kırpma onayı bekliyor.`}</PUyari>
      )}
    </>
  );
}

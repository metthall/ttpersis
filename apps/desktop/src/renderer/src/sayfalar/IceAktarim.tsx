/**
 * Excel Aktarım: herhangi bir düzendeki Excel'in sütunları programın alanlarıyla eşleştirilir; tip uyumsuzlukları
 * alan alan ve satır satır gösterilir, seçilen kayıtlar onayla yazılır (öncesinde otomatik yedek).
 */
import { FirmaGerekli } from "@/components/FirmaGerekli";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, GridApi } from "ag-grid-community";
import { toast } from "sonner";
import { AlertTriangle, Building2, CheckCircle2, Download, FileSpreadsheet, Loader2, Save, Trash2, Upload } from "lucide-react";
import { ICE_TURLERI, TIP_ADI, otomatikEslestir, sade, turTanimi, type AlanTanimi } from "@bordro/db/ice-alanlar";
import type { IceDenetim, IceEslesme, IceSablon, IceSatir, IceTur, LokasyonKaynak } from "@bordro/db/tipler";
import type { IceDosyaOzeti } from "../../../shared/api";
import { LokasyonEslesmeSecici } from "@/components/LokasyonEslesmeSecici";
import { Onay } from "@/components/Onay";
import { Secim, type Secenek } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBekleyenDosya } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";

const DURUM_RENK: Record<IceSatir["durum"], string> = {
  YENİ: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  "YENİDEN İŞE GİRİŞ": "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  GÜNCELLE: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  AYNI: "bg-muted text-muted-foreground",
  HATA: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};
const DURUMLAR = ["YENİ", "YENİDEN İŞE GİRİŞ", "GÜNCELLE", "AYNI", "HATA"] as const;
const SABIT = "sabit";
const aktarilabilir = (s: IceSatir | undefined) => s?.durum === "YENİ" || s?.durum === "GÜNCELLE" || s?.durum === "YENİDEN İŞE GİRİŞ";

function ZorunluRozeti({ alan }: { alan: AlanTanimi }) {
  if (!alan.zorunlu) return null;
  return (
    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
      alan.zorunlu === true ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300")}>
      {alan.zorunlu === true ? "Zorunlu" : "Yeni kayıtta zorunlu"}
    </span>
  );
}

export default function IceAktarim() {
  const saltOkunur = useSaltOkunur();
  const { firma: ustFirma, firmalar, git, acilacakIceTur, excelAktarimAc } = useCalisma();
  const [tur, setTur] = useState<IceTur>("personel");
  // Şube ve lokasyon tek firmaya yazılır: "Tüm firmalar"da hedef firma bu ekranın içinde seçilir (üst çubuk değişmez)
  const [hedefFirmaId, setHedefFirmaId] = useState<number | null>(null);
  const firma = ustFirma ?? ((tur === "sube" || tur === "lokasyon") ? firmalar.find((f) => f.id === hedefFirmaId) ?? null : null);
  const [yol, setYol] = useState<string | null>(null);
  const [dosya, setDosya] = useState<IceDosyaOzeti | null>(null);
  const [baslikSatiri, setBaslikSatiri] = useState("1");
  const [eslesme, setEslesme] = useState<IceEslesme>({});
  const [guncelle, setGuncelle] = useState(true);
  const [bosUcreteAsgari, setBosUcreteAsgari] = useState(false);
  useEffect(() => { setBosUcreteAsgari(false); }, [firma?.id, tur, dosya?.anahtar]);
  const [denetim, setDenetim] = useState<IceDenetim | null>(null);
  const [okunuyor, setOkunuyor] = useState(false);
  const [listeIndiriliyor, setListeIndiriliyor] = useState(false);
  const [denetleniyor, setDenetleniyor] = useState(false);
  const [yaziliyor, setYaziliyor] = useState(false);
  const [sekme, setSekme] = useState("eslestirme");
  const [suzgec, setSuzgec] = useState<IceSatir["durum"] | null>(null);
  const [secilen, setSecilen] = useState<number[]>([]);
  const [onay, setOnay] = useState(false);
  const [sablonlar, setSablonlar] = useState<IceSablon[]>([]);
  const [sablonAdi, setSablonAdi] = useState("");
  const [listeler, setListeler] = useState<Record<string, Secenek[]>>({});
  const [lokasyonKaynaklari, setLokasyonKaynaklari] = useState<LokasyonKaynak[]>([]);
  const [lokasyonKaynakId, setLokasyonKaynakId] = useState<number | null>(null);
  const [adlaEslestir, setAdlaEslestir] = useState(false);
  const [satirFirma, setSatirFirma] = useState<Record<number, number>>({});
  const istekNo = useRef(0);
  const [grid, setGrid] = useState<GridApi<IceSatir> | null>(null);
  const secilenRef = useRef(secilen);
  secilenRef.current = secilen;

  const tanim = turTanimi(tur);
  const turSablonlari = sablonlar.filter((s) => s.tur === tur);

  const sablonlariYukle = useCallback(async () => setSablonlar(await window.api["ice:eslesmeler"]()), []);
  useEffect(() => void sablonlariYukle().catch((e) => toast.error(hataMesaji(e))), [sablonlariYukle]);

  // Sabit değer seçilebilen alanlar için firmanın şube / lokasyon / kalem listeleri
  useEffect(() => {
    if (!firma) return;
    void (async () => {
      const [sube, lokasyon, odeme, kesinti, kaynaklar] = await Promise.all([
        window.api["kayit:liste"]("sube", { firma_id: firma.id }, ["kod"]),
        window.api["kayit:liste"]("lokasyon", {}, ["kod"]),
        window.api["kayit:liste"]("odeme_tanimi", {}, ["sira"]),
        window.api["kayit:liste"]("kesinti_tanimi", {}, ["sira"]),
        window.api["lokasyon:kaynakListe"](),
      ]);
      setLokasyonKaynaklari(kaynaklar);
      const kalemler = [...odeme, ...kesinti].filter((t) => t.firma_id === null || t.firma_id === firma.id).map((t) => t.ad);
      setListeler({
        sube: sube.map((s) => ({ deger: s.kod, etiket: `${s.kod} ${s.ad}` })),
        lokasyon: lokasyon.map((s) => ({ deger: s.kod, etiket: `${s.kod} ${s.ad}` })),
        kalem: [...new Set(kalemler)].map((a) => ({ deger: a, etiket: a })),
      });
    })().catch((e) => toast.error(hataMesaji(e)));
  }, [firma]);

  /** Sütun başlıklarından tahmin; personelde tek şubeli firmada şube sabit seçilir. */
  const tahmin = useCallback((t: IceTur, basliklar: string[]) => {
    const e = otomatikEslestir(t, basliklar);
    if (t === "personel" && !e.sube && listeler.sube?.length === 1) e.sube = { sabit: listeler.sube[0]!.deger };
    return e;
  }, [listeler]);

  const oku = async (hedef: string, sayfa?: string, satir = 1, esle?: (d: IceDosyaOzeti) => IceEslesme) => {
    setOkunuyor(true);
    try {
      const d = await window.api["ice:oku"](hedef, sayfa, satir);
      setYol(hedef);
      setDosya(d); setSatirFirma({});
      setBaslikSatiri(String(d.baslikSatiri));
      setDenetim(null);
      setEslesme(esle ? esle(d) : tahmin(tur, d.basliklar));
      setSekme("eslestirme");
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setOkunuyor(false);
    }
  };

  useBekleyenDosya("iceaktar", oku);
  const dosyaSec = async () => {
    const d = await window.api["dosya:excelSec"]();
    if (d) await oku(d);
  };

  const turSec = useCallback((t: IceTur) => {
    setTur(t);
    setDenetim(null);
    setSuzgec(null);
    setSablonAdi("");
    setSekme("eslestirme");
    setEslesme(dosya ? tahmin(t, dosya.basliklar) : {});
  }, [dosya, tahmin]);

  useEffect(() => {
    if (!acilacakIceTur) return;
    turSec(acilacakIceTur);
    excelAktarimAc(null);
  }, [acilacakIceTur, excelAktarimAc, turSec]);

  /** Şube ve lokasyon tanımları tek firmaya yazılır; öteki türlerde firma seçili değilse satırdan çözülür. */
  const firmaGerekli = tur === "sube" || tur === "lokasyon";
  const firmaSatirdan = tur !== "kisi" && !firmaGerekli && !firma;

  const denetle = useCallback(async () => {
    if ((firmaGerekli && !firma) || !dosya) return;
    const no = ++istekNo.current;
    setDenetleniyor(true);
    try {
      const r = await window.api["ice:denetle"](firma?.id ?? null, dosya.anahtar, {
        tur,
        eslesme,
        guncelle,
        bosUcreteAsgari: tur === "personel" && bosUcreteAsgari,
        lokasyonKaynakId: tur === "personel" ? lokasyonKaynakId : null,
        adlaEslestir: firmaSatirdan ? adlaEslestir : undefined,
        satirFirma: firmaSatirdan && Object.keys(satirFirma).length ? satirFirma : undefined,
      });
      if (no === istekNo.current) setDenetim(r);
    } catch (e) {
      if (no === istekNo.current) {
        setDenetim(null);
        toast.error(hataMesaji(e));
      }
    } finally {
      if (no === istekNo.current) setDenetleniyor(false);
    }
  }, [firma, firmaGerekli, firmaSatirdan, adlaEslestir, satirFirma, dosya, tur, eslesme, guncelle, lokasyonKaynakId, bosUcreteAsgari]);

  useEffect(() => {
    istekNo.current++;
    setDenetim(null);
    const z = setTimeout(() => void denetle(), 350);
    return () => clearTimeout(z);
  }, [denetle]);

  const alanDegistir = (alan: string, deger: IceEslesme[string] | null) => {
    setEslesme((e) => {
      const y = { ...e };
      if (deger) y[alan] = deger;
      else delete y[alan];
      return y;
    });
  };

  const sablonUygula = async (ad: string) => {
    const s = turSablonlari.find((x) => x.ad === ad);
    if (!s || !yol || !dosya) return;
    setSablonAdi(s.ad);
    const esle = (d: IceDosyaOzeti) => {
      const e: IceEslesme = {};
      const eksik: string[] = [];
      for (const [alan, v] of Object.entries(s.eslesme)) {
        if ("sabit" in v) e[alan] = v;
        else {
          const i = d.basliklar.findIndex((b) => sade(b) === sade(v.baslik));
          if (i >= 0) e[alan] = { sutun: i };
          else eksik.push(v.baslik);
        }
      }
      if (eksik.length) toast.warning(`Dosyada bulunamayan sütunlar: ${eksik.join(", ")}`);
      return e;
    };
    if (s.baslikSatiri !== dosya.baslikSatiri) await oku(yol, dosya.sayfa, s.baslikSatiri, esle);
    else setEslesme(esle(dosya));
  };

  const sablonKaydet = async () => {
    if (!dosya || !sablonAdi.trim()) return;
    const kayit: IceSablon["eslesme"] = {};
    for (const [alan, v] of Object.entries(eslesme)) kayit[alan] = "sabit" in v ? v : { baslik: dosya.basliklar[v.sutun]! };
    try {
      await window.api["ice:eslesmeKaydet"]({ ad: sablonAdi.trim(), tur, baslikSatiri: dosya.baslikSatiri, eslesme: kayit });
      await sablonlariYukle();
      toast.success(`Eşleştirme kaydedildi: ${sablonAdi.trim()}`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sablonSil = async () => {
    try {
      await window.api["ice:eslesmeSil"](tur, sablonAdi);
      setSablonAdi("");
      await sablonlariYukle();
      toast.success("Eşleştirme silindi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const bosSablon = async () => {
    try {
      const y = await window.api["ice:sablonBos"](tur);
      if (y) toast.success("Boş şablon kaydedildi", { description: y });
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const kayitliListe = async () => {
    setListeIndiriliyor(true);
    try {
      const y = await window.api["ice:kayitliListe"](firma?.id ?? null);
      if (y) toast.success("Kayıtlı personel listesi indirildi", { description: y });
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setListeIndiriliyor(false);
    }
  };

  const aktar = async () => {
    if ((firmaGerekli && !firma) || !dosya) return;
    setYaziliyor(true);
    try {
      const r = await window.api["ice:uygula"](firma?.id ?? null, dosya.anahtar, {
        tur,
        eslesme,
        guncelle,
        bosUcreteAsgari: tur === "personel" && bosUcreteAsgari,
        lokasyonKaynakId: tur === "personel" ? lokasyonKaynakId : null,
        adlaEslestir: firmaSatirdan ? adlaEslestir : undefined,
        satirFirma: firmaSatirdan && Object.keys(satirFirma).length ? satirFirma : undefined,
      }, secilen);
      toast.success(`${r.eklenen} yeni kayıt${r.yenidenGiris ? `, ${r.yenidenGiris} yeniden işe giriş` : ""}, ${r.guncellenen} güncelleme${r.atlanan ? `, ${r.atlanan} atlandı` : ""}`, {
        description: "Aktarım öncesi veritabanı yedeği alındı (Ayarlar > Yedekler).",
      });
      await denetle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setYaziliyor(false);
    }
  };

  const sayac = useMemo(() => {
    const s: Record<string, number> = { YENİ: 0, "YENİDEN İŞE GİRİŞ": 0, GÜNCELLE: 0, AYNI: 0, HATA: 0, UYARI: 0 };
    for (const r of denetim?.satirlar ?? []) {
      s[r.durum]!++;
      if (r.uyarilar.length) s.UYARI!++;
    }
    return s;
  }, [denetim]);
  const gorunen = useMemo(() => (denetim?.satirlar ?? []).filter((r) => !suzgec || r.durum === suzgec), [denetim, suzgec]);
  const aktarimNotu = useMemo(() => {
    if (tur !== "personel" || !denetim) return "";
    const ids = new Set(secilen);
    const satirlar = denetim.satirlar.filter(r => ids.has(r.id) && aktarilabilir(r));
    const yeniden = satirlar.filter(r => r.durum === "YENİDEN İŞE GİRİŞ").length;
    const asgari = satirlar.filter(r => r.asgariUygulandi);
    const oneriler = new Set(asgari.map(r => `${r.degerler.ucret_sekli} ${r.degerler.tahakkuk_sekli} ${r.degerler.ucret} TL`));
    return (yeniden ? ` ${yeniden} personelin önceki dönemi korunarak yeni dönem açılacak.` : "")
      + (asgari.length ? ` ${asgari.length} yeni karta asgari ücret önerisi uygulanacak (${[...oneriler].join(", ")}).` : "");
  }, [tur, denetim, secilen]);
  const ozetler = useMemo(() => new Map((denetim?.alanlar ?? []).map((a) => [a.alan, a])), [denetim]);
  const uyumsuzAlan = (denetim?.alanlar ?? []).filter((a) => a.uyumsuz).length;

  // Varsayılan seçim: aktarılabilen her kayıt
  useEffect(() => setSecilen((denetim?.satirlar ?? []).filter(aktarilabilir).map((r) => r.id)), [denetim]);

  /** Seçim durumda tutulur; grid (sekme değişince yeniden kurulur) ona göre işaretlenir. */
  const secimiYansit = useCallback((api: GridApi<IceSatir>) => {
    if (api.isDestroyed()) return;
    const s = new Set(secilenRef.current);
    api.forEachNode((n) => n.setSelected(!!n.data && s.has(n.data.id), false, "api"));
  }, []);
  useEffect(() => { if (grid) secimiYansit(grid); }, [grid, secilen, gorunen, secimiYansit]);

  const anahtarBaslik = tur === "sube" || tur === "lokasyon" ? "Kod" : "TC kimlik no";
  const adBaslik = tur === "sube" ? "SGK İşyeri" : tur === "lokasyon" ? "Çalışma Lokasyonu" : tur === "kisi" ? "Kişi" : "Personel";
  const anahtarAlan = tur === "sube" || tur === "lokasyon" ? "kod" : "tc";

  const kolonlar = useMemo<ColDef<IceSatir>[]>(() => [
    { headerName: "Satır", width: 85, pinned: "left", valueGetter: (p) => p.data?.satirlar.join(", ") },
    {
      field: "durum", headerName: "Durum", width: tur === "personel" ? 168 : 105, pinned: "left",
      cellRenderer: (p: { value: IceSatir["durum"] }) => <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${DURUM_RENK[p.value]}`}>{p.value}</span>,
    },
    ...(firmaSatirdan ? [{
      colId: "firma", headerName: "Firma", width: 150,
      valueGetter: (p) => p.data?.firma ?? "",
      cellRenderer: (p: { data?: IceSatir }) => {
        const d = p.data;
        if (!d) return null;
        if (!d.firmaAdaylari) return <span>{d.firma ?? ""}</span>;
        return (
          <select className="h-6 w-full rounded border bg-background px-1 text-xs" value={satirFirma[d.satirlar[0]!] ?? ""}
            onChange={(e) => { const v = Number(e.target.value); setSatirFirma((o) => { const y = { ...o }; if (v) y[d.satirlar[0]!] = v; else delete y[d.satirlar[0]!]; return y; }); }}>
            <option value="">Firma seçin…</option>
            {d.firmaAdaylari.map((f) => <option key={f.id} value={f.id}>{f.kod}</option>)}
          </select>
        );
      },
    } satisfies ColDef<IceSatir>] : []),
    { field: "tc", headerName: anahtarBaslik, width: 125 },
    { field: "kisi", headerName: adBaslik, width: 170 },
    {
      colId: "sorun", headerName: "Hata / uyarı", width: 320, tooltipValueGetter: (p) => p.value as string,
      valueGetter: (p) => [...(p.data?.hatalar ?? []), ...(p.data?.uyarilar ?? [])].join(" · "),
      cellClass: (p) => (p.data?.hatalar.length ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400"),
    },
    { field: "ozet", headerName: "İşlem", width: 280, tooltipField: "ozet" },
    ...tanim.alanlar.filter((a) => a.alan !== anahtarAlan && (eslesme[a.alan] || (tur === "personel" && bosUcreteAsgari && ["ucret", "tahakkuk_sekli", "ucret_tipi", "ucret_sekli"].includes(a.alan)) || (tur === "avans" && a.alan === "kesinti_donemi") || (tur === "izin" && a.alan === "gun")))
      .map<ColDef<IceSatir>>((a) => ({ colId: a.alan, headerName: a.ad, width: 140, valueGetter: (p) => p.data?.degerler[a.alan] ?? "" })),
  ], [tanim, tur, eslesme, anahtarBaslik, adBaslik, anahtarAlan, bosUcreteAsgari, firmaSatirdan, satirFirma]);

  const sutunSecenekleri: Secenek[] = [
    ...(dosya?.basliklar.map((b, i) => ({ deger: String(i), etiket: b })) ?? []),
    { deger: SABIT, etiket: "✎ Sabit değer (tüm satırlar)" },
  ];

  const sabitGirisi = (a: AlanTanimi, deger: string) => {
    const degisti = (v: string) => alanDegistir(a.alan, { sabit: v });
    const liste = a.secenekler?.map((s) => ({ deger: s.deger, etiket: s.deger }))
      ?? (a.tip === "evethayir" ? [{ deger: "Evet", etiket: "Evet" }, { deger: "Hayır", etiket: "Hayır" }] : listeler[a.alan]);
    if (liste?.length) return <Secim deger={deger || null} degisti={(v) => degisti(v ?? "")} secenekler={liste} yerTutucu="Değer seçin" />;
    return <Input className="h-8" value={deger} type={a.tip === "tarih" ? "date" : a.tip === "donem" ? "month" : "text"}
      placeholder={TIP_ADI[a.tip]} onChange={(e) => degisti(e.target.value)} />;
  };

  const gruplar = [...new Set(tanim.alanlar.map((a) => a.grup ?? ""))];

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Excel Aktarım</h1>
          <p className="text-sm text-muted-foreground">
            {tur === "kisi" ? "Tüm program (firma bağımsız)" : firmaSatirdan ? <>Hedef: <b>Tüm firmalar</b> (her satırın firması Firma/Şube sütunu ya da TC'den bulunur)</> : <>Hedef firma: <b>{firma?.unvan ?? "Seçilmedi"}</b></>} · {tanim.aciklama}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void bosSablon()}><Download /> Boş şablon</Button>
          {tur === "personel" && (
            <Button size="sm" variant="outline" onClick={() => void kayitliListe()} disabled={listeIndiriliyor}>
              {listeIndiriliyor ? <Loader2 className="animate-spin" /> : <Download />} Kayıtlı Liste
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => void dosyaSec()} disabled={okunuyor}>
            {okunuyor ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} {dosya ? "Başka dosya" : "Excel seç"}
          </Button>
          {dosya && !saltOkunur && (
            <Button size="sm" onClick={() => setOnay(true)} disabled={!secilen.length || !denetim || yaziliyor}>
              {yaziliyor ? <Loader2 className="animate-spin" /> : <Upload />} Aktar ({secilen.length})
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {ICE_TURLERI.map((t) => (
          <Button key={t.tur} size="sm" variant={t.tur === tur ? "default" : "outline"} onClick={() => turSec(t.tur)}>{t.ad}</Button>
        ))}
      </div>

      {dosya && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-muted/30 px-4 py-2 text-sm">
          <span><span className="text-muted-foreground">Dosya:</span> {dosya.dosya} ({dosya.satirSayisi.toLocaleString("tr-TR")} satır)</span>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Sayfa:</span>
            <Secim className="w-44" deger={dosya.sayfa} secenekler={dosya.sayfalar}
              degisti={(v) => v && yol && v !== dosya.sayfa && void oku(yol, v, dosya.baslikSatiri)} />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Başlık satırı:</span>
            <Input className="h-8 w-16" inputMode="numeric" value={baslikSatiri} onChange={(e) => setBaslikSatiri(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              onBlur={() => {
                const n = Number(baslikSatiri);
                if (yol && Number.isInteger(n) && n >= 1 && n !== dosya.baslikSatiri) void oku(yol, dosya.sayfa, n);
                else setBaslikSatiri(String(dosya.baslikSatiri));
              }} />
          </label>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Kayıtlı eşleştirme:</span>
            {turSablonlari.length > 0 && (
              <Secim className="w-44" deger={turSablonlari.some((s) => s.ad === sablonAdi) ? sablonAdi : null} yerTutucu="Seçin"
                secenekler={turSablonlari.map((s) => s.ad)} degisti={(v) => v && void sablonUygula(v)} />
            )}
            {!saltOkunur && (
              <>
                <Input className="h-8 w-44" placeholder="Eşleştirme adı" value={sablonAdi} onChange={(e) => setSablonAdi(e.target.value)} />
                <Button size="sm" variant="outline" onClick={() => void sablonKaydet()} disabled={!sablonAdi.trim() || !Object.keys(eslesme).length}>
                  <Save /> Kaydet
                </Button>
                {turSablonlari.some((s) => s.ad === sablonAdi) && (
                  <Button size="sm" variant="ghost" title="Kayıtlı eşleştirmeyi sil" onClick={() => void sablonSil()}><Trash2 /></Button>
                )}
              </>
            )}
          </div>
          {firmaSatirdan && (
            <label className="flex items-center gap-2" title="Kapalıyken firma ve şube yalnız kodla eşleşir. Açıkken adı da kullanılır (ör. Firma unvanı, Şube adı).">
              <Checkbox checked={adlaEslestir} disabled={yaziliyor} onCheckedChange={(c) => { setAdlaEslestir(c === true); setSuzgec(null); }} />
              Firma ve şubeyi adıyla da eşleştir
            </label>
          )}
          {(tur === "sube" || tur === "lokasyon" || tur === "kisi" || tur === "personel") && (
            <label className="flex items-center gap-2">
              <Checkbox checked={guncelle} onCheckedChange={(c) => setGuncelle(c === true)} /> Var olan kayıtları güncelle
            </label>
          )}
          {tur === "personel" && (
            <label className="flex items-center gap-2" title="2026'dan itibaren aylık öneri tam TL'ye yuvarlanmış net tutardır. Excel'de brüt seçilmişse brüt tutar kullanılır. Yeniden işe girişte mevcut ücret korunur.">
              <Checkbox checked={bosUcreteAsgari} disabled={yaziliyor} onCheckedChange={(c) => { setBosUcreteAsgari(c === true); setSuzgec(null); }} />
              Yeni personelde ücret boşsa asgari ücret önerisini uygula
            </label>
          )}
        </div>
      )}

      {firmaGerekli && !firma ? (
        <FirmaGerekli className="flex-1 rounded-lg border" aciklama={`${tanim.ad} tek firmaya yazılır; hedef firma hangisi?`} secildi={setHedefFirmaId} />
      ) : !dosya ? (
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
          <div className="border-b bg-muted/30 px-4 py-2 text-sm text-muted-foreground">
            {tanim.ad} aktarımının alanları. Excel'inizin sütun adları farklı olabilir; dosyayı seçince eşleştirirsiniz.
            {tanim.enAzBiri && ` En az biri gerekli: ${tanim.enAzBiri.map((x) => tanim.alanlar.find((a) => a.alan === x)!.ad).join(", ")}.`}
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="px-4 py-2 font-medium">Alan</th><th className="px-4 py-2 font-medium">Tip</th><th className="px-4 py-2 font-medium">Not</th></tr>
            </thead>
            <tbody>
              {tanim.alanlar.map((a) => (
                <tr key={a.alan} className="border-t">
                  <td className="px-4 py-1.5"><span className="mr-2 font-medium">{a.ad}</span><ZorunluRozeti alan={a} /></td>
                  <td className="px-4 py-1.5 text-muted-foreground">{TIP_ADI[a.tip]}</td>
                  <td className="px-4 py-1.5 text-muted-foreground">{[a.secenekler?.map((s) => s.deger).join(", "), a.aciklama].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <TabsList>
              <TabsTrigger value="eslestirme">1. Alan eşleştirme{uyumsuzAlan ? ` (${uyumsuzAlan} uyumsuz)` : ""}</TabsTrigger>
              <TabsTrigger value="onizleme">2. Önizleme{denetim ? ` (${denetim.satirlar.length})` : ""}</TabsTrigger>
            </TabsList>
            {tur === "personel" && (
              <LokasyonEslesmeSecici
                kaynaklar={lokasyonKaynaklari}
                seciliId={lokasyonKaynakId}
                degisti={setLokasyonKaynakId}
              />
            )}
            {denetleniyor && <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Denetleniyor…</span>}
            {denetim && !denetim.genelHatalar.length && (
              <span className="flex flex-wrap gap-1.5">
                {DURUMLAR.filter(d => tur === "personel" || d !== "YENİDEN İŞE GİRİŞ").map((d) => (
                  <button key={d} type="button" onClick={() => { setSuzgec(suzgec === d ? null : d); setSekme("onizleme"); }}
                    className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", sayac[d] ? DURUM_RENK[d] : "text-muted-foreground", suzgec === d && "ring-2 ring-ring")}>
                    {sayac[d]} {d.toLocaleLowerCase("tr-TR")}
                  </button>
                ))}
                {sayac.UYARI! > 0 && <span className="py-0.5 text-xs text-muted-foreground">{sayac.UYARI} kayıtta uyarı</span>}
              </span>
            )}
          </div>
          {denetim && denetim.genelHatalar.length > 0 && (
            <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
              {denetim.genelHatalar.map((h) => <div key={h}>{h}</div>)}
            </div>
          )}

          <TabsContent value="eslestirme" className="min-h-0 flex-1 overflow-auto rounded-lg border">
            <table className="w-full table-fixed text-sm">
              <thead className="sticky top-0 z-10 bg-card text-left text-muted-foreground">
                <tr>
                  <th className="w-[30%] px-4 py-2 font-medium">Program alanı</th>
                  <th className="w-[34%] px-2 py-2 font-medium">Excel sütunu</th>
                  <th className="px-4 py-2 font-medium">Örnek ve tip kontrolü</th>
                </tr>
              </thead>
              {gruplar.map((g) => (
                <tbody key={g}>
                  {g && <tr className="border-t bg-muted/40"><td colSpan={3} className="px-4 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</td></tr>}
                  {tanim.alanlar.filter((a) => (a.grup ?? "") === g).map((a) => {
                    const e = eslesme[a.alan];
                    const o = ozetler.get(a.alan);
                    const zorunluEksik = !e && a.zorunlu === true;
                    return (
                      <tr key={a.alan} className={cn("border-t align-top", zorunluEksik && "bg-red-50 dark:bg-red-950/40", o?.uyumsuz && "bg-amber-50 dark:bg-amber-950/40")}>
                        <td className="px-4 py-2">
                          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.ad}</span><ZorunluRozeti alan={a} /></div>
                          <div className="text-xs text-muted-foreground">{TIP_ADI[a.tip]}{a.aciklama ? ` · ${a.aciklama}` : ""}</div>
                        </td>
                        <td className="space-y-1.5 px-2 py-2">
                          <Secim deger={!e ? null : "sabit" in e ? SABIT : String(e.sutun)} bos="— eşleştirilmedi —" secenekler={sutunSecenekleri}
                            degisti={(v) => alanDegistir(a.alan, v === null ? null : v === SABIT ? { sabit: "" } : { sutun: Number(v) })} />
                          {e && "sabit" in e && sabitGirisi(a, e.sabit)}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {e && "sutun" in e && (
                            <div className="truncate text-muted-foreground" title={dosya.ornekler[e.sutun]?.join(" | ")}>
                              {dosya.ornekler[e.sutun]?.join(" | ") || "(sütun boş)"}
                            </div>
                          )}
                          {o && o.uyumsuz > 0 && (
                            <div className="mt-1 text-amber-800 dark:text-amber-300">
                              <div className="flex items-center gap-1 font-medium">
                                <AlertTriangle className="size-3.5" /> Tip uyumsuz: {o.dolu} dolu hücrenin {o.uyumsuz} tanesi
                              </div>
                              {o.ornekler.map((x) => <div key={x}>{x}</div>)}
                            </div>
                          )}
                          {o && !o.uyumsuz && o.dolu > 0 && (
                            <div className="mt-1 flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="size-3.5" /> {o.dolu} değer uygun{o.bos ? `, ${o.bos} boş` : ""}
                            </div>
                          )}
                          {o && !o.dolu && o.bos > 0 && <div className="mt-1 text-muted-foreground">Sütun tamamen boş</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </TabsContent>

          <TabsContent value="onizleme" className="flex min-h-0 flex-1 flex-col">
            <VeriTablosu<IceSatir>
              baslik="Excel Aktarım Önizleme"
              aramaYerTutucu="Tabloda ara…"
              rowData={gorunen}
              columnDefs={kolonlar}
              defaultColDef={{ sortable: true, filter: true, resizable: true }}
              getRowId={(p) => String(p.data.id)}
              rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false, isRowSelectable: (n) => aktarilabilir(n.data) }}
              selectionColumnDef={{ pinned: "left", width: 40 }}
              onGridReady={(e) => setGrid(e.api)}
              onGridPreDestroyed={() => setGrid(null)}
              onFirstDataRendered={(e) => secimiYansit(e.api)}
              onRowDataUpdated={(e) => secimiYansit(e.api)}
              onSelectionChanged={(e) => {
                if (e.source.startsWith("api") || e.source === "rowDataChanged") return;
                // Süzgeçte görünmeyen kayıtların seçimi korunur
                const gorunur = new Set(gorunen.map((r) => r.id));
                setSecilen((s) => [...s.filter((id) => !gorunur.has(id)), ...e.api.getSelectedRows().map((r) => r.id)]);
              }}
              tooltipShowDelay={300}
              overlayNoRowsTemplate={denetim?.genelHatalar.length ? "Önce alan eşleştirmesini tamamlayın" : "Kayıt yok"}
            />
          </TabsContent>
        </Tabs>
      )}

      <Onay
        acik={onay}
        kapat={() => setOnay(false)}
        baslik={`${secilen.length} kayıt aktarılsın mı?`}
        aciklama={`${tur === "kisi" ? "Tüm programa (firma bağımsız)" : firmaSatirdan ? "Satırların bulunduğu firmalara" : `${firma?.unvan ?? ""} firmasına`} "${tanim.ad}" aktarımı yapılır.${aktarimNotu}${sayac.HATA ? ` Hatalı ${sayac.HATA} kayıt aktarılmaz.` : ""} Öncesinde otomatik yedek alınır, değişiklikler denetim izine düşer.`}
        onayMetni="Aktar"
        onayla={aktar}
      />
    </div>
  );
}

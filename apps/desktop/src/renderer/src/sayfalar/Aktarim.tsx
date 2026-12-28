/**
 * Zirve aktarımı: Sütun eşleştirmeli Zirve bordro Excel aktarım aracı.
 * Program sütun başlıklarından otomatik öneri sunar; kullanıcı dilediği sütunu değiştirebilir, sabit değer verebilir,
 * şablon kaydedebilir ve önizleme sonrası seçilen kayıtları aktarır (öncesinde otomatik yedek alınır).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, GridApi } from "ag-grid-community";
import { toast } from "sonner";
import { ArrowRight, Building2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { ZIRVE_AKTARIM_ALANLARI, zirveZorunluEksikler } from "@bordro/db/zirve-alanlar";
import type { AktarimKisi, AktarimOnizleme, LokasyonKaynak, ZirveAlanEslesme, ZirveEslesme, ZirveSablon } from "@bordro/db/tipler";
import type { ZirveExcelDosyaOzeti } from "../../../shared/api";
import { LokasyonEslesmeSecici } from "@/components/LokasyonEslesmeSecici";
import { Onay } from "@/components/Onay";
import { Secim, type Secenek } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { sablonEslesmeCikar, sablonEslesmeUygula, ZirveEslesmeTablosu, ZirveSablonCubugu } from "@/components/ZirveEslesmeTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBekleyenDosya } from "@/lib/bekleyen-dosya";
import { hataMesaji, tl } from "@/lib/bicim";
import { kurustanSayi, tarihGoster } from "@/lib/dogrulama";
import { SAYI_KOLONU } from "@/lib/grid";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { yerSutunlariniSirala } from "@/lib/yer";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";

const satirYeri = (p: AktarimKisi) => ({ sgk: p.sube_kod ? `${p.firmaKod ? `${p.firmaKod} · ` : ""}${p.sube_kod}` : null, kadro: p.lokasyon_ad ?? p.lokasyon_kod ?? null });
const aktarimAnahtari = (p: AktarimKisi) => `${p.tc_kimlik_no}:${p.sube_kod}`;
const DURUM_RENK: Record<string, string> = {
  YENİ: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  GÜNCELLE: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  AYNI: "bg-muted text-muted-foreground",
};

/** Varsayılan seçim: değişikliği olan ve başlangıç ayında hâlâ çalışan (ya da o ay çıkan) personel. */
const varsayilanSecili = (p: AktarimKisi, baslangic: string) =>
  p.firmaId !== null && p.durum !== "AYNI" && (!p.isten_cikis || p.isten_cikis.slice(0, 7) >= baslangic);

const tlGoster = (kurus: number) => (kurus ? tl(kurustanSayi(kurus)) : "");

export default function Aktarim() {
  const saltOkunur = useSaltOkunur();
  const { firma, git, firmaSec, gosterim } = useCalisma();
  // Zirve ekranları her zaman "Tüm firmalar" ile açılır; satırın firması şube eşlemesinden / o ay açık karttan bulunur
  useEffect(() => { firmaSec(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Firması belirlenemeyen satırlar için kullanıcının seçtiği firma: anahtar "TC|şube kodu". */
  const [firmaAtama, setFirmaAtama] = useState<Record<string, number>>({});
  const [yol, setYol] = useState<string | null>(null);
  const [dosya, setDosya] = useState<ZirveExcelDosyaOzeti | null>(null);
  const [baslikSatiri, setBaslikSatiri] = useState("1");
  const [eslesme, setEslesme] = useState<ZirveEslesme>({});
  const [baslangic, setBaslangic] = useState("");
  const [veri, setVeri] = useState<AktarimOnizleme | null>(null);
  const [okunuyor, setOkunuyor] = useState(false);
  const [onizleniyor, setOnizleniyor] = useState(false);
  const [uygulaniyor, setUygulaniyor] = useState(false);
  const [sekme, setSekme] = useState("eslestirme");
  const [cikanlar, setCikanlar] = useState(false);
  const [secilenTcler, setSecilenTcler] = useState<string[]>([]);
  const [onay, setOnay] = useState(false);
  /** Kullanıcı "önerilen çıkışları uygula"yı işaretlerse öneri çıkış tarihi karta yazılır; işaretlenmezse hiçbir çıkış yazılmaz. */
  const [cikisOnayi, setCikisOnayi] = useState(false);
  const [sablonlar, setSablonlar] = useState<ZirveSablon[]>([]);
  const [sablonAdi, setSablonAdi] = useState("");
  const [sabitListeler, setSabitListeler] = useState<Record<string, Secenek[]>>({});
  const [lokasyonKaynaklari, setLokasyonKaynaklari] = useState<LokasyonKaynak[]>([]);
  const [lokasyonKaynakId, setLokasyonKaynakId] = useState<number | null>(null);
  const [grid, setGrid] = useState<GridApi<AktarimKisi> | null>(null);
  const istekNo = useRef(0);
  const secilenRef = useRef(secilenTcler);
  secilenRef.current = secilenTcler;

  const sablonlariYukle = useCallback(async () => {
    const liste = await window.api["aktarim:eslesmeler"]();
    setSablonlar(liste.filter((s) => s.tur === "aktarim"));
  }, []);
  useEffect(() => void sablonlariYukle().catch((e) => toast.error(hataMesaji(e))), [sablonlariYukle]);

  useEffect(() => {
    void (async () => {
      const [subeler, lokasyonlar, kaynaklar] = await Promise.all([
        window.api["kayit:liste"]("sube", firma ? { firma_id: firma.id } : {}, ["kod"]),
        window.api["kayit:liste"]("lokasyon", {}, ["kod"]),
        window.api["lokasyon:kaynakListe"](),
      ]);
      setLokasyonKaynaklari(kaynaklar);
      setSabitListeler({
        sube_kod: [...new Map(subeler.map((s) => [s.kod, { deger: s.kod, etiket: `${s.kod} ${s.ad}` }])).values()],
        lokasyon: lokasyonlar.map((l) => ({ deger: l.kod, etiket: `${l.kod} ${l.ad}` })),
      });
    })().catch((e) => toast.error(hataMesaji(e)));
  }, [firma]);

  const oneriHazirla = useCallback((d: ZirveExcelDosyaOzeti): ZirveEslesme => {
    const e: ZirveEslesme = { ...d.oneri };
    if (!e.sube_kod && sabitListeler.sube_kod?.length === 1) {
      e.sube_kod = { sabit: sabitListeler.sube_kod[0]!.deger };
    }
    return e;
  }, [sabitListeler]);

  const oku = async (
    hedef: string,
    sayfa?: string,
    satir = 1,
    esle?: (d: ZirveExcelDosyaOzeti) => ZirveEslesme,
  ) => {
    setOkunuyor(true);
    try {
      const d = await window.api["aktarim:dosyaOku"](hedef, sayfa, satir);
      setYol(hedef);
      setDosya(d);
      setBaslikSatiri(String(d.baslikSatiri));
      setBaslangic("");
      setVeri(null);
      setEslesme(esle ? esle(d) : oneriHazirla(d));
      setSekme("eslestirme");
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setOkunuyor(false);
    }
  };

  useBekleyenDosya("aktarim", oku);
  const dosyaSec = async () => {
    const d = await window.api["dosya:excelSec"]();
    if (d) await oku(d);
  };

  const zorunluEksikler = useMemo(
    () => (dosya ? zirveZorunluEksikler("aktarim", eslesme) : []),
    [dosya, eslesme],
  );

  const onizle = useCallback(async (ozelBaslangic?: string) => {
    if (!yol || !dosya || zorunluEksikler.length) return;
    const no = ++istekNo.current;
    setOnizleniyor(true);
    try {
      const v = await window.api["aktarim:onizle"](
        firma?.id ?? null,
        yol,
        ozelBaslangic || undefined,
        { sayfa: dosya.sayfa, baslikSatiri: dosya.baslikSatiri, eslesme, lokasyonKaynakId, ...(firma ? {} : { firmaAtama }) },
      );
      if (no === istekNo.current) {
        setVeri(v); setCikisOnayi(false);
        setBaslangic(v.baslangic);
      }
    } catch (e) {
      if (no === istekNo.current) {
        setVeri(null);
        toast.error(hataMesaji(e));
      }
    } finally {
      if (no === istekNo.current) setOnizleniyor(false);
    }
  }, [firma, yol, dosya, eslesme, lokasyonKaynakId, firmaAtama, zorunluEksikler.length]);

  useEffect(() => {
    istekNo.current++;
    setVeri(null);
    if (!yol || !dosya || zorunluEksikler.length) return;
    const z = setTimeout(() => void onizle(baslangic || undefined), 350);
    return () => clearTimeout(z);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, yol, dosya, eslesme, lokasyonKaynakId, firmaAtama, zorunluEksikler.length]);

  const alanDegistir = (alan: string, deger: ZirveAlanEslesme | null) => {
    setEslesme((e) => {
      const y = { ...e };
      if (deger) y[alan] = deger;
      else delete y[alan];
      return y;
    });
  };

  const sablonUygula = async (ad: string) => {
    const s = sablonlar.find((x) => x.ad === ad);
    if (!s || !yol || !dosya) return;
    setSablonAdi(s.ad);
    const cevir = (d: ZirveExcelDosyaOzeti) => {
      const { eslesme: e, eksik } = sablonEslesmeUygula(s, d.basliklar);
      if (eksik.length) toast.warning(`Dosyada bulunamayan sütunlar: ${eksik.join(", ")}`);
      return e;
    };
    if (s.baslikSatiri !== dosya.baslikSatiri) await oku(yol, dosya.sayfa, s.baslikSatiri, cevir);
    else setEslesme(cevir(dosya));
  };

  const sablonKaydet = async () => {
    if (!dosya || !sablonAdi.trim()) return;
    try {
      await window.api["aktarim:eslesmeKaydet"]({
        ad: sablonAdi.trim(),
        tur: "aktarim",
        baslikSatiri: dosya.baslikSatiri,
        eslesme: sablonEslesmeCikar(eslesme, dosya.basliklar),
      });
      await sablonlariYukle();
      toast.success(`Eşleştirme şablonu kaydedildi: ${sablonAdi.trim()}`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sablonSil = async () => {
    try {
      await window.api["aktarim:eslesmeSil"]("aktarim", sablonAdi);
      setSablonAdi("");
      await sablonlariYukle();
      toast.success("Eşleştirme şablonu silindi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  // Gösterim (SGK / Kadro lokasyon) yalnız listeyi süzer ve sütun sırasını belirler; aktarılan veri ve firma ataması değişmez
  const yerler = useMemo(() => (veri?.personeller ?? []).map(satirYeri), [veri]);
  const { gecer, secici: yerSecici } = useYerSuzgeci(yerler);
  const gorunen = useMemo(
    () => (veri?.personeller ?? []).filter((p) => (cikanlar || !p.isten_cikis || p.isten_cikis.slice(0, 7) >= (veri?.baslangic ?? "")) && gecer(satirYeri(p))),
    [veri, cikanlar, gecer],
  );
  const sayac = useMemo(() => {
    const s = { YENİ: 0, GÜNCELLE: 0, AYNI: 0 } as Record<string, number>;
    for (const p of veri?.personeller ?? []) s[p.durum]!++;
    return s;
  }, [veri]);

  useEffect(() => {
    if (!veri) {
      setSecilenTcler([]);
      return;
    }
    setSecilenTcler(veri.personeller.filter((p) => varsayilanSecili(p, veri.baslangic)).map(aktarimAnahtari));
  }, [veri]);

  const secimiYansit = useCallback((api: GridApi<AktarimKisi>) => {
    if (api.isDestroyed()) return;
    const s = new Set(secilenRef.current);
    api.forEachNode((n) => n.setSelected(!!n.data && s.has(aktarimAnahtari(n.data)), false, "api"));
  }, []);
  useEffect(() => { if (grid) secimiYansit(grid); }, [grid, secilenTcler, gorunen, secimiYansit]);

  const kolonlarTaban = useMemo<ColDef<AktarimKisi>[]>(() => [
    {
      field: "durum", headerName: "Durum", width: 105, pinned: "left",
      cellRenderer: (p: { value: string }) => <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${DURUM_RENK[p.value] ?? ""}`}>{p.value}</span>,
    },
    {
      colId: "firma", headerName: "Firma", width: 150, pinned: "left",
      valueGetter: (p) => p.data?.firmaKod ?? "",
      cellRenderer: (p: { data?: AktarimKisi }) => {
        const d = p.data;
        if (!d || d.firmaId === undefined) return null;
        if (d.firmaId !== null) return <span title={d.firmaKaynagi ? `Firma: ${d.firmaKaynagi}` : undefined}>{d.firmaKod}{d.firmaKaynagi ? <span className="ml-1 text-xs text-muted-foreground">({d.firmaKaynagi})</span> : null}</span>;
        return (
          <select
            className="h-6 w-full rounded border border-amber-400 bg-amber-50 px-1 text-xs text-amber-900"
            value=""
            onChange={(e) => { const id = Number(e.target.value); if (id) setFirmaAtama((o) => ({ ...o, [`${d.tc_kimlik_no}|${d.sube_kod}`]: id })); }}
          >
            <option value="">Firma seçin…</option>
            {(d.firmaSecenekleri ?? []).map((f) => <option key={f.id} value={f.id}>{f.kod}</option>)}
          </select>
        );
      },
    },
    { field: "tc_kimlik_no", headerName: "TC kimlik no", width: 125 },
    { field: "ad", headerName: "Ad", width: 130 },
    { field: "soyad", headerName: "Soyad", width: 130 },
    { field: "sube_kod", headerName: "Şube", width: 75 },
    {
      field: "lokasyon_ad", headerName: "Çalışma lokasyonu", width: 165,
      valueGetter: (p) => p.data?.lokasyon_ad ?? p.data?.lokasyon_kod ?? "",
    },
    { field: "departman", headerName: "Departman", width: 150 },
    { field: "grup", headerName: "Grup", width: 95 },
    { field: "ucret_kurus", headerName: "Ücret", width: 110, ...SAYI_KOLONU, cellClass: "tabular", valueFormatter: (p) => tlGoster(p.value as number) },
    { field: "ise_giris", headerName: "İşe giriş", width: 105, valueFormatter: (p) => tarihGoster(p.value as string) },
    { field: "isten_cikis", headerName: "Çıkış", width: 105, valueFormatter: (p) => tarihGoster(p.value as string) },
    {
      field: "onerilenCikis", headerName: "Önerilen çıkış", width: 120, valueFormatter: (p) => tarihGoster(p.value as string),
      tooltipValueGetter: (p) => (p.data?.onerilenCikisKaynagi ? `Aynı kişi ${p.data.onerilenCikisKaynagi} tarihinde başka firmada girmiş; giriş − 1 gün` : ""),
    },
    { field: "son_donem", headerName: "Son ay", width: 85 },
    {
      field: "aktarim_devir_kurus", headerName: "Devir GV matrahı", width: 135, ...SAYI_KOLONU, cellClass: "tabular",
      valueFormatter: (p) => tlGoster(p.value as number), headerTooltip: "Başlangıç ayına devreden kümülatif gelir vergisi matrahı",
    },
    {
      field: "aktarim_au_devir_kurus", headerName: "Devir A.Ü. matrahı", width: 140, ...SAYI_KOLONU, cellClass: "tabular",
      valueFormatter: (p) => tlGoster(p.value as number),
    },
    {
      colId: "not", headerName: "Değişecek / not", flex: 1, minWidth: 200,
      valueGetter: (p) => [...(p.data?.farklar ?? []), ...(p.data?.uyarilar ?? [])].join(", "),
      tooltipValueGetter: (p) => p.value as string,
    },
  ], []);
  const kolonlar = useMemo(() => yerSutunlariniSirala(kolonlarTaban, (k) => k.field as string | undefined, "sube_kod", "lokasyon_ad", gosterim), [kolonlarTaban, gosterim]);

  const aktar = async () => {
    if (!veri) return;
    const tcSet = new Set(secilenTcler);
    const secilen = veri.personeller.filter((p) => tcSet.has(aktarimAnahtari(p)) && p.firmaId !== null)
      .map((p) => (cikisOnayi && p.onerilenCikis && !p.isten_cikis ? { ...p, isten_cikis: p.onerilenCikis } : p));
    if (!secilen.length) return;
    setUygulaniyor(true);
    try {
      const r = await window.api["aktarim:uygula"](firma?.id ?? null, veri.baslangic, veri.subeler, secilen);
      toast.success(`Aktarıldı: ${r.eklenen} yeni, ${r.guncellenen} güncellendi${r.subeEklenen ? `, ${r.subeEklenen} şube eklendi` : ""}`, {
        description: "Aktarım öncesi veritabanı yedeği alındı (Ayarlar > Yedekler).",
      });
      await onizle(veri.baslangic);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setUygulaniyor(false);
    }
  };

  /** Seçili ve yazılacak (firması belli) satırların firma başına dağılımı: onay penceresi bunu söyler. */
  const secilenDagilim = useMemo(() => {
    const m = new Map<string, number>();
    const k = new Set(secilenTcler);
    for (const p of veri?.personeller ?? []) if (k.has(aktarimAnahtari(p)) && p.firmaId !== null) m.set(p.firmaKod ?? firma?.unvan ?? "", (m.get(p.firmaKod ?? firma?.unvan ?? "") ?? 0) + 1);
    return [...m.entries()].map(([kod, n]) => `${kod}: ${n}`).join(", ");
  }, [veri, secilenTcler, firma]);

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Zirve Aktarımı</h1>
          <p className="text-sm text-muted-foreground">
            Hedef firma: <b>{firma ? firma.unvan : "Tüm firmalar"}</b> · Sütun eşleştirmeli Zirve bordro Excel aktarımı
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void dosyaSec()} disabled={okunuyor || uygulaniyor}>
            {okunuyor ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} {dosya ? "Başka dosya" : "Excel seç"}
          </Button>
          {veri && !saltOkunur && veri.personeller.some((p) => p.onerilenCikis) && (
            <label className="flex items-center gap-1.5 text-xs" title="Excel'de çıkışı olmayan ama aynı kişinin başka firmada sonradan girdiği kartlara, o girişten bir gün önceki tarih çıkış olarak yazılır. İşaretlemezseniz çıkış yazılmaz.">
              <input type="checkbox" checked={cikisOnayi} onChange={(e) => setCikisOnayi(e.target.checked)} />
              Önerilen çıkışları uygula ({veri.personeller.filter((p) => p.onerilenCikis).length})
            </label>
          )}
          {veri && !saltOkunur && (
            <Button size="sm" onClick={() => setOnay(true)} disabled={!secilenTcler.length || onizleniyor || uygulaniyor}>
              {uygulaniyor ? <Loader2 className="animate-spin" /> : <Upload />} Aktar ({secilenTcler.length})
            </Button>
          )}
        </div>
      </div>

      {!dosya && !okunuyor && (
        <div className="rounded-lg border border-dashed p-8 text-sm text-muted-foreground">
          <p className="mb-2 font-medium text-foreground">Nasıl çalışır?</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Zirve'den aldığınız bordro Excel dosyasını seçin (sayfa ve başlık satırını seçebilirsiniz).</li>
            <li>Program Zirve sütunlarını otomatik tahmin edip önerir; istediğiniz alanı değiştirebilir veya şablon olarak kaydedebilirsiniz.</li>
            <li>Eşleştirme tamamlanınca personel kartları, çalışma lokasyonu, önceki dönemler ve devreden matrahlar önizlenir.</li>
            <li>Seçtiklerinizi "Aktar" ile yazın; öncesinde otomatik veritabanı yedeği alınır.</li>
          </ol>
        </div>
      )}
      {okunuyor && !dosya && (
        <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Excel başlıkları okunuyor…
        </div>
      )}

      {dosya && yol && (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-muted/30 px-4 py-2 text-sm">
            <span>
              <span className="text-muted-foreground">Dosya:</span> {dosya.dosya} ({dosya.satirSayisi.toLocaleString("tr-TR")} satır)
            </span>
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">Sayfa:</span>
              <Secim
                className="w-40"
                deger={dosya.sayfa}
                secenekler={dosya.sayfalar}
                degisti={(v) => v && v !== dosya.sayfa && void oku(yol, v, dosya.baslikSatiri)}
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">Başlık satırı:</span>
              <Input
                className="h-8 w-16"
                inputMode="numeric"
                value={baslikSatiri}
                onChange={(e) => setBaslikSatiri(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={() => {
                  const n = Number(baslikSatiri);
                  if (Number.isInteger(n) && n >= 1 && n !== dosya.baslikSatiri) void oku(yol, dosya.sayfa, n);
                  else setBaslikSatiri(String(dosya.baslikSatiri));
                }}
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">Başlangıç ayı:</span>
              <Input
                type="month"
                className="h-8 w-36"
                value={baslangic}
                onChange={(e) => setBaslangic(e.target.value)}
                onBlur={() => {
                  if (baslangic && veri && baslangic !== veri.baslangic) void onizle(baslangic);
                }}
              />
            </label>
            <ZirveSablonCubugu
              sablonlar={sablonlar}
              sablonAdi={sablonAdi}
              setSablonAdi={setSablonAdi}
              sablonUygula={sablonUygula}
              sablonKaydet={sablonKaydet}
              sablonSil={sablonSil}
              oneriyeSifirla={() => {
                setSablonAdi("");
                setEslesme(oneriHazirla(dosya));
              }}
              eslesmeVar={Object.keys(eslesme).length > 0}
              saltOkunur={saltOkunur}
            />
            <LokasyonEslesmeSecici
              kaynaklar={lokasyonKaynaklari}
              seciliId={lokasyonKaynakId}
              degisti={setLokasyonKaynakId}
              varsayilanAd="Zirve"
            />
          </div>

          <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <TabsList>
                <TabsTrigger value="eslestirme">
                  1. Sütun eşleştirme{zorunluEksikler.length ? ` (${zorunluEksikler.length} eksik)` : ""}
                </TabsTrigger>
                <TabsTrigger value="onizleme" disabled={!veri}>
                  2. Önizleme ve aktarım{veri ? ` (${veri.personeller.length})` : ""}
                </TabsTrigger>
              </TabsList>
              {onizleniyor && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Önizleme hazırlanıyor…
                </span>
              )}
              {veri && (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={DURUM_RENK.YENİ}>{sayac.YENİ} yeni</Badge>
                  <Badge variant="outline" className={DURUM_RENK.GÜNCELLE}>{sayac.GÜNCELLE} güncellenecek</Badge>
                  <Badge variant="outline">{sayac.AYNI} aynı</Badge>
                  {sekme === "eslestirme" && (
                    <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => setSekme("onizleme")}>
                      Önizlemeye geç <ArrowRight className="size-3.5" />
                    </Button>
                  )}
                </div>
              )}
            </div>

            {zorunluEksikler.length > 0 && (
              <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
                Önizleme için şu zorunlu alanları eşleştirin veya sabit değer verin: <b>{zorunluEksikler.join(", ")}</b>
              </div>
            )}

            <TabsContent value="eslestirme" className="flex min-h-0 flex-1 flex-col">
              <ZirveEslesmeTablosu
                alanlar={ZIRVE_AKTARIM_ALANLARI}
                dosya={dosya}
                eslesme={eslesme}
                oneri={dosya.oneri}
                degisti={alanDegistir}
                sabitListeler={sabitListeler}
              />
            </TabsContent>

            <TabsContent value="onizleme" className="flex min-h-0 flex-1 flex-col gap-2">
              {veri && (
                <>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                    <span>
                      <span className="text-muted-foreground">Dönemler:</span> {veri.donemler[0]} – {veri.sonDonem} (
                      {veri.satirSayisi.toLocaleString("tr-TR")} satır)
                    </span>
                    {yerSecici}
                    <label className="flex items-center gap-2">
                      <Checkbox checked={cikanlar} onCheckedChange={(c) => setCikanlar(c === true)} /> Başlangıç ayından önce çıkanları göster
                    </label>
                    <span className="text-muted-foreground">
                      Devir: başlangıç ayı Ocak ise 0; değilse aynı yılın son Excel satırındaki devir + GV matrahı.
                    </span>
                  </div>

                  {veri.firmaOzeti && (
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="py-1 text-muted-foreground">Firmalara göre:</span>
                      {veri.firmaOzeti.map((f) => (
                        <span key={f.firmaId ?? "yok"} className={`rounded border px-2 py-1 ${f.firmaId === null ? "border-amber-300 bg-amber-50 text-amber-900" : ""}`}
                          title={f.firmaId === null ? "Firması belirlenemeyen satırlar; Firma sütunundan seçilene kadar yazılmaz" : undefined}>
                          {f.firmaKod} · {f.kisi} kişi{f.firmaId !== null ? ` (${f.yeni} yeni, ${f.guncelle} güncelle, ${f.ayni} aynı)` : ""}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="py-1 text-muted-foreground">Şubeler:</span>
                    {veri.subeler.map((s) => {
                      const oranDegisiyor = Boolean(s.subeId && s.oranTespit && s.mevcutOran && s.mevcutOran !== s.isveren_istisna_orani);
                      return (
                        <span
                          key={s.kod}
                          className={`rounded border px-2 py-1 ${!s.subeId
                            ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950"
                            : oranDegisiyor
                              ? "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950"
                              : ""}`}
                          title={!s.subeId
                            ? `Yeni şube eklenecek: "Şube ${s.kod}", işveren istisnası %${Number(s.isveren_istisna_orani) * 100}`
                            : oranDegisiyor
                              ? `İşveren istisna oranı güncellenecek: %${Number(s.mevcutOran) * 100} → %${Number(s.isveren_istisna_orani) * 100}`
                              : "Mevcut şube"}
                        >
                          {s.kod} {s.ad ?? "(yeni)"} · {s.personelSayisi} kişi ·{" "}
                          {oranDegisiyor
                            ? `%${Number(s.mevcutOran) * 100} → %${Number(s.isveren_istisna_orani) * 100}`
                            : `%${Number(s.isveren_istisna_orani) * 100}`}
                        </span>
                      );
                    })}
                  </div>

                  {veri.uyarilar.length > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                      {veri.uyarilar.join(" ")}
                    </div>
                  )}

                  <VeriTablosu<AktarimKisi>
                    baslik="Zirve Aktarım Önizleme"
                    aramaYerTutucu="Ad, soyad, TC, şube ara…"
                    rowData={gorunen}
                    columnDefs={kolonlar}
                    defaultColDef={{ sortable: true, filter: true, resizable: true }}
                    getRowId={(p) => aktarimAnahtari(p.data)}
                    rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false }}
                    selectionColumnDef={{ pinned: "left", width: 40 }}
                    onGridReady={(e) => setGrid(e.api)}
                    onGridPreDestroyed={() => setGrid(null)}
                    onFirstDataRendered={(e) => secimiYansit(e.api)}
                    onRowDataUpdated={(e) => secimiYansit(e.api)}
                    onSelectionChanged={(e) => {
                      if (e.source.startsWith("api") || e.source === "rowDataChanged") return;
                      const gorunur = new Set(gorunen.map(aktarimAnahtari));
                      setSecilenTcler((onceki) => [
                        ...onceki.filter((tc) => !gorunur.has(tc)),
                        ...e.api.getSelectedRows().map(aktarimAnahtari),
                      ]);
                    }}
                    getRowClass={(p) => (p.data?.isten_cikis ? "text-muted-foreground" : undefined)}
                    tooltipShowDelay={300}
                    overlayNoRowsTemplate="Personel yok"
                  />
                </>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}

      <Onay
        acik={onay}
        kapat={() => setOnay(false)}
        baslik={`${secilenTcler.length} personel aktarılsın mı?`}
        aciklama={`${firma ? `${firma.unvan} firmasına` : `Firma bazında (${secilenDagilim})`} yazılır. Başlangıç ayı ${veri?.baslangic ?? ""}: eşleştirilen alanlar Zirve'ye göre güncellenir; ad/soyad, iletişim alanları ve eşleştirilmemiş isteğe bağlı kart alanları korunur. Öncesinde otomatik yedek alınır.${cikisOnayi && veri?.personeller.some((p) => p.onerilenCikis) ? ` Önerilen çıkış tarihleri (${veri.personeller.filter((p) => p.onerilenCikis).length} kişi) onayınızla karta yazılacak.` : ""}`}
        onayMetni="Aktar"
        onayla={aktar}
      />
    </div>
  );
}

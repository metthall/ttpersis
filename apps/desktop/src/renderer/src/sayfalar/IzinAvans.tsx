/**
 * İzin & Avans: izin kayıtları (prim gününe otomatik yansır), avanslar (kesinti ayında AVANS KESİNTİSİ olur)
 * ve yıllık izin hakkı / bakiyesi.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Building2, ChevronLeft, ChevronRight, Pencil, Plus, Trash2, User } from "lucide-react";
import { iseDonus } from "@bordro/db/tatil";
import type { PersonelBaglami, YillikIzinDurumu } from "@bordro/db/tipler";
import { IZIN_KULLANIMI_ADI, IZIN_TURLERI, IZIN_TURU_ADI, type IzinKullanimi, type Avans, type Izin, type Personel } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { izinPanelSekmeleri, type Odak } from "./izin/IzinPanel";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim } from "@/components/Secim";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { DosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { islemIzni } from "../lib/alan-izin";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import type { BelgeHedef } from "@bordro/db/belge-okuyucu";
import { kurustanMetin, metindenKurus, tarihGoster } from "@/lib/dogrulama";
import { donemAdi } from "@/lib/donem";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { useCalisma, useGosterim } from "../calisma";
import { baglamKolonlari } from "@/lib/baglam-kolon";
import { kullaniciIzinleri } from "../moduller";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";

type IzinSatiri = Izin & PersonelBaglami;
type AvansSatiri = Avans & PersonelBaglami;

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const gunMetni = (g: number) => String(g).replace(".", ",");
/** Ödeme seçeneği ve işbaşı tarihi yalnız sunucu sürümündedir (masaüstü veritabanında karşılığı yok). */
const sunucuda = () => kullaniciIzinleri() !== null;
const odemeMi = (i?: Partial<Izin> | null) => i?.kullanim === "ÖDEME";
const DUSEN = new Set(["RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"]);

const satirYeri = (s: { firma_kod?: string; sube_kod?: string | null; lokasyon_ad?: string | null }) => ({ sgk: s.sube_kod ? `${s.firma_kod ? `${s.firma_kod} · ` : ""}${s.sube_kod}` : null, kadro: s.lokasyon_ad });

export default function IzinAvans() {
  const saltOkunur = useSaltOkunur();
  const { firma, tumFirmalar, git, personelAc } = useCalisma();
  const [gosterim] = useGosterim();
  const [yil, setYil] = useState(() => Number(bugun().slice(0, 4)));
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [tumIzinler, setIzinler] = useState<IzinSatiri[]>([]);
  const [tumAvanslar, setAvanslar] = useState<AvansSatiri[]>([]);
  const [tumYillik, setYillik] = useState<YillikIzinDurumu[]>([]);
  const panel = useSagPanel("izin", "kayit", false, true);
  const [odak, setOdak] = useState<Odak>(null);
  const [izinForm, setIzinForm] = useState<Partial<Izin> | null>(null);
  const [avansForm, setAvansForm] = useState<Partial<Avans> | null>(null);
  const [silinecek, setSilinecek] = useState<{ tablo: "izin" | "avans"; id: number; ad: string } | null>(null);

  const izinGorur = islemIzni("izin.oku"), avansGorur = islemIzni("avans.oku");
  const yukle = useCallback(async () => {
    const firmaId = firma?.id ?? null;
    const [p, i, a, y] = await Promise.all([
      window.api["kayit:liste"]("personel", firmaId ? { firma_id: firmaId } : {}, ["soyad", "ad"]),
      // İzni olmayan liste hiç istenmez (biri yoksa diğeri yine görünür)
      izinGorur ? window.api["izin:liste"](firmaId, yil) : Promise.resolve([] as IzinSatiri[]),
      avansGorur ? window.api["avans:liste"](firmaId, yil) : Promise.resolve([] as AvansSatiri[]),
      izinGorur ? window.api["izin:yillik"](firmaId, bugun()) : Promise.resolve([] as Awaited<ReturnType<Window["api"]["izin:yillik"]>>),
    ]);
    setPersoneller(p);
    setIzinler(i);
    setAvanslar(a);
    setYillik(y);
  }, [firma, yil, izinGorur, avansGorur]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const sil = async () => {
    if (!silinecek) return;
    try {
      await window.api["kayit:sil"](silinecek.tablo, silinecek.id);
      toast.success("Silindi");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const { gecer, secici } = useYerSuzgeci(useMemo(() => [...tumIzinler, ...tumAvanslar, ...tumYillik].map(satirYeri), [tumIzinler, tumAvanslar, tumYillik]));
  const izinler = useMemo(() => tumIzinler.filter((s) => gecer(satirYeri(s))), [tumIzinler, gecer]);
  const avanslar = useMemo(() => tumAvanslar.filter((s) => gecer(satirYeri(s))), [tumAvanslar, gecer]);
  const yillik = useMemo(() => tumYillik.filter((s) => gecer(satirYeri(s))), [tumYillik, gecer]);

  const izinKolonlari = useMemo<ColDef<IzinSatiri>[]>(() => [
    { headerName: "Personel", valueGetter: (p) => `${p.data?.ad ?? ""} ${p.data?.soyad ?? ""}`, width: 190 },
    ...(sunucuda() ? [{ field: "form_no", headerName: "Form no", width: 175, cellClass: "font-mono" } satisfies ColDef<IzinSatiri>] : []),
    ...baglamKolonlari<IzinSatiri>(tumFirmalar, gosterim),
    { field: "tur", headerName: "Tür", width: 155, ...LISTE_SUZGEC, valueFormatter: (p) => IZIN_TURU_ADI[p.value as Izin["tur"]] ?? p.value },
    ...(sunucuda() ? [{
      headerName: "Kullanım", width: 165, ...LISTE_SUZGEC,
      valueGetter: (p) => (odemeMi(p.data) ? `Ödeme · ${donemAdi(p.data!.odeme_donemi!)}` : "İzin"),
    } satisfies ColDef<IzinSatiri>] : []),
    { field: "baslangic", headerName: "Başlangıç", width: 112, ...ORTA_KOLON, valueFormatter: (p) => (p.value ? tarihGoster(p.value as string) : "") },
    { field: "bitis", headerName: "Bitiş", width: 112, ...ORTA_KOLON, valueFormatter: (p) => (p.value ? tarihGoster(p.value as string) : "") },
    ...(sunucuda() ? [{ field: "isbasi", headerName: "İşbaşı", width: 112, ...ORTA_KOLON, valueFormatter: (p) => (p.value ? tarihGoster(p.value as string) : "") } satisfies ColDef<IzinSatiri>] : []),
    { field: "gun", headerName: "Gün", width: 84, ...SAYI_KOLONU, valueFormatter: (p) => gunMetni(p.value as number) },
    {
      headerName: "Bordroya etkisi", width: 170, ...LISTE_SUZGEC,
      valueGetter: (p) => (p.data && DUSEN.has(p.data.tur) ? "prim gününden düşer" : p.data?.tur === "YILLIK" ? "bakiyeden düşer" : "ücretli"),
    },
    { field: "aciklama", headerName: "Açıklama", flex: 1, minWidth: 150 },
  ], [tumFirmalar, gosterim]);
  const avansKolonlari = useMemo<ColDef<AvansSatiri>[]>(() => [
    { headerName: "Personel", valueGetter: (p) => `${p.data?.ad ?? ""} ${p.data?.soyad ?? ""}`, width: 190 },
    ...baglamKolonlari<AvansSatiri>(tumFirmalar, gosterim),
    { field: "tarih", headerName: "Veriliş", width: 112, ...ORTA_KOLON, valueFormatter: (p) => tarihGoster(p.value as string) },
    { field: "tutar_kurus", headerName: "Tutar", width: 130, ...SAYI_KOLONU, cellClass: "tabular", valueFormatter: (p) => kurustanMetin(p.value as number) },
    { field: "kesinti_donemi", headerName: "Kesileceği ay", width: 145, ...ORTA_KOLON, ...LISTE_SUZGEC, valueFormatter: (p) => donemAdi(p.value as string) },
    { field: "aciklama", headerName: "Açıklama", flex: 1, minWidth: 150 },
  ], [tumFirmalar, gosterim]);
  const yillikKolonlari = useMemo<ColDef<YillikIzinDurumu>[]>(() => [
    { headerName: "Personel", valueGetter: (p) => `${p.data?.ad ?? ""} ${p.data?.soyad ?? ""}`, width: 190 },
    ...baglamKolonlari<YillikIzinDurumu>(tumFirmalar, gosterim),
    { field: "baslangic", headerName: "Kıdem başlangıcı", width: 135, ...ORTA_KOLON, valueFormatter: (p) => tarihGoster(p.value as string) },
    { field: "kidemYili", headerName: "Kıdem (yıl)", width: 100, ...SAYI_KOLONU },
    { field: "devirGun", headerName: "Açılış bakiyesi", width: 125, ...SAYI_KOLONU, valueFormatter: (p) => (p.value ? gunMetni(p.value as number) : "") },
    { field: "hakEdilen", headerName: "Hak edilen", width: 110, ...SAYI_KOLONU },
    { field: "kullanilan", headerName: "Kullanılan", width: 110, ...SAYI_KOLONU, valueFormatter: (p) => gunMetni(p.value as number) },
    ...(sunucuda() ? [{ field: "odenen", headerName: "Bunun ödenen", width: 125, ...SAYI_KOLONU, valueFormatter: (p) => (p.value ? gunMetni(p.value as number) : "") } satisfies ColDef<YillikIzinDurumu>] : []),
    ...(sunucuda() ? [{
      field: "oncekiKartGun", headerName: "Önceki kartta", width: 125, ...SAYI_KOLONU, valueFormatter: (p) => (p.value ? gunMetni(p.value as number) : ""),
      headerTooltip: "Aynı kişinin önceki (kapanmış) kartlarında kullanılan ve parası ödenen yıllık izin günleri; Kullanılan'a dahildir",
      tooltipValueGetter: (p) => (p.data?.oncekiBelirsiz ?? []).join(" "),
      cellClass: (p) => (p.data?.oncekiBelirsiz?.length ? "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : ""),
    } satisfies ColDef<YillikIzinDurumu>] : []),
    {
      field: "kalan", headerName: "Kalan", width: 90, ...SAYI_KOLONU, valueFormatter: (p) => gunMetni(p.value as number),
      cellClass: (p) => ((p.value as number) < 0 ? "text-destructive font-semibold" : "font-semibold"),
    },
    {
      headerName: "Sonraki hak", flex: 1, minWidth: 160,
      valueGetter: (p) => (p.data ? `${tarihGoster(p.data.sonrakiHakTarihi)} · ${p.data.sonrakiHakGun} gün` : ""),
    },
  ], [tumFirmalar, gosterim]);
  const varsayilan = useMemo<ColDef>(() => ({ sortable: true, filter: true, resizable: true }), []);

  const yilSecici = (
    <div className="flex items-center gap-1">
      <Button size="icon" variant="outline" className="size-8" onClick={() => setYil((y) => y - 1)}><ChevronLeft /></Button>
      <span className="w-14 text-center text-sm font-medium tabular">{yil}</span>
      <Button size="icon" variant="outline" className="size-8" onClick={() => setYil((y) => y + 1)}><ChevronRight /></Button>
    </div>
  );

  const odakAd = odak?.tur === "izin" ? izinler.find((x) => x.id === odak.id) : odak?.tur === "avans" ? avanslar.find((x) => x.id === odak.id) : odak ? yillik.find((x) => x.personelId === odak.id) : undefined;
  const duzenle = odak?.tur === "izin" ? izinler.find((x) => x.id === odak.id) : undefined, duzenleAvans = odak?.tur === "avans" ? avanslar.find((x) => x.id === odak.id) : undefined;
  const odakla = (tur: "izin" | "avans" | "yillik", id: (r: never) => number | undefined) => ({ onCellFocused: (e: { rowIndex: number | null; api: { getDisplayedRowAtIndex: (i: number) => { data?: unknown } | undefined } }) => { const r = e.rowIndex === null ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex)?.data; const k = r ? id(r as never) : undefined; if (k) setOdak({ tur, id: k }); }, onCellClicked: () => panel.satirdan() });
  return (
    <PanelKabuk panel={panel} sekmeler={izinPanelSekmeleri({ izinler, avanslar, yillik, odak, yil })} baglam={odakAd ? <b>{odakAd.ad} {odakAd.soyad}</b> : <span className="text-muted-foreground">{yil}</span>}
      eylemler={saltOkunur ? undefined : [...(duzenle ? [{ ad: "Düzenle", birincil: true, onClick: () => setIzinForm(duzenle) }] : []), ...(duzenleAvans ? [{ ad: "Düzenle", birincil: true, onClick: () => setAvansForm(duzenleAvans) }] : [])]} className="h-full">
    <div className="flex h-full min-h-0 flex-col gap-3 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
        <h1 className="text-xl font-semibold tracking-tight">İzin & Avans</h1>
        <p className="text-sm text-muted-foreground">
          {firma ? firma.unvan : "Tüm firmalar"} · Ücretsiz izin, rapor ve devamsızlık prim gününü; avanslar kesileceği ayın bordrosunu otomatik etkiler.
        </p>
        </div>
        <PanelDugmesi panel={panel} className="size-8" />
      </div>

      <Tabs defaultValue={izinGorur ? "izin" : "avans"} className="min-h-0 flex-1">
        <div className="flex flex-wrap items-center gap-3">
        <TabsList>
          {izinGorur && <TabsTrigger value="izin">İzinler ({izinler.length})</TabsTrigger>}
          {avansGorur && <TabsTrigger value="avans">Avanslar ({avanslar.length})</TabsTrigger>}
          {izinGorur && <TabsTrigger value="yillik">Yıllık izin bakiyesi</TabsTrigger>}
        </TabsList>
        {secici}
        </div>

        <TabsContent value="izin" className="flex min-h-0 flex-col gap-2">
          <Arac yilSecici={yilSecici} saltOkunur={saltOkunur} ekle={() => setIzinForm({ tur: "YILLIK" })} ekleYazi="İzin ekle" hedef="izin" />
          <VeriTablosu<IzinSatiri>
            {...odakla("izin", (r: IzinSatiri) => r.id)}
            baslik={`İzinler — ${yil}`}
            aramaYerTutucu="Personel, tür, açıklama ara…"
            rowData={izinler}
            columnDefs={izinKolonlari}
            defaultColDef={varsayilan}
            getRowId={(p) => String(p.data.id)}
            overlayNoRowsTemplate="Bu yıl izin kaydı yok"
            onRowDoubleClicked={(e) => !saltOkunur && e.data && setIzinForm(e.data)}
            satirMenusu={({ satir }) => (!saltOkunur ? [
              { etiket: "Düzenle", ikon: Pencil, onClick: () => setIzinForm(satir) },
              { tur: "ayrac" },
              { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek({ tablo: "izin", id: satir.id, ad: "izin kaydı" }) },
            ] : [])}
          />
          <Ipucu metin="Düzenlemek için satıra çift tıklayın." />
        </TabsContent>

        <TabsContent value="avans" className="flex min-h-0 flex-col gap-2">
          <Arac yilSecici={yilSecici} saltOkunur={saltOkunur} ekleYazi="Avans ekle" hedef="avans"
            ekle={() => setAvansForm({ tarih: bugun(), kesinti_donemi: bugun().slice(0, 7) })} />
          <VeriTablosu<AvansSatiri>
            {...odakla("avans", (r: AvansSatiri) => r.id)}
            baslik={`Avanslar — ${yil}`}
            aramaYerTutucu="Personel, dönem, açıklama ara…"
            rowData={avanslar}
            columnDefs={avansKolonlari}
            defaultColDef={varsayilan}
            getRowId={(p) => (p.data.id ? String(p.data.id) : "toplam")}
            overlayNoRowsTemplate="Bu yıl avans yok"
            onRowDoubleClicked={(e) => !saltOkunur && e.data?.id && setAvansForm(e.data)}
            pinnedBottomRowData={avanslar.length ? [{ tutar_kurus: avanslar.reduce((t, a) => t + a.tutar_kurus, 0), soyad: "TOPLAM", ad: "" } as AvansSatiri] : []}
            satirMenusu={({ satir }) => (!saltOkunur && satir.id ? [
              { etiket: "Düzenle", ikon: Pencil, onClick: () => setAvansForm(satir) },
              { tur: "ayrac" },
              { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek({ tablo: "avans", id: satir.id, ad: "avans" }) },
            ] : [])}
          />
          <Ipucu metin="Düzenlemek için satıra çift tıklayın. Avans, seçilen ayın bordrosunda AVANS KESİNTİSİ sütununa gelir." />
        </TabsContent>

        <TabsContent value="yillik" className="flex min-h-0 flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {tarihGoster(bugun())} itibarıyla. Hak: 1–5. yıl 14, 6–14. yıl 20, 15+ yıl 26 iş günü (18 yaş altı / 50 yaş üstü en az 20).
            Kıdem başlangıcı boşsa işe giriş alınır. Program öncesi bakiye için personel kartında "yıllık izin açılış bakiyesi" girin.
          </p>
          {yillik.some((y) => y.oncekiBelirsiz?.length) && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
              <p className="mb-1 font-medium">Önceki kartın izin ödemesi anlaşılamadı (tahmin yürütülmedi):</p>
              <ul className="list-disc pl-5">
                {yillik.filter((y) => y.oncekiBelirsiz?.length).slice(0, 8).map((y) => (
                  <li key={y.personelId}><b>{y.ad} {y.soyad}</b>: {y.oncekiBelirsiz!.join(" ")}</li>
                ))}
              </ul>
            </div>
          )}
          <VeriTablosu<YillikIzinDurumu>
            {...odakla("yillik", (r: YillikIzinDurumu) => r.personelId)}
            baslik="Yıllık İzin Bakiyesi"
            aramaYerTutucu="Personel ara…"
            rowData={yillik}
            columnDefs={yillikKolonlari}
            defaultColDef={varsayilan}
            getRowId={(p) => String(p.data.personelId)}
            overlayNoRowsTemplate="Çalışan personel yok"
            satirMenusu={({ satir }) => [
              { etiket: "Personel kartını aç", ikon: User, onClick: () => personelAc(satir.personelId) },
            ]}
          />
        </TabsContent>
      </Tabs>

      {izinForm && (
        <IzinDialog kayit={izinForm} personeller={personeller} kapat={() => setIzinForm(null)}
          sil={izinForm.id ? () => { setSilinecek({ tablo: "izin", id: izinForm.id!, ad: "izin kaydı" }); setIzinForm(null); } : undefined}
          kaydedildi={() => { setIzinForm(null); void yukle(); }} />
      )}
      {avansForm && (
        <AvansDialog kayit={avansForm} personeller={personeller} kapat={() => setAvansForm(null)}
          sil={avansForm.id ? () => { setSilinecek({ tablo: "avans", id: avansForm.id!, ad: "avans" }); setAvansForm(null); } : undefined}
          kaydedildi={() => { setAvansForm(null); void yukle(); }} />
      )}
      <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={`Bu ${silinecek?.ad ?? "kayıt"} silinsin mi?`}
        aciklama="Taslak bordrolar otomatik güncellenir; kilitli aya düşen kayıt silinemez." onayla={sil} />
    </div>
    </PanelKabuk>
  );
}

function Arac({ yilSecici, saltOkunur, ekle, ekleYazi, hedef }: { yilSecici: ReactNode; saltOkunur: boolean; ekle: () => void; ekleYazi: string; hedef: BelgeHedef }) {
  return (
    <div className="flex items-center justify-between">
      {yilSecici}
      {!saltOkunur && <div className="flex gap-2"><DosyadanAl hedefler={[hedef]} /><Button size="sm" onClick={ekle}><Plus /> {ekleYazi}</Button></div>}
    </div>
  );
}

const Ipucu = ({ metin }: { metin: string }) => <p className="text-xs text-muted-foreground">{metin}</p>;

interface DialogProps<T> {
  kayit: Partial<T>;
  personeller: Personel[];
  kapat: () => void;
  sil?: () => void;
  kaydedildi: () => void;
}

function Alan({ etiket, children, ipucu }: { etiket: string; children: ReactNode; ipucu?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs">{etiket}</Label>
      {children}
      {ipucu && <p className="text-xs text-muted-foreground">{ipucu}</p>}
    </div>
  );
}

function IzinDialog({ kayit, personeller, kapat, sil, kaydedildi }: DialogProps<Izin>) {
  const [f, setF] = useState<Partial<Izin>>(kayit);
  const [gun, setGun] = useState(kayit.gun !== undefined ? gunMetni(kayit.gun) : "");
  const [gunElle, setGunElle] = useState(kayit.id !== undefined);
  const [bakiye, setBakiye] = useState<YillikIzinDurumu | null>(null);
  const { firma } = useCalisma();
  const web = sunucuda();
  const odeme = odemeMi(f);
  const [isbasiElle, setIsbasiElle] = useState(!!kayit.isbasi);
  const isbasi = isbasiElle ? f.isbasi ?? "" : f.bitis ? iseDonus(f.bitis) : "";

  useEffect(() => {
    if (odeme || gunElle || !f.tur || !f.baslangic || !f.bitis) return;
    void window.api["izin:gunOner"](f.tur, f.baslangic, f.bitis).then((g) => setGun(gunMetni(g)));
  }, [f.tur, f.baslangic, f.bitis, gunElle, odeme]);
  useEffect(() => {
    if (!f.personel_id || f.tur !== "YILLIK") return setBakiye(null);
    void window.api["izin:yillik"](firma?.id ?? null, f.baslangic || bugun(), f.personel_id).then((d) => setBakiye(d[0] ?? null));
  }, [firma, f.personel_id, f.tur, f.baslangic]);

  const kaydet = async () => {
    const g = Number(gun.replace(",", "."));
    if (!f.personel_id) return toast.error("Personel seçin");
    if (odeme ? !f.odeme_donemi : !f.baslangic || !f.bitis) return toast.error(odeme ? "Ödeme ayını girin" : "Başlangıç ve bitiş tarihi girin");
    if (!gun.trim() || !Number.isFinite(g) || g < 0 || (odeme && !g)) return toast.error("Gün sayısı geçersiz");
    if (web && !odeme && isbasi && isbasi < f.bitis!) return toast.error("İşbaşı tarihi izin bitişinden önce olamaz");
    const veri = {
      personel_id: f.personel_id, tur: f.tur, baslangic: odeme ? null : f.baslangic, bitis: odeme ? null : f.bitis, gun: g, aciklama: f.aciklama || null,
      ...(web ? { kullanim: f.kullanim ?? "İZİN", isbasi: odeme ? null : isbasi || null, odeme_donemi: odeme ? f.odeme_donemi : null } : {}),
    };
    try {
      if (f.id) await window.api["kayit:guncelle"]("izin", f.id, veri);
      else await window.api["kayit:ekle"]("izin", veri);
      toast.success("İzin kaydedildi");
      kaydedildi();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{f.id ? "İzni düzenle" : "Yeni izin"}</DialogTitle>
          <DialogDescription>{f.form_no && <span className="mr-2 font-mono text-foreground">{f.form_no}</span>}Ücretsiz izin, rapor ve devamsızlık o ayın prim gününü otomatik düşürür.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Alan etiket="Personel">
            <PersonelSecici personeller={personeller} deger={f.personel_id ?? null} degisti={(id) => setF({ ...f, personel_id: id ?? undefined })} devreDisi={!!f.id} />
          </Alan>
          <Alan etiket="İzin türü">
            <Secim deger={f.tur ?? null} degisti={(t) => setF({ ...f, tur: (t ?? "YILLIK") as Izin["tur"], ...(t !== "YILLIK" && odeme ? { kullanim: "İZİN" as const } : {}) })}
              secenekler={IZIN_TURLERI.filter((t) => web || t !== "ALACAK").map((t) => ({ deger: t, etiket: IZIN_TURU_ADI[t] }))} />
          </Alan>
          {web && f.tur === "YILLIK" && (
            <Alan etiket="İzin kullanım tipi" ipucu={odeme ? "İzin kullanılmadı, parası ödendi. Gün bakiyeden düşer, prim gününü değiştirmez. Tutar bordroya kendiliğinden yazılmaz." : undefined}>
              <Secim deger={f.kullanim ?? "İZİN"} secenekler={Object.entries(IZIN_KULLANIMI_ADI).map(([deger, etiket]) => ({ deger, etiket }))}
                degisti={(v) => setF({ ...f, kullanim: (v ?? "İZİN") as IzinKullanimi, odeme_donemi: f.odeme_donemi ?? (f.baslangic || bugun()).slice(0, 7) })} />
            </Alan>
          )}
          {odeme ? (
            <div className="grid grid-cols-2 gap-3">
              <Alan etiket="Ödeme ayı">
                <Input type="month" className="h-8" value={f.odeme_donemi ?? ""} onChange={(e) => setF({ ...f, odeme_donemi: e.target.value })} />
              </Alan>
              <Alan etiket="Ödenen gün">
                <Input className="h-8 tabular" value={gun} onChange={(e) => { setGun(e.target.value); setGunElle(true); }} />
              </Alan>
            </div>
          ) : <div className={web ? "grid grid-cols-2 gap-3" : "grid grid-cols-3 gap-3"}>
            <Alan etiket="Başlangıç">
              <Input type="date" className="h-8" value={f.baslangic ?? ""} onChange={(e) => setF({ ...f, baslangic: e.target.value, bitis: f.bitis && f.bitis >= e.target.value ? f.bitis : e.target.value })} />
            </Alan>
            <Alan etiket="Bitiş (dahil)">
              <Input type="date" className="h-8" value={f.bitis ?? ""} min={f.baslangic ?? undefined} onChange={(e) => { setF({ ...f, bitis: e.target.value }); setIsbasiElle(false); }} />
            </Alan>
            <Alan etiket={f.tur === "YILLIK" ? "İş günü" : "Gün"}>
              <Input className="h-8 tabular" value={gun} onChange={(e) => { setGun(e.target.value); setGunElle(true); }} />
            </Alan>
            {web && (
              <Alan etiket="İşbaşı tarihi">
                <Input type="date" className="h-8" value={isbasi} min={f.bitis ?? undefined} onChange={(e) => { setF({ ...f, isbasi: e.target.value }); setIsbasiElle(!!e.target.value); }} />
              </Alan>
            )}
          </div>}
          {odeme && bakiye && <p className="text-xs text-muted-foreground">Kalan hak: <b className={bakiye.kalan < 0 ? "text-destructive" : "text-foreground"}>{gunMetni(bakiye.kalan)} gün</b>.</p>}
          {f.tur === "YILLIK" && !odeme && (
            <p className="text-xs text-muted-foreground">
              İş günü önerisi: Pazar ve resmi/dini bayramlar hariç, Cumartesi dahil. Gerekirse elle düzeltin
              {gunElle && <> · <button className="underline" onClick={() => setGunElle(false)}>öneriye dön</button></>}.
              {bakiye && <> Kalan hak: <b className={bakiye.kalan < 0 ? "text-destructive" : "text-foreground"}>{gunMetni(bakiye.kalan)} gün</b>.</>}
            </p>
          )}
          <Alan etiket="Açıklama">
            <Input className="h-8" value={f.aciklama ?? ""} onChange={(e) => setF({ ...f, aciklama: e.target.value })} />
          </Alan>
        </div>
        <DialogFooter className="sm:justify-between">
          {sil ? <Button variant="ghost" className="text-destructive" onClick={sil}><Trash2 /> Sil</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={kapat}>Vazgeç</Button>
            <Button onClick={() => void kaydet()}>{f.id ? <Pencil /> : <Plus />} Kaydet</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AvansDialog({ kayit, personeller, kapat, sil, kaydedildi }: DialogProps<Avans>) {
  const [f, setF] = useState<Partial<Avans>>(kayit);
  const [tutar, setTutar] = useState(kayit.tutar_kurus ? kurustanMetin(kayit.tutar_kurus) : "");

  const kaydet = async () => {
    let kurus: number;
    try {
      kurus = metindenKurus(tutar);
    } catch {
      return toast.error("Tutar geçersiz");
    }
    if (!f.personel_id) return toast.error("Personel seçin");
    if (kurus <= 0) return toast.error("Tutar sıfırdan büyük olmalı");
    if (!f.tarih || !f.kesinti_donemi) return toast.error("Tarih ve kesinti ayı gerekli");
    const veri = { personel_id: f.personel_id, tarih: f.tarih, tutar_kurus: kurus, kesinti_donemi: f.kesinti_donemi, aciklama: f.aciklama || null };
    try {
      if (f.id) await window.api["kayit:guncelle"]("avans", f.id, veri);
      else await window.api["kayit:ekle"]("avans", veri);
      toast.success("Avans kaydedildi");
      kaydedildi();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{f.id ? "Avansı düzenle" : "Yeni avans"}</DialogTitle>
          <DialogDescription>Avans, kesileceği ayın bordrosunda netten düşülür (AVANS KESİNTİSİ). Taksit için her ay ayrı kayıt girin.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Alan etiket="Personel">
            <PersonelSecici personeller={personeller} deger={f.personel_id ?? null} degisti={(id) => setF({ ...f, personel_id: id ?? undefined })} devreDisi={!!f.id} />
          </Alan>
          <div className="grid grid-cols-3 gap-3">
            <Alan etiket="Veriliş tarihi">
              <Input type="date" className="h-8" value={f.tarih ?? ""} onChange={(e) => setF({ ...f, tarih: e.target.value })} />
            </Alan>
            <Alan etiket="Tutar (TL)">
              <Input className="h-8 tabular" value={tutar} placeholder="0,00" onChange={(e) => setTutar(e.target.value)} />
            </Alan>
            <Alan etiket="Kesileceği ay">
              <Input type="month" className="h-8" value={f.kesinti_donemi ?? ""} onChange={(e) => setF({ ...f, kesinti_donemi: e.target.value })} />
            </Alan>
          </div>
          <Alan etiket="Açıklama">
            <Input className="h-8" value={f.aciklama ?? ""} onChange={(e) => setF({ ...f, aciklama: e.target.value })} />
          </Alan>
        </div>
        <DialogFooter className="sm:justify-between">
          {sil ? <Button variant="ghost" className="text-destructive" onClick={sil}><Trash2 /> Sil</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={kapat}>Vazgeç</Button>
            <Button onClick={() => void kaydet()}>{f.id ? <Pencil /> : <Plus />} Kaydet</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

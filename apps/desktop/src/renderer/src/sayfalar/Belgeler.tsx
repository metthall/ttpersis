/**
 * Belgeler (Faz 9): Word şablonundan belge üretme (personel seçimi, izin/avans kaydı, PDF, özlük dosyasına ekleme),
 * eksik özlük evrakı takibi (tüm firmalar birleşik), şablon yönetimi (genel / firmaya özel, Word'de aç, dosyayı değiştir, alan kontrolü) ve PDF araçları (birleştir, böl).
 */
import { FirmaBolumleri } from "@/components/FirmaBolumleri";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef, GridApi } from "ag-grid-community";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ClipboardList, Copy, FileCog, FileDown, FileInput, FilePlus2, FileText, Files, Plus, Scissors, Trash2, X } from "lucide-react";
import { BELGE_TURLERI, type Avans, type Izin, type Personel, type SablonBilgisi } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { SAYI_KOLONU } from "@/lib/grid";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";
import { OzlukTakip } from "./personel/OzlukTakip";

const tarihTr = (t: string | null) => (t ? t.split("-").reverse().join(".") : "");

export default function Belgeler() {
  const { firma } = useCalisma();
  return (
    <Tabs defaultValue="uret" className="flex h-full flex-col gap-3 p-6">
      <TabsList>
        <TabsTrigger value="uret"><FileText /> Belge üret</TabsTrigger>
        <TabsTrigger value="takip"><ClipboardList /> Eksik evrak</TabsTrigger>
        <TabsTrigger value="sablon"><FileCog /> Şablonlar</TabsTrigger>
        <TabsTrigger value="pdf"><Files /> PDF araçları</TabsTrigger>
      </TabsList>
      <TabsContent value="uret" className="flex min-h-0 flex-col">{firma ? <UretSekmesi /> : <FirmaBolumleri Sayfa={UretSekmesi} />}</TabsContent>
      <TabsContent value="takip" className="flex min-h-0 flex-col"><OzlukTakip /></TabsContent>
      <TabsContent value="sablon" className="flex min-h-0 flex-col">{firma ? <SablonSekmesi /> : <FirmaBolumleri Sayfa={SablonSekmesi} />}</TabsContent>
      <TabsContent value="pdf" className="min-h-0 overflow-y-auto"><PdfAraclari /></TabsContent>
    </Tabs>
  );
}

function useSablonlar() {
  const { firma } = useCalisma();
  const saltOkunur = useSaltOkunur();
  const [sablonlar, setSablonlar] = useState<SablonBilgisi[]>([]);
  const yukle = useCallback(async () => {
    if (!firma) return;
    setSablonlar(await window.api["sablon:liste"](firma.id));
  }, [firma]);
  useEffect(() => void yukle().catch((e) => toast.error(hataMesaji(e))), [yukle]);
  useVeriTazele(yukle);

  return { firma: firma!, saltOkunur, sablonlar, yukle };
}
/** İkisi de firma seçiliyken (ya da firma bölümü içinde) çizilir */
function UretSekmesi() {
  const { firma, saltOkunur, sablonlar } = useSablonlar();
  return <BelgeUret firmaId={firma.id} sablonlar={sablonlar.filter((s) => s.aktif === 1)} saltOkunur={saltOkunur} />;
}
function SablonSekmesi() {
  const { firma, saltOkunur, sablonlar, yukle } = useSablonlar();
  return <Sablonlar firmaId={firma.id} firmaKod={firma.kod} sablonlar={sablonlar} yukle={yukle} saltOkunur={saltOkunur} />;
}

/* ------------------------------------------------------------------ Belge üret */

function BelgeUret({ firmaId, sablonlar, saltOkunur }: { firmaId: number; sablonlar: SablonBilgisi[]; saltOkunur: boolean }) {
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [yerAdlari, setYerAdlari] = useState<{ sube: Map<number, string>; lokasyon: Map<number, string> }>({ sube: new Map(), lokasyon: new Map() });
  const [cikanlar, setCikanlar] = useState(false);
  const [ara, setAra] = useState("");
  const [sablonId, setSablonId] = useState<string | null>(null);
  const [secili, setSecili] = useState<number[]>([]);
  const [izinler, setIzinler] = useState<Izin[]>([]);
  const [avanslar, setAvanslar] = useState<Avans[]>([]);
  const [izinId, setIzinId] = useState<string | null>(null);
  const [avansId, setAvansId] = useState<string | null>(null);
  const [pdf, setPdf] = useState(true);
  const [ozluk, setOzluk] = useState(false);
  const [calisiyor, setCalisiyor] = useState(false);
  const [sonuc, setSonuc] = useState<{ klasor: string; dosyalar: string[]; hatalar: string[] } | null>(null);

  useEffect(() => {
    void window.api["kayit:liste"]("personel", { firma_id: firmaId }, ["soyad", "ad"]).then(setPersoneller, (e) => toast.error(hataMesaji(e)));
    void Promise.all([window.api["kayit:liste"]("sube", { firma_id: firmaId }, ["kod"]), window.api["kayit:liste"]("lokasyon", {}, ["kod"])]).then(([s, l]) =>
      setYerAdlari({ sube: new Map(s.map((x) => [x.id, x.ad])), lokasyon: new Map(l.map((x) => [x.id, x.ad])) }), (e) => toast.error(hataMesaji(e)));
  }, [firmaId]);
  const sablon = sablonlar.find((s) => String(s.id) === sablonId) ?? null;
  const tekKisi = secili.length === 1 ? secili[0]! : null;

  // Tek kişi seçiliyken izin / avans kayıtları (bu yıl ve geçen yıl)
  useEffect(() => {
    setIzinId(null);
    setAvansId(null);
    if (!tekKisi) { setIzinler([]); setAvanslar([]); return; }
    const y = new Date().getFullYear();
    void Promise.all([y, y - 1].map((yil) => window.api["izin:liste"](firmaId, yil))).then((l) =>
      setIzinler(l.flat().filter((i) => i.personel_id === tekKisi).sort((a, b) => (b.baslangic ?? b.odeme_donemi ?? "").localeCompare(a.baslangic ?? a.odeme_donemi ?? ""))));
    void Promise.all([y, y - 1].map((yil) => window.api["avans:liste"](firmaId, yil))).then((l) =>
      setAvanslar(l.flat().filter((a) => a.personel_id === tekKisi).sort((a, b) => b.tarih.localeCompare(a.tarih))));
  }, [tekKisi, firmaId]);

  const aktifler = useMemo(() => personeller.filter((p) => cikanlar || !p.isten_cikis), [personeller, cikanlar]);
  const yeri = useCallback((p: Personel) => ({ sgk: yerAdlari.sube.get(p.sube_id ?? 0), kadro: yerAdlari.lokasyon.get(p.lokasyon_id ?? 0) }), [yerAdlari]);
  const { gecer, secici } = useYerSuzgeci(useMemo(() => aktifler.map(yeri), [aktifler, yeri]));
  const gorunen = useMemo(() => aktifler.filter((p) => gecer(yeri(p))), [aktifler, gecer, yeri]);
  // Süzgeç dışında kalan kişi seçili kalıp belgesi üretilmesin
  useEffect(() => { const g = new Set(gorunen.map((p) => p.id)); setSecili((s) => (s.every((i) => g.has(i)) ? s : s.filter((i) => g.has(i)))); }, [gorunen]);
  const kolonlar = useMemo<ColDef<Personel>[]>(() => [
    { field: "sicil_no", headerName: "Sicil", width: 90, valueFormatter: (p) => (p.value as string) || "—" },
    { field: "ad", headerName: "Ad", flex: 1 },
    { field: "soyad", headerName: "Soyad", flex: 1 },
    { field: "gorev", headerName: "Görev", flex: 1 },
    { field: "ise_giris", headerName: "İşe giriş", width: 110, valueFormatter: (p) => tarihTr(p.value) },
    { field: "isten_cikis", headerName: "Çıkış", width: 110, valueFormatter: (p) => tarihTr(p.value) },
  ], []);

  const izinGerek = sablon?.tur === "İZİN FORMU";
  const avansGerek = sablon?.tur === "AVANS MAKBUZU";
  const uret = async () => {
    if (!sablon) return toast.warning("Şablon seçin");
    if (!secili.length) return toast.warning("Personel seçin");
    if ((izinGerek || avansGerek) && !tekKisi) return toast.warning(`${sablon.tur} için tek personel seçin`);
    if (izinGerek && !izinId) return toast.warning("İzin kaydını seçin");
    if (avansGerek && !avansId) return toast.warning("Avans kaydını seçin");
    setCalisiyor(true);
    try {
      const r = await window.api["belge:uret"]({
        sablonId: sablon.id, personelIdler: secili, izinId: izinId ? Number(izinId) : null, avansId: avansId ? Number(avansId) : null, pdf, ozluk,
      });
      if (!r) return;
      setSonuc(r);
      if (r.dosyalar.length) toast.success(`${r.dosyalar.length} belge üretildi`);
      if (r.hatalar.length) toast.error(`${r.hatalar.length} belge üretilemedi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setCalisiyor(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex min-h-0 flex-[3] flex-col gap-2">
        <div className="flex items-center gap-2">
          <Input placeholder="Ara…" value={ara} onChange={(e) => setAra(e.target.value)} className="h-8 w-60" />
          {secici}
          <label className="flex items-center gap-1.5 text-xs"><Checkbox checked={cikanlar} onCheckedChange={(v) => setCikanlar(v === true)} /> Çıkanları da göster</label>
          <span className="ml-auto text-xs text-muted-foreground">{secili.length} kişi seçili</span>
        </div>
        <VeriTablosu<Personel>
          baslik="Belge Üretimi — Personel Seçimi"
          arama={ara}
          aramaDegisti={setAra}
          aramaGizle
          aramaYerTutucu="Ad, soyad, şube, görev ara…"
          rowData={gorunen}
          columnDefs={kolonlar}
          defaultColDef={{ sortable: true, filter: true, resizable: true }}
          getRowId={(p) => String(p.data.id)}
          rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: true }}
          onSelectionChanged={(e) => setSecili((e.api as GridApi<Personel>).getSelectedRows().map((p) => p.id))}
          overlayNoRowsTemplate="Personel yok"
        />
      </div>
      <div className="flex w-80 shrink-0 flex-col gap-3 rounded-md border p-3 text-sm">
        <div className="space-y-1">
          <Label className="text-xs">Şablon</Label>
          <Secim deger={sablonId} degisti={setSablonId} yerTutucu="Şablon seçin"
            secenekler={sablonlar.map((s) => ({ deger: String(s.id), etiket: `${s.ad}${s.firma_id ? "" : " (genel)"}` }))} />
          {sablon && <p className="text-xs text-muted-foreground">{sablon.tur}</p>}
        </div>
        {izinGerek && (
          <div className="space-y-1">
            <Label className="text-xs">İzin kaydı</Label>
            {tekKisi ? (
              <Secim deger={izinId} degisti={setIzinId} yerTutucu={izinler.length ? "İzin seçin" : "Bu personelin izni yok"}
                secenekler={izinler.map((i) => ({ deger: String(i.id), etiket: i.kullanim === "ÖDEME" ? `Ödeme ${i.odeme_donemi} · ${i.tur} · ${i.gun} gün` : `${tarihTr(i.baslangic)} – ${tarihTr(i.bitis)} · ${i.tur} · ${i.gun} gün${i.form_no ? ` · ${i.form_no}` : ""}` }))} />
            ) : <p className="text-xs text-muted-foreground">İzin formu için tek personel seçin.</p>}
          </div>
        )}
        {avansGerek && (
          <div className="space-y-1">
            <Label className="text-xs">Avans kaydı</Label>
            {tekKisi ? (
              <Secim deger={avansId} degisti={setAvansId} yerTutucu={avanslar.length ? "Avans seçin" : "Bu personelin avansı yok"}
                secenekler={avanslar.map((a) => ({ deger: String(a.id), etiket: `${tarihTr(a.tarih)} · ${tl(a.tutar_kurus / 100)}` }))} />
            ) : <p className="text-xs text-muted-foreground">Avans makbuzu için tek personel seçin.</p>}
          </div>
        )}
        <label className="flex items-center gap-2"><Checkbox checked={pdf} onCheckedChange={(v) => setPdf(v === true)} /> PDF de üret (Word gerekir)</label>
        <label className="flex items-center gap-2">
          <Checkbox checked={ozluk} disabled={saltOkunur} onCheckedChange={(v) => setOzluk(v === true)} /> Personelin özlük dosyasına ekle
        </label>
        <Button onClick={() => void uret()} disabled={calisiyor || !sablon || !secili.length}>
          <FilePlus2 /> {calisiyor ? "Üretiliyor…" : `Belge üret (${secili.length})`}
        </Button>
        {sonuc && (
          <div className="space-y-1 border-t pt-2 text-xs">
            <p>{sonuc.dosyalar.length} dosya: <span className="break-all text-muted-foreground">{sonuc.klasor}</span></p>
            {sonuc.hatalar.map((h) => <p key={h} className="text-destructive">{h}</p>)}
          </div>
        )}
        <p className="mt-auto text-xs text-muted-foreground">
          Belgeler seçilen klasöre "Şablon adı - Soyad Ad" adıyla yazılır. Kişi bilgisi eksikse ilgili alan boş kalır; şablonda
          olmayan bir değişken kullanılırsa belge üretilmez ve hata gösterilir.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Şablonlar */

function Sablonlar({ firmaId, firmaKod, sablonlar, yukle, saltOkunur }: {
  firmaId: number; firmaKod: string; sablonlar: SablonBilgisi[]; yukle: () => Promise<void>; saltOkunur: boolean;
}) {
  const [secili, setSecili] = useState<SablonBilgisi | null>(null);
  const [alanlar, setAlanlar] = useState<ReadonlyArray<{ alan: string; aciklama: string }>>([]);
  const [kontrol, setKontrol] = useState<{ degiskenler: string[]; hata: string | null } | null>(null);
  const [silinecek, setSilinecek] = useState<SablonBilgisi | null>(null);
  useEffect(() => void window.api["belge:alanlar"]().then(setAlanlar), []);
  useEffect(() => setKontrol(null), [secili?.id]);

  const islem = async (fn: () => Promise<unknown>, basari?: string) => {
    try {
      const r = await fn();
      if (basari && r !== null && r !== false) toast.success(basari);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const kolonlar = useMemo<ColDef<SablonBilgisi>[]>(() => [
    { field: "ad", headerName: "Şablon adı", flex: 2, editable: !saltOkunur },
    {
      field: "tur", headerName: "Tür", width: 165, editable: !saltOkunur, ...LISTE_SUZGEC,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: [...BELGE_TURLERI] },
    },
    { headerName: "Kapsam", width: 130, ...LISTE_SUZGEC, valueGetter: (p) => (p.data?.firma_id ? firmaKod : "Tüm firmalar") },
    { field: "dosya_adi", headerName: "Dosya", flex: 1 },
    { field: "boyut", headerName: "Boyut", width: 96, ...SAYI_KOLONU, valueFormatter: (p) => `${Math.ceil(Number(p.value) / 1024)} KB` },
    {
      field: "aktif", headerName: "Aktif", width: 80, cellDataType: "boolean", editable: !saltOkunur,
      valueGetter: (p) => p.data?.aktif === 1, valueSetter: (p) => { p.data.aktif = p.newValue ? 1 : 0; return true; },
    },
  ], [firmaKod, saltOkunur]);

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex min-h-0 flex-[3] flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!saltOkunur && (
            <>
              <Button size="sm" onClick={() => void islem(() => window.api["sablon:ekle"](firmaId), "Şablon eklendi")}><Plus /> Bu firmaya şablon</Button>
              <Button size="sm" variant="outline" onClick={() => void islem(() => window.api["sablon:ekle"](null), "Şablon eklendi")}><Plus /> Genel şablon</Button>
            </>
          )}
          <div className="flex-1" />
          <Button size="sm" variant="outline" disabled={!secili} onClick={() => secili && void islem(() => window.api["sablon:ac"](secili.id))}><FileText /> Word'de aç</Button>
          {!saltOkunur && (
            <Button size="sm" variant="outline" disabled={!secili}
              onClick={() => secili && void islem(() => window.api["sablon:dosyaDegistir"](secili.id), "Şablon dosyası değiştirildi")}><FileInput /> Dosyayı değiştir</Button>
          )}
          <Button size="sm" variant="outline" disabled={!secili} onClick={() => secili && void islem(() => window.api["sablon:disaAktar"](secili.id), "Kaydedildi")}><FileDown /> Dışa aktar</Button>
          <Button size="sm" variant="outline" disabled={!secili}
            onClick={() => secili && void window.api["sablon:alanlar"](secili.id).then(setKontrol, (e) => toast.error(hataMesaji(e)))}>Alanları kontrol et</Button>
          {!saltOkunur && <Button size="sm" variant="ghost" disabled={!secili} onClick={() => setSilinecek(secili)}><Trash2 /> Sil</Button>}
        </div>
        <VeriTablosu<SablonBilgisi>
          baslik="Belge Şablonları"
          aramaYerTutucu="Şablon adı, tür, dosya ara…"
          rowData={sablonlar}
          columnDefs={kolonlar}
          defaultColDef={{ sortable: true, resizable: true }}
          getRowId={(p) => String(p.data.id)}
          rowSelection={{ mode: "singleRow", checkboxes: false, enableClickSelection: true }}
          onSelectionChanged={(e) => setSecili((e.api as GridApi<SablonBilgisi>).getSelectedRows()[0] ?? null)}
          onCellValueChanged={(e) => {
            const alan = e.colDef.field as "ad" | "tur" | "aktif" | undefined;
            if (alan && e.data) void islem(() => window.api["sablon:guncelle"](e.data!.id, { [alan]: e.data![alan] }));
          }}
          stopEditingWhenCellsLoseFocus
          overlayNoRowsTemplate="Şablon yok"
        />
        {kontrol && (
          <div className="rounded-md border p-2 text-xs">
            {kontrol.hata ? <p className="text-destructive">Yazım hatası: {kontrol.hata}</p>
              : <p>Şablonda kullanılan üst düzey değişkenler: <b>{kontrol.degiskenler.join(", ") || "yok"}</b>. Tanımsız alan varsa belge üretimi hata verir.</p>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Şablonu Word'de açıp düzenleyin, kaydedin ve "Dosyayı değiştir" ile yükleyin. Değişkenler {"{{ personel.ad_soyad }}"} biçimindedir;
          koşul için {"{% if personel.iban %}…{% endif %}"} kullanılabilir. Örnek şablonlar hukuki kontrol gerektirir.
        </p>
      </div>
      <div className="flex w-80 shrink-0 flex-col gap-1 overflow-y-auto rounded-md border p-3 text-xs">
        <h3 className="mb-1 text-sm font-medium">Kullanılabilir alanlar</h3>
        {alanlar.map((a) => (
          <button key={a.alan} className="flex items-start gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted" title="Kopyala"
            onClick={() => void navigator.clipboard.writeText(`{{ ${a.alan.split(" ")[0]} }}`).then(() => toast.success("Panoya kopyalandı"))}>
            <Copy className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
            <span><code className="font-mono">{a.alan}</code> <span className="text-muted-foreground">— {a.aciklama}</span></span>
          </button>
        ))}
      </div>
      <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={`"${silinecek?.ad ?? ""}" şablonu silinsin mi?`}
        aciklama="Şablon kalıcı olarak silinir (üretilmiş belgeler etkilenmez)."
        onayla={() => silinecek && void islem(() => window.api["sablon:sil"](silinecek.id), "Şablon silindi")} />
    </div>
  );
}

/* ------------------------------------------------------------------ PDF araçları */

function PdfAraclari() {
  const [liste, setListe] = useState<Array<{ yol: string; ad: string; sayfa: number }>>([]);
  const [bolunecek, setBolunecek] = useState<{ yol: string; ad: string; sayfa: number } | null>(null);
  const [araliklar, setAraliklar] = useState("");
  const hata = (e: unknown) => toast.error(hataMesaji(e));
  const tasi = (i: number, y: number) => setListe((l) => {
    const k = [...l];
    const [x] = k.splice(i, 1);
    k.splice(i + y, 0, x!);
    return k;
  });

  return (
    <div className="grid max-w-5xl grid-cols-2 gap-4 text-sm">
      <section className="space-y-2 rounded-md border p-3">
        <h2 className="font-medium">PDF birleştir</h2>
        <p className="text-xs text-muted-foreground">Dosyalar listedeki sırayla tek PDF'te birleştirilir (ör. imzalı sözleşme + kimlik + diploma).</p>
        <div className="space-y-1">
          {liste.map((d, i) => (
            <div key={`${d.yol}-${i}`} className="flex items-center gap-1 rounded border px-2 py-1 text-xs">
              <span className="flex-1 truncate" title={d.yol}>{i + 1}. {d.ad}</span>
              <span className="text-muted-foreground">{d.sayfa} sf</span>
              <Button size="icon" variant="ghost" className="size-6" disabled={i === 0} onClick={() => tasi(i, -1)}><ArrowUp /></Button>
              <Button size="icon" variant="ghost" className="size-6" disabled={i === liste.length - 1} onClick={() => tasi(i, 1)}><ArrowDown /></Button>
              <Button size="icon" variant="ghost" className="size-6" onClick={() => setListe((l) => l.filter((_, j) => j !== i))}><X /></Button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => void window.api["pdf:sec"]().then((y) => setListe((l) => [...l, ...y]), hata)}><Plus /> PDF ekle</Button>
          <Button size="sm" disabled={liste.length < 2} onClick={() => void window.api["pdf:birlestir"](liste.map((d) => d.yol)).then((r) => {
            if (r) { toast.success("PDF birleştirildi"); setListe([]); }
          }, hata)}><Files /> Birleştir</Button>
        </div>
      </section>
      <section className="space-y-2 rounded-md border p-3">
        <h2 className="font-medium">PDF böl</h2>
        <p className="text-xs text-muted-foreground">Sayfa aralıkları: "1-3, 4, 5-" (boş bırakılırsa her sayfa ayrı dosya olur).</p>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void window.api["pdf:sec"]().then((y) => y[0] && setBolunecek(y[0]), hata)}>PDF seç</Button>
          <span className="truncate text-xs">{bolunecek ? `${bolunecek.ad} · ${bolunecek.sayfa} sayfa` : "seçilmedi"}</span>
        </div>
        <Input placeholder="ör. 1-2, 3, 4-" value={araliklar} onChange={(e) => setAraliklar(e.target.value)} className="h-8" />
        <Button size="sm" disabled={!bolunecek} onClick={() => bolunecek && void window.api["pdf:bol"](bolunecek.yol, araliklar).then((r) => {
          if (r) toast.success(`${r.length} dosya oluşturuldu`);
        }, hata)}><Scissors /> Böl</Button>
      </section>
    </div>
  );
}

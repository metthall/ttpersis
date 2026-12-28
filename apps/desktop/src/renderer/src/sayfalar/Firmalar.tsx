import { islemIzni } from "../lib/alan-izin";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AramaIkonu } from "@/components/AramaIkonu";
import type { CellValueChangedEvent, ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Check, Download, FileSpreadsheet, MapPin, Palette, Plus, Search, Trash2, Users } from "lucide-react";
import { LOKASYON_BIRIMLERI, LOKASYON_DURUMLARI, OTOMATIK_BES_KAPSAMLARI, type Firma, type Lokasyon, type Sube } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { ISLEM_KOLONU, SAYI_KOLONU } from "@/lib/grid";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { MarkaKiti } from "./MarkaKiti";
import { useVeriTazele } from "@/lib/tazele";

const ISTISNA = [
  { deger: "0.05", etiket: "%5" },
  { deger: "0.02", etiket: "%2" },
  { deger: "0", etiket: "Yok" },
];
const istisnaEtiket = (v: unknown) => ISTISNA.find((i) => i.deger === v)?.etiket ?? String(v ?? "");

const OTOMATIK_BES_SECENEKLERI = [
  { deger: "OTOMATIK", etiket: "Otomatik (5+ kişi)" },
  { deger: "DAHIL", etiket: "Dahil (zorunlu)" },
  { deger: "HARIC", etiket: "Hariç (muaf)" },
];
const otomatikBesEtiket = (v: unknown) => OTOMATIK_BES_SECENEKLERI.find((i) => i.deger === v)?.etiket ?? String(v ?? "");

/** Boş zorunlu alan varsa uyarır, ilk boş alana odaklanır ve true döner. */
function eksikVar(alanlar: Array<[id: string, deger: string, etiket: string]>): boolean {
  const bos = alanlar.filter(([, d]) => !d.trim());
  if (!bos.length) return false;
  toast.warning(`Doldurun: ${bos.map(([, , e]) => e).join(", ")}`);
  document.getElementById(bos[0]![0])?.focus();
  return true;
}

/** Grid hücresi değişince ilgili alanı kaydeder; hata olursa yeniden yükleyerek geri alır. */
function hucreKaydedici<T extends { id: number }>(tablo: "firma" | "sube" | "lokasyon", yukle: () => Promise<void>) {
  return async (e: CellValueChangedEvent<T>) => {
    const alan = e.colDef.field as keyof T | undefined;
    if (!alan || !e.data) return;
    const v = e.data[alan] as unknown;
    try {
      await window.api["kayit:guncelle"](tablo, e.data.id, { [alan]: v === "" ? null : v });
    } catch (err) {
      toast.error(hataMesaji(err));
    }
    await yukle();
  };
}

function aktifKolon<T extends { aktif: number }>(): ColDef<T> {
  return {
    field: "aktif" as never, headerName: "Aktif", width: 80, cellDataType: "boolean",
    valueGetter: (p) => p.data?.aktif === 1,
    valueSetter: (p) => { p.data.aktif = p.newValue ? 1 : 0; return true; },
  };
}

export default function Firmalar() {
  const saltOkunur = useSaltOkunur() || !islemIzni("firma.guncelle") && !islemIzni("firma.ekle") && !islemIzni("firma.sil");
  const { firmalar, firma: calisilan, firmaSec, firmalariYenile, git, excelAktarimAc } = useCalisma();
  // Şube/lokasyon bölümü için ekrana özgü seçim: üst çubuktaki "Tüm firmalar" seçimi değişmez
  const [yerelId, setYerelId] = useState<number | null>(null);
  const firma = firmalar.find((f) => f.id === yerelId) ?? calisilan;
  const [ara, setAra] = useState("");
  const [sekme, setSekme] = useState("sube");
  const [yeni, setYeni] = useState({ kod: "", unvan: "" });
  const [silinecek, setSilinecek] = useState<Firma | null>(null);

  const kolonlar = useMemo<ColDef<Firma>[]>(() => [
    { field: "kod", headerName: "Tanıtıcı ad", width: 150, pinned: "left" },
    { field: "kisa_kod", headerName: "Kısa kod", width: 90, headerTooltip: "En çok 4 karakter; BRD bordro kodunda kullanılır (örn. TT, VALM)" },
    { field: "unvan", headerName: "Unvan", flex: 2, minWidth: 220 },
    { field: "vergi_no", headerName: "Vergi no", width: 130 },
    { field: "vergi_dairesi", headerName: "Vergi dairesi", flex: 1, minWidth: 140 },
    { field: "vergi_dairesi_kodu", headerName: "VD kodu", width: 100, headerTooltip: "GİB vergi dairesi kodu (6 hane), MuhSGK için" },
    { field: "adres", headerName: "Adres", flex: 1, minWidth: 160 },
    { field: "telefon", headerName: "Telefon", width: 140, headerTooltip: "Alan kodu ile 10 hane (ör. 0212 555 12 34), MuhSGK için" },
    { field: "eposta", headerName: "E-posta", width: 170 },
    {
      field: "otomatik_bes", headerName: "Otomatik BES", width: 155,
      headerTooltip: "4632 s. K. ek m.2: 5 ve üzeri sigortalı çalışanı olan firmalar otomatik BES (OKS) kapsamındadır. Daha önce kapsama girip 5'in altına düşenler 'Dahil', yıl içinde 5'e ulaşanlar ertesi yıl başına kadar 'Hariç' seçilebilir.",
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: [...OTOMATIK_BES_KAPSAMLARI] },
      valueFormatter: (p) => otomatikBesEtiket(p.value),
    },
    aktifKolon<Firma>(),
  ], []);
  const varsayilan = useMemo<ColDef>(() => ({ editable: !saltOkunur, sortable: true, filter: true, resizable: true }), [saltOkunur]);

  const ekle = async () => {
    if (eksikVar([["firma-kod", yeni.kod, "Tanıtıcı ad"], ["firma-unvan", yeni.unvan, "Unvan"]])) return;
    try {
      const id = await window.api["kayit:ekle"]("firma", { kod: yeni.kod.trim(), unvan: yeni.unvan.trim() });
      setYeni({ kod: "", unvan: "" });
      await firmalariYenile();
      setYerelId(id);
      toast.success("Firma eklendi. Şimdi aşağıdan en az bir şube (SGK işyeri) ekleyin.");
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  const sil = async (f: Firma) => {
    try {
      await window.api["kayit:sil"]("firma", f.id);
      if (yerelId === f.id) setYerelId(null);
      if (calisilan?.id === f.id) firmaSec(null);
      await firmalariYenile();
      toast.success(`${f.kod} silindi`);
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Firmalar</h1>
          <p className="text-sm text-muted-foreground">
            {firmalar.length} firma · satıra tıklayınca şubeleri aşağıda görünür
            {saltOkunur ? " · salt okunur" : " · hücreye çift tıklayıp düzenleyin"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {firma && !saltOkunur && islemIzni("firma.sil") && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setSilinecek(firma)}>
              <Trash2 /> Firmayı sil
            </Button>
          )}
          <AramaIkonu yerTutucu="Ara…" deger={ara} degisti={setAra} />
        </div>
      </div>

      {!saltOkunur && islemIzni("firma.ekle") && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ekle(); }}>
          <Input id="firma-kod" placeholder="Tanıtıcı ad" value={yeni.kod} onChange={(e) => setYeni({ ...yeni, kod: e.target.value })} className="h-8 w-44" />
          <Input id="firma-unvan" placeholder="Unvan" value={yeni.unvan} onChange={(e) => setYeni({ ...yeni, unvan: e.target.value })} className="h-8 flex-1" />
          <Button size="sm" type="submit"><Plus /> Firma ekle</Button>
        </form>
      )}

      <VeriTablosu<Firma>
        baslik="Firmalar"
        sinif="min-h-40 flex-[3]"
        arama={ara}
        aramaDegisti={setAra}
        aramaGizle
        aramaYerTutucu="Kod, unvan, vergi no ara…"
        rowData={firmalar}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => String(p.data.id)}
        rowSelection={{ mode: "singleRow", checkboxes: false, enableClickSelection: true }}
        onRowClicked={(e) => e.data && setYerelId(e.data.id)}
        onFirstDataRendered={(e) => firma && e.api.getRowNode(String(firma.id))?.setSelected(true)}
        onCellValueChanged={hucreKaydedici<Firma>("firma", firmalariYenile)}
        stopEditingWhenCellsLoseFocus
        overlayNoRowsTemplate="Henüz firma yok"
        satirMenusu={({ satir }) => [
          { etiket: "Çalışılan firma yap", ikon: Check, secili: calisilan?.id === satir.id, onClick: () => firmaSec(satir.id) },
          ...(!saltOkunur && islemIzni("firma.sil") ? [
            { tur: "ayrac" as const },
            { etiket: "Firmayı sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
          ] : []),
        ]}
      />

      {firma ? (
        <Tabs value={sekme} onValueChange={setSekme} className={`flex flex-[2] flex-col border-t pt-2 ${sekme === "marka" ? "min-h-92" : "min-h-48"}`}>
          <TabsList>
            <TabsTrigger value="sube"><Users /> Şubeler / SGK işyerleri</TabsTrigger>
            <TabsTrigger value="lokasyon"><MapPin /> Çalışma lokasyonları</TabsTrigger>
            <TabsTrigger value="marka"><Palette /> Marka kiti</TabsTrigger>
          </TabsList>
          <TabsContent value="sube" className="flex min-h-0 flex-col">
            <Subeler firma={firma} saltOkunur={saltOkunur} personeleGit={() => git("personel")} excelAc={() => excelAktarimAc("sube")} />
          </TabsContent>
          <TabsContent value="lokasyon" className="flex min-h-0 flex-col">
            <Lokasyonlar firma={firma} saltOkunur={saltOkunur} excelAc={() => excelAktarimAc("lokasyon")} />
          </TabsContent>
          <TabsContent value="marka" className="flex min-h-0 flex-col">
            <MarkaKiti firma={firma} saltOkunur={saltOkunur || !islemIzni("parametre.yaz")} />
          </TabsContent>
        </Tabs>
      ) : (
        <p className="text-sm text-muted-foreground">Şubeleri görmek için bir firma seçin.</p>
      )}

      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.kod ?? ""} silinsin mi?`}
        aciklama="Firma kalıcı olarak silinir (denetim izinde kalır). Şubesi veya personeli olan firma silinemez; pasif yapmayı tercih edin."
        onayla={() => silinecek && sil(silinecek)}
      />
    </div>
  );
}

function Subeler({ firma, saltOkunur, personeleGit, excelAc }: { firma: Firma; saltOkunur: boolean; personeleGit: () => void; excelAc: () => void }) {
  const [subeler, setSubeler] = useState<Sube[]>([]);
  const [yeni, setYeni] = useState({ kod: "", ad: "", istisna: "0.05" });
  const [silinecek, setSilinecek] = useState<Sube | null>(null);

  const yukle = useCallback(async () => {
    setSubeler(await window.api["kayit:liste"]("sube", { firma_id: firma.id }, ["kod"]));
  }, [firma.id]);
  useEffect(() => void yukle().catch((e) => toast.error(hataMesaji(e))), [yukle]);
  useVeriTazele(yukle);

  const kolonlar = useMemo<ColDef<Sube>[]>(() => [
    { field: "kod", headerName: "Kod", width: 90 },
    { field: "ad", headerName: "Şube adı", flex: 1, minWidth: 160 },
    { field: "sgk_sicil_no", headerName: "SGK işyeri sicil no", flex: 1, minWidth: 220 },
    { field: "il", headerName: "İl", width: 120, ...LISTE_SUZGEC },
    { field: "ilce", headerName: "İlçe", width: 120, ...LISTE_SUZGEC },
    {
      field: "isveren_istisna_orani", headerName: "İşveren SGK istisnası", width: 170, ...LISTE_SUZGEC,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: ISTISNA.map((i) => i.deger) },
      valueFormatter: (p) => istisnaEtiket(p.value),
    },
    aktifKolon<Sube>(),
    ...(saltOkunur || !islemIzni("firma.sil") ? [] : [{
      headerName: "", width: 52, editable: false, ...ISLEM_KOLONU,
      cellRenderer: (p: { data?: Sube }) => (
        <button title="Şubeyi sil" className="text-muted-foreground hover:text-destructive" onClick={() => p.data && setSilinecek(p.data)}>
          <Trash2 className="size-4" />
        </button>
      ),
    } satisfies ColDef<Sube>]),
  ], [saltOkunur]);
  const varsayilan = useMemo<ColDef>(() => ({ editable: !saltOkunur, sortable: true, resizable: true }), [saltOkunur]);

  const ekle = async () => {
    if (eksikVar([["sube-kod", yeni.kod, "Kod"], ["sube-ad", yeni.ad, "Şube adı"]])) return;
    try {
      await window.api["kayit:ekle"]("sube", { firma_id: firma.id, kod: yeni.kod.trim(), ad: yeni.ad.trim(), isveren_istisna_orani: yeni.istisna });
      setYeni({ kod: "", ad: "", istisna: yeni.istisna });
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  const sil = async (s: Sube) => {
    try {
      await window.api["kayit:sil"]("sube", s.id);
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 pt-1">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          {firma.kod} · Şubeler / SGK işyerleri <span className="font-normal text-muted-foreground">({subeler.length})</span>
        </h2>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void window.api["ice:sablonBos"]("sube").then((y) => y && toast.success("SGK İşyeri şablonu kaydedildi", { description: y }), (e) => toast.error(hataMesaji(e)))}>
            <Download /> Şablon
          </Button>
          {!saltOkunur && (
            <Button size="sm" variant="outline" onClick={excelAc}><FileSpreadsheet /> Excel'den Aktar</Button>
          )}
          <Button size="sm" variant="outline" onClick={personeleGit} disabled={!subeler.length}><Users /> Personel</Button>
        </div>
      </div>
      {!saltOkunur && islemIzni("firma.ekle") && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ekle(); }}>
          <Input id="sube-kod" placeholder="Kod" value={yeni.kod} onChange={(e) => setYeni({ ...yeni, kod: e.target.value })} className="h-8 w-24" />
          <Input id="sube-ad" placeholder="Şube adı (ör. Merkez)" value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} className="h-8 flex-1" />
          <span className="text-xs text-muted-foreground">İstisna</span>
          <Secim className="w-24" deger={yeni.istisna} degisti={(v) => setYeni({ ...yeni, istisna: v ?? "0" })} secenekler={ISTISNA} />
          <Button size="sm" type="submit"><Plus /> Şube ekle</Button>
        </form>
      )}
      <VeriTablosu<Sube>
        baslik={`${firma.kod} · Şubeler / SGK İşyerleri`}
        aramaYerTutucu="Kod, şube adı, SGK sicil ara…"
        rowData={subeler}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => String(p.data.id)}
        onCellValueChanged={hucreKaydedici<Sube>("sube", yukle)}
        stopEditingWhenCellsLoseFocus
        overlayNoRowsTemplate="Bu firmanın şubesi yok"
        satirMenusu={({ satir }) => (!saltOkunur && islemIzni("firma.sil") ? [
          { etiket: "Şubeyi sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
        ] : [])}
      />
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.ad ?? ""} şubesi silinsin mi?`}
        aciklama="Personeli olan şube silinemez; pasif yapmayı tercih edin."
        onayla={() => silinecek && sil(silinecek)}
      />
    </section>
  );
}

/** Çalışma lokasyonları: personelin fiilen çalıştığı yer (SGK şubesinden ayrı); raporlarda gruplama için. */
function Lokasyonlar({ firma, saltOkunur, excelAc }: { firma: Firma; saltOkunur: boolean; excelAc: () => void }) {
  const [liste, setListe] = useState<Lokasyon[]>([]);
  const [yeni, setYeni] = useState({ kod: "", ad: "" });
  const [silinecek, setSilinecek] = useState<Lokasyon | null>(null);

  const yukle = useCallback(async () => {
    setListe(await window.api["kayit:liste"]("lokasyon", { firma_id: firma.id }, ["kod"]));
  }, [firma.id]);
  useEffect(() => void yukle().catch((e) => toast.error(hataMesaji(e))), [yukle]);
  useVeriTazele(yukle);

  const kolonlar = useMemo<ColDef<Lokasyon>[]>(() => [
    { field: "kod", headerName: "Kod", width: 88 },
    { field: "ad", headerName: "Lokasyon adı", flex: 1, minWidth: 160 },
    {
      field: "birim", headerName: "Birim", width: 105, ...LISTE_SUZGEC,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: [...LOKASYON_BIRIMLERI] },
    },
    { field: "konsept", headerName: "Konsept", width: 95, ...LISTE_SUZGEC },
    { field: "kategori", headerName: "Kat.", width: 76, ...LISTE_SUZGEC },
    { field: "bolge", headerName: "Bölge", width: 110, ...LISTE_SUZGEC },
    { field: "derece", headerName: "Derece", width: 105, ...LISTE_SUZGEC },
    { field: "il", headerName: "İl", width: 110, ...LISTE_SUZGEC },
    {
      field: "m2", headerName: "m²", width: 76, ...SAYI_KOLONU,
      valueSetter: (p) => {
        const v = String(p.newValue ?? "").trim();
        p.data.m2 = v === "" ? null : Math.max(0, Math.round(Number(v)));
        return true;
      },
    },
    {
      field: "norm_kadro", headerName: "Norm", width: 78, ...SAYI_KOLONU,
      valueSetter: (p) => {
        const v = String(p.newValue ?? "").trim();
        p.data.norm_kadro = v === "" ? null : Math.max(0, Math.round(Number(v)));
        return true;
      },
    },
    {
      field: "durum", headerName: "Durum", width: 105, ...LISTE_SUZGEC,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: [...LOKASYON_DURUMLARI] },
    },
    { field: "adres", headerName: "Adres", flex: 1, minWidth: 150 },
    aktifKolon<Lokasyon>(),
    ...(saltOkunur || !islemIzni("firma.sil") ? [] : [{
      headerName: "", width: 52, editable: false, ...ISLEM_KOLONU,
      cellRenderer: (p: { data?: Lokasyon }) => (
        <button title="Lokasyonu sil" className="text-muted-foreground hover:text-destructive" onClick={() => p.data && setSilinecek(p.data)}>
          <Trash2 className="size-4" />
        </button>
      ),
    } satisfies ColDef<Lokasyon>]),
  ], [saltOkunur]);
  const varsayilan = useMemo<ColDef>(() => ({ editable: !saltOkunur, sortable: true, resizable: true }), [saltOkunur]);

  const ekle = async () => {
    if (eksikVar([["lok-kod", yeni.kod, "Kod"], ["lok-ad", yeni.ad, "Lokasyon adı"]])) return;
    try {
      await window.api["kayit:ekle"]("lokasyon", { firma_id: firma.id, kod: yeni.kod.trim(), ad: yeni.ad.trim() });
      setYeni({ kod: "", ad: "" });
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };
  const sil = async (l: Lokasyon) => {
    try {
      await window.api["kayit:sil"]("lokasyon", l.id);
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Personelin fiilen çalıştığı yer; SGK'lı olduğu şubeden farklı olabilir. Personel kartında seçilir, maliyet raporlarında gruplanır.
        </p>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void window.api["ice:sablonBos"]("lokasyon").then((y) => y && toast.success("Çalışma Lokasyonu şablonu kaydedildi", { description: y }), (e) => toast.error(hataMesaji(e)))}>
            <Download /> Şablon
          </Button>
          {!saltOkunur && (
            <Button size="sm" variant="outline" onClick={excelAc}><FileSpreadsheet /> Excel'den Aktar</Button>
          )}
        </div>
      </div>
      {!saltOkunur && islemIzni("firma.ekle") && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ekle(); }}>
          <Input id="lok-kod" placeholder="Kod" value={yeni.kod} onChange={(e) => setYeni({ ...yeni, kod: e.target.value })} className="h-8 w-24" />
          <Input id="lok-ad" placeholder="Lokasyon adı (ör. Şantiye A)" value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} className="h-8 flex-1" />
          <Button size="sm" type="submit"><Plus /> Lokasyon ekle</Button>
        </form>
      )}
      <VeriTablosu<Lokasyon>
        baslik={`${firma.kod} · Çalışma Lokasyonları`}
        aramaYerTutucu="Kod, lokasyon, bölge, il ara…"
        rowData={liste}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => String(p.data.id)}
        onCellValueChanged={hucreKaydedici<Lokasyon>("lokasyon", yukle)}
        stopEditingWhenCellsLoseFocus
        overlayNoRowsTemplate="Bu firmanın çalışma lokasyonu yok"
        satirMenusu={({ satir }) => (!saltOkunur && islemIzni("firma.sil") ? [
          { etiket: "Lokasyonu sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
        ] : [])}
      />
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.ad ?? ""} lokasyonu silinsin mi?`}
        aciklama="Personeli olan lokasyon silinemez; pasif yapmayı tercih edin."
        onayla={() => silinecek && sil(silinecek)}
      />
    </section>
  );
}

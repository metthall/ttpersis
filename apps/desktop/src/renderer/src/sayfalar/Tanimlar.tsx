/**
 * Tanımlar: ödeme ve kesinti tanımları (genel veya firmaya özel, dönem başlangıçlı) ile
 * motorun yasal parametreleri (salt okunur; değişiklik kod + eşitlik testiyle yapılır).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CellValueChangedEvent, ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Copy, Plus, Trash2 } from "lucide-react";
import { ISTISNA_TURLERI, type KesintiTanimi, type OdemeTanimi, type ParametreJson } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { ISLEM_KOLONU, ORTA_KOLON } from "@/lib/grid";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";

type TanimTablo = "odeme_tanimi" | "kesinti_tanimi";
type Tanim = OdemeTanimi | KesintiTanimi;

const BAYRAKLAR: Record<TanimTablo, Array<[string, string]>> = {
  odeme_tanimi: [["tekrar", "Her ay"], ["net_mi", "Net"], ["sgk_li", "SGK"], ["sgk_devir_uygun", "SGK devri"], ["gv_li", "GV"], ["damga_li", "Damga"]],
  kesinti_tanimi: [["tekrar", "Her ay"], ["sgk_matrahindan", "SGK matrahından"], ["gv_matrahindan", "GV matrahından"],
    ["damga_matrahindan", "Damga matrahından"], ["isci_prim_tutarindan", "İşçi priminden"]],
};

const bayrakKolon = (alan: string, baslik: string): ColDef<Tanim> => ({
  colId: alan, headerName: baslik, width: 120, cellDataType: "boolean",
  headerTooltip: alan === "sgk_devir_uygun" ? "SGK’ya tabi tutarın tavanı aşan kısmını sonraki iki aya taşır. SGK kapalıysa uygulanmaz."
    : alan === "tekrar" ? "İşaretliyse tutar her ay önceki aydan otomatik gelir (Kasa Tazminatı gibi sabit ödemeler). İşaretsizse yalnız girildiği ayda kalır (Teşvik Primi gibi)." : undefined,
  valueGetter: (p) => (p.data as unknown as Record<string, number>)[alan] === 1,
  valueSetter: (p) => { (p.data as unknown as Record<string, number>)[alan] = p.newValue ? 1 : 0; return true; },
});

const buAy = () => new Date().toISOString().slice(0, 7);

export default function Tanimlar() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Tanımlar</h1>
        <p className="text-sm text-muted-foreground">
          Ödeme/kesinti türlerinin SGK, GV ve damga davranışı. Genel tanımlar tüm firmalara uygulanır; firmaya özel tanım aynı addaki genel tanımı geçersiz kılar.
        </p>
      </div>
      <Tabs defaultValue="odeme" className="min-h-0 flex-1">
        <TabsList>
          <TabsTrigger value="odeme">Ek ödemeler</TabsTrigger>
          <TabsTrigger value="kesinti">Kesintiler</TabsTrigger>
          <TabsTrigger value="parametre">Yasal parametreler</TabsTrigger>
        </TabsList>
        <TabsContent value="odeme" className="flex min-h-0 flex-col"><TanimListesi tablo="odeme_tanimi" /></TabsContent>
        <TabsContent value="kesinti" className="flex min-h-0 flex-col"><TanimListesi tablo="kesinti_tanimi" /></TabsContent>
        <TabsContent value="parametre" className="overflow-auto"><YasalParametreler /></TabsContent>
      </Tabs>
    </div>
  );
}

export function TanimListesi({ tablo }: { tablo: TanimTablo }) {
  const saltOkunur = useSaltOkunur();
  const { firma } = useCalisma();
  const [kapsam, setKapsam] = useState<"genel" | "firma">("genel");
  const [liste, setListe] = useState<Tanim[]>([]);
  const [secili, setSecili] = useState<Tanim[]>([]);
  const [yeni, setYeni] = useState({ ad: "", baslangic: buAy() });
  const [silinecek, setSilinecek] = useState<Tanim | null>(null);
  const firmaId = kapsam === "firma" && firma ? firma.id : null;

  useEffect(() => { if (!firma) setKapsam("genel"); }, [firma]);

  const yukle = useCallback(async () => {
    setListe(await window.api["kayit:liste"](tablo, { firma_id: firmaId }, ["sira", "ad", "-baslangic"]));
  }, [tablo, firmaId]);
  useEffect(() => void yukle().catch((e) => toast.error(hataMesaji(e))), [yukle]);
  useVeriTazele(yukle);

  const kolonlar = useMemo<ColDef<Tanim>[]>(() => [
    { field: "sira", headerName: "Sıra", width: 80, cellDataType: "number", ...ORTA_KOLON },
    { field: "baslangic", headerName: "Başlangıç (YYYY-AA)", width: 155, ...ORTA_KOLON },
    { field: "ad", headerName: "Ad", flex: 1, minWidth: 200 },
    ...BAYRAKLAR[tablo].map(([a, b]) => bayrakKolon(a, b)),
    ...(tablo === "odeme_tanimi" ? [{
      field: "istisna_turu", headerName: "Kısmi istisna", width: 130, colId: "istisna_turu",
      headerTooltip: "Tutarın yasal sınıra kadar olan kısmı matraha girmez. YEMEK: günlük GV 300 / SGK 158 (17.04.2026'dan 300) × iş günü; YOL: günlük GV 158; ÇOCUK: SGK 660,60 (en çok 2), GV 346,97 / 0–6 yaş 693,94; AİLE: SGK 3.303, GV 3.154,63 (evliyse); SAĞLIK: SGK asgari ücretin %30'u, GV maaşın %15'i.",
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: ["", ...ISTISNA_TURLERI] },
      valueGetter: (p: { data?: Tanim }) => (p.data as OdemeTanimi | undefined)?.istisna_turu ?? "",
      valueSetter: (p: { data: Tanim; newValue: string }) => { (p.data as OdemeTanimi).istisna_turu = (p.newValue || null) as OdemeTanimi["istisna_turu"]; return true; },
    } as ColDef<Tanim>, {
      field: "odeme_sirasi", headerName: "Ödeme", width: 112, colId: "odeme_sirasi",
      headerTooltip: "1. Ödeme = ayın son günü (maaşla). 2. Ödeme = sonraki ayın başında (mesai, prim).",
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: ["1. Ödeme", "2. Ödeme"] },
      valueGetter: (p: { data?: Tanim }) => ((p.data as OdemeTanimi | undefined)?.odeme_sirasi === 2 ? "2. Ödeme" : "1. Ödeme"),
      valueSetter: (p: { data: Tanim; newValue: string }) => { (p.data as OdemeTanimi).odeme_sirasi = p.newValue?.startsWith("2") ? 2 : 1; return true; },
    } as ColDef<Tanim>] : []),
    ...(saltOkunur ? [] : [{
      headerName: "", width: 52, editable: false, ...ISLEM_KOLONU,
      cellRenderer: (p: { data?: Tanim }) => (
        <button title="Sil" className="text-muted-foreground hover:text-destructive" onClick={() => p.data && setSilinecek(p.data)}>
          <Trash2 className="size-4" />
        </button>
      ),
    } satisfies ColDef<Tanim>]),
  ], [tablo, saltOkunur]);
  const varsayilan = useMemo<ColDef>(() => ({ editable: !saltOkunur, sortable: true, resizable: true }), [saltOkunur]);

  const degisti = async (e: CellValueChangedEvent<Tanim>) => {
    const alan = e.colDef.field ?? e.colDef.colId;
    if (!alan || !e.data) return;
    try {
      await window.api["kayit:guncelle"](tablo, e.data.id, { [alan]: (e.data as unknown as Record<string, unknown>)[alan] });
    } catch (err) {
      toast.error(hataMesaji(err));
    }
    await yukle();
  };

  const ekle = async () => {
    if (!yeni.ad.trim()) {
      toast.warning("Tanım adını yazın");
      document.getElementById(`${tablo}-ad`)?.focus();
      return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(yeni.baslangic)) return toast.error("Başlangıç YYYY-AA biçiminde olmalı (ör. 2026-01)");
    try {
      await window.api["kayit:ekle"](tablo, { firma_id: firmaId, ad: yeni.ad.trim().toLocaleUpperCase("tr-TR"), baslangic: yeni.baslangic });
      setYeni({ ...yeni, ad: "" });
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  const firmayaKopyala = async (hedefler?: Tanim[]) => {
    if (!firma) return;
    const kaynak = hedefler ?? secili;
    let n = 0;
    for (const t of kaynak) {
      const { id: _id, firma_id: _f, ...alanlar } = t;
      try {
        await window.api["kayit:ekle"](tablo, { ...alanlar, firma_id: firma.id });
        n++;
      } catch (err) {
        toast.error(`${t.ad}: ${hataMesaji(err)}`);
      }
    }
    if (n) toast.success(`${n} tanım ${firma.kod} firmasına kopyalandı; "Firmaya özel" görünümünden düzenleyin.`);
  };

  const sil = async (t: Tanim) => {
    try {
      await window.api["kayit:sil"](tablo, t.id);
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Secim className="w-64" deger={kapsam} degisti={(v) => setKapsam((v as "genel" | "firma") ?? "genel")}
          secenekler={[{ deger: "genel", etiket: "Genel tanımlar (tüm firmalar)" },
            ...(firma ? [{ deger: "firma", etiket: `Firmaya özel: ${firma.kod}` }] : [])]} />
        {!saltOkunur && (
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ekle(); }}>
            <Input id={`${tablo}-ad`} placeholder="Yeni tanım adı" value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} className="h-8 w-56" />
            <Input placeholder="YYYY-AA" value={yeni.baslangic} onChange={(e) => setYeni({ ...yeni, baslangic: e.target.value })} className="h-8 w-24 tabular" />
            <Button size="sm" type="submit"><Plus /> Ekle</Button>
          </form>
        )}
        {!saltOkunur && kapsam === "genel" && firma && (
          <Button size="sm" variant="outline" disabled={!secili.length} onClick={() => void firmayaKopyala()}>
            <Copy /> Seçilenleri {firma.kod} firmasına kopyala
          </Button>
        )}
      </div>
      <VeriTablosu<Tanim>
        baslik={tablo === "odeme_tanimi" ? "Ek Ödeme Tanımları" : "Kesinti Tanımları"}
        aramaYerTutucu="Tanım adı ara…"
        rowData={liste}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => String(p.data.id)}
        rowSelection={{ mode: "multiRow", checkboxes: kapsam === "genel" && !saltOkunur, headerCheckbox: true, enableClickSelection: false }}
        onSelectionChanged={(e) => setSecili(e.api.getSelectedRows())}
        onCellValueChanged={degisti}
        stopEditingWhenCellsLoseFocus
        overlayNoRowsTemplate={kapsam === "firma" ? "Bu firmaya özel tanım yok; genel tanımlar geçerli" : "Tanım yok"}
        satirMenusu={({ satir, seciliSatirlar }) => {
          const hedefler = seciliSatirlar.length > 1 ? seciliSatirlar : [satir];
          return [
            ...(!saltOkunur && kapsam === "genel" && firma ? [{
              etiket: hedefler.length > 1 ? `${hedefler.length} tanımı ${firma.kod} firmasına kopyala` : `${firma.kod} firmasına kopyala`,
              ikon: Copy,
              onClick: () => void firmayaKopyala(hedefler),
            }] : []),
            ...(!saltOkunur ? [
              { tur: "ayrac" as const },
              { etiket: "Tanımı sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
            ] : []),
          ];
        }}
      />
      <p className="text-xs text-muted-foreground">
        {tablo === "odeme_tanimi" && <span className="block">SGK devri işaretli ek ödemenin SGK’ya tabi kısmı tavanı aşarsa aşan tutar sonraki iki ayda kullanılabilir.</span>}
        {tablo === "odeme_tanimi"
          ? "Her ay: tutar elle değiştirilmedikçe önceki aydan otomatik gelir (0 yazınca durur). Net/SGK/GV/Damga bayrakları aylık bordroya uygulanır: \"Hayır\" olan matraha kalem girmez, net tutar korunarak brütleştirilir."
          : "SGK/GV/Damga matrahından \"Evet\" olan kesinti o matrahı azaltır (brüt değişmez, vergi tasarrufu nete yansır). İşçi priminden bayrağının anlamı AÇIK, uygulanmıyor."}
        {" "}Hızlı hesapta Kasa Tazminatı ve Huzur Hakkı SGK'sız varsayılır.
      </p>
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.ad ?? ""} tanımı silinsin mi?`}
        aciklama="Tanım kalıcı olarak silinir (denetim izinde kalır)."
        onayla={() => silinecek && sil(silinecek)}
      />
    </div>
  );
}

const yuzde = (v: string) => `%${(Number(v) * 100).toLocaleString("tr-TR", { maximumFractionDigits: 3 })}`;

export function YasalParametreler() {
  const [veri, setVeri] = useState<{ setler: ParametreJson[]; kidemTavani: Array<[string, string | null]> } | null>(null);
  useEffect(() => void window.api["motor:parametreler"]().then(setVeri, (e) => toast.error(hataMesaji(e))), []);
  if (!veri) return null;

  const setler = [...veri.setler].reverse();
  const Satir = ({ ad, deger }: { ad: string; deger: string }) => (
    <div className="flex justify-between gap-4 py-0.5"><span className="text-muted-foreground">{ad}</span><span className="tabular">{deger}</span></div>
  );

  return (
    <div className="space-y-3 pt-2">
      <p className="text-sm text-muted-foreground">
        Bu değerler hesap motorunun içindedir ve buradan değiştirilemez: her değişiklik önce Python referans motoruna, sonra TS motoruna uygulanır
        ve eşitlik testinden geçer. Parametreler bordronun ait olduğu döneme göre uygulanır.
      </p>
      <p className="text-sm text-muted-foreground">
        2027: Yemek gelir vergisi istisnası günlük 380 TL, yol istisnası 200 TL.
        SGK yemek tutarı ve memur katsayısına bağlı çocuk/aile istisnaları doğrulanmayı bekliyor;
        bu istisnaları kullanan hesaplar tamamlanamaz.
        {" "}<a className="underline" href="https://www.csgb.gov.tr/tr/poco-pages/asgari-ucret" target="_blank" rel="noreferrer">Asgari ücret kaynağı</a>
        {" · "}<a className="underline" href="https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2FUNIVERSAL%2F2026%2F193_Teblig337.pdf" target="_blank" rel="noreferrer">2027 vergi tebliği</a>
      </p>
      <div className="grid grid-cols-2 gap-3">
        {setler.map((p) => (
          <Card key={p.baslangic} className="gap-2 py-4">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center gap-2 text-base">
                {p.baslangic} itibarıyla {p === setler[0] && <Badge variant="secondary">güncel</Badge>}
              </CardTitle>
              <p className="text-xs text-muted-foreground">Kaynak: {p.kaynak}</p>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-x-6 px-4 text-sm">
              <div>
                <Satir ad="Asgari brüt" deger={tl(p.asgariBrut)} />
                <Satir ad="Asgari GV matrahı" deger={tl(p.asgariGvMatrahi)} />
                <Satir ad="SGK taban" deger={tl(p.sgkTaban)} />
                <Satir ad="SGK tavan" deger={tl(p.sgkTavan)} />
                <Satir ad="Damga oranı" deger={`‰${(Number(p.damgaOrani) * 1000).toLocaleString("tr-TR")}`} />
                <Satir ad="FM günlük saat" deger={p.fmGunlukSaat} />
                <div className="mt-2 text-xs font-medium">Engelli indirimi</div>
                {(["1", "2", "3"] as const).map((d) => <Satir key={d} ad={`${d}. derece`} deger={tl(p.engelliIndirim[d])} />)}
              </div>
              <div>
                <div className="text-xs font-medium">GV dilimleri (kümülatif)</div>
                {p.gvDilimleri.map(([ust, oran], i) => (
                  <Satir key={i} ad={i === p.gvDilimleri.length - 1 ? "üstü" : `${tl(ust)} TL'ye kadar`} deger={yuzde(oran)} />
                ))}
                <div className="mt-2 text-xs font-medium">SGK oranları (işçi / işsizlik / işveren / işv. işsizlik)</div>
                {Object.entries(p.gruplar).map(([g, o]) => (
                  <Satir key={g} ad={g} deger={[o.isciSgk, o.isciIssizlik, o.isverenSgk, o.isverenIssizlik].map(yuzde).join(" / ")} />
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="gap-2 py-4">
        <CardHeader className="px-4"><CardTitle className="text-base">Kıdem tazminatı tavanı</CardTitle></CardHeader>
        <CardContent className="px-4 text-sm">
          {veri.kidemTavani.map(([b, t]) => <Satir key={b} ad={`${b} itibarıyla`} deger={t === null ? "Açıklanmadı — hesap kapalı" : tl(t)} />)}
          <p className="pt-1 text-xs text-muted-foreground">2027 kıdem tavanı açıklanınca eklenecek. Açıklanana kadar kıdem hesabı yapılamaz.</p>
        </CardContent>
      </Card>
    </div>
  );
}

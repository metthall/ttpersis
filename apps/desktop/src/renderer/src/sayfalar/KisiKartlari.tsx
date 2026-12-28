/**
 * Kişi Kartları: firma bağımsız benzersiz kişi kayıtları (TC kimlik no ile tekil).
 * Durumlar: Aktif (açık işe giriş var), Pasif (aktif çalışma yok), Kara Liste.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Download, FileSpreadsheet, LayoutList, Plus, Search, Table2, Trash2, User, UserPlus } from "lucide-react";
import type { KisiIstihdamSatiri, KisiOzeti } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { hataMesaji } from "@/lib/bicim";
import { tarihGoster } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { yerSutunlariniSirala } from "@/lib/yer";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { KisiKartiDialog } from "./kisi/KisiKartiDialog";
import { KisiOzetiPaneli, kisiDurumEtiketi } from "./kisi/KisiOzeti";
import { useVeriTazele } from "@/lib/tazele";

type Gorunum = "kart" | "tablo";
const LISTE_SINIRI = 250;

export default function KisiKartlari() {
  const saltOkunur = useSaltOkunur();
  const { firmaSec, personelAc, tcIleIseAl, excelAktarimAc, gosterim } = useCalisma();
  const [liste, setListe] = useState<KisiOzeti[]>([]);
  const [ara, setAra] = useState("");
  const [durumFiltre, setDurumFiltre] = useState<string | null>(null);
  const [gorunum, setGorunum] = useState<Gorunum>("kart");
  const [seciliId, setSeciliId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<{ acik: boolean; kisi: KisiOzeti | null; sekme?: string }>({ acik: false, kisi: null });
  const [silinecek, setSilinecek] = useState<KisiOzeti | null>(null);

  const yukle = useCallback(async () => {
    const l = await window.api["kisi:liste"]();
    setListe(l);
  }, []);

  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  // Kişi birden çok açık işe girişte olabilir: her açık yer ayrı seçenek olur, kişi yerlerinden biri seçiliyse görünür
  const yerleri = useCallback((k: KisiOzeti) => {
    const sgk = (k.aktif_subeler ?? "").split(",").filter(Boolean), kadro = (k.aktif_lokasyonlar ?? "").split(",").filter(Boolean);
    const n = Math.max(sgk.length, kadro.length, 1);
    return Array.from({ length: n }, (_, i) => ({ sgk: sgk[i] ?? null, kadro: kadro[i] ?? null }));
  }, []);
  const { gecer, secici: yerSecici } = useYerSuzgeci(useMemo(() => liste.flatMap(yerleri), [liste, yerleri]));
  const gorunen = useMemo(
    () => liste.filter((k) => (!durumFiltre || k.durum === durumFiltre) && yerleri(k).some(gecer)),
    [liste, durumFiltre, gecer, yerleri],
  );

  const bulunan = useMemo(() => {
    const parcalar = ara.toLocaleLowerCase("tr").split(/\s+/).filter(Boolean);
    if (!parcalar.length) return gorunen;
    return gorunen.filter((k) => {
      const m = `${k.ad} ${k.soyad} ${k.tc_kimlik_no} ${k.telefon ?? ""} ${k.aktif_firmalar ?? ""}`.toLocaleLowerCase("tr");
      return parcalar.every((p) => m.includes(p));
    });
  }, [gorunen, ara]);

  const secili: KisiOzeti | null = gorunum === "kart"
    ? (bulunan.find((k) => k.id === seciliId) ?? bulunan[0] ?? null)
    : (gorunen.find((k) => k.id === seciliId) ?? null);

  const sayaclar: Array<[string, number]> = [
    ["Toplam kişi", liste.length],
    ["Aktif", liste.filter((k) => k.durum === "AKTİF").length],
    ["Pasif", liste.filter((k) => k.durum === "PASİF").length],
    ["Kara liste", liste.filter((k) => k.durum === "KARA_LİSTE").length],
  ];

  const kolonlar = useMemo<ColDef<KisiOzeti>[]>(() => [
    { field: "tc_kimlik_no", headerName: "TC kimlik no", width: 130, ...ORTA_KOLON },
    { field: "ad", headerName: "Ad", width: 140 },
    { field: "soyad", headerName: "Soyad", width: 140 },
    {
      field: "durum", headerName: "Durum", width: 118, ...ORTA_KOLON, ...LISTE_SUZGEC,
      valueFormatter: (p) => (p.value === "AKTİF" ? "Aktif" : p.value === "KARA_LİSTE" ? "Kara Liste" : "Pasif"),
    },
    { field: "aktif_firmalar", headerName: "Aktif firma(lar)", width: 150, ...LISTE_SUZGEC },
    ...yerSutunlariniSirala<ColDef<KisiOzeti>>([
      { field: "aktif_subeler", headerName: "SGK şubesi", width: 150, ...LISTE_SUZGEC },
      { field: "aktif_lokasyonlar", headerName: "Kadro lokasyon", width: 160, ...LISTE_SUZGEC },
    ], (c) => c.field as string | undefined, "aktif_subeler", "aktif_lokasyonlar", gosterim),
    { field: "toplam_personel_sayisi", headerName: "Giriş sayısı", width: 110, ...SAYI_KOLONU },
    { field: "belge_sayisi", headerName: "Özlük", width: 90, ...SAYI_KOLONU },
    { field: "telefon", headerName: "Telefon", width: 130 },
    { field: "dogum_tarihi", headerName: "Doğum", width: 112, ...ORTA_KOLON, valueFormatter: (p) => tarihGoster(p.value as string) },
    { field: "adres", headerName: "Adres", flex: 1, minWidth: 160 },
  ], [gosterim]);

  const sil = async (k: KisiOzeti) => {
    try {
      await window.api["kisi:sil"](k.id);
      setSeciliId(null);
      await yukle();
      toast.success(`${k.ad} ${k.soyad} kişi kartı silindi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const istihdamAc = (s: KisiIstihdamSatiri) => {
    firmaSec(s.firma_id);
    personelAc(s.id);
  };

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Kişi Kartları</h1>
          <p className="text-sm text-muted-foreground">
            TC kimlik numarası ile tekil özlük kartları · işe giriş/çıkış kayıtları Personel Listesi'nde tutulur
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border bg-card p-0.5" role="group" aria-label="Görünüm">
            {([["kart", "Kart", LayoutList], ["tablo", "Tablo", Table2]] as const).map(([g, ad, Ikon]) => (
              <button key={g} onClick={() => setGorunum(g)}
                className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm", gorunum === g ? "bg-accent font-medium text-primary" : "text-muted-foreground")}>
                <Ikon className="size-3.5" /> {ad}
              </button>
            ))}
          </div>
          <Button size="sm" variant="ghost" onClick={() => void window.api["ice:sablonBos"]("kisi").then((y) => y && toast.success("Kişi Kartları şablonu kaydedildi", { description: y }), (e) => toast.error(hataMesaji(e)))}>
            <Download /> Şablon
          </Button>
          {!saltOkunur && (
            <Button size="sm" variant="outline" onClick={() => excelAktarimAc("kisi")}>
              <FileSpreadsheet /> Excel'den Aktar
            </Button>
          )}
          {!saltOkunur && (
            <Button size="sm" onClick={() => setDialog({ acik: true, kisi: null, sekme: "kimlik" })}>
              <Plus /> Yeni Kişi Kartı
            </Button>
          )}
        </div>
      </div>

      {gorunum === "kart" && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {sayaclar.map(([ad, deger]) => (
            <div key={ad} className="rounded-xl border bg-card px-3.5 py-2">
              <div className="text-xs text-muted-foreground">{ad}</div>
              <div className="tabular text-xl font-semibold">{deger}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <AramaIkonu yerTutucu="Ad, soyad, TC, telefon, firma…" deger={ara} degisti={setAra} />
        {yerSecici}
        <Secim className="w-48" deger={durumFiltre} degisti={setDurumFiltre} bos="Tüm durumlar"
          secenekler={[
            { deger: "AKTİF", etiket: "Aktif" },
            { deger: "PASİF", etiket: "Pasif" },
            { deger: "KARA_LİSTE", etiket: "Kara Liste" },
          ]} />
      </div>

      {gorunum === "tablo" ? (
        <VeriTablosu<KisiOzeti>
          baslik="Kişi Kartları"
          arama={ara}
          aramaDegisti={setAra}
          aramaGizle
          aramaYerTutucu="Ad, soyad, TC, telefon, firma…"
          rowData={gorunen}
          columnDefs={kolonlar}
          defaultColDef={{ sortable: true, filter: true, resizable: true }}
          getRowId={(p) => String(p.data.id)}
          rowSelection={{ mode: "singleRow", checkboxes: false, enableClickSelection: true }}
          onSelectionChanged={(e) => setSeciliId(e.api.getSelectedRows()[0]?.id ?? null)}
          onRowDoubleClicked={(e) => e.data && setDialog({ acik: true, kisi: e.data, sekme: "kimlik" })}
          overlayNoRowsTemplate="Kayıtlı kişi kartı yok"
          satirMenusu={({ satir }) => [
            { etiket: "Kişi kartını aç", ikon: User, onClick: () => setDialog({ acik: true, kisi: satir, sekme: "kimlik" }) },
            ...(!saltOkunur ? [
              { etiket: "Bu TC ile işe al", ikon: UserPlus, onClick: () => tcIleIseAl(satir.tc_kimlik_no) },
              { tur: "ayrac" as const },
              { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
            ] : []),
          ]}
        />
      ) : (
        <div className="flex min-h-80 flex-1 gap-3">
          <div className="flex w-64 shrink-0 flex-col gap-1 overflow-y-auto rounded-xl border bg-card p-2 xl:w-72">
            {bulunan.slice(0, LISTE_SINIRI).map((k) => {
              const d = kisiDurumEtiketi(k.durum);
              return (
                <button key={k.id} onClick={() => setSeciliId(k.id)} onDoubleClick={() => setDialog({ acik: true, kisi: k, sekme: "kimlik" })}
                  className={cn("rounded-lg border border-transparent px-3 py-2 text-left", k.id === secili?.id ? "border-ring/50 bg-accent" : "hover:bg-accent/50")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{k.ad} {k.soyad}</span>
                    <span className={cn("shrink-0 rounded-full px-2 py-px text-[10px] font-medium", d.sinif)}>{d.metin}</span>
                  </div>
                  <div className="tabular truncate text-xs text-muted-foreground">
                    TC {k.tc_kimlik_no}{k.aktif_firmalar ? ` · ${k.aktif_firmalar}` : ""}
                  </div>
                </button>
              );
            })}
            {!bulunan.length && <p className="p-3 text-sm text-muted-foreground">Kişi kartı yok</p>}
            {bulunan.length > LISTE_SINIRI && <p className="p-3 text-xs text-muted-foreground">İlk {LISTE_SINIRI} kişi gösteriliyor; arayarak daraltın ({bulunan.length}).</p>}
          </div>
          <div className="min-w-0 flex-1">
            {secili ? (
              <KisiOzetiPaneli
                kisi={secili}
                saltOkunur={saltOkunur}
                duzenleAc={(sekme) => setDialog({ acik: true, kisi: secili, sekme })}
                silAc={() => setSilinecek(secili)}
                yeniGirisAc={() => tcIleIseAl(secili.tc_kimlik_no)}
                istihdamAc={istihdamAc}
              />
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border bg-card text-sm text-muted-foreground">
                Soldan bir kişi kartı seçin veya yeni kişi kartı ekleyin
              </div>
            )}
          </div>
        </div>
      )}

      <KisiKartiDialog
        acik={dialog.acik}
        kapat={() => setDialog((d) => ({ ...d, acik: false }))}
        kisi={dialog.kisi}
        baslangicSekme={dialog.sekme}
        saltOkunur={saltOkunur}
        kaydedildi={(id) => {
          setSeciliId(id);
          void yukle();
        }}
      />
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.ad ?? ""} ${silinecek?.soyad ?? ""} kişi kartı silinsin mi?`}
        aciklama="Bağlı personel/bordro kaydı olmayan kişi kartı kalıcı olarak silinir (denetim izinde kalır)."
        onayla={() => silinecek && sil(silinecek)}
      />
    </div>
  );
}

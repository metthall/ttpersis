/**
 * Belgeler > Eksik evrak: çalışan × zorunlu özlük belgesi. Tüm firmalar birleşik listelenir; belge satırdan eklenir.
 * Zorunlu belge listesi tek ayardır (bütün firmalar), "Zorunlu belgeler" penceresinden değişir.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Check, FolderOpen, ListChecks, Upload, User } from "lucide-react";
import { OZLUK_TURLERI, type OzlukTakipSatiri } from "../../../../shared/api";
import { AramaIkonu } from "@/components/AramaIkonu";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { firmalardan, firmayla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { useSaltOkunur, useUygulama } from "../../uygulama";
import { OzlukDosyasi } from "./OzlukDosyasi";

type Satir = OzlukTakipSatiri & FirmaBilgisi;
const yeri = (s: Satir) => ({ sgk: s.subeAd, kadro: s.lokasyon });
const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

export function OzlukTakip() {
  const { firma, personelAc } = useCalisma();
  const hedefler = useHedefFirmalar();
  const { mod } = useUygulama();
  // Belge ekleme kartın yazma iznidir; zorunlu liste ise parametre (modülün kendi yazma izni parametre.yaz)
  const ayarKapali = useSaltOkunur(), saltOkunur = mod === "goruntule" || !islemIzni("personel.yaz");
  const [veri, setVeri] = useState<{ zorunlu: string[]; satirlar: Satir[] } | null>(null);
  const [ara, setAra] = useState("");
  const [hepsi, setHepsi] = useState(false);
  const [dosya, setDosya] = useState<Satir | null>(null);
  const [ayar, setAyar] = useState<string[] | null>(null);

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const l = await firmalardan(hedefler, (f) => window.api["ozluk:takip"](f));
    setVeri({ zorunlu: l[0]!.veri.zorunlu, satirlar: l.flatMap((x) => firmayla(x.firma, x.veri.satirlar)) });
  }, [hedefler]);
  useEffect(() => void yukle().catch((e) => toast.error(hataMesaji(e))), [yukle]);
  useVeriTazele(yukle);

  const { gecer, secici } = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(yeri), [veri]));
  const kapsam = useMemo(() => (veri?.satirlar ?? []).filter((s) => gecer(yeri(s))), [veri, gecer]);
  const eksikli = useMemo(() => kapsam.filter((s) => s.eksik.length), [kapsam]);

  const belgeEkle = useCallback(async (s: Satir, tur: string) => {
    try {
      const n = await window.api["ozluk:ekle"](s.personelId, tur, bugun());
      if (n) { toast.success(`${s.ad}: ${tur} eklendi`); await yukle(); }
    } catch (e) { toast.error(hataMesaji(e)); }
  }, [yukle]);

  const kolonlar = useMemo<ColDef<Satir>[]>(() => [
    ...(firma ? [] : [{ headerName: "Firma", field: "firmaKod", width: 90, ...LISTE_SUZGEC } satisfies ColDef<Satir>]),
    { headerName: "Sicil", field: "sicil", width: 80 },
    { headerName: "Ad soyad", field: "ad", minWidth: 170, flex: 1 },
    { headerName: "Görev", field: "gorev", width: 140, ...LISTE_SUZGEC },
    { headerName: "Lokasyon", field: "lokasyon", width: 150, ...LISTE_SUZGEC },
    { headerName: "İşe giriş", field: "iseGiris", width: 105, valueFormatter: (p) => String(p.value ?? "").split("-").reverse().join(".") },
    { headerName: "Eksik", colId: "eksik", width: 80, type: "rightAligned", valueGetter: (p) => p.data!.eksik.length },
    ...(veri?.zorunlu ?? []).map((tur): ColDef<Satir> => ({
      headerName: tur, colId: `t:${tur}`, width: Math.max(120, tur.length * 9), sortable: true, ...LISTE_SUZGEC,
      valueGetter: (p) => (p.data!.turler[tur] ? "Var" : "Eksik"),
      cellRenderer: (p: { data: Satir }) => p.data.turler[tur]
        ? <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><Check className="size-3.5" /> Var</span>
        : saltOkunur ? <span className="font-medium text-red-700 dark:text-red-400">Eksik</span>
          : <Button size="sm" variant="outline" className="h-6 px-2 text-red-700 dark:text-red-400" title={`${tur} dosyası ekle`} onClick={() => void belgeEkle(p.data, tur)}><Upload /> Eksik</Button>,
    })),
  ], [firma, veri, saltOkunur, belgeEkle]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {secici}
        <AramaIkonu yerTutucu="Ad, sicil, görev ara…" deger={ara} degisti={setAra} />
        <label className="flex items-center gap-1.5 text-xs"><Checkbox checked={hepsi} onCheckedChange={(v) => setHepsi(v === true)} /> Eksiği olmayanları da göster</label>
        <span className="text-xs text-muted-foreground">{veri && `${kapsam.length} çalışan · eksik belgesi olan ${eksikli.length}`}</span>
        <div className="flex-1" />
        {!ayarKapali && islemIzni("parametre.yaz") && <Button size="sm" variant="outline" disabled={!veri} onClick={() => setAyar(veri!.zorunlu)}><ListChecks /> Zorunlu belgeler</Button>}
      </div>
      <VeriTablosu<Satir>
        baslik="Eksik Özlük Evrakı"
        altBaslik={firma?.kod ?? "Tüm firmalar"}
        arama={ara} aramaDegisti={setAra} aramaGizle
        rowData={hepsi ? kapsam : eksikli}
        columnDefs={kolonlar}
        defaultColDef={{ sortable: true, resizable: true }}
        getRowId={(p) => String(p.data.personelId)}
        overlayNoRowsTemplate={!veri ? " " : !veri.zorunlu.length ? "Zorunlu belge seçilmedi" : kapsam.length ? "Eksik belge yok" : "Çalışan yok"}
        satirMenusu={({ satir }) => [
          { etiket: "Özlük dosyasını aç", ikon: FolderOpen, onClick: () => setDosya(satir) },
          { etiket: "Personel kartını aç", ikon: User, onClick: () => personelAc(satir.personelId) },
        ]}
      />
      {dosya && (
        <Dialog open onOpenChange={(a) => { if (!a) { setDosya(null); void yukle(); } }}>
          <DialogContent className="max-h-[86vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{dosya.ad} · özlük dosyası</DialogTitle>
              <DialogDescription>{dosya.eksik.length ? `Eksik: ${dosya.eksik.join(", ")}` : "Zorunlu belgeler tamam."}</DialogDescription>
            </DialogHeader>
            <OzlukDosyasi personelId={dosya.personelId} saltOkunur={saltOkunur} acik />
          </DialogContent>
        </Dialog>
      )}
      {ayar && (
        <Dialog open onOpenChange={(a) => !a && setAyar(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Zorunlu belgeler</DialogTitle>
              <DialogDescription>Her çalışanın özlük dosyasında aranacak belgeler. Tüm firmalar için geçerlidir.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              {OZLUK_TURLERI.map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={ayar.includes(t)} onCheckedChange={(v) => setAyar(v === true ? [...ayar, t] : ayar.filter((x) => x !== t))} /> {t}
                </label>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAyar(null)}>Vazgeç</Button>
              <Button onClick={() => void window.api["ozluk:zorunluKaydet"](ayar).then(async () => { setAyar(null); toast.success("Zorunlu belgeler kaydedildi"); await yukle(); }).catch((e) => toast.error(hataMesaji(e)))}>Kaydet</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

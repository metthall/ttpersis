/**
 * Parametreler > Lokasyon Tanımları > Lokasyon Tanım Eşleştirme:
 * Ortak `Kod` ve `Ortak Ad` sütunlarının yanında dinamik kaynak sütunları (`Korgün`, `Puantaj`, `Zirve`…).
 * "Sütun Ekle" tıklandığında 2 sütunlu (Kod, Lokasyon İsmi) Excel dosya seçicisi açılır.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CellValueChangedEvent, ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { AlertTriangle, Columns3, Download, FileSpreadsheet, Plus, Search, Trash2, Upload } from "lucide-react";
import type {
  LokasyonEslesmeExcelOnizleme, LokasyonEslesmeSatiri, LokasyonEslesmeTablosu, LokasyonKaynak,
} from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { useSaltOkunur } from "../../uygulama";
import { useVeriTazele } from "@/lib/tazele";

export function LokasyonEslesme() {
  const saltOkunur = useSaltOkunur();
  const [veri, setVeri] = useState<LokasyonEslesmeTablosu | null>(null);
  const [ara, setAra] = useState("");
  const [bosSutunAcik, setBosSutunAcik] = useState(false);
  const [yeniSutunAd, setYeniSutunAd] = useState("");
  const [silKaynak, setSilKaynak] = useState<LokasyonKaynak | null>(null);

  // Excel'den sütun ekleme / güncelleme önizleme penceresi
  const [onizleme, setOnizleme] = useState<LokasyonEslesmeExcelOnizleme | null>(null);
  const [hedefKaynakId, setHedefKaynakId] = useState<number | null>(null);
  const [sutunAdi, setSutunAdi] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  const yukle = useCallback(async () => {
    setVeri(await window.api["lokasyon:eslesmeTablo"]());
  }, []);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const sablonIndir = async () => {
    try {
      const yol = await window.api["lokasyon:eslesmeSablon"]();
      if (yol) toast.success("2 sütunlu Lokasyon Eşleştirme şablonu kaydedildi", { description: yol });
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  /** "+ Sütun Ekle" (veya mevcut sütunda "Güncelle") doğrudan dosya seçiciyi açar. */
  const exceldenSutunSec = async (mevcutKaynak?: LokasyonKaynak) => {
    try {
      const yol = await window.api["dosya:excelSec"]();
      if (!yol) return;
      const o = await window.api["lokasyon:eslesmeExcelOku"](yol);
      setHedefKaynakId(mevcutKaynak?.id ?? null);
      setSutunAdi(mevcutKaynak?.ad ?? o.onerilenAd);
      setOnizleme(o);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const excelKaydet = async () => {
    if (!onizleme) return;
    const hedef = hedefKaynakId ?? sutunAdi.trim();
    if (!hedef) return toast.warning("Sütun adı girin");
    setKaydediliyor(true);
    try {
      const r = await window.api["lokasyon:eslesmeTopluKaydet"](
        hedef,
        onizleme.eslesen.map((x) => ({ kod: x.kod, ad: x.hariciAd })),
      );
      const ek = r.bulunamayanKodlar.length ? `, ${r.bulunamayanKodlar.length} kod bulunamadı` : "";
      toast.success(`"${r.kaynakAd}" sütununa ${r.yazilan} eşleştirme kaydedildi${ek}`);
      setOnizleme(null);
      setHedefKaynakId(null);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(false);
    }
  };

  const bosSutunEkle = async () => {
    const ad = yeniSutunAd.trim();
    if (!ad) return toast.warning("Sütun adı yazın");
    try {
      await window.api["lokasyon:kaynakKaydet"](ad);
      setYeniSutunAd("");
      setBosSutunAcik(false);
      await yukle();
      toast.success(`"${ad}" sütunu eklendi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const doluSayilari = useMemo(() => {
    const sayac = new Map<number, number>();
    if (!veri) return sayac;
    for (const s of veri.satirlar) {
      for (const [kid, val] of Object.entries(s.degerler)) {
        if (val?.trim()) {
          const id = Number(kid);
          sayac.set(id, (sayac.get(id) ?? 0) + 1);
        }
      }
    }
    return sayac;
  }, [veri]);

  const suzulen = useMemo(() => {
    if (!veri) return [];
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    if (!q) return veri.satirlar;
    return veri.satirlar.filter((s) =>
      s.kod.toLocaleLowerCase("tr-TR").includes(q)
      || s.ad.toLocaleLowerCase("tr-TR").includes(q)
      || Object.values(s.degerler).some((v) => v.toLocaleLowerCase("tr-TR").includes(q)),
    );
  }, [veri, ara]);

  const kolonlar = useMemo<ColDef<LokasyonEslesmeSatiri>[]>(() => {
    const baz: ColDef<LokasyonEslesmeSatiri>[] = [
      { field: "kod", headerName: "Kod", width: 96, pinned: "left", editable: false },
      { field: "ad", headerName: "Ortak Ad", width: 220, pinned: "left", editable: false },
    ];
    const kaynakKolonlari: ColDef<LokasyonEslesmeSatiri>[] = (veri?.kaynaklar ?? []).map((k) => ({
      colId: `k:${k.id}`,
      headerName: k.ad,
      minWidth: 185,
      flex: 1,
      editable: !saltOkunur,
      valueGetter: (p) => p.data?.degerler[k.id] ?? "",
      valueSetter: (p) => {
        if (!p.data) return false;
        const v = String(p.newValue ?? "").trim();
        p.data.degerler = { ...p.data.degerler };
        if (v) p.data.degerler[k.id] = v;
        else delete p.data.degerler[k.id];
        return true;
      },
    }));
    return [...baz, ...kaynakKolonlari];
  }, [veri?.kaynaklar, saltOkunur]);

  const hucreDegisti = async (e: CellValueChangedEvent<LokasyonEslesmeSatiri>) => {
    const colId = e.colDef.colId;
    if (!colId?.startsWith("k:") || !e.data) return;
    const kaynakId = Number(colId.slice(2));
    const yeniDeger = e.data.degerler[kaynakId] ?? null;
    try {
      await window.api["lokasyon:eslesmeHucreKaydet"](kaynakId, e.data.lokasyonId, yeniDeger);
    } catch (err) {
      toast.error(hataMesaji(err));
      await yukle();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Harici Excel’lerdeki (Korgün, Puantaj, Zirve, İSG, Finans…) farklı lokasyon yazılışlarını ortak <b>Kod</b> ile eşleştirin. Aynı yerin birden çok yazılışı varsa araya <b>;</b> koyun. Hücreye çift tıklayarak doğrudan düzenleyebilirsiniz.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <AramaIkonu yerTutucu="Kod veya isim ara…" deger={ara} degisti={setAra} />
          <Button size="sm" variant="outline" onClick={() => void sablonIndir()}>
            <Download className="size-3.5" /> Şablon indir
          </Button>
          {!saltOkunur && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setBosSutunAcik(true)}>
                <Columns3 className="size-3.5" /> Boş sütun
              </Button>
              <Button size="sm" onClick={() => void exceldenSutunSec()}>
                <Plus className="size-3.5" /> Sütun ekle (Excel)
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Kaynak sütun rozetleri (Excel'den güncelle / sil) */}
      {!!veri?.kaynaklar.length && (
        <div className="flex flex-wrap items-center gap-1.5">
          {veri.kaynaklar.map((k) => (
            <div key={k.id} className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs">
              <span className="font-medium">{k.ad}</span>
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                {doluSayilari.get(k.id) ?? 0}/{veri.satirlar.length}
              </Badge>
              {!saltOkunur && (
                <>
                  <button
                    title={`${k.ad} sütununu 2 sütunlu Excel'den güncelle`}
                    className="text-muted-foreground hover:text-primary"
                    onClick={() => void exceldenSutunSec(k)}
                  >
                    <Upload className="size-3" />
                  </button>
                  <button
                    title={`${k.ad} sütununu sil`}
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => setSilKaynak(k)}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <VeriTablosu<LokasyonEslesmeSatiri>
        baslik="Lokasyon Tanım Eşleştirme"
        arama={ara}
        aramaDegisti={setAra}
        aramaGizle
        aramaYerTutucu="Kod veya isim ara…"
        rowData={suzulen}
        columnDefs={kolonlar}
        defaultColDef={{ sortable: true, resizable: true, filter: true }}
        getRowId={(p) => String(p.data.lokasyonId)}
        onCellValueChanged={hucreDegisti}
        stopEditingWhenCellsLoseFocus
      />

      {/* Excel sütun ekleme / güncelleme önizleme penceresi */}
      <Dialog open={!!onizleme} onOpenChange={(a) => !a && setOnizleme(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="size-4" />
              {hedefKaynakId ? "Eşleştirme Sütununu Güncelle" : "Excel'den Eşleştirme Sütunu Ekle"}
            </DialogTitle>
            <DialogDescription>
              {onizleme?.dosya} — 2 sütunlu şablon (Kod, Lokasyon İsmi) okundu.
            </DialogDescription>
          </DialogHeader>
          {onizleme && (
            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label htmlFor="lok-kaynak-ad">Sütun adı</Label>
                <Input
                  id="lok-kaynak-ad"
                  value={sutunAdi}
                  disabled={hedefKaynakId !== null}
                  onChange={(e) => setSutunAdi(e.target.value)}
                  placeholder="ör. Korgün, Puantaj, Zirve, İSG, Finans"
                />
              </div>

              <div className="flex flex-wrap gap-3 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                <span>Eşleşen: <b>{onizleme.eslesen.length}</b></span>
                <span>Boş atlanan: <b>{onizleme.atlananBos}</b></span>
                <span className={onizleme.bulunamayanKodlar.length ? "text-red-700 dark:text-red-300" : ""}>
                  Bulunamayan kod: <b>{onizleme.bulunamayanKodlar.length}</b>
                </span>
              </div>

              {onizleme.bulunamayanKodlar.length > 0 && (
                <div className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                  <div className="flex items-center gap-1 font-semibold">
                    <AlertTriangle className="size-3.5" /> Ortak katalogda bulunmayan kodlar (atlanacak):
                  </div>
                  <div className="mt-1">{onizleme.bulunamayanKodlar.slice(0, 15).join(", ")}{onizleme.bulunamayanKodlar.length > 15 ? "…" : ""}</div>
                </div>
              )}

              {onizleme.cakisanAdlar.length > 0 && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <div className="font-semibold">Aynı isim birden çok koda yazılmış (ilk kod esas alınır):</div>
                  <div className="mt-1">{onizleme.cakisanAdlar.slice(0, 10).join(" · ")}</div>
                </div>
              )}

              {onizleme.eslesen.length > 0 && (
                <div className="max-h-48 overflow-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-card text-left text-muted-foreground">
                      <tr className="border-b">
                        <th className="px-2 py-1.5">Kod</th>
                        <th className="px-2 py-1.5">Ortak Ad</th>
                        <th className="px-2 py-1.5">{sutunAdi || "Harici İsim"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {onizleme.eslesen.slice(0, 50).map((x) => (
                        <tr key={`${x.kod}:${x.hariciAd}`} className="border-b last:border-0">
                          <td className="px-2 py-1 font-mono">{x.kod}</td>
                          <td className="px-2 py-1 text-muted-foreground">{x.ortakAd}</td>
                          <td className="px-2 py-1 font-medium">{x.hariciAd}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOnizleme(null)}>Vazgeç</Button>
            <Button disabled={kaydediliyor || !onizleme?.eslesen.length || (!hedefKaynakId && !sutunAdi.trim())} onClick={() => void excelKaydet()}>
              {kaydediliyor ? "Kaydediliyor…" : `${onizleme?.eslesen.length ?? 0} eşleştirmeyi kaydet`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Boş sütun ekleme */}
      <Dialog open={bosSutunAcik} onOpenChange={setBosSutunAcik}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Boş Eşleştirme Sütunu Ekle</DialogTitle>
            <DialogDescription>Hücreleri elle doldurmak için yeni bir kaynak sütunu oluşturun.</DialogDescription>
          </DialogHeader>
          <Input
            placeholder="ör. İSG, Finans, Kargo"
            value={yeniSutunAd}
            onChange={(e) => setYeniSutunAd(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void bosSutunEkle(); }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setBosSutunAcik(false)}>Vazgeç</Button>
            <Button onClick={() => void bosSutunEkle()}>Sütun oluştur</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Onay
        acik={!!silKaynak}
        kapat={() => setSilKaynak(null)}
        baslik={`"${silKaynak?.ad ?? ""}" eşleştirme sütunu silinsin mi?`}
        aciklama="Bu sütundaki tüm harici isim eşleştirmeleri kaldırılır; ortak lokasyon kayıtları etkilenmez."
        onayla={() => silKaynak && window.api["lokasyon:kaynakSil"](silKaynak.id).then(yukle, (e) => toast.error(hataMesaji(e)))}
      />
    </div>
  );
}

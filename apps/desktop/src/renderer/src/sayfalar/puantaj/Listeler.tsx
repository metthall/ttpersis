/**
 * Puantajın iş listeleri: istisna listesi (tıklayınca düzeltme) ve günlük kırpma onayı.
 * Kırpma: onaylanmayan günde ham süre esastır. Bekleyenlerin hepsi seçili gelir; istenmeyenin işareti kaldırılıp kalanlar
 * toplu onaylanır. Eşik ve üzeri kırpılan günler renkle işaretlenir.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, GridApi, RowSelectionOptions } from "ag-grid-community";
import { toast } from "sonner";
import { ISTISNA_ADI, dkMetni, gunHesapla, kirpDk, type GunSonucu, type KirpmaKarari } from "@bordro/db/puantaj-hesap";
import type { PuantajAyi, PuantajGun } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { hataMesaji } from "@/lib/bicim";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { trTarih, type DuzeltilecekGun } from "./Duzeltme";

export interface GunSatiri {
  kisiId: number;
  sicil: string;
  ad: string;
  lokasyon: string;
  tarih: string;
  gun: PuantajGun;
  sonuc: GunSonucu;
}

/** Ayın dolu kişi-günleri, tarih sırasıyla. */
export function gunSatirlari(veri: PuantajAyi): GunSatiri[] {
  const onEk = `${veri.yil}-${String(veri.ay).padStart(2, "0")}-`;
  const l: GunSatiri[] = [];
  for (const k of veri.kisiler) {
    k.gunler.forEach((g, i) => {
      if (!g) return;
      l.push({
        kisiId: k.kisiId, sicil: k.sicil, ad: k.personelAd ?? k.ad, lokasyon: g.lokasyon ?? k.lokasyon ?? "",
        tarih: onEk + String(i + 1).padStart(2, "0"), gun: g, sonuc: gunHesapla(g, veri.kurallar),
      });
    });
  }
  return l.sort((a, b) => a.tarih.localeCompare(b.tarih));
}

const varsayilan: ColDef = { sortable: true, filter: true, resizable: true, suppressMovable: true };
const temel: ColDef<GunSatiri>[] = [
  { headerName: "Tarih", width: 112, ...ORTA_KOLON, valueGetter: (p) => p.data!.tarih, valueFormatter: (p) => trTarih(p.value as string) },
  { headerName: "Sicil", width: 80, ...ORTA_KOLON, valueGetter: (p) => p.data!.sicil },
  { headerName: "Ad soyad", width: 180, valueGetter: (p) => p.data!.ad },
  { headerName: "Lokasyon", width: 150, ...LISTE_SUZGEC, valueGetter: (p) => p.data!.lokasyon },
  { headerName: "Giriş", width: 76, ...ORTA_KOLON, valueGetter: (p) => p.data!.gun.giris ?? "" },
  { headerName: "Çıkış", width: 76, ...ORTA_KOLON, valueGetter: (p) => p.data!.gun.cikis ?? "" },
];
const anahtar = (s: GunSatiri) => `${s.kisiId}|${s.tarih}`;

export function IstisnaListesi({ satirlar, ara, duzelt }: { satirlar: GunSatiri[]; ara: string; duzelt: (g: DuzeltilecekGun) => void }) {
  const [duzeltilenler, setDuzeltilenler] = useState(false);
  const liste = useMemo(() => satirlar.filter((s) => s.sonuc.istisna || (duzeltilenler && s.gun.duzeltme)), [satirlar, duzeltilenler]);
  const kolonlar = useMemo<ColDef<GunSatiri>[]>(() => [
    ...temel,
    { headerName: "Kod", width: 72, ...ORTA_KOLON, ...LISTE_SUZGEC, valueGetter: (p) => p.data!.gun.kod ?? "" },
    { headerName: "İstisna", width: 190, ...LISTE_SUZGEC, valueGetter: (p) => (p.data!.sonuc.istisna ? ISTISNA_ADI[p.data!.sonuc.istisna] : "") },
    {
      headerName: "Düzeltme", flex: 1, minWidth: 220,
      valueGetter: (p) => { const d = p.data!.gun.duzeltme; return d ? `${d.kaynak} · ${d.aciklama}${d.hamDegisti ? " (ham kayıt değişti)" : ""}` : ""; },
    },
  ], []);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>{liste.length} gün. Düzeltmek için satıra tıklayın.</span>
        <label className="flex items-center gap-1.5">
          <Checkbox checked={duzeltilenler} onCheckedChange={(v) => setDuzeltilenler(v === true)} /> Düzeltilenleri de göster
        </label>
      </div>
      <VeriTablosu<GunSatiri>
        baslik="Puantaj İstisnaları"
        arama={ara}
        aramaGizle
        aramaYerTutucu="Ad, sicil, lokasyon, istisna ara…"
        kapsayiciOzellik={{ "data-puantaj-istisna": "" }}
        rowData={liste}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => anahtar(p.data)}
        onRowClicked={(e) => duzelt({ kisiId: e.data!.kisiId, tarih: e.data!.tarih, ad: e.data!.ad, gun: e.data!.gun })}
        overlayNoRowsTemplate="İstisna yok"
      />
    </div>
  );
}

const DURUM = { ONAY: "Onaylandı", RET: "Reddedildi" } as const;

export function KirpmaListesi({ firmaBul, kapsam, satirlar, ara, lokasyon, esikDk, saltOkunur, bitti }: {
  /** Kaydı ait olduğu firmaya yazmak için: kişi → firma */
  firmaBul: (kisiId: number) => number;
  /** Seçili firma kapsamı; değişince işareti kaldırılan günler unutulur */
  kapsam: string;
  /** Lokasyon süzgeci uygulanmış günler */
  satirlar: GunSatiri[];
  ara: string;
  lokasyon: string | null;
  esikDk: number;
  saltOkunur: boolean;
  bitti: () => Promise<void>;
}) {
  const [yalnizBekleyen, setYalnizBekleyen] = useState(true);
  const [onayAcik, setOnayAcik] = useState(false);
  const [suruyor, setSuruyor] = useState(false);
  const adaylar = useMemo(() => satirlar.filter((s) => s.sonuc.kirpFarkDk > 0), [satirlar]);
  const bekleyen = adaylar.filter((s) => !s.gun.kirpma);
  const liste = yalnizBekleyen ? bekleyen : adaylar;

  /** İşareti kaldırılan günler; liste yenilense de seçim dışında kalırlar. */
  const haric = useRef(new Set<string>());
  const izgara = useRef<GridApi<GunSatiri> | null>(null);
  const [secilen, setSecilen] = useState<GunSatiri[]>([]);

  /** Yalnız ekrandaki (arama ve süzgece uyan) satırlar onaylanır; gizli kalan seçili gün onaylanmaz. */
  const secileniTopla = () => {
    const l: GunSatiri[] = [];
    izgara.current?.forEachNodeAfterFilter((n) => { if (n.data && !n.data.gun.kirpma && n.isSelected()) l.push(n.data); });
    setSecilen(l);
  };
  const secimiUygula = () => {
    izgara.current?.forEachNode((n) => n.setSelected(!!n.data && !n.data.gun.kirpma && !haric.current.has(anahtar(n.data)), false, "api"));
    secileniTopla();
  };
  useEffect(() => { haric.current.clear(); }, [kapsam]);
  const secimAyari = useMemo<RowSelectionOptions<GunSatiri>>(() => ({
    mode: "multiRow", checkboxes: true, headerCheckbox: true, selectAll: "filtered", enableClickSelection: false,
    isRowSelectable: (n) => !saltOkunur && !n.data?.gun.kirpma,
  }), [saltOkunur]);

  const karar = async (gunler: GunSatiri[], k: KirpmaKarari | null) => {
    setSuruyor(true);
    try {
      const firmaGunleri = new Map<number, Array<{ kisiId: number; tarih: string }>>();
      for (const s of gunler) {
        const f = firmaBul(s.kisiId);
        firmaGunleri.set(f, [...(firmaGunleri.get(f) ?? []), { kisiId: s.kisiId, tarih: s.tarih }]);
      }
      let n = 0;
      for (const [f, l] of firmaGunleri) n += await window.api["puantaj:kirpmaKarar"](f, l, k);
      if (gunler.length > 1) toast.success(`${n} gün ${k === "RET" ? "reddedildi" : "onaylandı"}`);
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSuruyor(false);
    }
  };

  const kolonlar = useMemo<ColDef<GunSatiri>[]>(() => [
    { ...temel[0]!, width: 108 },
    { ...temel[2]!, width: 165 },
    { ...temel[3]!, width: 140 },
    { headerName: "Giriş-çıkış", width: 112, ...ORTA_KOLON, valueGetter: (p) => `${p.data!.gun.giris}–${p.data!.gun.cikis}` },
    { headerName: "Süre", width: 78, ...SAYI_KOLONU, valueGetter: (p) => p.data!.sonuc.hamDk!, valueFormatter: (p) => dkMetni(p.value as number) },
    { headerName: "Kırpılmış", width: 92, ...SAYI_KOLONU, valueGetter: (p) => kirpDk(p.data!.sonuc.hamDk!), valueFormatter: (p) => dkMetni(p.value as number) },
    {
      headerName: "Fark", width: 78, ...SAYI_KOLONU, valueGetter: (p) => p.data!.sonuc.kirpFarkDk, valueFormatter: (p) => dkMetni(p.value as number),
      cellClass: (p) => ((p.value as number) >= esikDk ? "font-semibold text-amber-700 dark:text-amber-400" : ""),
    },
    {
      headerName: "Karar", flex: 1, minWidth: 180, ...LISTE_SUZGEC,
      valueGetter: (p) => (p.data!.gun.kirpma ? DURUM[p.data!.gun.kirpma] : "Bekliyor"),
      cellRenderer: (p: { data: GunSatiri }) => (p.data.gun.kirpma ? (
        <div className="flex items-center gap-2">
          <span>{DURUM[p.data.gun.kirpma]}</span>
          <Button size="sm" variant="ghost" className="h-6 px-2" disabled={saltOkunur || suruyor} onClick={() => void karar([p.data], null)}>Geri al</Button>
        </div>
      ) : (
        <div className="flex h-full items-center gap-1">
          <Button size="sm" variant="outline" className="h-6 px-2" disabled={saltOkunur || suruyor} onClick={() => void karar([p.data], "ONAY")}>Onayla</Button>
          <Button size="sm" variant="ghost" className="h-6 px-2" disabled={saltOkunur || suruyor} onClick={() => void karar([p.data], "RET")}>Reddet</Button>
        </div>
      )),
    },
  // karar() her çizimde yenilenir ama yalnız sabit girdilere (firmaBul, bitti) dayanır
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [esikDk, saltOkunur, suruyor, firmaBul, bitti]);

  const onayli = adaylar.filter((s) => s.gun.kirpma === "ONAY");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          {bekleyen.length} gün bekliyor ({bekleyen.filter((s) => s.sonuc.kirpFarkDk >= esikDk).length} tanesi {dkMetni(esikDk)} ve üzeri) ·{" "}
          {onayli.length} gün onaylı ({dkMetni(onayli.reduce((t, s) => t + s.sonuc.kirpFarkDk, 0))} kırpıldı). Onaylanmayan günde ham süre esastır.
        </span>
        <label className="flex items-center gap-1.5">
          <Checkbox checked={yalnizBekleyen} onCheckedChange={(v) => setYalnizBekleyen(v === true)} /> Yalnız bekleyenler
        </label>
        <div className="flex-1" />
        <Button size="sm" disabled={saltOkunur || suruyor || secilen.length === 0} onClick={() => setOnayAcik(true)}>
          Seçilenleri onayla ({secilen.length})
        </Button>
      </div>
      <VeriTablosu<GunSatiri>
        baslik="Günlük Kırpma Onayı"
        arama={ara}
        aramaGizle
        aramaYerTutucu="Ad, sicil, lokasyon ara…"
        kapsayiciOzellik={{ "data-puantaj-kirpma": "" }}
        rowData={liste}
        columnDefs={kolonlar}
        defaultColDef={varsayilan}
        getRowId={(p) => anahtar(p.data)}
        rowSelection={secimAyari}
        onGridReady={(e) => { izgara.current = e.api; }}
        onFirstDataRendered={secimiUygula}
        onRowDataUpdated={secimiUygula}
        onFilterChanged={secileniTopla}
        onRowSelected={(e) => {
          if (!e.data || e.source.startsWith("api") || e.source === "rowDataChanged") return;
          if (e.node.isSelected()) haric.current.delete(anahtar(e.data));
          else haric.current.add(anahtar(e.data));
        }}
        onSelectionChanged={secileniTopla}
        overlayNoRowsTemplate={yalnizBekleyen ? "Onay bekleyen gün yok" : "Kırpılacak gün yok"}
      />
      {onayAcik && (
        <Dialog open onOpenChange={(a) => !a && setOnayAcik(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Toplu kırpma onayı</DialogTitle>
              <DialogDescription>
                {lokasyon ?? "Tüm lokasyonlar"}: {secilen.length} günde toplam {dkMetni(secilen.reduce((t, s) => t + s.sonuc.kirpFarkDk, 0))} süre
                kırpılacak; {secilen.filter((s) => s.sonuc.kirpFarkDk >= esikDk).length} günde kırpılan süre {dkMetni(esikDk)} ve üzeri.
                Her karar sonradan tek tek geri alınabilir.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOnayAcik(false)}>Vazgeç</Button>
              <Button onClick={() => { setOnayAcik(false); void karar(secilen, "ONAY"); }}>Onayla</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

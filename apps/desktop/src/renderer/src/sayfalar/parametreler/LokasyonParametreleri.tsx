/**
 * Parametreler > Lokasyon Tanımları:
 * - Ortak Lokasyon Kataloğu (4 firma arası tekil kod)
 * - Lokasyon Tipleri (SGK, Norm Kadro, Çalışılan + Bölgesel ve özel tipler)
 * - Gruplamalı/hiyerarşik lokasyonlar ve iç lokasyon üyelikleri
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CellValueChangedEvent, ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Download, FileSpreadsheet, FolderTree, Lock, Plus, Save, Search, Trash2 } from "lucide-react";
import {
  LOKASYON_BIRIMLERI, LOKASYON_DURUMLARI,
  type Firma, type LokasyonGrupDetay, type LokasyonKatalogSatiri, type LokasyonTipi,
} from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { ISLEM_KOLONU, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { LokasyonEslesme } from "./LokasyonEslesme";
import { useVeriTazele } from "@/lib/tazele";

export function LokasyonParametreleri() {
  return (
    <Tabs defaultValue="katalog" className="flex min-h-0 flex-1 flex-col gap-2 pt-2">
      <TabsList className="w-fit">
        <TabsTrigger value="katalog">Ortak Lokasyon Kataloğu</TabsTrigger>
        <TabsTrigger value="eslesme">Lokasyon Tanım Eşleştirme</TabsTrigger>
        <TabsTrigger value="tipler"><FolderTree className="size-3.5" /> Tipler ve Gruplamalı Lokasyonlar</TabsTrigger>
      </TabsList>
      <TabsContent value="katalog" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <OrtakKatalog />
      </TabsContent>
      <TabsContent value="eslesme" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <LokasyonEslesme />
      </TabsContent>
      <TabsContent value="tipler" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <TiplerVeGruplar />
      </TabsContent>
    </Tabs>
  );
}

function OrtakKatalog() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, excelAktarimAc } = useCalisma();
  const [liste, setListe] = useState<LokasyonKatalogSatiri[]>([]);
  const [ara, setAra] = useState("");
  const [yeni, setYeni] = useState({ kod: "", ad: "", firmaId: "" });
  const [silinecek, setSilinecek] = useState<LokasyonKatalogSatiri | null>(null);

  const yukle = useCallback(async () => {
    setListe(await window.api["lokasyon:katalog"]());
  }, []);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  useEffect(() => {
    if (!yeni.firmaId && (firma || firmalar[0])) {
      setYeni((p) => ({ ...p, firmaId: String(firma?.id ?? firmalar[0]!.id) }));
    }
  }, [firma, firmalar, yeni.firmaId]);

  const firmaMap = useMemo(() => new Map<number, Firma>(firmalar.map((f) => [f.id, f])), [firmalar]);

  const suzulen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    if (!q) return liste;
    return liste.filter((l) =>
      l.kod.toLocaleLowerCase("tr-TR").includes(q)
      || l.ad.toLocaleLowerCase("tr-TR").includes(q)
      || l.firmaKod.toLocaleLowerCase("tr-TR").includes(q)
      || l.gruplar.some((g) => g.grupAd.toLocaleLowerCase("tr-TR").includes(q)),
    );
  }, [liste, ara]);

  const kolonlar = useMemo<ColDef<LokasyonKatalogSatiri>[]>(() => [
    { field: "kod", headerName: "Kod", width: 96, pinned: "left" },
    { field: "ad", headerName: "Lokasyon adı", flex: 1, minWidth: 190 },
    {
      field: "firmaKod", headerName: "Bağlı firma", width: 120, editable: false, ...LISTE_SUZGEC,
      valueGetter: (p) => firmaMap.get(p.data!.firma_id)?.kod ?? p.data!.firmaKod,
    },
    {
      field: "birim", headerName: "Birim", width: 105, ...LISTE_SUZGEC,
      cellEditor: "agSelectCellEditor", cellEditorParams: { values: [...LOKASYON_BIRIMLERI] },
    },
    { field: "konsept", headerName: "Konsept", width: 100, ...LISTE_SUZGEC },
    { field: "bolge", headerName: "Bölge", width: 115, ...LISTE_SUZGEC },
    { field: "il", headerName: "İl", width: 110, ...LISTE_SUZGEC },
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
    {
      headerName: "Bağlı gruplar", flex: 1, minWidth: 170, editable: false,
      valueGetter: (p) => p.data!.gruplar.map((g) => `${g.tipAd}: ${g.grupAd}`).join(" · "),
    },
    {
      field: "aktif", headerName: "Aktif", width: 76, cellDataType: "boolean",
      valueGetter: (p) => p.data?.aktif === 1,
      valueSetter: (p) => { p.data.aktif = p.newValue ? 1 : 0; return true; },
    },
    ...(saltOkunur ? [] : [{
      headerName: "", width: 52, editable: false, ...ISLEM_KOLONU,
      cellRenderer: (p: { data?: LokasyonKatalogSatiri }) => (
        <button title="Lokasyonu sil" className="text-muted-foreground hover:text-destructive" onClick={() => p.data && setSilinecek(p.data)}>
          <Trash2 className="size-4" />
        </button>
      ),
    } satisfies ColDef<LokasyonKatalogSatiri>]),
  ], [firmaMap, saltOkunur]);

  const degisti = async (e: CellValueChangedEvent<LokasyonKatalogSatiri>) => {
    const alan = e.colDef.field as string | undefined;
    if (!alan || !e.data || alan === "firmaKod") return;
    const v = (e.data as unknown as Record<string, unknown>)[alan];
    try {
      await window.api["kayit:guncelle"]("lokasyon", e.data.id, { [alan]: v === "" ? null : v });
    } catch (err) {
      toast.error(hataMesaji(err));
    }
    await yukle();
  };

  const ekle = async () => {
    const kod = yeni.kod.trim().toLocaleUpperCase("tr-TR");
    const ad = yeni.ad.trim();
    const fid = Number(yeni.firmaId || firma?.id || firmalar[0]?.id);
    if (!kod || !ad || !fid) return toast.warning("Kod, lokasyon adı ve bağlı firma seçin");
    try {
      await window.api["kayit:ekle"]("lokasyon", { firma_id: fid, kod, ad });
      setYeni((p) => ({ ...p, kod: "", ad: "" }));
      await yukle();
      toast.success(`${kod} eklendi`);
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  const sil = async (l: LokasyonKatalogSatiri) => {
    try {
      await window.api["kayit:sil"]("lokasyon", l.id);
      await yukle();
    } catch (err) {
      toast.error(hataMesaji(err));
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Kodlar tüm 4 firma genelinde tekildir ({liste.length} lokasyon). Bir firmanın personeli başka bir firmanın veya SGK’sız çadır/garajın lokasyonuna atanabilir.
        </p>
        <div className="flex items-center gap-2">
          <AramaIkonu yerTutucu="Kod, ad, grup ara…" deger={ara} degisti={setAra} />
          <Button size="sm" variant="ghost" onClick={() => void window.api["ice:sablonBos"]("lokasyon").then((y) => y && toast.success("Lokasyon şablonu kaydedildi", { description: y }), (e) => toast.error(hataMesaji(e)))}>
            <Download /> Şablon
          </Button>
          {!saltOkunur && (
            <Button size="sm" variant="outline" onClick={() => excelAktarimAc("lokasyon")}>
              <FileSpreadsheet /> Excel'den Aktar
            </Button>
          )}
        </div>
      </div>

      {!saltOkunur && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ekle(); }}>
          <Input className="h-8 w-28" placeholder="Kod (CK84)" value={yeni.kod} onChange={(e) => setYeni((p) => ({ ...p, kod: e.target.value }))} />
          <Input className="h-8 min-w-56 flex-1" placeholder="Lokasyon adı (ör. Ankara Optimum Çadır)" value={yeni.ad} onChange={(e) => setYeni((p) => ({ ...p, ad: e.target.value }))} />
          <div className="w-40">
            <Secim
              deger={yeni.firmaId || null}
              degisti={(v) => setYeni((p) => ({ ...p, firmaId: v ?? "" }))}
              secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: f.kod }))}
              yerTutucu="Bağlı firma"
            />
          </div>
          <Button size="sm" type="submit"><Plus /> Ekle</Button>
        </form>
      )}

      <VeriTablosu<LokasyonKatalogSatiri>
        baslik="Ortak Lokasyon Kataloğu"
        arama={ara}
        aramaDegisti={setAra}
        aramaGizle
        aramaYerTutucu="Kod, ad, grup ara…"
        rowData={suzulen}
        columnDefs={kolonlar}
        defaultColDef={{ editable: !saltOkunur, sortable: true, resizable: true, filter: true }}
        getRowId={(p) => String(p.data.id)}
        onCellValueChanged={degisti}
        stopEditingWhenCellsLoseFocus
        satirMenusu={({ satir }) => (!saltOkunur ? [
          { etiket: "Lokasyonu sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
        ] : [])}
      />

      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.kod ?? ""} ${silinecek?.ad ?? ""} silinsin mi?`}
        aciklama="Bağlı personeli olan lokasyon silinemez; pasif yapmayı tercih edin."
        onayla={() => silinecek && sil(silinecek)}
      />
    </div>
  );
}

function TiplerVeGruplar() {
  const saltOkunur = useSaltOkunur();
  const [tipler, setTipler] = useState<LokasyonTipi[]>([]);
  const [gruplar, setGruplar] = useState<LokasyonGrupDetay[]>([]);
  const [katalog, setKatalog] = useState<LokasyonKatalogSatiri[]>([]);
  const [seciliTipId, setSeciliTipId] = useState<number | null>(null);
  const [seciliGrupId, setSeciliGrupId] = useState<number | null>(null);
  const [seciliUyeler, setSeciliUyeler] = useState<Set<number>>(new Set());
  const [uyeAra, setUyeAra] = useState("");
  const [yeniTip, setYeniTip] = useState({ kod: "", ad: "", gruplamali: true, coklu: false, aciklama: "" });
  const [yeniGrup, setYeniGrup] = useState({ kod: "", ad: "", ustId: "" });
  const [silTip, setSilTip] = useState<LokasyonTipi | null>(null);
  const [silGrup, setSilGrup] = useState<LokasyonGrupDetay | null>(null);

  const yukle = useCallback(async () => {
    const [t, g, k] = await Promise.all([
      window.api["lokasyon:tipListe"](),
      window.api["lokasyon:grupListe"](),
      window.api["lokasyon:katalog"](),
    ]);
    setTipler(t);
    setGruplar(g);
    setKatalog(k);
    setSeciliTipId((onceki) => (onceki && t.some((x) => x.id === onceki) ? onceki : (t.find((x) => x.gruplamali === 1)?.id ?? t[0]?.id ?? null)));
  }, []);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle, { uzak: false });   // üye işaretleri kaydedilmeden tutulur

  const seciliTip = useMemo(() => tipler.find((t) => t.id === seciliTipId) ?? null, [tipler, seciliTipId]);
  const tipGruplari = useMemo(() => gruplar.filter((g) => g.tip_id === seciliTipId), [gruplar, seciliTipId]);
  const seciliGrup = useMemo(() => tipGruplari.find((g) => g.id === seciliGrupId) ?? null, [tipGruplari, seciliGrupId]);

  useEffect(() => {
    if (!tipGruplari.length) {
      setSeciliGrupId(null);
      setSeciliUyeler(new Set());
      return;
    }
    const hedef = tipGruplari.find((g) => g.id === seciliGrupId) ?? tipGruplari[0]!;
    if (hedef.id !== seciliGrupId) setSeciliGrupId(hedef.id);
    setSeciliUyeler(new Set(hedef.uyeIds));
  }, [tipGruplari, seciliGrupId]);

  const uyeAdaylari = useMemo(() => {
    const q = uyeAra.trim().toLocaleLowerCase("tr-TR");
    if (!q) return katalog;
    return katalog.filter((l) =>
      l.kod.toLocaleLowerCase("tr-TR").includes(q)
      || l.ad.toLocaleLowerCase("tr-TR").includes(q)
      || (l.bolge ?? "").toLocaleLowerCase("tr-TR").includes(q)
      || (l.il ?? "").toLocaleLowerCase("tr-TR").includes(q),
    );
  }, [katalog, uyeAra]);

  const tipEkle = async () => {
    if (!yeniTip.kod.trim() || !yeniTip.ad.trim()) return toast.warning("Tip kodu ve adı girin");
    try {
      const id = await window.api["lokasyon:tipKaydet"]({
        kod: yeniTip.kod,
        ad: yeniTip.ad,
        gruplamali: yeniTip.gruplamali,
        coklu_uyelik: yeniTip.coklu,
        aciklama: yeniTip.aciklama || null,
      });
      setYeniTip({ kod: "", ad: "", gruplamali: true, coklu: false, aciklama: "" });
      await yukle();
      setSeciliTipId(id);
      toast.success("Lokasyon tipi eklendi");
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const grupEkle = async () => {
    if (!seciliTip || seciliTip.gruplamali !== 1) return;
    if (!yeniGrup.kod.trim() || !yeniGrup.ad.trim()) return toast.warning("Grup kodu ve adı girin");
    try {
      const id = await window.api["lokasyon:grupKaydet"]({
        tip_id: seciliTip.id,
        ust_id: yeniGrup.ustId ? Number(yeniGrup.ustId) : null,
        kod: yeniGrup.kod,
        ad: yeniGrup.ad,
      });
      setYeniGrup({ kod: "", ad: "", ustId: "" });
      await yukle();
      setSeciliGrupId(id);
      toast.success("Grup eklendi");
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const uyeleriKaydet = async () => {
    if (!seciliGrup) return;
    try {
      await window.api["lokasyon:grupUyeleri"](seciliGrup.id, [...seciliUyeler]);
      await yukle();
      toast.success(`"${seciliGrup.ad}" üyeleri kaydedildi (${seciliUyeler.size} lokasyon)`);
    } catch (err) { toast.error(hataMesaji(err)); }
  };

  const uyeDegistir = (id: number, checked: boolean) => {
    setSeciliUyeler((onceki) => {
      const yeniSet = new Set(onceki);
      if (checked) yeniSet.add(id);
      else yeniSet.delete(id);
      return yeniSet;
    });
  };

  const grupAdi = (id: number | null) => (id ? (tipGruplari.find((g) => g.id === id)?.ad ?? "") : "");

  return (
    <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
      {/* Sol: Lokasyon Tipleri */}
      <div className="col-span-12 flex min-h-0 flex-col gap-2 rounded-lg border bg-card p-3 lg:col-span-4">
        <div className="text-sm font-semibold">Lokasyon Tipleri</div>
        <div className="min-h-0 flex-1 space-y-1.5 overflow-auto">
          {tipler.map((t) => (
            <div
              key={t.id}
              onClick={() => setSeciliTipId(t.id)}
              className={cn(
                "flex cursor-pointer items-start justify-between gap-2 rounded-md border p-2.5 text-sm transition-colors",
                t.id === seciliTipId ? "border-primary bg-accent/60" : "hover:bg-accent/40",
              )}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 font-medium">
                  <span>{t.ad}</span>
                  <Badge variant="outline" className="text-[10px] font-normal">{t.kod}</Badge>
                  {t.sistem === 1 && <Lock className="size-3 text-muted-foreground" />}
                  {t.gruplamali === 1 && <Badge variant="secondary" className="text-[10px]">Gruplamalı</Badge>}
                </div>
                {t.aciklama && <div className="mt-0.5 text-xs text-muted-foreground">{t.aciklama}</div>}
              </div>
              {!saltOkunur && t.sistem === 0 && (
                <button
                  title="Tipi sil"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={(e) => { e.stopPropagation(); setSilTip(t); }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {!saltOkunur && (
          <form className="space-y-2 border-t pt-2.5" onSubmit={(e) => { e.preventDefault(); void tipEkle(); }}>
            <div className="text-xs font-medium text-muted-foreground">Yeni Lokasyon Tipi</div>
            <div className="flex gap-1.5">
              <Input className="h-8 w-28 text-xs" placeholder="Kod (BOLGE)" value={yeniTip.kod} onChange={(e) => setYeniTip((p) => ({ ...p, kod: e.target.value }))} />
              <Input className="h-8 flex-1 text-xs" placeholder="Tip adı" value={yeniTip.ad} onChange={(e) => setYeniTip((p) => ({ ...p, ad: e.target.value }))} />
            </div>
            <Input className="h-8 text-xs" placeholder="Açıklama (opsiyonel)" value={yeniTip.aciklama} onChange={(e) => setYeniTip((p) => ({ ...p, aciklama: e.target.value }))} />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <Checkbox checked={yeniTip.gruplamali} onCheckedChange={(c) => setYeniTip((p) => ({ ...p, gruplamali: c === true }))} />
                Gruplamalı
              </label>
              {yeniTip.gruplamali && (
                <label className="flex items-center gap-1.5">
                  <Checkbox checked={yeniTip.coklu} onCheckedChange={(c) => setYeniTip((p) => ({ ...p, coklu: c === true }))} />
                  Çoklu üyelik
                </label>
              )}
              <div className="flex-1" />
              <Button size="sm" type="submit"><Plus className="size-3.5" /> Tip ekle</Button>
            </div>
          </form>
        )}
      </div>

      {/* Orta + Sağ: Grup ağacı ve üye lokasyonlar */}
      <div className="col-span-12 flex min-h-0 flex-col gap-2 rounded-lg border bg-card p-3 lg:col-span-8">
        {!seciliTip ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Bir lokasyon tipi seçin.</div>
        ) : seciliTip.gruplamali !== 1 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <div className="font-semibold text-foreground">{seciliTip.ad} ({seciliTip.kod})</div>
            <p className="max-w-md text-xs">
              Bu temel bir lokasyon tipidir; grup içermez.{" "}
              {seciliTip.kod === "SGK" && "Resmi SGK şubeleri Firmalar > SGK İşyerleri altında yönetilir."}
              {seciliTip.kod === "KADRO" && "Aylık puantajdaki Lokasyon sütunu kartın kadrosunu günceller. Başka bir yerde 15 günden fazla çalışanlar için değişiklik önerilir."}
              {seciliTip.kod === "CALISMA" && "Günlük fiili çalışılan lokasyon PDKS / Passgage aktarımlarında kod üzerinden işlenir."}
            </p>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
            {/* Gruplar */}
            <div className="col-span-12 flex min-h-0 flex-col gap-2 md:col-span-5">
              <div className="text-sm font-semibold">{seciliTip.ad} Grupları</div>
              <div className="min-h-0 flex-1 space-y-1 overflow-auto rounded-md border p-2">
                {tipGruplari.length === 0 && <div className="p-2 text-xs text-muted-foreground">Henüz grup yok (ör. İstanbul Avrupa).</div>}
                {tipGruplari.map((g) => (
                  <div
                    key={g.id}
                    onClick={() => setSeciliGrupId(g.id)}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-1.5 text-sm",
                      g.id === seciliGrupId ? "bg-accent font-medium text-primary" : "hover:bg-accent/50",
                    )}
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono text-xs text-muted-foreground">{g.kod}</span>{" "}
                      <span>{g.ad}</span>
                      {g.ust_id && <span className="ml-1 text-[11px] text-muted-foreground">({grupAdi(g.ust_id)})</span>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">{g.uyeIds.length}</Badge>
                      {!saltOkunur && (
                        <button
                          title="Grubu sil"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={(e) => { e.stopPropagation(); setSilGrup(g); }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {!saltOkunur && (
                <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); void grupEkle(); }}>
                  <div className="flex gap-1.5">
                    <Input className="h-8 w-24 text-xs" placeholder="Kod" value={yeniGrup.kod} onChange={(e) => setYeniGrup((p) => ({ ...p, kod: e.target.value }))} />
                    <Input className="h-8 flex-1 text-xs" placeholder="Grup adı (İstanbul Avrupa)" value={yeniGrup.ad} onChange={(e) => setYeniGrup((p) => ({ ...p, ad: e.target.value }))} />
                  </div>
                  <div className="flex gap-1.5">
                    <Secim
                      className="flex-1"
                      deger={yeniGrup.ustId || null}
                      degisti={(v) => setYeniGrup((p) => ({ ...p, ustId: v ?? "" }))}
                      bos="Üst grup (yok)"
                      secenekler={tipGruplari.map((g) => ({ deger: String(g.id), etiket: `${g.kod} — ${g.ad}` }))}
                    />
                    <Button size="sm" type="submit"><Plus className="size-3.5" /> Ekle</Button>
                  </div>
                </form>
              )}
            </div>

            {/* Üye Lokasyonlar */}
            <div className="col-span-12 flex min-h-0 flex-col gap-2 md:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold">
                  {seciliGrup ? `${seciliGrup.ad} — İç Lokasyonlar (${seciliUyeler.size})` : "İç Lokasyonlar"}
                </div>
                {seciliGrup && !saltOkunur && (
                  <Button size="sm" onClick={() => void uyeleriKaydet()}>
                    <Save className="size-3.5" /> Üyeleri kaydet
                  </Button>
                )}
              </div>
              {!seciliGrup ? (
                <div className="flex flex-1 items-center justify-center rounded-md border text-xs text-muted-foreground">
                  Önce soldan bir grup seçin veya ekleyin.
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <AramaIkonu yerTutucu="Kod, ad, il, bölge ara…" deger={uyeAra} degisti={setUyeAra} />
                    {!saltOkunur && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setSeciliUyeler((p) => { const s = new Set(p); for (const l of uyeAdaylari) s.add(l.id); return s; })}>
                          Görünenleri seç
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setSeciliUyeler((p) => { const s = new Set(p); for (const l of uyeAdaylari) s.delete(l.id); return s; })}>
                          Temizle
                        </Button>
                      </>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto rounded-md border p-2">
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {uyeAdaylari.map((l) => {
                        const secili = seciliUyeler.has(l.id);
                        return (
                          <label
                            key={l.id}
                            className={cn(
                              "flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs",
                              secili ? "bg-accent/70 font-medium" : "hover:bg-muted/50",
                            )}
                          >
                            <Checkbox
                              disabled={saltOkunur}
                              checked={secili}
                              onCheckedChange={(c) => uyeDegistir(l.id, c === true)}
                            />
                            <span className="font-mono text-muted-foreground">{l.kod}</span>
                            <span className="truncate">{l.ad}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {seciliTip.coklu_uyelik === 0
                      ? "Bu tipte bir lokasyon yalnız tek bir grupta olabilir (kaydederken eski grup üyeliği taşınır; raporlarda çift sayım olmaz)."
                      : "Bu tipte çoklu üyelik açık: bir lokasyon birden fazla grupta bulunabilir."}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <Onay
        acik={!!silTip}
        kapat={() => setSilTip(null)}
        baslik={`${silTip?.ad ?? ""} tipi silinsin mi?`}
        aciklama="Bu tipe bağlı tüm gruplar ve üyelikler de silinir."
        onayla={() => silTip && window.api["lokasyon:tipSil"](silTip.id).then(yukle, (e) => toast.error(hataMesaji(e)))}
      />
      <Onay
        acik={!!silGrup}
        kapat={() => setSilGrup(null)}
        baslik={`${silGrup?.ad ?? ""} grubu silinsin mi?`}
        aciklama="Gruptaki iç lokasyonların kendisi silinmez; yalnız grup üyeliği kaldırılır."
        onayla={() => silGrup && window.api["lokasyon:grupSil"](silGrup.id).then(yukle, (e) => toast.error(hataMesaji(e)))}
      />
    </div>
  );
}

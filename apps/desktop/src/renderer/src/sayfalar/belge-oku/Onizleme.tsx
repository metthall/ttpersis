/** Belgeden okunan satırlar: kişi ve değer denetimi, seçim ve onay. Yazma sunucuda hedef ekranın kendi kurallarıyla yapılır. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, GridApi } from "ag-grid-community";
import { AlertTriangle, ArrowLeft, Check, FileScan, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { DIGER_SAYFA, hedefTanimi, type BelgeDenetimi, type BelgeDenetimSatiri, type GelenBelge } from "@bordro/db/belge-okuyucu";
import { Onay } from "@/components/Onay";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { dosyaBeklet } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { modulBilgisi } from "../../moduller";
import { useCalisma } from "../../calisma";

type Satir = BelgeDenetimSatiri;
const RENK: Record<Satir["durum"], string> = {
  YENİ: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300", "YENİDEN İŞE GİRİŞ": "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  GÜNCELLE: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300", AYNI: "bg-muted text-muted-foreground", HATA: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};
const alinabilir = (s: Satir | undefined) => !!s && s.durum !== "HATA" && s.durum !== "AYNI";
const GUNCELLENEN = new Set(["sube", "lokasyon", "kisi", "personel"]);

export function Onizleme({ belge, yazar, beklenen, kapat, sablonDegistir }: { belge: GelenBelge; yazar: boolean; /** Özlük kartından gelindiyse o kişi */ beklenen: { id: number; ad: string } | null; kapat: () => void; sablonDegistir: (() => void) | null }) {
  const { firma, firmalar, git } = useCalisma();
  const [d, setD] = useState<BelgeDenetimi | null>(null), [hata, setHata] = useState(""), [once, setOnce] = useState<string | null>(null);
  const [secilen, setSecilen] = useState<number[]>([]), [suzgec, setSuzgec] = useState<Satir["durum"] | "kontrol" | null>(null), [satirFirma, setSatirFirma] = useState<Record<number, number>>({}), [guncelle, setGuncelle] = useState(true);
  const [onay, setOnay] = useState(false), [yaziliyor, setYaziliyor] = useState(false), [grid, setGrid] = useState<GridApi<Satir> | null>(null);
  const [bekliyor, setBekliyor] = useState(true), [tur, setTur] = useState(0), elle = useRef(new Map<number, boolean>());
  const hedef = belge.hedef ? hedefTanimi(belge.hedef) : null, sira = useRef(0), acikBelge = belge.durum === "HAZIR";
  const firmaId = belge.firmaId ?? firma?.id ?? null, firmaAdi = firmalar.find((f) => f.id === firmaId)?.unvan;
  const secenek = useMemo(() => ({ guncelle, ...(Object.keys(satirFirma).length ? { satirFirma } : {}) }), [guncelle, satirFirma]);

  useEffect(() => {
    const no = ++sira.current; setHata(""); setBekliyor(true);
    window.api["belgeoku:denetle"](belge.id, firmaId, secenek).then((r) => {
      if (no !== sira.current) return;
      // Gözle bakılması gereken satırlar kendiliğinden seçilmez; kullanıcının elle değiştirdiği seçim yeniden denetimde korunur
      setD(r); setBekliyor(false); setSecilen(r.satirlar.filter((s) => alinabilir(s) && (elle.current.get(s.id) ?? !s.kontrol)).map((s) => s.id));
    }).catch((e) => { if (no === sira.current) { setD(null); setBekliyor(false); setHata(hataMesaji(e)); } });
  }, [belge.id, firmaId, secenek, tur]);
  useEffect(() => { void window.api["belgeoku:icerik"](belge.id).then((i) => setOnce(i.oncekiAktarim)).catch(() => undefined); }, [belge.id]);

  const sayac = useMemo(() => { const m = new Map<string, number>(); for (const s of d?.satirlar ?? []) { m.set(s.durum, (m.get(s.durum) ?? 0) + 1); if (s.kontrol && alinabilir(s)) m.set("kontrol", (m.get("kontrol") ?? 0) + 1); } return m; }, [d]);
  const gorunen = useMemo(() => (d?.satirlar ?? []).filter((s) => !suzgec || (suzgec === "kontrol" ? s.kontrol && alinabilir(s) : s.durum === suzgec)), [d, suzgec]);
  const secRef = useRef(secilen); secRef.current = secilen;
  const yansit = useCallback((api: GridApi<Satir>) => { if (api.isDestroyed()) return; const s = new Set(secRef.current); api.forEachNode((n) => n.setSelected(!!n.data && s.has(n.data.id), false, "api")); }, []);
  useEffect(() => { if (grid) yansit(grid); }, [grid, secilen, gorunen, yansit]);
  const firmaSorulan = !!d?.satirlar.some((s) => s.firma || s.firmaAdaylari);

  const kolonlar = useMemo<ColDef<Satir>[]>(() => [
    { field: "yer", headerName: "Belgedeki yeri", width: 150, pinned: "left" },
    { field: "durum", headerName: "Durum", width: 120, pinned: "left", cellRenderer: (p: { value: Satir["durum"] }) => <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", RENK[p.value])}>{p.value}</span> },
    ...(hedef?.kisi ? [{ field: "kisi", headerName: "Kayıttaki kişi", width: 170 }, { field: "tc", headerName: "TC kimlik no", width: 125 }] satisfies ColDef<Satir>[] : []),
    ...(firmaSorulan ? [{ colId: "firma", headerName: "Firma", width: 150, valueGetter: (p) => p.data?.firma ?? "", cellRenderer: (p: { data?: Satir }) => { const s = p.data; return !s ? null : !s.firmaAdaylari || (hedef?.kisi && !s.kisi) ? <span>{s.firma ?? ""}</span>
      : <select className="h-6 w-full rounded border bg-background px-1 text-xs" aria-label="Firma" value={satirFirma[s.id] ?? ""} onChange={(e) => { const v = Number(e.target.value); setSatirFirma((o) => { const y = { ...o }; if (v) y[s.id] = v; else delete y[s.id]; return y; }); }}><option value="">Firma seçin…</option>{s.firmaAdaylari.map((f) => <option key={f.id} value={f.id}>{f.kod}</option>)}</select>; } } satisfies ColDef<Satir>] : []),
    { colId: "sorun", headerName: "Hata / uyarı", width: 330, valueGetter: (p) => [...(p.data?.hatalar ?? []), ...(p.data?.uyarilar ?? [])].join(" · "), tooltipValueGetter: (p) => p.value as string, cellClass: (p) => (p.data?.hatalar.length ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400") },
    { field: "ozet", headerName: "İşlem", width: 230, tooltipField: "ozet" },
    ...(d?.alanlar ?? []).filter((a) => !(hedef?.kisi && a.alan === "tc")).map((a): ColDef<Satir> => ({ colId: a.alan, headerName: a.ad, width: 140, valueGetter: (p) => p.data?.degerler[a.alan] ?? "" })),
  ], [d, hedef, firmaSorulan, satirFirma]);

  const secimDegisti = (yeni: number[], hepsi: boolean) => {
    const g = new Set(gorunen.map((r) => r.id)), once = new Set(secilen); let sec = yeni;
    if (hepsi && suzgec !== "kontrol") {
      // "Tümünü seç" gözle bakılacak satırları almaz; geri kalanların hepsi zaten seçiliyse seçimi kaldırır
      const bak = new Set(gorunen.filter((r) => r.kontrol).map((r) => r.id)), eklenen = yeni.filter((id) => !once.has(id));
      sec = eklenen.length && eklenen.every((id) => bak.has(id)) ? yeni.filter((id) => bak.has(id) && once.has(id)) : yeni.filter((id) => !bak.has(id) || once.has(id));
    }
    const s = new Set(sec);
    for (const id of g) if (s.has(id) !== once.has(id)) elle.current.set(id, s.has(id));
    setSecilen([...secilen.filter((id) => !g.has(id)), ...sec]);
  };

  const uygula = async () => {
    if (!d || bekliyor) return;
    setYaziliyor(true);
    try {
      const r = await window.api["belgeoku:uygula"](belge.id, firmaId, secenek, secilen, d.iz);
      if (r.dosya) {
        dosyaBeklet(r.dosya.modul, r.dosya.veri, r.dosya.firmaId);
        toast.success(`${r.mesaj}; orada kontrol edip onaylayın`);
        git(r.dosya.modul);
      } else toast.success(r.mesaj);
      kapat();
    } catch (e) { toast.error(hataMesaji(e), { duration: 10_000 }); setTur((x) => x + 1); } finally { setYaziliyor(false); }
  };
  const baskaKisi = beklenen && hedef?.yol === "OZLUK" ? d?.satirlar.find((s) => s.kisiId !== undefined && s.kisiId !== beklenen.id) : undefined;
  const disAdi = hedef?.modul ? modulBilgisi(hedef.modul).baslik : "";
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <Button size="icon" variant="ghost" className="size-8" title="Belge listesine dön" aria-label="Belge listesine dön" onClick={kapat}><ArrowLeft /></Button>
          <div className="min-w-0"><h1 className="truncate text-lg font-semibold">{belge.dosyaAdi}</h1>
            <p className="text-sm text-muted-foreground">{hedef?.ad} · şablon: {belge.sablon ?? "yok"}{hedef?.yol === "ICE" && belge.hedef !== "kisi" ? ` · ${firmaAdi ?? "Tüm firmalar"}` : ""}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void window.api["belgeoku:dosya"](belge.id).catch((e) => toast.error(hataMesaji(e)))}><FileScan /> Aslını aç</Button>
          {sablonDegistir && acikBelge && <Button size="sm" variant="outline" onClick={sablonDegistir}><Pencil /> Şablon</Button>}
          {yazar && acikBelge && <Button size="sm" disabled={!d || bekliyor || !secilen.length || yaziliyor || !!d?.genelHatalar.length} onClick={() => setOnay(true)}>{yaziliyor ? <Loader2 className="animate-spin" /> : <Check />} {hedef?.yol === "DIS" ? `${disAdi} ekranına ver` : "Onayla ve al"} ({secilen.length})</Button>}
        </div>
      </div>

      {once && <Uyari>Aynı dosya {new Date(once).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" })} tarihinde zaten alınmış. İkinci kez almadan önce satırların durumuna bakın.</Uyari>}
      {d?.ocr && <Uyari>Bu belge taranmış; yazılar resimden okundu. Rakamları ve tarihleri belgenin aslıyla karşılaştırın. Net okunamayan satırlar seçilmeden gelir.</Uyari>}
      {d?.atlanan.filter((x) => x.neden === DIGER_SAYFA).map((x) => <Uyari key={x.yer}>«{x.yer}» sayfasında da aynı başlıklarla {x.metin} var; bu sayfa alınmaz. Gerekliyse o sayfayı ayrı dosya olarak yükleyin.</Uyari>)}
      {baskaKisi && <Uyari>{beklenen!.ad} kartından geldiniz, ama belge {baskaKisi.kisi} kişisine ait görünüyor. Onaylarsanız belge {baskaKisi.kisi} özlüğüne eklenir.</Uyari>}
      {!!d?.genelHatalar.length && <Uyari>{d.genelHatalar.join(" · ")}</Uyari>}
      {hata && <p role="alert" className="rounded border border-destructive/40 px-3 py-2 text-sm text-destructive">{hata}</p>}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {bekliyor && <span className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Denetleniyor…</span>}
        {(["YENİ", "YENİDEN İŞE GİRİŞ", "GÜNCELLE", "AYNI", "HATA"] as const).filter((x) => sayac.get(x)).map((x) => <button key={x} type="button" aria-pressed={suzgec === x} onClick={() => setSuzgec(suzgec === x ? null : x)} className={cn("rounded-full border px-2.5 py-0.5 font-medium", RENK[x], suzgec === x && "ring-2 ring-ring")}>{sayac.get(x)} {x.toLocaleLowerCase("tr-TR")}</button>)}
        {!!sayac.get("kontrol") && <button type="button" aria-pressed={suzgec === "kontrol"} onClick={() => setSuzgec(suzgec === "kontrol" ? null : "kontrol")} className={cn("rounded-full border border-amber-400 px-2.5 py-0.5 font-medium text-amber-800 dark:text-amber-300", suzgec === "kontrol" && "ring-2 ring-ring")}>{sayac.get("kontrol")} satıra gözle bakın</button>}
        {!!belge.hedef && GUNCELLENEN.has(belge.hedef) && <label className="flex items-center gap-2 text-sm"><Checkbox checked={guncelle} onCheckedChange={(c) => setGuncelle(c === true)} /> Var olan kayıtları güncelle</label>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <VeriTablosu<Satir> baslik="Belgeden okunan satırlar" rowData={gorunen} columnDefs={kolonlar} defaultColDef={{ sortable: true, filter: true, resizable: true }} getRowId={(p) => String(p.data.id)}
          rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, selectAll: "filtered", enableClickSelection: false, isRowSelectable: (n) => acikBelge && alinabilir(n.data) }} selectionColumnDef={{ pinned: "left", width: 40 }}
          onGridReady={(e) => setGrid(e.api)} onGridPreDestroyed={() => setGrid(null)} onFirstDataRendered={(e) => yansit(e.api)} onRowDataUpdated={(e) => yansit(e.api)}
          onSelectionChanged={(e) => { if (e.source.startsWith("api") || e.source === "rowDataChanged") return; secimDegisti(e.api.getSelectedRows().map((r) => r.id), e.source.startsWith("uiSelectAll")); }}
          tooltipShowDelay={300} overlayNoRowsTemplate={d ? "Satır yok" : "Bekleyin…"} />
      </div>
      {!!d?.atlanan.length && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Alınmayan {d.atlanan.length} satır (toplam, dipnot)</summary><ul className="mt-1 max-h-32 space-y-0.5 overflow-auto">{d.atlanan.map((x, i) => <li key={i}><b className="font-medium">{x.yer}</b>: {x.neden}{x.metin ? ` (${x.metin})` : ""}</li>)}</ul></details>}

      <Onay acik={onay} kapat={() => setOnay(false)} baslik={hedef?.yol === "DIS" ? `${secilen.length} satır ${disAdi} ekranına verilsin mi?` : hedef?.yol === "OZLUK" ? "Belge özlüğe eklensin mi?" : `${secilen.length} satır kaydedilsin mi?`}
        aciklama={hedef?.yol === "DIS" ? "Satırlar o ekranda yeniden gösterilir; kayıt orada onaylayınca yapılır." : hedef?.yol === "OZLUK" ? "Dosyanın kendisi, bulunan kişinin özlük belgelerine eklenir." : "Seçili satırlar programa yazılır. Yedek ayarlıysa öncesinde yedek alınır; değişiklikler denetim izine geçer."}
        onayMetni={hedef?.yol === "DIS" ? "Ekrana ver" : "Kaydet"} onayla={uygula} />
    </div>
  );
}
export const Uyari = ({ children }: { children: React.ReactNode }) => <p className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span>{children}</span></p>;

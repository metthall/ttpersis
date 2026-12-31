/** İkramiye ve Merkez – Depo prim çalışmaları: kişiler, akıllı kurallar, işveren maliyeti, senaryo kıyası, Excel ve bordroya öneri. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Building2, CheckCircle2, Copy, FileSpreadsheet, FileText, Gift, Plus, Scale, SlidersHorizontal, Users } from "lucide-react";
import { toast } from "sonner";
import type { ColDef } from "ag-grid-community";
import {
  kuralOzetiMetni,
  type PrimCalismaKisisi,
  type PrimCalismaOzeti,
  type PrimCalismasi,
  type PrimCalismaTuru,
} from "@bordro/db/prim-calisma";
import { Onay } from "@/components/Onay";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { AY_ADI } from "@/lib/donem";
import { SAYI_KOLONU } from "@/lib/grid";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";
import { BilgiSeridi, DurumRozeti, type RozetTon } from "../yanhaklar/YanHaklarOrtak";
import { Bos, Kart } from "./ortak";
import { ButceHedefModal } from "./calisma/ButceHedefModal";
import { CalismaExcelModal } from "./calisma/CalismaExcelModal";
import { CalismaFormu, CalismaKopyalaModal } from "./calisma/CalismaFormu";
import { KisiEkleModal } from "./calisma/KisiEkleModal";
import { KiyasSekmesi } from "./calisma/KiyasSekmesi";
import { KurallarSekmesi } from "./calisma/KurallarSekmesi";
import { MaliyetSekmesi } from "./calisma/MaliyetSekmesi";
import { TopluDuzenleModal } from "./calisma/TopluDuzenleModal";

export const CALISMA_BASLIGI: Record<PrimCalismaTuru, string> = { IKRAMIYE: "İkramiye Çalışmaları", MERKEZ_DEPO: "Merkez – Depo Prim Çalışmaları" };
const ONERI: Record<NonNullable<PrimCalismaKisisi["oneri"]>, [string, RozetTon]> = { onerildi: ["Onay bekliyor", "uyari"], onaylandi: ["Bordroda", "yesil"], reddedildi: ["Reddedildi", "tehlike"], geri_alindi: ["Geri alındı", "notr"] };

type Sekme = "kisiler" | "kurallar" | "maliyet" | "kiyas";
type ListeSuzgeci = "tumu" | "resmi" | "senaryo";

export function PrimCalismalari({ tur, geri }: { tur: PrimCalismaTuru; geri: () => void }) {
  const salt = useSaltOkunur();
  const yaz = !salt && islemIzni("prim.yaz");
  const gonderir = !salt && islemIzni("prim.gonder");
  const bordroOkur = islemIzni("bordro.oku");

  const [liste, setListe] = useState<PrimCalismaOzeti[] | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState("");
  const [suzgec, setSuzgec] = useState<ListeSuzgeci>("tumu");
  const [id, setId] = useState<number | null>(null);
  const [c, setC] = useState<PrimCalismasi | null>(null);
  const [detayHatasi, setDetayHatasi] = useState("");
  const [sekme, setSekme] = useState<Sekme>("kisiler");
  const [kurallarKirli, setKurallarKirli] = useState(false);
  const [bekleyenGecis, setBekleyenGecis] = useState<{ tur: "sekme"; sekme: Sekme } | { tur: "id"; id: number } | null>(null);
  const [secili, setSecili] = useState<number[]>([]);
  const [form, setForm] = useState<PrimCalismaOzeti | "yeni" | null>(null);
  const [kopyalaAcik, setKopyalaAcik] = useState(false);
  const [ekle, setEkle] = useState(false);
  const [toplu, setToplu] = useState(false);
  const [excelAcik, setExcelAcik] = useState(false);
  const [butceAcik, setButceAcik] = useState(false);
  const [onay, setOnay] = useState<"sil" | "gonder" | "geri" | "cikar" | "resmilestir" | null>(null);
  const istekRef = useRef(0);

  const yukle = useCallback(async () => {
    const no = ++istekRef.current;
    setYukleniyor(true);
    setHata("");
    setDetayHatasi("");
    try {
      const l = await window.api["prim:calismaListe"](tur);
      if (no !== istekRef.current) return;
      const hedef = l.some((x) => x.id === id) ? id : l[0]?.id ?? null;
      setListe(l);
      setId(hedef);
      if (hedef === null) {
        setC(null);
      } else {
        try {
          const detay = await window.api["prim:calismaGetir"](hedef);
          if (no === istekRef.current) setC(detay);
        } catch (e) {
          if (no === istekRef.current) {
            setC(null);
            setDetayHatasi(hataMesaji(e));
          }
        }
      }
    } catch (e) {
      if (no === istekRef.current) setHata(hataMesaji(e));
    } finally {
      if (no === istekRef.current) setYukleniyor(false);
    }
  }, [tur, id]);

  useEffect(() => { void yukle(); }, [yukle]);
  useEffect(() => setSecili([]), [id]);
  useVeriTazele(yukle);

  const gorunenListe = useMemo(() => {
    if (!liste) return [];
    if (suzgec === "resmi") return liste.filter((x) => !x.senaryo);
    if (suzgec === "senaryo") return liste.filter((x) => x.senaryo);
    return liste;
  }, [liste, suzgec]);

  const seciliGorunuyor = id !== null && gorunenListe.some((x) => x.id === id);

  const sekmeDegistir = (yeni: Sekme) => {
    if (yeni === sekme) return;
    if (sekme === "kurallar" && kurallarKirli) {
      setBekleyenGecis({ tur: "sekme", sekme: yeni });
      return;
    }
    setSekme(yeni);
  };

  const calismaSec = (yeniId: number) => {
    if (yeniId === id) return;
    if (sekme === "kurallar" && kurallarKirli) {
      setBekleyenGecis({ tur: "id", id: yeniId });
      return;
    }
    setId(yeniId);
  };

  const calistir = async (is: () => Promise<string>) => {
    try {
      toast.success(await is(), { duration: 9000 });
    } catch (e) {
      toast.error(hataMesaji(e), { duration: 12_000 });
    }
    await yukle();
  };

  const kisiYaz = (idler: number[], d: { performans?: number; elleKurus?: number | null; notu?: string | null }) => {
    if (c) void calistir(async () => { await window.api["prim:calismaKisiYaz"](c.id, idler, d); return "Kaydedildi"; });
  };

  const indir = (bicim: "xlsx" | "pdf") => {
    if (!c) return;
    void calistir(async () => {
      const s = await window.api["prim:calismaCikti"](c.id, bicim, { maliyetDahil: bordroOkur });
      return s ? `Sunum (${bicim.toUpperCase()}) indirildi` : "İptal edildi";
    });
  };

  const kolonlar = useMemo((): ColDef<PrimCalismaKisisi>[] => [
    { field: "ad", headerName: "Personel", width: 165, pinned: "left" },
    { field: "sicilNo", headerName: "Sicil", width: 85 },
    { field: "firmaKod", headerName: "Firma", width: 80 },
    { field: "birim", headerName: "Birim", width: 95 },
    { field: "lokasyon", headerName: "Lokasyon", width: 150 },
    { field: "gorev", headerName: "Görev", width: 135 },
    { field: "kademeKod", headerName: "Kademe", width: 85 },
    { field: "kidemAy", headerName: "Kıdem (ay)", width: 95, ...SAYI_KOLONU, valueFormatter: (p) => (p.value == null ? "—" : String(p.value)) },
    {
      headerName: "Kıst gün", width: 95, filter: "agTextColumnFilter",
      cellClass: "text-right tabular",
      valueGetter: (p) => (p.data?.calisilanGun != null && p.data?.donemGun ? `${p.data.calisilanGun}${p.data.dusulenIzinGun ? `-${p.data.dusulenIzinGun}` : ""}/${p.data.donemGun}` : "—"),
    },
    { field: "performansHarf", headerName: "Perf. notu", width: 90 },
    {
      field: "ucretKurus", headerName: "Net ücret", width: 115, ...SAYI_KOLONU,
      valueFormatter: (p) => (p.value == null ? "brüt / günlük" : `${kurustanMetin(p.value)}${p.data?.brutUcretMi ? "*" : ""}`),
    },
    {
      field: "performans", headerName: "Perf %", width: 85, ...SAYI_KOLONU,
      editable: yaz, cellEditor: "agNumberCellEditor", cellEditorParams: { min: 0, max: 300, precision: 0 },
      valueSetter: (p) => { if (p.newValue != null && p.newValue !== p.oldValue) kisiYaz([p.data.personelId], { performans: Number(p.newValue) }); return false; },
    },
    {
      field: "elleKurus", headerName: "Elle tutar", width: 110, ...SAYI_KOLONU,
      editable: yaz, cellEditor: "agTextCellEditor",
      valueFormatter: (p) => kurustanMetin(p.value),
      cellEditorParams: (p: { value: number | null }) => ({ value: kurustanMetin(p.value) }),
      valueSetter: (p) => {
        try {
          const m = String(p.newValue ?? "").trim();
          const k = m ? metindenKurus(m) : null;
          if (k !== p.data.elleKurus) kisiYaz([p.data.personelId], { elleKurus: k });
        } catch (e) { toast.error(hataMesaji(e)); }
        return false;
      },
    },
    {
      field: "tutarKurus", headerName: "Net tutar", width: 115, pinned: "right", ...SAYI_KOLONU,
      valueFormatter: (p) => (p.value == null ? "elle yazın" : kurustanMetin(p.value)),
      cellClassRules: { "text-destructive": (p) => p.value == null },
    },
    { field: "hesapOzeti", headerName: "Hesap", width: 165 },
    {
      field: "oneri", headerName: "Bordro", width: 120, pinned: "right",
      cellRenderer: (p: { value: PrimCalismaKisisi["oneri"] }) => (p.value ? <DurumRozeti ton={ONERI[p.value][1]}>{ONERI[p.value][0]}</DurumRozeti> : null),
    },
    {
      field: "notu", headerName: "Açıklama", minWidth: 140, flex: 1, editable: yaz,
      valueSetter: (p) => { if ((p.newValue || null) !== p.data.notu) kisiYaz([p.data.personelId], { notu: p.newValue || null }); return false; },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [yaz, c?.id]);

  const onayla = () => {
    if (!c || !onay) return;
    return calistir(async () => {
      if (onay === "sil") { await window.api["prim:calismaSil"](c.id); return "Çalışma silindi"; }
      if (onay === "cikar") return `${await window.api["prim:calismaKisiCikar"](c.id, secili)} kişi çıkarıldı`;
      if (onay === "geri") return `${await window.api["prim:calismaGeriCek"](c.id)} öneri geri çekildi`;
      if (onay === "resmilestir") { await window.api["prim:calismaResmilestir"](c.id); return "Senaryo resmî çalışmaya çevrildi"; }
      const r = await window.api["prim:calismaGonder"](c.id);
      return `${r.onerilen} kişinin tutarı bordroya önerildi${r.degismeyen ? `, ${r.degismeyen} kişinin tutarı değişmedi` : ""}. Aylık Bordro ekranında onay bekliyor.`;
    });
  };

  const Ikon = tur === "IKRAMIYE" ? Gift : Building2;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={geri}><ArrowLeft /> Prim / İkramiye</Button>
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Ikon className="size-5 text-primary" /> {CALISMA_BASLIGI[tur]}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {c && seciliGorunuyor && (
            <>
              <Button size="sm" variant="outline" onClick={() => indir("xlsx")}><FileSpreadsheet className="size-3.5" /> Excel</Button>
              <Button size="sm" variant="outline" onClick={() => indir("pdf")}><FileText className="size-3.5" /> PDF</Button>
            </>
          )}
          {yaz && <Button size="sm" onClick={() => setForm("yeni")}><Plus className="size-3.5" /> Yeni çalışma</Button>}
        </div>
      </div>

      {hata && (
        <Kart>
          <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-destructive">
            <span>{hata}</span>
            <Button size="sm" variant="outline" onClick={() => void yukle()}>Yeniden dene</Button>
          </div>
        </Kart>
      )}
      {!hata && yukleniyor && !liste && <Kart><Bos>Çalışmalar yükleniyor…</Bos></Kart>}
      {!hata && liste && !liste.length && (
        <Kart><Bos>Henüz çalışma yok. "Yeni çalışma" ile ayı ve tutar yöntemini seçin, sonra kişileri ekleyin.</Bos></Kart>
      )}

      {!hata && !!liste?.length && (
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[17rem_1fr]">
          <div className="flex min-h-0 flex-col gap-2">
            <div className="grid grid-cols-3 gap-1 rounded-md border bg-muted/40 p-1 text-xs">
              {([["tumu", "Tümü"], ["resmi", "Resmî"], ["senaryo", "Senaryo"]] as const).map(([k, ad]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={suzgec === k}
                  onClick={() => setSuzgec(k)}
                  className={cn("rounded px-2 py-1 font-medium transition-colors", suzgec === k ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {ad}
                </button>
              ))}
            </div>
            <nav aria-label="Çalışmalar" className="flex gap-2 overflow-auto lg:flex-col">
              {!gorunenListe.length && (
                <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                  Bu süzgeçte çalışma yok.
                </div>
              )}
              {gorunenListe.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  aria-current={x.id === id}
                  onClick={() => calismaSec(x.id)}
                  className={cn("min-w-48 rounded-lg border bg-card p-3 text-left text-xs hover:border-primary/40", x.id === id && "border-primary bg-accent/40")}
                >
                  <div className="flex items-start justify-between gap-2">
                    <b className="text-sm">{x.ad}</b>
                    {x.senaryo ? (
                      <DurumRozeti ton="bilgi">Senaryo</DurumRozeti>
                    ) : (
                      <DurumRozeti ton={x.durum === "TASLAK" ? "uyari" : "yesil"}>{x.durum === "TASLAK" ? "Taslak" : "Gönderildi"}</DurumRozeti>
                    )}
                  </div>
                  <div className="mt-1 text-muted-foreground">{AY_ADI[x.ay - 1]} {x.yil} · {x.kisiSayisi} kişi</div>
                  <div className="mt-0.5 tabular font-medium">{kurustanMetin(x.toplamKurus)} ₺</div>
                </button>
              ))}
            </nav>
          </div>

          {!seciliGorunuyor ? (
            <Kart><Bos>{gorunenListe.length ? "Soldaki listeden bir çalışma seçin." : "Seçili süzgeçte görüntülenecek çalışma yok."}</Bos></Kart>
          ) : detayHatasi ? (
            <Kart>
              <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-destructive">
                <span>{detayHatasi}</span>
                <Button size="sm" variant="outline" onClick={() => void yukle()}>Yeniden dene</Button>
              </div>
            </Kart>
          ) : c && c.id === id && (
            <div className="flex min-h-0 flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs value={sekme} onValueChange={(v) => sekmeDegistir(v as Sekme)}>
                  <TabsList>
                    <TabsTrigger value="kisiler"><Users className="mr-1.5 size-3.5" /> Kişiler ({c.kisiSayisi})</TabsTrigger>
                    <TabsTrigger value="kurallar"><SlidersHorizontal className="mr-1.5 size-3.5" /> Kurallar{kurallarKirli ? " *" : ""}</TabsTrigger>
                    {bordroOkur && <TabsTrigger value="maliyet"><Scale className="mr-1.5 size-3.5" /> Maliyet & Kırılım</TabsTrigger>}
                    {bordroOkur && <TabsTrigger value="kiyas"><Copy className="mr-1.5 size-3.5" /> Senaryo Kıyası</TabsTrigger>}
                  </TabsList>
                </Tabs>
                <div className="flex flex-wrap items-center gap-1.5">
                  {yaz && (
                    <>
                      <Button size="sm" variant="outline" className="h-7" onClick={() => setKopyalaAcik(true)}><Copy className="size-3.5" /> Kopyala</Button>
                      {c.senaryo && <Button size="sm" variant="outline" className="h-7" onClick={() => setOnay("resmilestir")}><CheckCircle2 className="size-3.5" /> Resmîleştir</Button>}
                      {bordroOkur && <Button size="sm" variant="outline" className="h-7" disabled={!c.kisiSayisi} onClick={() => setButceAcik(true)}>Bütçeye sığdır</Button>}
                    </>
                  )}
                  {gonderir && !!c.oneri.bekleyen && (
                    <Button size="sm" variant="outline" className="h-7" onClick={() => setOnay("geri")}>Öneriyi geri çek</Button>
                  )}
                  {gonderir && !c.senaryo && (c.durum === "TASLAK" || !!c.oneri.reddedilen) && (
                    <Button size="sm" className="h-7" disabled={!c.kisiSayisi} onClick={() => setOnay("gonder")}>Bordroya öner</Button>
                  )}
                </div>
              </div>

              <BilgiSeridi>
                {c.senaryo && <><b className="text-sky-700 dark:text-sky-300">[SENARYO]</b>{" "}</>}
                <b>{kuralOzetiMetni(c)}</b>. Toplam <b>{kurustanMetin(c.toplamKurus)} ₺ net</b>, {c.oneri.bekleyen} onay bekliyor, {c.oneri.onayli} bordroda
                {c.oneri.reddedilen ? `, ${c.oneri.reddedilen} reddedildi ya da geri alındı` : ""}.
                {c.eksikSayisi ? ` ${c.eksikSayisi} kişinin tutarı belli değil (elle yazın veya Kurallar sekmesinde brüt→net çevirisini açın).` : ""}
                {c.kisiler.some((k) => k.brutUcretMi) ? " (*) Brüt/günlük ücretten bordro motoruyla çevrilen net tutar." : ""}
                {c.aciklama ? ` ${c.aciklama}` : ""}
              </BilgiSeridi>

              {sekme === "kisiler" && (
                <VeriTablosu<PrimCalismaKisisi>
                  baslik={c.ad}
                  sinif="min-h-0 flex-1"
                  rowData={c.kisiler}
                  columnDefs={kolonlar}
                  getRowId={(p) => String(p.data.personelId)}
                  defaultColDef={{ sortable: true, filter: true, resizable: true }}
                  rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, selectAll: "filtered", enableClickSelection: false }}
                  onSelectionChanged={(e) => setSecili(e.api.getSelectedRows().map((k) => k.personelId))}
                  overlayNoRowsTemplate="Kişi yok. Kişileri ekle veya Excel içe aktar ile başlayın."
                  araclar={
                    yaz && (
                      <>
                        <Button size="sm" variant="outline" className="h-7" onClick={() => setEkle(true)}>Kişileri ekle</Button>
                        <Button size="sm" variant="outline" className="h-7" onClick={() => setExcelAcik(true)}>Excel</Button>
                        <Button size="sm" variant="outline" className="h-7" disabled={!c.kisiSayisi} onClick={() => void calistir(async () => { const n = await window.api["prim:calismaUcretYenile"](c.id); return n ? `${n} kişinin verisi ve ücreti yenilendi` : "Veriler güncel"; })}>Verileri yenile</Button>
                        <Button size="sm" variant="outline" className="h-7" disabled={!secili.length} onClick={() => setToplu(true)}>Toplu düzenle ({secili.length})</Button>
                        <Button size="sm" variant="outline" className="h-7" disabled={!secili.length} onClick={() => setOnay("cikar")}>Çıkar</Button>
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => setForm(c)}>Düzenle</Button>
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => setOnay("sil")}>Sil</Button>
                      </>
                    )
                  }
                />
              )}
              {sekme === "kurallar" && <KurallarSekmesi c={c} yaz={yaz} bitti={yukle} onKirliDegisti={setKurallarKirli} />}
              {sekme === "maliyet" && bordroOkur && <MaliyetSekmesi c={c} />}
              {sekme === "kiyas" && bordroOkur && <KiyasSekmesi aktifId={c.id} liste={liste} yaz={yaz} resmilesti={yukle} />}
            </div>
          )}
        </div>
      )}

      {form && <CalismaFormu tur={tur} ilk={form === "yeni" ? null : form} kapat={() => setForm(null)} bitti={async (yeni) => { if (yeni === id) await yukle(); else setId(yeni); }} />}
      {kopyalaAcik && c && <CalismaKopyalaModal kaynak={c} kapat={() => setKopyalaAcik(false)} bitti={async (yeni) => setId(yeni)} />}
      {ekle && c && <KisiEkleModal c={c} kapat={() => setEkle(false)} bitti={yukle} />}
      {toplu && c && <TopluDuzenleModal calismaId={c.id} seciliIdler={secili} kapat={() => setToplu(false)} bitti={yukle} />}
      {excelAcik && c && <CalismaExcelModal calismaId={c.id} kapat={() => setExcelAcik(false)} bitti={yukle} />}
      {butceAcik && c && <ButceHedefModal c={c} kapat={() => setButceAcik(false)} bitti={yukle} />}

      <Onay
        acik={!!bekleyenGecis}
        kapat={() => setBekleyenGecis(null)}
        onayla={async () => {
          const g = bekleyenGecis;
          setKurallarKirli(false);
          setBekleyenGecis(null);
          if (g?.tur === "sekme") setSekme(g.sekme);
          else if (g?.tur === "id") setId(g.id);
        }}
        onayMetni="Değişiklikleri at"
        baslik="Kaydedilmemiş kural değişiklikleri var"
        aciklama="Geçiş yaparsanız Kurallar sekmesindeki kaydedilmemiş değişiklikler kaybolacaktır."
      />

      <Onay
        acik={!!onay}
        kapat={() => setOnay(null)}
        onayla={onayla}
        onayMetni={onay === "sil" ? "Sil" : onay === "cikar" ? "Çıkar" : "Onayla"}
        baslik={
          onay === "sil" ? `"${c?.ad ?? ""}" çalışması silinsin mi?`
            : onay === "cikar" ? `${secili.length} kişi listeden çıkarılsın mı?`
              : onay === "geri" ? "Bekleyen öneri geri çekilsin mi?"
                : onay === "resmilestir" ? "Senaryo resmî çalışmaya çevrilsin mi?"
                  : "Bordroya önerilsin mi?"
        }
        aciklama={
          onay === "gonder" && c
            ? `${c.kisiSayisi} kişi, toplam net ${kurustanMetin(c.toplamKurus)} ₺. Bordro, Aylık Bordro ekranında onaylanana kadar değişmez.`
            : onay === "sil" && c
              ? `${c.kisiSayisi} kişi, toplam net ${kurustanMetin(c.toplamKurus)} ₺ kalıcı olarak silinecek.${c.oneri.bekleyen ? " Bekleyen bordro önerisi de düşer." : ""} İşlem denetim izine yazılır.`
              : onay === "cikar" && c
                ? `${secili.length} kişi "${c.ad}" listesinden çıkarılacak.${c.oneri.bekleyen ? " Bekleyen bordro önerisi düşer." : ""} İşlem denetim izine yazılır.`
                : onay === "geri"
                  ? "Bordroda onaylanmış tutarlara dokunulmaz."
                  : onay === "resmilestir"
                    ? "Bu işlemden sonra çalışma ana özete girer ve bordroya önerilebilir."
                    : "Yapılan işlem denetim izine yazılır."
        }
      />
    </div>
  );
}

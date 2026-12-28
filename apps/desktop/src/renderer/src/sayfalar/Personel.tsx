import { useCallback, useEffect, useMemo, useState } from "react";
import { AramaIkonu } from "@/components/AramaIkonu";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { AlertCircle, ArrowLeftRight, Building2, DoorOpen, LayoutList, Pencil, Plus, Search, Table2, Trash2, UserMinus, Users } from "lucide-react";
import type { LokasyonGrupDetay, Personel as PersonelKaydi, Sube } from "../../../shared/api";
import { lokasyonGrupEtiketHaritasi, lokasyonGrupSecenekleri, seciliGrupLokasyonIdleri } from "@/lib/lokasyon-grup";
import { Onay } from "@/components/Onay";
import { CokluSecim } from "@/components/CokluSecim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { hataMesaji, tl } from "@/lib/bicim";
import { grupRozet, kanunRozet } from "@/lib/bordroEtiket";
import { kurustanSayi, tarihGoster } from "@/lib/dogrulama";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma, useGosterim } from "../calisma";
import { FirmaSecimPenceresi } from "@/components/FirmaSecimPenceresi";
import { useSaltOkunur } from "../uygulama";
import { IstenCikis } from "./personel/IstenCikis";
import { PersonelKarti } from "./personel/PersonelKarti";
import { islemIzni } from "../lib/alan-izin";
import { PersonelOzeti } from "./personel/PersonelOzeti";
import { useVeriTazele } from "@/lib/tazele";
import { Serit, type SeritSekme } from "@/components/Serit";
import { PanelKabuk, useSagPanel } from "@/components/SagPanel";

type Satir = PersonelKaydi & { firma_kod: string; sube_adi: string; lokasyon_adi: string; lokasyon_gruplari: string };
type Gorunum = "kart" | "tablo";

const GORUNUM = "bordro.personel.gorunum";
const LISTE_SINIRI = 200;
function gorunumOku(): Gorunum {
  try { return localStorage.getItem(GORUNUM) === "tablo" ? "tablo" : "kart"; } catch { return "kart"; }
}

export default function Personel() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, git, acilacakPersonel, personelAc, iseAlinacakTc, tcIleIseAl, adaydanIseAl, adaydanIseAlAc } = useCalisma();
  // Resmi personel listesi varsayılan olarak SGK işyerine göre; kadro lokasyonu seçilince lokasyona göre dizilir
  const [gosterim] = useGosterim();
  const firmaKod = useMemo(() => new Map(firmalar.map((f) => [f.id, f.kod])), [firmalar]);
  const [subeler, setSubeler] = useState<Sube[]>([]);
  const [liste, setListe] = useState<PersonelKaydi[]>([]);
  const [ara, setAra] = useState("");
  const [subeFiltre, setSubeFiltre] = useState<string[]>([]);
  const [grupFiltre, setGrupFiltre] = useState<string[]>([]);
  const [lokasyonGruplari, setLokasyonGruplari] = useState<LokasyonGrupDetay[]>([]);
  const [cikanlar, setCikanlar] = useState(false);
  // Dönem (YYYY-AA): seçilince o ayın herhangi bir gününde çalışan personel listelenir; boş = tüm kayıtlar
  const [donem, setDonem] = useState("");
  const [gecmisDonemler, setGecmisDonemler] = useState<Map<number, { giris: string; cikis: string }[]>>(new Map());
  const [kart, setKart] = useState<{ acik: boolean; personel: PersonelKaydi | null; firmaId?: number; tc?: string | null; aday?: { ad: string; soyad: string; gorev: string } | null }>({ acik: false, personel: null });
  const [seciliId, setSeciliId] = useState<number | null>(null);
  const [gorunum, setGorunum] = useState<Gorunum>(gorunumOku);
  const [silinecek, setSilinecek] = useState<PersonelKaydi | null>(null);
  const [cikis, setCikis] = useState(false);
  const panel = useSagPanel("personel", "ozet", false, true);

  const [lokasyonAdi, setLokasyonAdi] = useState<Map<number, string>>(new Map());
  const yukle = useCallback(async () => {
    const suzgec: Record<string, number> = firma ? { firma_id: firma.id } : {};
    const [s, p, l, g, lg] = await Promise.all([
      window.api["kayit:liste"]("sube", suzgec, ["kod"]),
      window.api["kayit:liste"]("personel", suzgec, ["soyad", "ad"]),
      window.api["kayit:liste"]("lokasyon", {}, ["kod"]),
      window.api["kayit:liste"]("istihdam_gecmisi", {}, ["ise_giris"]),
      window.api["lokasyon:grupListe"]().catch(() => [] as LokasyonGrupDetay[]),
    ]);
    const gm = new Map<number, { giris: string; cikis: string }[]>();
    for (const x of g) gm.set(x.personel_id, [...(gm.get(x.personel_id) ?? []), { giris: x.ise_giris, cikis: x.isten_cikis }]);
    setGecmisDonemler(gm);
    setSubeler(s);
    setLokasyonAdi(new Map(l.map((x) => [x.id, x.ad])));
    setLokasyonGruplari(lg);
    setListe(p);
  }, [firma]);
  useEffect(() => {
    setSeciliId(null);
    setSubeFiltre([]);
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);
  // Gösterim değişince (SGK şube ↔ Kadro lokasyon) eski süzgeç anlamını yitirir
  useEffect(() => { setSubeFiltre([]); }, [gosterim]);

  useEffect(() => {
    const p = liste.find((x) => x.id === acilacakPersonel);
    if (!p) return;
    setSeciliId(p.id);
    if (p.isten_cikis) setCikanlar(true);
    setAra("");
    setSubeFiltre([]);
    setKart({ acik: true, personel: p });
    personelAc(null);
  }, [liste, acilacakPersonel, personelAc]);

  // Yeni kayıt: firma seçiliyse doğrudan açılır, "Tüm firmalar"da firma ekran kapanmadan sorulur
  const [firmaSorulan, setFirmaSorulan] = useState<{ tc: string | null; aday: { ad: string; soyad: string; gorev: string } | null } | null>(null);
  const yeniKart = useCallback((tc: string | null, aday: { ad: string; soyad: string; gorev: string } | null) => {
    if (firma) setKart({ acik: true, personel: null, firmaId: firma.id, tc, ...(aday ? { aday } : {}) });
    else setFirmaSorulan({ tc, aday });
  }, [firma]);

  useEffect(() => {
    if (!iseAlinacakTc) return;
    yeniKart(iseAlinacakTc, null);
    tcIleIseAl(null);
  }, [iseAlinacakTc, tcIleIseAl, yeniKart]);

  useEffect(() => {
    if (!adaydanIseAl) return;
    yeniKart(null, adaydanIseAl);
    adaydanIseAlAc(null);
  }, [adaydanIseAl, adaydanIseAlAc, yeniKart]);

  const aktifGruplar = useMemo(() => lokasyonGruplari.filter((g) => g.aktif === 1), [lokasyonGruplari]);
  const etkinGrupFiltre = useMemo(
    () => grupFiltre.filter((id) => aktifGruplar.some((g) => String(g.id) === id)),
    [grupFiltre, aktifGruplar],
  );
  const grupSecenekleri = useMemo(() => lokasyonGrupSecenekleri(aktifGruplar), [aktifGruplar]);
  const seciliGrupLokasyonIds = useMemo(
    () => seciliGrupLokasyonIdleri(aktifGruplar, etkinGrupFiltre),
    [aktifGruplar, etkinGrupFiltre],
  );
  const lokasyonGrupAdi = useMemo(() => lokasyonGrupEtiketHaritasi(aktifGruplar), [aktifGruplar]);

  const subeAdi = useMemo(() => new Map(subeler.map((s) => [s.id, s.ad])), [subeler]);
  // Seçili ayda çalışan: kartın güncel dönemi ya da önceki istihdam dönemlerinden biri o aya değiyor
  const donemdeCalisir = useCallback((p: PersonelKaydi) => {
    if (!donem) return true;
    const bas = `${donem}-01`;
    const son = `${donem}-31`;
    const degiyor = (giris: string, cikis: string | null) => giris <= son && (!cikis || cikis >= bas);
    return degiyor(p.ise_giris, p.isten_cikis) || (gecmisDonemler.get(p.id) ?? []).some((d) => degiyor(d.giris, d.cikis));
  }, [donem, gecmisDonemler]);
  // Süzgeç listesinde yalnız şu an gösterilen (çıkanlar kapalıysa aktif) kişilerin şube/lokasyonu bulunur: kimsesi olmayan mağaza çıkmaz
  const suzgecSecenekleri = useMemo(() => {
    const kullanilan = new Set(liste.filter((p) => (donem ? donemdeCalisir(p) : (cikanlar || !p.isten_cikis))).map((p) => (gosterim === "sgk" ? p.sube_id : p.lokasyon_id)).filter((x): x is number => x != null));
    if (gosterim === "sgk") {
      return subeler.filter((x) => kullanilan.has(x.id)).map((x) => ({ deger: String(x.id), etiket: `${firma ? "" : `${firmaKod.get(x.firma_id) ?? ""} · `}${x.ad}` }));
    }
    return [...kullanilan].map((id) => ({ deger: String(id), etiket: lokasyonAdi.get(id) ?? String(id) })).sort((a, b) => a.etiket.localeCompare(b.etiket, "tr"));
  }, [liste, cikanlar, donem, donemdeCalisir, gosterim, subeler, lokasyonAdi, firma, firmaKod]);
  const gorunen = useMemo<Satir[]>(
    () => liste
      .filter((p) => (donem ? donemdeCalisir(p) : (cikanlar || !p.isten_cikis))
        && (!subeFiltre.length || subeFiltre.includes(String(gosterim === "sgk" ? p.sube_id : p.lokasyon_id)))
        && (!seciliGrupLokasyonIds || (p.lokasyon_id != null && seciliGrupLokasyonIds.has(p.lokasyon_id))))
      .map((p) => ({
        ...p,
        firma_kod: firmaKod.get(p.firma_id) ?? "",
        sube_adi: subeAdi.get(p.sube_id) ?? "",
        lokasyon_adi: p.lokasyon_id ? (lokasyonAdi.get(p.lokasyon_id) ?? "") : "",
        lokasyon_gruplari: p.lokasyon_id ? (lokasyonGrupAdi.get(p.lokasyon_id) ?? "") : "",
      }))
      // Gösterim: SGK işyeri (firma, şube) ya da kadro lokasyonu sırası; aynı grupta ad sırası korunur (Array.sort kararlıdır)
      .sort((a, b) => (gosterim === "sgk"
        ? `${a.firma_kod}|${a.sube_adi}`.localeCompare(`${b.firma_kod}|${b.sube_adi}`, "tr")
        : (a.lokasyon_adi || "\uffff").localeCompare(b.lokasyon_adi || "\uffff", "tr"))),
    [liste, cikanlar, donem, donemdeCalisir, subeFiltre, seciliGrupLokasyonIds, subeAdi, lokasyonAdi, lokasyonGrupAdi, firmaKod, gosterim],
  );

  // Kart görünümünün listesi: arama burada süzülür (tabloda AG Grid süzer)
  const bulunan = useMemo(() => {
    const parcalar = ara.toLocaleLowerCase("tr").split(/\s+/).filter(Boolean);
    return gorunen.filter((p) => {
      const metin = `${p.ad} ${p.soyad} ${p.tc_kimlik_no ?? ""} ${p.gorev ?? ""} ${p.lokasyon_gruplari}`.toLocaleLowerCase("tr");
      return parcalar.every((x) => metin.includes(x));
    });
  }, [gorunen, ara]);
  const secili: Satir | null = gorunum === "kart"
    ? (bulunan.find((p) => p.id === seciliId) ?? bulunan[0] ?? null)
    : (gorunen.find((p) => p.id === seciliId) ?? null);
  const gorunumSec = (g: Gorunum) => {
    setGorunum(g);
    if (g === "tablo") setSeciliId(null);
    try { localStorage.setItem(GORUNUM, g); } catch { /* depo yoksa yalnız bu oturumda */ }
  };
  // Dönem seçiliyse sayaçlar o ayın listesine bağlıdır; boşsa tüm kayıtlar
  const sayacListe = donem ? liste.filter(donemdeCalisir) : liste;
  const calisan = donem ? sayacListe : sayacListe.filter((p) => !p.isten_cikis);
  const sayacAy = donem || new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
  const sayaclar = [
    { ad: "Çalışan", deger: calisan.length, ikon: Users, sinif: "border-primary/25 bg-primary/[0.04]", ikonSinif: "bg-primary/12 text-primary" },
    { ad: donem ? "Dönemde giriş / çıkış" : "Bu ay giriş / çıkış", deger: `${sayacListe.filter((p) => p.ise_giris.startsWith(sayacAy)).length} / ${sayacListe.filter((p) => p.isten_cikis?.startsWith(sayacAy)).length}`, ikon: ArrowLeftRight, sinif: "border-sky-500/25 bg-sky-500/[0.04]", ikonSinif: "bg-sky-500/12 text-sky-700 dark:text-sky-400" },
    { ad: "TC veya IBAN eksik", deger: calisan.filter((p) => !p.tc_kimlik_no || !p.iban).length, ikon: AlertCircle, sinif: "border-amber-500/25 bg-amber-500/[0.04]", ikonSinif: "bg-amber-500/12 text-amber-700 dark:text-amber-400" },
    { ad: donem ? "Sonradan ayrılan" : "İşten çıkmış", deger: donem ? calisan.filter((p) => p.isten_cikis).length : sayacListe.length - calisan.length, ikon: UserMinus, sinif: "border-border bg-card", ikonSinif: "bg-muted text-muted-foreground" },
  ];

  const kolonlar = useMemo<ColDef<Satir>[]>(() => [
    ...(!firma ? [{ field: "firma_kod", headerName: "Firma", width: 90, ...LISTE_SUZGEC } satisfies ColDef<Satir>] : []),
    { field: "sicil_no", headerName: "Sicil no", width: 110, ...ORTA_KOLON, valueFormatter: (p) => (p.value as string) || "—" },
    { field: "ad", headerName: "Ad", width: 140 },
    { field: "soyad", headerName: "Soyad", width: 140 },
    { field: "tc_kimlik_no", headerName: "TC kimlik no", width: 130, ...ORTA_KOLON },
    { field: "sube_adi", headerName: "SGK şube", width: 150, ...LISTE_SUZGEC },
    { field: "lokasyon_adi", headerName: "Kadro lokasyon", width: 145, ...LISTE_SUZGEC },
    ...(aktifGruplar.length > 0 ? [{ field: "lokasyon_gruplari", headerName: "Lokasyon grubu", width: 165, ...LISTE_SUZGEC } satisfies ColDef<Satir>] : []),
    { field: "grup", headerName: "Grup", width: 105, ...ORTA_KOLON, ...LISTE_SUZGEC },
    { field: "tahakkuk_sekli", headerName: "Tahakkuk", width: 100, ...ORTA_KOLON, ...LISTE_SUZGEC },
    { field: "ucret_sekli", headerName: "Şekil", width: 95, ...ORTA_KOLON, ...LISTE_SUZGEC },
    {
      field: "ucret_kurus", headerName: "Ücret", width: 120, ...SAYI_KOLONU, cellClass: "tabular",
      valueFormatter: (p) => tl(kurustanSayi(p.value as number)),
    },
    { field: "ise_giris", headerName: "İşe giriş", width: 112, ...ORTA_KOLON, valueFormatter: (p) => tarihGoster(p.value as string) },
    { field: "isten_cikis", headerName: "Çıkış", width: 112, ...ORTA_KOLON, valueFormatter: (p) => tarihGoster(p.value as string) },
    { field: "gorev", headerName: "Görev", flex: 1, minWidth: 120 },
  ], [firma, aktifGruplar.length]);
  const varsayilan = useMemo<ColDef>(() => ({ sortable: true, filter: true, resizable: true }), []);

  const sil = async (p: PersonelKaydi) => {
    try {
      await window.api["kayit:sil"]("personel", p.id);
      setSeciliId(null);
      await yukle();
      toast.success(`${p.ad} ${p.soyad} silindi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const personelEkleDevreDisi = !!firma && !subeler.length;
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Giriş", gruplar: [
      { ad: "Kayıt", ogeler: [
        ...(!saltOkunur && islemIzni("personel.iseGiris") ? [{ id: "ekle", ad: "Personel ekle", ikon: Plus, devreDisi: personelEkleDevreDisi, onClick: () => yeniKart(null, null) }] : []),
        { id: "duz", ad: saltOkunur ? "Kartı aç" : "Düzenle", ikon: Pencil, devreDisi: !secili, onClick: () => secili && setKart({ acik: true, personel: secili }) },
        ...(!saltOkunur && islemIzni("personel.sil") ? [{ id: "sil", ad: "Sil", ikon: Trash2, devreDisi: !secili, onClick: () => secili && setSilinecek(secili) }] : []),
      ] },
      ...(islemIzni("cikis.yaz") ? [{ ad: "Özlük", ogeler: [{ id: "cik", ad: "İşten çıkış", ikon: DoorOpen, devreDisi: !secili, onClick: () => setCikis(true) }] }] : []),
      { ad: "Görünüm", ogeler: [{ id: "g-kart", ad: "Kart", ikon: LayoutList, secili: gorunum === "kart", onClick: () => gorunumSec("kart") }, { id: "g-tablo", ad: "Tablo", ikon: Table2, secili: gorunum === "tablo", onClick: () => gorunumSec("tablo") }] },
    ] },
    { id: "suz", ad: "Süz", gruplar: [
      { ad: "Süzgeç", ogeler: [{ id: "cikanlar", ad: "İşten çıkanları göster", ikon: UserMinus, secili: cikanlar, onClick: () => setCikanlar(!cikanlar) }] },
    ] },
  ];

  const icerik = (
    <div className="flex h-full min-w-0 flex-1 flex-col gap-2 px-3 py-2">
      <Serit anahtar="personel" sekmeler={seritSekmeleri}
        sol={<><Users className="mr-1 size-4 text-primary" /><b className="mr-2 text-sm">Personel Listesi</b></>}
        sag={<span className="mr-2 text-muted-foreground">{firma ? firma.unvan : "Tüm firmalar"} · {donem ? `${calisan.length} çalışan (${donem})` : `${calisan.length} çalışan, ${sayacListe.length - calisan.length} çıkmış`}{(subeFiltre.length > 0 || etkinGrupFiltre.length > 0) ? ` · ${gorunen.length} süzülen` : ""}</span>} />

      {gorunum === "kart" && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {sayaclar.map(({ ad, deger, ikon: Ikon, sinif, ikonSinif }) => (
            <div key={ad} className={cn("flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5", sinif)}>
              <div className="min-w-0">
                <div className="truncate text-xs text-muted-foreground">{ad}</div>
                <div className="tabular text-xl font-semibold">{deger}</div>
              </div>
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", ikonSinif)}>
                <Ikon className="size-4" />
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <AramaIkonu yerTutucu="Ad, soyad, TC…" deger={ara} degisti={setAra} />
        <CokluSecim deger={subeFiltre} degisti={setSubeFiltre} className="w-64"
          bos={gosterim === "sgk" ? "Tüm SGK şubeleri" : "Tüm kadro lokasyonları"} secenekler={suzgecSecenekleri} />
        {aktifGruplar.length > 0 && (
          <CokluSecim deger={etkinGrupFiltre} degisti={setGrupFiltre} className="w-60"
            bos="Tüm lokasyon grupları" secenekler={grupSecenekleri} />
        )}
        <Input type="month" className="h-8 w-44" value={donem} onChange={(e) => setDonem(e.target.value)} title="Dönem: seçilen ayda çalışan personel (boş = tüm kayıtlar)" />
        {donem && <Button variant="ghost" size="sm" onClick={() => setDonem("")}>Tüm dönemler</Button>}
        <label className={cn("flex items-center gap-2 text-sm", donem && "opacity-50")}>
          <Checkbox checked={cikanlar} disabled={!!donem} onCheckedChange={(c) => setCikanlar(c === true)} /> İşten çıkanları göster
        </label>
        {firma && !subeler.length && (
          <span className="text-sm text-amber-600">Bu firmanın şubesi yok — <button className="underline" onClick={() => git("firmalar")}>şube ekleyin</button>.</span>
        )}
      </div>

      {gorunum === "tablo" ? (
        <VeriTablosu<Satir>
          baslik={`Personel Listesi — ${firma?.kod ?? "Tüm firmalar"}`}
          altBaslik={firma?.unvan ?? "Tüm firmalar"}
          arama={ara}
          aramaDegisti={setAra}
          aramaGizle
          aramaYerTutucu="Ad, soyad, TC, şube, lokasyon…"
          rowData={gorunen}
          columnDefs={kolonlar}
          defaultColDef={varsayilan}
          getRowId={(p) => String(p.data.id)}
          rowSelection={{ mode: "singleRow", checkboxes: false, enableClickSelection: true }}
          onSelectionChanged={(e) => setSeciliId(e.api.getSelectedRows()[0]?.id ?? null)}
          onCellClicked={() => panel.satirdan("ozet")}
          onRowDoubleClicked={(e) => e.data && setKart({ acik: true, personel: e.data })}
          getRowClass={(p) => (p.data?.isten_cikis ? "text-muted-foreground" : undefined)}
          overlayNoRowsTemplate="Personel yok"
          satirMenusu={({ satir }) => [
            { etiket: saltOkunur ? "Kartı aç" : "Düzenle", ikon: Pencil, onClick: () => setKart({ acik: true, personel: satir }) },
            ...(islemIzni("cikis.yaz") ? [{ etiket: "İşten çıkış", ikon: DoorOpen, onClick: () => { setSeciliId(satir.id); setCikis(true); } }] : []),
            ...(!saltOkunur && islemIzni("personel.sil") ? [
              { tur: "ayrac" as const },
              { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek(satir) },
            ] : []),
          ]}
        />
      ) : (
        <div className="flex min-h-80 flex-1 gap-3">
          <div className="flex w-64 shrink-0 flex-col gap-1 overflow-y-auto rounded-xl border bg-card p-2 xl:w-72">
            {bulunan.slice(0, LISTE_SINIRI).map((p) => {
              const aktif = p.id === secili?.id;
              const harfler = `${[...p.ad.trim()][0] ?? ""}${[...p.soyad.trim()][0] ?? ""}`.toLocaleUpperCase("tr-TR") || "?";
              const gRozet = grupRozet(p.grup, p.engelli_derece);
              const kRozet = kanunRozet(p.kanun_no);
              const etiketler = [
                p.sicil_no ? { metin: `Sicil ${p.sicil_no}`, sinif: "border-transparent bg-muted text-muted-foreground" } : null,
                { metin: gRozet.metin, sinif: gRozet.sinif },
                kRozet ? { metin: kRozet.metin, sinif: kRozet.sinif, title: kRozet.aciklama } : null,
                p.bes_uygula ? { metin: "BES", sinif: "border-primary/25 bg-primary/12 text-primary" } : null,
                !p.isten_cikis && !p.iban ? { metin: "IBAN yok", sinif: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-400" } : null,
                p.isten_cikis ? { metin: "Fesih", sinif: "border-destructive/30 bg-destructive/12 text-destructive" } : null,
              ].filter((x): x is { metin: string; sinif: string; title?: string } => x !== null);
              return (
                <button key={p.id} data-personel={p.id} onClick={() => setSeciliId(p.id)} onDoubleClick={() => setKart({ acik: true, personel: p })}
                  className={cn("flex items-start gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors", aktif ? "border-primary/40 bg-primary/10" : "hover:bg-accent/55")}>
                  <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold", p.isten_cikis ? "bg-muted text-muted-foreground" : aktif ? "bg-primary text-primary-foreground" : "bg-primary/12 text-primary")}>
                    {harfler}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{p.ad} {p.soyad}</div>
                    <div className="truncate text-xs text-muted-foreground">{[p.gorev, p.sube_adi && `SGK: ${p.sube_adi}`, p.lokasyon_adi && `Kadro: ${p.lokasyon_adi}`, p.lokasyon_gruplari].filter(Boolean).join(" · ")}</div>
                    <div className="mt-1 flex flex-wrap gap-1 text-[10.5px] font-medium">
                      {etiketler.map((e) => <span key={e.metin} title={e.title} className={cn("rounded-full border px-1.5 py-px", e.sinif)}>{e.metin}</span>)}
                    </div>
                  </div>
                </button>
              );
            })}
            {!bulunan.length && <p className="p-3 text-sm text-muted-foreground">Personel yok</p>}
            {bulunan.length > LISTE_SINIRI && <p className="p-3 text-xs text-muted-foreground">İlk {LISTE_SINIRI} kişi gösteriliyor; arayarak daraltın ({bulunan.length}).</p>}
          </div>
          <div className="min-w-0 flex-1">
            {secili ? (
              <PersonelOzeti
                personel={secili} subeAdi={secili.sube_adi} lokasyonAdi={secili.lokasyon_adi} saltOkunur={saltOkunur}
                kartAc={() => setKart({ acik: true, personel: secili })}
                cikisAc={() => { setSeciliId(secili.id); setCikis(true); }}
                sil={() => setSilinecek(secili)}
                bordroAc={() => git("bordro")}
              />
            ) : <div className="flex h-full items-center justify-center rounded-xl border bg-card text-sm text-muted-foreground">Soldan bir personel seçin</div>}
          </div>
        </div>
      )}

      {firmaSorulan && (
        <FirmaSecimPenceresi firmalar={firmalar} baslik="Yeni personel hangi firmaya girsin?" aciklama="Firmayı seçin; personel kartı açılır."
          kapat={() => setFirmaSorulan(null)}
          sec={(f) => { setKart({ acik: true, personel: null, firmaId: f.id, tc: firmaSorulan.tc, ...(firmaSorulan.aday ? { aday: firmaSorulan.aday } : {}) }); setFirmaSorulan(null); }} />
      )}
      <PersonelKarti
        acik={kart.acik}
        kapat={() => setKart((k) => ({ ...k, acik: false, tc: null }))}
        firmaId={kart.personel?.firma_id ?? kart.firmaId ?? firma?.id ?? 0}
        firmaSigortaliSayisi={new Set(
          liste
            .filter((p) => p.firma_id === (kart.personel?.firma_id ?? kart.firmaId ?? firma?.id ?? 0) && !p.isten_cikis && p.grup !== "YÖNETİM")
            .map((p) => (p.kisi_id != null ? `k:${p.kisi_id}` : `p:${p.id}`)),
        ).size}
        subeler={subeler.filter((x) => x.firma_id === (kart.personel?.firma_id ?? kart.firmaId ?? firma?.id))}
        personel={kart.personel}
        baslangicTc={kart.tc}
        baslangicAday={kart.aday}
        saltOkunur={saltOkunur}
        kaydedildi={() => void yukle()}
      />
      <IstenCikis
        acik={cikis}
        kapat={() => setCikis(false)}
        personel={secili}
        saltOkunur={saltOkunur}
        degisti={() => void yukle()}
      />
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik={`${silinecek?.ad ?? ""} ${silinecek?.soyad ?? ""} silinsin mi?`}
        aciklama="Kart kalıcı olarak silinir (denetim izinde kalır). İşten ayrılan personel için silmek yerine çıkış tarihi girin; bordrosu olan personel silinemez."
        onayla={() => silinecek && sil(silinecek)}
      />
    </div>
  );

  // Tablo görünümünde satıra basınca kişinin özeti sağ panelde açılır (kart görünümünün zaten kendi özet bölmesi var)
  if (gorunum !== "tablo") return icerik;
  return (
    <PanelKabuk panel={panel} genislik={440} className="h-full"
      sekmeler={[{ id: "ozet", ikon: Users, ad: "Özet", icerik: secili ? (
        <PersonelOzeti
          personel={secili} subeAdi={secili.sube_adi} lokasyonAdi={secili.lokasyon_adi} saltOkunur={saltOkunur}
          kartAc={() => setKart({ acik: true, personel: secili })}
          cikisAc={() => { setSeciliId(secili.id); setCikis(true); }}
          sil={() => setSilinecek(secili)}
          bordroAc={() => git("bordro")}
        />
      ) : <p className="text-muted-foreground">Tablodan bir personel seçin.</p> }]}
      baglam={secili ? <b>{secili.ad} {secili.soyad}</b> : <span className="text-muted-foreground">Personel</span>}>
      {icerik}
    </PanelKabuk>
  );
}

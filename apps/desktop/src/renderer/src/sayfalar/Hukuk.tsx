/**
 * Hukuki Takip (Faz 10c): firma geneli İcra / Nafaka dosyaları, Arabuluculuk kayıtları ve yaklaşan süreler.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { FirmaSecimPenceresi } from "@/components/FirmaSecimPenceresi";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Building2, Check, FileSignature, FileSpreadsheet, History, Pencil, Plus, Trash2 } from "lucide-react";
import type { ArabuluculukSatiri, HukukOzeti, HukukSuresi, IcraTakipSatiri, Personel } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { DosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji, tl } from "@/lib/bicim";
import { ISLEM_KOLONU, ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma, useGosterim } from "../calisma";
import { baglamKolonlari } from "@/lib/baglam-kolon";
import { useSaltOkunur } from "../uygulama";
import { ArabuluculukPenceresi } from "./hukuk/ArabuluculukPenceresi";
import { HukukiBelgePenceresi, IcraFormPenceresi } from "./hukuk/Formlar";
import { HacizExcelPenceresi, HacizGecmisiPenceresi } from "./hukuk/HacizGecmisi";
import { useVeriTazele } from "@/lib/tazele";

const kurusMetni = (k: number | null) => (k == null ? "" : tl((k / 100).toFixed(2)));
const trTarih = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");
const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

function SureRozeti({ gun }: { gun: number | null }) {
  if (gun === null) return null;
  const sinif = gun < 0
    ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
    : gun <= 7
      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      : "bg-muted text-muted-foreground";
  const metin = gun < 0 ? `${Math.abs(gun)} gün gecikti` : gun === 0 ? "Bugün son" : `${gun} gün`;
  return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", sinif)}>{metin}</span>;
}

const satirYeri = (s: { firmaKod?: string | null; subeKod?: string | null; lokasyonAd?: string | null }) => ({ sgk: s.subeKod ? `${s.firmaKod ? `${s.firmaKod} · ` : ""}${s.subeKod}` : null, kadro: s.lokasyonAd });

export default function Hukuk() {
  const saltOkunur = useSaltOkunur();
  const { firma, firmalar, tumFirmalar } = useCalisma();
  // Tüm firmalar'da yeni arabuluculuk kaydı için firma, kayıt penceresine geçmeden önce sorulur
  const [arabFirmaSor, setArabFirmaSor] = useState(false);
  const [arabYeniFirma, setArabYeniFirma] = useState<number | null>(null);
  const [gosterim] = useGosterim();
  const [veri, setVeri] = useState<HukukOzeti | null>(null);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [ara, setAra] = useState("");
  const [icraModal, setIcraModal] = useState<{ acik: boolean; kayit: IcraTakipSatiri | null }>({ acik: false, kayit: null });
  const [arabModal, setArabModal] = useState<{ acik: boolean; kayit: ArabuluculukSatiri | null }>({ acik: false, kayit: null });
  const [belgeModal, setBelgeModal] = useState<{ firmaId: number | null; personelId: number; icraId?: number; arabuluculukId?: number; baslik: string } | null>(null);
  const [gecmis, setGecmis] = useState<{ personelId: number; baslik: string } | null>(null);
  const [excelAcik, setExcelAcik] = useState(false);
  const [silinecek, setSilinecek] = useState<{ tablo: "icra_dosyasi" | "arabuluculuk"; id: number; ad: string } | null>(null);

  const yukle = useCallback(async () => {
    const firmaId = firma?.id ?? null;
    const [o, p] = await Promise.all([
      window.api["hukuk:ozet"](firmaId),
      window.api["kayit:liste"]("personel", firmaId ? { firma_id: firmaId } : {}, ["soyad", "ad"]),
    ]);
    setVeri(o);
    setPersoneller(p);
  }, [firma]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const hizliCevapla = useCallback(async (s: IcraTakipSatiri) => {
    try {
      await window.api["kayit:guncelle"]("icra_dosyasi", s.id, { durum: "CEVAPLANDI", cevap_tarihi: bugun() });
      toast.success("İcra dosyası cevaplandı işaretlendi");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [yukle]);

  const silOnay = async () => {
    if (!silinecek) return;
    try {
      await window.api["kayit:sil"](silinecek.tablo, silinecek.id);
      toast.success("Kayıt silindi");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sureKolonlari = useMemo<ColDef<HukukSuresi>[]>(() => [
    { headerName: "Süre", width: 125, ...ORTA_KOLON, cellRenderer: (p: { data: HukukSuresi }) => <SureRozeti gun={p.data.kalanGun} /> },
    { headerName: "Son tarih", field: "tarih", width: 112, ...ORTA_KOLON, valueFormatter: (p) => trTarih(p.value as string) },
    { headerName: "Tür", field: "kaynak", width: 125, ...LISTE_SUZGEC },
    { headerName: "Kişi", field: "kisi", width: 190 },
    { headerName: "Konu", field: "baslik", flex: 1, minWidth: 240 },
  ], []);

  const { gecer, secici } = useYerSuzgeci(useMemo(() => [...(veri?.icralar ?? []), ...(veri?.arabuluculuklar ?? [])].map(satirYeri), [veri]));
  const icralar = useMemo(() => (veri?.icralar ?? []).filter((s) => gecer(satirYeri(s))), [veri, gecer]);
  const arabuluculuklar = useMemo(() => (veri?.arabuluculuklar ?? []).filter((s) => gecer(satirYeri(s))), [veri, gecer]);

  const icraKolonlari = useMemo<ColDef<IcraTakipSatiri>[]>(() => [
    { headerName: "Personel", field: "personelAd", width: 170, pinned: "left" },
    ...baglamKolonlari<IcraTakipSatiri & { firma_kod?: string; sube_kod?: string | null; lokasyon_ad?: string | null }>(tumFirmalar, gosterim).map((c) => ({
      ...c, field: ({ firma_kod: "firmaKod", sube_kod: "subeKod", lokasyon_ad: "lokasyonAd" } as Record<string, string>)[String(c.field)] as never,
    })) as ColDef<IcraTakipSatiri>[],
    { headerName: "Tür", field: "tur", width: 92, ...ORTA_KOLON, ...LISTE_SUZGEC },
    { headerName: "Sıra", field: "sira", width: 68, ...SAYI_KOLONU },
    { headerName: "Daire / Dosya", width: 200, valueGetter: (p) => [p.data!.icraDairesi, p.data!.dosyaNo].filter(Boolean).join(" · ") || "—" },
    { headerName: "Alacaklı", field: "alacakli", width: 150 },
    { headerName: "Toplam borç", field: "toplamBorcKurus", width: 122, ...SAYI_KOLONU, valueFormatter: (p) => kurusMetni(p.value as number | null) || "Sınırsız" },
    { headerName: "Kesilen", field: "kesilenKurus", width: 112, ...SAYI_KOLONU, valueFormatter: (p) => kurusMetni(p.value as number) },
    { headerName: "Kalan", field: "kalanKurus", width: 116, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p) => kurusMetni(p.value as number | null) },
    { headerName: "Tebliğ", field: "tebligTarihi", width: 108, ...ORTA_KOLON, valueFormatter: (p) => trTarih(p.value as string | null) },
    {
      headerName: "Cevap süresi", width: 155,
      cellRenderer: (p: { data: IcraTakipSatiri }) => {
        const s = p.data;
        if (s.cevapTarihi) return <span className="text-xs text-muted-foreground">{trTarih(s.cevapTarihi)}</span>;
        if (!s.cevapSonTarihi) return null;
        return (
          <div className="flex items-center gap-1.5">
            <span className="text-xs tabular">{trTarih(s.cevapSonTarihi)}</span>
            <SureRozeti gun={s.cevapKalanGun} />
          </div>
        );
      },
    },
    { headerName: "Durum", width: 120, ...LISTE_SUZGEC, valueGetter: (p) => `${p.data!.durum}${p.data!.aktif ? "" : " (pasif)"}` },
    {
      headerName: "", width: 144, ...ISLEM_KOLONU,
      cellRenderer: (p: { data: IcraTakipSatiri }) => {
        const s = p.data;
        return (
          <div className="flex items-center gap-1">
            {!saltOkunur && s.durum === "AÇIK" && (
              <Button size="icon" variant="ghost" className="size-7" title="Cevaplandı işaretle" onClick={() => void hizliCevapla(s)}><Check className="size-3.5" /></Button>
            )}
            <Button size="icon" variant="ghost" className="size-7" title="Geçmiş (ay ay kesintiler, kapama yazısı)" onClick={() => setGecmis({ personelId: s.personelId, baslik: s.personelAd })}><History className="size-3.5" /></Button>
            <Button size="icon" variant="ghost" className="size-7" title="Belge üret" onClick={() => setBelgeModal({ firmaId: s.firmaId ?? null, personelId: s.personelId, icraId: s.id, baslik: s.personelAd })}><FileSignature className="size-3.5" /></Button>
            {!saltOkunur && (
              <>
                <Button size="icon" variant="ghost" className="size-7" title="Düzenle" onClick={() => setIcraModal({ acik: true, kayit: s })}><Pencil className="size-3.5" /></Button>
                <Button size="icon" variant="ghost" className="size-7 text-destructive" title="Sil" onClick={() => setSilinecek({ tablo: "icra_dosyasi", id: s.id, ad: `${s.personelAd} · ${s.dosyaNo ?? s.tur}` })}><Trash2 className="size-3.5" /></Button>
              </>
            )}
          </div>
        );
      },
    },
  ], [saltOkunur, hizliCevapla, tumFirmalar, gosterim]);

  const arabKolonlari = useMemo<ColDef<ArabuluculukSatiri>[]>(() => [
    { headerName: "Başvurucu / Personel", field: "basvurucu", width: 180, pinned: "left" },
    ...baglamKolonlari<ArabuluculukSatiri & { firma_kod?: string; sube_kod?: string | null; lokasyon_ad?: string | null }>(tumFirmalar, gosterim).map((c) => ({
      ...c, field: ({ firma_kod: "firmaKod", sube_kod: "subeKod", lokasyon_ad: "lokasyonAd" } as Record<string, string>)[String(c.field)] as never,
    })) as ColDef<ArabuluculukSatiri>[],
    { headerName: "Başvuru", field: "basvuruTarihi", width: 108, ...ORTA_KOLON, valueFormatter: (p) => trTarih(p.value as string) },
    { headerName: "Arabulucu", field: "arabulucu", width: 160 },
    { headerName: "Dosya no", field: "buroDosyaNo", width: 130 },
    {
      headerName: "Toplantı", width: 155,
      cellRenderer: (p: { data: ArabuluculukSatiri }) => {
        const s = p.data;
        if (!s.toplantiTarihi) return null;
        return (
          <div className="flex items-center gap-1.5">
            <span className="text-xs tabular">{trTarih(s.toplantiTarihi)}</span>
            <SureRozeti gun={s.toplantiKalanGun} />
          </div>
        );
      },
    },
    { headerName: "Durum", field: "durum", width: 112, ...LISTE_SUZGEC },
    {
      headerName: "Bordro / Mutabakat", width: 155,
      cellRenderer: (p: { data: ArabuluculukSatiri }) => {
        const s = p.data;
        if (!s.bordroDonemi) return null;
        const m = s.mutabakat;
        return (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="tabular">{s.bordroDonemi}</span>
            {m && m.bordroNetKurus !== null && (
              <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold",
                m.uyumlu ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300")}>
                {m.uyumlu ? "Uyumlu" : "Fark"}
              </span>
            )}
          </div>
        );
      },
    },
    {
      headerName: "Arabulucu ücreti", width: 145,
      valueGetter: (p) => {
        const s = p.data!;
        const pay: Record<string, string> = { "İŞVEREN": "1/1 İşveren", ORTAK: "1/2 Ortak", PERSONEL: "1/1 Pers." };
        return [s.arabulucuUcretPayi ? pay[s.arabulucuUcretPayi] : "", s.arabulucuUcretKurus ? kurusMetni(s.arabulucuUcretKurus) : ""].filter(Boolean).join(" · ");
      },
    },
    { headerName: "Anlaşma tutarı", field: "anlasmaTutarKurus", width: 130, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p) => kurusMetni(p.value as number | null) },
    {
      headerName: "Ödeme vadesi / tarihi", width: 185,
      cellRenderer: (p: { data: ArabuluculukSatiri }) => {
        const s = p.data;
        if (s.vadeler.length > 1) {
          const odenen = s.vadeler.filter((v) => v.odemeTarihi).length;
          if (odenen === s.vadeler.length) return <span className="text-xs text-emerald-700 dark:text-emerald-400">{odenen}/{s.vadeler.length} ödendi</span>;
          const ilk = s.vadeler.find((v) => !v.odemeTarihi);
          return (
            <div className="flex items-center gap-1.5">
              <span className="text-xs tabular">{odenen}/{s.vadeler.length} · {trTarih(ilk?.vadeTarihi ?? null)}</span>
              <SureRozeti gun={s.odemeKalanGun} />
            </div>
          );
        }
        if (s.odemeTarihi) return <span className="text-xs text-emerald-700 dark:text-emerald-400">Ödendi: {trTarih(s.odemeTarihi)}</span>;
        if (!s.odemeVadesi) return null;
        return (
          <div className="flex items-center gap-1.5">
            <span className="text-xs tabular">{trTarih(s.odemeVadesi)}</span>
            <SureRozeti gun={s.odemeKalanGun} />
          </div>
        );
      },
    },
    { headerName: "Açıklama", field: "aciklama", flex: 1, minWidth: 160 },
    {
      headerName: "", width: 98, ...ISLEM_KOLONU,
      cellRenderer: (p: { data: ArabuluculukSatiri }) => {
        const s = p.data;
        return (
          <div className="flex items-center gap-1">
            {s.personelId !== null && (
              <Button size="icon" variant="ghost" className="size-7" title="Belge üret" onClick={() => setBelgeModal({ firmaId: s.firmaId, personelId: s.personelId!, arabuluculukId: s.id, baslik: s.basvurucu })}><FileSignature className="size-3.5" /></Button>
            )}
            {!saltOkunur && (
              <>
                <Button size="icon" variant="ghost" className="size-7" title="Düzenle" onClick={() => setArabModal({ acik: true, kayit: s })}><Pencil className="size-3.5" /></Button>
                <Button size="icon" variant="ghost" className="size-7 text-destructive" title="Sil" onClick={() => setSilinecek({ tablo: "arabuluculuk", id: s.id, ad: s.basvurucu })}><Trash2 className="size-3.5" /></Button>
              </>
            )}
          </div>
        );
      },
    },
  ], [saltOkunur, tumFirmalar, gosterim]);

  const geciken = (veri?.sureler ?? []).filter((s) => s.kalanGun < 0).length;
  const yaklasan = (veri?.sureler ?? []).filter((s) => s.kalanGun >= 0 && s.kalanGun <= 7).length;
  const acikIcra = (veri?.icralar ?? []).filter((i) => i.durum !== "KAPANDI" && i.aktif).length;
  const acikArab = (veri?.arabuluculuklar ?? []).filter((a) => a.durum !== "KAPANDI").length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Hukuk İşleri</h1>
          <p className="text-xs text-muted-foreground">
            {acikIcra} aktif icra/nafaka · {acikArab} açık arabuluculuk
            {geciken > 0 && <span className="text-red-700 dark:text-red-400"> · {geciken} geciken süre</span>}
            {yaklasan > 0 && <span className="text-amber-700 dark:text-amber-400"> · {yaklasan} yaklaşan süre (≤7 gün)</span>}
          </p>
        </div>
        <div className="flex-1" />
        {secici}
        <AramaIkonu yerTutucu="Kişi, dosya, daire, arabulucu ara…" deger={ara} degisti={setAra} />
        {!saltOkunur && (
          <>
            <Button size="sm" variant="outline" onClick={() => setExcelAcik(true)}><FileSpreadsheet /> Excel'den geçmiş aktar</Button>
            <DosyadanAl hedefler={["icra"]} />
            <Button size="sm" variant="outline" onClick={() => setIcraModal({ acik: true, kayit: null })}><Plus /> Yeni icra / nafaka</Button>
            <Button size="sm" onClick={() => { if (firma) setArabModal({ acik: true, kayit: null }); else setArabFirmaSor(true); }}><Plus /> Yeni arabuluculuk</Button>
          </>
        )}
      </div>

      <Tabs defaultValue="icra" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="w-fit">
          <TabsTrigger value="icra">İcra &amp; Nafaka ({icralar.length})</TabsTrigger>
          <TabsTrigger value="arabuluculuk">Arabuluculuk ({arabuluculuklar.length})</TabsTrigger>
          <TabsTrigger value="sureler">Yaklaşan Süreler ({veri?.sureler.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="icra" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<IcraTakipSatiri>
            baslik="İcra & Nafaka Dosyaları"
            altBaslik={firma?.kod ?? "Tüm firmalar"}
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Kişi, dosya, daire ara…"
            rowData={icralar}
            columnDefs={icraKolonlari}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => String(p.data.id)}
            overlayNoRowsTemplate="İcra veya nafaka dosyası yok"
            satirMenusu={({ satir }) => [
              ...(!saltOkunur && satir.durum === "AÇIK" ? [{ etiket: "Cevaplandı işaretle", ikon: Check, onClick: () => void hizliCevapla(satir) }] : []),
              { etiket: "Geçmiş", ikon: History, onClick: () => setGecmis({ personelId: satir.personelId, baslik: satir.personelAd }) },
              { etiket: "Belge üret", ikon: FileSignature, onClick: () => setBelgeModal({ firmaId: satir.firmaId ?? null, personelId: satir.personelId, icraId: satir.id, baslik: satir.personelAd }) },
              ...(!saltOkunur ? [
                { etiket: "Düzenle", ikon: Pencil, onClick: () => setIcraModal({ acik: true, kayit: satir }) },
                { tur: "ayrac" as const },
                { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek({ tablo: "icra_dosyasi", id: satir.id, ad: `${satir.personelAd} · ${satir.dosyaNo ?? satir.tur}` }) },
              ] : []),
            ]}
          />
        </TabsContent>

        <TabsContent value="arabuluculuk" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<ArabuluculukSatiri>
            baslik="Arabuluculuk Dosyaları"
            altBaslik={firma?.kod ?? "Tüm firmalar"}
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Başvurucu, arabulucu, dosya no…"
            rowData={arabuluculuklar}
            columnDefs={arabKolonlari}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => String(p.data.id)}
            overlayNoRowsTemplate="Arabuluculuk kaydı yok"
            satirMenusu={({ satir }) => [
              ...(satir.personelId !== null ? [{
                etiket: "Belge üret",
                ikon: FileSignature,
                onClick: () => setBelgeModal({ firmaId: satir.firmaId, personelId: satir.personelId!, arabuluculukId: satir.id, baslik: satir.basvurucu }),
              }] : []),
              ...(!saltOkunur ? [
                { etiket: "Düzenle", ikon: Pencil, onClick: () => setArabModal({ acik: true, kayit: satir }) },
                { tur: "ayrac" as const },
                { etiket: "Sil", ikon: Trash2, tehlikeli: true, onClick: () => setSilinecek({ tablo: "arabuluculuk", id: satir.id, ad: satir.basvurucu }) },
              ] : []),
            ]}
          />
        </TabsContent>

        <TabsContent value="sureler" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<HukukSuresi>
            baslik="Yaklaşan Süreler"
            altBaslik={firma?.kod ?? "Tüm firmalar"}
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            aramaYerTutucu="Kişi, konu, tür ara…"
            rowData={veri?.sureler ?? []}
            columnDefs={sureKolonlari}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => p.data.anahtar}
            onRowClicked={(e) => {
              if (saltOkunur || !e.data || !veri) return;
              if (e.data.kaynak === "İCRA") {
                const k = veri.icralar.find((x) => x.id === e.data!.kayitId) ?? null;
                if (k) setIcraModal({ acik: true, kayit: k });
              } else {
                const k = veri.arabuluculuklar.find((x) => x.id === e.data!.kayitId) ?? null;
                if (k) setArabModal({ acik: true, kayit: k });
              }
            }}
            overlayNoRowsTemplate="Bekleyen veya geciken süre yok"
            satirMenusu={({ satir }) => (!saltOkunur && veri ? [{
              etiket: "Kaydı aç",
              ikon: Pencil,
              onClick: () => {
                if (satir.kaynak === "İCRA") {
                  const k = veri.icralar.find((x) => x.id === satir.kayitId) ?? null;
                  if (k) setIcraModal({ acik: true, kayit: k });
                } else {
                  const k = veri.arabuluculuklar.find((x) => x.id === satir.kayitId) ?? null;
                  if (k) setArabModal({ acik: true, kayit: k });
                }
              },
            }] : [])}
          />
        </TabsContent>
      </Tabs>

      {icraModal.acik && (
        <IcraFormPenceresi
          kayit={icraModal.kayit} personeller={personeller}
          kapat={() => setIcraModal({ acik: false, kayit: null })} kaydedildi={yukle}
        />
      )}
      {arabFirmaSor && (
        <FirmaSecimPenceresi firmalar={firmalar} baslik="Yeni arabuluculuk hangi firma için?" kapat={() => setArabFirmaSor(false)}
          sec={(f) => { setArabYeniFirma(f.id); setArabFirmaSor(false); setArabModal({ acik: true, kayit: null }); }} />
      )}
      {arabModal.acik && (
        <ArabuluculukPenceresi
          firmaId={arabModal.kayit?.firmaId ?? firma?.id ?? arabYeniFirma ?? 0} kayit={arabModal.kayit}
          personeller={personeller.filter((x) => x.firma_id === (arabModal.kayit?.firmaId ?? firma?.id ?? arabYeniFirma))}
          kapat={() => { setArabModal({ acik: false, kayit: null }); setArabYeniFirma(null); }} kaydedildi={yukle}
        />
      )}
      {gecmis && <HacizGecmisiPenceresi personelId={gecmis.personelId} baslik={gecmis.baslik} kapat={() => setGecmis(null)} degisti={() => void yukle()} />}
      {excelAcik && <HacizExcelPenceresi kapat={() => setExcelAcik(false)} uygulandi={() => void yukle()} />}
      {belgeModal && (
        <HukukiBelgePenceresi
          firmaId={belgeModal.firmaId ?? firma?.id ?? 0} personelId={belgeModal.personelId} icraId={belgeModal.icraId}
          arabuluculukId={belgeModal.arabuluculukId} baslik={belgeModal.baslik} kapat={() => setBelgeModal(null)}
        />
      )}
      <Onay
        acik={!!silinecek}
        kapat={() => setSilinecek(null)}
        baslik="Kayıt silinsin mi?"
        aciklama={`${silinecek?.ad ?? ""} silinecek. Kilitli bordrolardaki kesintiler değişmez.`}
        onayMetni="Sil"
        onayla={silOnay}
      />
    </div>
  );
}

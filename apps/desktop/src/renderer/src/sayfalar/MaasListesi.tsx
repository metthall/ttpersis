/**
 * Ödemeler > Maaş Listesi: esnek çoklu ödeme sütunları (`gg.aa.yy ödemesi`),
 * SGK şubesi sıralı liste, `FNS-<KOD>-<SICIL>-<SIRA4>` benzersiz işlem kodları,
 * sağ tıkla Tam Bloke / Kısmi Bloke, şube kodu + hesap no öncelikli banka kontrolü,
 * ödeme sütunu kilitleme ve kilitli sütunu Finans'a tek kalem gönderme.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, RowSelectionOptions } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowRight, Ban, Banknote, Building2, ChevronLeft, ChevronRight,
  Clock3, Copy, FileSpreadsheet, Lock, LockOpen, Pencil, Plus, Send, Settings2,
  Trash2, Unlock, User,
} from "lucide-react";
import type {
  BankaHesapDurumu, Firma, MaasOdemeBloke, MaasOdemeDonemVerisi, MaasOdemeGrupOzeti,
  MaasOdemeSatiri, MaasOdemeSutunu, OdemeKoduSatiri,
} from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { TabloKapsayici } from "@/components/TabloKapsayici";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji, tl } from "@/lib/bicim";
import { ibanBicimle } from "@/lib/dogrulama";
import { ISLEM_KOLONU, ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { firmalardan, firmayla, topla, useHedefFirmalar, type FirmaBilgisi } from "@/lib/coklu-firma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";
import { PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { PBaslik, PBos, PSatir, PUyari } from "@/components/PanelOge";
import { OdemeEkleModal } from "./maas-odeme/OdemeEkleModal";
import { BankaBilgiModal } from "./maas-odeme/BankaBilgiModal";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DONEM_ANAHTARI = "bordro.donem";
const kurusTl = (k: number | null | undefined) => (k == null ? "" : tl((k / 100).toFixed(2)));
const trTarih = (t: string | null) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");

function ilkDonem(): { yil: number; ay: number } {
  try {
    const v = JSON.parse(localStorage.getItem(DONEM_ANAHTARI) ?? "null") as { yil: number; ay: number } | null;
    if (v && v.yil > 2000 && v.ay >= 1 && v.ay <= 12) return v;
  } catch { /* yok */ }
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

const BANKA_DURUM_BILGI: Record<BankaHesapDurumu, { etiket: string; sinif: string }> = {
  HAZIR: { etiket: "Hazır", sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  HAZIR_IBAN: { etiket: "Hazır (IBAN)", sinif: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  EKSIK: { etiket: "Banka hesap bilgileri eksik", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  HATALI: { etiket: "Banka hesap bilgileri hatalı", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

type BankaFiltresi = "TUMU" | "HAZIR" | "SORUNLU" | "TAM_BLOKE" | "KISMI_BLOKE" | "ARABULUCULUK";
type Satir = MaasOdemeSatiri & FirmaBilgisi;
type Sutun = MaasOdemeSutunu & { firmaKod: string; firmaId: number };
type Veri = {
  bordroDurum: string;
  sutunlar: Sutun[];
  satirlar: Satir[];
  subeOzeti: MaasOdemeGrupOzeti[];
  bankaOzeti: MaasOdemeGrupOzeti[];
  toplamKisi: number;
  toplamBordroNetKurus: number;
  toplamOdemeKurus: number;
  toplamKalanNetKurus: number;
  bankaEksikKisi: number;
  bankaEksikKurus: number;
  tamBlokeKisi: number;
  kismiBlokeKisi: number;
  arabuluculukHaricKisi: number;
  uyarilar: string[];
};

function grupBirlestir(l: readonly MaasOdemeGrupOzeti[]): MaasOdemeGrupOzeti[] {
  const m = new Map<string, MaasOdemeGrupOzeti>();
  for (const g of l) {
    const o = m.get(g.ad);
    if (!o) { m.set(g.ad, { ...g }); continue; }
    o.kisiSayisi += g.kisiSayisi;
    o.hazirSayisi += g.hazirSayisi;
    o.sorunluSayisi += g.sorunluSayisi;
    o.bordroNetKurus += g.bordroNetKurus;
    o.toplamOdemeKurus += g.toplamOdemeKurus;
    o.kalanNetKurus += g.kalanNetKurus;
  }
  return [...m.values()].sort((a, b) => b.bordroNetKurus - a.bordroNetKurus || a.ad.localeCompare(b.ad, "tr"));
}

function birlestir(l: ReadonlyArray<{ firma: Firma; veri: MaasOdemeDonemVerisi }>): Veri {
  const tek = l.length === 1;
  const kilitli = l.filter((x) => x.veri.bordroDurum === "KİLİTLİ").length;
  const satirlar = l
    .flatMap((x) => firmayla(x.firma, x.veri.satirlar))
    .sort((a, b) =>
      a.firmaKod.localeCompare(b.firmaKod, "tr") ||
      a.subeKodu.localeCompare(b.subeKodu, "tr") ||
      a.subeAdi.localeCompare(b.subeAdi, "tr") ||
      a.ad.localeCompare(b.ad, "tr") ||
      a.soyad.localeCompare(b.soyad, "tr"),
    );
  const sutunlar: Sutun[] = l.flatMap((x) => x.veri.sutunlar.map((s) => ({ ...s, firmaKod: x.firma.kod, firmaId: x.firma.id })));
  return {
    bordroDurum: tek ? l[0]!.veri.bordroDurum : `${l.length} firmanın ${kilitli} tanesi kilitli`,
    sutunlar,
    satirlar,
    subeOzeti: tek ? l[0]!.veri.subeOzeti : grupBirlestir(l.flatMap((x) => x.veri.subeOzeti)),
    bankaOzeti: tek ? l[0]!.veri.bankaOzeti : grupBirlestir(l.flatMap((x) => x.veri.bankaOzeti)),
    toplamKisi: topla(l, (x) => x.veri.toplamKisi),
    toplamBordroNetKurus: topla(l, (x) => x.veri.toplamBordroNetKurus),
    toplamOdemeKurus: topla(l, (x) => x.veri.toplamOdemeKurus),
    toplamKalanNetKurus: topla(l, (x) => x.veri.toplamKalanNetKurus),
    bankaEksikKisi: topla(l, (x) => x.veri.bankaEksikKisi),
    bankaEksikKurus: topla(l, (x) => x.veri.bankaEksikKurus),
    tamBlokeKisi: topla(l, (x) => x.veri.tamBlokeKisi),
    kismiBlokeKisi: topla(l, (x) => x.veri.kismiBlokeKisi),
    arabuluculukHaricKisi: topla(l, (x) => x.veri.arabuluculukHaricKisi),
    uyarilar: l.flatMap((x) => x.veri.uyarilar.map((u) => (tek ? u : `${x.firma.kod}: ${u}`))),
  };
}

const satirYeri = (s: Satir) => ({ sgk: s.subeAdi, kadro: s.lokasyonAdi });

export default function MaasListesi() {
  const panel = useSagPanel("maas-listesi", "ozet", false, true);
  const [odak, setOdak] = useState<number | null>(null);
  const saltOkunur = useSaltOkunur();
  const finansYaz = !saltOkunur && islemIzni("finans.yaz");
  const ibanGorur = islemIzni("alan.iban");
  const bankaDuzenle = !saltOkunur && islemIzni("alan.iban.degistir") && islemIzni("personel.yaz");
  const { gosterim, firma, firmalar, git, personelAc } = useCalisma();
  const hedefler = useHedefFirmalar();
  const istekNo = useRef(0);

  const [donem, setDonem] = useState(ilkDonem);
  const [veri, setVeri] = useState<Veri | null>(null);
  const [odemeKodlari, setOdemeKodlari] = useState<OdemeKoduSatiri[]>([]);
  const [sekme, setSekme] = useState("liste");
  const [bankaFiltre, setBankaFiltre] = useState<string | null>(null);
  const [subeFiltre, setSubeFiltre] = useState<string | null>(null);
  const [durumFiltre, setDurumFiltre] = useState<BankaFiltresi>("TUMU");
  const [sadeceHazirExcel, setSadeceHazirExcel] = useState(false);
  const [ara, setAra] = useState("");
  const [odemeEkleAcik, setOdemeEkleAcik] = useState(false);
  const [duzeltilecek, setDuzeltilecek] = useState<MaasOdemeSatiri | null>(null);
  const [silinecekSutun, setSilinecekSutun] = useState<Sutun | null>(null);
  const [mesgulId, setMesgulId] = useState<number | null>(null);

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    const no = ++istekNo.current;
    const [l, kodlar] = await Promise.all([
      firmalardan(hedefler, (f) => window.api["maasOdeme:donem"](f, donem.yil, donem.ay)),
      window.api["odemeKodu:liste"](),
    ]);
    if (no === istekNo.current) {
      setVeri(birlestir(l));
      setOdemeKodlari(kodlar);
    }
  }, [hedefler, donem]);

  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);
  useVeriTazele(yukle);

  const ayDegistir = (delta: number) => {
    setDonem((d) => {
      const m = d.yil * 12 + d.ay - 1 + delta;
      return { yil: Math.floor(m / 12), ay: (m % 12) + 1 };
    });
  };

  const blokeUygula = useCallback(async (sutunId: number, personelIdler: number[], bloke: MaasOdemeBloke) => {
    if (!finansYaz) return;
    try {
      const r = await window.api["maasOdeme:bloke"]({ sutunId, personelIdler, bloke });
      const etiket = bloke === "TAM" ? "Tam Bloke" : bloke === "KISMI" ? "Kısmi Bloke" : "Bloke kaldırıldı";
      toast.success(`${r.guncellenen} kayıt: ${etiket}`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [finansYaz, yukle]);

  const sutunKilitle = async (st: Sutun) => {
    if (!finansYaz) return;
    setMesgulId(st.id);
    try {
      const r = await window.api["maasOdeme:kilitle"](st.id);
      const uyari = r.bankaEksikKisi > 0 ? ` (${r.bankaEksikKisi} kişinin banka hesap bilgileri eksik)` : "";
      toast.success(`"${st.baslik}" kilitlendi — ${r.kilitliKisi} kişi, ${kurusTl(r.toplamKurus)} TL${uyari}`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgulId(null);
    }
  };

  const sutunKilidiAc = async (st: Sutun) => {
    if (!finansYaz) return;
    setMesgulId(st.id);
    try {
      await window.api["maasOdeme:kilidiAc"](st.id);
      toast.success(`"${st.baslik}" kilidi açıldı`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgulId(null);
    }
  };

  const finansaGonder = async (st: Sutun) => {
    if (!finansYaz) return;
    setMesgulId(st.id);
    try {
      const r = await window.api["maasOdeme:finansaGonder"](st.id);
      toast.success(`Finans'a tek kalem gönderildi: ${kurusTl(r.tutarKurus)} TL (${r.kisiSayisi} kişi)`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgulId(null);
    }
  };

  const sutunSilOnayla = async () => {
    if (!silinecekSutun || !finansYaz) return;
    try {
      await window.api["maasOdeme:sutunSil"](silinecekSutun.id);
      toast.success(`"${silinecekSutun.baslik}" sütunu silindi`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setSilinecekSutun(null);
    }
  };

  const excelIndir = async (ozel?: { sutun?: Sutun; banka?: string | null; sube?: string | null }) => {
    if (!hedefler.length) return;
    try {
      let kayit = 0;
      const targetFirmalar = ozel?.sutun ? hedefler.filter((f) => f.id === ozel.sutun!.firmaId) : hedefler;
      for (const f of targetFirmalar) {
        if (!firma && !(veri?.satirlar ?? []).some((s) => {
          if (s.firmaId !== f.id) return false;
          if (ozel?.sube && s.subeAdi !== ozel.sube) return false;
          if (ozel?.banka && (s.bankaAdi ?? "(Banka Girilmemiş)") !== ozel.banka) return false;
          return true;
        })) continue;
        const yol = await window.api["maasOdeme:excel"](f.id, donem.yil, donem.ay, {
          sutunId: ozel?.sutun?.id ?? null,
          banka: ozel?.banka !== undefined ? ozel.banka : bankaFiltre,
          sube: ozel?.sube !== undefined ? ozel.sube : subeFiltre,
          sadeceHazir: sadeceHazirExcel,
          personelIdler: !ozel && seciliYerler.length
            ? veri!.satirlar.filter((s) => gecer(satirYeri(s)) && (firma || s.firmaId === f.id)).map((s) => s.personelId)
            : undefined,
        });
        if (yol) kayit++;
      }
      if (kayit) toast.success(kayit > 1 ? `${kayit} firma için Excel kaydedildi` : "Excel olarak kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const { gecer, secili: seciliYerler, secici } = useYerSuzgeci(useMemo(() => (veri?.satirlar ?? []).map(satirYeri), [veri]), "w-52");

  const suzulenSatirlar = useMemo(() => {
    const liste = veri?.satirlar ?? [];
    return liste.filter((s) => {
      if (bankaFiltre && (s.bankaAdi ?? "(Banka Girilmemiş)") !== bankaFiltre) return false;
      if (subeFiltre && s.subeAdi !== subeFiltre) return false;
      if (!gecer(satirYeri(s))) return false;
      if (durumFiltre === "HAZIR") return s.bankaDurum === "HAZIR" || s.bankaDurum === "HAZIR_IBAN";
      if (durumFiltre === "SORUNLU") return s.bankaDurum === "EKSIK" || s.bankaDurum === "HATALI";
      if (durumFiltre === "ARABULUCULUK") return s.arabuluculuk;
      if (durumFiltre === "TAM_BLOKE") return Object.values(s.hucreler).some((h) => h.etkinBloke === "TAM" || h.etkinBloke === "TAM_DEVAM");
      if (durumFiltre === "KISMI_BLOKE") return Object.values(s.hucreler).some((h) => h.etkinBloke === "KISMI");
      return true;
    });
  }, [veri, bankaFiltre, subeFiltre, durumFiltre, gecer]);

  const ilkIslemKodu = (s: Satir): string => {
    for (const st of veri?.sutunlar ?? []) {
      const kod = s.hucreler[st.id]?.islemKodu;
      if (kod) return kod;
    }
    return "";
  };

  const sutunlar = veri?.sutunlar ?? [];

  const kolonlar = useMemo<ColDef<Satir>[]>(() => {
    const dinamik: ColDef<Satir>[] = sutunlar.map((st) => ({
      colId: `odeme:${st.id}`,
      headerName: !firma ? `${st.firmaKod} · ${st.baslik}` : st.baslik,
      headerTooltip: `${st.baslik} [${st.odemeKodu}] · ${st.kaynak === "KOK_MAAS" ? "Kök Maaş" : "Bordro Rakamı"}${st.kilitli ? " · KİLİTLİ" : " · Sağ tık: Tam/Kısmi Bloke"}`,
      width: 146,
      ...SAYI_KOLONU,
      valueGetter: (p) => {
        if (!p.data) return null;
        return p.data.hucreler[st.id]?.tutarKurus ?? null;
      },
      cellRenderer: (p: { data: Satir }) => {
        const h = p.data.hucreler[st.id];
        if (!h) return <span className="text-[11px] text-muted-foreground">—</span>;
        if (h.etkinBloke === "TAM") {
          return (
            <span title={`${h.islemKodu ?? ""} · Tam Bloke (sonraki sütunlar dahil 0)`} className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">
              TAM BLOKE
            </span>
          );
        }
        if (h.etkinBloke === "TAM_DEVAM") {
          return (
            <span title={`${h.islemKodu ?? ""} · Önceki sütundan Tam Bloke`} className="rounded border border-red-300 px-1.5 py-0.5 text-[10px] font-medium text-red-700 dark:border-red-900 dark:text-red-400">
              TAM (DEVAM)
            </span>
          );
        }
        if (h.etkinBloke === "KISMI") {
          return (
            <span title={`${h.islemKodu ?? ""} · ${h.blokeNedeni || "Kısmi Bloke (sonraki sütuna devreder)"}`} className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              KISMI{h.otomatikBloke ? " (oto)" : ""}
            </span>
          );
        }
        return (
          <span title={h.islemKodu ?? undefined} className={cn("tabular", st.kilitli && "font-semibold", h.tutarKurus === 0 && "text-muted-foreground")}>
            {kurusTl(h.tutarKurus)}
          </span>
        );
      },
    }));

    return [
      ...(firma ? [] : [{ headerName: "Firma", field: "firmaKod" as const, width: 80, pinned: "left" as const, ...LISTE_SUZGEC }]),
      { headerName: "SGK Şubesi", field: "subeAdi", width: 145, pinned: "left", ...LISTE_SUZGEC },
      { headerName: "Sicil", field: "sicilNo", width: 78, ...ORTA_KOLON, valueFormatter: (p) => String(p.value || "—") },
      {
        headerName: "Ad Soyad", field: "adSoyad", width: 190, pinned: "left",
        cellRenderer: (p: { data: Satir }) => (
          <div className="flex items-center gap-1.5 truncate">
            <span className="truncate">{p.data.adSoyad}</span>
            {p.data.istenCikis && (
              <span className={cn(
                "shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold",
                p.data.nakilMi ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
              )}>
                {p.data.nakilMi ? "Nakil" : "Çıkış"}
              </span>
            )}
            {p.data.arabuluculuk && (
              <span className="shrink-0 rounded bg-purple-100 px-1 py-0.5 text-[9px] font-semibold text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                Arb.
              </span>
            )}
          </div>
        ),
      },
      ...(sutunlar.length > 0 ? [{
        colId: "islemKodu", headerName: "İşlem Kodu", width: 162,
        cellClass: "font-mono text-[11px]",
        valueGetter: (p: { data?: Satir }) => (p.data ? ilkIslemKodu(p.data) : ""),
        getQuickFilterText: (p: { data?: Satir }) =>
          p.data ? Object.values(p.data.hucreler).map((h) => h.islemKodu ?? "").filter(Boolean).join(" ") : "",
      }] : []),
      ...(ibanGorur ? [
        { headerName: "Banka", field: "bankaAdi" as const, width: 120, ...LISTE_SUZGEC, valueFormatter: (p: { value: unknown }) => String(p.value || "—") },
        { headerName: "Şube Kodu", field: "bankaSubeKodu" as const, width: 96, cellClass: "font-mono text-xs", valueFormatter: (p: { value: unknown }) => String(p.value || "—") },
        { headerName: "Hesap No", field: "bankaHesapNo" as const, width: 124, cellClass: "font-mono text-xs", valueFormatter: (p: { value: unknown }) => String(p.value || "—") },
        {
          headerName: "IBAN (Alternatif)", field: "etkinIban" as const, width: 218,
          cellRenderer: (p: { data: Satir }) => {
            const s = p.data;
            if (!s.etkinIban && !s.iban) return <span className="text-[11px] text-muted-foreground">—</span>;
            const goster = s.etkinIban ?? s.iban!;
            return (
              <div className="flex items-center gap-1">
                <span className={cn("font-mono text-[11px]", s.bankaDurum === "HATALI" && "font-semibold text-red-700 dark:text-red-400")}>
                  {ibanBicimle(goster)}
                </span>
                {s.ibanUretildi && <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[9px] text-muted-foreground">üret.</span>}
              </div>
            );
          },
        },
      ] : []),
      {
        headerName: "Banka Durumu", field: "bankaDurum", width: 190, ...LISTE_SUZGEC,
        valueFormatter: (p) => BANKA_DURUM_BILGI[p.value as BankaHesapDurumu]?.etiket ?? String(p.value),
        cellRenderer: (p: { data: Satir }) => {
          const b = BANKA_DURUM_BILGI[p.data.bankaDurum];
          return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", b.sinif)}>{b.etiket}</span>;
        },
      },
      { headerName: "Kök Maaş", field: "kokMaasNetKurus", width: 112, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value as number) },
      { headerName: "Bordro Net", field: "bordroNetKurus", width: 116, ...SAYI_KOLONU, cellClass: "font-medium", valueFormatter: (p) => kurusTl(p.value as number) },
      { headerName:'Dönem blokesi',field:'donemBlokesi',width:135,valueFormatter:p=>p.value?'Tam bloke':'Yok' },
      { headerName:'Net tazminat',colId:'tazminatMutabakat',width:130,...SAYI_KOLONU,valueGetter:p=>p.data?.mutabakat?.tazminatKurus??0,valueFormatter:p=>kurusTl(p.value) },
      { headerName:'Ek mahsup',colId:'ekMahsup',width:120,...SAYI_KOLONU,valueGetter:p=>p.data?.mutabakat?.ekMahsupKurus??0,valueFormatter:p=>kurusTl(p.value) },
      { headerName:'Gerçekleşen ödeme',colId:'gerceklesen',width:155,...SAYI_KOLONU,valueGetter:p=>p.data?.mutabakat?.gerceklesenKurus??0,valueFormatter:p=>kurusTl(p.value) },
      { headerName:'Tahakkuk / ödeme farkı',colId:'mutabakatFarki',width:175,...SAYI_KOLONU,valueGetter:p=>p.data?.mutabakat?.farkKurus??null,valueFormatter:p=>p.value===null?'Eşleme yok':kurusTl(p.value),cellClassRules:{'text-destructive font-semibold':p=>p.value!==null&&p.value!==0,'text-emerald-700 font-semibold':p=>p.value===0} },
      ...dinamik,
      ...(sutunlar.length > 0 ? [
        { headerName: "Planlanan ödeme", field: "toplamOdemeKurus" as const, width: 135, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p: { value: unknown }) => kurusTl(p.value as number) },
        { headerName: "Kalan Net", field: "kalanNetKurus" as const, width: 116, ...SAYI_KOLONU, cellClass: "font-medium", valueFormatter: (p: { value: unknown }) => kurusTl(p.value as number) },
      ] : []),
      ...(bankaDuzenle ? [{
        headerName: "", width: 48, ...ISLEM_KOLONU,
        cellRenderer: (p: { data: Satir }) => (
          <Button size="icon" variant="ghost" className="size-7" title="Banka hesap bilgilerini düzenle" onClick={() => setDuzeltilecek(p.data)}>
            <Pencil className="size-3.5" />
          </Button>
        ),
      }] : []),
    ];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, sutunlar, bankaDuzenle, ibanGorur]);

  const secimAyari = useMemo<RowSelectionOptions<Satir>>(() => ({
    mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false,
  }), []);

  if (!firmalar.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
        <Building2 className="size-8" />
        <p>Maaş ödeme listesi için önce bir firma ekleyin.</p>
        <Button variant="outline" size="sm" onClick={() => git("firmalar")}>Firmalara git</Button>
      </div>
    );
  }

  const odakSatir = odak !== null ? (veri?.satirlar ?? []).find((s) => s.personelId === odak) : undefined;
  const kilitliSutunSayisi = sutunlar.filter((s) => s.kilitli).length;
  const finansGonderilenSayisi = sutunlar.filter((s) => s.finansOdemeId != null).length;

  const icerik = (
    <div className="flex h-full min-h-0 flex-col gap-3 p-6">
      {/* Üst Başlık ve Kontroller */}
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Maaş Ödeme Listesi</h1>
          <p className="text-xs text-muted-foreground">
            {firma?.kod ?? "Tüm firmalar"} · {AYLAR[donem.ay - 1]} {donem.yil}
            {veri ? ` · Bordro: ${veri.bordroDurum}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-md border px-1 py-0.5">
          <Button size="icon" variant="ghost" className="size-7" onClick={() => ayDegistir(-1)}><ChevronLeft className="size-4" /></Button>
          <span className="min-w-28 text-center text-xs font-medium">{AYLAR[donem.ay - 1]} {donem.yil}</span>
          <Button size="icon" variant="ghost" className="size-7" onClick={() => ayDegistir(1)}><ChevronRight className="size-4" /></Button>
        </div>

        <div className="flex-1" />

        <Button size="sm" variant="outline" onClick={() => {
          try { sessionStorage.setItem("parametreler.sekme", "odemeKodlari"); } catch { /* yok */ }
          git("parametreler");
        }}>
          <Settings2 className="size-3.5" /> Ödeme Kodları
        </Button>

        {finansYaz && (
          <Button size="sm" onClick={() => setOdemeEkleAcik(true)}>
            <Plus className="size-3.5" /> Ödeme Ekle
          </Button>
        )}

        <Button size="sm" variant="outline" onClick={() => void excelIndir()}>
          <FileSpreadsheet className="size-3.5" /> Banka Excel&apos;i
        </Button>
      </div>

      {/* Ödeme Sütunları Şeridi */}
      {sutunlar.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {sutunlar.map((st) => (
            <div
              key={st.id}
              className={cn(
                "flex min-w-64 flex-col gap-1.5 rounded-lg border bg-card p-2.5 text-xs",
                st.kilitli && "border-emerald-300 bg-emerald-50/30 dark:border-emerald-900 dark:bg-emerald-950/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  {st.kilitli ? <Lock className="size-3.5 text-emerald-600" /> : <Unlock className="size-3.5 text-muted-foreground" />}
                  <span>{!firma ? `${st.firmaKod} · ` : ""}{st.baslik}</span>
                </div>
                <Badge variant="outline" className="font-mono text-[10px]">{st.odemeKodu}</Badge>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{st.kaynak === "KOK_MAAS" ? "Kök Maaş" : "Bordro Rakamı"} · {st.odenecekKisi} kişi</span>
                <span className="font-semibold tabular text-foreground">{kurusTl(st.toplamKurus)} TL</span>
              </div>
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                {st.kilitli ? (
                  <>
                    {finansYaz && (
                      <Button
                        size="xs"
                        variant={st.finansOdemeId ? "secondary" : "default"}
                        disabled={mesgulId === st.id}
                        onClick={() => void finansaGonder(st)}
                      >
                        <Send className="size-3" /> {st.finansOdemeId ? "Finans Güncelle" : "Finans'a Gönder"}
                      </Button>
                    )}
                    {finansYaz && (
                      <Button size="xs" variant="outline" disabled={mesgulId === st.id} onClick={() => void sutunKilidiAc(st)}>
                        <LockOpen className="size-3" /> Kilidi Aç
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    {finansYaz && (
                      <Button size="xs" variant="outline" disabled={mesgulId === st.id} onClick={() => void sutunKilitle(st)}>
                        <Lock className="size-3" /> Kilitle
                      </Button>
                    )}
                    {finansYaz && (
                      <Button size="xs" variant="ghost" disabled title="Finans'a göndermek için önce sütunu kilitleyin">
                        <Send className="size-3" /> Finans
                      </Button>
                    )}
                    {finansYaz && (
                      <Button size="icon" variant="ghost" className="size-6 text-destructive" title="Sütunu sil" onClick={() => setSilinecekSutun(st)}>
                        <Trash2 className="size-3" />
                      </Button>
                    )}
                  </>
                )}
                <Button size="icon" variant="ghost" className="ml-auto size-6" title="Bu sütunun Excel dosyasını indir" onClick={() => void excelIndir({ sutun: st })}>
                  <FileSpreadsheet className="size-3" />
                </Button>
              </div>
              {st.finansOdemeId && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  onClick={() => git("finans")}
                >
                  Finans&apos;ta tek kalem ({st.finansDurum ?? "PLANLANDI"}) <ArrowRight className="size-2.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* KPI Kartları */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Toplam Bordro Net</div>
          <div className="mt-1 text-base font-semibold tabular">{kurusTl(veri?.toplamBordroNetKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">{veri?.toplamKisi ?? 0} kişi</div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Planlanan Ödeme</div>
          <div className="mt-1 text-base font-semibold tabular text-emerald-700 dark:text-emerald-400">{kurusTl(veri?.toplamOdemeKurus ?? 0)} TL</div>
          <div className="text-[10px] text-muted-foreground">Kalan net: {kurusTl(veri?.toplamKalanNetKurus ?? 0)} TL</div>
        </div>
        <div className={cn("rounded-lg border p-3", (veri?.bankaEksikKisi ?? 0) > 0 ? "border-red-300 bg-red-50/50 dark:border-red-900 dark:bg-red-950/30" : "bg-card")}>
          <div className="text-[11px] text-red-700 dark:text-red-400">Banka Hesap Bilgileri Eksik</div>
          <div className="mt-1 text-base font-semibold tabular text-red-700 dark:text-red-400">{veri?.bankaEksikKisi ?? 0} kişi</div>
          <div className="text-[10px] text-muted-foreground">{kurusTl(veri?.bankaEksikKurus ?? 0)} TL</div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Blokeli / Hariç</div>
          <div className="mt-1 text-xs font-medium">
            Tam Bloke: <span className="font-semibold tabular text-red-700 dark:text-red-400">{veri?.tamBlokeKisi ?? 0}</span>
          </div>
          <div className="text-xs font-medium">
            Kısmi Bloke: <span className="font-semibold tabular text-amber-700 dark:text-amber-400">{veri?.kismiBlokeKisi ?? 0}</span>
            {(veri?.arabuluculukHaricKisi ?? 0) > 0 && (
              <span className="ml-2 text-purple-700 dark:text-purple-400">· Arb: {veri!.arabuluculukHaricKisi}</span>
            )}
          </div>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="text-[11px] text-muted-foreground">Sütun / Finans Durumu</div>
          <div className="mt-1 text-xs font-medium">
            Kilitli sütun: <span className="font-semibold tabular">{kilitliSutunSayisi} / {sutunlar.length}</span>
          </div>
          <div className="text-xs font-medium">
            Finans&apos;a giden: <span className="font-semibold tabular">{finansGonderilenSayisi}</span>
          </div>
        </div>
      </div>

      {/* Filtre Çubuğu */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-44">
          <Secim
            deger={subeFiltre}
            degisti={setSubeFiltre}
            bos="Tüm SGK şubeleri"
            secenekler={(veri?.subeOzeti ?? []).map((s) => ({ deger: s.ad, etiket: `${s.ad} (${s.kisiSayisi})` }))}
          />
        </div>
        <div className="w-44">
          <Secim
            deger={bankaFiltre}
            degisti={setBankaFiltre}
            bos="Tüm bankalar"
            secenekler={(veri?.bankaOzeti ?? []).map((b) => ({ deger: b.ad, etiket: `${b.ad} (${b.kisiSayisi})` }))}
          />
        </div>
        {gosterim === "kadro" && secici}
        <div className="w-52">
          <Secim
            deger={durumFiltre}
            degisti={(v) => setDurumFiltre((v ?? "TUMU") as BankaFiltresi)}
            secenekler={[
              { deger: "TUMU", etiket: "Tüm personel" },
              { deger: "HAZIR", etiket: "Banka bilgisi hazır" },
              { deger: "SORUNLU", etiket: "Banka hesap bilgileri eksik/hatalı" },
              { deger: "TAM_BLOKE", etiket: "Tam blokeli" },
              { deger: "KISMI_BLOKE", etiket: "Kısmi blokeli" },
              { deger: "ARABULUCULUK", etiket: "Arabuluculukta (ödeme dışı)" },
            ]}
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs">
          <Checkbox checked={sadeceHazirExcel} onCheckedChange={(v) => setSadeceHazirExcel(v === true)} />
          Excel&apos;e yalnız banka bilgisi hazır olanlar
        </label>
        <div className="flex-1" />
        <AramaIkonu yerTutucu="Ad, sicil, FNS kodu, şube, hesap ara…" deger={ara} degisti={setAra} />
      </div>

      {/* Uyarı Şeridi */}
      {(veri?.uyarilar.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>{veri!.uyarilar.join(" · ")}</span>
        </div>
      )}

      {/* Sekmeler */}
      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2">
          <TabsList className="w-fit">
            <TabsTrigger value="liste">Ödeme Listesi ({suzulenSatirlar.length})</TabsTrigger>
            <TabsTrigger value="sube">SGK Şube Dağılımı ({veri?.subeOzeti.length ?? 0})</TabsTrigger>
            <TabsTrigger value="banka">Banka Dağılımı ({veri?.bankaOzeti.length ?? 0})</TabsTrigger>
          </TabsList>
          <div className="text-xs text-muted-foreground">
            {sutunlar.length > 0 && "İpucu: Ödeme sütununda sağ tıklayarak Tam Bloke / Kısmi Bloke verebilirsiniz."}
          </div>
        </div>

        <TabsContent value="liste" className="flex min-h-0 flex-1 flex-col">
          <VeriTablosu<Satir>
            baslik={`Maaş Ödeme Listesi — ${AYLAR[donem.ay - 1]} ${donem.yil}`}
            altBaslik={firma?.kod ?? "Tüm firmalar"}
            arama={ara}
            aramaDegisti={setAra}
            aramaGizle
            rowData={suzulenSatirlar}
            columnDefs={kolonlar}
            rowSelection={secimAyari}
            defaultColDef={{ sortable: true, resizable: true }}
            getRowId={(p) => `${p.data.firmaId}-${p.data.personelId}`}
            onCellClicked={(e) => { if (e.data && !e.node.rowPinned) { setOdak(e.data.personelId); panel.satirdan(); } }}
            overlayNoRowsTemplate="Bu dönem için bordro satırı yok"
            satirMenusu={({ satir, seciliSatirlar, colId }) => {
              const ogeler = [];
              if(finansYaz) ogeler.push({etiket:satir.donemBlokesi?'Dönem maaş blokesini kaldır':'Dönem maaşını bloke et',ikon:Ban,onClick:async()=>{
                try {await window.api['maasOdeme:donemBloke'](satir.firmaId,donem.yil,donem.ay,satir.personelId,!satir.donemBlokesi);await yukle();toast.success('Dönem blokesi güncellendi');}catch(e){toast.error(hataMesaji(e));}
              }});
              if (colId.startsWith("odeme:")) {
                const sutunId = Number(colId.slice(6));
                const st = sutunlar.find((x) => x.id === sutunId);
                if (st) {
                  if (st.firmaId !== satir.firmaId) {
                    ogeler.push({ etiket: "Bu sütun başka firmaya ait", ikon: Lock, devreDisi: true });
                  } else {
                    const ayniFirma = seciliSatirlar.filter((x) => x.firmaId === st.firmaId);
                    const hedeflerId = (ayniFirma.length > 0 && ayniFirma.some((x) => x.personelId === satir.personelId) ? ayniFirma : [satir]).map((x) => x.personelId);
                    const hucre = satir.hucreler[sutunId];
                    const topluEtiket = hedeflerId.length > 1 ? ` (${hedeflerId.length} kişi)` : "";
                    if (st.kilitli) {
                      ogeler.push({ etiket: "Sütun kilitli — bloke değiştirilemez", ikon: Lock, devreDisi: true });
                    } else if (finansYaz) {
                      ogeler.push({ etiket: `Tam Bloke${topluEtiket}`, ikon: Ban, tehlikeli: true, onClick: () => blokeUygula(sutunId, hedeflerId, "TAM") });
                      ogeler.push({ etiket: `Kısmi Bloke${topluEtiket}`, ikon: Clock3, onClick: () => blokeUygula(sutunId, hedeflerId, "KISMI") });
                      if (hucre && hucre.bloke !== "YOK") {
                        ogeler.push({ etiket: `Blokeyi Kaldır${topluEtiket}`, ikon: Unlock, onClick: () => blokeUygula(sutunId, hedeflerId, "YOK") });
                      }
                    }
                    if (hucre?.islemKodu) {
                      ogeler.push({
                        etiket: `İşlem kodunu kopyala (${hucre.islemKodu})`,
                        ikon: Copy,
                        onClick: async () => {
                          try {
                            await navigator.clipboard.writeText(hucre.islemKodu!);
                            toast.success("İşlem kodu kopyalandı");
                          } catch {
                            toast.error("İşlem kodu panoya kopyalanamadı");
                          }
                        },
                      });
                    }
                  }
                  ogeler.push({ tur: "ayrac" as const });
                }
              }
              if (bankaDuzenle) {
                ogeler.push({ etiket: "Banka hesap bilgilerini düzenle", ikon: Pencil, onClick: () => setDuzeltilecek(satir) });
              }
              const ilkKod = ilkIslemKodu(satir);
              if (!colId.startsWith("odeme:") && ilkKod) {
                ogeler.push({
                  etiket: `İşlem kodunu kopyala (${ilkKod})`,
                  ikon: Copy,
                  onClick: async () => {
                    try {
                      await navigator.clipboard.writeText(ilkKod);
                      toast.success("İşlem kodu kopyalandı");
                    } catch {
                      toast.error("İşlem kodu panoya kopyalanamadı");
                    }
                  },
                });
              }
              ogeler.push({ etiket: "Personel kartını aç", ikon: User, onClick: () => personelAc(satir.personelId) });
              return ogeler;
            }}
          />
        </TabsContent>

        <TabsContent value="sube" className="flex min-h-0 flex-1 flex-col">
          <TabloKapsayici baslik="SGK Şube Dağılımı" satirSayisi={(veri?.subeOzeti ?? []).length} sinif="min-h-0 flex-1">
            <table className="tablo">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>SGK Şubesi</th>
                  <th className="sag">Kişi</th>
                  <th className="sag">Hazır</th>
                  <th className="sag">Eksik/Hatalı</th>
                  <th className="sag">Bordro Net</th>
                  <th className="sag">Planlanan Ödeme</th>
                  <th className="sag">Kalan Net</th>
                  <th className="sag">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {(veri?.subeOzeti ?? []).map((s) => (
                  <tr key={s.ad}>
                    <td className="font-medium">{s.ad}</td>
                    <td className="sag">{s.kisiSayisi}</td>
                    <td className="sag text-emerald-700 dark:text-emerald-400">{s.hazirSayisi}</td>
                    <td className={cn("sag", s.sorunluSayisi > 0 && "font-semibold text-red-700 dark:text-red-400")}>{s.sorunluSayisi}</td>
                    <td className="sag">{kurusTl(s.bordroNetKurus)} TL</td>
                    <td className="sag font-semibold">{kurusTl(s.toplamOdemeKurus)} TL</td>
                    <td className="sag">{kurusTl(s.kalanNetKurus)} TL</td>
                    <td className="sag">
                      <div className="inline-flex items-center gap-1">
                        <Button size="xs" variant="outline" onClick={() => { setSubeFiltre(s.ad); setSekme("liste"); }}>Listede Süz</Button>
                        <Button size="xs" variant="ghost" onClick={() => void excelIndir({ sube: s.ad, banka: null })}><FileSpreadsheet className="size-3.5" /> Excel</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabloKapsayici>
        </TabsContent>

        <TabsContent value="banka" className="flex min-h-0 flex-1 flex-col">
          <TabloKapsayici baslik="Banka Dağılımı" satirSayisi={(veri?.bankaOzeti ?? []).length} sinif="min-h-0 flex-1">
            <table className="tablo">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Banka</th>
                  <th className="sag">Kişi</th>
                  <th className="sag">Hazır</th>
                  <th className="sag">Eksik/Hatalı</th>
                  <th className="sag">Bordro Net</th>
                  <th className="sag">Planlanan Ödeme</th>
                  <th className="sag">Kalan Net</th>
                  <th className="sag">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {(veri?.bankaOzeti ?? []).map((b) => (
                  <tr key={b.ad}>
                    <td className="font-medium">{b.ad}</td>
                    <td className="sag">{b.kisiSayisi}</td>
                    <td className="sag text-emerald-700 dark:text-emerald-400">{b.hazirSayisi}</td>
                    <td className={cn("sag", b.sorunluSayisi > 0 && "font-semibold text-red-700 dark:text-red-400")}>{b.sorunluSayisi}</td>
                    <td className="sag">{kurusTl(b.bordroNetKurus)} TL</td>
                    <td className="sag font-semibold">{kurusTl(b.toplamOdemeKurus)} TL</td>
                    <td className="sag">{kurusTl(b.kalanNetKurus)} TL</td>
                    <td className="sag">
                      <div className="inline-flex items-center gap-1">
                        <Button size="xs" variant="outline" onClick={() => { setBankaFiltre(b.ad); setSekme("liste"); }}>Listede Süz</Button>
                        <Button size="xs" variant="ghost" onClick={() => void excelIndir({ banka: b.ad, sube: null })}><FileSpreadsheet className="size-3.5" /> Excel</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabloKapsayici>
        </TabsContent>
      </Tabs>

      {odemeEkleAcik && (
        <OdemeEkleModal
          hedefler={hedefler}
          yil={donem.yil}
          ay={donem.ay}
          odemeKodlari={odemeKodlari}
          sutunluFirmalar={new Set(sutunlar.map((s) => s.firmaId))}
          bordroluFirmalar={new Set((veri?.satirlar ?? []).map((s) => s.firmaId))}
          kapat={() => setOdemeEkleAcik(false)}
          eklendi={yukle}
        />
      )}

      {duzeltilecek && (
        <BankaBilgiModal
          satir={duzeltilecek}
          kapat={() => setDuzeltilecek(null)}
          kaydedildi={yukle}
        />
      )}

      {silinecekSutun && (
        <Onay
          acik
          baslik={`"${silinecekSutun.baslik}" sütununu sil`}
          aciklama={`Bu sütun ve bağlı ${silinecekSutun.odenecekKisi} ödeme kaydı silinecek. Devam edilsin mi?`}
          onayMetni="Sil"
          yikici
          kapat={() => setSilinecekSutun(null)}
          onayla={sutunSilOnayla}
        />
      )}
    </div>
  );

  return (
    <PanelKabuk
      panel={panel}
      className="h-full"
      genislik={350}
      baglam={odakSatir ? <b>{odakSatir.adSoyad}</b> : <span className="text-muted-foreground">{AYLAR[donem.ay - 1]} {donem.yil}</span>}
      sekmeler={[{
        id: "ozet",
        ikon: Banknote,
        ad: "Ödeme özeti",
        icerik: odakSatir ? <MaasOdemePanel s={odakSatir} sutunlar={sutunlar} /> : <PBos>Tablodan bir kişi seçin.</PBos>,
      }]}
    >
      {icerik}
    </PanelKabuk>
  );
}

function MaasOdemePanel({ s, sutunlar }: { s: Satir; sutunlar: readonly Sutun[] }) {
  const b = BANKA_DURUM_BILGI[s.bankaDurum];
  const k = (x: number) => tl((x / 100).toFixed(2));
  const ilgiliSutunlar = sutunlar.filter((st) => st.firmaId === s.firmaId);
  return (
    <>
      <span className={cn("w-fit rounded-full px-2 py-0.5 text-[11px] font-medium", b.sinif)}>{b.etiket}</span>
      {(s.bankaDurum === "EKSIK" || s.bankaDurum === "HATALI" || s.arabuluculuk) && <PUyari>{s.bankaNotu}</PUyari>}
      <PSatir a="SGK Şubesi" b={s.subeAdi || "—"} />
      <PSatir a="Lokasyon" b={s.lokasyonAdi || "—"} />
      <PSatir a="Sicil" b={s.sicilNo || "—"} />
      {s.istenCikis && <PSatir a="İşten çıkış" b={`${trTarih(s.istenCikis)}${s.nakilMi ? " (Nakil)" : ""}`} />}
      <PBaslik>Tutar Özeti</PBaslik>
      <PSatir a="Kök Maaş" b={k(s.kokMaasNetKurus)} />
      <PSatir a="Ek Ödeme (net)" b={k(s.ekOdemeNetKurus)} />
      <PSatir a="Bordro Net" b={k(s.bordroNetKurus)} kalin />
      <PSatir a="Toplam Ödeme" b={k(s.toplamOdemeKurus)} />
      <PSatir a="Kalan Net" b={k(s.kalanNetKurus)} kalin />
      <PBaslik>Ödeme Sütunları</PBaslik>
      {ilgiliSutunlar.length === 0 ? (
        <PBos>Henüz ödeme sütunu eklenmedi.</PBos>
      ) : (
        ilgiliSutunlar.map((st) => {
          const h = s.hucreler[st.id];
          const durum = h?.etkinBloke === "TAM" ? "Tam Bloke" : h?.etkinBloke === "TAM_DEVAM" ? "Tam Bloke (devam)" : h?.etkinBloke === "KISMI" ? "Kısmi Bloke" : k(h?.tutarKurus ?? 0);
          return (
            <div key={st.id} className="space-y-0.5 border-b pb-1.5 last:border-0">
              <PSatir a={`${st.baslik} [${st.odemeKodu}]`} b={durum} ton={h?.etkinBloke && h.etkinBloke !== "YOK" ? "eksi" : undefined} />
              {h?.islemKodu && <div className="font-mono text-[10px] text-muted-foreground">{h.islemKodu}</div>}
            </div>
          );
        })
      )}
      <PBaslik>Banka Bilgileri</PBaslik>
      <PSatir a="Banka" b={s.bankaAdi || "—"} />
      <PSatir a="Şube Kodu" b={s.bankaSubeKodu || "—"} />
      <PSatir a="Hesap No" b={s.bankaHesapNo || "—"} />
      <PSatir a="IBAN" b={s.iban ? "Kayıtlı" : s.ibanUretildi ? "Otomatik üretildi" : "Yok"} />
    </>
  );
}

/**
 * Norm Kadro (dönemli ve kapsamlı yönetim ekranı):
 * - 7 KPI kartı, dönem seçici, önceki aydan kopyalama, Excel şablon/aktarım ve Excel/PDF yönetim raporu.
 * - 5 sekme: Lokasyonlar (AG Grid + çoklu süzgeç + detay paneli), Görev Bazlı Norm, Destek & Dengeleme,
 *   Trend & Maliyet (recharts), Açık Pozisyonlar / İşe Alım Talepleri.
 * Bordroya yazmaz.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColDef, RowClickedEvent } from "ag-grid-community";
import { toast } from "sonner";
import {
  AlertTriangle, ChevronLeft, ChevronRight, Copy, Download, Eye, EyeOff,
  FileSpreadsheet, FileText, Pencil, SlidersHorizontal, TrendingUp, Users,
} from "lucide-react";
import type { NormKadroKisi, NormKadroOzeti, NormKadroSatiri, NormTalep } from "@bordro/db/tipler";
import { KadroOneriPaneli } from "@/components/KadroOneri";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { SAYI_KOLONU } from "@/lib/grid";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { islemIzni } from "../lib/alan-izin";
import { useSaltOkunur } from "../uygulama";
import { DestekDengelemeSekmesi } from "./norm-kadro/DestekDengelemeSekmesi";
import { GorevNormSekmesi } from "./norm-kadro/GorevNormSekmesi";
import { LokasyonDetayPanel } from "./norm-kadro/LokasyonDetayPanel";
import { NormExcelModal } from "./norm-kadro/NormExcelModal";
import { NormHedefModal } from "./norm-kadro/NormHedefModal";
import { TalepModal } from "./norm-kadro/TalepModal";
import { TalepSekmesi } from "./norm-kadro/TalepSekmesi";
import { TrendMaliyetSekmesi } from "./norm-kadro/TrendMaliyetSekmesi";
import { AY_ADI, bugunTarih, fmtFark, fmtFte, fmtKurus, fmtSayi, fmtYuzde, sonBitenAy } from "./norm-kadro/ortak";

const SAYFA = 50;
const adSoyad = (k: NormKadroKisi) => `${k.ad} ${k.soyad}`;

const DEFAULT_COL_DEF: ColDef<NormKadroSatiri> = {
  sortable: true,
  resizable: true,
  filter: false,
};

export default function NormKadro() {
  const saltOkunur = useSaltOkunur();
  const yazar = !saltOkunur && islemIzni("puantaj.yaz") && islemIzni("lokasyon.oku");
  const personelYazar = !saltOkunur && islemIzni("personel.yaz");
  const [donem, setDonem] = useState(sonBitenAy);
  const [veri, setVeri] = useState<NormKadroOzeti | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [atamaMesgul, setAtamaMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [aktifSekme, setAktifSekme] = useState("lokasyonlar");
  const istekRef = useRef(0);

  // Süzgeçler
  const [ara, setAra] = useState("");
  const [bolge, setBolge] = useState<string | null>(null);
  const [birim, setBirim] = useState<string | null>(null);
  const [konsept, setKonsept] = useState<string | null>(null);
  const [il, setIl] = useState<string | null>(null);
  const [firmaKod, setFirmaKod] = useState<string | null>(null);
  const [durum, setDurum] = useState<string | null>(null);
  const [sapmaModu, setSapmaModu] = useState<string | null>(null);

  // Seçim / atama
  const [seciliLokId, setSeciliLokId] = useState<number | null>(null);
  const [hedef, setHedef] = useState<string | null>(null);
  const [kalici, setKalici] = useState(false);
  const [tarih, setTarih] = useState(bugunTarih);
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [kadrosuzAra, setKadrosuzAra] = useState("");
  const [sayfa, setSayfa] = useState(1);

  // Modallar
  const [hedefModalLok, setHedefModalLok] = useState<NormKadroSatiri | null>(null);
  const [excelAcik, setExcelAcik] = useState(false);
  const [kopyaOnayAcik, setKopyaOnayAcik] = useState(false);
  const [rotasyonOnay, setRotasyonOnay] = useState<{ idler: number[]; lok: number; lokAd: string } | null>(null);
  const [raporMesgul, setRaporMesgul] = useState<"xlsx" | "pdf" | null>(null);
  const [talepModal, setTalepModal] = useState<{
    baslangic?: NormTalep | null;
    lokasyonId?: number;
    gorevAd?: string;
    adet?: number;
  } | null>(null);
  const [talepAnahtari, setTalepAnahtari] = useState(0);

  const yukle = useCallback(async () => {
    const no = ++istekRef.current;
    setHata(null);
    setYukleniyor(true);
    try {
      const r = await window.api["puantaj:normKadro"](donem.yil, donem.ay);
      if (no === istekRef.current) setVeri(r);
    } catch (e) {
      if (no === istekRef.current) {
        const msg = hataMesaji(e);
        setHata(msg);
        toast.error(msg);
      }
    } finally {
      if (no === istekRef.current) setYukleniyor(false);
    }
  }, [donem]);

  useEffect(() => {
    setSecili(new Set());
    void yukle();
  }, [yukle]);
  useVeriTazele(yukle);

  const git = (fark: number) =>
    setDonem((d) => {
      const t = d.yil * 12 + (d.ay - 1) + fark;
      return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
    });

  const oncekiDonem = useMemo(() => {
    const t = donem.yil * 12 + (donem.ay - 1) - 1;
    return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
  }, [donem]);

  const isaretle = useCallback(async (k: NormKadroKisi, disi: boolean) => {
    if (!personelYazar) { toast.error("Bu işlem için personel düzenleme izni gerekir"); return; }
    if (atamaMesgul) return;
    setAtamaMesgul(true);
    try {
      await window.api["kayit:guncelle"]("personel", k.personelId, { norm_kadro_disi: disi ? 1 : 0 });
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setAtamaMesgul(false);
    }
  }, [personelYazar, atamaMesgul, yukle]);

  const ataUygula = useCallback(async (idler: number[], lok: number | null, kaliciFlag: boolean) => {
    if (!idler.length || atamaMesgul) return;
    setAtamaMesgul(true);
    try {
      if (lok !== null && kaliciFlag) {
        const gruplar = new Map<number, number[]>();
        for (const l of veri?.lokasyonlar ?? []) {
          for (const k of l.kisiler) {
            if (idler.includes(k.personelId)) gruplar.set(k.firmaId, [...(gruplar.get(k.firmaId) ?? []), k.personelId]);
          }
        }
        for (const k of veri?.kadrosuz ?? []) {
          if (idler.includes(k.personelId)) gruplar.set(k.firmaId, [...(gruplar.get(k.firmaId) ?? []), k.personelId]);
        }
        for (const [firmaId, ids] of gruplar) {
          await window.api["pdks:kadroTasi"](
            firmaId,
            ids.map((personelId) => ({ personelId, lokasyonId: lok, tarih, aciklama: "Norm Kadro ekranından kalıcı rotasyon" })),
          );
        }
      }
      await window.api["puantaj:normKadroAta"](donem.yil, donem.ay, idler, lok);
      toast.success(
        lok === null
          ? "Elle atama kaldırıldı"
          : kaliciFlag
            ? `${idler.length} kişiye kalıcı rotasyon yazıldı`
            : `${idler.length} kişi bu ay için atandı`,
      );
      setSecili(new Set());
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setAtamaMesgul(false);
      await yukle();
    }
  }, [donem, tarih, veri, atamaMesgul, yukle]);

  const ata = useCallback(async (idler: number[], lok: number | null) => {
    if (!idler.length) return;
    if (lok !== null && kalici) {
      if (!personelYazar) { toast.error("Kalıcı rotasyon için personel düzenleme izni gerekir"); return; }
      const lokObj = veri?.lokasyonlar.find((x) => x.id === lok);
      setRotasyonOnay({ idler, lok, lokAd: lokObj ? `${lokObj.kod} ${lokObj.ad}` : String(lok) });
      return;
    }
    await ataUygula(idler, lok, false);
  }, [kalici, personelYazar, veri, ataUygula]);

  const raporIndir = async (bicim: "xlsx" | "pdf") => {
    setRaporMesgul(bicim);
    try {
      await window.api["norm:raporCikti"]({
        yil: donem.yil,
        ay: donem.ay,
        bicim,
        bolge,
        birim,
        firmaKod,
        yalnizSapma: sapmaModu === "SAPMA",
      });
      toast.success(`Norm Kadro ${bicim === "xlsx" ? "Excel" : "PDF"} raporu indirildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setRaporMesgul(null);
    }
  };

  const oncekiAydanKopyala = async () => {
    try {
      const r = await window.api["norm:donemKopyala"]({
        kaynakYil: oncekiDonem.yil,
        kaynakAy: oncekiDonem.ay,
        hedefYil: donem.yil,
        hedefAy: donem.ay,
        uzerineYaz: false,
        gorevleriKopyala: true,
      });
      toast.success(`${r.kopyalananLokasyon} lokasyon ve ${r.kopyalananGorev} görev hedefi kopyalandı`);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const toggle = (id: number) =>
    setSecili((s) => {
      const y = new Set(s);
      if (y.has(id)) y.delete(id);
      else y.add(id);
      return y;
    });

  // Süzgeç seçenekleri
  const opsiyonlar = useMemo(() => {
    const loklar = veri?.lokasyonlar ?? [];
    const tekil = (fn: (l: NormKadroSatiri) => string | null | undefined) =>
      [...new Set(loklar.map(fn).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "tr"));
    return {
      bolgeler: tekil((l) => l.bolge),
      birimler: tekil((l) => l.birim),
      konseptler: tekil((l) => l.konsept),
      iller: tekil((l) => l.il),
      firmalar: tekil((l) => l.firmaKod),
      durumlar: tekil((l) => l.durum),
    };
  }, [veri]);

  const suzulenLoklar = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    return (veri?.lokasyonlar ?? []).filter((l) => {
      if (bolge && (l.bolge ?? "") !== bolge) return false;
      if (birim && (l.birim ?? "") !== birim) return false;
      if (konsept && (l.konsept ?? "") !== konsept) return false;
      if (il && (l.il ?? "") !== il) return false;
      if (firmaKod && l.firmaKod !== firmaKod) return false;
      if (durum && (l.durum ?? "") !== durum) return false;
      if (sapmaModu === "EKSIK" && !(l.norm !== null && l.fark < 0)) return false;
      if (sapmaModu === "FAZLA" && !(l.norm !== null && l.fark > 0)) return false;
      if (sapmaModu === "SAPMA" && l.fark === 0 && !l.gizliAcik) return false;
      if (sapmaModu === "GIZLI" && !l.gizliAcik) return false;
      if (sapmaModu === "TANIMSIZ" && l.norm !== null) return false;
      if (!q) return true;
      return `${l.kod} ${l.ad} ${l.firmaKod} ${l.bolge ?? ""} ${l.il ?? ""} ${l.birim ?? ""}`.toLocaleLowerCase("tr-TR").includes(q);
    });
  }, [veri, ara, bolge, birim, konsept, il, firmaKod, durum, sapmaModu]);

  const ucretGorunur = veri?.ucretGorunur === true;

  const kolonlar = useMemo<ColDef<NormKadroSatiri>[]>(() => {
    const cols: ColDef<NormKadroSatiri>[] = [
      { field: "kod", headerName: "Kod", width: 92, pinned: "left", cellClass: "font-mono" },
      {
        field: "ad",
        headerName: "Lokasyon",
        minWidth: 190,
        flex: 1,
        cellRenderer: (p: { data?: NormKadroSatiri }) => {
          const l = p.data;
          if (!l) return null;
          return (
            <span className="inline-flex items-center gap-1.5">
              <span>{l.ad}</span>
              {l.gizliAcik && (
                <span title="Toplam tam görünse de görev bazında açık var" className="text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="size-3.5" />
                </span>
              )}
              {(l.acikTalepSayisi ?? 0) > 0 && (
                <span className="rounded bg-primary/10 px-1 py-0 text-[10px] font-medium text-foreground">
                  {l.acikTalepSayisi} talep
                </span>
              )}
            </span>
          );
        },
      },
      { field: "firmaKod", headerName: "Firma", width: 84 },
      { field: "bolge", headerName: "Bölge", width: 120, valueFormatter: (p) => p.value || "—" },
      { field: "birim", headerName: "Birim", width: 100, valueFormatter: (p) => p.value || "—" },
      { field: "il", headerName: "İl", width: 100, valueFormatter: (p) => p.value || "—" },
      {
        field: "norm",
        headerName: "Norm",
        width: 104,
        ...SAYI_KOLONU,
        cellRenderer: (p: { data?: NormKadroSatiri }) => {
          const l = p.data;
          if (!l) return null;
          return (
            <span className="inline-flex items-center justify-end gap-1 w-full tabular-nums">
              {l.hedefKaynak === "DONEM" && (
                <span title={l.hedefNot || "Dönemlik özel norm"} className="rounded bg-sky-500/15 px-1 text-[9.5px] font-medium text-sky-700 dark:text-sky-300">
                  D
                </span>
              )}
              <span>{l.norm ?? "—"}</span>
              {yazar && (
                <button
                  type="button"
                  title="Norm hedefini düzenle"
                  aria-label={`${l.ad} norm düzenle`}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={(e) => { e.stopPropagation(); setHedefModalLok(l); }}
                >
                  <Pencil className="size-3" />
                </button>
              )}
            </span>
          );
        },
      },
      { field: "fiili", headerName: "Fiili", width: 76, ...SAYI_KOLONU },
      {
        field: "etkinFiili",
        headerName: "Etkin FTE",
        width: 96,
        ...SAYI_KOLONU,
        valueFormatter: (p) => fmtFte(p.value),
      },
      {
        field: "fark",
        headerName: "Fark",
        width: 82,
        ...SAYI_KOLONU,
        valueFormatter: (p) => fmtFark(Number(p.value ?? 0), p.data?.norm ?? null),
        cellClass: (p) => {
          const l = p.data;
          if (!l || l.norm === null) return "text-muted-foreground";
          return l.fark < 0
            ? "font-semibold text-amber-700 dark:text-amber-400"
            : l.fark > 0
              ? "font-semibold text-rose-700 dark:text-rose-400"
              : "text-emerald-700 dark:text-emerald-400";
        },
      },
      {
        field: "dolulukOrani",
        headerName: "Doluluk",
        width: 90,
        ...SAYI_KOLONU,
        valueFormatter: (p) => fmtYuzde(p.value),
      },
      {
        field: "uzunIzinliSayisi",
        headerName: "Uzun İzin",
        width: 88,
        ...SAYI_KOLONU,
        valueFormatter: (p) => (p.value ? String(p.value) : "—"),
      },
      {
        field: "netDestekGun",
        headerName: "Destek (gün)",
        width: 102,
        ...SAYI_KOLONU,
        valueFormatter: (p) => {
          const v = Number(p.value ?? 0);
          return v === 0 ? "—" : v > 0 ? `+${v}` : String(v);
        },
      },
      {
        field: "fmSaat",
        headerName: "FM Saat",
        width: 88,
        ...SAYI_KOLONU,
        valueFormatter: (p) => (p.value ? fmtSayi(Number(p.value)) : "—"),
      },
    ];
    if (ucretGorunur) {
      cols.push(
        {
          field: "maliyetKurus",
          headerName: "Maliyet",
          width: 120,
          ...SAYI_KOLONU,
          valueFormatter: (p) => fmtKurus(p.value),
        },
        {
          field: "farkMaliyetiKurus",
          headerName: "Fark Maliyeti",
          width: 126,
          ...SAYI_KOLONU,
          valueFormatter: (p) => fmtKurus(p.value),
        },
      );
    }
    return cols;
  }, [ucretGorunur, yazar]);

  const toplamSatir = useMemo<NormKadroSatiri[]>(() => {
    if (!suzulenLoklar.length) return [];
    const tNorm = suzulenLoklar.reduce((t, l) => t + (l.norm ?? 0), 0);
    const tFiili = suzulenLoklar.reduce((t, l) => t + l.fiili, 0);
    const tEtkin = Math.round(suzulenLoklar.reduce((t, l) => t + (l.etkinFiili ?? l.fiili), 0) * 10) / 10;
    const tUzun = suzulenLoklar.reduce((t, l) => t + (l.uzunIzinliSayisi ?? 0), 0);
    const tDestek = suzulenLoklar.reduce((t, l) => t + (l.netDestekGun ?? 0), 0);
    const tFm = Math.round(suzulenLoklar.reduce((t, l) => t + (l.fmSaat ?? 0), 0) * 10) / 10;
    const tMal = ucretGorunur ? suzulenLoklar.reduce((t, l) => t + (l.maliyetKurus ?? 0), 0) : null;
    const tFarkMal = ucretGorunur ? suzulenLoklar.reduce((t, l) => t + (l.farkMaliyetiKurus ?? 0), 0) : null;
    return [{
      id: -1,
      firmaKod: "",
      kod: "TOPLAM",
      ad: `${suzulenLoklar.length} lokasyon`,
      birim: null,
      norm: tNorm,
      fiili: tFiili,
      etkinFiili: tEtkin,
      fark: tFiili - tNorm,
      dolulukOrani: tNorm > 0 ? Math.round((tFiili / tNorm) * 1000) / 10 : null,
      uzunIzinliSayisi: tUzun,
      netDestekGun: tDestek,
      fmSaat: tFm,
      maliyetKurus: tMal,
      farkMaliyetiKurus: tFarkMal,
      kisiler: [],
    }];
  }, [suzulenLoklar, ucretGorunur]);

  const seciliLok = useMemo(
    () => (veri?.lokasyonlar ?? []).find((l) => l.id === seciliLokId) ?? null,
    [veri, seciliLokId],
  );

  const kadrosuzQ = kadrosuzAra.trim().toLocaleLowerCase("tr-TR");
  const filtreliKadrosuz = (veri?.kadrosuz ?? []).filter(
    (k) => !kadrosuzQ || `${k.ad} ${k.soyad} ${k.sicil ?? ""} ${k.subeKod} ${k.firmaKod}`.toLocaleLowerCase("tr-TR").includes(kadrosuzQ),
  );
  const gorunenKadrosuz = filtreliKadrosuz.slice(0, SAYFA * sayfa);

  const suzgecTemizle = () => {
    setAra(""); setBolge(null); setBirim(null); setKonsept(null);
    setIl(null); setFirmaKod(null); setDurum(null); setSapmaModu(null);
  };
  const aktifSuzgecSayisi = [ara.trim(), bolge, birim, konsept, il, firmaKod, durum, sapmaModu].filter(Boolean).length;

  const baslik = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <Users className="size-5 text-primary" />
        <h1 className="text-lg font-semibold tracking-tight">Norm Kadro</h1>
      </div>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="outline" className="size-8" aria-label="Önceki ay" onClick={() => git(-1)}><ChevronLeft /></Button>
        <span className="w-32 text-center text-sm font-medium">{AY_ADI[donem.ay - 1]} {donem.yil}</span>
        <Button size="icon" variant="outline" className="size-8" aria-label="Sonraki ay" onClick={() => git(1)}><ChevronRight /></Button>
        <Button size="sm" variant="ghost" className="text-xs" onClick={() => setDonem(sonBitenAy())}>Son biten ay</Button>
      </div>
      <span className="flex-1" />
      <div className="flex flex-wrap items-center gap-1.5">
        {yazar && (
          <>
            <Button size="sm" variant="outline" disabled={!veri} onClick={() => setKopyaOnayAcik(true)}>
              <Copy className="size-3.5" /> Önceki aydan kopyala
            </Button>
            <Button size="sm" variant="outline" disabled={!veri} onClick={() => setExcelAcik(true)}>
              <FileSpreadsheet className="size-3.5" /> Şablon / Aktar
            </Button>
          </>
        )}
        <Button size="sm" variant="outline" disabled={!veri || raporMesgul !== null} onClick={() => void raporIndir("xlsx")}>
          <Download className="size-3.5" /> {raporMesgul === "xlsx" ? "Hazırlanıyor…" : "Excel Rapor"}
        </Button>
        <Button size="sm" variant="outline" disabled={!veri || raporMesgul !== null} onClick={() => void raporIndir("pdf")}>
          <FileText className="size-3.5" /> {raporMesgul === "pdf" ? "Hazırlanıyor…" : "PDF Rapor"}
        </Button>
      </div>
    </div>
  );

  if (hata && !veri) {
    return (
      <div className="space-y-4 p-4">
        {baslik}
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-center text-sm">
          <p className="text-destructive">{hata}</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => void yukle()}>Yeniden dene</Button>
        </div>
      </div>
    );
  }

  if (!veri && yukleniyor) {
    return <div className="space-y-3 p-4">{baslik}<div className="text-sm text-muted-foreground">Yükleniyor…</div></div>;
  }
  if (!veri) return null;

  const netFark = veri.toplamFiili - veri.toplamNorm;
  const lokSecenekler = veri.lokasyonlar.map((l) => ({ deger: String(l.id), etiket: `${l.kod} — ${l.ad}` }));

  return (
    <div className="space-y-4 p-4">
      {baslik}

      {/* 7 KPI Kartı */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
        <KpiKart baslik="Toplam Norm" deger={String(veri.toplamNorm)} alt={`${veri.lokasyonlar.length} aktif lokasyon`} />
        <KpiKart baslik="Kayıtlı Fiili" deger={String(veri.toplamFiili)} alt={`Yeri belirsiz: ${veri.kadrosuz.length} · Dışı: ${veri.sayilmayan.length}`} />
        <KpiKart
          baslik="Etkin Fiili (FTE)"
          deger={fmtFte(veri.toplamEtkinFiili)}
          alt={`Toplam FTE: ${fmtFte(veri.toplamFte)} · Uzun izin: ${veri.toplamUzunIzinli ?? 0}`}
        />
        <KpiKart
          baslik="Doluluk %"
          deger={fmtYuzde(veri.dolulukOrani)}
          alt={`Eksik lok: ${veri.eksikLokasyonSayisi ?? 0} · Fazla: ${veri.fazlaLokasyonSayisi ?? 0}`}
        />
        <KpiKart
          baslik="Eksik / Fazla"
          deger={netFark > 0 ? `+${netFark}` : String(netFark)}
          renk={netFark < 0 ? "amber" : netFark > 0 ? "rose" : "emerald"}
          alt={`-${veri.eksikKisiToplam ?? 0} eksik / +${veri.fazlaKisiToplam ?? 0} fazla`}
        />
        <KpiKart
          baslik="Açık Talepler"
          deger={String(veri.acikTalepSayisi ?? 0)}
          alt={(veri.gizliAcikLokasyonSayisi ?? 0) > 0 ? `${veri.gizliAcikLokasyonSayisi} gizli pozisyon açığı` : "Gizli açık yok"}
          renk={(veri.gizliAcikLokasyonSayisi ?? 0) > 0 ? "amber" : undefined}
        />
        <KpiKart
          baslik={ucretGorunur ? "FM / Fark Maliyeti" : "Toplam FM Saat"}
          deger={ucretGorunur ? fmtKurus(veri.toplamFarkMaliyetiKurus) : `${veri.toplamFmSaat ?? 0} sa`}
          alt={ucretGorunur ? `FM: ${fmtSayi(veri.toplamFmSaat ?? 0)} sa · Maliyet: ${fmtKurus(veri.toplamMaliyetKurus)}` : "Ücret ve bordro yetkisi gerekir"}
        />
      </div>

      <KadroOneriPaneli degisti={() => { void yukle(); }} />

      <Tabs value={aktifSekme} onValueChange={setAktifSekme} className="space-y-3">
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="lokasyonlar">Lokasyonlar ({suzulenLoklar.length})</TabsTrigger>
          <TabsTrigger value="gorevler">
            Görev Bazlı Norm
            {(veri.gizliAcikLokasyonSayisi ?? 0) > 0 && (
              <Badge variant="outline" className="ml-1.5 border-amber-500/40 bg-amber-500/15 px-1 text-[10px] text-amber-800 dark:text-amber-300">
                {veri.gizliAcikLokasyonSayisi}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="destek">
            Destek &amp; Dengeleme
            {(veri.dengelemeOnerileri?.length ?? 0) > 0 && (
              <Badge variant="secondary" className="ml-1.5 px-1 text-[10px]">{veri.dengelemeOnerileri!.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="trend"><TrendingUp className="size-3.5" /> Trend &amp; Maliyet</TabsTrigger>
          <TabsTrigger value="talepler">
            Açık Pozisyonlar
            {(veri.acikTalepSayisi ?? 0) > 0 && (
              <Badge variant="secondary" className="ml-1.5 px-1 text-[10px]">{veri.acikTalepSayisi}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="lokasyonlar" className="space-y-4">
          {/* Süzgeç çubuğu */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-2.5">
            <SlidersHorizontal className="size-4 text-muted-foreground" />
            <Input
              className="h-8 w-48 text-xs bg-background"
              placeholder="Kod, ad, il, firma ara…"
              aria-label="Lokasyon ara"
              value={ara}
              onChange={(e) => setAra(e.target.value)}
            />
            <div className="w-36"><Secim deger={bolge} degisti={setBolge} bos="Tüm bölgeler" secenekler={opsiyonlar.bolgeler} etiket="Bölge" /></div>
            <div className="w-32"><Secim deger={birim} degisti={setBirim} bos="Tüm birimler" secenekler={opsiyonlar.birimler} etiket="Birim" /></div>
            <div className="w-32"><Secim deger={konsept} degisti={setKonsept} bos="Konsept" secenekler={opsiyonlar.konseptler} etiket="Konsept" /></div>
            <div className="w-28"><Secim deger={il} degisti={setIl} bos="İl" secenekler={opsiyonlar.iller} etiket="İl" /></div>
            <div className="w-28"><Secim deger={firmaKod} degisti={setFirmaKod} bos="Firma" secenekler={opsiyonlar.firmalar} etiket="Firma" /></div>
            <div className="w-28"><Secim deger={durum} degisti={setDurum} bos="Durum" secenekler={opsiyonlar.durumlar} etiket="Durum" /></div>
            <div className="w-40">
              <Secim
                deger={sapmaModu}
                degisti={setSapmaModu}
                bos="Tümü (sapma)"
                etiket="Sapma süzgeci"
                secenekler={[
                  { deger: "SAPMA", etiket: "Norm ≠ Fiili veya gizli açık" },
                  { deger: "EKSIK", etiket: "Yalnız eksik" },
                  { deger: "FAZLA", etiket: "Yalnız fazla" },
                  { deger: "GIZLI", etiket: "Gizli pozisyon açığı" },
                  { deger: "TANIMSIZ", etiket: "Norm tanımsız" },
                ]}
              />
            </div>
            {aktifSuzgecSayisi > 0 && (
              <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={suzgecTemizle}>
                Temizle ({aktifSuzgecSayisi})
              </Button>
            )}
          </div>

          {yazar && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2">
              <span className="text-xs text-muted-foreground">Seçili personelleri ata:</span>
              <div className="w-64"><Secim deger={hedef} degisti={setHedef} bos="Atanacak lokasyon" secenekler={lokSecenekler} etiket="Atanacak lokasyon" /></div>
              <label className="flex items-center gap-1 text-xs"><input type="radio" checked={!kalici} onChange={() => setKalici(false)} /> Bu ay için</label>
              <label className="flex items-center gap-1 text-xs"><input type="radio" checked={kalici} disabled={!personelYazar} onChange={() => setKalici(true)} /> Kalıcı rotasyon</label>
              {kalici && <input type="date" aria-label="Rotasyon tarihi" className="h-8 rounded-md border bg-background px-2 text-xs" value={tarih} onChange={(e) => setTarih(e.target.value)} />}
              <Button size="sm" variant="outline" disabled={atamaMesgul || !hedef || !secili.size || (kalici && (!tarih || !personelYazar))} onClick={() => void ata([...secili], Number(hedef))}>
                {secili.size} kişiyi ata
              </Button>
              <Button size="sm" variant="ghost" disabled={!secili.size} onClick={() => setSecili(new Set())}>Seçimi temizle</Button>
            </div>
          )}

          <div className="h-[460px] flex flex-col">
            <VeriTablosu<NormKadroSatiri>
              baslik="Lokasyonlar"
              aramaGizle
              rowData={suzulenLoklar}
              pinnedBottomRowData={toplamSatir}
              columnDefs={kolonlar}
              defaultColDef={DEFAULT_COL_DEF}
              getRowId={(p) => String(p.data.id)}
              onRowClicked={(e: RowClickedEvent<NormKadroSatiri>) => {
                if (e.data && e.data.id > 0) setSeciliLokId((cur) => (cur === e.data!.id ? null : e.data!.id));
              }}
              getRowClass={(p) => (p.data?.id === seciliLokId ? "bg-accent/60" : undefined)}
            />
          </div>

          <p className="text-[11px] text-muted-foreground">
            Bir lokasyon satırına tıklayarak görev kırılımını ve çalışan listesini aşağıda açabilirsiniz. <b>D</b> rozeti o ay için özel dönemlik norm girildiğini gösterir. Kısmi süreli 0,5 FTE, ≥15 gün rapor/ücretsiz/devamsızlık etkin FTE 0 sayılır. Bordroyu etkilemez.
          </p>

          {seciliLok && (
            <LokasyonDetayPanel
              lokasyon={seciliLok}
              yil={donem.yil}
              ay={donem.ay}
              ucretGorunur={ucretGorunur}
              gorevSecenekleri={veri.gorevSecenekleri ?? []}
              secili={secili}
              onToggleKisi={toggle}
              onAta={ata}
              onIsaretle={isaretle}
              onNormDuzenle={() => setHedefModalLok(seciliLok)}
              onTalepAc={(gorevAd, adet) => setTalepModal({ lokasyonId: seciliLok.id, gorevAd, adet })}
              kapat={() => setSeciliLokId(null)}
              yenile={yukle}
            />
          )}

          {veri.kadrosuz.length > 0 && (
            <section className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Bu ay yeri belli olmayanlar ({veri.kadrosuz.length})</h2>
                  <p className="text-xs text-muted-foreground">Puantajda lokasyonu bulunamayan ve kartında kadro lokasyonu olmayan kişiler.</p>
                </div>
                {yazar && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="h-8 w-52 rounded-md border bg-background px-2 text-xs" placeholder="Ara (ad, sicil, şube)" value={kadrosuzAra} onChange={(e) => { setKadrosuzAra(e.target.value); setSayfa(1); }} />
                    <Button size="sm" variant="ghost" onClick={() => setSecili(new Set(gorunenKadrosuz.map((k) => k.personelId)))}>Görünenleri seç</Button>
                  </div>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <tbody>
                    {gorunenKadrosuz.map((k) => (
                      <tr key={k.personelId} className="border-t">
                        <td className="w-8 py-1.5">{yazar && <input type="checkbox" aria-label={`${adSoyad(k)} seç`} checked={secili.has(k.personelId)} onChange={() => toggle(k.personelId)} />}</td>
                        <td className="w-24 font-mono">{k.sicil ?? "—"}</td>
                        <td className="font-medium">{adSoyad(k)} {k.gorev && <span className="font-normal text-muted-foreground">({k.gorev})</span>}</td>
                        <td className="text-muted-foreground">{k.firmaKod} · {k.subeKod}</td>
                        <td className="w-16 text-right">{yazar && personelYazar && <Button size="icon" variant="ghost" className="size-7" disabled={atamaMesgul} title="Norm kadroda sayma" aria-label={`${adSoyad(k)} norm kadroda sayma`} onClick={() => void isaretle(k, true)}><EyeOff className="size-3.5" /></Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtreliKadrosuz.length > gorunenKadrosuz.length && (
                <Button size="sm" variant="ghost" onClick={() => setSayfa((n) => n + 1)}>
                  Daha fazla göster ({filtreliKadrosuz.length - gorunenKadrosuz.length} kişi daha)
                </Button>
              )}
            </section>
          )}

          {veri.sayilmayan.length > 0 && (
            <section className="space-y-2 rounded-lg border p-3">
              <h2 className="text-sm font-semibold">Norm kadroda sayılmayanlar ({veri.sayilmayan.length})</h2>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <tbody>
                    {veri.sayilmayan.map((k) => (
                      <tr key={k.personelId} className="border-t">
                        <td className="w-24 py-1.5 font-mono">{k.sicil ?? "—"}</td>
                        <td className="font-medium">{adSoyad(k)}</td>
                        <td className="text-muted-foreground">{k.firmaKod} · {k.subeKod}</td>
                        <td className="w-20 text-right">{yazar && personelYazar && <Button size="icon" variant="ghost" className="size-7" disabled={atamaMesgul} title="Yeniden say" aria-label={`${adSoyad(k)} yeniden say`} onClick={() => void isaretle(k, false)}><Eye className="size-3.5" /></Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </TabsContent>

        <TabsContent value="gorevler">
          <GorevNormSekmesi
            veri={veri}
            yenile={yukle}
            onTalepAc={(lokasyonId, gorevAd, adet) => setTalepModal({ lokasyonId, gorevAd, adet })}
          />
        </TabsContent>

        <TabsContent value="destek">
          <DestekDengelemeSekmesi
            veri={veri}
            onLokasyonAc={(id) => { setSeciliLokId(id); setAktifSekme("lokasyonlar"); }}
          />
        </TabsContent>

        <TabsContent value="trend">
          <TrendMaliyetSekmesi veri={veri} />
        </TabsContent>

        <TabsContent value="talepler">
          <TalepSekmesi
            yenileOzet={yukle}
            yenileAnahtari={talepAnahtari}
            onYeniAc={() => setTalepModal({})}
            onDuzenleAc={(t) => setTalepModal({ baslangic: t })}
          />
        </TabsContent>
      </Tabs>

      {/* Modallar */}
      {hedefModalLok && (
        <NormHedefModal
          lokasyon={hedefModalLok}
          yil={donem.yil}
          ay={donem.ay}
          kaliciIzni={veri.kaliciNormYazabilir === true}
          kapat={() => setHedefModalLok(null)}
          bitti={yukle}
        />
      )}

      {excelAcik && (
        <NormExcelModal
          yil={donem.yil}
          ay={donem.ay}
          kaliciIzni={veri.kaliciNormYazabilir === true}
          kapat={() => setExcelAcik(false)}
          bitti={yukle}
        />
      )}

      {talepModal && (
        <TalepModal
          lokasyonlar={veri.lokasyonlar}
          gorevSecenekleri={veri.gorevSecenekleri ?? []}
          baslangic={talepModal.baslangic}
          varsayilanLokasyonId={talepModal.lokasyonId}
          varsayilanGorevAd={talepModal.gorevAd}
          varsayilanAdet={talepModal.adet}
          kapat={() => setTalepModal(null)}
          bitti={async () => {
            setTalepAnahtari((n) => n + 1);
            await yukle();
          }}
        />
      )}

      <Onay
        acik={kopyaOnayAcik}
        kapat={() => setKopyaOnayAcik(false)}
        baslik={`${AY_ADI[oncekiDonem.ay - 1]} ${oncekiDonem.yil} → ${AY_ADI[donem.ay - 1]} ${donem.yil}`}
        aciklama="Önceki ayın lokasyon ve görev norm hedefleri bu aya kopyalanacak. Bu ayda zaten özel hedef tanımlanmış kayıtların üzerine yazılmaz."
        onayMetni="Kopyala"
        yikici={false}
        onayla={oncekiAydanKopyala}
      />

      <Onay
        acik={rotasyonOnay !== null}
        kapat={() => setRotasyonOnay(null)}
        baslik="Kalıcı rotasyon uygulansın mı?"
        aciklama={`${rotasyonOnay?.idler.length ?? 0} personelin kadro lokasyonu ${tarih} tarihinden itibaren “${rotasyonOnay?.lokAd ?? ""}” olarak kalıcı değiştirilecek ve personel geçmişine yazılacak.`}
        onayMetni="Kalıcı taşı"
        yikici={false}
        onayla={async () => {
          if (rotasyonOnay) await ataUygula(rotasyonOnay.idler, rotasyonOnay.lok, true);
        }}
      />
    </div>
  );
}

function KpiKart({
  baslik,
  deger,
  alt,
  renk,
}: {
  baslik: string;
  deger: string;
  alt: string;
  renk?: "amber" | "rose" | "emerald";
}) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-[11px] font-medium text-muted-foreground">{baslik}</div>
      <div
        className={cn(
          "mt-0.5 text-xl font-bold tabular-nums",
          renk === "amber" && "text-amber-700 dark:text-amber-400",
          renk === "rose" && "text-rose-700 dark:text-rose-400",
          renk === "emerald" && "text-emerald-700 dark:text-emerald-400",
        )}
      >
        {deger}
      </div>
      <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={alt}>{alt}</div>
    </div>
  );
}

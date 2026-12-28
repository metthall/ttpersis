/** Maaş Çalışmaları tuvali (yapıt sekmeleri): hem eski Maaş Çalışmaları sayfası hem çalışma alanındaki "Çalışmalar" sekmesi kullanır. */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ArrowLeft, Info, Briefcase, Building2, Calendar, Folder, FolderOpen, Star, TrendingUp, Users, BarChart3, Code2, GitCompare, ListChecks, ShieldCheck, SlidersHorizontal, FileSpreadsheet, FileText, Layers, LayoutDashboard, Plus, Table2, Trash2, Wallet, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { kullaniciIzinleri } from "../../moduller";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { BetikSonuc } from "../../../../shared/api";
import { SayfaBaslik } from "../yanhaklar/YanHaklarOrtak";
import { DepoBaglami, YapitBaglami, type DurumDeposu } from "./kalici";
import { Input } from "@/components/ui/input";
import { bosCalisma } from "./yapit/hesap";
import { tohumCalisma } from "./veri";
import { ElektronikTablo } from "./ElektronikTablo";
import { VeriTablosu } from "./yapit/VeriTablosu";
import { SayfaYapiti } from "./yapit/SayfaYapiti";
import { BeyazTahta } from "./yapit/BeyazTahta";
import { Pano } from "./yapit/Pano";
import { Senaryo } from "./yapit/Senaryo";
import { VeriKontrol } from "./yapit/VeriKontrol";
import { Karsilastirma } from "./yapit/Karsilastirma";
import { KontrolListesi } from "./yapit/KontrolListesi";
import { PythonBetigi, type KaynakAyar } from "./yapit/PythonBetigi";
import { PALET, biçim, hesapla, sayiya, yeniId, type Baglam, type Hucre, type Kaynak, type ModulKaynak, type PythonCikti, type YapitMeta, type YapitTuru } from "./yapit/tipler";
import { useCalisma } from "../../calisma";

export const TURLER: Array<{ tur: YapitTuru; ad: string; ikon: LucideIcon; aciklama: string; on: string }> = [
  { tur: "tablo", ad: "Elektronik Tablo", ikon: FileSpreadsheet, aciklama: "Formül, adlandırılmış aralık, pivot, sürüm. Excel gibi çalışır.", on: "Tablo" },
  { tur: "veri", ad: "Tablo", ikon: Table2, aciklama: "Düz veri tablosu: sütun, satır ve hesaplanmış sütun ekle.", on: "Veri" },
  { tur: "sayfa", ad: "Sayfa", ikon: FileText, aciklama: "Yazı belgesi; tablolardan canlı rakam alır.", on: "Sayfa" },
  { tur: "beyaz", ad: "Beyaz Tahta", ikon: Layers, aciklama: "Not, kutu ve metinle serbest planlama.", on: "Tahta" },
  { tur: "pano", ad: "Pano", ikon: LayoutDashboard, aciklama: "Gösterge ve grafikler: çubuk, çizgi, pasta, tablo, Python çıktısı.", on: "Pano" },
  { tur: "python", ad: "Python Betiği", ikon: Code2, aciklama: "pandas ve matplotlib ile analiz; tablolar veri[\"Ad\"] olarak gelir.", on: "Betik" },
  { tur: "senaryo", ad: "Senaryo", ikon: SlidersHorizontal, aciklama: "Zam / artış senaryoları: mevcut ile karşılaştır, fark ve toplam etkisi.", on: "Senaryo" },
  { tur: "kontrol", ad: "Veri Kontrolü", ikon: ShieldCheck, aciklama: "Kural koy (boş, sınır, tekrar); ihlalleri listele.", on: "Kontrol" },
  { tur: "karsilastir", ad: "Karşılaştırma", ikon: GitCompare, aciklama: "İki tabloyu anahtara göre kıyasla: eklenen, çıkan, değişen.", on: "Fark" },
  { tur: "liste", ad: "Kontrol Listesi", ikon: ListChecks, aciklama: "Ay kapanışı gibi adım adım iş listesi, ilerleme çubuğu.", on: "Liste" },
];
/** Sunucu (web) sürümü: kullanıcının yazdığı betik sunucuda çalıştırılmaz. */
const WEB = kullaniciIzinleri() !== null;
const ikonu = (t: YapitTuru) => TURLER.find((x) => x.tur === t)!.ikon;

export interface Alan { id: string; ad: string; ikon: string; renk: number; tarih: string; yapitlar: YapitMeta[]; aktifId: string | null; durum: Record<string, Record<string, unknown>> }
export const ALAN_IKONLARI: Record<string, { ad: string; ikon: LucideIcon }> = {
  tablo: { ad: "Tablo", ikon: FileSpreadsheet }, takvim: { ad: "Takvim", ikon: Calendar }, cuzdan: { ad: "Cüzdan", ikon: Wallet }, klasor: { ad: "Klasör", ikon: Folder },
  canta: { ad: "Çanta", ikon: Briefcase }, grafik: { ad: "Grafik", ikon: TrendingUp }, ekip: { ad: "Ekip", ikon: Users }, bina: { ad: "Bina", ikon: Building2 }, yildiz: { ad: "Yıldız", ikon: Star },
};
export const simdi = () => new Date().toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

export function CalismaAlani({ alan, depo, onGeri, onDegisti }: { alan: Alan; depo: DurumDeposu; onGeri: () => void; onDegisti: (y: YapitMeta[], a: string | null) => void }) {
  const [yapitlar, setYapitlar] = useState<YapitMeta[]>(alan.yapitlar);
  const [aktifId, setAktifId] = useState<string | null>(alan.aktifId ?? alan.yapitlar[0]?.id ?? null);
  useEffect(() => { onDegisti(yapitlar, aktifId); }, [yapitlar, aktifId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picker, setPicker] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [kaynakMap, setKaynakMap] = useState<Record<string, Kaynak[]>>({});
  const [bekleyen, setBekleyen] = useState<Record<string, Kaynak[]>>({});
  const [pyMap, setPyMap] = useState<Record<string, PythonCikti>>({});

  const yayinla = useCallback((id: string, k: Kaynak[]) => {
    setKaynakMap((m) => (JSON.stringify(m[id]) === JSON.stringify(k) ? m : { ...m, [id]: k }));
  }, []);

  const { firma: ustFirma, firmalar } = useCalisma();
  const firma = ustFirma;
  // Kaynak takma adları ve salt okunur modül verileri çalışma alanıyla birlikte kaydedilir
  const [takma, setTakmaDurum] = useState<Record<string, string>>(() => (depo.al("_alan", "takma") as Record<string, string> | undefined) ?? {});
  const [modul, setModulDurum] = useState<ModulKaynak[]>(() => (depo.al("_alan", "modul") as ModulKaynak[] | undefined) ?? []);
  useEffect(() => { depo.koy("_alan", "takma", takma); }, [takma]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { depo.koy("_alan", "modul", modul); }, [modul]); // eslint-disable-line react-hooks/exhaustive-deps
  const maasYapit = yapitlar.find((y) => y.maas);
  const maasAd = maasYapit ? (kaynakMap[maasYapit.id]?.[0]?.ad ?? null) : null;
  const kaynaklar = useMemo<Kaynak[]>(() => [
    ...yapitlar.flatMap((y) => (kaynakMap[y.id] ?? []).map((k): Kaynak => ({ ...k, takma: takma[k.ad], tur: y.maas && k.ad === maasAd ? "maas" : y.tur === "tablo" ? "tablo" : y.tur === "veri" ? "veri" : y.tur === "python" ? "python" : "diger" }))),
    ...modul.map((m): Kaynak => ({ id: `m#${m.id}`, ad: m.ad, basliklar: m.basliklar, satirlar: m.satirlar, takma: takma[m.ad], tur: "modul" })),
  ], [yapitlar, kaynakMap, takma, modul, maasAd]);

  const kullanilanAdlar = (haric?: string) => new Set([...kaynaklar.flatMap((k) => [k.ad, k.takma ?? ""]), ...yapitlar.map((y) => y.ad)].filter((a) => a && a !== haric));
  const kaynakAyar: KaynakAyar = {
    onTakma: (kaynakAd, deger) => {
      const t = deger.trim();
      if (!t) { setTakmaDurum((m) => { const { [kaynakAd]: _a, ...r } = m; return r; }); return null; }
      if (/["\\]/.test(t)) return "Ad tırnak ve ters bölü içeremez.";
      const mevcut = kaynaklar.find((k) => k.ad === kaynakAd)?.takma;
      if (kullanilanAdlar(mevcut).has(t) && t !== kaynakAd) return `"${t}" başka bir kaynak ya da yapıt adı.`;
      setTakmaDurum((m) => ({ ...m, [kaynakAd]: t })); return null;
    },
    onModulEkle: async (ad, yil, ay, odeme, firmaId) => {
      const firma = ustFirma ?? firmalar.find((f) => f.id === firmaId);
      if (!firma) return "Firma seçin.";
      if (ay < 1 || ay > 12) return "Ay 1–12 olmalı.";
      if (/["\\.#]/.test(ad) || kullanilanAdlar().has(ad)) return "Bu ad kullanılamaz (nokta, #, tırnak yok; başka kaynakla aynı olamaz).";
      try {
        const v = await window.api["maas:modulVeri"]("maasListesi", firma.id, yil, ay, odeme);
        setModulDurum((l) => [...l, { id: yeniId(), ad, tur: "maasListesi", firmaId: firma.id, yil, ay, odeme, cekildi: simdi(), basliklar: v.basliklar, satirlar: v.satirlar as Hucre[][] }]);
        return null;
      } catch (e) { return `Veri çekilemedi: ${String((e as Error).message ?? e).slice(0, 160)}`; }
    },
    onModulYenile: async (id) => {
      const m = modul.find((x) => x.id === id); if (!m) return;
      try {
        const v = await window.api["maas:modulVeri"](m.tur, m.firmaId, m.yil, m.ay, m.odeme);
        setModulDurum((l) => l.map((x) => (x.id === id ? { ...x, cekildi: simdi(), basliklar: v.basliklar, satirlar: v.satirlar as Hucre[][] } : x)));
        toast.success(`"${m.ad}" yenilendi.`);
      } catch (e) { toast.error(`Yenilenemedi: ${String((e as Error).message ?? e).slice(0, 160)}`); }
    },
    onModulSil: (id) => setModulDurum((l) => l.filter((x) => x.id !== id)),
  };
  const baglam: Baglam = { kaynaklar, maasAd, pythonCiktilari: pyMap };
  const maasOzet = useMemo(() => {
    const k = kaynaklar.find((x) => x.ad === maasAd);
    if (!k) return null;
    const i = k.basliklar.findIndex((b) => /öden|net/i.test(b));
    const toplam = i >= 0 ? hesapla(k.satirlar.map((r) => r[i] ?? null), "toplam") : null;
    return { kisi: k.satirlar.length, toplam, sutun: i >= 0 ? k.basliklar[i] : null, sayisal: k.satirlar.some((r) => sayiya(r[1] ?? null) !== null) };
  }, [kaynaklar, maasAd]);

  /** Python (vb.) çıktısını Tablo / Elektronik Tablo yapıtına gönder; "yeni-*" yeni yapıt açar. */
  const aktar = (hedef: string, k: Kaynak) => {
    let id = hedef;
    if (hedef === "yeni-veri" || hedef === "yeni-tablo") {
      const t = hedef === "yeni-veri" ? "veri" : "tablo";
      const baz = (k.ad || "Veri").replace(/[.#]/g, " ").slice(0, 20);
      let ad = baz, n = 1; const kul = new Set(yapitlar.map((y) => y.ad));
      while (kul.has(ad)) ad = `${baz}${++n}`;
      id = yeniId();
      setYapitlar((l) => [...l, { id: id, tur: t, ad, maas: false }]); setAktifId(id);
    } else setAktifId(id);
    setBekleyen((b) => ({ ...b, [id]: [...(b[id] ?? []), k] }));
  };
  const tuket = (id: string) => setBekleyen((b) => { const { [id]: _a, ...r } = b; return r; });
  const ekle = (tur: YapitTuru, ornek = false) => {
    const t = TURLER.find((x) => x.tur === tur)!;
    let ad = ornek ? "Maaşlar" : t.on; let n = 1;
    const kullanilan = new Set(yapitlar.map((y) => y.ad));
    while (kullanilan.has(n === 1 ? ad : `${ad}${n}`)) n++;
    ad = n === 1 ? ad : `${ad}${n}`;
    const y: YapitMeta = { id: yeniId(), tur, ad, maas: ornek && !maasYapit, ornek };
    setYapitlar((l) => [...l, y]); setAktifId(y.id); setPicker(false);
  };
  const sil = (id: string) => {
    setYapitlar((l) => l.filter((y) => y.id !== id));
    delete alan.durum[id];
    setKaynakMap((m) => { const { [id]: _a, ...r } = m; return r; });
    setPyMap((m) => { const { [id]: _a, ...r } = m; return r; });
    setAktifId((a) => (a === id ? (yapitlar.find((y) => y.id !== id)?.id ?? null) : a));
    setMenuId(null);
  };
  const maasToggle = (id: string, v: boolean) => setYapitlar((l) => l.map((y) => ({ ...y, maas: y.id === id ? v : v ? false : y.maas })));
  const ad = (id: string, a: string) => { const t = a.trim(); if (t && !yapitlar.some((y) => y.id !== id && y.ad === t) && !/[.#]/.test(t)) setYapitlar((l) => l.map((y) => (y.id === id ? { ...y, ad: t } : y))); };
  const menuY = yapitlar.find((y) => y.id === menuId);

  const AlanIkon = ALAN_IKONLARI[alan.ikon]?.ikon ?? FileSpreadsheet;
  return (
    <DepoBaglami.Provider value={depo}>
    <div className="flex h-full flex-col gap-2 px-3 py-2">
      {yapitlar.length > 0 && (
        <div className="relative flex flex-wrap items-center gap-1">
          <Button size="xs" variant="outline" onClick={onGeri} title="Çalışma alanları"><ArrowLeft className="size-3.5" /></Button>
          <AlanIkon className="size-4 text-primary" /><b className="mr-1 text-sm">{alan.ad}</b>
          <span title="Çalışma alanı: tablo, sayfa, beyaz tahta, pano ve Python betiği ekleyin; hepsi aynı kaynak tablolarla çalışır. Maaş tablosu işaretlenince sistem o rakamları dikkate alır. Değişiklikler otomatik kaydedilir." className="cursor-help text-muted-foreground"><Info className="size-3.5" /></span>
          <span className="mx-1 h-4 w-px bg-border" />
          {yapitlar.map((y) => {
            const I = ikonu(y.tur);
            return (
              <button key={y.id} type="button" onClick={() => setAktifId(y.id)} onDoubleClick={() => setMenuId(y.id)} onContextMenu={(e) => { e.preventDefault(); setAktifId(y.id); setMenuId(y.id); }}
                title="Çift tık / sağ tık: yeniden adlandır, sil"
                className={cn("flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs", y.id === aktifId ? "border-primary bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground")}>
                <I className="size-3.5" />{y.ad}{y.maas && <Wallet className="size-3 text-primary" aria-label="Maaş tablosu" />}
              </button>
            );
          })}
          <button type="button" onClick={() => setPicker(true)} className="flex items-center gap-1 rounded-md border border-dashed bg-card px-2.5 py-1.5 text-xs hover:bg-accent"><Plus className="size-3.5" /> Yapıt ekle</button>
          <span className="flex-1" />
          {maasOzet
            ? <span className="flex items-center gap-1.5 rounded-md border bg-card px-2 py-0.5 text-xs"><Wallet className="size-3.5 text-primary" /> <b>{maasYapit?.ad}</b> · {maasOzet.kisi} kişi{maasOzet.toplam !== null && <> · {maasOzet.sutun} <b className="tabular">{biçim(maasOzet.toplam, true)}</b></>}</span>
            : <span className="rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground">Maaş tablosu işaretlenmedi</span>}
          {menuY && (
            <>
              <div className="fixed inset-0 z-[45]" onClick={() => setMenuId(null)} />
              <div className="absolute left-0 top-full z-[46] mt-1 w-64 rounded-md border bg-popover p-3 text-xs shadow-lg">
                <div className="mb-2 flex items-center justify-between"><b className="font-mono">Yapıt ayarları</b><button type="button" onClick={() => setMenuId(null)} aria-label="Kapat"><X className="size-3.5" /></button></div>
                <label className="flex flex-col gap-1">Ad
                  <input key={menuY.id} defaultValue={menuY.ad} onBlur={(e) => ad(menuY.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} className="h-8 rounded-md border bg-[var(--ed-inset)] px-2" />
                </label>
                <div className="mt-1 text-[11px] text-muted-foreground">Başka yapıtlarda kaynak adı olarak kullanılır (nokta ve # olmadan).</div>
                <Button size="xs" variant="outline" className="mt-3 text-destructive" onClick={() => sil(menuY.id)}><Trash2 className="size-3" /> Yapıtı sil</Button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        {yapitlar.length === 0 && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-lg border border-dashed bg-card/40 text-center">
            <BarChart3 className="size-10 text-muted-foreground" />
            <div><div className="text-lg font-semibold">Boş tuval</div><div className="text-sm text-muted-foreground">Başlamak için bir yapıt ekleyin.</div></div>
            <Button onClick={() => setPicker(true)}><Plus className="size-4" /> Eklenecek yapıt ekle</Button>
          </div>
        )}
        {yapitlar.map((y) => {
          const aktif = y.id === aktifId;
          const ortak = { aktif };
          const ic = (() => { switch (y.tur) {
            case "tablo": return <ElektronikTablo key={y.id} yapitAd={y.ad} ornek={!!y.ornek} baslangic={y.ornek ? tohumCalisma : bosCalisma} maasTablosu={y.maas} onMaasToggle={(v) => maasToggle(y.id, v)} onKaynaklar={(k) => yayinla(y.id, k)} gelen={bekleyen[y.id] ?? null} onGelenTuket={() => tuket(y.id)} {...ortak} />;
            case "veri": return <VeriTablosu key={y.id} yapitAd={y.ad} maasTablosu={y.maas} onMaasToggle={(v) => maasToggle(y.id, v)} onKaynak={(k) => yayinla(y.id, k)} gelen={bekleyen[y.id] ?? null} onGelenTuket={() => tuket(y.id)} {...ortak} />;
            case "sayfa": return <SayfaYapiti key={y.id} baglam={baglam} {...ortak} />;
            case "beyaz": return <BeyazTahta key={y.id} baglam={baglam} {...ortak} />;
            case "pano": return <Pano key={y.id} baglam={baglam} {...ortak} />;
            case "python": if (WEB) return <div key={y.id} className="p-6 text-sm text-muted-foreground">Python betikleri sunucu sürümünde çalıştırılmaz (güvenlik nedeniyle). Bu yapıt yalnız masaüstü sürümünde çalışır; içeriği korunuyor.</div>;
              return <PythonBetigi key={y.id} yapitAd={y.ad} baglam={baglam} hedefler={yapitlar.filter((h) => h.tur === "veri" || h.tur === "tablo")} onAktar={aktar} ayar={kaynakAyar} onKaynak={(k) => yayinla(y.id, k)} onCikti={(c: BetikSonuc) => setPyMap((m) => ({ ...m, [y.id]: { yapitAd: y.ad, sonuc: c, tarih: new Date().toLocaleTimeString("tr-TR") } }))} {...ortak} />;
            case "senaryo": return <Senaryo key={y.id} yapitAd={y.ad} baglam={baglam} onKaynak={(k) => yayinla(y.id, k)} {...ortak} />;
            case "kontrol": return <VeriKontrol key={y.id} yapitAd={y.ad} baglam={baglam} onKaynak={(k) => yayinla(y.id, k)} {...ortak} />;
            case "karsilastir": return <Karsilastirma key={y.id} yapitAd={y.ad} baglam={baglam} onKaynak={(k) => yayinla(y.id, k)} {...ortak} />;
            case "liste": return <KontrolListesi key={y.id} yapitAd={y.ad} onKaynak={(k) => yayinla(y.id, k)} {...ortak} />;
          } })();
          return <YapitBaglami.Provider key={y.id} value={y.id}>{ic}</YapitBaglami.Provider>;
        })}
      </div>

      <Dialog open={picker} onOpenChange={setPicker}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Eklenecek yapıt</DialogTitle><DialogDescription>Yapıtlar birbirinin tablolarını kaynak olarak kullanır.</DialogDescription></DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {TURLER.filter((t) => !(WEB && t.tur === "python")).map((t) => (
              <button key={t.tur} type="button" onClick={() => ekle(t.tur)} className="flex items-start gap-3 rounded-md border bg-card p-3 text-left hover:border-primary hover:bg-accent">
                <t.ikon className="mt-0.5 size-5 shrink-0 text-primary" /><div><div className="text-sm font-medium">{t.ad}</div><div className="text-xs text-muted-foreground">{t.aciklama}</div></div>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => ekle("tablo", true)} className="flex items-center gap-3 rounded-md border border-dashed p-3 text-left text-xs hover:bg-accent">
            <Wallet className="size-4 text-primary" /><div><b>Örnek maaş çalışması</b> · hazır elektronik tablo (uydurma veri, görünümler ve gizli satır özellikleriyle); maaş tablosu olarak işaretli gelir</div>
          </button>
        </DialogContent>
      </Dialog>
    </div>
    </DepoBaglami.Provider>
  );
}


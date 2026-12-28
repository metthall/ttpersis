/**
 * Zirve karşılaştırması (Faz 10): Zirve bordro Excel'i ile programın bordrosu kişi-ay bazında; alan uyum oranları, ay özeti,
 * olası fark nedenleri ve ayrıntı tablosu. Tam yıl doğrulaması için Zirve puantajı programa aktarılabilir (yedek alınır).
 * Sütun eşleştirme penceresiyle farklı Excel düzenleri desteklenir; program başlıkları otomatik önerir.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { Columns3, FileSpreadsheet, FolderOpen, Import, RefreshCw, TriangleAlert } from "lucide-react";
import { ZIRVE_KARSILASTIRMA_ALANLARI, zirveZorunluEksikler } from "@bordro/db/zirve-alanlar";
import type { ZirveAlanEslesme, ZirveEslesme, ZirveSablon } from "@bordro/db/tipler";
import type { KarsilastirmaSonucu, ZirveDosyaOzeti, ZirveExcelDosyaOzeti } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { sablonEslesmeCikar, sablonEslesmeUygula, ZirveEslesmeTablosu, ZirveSablonCubugu } from "@/components/ZirveEslesmeTablosu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji, tl } from "@/lib/bicim";
import { yerSutunlariniSirala } from "@/lib/yer";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";

const AYAR = "bordro.karsilastirma";
const TOLERANSLAR = [
  { deger: "0", etiket: "Tam kuruş" },
  { deger: "100", etiket: "±1 TL" },
  { deger: "500", etiket: "±5 TL" },
];
const FILTRELER = [
  { deger: "FARKLAR", etiket: "Farklar ve eksikler" },
  { deger: "ISTISNA", etiket: "İşveren istisnası farkı" },
  { deger: "FARK", etiket: "Yalnız hesap farkı" },
  { deger: "YALNIZ ZİRVE", etiket: "Yalnız Zirve'de" },
  { deger: "YALNIZ PROGRAM", etiket: "Yalnız programda" },
  { deger: "TUMU", etiket: "Tümü" },
];
interface Ayar { anahtar: string | null; bas: string | null; son: string | null; tolerans: string; filtre: string }
function ilkAyar(): Ayar {
  const v: Ayar = { anahtar: null, bas: null, son: null, tolerans: "100", filtre: "FARKLAR" };
  try {
    return { ...v, ...(JSON.parse(localStorage.getItem(AYAR) ?? "{}") as Partial<Ayar>) };
  } catch {
    return v;
  }
}
const yuzde = (u: number, t: number) => (t ? `%${((100 * u) / t).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}` : "—");

const satirYeri = (r: Record<string, unknown>) => ({ sgk: r.sube as string | null, kadro: r.lokasyon as string | null });
export default function Karsilastirma() {
  const { firma, git, firmaSec } = useCalisma();
  // Firmalar iç içe çalışır: Zirve ekranı "Tüm firmalar" ile açılır; kullanıcı firma seçerse seçtiği kalır.
  useEffect(() => { firmaSec(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const saltOkunur = useSaltOkunur();
  const [ayar, setAyar] = useState(ilkAyar);
  const [hamDosya, setHamDosya] = useState<ZirveExcelDosyaOzeti | null>(null);
  const [baslikSatiri, setBaslikSatiri] = useState("1");
  const [eslesme, setEslesme] = useState<ZirveEslesme>({});
  const [eslemeAcik, setEslemeAcik] = useState(false);
  const [sablonlar, setSablonlar] = useState<ZirveSablon[]>([]);
  const [sablonAdi, setSablonAdi] = useState("");
  const [dosya, setDosya] = useState<ZirveDosyaOzeti | null>(null);
  const [sonuc, setSonuc] = useState<KarsilastirmaSonucu | null>(null);
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [aktarOnay, setAktarOnay] = useState(false);
  const degis = (d: Partial<Ayar>) => setAyar((x) => ({ ...x, ...d }));

  useEffect(() => {
    try { localStorage.setItem(AYAR, JSON.stringify(ayar)); } catch { /* yok */ }
  }, [ayar]);

  const sablonlariYukle = useCallback(async () => {
    const liste = await window.api["aktarim:eslesmeler"]();
    setSablonlar(liste.filter((s) => s.tur === "karsilastirma"));
  }, []);
  useEffect(() => void sablonlariYukle().catch((e) => toast.error(hataMesaji(e))), [sablonlariYukle]);

  const zirveVerisiYukle = useCallback(async (yol: string, sayfa: string, baslikSatir: number, e: ZirveEslesme) => {
    setMesgul("Zirve Excel'i okunuyor…");
    try {
      const d = await window.api["zirve:oku"](yol, { sayfa, baslikSatiri: baslikSatir, eslesme: e });
      setDosya(d);
      setAyar((x) => ({
        ...x, anahtar: yol,
        bas: x.bas && d.donemler.includes(x.bas) ? x.bas : (d.donemler[0] ?? null),
        son: x.son && d.donemler.includes(x.son) ? x.son : (d.donemler.at(-1) ?? null),
      }));
    } catch (err) {
      setDosya(null);
      setSonuc(null);
      toast.error(hataMesaji(err));
    } finally {
      setMesgul(null);
    }
  }, []);

  const dosyaAc = useCallback(async (
    yol: string,
    sayfa?: string,
    baslikSatir = 1,
    esle?: (h: ZirveExcelDosyaOzeti) => ZirveEslesme,
  ) => {
    setMesgul("Excel başlıkları okunuyor…");
    try {
      const h = await window.api["zirve:dosyaOku"](yol, sayfa, baslikSatir);
      setHamDosya(h);
      setBaslikSatiri(String(h.baslikSatiri));
      const aktifEslesme = esle ? esle(h) : h.oneri;
      setEslesme(aktifEslesme);
      setAyar((x) => ({ ...x, anahtar: yol }));
      const eksikler = zirveZorunluEksikler("karsilastirma", aktifEslesme);
      if (eksikler.length) {
        setDosya(null);
        setSonuc(null);
        setEslemeAcik(true);
        toast.warning(`Sütun eşleştirme gerekli (${eksikler.join(", ")})`);
      } else {
        await zirveVerisiYukle(yol, h.sayfa, h.baslikSatiri, aktifEslesme);
      }
    } catch (e) {
      setHamDosya(null);
      setDosya(null);
      setSonuc(null);
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(null);
    }
  }, [zirveVerisiYukle]);

  // Son dosya: uygulama açılışında yeniden okunur (veri yalnız ana süreç belleğinde tutulur)
  useEffect(() => {
    if (ayar.anahtar && !hamDosya) void dosyaAc(ayar.anahtar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const karsilastir = useCallback(async () => {
    if (!dosya || !ayar.bas || !ayar.son) return;
    setMesgul("Karşılaştırılıyor…");
    try {
      setSonuc(await window.api["zirve:karsilastir"](firma?.id ?? null, dosya.anahtar, { bas: ayar.bas, son: ayar.son, toleransKurus: Number(ayar.tolerans) }));
    } catch (e) {
      setSonuc(null);
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(null);
    }
  }, [firma, dosya, ayar.bas, ayar.son, ayar.tolerans]);
  useEffect(() => { void karsilastir(); }, [karsilastir]);

  const sec = async () => {
    const yol = await window.api["dosya:excelSec"]();
    if (yol) await dosyaAc(yol);
  };

  const zorunluEksikler = useMemo(
    () => (hamDosya ? zirveZorunluEksikler("karsilastirma", eslesme) : []),
    [hamDosya, eslesme],
  );

  const alanDegistir = (alan: string, deger: ZirveAlanEslesme | null) => {
    setEslesme((e) => {
      const y = { ...e };
      if (deger) y[alan] = deger;
      else delete y[alan];
      return y;
    });
  };

  const sablonUygula = async (ad: string) => {
    const s = sablonlar.find((x) => x.ad === ad);
    if (!s || !ayar.anahtar || !hamDosya) return;
    setSablonAdi(s.ad);
    const cevir = (h: ZirveExcelDosyaOzeti) => {
      const { eslesme: e, eksik } = sablonEslesmeUygula(s, h.basliklar);
      if (eksik.length) toast.warning(`Dosyada bulunamayan sütunlar: ${eksik.join(", ")}`);
      return e;
    };
    if (s.baslikSatiri !== hamDosya.baslikSatiri) await dosyaAc(ayar.anahtar, hamDosya.sayfa, s.baslikSatiri, cevir);
    else setEslesme(cevir(hamDosya));
  };

  const sablonKaydet = async () => {
    if (!hamDosya || !sablonAdi.trim()) return;
    try {
      await window.api["aktarim:eslesmeKaydet"]({
        ad: sablonAdi.trim(),
        tur: "karsilastirma",
        baslikSatiri: hamDosya.baslikSatiri,
        eslesme: sablonEslesmeCikar(eslesme, hamDosya.basliklar),
      });
      await sablonlariYukle();
      toast.success(`Eşleştirme şablonu kaydedildi: ${sablonAdi.trim()}`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sablonSil = async () => {
    try {
      await window.api["aktarim:eslesmeSil"]("karsilastirma", sablonAdi);
      setSablonAdi("");
      await sablonlariYukle();
      toast.success("Eşleştirme şablonu silindi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const eslesmeUygula = async () => {
    if (!ayar.anahtar || !hamDosya || zorunluEksikler.length) return;
    setEslemeAcik(false);
    await zirveVerisiYukle(ayar.anahtar, hamDosya.sayfa, hamDosya.baslikSatiri, eslesme);
  };

  const aktar = async () => {
    if (!firma || !dosya || !ayar.bas || !ayar.son) return;
    setMesgul("Zirve puantajı aktarılıyor…");
    try {
      const donemler = dosya.donemler.filter((d) => d >= ayar.bas! && d <= ayar.son!);
      const r = await window.api["zirve:puantajAktar"](firma.id, dosya.anahtar, donemler);
      const toplam = r.aylar.reduce((t, a) => t + a.aktarilan, 0);
      const kilitli = r.aylar.filter((a) => a.durum.startsWith("Kilitli")).map((a) => a.donem);
      toast.success(`${r.aylar.length - kilitli.length} ay, ${toplam} kişi-ay puantajı aktarıldı`);
      if (kilitli.length) {
        toast.warning(`Kilitli olduğu için aktarılmadı: ${kilitli.join(", ")}. Bu aylar için önce Aylık Bordro'da kilidi açıp aktarımı tekrarlayın.`,
          { duration: 15_000 });
      }
      for (const u of r.uyarilar) toast.warning(u);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(null);
    }
    await karsilastir();
  };

  const excel = async () => {
    if (!sonuc) return;
    try {
      if (await window.api["rapor:excel"](firma?.id ?? null, sonuc.tablo)) toast.success("Excel dosyası kaydedildi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  // Üst çubuktaki Gösterim (SGK / Kadro lokasyon): süzgeç seçenekleri ve sütun sırası ona göre; eşleştirme ve hesap değişmez
  const { gosterim } = useCalisma();
  const yerler = useMemo(() => (sonuc?.tablo.satirlar ?? []).map(satirYeri), [sonuc]);
  const { gecer, secici: yerSecici } = useYerSuzgeci(yerler);
  const satirlar = useMemo(() => {
    const t = (sonuc?.tablo.satirlar ?? []).filter((r) => gecer(satirYeri(r)));
    if (ayar.filtre === "ISTISNA") return t.filter((r) => Number(r.f_isverenIstisna ?? 0) !== 0);
    if (ayar.filtre === "TUMU") return t;
    if (ayar.filtre === "FARKLAR") return t.filter((r) => r.durum !== "AYNI");
    return t.filter((r) => r.durum === ayar.filtre);
  }, [sonuc, ayar.filtre, gecer]);

  const kolonlar = useMemo<ColDef[]>(() => yerSutunlariniSirala(sonuc?.tablo.kolonlar ?? [], (k) => k.alan, "sube", "lokasyon", gosterim).map((k) => ({
    field: k.alan, headerName: k.baslik, pinned: k.alan === "donem" || k.alan === "personel" ? "left" : undefined,
    ...(k.tur === "para"
      ? { type: "rightAligned", cellClass: ["tabular", "ag-right-aligned-cell"], width: 135,
          valueFormatter: (p: { value: unknown }) => (p.value == null ? "" : tl(p.value as string)),
          comparator: (a: unknown, b: unknown) => Number(a ?? 0) - Number(b ?? 0),
          ...(k.alan.startsWith("f_") ? { cellStyle: (p: { value: unknown }) => (Number(p.value ?? 0) !== 0 ? { color: "var(--destructive)" } : null) } : {}) }
      : k.tur === "sayi" ? { type: "rightAligned", cellClass: ["tabular", "ag-right-aligned-cell"], width: 95 }
      : k.alan === "donem" ? { width: 95 }
      : k.alan === "durum" ? { width: 130 }
      : k.alan === "tc" || k.alan === "sube" ? { width: 120 }
      : k.alan === "lokasyon" ? { width: 150 }
      : { minWidth: 160, flex: 1 }),
  })), [sonuc, gosterim]);

  const aylar = dosya?.donemler.map((d) => ({ deger: d, etiket: d })) ?? [];
  const nedenler = Object.entries(sonuc?.nedenler ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => void sec()} disabled={!!mesgul}><FolderOpen /> Zirve Excel'i seç</Button>
        {hamDosya && (
          <Button size="sm" variant="outline" onClick={() => setEslemeAcik(true)} disabled={!!mesgul}>
            <Columns3 /> Sütun eşleştirme
          </Button>
        )}
        {dosya && (
          <>
            <span className="text-xs text-muted-foreground" title={dosya.anahtar}>
              {dosya.dosya} · {dosya.satirSayisi} satır · {dosya.kisiSayisi} kişi
            </span>
            <Secim className="w-32" deger={ayar.bas} degisti={(v) => degis({ bas: v })} secenekler={aylar} />
            <span className="text-muted-foreground">–</span>
            <Secim className="w-32" deger={ayar.son} degisti={(v) => degis({ son: v })} secenekler={aylar} />
            <Secim className="w-32" deger={ayar.tolerans} degisti={(v) => v && degis({ tolerans: v })} secenekler={TOLERANSLAR} />
            <Button size="icon" variant="outline" className="size-8" onClick={() => void karsilastir()} title="Yeniden karşılaştır" disabled={!!mesgul}><RefreshCw /></Button>
          </>
        )}
        {mesgul && <span className="text-xs text-muted-foreground">{mesgul}</span>}
        {!firma && <span className="text-xs text-muted-foreground">Tüm firmalar: her satır o ay açık kartı olan firmayla eşleşir</span>}
        <div className="flex-1" />
        {dosya?.puantajli && !saltOkunur && (
          <Button size="sm" variant="outline" onClick={() => setAktarOnay(true)} disabled={!!mesgul || !firma}
            title={firma ? "Zirve'nin prim günü, fazla mesai, ödeme ve kesintilerini programa yazar (tam yıl doğrulaması)" : "Puantaj aktarımı için tek bir firma seçin (Tüm firmalar seçiliyken yalnız karşılaştırılır)"}>
            <Import /> Zirve puantajını aktar
          </Button>
        )}
        <Button size="sm" onClick={() => void excel()} disabled={!sonuc?.tablo.satirlar.length}><FileSpreadsheet /> Excel</Button>
      </div>

      {!dosya && !mesgul && (
        <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
          Zirve'den alınan bordro Excel'ini seçin. Sütunlar otomatik tahmin edilir; gerekirse "Sütun eşleştirme" ile düzenleyebilirsiniz.
          Kişiler firmadaki personelle TC kimlik numarasıyla eşleşir; her kişi-ay için brüt, SGK, GV, damga, net ve işveren tutarları programın bordrosuyla karşılaştırılır.
        </div>
      )}

      {sonuc && (
        <>
          {sonuc.uyarilar.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
              {sonuc.uyarilar.map((u) => <div key={u} className="flex gap-1.5"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{u}</div>)}
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="rounded-md border p-3">
              <div className="mb-2 text-xs font-semibold">Alan uyumu</div>
              <table className="w-full text-xs tabular">
                <tbody>
                  {sonuc.ozet.map((o) => (
                    <tr key={o.alan} className={o.uyan < o.toplam ? "text-foreground" : "text-muted-foreground"}>
                      <td className="py-0.5">{o.baslik}</td>
                      <td className="text-right">{yuzde(o.uyan, o.toplam)}</td>
                      <td className="w-20 text-right text-muted-foreground">{o.toplam - o.uyan} fark</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-md border p-3">
              <div className="mb-2 text-xs font-semibold">Aylar</div>
              <table className="w-full text-xs tabular">
                <thead className="text-muted-foreground">
                  <tr><th className="text-left font-normal">Ay</th><th className="text-right font-normal">Aynı</th><th className="text-right font-normal">Fark</th>
                    <th className="text-right font-normal" title="Yalnız Zirve'de">Z</th><th className="text-right font-normal" title="Yalnız programda">P</th></tr>
                </thead>
                <tbody>
                  {sonuc.aylar.map((a) => (
                    <tr key={a.donem}>
                      <td className="py-0.5">{a.donem}</td>
                      <td className="text-right">{a.ayni}/{a.eslesen}</td>
                      <td className="text-right">{a.farkli + a.hatali || ""}</td>
                      <td className="text-right">{a.yalnizZirve || ""}</td>
                      <td className="text-right">{a.yalnizProgram || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-md border p-3">
              <div className="mb-2 text-xs font-semibold">Olası nedenler (kişi-ay)</div>
              {nedenler.length ? (
                <table className="w-full text-xs tabular">
                  <tbody>{nedenler.map(([n, s]) => <tr key={n}><td className="py-0.5">{n}</td><td className="text-right">{s}</td></tr>)}</tbody>
                </table>
              ) : <div className="text-xs text-muted-foreground">Fark yok.</div>}
              <p className="mt-2 text-[11px] text-muted-foreground">
                Neden tahminidir: önce girdi farkları (gün, grup, ücret, devir) aranır; hiçbiri yoksa "hesap farkı" sayılır.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {yerSecici}
            <Secim className="w-52" deger={ayar.filtre} degisti={(v) => v && degis({ filtre: v })} secenekler={FILTRELER} />
            <span className="text-xs text-muted-foreground">{satirlar.length} satır</span>
          </div>
        </>
      )}
      {sonuc ? (
        <VeriTablosu
          baslik="Zirve Karşılaştırma Ayrıntısı"
          aramaYerTutucu="Ad, TC, dönem, neden ara…"
          rowData={satirlar}
          columnDefs={kolonlar}
          defaultColDef={{ sortable: true, filter: true, resizable: true }}
          overlayNoRowsTemplate="Fark yok"
        />
      ) : (
        <div className="min-h-0 flex-1" />
      )}

      {hamDosya && (
        <Dialog open={eslemeAcik} onOpenChange={setEslemeAcik}>
          <DialogContent className="flex h-[86vh] max-w-5xl flex-col sm:max-w-5xl">
            <DialogHeader>
              <DialogTitle>Zirve Karşılaştırma — Sütun Eşleştirme</DialogTitle>
              <DialogDescription>
                {hamDosya.dosya} ({hamDosya.satirSayisi.toLocaleString("tr-TR")} satır) · Program başlıkları otomatik önerdi; değişikliklerinizi yapıp uygulayabilirsiniz.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/30 px-3 py-2 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="text-muted-foreground">Sayfa:</span>
                <Secim
                  className="w-36"
                  deger={hamDosya.sayfa}
                  secenekler={hamDosya.sayfalar}
                  degisti={(v) => v && ayar.anahtar && v !== hamDosya.sayfa && void dosyaAc(ayar.anahtar, v, hamDosya.baslikSatiri)}
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-muted-foreground">Başlık satırı:</span>
                <Input
                  className="h-8 w-16"
                  inputMode="numeric"
                  value={baslikSatiri}
                  onChange={(e) => setBaslikSatiri(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  onBlur={() => {
                    const n = Number(baslikSatiri);
                    if (ayar.anahtar && Number.isInteger(n) && n >= 1 && n !== hamDosya.baslikSatiri) {
                      void dosyaAc(ayar.anahtar, hamDosya.sayfa, n);
                    } else {
                      setBaslikSatiri(String(hamDosya.baslikSatiri));
                    }
                  }}
                />
              </label>
              <ZirveSablonCubugu
                sablonlar={sablonlar}
                sablonAdi={sablonAdi}
                setSablonAdi={setSablonAdi}
                sablonUygula={sablonUygula}
                sablonKaydet={sablonKaydet}
                sablonSil={sablonSil}
                oneriyeSifirla={() => {
                  setSablonAdi("");
                  setEslesme(hamDosya.oneri);
                }}
                eslesmeVar={Object.keys(eslesme).length > 0}
                saltOkunur={saltOkunur}
              />
            </div>

            {zorunluEksikler.length > 0 && (
              <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
                Devam etmek için zorunlu alanları eşleştirin: <b>{zorunluEksikler.join(", ")}</b>
              </div>
            )}

            <ZirveEslesmeTablosu
              alanlar={ZIRVE_KARSILASTIRMA_ALANLARI}
              dosya={hamDosya}
              eslesme={eslesme}
              oneri={hamDosya.oneri}
              degisti={alanDegistir}
            />

            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setEslemeAcik(false)}>Vazgeç</Button>
              <Button size="sm" onClick={() => void eslesmeUygula()} disabled={zorunluEksikler.length > 0 || !!mesgul}>
                Uygula ve karşılaştır
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Onay
        acik={aktarOnay}
        kapat={() => setAktarOnay(false)}
        baslik="Zirve puantajı programa aktarılsın mı?"
        aciklama={<>
          {ayar.bas} – {ayar.son} aylarında, Excel'deki kişilerin prim günü, fazla mesai, ödeme ve avans/icra/BES kesintileri
          programın puantajına yazılır; o ayların mevcut puantaj girişlerinin yerine geçer. Kilitli aylar atlanır. Önce otomatik yedek
          alınır. Bu işlem tam yıl doğrulaması içindir; gerçek kullanımda puantajı programda girin.
        </>}
        onayMetni="Aktar"
        onayla={aktar}
      />
    </div>
  );
}

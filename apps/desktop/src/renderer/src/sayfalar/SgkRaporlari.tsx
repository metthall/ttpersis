/**
 * SGK İş Göremezlik Raporları: Veri Kaynakları'nda "SGK iş göremezlik raporları" hedefli klasöre düşen resmî raporlar (PDF; taranmışsa OCR) tablo olarak görünür.
 * Tablo sıralanır ve süzülür; seçilen raporlar kullanıcı onayıyla İzin & Avans'a RAPOR izni olarak aktarılır (puantaja ve bordroya doğrudan yazılmaz);
 * görünen tablo Excel ve PDF olarak alınır. İzin aralığı: başlangıç = hastane yatışı varsa o, yoksa raporun başlangıcı; bitiş = raporda yazan bitiş (işbaşı ertesi gün).
 * Eski kurala göre (bitiş 1 gün eksik) aktarılmış izinler "Eski aktarımları düzelt" ile listelenip onayla düzeltilir; elle değişmiş ve kilitli aydakilere dokunulmaz.
 * Yeni dosya geldikçe yalnız yeni dosyalar okunur (sunucu artımlı çalışır); aynı rapor ikinci kez gelirse çift satır olmaz.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, CalendarCheck, CalendarPlus, FileSpreadsheet, FileText, FileWarning, RefreshCw } from "lucide-react";
import type { RaporTablosu, SgkRaporAktarimSonucu, SgkRaporDosyasi, SgkRaporSatiri } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useYerSuzgeci } from "@/components/YerSuzgeci";
import { yerSutunlariniSirala } from "@/lib/yer";
import { useCalisma } from "../calisma";

const tarihYaz = (t: string | null) => (t ? t.split("-").reverse().join(".") : "");
interface Kolon { k: string; b: string; d: (r: SgkRaporSatiri) => string | number | null; tur: "metin" | "tarih" | "sayi"; sinif?: string }
const alan = "h-8 rounded-md border border-input bg-background px-2 text-sm";

/** Raporun yeri: eşleşen personel kartlarının sonuncusunun SGK şubesi ve kadro lokasyonu */
const satirYeri = (r: SgkRaporSatiri) => { const p = r.personel.at(-1); return { sgk: p?.subeAd ?? null, kadro: p?.lokasyonAd ?? null }; };

export default function SgkRaporlari() {
  const { firmalar } = useCalisma();
  const isleyebilir = islemIzni("kaynak.isle");
  const [bas, setBas] = useState(""), [bit, setBit] = useState(""), [tc, setTc] = useState("");
  const [firmaId, setFirmaId] = useState<number | null>(null);
  const [eslesmeyen, setEslesmeyen] = useState(false);
  const [satirlar, setSatirlar] = useState<SgkRaporSatiri[] | null>(null);
  const [kesildi, setKesildi] = useState(false);
  const [dosyalar, setDosyalar] = useState<SgkRaporDosyasi[]>([]);
  const [mesgul, setMesgul] = useState(false);
  const [ara, setAra] = useState(""), [durum, setDurum] = useState(""), [vaka, setVaka] = useState("");
  const [aktarim, setAktarim] = useState<"" | "bekleyen" | "aktarilan">(""), [yatisli, setYatisli] = useState(false);
  const [sira, setSira] = useState<{ k: string; art: boolean } | null>(null);
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [plan, setPlan] = useState<SgkRaporAktarimSonucu | null>(null), [sonuc, setSonuc] = useState<SgkRaporAktarimSonucu | null>(null);
  const [mod, setMod] = useState<"aktar" | "duzelt">("aktar"), [duzeltIdler, setDuzeltIdler] = useState<number[]>([]);

  const yukle = useCallback(async () => {
    const [r, d] = await Promise.all([
      window.api["sgkrapor:liste"]({ bas: bas || null, bit: bit || null, tc: tc.trim() || null, firmaId, eslesmeyen }),
      window.api["sgkrapor:dosyalar"]().catch(() => [] as SgkRaporDosyasi[]),
    ]);
    setSatirlar(r.satirlar); setKesildi(r.kesildi); setDosyalar(d);
  }, [bas, bit, tc, firmaId, eslesmeyen]);
  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
    const t = setInterval(() => { if (!document.hidden) void yukle().catch(() => undefined); }, 30_000);   // yeni gelen raporlar kendiliğinden görünsün
    return () => clearInterval(t);
  }, [yukle]);

  const sorunlu = useMemo(() => dosyalar.filter((d) => d.not), [dosyalar]);
  const kaynaklar = useMemo(() => [...new Set(sorunlu.map((d) => d.kaynakId))], [sorunlu]);
  const yenidenOku = async () => {
    setMesgul(true);
    try { let n = 0; for (const id of kaynaklar) n += await window.api["sgkrapor:yenidenOku"](id); toast.success(`${n} dosya yeniden denendi`); await yukle(); }
    catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const { gosterim } = useCalisma();
  const adlar = (r: SgkRaporSatiri) => (r.personel.length ? r.personel.map((p) => p.ad).join(", ") : "Eşleşmedi");
  const kolonlar: Kolon[] = useMemo(() => [
    { k: "tc", b: "TC", d: (r) => r.tc, tur: "metin", sinif: "whitespace-nowrap font-mono text-xs" },
    { k: "personel", b: "Personel kartı", d: adlar, tur: "metin" },
    ...yerSutunlariniSirala<Kolon>([
      { k: "sube", b: "SGK şubesi", d: (r) => satirYeri(r).sgk ?? "", tur: "metin" },
      { k: "lokasyon", b: "Kadro lokasyon", d: (r) => satirYeri(r).kadro ?? "", tur: "metin" },
    ], (c) => c.k, "sube", "lokasyon", gosterim),
    { k: "adSoyad", b: "Ad soyad (SGK)", d: (r) => r.adSoyad ?? "", tur: "metin", sinif: "text-muted-foreground" },
    { k: "baslama", b: "Başlangıç", d: (r) => r.baslama, tur: "tarih" },
    { k: "bitis", b: "Bitiş", d: (r) => r.bitis, tur: "tarih" },
    { k: "gun", b: "Gün", d: (r) => r.gun, tur: "sayi", sinif: "text-right font-semibold" },
    { k: "vaka", b: "Vaka", d: (r) => r.vaka ?? "", tur: "metin" },
    { k: "raporDurumu", b: "Durum", d: (r) => r.raporDurumu ?? "", tur: "metin" },
    { k: "yatis", b: "Yatış", d: (r) => r.yatis, tur: "tarih" },
    { k: "cikis", b: "Çıkış", d: (r) => r.cikis, tur: "tarih" },
    { k: "izinBaslangic", b: "İzin başı", d: (r) => r.izinBaslangic, tur: "tarih" },
    { k: "izinBitis", b: "İzin sonu", d: (r) => r.izinBitis, tur: "tarih" },
    { k: "izinGun", b: "İzin günü", d: (r) => r.izinGun, tur: "sayi", sinif: "text-right font-semibold" },
    { k: "izinId", b: "İzin kaydı", d: (r) => (r.izinId ? ({ GUNCEL: "Aktarıldı", ESKI_KURAL: "Bitişi eksik", ELLE: "Elle değişmiş" } as const)[r.izinDurum ?? "GUNCEL"] : ""), tur: "metin" },
    { k: "takipNo", b: "Takip no / sıra", d: (r) => `${r.takipNo}${r.siraNo ? ` / ${r.siraNo}` : ""}`, tur: "metin", sinif: "whitespace-nowrap font-mono text-xs" },
    { k: "tesisKodu", b: "Tesis", d: (r) => r.tesisKodu ?? "", tur: "metin", sinif: "font-mono text-xs" },
    { k: "dosya", b: "Dosya", d: (r) => `${r.dosya}${r.okuma === "OCR" ? " (OCR)" : ""}`, tur: "metin", sinif: "max-w-48 truncate text-xs text-muted-foreground" },
  ], [gosterim]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { gecer, secici: yerSecici } = useYerSuzgeci(useMemo(() => (satirlar ?? []).map(satirYeri), [satirlar]));
  const durumlar = useMemo(() => [...new Set((satirlar ?? []).map((r) => r.raporDurumu).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "tr")), [satirlar]);
  const vakalar = useMemo(() => [...new Set((satirlar ?? []).map((r) => r.vaka).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "tr")), [satirlar]);
  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    let l = (satirlar ?? []).filter((r) => (!q || [r.tc, adlar(r), r.adSoyad, r.takipNo, r.dosya, r.tesisKodu].some((x) => x?.toLocaleLowerCase("tr").includes(q)))
      && (!durum || r.raporDurumu === durum) && (!vaka || r.vaka === vaka) && (!yatisli || !!r.yatis)
      && (aktarim === "" || (aktarim === "aktarilan") === !!r.izinId) && gecer(satirYeri(r)));
    const kol = sira && kolonlar.find((c) => c.k === sira.k);
    if (kol) {
      const y = sira!.art ? 1 : -1;
      l = [...l].sort((a, b) => {
        const x = kol.d(a), z = kol.d(b);
        if (x === null || x === "") return z === null || z === "" ? 0 : 1;   // boşlar yönden bağımsız sonda
        if (z === null || z === "") return -1;
        return (typeof x === "number" && typeof z === "number" ? x - z : String(x).localeCompare(String(z), "tr", { numeric: true })) * y;
      });
    }
    return l;
  }, [satirlar, ara, durum, vaka, yatisli, aktarim, sira, kolonlar, gecer]);   // eslint-disable-line react-hooks/exhaustive-deps
  const gunToplam = gorunen.reduce((n, r) => n + (r.gun ?? 0), 0);
  const secilebilir = (r: SgkRaporSatiri) => !r.izinId && r.personel.length > 0 && r.izinGun !== null;
  const gorunenSecili = gorunen.filter((r) => secili.has(r.id));
  const tumunuSec = (ac: boolean) => setSecili((o) => { const n = new Set(o); for (const r of gorunen) if (secilebilir(r)) { if (ac) n.add(r.id); else n.delete(r.id); } return n; });
  const sirala = (k: string) => setSira((o) => (o?.k !== k ? { k, art: true } : o.art ? { k, art: false } : null));

  const tablo = (): RaporTablosu => ({
    baslik: "SGK İş Göremezlik Raporları",
    kolonlar: kolonlar.map((c) => ({ alan: c.k, baslik: c.b, tur: c.tur })),
    satirlar: gorunen.map((r) => Object.fromEntries(kolonlar.map((c) => [c.k, c.d(r)]))),
    toplam: null,
    uyarilar: [`${gorunen.length} rapor, toplam rapor günü ${gunToplam}. Sağlık verisidir; paylaşırken dikkat edin.`],
  });
  // PDF kâğıda sığsın diye teknik sütunlar (tesis, dosya adı) çıkmaz; Excel'de hepsi vardır
  const PDF_DISI = new Set(["tesisKodu", "dosya"]);
  const cikti = async (bicim: "rapor:excel" | "rapor:pdf") => {
    try { if (await (bicim === "rapor:pdf" ? window.api[bicim](firmaId, tablo(), kolonlar.filter((c) => !PDF_DISI.has(c.k)).map((c) => c.k)) : window.api[bicim](firmaId, tablo()))) toast.success(bicim === "rapor:excel" ? "Excel dosyası hazırlandı" : "PDF dosyası hazırlandı"); }
    catch (e) { toast.error(hataMesaji(e)); }
  };
  const duzeltilecekler = useMemo(() => (satirlar ?? []).filter((r) => r.izinDurum === "ESKI_KURAL" || r.izinDurum === "ELLE"), [satirlar]);
  const duzeltOnizle = async () => {
    setMesgul(true); setSonuc(null); setMod("duzelt");
    try { const ids = duzeltilecekler.map((r) => r.id); setDuzeltIdler(ids); setPlan(await window.api["sgkrapor:izinDuzelt"](ids, true)); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const duzeltUygula = async () => {
    setMesgul(true);
    try {
      const r = await window.api["sgkrapor:izinDuzelt"](duzeltIdler, false);
      setSonuc(r); setPlan(null);
      toast[r.eklenen ? "success" : "info"](`${r.eklenen} izin düzeltildi${r.atlanan ? `, ${r.atlanan} kayda dokunulmadı` : ""}`);
      await yukle();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const aktarOnizle = async () => {
    setMesgul(true); setSonuc(null); setMod("aktar");
    try { setPlan(await window.api["sgkrapor:izneAktar"](gorunenSecili.map((r) => r.id), true)); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const aktarUygula = async () => {
    setMesgul(true);
    try {
      const r = await window.api["sgkrapor:izneAktar"](gorunenSecili.map((x) => x.id), false);
      setSonuc(r); setPlan(null); setSecili(new Set());
      toast[r.eklenen ? "success" : "info"](`${r.eklenen} izin eklendi${r.atlanan ? `, ${r.atlanan} rapor atlandı` : ""}`);
      await yukle();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-5">
      <div>
        <h1 className="text-lg font-semibold">SGK İş Göremezlik Raporları</h1>
        <p className="text-xs text-muted-foreground">
          Veri Kaynakları'nda "SGK iş göremezlik raporları" hedefli bir klasör tanımlayın; klasöre düşen PDF'ler okunur, yalnız yeni dosyalar taranır. Kişi TC ile eşleşir. İzne yalnız siz seçip onaylayınca yazılır (puantaja ve bordroya doğrudan yazılmaz). Sağlık verisidir.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs">Rapor bu tarihten sonra<input type="date" className={`${alan} mt-1 block`} value={bas} onChange={(e) => setBas(e.target.value)} /></label>
        <label className="text-xs">Bu tarihten önce<input type="date" className={`${alan} mt-1 block`} value={bit} onChange={(e) => setBit(e.target.value)} /></label>
        <label className="text-xs">TC<Input className="mt-1 h-8 w-40" inputMode="numeric" maxLength={11} value={tc} onChange={(e) => setTc(e.target.value.replace(/\D/g, ""))} /></label>
        <label className="text-xs">Firma<select className={`${alan} mt-1 block`} value={firmaId ?? ""} onChange={(e) => setFirmaId(e.target.value ? Number(e.target.value) : null)}><option value="">Tümü</option>{firmalar.map((f) => <option key={f.id} value={f.id}>{f.unvan}</option>)}</select></label>
        <div className="pb-0.5">{yerSecici}</div>
        <label className="flex items-center gap-2 pb-2 text-xs"><input type="checkbox" checked={eslesmeyen} onChange={(e) => setEslesmeyen(e.target.checked)} /> Yalnız personel kartı bulunamayanlar</label>
        <Button size="sm" variant="outline" className="mb-0.5" onClick={() => void yukle().catch((e) => toast.error(hataMesaji(e)))}><RefreshCw /> Yenile</Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs">Ara<Input className="mt-1 h-8 w-56" placeholder="ad, TC, takip no, dosya…" value={ara} onChange={(e) => setAra(e.target.value)} /></label>
        <label className="text-xs">Rapor durumu<select className={`${alan} mt-1 block`} value={durum} onChange={(e) => setDurum(e.target.value)}><option value="">Tümü</option>{durumlar.map((d) => <option key={d}>{d}</option>)}</select></label>
        <label className="text-xs">Vaka<select className={`${alan} mt-1 block`} value={vaka} onChange={(e) => setVaka(e.target.value)}><option value="">Tümü</option>{vakalar.map((d) => <option key={d}>{d}</option>)}</select></label>
        <label className="text-xs">İzne aktarım<select className={`${alan} mt-1 block`} value={aktarim} onChange={(e) => setAktarim(e.target.value as typeof aktarim)}><option value="">Tümü</option><option value="bekleyen">Aktarılmamış</option><option value="aktarilan">Aktarılmış</option></select></label>
        <label className="flex items-center gap-2 pb-2 text-xs"><input type="checkbox" checked={yatisli} onChange={(e) => setYatisli(e.target.checked)} /> Yalnız hastane yatışı olanlar</label>
        {(ara || durum || vaka || aktarim || yatisli || sira) && <Button size="sm" variant="ghost" className="mb-0.5" onClick={() => { setAra(""); setDurum(""); setVaka(""); setAktarim(""); setYatisli(false); setSira(null); }}>Süzgeçleri temizle</Button>}
        <div className="ml-auto flex gap-2 pb-0.5">
          <Button size="sm" variant="outline" disabled={!gorunen.length} onClick={() => void cikti("rapor:excel")}><FileSpreadsheet /> Excel</Button>
          <Button size="sm" variant="outline" disabled={!gorunen.length} onClick={() => void cikti("rapor:pdf")}><FileText /> PDF</Button>
          {duzeltilecekler.length > 0 && <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void duzeltOnizle()} title="Eski kurala göre aktarılmış izinlerin bitişini düzeltmek için önce liste çıkar"><CalendarCheck /> Eski aktarımları düzelt ({duzeltilecekler.length})</Button>}
          <Button size="sm" disabled={!gorunenSecili.length || mesgul} onClick={() => void aktarOnizle()} title="Seçilen raporlar İzin & Avans'a RAPOR izni olarak eklenir"><CalendarPlus /> İzne aktar ({gorunenSecili.length})</Button>
        </div>
      </div>

      {(plan || sonuc) && (() => {
        const p = plan ?? sonuc!;
        const duz = mod === "duzelt";
        const hazir = p.satirlar.filter((x) => x.durum === (duz ? "DUZELTILECEK" : "HAZIR")).length;
        const etiket = { HAZIR: "Eklenecek", EKLENDI: "Eklendi", ZATEN: "Zaten var", ATLANDI: "Atlandı", HATA: "Eklenemedi", DUZELTILECEK: "Düzeltilecek", DUZELTILDI: "Düzeltildi", GUNCEL: "Zaten güncel", ELLE: "Elle değişmiş: dokunulmaz", KILITLI: "Kilitli ay: dokunulmaz" } as const;
        const iyi = (d: string) => d === "EKLENDI" || d === "HAZIR" || d === "DUZELTILDI" || d === "DUZELTILECEK";
        return (
          <div className="rounded border bg-card p-3 text-xs" role="region" aria-label="İzne aktarım">
            <div className="mb-2 flex flex-wrap items-center gap-2 font-medium">
              {plan
                ? (duz ? `${hazir} izin düzeltilecek, ${p.satirlar.length - hazir} kayda dokunulmayacak` : `${hazir} rapor izne eklenecek, ${p.satirlar.length - hazir} rapor atlanacak ya da zaten bağlı`)
                : (duz ? `${sonuc!.eklenen} izin düzeltildi, ${sonuc!.atlanan} kayda dokunulmadı` : `${sonuc!.eklenen} izin eklendi, ${sonuc!.atlanan} rapor atlandı`)}
              <span className="font-normal text-muted-foreground">{duz ? "Bitiş, raporda yazan bitiş tarihine getirilir; işbaşı ertesi gün olur. Elle değiştirilmiş ve kilitli aydaki kayıtlar değişmez." : "Başlangıç: yatış varsa yatış, yoksa rapor başlangıcı. Bitiş: raporda yazan bitiş tarihi; işbaşı ertesi gün."}</span>
              <span className="ml-auto flex gap-2">
                {plan && <Button size="sm" disabled={mesgul || !hazir} onClick={() => void (duz ? duzeltUygula() : aktarUygula())}>{duz ? "Onayla ve düzelt" : "Onayla ve ekle"}</Button>}
                <Button size="sm" variant="outline" onClick={() => { setPlan(null); setSonuc(null); }}>{plan ? "Vazgeç" : "Kapat"}</Button>
              </span>
            </div>
            <table className="w-full"><thead className="text-left text-muted-foreground"><tr className="border-b"><th className="py-1 pr-3 font-medium">Personel</th><th className="pr-3 font-medium">İzin başı</th><th className="pr-3 font-medium">İzin sonu</th>{duz && <th className="pr-3 font-medium">Kayıttaki sonu</th>}<th className="pr-3 font-medium">Gün</th><th className="pr-3 font-medium">Durum</th></tr></thead>
              <tbody>{p.satirlar.map((x) => (
                <tr key={x.id} className="border-b last:border-0">
                  <td className="py-1 pr-3">{x.personel ?? "—"}</td><td className="pr-3 tabular-nums">{tarihYaz(x.baslangic)}</td><td className="pr-3 tabular-nums">{tarihYaz(x.bitis)}</td>{duz && <td className="pr-3 tabular-nums">{tarihYaz(x.eskiBitis ?? null)}</td>}<td className="pr-3 tabular-nums">{x.gun ?? ""}</td>
                  <td className={iyi(x.durum) ? "text-emerald-700 dark:text-emerald-400" : x.durum === "ZATEN" || x.durum === "GUNCEL" ? "" : "text-amber-700 dark:text-amber-400"}>{etiket[x.durum]}{x.mesaj ? `: ${x.mesaj}` : ""}</td>
                </tr>))}</tbody></table>
          </div>);
      })()}

      {sorunlu.length > 0 && (
        <div role="alert" className="rounded border border-amber-500/50 bg-amber-50 p-3 text-xs dark:bg-amber-950/30">
          <div className="mb-1 flex items-center gap-2 font-medium"><FileWarning className="size-4" /> {sorunlu.length} dosya okunamadı
            {isleyebilir && <Button size="sm" variant="outline" className="ml-auto" disabled={mesgul} onClick={() => void yenidenOku()}>Yeniden dene</Button>}</div>
          <ul className="space-y-0.5 text-muted-foreground">{sorunlu.slice(0, 8).map((d) => <li key={d.id}><span className="font-medium text-foreground">{d.ad}</span>: {d.not}</li>)}</ul>
          {sorunlu.some((d) => d.not?.startsWith("OCR_YOK")) && <p className="mt-1">Taranmış (resim) dosyalar için sunucuya OCR (tesseract) kurulması gerekir; metinli PDF'ler OCR istemez.</p>}
        </div>
      )}

      <div className="rounded border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-2 text-xs text-muted-foreground">
          <span>{satirlar ? `${gorunen.length} / ${satirlar.length} rapor` : "…"}{kesildi ? " (en yeni 2.000 gösteriliyor, süzgeci daraltın)" : ""}</span>
          <span>Toplam rapor günü: <b className="tabular-nums text-foreground">{gunToplam}</b></span>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr className="border-b">
              <th className="px-3 py-2"><input type="checkbox" aria-label="Görünenleri seç" checked={gorunen.some(secilebilir) && gorunen.filter(secilebilir).every((r) => secili.has(r.id))} onChange={(e) => tumunuSec(e.target.checked)} /></th>
              {kolonlar.map((c) => (
                <th key={c.k} className={`whitespace-nowrap px-3 py-2 font-medium ${c.tur === "sayi" ? "text-right" : ""}`} aria-sort={sira?.k === c.k ? (sira.art ? "ascending" : "descending") : "none"}>
                  <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => sirala(c.k)} title="Sıralamak için tıklayın">{c.b}{sira?.k === c.k && (sira.art ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button>
                </th>))}
            </tr></thead>
            <tbody>
              {gorunen.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-muted/40">
                  <td className="px-3 py-1.5"><input type="checkbox" aria-label="Raporu seç" disabled={!secilebilir(r)} title={r.izinId ? "Zaten izne aktarılmış" : !r.personel.length ? "Personel kartı eşleşmedi" : r.izinGun === null ? "Tarih eksik" : undefined} checked={secili.has(r.id)} onChange={(e) => setSecili((o) => { const n = new Set(o); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
                  {kolonlar.map((c) => {
                    const v = c.d(r);
                    return <td key={c.k} className={`px-3 py-1.5 ${c.tur !== "metin" ? "whitespace-nowrap tabular-nums" : ""} ${c.sinif ?? ""}`} title={c.k === "dosya" ? r.dosya : undefined}>
                      {c.k === "personel" && !r.personel.length ? <span className="text-amber-700 dark:text-amber-400">Eşleşmedi</span> : c.tur === "tarih" ? tarihYaz(v as string | null) : v}</td>;
                  })}
                </tr>))}
              {satirlar && !gorunen.length && <tr><td colSpan={kolonlar.length + 1} className="px-3 py-8 text-center text-muted-foreground">{satirlar.length ? "Süzgeçlere uyan rapor yok." : "Kayıtlı rapor yok. Veri Kaynakları'nda hedefi \"SGK Raporlu Günler\" olan bir klasör ekleyin."}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

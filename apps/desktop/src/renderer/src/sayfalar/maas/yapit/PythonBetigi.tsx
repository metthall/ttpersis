/**
 * Yapıt: Python betiği. Tüm tablolar `veri["Ad"]` (pandas), maaş tablosu `maas` olarak gelir. Çıktı: print, matplotlib şekilleri ve
 * DataFrame'ler (`sonuc`, `cikti["ad"]`). Çıktı tabloları başka yapıtlara kaynak olur, istenirse bir Tablo/Elektronik Tablo'ya aktarılır.
 */
import { useKalici } from "../kalici";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, Pencil, Play, Plus, RefreshCw, Send, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { KodEditoru, type KodEditoruAraci } from "./KodEditoru";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCalisma } from "../../../calisma";
import { kullaniciIzinleri } from "../../../moduller";
import { betikCalistirWeb } from "../../../web/betik-pyodide";
import type { BetikSonuc } from "../../../../../shared/api";
import { KAYNAK_TURLERI, type Baglam, type Kaynak, type YapitMeta } from "./tipler";

/** Kaynaklar panelinin sayfa düzeyindeki işlemleri: takma ad ve salt okunur modül verisi. */
export interface KaynakAyar {
  onTakma: (kaynakAd: string, takma: string) => string | null;
  onModulEkle: (ad: string, yil: number, ay: number, odeme: "TUMU" | "BIRINCI" | "IKINCI", firmaId?: number) => Promise<string | null>;
  onModulYenile: (id: string) => Promise<void>;
  onModulSil: (id: string) => void;
}

const ORNEKLER: Record<string, string> = {
  "Özet istatistik": `if maas is None:
    print("Önce bir tabloyu 'Maaş tablosu olarak işaretle' ile işaretleyin.")
else:
    sayisal = maas.select_dtypes("number")
    sonuc = sayisal.describe().round(2).reset_index()
    print(sonuc)
`,
  "Gruba göre toplam + grafik": `# İlk metin sütununa göre, ilk sayısal sütunun toplamı
grup = maas.select_dtypes("object").columns[0]
deger = maas.select_dtypes("number").columns[-1]
sonuc = maas.groupby(grup, as_index=False)[deger].sum().sort_values(deger, ascending=False)
plt.figure(figsize=(7, 3.5))
plt.bar(sonuc[grup], sonuc[deger], color="#f47d5c")
plt.title(f"{grup} bazında {deger}")
plt.xticks(rotation=20)
`,
  "Aykırı değerler (ortalama ± 2 sapma)": `deger = maas.select_dtypes("number").columns[-1]
ort, sap = maas[deger].mean(), maas[deger].std()
cikti["aykiri"] = maas[(maas[deger] - ort).abs() > 2 * sap]
cikti["ozet"] = maas[[deger]].describe().round(2).reset_index()
print(f"{len(cikti['aykiri'])} aykırı satır; ortalama {ort:,.0f}, sapma {sap:,.0f}")
`,
  "Zam simülasyonu (%10)": `deger = maas.select_dtypes("number").columns[-1]
s = maas.copy()
s["Zamlı"] = (s[deger] * 1.10).round(2)
s["Fark"] = (s["Zamlı"] - s[deger]).round(2)
sonuc = s
print("Toplam fark:", round(s["Fark"].sum(), 2))
`,
};
const ILK = `# Tablolar: veri["Ad"] (pandas DataFrame). Maaş tablosu olarak işaretli olan: maas
# pd, np, plt hazır. DataFrame çıktıları: sonuc = ... ya da cikti["ad"] = ... (başka yapıtlar bunları kaynak olarak görür)
${ORNEKLER["Özet istatistik"]}`;

export function PythonBetigi({ yapitAd, baglam, hedefler, onKaynak, onCikti, onAktar, aktif, ayar }: {
  yapitAd: string; baglam: Baglam; hedefler: YapitMeta[]; onKaynak: (k: Kaynak[]) => void; onCikti: (c: BetikSonuc) => void;
  onAktar: (hedef: string, k: Kaynak) => void; aktif: boolean; ayar: KaynakAyar;
}) {
  const { firma, firmalar } = useCalisma();
  const [mFirmaId, setMFirmaId] = useState<number | null>(null);
  const [duzenle, setDuzenle] = useState<string | null>(null);
  const [modulAcik, setModulAcik] = useState(false);
  const bugun = new Date();
  const [mYil, setMYil] = useState(bugun.getFullYear()); const [mAy, setMAy] = useState(bugun.getMonth() + 1);
  const [mOdeme, setMOdeme] = useState<"TUMU" | "BIRINCI" | "IKINCI">("TUMU");
  const [mAd, setMAd] = useState(""); const [mHata, setMHata] = useState<string | null>(null); const [mBekle, setMBekle] = useState(false);
  const [uygulanan, setUygulanan] = useState<Record<string, boolean>>({});
  const [kod, setKod] = useKalici("kod", ILK);
  const [sonuc, setSonuc] = useState<BetikSonuc | null>(null);
  const [calisiyor, setCalisiyor] = useState(false);
  const [otomatik, setOtomatik] = useKalici("otomatik", false);
  const [hedef, setHedef] = useState("yeni-veri");
  const [hangi, setHangi] = useState(0);
  const editor = useRef<KodEditoruAraci>(null);
  // Editör ve biçim seçenekleri (çalışma alanıyla birlikte kaydedilir)
  const [ayarAcik, setAyarAcik] = useState(false);
  const [satirUzunlugu, setSatirUzunlugu] = useKalici("fmtSatir", 88);
  const [tirnakDuzenle, setTirnakDuzenle] = useKalici("fmtTirnak", true);
  const [sondakiVirgul, setSondakiVirgul] = useKalici("fmtVirgul", true);
  const [calistirirkenBicimle, setCalistirirkenBicimle] = useKalici("fmtCalistir", false);
  const [yaziBoyutu, setYaziBoyutu] = useKalici("yaziBoyutu", 13);
  const [kaydir, setKaydir] = useKalici("kaydir", false);
  const kaynaklar = useMemo(() => baglam.kaynaklar.filter((k) => !k.ad.startsWith(`${yapitAd}.`)), [baglam.kaynaklar, yapitAd]);
  const imza = useMemo(() => JSON.stringify([kaynaklar.map((k) => [k.ad, k.takma, k.satirlar]), baglam.maasAd]), [kaynaklar, baglam.maasAd]);

  useEffect(() => {
    onKaynak((sonuc?.tablolar ?? []).map((t) => ({ id: `${yapitAd}#${t.ad}`, ad: `${yapitAd}.${t.ad}`, basliklar: t.basliklar, satirlar: t.satirlar })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sonuc, yapitAd]);

  // Tarayıcı (sunucu) sürümünde kullanıcı betiği SUNUCUDA çalıştırılmaz (sunucu dosyalarına/veritabanına erişim açmamak için); masaüstünde çalışır.
  const web = kullaniciIzinleri() !== null;
  const webUyari = () => toast.info("Kod biçimlendirme tarayıcı sürümünde yok; betik çalıştırma tarayıcı içinde yapılır.");
  const bicimle = async (sessiz = false): Promise<string> => {
    if (web) { if (!sessiz) webUyari(); return kod; }
    try {
      const r = await window.api["python:betikBicimle"](kod, { satirUzunlugu, tirnakDuzenle, sondakiVirgul });
      if (r.hata) { if (!sessiz) toast.error(r.hata.slice(0, 220)); return kod; }
      if (r.kod !== kod) setKod(r.kod); else if (!sessiz) toast.message("Kod zaten biçimli.");
      return r.kod;
    } catch (e) { if (!sessiz) toast.error(`Biçimlendirilemedi: ${String((e as Error).message ?? e).slice(0, 160)}`); return kod; }
  };
  const calistir = async (sessiz = false) => {
    setCalisiyor(true);
    try {
      const calisacak = calistirirkenBicimle && !sessiz && !web ? await bicimle(true) : kod;
      // Tarayıcıda: betik bu sekmede, ağsız ve zaman sınırlı ayrı bir işçide (Pyodide) çalışır; sunucuda ÇALIŞMAZ.
      const s = web
        ? await betikCalistirWeb(calisacak, kaynaklar.map((k) => ({ ad: k.ad, takma: k.takma, basliklar: k.basliklar, satirlar: k.satirlar })), baglam.maasAd, (m) => { if (!sessiz) toast.message(m); })
        : await window.api["python:betikCalistir"](calisacak, kaynaklar.map((k) => ({ ad: k.ad, takma: k.takma, basliklar: k.basliklar, satirlar: k.satirlar })), baglam.maasAd);
      setSonuc(s); onCikti(s); setHangi(0); setUygulanan({});
      if (s.hata && !sessiz) toast.error("Betik hata verdi; ayrıntı çıktıda.");
    } catch (e) { if (!sessiz) toast.error(`Python işçisi çalışmadı: ${String((e as Error).message ?? e).slice(0, 200)}`); }
    finally { setCalisiyor(false); }
  };
  // Kaynak tablolar değişince (maaş tablosu düzenlendi, dosya alındı…) betiği yeniden çalıştır
  useEffect(() => {
    if (!otomatik) return;
    const t = setTimeout(() => void calistir(true), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otomatik, imza]);

  const ekle = (m: string) => editor.current?.ekle(m);
  const tablo = sonuc?.tablolar[hangi];
  const aktar = () => {
    if (!tablo) return;
    onAktar(hedef, { id: "", ad: tablo.ad, basliklar: tablo.basliklar, satirlar: tablo.satirlar });
  };

  return (
    <div className={aktif ? "flex min-h-0 flex-1 gap-3" : "hidden"}>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button size="sm" onClick={() => void calistir()} disabled={calisiyor}>{calisiyor ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Çalıştır</Button>
          <Button size="sm" variant="outline" onClick={() => void bicimle()} title="Kodu black ile biçimlendir (Shift+Alt+F)"><Sparkles className="size-3.5" /> Biçimle</Button>
          <div className="relative">
            <Button size="sm" variant="outline" onClick={() => setAyarAcik((a) => !a)} title="Editör ve biçim seçenekleri"><SlidersHorizontal className="size-3.5" /> Seçenekler</Button>
            {ayarAcik && (<>
              <div className="fixed inset-0 z-[45]" onClick={() => setAyarAcik(false)} />
              <div className="absolute left-0 top-full z-[46] mt-1 flex w-72 flex-col gap-2 rounded-md border bg-popover p-3 shadow-lg">
                <b>Biçim (black)</b>
                <label className="flex items-center justify-between gap-2">Satır uzunluğu<input type="number" min={40} max={200} value={satirUzunlugu} onChange={(e) => setSatirUzunlugu(Number(e.target.value) || 88)} className="h-7 w-20 rounded-md border bg-[var(--ed-inset)] px-2" /></label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={tirnakDuzenle} onChange={(e) => setTirnakDuzenle(e.target.checked)} /> Tırnakları çift tırnağa çevir</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={sondakiVirgul} onChange={(e) => setSondakiVirgul(e.target.checked)} /> Sondaki virgül listeyi açık tutar</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={calistirirkenBicimle} onChange={(e) => setCalistirirkenBicimle(e.target.checked)} /> Çalıştırırken biçimle</label>
                <b className="mt-1">Editör</b>
                <label className="flex items-center justify-between gap-2">Yazı boyutu<input type="number" min={10} max={24} value={yaziBoyutu} onChange={(e) => setYaziBoyutu(Math.min(24, Math.max(10, Number(e.target.value) || 13)))} className="h-7 w-20 rounded-md border bg-[var(--ed-inset)] px-2" /></label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={kaydir} onChange={(e) => setKaydir(e.target.checked)} /> Uzun satırları kaydır</label>
              </div>
            </>)}
          </div>
          <label className="flex items-center gap-2 rounded-md border bg-card px-2 py-1.5" title="Kaynak tablolar değişince betik kendiliğinden yeniden çalışır"><input type="checkbox" checked={otomatik} onChange={(e) => setOtomatik(e.target.checked)} /> Tablolar değişince çalıştır</label>
          <select value="" onChange={(e) => { if (e.target.value) setKod(ORNEKLER[e.target.value]!); }} className="h-8 rounded-md border bg-card px-1.5"><option value="">Örnek betik yükle…</option>{Object.keys(ORNEKLER).map((a) => <option key={a} value={a}>{a}</option>)}</select>
          <span className="text-muted-foreground">Yerel Python işçisinde çalışır; DB'ye yazamaz. Ctrl+Enter çalıştırır, Shift+Alt+F biçimler.</span>
        </div>
        <KodEditoru ref={editor} deger={kod} onDeger={setKod} onCalistir={() => void calistir()} onBicimle={() => void bicimle()} kaynakAdlari={kaynaklar.map((k) => k.takma || k.ad)} yaziBoyutu={yaziBoyutu} kaydir={kaydir} />
        <div className="max-h-[52%] min-h-24 overflow-auto rounded-md border bg-card p-3 text-xs">
          {!sonuc && <span className="text-muted-foreground">Henüz çalıştırılmadı (Ctrl+Enter).</span>}
          {sonuc?.hata && <pre className="whitespace-pre-wrap font-mono text-destructive">{sonuc.hata}</pre>}
          {sonuc?.stdout && <pre className="whitespace-pre-wrap font-mono">{sonuc.stdout}</pre>}
          {sonuc && sonuc.grafikler.length > 0 && <div className="mt-2 grid gap-2 md:grid-cols-2">{sonuc.grafikler.map((g, i) => <img key={i} alt={`Grafik ${i + 1}`} className="rounded-md border bg-white" src={`data:image/png;base64,${g}`} />)}</div>}
          {sonuc && sonuc.tablolar.length > 0 && tablo && (
            <div className="mt-2">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {sonuc.tablolar.map((t, i) => <button key={t.ad} type="button" onClick={() => setHangi(i)} className={`rounded-md border px-2 py-1 ${i === hangi ? "border-primary bg-primary/10 text-primary" : "bg-card"}`}>{t.ad} <span className="text-muted-foreground">({t.satirlar.length})</span></button>)}
                <span className="mx-1 h-5 w-px bg-border" />
                <span className="text-muted-foreground">Aktar:</span>
                <select value={hedef} onChange={(e) => setHedef(e.target.value)} className="h-8 rounded-md border bg-card px-1.5">
                  <option value="yeni-veri">Yeni Tablo yapıtı</option><option value="yeni-tablo">Yeni Elektronik Tablo yapıtı</option>
                  {hedefler.map((h) => <option key={h.id} value={h.id}>{h.ad} ({h.tur === "veri" ? "Tablo, değiştirir" : "Elektronik Tablo, sayfa ekler"})</option>)}
                </select>
                <Button size="sm" variant="outline" onClick={aktar}><Send className="size-3.5" /> Aktar</Button>
              </div>
              <div className="overflow-auto"><table className="tablo"><thead><tr>{tablo.basliklar.map((b) => <th key={b}>{b}</th>)}</tr></thead>
                <tbody>{tablo.satirlar.slice(0, 50).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v === null ? "" : typeof v === "number" ? v.toLocaleString("tr-TR") : v}</td>)}</tr>)}</tbody></table></div>
              {tablo.kesildi && <div className="mt-1 text-muted-foreground">İlk 500 satır alındı.</div>}
            </div>
          )}
          {sonuc && (sonuc.yazimlar?.length ?? 0) > 0 && (
            <div className="mt-3 rounded-md border border-primary/40 bg-primary/5 p-2">
              <div className="mb-1 font-semibold">Yazılacak tablolar <span className="font-normal text-muted-foreground">(betik <code>yaz["Hedef"] = tablo</code> dedi; onaylamadan hiçbir şey değişmez)</span></div>
              {sonuc.yazimlar.map((y) => {
                const h = hedefler.find((x) => x.ad === y.ad);
                return (
                  <div key={y.ad} className="flex flex-wrap items-center gap-2 py-1">
                    <code className="font-mono">{y.ad}</code><span className="text-muted-foreground">{y.satirlar.length} satır × {y.basliklar.length} sütun</span>
                    {h
                      ? <><span className="text-muted-foreground">→ {h.tur === "veri" ? "Tablo, içeriği değiştirilir" : "Elektronik Tablo, yeni sayfa eklenir"}</span>
                        <Button size="xs" variant={uygulanan[y.ad] ? "outline" : "default"} onClick={() => { onAktar(h.id, { id: "", ad: y.ad, basliklar: y.basliklar, satirlar: y.satirlar }); setUygulanan((u) => ({ ...u, [y.ad]: true })); toast.success(`"${y.ad}" yazıldı.`); }}>{uygulanan[y.ad] ? <><Check className="size-3" /> Uygulandı, yine uygula</> : "Uygula"}</Button></>
                      : <span className="text-destructive">Bu adda Tablo/Elektronik Tablo yapıtı yok; yapıt adını aynen yazın.</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <aside className="hidden w-72 shrink-0 flex-col gap-2 overflow-auto rounded-md border bg-card p-3 text-xs lg:flex">
        <div className="font-semibold">Kaynaklar</div>
        <p className="text-muted-foreground">Tıkla: betiğe <code>veri["…"]</code> ekle. Kalem simgesiyle tabloya kendi kısa adınızı verin; betikte ikisi de çalışır. Sonuç: <code>sonuc</code> / <code>cikti["ad"]</code>. Tabloyu değiştirmek: <code>yaz["Yapıt adı"] = tablo</code>.</p>
        {kaynaklar.map((k) => {
          const t = KAYNAK_TURLERI[k.tur ?? "diger"];
          const ad = k.takma || k.ad;
          return (
            <div key={k.id} className="rounded-md border p-2 hover:bg-accent/50">
              <div className="flex items-center gap-1.5">
                <span className={`shrink-0 rounded-sm px-1 text-[10px] font-medium ${t.sinif}`}>{t.ad}</span>
                <button type="button" onClick={() => ekle(`veri["${ad}"]`)} className="min-w-0 flex-1 truncate text-left font-mono font-medium" title={`veri["${ad}"] ekle`}>{ad}</button>
                <button type="button" aria-label="Takma ad ver" title="Takma ad ver" onClick={() => setDuzenle(duzenle === k.ad ? null : k.ad)}><Pencil className="size-3 text-muted-foreground" /></button>
                {k.tur === "modul" && <>
                  <button type="button" aria-label="Yenile" title="Modülden yeniden çek" onClick={() => void ayar.onModulYenile(k.id.replace(/^m#/, ""))}><RefreshCw className="size-3 text-muted-foreground" /></button>
                  <button type="button" aria-label="Kaldır" title="Kaynağı kaldır" onClick={() => ayar.onModulSil(k.id.replace(/^m#/, ""))}><Trash2 className="size-3 text-destructive" /></button>
                </>}
              </div>
              {k.takma && <div className="mt-0.5 truncate text-muted-foreground" title="Asıl ad">{k.ad}</div>}
              <div className="text-muted-foreground">{k.satirlar.length} satır · {k.basliklar.slice(0, 4).join(", ")}{k.basliklar.length > 4 ? "…" : ""}</div>
              {duzenle === k.ad && (
                <input autoFocus defaultValue={k.takma ?? ""} placeholder="Kısa ad (boş = kaldır)" spellCheck={false}
                  onKeyDown={(e) => { if (e.key === "Escape") setDuzenle(null); if (e.key === "Enter") { const h = ayar.onTakma(k.ad, (e.target as HTMLInputElement).value); if (h) toast.error(h); else setDuzenle(null); } }}
                  onBlur={(e) => { const h = ayar.onTakma(k.ad, e.target.value); if (h) toast.error(h); setDuzenle(null); }}
                  className="mt-1 h-7 w-full rounded-md border bg-[var(--ed-inset)] px-2 font-mono" />
              )}
            </div>
          );
        })}
        {kaynaklar.length === 0 && <div className="text-muted-foreground">Kaynak yok. Önce bir elektronik tablo ya da tablo ekleyin.</div>}
        <Button size="xs" variant="outline" onClick={() => { setMHata(null); setMAd(`Maaş Listesi ${String(mAy).padStart(2, "0")}-${mYil}`); setModulAcik(true); }}><Plus className="size-3" /> Modül verisi ekle (salt okunur)</Button>
        <div className="flex flex-wrap gap-1 pt-1 text-[10px]">{(["maas", "tablo", "veri", "python", "modul"] as const).map((t) => <span key={t} className={`rounded-sm px-1 ${KAYNAK_TURLERI[t].sinif}`}>{KAYNAK_TURLERI[t].ad}</span>)}</div>
      </aside>
      <Dialog open={modulAcik} onOpenChange={setModulAcik}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Modül verisi ekle</DialogTitle><DialogDescription>Salt okunur anlık görüntü: Finans &gt; Maaş Listesi. TC kimlik no ve IBAN alınmaz; tutarlar TL. Betik bu veriyi okur, değiştiremez.</DialogDescription></DialogHeader>
          {firma
            ? <div className="text-xs text-muted-foreground">Firma: <b>{firma.unvan}</b></div>
            : <label className="flex flex-col gap-1 text-xs">Firma<select value={mFirmaId ?? ""} onChange={(e) => setMFirmaId(e.target.value ? Number(e.target.value) : null)} className="h-9 rounded-md border bg-card px-1.5"><option value="">Firma seçin…</option>{firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod} — {f.unvan}</option>)}</select></label>}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="flex flex-col gap-1">Yıl<Input type="number" value={mYil} onChange={(e) => setMYil(Number(e.target.value))} /></label>
            <label className="flex flex-col gap-1">Ay<Input type="number" min={1} max={12} value={mAy} onChange={(e) => setMAy(Number(e.target.value))} /></label>
            <label className="flex flex-col gap-1">Ödeme<select value={mOdeme} onChange={(e) => setMOdeme(e.target.value as typeof mOdeme)} className="h-9 rounded-md border bg-card px-1.5"><option value="TUMU">Tümü</option><option value="BIRINCI">1. ödeme</option><option value="IKINCI">2. ödeme</option></select></label>
          </div>
          <label className="flex flex-col gap-1 text-xs">Kaynak adı (betikte <code>veri["…"]</code>)<Input value={mAd} onChange={(e) => setMAd(e.target.value)} /></label>
          {mHata && <div className="text-xs text-destructive">{mHata}</div>}
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setModulAcik(false)}>Vazgeç</Button>
            <Button disabled={mBekle || (!firma && !mFirmaId) || !mAd.trim()} onClick={async () => { setMBekle(true); const h = await ayar.onModulEkle(mAd.trim(), mYil, mAy, mOdeme, mFirmaId ?? undefined); setMBekle(false); if (h) setMHata(h); else setModulAcik(false); }}>{mBekle ? <Loader2 className="size-3.5 animate-spin" /> : null} Ekle</Button></div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

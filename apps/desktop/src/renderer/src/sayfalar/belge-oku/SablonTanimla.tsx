/**
 * Şablon tanımlama: solda belgenin okunan hâli, sağda programın alanları. Tabloda başlık satırına tıklanır, alanlara sütun seçilir;
 * formda değerin yanındaki yazı (etiket) tıklanarak gösterilir. Her değişiklik belgede denenir, sonuç altta görünür.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, FileScan, Loader2, Save, X } from "lucide-react";
import { toast } from "sonner";
import { BELGE_HEDEFLERI, hedefTanimi, hucreMetni, type AlanKurali, type BelgeDetayi, type BelgeHedef, type BelgeSablonTanimi, type BelgeSablonu, type BelgeSonucu, type GelenBelge } from "@bordro/db/belge-okuyucu";
import { sade, TIP_ADI, type AlanTanimi } from "@bordro/db/ice-alanlar";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { Uyari } from "./Onizleme";

type Satir = BelgeDetayi["sayfalar"][number]["satirlar"][number];
interface Baslik { baslik: string; sutun: number }
const SABIT = "sabit";
const harf = (i: number): string => (i >= 26 ? harf(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const basliklari = (s: Satir | undefined): Baslik[] => s?.p.map((p, i) => ({ baslik: p.m, sutun: p.sutun ?? i })) ?? [];
const alanUyar = (a: AlanTanimi, baslik: string) => { const b = sade(baslik); return !!b && [a.ad, ...(a.esAdlar ?? [])].some((x) => sade(x) === b); };
function tahmin(alanlar: AlanTanimi[], l: Baslik[]): Record<string, AlanKurali> {
  const kalan = [...l], r: Record<string, AlanKurali> = {};
  for (const a of alanlar) { const i = kalan.findIndex((b) => alanUyar(a, b.baslik)); if (i >= 0) r[a.alan] = { yer: "sutun", ...kalan.splice(i, 1)[0]! }; }
  return r;
}

export function SablonTanimla({ belge, sablon, sablonlar, oneri, yazar, secebilir, kapat, hazir }: {
  belge: GelenBelge; sablon: BelgeSablonu | null; sablonlar: BelgeSablonu[]; oneri: BelgeHedef | null; yazar: boolean; secebilir: boolean; kapat: () => void; hazir: (b: GelenBelge) => void;
}) {
  const [d, setD] = useState<BelgeDetayi | null>(null), [hata, setHata] = useState(""), [sayfa, setSayfa] = useState(0);
  const [ad, setAd] = useState(sablon?.ad ?? ""), [baslik, setBaslik] = useState<{ sayfa: number; no: number } | null>(null), [aktif, setAktif] = useState<string | null>(null);
  const [t, setT] = useState<BelgeSablonTanimi>(sablon?.tanim ?? { hedef: oneri ?? "izin", bicim: "TABLO", dosyaDeseni: null, sayfa: null, tanima: [], kayit: "DOSYA", alanlar: {} });
  const [sonuc, setSonuc] = useState<(BelgeSonucu & { eksikler: string[]; toplam: number }) | null>(null), [mesgul, setMesgul] = useState(false), sira = useRef(0);
  const hedef = hedefTanimi(t.hedef), tablo = t.bicim === "TABLO";
  // İlk hâl belge açılınca gelen öneridir; ondan sonraki değişiklik kaydedilmeden çıkılırsa sorulur
  const [ilk, setIlk] = useState<string | null>(null), [cikis, setCikis] = useState(false), simdi = JSON.stringify([t, ad.trim()]);
  useEffect(() => { if (d && ilk === null) setIlk(simdi); }, [d, ilk, simdi]);
  const cik = () => { if (yazar && ilk !== null && ilk !== simdi) setCikis(true); else kapat(); };
  const deg = (p: Partial<BelgeSablonTanimi>) => setT((x) => ({ ...x, ...p }));

  useEffect(() => {
    window.api["belgeoku:icerik"](belge.id).then((i) => {
      setD(i);
      if (sablon) return;
      // Başlangıç önerisi: alan adlarıyla en çok tutan satır başlıktır; hiç tutan yoksa ve belge Excel değilse formdur
      const alanlar = hedefTanimi(t.hedef).alanlar; let en = { puan: 0, sayfa: 0, no: 0 };
      i.sayfalar.forEach((s, si) => s.satirlar.slice(0, 40).forEach((r) => { const puan = r.p.filter((p) => alanlar.some((a) => alanUyar(a, p.m))).length; if (puan > en.puan) en = { puan, sayfa: si, no: r.no }; }));
      if (en.puan >= 2) { setSayfa(en.sayfa); setBaslik(en); deg({ alanlar: tahmin(alanlar, basliklari(i.sayfalar[en.sayfa]!.satirlar.find((r) => r.no === en.no))) }); }
      else if (i.sayfalar.every((s) => s.tur === "METIN")) deg({ bicim: "FORM", tanima: i.sayfalar[0]?.satirlar[0]?.p[0] ? [i.sayfalar[0].satirlar[0].p[0].m] : [] });
      else {
        // Adlar tutmuyor: rakamsız en geniş ilk satır başlık sayılır, sütunları kullanıcı eşler
        const l = i.sayfalar[0]?.satirlar.slice(0, 40) ?? [], genis = Math.max(0, ...l.map((r) => r.p.length)), b = l.find((r) => genis > 1 && r.p.length === genis && r.p.every((p) => !/^[\d.,/: -]+$/.test(p.m)));
        if (b) { setBaslik({ sayfa: 0, no: b.no }); deg({ alanlar: tahmin(alanlar, basliklari(b)) }); }
      }
    }).catch((e) => setHata(hataMesaji(e)));
  }, [belge.id]); // eslint-disable-line react-hooks/exhaustive-deps -- yalnız belge açılırken

  const dolu = Object.values(t.alanlar).some((k) => k.yer !== "sabit");
  useEffect(() => {
    const no = ++sira.current;
    if (!d || !dolu || !yazar) { setSonuc(null); return; }
    const z = setTimeout(() => void window.api["belgeoku:sablonDene"](belge.id, t).then((r) => { if (no === sira.current) setSonuc(r); }).catch((e) => { if (no === sira.current) { setSonuc(null); toast.error(hataMesaji(e)); } }), 400);
    return () => clearTimeout(z);
  }, [t, d, dolu, yazar, belge.id]);

  const s = d?.sayfalar[sayfa], baslikSatiri = baslik ? d?.sayfalar[baslik.sayfa]?.satirlar.find((r) => r.no === baslik.no) : undefined;
  /** Seçilebilir sütunlar: tıklanan başlık satırı; başlıksız dosyada harfler; düzenlemede şablonun kendi sütunları. */
  const sutunlar = useMemo<Baslik[]>(() => {
    if (baslikSatiri) return basliklari(baslikSatiri);
    const l = Object.values(t.alanlar).flatMap((k) => (k.yer === "sutun" && k.baslik ? [{ baslik: k.baslik, sutun: k.sutun }] : []));
    if (l.length || s?.tur !== "TABLO") return l;
    return Array.from({ length: Math.max(0, ...s.satirlar.slice(0, 50).flatMap((r) => r.p.map((p) => (p.sutun ?? 0) + 1))) }, (_, sutun) => ({ baslik: "", sutun }));
  }, [baslikSatiri, t.alanlar, s]);
  const kural = (alan: string, k: AlanKurali | null) => setT((x) => { const y = { ...x.alanlar }; if (k) y[alan] = k; else delete y[alan]; return { ...x, alanlar: y }; });
  const baslikSec = (no: number) => { setBaslik({ sayfa, no }); const l = basliklari(s?.satirlar.find((r) => r.no === no)); setT((x) => ({ ...x, alanlar: { ...Object.fromEntries(Object.entries(x.alanlar).filter(([, k]) => k.yer === "sabit")), ...tahmin(hedefTanimi(x.hedef).alanlar, l) } })); };
  const hedefSec = (h: BelgeHedef) => { setT((x) => ({ ...x, hedef: h, ...(hedefTanimi(h).yol === "OZLUK" ? { bicim: "FORM" as const, kayit: "DOSYA" as const } : {}), alanlar: x.bicim === "TABLO" && hedefTanimi(h).yol !== "OZLUK" ? tahmin(hedefTanimi(h).alanlar, sutunlar) : {} })); setAktif(null); };
  const parcaSec = (m: string) => {
    const yazi = m.replace(/\s*[:=].*$/, "").trim() || m.trim();
    if (aktif === "tanima") { if (!t.tanima.includes(yazi)) deg({ tanima: [...t.tanima, yazi].slice(0, 10) }); return; }
    if (!aktif) { toast.info("Önce sağdan bir alan seçin, sonra belgede o alanın yazısına tıklayın"); return; }
    const k = t.alanlar[aktif]; kural(aktif, { yer: k?.yer === "alt" ? "alt" : "yan", etiket: yazi });
  };

  const kaydet = async () => {
    setMesgul(true);
    try {
      const r = await window.api["belgeoku:sablonKaydet"]({ id: sablon?.id ?? null, ad: ad.trim(), tanim: t, aktif: sablon?.aktif ?? true });
      toast.success(`Şablon kaydedildi${r.eslesen > 1 ? `; bekleyen ${r.eslesen} belge onaya hazır` : ""}`);
      if (belge.durum === "TAMAM" || belge.durum === "YOKSAYILDI" || !secebilir) kapat(); else hazir(await window.api["belgeoku:sec"](belge.id, r.id));
    } catch (e) { toast.error(hataMesaji(e), { duration: 10_000 }); } finally { setMesgul(false); }
  };
  const elleSec = async (id: number) => { setMesgul(true); try { hazir(await window.api["belgeoku:sec"](belge.id, id)); } catch (e) { toast.error(hataMesaji(e), { duration: 10_000 }); } finally { setMesgul(false); } };
  const sorunlar = sonuc ? [...sonuc.eksikler, ...(sonuc.neden && !sonuc.eksikler.length ? [sonuc.neden] : [])] : [];
  // Önizleme sütunları alan listesinin sırasıyla
  const sutunSirasi = hedef.alanlar.map((a) => sonuc?.alanlar.indexOf(a.alan) ?? -1).filter((i) => i >= 0);
  const alanlar = [...hedef.alanlar].sort((a, b) => Number(b.zorunlu === true) - Number(a.zorunlu === true));

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-6 lg:overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <Button size="icon" variant="ghost" className="size-8" title="Belge listesine dön" aria-label="Belge listesine dön" onClick={cik}><ArrowLeft /></Button>
          <div className="min-w-0"><h1 className="truncate text-lg font-semibold">{sablon ? "Şablonu düzenle" : "Bu belge nasıl okunsun?"}</h1><p className="truncate text-sm text-muted-foreground">{belge.dosyaAdi}{belge.neden && !sablon ? ` · ${belge.neden}` : ""}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void window.api["belgeoku:dosya"](belge.id).catch((e) => toast.error(hataMesaji(e)))}><FileScan /> Aslını aç</Button>
          {secebilir && sablonlar.length > 0 && belge.durum !== "TAMAM" && <Secim className="w-52" deger={null} yerTutucu="Kayıtlı şablon kullan" devreDisi={mesgul} secenekler={sablonlar.map((x) => ({ deger: String(x.id), etiket: x.ad }))} degisti={(v) => v && void elleSec(Number(v))} />}
          {yazar && <><Input className="h-8 w-52" placeholder="Şablon adı (ör. SGK raporu)" aria-label="Şablon adı" value={ad} onChange={(e) => setAd(e.target.value)} />
            <Button size="sm" disabled={mesgul || ad.trim().length < 2 || !sonuc || sorunlar.length > 0} onClick={() => void kaydet()}>{mesgul ? <Loader2 className="animate-spin" /> : <Save />} Kaydet ve oku</Button></>}
        </div>
      </div>
      <Onay acik={cikis} kapat={() => setCikis(false)} baslik="Şablon kaydedilmeden çıkılsın mı?" aciklama="Yaptığınız eşleştirme silinir. Belge listede kalır." onayMetni="Kaydetmeden çık" onayla={kapat} />
      {hata && <p role="alert" className="rounded border border-destructive/40 px-3 py-2 text-sm text-destructive">{hata}</p>}
      {!yazar && <Uyari>Yeni şablon tanımlama izniniz yok. Kayıtlı bir şablon seçebilir ya da yöneticinizden şablon isteyebilirsiniz.</Uyari>}

      <div className="grid gap-4 max-lg:shrink-0 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,3fr)_minmax(340px,2fr)]">
        <section aria-label="Belge" className="flex min-h-64 min-w-0 flex-col max-lg:max-h-96 rounded-lg border">
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
            {(d?.sayfalar.length ?? 0) > 1 && <Secim className="w-44" deger={String(sayfa)} degisti={(v) => v && setSayfa(Number(v))} secenekler={d!.sayfalar.map((x, i) => ({ deger: String(i), etiket: x.ad }))} />}
            <span className="text-muted-foreground">{!d ? "Açılıyor…" : tablo ? "Sütun başlıklarının olduğu satıra tıklayın." : aktif === "tanima" ? "Bu tür belgelerin hepsinde geçen yazıya tıklayın." : aktif ? `"${hedef.alanlar.find((a) => a.alan === aktif)?.ad}" değerinin yanındaki yazıya tıklayın.` : "Sağdan bir alan seçin, sonra belgede yazısına tıklayın."}</span>
            {s?.ocr && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 dark:bg-amber-950 dark:text-amber-300">resimden okundu</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-1 text-xs" data-belge-icerik>
            {s?.tur === "TABLO" ? <ExcelGorunumu s={s} secili={baslik?.sayfa === sayfa ? baslik.no : null} tablo={tablo} sec={baslikSec} parcaSec={parcaSec} />
              : s?.satirlar.map((r) => tablo
                ? <button key={r.no} type="button" onClick={() => baslikSec(r.no)} className={cn("flex w-full flex-wrap gap-x-5 rounded px-2 py-1 text-left hover:bg-muted", baslik?.sayfa === sayfa && baslik.no === r.no && "bg-primary/15 font-semibold")}>{r.p.map((p, i) => <span key={i}>{p.m}</span>)}</button>
                : <div key={r.no} className="flex flex-wrap gap-1 px-1 py-0.5">{r.p.map((p, i) => <button key={i} type="button" onClick={() => parcaSec(p.m)} className="rounded border border-transparent px-1.5 py-0.5 text-left hover:border-primary hover:bg-muted">{p.m}</button>)}</div>)}
            {s && s.toplam > s.satirlar.length && <p className="p-2 text-muted-foreground">İlk {s.satirlar.length} satır gösteriliyor (toplam {s.toplam}); okurken hepsi alınır.</p>}
          </div>
        </section>

        <section aria-label="Şablon" className="flex min-h-0 min-w-0 flex-col gap-3 lg:overflow-auto">
          <fieldset disabled={!yazar} className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs"><span className="text-muted-foreground">Ne için okunacak</span><Secim deger={t.hedef} aramali degisti={(v) => v && hedefSec(v as BelgeHedef)} secenekler={BELGE_HEDEFLERI.map((h) => ({ deger: h.kod, etiket: h.ad }))} /></label>
              <label className="space-y-1 text-xs"><span className="text-muted-foreground">Belgenin düzeni</span><Secim deger={t.bicim} devreDisi={hedef.yol === "OZLUK"} degisti={(v) => { if (v && v !== t.bicim) { deg({ bicim: v as "TABLO" | "FORM", alanlar: v === "TABLO" ? tahmin(hedef.alanlar, sutunlar) : {} }); setAktif(null); } }} secenekler={[{ deger: "TABLO", etiket: "Tablo (alt alta satırlar)" }, { deger: "FORM", etiket: "Form (yazı ve yanında değer)" }]} /></label>
            </div>
            <p className="text-xs text-muted-foreground">{hedef.aciklama}</p>

            {!tablo && <div className="space-y-1 text-xs">
              <span className="text-muted-foreground">Belgeyi tanıtan yazı (bu türdeki her belgede geçmeli)</span>
              <div className={cn("flex min-h-8 flex-wrap items-center gap-1 rounded border px-2 py-1", aktif === "tanima" && "ring-2 ring-ring")}>
                {t.tanima.map((x) => <span key={x} className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5">{x}<button type="button" aria-label={`${x} yazısını çıkar`} onClick={() => deg({ tanima: t.tanima.filter((y) => y !== x) })}><X className="size-3" /></button></span>)}
                <Button type="button" size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setAktif("tanima")}>Belgeden seç</Button>
              </div>
              {hedef.yol !== "OZLUK" && (d?.sayfalar.length ?? 0) > 1 && <label className="flex items-center gap-2 pt-1"><input type="checkbox" checked={t.kayit === "SAYFA"} onChange={(e) => deg({ kayit: e.target.checked ? "SAYFA" : "DOSYA" })} /> Her sayfa ayrı bir kayıt</label>}
            </div>}

            <ul className="divide-y rounded-lg border" data-belge-alanlar>
              {alanlar.map((a) => { const k = t.alanlar[a.alan]; return (
                <li key={a.alan} className={cn("grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-2 px-3 py-2 text-sm", aktif === a.alan && "bg-primary/10")}>
                  <span className="pt-1"><span className="font-medium">{a.ad}</span>{a.zorunlu === true && <span className="ml-1 text-destructive" title="Zorunlu">*</span>}<span className="block text-xs text-muted-foreground">{a.aciklama ?? (a.tip === "metin" || a.tip === "secim" ? "" : TIP_ADI[a.tip])}</span></span>
                  <span className="space-y-1.5">
                    {tablo ? <Secim bos="— okunmaz —" deger={!k ? null : k.yer === "sabit" ? SABIT : k.yer === "sutun" ? `${k.sutun}|${k.baslik}` : null} degisti={(v) => { if (v === null) kural(a.alan, null); else if (v === SABIT) kural(a.alan, { yer: "sabit", deger: "" }); else { const i = v.indexOf("|"); kural(a.alan, { yer: "sutun", sutun: Number(v.slice(0, i)), baslik: v.slice(i + 1) }); } }}
                      secenekler={[...sutunlar.map((x) => ({ deger: `${x.sutun}|${x.baslik}`, etiket: x.baslik || `${harf(x.sutun)} sütunu` })), { deger: SABIT, etiket: "✎ Hep aynı değer" }]} />
                      : <Secim bos="— okunmaz —" deger={!k ? null : k.yer} degisti={(v) => { if (v === null) { kural(a.alan, null); return; } if (v === SABIT) { kural(a.alan, { yer: "sabit", deger: "" }); return; } kural(a.alan, { yer: v as "yan" | "alt", etiket: k && (k.yer === "yan" || k.yer === "alt") ? k.etiket : "" }); setAktif(a.alan); }}
                        secenekler={[{ deger: "yan", etiket: "Yazının yanında" }, { deger: "alt", etiket: "Yazının altında" }, { deger: SABIT, etiket: "✎ Hep aynı değer" }]} />}
                    {k?.yer === "sabit" && (a.secenekler || a.tip === "evethayir"
                      ? <Secim deger={k.deger || null} yerTutucu="Değer seçin" secenekler={a.secenekler?.map((x) => x.deger) ?? ["Evet", "Hayır"]} degisti={(v) => kural(a.alan, { yer: "sabit", deger: v ?? "" })} />
                      : <Input className="h-8" aria-label={`${a.ad} değeri`} type={a.tip === "tarih" ? "date" : a.tip === "donem" ? "month" : "text"} value={k.deger} onChange={(e) => kural(a.alan, { yer: "sabit", deger: e.target.value })} />)}
                    {(k?.yer === "yan" || k?.yer === "alt") && <Input className="h-8" aria-label={`${a.ad} yazısı`} placeholder="Belgede yazıya tıklayın" value={k.etiket} onFocus={() => setAktif(a.alan)} onChange={(e) => kural(a.alan, { ...k, etiket: e.target.value })} />}
                  </span>
                </li>); })}
            </ul>
            <label className="block space-y-1 text-xs"><span className="text-muted-foreground">Yalnız bu ada uyan dosyalarda kullan (isteğe bağlı, ör. mesai*.xlsx)</span><Input className="h-8" value={t.dosyaDeseni ?? ""} onChange={(e) => deg({ dosyaDeseni: e.target.value.trim() ? e.target.value : null })} /></label>
          </fieldset>
        </section>
      </div>

      {yazar && <section aria-label="Deneme sonucu" className="shrink-0 rounded-lg border text-xs" data-belge-deneme>
        <div role="status" className="flex flex-wrap items-center gap-2 px-3 py-2">
          {!dolu ? <span className="text-muted-foreground">Alanların yerini gösterince okunan değerler burada görünür.</span>
            : !sonuc ? <><Loader2 className="size-4 animate-spin" /> Deneniyor…</>
              : sorunlar.length ? <span className="text-amber-800 dark:text-amber-300">{sorunlar.join(" · ")}</span>
                : <span className="flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" /> {sonuc.toplam} kayıt okundu{sonuc.atlanan.length ? `, ${sonuc.atlanan.length} satır alınmadı (toplam, dipnot)` : ""}</span>}
        </div>
        {!!sonuc?.satirlar.length && <div className="max-h-40 overflow-auto border-t"><table className="w-full"><thead className="sticky top-0 bg-card text-left text-muted-foreground"><tr>{sutunSirasi.map((i) => sonuc.alanlar[i]!).map((a) => <th key={a} className="px-3 py-1 font-medium whitespace-nowrap">{hedef.alanlar.find((x) => x.alan === a)?.ad ?? a}</th>)}</tr></thead>
          <tbody>{sonuc.satirlar.slice(0, 8).map((r) => <tr key={r.no} className="border-t">{sutunSirasi.map((i) => [r.h[i] ?? null, i] as const).map(([h, i]) => <td key={i} className={cn("px-3 py-1 whitespace-nowrap", r.supheli.includes(sonuc.alanlar[i]!) && "text-amber-700 dark:text-amber-400")}>{hucreMetni(h) || "–"}</td>)}</tr>)}</tbody></table></div>}
      </section>}
    </div>
  );
}

function ExcelGorunumu({ s, secili, tablo, sec, parcaSec }: { s: BelgeDetayi["sayfalar"][number]; secili: number | null; tablo: boolean; sec: (no: number) => void; parcaSec: (m: string) => void }) {
  const n = Math.min(60, Math.max(1, ...s.satirlar.map((r) => (r.p.at(-1)?.sutun ?? 0) + 1)));
  return (
    <table className="border-collapse">
      <thead className="sticky top-0 bg-card text-muted-foreground"><tr><th className="px-2 font-normal" />{Array.from({ length: n }, (_, i) => <th key={i} className="px-2 text-left font-normal">{harf(i)}</th>)}</tr></thead>
      <tbody>{s.satirlar.map((r) => { const h = new Map(r.p.map((p) => [p.sutun, p.m])); return (
        <tr key={r.no} className={cn("border-t", tablo && "cursor-pointer hover:bg-muted", secili === r.no && "bg-primary/15 font-semibold")} onClick={tablo ? () => sec(r.no) : undefined}>
          <td className="px-2 py-0.5 text-right text-muted-foreground tabular-nums">{tablo ? <button type="button" aria-label={`${r.no}. satır başlık olsun`}>{secili === r.no ? <Check className="size-3" /> : r.no}</button> : r.no}</td>
          {Array.from({ length: n }, (_, i) => <td key={i} className="max-w-56 truncate px-2 py-0.5" title={h.get(i)}>{tablo ? h.get(i) : h.get(i) && <button type="button" className="hover:underline" onClick={() => parcaSec(h.get(i)!)}>{h.get(i)}</button>}</td>)}
        </tr>); })}</tbody>
    </table>
  );
}

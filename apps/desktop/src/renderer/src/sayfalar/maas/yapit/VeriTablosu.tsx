/** Yapıt: Tablo. Düz veri tablosu: sütun/satır ekleme, hesaplanmış sütun, xlsx/csv içe aktarma, Excel'den yapıştırma, sıralama, süzme, toplam satırı. */
import { AramaIkonu } from "@/components/AramaIkonu";
import { useKalici } from "../kalici";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ClipboardPaste, Download, FileUp, Plus, Sigma, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { bicimle } from "../formul";
import type { TabloDosyasi } from "../../../../../shared/api";
import { VERI_ILK, veriDegerleri, veriKaynagi, type Sutun } from "./hesap";
import { csvMetni, hucreMetni, indir, tabloDosyasiAl, turTahmin, yapistirCoz } from "./ice";
import { biçim, hesapla, sayiya, type Kaynak } from "./tipler";

const SAYFA = 200;

export function VeriTablosu({ yapitAd, maasTablosu, onMaasToggle, onKaynak, aktif, ilk, gelen, onGelenTuket }: {
  yapitAd: string; maasTablosu: boolean; onMaasToggle: (v: boolean) => void; onKaynak: (k: Kaynak[]) => void; aktif: boolean;
  ilk?: Kaynak; gelen: Kaynak[] | null; onGelenTuket: () => void;
}) {
  const [sutunlar, setSutunlar] = useKalici<Sutun[]>("sutunlar", () => ilk ? ilk.basliklar.map((ad, i) => ({ ad, tur: turTahmin(ilk.satirlar, i) })) : VERI_ILK().sutunlar);
  const [satirlar, setSatirlar] = useKalici<string[][]>("satirlar", () => ilk ? ilk.satirlar.map((r) => r.map(hucreMetni)) : VERI_ILK().satirlar);
  const [dialog, setDialog] = useState<"sutun" | "hesap" | "yapistir" | "dosya" | null>(null);
  const [ad, setAd] = useState("");
  const [tur, setTur] = useState<"metin" | "sayi">("metin");
  const [formul, setFormul] = useState("");
  const [yapistirMetin, setYapistirMetin] = useState("");
  const [ilkSatirBaslik, setIlkSatirBaslik] = useState(true);
  const [dosya, setDosya] = useState<TabloDosyasi | null>(null);
  const [sayfaNo, setSayfaNo] = useState(0);
  const [mod, setMod] = useState<"degistir" | "ekle">("degistir");
  const [sirala, setSirala] = useState<{ i: number; art: boolean } | null>(null);
  const [ara, setAra] = useState("");
  const [goster, setGoster] = useState(SAYFA);

  const { degerler, hatalar } = useMemo(() => veriDegerleri(sutunlar, satirlar), [sutunlar, satirlar]);

  useEffect(() => {
    onKaynak([veriKaynagi(yapitAd, sutunlar, satirlar, degerler)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [degerler, yapitAd]);

  const yukle = (basliklar: string[], veri: Array<Array<unknown>>, kip: "degistir" | "ekle" = "degistir") => {
    const hucre = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v));
    const yeniSatir = veri.map((r) => basliklar.map((_, i) => hucre(r[i])));
    if (kip === "degistir" || sutunlar.every((c) => c.tur === "hesap")) {
      const ba = basliklar.map((b, i) => (basliklar.indexOf(b) === i ? b : `${b} (${i + 1})`));
      setSutunlar(ba.map((b, i) => ({ ad: b.replace(/[\[\]]/g, ""), tur: turTahmin(veri as never, i) })));
      setSatirlar(yeniSatir);
    } else {
      // Ekle: başlıkları eşleşen sütunlara yaz; hesaplanmış sütunlar boş kalır
      setSatirlar((l) => [...l.filter((r) => r.some((x) => x.trim())), ...yeniSatir.map((r) => sutunlar.map((c) => { const i = basliklar.indexOf(c.ad); return i >= 0 && c.tur !== "hesap" ? r[i]! : ""; }))]);
    }
    setSirala(null); setGoster(SAYFA);
  };

  // Başka yapıttan (Python vb.) gelen tablo
  useEffect(() => {
    if (!gelen?.length) return;
    const g = gelen[0]!;
    yukle(g.basliklar, g.satirlar);
    toast.success(`"${g.ad}" tabloya aktarıldı (${g.satirlar.length} satır).`);
    onGelenTuket();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gelen]);

  const dosyaAc = async () => { const d = await tabloDosyasiAl(); if (d) { setDosya(d); setSayfaNo(0); setDialog("dosya"); } };
  const dosyaUygula = () => {
    const s = dosya?.sayfalar[sayfaNo]; if (!s) return;
    yukle(s.basliklar, s.satirlar, mod); setDialog(null);
    toast.success(`${dosya!.dosya} · ${s.ad}: ${s.satirlar.length} satır alındı.`);
  };
  const yapistirUygula = () => {
    const m = yapistirCoz(yapistirMetin).filter((r) => r.some((x) => x.trim()));
    if (m.length < (ilkSatirBaslik ? 2 : 1)) { toast.error("Yapıştırılacak veri yok."); return; }
    const gen = Math.max(...m.map((r) => r.length));
    const bas = ilkSatirBaslik ? Array.from({ length: gen }, (_, i) => m[0]![i]?.trim() || `Sütun ${i + 1}`) : Array.from({ length: gen }, (_, i) => `Sütun ${i + 1}`);
    yukle(bas, ilkSatirBaslik ? m.slice(1) : m, mod); setDialog(null); setYapistirMetin("");
    toast.success(`${m.length - (ilkSatirBaslik ? 1 : 0)} satır yapıştırıldı.`);
  };
  /** Hücreye çok hücreli (Excel) yapıştırma: o hücreden başlayarak yayılır, gerekirse satır ekler. */
  const hucreYapistir = (e: React.ClipboardEvent, ri: number, ci: number) => {
    const t = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(t.replace(/\n$/, ""))) return;
    e.preventDefault();
    const m = yapistirCoz(t);
    setSatirlar((l) => {
      const y = l.map((r) => [...r]);
      m.forEach((r, i) => {
        while (y.length <= ri + i) y.push(sutunlar.map(() => ""));
        r.forEach((v, j) => { const c = ci + j; if (c < sutunlar.length && sutunlar[c]!.tur !== "hesap") y[ri + i]![c] = v.trim(); });
      });
      return y;
    });
    toast.success(`${m.length} satır × ${m[0]?.length ?? 0} sütun yapıştırıldı.`);
  };

  const sutunEkle = () => {
    const a = ad.trim();
    if (!a || sutunlar.some((c) => c.ad === a) || /[\[\]]/.test(a)) { toast.error("Sütun adı boş, tekrarlı ya da [ ] içeriyor."); return; }
    if (dialog === "hesap") {
      if (!formul.trim()) { toast.error("Formül gerekli. Örn. [Tutar]*1,2"); return; }
      setSutunlar((s) => [...s, { ad: a, tur: "hesap", formul: formul.trim() }]);
    } else setSutunlar((s) => [...s, { ad: a, tur }]);
    setSatirlar((l) => l.map((r) => [...r, ""]));
    setDialog(null); setAd(""); setFormul("");
  };
  const sutunSil = (i: number) => {
    if (sutunlar.length <= 1) return;
    setSutunlar((s) => s.filter((_, k) => k !== i));
    setSatirlar((l) => l.map((r) => r.filter((_, k) => k !== i)));
    setSirala(null);
  };
  const turDegistir = (i: number) => setSutunlar((s) => s.map((c, k) => (k === i && c.tur !== "hesap" ? { ...c, tur: c.tur === "sayi" ? "metin" : "sayi" } : c)));

  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    let idx = satirlar.map((_, i) => i).filter((i) => satirlar[i]!.some((x) => x.trim()) || !q);
    if (q) idx = idx.filter((i) => satirlar[i]!.some((x) => x.toLocaleLowerCase("tr").includes(q)));
    if (sirala) {
      const { i: c, art } = sirala;
      idx.sort((a, b) => {
        const va = degerler[a]![c]!, vb = degerler[b]![c]!;
        const na = typeof va === "number" ? va : sayiya(String(va ?? "")), nb = typeof vb === "number" ? vb : sayiya(String(vb ?? ""));
        const k = na !== null && nb !== null ? na - nb : String(va ?? "").localeCompare(String(vb ?? ""), "tr");
        return art ? k : -k;
      });
    }
    return idx;
  }, [satirlar, ara, sirala, degerler]);
  const toplamlar = useMemo(() => sutunlar.map((c, ci) => (c.tur === "metin" ? null : hesapla(gorunen.map((ri) => { const v = degerler[ri]![ci]!; return typeof v === "number" ? v : sayiya(String(v ?? "")); }), "toplam"))), [sutunlar, gorunen, degerler]);
  const dolu = satirlar.filter((r) => r.some((x) => x.trim())).length;

  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-2" : "hidden"}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-2 rounded-md border bg-card px-2 py-1.5"><input type="checkbox" checked={maasTablosu} onChange={(e) => onMaasToggle(e.target.checked)} /> Maaş tablosu olarak işaretle</label>
        <Button size="sm" variant="outline" onClick={() => void dosyaAc()}><FileUp className="size-3.5" /> xlsx / csv içe aktar</Button>
        <Button size="sm" variant="outline" onClick={() => setDialog("yapistir")}><ClipboardPaste className="size-3.5" /> Excel'den yapıştır</Button>
        <span className="mx-1 h-5 w-px bg-border" />
        <Button size="sm" variant="outline" onClick={() => setSatirlar((l) => [...l, sutunlar.map(() => "")])}><Plus className="size-3.5" /> Satır</Button>
        <Button size="sm" variant="outline" onClick={() => { setTur("metin"); setDialog("sutun"); }}><Plus className="size-3.5" /> Sütun</Button>
        <Button size="sm" variant="outline" onClick={() => setDialog("hesap")}><Sigma className="size-3.5" /> Hesaplanmış sütun</Button>
        <Button size="sm" variant="outline" onClick={() => indir(`${yapitAd}.csv`, csvMetni({ basliklar: sutunlar.map((c) => c.ad), satirlar: gorunen.filter((ri) => satirlar[ri]!.some((x) => x.trim())).map((ri) => sutunlar.map((_, ci) => { const v = degerler[ri]![ci]!; return typeof v === "number" ? v : bicimle(v); })) }))}><Download className="size-3.5" /> CSV</Button>
        <div className="ml-auto"><AramaIkonu yerTutucu="Satırlarda ara" deger={ara} degisti={setAra} /></div>
        {hatalar.length > 0 && <span className="text-destructive">Formül hatası: {hatalar.join(", ")}</span>}
        <span className="text-muted-foreground">{dolu} satır · {sutunlar.length} sütun</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-card">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-card">
            <tr>
              <th className="w-10 border-b px-2 py-2 text-left text-muted-foreground">#</th>
              {sutunlar.map((c, i) => (
                <th key={`${c.ad}${i}`} className="min-w-36 border-b px-2 py-2 text-left font-mono font-medium">
                  <div className="flex items-center gap-1.5">
                    {c.tur === "hesap" && <Sigma className="size-3 text-primary" />}
                    <button type="button" className="flex items-center gap-1 hover:text-primary" onClick={() => setSirala((s) => (s?.i === i ? (s.art ? { i, art: false } : null) : { i, art: true }))} title="Sırala">
                      {c.ad}{sirala?.i === i && (sirala.art ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                    </button>
                    {c.tur !== "hesap" && <button type="button" onClick={() => turDegistir(i)} className="rounded-sm bg-secondary px-1 font-sans text-[10px] font-normal text-muted-foreground" title="Türü değiştir">{c.tur === "sayi" ? "sayı" : "metin"}</button>}
                    <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => sutunSil(i)} aria-label={`${c.ad} sütununu sil`}><Trash2 className="size-3" /></button>
                  </div>
                  {c.tur === "hesap" && <div className="font-sans text-[10px] font-normal text-muted-foreground">{c.formul}</div>}
                </th>
              ))}
              <th className="w-8 border-b" />
            </tr>
          </thead>
          <tbody>
            {gorunen.slice(0, goster).map((ri) => {
              const r = satirlar[ri]!;
              return (
                <tr key={ri} className="border-b border-dotted">
                  <td className="px-2 text-muted-foreground">{ri + 1}</td>
                  {sutunlar.map((c, ci) => (
                    <td key={`${c.ad}${ci}`} className="p-0">
                      {c.tur === "hesap"
                        ? <div className="px-2 py-1.5 text-right tabular">{r.some((x) => x.trim()) ? bicimle(degerler[ri]![ci]!) : ""}</div>
                        : <input value={r[ci] ?? ""} onPaste={(e) => hucreYapistir(e, ri, ci)} onChange={(e) => setSatirlar((l) => l.map((x, k) => (k === ri ? x.map((y, j) => (j === ci ? e.target.value : y)) : x)))} className={cn("h-8 w-full bg-transparent px-2 outline-none focus:bg-[var(--ed-inset)]", c.tur === "sayi" && "text-right tabular")} />}
                    </td>
                  ))}
                  <td className="px-1"><button type="button" className="text-muted-foreground hover:text-destructive" onClick={() => setSatirlar((l) => l.filter((_, k) => k !== ri))} aria-label="Satırı sil"><Trash2 className="size-3" /></button></td>
                </tr>
              );
            })}
            {gorunen.length > goster && <tr><td colSpan={sutunlar.length + 2} className="px-3 py-2 text-center"><Button size="sm" variant="outline" onClick={() => setGoster((g) => g + SAYFA)}>Daha fazla göster ({gorunen.length - goster} satır daha)</Button></td></tr>}
          </tbody>
          <tfoot className="sticky bottom-0 bg-card">
            <tr className="border-t font-medium">
              <td className="px-2 py-1.5 text-muted-foreground">Σ</td>
              {toplamlar.map((t, i) => <td key={i} className="px-2 py-1.5 text-right tabular">{t === null ? "" : biçim(t)}</td>)}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <Dialog open={dialog === "sutun" || dialog === "hesap"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{dialog === "hesap" ? "Hesaplanmış sütun" : "Sütun ekle"}</DialogTitle>
            <DialogDescription>{dialog === "hesap" ? "Formülde sütunlara köşeli parantezle başvurun: =[Tutar]*1,2 ya da =EĞER([Tutar]>1000;\"Yüksek\";\"Normal\")." : "Metin ya da sayı sütunu."}</DialogDescription></DialogHeader>
          <label className="flex flex-col gap-1 text-xs">Sütun adı<Input value={ad} onChange={(e) => setAd(e.target.value)} autoFocus /></label>
          {dialog === "hesap"
            ? <label className="flex flex-col gap-1 text-xs">Formül<Input className="font-mono" placeholder="=[Tutar]*1,2" value={formul} onChange={(e) => setFormul(e.target.value)} /></label>
            : <label className="flex flex-col gap-1 text-xs">Tür<select value={tur} onChange={(e) => setTur(e.target.value as "metin" | "sayi")} className="h-9 rounded-md border bg-card px-2"><option value="metin">Metin</option><option value="sayi">Sayı</option></select></label>}
          <DialogFooter><Button variant="outline" onClick={() => setDialog(null)}>Vazgeç</Button><Button onClick={sutunEkle}>Ekle</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "yapistir"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Excel'den yapıştır</DialogTitle><DialogDescription>Excel ya da Google Sheets'te hücreleri kopyalayın, aşağıya yapıştırın (Ctrl+V). Tabloda bir hücreye de doğrudan yapıştırabilirsiniz.</DialogDescription></DialogHeader>
          <textarea autoFocus value={yapistirMetin} onChange={(e) => setYapistirMetin(e.target.value)} spellCheck={false} className="h-48 resize-none rounded-md border bg-[var(--ed-inset)] p-2 font-mono text-xs outline-none" placeholder="Burada yapıştırın…" />
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2"><input type="checkbox" checked={ilkSatirBaslik} onChange={(e) => setIlkSatirBaslik(e.target.checked)} /> İlk satır başlık</label>
            <label className="flex items-center gap-2">Hedef <select value={mod} onChange={(e) => setMod(e.target.value as "degistir" | "ekle")} className="h-8 rounded-md border bg-card px-1.5"><option value="degistir">Tabloyu değiştir</option><option value="ekle">Mevcut satırlara ekle (başlıkla eşleştir)</option></select></label>
            <span className="ml-auto text-muted-foreground">{yapistirMetin ? `${yapistirCoz(yapistirMetin).length} satır algılandı` : ""}</span>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDialog(null)}>Vazgeç</Button><Button onClick={yapistirUygula} disabled={!yapistirMetin.trim()}>Aktar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "dosya"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>İçe aktar · {dosya?.dosya}</DialogTitle><DialogDescription>Dosya yalnız okunur. Sayfayı seçin, önizlemeyi kontrol edin.</DialogDescription></DialogHeader>
          {dosya && (
            <>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2">Sayfa <select value={sayfaNo} onChange={(e) => setSayfaNo(Number(e.target.value))} className="h-8 rounded-md border bg-card px-1.5">{dosya.sayfalar.map((s, i) => <option key={i} value={i}>{s.ad} ({s.satirlar.length} satır)</option>)}</select></label>
                <label className="flex items-center gap-2">Hedef <select value={mod} onChange={(e) => setMod(e.target.value as "degistir" | "ekle")} className="h-8 rounded-md border bg-card px-1.5"><option value="degistir">Tabloyu değiştir</option><option value="ekle">Mevcut satırlara ekle (başlıkla eşleştir)</option></select></label>
              </div>
              <div className="max-h-64 overflow-auto rounded-md border">
                <table className="tablo"><thead><tr>{dosya.sayfalar[sayfaNo]!.basliklar.map((b) => <th key={b}>{b}</th>)}</tr></thead>
                  <tbody>{dosya.sayfalar[sayfaNo]!.satirlar.slice(0, 8).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v === null ? "" : String(v)}</td>)}</tr>)}</tbody></table>
              </div>
            </>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setDialog(null)}>Vazgeç</Button><Button onClick={dosyaUygula}>Aktar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Alanın "Çalışmalar" sekmesi: eski Maaş Çalışmaları tuvali (tablo, sayfa, tahta, pano, senaryo, kontrol...) çalışma alanının içinde.
 * Her çalışma sunucuda tek belge (`alan:tuval*`); değişiklikler 0,7 sn sonra kaydedilir. Kayıtta sürüm denetimi var: araya başkası girdiyse
 * üzerine yazılmaz, uyarı çıkar. Maaş verisi bağlanan çalışma (kilitli rozetli) yalnız bordro.oku + alan.ucret izni olana açılır. Eski Maaş Çalışmaları belgesi "Eski çalışmaları al" ile kopyalanır.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, FolderOpen, Plus, Trash2, Download } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaTuvalOzet } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import type { DurumDeposu } from "../maas/kalici";
import { AlanIciBaglami } from "../maas/kalici";
import { ALAN_IKONLARI, CalismaAlani, simdi, type Alan } from "../maas/Tuval";
import { PALET } from "../maas/yapit/tipler";

interface Icerik { yapitlar: Alan["yapitlar"]; aktifId: string | null; durum: Alan["durum"] }
const hata = (e: unknown) => String((e as Error).message ?? e).slice(0, 160);

/** Alan içinde dikey yer dar: şerit ilk açılışta ikon satırı olur (kullanıcı değiştirdiyse dokunulmaz). */
function seritKompakt() { try { if (localStorage.getItem("serit:maas-tablo-alan") === null) localStorage.setItem("serit:maas-tablo-alan", JSON.stringify({ durum: "ikon" })); } catch { /* yok say */ } }

function Acik({ ic, ozet, geri }: { ic: CalismaAlaniIci; ozet: CalismaTuvalOzet; geri: () => void }) {
  const [alan, setAlan] = useState<Alan | null>(() => { seritKompakt(); return null; });
  const zaman = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cakismaRef = useRef(false);
  const surum = useRef(ozet.surum);
  const [cakisma, setCakisma] = useState(false);
  const [yenidenYukle, setYenidenYukle] = useState(0);
  const kaydet = useCallback((a: Alan) => {
    zaman.current = null;
    if (cakismaRef.current) return;
    const icerik: Icerik = { yapitlar: a.yapitlar, aktifId: a.aktifId, durum: a.durum };
    void window.api["alan:tuvalKaydet"]({ alanId: ic.alan.id, id: ozet.id, icerik: JSON.stringify(icerik), surum: surum.current })
      .then((r) => { surum.current = r.surum; })
      .catch((e) => {
        if (/siz açtıktan sonra|surum-cakismasi/.test(String((e as Error).message))) { cakismaRef.current = true; setCakisma(true); }
        else toast.error(`Çalışma kaydedilemedi: ${hata(e)}`);
      });
  }, [ic.alan.id, ozet.id]);
  const planla = useCallback((a: Alan) => { if (!ic.duzenle) return; if (zaman.current) clearTimeout(zaman.current); zaman.current = setTimeout(() => kaydet(a), 700); }, [ic.duzenle, kaydet]);
  const son = useRef<Alan | null>(null);
  useEffect(() => () => { if (zaman.current && son.current) { clearTimeout(zaman.current); kaydet(son.current); } }, [kaydet]);
  useEffect(() => {
    void window.api["alan:tuvalAc"]({ alanId: ic.alan.id, id: ozet.id }).then((r) => {
      let c: Partial<Icerik> = {};
      try { c = JSON.parse(r.icerik) as Partial<Icerik>; } catch { /* boş çalışma */ }
      const a: Alan = { id: String(r.id), ad: r.ad, ikon: r.ikon, renk: r.renk, tarih: simdi(), yapitlar: c.yapitlar ?? [], aktifId: c.aktifId ?? null, durum: c.durum ?? {} };
      surum.current = r.surum; cakismaRef.current = false; setCakisma(false);
      son.current = a; setAlan(a);
    }).catch((e) => { toast.error(`Çalışma açılamadı: ${hata(e)}`); geri(); });
  }, [ic.alan.id, ozet.id, geri, yenidenYukle]);
  const depo = useMemo<DurumDeposu>(() => ({
    al: (y, k) => son.current?.durum[y]?.[k],
    koy: (y, k, v) => { const a = son.current; if (!a) return; (a.durum[y] ??= {})[k] = v; planla(a); },
  }), [planla]);
  if (!alan) return <p className="text-sm text-muted-foreground">Çalışma yükleniyor…</p>;
  return (
    <div className="-mx-1 h-[calc(100vh-10.5rem)] min-h-[520px]">
      {cakisma && (
        <div className="mx-3 mb-1 flex items-center gap-3 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs">
          <span className="flex-1"><b>Başka biri bu çalışmayı değiştirdi.</b> Sizin son değişiklikleriniz kaydedilmedi; üzerine yazmamak için kayıt durdu. Son hâlini yükleyin (kaydedilmemiş değişiklikleriniz kaybolur).</span>
          <Button size="xs" onClick={() => { setAlan(null); setYenidenYukle((n) => n + 1); }}>Son hâlini yükle</Button>
        </div>
      )}
      <AlanIciBaglami.Provider value={true}><CalismaAlani key={`${alan.id}-${yenidenYukle}`} alan={alan} depo={depo} onGeri={geri} onDegisti={(y, ai) => { alan.yapitlar = y; alan.aktifId = ai; planla(alan); }} /></AlanIciBaglami.Provider>
    </div>
  );
}

export default function Tuvaller({ ic }: { ic: CalismaAlaniIci }) {
  const [liste, setListe] = useState<CalismaTuvalOzet[] | null>(null);
  const [acik, setAcik] = useState<CalismaTuvalOzet | null>(null);
  const [ekle, setEkle] = useState(false);
  const [ad, setAd] = useState(""); const [ikon, setIkon] = useState("tablo"); const [renk, setRenk] = useState(0);
  const [sil, setSil] = useState<CalismaTuvalOzet | null>(null);
  const yukle = useCallback(() => { void window.api["alan:tuvalListe"]({ alanId: ic.alan.id }).then(setListe).catch((e) => toast.error(hata(e))); }, [ic.alan.id]);
  useEffect(() => { setAcik(null); setListe(null); yukle(); }, [yukle]);

  if (acik) return <Acik ic={ic} ozet={acik} geri={() => { setAcik(null); yukle(); }} />;
  const olustur = async () => {
    try {
      const r = await window.api["alan:tuvalKaydet"]({ alanId: ic.alan.id, ad: ad.trim(), ikon, renk });
      setEkle(false); setAd("");
      setAcik({ id: r.id, ad: ad.trim(), ikon, renk, yapitSayisi: 0, guncelleme: new Date().toISOString(), surum: r.surum, maasli: false, kilitli: false });
    } catch (e) { toast.error(hata(e)); }
  };
  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">Tablo, sayfa, beyaz tahta, pano ve kontrol yapıtlarından oluşan çalışmalar (eski Maaş Çalışmaları). Değişiklikler otomatik kaydedilir; maaş tablosu işaretleyen ya da modül verisi bağlayan çalışma kilitlenir (ücret izni ister); TC ve IBAN koymayın.</p>
        {ic.duzenle && <Button size="sm" onClick={() => setEkle(true)}><Plus className="size-3.5" /> Çalışma ekle</Button>}
      </div>
      {liste === null ? <p className="text-sm text-muted-foreground">Yükleniyor…</p> : liste.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-card/40 p-10 text-center">
          <FolderOpen className="size-9 text-muted-foreground" />
          <div className="text-sm text-muted-foreground">Bu alanda henüz çalışma yok.</div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border bg-card">
          <table className="tablo">
            <thead><tr><th>Çalışma</th><th>Yapıt</th><th>Son değişiklik</th><th className="w-40" /></tr></thead>
            <tbody>
              {liste.map((t) => {
                const I = ALAN_IKONLARI[t.ikon]?.ikon ?? FileSpreadsheet;
                const r = PALET[t.renk % PALET.length];
                return (
                  <tr key={t.id} className="cursor-pointer hover:bg-accent/40" onDoubleClick={() => !t.kilitli && setAcik(t)}>
                    <td><span className="flex items-center gap-2.5"><span className="flex size-7 items-center justify-center rounded-md" style={{ background: `color-mix(in srgb, ${r} 22%, transparent)` }}><I className="size-4" style={{ color: r }} /></span><b>{t.ad}</b>{t.maasli && <span className="rounded border px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground" title="Maaş verisi içerir; bordro okuma + ücret alanı izni ister">{t.kilitli ? "maaş · kilitli" : "maaş"}</span>}</span></td>
                    <td>{t.yapitSayisi}</td>
                    <td className="text-muted-foreground">{new Date(t.guncelleme).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td><span className="flex justify-end gap-2"><Button size="sm" variant="outline" disabled={t.kilitli} onClick={() => setAcik(t)}>{t.kilitli ? "Kilitli" : "Aç"}</Button>{ic.duzenle && !t.kilitli && <Button size="sm" variant="outline" className="text-destructive" onClick={() => setSil(t)}><Trash2 className="size-3.5" /></Button>}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={ekle} onOpenChange={setEkle}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Çalışma ekle</DialogTitle><DialogDescription>Ad, simge ve renk seçin. Örn. "Aralık 2026 maaşları".</DialogDescription></DialogHeader>
          <label className="flex flex-col gap-1 text-xs">Ad<Input autoFocus value={ad} onChange={(e) => setAd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ad.trim()) void olustur(); }} /></label>
          <div className="text-xs">Simge<div className="mt-1 flex flex-wrap gap-1.5">{Object.entries(ALAN_IKONLARI).map(([k, v]) => <button key={k} type="button" title={v.ad} onClick={() => setIkon(k)} className={cn("flex size-9 items-center justify-center rounded-md border", ikon === k ? "border-primary bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:bg-accent")}><v.ikon className="size-4" /></button>)}</div></div>
          <div className="text-xs">Renk<div className="mt-1 flex flex-wrap gap-2">{PALET.map((h, i) => <button key={h} type="button" onClick={() => setRenk(i)} aria-label={`Renk ${i + 1}`} className={cn("size-6 rounded-full border", renk === i && "ring-2 ring-primary ring-offset-2 ring-offset-background")} style={{ background: h }} />)}</div></div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setEkle(false)}>Vazgeç</Button><Button disabled={!ad.trim()} onClick={() => void olustur()}>Ekle</Button></div>
        </DialogContent>
      </Dialog>
      <Onay acik={!!sil} baslik="Çalışma silinsin mi?" aciklama={`"${sil?.ad ?? ""}" ve içindeki ${sil?.yapitSayisi ?? 0} yapıt kalıcı olarak silinir.`} kapat={() => setSil(null)}
        onayla={async () => { if (!sil) return; try { await window.api["alan:tuvalSil"]({ alanId: ic.alan.id, id: sil.id }); setSil(null); yukle(); } catch (e) { toast.error(hata(e)); } }} />
    </div>
  );
}

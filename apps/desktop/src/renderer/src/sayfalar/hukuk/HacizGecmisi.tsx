/**
 * Haciz geçmişi: kişinin dosyalarını sırayla, ay ay kesintileri ve kapama yazılarıyla gösterir;
 * eski kesintiyi elle girme, kapama yazısı yükleme/indirme ve haciz Excel'inden toplu aktarım.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Download, FileUp, Trash2 } from "lucide-react";
import type { IcraGecmisDosya, IcraGecmisSonuc } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const donemAdi = (d: string) => { const [y, a] = d.split("-"); return `${AYLAR[Number(a) - 1] ?? a} ${y}`; };
const buAy = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
const KAYNAK: Record<string, string> = { BORDRO: "Bordro", ELLE: "Elle girildi", EXCEL: "Excel aktarımı" };
const boyutMetni = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function DosyaKarti({ d, yenile, saltOkunur }: { d: IcraGecmisDosya; yenile: () => Promise<void>; saltOkunur: boolean }) {
  const [acik, setAcik] = useState(d.durum !== "KAPANDI");
  const [donem, setDonem] = useState(buAy());
  const [tutar, setTutar] = useState("");
  const [not, setNot] = useState("");
  const [yazTarihi, setYazTarihi] = useState("");
  const [mesgul, setMesgul] = useState(false);

  const calistir = async (is: () => Promise<unknown>, basari: string) => {
    setMesgul(true);
    try { await is(); toast.success(basari); await yenile(); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const kesintiEkle = () => {
    const kurus = metindenKurus(tutar);
    if (!/^\d{4}-\d{2}$/.test(donem)) { toast.error("Dönem YYYY-AA olmalı"); return; }
    if (!(kurus > 0)) { toast.error("Tutar sıfırdan büyük olmalı"); return; }
    void calistir(() => window.api["icra:kesintiKaydet"](d.id, donem, kurus, not.trim() || null), "Kesinti kaydedildi").then(() => { setTutar(""); setNot(""); });
  };
  const yazıYukle = async () => {
    const yol = await window.api["dosya:kapamaSec"]();
    if (!yol) return;
    await calistir(() => window.api["icra:kapamaYukle"](d.id, yol, yazTarihi || null, null), "Kapama yazısı yüklendi");
    setYazTarihi("");
  };

  return (
    <div className="rounded border">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left" onClick={() => setAcik(!acik)}>
        {acik ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="text-xs font-semibold tabular">{d.sira}.</span>
        <span className="text-sm font-medium">{[d.icraDairesi, d.dosyaNo].filter(Boolean).join(" · ") || d.tur}</span>
        <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", d.durum === "KAPANDI" ? "bg-muted text-muted-foreground" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300")}>
          {d.durum}{d.durum !== "KAPANDI" && !d.aktif ? " · bordroda kesilmiyor" : ""}
        </span>
        <span className="flex-1" />
        <span className="text-xs text-muted-foreground tabular">
          Kesilen {kurustanMetin(d.kesilenKurus)}{d.toplamBorcKurus != null ? ` / ${kurustanMetin(d.toplamBorcKurus)} · Kalan ${kurustanMetin(d.kalanKurus)}` : ""}
        </span>
      </button>
      {acik && (
        <div className="space-y-3 border-t px-3 py-3">
          {d.alacakli && <p className="text-xs text-muted-foreground">Alacaklı: {d.alacakli}</p>}
          {d.kesintiler.length === 0 ? (
            <p className="text-xs text-muted-foreground">Henüz kesinti yok.</p>
          ) : (
            <table className="w-full text-xs">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2 font-medium">Ay</th><th className="py-1 pr-2 text-right font-medium">Tutar</th><th className="py-1 pr-2 font-medium">Kaynak</th><th className="py-1 font-medium">Not</th><th /></tr></thead>
              <tbody>
                {d.kesintiler.map((k) => (
                  <tr key={`${k.donem}-${k.kaynak}`} className="border-t">
                    <td className="py-1 pr-2">{donemAdi(k.donem)}</td>
                    <td className="py-1 pr-2 text-right tabular">{kurustanMetin(k.tutarKurus)}</td>
                    <td className="py-1 pr-2">{KAYNAK[k.kaynak]}</td>
                    <td className="py-1 text-muted-foreground">{k.aciklama ?? ""}</td>
                    <td className="py-1 text-right">
                      {!saltOkunur && k.id != null && (
                        <Button size="icon" variant="ghost" className="size-6 text-destructive" title="Kesintiyi sil" disabled={mesgul}
                          onClick={() => void calistir(() => window.api["icra:kesintiSil"](k.id!), "Kesinti silindi")}><Trash2 className="size-3" /></Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!saltOkunur && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">Ay<Input className="mt-1 h-8 w-28" value={donem} onChange={(e) => setDonem(e.target.value)} placeholder="2026-09" /></label>
              <label className="text-xs">Tutar (TL)<Input className="mt-1 h-8 w-32" value={tutar} onChange={(e) => setTutar(e.target.value)} placeholder="10.000,00" /></label>
              <label className="text-xs">Not<Input className="mt-1 h-8 w-48" value={not} onChange={(e) => setNot(e.target.value)} /></label>
              <Button size="sm" variant="outline" disabled={mesgul} onClick={kesintiEkle}>Eski kesinti ekle</Button>
              <p className="basis-full text-[11px] text-muted-foreground">Bordroda o ay bu dosyadan kesinti yapılmışsa bordro tutarı geçerlidir; ayrıca girilemez.</p>
            </div>
          )}
          <div className="space-y-1 border-t pt-2">
            <p className="text-xs font-semibold">Kapama yazıları</p>
            {d.yazilar.length === 0 && <p className="text-xs text-muted-foreground">Yüklenmiş yazı yok.</p>}
            {d.yazilar.map((y) => (
              <div key={y.id} className="flex items-center gap-2 text-xs">
                <a className="inline-flex items-center gap-1 underline" href={`/api/icra/kapama/${y.id}`} download={y.dosyaAdi}><Download className="size-3" />{y.dosyaAdi}</a>
                <span className="text-muted-foreground">{boyutMetni(y.boyut)}{y.yaziTarihi ? ` · yazı tarihi ${y.yaziTarihi.split("-").reverse().join(".")}` : ""}</span>
                {!saltOkunur && (
                  <Button size="icon" variant="ghost" className="size-6 text-destructive" title="Yazıyı sil" disabled={mesgul}
                    onClick={() => void calistir(() => window.api["icra:kapamaSil"](y.id), "Yazı silindi")}><Trash2 className="size-3" /></Button>
                )}
              </div>
            ))}
            {!saltOkunur && (
              <div className="flex items-end gap-2 pt-1">
                <label className="text-xs">Yazı tarihi<Input type="date" className="mt-1 h-8 w-40" value={yazTarihi} onChange={(e) => setYazTarihi(e.target.value)} /></label>
                <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void yazıYukle()}><FileUp /> Kapama yazısı yükle</Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function HacizGecmisiPenceresi({ personelId, baslik, kapat, degisti }: { personelId: number; baslik: string; kapat: () => void; degisti: () => void }) {
  const saltOkunur = useSaltOkunur();
  const [dosyalar, setDosyalar] = useState<IcraGecmisDosya[] | null>(null);
  const yukle = useCallback(async () => { setDosyalar(await window.api["icra:gecmis"](personelId)); degisti(); }, [personelId, degisti]);
  useEffect(() => { void window.api["icra:gecmis"](personelId).then(setDosyalar).catch((e) => toast.error(hataMesaji(e))); }, [personelId]);
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Haciz geçmişi · {baslik}</DialogTitle>
          <DialogDescription>Dosyalar sırayla listelenir; kesintiler hangi ayda yapıldığıyla görünür.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {dosyalar === null && <p className="text-sm text-muted-foreground">Yükleniyor…</p>}
          {dosyalar?.length === 0 && <p className="text-sm text-muted-foreground">Bu kişiye ait haciz/nafaka dosyası yok.</p>}
          {dosyalar?.map((d) => <DosyaKarti key={d.id} d={d} yenile={yukle} saltOkunur={saltOkunur} />)}
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Kapat</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DURUM_RENK: Record<string, string> = {
  YENI: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  GUNCELLE: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  AYNI: "bg-muted text-muted-foreground",
  HATA: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

export function HacizExcelPenceresi({ kapat, uygulandi }: { kapat: () => void; uygulandi: () => void }) {
  const [yol, setYol] = useState<string | null>(null);
  const [sonuc, setSonuc] = useState<IcraGecmisSonuc | null>(null);
  const [aktifYap, setAktifYap] = useState(false);
  const [secili, setSecili] = useState<Set<string>>(new Set());
  const [mesgul, setMesgul] = useState(false);

  const secim = useMemo(() => ({ aktifYap, secilen: [...secili] }), [aktifYap, secili]);

  const dosyaSec = async () => {
    const y = await window.api["dosya:icraSec"]();
    if (!y) return;
    setMesgul(true);
    try {
      const s = await window.api["icra:gecmisExcelOnizle"](y, { aktifYap });
      setYol(y); setSonuc(s);
      setSecili(new Set(s.satirlar.filter((r) => r.durum !== "HATA" && r.durum !== "AYNI").map((r) => r.anahtar)));
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const uygula = async () => {
    if (!yol) return;
    setMesgul(true);
    try {
      const s = await window.api["icra:gecmisExcelUygula"](yol, secim);
      setSonuc(s);
      toast.success(`${s.ozet.yeni} yeni dosya, ${s.ozet.guncellenen} güncelleme, ${s.ozet.kesinti} kesinti aktarıldı`);
      uygulandi();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const degistir = (k: string, v: boolean) => setSecili((o) => { const n = new Set(o); if (v) n.add(k); else n.delete(k); return n; });

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Haciz Excel'inden geçmiş aktarımı</DialogTitle>
          <DialogDescription>
            "HACİZ ANA LİSTE" sayfası açık, "… BİTEN" sayfaları kapalı dosya olarak okunur. Yılsız ay sütunları 2016 sayılır. Önce önizleme görürsünüz; bir şey yazılmaz.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" disabled={mesgul || sonuc?.uygulandi} onClick={() => void dosyaSec()}><FileUp /> Excel seç (.xls / .xlsx)</Button>
          {yol && <span className="text-xs text-muted-foreground">{sonuc?.dosya}</span>}
          <label className="flex items-center gap-2 text-xs">
            <Checkbox checked={aktifYap} onCheckedChange={(v) => setAktifYap(v === true)} disabled={!!sonuc?.uygulandi} />
            Açık dosyalar bordroda otomatik kesilsin
          </label>
        </div>
        {sonuc && (
          <>
            <p className="text-xs">
              {sonuc.uygulandi ? "Uygulandı: " : "Önizleme: "}
              <b>{sonuc.ozet.yeni}</b> yeni · <b>{sonuc.ozet.guncellenen}</b> güncellenecek · <b>{sonuc.ozet.ayni}</b> aynı · <b className={sonuc.ozet.hata ? "text-red-700" : ""}>{sonuc.ozet.hata}</b> hatalı · {sonuc.ozet.kesinti} kesinti
            </p>
            {sonuc.genel.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-700 dark:text-amber-400">{sonuc.genel.map((g, i) => <li key={i}>{g}</li>)}</ul>}
            <div className="max-h-[48vh] overflow-auto rounded border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-background"><tr className="text-left text-muted-foreground">
                  <th className="p-1.5" /><th className="p-1.5 font-medium">Durum</th><th className="p-1.5 font-medium">Sayfa</th><th className="p-1.5 font-medium">Kişi</th>
                  <th className="p-1.5 font-medium">Dosya</th><th className="p-1.5 text-right font-medium">Borç</th><th className="p-1.5 text-right font-medium">Kesinti</th><th className="p-1.5 font-medium">Aylar</th><th className="p-1.5 font-medium">Not</th>
                </tr></thead>
                <tbody>
                  {sonuc.satirlar.map((r) => (
                    <tr key={r.anahtar} className="border-t align-top">
                      <td className="p-1.5"><Checkbox disabled={r.durum === "HATA" || !!sonuc.uygulandi} checked={secili.has(r.anahtar)} onCheckedChange={(v) => degistir(r.anahtar, v === true)} /></td>
                      <td className="p-1.5"><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", DURUM_RENK[r.durum])}>{r.durum}</span></td>
                      <td className="p-1.5">{r.sayfa}{r.kapali ? " (kapalı)" : ""}</td>
                      <td className="p-1.5">{r.kisi}{r.eslesme ? <span className="text-muted-foreground"> · {r.eslesme === "SICIL" ? "sicil" : "ad"}</span> : null}</td>
                      <td className="p-1.5">{r.dosyaNo ?? "—"}</td>
                      <td className="p-1.5 text-right tabular">{r.toplamBorcKurus != null ? kurustanMetin(r.toplamBorcKurus) : "—"}</td>
                      <td className="p-1.5 text-right tabular">{r.kesintiAdet} × · {kurustanMetin(r.kesintiToplamKurus)}</td>
                      <td className="p-1.5">{r.ilkDonem ? `${r.ilkDonem} → ${r.sonDonem}` : ""}</td>
                      <td className="p-1.5 text-muted-foreground">{[r.mesaj, ...r.uyarilar].filter(Boolean).join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>{sonuc?.uygulandi ? "Kapat" : "Vazgeç"}</Button>
          {sonuc && !sonuc.uygulandi && <Button disabled={mesgul || secili.size === 0} onClick={() => void uygula()}>Seçilenleri uygula ({secili.size})</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

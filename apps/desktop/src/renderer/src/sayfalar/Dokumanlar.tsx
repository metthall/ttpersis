/**
 * Ofis Araçları > Dokümanlar (yalnız sunucu/web sürümü): Word, Excel ve PDF dosyalarını sürümlü saklar.
 * Firma seçiliyse o firmanın ve genel dokümanlar, "Tüm firmalar"da erişilebilen hepsi listelenir.
 * Eski sürüme dönüş yeni sürüm ekler. Web'de "dışarıda aç" = indir, düzenle, "Yeni sürüm yükle".
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CloudUpload, Download, FileSpreadsheet, FileText, FileType2, History, Mail, Pencil, Plus, Send, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import type { DokumanBilgisi, DokumanSurumu } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { islemIzni } from "../lib/alan-izin";
import { kullaniciIzinleri } from "../moduller";

const hata = (e: unknown) => toast.error(hataMesaji(e));
const bayt = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const zaman = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}`;
const IKON = { DOCX: FileText, XLSX: FileSpreadsheet, PDF: FileType2 } as const;
const TUR_RENK = { DOCX: "bg-info/15 text-info", XLSX: "bg-success/15 text-success", PDF: "bg-destructive/15 text-destructive" } as const;

export default function Dokumanlar() {
  const { firma } = useCalisma();
  const firmaId = firma?.id ?? null;
  const yazar = islemIzni("dokuman.yaz");
  const driveYazar = Boolean(kullaniciIzinleri()) && islemIzni("google.drive");
  const gmailYazar = Boolean(kullaniciIzinleri()) && islemIzni("google.gmail");
  const [liste, setListe] = useState<DokumanBilgisi[]>([]);
  const [secili, setSecili] = useState<number | null>(null);
  const [surumler, setSurumler] = useState<DokumanSurumu[]>([]);
  const [klasor, setKlasor] = useState<string | null>(null);
  const [ara, setAra] = useState("");
  const [genel, setGenel] = useState(false);
  const [mailAcik, setMailAcik] = useState(false);
  const [mailKime, setMailKime] = useState("");
  const [mailCc, setMailCc] = useState("");
  const [mailKonu, setMailKonu] = useState("");
  const [mailMetin, setMailMetin] = useState("");
  const [mailGonderiliyor, setMailGonderiliyor] = useState(false);

  const yukle = useCallback(() => window.api["dokuman:liste"](firmaId).then(setListe, hata), [firmaId]);
  useEffect(() => { setSecili(null); void yukle(); }, [yukle]);
  const sec = liste.find((d) => d.id === secili) ?? null;
  const surumYukle = useCallback(() => (secili ? window.api["dokuman:surumler"](secili).then(setSurumler, hata) : Promise.resolve(setSurumler([]))), [secili]);
  useEffect(() => { void surumYukle(); }, [surumYukle]);

  const klasorler = useMemo(() => [...new Set(liste.map((d) => d.klasor).filter(Boolean))].sort(), [liste]);
  const gorunen = liste.filter((d) => (klasor === null || d.klasor === klasor) && d.ad.toLocaleLowerCase("tr").includes(ara.toLocaleLowerCase("tr")));
  const topBoyut = liste.reduce((t, d) => t + d.boyut, 0);
  const calistir = (is: () => Promise<unknown>) => void is().catch(hata);

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div>
        <h1 className="font-mono text-xl font-semibold">Dokümanlar</h1>
        <p className="text-sm text-muted-foreground">Word, Excel ve PDF dosyalarını sakla, indir, yeni sürüm yükle, eski sürüme dön. {firma ? firma.unvan : "Tüm firmalar"}</p>
      </div>
      <div className="grid grid-cols-4 rounded border bg-card text-sm">
        {[["Doküman", String(liste.length)], ["Klasör", String(klasorler.length)], ["Toplam boyut", bayt(topBoyut)], ["Genel (tüm firmalar)", String(liste.filter((d) => d.firma_id === null).length)]].map(([a, b], i) => (
          <div key={a} className={cn("px-4 py-2", i > 0 && "border-l")}><div className="text-xs text-muted-foreground">{a}</div><div className="font-mono text-lg font-semibold">{b}</div></div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_340px] gap-4">
        <section className="flex min-h-0 flex-col rounded border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <Input className="h-8 w-56" placeholder="Ad ara" value={ara} onChange={(e) => setAra(e.target.value)} />
            <select className="h-8 rounded border bg-background px-2 text-sm" value={klasor ?? ""} onChange={(e) => setKlasor(e.target.value || null)}>
              <option value="">Tüm klasörler</option>{klasorler.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <span className="flex-1" />
            {yazar && (
              <>
                <label className="flex items-center gap-1 text-xs text-muted-foreground" title="İşaretliyse tüm firmalar görür">
                  <input type="checkbox" checked={genel || firmaId === null} disabled={firmaId === null} onChange={(e) => setGenel(e.target.checked)} /> Genel
                </label>
                <Button size="sm" onClick={() => calistir(async () => {
                  const ad = klasor ? { klasor } : {};
                  const id = await window.api["dokuman:yukle"](genel || firmaId === null ? null : firmaId, ad);
                  if (id) { await yukle(); setSecili(id); toast.success("Doküman eklendi"); }
                })}><Plus /> Yükle</Button>
              </>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card font-mono text-[11px] uppercase text-muted-foreground"><tr className="border-b border-foreground">
                <th className="px-3 py-2 text-left">Ad</th><th className="px-3 py-2 text-left">Tür</th><th className="px-3 py-2 text-left">Sürüm</th><th className="px-3 py-2 text-left">Değişiklik</th><th className="px-3 py-2 text-left">Kim</th>
              </tr></thead>
              <tbody>
                {gorunen.map((d) => {
                  const I = IKON[d.tur];
                  return (
                    <tr key={d.id} onClick={() => setSecili(d.id)} className={cn("cursor-pointer border-b border-dotted hover:bg-accent", d.id === secili && "bg-primary/10")}>
                      <td className="px-3 py-2"><div className="flex items-center gap-2"><I className="size-4 text-muted-foreground" />{d.ad}</div>
                        <div className="text-xs text-muted-foreground">{d.klasor || "Klasörsüz"}{d.firma_id === null ? " · genel" : ""}</div></td>
                      <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs", TUR_RENK[d.tur])}>{d.tur}</span></td>
                      <td className="px-3 py-2 font-mono">v{d.guncel_no}</td>
                      <td className="px-3 py-2 text-muted-foreground">{zaman(d.guncelleme)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{d.son_kullanici}</td>
                    </tr>
                  );
                })}
                {!gorunen.length && <tr><td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">Doküman yok{yazar ? ". Yükle düğmesiyle ekleyin." : "."}</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <aside className="flex min-h-0 flex-col gap-3 overflow-auto">
          {!sec ? <div className="rounded border bg-card p-4 text-sm text-muted-foreground">Sürüm geçmişi için bir doküman seçin.</div> : (
            <>
              <div className="rounded border bg-card">
                <div className="flex items-center justify-between border-b px-3 py-2 font-mono text-sm font-semibold"><span className="truncate">{sec.ad}</span><span className="rounded-full bg-muted px-2 text-xs">v{sec.guncel_no}</span></div>
                <div className="flex flex-wrap gap-2 p-3">
                  <Button size="sm" onClick={() => calistir(() => window.api["dokuman:indir"](sec.id, sec.guncel_no))}><Download /> İndir (dışarıda aç)</Button>
                  {driveYazar && <Button size="sm" variant="outline" onClick={() => calistir(async () => {
                    const r = await window.api["google:driveDokumanAktar"]({ dokumanId: sec.id, surumNo: sec.guncel_no });
                    toast.success(`Drive'a aktarıldı: ${r.ad}`, r.url ? { action: { label: "Aç", onClick: () => window.open(r.url!, "_blank", "noopener,noreferrer") } } : undefined);
                  })}><CloudUpload /> Drive'a Aktar</Button>}
                  {gmailYazar && <Button size="sm" variant="outline" onClick={() => {
                    setMailKonu(sec.ad);
                    setMailMetin(`${sec.ad} (v${sec.guncel_no}) ektedir.`);
                    setMailAcik(true);
                  }}><Mail /> Gmail ile Gönder</Button>}
                  {yazar && <Button size="sm" variant="outline" onClick={() => calistir(async () => {
                    const no = await window.api["dokuman:surumYukle"](sec.id, null);
                    if (no) { await yukle(); await surumYukle(); toast.success(`v${no} yüklendi`); }
                  })}><Upload /> Yeni sürüm yükle</Button>}
                  {yazar && <Button size="sm" variant="ghost" title="Yeniden adlandır / klasör" onClick={() => calistir(async () => {
                    const ad = window.prompt("Doküman adı", sec.ad);
                    if (ad === null) return;
                    const k = window.prompt("Klasör (boş = klasörsüz; alt klasör için / kullanın)", sec.klasor);
                    await window.api["dokuman:guncelle"](sec.id, { ad: ad.trim() || sec.ad, ...(k === null ? {} : { klasor: k }) });
                    await yukle();
                  })}><Pencil /></Button>}
                  {yazar && <Button size="sm" variant="ghost" title="Sil (tüm sürümler)" onClick={() => calistir(async () => {
                    if (!window.confirm(`“${sec.ad}” ve bütün sürümleri silinsin mi?`)) return;
                    await window.api["dokuman:sil"](sec.id); setSecili(null); await yukle();
                  })}><Trash2 /></Button>}
                </div>
                <div className="border-t px-3 py-2 text-xs text-muted-foreground">Dışarıda düzenledikten sonra “Yeni sürüm yükle” ile geri getirin; dosya üzerine yazılmaz, eski sürüm kalır.</div>
              </div>
              <div className="rounded border bg-card">
                <div className="flex items-center gap-2 border-b px-3 py-2 font-mono text-sm font-semibold"><History className="size-4" /> Sürüm geçmişi</div>
                <ul className="divide-y divide-dotted px-3">
                  {surumler.map((s) => (
                    <li key={s.id} className="py-2 text-sm">
                      <div className="flex items-center gap-2"><span className={cn("size-2.5 rounded-full", s.guncel ? "bg-primary" : "bg-border")} /><b>v{s.no}</b>{s.guncel && <span className="text-xs text-primary">şimdiki</span>}<span className="ml-auto text-xs text-muted-foreground">{bayt(s.boyut)}</span></div>
                      <div className="pl-4 text-xs text-muted-foreground">{s.kullanici} · {zaman(s.olusturma)}{s.aciklama ? ` · ${s.aciklama}` : ""}</div>
                      <div className="flex gap-1 pl-3 pt-1">
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => calistir(() => window.api["dokuman:indir"](sec.id, s.no))}><Download /> İndir</Button>
                        {yazar && !s.guncel && <Button size="sm" variant="ghost" className="h-7" onClick={() => calistir(async () => {
                          if (!window.confirm(`v${s.no} sürümüne dönülsün mü? (yeni sürüm olarak eklenir)`)) return;
                          await window.api["dokuman:geriAl"](sec.id, s.no); await yukle(); await surumYukle();
                        })}>Bu sürüme dön</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </aside>
      </div>
      <Dialog open={mailAcik} onOpenChange={setMailAcik}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Gmail ile Gönder</DialogTitle>
            <DialogDescription>{sec ? `${sec.ad} (v${sec.guncel_no}) ek olarak gönderilir.` : ""}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Alıcı (virgülle ayırabilirsiniz)</Label>
              <Input value={mailKime} onChange={(e) => setMailKime(e.target.value)} placeholder="ornek@sirketiniz.com" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">CC (isteğe bağlı)</Label>
              <Input value={mailCc} onChange={(e) => setMailCc(e.target.value)} placeholder="bilgi@sirketiniz.com" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Konu</Label>
              <Input value={mailKonu} onChange={(e) => setMailKonu(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Mesaj</Label>
              <Textarea rows={4} value={mailMetin} onChange={(e) => setMailMetin(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMailAcik(false)}>Vazgeç</Button>
            <Button disabled={mailGonderiliyor || !sec || !mailKime.trim() || !mailKonu.trim() || !mailMetin.trim()} onClick={() => {
              if (!sec) return;
              const kime = mailKime.split(/[;,]+/).map((s) => s.trim()).filter(Boolean);
              const cc = mailCc.split(/[;,]+/).map((s) => s.trim()).filter(Boolean);
              setMailGonderiliyor(true);
              void window.api["google:gmailGonder"]({ kime, cc, konu: mailKonu.trim(), metin: mailMetin, dokumanId: sec.id, surumNo: sec.guncel_no })
                .then(() => { toast.success("E-posta gönderildi"); setMailAcik(false); setMailKime(""); setMailCc(""); }, hata)
                .finally(() => setMailGonderiliyor(false));
            }}><Send /> {mailGonderiliyor ? "Gönderiliyor…" : "Gönder"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** AI > Bağlantılar (yalnız sunucu sürümü): programın konuştuğu dış servisler. Kurallar sunucuda (rotalar/dis-baglanti.ts); kayıtlı anahtar buraya gelmez. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ExternalLink, FlaskConical, Loader2, LogIn, Pencil, Plug2, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { BAGLANTI_TURLERI, mcpMi, type BaglantiCagrisi, type BaglantiOzeti, type BaglantiTuru } from "@bordro/db/akis";
import { Onay } from "@/components/Onay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { kullaniciIzinleri } from "../../moduller";
import { istek } from "../../web/api-istemci";
import { Kopyala } from "../api/AnahtarPenceresi";
import { zamanYaz } from "../otomasyon/ortak";
import { Bos, Kart, Tablo, tdS, thS } from "../prim/ortak";
import { DisBaglantiPenceresi } from "./DisBaglantiPenceresi";

interface Google { durum: string; hesap: string | null; servisler: Record<string, boolean>; /** Açık ama hesap yeniden bağlanana dek çalışmaz */ izinEksik: string[] }
interface Ozet { liste: BaglantiOzeti[]; google: Google }
interface Deneme { tamam: boolean; mesaj: string; girisGerekli: boolean }
const KOK = "/api/dis-baglantilar";

export default function Baglantilar() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Bağlantılar yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

function Icerik() {
  const [o, setO] = useState<Ozet | null>(null), [cagrilar, setCagrilar] = useState<BaglantiCagrisi[]>([]), [hata, setHata] = useState(""), [acik, setAcik] = useState<BaglantiOzeti | "yeni" | null>(null);
  const [silinen, setSilinen] = useState<BaglantiOzeti | null>(null), [adres, setAdres] = useState(""), [denenen, setDenenen] = useState<Record<number, string | "suruyor">>({}), [yenilenen, setYenilenen] = useState<BaglantiOzeti | null>(null);
  const yenile = useCallback(async () => {
    try { const [x, y] = await Promise.all([istek<Ozet>("GET", KOK), istek<{ liste: BaglantiCagrisi[] }>("GET", `${KOK}/cagrilar`)]); setO(x); setCagrilar(y.liste); setHata(""); } catch (e) { setHata(hataMesaji(e)); }
  }, []);
  useEffect(() => { void yenile(); }, [yenile]);
  // Telegram sohbeti ve başka sekmede biten giriş kendiliğinden görünsün
  useEffect(() => { const f = () => { if (document.visibilityState === "visible") void yenile(); }, s = setInterval(f, 30_000); window.addEventListener("focus", f); return () => { clearInterval(s); window.removeEventListener("focus", f); }; }, [yenile]);
  const dene = async (id: number) => {
    setDenenen((l) => ({ ...l, [id]: "suruyor" }));
    // Hata ve giriş gereği sunucuda yazılıdır, listeyle gelir; burada yalnız başarı iletisi tutulur
    let mesaj = ""; try { const r = await istek<Deneme>("POST", `${KOK}/${id}/dene`); if (r.tamam) mesaj = r.mesaj; } catch (e) { toast.error(hataMesaji(e)); }
    await yenile(); setDenenen((l) => ({ ...l, [id]: mesaj }));
  };
  const islem = async (f: () => Promise<unknown>, m?: string) => { try { await f(); if (m) toast.success(m); } catch (e) { toast.error(hataMesaji(e)); } await yenile(); };
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Plug2 className="size-5 text-primary" /> Bağlantılar</h1>
        <p className="mr-auto max-w-3xl text-sm text-muted-foreground">Eklediğiniz servis, akışlarda adım, asistanda ve agentlarda araç olarak kendiliğinden görünür. TC ve IBAN bu servislere gitmez.</p>
        <Button size="sm" onClick={() => setAcik("yeni")}><Plus /> Bağlantı ekle</Button>
      </div>
      {hata && <Kart><Bos>{hata}</Bos></Kart>}
      {!o ? !hata && <Kart><Bos>Yükleniyor…</Bos></Kart> : (
        <>
          {o.liste.map((b) => <BaglantiKarti key={b.id} b={b} deneme={denenen[b.id]} dene={() => void dene(b.id)} duzenle={() => setAcik(b)} sil={() => setSilinen(b)} islem={islem} adresYenile={() => setYenilenen(b)} />)}
          {!o.liste.length && <Kart><Bos>Henüz bağlantı yok. Notion, Craft, Miro, Telegram ve ötekileri “Bağlantı ekle” ile tanımlayın.</Bos></Kart>}
          <GoogleKarti g={o.google} />
          <Cagrilar l={cagrilar} />
        </>
      )}
      {acik && <DisBaglantiPenceresi satir={acik === "yeni" ? null : acik} kapat={() => setAcik(null)} bitti={(id, tur, yeni) => { setAcik(null); toast.success("Bağlantı kaydedildi"); if (yeni) setAdres(yeni); if (tur === "webhook") void yenile(); else void dene(id); }} />}
      <Onay acik={!!silinen} kapat={() => setSilinen(null)} baslik={`"${silinen?.ad ?? ""}" silinsin mi?`} onayMetni="Sil" aciklama="Kayıtlı anahtar silinir. Bu bağlantıyı kullanan akışlar o adımda hata verir, asistan ve agentlar araçlarını kaybeder. Karşı servisteki veriler durur."
        onayla={() => silinen && islem(() => istek("DELETE", `${KOK}/${silinen.id}`), "Bağlantı silindi")} />
      <Onay acik={!!yenilenen} kapat={() => setYenilenen(null)} baslik="Yeni adres üretilsin mi?" onayMetni="Yeni adres üret" aciklama="Eski adres hemen çalışmaz olur ve geri getirilemez. Bu adresi kullanan programa yeni adresi yazmanız gerekir."
        onayla={() => yenilenen && islem(async () => setAdres((await istek<{ adres: string }>("POST", `${KOK}/${yenilenen.id}/yeni-adres`)).adres))} />
      <Dialog open={adres !== ""} onOpenChange={(a) => !a && setAdres("")}><DialogContent className="sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}><DialogHeader><DialogTitle>Webhook adresi</DialogTitle><DialogDescription>Adres bir daha gösterilmez; şimdi kopyalayıp öteki programa yapıştırın.</DialogDescription></DialogHeader>
        <Kopyala metin={adres} etiket="Adresi" /><p className="text-xs text-muted-foreground">Program bu adrese POST ile JSON gönderir. Yalnız şirket ağından çalışır. Kaybederseniz “Yeni adres” ile değiştirebilirsiniz.</p><DialogFooter><Button onClick={() => setAdres("")}>Kopyaladım, kapat</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}

const Satir = ({ iyi, children }: { iyi?: boolean; children: ReactNode }) => (iyi
  ? <p className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /> {children}</p>
  : <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300"><TriangleAlert className="mt-0.5 size-4 shrink-0" /> {children}</p>);

function BaglantiKarti({ b, deneme, dene, duzenle, sil, islem, adresYenile }: { b: BaglantiOzeti; deneme: string | undefined; dene: () => void; duzenle: () => void; sil: () => void; islem: (f: () => Promise<unknown>, m?: string) => Promise<void>; adresYenile: () => void }) {
  const [girisAdresi, setGirisAdresi] = useState(""), yol = `${KOK}/${b.id}`, suruyor = deneme === "suruyor", giris = mcpMi(b.tur) && b.girisGerekli, [mesgul, setMesgul] = useState(false);
  const kaydet = async (yer: string, g: object) => { setMesgul(true); await islem(() => istek("PUT", `${yol}/${yer}`, g)); setMesgul(false); };
  useEffect(() => { if (!giris) setGirisAdresi(""); }, [giris]);
  return (
    <Kart baslik={<span className="flex items-center gap-2">{b.ad}{b.ad !== BAGLANTI_TURLERI[b.tur].ad && <Badge variant="outline">{BAGLANTI_TURLERI[b.tur].ad}</Badge>}{!b.acik && <Badge variant="secondary">Kapalı</Badge>}</span>}
      sag={<div className="flex flex-wrap gap-1">
        {b.tur === "webhook" ? <Button size="sm" variant="outline" onClick={adresYenile}><RefreshCw /> Yeni adres</Button>
          : <Button size="sm" variant="outline" disabled={suruyor} onClick={dene}>{suruyor ? <Loader2 className="animate-spin" /> : <FlaskConical />} {suruyor ? "Deneniyor" : mcpMi(b.tur) ? "Dene ve araçları yenile" : "Dene"}</Button>}
        <Button size="sm" variant="ghost" onClick={duzenle}><Pencil /> Düzenle</Button><Button size="sm" variant="ghost" aria-label={`Sil: ${b.ad}`} onClick={sil}><Trash2 /> Sil</Button></div>}>
      <div className="space-y-2 px-4 py-3 text-sm">
        <p className="text-muted-foreground">{b.adres ? <span className="break-all">{b.adres}{b.desen ? ` (${b.desen})` : ""}.</span> : `${BAGLANTI_TURLERI[b.tur].aciklama}.`}{b.sonBasari && ` Son başarılı çağrı ${zamanYaz(b.sonBasari)}.`}</p>
        <div role="status">{b.sonHata ? <Satir>{b.sonHata}</Satir> : deneme && !suruyor && <Satir iyi>{deneme}</Satir>}</div>
        {giris && (girisAdresi ? <div className="flex flex-wrap items-center gap-3"><Button asChild size="sm"><a href={girisAdresi} target="_blank" rel="noreferrer"><ExternalLink /> Giriş sayfasını aç</a></Button><span className="text-xs text-muted-foreground">İzin verdikten sonra bu sayfaya dönün; araçlar kendiliğinden gelir.</span></div>
          : <Button size="sm" onClick={() => void islem(async () => { const r = await istek<{ adres: string | null }>("POST", `${yol}/giris`); if (r.adres) setGirisAdresi(r.adres); })}><LogIn /> Giriş yap</Button>)}
      </div>
      {b.tur === "telegram" && <div className="border-t px-4 py-3 text-sm"><p className="mb-2 font-medium">İzin verilen sohbetler</p>
        {b.sohbetler.length ? <ul className="space-y-1.5">{b.sohbetler.map((x) => <li key={x.id}><label className="flex items-center gap-2"><Checkbox checked={x.izinli} disabled={mesgul} onCheckedChange={(y) => void kaydet("sohbet", { id: x.id, izinli: y === true })} /> {x.ad} <span className="text-xs text-muted-foreground">{x.id}</span></label></li>)}</ul>
          : <p className="text-muted-foreground">Botunuza Telegram'dan bir ileti yazın; sohbet bir dakika içinde burada görünür.</p>}</div>}
      {b.araclar.length > 0 && <details className="border-t px-4 py-3 text-sm"><summary className="cursor-pointer font-medium select-none">{b.araclar.length} araç</summary>
        <p className="mt-2 text-xs text-muted-foreground">Veri değiştiren araçlar yalnız agentlara ve akışlara açılır; asistan yalnız okuyanları kullanır. Servis bildirmediyse araç “değiştirir” sayılır, yanlışsa düzeltin.</p>
        <ul className="mt-2 divide-y">{b.araclar.map((x) => <li key={x.ad} className="flex items-start gap-3 py-2"><div className="mr-auto min-w-0"><div>{x.baslik}</div><p className="line-clamp-2 text-xs text-muted-foreground">{x.aciklama}</p></div><label className="flex shrink-0 items-center gap-2 text-xs"><Checkbox checked={x.yazan} disabled={mesgul} onCheckedChange={(y) => void kaydet("arac", { ad: x.ad, yazan: y === true })} /> Değiştirir</label></li>)}</ul></details>}
    </Kart>
  );
}

const GOOGLE = [["drive", "Drive"], ["takvim", "Takvim"], ["sheets", "Tablolar"], ["gmail", "E-posta gönderme"], ["gmailOku", "Gelen e-postaları okuma"]] as const;
function GoogleKarti({ g }: { g: Google }) {
  const bagli = g.durum === "BAGLI";
  return (
    <Kart baslik={<span className="flex items-center gap-2">Google Workspace<Badge variant="outline">{bagli ? "Bağlı" : g.durum === "BAGLI_DEGIL" ? "Bağlı değil" : "Yeniden bağlanmalı"}</Badge></span>}>
      <div className="space-y-2 px-4 py-3 text-sm">
        {bagli && <div className="flex flex-wrap gap-1.5">{GOOGLE.map(([k, ad]) => <Badge key={k} variant={g.servisler[k] && !g.izinEksik.includes(k) ? "outline" : "secondary"}>{ad}{!g.servisler[k] ? ": kapalı" : g.izinEksik.includes(k) ? ": yeniden bağlayın" : ""}</Badge>)}</div>}
        <p className="text-muted-foreground">{bagli && g.hesap ? `${g.hesap}. ` : ""}Google hesabı Ayarlar &gt; Google Workspace'ten bağlanır; açık servisleri akışlarda, asistanda ve agentlarda da çalışır.{bagli && g.izinEksik.length > 0 && " “Yeniden bağlayın” yazan servisler için hesabı orada yeniden bağlayın."}{bagli && !g.servisler.gmailOku && " Gelen e-postayla akış başlatmak için orada “Gelen e-postaları okuma”yı açıp hesabı yeniden bağlayın."}</p>
      </div>
    </Kart>
  );
}

const turAdi = (t: string) => (t === "google" ? "Google" : BAGLANTI_TURLERI[t as BaglantiTuru]?.ad ?? t);
function Cagrilar({ l }: { l: BaglantiCagrisi[] }) {
  return (
    <Kart baslik="Son çağrılar" sag={<span className="text-xs text-muted-foreground">Yalnız hangi bilginin gittiği yazılır, içeriği yazılmaz. 90 gün saklanır.</span>}>
      {!l.length ? <Bos>Henüz çağrı yok.</Bos> : <div className="max-h-96 overflow-auto"><Tablo basliklar={<><th className={thS}>Zaman</th><th className={thS}>Bağlantı</th><th className={thS}>İş</th><th className={thS}>Kim</th><th className={thS}>Giden bilgi</th><th className={thS}>Sonuç</th></>}>
        {l.map((x) => <tr key={x.id} className="align-top"><td className={`${tdS} whitespace-nowrap`}>{zamanYaz(x.zaman)}</td><td className={tdS}>{x.baglanti}{x.baglanti !== turAdi(x.tur) && <span className="block text-xs text-muted-foreground">{turAdi(x.tur)}</span>}</td><td className={tdS}>{x.islem}{x.yazan && <Badge variant="outline" className="ml-1.5">Yazar</Badge>}</td><td className={tdS}>{x.kullanici}</td><td className={`${tdS} text-xs text-muted-foreground`}>{x.ozet || "Yok"}</td><td className={tdS}>{x.tamam ? <span className="text-emerald-700 dark:text-emerald-400">Tamam</span> : <span className="text-destructive">{x.hata}</span>}</td></tr>)}
      </Tablo></div>}
    </Kart>
  );
}

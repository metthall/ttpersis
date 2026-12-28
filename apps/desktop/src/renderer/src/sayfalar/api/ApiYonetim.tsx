/** Yönetim > API (yalnız sunucu sürümü): dış uygulamaların ve Claude'un salt okunur bağlantısı. Kurallar sunucuda (api/kapi.ts). */
import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plug, Power, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { ApiAnahtarSatiri, ApiGunlukSatiri, ApiOzeti } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { kullaniciIzinleri } from "../../moduller";
import { Bos, Kart, Tablo, tdN, tdS, thN, thS } from "../prim/ortak";
import { AnahtarPenceresi, claudeKomutu, Kopyala, YeniAnahtar } from "./AnahtarPenceresi";
import { useVeriTazele } from "@/lib/tazele";

const SEKMELER = [["durum", "Durum"], ["anahtar", "Anahtarlar"], ["gunluk", "İstek günlüğü"], ["veri", "Açık veriler"]] as const;
type Sekme = (typeof SEKMELER)[number][0];
const iyi = "border-emerald-700/30 bg-emerald-700/10 text-emerald-800 dark:text-emerald-300", uyari = "border-amber-600/40 bg-amber-500/10 text-amber-800 dark:text-amber-300", kotu = "border-red-700/30 bg-red-700/10 text-red-800 dark:text-red-300", sonuk = "text-muted-foreground";
const Rozet = ({ renk, children }: { renk: string; children: string }) => <span className={cn("inline-block rounded border px-2 py-0.5 text-xs whitespace-nowrap", renk)}>{children}</span>;
const DURUM: Record<ApiAnahtarSatiri["durum"], [string, string]> = { ETKIN: ["Etkin", iyi], BITIYOR: ["Yakında bitiyor", uyari], BITTI: ["Süresi doldu", sonuk], IPTAL: ["İptal", sonuk] };
const zaman = (z: string | null) => (z ? new Date(z).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "Hiç");
const gun = (t: string) => t.split("-").reverse().join(".");

export default function ApiYonetim() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>API yönetimi yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

function Icerik() {
  const [sekme, setSekme] = useState<Sekme>("durum"), [o, setO] = useState<ApiOzeti | null>(null), [hata, setHata] = useState("");
  const [acOnay, setAcOnay] = useState(false);
  const yenile = useCallback(async () => { try { setO(await window.api["api:ozet"]()); setHata(""); } catch (e) { setHata(hataMesaji(e)); } }, []);
  useEffect(() => { void yenile(); }, [yenile]);
  useVeriTazele(yenile);
  const yap = async (is: () => Promise<unknown>, ileti: string) => { try { await is(); toast.success(ileti); } catch (e) { toast.error(hataMesaji(e)); } await yenile(); };
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Plug className="size-5 text-primary" /> API</h1>
        {o && <Rozet renk={o.acik ? iyi : sonuk}>{o.acik ? "Açık" : "Kapalı"}</Rozet>}
        <p className="text-sm text-muted-foreground">Başka programlar ve Claude, seçtiğiniz verileri buradan okur. Hiçbiri veri değiştiremez.</p>
      </div>
      <Tabs value={sekme} onValueChange={(v) => { setSekme(v as Sekme); void yenile(); }}><TabsList>{SEKMELER.map(([k, a]) => <TabsTrigger key={k} value={k} data-api-sekme={k}>{a}</TabsTrigger>)}</TabsList></Tabs>
      {hata ? <Kart><Bos>{hata}</Bos></Kart> : !o ? <Kart><Bos>Yükleniyor…</Bos></Kart>
        : sekme === "durum" ? <Durum o={o} ac={() => setAcOnay(true)} kapat={() => void yap(() => window.api["api:ac"](false), "API kapatıldı")} anahtaraGit={() => setSekme("anahtar")} />
        : sekme === "anahtar" ? <Anahtarlar o={o} yap={yap} yenile={yenile} />
        : sekme === "gunluk" ? <Gunluk anahtarlar={o.anahtarlar} />
        : <Veriler o={o} yap={yap} />}
      <Onay acik={acOnay} kapat={() => setAcOnay(false)} baslik="API açılsın mı?" onayMetni="Aç" aciklama="Etkin anahtarı olan programlar, anahtarın kapsamındaki verileri okuyabilir. İstediğiniz an buradan kapatabilirsiniz." onayla={() => yap(() => window.api["api:ac"](true), "API açıldı")} />
    </div>
  );
}

function Durum({ o, ac, kapat, anahtaraGit }: { o: ApiOzeti; ac: () => void; kapat: () => void; anahtaraGit: () => void }) {
  const etkin = o.anahtarlar.filter((a) => a.durum === "ETKIN" || a.durum === "BITIYOR").length;
  return (
    <>
      <Kart>
        <div className="flex flex-wrap items-center gap-4 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-1"><b className="font-medium">{o.acik ? "API çalışıyor" : "API kapalı, dışarıya veri çıkmıyor"}</b><p className="text-sm text-muted-foreground">Adres: <code className="text-xs">{window.location.origin}/api/v1</code></p></div>
          {o.acik ? <Button variant="destructive" onClick={kapat}><Power /> Hemen kapat</Button> : <Button disabled={o.baglanti === "yok"} onClick={ac}><Power /> API'yi aç</Button>}
        </div>
        {o.baglanti === "yok" && <p className={cn("border-t px-4 py-2.5 text-sm", uyari)}>API henüz açılamaz: salt okunur veritabanı bağlantısı kurulu değil. Sunucu bilgisayarında <code>database-kur.cmd</code> dosyasını bir kez çalıştırıp sunucuyu yeniden başlatın.</p>}
      </Kart>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([["Etkin anahtar", etkin, ""], ["İstek", o.son24.istek, "son 24 saat"], ["Geri çevrilen", o.son24.engel, "yetkisiz ya da çok sık, son 24 saat"], ["Sunucu hatası", o.son24.hata, "son 24 saat"]] as const).map(([b, n, a]) => (
          <Kart key={b}><div className="px-4 py-3"><p className="text-sm text-muted-foreground">{b}</p><p className={cn("tabular text-2xl font-semibold", b === "Sunucu hatası" && n > 0 && "text-red-700 dark:text-red-400")}>{n.toLocaleString("tr-TR")}</p><p className="text-xs text-muted-foreground">{a || "\u00a0"}</p></div></Kart>))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Kart baslik="Güvenlik">
          <ul className="divide-y text-sm">
            {([["Veritabanı bağlantısı", o.baglanti === "ayri" ? ["Ayrı, salt okunur", iyi] : o.baglanti === "deneme" ? ["Deneme verisi, salt okunur", uyari] : ["Kurulu değil", kotu]], ["Ağ bağlantısı", o.https ? ["Şifreli (HTTPS)", iyi] : ["Yalnız bu bilgisayar", uyari]], ["Ad, TC ve ücret", o.gruplar.some((g) => g.kod === "bordro" && g.acik) ? ["Bordro grubunda açık", uyari] : ["Kapalı", iyi]], ["IBAN ve icra", ["Hiçbir uçta yok", iyi]], ["Günlük", ["Her istek kaydediliyor", iyi]]] as const).map(([a, [m, r]]) => <li key={a} className="flex items-center justify-between gap-3 px-4 py-2.5"><span>{a}</span><Rozet renk={r}>{m}</Rozet></li>)}
          </ul>
        </Kart>
        <Kart baslik="Claude bağlantısı">
          <div className="space-y-2.5 px-4 py-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5"><li>Claude için ayrı bir <button className="underline underline-offset-2" onClick={anahtaraGit}>anahtar üretin</button>.</li><li>Claude Code yüklü bilgisayarda, anahtarla birlikte verilen komutu bir kez çalıştırın.</li><li>Claude'a sorun: “2026 asgari ücret ve SGK tavanı nedir?”</li></ol>
            <Kopyala metin={claudeKomutu("ANAHTAR")} etiket="Örnek komutu" />
            <p className="text-xs text-muted-foreground">Claude'un okuduğu veri, yanıt üretmek için Anthropic'e gider. Claude'un her okuması günlükte “Claude” diye görünür.</p>
          </div>
        </Kart>
      </div>
    </>
  );
}

function Anahtarlar({ o, yap, yenile }: { o: ApiOzeti; yap: (is: () => Promise<unknown>, ileti: string) => Promise<void>; yenile: () => Promise<void> }) {
  const { firmalar } = useCalisma();
  const [acik, setAcik] = useState<ApiAnahtarSatiri | "yeni" | null>(null), [yeni, setYeni] = useState(""), [iptal, setIptal] = useState<ApiAnahtarSatiri | null>(null), [yenilenen, setYenilenen] = useState<ApiAnahtarSatiri | null>(null);
  const firmaMetni = (l: number[] | null) => (l === null ? "Tümü" : l.length === 1 ? (firmalar.find((f) => f.id === l[0])?.unvan ?? "1 firma") : `${l.length} firma`);
  return (
    <>
      <Kart baslik="Anahtarlar" sag={<Button size="sm" onClick={() => setAcik("yeni")}><KeyRound /> Yeni anahtar</Button>}>
        {!o.anahtarlar.length ? <Bos>Henüz anahtar yok. API açık olsa bile anahtarsız kimse veri okuyamaz.</Bos> : (
          <Tablo basliklar={<><th className={thS}>Uygulama</th><th className={thS}>Başlangıcı</th><th className={thS}>Firmalar</th><th className={thS}>Veriler</th><th className={thS}>Son kullanım</th><th className={thS}>Son istek</th><th className={thS}>Durum</th><th /></>}>
            {o.anahtarlar.map((a) => {
              const canli = a.durum !== "IPTAL";
              return (
                <tr key={a.id} className={cn((a.durum === "IPTAL" || a.durum === "BITTI") && "text-muted-foreground")}>
                  <td className={cn(tdS, "font-medium")}>{a.ad}</td><td className={tdS}><code className="text-xs">{a.onek}…</code></td><td className={tdS}>{firmaMetni(a.firmalar)}</td>
                  <td className={tdS}>{a.gruplar.map((g) => o.gruplar.find((x) => x.kod === g)?.ad ?? g).join(" · ")}</td><td className={cn(tdS, "tabular")}>{gun(a.bitis)}</td><td className={cn(tdS, "tabular")}>{zaman(a.sonIstek)}</td><td className={tdS}><Rozet renk={DURUM[a.durum][1]}>{DURUM[a.durum][0]}</Rozet></td>
                  <td className={cn(tdS, "text-right whitespace-nowrap")}>{canli && <><Button size="sm" variant="ghost" onClick={() => setAcik(a)}>Kapsam</Button><Button size="sm" variant="ghost" onClick={() => setYenilenen(a)}>Yenile</Button><Button size="sm" variant="ghost" className="text-red-700 dark:text-red-400" onClick={() => setIptal(a)}>İptal et</Button></>}</td>
                </tr>);
            })}
          </Tablo>)}
      </Kart>
      {acik && <AnahtarPenceresi satir={acik === "yeni" ? null : acik} gruplar={o.gruplar} kapat={() => setAcik(null)} bitti={(y) => { setAcik(null); if (y) setYeni(y.anahtar); void yenile(); }} />}
      {yeni && <YeniAnahtar anahtar={yeni} kapat={() => setYeni("")} />}
      <Onay acik={!!iptal} kapat={() => setIptal(null)} baslik={`“${iptal?.ad ?? ""}” iptal edilsin mi?`} onayMetni="İptal et" aciklama="Bu anahtarı kullanan program o anda okuyamaz olur. Geri alınamaz; gerekirse yeni anahtar üretirsiniz." onayla={() => iptal && yap(() => window.api["api:anahtarIptal"](iptal.id), "Anahtar iptal edildi")} />
      <Onay acik={!!yenilenen} kapat={() => setYenilenen(null)} baslik={`“${yenilenen?.ad ?? ""}” yenilensin mi?`} onayMetni="Yenile" aciklama="Kapsam aynı kalır, yeni bir anahtar üretilir ve eskisi o anda geçersiz olur. Programa yeni anahtarı yazmanız gerekir."
        onayla={async () => { if (!yenilenen) return; try { setYeni((await window.api["api:anahtarYenile"](yenilenen.id)).anahtar); } catch (e) { toast.error(hataMesaji(e)); } await yenile(); }} />
    </>
  );
}

function Gunluk({ anahtarlar }: { anahtarlar: ApiAnahtarSatiri[] }) {
  const [id, setId] = useState<string | null>(null), [hatali, setHatali] = useState(false), [l, setL] = useState<ApiGunlukSatiri[] | null>(null);
  const oku = useCallback(async () => { try { setL(await window.api["api:gunluk"](id ? Number(id) : null, hatali)); } catch (e) { toast.error(hataMesaji(e)); } }, [id, hatali]);
  useEffect(() => { void oku(); }, [oku]);
  return (
    <Kart baslik="İstek günlüğü" sag={<div className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex items-center gap-2"><Checkbox checked={hatali} onCheckedChange={(v) => setHatali(v === true)} /> Yalnız sorunlular</label>
      <Secim className="w-52" deger={id} bos="Tüm uygulamalar" secenekler={anahtarlar.map((a) => ({ deger: String(a.id), etiket: a.ad }))} degisti={setId} />
      <Button size="sm" variant="outline" onClick={() => void oku()}><RefreshCw /> Yenile</Button></div>}>
      {!l ? <Bos>Yükleniyor…</Bos> : !l.length ? <Bos>Kayıt yok.</Bos> : (
        <Tablo basliklar={<><th className={thS}>Zaman</th><th className={thS}>Uygulama</th><th className={thS}>Okunan</th><th className={thS}>Firma</th><th className={thN}>Kayıt</th><th className={thN}>Süre</th><th className={thS}>Sonuç</th></>}>
          {l.map((g) => <tr key={g.id}><td className={cn(tdS, "tabular whitespace-nowrap")}>{zaman(g.zaman)}</td><td className={tdS}>{g.uygulama ?? <span className="text-muted-foreground">Tanınmayan anahtar</span>}</td><td className={tdS}><code className="text-xs">{g.uc}</code></td><td className={tdS}>{g.firma ?? "–"}</td><td className={tdN}>{g.kayit}</td><td className={tdN}>{g.ms} ms</td><td className={tdS}><Rozet renk={g.kod < 400 ? iyi : g.kod >= 500 ? kotu : uyari}>{g.kod === 200 ? "Tamam" : ({ 400: "Hatalı istek", 401: "Anahtar geçersiz", 403: "Yetki yok", 404: "Bulunamadı", 405: "Yalnız okuma", 429: "Çok sık" } as Record<number, string>)[g.kod] ?? "Sunucu hatası"}</Rozet></td></tr>)}
        </Tablo>)}
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">Son 200 istek. Günlükte verinin kendisi tutulmaz; kim, ne zaman, neyi, kaç kayıt okudu yazılır. 90 günden eski kayıtlar silinir.</p>
    </Kart>
  );
}

function Veriler({ o, yap }: { o: ApiOzeti; yap: (is: () => Promise<unknown>, ileti: string) => Promise<void> }) {
  const [bordroOnay, setBordroOnay] = useState(false);
  const ac = (kod: ApiOzeti["gruplar"][number]["kod"], ad: string, acik: boolean) => yap(() => window.api["api:grupAc"](kod, acik), `${ad}: ${acik ? "açıldı" : "kapatıldı"}`);
  return (
    <Kart baslik="Açık veriler">
      <p className="border-b px-4 py-2.5 text-sm text-muted-foreground">İşareti kaldırdığınız grubu hiçbir anahtar okuyamaz. Aylık bordro TC ve ücret içerdiği için kapalı gelir. IBAN, icra ve hukuk verileri API'de yoktur.</p>
      <Tablo basliklar={<><th className={thS}>Açık</th><th className={thS}>Veri</th><th className={thS}>Adresler (/api/v1)</th></>}>
        {o.gruplar.map((g) => <tr key={g.kod}><td className={tdS}><Checkbox aria-label={g.ad} checked={g.acik} onCheckedChange={(v) => (g.kod === "bordro" && v === true ? setBordroOnay(true) : void ac(g.kod, g.ad, v === true))} /></td><td className={tdS}>{g.ad}<small className="block text-muted-foreground">{g.aciklama}</small></td><td className={tdS}>{g.uclar.map((u) => <code key={u} className="block text-xs">{u}</code>)}</td></tr>)}
      </Tablo>
      <Onay acik={bordroOnay} kapat={() => setBordroOnay(false)} baslik="Aylık bordro açılsın mı?" onayMetni="Aç" aciklama="Kapsamında bu grup olan anahtarlar, izinli firmaların çalışanlarının ad soyad, TC, ücret ve bordro tutarlarını okuyabilir. Önceki anahtarlar kendiliğinden bu grubu almaz." onayla={() => ac("bordro", "Aylık bordro", true)} />
    </Kart>
  );
}

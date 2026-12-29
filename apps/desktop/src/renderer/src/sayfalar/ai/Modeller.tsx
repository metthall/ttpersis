/** AI > Modeller (yalnız sunucu sürümü): asistanın kullanacağı modeller. Kurallar sunucuda (rotalar/ai-modeller.ts); kayıtlı anahtar buraya hiç gelmez. */
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Cpu, ExternalLink, FlaskConical, Loader2, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Onay } from "@/components/Onay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { kullaniciIzinleri } from "../../moduller";
import { istek } from "../../web/api-istemci";
import { Kopyala } from "../api/AnahtarPenceresi";
import { Bos, Kart } from "../prim/ortak";
import { BaglantiPenceresi, TUR_ADI, type Baglanti } from "./BaglantiPenceresi";

interface Ozet { liste: Baglanti[]; uyelikSahibi: string; sahibi: boolean; dosyadaki: { model: string; anahtar: boolean; uyelik: boolean } | null }
interface Deneme { uygun: boolean; uyarilar: string[]; sureMs: number }
interface ChatgptDurumu { bagli: boolean; eposta: string | null; plan: string | null; hata: string | null }

/** Açık asistan paneli model listesini yeniler. */
const paneleHaberVer = () => window.dispatchEvent(new Event("ai-modeller"));

export default function Modeller() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Modeller yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <Icerik />;
}

function Icerik() {
  const [o, setO] = useState<Ozet | null>(null), [hata, setHata] = useState(""), [acik, setAcik] = useState<Baglanti | "yeni" | null>(null), [silinen, setSilinen] = useState<Baglanti | null>(null);
  const yenile = useCallback(async () => { try { setO(await istek<Ozet>("GET", "/api/ai/baglantilar")); setHata(""); } catch (e) { setHata(hataMesaji(e)); } }, []);
  useEffect(() => { void yenile(); }, [yenile]);
  const degisti = async () => { await yenile(); paneleHaberVer(); };
  const sil = async (b: Baglanti) => { try { await istek("DELETE", `/api/ai/baglantilar/${b.id}`); toast.success("Bağlantı kaldırıldı"); } catch (e) { toast.error(hataMesaji(e)); } await degisti(); };
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Cpu className="size-5 text-primary" /> Modeller</h1>
        <p className="mr-auto text-sm text-muted-foreground">Asistanın kullanacağı modelleri buradan ekleyin. Hangisinin yanıtlayacağını her soruda yazı kutusunun altından seçersiniz.</p>
        <Button size="sm" onClick={() => setAcik("yeni")}><Plus /> Bağlantı ekle</Button>
      </div>
      {hata ? <Kart><Bos>{hata}</Bos></Kart> : !o ? <Kart><Bos>Yükleniyor…</Bos></Kart> : (
        <>
          {o.sahibi ? <Chatgpt degisti={paneleHaberVer} /> : <Kart baslik="ChatGPT üyeliği"><p className="px-4 py-3 text-sm text-muted-foreground">Kişisel üyeliği yalnız {o.uyelikSahibi} hesabı bağlayıp kullanabilir. Diğer kullanıcılar aşağıdaki bağlantılarla çalışır.</p></Kart>}
          {o.dosyadaki && (
            <Kart baslik="Claude (sunucu dosyasında)">
              <p className="px-4 py-3 text-sm"><span className="font-medium">{o.dosyadaki.model}</span> <span className="text-muted-foreground">{[o.dosyadaki.anahtar && "API anahtarı", o.dosyadaki.uyelik && `Claude üyeliği (yalnız ${o.uyelikSahibi})`].filter(Boolean).join(" ve ")} ile çalışıyor. Bu bağlantı sunucudaki dosyadan gelir, buradan değiştirilmez.</span></p>
            </Kart>
          )}
          {o.liste.map((b) => <BaglantiKarti key={b.id} b={b} duzenle={() => setAcik(b)} sil={() => setSilinen(b)} />)}
          {!o.liste.length && <Kart baslik="API ve yerel modeller"><Bos>Henüz bağlantı yok. OpenAI ya da Claude anahtarınızı, yerel modelinizi "Bağlantı ekle" ile tanımlayın.</Bos></Kart>}
        </>
      )}
      {acik && <BaglantiPenceresi satir={acik === "yeni" ? null : acik} kapat={() => setAcik(null)} bitti={() => { setAcik(null); void degisti(); }} />}
      <Onay acik={!!silinen} kapat={() => setSilinen(null)} baslik={`"${silinen?.ad ?? ""}" kaldırılsın mı?`} onayMetni="Kaldır" aciklama="Bu bağlantının modelleri asistanda seçilemez olur, kayıtlı anahtar silinir. Eski sohbetler durur." onayla={() => silinen && sil(silinen)} />
    </div>
  );
}

function BaglantiKarti({ b, duzenle, sil }: { b: Baglanti; duzenle: () => void; sil: () => void }) {
  const [sonuclar, setSonuclar] = useState<Record<string, Deneme | string | "suruyor">>({});
  const yaz = (m: string, s: Deneme | string) => setSonuclar((l) => ({ ...l, [m]: s }));
  const dene = async (model: string) => {
    yaz(model, "suruyor");
    try { yaz(model, await istek<Deneme>("POST", `/api/ai/baglantilar/${b.id}/dene`, { model })); } catch (e) { yaz(model, hataMesaji(e)); }
  };
  return (
    <Kart baslik={<span className="flex items-center gap-2">{b.ad}<Badge variant="outline">{TUR_ADI[b.tur]}</Badge>{!b.etkin && <Badge variant="secondary">Kapalı</Badge>}</span>}
      sag={<div className="flex gap-1"><Button size="sm" variant="ghost" onClick={duzenle}><Pencil /> Düzenle</Button><Button size="sm" variant="ghost" aria-label={`Kaldır: ${b.ad}`} onClick={sil}><Trash2 /> Kaldır</Button></div>}>
      {b.adres && <p className="border-b px-4 py-2 text-xs text-muted-foreground">{b.adres}</p>}
      <ul className="divide-y text-sm">
        {b.modeller.map((m) => {
          const s = sonuclar[m];
          return (
            <li key={m} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <span className="mr-auto min-w-0 break-all">{m}</span>
              <Button size="sm" variant="outline" aria-label={`Dene: ${m}`} disabled={s === "suruyor"} onClick={() => void dene(m)}>{s === "suruyor" ? <Loader2 className="animate-spin" /> : <FlaskConical />} {s === "suruyor" ? "Deneniyor" : "Dene"}</Button>
              {s && s !== "suruyor" && (
                <div role="status" className="w-full space-y-1 pb-1">
                  {typeof s === "string" ? <Uyari>{s}</Uyari> : s.uygun
                    ? <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4 shrink-0" /> Çalışıyor: yanıt verdi ve araç kullandı ({(s.sureMs / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn).</p>
                    : s.uyarilar.map((u) => <Uyari key={u}>{u}</Uyari>)}
                </div>
              )}
            </li>);
        })}
      </ul>
    </Kart>
  );
}
const Uyari = ({ children }: { children: string }) => <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300"><TriangleAlert className="mt-0.5 size-4 shrink-0" /> {children}</p>;

function Chatgpt({ degisti }: { degisti: () => void }) {
  const [d, setD] = useState<ChatgptDurumu | null>(null), [davet, setDavet] = useState<{ adres: string; kod: string } | null>(null), [hata, setHata] = useState(""), [mesgul, setMesgul] = useState(false), [kes, setKes] = useState(false);
  const oku = useCallback(() => istek<ChatgptDurumu>("GET", "/api/ai/chatgpt").then((r) => { setD(r); return r; }), []);
  useEffect(() => { oku().catch((e) => setHata(hataMesaji(e))); }, [oku]);
  // Kullanıcı ChatGPT'de kodu yazana kadar sorulur.
  useEffect(() => {
    if (!davet) return;
    const saat = setInterval(() => {
      oku().then((r) => {
        if (r.bagli) { setDavet(null); toast.success("ChatGPT üyeliği bağlandı"); degisti(); }
        else if (r.hata) { setDavet(null); setHata(r.hata); }
      }, (e) => { setDavet(null); setHata(hataMesaji(e)); });
    }, 4_000);
    return () => clearInterval(saat);
  }, [davet, oku, degisti]);
  const baglan = async () => {
    setMesgul(true); setHata("");
    try { setDavet(await istek("POST", "/api/ai/chatgpt")); } catch (e) { setHata(hataMesaji(e)); }
    setMesgul(false);
  };
  const ayril = async () => { try { await istek("DELETE", "/api/ai/chatgpt"); toast.success("ChatGPT bağlantısı kesildi"); await oku(); } catch (e) { setHata(hataMesaji(e)); } degisti(); };
  return (
    <Kart baslik={<span className="flex items-center gap-2">ChatGPT üyeliği{d?.bagli && <Badge variant="outline">Bağlı</Badge>}</span>}
      sag={d?.bagli ? <Button size="sm" variant="ghost" onClick={() => setKes(true)}>Bağlantıyı kes</Button> : !davet && <Button size="sm" disabled={mesgul} onClick={() => void baglan()}>{mesgul && <Loader2 className="animate-spin" />} ChatGPT ile bağlan</Button>}>
      <div className="space-y-3 px-4 py-3 text-sm">
        {davet ? (
          <>
            <p>Aşağıdaki sayfayı açın, ChatGPT hesabınızla girin ve bu kodu yazın. Parolanızı bu program görmez.</p>
            <Kopyala metin={davet.kod} etiket="Kodu" />
            <div className="flex flex-wrap items-center gap-3"><Button asChild size="sm"><a href={davet.adres} target="_blank" rel="noreferrer"><ExternalLink /> Giriş sayfasını aç</a></Button><span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Girişiniz bekleniyor</span><Button size="sm" variant="ghost" onClick={() => setDavet(null)}>Vazgeç</Button></div>
            <p className="text-xs text-muted-foreground">Sayfa kodu kabul etmezse ChatGPT'nin güvenlik ayarlarından cihaz koduyla girişe izin vermeniz gerekebilir.</p>
          </>
        ) : d?.bagli ? <p>{d.eposta ?? "Hesap"}{d.plan ? ` (${d.plan})` : ""}. <span className="text-muted-foreground">Kullanım üyeliğinizin sınırından düşer, ayrıca ücret çıkmaz. Yalnız sizin hesabınızda görünür.</span></p>
          : <p className="text-muted-foreground">Kendi ChatGPT üyeliğinizle API anahtarı olmadan çalışır. Üyelik kişiseldir: yalnız sizin hesabınızda görünür, diğer kullanıcılar için OpenAI API anahtarı ekleyin.</p>}
        {hata && <p role="alert" className="text-destructive">{hata}</p>}
      </div>
      <Onay acik={kes} kapat={() => setKes(false)} baslik="ChatGPT bağlantısı kesilsin mi?" onayMetni="Kes" aciklama="Sunucudaki oturum silinir. İstediğinizde yeniden bağlanabilirsiniz." onayla={ayril} />
    </Kart>
  );
}

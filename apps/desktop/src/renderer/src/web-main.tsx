/** Tarayıcı girişi: oturum denetimi → giriş / parola değiştirme → masaüstündeki aynı arayüz (window.api sunucuya HTTP ile bağlanır). */
import "./index.css";
import "./lib/olcek";
import { StrictMode, Suspense, lazy, useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Loader2 } from "lucide-react";
import App from "./App";
import { temaBaslat } from "./lib/tema";
import { persisAiPenceresiMi } from "./lib/persis-ai-kopru";
import { GirisFormu, ParolaDegistir } from "./web/Giris";
import { DosyaKaynagi } from "./web/DosyaKaynagi";
import { OkumaSeridi } from "./web/OkumaSeridi";
import { SunucuHatasi, apiKur, csrfAyarla, istek, kimlikAyarla, oturumDegistiHaberVer, oturumDusunce, type Ben } from "./web/api-istemci";
import { tazelemeBaslat, veriDinle } from "./lib/tazele";

const PersisAiUygulama = lazy(() => import("./sayfalar/ai/PersisAiUygulama"));

let benRef: Ben | null = null;
apiKur(() => benRef); // tema başlatma window.api kullandığından önce kurulur
temaBaslat();
tazelemeBaslat();

function Kok() {
  const persisAi = persisAiPenceresiMi();
  const [durum, setDurum] = useState<"yukleniyor" | "giris" | "parola" | "uygulama">("yukleniyor");
  const [ben, setBen] = useState<Ben | null>(null);
  // Deneme veritabanı (TT_DENEME_VERITABANI=1): gerçek veri sanılmasın diye kırmızı şerit
  const [deneme, setDeneme] = useState(false);
  useEffect(() => { if (persisAi) document.title = "Persis AI — TT Persis"; }, [persisAi]);
  useEffect(() => { void fetch("/api/saglik").then((r) => r.json()).then((j) => setDeneme(j?.deneme === true), () => undefined); }, []);
  const yukle = useCallback(async () => {
    try {
      const b = await istek<Ben>("GET", "/api/ben");
      csrfAyarla(b.csrf); kimlikAyarla(b.kullaniciId); oturumDegistiHaberVer(); benRef = b; (window as unknown as { __izinler?: string[] }).__izinler = b.izinler; (window as unknown as { __tumFirmalar?: boolean }).__tumFirmalar = b.tumFirmalar; setBen(b);
      setDurum(b.parolaDegistirmeli ? "parola" : "uygulama");
    } catch (e) {
      benRef = null; (window as unknown as { __izinler?: string[] }).__izinler = undefined; setBen(null); csrfAyarla(""); kimlikAyarla(null);
      setDurum(e instanceof SunucuHatasi && e.durum === 401 ? "giris" : "giris");
    }
  }, []);
  useEffect(() => {
    oturumDusunce(() => {
      benRef = null;
      (window as unknown as { __izinler?: string[] }).__izinler = undefined;
      (window as unknown as { __tumFirmalar?: boolean }).__tumFirmalar = undefined;
      csrfAyarla("");
      kimlikAyarla(null);
      oturumDegistiHaberVer();
      setBen(null);
      setDurum("giris");
    });
    void yukle();
  }, [yukle]);
  // Yetkisi değişen kullanıcı sayfayı yenilemeden yeni yetkisiyle devam eder (rol değişikliği yönetim sayfasından gelir)
  useEffect(() => veriDinle((d) => {
    if (!d.uzak || !benRef) return;
    void istek<Ben>("GET", "/api/ben").then((b) => {
      if (!benRef || b.kullaniciId !== benRef.kullaniciId) return;
      csrfAyarla(b.csrf);
      if (JSON.stringify([b.izinler, b.rol, b.firmalar, b.tumFirmalar]) === JSON.stringify([benRef.izinler, benRef.rol, benRef.firmalar, benRef.tumFirmalar])) return;
      benRef = b; (window as unknown as { __izinler?: string[] }).__izinler = b.izinler; (window as unknown as { __tumFirmalar?: boolean }).__tumFirmalar = b.tumFirmalar; setBen(b);
    }, () => undefined);
  }), []);
  async function cikis() {
    try { await istek("DELETE", "/api/oturum"); } catch { /* zaten kapalı */ }
    benRef = null;
    (window as unknown as { __izinler?: string[] }).__izinler = undefined;
    (window as unknown as { __tumFirmalar?: boolean }).__tumFirmalar = undefined;
    csrfAyarla("");
    kimlikAyarla(null);
    oturumDegistiHaberVer();
    setBen(null);
    setDurum("giris");
  }

  // Üst çubuktaki oturum düğmesi (UstCubuk okur; masaüstünde tanımsızdır)
  (window as unknown as { __oturum?: { ad: string; rol: string; cikis: () => void } }).__oturum = ben ? { ad: ben.kullaniciAdi, rol: ben.rolAd ?? "", cikis: () => void cikis() } : undefined;
  let icerik: ReactNode;
  if (durum === "yukleniyor") icerik = <div className="flex h-full items-center justify-center"><Loader2 className="size-5 animate-spin" /></div>;
  else if (durum === "giris") icerik = <GirisFormu bitti={() => void yukle()} />;
  else if (durum === "parola") icerik = <ParolaDegistir bitti={() => void yukle()} />;
  else icerik = persisAi
    ? <><Suspense fallback={<div className="flex h-full items-center justify-center"><Loader2 className="size-5 animate-spin" /></div>}><PersisAiUygulama izinler={ben?.izinler ?? null} /></Suspense><DosyaKaynagi /></>
    : <><App /><DosyaKaynagi /></>;
  if (!deneme) return <>{icerik}<OkumaSeridi /></>;
  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 bg-red-600 px-3 py-1 text-center text-xs font-semibold text-white">
        DENEME VERİTABANI — burada gerçek bordro verisi yoktur; girdiğiniz bilgiler gerçek kayıt sayılmaz.
      </div>
      <div className="min-h-0 flex-1">{icerik}</div>
      <OkumaSeridi />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Kok /></StrictMode>);

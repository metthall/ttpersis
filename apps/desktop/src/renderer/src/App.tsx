import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { Toaster } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UygulamaBilgisi } from "../../shared/api";
import { hataMesaji } from "@/lib/bicim";
import { useTema } from "@/lib/tema";
import { DB, kullaniciIzinleri, MODULLER } from "./moduller";
import { Menu } from "./Menu";
import { ModulBaglami, UygulamaBaglami } from "./uygulama";
import { CalismaSaglayici } from "./calisma";
import { SagTikSaglayici } from "./components/SagTikMenusu";
import { UstCubuk } from "./UstCubuk";
import { TerminalDugmesi, TerminalPaneli } from "./components/TerminalPaneli";
import { DbSaglayici } from "./veritabani/baglam";
import { arayuzDegistir, useArayuz } from "./tui/arayuz";

const TuiKabuk = lazy(() => import("./tui/TuiKabuk").then((m) => ({ default: m.TuiKabuk })));
const AsistanPaneli = lazy(() => import("./components/asistan/AsistanPaneli"));
const DbSayfa = lazy(() => import("./veritabani/DbSayfa"));

export default function App() {
  const [bilgi, setBilgi] = useState<UygulamaBilgisi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [aktif, setAktifHam] = useState("ana");
  // Kaldırılan "Maaş Çalışmaları" menüsünün eski adresi Çalışma Alanları'na gider.
  const setAktif = useCallback((id: string) => setAktifHam(id === "maasCalisma" ? "calismaAlanlari" : id), []);
  const dbAc = useCallback(() => setAktif(DB), []);
  const { koyu } = useTema();
  const [terminal, setTerminal] = useState(false);
  // Asistan yalnız sunucu sürümünde ve izni olanda vardır. Bir kez açılınca kapatılsa da bellekte kalır (yanıt sürerken kapatılabilir).
  const asistanVar = kullaniciIzinleri()?.includes("ai.kullan") ?? false;
  const [asistan, setAsistan] = useState<"yok" | "acik" | "kapali">("yok");
  const asistanDegistir = useCallback(() => setAsistan((a) => (a === "acik" ? "kapali" : "acik")), []);
  const arayuz = useArayuz();
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === "`" || e.code === "Backquote")) { e.preventDefault(); setTerminal((t) => !t); }
      else if (asistanVar && arayuz !== "terminal" && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLocaleLowerCase("en") === "i") { e.preventDefault(); asistanDegistir(); }
      // Klasik ↔ terminal arayüzü (tarayıcıda Ctrl Shift V "düz metin yapıştır" olduğundan Alt'lı)
      else if (e.ctrlKey && e.altKey && !e.shiftKey && (e.code === "KeyV" || e.key.toLowerCase() === "v")) { e.preventDefault(); arayuzDegistir(arayuz === "terminal" ? "klasik" : "terminal"); }
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, [arayuz, asistanVar, asistanDegistir]);

  useEffect(() => {
    window.api["uygulama:bilgi"]().then(setBilgi, (e) => setHata(hataMesaji(e)));
  }, []);

  if (hata) return <div className="p-8 text-destructive">Uygulama başlatılamadı: {hata}</div>;
  if (!bilgi) return <Yukleniyor />;

  const modul = MODULLER.find((m) => m.id === aktif);
  const Sayfa = aktif === DB ? DbSayfa : modul?.sayfa;

  return (
    <UygulamaBaglami.Provider value={bilgi}>
     <SagTikSaglayici>
     <CalismaSaglayici git={setAktif}>
     <DbSaglayici ac={dbAc}>
      <Toaster position="bottom-right" richColors closeButton theme={koyu ? "dark" : "light"} />
      {arayuz === "terminal" ? (
        <Suspense fallback={<Yukleniyor />}><TuiKabuk aktif={aktif} git={setAktif}
          sayfa={<HataSiniri key={aktif}><ModulBaglami.Provider value={aktif}><Suspense fallback={<Yukleniyor />}>{Sayfa && <Sayfa />}</Suspense></ModulBaglami.Provider></HataSiniri>}
          alt={<TerminalPaneli acik={terminal} kapat={() => setTerminal(false)} />} /></Suspense>
      ) : (
      <div className="flex h-full flex-col">
        <UstCubuk baslik={aktif === DB ? "Database" : modul?.baslik ?? ""} git={setAktif} gosterimDestek={aktif !== DB && !!modul?.gosterim} gosterimNot={aktif !== DB ? modul?.gosterimNot : undefined} asistan={asistanVar ? asistanDegistir : undefined} />
        <div className="flex min-h-0 flex-1">
          <Menu aktif={aktif} git={setAktif} />
          <main className="min-h-0 min-w-0 flex-1 overflow-auto">
            <HataSiniri key={aktif}>
              <ModulBaglami.Provider value={aktif}><Suspense fallback={<Yukleniyor />}>{Sayfa && <Sayfa />}</Suspense></ModulBaglami.Provider>
            </HataSiniri>
          </main>
          {asistan !== "yok" && <Suspense fallback={null}><AsistanPaneli acik={asistan === "acik"} kapat={asistanDegistir} aktif={aktif} git={setAktif} /></Suspense>}
        </div>
        <TerminalPaneli acik={terminal} kapat={() => setTerminal(false)} />
        <TerminalDugmesi acik={terminal} degistir={() => setTerminal((t) => !t)} />
      </div>
      )}
     </DbSaglayici>
     </CalismaSaglayici>
     </SagTikSaglayici>
    </UygulamaBaglami.Provider>
  );
}

function Yukleniyor() {
  return (
    <div className="flex h-full items-center justify-center text-muted-foreground">
      <Loader2 className="size-5 animate-spin" />
    </div>
  );
}

class HataSiniri extends Component<{ children: ReactNode }, { hata: Error | null }> {
  state: { hata: Error | null } = { hata: null };
  static getDerivedStateFromError(hata: Error) {
    return { hata };
  }
  render() {
    if (!this.state.hata) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md space-y-3 rounded-xl border bg-card p-6 text-sm shadow-sm">
          <div className="font-semibold text-destructive">Sayfa görüntülenirken beklenmeyen bir hata oluştu</div>
          <p className="break-words text-xs text-muted-foreground">{this.state.hata.message}</p>
          <Button size="sm" variant="outline" onClick={() => this.setState({ hata: null })}>Yeniden dene</Button>
        </div>
      </div>
    );
  }
}

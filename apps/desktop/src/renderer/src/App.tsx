import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { Toaster } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UygulamaBilgisi } from "../../shared/api";
import { hataMesaji } from "@/lib/bicim";
import { useTema } from "@/lib/tema";
import { DB, aiModuluMu, MODULLER, modulGorunur, persisAiGorunur } from "./moduller";
import { Menu } from "./Menu";
import { ModulBaglami, UygulamaBaglami } from "./uygulama";
import { CalismaSaglayici, useCalisma } from "./calisma";
import { SagTikSaglayici } from "./components/SagTikMenusu";
import { UstCubuk } from "./UstCubuk";
import { TerminalDugmesi, TerminalPaneli } from "./components/TerminalPaneli";
import { DbSaglayici } from "./veritabani/baglam";
import { arayuzDegistir, useArayuz } from "./tui/arayuz";
import { ekranBilgisi } from "./lib/ekran-bilgisi";
import { kopruDinle, kopruGonder, persisAiAc } from "./lib/persis-ai-kopru";

const TuiKabuk = lazy(() => import("./tui/TuiKabuk").then((m) => ({ default: m.TuiKabuk })));
const DbSayfa = lazy(() => import("./veritabani/DbSayfa"));

function PersisAiAnaKopru({ aktif, git }: { aktif: string; git: (modulId: string) => void }) {
  const { firma, veriModeliAc } = useCalisma();
  useEffect(() => {
    kopruGonder({ tur: "ana:durum", firmaId: firma?.id ?? null, aktif, ekran: ekranBilgisi(aktif) });
  }, [firma?.id, aktif]);
  useEffect(() => kopruDinle((m) => {
    if (m.tur === "ana:git") {
      if ((m.modulId === DB || MODULLER.some((x) => x.id === m.modulId)) && modulGorunur(m.modulId)) {
        git(m.modulId);
        try { window.focus(); } catch { /* yok */ }
      }
    } else if (m.tur === "ana:veriModeliAc") {
      if (modulGorunur("veriModeli")) {
        veriModeliAc(m.sorgu);
        try { window.focus(); } catch { /* yok */ }
      }
    } else if (m.tur === "ana:durumIstek") {
      kopruGonder({ tur: "ana:durum", firmaId: firma?.id ?? null, aktif, ekran: ekranBilgisi(aktif) });
    }
  }), [firma?.id, aktif, git, veriModeliAc]);
  return null;
}

export default function App() {
  const [bilgi, setBilgi] = useState<UygulamaBilgisi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [aktif, setAktifHam] = useState("ana");
  const arayuz = useArayuz();
  // Kaldırılan "Maaş Çalışmaları" menüsünün eski adresi Çalışma Alanları'na gider. AI modülleri klasik arayüzde Persis AI penceresinde açılır.
  const setAktif = useCallback((id: string) => {
    if (arayuz !== "terminal" && aiModuluMu(id)) { persisAiAc({ ekran: id }); return; }
    setAktifHam(id === "maasCalisma" ? "calismaAlanlari" : id);
  }, [arayuz]);
  const dbAc = useCallback(() => setAktif(DB), [setAktif]);
  const { koyu } = useTema();
  const [terminal, setTerminal] = useState(false);
  // Persis AI yalnız sunucu sürümünde ve en az bir AI izni olanda görünür.
  const persisAiVar = persisAiGorunur();
  const persisAiAcici = useCallback((ekran?: string) => { persisAiAc(ekran ? { ekran } : undefined); }, []);
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === "`" || e.code === "Backquote")) { e.preventDefault(); setTerminal((t) => !t); }
      else if (persisAiVar && arayuz !== "terminal" && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLocaleLowerCase("en") === "i") { e.preventDefault(); persisAiAc(); }
      // Klasik ↔ terminal arayüzü (tarayıcıda Ctrl Shift V "düz metin yapıştır" olduğundan Alt'lı)
      else if (e.ctrlKey && e.altKey && !e.shiftKey && (e.code === "KeyV" || e.key.toLowerCase() === "v")) { e.preventDefault(); arayuzDegistir(arayuz === "terminal" ? "klasik" : "terminal"); }
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, [arayuz, persisAiVar]);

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
      {persisAiVar && <PersisAiAnaKopru aktif={aktif} git={setAktifHam} />}
      {arayuz === "terminal" ? (
        <Suspense fallback={<Yukleniyor />}><TuiKabuk aktif={aktif} git={setAktif}
          sayfa={<HataSiniri key={aktif}><ModulBaglami.Provider value={aktif}><Suspense fallback={<Yukleniyor />}>{Sayfa && <Sayfa />}</Suspense></ModulBaglami.Provider></HataSiniri>}
          alt={<TerminalPaneli acik={terminal} kapat={() => setTerminal(false)} />} /></Suspense>
      ) : (
      <div className="flex h-full flex-col">
        <UstCubuk baslik={aktif === DB ? "Database" : modul?.baslik ?? ""} git={setAktif} gosterimDestek={aktif !== DB && !!modul?.gosterim} gosterimNot={aktif !== DB ? modul?.gosterimNot : undefined} persisAi={persisAiVar ? persisAiAcici : undefined} />
        <div className="flex min-h-0 flex-1">
          <Menu aktif={aktif} git={setAktif} />
          <main className="min-h-0 min-w-0 flex-1 overflow-auto">
            <HataSiniri key={aktif}>
              <ModulBaglami.Provider value={aktif}><Suspense fallback={<Yukleniyor />}>{Sayfa && <Sayfa />}</Suspense></ModulBaglami.Provider>
            </HataSiniri>
          </main>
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

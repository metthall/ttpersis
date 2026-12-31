/**
 * Persis AI bağımsız uygulama penceresi (/persis-ai).
 * Sol menüde Çalışma Merkezi (Agentlar, Skill'ler, Araçlar, Otomasyon, Bağlantılar, Modeller) ve sohbet geçmişi;
 * ortada iki aşamalı sohbet veya seçilen yönetim ekranı yer alır.
 */
import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Building2, Loader2, LogOut, Menu as MenuIcon, Moon, PanelLeftClose, PanelLeftOpen, PanelRight, SquarePen, Sparkles, Sun, Trash2 } from "lucide-react";
import { Toaster } from "sonner";
import type { UygulamaBilgisi } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useOtomasyonRozeti } from "@/lib/menuRozetleri";
import { anaPencereAcikMi, anaPencereyiOneGetir, kopruDinle, kopruGonder, type AnaDurum } from "@/lib/persis-ai-kopru";
import { temaDegistir, useTema } from "@/lib/tema";
import { cn } from "@/lib/utils";
import { CalismaSaglayici, useCalisma } from "../../calisma";
import { SagTikSaglayici } from "../../components/SagTikMenusu";
import { aiModuluMu, gorunenAiModulleri, MODULLER, modulGorunur, persisAiGorunur } from "../../moduller";
import { ModulBaglami, UygulamaBaglami } from "../../uygulama";
import { PersisAiSohbet, type PersisAiSohbetRef, type SohbetDurumOzeti } from "./PersisAiSohbet";

const DAR_ANAHTARI = "persis-ai.menu.dar";
const zaman = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Gorunum = { tur: "sohbet" } | { tur: "modul"; id: string };

const VARSAYILAN_DURUM: SohbetDurumOzeti = {
  sohbetId: null,
  baslik: "Yeni sohbet",
  gecmis: [],
  gecmisYukleniyor: false,
  gecmisHata: null,
  suruyor: false,
  aktifMesajVar: false,
  agentAd: null,
  agentAciklama: null,
  kaynakSayisi: 0,
};

function baslangicGorunumu(sohbetVar: boolean, izinler: readonly string[] | null): Gorunum {
  try {
    const ekran = new URLSearchParams(window.location.search).get("ekran");
    if (ekran && aiModuluMu(ekran) && modulGorunur(ekran, izinler)) return { tur: "modul", id: ekran };
  } catch { /* geçersiz URL */ }
  if (sohbetVar) return { tur: "sohbet" };
  const ilk = gorunenAiModulleri(izinler)[0];
  return ilk ? { tur: "modul", id: ilk.id } : { tur: "sohbet" };
}

export default function PersisAiUygulama({ izinler }: { izinler: readonly string[] | null }) {
  const [bilgi, setBilgi] = useState<UygulamaBilgisi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const { koyu } = useTema();

  useEffect(() => {
    window.api["uygulama:bilgi"]().then(setBilgi, (e) => setHata(hataMesaji(e)));
  }, []);

  if (hata) return <div className="p-8 text-destructive">Persis AI başlatılamadı: {hata}</div>;
  if (!bilgi) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (!persisAiGorunur(izinler)) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-6">
        <div className="max-w-md space-y-3 rounded-xl border bg-card p-6 text-center text-sm">
          <div className="font-semibold">Persis AI erişiminiz yok</div>
          <p className="text-muted-foreground">Bu pencereyi kullanmak için hesabınızda yapay zekâ yetkisi tanımlı olmalıdır.</p>
          <Button size="sm" variant="outline" onClick={() => { if (!anaPencereyiOneGetir()) window.location.href = "/"; }}>TT Persis'e dön</Button>
        </div>
      </div>
    );
  }

  return (
    <UygulamaBaglami.Provider value={bilgi}>
      <SagTikSaglayici>
        <PersisAiKabukBaglam koyu={koyu} izinler={izinler} />
      </SagTikSaglayici>
    </UygulamaBaglami.Provider>
  );
}

function PersisAiKabukBaglam({ koyu, izinler }: { koyu: boolean; izinler: readonly string[] | null }) {
  const sohbetVar = izinler?.includes("ai.kullan") ?? false;
  const [gorunum, setGorunum] = useState<Gorunum>(() => baslangicGorunumu(sohbetVar, izinler));

  useEffect(() => {
    if (gorunum.tur === "sohbet" && !sohbetVar) {
      const ilk = gorunenAiModulleri(izinler)[0];
      if (ilk) setGorunum({ tur: "modul", id: ilk.id });
    } else if (gorunum.tur === "modul" && !modulGorunur(gorunum.id, izinler)) {
      if (sohbetVar) setGorunum({ tur: "sohbet" });
      else {
        const ilk = gorunenAiModulleri(izinler)[0];
        if (ilk) setGorunum({ tur: "modul", id: ilk.id });
      }
    }
  }, [gorunum, sohbetVar, izinler]);

  const git = useCallback((id: string) => {
    if (aiModuluMu(id) && modulGorunur(id, izinler)) { setGorunum({ tur: "modul", id }); return; }
    if (anaPencereAcikMi()) {
      kopruGonder({ tur: "ana:git", modulId: id });
      anaPencereyiOneGetir();
    }
  }, [izinler]);

  return (
    <CalismaSaglayici git={git} yerelSakla={false}>
      <Toaster position="bottom-right" richColors closeButton theme={koyu ? "dark" : "light"} />
      <PersisAiKabuk gorunum={gorunum} setGorunum={setGorunum} sohbetVar={sohbetVar} izinler={izinler} />
    </CalismaSaglayici>
  );
}

function PersisAiKabuk({ gorunum, setGorunum, sohbetVar, izinler }: { gorunum: Gorunum; setGorunum: (g: Gorunum) => void; sohbetVar: boolean; izinler: readonly string[] | null }) {
  const { firmalar, firma, firmaSec } = useCalisma();
  const { koyu } = useTema();
  const otomasyonRozet = useOtomasyonRozeti();
  const aiModuller = useMemo(() => gorunenAiModulleri(izinler), [izinler]);
  const sohbetRef = useRef<PersisAiSohbetRef>(null);
  const [sohbetDurum, setSohbetDurum] = useState<SohbetDurumOzeti>(VARSAYILAN_DURUM);
  const [dar, setDar] = useState(() => { try { return localStorage.getItem(DAR_ANAHTARI) === "1"; } catch { return false; } });
  const [mobilMenu, setMobilMenu] = useState(false);
  const [sagPanel, setSagPanel] = useState(true);
  const [anaBaglam, setAnaBaglam] = useState<AnaDurum | null>(null);
  const oturum = (window as unknown as { __oturum?: { ad: string; rol: string; cikis: () => void } }).__oturum;

  useEffect(() => { try { localStorage.setItem(DAR_ANAHTARI, dar ? "1" : "0"); } catch { /* yok */ } }, [dar]);

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setDar((d) => !d);
      }
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, []);

  useEffect(() => {
    const temizle = kopruDinle((m) => {
      if (m.tur === "ai:ekran") {
        if (m.ekran === "sohbet" && sohbetVar) setGorunum({ tur: "sohbet" });
        else if (aiModuluMu(m.ekran) && modulGorunur(m.ekran)) setGorunum({ tur: "modul", id: m.ekran });
        setMobilMenu(false);
      } else if (m.tur === "ana:durum") {
        setAnaBaglam({ aktif: m.aktif, firmaId: m.firmaId, ekran: m.ekran });
      }
    });
    kopruGonder({ tur: "ana:durumIstek" });
    return temizle;
  }, [setGorunum, sohbetVar]);

  const modulAc = useCallback((id: string) => {
    if (aiModuluMu(id) && modulGorunur(id)) {
      setGorunum({ tur: "modul", id });
      setMobilMenu(false);
    }
  }, [setGorunum]);

  const yeniSohbet = useCallback(() => {
    setGorunum({ tur: "sohbet" });
    setMobilMenu(false);
    sohbetRef.current?.yeni();
  }, [setGorunum]);

  const sohbetSec = useCallback((id: number) => {
    setGorunum({ tur: "sohbet" });
    setMobilMenu(false);
    sohbetRef.current?.sohbetAc(id);
  }, [setGorunum]);

  const anaUygulamayaDon = () => {
    if (!anaPencereyiOneGetir()) window.open("/", "_blank", "noopener,noreferrer");
  };

  const seciliModul = gorunum.tur === "modul" ? MODULLER.find((m) => m.id === gorunum.id) : null;
  const Sayfa = seciliModul?.sayfa;
  const ustBaslik = gorunum.tur === "sohbet" ? sohbetDurum.baslik : (seciliModul?.baslik ?? "Persis AI");
  const TUM = "__tum__";

  const sidebarIcerik = (mobil: boolean) => (
    <>
      <div className={cn("flex h-12 shrink-0 items-center gap-2 px-3", dar && !mobil && "justify-center px-1")}>
        <button
          type="button"
          className={cn("flex min-w-0 items-center gap-2 font-semibold text-sm", dar && !mobil && "justify-center")}
          onClick={sohbetVar ? yeniSohbet : undefined}
          title="Persis AI"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="size-4" />
          </span>
          {(!dar || mobil) && <span className="truncate">Persis AI</span>}
        </button>
        {(!dar || mobil) && <span className="flex-1" />}
        {!mobil && (
          <Button
            size="icon-sm"
            variant="ghost"
            title={dar ? "Menüyü genişlet (Ctrl B)" : "Menüyü daralt (Ctrl B)"}
            aria-label={dar ? "Menüyü genişlet" : "Menüyü daralt"}
            onClick={() => setDar((d) => !d)}
          >
            {dar ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
        )}
      </div>

      {sohbetVar && (
        <div className={cn("px-2.5 pb-2", dar && !mobil && "flex justify-center px-1")}>
          <Button
            size={dar && !mobil ? "icon-sm" : "sm"}
            variant={gorunum.tur === "sohbet" && !sohbetDurum.aktifMesajVar ? "secondary" : "outline"}
            className={cn(dar && !mobil ? "size-9" : "w-full justify-start gap-2")}
            title="Yeni sohbet"
            aria-label="Yeni sohbet"
            disabled={sohbetDurum.suruyor}
            onClick={yeniSohbet}
          >
            <SquarePen className="size-4 shrink-0 text-primary" />
            {(!dar || mobil) && <span className="truncate">Yeni sohbet</span>}
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-2.5 pb-3">
        {aiModuller.length > 0 && (
          <div>
            {(!dar || mobil) && (
              <div className="px-2 pb-1.5 font-mono text-xs uppercase tracking-wide text-muted-foreground">Çalışma Merkezi</div>
            )}
            <nav aria-label="Persis AI menüsü" className="space-y-0.5">
              {aiModuller.map((m) => {
                const Ikon = m.ikon;
                const secili = gorunum.tur === "modul" && gorunum.id === m.id;
                const rozet = m.id === "otomasyon" ? otomasyonRozet : null;
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={dar && !mobil ? (rozet ? `${m.baslik} · ${rozet.ipucu}` : m.baslik) : undefined}
                    aria-label={m.baslik}
                    aria-current={secili ? "page" : undefined}
                    onClick={() => modulAc(m.id)}
                    className={cn(
                      "relative flex w-full items-center gap-2.5 rounded-lg text-left text-sm transition-colors",
                      dar && !mobil ? "h-9 justify-center px-0" : "min-h-9 px-2.5 py-1.5",
                      secili ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <Ikon strokeWidth={1.6} className={cn("size-4 shrink-0", secili ? "text-primary" : "text-muted-foreground")} />
                    {(!dar || mobil) && <span className="min-w-0 flex-1 truncate">{m.baslik}</span>}
                    {rozet && ((!dar || mobil)
                      ? <span title={rozet.ipucu} className="shrink-0 rounded-full bg-amber-500/20 px-1.5 text-xs leading-5 font-semibold text-amber-700 tabular-nums dark:text-amber-300">{rozet.adet > 99 ? "99+" : rozet.adet}</span>
                      : <span className="absolute top-1 right-1 size-2 rounded-full bg-amber-500" aria-hidden="true" />)}
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        {sohbetVar && (!dar || mobil) && (
          <div className="border-t pt-3">
            <div className="px-2 pb-1.5 font-mono text-xs uppercase tracking-wide text-muted-foreground">Yakın zamanlılar</div>
            {sohbetDurum.gecmisHata && <p className="px-2 text-xs text-destructive">{sohbetDurum.gecmisHata}</p>}
            <div className="space-y-0.5">
              {sohbetDurum.gecmis.map((s) => {
                const secili = gorunum.tur === "sohbet" && sohbetDurum.sohbetId === s.id;
                return (
                  <div key={s.id} className={cn("group flex items-center gap-0.5 rounded-lg", secili ? "bg-muted" : "hover:bg-accent")}>
                    <button
                      type="button"
                      disabled={sohbetDurum.suruyor}
                      onClick={() => sohbetSec(s.id)}
                      className="min-w-0 flex-1 px-2.5 py-1.5 text-left disabled:opacity-60"
                    >
                      <span className={cn("block truncate text-xs", secili ? "font-semibold text-foreground" : "text-foreground/90")}>{s.baslik}</span>
                      <span className="block truncate text-xs text-muted-foreground">{s.agent ? `${s.agent} · ` : ""}{zaman.format(new Date(s.son))}</span>
                    </button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="size-7 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      title="Sohbeti sil"
                      aria-label={`Sohbeti sil: ${s.baslik}`}
                      disabled={sohbetDurum.suruyor}
                      onClick={() => sohbetRef.current?.sohbetSil(s.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
              {!sohbetDurum.gecmis.length && !sohbetDurum.gecmisYukleniyor && !sohbetDurum.gecmisHata && (
                <p className="px-2.5 py-2 text-xs text-muted-foreground">Henüz sohbet yok.</p>
              )}
              {sohbetDurum.gecmisYukleniyor && !sohbetDurum.gecmis.length && (
                <p className="px-2.5 py-2 text-xs text-muted-foreground">Yükleniyor…</p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className={cn("shrink-0 space-y-1.5 border-t px-2.5 py-2.5 text-xs", dar && !mobil && "flex flex-col items-center px-1")}>
        <div className={cn("flex items-center gap-1", dar && !mobil && "flex-col")}>
          <Button
            size={dar && !mobil ? "icon-sm" : "sm"}
            variant="ghost"
            className={cn(dar && !mobil ? "size-8" : "flex-1 justify-start gap-2 text-xs text-muted-foreground")}
            title="Ana TT Persis penceresine dön"
            aria-label="TT Persis'e dön"
            onClick={anaUygulamayaDon}
          >
            <ArrowLeft className="size-3.5 shrink-0" />
            {(!dar || mobil) && <span className="truncate">TT Persis'e dön</span>}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={koyu ? "Açık moda geç" : "Koyu moda geç"}
            aria-label={koyu ? "Açık moda geç" : "Koyu moda geç"}
            onClick={() => temaDegistir({ mod: koyu ? "acik" : "koyu" })}
          >
            {koyu ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
        {oturum && (!dar || mobil) && (
          <div className="flex items-center gap-2 px-1.5 pt-0.5">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs font-semibold text-primary">
              {oturum.ad.slice(0, 2).toLocaleUpperCase("tr")}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{oturum.ad}</div>
              {oturum.rol && <div className="truncate text-xs text-muted-foreground">{oturum.rol}</div>}
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              className="size-7 shrink-0 text-muted-foreground"
              title="Oturumu kapat"
              aria-label="Oturumu kapat"
              onClick={oturum.cikis}
            >
              <LogOut className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="flex h-full bg-background text-foreground">
      {/* Masaüstü Sol Menü */}
      <aside
        data-persis-ai-menu={dar ? "dar" : "genis"}
        className={cn(
          "hidden shrink-0 flex-col overflow-hidden border-r bg-sidebar transition-[width] duration-200 motion-reduce:transition-none md:flex",
          dar ? "w-14" : "w-64",
        )}
      >
        {sidebarIcerik(false)}
      </aside>

      {/* Mobil / Dar Pencere Menü Çekmecesi */}
      {mobilMenu && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button type="button" aria-label="Menüyü kapat" className="fixed inset-0 bg-black/40" onClick={() => setMobilMenu(false)} />
          <aside className="relative z-50 flex h-full w-72 max-w-[85vw] flex-col border-r bg-sidebar shadow-xl">
            {sidebarIcerik(true)}
          </aside>
        </div>
      )}

      {/* Orta + Sağ Alan */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Button size="icon-sm" variant="ghost" className="md:hidden" aria-label="Menüyü aç" onClick={() => setMobilMenu(true)}>
              <MenuIcon className="size-4" />
            </Button>
            <h1 className="truncate text-sm font-semibold">{ustBaslik}</h1>
            {gorunum.tur === "sohbet" && (
              <span className="hidden truncate rounded-full border bg-background px-2.5 py-0.5 text-xs text-muted-foreground sm:inline-flex">
                {sohbetDurum.agentAd ?? "Asistan · Yalnız okur"}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden items-center gap-1.5 sm:flex">
              <Building2 className="size-4 shrink-0 text-primary" />
              <Secim
                id="persis-ai-firma"
                aramali
                className="h-8 w-52 text-xs"
                deger={firma ? String(firma.id) : firmalar.length ? TUM : null}
                degisti={(v) => firmaSec(!v || v === TUM ? null : Number(v))}
                secenekler={[{ deger: TUM, etiket: "Tüm firmalar" }, ...firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} — ${f.unvan}` }))]}
                yerTutucu={firmalar.length ? "Firma seçin" : "Firma yok"}
                devreDisi={!firmalar.length}
              />
            </div>
            {gorunum.tur === "sohbet" && sohbetDurum.aktifMesajVar && (
              <Button
                size="sm"
                variant={sagPanel ? "secondary" : "outline"}
                className="hidden h-8 gap-1.5 text-xs lg:inline-flex"
                title="Bağlam ve kaynaklar paneli"
                onClick={() => setSagPanel((p) => !p)}
              >
                <PanelRight className="size-3.5" />
                <span>Kaynaklar</span>
              </Button>
            )}
          </div>
        </header>

        <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {sohbetVar && (
            <PersisAiSohbet
              ref={sohbetRef}
              gizli={gorunum.tur !== "sohbet"}
              sagPanelAcik={sagPanel}
              sagPanelKapat={() => setSagPanel(false)}
              modulAc={modulAc}
              anaBaglam={anaBaglam}
              onDurum={setSohbetDurum}
            />
          )}

          {gorunum.tur === "modul" && Sayfa && (
            <div className="min-h-0 min-w-0 flex-1 overflow-auto">
              <HataSiniri key={gorunum.id}>
                <ModulBaglami.Provider value={gorunum.id}>
                  <Suspense fallback={<div className="flex h-full items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" /></div>}>
                    <Sayfa />
                  </Suspense>
                </ModulBaglami.Provider>
              </HataSiniri>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

class HataSiniri extends Component<{ children: ReactNode }, { hata: Error | null }> {
  state: { hata: Error | null } = { hata: null };
  static getDerivedStateFromError(hata: Error) { return { hata }; }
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

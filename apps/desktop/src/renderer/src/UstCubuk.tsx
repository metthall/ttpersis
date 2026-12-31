/** Üst çubuk: çalışılan firma, komut kutusu (Ctrl K), sayfa adı ve görünüm düğmeleri. */
import { useEffect, useState } from "react";
import { Building2, ExternalLink, LogOut, Moon, Palette, Sparkles, SquareTerminal, Sun, ZoomIn } from "lucide-react";
import { GorunumSecici } from "@/components/GorunumSecici";
import { GosterimSecici } from "@/components/GosterimSecici";
import { Secim } from "@/components/Secim";
import { TemaSecici } from "@/components/TemaSecici";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bekleyenCalismaAl, bekleyenCalismaTuket, useGorunum } from "@/lib/gorunum";
import { useOtomasyonRozeti } from "@/lib/menuRozetleri";
import { OLCEK_SECENEKLERI, olcekDegistir, useOlcek } from "@/lib/olcek";
import { temaDegistir, useTema } from "@/lib/tema";
import { useCalisma } from "./calisma";
import { KomutKutusu } from "./KomutKutusu";
import { arayuzDegistir } from "./tui/arayuz";

export function UstCubuk({ baslik, git, gosterimDestek, gosterimNot, persisAi }: { baslik: string; git: (modulId: string) => void; gosterimDestek: boolean; gosterimNot?: string; persisAi?: (ekran?: string) => void }) {
  const { firmalar, firma, firmaSec, gosterim, gosterimSec } = useCalisma();
  const TUM = "__tum__";
  const { koyu } = useTema();
  const olcek = useOlcek();
  // Görünüm uygulanınca çalışılan firma / gösterim seçimini de getirir (firmalar yüklenene dek bekler)
  const gorunumDurumu = useGorunum();
  useEffect(() => {
    const ist = bekleyenCalismaAl();
    if (!ist) return;
    if (ist.firmaUygula && ist.firmaId !== null && !firmalar.some((f) => f.id === ist.firmaId)) { if (firmalar.length) bekleyenCalismaTuket(); return; }
    if (ist.firmaUygula) firmaSec(ist.firmaId);
    if (ist.firmaUygula && ist.gosterim) gosterimSec(ist.gosterim);
    bekleyenCalismaTuket();
  }, [gorunumDurumu.surum, firmalar, firmaSec, gosterimSec]);
  const [gorunum, setGorunum] = useState(false);
  const otomasyonRozet = useOtomasyonRozeti();
  // Web sürümünde oturum düğmesi (web-main.tsx ayarlar); masaüstünde yok
  const oturum = (window as unknown as { __oturum?: { ad: string; rol: string; cikis: () => void } }).__oturum;
  return (
    <header className="grid h-13 shrink-0 grid-cols-[auto_minmax(0,28rem)_auto] items-center justify-between gap-3 border-b bg-card px-4">
      <div className="flex items-center gap-2">
        <Building2 className="size-4 shrink-0 text-primary" />
        <Secim
          id="calisma-firma"
          aramali
          className="w-72"
          deger={firma ? String(firma.id) : firmalar.length ? TUM : null}
          degisti={(v) => firmaSec(!v || v === TUM ? null : Number(v))}
          secenekler={[{ deger: TUM, etiket: "Tüm firmalar" }, ...firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} — ${f.unvan}` }))]}
          yerTutucu={firmalar.length ? "Çalışılan firmayı seçin" : "Önce firma ekleyin"}
          devreDisi={!firmalar.length}
        />
      </div>
      <div className="flex justify-center"><KomutKutusu git={git} persisAi={persisAi} /></div>
      <div className="flex shrink-0 items-center justify-end gap-1">
        <GosterimSecici className="w-40" deger={gosterim} degisti={gosterimSec} devreDisi={!gosterimDestek}
          ipucu={gosterimDestek ? "Listeler ve raporlar bu seçime göre gruplanır/sıralanır" : gosterimNot ?? "Bu ekranda SGK / Kadro lokasyon gruplaması yok"} />
        <div className="mx-2 hidden max-w-40 truncate text-sm font-medium text-muted-foreground xl:block">{baslik}</div>
        {persisAi && (
          <Button
            size="sm"
            variant="outline"
            className="mr-1 h-8 gap-1.5 rounded-lg border-primary/35 bg-primary/10 px-2.5 text-xs font-semibold text-primary hover:bg-primary/15 hover:text-primary"
            title={otomasyonRozet ? `Persis AI uygulamasını aç (Ctrl I) · ${otomasyonRozet.ipucu}` : "Persis AI uygulamasını aç (Ctrl I)"}
            aria-label="Persis AI"
            onClick={() => persisAi()}
          >
            <Sparkles className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">Persis AI</span>
            {otomasyonRozet && (
              <span
                aria-label={otomasyonRozet.ipucu}
                className="rounded-full bg-amber-500/20 px-1.5 text-[11px] leading-4 font-semibold text-amber-700 tabular-nums dark:text-amber-300"
              >
                {otomasyonRozet.adet > 99 ? "99+" : otomasyonRozet.adet}
              </span>
            )}
            <ExternalLink className="hidden size-3 shrink-0 opacity-75 sm:inline" />
          </Button>
        )}
        <GorunumSecici />
        <Select value={String(olcek)} onValueChange={(v) => olcekDegistir(Number(v))}>
          <SelectTrigger id="arayuz-olcek" size="sm" title={`Ölçek: %${Math.round(olcek * 100)}`} aria-label="Ölçek"
            className="size-8 justify-center border-0 bg-transparent p-0 shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent [&>svg:last-child]:hidden">
            <ZoomIn />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            {[...new Set([...OLCEK_SECENEKLERI, olcek])].sort((x, y) => x - y).map((o) => <SelectItem key={o} value={String(o)}>%{Math.round(o * 100)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="icon-sm" variant="ghost" data-tema-hizli title={koyu ? "Açık moda geç" : "Koyu moda geç"}
          onClick={() => temaDegistir({ mod: koyu ? "acik" : "koyu" })}>
          {koyu ? <Sun /> : <Moon />}
        </Button>
        <Button size="icon-sm" variant="ghost" title="Terminal arayüzü (Ctrl Alt V)" onClick={() => arayuzDegistir("terminal")}><SquareTerminal /></Button>
        <Button size="icon-sm" variant="ghost" data-tema-ac title="Temalar" onClick={() => setGorunum(true)}><Palette /></Button>
        {oturum && (
          <Button size="sm" variant="ghost" className="ml-1 max-w-32 gap-1.5 text-muted-foreground" title={`${oturum.rol} · oturumu kapat`} onClick={oturum.cikis}>
            <LogOut /> <span className="truncate">{oturum.ad}</span>
          </Button>
        )}
      </div>
      <Dialog open={gorunum} onOpenChange={setGorunum}>
        <DialogContent aria-describedby={undefined} className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
          // ilk düğmede odak çerçevesi seçili modla karışmasın: odak pencerenin kendisine
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus(); }}>
          <DialogHeader><DialogTitle>Görünüm</DialogTitle></DialogHeader>
          <TemaSecici />
        </DialogContent>
      </Dialog>
    </header>
  );
}

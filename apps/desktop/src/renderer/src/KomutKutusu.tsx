/** Komut kutusu (Ctrl K): sayfaya git, firma değiştir, çalışılan firmanın personel kartını aç, tema seç. */
import { useEffect, useMemo, useState } from "react";
import { Building2, Palette, Search, Sparkles, User, type LucideIcon } from "lucide-react";
import type { Personel } from "../../shared/api";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { PAKETLER, RENKLER, temaDegistir } from "@/lib/tema";
import { cn } from "@/lib/utils";
import { useCalisma } from "./calisma";
import { arayuzDegistir } from "./tui/arayuz";
import { gorunenAiModulleri, gorunenMenu, modulBilgisi } from "./moduller";

interface Komut {
  anahtar: string;
  tur: string;
  etiket: string;
  ikon: LucideIcon;
  calistir: () => void;
}

const kucuk = (s: string) => s.toLocaleLowerCase("tr");

export function KomutKutusu({ git, persisAi }: { git: (modulId: string) => void; persisAi?: (ekran?: string) => void }) {
  const { firmalar, firma, firmaSec, personelAc } = useCalisma();
  const [acik, setAcik] = useState(false);
  const [ara, setAra] = useState("");
  const [sira, setSira] = useState(0);
  const [personel, setPersonel] = useState<Personel[]>([]);

  const ac = () => {
    // Açık bir pencerenin (ör. kaydedilmemiş personel kartı) üstüne açılmaz
    if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
    setAra("");
    setSira(0);
    setPersonel([]);
    setAcik(true);
    if (firma) {
      window.api["kayit:liste"]("personel", { firma_id: firma.id }, ["soyad", "ad"]).then(setPersonel, () => undefined);
    }
  };

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ac();
      }
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  });

  const komutlar = useMemo<Komut[]>(() => [
    ...(persisAi ? [
      { anahtar: "a:persis-ai", tur: "Persis AI", ikon: Sparkles, etiket: "Persis AI uygulamasını aç (Ctrl I)", calistir: () => persisAi() },
      ...gorunenAiModulleri().map((m) => ({
        anahtar: `ai:${m.id}`, tur: "Persis AI", ikon: m.ikon, etiket: m.baslik, calistir: () => persisAi(m.id),
      })),
    ] : []),
    ...gorunenMenu().flatMap((g) => g.moduller.map((id) => ({
      anahtar: `s:${id}`, tur: "Sayfa", ikon: modulBilgisi(id).ikon, etiket: modulBilgisi(id).baslik, calistir: () => git(id),
    }))),
    ...[
      { id: "acik", ad: "Açık mod", sec: () => temaDegistir({ mod: "acik" }) },
      { id: "koyu", ad: "Koyu mod", sec: () => temaDegistir({ mod: "koyu" }) },
      ...PAKETLER.map((t) => ({ id: t.id, ad: t.ad, sec: () => temaDegistir({ paket: t.id }) })),
      ...RENKLER.map((r) => ({ id: r.id, ad: r.ad, sec: () => temaDegistir({ renk: r.id }) })),
    ].map((t) => ({ anahtar: `t:${t.id}`, tur: "Tema", ikon: Palette, etiket: t.ad, calistir: t.sec })),
    { anahtar: "a:terminal", tur: "Arayüz", ikon: Palette, etiket: "Terminal arayüzüne geç (Ctrl Alt V)", calistir: () => arayuzDegistir("terminal") },
    { anahtar: "a:klasik", tur: "Arayüz", ikon: Palette, etiket: "Klasik arayüze dön (Ctrl Alt V)", calistir: () => arayuzDegistir("klasik") },
    ...firmalar.map((f) => ({
      anahtar: `f:${f.id}`, tur: "Firma", ikon: Building2, etiket: `${f.kod} — ${f.unvan}`, calistir: () => firmaSec(f.id),
    })),
    ...personel.map((p) => ({
      anahtar: `p:${p.id}`, tur: "Personel", ikon: User, etiket: `${p.ad} ${p.soyad}`, calistir: () => personelAc(p.id),
    })),
  ], [persisAi, firmalar, personel, git, firmaSec, personelAc]);

  const sonuc = useMemo(() => {
    const parcalar = kucuk(ara).split(/\s+/).filter(Boolean);
    // Boş aramada personel ve tema listelenmez
    return komutlar
      .filter((k) => (parcalar.length ? parcalar.every((p) => kucuk(`${k.etiket} ${k.tur}`).includes(p)) : k.tur !== "Personel" && k.tur !== "Tema"))
      .slice(0, 50);
  }, [komutlar, ara]);

  const sec = (k: Komut | undefined) => {
    if (!k) return;
    setAcik(false);
    k.calistir();
  };

  return (
    <>
      <button
        onClick={ac}
        className="flex h-8 w-full max-w-md items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-lg border bg-background text-sm text-muted-foreground hover:border-ring"
      >
        <Search className="size-4 shrink-0" /> <span className="truncate">Sayfa, firma veya personel ara</span>
        <kbd className="rounded border bg-card px-1.5 font-sans text-[11px]">Ctrl K</kbd>
      </button>
      <Dialog open={acik} onOpenChange={setAcik}>
        <DialogContent showCloseButton={false} aria-describedby={undefined} className="top-24 translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">Komut kutusu</DialogTitle>
          <input
            autoFocus
            value={ara}
            placeholder="Sayfa, firma, personel veya tema ara…"
            className="h-12 border-b bg-transparent px-4 text-sm outline-none"
            onChange={(e) => { setAra(e.target.value); setSira(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const yeni = Math.max(0, Math.min(sonuc.length - 1, sira + (e.key === "ArrowDown" ? 1 : -1)));
                setSira(yeni);
                document.getElementById(`komut-${yeni}`)?.scrollIntoView({ block: "nearest" });
              } else if (e.key === "Enter") {
                e.preventDefault();
                sec(sonuc[sira]);
              }
            }}
          />
          <div className="max-h-80 overflow-y-auto p-1.5">
            {sonuc.map((k, i) => (
              <button
                key={k.anahtar}
                id={`komut-${i}`}
                onMouseMove={() => setSira(i)}
                onClick={() => sec(k)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm", i === sira && "bg-accent text-accent-foreground")}
              >
                <k.ikon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{k.etiket}</span>
                <span className="text-xs text-muted-foreground">{k.tur}</span>
              </button>
            ))}
            {!sonuc.length && <div className="px-3 py-6 text-center text-sm text-muted-foreground">Sonuç yok</div>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

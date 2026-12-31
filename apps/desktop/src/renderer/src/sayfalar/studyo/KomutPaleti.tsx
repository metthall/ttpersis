import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { SablonBilgisi, StudyoBelge, StudyoSemaOzeti } from "@bordro/db/tipler";
import { cn } from "@/lib/utils";

export interface KomutOgesi {
  id: string;
  baslik: string;
  alt?: string;
  grup: string;
  calistir: () => void;
}

export interface KomutPaletiProps {
  acik: boolean;
  kapat: () => void;
  belgeler: StudyoBelge[];
  sablonlar: SablonBilgisi[];
  semalar: StudyoSemaOzeti[];
  onSekmeSec: (s: "envanter" | "studyo" | "editor" | "whiteboard" | "kayit" | "kontrol" | "marka") => void;
  onBelgeSec: (b: StudyoBelge) => void;
  onSablonSec: (s: SablonBilgisi) => void;
  onBosSablon?: () => void;
  onYeniEvrak?: () => void;
}

export function KomutPaleti(p: KomutPaletiProps) {
  const [arama, setArama] = useState("");
  const [aktifIdx, setAktifIdx] = useState(0);

  useEffect(() => {
    if (p.acik) {
      setArama("");
      setAktifIdx(0);
    }
  }, [p.acik]);

  const tumOgeler = useMemo<KomutOgesi[]>(() => {
    const baz: KomutOgesi[] = [
      ...(p.onBosSablon ? [{ id: "act-bos", baslik: "Yeni Boş Şablon Aç (Sıfırdan)", grup: "Aksiyon", calistir: p.onBosSablon }] : []),
      ...(p.onYeniEvrak ? [{ id: "act-evrak", baslik: "Yeni Resmî Evrak Sayısı Ver", grup: "Aksiyon", calistir: p.onYeniEvrak }] : []),
      { id: "tab-env", baslik: "Envanter", grup: "Modül", calistir: () => p.onSekmeSec("envanter") },
      { id: "tab-stu", baslik: "Şablon Stüdyosu", grup: "Modül", calistir: () => p.onSekmeSec("studyo") },
      { id: "tab-edi", baslik: "Pro A4 Editör", grup: "Modül", calistir: () => p.onSekmeSec("editor") },
      { id: "tab-wb", baslik: "Whiteboard (Belge Mimarisi)", grup: "Modül", calistir: () => p.onSekmeSec("whiteboard") },
      { id: "tab-kay", baslik: "Kayıt Defteri", grup: "Modül", calistir: () => p.onSekmeSec("kayit") },
      { id: "tab-kon", baslik: "İç Kontrol Radarı", grup: "Modül", calistir: () => p.onSekmeSec("kontrol") },
      { id: "tab-mrk", baslik: "Marka Kiti & Firmalar", grup: "Modül", calistir: () => p.onSekmeSec("marka") },
    ];
    for (const b of p.belgeler) {
      baz.push({ id: `doc-${b.id}`, baslik: `${b.kod} · ${b.ad}`, alt: b.firmaKod ?? "Ortak", grup: "Envanter", calistir: () => p.onBelgeSec(b) });
    }
    for (const s of p.sablonlar) {
      baz.push({ id: `tpl-${s.id}`, baslik: `${s.tur_kodu ?? "FRM"} · ${s.ad}`, grup: "Şablon", calistir: () => p.onSablonSec(s) });
    }
    for (const sh of p.semalar) {
      baz.push({ id: `shm-${sh.id}`, baslik: sh.ad, alt: `${sh.dugumSayisi} düğüm`, grup: "Whiteboard", calistir: () => p.onSekmeSec("whiteboard") });
    }
    return baz;
  }, [p]);

  const suzulmus = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr");
    if (!q) return tumOgeler.slice(0, 20);
    return tumOgeler.filter((x) => `${x.baslik} ${x.alt ?? ""} ${x.grup}`.toLocaleLowerCase("tr").includes(q)).slice(0, 24);
  }, [tumOgeler, arama]);

  if (!p.acik) return null;

  const calistir = (oge: KomutOgesi) => {
    p.kapat();
    oge.calistir();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20" onClick={p.kapat}>
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") p.kapat();
          else if (e.key === "ArrowDown") { e.preventDefault(); setAktifIdx((i) => Math.min(suzulmus.length - 1, i + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAktifIdx((i) => Math.max(0, i - 1)); }
          else if (e.key === "Enter" && suzulmus[aktifIdx]) { e.preventDefault(); calistir(suzulmus[aktifIdx]!); }
        }}
      >
        <div className="flex items-center gap-2 border-b px-3 py-2.5">
          <Search className="size-4 text-primary" />
          <input
            autoFocus
            className="w-full bg-transparent text-sm outline-none"
            placeholder="Belge kodu (İK-...), şablon, şema veya modül ara..."
            value={arama}
            onChange={(e) => { setArama(e.target.value); setAktifIdx(0); }}
          />
          <kbd className="rounded border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">ESC</kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {suzulmus.map((oge, idx) => (
            <button
              key={oge.id}
              type="button"
              onMouseEnter={() => setAktifIdx(idx)}
              onClick={() => calistir(oge)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-xs transition-colors",
                idx === aktifIdx ? "bg-primary/15 text-primary" : "hover:bg-secondary",
              )}
            >
              <div className="min-w-0 truncate font-medium">
                {oge.baslik}
                {oge.alt && <span className="ml-2 text-[10px] text-muted-foreground">{oge.alt}</span>}
              </div>
              <span className="shrink-0 rounded-full border bg-secondary px-2 py-0.5 text-[10px] text-muted-foreground">{oge.grup}</span>
            </button>
          ))}
          {!suzulmus.length && <div className="py-8 text-center text-xs text-muted-foreground">Eşleşen sonuç yok.</div>}
        </div>
      </div>
    </div>
  );
}

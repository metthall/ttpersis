/**
 * İkinci menü sütunundaki "Database" bölümü: ağaç görünümü.
 * Tablolar (kolonlarıyla), görünümler, ilişki diyagramı, yeni SQL sorgusu ve klasörlü sorgu şablonları.
 * Açık/kapalı düğümler kullanıcının tarayıcı deposunda hatırlanır (yalnız kolaylık).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ChevronRight, Database, Eye, FileCode2, Folder, KeyRound, Link2, Loader2, Network, RefreshCw, SquarePen, Table2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useDb, yeniAnahtar } from "./baglam";

const DEPO = "bordro.dbAgaci";
function acikOku(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(DEPO) ?? "") as Record<string, boolean>; } catch { return {}; }
}

export function DbAgaci({ aktif }: { aktif: boolean }) {
  const { sema, semaHata, sablonlar, yukleniyor, yenile, secim, sec } = useDb();
  const [acik, setAcik] = useState<Record<string, boolean>>(acikOku);

  useEffect(() => { try { localStorage.setItem(DEPO, JSON.stringify(acik)); } catch { /* depo yoksa önemsiz */ } }, [acik]);
  useEffect(() => { if (!sema && !yukleniyor) void yenile(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ac = (k: string) => setAcik((a) => ({ ...a, [k]: !a[k] }));
  const tablolar = sema?.tablolar.filter((t) => t.tur === "TABLO") ?? [];
  const gorunumler = sema?.tablolar.filter((t) => t.tur === "GÖRÜNÜM") ?? [];
  const klasorler = useMemo(() => {
    const m = new Map<string, typeof sablonlar>();
    for (const s of sablonlar) m.set(s.klasor, [...(m.get(s.klasor) ?? []), s]);
    return [...m.entries()];
  }, [sablonlar]);
  const seciliMi = (tur: string, ad?: string | number) =>
    aktif && secim?.tur === tur && (ad === undefined || (secim.tur === "tablo" ? secim.ad === ad : secim.tur === "sorgu" && secim.sablonId === ad));

  const nesne = (t: (typeof tablolar)[number], ikon: ReactNode) => {
    const fk = new Set(t.iliskiler.map((r) => r.kolon));
    return (
      <Dugum
        key={t.ad} derinlik={1} ikon={ikon} etiket={t.ad} acik={!!acik[`t:${t.ad}`]} acKapat={() => ac(`t:${t.ad}`)}
        ek={t.satirSayisi ?? undefined} secili={seciliMi("tablo", t.ad)} tikla={() => sec({ tur: "tablo", ad: t.ad })}
      >
        {t.kolonlar.map((k) => (
          <Dugum
            key={k.ad} derinlik={2} etiket={k.ad} ek={k.tip.toLowerCase() || undefined} soluk
            ikon={k.birincilAnahtar ? <KeyRound className="size-3 text-amber-600" /> : fk.has(k.ad) ? <Link2 className="size-3 text-sky-600" /> : <span className="size-3" />}
            tikla={() => sec({ tur: "tablo", ad: t.ad })}
          />
        ))}
      </Dugum>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-between px-2.5 pb-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold"><Database className="size-4" /> Database</div>
        <button title="Yenile" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => void yenile()}>
          {yukleniyor ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        </button>
      </div>
        {semaHata && <div role="alert" className="mx-2.5 mb-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs">{semaHata}</div>}
        <div className="pb-2 text-[13px]">
          <Dugum ikon={<Table2 className="size-3.5" />} etiket="Tablolar" ek={tablolar.length || undefined} acik={!!acik.tablolar} acKapat={() => ac("tablolar")}>
            {tablolar.map((t) => nesne(t, <Table2 className="size-3.5 text-muted-foreground" />))}
          </Dugum>
          <Dugum ikon={<Eye className="size-3.5" />} etiket="Görünümler" ek={gorunumler.length || undefined} acik={!!acik.gorunumler} acKapat={() => ac("gorunumler")}>
            {gorunumler.map((t) => nesne(t, <Eye className="size-3.5 text-muted-foreground" />))}
          </Dugum>
          <Dugum ikon={<Network className="size-3.5" />} etiket="İlişki diyagramı" secili={seciliMi("diyagram")} tikla={() => sec({ tur: "diyagram" })} />
          <Dugum ikon={<SquarePen className="size-3.5" />} etiket="Yeni SQL sorgusu" secili={aktif && secim?.tur === "sorgu" && !secim.sablonId}
            tikla={() => sec({ tur: "sorgu", anahtar: yeniAnahtar() })} />
          <Dugum ikon={<Folder className="size-3.5" />} etiket="Sorgu şablonları" ek={sablonlar.length || undefined} acik={!!acik.sablonlar} acKapat={() => ac("sablonlar")}>
            {klasorler.map(([klasor, liste]) => (
              <Dugum key={klasor} derinlik={1} ikon={<Folder className="size-3.5 text-muted-foreground" />} etiket={klasor} ek={liste.length}
                acik={!!acik[`k:${klasor}`]} acKapat={() => ac(`k:${klasor}`)}>
                {liste.map((s) => (
                  <Dugum key={s.id} derinlik={2} ikon={<FileCode2 className="size-3.5 text-muted-foreground" />} etiket={s.ad} ipucu={s.aciklama ?? undefined}
                    secili={seciliMi("sorgu", s.id)} tikla={() => sec({ tur: "sorgu", sablonId: s.id, anahtar: yeniAnahtar() })} />
                ))}
              </Dugum>
            ))}
            {!sablonlar.length && <div className="py-1 pl-9 text-xs text-muted-foreground">Henüz şablon yok</div>}
          </Dugum>
        </div>
    </div>
  );
}

interface DugumProps {
  etiket: string;
  ikon: ReactNode;
  derinlik?: number;
  ek?: string | number;
  ipucu?: string;
  secili?: boolean;
  soluk?: boolean;
  /** Varsa düğüm açılır/kapanır (ok simgesi). */
  acik?: boolean;
  acKapat?: () => void;
  tikla?: () => void;
  children?: ReactNode;
}

function Dugum({ etiket, ikon, derinlik = 0, ek, ipucu, secili, soluk, acik, acKapat, tikla, children }: DugumProps) {
  const dal = acKapat !== undefined;
  return (
    <>
      <div
        role="treeitem"
        aria-expanded={dal ? !!acik : undefined}
        title={ipucu ?? etiket}
        onClick={() => (tikla ? tikla() : acKapat?.())}
        className={cn(
          "mx-2 flex cursor-pointer items-center gap-1.5 rounded-md py-[3px] pr-2 select-none",
          secili ? "bg-primary/10 font-medium text-primary" : "hover:bg-accent",
          soluk && "text-muted-foreground",
        )}
        style={{ paddingLeft: 6 + derinlik * 14 }}
      >
        {dal ? (
          <button className="-m-0.5 rounded p-0.5 hover:bg-foreground/10" onClick={(e) => { e.stopPropagation(); acKapat(); }} aria-label={acik ? "Kapat" : "Aç"}>
            <ChevronRight className={cn("size-3 transition-transform", acik && "rotate-90")} />
          </button>
        ) : <span className="w-3" />}
        {ikon}
        <span className="min-w-0 flex-1 truncate">{etiket}</span>
        {ek !== undefined && <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">{ek}</span>}
      </div>
      {dal && acik && children}
    </>
  );
}

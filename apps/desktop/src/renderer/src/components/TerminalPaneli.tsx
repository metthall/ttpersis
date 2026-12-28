/** Uygulama içi terminal paneli (gerçek veri). Ctrl+` ile açılır/kapanır. Komutlar lib/terminal.ts'te; yazma komutları onay ister. */
import { useEffect, useMemo, useRef, useState } from "react";
import { Terminal, X, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import type { SorguSonucu } from "../../../shared/api";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { FIRMASIZ, KOMUTLAR, PLANLI, ayristir, komutCalistir, type Satir } from "@/lib/terminal";

type Sekme = "Terminal" | "SQL (salt okunur)" | "Python" | "Çıktı";
const SEKMELER: Sekme[] = ["Terminal", "SQL (salt okunur)", "Python", "Çıktı"];

interface Oneri { deger: string; aciklama: string; tur: string }

function donemler(): string[] {
  const b = new Date(); const l: string[] = [];
  for (let i = 0; i < 4; i++) { const d = new Date(b.getFullYear(), b.getMonth() - i, 1); l.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
  return l;
}
/** Yazılan metne göre öneriler; `bas` = değiştirilecek son sözcüğün başlangıcı */
function oneriler(girdi: string, firmaKodlari: string[], subeKodlari: string[]): { liste: Oneri[]; bas: number } {
  const bosluk = /\s$/.test(girdi);
  const parca = ayristir(girdi);
  const son = bosluk ? "" : (parca.pop() ?? "");
  const bas = girdi.length - son.length;
  const sl = son.toLowerCase();
  const eslesen = (l: Oneri[]) => l.filter((o) => o.deger.toLowerCase().startsWith(sl) && o.deger !== son);
  const kok = parca.map((p) => p.toLowerCase());
  if (kok[0] === "sql") return { bas, liste: [] };
  const adlar = [...KOMUTLAR.map((k) => ({ ad: k.ad, a: k.aciklama, k: true })), ...PLANLI.map((p) => ({ ad: p, a: "planlı (henüz bağlı değil)", k: false }))];
  // 1. sözcük: komut grupları ve tek sözcüklü komutlar
  if (!parca.length) {
    const g = new Map<string, Oneri>();
    adlar.forEach((x) => { const w = x.ad.split(" ")[0]!; const tek = x.ad === w; if (!g.has(w) || (tek && x.k)) g.set(w, { deger: w, aciklama: tek ? x.a : `${adlar.filter((y) => y.ad.split(" ")[0] === w).length} komut`, tur: x.k ? "komut" : "planlı" }); });
    return { bas, liste: eslesen([...g.values()]) };
  }
  const ilk = kok[0]!;
  const altlar = adlar.filter((x) => x.ad.split(" ")[0] === ilk && x.ad.includes(" "));
  if (parca.length === 1 && altlar.length) return { bas, liste: eslesen(altlar.map((x) => ({ deger: x.ad.split(" ").slice(1).join(" "), aciklama: x.a, tur: x.k ? "alt komut" : "planlı" }))) };
  const ad = kok.slice(0, 2).join(" ");
  const tanim = KOMUTLAR.find((k) => k.ad === ad) ?? KOMUTLAR.find((k) => k.ad === ilk);
  if (!tanim) return { bas, liste: [] };
  const onceki = parca[parca.length - 1]!;
  if (onceki === "--firma") return { bas, liste: eslesen(firmaKodlari.map((d) => ({ deger: d, aciklama: "firma kodu", tur: "değer" }))) };
  if (onceki === "--sube") return { bas, liste: eslesen(subeKodlari.map((d) => ({ deger: d, aciklama: "şube kodu", tur: "değer" }))) };
  const bayrak = tanim.bayraklar?.find((b) => b.ad === onceki);
  if (bayrak?.deger) return { bas, liste: eslesen(bayrak.deger.map((d) => ({ deger: d, aciklama: `${bayrak.ad} değeri`, tur: "değer" }))) };
  const kullanilan = new Set(parca.filter((p) => p.startsWith("--")));
  const liste: Oneri[] = [];
  if (tanim.donem && !parca.some((p) => /^\d{4}-\d{2}$/.test(p))) donemler().forEach((d, i) => liste.push({ deger: d, aciklama: i === 0 ? "dönem (bu ay)" : "dönem", tur: "dönem" }));
  (tanim.bayraklar ?? []).filter((b) => !kullanilan.has(b.ad)).forEach((b) => liste.push({ deger: b.ad, aciklama: b.a, tur: "parametre" }));
  if (tanim.tur !== "Yazma" && tanim.ad !== "temizle" && !kullanilan.has("--termoutfile")) liste.push({ deger: "--termoutfile", aciklama: "Çıktıyı terminal biçiminde PDF yap", tur: "parametre" });
  if (FIRMASIZ.indexOf(tanim.ad) < 0 && !kullanilan.has("--firma")) liste.push({ deger: "--firma", aciklama: "Firma kodu (seçili firmayı geçici değiştirir)", tur: "parametre" });
  return { bas, liste: eslesen(liste) };
}
const SQL_ANAHTAR = ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "LIMIT", "COUNT(*)", "SUM(", "AND", "OR", "AS", "JOIN", "ON"];
function sqlOneri(metin: string, imlec: number, tablolar: Record<string, string[]>): { liste: Oneri[]; bas: number } {
  const onceki = metin.slice(0, imlec);
  const m = /[\w.]*$/.exec(onceki)!; const bas = imlec - m[0].length; const w = m[0].toLowerCase();
  if (!w) return { bas, liste: [] };
  const nokta = w.includes(".") ? w.split(".")[0]! : null;
  const sutunlar = (t: string) => (tablolar[t] ?? []).map((c) => ({ deger: nokta ? `${t}.${c}` : c, aciklama: `${t} sütunu`, tur: "sütun" }));
  const kullanilan = Object.keys(tablolar).filter((t) => new RegExp(`\\b${t}\\b`, "i").test(metin));
  const adaylar: Oneri[] = nokta ? sutunlar(nokta) : [
    ...Object.keys(tablolar).map((t) => ({ deger: t, aciklama: "tablo / görünüm", tur: "tablo" })),
    ...kullanilan.flatMap(sutunlar), ...SQL_ANAHTAR.map((k) => ({ deger: k, aciklama: "anahtar sözcük", tur: "anahtar" })),
  ];
  const gor = new Set<string>();
  return { bas, liste: adaylar.filter((o) => o.deger.toLowerCase().startsWith(w) && o.deger.toLowerCase() !== w && !gor.has(o.deger) && gor.add(o.deger)).slice(0, 8) };
}
function OneriListesi({ liste, sira, sec, yukari }: { liste: Oneri[]; sira: number; sec: (o: Oneri) => void; yukari?: boolean }) {
  if (!liste.length) return null;
  return (
    <div className={cn("absolute left-3 z-10 max-h-52 w-80 overflow-auto rounded-lg border bg-popover p-1 font-sans text-xs shadow-xl", yukari ? "bottom-full mb-1" : "top-full mt-1")}>
      {liste.map((o, i) => (
        <button key={o.deger + i} type="button" onMouseDown={(e) => { e.preventDefault(); sec(o); }} className={cn("flex w-full items-center gap-2 rounded px-2 py-1 text-left", i === sira && "bg-accent text-accent-foreground")}>
          <span className="rounded bg-secondary px-1 text-[9px] uppercase text-muted-foreground">{o.tur}</span>
          <span className="font-mono">{o.deger}</span>
          <span className="ml-auto truncate text-muted-foreground">{o.aciklama}</span>
        </button>
      ))}
      <div className="border-t px-2 pt-1 text-[10px] text-muted-foreground"><b>Tab</b> tamamla · <b>↑↓</b> seç · <b>Esc</b> kapat</div>
    </div>
  );
}
const sqlSira = (i: number, n: number) => Math.min(i, n - 1);
const hm = () => new Date().toLocaleTimeString("tr-TR");

export function TerminalPaneli({ acik, kapat }: { acik: boolean; kapat: () => void }) {
  const { firma, firmalar, firmaSec, personelAc } = useCalisma();
  const [sekme, setSekme] = useState<Sekme>("Terminal");
  const [girdi, setGirdi] = useState("");
  const [oSira, setOSira] = useState(0);
  const [oKapali, setOKapali] = useState(false);
  const [sql, setSql] = useState("SELECT sube_id, COUNT(*) AS personel\nFROM personel\nGROUP BY sube_id;");
  const [sqlSonuc, setSqlSonuc] = useState<SorguSonucu | null>(null);
  const [sqlHata, setSqlHata] = useState<string | null>(null);
  const [py, setPy] = useState("# Python işçisinde çalışır; veritabanına yazmaz\nprint(sum(range(1, 11)))");
  const [pyCikti, setPyCikti] = useState<{ stdout: string; hata: string | null } | null>(null);
  const [tablolar, setTablolar] = useState<Record<string, string[]>>({});
  const [subeKodlari, setSubeKodlari] = useState<string[]>([]);
  const [sqlOSira, setSqlOSira] = useState(0);
  const [imlec, setImlec] = useState(0);
  const sqlRef = useRef<HTMLTextAreaElement>(null);
  const [yukseklik, setYukseklik] = useState(300);
  const [onay, setOnay] = useState<{ metin: string; calistir: () => Promise<Satir[]> } | null>(null);
  const [gecmis, setGecmis] = useState<string[]>([]);
  const [gunluk, setGunluk] = useState<string[]>([]);
  const [mesgul, setMesgul] = useState(false);
  const [satirlar, setSatirlar] = useState<Satir[]>([{ t: "ipucu", m: "TT Persis terminal · gerçek veri. 'yardim' yazın; ayrıntı için Yardım > Terminal." }]);
  const son = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { son.current?.scrollIntoView({ block: "end" }); }, [satirlar, sekme, acik]);
  useEffect(() => { if (acik) setTimeout(() => inp.current?.focus(), 50); }, [acik, sekme]);
  useEffect(() => {
    if (!acik) return;
    window.api["db:sema"]().then((s) => setTablolar(Object.fromEntries(s.tablolar.map((t) => [t.ad, t.kolonlar.map((k) => k.ad)]))), () => undefined);
  }, [acik]);
  useEffect(() => {
    if (!acik || !firma) { setSubeKodlari([]); return; }
    window.api["kayit:liste"]("sube", { firma_id: firma.id }, ["kod"]).then((l) => setSubeKodlari(l.map((s) => s.kod)), () => undefined);
  }, [acik, firma]);
  const firmaKodlari = useMemo(() => firmalar.map((f) => f.kod), [firmalar]);

  if (!acik) return null;
  const ortam = { firma, firmalar, firmaSec, personelAc };
  // Boş satırda öneri gösterilmez; yazmaya başlayınca açılır
  const oneri = girdi.trim() ? oneriler(girdi, firmaKodlari, subeKodlari) : { liste: [], bas: 0 };
  const oAcik = !oKapali && oneri.liste.length > 0;
  const oUygula = (o: Oneri) => { setGirdi(girdi.slice(0, oneri.bas) + o.deger + " "); setOSira(0); setOKapali(false); inp.current?.focus(); };
  const sqlO = sqlOneri(sql, imlec, tablolar);
  const sqlUygula = (o: Oneri) => {
    const yeni = sql.slice(0, sqlO.bas) + o.deger + sql.slice(imlec); const yer = sqlO.bas + o.deger.length;
    setSql(yeni); setImlec(yer); setSqlOSira(0);
    setTimeout(() => { sqlRef.current?.focus(); sqlRef.current?.setSelectionRange(yer, yer); }, 0);
  };
  const calistir = async (k: string) => {
    if (!k.trim()) return;
    if (k.trim().toLowerCase() === "temizle") { setSatirlar([]); return; }
    setGecmis((h) => [k, ...h]);
    setGunluk((g) => [...g, `[${hm()}] ${k}`]);
    setSatirlar((s) => [...s, { t: "komut", m: k }]);
    setMesgul(true);
    try {
      const y = await komutCalistir(k, ortam);
      setSatirlar((s) => [...s, ...y.satirlar]);
      if (y.onay) setOnay(y.onay);
    } finally { setMesgul(false); }
  };
  const onayla = async (evet: boolean) => {
    const o = onay; setOnay(null);
    if (!o) return;
    if (!evet) { setSatirlar((s) => [...s, cikti("Vazgeçildi.")]); return; }
    try { const r = await o.calistir(); setSatirlar((s) => [...s, ...r]); setGunluk((g) => [...g, `[${hm()}] ONAYLANDI: ${o.metin}`]); }
    catch (e) { setSatirlar((s) => [...s, { t: "uyari", m: `✗ ${e instanceof Error ? e.message : String(e)}` }]); }
  };
  const sqlCalistir = async () => {
    setSqlHata(null);
    try { setSqlSonuc(await window.api["db:sorgu"](sql, {}, 500)); setGunluk((g) => [...g, `[${hm()}] SQL çalıştı`]); }
    catch (e) { setSqlSonuc(null); setSqlHata(e instanceof Error ? e.message : String(e)); }
  };
  const pyCalistir = async () => {
    try { const r = await window.api["python:betikCalistir"](py, [], null); setPyCikti({ stdout: r.stdout, hata: r.hata }); setGunluk((g) => [...g, `[${hm()}] Python betiği çalıştı`]); }
    catch (e) { setPyCikti({ stdout: "", hata: e instanceof Error ? e.message : String(e) }); toast.error("Python çalıştırılamadı"); }
  };
  const boyutla = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = yukseklik;
    const tasi = (ev: PointerEvent) => setYukseklik(Math.max(160, Math.min(window.innerHeight - 160, h0 + (y0 - ev.clientY))));
    const bitir = () => { window.removeEventListener("pointermove", tasi); window.removeEventListener("pointerup", bitir); };
    window.addEventListener("pointermove", tasi); window.addEventListener("pointerup", bitir);
  };
  const renk = (t: Satir["t"]) => t === "komut" ? "text-foreground" : t === "uyari" ? "text-amber-600 dark:text-amber-400" : t === "ok" ? "text-emerald-600 dark:text-emerald-400" : t === "ipucu" ? "text-muted-foreground italic" : "text-muted-foreground";
  const ornekler = ["durum", "bordro hesapla", "personel listele", "denetim", "kontrol", "yedek al", "bordro kilitle"];

  return (
    <div data-terminal-panel className="flex shrink-0 flex-col border-t bg-card" style={{ height: yukseklik }}>
      <div className="h-1 cursor-row-resize hover:bg-primary/30" onPointerDown={boyutla} />
      <div className="flex items-center gap-1 border-b px-2 pb-1 text-xs">
        <Terminal className="mx-1 size-3.5 text-muted-foreground" />
        {SEKMELER.map((s) => (
          <button key={s} type="button" onClick={() => setSekme(s)} className={cn("rounded-md px-2.5 py-1", sekme === s ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60")}>{s}</button>
        ))}
        <button type="button" title="Küçült (Ctrl+`)" onClick={kapat} className="ml-auto rounded p-1 text-muted-foreground hover:bg-accent"><ChevronDown className="size-4" /></button>
        <button type="button" title="Kapat" onClick={kapat} className="rounded p-1 text-muted-foreground hover:bg-accent"><X className="size-4" /></button>
      </div>

      {sekme === "Terminal" && (
        <>
          <div className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-relaxed" onClick={() => inp.current?.focus()}>
            {satirlar.map((s, i) => <div key={i} className={cn("whitespace-pre-wrap", renk(s.t))}>{s.t === "komut" ? <><span className="text-primary">❯ </span>{s.m}</> : s.m}</div>)}
            {mesgul && <div className="text-muted-foreground">…</div>}
            {onay && (
              <div className="my-1 flex items-center gap-2 rounded-md border border-amber-400/60 bg-amber-50/50 px-2 py-1.5 font-sans dark:bg-amber-950/20">
                <span>“{onay.metin}” yazma komutu — onaylıyor musun?</span>
                <button type="button" className="rounded border bg-card px-2 py-0.5 hover:bg-accent" onClick={() => void onayla(true)}>Onayla</button>
                <button type="button" className="rounded border bg-card px-2 py-0.5 hover:bg-accent" onClick={() => void onayla(false)}>Vazgeç</button>
              </div>
            )}
            <div ref={son} />
          </div>
          <div className="flex flex-wrap gap-1 border-t px-3 py-1 text-[11px]">
            {ornekler.map((c) => (
              <button key={c} type="button" onClick={() => { setGirdi(c + " "); inp.current?.focus(); }} className="rounded-full border px-2 py-0.5 font-mono hover:bg-accent">{c}</button>
            ))}
          </div>
          <form className="relative flex items-center gap-2 border-t px-3 py-1.5 font-mono text-xs" onSubmit={(e) => { e.preventDefault(); if (oAcik && girdi.trim() && oneri.liste[oSira] && oneri.bas < girdi.length) { oUygula(oneri.liste[oSira]!); return; } void calistir(girdi); setGirdi(""); setOKapali(false); }}>
            {oAcik && <OneriListesi liste={oneri.liste} sira={oSira} sec={oUygula} yukari />}
            <span className="rounded bg-secondary px-1.5 py-0.5 font-sans text-[10px]">{firma ? firma.kod : "firma seçilmedi"}</span>
            <span className="text-primary">❯</span>
            <input ref={inp} value={girdi} onChange={(e) => { setGirdi(e.target.value); setOSira(0); setOKapali(false); }} placeholder="komut yazın… (yardim)" spellCheck={false}
              onKeyDown={(e) => {
                if (oAcik && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setOSira((i) => Math.max(0, Math.min(oneri.liste.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))); return; }
                if (oAcik && e.key === "Tab") { e.preventDefault(); oUygula(oneri.liste[oSira]!); return; }
                if (e.key === "Escape" && oAcik) { e.preventDefault(); e.stopPropagation(); setOKapali(true); return; }
                if (e.key === "ArrowUp" && gecmis.length) { e.preventDefault(); setGirdi(gecmis[0]!); }
              }}
              className="flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
          </form>
        </>
      )}
      {sekme === "SQL (salt okunur)" && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3 font-mono text-xs">
          <div className="relative">
            <textarea ref={sqlRef} value={sql} onChange={(e) => { setSql(e.target.value); setImlec(e.target.selectionStart); setSqlOSira(0); }} onSelect={(e) => setImlec(e.currentTarget.selectionStart)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); void sqlCalistir(); return; }
                if (sqlO.liste.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setSqlOSira((i) => Math.max(0, Math.min(sqlO.liste.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))); }
                else if (sqlO.liste.length && (e.key === "Tab" || e.key === "Enter")) { e.preventDefault(); sqlUygula(sqlO.liste[sqlSira(sqlOSira, sqlO.liste.length)]!); }
              }}
              className="h-20 w-full resize-none rounded-md border bg-background p-2" spellCheck={false} />
            <OneriListesi liste={sqlO.liste} sira={sqlOSira} sec={sqlUygula} />
          </div>
          <div className="flex items-center gap-2 font-sans"><button type="button" className="rounded-md border bg-card px-2.5 py-1 hover:bg-accent" onClick={() => void sqlCalistir()}>Çalıştır (Ctrl+Enter)</button><span className="text-muted-foreground">Yalnız SELECT · en çok 500 satır gösterilir</span></div>
          {sqlHata && <div className="font-sans text-destructive">{sqlHata}</div>}
          {sqlSonuc && (
            <table className="w-full border-collapse font-sans"><thead><tr className="border-b text-left text-muted-foreground">{sqlSonuc.kolonlar.map((k) => <th key={k} className="py-1 pr-3">{k}</th>)}</tr></thead>
              <tbody>{sqlSonuc.satirlar.map((r, i) => <tr key={i} className="border-b border-dotted">{r.map((h, j) => <td key={j} className="py-1 pr-3">{h === null ? "∅" : String(h)}</td>)}</tr>)}</tbody></table>
          )}
          {sqlSonuc && <div className="font-sans text-muted-foreground">{sqlSonuc.satirlar.length} satır · {sqlSonuc.sureMs} ms{sqlSonuc.kesildi ? " · kesildi" : ""}</div>}
        </div>
      )}
      {sekme === "Python" && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3 font-mono text-xs">
          <textarea value={py} onChange={(e) => setPy(e.target.value)} className="h-20 resize-none rounded-md border bg-background p-2" spellCheck={false} />
          <div className="flex items-center gap-2 font-sans"><button type="button" className="rounded-md border bg-card px-2.5 py-1 hover:bg-accent" onClick={() => void pyCalistir()}>Çalıştır</button><span className="text-muted-foreground">Python işçisinde çalışır; veritabanına yazmaz</span></div>
          {pyCikti && <pre className="whitespace-pre-wrap text-muted-foreground">{pyCikti.stdout}{pyCikti.hata && <span className="text-destructive">{pyCikti.hata}</span>}</pre>}
        </div>
      )}
      {sekme === "Çıktı" && (
        <div className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs text-muted-foreground">
          {gunluk.length ? gunluk.map((g, i) => <div key={i}>{g}</div>) : <div>Bu oturumda henüz işlem yok. Yazma komutları denetim izine de yazılır: <span className="text-foreground">denetim</span></div>}
        </div>
      )}
    </div>
  );
}

const cikti = (m: string): Satir => ({ t: "cikti", m });

/** Alt durum çubuğu: terminal düğmesi (Ctrl+`) */
export function TerminalDugmesi({ acik, degistir }: { acik: boolean; degistir: () => void }) {
  return (
    <div className="flex h-6 shrink-0 items-center border-t bg-card px-2 text-[11px] text-muted-foreground">
      <button type="button" onClick={degistir} title="Terminal (Ctrl+`)" className={cn("flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent", acik && "bg-accent text-accent-foreground")}><Terminal className="size-3" /> Terminal</button>
      <span className="ml-auto">Ctrl+` ile aç/kapa</span>
    </div>
  );
}

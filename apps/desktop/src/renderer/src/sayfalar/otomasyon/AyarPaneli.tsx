/** Seçili adımın ayarları. Alanları katalog belirler (packages/db/src/akis/katalog.ts); buradaki her `tip` bir girdi biçimidir. */
import { useRef, useState, type ReactNode } from "react";
import { Popover } from "radix-ui";
import { Braces, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AKIS_FONKSIYONLARI, ayarGorunur, baglantiIslemi, dugumTanimi, formulHesapla, gosterDeger, KOSUL_OPLARI, MODULLER, OLAYLAR, mcpMi, sutunlariBilinmez, TARIH_KONULARI, type AkisDugum, type AkisDugumVerisi, type AkisSecenekleri, type Alan, type AlanTipi, type AyarAlani, type DalAyari,
  type FormulAlani, type Girdi, type HataAyari, type KosulOp, type Kosullar, type Oge, type Toplam,
} from "@bordro/db/akis";
import { Secim, type Secenek } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "@/lib/alan-izin";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { useAiDurum } from "../ai/ai-durum";
import { SimgeKutusu } from "./ortak";

const TIP_ADI: Record<AlanTipi, string> = { sayi: "Sayı", para: "Tutar (TL)", metin: "Metin", tarih: "Tarih", evet: "Evet / Hayır" };
const TIPLER: Secenek[] = Object.entries(TIP_ADI).map(([deger, etiket]) => ({ deger, etiket }));
const GUNLER = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** Önceki adımlardan gelen alanı seçip metne ekler. */
export function AlanEkle({ alanlar, ekle, fonksiyonlar }: { alanlar: Alan[]; ekle: (metin: string) => void; fonksiyonlar?: boolean }) {
  const [acik, setAcik] = useState(false), [q, setQ] = useState(""), bul = (s: string) => s.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr"));
  const sec = (m: string) => { ekle(m); setAcik(false); setQ(""); };
  return (
    <Popover.Root open={acik} onOpenChange={setAcik}>
      <Popover.Trigger asChild><Button type="button" size="sm" variant="ghost" className="h-6 gap-1 px-1.5 text-[11px]"><Braces className="size-3" /> Alan ekle</Button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={4} className="z-50 w-72 rounded-md border bg-popover p-2 text-popover-foreground shadow-md">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ara" className="mb-2 h-7 text-xs" />
          <div className="max-h-64 overflow-y-auto">
            {!alanlar.length && <p className="p-2 text-xs text-muted-foreground">Bu adıma gelen alan yok. Önce adımı bağlayın.</p>}
            {alanlar.filter((a) => bul(`${a.etiket} ${a.ad}`)).map((a) => (
              <button key={a.ad} type="button" onClick={() => sec(`{${a.ad}}`)} className="flex w-full items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-xs hover:bg-accent"><span>{a.etiket}</span><span className="truncate text-[10px] text-muted-foreground">{a.ornek || TIP_ADI[a.tip]}</span></button>
            ))}
            {fonksiyonlar && AKIS_FONKSIYONLARI.filter((f) => bul(`${f.ad} ${f.aciklama}`)).map((f) => (
              <button key={f.ad} type="button" title={f.ornek} onClick={() => sec(`${f.ad}(${f.parametreler.length ? "" : ")"}`)} className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-accent"><span className="font-mono font-medium">{f.ad}</span> <span className="text-muted-foreground">{f.aciklama}</span></button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Yazı kutusu; alan, imlecin olduğu yere eklenir. */
function MetinKutusu({ deger, degisti, alanlar, uzun, kapali, fonksiyonlar, className, yerTutucu }: { deger: string; degisti: (v: string) => void; alanlar: Alan[]; uzun?: boolean; kapali: boolean; fonksiyonlar?: boolean; className?: string; yerTutucu?: string }) {
  const kutu = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const ekle = (m: string) => { const k = kutu.current, b = k?.selectionStart ?? deger.length, s = k?.selectionEnd ?? b; degisti(deger.slice(0, b) + m + deger.slice(s)); requestAnimationFrame(() => { k?.focus(); k?.setSelectionRange(b + m.length, b + m.length); }); };
  const ortak = { ref: kutu, value: deger, disabled: kapali, placeholder: yerTutucu, onChange: (e: { target: { value: string } }) => degisti(e.target.value) };
  return (
    <div className="min-w-0 flex-1">
      {uzun ? <Textarea {...ortak} rows={4} className={cn("text-xs", className)} /> : <Input {...ortak} className={cn("h-8 text-xs", className)} />}
      {!kapali && <div className="flex justify-end"><AlanEkle alanlar={alanlar} ekle={ekle} {...(fonksiyonlar ? { fonksiyonlar } : {})} /></div>}
    </div>
  );
}

export const alanSecenekleri = (alanlar: Alan[], tipler?: AlanTipi[]): Secenek[] => alanlar.filter((a) => !tipler || tipler.includes(a.tip)).map((a) => ({ deger: a.ad, etiket: a.etiket }));
const secili = (l: Secenek[], v: string): Secenek[] => (v && !l.some((x) => x.deger === v) ? [...l, { deger: v, etiket: `${v} (bu adıma gelmiyor)` }] : l);
const Satir = ({ children, sil, kapali }: { children: ReactNode; sil: () => void; kapali: boolean }) => (
  <div className="flex items-start gap-1 rounded-md border bg-muted/20 p-1.5"><div className="min-w-0 flex-1 space-y-1">{children}</div>{!kapali && <Button type="button" size="icon" variant="ghost" className="size-6" aria-label="Satırı sil" onClick={sil}><Trash2 className="size-3.5" /></Button>}</div>
);
const EkleDugmesi = ({ ad, ekle, kapali }: { ad: string; ekle: () => void; kapali: boolean }) => (kapali ? null : <Button type="button" size="sm" variant="outline" className="h-7 w-full text-xs" onClick={ekle}><Plus className="size-3.5" /> {ad}</Button>);

export function KosulGirdisi({ deger, degisti, alanlar, kapali }: { deger: Kosullar; degisti: (k: Kosullar) => void; alanlar: Alan[]; kapali: boolean }) {
  const l = deger.satirlar, yaz = (i: number, p: Partial<Kosullar["satirlar"][number]>) => degisti({ ...deger, satirlar: l.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <div className="space-y-1.5">
      {l.length > 1 && <Secim deger={deger.bagla} devreDisi={kapali} degisti={(v) => degisti({ ...deger, bagla: v === "veya" ? "veya" : "ve" })} secenekler={[{ deger: "ve", etiket: "Hepsi tutmalı" }, { deger: "veya", etiket: "Biri tutsa yeter" }]} />}
      {l.map((x, i) => {
        const tip = alanlar.find((a) => a.ad === x.alan)?.tip, degerli = x.op !== "boş" && x.op !== "dolu";
        return (
          <Satir key={i} kapali={kapali} sil={() => degisti({ ...deger, satirlar: l.filter((_, j) => j !== i) })}>
            <Secim deger={x.alan || null} yerTutucu="Alan seçin" devreDisi={kapali} aramali degisti={(v) => yaz(i, { alan: v ?? "", ...(alanlar.find((a) => a.ad === v)?.tip === "evet" ? { op: "=" as KosulOp, deger: "EVET" } : {}) })} secenekler={secili(alanSecenekleri(alanlar), x.alan)} />
            <Secim deger={x.op} devreDisi={kapali} degisti={(v) => yaz(i, { op: (v ?? "=") as KosulOp })} secenekler={[...KOSUL_OPLARI]} />
            {degerli && (tip === "evet" ? <Secim deger={x.deger || null} devreDisi={kapali} degisti={(v) => yaz(i, { deger: v ?? "" })} secenekler={["EVET", "HAYIR"]} />
              : <MetinKutusu deger={x.deger} degisti={(v) => yaz(i, { deger: v })} alanlar={alanlar} kapali={kapali} yerTutucu={x.op === "şunlardan biri" ? "A; B; C" : tip === "tarih" ? "31.12.2026" : "Değer"} />)}
          </Satir>
        );
      })}
      <EkleDugmesi ad="Koşul ekle" kapali={kapali} ekle={() => degisti({ ...deger, satirlar: [...l, { alan: "", op: "=", deger: "" }] })} />
    </div>
  );
}
export const kosulOku = (v: unknown): Kosullar => (v && typeof v === "object" && Array.isArray((v as Kosullar).satirlar) ? v as Kosullar : { bagla: "ve", satirlar: [] });

function FormulGirdisi({ deger, degisti, alanlar, kapali, ornek }: { deger: FormulAlani[]; degisti: (v: FormulAlani[]) => void; alanlar: Alan[]; kapali: boolean; ornek: Oge | null }) {
  const yaz = (i: number, p: Partial<FormulAlani>) => degisti(deger.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div className="space-y-1.5">
      {deger.map((f, i) => {
        const onceki = [...alanlar, ...deger.slice(0, i).map((x): Alan => ({ ad: x.ad, etiket: x.ad, tip: x.tip as AlanTipi }))];
        let sonuc = "", hata = false;
        if (f.formul.trim()) try { const o = ornek ?? Object.fromEntries(onceki.map((a) => [a.ad, a.ornek ?? null])); sonuc = gosterDeger(formulHesapla(f.formul, o)) || "boş"; } catch (e) { sonuc = (e as Error).message; hata = true; }
        return (
          <Satir key={i} kapali={kapali} sil={() => degisti(deger.filter((_, j) => j !== i))}>
            <div className="flex gap-1"><Input value={f.ad} disabled={kapali} onChange={(e) => yaz(i, { ad: e.target.value.replace(/\s+/g, "_") })} placeholder="Alan adı" className="h-8 text-xs" /><Secim deger={f.tip} devreDisi={kapali} degisti={(v) => yaz(i, { tip: v ?? "sayi" })} secenekler={TIPLER} className="w-28" /></div>
            <MetinKutusu deger={f.formul} degisti={(v) => yaz(i, { formul: v })} alanlar={onceki} fonksiyonlar uzun kapali={kapali} className="font-mono" yerTutucu="{ucret} / 30 * {izinGunu}" />
            {sonuc && <p className={cn("text-[11px]", hata ? "text-rose-600" : "text-muted-foreground")}>{hata ? sonuc : `Örnek sonuç: ${sonuc}`}</p>}
          </Satir>
        );
      })}
      <EkleDugmesi ad="Yeni alan" kapali={kapali} ekle={() => degisti([...deger, { ad: "", tip: "sayi", formul: "" }])} />
    </div>
  );
}

interface GirdiProps { x: AyarAlani; tur: string; ayar: Record<string, unknown>; yaz: (ad: string, v: unknown) => void; alanlar: Alan[]; secenekler: AkisSecenekleri | null; kapali: boolean; akisId?: number | null; ornek?: Oge | null; /** Kayıt akışı yok (AI aracı): "kayıttaki" seçenekleri çıkmaz */ kayitsiz?: boolean }
/** Tek ayarın girdisi; akış adımı, AI aracı ve agent zamanı aynı girdileri kullanır. */
export function AyarGirdisi({ x, tur, ayar: a, yaz, alanlar, secenekler: s, kapali, akisId = null, ornek = null, kayitsiz }: GirdiProps): ReactNode {
  const { firmalar } = useCalisma(), ai = useAiDurum(x.tip === "agent" || x.tip === "model");
  const liste = (l: Array<{ id: number; ad: string }> | undefined, x: AyarAlani, bos = "Seçilmedi") => { const v = a[x.ad] ? String(a[x.ad]) : null; return <Secim deger={v} bos={bos} devreDisi={kapali} degisti={(y) => yaz(x.ad, y === null ? null : Number(y))} secenekler={secili((l ?? []).map((y) => ({ deger: String(y.id), etiket: y.ad })), v ?? "").map((y) => (y.etiket.endsWith("(bu adıma gelmiyor)") ? { ...y, etiket: `#${y.deger} (erişiminiz yok ya da silinmiş)` } : y))} />; };
    const v = a[x.ad] ?? x.varsayilan, metin = v === null || v === undefined ? "" : String(v);
    switch (x.tip) {
      case "metin": case "uzun":
        if (tur === "bordroKalemi" && x.ad === "kalem") return <Secim deger={metin || null} yerTutucu="Kalem seçin" aramali devreDisi={kapali} degisti={(y) => yaz(x.ad, y ?? "")} secenekler={[...new Set([...(s?.kalemler ?? []), ...(metin ? [metin] : [])])]} />;
        return tur === "belgeKontrol" ? <Input value={metin} disabled={kapali} onChange={(e) => yaz(x.ad, e.target.value)} className="h-8 text-xs" /> : <MetinKutusu deger={metin} degisti={(y) => yaz(x.ad, y)} alanlar={alanlar} uzun={x.tip === "uzun"} kapali={kapali} />;
      case "baglanti": { const l = (s?.baglantilar ?? []).filter((y) => (x.baglantiTuru === "mcp" ? mcpMi(y.tur) : y.tur === x.baglantiTuru)); if (!islemIzni("baglanti.kullan")) return <p className="text-[11px] text-muted-foreground">Dış bağlantıları kullanma izniniz yok; yöneticinize başvurun.</p>; return !l.length && !metin ? <p className="rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">Açık bağlantı yok. AI &gt; Bağlantılar'dan ekleyin.</p> : <>{liste(l, x, l.length === 1 ? l[0]!.ad : "Seçilmedi")}{l.length > 1 && !metin && <p className="text-[11px] text-amber-800 dark:text-amber-300">Birden çok bağlantı var; seçilmezse adım hata verir.</p>}</>; }
      case "baglantiAraci": { const b = (s?.baglantilar ?? []).filter((y) => (a.baglantiId ? y.id === Number(a.baglantiId) : mcpMi(y.tur))), l = b.length === 1 ? b[0]!.araclar : [], t = l.find((y) => y.ad === metin); return <><Secim deger={metin || null} yerTutucu={b.length > 1 ? "Önce bağlantıyı seçin" : "Araç seçin"} aramali devreDisi={kapali || b.length > 1} degisti={(y) => yaz(x.ad, y ?? "")} secenekler={secili(l.map((y) => ({ deger: y.ad, etiket: y.baslik })), metin)} />{t && <div className="space-y-0.5 text-[11px] text-muted-foreground">{t.aciklama && <p className="line-clamp-4">{t.aciklama}</p>}<p>{t.girdiler.length ? <>Girdileri: {t.girdiler.map((y) => `${y.ad}${y.zorunlu ? " (zorunlu)" : ""}`).join(", ")}</> : "Bu araç girdi istemez."}</p></div>}</>; }
      case "sohbet": { const l = (s?.baglantilar ?? []).filter((y) => y.tur === "telegram" && (!a.baglantiId || y.id === Number(a.baglantiId))).flatMap((y) => y.sohbetler); return <Secim deger={metin || null} bos="Kayıttaki sohbet ya da tek sohbet" devreDisi={kapali} degisti={(y) => yaz(x.ad, y ?? "")} secenekler={secili(l.map((y) => ({ deger: y.id, etiket: y.ad })), metin)} />; }
      case "sayi": return <Input type="number" value={metin} disabled={kapali} onChange={(e) => yaz(x.ad, e.target.value === "" ? "" : Number(e.target.value))} className="h-8 w-28 text-xs" />;
      case "saat": return <Input type="time" value={metin} disabled={kapali} onChange={(e) => yaz(x.ad, e.target.value)} className="h-8 w-28 text-xs" />;
      case "secim": return <Secim deger={metin === "" ? "_" : metin} devreDisi={kapali} degisti={(y) => yaz(x.ad, y === "_" || y === null ? "" : y)} secenekler={(x.secenekler ?? []).map((y) => ({ deger: y.kod || "_", etiket: y.ad }))} />;
      case "firma": return <Secim deger={kayitsiz && metin === "kayit" ? "tumu" : metin} devreDisi={kapali} degisti={(y) => yaz(x.ad, y ?? "kayit")} secenekler={[...(kayitsiz ? [] : [{ deger: "kayit", etiket: "Kayıttaki firma" }]), { deger: "tumu", etiket: "Bütün firmalar" }, ...firmalar.map((f) => ({ deger: String(f.id), etiket: f.unvan }))]} />;
      case "donem": { const sabit = !["bu", "gecen", "kayit"].includes(metin); return <div className="flex gap-1"><Secim deger={sabit ? "sabit" : metin} devreDisi={kapali} degisti={(y) => yaz(x.ad, y === "sabit" ? new Date().toISOString().slice(0, 7) : y)} secenekler={[{ deger: "bu", etiket: "Bu ay" }, { deger: "gecen", etiket: "Geçen ay" }, ...(kayitsiz ? [] : [{ deger: "kayit", etiket: "Kayıttaki dönem" }]), { deger: "sabit", etiket: "Belirli bir ay" }]} />{sabit && <Input type="month" value={metin} disabled={kapali} onChange={(e) => yaz(x.ad, e.target.value)} className="h-8 w-36 text-xs" />}</div>; }
      case "olay": { const o = OLAYLAR.find((y) => y.kod === metin); return <><Secim deger={metin || null} yerTutucu="Olay seçin" devreDisi={kapali} degisti={(y) => yaz(x.ad, y)} secenekler={OLAYLAR.map((y) => ({ deger: y.kod, etiket: `${MODULLER[y.modul]}: ${y.ad}` }))} />{o && <p className="text-[11px] text-muted-foreground">{o.aciklama}.</p>}</>; }
      case "konu": return <Secim deger={metin || null} yerTutucu="Tarih seçin" devreDisi={kapali} degisti={(y) => yaz(x.ad, y)} secenekler={TARIH_KONULARI.map((y) => ({ deger: y.kod, etiket: `${MODULLER[y.modul]}: ${y.ad}` }))} />;
      case "gunler": { const g = new Set((Array.isArray(v) ? v : []).map(Number)); return <div className="flex flex-wrap gap-1">{GUNLER.map((ad, i) => <button key={ad} type="button" disabled={kapali} aria-pressed={g.has(i + 1)} onClick={() => { const y = new Set(g); if (!y.delete(i + 1)) y.add(i + 1); yaz(x.ad, [...y].sort()); }} className={cn("rounded-md border px-2 py-1 text-xs", g.has(i + 1) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>{ad}</button>)}</div>; }
      case "kosullar": return <KosulGirdisi deger={kosulOku(v)} degisti={(y) => yaz(x.ad, y)} alanlar={alanlar} kapali={kapali} />;
      case "dallar": { const l = (Array.isArray(v) ? v : []) as DalAyari[]; return <div className="space-y-2">{l.map((d, i) => <Satir key={i} kapali={kapali} sil={() => yaz(x.ad, l.filter((_, j) => j !== i))}><Input value={d.ad} disabled={kapali} placeholder={`Dal ${i + 1}`} onChange={(e) => yaz(x.ad, l.map((y, j) => (j === i ? { ...y, ad: e.target.value } : y)))} className="h-8 text-xs font-medium" /><KosulGirdisi deger={kosulOku(d.kosullar)} kapali={kapali} alanlar={alanlar} degisti={(k) => yaz(x.ad, l.map((y, j) => (j === i ? { ...y, kosullar: k } : y)))} /></Satir>)}<EkleDugmesi ad="Dal ekle" kapali={kapali} ekle={() => yaz(x.ad, [...l, { ad: `Dal ${l.length + 1}`, kosullar: { bagla: "ve", satirlar: [{ alan: "", op: "=", deger: "" }] } }])} /></div>; }
      case "alan": return <Secim deger={metin || null} bos={x.zorunlu ? undefined : "Seçilmedi"} yerTutucu="Alan seçin" aramali devreDisi={kapali} degisti={(y) => yaz(x.ad, y ?? "")} secenekler={secili(alanSecenekleri(alanlar, x.alanTipi), metin)} />;
      case "alanListe": { const l = (Array.isArray(v) ? v : []) as string[]; return <div className="space-y-1">{l.length > 0 && <div className="flex flex-wrap gap-1">{l.map((y) => <button key={y} type="button" disabled={kapali} title="Çıkar" onClick={() => yaz(x.ad, l.filter((z) => z !== y))} className="rounded-full border bg-muted/40 px-2 py-0.5 text-[11px] hover:line-through">{alanlar.find((z) => z.ad === y)?.etiket ?? y}</button>)}</div>}{!kapali && <Secim deger={null} yerTutucu="Alan ekle" aramali degisti={(y) => y && yaz(x.ad, [...l, y])} secenekler={alanSecenekleri(alanlar).filter((y) => !l.includes(y.deger))} />}</div>; }
      case "formuller": return <FormulGirdisi deger={(Array.isArray(v) ? v : []) as FormulAlani[]} degisti={(y) => yaz(x.ad, y)} alanlar={alanlar} kapali={kapali} ornek={ornek} />;
      case "toplamlar": { const l = (Array.isArray(v) ? v : []) as Toplam[], yaz1 = (i: number, p: Partial<Toplam>) => yaz(x.ad, l.map((y, j) => (j === i ? { ...y, ...p } : y))); return <div className="space-y-1.5">{l.map((y, i) => <Satir key={i} kapali={kapali} sil={() => yaz(x.ad, l.filter((_, j) => j !== i))}><Secim deger={y.islem} devreDisi={kapali} degisti={(z) => yaz1(i, { islem: z as Toplam["islem"] })} secenekler={[{ deger: "toplam", etiket: "Toplam" }, { deger: "ortalama", etiket: "Ortalama" }, { deger: "enAz", etiket: "En az" }, { deger: "enCok", etiket: "En çok" }, { deger: "dolu", etiket: "Dolu kayıt sayısı" }]} /><Secim deger={y.alan || null} yerTutucu="Alan seçin" aramali devreDisi={kapali} degisti={(z) => yaz1(i, { alan: z ?? "" })} secenekler={secili(alanSecenekleri(alanlar), y.alan)} /><Input value={y.ad} disabled={kapali} placeholder="Yeni alan adı" onChange={(e) => yaz1(i, { ad: e.target.value.replace(/\s+/g, "_") })} className="h-8 text-xs" /></Satir>)}<EkleDugmesi ad="Hesap ekle" kapali={kapali} ekle={() => yaz(x.ad, [...l, { alan: "", islem: "toplam", ad: `toplam${l.length ? l.length + 1 : ""}` }])} /></div>; }
      case "girdiler": { const l = (Array.isArray(v) ? v : []) as Girdi[], yaz1 = (i: number, p: Partial<Girdi>) => yaz(x.ad, l.map((y, j) => (j === i ? { ...y, ...p } : y))); return <div className="space-y-1.5">{l.map((y, i) => <Satir key={i} kapali={kapali} sil={() => yaz(x.ad, l.filter((_, j) => j !== i))}><Input value={y.etiket} disabled={kapali} placeholder="Soru (ekranda görünen)" onChange={(e) => yaz1(i, { etiket: e.target.value })} className="h-8 text-xs" /><div className="flex gap-1"><Input value={y.ad} disabled={kapali} placeholder="Alan adı" onChange={(e) => yaz1(i, { ad: e.target.value.replace(/\s+/g, "_") })} className="h-8 text-xs" /><Secim deger={y.tip} devreDisi={kapali} degisti={(z) => yaz1(i, { tip: z as AlanTipi })} secenekler={TIPLER} className="w-28" /></div><label className="flex items-center gap-2 text-xs"><Checkbox checked={y.zorunlu === true} disabled={kapali} onCheckedChange={(z) => yaz1(i, { zorunlu: z === true })} /> Boş bırakılamaz</label></Satir>)}{!kapali && x.ad === "girdiler" && !l.some((y) => y.ad === "personelId") && <Button type="button" size="sm" variant="outline" className="h-7 w-full text-xs" onClick={() => yaz(x.ad, [...l, { ad: "personelId", etiket: "Personel", tip: "sayi", zorunlu: true }])}><Plus className="size-3.5" /> Personel sor</Button>}<EkleDugmesi ad="Bilgi ekle" kapali={kapali} ekle={() => yaz(x.ad, [...l, { ad: `bilgi${l.length + 1}`, etiket: "", tip: "metin" }])} /></div>; }
      case "secenekler": { const l = (Array.isArray(v) ? v : []) as string[]; return <div className="space-y-1">{l.map((y, i) => <div key={i} className="flex gap-1"><Input value={y} disabled={kapali} onChange={(e) => yaz(x.ad, l.map((z, j) => (j === i ? e.target.value : z)))} className="h-8 text-xs" />{!kapali && l.length > 1 && <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Seçeneği sil" onClick={() => yaz(x.ad, l.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>}</div>)}<EkleDugmesi ad="Seçenek ekle" kapali={kapali || l.length >= 10} ekle={() => yaz(x.ad, [...l, ""])} /></div>; }
      case "akis": return liste(s?.akislar.filter((y) => y.id !== akisId && (tur !== "altAkis" || y.tetik === "elle")), x, tur === "hata" ? "Herhangi biri" : "Seçilmedi");
      case "sablon": return liste(s?.sablonlar, x);
      case "calismaAlani": return liste(s?.calismaAlanlari, x, "Kişisel alan");
      case "kanal": return liste(s?.kanallar, x);
      case "sorgu": return liste(s?.sorgular, x);
      case "kullanici": return liste(s?.kullanicilar.filter((y) => x.ad === "gorevli" || y.onaylar), x, x.ad === "gorevli" ? "Onaylayan ya da akışın sahibi" : "Onay yetkisi olan herkes");
      case "agent": return ai.durum ? liste(ai.durum.agentlar, x) : <p className="text-xs text-muted-foreground">{ai.hata || "Yükleniyor…"}</p>;
      case "model": return <Secim deger={metin || null} bos="Akış sahibinin ilk modeli" devreDisi={kapali} degisti={(y) => yaz(x.ad, y)} secenekler={[...(ai.durum?.modeller ?? []).map((m) => ({ deger: m.id, etiket: `${m.ad} · ${m.servis}` })), ...(metin && !ai.durum?.modeller.some((m) => m.id === metin) ? [{ deger: metin, etiket: `${metin} (listenizde yok)` }] : [])]} />;
      default: return null;
    }
}

const AN_ALANLARI = new Set([...(dugumTanimi("zaman")?.alanlar ?? []).map((x) => x.ad), "bugun", "donem"]);

interface Props { dugum: AkisDugum; alanlar: Alan[]; secenekler: AkisSecenekleri | null; akisId: number | null; firmaId: number | null; kapali: boolean; ornek: Oge | null; guncelle: (f: (d: AkisDugumVerisi) => AkisDugumVerisi) => void }

export function AyarPaneli({ dugum: n, alanlar, secenekler: s, akisId, firmaId, kapali, ornek, guncelle }: Props) {
  const t = dugumTanimi(n.data.tur), a = n.data.ayar, [bakiyor, setBakiyor] = useState(false), [ornekler, setOrnekler] = useState<Record<string, string>>({});
  if (!t) return <p className="text-xs text-rose-600">Bu adım tanınmıyor ({n.data.tur}). Silip yenisini ekleyin.</p>;
  const yaz = (ad: string, v: unknown) => guncelle((d) => ({ ...d, ayar: { ...d.ayar, [ad]: v, ...((d.tur === "rapor" && ad === "rapor") || (d.tur === "sorgu" && ad === "sorguId") || (baglantiIslemi(d.tur)?.acik && ad !== "bulunanAlanlar" && ad !== "enCok" && !String(v ?? "").includes("{")) ? { bulunanAlanlar: undefined } : {}) } }));
  // "{dosyaAdi}" gibi önceki adımdan gelen değerler okurken belli değildir; kullanıcı bir örnek yazar
  const istenen = sutunlariBilinmez(n.data.tur) ? [...new Set(Object.entries(a).flatMap(([k, v]) => (typeof v === "string" && k !== "bulunanAlanlar" ? [...v.matchAll(/\{([\p{L}_][\p{L}\d_]*)(?::TL)?\}/gu)].map((m) => m[1]!) : [])))].filter((x) => !AN_ALANLARI.has(x)) : [];
  const ornekDeger = (x: string) => ornekler[x] ?? (ornek?.[x] === null || ornek?.[x] === undefined ? "" : String(ornek[x]));
  const alanlariGetir = async () => { setBakiyor(true); try { const l = await window.api["otomasyon:alanBul"]({ tur: n.data.tur, ayar: a, firmaId, ornek: Object.fromEntries(istenen.map((x) => [x, ornekDeger(x)])) }); yaz("bulunanAlanlar", l); toast.success(`${l.length} alan bulundu`); } catch (e) { toast.error(hataMesaji(e)); } finally { setBakiyor(false); } };
  const h: HataAyari = { deneme: 0, bekleDk: 5, sonra: "dur", ...n.data.hata }, hataYaz = (p: Partial<HataAyari>) => guncelle((d) => ({ ...d, hata: { ...h, ...p } }));
  const bulunan = Array.isArray(a.bulunanAlanlar) ? a.bulunanAlanlar as Alan[] : null;
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2"><SimgeKutusu tur={n.data.tur} buyuk /><div className="min-w-0"><div className="text-sm font-semibold">{t.ad}</div><p className="text-[11px] text-muted-foreground">{t.aciklama}.</p></div></div>
      {t.ayarlar.filter((x) => ayarGorunur(x, a, t.ayarlar)).map((x) => (x.tip === "evet"
        ? <div key={x.ad}><label className="flex items-center gap-2 text-xs"><Checkbox checked={(a[x.ad] ?? x.varsayilan) === true} disabled={kapali} onCheckedChange={(y) => yaz(x.ad, y === true)} /> {x.etiket}</label>{x.ipucu && <p className="mt-0.5 pl-6 text-[11px] text-muted-foreground">{x.ipucu}.</p>}</div>
        : <div key={x.ad} className="space-y-1"><Label className="text-xs">{x.etiket}{x.zorunlu && <span className="text-rose-600">*</span>}</Label><AyarGirdisi x={x} tur={n.data.tur} ayar={a} yaz={yaz} alanlar={alanlar} secenekler={s} akisId={akisId} kapali={kapali} ornek={ornek} />{x.ipucu && <p className="text-[11px] text-muted-foreground">{x.ipucu}.</p>}</div>))}
      {sutunlariBilinmez(n.data.tur) && (
        <div className="space-y-1 rounded-md border p-2 text-[11px]">
          <p className="text-muted-foreground">{bulunan ? `${bulunan.length} alan: ${bulunan.slice(0, 6).map((y) => y.etiket).join(", ")}${bulunan.length > 6 ? "…" : ""}` : "Sütunların sonraki adımlarda seçilebilmesi için bir kez okuyun."}</p>
          {!kapali && istenen.map((x) => <label key={x} className="block space-y-0.5"><span>Okurken kullanılacak örnek: {alanlar.find((y) => y.ad === x)?.etiket ?? x}</span><Input value={ornekDeger(x)} onChange={(e) => setOrnekler((l) => ({ ...l, [x]: e.target.value }))} className="h-7 text-xs" /></label>)}
          {!kapali && <Button type="button" size="sm" variant="outline" className="h-7 w-full text-xs" disabled={bakiyor || istenen.some((x) => !ornekDeger(x).trim())} onClick={() => void alanlariGetir()}>{bakiyor ? <Loader2 className="animate-spin" /> : <RefreshCw />} Alanları getir</Button>}
        </div>
      )}
      {t.onay === "daima" && <p className="rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">Bu adım her zaman onay ister. Onaylayan kişinin yetkisiyle yapılır.</p>}
      <details className="rounded-md border px-2 py-1.5 text-xs" open={Boolean(n.data.ad || n.data.kapali || n.data.not || (n.data.hata && (h.deneme > 0 || h.sonra !== "dur")))}>
        <summary className="cursor-pointer font-medium select-none">Ad, hata ve not</summary>
        <div className="mt-2 space-y-2">
          <div className="space-y-1"><Label className="text-xs">Kutudaki ad</Label><Input value={n.data.ad ?? ""} maxLength={80} disabled={kapali} placeholder={t.ad} onChange={(e) => guncelle((d) => ({ ...d, ad: e.target.value }))} className="h-8 text-xs" /></div>
          {t.grup !== "tetik" && t.kod !== "dur" && <>
            <div className="space-y-1"><Label className="text-xs">Hata olursa</Label><Secim deger={h.sonra} devreDisi={kapali} degisti={(v) => hataYaz({ sonra: v as HataAyari["sonra"] })} secenekler={[{ deger: "dur", etiket: "Akış dursun (sonra sürdürülebilir)" }, { deger: "devam", etiket: "O kaydı atla, devam et" }, { deger: "dal", etiket: "“Hata olursa” çıkışından git" }]} /></div>
            <div className="flex items-center gap-1.5">Önce <Input type="number" min={0} max={10} value={h.deneme} disabled={kapali} onChange={(e) => hataYaz({ deneme: Math.max(0, Math.min(10, Math.round(Number(e.target.value)) || 0)) })} className="h-7 w-14 text-xs" aria-label="Kaç kez yeniden denensin" /> kez dene, arada <Input type="number" min={1} max={1440} value={h.bekleDk} disabled={kapali} onChange={(e) => hataYaz({ bekleDk: Math.max(1, Math.min(1440, Math.round(Number(e.target.value)) || 1)) })} className="h-7 w-16 text-xs" aria-label="Kaç dakika beklensin" /> dk</div>
            <label className="flex items-center gap-2"><Checkbox checked={n.data.kapali === true} disabled={kapali} onCheckedChange={(v) => guncelle((d) => ({ ...d, kapali: v === true }))} /> Bu adımı atla (kapalı)</label>
          </>}
          <Textarea rows={2} value={n.data.not ?? ""} disabled={kapali} placeholder="Kendinize not" onChange={(e) => guncelle((d) => ({ ...d, not: e.target.value }))} className="text-xs" />
        </div>
      </details>
    </div>
  );
}

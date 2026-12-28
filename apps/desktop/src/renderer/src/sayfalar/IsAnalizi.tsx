/**
 * İş Analizi (yalnız web/sunucu sürümü): Süreç → Thread (ölçülebilir iş parçası) → Pipeline, ve rapor.
 * Organizasyondaki departman/birim/görev/görev maddesine bağlanır; göreve bağlı olmayan thread "gölge iş" sayılır.
 * Hesap sunucudadır; bu ekran personel/bordroya YAZMAZ.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import type { IsaAdimGirdi, IsaOtomasyon, IsaOzet, IsaRapor, IsaSinif, OrgAgac, OrgGorevTanimi } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "@/lib/alan-izin";
import { cn } from "@/lib/utils";
import { ExcelAktarimPaneli } from "./ExcelAktarimPaneli";
import { useSaltOkunur } from "../uygulama";

const SINIF: Record<IsaSinif, string> = { KD: "Katma değerli", IG: "İş gereği", KDS: "Katma değersiz" };
const OTO: Record<IsaOtomasyon, string> = { DUSUK: "Düşük", ORTA: "Orta", YUKSEK: "Yüksek" };
const secim = "h-8 rounded-md border border-input bg-background px-2 text-sm";
const sa = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const yuzde = (n: number | null) => (n === null ? "—" : `%${Math.round(n * 100)}`);
const trKucuk = (s: string) => s.toLocaleLowerCase("tr-TR");
function seciliBirimKumesi(birimler: Birimler, birimIdStr: string): Set<number> | null {
  if (!birimIdStr) return null;
  const id = Number(birimIdStr);
  return new Set([id, ...birimler.filter((b) => b.ust_id === id).map((b) => b.id)]);
}

export default function IsAnalizi() {
  const yazabilir = !useSaltOkunur() && islemIzni("isa.yaz");
  const silebilir = !useSaltOkunur() && islemIzni("isa.sil");
  const [ozet, setOzet] = useState<IsaOzet | null>(null);
  const [org, setOrg] = useState<OrgAgac | null>(null);
  const [silOnay, setSilOnay] = useState<{ baslik: string; aciklama: string; yap: () => Promise<void> } | null>(null);
  const silSor: SilSor = (baslik, aciklama, yap) => setSilOnay({ baslik, aciklama, yap });
  const yukle = useCallback(async () => {
    try { const [o, a] = await Promise.all([window.api["isa:ozet"](null), window.api["org:sema"](null)]); setOzet(o); setOrg(a); }
    catch (e) { toast.error(hataMesaji(e)); }
  }, []);
  useEffect(() => { void yukle(); }, [yukle]);
  const islem = async (is: () => Promise<unknown>, mesaj: string) => { try { await is(); toast.success(mesaj); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } };
  const birimler = org?.birimler ?? [], gorevler = org?.gorevler ?? [];
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div>
        <h1 className="text-lg font-semibold">İş Analizi</h1>
        <p className="text-xs text-muted-foreground">Grup geneli (tüm firmalar ortak) · Süreç → Thread → Pipeline. Önce Organizasyon'da departman, birim ve görevleri tanımlayın. Aylık saat = süre (dk) × hacim / 60.</p>
      </div>
      <Tabs defaultValue="surec" className="min-h-0 flex-1">
        <TabsList><TabsTrigger value="surec">Süreç ve thread</TabsTrigger><TabsTrigger value="pipeline">Pipeline</TabsTrigger><TabsTrigger value="rapor">Rapor</TabsTrigger><TabsTrigger value="excel">Excel aktarım</TabsTrigger></TabsList>
        <TabsContent value="surec" className="overflow-auto"><SurecThread ozet={ozet} birimler={birimler} gorevler={gorevler} yazabilir={yazabilir} silebilir={silebilir} islem={islem} silSor={silSor} /></TabsContent>
        <TabsContent value="pipeline" className="overflow-auto"><Pipeline ozet={ozet} birimler={birimler} yazabilir={yazabilir} silebilir={silebilir} islem={islem} silSor={silSor} /></TabsContent>
        <TabsContent value="excel" className="overflow-auto"><ExcelAktarimPaneli tur="isa" firmaId={null} yazabilir={yazabilir} bitti={() => void yukle()} /></TabsContent>
        <TabsContent value="rapor" className="overflow-auto"><Rapor ozet={ozet} birimler={birimler} gorevler={gorevler} /></TabsContent>
      </Tabs>
      <Onay
        acik={!!silOnay}
        kapat={() => setSilOnay(null)}
        baslik={silOnay?.baslik ?? ""}
        aciklama={silOnay?.aciklama ?? ""}
        onayMetni="Sil"
        onayla={() => silOnay?.yap()}
      />
    </div>
  );
}
type Islem = (is: () => Promise<unknown>, mesaj: string) => Promise<void>;
type SilSor = (baslik: string, aciklama: string, yap: () => Promise<void>) => void;
type Birimler = OrgAgac["birimler"]; type Gorevler = OrgAgac["gorevler"];

function SurecThread({ ozet, birimler, gorevler, yazabilir, silebilir, islem, silSor }: { ozet: IsaOzet | null; birimler: Birimler; gorevler: Gorevler; yazabilir: boolean; silebilir: boolean; islem: Islem; silSor: SilSor }) {
  const [filtreBirimId, setFiltreBirimId] = useState("");
  const [ara, setAra] = useState("");
  const [sf, setSf] = useState({ birimId: "", ad: "", grup: "" });
  const [tf, setTf] = useState<{ surecId: number; ad: string; gorevId: string; maddeId: string; aliciGorevId: string; ciktiBirimi: string; stdDk: string; aylikHacim: string; sinif: IsaSinif; otomasyon: IsaOtomasyon } | null>(null);
  const [maddeler, setMaddeler] = useState<{ id: number; kod: string; metin: string }[]>([]);
  useEffect(() => {
    setMaddeler([]);
    if (!tf?.gorevId) return;
    window.api["org:tanimListe"](Number(tf.gorevId)).then((l: OrgGorevTanimi[]) => {
      const t = l.find((x) => x.durum === "YURURLUKTE") ?? l.find((x) => x.durum === "ONAYLI") ?? l[0];
      setMaddeler((t?.maddeler ?? []).filter((m) => m.id).map((m) => ({ id: m.id!, kod: m.kod ?? "", metin: m.metin })));
    }).catch(() => undefined);
  }, [tf?.gorevId]);
  const surecler = useMemo(() => ozet?.surecler ?? [], [ozet]);
  const threadler = useMemo(() => ozet?.threadler ?? [], [ozet]);
  const gorevBirim = useMemo(() => new Map(gorevler.map((g) => [g.id, g.birim_id])), [gorevler]);
  const gorevAdi = (id: number | null) => gorevler.find((g) => g.id === id)?.kod ?? "";

  const gorunen = useMemo(() => {
    const kume = seciliBirimKumesi(birimler, filtreBirimId);
    const q = trKucuk(ara.trim());
    const sonuc: { surec: (typeof surecler)[number]; threadler: typeof threadler }[] = [];
    for (const s of surecler) {
      const sThreadler = threadler.filter((t) => t.surec_id === s.id);
      const birimUygun = !kume || kume.has(s.birim_id) || sThreadler.some((t) => {
        const gb = gorevBirim.get(t.gorev_id);
        return gb !== undefined && kume.has(gb);
      });
      if (!birimUygun) continue;
      if (!q) {
        sonuc.push({ surec: s, threadler: sThreadler });
        continue;
      }
      const surecEslesir = trKucuk(`${s.kod} ${s.ad} ${s.grup ?? ""}`).includes(q);
      if (surecEslesir) {
        sonuc.push({ surec: s, threadler: sThreadler });
      } else {
        const eslesen = sThreadler.filter((t) => trKucuk(`${t.kod} ${t.ad} ${gorevAdi(t.gorev_id)}`).includes(q));
        if (eslesen.length) sonuc.push({ surec: s, threadler: eslesen });
      }
    }
    return sonuc;
  }, [surecler, threadler, birimler, gorevBirim, filtreBirimId, ara]);
  const toplamThread = gorunen.reduce((n, x) => n + x.threadler.length, 0);

  return (
    <div className="max-w-5xl space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/20 p-2.5">
        <select className={secim} aria-label="Departman veya birim süzgeci" value={filtreBirimId} onChange={(e) => setFiltreBirimId(e.target.value)}>
          <option value="">Tüm departman/birimler</option>
          {birimler.map((b) => <option key={b.id} value={b.id}>{b.kod} — {b.ad}</option>)}
        </select>
        <Input className="h-8 w-56" placeholder="Süreç veya thread ara…" value={ara} onChange={(e) => setAra(e.target.value)} />
        {(filtreBirimId || ara.trim()) && (
          <Button size="sm" variant="ghost" onClick={() => { setFiltreBirimId(""); setAra(""); }}>Temizle</Button>
        )}
        <span className="flex-1" />
        <span className="text-xs text-muted-foreground tabular-nums">{gorunen.length} süreç · {toplamThread} thread</span>
      </div>
      {yazabilir && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
          <span className="text-xs font-medium text-muted-foreground">Yeni süreç:</span>
          <select className={secim} value={sf.birimId} onChange={(e) => setSf({ ...sf, birimId: e.target.value })}><option value="">Departman / birim…</option>{birimler.map((b) => <option key={b.id} value={b.id}>{b.kod} — {b.ad}</option>)}</select>
          <Input className="w-64" placeholder="Süreç adı" value={sf.ad} onChange={(e) => setSf({ ...sf, ad: e.target.value })} />
          <Input className="w-40" placeholder="Grup (isteğe bağlı)" value={sf.grup} onChange={(e) => setSf({ ...sf, grup: e.target.value })} />
          <Button size="sm" disabled={!sf.birimId || !sf.ad} onClick={() => void islem(() => window.api["isa:surecKaydet"]({ birimId: Number(sf.birimId), ad: sf.ad, grup: sf.grup || null }), "Süreç eklendi").then(() => setSf({ birimId: "", ad: "", grup: "" }))}><Plus className="size-3" /> Süreç</Button>
        </div>
      )}
      {tf && (
        <div className="grid gap-2 rounded-md border p-3 md:grid-cols-4">
          <div className="md:col-span-4 text-xs text-muted-foreground">{surecler.find((s) => s.id === tf.surecId)?.kod} altında yeni thread</div>
          <Input className="md:col-span-2" placeholder="Thread adı" value={tf.ad} onChange={(e) => setTf({ ...tf, ad: e.target.value })} />
          <select className={secim} value={tf.gorevId} onChange={(e) => setTf({ ...tf, gorevId: e.target.value, maddeId: "" })}><option value="">Yapan görev…</option>{gorevler.map((g) => <option key={g.id} value={g.id}>{g.kod} — {g.ad}</option>)}</select>
          <select className={secim} value={tf.maddeId} onChange={(e) => setTf({ ...tf, maddeId: e.target.value })}><option value="">Görev maddesi yok (gölge iş)</option>{maddeler.map((m) => <option key={m.id} value={m.id}>{m.kod} {m.metin.slice(0, 40)}</option>)}</select>
          <select className={secim} value={tf.aliciGorevId} onChange={(e) => setTf({ ...tf, aliciGorevId: e.target.value })}><option value="">Alıcı görev (ops.)</option>{gorevler.map((g) => <option key={g.id} value={g.id}>{g.kod}</option>)}</select>
          <Input placeholder="Çıktı birimi (Sipariş, Palet…)" value={tf.ciktiBirimi} onChange={(e) => setTf({ ...tf, ciktiBirimi: e.target.value })} />
          <Input placeholder="Süre dk/birim" inputMode="decimal" value={tf.stdDk} onChange={(e) => setTf({ ...tf, stdDk: e.target.value })} />
          <Input placeholder="Aylık hacim" inputMode="decimal" value={tf.aylikHacim} onChange={(e) => setTf({ ...tf, aylikHacim: e.target.value })} />
          <select className={secim} value={tf.sinif} onChange={(e) => setTf({ ...tf, sinif: e.target.value as IsaSinif })}>{Object.entries(SINIF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className={secim} value={tf.otomasyon} onChange={(e) => setTf({ ...tf, otomasyon: e.target.value as IsaOtomasyon })}>{Object.entries(OTO).map(([k, v]) => <option key={k} value={k}>Otomasyon: {v}</option>)}</select>
          <div className="flex gap-2 md:col-span-2">
            <Button size="sm" disabled={!tf.ad || !tf.gorevId || !tf.ciktiBirimi} onClick={() => void islem(() => window.api["isa:threadKaydet"]({
              surecId: tf.surecId, gorevId: Number(tf.gorevId), maddeId: tf.maddeId ? Number(tf.maddeId) : null, aliciGorevId: tf.aliciGorevId ? Number(tf.aliciGorevId) : null,
              ad: tf.ad, ciktiBirimi: tf.ciktiBirimi, stdDk: Number(tf.stdDk.replace(",", ".")) || 0, aylikHacim: Number(tf.aylikHacim.replace(",", ".")) || 0, sinif: tf.sinif, otomasyon: tf.otomasyon,
            }), "Thread eklendi").then(() => setTf(null))}>Kaydet</Button>
            <Button size="sm" variant="ghost" onClick={() => setTf(null)}>Vazgeç</Button>
          </div>
        </div>
      )}
      {surecler.length === 0 ? <p className="text-muted-foreground">Henüz süreç yok.</p>
        : gorunen.length === 0 ? <p className="text-muted-foreground">Seçili departman/birim veya aramada eşleşen süreç yok.</p>
        : gorunen.map(({ surec: s, threadler: sThreadler }) => (
        <div key={s.id} className="rounded-md border">
          <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
            <span className="rounded bg-primary/10 px-1.5 font-mono text-xs">{s.kod}</span><span className="font-medium">{s.ad}</span>
            {s.grup && <span className="text-xs text-muted-foreground">{s.grup}</span>}<span className="flex-1" />
            {yazabilir && <Button size="sm" variant="ghost" onClick={() => setTf({ surecId: s.id, ad: "", gorevId: "", maddeId: "", aliciGorevId: "", ciktiBirimi: "", stdDk: "", aylikHacim: "", sinif: "KD", otomasyon: "DUSUK" })}><Plus className="size-3" /> Thread</Button>}
            {silebilir && <Button size="icon" variant="ghost" title="Sil" onClick={() => silSor("Süreç silinsin mi?", `${s.kod} — ${s.ad} süreci kalıcı olarak silinecek. Bu işlem geri alınamaz.`, () => islem(() => window.api["isa:surecSil"](s.id), "Silindi"))}><Trash2 className="size-3" /></Button>}
          </div>
          {sThreadler.map((t) => (
            <div key={t.id} className="flex items-center gap-2 border-t px-3 py-1">
              <span className="font-mono text-xs text-muted-foreground">{t.kod}</span><span>{t.ad}</span>
              <span className="text-xs text-muted-foreground">{gorevAdi(t.gorev_id)}</span>
              <span className="flex-1" />
              {t.golge && <span className="rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">gölge iş</span>}
              <span className="text-xs">{SINIF[t.sinif]}</span><span className="w-20 text-right tabular-nums">{sa(t.saat)} sa/ay</span>
              {silebilir && <Button size="icon" variant="ghost" title="Sil" onClick={() => silSor("Thread silinsin mi?", `${t.kod} — ${t.ad} thread kaydı kalıcı olarak silinecek. Bu işlem geri alınamaz.`, () => islem(() => window.api["isa:threadSil"](t.id), "Silindi"))}><Trash2 className="size-3" /></Button>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Pipeline({ ozet, birimler, yazabilir, silebilir, islem, silSor }: { ozet: IsaOzet | null; birimler: Birimler; yazabilir: boolean; silebilir: boolean; islem: Islem; silSor: SilSor }) {
  const [ad, setAd] = useState(""); const [tetik, setTetik] = useState(""); const [cikti, setCikti] = useState("");
  const [duzen, setDuzen] = useState<{ id: number; adimlar: { etiket: string; threadId: string; birimId: string; bekleme: string }[] } | null>(null);
  const threadler = ozet?.threadler ?? [];
  return (
    <div className="max-w-5xl space-y-4 text-sm">
      {yazabilir && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
          <Input className="w-60" placeholder="Pipeline adı" value={ad} onChange={(e) => setAd(e.target.value)} />
          <Input className="w-56" placeholder="Başlangıç tetiği" value={tetik} onChange={(e) => setTetik(e.target.value)} />
          <Input className="w-56" placeholder="Bitiş çıktısı" value={cikti} onChange={(e) => setCikti(e.target.value)} />
          <Button size="sm" disabled={!ad} onClick={() => void islem(() => window.api["isa:pipelineKaydet"]({ firmaId: null, ad, baslangicTetigi: tetik || null, bitisCiktisi: cikti || null }), "Pipeline eklendi").then(() => { setAd(""); setTetik(""); setCikti(""); })}><Plus className="size-3" /> Pipeline</Button>
        </div>
      )}
      {(ozet?.pipelineler ?? []).map((p) => (
        <div key={p.id} className="rounded-md border">
          <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-1.5">
            <span className="rounded bg-primary/10 px-1.5 font-mono text-xs">{p.kod}</span><span className="font-medium">{p.ad}</span>
            <span className="text-xs text-muted-foreground">{p.hesap.adimSayisi} adım · {p.hesap.devirSayisi} devir · bekleme {sa(p.hesap.toplamBeklemeSaat)} sa</span><span className="flex-1" />
            {yazabilir && <Button size="sm" variant="outline" onClick={() => setDuzen({ id: p.id, adimlar: p.adimlar.map((x) => ({ etiket: x.etiket, threadId: x.thread_id ? String(x.thread_id) : "", birimId: x.birim_id ? String(x.birim_id) : "", bekleme: String(x.bekleme_saat) })) })}>Adımları düzenle</Button>}
            {silebilir && <Button size="icon" variant="ghost" title="Sil" onClick={() => silSor("Pipeline silinsin mi?", `${p.kod} — ${p.ad} pipeline akışı ve adımları kalıcı olarak silinecek. Bu işlem geri alınamaz.`, () => islem(() => window.api["isa:pipelineSil"](p.id), "Silindi"))}><Trash2 className="size-3" /></Button>}
          </div>
          {(p.baslangic_tetigi || p.bitis_ciktisi) && <div className="px-3 py-1 text-xs text-muted-foreground">{p.baslangic_tetigi} → {p.bitis_ciktisi}</div>}
          {p.adimlar.map((x, i) => (
            <div key={x.id} className="flex items-center gap-2 border-t px-3 py-1">
              <span className="w-6 text-xs text-muted-foreground">{x.sira}</span><span>{x.etiket}</span>
              <span className="text-xs text-muted-foreground">{birimler.find((b) => b.id === x.birim_id)?.kod ?? ""}</span><span className="flex-1" />
              {p.hesap.enUzunBeklemeler.some((b) => b.sira === Number(x.sira)) && Number(x.bekleme_saat) > 0 && <span className="text-[10px] text-amber-600">uzun bekleme</span>}
              {i > 0 && p.adimlar[i - 1]!.birim_id !== x.birim_id && x.birim_id && p.adimlar[i - 1]!.birim_id && <span className="rounded bg-muted px-1.5 text-[10px]">devir</span>}
              <span className="w-20 text-right tabular-nums">{sa(Number(x.bekleme_saat))} sa</span>
            </div>
          ))}
          {duzen?.id === p.id && (
            <div className="space-y-1 border-t p-3">
              {duzen.adimlar.map((x, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-5 text-xs text-muted-foreground">{i + 1}</span>
                  <Input className="flex-1" placeholder="Adım" value={x.etiket} onChange={(e) => setDuzen({ ...duzen, adimlar: duzen.adimlar.map((y, j) => (j === i ? { ...y, etiket: e.target.value } : y)) })} />
                  <select className={secim} value={x.birimId} onChange={(e) => setDuzen({ ...duzen, adimlar: duzen.adimlar.map((y, j) => (j === i ? { ...y, birimId: e.target.value } : y)) })}><option value="">Birim</option>{birimler.map((b) => <option key={b.id} value={b.id}>{b.kod}</option>)}</select>
                  <select className={secim} value={x.threadId} onChange={(e) => setDuzen({ ...duzen, adimlar: duzen.adimlar.map((y, j) => (j === i ? { ...y, threadId: e.target.value } : y)) })}><option value="">Thread (ops.)</option>{threadler.map((t) => <option key={t.id} value={t.id}>{t.kod}</option>)}</select>
                  <Input className="w-20" placeholder="Bekleme sa" inputMode="decimal" value={x.bekleme} onChange={(e) => setDuzen({ ...duzen, adimlar: duzen.adimlar.map((y, j) => (j === i ? { ...y, bekleme: e.target.value } : y)) })} />
                  <Button size="icon" variant="ghost" onClick={() => setDuzen({ ...duzen, adimlar: duzen.adimlar.filter((_, j) => j !== i) })}><Trash2 className="size-3" /></Button>
                </div>
              ))}
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setDuzen({ ...duzen, adimlar: [...duzen.adimlar, { etiket: "", threadId: "", birimId: "", bekleme: "0" }] })}><Plus className="size-3" /> Adım</Button>
                <Button size="sm" disabled={duzen.adimlar.some((x) => !x.etiket.trim())} onClick={() => {
                  const adimlar: IsaAdimGirdi[] = duzen.adimlar.map((x) => ({ etiket: x.etiket, threadId: x.threadId ? Number(x.threadId) : null, birimId: x.birimId ? Number(x.birimId) : null, beklemeSaat: Number(x.bekleme.replace(",", ".")) || 0 }));
                  void islem(() => window.api["isa:adimKaydet"](duzen.id, adimlar), "Adımlar kaydedildi").then(() => setDuzen(null));
                }}>Kaydet</Button>
                <Button size="sm" variant="ghost" onClick={() => setDuzen(null)}>Vazgeç</Button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Rapor({ ozet, birimler, gorevler }: { ozet: IsaOzet | null; birimler: Birimler; gorevler: Gorevler }) {
  const [birimId, setBirimId] = useState(""); const [surecId, setSurecId] = useState(""); const [kapasite, setKapasite] = useState("150");
  const [r, setR] = useState<IsaRapor | null>(null);
  const yukle = useCallback(async () => {
    try { setR(await window.api["isa:rapor"](null, { birimId: birimId ? Number(birimId) : null, surecId: surecId ? Number(surecId) : null, kapasite: Number(kapasite) || 150 })); }
    catch (e) { toast.error(hataMesaji(e)); }
  }, [birimId, surecId, kapasite]);
  useEffect(() => { void yukle(); }, [yukle, ozet]);
  const kart = (baslik: string, deger: string, not?: string) => <div className="rounded-md border p-3"><div className="text-xs text-muted-foreground">{baslik}</div><div className="text-xl font-semibold tabular-nums">{deger}</div>{not && <div className="text-xs text-muted-foreground">{not}</div>}</div>;
  const adGorev = useMemo(() => new Map(gorevler.map((g) => [g.id, g.ad])), [gorevler]);
  const suzulenSurecler = useMemo(() => {
    const kume = seciliBirimKumesi(birimler, birimId);
    return (ozet?.surecler ?? []).filter((s) => !kume || kume.has(s.birim_id));
  }, [ozet, birimler, birimId]);
  return (
    <div className="max-w-5xl space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <select className={secim} value={birimId} onChange={(e) => { setBirimId(e.target.value); setSurecId(""); }}><option value="">Tüm departman/birimler</option>{birimler.map((b) => <option key={b.id} value={b.id}>{b.kod} — {b.ad}</option>)}</select>
        <select className={secim} value={surecId} onChange={(e) => setSurecId(e.target.value)}><option value="">Tüm süreçler</option>{suzulenSurecler.map((s) => <option key={s.id} value={s.id}>{s.kod} — {s.ad}</option>)}</select>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">Aylık kapasite (sa) <Input className="h-8 w-20" value={kapasite} onChange={(e) => setKapasite(e.target.value)} /></label>
      </div>
      {!r || r.ozet.thread === 0 ? <p className="text-muted-foreground">{birimId || surecId ? "Seçili süzgeçte thread yok." : "Rapor için thread girin."}</p> : <>
        <div className="grid gap-3 md:grid-cols-4">
          {kart("Thread", String(r.ozet.thread))}{kart("Aylık saat", sa(r.ozet.saat), `${sa(r.ozet.fte)} FTE`)}
          {kart("Gölge iş", `${r.ozet.golgeSayi}`, `${sa(r.ozet.golgeSaat)} sa/ay`)}{kart("Katma değersiz", yuzde(r.ozet.kdsPay), `${sa(r.ozet.kdsSaat)} sa/ay`)}
          {kart("Yüksek otomasyon potansiyeli", yuzde(r.ozet.yuksekOtomasyonPay), `${sa(r.ozet.yuksekOtomasyonSaat)} sa/ay`)}
        </div>
        <section>
          <h2 className="mb-1 font-medium">Görev doluluğu</h2>
          <p className="mb-1 text-xs text-muted-foreground">Doluluk = aylık saat / (kişi × kapasite). Kişi sayısı, Personel kartında göreve bağlı aktif personelden gelir; bağ yoksa hesaplanamaz.</p>
          <table className="w-full"><thead><tr className="text-left text-xs uppercase text-muted-foreground"><th>Görev</th><th className="text-right">Kişi</th><th className="text-right">Thread</th><th className="text-right">Saat</th><th className="text-right">FTE</th><th className="text-right">Doluluk</th></tr></thead>
            <tbody>{r.gorevler.map((g) => <tr key={g.id} className={cn("border-t", g.doluluk !== null && g.doluluk > 1 && "text-red-600")}><td className="py-1"><span className="font-mono text-xs">{g.kod}</span> {g.ad}</td><td className="text-right">{g.kisi}</td><td className="text-right">{g.thread}</td><td className="text-right tabular-nums">{sa(g.saat)}</td><td className="text-right tabular-nums">{sa(g.fte)}</td><td className="text-right tabular-nums">{yuzde(g.doluluk)}</td></tr>)}</tbody></table>
        </section>
        <section>
          <h2 className="mb-1 font-medium">Gölge iş (göreve bağlı olmayan thread)</h2>
          {r.golge.length === 0 ? <p className="text-muted-foreground">Yok.</p> : <ul>{r.golge.map((g) => <li key={g.id} className="flex gap-2 border-t py-1"><span className="font-mono text-xs">{g.kod}</span><span className="flex-1">{g.ad}</span><span className="text-xs text-muted-foreground">{adGorev.get(gorevler.find((x) => x.ad === g.gorev)?.id ?? -1) ?? g.gorev}</span><span className="w-20 text-right tabular-nums">{sa(g.saat)} sa</span></li>)}</ul>}
        </section>
      </>}
    </div>
  );
}

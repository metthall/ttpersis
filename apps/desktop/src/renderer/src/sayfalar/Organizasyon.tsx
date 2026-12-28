/**
 * Organizasyon (yalnız web/sunucu sürümü): Departman → Birim → Görev → Görev tanımı, kod sözlüğü ve veri kontrolleri.
 * Çalışma lokasyonu (mağaza/depo) ayrı eksendir; burada yönetilmez. Bu ekran personel kartına YAZMAZ.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { OrgAgac, OrgBirim, OrgGorev, OrgGorevTanimi, OrgKontrol, OrgPrimRolu, OrgSeviye, OrgTanimGirdi } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "@/lib/alan-izin";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../uygulama";
import { ExcelAktarimPaneli } from "./ExcelAktarimPaneli";

const SEVIYELER: [OrgSeviye, string][] = [
  ["UST_YONETIM", "1 — Üst Yönetim"],
  ["MUDUR", "2 — Müdür / Bölge Müdürü"],
  ["YONETICI", "3 — Yönetici / Mağaza Müdürü"],
  ["SEF_SORUMLU", "4 — Müdür Yrd. / Şef / Sorumlu"],
  ["KIDEMLI_UZMAN", "5 — Kıdemli Uzman / Profesyonel"],
  ["UZMAN", "6 — Uzman"],
  ["UZMAN_YRD", "7 — Uzman Yardımcısı"],
  ["OPERASYON", "8 — Operasyon / Saha"],
  ["DESTEK", "9 — Destek"],
  ["OZEL", "10 — Özel Grup"],
];
const SEVIYE_ETIKET: Record<OrgSeviye, string> = Object.fromEntries(SEVIYELER) as Record<OrgSeviye, string>;
const PRIM_ROLLERI: [OrgPrimRolu, string][] = [
  ["SATIS", "Satış"],
  ["MUDUR", "Mağaza müdürü"],
  ["KASA", "Kasa"],
  ["DEPO", "Depo"],
  ["BOLGE", "Bölge müdürü"],
  ["DIGER", "Prim almayan"],
];
const PRIM_ROL_ETIKET: Record<OrgPrimRolu, string> = Object.fromEntries(PRIM_ROLLERI) as Record<OrgPrimRolu, string>;
const DURUM_RENK: Record<string, string> = {
  TASLAK: "bg-muted text-muted-foreground", ONAYLI: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  YURURLUKTE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300", ARSIV: "bg-muted text-muted-foreground line-through",
};
const secimSinifi = "h-8 rounded-md border border-input bg-background px-2 text-sm";

export const KOD_SOZLUGU: [string, string, string][] = [
  ["Departman", "D-<2-4 harf>", "D-LD"], ["Birim", "D-<departman>-<2-4 harf>", "D-LD-TT"], ["Görev", "<departman>-<2-4 harf>", "LD-MK"],
  ["Görev maddesi", "G-<görev>-NN", "G-LD-MK-01"], ["Görev tanımı sürümü", "GT-<görev>/v<n>", "GT-LD-MK/v1"],
  ["Belge kodu", "İK-GT-NNN", "İK-GT-001"], ["SGK meslek kodu", "NNNN.NN", "5223.03"],
];

export default function Organizasyon() {
  const saltOkunur = useSaltOkunur();
  const yazabilir = !saltOkunur && islemIzni("org.yaz");
  const onaylayabilir = !saltOkunur && islemIzni("org.onayla");
  const silebilir = !saltOkunur && islemIzni("org.sil");
  const esleyebilir = yazabilir && islemIzni("personel.yaz");
  const [agac, setAgac] = useState<OrgAgac | null>(null);
  const [kontrol, setKontrol] = useState<OrgKontrol | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [silOnay, setSilOnay] = useState<{ baslik: string; aciklama: string; yap: () => Promise<void> } | null>(null);
  const silSor: SilSor = (baslik, aciklama, yap) => setSilOnay({ baslik, aciklama, yap });

  const yukle = useCallback(async () => {
    setYukleniyor(true);
    try {
      const [a, k] = await Promise.all([window.api["org:sema"](null), window.api["org:kontrol"](null)]);
      setAgac(a); setKontrol(k);
    } catch (e) { toast.error(hataMesaji(e)); } finally { setYukleniyor(false); }
  }, []);
  useEffect(() => { void yukle(); }, [yukle]);

  const islem = async (is: () => Promise<unknown>, mesaj: string) => {
    try { await is(); toast.success(mesaj); await yukle(); } catch (e) { toast.error(hataMesaji(e)); }
  };

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div>
        <h1 className="text-lg font-semibold">Organizasyon</h1>
        <p className="text-xs text-muted-foreground">Grup geneli (tüm firmalar ortak) · Departman → Birim → Görev → Görev tanımı. Kod bir kez verilir, değişmez. Çalışma lokasyonu (mağaza/depo) ayrı eksendir.</p>
      </div>
      <Tabs defaultValue="sema" className="min-h-0 flex-1">
        <TabsList>
          <TabsTrigger value="sema">Şema</TabsTrigger>
          <TabsTrigger value="tanim">Görev tanımı</TabsTrigger>
          <TabsTrigger value="kontrol">Kontroller{kontrol && (kontrol.eslesme.length || kontrol.tanimsizGorevler.length) ? " •" : ""}</TabsTrigger>
          <TabsTrigger value="excel">Excel aktarım</TabsTrigger>
          <TabsTrigger value="kod">Kod sözlüğü</TabsTrigger>
        </TabsList>
        <TabsContent value="sema" className="overflow-auto">
          <Sema agac={agac} yukleniyor={yukleniyor} yazabilir={yazabilir} silebilir={silebilir} islem={islem} silSor={silSor} />
        </TabsContent>
        <TabsContent value="tanim" className="overflow-auto">
          <TanimEkrani agac={agac} yazabilir={yazabilir} onaylayabilir={onaylayabilir} islem={islem} />
        </TabsContent>
        <TabsContent value="kontrol" className="overflow-auto"><Kontroller kontrol={kontrol} agac={agac} esleyebilir={esleyebilir} islem={islem} /></TabsContent>
        <TabsContent value="excel" className="overflow-auto"><ExcelAktarimPaneli tur="org" firmaId={null} yazabilir={yazabilir} bitti={() => void yukle()} /></TabsContent>
        <TabsContent value="kod" className="overflow-auto">
          <table className="w-full max-w-2xl text-sm">
            <thead><tr className="text-left text-xs uppercase text-muted-foreground"><th className="py-1">Varlık</th><th>Biçim</th><th>Örnek</th></tr></thead>
            <tbody>{KOD_SOZLUGU.map(([a, b, c]) => <tr key={a} className="border-t"><td className="py-1">{a}</td><td className="font-mono text-xs">{b}</td><td className="font-mono text-xs">{c}</td></tr>)}</tbody>
          </table>
          <p className="mt-3 max-w-2xl text-xs text-muted-foreground">Verilen kod değişmez; kayıt silinse de sıra numarası yeniden kullanılmaz. SGK meslek kodu görevin bir özelliğidir (resmî liste yüklenince doğrulanır — AÇIK); iç görev kodu ayrıca kalır.</p>
        </TabsContent>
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

function Sema({ agac, yukleniyor, yazabilir, silebilir, islem, silSor }: { agac: OrgAgac | null; yukleniyor: boolean; yazabilir: boolean; silebilir: boolean; islem: Islem; silSor: SilSor }) {
  const [form, setForm] = useState<{ tur: "birim" | "gorev"; ust?: OrgBirim; duzen?: OrgGorev; birimDuzen?: OrgBirim } | null>(null);
  const [kisaltma, setKisaltma] = useState(""); const [ad, setAd] = useState(""); const [sgk, setSgk] = useState(""); const [seviye, setSeviye] = useState(""); const [primRolu, setPrimRolu] = useState("");
  const departmanlar = useMemo(() => (agac?.birimler ?? []).filter((b) => b.tip === "DEPARTMAN"), [agac]);
  const altlar = (id: number) => (agac?.birimler ?? []).filter((b) => b.ust_id === id);
  const gorevler = (id: number) => (agac?.gorevler ?? []).filter((g) => g.birim_id === id);
  const temizle = () => { setForm(null); setKisaltma(""); setAd(""); setSgk(""); setSeviye(""); setPrimRolu(""); };

  const gorevDuzenle = (g: OrgGorev) => {
    setForm({ tur: "gorev", duzen: g });
    setKisaltma(g.kisaltma);
    setAd(g.ad);
    setSgk(g.sgk_meslek_kodu ?? "");
    setSeviye(g.seviye ?? "");
    setPrimRolu(g.prim_rolu ?? "");
  };

  const birimDuzenle = (b: OrgBirim) => {
    setForm({ tur: "birim", birimDuzen: b });
    setKisaltma(b.kisaltma);
    setAd(b.ad);
  };

  const kaydet = () => {
    if (!form) return;
    if (form.birimDuzen) {
      const b = form.birimDuzen;
      // Sunucu güncellemede tüm alanları yazar: değişmeyenleri olduğu gibi geri gönder.
      void islem(
        () => window.api["org:birimKaydet"]({
          firmaId: b.firma_id, ustId: b.ust_id, kisaltma: b.kisaltma, ad,
          maliyetMerkeziKodu: b.maliyet_merkezi_kodu, aciklama: b.aciklama, amirGorevId: b.amir_gorev_id, aktif: !!b.aktif,
        }, b.id),
        b.tip === "DEPARTMAN" ? "Departman güncellendi" : "Birim güncellendi",
      ).then(temizle);
    } else if (form.tur === "birim") {
      void islem(() => window.api["org:birimKaydet"]({ firmaId: null, ustId: form.ust?.id ?? null, kisaltma, ad }), "Kaydedildi").then(temizle);
    } else if (form.duzen) {
      const g = form.duzen;
      void islem(
        () => window.api["org:gorevKaydet"]({
          birimId: g.birim_id, kisaltma: g.kisaltma, ad,
          bagliGorevId: g.bagli_gorev_id, gorevAilesi: g.gorev_ailesi,
          sgkMeslekKodu: sgk || null, sgkYeterli: g.sgk_yeterli == null ? null : !!g.sgk_yeterli, sgkNotu: g.sgk_notu,
          seviye: (seviye || null) as OrgGorev["seviye"],
          primRolu: (primRolu || null) as OrgPrimRolu | null,
          aktif: !!g.aktif,
        }, g.id),
        "Görev güncellendi",
      ).then(temizle);
    } else {
      void islem(() => window.api["org:gorevKaydet"]({
        birimId: form.ust!.id, kisaltma, ad, sgkMeslekKodu: sgk || null,
        seviye: (seviye || null) as OrgGorev["seviye"],
        primRolu: (primRolu || null) as OrgPrimRolu | null,
      }), "Kaydedildi").then(temizle);
    }
  };
  const BirimSatiri = ({ b, girinti }: { b: OrgBirim; girinti: number }) => (
    <div>
      <div className={cn("flex items-center gap-2 border-t py-1.5 text-sm", !b.aktif && "opacity-50")} style={{ paddingLeft: girinti * 20 }}>
        <span className="rounded bg-primary/10 px-1.5 font-mono text-xs">{b.kod}</span><span className="font-medium">{b.ad}</span>
        <span className="text-xs text-muted-foreground">{b.tip === "DEPARTMAN" ? "Departman" : "Birim"}</span>
        <span className="flex-1" />
        {yazabilir && <Button size="icon" variant="ghost" title={b.tip === "DEPARTMAN" ? "Departman adını düzenle" : "Birim adını düzenle"} onClick={() => birimDuzenle(b)}><Pencil className="size-3" /></Button>}
        {yazabilir && b.tip === "DEPARTMAN" && <Button size="sm" variant="ghost" onClick={() => setForm({ tur: "birim", ust: b })}><Plus className="size-3" /> Birim</Button>}
        {yazabilir && <Button size="sm" variant="ghost" onClick={() => setForm({ tur: "gorev", ust: b })}><Plus className="size-3" /> Görev</Button>}
        {silebilir && <Button size="icon" variant="ghost" title="Sil" onClick={() => silSor(b.tip === "DEPARTMAN" ? "Departman silinsin mi?" : "Birim silinsin mi?", `${b.kod} — ${b.ad} kaydı kalıcı olarak silinecek. Bu işlem geri alınamaz.`, () => islem(() => window.api["org:birimSil"](b.id), "Silindi"))}><Trash2 className="size-3" /></Button>}
      </div>
      {gorevler(b.id).map((g) => (
        <div key={g.id} className={cn("flex items-center gap-2 border-t py-1 text-sm", !g.aktif && "opacity-50")} style={{ paddingLeft: (girinti + 1) * 20 }}>
          <span className="rounded bg-muted px-1.5 font-mono text-xs">{g.kod}</span><span>{g.ad}</span>
          {g.seviye && <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-secondary-foreground">{SEVIYE_ETIKET[g.seviye] ?? g.seviye}</span>}
          {g.prim_rolu && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">Prim: {PRIM_ROL_ETIKET[g.prim_rolu] ?? g.prim_rolu}</span>}
          {g.sgk_meslek_kodu && <span className="font-mono text-xs text-muted-foreground">SGK {g.sgk_meslek_kodu}</span>}
          <span className="text-xs text-muted-foreground">{g.personel_sayisi} personel</span>
          {g.yururluk_surum ? <span className="text-xs text-emerald-600">tanım v{g.yururluk_surum}</span> : <span className="text-xs text-amber-600">tanım yok</span>}
          <span className="flex-1" />
          {yazabilir && <Button size="icon" variant="ghost" title="Görevi düzenle" onClick={() => gorevDuzenle(g)}><Pencil className="size-3" /></Button>}
          {silebilir && <Button size="icon" variant="ghost" title="Sil" onClick={() => silSor("Görev silinsin mi?", `${g.kod} — ${g.ad} görevi kalıcı olarak silinecek. Bu işlem geri alınamaz.`, () => islem(() => window.api["org:gorevSil"](g.id), "Silindi"))}><Trash2 className="size-3" /></Button>}
        </div>
      ))}
      {altlar(b.id).map((a) => <BirimSatiri key={a.id} b={a} girinti={girinti + 1} />)}
    </div>
  );
  return (
    <div className="max-w-4xl space-y-3">
      {yazabilir && <Button size="sm" onClick={() => setForm({ tur: "birim" })}><Plus className="size-3" /> Departman</Button>}
      {form && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border p-3 text-sm">
          <div className="w-full text-xs text-muted-foreground">
            {form.birimDuzen ? `${form.birimDuzen.kod} ${form.birimDuzen.tip === "DEPARTMAN" ? "departmanını" : "birimini"} düzenle (kısaltma ve kod değişmez)` : form.duzen ? `${form.duzen.kod} görevini düzenle (kısaltma değişmez)` : form.tur === "gorev" ? `${form.ust!.kod} altında yeni görev` : form.ust ? `${form.ust.kod} altında yeni birim` : "Yeni departman"} — kod kısaltmadan üretilir
          </div>
          <Input className="w-24" placeholder="Kısaltma" value={kisaltma} disabled={!!form.duzen || !!form.birimDuzen} onChange={(e) => setKisaltma(e.target.value)} />
          <Input className="w-64" placeholder="Ad" value={ad} onChange={(e) => setAd(e.target.value)} />
          {form.tur === "gorev" && <>
            <Input className="w-28" placeholder="SGK 5223.03" value={sgk} onChange={(e) => setSgk(e.target.value)} />
            <select className={secimSinifi} value={seviye} onChange={(e) => setSeviye(e.target.value)}><option value="">Seviye</option>{SEVIYELER.map(([kod, etiket]) => <option key={kod} value={kod}>{etiket}</option>)}</select>
            <select className={secimSinifi} value={primRolu} onChange={(e) => setPrimRolu(e.target.value)}><option value="">Prim rolü (otomatik)</option>{PRIM_ROLLERI.map(([kod, etiket]) => <option key={kod} value={kod}>{etiket}</option>)}</select>
          </>}
          <Button size="sm" onClick={kaydet}>Kaydet</Button><Button size="sm" variant="ghost" onClick={temizle}>Vazgeç</Button>
        </div>
      )}
      {yukleniyor && !agac ? <p className="text-sm text-muted-foreground">Yükleniyor…</p>
        : departmanlar.length === 0 ? <p className="text-sm text-muted-foreground">Henüz departman yok. {yazabilir ? "“Departman” ile ilk kaydı açın." : ""}</p>
        : departmanlar.map((d) => <BirimSatiri key={d.id} b={d} girinti={0} />)}
    </div>
  );
}

function TanimEkrani({ agac, yazabilir, onaylayabilir, islem }: { agac: OrgAgac | null; yazabilir: boolean; onaylayabilir: boolean; islem: Islem }) {
  const [gorevId, setGorevId] = useState<number | null>(null);
  const [tanimlar, setTanimlar] = useState<OrgGorevTanimi[]>([]);
  const [duzen, setDuzen] = useState<{ id?: number; girdi: OrgTanimGirdi } | null>(null);
  const yukle = useCallback(async () => {
    if (!gorevId) { setTanimlar([]); return; }
    try { setTanimlar(await window.api["org:tanimListe"](gorevId)); } catch (e) { toast.error(hataMesaji(e)); }
  }, [gorevId]);
  useEffect(() => { void yukle(); }, [yukle, agac]);
  const sar: Islem = async (is, m) => { await islem(is, m); await yukle(); };
  const yeniDuzen = (t?: OrgGorevTanimi) => setDuzen({
    id: t?.id,
    girdi: { gorevId: gorevId!, amac: t?.amac ?? "", nitelikler: t?.nitelikler ?? "", calismaKosullari: t?.calisma_kosullari ?? "", hazirlayan: t?.hazirlayan ?? "",
      maddeler: (t?.maddeler ?? []).map((m) => ({ kod: m.kod, tur: m.tur, metin: m.metin, surecKodu: m.surec_kodu ?? null })) },
  });
  const g = duzen?.girdi;
  const set = (p: Partial<OrgTanimGirdi>) => setDuzen((d) => (d ? { ...d, girdi: { ...d.girdi, ...p } } : d));
  return (
    <div className="max-w-4xl space-y-3">
      <select className={secimSinifi} value={gorevId ?? ""} onChange={(e) => { setGorevId(e.target.value ? Number(e.target.value) : null); setDuzen(null); }}>
        <option value="">Görev seçin…</option>
        {(agac?.gorevler ?? []).map((x) => <option key={x.id} value={x.id}>{x.kod} — {x.ad}</option>)}
      </select>
      {gorevId && yazabilir && !duzen && <Button size="sm" className="ml-2" onClick={() => yeniDuzen()}><Plus className="size-3" /> Yeni sürüm (taslak)</Button>}
      {duzen && g && (
        <div className="space-y-2 rounded-md border p-3 text-sm">
          <Textarea placeholder="Görevin amacı" value={g.amac ?? ""} onChange={(e) => set({ amac: e.target.value })} />
          <Textarea placeholder="Aranan nitelikler" value={g.nitelikler ?? ""} onChange={(e) => set({ nitelikler: e.target.value })} />
          <Textarea placeholder="Çalışma koşulları" value={g.calismaKosullari ?? ""} onChange={(e) => set({ calismaKosullari: e.target.value })} />
          <Input placeholder="Hazırlayan" value={g.hazirlayan ?? ""} onChange={(e) => set({ hazirlayan: e.target.value })} />
          <div className="space-y-1">
            {g.maddeler.map((m, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-24 font-mono text-xs text-muted-foreground">{m.kod ?? "yeni"}</span>
                <select className={secimSinifi} value={m.tur} onChange={(e) => set({ maddeler: g.maddeler.map((x, j) => (j === i ? { ...x, tur: e.target.value as typeof m.tur } : x)) })}>
                  <option value="GOREV">Görev</option><option value="SORUMLULUK">Sorumluluk</option><option value="YETKI">Yetki</option>
                </select>
                <Input className="flex-1" value={m.metin} onChange={(e) => set({ maddeler: g.maddeler.map((x, j) => (j === i ? { ...x, metin: e.target.value } : x)) })} />
                <Button size="icon" variant="ghost" onClick={() => set({ maddeler: g.maddeler.filter((_, j) => j !== i) })}><Trash2 className="size-3" /></Button>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => set({ maddeler: [...g.maddeler, { kod: null, tur: "GOREV", metin: "" }] })}><Plus className="size-3" /> Madde</Button>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void sar(() => window.api["org:tanimKaydet"](g, duzen.id), "Taslak kaydedildi").then(() => setDuzen(null))}>Kaydet</Button>
            <Button size="sm" variant="ghost" onClick={() => setDuzen(null)}>Vazgeç</Button>
          </div>
        </div>
      )}
      {tanimlar.map((t) => (
        <div key={t.id} className="rounded-md border p-3 text-sm">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs">{t.surum_kodu}</span>
            {t.belge_kodu && <span className="font-mono text-xs text-muted-foreground">{t.belge_kodu} · {t.revizyon}</span>}
            <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", DURUM_RENK[t.durum])}>{t.durum}</span>
            <span className="flex-1" />
            {yazabilir && t.durum === "TASLAK" && <Button size="sm" variant="outline" onClick={() => yeniDuzen(t)}>Düzenle</Button>}
            {onaylayabilir && t.durum === "TASLAK" && <Button size="sm" onClick={() => void sar(() => window.api["org:tanimDurum"](t.id, "ONAYLI"), "Onaylandı")}>Onayla</Button>}
            {onaylayabilir && t.durum === "ONAYLI" && <Button size="sm" onClick={() => void sar(() => window.api["org:tanimDurum"](t.id, "YURURLUKTE"), "Yürürlüğe alındı")}>Yürürlüğe al</Button>}
            {onaylayabilir && (t.durum === "ONAYLI" || t.durum === "YURURLUKTE") && <Button size="sm" variant="ghost" onClick={() => void sar(() => window.api["org:tanimDurum"](t.id, "ARSIV"), "Arşive alındı")}>Arşivle</Button>}
          </div>
          {t.amac && <p className="mt-2 text-muted-foreground">{t.amac}</p>}
          <ul className="mt-2 space-y-0.5">{t.maddeler.map((m) => <li key={m.id}><span className="font-mono text-xs text-muted-foreground">{m.kod}</span> <span className="text-xs">[{m.tur}]</span> {m.metin}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

function Kontroller({ kontrol, agac, esleyebilir, islem }: { kontrol: OrgKontrol | null; agac: OrgAgac | null; esleyebilir: boolean; islem: Islem }) {
  const [secimMap, setSecimMap] = useState<Record<string, number>>({});
  const [isaretli, setIsaretli] = useState<Record<string, boolean>>({});
  const [tarih, setTarih] = useState("");
  const aktifGorevler = useMemo(() => (agac?.gorevler ?? []).filter((g) => g.aktif === 1), [agac]);
  const eslesmeyen = useMemo(() => (kontrol?.eslesme ?? []).filter((e) => e.bagli < e.personelSayisi), [kontrol]);

  useEffect(() => {
    const varsayilanSecim: Record<string, number> = {};
    const varsayilanIsaret: Record<string, boolean> = {};
    for (const e of eslesmeyen) {
      if (e.oneriGorevId) {
        varsayilanSecim[e.gorev] = e.oneriGorevId;
        varsayilanIsaret[e.gorev] = true;
      }
    }
    setSecimMap(varsayilanSecim);
    setIsaretli(varsayilanIsaret);
  }, [eslesmeyen]);

  if (!kontrol) return <p className="text-sm text-muted-foreground">Yükleniyor…</p>;

  const seciliEslemeler = eslesmeyen
    .filter((e) => isaretli[e.gorev] && secimMap[e.gorev])
    .map((e) => ({ gorevMetni: e.gorev, orgGorevId: secimMap[e.gorev]!, tarih: tarih || null }));

  const esleUygula = async () => {
    if (!seciliEslemeler.length) return;
    await islem(async () => {
      const r = await window.api["org:personelEsle"](seciliEslemeler);
      toast.info(`${r.guncellenen} personel organizasyon görevine bağlandı`);
      return r;
    }, "Eşleştirme tamamlandı");
  };

  return (
    <div className="max-w-4xl space-y-5 text-sm">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Personel kartındaki görev metinleri ({eslesmeyen.length} farklı yazım, göreve bağlanmamış)</h2>
          {esleyebilir && eslesmeyen.length > 0 && (
            <div className="flex items-center gap-2">
              <Input type="date" className="h-8 w-40 text-xs" title="Geçmiş kaydı tarihi (boşsa bugün)" value={tarih} onChange={(e) => setTarih(e.target.value)} />
              <Button size="sm" disabled={!seciliEslemeler.length} onClick={() => void esleUygula()}>
                Seçilenleri personele bağla ({seciliEslemeler.length})
              </Button>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Görev adı katalogla eşleşiyorsa öneri otomatik seçilir. Bağlandığında personel kartı güncellenir ve tarihli görev geçmişi kaydı yazılır.
          {kontrol.gorevsizPersonel > 0 && ` Görevi boş personel: ${kontrol.gorevsizPersonel}.`}
        </p>
        <table className="w-full"><tbody>{eslesmeyen.slice(0, 200).map((e) => (
          <tr key={e.gorev} className="border-t">
            {esleyebilir && (
              <td className="w-8 py-1">
                <Checkbox
                  checked={!!isaretli[e.gorev]}
                  disabled={!secimMap[e.gorev]}
                  onCheckedChange={(c) => setIsaretli((prev) => ({ ...prev, [e.gorev]: c === true }))}
                />
              </td>
            )}
            <td className="py-1">{e.gorev}</td>
            <td className="w-20 text-right tabular text-xs text-muted-foreground">{e.personelSayisi - e.bagli} kişi</td>
            <td className="w-72 pl-3 py-1">
              {esleyebilir ? (
                <select
                  className={cn(secimSinifi, "w-full text-xs")}
                  value={secimMap[e.gorev] ?? ""}
                  onChange={(ev) => {
                    const v = ev.target.value ? Number(ev.target.value) : 0;
                    setSecimMap((prev) => ({ ...prev, [e.gorev]: v }));
                    setIsaretli((prev) => ({ ...prev, [e.gorev]: !!v }));
                  }}
                >
                  <option value="">— Görev seçin —</option>
                  {aktifGorevler.map((g) => <option key={g.id} value={g.id}>{g.kod} — {g.ad}</option>)}
                </select>
              ) : (
                <span className="font-mono text-xs">{e.oneriKod ? `→ ${e.oneriKod}` : <span className="text-amber-600">katalogda yok</span>}</span>
              )}
            </td>
          </tr>))}</tbody></table>
      </section>
      <section>
        <h2 className="mb-1 font-medium">Yürürlükte görev tanımı olmayan görevler ({kontrol.tanimsizGorevler.length})</h2>
        <ul>{kontrol.tanimsizGorevler.map((g) => <li key={g.id}><span className="font-mono text-xs">{g.kod}</span> {g.ad}</li>)}</ul>
      </section>
      <section>
        <h2 className="mb-1 font-medium">SGK meslek kodu girilmemiş görevler ({kontrol.sgkKodsuzGorevler.length})</h2>
        <ul>{kontrol.sgkKodsuzGorevler.map((g) => <li key={g.id}><span className="font-mono text-xs">{g.kod}</span> {g.ad}</li>)}</ul>
      </section>
    </div>
  );
}

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AnaWidgetOgesi } from "../../../../shared/api";
import { KAYNAKLAR, KAYNAK_SINIRLARI, SABLONLAR, sablonKaynaklari, tasarimSema, yeniSekme, yeniTasarim, type Kaynak, type Sablon, type WidgetSekmesi, type WidgetTasarimi, widgetTasarimId } from "../../../../shared/widget-tasarim";
import { islemIzni } from "../../lib/alan-izin";
import { hataMesaji } from "../../lib/bicim";
import { cn } from "../../lib/utils";
import type { WidgetBaglami } from "./tipler";
import { kaynakIzinli, metrikIzinli, tasarimAnahtarlari } from "./tasarim-veri";
import { TasarimWidget } from "./TasarimWidget";
import { ParcaEditoru } from "./ParcaEditoru";
import { yeniParca } from "../../../../shared/widget-tasarim";

function Alan({ ad, children }: { ad: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="space-y-1.5"><label htmlFor={id} className="block text-xs font-medium">{ad}</label>{children(id)}</div>;
}
const secimSinifi = "h-9 w-full rounded-md border bg-card px-2 text-sm";
const renkAdlari = { primary: "Ana renk", success: "Yeşil", info: "Mavi", warning: "Sarı", destructive: "Kırmızı" } as const;

export function WidgetEditoru({ oge, b, kapat, kaydet, kaldir, tamamenSil, kutuphaneModu = false }: {
  oge: AnaWidgetOgesi | null; b: WidgetBaglami; kapat: () => void;
  kutuphaneModu?: boolean;
  kaldir: () => void;
  tamamenSil?: () => void;
  kaydet: (oge: AnaWidgetOgesi, kopya: boolean) => Promise<void>;
}) {
  const [yeniKimlik] = useState(() => crypto.randomUUID());
  const [t, setT] = useState<WidgetTasarimi>(() => {
    const p = tasarimSema.safeParse(oge?.ayar.tasarim);
    if (p.success) return p.data;
    const yeni = yeniTasarim();
    yeni.sekmeler[0] = { ...yeni.sekmeler[0]!, sablon: "serbest", parcalar: [yeniParca()] };
    return yeni;
  });
  const [w, setW] = useState(oge?.w ?? 6);
  const [h, setH] = useState(oge?.h ?? 4);
  const [aktif, setAktif] = useState(t.sekmeler[0]!.id);
  const [kirli, setKirli] = useState(false);
  const [cikis, setCikis] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [hata, setHata] = useState("");
  const [veriHatasi, setVeriHatasi] = useState("");
  const [veri, setVeri] = useState<WidgetBaglami["veri"]>({});
  const [yukleniyor, setYukleniyor] = useState(false);
  const [yenile, setYenile] = useState(0);
  const sekme = t.sekmeler.find((s) => s.id === aktif) ?? t.sekmeler[0]!;
  const duzelt = (yama: Partial<WidgetTasarimi>) => { setT((v) => ({ ...v, ...yama })); setKirli(true); setHata(""); };
  const sekmeDuzelt = (yama: Partial<WidgetSekmesi>) => duzelt({ sekmeler: t.sekmeler.map((s) => s.id === sekme.id ? { ...s, ...yama } : s) });
  const anahtarlar = useMemo(() => tasarimAnahtarlari(t, islemIzni).sort(), [t]);
  const imza = anahtarlar.join(",");
  useEffect(() => {
    let gecerli = true;
    setVeri({}); setVeriHatasi("");
    if (!anahtarlar.length) { setYukleniyor(false); return; }
    setYukleniyor(true);
    window.api["ozet:widgetVeri"](b.donem.yil, b.donem.ay, b.firma?.id ?? null, anahtarlar).then(
      (v) => { if (gecerli) setVeri(v); },
      (e) => { if (gecerli) setVeriHatasi(hataMesaji(e)); },
    ).finally(() => { if (gecerli) setYukleniyor(false); });
    return () => { gecerli = false; };
    // Kaynak listesi kararlı imzayla izlenir; metin düzenlemek veri isteği başlatmaz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imza, b.donem.yil, b.donem.ay, b.firma?.id, yenile]);
  useEffect(() => {
    const koru = (e: BeforeUnloadEvent) => { if (kirli) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", koru);
    return () => window.removeEventListener("beforeunload", koru);
  }, [kirli]);
  const onizleme: AnaWidgetOgesi = { oid: oge?.oid ?? "onizleme", wid: "tasarim", w, h, ayar: { izgaraSurumu: 2, baslik: t.baslik, tasarim: t, tasarimId: oge ? widgetTasarimId(oge) : yeniKimlik } };
  const kaydiYap = async (kopya = false) => {
    const p = tasarimSema.safeParse(t);
    if (!p.success) { setHata(p.error.issues.find((i) => i.code === "custom")?.message ?? "Başlık, sekme adları, metrik seçimi ve sayısal sınırları kontrol edin."); return; }
    if (!Number.isInteger(w) || w < 2 || w > 24 || !Number.isInteger(h) || h < 3 || h > 40) { setHata("Genişlik 2–24, yükseklik 3–40 adım olmalı."); return; }
    const yetkisiz = t.sekmeler.some((s) => s.sablon === "serbest" ? (s.parcalar ?? []).some((p) => p.tur !== "metin" && (!kaynakIzinli(p.kaynak, islemIzni) || [p.metrik, p.payda].filter(Boolean).some((m) => !metrikIzinli(m, islemIzni)))) : s.sablon !== "not" && (!kaynakIzinli(s.kaynak, islemIzni) || s.metrikler.some((m) => !metrikIzinli(m, islemIzni))));
    if (yetkisiz) { setHata("Görüntüleme yetkinizin olduğu bir veri ve metrik seçin."); return; }
    setKaydediliyor(true); setHata("");
    try {
      const oid = oge && !kopya ? oge.oid : crypto.randomUUID();
      await kaydet({ ...onizleme, oid, ayar: { ...onizleme.ayar, tasarim: p.data, tasarimId: kopya ? oid : onizleme.ayar.tasarimId } }, kopya); setKirli(false);
    }
    catch (e) { setHata(hataMesaji(e)); }
    finally { setKaydediliyor(false); }
  };
  const sekmeEkle = (kopya: boolean) => {
    const s = kopya ? { ...sekme, id: crypto.randomUUID(), ad: `${sekme.ad.slice(0, 32)} kopyası`, metrikler: [...sekme.metrikler] } : { ...yeniSekme(), ad: `Sekme ${t.sekmeler.length + 1}` };
    duzelt({ sekmeler: [...t.sekmeler, s] }); setAktif(s.id);
  };
  const sirala = (yon: number) => {
    const liste = [...t.sekmeler]; const i = liste.findIndex((s) => s.id === sekme.id); const j = i + yon;
    if (j < 0 || j >= liste.length) return;
    [liste[i], liste[j]] = [liste[j]!, liste[i]!]; duzelt({ sekmeler: liste });
  };
  const kaynakDegistir = (kaynak: Kaynak) => {
    const alanlar = Object.keys(KAYNAKLAR[kaynak].alanlar).filter((m) => metrikIzinli(m, islemIzni));
    sekmeDuzelt({ kaynak, metrikler: [alanlar[0]!], filtre: "" });
  };
  const gorunumler = sekme.sablon === "cubuk" ? { sade: "Dikey", yatay: "Yatay" } : sekme.sablon === "cizgi" ? { sade: "Çizgi", alan: "Alan" } : sekme.sablon === "dagilim" ? { sade: "Pasta", halka: "Halka" } : sekme.sablon === "kpi" ? { sade: "Sade", alan: "Mini grafik" } : { sade: "Standart" };
  return <Dialog open onOpenChange={(acik) => { if (!acik && !kaydediliyor) { if (kirli) setCikis(true); else kapat(); } }}><DialogContent showCloseButton={false} aria-describedby={undefined} className="fixed inset-0 top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-y-auto rounded-none border-0 p-0 sm:max-w-none"><DialogTitle className="sr-only">Widget Editörü</DialogTitle><div className="flex min-h-full flex-col bg-background">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
      <div className="flex items-center gap-3"><Button variant="ghost" size="sm" disabled={kaydediliyor} onClick={() => kirli ? setCikis(true) : kapat()}><ArrowLeft className="mr-1 size-4" />{kutuphaneModu ? "Kütüphaneye dön" : "Ana sayfa"}</Button><div><h1 className="text-lg font-semibold">Widget Editörü</h1><p className="text-xs text-muted-foreground">{kutuphaneModu ? "Tasarım değişiklikleri bu widget’ın kullanıldığı tüm tuvallere uygulanır." : "Şablonunu seç, verini bağla, görünümünü oluştur."}</p></div></div>
      <div className="flex flex-wrap gap-2">{oge && !kutuphaneModu && <Button variant="outline" className="text-destructive" disabled={kaydediliyor} onClick={kaldir}><Trash2 className="mr-2 size-4" /> Tuvalden kaldır</Button>}{oge && tamamenSil && <Button variant="destructive" disabled={kaydediliyor} onClick={tamamenSil}><Trash2 className="mr-2 size-4" /> Tamamen sil</Button>}{oge && <Button variant="outline" disabled={kaydediliyor} onClick={() => void kaydiYap(true)}><Copy className="mr-2 size-4" /> Kopya olarak ekle</Button>}<Button disabled={kaydediliyor} onClick={() => void kaydiYap()}><Save className="mr-2 size-4" />{kaydediliyor ? "Kaydediliyor…" : kutuphaneModu ? "Kaydet ve tüm kullanımları güncelle" : oge ? "Değişiklikleri kaydet" : "Kaydet ve ana sayfaya ekle"}</Button></div>
    </header>
    {hata && <p role="alert" className="mx-5 mt-3 rounded-lg border border-destructive p-3 text-sm text-destructive">{hata}</p>}
    <fieldset disabled={kaydediliyor} className="grid min-w-0 flex-1 gap-5 p-5 xl:grid-cols-[360px_minmax(0,1fr)]">
      <div className="space-y-5">
        <section className="space-y-3 rounded-xl border bg-card p-4"><h2 className="font-semibold">Kart bilgileri</h2>
          <Alan ad="Başlık">{(id) => <Input id={id} maxLength={80} value={t.baslik} onChange={(e) => duzelt({ baslik: e.target.value })} />}</Alan>
          <Alan ad="Açıklama">{(id) => <Input id={id} maxLength={200} value={t.aciklama} onChange={(e) => duzelt({ aciklama: e.target.value })} />}</Alan>
          <Alan ad="Vurgu rengi">{(id) => <select id={id} className={secimSinifi} value={t.renk} onChange={(e) => duzelt({ renk: e.target.value as WidgetTasarimi["renk"] })}>{Object.entries(renkAdlari).map(([v, ad]) => <option key={v} value={v}>{ad}</option>)}</select>}</Alan>
        </section>
        <section className="space-y-3 rounded-xl border bg-card p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">Sekmeler</h2><Button size="sm" variant="outline" disabled={t.sekmeler.length >= 8} onClick={() => sekmeEkle(false)}><Plus className="mr-1 size-3" /> Ekle</Button></div>
          <div className="flex flex-wrap gap-1">{t.sekmeler.map((s) => <button key={s.id} type="button" aria-pressed={s.id === sekme.id} className={cn("rounded-md border px-2 py-1 text-xs", s.id === sekme.id && "border-primary bg-primary/10 text-primary")} onClick={() => setAktif(s.id)}>{s.ad}</button>)}</div>
          <Alan ad="Sekme adı">{(id) => <Input id={id} maxLength={40} value={sekme.ad} onChange={(e) => sekmeDuzelt({ ad: e.target.value })} />}</Alan>
          <div className="flex gap-1"><Button size="sm" variant="outline" aria-label="Sekmeyi öne taşı" disabled={t.sekmeler[0]?.id === sekme.id} onClick={() => sirala(-1)}><ArrowUp className="size-3" /></Button><Button size="sm" variant="outline" aria-label="Sekmeyi sona taşı" disabled={t.sekmeler.at(-1)?.id === sekme.id} onClick={() => sirala(1)}><ArrowDown className="size-3" /></Button><Button size="sm" variant="outline" disabled={t.sekmeler.length >= 8} onClick={() => sekmeEkle(true)}><Copy className="mr-1 size-3" /> Çoğalt</Button><Button size="sm" variant="ghost" disabled={t.sekmeler.length <= 1} onClick={() => { const kalan = t.sekmeler.filter((s) => s.id !== sekme.id); duzelt({ sekmeler: kalan }); setAktif(kalan[0]!.id); }}><Trash2 className="mr-1 size-3" /> Kaldır</Button></div>
        </section>
        <section className="space-y-3 rounded-xl border bg-card p-4"><h2 className="font-semibold">Şablon ve veri</h2>
          <Alan ad="Tasarım şablonu">{(id) => <select id={id} className={secimSinifi} value={sekme.sablon} onChange={(e) => {
            const sablon = e.target.value as Sablon;
            const kaynak = sablonKaynaklari(sablon).includes(sekme.kaynak) ? sekme.kaynak : sablonKaynaklari(sablon)[0]!;
            const metrikler = kaynak === sekme.kaynak ? sekme.metrikler : [Object.keys(KAYNAKLAR[kaynak].alanlar)[0]!];
            sekmeDuzelt({ sablon, kaynak, metrikler: ["kpi", "hedef", "dagilim"].includes(sablon) ? metrikler.slice(0, 1) : metrikler, gorunum: "sade", ...(sablon === "serbest" && !sekme.parcalar?.length ? { parcalar: [yeniParca()] } : {}) });
          }}>{Object.entries(SABLONLAR).map(([v, ad]) => <option key={v} value={v}>{ad}</option>)}</select>}</Alan>
          {sekme.sablon === "serbest" ? <ParcaEditoru key={sekme.id} parcalar={sekme.parcalar ?? []} degistir={(parcalar) => sekmeDuzelt({ parcalar })} b={{ ...b, veri }} /> : sekme.sablon === "not" ? <Alan ad="Not içeriği">{(id) => <textarea id={id} className="min-h-40 w-full rounded-md border bg-card p-2 text-sm" maxLength={2000} value={sekme.not} onChange={(e) => sekmeDuzelt({ not: e.target.value })} />}</Alan> : <>
            <Alan ad="Veri kaynağı">{(id) => <select id={id} className={secimSinifi} value={sekme.kaynak} onChange={(e) => kaynakDegistir(e.target.value as Kaynak)}>{sablonKaynaklari(sekme.sablon).filter((k) => kaynakIzinli(k, islemIzni)).map((k) => <option key={k} value={k}>{KAYNAKLAR[k].ad}</option>)}</select>}</Alan>
            <fieldset className="space-y-2"><legend className="mb-2 text-xs font-medium">Gösterilecek metrikler</legend>{Object.entries(KAYNAKLAR[sekme.kaynak].alanlar).filter(([m]) => metrikIzinli(m, islemIzni)).map(([m, ad]) => <label key={m} className="flex items-center gap-2 text-sm"><input type={["kpi", "hedef", "dagilim"].includes(sekme.sablon) ? "radio" : "checkbox"} name={`metrik-${sekme.id}`} checked={sekme.metrikler.includes(m)} onChange={(e) => sekmeDuzelt({ metrikler: ["kpi", "hedef", "dagilim"].includes(sekme.sablon) ? [m] : e.target.checked ? [...sekme.metrikler, m] : sekme.metrikler.filter((a) => a !== m) })} />{ad}</label>)}</fieldset>
            <Alan ad="Etikete göre filtre">{(id) => <Input id={id} maxLength={100} placeholder="Tüm kayıtlar" value={sekme.filtre} onChange={(e) => sekmeDuzelt({ filtre: e.target.value })} />}</Alan>
            <div className="grid grid-cols-2 gap-3"><Alan ad="Sıralama">{(id) => <select id={id} className={secimSinifi} value={sekme.siralama} onChange={(e) => sekmeDuzelt({ siralama: e.target.value as WidgetSekmesi["siralama"] })}><option value="kaynak">Kaynak sırası</option><option value="artan">İlk metrik artan</option><option value="azalan">İlk metrik azalan</option></select>}</Alan><Alan ad="En fazla kayıt">{(id) => <Input id={id} type="number" min={1} max={100} value={sekme.limit} onChange={(e) => sekmeDuzelt({ limit: Number(e.target.value) })} />}</Alan></div>
            <p className="text-[11px] text-muted-foreground">Ana sayfadaki firma ve dönem seçimi kullanılır. KPI ve özetler filtrelenen tüm kayıtları kapsar; satır sınırı yalnız gösterimi etkiler. Eğilimde en son dönem, yüzde metriklerinde sıralamadaki son kayıt gösterilir.</p>
          </>}
          {sekme.sablon !== "not" && KAYNAK_SINIRLARI[sekme.kaynak] && <p className="rounded border border-warning/40 bg-warning/10 p-2 text-xs">Bu kaynak en fazla {KAYNAK_SINIRLARI[sekme.kaynak]} kayıt döndürür. KPI ve özet değerleri bu kayıtların ara toplamıdır; tüm firmanın toplamı değildir.</p>}
          {sekme.sablon !== "serbest" && <Alan ad="Görünüm">{(id) => <select id={id} className={secimSinifi} value={sekme.gorunum} onChange={(e) => sekmeDuzelt({ gorunum: e.target.value as WidgetSekmesi["gorunum"] })}>{Object.entries(gorunumler).map(([v, ad]) => <option key={v} value={v}>{ad}</option>)}</select>}</Alan>}
          {sekme.sablon === "hedef" && <Alan ad="Hedef (para metriklerinde kuruş)">{(id) => <Input id={id} type="number" min={1} max={1000000000} value={sekme.hedef} onChange={(e) => sekmeDuzelt({ hedef: Number(e.target.value) })} />}</Alan>}
        </section>
        <section className="space-y-3 rounded-xl border bg-card p-4"><h2 className="font-semibold">{kutuphaneModu ? "Varsayılan boyut" : "Boyut"}</h2>{kutuphaneModu && <p className="text-xs text-muted-foreground">Boyut yeni eklemelerde kullanılır. Mevcut kartların konumları ve tuvale özel boyutları korunur.</p>}<div className="grid grid-cols-2 gap-3"><Alan ad="Genişlik (2–24 sütun)">{(id) => <Input id={id} type="number" min={2} max={24} value={w} onChange={(e) => { setW(Number(e.target.value)); setKirli(true); }} />}</Alan><Alan ad="Yükseklik (3–40 adım)">{(id) => <Input id={id} type="number" min={3} max={40} value={h} onChange={(e) => { setH(Number(e.target.value)); setKirli(true); }} />}</Alan></div><p className="text-xs text-muted-foreground">{w}/24 genişlik · {Math.max(0, h * 37 - 12)} px yükseklik. Her yükseklik adımı 37 px fark yaratır.</p><div className="flex flex-wrap gap-1">{[[4, 3], [6, 4], [8, 8], [12, 8], [24, 12]].map(([a, c]) => <Button key={`${a}-${c}`} size="sm" variant="outline" onClick={() => { setW(a!); setH(c!); setKirli(true); }}>{a}×{c}</Button>)}</div></section>
      </div>
      <section className="min-w-0 xl:sticky xl:top-4 xl:self-start"><div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">Canlı önizleme</h2><p className="text-xs text-muted-foreground">{b.ayAdi} {b.donem.yil} · {b.firma?.unvan ?? "Tüm firmalar"}</p></div><Button size="sm" variant="outline" onClick={() => { b.veriyiYenile(); setYenile((v) => v + 1); }}>Veriyi yenile</Button></div>
        <div className="overflow-x-auto rounded-xl border bg-muted/20 p-4"><div style={{ width: `${Math.max(2, Math.min(24, w)) / 24 * 100}%`, minWidth: 100 }}><div className="flex flex-col overflow-hidden rounded-xl border bg-card p-3 shadow-sm" style={{ height: Math.max(99, Math.min(40, h) * 37 - 12) }}><h3 className="mb-2 truncate text-xs font-semibold">{t.baslik || "Başlıksız widget"}</h3><div className="min-h-0 flex-1">{yukleniyor ? <p role="status" className="text-xs text-muted-foreground">Veri yükleniyor…</p> : veriHatasi ? <p role="alert" className="text-xs text-destructive">{veriHatasi}</p> : <TasarimWidget oge={onizleme} b={{ ...b, veri }} aktifSekmeId={aktif} sekmeSec={setAktif} />}</div></div></div></div>
        <p className="mt-3 text-xs text-muted-foreground">Önizleme bu alanın genişliğine göredir. Ana sayfada kart, ekranın {w}/24’ünü kaplar. Küçük kartlarda içerik kaydırılabilir.</p>
      </section>
    </fieldset>
    <Dialog open={cikis} onOpenChange={setCikis}><DialogContent showCloseButton={false}><DialogHeader><DialogTitle>Kaydedilmemiş değişiklikler var</DialogTitle><DialogDescription>Editörden çıkarsanız bu değişiklikler kaybolur.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setCikis(false)}>Düzenlemeye devam et</Button><Button variant="destructive" onClick={kapat}>Değişikliklerden vazgeç</Button></DialogFooter></DialogContent></Dialog>
  </div></DialogContent></Dialog>;
}

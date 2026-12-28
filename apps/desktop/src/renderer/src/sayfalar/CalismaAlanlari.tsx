/**
 * Çalışma alanları (yalnız sunucu/web sürümü). KİŞİSEL alanı herkes açar ve yalnız sahibi görür; EKİP alanını yalnız yönetici
 * kurar ve üyelerini belirler. İlk dilim: Genel, Görevler, Notlar, Dosyalar (+ ekip alanında Üyeler). Kanallar ve takvim sonraki dilimde.
 * Alan üyeliği bordro verisi görmek demek değildir; bağlı kayıtlar (sonraki dilim) kişinin kendi yetkisiyle açılır.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Download, FileText, PanelLeftClose, PanelLeftOpen, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaAlaniOzeti, CalismaGorevDurumu } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
const Takvim = lazy(() => import("./calisma/Takvim"));
const Tuvaller = lazy(() => import("./calisma/Tuvaller"));
const Belgeler = lazy(() => import("./calisma/Belgeler"));
import Kanallar from "./calisma/Kanallar";
import Pano from "./calisma/Pano";
import Kararlar from "./calisma/Kararlar";
import Formlar from "./calisma/Formlar";
import { islemIzni } from "../lib/alan-izin";
import { cn } from "@/lib/utils";
import { AlanGorunumleri } from "./veri-modeli/AlanGorunumleri";

const SEKMELER = ["Genel", "Kanallar", "Görevler", "Pano", "Takvim", "Çalışmalar", "Belgeler", "Notlar", "Kararlar", "Formlar", "Dosyalar", "Görünümler", "Üyeler"] as const;
type Sekme = (typeof SEKMELER)[number];
const DURUMLAR: Record<CalismaGorevDurumu, string> = { YAPILACAK: "Yapılacak", SURUYOR: "Sürüyor", BEKLIYOR: "Bekliyor", BITTI: "Bitti" };
const DOSYA_SINIRI = 512_000;
const bayt = (n: number) => (n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const hata = (e: unknown) => toast.error(hataMesaji(e));

export default function CalismaAlanlari() {
  const [liste, setListe] = useState<CalismaAlaniOzeti[]>([]);
  const [secili, setSecili] = useState<number | null>(null);
  const [ic, setIc] = useState<CalismaAlaniIci | null>(null);
  const [sekme, setSekme] = useState<Sekme>("Genel");
  const [yeniAd, setYeniAd] = useState("");
  const ekipYonetici = islemIzni("calisma.ekipYonet");
  // Alan listesi daraltılabilir; kayıtlı tercih yoksa dar ekranda kapalı başlar (içerik alanı geniş kalsın).
  const [solAcik, setSolAcik] = useState(() => { try { const v = localStorage.getItem("calisma:sol"); return v === null ? window.innerWidth >= 1500 : v === "1"; } catch { return true; } });
  const solDegistir = () => setSolAcik((x) => { try { localStorage.setItem("calisma:sol", x ? "0" : "1"); } catch { /* yok say */ } return !x; });

  const listeYukle = useCallback(() => window.api["alan:liste"]().then(setListe, hata), []);
  const icYukle = useCallback((id: number) => window.api["alan:ac"](id).then(setIc, (e) => { hata(e); setIc(null); }), []);
  useEffect(() => { void listeYukle(); }, [listeYukle]);
  useEffect(() => { if (secili !== null) void icYukle(secili); else setIc(null); }, [secili, icYukle]);
  const yenile = () => { void listeYukle(); if (secili !== null) void icYukle(secili); };

  const olustur = async (tur: "KISISEL" | "EKIP") => {
    if (!yeniAd.trim()) return;
    try { const r = await window.api["alan:olustur"]({ tur, ad: yeniAd.trim() }); setYeniAd(""); await listeYukle(); setSecili(r.id); } catch (e) { hata(e); }
  };

  const grup = (baslik: string, tur: "KISISEL" | "EKIP") => (
    <div>
      <div className="px-2 pb-1 pt-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{baslik}</div>
      {liste.filter((a) => a.tur === tur).map((a) => (
        <button key={a.id} onClick={() => { setSecili(a.id); setSekme("Genel"); }}
          className={cn("flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-accent", secili === a.id && "bg-accent font-medium")}>
          <span className="truncate">{a.simge ?? (tur === "EKIP" ? "🏢" : "📁")} {a.ad}{!a.uye && " (üye değilsin)"}</span>
          {a.acikGorev > 0 && <span className="ml-2 rounded-full bg-accent px-1.5 text-xs">{a.acikGorev}</span>}
        </button>
      ))}
      {liste.every((a) => a.tur !== tur) && <div className="px-2 text-xs text-muted-foreground">Henüz yok</div>}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 gap-6 p-5">
      {(solAcik || !ic) && <aside className="w-64 shrink-0 overflow-y-auto border-r pr-5">
        <div className="flex gap-1">
          <Input value={yeniAd} onChange={(e) => setYeniAd(e.target.value)} placeholder="Yeni alan adı" onKeyDown={(e) => e.key === "Enter" && olustur("KISISEL")} />
        </div>
        <div className="flex gap-1 pt-1">
          <Button size="sm" variant="outline" onClick={() => olustur("KISISEL")}><Plus className="size-3" /> Kişisel</Button>
          {ekipYonetici && <Button size="sm" variant="outline" onClick={() => olustur("EKIP")}><Plus className="size-3" /> Ekip</Button>}
        </div>
        {grup("Kişisel alanlarım (yalnız ben)", "KISISEL")}
        {grup("Ekip alanları", "EKIP")}
      </aside>}
      {ic && <button type="button" onClick={solDegistir} title={solAcik ? "Alan listesini daralt" : "Alan listesini aç"} aria-label="Alan listesini aç/kapat" className="-mr-3 mt-1 flex size-5 shrink-0 items-center justify-center self-start rounded border bg-card text-muted-foreground hover:bg-accent">{solAcik ? <PanelLeftClose className="size-3" /> : <PanelLeftOpen className="size-3" />}</button>}
      <section className="min-w-0 flex-1 overflow-y-auto pr-1">
        {!ic ? <p className="text-sm text-muted-foreground">Soldan bir alan seç ya da yeni bir kişisel alan aç.</p> : (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{ic.alan.simge ?? (ic.alan.tur === "EKIP" ? "🏢" : "📁")} {ic.alan.ad} <span className="ml-2 rounded bg-accent px-1.5 text-xs font-normal">{ic.alan.tur === "EKIP" ? "Ekip alanı" : "Kişisel"}</span></h2>
              {(ic.alan.tur === "KISISEL" || ic.yonet) && (
                <Button size="sm" variant="ghost" onClick={async () => {
                  if (!window.confirm(`"${ic.alan.ad}" ve içindeki görev, not ve dosyalar silinsin mi?`)) return;
                  try { await window.api["alan:sil"](ic.alan.id); setSecili(null); await listeYukle(); } catch (e) { hata(e); }
                }}><Trash2 className="size-4" /></Button>
              )}
            </div>
            <div className="mt-2 flex gap-4 border-b text-sm">
              {SEKMELER.filter((s) => ((s !== "Üyeler" && s !== "Kanallar") || ic.alan.tur === "EKIP")).map((s) => (
                <button key={s} onClick={() => setSekme(s)} className={cn("pb-2", sekme === s ? "border-b-2 border-primary font-medium text-primary" : "text-muted-foreground")}>{s}</button>
              ))}
            </div>
            <div className="pt-4">
              {sekme === "Genel" && <Genel ic={ic} yenile={yenile} git={setSekme} />}
              {sekme === "Görevler" && <Gorevler ic={ic} yenile={yenile} />}
              {sekme === "Kanallar" && <Kanallar ic={ic} />}
              {sekme === "Takvim" && <Suspense fallback={<p className="text-sm text-muted-foreground">Takvim yükleniyor…</p>}><Takvim ic={ic} /></Suspense>}
              {sekme === "Çalışmalar" && <Suspense fallback={<p className="text-sm text-muted-foreground">Çalışmalar yükleniyor…</p>}><Tuvaller ic={ic} /></Suspense>}
              {sekme === "Belgeler" && <Suspense fallback={<p className="text-sm text-muted-foreground">Belgeler yükleniyor…</p>}><Belgeler ic={ic} yenile={yenile} /></Suspense>}
              {sekme === "Pano" && <Pano ic={ic} yenile={yenile} />}
              {sekme === "Kararlar" && <Kararlar ic={ic} />}
              {sekme === "Formlar" && <Formlar ic={ic} yenile={yenile} />}
              {sekme === "Notlar" && <Notlar ic={ic} yenile={yenile} />}
              {sekme === "Dosyalar" && <Dosyalar ic={ic} yenile={yenile} />}
              {sekme === "Görünümler" && <AlanGorunumleri alanId={ic.alan.id} duzenle={ic.duzenle} />}
              {sekme === "Üyeler" && <Uyeler ic={ic} yenile={yenile} />}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

type Alt = { ic: CalismaAlaniIci; yenile: () => void };

function Kart({ baslik, sag, children }: { baslik: string; sag?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded border bg-card p-4">
      <div className="mb-2 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-muted-foreground"><span>{baslik}</span>{sag}</div>
      {children}
    </div>
  );
}
const DURUM_ROZET: Record<CalismaGorevDurumu, string> = { YAPILACAK: "Yapılacak", SURUYOR: "Sürüyor", BEKLIYOR: "Bekliyor", BITTI: "Bitti" };
const rozet = "rounded-full bg-accent px-2 py-0.5 text-xs text-muted-foreground";

function Genel({ ic, yenile, git }: Alt & { git: (s: Sekme) => void }) {
  const [aciklama, setAciklama] = useState(ic.alan.aciklama ?? "");
  useEffect(() => setAciklama(ic.alan.aciklama ?? ""), [ic.alan.id, ic.alan.aciklama]);
  const acik = ic.gorevler.filter((g) => g.durum !== "BITTI");
  const ekle = (s: string, f: () => void) => <button className="font-mono text-xs text-primary" onClick={f}>{s}</button>;
  const satir = "flex items-center justify-between border-b border-dotted py-2 last:border-b-0";
  const duzenleyebilir = ic.alan.tur === "KISISEL" || ic.yonet;
  return (
    <div className="grid max-w-6xl gap-4 text-sm lg:grid-cols-2">
      <Kart baslik="Görevler" sag={ekle("+ ekle", () => git("Görevler"))}>
        {acik.slice(0, 5).map((g) => <div key={g.id} className={satir}><span>{g.baslik}</span><span className={rozet}>{g.sonTarih ?? DURUM_ROZET[g.durum]}</span></div>)}
        {acik.length === 0 && <p className="py-2 text-muted-foreground">Açık görev yok.</p>}
        {acik.length > 5 && <button className="pt-2 text-xs text-muted-foreground" onClick={() => git("Pano")}>Tümü ({acik.length}) pano görünümünde →</button>}
      </Kart>
      <Kart baslik="Notlar ve dosyalar" sag={ekle("+ not", () => git("Notlar"))}>
        {ic.notlar.slice(0, 3).map((n) => <div key={`n${n.id}`} className={satir}><span>📝 {n.baslik}</span><span className={rozet}>sayfa</span></div>)}
        {ic.dosyalar.slice(0, 3).map((d) => <div key={`d${d.id}`} className={satir}><span>📎 {d.ad}</span><span className={rozet}>dosya</span></div>)}
        {ic.notlar.length + ic.dosyalar.length === 0 && <p className="py-2 text-muted-foreground">Henüz not ya da dosya yok.</p>}
      </Kart>
      <Kart baslik="Açıklama">
        <Textarea value={aciklama} onChange={(e) => setAciklama(e.target.value)} disabled={!duzenleyebilir} rows={3} />
        {duzenleyebilir && <Button className="mt-2" size="sm" onClick={() => window.api["alan:guncelle"]({ id: ic.alan.id, aciklama }).then(yenile, hata)}>Kaydet</Button>}
        <p className="mt-3 text-xs text-muted-foreground">
          {ic.alan.tur === "KISISEL" ? "Bu alanı yalnız sen görürsün; yönetici dahil kimse göremez." : "Alana üye olmak bordro verisini görmek demek değildir; bağlı kayıtlar kişinin kendi rolü ve firma yetkisiyle açılır."}
        </p>
      </Kart>
      <div className="rounded border border-dashed bg-accent/30 p-4">
        <div className="mb-1 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-muted-foreground"><span>✨ Asistan</span><span className="text-primary">sonra · 4. bölüm</span></div>
        <p className="text-muted-foreground">İlk sürümde kapalı, yeri ayrılı. Açıldığında yalnız bu alandaki, yetkin olan veriyi okur; kişisel veri buluta maskesiz gitmez.</p>
      </div>
    </div>
  );
}

function Gorevler({ ic, yenile }: Alt) {
  const [baslik, setBaslik] = useState("");
  const [tarih, setTarih] = useState("");
  const ekle = () => baslik.trim() && window.api["alan:gorevKaydet"]({ alanId: ic.alan.id, baslik: baslik.trim(), sonTarih: tarih || null }).then(() => { setBaslik(""); setTarih(""); yenile(); }, hata);
  return (
    <div className="max-w-2xl space-y-2 text-sm">
      {ic.duzenle && (
        <div className="flex gap-2">
          <Input value={baslik} onChange={(e) => setBaslik(e.target.value)} placeholder="Yeni görev" onKeyDown={(e) => e.key === "Enter" && ekle()} />
          <Input type="date" className="w-40" value={tarih} onChange={(e) => setTarih(e.target.value)} />
          <Button onClick={ekle}>Ekle</Button>
        </div>
      )}
      {ic.gorevler.map((g) => (
        <div key={g.id} className="flex items-center justify-between rounded border px-3 py-2">
          <div className={cn(g.durum === "BITTI" && "text-muted-foreground line-through")}>{g.baslik}{g.sonTarih && <span className="ml-2 text-xs text-muted-foreground">{g.sonTarih}</span>}{g.atanan && <span className="ml-2 text-xs text-muted-foreground">· {g.atanan}</span>}</div>
          <div className="flex items-center gap-1">
            <select disabled={!ic.duzenle} className="rounded border bg-background px-1 py-0.5 text-xs" value={g.durum}
              onChange={(e) => window.api["alan:gorevKaydet"]({ id: g.id, alanId: ic.alan.id, baslik: g.baslik, aciklama: g.aciklama, sonTarih: g.sonTarih, atananId: g.atananId, durum: e.target.value as CalismaGorevDurumu }).then(yenile, hata)}>
              {Object.entries(DURUMLAR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {ic.duzenle && <Button size="sm" variant="ghost" onClick={() => window.api["alan:gorevSil"]({ alanId: ic.alan.id, id: g.id }).then(yenile, hata)}><Trash2 className="size-3" /></Button>}
          </div>
        </div>
      ))}
      {ic.gorevler.length === 0 && <p className="text-muted-foreground">Henüz görev yok.</p>}
    </div>
  );
}

function Notlar({ ic, yenile }: Alt) {
  const [acik, setAcik] = useState<{ id?: number; baslik: string; icerik: string } | null>(null);
  const aç = (id: number) => window.api["alan:notGetir"]({ alanId: ic.alan.id, id }).then((n) => setAcik({ id: n.id, baslik: n.baslik, icerik: n.icerik }), hata);
  return (
    <div className="flex max-w-3xl gap-4 text-sm">
      <div className="w-56 shrink-0 space-y-1">
        {ic.duzenle && <Button size="sm" variant="outline" onClick={() => setAcik({ baslik: "", icerik: "" })}><Plus className="size-3" /> Yeni not</Button>}
        {ic.notlar.map((n) => <button key={n.id} onClick={() => aç(n.id)} className="flex w-full items-center gap-1 rounded px-2 py-1 text-left hover:bg-accent"><FileText className="size-3" />{n.baslik}</button>)}
        {ic.notlar.length === 0 && <p className="text-muted-foreground">Henüz not yok.</p>}
      </div>
      {acik && (
        <div className="min-w-0 flex-1 space-y-2">
          <Input value={acik.baslik} onChange={(e) => setAcik({ ...acik, baslik: e.target.value })} placeholder="Başlık" disabled={!ic.duzenle} />
          <Textarea value={acik.icerik} onChange={(e) => setAcik({ ...acik, icerik: e.target.value })} rows={12} disabled={!ic.duzenle} />
          {ic.duzenle && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => acik.baslik.trim() && window.api["alan:notKaydet"]({ id: acik.id, alanId: ic.alan.id, baslik: acik.baslik.trim(), icerik: acik.icerik }).then((r) => { setAcik({ ...acik, id: r.id }); yenile(); }, hata)}>Kaydet</Button>
              {acik.id && <Button size="sm" variant="ghost" onClick={() => window.api["alan:notSil"]({ alanId: ic.alan.id, id: acik.id! }).then(() => { setAcik(null); yenile(); }, hata)}>Sil</Button>}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Nota TC, IBAN ve ücret yazma.</p>
        </div>
      )}
    </div>
  );
}

function Dosyalar({ ic, yenile }: Alt) {
  const yukle = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > DOSYA_SINIRI) return toast.error(`Alan dosyası en çok ${DOSYA_SINIRI / 1000} KB olabilir`);
    const b = new Uint8Array(await f.arrayBuffer());
    let s = ""; for (const x of b) s += String.fromCharCode(x);
    window.api["alan:dosyaEkle"]({ alanId: ic.alan.id, ad: f.name, icerikB64: btoa(s) }).then(yenile, hata);
  };
  const indir = (id: number) => window.api["alan:dosyaAl"]({ alanId: ic.alan.id, id }).then((d) => {
    const bin = atob(d.icerikB64); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([arr])); a.download = d.ad; a.click(); URL.revokeObjectURL(a.href);
  }, hata);
  return (
    <div className="max-w-2xl space-y-2 text-sm">
      {ic.duzenle && <input type="file" onChange={(e) => { void yukle(e.target.files?.[0]); e.target.value = ""; }} />}
      <p className="text-xs text-muted-foreground">En çok {DOSYA_SINIRI / 1000} KB. Büyük dosyalar için yükleme yolu sonraki dilimde.</p>
      {ic.dosyalar.map((d) => (
        <div key={d.id} className="flex items-center justify-between rounded border px-3 py-2">
          <span>{d.ad} <span className="text-xs text-muted-foreground">{bayt(d.boyut)}</span></span>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => indir(d.id)}><Download className="size-3" /></Button>
            {ic.duzenle && <Button size="sm" variant="ghost" onClick={() => window.api["alan:dosyaSil"]({ alanId: ic.alan.id, id: d.id }).then(yenile, hata)}><Trash2 className="size-3" /></Button>}
          </div>
        </div>
      ))}
      {ic.dosyalar.length === 0 && <p className="text-muted-foreground">Henüz dosya yok.</p>}
    </div>
  );
}

function Uyeler({ ic, yenile }: Alt) {
  const [kullanicilar, setKullanicilar] = useState<Array<{ id: number; adSoyad: string }>>([]);
  const [uyeler, setUyeler] = useState(ic.uyeler);
  useEffect(() => setUyeler(ic.uyeler), [ic.uyeler]);
  useEffect(() => { if (ic.yonet) window.api["alan:kullanicilar"]().then(setKullanicilar, hata); }, [ic.yonet]);
  const kaydet = () => window.api["alan:uyeleriBelirle"]({ alanId: ic.alan.id, uyeler: uyeler.map((u) => ({ kullaniciId: u.kullaniciId, yetki: u.yetki })) }).then((r) => {
    for (const u of r.uyarilar) toast.warning(`${u.adSoyad}: ${u.neden}`);
    yenile();
  }, hata);
  const uyeDegil = kullanicilar.filter((k) => !uyeler.some((u) => u.kullaniciId === k.id));
  return (
    <div className="max-w-xl space-y-2 text-sm">
      <div className="flex items-center gap-1 text-xs text-muted-foreground"><Users className="size-3" /> Üyeleri yalnız yönetici belirler.</div>
      {uyeler.map((u) => (
        <div key={u.kullaniciId} className="flex items-center justify-between rounded border px-3 py-2">
          <span>{u.adSoyad}</span>
          <div className="flex items-center gap-1">
            <select disabled={!ic.yonet} className="rounded border bg-background px-1 py-0.5 text-xs" value={u.yetki}
              onChange={(e) => setUyeler(uyeler.map((x) => (x.kullaniciId === u.kullaniciId ? { ...x, yetki: e.target.value as "GORUNTULE" | "DUZENLE" } : x)))}>
              <option value="GORUNTULE">Görüntüleyebilir</option><option value="DUZENLE">Düzenleyebilir</option>
            </select>
            {ic.yonet && <Button size="sm" variant="ghost" onClick={() => setUyeler(uyeler.filter((x) => x.kullaniciId !== u.kullaniciId))}><Trash2 className="size-3" /></Button>}
          </div>
        </div>
      ))}
      {ic.yonet && (
        <div className="flex gap-2">
          <select className="rounded border bg-background px-2 py-1" value="" onChange={(e) => {
            const k = kullanicilar.find((x) => x.id === Number(e.target.value));
            if (k) setUyeler([...uyeler, { kullaniciId: k.id, adSoyad: k.adSoyad, yetki: "GORUNTULE" }]);
          }}>
            <option value="">Üye ekle…</option>
            {uyeDegil.map((k) => <option key={k.id} value={k.id}>{k.adSoyad}</option>)}
          </select>
          <Button size="sm" onClick={kaydet}>Üyeleri kaydet</Button>
        </div>
      )}
    </div>
  );
}

/** Bu bilgisayarın ayarları (ayarlar.json) ve yerel yedekler. */
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Archive, Bookmark, Cloud, FolderOpen, History, Palette, RotateCw, Save, ScrollText, Server, ShieldCheck, SlidersHorizontal, Wrench, type LucideIcon } from "lucide-react";
import type { Ayarlar as AyarKaydi, KontrolSonucu, YedekBilgisi } from "../../../shared/api";
import { GorunumYonetimi } from "@/components/GorunumYonetimi";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { TemaSecici } from "@/components/TemaSecici";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kullaniciIzinleri } from "../moduller";
import { useUygulama } from "../uygulama";
import GoogleAyarlari from "./google/GoogleAyarlari";
import { SistemKartlari } from "./SistemKartlari";

const boyut = (b: number) => (b < 1024 * 1024 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export default function Ayarlar() {
  const bilgi = useUygulama();
  const [ayar, setAyar] = useState<AyarKaydi | null>(null);
  const [kayitli, setKayitli] = useState<string>("");
  const [yedekler, setYedekler] = useState<YedekBilgisi[]>([]);
  const [yedekleniyor, setYedekleniyor] = useState(false);
  const [geriYuklenecek, setGeriYuklenecek] = useState<YedekBilgisi | null>(null);
  const [kontrol, setKontrol] = useState<KontrolSonucu[] | null>(null);
  const [kontrolEdiliyor, setKontrolEdiliyor] = useState(false);
  const [gunluk, setGunluk] = useState<{ yol: string; satirlar: string[] } | null>(null);
  const [yalnizHata, setYalnizHata] = useState(true);

  useEffect(() => {
    window.api["ayar:oku"]().then((a) => { setAyar(a); setKayitli(JSON.stringify(a)); }, (e) => toast.error(hataMesaji(e)));
    // Web'de yedek sunucudadır (bu kanal yok); yalnız masaüstünde istenir
    if (!(window as unknown as { __izinler?: string[] }).__izinler) window.api["uygulama:yedekler"]().then(setYedekler, () => undefined);
  }, []);

  if (!ayar) return null;
  const degisti = JSON.stringify(ayar) !== kayitli;

  const kaydet = async () => {
    try {
      await window.api["ayar:kaydet"](ayar);
      setKayitli(JSON.stringify(ayar));
      toast.success("Ayarlar kaydedildi. Değişiklikler uygulama yeniden başlatılınca geçerli olur.");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const klasorSec = async () => {
    const k = await window.api["dosya:klasorSec"]();
    if (k) setAyar({ ...ayar, kopyaKlasoru: k });
  };

  const yedekAl = async () => {
    setYedekleniyor(true);
    try {
      const y = await window.api["uygulama:yedekAl"]();
      toast.success(`Yedek alındı: ${y.dosya.split(/[\\/]/).pop()}`);
      setYedekler(await window.api["uygulama:yedekler"]());
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setYedekleniyor(false);
    }
  };

  const duzenleme = bilgi.mod === "duzenle";

  const geriYukle = async (y: YedekBilgisi) => {
    try {
      const r = await window.api["uygulama:geriYukle"](y.dosya);
      toast.success(`Geri yüklendi. Önceki hal yedeklendi: ${r.oncekiYedek.split(/[\\/]/).pop()}`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const veriKontrol = async () => {
    setKontrolEdiliyor(true);
    try {
      setKontrol(await window.api["uygulama:veriKontrol"]());
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKontrolEdiliyor(false);
    }
  };
  const gunlukOku = async () => {
    try {
      setGunluk(await window.api["uygulama:gunluk"](1000));
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const gorunenGunluk = (gunluk?.satirlar ?? []).filter((x) => !yalnizHata || /\[(error|warn)\]/.test(x)).reverse();

  // Web (sunucu) sürümünde yedek, görüntüleyici kopyası, günlük klasörü, Python işçisi gibi bilgisayara özel ayarlar yoktur
  // (yedek sunucuda `npm run yedek`/otomatik yedek; ayrıntı docs/yol-haritasi.md). Yalnız görünüm ve sürüm bilgisi gösterilir.
  if (kullaniciIzinleri()) {
    return (
      <AyarKabugu aciklama="Görünüm bu tarayıcıya özeldir. Yedek, kullanıcı ve yetkiler sunucuda yönetilir." bolumler={[
        { id: "gorunum", ad: "Görünüm & Tema", ikon: Palette, icerik: <>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Görünüm</CardTitle>
            <CardDescription>Açık veya koyu mod ve renk teması. Seçim hemen uygulanır.</CardDescription>
          </CardHeader>
          <CardContent><TemaSecici /></CardContent>
        </Card>
        </> },
        { id: "kayitli", ad: "Kayıtlı Görünümler", ikon: Bookmark, icerik: <GorunumYonetimi /> },
        ...(kullaniciIzinleri()?.includes("google.yonet") ? [{ id: "google", ad: "Google Workspace", ikon: Cloud, icerik: <GoogleAyarlari /> }] : []),
        { id: "sistem", ad: "Sistem", ikon: Server, icerik: <>
        <Card>
          <CardHeader><CardTitle className="text-base">Sürüm</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-2 text-sm">
            <span className="text-muted-foreground">Uygulama</span><span>{bilgi.surum}</span>
            <span className="text-muted-foreground">Veritabanı</span><span>{bilgi.vtYolu}</span>
            <span className="text-muted-foreground">Şema sürümü</span><span>{bilgi.vtSurum}</span>
            <span className="text-muted-foreground">Kullanıcı</span><span>{bilgi.kullanici}</span>
          </CardContent>
        </Card>
        {kullaniciIzinleri()?.includes("yedek.yonet") && <WebYedekKarti />}
        {kullaniciIzinleri()?.includes("sistem.kontrol") && <WebKontrolKarti />}
        {kullaniciIzinleri()?.includes("sistem.gunluk") && <WebGunlukKarti />}
        </> },
      ]} />
    );
  }

  return (
    <>
    <AyarKabugu aciklama="Bu bilgisayara özel ayarlar. Görünüm dışındakiler kaydedip uygulamayı yeniden başlatınca geçerli olur." bolumler={[
      { id: "gorunum", ad: "Görünüm & Tema", ikon: Palette, icerik: <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Görünüm</CardTitle>
          <CardDescription>Açık veya koyu mod ve renk teması. Seçim hemen uygulanır; yeniden başlatma gerekmez.</CardDescription>
        </CardHeader>
        <CardContent><TemaSecici /></CardContent>
      </Card>

      </> },
      { id: "kayitli", ad: "Kayıtlı Görünümler", ikon: Bookmark, icerik: <GorunumYonetimi /> },
      { id: "kullanim", ad: "Kullanım & Kopya", ikon: SlidersHorizontal, icerik: <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Kullanım</CardTitle>
          <CardDescription>Düzenleme: kayıtları giren bilgisayar (tek). Görüntüleme: ortak klasördeki son kopyayı salt okunur açar.</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label className="text-xs">Mod</Label>
            <Secim deger={ayar.mod} degisti={(v) => setAyar({ ...ayar, mod: v === "goruntule" ? "goruntule" : "duzenle" })}
              secenekler={[{ deger: "duzenle", etiket: "Düzenleme (ana bilgisayar)" }, { deger: "goruntule", etiket: "Görüntüleme (salt okunur)" }]} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="kullanici" className="text-xs">Kullanıcı adı (denetim izine yazılır)</Label>
            <Input id="kullanici" className="h-8" value={ayar.kullanici} onChange={(e) => setAyar({ ...ayar, kullanici: e.target.value })} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Görüntüleyici kopyası</CardTitle>
          <CardDescription>
            Düzenleme modunda veritabanının bir kopyası bu klasöre belirli aralıklarla ve kapanışta yayınlanır; görüntüleyiciler aynı klasörü seçer.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-[1fr_auto_10rem] items-end gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Ortak klasör</Label>
            <Input className="h-8" readOnly value={ayar.kopyaKlasoru ?? ""} placeholder="Seçilmedi (kopya yayınlanmaz)" />
          </div>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => void klasorSec()}><FolderOpen /> Seç</Button>
            {ayar.kopyaKlasoru && <Button size="sm" variant="ghost" onClick={() => setAyar({ ...ayar, kopyaKlasoru: null })}>Kaldır</Button>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="aralik" className="text-xs">Aralık (dakika)</Label>
            <Input id="aralik" type="number" min={1} className="h-8" value={ayar.kopyaAraligiDk}
              onChange={(e) => setAyar({ ...ayar, kopyaAraligiDk: Number(e.target.value) || 1 })} />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={() => void kaydet()} disabled={!degisti}><Save /> Kaydet</Button>
        {degisti && <span className="text-sm text-amber-600">Kaydedilmemiş değişiklik var</span>}
        {!degisti && kayitli && (
          <span className="flex items-center gap-1 text-sm text-muted-foreground"><RotateCw className="size-3.5" /> Kayıtlı ayarlar yeniden başlatınca geçerli</span>
        )}
      </div>

      </> },
      { id: "yedek", ad: "Yedekler", ikon: Archive, icerik: <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Yerel yedekler</CardTitle>
          <CardDescription>
            Her gün ilk açılışta otomatik yedek alınır; en yeni {ayar.yedekSayisi} yedek saklanır. Geri yüklemeden önce mevcut veritabanının
            yedeği otomatik alınır; yanlışlıkla geri yüklenirse o yedekten dönülebilir.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-end gap-3">
            <div className="w-40 space-y-1">
              <Label htmlFor="yedekSayisi" className="text-xs">Saklanacak yedek</Label>
              <Input id="yedekSayisi" type="number" min={1} className="h-8" value={ayar.yedekSayisi}
                onChange={(e) => setAyar({ ...ayar, yedekSayisi: Number(e.target.value) || 1 })} />
            </div>
            {duzenleme && (
              <Button size="sm" variant="outline" disabled={yedekleniyor} onClick={() => void yedekAl()}><Archive /> Şimdi yedek al</Button>
            )}
          </div>
          <div className="max-h-64 overflow-auto rounded-md border text-sm">
            {yedekler.map((y) => (
              <div key={y.dosya} className="flex justify-between border-b px-3 py-1.5 last:border-0">
                <span className="font-mono text-xs">{y.dosya.split(/[\\/]/).pop()}</span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {new Date(y.zaman).toLocaleString("tr-TR")} · {boyut(y.boyut)}
                  {duzenleme && (
                    <Button size="sm" variant="ghost" className="h-6 px-2" onClick={() => setGeriYuklenecek(y)}><History /> Geri yükle</Button>
                  )}
                </span>
              </div>
            ))}
            {!yedekler.length && <div className="px-3 py-2 text-muted-foreground">Henüz yedek yok.</div>}
          </div>
          <p className="text-xs text-muted-foreground">Veritabanı: <span className="font-mono">{bilgi.vtYolu}</span></p>
        </CardContent>
      </Card>

      </> },
      { id: "bakim", ad: "Kontrol & Günlük", ikon: Wrench, icerik: <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Veri kontrolü</CardTitle>
          <CardDescription>
            SQLite bütünlük ve yabancı anahtar kontrolü ile tutarlılık kuralları (şube/lokasyon başka firmada, çakışan çalışma dönemi,
            bordro satırı tutarları, kilit sırası…). Yalnız okur; düzeltme yapmaz.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button size="sm" variant="outline" disabled={kontrolEdiliyor} onClick={() => void veriKontrol()}><ShieldCheck /> Kontrol et</Button>
          {kontrol && (
            <div className="rounded-md border text-sm">
              {kontrol.map((k) => (
                <div key={k.kod} className="border-b px-3 py-1.5 last:border-0">
                  <div className="flex justify-between gap-3">
                    <span>{k.baslik}</span>
                    <span className={k.adet === 0 ? "text-xs text-muted-foreground" : k.seviye === "HATA" ? "text-xs font-semibold text-destructive" : "text-xs font-semibold text-amber-600"}>
                      {k.adet === 0 ? "temiz" : `${k.adet} ${k.seviye === "HATA" ? "hata" : "uyarı"}`}
                    </span>
                  </div>
                  {k.ornekler.length > 0 && <div className="font-mono text-[11px] text-muted-foreground">{k.ornekler.join(" · ")}</div>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Uygulama günlüğü</CardTitle>
          <CardDescription>Hata ve uyarılar (son 1.000 satır, en yenisi üstte). Destek için günlük dosyası paylaşılabilir; kişisel veri içerebilir.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => void gunlukOku()}><ScrollText /> Günlüğü göster</Button>
            <Button size="sm" variant="ghost" onClick={() => void window.api["uygulama:gunlukGoster"]()}><FolderOpen /> Dosyayı göster</Button>
            {gunluk && (
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={yalnizHata} onChange={(e) => setYalnizHata(e.target.checked)} /> Yalnız hata/uyarı
              </label>
            )}
          </div>
          {gunluk && (
            <div className="max-h-80 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-relaxed">
              {gorunenGunluk.length ? gorunenGunluk.map((x, i) => (
                <div key={i} className={/\[error\]/.test(x) ? "text-destructive" : /\[warn\]/.test(x) ? "text-amber-700 dark:text-amber-400" : ""}>{x}</div>
              )) : <div className="text-muted-foreground">Kayıt yok.</div>}
            </div>
          )}
        </CardContent>
      </Card>

      </> },
      { id: "sistem", ad: "Sistem", ikon: Server, icerik: <SistemKartlari /> },
    ]} />

      <Onay
        acik={!!geriYuklenecek}
        kapat={() => setGeriYuklenecek(null)}
        baslik="Yedek geri yüklensin mi?"
        aciklama={<>
          {geriYuklenecek && new Date(geriYuklenecek.zaman).toLocaleString("tr-TR")} tarihli yedek geri yüklenecek; o tarihten sonra yapılan
          tüm değişiklikler (puantaj, kilit, kartlar) görünmez olur. Mevcut veritabanı önce yedeklenir. Ekran yenilenecek.
        </>}
        onayMetni="Geri yükle"
        onayla={() => geriYuklenecek && geriYukle(geriYuklenecek)}
      />
    </>
  );
}


/* ── Web (sunucu) sürümü: yetkiye bağlı sistem kartları ─────────────────────────────────────────── */
function WebYedekKarti() {
  const [liste, setListe] = useState<YedekBilgisi[]>([]);
  const [mesgul, setMesgul] = useState(false);
  const yukle = () => window.api["uygulama:yedekler"]().then(setListe, (e) => toast.error(hataMesaji(e)));
  useEffect(() => { void yukle(); }, []);
  const al = async () => {
    setMesgul(true);
    try { const y = await window.api["uygulama:yedekAl"](); toast.success(`Yedek alındı: ${y.dosya}`); await yukle(); }
    catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Sunucu yedekleri</CardTitle>
        <CardDescription>Yedekler sunucu bilgisayarında şifreli saklanır (otomatik: gün içinde iki kez). Aşağıda son 30 yedek görünür.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void al()}><Archive /> {mesgul ? "Yedek alınıyor…" : "Şimdi yedek al"}</Button>
        <div className="max-h-60 overflow-auto rounded-md border text-sm">
          {liste.map((y) => (
            <div key={y.dosya} className="flex justify-between gap-3 border-b px-3 py-1.5 last:border-0">
              <span className="font-mono text-xs">{y.dosya}</span>
              <span className="text-xs text-muted-foreground">{new Date(y.zaman).toLocaleString("tr-TR")} · {(y.boyut / 1024 / 1024).toFixed(1)} MB</span>
            </div>
          ))}
          {!liste.length && <div className="px-3 py-2 text-muted-foreground">Yedek bulunamadı (ya da yedek klasörü ayarlı değil).</div>}
        </div>
        <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">
          Geri yükleme tarayıcıdan YAPILMAZ (yanlışlıkla bütün şirket verisini geri almamak için). Sunucu bilgisayarında, <b>geri-koy.cmd</b> aracı
          önce şirkette değişiklik olup olmadığına bakar, tam yedek alır ve eski veriyi saklayarak değiştirir. Ayrıntı: docs/sunucu/yedek-guncelleme.md bölüm 5f.
        </p>
      </CardContent>
    </Card>
  );
}

function WebKontrolKarti() {
  const [kontrol, setKontrol] = useState<KontrolSonucu[] | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const calistir = async () => {
    setMesgul(true);
    try { setKontrol(await window.api["uygulama:veriKontrol"]()); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Veri kontrolü</CardTitle>
        <CardDescription>Tutarlılık kuralları (şube/lokasyon başka firmada, çakışan çalışma dönemi, bordro satırı tutarları, kilit sırası…). Yalnız okur; düzeltme yapmaz.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void calistir()}><ShieldCheck /> Kontrol et</Button>
        {kontrol && (
          <div className="rounded-md border text-sm">
            {kontrol.map((k) => (
              <div key={k.kod} className="border-b px-3 py-1.5 last:border-0">
                <div className="flex justify-between gap-3">
                  <span>{k.baslik}</span>
                  <span className={k.adet === 0 ? "text-xs text-muted-foreground" : k.seviye === "HATA" ? "text-xs font-semibold text-destructive" : "text-xs font-semibold text-amber-600"}>
                    {k.adet === 0 ? "temiz" : `${k.adet} ${k.seviye === "HATA" ? "hata" : "uyarı"}`}
                  </span>
                </div>
                {k.ornekler.length > 0 && <div className="font-mono text-[11px] text-muted-foreground">{k.ornekler.join(" · ")}</div>}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function WebGunlukKarti() {
  const [gunluk, setGunluk] = useState<{ yol: string; satirlar: string[] } | null>(null);
  const [yalnizHata, setYalnizHata] = useState(true);
  const oku = async () => { try { setGunluk(await window.api["uygulama:gunluk"](1000)); } catch (e) { toast.error(hataMesaji(e)); } };
  const gorunen = (gunluk?.satirlar ?? []).filter((x) => !yalnizHata || /"seviye":"(hata|uyari)"/.test(x)).reverse();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Sunucu günlüğü</CardTitle>
        <CardDescription>Son 30 günün en çok 1.000 kaydı, en yenisi üstte; olağan istekler gösterilmez. Parola, belirteç, TC, IBAN, e-posta, telefon, IP ve kullanıcı adları silinir. Görüntüleme denetim izine yazılır.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void oku()}><ScrollText /> Günlüğü göster</Button>
          {gunluk && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={yalnizHata} onChange={(e) => setYalnizHata(e.target.checked)} /> Yalnız hata/uyarı</label>}
        </div>
        {gunluk && (
          <div className="max-h-80 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-relaxed">
            {gorunen.length ? gorunen.map((x, i) => <div key={i} className={/"seviye":"hata"/.test(x) ? "text-destructive" : /"seviye":"uyari"/.test(x) ? "text-amber-700 dark:text-amber-400" : ""}>{x}</div>) : <div className="text-muted-foreground">Kayıt yok.</div>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Ayarlar çerçevesi: solda gruplar (başlık "AYARLAR"), sağda seçili grubun kartları. */
interface AyarBolumu { id: string; ad: string; ikon: LucideIcon; icerik: ReactNode }
function AyarKabugu({ bolumler, aciklama }: { bolumler: AyarBolumu[]; aciklama: string }) {
  const [secili, setSecili] = useState(bolumler[0]!.id);
  const aktif = bolumler.find((b) => b.id === secili) ?? bolumler[0]!;
  return (
    <div className="flex h-full min-h-0">
      <nav aria-label="Ayar grupları" className="w-60 shrink-0 overflow-y-auto border-r p-3">
        <div className="px-2 pb-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase">Ayarlar</div>
        {bolumler.map((b) => (
          <button key={b.id} type="button" onClick={() => setSecili(b.id)} aria-current={b.id === aktif.id ? "page" : undefined}
            className={`flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors ${b.id === aktif.id ? "bg-muted font-semibold" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
            <b.ikon strokeWidth={1.5} className={`size-4 shrink-0 ${b.id === aktif.id ? "text-primary" : ""}`} />
            <span className="truncate">{b.ad}</span>
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-4xl flex-col gap-4 p-6">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{aktif.ad}</h1>
            <p className="text-sm text-muted-foreground">{aciklama}</p>
          </div>
          {aktif.icerik}
        </div>
      </div>
    </div>
  );
}

/**
 * Dosya seçtiren her ekranda açılan kaynak menüsü: "Bu bilgisayardan" ve Veri Kaynakları'nda bağlanmış kaynaklar.
 * Klasör, dosya ve NAS kaynağında içinden dosya seçilir; veritabanı, Google Sheets, e-posta ve API kaynağının son verisi Excel olarak alınır.
 * Kullanılabilir kaynak yoksa menü çıkmaz, doğrudan bilgisayarın dosya penceresi açılır. Dosyayı ekran her zamanki gibi okur; burada kayıt yapılmaz.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, FileText, FolderOpen, Loader2, MonitorUp, RefreshCw } from "lucide-react";
import type { SecilebilirKaynak, SecimListesi } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { bilgisayardanSec, dosyaSeciciKur } from "@/lib/dosya-sec";
import { DurumRozeti, onceki, TUR, zaman } from "@/sayfalar/veri-kaynaklari/ortak";
import { kaynaktanDosya } from "./api-istemci";

const IZINLER = ["kaynak.oku", "kaynak.isle", "alan.tc", "alan.ucret"];
const boyut = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`);
/** Kaynak listesi bu kadar sürede gelmezse pencere beklemeden açılır (tarayıcı da tıklamadan az sonra dosya penceresini açtırmaz). */
const BEKLEME_MS = 700;
const satir = "flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent";

interface Istek { uzantilar: string; coklu: boolean; kaynaklar: SecilebilirKaynak[]; hata: string | null; yukleniyor: boolean; bitir: (d: File[]) => void }

export function DosyaKaynagi() {
  const [istek, setIstek] = useState<Istek | null>(null);
  const acik = useRef<Istek | null>(null);
  useEffect(() => {
    dosyaSeciciKur(async (uzantilar, coklu) => {
      if (!IZINLER.every(islemIzni)) return bilgisayardanSec(uzantilar, coklu);
      const al = window.api["vk:secilebilir"]().then((kaynaklar) => ({ kaynaklar, hata: null }), (e: unknown) => ({ kaynaklar: [] as SecilebilirKaynak[], hata: hataMesaji(e) }));
      const ilk = await Promise.race([al, new Promise<null>((coz) => { setTimeout(() => coz(null), BEKLEME_MS); })]);
      if (ilk && !ilk.kaynaklar.length && !ilk.hata) return bilgisayardanSec(uzantilar, coklu);
      acik.current?.bitir([]);
      return new Promise<File[]>((coz) => {
        const i: Istek = { uzantilar, coklu, kaynaklar: ilk?.kaynaklar ?? [], hata: ilk?.hata ?? null, yukleniyor: !ilk, bitir: (d) => { if (acik.current === i) { acik.current = null; setIstek(null); } coz(d); } };
        acik.current = i; setIstek(i);
        if (!ilk) void al.then((s) => { if (acik.current === i) setIstek({ ...i, ...s, yukleniyor: false }); });
      });
    });
    return () => { dosyaSeciciKur(null); acik.current?.bitir([]); };
  }, []);
  return istek && <Pencere istek={istek} />;
}

function Pencere({ istek }: { istek: Istek }) {
  const { coklu, kaynaklar } = istek;
  const uzantilar = istek.uzantilar.split(",").map((u) => u.trim().replace(/^\./, "").toLowerCase()).filter(Boolean);
  const excelAlir = !uzantilar.length || uzantilar.includes("xlsx");
  const [kaynak, setKaynak] = useState<SecilebilirKaynak | null>(null);
  const [yol, setYol] = useState<string[]>([]);
  const [liste, setListe] = useState<SecimListesi | null>(null);
  const [secili, setSecili] = useState<string[]>([]);
  const [ara, setAra] = useState("");
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const sira = useRef(0);
  useEffect(() => () => { sira.current++; }, []);

  const ac = async (k: SecilebilirKaynak, y: string[]) => {
    const no = ++sira.current;
    setKaynak(k); setYol(y); setListe(null); setSecili([]); setAra(""); setHata(null); setMesgul("Açılıyor");
    try { const l = await window.api["vk:secimDosyalari"](k.id, y.join("/"), uzantilar); if (no === sira.current) setListe(l); }
    catch (e) { if (no === sira.current) setHata(hataMesaji(e)); }
    finally { if (no === sira.current) setMesgul(null); }
  };
  const al = async (k: SecilebilirKaynak, adlar: Array<string | null>) => {
    const no = ++sira.current, dosyalar: File[] = [];
    setHata(null);
    try {
      for (const [i, ad] of adlar.entries()) {
        setMesgul(adlar.length > 1 ? `Alınıyor: ${i + 1} / ${adlar.length}` : "Dosya alınıyor");
        dosyalar.push(await kaynaktanDosya(k.id, ad === null ? null : [...yol, ad].join("/"), uzantilar));
        if (no !== sira.current) return;
      }
      istek.bitir(dosyalar);
    } catch (e) { if (no === sira.current) { setHata(hataMesaji(e)); setMesgul(null); } }
  };
  const geri = () => { if (kaynak && yol.length) void ac(kaynak, yol.slice(0, -1)); else { sira.current++; setKaynak(null); setListe(null); setHata(null); setMesgul(null); } };

  const gorunenHata = hata ?? (kaynak ? null : istek.hata);
  const suz = (ad: string) => ad.toLocaleLowerCase("tr").includes(ara.trim().toLocaleLowerCase("tr"));
  const klasorler = liste?.klasorler.filter(suz) ?? [], dosyalar = liste?.dosyalar.filter((d) => suz(d.ad)) ?? [];
  return (
    <Dialog open onOpenChange={(a) => { if (!a) istek.bitir([]); }}>
      <DialogContent data-dosya-kaynagi className="max-h-[90vh] overflow-auto sm:max-w-xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{kaynak ? [kaynak.ad, ...yol].join(" / ") : "Dosya nereden alınsın?"}</DialogTitle>
          <DialogDescription>{kaynak ? (coklu ? "Almak istediğiniz dosyaları işaretleyin." : "Almak istediğiniz dosyaya tıklayın.") : "Bu bilgisayardan ya da bağlı veri kaynaklarından seçin."}{uzantilar.length ? ` Bu ekran ${uzantilar.join(", ")} alır.` : ""}</DialogDescription>
        </DialogHeader>
        {gorunenHata && <p role="alert" className="text-sm text-destructive">{gorunenHata}</p>}
        {mesgul && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {mesgul}</p>}
        {!kaynak ? (
          <div className="space-y-1">
            <button type="button" autoFocus disabled={!!mesgul} className={`${satir} border font-medium`} onClick={() => { void bilgisayardanSec(istek.uzantilar, coklu).then(istek.bitir); }}><MonitorUp className="size-4 shrink-0" /> Bu bilgisayardan</button>
            {istek.yukleniyor && <p role="status" className="flex items-center gap-2 px-2 pt-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Veri kaynakları getiriliyor</p>}
            {!istek.yukleniyor && !kaynaklar.length && !istek.hata && <p className="px-2 pt-2 text-sm text-muted-foreground">Kullanabileceğiniz veri kaynağı yok.</p>}
            {!!kaynaklar.length && <h3 className="px-2 pt-2 text-xs font-semibold text-muted-foreground">Veri kaynakları</h3>}
            {kaynaklar.map((k) => {
              const I = TUR[k.tur].ikon, engel = k.dosyali ? null : !excelAlir ? "Tablo verir; bu ekran Excel almıyor" : !k.sonVeri ? "Henüz veri çekilmedi; Veri Kaynakları ekranından çekin" : null;
              return (
                <button key={k.id} type="button" disabled={!!mesgul || !!engel} className={satir} onClick={() => void (k.dosyali ? ac(k, []) : al(k, [null]))}>
                  <I className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1"><span className="block truncate">{k.ad}</span><span className="block text-xs text-muted-foreground">{TUR[k.tur].ad}{engel ? ` · ${engel}` : k.dosyali ? "" : ` · son veri: ${onceki(k.sonVeri)}`}</span></span>
                  {(k.durum === "HATA" || k.durum === "CEKIYOR") && <DurumRozeti durum={k.durum} />}
                  {k.dosyali && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <div className="flex gap-1">
              <Button type="button" size="sm" variant="outline" onClick={geri}><ArrowLeft /> Geri</Button>
              <Input aria-label="Dosya ara" className="h-8" placeholder="Bu klasörde ara" value={ara} onChange={(e) => setAra(e.target.value)} />
              <Button type="button" size="sm" variant="outline" disabled={!!mesgul} aria-label="Yenile" title="Yenile" onClick={() => void ac(kaynak, yol)}><RefreshCw /></Button>
            </div>
            <div className="h-72 overflow-auto rounded border p-1">
              {klasorler.map((ad) => <button key={ad} type="button" disabled={!!mesgul} className={satir} onClick={() => void ac(kaynak, [...yol, ad])}><FolderOpen className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{ad}</span></button>)}
              {dosyalar.map((d) => {
                const ic = <><FileText className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate" title={d.ad}>{d.ad}</span><span className="shrink-0 text-xs text-muted-foreground">{zaman(d.degisim)} · {boyut(d.boyut)}</span></>;
                return coklu
                  ? <label key={d.ad} className={`${satir} cursor-pointer`}><Checkbox disabled={!!mesgul} checked={secili.includes(d.ad)} onCheckedChange={(v) => setSecili((s) => (v === true ? [...s, d.ad] : s.filter((x) => x !== d.ad)))} />{ic}</label>
                  : <button key={d.ad} type="button" disabled={!!mesgul} className={satir} onClick={() => void al(kaynak, [d.ad])}>{ic}</button>;
              })}
              {liste && !klasorler.length && !dosyalar.length && <p className="p-2 text-sm text-muted-foreground">{ara.trim() ? "Aramaya uyan dosya yok." : "Burada bu ekranın alabileceği dosya yok."}</p>}
            </div>
            {liste?.kisaltildi && <p className="text-xs text-muted-foreground">Klasörde çok dosya var; en yeni 500 dosya gösteriliyor.</p>}
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => istek.bitir([])}>Vazgeç</Button>
          {kaynak && coklu && <Button type="button" size="sm" disabled={!secili.length || !!mesgul} onClick={() => void al(kaynak, secili)}>Seçilenleri al{secili.length ? ` (${secili.length})` : ""}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

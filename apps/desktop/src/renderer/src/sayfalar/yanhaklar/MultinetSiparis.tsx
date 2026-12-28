/**
 * Multinet: ek yükleme türleri, sipariş ve fatura takibi, bakiye raporu karşılaştırması ve tarife girişi (yalnız web / sunucu sürümü).
 * Ek yükleme öneridir, onaylanınca bakiye defterine yazılır; bordroya yansımaz. Sipariş ve fatura Multinet sitesinden elle girilir.
 * Bakiye raporu saklanmaz: kartta muhasebenin benzin yüklemesi de durduğu için mahsup buradan yazılmaz.
 */
import { AramaIkonu } from "@/components/AramaIkonu";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { Check, FileSpreadsheet, Pencil, Plus, Trash2, Undo2, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type {
  MultinetBakiyeRaporu, MultinetSiparis, MultinetSiparisOzeti, YanHakTarifeGirdi, YemekEkSatiri, YemekEkTuru,
} from "../../../../shared/api";
import type { MultinetKartSatiri } from "@bordro/db/tipler";
import { islemIzni } from "../../lib/alan-izin";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart, OrnekTablo } from "./YanHaklarOrtak";
import { useVeriTazele } from "@/lib/tazele";

const AY = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
export const EK_TUR_AD: Record<YemekEkTuru, string> = {
  FARK: "Tarife farkı", EK: "Ek yükleme", LIMIT: "Limit yükleme", PRIM: "Prim", HAFTASONU: "Hafta sonu", MAGAZACILIK_GUNU: "Mağazacılık Günü", GUN_TAMAMLAMA: "Gün tamamlama", IL_DISI: "İl dışı",
};
const TUR_AD: Record<string, string> = { ANA: "Ana yükleme", ...EK_TUR_AD };
const secenekler = (o: Record<string, string>) => Object.entries(o).map(([deger, etiket]) => ({ deger, etiket }));
const HAFTASONU_GUNLUK = 45_400;       // AÇIK: kural ve saat eşiği kesinleşmedi, yalnız ilk değer
const tl = (kurus: number) => kurustanMetin(kurus) || "0,00";
const tarih = (t: string | null) => (t ? t.split("-").reverse().join(".") : "—");
const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const kucuk = (s: string) => s.toLocaleLowerCase("tr-TR");
/** Boş metin null; okunamayan ya da eksi tutar hata verir. */
const kurusOku = (m: string): number | null => {
  if (!m.trim()) return null;
  const k = metindenKurus(m);
  if (k < 0) throw new Error("Tutar eksi olamaz");
  return k;
};

function Alan({ ad, not, children }: { ad: string; not?: string; children: ReactNode }) {
  return <label className="block space-y-1 text-xs"><span className="font-medium">{ad}</span>{children}{not && <span className="block text-[11px] text-muted-foreground">{not}</span>}</label>;
}
const Tutar = ({ deger, degisti, yer = "0,00" }: { deger: string; degisti: (m: string) => void; yer?: string }) => (
  <Input inputMode="decimal" className="text-right tabular" value={deger} placeholder={yer} onChange={(e) => degisti(e.target.value)} />
);

/* ------------------------------------------------------------------ Ek yüklemeler ------------------------------------------------------------------ */
export function EkYuklemeler({ firmaId, yil, ay, saltOkunur, magazaGunlukKurus, lokasyonlar, degisti }: {
  firmaId: number; yil: number; ay: number; saltOkunur: boolean; magazaGunlukKurus: number; lokasyonlar: Map<number, string>; degisti: () => void;
}) {
  const [liste, setListe] = useState<YemekEkSatiri[]>([]);
  const [tur, setTur] = useState<YemekEkTuru | null>(null);
  const [ara, setAra] = useState("");
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [yeni, setYeni] = useState(false);
  const [sil, setSil] = useState(false);
  const yaz = !saltOkunur && islemIzni("multinet.yaz"), onay = !saltOkunur && islemIzni("multinet.onayla");
  const yenile = useCallback(() => {
    setSecili(new Set());
    return window.api["yemek:ekler"](firmaId, yil, ay).then(setListe).catch((e) => { toast.error(hataMesaji(e)); });
  }, [firmaId, yil, ay]);
  useEffect(() => { setListe([]); void yenile(); }, [yenile]);
  useVeriTazele(yenile, { uzak: false });   // satır işaretleri kaydedilmeden tutulur
  const goster = liste.filter((s) => (!tur || s.tur === tur) && kucuk(`${s.ad} ${s.sicilNo ?? ""} ${s.aciklama}`).includes(kucuk(ara.trim())));
  const secilen = goster.filter((s) => secili.has(s.id)), oneri = secilen.filter((s) => s.durum === "ONERI"), onayli = secilen.filter((s) => s.durum === "ONAYLI");
  const topla = (l: YemekEkSatiri[]) => l.reduce((t, s) => t + s.tutarKurus, 0);
  const islem = async (f: () => Promise<string>) => { try { toast.success(await f()); await yenile(); degisti(); } catch (e) { toast.error(hataMesaji(e)); } };
  const onaylilar = liste.filter((s) => s.durum === "ONAYLI");
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Ek yükleme" deger={String(liste.length)} alt={`${new Set(liste.map((s) => s.personelId)).size} kişi`} />
        <KpiKart etiket="Öneri" deger={`${tl(topla(liste) - topla(onaylilar))} ₺`} alt="Onay bekliyor" ton="uyari" />
        <KpiKart etiket="Onaylı" deger={`${tl(topla(onaylilar))} ₺`} alt="Bakiye defterinde" ton="yesil" />
        <KpiKart etiket="Tarife farkı" deger={`${tl(topla(liste.filter((s) => s.tur === "FARK")))} ₺`} alt="Tarife yüklemeden sonra değiştiyse" />
      </div>
      <FiltreCubugu>
        <AramaIkonu yerTutucu="Ad, sicil, açıklama ara..." deger={ara} degisti={setAra} />
        <Secim className="w-44" deger={tur} degisti={(t) => setTur(t as YemekEkTuru | null)} bos="Bütün türler" secenekler={secenekler(EK_TUR_AD)} />
        <div className="flex-1" />
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!yaz} onClick={() => void islem(async () => {
          const r = await window.api["yemek:farkOner"](firmaId, yil, ay);
          return r.eklenen ? `${r.eklenen} kişiye tarife farkı önerildi (${tl(r.toplamKurus)} ₺)` : "Tarife farkı çıkan onaylı yükleme yok";
        })}>Tarife farkını hesapla</Button>
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!yaz} onClick={() => setYeni(true)}><Plus className="size-3.5" /> Ek yükleme ekle</Button>
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!yaz || !oneri.length} onClick={() => setSil(true)}><Trash2 className="size-3.5" /> Sil</Button>
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!onay || !onayli.length}
          onClick={() => void islem(async () => `${await window.api["yemek:ekOnayla"](firmaId, onayli.map((s) => s.id), false)} satırın onayı geri alındı`)}><Undo2 className="size-3.5" /> Onayı geri al</Button>
        <Button size="sm" className="h-7 text-xs" disabled={!onay || !oneri.length}
          onClick={() => void islem(async () => `${await window.api["yemek:ekOnayla"](firmaId, oneri.map((s) => s.id), true)} ek yükleme onaylandı (${tl(topla(oneri))} ₺)`)}><Check className="size-3.5" /> Seçilileri onayla</Button>
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!tur || !islemIzni("multinet.yukle") || !onaylilar.some((s) => s.tur === tur)} title={tur ? "Bu türün onaylı satırlarından yükleme dosyası" : "Önce bir tür seçin; her tür ayrı dosyadır"}
          onClick={() => void window.api["yemek:ekExcel"](firmaId, yil, ay, tur!).then(() => toast.success("Excel hazır"), (e) => toast.error(hataMesaji(e)))}><FileSpreadsheet className="size-3.5" /> Excel</Button>
      </FiltreCubugu>
      <OrnekTablo baslik={`Ek Yüklemeler · ${AY[ay - 1]} ${yil}`}
        basliklar={[{ ad: "" }, { ad: "Sicil" }, { ad: "Personel" }, { ad: "Tür" }, { ad: "Gün", sag: true }, { ad: "Günlük (₺)", sag: true }, { ad: "Tutar (₺)", sag: true }, { ad: "Açıklama" }, { ad: "Durum" }]}
        altBilgi={<>
          <span className="flex items-center gap-3"><button type="button" className="underline" onClick={() => setSecili(secilen.length === goster.length ? new Set() : new Set(goster.map((s) => s.id)))}>{secilen.length === goster.length && goster.length ? "Seçimi kaldır" : "Hepsini seç"}</button>{goster.length} satır · {secilen.length} seçili</span>
          <span>Toplam: <b className="tabular text-foreground">{tl(topla(goster))} ₺</b></span></>}>
        {goster.map((s) => (
          <tr key={s.id} className="hover:bg-accent/40">
            <td className="px-3 py-2"><input type="checkbox" aria-label={`${s.ad} seç`} checked={secili.has(s.id)} onChange={() => setSecili((o) => { const y = new Set(o); if (!y.delete(s.id)) y.add(s.id); return y; })} /></td>
            <td className="px-3 py-2 tabular text-muted-foreground">{s.sicilNo ?? "—"}</td>
            <td className="px-3 py-2 font-medium">{s.ad}</td>
            <td className="px-3 py-2">{EK_TUR_AD[s.tur]}</td>
            <td className="px-3 py-2 text-right tabular">{s.gun ?? "—"}</td>
            <td className="px-3 py-2 text-right tabular">{s.gunlukKurus ? tl(s.gunlukKurus) : "—"}</td>
            <td className="px-3 py-2 text-right tabular font-semibold">{tl(s.tutarKurus)}</td>
            <td className="px-3 py-2 text-muted-foreground">{s.aciklama || "—"}</td>
            <td className="px-3 py-2"><DurumRozeti ton={s.durum === "ONAYLI" ? "yesil" : "uyari"}>{s.durum === "ONAYLI" ? "Onaylı" : "Öneri"}</DurumRozeti></td>
          </tr>
        ))}
        {!goster.length && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">Bu ay için ek yükleme yok.</td></tr>}
      </OrnekTablo>
      {yeni && <EkPenceresi firmaId={firmaId} yil={yil} ay={ay} magazaGunlukKurus={magazaGunlukKurus} lokasyonlar={lokasyonlar} kapat={() => setYeni(false)} eklendi={() => { setYeni(false); void yenile(); }} />}
      <Onay acik={sil} kapat={() => setSil(false)} baslik="Ek yükleme önerilerini sil" aciklama={`${oneri.length} öneri silinecek. Onaylı satırlar silinmez.`}
        onayla={() => islem(async () => `${await window.api["yemek:ekSil"](firmaId, oneri.map((s) => s.id))} öneri silindi`)} />
    </>
  );
}

function EkPenceresi({ firmaId, yil, ay, magazaGunlukKurus, lokasyonlar, kapat, eklendi }: {
  firmaId: number; yil: number; ay: number; magazaGunlukKurus: number; lokasyonlar: Map<number, string>; kapat: () => void; eklendi: () => void;
}) {
  const [kisiler, setKisiler] = useState<MultinetKartSatiri[]>([]);
  const [tur, setTur] = useState<YemekEkTuru>("EK");
  const [gunlu, setGunlu] = useState(true);
  const [gun, setGun] = useState("1");
  const [gunluk, setGunluk] = useState(kurustanMetin(magazaGunlukKurus));
  const [tutar, setTutar] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [ara, setAra] = useState("");
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [mesgul, setMesgul] = useState(false);
  useEffect(() => { window.api["yemek:kartlar"](firmaId).then(setKisiler).catch((e) => toast.error(hataMesaji(e))); }, [firmaId]);
  const goster = useMemo(() => kisiler.filter((k) => kucuk(`${k.ad} ${k.sicilNo ?? ""} ${lokasyonlar.get(k.personelId) ?? ""}`).includes(kucuk(ara.trim()))), [kisiler, ara, lokasyonlar]);
  let kisiBasi = 0;
  try { kisiBasi = gunlu ? Math.trunc(Number(gun) || 0) * (kurusOku(gunluk) ?? 0) : (kurusOku(tutar) ?? 0); } catch { /* yazım sürüyor: tutar geçerli olunca toplam görünür */ }
  const ekle = async () => {
    setMesgul(true);
    try {
      const r = await window.api["yemek:ekEkle"](firmaId, yil, ay, { tur, personelIdler: [...secili], gun: gunlu ? Number(gun) : null, gunlukKurus: gunlu ? kurusOku(gunluk) : null, tutarKurus: gunlu ? null : kurusOku(tutar), aciklama });
      toast.success(`${r.eklenen} kişiye öneri eklendi (${tl(r.toplamKurus)} ₺)`);
      eklendi();
    } catch (e) { toast.error(hataMesaji(e)); setMesgul(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader><DialogTitle>Ek yükleme ekle · {AY[ay - 1]} {yil}</DialogTitle><DialogDescription>Seçilen herkese aynı tutar öneri olarak eklenir. Onaylanmadan deftere ve Excel'e girmez.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Alan ad="Tür"><Secim deger={tur} degisti={(t) => { if (!t) return; setTur(t as YemekEkTuru); setGunluk(kurustanMetin(t === "HAFTASONU" ? HAFTASONU_GUNLUK : magazaGunlukKurus)); }} secenekler={secenekler(EK_TUR_AD)} /></Alan>
          <Alan ad="Hesap"><Secim deger={gunlu ? "GUN" : "TUTAR"} degisti={(d) => setGunlu(d === "GUN")} secenekler={[{ deger: "GUN", etiket: "Gün × günlük" }, { deger: "TUTAR", etiket: "Sabit tutar" }]} /></Alan>
          {gunlu ? <>
            <Alan ad="Gün"><Input type="number" min={1} value={gun} onChange={(e) => setGun(e.target.value)} className="text-right tabular" /></Alan>
            <Alan ad="Günlük (₺)"><Tutar deger={gunluk} degisti={setGunluk} /></Alan>
          </> : <Alan ad="Tutar (₺)"><Tutar deger={tutar} degisti={setTutar} /></Alan>}
        </div>
        {tur === "HAFTASONU" && <BilgiSeridi>Hafta sonu günlük tutarı ve saat sınırı henüz kesinleşmedi. Yüklemeden önce tutarı kontrol edin.</BilgiSeridi>}
        <Alan ad="Açıklama"><Input value={aciklama} maxLength={300} onChange={(e) => setAciklama(e.target.value)} placeholder="Neden yükleniyor?" /></Alan>
        <div className="flex items-center gap-2 text-xs">
          <Input className="h-7 w-56 text-xs" placeholder="Ad, sicil, lokasyon ara..." value={ara} onChange={(e) => setAra(e.target.value)} />
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setSecili((o) => new Set([...o, ...goster.filter((k) => !k.ayrildi).map((k) => k.personelId)]))}>Görünen çalışanları seç</Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={!secili.size} onClick={() => setSecili(new Set())}>Temizle</Button>
        </div>
        <div className="max-h-56 overflow-auto rounded border text-xs">
          {goster.map((k) => (
            <label key={k.personelId} className="flex cursor-pointer items-center gap-2 border-b px-3 py-1.5 last:border-b-0 hover:bg-accent/40">
              <input type="checkbox" checked={secili.has(k.personelId)} onChange={() => setSecili((o) => { const y = new Set(o); if (!y.delete(k.personelId)) y.add(k.personelId); return y; })} />
              <span className="w-16 tabular text-muted-foreground">{k.sicilNo ?? "—"}</span><span className="font-medium">{k.ad}</span>{k.ayrildi && <DurumRozeti>ayrıldı</DurumRozeti>}
              <span className="ml-auto text-muted-foreground">{lokasyonlar.get(k.personelId) ?? ""}</span>
            </label>
          ))}
          {!goster.length && <div className="p-4 text-center text-muted-foreground">Kişi yok.</div>}
        </div>
        <DialogFooter className="items-center">
          <span className="mr-auto text-xs">{secili.size} kişi × {tl(kisiBasi)} = <b className="tabular">{tl(secili.size * kisiBasi)} ₺</b></span>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul || !secili.size || !kisiBasi} onClick={() => void ekle()}>Öneri olarak ekle</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Sipariş & fatura ------------------------------------------------------------------ */
export function SiparisFatura({ firmaId, yil, ay, saltOkunur }: { firmaId: number; yil: number; ay: number; saltOkunur: boolean }) {
  const [veri, setVeri] = useState<MultinetSiparisOzeti>({ siparisler: [], listeler: [] });
  const [duzen, setDuzen] = useState<MultinetSiparis | "yeni" | null>(null);
  const [sil, setSil] = useState<MultinetSiparis | null>(null);
  const yaz = !saltOkunur && islemIzni("multinet.yaz");
  const yenile = useCallback(() => window.api["yemek:siparisler"](firmaId, yil).then(setVeri).catch((e) => { toast.error(hataMesaji(e)); }), [firmaId, yil]);
  useEffect(() => { setVeri({ siparisler: [], listeler: [] }); void yenile(); }, [yenile]);
  useVeriTazele(yenile);
  const ozet = useMemo(() => {
    const m = new Map<string, { ay: number; tur: string; liste: number; siparis: number; fatura: number; faturasiz: number }>();
    const al = (a: number, t: string) => { const k = `${a}|${t}`, x = m.get(k) ?? { ay: a, tur: t, liste: 0, siparis: 0, fatura: 0, faturasiz: 0 }; m.set(k, x); return x; };
    for (const l of veri.listeler) al(l.ay, l.tur).liste += l.kurus;
    for (const s of veri.siparisler) { const x = al(s.ay, s.tur); x.siparis += s.tutarKurus; x.fatura += s.faturaKurus ?? 0; if (s.faturaKurus === null) x.faturasiz++; }
    const sira = Object.keys(TUR_AD);
    return [...m.values()].sort((a, b) => b.ay - a.ay || sira.indexOf(a.tur) - sira.indexOf(b.tur));
  }, [veri]);
  const top = (f: (s: MultinetSiparis) => number) => veri.siparisler.reduce((t, s) => t + f(s), 0);
  const uyumsuz = ozet.filter((x) => x.liste !== x.siparis).length;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket={`Sipariş ${yil}`} deger={`${tl(top((s) => s.tutarKurus))} ₺`} alt={`${veri.siparisler.length} sipariş`} />
        <KpiKart etiket="Fatura" deger={`${tl(top((s) => s.faturaKurus ?? 0))} ₺`} alt={`${veri.siparisler.filter((s) => s.faturaKurus === null).length} siparişin faturası girilmedi`} />
        <KpiKart etiket="Kalan ödeme" deger={`${tl(top((s) => (s.faturaKurus ?? 0) - (s.odenenKurus ?? 0)))} ₺`} alt="Fatura − ödenen" ton="uyari" />
        <KpiKart etiket="Tutmayan yükleme" deger={String(uyumsuz)} alt="Onaylı liste ile sipariş farklı" ton={uyumsuz ? "tehlike" : "yesil"} />
      </div>
      <FiltreCubugu>
        <span className="text-muted-foreground">Bu firmanın Multinet sitesindeki siparişleri ve faturaları. Her firma ayrı takip edilir.</span>
        <div className="flex-1" />
        <Button size="sm" className="h-7 text-xs" disabled={!yaz} onClick={() => setDuzen("yeni")}><Plus className="size-3.5" /> Sipariş ekle</Button>
      </FiltreCubugu>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <OrnekTablo baslik="Liste · sipariş · fatura" basliklar={[{ ad: "Ay" }, { ad: "Tür" }, { ad: "Onaylı liste (₺)", sag: true }, { ad: "Sipariş (₺)", sag: true }, { ad: "Fatura (₺)", sag: true }, { ad: "Durum" }]}>
          {ozet.map((x) => (
            <tr key={`${x.ay}|${x.tur}`}>
              <td className="px-3 py-2">{AY[x.ay - 1]}</td><td className="px-3 py-2">{TUR_AD[x.tur]}</td>
              <td className="px-3 py-2 text-right tabular">{tl(x.liste)}</td><td className="px-3 py-2 text-right tabular">{tl(x.siparis)}</td><td className="px-3 py-2 text-right tabular">{x.fatura ? tl(x.fatura) : "—"}</td>
              <td className="px-3 py-2">{!x.siparis ? <DurumRozeti ton="uyari">Sipariş yok</DurumRozeti> : x.liste !== x.siparis ? <DurumRozeti ton="tehlike">Fark {tl(x.siparis - x.liste)}</DurumRozeti> : x.faturasiz ? <DurumRozeti ton="bilgi">Fatura bekliyor</DurumRozeti> : x.fatura !== x.siparis ? <DurumRozeti ton="bilgi">Fatura farkı {tl(x.fatura - x.siparis)}</DurumRozeti> : <DurumRozeti ton="yesil">Tuttu</DurumRozeti>}</td>
            </tr>
          ))}
          {!ozet.length && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Onaylı yükleme ya da sipariş yok.</td></tr>}
        </OrnekTablo>
        <OrnekTablo baslik="Siparişler" basliklar={[{ ad: "Sipariş no" }, { ad: "Ay / tür" }, { ad: "Tarih" }, { ad: "Aktif" }, { ad: "Tutar (₺)", sag: true }, { ad: "Fatura" }, { ad: "Fatura (₺)", sag: true }, { ad: "Ödenen (₺)", sag: true }, { ad: "" }]}>
          {veri.siparisler.map((s) => (
            <tr key={s.id} className="hover:bg-accent/40">
              <td className="px-3 py-2"><div className="font-medium tabular">{s.siparisNo}</div>{s.aciklama && <div className="text-[11px] text-muted-foreground">{s.aciklama}</div>}</td>
              <td className="px-3 py-2 whitespace-nowrap">{AY[s.ay - 1]}<div className="text-[11px] text-muted-foreground">{TUR_AD[s.tur]}</div></td>
              <td className="px-3 py-2 tabular">{tarih(s.siparisTarihi)}</td><td className="px-3 py-2 tabular">{tarih(s.aktifTarihi)}</td>
              <td className="px-3 py-2 text-right tabular font-semibold">{tl(s.tutarKurus)}</td>
              <td className="px-3 py-2 tabular">{s.faturaNo || "—"}{s.faturaTarihi && <div className="text-[11px] text-muted-foreground">{tarih(s.faturaTarihi)}</div>}</td>
              <td className="px-3 py-2 text-right tabular">{s.faturaKurus === null ? "—" : tl(s.faturaKurus)}</td><td className="px-3 py-2 text-right tabular">{s.odenenKurus === null ? "—" : tl(s.odenenKurus)}</td>
              <td className="px-2 py-2 text-right whitespace-nowrap">
                <Button size="icon" variant="ghost" className="size-7" disabled={!yaz} aria-label={`${s.siparisNo} düzenle`} onClick={() => setDuzen(s)}><Pencil className="size-3.5" /></Button>
                <Button size="icon" variant="ghost" className="size-7" disabled={!yaz} aria-label={`${s.siparisNo} sil`} onClick={() => setSil(s)}><Trash2 className="size-3.5" /></Button>
              </td>
            </tr>
          ))}
          {!veri.siparisler.length && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">Henüz sipariş girilmedi.</td></tr>}
        </OrnekTablo>
      </div>
      {duzen && <SiparisPenceresi firmaId={firmaId} yil={yil} ay={ay} siparis={duzen === "yeni" ? null : duzen} listeler={veri.listeler} kapat={() => setDuzen(null)} kaydedildi={() => { setDuzen(null); void yenile(); }} />}
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Siparişi sil" aciklama={`${sil?.siparisNo ?? ""} numaralı sipariş ve fatura bilgisi silinecek. Multinet sitesindeki sipariş değişmez.`}
        onayla={async () => { try { await window.api["yemek:siparisSil"](firmaId, sil!.id); await yenile(); } catch (e) { toast.error(hataMesaji(e)); } }} />
    </>
  );
}

function SiparisPenceresi({ firmaId, yil, ay, siparis: s, listeler, kapat, kaydedildi }: {
  firmaId: number; yil: number; ay: number; siparis: MultinetSiparis | null; listeler: MultinetSiparisOzeti["listeler"]; kapat: () => void; kaydedildi: () => void;
}) {
  const m = (k: number | null | undefined) => (k == null ? "" : tl(k));
  const listeTutari = (a: number, t: string) => m(listeler.find((l) => l.ay === a && l.tur === t)?.kurus);
  const [f, setF] = useState({
    ay: String(s?.ay ?? ay), tur: s?.tur ?? ("ANA" as MultinetSiparis["tur"]), no: s?.siparisNo ?? "", tarih: s?.siparisTarihi ?? bugun(), aktif: s?.aktifTarihi ?? "", tutar: s ? m(s.tutarKurus) : listeTutari(ay, "ANA"), aciklama: s?.aciklama ?? "",
    faturaNo: s?.faturaNo ?? "", faturaTarihi: s?.faturaTarihi ?? "", fatura: m(s?.faturaKurus), odenen: m(s?.odenenKurus),
  });
  const [mesgul, setMesgul] = useState(false);
  const y = (d: Partial<typeof f>) => setF((o) => ({ ...o, ...d }));
  const donem = (d: { ay?: string; tur?: MultinetSiparis["tur"] }) => { const n = { ...f, ...d }; y({ ...d, ...(s ? {} : { tutar: listeTutari(Number(n.ay), n.tur) }) }); };
  const kaydet = async () => {
    setMesgul(true);
    try {
      await window.api["yemek:siparisKaydet"](firmaId, {
        id: s?.id ?? null, yil, ay: Number(f.ay), tur: f.tur, siparisNo: f.no, siparisTarihi: f.tarih, aktifTarihi: f.aktif || null, tutarKurus: kurusOku(f.tutar) ?? 0, aciklama: f.aciklama,
        faturaNo: f.faturaNo, faturaTarihi: f.faturaTarihi || null, faturaKurus: kurusOku(f.fatura), odenenKurus: kurusOku(f.odenen),
      });
      kaydedildi();
    } catch (e) { toast.error(hataMesaji(e)); setMesgul(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader><DialogTitle>{s ? "Siparişi düzenle" : "Sipariş ekle"}</DialogTitle><DialogDescription>Bilgileri Multinet sitesinden girin. Tutar, seçilen ayın onaylı listesinden gelir.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Alan ad="Yükleme ayı"><Secim deger={f.ay} degisti={(d) => d && donem({ ay: d })} secenekler={AY.map((etiket, i) => ({ deger: String(i + 1), etiket: `${etiket} ${yil}` }))} /></Alan>
          <Alan ad="Tür"><Secim deger={f.tur} degisti={(d) => d && donem({ tur: d as MultinetSiparis["tur"] })} secenekler={secenekler(TUR_AD)} /></Alan>
          <Alan ad="Sipariş no"><Input value={f.no} maxLength={60} onChange={(e) => y({ no: e.target.value })} autoFocus /></Alan>
          <Alan ad="Sipariş tarihi"><Input type="date" value={f.tarih} onChange={(e) => y({ tarih: e.target.value })} /></Alan>
          <Alan ad="Karta geçtiği gün"><Input type="date" value={f.aktif} onChange={(e) => y({ aktif: e.target.value })} /></Alan>
          <Alan ad="Sipariş tutarı (₺)"><Tutar deger={f.tutar} degisti={(tutar) => y({ tutar })} /></Alan>
          <Alan ad="Fatura no"><Input value={f.faturaNo} maxLength={60} onChange={(e) => y({ faturaNo: e.target.value })} /></Alan>
          <Alan ad="Fatura tarihi"><Input type="date" value={f.faturaTarihi} onChange={(e) => y({ faturaTarihi: e.target.value })} /></Alan>
          <Alan ad="Fatura tutarı (₺)"><Tutar deger={f.fatura} degisti={(fatura) => y({ fatura })} yer="Gelmedi" /></Alan>
          <Alan ad="Ödenen (₺)"><Tutar deger={f.odenen} degisti={(odenen) => y({ odenen })} yer="Ödenmedi" /></Alan>
        </div>
        <Alan ad="Açıklama"><Input value={f.aciklama} maxLength={300} onChange={(e) => y({ aciklama: e.target.value })} /></Alan>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button disabled={mesgul || !f.no.trim() || !f.tarih || !f.tutar.trim()} onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Bakiye raporu ------------------------------------------------------------------ */
export function BakiyeRaporu({ firmaId, yil }: { firmaId: number; yil: number }) {
  const [rapor, setRapor] = useState<MultinetBakiyeRaporu | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [ara, setAra] = useState("");
  const [suzgec, setSuzgec] = useState<string | null>(null);
  useEffect(() => setRapor(null), [firmaId, yil]);
  const sec = async () => {
    try {
      const yol = await window.api["dosya:excelSec"]();
      if (!yol) return;
      setMesgul(true);
      setRapor(await window.api["yemek:bakiyeRaporu"](firmaId, yil, yol));
    } catch (e) { toast.error(`Rapor okunamadı: ${hataMesaji(e)}`); } finally { setMesgul(false); }
  };
  const l = rapor?.satirlar ?? [];
  const goster = l.filter((s) => kucuk(`${s.ad ?? ""} ${s.sicilNo}`).includes(kucuk(ara.trim())) && (!suzgec || (suzgec === "YOK" ? !s.ad : suzgec === "AYRILDI" ? s.ayrildi : s.bakiyeKurus > s.yuklenenKurus)));
  return (
    <>
      <FiltreCubugu>
        <AramaIkonu yerTutucu="Ad ya da sicil ara..." deger={ara} degisti={setAra} />
        <Secim className="w-60" deger={suzgec} degisti={setSuzgec} bos="Bütün satırlar" secenekler={[{ deger: "YOK", etiket: "Sicili bulunamayanlar" }, { deger: "AYRILDI", etiket: "Ayrılıp bakiyesi görünenler" }, { deger: "FAZLA", etiket: "Bakiyesi yüklenenden fazla" }]} />
        <div className="flex-1" />
        <Button size="sm" className="h-7 text-xs" disabled={mesgul} onClick={() => void sec()}><Upload className="size-3.5" /> {mesgul ? "Okunuyor…" : "Bakiye raporunu aç"}</Button>
      </FiltreCubugu>
      <BilgiSeridi>Multinet sitesinden indirdiğiniz bakiye raporunu açın (ilk satırda "Sicil No" ve "Bakiye" başlıkları olmalı). Karttaki bakiyeye muhasebenin yüklediği benzin de dahil olduğundan mahsup kendiliğinden yazılmaz. Rapor kaydedilmez, yalnız burada gösterilir.</BilgiSeridi>
      <OrnekTablo baslik={rapor ? `Bakiye raporu · ${rapor.dosya}` : "Bakiye raporu"}
        basliklar={[{ ad: "Sicil" }, { ad: "Personel" }, { ad: "Karttaki bakiye (₺)", sag: true }, { ad: `${yil} yüklenen (₺)`, sag: true }, { ad: "Son işlem" }, { ad: "Durum" }]}
        altBilgi={rapor && <><span>{goster.length} satır{rapor.okunamayan ? ` · ${rapor.okunamayan} satır okunamadı` : ""}</span><span>Toplam bakiye: <b className="tabular text-foreground">{tl(goster.reduce((t, s) => t + s.bakiyeKurus, 0))} ₺</b></span></>}>
        {goster.map((s) => (
          <tr key={s.satir} className="hover:bg-accent/40">
            <td className="px-3 py-2 tabular text-muted-foreground">{s.sicilNo}</td><td className="px-3 py-2 font-medium">{s.ad ?? "—"}</td>
            <td className="px-3 py-2 text-right tabular font-semibold">{tl(s.bakiyeKurus)}</td><td className="px-3 py-2 text-right tabular">{tl(s.yuklenenKurus)}</td><td className="px-3 py-2 tabular text-muted-foreground">{s.sonIslem || "—"}</td>
            <td className="px-3 py-2">{!s.ad ? <DurumRozeti ton="tehlike">Sicil bu firmada yok</DurumRozeti> : s.ayrildi ? <DurumRozeti ton="uyari">Ayrıldı</DurumRozeti> : s.bakiyeKurus > s.yuklenenKurus ? <DurumRozeti ton="bilgi">Yüklenenden fazla</DurumRozeti> : "—"}</td>
          </tr>
        ))}
        {!goster.length && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">{rapor ? "Uygun satır yok." : "Rapor açılmadı."}</td></tr>}
      </OrnekTablo>
    </>
  );
}

/* ------------------------------------------------------------------ Yeni tarife ------------------------------------------------------------------ */
const TARIFE_TURU: Record<string, string> = { "YEMEK|MAGAZA": "Yemek · Mağaza (günlük)", "YEMEK|MERKEZ_DEPO": "Yemek · Merkez / Depo (sabit)", "YOL|ISTANBUL": "Yol · İstanbul", "YOL|ANKARA": "Yol · Ankara", "YOL|IZMIR": "Yol · İzmir", "YOL|BURSA": "Yol · Bursa" };
export function TarifePenceresi({ kapat, kaydedildi, bul }: { kapat: () => void; kaydedildi: () => void; bul: (kalem: string, kod: string) => { gunlukKurus: number; ustSinirKurus: number | null; sabitKurus: number | null; tamAyGun?: number; kapsam?: string } | undefined }) {
  const doldur = (tur: string) => { const [kalem, kod] = tur.split("|") as [string, string], t = bul(kalem, kod); return { tur, tutar: kurustanMetin(t?.sabitKurus ?? t?.gunlukKurus ?? 0), ust: t?.ustSinirKurus ? tl(t.ustSinirKurus) : "", tamAy: t?.tamAyGun ? String(t.tamAyGun) : "", kapsam: t?.kapsam ?? "" }; };
  const [f, setF] = useState(() => ({ ...doldur("YEMEK|MAGAZA"), ay: "" }));
  const [mesgul, setMesgul] = useState(false);
  const yol = f.tur.startsWith("YOL"), sabit = f.tur === "YEMEK|MERKEZ_DEPO";
  const kaydet = async () => {
    setMesgul(true);
    try {
      const [kalem, kod] = f.tur.split("|") as [YanHakTarifeGirdi["kalem"], string], tutar = kurusOku(f.tutar) ?? 0;
      await window.api["yemek:tarifeKaydet"]({
        kalem, grup: (yol ? "" : kod) as YanHakTarifeGirdi["grup"], bolge: (yol ? kod : "") as YanHakTarifeGirdi["bolge"], gecerlilikBas: `${f.ay}-01`, gunlukKurus: sabit ? 0 : tutar, sabitKurus: sabit ? tutar : null,
        ustSinirKurus: yol ? kurusOku(f.ust) : null, tamAyGun: yol && f.tamAy ? Number(f.tamAy) : null, kapsam: yol ? f.kapsam : "",
      });
      toast.success("Tarife kaydedildi. Onaylı yüklemeler değişmedi.");
      kaydedildi();
    } catch (e) { toast.error(hataMesaji(e)); setMesgul(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Yeni tarife</DialogTitle><DialogDescription>Bütün firmalar için geçerlidir. Onaylı aylar değişmez; geriye dönük artışın farkı Ek Yüklemeler'de "Tarife farkını hesapla" ile bulunur.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Alan ad="Tarife"><Secim deger={f.tur} degisti={(t) => t && setF((o) => ({ ...doldur(t), ay: o.ay }))} secenekler={secenekler(TARIFE_TURU)} /></Alan>
          <Alan ad="Geçerli olduğu ilk ay"><Input type="month" value={f.ay} onChange={(e) => setF({ ...f, ay: e.target.value })} /></Alan>
          <Alan ad={sabit ? "Aylık sabit net (₺)" : "Günlük (₺)"}><Tutar deger={f.tutar} degisti={(tutar) => setF({ ...f, tutar })} /></Alan>
          {yol && <Alan ad="Aylık üst sınır (₺)"><Tutar deger={f.ust} degisti={(ust) => setF({ ...f, ust })} yer="Yok" /></Alan>}
          {yol && <Alan ad="Tam ay sayılan gün" not="Bu gün ve üstünde üst sınırın tamamı verilir."><Input type="number" min={1} max={31} value={f.tamAy} onChange={(e) => setF({ ...f, tamAy: e.target.value })} placeholder="Yok" className="text-right tabular" /></Alan>}
          {yol && <Alan ad="Yalnız bu lokasyonlar" not="Virgülle ayırın. Boşsa bölgenin tamamı."><Input value={f.kapsam} maxLength={300} onChange={(e) => setF({ ...f, kapsam: e.target.value })} /></Alan>}
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button disabled={mesgul || !f.ay || !f.tutar.trim()} onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

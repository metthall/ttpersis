/** Prim / İkramiye (yalnız sunucu sürümü): 3 bloklu karşılama ekranı + Mağaza Primleri çalışma alanı. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Banknote, ChevronLeft, ChevronRight, ClipboardList, FileUp, FlaskConical, GitCompare, Globe, History, LayoutDashboard, Map as MapIcon, ReceiptText, Send, SlidersHorizontal, Store, Table2, Target, Undo2, UserCheck, Users, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { PrimAktarimSonucu, PrimAyi, PrimGirisOzeti, PrimHucreSonucu, PrimListeTuru, PrimParametreDonemi } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Serit, type SeritSekme } from "@/components/Serit";
import { PanelDugmesi, PanelKabuk, useSagPanel } from "@/components/SagPanel";
import { DOSYADAN_AL, useDosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { islemIzni } from "@/lib/alan-izin";
import { bekleyenVar, useBekleyenDosya } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { AY_ADI } from "@/lib/donem";
import { kullaniciIzinleri } from "../../moduller";
import { useSaltOkunur } from "../../uygulama";
import { DurumRozeti } from "../yanhaklar/YanHaklarOrtak";
import { DosyaAl } from "./DosyaAl";
import { PrimCalismalari } from "./PrimCalismalari";
import { PrimGiris, type PrimBolumu } from "./PrimGiris";
import { KisiselKotalar } from "./KisiselKotalar";
import { listeYok } from "./listeDurumu";
import { Bos, Kart, tam } from "./ortak";
import { PrimMkd } from "./PrimMkd";
import { PrimOdemeTablosu } from "./PrimOdemeTablosu";
import { PrimParametreleri } from "./PrimParametreleri";
import { PrimAyKilit } from "./PrimAyKilit";
import { BelgeOrtalamasi, BolgeMudurleri, Degisiklikler, Eslestirme, Iade, Magazalar, Online, Ozet, Sayim, type PrimSekmesi } from "./PrimSekmeleri";
import { PrimTablosu } from "./PrimTablosu";
import { primPanelSekmeleri } from "./PrimPanel";
import { Simulasyon } from "./Simulasyon";
import { BOS_SENARYO, type Senaryo } from "./simulasyonHesap";
import { gecmisHaritasi, type PrimGecmisi } from "./tabloSuzgec";
import { useVeriTazele } from "@/lib/tazele";

const ANAHTAR = "prim.donem";
const oncekiAy = (): { yil: number; ay: number } => { const t = new Date(); t.setDate(0); return { yil: t.getFullYear(), ay: t.getMonth() + 1 }; };
const ilkDonem = () => { try { const d = JSON.parse(sessionStorage.getItem(ANAHTAR) ?? "") as { yil: number; ay: number }; if (d.yil && d.ay) return d; } catch { /* ilk açılış */ } return oncekiAy(); };

export default function PrimSayfa() {
  if (kullaniciIzinleri() === null) return <div className="p-8"><Bos>Prim / İkramiye yalnız sunucu sürümünde çalışır.</Bos></div>;
  return <PrimKabuk />;
}

function PrimKabuk() {
  const [bolum, setBolum] = useState<PrimBolumu>(() => (bekleyenVar("prim") ? "magaza" : "giris"));
  const [donem, setDonem] = useState(ilkDonem);
  const [ozet, setOzet] = useState<PrimGirisOzeti | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [hata, setHata] = useState("");
  const ozetYukle = useCallback(async () => {
    setYukleniyor(true);
    try {
      const r = await window.api["prim:ozetler"]();
      setOzet(r);
      setHata("");
    } catch (e) {
      setHata(hataMesaji(e));
    } finally {
      setYukleniyor(false);
    }
  }, []);
  useEffect(() => {
    if (bolum !== "magaza") void ozetYukle();
  }, [bolum, ozetYukle]);
  useVeriTazele(useCallback(() => { if (bolum !== "magaza") void ozetYukle(); }, [bolum, ozetYukle]));

  if (bolum === "giris") {
    return (
      <PrimGiris
        ozet={ozet}
        yukleniyor={yukleniyor}
        hata={hata}
        ac={(hedef, hedefDonem) => {
          if (hedefDonem) setDonem(hedefDonem);
          setBolum(hedef);
        }}
      />
    );
  }
  if (bolum === "ikramiye") return <PrimCalismalari key="ikramiye" tur="IKRAMIYE" geri={() => setBolum("giris")} />;
  if (bolum === "merkezDepo") return <PrimCalismalari key="merkezDepo" tur="MERKEZ_DEPO" geri={() => setBolum("giris")} />;
  return <MagazaIcerik donem={donem} setDonem={setDonem} geri={() => setBolum("giris")} />;
}

function MagazaIcerik({ donem, setDonem, geri }: { donem: { yil: number; ay: number }; setDonem: (d: { yil: number; ay: number }) => void; geri: () => void }) {
  const saltOkunur = useSaltOkunur();
  const [veri, setVeri] = useState<PrimAyi | null>(null);
  const [hata, setHata] = useState("");
  const [sekme, setSekme] = useState<PrimSekmesi>("ozet");
  const [secili, setSecili] = useState<number | null>(null);
  const [mesgul, setMesgul] = useState("");
  const [aktarim, setAktarim] = useState<PrimAktarimSonucu | null>(null);
  const [dosyaAcik, setDosyaAcik] = useState(false), [belgeKota, setBelgeKota] = useState<string | null>(null);
  const dosyadanAl = useDosyadanAl(["primKota"]);
  // Belge Okuyucu'dan gelen kota dosyası: hangi aya alınacağı sorulmadan yazılmaz
  useBekleyenDosya("prim", async (yol) => setBelgeKota(yol));
  const [senaryo, setSenaryo] = useState<Senaryo>(BOS_SENARYO);
  const [gecmis, setGecmis] = useState<PrimGecmisi | null>(null);
  const [onay, setOnay] = useState<"gonder" | "geri" | null>(null);
  const panel = useSagPanel("prim", "kisi", false, true);
  const [taslak, setTaslak] = useState<PrimParametreDonemi["deger"] | null>(null);
  const taslakSurumu = useRef<number | null>(null);
  const istek = useRef(0);
  const { yil, ay } = donem, ad = `${AY_ADI[ay - 1]} ${yil}`;
  const yazmaYetkisi = !saltOkunur && islemIzni("prim.yaz");
  const yaz = yazmaYetkisi && !!veri?.ayModu.acikAlanlar.includes("veriler"), gonderir = !saltOkunur && islemIzni("prim.gonder") && !!veri?.ayModu.acikAlanlar.includes("gonderim");
  const yenile = useCallback(async () => {
    const n = ++istek.current;
    try { const v = await window.api["prim:ay"](yil, ay); if (n === istek.current) { setVeri(v); setHata(""); } } catch (e) { if (n === istek.current) setHata(hataMesaji(e)); }
  }, [yil, ay]);
  useEffect(() => { sessionStorage.setItem(ANAHTAR, JSON.stringify({ yil, ay })); setVeri(null); setSecili(null); setTaslak(null); setSenaryo(BOS_SENARYO); void yenile(); }, [yenile, yil, ay]);
  const gecmisOku = useCallback(async () => { try { const l = await window.api["prim:gecmis"](yil, ay); setGecmis(gecmisHaritasi(l)); } catch (e) { toast.error(`Önceki aylar okunamadı: ${hataMesaji(e)}`); } }, [yil, ay]);
  useEffect(() => { setGecmis(null); void gecmisOku(); }, [gecmisOku]);
  useVeriTazele(useCallback(() => { void yenile(); void gecmisOku(); }, [yenile, gecmisOku]));
  const ayKaydir = (f: number) => { if (taslak && !window.confirm("Kaydedilmemiş parametre taslağını bırakıp ay değiştirmek istiyor musunuz?")) return; const t = new Date(yil, ay - 1 + f, 1); setDonem({ yil: t.getFullYear(), ay: t.getMonth() + 1 }); };
  /** Yalnız değişen kişiyi ve özeti günceller; liste konumu ve odak korunur. */
  const kisiGeldi = useCallback((s: PrimHucreSonucu, id: number) => {
    istek.current++;
    setVeri((v) => v && { ...v, ozet: s.ozet, digerKisiler: v.digerKisiler.filter((k) => k.id !== id || !s.kisi), kisiler: !s.kisi ? v.kisiler.filter((k) => k.personelId !== id) : v.kisiler.some((k) => k.personelId === id) ? v.kisiler.map((k) => (k.personelId === id ? s.kisi! : k)) : [...v.kisiler, s.kisi].sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, "tr")) });
  }, []);
  const calistir = async (metin: string, f: () => Promise<void>) => { setMesgul(metin); try { await f(); await yenile(); } catch (e) { toast.error(hataMesaji(e), { duration: 10_000 }); } finally { setMesgul(""); } };

  const dosyaAl = (tur: PrimListeTuru) => calistir("Dosya okunuyor…", async () => {
    const yol = await window.api["dosya:excelSec"]();
    if (yol) await aktar(yol, tur);
  });
  const aktar = async (yol: string, tur: PrimListeTuru) => {
    const r = await window.api["prim:dosyaAktar"](yil, ay, yol), yok = listeYok(r, tur);
    setAktarim(yok ? { ...r, uyarilar: [yok, ...r.uyarilar] } : r);
  };
  const gecmistenAl = () => calistir("Satış alınıyor…", async () => setAktarim(await window.api["prim:gecmistenAl"](yil, ay)));
  const sablonIndir = (tur: PrimListeTuru) => calistir("Şablon hazırlanıyor…", async () => { const y = await window.api["prim:sablon"](yil, ay, tur); if (y) toast.success(`Şablon indirildi: ${y}`); });
  const kadroAl = () => calistir("Kadro alınıyor…", async () => { const r = await window.api["prim:kadroYenile"](yil, ay); toast.success(`${r.kisi} kişinin görevi, mağazası, ücreti ve prim günü personel listesi ve puantajdan alındı${r.korunan ? `; elle düzenlenen ${r.korunan} kişi korundu` : ""}`); });
  const kapsamDegistir = (grupId: number | null) => calistir("Kapsam güncelleniyor…", async () => {
    if (veri?.ozet.kadroZamani) {
      const r = await window.api["prim:kadroYenile"](yil, ay, grupId);
      toast.success(`Kapsam güncellendi, ${r.kisi} kişinin kadrosu personel listesinden yenilendi`);
    } else {
      await window.api["prim:kapsamSec"](yil, ay, grupId);
      toast.success("Kapsam kaydedildi");
    }
  });
  const gonder = () => calistir("Gönderiliyor…", async () => { const r = await window.api["prim:gonder"](yil, ay); toast.success(`${r.gonderilen} kişinin primi bordroya önerildi${r.degismeyen ? `, ${r.degismeyen} kişinin tutarı değişmedi` : ""}. Aylık Bordro ekranında onay bekliyor.`, { duration: 10_000 }); });
  const geriCek = () => calistir("Geri çekiliyor…", async () => { const n = await window.api["prim:geriCek"](yil, ay); toast.success(n ? `${n} öneri geri çekildi` : "Bekleyen öneri yoktu"); });
  const o = veri?.ozet, durduran = !!o?.kontroller.some((k) => k.seviye === "DURDURUR" && k.adet);
  const kisiAc = (id: number) => { setSecili(id); setSekme("tablo"); };
  const p = veri && { veri, yaz, yenile, kisiAc, git: setSekme };
  const bekleyen = veri?.eslesmeyenler.length ?? 0;
  const ciftBekleyen = veri?.odemeTablosu.filter((x) => x.ciftBordro && !x.paylasimTamam).length ?? 0;
  const mudursuzSayisi = veri?.mudursuzMagazalar.length ?? 0;
  const GRUPLAR: Array<[string, Array<[PrimSekmesi, string]>]> = [
    ["Özet", [["ozet", "Ay özeti"], ["simulasyon", "Simülasyon"]]],
    ["Primler", [["odeme", ciftBekleyen ? `Ödeme tablosu (${ciftBekleyen})` : "Ödeme tablosu"], ["mkd", mudursuzSayisi ? `MKD (${mudursuzSayisi})` : "MKD"], ["tablo", "Prim tablosu"], ["bolge", "Bölge müdürü primi"], ["online", "Online paket"], ["degisiklik", "Değişiklikler"]]],
    ["Kota ve satış", [["magaza", "Mağazalar"], ["kota", "Kişisel kotalar"], ["belge", "Belge ortalaması"], ["iade", "İade raporu"]]],
    ["Ayarlar", [["eslesme", bekleyen ? `Eşleştirme (${bekleyen})` : "Eşleştirme"], ["sayim", "Sayım borcu"], ["parametre", "Parametreler"]]],
  ];

  const parametreYaz = !saltOkunur && islemIzni("prim.parametre") && !!veri?.ayModu.acikAlanlar.includes("parametreler");
  const taslakYaz = (deger: PrimParametreDonemi["deger"] | null) => { if (deger && !taslak) taslakSurumu.current = veri?.ayModu.surum ?? 0; if (!deger) taslakSurumu.current = null; setTaslak(deger); };
  useEffect(() => { if (!yaz) setDosyaAcik(false); if (!gonderir) setOnay(null); }, [yaz, gonderir]);
  const taslagiKaydet = () => calistir("Kurallar kaydediliyor…", async () => {
    if (!taslak || !veri) return;
    await window.api["prim:ayParametreKaydet"](yil, ay, taslak, taslakSurumu.current ?? veri.ayModu.surum);
    setTaslak(null);
    toast.success("Yalnız bu ayın parametreleri kaydedildi");
  });
  const secKisi = veri?.kisiler.find((k) => k.personelId === secili);
  const eylemler = [
    ...(taslak ? [{ ad: "Taslağı at", onClick: () => setTaslak(null) }, ...(parametreYaz ? [{ ad: "Kuralları kaydet", birincil: true, onClick: () => void taslagiKaydet(), devreDisi: !!mesgul }] : [])] : []),
    ...(!taslak && gonderir && !!o?.oneri.bekleyen ? [{ ad: "Geri çek", onClick: () => setOnay("geri" as const), devreDisi: !!mesgul }] : []),
    ...(!taslak && gonderir && o && (o.durum !== "GÖNDERİLDİ" || o.oneri.reddedilen > 0 || o.oneri.geriAlinan > 0) ? [{ ad: "Bordroya öner", birincil: true, onClick: () => setOnay("gonder" as const), devreDisi: !!mesgul || durduran || !o.primliSayisi }] : []),
  ];
  const SEK_IKON: Record<PrimSekmesi, LucideIcon> = { ozet: LayoutDashboard, odeme: Banknote, mkd: UserCheck, tablo: Table2, kota: Target, eslesme: GitCompare, degisiklik: History, magaza: Store, online: Globe, bolge: MapIcon, iade: Undo2, sayim: ClipboardList, parametre: SlidersHorizontal, simulasyon: FlaskConical, belge: ReceiptText };
  const seritSekmeleri: SeritSekme[] = [
    { id: "giris", ad: "Giriş", gruplar: [
      ...(yaz ? [{ ad: "Veri", ogeler: [
        { id: "dosya", ad: "Dosya al", ikon: FileUp, devreDisi: !!mesgul, onClick: () => setDosyaAcik(true) },
        ...(dosyadanAl ? [{ id: "belge", ad: "Belgeden kota al", ikon: DOSYADAN_AL.ikon, devreDisi: !!mesgul, onClick: dosyadanAl }] : []),
        { id: "kadro", ad: "Kadroyu personel listesinden al", ikon: Users, devreDisi: !!mesgul, onClick: () => void kadroAl() },
      ] }] : []),
      ...GRUPLAR.map(([ad, l]) => ({ ad, ogeler: l.map(([k, a]) => ({ id: k, ad: a, ikon: SEK_IKON[k], secili: sekme === k, onClick: () => setSekme(k) })) })),
      ...(gonderir ? [{ ad: "Bordro", ogeler: [
        ...(o?.oneri.bekleyen ? [{ id: "geri", ad: "Öneriyi geri çek", ikon: Undo2, devreDisi: !!mesgul, onClick: () => setOnay("geri" as const) }] : []),
        ...(o && (o.durum !== "GÖNDERİLDİ" || o.oneri.reddedilen > 0 || o.oneri.geriAlinan > 0) ? [{ id: "gonder", ad: "Bordroya öner", ikon: Send, devreDisi: !!mesgul || !!durduran || !o.primliSayisi, onClick: () => setOnay("gonder" as const) }] : []),
      ] }] : []),
    ] },
  ];
  return (
    <PanelKabuk panel={panel} sekmeler={primPanelSekmeleri(veri, gecmis, secili, setSekme, { taslak, degistir: taslakYaz, yazabilir: parametreYaz })} baglam={secKisi ? <b>{secKisi.adSoyad}</b> : <span className="text-muted-foreground">{ad}</span>} eylemler={eylemler} genislik={300} className="h-full">
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 py-2">
      <Serit anahtar="prim" sekmeler={seritSekmeleri}
        sol={<div className="mr-2 flex items-center gap-1.5">
          <Button size="icon" variant="ghost" className="size-6" title="Prim / İkramiye ana ekranına dön" aria-label="Prim / İkramiye ana ekranına dön" onClick={geri}><ArrowLeft /></Button>
          <Store className="size-4 text-primary" /><b className="text-sm">Mağaza Primleri</b>
          <Button size="icon" variant="outline" className="size-6" aria-label="Önceki ay" onClick={() => ayKaydir(-1)}><ChevronLeft /></Button>
          <span className="w-28 text-center text-xs font-medium" data-prim-donem>{ad}</span>
          <Button size="icon" variant="outline" className="size-6" aria-label="Sonraki ay" onClick={() => ayKaydir(1)}><ChevronRight /></Button>
          {!!veri?.lokasyonGruplari.length && (
            <select
              aria-label="Operasyon kapsamı"
              className="ml-1 h-6 max-w-60 rounded-md border border-input bg-background px-1.5 text-xs"
              disabled={!yaz || !!mesgul}
              value={o?.lokasyonGrupId ?? ""}
              onChange={(e) => void kapsamDegistir(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Tüm lokasyonlar</option>
              {veri.lokasyonGruplari.map((g) => (
                <option key={g.id} value={g.id} disabled={g.uyeSayisi === 0 && o?.lokasyonGrupId !== g.id}>
                  {g.tipKod === "OPERASYON" ? g.ad : `${g.tipAd}: ${g.ad}`} ({g.uyeSayisi === 0 ? "0 — lokasyon ekleyin" : g.uyeSayisi})
                </option>
              ))}
            </select>
          )}
        </div>}
        sag={<div className="mr-1 flex items-center gap-1.5">
          {o && o.durum !== "YOK" && <DurumRozeti ton={o.durum === "GÖNDERİLDİ" ? "bilgi" : "notr"}>{o.durum === "GÖNDERİLDİ" ? "Bordroya gönderildi" : "Taslak"}</DurumRozeti>}
          {!!o?.oneri.bekleyen && <DurumRozeti ton="uyari">{o.oneri.bekleyen} kişi bordro onayı bekliyor</DurumRozeti>}
          {!!o?.oneri.onayli && <DurumRozeti ton="yesil">{o.oneri.onayli} kişi onaylandı</DurumRozeti>}
          {!!o?.oneri.reddedilen && <DurumRozeti ton="tehlike">{o.oneri.reddedilen} öneri reddedildi</DurumRozeti>}
          {!!o?.oneri.geriAlinan && <DurumRozeti>{o.oneri.geriAlinan} kişi geri alındı</DurumRozeti>}
          {mesgul && <span className="text-xs text-muted-foreground" role="status">{mesgul}</span>}
          <PanelDugmesi panel={panel} /></div>} />
      {veri && <PrimAyKilit key={`${yil}-${ay}`} veri={veri} veriYetkisi={yazmaYetkisi} parametreYetkisi={!saltOkunur && islemIzni("prim.parametre")} gonderimYetkisi={!saltOkunur && islemIzni("prim.gonder")} kayitsizDegisiklik={!!taslak} yenile={async () => { setTaslak(null); await yenile(); }} />}
      {belgeKota && yaz && <div role="status" className="flex flex-wrap items-center gap-2 rounded border border-primary/40 bg-primary/5 px-3 py-2 text-sm" data-belge-kota>
        <span className="flex-1">Belge Okuyucu'dan kişisel kota dosyası geldi. Ay farklıysa önce yukarıdan değiştirin.</span>
        <Button size="sm" variant="ghost" onClick={() => { setBelgeKota(null); toast.info("Kota alınmadı. Belge Okuyucu'nun Biten sekmesinden belgeyi yeniden açabilirsiniz"); }}>Vazgeç</Button>
        <Button size="sm" disabled={!!mesgul} onClick={() => void calistir("Dosya okunuyor…", async () => { await aktar(belgeKota, "kisisel"); setBelgeKota(null); })}>{ad} ayına al</Button>
      </div>}
      {hata ? <Kart><Bos>{hata}</Bos></Kart> : !veri || !p ? <Kart><Bos>Hesaplanıyor…</Bos></Kart>
        : sekme === "parametre" ? <PrimParametreleri veri={veri} yaz={parametreYaz} degisti={yenile} taslak={taslak} taslakDegisti={taslakYaz} baslangicSurumu={taslakSurumu.current ?? veri.ayModu.surum} />
        : sekme === "sayim" ? <Sayim {...p} />
        : !veri.magazalar.length && !veri.kisiler.length ? (
          <Kart baslik={`${ad} için henüz veri yok`}>
            <ol className="list-decimal space-y-2 px-9 py-4 text-sm">
              <li>Ayın satış raporunu <b>Satış Geçmişi</b> ekranından yükleyip onaylayın.</li>
              <li><b>Dosya al</b> penceresinde önce satışı alın. Satış, iade, mağaza cirosu ve belge ortalaması Satış Geçmişi'nden gelir.</li>
              <li>Aynı pencereden mağaza kotası, kişisel kota ve online paket listelerini ekleyin. Her listenin boş şablonu yanındaki düğmeyle iner. Online paket ve sayım listesi sonradan da eklenebilir.</li>
              <li><b>Kadroyu personel listesinden al</b> ile görev, mağaza, ücret ve prim günlerini getirin.</li>
            </ol>
            {yaz && <div className="flex gap-2 border-t px-4 py-3"><Button size="sm" disabled={!!mesgul} onClick={() => setDosyaAcik(true)}><FileUp /> Dosya al</Button><Button size="sm" variant="outline" disabled={!!mesgul} onClick={() => void kadroAl()}><Users /> Kadroyu personel listesinden al</Button></div>}
          </Kart>)
        : sekme === "simulasyon" ? <Simulasyon veri={veri} senaryo={senaryo} degistir={setSenaryo} kisiAc={kisiAc} /> : sekme === "belge" ? <BelgeOrtalamasi {...p} />
        : sekme === "ozet" ? <Ozet {...p} /> : sekme === "odeme" ? <PrimOdemeTablosu veri={veri} yaz={yaz} gonderir={gonderir} gonderAc={() => setOnay("gonder")} yenile={yenile} kisiAc={kisiAc} /> : sekme === "mkd" ? <PrimMkd veri={veri} yaz={yaz} yenile={yenile} kisiAc={kisiAc} /> : sekme === "tablo" ? <PrimTablosu veri={veri} gecmis={gecmis} yaz={yaz} secili={secili} sec={setSecili} panelAc={() => panel.satirdan("kisi")} kisiGeldi={kisiGeldi} yenile={yenile} />
        : sekme === "kota" ? <KisiselKotalar veri={veri} yaz={yaz} kisiAc={kisiAc} kisiGeldi={kisiGeldi} eslestirmeyeGit={() => setSekme("eslesme")} />
        : sekme === "eslesme" ? <Eslestirme {...p} /> : sekme === "degisiklik" ? <Degisiklikler {...p} /> : sekme === "magaza" ? <Magazalar {...p} />
        : sekme === "online" ? <Online {...p} /> : sekme === "bolge" ? <BolgeMudurleri {...p} /> : <Iade {...p} />}

      <Onay acik={!!onay} kapat={() => setOnay(null)} onayMetni={onay === "geri" ? "Geri çek" : "Bordroya öner"} onayla={onay === "geri" ? geriCek : gonder}
        baslik={onay === "geri" ? "Bekleyen öneriler geri çekilsin mi?" : `${ad} primleri bordroya önerilsin mi?`}
        aciklama={onay === "geri" ? "Yalnız henüz onaylanmamış öneriler geri çekilir. Onaylananları Aylık Bordro ekranından geri alabilirsiniz." : `${o?.primliSayisi ?? 0} kişi, toplam net ${tam(o?.netKurus ?? 0)} TL${o?.sayimKurus ? ` (${tam(o.sayimKurus)} TL sayım kesintisi düşüldü)` : ""}. Bordro, Aylık Bordro ekranında onaylanana kadar değişmez.${o?.kontroller.some((k) => k.adet) ? " Ay özetinde uyarılar var." : ""}`} />
      {dosyaAcik && !aktarim && <DosyaAl veri={veri} ad={ad} mesgul={mesgul} kapat={() => setDosyaAcik(false)} satisAl={() => void gecmistenAl()} dosyaSec={(t) => void dosyaAl(t)} sablon={(t) => void sablonIndir(t)} />}
      <Dialog open={!!aktarim} onOpenChange={(a) => !a && setAktarim(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Veri alındı</DialogTitle><DialogDescription>{aktarim?.dosya} · {ad}</DialogDescription></DialogHeader>
          <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr className="border-b"><th className="py-1.5 text-left font-medium">Liste</th>{["Yeni", "Değişen", "Aynı", "Silinen"].map((b) => <th key={b} className="py-1.5 text-right font-medium">{b}</th>)}</tr></thead>
            <tbody>{aktarim?.sayfalar.map((s) => <tr key={s.baslik} className="border-b"><td className="py-1.5">{s.baslik}</td>{[s.yeni, s.degisen, s.ayni, s.silinen].map((n, i) => <td key={i} className="py-1.5 text-right tabular">{n}</td>)}</tr>)}</tbody></table>
          {!!aktarim?.uyarilar.length && <ul className="max-h-48 list-disc space-y-1 overflow-auto pl-5 text-sm text-amber-700 dark:text-amber-400">{aktarim.uyarilar.map((u) => <li key={u}>{u}</li>)}</ul>}
          <DialogFooter>{bekleyen > 0 && <Button variant="outline" onClick={() => { setAktarim(null); setDosyaAcik(false); setSekme("eslesme"); }}>Bekleyen {bekleyen} satırı eşleştir</Button>}<Button onClick={() => setAktarim(null)}>Tamam</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </PanelKabuk>
  );
}

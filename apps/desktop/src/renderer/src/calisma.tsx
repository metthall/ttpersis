/**
 * Çalışma bağlamı: üst çubukta seçilen firma (bu bilgisayarda hatırlanır) ve modüller arası geçiş.
 * Personel, tanımlar ve ileride bordro ekranları bu firmaya göre çalışır.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Firma, IceTur } from "../../shared/api";
import type { BelgeHedef } from "@bordro/db/belge-okuyucu";
import type { ModelSorgusu, SorguGorunumu } from "@bordro/db/veri-modeli";
import { useVeriTazele } from "@/lib/tazele";

/** Asistanın hazırladığı Veri Modeli ekranı. firmaId null: Tüm firmalar. */
export interface HazirSorgu { baslik: string; firmaId: number | null; sorgu: ModelSorgusu; gorunum: SorguGorunumu }

export interface AcilacakBelge { hedefler: readonly BelgeHedef[]; yollar: string[]; /** Özlük kartından gelindiyse o kişi */ kisi?: { id: number; ad: string } }

interface Calisma {
  firmalar: Firma[];
  firma: Firma | null;
  /** Üst çubukta "Tüm firmalar" seçili mi (varsayılan). Bu durumda `firma` null'dır. Tek firma gerektiren ekranlar firma seçtirir. */
  tumFirmalar: boolean;
  /** Genel Gösterim seçimi (üst çubuk): SGK lokasyon (resmi) / Kadro lokasyon (maliyet). Tüm ekranlar bunu izler. */
  gosterim: Gosterim;
  gosterimSec: (g: Gosterim) => void;
  firmaSec: (id: number | null) => void;
  /** En son seçilen tek firma (Tüm firmalar'a dönülse de hatırlanır): firma isteyen ekranlarda öne çıkar. */
  sonFirmaId: number | null;
  firmalariYenile: () => Promise<void>;
  git: (modulId: string) => void;
  /** Komut kutusundan veya Kişi Kartı'ndan seçilen personel: Personel Listesi sayfasında kartını açar. */
  acilacakPersonel: number | null;
  personelAc: (id: number | null) => void;
  /** Kişi Kartı'ndan "Yeni Giriş Yap" ile gelen TC: Personel Listesi'nde İşe Giriş penceresini açar. */
  iseAlinacakTc: string | null;
  tcIleIseAl: (tc: string | null) => void;
  /** Aday panosundan (onayla): Personel Listesi'nde İşe Giriş penceresini ad, soyad ve görev dolu açar; kayıt kullanıcı kaydedene kadar oluşmaz. */
  adaydanIseAl: { ad: string; soyad: string; gorev: string } | null;
  adaydanIseAlAc: (a: { ad: string; soyad: string; gorev: string } | null) => void;
  /** Firmalar veya Kişi Kartları'ndan doğrudan ilgili türde Excel Aktarım açar. */
  acilacakIceTur: IceTur | null;
  excelAktarimAc: (tur: IceTur | null) => void;
  /** "Dosyadan al" düğmesinden: Belge Okuyucu'yu bu hedef ve seçilen dosyalarla açar. */
  acilacakBelge: AcilacakBelge | null;
  belgeOkuyucuAc: (b: AcilacakBelge | null) => void;
  /** Asistandan: Veri Modeli ekranını hazır sorguyla açar. */
  acilacakSorgu: HazirSorgu | null;
  veriModeliAc: (s: HazirSorgu | null) => void;
}

const CalismaBaglami = createContext<Calisma | null>(null);
const ANAHTAR = "bordro.calisma.firma";
const SON_ANAHTAR = "bordro.calisma.sonFirma";

export function CalismaSaglayici({ children, git, yerelSakla = true }: { children: ReactNode; git: (modulId: string) => void; yerelSakla?: boolean }) {
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  // Her açılışta "Tüm firmalar": firma seçimi oturumluktur, kalıcı değildir
  const [firmaId, setFirmaId] = useState<number | null>(() => { if (yerelSakla) { try { localStorage.removeItem(ANAHTAR); } catch { /* yok */ } } return null; });

  const [acilacakPersonel, setAcilacak] = useState<number | null>(null);
  const personelAc = useCallback((id: number | null) => {
    setAcilacak(id);
    if (id !== null) git("personel");
  }, [git]);

  const [adaydanIseAl, setAdaydan] = useState<{ ad: string; soyad: string; gorev: string } | null>(null);
  const adaydanIseAlAc = useCallback((a: { ad: string; soyad: string; gorev: string } | null) => {
    setAdaydan(a);
    if (a !== null) git("personel");
  }, [git]);

  const [iseAlinacakTc, setIseAlinacakTc] = useState<string | null>(null);
  const tcIleIseAl = useCallback((tc: string | null) => {
    setIseAlinacakTc(tc);
    if (tc !== null) git("personel");
  }, [git]);

  const [acilacakIceTur, setAcilacakIceTur] = useState<IceTur | null>(null);
  const excelAktarimAc = useCallback((tur: IceTur | null) => {
    setAcilacakIceTur(tur);
    if (tur !== null) git("iceaktar");
  }, [git]);

  const [acilacakBelge, setAcilacakBelge] = useState<AcilacakBelge | null>(null);
  const belgeOkuyucuAc = useCallback((b: AcilacakBelge | null) => {
    setAcilacakBelge(b);
    if (b !== null) git("belgeOkuyucu");
  }, [git]);

  const [acilacakSorgu, setAcilacakSorgu] = useState<HazirSorgu | null>(null);

  const firmalariYenile = useCallback(async () => {
    const yeni = await window.api["kayit:liste"]("firma", {}, ["kod"]);
    // Değişmeyen firmanın nesnesi korunur: ekranlar `firma` nesnesine bağlıdır, boşuna yeni nesne seçimlerini sıfırlar.
    setFirmalar((eski) => {
      const l = yeni.map((f) => { const e = eski.find((x) => x.id === f.id); return e && JSON.stringify(e) === JSON.stringify(f) ? e : f; });
      return l.length === eski.length && l.every((f, i) => f === eski[i]) ? eski : l;
    });
  }, []);
  useEffect(() => void firmalariYenile().catch(() => undefined), [firmalariYenile]);
  useVeriTazele(firmalariYenile);

  const [sonFirmaId, setSonFirmaId] = useState<number | null>(() => { try { const v = localStorage.getItem(SON_ANAHTAR); return v ? Number(v) : null; } catch { return null; } });
  const firmaSec = useCallback((id: number | null) => {
    setFirmaId(id);
    if (id !== null) setSonFirmaId(id);
    if (!yerelSakla) return;
    try {
      // Anahtar yalnız o anki oturum seçimini yansıtır (web istemcisi okur); açılışta okunup geri yüklenmez
      if (id === null) localStorage.removeItem(ANAHTAR);
      else { localStorage.setItem(ANAHTAR, String(id)); localStorage.setItem(SON_ANAHTAR, String(id)); }
    } catch { /* depolama yoksa yalnız bu oturumda geçerli */ }
  }, [yerelSakla]);

  const veriModeliAc = useCallback((s: HazirSorgu | null) => {
    setAcilacakSorgu(s);
    if (s === null) return;
    if (s.firmaId !== null) firmaSec(s.firmaId);
    git("veriModeli");
  }, [git, firmaSec]);

  const [gosterim, setGosterim] = useState<Gosterim>(() => {
    try { const v = localStorage.getItem(GOSTERIM_ANAHTAR); return v === "sgk" || v === "kadro" ? v : "sgk"; } catch { return "sgk"; }
  });
  const gosterimSec = useCallback((g: Gosterim) => {
    setGosterim(g);
    try { localStorage.setItem(GOSTERIM_ANAHTAR, g); } catch { /* yalnız bu oturumda geçerli */ }
  }, []);

  const deger = useMemo<Calisma>(() => ({
    gosterim, gosterimSec,
    firmalar,
    firma: firmalar.find((f) => f.id === firmaId) ?? null,
    tumFirmalar: !firmalar.some((f) => f.id === firmaId),
    sonFirmaId, firmaSec, firmalariYenile, git, acilacakPersonel, personelAc, iseAlinacakTc, tcIleIseAl, adaydanIseAl, adaydanIseAlAc, acilacakIceTur, excelAktarimAc, acilacakBelge, belgeOkuyucuAc, acilacakSorgu, veriModeliAc,
  }), [gosterim, gosterimSec, firmalar, firmaId, sonFirmaId, firmaSec, firmalariYenile, git, acilacakPersonel, personelAc, iseAlinacakTc, tcIleIseAl, adaydanIseAl, adaydanIseAlAc, acilacakIceTur, excelAktarimAc, acilacakBelge, belgeOkuyucuAc, acilacakSorgu, veriModeliAc]);

  return <CalismaBaglami.Provider value={deger}>{children}</CalismaBaglami.Provider>;
}

/**
 * Alt ağaçtaki ekranları belirli bir firmayla çalıştırır ("Tüm firmalar"da, değerleri firmaya göre ayrı tutulan ekranların bölümleri).
 * Ekran `useCalisma().firma` ile bu firmayı görür; üst çubuktaki gerçek seçim değişmez.
 */
export function FirmaKapsami({ firma, children }: { firma: Firma; children: ReactNode }) {
  const ust = useCalisma();
  const deger = useMemo<Calisma>(() => ({ ...ust, firma, tumFirmalar: false }), [ust, firma]);
  return <CalismaBaglami.Provider value={deger}>{children}</CalismaBaglami.Provider>;
}

export function useCalisma(): Calisma {
  const c = useContext(CalismaBaglami);
  if (!c) throw new Error("CalismaBaglami yok");
  return c;
}

/**
 * Gösterim türü: aynı veri SGK işyerine (resmi liste, bordro, beyanname) ya da kadro lokasyonuna (maliyet, rapor) göre gruplanır.
 * Seçim ekran bazında bu bilgisayarda hatırlanır; ekran kendi varsayılanını verir.
 */
export type Gosterim = "sgk" | "kadro";
const GOSTERIM_ANAHTAR = "bordro.gosterim.genel";
export const GOSTERIM_ETIKET: Record<Gosterim, string> = { sgk: "SGK lokasyon", kadro: "Kadro lokasyon" };

/** Genel Gösterim seçimi (üst çubukta tek ve sabit). Eski çağrı imzası korunur; ekran kimliği/varsayılan artık kullanılmaz. */
export function useGosterim(_ekranId?: string, _varsayilan?: Gosterim): [Gosterim, (g: Gosterim) => void] {
  const { gosterim, gosterimSec } = useCalisma();
  return [gosterim, gosterimSec];
}

/**
 * Ekranın kendi "Tüm firmalar / Seçili firma" anahtarı. Varsayılan üst çubuktaki seçimi izler
 * (firma seçilmemişse Tüm firmalar); ekrandaki anahtar yalnız o ekranda geçerlidir ve üst çubuk firması değişince sıfırlanır.
 */
export function useTumFirmalarSecimi(): [boolean, (v: boolean | ((onceki: boolean) => boolean)) => void] {
  const { firma, tumFirmalar } = useCalisma();
  const [yerel, setYerel] = useState<boolean | null>(null);
  const firmaId = firma?.id ?? null;
  useEffect(() => { setYerel(null); }, [firmaId]);
  const etkin = yerel ?? tumFirmalar;
  const sec = useCallback((v: boolean | ((onceki: boolean) => boolean)) => setYerel(typeof v === "function" ? v(etkin) : v), [etkin]);
  return [etkin, sec];
}

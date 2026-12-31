/**
 * Ana Sayfa — 40 Widget'lı, 12 sütunlu tam genişlik serbest 2D Bento gösterge paneli.
 * - Düzen, seçili rol profili ve kişisel not PostgreSQL'de (`kullanici_ana_duzen`) kullanıcı başına saklanır (yerel yedek: localStorage).
 * - Tembel veri çekimi: yalnız ekranda açık ve kullanıcının yetkisinin yettiği widget'ların veri anahtarları sunucudan istenir.
 * - Düzenle modunda kartlar masaüstünde (>=1200px) herhangi bir boş/dolu (x, y) bloğa sürüklenebilir,
 *   köşeden veya presetlerle boyutlandırılabilir, 4 yönlü oklarla taşınabilir. Otomatik sıkıştırma yapılmaz.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  Calculator, Check, ChevronLeft, ChevronRight, LayoutGrid, Minimize2, Pencil, Plus, RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AnaOzet, AnaOzetAyrinti, AnaWidgetOgesi, AnaWidgetVeriPaketi, DenetimKaydi,
} from "../../../shared/api";
import { KadroOneriUyarisi } from "@/components/KadroOneri";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { islemIzni } from "../lib/alan-izin";
import HizliHesap from "./HizliHesap";
import { AyarDialog } from "./ana-sayfa/AyarDialog";
import {
  IZGARA_BOSLUK_PX, IZGARA_MAX_SATIR, IZGARA_SATIR_PX, IZGARA_SUTUN, boyutHesapla, cakismaCoz, enAltSatir, hucreHesapla, ilkBosKonum,
  yerlesimiSikistir, yerlesimiTamamla, type IzgaraOlcu, type YerlesikOge,
} from "./ana-sayfa/izgara";
import { KatalogCekmecesi } from "./ana-sayfa/KatalogCekmecesi";
import { ROL_PROFILLERI, WIDGET_HARITASI, widgetIzinliMi, yeniOge } from "./ana-sayfa/katalog";
import { AYLAR, type WidgetBaglami, type WidgetId, type WidgetTanimi } from "./ana-sayfa/tipler";
import { WidgetKabuk } from "./ana-sayfa/WidgetKabuk";
import { widgetIcerik } from "./ana-sayfa/widgetlar";

const DONEM_ANAHTARI = "bordro.donem";
const DUZEN_YEDEK_ANAHTARI = "ttpersis.anaSayfa.duzen.v1";

interface SurukleDurumu {
  oid: string;
  aktif: boolean;
  baslangicClientX: number;
  baslangicClientY: number;
  baslangicGridLeft: number;
  baslangicGridTop: number;
  grabOffsetX: number;
  grabOffsetY: number;
  baslangicX: number;
  baslangicY: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
  hedefX: number;
  hedefY: number;
  baslangicGorunen: YerlesikOge<AnaWidgetOgesi>[];
  gizliler: YerlesikOge<AnaWidgetOgesi>[];
}

interface BoyutlaDurumu {
  oid: string;
  x: number;
  y: number;
  baslangicW: number;
  baslangicH: number;
  cardLeft: number;
  cardTop: number;
  minW: number;
  minH: number;
  hedefW: number;
  hedefH: number;
  baslangicGorunen: YerlesikOge<AnaWidgetOgesi>[];
  gizliler: YerlesikOge<AnaWidgetOgesi>[];
}

function izgaraOlcusuOku(el: HTMLElement): IzgaraOlcu {
  const cs = getComputedStyle(el);
  const satirPx = Number.parseFloat(cs.gridAutoRows);
  const sutunBoslukPx = Number.parseFloat(cs.columnGap);
  const satirBoslukPx = Number.parseFloat(cs.rowGap);
  return {
    satirPx: Number.isFinite(satirPx) && satirPx > 0 ? satirPx : IZGARA_SATIR_PX,
    sutunBoslukPx: Number.isFinite(sutunBoslukPx) && sutunBoslukPx >= 0 ? sutunBoslukPx : IZGARA_BOSLUK_PX,
    satirBoslukPx: Number.isFinite(satirBoslukPx) && satirBoslukPx >= 0 ? satirBoslukPx : IZGARA_BOSLUK_PX,
  };
}

function ogeGorunurMu(o: AnaWidgetOgesi): boolean {
  const t = WIDGET_HARITASI[o.wid as WidgetId];
  return Boolean(t && widgetIzinliMi(t));
}

function gorunurAyir(liste: readonly YerlesikOge<AnaWidgetOgesi>[]) {
  const gorunenler: YerlesikOge<AnaWidgetOgesi>[] = [];
  const gizliler: YerlesikOge<AnaWidgetOgesi>[] = [];
  for (const o of liste) {
    if (ogeGorunurMu(o)) gorunenler.push(o);
    else gizliler.push(o);
  }
  return { gorunenler, gizliler };
}

function buAy() {
  const [yil, ay] = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).split("-").map(Number);
  return { yil: yil!, ay: ay! };
}

const cokKullaniciliMod = () => Boolean((window as unknown as { __oturum?: unknown }).__oturum);

function gecerliOgeler(liste: unknown): YerlesikOge<AnaWidgetOgesi>[] {
  if (!Array.isArray(liste)) return [];
  const ham = liste.filter((x): x is AnaWidgetOgesi => {
    if (!x || typeof x !== "object") return false;
    const o = x as Partial<AnaWidgetOgesi>;
    return typeof o.oid === "string" && typeof o.wid === "string" && o.wid in WIDGET_HARITASI;
  }).map((o) => {
    const t = WIDGET_HARITASI[o.wid as WidgetId];
    const w = typeof o.w === "number" && Number.isInteger(o.w) && o.w >= 1 && o.w <= IZGARA_SUTUN ? o.w : t.varsayilan[0];
    const h = typeof o.h === "number" && Number.isInteger(o.h) && o.h >= 1 && o.h <= 3 ? o.h : t.varsayilan[1];
    const xGecerli = typeof o.x === "number" && Number.isInteger(o.x) && o.x >= 1 && o.x + w - 1 <= IZGARA_SUTUN;
    const yGecerli = typeof o.y === "number" && Number.isInteger(o.y) && o.y >= 1 && o.y <= IZGARA_MAX_SATIR;
    return {
      oid: o.oid,
      wid: o.wid,
      w,
      h,
      ...(xGecerli ? { x: o.x } : {}),
      ...(yGecerli ? { y: o.y } : {}),
      ayar: o.ayar && typeof o.ayar === "object" ? { ...t.varsayilanAyar, ...o.ayar } : { ...t.varsayilanAyar },
    };
  });
  return yerlesimiTamamla(ham);
}

function yerelDuzenOku(): { profil: string; duzen: YerlesikOge<AnaWidgetOgesi>[]; notMetin: string } | null {
  if (cokKullaniciliMod()) return null;
  try {
    const ham = localStorage.getItem(DUZEN_YEDEK_ANAHTARI);
    if (!ham) return null;
    const j = JSON.parse(ham) as { profil?: string; duzen?: unknown; notMetin?: string };
    const duzen = gecerliOgeler(j.duzen);
    if (!duzen.length) return null;
    return { profil: typeof j.profil === "string" ? j.profil : "yonetici", duzen, notMetin: typeof j.notMetin === "string" ? j.notMetin : "" };
  } catch {
    return null;
  }
}

export default function AnaSayfa() {
  const { firma, firmalar, firmaSec, git } = useCalisma();
  const [donem, setDonem] = useState(buAy);
  const [profil, setProfil] = useState("yonetici");
  const [ogeler, setOgeler] = useState<YerlesikOge<AnaWidgetOgesi>[]>(() => yerlesimiTamamla(ROL_PROFILLERI[0]!.ogeler));
  const [notMetin, setNotMetin] = useState("");
  const [duzenYuklendi, setDuzenYuklendi] = useState(false);
  const [kayitIzinli, setKayitIzinli] = useState(false);
  const kirliRef = useRef(false);

  const [duzenleModu, setDuzenleModu] = useState(false);
  const [katalogAcik, setKatalogAcik] = useState(false);
  const [ayarOid, setAyarOid] = useState<string | null>(null);
  const [hesapAcik, setHesapAcik] = useState(false);
  const [masaustuIzgara, setMasaustuIzgara] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1200px)").matches : true,
  );

  const [surukle, setSurukle] = useState<SurukleDurumu | null>(null);
  const [boyutla, setBoyutla] = useState<BoyutlaDurumu | null>(null);
  const surukleRef = useRef<SurukleDurumu | null>(null);
  const boyutlaRef = useRef<BoyutlaDurumu | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [ozet, setOzet] = useState<AnaOzet | null>(null);
  const [ayrinti, setAyrinti] = useState<AnaOzetAyrinti | null>(null);
  const [widgetVeri, setWidgetVeri] = useState<AnaWidgetVeriPaketi>({});
  const [kadroOneri, setKadroOneri] = useState(0);
  const [denetimKayitlari, setDenetimKayitlari] = useState<DenetimKaydi[]>([]);
  const [veriSurum, setVeriSurum] = useState(0);

  const kaydetZamanlayici = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pencere genişliği değiştikçe 12 sütunlu serbest masaüstü ızgara durumunu izle
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1200px)");
    const degisti = (e: MediaQueryListEvent) => setMasaustuIzgara(e.matches);
    setMasaustuIzgara(mq.matches);
    mq.addEventListener("change", degisti);
    return () => mq.removeEventListener("change", degisti);
  }, []);

  // Kullanıcıya özel düzen + not yükle (sunucu → yerel yedek; hata durumunda otomatik kayıt açılmaz)
  useEffect(() => {
    let gecerli = true;
    window.api["ozet:duzenGetir"]().then(
      (kayit) => {
        if (!gecerli) return;
        if (kayit && Array.isArray(kayit.duzen) && kayit.duzen.length > 0) {
          const temiz = gecerliOgeler(kayit.duzen);
          if (temiz.length) {
            setProfil(kayit.profil);
            setOgeler(temiz);
            setNotMetin(kayit.notMetin ?? "");
            setKayitIzinli(true);
            setDuzenYuklendi(true);
            return;
          }
        }
        const yerel = yerelDuzenOku();
        if (yerel) {
          setProfil(yerel.profil);
          setOgeler(yerel.duzen);
          setNotMetin(yerel.notMetin);
        }
        setKayitIzinli(true);
        setDuzenYuklendi(true);
      },
      (e) => {
        if (!gecerli) return;
        const yerel = yerelDuzenOku();
        if (yerel) {
          setProfil(yerel.profil);
          setOgeler(yerel.duzen);
          setNotMetin(yerel.notMetin);
          setKayitIzinli(true);
        } else {
          setKayitIzinli(false);
          toast.error(`Kayıtlı düzen yüklenemedi: ${hataMesaji(e)}. Mevcut düzenin üzerine yazılmaması için otomatik kayıt kapalı.`);
        }
        setDuzenYuklendi(true);
      },
    );
    return () => { gecerli = false; };
  }, []);

  // Değişiklikleri yalnız kullanıcı düzenleme yaptıysa kaydet; açılışta ve yükleme hatasında üzerine yazma
  useEffect(() => {
    if (!duzenYuklendi || !kayitIzinli || !kirliRef.current) return;
    if (!cokKullaniciliMod()) {
      try {
        localStorage.setItem(DUZEN_YEDEK_ANAHTARI, JSON.stringify({ profil, duzen: ogeler, notMetin }));
      } catch { /* depo yoksa yok say */ }
    }
    if (kaydetZamanlayici.current) clearTimeout(kaydetZamanlayici.current);
    kaydetZamanlayici.current = setTimeout(() => {
      void window.api["ozet:duzenKaydet"]({ profil, duzen: ogeler, notMetin }).catch((e) => {
        toast.error(`Düzen kaydedilemedi: ${hataMesaji(e)}`);
      });
    }, 650);
    return () => {
      if (kaydetZamanlayici.current) clearTimeout(kaydetZamanlayici.current);
    };
  }, [duzenYuklendi, kayitIzinli, profil, ogeler, notMetin]);

  // Düzenle modundan çıkılınca veya dar ekrana geçilince aktif sürükleme/boyutlandırmayı temizle
  useEffect(() => {
    if (!duzenleModu || !masaustuIzgara) {
      surukleRef.current = null;
      boyutlaRef.current = null;
      setSurukle(null);
      setBoyutla(null);
    }
  }, [duzenleModu, masaustuIzgara]);

  useVeriTazele(() => setVeriSurum((n) => n + 1));

  // Pointer tabanlı sürükleme ve köşeden boyutlandırma global dinleyicileri
  const surukleAktifMi = Boolean(surukle || boyutla);
  useEffect(() => {
    if (!surukleAktifMi) return;

    const hareket = (e: PointerEvent) => {
      const gridEl = gridRef.current;
      if (!gridEl) return;
      const gridRect = gridEl.getBoundingClientRect();
      const olcu = izgaraOlcusuOku(gridEl);

      const s = surukleRef.current;
      if (s) {
        const kaymaX = gridRect.left - s.baslangicGridLeft;
        const kaymaY = gridRect.top - s.baslangicGridTop;
        const dx = (e.clientX - s.baslangicClientX) - kaymaX;
        const dy = (e.clientY - s.baslangicClientY) - kaymaY;
        const aktif = s.aktif || Math.hypot(dx, dy) >= 4;
        const { x: hedefX, y: hedefY } = hucreHesapla(gridRect, e.clientX, e.clientY, s.grabOffsetX, s.grabOffsetY, s.w, olcu);
        const yeni: SurukleDurumu = { ...s, aktif, dx, dy, hedefX, hedefY };
        surukleRef.current = yeni;
        setSurukle(yeni);
        return;
      }

      const b = boyutlaRef.current;
      if (b) {
        const { w: hedefW, h: hedefH } = boyutHesapla(
          gridRect, b.cardLeft, b.cardTop, e.clientX, e.clientY, b.x, b.minW, b.minH, olcu,
        );
        if (hedefW !== b.hedefW || hedefH !== b.hedefH) {
          const yeni: BoyutlaDurumu = { ...b, hedefW, hedefH };
          boyutlaRef.current = yeni;
          setBoyutla(yeni);
        }
      }
    };

    const birak = () => {
      const s = surukleRef.current;
      if (s) {
        surukleRef.current = null;
        setSurukle(null);
        if (s.aktif && (s.hedefX !== s.baslangicX || s.hedefY !== s.baslangicY)) {
          kirliRef.current = true;
          const cozulmus = cakismaCoz(s.baslangicGorunen, s.oid, { x: s.hedefX, y: s.hedefY });
          setOgeler([...cozulmus, ...s.gizliler]);
        }
        return;
      }

      const b = boyutlaRef.current;
      if (b) {
        boyutlaRef.current = null;
        setBoyutla(null);
        if (b.hedefW !== b.baslangicW || b.hedefH !== b.baslangicH) {
          kirliRef.current = true;
          const cozulmus = cakismaCoz(b.baslangicGorunen, b.oid, { w: b.hedefW, h: b.hedefH });
          setOgeler([...cozulmus, ...b.gizliler]);
        }
      }
    };

    const iptal = () => {
      surukleRef.current = null;
      boyutlaRef.current = null;
      setSurukle(null);
      setBoyutla(null);
    };

    const tus = (e: KeyboardEvent) => {
      if (e.key === "Escape") iptal();
    };

    window.addEventListener("pointermove", hareket);
    window.addEventListener("pointerup", birak);
    window.addEventListener("pointercancel", iptal);
    window.addEventListener("blur", iptal);
    window.addEventListener("keydown", tus);
    return () => {
      window.removeEventListener("pointermove", hareket);
      window.removeEventListener("pointerup", birak);
      window.removeEventListener("pointercancel", iptal);
      window.removeEventListener("blur", iptal);
      window.removeEventListener("keydown", tus);
    };
  }, [surukleAktifMi]);

  // Kullanıcının yetkisinin yettiği commit edilmiş aktif widget'lar (RPC hesaplaması yalnız buna bağlıdır)
  const gorunenOgeler = useMemo(
    () => ogeler.filter(ogeGorunurMu),
    [ogeler],
  );

  // Ekranda çizilen anlık yerleşim (sürükleme veya boyutlandırma sırasında canlı önizleme)
  const gorunenEkranOgeleri = useMemo(() => {
    if (surukle?.aktif) {
      return cakismaCoz(surukle.baslangicGorunen, surukle.oid, { x: surukle.hedefX, y: surukle.hedefY });
    }
    if (boyutla) {
      return cakismaCoz(boyutla.baslangicGorunen, boyutla.oid, { w: boyutla.hedefW, h: boyutla.hedefH });
    }
    return gorunenOgeler;
  }, [gorunenOgeler, surukle, boyutla]);

  // Yalnız ekranda açık widget'ların ihtiyaç duyduğu sunucu veri anahtarları
  const gerekliAnahtarlar = useMemo(() => {
    const s = new Set<string>();
    for (const o of gorunenOgeler) {
      const t = WIDGET_HARITASI[o.wid as WidgetId];
      if (!t) continue;
      for (const a of t.veriAnahtarlari) s.add(a);
    }
    return [...s].sort();
  }, [gorunenOgeler]);
  const anahtarImzasi = gerekliAnahtarlar.join(",");

  // Temel firma özeti
  useEffect(() => {
    if (!islemIzni("firma.oku")) return;
    let gecerli = true;
    window.api["ozet:ana"](donem.yil, donem.ay).then(
      (o) => { if (gecerli) setOzet(o); },
      (e) => toast.error(hataMesaji(e)),
    );
    return () => { gecerli = false; };
  }, [donem, veriSurum]);

  // Ayrıntı özeti (maliyet, 6 aylık trend, hareketler)
  useEffect(() => {
    if (!islemIzni("firma.oku")) return;
    let gecerli = true;
    window.api["ozet:ayrinti"](donem.yil, donem.ay, firma?.id ?? null).then(
      (a) => { if (gecerli) setAyrinti(a); },
      () => { if (gecerli) setAyrinti(null); },
    );
    return () => { gecerli = false; };
  }, [donem, firma?.id, veriSurum]);

  // Tembel widget veri paketi
  useEffect(() => {
    if (!islemIzni("firma.oku") || !gerekliAnahtarlar.length) return;
    let gecerli = true;
    window.api["ozet:widgetVeri"](donem.yil, donem.ay, firma?.id ?? null, gerekliAnahtarlar).then(
      (v) => { if (gecerli) setWidgetVeri(v); },
      () => { if (gecerli) setWidgetVeri({}); },
    );
    return () => { gecerli = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [donem.yil, donem.ay, firma?.id, anahtarImzasi, veriSurum]);

  // Kadro öneri sayısı (izin varsa)
  useEffect(() => {
    if (!islemIzni("puantaj.oku") || !islemIzni("lokasyon.oku")) return;
    window.api["puantaj:kadroOnerileri"]().then((l) => setKadroOneri(l.length), () => setKadroOneri(0));
  }, [veriSurum]);

  // Son değişiklikler (yalnız denetim.oku izni ve widget ekrandaysa)
  const denetimAcik = gorunenOgeler.some((o) => o.wid === "son-degisiklikler");
  useEffect(() => {
    if (!denetimAcik || !islemIzni("denetim.oku")) return;
    window.api["denetim:son"](8).then(setDenetimKayitlari, () => setDenetimKayitlari([]));
  }, [denetimAcik, veriSurum]);

  const kaydir = (n: number) => setDonem((d) => {
    const t = d.yil * 12 + d.ay - 1 + n;
    return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
  });

  const donemeGit = useCallback((modul: string) => {
    try { localStorage.setItem(DONEM_ANAHTARI, JSON.stringify(donem)); } catch { /* yok say */ }
    git(modul);
  }, [donem, git]);

  const ogeGuncelle = useCallback((oid: string, yama: Partial<AnaWidgetOgesi>) => {
    kirliRef.current = true;
    setOgeler((prev) => {
      const boyutVeyaKonum = yama.w !== undefined || yama.h !== undefined || yama.x !== undefined || yama.y !== undefined;
      if (!boyutVeyaKonum) {
        return yama.ayar === undefined ? prev : prev.map((x) => (x.oid === oid ? { ...x, ayar: yama.ayar! } : x));
      }
      const { gorunenler, gizliler } = gorunurAyir(prev);
      const cozulmus = cakismaCoz(gorunenler, oid, yama);
      const birlesik = [...cozulmus, ...gizliler];
      return yama.ayar === undefined ? birlesik : birlesik.map((x) => (x.oid === oid ? { ...x, ayar: yama.ayar! } : x));
    });
  }, []);

  const ogeSil = useCallback((oid: string) => {
    kirliRef.current = true;
    setOgeler((prev) => prev.filter((x) => x.oid !== oid));
    toast.success("Widget ekrandan kaldırıldı");
  }, []);

  const ogeYonTasi = useCallback((oid: string, dx: number, dy: number) => {
    kirliRef.current = true;
    setOgeler((prev) => {
      const { gorunenler, gizliler } = gorunurAyir(prev);
      if (masaustuIzgara) {
        const hedef = gorunenler.find((o) => o.oid === oid);
        if (!hedef) return prev;
        return [...cakismaCoz(gorunenler, oid, { x: hedef.x + dx, y: hedef.y + dy }), ...gizliler];
      }
      const idx = gorunenler.findIndex((o) => o.oid === oid);
      const yeniIdx = idx + (dy < 0 ? -1 : 1);
      if (idx < 0 || yeniIdx < 0 || yeniIdx >= gorunenler.length) return prev;
      const a = gorunenler[idx]!;
      const b = gorunenler[yeniIdx]!;
      const takas = gorunenler.map((o) => {
        if (o.oid === a.oid) return { ...o, x: b.x, y: b.y };
        if (o.oid === b.oid) return { ...o, x: a.x, y: a.y };
        return o;
      });
      return [...yerlesimiTamamla(takas), ...gizliler];
    });
  }, [masaustuIzgara]);

  const widgetEkle = useCallback((wid: WidgetId) => {
    kirliRef.current = true;
    setOgeler((prev) => {
      const { gorunenler, gizliler } = gorunurAyir(prev);
      const oge = yeniOge(wid);
      const { x, y } = ilkBosKonum(gorunenler, oge.w, oge.h);
      return [...gorunenler, { ...oge, x, y }, ...gizliler];
    });
    toast.success(`"${WIDGET_HARITASI[wid].ad}" ana ekrana eklendi`);
  }, []);

  const profilYukle = (id: string) => {
    const p = ROL_PROFILLERI.find((x) => x.id === id);
    if (!p) return;
    const oncekiProfil = profil;
    const oncekiOgeler = ogeler;
    kirliRef.current = true;
    setProfil(p.id);
    setOgeler(yerlesimiTamamla(p.ogeler.map((o) => ({ ...o, ayar: { ...o.ayar } }))));
    toast.success(`"${p.ad}" profili yüklendi`, {
      action: {
        label: "Geri al",
        onClick: () => {
          kirliRef.current = true;
          setProfil(oncekiProfil);
          setOgeler(oncekiOgeler);
        },
      },
    });
  };

  const sifirla = () => {
    const p = ROL_PROFILLERI.find((x) => x.id === profil) ?? ROL_PROFILLERI[0]!;
    const oncekiOgeler = ogeler;
    kirliRef.current = true;
    setOgeler(yerlesimiTamamla(p.ogeler.map((o) => ({ ...o, ayar: { ...o.ayar } }))));
    toast.info(`"${p.ad}" varsayılan düzenine döndü`, {
      action: {
        label: "Geri al",
        onClick: () => {
          kirliRef.current = true;
          setOgeler(oncekiOgeler);
        },
      },
    });
  };

  const bosluklariSikistir = () => {
    kirliRef.current = true;
    setOgeler((prev) => {
      const { gorunenler, gizliler } = gorunurAyir(prev);
      return [...yerlesimiSikistir(gorunenler), ...gizliler];
    });
    toast.success("Widget boşlukları sıkıştırıldı");
  };

  const notDegistir = useCallback((yeni: string) => {
    kirliRef.current = true;
    setNotMetin(yeni);
  }, []);

  const surukleBaslat = useCallback((oge: YerlesikOge<AnaWidgetOgesi>, e: ReactPointerEvent<HTMLElement>) => {
    if (!duzenleModu || !masaustuIzgara || e.button !== 0) return;
    const cardEl = (e.currentTarget as HTMLElement).closest(".ana-bento-card") as HTMLElement | null;
    const gridEl = gridRef.current;
    if (!cardEl || !gridEl) return;
    e.preventDefault();
    const cardRect = cardEl.getBoundingClientRect();
    const gridRect = gridEl.getBoundingClientRect();
    const { gorunenler, gizliler } = gorunurAyir(ogeler);
    const durum: SurukleDurumu = {
      oid: oge.oid,
      aktif: false,
      baslangicClientX: e.clientX,
      baslangicClientY: e.clientY,
      baslangicGridLeft: gridRect.left,
      baslangicGridTop: gridRect.top,
      grabOffsetX: e.clientX - cardRect.left,
      grabOffsetY: e.clientY - cardRect.top,
      baslangicX: oge.x,
      baslangicY: oge.y,
      w: oge.w,
      h: oge.h,
      dx: 0,
      dy: 0,
      hedefX: oge.x,
      hedefY: oge.y,
      baslangicGorunen: yerlesimiTamamla(gorunenler),
      gizliler,
    };
    surukleRef.current = durum;
    setSurukle(durum);
  }, [duzenleModu, masaustuIzgara, ogeler]);

  const boyutSurukleBaslat = useCallback((oge: YerlesikOge<AnaWidgetOgesi>, tanim: WidgetTanimi, e: ReactPointerEvent<HTMLElement>) => {
    if (!duzenleModu || !masaustuIzgara || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const cardEl = (e.currentTarget as HTMLElement).closest(".ana-bento-card") as HTMLElement | null;
    if (!cardEl) return;
    const cardRect = cardEl.getBoundingClientRect();
    const minW = Math.max(2, Math.min(...tanim.boyutlar.map((b) => b[0])));
    const minH = Math.min(...tanim.boyutlar.map((b) => b[1]));
    const { gorunenler, gizliler } = gorunurAyir(ogeler);
    const durum: BoyutlaDurumu = {
      oid: oge.oid,
      x: oge.x,
      y: oge.y,
      baslangicW: oge.w,
      baslangicH: oge.h,
      cardLeft: cardRect.left,
      cardTop: cardRect.top,
      minW,
      minH,
      hedefW: oge.w,
      hedefH: oge.h,
      baslangicGorunen: yerlesimiTamamla(gorunenler),
      gizliler,
    };
    boyutlaRef.current = durum;
    setBoyutla(durum);
  }, [duzenleModu, masaustuIzgara, ogeler]);

  const ayAdi = AYLAR[donem.ay - 1]!;
  const baglam: WidgetBaglami = useMemo(() => ({
    donem,
    ayAdi,
    firma,
    firmalar,
    firmaSec,
    git,
    donemeGit,
    hizliHesapAc: () => setHesapAcik(true),
    ozet,
    ayrinti,
    veri: widgetVeri,
    kadroOneriSayisi: kadroOneri,
    denetimKayitlari,
    notMetin,
    notDegistir,
    ogeGuncelle,
    veriyiYenile: () => setVeriSurum((n) => n + 1),
  }), [donem, ayAdi, firma, firmalar, firmaSec, git, donemeGit, ozet, ayrinti, widgetVeri, kadroOneri, denetimKayitlari, notMetin, notDegistir, ogeGuncelle]);

  const ayarOgesi = ayarOid ? ogeler.find((x) => x.oid === ayarOid) ?? null : null;

  const altSatirHam = enAltSatir(gorunenEkranOgeleri);
  const altSatir = surukle?.aktif ? Math.max(altSatirHam, surukle.hedefY + surukle.h - 1) : altSatirHam;
  const satirSayisi = duzenleModu
    ? Math.min(IZGARA_MAX_SATIR, Math.max(altSatir + 2, 6))
    : Math.max(altSatir, 1);
  const kilavuzHucreSayisi = duzenleModu ? IZGARA_SUTUN * Math.min(satirSayisi, 45) : 0;
  const izgaraSatirStil = { "--grid-rows": satirSayisi } as CSSProperties;

  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-3 px-5 py-4", surukleAktifMi && "ana-surukleme-aktif")}>
      <div className="empty:hidden"><KadroOneriUyarisi /></div>

      {/* Üst Başlık ve Araç Çubuğu */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight">{ayAdi} {donem.yil}</h1>
          {firma && (
            <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
              {firma.unvan}
            </span>
          )}
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => kaydir(-1)} aria-label="Önceki ay">
              <ChevronLeft className="size-4" />
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => setDonem(buAy())}>
              Bu ay
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => kaydir(1)} aria-label="Sonraki ay">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => setHesapAcik(true)}>
            <Calculator className="size-3.5" /> Hızlı hesap
          </Button>
          {duzenleModu && (
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={bosluklariSikistir} title="İsteğe bağlı: tüm boşlukları kapatıp üst-soldan diz">
              <Minimize2 className="size-3.5" /> Boşlukları sıkıştır
            </Button>
          )}
          <Button
            size="sm"
            variant={duzenleModu ? "default" : "outline"}
            className="h-8 gap-1.5 text-xs"
            onClick={() => setDuzenleModu((v) => !v)}
          >
            {duzenleModu ? <><Check className="size-3.5" /> Bitti</> : <><Pencil className="size-3.5" /> Düzenle</>}
          </Button>
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setKatalogAcik(true)}>
            <Plus className="size-3.5" /> Widget Kütüphanesi
          </Button>
          <Button size="sm" variant="outline" className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground" onClick={sifirla} title="Seçili profilin varsayılanına dön" aria-label="Seçili profilin varsayılan düzenine dön">
            <RotateCcw className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Rol Profilleri Şeridi */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/70 px-3 py-1.5">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 ana-ince-kaydir">
          <LayoutGrid className="mr-1 size-3.5 shrink-0 text-muted-foreground" />
          {ROL_PROFILLERI.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => profilYukle(p.id)}
              title={p.aciklama}
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                profil === p.id ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent",
              )}
            >
              {p.ad}
            </button>
          ))}
        </div>
        <div className="text-xs tabular text-muted-foreground">
          {gorunenOgeler.length} aktif widget {duzenleModu ? (masaustuIzgara ? "· Kartları istediğiniz boş bloğa sürükleyin veya köşeden boyutlandırın" : "· Yukarı/aşağı oklarla sıralayın veya boyut seçin") : ""}
        </div>
      </div>

      {/* 12 Sütunlu Tam Genişlik Serbest 2D Bento Izgara */}
      <div className={cn("relative w-full", duzenleModu && "ana-duzenle-acik")}>
        {duzenleModu && (
          <div className="ana-bento-guide" style={izgaraSatirStil} aria-hidden="true">
            {Array.from({ length: kilavuzHucreSayisi }, (_, i) => <div key={i} />)}
          </div>
        )}
        <div ref={gridRef} className="ana-bento-grid relative z-10" style={izgaraSatirStil}>
          {surukle?.aktif && (
            <div
              className="ana-bento-hayalet"
              style={{
                "--gx": surukle.hedefX,
                "--gy": surukle.hedefY,
                "--gw": surukle.w,
                "--gh": surukle.h,
              } as CSSProperties}
              aria-hidden="true"
            >
              <span className="rounded-md bg-card/90 px-2 py-1 text-[11px] font-semibold tabular text-primary shadow-sm ring-1 ring-primary/30">
                Sütun {surukle.hedefX}–{surukle.hedefX + surukle.w - 1} · Satır {surukle.hedefY}
              </span>
            </div>
          )}
          {boyutla && (
            <div
              className="ana-bento-hayalet"
              style={{
                "--gx": boyutla.x,
                "--gy": boyutla.y,
                "--gw": boyutla.hedefW,
                "--gh": boyutla.hedefH,
              } as CSSProperties}
              aria-hidden="true"
            >
              <span className="rounded-md bg-card/90 px-2 py-1 text-[11px] font-semibold tabular text-primary shadow-sm ring-1 ring-primary/30">
                {boyutla.hedefW}×{boyutla.hedefH}
              </span>
            </div>
          )}
          {gorunenEkranOgeleri.map((oge, idx) => {
            const tanim = WIDGET_HARITASI[oge.wid as WidgetId];
            if (!tanim) return null;
            const buSurukleniyor = Boolean(surukle?.aktif && surukle.oid === oge.oid);
            const buBoyutlaniyor = boyutla?.oid === oge.oid;
            const kartX = buSurukleniyor ? surukle!.baslangicX : oge.x;
            const kartY = buSurukleniyor ? surukle!.baslangicY : oge.y;
            const onayRozet = oge.wid === "onay-kuyrugu"
              ? (() => {
                  const adet = (widgetVeri.onayKuyrugu?.toplam ?? 0) + kadroOneri;
                  return adet > 0 ? (
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold tabular text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      {adet}
                    </span>
                  ) : null;
                })()
              : null;

            return (
              <WidgetKabuk
                key={oge.oid}
                oge={oge}
                tanim={tanim}
                x={kartX}
                y={kartY}
                duzenleModu={duzenleModu}
                masaustuIzgara={masaustuIzgara}
                ilk={idx === 0}
                son={idx === gorunenEkranOgeleri.length - 1}
                surukleniyor={buSurukleniyor}
                suruklemeOfset={buSurukleniyor ? { dx: surukle!.dx, dy: surukle!.dy } : null}
                boyutlaniyor={buBoyutlaniyor}
                ustRozet={onayRozet}
                onBoyut={(w, h) => ogeGuncelle(oge.oid, { w, h })}
                onYonTasi={(dx, dy) => ogeYonTasi(oge.oid, dx, dy)}
                onAyar={() => setAyarOid(oge.oid)}
                onSil={() => ogeSil(oge.oid)}
                onSurukleBasla={(e) => surukleBaslat(oge, e)}
                onBoyutSurukleBasla={(e) => boyutSurukleBaslat(oge, tanim, e)}
              >
                {widgetIcerik(oge, baglam)}
              </WidgetKabuk>
            );
          })}
        </div>
        {!gorunenOgeler.length && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card p-10 text-center">
            <p className="text-sm text-muted-foreground">Ana ekranınızda henüz görünür widget yok.</p>
            <Button size="sm" onClick={() => setKatalogAcik(true)} className="gap-1.5">
              <Plus className="size-4" /> Widget Kütüphanesini Aç
            </Button>
          </div>
        )}
      </div>

      <KatalogCekmecesi
        acik={katalogAcik}
        kapat={() => setKatalogAcik(false)}
        mevcutOgeler={ogeler}
        onEkle={widgetEkle}
      />

      <AyarDialog
        oge={ayarOgesi}
        kapat={() => setAyarOid(null)}
        onKaydet={ogeGuncelle}
        onKaldir={ogeSil}
      />

      <Dialog open={hesapAcik} onOpenChange={setHesapAcik}>
        <DialogContent aria-describedby={undefined} className="max-h-[90vh] overflow-y-auto p-3 pt-12 sm:max-w-3xl">
          <DialogTitle className="sr-only">Hızlı hesap</DialogTitle>
          <HizliHesap />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Persis AI iki aşamalı sohbet ekranı:
 * - Boş sohbette giriş kutusu ve hızlı öneriler ekranın ortasındadır.
 * - İlk mesajla veya geçmiş sohbet seçilince giriş kutusu alta iner, konuşma ortada akar,
 *   sağda açılıp kapanabilen Bağlam & Kaynaklar çekmecesi görünür.
 */
import { forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ArrowUp, Check, Copy, ExternalLink, FileCode2, FileSpreadsheet, FileText, FileType, ImagePlus, Loader2, Paperclip, Plus, ShieldCheck, Sparkles, Square, SquareArrowOutUpRight, X } from "lucide-react";
import { toast } from "sonner";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { goruntuEkle, type EklenenGoruntu } from "@/lib/goruntu-ekle";
import { anaDurumTazele, anaPencereAcikMi, anaPencereyiOneGetir, kopruGonder, type AnaDurum } from "@/lib/persis-ai-kopru";
import { cn } from "@/lib/utils";
import { useCalisma, type HazirSorgu } from "../../calisma";
import { aiModuluMu, modulGorunur } from "../../moduller";
import { akisIstegi, csrfAl, csrfYenile, istek } from "../../web/api-istemci";
import type { Gorsel } from "../../components/asistan/AsistanGrafik";
import { BicimliMetin } from "../../components/asistan/BicimliMetin";
import {
  KISAYOL_RENK,
  KISAYOL_SEMBOL,
  paletOgeleriniOlustur,
  PersisAiKomutPaleti,
  type KisayolVerisi,
  type PaletModu,
  type PaletOgesi,
  type SeciliKisayol,
} from "./PersisAiKomutPaleti";

const AsistanGrafik = lazy(() => import("../../components/asistan/AsistanGrafik"));
const AsistanGorselRapor = lazy(() => import("../../components/asistan/AsistanGorselRapor"));
const AsistanEtkilesimli = lazy(() => import("../../components/asistan/AsistanEtkilesimli"));
const AsistanDosyaCikti = lazy(() => import("../../components/asistan/AsistanDosyaCikti"));
const sorguyaCevir = (g: Extract<Gorsel, { tur: "grafik" | "ekran" }>): Promise<HazirSorgu> =>
  import("../../components/asistan/AsistanGrafik").then((m) => m.hazirSorgu(g));
const EN_COK_GORUNTU = 4;
const EN_COK_DOSYA = 4;
const DOSYA_UST_SINIR = 15 * 1024 * 1024;

interface EklenenDosya { id: string; ad: string; uzanti: string; boyut: number }

const dosyaIkonu = (uzanti: string) => {
  const u = uzanti.toLowerCase();
  if (u === ".xlsx" || u === ".xls" || u === ".csv") return FileSpreadsheet;
  if (u === ".docx") return FileType;
  if (u === ".json" || u === ".xml") return FileCode2;
  return FileText;
};

type TaslakHedef = "aiSkiller" | "aiAraclar" | "otomasyon";
const TASLAK_ETIKET: Record<TaslakHedef, string> = {
  aiSkiller: "Skill'ler ekranında aç",
  aiAraclar: "Araçlar ekranında aç",
  otomasyon: "Otomasyon ekranında aç",
};
const taslakHedefBul = (kisayollar: readonly SeciliKisayol[]): TaslakHedef | undefined => {
  const t = kisayollar.find((k) => k.tur === "taslak");
  if (!t) return undefined;
  if (t.kod === "skill") return "aiSkiller";
  if (t.kod === "arac") return "aiAraclar";
  if (t.kod === "otomasyon") return "otomasyon";
  return undefined;
};
const SEMBOL_REHBERI: ReadonlyArray<{ mod: Exclude<PaletModu, "+">; etiket: string; renk: string }> = [
  { mod: "/", etiket: "Skill & komut", renk: "text-purple-700 dark:text-purple-300" },
  { mod: "@", etiket: "Agent & 344 araç", renk: "text-sky-700 dark:text-sky-300" },
  { mod: "#", etiket: "Firma, dönem & şablon", renk: "text-emerald-700 dark:text-emerald-300" },
  { mod: "?", etiket: "Mevzuat & kural", renk: "text-amber-800 dark:text-amber-300" },
  { mod: "!", etiket: "Artefact & taslak", renk: "text-rose-700 dark:text-rose-300" },
];

export interface SohbetOzeti { id: number; baslik: string; son: string; agent: string | null }
interface Kaynak { etiket: string; sayfa: string | null }
interface Ileti { rol: "user" | "assistant"; metin: string; araclar: Kaynak[]; altGorevler?: string[]; gorseller?: Gorsel[]; goruntuler?: string[]; kisayollar?: SeciliKisayol[]; taslakHedef?: TaslakHedef; hata?: string }
interface Model { id: string; ad: string; servis: string; ajan: boolean; yalnizAjan: boolean; uyelikle: boolean; hafif?: boolean }
interface Komut { komut: string; baslik: string; aciklama: string }
interface Durum { hazir: boolean; modeller: Model[]; komutlar: Komut[]; agentlar: Array<{ id: number; ad: string; aciklama: string; komutlar: Komut[] }> }

export interface SohbetDurumOzeti {
  sohbetId: number | null;
  baslik: string;
  gecmis: SohbetOzeti[];
  gecmisYukleniyor: boolean;
  gecmisHata: string | null;
  suruyor: boolean;
  aktifMesajVar: boolean;
  agentAd: string | null;
  agentAciklama: string | null;
  kaynakSayisi: number;
}

export interface PersisAiSohbetRef {
  yeni: () => void;
  sohbetAc: (id: number) => void;
  sohbetSil: (id: number) => void;
  gecmisYenile: () => void;
  odakla: () => void;
}

interface Props {
  gizli: boolean;
  sagPanelAcik: boolean;
  sagPanelKapat: () => void;
  modulAc: (modulId: string) => void;
  anaBaglam: AnaDurum | null;
  onDurum: (d: SohbetDurumOzeti) => void;
}

const MODEL_KAYDI = "asistan-model";
const sonModel = (): string | null => { try { return localStorage.getItem(MODEL_KAYDI); } catch { return null; } };
const tekil = (l: Kaynak[]): Kaynak[] => [...new Map(l.map((k) => [k.etiket, k])).values()];

const ORNEK_ONERILER = [
  { baslik: "Son ayın bordro sapmalarını mağaza bazında özetle", etiket: "Bordro", metin: "Son ayın bordro sapmalarını mağaza bazında özetle" },
  { baslik: "Eksik gün ve puantaj farklarını kontrol et", etiket: "Puantaj", metin: "Son dönemdeki eksik gün ve puantaj farklarını kontrol et" },
  { baslik: "Aktif personel sayısını firma ve lokasyon bazında göster", etiket: "Personel", metin: "Aktif personel sayısını firma ve lokasyon bazında göster" },
];

function birlestir(l: Ileti[]): Ileti[] {
  const s: Ileti[] = [];
  for (const m of l) {
    const o = s.at(-1);
    if (m.rol === "assistant" && o?.rol === "assistant") {
      o.metin = [o.metin, m.metin].filter(Boolean).join("\n\n");
      o.araclar = [...o.araclar, ...m.araclar];
      o.gorseller = [...(o.gorseller ?? []), ...(m.gorseller ?? [])];
    } else s.push({ ...m });
  }
  return s;
}

export const PersisAiSohbet = forwardRef<PersisAiSohbetRef, Props>(function PersisAiSohbet(
  { gizli, sagPanelAcik, sagPanelKapat, modulAc, anaBaglam, onDurum },
  ref,
) {
  const { firma } = useCalisma();
  const [durum, setDurum] = useState<Durum | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [sohbetId, setSohbetId] = useState<number | null>(null);
  const [baslik, setBaslik] = useState("Yeni sohbet");
  const [iletiler, setIletiler] = useState<Ileti[]>([]);
  const [gecmis, setGecmis] = useState<SohbetOzeti[]>([]);
  const [gecmisYukleniyor, setGecmisYukleniyor] = useState(false);
  const [gecmisHata, setGecmisHata] = useState<string | null>(null);
  const [metin, setMetin] = useState("");
  const [suruyor, setSuruyor] = useState(false);
  const [modelId, setModelId] = useState(sonModel);
  const [agentId, setAgentId] = useState<number | null>(null);
  const [uzunIs, setUzunIs] = useState(false);
  const [ekler, setEkler] = useState<EklenenGoruntu[]>([]);
  const [ekDosyalar, setEkDosyalar] = useState<EklenenDosya[]>([]);
  const [dosyaYukleniyor, setDosyaYukleniyor] = useState(0);
  const [hazirlanan, setHazirlanan] = useState(0);
  const [buyuk, setBuyuk] = useState<string | null>(null);
  const [ekHata, setEkHata] = useState<string | null>(null);
  const [kopyalanan, setKopyalanan] = useState<number | null>(null);
  const [kisayolVeri, setKisayolVeri] = useState<KisayolVerisi | null>(null);
  const [seciliKisayollar, setSeciliKisayollar] = useState<SeciliKisayol[]>([]);
  const [paletModu, setPaletModu] = useState<PaletModu | null>(null);
  const [tetikBaslangic, setTetikBaslangic] = useState(-1);
  const [paletSorgu, setPaletSorgu] = useState("");
  const [paletAlt, setPaletAlt] = useState<PaletOgesi | null>(null);
  const [paletAktif, setPaletAktif] = useState(0);

  const dosya = useRef<HTMLInputElement>(null);
  const belgeInput = useRef<HTMLInputElement>(null);
  const kokRef = useRef<HTMLDivElement>(null);
  const iptal = useRef<AbortController | null>(null);
  const kaydirma = useRef<HTMLDivElement>(null);
  const yazi = useRef<HTMLTextAreaElement>(null);
  const altta = useRef(true);
  const anaEkranRef = useRef(anaBaglam?.aktif ?? "ana");
  useEffect(() => { anaEkranRef.current = anaBaglam?.aktif ?? "ana"; }, [anaBaglam?.aktif]);

  const gecmisYenile = useCallback(() => {
    setGecmisYukleniyor(true);
    setGecmisHata(null);
    istek<{ liste: SohbetOzeti[] }>("GET", "/api/ai/sohbetler")
      .then((r) => setGecmis(r.liste), (e) => setGecmisHata(hataMesaji(e)))
      .finally(() => setGecmisYukleniyor(false));
  }, []);

  const kisayolYenile = useCallback((aktifAgentId: number | null) => {
    const q = aktifAgentId !== null ? `?agentId=${encodeURIComponent(String(aktifAgentId))}` : "";
    istek<KisayolVerisi>("GET", `/api/ai/kisayollar${q}`).then(setKisayolVeri, () => undefined);
  }, []);

  useEffect(() => {
    const oku = () => {
      istek<Durum>("GET", "/api/ai/durum").then(setDurum, (e) => setHata(hataMesaji(e)));
      kisayolYenile(agentId);
    };
    oku();
    gecmisYenile();
    window.addEventListener("ai-modeller", oku);
    return () => { window.removeEventListener("ai-modeller", oku); iptal.current?.abort(); };
  }, [gecmisYenile, kisayolYenile, agentId]);

  useEffect(() => {
    const tiklama = (e: MouseEvent) => {
      if (paletModu && kokRef.current && !kokRef.current.contains(e.target as Node)) {
        setPaletModu(null);
        setPaletAlt(null);
        setTetikBaslangic(-1);
        setPaletSorgu("");
      }
    };
    const tus = (e: KeyboardEvent) => {
      if (!gizli && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        belgeInput.current?.click();
      }
    };
    document.addEventListener("mousedown", tiklama);
    window.addEventListener("keydown", tus);
    return () => {
      document.removeEventListener("mousedown", tiklama);
      window.removeEventListener("keydown", tus);
    };
  }, [paletModu, gizli]);

  const model = durum?.modeller.find((m) => m.id === modelId) ?? durum?.modeller[0] ?? null;
  const agent = durum?.agentlar.find((a) => a.id === agentId) ?? null;
  const tumKomutlar = agent?.komutlar ?? durum?.komutlar ?? [];
  const uzun = uzunIs && !!model?.ajan && !model.yalnizAjan;
  const aktifMesajVar = iletiler.length > 0;

  const tumKaynaklar = useMemo(() => tekil(iletiler.flatMap((m) => m.araclar)), [iletiler]);
  const sayfaLinkleri = useMemo(() => {
    const m = new Map<string, string>();
    for (const k of tumKaynaklar) {
      if (k.sayfa && modulGorunur(k.sayfa) && !m.has(k.sayfa)) m.set(k.sayfa, k.etiket);
    }
    return [...m.entries()].map(([sayfa, etiket]) => ({ sayfa, etiket }));
  }, [tumKaynaklar]);

  useEffect(() => {
    onDurum({
      sohbetId,
      baslik,
      gecmis,
      gecmisYukleniyor,
      gecmisHata,
      suruyor,
      aktifMesajVar,
      agentAd: agent?.ad ?? null,
      agentAciklama: agent?.aciklama ?? null,
      kaynakSayisi: tumKaynaklar.length,
    });
  }, [sohbetId, baslik, gecmis, gecmisYukleniyor, gecmisHata, suruyor, aktifMesajVar, agent?.ad, agent?.aciklama, tumKaynaklar.length, onDurum]);

  const modelSec = (id: string | null) => {
    setModelId(id);
    try { if (id) localStorage.setItem(MODEL_KAYDI, id); } catch { /* tarayıcı saklamıyor */ }
  };

  useEffect(() => { if (!gizli) yazi.current?.focus(); }, [gizli, durum, sohbetId]);
  useEffect(() => { const k = kaydirma.current; if (k && altta.current) k.scrollTop = k.scrollHeight; }, [iletiler, gizli]);

  const sonIleti = useCallback((f: (m: Ileti) => Ileti) => setIletiler((l) => [...l.slice(0, -1), f(l.at(-1)!)]), []);

  const sayfaAc = useCallback(async (sayfa: string) => {
    if (aiModuluMu(sayfa)) { modulAc(sayfa); return; }
    if (anaPencereAcikMi() || await anaDurumTazele(150)) {
      kopruGonder({ tur: "ana:git", modulId: sayfa });
      anaPencereyiOneGetir();
    } else {
      toast.info("Ana TT Persis penceresi kapalı; açmak için sol alttaki \"TT Persis'e dön\" düğmesini kullanın.");
    }
  }, [modulAc]);

  const ekranAc = useCallback((g: Gorsel) => {
    if (g.tur !== "grafik" && g.tur !== "ekran") return;
    void sorguyaCevir(g).then(async (sorgu) => {
      if (anaPencereAcikMi() || await anaDurumTazele(150)) {
        kopruGonder({ tur: "ana:veriModeliAc", sorgu });
        anaPencereyiOneGetir();
      } else {
        toast.info("Veri Modeli'ni açmak için önce sol alttaki \"TT Persis'e dön\" düğmesiyle ana pencereyi açın.");
      }
    });
  }, []);

  const belgeAl = async (dosyalar: Iterable<File>) => {
    setEkHata(null);
    const l = [...dosyalar];
    const yer = EN_COK_DOSYA - ekDosyalar.length - dosyaYukleniyor;
    if (l.length > yer) setEkHata(`Bir soruya en çok ${EN_COK_DOSYA} dosya eklenir.`);
    for (const d of l.slice(0, Math.max(0, yer))) {
      if (d.size > DOSYA_UST_SINIR) {
        setEkHata(`“${d.name}” 15 MB sınırını aşıyor.`);
        continue;
      }
      setDosyaYukleniyor((n) => n + 1);
      try {
        const gonderDosya = async (yenilendi = false): Promise<Response> => {
          const belirtec = csrfAl();
          const r = await fetch("/api/ai/dosya", {
            method: "POST",
            credentials: "same-origin",
            headers: { "x-dosya-adi": encodeURIComponent(d.name), ...(belirtec ? { "x-csrf-token": belirtec } : {}) },
            body: d,
          });
          if (r.status === 403 && !yenilendi) {
            const kopya = r.clone();
            let kod: string | undefined;
            try { kod = ((await kopya.json()) as { kod?: string })?.kod; } catch { /* json değil */ }
            if (kod === "csrf-hatali" && (await csrfYenile()) === "ayni") return gonderDosya(true);
          }
          return r;
        };
        const r = await gonderDosya();
        if (!r.ok) {
          if (r.status === 401) await csrfYenile();
          let m = `Dosya eklenemedi (${r.status})`;
          try { const j = (await r.json()) as { mesaj?: string }; if (j?.mesaj) m = j.mesaj; } catch { /* yok */ }
          throw new Error(m);
        }
        const sonuc = (await r.json()) as EklenenDosya;
        setEkDosyalar((once) => [...once, sonuc]);
      } catch (e) {
        setEkHata(hataMesaji(e));
      } finally {
        setDosyaYukleniyor((n) => n - 1);
      }
    }
  };

  const goruntuAl = async (dosyalar: Iterable<File>) => {
    setEkHata(null);
    const l = [...dosyalar].filter((d) => d.type.startsWith("image/")), yer = EN_COK_GORUNTU - ekler.length - hazirlanan;
    if (l.length > yer) setEkHata(`Bir soruya en çok ${EN_COK_GORUNTU} görüntü eklenir.`);
    for (const d of l.slice(0, Math.max(0, yer))) {
      setHazirlanan((n) => n + 1);
      await goruntuEkle(d).then((g) => setEkler((e) => [...e, g]), (e) => setEkHata(hataMesaji(e)));
      setHazirlanan((n) => n - 1);
    }
  };

  const gonder = async (ham: string) => {
    const gidenKisayollar = seciliKisayollar;
    const varsayilanMetin = ekler.length
      ? "Bu görüntüye bak."
      : ekDosyalar.length
      ? "Eklediğim dosyayı incele ve özetle."
      : gidenKisayollar.length
      ? gidenKisayollar.map((k) => k.etiket).join(", ")
      : "";
    const soru = ham.trim() || varsayilanMetin;
    const gidenler = ekler;
    const gidenDosyalar = ekDosyalar;
    const taslakHedef = taslakHedefBul(gidenKisayollar);
    if (!soru || hazirlanan || dosyaYukleniyor || suruyor || !durum?.hazir) return;
    const taze = (await anaDurumTazele(180)) ?? anaBaglam;
    const sayfa = taze?.aktif ?? "ana";
    const ekran = taze && (taze.firmaId ?? null) === (firma?.id ?? null) ? (taze.ekran ?? null) : null;
    const kontrol = new AbortController();
    iptal.current = kontrol;
    altta.current = true;
    if (!aktifMesajVar) setBaslik(soru.length > 52 ? `${soru.slice(0, 52)}…` : soru);
    setMetin(""); setEkler([]); setEkDosyalar([]); setSeciliKisayollar([]); setEkHata(null); setHata(null); setSuruyor(true);
    setPaletModu(null); setPaletAlt(null); setTetikBaslangic(-1); setPaletSorgu("");
    setIletiler((l) => [
      ...l,
      {
        rol: "user",
        metin: gidenDosyalar.length ? `${soru}\n[Ek dosya: ${gidenDosyalar.map((d) => d.ad).join(", ")}]` : soru,
        araclar: [],
        goruntuler: gidenler.map((g) => g.veri),
        ...(gidenKisayollar.length ? { kisayollar: gidenKisayollar } : {}),
      },
      { rol: "assistant", metin: "", araclar: [], ...(taslakHedef ? { taslakHedef } : {}) },
    ]);
    let bitti = false, aracSonrasi = false;
    try {
      await akisIstegi(
        "/api/ai/sohbet",
        {
          sohbetId,
          agentId: agent?.id ?? null,
          metin: soru,
          model: model?.id,
          bicim: uzun ? "ajan" : "hizli",
          sayfa,
          firmaId: firma?.id ?? null,
          ekran,
          goruntuler: gidenler.map((g) => g.id),
          dosyalar: gidenDosyalar.map((d) => d.id),
          kisayollar: gidenKisayollar,
        },
        (o) => {
          if (o.t === "sohbet") {
            setSohbetId(o.id as number);
            gecmisYenile();
          } else if (o.t === "metin") {
            const ek = aracSonrasi ? "\n\n" : "";
            aracSonrasi = false;
            sonIleti((m) => ({ ...m, metin: m.metin + (m.metin ? ek : "") + String(o.p) }));
          } else if (o.t === "arac") {
            aracSonrasi = true;
            sonIleti((m) => ({ ...m, araclar: [...m.araclar, { etiket: String(o.etiket), sayfa: o.sayfa as string | null }] }));
          } else if (o.t === "gorsel") {
            const g = o.gorsel as Gorsel;
            sonIleti((m) => ({ ...m, gorseller: [...(m.gorseller ?? []), g] }));
            if (g.tur === "ekran" && anaEkranRef.current === sayfa && anaPencereAcikMi()) ekranAc(g);
          } else if (o.t === "altGorev") {
            aracSonrasi = true;
            sonIleti((m) => ({ ...m, altGorevler: [...(m.altGorevler ?? []), String(o.ad)] }));
          } else if (o.t === "bitti") {
            bitti = true;
            if (o.durma === "ret") sonIleti((m) => ({ ...m, metin: "", hata: String(o.mesaj) }));
            else if (o.durma === "sinir") sonIleti((m) => ({ ...m, hata: "Yanıt uzunluk sınırına takıldı. \"Devam et\" yazabilirsiniz." }));
          } else if (o.t === "hata") {
            bitti = true;
            sonIleti((m) => ({ ...m, hata: String(o.mesaj) }));
          }
        },
        kontrol.signal,
      );
      if (!bitti) sonIleti((m) => ({ ...m, hata: "Bağlantı koptu; yanıt yarım kaldı." }));
    } catch (e) {
      if (!kontrol.signal.aborted) {
        if (gidenDosyalar.length) setEkDosyalar((once) => (once.length ? once : gidenDosyalar));
        if (gidenKisayollar.length) setSeciliKisayollar((once) => (once.length ? once : gidenKisayollar));
      }
      sonIleti((m) => ({ ...m, hata: kontrol.signal.aborted ? "Durduruldu." : hataMesaji(e) }));
    } finally {
      setSuruyor(false);
      iptal.current = null;
      gecmisYenile();
    }
  };

  const paletKapat = useCallback(() => {
    setPaletModu(null);
    setPaletAlt(null);
    setTetikBaslangic(-1);
    setPaletSorgu("");
    setPaletAktif(0);
  }, []);

  const yeni = useCallback(() => {
    if (suruyor) return;
    setSohbetId(null);
    setBaslik("Yeni sohbet");
    setEkler([]);
    setEkDosyalar([]);
    setSeciliKisayollar([]);
    paletKapat();
    setEkHata(null);
    setIletiler([]);
    setHata(null);
    yazi.current?.focus();
  }, [suruyor, paletKapat]);

  const sohbetAc = useCallback((id: number) => {
    if (suruyor) return;
    istek<{ agentId: number | null; mesajlar: Ileti[]; baslik?: string }>("GET", `/api/ai/sohbetler/${id}`).then(
      (r) => {
        altta.current = true;
        setSohbetId(id);
        setAgentId(r.agentId);
        setIletiler(birlestir(r.mesajlar));
        setBaslik(r.baslik ?? gecmis.find((x) => x.id === id)?.baslik ?? "Sohbet");
        setHata(null);
        setEkler([]);
        setEkDosyalar([]);
        setSeciliKisayollar([]);
        paletKapat();
        setEkHata(null);
      },
      (e) => setHata(hataMesaji(e)),
    );
  }, [suruyor, gecmis, paletKapat]);

  const sohbetSil = useCallback((id: number) => {
    if (suruyor) return;
    istek("DELETE", `/api/ai/sohbetler/${id}`).then(
      () => {
        setGecmis((l) => l.filter((x) => x.id !== id));
        if (id === sohbetId) yeni();
      },
      (e) => setHata(hataMesaji(e)),
    );
  }, [suruyor, sohbetId, yeni]);

  useImperativeHandle(ref, () => ({
    yeni,
    sohbetAc,
    sohbetSil,
    gecmisYenile,
    odakla: () => yazi.current?.focus(),
  }), [yeni, sohbetAc, sohbetSil, gecmisYenile]);

  const agentSec = (id: string | null) => {
    setAgentId(id ? Number(id) : null);
    if (iletiler.length || sohbetId) {
      setSohbetId(null);
      setBaslik("Yeni sohbet");
      setIletiler([]);
    }
    setEkler([]);
    setEkDosyalar([]);
    setSeciliKisayollar([]);
    paletKapat();
    setEkHata(null);
    yazi.current?.focus();
  };

  const kopyala = async (idx: number, metinIcerik: string) => {
    try {
      await navigator.clipboard.writeText(metinIcerik);
      setKopyalanan(idx);
      setTimeout(() => setKopyalanan((x) => (x === idx ? null : x)), 1600);
    } catch {
      toast.error("Panoya kopyalanamadı.");
    }
  };

  const komutSec = (k: string) => {
    setSeciliKisayollar((l) => (l.some((x) => x.tur === "skill" && x.kod === k) ? l : [...l, { tur: "skill" as const, kod: k, etiket: `/${k}` }].slice(0, 12)));
    yazi.current?.focus();
  };

  const tetikKontrol = (deger: string, imlec: number) => {
    const parca = deger.slice(0, imlec);
    const m = /(?:^|\s)([/@#?!])([^\s]*)$/.exec(parca);
    if (m) {
      const mod = m[1] as Exclude<PaletModu, "+">;
      const boslukVar = m[0].startsWith(" ") || m[0].startsWith("\n");
      setPaletModu(mod);
      setTetikBaslangic(parca.length - m[0].length + (boslukVar ? 1 : 0));
      setPaletSorgu(m[2] ?? "");
      setPaletAlt(null);
      setPaletAktif(0);
    } else if (paletModu && paletModu !== "+") {
      paletKapat();
    }
  };

  const tetikMetniniTemizle = () => {
    if (tetikBaslangic >= 0 && paletModu && paletModu !== "+") {
      const el = yazi.current;
      const imlec = el?.selectionStart ?? metin.length;
      const once = metin.slice(0, tetikBaslangic);
      const sonra = metin.slice(imlec);
      const yeniMetin = (once + sonra).replace(/[ \t]{2,}/g, " ");
      setMetin(yeniMetin);
      requestAnimationFrame(() => {
        if (el) {
          const konum = Math.min(once.length, yeniMetin.length);
          el.focus();
          el.setSelectionRange(konum, konum);
        }
      });
    }
  };

  const paletAc = (mod: PaletModu) => {
    if (mod === "+") {
      if (paletModu === "+") paletKapat();
      else { setPaletModu("+"); setPaletAlt(null); setPaletSorgu(""); setTetikBaslangic(-1); setPaletAktif(0); }
      return;
    }
    const ekBosluk = metin.length > 0 && !/\s$/.test(metin) ? " " : "";
    const yeniMetin = `${metin}${ekBosluk}${mod}`;
    setMetin(yeniMetin);
    setPaletModu(mod);
    setTetikBaslangic(yeniMetin.length - 1);
    setPaletSorgu("");
    setPaletAlt(null);
    setPaletAktif(0);
    requestAnimationFrame(() => {
      if (yazi.current) {
        yazi.current.focus();
        yazi.current.setSelectionRange(yeniMetin.length, yeniMetin.length);
      }
    });
  };

  const paletSonuc = useMemo(() => {
    if (!paletModu) return { ogeler: [] as PaletOgesi[], toplamEslesme: 0 };
    if (paletAlt?.altMenu) {
      const q = paletSorgu.trim().toLocaleLowerCase("tr-TR");
      const l = paletAlt.altMenu.filter((o) => !q || `${o.baslik} ${o.aciklama}`.toLocaleLowerCase("tr-TR").includes(q));
      return { ogeler: l, toplamEslesme: l.length };
    }
    return paletOgeleriniOlustur({
      mod: paletModu,
      sorgu: paletSorgu,
      komutlar: tumKomutlar,
      modeller: durum?.modeller ?? [],
      agentlar: durum?.agentlar ?? [],
      seciliModelAjanDestekli: Boolean(model?.ajan && !model.yalnizAjan),
      uzunIsAcik: uzunIs,
      ekDosyalar,
      veri: kisayolVeri,
    });
  }, [paletModu, paletAlt, paletSorgu, tumKomutlar, durum?.modeller, durum?.agentlar, model?.ajan, model?.yalnizAjan, uzunIs, ekDosyalar, kisayolVeri]);

  const paletOgesiSec = (o: PaletOgesi) => {
    if (o.altMenu) {
      setPaletAlt(o);
      setPaletAktif(0);
      return;
    }
    const e = o.eylem;
    if (!e) return;
    if (e.tur === "belgeEkle") { paletKapat(); belgeInput.current?.click(); return; }
    if (e.tur === "goruntuEkle") { paletKapat(); dosya.current?.click(); return; }
    if (e.tur === "uzunIsToggle") { setUzunIs((v) => !v); paletKapat(); return; }
    if (e.tur === "modelSec") { tetikMetniniTemizle(); modelSec(e.modelId); paletKapat(); yazi.current?.focus(); return; }
    if (e.tur === "agentSec") { tetikMetniniTemizle(); agentSec(e.agentId === null ? null : String(e.agentId)); return; }
    if (e.tur === "yeniSohbet") { paletKapat(); yeni(); return; }
    if (e.tur === "rozet") {
      tetikMetniniTemizle();
      setSeciliKisayollar((l) => {
        if (l.some((x) => x.tur === e.kisayol.tur && x.kod === e.kisayol.kod)) return l;
        return [...l, e.kisayol].slice(0, 12);
      });
      paletKapat();
      yazi.current?.focus();
    }
  };

  const girisKutusu = (ortali: boolean) => (
    <div ref={kokRef} className={cn("relative w-full", ortali ? "max-w-2xl" : "mx-auto max-w-3xl")}>
      {paletModu && (
        <PersisAiKomutPaleti
          mod={paletModu}
          sorgu={paletSorgu}
          ortali={ortali}
          ogeler={paletSonuc.ogeler}
          toplamEslesme={paletSonuc.toplamEslesme}
          aktifIndeks={Math.min(paletAktif, Math.max(0, paletSonuc.ogeler.length - 1))}
          altBaslik={paletAlt?.baslik ?? null}
          onAktifDegis={setPaletAktif}
          onSec={paletOgesiSec}
          onGeri={() => { setPaletAlt(null); setPaletAktif(0); }}
        />
      )}

      {(seciliKisayollar.length > 0 || ekler.length > 0 || hazirlanan > 0 || ekDosyalar.length > 0 || dosyaYukleniyor > 0) && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {seciliKisayollar.map((k) => (
            <span
              key={`${k.tur}:${k.kod}`}
              className={cn("inline-flex max-w-60 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium", KISAYOL_RENK[k.tur])}
            >
              <span className="font-mono">{KISAYOL_SEMBOL[k.tur]}</span>
              <span className="truncate">{k.etiket.replace(/^\//, "")}</span>
              <button
                type="button"
                aria-label={`${k.etiket} seçimini kaldır`}
                className="rounded-full p-0.5 opacity-75 hover:opacity-100"
                onClick={() => setSeciliKisayollar((l) => l.filter((x) => !(x.tur === k.tur && x.kod === k.kod)))}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {ekDosyalar.map((d) => {
            const DosyaIkon = dosyaIkonu(d.uzanti);
            return (
              <div key={d.id} title={d.ad} className="inline-flex max-w-60 items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-xs">
                <DosyaIkon className="size-3.5 shrink-0 text-primary" />
                <span className="truncate">{d.ad}</span>
                <button type="button" aria-label={`${d.ad} dosyasını çıkar`} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setEkDosyalar((l) => l.filter((x) => x.id !== d.id))}>
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
          {dosyaYukleniyor > 0 && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Dosya yükleniyor</span>
          )}
          {ekler.map((g) => (
            <div key={g.id} className="relative">
              <a href={`data:image/jpeg;base64,${g.veri}`} onClick={(e) => { e.preventDefault(); setBuyuk(g.veri); }} title="Büyüt ve denetle">
                <img alt="Eklenecek görüntü" src={`data:image/jpeg;base64,${g.veri}`} className="h-16 max-w-32 rounded-lg border object-cover" />
              </a>
              <button type="button" aria-label="Görüntüyü çıkar" title="Çıkar" className="absolute -right-1.5 -top-1.5 rounded-full border bg-background p-0.5 hover:bg-accent" onClick={() => setEkler((l) => l.filter((x) => x.id !== g.id))}>
                <X className="size-3" />
              </button>
            </div>
          ))}
          {hazirlanan > 0 && (
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> TC ve IBAN karartılıyor
            </span>
          )}
        </div>
      )}
      {ekler.length > 0 && (
        <p className="mb-2 text-xs text-muted-foreground">Uzun numaralar karartıldı. Göndermeden önce görüntüye tıklayıp açıkta TC ya da IBAN kalmadığına bakın.</p>
      )}
      {ekHata && <p role="alert" className="mb-2 text-xs text-destructive">{ekHata}</p>}

      <div className="rounded-2xl border bg-card shadow-md transition-colors focus-within:border-primary">
        <div className="px-4 pt-3 pb-1.5">
          <textarea
            ref={yazi}
            aria-label="Persis AI'ya soru"
            rows={ortali ? 2 : 1}
            maxLength={20000}
            value={metin}
            disabled={!durum?.hazir}
            placeholder="Persis AI'ya sor… (/ skill, @ araç, # kapsam, ? mevzuat, ! artefact)"
            className="max-h-40 min-h-10 w-full resize-none bg-transparent font-sans text-sm outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:opacity-50"
            onChange={(e) => {
              const v = e.target.value;
              setMetin(v);
              tetikKontrol(v, e.target.selectionStart ?? v.length);
            }}
            onPaste={(e) => {
              const l = [...e.clipboardData.files].filter((d) => d.type.startsWith("image/"));
              if (l.length) { e.preventDefault(); void goruntuAl(l); }
            }}
            onKeyDown={(e) => {
              if (paletModu) {
                const liste = paletSonuc.ogeler;
                if (e.key === "ArrowDown") { e.preventDefault(); setPaletAktif((i) => Math.min(liste.length - 1, i + 1)); return; }
                if (e.key === "ArrowUp") { e.preventDefault(); setPaletAktif((i) => Math.max(0, i - 1)); return; }
                if (e.key === "ArrowRight" && liste[paletAktif]?.altMenu) { e.preventDefault(); paletOgesiSec(liste[paletAktif]!); return; }
                if (e.key === "ArrowLeft" && paletAlt) { e.preventDefault(); setPaletAlt(null); setPaletAktif(0); return; }
                if (e.key === "Escape") { e.preventDefault(); paletKapat(); return; }
                if ((e.key === "Enter" || e.key === "Tab") && liste[paletAktif]) { e.preventDefault(); paletOgesiSec(liste[paletAktif]!); return; }
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void gonder(metin); }
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <input ref={dosya} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void goruntuAl(l); }} />
            <input ref={belgeInput} type="file" accept=".xlsx,.xls,.csv,.pdf,.docx,.json,.xml,.txt" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; void belgeAl(l); }} />
            <Button
              size="icon-sm"
              variant={paletModu === "+" ? "secondary" : "outline"}
              className="rounded-full"
              title="Ekle, analiz et veya artefact üret (Ctrl+U dosya)"
              aria-label="Hızlı ekleme menüsü"
              aria-expanded={paletModu === "+"}
              disabled={!durum?.hazir || suruyor}
              onClick={() => paletAc("+")}
            >
              <Plus className={cn("size-4 transition-transform", paletModu === "+" && "rotate-45")} />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              className="rounded-full"
              title="Belge veya tablo ekle (Excel, CSV, PDF, Word, JSON, XML, TXT — en çok 15 MB / 4 dosya)"
              aria-label="Belge ekle"
              disabled={!durum?.hazir || suruyor}
              onClick={() => belgeInput.current?.click()}
            >
              <Paperclip className="size-4" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              className="rounded-full"
              title="Ekran görüntüsü ekle (Ctrl V ile de yapıştırabilirsiniz)"
              aria-label="Ekran görüntüsü ekle"
              disabled={!durum?.hazir || suruyor}
              onClick={() => dosya.current?.click()}
            >
              <ImagePlus className="size-4" />
            </Button>
            {!!durum?.agentlar.length && (
              <Secim
                id="persis-ai-kim"
                etiket="Yardımcı seçimi"
                className="h-8 max-w-48 rounded-full border-border bg-background text-xs"
                deger={agentId === null ? null : String(agentId)}
                bos="Asistan (Yalnız okur)"
                devreDisi={suruyor}
                secenekler={durum.agentlar.map((a) => ({ deger: String(a.id), etiket: a.ad }))}
                degisti={agentSec}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {model && (
              <Secim
                id="persis-ai-model"
                etiket="Model seçimi"
                className="h-8 max-w-52 rounded-full border-border bg-background text-xs"
                deger={model.id}
                devreDisi={suruyor}
                secenekler={durum!.modeller.map((m) => ({ deger: m.id, etiket: `${m.ad} · ${m.servis}` }))}
                degisti={modelSec}
              />
            )}
            {model?.ajan && !model.yalnizAjan && (
              <label
                className="flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent"
                title="Çok adımlı işler için: işi parçalara böler, birkaç dakika sürebilir."
              >
                <input type="checkbox" className="accent-primary" checked={uzunIs} disabled={suruyor} onChange={(e) => setUzunIs(e.target.checked)} />
                <span>Uzun iş</span>
              </label>
            )}
            {suruyor ? (
              <Button size="icon-sm" variant="outline" className="rounded-full" title="Durdur" aria-label="Durdur" onClick={() => iptal.current?.abort()}>
                <Square className="size-3.5" />
              </Button>
            ) : (
              <Button
                size="icon-sm"
                className="rounded-full"
                title="Gönder (Enter)"
                aria-label="Gönder"
                disabled={(!metin.trim() && !ekler.length && !ekDosyalar.length && !seciliKisayollar.length) || hazirlanan > 0 || dosyaYukleniyor > 0 || !durum?.hazir}
                onClick={() => void gonder(metin)}
              >
                <ArrowUp className="size-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
        {SEMBOL_REHBERI.map((s) => (
          <button
            key={s.mod}
            type="button"
            disabled={!durum?.hazir || suruyor}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
            onClick={() => paletAc(s.mod)}
          >
            <code className={cn("rounded border bg-card px-1 font-mono text-[11px] font-bold", s.renk)}>{s.mod}</code>
            <span>{s.etiket}</span>
          </button>
        ))}
      </div>

      <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
        {firma ? firma.unvan : "Tüm firmalar"}
        {anaBaglam?.aktif === "veriModeli" ? " · Veri Modeli sorgusu iletilir" : ""}
        {" · "}
        {model?.hafif ? "Model sunucuda çalışır, TC ve IBAN gönderilmez" : "TC ve IBAN yapay zekâya gönderilmez"}
        {model?.uyelikle && (model.yalnizAjan || uzun) ? ` · ${model.yalnizAjan ? model.servis : "Claude üyeliği"}` : ""}
      </p>
    </div>
  );

  return (
    <div className={cn("flex min-h-0 min-w-0 flex-1 overflow-hidden", gizli && "hidden")}>
      {/* Ana Sohbet Alanı */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {hata && <div role="alert" className="mx-auto mt-3 w-full max-w-3xl px-4 text-sm text-destructive">{hata}</div>}

        {durum && !durum.hazir ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="max-w-md space-y-3 rounded-2xl border border-dashed bg-card p-6">
              <div className="mx-auto flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="size-5" />
              </div>
              <h2 className="text-base font-semibold">Persis AI henüz açılmadı</h2>
              <p className="text-sm text-muted-foreground">
                Bu hesap için kullanılabilir bir model tanımlı değil.{" "}
                {modulGorunur("aiModeller") ? "Modeller ekranından bir model bağlantısı ekleyerek başlayabilirsiniz." : "Yönetici Modeller ekranından bir model ekleyince açılır."}
              </p>
              {modulGorunur("aiModeller") && (
                <Button size="sm" onClick={() => modulAc("aiModeller")}>Modeller ekranına git</Button>
              )}
            </div>
          </div>
        ) : !aktifMesajVar ? (
          /* Aşama 1: Açılış — ortalanmış sohbet kutusu + hızlı öneriler */
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8">
            <div className="flex w-full max-w-2xl flex-col items-center gap-6">
              <div className="space-y-2 text-center">
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {agent ? agent.ad : "Bugün ne yapmak istersin?"}
                </h2>
                <p className="mx-auto max-w-xl text-sm text-muted-foreground">
                  {agent
                    ? `${agent.aciklama || "Bu agenta iş verin."}${/[.!?]$/.test(agent.aciklama || ".") ? "" : "."} Sizin yetkinizle çalışır.`
                    : "Bordro, puantaj, izin, personel ve raporlar hakkında soru sorun; / ile hazır skill çalıştırın."}
                </p>
              </div>

              {girisKutusu(true)}

              {durum && (
                <div className="w-full space-y-1.5">
                  {tumKomutlar.length > 0
                    ? tumKomutlar.slice(0, 4).map((k) => (
                      <button
                        key={k.komut}
                        type="button"
                        className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-accent"
                        onClick={() => komutSec(k.komut)}
                      >
                        <Sparkles className="size-4 shrink-0 text-primary" />
                        <span className="min-w-0 flex-1 truncate font-medium">{k.baslik}</span>
                        <span className="hidden truncate text-xs text-muted-foreground sm:inline">{k.aciklama}</span>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">/{k.komut}</span>
                      </button>
                    ))
                    : ORNEK_ONERILER.map((o) => (
                      <button
                        key={o.metin}
                        type="button"
                        className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-accent"
                        onClick={() => void gonder(o.metin)}
                      >
                        <Sparkles className="size-4 shrink-0 text-primary" />
                        <span className="min-w-0 flex-1 truncate">{o.baslik}</span>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{o.etiket}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Aşama 2: Aktif konuşma — mesajlar ortada akar, giriş kutusu altta sabit */
          <>
            <div
              ref={kaydirma}
              className="min-h-0 flex-1 overflow-y-auto px-4 py-6"
              onScroll={(e) => {
                const k = e.currentTarget;
                altta.current = k.scrollHeight - k.scrollTop - k.clientHeight < 48;
              }}
            >
              <div className="mx-auto max-w-3xl space-y-6" aria-live="polite">
                {iletiler.map((m, i) => m.rol === "user" ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl border border-primary/25 bg-primary/10 px-4 py-2.5 text-sm text-foreground">
                      {!!m.kisayollar?.length && (
                        <div className="mb-1.5 flex flex-wrap gap-1">
                          {m.kisayollar.map((k) => (
                            <span key={`${k.tur}:${k.kod}`} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium", KISAYOL_RENK[k.tur])}>
                              <span className="font-mono">{KISAYOL_SEMBOL[k.tur]}</span>
                              <span>{k.etiket.replace(/^\//, "")}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {!!m.goruntuler?.length && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {m.goruntuler.map((g, j) => (
                            <img key={j} alt={`Eklenen görüntü ${j + 1}`} src={`data:image/jpeg;base64,${g}`} className="max-h-44 max-w-full rounded-lg border" />
                          ))}
                        </div>
                      )}
                      {m.metin}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="space-y-2.5">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="flex size-5 items-center justify-center rounded-md bg-primary/10 text-primary">
                        <Sparkles className="size-3.5" />
                      </span>
                      <span className="font-medium text-foreground">{agent?.ad ?? "Persis AI"}</span>
                    </div>
                    {m.gorseller?.map((g, j) => g.tur === "gorselRapor"
                      ? <Suspense key={g.raporId} fallback={<div role="status" className="grid h-[220px] place-items-center rounded-lg border bg-muted/40"><Loader2 className="size-5 animate-spin text-muted-foreground" /><span className="sr-only">Yükleniyor</span></div>}><AsistanGorselRapor gorsel={g} /></Suspense>
                      : g.tur === "etkilesimli"
                      ? <Suspense key={`ui-${j}`} fallback={<div role="status" className="grid h-[260px] place-items-center rounded-xl border bg-muted/40"><Loader2 className="size-5 animate-spin text-muted-foreground" /><span className="sr-only">Etkileşimli ekran yükleniyor</span></div>}><AsistanEtkilesimli gorsel={g} /></Suspense>
                      : g.tur === "dosyaCikti"
                      ? <Suspense key={g.ciktiId} fallback={<div role="status" className="grid h-16 place-items-center rounded-xl border bg-muted/40"><Loader2 className="size-4 animate-spin text-muted-foreground" /><span className="sr-only">Dosya kartı yükleniyor</span></div>}><AsistanDosyaCikti gorsel={g} /></Suspense>
                      : g.tur === "grafik"
                      ? <Suspense key={j} fallback={<div className="h-[300px] rounded-lg border" />}><AsistanGrafik gorsel={g} genis ac={modulGorunur("veriModeli") ? () => ekranAc(g) : undefined} /></Suspense>
                      : <Button key={j} size="sm" variant="outline" className="max-w-full" onClick={() => ekranAc(g)}><SquareArrowOutUpRight /><span className="truncate">Veri Modeli'nde aç: {g.baslik}</span></Button>)}
                    {m.metin && <BicimliMetin metin={m.metin} />}
                    {!!m.altGorevler?.length && (
                      <ul className="space-y-0.5 border-l-2 pl-2.5 text-xs text-muted-foreground">
                        {m.altGorevler.map((a, j) => <li key={j}>Alt görev: {a}</li>)}
                      </ul>
                    )}
                    {suruyor && i === iletiler.length - 1 && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" />
                        {m.araclar.length && !m.metin
                          ? `${m.araclar.at(-1)!.etiket} okunuyor`
                          : m.metin || !model?.hafif ? "Yazıyor" : "Sunucudaki model okuyor, birkaç dakika sürebilir"}
                      </div>
                    )}
                    {m.hata && <p className="text-sm text-destructive">{m.hata}</p>}
                    {!suruyor && m.taslakHedef && m.metin && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {modulGorunur(m.taslakHedef) && (
                          <Button size="sm" variant="outline" onClick={() => modulAc(m.taslakHedef!)}>
                            <ExternalLink className="size-3.5" />
                            {TASLAK_ETIKET[m.taslakHedef]}
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => void kopyala(i, m.metin)}>
                          {kopyalanan === i ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                          Taslağı kopyala
                        </Button>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
                      {m.metin && (
                        <Button size="icon-sm" variant="ghost" className="size-7" title="Yanıtı kopyala" aria-label="Yanıtı kopyala" onClick={() => void kopyala(i, m.metin)}>
                          {kopyalanan === i ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                        </Button>
                      )}
                      {m.araclar.length > 0 && (
                        <>
                          <span className="ml-1">Kaynak:</span>
                          {tekil(m.araclar).map((k) => k.sayfa && modulGorunur(k.sayfa)
                            ? (
                              <button
                                key={k.etiket}
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-0.5 transition-colors hover:border-ring hover:text-foreground"
                                title={aiModuluMu(k.sayfa) ? "Persis AI içinde aç" : "Ana TT Persis penceresinde aç"}
                                onClick={() => void sayfaAc(k.sayfa!)}
                              >
                                <span>{k.etiket}</span>
                                <ExternalLink className="size-3 opacity-70" />
                              </button>
                            )
                            : <span key={k.etiket} className="rounded-full border border-dashed px-2.5 py-0.5">{k.etiket}</span>)}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="shrink-0 border-t bg-background/95 px-4 py-3">
              {girisKutusu(false)}
            </div>
          </>
        )}
      </div>

      {/* Sağ Bağlam & Kaynaklar Çekmecesi */}
      {aktifMesajVar && sagPanelAcik && (
        <aside aria-label="Bağlam ve kaynaklar" className="hidden w-64 shrink-0 flex-col border-l bg-sidebar lg:flex">
          <div className="flex h-12 shrink-0 items-center justify-between border-b px-3.5 text-xs font-semibold">
            <span>Bağlam &amp; Kaynaklar</span>
            <Button size="icon-sm" variant="ghost" title="Kapat" aria-label="Kaynaklar panelini kapat" onClick={sagPanelKapat}>
              <X className="size-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
            <div>
              <div className="mb-2 font-mono text-xs uppercase tracking-wide text-muted-foreground">Kullanılan Araçlar</div>
              {tumKaynaklar.length ? (
                <div className="space-y-1.5">
                  {tumKaynaklar.map((k) => (
                    <div key={k.etiket} className="rounded-lg border bg-card px-2.5 py-2">
                      <div className="font-medium text-foreground">{k.etiket}</div>
                      <div className="text-xs text-muted-foreground">{k.sayfa ? "Modüle bağlı" : "Salt okunur"}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground">Bu sohbette henüz araç kullanılmadı.</p>
              )}
            </div>

            {sayfaLinkleri.length > 0 && (
              <div className="border-t pt-3">
                <div className="mb-2 font-mono text-xs uppercase tracking-wide text-muted-foreground">İlgili Ekranlar</div>
                <div className="space-y-1">
                  {sayfaLinkleri.map((l) => (
                    <button
                      key={l.sayfa}
                      type="button"
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                      onClick={() => void sayfaAc(l.sayfa)}
                    >
                      <span className="truncate">{l.etiket}</span>
                      <ExternalLink className="size-3.5 shrink-0 text-primary" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t pt-3">
              <div className="mb-2 font-mono text-xs uppercase tracking-wide text-muted-foreground">Güvenlik Süzgeci</div>
              <div className="space-y-1.5 rounded-lg border bg-card px-2.5 py-2 text-muted-foreground">
                <div className="flex items-center justify-between gap-2" title="Metin ve araçlarda maskelenir; görüntüde göndermeden önce kontrol edin">
                  <span className="flex items-center gap-1"><ShieldCheck className="size-3.5 text-emerald-600" /> TC &amp; IBAN</span>
                  <span className="font-medium text-emerald-600">Otomatik süzgeç</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Kapsam</span>
                  <span className="truncate font-medium text-foreground">{firma ? firma.kod : "Tüm firmalar"}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Yardımcı</span>
                  <span className="truncate font-medium text-foreground">{agent ? agent.ad : "Yalnız okur"}</span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}

      {buyuk && (
        <Dialog open onOpenChange={(a) => !a && setBuyuk(null)}>
          <DialogContent aria-describedby={undefined} className="max-h-[92vh] overflow-auto sm:max-w-[92vw]">
            <DialogHeader><DialogTitle>Persis AI'ya gidecek görüntü</DialogTitle></DialogHeader>
            <img alt="Persis AI'ya gidecek görüntü" src={`data:image/jpeg;base64,${buyuk}`} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
});

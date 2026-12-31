/**
 * Persis AI sohbet `+` menüsü ve `/`, `@`, `#`, `?`, `!` sembol komut paleti.
 * Türkçe duyarsız arama, alt menü geçişi, klavye navigasyonu ve renkli rozet (chip) yardımcıları.
 */
import { useEffect, useRef } from "react";
import {
  ArrowLeft,
  Bot,
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FileText,
  FileType,
  Hash,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutTemplate,
  Paperclip,
  Plus,
  Presentation,
  Scale,
  Sparkles,
  Store,
  Telescope,
  Terminal,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type KisayolTuru = "skill" | "arac" | "modul" | "firma" | "donem" | "birim" | "mevzuat" | "artefact" | "taslak" | "sablon";

export interface SeciliKisayol {
  tur: KisayolTuru;
  kod: string;
  etiket: string;
  deger?: string;
}

export interface KisayolAracOzeti {
  ad: string;
  etiket: string;
  modul: string;
  aciklama: string;
  yazan: boolean;
}

export interface KisayolVerisi {
  araclar: KisayolAracOzeti[];
  firmalar: Array<{ id: number; kod: string; unvan: string }>;
  donemler: Array<{ kod: string; etiket: string }>;
  sablonlar?: Array<{ id: number; kod: string; ad: string; bicim: string; tabloTipi: string; varsayilan: boolean }>;
}

export type PaletModu = "+" | "/" | "@" | "#" | "?" | "!";

export type PaletEylemi =
  | { tur: "rozet"; kisayol: SeciliKisayol }
  | { tur: "belgeEkle" }
  | { tur: "goruntuEkle" }
  | { tur: "uzunIsToggle" }
  | { tur: "modelSec"; modelId: string }
  | { tur: "agentSec"; agentId: number | null }
  | { tur: "yeniSohbet" };

export interface PaletOgesi {
  id: string;
  grup: string;
  ikon: LucideIcon;
  baslik: string;
  aciklama: string;
  kisayolTusu?: string;
  altMenu?: PaletOgesi[];
  eylem?: PaletEylemi;
}

export const KISAYOL_SEMBOL: Record<KisayolTuru, string> = {
  skill: "/",
  arac: "@",
  modul: "@",
  firma: "#",
  donem: "#",
  birim: "#",
  mevzuat: "?",
  artefact: "!",
  taslak: "!",
  sablon: "#",
};

export const KISAYOL_RENK: Record<KisayolTuru, string> = {
  skill: "border-purple-500/35 bg-purple-500/12 text-purple-700 dark:text-purple-300",
  arac: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
  modul: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
  firma: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  donem: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  birim: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  mevzuat: "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  artefact: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
  taslak: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
  sablon: "border-teal-500/35 bg-teal-500/12 text-teal-700 dark:text-teal-300",
};

const trKucuk = (s: string) => s.toLocaleLowerCase("tr-TR");

const TEMEL_MODULLER = [
  { kod: "bordro", etiket: "Bordro", aciklama: "Dönem tahakkukları, vergi ve sapmalar" },
  { kod: "puantaj", etiket: "Puantaj", aciklama: "Günlük çalışma ve eksik gün kayıtları" },
  { kod: "reelMaliyet", etiket: "Reel Maliyet", aciklama: "Mağaza personel maliyeti ve ciro oranları" },
  { kod: "normKadro", etiket: "Norm Kadro", aciklama: "Norm vs fiili kadro ve destek dengesi" },
  { kod: "prim", etiket: "Prim", aciklama: "Mağaza ve personel prim hesapları" },
  { kod: "hukuk", etiket: "Hukuk", aciklama: "Dava, arabuluculuk ve icra dosyaları" },
  { kod: "izin", etiket: "İzin", aciklama: "Yıllık, mazeret ve raporlu izinler" },
  { kod: "beyanname", etiket: "Beyanname", aciklama: "APHB, MuhSGK ve teşvik özetleri" },
];

const BIRIMLER = [
  { kod: "MAGAZA", etiket: "Mağazalar", aciklama: "Mağaza personeli ve operasyonları" },
  { kod: "MERKEZ", etiket: "Merkez", aciklama: "Genel merkez birimleri" },
  { kod: "DEPO", etiket: "Depo", aciklama: "Depo ve lojistik personeli" },
];

const MEVZUAT_KALIPLARI = [
  { kod: "mevzuat", etiket: "Mevzuat ara", aciklama: "4857, 5510, 193 GVK, 488 DV, 6331 İSG, 6698 KVKK" },
  { kod: "parametre", etiket: "2026 Parametreler", aciklama: "Asgari ücret, SGK taban/tavan, GV dilimleri, kıdem tavanı" },
  { kod: "cikis-kodu", etiket: "SGK Çıkış Kodları", aciklama: "01–49 çıkış kodları, kıdem/ihbar/işsizlik hakkı" },
  { kod: "eksik-gun", etiket: "SGK Eksik Gün Kodları", aciklama: "01–29 kodları ve zorunlu dayanak belgeleri" },
  { kod: "tesvik", etiket: "Teşvik Rehberi", aciklama: "5510 (%2/%5), 6111, 14857 ve 5746 karşılaştırması" },
  { kod: "tazminat", etiket: "Tazminat Hesabı", aciklama: "Kıdem + ihbar + yıllık izin ücreti kontrolü" },
];

const ARTEFACT_OGELERI: PaletOgesi[] = [
  { id: "art-xlsx", grup: "İndirilebilir Dosyalar", ikon: FileSpreadsheet, baslik: "Excel (.xlsx) raporu", aciklama: "Çok sekmeli, otomatik genişlikli ve formüllü tablo", eylem: { tur: "rozet", kisayol: { tur: "artefact", kod: "excel", etiket: "Excel (.xlsx)" } } },
  { id: "art-pdf", grup: "İndirilebilir Dosyalar", ikon: FileText, baslik: "Antetli PDF raporu", aciklama: "KPI kutulu ve tablolu yönetici brifingi", eylem: { tur: "rozet", kisayol: { tur: "artefact", kod: "pdf", etiket: "Antetli PDF" } } },
  { id: "art-docx", grup: "İndirilebilir Dosyalar", ikon: FileType, baslik: "Word (.docx) belgesi", aciklama: "Düzenlenebilir rapor, tutanak veya prosedür", eylem: { tur: "rozet", kisayol: { tur: "artefact", kod: "docx", etiket: "Word (.docx)" } } },
  { id: "art-pptx", grup: "İndirilebilir Dosyalar", ikon: Presentation, baslik: "PowerPoint (.pptx) sunumu", aciklama: "Yönetim sunumu slaytları üret", eylem: { tur: "rozet", kisayol: { tur: "artefact", kod: "pptx", etiket: "Sunum (.pptx)" } } },
  { id: "art-ui", grup: "Görsel & Canlı Ekran", ikon: Sparkles, baslik: "Etkileşimli HTML kartı", aciklama: "Canlı simülatör, dashboard veya karşılaştırma tablosu", eylem: { tur: "rozet", kisayol: { tur: "artefact", kod: "ui", etiket: "Etkileşimli UI" } } },
  { id: "art-grafik", grup: "Görsel & Canlı Ekran", ikon: LayoutDashboard, baslik: "İleri Python grafiği (PNG)", aciklama: "Pareto, şelale, kutu dağılım veya kohort ısı haritası", eylem: { tur: "rozet", kisayol: { tur: "artefact", kod: "grafik", etiket: "Python Grafik" } } },
];

const TASLAK_OGELERI: PaletOgesi[] = [
  { id: "tas-skill", grup: "Bu Sohbetten Taslak Oluştur", ikon: Zap, baslik: "Skill olarak kaydet", aciklama: "Önce sohbette taslak üret, onayınızla /komut yap", eylem: { tur: "rozet", kisayol: { tur: "taslak", kod: "skill", etiket: "Skill taslağı" } } },
  { id: "tas-arac", grup: "Bu Sohbetten Taslak Oluştur", ikon: Wrench, baslik: "Araç olarak kur", aciklama: "Önce sohbette taslak üret, onayınızla araç kur", eylem: { tur: "rozet", kisayol: { tur: "taslak", kod: "arac", etiket: "Araç taslağı" } } },
  { id: "tas-oto", grup: "Bu Sohbetten Taslak Oluştur", ikon: Clock, baslik: "Otomasyon taslağı", aciklama: "Önce sohbette zamanlı akış taslağı çıkar", eylem: { tur: "rozet", kisayol: { tur: "taslak", kod: "otomasyon", etiket: "Otomasyon taslağı" } } },
];

export const PALET_BASLIK: Record<PaletModu, string> = {
  "+": "Ekle, Analiz Et & Üret",
  "/": "Komutlar & Skill'ler",
  "@": "Agent, Araçlar & Modüller",
  "#": "Veri Bağlamı & Kapsam",
  "?": "Mevzuat & Parametreler",
  "!": "Artefact & Kalıcı Taslak Üret",
};

export interface PaletKaynaklari {
  mod: PaletModu;
  sorgu: string;
  komutlar: ReadonlyArray<{ komut: string; baslik: string; aciklama: string }>;
  modeller: ReadonlyArray<{ id: string; ad: string; servis: string; ajan: boolean; yalnizAjan: boolean }>;
  agentlar: ReadonlyArray<{ id: number; ad: string; aciklama: string }>;
  seciliModelAjanDestekli: boolean;
  uzunIsAcik: boolean;
  ekDosyalar: ReadonlyArray<{ id: string; ad: string; uzanti: string }>;
  veri: KisayolVerisi | null;
}

const ARTEFACT_ARAC_ADI: Record<string, string> = {
  "art-xlsx": "excel_uret",
  "art-pdf": "pdf_rapor_uret",
  "art-docx": "docx_rapor_uret",
  "art-pptx": "pptx_sunum_uret",
  "art-ui": "etkilesimli_ekran",
  "art-grafik": "grafik_pareto",
};

const artefactOgeleriHazirla = (veri: KisayolVerisi | null): PaletOgesi[] => {
  if (!veri) return ARTEFACT_OGELERI;
  const acik = new Set(veri.araclar.map((a) => a.ad));
  return ARTEFACT_OGELERI.map((o) => {
    const hedef = ARTEFACT_ARAC_ADI[o.id];
    if (hedef && !acik.has(hedef)) {
      return {
        ...o,
        kisayolTusu: "Kapalı",
        aciklama: `${o.aciklama} (Persis AI > Araçlar'dan açın)`,
      };
    }
    return o;
  });
};

export function paletOgeleriniOlustur(k: PaletKaynaklari): { ogeler: PaletOgesi[]; toplamEslesme: number } {
  const q = trKucuk(k.sorgu.trim());
  const eslesir = (o: PaletOgesi) => !q || trKucuk(`${o.baslik} ${o.aciklama} ${o.grup}`).includes(q);
  const artefactOgeleri = artefactOgeleriHazirla(k.veri);
  let ham: PaletOgesi[] = [];

  if (k.mod === "+") {
    ham = [
      { id: "p-dosya", grup: "Dosya & Bağlam", ikon: Paperclip, baslik: "Fotoğraf ve belge ekle", aciklama: "Excel, CSV, PDF, Word, JSON, XML, TXT (en çok 15 MB)", kisayolTusu: "Ctrl+U", eylem: { tur: "belgeEkle" } },
      { id: "p-ekran", grup: "Dosya & Bağlam", ikon: ImageIcon, baslik: "Ekran görüntüsü ekle", aciklama: "TC ve IBAN otomatik karartılır (Ctrl+V destekli)", eylem: { tur: "goruntuEkle" } },
      ...(k.seciliModelAjanDestekli
        ? [{ id: "p-derin", grup: "Dosya & Bağlam", ikon: Telescope, baslik: k.uzunIsAcik ? "Derin analizi kapat" : "Derin analiz (Uzun iş)", aciklama: "Çok adımlı raporlama ve çapraz denetim modu", kisayolTusu: k.uzunIsAcik ? "Açık" : "Kapalı", eylem: { tur: "uzunIsToggle" as const } }]
        : []),
      { id: "p-py", grup: "Dosya & Bağlam", ikon: Terminal, baslik: "Python veri analizi", aciklama: "İzole Python sandbox'ta pandas/numpy analizi başlat", eylem: { tur: "rozet", kisayol: { tur: "arac", kod: "python_analiz", etiket: "python_analiz" } } },
      ...artefactOgeleri,
      ...TASLAK_OGELERI,
    ];
  } else if (k.mod === "/") {
    const modelAlt: PaletOgesi[] = k.modeller.map((m) => ({
      id: `m-${m.id}`,
      grup: "Modeller",
      ikon: Sparkles,
      baslik: `${m.ad} · ${m.servis}`,
      aciklama: m.yalnizAjan ? "Yalnız uzun iş (ajan)" : m.ajan ? "Hızlı ve uzun iş destekler" : "Hızlı sohbet",
      eylem: { tur: "modelSec", modelId: m.id },
    }));
    const agentAlt: PaletOgesi[] = [
      { id: "a-asistan", grup: "Yardımcılar", ikon: Sparkles, baslik: "Asistan (Yalnız okur)", aciklama: "Genel okuma, hesap ve analiz", eylem: { tur: "agentSec", agentId: null } },
      ...k.agentlar.map((a) => ({
        id: `a-${a.id}`,
        grup: "Yardımcılar",
        ikon: Bot,
        baslik: a.ad,
        aciklama: a.aciklama || "Özelleşmiş Persis AI agentı",
        eylem: { tur: "agentSec" as const, agentId: a.id },
      })),
    ];
    ham = [
      ...k.komutlar.map((s) => ({
        id: `sk-${s.komut}`,
        grup: "Kayıtlı Skill'ler",
        ikon: Zap,
        baslik: `/${s.komut}`,
        aciklama: `${s.baslik}${s.aciklama ? ` — ${s.aciklama}` : ""}`,
        eylem: { tur: "rozet" as const, kisayol: { tur: "skill" as const, kod: s.komut, etiket: `/${s.komut}` } },
      })),
      ...(modelAlt.length ? [{ id: "cmd-model", grup: "Yerleşik Komutlar", ikon: Sparkles, baslik: "Model değiştir", aciklama: "Kullanılan yapay zekâ modelini seç", altMenu: modelAlt }] : []),
      ...(k.agentlar.length ? [{ id: "cmd-agent", grup: "Yerleşik Komutlar", ikon: Bot, baslik: "Agent seç", aciklama: "Özelleşmiş agent ile konuş", altMenu: agentAlt }] : []),
      { id: "cmd-yeni", grup: "Yerleşik Komutlar", ikon: Plus, baslik: "Yeni sohbet başlat", aciklama: "Temiz bağlamla sıfırdan başla", eylem: { tur: "yeniSohbet" } },
      { id: "cmd-skill", grup: "Yerleşik Komutlar", ikon: Zap, baslik: "Skill taslağı oluştur", aciklama: "Bu sohbetten /komut taslağı hazırla", eylem: { tur: "rozet", kisayol: { tur: "taslak", kod: "skill", etiket: "Skill taslağı" } } },
      { id: "cmd-arac", grup: "Yerleşik Komutlar", ikon: Wrench, baslik: "Araç taslağı oluştur", aciklama: "Yazıyla yeni Persis AI aracı tasarla", eylem: { tur: "rozet", kisayol: { tur: "taslak", kod: "arac", etiket: "Araç taslağı" } } },
    ];
  } else if (k.mod === "@") {
    const agentOgeleri: PaletOgesi[] = k.agentlar.map((a) => ({
      id: `at-a-${a.id}`,
      grup: "Agentlar",
      ikon: Bot,
      baslik: a.ad,
      aciklama: a.aciklama || "Agentı seç",
      eylem: { tur: "agentSec", agentId: a.id },
    }));
    const aracOgeleri: PaletOgesi[] = (k.veri?.araclar ?? []).map((a) => ({
      id: `at-t-${a.ad}`,
      grup: `Araç Kataloğu (${k.veri?.araclar.length ?? 0} araç)`,
      ikon: Wrench,
      baslik: a.etiket,
      aciklama: `${a.modul} · ${a.ad}${a.aciklama ? ` — ${a.aciklama}` : ""}`,
      eylem: { tur: "rozet", kisayol: { tur: "arac", kod: a.ad, etiket: a.etiket } },
    }));
    const modulOgeleri: PaletOgesi[] = TEMEL_MODULLER.map((m) => ({
      id: `at-m-${m.kod}`,
      grup: "Modüller",
      ikon: LayoutDashboard,
      baslik: m.etiket,
      aciklama: m.aciklama,
      eylem: { tur: "rozet", kisayol: { tur: "modul", kod: m.kod, etiket: m.etiket } },
    }));

    const eslesenAgent = agentOgeleri.filter(eslesir);
    const eslesenModul = modulOgeleri.filter(eslesir);
    const eslesenArac = aracOgeleri.filter(eslesir);
    const sinirliArac = eslesenArac.slice(0, 24);
    return {
      ogeler: [...eslesenAgent, ...sinirliArac, ...eslesenModul],
      toplamEslesme: eslesenAgent.length + eslesenArac.length + eslesenModul.length,
    };
  } else if (k.mod === "#") {
    ham = [
      { id: "f-tum", grup: "Firma Kapsamı", ikon: Building2, baslik: "Tüm Firmalar", aciklama: "Yetkili olduğunuz bütün aktif firmalar", eylem: { tur: "rozet", kisayol: { tur: "firma", kod: "tum", etiket: "Tüm Firmalar" } } },
      ...(k.veri?.firmalar ?? []).map((f) => ({
        id: `f-${f.id}`,
        grup: "Firma Kapsamı",
        ikon: Building2,
        baslik: f.unvan,
        aciklama: f.kod,
        eylem: { tur: "rozet" as const, kisayol: { tur: "firma" as const, kod: f.kod, etiket: f.unvan, deger: String(f.id) } },
      })),
      ...(k.veri?.donemler ?? []).map((d) => ({
        id: `d-${d.kod}`,
        grup: "Dönem",
        ikon: Calendar,
        baslik: d.kod,
        aciklama: d.etiket,
        eylem: { tur: "rozet" as const, kisayol: { tur: "donem" as const, kod: d.kod, etiket: d.kod } },
      })),
      ...BIRIMLER.map((b) => ({
        id: `b-${b.kod}`,
        grup: "Birim",
        ikon: Store,
        baslik: b.etiket,
        aciklama: b.aciklama,
        eylem: { tur: "rozet" as const, kisayol: { tur: "birim" as const, kod: b.kod, etiket: b.etiket } },
      })),
      ...(k.veri?.sablonlar ?? []).map((s) => ({
        id: `sb-${s.id}`,
        grup: "Şablonlar",
        ikon: LayoutTemplate,
        baslik: s.ad,
        aciklama: `${s.bicim.toUpperCase()} · ${s.tabloTipi} · ${s.kod}`,
        ...(s.varsayilan ? { kisayolTusu: "Varsayılan" } : {}),
        eylem: { tur: "rozet" as const, kisayol: { tur: "sablon" as const, kod: s.kod, etiket: s.ad } },
      })),
      ...k.ekDosyalar.map((d) => ({
        id: `ek-${d.id}`,
        grup: "Eklenen Dosyalar",
        ikon: Hash,
        baslik: d.ad,
        aciklama: `${d.uzanti.toUpperCase()} dosyası`,
        eylem: { tur: "rozet" as const, kisayol: { tur: "arac" as const, kod: "yuklenen_dosya_oku", etiket: d.ad, deger: d.id } },
      })),
    ];
  } else if (k.mod === "?") {
    ham = MEVZUAT_KALIPLARI.map((m) => ({
      id: `q-${m.kod}`,
      grup: "Hızlı Mevzuat & Parametre",
      ikon: Scale,
      baslik: m.etiket,
      aciklama: m.aciklama,
      eylem: { tur: "rozet", kisayol: { tur: "mevzuat", kod: m.kod, etiket: m.etiket } },
    }));
  } else {
    ham = [...artefactOgeleri, ...TASLAK_OGELERI];
  }

  const suzulen = ham.filter(eslesir);
  return { ogeler: suzulen, toplamEslesme: suzulen.length };
}

interface PaletProps {
  mod: PaletModu;
  sorgu: string;
  ortali: boolean;
  ogeler: PaletOgesi[];
  toplamEslesme: number;
  aktifIndeks: number;
  altBaslik: string | null;
  onAktifDegis: (i: number) => void;
  onSec: (o: PaletOgesi) => void;
  onGeri: () => void;
}

export function PersisAiKomutPaleti({
  mod,
  sorgu,
  ortali,
  ogeler,
  toplamEslesme,
  aktifIndeks,
  altBaslik,
  onAktifDegis,
  onSec,
  onGeri,
}: PaletProps) {
  const aktifRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    aktifRef.current?.scrollIntoView({ block: "nearest" });
  }, [aktifIndeks, altBaslik, mod]);

  let sonGrup = "";

  return (
    <div
      role="listbox"
      aria-label={altBaslik ?? PALET_BASLIK[mod]}
      className={cn(
        "absolute inset-x-0 z-30 flex max-h-80 flex-col overflow-hidden rounded-2xl border bg-popover shadow-lg",
        ortali ? "top-full mt-2" : "bottom-full mb-2",
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-xs">
        <span className="font-semibold text-foreground">{altBaslik ?? `${mod}  ${PALET_BASLIK[mod]}`}</span>
        <div className="flex items-center gap-2">
          {sorgu.trim() && (
            <span className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              {sorgu.trim()}
            </span>
          )}
          {altBaslik && (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-primary hover:bg-accent"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onGeri}
            >
              <ArrowLeft className="size-3" /> Geri
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {ogeler.length === 0 ? (
          <div className="px-3 py-5 text-center text-xs text-muted-foreground">Eşleşen öğe bulunamadı.</div>
        ) : (
          ogeler.map((o, idx) => {
            const Ikon = o.ikon;
            const grupBasligi = o.grup !== sonGrup;
            sonGrup = o.grup;
            const aktif = idx === aktifIndeks;
            return (
              <div key={o.id}>
                {grupBasligi && (
                  <div className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {o.grup}
                  </div>
                )}
                <button
                  ref={aktif ? aktifRef : null}
                  type="button"
                  role="option"
                  aria-selected={aktif}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    aktif ? "bg-accent text-foreground" : "hover:bg-accent/60",
                  )}
                  onMouseEnter={() => onAktifDegis(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSec(o)}
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-card text-primary">
                    <Ikon className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="shrink-0 text-[13px] font-medium">{o.baslik}</span>
                      <span className="truncate text-xs text-muted-foreground">{o.aciklama}</span>
                    </span>
                  </span>
                  {o.kisayolTusu && (
                    <span className="shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                      {o.kisayolTusu}
                    </span>
                  )}
                  {o.altMenu && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
        <span>↑↓ gezin · Enter / Tab seç · → alt menü · Esc kapat</span>
        <span className="tabular-nums">
          {toplamEslesme > ogeler.length ? `${ogeler.length} / ${toplamEslesme} öğe` : `${toplamEslesme} öğe`}
        </span>
      </div>
    </div>
  );
}

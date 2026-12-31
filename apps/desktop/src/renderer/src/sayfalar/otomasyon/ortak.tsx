/** Otomasyon ekranlarının ortak parçaları: grup renkleri, simgeler, durum etiketleri, kayıt tablosu. */
import type { ReactNode } from "react";
import {
  AlarmClock, ArrowDownUp, Banknote, BarChart3, BellRing, BookText, Bot, Briefcase, Building2, CalendarClock, CalendarDays, CheckCheck, CircleHelp, ClipboardList, Clock3, Combine, FilePlus2, FileText, Filter, FolderOpen, Globe, Plug2, Search, Send, Shapes, Fingerprint, FunctionSquare, GitBranch, GitFork, HandCoins, Hourglass,
  Landmark, List, ListChecks, ListEnd, Mail, MessageSquare, OctagonX, Play, Receipt, Scale, ShieldPlus, Sigma, Sparkles, Split, StickyNote, Table2, Tags, TriangleAlert, User, UserCheck, Users, Wallet, Workflow, Zap, type LucideIcon, ScanText,
} from "lucide-react";
import { dugumTanimi, gosterDeger, type Alan, type CalismaHali, type GorunenOge, type GrupKodu, type OneriDurumu } from "@bordro/db/akis";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const yeniId = (): string => Math.random().toString(36).slice(2, 9);

export const GRUP_RENGI: Record<GrupKodu, { serit: string; simge: string; tutamak: string }> = {
  tetik: { serit: "border-l-violet-500", simge: "bg-violet-500/12 text-violet-600 dark:text-violet-400", tutamak: "!bg-violet-500" },
  mantik: { serit: "border-l-sky-500", simge: "bg-sky-500/12 text-sky-600 dark:text-sky-400", tutamak: "!bg-sky-500" },
  donustur: { serit: "border-l-cyan-600", simge: "bg-cyan-600/12 text-cyan-700 dark:text-cyan-400", tutamak: "!bg-cyan-600" },
  veri: { serit: "border-l-slate-500", simge: "bg-slate-500/12 text-slate-600 dark:text-slate-300", tutamak: "!bg-slate-500" },
  ai: { serit: "border-l-fuchsia-600", simge: "bg-fuchsia-600/12 text-fuchsia-700 dark:text-fuchsia-400", tutamak: "!bg-fuchsia-600" },
  insan: { serit: "border-l-amber-500", simge: "bg-amber-500/15 text-amber-700 dark:text-amber-400", tutamak: "!bg-amber-500" },
  eylem: { serit: "border-l-emerald-600", simge: "bg-emerald-600/12 text-emerald-700 dark:text-emerald-400", tutamak: "!bg-emerald-600" },
};
const SIMGE: Record<string, LucideIcon> = {
  zaman: AlarmClock, olay: Zap, yaklasan: CalendarClock, elle: Play, hata: TriangleAlert, kosul: GitBranch, dal: Split, filtre: Filter, birlestir: Combine, bekle: Hourglass, altAkis: Workflow, dur: OctagonX,
  hesapla: FunctionSquare, ozetle: Sigma, sirala: ArrowDownUp, sinirla: ListEnd, tekille: ListChecks, liste: List, grafikRapor: BarChart3, personeller: Users, personelKarti: User, belgeKontrol: FileText, izinler: CalendarDays, izinBakiyesi: CalendarDays, avanslar: HandCoins,
  eksikGun: Fingerprint, mesailer: Clock3, normKadro: Building2, pdksDurumu: Fingerprint, ayOzeti: ClipboardList, bordrolar: Receipt, bordroOnerileri: Receipt, icraDosyalari: Scale, arabuluculuklar: Scale, odemeler: Banknote, sgkRaporlari: ShieldPlus, belgeOku: ScanText,
  taseronDonem: Briefcase, gorevler: ListChecks, rapor: Table2, sorgu: Table2, veriKontrol: CheckCheck, onay: UserCheck, sor: CircleHelp, uyari: BellRing, gorev: ListChecks, takvim: CalendarDays, ileti: MessageSquare, not: StickyNote, belge: BookText,
  agent: Bot, modeleSor: Sparkles, siniflandir: Tags, eposta: Mail, odeme: Banknote, izinKaydi: CalendarDays, avansKaydi: HandCoins, bordroKalemi: Wallet, finans: Landmark,
  notion_ara: Search, notion_sayfa_oku: FileText, notion_tablo_oku: Table2, notion_sayfa_ac: FilePlus2, notion_sayfaya_ekle: FilePlus2, notion_tabloya_ekle: Table2, miro_pano_ara: Search, miro_pano_oku: Shapes, miro_pano_ac: Shapes, miro_not_ekle: StickyNote, miro_kart_ekle: StickyNote,
  telegram_gonder: Send, http_al: Globe, http_gonder: Globe, mcp_cagir: Plug2, klasor_listele: FolderOpen, klasor_dosya_oku: FolderOpen, klasore_yaz: FolderOpen, drive_ara: Search, drive_dosya_yaz: FilePlus2, google_takvim_oku: CalendarDays, google_takvime_ekle: CalendarDays, google_tablo_oku: Table2, google_tabloya_ekle: Table2, gmail_ara: Search, gmail_oku: Mail,
};
export function Simge({ tur, className }: { tur: string; className?: string }) { const I = SIMGE[tur] ?? GitFork; return <I className={className} />; }
export function SimgeKutusu({ tur, buyuk }: { tur: string; buyuk?: boolean }) {
  const g = dugumTanimi(tur)?.grup ?? "eylem";
  return <span className={cn("grid shrink-0 place-items-center rounded-md", buyuk ? "size-9" : "size-7", GRUP_RENGI[g].simge)}><Simge tur={tur} className={buyuk ? "size-5" : "size-4"} /></span>;
}

const HAL: Record<CalismaHali, { ad: string; renk: string }> = {
  SIRADA: { ad: "Sırada", renk: "bg-slate-500/15 text-slate-700 dark:text-slate-300" }, "ÇALIŞIYOR": { ad: "Çalışıyor", renk: "bg-sky-500/15 text-sky-700 dark:text-sky-300" }, "BEKLİYOR": { ad: "Bekliyor", renk: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  "BİTTİ": { ad: "Bitti", renk: "bg-emerald-600/15 text-emerald-700 dark:text-emerald-400" }, HATA: { ad: "Hata", renk: "bg-rose-500/15 text-rose-700 dark:text-rose-400" }, DURDURULDU: { ad: "Durduruldu", renk: "bg-muted text-muted-foreground" },
};
export const HalRozeti = ({ hal }: { hal: CalismaHali }) => <Badge variant="outline" className={cn("border-transparent", HAL[hal].renk)}>{HAL[hal].ad}</Badge>;
const ONERI: Record<OneriDurumu, string> = { "BEKLİYOR": "Bekliyor", YAPILACAK: "Yapılacak", UYGULANIYOR: "Yapılıyor", UYGULANDI: "Yapıldı", "REDDEDİLDİ": "Reddedildi", HATA: "Hata", "SÜRESİ DOLDU": "Süresi doldu", "DÜŞTÜ": "Düştü" };
export const oneriDurumAdi = (d: OneriDurumu, tur: string): string => (d !== "UYGULANDI" ? ONERI[d] : tur === "onay" ? "Onaylandı" : tur === "sor" ? "Yanıtlandı" : tur === "uyari" ? "Görüldü" : ONERI[d]);

const Z = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const zamanYaz = (iso: string | null): string => (iso ? Z.format(new Date(iso)) : "");
export const tarihYaz = (t: string | null): string => (t ? t.split("-").reverse().join(".") : "");
export function sureYaz(bas: string | null, bit: string | null): string {
  if (!bas || !bit) return "";
  const sn = (Date.parse(bit) - Date.parse(bas)) / 1000;
  return sn < 1 ? "1 sn'den kısa" : sn < 90 ? `${Math.round(sn)} sn` : sn < 5400 ? `${Math.round(sn / 60)} dk` : sn < 129_600 ? `${Math.round(sn / 3600)} saat` : `${Math.round(sn / 86_400)} gün`;
}

const GUN_ALANLARI = new Map([["bugun", "Bugün"], ["donem", "Dönem"], ["oncekiDonem", "Önceki dönem"], ["saat", "Saat"]]);
/** Adımdan geçen kayıtlar. Sütun adları katalogdaki etiketlerden gelir. */
export function KayitTablosu({ kayitlar, toplam, alanlar }: { kayitlar: GorunenOge[]; toplam: number; alanlar?: readonly Alan[] }) {
  if (!kayitlar.length) return <p className="rounded-md bg-muted/40 px-3 py-4 text-center text-xs text-muted-foreground">{toplam ? "Kayıt içeriği gösterilmiyor." : "Kayıt yok."}</p>;
  // Önce adımların eklediği alanlar (katalogdaki sırayla), sonda her kayıtta bulunan gün bilgileri
  const etiket = new Map([...GUN_ALANLARI, ...(alanlar ?? []).map((a) => [a.ad, a.etiket] as const)]), yer = new Map((alanlar ?? []).map((a, i) => [a.ad, i])), sira = (a: string) => (GUN_ALANLARI.has(a) ? 1000 : yer.get(a) ?? 500);
  const adlar = [...new Set(kayitlar.flatMap((k) => Object.keys(k)))].filter((a) => a !== "personelId" && a !== "firmaId").sort((a, b) => sira(a) - sira(b));
  return (
    <div>
      <div className="max-h-72 overflow-auto rounded-md border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted"><tr>{adlar.map((a) => <th key={a} title={`{${a}}`} className="px-2 py-1 text-left font-medium whitespace-nowrap">{etiket.get(a) ?? a}</th>)}</tr></thead>
          <tbody>{kayitlar.map((k, i) => <tr key={i} className="border-t">{adlar.map((a) => <td key={a} className="max-w-64 truncate px-2 py-1 tabular-nums" title={gosterDeger(k[a])}>{gosterDeger(k[a])}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {toplam > kayitlar.length && <p className="mt-1 text-[11px] text-muted-foreground">İlk {kayitlar.length} kayıt; toplam {toplam}.</p>}
    </div>
  );
}

export const Bolme = ({ baslik, children, sag }: { baslik: ReactNode; children: ReactNode; sag?: ReactNode }) => (
  <section className="space-y-2"><div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold text-muted-foreground">{baslik}</h3>{sag}</div>{children}</section>
);
export const Bilgi = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn("rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground", className)}>{children}</div>;

/** Veri Kaynakları ekranlarının ortak parçaları: tür ve hedef adları, durum rozeti, zaman yazımı. */
import { AlertCircle, CheckCircle2, Clock, Cloud, Database, FileSpreadsheet, FolderInput, HardDrive, Mail, PauseCircle, RefreshCw, Sheet, type LucideIcon } from "lucide-react";
import type { VeriKaynagi, VeriKaynagiHedefi, VeriKaynagiTuru, VeriKaynagiSurucu } from "../../../../shared/api";
import { cn } from "@/lib/utils";

export const TUR: Record<VeriKaynagiTuru, { ad: string; aciklama: string; ikon: LucideIcon }> = {
  HARICI_SQL: { ad: "Veritabanı", aciklama: "SQL Server, PostgreSQL, MySQL, SQLite, ODBC", ikon: Database },
  EXCEL_DOSYA: { ad: "Excel ya da tablo dosyası", aciklama: "Bu sunucuda ya da ağdaki bir bilgisayarda tek dosya", ikon: FileSpreadsheet },
  KLASOR: { ad: "Klasör", aciklama: "Bu sunucuda ya da ağda (PDF, Excel, CSV…)", ikon: FolderInput },
  GOOGLE_SHEETS: { ad: "Google Sheets", aciklama: "Paylaşılan tablo", ikon: Sheet },
  EPOSTA_IMAP: { ad: "E-posta", aciklama: "Gelen postadaki Excel eki", ikon: Mail },
  SYNOLOGY_DSM: { ad: "Synology NAS", aciklama: "NAS'taki dosya ya da klasör (QuickConnect dahil; PDF, Excel…)", ikon: HardDrive },
  REST_API: { ad: "REST API", aciklama: "Başka bir programın servisi", ikon: Cloud },
};
export const HEDEF: Record<VeriKaynagiHedefi, { ad: string; modul: string; aciklama: string }> = {
  excel: { ad: "Excel Aktarım", modul: "iceaktar", aciklama: "Personel, izin, avans, ek ödeme, kesinti, icra" },
  pdks: { ad: "PDKS İçe Aktar", modul: "pdks", aciklama: "Giriş-çıkış ve puantaj dosyası" },
  zirve: { ad: "Zirve Aktarımı", modul: "aktarim", aciklama: "Zirve bordro Excel'i" },
  sgk_rapor: { ad: "SGK Raporlu Günler", modul: "sgkRapor", aciklama: "SGK iş göremezlik raporu PDF'leri (OCR'lı okuma, yalnız yeni dosyalar)" },
  belge: { ad: "Belge Okuyucu", modul: "belgeOkuyucu", aciklama: "Excel, CSV, PDF ve taranmış belge; kayıtlı şablonla okunur, siz onaylarsınız" },
};
const DURUM: Record<VeriKaynagi["durum"], { ad: string; ikon: LucideIcon; sinif: string }> = {
  BAGLI: { ad: "Bağlı", ikon: CheckCircle2, sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  CEKIYOR: { ad: "Veri çekiyor", ikon: RefreshCw, sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  HATA: { ad: "Bağlanamadı", ikon: AlertCircle, sinif: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
  PASIF: { ad: "Duraklatıldı", ikon: PauseCircle, sinif: "bg-muted text-muted-foreground" },
  BEKLIYOR: { ad: "Bağlanıyor", ikon: Clock, sinif: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
};
export function DurumRozeti({ durum }: { durum: VeriKaynagi["durum"] }) {
  const d = DURUM[durum];
  return <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", d.sinif)}><d.ikon className={cn("size-3.5", durum === "CEKIYOR" && "animate-spin")} />{d.ad}</span>;
}
export const zaman = (t: string) => new Date(t).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });
export function onceki(t: string | null): string {
  if (!t) return "Henüz yok";
  const dk = Math.floor((Date.now() - Date.parse(t)) / 60_000);
  return dk < 1 ? "Az önce" : dk < 60 ? `${dk} dk önce` : dk < 1440 ? `${Math.floor(dk / 60)} saat önce` : zaman(t);
}
export const sayi = (n: number) => n.toLocaleString("tr-TR");
export const siklik = (dk: number) => (dk === 0 ? "yalnız elle" : dk < 60 ? `${dk} dakikada bir` : dk === 60 ? "saatte bir" : dk === 1440 ? "günde bir" : `${dk / 60} saatte bir`);
export const secimSinifi = "h-8 w-full rounded-md border border-input bg-background px-2 text-sm";

/** Dosyaları sunucuda kendiliğinden okunan hedefler: klasördeki her yeni dosya okunur, dosya işaretlenmez. */
export const okunanHedef = (h: VeriKaynagiHedefi | null): h is "sgk_rapor" | "belge" => h === "sgk_rapor" || h === "belge";

/** Klasör + dosya adı; ayraç klasörün yazımına uyar (`D:\Raporlar\a.xlsx`, `PDKS/a.xlsx`). */
export const yolBirlestir = (klasor: string | null, ad: string): string => (!klasor ? ad : /[\\/]$/.test(klasor) ? klasor + ad : `${klasor}${klasor.includes("\\") ? "\\" : "/"}${ad}`);
/** Son ayraçtan böler; `D:\a.xlsx` → `D:\` + `a.xlsx`. */
export function yolBol(yol: string): [klasor: string, ad: string] {
  const y = yol.replace(/^\s*"|"\s*$/g, ""), i = Math.max(y.lastIndexOf("\\"), y.lastIndexOf("/"));
  return i < 0 ? ["", y] : [/^([\\/]*|[A-Za-z]:)$/.test(y.slice(0, i)) ? y.slice(0, i + 1) : y.slice(0, i), y.slice(i + 1)];
}
export const agYolu = (yol: string | null): boolean => /^[\\/]{2}/.test(yol?.trim().replace(/^"/, "") ?? "");
/** Bir üst klasör; diskin ya da ağ paylaşımının kökünden sonra başlangıç listesi (boş). */
export function ustKlasor(yol: string): string {
  if (/^([A-Za-z]:\\?|\/|\\\\[^\\]+\\[^\\]+\\?)$/.test(yol)) return "";
  return yolBol(yol.replace(/[\\/]$/, ""))[0];
}
/** Sunucudaki ağ sürücüsünün harfi yerine gerçek adresi: `X:\a` → `\\nas\ortak\a` (program Windows hizmeti olarak harfi göremez). */
export function gercekYol(yol: string, suruculer: VeriKaynagiSurucu[]): string {
  const y = yol.trim().replace(/^"|"$/g, ""), s = suruculer.find((x) => x.harf === y.slice(0, 2).toUpperCase());
  return s ? s.yol.replace(/\\+$/, "") + y.slice(2).replace(/\//g, "\\").replace(/\\+$/, "") : y;
}

/** Tablo başlık bileşenleri: ikonlu kompakt alt başlık ve katlanabilir, tema renkli üst grup başlığı. */
import { useEffect, useState } from "react";
import type { ColDef, ColGroupDef, IHeaderGroupParams, IHeaderParams } from "ag-grid-community";
import {
  Building2,
  Calendar,
  CalendarOff,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Hash,
  Mail,
  MapPin,
  MinusCircle,
  Phone,
  Shield,
  Tag,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { trAramaMetni } from "@/lib/grid";
import { cn } from "@/lib/utils";

export interface BaslikIkonBilgisi {
  ikon: LucideIcon;
  ikonSinif?: string;
}

export type GrupBaslikTon = "birincil" | "yesil" | "kirmizi" | "amber" | "mor";

const GRUP_TON_SINIFI: Record<GrupBaslikTon, { kapsayici: string; ikon: string; sayac: string }> = {
  birincil: {
    kapsayici: "border-t-primary/75 text-primary bg-primary/[0.045]",
    ikon: "text-primary/85",
    sayac: "bg-primary/12 text-primary",
  },
  yesil: {
    kapsayici: "border-t-emerald-500/80 text-emerald-700 dark:text-emerald-400 bg-emerald-500/[0.05]",
    ikon: "text-emerald-600 dark:text-emerald-400",
    sayac: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  kirmizi: {
    kapsayici: "border-t-rose-500/80 text-rose-700 dark:text-rose-400 bg-rose-500/[0.05]",
    ikon: "text-rose-600 dark:text-rose-400",
    sayac: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  amber: {
    kapsayici: "border-t-amber-500/80 text-amber-700 dark:text-amber-400 bg-amber-500/[0.055]",
    ikon: "text-amber-600 dark:text-amber-400",
    sayac: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  mor: {
    kapsayici: "border-t-violet-500/80 text-violet-700 dark:text-violet-400 bg-violet-500/[0.05]",
    ikon: "text-violet-600 dark:text-violet-400",
    sayac: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  },
};

export interface IkonluBaslikParams extends IHeaderParams {
  ikon?: LucideIcon;
  ikonSinif?: string;
}

/** AG Grid innerHeaderComponent: sıralama, hover süzgeç hapı ve yeniden boyutlandırmayı koruyarak ikon gösterir. */
export function IkonluBaslik({ displayName, ikon: Ikon, ikonSinif }: IkonluBaslikParams) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      {Ikon && <Ikon className={cn("size-3 shrink-0", ikonSinif ?? "text-primary/75")} aria-hidden="true" />}
      <span className="truncate">{displayName}</span>
    </span>
  );
}

export interface KatlanirGrupBaslikParams extends IHeaderGroupParams {
  ikon?: LucideIcon;
  ton?: GrupBaslikTon;
  aciklama?: string;
}

/** AG Grid headerGroupComponent: üst grup başlıklarını tek tıkla açıp kapatır ve tema tonuyla vurgular. */
export function KatlanirGrupBaslik({
  columnGroup,
  displayName,
  setExpanded,
  ikon: Ikon,
  ton = "birincil",
  aciklama,
}: KatlanirGrupBaslikParams) {
  const [acik, setAcik] = useState(() => columnGroup.isExpanded());
  const saglananGrup = columnGroup.getProvidedColumnGroup();
  const katlanabilir = columnGroup.isExpandable();
  const altSayisi = saglananGrup.getLeafColumns().length;
  const stil = GRUP_TON_SINIFI[ton];

  useEffect(() => {
    const guncelle = () => setAcik(columnGroup.isExpanded());
    guncelle();
    saglananGrup.addEventListener("expandedChanged", guncelle);
    return () => {
      saglananGrup.removeEventListener("expandedChanged", guncelle);
    };
  }, [columnGroup, saglananGrup]);

  const degistir = () => {
    if (!katlanabilir) return;
    setExpanded(!columnGroup.isExpanded());
  };

  return (
    <div
      role={katlanabilir ? "button" : undefined}
      tabIndex={katlanabilir ? 0 : undefined}
      onClick={degistir}
      onKeyDown={(e) => {
        if (katlanabilir && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          degistir();
        }
      }}
      title={aciklama ?? (katlanabilir ? (acik ? `${displayName} grubunu daralt` : `${displayName} grubunu genişlet (${altSayisi} sütun)`) : displayName)}
      className={cn(
        "flex h-full w-full min-w-0 items-center justify-center gap-1.5 border-t-2 px-2 text-[11.5px] font-semibold transition-colors select-none",
        stil.kapsayici,
        katlanabilir && "cursor-pointer hover:brightness-95 dark:hover:brightness-115",
      )}
    >
      {Ikon && <Ikon className={cn("size-3 shrink-0", stil.ikon)} aria-hidden="true" />}
      <span className="truncate">{displayName}</span>
      {katlanabilir && !acik && (
        <span className={cn("tabular shrink-0 rounded-full px-1.5 text-[10px] leading-4 font-semibold", stil.sayac)}>
          {altSayisi}
        </span>
      )}
      {katlanabilir && (
        <span className="shrink-0 opacity-70" aria-hidden="true">
          {acik ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        </span>
      )}
    </div>
  );
}

/** Başlık veya alan adına göre kompakt ve tema uyumlu varsayılan başlık ikonu seçer. */
export function varsayilanBaslikIkonu<T>(col: ColDef<T>): BaslikIkonBilgisi | null {
  const baslik = col.headerName?.trim();
  if (!baslik || col.cellDataType === "boolean") return null;
  if (baslik.length <= 2) return null;
  if (col.width != null && col.width < 58) return null;

  const colId = col.colId ?? "";
  // Ek ödeme / kesinti sütunlarında ikon yok: grup başlığı (üst satır) zaten gösterir.
  if (colId.startsWith("o:") || colId.startsWith("k:")) return null;

  const anahtar = trAramaMetni(`${baslik} ${typeof col.field === "string" ? col.field : ""} ${colId}`);
  if (!anahtar) return null;

  const esles = (desen: RegExp) => desen.test(anahtar);

  if (esles(/\b(izin)\b/)) return { ikon: CalendarOff, ikonSinif: "text-amber-600/85 dark:text-amber-400/85" };
  if (esles(/\b(kesinti|avans|icra|haciz|nafaka|borc|bes)\b/)) return { ikon: MinusCircle, ikonSinif: "text-rose-600/85 dark:text-rose-400/85" };
  if (esles(/\b(sgk|vergi|gv|damga|istisna|matrah)\b/)) return { ikon: Shield, ikonSinif: "text-indigo-600/80 dark:text-indigo-400/80" };
  if (esles(/\b(mesai|fm|fm1|fm2|saat|sure|mola)\b/)) return { ikon: Clock, ikonSinif: "text-amber-600/85 dark:text-amber-400/85" };
  if (esles(/\b(iban|banka|hesap)\b/)) return { ikon: CreditCard, ikonSinif: "text-sky-600/80 dark:text-sky-400/80" };
  if (esles(/\b(telefon|gsm)\b/)) return { ikon: Phone, ikonSinif: "text-muted-foreground" };
  if (esles(/\b(eposta|e-posta|mail)\b/)) return { ikon: Mail, ikonSinif: "text-muted-foreground" };
  if (esles(/\b(net|odenecek|ucret|maas|tutar|brut|maliyet|ciro|kota|prim|odeme|tazm|pr|od)\b/)) {
    return { ikon: Wallet, ikonSinif: "text-emerald-600/85 dark:text-emerald-400/85" };
  }
  if (esles(/\b(firma|unvan|sube)\b/)) return { ikon: Building2, ikonSinif: "text-primary/75" };
  if (esles(/\b(sicil|kod|kodu|bordro_no|vergi_no|tc|no)\b/)) return { ikon: Hash, ikonSinif: "text-muted-foreground" };
  if (esles(/\b(ad|soyad|personel|alici|kisi)\b/)) return { ikon: User, ikonSinif: "text-primary/80" };
  if (esles(/\b(lokasyon|magaza|adres|il|ilce|bolge)\b/)) return { ikon: MapPin, ikonSinif: "text-sky-600/80 dark:text-sky-400/80" };
  if (esles(/\b(tarih|vade|donem|giris|cikis|gun|yil|ay)\b/)) return { ikon: Calendar, ikonSinif: "text-primary/75" };
  if (esles(/\b(durum|grup|kategori|konsept|aktif|karar|gorev|tur|sekil|tahakkuk)\b/)) return { ikon: Tag, ikonSinif: "text-primary/70" };

  return null;
}

/** Sütun tanımlarını özyinelemeli dolaşıp ikonlu başlık ve katlanır grup başlığı ekler. */
export function kolonlaraIkonEkle<T>(kolonlar: Array<ColDef<T> | ColGroupDef<T>>): Array<ColDef<T> | ColGroupDef<T>> {
  return kolonlar.map((item) => {
    if ("children" in item && Array.isArray(item.children)) {
      return {
        ...item,
        headerGroupComponent: item.headerGroupComponent ?? KatlanirGrupBaslik,
        children: kolonlaraIkonEkle(item.children as Array<ColDef<T> | ColGroupDef<T>>),
      };
    }
    const col = item as ColDef<T>;
    const mevcutParams = (col.headerComponentParams && typeof col.headerComponentParams === "object")
      ? (col.headerComponentParams as Record<string, unknown>)
      : null;
    if (col.headerComponent || mevcutParams?.innerHeaderComponent) {
      return col;
    }
    const ikonBilgi = varsayilanBaslikIkonu(col);
    if (!ikonBilgi) return col;
    return {
      ...col,
      headerComponentParams: {
        ...mevcutParams,
        innerHeaderComponent: IkonluBaslik,
        innerHeaderComponentParams: ikonBilgi,
      },
    };
  });
}

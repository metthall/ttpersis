/** Prim ekranlarının ortak biçimleri, sayı okuma ve küçük bileşenleri. */
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import type { PrimAyi, PrimGorevGirdisi, PrimKisiSatiri } from "../../../../shared/api";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type PrimHucreAdi = keyof PrimKisiSatiri["sonuc"]["hucreler"];
/** `baslik`: tablo sütunu (kısa), `aciklama`: ipucu ve değişiklik listesi. */
export interface HucreTanimi { ad: PrimHucreAdi; baslik: string; aciklama: string; carpan: boolean }
export const HUCRELER: readonly HucreTanimi[] = [
  { ad: "sat", baslik: "Satış %", aciklama: "Satış çarpanı", carpan: true }, { ad: "mud", baslik: "Müdür ×", aciklama: "Müdür çarpanı", carpan: true }, { ad: "bol", baslik: "Bölge ×", aciklama: "Bölge çarpanı", carpan: true },
  { ad: "kas", baslik: "Kasa/depo", aciklama: "Kasa, depo", carpan: false }, { ad: "bel", baslik: "Belge", aciklama: "Belge", carpan: false }, { ad: "onl", baslik: "Online", aciklama: "Online", carpan: false },
  { ad: "kam", baslik: "Kampanya", aciklama: "Kampanya", carpan: false }, { ad: "ek", baslik: "Ek (+/−)", aciklama: "Ekle / çıkar", carpan: false }, { ad: "say", baslik: "Sayım", aciklama: "Sayım kesintisi", carpan: false },
];
export const hucreBasligi = (h: string): string => (h === "yuz" ? "Satır yüzdesi" : h === "myz" ? "Mağaza yüzdesi" : h === "kot" ? "Kişisel kota" : (HUCRELER.find((x) => x.ad === h)?.aciklama ?? h));
export const carpanMi = (h: string): boolean => h === "yuz" || !!HUCRELER.find((x) => x.ad === h)?.carpan;
export const GOREVLER = [["SATIS", "Satış"], ["MUDUR", "Mağaza müdürü"], ["KASA", "Kasa"], ["DEPO", "Depo"], ["BOLGE", "Bölge müdürü"], ["DIGER", "Prim almayan"]] as const;
export const gorevAdi = (g: string): string => GOREVLER.find(([k]) => k === g)?.[1] ?? g;
const ROZET_SINIFI: Record<string, string> = {
  M: "bg-purple-600 text-white",
  "M/S": "bg-fuchsia-600 text-white",
  K: "bg-sky-600 text-white",
  "K/S": "bg-teal-600 text-white",
  D: "bg-amber-600 text-white",
  "D/S": "bg-orange-600 text-white",
};
/** Görev ve kota durumunu gösteren yuvarlak renkli kısa kod rozeti (M, M/S, K, K/S, D, D/S). */
export function GorevRozeti({ kod, className }: { kod: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-none",
        kod.length === 1 ? "size-5 px-0" : "h-5 min-w-7",
        ROZET_SINIFI[kod] ?? "bg-muted text-foreground",
        className,
      )}
      title={
        kod === "M" ? "Mağaza Müdürü"
          : kod === "M/S" ? "Mağaza Müdürü (Kotalı / Satışlı)"
            : kod === "K" ? "Kasa Sorumlusu"
              : kod === "K/S" ? "Kasa Sorumlusu (Kotalı / Satışlı)"
                : kod === "D" ? "Depo Sorumlusu"
                  : kod === "D/S" ? "Depo Sorumlusu (Kotalı / Satışlı)"
                    : kod
      }
    >
      {kod}
    </span>
  );
}
export const MAGAZA_TURLERI = [["NORMAL", "Normal"], ["VALMENTI", "Valmenti"], ["KOTASIZ", "Kotasız mağaza"], ["CADIR", "Çadır, garaj"]] as const;
export const PRIM_TURLERI: Record<string, string> = {
  SATIS: "Satış", VALMENTI: "Satış", KOTASIZ: "Satış", ROTASYON: "Diğer mağaza satışı", KENDI: "Kotasız satış", CADIR: "Çadır, garaj", MUDUR: "Müdür", KASA_DEPO: "Kasa ve depo", BELGE: "Belge ortalaması", ONLINE: "Online paket",
  BOLGE: "Bölge", BOLGE_MAGAZA: "Bölge", BOLGE_SEPET: "Bölge", KAMPANYA: "Kampanya", EK: "Ekle / çıkar",
};

const tamBicim = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }), oranBicim = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** Kuruş → tam TL gösterimi (primler tam TL'dir; ciro ve kota da tam TL gösterilir). */
export const tam = (kurus: number): string => tamBicim.format(Math.round(kurus / 100));
/** Adet: binlik ayraçlı tam sayı. */
export const sayiMetni = (n: number): string => tamBicim.format(n);
export const oran = (metin: string): string => oranBicim.format(Number(metin));
/** "1.04" → "%104" (mağaza yüzdeleri 2 basamağa kesilmiş gelir; bölge yüzdesi gösterimde aşağı kesilir). */
export const yuzde = (metin: string): string => `%${Math.floor(Number(metin) * 100 + 1e-7)}`;
export const hucreMetni = (h: string, deger: string): string => (h === "myz" ? yuzde(deger) : carpanMi(h) ? oran(deger) : tam(Number(deger)));

/** Yazılan sayı: "5.000" beş bin, "1,25" ve "1.25" bir tam yüzde yirmi beş. Nokta yalnız ardında tam üç hane varsa binlik sayılır. */
export function sayiOku(girdi: string): string {
  const s = girdi.trim().replace(/[−–]/g, "-").replace(/\s|TL|₺|%/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error("Sayı yazın");
  return s;
}
/** Hücreye yazılan metin → sunucunun beklediği değer; boş → null (kural değeri). */
export function hucreDegeri(h: string, girdi: string): string | null {
  if (!girdi.trim()) return null;
  const s = sayiOku(girdi);
  if (h === "myz") return String(Math.round(Number(s) * 100) / 10000);   // "100" → 1
  return carpanMi(h) ? s : String(Math.round(Number(s)) * 100);
}
export const kurusOku = (girdi: string): number => Math.round(Number(sayiOku(girdi || "0")) * 100);

export function Kart({ baslik, sag, children, className }: { baslik?: ReactNode; sag?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card", className)}>
      {(baslik || sag) && <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"><h2 className="text-sm font-semibold">{baslik}</h2>{sag}</header>}
      {children}
    </section>
  );
}
export const Bos = ({ children }: { children: ReactNode }) => <p className="px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
export const thS = "px-3 py-2 text-left font-medium", thN = "px-3 py-2 text-right font-medium", tdS = "px-3 py-2", tdN = "px-3 py-2 text-right tabular";
export function Tablo({ basliklar, children }: { basliklar: ReactNode; children: ReactNode }) {
  return <div className="overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr className="border-b">{basliklar}</tr></thead><tbody className="[&>tr]:border-b [&>tr:last-child]:border-0">{children}</tbody></table></div>;
}

/**
 * Kasa / Depo %20 rotasyon uyarısı için görev satırlarını üretir:
 * - "bol": eşleşen mağazalar arasında prim gününü fiili gün oranıyla böler (son satır kalanı alır).
 * - { magazaId }: tek mağaza seçerek tüm prim gününü o mağazaya yazar.
 */
export function rotasyonGorevleriOlustur(kisi: PrimKisiSatiri, mod: "bol" | { magazaId: number }): PrimGorevGirdisi[] {
  const digerGorevler: PrimGorevGirdisi[] = kisi.gorevler
    .filter((g) => g.gorev !== "KASA" && g.gorev !== "DEPO")
    .map((g) => ({ gorev: g.gorev, magazaId: g.magazaId, bolge: g.bolge ?? null, ucretKurus: g.ucretKurus, primGunu: g.primGunu }));
  const sabitler = kisi.gorevler.filter((g) => g.gorev === "KASA" || g.gorev === "DEPO");
  const gorevTuru = sabitler[0]?.gorev ?? "KASA";
  const ucretKurus = sabitler[0]?.ucretKurus ?? 0;
  const toplamPrimGunu = Math.min(30, Math.max(0, sabitler.reduce((t, g) => t + g.primGunu, 0) || 30));
  if (mod !== "bol") {
    return [...digerGorevler, { gorev: gorevTuru, magazaId: mod.magazaId, bolge: null, ucretKurus, primGunu: toplamPrimGunu }];
  }
  const yerler = (kisi.rotasyonUyarisi?.yerler ?? []).filter((y) => y.magazaId !== null);
  if (!yerler.length) return [...digerGorevler, ...sabitler.map((g) => ({ gorev: g.gorev, magazaId: g.magazaId, bolge: g.bolge ?? null, ucretKurus: g.ucretKurus, primGunu: g.primGunu }))];
  const toplamGun = yerler.reduce((t, y) => t + y.gun, 0) || 1;
  let dagitilan = 0;
  const bolunmus: PrimGorevGirdisi[] = yerler.map((y, i) => {
    const primGunu = i === yerler.length - 1
      ? Math.max(0, toplamPrimGunu - dagitilan)
      : Math.round((toplamPrimGunu * y.gun) / toplamGun);
    dagitilan += primGunu;
    return { gorev: gorevTuru, magazaId: y.magazaId, bolge: null, ucretKurus, primGunu };
  }).filter((g) => g.primGunu > 0);
  return [...digerGorevler, ...bolunmus];
}

/** Kişi arama kutusu: ayın bütün çalışanları içinden ad ile. */
export function KisiSec({ veri, sec, yerTutucu = "Kişi adı yazın…", className }: { veri: PrimAyi; sec: (id: number) => void; yerTutucu?: string; className?: string }) {
  const [ara, setAra] = useState("");
  const hepsi = useMemo(() => [...veri.kisiler.map((k) => ({ id: k.personelId, ad: `${k.adSoyad} (${k.firmaAd})` })), ...veri.digerKisiler], [veri]);
  const k = ara.trim().toLocaleLowerCase("tr");
  const sonuc = k.length < 2 ? [] : hepsi.filter((x) => x.ad.toLocaleLowerCase("tr").includes(k)).slice(0, 12);
  return (
    <div className={cn("relative", className)}>
      <Input className="h-8" value={ara} onChange={(e) => setAra(e.target.value)} placeholder={yerTutucu} aria-label={yerTutucu} />
      {k.length >= 2 && (
        <div className="absolute z-50 mt-1 max-h-60 w-full min-w-64 overflow-auto rounded-md border bg-popover py-1 text-sm shadow-md">
          {sonuc.map((x) => <button key={x.id} type="button" className="block w-full px-3 py-1.5 text-left hover:bg-accent" onClick={() => { sec(x.id); setAra(""); }}>{x.ad}</button>)}
          {!sonuc.length && <div className="px-3 py-2 text-muted-foreground">Bulunamadı</div>}
        </div>
      )}
    </div>
  );
}

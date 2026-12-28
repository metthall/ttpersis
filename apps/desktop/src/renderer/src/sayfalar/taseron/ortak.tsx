/** Taşeron personel takibi ekranlarının ortak parçaları: dönem seçici, ilişki seçici, tutar biçimi, rozetler. */
import type { ReactNode } from "react";
import type { TaseronOzeti } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Input } from "@/components/ui/input";
import { tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

export const kurusTl = (k: number | null | undefined) => (k == null ? "" : `${tl(k / 100)} ₺`);
export const bugunIstanbul = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

/** Fatura dönemi başlangıcı: ayın 1'i (yari = 1) ya da 16'sı (yari = 2). */
export const donemBasi = (ay: string, yari: 1 | 2) => `${ay}-${yari === 1 ? "01" : "16"}`;
export const donemBitisi = (bas: string) => {
  if (bas.endsWith("-01")) return `${bas.slice(0, 7)}-15`;
  const [y, a] = bas.split("-").map(Number) as [number, number];
  return `${bas.slice(0, 7)}-${String(new Date(Date.UTC(y, a, 0)).getUTCDate()).padStart(2, "0")}`;
};
export const donemMetni = (bas: string) => `${bas.slice(8)}–${donemBitisi(bas).slice(8)}.${bas.slice(5, 7)}.${bas.slice(0, 4)}`;

export type DonemDurumu = { ay: string; yari: 1 | 2 };
export const varsayilanDonem = (): DonemDurumu => {
  const b = bugunIstanbul();
  return { ay: b.slice(0, 7), yari: Number(b.slice(8)) <= 15 ? 1 : 2 };
};

export function DonemSecici({ deger, degisti }: { deger: DonemDurumu; degisti: (d: DonemDurumu) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Input type="month" value={deger.ay} onChange={(e) => e.target.value && degisti({ ...deger, ay: e.target.value })} className="h-8 w-44" />
      <Secim
        deger={String(deger.yari)} degisti={(v) => degisti({ ...deger, yari: v === "2" ? 2 : 1 })}
        secenekler={[{ deger: "1", etiket: "1–15" }, { deger: "2", etiket: "16–ay sonu" }]} className="w-40"
      />
    </div>
  );
}

export const iliskiEtiketi = (i: { taseron: string; hizmet: string }) => (i.hizmet ? `${i.taseron} · ${i.hizmet}` : i.taseron);

export function IliskiSecici({ ozet, deger, degisti }: { ozet: TaseronOzeti | null; deger: number | null; degisti: (id: number) => void }) {
  const liste = (ozet?.iliskiler ?? []).map((i) => ({ deger: String(i.iliskiId), etiket: iliskiEtiketi(i) + (i.aktif ? "" : " (pasif)") }));
  return <Secim deger={deger ? String(deger) : null} degisti={(v) => v && degisti(Number(v))} secenekler={liste} yerTutucu="Taşeron seçin" className="w-72" />;
}

const TON = {
  yesil: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  uyari: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  tehlike: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300",
  notr: "border-border bg-muted/60 text-muted-foreground",
} as const;
export type Ton = keyof typeof TON;

export function Rozet({ ton = "notr", children }: { ton?: Ton; children: ReactNode }) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium", TON[ton])}>{children}</span>;
}

export function Kpi({ etiket, deger, alt, ton }: { etiket: string; deger: ReactNode; alt?: ReactNode; ton?: Ton }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-[11px] text-muted-foreground">{etiket}</div>
      <div className={cn("text-xl font-semibold tabular", ton === "tehlike" && "text-red-600", ton === "uyari" && "text-amber-600")}>{deger}</div>
      {alt && <div className="text-[11px] text-muted-foreground">{alt}</div>}
    </div>
  );
}

export function Bilgi({ children }: { children: ReactNode }) {
  return <div className="rounded-md border-l-4 border-primary bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{children}</div>;
}

export function Alan({ etiket, children, className }: { etiket: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid gap-1 text-xs text-muted-foreground", className)}>
      {etiket}
      {children}
    </label>
  );
}

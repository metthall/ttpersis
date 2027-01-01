/** Finans sağ paneli: odaktaki ödeme kaleminin ayrıntısı, ödeme hareketleri ve dönemin vade özeti. Yalnız okur. */
import { History, ReceiptText, Timer } from "lucide-react";
import type { ReactNode } from "react";
import type { FinansOdemeSatiri, FinansOzeti } from "@bordro/db/tipler";
import type { PanelSekme } from "@/components/SagPanel";
import { tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const kurusTl = (k: number): string => tl((k / 100).toFixed(2));
const trTarih = (t: string | null): string => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");
const Satir = ({ a, b, kalin }: { a: ReactNode; b: ReactNode; kalin?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-muted-foreground">{a}</span><span className={cn("text-right tabular", kalin && "font-semibold")}>{b}</span></div>
);
const Baslik = ({ children }: { children: ReactNode }) => <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>;
const Bos = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;
const Uyari = ({ children }: { children: ReactNode }) => <div className="rounded border border-red-300 bg-red-50 px-2 py-1.5 leading-snug text-red-800 dark:bg-red-950/30 dark:text-red-300">{children}</div>;

function OdemeIcerik({ s, tur, durum }: { s?: FinansOdemeSatiri; tur: Record<string, string>; durum: Record<string, string> }) {
  if (!s) return <Bos>Listede bir kaleme basınca ayrıntısı burada görünür.</Bos>;
  return (
    <>
      <Satir a="Kalem" b={s.baslik} kalin />
      <Satir a="Tür" b={tur[s.tur] ?? s.tur} />
      <Satir a="Firma" b={s.firmaKod} />
      {s.alici && <Satir a="Alıcı" b={s.alici} />}
      {s.aliciIban && <Satir a="IBAN" b={<span className="font-mono text-[11px]">{s.aliciIban}</span>} />}
      <Baslik>Tutar</Baslik>
      <Satir a="Planlanan" b={kurusTl(s.tutarKurus)} />
      <Satir a="Ödenen" b={kurusTl(s.odenenKurus)} />
      <Satir a="Kalan" b={kurusTl(s.kalanKurus)} kalin />
      <Baslik>Vade</Baslik>
      <Satir a="Vade tarihi" b={trTarih(s.vadeTarihi)} />
      <Satir a="Durum" b={durum[s.durum] ?? s.durum} />
      {s.gecikti && <Uyari>{Math.abs(s.kalanGun)} gün gecikti.</Uyari>}
      {s.odemeTarihi && <Satir a="Ödeme tarihi" b={trTarih(s.odemeTarihi)} />}
      {(s.banka || s.dekontNo) && <Satir a="Banka / dekont" b={[s.banka, s.dekontNo].filter(Boolean).join(" · ")} />}
      <Baslik>Kaynak</Baslik>
      <Satir a="Kaynak" b={s.kaynakTuru} />
      {s.aciklama && <Bos>{s.aciklama}</Bos>}
    </>
  );
}

function HareketIcerik({ s, v }: { s?: FinansOdemeSatiri; v: FinansOzeti | null }) {
  if (!s) return <Bos>Bir kalem seçince ödeme hareketleri burada listelenir.</Bos>;
  const h = (v?.hareketler ?? []).filter((x) => x.odemeId === s.id);
  if (!h.length) return <Bos>Bu kalem için henüz ödeme hareketi yok.</Bos>;
  return <>{h.map((x) => (
    <div key={x.id} className="space-y-0.5 border-b border-dotted pb-2 last:border-0">
      <Satir a={trTarih(x.tarih)} b={kurusTl(x.tutarKurus)} kalin />
      <Bos>{x.odemeKanali==='IK_MAAS_HESABI'?'İK Maaş Hesabı':'Finans Talimatı'}</Bos>
      {(x.banka || x.dekontNo) && <Bos>{[x.banka, x.dekontNo].filter(Boolean).join(" · ")}</Bos>}
      <Bos>{x.kullanici}{x.aciklama ? ` · ${x.aciklama}` : ""}</Bos>
    </div>
  ))}</>;
}

function OzetIcerik({ v }: { v: FinansOzeti | null }) {
  if (!v) return <Bos>Yükleniyor…</Bos>;
  return (
    <>
      <Satir a="Planlanan" b={kurusTl(v.toplamPlanlananKurus)} />
      <Satir a="Ödenen" b={kurusTl(v.toplamOdenenKurus)} />
      <Satir a="Kalan" b={kurusTl(v.toplamKalanKurus)} kalin />
      <Baslik>Vade</Baslik>
      <Satir a={`Geciken (${v.gecikenAdet})`} b={kurusTl(v.gecikenKurus)} />
      <Satir a={`Bu hafta (${v.buHaftaAdet})`} b={kurusTl(v.buHaftaKurus)} />
      <Satir a="Onaylı, ödenmemiş" b={kurusTl(v.onayliKurus)} />
      {v.kategoriler.length > 0 && <><Baslik>Türe göre kalan</Baslik>{v.kategoriler.map((k) => <Satir key={k.tur} a={`${k.tur} (${k.adet})`} b={kurusTl(k.planlananKurus)} />)}</>}
      {v.uyarilar.map((u) => <Uyari key={u}>{u}</Uyari>)}
    </>
  );
}

export function finansPanelSekmeleri(v: FinansOzeti | null, odak: FinansOdemeSatiri | undefined, tur: Record<string, string>, durum: Record<string, string>): PanelSekme[] {
  const hareket = odak ? (v?.hareketler ?? []).filter((x) => x.odemeId === odak.id).length : 0;
  return [
    { id: "odeme", ikon: ReceiptText, ad: "Ödeme kalemi", icerik: <OdemeIcerik s={odak} tur={tur} durum={durum} /> },
    { id: "hareket", ikon: History, ad: "Hareketler", rozet: hareket || undefined, icerik: <HareketIcerik s={odak} v={v} /> },
    { id: "ozet", ikon: Timer, ad: "Dönem özeti", icerik: <OzetIcerik v={v} /> },
  ];
}

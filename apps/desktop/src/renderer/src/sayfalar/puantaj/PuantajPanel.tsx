/** Puantaj sağ paneli: seçili günün hesabı, kişinin ay özeti, geçerli kurallar ve istisna günleri. Yalnız okur; düzeltme ve kural değişikliği mevcut pencerelerden yapılır. */
import { CalendarDays, ClipboardList, Sigma, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { GUN_KODLARI, ISTISNA_ADI, dkMetni, type AySonucu, type GunSonucu, type PuantajKurallari } from "@bordro/db/puantaj-hesap";
import type { PuantajGun } from "../../../../shared/api";
import type { PanelSekme } from "@/components/SagPanel";
import { cn } from "@/lib/utils";
import type { GunSatiri } from "./Listeler";

const Satir = ({ a, b, kalin }: { a: ReactNode; b: ReactNode; kalin?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-muted-foreground">{a}</span><span className={cn("text-right tabular", kalin && "font-semibold")}>{b}</span></div>
);
const Baslik = ({ children }: { children: ReactNode }) => <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>;
const Bos = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;
const isaretli = (dk: number) => (dk > 0 ? `+${dkMetni(dk)}` : dkMetni(dk));

export interface PuantajPanelVeri {
  kisiAd: string | null;
  gun: number | null;
  ayAdi: string;
  gunKaydi: PuantajGun | null;
  gunSonucu: GunSonucu | null;
  kirpma: boolean;
  ay: AySonucu | null;
  kurallar: PuantajKurallari | null;
  istisnaGunleri: GunSatiri[];
  kuralDuzenle?: () => void;
}

function GunIcerik({ v }: { v: PuantajPanelVeri }) {
  if (!v.kisiAd) return <Bos>Tabloda bir kişiye ya da güne basınca ayrıntısı burada görünür.</Bos>;
  if (!v.gun) return <Bos>{v.kisiAd}: bir gün hücresine basın.</Bos>;
  const g = v.gunKaydi, r = v.gunSonucu;
  if (!g) return <Bos>{v.gun} {v.ayAdi} için kayıt yok.</Bos>;
  return (
    <>
      <Satir a="Basım" b={`${g.giris ?? "?"} – ${g.cikis ?? "?"}`} />
      {g.kod && <Satir a="Gün kodu" b={`${g.kod} · ${GUN_KODLARI[g.kod] ?? "anlamı tanımlanmamış"}`} />}
      {r?.sureDk != null && <>
        <Baslik>Hesap</Baslik>
        <Satir a={v.kirpma ? "Süre (kırpılmış)" : "Süre"} b={dkMetni(r.sureDk)} />
        {r.hamDk != null && r.kirpFarkDk > 0 && <Satir a="Kırpılacak" b={dkMetni(r.kirpFarkDk)} />}
        <Satir a="Mola" b={`${dkMetni(r.molaDk)}${r.mola ? (r.mola === "UZUN" ? " (uzun)" : " (kısa)") : ""}`} />
        <Satir a="Norm" b={dkMetni(r.normDk)} />
        <Satir a="Güne etkisi" b={isaretli(r.sureDk - r.molaDk - r.normDk)} kalin />
      </>}
      {r?.istisna && <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{ISTISNA_ADI[r.istisna]}</div>}
      {g.lokasyon && <Satir a="Yer" b={g.lokasyon} />}
      {g.duzeltme && <><Baslik>Düzeltme</Baslik><Satir a={g.duzeltme.kaynak} b={g.duzeltme.aciklama} /></>}
      {g.kirpma && <Satir a="Kırpma" b={g.kirpma === "ONAY" ? "onaylı" : "reddedildi"} />}
    </>
  );
}

function AyIcerik({ v }: { v: PuantajPanelVeri }) {
  const a = v.ay;
  if (!v.kisiAd || !a) return <Bos>Tabloda bir kişiye basınca ay özeti burada görünür.</Bos>;
  const kodlar = Object.entries(a.kodlar).filter(([, n]) => n);
  return (
    <>
      <Satir a="Çalışılan gün" b={a.cg} kalin />
      <Satir a="Toplam süre" b={dkMetni(a.csDk)} />
      <Satir a="Norm + mola" b={dkMetni(a.normDk + a.molaDk)} />
      <Satir a="Mesai (önerilen)" b={isaretli(a.mesaiDk)} kalin />
      <Baslik>Mola</Baslik>
      <Satir a="Uzun mola günü" b={a.uzunMolaGun} />
      <Satir a="Kısa mola günü" b={a.kisaMolaGun} />
      <Baslik>Kontrol</Baslik>
      <Satir a="Eksik basım" b={a.eksikBasim} />
      <Satir a="İstisna gün" b={a.istisna} />
      {kodlar.length > 0 && <><Baslik>Gün kodları</Baslik>{kodlar.map(([k, n]) => <Satir key={k} a={`${k} · ${GUN_KODLARI[k] ?? ""}`} b={n} />)}</>}
      <Bos>Mesai bordroya yazılmaz; Mesai Hesabı ekranından onayla gönderilir.</Bos>
    </>
  );
}

function KuralIcerik({ v }: { v: PuantajPanelVeri }) {
  const k = v.kurallar;
  if (!k) return <Bos>Kurallar yükleniyor…</Bos>;
  return (
    <>
      <Satir a="Günlük norm" b={dkMetni(k.normDk)} />
      <Satir a="Çalışılan gün eşiği" b={dkMetni(k.calismaEsigiDk)} />
      <Satir a="Uzun mola (eşik)" b={`${dkMetni(k.uzunMolaDk)} (${dkMetni(k.uzunMolaEsigiDk)})`} />
      <Satir a="Kısa mola (eşik)" b={`${dkMetni(k.kisaMolaDk)} (${dkMetni(k.kisaMolaEsigiDk)})`} />
      <Satir a="Kısa gün uyarısı" b={dkMetni(k.kisaGunDk)} />
      <Satir a="Ay toplamı yuvarlama" b={dkMetni(k.yuvarlamaDk)} />
      {v.kuralDuzenle && <button type="button" className="self-start text-primary underline-offset-2 hover:underline" onClick={v.kuralDuzenle}>Kuralları düzenle</button>}
    </>
  );
}

function IstisnaIcerik({ v }: { v: PuantajPanelVeri }) {
  if (!v.kisiAd) return <Bos>Tabloda bir kişiye basınca istisna günleri burada listelenir.</Bos>;
  if (!v.istisnaGunleri.length) return <Bos>{v.kisiAd} için istisna gün yok.</Bos>;
  return <>{v.istisnaGunleri.slice(0, 30).map((g) => <Satir key={g.tarih} a={g.tarih.split("-").reverse().join(".")} b={g.sonuc.istisna ? ISTISNA_ADI[g.sonuc.istisna] : ""} />)}</>;
}

export function puantajPanelSekmeleri(v: PuantajPanelVeri): PanelSekme[] {
  return [
    { id: "gun", ikon: CalendarDays, ad: "Seçili gün", icerik: <GunIcerik v={v} /> },
    { id: "ay", ikon: Sigma, ad: "Kişinin ay özeti", icerik: <AyIcerik v={v} /> },
    { id: "istisna", ikon: TriangleAlert, ad: "İstisna günleri", rozet: v.istisnaGunleri.length || undefined, icerik: <IstisnaIcerik v={v} /> },
    { id: "kural", ikon: ClipboardList, ad: "Hesap kuralları", icerik: <KuralIcerik v={v} /> },
  ];
}

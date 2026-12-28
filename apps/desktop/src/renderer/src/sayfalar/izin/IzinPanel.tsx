/** İzin & Avans sağ paneli: odaktaki kaydın ayrıntısı ve bordro etkisi, kişinin yıllık bakiyesi, aynı yerdeki izin çakışması, yıl özeti. Yalnız okur. */
import { CalendarClock, Layers, UserRound, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import type { PersonelBaglami, YillikIzinDurumu } from "@bordro/db/tipler";
import { IZIN_TURU_ADI, type Avans, type Izin } from "../../../../shared/api";
import type { PanelSekme } from "@/components/SagPanel";
import { kurustanMetin, tarihGoster } from "@/lib/dogrulama";
import { donemAdi } from "@/lib/donem";
import { cn } from "@/lib/utils";

export type IzinSatiri = Izin & PersonelBaglami;
export type AvansSatiri = Avans & PersonelBaglami;
export type Odak = { tur: "izin" | "avans" | "yillik"; id: number } | null;

const gun = (g: number) => String(g).replace(".", ",");
const DUSEN = new Set(["RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"]);
const Satir = ({ a, b, kalin }: { a: ReactNode; b: ReactNode; kalin?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-muted-foreground">{a}</span><span className={cn("text-right tabular", kalin && "font-semibold")}>{b}</span></div>
);
const Baslik = ({ children }: { children: ReactNode }) => <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>;
const Bos = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;
const Uyari = ({ children }: { children: ReactNode }) => <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 leading-snug text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{children}</div>;
const ad = (s: { ad: string; soyad: string }) => `${s.ad} ${s.soyad}`;
const yer = (s: PersonelBaglami) => `${s.firma_kod}${s.sube_kod ? ` · ${s.sube_kod}` : ""}`;
const kesisir = (a: Izin, b: Izin) => !!a.baslangic && !!a.bitis && !!b.baslangic && !!b.bitis && a.baslangic <= b.bitis && b.baslangic <= a.bitis;

export interface IzinPanelVeri { izinler: IzinSatiri[]; avanslar: AvansSatiri[]; yillik: YillikIzinDurumu[]; odak: Odak; yil: number }

function odakBul(v: IzinPanelVeri) {
  const o = v.odak;
  const izin = o?.tur === "izin" ? v.izinler.find((x) => x.id === o.id) : undefined;
  const avans = o?.tur === "avans" ? v.avanslar.find((x) => x.id === o.id) : undefined;
  const personelId = izin?.personel_id ?? avans?.personel_id ?? (o?.tur === "yillik" ? o.id : undefined);
  return { izin, avans, personelId, bakiye: personelId ? v.yillik.find((y) => y.personelId === personelId) : undefined };
}

function KayitIcerik({ v }: { v: IzinPanelVeri }) {
  const { izin, avans } = odakBul(v);
  if (izin) return (
    <>
      <Satir a="Personel" b={ad(izin)} /><Satir a="Yer" b={yer(izin)} />
      <Satir a="Tür" b={IZIN_TURU_ADI[izin.tur] ?? izin.tur} kalin />
      {izin.baslangic && <Satir a="Tarih" b={`${tarihGoster(izin.baslangic)} – ${izin.bitis ? tarihGoster(izin.bitis) : ""}`} />}
      <Satir a="Gün" b={gun(izin.gun)} />
      {izin.isbasi && <Satir a="İşbaşı" b={tarihGoster(izin.isbasi)} />}
      <Baslik>Bordroya etkisi</Baslik>
      <Bos>{izin.kullanim === "ÖDEME" ? `İzin parası ${izin.odeme_donemi ? donemAdi(izin.odeme_donemi) : ""} bordrosuna ödeme olarak gelir.` : DUSEN.has(izin.tur) ? "Prim gününden düşer; SGK eksik gün nedeni otomatik yazılır." : izin.tur === "YILLIK" ? "Yıllık izin bakiyesinden düşer, ücret kesilmez." : "Ücretli izin; prim günü etkilenmez."}</Bos>
      {izin.aciklama && <><Baslik>Açıklama</Baslik><Bos>{izin.aciklama}</Bos></>}
    </>
  );
  if (avans) return (
    <>
      <Satir a="Personel" b={ad(avans)} /><Satir a="Yer" b={yer(avans)} />
      <Satir a="Veriliş" b={tarihGoster(avans.tarih)} />
      <Satir a="Tutar" b={`${kurustanMetin(avans.tutar_kurus)} TL`} kalin />
      <Satir a="Kesileceği ay" b={donemAdi(avans.kesinti_donemi)} />
      <Bos>O ayın bordrosunda AVANS KESİNTİSİ olarak gelir.</Bos>
      {avans.aciklama && <Bos>{avans.aciklama}</Bos>}
    </>
  );
  return <Bos>Tabloda bir satıra basınca kaydın ayrıntısı burada görünür.</Bos>;
}

function KisiIcerik({ v }: { v: IzinPanelVeri }) {
  const { personelId, bakiye } = odakBul(v);
  if (!personelId) return <Bos>Bir satır seçince kişinin izin durumu burada görünür.</Bos>;
  const izinleri = v.izinler.filter((i) => i.personel_id === personelId && i.kullanim !== "ÖDEME");
  const avans = v.avanslar.filter((a) => a.personel_id === personelId);
  return (
    <>
      {bakiye ? <>
        <Satir a="Kıdem" b={`${bakiye.kidemYili} yıl`} />
        <Satir a="Açılış bakiyesi" b={gun(bakiye.devirGun)} />
        <Satir a="Hak edilen" b={bakiye.hakEdilen} />
        <Satir a="Kullanılan" b={gun(bakiye.kullanilan)} />
        <Satir a="Kalan" b={gun(bakiye.kalan)} kalin />
        <Bos>Sonraki hak: {tarihGoster(bakiye.sonrakiHakTarihi)} · {bakiye.sonrakiHakGun} gün</Bos>
        {bakiye.kalan < 0 && <Uyari>Bakiye eksiye düştü.</Uyari>}
      </> : <Bos>Bu kişi için yıllık bakiye bilgisi yok.</Bos>}
      <Baslik>{v.yil} izinleri ({izinleri.length})</Baslik>
      {izinleri.slice(0, 8).map((i) => <Satir key={i.id} a={`${IZIN_TURU_ADI[i.tur] ?? i.tur}${i.baslangic ? ` · ${tarihGoster(i.baslangic)}` : ""}`} b={`${gun(i.gun)} gün`} />)}
      {avans.length > 0 && <><Baslik>{v.yil} avansları</Baslik>{avans.slice(0, 6).map((a) => <Satir key={a.id} a={`${tarihGoster(a.tarih)} · ${donemAdi(a.kesinti_donemi)}`} b={`${kurustanMetin(a.tutar_kurus)} TL`} />)}</>}
    </>
  );
}

function CakismaIcerik({ v }: { v: IzinPanelVeri }) {
  const { izin } = odakBul(v);
  if (!izin || !izin.baslangic) return <Bos>Bir izin satırı seçince aynı yerde aynı günlere denk gelen izinler burada listelenir.</Bos>;
  const diger = v.izinler.filter((x) => x.id !== izin.id && x.personel_id !== izin.personel_id && x.kullanim !== "ÖDEME" && yer(x) === yer(izin) && kesisir(izin, x));
  if (!diger.length) return <Bos>{yer(izin)} biriminde bu günlere denk gelen başka izin yok.</Bos>;
  return <><Uyari>{diger.length} kişi aynı günlerde izinde ({yer(izin)}).</Uyari>{diger.map((x) => <Satir key={x.id} a={ad(x)} b={`${x.baslangic ? tarihGoster(x.baslangic) : ""} – ${x.bitis ? tarihGoster(x.bitis) : ""}`} />)}</>;
}

function YilIcerik({ v }: { v: IzinPanelVeri }) {
  const toplam = new Map<string, number>();
  for (const i of v.izinler) if (i.kullanim !== "ÖDEME") toplam.set(i.tur, (toplam.get(i.tur) ?? 0) + i.gun);
  const avans = v.avanslar.reduce((t, a) => t + a.tutar_kurus, 0);
  return (
    <>
      <Satir a="İzin kaydı" b={v.izinler.length} />
      {[...toplam].map(([t, g]) => <Satir key={t} a={IZIN_TURU_ADI[t as Izin["tur"]] ?? t} b={`${gun(g)} gün`} />)}
      <Baslik>Avans</Baslik>
      <Satir a="Kayıt" b={v.avanslar.length} />
      <Satir a="Toplam" b={`${kurustanMetin(avans)} TL`} kalin />
      <Baslik>Bakiye</Baslik>
      <Satir a="Eksi bakiyeli kişi" b={v.yillik.filter((y) => y.kalan < 0).length} />
    </>
  );
}

export function izinPanelSekmeleri(v: IzinPanelVeri): PanelSekme[] {
  const { izin } = odakBul(v);
  const cakisma = izin?.baslangic ? v.izinler.filter((x) => x.id !== izin.id && x.personel_id !== izin.personel_id && x.kullanim !== "ÖDEME" && yer(x) === yer(izin) && kesisir(izin, x)).length : 0;
  return [
    { id: "kayit", ikon: CalendarClock, ad: "Kayıt", icerik: <KayitIcerik v={v} /> },
    { id: "kisi", ikon: UserRound, ad: "Kişinin durumu", icerik: <KisiIcerik v={v} /> },
    { id: "cakisma", ikon: Layers, ad: "Çakışma", rozet: cakisma || undefined, icerik: <CakismaIcerik v={v} /> },
    { id: "yil", ikon: Wallet, ad: "Yıl özeti", icerik: <YilIcerik v={v} /> },
  ];
}

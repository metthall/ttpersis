/** Aylık Bordro sağ paneli: odaktaki satırın net→brüt dökümü, uyarıları, kalemleri ve devirleri. Yalnız okur. */
import { Calculator, ListChecks, TriangleAlert, Repeat } from "lucide-react";
import type { ReactNode } from "react";
import type { BordroSatiri } from "@bordro/db/tipler";
import type { PanelSekme } from "@/components/SagPanel";
import { metindenKurus } from "@/lib/dogrulama";
import { tl as tlSayi } from "@/lib/bicim";

/** Kuruş → TL metni. */
const tl = (kurus: number): string => tlSayi(kurus / 100);
import { cn } from "@/lib/utils";

type Sonuc = Record<string, string>;
const kurus = (s: BordroSatiri, a: string): number => { const v = (s.sonuc as Sonuc | null)?.[a]; if (v === undefined || v === null || v === "") return 0; try { return metindenKurus(String(v)); } catch { return 0; } };
const Satir = ({ a, b, kalin, eksi }: { a: ReactNode; b: ReactNode; kalin?: boolean; eksi?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-muted-foreground">{a}</span><span className={cn("text-right tabular", kalin && "font-semibold", eksi && "text-rose-600 dark:text-rose-400")}>{b}</span></div>
);
const Baslik = ({ children }: { children: ReactNode }) => <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>;
const Uyari = ({ children, ton = "uyari" }: { children: ReactNode; ton?: "uyari" | "tehlike" }) => (
  <div className={cn("rounded border px-2 py-1.5 leading-snug", ton === "tehlike" ? "border-red-300 bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300" : "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300")}>{children}</div>
);
const Bos = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>;

function Hesap({ s }: { s: BordroSatiri }) {
  const k = (a: string) => kurus(s, a);
  return (
    <>
      <Satir a="Maaş brüt" b={tl(k("aylikBrut"))} />
      <Satir a="Brüt toplam" b={tl(k("brutToplam"))} kalin />
      <Baslik>Kesintiler</Baslik>
      <Satir a="İşçi SGK" b={`−${tl(k("isciSgk"))}`} eksi />
      <Satir a="İşsizlik" b={`−${tl(k("isciIssizlik"))}`} eksi />
      <Satir a="Gelir vergisi" b={`−${tl(k("gelirVergisi"))}`} eksi />
      <Satir a="Asgari GV istisnası" b={`+${tl(k("asgariIstisna"))}`} />
      <Satir a="Damga" b={`−${tl(k("damga"))}`} eksi />
      <Satir a="Sair kesintiler" b={`−${tl(k("sairKesinti"))}`} eksi />
      <Satir a="Net ödenecek" b={tl(k("netOdenecek"))} kalin />
      <Baslik>Matrahlar</Baslik>
      <Satir a="SGK matrahı" b={tl(k("sgkMatrahi"))} />
      <Satir a="GV matrahı" b={tl(k("gvMatrahi"))} />
      <Baslik>İşveren</Baslik>
      <Satir a="İşveren SGK + işsizlik" b={tl(k("isverenSgk") + k("isverenIssizlik"))} />
      <Satir a="İşveren istisnası" b={`−${tl(k("isverenIstisna"))}`} />
      <Satir a="Toplam maliyet" b={tl(k("toplamMaliyet"))} kalin />
    </>
  );
}

function Uyarilar({ s }: { s: BordroSatiri }) {
  const sat: ReactNode[] = [];
  if (s.hata) sat.push(<Uyari key="h" ton="tehlike">Hesap hatası: {s.hata}</Uyari>);
  if (!s.kayitli) sat.push(<Uyari key="k">Bu ay için puantaj kaydı yok; varsayılan değerler gösteriliyor.</Uyari>);
  if (s.puantaj.primGunu !== s.otomatikGun) sat.push(<Uyari key="g">Prim günü {s.puantaj.primGunu}; izin ve giriş/çıkışa göre otomatik değer {s.otomatikGun}.</Uyari>);
  if (s.izin) sat.push(<div key="i" className="space-y-0.5"><Baslik>İzin</Baslik><Satir a={s.izin.ozet} b={`${s.izin.eksikGun} gün`} />{s.izin.neden && <Bos>SGK eksik gün nedeni: {s.izin.neden}</Bos>}</div>);
  const sdk = s.sgkDevir;
  if (sdk) sat.push(<Bos key="sg">SGK tavan devri bilgisi mevcut (ayrıntı SGK devri görünümünde).</Bos>);
  return <>{sat.length ? sat : <Bos>Bu satır için uyarı yok.</Bos>}</>;
}

function Kalemler({ s }: { s: BordroSatiri }) {
  const o = Object.entries(s.puantaj.odemeler).filter(([, v]) => v), k = Object.entries(s.puantaj.kesintiler).filter(([, v]) => v);
  return (
    <>
      <Satir a="Prim günü" b={`${s.puantaj.primGunu}${s.puantaj.primGunuElle ? " (elle)" : ""}`} />
      {(s.puantaj.fm1Saat || s.puantaj.fm2Saat) && <Satir a="Fazla mesai (1,5 / 1,0)" b={`${s.puantaj.fm1Saat || 0} / ${s.puantaj.fm2Saat || 0} sa`} />}
      <Baslik>Ödemeler (net)</Baslik>
      {o.length ? o.map(([a, v]) => <Satir key={a} a={a} b={tl(v)} />) : <Bos>Ek ödeme yok.</Bos>}
      <Baslik>Kesintiler</Baslik>
      {k.length ? k.map(([a, v]) => <Satir key={a} a={a} b={`−${tl(v)}`} eksi />) : <Bos>Kesinti yok.</Bos>}
      {s.avansKurus > 0 && <Satir a="Avans (bu ay)" b={tl(s.avansKurus)} />}
    </>
  );
}

function Devir({ s }: { s: BordroSatiri }) {
  const d = s.sgkDevir;
  return (
    <>
      <Satir a="GV matrahı devri" b={s.devirMatrah} />
      <Satir a="A.Ü. matrah devri" b={s.auDevirMatrah} />
      <Satir a="Devir kaynağı" b={s.devirKaynagi} />
      <Satir a="Yeni SGK devri" b={tl(kurus(s, "sgkDevirYeni"))} />
      <Satir a="Kullanılan SGK devri" b={tl(kurus(s, "sgkDevirKullanilan"))} />
      {!d && <Bos>Bu satırda SGK devir ayrıntısı yok.</Bos>}
    </>
  );
}

export function bordroPanelSekmeleri(s: BordroSatiri | undefined, uyariSayisi: number): PanelSekme[] {
  const yok = <Bos>Tabloda bir satıra basınca ayrıntısı burada görünür.</Bos>;
  return [
    { id: "hesap", ikon: Calculator, ad: "Hesap dökümü", icerik: s ? <Hesap s={s} /> : yok },
    { id: "uyari", ikon: TriangleAlert, ad: "Uyarılar", rozet: uyariSayisi || undefined, icerik: s ? <Uyarilar s={s} /> : yok },
    { id: "kalem", ikon: ListChecks, ad: "Kalemler", icerik: s ? <Kalemler s={s} /> : yok },
    { id: "devir", ikon: Repeat, ad: "Devirler", icerik: s ? <Devir s={s} /> : yok },
  ];
}

/** Tek kilit ikonu: basınca ay / yıl / tüm firmalar kilit seçenekleri açılır (üst blokta yer kaplamaz). */
import { useState, type ReactNode } from "react";
import { Lock, LockOpen } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";

export type KilitIsi = "kilitle" | "ac" | "yilKilitle" | "yilAc" | "tumKilitle" | "tumAc" | "tumYilKilitle" | "tumYilAc";

interface Props {
  donemEtiketi: string;
  yil: number;
  /** Seçili firma bir firma mı (Tüm firmalar görünümünde firma seçenekleri kapalı) */
  firmaVar: boolean;
  kilitli: boolean;
  aySatirVar: boolean;
  sec: (is: KilitIsi) => void;
  /** Tabloda seçili kişi sayısı ve bu ay kilitli kişi sayısı */
  seciliKisi: number;
  kilitliKisi: number;
  kisiKilidi: (kilitle: boolean) => void;
}

function Satir({ ikon, etiket, ipucu, devreDisi, tikla }: { ikon: ReactNode; etiket: string; ipucu?: string; devreDisi?: boolean; tikla: () => void }) {
  return (
    <button type="button" disabled={devreDisi} title={ipucu} onClick={tikla}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-40">
      {ikon}<span className="truncate">{etiket}</span>
    </button>
  );
}

const Baslik = ({ children }: { children: ReactNode }) => (
  <div className="px-2 pb-0.5 pt-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground first:pt-0.5">{children}</div>
);

export function KilitMenusu({ donemEtiketi, yil, firmaVar, kilitli, aySatirVar, sec, seciliKisi, kilitliKisi, kisiKilidi }: Props) {
  const [acik, setAcik] = useState(false);
  const git = (is: KilitIsi) => { setAcik(false); sec(is); };
  const k = <Lock className="size-3.5" />;
  const a = <LockOpen className="size-3.5" />;
  return (
    <Popover.Root open={acik} onOpenChange={setAcik}>
      <Popover.Trigger asChild>
        <Button size="icon-sm" variant="outline" title="Kilit seçenekleri (ay, yıl, tüm firmalar)">{kilitli ? <Lock /> : <LockOpen />}</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-50 w-64 rounded-md border bg-popover p-1.5 text-popover-foreground shadow-md">
          <Baslik>Bu firma · {donemEtiketi}</Baslik>
          {kilitli
            ? <Satir ikon={a} etiket="Ay kilidini aç" devreDisi={!firmaVar} tikla={() => git("ac")} />
            : <Satir ikon={k} etiket="Ayı kilitle" devreDisi={!firmaVar || !aySatirVar} tikla={() => git("kilitle")} />}
          <Baslik>Bu firma · {yil} yılı</Baslik>
          <Satir ikon={k} etiket="Yılı kilitle" devreDisi={!firmaVar} tikla={() => git("yilKilitle")} />
          <Satir ikon={a} etiket="Yıl kilitlerini aç" devreDisi={!firmaVar} tikla={() => git("yilAc")} />
          <Baslik>Tüm firmalar</Baslik>
          <Satir ikon={k} etiket={`${donemEtiketi} ayını kilitle`} tikla={() => git("tumKilitle")} />
          <Satir ikon={a} etiket={`${donemEtiketi} kilidini aç`} tikla={() => git("tumAc")} />
          <Satir ikon={k} etiket={`${yil} yılını kilitle`} tikla={() => git("tumYilKilitle")} />
          <Satir ikon={a} etiket={`${yil} yıl kilitlerini aç`} tikla={() => git("tumYilAc")} />
          <Baslik>Kişi</Baslik>
          <Satir ikon={k} etiket={`Seçili kişileri kilitle (${seciliKisi})`} devreDisi={!seciliKisi} ipucu={seciliKisi ? "Kişinin bu ay puantaj değişikliği kapanır; ay kilidinden bağımsızdır" : "Önce tablodan kişi seçin (yalnız tek firma görünümünde)"} tikla={() => { setAcik(false); kisiKilidi(true); }} />
          <Satir ikon={a} etiket={`Seçili kişilerin kilidini aç (${seciliKisi})`} devreDisi={!seciliKisi || !kilitliKisi} tikla={() => { setAcik(false); kisiKilidi(false); }} />
          {kilitliKisi > 0 && <div className="px-2 pb-1 text-[11px] text-muted-foreground">Bu ay {kilitliKisi} kişi kilitli (🔒)</div>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

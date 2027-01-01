/** Aynı bordro kilidi için dört kapsam: tüm firmalar, firma, şube, seçili kişiler. */
import { useState, type ReactNode } from "react";
import { Lock, LockOpen } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";

export type KilitIsi = "tumKilitle" | "tumAc" | "firmaKilitle" | "firmaAc" | "subeKilitle" | "subeAc" | "kisiKilitle" | "kisiAc";
interface Props {
  donemEtiketi: string;
  firmaVar: boolean;
  kilitli: boolean;
  aySatirVar: boolean;
  sec: (is: KilitIsi) => void;
  seciliKisi: number;
  kilitliKisi: number;
  subeler: Array<{ id: number; ad: string }>;
  subeId: number | null;
  subeSec: (id: number | null) => void;
}
function Satir({ ac, etiket, devreDisi, tikla }: { ac?: boolean; etiket: string; devreDisi?: boolean; tikla: () => void }) {
  const Ikon = ac ? LockOpen : Lock;
  return <button type="button" disabled={devreDisi} title={etiket} onClick={tikla}
    className="flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40">
    <Ikon className="mt-0.5 size-3.5 shrink-0" /><span className="min-w-0 whitespace-normal break-words">{etiket}</span>
  </button>;
}
const Baslik = ({ children }: { children: ReactNode }) => <div className="px-2 pb-0.5 pt-2 text-[11px] font-semibold text-muted-foreground first:pt-0.5">{children}</div>;
export function KilitMenusu({ donemEtiketi, firmaVar, kilitli, aySatirVar, sec, seciliKisi, kilitliKisi, subeler, subeId, subeSec }: Props) {
  const [acik, setAcik] = useState(false);
  const git = (is: KilitIsi) => { setAcik(false); sec(is); };
  return <Popover.Root open={acik} onOpenChange={setAcik}>
    <Popover.Trigger asChild><Button size="icon-sm" variant="outline" title="Bordro kilidi: tüm firmalar, firma, şube, seçili kişiler">{kilitli ? <Lock /> : <LockOpen />}</Button></Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={6} collisionPadding={8}
        className="z-50 max-h-[var(--radix-popover-content-available-height)] w-[22rem] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border bg-popover p-1.5 text-popover-foreground shadow-md">
        <div className="px-2 py-1 text-sm font-semibold">Bordro kilidi · {donemEtiketi}</div>
        <Baslik>Tüm firmalar</Baslik>
        <Satir etiket="Tüm firmaların bordrolarını kilitle" tikla={() => git("tumKilitle")} />
        <Satir ac etiket="Tüm firmaların bordro kilitlerini aç" tikla={() => git("tumAc")} />
        <Baslik>Seçili firma</Baslik>
        <Satir etiket="Firmanın bordrolarını kilitle" devreDisi={!firmaVar || !aySatirVar} tikla={() => git("firmaKilitle")} />
        <Satir ac etiket="Firmanın bordro kilitlerini aç" devreDisi={!firmaVar || !aySatirVar} tikla={() => git("firmaAc")} />
        <Baslik>Şube</Baslik>
        <select aria-label="Bordro kilidi uygulanacak şube" value={subeId ?? ""} onChange={(e) => subeSec(e.target.value ? Number(e.target.value) : null)}
          className="my-1 w-full min-w-0 rounded border bg-background px-2 py-1.5 text-sm">
          <option value="">Şube seçin</option>{subeler.map((s) => <option key={s.id} value={s.id}>{s.ad}</option>)}
        </select>
        <Satir etiket="Seçili şubenin bordrolarını kilitle" devreDisi={!subeId} tikla={() => git("subeKilitle")} />
        <Satir ac etiket="Seçili şubenin bordro kilitlerini aç" devreDisi={!subeId} tikla={() => git("subeAc")} />
        <Baslik>Seçili kişiler · {seciliKisi} kişi</Baslik>
        <Satir etiket={`Seçili ${seciliKisi} kişinin bordrosunu kilitle`} devreDisi={!seciliKisi} tikla={() => git("kisiKilitle")} />
        <Satir ac etiket={`Seçili ${seciliKisi} kişinin bordro kilidini aç`} devreDisi={!seciliKisi} tikla={() => git("kisiAc")} />
        <div className="px-2 py-2 text-xs text-muted-foreground">{kilitliKisi} kişi kilitli. Kilitli kişilerin yanında kilit simgesi görünür.</div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

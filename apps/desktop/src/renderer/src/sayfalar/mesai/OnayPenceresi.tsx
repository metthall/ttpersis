/**
 * Mesai Hesabı — Seçilen kişilerin mesai net tutarını o ayın bordrosuna (FAZLA MESAİ) onaylama penceresi.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { dkMetni } from "@bordro/db/puantaj-hesap";
import type { MesaiSatiri } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji, tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const kurusMetni = (k: number) => tl((k / 100).toFixed(2));

const onaylanabilirMi = (s: MesaiSatiri) =>
  s.personelId !== null
  && !s.uyarilar.includes("Bu ayın bordrosunda yok")
  && (s.excelTutarMi || (s.odenecekDk === 0 && s.tatilDk === 0) || s.netAylikKurus !== null);

const varsayilanSecili = (s: MesaiSatiri) =>
  onaylanabilirMi(s) && (
    (s.tutarKurus > 0 && (!s.onay || s.onay.degisti || s.onay.tutarKurus !== s.bordroTutarKurus))
    || (s.onay !== null && s.onay.degisti)
  );

interface Props {
  firmaId: number;
  yil: number;
  ay: number;
  donemEtiketi: string;
  satirlar: MesaiSatiri[];
  kapat: () => void;
  onaylandi: () => Promise<void>;
}

export function OnayPenceresi({ firmaId, yil, ay, donemEtiketi, satirlar, kapat, onaylandi }: Props) {
  const adaylar = useMemo(
    () => satirlar.filter((s) => s.personelId !== null && !s.uyarilar.includes("Bu ayın bordrosunda yok") && (s.tutarKurus > 0 || s.onay !== null || s.bordroTutarKurus > 0)),
    [satirlar],
  );
  const [secilen, setSecilen] = useState<Set<number>>(() => {
    const ilk = adaylar.filter(varsayilanSecili).map((s) => s.personelId!);
    if (ilk.length) return new Set(ilk);
    return new Set(adaylar.filter((s) => onaylanabilirMi(s) && s.tutarKurus > 0).map((s) => s.personelId!));
  });
  const [mesgul, setMesgul] = useState(false);

  const seciliSatirlar = adaylar.filter((s) => secilen.has(s.personelId!));
  const toplamTutar = seciliSatirlar.reduce((t, s) => t + s.tutarKurus, 0);

  const toggle = (pid: number) => setSecilen((prev) => {
    const next = new Set(prev);
    if (next.has(pid)) next.delete(pid);
    else next.add(pid);
    return next;
  });

  const tumunuSec = () => setSecilen(new Set(adaylar.filter(onaylanabilirMi).map((s) => s.personelId!)));
  const temizle = () => setSecilen(new Set());

  const gonder = async () => {
    if (!secilen.size) return;
    setMesgul(true);
    try {
      const r = await window.api["mesai:onayla"](firmaId, yil, ay, [...secilen]);
      toast.success(`${r.onaylanan} kişinin mesaisi bordroya eklendi (${kurusMetni(r.toplamKurus)} net)`);
      await onaylandi();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="flex max-h-[86vh] flex-col sm:max-w-3xl" data-mesai-onay>
        <DialogHeader>
          <DialogTitle>Onayla → bordroya · {donemEtiketi}</DialogTitle>
          <DialogDescription>
            Seçili kişilerin net mesai tutarı o ayın bordrosundaki FAZLA MESAİ kalemine yazılır (önce otomatik yedek alınır).
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 text-xs">
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={tumunuSec}>Tümünü seç</Button>
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={temizle}>Temizle</Button>
          <span className="text-muted-foreground">
            {seciliSatirlar.length} / {adaylar.length} kişi seçili · toplam {kurusMetni(toplamTutar)} net
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-md border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted/90 text-left">
              <tr className="border-b">
                <th className="w-8 px-2 py-1.5" />
                <th className="px-2 py-1.5 font-medium">Sicil</th>
                <th className="px-2 py-1.5 font-medium">Ad soyad</th>
                <th className="px-2 py-1.5 font-medium">Kaynak</th>
                <th className="px-2 py-1.5 text-right font-medium">Saat</th>
                <th className="px-2 py-1.5 text-right font-medium">Ödenecek net</th>
                <th className="px-2 py-1.5 text-right font-medium">Bordrodaki</th>
                <th className="px-2 py-1.5 font-medium">Uyarı</th>
              </tr>
            </thead>
            <tbody>
              {adaylar.map((s) => {
                const pid = s.personelId!;
                const uygun = onaylanabilirMi(s);
                const farkli = s.bordroTutarKurus !== s.tutarKurus && s.bordroTutarKurus > 0;
                const uyarilar = [
                  !uygun ? "Net maaş yok (hesaplanamadı)" : "",
                  s.eksikBasim ? `${s.eksikBasim} eksik basım` : "",
                  s.bekleyenKirpma ? `${s.bekleyenKirpma} kırpma bekliyor` : "",
                  s.onay?.degisti ? "Onaydan sonra değişti" : "",
                ].filter(Boolean).join(" · ");
                return (
                  <tr
                    key={s.anahtar}
                    className={cn("border-b last:border-0", uygun && "cursor-pointer hover:bg-muted/40")}
                    onClick={() => uygun && toggle(pid)}
                  >
                    <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                      <Checkbox checked={secilen.has(pid)} disabled={!uygun} onCheckedChange={() => toggle(pid)} />
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">{s.sicil}</td>
                    <td className="px-2 py-1.5 font-medium">{s.ad}</td>
                    <td className="px-2 py-1.5">
                      <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold",
                        s.kaynak === "EXCEL" ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" : "bg-muted text-muted-foreground")}>
                        {s.kaynak === "EXCEL" ? "Excel" : "PDKS"}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {[s.odenecekDk ? dkMetni(s.odenecekDk) : "", s.tatilDk ? `T:${dkMetni(s.tatilDk)}` : ""].filter(Boolean).join(" + ") || "0:00"}
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{kurusMetni(s.tutarKurus)}</td>
                    <td className={cn("px-2 py-1.5 text-right tabular-nums", farkli && "font-medium text-amber-700 dark:text-amber-400")}>
                      {s.bordroTutarKurus ? kurusMetni(s.bordroTutarKurus) : ""}
                    </td>
                    <td className="px-2 py-1.5 text-amber-700 dark:text-amber-400">{uyarilar}</td>
                  </tr>
                );
              })}
              {!adaylar.length && (
                <tr><td colSpan={8} className="px-2 py-6 text-center text-muted-foreground">Bordroya onaylanacak tutar yok.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={mesgul || !secilen.size} onClick={() => void gonder()}>
            Onayla ve bordroya yaz ({secilen.size})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

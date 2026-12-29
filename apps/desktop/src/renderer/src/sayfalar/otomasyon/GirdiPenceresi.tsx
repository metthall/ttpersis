/** "Elle başlat" akışının soruları (deneme ve gerçek çalıştırma). */
import { useEffect, useState } from "react";
import type { Deger, Girdi } from "@bordro/db/akis";
import type { Personel } from "../../../../shared/tablolar";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCalisma } from "../../calisma";

export function GirdiPenceresi({ baslik, dugme, girdiler, firmaId, kapat, gonder }: { baslik: string; dugme: string; girdiler: Girdi[]; firmaId: number | null; kapat: () => void; gonder: (g: Record<string, Deger>) => void }) {
  const { firmalar } = useCalisma(), [d, setD] = useState<Record<string, Deger>>({}), [personeller, setPersoneller] = useState<Personel[]>([]), kisi = girdiler.some((g) => g.ad === "personelId");
  useEffect(() => { if (kisi) void window.api["kayit:liste"]("personel", firmaId === null ? {} : { firma_id: firmaId }, ["soyad", "ad"]).then(setPersoneller, () => setPersoneller([])); }, [kisi, firmaId]);
  const eksik = girdiler.some((g) => g.zorunlu && (d[g.ad] ?? "") === ""), yaz = (ad: string, v: Deger) => setD((x) => ({ ...x, [ad]: v }));
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{baslik}</DialogTitle></DialogHeader>
        <form id="akis-girdi" className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!eksik) gonder(d); }}>
          {girdiler.map((g) => (
            <div key={g.ad} className="space-y-1">
              <Label>{g.etiket || g.ad}{g.zorunlu && <span className="text-rose-600">*</span>}</Label>
              {g.ad === "personelId" ? <PersonelSecici personeller={personeller} deger={d[g.ad] as number ?? null} degisti={(v) => yaz(g.ad, v)} firmaKodlari={new Map(firmalar.map((f) => [f.id, f.kod]))} />
                : g.tip === "evet" ? <Secim deger={d[g.ad] as string ?? null} yerTutucu="Seçin" degisti={(v) => yaz(g.ad, v)} secenekler={[{ deger: "EVET", etiket: "Evet" }, { deger: "HAYIR", etiket: "Hayır" }]} />
                : <Input type={g.tip === "tarih" ? "date" : "text"} inputMode={g.tip === "sayi" || g.tip === "para" ? "decimal" : undefined} value={String(d[g.ad] ?? "")} onChange={(e) => yaz(g.ad, e.target.value)} />}
            </div>
          ))}
        </form>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button type="submit" form="akis-girdi" disabled={eksik}>{dugme}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

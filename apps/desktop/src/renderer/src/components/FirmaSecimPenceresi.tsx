/**
 * Tüm firmalar görünümünde yalnız tek firmaya yazabilen bir işlem (dosya yükleme, onay) için işlemin içinde firma sorar.
 * Ekranı kapatmaz ve üst çubuktaki seçimi değiştirmez.
 */
import { Building2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Firma } from "../../../shared/api";

export function FirmaSecimPenceresi({ firmalar, baslik, aciklama, sec, kapat }: {
  firmalar: readonly Firma[]; baslik: string; aciklama?: string; sec: (f: Firma) => void; kapat: () => void;
}) {
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Building2 className="size-4" />{baslik}</DialogTitle>
          <DialogDescription>{aciklama ?? "Bu işlem tek firmaya yazılır; hangi firma için yapılsın?"}</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 overflow-y-auto rounded-md border">
          {firmalar.map((f) => (
            <button key={f.id} type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => sec(f)}>
              <b>{f.kod}</b><span className="truncate text-muted-foreground">{f.unvan}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

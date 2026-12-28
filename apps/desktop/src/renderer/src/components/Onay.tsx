/** Geri alınamaz işlemler için onay penceresi. */
import type { ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Props {
  acik: boolean;
  kapat: () => void;
  baslik: string;
  aciklama: ReactNode;
  onayMetni?: string;
  onayla: () => unknown;
}

export function Onay({ acik, kapat, baslik, aciklama, onayMetni = "Sil", onayla, govde, onayDevreDisi }: Props & { govde?: import("react").ReactNode; onayDevreDisi?: boolean }) {
  return (
    <AlertDialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{baslik}</AlertDialogTitle>
          <AlertDialogDescription>{aciklama}</AlertDialogDescription>
        </AlertDialogHeader>
        {govde}
        <AlertDialogFooter>
          <AlertDialogCancel>Vazgeç</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            disabled={onayDevreDisi}
            onClick={() => void Promise.resolve(onayla()).finally(kapat)}
          >
            {onayMetni}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

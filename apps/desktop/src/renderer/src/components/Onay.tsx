/** Geri alınamaz işlemler için onay penceresi. */
import { useState, type ReactNode } from "react";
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
  yikici?: boolean;
  onayla: () => unknown;
}

export function Onay({ acik, kapat, baslik, aciklama, onayMetni = "Sil", yikici = true, onayla, govde, onayDevreDisi }: Props & { govde?: ReactNode; onayDevreDisi?: boolean }) {
  const [mesgul, setMesgul] = useState(false);
  return (
    <AlertDialog open={acik} onOpenChange={(a) => !a && !mesgul && kapat()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{baslik}</AlertDialogTitle>
          <AlertDialogDescription>{aciklama}</AlertDialogDescription>
        </AlertDialogHeader>
        {govde}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mesgul}>Vazgeç</AlertDialogCancel>
          <AlertDialogAction
            className={yikici ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
            disabled={onayDevreDisi || mesgul}
            onClick={(e) => {
              e.preventDefault();
              if (mesgul) return;
              setMesgul(true);
              void Promise.resolve(onayla()).finally(() => { setMesgul(false); kapat(); });
            }}
          >
            {onayMetni}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

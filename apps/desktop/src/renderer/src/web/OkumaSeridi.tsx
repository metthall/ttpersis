import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { okumaEtiketi, okumalariIptalEt, useOkumalar } from "./okuma-durumu";

/** Dosya okuma/önizleme 2 saniyeden uzun sürerse altta geçen süreyi ve "İptal" düğmesini gösterir (iptal yalnız okuma adımında; veri yazan adımlarda düğme yoktur). */
export function OkumaSeridi() {
  const okumalar = useOkumalar();
  const [simdi, setSimdi] = useState(Date.now());
  useEffect(() => {
    if (!okumalar.length) return;
    const t = setInterval(() => setSimdi(Date.now()), 500);
    return () => clearInterval(t);
  }, [okumalar.length]);
  const ilk = okumalar.find((o) => simdi - o.basladi >= 2000);
  if (!ilk) return null;
  const sn = Math.floor((simdi - ilk.basladi) / 1000);
  return (
    <div role="status" className="fixed bottom-4 left-1/2 z-[99998] flex -translate-x-1/2 items-center gap-3 rounded-md border bg-card px-4 py-2 text-sm shadow-lg">
      <Loader2 className="size-4 animate-spin" />
      <span>{okumaEtiketi(ilk.kanal)}… {sn} sn</span>
      <button type="button" onClick={okumalariIptalEt} className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium hover:bg-muted">
        <X className="size-3" /> İptal
      </button>
    </div>
  );
}

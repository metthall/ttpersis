/** Alanın "Belgeler" sekmesi: evrak takibi, aday panosu, toplantı notları, akış şemaları ve sunumlar (genel içerik tipleri). */
import { useState } from "react";
import type { CalismaAlaniIci } from "../../../../shared/api";
import { cn } from "@/lib/utils";
import Adaylar from "./oge/Adaylar";
import Evrak from "./oge/Evrak";
import Sema from "./oge/Sema";
import Sunum from "./oge/Sunum";
import Toplanti from "./oge/Toplanti";

const ALT = [["Evrak takibi", "evrak"], ["Aday panosu", "aday"], ["Toplantı notları", "toplanti"], ["Akış şemaları", "sema"], ["Sunumlar", "sunum"]] as const;

export default function Belgeler({ ic, yenile }: { ic: CalismaAlaniIci; yenile: () => void }) {
  const [alt, setAlt] = useState<(typeof ALT)[number][1]>("evrak");
  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 text-xs">
        {ALT.map(([a, k]) => <button key={k} onClick={() => setAlt(k)} className={cn("rounded-md border px-3 py-1.5", alt === k ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-accent")}>{a}</button>)}
      </div>
      {alt === "evrak" && <Evrak ic={ic} />}
      {alt === "aday" && <Adaylar ic={ic} />}
      {alt === "toplanti" && <Toplanti ic={ic} yenileGorevler={yenile} />}
      {alt === "sema" && <Sema ic={ic} />}
      {alt === "sunum" && <Sunum ic={ic} />}
    </div>
  );
}

/** Database bölümünün sağ paneli: ağaçta seçilen öğeye göre tablo ayrıntısı, diyagram veya sorgu ekranı. */
import { Database } from "lucide-react";
import { useDb } from "./baglam";
import { Diyagram } from "./Diyagram";
import { SorguEditoru } from "./SorguEditoru";
import { TabloAyrinti } from "./TabloAyrinti";
import { useVeriTazele } from "@/lib/tazele";

export default function DbSayfa() {
  const { secim, sema, yenile } = useDb();
  useVeriTazele(() => (sema ? yenile() : undefined));
  if (!secim) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        <Database className="size-8" />
        Soldaki Database ağacından bir tablo, diyagram veya sorgu seçin.
      </div>
    );
  }
  if (secim.tur === "tablo") return <TabloAyrinti ad={secim.ad} />;
  if (secim.tur === "diyagram") return <Diyagram />;
  return <SorguEditoru key={secim.anahtar} sablonId={secim.sablonId} ilkSql={secim.sql} />;
}

/**
 * Taşeron Personel Takibi: taşeron firmalar (eş çalışma dahil), parametrik sözleşme/fiyat sürümleri, gün gün puantaj,
 * 15 günlük fatura mutabakatı ve SGK hizmet listesi karşılaştırması. Taşeron personelin maaşı bordroda hesaplanmaz.
 */
import { FirmaBolumleri } from "@/components/FirmaBolumleri";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import type { TaseronOzeti } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { useCalisma } from "../calisma";
import { FaturaSekme } from "./taseron/FaturaSekme";
import { GenelDurum } from "./taseron/GenelDurum";
import { PuantajSekme } from "./taseron/PuantajSekme";
import { SgkSekme } from "./taseron/SgkSekme";
import { Sozlesme } from "./taseron/Sozlesme";
import { Taseronlar } from "./taseron/Taseronlar";
import { DonemSecici, donemBasi, varsayilanDonem } from "./taseron/ortak";

export default function Taseron() {
  const { firma, git } = useCalisma();
  const [sekme, setSekme] = useState("genel");
  const [donem, setDonem] = useState(varsayilanDonem);
  const [iliskiId, setIliskiId] = useState<number | null>(null);
  const [ozet, setOzet] = useState<TaseronOzeti | null>(null);
  const bas = donemBasi(donem.ay, donem.yari);

  const yenile = useCallback(async () => {
    if (!firma) return;
    const o = await window.api["taseron:ozet"](firma.id, bas);
    setOzet(o);
    setIliskiId((s) => (s && o.iliskiler.some((i) => i.iliskiId === s) ? s : (o.iliskiler.find((i) => i.aktif) ?? o.iliskiler[0])?.iliskiId ?? null));
  }, [firma, bas]);
  useEffect(() => { void yenile().catch((e) => toast.error(hataMesaji(e))); }, [yenile]);

  if (!firma) return <FirmaBolumleri Sayfa={Taseron} />;
  const ortak = { ozet: ozet!, iliskiId, iliskiSec: setIliskiId, yenile };
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Taşeron Personel Takibi</h1>
          <p className="text-xs text-muted-foreground">{firma.kod} — puantaj, 15 günlük fatura ve SGK hizmet listesi mutabakatı</p>
        </div>
        <DonemSecici deger={donem} degisti={setDonem} />
      </div>
      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="genel">Genel Durum</TabsTrigger>
          <TabsTrigger value="taseronlar">Taşeronlar</TabsTrigger>
          <TabsTrigger value="sozlesme">Sözleşme & Hesap</TabsTrigger>
          <TabsTrigger value="puantaj">Puantaj</TabsTrigger>
          <TabsTrigger value="fatura">Fatura</TabsTrigger>
          <TabsTrigger value="sgk">SGK Mutabakat</TabsTrigger>
        </TabsList>
        {ozet && (
          <>
            <TabsContent value="genel" className="min-h-0 overflow-auto data-[state=inactive]:hidden">
              <GenelDurum ozet={ozet} git={(s, id) => { setIliskiId(id); setSekme(s); }} />
            </TabsContent>
            <TabsContent value="taseronlar" className="min-h-0 overflow-auto data-[state=inactive]:hidden"><Taseronlar ozet={ozet} firmaId={firma.id} yenile={yenile} /></TabsContent>
            <TabsContent value="sozlesme" className="min-h-0 overflow-auto data-[state=inactive]:hidden"><Sozlesme {...ortak} /></TabsContent>
            <TabsContent value="puantaj" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"><PuantajSekme {...ortak} donem={donem} donemDegisti={setDonem} /></TabsContent>
            <TabsContent value="fatura" className="min-h-0 overflow-auto data-[state=inactive]:hidden"><FaturaSekme {...ortak} donem={donem} donemDegisti={setDonem} /></TabsContent>
            <TabsContent value="sgk" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"><SgkSekme {...ortak} ay={donem.ay} ayDegisti={(ay) => setDonem({ ...donem, ay })} /></TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

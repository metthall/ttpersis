/**
 * Ücretlendirme: toplu zam ve sıkışma, ücret kararları, kademe ve bantlar, kişinin ücret geçmişi. Karar onaylanmadan ücret değişmez.
 * AÇIK: ay ortası zam, geriye dönük fark, yuvarlama tercihi; işveren maliyeti yürürlük yılının parametreleri girilince.
 */
import { useState } from "react";
import { TrendingUp } from "lucide-react";
import type { UcretKarari } from "@bordro/db/ucret-zam";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCalisma } from "../calisma";
import { KademeSekmesi } from "./ucret/KademeSekmesi";
import { KararlarSekmesi } from "./ucret/KararlarSekmesi";
import { UcretGecmisi } from "./ucret/UcretGecmisi";
import { ZamSekmesi } from "./ucret/ZamSekmesi";
import { SayfaBaslik } from "./yanhaklar/YanHaklarOrtak";

export default function UcretlendirmeSayfa() {
  const { firmaSec } = useCalisma();
  const [sekme, setSekme] = useState("zam");
  /** Açık taslak; `no` değişince önizleme sekmesi baştan kurulur. */
  const [acik, setAcik] = useState<{ no: number; taslak: UcretKarari | null }>({ no: 0, taslak: null });
  const ac = (taslak: UcretKarari | null) => setAcik((a) => ({ no: a.no + 1, taslak }));

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-6">
      <SayfaBaslik
        ikon={TrendingUp}
        baslik="Ücretlendirme"
        aciklama="Toplu zam, ücret sıkışması, kademe ve bantlar. Karar onaylanmadan ücret ve bordro değişmez."
        donem={acik.taslak ? `Taslak: ${acik.taslak.ad}` : "Yeni karar"}
        onizleme={false}
      />

      <Tabs value={sekme} onValueChange={setSekme} className="flex flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="zam">Zam ve Sıkışma</TabsTrigger>
          <TabsTrigger value="kararlar">Ücret Kararları</TabsTrigger>
          <TabsTrigger value="kademe">Kademe ve Bantlar</TabsTrigger>
          <TabsTrigger value="gecmis">Kişi Ücret Geçmişi</TabsTrigger>
        </TabsList>

        {/* forceMount: Kararlar sekmesine bakıp dönünce girilenler kaybolmaz */}
        <TabsContent value="zam" forceMount className="flex flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <ZamSekmesi key={acik.no} taslak={acik.taslak} kaydedildi={() => { ac(null); setSekme("kararlar"); }} yeniKarar={() => ac(null)} />
        </TabsContent>

        <TabsContent value="kararlar" className="flex flex-1 flex-col gap-3">
          <KararlarSekmesi duzenle={(k) => { firmaSec(k.girdi.kapsam.firmaId); ac(k); setSekme("zam"); }} />
        </TabsContent>

        <TabsContent value="kademe" className="flex flex-1 flex-col gap-3"><KademeSekmesi /></TabsContent>
        <TabsContent value="gecmis" className="flex flex-1 flex-col gap-3"><UcretGecmisi /></TabsContent>
      </Tabs>
    </div>
  );
}

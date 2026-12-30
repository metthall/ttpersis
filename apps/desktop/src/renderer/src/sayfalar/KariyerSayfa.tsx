/** Kariyer ve yedekleme: performans notu, kariyer basamakları ve adaylar, yedekleme planı, işten ayrılma oranı. Kartı ve ücreti değiştirmez. */
import { Route } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AyrilmaSekmesi } from "./kariyer/AyrilmaSekmesi";
import { BasamakSekmesi } from "./kariyer/BasamakSekmesi";
import { NotSekmesi } from "./kariyer/NotSekmesi";
import { YedekSekmesi } from "./kariyer/YedekSekmesi";
import { SayfaBaslik } from "./yanhaklar/YanHaklarOrtak";

const SEKMELER = [["not", "Performans Notları", NotSekmesi], ["basamak", "Kariyer Basamakları", BasamakSekmesi], ["yedek", "Yedekleme Planı", YedekSekmesi], ["ayrilma", "İşten Ayrılma Oranı", AyrilmaSekmesi]] as const;

export default function KariyerSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-6">
      <SayfaBaslik ikon={Route} baslik="Kariyer ve Yedekleme" aciklama="Notlar, terfiye hazır olanlar, kritik görevlerin yedekleri ve işten ayrılma oranı. Kimsenin görevi ya da ücreti buradan değişmez."
        donem={new Date().toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", month: "long", year: "numeric" })} onizleme={false} />
      <Tabs defaultValue="not" className="flex flex-1 flex-col gap-3">
        <TabsList className="w-fit">{SEKMELER.map(([d, ad]) => <TabsTrigger key={d} value={d}>{ad}</TabsTrigger>)}</TabsList>
        {SEKMELER.map(([d, , Icerik]) => <TabsContent key={d} value={d} className="flex flex-1 flex-col gap-3"><Icerik /></TabsContent>)}
      </Tabs>
    </div>
  );
}

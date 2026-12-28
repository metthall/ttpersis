/**
 * Yan Haklar > Hediye & Destekler — tasarım önizlemesi (statik örnek veri, DB bağlantısı yok).
 */
import { Download, Gift, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BilgiSeridi, DurumRozeti, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./YanHaklarOrtak";
import { KAMPANYALAR, GIYIM_HAKLARI, OZEL_GUNLER, HEDIYE_KPI } from "./ornekVeri";




export default function HediyeDestekSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={Gift}
        baslik="Hediye & Destekler"
        aciklama="Bayram ve yılbaşı hediye çekleri, mağaza personel giyim/indirim hakları ve özel gün desteklerinin teslim & vergi takibi."
        aksiyonlar={
          <>
            <Button size="sm" variant="outline" onClick={() => onizlemeUyarisi("Teslim Tutanağı Excel")}>
              <Download className="size-3.5" /> Teslim listesi
            </Button>
            <Button size="sm" onClick={() => onizlemeUyarisi("Yeni Kampanya / Destek")}>
              <Plus className="size-3.5" /> Yeni kampanya
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{HEDIYE_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>

      <Tabs defaultValue="cek" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="cek">Bayram & Hediye Çeki</TabsTrigger>
          <TabsTrigger value="giyim">Personel Giyim & İndirim</TabsTrigger>
          <TabsTrigger value="ozel">Özel Gün Destekleri</TabsTrigger>
        </TabsList>

        <TabsContent value="cek" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>
            Ayni/nakdi hediye çeklerinde yasal brütleştirme ve bordroya yansıtma kontrolü kampanya bazında takip edilir; personel listesi otomatik olarak <b>aktif + kıdem şartı</b>na göre süzülür.
          </BilgiSeridi>
          <div className="grid gap-3 md:grid-cols-3">
            {KAMPANYALAR.map((k) => (
              <Card key={k.ad} className="py-4">
                <CardHeader className="px-4 pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm">{k.ad}</CardTitle>
                    <DurumRozeti ton={k.ton}>{k.durum}</DurumRozeti>
                  </div>
                  <CardDescription className="text-xs">{k.tarih} · {k.kapsanan}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 px-4 text-xs">
                  <div className="flex justify-between"><span className="text-muted-foreground">Birim tutar</span><b className="tabular">{k.birim}</b></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Toplam bütçe</span><b className="tabular">{k.toplam}</b></div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="giyim" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <OrnekTablo
            basliklar={[
              { ad: "Sicil" },
              { ad: "Personel" },
              { ad: "Ortak Lokasyon" },
              { ad: "Sezon" },
              { ad: "Tanımlı Hak (₺)", sag: true },
              { ad: "Kullanılan", sag: true },
              { ad: "Kalan", sag: true },
              { ad: "Durum" },
            ]}
          >
            {GIYIM_HAKLARI.map((r) => (
              <tr key={r.sicil} className="hover:bg-accent/40">
                <td className="px-3 py-2 tabular text-muted-foreground">{r.sicil}</td>
                <td className="px-3 py-2 font-medium">{r.ad}</td>
                <td className="px-3 py-2">{r.lokasyon}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.donem}</td>
                <td className="px-3 py-2 text-right tabular">{r.hak}</td>
                <td className="px-3 py-2 text-right tabular">{r.kullanilan}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.kalan}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="ozel" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <OrnekTablo
            basliklar={[
              { ad: "Tarih" },
              { ad: "Destek Türü" },
              { ad: "Personel" },
              { ad: "Tutar (₺)", sag: true },
              { ad: "Bordro / Vergi" },
              { ad: "Durum" },
            ]}
          >
            {OZEL_GUNLER.map((r) => (
              <tr key={`${r.tarih}-${r.ad}`} className="hover:bg-accent/40">
                <td className="px-3 py-2 tabular text-muted-foreground">{r.tarih}</td>
                <td className="px-3 py-2 font-medium">{r.tur}</td>
                <td className="px-3 py-2">{r.ad}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.tutar}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.vergi}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * Yan Haklar > Yol & Yakıt — tasarım önizlemesi (statik örnek veri, DB bağlantısı yok).
 */
import { Download, Fuel, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BilgiSeridi, DurumRozeti, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./YanHaklarOrtak";
import { YOL_SATIRLARI, YAKIT_SATIRLARI, YOL_KPI, YAKIT_KPI } from "./ornekVeri";



export default function YolYakitSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={Fuel}
        baslik="Yol & Yakıt"
        aciklama="Toplu taşıma / yol desteği (abonman veya nakit) ve şirket araçları yakıt kartı limit, fatura ve aşım takibi."
        aksiyonlar={
          <>
            <Button size="sm" variant="outline" onClick={() => onizlemeUyarisi("Yakıt Faturası Excel Al")}>
              <Upload className="size-3.5" /> Yakıt ekstresi al
            </Button>
            <Button size="sm" onClick={() => onizlemeUyarisi("Yol Listesi Dışa Aktar")}>
              <Download className="size-3.5" /> Excel indir
            </Button>
          </>
        }
      />

      <Tabs defaultValue="yol" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="yol">Yol / Ulaşım Desteği</TabsTrigger>
          <TabsTrigger value="yakit">Yakıt Kartı (Shell / Opet)</TabsTrigger>
        </TabsList>

        <TabsContent value="yol" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{YOL_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>

          <BilgiSeridi>
            Kart/abonman ödemeleri vergi istisnası açısından ayrılır; nakit verilen yol desteği istenirse doğrudan <b>Aylık Bordro</b> ekranındaki <code>YOL ÜCRETİ</code> kalemine aktarılır.
          </BilgiSeridi>

          <OrnekTablo
            basliklar={[
              { ad: "Sicil" },
              { ad: "Personel" },
              { ad: "Firma" },
              { ad: "Ortak Lokasyon" },
              { ad: "Ödeme Yöntemi" },
              { ad: "Hesap Modeli" },
              { ad: "Gün", sag: true },
              { ad: "Tutar (₺)", sag: true },
              { ad: "Vergi / Durum" },
            ]}
          >
            {YOL_SATIRLARI.map((r) => (
              <tr key={r.sicil} className="hover:bg-accent/40">
                <td className="px-3 py-2 tabular text-muted-foreground">{r.sicil}</td>
                <td className="px-3 py-2 font-medium">{r.ad}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{r.firma}</td>
                <td className="px-3 py-2">{r.lokasyon}</td>
                <td className="px-3 py-2">{r.yontem}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.model}</td>
                <td className="px-3 py-2 text-right tabular">{r.gun}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.tutar}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.istisna}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="yakit" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{YAKIT_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>

          <BilgiSeridi>
            Yakıt ekstresi içeri alındığında plaka/kart eşleşmesiyle aylık limit aşımları ve işten çıkmış personele ait harcamalar otomatik yakalanır; onaylanmayan aşımlar bordro kesintisi önerisine düşer.
          </BilgiSeridi>

          <OrnekTablo
            basliklar={[
              { ad: "Plaka" },
              { ad: "Zimmetli Personel" },
              { ad: "Firma" },
              { ad: "Sağlayıcı" },
              { ad: "Aylık Limit (₺)", sag: true },
              { ad: "Fatura Harcama", sag: true },
              { ad: "Fark", sag: true },
              { ad: "Durum" },
            ]}
          >
            {YAKIT_SATIRLARI.map((r) => (
              <tr key={r.plaka} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-mono font-medium">{r.plaka}</td>
                <td className="px-3 py-2">{r.ad}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{r.firma}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.saglayici}</td>
                <td className="px-3 py-2 text-right tabular">{r.limit}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.harcama}</td>
                <td className="px-3 py-2 text-right tabular font-medium">{r.fark}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>
      </Tabs>
    </div>
  );
}

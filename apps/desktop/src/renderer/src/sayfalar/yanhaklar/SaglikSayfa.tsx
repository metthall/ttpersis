/**
 * Yan Haklar > Özel Sağlık / TSS — tasarım önizlemesi (statik örnek veri, DB bağlantısı yok).
 */
import { HeartPulse, Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BilgiSeridi, DurumRozeti, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./YanHaklarOrtak";
import { POLICE_SATIRLARI, ZEYIL_SATIRLARI, SAGLIK_KPI, SAGLIK_MALIYET } from "./ornekVeri";



export default function SaglikSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={HeartPulse}
        baslik="Özel Sağlık / TSS"
        aciklama="Tamamlayıcı ve özel sağlık sigortası poliçe takibi, aile fertleri, giriş/çıkış zeyil iadesi ve bordro GV matrah indirimi."
        aksiyonlar={
          <>
            <Button size="sm" variant="outline" onClick={() => onizlemeUyarisi("Poliçe Listesi Excel Al")}>
              <Upload className="size-3.5" /> Poliçe Excel al
            </Button>
            <Button size="sm" onClick={() => onizlemeUyarisi("Yeni Zeyil Kaydı")}>
              <Plus className="size-3.5" /> Zeyil ekle
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{SAGLIK_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>

      <Tabs defaultValue="police" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="police">Poliçe & Katılımcılar</TabsTrigger>
          <TabsTrigger value="zeyil">Giriş / Çıkış Zeyil (3)</TabsTrigger>
          <TabsTrigger value="maliyet">Maliyet Dağıtımı</TabsTrigger>
        </TabsList>

        <TabsContent value="police" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>
            Çalışan katkı payları ve şirketçe ödenen sağlık sigortası primleri, yasal sınır (%15 brüt / yıllık asgari ücret) dahilinde <b>Aylık Bordro</b> gelir vergisi matrah indirimi için özetlenir.
          </BilgiSeridi>
          <OrnekTablo
            basliklar={[
              { ad: "Sicil" },
              { ad: "Personel" },
              { ad: "Firma" },
              { ad: "Plan" },
              { ad: "Kapsam" },
              { ad: "Yıllık Prim (₺)", sag: true },
              { ad: "Aylık Maliyet", sag: true },
              { ad: "Çalışan Payı", sag: true },
              { ad: "Tahmini GV İndirimi", sag: true },
              { ad: "Durum" },
            ]}
          >
            {POLICE_SATIRLARI.map((r) => (
              <tr key={r.sicil} className="hover:bg-accent/40">
                <td className="px-3 py-2 tabular text-muted-foreground">{r.sicil}</td>
                <td className="px-3 py-2 font-medium">{r.ad}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{r.firma}</td>
                <td className="px-3 py-2">{r.plan}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.kapsam}</td>
                <td className="px-3 py-2 text-right tabular">{r.yillik}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.aylik}</td>
                <td className="px-3 py-2 text-right tabular">{r.calisanPay}</td>
                <td className="px-3 py-2 text-right tabular text-emerald-700 dark:text-emerald-400">{r.gvIndirim}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="zeyil" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <OrnekTablo
            basliklar={[
              { ad: "Tarih" },
              { ad: "Zeyil Türü" },
              { ad: "Personel" },
              { ad: "Firma" },
              { ad: "Neden" },
              { ad: "Prim / İade Etkisi", sag: true },
              { ad: "Durum" },
            ]}
          >
            {ZEYIL_SATIRLARI.map((z) => (
              <tr key={`${z.tarih}-${z.ad}`} className="hover:bg-accent/40">
                <td className="px-3 py-2 tabular text-muted-foreground">{z.tarih}</td>
                <td className="px-3 py-2 font-medium">{z.tur}</td>
                <td className="px-3 py-2">{z.ad}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{z.firma}</td>
                <td className="px-3 py-2 text-muted-foreground">{z.neden}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{z.iadeEk} ₺</td>
                <td className="px-3 py-2"><DurumRozeti ton={z.ton}>{z.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="maliyet" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <OrnekTablo
            basliklar={[
              { ad: "Firma" },
              { ad: "Birim" },
              { ad: "Sigortalı Kişi", sag: true },
              { ad: "Aylık Şirket Payı", sag: true },
              { ad: "İade Mahsubu", sag: true },
              { ad: "Net Maliyet", sag: true },
            ]}
          >
            {SAGLIK_MALIYET.map((r) => (
              <tr key={r.firma + r.birim}>
                <td className="px-3 py-2 font-mono">{r.firma}</td>
                <td className="px-3 py-2">{r.birim}</td>
                <td className="px-3 py-2 text-right tabular">{r.kisi}</td>
                <td className="px-3 py-2 text-right tabular">{r.pay}</td>
                <td className="px-3 py-2 text-right tabular text-emerald-700">{r.iade}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.net}</td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>
      </Tabs>
    </div>
  );
}

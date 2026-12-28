/**
 * Yan Haklar > Araç, GSM & Lojman — tasarım önizlemesi (statik örnek veri, DB bağlantısı yok).
 */
import { Car, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BilgiSeridi, DurumRozeti, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./YanHaklarOrtak";
import { ARAC_SATIRLARI, GSM_SATIRLARI, LOJMAN_SATIRLARI, ARAC_KPI } from "./ornekVeri";




export default function AracGsmLojmanSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={Car}
        baslik="Araç, GSM & Lojman"
        aciklama="Şirket aracı (kiralama, HGS/OGS, ceza yansıtma), kurumsal GSM hat limiti ve kira / lojman desteklerinin aylık kontrolü."
        aksiyonlar={
          <Button size="sm" variant="outline" onClick={() => onizlemeUyarisi("GSM / HGS Faturası Excel Al")}>
            <Upload className="size-3.5" /> Fatura Excel al
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{ARAC_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>

      <Tabs defaultValue="arac" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="arac">Şirket Araçları & HGS/OGS</TabsTrigger>
          <TabsTrigger value="gsm">Kurumsal GSM</TabsTrigger>
          <TabsTrigger value="lojman">Lojman & Kira Desteği</TabsTrigger>
        </TabsList>

        <TabsContent value="arac" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>
            Trafik cezaları ve HGS/OGS ihlalleri araç zimmet tarihine göre ilgili personele bağlanır; onaylanırsa <b>Aylık Bordro</b> kesinti kalemine otomatik önerilir.
          </BilgiSeridi>
          <OrnekTablo
            basliklar={[
              { ad: "Plaka" },
              { ad: "Araç / Mülkiyet" },
              { ad: "Zimmetli Personel" },
              { ad: "Firma" },
              { ad: "Aylık Kira (₺)", sag: true },
              { ad: "HGS / OGS", sag: true },
              { ad: "Trafik Cezası", sag: true },
              { ad: "Durum" },
            ]}
          >
            {ARAC_SATIRLARI.map((r) => (
              <tr key={r.plaka} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-mono font-medium">{r.plaka}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.model}</td>
                <td className="px-3 py-2 font-medium">{r.ad}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{r.firma}</td>
                <td className="px-3 py-2 text-right tabular">{r.kira}</td>
                <td className="px-3 py-2 text-right tabular">{r.hgs}</td>
                <td className="px-3 py-2 text-right tabular">{r.ceza}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="gsm" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <OrnekTablo
            basliklar={[
              { ad: "Hat No" },
              { ad: "Personel" },
              { ad: "Firma" },
              { ad: "Operatör" },
              { ad: "Aylık Limit (₺)", sag: true },
              { ad: "Fatura", sag: true },
              { ad: "Aşım", sag: true },
              { ad: "Durum" },
            ]}
          >
            {GSM_SATIRLARI.map((r) => (
              <tr key={r.hat} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-mono">{r.hat}</td>
                <td className="px-3 py-2 font-medium">{r.ad}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{r.firma}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.operator}</td>
                <td className="px-3 py-2 text-right tabular">{r.limit}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.fatura}</td>
                <td className="px-3 py-2 text-right tabular">{r.fark}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="lojman" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <OrnekTablo
            basliklar={[
              { ad: "Personel" },
              { ad: "Ortak Lokasyon" },
              { ad: "Firma" },
              { ad: "Sözleşme Dönemi" },
              { ad: "Aylık Tutar (₺)", sag: true },
              { ad: "Bordro İşlemi" },
              { ad: "Durum" },
            ]}
          >
            {LOJMAN_SATIRLARI.map((r) => (
              <tr key={r.ad} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{r.ad}</td>
                <td className="px-3 py-2">{r.lokasyon}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{r.firma}</td>
                <td className="px-3 py-2 tabular text-muted-foreground">{r.sozlesme}</td>
                <td className="px-3 py-2 text-right tabular font-semibold">{r.tutar}</td>
                <td className="px-3 py-2 text-muted-foreground">{r.bordro}</td>
                <td className="px-3 py-2"><DurumRozeti ton={r.ton}>{r.durum}</DurumRozeti></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>
      </Tabs>
    </div>
  );
}

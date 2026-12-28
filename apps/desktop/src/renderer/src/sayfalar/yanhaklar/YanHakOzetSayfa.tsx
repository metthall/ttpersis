/**
 * Yan Haklar > Maliyet & Mutabakat — tasarım önizlemesi (statik örnek veri, DB bağlantısı yok).
 */
import { AlertTriangle, ArrowRight, FileSpreadsheet, PieChart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BilgiSeridi, DurumRozeti, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./YanHaklarOrtak";
import { KONSOLIDE_SATIRLARI, KACAK_UYARILARI, OZET_KPI, BORDRO_AKTARIM } from "./ornekVeri";



export default function YanHakOzetSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={PieChart}
        baslik="Maliyet & Mutabakat"
        aciklama="Tüm yan hakların Firma × Birim × Ortak Lokasyon konsolide özeti, çıkış kaçak kontrolü ve Muhasebe / Bordro entegrasyon önizlemesi."
        aksiyonlar={
          <Button size="sm" onClick={() => onizlemeUyarisi("Konsolide Maliyete Tek Tıkla Aktar")}>
            <FileSpreadsheet className="size-3.5" /> Konsolide Maliyet'e aktar
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{OZET_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>

      <BilgiSeridi>
        Bu ekran, şu anda <b>Muhasebe → Konsolide Maliyet</b> içinde elle girilen <code>maliyet_yan_hak</code> (<code>MULTİNET</code> vb.) kayıtlarını otomatik besleyecek köprü olarak tasarlanmıştır. 4 firma arası geçişler <b>Mağaza Reel Maliyet</b> tarafında fiili çalışılan gün oranıyla dağıtılabilir.
      </BilgiSeridi>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-3">
        <div className="flex min-h-0 flex-col lg:col-span-2">
          <OrnekTablo
            basliklar={[
              { ad: "Yan Hak Türü" },
              { ad: "MAĞAZA (₺)", sag: true },
              { ad: "MERKEZ (₺)", sag: true },
              { ad: "DEPO (₺)", sag: true },
              { ad: "BÖLGE (₺)", sag: true },
              { ad: "İskonto / İade", sag: true },
              { ad: "Net Toplam (₺)", sag: true },
            ]}
            altBilgi={
              <>
                <span>Tüm tutarlar tasarım amaçlı örnek veridir.</span>
                <span className="font-semibold text-foreground tabular">Genel Net Toplam: 6.977.590 ₺</span>
              </>
            }
          >
            {KONSOLIDE_SATIRLARI.map((r) => (
              <tr key={r.tur} className="hover:bg-accent/40">
                <td className="px-3 py-2.5 font-medium">{r.tur}</td>
                <td className="px-3 py-2.5 text-right tabular">{r.magaza}</td>
                <td className="px-3 py-2.5 text-right tabular">{r.merkez}</td>
                <td className="px-3 py-2.5 text-right tabular">{r.depo}</td>
                <td className="px-3 py-2.5 text-right tabular">{r.bolge}</td>
                <td className="px-3 py-2.5 text-right tabular text-emerald-700 dark:text-emerald-400">{r.iskonto !== "0" ? `−${r.iskonto}` : "—"}</td>
                <td className="px-3 py-2.5 text-right tabular font-semibold">{r.toplam}</td>
              </tr>
            ))}
          </OrnekTablo>
        </div>

        <div className="flex flex-col gap-3">
          <Card className="border-red-200 py-4 dark:border-red-900">
            <CardHeader className="px-4 pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
                <AlertTriangle className="size-4" /> Çıkış Kaçak Kontrolü
              </CardTitle>
              <CardDescription className="text-xs">İşten çıkışı işlenmiş ancak yan hak faturasında / envanterinde aktif görünenler.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 px-4 text-xs">
              {KACAK_UYARILARI.map((u) => (
                <div key={u.ad} className="rounded-lg border border-red-200 bg-red-50/40 p-2.5 dark:border-red-900 dark:bg-red-950/20">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{u.ad}</span>
                    <DurumRozeti ton="tehlike">{u.tahmini}</DurumRozeti>
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">Çıkış: {u.cikis} · {u.kalem}</div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardHeader className="px-4 pb-2">
              <CardTitle className="text-sm">Bordro Aktarım Önizlemesi</CardTitle>
              <CardDescription className="text-xs">Onaylandığında Aylık Bordro'ya gidecek örnek kalemler.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 px-4 text-xs">
              {BORDRO_AKTARIM.map((k) => (
                <div key={k.ad} className="flex justify-between rounded border px-2.5 py-1.5"><span>{k.ad}</span><b className={k.tutar.startsWith("−") ? "tabular text-red-700 dark:text-red-400" : "tabular"}>{k.tutar}</b></div>
              ))}
              <Button size="sm" variant="outline" className="w-full" onClick={() => onizlemeUyarisi("Aylık Bordroya Aktar")}>
                Bordro aktarımını incele <ArrowRight className="size-3.5" />
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

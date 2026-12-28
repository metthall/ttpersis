/**
 * Yan Haklar > Hak Kuralları — tasarım önizlemesi (statik örnek veri, DB bağlantısı yok).
 */
import { Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BilgiSeridi, DurumRozeti, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./YanHaklarOrtak";
import { PROFIL_MATRISI } from "./ornekVeri";


export default function YanHakKurallarSayfa() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={SlidersHorizontal}
        baslik="Hak Kuralları"
        aciklama="Görev, birim ve ortak lokasyon bazlı yan hak matrisi ile tarihli tarife/istisna parametreleri."
        aksiyonlar={
          <Button size="sm" onClick={() => onizlemeUyarisi("Yeni Hak Profili Ekle")}>
            <Plus className="size-3.5" /> Yeni kural profili
          </Button>
        }
      />

      <BilgiSeridi>
        Tüm tutar ve eşikler <b>tarihli</b> tutulacak şekilde planlanmıştır; yıl içinde yemek veya yol tarifesi değiştiğinde geçmiş aylar etkilenmez. Multinet (yemek ve yol) bordroya yansımaz (tek istisna: Merkez/Depo ayrılışında fazla harcamanın "MULTİNET KESİNTİSİ" olarak onayla bordroya yazılması) ve istisna kontrolü yoktur; muhasebe tüm tutarları istisna olarak bildirir.
      </BilgiSeridi>

      <OrnekTablo
        basliklar={[
          { ad: "Görev / Birim Profili" },
          { ad: "Multinet / Yemek" },
          { ad: "Yol / Yakıt" },
          { ad: "TSS / ÖSS" },
          { ad: "Giyim / Çek" },
          { ad: "Şirket Aracı" },
          { ad: "GSM Limiti" },
        ]}
      >
        {PROFIL_MATRISI.map((p) => (
          <tr key={p.profil} className="hover:bg-accent/40">
            <td className="px-3 py-2.5 font-medium">{p.profil}</td>
            <td className="px-3 py-2.5">
              <DurumRozeti ton={p.multinet === "AÇIK" ? "uyari" : "yesil"}>{p.multinet}</DurumRozeti>
            </td>
            <td className="px-3 py-2.5">{p.yol}</td>
            <td className="px-3 py-2.5">{p.tss}</td>
            <td className="px-3 py-2.5">{p.giyim}</td>
            <td className="px-3 py-2.5 text-muted-foreground">{p.arac}</td>
            <td className="px-3 py-2.5 text-muted-foreground">{p.gsm}</td>
          </tr>
        ))}
      </OrnekTablo>

      <div className="grid gap-3 md:grid-cols-3">
        <Card className="py-4">
          <CardHeader className="px-4 pb-2">
            <CardTitle className="text-sm">Multinet Tarifesi</CardTitle>
            <CardDescription className="text-xs">Tarihli; yemek ve yol ayrı kalemler</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 px-4 text-xs">
            <div className="flex justify-between"><span>Mağaza yemek</span><b className="tabular">423,00 ₺ × fiili gün</b></div>
            <div className="flex justify-between"><span>Merkez / Depo yemek</span><b className="tabular">Net 10.000,00 ₺</b></div>
            <div className="flex justify-between"><span>Yol (İstanbul)</span><b className="tabular">139 ₺ / gün, üst 3.628 ₺</b></div>
            <div className="flex justify-between"><span>Yol (Ankara, İzmir)</span><b className="tabular">35 ₺ / gün, üst 900 ₺</b></div>
            <div className="flex justify-between"><span>Yol (Bursa)</span><b className="tabular">39 ₺ / gün, üst 1.000 ₺</b></div>
          </CardContent>
        </Card>

        <Card className="py-4">
          <CardHeader className="px-4 pb-2">
            <CardTitle className="text-sm">Yükleme Kuralları</CardTitle>
            <CardDescription className="text-xs">Multinet planlaması, bölüm 10–12</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 px-4 text-xs">
            <div className="flex justify-between"><span>Esas</span><b>Puantaj, SGK'lı firma</b></div>
            <div className="flex justify-between"><span>Ödeme dönemi</span><b>Seçilen puantaj ayı</b></div>
            <div className="flex justify-between"><span>Ödeme onayı</span><b>Puantaj ayı bittikten sonra</b></div>
            <div className="flex justify-between"><span>Merkez/Depo hak ediş</span><b>Takvim günü</b></div>
            <div className="flex justify-between"><span>Bordro / istisna kontrolü</span><DurumRozeti ton="notr">Yok</DurumRozeti></div>
            <div className="flex justify-between"><span>Kart no / yemekhane</span><DurumRozeti ton="notr">Yok (ilk sürüm)</DurumRozeti></div>
          </CardContent>
        </Card>

        <Card className="py-4">
          <CardHeader className="px-4 pb-2">
            <CardTitle className="text-sm">Otomatik İşlem Tetikleyicileri</CardTitle>
            <CardDescription className="text-xs">Personel hareketine bağlı uyarılar</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 px-4 text-xs">
            <div className="flex justify-between"><span>İşe giriş</span><DurumRozeti ton="bilgi">Yükleme listesine girer</DurumRozeti></div>
            <div className="flex justify-between"><span>6. ay kıdem</span><DurumRozeti ton="yesil">TSS zeyil uyarısı</DurumRozeti></div>
            <div className="flex justify-between"><span>İşten çıkış (Merkez/Depo)</span><DurumRozeti ton="tehlike">Ayrılış uzlaştırma önerisi</DurumRozeti></div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

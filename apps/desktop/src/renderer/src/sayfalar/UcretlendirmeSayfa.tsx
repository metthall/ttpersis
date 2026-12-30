/**
 * Ücretlendirme. "Zam ve Sıkışma" ile "Ücret Kararları" gerçek veriye bağlıdır (`ucret:*` kanalları); karar onaylanmadan ücret değişmez.
 * Skala, Kişi Ücret Çizelgesi ve Maliyet Etkisi sekmeleri hâlâ tasarım örneğidir (uydurma veri, işlevsiz düğmeler).
 * AÇIK: ay ortası zam, geriye dönük fark, yuvarlama tercihi, skala yapısı.
 */
import { useState } from "react";
import { FileClock, Layers, TrendingUp } from "lucide-react";
import type { UcretKarari } from "@bordro/db/ucret-zam";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCalisma } from "../calisma";
import { KararlarSekmesi } from "./ucret/KararlarSekmesi";
import { ZamSekmesi } from "./ucret/ZamSekmesi";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./yanhaklar/YanHaklarOrtak";
import { SKALA, CIZELGE, MALIYET } from "./yanhaklar/ornekVeri";

const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function UcretlendirmeSayfa() {
  const { firmaSec } = useCalisma();
  const [sekme, setSekme] = useState("zam");
  /** Açık taslak; `no` değişince önizleme sekmesi baştan kurulur. */
  const [acik, setAcik] = useState<{ no: number; taslak: UcretKarari | null }>({ no: 0, taslak: null });
  const ac = (taslak: UcretKarari | null) => setAcik((a) => ({ no: a.no + 1, taslak }));
  const dugme = (e: string) => () => onizlemeUyarisi(e);

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-6">
      <SayfaBaslik
        ikon={TrendingUp}
        baslik="Ücretlendirme"
        aciklama="Toplu zam, asgari ücret uyumu ve ücret sıkışması. Karar onaylanmadan ücret ve bordro değişmez."
        donem={acik.taslak ? `Taslak: ${acik.taslak.ad}` : "Yeni karar"}
        onizleme={false}
      />

      <Tabs value={sekme} onValueChange={setSekme} className="flex flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="zam">Zam ve Sıkışma</TabsTrigger>
          <TabsTrigger value="kararlar">Ücret Kararları</TabsTrigger>
          <TabsTrigger value="skala">Skala (örnek)</TabsTrigger>
          <TabsTrigger value="cizelge">Kişi Ücret Çizelgesi (örnek)</TabsTrigger>
          <TabsTrigger value="maliyet">Maliyet Etkisi (örnek)</TabsTrigger>
        </TabsList>

        {/* forceMount: Kararlar sekmesine bakıp dönünce girilenler kaybolmaz */}
        <TabsContent value="zam" forceMount className="flex flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <ZamSekmesi key={acik.no} taslak={acik.taslak} kaydedildi={() => { ac(null); setSekme("kararlar"); }} yeniKarar={() => ac(null)} />
        </TabsContent>

        <TabsContent value="kararlar" className="flex flex-1 flex-col gap-3">
          <KararlarSekmesi duzenle={(k) => { firmaSec(k.girdi.kapsam.firmaId); ac(k); setSekme("zam"); }} />
        </TabsContent>

        <TabsContent value="skala" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <FiltreCubugu>
            <Layers className="size-3.5 text-primary" />
            <span className="font-medium">Skala:</span> Örnek Firma A.Ş. 2026
            <DurumRozeti ton="bilgi">01.01.2026 – 31.12.2026</DurumRozeti>
            <div className="flex-1" />
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={dugme("Yeni sürüm")}>Yeni sürüm</Button>
          </FiltreCubugu>
          <BilgiSeridi>Skala ilk sürümde isteğe bağlıdır; grup × kademe yapısı (mağaza, merkez, depo) AÇIK. Tutarlar uydurmadır.</BilgiSeridi>
          <OrnekTablo
            baslik="Grup × Kademe (aylık, ₺)"
            basliklar={[{ ad: "Grup" }, { ad: "Kademe 1", sag: true }, { ad: "Kademe 2", sag: true }, { ad: "Kademe 3", sag: true }, { ad: "Kademe 4", sag: true }]}
          >
            {SKALA.map((s) => (
              <tr key={s.grup} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{s.grup}</td>
                {s.k.map((v, i) => <td key={i} className="px-3 py-2 text-right tabular">{tl(v)}</td>)}
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="cizelge" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <FiltreCubugu>
            <FileClock className="size-3.5 text-primary" />
            <span className="font-medium">Personel A</span>
            <DurumRozeti>Net · Aylık</DurumRozeti>
            <DurumRozeti ton="yesil">Güncel ücret: {tl(3_000_000)} ₺</DurumRozeti>
          </FiltreCubugu>
          <div className="space-y-2">
            {CIZELGE.map((c) => (
              <div key={c.bas} className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
                <div className="w-44 text-xs tabular text-muted-foreground">{c.bas} → {c.bit}</div>
                <div className="w-32 text-right font-semibold tabular">{tl(c.ucret)} ₺</div>
                <DurumRozeti ton={c.ton}>{c.kaynak}</DurumRozeti>
              </div>
            ))}
          </div>
          <BilgiSeridi>Kilitli aylar bu çizelgeden yeniden hesaplanmaz. Tutarlar uydurmadır; gerçek ücret geçmişi personel kartının Geçmiş bölümündedir.</BilgiSeridi>
        </TabsContent>

        <TabsContent value="maliyet" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>Bu sekme tasarım örneğidir, tutarlar uydurmadır. İşveren maliyeti yürürlük yılının parametreleri girilince motorla hesaplanacak.</BilgiSeridi>
          <OrnekTablo
            baslik="Zam Maliyet Etkisi (örnek)"
            basliklar={[{ ad: "Birim" }, { ad: "Kişi", sag: true }, { ad: "Aylık (₺)", sag: true }, { ad: "Yıllık (₺)", sag: true }]}
            altBilgi={<span>Toplam yıllık: <b className="tabular text-foreground">{tl(MALIYET.reduce((a, m) => a + m.yillik, 0))} ₺</b></span>}
          >
            {MALIYET.map((m) => (
              <tr key={m.birim} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{m.birim}</td>
                <td className="px-3 py-2 text-right tabular">{m.kisi}</td>
                <td className="px-3 py-2 text-right tabular">{tl(m.aylik)}</td>
                <td className="px-3 py-2 text-right tabular">{tl(m.yillik)}</td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>
      </Tabs>
    </div>
  );
}

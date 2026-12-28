/**
 * Ücretlendirme (ücret yönetimi) tasarım önizlemesi. Yalnız görüntü: veritabanı/IPC bağlantısı yok, düğmeler işlevsiz.
 * Kaynak: Ücretlendirme modülü planlama taslağı, bölüm 7 (Ekranlar). Veriler uydurmadır (Personel A, Örnek Firma A.Ş.).
 * AÇIK: kapsam teyidi, ay ortası zam, geriye dönük fark, yuvarlama, skala yapısı (taslak bölüm 9).
 */
import { useState } from "react";
import { ArrowRight, Check, FileClock, Layers, Plus, Scale, TrendingUp, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart, OrnekTablo, SayfaBaslik, onizlemeUyarisi } from "./yanhaklar/YanHaklarOrtak";
import { KARARLAR, ZAM, ORAN, SKALA, CIZELGE, ASGARI, UYUM, MALIYET, UCRET_KPI } from "./yanhaklar/ornekVeri";

const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });


const yeniUcret = (e: number) => Math.round(e * (1 + ORAN));





export default function UcretlendirmeSayfa() {
  const [oran, setOran] = useState("20");
  const [adim, setAdim] = useState(2);
  const adimlar = ["Kapsam", "Yöntem", "Önizleme", "Onay"];
  const dugme = (e: string) => () => onizlemeUyarisi(e);

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <SayfaBaslik
        ikon={TrendingUp}
        baslik="Ücretlendirme"
        aciklama="Tarihli ücret kararı, tek kişi ve toplu zam, isteğe bağlı skala, onay. Öneri üretir; onaylanmadan ücret ve bordro değişmez."
        donem="Aralık 2026"
        aksiyonlar={
          <Button size="sm" onClick={dugme("Yeni ücret kararı")}><Plus className="size-3.5" /> Yeni ücret kararı</Button>
        }
      />

      <Tabs defaultValue="kararlar" className="flex min-h-0 flex-1 flex-col gap-3">
        <TabsList className="w-fit">
          <TabsTrigger value="kararlar">Ücret Kararları</TabsTrigger>
          <TabsTrigger value="zam">Toplu Zam Sihirbazı</TabsTrigger>
          <TabsTrigger value="skala">Skala</TabsTrigger>
          <TabsTrigger value="cizelge">Kişi Ücret Çizelgesi</TabsTrigger>
          <TabsTrigger value="asgari">Asgari Ücret Uyumu</TabsTrigger>
          <TabsTrigger value="maliyet">Maliyet Etkisi</TabsTrigger>
        </TabsList>

        <TabsContent value="kararlar" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{UCRET_KPI.map((k) => <KpiKart key={k.etiket} {...k} />)}</div>
          <FiltreCubugu>
            <span className="font-medium text-muted-foreground">Durum:</span>
            {["Tümü", "Taslak", "Öneri", "Onaylı", "Uygulandı", "İptal"].map((d, i) => (
              <button key={d} type="button" onClick={dugme(`Süzgeç: ${d}`)} className={cn("rounded-md border px-2 py-0.5", i === 0 && "border-primary bg-primary/10 text-primary")}>{d}</button>
            ))}
          </FiltreCubugu>
          <OrnekTablo
            baslik="Ücret Kararları"
            basliklar={[{ ad: "Karar" }, { ad: "Kapsam" }, { ad: "Yöntem" }, { ad: "Yürürlük" }, { ad: "Kişi", sag: true }, { ad: "Durum" }, { ad: "" }]}
            altBilgi={<span>Örnek veriler uydurmadır</span>}
          >
            {KARARLAR.map((k) => (
              <tr key={k.ad} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{k.ad}</td>
                <td className="px-3 py-2 text-muted-foreground">{k.kapsam}</td>
                <td className="px-3 py-2">{k.yontem}</td>
                <td className="px-3 py-2 tabular">{k.yururluk}</td>
                <td className="px-3 py-2 text-right tabular">{k.kisi}</td>
                <td className="px-3 py-2"><DurumRozeti ton={k.ton}>{k.durum}</DurumRozeti></td>
                <td className="px-3 py-2 text-right"><Button size="sm" variant="outline" className="h-6 text-xs" onClick={dugme("Karar ayrıntısı")}>Aç</Button></td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="zam" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <FiltreCubugu>
            {adimlar.map((a, i) => (
              <button key={a} type="button" onClick={() => setAdim(i + 1)} className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", adim === i + 1 && "border-primary bg-primary/10 text-primary")}>
                <span className="font-semibold">{i + 1}</span> {a}
              </button>
            ))}
            <div className="flex-1" />
            <span className="text-muted-foreground">Yöntem:</span>
            <select className="h-7 rounded-md border bg-background px-2 text-xs" defaultValue="yuzde" onChange={dugme("Yöntem seçimi")}>
              <option value="yuzde">Yüzde zam</option>
              <option value="sabit">Sabit tutar zam</option>
              <option value="hedef">Hedef ücret</option>
              <option value="skala">Skala kademesine taşı</option>
              <option value="asgari">Asgari ücret uyumu</option>
            </select>
            <span className="text-muted-foreground">Oran %</span>
            <Input className="h-7 w-16 text-right text-xs tabular" value={oran} onChange={(e) => setOran(e.target.value)} />
            <span className="text-muted-foreground">Yürürlük</span>
            <Input className="h-7 w-28 text-xs" defaultValue="01.02.2027" />
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={dugme("Öneri üret")}><Wand2 className="size-3.5" /> Öneri üret</Button>
          </FiltreCubugu>
          <BilgiSeridi>
            Net ücretli personelde zam net tutar üzerindendir; brüte çözüm motorda yapılır. Yuvarlama kuralı (kuruş / tam TL) AÇIK. Kilitli aya dokunulmaz; geriye dönük fark yalnız ek ödeme önerisi olarak gelir.
          </BilgiSeridi>
          <OrnekTablo
            baslik="Öneri Listesi (%20 zam örneği)"
            basliklar={[{ ad: "Personel" }, { ad: "Grup" }, { ad: "Ücret şekli" }, { ad: "Eski (₺)", sag: true }, { ad: "" }, { ad: "Yeni (₺)", sag: true }, { ad: "Fark (₺)", sag: true }, { ad: "Uyarı" }]}
            altBilgi={
              <>
                <span>{ZAM.length} kişi</span>
                <span>Toplam fark: <b className="tabular text-foreground">{tl(ZAM.reduce((a, z) => a + yeniUcret(z.eski) - z.eski, 0))} ₺</b></span>
              </>
            }
          >
            {ZAM.map((z) => (
              <tr key={z.ad} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{z.ad}</td>
                <td className="px-3 py-2 text-muted-foreground">{z.grup}</td>
                <td className="px-3 py-2">{z.sekli}</td>
                <td className="px-3 py-2 text-right tabular">{tl(z.eski)}</td>
                <td className="px-1 text-muted-foreground"><ArrowRight className="size-3" /></td>
                <td className="px-3 py-2 text-right tabular font-semibold">{tl(yeniUcret(z.eski))}</td>
                <td className="px-3 py-2 text-right tabular text-emerald-700 dark:text-emerald-400">+{tl(yeniUcret(z.eski) - z.eski)}</td>
                <td className="px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">{z.uyari}</td>
              </tr>
            ))}
          </OrnekTablo>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={dugme("Taslak kaydet")}>Taslak kaydet</Button>
            <Button size="sm" onClick={dugme("Onayla ve uygula")}><Check className="size-3.5" /> Onayla</Button>
          </div>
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
          <BilgiSeridi>Kilitli aylar bu çizelgeden yeniden hesaplanmaz. Kişi kartındaki ücret şeridi bu tasarıma bağlanacak.</BilgiSeridi>
        </TabsContent>

        <TabsContent value="asgari" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <FiltreCubugu>
            <Scale className="size-3.5 text-primary" />
            <span className="font-medium">Asgari brüt ücret:</span> {tl(ASGARI)} ₺ (2026 parametresi; Ocak 2027 açıklanınca güncellenir)
            <div className="flex-1" />
            <Button size="sm" className="h-7 text-xs" onClick={dugme("Uyum kararı oluştur")}>Uyum kararı oluştur</Button>
          </FiltreCubugu>
          <OrnekTablo
            baslik="Asgari Ücretin Altında / ASGARİ Tipi"
            basliklar={[{ ad: "Personel" }, { ad: "Firma" }, { ad: "Ücret tipi" }, { ad: "Mevcut (₺)", sag: true }, { ad: "Asgari (₺)", sag: true }, { ad: "Fark (₺)", sag: true }]}
          >
            {UYUM.map((u) => (
              <tr key={u.ad} className="hover:bg-accent/40">
                <td className="px-3 py-2 font-medium">{u.ad}</td>
                <td className="px-3 py-2 text-muted-foreground">{u.firma}</td>
                <td className="px-3 py-2"><DurumRozeti ton={u.tipi === "ASGARİ" ? "bilgi" : "tehlike"}>{u.tipi}</DurumRozeti></td>
                <td className="px-3 py-2 text-right tabular">{tl(u.mevcut)}</td>
                <td className="px-3 py-2 text-right tabular">{tl(ASGARI)}</td>
                <td className="px-3 py-2 text-right tabular text-red-700 dark:text-red-400">+{tl(ASGARI - u.mevcut)}</td>
              </tr>
            ))}
          </OrnekTablo>
        </TabsContent>

        <TabsContent value="maliyet" className="flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden">
          <BilgiSeridi>Maliyet etkisi öneridir; hesabı motor yapar. Şube ve lokasyon bazlı döküm sonraki sürümde.</BilgiSeridi>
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

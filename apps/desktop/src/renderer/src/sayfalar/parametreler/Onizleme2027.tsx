/**
 * SGK & Yasal Parametreler > 2027 önizlemesi (YALNIZ GÖRÜNTÜ).
 * Buradaki değerler hesap motoruna, veritabanına veya bordroya YAZILMAZ; motor parametreleri
 * `python/bordro/parametreler.py` ve `packages/motor/src/parametreler.ts` içindedir. Resmî kaynak
 * yayımlanınca 2027 seti oradan (önce Python, sonra TS, eşitlik testi) eklenir ve bu kart kaldırılır.
 * Kaynaklar: haber/mali müşavir siteleri (Resmî Gazete'den doğrulanmadı) — her satırda durum yazar.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hataMesaji, tl } from "@/lib/bicim";

type Durum = "açıklandı" | "türetildi" | "AÇIK" | "bekleniyor";

interface Satir { ad: string; v2027: string | null; durum: Durum; not: string; mevcut?: (p: Set2026) => string }
interface Set2026 { asgariBrut: string; asgariGvMatrahi: string; sgkTaban: string; sgkTavan: string }

const KAYNAK = "https://www.alomaliye.com/2026/12/22/2027-yili-asgari-ucreti-aciklandi/";

const SATIRLAR: Satir[] = [
  { ad: "Aylık brüt asgari ücret", v2027: "42966.00", durum: "açıklandı", not: "22.12.2026 açıklaması", mevcut: (p) => p.asgariBrut },
  { ad: "Net asgari ücret (= asgari GV matrahı)", v2027: "36521.10", durum: "açıklandı", not: "Brüt − işçi SGK − işsizlik; motordaki 'asgari GV matrahı' alanıyla aynı hesap", mevcut: (p) => p.asgariGvMatrahi },
  { ad: "SGK taban (aylık)", v2027: "42966.00", durum: "türetildi", not: "Taban = brüt asgari ücret", mevcut: (p) => p.sgkTaban },
  { ad: "SGK tavan (aylık, 9 kat)", v2027: "386694.00", durum: "türetildi", not: "42.966 × 9; SGK genelgesiyle doğrulanmalı", mevcut: (p) => p.sgkTavan },
  { ad: "Günlük brüt asgari ücret", v2027: "1432.20", durum: "türetildi", not: "Brüt ÷ 30" },
  { ad: "İşçi SGK primi (%14)", v2027: "6015.24", durum: "türetildi", not: "Asgari ücret üzerinden" },
  { ad: "İşsizlik primi işçi (%1)", v2027: "429.66", durum: "türetildi", not: "Asgari ücret üzerinden" },
  { ad: "Asgari ücret desteği (aylık)", v2027: "2270.00", durum: "AÇIK", not: "Tek kaynakta geçiyor; SGK genelgesi yok" },
  { ad: "Gelir vergisi dilimleri", v2027: null, durum: "bekleniyor", not: "Yeniden değerleme sonrası GV Genel Tebliği (genelde 31 Aralık)" },
  { ad: "Kıdem tazminatı tavanı", v2027: null, durum: "bekleniyor", not: "Ocak 2027 Hazine ve Maliye Bakanlığı genelgesi" },
  { ad: "Yemek / yol / çocuk / aile istisna tutarları", v2027: null, durum: "bekleniyor", not: "SGK genelgesi ve memur katsayısı" },
  { ad: "Engelli vergi indirimi", v2027: null, durum: "bekleniyor", not: "Tebliğ ile birlikte" },
];

const ROZET: Record<Durum, "default" | "secondary" | "outline" | "destructive"> = {
  açıklandı: "default", türetildi: "secondary", AÇIK: "destructive", bekleniyor: "outline",
};

export function Onizleme2027() {
  const [mevcut, setMevcut] = useState<Set2026 | null>(null);
  useEffect(() => {
    void window.api["motor:parametreler"]().then((v) => setMevcut(v.setler.at(-1) ?? null), (e) => toast.error(hataMesaji(e)));
  }, []);

  return (
    <Card className="gap-2 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-base">
          2027 önizlemesi <Badge variant="outline">yalnız görüntü</Badge>
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Bu değerler motora, bordroya ve veritabanına yazılmaz; hesaplar 2026 setiyle devam eder. Resmî kaynaklar yayımlanınca 2027 seti motora tek seferde eklenir.
          Kaynak: <a className="underline" href={KAYNAK} target="_blank" rel="noreferrer">Alomaliye, 22.12.2026</a> (Resmî Gazete'den doğrulanmadı).
        </p>
      </CardHeader>
      <CardContent className="px-4 text-sm">
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3">Parametre</th><th className="pr-3 text-right">Motorda (güncel)</th>
              <th className="pr-3 text-right">2027 önizleme</th><th className="pr-3">Durum</th><th>Not</th>
            </tr>
          </thead>
          <tbody>
            {SATIRLAR.map((s) => (
              <tr key={s.ad} className="border-t">
                <td className="py-1 pr-3">{s.ad}</td>
                <td className="tabular pr-3 text-right text-muted-foreground">{mevcut && s.mevcut ? tl(s.mevcut(mevcut)) : "—"}</td>
                <td className="tabular pr-3 text-right">{s.v2027 ? tl(s.v2027) : "—"}</td>
                <td className="pr-3"><Badge variant={ROZET[s.durum]}>{s.durum}</Badge></td>
                <td className="text-xs text-muted-foreground">{s.not}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

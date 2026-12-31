/**
 * Sol menü uyarı rozetleri: ekranın bekleyen işi/uyarısı varsa menü maddesinde sayılı balon görünür (ör. Norm Kadro).
 * Yeni uyarı: `kaynaklar` içine bir sayı üretip `sonuc`a modül kimliğiyle eklemek yeter.
 */
import { useEffect, useState } from "react";
import { useCalisma } from "../calisma";
import { islemIzni } from "./alan-izin";
import { useKadroOnerileri } from "@/components/KadroOneri";
import { useVeriTazele } from "@/lib/tazele";

export interface MenuRozeti { adet: number; ipucu: string }

/** Otomasyon onay kutusu ve hatalı çalışma sayısı (ana üst çubuk ve Persis AI sol menüsünde paylaşılır). */
export function useOtomasyonRozeti(): MenuRozeti | null {
  const [surum, setSurum] = useState(0);
  useVeriTazele(() => setSurum((n) => n + 1));
  const [otomasyon, setOtomasyon] = useState({ bekliyor: 0, hatali: 0 });
  // Akışlar kendiliğinden çalışır; onay bekleyen iş, başka ekrandayken de bir dakikada bir bakılır.
  useEffect(() => {
    if (!islemIzni("otomasyon.oku")) { setOtomasyon({ bekliyor: 0, hatali: 0 }); return; }
    const bak = () => { if (!document.hidden) void window.api["otomasyon:acikSayisi"]().then(setOtomasyon, () => undefined); };
    bak();
    const t = setInterval(bak, 60_000);
    return () => clearInterval(t);
  }, [surum]);
  const adet = otomasyon.bekliyor + otomasyon.hatali;
  if (!adet) return null;
  return { adet, ipucu: [otomasyon.bekliyor && `${otomasyon.bekliyor} iş onay bekliyor`, otomasyon.hatali && `${otomasyon.hatali} çalışma hatalı`].filter(Boolean).join(", ") };
}

export function useMenuRozetleri(): Record<string, MenuRozeti> {
  const { firma } = useCalisma();
  const [kadro] = useKadroOnerileri();
  const [ibanEksik, setIbanEksik] = useState(0);
  const [surum, setSurum] = useState(0);
  useVeriTazele(() => setSurum((n) => n + 1));
  const otomasyonRozet = useOtomasyonRozeti();
  const firmaId = firma?.id;
  useEffect(() => {
    if (!firmaId) { setIbanEksik(0); return; }
    const t = new Date();
    let gecerli = true;
    window.api["ozet:ana"](t.getFullYear(), t.getMonth() + 1).then(
      (o) => { if (gecerli) setIbanEksik(o.firmalar.find((f) => f.firmaId === firmaId)?.ibanEksik ?? 0); },
      () => { if (gecerli) setIbanEksik(0); },
    );
    return () => { gecerli = false; };
  }, [firmaId, surum]);

  const sonuc: Record<string, MenuRozeti> = {};
  if (kadro.length) sonuc.normKadro = { adet: kadro.length, ipucu: `${kadro.length} kadro lokasyonu değişikliği onay bekliyor` };
  if (ibanEksik) sonuc.personel = { adet: ibanEksik, ipucu: `${ibanEksik} kartta IBAN eksik` };
  if (otomasyonRozet) sonuc.otomasyon = otomasyonRozet;
  return sonuc;
}

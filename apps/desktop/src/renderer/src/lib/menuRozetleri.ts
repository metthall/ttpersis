/**
 * Sol menü uyarı rozetleri: ekranın bekleyen işi/uyarısı varsa menü maddesinde sayılı balon görünür (ör. Norm Kadro).
 * Yeni uyarı: `kaynaklar` içine bir sayı üretip `sonuc`a modül kimliğiyle eklemek yeter.
 */
import { useEffect, useState } from "react";
import { useCalisma } from "../calisma";
import { useKadroOnerileri } from "@/components/KadroOneri";
import { useVeriTazele } from "@/lib/tazele";

export interface MenuRozeti { adet: number; ipucu: string }

export function useMenuRozetleri(): Record<string, MenuRozeti> {
  const { firma } = useCalisma();
  const [kadro] = useKadroOnerileri();
  const [ibanEksik, setIbanEksik] = useState(0);
  const [surum, setSurum] = useState(0);
  useVeriTazele(() => setSurum((n) => n + 1));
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
  return sonuc;
}

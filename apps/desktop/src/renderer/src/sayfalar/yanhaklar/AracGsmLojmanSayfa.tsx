/** Yan Haklar > Araç, GSM & Lojman: varlıklar, zimmet, gider, kira desteği. */
import { Car } from "lucide-react";
import { YanHakEkrani } from "./YanHakEkrani";
import { ARAC_GSM } from "./yanHakGorunum";

export default function AracGsmLojmanSayfa() {
  return <YanHakEkrani ekran={ARAC_GSM} ikon={Car} />;
}

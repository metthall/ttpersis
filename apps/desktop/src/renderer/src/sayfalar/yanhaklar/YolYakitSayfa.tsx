/** Yan Haklar > Yol & Yakıt: yol desteği, yakıt harcaması ve limitler. */
import { Fuel } from "lucide-react";
import { YanHakEkrani } from "./YanHakEkrani";
import { YOL_YAKIT } from "./yanHakGorunum";

export default function YolYakitSayfa() {
  return <YanHakEkrani ekran={YOL_YAKIT} ikon={Fuel} />;
}

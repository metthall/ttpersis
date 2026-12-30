/** Yan Haklar > Hak Kuralları: kim hangi hakkı alır, kimde eksik. */
import { SlidersHorizontal } from "lucide-react";
import { YanHakEkrani } from "./YanHakEkrani";
import { KURALLAR } from "./yanHakGorunum";

export default function YanHakKurallarSayfa() {
  return <YanHakEkrani ekran={KURALLAR} ikon={SlidersHorizontal} />;
}

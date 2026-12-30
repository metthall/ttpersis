/** Yan Haklar > Maliyet & Mutabakat: maliyete aktarım, bordro önerisi, ayrılanda açık kalanlar. */
import { PieChart } from "lucide-react";
import { YanHakEkrani } from "./YanHakEkrani";
import { OZET } from "./yanHakGorunum";

export default function YanHakOzetSayfa() {
  return <YanHakEkrani ekran={OZET} ikon={PieChart} />;
}

/** Yan Haklar > Özel Sağlık / TSS: katılımcılar, zeyiller, maliyet dağıtımı. */
import { HeartPulse } from "lucide-react";
import { YanHakEkrani } from "./YanHakEkrani";
import { SAGLIK } from "./yanHakGorunum";

export default function SaglikSayfa() {
  return <YanHakEkrani ekran={SAGLIK} ikon={HeartPulse} />;
}

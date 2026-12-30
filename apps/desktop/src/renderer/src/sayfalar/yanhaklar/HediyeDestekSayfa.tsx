/** Yan Haklar > Hediye & Destekler: hediye, giyim ve özel gün destekleri, teslim takibi. */
import { Gift } from "lucide-react";
import { YanHakEkrani } from "./YanHakEkrani";
import { HEDIYE } from "./yanHakGorunum";

export default function HediyeDestekSayfa() {
  return <YanHakEkrani ekran={HEDIYE} ikon={Gift} />;
}

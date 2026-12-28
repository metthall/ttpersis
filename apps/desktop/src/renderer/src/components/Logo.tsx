import simgeAcik from "@/assets/logo/tt-persis-simge-acik.svg";
import simgeKoyu from "@/assets/logo/tt-persis-simge-koyu.svg";
import yatayAcik from "@/assets/logo/tt-persis-yatay-acik.svg";
import yatayKoyu from "@/assets/logo/tt-persis-yatay-koyu.svg";
import { cn } from "@/lib/utils";

/** TT Persis logosu; tema eşlemeli (açık temada açık, koyu temada koyu sürüm). */
export function Logo({ tur = "simge", className }: { tur?: "simge" | "yatay"; className?: string }) {
  const [acik, koyu] = tur === "simge" ? [simgeAcik, simgeKoyu] : [yatayAcik, yatayKoyu];
  return (
    <>
      <img src={acik} alt="TT Persis" className={cn("block dark:hidden", className)} draggable={false} />
      <img src={koyu} alt="" aria-hidden className={cn("hidden dark:block", className)} draggable={false} />
    </>
  );
}

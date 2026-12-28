/**
 * "Tüm firmalar" listelerinde ortak bağlam sütunları: Firma, SGK işyeri (şube) ve Kadro lokasyonu.
 * Gösterim seçimi (SGK / Kadro) hangi sütunun öne alınıp sıralamanın hangisine göre yapılacağını belirler.
 */
import type { ColDef } from "ag-grid-community";
import type { Gosterim } from "../calisma";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";

export interface BaglamAlanlari {
  firma_kod?: string | null;
  sube_kod?: string | null;
  lokasyon_ad?: string | null;
}

export function baglamKolonlari<T extends BaglamAlanlari>(tumFirmalar: boolean, gosterim: Gosterim): ColDef<T>[] {
  const firma: ColDef<T> = { field: "firma_kod" as ColDef<T>["field"], headerName: "Firma", width: 84, ...LISTE_SUZGEC };
  const sgk: ColDef<T> = { field: "sube_kod" as ColDef<T>["field"], headerName: "SGK şube", width: 100, ...LISTE_SUZGEC };
  const kadro: ColDef<T> = { field: "lokasyon_ad" as ColDef<T>["field"], headerName: "Kadro lokasyon", width: 150, ...LISTE_SUZGEC };
  const sirali = gosterim === "sgk" ? [sgk, kadro] : [kadro, sgk];
  sirali[0] = { ...sirali[0], sort: "asc", sortIndex: tumFirmalar ? 1 : 0 };
  if (tumFirmalar) firma.sort = "asc", firma.sortIndex = 0;
  return tumFirmalar ? [firma, ...sirali] : sirali;
}

/** Uygulama geneli bağlam: mod (düzenle/görüntüle) ve bilgi. */
import { createContext, useContext } from "react";
import type { UygulamaBilgisi } from "../../shared/api";

export const UygulamaBaglami = createContext<UygulamaBilgisi | null>(null);

export function useUygulama(): UygulamaBilgisi {
  const b = useContext(UygulamaBaglami);
  if (!b) throw new Error("UygulamaBaglami yok");
  return b;
}

/** Etkin modül kimliği (App.tsx sağlar): web'de, modülün YAZMA izni yoksa ekran salt okunur olur. */
export const ModulBaglami = createContext<string>("");
const MODUL_YAZ_IZNI: Record<string, string> = {
  firmalar: "firma.guncelle", kisiler: "kisi.kaydet", personel: "personel.yaz", tanimlar: "parametre.yaz", puantaj: "puantaj.yaz", eksikGun: "puantaj.yaz",
  normKadro: "puantaj.yaz", mesai: "mesai.onayla", pdks: "puantaj.yaz", bordro: "bordro.yaz", izin: "izin.ekle",
  ucretlendirme: "bordro.yaz", kariyer: "kariyer.yaz", hukuk: "hukuk.yaz", finans: "finans.yaz", maasListesi: "finans.yaz", tahakkuk: "muhasebe.yaz", konsolide: "muhasebe.yaz",
  reelMaliyet: "muhasebe.yaz", iceaktar: "personel.yaz", belgeOkuyucu: "belgeoku.yaz", aktarim: "personel.yaz", karsilastirma: "bordro.yaz", parametreler: "parametre.yaz", belge: "parametre.yaz",
  veriModeli: "model.yaz", yhMultinet: "muhasebe.yaz", yhYolYakit: "yanhak.yaz", yhSaglik: "yanhak.yaz", yhHediye: "yanhak.yaz", yhAracGsm: "yanhak.yaz", yhOzet: "yanhak.yaz", yhKurallar: "yanhak.yaz",
};
/** `sorulan`: bağlam dışından (terminal arayüzü kabuğu) sorulan modül; boşsa içinde bulunulan modül. */
export function useSaltOkunur(sorulan?: string): boolean {
  const icinde = useContext(ModulBaglami);
  const modul = sorulan ?? icinde;
  const mod = useUygulama().mod;
  if (mod === "goruntule") return true;
  const izinler = (window as unknown as { __izinler?: string[] }).__izinler;
  const gerek = MODUL_YAZ_IZNI[modul];
  return !!izinler && !!gerek && !izinler.includes(gerek);
}

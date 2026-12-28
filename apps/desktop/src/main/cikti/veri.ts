/** Masaüstü çıktıları için bordro + firma/şube/personel bilgisinin SQLite'tan toplanması (biçimler ortak: @bordro/db/cikti-ortak). */
import { bordroGetir, markaGetir, mesaiKurallari, tanimlar, type Veritabani } from "@bordro/db";
import { AYLAR, antet, izinleriGrupla, type CiktiFirma, type CiktiIzin, type CiktiMesaiOnayi, type CiktiPersonel, type CiktiSube, type CiktiVerisi } from "@bordro/db/cikti-ortak";

export function ciktiVerisi(vt: Veritabani, firmaId: number, yil: number, ay: number): CiktiVerisi {
  const firma = vt.tek<CiktiFirma>("SELECT kod, unvan, vergi_no, vergi_dairesi, adres FROM firma WHERE id = :f", { f: firmaId });
  if (!firma) throw new Error("Firma bulunamadı");
  const donem = bordroGetir(vt, firmaId, yil, ay);
  if (!donem.satirlar.length) throw new Error("Bu ayda bordro satırı yok");
  const subeler = new Map(vt.tum<CiktiSube>("SELECT id, kod, ad, sgk_sicil_no FROM sube WHERE firma_id = :f", { f: firmaId }).map((s) => [s.id, s]));
  const personeller = new Map(vt.tum<CiktiPersonel>(
    "SELECT id, tc_kimlik_no, sgk_sicil_no, ise_giris, isten_cikis, gorev, iban, kanun_no, grup, engelli_derece FROM personel WHERE firma_id = :f", { f: firmaId },
  ).map((p) => [p.id, p]));
  const donemAdi = `${yil}-${String(ay).padStart(2, "0")}`;
  const izinler = izinleriGrupla(vt.tum<CiktiIzin>(
    `SELECT i.personel_id, i.tur, i.baslangic, i.bitis FROM izin i JOIN personel p ON p.id = i.personel_id
      WHERE p.firma_id = :f AND i.baslangic <= :son AND i.bitis >= :bas`, { f: firmaId, bas: `${donemAdi}-01`, son: `${donemAdi}-31` }));
  const mesaiOnaylari = new Map(vt.tum<CiktiMesaiOnayi & { personel_id: number }>(
    `SELECT o.personel_id, o.fazla_dk AS fazlaDk, o.tatil_dk AS tatilDk, o.tutar_kurus AS tutarKurus FROM mesai_onay o
       JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = :f AND o.yil = :y AND o.ay = :a`, { f: firmaId, y: yil, a: ay }).map((o) => [o.personel_id, o]));
  const kural = mesaiKurallari(vt);
  const odemeler = tanimlar<{ ad: string; net_mi: number }>(vt, "odeme_tanimi", firmaId, donemAdi);
  return {
    firma, subeler, personeller, donem, baslik: `${AYLAR[ay - 1]} ${yil}`, antet: antet(markaGetir(vt, firmaId)),
    izinler, mesaiOnaylari, mesaiYuzde: { fazla: kural.fazlaSaatYuzde, tatil: kural.resmiTatilYuzde },
    brutOdemeler: new Set([...odemeler.values()].filter((o) => o.net_mi === 0).map((o) => o.ad)),
  };
}

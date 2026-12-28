/** Ana Sayfa ay özeti: firma bazında puantaj / bordro durumu ve dikkat isteyen sayılar. Yalnız okur. */
import type { AnaOzet, AnaOzetAyrinti, AylikTrendSatiri, FirmaAyOzeti, SubeAyOzeti } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

function son6Ay(yil: number, ay: number): Array<{ yil: number; ay: number }> {
  const sonuc: Array<{ yil: number; ay: number }> = [];
  for (let i = 5; i >= 0; i--) {
    const t = yil * 12 + ay - 1 - i;
    sonuc.push({ yil: Math.floor(t / 12), ay: (t % 12) + 1 });
  }
  return sonuc;
}

export function anaOzet(vt: Veritabani, yil: number, ay: number): AnaOzet {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  // Tarihler "YYYY-MM-DD" metni: ay sonu için 31 üst sınır olarak yeterli
  const p = { bas: `${donem}-01`, son: `${donem}-31` };
  const ayda = `p.firma_id = f.id AND ((p.ise_giris <= :son AND (p.isten_cikis IS NULL OR p.isten_cikis >= :bas))
    OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= :son AND g.isten_cikis >= :bas))`;
  const satirlar = vt.tum<Omit<FirmaAyOzeti, "durum"> & { donemSayisi: number; kilitliDonem: number }>(
    `SELECT f.id firmaId, f.kod, f.unvan,
       (SELECT count(*) FROM sube s WHERE s.firma_id = f.id) sube,
       (SELECT count(*) FROM personel p WHERE ${ayda}) kisi,
       (SELECT count(DISTINCT b.personel_id) FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = f.id AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1) kayitli,
       (SELECT count(*) FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = f.id AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1) donemSayisi,
       (SELECT count(*) FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
         WHERE s.firma_id = f.id AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1 AND d.durum = 'KİLİTLİ') kilitliDonem,
       (SELECT count(*) FROM personel p WHERE p.firma_id = f.id AND p.ise_giris BETWEEN :bas AND :son) giris,
       (SELECT count(*) FROM personel p WHERE p.firma_id = f.id AND p.isten_cikis BETWEEN :bas AND :son) cikis,
       (SELECT count(*) FROM personel p WHERE p.firma_id = f.id AND p.isten_cikis IS NULL AND ifnull(p.iban, '') = '') ibanEksik,
       (SELECT count(*) FROM izin i JOIN personel p ON p.id = i.personel_id WHERE p.firma_id = f.id AND i.baslangic <= :son AND i.bitis >= :bas) izin,
       (SELECT count(*) FROM avans v JOIN personel p ON p.id = v.personel_id WHERE p.firma_id = f.id AND v.kesinti_donemi = :donem) avans
     FROM firma f ORDER BY f.kod`,
    { ...p, y: yil, a: ay, donem });
  return {
    yil, ay,
    firmalar: satirlar.map(({ donemSayisi, kilitliDonem, ...s }) => ({
      ...s,
      durum: donemSayisi && kilitliDonem === donemSayisi ? "KİLİTLİ" : kilitliDonem ? "KISMİ" : s.kayitli ? "TASLAK" : "BAŞLANMADI",
    })),
  };
}

export function anaOzetAyrinti(vt: Veritabani, yil: number, ay: number, firmaId: number | null = null): AnaOzetAyrinti {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  const bas = `${donem}-01`;
  const son = `${donem}-31`;
  const firmaKosulu = firmaId != null ? "f.id = :fid" : "1=1";
  const pFirmaKosulu = firmaId != null ? "p.firma_id = :fid" : "1=1";

  const maliyetSatir = vt.tek<{ brutToplamKurus: number; netOdenecekKurus: number; kayitSayisi: number }>(
    `SELECT COALESCE(SUM(b.brut_toplam_kurus), 0) brutToplamKurus,
            COALESCE(SUM(b.net_odenecek_kurus), 0) netOdenecekKurus,
            COUNT(*) kayitSayisi
     FROM bordro_satiri b
     JOIN bordro_donemi d ON d.id = b.donem_id
     JOIN sube s ON s.id = d.sube_id
     JOIN firma f ON f.id = s.firma_id
     WHERE ${firmaKosulu} AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1`,
    { fid: firmaId, y: yil, a: ay },
  );

  const trend: AylikTrendSatiri[] = son6Ay(yil, ay).map((t) => {
    const dStr = `${t.yil}-${String(t.ay).padStart(2, "0")}`;
    const tBas = `${dStr}-01`;
    const tSon = `${dStr}-31`;
    const kisiSatir = vt.tek<{ kisi: number }>(
      `SELECT COUNT(*) kisi FROM personel p
       WHERE ${pFirmaKosulu} AND ((p.ise_giris <= :tSon AND (p.isten_cikis IS NULL OR p.isten_cikis >= :tBas))
         OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= :tSon AND g.isten_cikis >= :tBas))`,
      { fid: firmaId, tBas, tSon },
    );
    const tutarSatir = vt.tek<{ brut: number; net: number }>(
      `SELECT COALESCE(SUM(b.brut_toplam_kurus), 0) brut, COALESCE(SUM(b.net_odenecek_kurus), 0) net
       FROM bordro_satiri b
       JOIN bordro_donemi d ON d.id = b.donem_id
       JOIN sube s ON s.id = d.sube_id
       JOIN firma f ON f.id = s.firma_id
       WHERE ${firmaKosulu} AND d.yil = :ty AND d.ay = :ta AND d.puantaj_no = 1`,
      { fid: firmaId, ty: t.yil, ta: t.ay },
    );
    return {
      yil: t.yil,
      ay: t.ay,
      kisi: kisiSatir?.kisi ?? 0,
      brutToplamKurus: tutarSatir?.brut ?? 0,
      netOdenecekKurus: tutarSatir?.net ?? 0,
    };
  });

  const subeler: SubeAyOzeti[] = firmaId != null
    ? vt.tum<Omit<SubeAyOzeti, "durum"> & { donemDurum: string | null }>(
        `SELECT s.id subeId, s.kod, s.ad,
           (SELECT COUNT(*) FROM personel p WHERE p.sube_id = s.id AND ((p.ise_giris <= :son AND (p.isten_cikis IS NULL OR p.isten_cikis >= :bas))
             OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= :son AND g.isten_cikis >= :bas))) kisi,
           (SELECT COUNT(DISTINCT b.personel_id) FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
             WHERE d.sube_id = s.id AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1) kayitli,
           (SELECT d.durum FROM bordro_donemi d WHERE d.sube_id = s.id AND d.yil = :y AND d.ay = :a AND d.puantaj_no = 1 LIMIT 1) donemDurum
         FROM sube s WHERE s.firma_id = :fid ORDER BY s.kod`,
        { fid: firmaId, bas, son, y: yil, a: ay },
      ).map(({ donemDurum, ...s }) => ({
        ...s,
        durum: donemDurum === "KİLİTLİ" ? "KİLİTLİ" : s.kayitli > 0 ? "TASLAK" : "BAŞLANMADI",
      }))
    : [];

  const girisler = vt.tum<{ id: number; adSoyad: string; firmaKisa: string; subeAd: string; tarih: string }>(
    `SELECT p.id, p.ad || ' ' || p.soyad adSoyad, f.kod firmaKisa, COALESCE(s.ad, '') subeAd, p.ise_giris tarih
     FROM personel p
     JOIN firma f ON f.id = p.firma_id
     LEFT JOIN sube s ON s.id = p.sube_id
     WHERE ${pFirmaKosulu} AND p.ise_giris BETWEEN :bas AND :son
     ORDER BY p.ise_giris DESC, p.id DESC LIMIT 10`,
    { fid: firmaId, bas, son },
  );

  const cikislar = vt.tum<{ id: number; adSoyad: string; firmaKisa: string; subeAd: string; tarih: string }>(
    `SELECT p.id, p.ad || ' ' || p.soyad adSoyad, f.kod firmaKisa, COALESCE(s.ad, '') subeAd, p.isten_cikis tarih
     FROM personel p
     JOIN firma f ON f.id = p.firma_id
     LEFT JOIN sube s ON s.id = p.sube_id
     WHERE ${pFirmaKosulu} AND p.isten_cikis BETWEEN :bas AND :son
     ORDER BY p.isten_cikis DESC, p.id DESC LIMIT 10`,
    { fid: firmaId, bas, son },
  );

  const izinler = vt.tum<{ id: number; adSoyad: string; firmaKisa: string; tur: string; baslangic: string; bitis: string; gun: number }>(
    `SELECT i.id, p.ad || ' ' || p.soyad adSoyad, f.kod firmaKisa, i.tur, i.baslangic, i.bitis, i.gun
     FROM izin i
     JOIN personel p ON p.id = i.personel_id
     JOIN firma f ON f.id = p.firma_id
     WHERE ${pFirmaKosulu} AND i.baslangic <= :son AND i.bitis >= :bas
     ORDER BY i.baslangic DESC, i.id DESC LIMIT 10`,
    { fid: firmaId, bas, son },
  );

  return {
    yil,
    ay,
    firmaId,
    maliyet: maliyetSatir ?? { brutToplamKurus: 0, netOdenecekKurus: 0, kayitSayisi: 0 },
    trend,
    subeler,
    hareketler: { girisler, cikislar, izinler },
  };
}

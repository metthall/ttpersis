/**
 * Finans modülü (Faz 10e, şema v25): konsolide ödeme planı, nakit akışı, kısmi/tam ödeme hareketleri
 * ve bordro / çıkış / arabuluculuk / icra kaynaklarından otomatik senkronizasyon.
 */
import { D } from "@bordro/motor";
import { BES_KESINTISI, bordroGetir } from "./bordro.js";
import { DURUM_ETIKETI, TUR_ETIKETI, finansRaporTablosuOzetten, maasListesiRaporTablosuVeriden } from "./finans-rapor.js";
import { arabuluculukBordroDahilKisiler, gunFarki } from "./hukuk.js";
import { HACIZ_KESINTISI, NAFAKA_KESINTISI } from "./icra.js";
import { denetle } from "./kayitlar.js";
import { odemeAyi } from "./odeme.js";
import { kurusa, tlMetni } from "./para.js";
import { cikisSatiri, tazminatOdemeAdi, tazminatSonucu, vergiyeEsasSonuc } from "./bordro-saf.js";
import { CIKISLAR_SQLITE, TAZMINAT_IPTAL_NOTU } from "./tazminat-saf.js";
import { ibanGecerli } from "./rapor.js";
import type {
  BankaOdemeTuru, FinansAyAkisi, FinansFiltre, FinansHareketGirdi, FinansHareketSatiri, FinansKategoriOzeti,
  FinansKaynakTuru, FinansOdemeDurumu, FinansOdemeGirdi, FinansOdemeSatiri, FinansOdemeTuru,
  FinansOzeti, FinansSenkronSonucu, MaasListesiDurumu, MaasListesiFinansBag, MaasListesiGrupOzeti,
  MaasListesiIbanDurumu, MaasListesiSatiri, MaasListesiVerisi, RaporTablosu,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const FINANS_TUR_SIRASI: readonly FinansOdemeTuru[] = [
  "MAAS_1", "MAAS_2", "TAZMINAT", "ARABULUCULUK", "ARABULUCU_UCRET", "ICRA", "BES", "SGK", "MUHTASAR", "DIGER",
];

const TARIH_DESENI = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DONEM_DESENI = /^\d{4}-(0[1-9]|1[0-2])$/;
const iki = (n: number) => String(n).padStart(2, "0");
const simdi = () => new Date().toISOString().slice(0, 23).replace("T", " ");
const istanbulBugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const tlYazi = (kurus: number) => (kurus / 100).toFixed(2);

function tarihGecerliMi(t: string): boolean {
  if (!TARIH_DESENI.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

function ayinSonGunu(yil: number, ay: number): string {
  const son = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  return `${yil}-${iki(ay)}-${iki(son)}`;
}

function sonrakiAyGunu(yil: number, ay: number, gun: number): string {
  const sy = ay === 12 ? yil + 1 : yil;
  const sa = ay === 12 ? 1 : ay + 1;
  const azami = new Date(Date.UTC(sy, sa, 0)).getUTCDate();
  return `${sy}-${iki(sa)}-${iki(Math.min(gun, azami))}`;
}

function sonrakiAySonGunu(yil: number, ay: number): string {
  const sy = ay === 12 ? yil + 1 : yil;
  const sa = ay === 12 ? 1 : ay + 1;
  return ayinSonGunu(sy, sa);
}

function ibanTemizle(iban: string | null | undefined): string | null {
  const s = (iban ?? "").replace(/\s+/g, "").toUpperCase();
  return s || null;
}

interface FinansOdemeHam {
  id: number;
  firma_id: number;
  personel_id: number | null;
  tur: FinansOdemeTuru;
  donem: string | null;
  baslik: string;
  alici: string | null;
  alici_iban: string | null;
  vade_tarihi: string;
  tutar_kurus: number;
  odenen_kurus: number;
  durum: FinansOdemeDurumu;
  odeme_tarihi: string | null;
  banka: string | null;
  dekont_no: string | null;
  kaynak_turu: FinansKaynakTuru;
  kaynak_anahtar: string | null;
  kaynak_id: number | null;
  aciklama: string | null;
}

interface KaynakAdayi {
  firmaId: number;
  personelId: number | null;
  tur: FinansOdemeTuru;
  donem: string | null;
  baslik: string;
  alici: string | null;
  aliciIban: string | null;
  vadeTarihi: string;
  tutarKurus: number;
  kaynakTuru: FinansKaynakTuru;
  kaynakAnahtar: string;
  kaynakId: number | null;
  aciklama: string | null;
  hazirOdemeTarihi?: string | null;
}

function kaynakUpsert(vt: Veritabani, aday: KaynakAdayi, sonuc: FinansSenkronSonucu): void {
  const mevcut = vt.tek<FinansOdemeHam>(
    "SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar = :k",
    { f: aday.firmaId, k: aday.kaynakAnahtar });

  if (!mevcut) {
    const hazirOdendi = !!aday.hazirOdemeTarihi && aday.tutarKurus > 0;
    const durum: FinansOdemeDurumu = hazirOdendi ? "ODENDI" : "PLANLANDI";
    const odenen = hazirOdendi ? aday.tutarKurus : 0;
    const odemeTarihi = hazirOdendi ? aday.hazirOdemeTarihi! : null;
    const { sonId } = vt.calistir(
      `INSERT INTO finans_odeme (
         firma_id, personel_id, tur, donem, baslik, alici, alici_iban, vade_tarihi, tutar_kurus,
         odenen_kurus, durum, odeme_tarihi, kaynak_turu, kaynak_anahtar, kaynak_id, aciklama
       ) VALUES (
         :f, :p, :tur, :donem, :baslik, :alici, :iban, :vade, :tutar,
         :odenen, :durum, :odemeT, :kt, :ka, :kid, :aciklama
       )`,
      {
        f: aday.firmaId, p: aday.personelId, tur: aday.tur, donem: aday.donem,
        baslik: aday.baslik, alici: aday.alici, iban: aday.aliciIban, vade: aday.vadeTarihi,
        tutar: aday.tutarKurus, odenen, durum, odemeT: odemeTarihi,
        kt: aday.kaynakTuru, ka: aday.kaynakAnahtar, kid: aday.kaynakId, aciklama: aday.aciklama,
      });
    if (hazirOdendi) {
      vt.calistir(
        `INSERT INTO finans_hareket (odeme_id, tarih, tutar_kurus, aciklama, kullanici)
         VALUES (:o, :t, :kr, :a, :u)`,
        { o: sonId, t: odemeTarihi, kr: aday.tutarKurus, a: "Hukuk kaydından aktarıldı", u: vt.kullanici });
    }
    denetle(vt, "finans_odeme", sonId, "EKLE", undefined, {
      kaynakAnahtar: aday.kaynakAnahtar, tur: aday.tur, tutarKurus: aday.tutarKurus,
    });
    sonuc.eklenen++;
    return;
  }

  if (mevcut.durum === "IPTAL" && mevcut.aciklama === TAZMINAT_IPTAL_NOTU) mevcut.durum = "PLANLANDI";
  if (mevcut.durum === "IPTAL") {
    sonuc.atlanan++;
    return;
  }
  if (mevcut.durum === "ODENDI") {
    if (mevcut.tutar_kurus !== aday.tutarKurus) {
      sonuc.farkUyarilari.push(
        `${mevcut.baslik}: ödeme tamamlandıktan sonra kaynak tutarı değişti (Plan: ${tlMetni(mevcut.tutar_kurus)} TL, Güncel kaynak: ${tlMetni(aday.tutarKurus)} TL).`,
      );
    }
    sonuc.atlanan++;
    return;
  }

  // Arabuluculuk vadesinde ödeme tarihi Hukuk ekranında işaretlenmişse ve finans'ta henüz hareket yoksa kapat.
  if (aday.hazirOdemeTarihi && mevcut.odenen_kurus === 0 && aday.tutarKurus > 0) {
    vt.calistir(
      `INSERT INTO finans_hareket (odeme_id, tarih, tutar_kurus, aciklama, kullanici)
       VALUES (:o, :t, :kr, :a, :u)`,
      { o: mevcut.id, t: aday.hazirOdemeTarihi, kr: aday.tutarKurus, a: "Hukuk kaydından aktarıldı", u: vt.kullanici });
    vt.calistir(
      `UPDATE finans_odeme SET tutar_kurus = :tutar, odenen_kurus = :tutar, durum = 'ODENDI',
         odeme_tarihi = :ot, baslik = :baslik, vade_tarihi = :vade, alici = :alici, alici_iban = :iban,
         guncelleme = :z WHERE id = :id`,
      {
        id: mevcut.id, tutar: aday.tutarKurus, ot: aday.hazirOdemeTarihi,
        baslik: aday.baslik, vade: aday.vadeTarihi, alici: aday.alici, iban: aday.aliciIban, z: simdi(),
      });
    denetle(vt, "finans_odeme", mevcut.id, "GÜNCELLE", { tutar_kurus: mevcut.tutar_kurus, durum: mevcut.durum }, {
      tutar_kurus: aday.tutarKurus, durum: "ODENDI",
    });
    sonuc.guncellenen++;
    return;
  }

  const degisti =
    mevcut.tutar_kurus !== aday.tutarKurus
    || mevcut.baslik !== aday.baslik
    || mevcut.vade_tarihi !== aday.vadeTarihi
    || (mevcut.alici ?? null) !== (aday.alici ?? null)
    || (mevcut.alici_iban ?? null) !== (aday.aliciIban ?? null)
    || (mevcut.aciklama ?? null) !== (aday.aciklama ?? null);

  if (!degisti) {
    sonuc.atlanan++;
    return;
  }

  let yeniDurum: FinansOdemeDurumu = mevcut.durum;
  if (mevcut.odenen_kurus >= aday.tutarKurus && aday.tutarKurus > 0) yeniDurum = "ODENDI";
  else if (mevcut.odenen_kurus > 0) yeniDurum = "KISMI";

  vt.calistir(
    `UPDATE finans_odeme
     SET personel_id = :p, donem = :donem, baslik = :baslik, alici = :alici, alici_iban = :iban,
         vade_tarihi = :vade, tutar_kurus = :tutar, durum = :durum, aciklama = :aciklama, guncelleme = :z
     WHERE id = :id`,
    {
      id: mevcut.id, p: aday.personelId, donem: aday.donem, baslik: aday.baslik,
      alici: aday.alici, iban: aday.aliciIban, vade: aday.vadeTarihi,
      tutar: aday.tutarKurus, durum: yeniDurum, aciklama: aday.aciklama, z: simdi(),
    });
  denetle(vt, "finans_odeme", mevcut.id, "GÜNCELLE",
    { tutar_kurus: mevcut.tutar_kurus, vade_tarihi: mevcut.vade_tarihi, durum: mevcut.durum },
    { tutar_kurus: aday.tutarKurus, vade_tarihi: aday.vadeTarihi, durum: yeniDurum });
  sonuc.guncellenen++;
}

function firmaSenkronizeEt(vt: Veritabani, firmaId: number, yil: number, ay: number, sonuc: FinansSenkronSonucu): void {
  const donem = `${yil}-${iki(ay)}`;
  const bordro = bordroGetir(vt, firmaId, yil, ay);
  const sonucluSatirlar = bordro.satirlar.filter((s) => s.sonuc);
  const arabDahil = arabuluculukBordroDahilKisiler(vt, firmaId, yil, ay);

  // A) Seçili dönem bordro kalemleri
  if (sonucluSatirlar.length > 0) {
    const odeme = odemeAyi(vt, firmaId, yil, ay);
    let maas1Kurus = 0;
    let maas1Adet = 0;
    let maas2Kurus = 0;
    let maas2Adet = 0;

    for (const s of odeme.satirlar) {
      if (arabDahil.has(s.personelId)) continue;
      const b1 = s.birinciKurus ?? s.onerilenBirinciKurus;
      if (b1 > 0) {
        maas1Kurus += b1;
        maas1Adet++;
      }
      if (s.ikinciKurus > 0) {
        maas2Kurus += s.ikinciKurus;
        maas2Adet++;
      }
    }

    if (maas1Kurus > 0) {
      kaynakUpsert(vt, {
        firmaId, personelId: null, tur: "MAAS_1", donem,
        baslik: `${yil}/${iki(ay)} 1. Maaş Ödemesi (${maas1Adet} kişi)`,
        alici: "Personel Banka Listesi", aliciIban: null,
        vadeTarihi: ayinSonGunu(yil, ay), tutarKurus: maas1Kurus,
        kaynakTuru: "BORDRO", kaynakAnahtar: `MAAS_1:${donem}`, kaynakId: null,
        aciklama: arabDahil.size ? `${arabDahil.size} kişi arabuluculukta hariç` : null,
      }, sonuc);
    }

    if (maas2Kurus > 0) {
      kaynakUpsert(vt, {
        firmaId, personelId: null, tur: "MAAS_2", donem,
        baslik: `${yil}/${iki(ay)} 2. Maaş Ödemesi (${maas2Adet} kişi)`,
        alici: "Personel Banka Listesi", aliciIban: null,
        vadeTarihi: sonrakiAyGunu(yil, ay, 5), tutarKurus: maas2Kurus,
        kaynakTuru: "BORDRO", kaynakAnahtar: `MAAS_2:${donem}`, kaynakId: null,
        aciklama: "Mesai / prim / fark ödemesi",
      }, sonuc);
    }

    let sgkDec = D(0);
    let vergiDec = D(0);
    let besKurus = 0;
    let bordroIcraToplamKurus = 0;
    let tazminatVergisi = false;

    for (const s of sonucluSatirlar) {
      const r = vergiyeEsasSonuc(s.sonuc!); // Tazminat Bordrosu'ndaki ihbarın vergisi muhtasarla ödenir
      if (tazminatSonucu(s.sonuc)) tazminatVergisi = true;
      const isverenNet = D(String(r.isverenSgk ?? "0"))
        .plus(String(r.isverenIssizlik ?? "0"))
        .minus(String(r.isverenIstisna ?? "0"));
      sgkDec = sgkDec.plus(String(r.isciSgk ?? "0")).plus(String(r.isciIssizlik ?? "0")).plus(isverenNet);
      vergiDec = vergiDec.plus(String(r.odenecekGv ?? "0")).plus(String(r.damga ?? "0"));
      besKurus += s.puantaj.kesintiler[BES_KESINTISI] ?? 0;
      bordroIcraToplamKurus += (s.puantaj.kesintiler[HACIZ_KESINTISI] ?? 0) + (s.puantaj.kesintiler[NAFAKA_KESINTISI] ?? 0);
    }

    const sgkKurus = Math.max(0, kurusa(sgkDec.toFixed(2)));
    if (sgkKurus > 0) {
      kaynakUpsert(vt, {
        firmaId, personelId: null, tur: "SGK", donem,
        baslik: `${yil}/${iki(ay)} SGK Prim Ödemesi`,
        alici: "Sosyal Güvenlik Kurumu", aliciIban: null,
        vadeTarihi: sonrakiAySonGunu(yil, ay), tutarKurus: sgkKurus,
        kaynakTuru: "BORDRO", kaynakAnahtar: `SGK:${donem}`, kaynakId: null,
        aciklama: "İşçi + işveren SGK (teşvik sonrası)",
      }, sonuc);
    }

    const cikisDamga = vt.tek<{ t: number | null }>(
      `SELECT SUM(c.kidem_damga_kurus) AS t
       FROM ${CIKISLAR_SQLITE} c JOIN personel p ON p.id = c.personel_id
       WHERE p.firma_id = :f AND substr(c.cikis_tarihi, 1, 7) = :d`,
      { f: firmaId, d: donem })?.t ?? 0;
    const muhtasarKurus = Math.max(0, kurusa(vergiDec.toFixed(2)) + cikisDamga);
    if (muhtasarKurus > 0) {
      kaynakUpsert(vt, {
        firmaId, personelId: null, tur: "MUHTASAR", donem,
        baslik: `${yil}/${iki(ay)} Muhtasar (GV + Damga)`,
        alici: "Gelir İdaresi Başkanlığı", aliciIban: null,
        vadeTarihi: sonrakiAyGunu(yil, ay, 26), tutarKurus: muhtasarKurus,
        kaynakTuru: "BORDRO", kaynakAnahtar: `MUHTASAR:${donem}`, kaynakId: null,
        aciklama: tazminatVergisi ? "Bordro GV/DV + Tazminat Bordrosu vergileri" : cikisDamga > 0 ? "Bordro GV/DV + kıdem damga vergisi" : "Bordro GV + damga vergisi",
      }, sonuc);
    }

    if (besKurus > 0) {
      kaynakUpsert(vt, {
        firmaId, personelId: null, tur: "BES", donem,
        baslik: `${yil}/${iki(ay)} BES Kesinti Ödemesi`,
        alici: "BES Emeklilik Şirketi", aliciIban: null,
        vadeTarihi: sonrakiAyGunu(yil, ay, 1), tutarKurus: besKurus,
        kaynakTuru: "BORDRO", kaynakAnahtar: `BES:${donem}`, kaynakId: null,
        aciklama: null,
      }, sonuc);
    }

    // İcra kesintileri: kayıtlı dosya bazlı kesintiler + kalan elle kesinti farkı
    const dosyaKesintileri = vt.tum<{
      dosya_id: number;
      personel_id: number;
      personel_ad: string;
      tur: "HACİZ" | "NAFAKA";
      icra_dairesi: string | null;
      dosya_no: string | null;
      alacakli: string | null;
      icra_iban: string | null;
      tutar_kurus: number;
    }>(
      `SELECT d.id AS dosya_id, b.personel_id, p.ad || ' ' || p.soyad AS personel_ad,
              d.tur, d.icra_dairesi, d.dosya_no, d.alacakli, d.icra_iban,
              SUM(CAST(j.value AS INTEGER)) AS tutar_kurus
       FROM bordro_satiri b
       JOIN bordro_donemi dn ON dn.id = b.donem_id
       JOIN sube s ON s.id = dn.sube_id
       JOIN personel p ON p.id = b.personel_id,
            json_each(b.girdi, '$.icra') j
       JOIN icra_dosyasi d ON d.id = CAST(j.key AS INTEGER)
       WHERE s.firma_id = :f AND dn.yil = :y AND dn.ay = :a AND dn.puantaj_no = 1
       GROUP BY d.id, b.personel_id`,
      { f: firmaId, y: yil, a: ay });

    let dosyaToplamKurus = 0;
    for (const ic of dosyaKesintileri) {
      if (ic.tutar_kurus <= 0) continue;
      dosyaToplamKurus += ic.tutar_kurus;
      const alici = [ic.icra_dairesi, ic.alacakli].filter(Boolean).join(" / ") || ic.personel_ad;
      kaynakUpsert(vt, {
        firmaId, personelId: ic.personel_id, tur: "ICRA", donem,
        baslik: `${yil}/${iki(ay)} ${ic.tur} — ${ic.personel_ad}${ic.dosya_no ? ` (${ic.dosya_no})` : ""}`,
        alici, aliciIban: ibanTemizle(ic.icra_iban),
        vadeTarihi: sonrakiAyGunu(yil, ay, 5), tutarKurus: ic.tutar_kurus,
        kaynakTuru: "ICRA", kaynakAnahtar: `ICRA:${donem}:dosya:${ic.dosya_id}`, kaynakId: ic.dosya_id,
        aciklama: ic.dosya_no ? `Dosya no: ${ic.dosya_no}` : null,
      }, sonuc);
    }

    const kalanElleIcra = Math.max(0, bordroIcraToplamKurus - dosyaToplamKurus);
    if (kalanElleIcra > 0) {
      kaynakUpsert(vt, {
        firmaId, personelId: null, tur: "ICRA", donem,
        baslik: `${yil}/${iki(ay)} İcra / Nafaka Kesintisi`,
        alici: "İcra Daireleri", aliciIban: null,
        vadeTarihi: sonrakiAyGunu(yil, ay, 5), tutarKurus: kalanElleIcra,
        kaynakTuru: "ICRA", kaynakAnahtar: `ICRA:${donem}:toplam`, kaynakId: null,
        aciklama: "Dosyası girilmemiş bordro icra/nafaka kesintileri",
      }, sonuc);
    }
  }

  // B) Tazminat ödemesi: Tazminat Bordrosu'ndaki net kıdem + net ihbar (arabuluculuk anlaşmasında kalemi olan hariç; o oradan ödenir).
  // Anlaşması olup ihbar kalemi yazılmamış kişinin ihbarı kendiliğinden eklenmez (çift ödeme olmasın), uyarı verilir.
  const arabKalemler = new Set(vt.tum<{ k: string }>(
    `SELECT DISTINCT k.tur || ':' || a.personel_id AS k
     FROM arabuluculuk a
     JOIN arabuluculuk_kalem k ON k.arabuluculuk_id = a.id
     WHERE a.firma_id = :f AND a.personel_id IS NOT NULL
       AND a.durum IN ('ANLAŞMA', 'KAPANDI') AND k.tur IN ('KIDEM', 'IHBAR') AND k.tutar_kurus > 0
     UNION SELECT 'ANLASMA:' || personel_id FROM arabuluculuk WHERE firma_id = :f AND personel_id IS NOT NULL AND durum IN ('ANLAŞMA', 'KAPANDI')`,
    { f: firmaId }).map((r) => r.k));

  const cikislar = vt.tum<{
    id: number; personel_id: number; istihdam_id: number | null; cikis_tarihi: string; kidem_brut_kurus: number; kidem_damga_kurus: number;
    personel_ad: string; iban: string | null; ihbar_var: number; ihbar_net: string | null;
  }>(
    `SELECT c.id, c.personel_id, c.istihdam_id, c.cikis_tarihi, c.kidem_brut_kurus, c.kidem_damga_kurus,
            p.ad || ' ' || p.soyad AS personel_ad, p.iban,
            (c.ihbar_bordroya_yaz = 0 AND c.ihbar_kurus > 0) AS ihbar_var,
            (SELECT json_extract(b.sonuc, '$.tazminat.net') FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
              WHERE b.personel_id = c.personel_id AND (b.istihdam_id IS NULL OR b.istihdam_id = c.istihdam_id) AND d.puantaj_no = 1 AND d.durum = 'KİLİTLİ'
                AND printf('%04d-%02d', d.yil, d.ay) = substr(c.cikis_tarihi, 1, 7) ORDER BY b.istihdam_id IS NULL LIMIT 1) AS ihbar_net
     FROM ${CIKISLAR_SQLITE} c JOIN personel p ON p.id = c.personel_id
     WHERE p.firma_id = :f AND ((c.kidem_brut_kurus - c.kidem_damga_kurus) > 0 OR (c.ihbar_bordroya_yaz = 0 AND c.ihbar_kurus > 0))`,
    { f: firmaId });

  const aylar = new Map([[donem, bordro]]); // kilitsiz ay kayıtlı satırdan değil güncel hesaptan okunur
  const gecerli = new Set<string>();
  for (const c of cikislar) {
    const tarih = c.cikis_tarihi.slice(0, 10), cikisAyi = tarih.slice(0, 7);
    let anahtar = `TAZMINAT:cikis:${c.id}`;
    const planBul = () => vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar = :k", { f: firmaId, k: anahtar });
    let plan = planBul();
    // Silinen kaydın numarası yeniden verilmiş olabilir: plan başka kişinin ya da kişinin başka çıkışınınsa bu çıkış ayrı anahtarla planlanır
    if (plan && (plan.personel_id !== c.personel_id || (plan.donem !== cikisAyi && cikislar.some((x) => x !== c && x.id === c.id)))) {
      anahtar += `:${c.personel_id}:${cikisAyi}`;
      plan = planBul();
    }
    // Yeniden işe girişte arşivlenen eski çıkış: yalnız kendi ayında planlanır, planı varsa güncel tutulur
    if (c.istihdam_id != null && !plan && cikisAyi !== donem) continue;
    const kidem = arabKalemler.has(`KIDEM:${c.personel_id}`) ? 0 : Math.max(0, c.kidem_brut_kurus - c.kidem_damga_kurus);
    let ihbar = 0;
    if (c.ihbar_var && arabKalemler.has(`ANLASMA:${c.personel_id}`) && !arabKalemler.has(`IHBAR:${c.personel_id}`)) {
      sonuc.farkUyarilari.push(`${c.personel_ad}: arabuluculuk anlaşması var ama ihbar kalemi yok; Tazminat Bordrosu'ndaki ihbar ödemeye eklenmedi, kontrol edin.`);
    } else if (c.ihbar_var && !arabKalemler.has(`IHBAR:${c.personel_id}`)) {
      let net = c.ihbar_net;
      if (net == null) {
        const [cy, ca] = cikisAyi.split("-").map(Number) as [number, number];
        if (!aylar.has(cikisAyi)) aylar.set(cikisAyi, bordroGetir(vt, firmaId, cy, ca));
        net = tazminatSonucu(cikisSatiri(aylar.get(cikisAyi)!.satirlar, c.personel_id, c.istihdam_id)?.sonuc)?.net ?? null;
      }
      if (net == null && plan) { // neti bilinmiyor: var olan plan ne düşürülür ne iptal edilir
        sonuc.farkUyarilari.push(`${c.personel_ad}: ihbar tazminatının neti hesaplanamadı (${cikisAyi} bordro satırı yok); ödeme planı değiştirilmedi.`);
        gecerli.add(anahtar);
        continue;
      }
      if (net == null) sonuc.farkUyarilari.push(`${c.personel_ad}: ihbar tazminatının neti hesaplanamadı (${cikisAyi} bordro satırı yok); ödemeye eklenmedi.`);
      else ihbar = Math.max(0, kurusa(net));
    }
    if (kidem + ihbar <= 0) continue;
    gecerli.add(anahtar);
    kaynakUpsert(vt, {
      firmaId, personelId: c.personel_id, tur: "TAZMINAT", donem: cikisAyi,
      baslik: `${tazminatOdemeAdi(kidem, ihbar)} — ${c.personel_ad}`,
      alici: c.personel_ad, aliciIban: ibanTemizle(c.iban),
      vadeTarihi: tarih, tutarKurus: kidem + ihbar,
      kaynakTuru: "CIKIS", kaynakAnahtar: anahtar, kaynakId: c.id,
      aciklama: `Çıkış: ${tarih.split("-").reverse().join(".")}`,
    }, sonuc);
  }
  // Çıkış geri alındı, ihbar ücret bordrosuna geçti ya da arabuluculuğa yazıldı: eski plan kalırsa aynı tazminat iki kez ödenir
  for (const o of vt.tum<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar LIKE 'TAZMINAT:cikis:%' AND durum <> 'IPTAL' ORDER BY id", { f: firmaId })) {
    if (gecerli.has(o.kaynak_anahtar!)) continue;
    if (o.odenen_kurus > 0) {
      sonuc.farkUyarilari.push(`${o.baslik}: ${tlMetni(o.odenen_kurus)} TL ödenmiş ama Tazminat Bordrosu'nda karşılığı kalmamış (çıkış geri alınmış, ihbar ücret bordrosuna ya da arabuluculuğa geçmiş olabilir); kontrol edin.`);
      continue;
    }
    vt.calistir("UPDATE finans_odeme SET durum = 'IPTAL', aciklama = :a, guncelleme = :z WHERE id = :id", { id: o.id, a: TAZMINAT_IPTAL_NOTU, z: simdi() });
    denetle(vt, "finans_odeme", o.id, "GÜNCELLE", { durum: o.durum, aciklama: o.aciklama }, { durum: "IPTAL", aciklama: TAZMINAT_IPTAL_NOTU });
    sonuc.farkUyarilari.push(`${o.baslik}: ${tlMetni(o.tutar_kurus)} TL plan iptal edildi; Tazminat Bordrosu'nda ödenecek tutar kalmadı.`);
    sonuc.guncellenen++;
  }

  // C) Arabuluculuk vadeleri ve arabulucu ücret payı
  const arablar = vt.tum<{
    id: number; personel_id: number | null; personel_ad: string | null; iban: string | null;
    basvurucu: string | null; basvuru_tarihi: string; arabulucu: string | null;
    buro_dosya_no: string | null; durum: string; anlasma_tarihi: string | null;
    anlasma_tutar_kurus: number | null; odeme_vadesi: string | null; odeme_tarihi: string | null;
    bordro_donemi: string | null; arabulucu_ucret_payi: string | null; arabulucu_ucret_kurus: number | null;
  }>(
    `SELECT a.*, CASE WHEN p.id IS NULL THEN NULL ELSE p.ad || ' ' || p.soyad END AS personel_ad, p.iban
     FROM arabuluculuk a LEFT JOIN personel p ON p.id = a.personel_id
     WHERE a.firma_id = :f AND a.durum IN ('ANLAŞMA', 'KAPANDI')`,
    { f: firmaId });

  for (const a of arablar) {
    const kisiAd = a.personel_ad ?? a.basvurucu ?? "Başvurucu";
    const vadeler = vt.tum<{ id: number; vade_tarihi: string; tutar_kurus: number; odeme_tarihi: string | null; aciklama: string | null; sira: number }>(
      "SELECT id, vade_tarihi, tutar_kurus, odeme_tarihi, aciklama, sira FROM arabuluculuk_vade WHERE arabuluculuk_id = :a ORDER BY sira, id",
      { a: a.id });

    if (vadeler.length > 0) {
      vadeler.forEach((v, idx) => {
        if (v.tutar_kurus <= 0) return;
        const taksitEtiketi = vadeler.length > 1 ? ` (${idx + 1}/${vadeler.length})` : "";
        kaynakUpsert(vt, {
          firmaId, personelId: a.personel_id, tur: "ARABULUCULUK",
          donem: a.bordro_donemi ?? v.vade_tarihi.slice(0, 7),
          baslik: `Arabuluculuk${taksitEtiketi} — ${kisiAd}`,
          alici: kisiAd, aliciIban: ibanTemizle(a.iban),
          vadeTarihi: v.vade_tarihi, tutarKurus: v.tutar_kurus,
          kaynakTuru: "ARABULUCULUK", kaynakAnahtar: `ARABULUCULUK:vade:${v.id}`, kaynakId: v.id,
          aciklama: v.aciklama ?? (a.buro_dosya_no ? `Dosya: ${a.buro_dosya_no}` : null),
          hazirOdemeTarihi: v.odeme_tarihi,
        }, sonuc);
      });
    } else if ((a.anlasma_tutar_kurus ?? 0) > 0) {
      const vadeTarihi = a.odeme_vadesi ?? a.anlasma_tarihi ?? a.basvuru_tarihi;
      kaynakUpsert(vt, {
        firmaId, personelId: a.personel_id, tur: "ARABULUCULUK",
        donem: a.bordro_donemi ?? vadeTarihi.slice(0, 7),
        baslik: `Arabuluculuk — ${kisiAd}`,
        alici: kisiAd, aliciIban: ibanTemizle(a.iban),
        vadeTarihi, tutarKurus: a.anlasma_tutar_kurus!,
        kaynakTuru: "ARABULUCULUK", kaynakAnahtar: `ARABULUCULUK:tek:${a.id}`, kaynakId: a.id,
        aciklama: a.buro_dosya_no ? `Dosya: ${a.buro_dosya_no}` : null,
        hazirOdemeTarihi: a.odeme_tarihi,
      }, sonuc);
    }

    if ((a.arabulucu_ucret_kurus ?? 0) > 0 && (a.arabulucu_ucret_payi === "İŞVEREN" || a.arabulucu_ucret_payi === "ORTAK")) {
      const isverenPayi = a.arabulucu_ucret_payi === "İŞVEREN"
        ? a.arabulucu_ucret_kurus!
        : Math.round(a.arabulucu_ucret_kurus! / 2);
      if (isverenPayi > 0) {
        const vade = vadeler[0]?.vade_tarihi ?? a.odeme_vadesi ?? a.anlasma_tarihi ?? a.basvuru_tarihi;
        kaynakUpsert(vt, {
          firmaId, personelId: a.personel_id, tur: "ARABULUCU_UCRET",
          donem: a.bordro_donemi ?? vade.slice(0, 7),
          baslik: `Arabulucu Ücreti (${a.arabulucu_ucret_payi === "ORTAK" ? "1/2 Ortak" : "1/1 İşveren"}) — ${kisiAd}`,
          alici: a.arabulucu || "Arabulucu", aliciIban: null,
          vadeTarihi: vade, tutarKurus: isverenPayi,
          kaynakTuru: "ARABULUCULUK", kaynakAnahtar: `ARABULUCU_UCRET:arab:${a.id}`, kaynakId: a.id,
          aciklama: a.buro_dosya_no ? `Dosya: ${a.buro_dosya_no}` : null,
        }, sonuc);
      }
    }
  }
}

/** Bordro, çıkış, arabuluculuk ve icra kayıtlarından Finans ödeme kalemlerini senkronize eder. */
export function finansSenkronize(vt: Veritabani, firmaId: number | null, yil: number, ay: number): FinansSenkronSonucu {
  if (!Number.isInteger(yil) || !Number.isInteger(ay) || ay < 1 || ay > 12) {
    throw new Error("Geçersiz yıl veya ay");
  }
  const sonuc: FinansSenkronSonucu = { eklenen: 0, guncellenen: 0, atlanan: 0, farkUyarilari: [] };
  vt.islem(() => {
    const firmalar = firmaId != null
      ? [{ id: firmaId }]
      : vt.tum<{ id: number }>("SELECT id FROM firma ORDER BY id");
    if (firmaId != null && !vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: firmaId })) {
      throw new Error("Firma bulunamadı");
    }
    for (const f of firmalar) firmaSenkronizeEt(vt, f.id, yil, ay, sonuc);
  });
  return sonuc;
}

function filtreWhere(filtre: FinansFiltre): { where: string; p: Record<string, string | number> } {
  const kosullar: string[] = [];
  const p: Record<string, string | number> = {};
  if (filtre.firmaId != null) {
    kosullar.push("o.firma_id = :firmaId");
    p.firmaId = filtre.firmaId;
  }
  if (filtre.baslangic) {
    kosullar.push("o.vade_tarihi >= :baslangic");
    p.baslangic = filtre.baslangic;
  }
  if (filtre.bitis) {
    kosullar.push("o.vade_tarihi <= :bitis");
    p.bitis = filtre.bitis;
  }
  if (filtre.donem) {
    kosullar.push("o.donem = :donem");
    p.donem = filtre.donem;
  }
  if (filtre.tur) {
    kosullar.push("o.tur = :tur");
    p.tur = filtre.tur;
  }
  if (filtre.durum) {
    kosullar.push("o.durum = :durum");
    p.durum = filtre.durum;
  } else if (filtre.sadeceAcik) {
    kosullar.push("o.durum IN ('PLANLANDI', 'ONAYLANDI', 'KISMI')");
  }
  return { where: kosullar.length ? `WHERE ${kosullar.join(" AND ")}` : "", p };
}

/** Finans özeti, aylık nakit akışı, kategori özeti ve hareket geçmişi (salt okunur). */
export function finansOzeti(vt: Veritabani, filtre: FinansFiltre): FinansOzeti {
  const bugun = filtre.bugun ?? istanbulBugun();
  const { where, p } = filtreWhere(filtre);

  const hamSatirlar = vt.tum<FinansOdemeHam & {
    firma_kod: string; firma_unvan: string; personel_ad: string | null; hareket_sayisi: number;
  }>(
    `SELECT o.*, f.kod AS firma_kod, f.unvan AS firma_unvan,
            CASE WHEN p.id IS NULL THEN NULL ELSE p.ad || ' ' || p.soyad END AS personel_ad,
            (SELECT count(*) FROM finans_hareket h WHERE h.odeme_id = o.id) AS hareket_sayisi
     FROM finans_odeme o
     JOIN firma f ON f.id = o.firma_id
     LEFT JOIN personel p ON p.id = o.personel_id
     ${where}
     ORDER BY o.vade_tarihi ASC, o.id ASC`,
    p);

  const satirlar: FinansOdemeSatiri[] = [];
  const kategoriMap = new Map<FinansOdemeTuru, FinansKategoriOzeti>();
  for (const t of FINANS_TUR_SIRASI) {
    kategoriMap.set(t, { tur: t, adet: 0, planlananKurus: 0, odenenKurus: 0, kalanKurus: 0 });
  }
  const ayMap = new Map<string, FinansAyAkisi>();

  let toplamPlanlananKurus = 0;
  let toplamOdenenKurus = 0;
  let toplamKalanKurus = 0;
  let gecikenKurus = 0;
  let gecikenAdet = 0;
  let buHaftaKurus = 0;
  let buHaftaAdet = 0;
  let onayliKurus = 0;
  let ibanEksikAdet = 0;

  for (const r of hamSatirlar) {
    const kalanKurus = r.durum === "IPTAL" ? 0 : Math.max(0, r.tutar_kurus - r.odenen_kurus);
    const kalanGun = gunFarki(bugun, r.vade_tarihi);
    const acik = r.durum !== "ODENDI" && r.durum !== "IPTAL" && kalanKurus > 0;
    const gecikti = acik && kalanGun < 0;

    satirlar.push({
      id: r.id,
      firmaId: r.firma_id,
      firmaKod: r.firma_kod,
      firmaUnvan: r.firma_unvan,
      personelId: r.personel_id,
      personelAd: r.personel_ad,
      tur: r.tur,
      donem: r.donem,
      baslik: r.baslik,
      alici: r.alici,
      aliciIban: r.alici_iban,
      vadeTarihi: r.vade_tarihi,
      tutarKurus: r.tutar_kurus,
      odenenKurus: r.odenen_kurus,
      kalanKurus,
      durum: r.durum,
      odemeTarihi: r.odeme_tarihi,
      banka: r.banka,
      dekontNo: r.dekont_no,
      kaynakTuru: r.kaynak_turu,
      kaynakAnahtar: r.kaynak_anahtar,
      kaynakId: r.kaynak_id,
      aciklama: r.aciklama,
      kalanGun,
      gecikti,
      hareketSayisi: r.hareket_sayisi,
    });

    if (r.durum === "IPTAL") continue;

    toplamPlanlananKurus += r.tutar_kurus;
    toplamOdenenKurus += r.odenen_kurus;
    toplamKalanKurus += kalanKurus;
    if (gecikti) {
      gecikenKurus += kalanKurus;
      gecikenAdet++;
    } else if (acik && kalanGun >= 0 && kalanGun <= 7) {
      buHaftaKurus += kalanKurus;
      buHaftaAdet++;
    }
    if (r.durum === "ONAYLANDI") onayliKurus += kalanKurus;
    if (acik && (r.tur === "TAZMINAT" || r.tur === "ARABULUCULUK" || r.tur === "ICRA") && !r.alici_iban) {
      ibanEksikAdet++;
    }

    const kat = kategoriMap.get(r.tur)!;
    kat.adet++;
    kat.planlananKurus += r.tutar_kurus;
    kat.odenenKurus += r.odenen_kurus;
    kat.kalanKurus += kalanKurus;

    const vadeAy = r.vade_tarihi.slice(0, 7);
    let akis = ayMap.get(vadeAy);
    if (!akis) {
      const dagilim = Object.fromEntries(FINANS_TUR_SIRASI.map((t) => [t, 0])) as Record<FinansOdemeTuru, number>;
      akis = { ay: vadeAy, planlananKurus: 0, odenenKurus: 0, kalanKurus: 0, dagilim };
      ayMap.set(vadeAy, akis);
    }
    akis.planlananKurus += r.tutar_kurus;
    akis.odenenKurus += r.odenen_kurus;
    akis.kalanKurus += kalanKurus;
    akis.dagilim[r.tur] += r.tutar_kurus;
  }

  const hareketler = vt.tum<FinansHareketSatiri>(
    `SELECT h.id, h.odeme_id AS odemeId, o.firma_id AS firmaId, f.kod AS firmaAd,
            o.baslik AS odemeBaslik, o.tur AS odemeTur, h.tarih, h.tutar_kurus AS tutarKurus,
            h.banka, h.dekont_no AS dekontNo, h.aciklama, h.kullanici, h.zaman
     FROM finans_hareket h
     JOIN finans_odeme o ON o.id = h.odeme_id
     JOIN firma f ON f.id = o.firma_id
     ${where}
     ORDER BY h.tarih DESC, h.id DESC
     LIMIT 500`,
    p);

  const uyarilar: string[] = [];
  if (gecikenAdet > 0) uyarilar.push(`${gecikenAdet} ödemenin vadesi geçmiş (${tlMetni(gecikenKurus)} TL).`);
  if (buHaftaAdet > 0) uyarilar.push(`Önümüzdeki 7 gün içinde ${buHaftaAdet} ödemenin vadesi geliyor (${tlMetni(buHaftaKurus)} TL).`);
  if (ibanEksikAdet > 0) uyarilar.push(`${ibanEksikAdet} açık tazminat/arabuluculuk/icra ödemesinde IBAN bilgisi eksik.`);

  return {
    bugun,
    toplamPlanlananKurus,
    toplamOdenenKurus,
    toplamKalanKurus,
    gecikenKurus,
    gecikenAdet,
    buHaftaKurus,
    buHaftaAdet,
    onayliKurus,
    satirlar,
    kategoriler: FINANS_TUR_SIRASI.map((t) => kategoriMap.get(t)!),
    ayAkisi: [...ayMap.values()].sort((a, b) => a.ay.localeCompare(b.ay)),
    hareketler,
    uyarilar,
  };
}

/** Elle finans ödemesi ekler veya mevcut kaydı günceller. */
export function finansOdemeKaydet(vt: Veritabani, girdi: FinansOdemeGirdi): number {
  const baslik = girdi.baslik.trim();
  if (!baslik) throw new Error("Ödeme başlığı yazın");
  if (!tarihGecerliMi(girdi.vadeTarihi)) throw new Error("Vade tarihi geçersiz (YYYY-AA-GG)");
  if (girdi.donem && !DONEM_DESENI.test(girdi.donem)) throw new Error("Dönem geçersiz (YYYY-AA)");
  if (!Number.isInteger(girdi.tutarKurus) || girdi.tutarKurus < 0) throw new Error("Tutar 0 veya büyük kuruş olmalı");
  if (!FINANS_TUR_SIRASI.includes(girdi.tur)) throw new Error("Geçersiz ödeme türü");

  return vt.islem(() => {
    if (!vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: girdi.firmaId })) throw new Error("Firma bulunamadı");
    if (girdi.personelId != null) {
      const p = vt.tek<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = :p", { p: girdi.personelId });
      if (!p || p.firma_id !== girdi.firmaId) throw new Error("Seçilen personel bu firmaya ait değil");
    }
    const iban = ibanTemizle(girdi.aliciIban);
    if (girdi.id) {
      const eski = vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE id = :id", { id: girdi.id });
      if (!eski) throw new Error("Finans ödemesi bulunamadı");
      let durum = girdi.durum ?? eski.durum;
      if (eski.odenen_kurus > 0 && durum !== "IPTAL") {
        durum = eski.odenen_kurus >= girdi.tutarKurus && girdi.tutarKurus > 0 ? "ODENDI" : "KISMI";
      }
      vt.calistir(
        `UPDATE finans_odeme
         SET personel_id = :p, tur = :tur, donem = :donem, baslik = :baslik, alici = :alici, alici_iban = :iban,
             vade_tarihi = :vade, tutar_kurus = :tutar, durum = :durum, banka = :banka, dekont_no = :dekont,
             aciklama = :aciklama, guncelleme = :z
         WHERE id = :id`,
        {
          id: eski.id, p: girdi.personelId ?? null, tur: girdi.tur, donem: girdi.donem ?? null, baslik,
          alici: girdi.alici?.trim() || null, iban, vade: girdi.vadeTarihi, tutar: girdi.tutarKurus,
          durum, banka: girdi.banka?.trim() || null, dekont: girdi.dekontNo?.trim() || null,
          aciklama: girdi.aciklama?.trim() || null, z: simdi(),
        });
      denetle(vt, "finans_odeme", eski.id, "GÜNCELLE",
        { tutar_kurus: eski.tutar_kurus, vade_tarihi: eski.vade_tarihi, durum: eski.durum },
        { tutar_kurus: girdi.tutarKurus, vade_tarihi: girdi.vadeTarihi, durum });
      return eski.id;
    }

    const durum: FinansOdemeDurumu = girdi.durum && ["PLANLANDI", "ONAYLANDI", "IPTAL"].includes(girdi.durum)
      ? girdi.durum : "PLANLANDI";
    const { sonId } = vt.calistir(
      `INSERT INTO finans_odeme (
         firma_id, personel_id, tur, donem, baslik, alici, alici_iban, vade_tarihi,
         tutar_kurus, odenen_kurus, durum, banka, dekont_no, kaynak_turu, aciklama
       ) VALUES (
         :f, :p, :tur, :donem, :baslik, :alici, :iban, :vade,
         :tutar, 0, :durum, :banka, :dekont, 'ELLE', :aciklama
       )`,
      {
        f: girdi.firmaId, p: girdi.personelId ?? null, tur: girdi.tur, donem: girdi.donem ?? null, baslik,
        alici: girdi.alici?.trim() || null, iban, vade: girdi.vadeTarihi, tutar: girdi.tutarKurus,
        durum, banka: girdi.banka?.trim() || null, dekont: girdi.dekontNo?.trim() || null,
        aciklama: girdi.aciklama?.trim() || null,
      });
    denetle(vt, "finans_odeme", sonId, "EKLE", undefined, { baslik, tur: girdi.tur, tutar_kurus: girdi.tutarKurus });
    return sonId;
  });
}

/** Finans ödemesini ve hareketlerini siler. */
export function finansOdemeSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE id = :id", { id });
    if (!eski) throw new Error("Finans ödemesi bulunamadı");
    vt.calistir("DELETE FROM finans_odeme WHERE id = :id", { id });
    denetle(vt, "finans_odeme", id, "SİL", eski, undefined);
  });
}

/** Seçili ödemelerin onay/iptal durumunu değiştirir (ödenmiş/kısmi satırlarda ödeme hareketleri korunur). */
export function finansDurumDegistir(
  vt: Veritabani, idler: number[], durum: "PLANLANDI" | "ONAYLANDI" | "IPTAL",
): number {
  if (!["PLANLANDI", "ONAYLANDI", "IPTAL"].includes(durum)) throw new Error("Geçersiz hedef durum");
  let degisen = 0;
  vt.islem(() => {
    for (const id of idler) {
      const m = vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE id = :id", { id });
      if (!m) continue;
      if (durum !== "IPTAL" && m.odenen_kurus > 0) continue;
      vt.calistir("UPDATE finans_odeme SET durum = :d, guncelleme = :z WHERE id = :id", { d: durum, z: simdi(), id });
      denetle(vt, "finans_odeme", id, "GÜNCELLE", { durum: m.durum }, { durum });
      degisen++;
    }
  });
  return degisen;
}

function arabuluculukOdemeYansit(vt: Veritabani, odeme: FinansOdemeHam, yeniDurum: FinansOdemeDurumu, sonTarih: string | null): void {
  if (odeme.kaynak_turu !== "ARABULUCULUK" || !odeme.kaynak_anahtar || odeme.kaynak_id == null) return;
  if (odeme.kaynak_anahtar.startsWith("ARABULUCULUK:vade:")) {
    const vade = vt.tek<{ id: number; arabuluculuk_id: number; odeme_tarihi: string | null }>(
      "SELECT id, arabuluculuk_id, odeme_tarihi FROM arabuluculuk_vade WHERE id = :id",
      { id: odeme.kaynak_id });
    if (!vade) return;
    const yeniVadeTarihi = yeniDurum === "ODENDI" ? sonTarih : null;
    vt.calistir("UPDATE arabuluculuk_vade SET odeme_tarihi = :t WHERE id = :id", { t: yeniVadeTarihi, id: vade.id });
    const kalan = vt.tek<{ c: number }>(
      "SELECT count(*) AS c FROM arabuluculuk_vade WHERE arabuluculuk_id = :a AND odeme_tarihi IS NULL",
      { a: vade.arabuluculuk_id })!.c;
    const arab = vt.tek<{ durum: string }>("SELECT durum FROM arabuluculuk WHERE id = :a", { a: vade.arabuluculuk_id });
    if (kalan === 0 && yeniVadeTarihi) {
      const son = vt.tek<{ t: string | null }>(
        "SELECT MAX(odeme_tarihi) AS t FROM arabuluculuk_vade WHERE arabuluculuk_id = :a",
        { a: vade.arabuluculuk_id })?.t ?? yeniVadeTarihi;
      vt.calistir("UPDATE arabuluculuk SET odeme_tarihi = :t, durum = 'KAPANDI', guncelleme = :z WHERE id = :a",
        { t: son, z: simdi(), a: vade.arabuluculuk_id });
    } else if (kalan > 0 && arab?.durum === "KAPANDI") {
      vt.calistir("UPDATE arabuluculuk SET odeme_tarihi = NULL, durum = 'ANLAŞMA', guncelleme = :z WHERE id = :a",
        { z: simdi(), a: vade.arabuluculuk_id });
    }
    return;
  }
  if (odeme.kaynak_anahtar.startsWith("ARABULUCULUK:tek:")) {
    const arab = vt.tek<{ durum: string }>("SELECT durum FROM arabuluculuk WHERE id = :a", { a: odeme.kaynak_id });
    if (!arab) return;
    if (yeniDurum === "ODENDI" && sonTarih) {
      vt.calistir("UPDATE arabuluculuk SET odeme_tarihi = :t, durum = 'KAPANDI', guncelleme = :z WHERE id = :a",
        { t: sonTarih, z: simdi(), a: odeme.kaynak_id });
    } else if (arab.durum === "KAPANDI") {
      vt.calistir("UPDATE arabuluculuk SET odeme_tarihi = NULL, durum = 'ANLAŞMA', guncelleme = :z WHERE id = :a",
        { z: simdi(), a: odeme.kaynak_id });
    }
  }
}

function odemeHareketindenGuncelle(vt: Veritabani, odeme: FinansOdemeHam): void {
  const ozet = vt.tek<{ toplam: number | null; son_tarih: string | null }>(
    "SELECT SUM(tutar_kurus) AS toplam, MAX(tarih) AS son_tarih FROM finans_hareket WHERE odeme_id = :id",
    { id: odeme.id });
  const son = vt.tek<{ banka: string | null; dekont_no: string | null }>(
    "SELECT banka, dekont_no FROM finans_hareket WHERE odeme_id = :id ORDER BY tarih DESC, id DESC LIMIT 1",
    { id: odeme.id });
  const odenen = ozet?.toplam ?? 0;
  let yeniDurum: FinansOdemeDurumu;
  if (odenen >= odeme.tutar_kurus && odeme.tutar_kurus > 0) yeniDurum = "ODENDI";
  else if (odenen > 0) yeniDurum = "KISMI";
  else yeniDurum = "PLANLANDI";

  const odemeTarihi = odenen > 0 ? ozet?.son_tarih ?? null : null;
  vt.calistir(
    `UPDATE finans_odeme
     SET odenen_kurus = :odenen, durum = :durum, odeme_tarihi = :ot,
         banka = :banka, dekont_no = :dekont, guncelleme = :z
     WHERE id = :id`,
    {
      id: odeme.id, odenen, durum: yeniDurum, ot: odemeTarihi,
      banka: son?.banka ?? null, dekont: son?.dekont_no ?? null, z: simdi(),
    });
  arabuluculukOdemeYansit(vt, odeme, yeniDurum, odemeTarihi);
}

/** Ödemeye kısmi veya tam ödeme hareketi ekler; durumu ve varsa arabuluculuk vadesini günceller. */
export function finansHareketEkle(vt: Veritabani, odemeId: number, girdi: FinansHareketGirdi): number {
  if (!tarihGecerliMi(girdi.tarih)) throw new Error("Ödeme tarihi geçersiz (YYYY-AA-GG)");
  if (!Number.isInteger(girdi.tutarKurus) || girdi.tutarKurus <= 0) throw new Error("Ödeme tutarı 0'dan büyük olmalı");

  return vt.islem(() => {
    const odeme = vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE id = :id", { id: odemeId });
    if (!odeme) throw new Error("Finans ödemesi bulunamadı");
    if (odeme.durum === "IPTAL") throw new Error("İptal edilmiş ödemeye hareket eklenemez");

    const { sonId } = vt.calistir(
      `INSERT INTO finans_hareket (odeme_id, tarih, tutar_kurus, banka, dekont_no, aciklama, kullanici)
       VALUES (:o, :t, :kr, :b, :d, :a, :u)`,
      {
        o: odemeId, t: girdi.tarih, kr: girdi.tutarKurus,
        b: girdi.banka?.trim() || null, d: girdi.dekontNo?.trim() || null,
        a: girdi.aciklama?.trim() || null, u: vt.kullanici,
      });
    odemeHareketindenGuncelle(vt, odeme);
    denetle(vt, "finans_hareket", sonId, "EKLE", undefined, { odeme_id: odemeId, tarih: girdi.tarih, tutar_kurus: girdi.tutarKurus });
    return sonId;
  });
}

/** Ödeme hareketini siler ve ana ödemenin kalan/durumunu günceller. */
export function finansHareketSil(vt: Veritabani, hareketId: number): void {
  vt.islem(() => {
    const h = vt.tek<{ id: number; odeme_id: number; tarih: string; tutar_kurus: number }>(
      "SELECT id, odeme_id, tarih, tutar_kurus FROM finans_hareket WHERE id = :id", { id: hareketId });
    if (!h) throw new Error("Ödeme hareketi bulunamadı");
    const odeme = vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE id = :id", { id: h.odeme_id });
    if (!odeme) throw new Error("Ana ödeme bulunamadı");
    vt.calistir("DELETE FROM finans_hareket WHERE id = :id", { id: hareketId });
    odemeHareketindenGuncelle(vt, odeme);
    denetle(vt, "finans_hareket", hareketId, "SİL", h, undefined);
  });
}

/** Seçili açık ödemelerin kalan tutarlarını tek seferde ödenmiş olarak kaydeder. */
export function finansTopluOde(
  vt: Veritabani,
  idler: number[],
  girdi: { tarih: string; banka?: string | null; dekontNo?: string | null; aciklama?: string | null },
): number {
  if (!tarihGecerliMi(girdi.tarih)) throw new Error("Ödeme tarihi geçersiz (YYYY-AA-GG)");
  let odenenAdet = 0;
  vt.islem(() => {
    for (const id of idler) {
      const m = vt.tek<FinansOdemeHam>("SELECT * FROM finans_odeme WHERE id = :id", { id });
      if (!m || m.durum === "IPTAL" || m.durum === "ODENDI") continue;
      const kalan = Math.max(0, m.tutar_kurus - m.odenen_kurus);
      if (kalan <= 0) continue;
      finansHareketEkle(vt, id, {
        tarih: girdi.tarih, tutarKurus: kalan,
        banka: girdi.banka, dekontNo: girdi.dekontNo, aciklama: girdi.aciklama,
      });
      odenenAdet++;
    }
  });
  return odenenAdet;
}

/** Excel çıktısı için RaporTablosu üretir. */
export function finansRaporTablosu(vt: Veritabani, filtre: FinansFiltre): RaporTablosu {
  return finansRaporTablosuOzetten(finansOzeti(vt, filtre));
}

/** Finans > Maaş Listesi: aylık 1./2. ödeme veya toplam net banka listesi, IBAN kontrolü, banka/şube kırılımı ve Finans bağı. */
export function maasListesi(
  vt: Veritabani, firmaId: number, yil: number, ay: number, odeme: BankaOdemeTuru = "BIRINCI",
): MaasListesiVerisi {
  const donem = bordroGetir(vt, firmaId, yil, ay);
  const o = odemeAyi(vt, firmaId, yil, ay);
  const arabDahil = arabuluculukBordroDahilKisiler(vt, firmaId, yil, ay);
  const kisiler = new Map(vt.tum<{
    id: number;
    sicil_no: string | null;
    tc_kimlik_no: string | null;
    banka_adi: string | null;
    iban: string | null;
    departman: string | null;
    isten_cikis: string | null;
    lokasyon_kod: string | null;
    lokasyon_ad: string | null;
  }>(
    `SELECT p.id, p.sicil_no, p.tc_kimlik_no, p.banka_adi, p.iban, p.departman, p.isten_cikis,
            l.kod AS lokasyon_kod, l.ad AS lokasyon_ad
     FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE p.firma_id = :f`,
    { f: firmaId }).map((p) => [p.id, p]));

  let odenecekKisi = 0;
  let odenecekToplamKurus = 0;
  let hazirKisi = 0;
  let hazirToplamKurus = 0;
  let ibanSorunluKisi = 0;
  let ibanSorunluKurus = 0;
  let arabuluculukHaricKisi = 0;
  let arabuluculukHaricKurus = 0;
  let eksiFarkKisi = 0;
  let sabitlenmemisKisi = 0;

  const bankaMap = new Map<string, MaasListesiGrupOzeti>();
  const subeMap = new Map<string, MaasListesiGrupOzeti>();
  const satirlar: MaasListesiSatiri[] = [];
  const odemeEtiketi = odeme === "BIRINCI" ? "1. ÖDEME" : odeme === "IKINCI" ? "2. ÖDEME" : "MAAŞ";

  const grupBiriktir = (map: Map<string, MaasListesiGrupOzeti>, ad: string, s: MaasListesiSatiri) => {
    let g = map.get(ad);
    if (!g) {
      g = { ad, kisiSayisi: 0, hazirSayisi: 0, sorunluSayisi: 0, birinciKurus: 0, ikinciKurus: 0, odenecekKurus: 0 };
      map.set(ad, g);
    }
    g.kisiSayisi++;
    if (s.durum === "HAZIR") g.hazirSayisi++;
    if (s.durum === "IBAN_EKSIK" || s.durum === "IBAN_HATALI") g.sorunluSayisi++;
    g.birinciKurus += s.birinciKurus;
    g.ikinciKurus += Math.max(0, s.ikinciKurus);
    g.odenecekKurus += s.odenecekKurus;
  };

  for (const s of o.satirlar) {
    const p = kisiler.get(s.personelId);
    const iban = ibanTemizle(p?.iban);
    const ibanDurumu: MaasListesiIbanDurumu = !iban ? "YOK" : ibanGecerli(iban) ? "GECERLI" : "HATALI";
    const birinciSabit = s.birinciKurus !== null;
    const birinciKurus = s.birinciKurus ?? s.onerilenBirinciKurus;
    const ikinciKurus = s.ikinciKurus;
    const hamTutar = odeme === "BIRINCI" ? birinciKurus : odeme === "IKINCI" ? ikinciKurus : s.sonNetKurus;

    if (!birinciSabit && odeme !== "TUMU") sabitlenmemisKisi++;

    let durum: MaasListesiDurumu;
    let durumNotu: string;
    let odenecekKurus = 0;

    if (arabDahil.has(s.personelId)) {
      durum = "ARABULUCULUK";
      durumNotu = "Arabuluculuk anlaşmasına dahil (ödemeye çıkmaz)";
      arabuluculukHaricKisi++;
      arabuluculukHaricKurus += Math.max(0, hamTutar);
    } else if (odeme === "IKINCI" && ikinciKurus < 0) {
      durum = "EKSI_FARK";
      durumNotu = s.cozulmemisEksi ? "2. ödeme farkı eksi (çözülmemiş)" : "2. ödeme farkı eksi (196 avans/karar var)";
      eksiFarkKisi++;
    } else if (hamTutar <= 0) {
      durum = "SIFIR";
      durumNotu = "Bu dilimde ödenecek tutar yok";
    } else {
      odenecekKurus = hamTutar;
      odenecekKisi++;
      odenecekToplamKurus += hamTutar;
      if (ibanDurumu === "YOK") {
        durum = "IBAN_EKSIK";
        durumNotu = "IBAN eksik";
        ibanSorunluKisi++;
        ibanSorunluKurus += hamTutar;
      } else if (ibanDurumu === "HATALI") {
        durum = "IBAN_HATALI";
        durumNotu = "IBAN kontrol hanesi hatalı";
        ibanSorunluKisi++;
        ibanSorunluKurus += hamTutar;
      } else {
        durum = "HAZIR";
        durumNotu = !birinciSabit && odeme !== "TUMU" ? "Ödemeye hazır (1. ödeme sabitlenmemiş)" : "Ödemeye hazır";
        hazirKisi++;
        hazirToplamKurus += hamTutar;
      }
    }

    const satir: MaasListesiSatiri = {
      personelId: s.personelId,
      sicilNo: s.sicil || p?.sicil_no || "",
      adSoyad: s.ad,
      tcKimlikNo: p?.tc_kimlik_no ?? null,
      subeAdi: s.subeAdi,
      lokasyonAdi: p?.lokasyon_ad ? `${p.lokasyon_kod ?? ""} ${p.lokasyon_ad}`.trim() : "",
      departman: p?.departman ?? "",
      istenCikis: p?.isten_cikis ?? null,
      bankaAdi: p?.banka_adi?.trim() || null,
      iban,
      ibanDurumu,
      toplamNetKurus: s.sonNetKurus,
      birinciKurus,
      birinciSabit,
      ikinciKurus,
      odenecekKurus,
      durum,
      durumNotu,
      aciklama: `${yil}/${iki(ay)} ${odemeEtiketi}`,
    };
    satirlar.push(satir);

    if (odenecekKurus > 0) {
      grupBiriktir(bankaMap, satir.bankaAdi ?? "(Banka Girilmemiş)", satir);
      grupBiriktir(subeMap, satir.subeAdi, satir);
    }
  }

  let finansBag: MaasListesiFinansBag | null = null;
  if (odeme === "BIRINCI" || odeme === "IKINCI") {
    const finTur: "MAAS_1" | "MAAS_2" = odeme === "BIRINCI" ? "MAAS_1" : "MAAS_2";
    const kayit = vt.tek<FinansOdemeHam>(
      "SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar = :k",
      { f: firmaId, k: `${finTur}:${yil}-${iki(ay)}` });
    if (kayit) {
      finansBag = {
        id: kayit.id,
        tur: finTur,
        durum: kayit.durum,
        vadeTarihi: kayit.vade_tarihi,
        tutarKurus: kayit.tutar_kurus,
        odenenKurus: kayit.odenen_kurus,
        odemeTarihi: kayit.odeme_tarihi,
        banka: kayit.banka,
        dekontNo: kayit.dekont_no,
        farkKurus: odenecekToplamKurus - kayit.tutar_kurus,
      };
    }
  }

  const uyarilar: string[] = [];
  if (donem.durum !== "KİLİTLİ") uyarilar.push("Bordro kilitli değil; liste taslak bordrodan hesaplandı.");
  if (odeme !== "TUMU" && sabitlenmemisKisi > 0) {
    uyarilar.push(odeme === "BIRINCI"
      ? `${sabitlenmemisKisi} personelin 1. ödemesi henüz sabitlenmedi (önerilen tutar gösteriliyor).`
      : `${sabitlenmemisKisi} personelin 1. ödemesi sabitlenmediği için 2. ödeme tahmini gösteriliyor.`);
  }
  if (ibanSorunluKisi > 0) uyarilar.push(`${ibanSorunluKisi} kişinin IBAN bilgisi eksik veya hatalı (${tlYazi(ibanSorunluKurus)} TL).`);
  if (arabuluculukHaricKisi > 0) {
    uyarilar.push(`${arabuluculukHaricKisi} kişinin ${yil}/${iki(ay)} bordrosu arabuluculuk anlaşmasına dahil olduğu için ödemeye çıkarılmadı (${tlYazi(arabuluculukHaricKurus)} TL).`);
  }
  if (eksiFarkKisi > 0) uyarilar.push(`${eksiFarkKisi} kişide 2. ödeme farkı eksi olduğu için ödemeye alınmadı.`);
  if (finansBag && finansBag.farkKurus !== 0) {
    uyarilar.push(`Finans Ödeme Planı (${tlYazi(finansBag.tutarKurus)} TL) ile güncel maaş listesi (${tlYazi(odenecekToplamKurus)} TL) arasında ${tlYazi(Math.abs(finansBag.farkKurus))} TL fark var; Finans'a Aktar ile güncelleyin.`);
  }

  const siralaGrup = (a: MaasListesiGrupOzeti, b: MaasListesiGrupOzeti) =>
    b.odenecekKurus - a.odenecekKurus || a.ad.localeCompare(b.ad, "tr");

  return {
    firmaId,
    yil,
    ay,
    odemeTuru: odeme,
    bordroDurum: donem.durum,
    odenecekKisi,
    odenecekToplamKurus,
    hazirKisi,
    hazirToplamKurus,
    ibanSorunluKisi,
    ibanSorunluKurus,
    arabuluculukHaricKisi,
    arabuluculukHaricKurus,
    eksiFarkKisi,
    sabitlenmemisKisi,
    finansBag,
    bankaOzeti: [...bankaMap.values()].sort(siralaGrup),
    subeOzeti: [...subeMap.values()].sort(siralaGrup),
    satirlar,
    uyarilar,
  };
}

/** Maaş Listesi ekranından banka / şube bazlı veya hazır satırlar için Excel raporu üretir. */
export function maasListesiRaporTablosu(
  vt: Veritabani,
  firmaId: number,
  yil: number,
  ay: number,
  odeme: BankaOdemeTuru = "BIRINCI",
  secenek?: { banka?: string | null; sube?: string | null; sadeceHazir?: boolean; personelIdler?: number[] },
): RaporTablosu {
  return maasListesiRaporTablosuVeriden(maasListesi(vt, firmaId, yil, ay, odeme), yil, ay, odeme, secenek);
}

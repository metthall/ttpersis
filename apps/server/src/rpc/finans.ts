/**
 * Finans kanalları (`finans:ozet|senkronize|kaydet|sil|durum|hareketEkle|hareketSil|topluOde|maasListesi`) — packages/db/src/finans.ts ile aynı kurallar.
 * Ödeme planı bordro/çıkış/arabuluculuk/icra kaynaklarından senkronlanır (çift sayım korumalı), kısmi/tam ödeme hareketleri tutulur.
 * Sunucuda yok (AÇIK): Excel çıktıları (`finans:excel`, `finans:maasListesiExcel`) — tarayıcıdan indirme akışı sonra.
 */
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { D } from "@bordro/motor";
import { kurusa, tlMetni } from "@bordro/db/para";
import { cikisSatiri, tazminatOdemeAdi, tazminatSonucu, vergiyeEsasSonuc } from "@bordro/db/bordro-saf";
import { CIKISLAR_PG, TAZMINAT_IPTAL_NOTU } from "@bordro/db/tazminat-saf";
import type {
  BankaOdemeTuru, FinansAyAkisi, FinansFiltre, FinansHareketGirdi, FinansHareketSatiri, FinansKategoriOzeti, FinansKaynakTuru, FinansOdemeDurumu,
  FinansOdemeGirdi, FinansOdemeSatiri, FinansOdemeTuru, FinansOzeti, FinansSenkronSonucu, MaasListesiDurumu, MaasListesiFinansBag, MaasListesiGrupOzeti,
  MaasListesiIbanDurumu, MaasListesiSatiri, MaasListesiVerisi,
} from "@bordro/db/tipler";
import { z } from "zod";
import { BES_KESINTISI, HACIZ_KESINTISI, NAFAKA_KESINTISI } from "../bordro/cekirdek.js";
import { odemeAyi } from "../bordro/odeme.js";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, firmaSuzgeci, type Kimlik } from "../kimlik.js";
import { arabuluculukBordroDahilKisiler, gunFarki } from "./hukuk.js";

const TUR_SIRASI: readonly FinansOdemeTuru[] = ["MAAS_1", "MAAS_2", "TAZMINAT", "ARABULUCULUK", "ARABULUCU_UCRET", "ICRA", "BES", "SGK", "MUHTASAR", "DIGER"];
const TARIH_DESENI = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DONEM_DESENI = /^\d{4}-(0[1-9]|1[0-2])$/;
const iki = (n: number) => String(n).padStart(2, "0");
const istanbulBugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const tlYazi = (kurus: number) => (kurus / 100).toFixed(2);
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const tarihGecerliMi = (t: string): boolean => {
  if (!TARIH_DESENI.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
const ayinSonGunu = (yil: number, ay: number) => `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}`;
const sonrakiAyGunu = (yil: number, ay: number, gun: number) => {
  const sy = ay === 12 ? yil + 1 : yil, sa = ay === 12 ? 1 : ay + 1;
  return `${sy}-${iki(sa)}-${iki(Math.min(gun, new Date(Date.UTC(sy, sa, 0)).getUTCDate()))}`;
};
const sonrakiAySonGunu = (yil: number, ay: number) => ayinSonGunu(ay === 12 ? yil + 1 : yil, ay === 12 ? 1 : ay + 1);
const ibanTemizle = (iban: string | null | undefined) => (iban ?? "").replace(/\s+/g, "").toUpperCase() || null;
function ibanGecerli(iban: string | null | undefined): boolean {
  const r = (iban ?? "").replace(/\s/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(r)) return false;
  const d = (r.slice(4) + r.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const c of d) m = (m * 10 + Number(c)) % 97;
  return m === 1;
}

/** `:ad` adlı parametreleri PostgreSQL `$n` konumlarına çevirir (aynı ad aynı konum). */
function adli(sql: string, p: Record<string, unknown>): [string, unknown[]] {
  const degerler: unknown[] = [];
  const yer = new Map<string, number>();
  // Tırnak içindeki metinler (ör. 'HH24:MI:SS') olduğu gibi kalır.
  const out = sql.replace(/'(?:[^']|'')*'|(?<!:):([A-Za-z_]\w*)/g, (m: string, ad: string | undefined) => {
    if (ad === undefined) return m;
    if (!yer.has(ad)) { degerler.push(p[ad] ?? null); yer.set(ad, degerler.length); }
    return `$${yer.get(ad)}`;
  });
  return [out, degerler];
}
const tum = async <T>(q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<T[]> => { const [s, v] = adli(sql, p); return (await q.query(s, v)).rows as T[]; };
const tek = async <T>(q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<T | undefined> => (await tum<T>(q, sql, p))[0];
const calistir = async (q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<void> => { const [s, v] = adli(sql, p); await q.query(s, v); };
const ekleId = async (q: Sorgulayici, sql: string, p: Record<string, unknown>): Promise<number> => {
  const [s, v] = adli(`${sql} RETURNING id`, p);
  return Number((await q.query<{ id: number }>(s, v)).rows[0]!.id);
};

interface OdemeHam {
  id: number; firma_id: number; personel_id: number | null; tur: FinansOdemeTuru; donem: string | null; baslik: string; alici: string | null; alici_iban: string | null;
  vade_tarihi: string; tutar_kurus: number; odenen_kurus: number; durum: FinansOdemeDurumu; odeme_tarihi: string | null; banka: string | null; dekont_no: string | null; odeme_kodu?: string | null;
  kaynak_turu: FinansKaynakTuru; kaynak_anahtar: string | null; kaynak_id: number | null; aciklama: string | null;
}
interface Aday {
  firmaId: number; personelId: number | null; tur: FinansOdemeTuru; donem: string | null; baslik: string; alici: string | null; aliciIban: string | null; vadeTarihi: string;
  tutarKurus: number; kaynakTuru: FinansKaynakTuru; kaynakAnahtar: string; kaynakId: number | null; aciklama: string | null; hazirOdemeTarihi?: string | null;
}
interface Ctx { q: Sorgulayici; k: Kimlik; ip: string | null }
const den = (c: Ctx, tablo: string, id: number, islemAdi: "EKLE" | "GÜNCELLE" | "SİL", eski?: unknown, yeni?: unknown) =>
  denetimYaz(c.q, { kullanici: c.k.kullaniciAdi, tablo, kayitId: id, islem: islemAdi, eski, yeni, ip: c.ip });

async function kaynakUpsert(c: Ctx, a: Aday, sonuc: FinansSenkronSonucu): Promise<void> {
  const q = c.q;
  const mevcut = await tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar = :k", { f: a.firmaId, k: a.kaynakAnahtar });
  if (!mevcut) {
    const hazirOdendi = !!a.hazirOdemeTarihi && a.tutarKurus > 0;
    const id = await ekleId(q, `INSERT INTO finans_odeme (firma_id, personel_id, tur, donem, baslik, alici, alici_iban, vade_tarihi, tutar_kurus, odenen_kurus, durum, odeme_tarihi, kaynak_turu, kaynak_anahtar, kaynak_id, aciklama)
      VALUES (:f, :p, :tur, :donem, :baslik, :alici, :iban, :vade, :tutar, :odenen, :durum, :odemeT, :kt, :ka, :kid, :aciklama)`, {
      f: a.firmaId, p: a.personelId, tur: a.tur, donem: a.donem, baslik: a.baslik, alici: a.alici, iban: a.aliciIban, vade: a.vadeTarihi, tutar: a.tutarKurus,
      odenen: hazirOdendi ? a.tutarKurus : 0, durum: hazirOdendi ? "ODENDI" : "PLANLANDI", odemeT: hazirOdendi ? a.hazirOdemeTarihi : null,
      kt: a.kaynakTuru, ka: a.kaynakAnahtar, kid: a.kaynakId, aciklama: a.aciklama,
    });
    if (hazirOdendi) await calistir(q, "INSERT INTO finans_hareket (odeme_id, tarih, tutar_kurus, aciklama, kullanici) VALUES (:o, :t, :kr, :a, :u)",
      { o: id, t: a.hazirOdemeTarihi, kr: a.tutarKurus, a: "Hukuk kaydından aktarıldı", u: c.k.kullaniciAdi });
    await den(c, "finans_odeme", id, "EKLE", undefined, { kaynakAnahtar: a.kaynakAnahtar, tur: a.tur, tutarKurus: a.tutarKurus });
    sonuc.eklenen++;
    return;
  }
  if (mevcut.durum === "IPTAL" && mevcut.aciklama === TAZMINAT_IPTAL_NOTU) mevcut.durum = "PLANLANDI";
  if (mevcut.durum === "IPTAL") { sonuc.atlanan++; return; }
  if (mevcut.durum === "ODENDI") {
    if (mevcut.tutar_kurus !== a.tutarKurus) sonuc.farkUyarilari.push(`${mevcut.baslik}: ödeme tamamlandıktan sonra kaynak tutarı değişti (Plan: ${tlMetni(mevcut.tutar_kurus)} TL, Güncel kaynak: ${tlMetni(a.tutarKurus)} TL).`);
    sonuc.atlanan++;
    return;
  }
  if (a.hazirOdemeTarihi && mevcut.odenen_kurus === 0 && a.tutarKurus > 0) {
    await calistir(q, "INSERT INTO finans_hareket (odeme_id, tarih, tutar_kurus, aciklama, kullanici) VALUES (:o, :t, :kr, :a, :u)",
      { o: mevcut.id, t: a.hazirOdemeTarihi, kr: a.tutarKurus, a: "Hukuk kaydından aktarıldı", u: c.k.kullaniciAdi });
    await calistir(q, `UPDATE finans_odeme SET tutar_kurus = :tutar, odenen_kurus = :tutar, durum = 'ODENDI', odeme_tarihi = :ot, baslik = :baslik, vade_tarihi = :vade, alici = :alici, alici_iban = :iban, guncelleme = now() WHERE id = :id`,
      { id: mevcut.id, tutar: a.tutarKurus, ot: a.hazirOdemeTarihi, baslik: a.baslik, vade: a.vadeTarihi, alici: a.alici, iban: a.aliciIban });
    await den(c, "finans_odeme", mevcut.id, "GÜNCELLE", { tutar_kurus: mevcut.tutar_kurus, durum: mevcut.durum }, { tutar_kurus: a.tutarKurus, durum: "ODENDI" });
    sonuc.guncellenen++;
    return;
  }
  const degisti = mevcut.tutar_kurus !== a.tutarKurus || mevcut.baslik !== a.baslik || mevcut.vade_tarihi !== a.vadeTarihi
    || (mevcut.alici ?? null) !== (a.alici ?? null) || (mevcut.alici_iban ?? null) !== (a.aliciIban ?? null) || (mevcut.aciklama ?? null) !== (a.aciklama ?? null);
  if (!degisti) { sonuc.atlanan++; return; }
  let yeniDurum: FinansOdemeDurumu = mevcut.durum;
  if (mevcut.odenen_kurus >= a.tutarKurus && a.tutarKurus > 0) yeniDurum = "ODENDI";
  else if (mevcut.odenen_kurus > 0) yeniDurum = "KISMI";
  await calistir(q, `UPDATE finans_odeme SET personel_id = :p, donem = :donem, baslik = :baslik, alici = :alici, alici_iban = :iban, vade_tarihi = :vade, tutar_kurus = :tutar, durum = :durum, aciklama = :aciklama, guncelleme = now() WHERE id = :id`,
    { id: mevcut.id, p: a.personelId, donem: a.donem, baslik: a.baslik, alici: a.alici, iban: a.aliciIban, vade: a.vadeTarihi, tutar: a.tutarKurus, durum: yeniDurum, aciklama: a.aciklama });
  await den(c, "finans_odeme", mevcut.id, "GÜNCELLE", { tutar_kurus: mevcut.tutar_kurus, vade_tarihi: mevcut.vade_tarihi, durum: mevcut.durum }, { tutar_kurus: a.tutarKurus, vade_tarihi: a.vadeTarihi, durum: yeniDurum });
  sonuc.guncellenen++;
}

async function firmaSenkronizeEt(c: Ctx, firmaId: number, yil: number, ay: number, sonuc: FinansSenkronSonucu): Promise<void> {
  const q = c.q;
  const donem = `${yil}-${iki(ay)}`;
  const bordro = await bordroGetir(q, firmaId, yil, ay);
  const sonucluSatirlar = bordro.satirlar.filter((s) => s.sonuc);
  const arabDahil = await arabuluculukBordroDahilKisiler(q, firmaId, yil, ay);

  if (sonucluSatirlar.length > 0) {
    const esnekSutunVar = !!(await tek(q, "SELECT 1 AS v FROM maas_odeme_sutunu WHERE firma_id = :f AND yil = :y AND ay = :a LIMIT 1", { f: firmaId, y: yil, a: ay }));
    const taban = { firmaId, personelId: null, donem, aliciIban: null, kaynakId: null } as const;
    if (!esnekSutunVar) {
      const odeme = await odemeAyi(q, firmaId, yil, ay);
      let maas1Kurus = 0, maas1Adet = 0, maas2Kurus = 0, maas2Adet = 0;
      for (const s of odeme.satirlar) {
        if (arabDahil.has(s.personelId)) continue;
        const b1 = s.birinciKurus ?? s.onerilenBirinciKurus;
        if (b1 > 0) { maas1Kurus += b1; maas1Adet++; }
        if (s.ikinciKurus > 0) { maas2Kurus += s.ikinciKurus; maas2Adet++; }
      }
      if (maas1Kurus > 0) await kaynakUpsert(c, { ...taban, tur: "MAAS_1", baslik: `${yil}/${iki(ay)} 1. Maaş Ödemesi (${maas1Adet} kişi)`, alici: "Personel Banka Listesi",
        vadeTarihi: ayinSonGunu(yil, ay), tutarKurus: maas1Kurus, kaynakTuru: "BORDRO", kaynakAnahtar: `MAAS_1:${donem}`, aciklama: arabDahil.size ? `${arabDahil.size} kişi arabuluculukta hariç` : null }, sonuc);
      if (maas2Kurus > 0) await kaynakUpsert(c, { ...taban, tur: "MAAS_2", baslik: `${yil}/${iki(ay)} 2. Maaş Ödemesi (${maas2Adet} kişi)`, alici: "Personel Banka Listesi",
        vadeTarihi: sonrakiAyGunu(yil, ay, 5), tutarKurus: maas2Kurus, kaynakTuru: "BORDRO", kaynakAnahtar: `MAAS_2:${donem}`, aciklama: "Mesai / prim / fark ödemesi" }, sonuc);
    }

    let sgkDec = D(0), vergiDec = D(0), besKurus = 0, bordroIcraToplamKurus = 0, tazminatVergisi = false;
    for (const s of sonucluSatirlar) {
      const r = vergiyeEsasSonuc(s.sonuc!); // Tazminat Bordrosu'ndaki ihbarın vergisi muhtasarla ödenir
      if (tazminatSonucu(s.sonuc)) tazminatVergisi = true;
      const isverenNet = D(String(r.isverenSgk ?? "0")).plus(String(r.isverenIssizlik ?? "0")).minus(String(r.isverenIstisna ?? "0"));
      sgkDec = sgkDec.plus(String(r.isciSgk ?? "0")).plus(String(r.isciIssizlik ?? "0")).plus(isverenNet);
      vergiDec = vergiDec.plus(String(r.odenecekGv ?? "0")).plus(String(r.damga ?? "0"));
      besKurus += s.puantaj.kesintiler[BES_KESINTISI] ?? 0;
      bordroIcraToplamKurus += (s.puantaj.kesintiler[HACIZ_KESINTISI] ?? 0) + (s.puantaj.kesintiler[NAFAKA_KESINTISI] ?? 0);
    }
    const sgkKurus = Math.max(0, kurusa(sgkDec.toFixed(2)));
    if (sgkKurus > 0) await kaynakUpsert(c, { ...taban, tur: "SGK", baslik: `${yil}/${iki(ay)} SGK Prim Ödemesi`, alici: "Sosyal Güvenlik Kurumu",
      vadeTarihi: sonrakiAySonGunu(yil, ay), tutarKurus: sgkKurus, kaynakTuru: "BORDRO", kaynakAnahtar: `SGK:${donem}`, aciklama: "İşçi + işveren SGK (teşvik sonrası)" }, sonuc);

    const cikisDamga = Number((await tek<{ t: number | null }>(q,
      `SELECT SUM(c.kidem_damga_kurus) AS t FROM ${CIKISLAR_PG} c JOIN personel p ON p.id = c.personel_id WHERE p.firma_id = :f AND to_char(c.cikis_tarihi, 'YYYY-MM') = :d`,
      { f: firmaId, d: donem }))?.t ?? 0);
    const muhtasarKurus = Math.max(0, kurusa(vergiDec.toFixed(2)) + cikisDamga);
    if (muhtasarKurus > 0) await kaynakUpsert(c, { ...taban, tur: "MUHTASAR", baslik: `${yil}/${iki(ay)} Muhtasar (GV + Damga)`, alici: "Gelir İdaresi Başkanlığı",
      vadeTarihi: sonrakiAyGunu(yil, ay, 26), tutarKurus: muhtasarKurus, kaynakTuru: "BORDRO", kaynakAnahtar: `MUHTASAR:${donem}`,
      aciklama: tazminatVergisi ? "Bordro GV/DV + Tazminat Bordrosu vergileri" : cikisDamga > 0 ? "Bordro GV/DV + kıdem damga vergisi" : "Bordro GV + damga vergisi" }, sonuc);
    if (besKurus > 0) await kaynakUpsert(c, { ...taban, tur: "BES", baslik: `${yil}/${iki(ay)} BES Kesinti Ödemesi`, alici: "BES Emeklilik Şirketi",
      vadeTarihi: sonrakiAyGunu(yil, ay, 1), tutarKurus: besKurus, kaynakTuru: "BORDRO", kaynakAnahtar: `BES:${donem}`, aciklama: null }, sonuc);

    const dosyaKesintileri = await tum<{ dosya_id: number; personel_id: number; personel_ad: string; tur: "HACİZ" | "NAFAKA"; icra_dairesi: string | null; dosya_no: string | null; alacakli: string | null; icra_iban: string | null; tutar_kurus: string }>(q,
      `SELECT d.id AS dosya_id, b.personel_id, p.ad || ' ' || p.soyad AS personel_ad, d.tur, d.icra_dairesi, d.dosya_no, d.alacakli, d.icra_iban, SUM(j.value::bigint) AS tutar_kurus
         FROM bordro_satiri b
         JOIN bordro_donemi dn ON dn.id = b.donem_id
         JOIN sube s ON s.id = dn.sube_id
         JOIN personel p ON p.id = b.personel_id
         CROSS JOIN LATERAL jsonb_each_text(COALESCE(b.girdi->'icra', '{}'::jsonb)) j
         JOIN icra_dosyasi d ON d.id::text = j.key
        WHERE s.firma_id = :f AND dn.yil = :y AND dn.ay = :a AND dn.puantaj_no = 1
        GROUP BY d.id, b.personel_id, p.ad, p.soyad, d.tur, d.icra_dairesi, d.dosya_no, d.alacakli, d.icra_iban`, { f: firmaId, y: yil, a: ay });
    let dosyaToplamKurus = 0;
    for (const ic of dosyaKesintileri) {
      const tutar = Number(ic.tutar_kurus);
      if (tutar <= 0) continue;
      dosyaToplamKurus += tutar;
      await kaynakUpsert(c, { firmaId, personelId: Number(ic.personel_id), tur: "ICRA", donem, baslik: `${yil}/${iki(ay)} ${ic.tur} — ${ic.personel_ad}${ic.dosya_no ? ` (${ic.dosya_no})` : ""}`,
        alici: [ic.icra_dairesi, ic.alacakli].filter(Boolean).join(" / ") || ic.personel_ad, aliciIban: ibanTemizle(ic.icra_iban), vadeTarihi: sonrakiAyGunu(yil, ay, 5), tutarKurus: tutar,
        kaynakTuru: "ICRA", kaynakAnahtar: `ICRA:${donem}:dosya:${ic.dosya_id}`, kaynakId: Number(ic.dosya_id), aciklama: ic.dosya_no ? `Dosya no: ${ic.dosya_no}` : null }, sonuc);
    }
    const kalanElleIcra = Math.max(0, bordroIcraToplamKurus - dosyaToplamKurus);
    if (kalanElleIcra > 0) await kaynakUpsert(c, { ...taban, tur: "ICRA", baslik: `${yil}/${iki(ay)} İcra / Nafaka Kesintisi`, alici: "İcra Daireleri",
      vadeTarihi: sonrakiAyGunu(yil, ay, 5), tutarKurus: kalanElleIcra, kaynakTuru: "ICRA", kaynakAnahtar: `ICRA:${donem}:toplam`, aciklama: "Dosyası girilmemiş bordro icra/nafaka kesintileri" }, sonuc);
  }

  // Tazminat ödemesi: Tazminat Bordrosu'ndaki net kıdem + net ihbar (arabuluculuk anlaşmasında kalemi olan hariç; o oradan ödenir).
  // Anlaşması olup ihbar kalemi yazılmamış kişinin ihbarı kendiliğinden eklenmez (çift ödeme olmasın), uyarı verilir.
  const arabKalemler = new Set((await tum<{ k: string }>(q,
    `SELECT DISTINCT k.tur || ':' || a.personel_id || ':' || COALESCE(a.bordro_donemi,to_char(COALESCE(a.anlasma_tarihi,a.basvuru_tarihi),'YYYY-MM')) AS k FROM arabuluculuk a JOIN arabuluculuk_kalem k ON k.arabuluculuk_id = a.id
      WHERE a.firma_id = :f AND a.personel_id IS NOT NULL AND a.durum IN ('ANLAŞMA', 'KAPANDI') AND k.tur IN ('KIDEM', 'IHBAR') AND k.tutar_kurus > 0
     UNION SELECT 'ANLASMA:' || personel_id || ':' || COALESCE(bordro_donemi,to_char(COALESCE(anlasma_tarihi,basvuru_tarihi),'YYYY-MM')) FROM arabuluculuk WHERE firma_id = :f AND personel_id IS NOT NULL AND durum IN ('ANLAŞMA', 'KAPANDI')`, { f: firmaId })).map((r) => r.k));
  const cikislar = await tum<{ id: number; personel_id: number; istihdam_id: number | null; cikis_tarihi: string; kidem_brut_kurus: number; kidem_damga_kurus: number; personel_ad: string; iban: string | null; ihbar_var: boolean; ihbar_net: string | null }>(q,
    `SELECT c.id, c.personel_id, c.istihdam_id, c.cikis_tarihi, c.kidem_brut_kurus, c.kidem_damga_kurus, p.ad || ' ' || p.soyad AS personel_ad, p.iban,
            (NOT c.ihbar_bordroya_yaz AND c.ihbar_kurus > 0) AS ihbar_var,
            (SELECT b.sonuc->'tazminat'->>'net' FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id
              WHERE b.personel_id = c.personel_id AND (b.istihdam_id IS NULL OR b.istihdam_id = c.istihdam_id) AND d.puantaj_no = 1 AND d.durum = 'KİLİTLİ'
                AND d.yil = extract(year FROM c.cikis_tarihi)::int AND d.ay = extract(month FROM c.cikis_tarihi)::int ORDER BY b.istihdam_id IS NULL LIMIT 1) AS ihbar_net
       FROM ${CIKISLAR_PG} c JOIN personel p ON p.id = c.personel_id
      WHERE p.firma_id = :f AND ((c.kidem_brut_kurus - c.kidem_damga_kurus) > 0 OR (NOT c.ihbar_bordroya_yaz AND c.ihbar_kurus > 0))`, { f: firmaId });
  const aylar = new Map([[donem, bordro]]); // kilitsiz ay kayıtlı satırdan değil güncel hesaptan okunur
  const gecerli = new Set<string>();
  for (const ck of cikislar) {
    const pid = Number(ck.personel_id), tarih = ck.cikis_tarihi.slice(0, 10), cikisAyi = tarih.slice(0, 7);
    let anahtar = `TAZMINAT:cikis:${ck.id}`;
    const planBul = () => tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar = :k", { f: firmaId, k: anahtar });
    let plan = await planBul();
    // Numara çakışması (eski sistemden taşınan arşiv): plan başka kişinin ya da kişinin başka çıkışınınsa bu çıkış ayrı anahtarla planlanır
    if (plan && (Number(plan.personel_id) !== pid || (plan.donem !== cikisAyi && cikislar.some((x) => x !== ck && Number(x.id) === Number(ck.id))))) {
      anahtar += `:${pid}:${cikisAyi}`;
      plan = await planBul();
    }
    // Yeniden işe girişte arşivlenen eski çıkış: yalnız kendi ayında planlanır, planı varsa güncel tutulur
    if (ck.istihdam_id != null && !plan && cikisAyi !== donem) continue;
    const kidem = arabKalemler.has(`KIDEM:${pid}:${cikisAyi}`) ? 0 : Math.max(0, Number(ck.kidem_brut_kurus) - Number(ck.kidem_damga_kurus));
    let ihbar = 0;
    if (ck.ihbar_var && arabKalemler.has(`ANLASMA:${pid}:${cikisAyi}`) && !arabKalemler.has(`IHBAR:${pid}:${cikisAyi}`)) {
      sonuc.farkUyarilari.push(`${ck.personel_ad}: arabuluculuk anlaşması var ama ihbar kalemi yok; Tazminat Bordrosu'ndaki ihbar ödemeye eklenmedi, kontrol edin.`);
    } else if (ck.ihbar_var && !arabKalemler.has(`IHBAR:${pid}:${cikisAyi}`)) {
      let net = ck.ihbar_net;
      if (net == null) {
        const [cy, ca] = cikisAyi.split("-").map(Number) as [number, number];
        if (!aylar.has(cikisAyi)) aylar.set(cikisAyi, await bordroGetir(q, firmaId, cy, ca));
        net = tazminatSonucu(cikisSatiri(aylar.get(cikisAyi)!.satirlar, pid, ck.istihdam_id)?.sonuc)?.net ?? null;
      }
      if (net == null && plan) { // neti bilinmiyor: var olan plan ne düşürülür ne iptal edilir
        sonuc.farkUyarilari.push(`${ck.personel_ad}: ihbar tazminatının neti hesaplanamadı (${cikisAyi} bordro satırı yok); ödeme planı değiştirilmedi.`);
        gecerli.add(anahtar);
        continue;
      }
      if (net == null) sonuc.farkUyarilari.push(`${ck.personel_ad}: ihbar tazminatının neti hesaplanamadı (${cikisAyi} bordro satırı yok); ödemeye eklenmedi.`);
      else ihbar = Math.max(0, kurusa(net));
    }
    if (kidem + ihbar <= 0) continue;
    gecerli.add(anahtar);
    await kaynakUpsert(c, { firmaId, personelId: pid, tur: "TAZMINAT", donem: cikisAyi, baslik: `${tazminatOdemeAdi(kidem, ihbar)} — ${ck.personel_ad}`, alici: ck.personel_ad,
      aliciIban: ibanTemizle(ck.iban), vadeTarihi: tarih, tutarKurus: kidem + ihbar, kaynakTuru: "CIKIS", kaynakAnahtar: anahtar,
      kaynakId: Number(ck.id), aciklama: `Çıkış: ${tarih.split("-").reverse().join(".")}` }, sonuc);
  }
  // Çıkış geri alındı, ihbar ücret bordrosuna geçti ya da arabuluculuğa yazıldı: eski plan kalırsa aynı tazminat iki kez ödenir
  for (const o of await tum<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar LIKE 'TAZMINAT:cikis:%' AND durum <> 'IPTAL' ORDER BY id FOR UPDATE", { f: firmaId })) {
    if (gecerli.has(o.kaynak_anahtar!)) continue;
    if (Number(o.odenen_kurus) > 0) {
      sonuc.farkUyarilari.push(`${o.baslik}: ${tlMetni(o.odenen_kurus)} TL ödenmiş ama Tazminat Bordrosu'nda karşılığı kalmamış (çıkış geri alınmış, ihbar ücret bordrosuna ya da arabuluculuğa geçmiş olabilir); kontrol edin.`);
      continue;
    }
    await calistir(q, "UPDATE finans_odeme SET durum = 'IPTAL', aciklama = :a, guncelleme = now() WHERE id = :id", { id: o.id, a: TAZMINAT_IPTAL_NOTU });
    await den(c, "finans_odeme", o.id, "GÜNCELLE", { durum: o.durum, aciklama: o.aciklama }, { durum: "IPTAL", aciklama: TAZMINAT_IPTAL_NOTU });
    sonuc.farkUyarilari.push(`${o.baslik}: ${tlMetni(o.tutar_kurus)} TL plan iptal edildi; Tazminat Bordrosu'nda ödenecek tutar kalmadı.`);
    sonuc.guncellenen++;
  }

  const arablar = await tum<{ id: number; personel_id: number | null; personel_ad: string | null; iban: string | null; basvurucu: string | null; basvuru_tarihi: string; arabulucu: string | null; buro_dosya_no: string | null;
    anlasma_tarihi: string | null; anlasma_tutar_kurus: number | null; odeme_vadesi: string | null; odeme_tarihi: string | null; bordro_donemi: string | null; arabulucu_ucret_payi: string | null; arabulucu_ucret_kurus: number | null }>(q,
    `SELECT a.*, CASE WHEN p.id IS NULL THEN NULL ELSE p.ad || ' ' || p.soyad END AS personel_ad, p.iban
       FROM arabuluculuk a LEFT JOIN personel p ON p.id = a.personel_id WHERE a.firma_id = :f AND a.durum IN ('ANLAŞMA', 'KAPANDI')`, { f: firmaId });
  for (const a of arablar) {
    const kisiAd = a.personel_ad ?? a.basvurucu ?? "Başvurucu";
    const pid = a.personel_id === null ? null : Number(a.personel_id);
    const vadeler = await tum<{ id: number; vade_tarihi: string; tutar_kurus: number; odeme_tarihi: string | null; aciklama: string | null }>(q,
      "SELECT id, vade_tarihi, tutar_kurus, odeme_tarihi, aciklama FROM arabuluculuk_vade WHERE arabuluculuk_id = :a ORDER BY sira, id", { a: a.id });
    if (vadeler.length > 0) {
      for (const [idx, v] of vadeler.entries()) {
        if (Number(v.tutar_kurus) <= 0) continue;
        await kaynakUpsert(c, { firmaId, personelId: pid, tur: "ARABULUCULUK", donem: a.bordro_donemi ?? v.vade_tarihi.slice(0, 7), baslik: `Arabuluculuk${vadeler.length > 1 ? ` (${idx + 1}/${vadeler.length})` : ""} — ${kisiAd}`,
          alici: kisiAd, aliciIban: ibanTemizle(a.iban), vadeTarihi: v.vade_tarihi, tutarKurus: Number(v.tutar_kurus), kaynakTuru: "ARABULUCULUK", kaynakAnahtar: `ARABULUCULUK:vade:${v.id}`, kaynakId: Number(v.id),
          aciklama: v.aciklama ?? (a.buro_dosya_no ? `Dosya: ${a.buro_dosya_no}` : null), hazirOdemeTarihi: v.odeme_tarihi }, sonuc);
      }
    } else if (Number(a.anlasma_tutar_kurus ?? 0) > 0) {
      const vadeTarihi = a.odeme_vadesi ?? a.anlasma_tarihi ?? a.basvuru_tarihi;
      await kaynakUpsert(c, { firmaId, personelId: pid, tur: "ARABULUCULUK", donem: a.bordro_donemi ?? vadeTarihi.slice(0, 7), baslik: `Arabuluculuk — ${kisiAd}`, alici: kisiAd, aliciIban: ibanTemizle(a.iban),
        vadeTarihi, tutarKurus: Number(a.anlasma_tutar_kurus), kaynakTuru: "ARABULUCULUK", kaynakAnahtar: `ARABULUCULUK:tek:${a.id}`, kaynakId: Number(a.id),
        aciklama: a.buro_dosya_no ? `Dosya: ${a.buro_dosya_no}` : null, hazirOdemeTarihi: a.odeme_tarihi }, sonuc);
    }
    const ucret = Number(a.arabulucu_ucret_kurus ?? 0);
    if (ucret > 0 && (a.arabulucu_ucret_payi === "İŞVEREN" || a.arabulucu_ucret_payi === "ORTAK")) {
      const isverenPayi = a.arabulucu_ucret_payi === "İŞVEREN" ? ucret : Math.round(ucret / 2);
      if (isverenPayi > 0) {
        const vade = vadeler[0]?.vade_tarihi ?? a.odeme_vadesi ?? a.anlasma_tarihi ?? a.basvuru_tarihi;
        await kaynakUpsert(c, { firmaId, personelId: pid, tur: "ARABULUCU_UCRET", donem: a.bordro_donemi ?? vade.slice(0, 7),
          baslik: `Arabulucu Ücreti (${a.arabulucu_ucret_payi === "ORTAK" ? "1/2 Ortak" : "1/1 İşveren"}) — ${kisiAd}`, alici: a.arabulucu || "Arabulucu", aliciIban: null, vadeTarihi: vade,
          tutarKurus: isverenPayi, kaynakTuru: "ARABULUCULUK", kaynakAnahtar: `ARABULUCU_UCRET:arab:${a.id}`, kaynakId: Number(a.id), aciklama: a.buro_dosya_no ? `Dosya: ${a.buro_dosya_no}` : null }, sonuc);
      }
    }
  }
}

function filtreWhere(f: FinansFiltre, izinliFirmalar: number[] | null): { where: string; p: Record<string, unknown> } {
  const kos: string[] = [];
  const p: Record<string, unknown> = {};
  if (f.firmaId != null) { kos.push("o.firma_id = :firmaId"); p.firmaId = f.firmaId; }
  else if (izinliFirmalar) { kos.push("o.firma_id = ANY(:izinli::bigint[])"); p.izinli = izinliFirmalar; }
  if (f.baslangic) { kos.push("o.vade_tarihi >= :baslangic::date"); p.baslangic = f.baslangic; }
  if (f.bitis) { kos.push("o.vade_tarihi <= :bitis::date"); p.bitis = f.bitis; }
  if (f.donem) { kos.push("o.donem = :donem"); p.donem = f.donem; }
  if (f.tur) { kos.push("o.tur = :tur"); p.tur = f.tur; }
  if (f.durum) { kos.push("o.durum = :durum"); p.durum = f.durum; }
  else if (f.sadeceAcik) kos.push("o.durum IN ('PLANLANDI', 'ONAYLANDI', 'KISMI')");
  return { where: kos.length ? `WHERE ${kos.join(" AND ")}` : "", p };
}

async function ozet(q: Sorgulayici, k: Kimlik, filtre: FinansFiltre): Promise<FinansOzeti> {
  if (filtre.firmaId != null && !firmaErisimi(k, filtre.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: filtre.firmaId });
  const bugun = filtre.bugun ?? istanbulBugun();
  const { where, p } = filtreWhere(filtre, firmaSuzgeci(k));
  const ham = (await tum<OdemeHam & { firma_kod: string; firma_unvan: string; personel_ad: string | null; hareket_sayisi: number }>(q,
    `SELECT o.*, f.kod AS firma_kod, f.unvan AS firma_unvan, CASE WHEN p.id IS NULL THEN NULL ELSE p.ad || ' ' || p.soyad END AS personel_ad,
            (SELECT count(*) FROM finans_hareket h WHERE h.odeme_id = o.id) AS hareket_sayisi
       FROM finans_odeme o JOIN firma f ON f.id = o.firma_id LEFT JOIN personel p ON p.id = o.personel_id
       ${where} ORDER BY o.vade_tarihi ASC, o.id ASC`, p)).map((r) => ({ ...r, hareket_sayisi: Number(r.hareket_sayisi) }));
  const satirlar: FinansOdemeSatiri[] = [];
  const kategoriMap = new Map<FinansOdemeTuru, FinansKategoriOzeti>(TUR_SIRASI.map((t) => [t, { tur: t, adet: 0, planlananKurus: 0, odenenKurus: 0, kalanKurus: 0 }]));
  const ayMap = new Map<string, FinansAyAkisi>();
  let toplamPlanlananKurus = 0, toplamOdenenKurus = 0, toplamKalanKurus = 0, gecikenKurus = 0, gecikenAdet = 0, buHaftaKurus = 0, buHaftaAdet = 0, onayliKurus = 0, ibanEksikAdet = 0;
  for (const r of ham) {
    const kalanKurus = r.durum === "IPTAL" ? 0 : Math.max(0, r.tutar_kurus - r.odenen_kurus);
    const kalanGun = gunFarki(bugun, r.vade_tarihi);
    const acik = r.durum !== "ODENDI" && r.durum !== "IPTAL" && kalanKurus > 0;
    const gecikti = acik && kalanGun < 0;
    satirlar.push({ id: r.id, firmaId: r.firma_id, firmaKod: r.firma_kod, firmaUnvan: r.firma_unvan, personelId: r.personel_id, personelAd: r.personel_ad, tur: r.tur, donem: r.donem, baslik: r.baslik,
      alici: r.alici, aliciIban: r.alici_iban, vadeTarihi: r.vade_tarihi, tutarKurus: r.tutar_kurus, odenenKurus: r.odenen_kurus, kalanKurus, durum: r.durum, odemeTarihi: r.odeme_tarihi, banka: r.banka,
      dekontNo: r.dekont_no, ...(r.odeme_kodu ? { odemeKodu: r.odeme_kodu } : {}), kaynakTuru: r.kaynak_turu, kaynakAnahtar: r.kaynak_anahtar, kaynakId: r.kaynak_id, aciklama: r.aciklama, kalanGun, gecikti, hareketSayisi: r.hareket_sayisi });
    if (r.durum === "IPTAL") continue;
    toplamPlanlananKurus += r.tutar_kurus; toplamOdenenKurus += r.odenen_kurus; toplamKalanKurus += kalanKurus;
    if (gecikti) { gecikenKurus += kalanKurus; gecikenAdet++; }
    else if (acik && kalanGun >= 0 && kalanGun <= 7) { buHaftaKurus += kalanKurus; buHaftaAdet++; }
    if (r.durum === "ONAYLANDI") onayliKurus += kalanKurus;
    if (acik && (r.tur === "TAZMINAT" || r.tur === "ARABULUCULUK" || r.tur === "ICRA") && !r.alici_iban) ibanEksikAdet++;
    const kat = kategoriMap.get(r.tur)!;
    kat.adet++; kat.planlananKurus += r.tutar_kurus; kat.odenenKurus += r.odenen_kurus; kat.kalanKurus += kalanKurus;
    const vadeAy = r.vade_tarihi.slice(0, 7);
    let akis = ayMap.get(vadeAy);
    if (!akis) { akis = { ay: vadeAy, planlananKurus: 0, odenenKurus: 0, kalanKurus: 0, dagilim: Object.fromEntries(TUR_SIRASI.map((t) => [t, 0])) as Record<FinansOdemeTuru, number> }; ayMap.set(vadeAy, akis); }
    akis.planlananKurus += r.tutar_kurus; akis.odenenKurus += r.odenen_kurus; akis.kalanKurus += kalanKurus; akis.dagilim[r.tur] += r.tutar_kurus;
  }
  const hareketler = await tum<FinansHareketSatiri>(q,
    `SELECT h.id, h.odeme_id AS "odemeId", o.firma_id AS "firmaId", f.kod AS "firmaAd", o.baslik AS "odemeBaslik", o.tur AS "odemeTur", h.tarih, h.tutar_kurus AS "tutarKurus",
            h.banka, h.odeme_kanali AS "odemeKanali", h.dekont_no AS "dekontNo", h.aciklama, h.kullanici, to_char(h.zaman, 'YYYY-MM-DD HH24:MI:SS') AS zaman
       FROM finans_hareket h JOIN finans_odeme o ON o.id = h.odeme_id JOIN firma f ON f.id = o.firma_id
       ${where} ORDER BY h.tarih DESC, h.id DESC LIMIT 500`, p);
  const uyarilar: string[] = [];
  if (gecikenAdet > 0) uyarilar.push(`${gecikenAdet} ödemenin vadesi geçmiş (${tlMetni(gecikenKurus)} TL).`);
  if (buHaftaAdet > 0) uyarilar.push(`Önümüzdeki 7 gün içinde ${buHaftaAdet} ödemenin vadesi geliyor (${tlMetni(buHaftaKurus)} TL).`);
  if (ibanEksikAdet > 0) uyarilar.push(`${ibanEksikAdet} açık tazminat/arabuluculuk/icra ödemesinde IBAN bilgisi eksik.`);
  return { bugun, toplamPlanlananKurus, toplamOdenenKurus, toplamKalanKurus, gecikenKurus, gecikenAdet, buHaftaKurus, buHaftaAdet, onayliKurus, satirlar,
    kategoriler: TUR_SIRASI.map((t) => kategoriMap.get(t)!), ayAkisi: [...ayMap.values()].sort((a, b) => a.ay.localeCompare(b.ay)), hareketler, uyarilar };
}

async function odemeBul(q: Sorgulayici, k: Kimlik, id: number): Promise<OdemeHam> {
  const o = await tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE id = :id", { id });
  if (!o) throw new HttpHatasi(404, "bulunamadi", "Finans ödemesi bulunamadı");
  if (!firmaErisimi(k, Number(o.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: o.firma_id });
  return o;
}

async function arabuluculukYansit(q: Sorgulayici, odeme: OdemeHam, yeniDurum: FinansOdemeDurumu, sonTarih: string | null): Promise<void> {
  if (odeme.kaynak_turu !== "ARABULUCULUK" || !odeme.kaynak_anahtar || odeme.kaynak_id == null) return;
  if (odeme.kaynak_anahtar.startsWith("ARABULUCULUK:vade:")) {
    const vade = await tek<{ id: number; arabuluculuk_id: number }>(q, "SELECT id, arabuluculuk_id FROM arabuluculuk_vade WHERE id = :id", { id: odeme.kaynak_id });
    if (!vade) return;
    const yeniVadeTarihi = yeniDurum === "ODENDI" ? sonTarih : null;
    await calistir(q, "UPDATE arabuluculuk_vade SET odeme_tarihi = :t WHERE id = :id", { t: yeniVadeTarihi, id: vade.id });
    const kalan = Number((await tek<{ c: number }>(q, "SELECT count(*) AS c FROM arabuluculuk_vade WHERE arabuluculuk_id = :a AND odeme_tarihi IS NULL", { a: vade.arabuluculuk_id }))!.c);
    const arab = await tek<{ durum: string }>(q, "SELECT durum FROM arabuluculuk WHERE id = :a", { a: vade.arabuluculuk_id });
    if (kalan === 0 && yeniVadeTarihi) {
      const son = (await tek<{ t: string | null }>(q, "SELECT MAX(odeme_tarihi) AS t FROM arabuluculuk_vade WHERE arabuluculuk_id = :a", { a: vade.arabuluculuk_id }))?.t ?? yeniVadeTarihi;
      await calistir(q, "UPDATE arabuluculuk SET odeme_tarihi = :t, durum = 'KAPANDI', guncelleme = now() WHERE id = :a", { t: son, a: vade.arabuluculuk_id });
    } else if (kalan > 0 && arab?.durum === "KAPANDI") {
      await calistir(q, "UPDATE arabuluculuk SET odeme_tarihi = NULL, durum = 'ANLAŞMA', guncelleme = now() WHERE id = :a", { a: vade.arabuluculuk_id });
    }
    return;
  }
  if (odeme.kaynak_anahtar.startsWith("ARABULUCULUK:tek:")) {
    const arab = await tek<{ durum: string }>(q, "SELECT durum FROM arabuluculuk WHERE id = :a", { a: odeme.kaynak_id });
    if (!arab) return;
    if (yeniDurum === "ODENDI" && sonTarih) await calistir(q, "UPDATE arabuluculuk SET odeme_tarihi = :t, durum = 'KAPANDI', guncelleme = now() WHERE id = :a", { t: sonTarih, a: odeme.kaynak_id });
    else if (arab.durum === "KAPANDI") await calistir(q, "UPDATE arabuluculuk SET odeme_tarihi = NULL, durum = 'ANLAŞMA', guncelleme = now() WHERE id = :a", { a: odeme.kaynak_id });
  }
}

async function hareketindenGuncelle(q: Sorgulayici, odeme: OdemeHam): Promise<void> {
  const oz = await tek<{ toplam: number | null; son_tarih: string | null }>(q, "SELECT SUM(tutar_kurus) AS toplam, MAX(tarih) AS son_tarih FROM finans_hareket WHERE odeme_id = :id", { id: odeme.id });
  const son = await tek<{ banka: string | null; dekont_no: string | null }>(q, "SELECT banka, dekont_no FROM finans_hareket WHERE odeme_id = :id ORDER BY tarih DESC, id DESC LIMIT 1", { id: odeme.id });
  const odenen = Number(oz?.toplam ?? 0);
  const yeniDurum: FinansOdemeDurumu = odenen >= odeme.tutar_kurus && odeme.tutar_kurus > 0 ? "ODENDI" : odenen > 0 ? "KISMI" : "PLANLANDI";
  const odemeTarihi = odenen > 0 ? oz?.son_tarih ?? null : null;
  await calistir(q, "UPDATE finans_odeme SET odenen_kurus = :odenen, durum = :durum, odeme_tarihi = :ot, banka = :banka, dekont_no = :dekont, guncelleme = now() WHERE id = :id",
    { id: odeme.id, odenen, durum: yeniDurum, ot: odemeTarihi, banka: son?.banka ?? null, dekont: son?.dekont_no ?? null });
  await arabuluculukYansit(q, odeme, yeniDurum, odemeTarihi);
}

async function hareketEkle(c: Ctx, odemeId: number, g: FinansHareketGirdi): Promise<number> {
  const ilk=await odemeBul(c.q,c.k,odemeId);
  if(ilk.donem) {const [y,a]=ilk.donem.split('-').map(Number);await c.q.query('SELECT pg_advisory_xact_lock($1,$2)',[ilk.firma_id,y!*12+a!]);}
  await c.q.query('SELECT id FROM finans_odeme WHERE id=$1 FOR UPDATE',[odemeId]);
  if (!tarihGecerliMi(g.tarih)) throw hata422("Ödeme tarihi geçersiz (YYYY-AA-GG)");
  if (!Number.isInteger(g.tutarKurus) || g.tutarKurus <= 0) throw hata422("Ödeme tutarı 0'dan büyük olmalı");
  const odeme = await odemeBul(c.q, c.k, odemeId);
  if (odeme.durum === "IPTAL") throw new HttpHatasi(409, "iptal", "İptal edilmiş ödemeye hareket eklenemez");
  if(odeme.personel_id!=null&&odeme.donem&&['TAZMINAT','ARABULUCULUK'].includes(odeme.tur)) {
    const [y,a]=odeme.donem.split('-').map(Number) as [number,number];
    await bordroGetir(c.q,odeme.firma_id,y,a,odeme.personel_id);
  }
  if(g.tutarKurus>odeme.tutar_kurus-odeme.odenen_kurus) throw hata422('Ödeme kalan borcu aşamaz');
  const dagilim=await maasDagilimi(c.q,odemeId);
  let esleme=g.maasDagilimi??[];
  if(dagilim.length) {
    if(!esleme.length && g.tutarKurus===dagilim.reduce((t,x)=>t+x.kalanKurus,0)) esleme=dagilim.filter(x=>x.kalanKurus>0).map(x=>({personelId:x.personelId,tutarKurus:x.kalanKurus}));
    if(new Set(esleme.map(x=>x.personelId)).size!==esleme.length||esleme.reduce((t,x)=>t+x.tutarKurus,0)!==g.tutarKurus) throw hata422('Kısmi maaş ödemesinde kişi tutarlarının toplamı ödeme tutarına eşit olmalı');
    for(const x of esleme) if(!Number.isSafeInteger(x.tutarKurus)||x.tutarKurus<=0||x.tutarKurus>(dagilim.find(d=>d.personelId===x.personelId)?.kalanKurus??0)) throw hata422('Maaş dağılımı kişinin kalan tutarını aşamaz');
  } else if(esleme.length) throw hata422('Bu ödeme maaş sütununa bağlı değil');
  const id = await ekleId(c.q, "INSERT INTO finans_hareket (odeme_id, tarih, tutar_kurus, banka, dekont_no, aciklama, kullanici,odeme_kanali) VALUES (:o, :t, :kr, :b, :d, :a, :u,:kanal)",
    { o: odemeId, t: g.tarih, kr: g.tutarKurus, b: g.banka?.trim() || null, d: g.dekontNo?.trim() || null, a: g.aciklama?.trim() || null, u: c.k.kullaniciAdi,kanal:g.odemeKanali??'FINANS_TALIMATI' });
  if(esleme.length) await c.q.query(`INSERT INTO finans_maas_esleme(hareket_id,personel_id,tutar_kurus) SELECT $1,p,t FROM unnest($2::bigint[],$3::bigint[]) AS u(p,t)`,[id,esleme.map(x=>x.personelId),esleme.map(x=>x.tutarKurus)]);
  await hareketindenGuncelle(c.q, odeme);
  await den(c, "finans_hareket", id, "EKLE", undefined, { odeme_id: odemeId, tarih: g.tarih, tutar_kurus: g.tutarKurus,odeme_kanali:g.odemeKanali??'FINANS_TALIMATI',maasDagilimi:esleme });
  return id;
}

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const tarihT = z.string().regex(TARIH_DESENI);
const turT = z.enum(["MAAS_1", "MAAS_2", "TAZMINAT", "ARABULUCULUK", "ARABULUCU_UCRET", "ICRA", "BES", "SGK", "MUHTASAR", "DIGER"]);
const durumT = z.enum(["PLANLANDI", "ONAYLANDI", "KISMI", "ODENDI", "IPTAL"]);
const filtreT = z.object({ firmaId: idT.nullable(), baslangic: tarihT.nullish(), bitis: tarihT.nullish(), donem: z.string().regex(DONEM_DESENI).nullish(), tur: turT.nullish(),
  durum: durumT.nullish(), sadeceAcik: z.boolean().optional(), bugun: tarihT.optional() }) as unknown as z.ZodType<FinansFiltre>;
const odemeGirdiT = z.object({ id: idT.optional(), firmaId: idT, personelId: idT.nullish(), tur: turT, donem: z.string().nullish(), baslik: z.string().max(300), alici: z.string().max(300).nullish(),
  aliciIban: z.string().max(60).nullish(), vadeTarihi: z.string(), tutarKurus: z.number().int(), durum: durumT.optional(), banka: z.string().max(100).nullish(), dekontNo: z.string().max(100).nullish(),
  aciklama: z.string().max(1000).nullish() }) as unknown as z.ZodType<FinansOdemeGirdi>;
const hareketT = z.object({ tarih: z.string(), tutarKurus: z.number().int().positive().max(1e13), banka: z.string().max(100).nullish(), dekontNo: z.string().max(100).nullish(), aciklama: z.string().max(1000).nullish(),odemeKanali:z.enum(['FINANS_TALIMATI','IK_MAAS_HESABI']).optional(),maasDagilimi:z.array(z.object({personelId:z.number().int().positive(),tutarKurus:z.number().int().positive().max(1e13)})).max(5000).optional() }) as unknown as z.ZodType<FinansHareketGirdi>;
const hedefDurumT = z.enum(["PLANLANDI", "ONAYLANDI", "IPTAL"]);

export async function maasDagilimi(q:Sorgulayici,odemeId:number):Promise<Array<{personelId:number;personelAd:string;kalanKurus:number}>> {
  const sutun=(await q.query<{personelId:number;personelAd:string;kalanKurus:number}>(`SELECT k.personel_id AS "personelId",p.ad||' '||p.soyad AS "personelAd",
    k.tutar_kurus-COALESCE(e.tutar,0)::bigint AS "kalanKurus"
    FROM maas_odeme_sutunu s JOIN maas_odeme_kalemi k ON k.sutun_id=s.id JOIN personel p ON p.id=k.personel_id
    LEFT JOIN (SELECT x.personel_id,h.odeme_id,SUM(x.tutar_kurus) AS tutar FROM finans_maas_esleme x JOIN finans_hareket h ON h.id=x.hareket_id GROUP BY x.personel_id,h.odeme_id) e
      ON e.personel_id=k.personel_id AND e.odeme_id=s.finans_odeme_id
    WHERE s.finans_odeme_id=$1 AND k.tutar_kurus>0 ORDER BY p.ad,p.soyad`,[odemeId])).rows;
  if(sutun.length)return sutun;
  const o=(await q.query<OdemeHam>('SELECT * FROM finans_odeme WHERE id=$1',[odemeId])).rows[0];
  if(!o||o.personel_id!=null||!o.donem||!/^MAAS_[12]:\d{4}-\d{2}$/.test(o.kaynak_anahtar??''))return [];
  const [y,a]=o.donem.split('-').map(Number) as [number,number];
  const ay=await odemeAyi(q,o.firma_id,y,a),arab=await arabuluculukBordroDahilKisiler(q,o.firma_id,y,a);
  const onceki=new Map((await q.query<{personel_id:number;tutar:number}>(`SELECT e.personel_id,SUM(e.tutar_kurus)::bigint AS tutar FROM finans_maas_esleme e JOIN finans_hareket h ON h.id=e.hareket_id WHERE h.odeme_id=$1 GROUP BY e.personel_id`,[odemeId])).rows.map(x=>[Number(x.personel_id),Number(x.tutar)]));
  const kisiler=ay.satirlar.filter(s=>!arab.has(s.personelId)).map(s=>({personelId:s.personelId,personelAd:s.ad,kalanKurus:(o.tur==='MAAS_1'?(s.birinciKurus??s.onerilenBirinciKurus):s.ikinciKurus)-(onceki.get(s.personelId)??0)})).filter(s=>s.kalanKurus>0);
  if(kisiler.reduce((t,x)=>t+x.kalanKurus,0)!==o.tutar_kurus-o.odenen_kurus) throw hata422('Maaş planı güncel kişi tutarlarıyla eşleşmiyor. Bordro ve ödeme planını kontrol edip Finans aktarımını yenileyin.');
  return kisiler;
}

export const finansKanallari = {
  async maasDagilimi(db:Havuz,k:Kimlik,a:unknown[]) { const id=dogrula(idT,a[0]); await odemeBul(db,k,id); return maasDagilimi(db,id); },
  ozet: async (db: Havuz, k: Kimlik, a: unknown[]): Promise<FinansOzeti> => ozet(db, k, dogrula(z.tuple([filtreT]), a)[0]),

  async senkronize(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<FinansSenkronSonucu> {
    const [firmaId, yil, ay] = dogrula(z.tuple([idT.nullable(), z.number().int().min(2000).max(2100), z.number().int().min(1).max(12)]), a);
    const sonuc: FinansSenkronSonucu = { eklenen: 0, guncellenen: 0, atlanan: 0, farkUyarilari: [] };
    return islem(db, async (q) => {
      const c: Ctx = { q, k, ip };
      let firmalar: number[];
      if (firmaId != null) {
        if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
        if (!(await tek(q, "SELECT 1 FROM firma WHERE id = :f", { f: firmaId }))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
        firmalar = [firmaId];
      } else firmalar = (await tum<{ id: number }>(q, "SELECT id FROM firma ORDER BY id")).map((r) => Number(r.id)).filter((f) => firmaErisimi(k, f));
      for (const f of firmalar) await firmaSenkronizeEt(c, f, yil, ay, sonuc);
      return sonuc;
    });
  },

  async kaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const g = dogrula(z.tuple([odemeGirdiT]), a)[0];
    const baslik = g.baslik.trim();
    if (!baslik) throw hata422("Ödeme başlığı yazın");
    if (!tarihGecerliMi(g.vadeTarihi)) throw hata422("Vade tarihi geçersiz (YYYY-AA-GG)");
    if (g.donem && !DONEM_DESENI.test(g.donem)) throw hata422("Dönem geçersiz (YYYY-AA)");
    if (g.tutarKurus < 0) throw hata422("Tutar 0 veya büyük kuruş olmalı");
    if (!firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: g.firmaId });
    return islem(db, async (q) => {
      const c: Ctx = { q, k, ip };
      if (!(await tek(q, "SELECT 1 FROM firma WHERE id = :f", { f: g.firmaId }))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
      if (g.personelId != null) {
        const p = await tek<{ firma_id: number }>(q, "SELECT firma_id FROM personel WHERE id = :p", { p: g.personelId });
        if (!p || Number(p.firma_id) !== g.firmaId) throw hata422("Seçilen personel bu firmaya ait değil");
      }
      const iban = ibanTemizle(g.aliciIban);
      const ortak = { p: g.personelId ?? null, tur: g.tur, donem: g.donem ?? null, baslik, alici: g.alici?.trim() || null, iban, vade: g.vadeTarihi, tutar: g.tutarKurus,
        banka: g.banka?.trim() || null, dekont: g.dekontNo?.trim() || null, aciklama: g.aciklama?.trim() || null };
      if (g.id) {
        const eski = await tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE id = :id FOR UPDATE", { id: g.id });
        if (!eski || Number(eski.firma_id) !== g.firmaId) throw new HttpHatasi(404, "bulunamadi", "Finans ödemesi bulunamadı");
        if(eski.kaynak_turu!=='ELLE'&&(g.tutarKurus!==eski.tutar_kurus||(g.personelId??null)!==eski.personel_id||(g.donem??null)!==eski.donem||g.tur!==eski.tur)) throw hata422('Kaynağa bağlı ödeme tutarı, personeli ve dönemi burada değiştirilemez; ilgili bordro veya arabulucu kaydını düzenleyin');
        if(eski.odenen_kurus>0&&(g.durum==='IPTAL'||g.tutarKurus<eski.odenen_kurus)) throw new HttpHatasi(409,'odeme-var','Önce gerçekleşen ödeme hareketlerini düzeltin');
        let durum = g.durum ?? eski.durum;
        if (eski.odenen_kurus > 0 && durum !== "IPTAL") durum = eski.odenen_kurus >= g.tutarKurus && g.tutarKurus > 0 ? "ODENDI" : "KISMI";
        await calistir(q, `UPDATE finans_odeme SET personel_id = :p, tur = :tur, donem = :donem, baslik = :baslik, alici = :alici, alici_iban = :iban, vade_tarihi = :vade, tutar_kurus = :tutar,
          durum = :durum, banka = :banka, dekont_no = :dekont, aciklama = :aciklama, guncelleme = now() WHERE id = :id`, { ...ortak, id: eski.id, durum });
        await den(c, "finans_odeme", eski.id, "GÜNCELLE", { tutar_kurus: eski.tutar_kurus, vade_tarihi: eski.vade_tarihi, durum: eski.durum }, { tutar_kurus: g.tutarKurus, vade_tarihi: g.vadeTarihi, durum });
        return eski.id;
      }
      const durum: FinansOdemeDurumu = g.durum && ["PLANLANDI", "ONAYLANDI", "IPTAL"].includes(g.durum) ? g.durum : "PLANLANDI";
      const id = await ekleId(q, `INSERT INTO finans_odeme (firma_id, personel_id, tur, donem, baslik, alici, alici_iban, vade_tarihi, tutar_kurus, odenen_kurus, durum, banka, dekont_no, kaynak_turu, aciklama)
        VALUES (:f, :p, :tur, :donem, :baslik, :alici, :iban, :vade, :tutar, 0, :durum, :banka, :dekont, 'ELLE', :aciklama)`, { ...ortak, f: g.firmaId, durum });
      await den(c, "finans_odeme", id, "EKLE", undefined, { baslik, tur: g.tur, tutar_kurus: g.tutarKurus });
      return id;
    });
  },

  async sil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [id] = dogrula(z.tuple([idT]), a);
    await islem(db, async (q) => {
      const eski = await odemeBul(q, k, id);
      if(eski.odenen_kurus>0) throw new HttpHatasi(409,'odeme-var','Ödeme hareketi olan plan silinemez; önce hareketleri düzeltin');
      await calistir(q, "DELETE FROM finans_odeme WHERE id = :id", { id });
      await den({ q, k, ip }, "finans_odeme", id, "SİL", eski, undefined);
    });
  },

  async durum(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [idler, durum] = dogrula(z.tuple([z.array(idT).max(2000), hedefDurumT]), a);
    return islem(db, async (q) => {
      let degisen = 0;
      for (const id of idler) {
        const m = await tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE id = :id", { id });
        if (!m || !firmaErisimi(k, Number(m.firma_id))) continue;
        if(durum==='IPTAL'&&m.odenen_kurus>0) throw new HttpHatasi(409,'odeme-var','Gerçekleşen ödeme varken plan iptal edilemez; önce hareketleri düzeltin');
        if (durum !== "IPTAL" && m.odenen_kurus > 0) continue;
        await calistir(q, "UPDATE finans_odeme SET durum = :d, guncelleme = now() WHERE id = :id", { d: durum, id });
        await den({ q, k, ip }, "finans_odeme", id, "GÜNCELLE", { durum: m.durum }, { durum });
        degisen++;
      }
      return degisen;
    });
  },

  async hareketEkle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [odemeId, g] = dogrula(z.tuple([idT, hareketT]), a);
    return islem(db, (q) => hareketEkle({ q, k, ip }, odemeId, g));
  },

  async hareketSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [hid] = dogrula(z.tuple([idT]), a);
    await islem(db, async (q) => {
      const h = await tek<{ id: number; odeme_id: number; tarih: string; tutar_kurus: number }>(q, "SELECT id, odeme_id, tarih, tutar_kurus FROM finans_hareket WHERE id = :id", { id: hid });
      if (!h) throw new HttpHatasi(404, "bulunamadi", "Ödeme hareketi bulunamadı");
      const odeme = await odemeBul(q, k, Number(h.odeme_id));
      await calistir(q, "DELETE FROM finans_hareket WHERE id = :id", { id: hid });
      await hareketindenGuncelle(q, odeme);
      await den({ q, k, ip }, "finans_hareket", hid, "SİL", h, undefined);
    });
  },

  async topluOde(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [idler, g] = dogrula(z.tuple([z.array(idT).max(2000), z.object({ tarih: z.string(), banka: z.string().max(100).nullish(), dekontNo: z.string().max(100).nullish(), aciklama: z.string().max(1000).nullish(),odemeKanali:z.enum(['FINANS_TALIMATI','IK_MAAS_HESABI']).optional() })]), a);
    if (!tarihGecerliMi(g.tarih)) throw hata422("Ödeme tarihi geçersiz (YYYY-AA-GG)");
    return islem(db, async (q) => {
      let adet = 0;
      for (const id of idler) {
        const m = await tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE id = :id", { id });
        if (!m || !firmaErisimi(k, Number(m.firma_id)) || m.durum === "IPTAL" || m.durum === "ODENDI") continue;
        const kalan = Math.max(0, m.tutar_kurus - m.odenen_kurus);
        if (kalan <= 0) continue;
        await hareketEkle({ q, k, ip }, id, { tarih: g.tarih, tutarKurus: kalan, banka: g.banka, dekontNo: g.dekontNo, aciklama: g.aciklama,odemeKanali:g.odemeKanali });
        adet++;
      }
      return adet;
    });
  },

  async maasListesi(db: Havuz, k: Kimlik, a: unknown[]): Promise<MaasListesiVerisi> {
    const [firmaId, yil, ay, odeme] = dogrula(z.tuple([idT, z.number().int().min(2000).max(2100), z.number().int().min(1).max(12), z.enum(["TUMU", "BIRINCI", "IKINCI"]).nullish()]), a);
    if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    const v = await maasListesi(db, firmaId, yil, ay, (odeme ?? "BIRINCI") as BankaOdemeTuru);
    // Alan izinleri: TC / IBAN-banka görme izni yoksa satırlardan ve banka özetinden çıkarılır (ödeme tutarları kalır).
    const tcYok = !izinVar(k, "alan.tc"), ibanYok = !izinVar(k, "alan.iban");
    if (!tcYok && !ibanYok) return v;
    return { ...v, ...(ibanYok ? { bankaOzeti: [] } : {}), satirlar: v.satirlar.map((s) => ({ ...s, ...(tcYok ? { tcKimlikNo: null } : {}), ...(ibanYok ? { iban: null, bankaAdi: null } : {}) })) };
  },
};

async function maasListesi(q: Sorgulayici, firmaId: number, yil: number, ay: number, odeme: BankaOdemeTuru): Promise<MaasListesiVerisi> {
  const donem = await bordroGetir(q, firmaId, yil, ay);
  const o = await odemeAyi(q, firmaId, yil, ay);
  const arabDahil = await arabuluculukBordroDahilKisiler(q, firmaId, yil, ay);
  const kisiler = new Map((await tum<{ id: number; sicil_no: string | null; tc_kimlik_no: string | null; banka_adi: string | null; iban: string | null; departman: string | null; isten_cikis: string | null; lokasyon_kod: string | null; lokasyon_ad: string | null }>(q,
    `SELECT p.id, p.sicil_no, p.tc_kimlik_no, p.banka_adi, p.iban, p.departman, p.isten_cikis, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad
       FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE p.firma_id = :f`, { f: firmaId })).map((p) => [Number(p.id), p]));
  let odenecekKisi = 0, odenecekToplamKurus = 0, hazirKisi = 0, hazirToplamKurus = 0, ibanSorunluKisi = 0, ibanSorunluKurus = 0, arabuluculukHaricKisi = 0, arabuluculukHaricKurus = 0, eksiFarkKisi = 0, sabitlenmemisKisi = 0;
  const bankaMap = new Map<string, MaasListesiGrupOzeti>(), subeMap = new Map<string, MaasListesiGrupOzeti>();
  const satirlar: MaasListesiSatiri[] = [];
  const odemeEtiketi = odeme === "BIRINCI" ? "1. ÖDEME" : odeme === "IKINCI" ? "2. ÖDEME" : "MAAŞ";
  const grupBiriktir = (map: Map<string, MaasListesiGrupOzeti>, ad: string, s: MaasListesiSatiri) => {
    let g = map.get(ad);
    if (!g) { g = { ad, kisiSayisi: 0, hazirSayisi: 0, sorunluSayisi: 0, birinciKurus: 0, ikinciKurus: 0, odenecekKurus: 0 }; map.set(ad, g); }
    g.kisiSayisi++;
    if (s.durum === "HAZIR") g.hazirSayisi++;
    if (s.durum === "IBAN_EKSIK" || s.durum === "IBAN_HATALI") g.sorunluSayisi++;
    g.birinciKurus += s.birinciKurus; g.ikinciKurus += Math.max(0, s.ikinciKurus); g.odenecekKurus += s.odenecekKurus;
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
    let durum: MaasListesiDurumu, durumNotu: string, odenecekKurus = 0;
    if (arabDahil.has(s.personelId)) { durum = "ARABULUCULUK"; durumNotu = "Arabuluculuk anlaşmasına dahil (ödemeye çıkmaz)"; arabuluculukHaricKisi++; arabuluculukHaricKurus += Math.max(0, hamTutar); }
    else if (odeme === "IKINCI" && ikinciKurus < 0) { durum = "EKSI_FARK"; durumNotu = s.cozulmemisEksi ? "2. ödeme farkı eksi (çözülmemiş)" : "2. ödeme farkı eksi (196 avans/karar var)"; eksiFarkKisi++; }
    else if (hamTutar <= 0) { durum = "SIFIR"; durumNotu = "Bu dilimde ödenecek tutar yok"; }
    else {
      odenecekKurus = hamTutar; odenecekKisi++; odenecekToplamKurus += hamTutar;
      if (ibanDurumu === "YOK") { durum = "IBAN_EKSIK"; durumNotu = "IBAN eksik"; ibanSorunluKisi++; ibanSorunluKurus += hamTutar; }
      else if (ibanDurumu === "HATALI") { durum = "IBAN_HATALI"; durumNotu = "IBAN kontrol hanesi hatalı"; ibanSorunluKisi++; ibanSorunluKurus += hamTutar; }
      else { durum = "HAZIR"; durumNotu = !birinciSabit && odeme !== "TUMU" ? "Ödemeye hazır (1. ödeme sabitlenmemiş)" : "Ödemeye hazır"; hazirKisi++; hazirToplamKurus += hamTutar; }
    }
    const satir: MaasListesiSatiri = { personelId: s.personelId, sicilNo: s.sicil || p?.sicil_no || "", adSoyad: s.ad, tcKimlikNo: p?.tc_kimlik_no ?? null, subeAdi: s.subeAdi,
      lokasyonAdi: p?.lokasyon_ad ? `${p.lokasyon_kod ?? ""} ${p.lokasyon_ad}`.trim() : "", departman: p?.departman ?? "", istenCikis: p?.isten_cikis ?? null, bankaAdi: p?.banka_adi?.trim() || null, iban, ibanDurumu,
      toplamNetKurus: s.sonNetKurus, birinciKurus, birinciSabit, ikinciKurus, odenecekKurus, durum, durumNotu, aciklama: `${yil}/${iki(ay)} ${odemeEtiketi}` };
    satirlar.push(satir);
    if (odenecekKurus > 0) { grupBiriktir(bankaMap, satir.bankaAdi ?? "(Banka Girilmemiş)", satir); grupBiriktir(subeMap, satir.subeAdi, satir); }
  }
  let finansBag: MaasListesiFinansBag | null = null;
  if (odeme === "BIRINCI" || odeme === "IKINCI") {
    const finTur: "MAAS_1" | "MAAS_2" = odeme === "BIRINCI" ? "MAAS_1" : "MAAS_2";
    const kayit = await tek<OdemeHam>(q, "SELECT * FROM finans_odeme WHERE firma_id = :f AND kaynak_anahtar = :k", { f: firmaId, k: `${finTur}:${yil}-${iki(ay)}` });
    if (kayit) finansBag = { id: kayit.id, tur: finTur, durum: kayit.durum, vadeTarihi: kayit.vade_tarihi, tutarKurus: kayit.tutar_kurus, odenenKurus: kayit.odenen_kurus, odemeTarihi: kayit.odeme_tarihi,
      banka: kayit.banka, dekontNo: kayit.dekont_no, farkKurus: odenecekToplamKurus - kayit.tutar_kurus };
  }
  const uyarilar: string[] = [];
  if (donem.durum !== "KİLİTLİ") uyarilar.push("Bordro kilitli değil; liste taslak bordrodan hesaplandı.");
  if (odeme !== "TUMU" && sabitlenmemisKisi > 0) uyarilar.push(odeme === "BIRINCI" ? `${sabitlenmemisKisi} personelin 1. ödemesi henüz sabitlenmedi (önerilen tutar gösteriliyor).` : `${sabitlenmemisKisi} personelin 1. ödemesi sabitlenmediği için 2. ödeme tahmini gösteriliyor.`);
  if (ibanSorunluKisi > 0) uyarilar.push(`${ibanSorunluKisi} kişinin IBAN bilgisi eksik veya hatalı (${tlYazi(ibanSorunluKurus)} TL).`);
  if (arabuluculukHaricKisi > 0) uyarilar.push(`${arabuluculukHaricKisi} kişinin ${yil}/${iki(ay)} bordrosu arabuluculuk anlaşmasına dahil olduğu için ödemeye çıkarılmadı (${tlYazi(arabuluculukHaricKurus)} TL).`);
  if (eksiFarkKisi > 0) uyarilar.push(`${eksiFarkKisi} kişide 2. ödeme farkı eksi olduğu için ödemeye alınmadı.`);
  if (finansBag && finansBag.farkKurus !== 0) uyarilar.push(`Finans Ödeme Planı (${tlYazi(finansBag.tutarKurus)} TL) ile güncel maaş listesi (${tlYazi(odenecekToplamKurus)} TL) arasında ${tlYazi(Math.abs(finansBag.farkKurus))} TL fark var; Finans'a Aktar ile güncelleyin.`);
  const sirala = (a: MaasListesiGrupOzeti, b: MaasListesiGrupOzeti) => b.odenecekKurus - a.odenecekKurus || a.ad.localeCompare(b.ad, "tr");
  return { firmaId, yil, ay, odemeTuru: odeme, bordroDurum: donem.durum, odenecekKisi, odenecekToplamKurus, hazirKisi, hazirToplamKurus, ibanSorunluKisi, ibanSorunluKurus, arabuluculukHaricKisi, arabuluculukHaricKurus,
    eksiFarkKisi, sabitlenmemisKisi, finansBag, bankaOzeti: [...bankaMap.values()].sort(sirala), subeOzeti: [...subeMap.values()].sort(sirala), satirlar, uyarilar };
}

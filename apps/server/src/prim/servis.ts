/**
 * Prim Modülü (PG migration 0029): ayın girdilerini okur, motorla hesaplar, elle değişiklik, kadro, parametre dönemi, sayım borcu ve bordroya öneri.
 *  - Çalışma ay bazındadır ve BÜTÜN firmaları kapsar (kapı: rpc/prim.ts tüm firmalara yetki ister).
 *  - Ekrandaki tutar her zaman girdilerden yeniden hesaplanır; `prim_sonuc` yalnız gönderilen sürümün değişmez dökümüdür.
 *  - Gönderilmiş ayda girdi değişirse çalışma TASLAK'a döner; bordrodaki tutar yeni sürüm onaylanana kadar değişmez.
 *  - Sayım borcu bordro ONAYINDA düşer, onay geri alınınca (ya da yeni sürüm yerine geçince) döner: `kancaKaydet("prim", …)`.
 */
import type { Istemci } from "@bordro/db-pg";
import { aydakiDonemler, ayAraligi } from "@bordro/db/bordro-saf";
import { sade } from "@bordro/db/ice-alanlar";
import type {
  OneriDurumu, PrimAyi, PrimDegisenHucre, PrimDegisikligi, PrimEslesmeyen, PrimGirisOzeti, PrimGorevGirdisi, PrimGorevKaydi, PrimHucreSonucu, PrimKisiMagazasi, PrimKisiSatiri, PrimKontrolu, PrimLokasyonGrubu, PrimMagazaGirdisi, PrimKotaDenemesi, PrimMagazaSatiri, PrimMudursuzMagaza, PrimOdemeDagitimGirdisi, PrimOdemeHedefi, PrimOdemeSatiri, PrimOnizleme, PrimOzelSatisSatiri, PrimOzeti, PrimParametreDonemi, PrimRotasyonUyarisi, PrimRotasyonYeri, PrimSatirTuru, PrimSayimHareketi, PrimAlanMuduru, PrimBolgeMagazaOzeti, PrimDestekMagaza,
} from "@bordro/db/tipler";
import {
  basamak, belgeOrtalamasi, bolgeOzeti, gecerliMagazaYuzdesi, kisiselYuzde, magazaYuzdesi, PRIM_BASLANGIC, primHesapla, primParametreHatasi, D,
  type PrimElle, type PrimGorevi, type PrimKisi, type PrimMagaza, type PrimMagazaTuru, type PrimParametre, type PrimSatis,
} from "@bordro/motor";
import { kancaKaydet, oner, oneriGeriCek, type ModulOnerisi, type Yapan } from "../bordro/modul-onerisi.js";
import { calismaOzeti } from "../rpc/prim-calisma.js";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import type { PrimAyModu, PrimDuzenlemeAlani, PrimBolgeGrubu, PrimBolgeAktarimSonucu } from "@bordro/db/tipler";

type Q = Pick<Istemci, "query">;
export const PRIM_KALEMI = "TEŞVİK PRİMİ";
const BASLANGIC_DONEMI = "2026-08";
const donemMetni = (yil: number, ay: number) => `${yil}-${String(ay).padStart(2, "0")}`;
const n = (v: unknown): number => Number(v);
const nn = (v: unknown): number | null => (v == null ? null : Number(v));

/* ---- Parametre dönemleri ---- */
interface ParametreDb { gecerlilik: string; deger: PrimParametre; surum: number; guncelleyen: string; guncelleme: Date }
const parametreDb = async (q: Q) => (await q.query<ParametreDb>("SELECT gecerlilik, deger, surum, guncelleyen, guncelleme FROM prim_parametre ORDER BY gecerlilik")).rows;
const gecerli = (l: ParametreDb[], donem: string): { gecerlilik: string; deger: PrimParametre; surum: number } =>
  l.filter((x) => x.gecerlilik <= donem).at(-1) ?? { gecerlilik: BASLANGIC_DONEMI, deger: PRIM_BASLANGIC, surum: 0 };

/** Anahtar sırasından bağımsız karşılaştırma metni (JSONB anahtar sırasını değiştirir). */
const kanonik = (v: unknown): string => JSON.stringify(v, (_a, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

const onayliAylar = async (q: Q) => (await q.query<{ yil: number; ay: number }>(
  "SELECT DISTINCT c.yil, c.ay FROM prim_calisma c JOIN modul_onerisi o ON o.kaynak_modul = 'prim' AND o.kaynak_id = c.id AND o.durum = 'onaylandi'")).rows.map((r) => donemMetni(r.yil, r.ay));

export async function parametreDonemleri(q: Q): Promise<PrimParametreDonemi[]> {
  const l = await parametreDb(q), onayli = await onayliAylar(q);
  const donemler: PrimParametreDonemi[] = l.map((x) => ({ gecerlilik: x.gecerlilik, deger: x.deger, surum: x.surum, guncelleyen: x.guncelleyen, guncelleme: x.guncelleme.toISOString(), kilitli: false }));
  if (!donemler.some((d) => d.gecerlilik <= BASLANGIC_DONEMI)) donemler.unshift({ gecerlilik: BASLANGIC_DONEMI, deger: PRIM_BASLANGIC, surum: 0, guncelleyen: "", guncelleme: null, kilitli: false });
  for (const d of donemler) d.kilitli = onayli.some((o) => gecerli(l, o).gecerlilik === d.gecerlilik);
  return donemler;
}

/** Simülasyon: verilen parametre değerleri ve kota denemesiyle ayın toplamı, kişi ve mağaza sonuçları. Kayıt değiştirmez. */
export async function onizle(q: Q, yil: number, ay: number, deger: PrimParametre, kota?: PrimKotaDenemesi): Promise<PrimOnizleme> {
  const hata = primParametreHatasi(deger);
  if (hata) throw new HttpHatasi(422, "gecersiz-girdi", hata);
  const a = await ayGetir(q, yil, ay, deger, kota);
  return {
    toplamKurus: a.ozet.toplamKurus, netKurus: a.ozet.netKurus, primliSayisi: a.ozet.primliSayisi, magazalar: a.magazalar.map((m) => ({ id: m.id, yuzde: m.yuzde })),
    kisiler: a.kisiler.map((k) => {
      const kotali = k.magazalar.filter((m) => m.kotaKurus > 0), t = kotali.reduce((s, m) => s + m.kotaKurus, 0);
      return { personelId: k.personelId, netKurus: k.sonuc.netKurus, basari: t ? kisiselYuzde(kotali.reduce((s, m) => s + m.netKurus, 0), t).toNumber() : null };
    }),
  };
}

/** Dönem yazar ya da yeni dönem açar. Ödemesi onaylanmış bir ayın hesabını değiştirecekse reddeder (geçmiş ay sessizce değişmez). */
export async function parametreKaydet(q: Istemci, gecerlilik: string, deger: PrimParametre, surum: number, y: Yapan): Promise<{ etkilenen: string[] }> {
  const hata = primParametreHatasi(deger);
  if (hata) throw new HttpHatasi(422, "gecersiz-girdi", hata);
  await q.query("LOCK TABLE prim_parametre IN SHARE ROW EXCLUSIVE MODE");
  const once = await parametreDb(q), eski = once.find((x) => x.gecerlilik === gecerlilik);
  if ((eski?.surum ?? 0) !== surum) throw new HttpHatasi(409, "surum-cakismasi", "Bu dönemin değerleri başka biri tarafından değiştirilmiş; ekranı yenileyin");
  await q.query(`INSERT INTO prim_parametre (gecerlilik, deger, guncelleyen) VALUES ($1,$2,$3)
    ON CONFLICT (gecerlilik) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen = EXCLUDED.guncelleyen, guncelleme = now(), surum = prim_parametre.surum + 1`, [gecerlilik, JSON.stringify(deger), y.kullanici]);
  const sonra = await parametreDb(q);
  const calismalar = (await q.query<{ id: number; yil: number; ay: number; durum: string }>("SELECT id, yil, ay, durum FROM prim_calisma c WHERE NOT EXISTS (SELECT 1 FROM prim_ay_yalitim y WHERE y.calisma_id=c.id) ORDER BY yil, ay")).rows;
  const onayli = new Set(await onayliAylar(q)), etkilenen: string[] = [];
  for (const c of calismalar) {
    const d = donemMetni(c.yil, c.ay);
    if (kanonik(gecerli(once, d).deger) === kanonik(gecerli(sonra, d).deger)) continue;
    if (onayli.has(d)) throw new HttpHatasi(409, "donem-odendi", `${c.ay}/${c.yil} primleri bu değerlerle bordroda onaylandı; değerleri sonraki bir aydan başlatın ya da önce o ayın onayını geri alın`);
    etkilenen.push(d);
    if (c.durum === "GÖNDERİLDİ") await q.query("UPDATE prim_calisma SET durum = 'TASLAK' WHERE id = $1", [c.id]);
  }
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_parametre", kayitId: Number(gecerlilik.replace("-", "")), islem: eski ? "GÜNCELLE" : "EKLE", olay: "PRIM_PARAMETRE", eski: eski ? { gecerlilik, deger: eski.deger } : undefined, yeni: { gecerlilik, deger }, ip: y.ip });
  return { etkilenen };
}

/* ---- Çalışma ---- */
export interface Calisma { id: number; yil: number; ay: number; durum: "TASLAK" | "GÖNDERİLDİ"; surum: number; sayim_kesintisi: boolean | null; kadro_zamani: Date | null; lokasyon_grup_id: number | null }
const calismaBul = async (q: Q, yil: number, ay: number, kilitle = false): Promise<Calisma | null> => {
  const r = (await q.query<Calisma>(`SELECT id, yil, ay, durum, surum, sayim_kesintisi, kadro_zamani, lokasyon_grup_id FROM prim_calisma WHERE yil = $1 AND ay = $2${kilitle ? " FOR UPDATE" : ""}`, [yil, ay])).rows[0];
  return r ? { ...r, id: n(r.id), lokasyon_grup_id: nn(r.lokasyon_grup_id) } : null;
};
/** Ayın çalışmasını (yoksa açarak) kilitler; gönderilmişse değişiklik yapıldığı için TASLAK'a döndürür. */
export async function calismaDuzenle(q: Istemci, yil: number, ay: number, y: Yapan, alan: PrimDuzenlemeAlani = "veriler"): Promise<Calisma> {
  await q.query("INSERT INTO prim_calisma (yil, ay, olusturan) VALUES ($1,$2,$3) ON CONFLICT (yil, ay) DO NOTHING", [yil, ay, y.kullanici]);
  const c = (await calismaBul(q, yil, ay, true))!;
  await ayAlaniAcik(q, c.id, alan);
  // Aynı ayda RR altında bekleyen ikinci yazarın eski girdilerle devam etmesini önler.
  await q.query("UPDATE prim_calisma SET durum=durum WHERE id=$1", [c.id]);
  if (c.durum === "GÖNDERİLDİ") { await q.query("UPDATE prim_calisma SET durum = 'TASLAK' WHERE id = $1", [c.id]); c.durum = "TASLAK"; }
  return c;
}

/* ---- Operasyon / lokasyon grubu kapsamı ---- */
async function lokasyonGruplariniGetir(q: Q): Promise<PrimLokasyonGrubu[]> {
  const r = await q.query<{ id: number; tip_kod: string; tip_ad: string; kod: string; ad: string; uye_sayisi: string }>(
    `WITH RECURSIVE agac(kok_id, grup_id) AS (
       SELECT id, id FROM lokasyon_grup WHERE aktif = 1
       UNION ALL
       SELECT a.kok_id, g.id FROM agac a JOIN lokasyon_grup g ON g.ust_id = a.grup_id WHERE g.aktif = 1
     )
     SELECT g.id, t.kod AS tip_kod, t.ad AS tip_ad, g.kod, g.ad,
            (SELECT COUNT(DISTINCT u.lokasyon_id) FROM agac a JOIN lokasyon_grup_uye u ON u.grup_id = a.grup_id WHERE a.kok_id = g.id) AS uye_sayisi
       FROM lokasyon_grup g
       JOIN lokasyon_tipi t ON t.id = g.tip_id
      WHERE t.gruplamali = 1 AND t.aktif = 1 AND g.aktif = 1
      ORDER BY CASE WHEN t.kod = 'OPERASYON' THEN 0 ELSE 1 END, t.sira, g.id`);
  return r.rows.map((x) => ({ id: n(x.id), tipKod: x.tip_kod, tipAd: x.tip_ad, kod: x.kod, ad: x.ad, uyeSayisi: n(x.uye_sayisi) }));
}
async function lokasyonGrupUyeleri(q: Q, grupId: number): Promise<Set<number>> {
  const r = await q.query<{ lokasyon_id: number }>(
    `WITH RECURSIVE alt(id) AS (
       SELECT $1::bigint
       UNION ALL
       SELECT g.id FROM lokasyon_grup g JOIN alt ON g.ust_id = alt.id WHERE g.aktif = 1
     )
     SELECT DISTINCT u.lokasyon_id FROM lokasyon_grup_uye u JOIN alt ON alt.id = u.grup_id`, [grupId]);
  return new Set(r.rows.map((x) => n(x.lokasyon_id)));
}
async function lokasyonGrubuDogrula(q: Q, grupId: number): Promise<void> {
  const ok = (await q.query(
    `SELECT 1 FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id = g.tip_id
      WHERE g.id = $1 AND g.aktif = 1 AND t.aktif = 1 AND t.gruplamali = 1`, [grupId])).rows[0];
  if (!ok) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen lokasyon grubu bulunamadı veya pasif");
  if ((await lokasyonGrupUyeleri(q, grupId)).size === 0) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen grupta henüz lokasyon tanımlı değil; önce Lokasyonlar > Gruplama ekranından bu gruba lokasyon ekleyin");
  }
}
async function varsayilanMagazaGrubu(q: Q): Promise<number | null> {
  const r = (await q.query<{ id: number }>(
    `SELECT g.id FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id = g.tip_id
      WHERE t.kod = 'OPERASYON' AND g.kod = 'MAGAZA_OP' AND g.aktif = 1 AND t.aktif = 1 LIMIT 1`)).rows[0];
  if (!r) return null;
  const gid = n(r.id);
  return (await lokasyonGrupUyeleri(q, gid)).size > 0 ? gid : null;
}

/** Ayın prim kapsam lokasyon grubunu seçer (null = tüm lokasyonlar). */
export async function kapsamSecimi(q: Istemci, yil: number, ay: number, lokasyonGrupId: number | null, y: Yapan): Promise<void> {
  if (lokasyonGrupId !== null) await lokasyonGrubuDogrula(q, lokasyonGrupId);
  const c = await calismaDuzenle(q, yil, ay, y);
  await q.query("UPDATE prim_calisma SET lokasyon_grup_id = $2 WHERE id = $1", [c.id, lokasyonGrupId]);
  await kaynakBaglaminiYenile(q, yil, ay, { ...c, lokasyon_grup_id: lokasyonGrupId }, y);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_KAPSAM", eski: { lokasyonGrupId: c.lokasyon_grup_id }, yeni: { lokasyonGrupId }, ip: y.ip });
}

/* ---- Ay çalışanları ---- */
export interface AyKisisi { id: number; firmaId: number; firmaAd: string; ad: string; sicil: string; saticiKodu: string; kisiAnahtari: string; lokasyonId: number | null; lokasyonAd: string | null; bordroda: boolean; iseGiris: string }
/** Bütün personel kayıtları; `bordroda`: o ay en az bir gün çalışan (bordro satırı olacak) kayıt. */
export async function kisiler(q: Q, yil: number, ay: number): Promise<AyKisisi[]> {
  const bas = `${donemMetni(yil, ay)}-01`;
  return (await q.query<{ id: number; firma_id: number; firma_ad: string; ad: string; soyad: string; sicil_no: string | null; satici_kodu: string | null; kisi_id: number | null; lokasyon_id: number | null; lokasyon_ad: string | null; bordroda: boolean; ise_giris: string }>(
    `SELECT p.id, p.firma_id, COALESCE(NULLIF(f.kisa_kod, ''), f.kod) AS firma_ad, p.ad, p.soyad, p.sicil_no, p.satici_kodu, p.kisi_id, p.lokasyon_id, l.ad AS lokasyon_ad, to_char(p.ise_giris, 'YYYY-MM-DD') AS ise_giris,
            ((p.ise_giris < $1::date + interval '1 month' AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date))
             OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris < $1::date + interval '1 month' AND (g.isten_cikis IS NULL OR g.isten_cikis >= $1::date))) AS bordroda
       FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id ORDER BY p.id`, [bas])).rows
    .map((r) => ({ id: n(r.id), firmaId: n(r.firma_id), firmaAd: r.firma_ad, ad: `${r.ad} ${r.soyad}`.trim(), sicil: r.sicil_no?.trim() ?? "", saticiKodu: r.satici_kodu?.trim() ?? "", kisiAnahtari: r.kisi_id == null ? `p${r.id}` : `k${r.kisi_id}`, lokasyonId: nn(r.lokasyon_id), lokasyonAd: r.lokasyon_ad ?? null, bordroda: r.bordroda, iseGiris: r.ise_giris }));
}
const kodAnahtarlari = (kod: string): string[] => {
  const t = kod.trim().toLocaleUpperCase("tr");
  if (!t) return [];
  const s = t.replace(/^0+(?=\d)/, "");
  return s !== t ? [t, s] : [t];
};
/** Satıcı kodu / sicil eşleşmesi (büyük-küçük harf ve baştaki sıfırları tolere eder). */
export function sicilBul(harita: Map<string, AyKisisi>, kod: string): AyKisisi | undefined {
  for (const k of kodAnahtarlari(kod)) {
    const b = harita.get(k);
    if (b) return b;
  }
  return undefined;
}
/** Satıcı kodu / sicil → o ayki personel kaydı. `saticiKodu` eşleşmesi aynı anahtardaki `sicil` eşleşmesinin önüne geçer. */
export function sicilHaritasi(l: AyKisisi[]): Map<string, AyKisisi> {
  const h = new Map<string, AyKisisi>();
  const tercih = (yeni: AyKisisi, eski: AyKisisi | undefined) =>
    !eski || (yeni.bordroda && !eski.bordroda) || (yeni.bordroda === eski.bordroda && (yeni.iseGiris > eski.iseGiris || (yeni.iseGiris === eski.iseGiris && yeni.id > eski.id)));
  for (const k of l) {
    for (const a of kodAnahtarlari(k.sicil)) if (tercih(k, h.get(a))) h.set(a, k);
  }
  const saticiHarita = new Map<string, AyKisisi>();
  for (const k of l) {
    for (const a of kodAnahtarlari(k.saticiKodu)) if (tercih(k, saticiHarita.get(a))) saticiHarita.set(a, k);
  }
  for (const [kod, k] of saticiHarita) h.set(kod, k);
  return h;
}

/** Unvandan prim görevi. Müdür yardımcısı ve alan müdürü (AÇIK) prim almayan görev sayılır; ekrandan elle değiştirilebilir. */
export function gorevBul(unvan: string, magazada: boolean): PrimGorevi {
  const s = sade(unvan);
  if (/bolge/.test(s) && /mudur|sorumlu|yonetici/.test(s)) return "BOLGE";
  if (/yardimci|alan mudur/.test(s)) return /satis|kasa|kasiyer|depo/.test(s) && !/mudur/.test(s) && magazada ? gorevBul(s.replace(/yardimci\S*/g, ""), magazada) : "DIGER";
  if (/magaza mudur|magaza sorumlu/.test(s) || (/mudur/.test(s) && magazada)) return "MUDUR";
  if (!magazada) return /satis (temsilci|danisman|eleman|personel)/.test(s) ? "SATIS" : "DIGER";
  if (/kasa|kasiyer/.test(s)) return "KASA";
  if (/depo/.test(s)) return "DEPO";
  return /satis|danisman/.test(s) ? "SATIS" : "DIGER";
}

export interface GecmisGorevKaydi {
  tarih: string; // YYYY-MM-DD
  tur: "GİRİŞ" | "GÖREV";
  orgGorevId: number | null;
  orgGorevAd: string | null;
  primRolu: PrimGorevi | null;
  yeniDeger: string | null;
}

export interface CozulmusAyGorevi {
  gorev: PrimGorevi;
  unvan: string;
  primGunu: number;
}

/**
 * Bir personelin ilgili aydaki tarihli görev geçmişinden prim görev satırlarını çözer.
 * - `org_gorev.prim_rolu` doluysa doğrudan kullanılır, boşsa `gorevBul` tahmini yapılır.
 * - Ay içinde görev değişikliği varsa prim günü takvim günü oranıyla bölünür (son parça kalanı alır).
 */
export function ayGorevleriniCoz(
  yil: number,
  ay: number,
  toplamPrimGunu: number,
  magazada: boolean,
  varsayilan: { unvan: string; primRolu: PrimGorevi | null },
  gecmis: GecmisGorevKaydi[],
): CozulmusAyGorevi[] {
  const ayGunSayisi = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
  const aySon = `${yil}-${String(ay).padStart(2, "0")}-${String(ayGunSayisi).padStart(2, "0")}`;
  const secim = (k: GecmisGorevKaydi) => ({
    unvan: k.orgGorevAd ?? k.yeniDeger ?? varsayilan.unvan,
    primRolu: k.primRolu,
  });

  // Ay başı görevi: tarih <= ayBas olan son GÖREV (yoksa görev bilgisi taşıyan son GİRİŞ).
  let baslangic: { unvan: string; primRolu: PrimGorevi | null } | null = null;
  for (let i = gecmis.length - 1; i >= 0; i--) {
    const g = gecmis[i]!;
    if (g.tarih > ayBas) continue;
    if (g.tur === "GÖREV" || (g.tur === "GİRİŞ" && (g.orgGorevId !== null || g.primRolu !== null))) {
      baslangic = secim(g);
      break;
    }
  }

  // Ay içi görev değişiklikleri: ayBas < tarih <= aySon, aynı günde birden çok kayıt varsa sonuncusu alınır.
  const gunHarita = new Map<string, GecmisGorevKaydi>();
  for (const g of gecmis) {
    if (g.tur === "GÖREV" && g.tarih > ayBas && g.tarih <= aySon) {
      gunHarita.set(g.tarih, g);
    }
  }
  const degisimler = [...gunHarita.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  // Hiç geçmiş yoksa (ya da yalnız ay başı dışı GİRİŞ varsa) güncel kart kullanılır.
  if (!degisimler.length) {
    const sec = baslangic ?? varsayilan;
    const gorev = sec.primRolu ?? gorevBul(sec.unvan, magazada);
    return [{ gorev, unvan: sec.unvan, primGunu: toplamPrimGunu }];
  }

  // Ay başı görevi hiç bulunamadıysa (ör. eski kayıtlar olmadan ilk GÖREV ay içinde girildiyse) güncel kart değilse ilk öncesi varsayılan kalır.
  const ilk = baslangic ?? varsayilan;
  const hamParcalar: Array<{ gun: number; unvan: string; primRolu: PrimGorevi | null }> = [];
  let oncekiGun = 1;
  let aktif = ilk;
  for (const [tarih, kayit] of degisimler) {
    const degisimGunu = Number(tarih.slice(8, 10));
    const sure = degisimGunu - oncekiGun;
    if (sure > 0) hamParcalar.push({ gun: sure, ...aktif });
    aktif = secim(kayit);
    oncekiGun = degisimGunu;
  }
  const sonSure = ayGunSayisi - oncekiGun + 1;
  if (sonSure > 0) hamParcalar.push({ gun: sonSure, ...aktif });

  // Unvan değişikliği prim rolünü değiştirmiyorsa yeni bir hak ediş oluşturmaz.
  const parcalar: Array<{ gun: number; gorev: PrimGorevi; unvan: string }> = [];
  for (const h of hamParcalar) {
    const gorev = h.primRolu ?? gorevBul(h.unvan, magazada);
    const son = parcalar.at(-1);
    if (son && son.gorev === gorev) { son.gun += h.gun; son.unvan = h.unvan; }
    else parcalar.push({ gun: h.gun, gorev, unvan: h.unvan });
  }
  if (parcalar.length === 1) return [{ gorev: parcalar[0]!.gorev, unvan: parcalar[0]!.unvan, primGunu: toplamPrimGunu }];

  const toplamTakvim = parcalar.reduce((t, x) => t + x.gun, 0) || ayGunSayisi;
  let dagitilan = 0;
  return parcalar.map((p, i) => {
    const primGunu = i === parcalar.length - 1
      ? Math.max(0, toplamPrimGunu - dagitilan)
      : Math.round((toplamPrimGunu * p.gun) / toplamTakvim);
    dagitilan += primGunu;
    return { gorev: p.gorev, unvan: p.unvan, primGunu };
  });
}

/** Eski kadrolardaki yalnız unvan yüzünden bölünmüş otomatik müdürlükleri okurken de birleştirir. */
export function otomatikMudurGorevleriniBirlestir<T extends PrimGorevKaydi>(gorevler: T[]): T[] {
  const sonuc: T[] = [], gruplar = new Map<string, T>();
  for (const g of gorevler) {
    const kopya = { ...g };
    // Elle tanımlanmış görevler ve mağazası henüz çözülemeyen kayıtlar korunur.
    if (g.elle || g.gorev !== "MUDUR" || g.magazaId === null) { sonuc.push(kopya); continue; }
    const anahtar = JSON.stringify([g.magazaId, g.ucretKurus, g.primYuzdesi ?? 100, g.elleCarpan ?? null]);
    const onceki = gruplar.get(anahtar);
    if (onceki && onceki.primGunu + g.primGunu <= 30) {
      onceki.primGunu += g.primGunu;
      onceki.unvan = g.unvan;
    } else { sonuc.push(kopya); gruplar.set(anahtar, kopya); }
  }
  return sonuc;
}

/** Görev, kadro yeri, ücret ve prim gününü bordrodan ve tarihli görev geçmişinden alır. Elle düzenlenmiş kişilere dokunmaz. */
export async function kadroYenile(q: Istemci, yil: number, ay: number, y: Yapan, lokasyonGrupId?: number | null): Promise<{ kisi: number; korunan: number; lokasyonGrupId: number | null }> {
  const c = await calismaDuzenle(q, yil, ay, y);
  let hedefGrupId: number | null;
  if (lokasyonGrupId !== undefined) {
    if (lokasyonGrupId !== null) await lokasyonGrubuDogrula(q, lokasyonGrupId);
    hedefGrupId = lokasyonGrupId;
    await q.query("UPDATE prim_calisma SET lokasyon_grup_id = $2 WHERE id = $1", [c.id, hedefGrupId]);
  } else if (c.lokasyon_grup_id !== null) {
    hedefGrupId = c.lokasyon_grup_id;
  } else if (c.kadro_zamani === null) {
    hedefGrupId = await varsayilanMagazaGrubu(q);
    if (hedefGrupId !== null) await q.query("UPDATE prim_calisma SET lokasyon_grup_id = $2 WHERE id = $1", [c.id, hedefGrupId]);
  } else {
    hedefGrupId = null;
  }
  const kapsamLokasyonlari = hedefGrupId !== null ? await lokasyonGrupUyeleri(q, hedefGrupId) : null;
  const elle = new Set((await q.query<{ personel_id: number }>("SELECT DISTINCT personel_id FROM prim_gorev WHERE calisma_id = $1 AND elle", [c.id])).rows.map((r) => n(r.personel_id)));
  await q.query("DELETE FROM prim_gorev WHERE calisma_id = $1 AND NOT elle", [c.id]);
  const ayGunSayisi = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const aySon = `${yil}-${String(ay).padStart(2, "0")}-${String(ayGunSayisi).padStart(2, "0")}`;
  const personeller = new Map((await q.query<{ id: number; gorev: string | null; org_gorev_ad: string | null; prim_rolu: PrimGorevi | null }>(
    `SELECT p.id, p.gorev, og.ad AS org_gorev_ad, og.prim_rolu
       FROM personel p
       LEFT JOIN org_gorev og ON og.id = p.org_gorev_id`)).rows
    .map((r) => [n(r.id), { unvan: r.org_gorev_ad ?? r.gorev ?? "", primRolu: r.prim_rolu ?? null }]));
  const gecmisMap = new Map<number, GecmisGorevKaydi[]>();
  const gecmisRows = (await q.query<{ personel_id: number; tarih: string; tur: "GİRİŞ" | "GÖREV"; org_gorev_id: number | null; org_gorev_ad: string | null; prim_rolu: PrimGorevi | null; yeni_deger: string | null }>(
    `SELECT g.personel_id, to_char(g.tarih, 'YYYY-MM-DD') AS tarih, g.tur, g.org_gorev_id, og.ad AS org_gorev_ad, og.prim_rolu, g.yeni_deger
       FROM personel_gecmis g
       LEFT JOIN org_gorev og ON og.id = g.org_gorev_id
      WHERE g.tur IN ('GİRİŞ', 'GÖREV') AND g.tarih <= $1::date
      ORDER BY g.personel_id, g.tarih ASC, g.id ASC`, [aySon])).rows;
  for (const r of gecmisRows) {
    const pid = n(r.personel_id);
    const kayit: GecmisGorevKaydi = {
      tarih: r.tarih, tur: r.tur, orgGorevId: nn(r.org_gorev_id), orgGorevAd: r.org_gorev_ad, primRolu: r.prim_rolu ?? null, yeniDeger: r.yeni_deger,
    };
    const l = gecmisMap.get(pid);
    if (l) l.push(kayit); else gecmisMap.set(pid, [kayit]);
  }
  const birimler = new Map((await q.query<{ id: number; birim: string }>("SELECT id, birim FROM lokasyon")).rows.map((r) => [n(r.id), r.birim]));
  let kisi = 0;
  for (const f of (await q.query<{ id: number }>("SELECT id FROM firma ORDER BY id")).rows) {
    const satirlar = (await bordroGetir(q, n(f.id), yil, ay)).satirlar.filter((s) => s.istihdamId === null && !elle.has(s.personelId));
    for (const s of satirlar) {
      const varsayilan = personeller.get(s.personelId) ?? { unvan: "", primRolu: null };
      const ucret = s.ucretSekli === "GÜNLÜK" ? s.ucretKurus * 30 : s.ucretKurus;
      const toplamPrimGunu = Math.min(30, Math.max(0, Math.round(s.puantaj.primGunu)));
      const magazada = birimler.get(s.lokasyonId ?? 0) === "MAĞAZA";
      const cozulmus = ayGorevleriniCoz(yil, ay, toplamPrimGunu, magazada, varsayilan, gecmisMap.get(s.personelId) ?? []);
      if (kapsamLokasyonlari !== null) {
        const bolgeMu = cozulmus.some((g) => g.gorev === "BOLGE");
        if (!bolgeMu && (s.lokasyonId === null || !kapsamLokasyonlari.has(s.lokasyonId))) continue;
      }
      for (const g of cozulmus) {
        await q.query("INSERT INTO prim_gorev (calisma_id, personel_id, gorev, unvan, lokasyon_id, ucret_kurus, prim_gunu) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [c.id, s.personelId, g.gorev, g.unvan, s.lokasyonId, ucret, g.primGunu]);
      }
      kisi++;
    }
  }
  await q.query("UPDATE prim_calisma SET kadro_zamani = now() WHERE id = $1", [c.id]);
  await kaynakBaglaminiYenile(q, yil, ay, { ...c, lokasyon_grup_id: hedefGrupId }, y);
  const ayKopyasi = await yalitimBul(q, c.id);
  if (ayKopyasi && !ayKopyasi.baglam.bolgeAktarimi && (await bolgeGruplari(q)).length) await bolgeGruplarindanAl(q, yil, ay, y);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_KADRO", yeni: { yil, ay, kisi, korunan: elle.size, lokasyonGrupId: hedefGrupId }, ip: y.ip });
  return { kisi, korunan: elle.size, lokasyonGrupId: hedefGrupId };
}

/** Yükleme şablonuna yazılacak mağazalar (çadırlar hariç) ve satıcılar: seçili ay, orada yoksa ondan önceki en son dolu ay. */
export async function sablonVerisi(q: Q, yil: number, ay: number) {
  const son = async (tablo: string) => (await q.query<{ id: number }>(`SELECT c.id FROM prim_calisma c WHERE c.yil * 12 + c.ay <= $1 AND EXISTS (SELECT 1 FROM ${tablo} x WHERE x.calisma_id = c.id) ORDER BY c.yil DESC, c.ay DESC LIMIT 1`, [yil * 12 + ay])).rows[0]?.id ?? 0;
  return {
    magazalar: (await q.query<{ kod: string; ad: string }>("SELECT kod, ad FROM prim_magaza WHERE calisma_id = $1 AND tur IN ('NORMAL', 'VALMENTI') ORDER BY ad", [await son("prim_magaza")])).rows,
    saticilar: (await q.query<{ sicil: string; ad: string; magaza: string }>(
      `SELECT COALESCE(p.sicil_no, '') AS sicil, TRIM(p.ad || ' ' || p.soyad) AS ad, COALESCE(m.ad, lm.ad, l.ad, '') AS magaza FROM prim_gorev g JOIN personel p ON p.id = g.personel_id LEFT JOIN prim_magaza m ON m.id = g.magaza_id
         LEFT JOIN prim_magaza lm ON lm.calisma_id = g.calisma_id AND lm.lokasyon_id = g.lokasyon_id LEFT JOIN lokasyon l ON l.id = g.lokasyon_id WHERE g.calisma_id = $1 AND g.gorev = 'SATIS' ORDER BY 3, 2`, [await son("prim_gorev")])).rows,
  };
}

/* ---- Ayı okuma ve hesap ---- */
interface MagazaDb { id: number; lokasyon_id: number | null; kod: string; ad: string; adlar: string[]; bolge: string | null; tur: PrimMagazaTuru; ciro_kurus: number; kota_kurus: number; urun_adedi: number | null; fatura_adedi: number | null; belge_ort: string | null; kotasiz_tablo: number; franchise: boolean; elle_yuzde: string | null; elle_yuzde_sebep: string; elle_yuzde_kaydeden: string }
const ONLINE_KANAL_KODLARI = new Set(["BYN", "FSH", "HBR", "N11", "ONL", "PZR", "TRN"]);
const AKTIF_DEGIL_UYARISI = "Mevcut ayda personel listesinde yok - aktif değil";
interface SatirDb { id: number; personel_id: number | null; magaza_id: number | null; sicil: string; ad: string; magaza_ad: string; yoksay: boolean }
type SatisDb = SatirDb & { satis_kurus: number; iade_kurus: number; net_kurus: number };
type KotaDb = SatirDb & { kota_kurus: number };
type OnlineDb = SatirDb & { urun: number; kusurlu: number; tutar_kurus: number | null };
interface DegisiklikDb { personel_id: number; hucre: PrimDegisenHucre; magaza_id: number; verilen: string; kural: string; sebep: string; kaydeden: string; zaman: Date }

const grupla = <T>(l: T[], anahtar: (x: T) => number | null): Map<number, T[]> => {
  const h = new Map<number, T[]>();
  for (const x of l) { const a = anahtar(x); if (a !== null) { const v = h.get(a); if (v) v.push(x); else h.set(a, [x]); } }
  return h;
};
/** Yüzdesi satır bazında değişebilen prim satırı (müdür çarpanı hariç). */
const yuzdeSatiri = (s: PrimKisiSatiri["sonuc"], magazaId: number) => s.satirlar.find((x) => x.magazaId === magazaId && x.kuralCarpan !== null && x.tur !== "MUDUR");
/** Bugünkü kural değeri (elle değer kaldırılırsa geçerli olacak): `kot` dosyadaki kotanın, `yuz` ve mağazalı `mud` satırın, `myz` mağazanın, diğerleri hücrenin. */
const kuralDegeri = ({ sonuc: s, magazalar: km }: Pick<PrimKisiSatiri, "sonuc" | "magazalar">, hucre: PrimDegisenHucre, magazaId: number, magazalar: ReadonlyMap<number, PrimMagaza>): string => {
  if (hucre === "kot") return String(km.find((x) => x.magazaId === magazaId)?.dosyaKotaKurus ?? 0);
  if (hucre === "myz") { const m = magazalar.get(magazaId); return m ? gecerliMagazaYuzdesi(m).toString() : ""; }
  if (hucre === "yuz") return yuzdeSatiri(s, magazaId)?.kuralCarpan ?? "";
  if (hucre === "mud" && magazaId) return s.satirlar.find((x) => x.magazaId === magazaId && x.tur === "MUDUR")?.kuralCarpan ?? "";
  return s.hucreler[hucre]?.kural ?? "";
};
const esitMi = (a: string, b: string): boolean => a === b || (a !== "" && b !== "" && D(a).eq(D(b)));
const hedefAnahtar = (personelId: number, istihdamId: number | null) => `${personelId}:${istihdamId ?? 0}`;
const kaynakPidBul = (dokumBaglantisi: string, fallbackPid: number): number => {
  const m = /^prim:\d{4}-\d{1,2}:(\d+)$/.exec(dokumBaglantisi);
  return m ? Number(m[1]) : fallbackPid;
};
const kisaTarih = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

interface HedefBaslik {
  hedefPersonelId: number;
  hedefIstihdamId: number | null;
  firmaId: number;
  firmaAd: string;
  subeAd: string;
  iseGiris: string;
  donemEtiketi: string;
}

/** O ayda bordro satırı oluşacak tüm hedef dönemleri (personel + istihdam_gecmisi) kişi anahtarına göre toplu çözer. */
async function aylikBordroHedefleri(q: Q, yil: number, ay: number): Promise<Map<string, HedefBaslik[]>> {
  const { bas, son } = ayAraligi(yil, ay);
  const pRows = (await q.query<{
    id: number; firma_id: number; firma_ad: string; sube_id: number; sube_ad: string; kisi_id: number | null;
    ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null;
  }>(
    `SELECT p.id, p.firma_id, COALESCE(NULLIF(f.kisa_kod, ''), f.kod) AS firma_ad, p.sube_id, s.ad AS sube_ad, p.kisi_id,
            to_char(p.ise_giris, 'YYYY-MM-DD') AS ise_giris, to_char(p.isten_cikis, 'YYYY-MM-DD') AS isten_cikis, p.cikis_nedeni
       FROM personel p
       JOIN firma f ON f.id = p.firma_id
       JOIN sube s ON s.id = p.sube_id
      WHERE (p.ise_giris <= $2::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date))
         OR EXISTS (SELECT 1 FROM istihdam_gecmisi g WHERE g.personel_id = p.id AND g.ise_giris <= $2::date AND g.isten_cikis >= $1::date)
      ORDER BY p.id`,
    [bas, son],
  )).rows;
  if (!pRows.length) return new Map();
  const pidler = pRows.map((p) => n(p.id));
  const gRows = (await q.query<{
    id: number; personel_id: number; ise_giris: string; isten_cikis: string; cikis_nedeni: string | null; sube_id: number | null; sube_ad: string | null;
  }>(
    `SELECT g.id, g.personel_id, to_char(g.ise_giris, 'YYYY-MM-DD') AS ise_giris, to_char(g.isten_cikis, 'YYYY-MM-DD') AS isten_cikis, g.cikis_nedeni,
            g.sube_id, s.ad AS sube_ad
       FROM istihdam_gecmisi g
       LEFT JOIN sube s ON s.id = g.sube_id
      WHERE g.personel_id = ANY($1::bigint[])
      ORDER BY g.personel_id, g.ise_giris`,
    [pidler],
  )).rows;
  const gMap = grupla(gRows, (g) => n(g.personel_id));
  const h = new Map<string, HedefBaslik[]>();
  for (const p of pRows) {
    const pid = n(p.id);
    const kisiAnahtari = p.kisi_id == null ? `p${pid}` : `k${p.kisi_id}`;
    const donemler = aydakiDonemler(p, gMap.get(pid), bas, son);
    const liste = h.get(kisiAnahtari) ?? [];
    if (!donemler.length) {
      liste.push({
        hedefPersonelId: pid,
        hedefIstihdamId: null,
        firmaId: n(p.firma_id),
        firmaAd: p.firma_ad,
        subeAd: p.sube_ad,
        iseGiris: p.ise_giris,
        donemEtiketi: `${kisaTarih(p.ise_giris)} – ${p.isten_cikis ? kisaTarih(p.isten_cikis) : "Devam"}`,
      });
    } else {
      donemler.forEach((d, i) => {
        const gecmis = d !== p ? (d as unknown as (typeof gRows)[number]) : null;
        const istihdamId = gecmis && i < donemler.length - 1 ? n(gecmis.id) : null;
        liste.push({
          hedefPersonelId: pid,
          hedefIstihdamId: istihdamId,
          firmaId: n(p.firma_id),
          firmaAd: p.firma_ad,
          subeAd: gecmis?.sube_ad ?? p.sube_ad,
          iseGiris: d.ise_giris,
          donemEtiketi: `${kisaTarih(d.ise_giris)} – ${d.isten_cikis ? kisaTarih(d.isten_cikis) : "Devam"}`,
        });
      });
    }
    h.set(kisiAnahtari, liste);
  }
  for (const liste of h.values()) {
    liste.sort((a, b) =>
      a.firmaAd.localeCompare(b.firmaAd, "tr")
      || a.subeAd.localeCompare(b.subeAd, "tr")
      || a.iseGiris.localeCompare(b.iseGiris)
      || a.hedefPersonelId - b.hedefPersonelId
      || (a.hedefIstihdamId ?? Number.MAX_SAFE_INTEGER) - (b.hedefIstihdamId ?? Number.MAX_SAFE_INTEGER));
  }
  return h;
}

/** İlgili aydaki PDKS fiili çalışma günlerini kişi × lokasyon bazında toplu okur (N+1 yok). */
async function fiiliCalismaLokasyonlari(q: Q, yil: number, ay: number): Promise<Map<number, Array<{ lokasyonId: number; lokasyonAd: string; gun: number }>>> {
  const ayGunSayisi = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const ayBas = `${donemMetni(yil, ay)}-01`;
  const aySon = `${donemMetni(yil, ay)}-${String(ayGunSayisi).padStart(2, "0")}`;
  const r = (await q.query<{ personel_id: number; lokasyon_id: number; lokasyon_ad: string; gun: number }>(
    `WITH son_basim AS (
       SELECT DISTINCT ON (b.kisi_id, b.tarih) b.kisi_id, b.tarih, b.giris, b.cikis, b.lokasyon_id
         FROM pdks_basim b
        WHERE b.tarih BETWEEN $1::date AND $2::date
        ORDER BY b.kisi_id, b.tarih, b.id DESC
     )
     SELECT k.personel_id, s.lokasyon_id, l.ad AS lokasyon_ad, COUNT(*)::int AS gun
       FROM son_basim s
       JOIN pdks_kisi k ON k.id = s.kisi_id
       JOIN lokasyon l ON l.id = s.lokasyon_id
       LEFT JOIN pdks_duzeltme d ON d.kisi_id = s.kisi_id AND d.tarih = s.tarih
      WHERE k.personel_id IS NOT NULL
        AND s.lokasyon_id IS NOT NULL
        AND (COALESCE(d.giris, s.giris) IS NOT NULL OR COALESCE(d.cikis, s.cikis) IS NOT NULL)
      GROUP BY k.personel_id, s.lokasyon_id, l.ad
      ORDER BY k.personel_id, gun DESC, s.lokasyon_id`,
    [ayBas, aySon],
  )).rows;
  const h = new Map<number, Array<{ lokasyonId: number; lokasyonAd: string; gun: number }>>();
  for (const x of r) {
    const pid = n(x.personel_id);
    const kayit = { lokasyonId: n(x.lokasyon_id), lokasyonAd: x.lokasyon_ad, gun: n(x.gun) };
    const l = h.get(pid);
    if (l) l.push(kayit); else h.set(pid, [kayit]);
  }
  return h;
}

interface PrimAyBaglami {
  bicim: 1;
  herkes: AyKisisi[]; lokasyonGruplari: PrimLokasyonGrubu[]; kapsamLokasyonlari: number[] | null;
  lokasyonAdlari: Array<[string, number]>;
  fiiliLokasyonlar: Array<[number, Array<{ lokasyonId: number; lokasyonAd: string; gun: number } >]>;
  hedefler: Array<[string, HedefBaslik[]]>; borclar: Array<[string, number]>;
  ucretler: Array<[number, { ucretKurus: number; unvan: string }]>;
  oncekiMagazalar: Array<Omit<MagazaDb, "elle_yuzde" | "elle_yuzde_sebep" | "elle_yuzde_kaydeden">>;
  oncekiEslemeler: Array<{ sicil: string; ad: string; personel_id: number }>;
  bolgeAktarimi?: Array<{ id: number; ad: string; lokasyonIdler: number[] }>;
}
interface AyYalitimDb {
  parametre: PrimParametre; parametre_donemi: string; baglam: PrimAyBaglami;
  acik_alanlar: PrimDuzenlemeAlani[]; surum: number; kaynak_zamani: Date; kilit_zamani: Date | null; kilitleyen: string | null;
}
const yalitimBul = async (q: Q, id: number): Promise<AyYalitimDb | null> =>
  (await q.query<AyYalitimDb>("SELECT * FROM prim_ay_yalitim WHERE calisma_id = $1", [id])).rows[0] ?? null;
/** Aylık yazma yolları da kişi ve lokasyon eşleşmelerinde aynı kaynak kopyasını kullanır. */
export const ayKaynakKopyasi = async (q: Q, id: number) => (await yalitimBul(q, id))?.baglam ?? null;
const ayModu = (r: AyYalitimDb | null): PrimAyModu => ({
  yalitilmis: !!r, acikAlanlar: r?.acik_alanlar ?? [], surum: r?.surum ?? 0,
  kaynakZamani: r?.kaynak_zamani.toISOString() ?? null, kilitZamani: r?.kilit_zamani?.toISOString() ?? null, kilitleyen: r?.kilitleyen ?? null,
});
async function ayAlaniAcik(q: Q, id: number, alan: PrimDuzenlemeAlani): Promise<void> {
  const r = await yalitimBul(q, id);
  // Eski istemciler ve henüz bağımsızlaştırılmamış çalışmalar için geçiş uyumluluğu.
  if (r && !r.acik_alanlar.includes(alan)) throw new HttpHatasi(409, "prim-ayi-kilitli", "Bu ayın ilgili bölümü kilitli; önce Düzenleme modundan açın");
}

/** Dış modüllerden tek seferlik aylık kopya. Çağıran, tutarlı okuma için REPEATABLE READ kullanır. */
async function disBaglamOku(q: Q, yil: number, ay: number, c: Calisma | null): Promise<PrimAyBaglami> {
  const herkes = await kisiler(q, yil, ay), lokasyonGruplari = await lokasyonGruplariniGetir(q);
  const kapsam = c?.lokasyon_grup_id != null ? [...await lokasyonGrupUyeleri(q, c.lokasyon_grup_id)] : null;
  const adlar = new Map<string, number>();
  const ekle = (ad: string, id: number) => { const k = sade(ad); if (k && !adlar.has(k)) adlar.set(k, n(id)); };
  const eslesmeler = (await q.query<{ lokasyon_id: number; harici_ad: string; kaynak_ad: string }>(
    `SELECT e.lokasyon_id, e.harici_ad, k.ad AS kaynak_ad FROM lokasyon_eslesme e JOIN lokasyon_kaynak k ON k.id=e.kaynak_id
     ORDER BY CASE WHEN lower(k.ad) LIKE 'korg%' THEN 0 ELSE 1 END, k.sira, e.id`)).rows;
  const ekleEslesme = (korg: boolean) => { for (const e of eslesmeler) if (/^korg/i.test(sade(e.kaynak_ad)) === korg) for (const ad of e.harici_ad.split(/[;,\n]+/)) ekle(ad, e.lokasyon_id); };
  ekleEslesme(true);
  for (const l of (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY aktif DESC, id DESC")).rows) { ekle(l.ad, l.id); ekle(l.kod, l.id); }
  ekleEslesme(false);
  const ucretler = (await q.query<{ id: number; ucret_kurus: string; ucret_sekli: string; unvan: string }>(
    "SELECT p.id,p.ucret_kurus::text,p.ucret_sekli,COALESCE(o.ad,p.gorev,'') AS unvan FROM personel p LEFT JOIN org_gorev o ON o.id=p.org_gorev_id")).rows
    .map((r): [number, { ucretKurus: number; unvan: string }] => [n(r.id), { ucretKurus: n(r.ucret_kurus) * (r.ucret_sekli === "GÜNLÜK" ? 30 : 1), unvan: r.unvan }]);
  const oncekiMagazalar = (await q.query<PrimAyBaglami["oncekiMagazalar"][number]>(
    "SELECT DISTINCT ON (m.ad) m.* FROM prim_magaza m JOIN prim_calisma c ON c.id=m.calisma_id WHERE c.yil*12+c.ay<$1 ORDER BY m.ad,c.yil DESC,c.ay DESC", [yil * 12 + ay])).rows;
  const oncekiEsleme = new Map<string, PrimAyBaglami["oncekiEslemeler"][number]>();
  for (const t of ["prim_satis", "prim_kota", "prim_online"]) {
    const eslemeler = (await q.query<PrimAyBaglami["oncekiEslemeler"][number]>(`SELECT DISTINCT ON (x.sicil,x.ad) x.sicil,x.ad,x.personel_id FROM ${t} x
      JOIN prim_calisma c ON c.id=x.calisma_id WHERE x.personel_id IS NOT NULL AND x.sicil<>'' AND c.yil*12+c.ay<$1 ORDER BY x.sicil,x.ad,x.calisma_id DESC`, [yil * 12 + ay])).rows;
    for (const e of eslemeler) oncekiEsleme.set(`${e.sicil}\u0000${e.ad}`, { ...e, personel_id: n(e.personel_id) });
  }
  return { bicim: 1, herkes, lokasyonGruplari, kapsamLokasyonlari: kapsam, lokasyonAdlari: [...adlar],
    ucretler, oncekiMagazalar, oncekiEslemeler: [...oncekiEsleme.values()],
    fiiliLokasyonlar: [...await fiiliCalismaLokasyonlari(q, yil, ay)], hedefler: [...await aylikBordroHedefleri(q, yil, ay)], borclar: await ayBorclariniOku(q, c?.id ?? 0) };
}
async function ayBorclariniOku(q: Q, id: number): Promise<Array<[string, number]>> {
  return (await q.query<{ anahtar: string; borc: string }>(
    `SELECT COALESCE('k' || p.kisi_id, 'p' || p.id) AS anahtar, SUM(h.kurus) AS borc FROM sayim_hareket h
     JOIN personel p ON p.id=h.personel_id WHERE h.calisma_id IS DISTINCT FROM $1 GROUP BY 1`, [id || null])).rows.map(r => [r.anahtar, n(r.borc)]);
}
async function kaynakBaglaminiYenile(q: Q, yil: number, ay: number, c: Calisma, y: Yapan): Promise<void> {
  const r = await yalitimBul(q, c.id);
  if (!r) return;
  const b = await disBaglamOku(q, yil, ay, c);
  b.bolgeAktarimi = r.baglam.bolgeAktarimi;
  // Borç yenilemenin ayrı bir kullanıcı eylemi vardır; kadro yenileme borç kopyasını değiştirmez.
  b.borclar = r.baglam.borclar;
  b.oncekiMagazalar = r.baglam.oncekiMagazalar;
  b.oncekiEslemeler = r.baglam.oncekiEslemeler;
  await q.query("UPDATE prim_ay_yalitim SET baglam=$2,kaynak_zamani=now(),surum=surum+1 WHERE calisma_id=$1", [c.id, JSON.stringify(b)]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ay_yalitim", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_AY_KAYNAK_YENILE", eski: { hesaplar: r.baglam }, yeni: { yil, ay, hesaplar: b }, ip: y.ip });
}

/** Açmak kaynakları tazelemez; aynı ayın kopyasıyla düzenlemeye devam edilir. */
export async function ayModuKaydet(q: Istemci, yil: number, ay: number, alanlar: PrimDuzenlemeAlani[], surum: number, y: Yapan): Promise<void> {
  await q.query("INSERT INTO prim_calisma (yil, ay, olusturan) VALUES ($1,$2,$3) ON CONFLICT (yil, ay) DO NOTHING", [yil, ay, y.kullanici]);
  const c = (await calismaBul(q, yil, ay, true))!, eski = await yalitimBul(q, c.id);
  if ((eski?.surum ?? 0) !== surum) throw new HttpHatasi(409, "surum-cakismasi", "Ayın düzenleme durumu başka kullanıcı tarafından değiştirildi; ekranı yenileyin");
  // RR'de eski görüntüyle c kilidini bekleyen veri yazarı, mod değişince 40001 ile durmalı.
  // Gönderim sürümüne dokunmadan MVCC satır sürümünü değiştirir; ilk kopya INSERT yarışı da korunur.
  await q.query("UPDATE prim_calisma SET durum=durum WHERE id=$1", [c.id]);
  const prm = eski ? { deger: eski.parametre, gecerlilik: eski.parametre_donemi } : gecerli(await parametreDb(q), donemMetni(yil, ay));
  const baglam = eski?.baglam ?? await disBaglamOku(q, yil, ay, c);
  await q.query(`INSERT INTO prim_ay_yalitim (calisma_id,parametre,parametre_donemi,baglam,acik_alanlar,kilit_zamani,kilitleyen)
    VALUES ($1,$2,$3,$4,$5,CASE WHEN cardinality($5::text[])=0 THEN now() END,CASE WHEN cardinality($5::text[])=0 THEN $6 END)
    ON CONFLICT (calisma_id) DO UPDATE SET acik_alanlar=EXCLUDED.acik_alanlar,kilit_zamani=EXCLUDED.kilit_zamani,kilitleyen=EXCLUDED.kilitleyen,surum=prim_ay_yalitim.surum+1`,
    [c.id, JSON.stringify(prm.deger), prm.gecerlilik, JSON.stringify(baglam), alanlar, y.kullanici]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ay_yalitim", kayitId: c.id, islem: eski ? "GÜNCELLE" : "EKLE", olay: alanlar.length ? "PRIM_AY_DUZENLE" : "PRIM_AY_KILITLE", eski: eski ? ayModu(eski) : undefined, yeni: { yil, ay, acikAlanlar: alanlar, surum: surum + 1, ...(!eski ? { hesaplar: baglam } : {}) }, ip: y.ip });
}

export async function ayParametreKaydet(q: Istemci, yil: number, ay: number, parametre: PrimParametre, surum: number, y: Yapan): Promise<void> {
  const hata = primParametreHatasi(parametre);
  if (hata) throw new HttpHatasi(422, "gecersiz-girdi", hata);
  const c = await calismaDuzenle(q, yil, ay, y, "parametreler"), eski = await yalitimBul(q, c.id);
  if (!eski || eski.surum !== surum) throw new HttpHatasi(409, "surum-cakismasi", "Ayın parametreleri değişti; ekranı yenileyin ve düzenleme modunu açın");
  await q.query("UPDATE prim_ay_yalitim SET parametre=$2,surum=surum+1 WHERE calisma_id=$1", [c.id, JSON.stringify(parametre)]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ay_yalitim", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_AY_PARAMETRE", eski: { parametre: eski.parametre }, yeni: { yil, ay, parametre }, ip: y.ip });
}

export async function ayBorcYenile(q: Istemci, yil: number, ay: number, y: Yapan): Promise<void> {
  const c = await calismaDuzenle(q, yil, ay, y), r = await yalitimBul(q, c.id);
  if (!r) throw new HttpHatasi(409, "ay-yalitilmamis", "Önce ayın düzenleme modunu açın");
  const borclar = await ayBorclariniOku(q, c.id);
  await q.query("UPDATE prim_ay_yalitim SET baglam=jsonb_set(baglam,'{borclar}',$2),surum=surum+1 WHERE calisma_id=$1", [c.id, JSON.stringify(borclar)]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ay_yalitim", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_AY_BORC_YENILE", eski: { hesaplar: { borclar: r.baglam.borclar } }, yeni: { yil, ay, hesaplar: { borclar } }, ip: y.ip });
}

/** `parametreEzme`, `kotaDenemesi`: kaydedilmemiş değerlerle önizleme (simülasyon); hiçbir şey yazılmaz. */
export async function ayGetir(q: Q, yil: number, ay: number, parametreEzme?: PrimParametre, kotaDenemesi?: PrimKotaDenemesi): Promise<PrimAyi> {
  const donem = donemMetni(yil, ay);
  const c = await calismaBul(q, yil, ay);
  const id = c?.id ?? 0;
  const yalitim = await yalitimBul(q, id);
  const prm0 = yalitim ? { gecerlilik: yalitim.parametre_donemi, deger: yalitim.parametre } : gecerli(await parametreDb(q), donem);
  const prm = parametreEzme ? { ...prm0, deger: parametreEzme } : prm0, p = prm.deger;
  const tum = async <T extends object>(sql: string) => (await q.query(sql, [id])).rows as T[];
  const magazaDb = await tum<MagazaDb>("SELECT * FROM prim_magaza WHERE calisma_id = $1 ORDER BY ad COLLATE \"C\"");
  const gorevDb = await tum<{ personel_id: number; gorev: PrimGorevi; unvan: string; magaza_id: number | null; lokasyon_id: number | null; bolge: string | null; ucret_kurus: number; prim_gunu: number; prim_yuzdesi: string | number; elle: boolean }>("SELECT * FROM prim_gorev WHERE calisma_id = $1 ORDER BY id");
  const satisDb = await tum<SatisDb>("SELECT * FROM prim_satis WHERE calisma_id = $1 ORDER BY id");
  const kotaDb = await tum<KotaDb>("SELECT * FROM prim_kota WHERE calisma_id = $1 ORDER BY id");
  const onlineDb = await tum<OnlineDb>("SELECT * FROM prim_online WHERE calisma_id = $1 ORDER BY id");
  const degisiklikDb = await tum<DegisiklikDb>("SELECT * FROM prim_degisiklik WHERE calisma_id = $1 ORDER BY hucre, magaza_id");
  const destekDb = await tum<{ id: number; bolge: string; magaza_id: number; not_metni: string }>("SELECT id, bolge, magaza_id, not_metni FROM prim_bolge_destek WHERE calisma_id = $1 ORDER BY id");
  const dagitimDb = await tum<{ kaynak_personel_id: number; hedef_personel_id: number; hedef_istihdam_id: number | null; tutar_kurus: number }>(
    "SELECT kaynak_personel_id, hedef_personel_id, hedef_istihdam_id, tutar_kurus FROM prim_odeme_dagitim WHERE calisma_id = $1 ORDER BY id",
  );
  const oneriDb = await tum<{ personel_id: number; istihdam_id: number | null; durum: OneriDurumu; net_kurus: number; kaynak_surum: number; dokum_baglantisi: string }>(
    "SELECT personel_id, istihdam_id, durum, net_kurus, kaynak_surum, dokum_baglantisi FROM modul_onerisi WHERE kaynak_modul = 'prim' AND kaynak_id = $1",
  );
  const baglam = yalitim?.baglam ?? await disBaglamOku(q, yil, ay, c);
  const { herkes, lokasyonGruplari } = baglam;
  const kapsamLokasyonlari = baglam.kapsamLokasyonlari === null ? null : new Set(baglam.kapsamLokasyonlari);
  const lokAdHarita = new Map(baglam.lokasyonAdlari), fiiliLokMap = new Map(baglam.fiiliLokasyonlar);
  const hedefMap = new Map(baglam.hedefler), borclar = new Map(baglam.borclar);

  const ayriKota = new Map(kotaDenemesi?.magazalar.map((m) => [m.magazaId, m.yuzde]));
  const denenen = (magazaId: number, kurus: number): number => (kotaDenemesi ? D(kurus).times(D(100).plus(ayriKota.get(magazaId) ?? kotaDenemesi.yuzde)).div(100).round().toNumber() : kurus);
  const magazalar = new Map<number, PrimMagaza>(magazaDb.map((m) => [n(m.id), {
    id: n(m.id), ad: m.ad, bolge: m.bolge, tur: m.tur, ciroKurus: n(m.ciro_kurus), kotaKurus: denenen(n(m.id), n(m.kota_kurus)), urunAdedi: m.urun_adedi, faturaAdedi: m.fatura_adedi, belgeOrt: m.belge_ort, kotasizTablo: m.kotasiz_tablo, elleYuzde: m.elle_yuzde,
  }]));
  const efektifLokId = new Map<number, number>();
  const doluLok = new Set<number>();
  for (const m of magazaDb) {
    if (m.lokasyon_id != null) {
      const lid = n(m.lokasyon_id);
      efektifLokId.set(n(m.id), lid);
      doluLok.add(lid);
    }
  }
  for (const m of magazaDb) {
    const mid = n(m.id);
    if (efektifLokId.has(mid)) continue;
    const bulunan = [m.kod, m.ad, ...m.adlar].map((a) => lokAdHarita.get(sade(a))).find((x) => x !== undefined && !doluLok.has(x));
    if (bulunan !== undefined) {
      efektifLokId.set(mid, bulunan);
      doluLok.add(bulunan);
    }
  }
  const lokMagaza = new Map<number, number>();
  const magazaLokasyon = new Map<number, number>();
  for (const [mid, lid] of efektifLokId) {
    if (!lokMagaza.has(lid)) lokMagaza.set(lid, mid);
    magazaLokasyon.set(mid, lid);
  }
  const bolgeAdlari = [...new Set([
    ...magazaDb.map((m) => m.bolge),
    ...destekDb.map((d) => d.bolge),
    ...gorevDb.filter((g) => g.gorev === "BOLGE").map((g) => g.bolge),
  ].filter((b): b is string => !!b))].sort((a, b) => a.localeCompare(b, "tr"));
  const bolgeAnahtari = new Map(bolgeAdlari.map((b) => [sade(b), b]));

  const sicilMap = sicilHaritasi(herkes);
  const cozSatir = <T extends SatirDb>(l: T[]): T[] =>
    l.map((s) => (s.personel_id === null && !s.yoksay && s.sicil ? { ...s, personel_id: sicilBul(sicilMap, s.sicil)?.id ?? null } : s));
  const satisCozulu = cozSatir(satisDb);
  const kotaCozulu = cozSatir(kotaDb);
  const onlineCozulu = cozSatir(onlineDb);
  const gorevler = grupla(gorevDb, (g) => n(g.personel_id)), satislar = grupla(satisCozulu.filter((s) => !s.yoksay && s.magaza_id !== null), (s) => nn(s.personel_id));
  const kotalar = grupla(kotaCozulu.filter((s) => !s.yoksay && s.magaza_id !== null), (s) => nn(s.personel_id)), onlinelar = grupla(onlineCozulu.filter((s) => !s.yoksay), (s) => nn(s.personel_id));
  const degisiklikler = grupla(degisiklikDb, (d) => n(d.personel_id));
  const onayli = new Map<number, number>();
  for (const o of oneriDb) {
    if (o.durum !== "onaylandi") continue;
    const kp = kaynakPidBul(o.dokum_baglantisi ?? "", n(o.personel_id));
    onayli.set(kp, (onayli.get(kp) ?? 0) + n(o.net_kurus));
  }
  const sonOneriDurum = new Map<string, OneriDurumu>();
  for (const o of [...oneriDb].filter((x) => x.durum !== "dustu").sort((a, b) => a.kaynak_surum - b.kaynak_surum)) {
    sonOneriDurum.set(hedefAnahtar(n(o.personel_id), nn(o.istihdam_id)), o.durum);
  }
  const dagitimMap = grupla(dagitimDb, (d) => n(d.kaynak_personel_id));

  const satirlar: PrimKisiSatiri[] = [], digerKisiler: PrimAyi["digerKisiler"] = [];
  const kalanBorc = new Map(borclar);
  for (const k of herkes) {
    const g = otomatikMudurGorevleriniBirlestir((gorevler.get(k.id) ?? []).map((x): PrimGorevKaydi => ({
      gorev: x.gorev, unvan: x.unvan, elle: x.elle, ucretKurus: n(x.ucret_kurus), primGunu: x.prim_gunu, primYuzdesi: x.prim_yuzdesi == null ? 100 : Number(x.prim_yuzdesi),
      magazaId: x.gorev === "BOLGE" ? null : (nn(x.magaza_id) ?? lokMagaza.get(n(x.lokasyon_id)) ?? null),
      bolge: x.gorev === "BOLGE" ? (x.bolge ?? bolgeAnahtari.get(sade(k.ad)) ?? null) : null,
    })));
    const st = satislar.get(k.id) ?? [], kt = kotalar.get(k.id) ?? [], on = onlinelar.get(k.id) ?? [], dg = degisiklikler.get(k.id) ?? [];
    if (kapsamLokasyonlari !== null && kapsamLokasyonlari.size > 0) {
      const onayliMi = onayli.has(k.id);
      const bolgeMi = g.some((x) => x.gorev === "BOLGE");
      const lokasyondaMi = k.lokasyonId !== null && kapsamLokasyonlari.has(k.lokasyonId);
      const elleKapsamdaMi = g.some((x) => x.elle && x.magazaId !== null && magazaLokasyon.has(x.magazaId) && kapsamLokasyonlari.has(magazaLokasyon.get(x.magazaId)!));
      const satisKapsamdaMi = st.some((s) => s.magaza_id !== null && magazaLokasyon.has(n(s.magaza_id)) && kapsamLokasyonlari.has(magazaLokasyon.get(n(s.magaza_id))!))
        || kt.some((s) => s.magaza_id !== null && magazaLokasyon.has(n(s.magaza_id)) && kapsamLokasyonlari.has(magazaLokasyon.get(n(s.magaza_id))!));
      if (!onayliMi && !bolgeMi && !lokasyondaMi && !elleKapsamdaMi && !satisKapsamdaMi) continue;
    }
    if (!g.some((x) => x.gorev !== "DIGER") && !st.length && !kt.length && !on.length && !dg.length && !onayli.has(k.id)) {
      if (k.bordroda) {
        digerKisiler.push({ id: k.id, ad: `${k.ad} (${k.firmaAd})` });
      }
      continue;
    }
    const satis = new Map<number, PrimSatis>();
    const al = (magazaId: number) => { let s = satis.get(magazaId); if (!s) satis.set(magazaId, (s = { magazaId, netKurus: 0, kotaKurus: 0 })); return s; };
    for (const s of st) al(n(s.magaza_id)).netKurus += n(s.net_kurus);
    for (const s of kt) al(n(s.magaza_id)).kotaKurus += n(s.kota_kurus);
    const elle: PrimElle = {}, elleMagazaYuzde: Record<number, string> = {}, mudCarpani = new Map<number, string>(), dosyaKota = new Map([...satis].map(([m, s]) => [m, s.kotaKurus]));
    // Önce kota: elle kota, satışı ve dosyada kotası olmayan mağazada da satır açar
    for (const d of dg) if (d.hucre === "kot" && magazalar.has(n(d.magaza_id))) al(n(d.magaza_id)).kotaKurus = n(d.verilen);
    if (kotaDenemesi) for (const s of satis.values()) s.kotaKurus = denenen(s.magazaId, s.kotaKurus);
    for (const d of dg) {
      const mid = n(d.magaza_id);
      if (d.hucre === "yuz") { const s = satis.get(mid); if (s) s.elleYuzde = d.verilen; }
      else if (d.hucre === "kot") continue;
      else if (d.hucre === "myz") elleMagazaYuzde[mid] = d.verilen;
      else if (d.hucre === "mud" && mid) mudCarpani.set(mid, d.verilen);
      else elle[d.hucre] = d.verilen;
    }
    const kadro = new Set(g.map((x) => x.magazaId)), borc = Math.max(0, kalanBorc.get(k.kisiAnahtari) ?? 0);
    const urun = on.reduce((t, o) => t + o.urun, 0), kusurlu = on.reduce((t, o) => t + o.kusurlu, 0), tutarli = on.filter((o) => o.tutar_kurus !== null);
    const girdi: PrimKisi = {
      personelId: k.id, gorevler: g.map((x) => (x.gorev === "MUDUR" && x.magazaId !== null && mudCarpani.has(x.magazaId) ? { ...x, elleCarpan: mudCarpani.get(x.magazaId)! } : x)), elleMagazaYuzde, satislar: [...satis.values()], onlineUrun: urun, onlineKusurlu: kusurlu, ...(tutarli.length ? { onlineTutarKurus: tutarli.reduce((t, o) => t + n(o.tutar_kurus), 0) } : {}),
      kampanyaKurus: 0, sayimBorcKurus: borc, sayimKes: c?.sayim_kesintisi ?? false, elle,
    };
    const sonuc = primHesapla(p, magazalar, girdi);
    if (dg.some((d) => d.hucre === "kot")) {
      // "Kural" toplamı dosyadaki kotayla hesaplanır: elle kotanın getirdiği fark da kural dışı sayılır
      const kural = primHesapla(p, magazalar, { ...girdi, satislar: girdi.satislar.map((s) => ({ ...s, kotaKurus: dosyaKota.get(s.magazaId) ?? 0 })) });
      sonuc.kuralToplamKurus = kural.kuralToplamKurus;
      for (const s of sonuc.satirlar) if (s.magazaId !== null) s.kuralKurus = kural.satirlar.find((x) => x.magazaId === s.magazaId && (x.tur === s.tur || (x.kuralCarpan !== null && x.tur !== "MUDUR" && s.tur !== "MUDUR" && s.kuralCarpan !== null)))?.kuralKurus ?? 0;
    }
    const kisiMagazalari = [...satis.values()].map((s): PrimKisiMagazasi => {
      const l = st.filter((x) => n(x.magaza_id) === s.magazaId);
      return { magazaId: s.magazaId, satisKurus: l.reduce((t, x) => t + n(x.satis_kurus), 0), iadeKurus: l.reduce((t, x) => t + n(x.iade_kurus), 0), netKurus: s.netKurus, kotaKurus: s.kotaKurus, dosyaKotaKurus: dosyaKota.get(s.magazaId) ?? 0, yuzde: s.kotaKurus > 0 ? kisiselYuzde(s.netKurus, s.kotaKurus).toString() : null };
    });
    if (g.some((x) => x.magazaId === null && x.gorev !== "BOLGE" && x.gorev !== "DIGER")) sonuc.uyarilar.push(k.lokasyonAd ? `Kadro mağazası bu ayın mağaza listesinde bulunamadı (${k.lokasyonAd})` : "Kadro mağazası bu ayın mağaza listesinde bulunamadı");
    if (!g.length && k.bordroda) sonuc.uyarilar.push("Kadro bilgisi alınmamış");
    if (!k.bordroda) sonuc.uyarilar.push(AKTIF_DEGIL_UYARISI);
    // PDKS fiili çalışma lokasyonları ve Kasa/Depo %20 rotasyon uyarısı
    const kadroLokasyonlari = new Set((gorevler.get(k.id) ?? []).map((x) => nn(x.lokasyon_id)).filter((x): x is number => x !== null));
    const fiiliListe = fiiliLokMap.get(k.id) ?? [];
    const toplamFiiliGun = fiiliListe.reduce((t, x) => t + x.gun, 0);
    const rotasyonlar: PrimRotasyonYeri[] = fiiliListe.map((x) => {
      const mid = lokMagaza.get(x.lokasyonId) ?? null;
      const mg = mid !== null ? magazalar.get(mid) : undefined;
      return {
        lokasyonId: x.lokasyonId,
        magazaId: mid,
        ad: mg?.ad ?? x.lokasyonAd,
        gun: x.gun,
        oran: toplamFiiliGun > 0 ? x.gun / toplamFiiliGun : 0,
        magazaYuzde: mg ? gecerliMagazaYuzdesi(mg).toString() : null,
        kadroMu: kadroLokasyonlari.has(x.lokasyonId) || (mid !== null && kadro.has(mid)),
      };
    });
    const sabitPrimli = g.some((x) => x.gorev === "KASA" || x.gorev === "DEPO");
    const elleGorevli = g.some((x) => x.elle);
    let rotasyonUyarisi: PrimRotasyonUyarisi | null = null;
    if (sabitPrimli && !elleGorevli && toplamFiiliGun > 0) {
      const disYerler = rotasyonlar.filter((x) => !x.kadroMu);
      const disGun = disYerler.reduce((t, x) => t + x.gun, 0);
      const disOran = disGun / toplamFiiliGun;
      if (disOran >= 0.2) {
        rotasyonUyarisi = {
          kadroMagazaId: g.find((x) => x.gorev === "KASA" || x.gorev === "DEPO")?.magazaId ?? null,
          toplamGun: toplamFiiliGun,
          disGun,
          disOran,
          yerler: rotasyonlar,
        };
        const ozetYerler = disYerler.map((y) => `${y.ad} (${y.gun} gün${y.magazaYuzde ? `, %${Math.floor(Number(y.magazaYuzde) * 100 + 1e-7)}` : ""})`).join(", ");
        sonuc.uyarilar.push(`Farklı mağazada %${Math.round(disOran * 100)} (${disGun}/${toplamFiiliGun} gün) çalıştı: ${ozetYerler}`);
      }
    }
    // Kotalı müdür uyarısı
    const kotaliMudurUyarisi = g.some((x) => x.gorev === "MUDUR") && kisiMagazalari.some((m) => m.kotaKurus > 0) && !dg.some((d) => d.hucre === "mud");
    if (kotaliMudurUyarisi) sonuc.uyarilar.push("Bu müdürün kotası var, çarpanını kontrol edin");
    kalanBorc.set(k.kisiAnahtari, borc - sonuc.sayimKurus);
    const iade = (kendi: boolean) => st.filter((s) => kadro.has(n(s.magaza_id)) === kendi).reduce((t, s) => t + n(s.iade_kurus), 0);
    satirlar.push({
      personelId: k.id, adSoyad: k.ad, sicil: k.sicil, firmaId: k.firmaId, firmaAd: k.firmaAd, bordroda: k.bordroda, gorevler: g, sonuc, magazalar: kisiMagazalari,
      degisiklikler: dg.map((d): PrimDegisikligi => ({ hucre: d.hucre, magazaId: n(d.magaza_id), verilen: d.verilen, kural: d.kural, kuralDegisti: !esitMi(d.kural, kuralDegeri({ sonuc, magazalar: kisiMagazalari }, d.hucre, n(d.magaza_id), magazalar)), sebep: d.sebep, kaydeden: d.kaydeden, zaman: d.zaman.toISOString() })),
      sayimBorcKurus: borc, satisKurus: st.reduce((t, s) => t + n(s.satis_kurus), 0), netKurus: st.reduce((t, s) => t + n(s.net_kurus), 0), kotaKurus: kisiMagazalari.reduce((t, s) => t + s.kotaKurus, 0),
      iadeKendiKurus: iade(true), iadeBaskaKurus: iade(false), onlineUrun: urun, onlineKusurlu: kusurlu, onayliKurus: onayli.get(k.id) ?? null,
      rotasyonlar, rotasyonUyarisi, kotaliMudurUyarisi, kadroLokasyonAd: k.lokasyonAd,
    });
  }
  satirlar.sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, "tr") || a.personelId - b.personelId);
  digerKisiler.sort((a, b) => a.ad.localeCompare(b.ad, "tr"));

  const franchiseMagazaIdler = new Set(magazaDb.filter((m) => m.franchise).map((m) => n(m.id)));
  const onlineSatisMi = (s: SatirDb) =>
    s.personel_id === null
    && !s.yoksay
    && (ONLINE_KANAL_KODLARI.has(s.sicil.trim().toUpperCase())
      || /online/.test(sade(s.ad))
      || /online/.test(sade(s.magaza_ad)));
  const franchiseSatisMi = (s: SatirDb) =>
    !s.yoksay
    && s.personel_id === null
    && s.magaza_id !== null
    && franchiseMagazaIdler.has(n(s.magaza_id));
  const ozelSatisDonustur = (s: SatisDb): PrimOzelSatisSatiri => ({
    id: n(s.id), sicil: s.sicil, ad: s.ad, magazaAd: s.magaza_ad,
    satisKurus: n(s.satis_kurus), iadeKurus: n(s.iade_kurus), netKurus: n(s.net_kurus),
  });
  const onlineSatislar: PrimOzelSatisSatiri[] = satisCozulu.filter(onlineSatisMi).map(ozelSatisDonustur);
  const franchiseSatislar: PrimOzelSatisSatiri[] = satisCozulu.filter((s) => !onlineSatisMi(s) && franchiseSatisMi(s)).map(ozelSatisDonustur);

  const adla = new Map<string, number | null>();
  for (const k of herkes) if (k.bordroda) { const a = sade(k.ad); adla.set(a, adla.has(a) ? null : k.id); }
  const eslesmeyen = (tur: PrimSatirTuru, l: SatirDb[], kurus: (s: never) => number, adet: (s: never) => number, magazaGerek: boolean): PrimEslesmeyen[] =>
    l.filter((s) => !s.yoksay && (s.personel_id === null || (magazaGerek && s.magaza_id === null))).map((s) => {
      const kisiYok = s.personel_id === null;
      const oneriPersonelId = kisiYok ? (adla.get(sade(s.ad)) ?? null) : null;
      return {
        tur, id: n(s.id), sicil: s.sicil, ad: s.ad, magazaAd: s.magaza_ad, kurus: kurus(s as never), adet: adet(s as never),
        kisiYok, magazaYok: magazaGerek && s.magaza_id === null, oneriPersonelId,
        durumNotu: kisiYok && !oneriPersonelId ? AKTIF_DEGIL_UYARISI : null,
      };
    });
  const eslesmeyenler = [
    ...eslesmeyen("satis", satisCozulu.filter((s) => !onlineSatisMi(s) && !franchiseSatisMi(s)), (s: SatisDb) => n(s.net_kurus), () => 0, true),
    ...eslesmeyen("kota", kotaCozulu, (s: KotaDb) => n(s.kota_kurus), () => 0, true),
    ...eslesmeyen("online", onlineCozulu, (s: OnlineDb) => n(s.tutar_kurus ?? 0), (s: OnlineDb) => s.urun, false),
  ];
  const bolgeler = bolgeAdlari.map((b) => {
    const o = bolgeOzeti(p, b, magazalar.values());
    const reelMagazalar: PrimBolgeMagazaOzeti[] = magazaDb
      .filter((m) => m.bolge === b)
      .map((m) => {
        const s = magazalar.get(n(m.id))!;
        const ort = belgeOrtalamasi(s);
        return { magazaId: s.id, ad: s.ad, ciroKurus: s.ciroKurus, kotaKurus: s.kotaKurus, yuzde: gecerliMagazaYuzdesi(s).toString(), belge: ort?.toString() ?? null };
      });
    const destekMagazalar: PrimDestekMagaza[] = destekDb
      .filter((d) => d.bolge === b && magazalar.has(n(d.magaza_id)))
      .map((d) => {
        const s = magazalar.get(n(d.magaza_id))!;
        const ort = belgeOrtalamasi(s);
        return {
          id: n(d.id), magazaId: s.id, ad: s.ad, reelBolge: s.bolge, ciroKurus: s.ciroKurus, kotaKurus: s.kotaKurus,
          yuzde: gecerliMagazaYuzdesi(s).toString(), belge: ort?.toString() ?? null, not: d.not_metni,
        };
      });
    return { ...o, bolge: b, yuzde: o.yuzde.toString(), belgeOrt: o.belgeOrt.toString(), reelMagazalar, destekMagazalar };
  });
  const kisiMap = new Map(herkes.map((k) => [k.id, k]));
  const odemeTablosu: PrimOdemeSatiri[] = [];
  for (const k of satirlar) {
    const kayitliDagitim = dagitimMap.get(k.personelId) ?? [];
    if (k.sonuc.toplamKurus === 0 && k.sonuc.netKurus === 0 && k.onayliKurus === null && !kayitliDagitim.length) continue;
    const anahtar = kisiMap.get(k.personelId)?.kisiAnahtari ?? `p${k.personelId}`;
    const basliklar = hedefMap.get(anahtar) ?? [];
    const ciftBordro = basliklar.length >= 2;
    if (!ciftBordro) {
      const hedefler: PrimOdemeHedefi[] = basliklar.map((b) => ({
        hedefPersonelId: b.hedefPersonelId,
        hedefIstihdamId: b.hedefIstihdamId,
        firmaId: b.firmaId,
        firmaAd: b.firmaAd,
        subeAd: b.subeAd,
        donemEtiketi: b.donemEtiketi,
        tutarKurus: k.sonuc.netKurus,
        oneriDurumu: sonOneriDurum.get(hedefAnahtar(b.hedefPersonelId, b.hedefIstihdamId)) ?? null,
      }));
      odemeTablosu.push({
        kaynakPersonelId: k.personelId,
        adSoyad: k.adSoyad,
        sicil: k.sicil,
        netKurus: k.sonuc.netKurus,
        sayimKurus: k.sonuc.sayimKurus,
        toplamKurus: k.sonuc.toplamKurus,
        ciftBordro: false,
        paylasimTamam: true,
        dagitilanKurus: basliklar.length ? k.sonuc.netKurus : 0,
        farkKurus: basliklar.length ? 0 : k.sonuc.netKurus,
        hedefler,
      });
    } else {
      const tutarHarita = new Map(kayitliDagitim.map((d) => [hedefAnahtar(n(d.hedef_personel_id), nn(d.hedef_istihdam_id)), n(d.tutar_kurus)]));
      const hedefler: PrimOdemeHedefi[] = basliklar.map((b) => ({
        hedefPersonelId: b.hedefPersonelId,
        hedefIstihdamId: b.hedefIstihdamId,
        firmaId: b.firmaId,
        firmaAd: b.firmaAd,
        subeAd: b.subeAd,
        donemEtiketi: b.donemEtiketi,
        tutarKurus: tutarHarita.get(hedefAnahtar(b.hedefPersonelId, b.hedefIstihdamId)) ?? 0,
        oneriDurumu: sonOneriDurum.get(hedefAnahtar(b.hedefPersonelId, b.hedefIstihdamId)) ?? null,
      }));
      const gecerliAnahtarlar = new Set(basliklar.map((b) => hedefAnahtar(b.hedefPersonelId, b.hedefIstihdamId)));
      const gecersizKayitVar = kayitliDagitim.some((d) => !gecerliAnahtarlar.has(hedefAnahtar(n(d.hedef_personel_id), nn(d.hedef_istihdam_id))));
      const dagitilanKurus = hedefler.reduce((t, x) => t + x.tutarKurus, 0);
      const farkKurus = k.sonuc.netKurus - dagitilanKurus;
      const paylasimTamam = k.sonuc.netKurus === 0 || (kayitliDagitim.length > 0 && !gecersizKayitVar && farkKurus === 0);
      odemeTablosu.push({
        kaynakPersonelId: k.personelId,
        adSoyad: k.adSoyad,
        sicil: k.sicil,
        netKurus: k.sonuc.netKurus,
        sayimKurus: k.sonuc.sayimKurus,
        toplamKurus: k.sonuc.toplamKurus,
        ciftBordro: true,
        paylasimTamam,
        dagitilanKurus,
        farkKurus,
        hedefler,
      });
    }
  }
  odemeTablosu.sort((a, b) =>
    Number(b.ciftBordro && !b.paylasimTamam) - Number(a.ciftBordro && !a.paylasimTamam)
    || Number(b.ciftBordro) - Number(a.ciftBordro)
    || a.adSoyad.localeCompare(b.adSoyad, "tr")
    || a.kaynakPersonelId - b.kaynakPersonelId);
  const alanMuduruSet = new Set<number>();
  const alanMudurleri: PrimAlanMuduru[] = [];
  for (const g of gorevDb) {
    if (!/alan mudur/.test(sade(g.unvan))) continue;
    const pid = n(g.personel_id);
    if (alanMuduruSet.has(pid)) continue;
    alanMuduruSet.add(pid);
    const k = kisiMap.get(pid);
    if (!k) continue;
    alanMudurleri.push({ personelId: pid, adSoyad: k.ad, unvan: g.unvan, firmaAd: k.firmaAd, ucretKurus: n(g.ucret_kurus), primGunu: g.prim_gunu });
  }
  alanMudurleri.sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, "tr"));
  const mudurluMagazalar = new Set<number>();
  for (const k of satirlar) for (const g of k.gorevler) if (g.gorev === "MUDUR" && g.magazaId !== null) mudurluMagazalar.add(g.magazaId);
  const mudursuzMagazalar: PrimMudursuzMagaza[] = magazaDb
    .filter((m) => m.tur !== "CADIR" && !m.franchise && !/online/.test(sade(m.ad)) && (n(m.ciro_kurus) > 0 || n(m.kota_kurus) > 0) && !mudurluMagazalar.has(n(m.id)))
    .map((m) => {
      const s = magazalar.get(n(m.id))!;
      return { magazaId: n(m.id), ad: m.ad, yuzde: gecerliMagazaYuzdesi(s).toString() };
    });
  return {
    yil, ay, ayModu: ayModu(yalitim), parametreDonemi: prm.gecerlilik, parametre: p, kisiler: satirlar, odemeTablosu, digerKisiler, eslesmeyenler, onlineSatislar, franchiseSatislar, bolgeler, lokasyonGruplari, mudursuzMagazalar, alanMudurleri,
    yoksayilan: [...satisDb, ...kotaDb, ...onlineDb].filter((s) => s.yoksay).length,
    magazalar: magazaDb.map((m): PrimMagazaSatiri => {
      const s = magazalar.get(n(m.id))!, my = gecerliMagazaYuzdesi(s), o = belgeOrtalamasi(s), b = basamak(p.basamaklar, my);
      return { ...s, kod: m.kod, adlar: m.adlar, lokasyonId: efektifLokId.get(n(m.id)) ?? null, kotasizTablo: m.kotasiz_tablo, franchise: !!m.franchise, yuzde: my.toString(), kuralYuzde: magazaYuzdesi(s).toString(), elleYuzde: m.elle_yuzde, elleYuzdeSebep: m.elle_yuzde_sebep, elleYuzdeKaydeden: m.elle_yuzde_kaydeden, belge: o?.toString() ?? null, mudurCarpani: b.mudur, kasaKurus: b.kasaKurus, belgePrimiKurus: o ? basamak(p.belge, o).kurus : 0 };
    }),
    ozet: ozetle(c, satirlar, kontrolEt(satirlar, odemeTablosu, magazalar, eslesmeyenler, bolgeler.map((b) => b.bolge), c?.sayim_kesintisi != null, mudursuzMagazalar, franchiseMagazaIdler), oneriDb),
  };
}

function kontrolEt(l: PrimKisiSatiri[], odemeTablosu: PrimOdemeSatiri[], magazalar: Map<number, PrimMagaza>, eslesmeyenler: PrimEslesmeyen[], bolgeler: string[], sayimSecildi: boolean, mudursuzMagazalar: PrimMudursuzMagaza[], franchiseIdler: ReadonlySet<number>): PrimKontrolu[] {
  const r: PrimKontrolu[] = [];
  const ekle = (kod: string, seviye: PrimKontrolu["seviye"], metin: string, ayrinti: string[]) => r.push({ kod, seviye, metin, adet: ayrinti.length, ayrinti: ayrinti.slice(0, 200) });
  ekle("eslesmeyen", "DURDURUR", "Kişisi ya da mağazası bulunamayan satır", eslesmeyenler.map((e) => `${e.tur === "satis" ? "Satış" : e.tur === "kota" ? "Kota" : "Online"}: ${e.sicil || "sicilsiz"} ${e.ad}${e.magazaAd ? `, ${e.magazaAd}` : ""}`));
  ekle("sebep", "DURDURUR", "Sebebi yazılmamış değişiklik", l.filter((k) => k.degisiklikler.some((d) => !d.sebep.trim())).map((k) => k.adSoyad));
  ekle("bordroda-yok", "DURDURUR", "Primi olup bu ay bordroda olmayan kişi", l.filter((k) => !k.bordroda && k.sonuc.toplamKurus > 0).map((k) => `${k.adSoyad} (${k.firmaAd})`));
  ekle("cift-bordro", "DURDURUR", "Çift bordrolu kişide prim paylaşımı yapılmadı", odemeTablosu.filter((x) => x.ciftBordro && !x.paylasimTamam).map((x) => `${x.adSoyad} (${x.hedefler.length} bordro, net ${(x.netKurus / 100).toLocaleString("tr-TR")} TL)`));
  ekle("sayim-secimi", "DURDURUR", "Sayım borcu var; bu ay kesinti yapılıp yapılmayacağı seçilmedi", sayimSecildi ? [] : l.filter((k) => k.sayimBorcKurus > 0 && k.sonuc.toplamKurus > 0).map((k) => k.adSoyad));
  ekle("bolge-primsiz", "UYARIR", "Primi hesaplanmamış bölge müdürü", [
    ...l.filter((k) => k.gorevler.some((g) => g.gorev === "BOLGE") && k.sonuc.toplamKurus === 0).map((k) => k.adSoyad),
    ...bolgeler.filter((b) => !l.some((k) => k.gorevler.some((g) => g.gorev === "BOLGE" && g.bolge === b))).map((b) => `${b} bölgesinin müdürü eşleşmedi`),
  ]);
  const kotalar = new Map<number, number>();
  for (const k of l) for (const s of k.sonuc.kotalar) kotalar.set(s.magazaId, (kotalar.get(s.magazaId) ?? 0) + s.kotaKurus);
  ekle("magaza-kotasiz", "UYARIR", "Satışı olup kotası girilmemiş mağaza", [...magazalar.values()].filter((m) => (m.tur === "NORMAL" || m.tur === "VALMENTI") && !franchiseIdler.has(m.id) && !/online/.test(sade(m.ad)) && m.ciroKurus > 0 && !m.kotaKurus).map((m) => m.ad));
  ekle("kota-toplami", "UYARIR", "Kişisel kotaları toplamı mağaza kotasına eşit olmayan mağaza", [...magazalar.values()].filter((m) => kotalar.has(m.id) && kotalar.get(m.id) !== m.kotaKurus).map((m) => m.ad));
  ekle("kota-satis", "UYARIR", "Kotası olup satışı olmayan ya da satışı olup kotası olmayan satıcı", l.filter((k) => (k.kotaKurus > 0 && k.satisKurus === 0) || (k.kotaKurus === 0 && k.satisKurus > 0 && k.gorevler.some((g) => g.gorev === "SATIS" && magazalar.get(g.magazaId ?? 0)?.tur !== "KOTASIZ"))).map((k) => k.adSoyad));
  ekle("kasa-rotasyon", "UYARIR", "Farklı mağazada %20+ çalışan kasa/depo personeli", l.filter((k) => k.rotasyonUyarisi !== null).map((k) => {
    const r = k.rotasyonUyarisi!;
    const dis = r.yerler.filter((y) => !y.kadroMu).map((y) => `${y.ad} ${y.gun}g${y.magazaYuzde ? ` (%${Math.floor(Number(y.magazaYuzde) * 100 + 1e-7)})` : ""}`).join(", ");
    return `${k.adSoyad}: %${Math.round(r.disOran * 100)} (${r.disGun}/${r.toplamGun} gün) — ${dis}`;
  }));
  ekle("kotali-mudur", "UYARIR", "Kotası olan müdür — çarpanını kontrol edin", l.filter((k) => k.kotaliMudurUyarisi).map((k) => `${k.adSoyad}: kota ${Math.round(k.kotaKurus / 100).toLocaleString("tr-TR")} TL`));
  ekle("mudursuz-magaza", "UYARIR", "Müdürü olmayan mağaza", mudursuzMagazalar.map((m) => `${m.ad} (%${Math.floor(Number(m.yuzde) * 100 + 1e-7)})`));
  ekle("kisi-uyarisi", "UYARIR", "Girdisi eksik kişi", l.filter((k) => k.sonuc.uyarilar.length).map((k) => `${k.adSoyad}: ${k.sonuc.uyarilar.join("; ")}`));
  return r;
}

function ozetle(c: Calisma | null, l: PrimKisiSatiri[], kontroller: PrimKontrolu[], oneriler: Array<{ personel_id: number; istihdam_id: number | null; durum: string; kaynak_surum: number }>): PrimOzeti {
  // Hedef bordro satırının yalnız en son önerisi sayılır; reddedilen ya da geri alınan varsa çalışma değişmeden de yeniden gönderilebilir
  const son = new Map<string, string>();
  for (const o of [...oneriler].sort((a, b) => a.kaynak_surum - b.kaynak_surum)) son.set(hedefAnahtar(n(o.personel_id), nn(o.istihdam_id)), o.durum);
  const top = (f: (k: PrimKisiSatiri) => number) => l.reduce((t, k) => t + f(k), 0), say = (d: string) => [...son.values()].filter((x) => x === d).length;
  return {
    durum: c?.durum ?? "YOK", surum: c?.surum ?? 0, sayimKesintisi: c?.sayim_kesintisi ?? null, kadroZamani: c?.kadro_zamani?.toISOString() ?? null, lokasyonGrupId: c?.lokasyon_grup_id ?? null,
    netKurus: top((k) => k.sonuc.netKurus), sayimKurus: top((k) => k.sonuc.sayimKurus), toplamKurus: top((k) => k.sonuc.toplamKurus), kuralToplamKurus: top((k) => k.sonuc.kuralToplamKurus),
    kisiSayisi: l.length, primliSayisi: l.filter((k) => k.sonuc.netKurus > 0).length, degisenSayisi: l.filter((k) => k.degisiklikler.length).length, kontroller,
    oneri: { bekleyen: say("onerildi"), onayli: say("onaylandi"), reddedilen: say("reddedildi"), geriAlinan: say("geri_alindi") },
  };
}

/** Merkez - Depo kapsamı: MERKEZ_OP / LOJISTIK_OP gruplarına üye atanmışsa onlar, yoksa lokasyon.birim IN ('MERKEZ', 'DEPO'). */
export async function merkezDepoLokasyonlari(q: Q): Promise<number[]> {
  const grupLok = (await q.query<{ id: number }>(
    `WITH RECURSIVE alt(id) AS (
       SELECT g.id FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id = g.tip_id
        WHERE t.kod = 'OPERASYON' AND g.kod IN ('MERKEZ_OP', 'LOJISTIK_OP') AND g.aktif = 1 AND t.aktif = 1
       UNION ALL
       SELECT g.id FROM lokasyon_grup g JOIN alt ON g.ust_id = alt.id WHERE g.aktif = 1
     )
     SELECT DISTINCT u.lokasyon_id AS id FROM lokasyon_grup_uye u JOIN alt ON alt.id = u.grup_id JOIN lokasyon l ON l.id = u.lokasyon_id WHERE l.aktif = TRUE`,
  )).rows.map((r) => n(r.id));
  let lokIdler = grupLok;
  if (!lokIdler.length) {
    lokIdler = (await q.query<{ id: number }>("SELECT id FROM lokasyon WHERE aktif = TRUE AND birim IN ('MERKEZ', 'DEPO')")).rows.map((r) => n(r.id));
  }
  return lokIdler;
}

/** Prim / İkramiye karşılama ekranı için üç bloğun güncel özeti (tüm firmalar). */
export async function girisOzeti(q: Q): Promise<PrimGirisOzeti> {
  const son = (await q.query<{ yil: number; ay: number; toplam: number }>(
    "SELECT yil, ay, COUNT(*) OVER()::int AS toplam FROM prim_calisma ORDER BY yil DESC, ay DESC LIMIT 1",
  )).rows[0];
  let magaza: PrimGirisOzeti["magaza"] = {
    sonDonem: null, durum: "YOK", kisiSayisi: 0, primliSayisi: 0, netKurus: 0, bekleyenOnay: 0, onayliSayisi: 0, toplamCalisma: 0, kapsamAd: null,
  };
  if (son) {
    const a = await ayGetir(q, son.yil, son.ay);
    magaza = {
      sonDonem: { yil: son.yil, ay: son.ay },
      durum: a.ozet.durum,
      kisiSayisi: a.ozet.kisiSayisi,
      primliSayisi: a.ozet.primliSayisi,
      netKurus: a.ozet.netKurus,
      bekleyenOnay: a.ozet.oneri.bekleyen,
      onayliSayisi: a.ozet.oneri.onayli,
      toplamCalisma: n(son.toplam),
      kapsamAd: a.ozet.lokasyonGrupId ? (a.lokasyonGruplari.find((g) => g.id === a.ozet.lokasyonGrupId)?.ad ?? null) : null,
    };
  }

  const lokIdler = await merkezDepoLokasyonlari(q);
  const personelSayisi = lokIdler.length
    ? n((await q.query<{ s: string }>("SELECT COUNT(*) AS s FROM personel WHERE isten_cikis IS NULL AND lokasyon_id = ANY($1::bigint[])", [lokIdler])).rows[0]?.s ?? 0)
    : 0;
  return { magaza, ikramiye: await calismaOzeti(q, "IKRAMIYE"), merkezDepo: { ...(await calismaOzeti(q, "MERKEZ_DEPO")), lokasyonSayisi: lokIdler.length, personelSayisi } };
}

/* ---- Elle değişiklik ---- */
const kisiHesabi = async (q: Q, yil: number, ay: number, personelId: number): Promise<PrimHucreSonucu & { magazalar: Map<number, PrimMagaza> }> => {
  const a = await ayGetir(q, yil, ay);
  return { kisi: a.kisiler.find((k) => k.personelId === personelId) ?? null, ozet: a.ozet, magazalar: new Map(a.magazalar.map((m) => [m.id, m])) };
};
const kisiSonucu = async (q: Q, yil: number, ay: number, personelId: number): Promise<PrimHucreSonucu> => { const { kisi, ozet } = await kisiHesabi(q, yil, ay, personelId); return { kisi, ozet }; };
const personelVar = async (q: Q, id: number) => { if (!(await q.query("SELECT 1 FROM personel WHERE id = $1", [id])).rows[0]) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı"); };
const CARPAN = new Set(["sat", "mud", "bol", "yuz", "myz"]);

/** `deger` null: kural değerine dön. Çarpan hücrelerinde ondalık metin, tutar hücrelerinde kuruş. */
export async function hucreYaz(q: Istemci, yil: number, ay: number, personelId: number, hucre: PrimDegisenHucre, magazaId: number, deger: string | null, y: Yapan): Promise<PrimHucreSonucu> {
  await personelVar(q, personelId);
  if (hucre === "yuz" || hucre === "myz" || hucre === "kot" ? !magazaId : magazaId && hucre !== "mud") throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza yalnız kota, satır ve mağaza yüzdesinde verilir");
  const c = await calismaDuzenle(q, yil, ay, y);
  const anahtar = [c.id, personelId, hucre, magazaId];
  const eski = (await q.query<{ verilen: string; sebep: string }>("SELECT verilen, sebep FROM prim_degisiklik WHERE calisma_id = $1 AND personel_id = $2 AND hucre = $3 AND magaza_id = $4", anahtar)).rows[0];
  const { kisi: once, magazalar } = await kisiHesabi(q, yil, ay, personelId);
  const tekHucre = (hucre === "sat" || hucre === "mud") && !magazaId;
  if (deger !== null) {
    if (!/^-?\d+(\.\d+)?$/.test(deger)) throw new HttpHatasi(422, "gecersiz-girdi", "Sayı yazın");
    const d = D(deger);
    if (d.isNegative() && hucre !== "ek") throw new HttpHatasi(422, "gecersiz-girdi", "Sıfır veya daha büyük bir sayı yazın");
    if (CARPAN.has(hucre) ? d.gt(100) : !d.isInteger() || d.abs().gt(1e11)) throw new HttpHatasi(422, "gecersiz-girdi", "Değer çok büyük ya da geçersiz");
    if (hucre === "kot" && !magazalar.has(magazaId)) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza bu ayın listesinde yok");
    if (hucre === "myz" && (d.gt(10) || !once?.gorevler.some((g) => g.magazaId === magazaId))) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza yüzdesi yalnız kişinin kendi mağazasında ve en çok %1000 olabilir");
    if (tekHucre && once?.sonuc.hucreler[hucre]?.coklu) throw new HttpHatasi(422, "satir-secin", "Kişinin iki mağazada çarpanı var; değeri kişinin dökümünde mağaza satırından değiştirin");
    if (hucre === "mud" && magazaId && !once?.sonuc.satirlar.some((s) => s.magazaId === magazaId && s.tur === "MUDUR")) throw new HttpHatasi(422, "gecersiz-girdi", "Kişinin bu mağazada müdürlüğü yok");
    if (hucre === "yuz" && !(once && yuzdeSatiri(once.sonuc, magazaId))) throw new HttpHatasi(422, "gecersiz-girdi", "Bu mağazada yüzdesi değişebilecek satır yok");
    if ((hucre === "sat" || hucre === "mud" || hucre === "bol") && !once?.sonuc.hucreler[hucre]) throw new HttpHatasi(422, "gecersiz-girdi", "Bu çarpan kişinin görevinde kullanılmıyor");
    if (hucre === "say") {
      const enCok = Math.min(once?.sayimBorcKurus ?? 0, once?.sonuc.toplamKurus ?? 0);
      if (d.gt(enCok)) throw new HttpHatasi(422, "sayim-siniri", `En çok ${(enCok / 100).toLocaleString("tr-TR")} TL kesilebilir: borcu ve primi aşamaz`);
    }
  }
  const kural = once ? kuralDegeri(once, hucre, magazaId, magazalar) : "0";
  // Tek satırlı kişide hücreye yazılan değer, daha önce satıra yazılmış olanın yerine geçer
  if (tekHucre && once && !once.sonuc.hucreler[hucre]?.coklu) await q.query("DELETE FROM prim_degisiklik WHERE calisma_id = $1 AND personel_id = $2 AND hucre = $3 AND magaza_id = ANY($4)",
    [c.id, personelId, hucre === "sat" ? "yuz" : "mud", once.sonuc.satirlar.filter((s) => (hucre === "sat" ? ["SATIS", "VALMENTI", "KOTASIZ"] : ["MUDUR"]).includes(s.tur) && s.magazaId).map((s) => s.magazaId)]);
  if (deger === null || esitMi(deger, kural || "0")) await q.query("DELETE FROM prim_degisiklik WHERE calisma_id = $1 AND personel_id = $2 AND hucre = $3 AND magaza_id = $4", anahtar);
  else {
    // Aynı kişide daha önce yazılmış sebep, yeni hücreye de taşınır (ekranda kişi başına tek sebep yazılır)
    const sebep = eski?.sebep || once?.degisiklikler.find((d) => d.sebep)?.sebep || "";
    await q.query(`INSERT INTO prim_degisiklik (calisma_id, personel_id, hucre, magaza_id, verilen, kural, sebep, kaydeden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (calisma_id, personel_id, hucre, magaza_id) DO UPDATE SET verilen = EXCLUDED.verilen, kural = EXCLUDED.kural, kaydeden = EXCLUDED.kaydeden, zaman = now()`, [...anahtar, deger, kural || "0", sebep, y.kullanici]);
  }
  const s = await kisiSonucu(q, yil, ay, personelId);
  if ((s.kisi?.sonuc.satirlar.reduce((t, x) => t + x.kurus, 0) ?? 0) < 0) throw new HttpHatasi(422, "prim-eksi", "Bu değerle prim sıfırın altına düşüyor");
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_degisiklik", kayitId: personelId, islem: "GÜNCELLE", olay: "PRIM_DEGISIKLIK", eski: { yil, ay, hucre, magazaId, verilen: eski?.verilen ?? null }, yeni: { yil, ay, hucre, magazaId, kural, verilen: deger }, ip: y.ip });
  return s;
}

export async function sebepYaz(q: Istemci, yil: number, ay: number, personelId: number, sebep: string, y: Yapan): Promise<PrimHucreSonucu> {
  const c = await calismaDuzenle(q, yil, ay, y);
  const r = await q.query("UPDATE prim_degisiklik SET sebep = $3 WHERE calisma_id = $1 AND personel_id = $2", [c.id, personelId, sebep]);
  if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Bu kişide elle değişiklik yok");
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_degisiklik", kayitId: personelId, islem: "GÜNCELLE", olay: "PRIM_SEBEP", yeni: { yil, ay, sebep }, ip: y.ip });
  return kisiSonucu(q, yil, ay, personelId);
}

/** Kişinin görev satırlarını elle yazar (vekâlet, ay içinde mağaza değişikliği). null: elle satırları kaldır, bordrodan yeniden al. */
export async function gorevYaz(q: Istemci, yil: number, ay: number, personelId: number, l: PrimGorevGirdisi[] | null, y: Yapan): Promise<PrimHucreSonucu> {
  await personelVar(q, personelId);
  const c = await calismaDuzenle(q, yil, ay, y);
  const eski = (await q.query<{ gorev: string; unvan: string }>("SELECT gorev, unvan, magaza_id, bolge, ucret_kurus, prim_gunu, elle FROM prim_gorev WHERE calisma_id = $1 AND personel_id = $2 ORDER BY id", [c.id, personelId])).rows;
  await q.query("DELETE FROM prim_gorev WHERE calisma_id = $1 AND personel_id = $2", [c.id, personelId]);
  if (l) for (const g of l) {
    if (g.magazaId !== null && !(await q.query("SELECT 1 FROM prim_magaza WHERE id = $1 AND calisma_id = $2", [g.magazaId, c.id])).rows[0]) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza bu ayın listesinde yok");
    await q.query("INSERT INTO prim_gorev (calisma_id, personel_id, gorev, unvan, magaza_id, bolge, ucret_kurus, prim_gunu, prim_yuzdesi, elle) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)", [c.id, personelId, g.gorev, eski[0]?.unvan ?? "", g.magazaId, g.bolge, g.ucretKurus, g.primGunu, g.primYuzdesi ?? 100]);
  } else await kadroYenile(q, yil, ay, y);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_gorev", kayitId: personelId, islem: "GÜNCELLE", olay: "PRIM_GOREV", eski: { yil, ay, gorevler: eski }, yeni: { yil, ay, gorevler: l }, ip: y.ip });
  return kisiSonucu(q, yil, ay, personelId);
}

/** Bir çalışmanın lokasyon_id -> prim_magaza.id haritasını (Korgün eşleşmeleri dahil) çözer. */
async function calismaLokMagazaHaritasi(q: Q, calismaId: number): Promise<Map<number, number>> {
  const kopya = await ayKaynakKopyasi(q, calismaId);
  const magazaRows = (await q.query<{ id: number; kod: string; ad: string; adlar: string[]; lokasyon_id: number | null }>(
    "SELECT id, kod, ad, adlar, lokasyon_id FROM prim_magaza WHERE calisma_id = $1 ORDER BY id",
    [calismaId],
  )).rows;
  const lokAdHarita = new Map<string, number>(kopya?.lokasyonAdlari ?? []);
  if (!kopya) {
  const ekleLokAd = (ad: string, lokId: number) => { const k = sade(ad); if (k && !lokAdHarita.has(k)) lokAdHarita.set(k, lokId); };
  const eslesmeSatirlari = (await q.query<{ lokasyon_id: number; harici_ad: string; kaynak_ad: string }>(
    `SELECT e.lokasyon_id, e.harici_ad, k.ad AS kaynak_ad
       FROM lokasyon_eslesme e
       JOIN lokasyon_kaynak k ON k.id = e.kaynak_id
      ORDER BY CASE WHEN lower(k.ad) LIKE 'korg%' THEN 0 ELSE 1 END, k.sira, e.id`,
  )).rows;
  for (const e of eslesmeSatirlari) if (/^korg/i.test(sade(e.kaynak_ad))) for (const parca of e.harici_ad.split(/[;,\n]+/)) ekleLokAd(parca, n(e.lokasyon_id));
  for (const l of (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY aktif DESC, id DESC")).rows) { ekleLokAd(l.ad, n(l.id)); ekleLokAd(l.kod, n(l.id)); }
  for (const e of eslesmeSatirlari) if (!/^korg/i.test(sade(e.kaynak_ad))) for (const parca of e.harici_ad.split(/[;,\n]+/)) ekleLokAd(parca, n(e.lokasyon_id));
  }
  const lokMagaza = new Map<number, number>();
  const doluLok = new Set<number>();
  for (const m of magazaRows) {
    if (m.lokasyon_id != null) {
      const lid = n(m.lokasyon_id);
      if (!lokMagaza.has(lid)) lokMagaza.set(lid, n(m.id));
      doluLok.add(lid);
    }
  }
  for (const m of magazaRows) {
    if (m.lokasyon_id != null) continue;
    const bulunan = [m.kod, m.ad, ...m.adlar].map((a) => lokAdHarita.get(sade(a))).find((x) => x !== undefined && !doluLok.has(x));
    if (bulunan !== undefined) {
      if (!lokMagaza.has(bulunan)) lokMagaza.set(bulunan, n(m.id));
      doluLok.add(bulunan);
    }
  }
  return lokMagaza;
}

/** Mağazaya Müdür / Kasa / Depo sorumlusu atar veya prim gününü / kök prim %'sini günceller (yalnız bu ay, elle satır). */
export async function bolgeGruplari(q: Q): Promise<PrimBolgeGrubu[]> {
  const r = (await q.query<{ id: number; ad: string; tip_kod: string; tip_ad: string; uye: string }>(
    `SELECT g.id,g.ad,t.kod AS tip_kod,t.ad AS tip_ad,(SELECT count(*) FROM lokasyon_grup_uye u WHERE u.grup_id=g.id) AS uye
     FROM lokasyon_grup g JOIN lokasyon_tipi t ON t.id=g.tip_id
     WHERE g.aktif=1 AND t.aktif=1 AND t.gruplamali=1 ORDER BY t.sira,g.id`)).rows;
  return r.filter(g => { const ad = sade(`${g.tip_kod} ${g.tip_ad}`).replaceAll("_", " "); return /bolge/.test(ad) && /mudur/.test(ad); })
    .map(g => ({ id: n(g.id), ad: g.ad, uyeSayisi: n(g.uye) }));
}

/** Gruplardan okunan üyeler yalnız seçili prim ayına kopyalanır; canlı bağlantı kurulmaz. */
export async function bolgeGruplarindanAl(q: Istemci, yil: number, ay: number, y: Yapan): Promise<PrimBolgeAktarimSonucu> {
  const c = await calismaDuzenle(q, yil, ay, y), gruplar = await bolgeGruplari(q);
  if (!gruplar.length) throw new HttpHatasi(422, "bolge-grubu-yok", "Parametreler > Lokasyonlar gruplamasında Bölge Müdürü tipi ve grupları bulunamadı");
  if (new Set(gruplar.map(g => sade(g.ad))).size !== gruplar.length) throw new HttpHatasi(422, "bolge-grup-adi-belirsiz", "Aynı adlı birden fazla Bölge Müdürü grubu var; grup adlarını tekilleştirin");
  const uyeler = (await q.query<{ grup_id: number; lokasyon_id: number; kod: string; ad: string }>(
    `WITH RECURSIVE alt(kok,id,yol) AS (
       SELECT id,id,ARRAY[id] FROM lokasyon_grup WHERE id=ANY($1::bigint[])
       UNION ALL SELECT a.kok,g.id,a.yol||g.id FROM alt a JOIN lokasyon_grup g ON g.ust_id=a.id WHERE g.aktif=1 AND NOT g.id=ANY(a.yol)
     ) SELECT DISTINCT a.kok AS grup_id,u.lokasyon_id,l.kod,l.ad FROM alt a
       JOIN lokasyon_grup_uye u ON u.grup_id=a.id JOIN lokasyon l ON l.id=u.lokasyon_id ORDER BY a.kok,u.lokasyon_id`, [gruplar.map(g => g.id)])).rows;
  const sahipler = new Map<number, number>();
  for (const u of uyeler) {
    const onceki = sahipler.get(n(u.lokasyon_id));
    if (onceki !== undefined && onceki !== n(u.grup_id)) throw new HttpHatasi(422, "bolge-cakismasi", "Bir mağaza birden fazla Bölge Müdürü grubunda; Parametreler'deki üyelikleri düzeltin");
    sahipler.set(n(u.lokasyon_id), n(u.grup_id));
  }
  const mevcutAy = await ayGetir(q, yil, ay), r = await yalitimBul(q, c.id);
  const kisilerAy = r?.baglam.herkes ?? await kisiler(q, yil, ay);
  const eslesmeler = gruplar.map(g => ({ g, adaylar: mevcutAy.kisiler.filter(k => k.gorevler.some(x => x.gorev === "BOLGE") && sade(k.adSoyad) === sade(g.ad)) }));
  if (eslesmeler.some(e => e.adaylar.length > 1)) throw new HttpHatasi(422, "bolge-kisi-belirsiz", "Bir grup adı birden fazla bölge müdürüyle eşleşiyor; kişi ve grup adlarını kontrol edin");
  const uyarilar = eslesmeler.filter(e => e.adaylar.length === 0).map(e => `${e.g.ad}: kadroda aynı adla bölge müdürü bulunamadı; kadroyu alın veya kişinin bölgesini elle seçin`);
  const lokMagaza = new Map(mevcutAy.magazalar.filter(m => m.lokasyonId !== null).map(m => [m.lokasyonId!, m.id]));
  const eksikler = uyeler.filter(u => !lokMagaza.has(n(u.lokasyon_id)));
  const tekEksik = [...new Map(eksikler.map(u => [n(u.lokasyon_id), u])).values()];
  if (tekEksik.length) {
    await q.query(`INSERT INTO prim_magaza (calisma_id,lokasyon_id,kod,ad)
      SELECT $1,x.lok,x.kod,x.ad FROM unnest($2::bigint[],$3::text[],$4::text[]) AS x(lok,kod,ad)
      ON CONFLICT (calisma_id,ad) DO NOTHING`, [c.id, tekEksik.map(u => n(u.lokasyon_id)), tekEksik.map(u => u.kod), tekEksik.map(u => u.ad)]);
  }
  // Ad eşleşmesiyle çözülmüş lokasyonları da kalıcı aylık eşleşmeye dönüştür.
  if (lokMagaza.size) await q.query(`UPDATE prim_magaza m SET lokasyon_id=x.lok FROM unnest($2::bigint[],$3::bigint[]) AS x(lok,mid)
    WHERE m.calisma_id=$1 AND m.id=x.mid AND m.lokasyon_id IS NULL`, [c.id, [...lokMagaza.keys()], [...lokMagaza.values()]]);
  const tumMag = (await q.query<{ id: number; lokasyon_id: number | null }>("SELECT id,lokasyon_id FROM prim_magaza WHERE calisma_id=$1", [c.id])).rows;
  if (uyeler.some(u => !tumMag.some(m => nn(m.lokasyon_id) === n(u.lokasyon_id)))) throw new HttpHatasi(422, "magaza-eslesmesi-belirsiz", "Bazı grup mağazaları ayın mağazalarıyla eşleştirilemedi; mağaza/lokasyon eşleşmelerini kontrol edin");
  const grupAdlari = new Map(gruplar.map(g => [g.id, g.ad]));
  const yenilenenAdlar = [...new Set([...gruplar.map(g => g.ad), ...(r?.baglam.bolgeAktarimi ?? []).map(g => g.ad)])];
  await q.query("UPDATE prim_magaza SET bolge=NULL WHERE calisma_id=$1 AND bolge=ANY($2::text[])", [c.id, yenilenenAdlar]);
  await q.query("UPDATE prim_gorev SET bolge=NULL WHERE calisma_id=$1 AND gorev='BOLGE' AND bolge=ANY($2::text[])", [c.id, yenilenenAdlar]);
  if (uyeler.length) await q.query(`UPDATE prim_magaza m SET bolge=x.bolge FROM unnest($2::bigint[],$3::text[]) AS x(lok,bolge)
    WHERE m.calisma_id=$1 AND m.lokasyon_id=x.lok`, [c.id, uyeler.map(u => n(u.lokasyon_id)), uyeler.map(u => grupAdlari.get(n(u.grup_id))!)]);
  const pidler: number[] = [], bolgeler: string[] = [];
  for (const e of eslesmeler) if (e.adaylar[0] && kisilerAy.some(k => k.id === e.adaylar[0]!.personelId)) { pidler.push(e.adaylar[0].personelId); bolgeler.push(e.g.ad); }
  if (pidler.length) await q.query(`UPDATE prim_gorev g SET bolge=x.bolge FROM unnest($2::bigint[],$3::text[]) AS x(pid,bolge)
    WHERE g.calisma_id=$1 AND g.personel_id=x.pid AND g.gorev='BOLGE'`, [c.id, pidler, bolgeler]);
  if (r) await q.query("UPDATE prim_ay_yalitim SET baglam=jsonb_set(baglam,'{bolgeAktarimi}',$2),surum=surum+1 WHERE calisma_id=$1", [c.id, JSON.stringify(gruplar.map(g => ({ id: g.id, ad: g.ad, lokasyonIdler: uyeler.filter(u => n(u.grup_id) === g.id).map(u => n(u.lokasyon_id)) })))]);
  const sonMagazalar = (await q.query("SELECT id,bolge FROM prim_magaza WHERE calisma_id=$1 ORDER BY id", [c.id])).rows;
  const sonGorevler = (await q.query("SELECT personel_id,bolge FROM prim_gorev WHERE calisma_id=$1 AND gorev='BOLGE' ORDER BY id", [c.id])).rows;
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_BOLGE_GRUP_AKTAR",
    eski: { hesaplar: { magazalar: mevcutAy.magazalar.map(m => ({ id: m.id, bolge: m.bolge })), gorevler: mevcutAy.kisiler.flatMap(k => k.gorevler.filter(g => g.gorev === "BOLGE").map(g => ({ personel_id: k.personelId, bolge: g.bolge }))) } },
    yeni: { yil, ay, grupIdler: gruplar.map(g => g.id), magaza: sahipler.size, mudur: pidler.length, hesaplar: { magazalar: sonMagazalar, gorevler: sonGorevler } }, ip: y.ip });
  return { grup: gruplar.length, magaza: sahipler.size, mudur: pidler.length, uyarilar };
}

/** Mağazaya Müdür / Kasa / Depo sorumlusu atar veya prim gününü / kök prim %'sini günceller (yalnız bu ay, elle satır). */
export async function mkdAta(
  q: Istemci,
  yil: number,
  ay: number,
  magazaId: number,
  personelId: number,
  gorev: "MUDUR" | "KASA" | "DEPO",
  primGunuGirdi: number | null,
  primYuzdesiGirdi: number | null,
  y: Yapan,
): Promise<PrimHucreSonucu> {
  await personelVar(q, personelId);
  const c = await calismaDuzenle(q, yil, ay, y);
  const magaza = (await q.query<{ id: number; ad: string; lokasyon_id: number | null }>("SELECT id, ad, lokasyon_id FROM prim_magaza WHERE id = $1 AND calisma_id = $2", [magazaId, c.id])).rows[0];
  if (!magaza) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza bu ayın listesinde yok");
  const lokMagaza = await calismaLokMagazaHaritasi(q, c.id);
  const mevcut = (await q.query<{ gorev: PrimGorevi; unvan: string; magaza_id: number | null; lokasyon_id: number | null; bolge: string | null; ucret_kurus: number; prim_gunu: number; prim_yuzdesi: string | number; elle: boolean }>(
    "SELECT gorev, unvan, magaza_id, lokasyon_id, bolge, ucret_kurus, prim_gunu, prim_yuzdesi, elle FROM prim_gorev WHERE calisma_id = $1 AND personel_id = $2 ORDER BY id",
    [c.id, personelId],
  )).rows;
  let ucretKurus = mevcut[0] ? n(mevcut[0].ucret_kurus) : 0;
  let unvan = mevcut[0]?.unvan ?? "";
  let varsayilanGun = mevcut.length ? Math.min(30, Math.max(0, mevcut.reduce((t, x) => t + x.prim_gunu, 0))) : 30;
  if (!ucretKurus || !unvan) {
    const kopya = await ayKaynakKopyasi(q, c.id);
    const aylikUcret = kopya ? new Map(kopya.ucretler).get(personelId) : null;
    if (kopya && !aylikUcret) throw new HttpHatasi(409, "ay-kisisi-yok", "Kişi bu ayın kaynak kopyasında yok; önce kadroyu bilinçli olarak yenileyin");
    if (aylikUcret) {
      if (!ucretKurus) ucretKurus = aylikUcret.ucretKurus;
      if (!unvan) unvan = aylikUcret.unvan;
    } else {
    const p = (await q.query<{ ucret_kurus: number; ucret_sekli: string; gorev: string | null }>("SELECT ucret_kurus, ucret_sekli, gorev FROM personel WHERE id = $1", [personelId])).rows[0];
    if (p) {
      if (!ucretKurus) ucretKurus = p.ucret_sekli === "GÜNLÜK" ? n(p.ucret_kurus) * 30 : n(p.ucret_kurus);
      if (!unvan) unvan = p.gorev ?? (gorev === "MUDUR" ? "Mağaza Müdürü" : gorev === "KASA" ? "Kasa Sorumlusu" : "Depo Sorumlusu");
    }
    }
  }
  const rolVarsayilanUnvan = gorev === "MUDUR" ? "Mağaza Müdürü" : gorev === "KASA" ? "Kasa Sorumlusu" : "Depo Sorumlusu";
  const cozMagazaId = (x: (typeof mevcut)[number]) => nn(x.magaza_id) ?? (x.gorev === "BOLGE" || x.lokasyon_id === null ? null : (lokMagaza.get(n(x.lokasyon_id)) ?? null));
  const yeniListe: Array<{ gorev: PrimGorevi; unvan: string; magazaId: number | null; lokasyonId: number | null; bolge: string | null; ucretKurus: number; primGunu: number; primYuzdesi: number }> =
    otomatikMudurGorevleriniBirlestir(mevcut.filter((x) => x.gorev !== "DIGER").map((x) => ({
      gorev: x.gorev,
      unvan: x.unvan,
      magazaId: cozMagazaId(x),
      lokasyonId: nn(x.lokasyon_id),
      bolge: x.bolge,
      ucretKurus: n(x.ucret_kurus),
      primGunu: x.prim_gunu,
      primYuzdesi: x.prim_yuzdesi == null ? 100 : Number(x.prim_yuzdesi),
      elle: x.elle,
    })));
  const yuzdeGecerli = (v: number | null) => (v !== null ? Math.min(200, Math.max(0, v)) : 100);
  const varIdx = yeniListe.findIndex((x) => x.gorev === gorev && x.magazaId === magazaId);
  if (varIdx < 0) {
    yeniListe.push({
      gorev,
      unvan: unvan || rolVarsayilanUnvan,
      magazaId,
      lokasyonId: nn(magaza.lokasyon_id),
      bolge: null,
      ucretKurus,
      primGunu: primGunuGirdi !== null ? Math.min(30, Math.max(0, primGunuGirdi)) : (varsayilanGun || 30),
      primYuzdesi: yuzdeGecerli(primYuzdesiGirdi),
    });
  } else {
    if (primGunuGirdi !== null) yeniListe[varIdx]!.primGunu = Math.min(30, Math.max(0, primGunuGirdi));
    if (primYuzdesiGirdi !== null) yeniListe[varIdx]!.primYuzdesi = yuzdeGecerli(primYuzdesiGirdi);
  }
  await q.query("DELETE FROM prim_gorev WHERE calisma_id = $1 AND personel_id = $2", [c.id, personelId]);
  for (const g of yeniListe) {
    await q.query(
      "INSERT INTO prim_gorev (calisma_id, personel_id, gorev, unvan, magaza_id, lokasyon_id, bolge, ucret_kurus, prim_gunu, prim_yuzdesi, elle) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)",
      [c.id, personelId, g.gorev, g.unvan, g.magazaId, g.lokasyonId, g.bolge, g.ucretKurus, g.primGunu, g.primYuzdesi],
    );
  }
  await denetimYaz(q, {
    kullanici: y.kullanici, tablo: "prim_gorev", kayitId: personelId, islem: "GÜNCELLE", olay: "PRIM_MKD_ATA",
    eski: { yil, ay, gorevler: mevcut }, yeni: { yil, ay, magazaId, magazaAd: magaza.ad, gorev, primGunu: primGunuGirdi, primYuzdesi: primYuzdesiGirdi, gorevler: yeniListe }, ip: y.ip,
  });
  return kisiSonucu(q, yil, ay, personelId);
}

/** Mağazadaki Müdür / Kasa / Depo görev satırını kaldırır; kalan görev yoksa kişiyi elle DIGER olarak bırakır. */
export async function mkdKaldir(
  q: Istemci,
  yil: number,
  ay: number,
  magazaId: number,
  personelId: number,
  gorev: "MUDUR" | "KASA" | "DEPO",
  y: Yapan,
): Promise<PrimHucreSonucu> {
  await personelVar(q, personelId);
  const c = await calismaDuzenle(q, yil, ay, y);
  const magaza = (await q.query<{ id: number; ad: string; lokasyon_id: number | null }>("SELECT id, ad, lokasyon_id FROM prim_magaza WHERE id = $1 AND calisma_id = $2", [magazaId, c.id])).rows[0];
  if (!magaza) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza bu ayın listesinde yok");
  const lokMagaza = await calismaLokMagazaHaritasi(q, c.id);
  const mevcut = (await q.query<{ gorev: PrimGorevi; unvan: string; magaza_id: number | null; lokasyon_id: number | null; bolge: string | null; ucret_kurus: number; prim_gunu: number; prim_yuzdesi: string | number; elle: boolean }>(
    "SELECT gorev, unvan, magaza_id, lokasyon_id, bolge, ucret_kurus, prim_gunu, prim_yuzdesi, elle FROM prim_gorev WHERE calisma_id = $1 AND personel_id = $2 ORDER BY id",
    [c.id, personelId],
  )).rows;
  const cozMagazaId = (x: (typeof mevcut)[number]) => nn(x.magaza_id) ?? (x.gorev === "BOLGE" || x.lokasyon_id === null ? null : (lokMagaza.get(n(x.lokasyon_id)) ?? null));
  const kalan = otomatikMudurGorevleriniBirlestir(mevcut.filter((x) => !(x.gorev === gorev && cozMagazaId(x) === magazaId)).map((x) => ({
    ...x, magazaId: cozMagazaId(x), ucretKurus: n(x.ucret_kurus), primGunu: x.prim_gunu, primYuzdesi: x.prim_yuzdesi == null ? 100 : Number(x.prim_yuzdesi),
  })));
  await q.query("DELETE FROM prim_gorev WHERE calisma_id = $1 AND personel_id = $2", [c.id, personelId]);
  if (kalan.length > 0) {
    for (const g of kalan) {
      await q.query(
        "INSERT INTO prim_gorev (calisma_id, personel_id, gorev, unvan, magaza_id, lokasyon_id, bolge, ucret_kurus, prim_gunu, prim_yuzdesi, elle) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)",
        [c.id, personelId, g.gorev, g.unvan, g.magazaId, nn(g.lokasyon_id), g.bolge, g.ucretKurus, g.primGunu, g.primYuzdesi],
      );
    }
  } else {
    const ilk = mevcut[0];
    await q.query(
      "INSERT INTO prim_gorev (calisma_id, personel_id, gorev, unvan, magaza_id, lokasyon_id, bolge, ucret_kurus, prim_gunu, prim_yuzdesi, elle) VALUES ($1,$2,'DIGER',$3,NULL,$4,NULL,$5,$6,100,TRUE)",
      [c.id, personelId, ilk?.unvan ?? "", ilk ? nn(ilk.lokasyon_id) : null, ilk ? n(ilk.ucret_kurus) : 0, ilk?.prim_gunu ?? 30],
    );
  }
  await denetimYaz(q, {
    kullanici: y.kullanici, tablo: "prim_gorev", kayitId: personelId, islem: "GÜNCELLE", olay: "PRIM_MKD_KALDIR",
    eski: { yil, ay, gorevler: mevcut }, yeni: { yil, ay, magazaId, magazaAd: magaza.ad, gorev, kalan }, ip: y.ip,
  });
  return kisiSonucu(q, yil, ay, personelId);
}

/** Müdürü olmayan mağazaya seçili personeli yalnız bu ay için müdür olarak atar (elle satır). */
export async function mudurAta(q: Istemci, yil: number, ay: number, magazaId: number, personelId: number, y: Yapan): Promise<PrimHucreSonucu> {
  return mkdAta(q, yil, ay, magazaId, personelId, "MUDUR", null, null, y);
}

/** Seçili bölgenin reel mağaza listesini günceller (`prim_magaza.bolge`). Çakışan destek kayıtları otomatik kaldırılır. */
export async function bolgeReelGuncelle(q: Istemci, yil: number, ay: number, bolge: string, magazaIdler: number[], y: Yapan): Promise<void> {
  const c = await calismaDuzenle(q, yil, ay, y);
  const tekil = [...new Set(magazaIdler)];
  if (tekil.length) {
    const bulunan = (await q.query<{ id: number }>("SELECT id FROM prim_magaza WHERE calisma_id = $1 AND id = ANY($2::bigint[])", [c.id, tekil])).rows.length;
    if (bulunan !== tekil.length) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen mağazalardan biri bu ayın listesinde yok");
  }
  const eski = (await q.query<{ id: number }>("SELECT id FROM prim_magaza WHERE calisma_id = $1 AND bolge = $2 ORDER BY id", [c.id, bolge])).rows.map((r) => n(r.id));
  await q.query("UPDATE prim_magaza SET bolge = NULL WHERE calisma_id = $1 AND bolge = $2 AND NOT (id = ANY($3::bigint[]))", [c.id, bolge, tekil]);
  if (tekil.length) {
    await q.query("UPDATE prim_magaza SET bolge = $2 WHERE calisma_id = $1 AND id = ANY($3::bigint[])", [c.id, bolge, tekil]);
    await q.query("DELETE FROM prim_bolge_destek WHERE calisma_id = $1 AND bolge = $2 AND magaza_id = ANY($3::bigint[])", [c.id, bolge, tekil]);
  }
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_magaza", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_BOLGE_REEL", eski: { yil, ay, bolge, magazaIdler: eski }, yeni: { yil, ay, bolge, magazaIdler: tekil }, ip: y.ip });
}

/** Bir bölgeye o aya özel destek mağazası ekler (reel ciro/kota hesabını değiştirmez). */
export async function bolgeDestekEkle(q: Istemci, yil: number, ay: number, bolge: string, magazaId: number, notMetni: string, y: Yapan): Promise<void> {
  const c = await calismaDuzenle(q, yil, ay, y);
  const magaza = (await q.query<{ id: number; ad: string; bolge: string | null }>("SELECT id, ad, bolge FROM prim_magaza WHERE id = $1 AND calisma_id = $2", [magazaId, c.id])).rows[0];
  if (!magaza) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza bu ayın listesinde yok");
  if (magaza.bolge === bolge) throw new HttpHatasi(422, "gecersiz-girdi", "Bu mağaza zaten bu bölgenin reel mağazası");
  await q.query(
    `INSERT INTO prim_bolge_destek (calisma_id, bolge, magaza_id, not_metni, kaydeden)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (calisma_id, bolge, magaza_id) DO UPDATE SET not_metni = EXCLUDED.not_metni, kaydeden = EXCLUDED.kaydeden, zaman = now()`,
    [c.id, bolge, magazaId, notMetni, y.kullanici],
  );
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_bolge_destek", kayitId: c.id, islem: "EKLE", olay: "PRIM_BOLGE_DESTEK", yeni: { yil, ay, bolge, magazaId, magazaAd: magaza.ad, not: notMetni }, ip: y.ip });
}

/** Bir bölgenin destek mağazasını kaldırır. */
export async function bolgeDestekSil(q: Istemci, yil: number, ay: number, bolge: string, magazaId: number, y: Yapan): Promise<void> {
  const c = await calismaDuzenle(q, yil, ay, y);
  await q.query("DELETE FROM prim_bolge_destek WHERE calisma_id = $1 AND bolge = $2 AND magaza_id = $3", [c.id, bolge, magazaId]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_bolge_destek", kayitId: c.id, islem: "SİL", olay: "PRIM_BOLGE_DESTEK_SIL", eski: { yil, ay, bolge, magazaId }, ip: y.ip });
}

export async function magazaYaz(q: Istemci, yil: number, ay: number, m: PrimMagazaGirdisi, y: Yapan): Promise<number> {
  const c = await calismaDuzenle(q, yil, ay, y);
  if (m.lokasyonId !== null && (await q.query("SELECT 1 FROM prim_magaza WHERE calisma_id = $1 AND lokasyon_id = $2 AND id IS DISTINCT FROM $3", [c.id, m.lokasyonId, m.id])).rows[0]) throw new HttpHatasi(409, "cakisma", "Bu lokasyon listedeki başka bir mağazaya bağlı");
  const d = [m.ad, m.bolge, m.tur, m.ciroKurus, m.kotaKurus, m.urunAdedi, m.faturaAdedi, m.belgeOrt, m.kotasizTablo, m.franchise ?? false, m.lokasyonId, m.elleYuzde, m.elleYuzde === null ? "" : m.elleYuzdeSebep];
  if (m.elleYuzde !== null && !m.elleYuzdeSebep) throw new HttpHatasi(422, "sebep-gerekli", "Mağaza yüzdesini neden değiştirdiğinizi yazın");
  let id = m.id;
  const eski = id === null ? undefined : (await q.query("SELECT * FROM prim_magaza WHERE id = $1 AND calisma_id = $2", [id, c.id])).rows[0];
  if (id !== null && !eski) throw new HttpHatasi(404, "bulunamadi", "Mağaza bulunamadı");
  if (id === null) id = n((await q.query<{ id: number }>("INSERT INTO prim_magaza (calisma_id, ad, bolge, tur, ciro_kurus, kota_kurus, urun_adedi, fatura_adedi, belge_ort, kotasiz_tablo, franchise, lokasyon_id, elle_yuzde, elle_yuzde_sebep, elle_yuzde_kaydeden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id", [c.id, ...d, m.elleYuzde === null ? "" : y.kullanici])).rows[0]!.id);
  else await q.query("UPDATE prim_magaza SET ad=$2, bolge=$3, tur=$4, ciro_kurus=$5, kota_kurus=$6, urun_adedi=$7, fatura_adedi=$8, belge_ort=$9, kotasiz_tablo=$10, franchise=$11, lokasyon_id=$12, elle_yuzde=$13, elle_yuzde_sebep=$14, elle_yuzde_kaydeden=$15 WHERE id=$1",
    [id, ...d, m.elleYuzde === null ? "" : m.elleYuzde === eski!.elle_yuzde && m.elleYuzdeSebep === eski!.elle_yuzde_sebep ? eski!.elle_yuzde_kaydeden : y.kullanici]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_magaza", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni: { yil, ay, ...m }, ip: y.ip });
  return id;
}

const TABLO: Record<PrimSatirTuru, string> = { satis: "prim_satis", kota: "prim_kota", online: "prim_online" };
/** Bekleyen satırı kişiye/mağazaya bağlar ya da yok sayar. Aynı sicil ve adla bekleyen diğer satırlar da aynı kişiye bağlanır. */
export async function satirEslestir(q: Istemci, yil: number, ay: number, tur: PrimSatirTuru, id: number, e: { personelId?: number; magazaId?: number; yoksay?: boolean }, y: Yapan): Promise<number> {
  const c = await calismaDuzenle(q, yil, ay, y), t = TABLO[tur];
  const s = (await q.query<SatirDb>(`SELECT * FROM ${t} WHERE id = $1 AND calisma_id = $2`, [id, c.id])).rows[0];
  if (!s) throw new HttpHatasi(404, "bulunamadi", "Satır bulunamadı");
  let etkilenen = 1;
  if (e.yoksay) await q.query(`UPDATE ${t} SET yoksay = TRUE WHERE id = $1`, [id]);
  if (e.magazaId) {
    if (tur === "online" || !(await q.query("SELECT 1 FROM prim_magaza WHERE id = $1 AND calisma_id = $2", [e.magazaId, c.id])).rows[0]) throw new HttpHatasi(422, "gecersiz-girdi", "Mağaza bu ayın listesinde yok");
    await q.query(`UPDATE ${t} SET magaza_id = $2 WHERE id = $1`, [id, e.magazaId]);
  }
  if (e.personelId) {
    await personelVar(q, e.personelId);
    await q.query(`UPDATE ${t} SET personel_id = $2 WHERE id = $1`, [id, e.personelId]);
    if (s.sicil) for (const d of Object.values(TABLO)) etkilenen += (await q.query(`UPDATE ${d} SET personel_id = $4 WHERE calisma_id = $1 AND sicil = $2 AND ad = $3 AND personel_id IS NULL AND NOT yoksay`, [c.id, s.sicil, s.ad, e.personelId])).rowCount ?? 0;
  }
  await denetimYaz(q, { kullanici: y.kullanici, tablo: t, kayitId: id, islem: "GÜNCELLE", olay: "PRIM_ESLESTIRME", eski: { sicil: s.sicil, personelId: s.personel_id, magazaId: s.magaza_id }, yeni: e, ip: y.ip });
  return etkilenen;
}
export async function yoksaymayiKaldir(q: Istemci, yil: number, ay: number, y: Yapan): Promise<number> {
  const c = await calismaDuzenle(q, yil, ay, y);
  let k = 0;
  for (const t of Object.values(TABLO)) k += (await q.query(`UPDATE ${t} SET yoksay = FALSE WHERE calisma_id = $1 AND yoksay`, [c.id])).rowCount ?? 0;
  return k;
}
export async function sayimSecimi(q: Istemci, yil: number, ay: number, kes: boolean, y: Yapan): Promise<void> {
  const c = await calismaDuzenle(q, yil, ay, y);
  await q.query("UPDATE prim_calisma SET sayim_kesintisi = $2 WHERE id = $1", [c.id, kes]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", eski: { sayimKesintisi: c.sayim_kesintisi }, yeni: { sayimKesintisi: kes }, ip: y.ip });
}

/* ---- Sayım borcu defteri ---- */
export const sayimBakiyesi = async (q: Q, personelId: number): Promise<number> => n((await q.query<{ b: string | null }>(
  "SELECT SUM(h.kurus) AS b FROM sayim_hareket h JOIN personel p ON p.id = h.personel_id JOIN personel k ON k.id = $1 WHERE p.id = k.id OR (p.kisi_id IS NOT NULL AND p.kisi_id = k.kisi_id)", [personelId])).rows[0]?.b ?? 0);
export async function sayimHareketi(q: Istemci, personelId: number, tur: "BORÇ" | "KESİNTİ" | "GERİ ALMA" | "DÜZELTME", kurus: number, calismaId: number | null, aciklama: string, y: Yapan): Promise<void> {
  if (!kurus) return;
  const id = n((await q.query<{ id: number }>("INSERT INTO sayim_hareket (personel_id, tur, kurus, calisma_id, aciklama, kaydeden) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [personelId, tur, kurus, calismaId, aciklama, y.kullanici])).rows[0]!.id);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "sayim_hareket", kayitId: id, islem: "EKLE", yeni: { personelId, tur, kurus, calismaId, aciklama }, ip: y.ip });
}
/** Elle borç ekleme (artı) ya da düzeltme (eksi); bakiye eksiye düşmez. */
export async function sayimElle(q: Istemci, personelId: number, kurus: number, aciklama: string, y: Yapan): Promise<number> {
  await personelVar(q, personelId);
  await q.query("SELECT pg_advisory_xact_lock(hashtext('sayim_hareket'), $1::int)", [personelId]);
  const bakiye = await sayimBakiyesi(q, personelId);
  if (bakiye + kurus < 0) throw new HttpHatasi(422, "gecersiz-girdi", "Düzeltme borçtan büyük olamaz");
  await sayimHareketi(q, personelId, kurus > 0 ? "BORÇ" : "DÜZELTME", kurus, null, aciklama, y);
  return bakiye + kurus;
}
export async function sayimListe(q: Q): Promise<{ bakiyeler: Array<{ personelId: number; adSoyad: string; bakiyeKurus: number }>; hareketler: PrimSayimHareketi[] }> {
  const h = (await q.query<{ id: number; personel_id: number; ad: string; anahtar: string; tur: string; kurus: number; yil: number | null; ay: number | null; aciklama: string; kaydeden: string; zaman: Date }>(
    `SELECT h.id, h.personel_id, p.ad || ' ' || p.soyad AS ad, COALESCE('k' || p.kisi_id, 'p' || p.id) AS anahtar, h.tur, h.kurus, c.yil, c.ay, h.aciklama, h.kaydeden, h.zaman
       FROM sayim_hareket h JOIN personel p ON p.id = h.personel_id LEFT JOIN prim_calisma c ON c.id = h.calisma_id ORDER BY h.id DESC`)).rows;
  const b = new Map<string, { personelId: number; adSoyad: string; bakiyeKurus: number }>();
  for (const x of h) { const o = b.get(x.anahtar); if (o) o.bakiyeKurus += n(x.kurus); else b.set(x.anahtar, { personelId: n(x.personel_id), adSoyad: x.ad, bakiyeKurus: n(x.kurus) }); }
  return {
    bakiyeler: [...b.values()].sort((x, z) => x.adSoyad.localeCompare(z.adSoyad, "tr")),
    hareketler: h.slice(0, 2000).map((x) => ({ id: n(x.id), personelId: n(x.personel_id), adSoyad: x.ad, tur: x.tur, kurus: n(x.kurus), donem: x.yil ? donemMetni(x.yil, x.ay!) : null, aciklama: x.aciklama, kaydeden: x.kaydeden, zaman: x.zaman.toISOString() })),
  };
}

const sonucuBul = async (q: Istemci, calismaId: number, surum: number, personelId: number) =>
  n((await q.query<{ sayim_kurus: number }>("SELECT sayim_kurus FROM prim_sonuc WHERE calisma_id = $1 AND surum = $2 AND personel_id = $3", [calismaId, surum, personelId])).rows[0]?.sayim_kurus ?? 0);

const sayimNetKesim = async (q: Istemci, calismaId: number, kaynakPid: number, kesintiAciklama: string, geriAlAciklama: string) =>
  n((await q.query<{ net: string }>(
    `SELECT COALESCE(SUM(CASE WHEN h.tur = 'KESİNTİ' THEN 1 WHEN h.tur = 'GERİ ALMA' THEN -1 ELSE 0 END), 0) AS net
       FROM sayim_hareket h
       JOIN personel p ON p.id = h.personel_id
       JOIN personel k ON k.id = $2
      WHERE h.calisma_id = $1
        AND (p.id = k.id OR (p.kisi_id IS NOT NULL AND p.kisi_id = k.kisi_id))
        AND h.aciklama IN ($3, $4)`,
    [calismaId, kaynakPid, kesintiAciklama, geriAlAciklama],
  )).rows[0]?.net ?? 0);

kancaKaydet("prim", {
  async onaylandi(q, o, y) {
    const kaynakPid = kaynakPidBul(o.dokumBaglantisi, o.personelId);
    const s = await sonucuBul(q, o.kaynakId, o.kaynakSurum, kaynakPid);
    if (!s) return;
    const kesAciklama = `${o.ay}/${o.yil} prim, sürüm ${o.kaynakSurum}`;
    const geriAciklama = `${o.ay}/${o.yil} prim, sürüm ${o.kaynakSurum} geri alındı`;
    if ((await sayimNetKesim(q, o.kaynakId, kaynakPid, kesAciklama, geriAciklama)) > 0) return;
    if ((await sayimBakiyesi(q, kaynakPid)) < s) throw new HttpHatasi(409, "sayim-borcu-degisti", "Bir kişinin sayım borcu, prim gönderildikten sonra azalmış; Prim > Sayım borcu bölümünde bu ayın borçlarını yenileyip primi yeniden gönderin");
    await sayimHareketi(q, kaynakPid, "KESİNTİ", -s, o.kaynakId, kesAciklama, y);
  },
  async geriAlindi(q, o, y) {
    const kaynakPid = kaynakPidBul(o.dokumBaglantisi, o.personelId);
    const s = await sonucuBul(q, o.kaynakId, o.kaynakSurum, kaynakPid);
    if (!s) return;
    const kalanOnay = (await q.query(
      `SELECT 1 FROM modul_onerisi
        WHERE kaynak_modul = 'prim' AND kaynak_id = $1 AND kaynak_surum = $2 AND durum = 'onaylandi'
          AND (dokum_baglantisi = $3 OR (dokum_baglantisi = '' AND personel_id = $4))
        LIMIT 1`,
      [o.kaynakId, o.kaynakSurum, `prim:${o.yil}-${o.ay}:${kaynakPid}`, kaynakPid],
    )).rows[0];
    if (kalanOnay) return;
    const kesAciklama = `${o.ay}/${o.yil} prim, sürüm ${o.kaynakSurum}`;
    const geriAciklama = `${o.ay}/${o.yil} prim, sürüm ${o.kaynakSurum} geri alındı`;
    if ((await sayimNetKesim(q, o.kaynakId, kaynakPid, kesAciklama, geriAciklama)) <= 0) return;
    await sayimHareketi(q, kaynakPid, "GERİ ALMA", s, o.kaynakId, geriAciklama, y);
  },
});

/** Çift bordrolu kişinin net priminin hedef bordro satırları arasındaki paylaşımını kaydeder. null = paylaşımı sıfırla. */
export async function odemeDagitimKaydet(
  q: Istemci, yil: number, ay: number, kaynakPersonelId: number, dagitim: PrimOdemeDagitimGirdisi[] | null, y: Yapan,
): Promise<void> {
  await personelVar(q, kaynakPersonelId);
  const c = await calismaDuzenle(q, yil, ay, y);
  const eski = (await q.query<{ hedef_personel_id: number; hedef_istihdam_id: number | null; tutar_kurus: number }>(
    "SELECT hedef_personel_id, hedef_istihdam_id, tutar_kurus FROM prim_odeme_dagitim WHERE calisma_id = $1 AND kaynak_personel_id = $2 ORDER BY id",
    [c.id, kaynakPersonelId],
  )).rows;
  if (dagitim === null) {
    await q.query("DELETE FROM prim_odeme_dagitim WHERE calisma_id = $1 AND kaynak_personel_id = $2", [c.id, kaynakPersonelId]);
    await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_odeme_dagitim", kayitId: kaynakPersonelId, islem: "SİL", olay: "PRIM_ODEME_DAGITIM", eski: { yil, ay, dagitim: eski }, ip: y.ip });
    return;
  }
  const a = await ayGetir(q, yil, ay);
  const satir = a.odemeTablosu.find((x) => x.kaynakPersonelId === kaynakPersonelId);
  if (!satir) throw new HttpHatasi(404, "bulunamadi", "Bu kişinin bu ay ödenecek primi yok");
  const gecerliHedefler = new Set(satir.hedefler.map((h) => hedefAnahtar(h.hedefPersonelId, h.hedefIstihdamId)));
  const gorulen = new Set<string>();
  let toplam = 0;
  for (const d of dagitim) {
    const anahtar = hedefAnahtar(d.hedefPersonelId, d.hedefIstihdamId);
    if (!gecerliHedefler.has(anahtar)) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen hedef bordro satırı bu kişiye ait değil");
    if (gorulen.has(anahtar)) throw new HttpHatasi(422, "gecersiz-girdi", "Aynı hedef bordro satırı birden fazla kez girilemez");
    gorulen.add(anahtar);
    toplam += d.tutarKurus;
  }
  if (toplam !== satir.netKurus) {
    throw new HttpHatasi(422, "gecersiz-girdi", `Paylaşım toplamı net prime eşit olmalı: net ${(satir.netKurus / 100).toLocaleString("tr-TR")} TL, girilen ${(toplam / 100).toLocaleString("tr-TR")} TL`);
  }
  await q.query("DELETE FROM prim_odeme_dagitim WHERE calisma_id = $1 AND kaynak_personel_id = $2", [c.id, kaynakPersonelId]);
  for (const d of dagitim) {
    await q.query(
      "INSERT INTO prim_odeme_dagitim (calisma_id, kaynak_personel_id, hedef_personel_id, hedef_istihdam_id, tutar_kurus, kaydeden) VALUES ($1,$2,$3,$4,$5,$6)",
      [c.id, kaynakPersonelId, d.hedefPersonelId, d.hedefIstihdamId, d.tutarKurus, y.kullanici],
    );
  }
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_odeme_dagitim", kayitId: kaynakPersonelId, islem: eski.length ? "GÜNCELLE" : "EKLE", olay: "PRIM_ODEME_DAGITIM", eski: { yil, ay, dagitim: eski }, yeni: { yil, ay, dagitim }, ip: y.ip });
}

/* ---- Bordroya öneri ---- */
export async function gonder(q: Istemci, yil: number, ay: number, y: Yapan): Promise<{ surum: number; gonderilen: number; degismeyen: number; toplamKurus: number }> {
  const c = await calismaBul(q, yil, ay, true);
  if (!c) throw new HttpHatasi(422, "calisma-yok", "Bu ayın prim çalışması yok");
  await ayAlaniAcik(q, c.id, "gonderim");
  const a = await ayGetir(q, yil, ay);
  if (c.durum === "GÖNDERİLDİ" && !a.ozet.oneri.reddedilen && !a.ozet.oneri.geriAlinan) throw new HttpHatasi(409, "gonderildi", "Bu çalışma zaten gönderildi");
  const durduran = a.ozet.kontroller.filter((k) => k.seviye === "DURDURUR" && k.adet);
  if (durduran.length) throw new HttpHatasi(422, "eksik-veri", `Önce eksikleri tamamlayın: ${durduran.map((k) => `${k.metin} (${k.adet})`).join("; ")}`);
  const surum = c.surum + 1;
  // Bordroda onaylı tutarı ve kesintisi aynı kalan kaynak kişi/hedefler yeniden önerilmez
  const onayliSatirlar = (await q.query<{ personel_id: number; istihdam_id: number | null; net_kurus: number; dokum_baglantisi: string; sayim_kurus: number | null }>(
    `SELECT o.personel_id, o.istihdam_id, o.net_kurus, o.dokum_baglantisi, s.sayim_kurus
       FROM modul_onerisi o
       LEFT JOIN prim_sonuc s ON s.calisma_id = o.kaynak_id AND s.surum = o.kaynak_surum AND s.personel_id = COALESCE(NULLIF(substring(o.dokum_baglantisi from ':([0-9]+)$'), '')::bigint, o.personel_id)
      WHERE o.kaynak_modul = 'prim' AND o.kaynak_id = $1 AND o.durum = 'onaylandi'`,
    [c.id],
  )).rows;
  const onayliMap = new Map<number, { sayim: number; hedefler: Map<string, number> }>();
  for (const r of onayliSatirlar) {
    const kp = kaynakPidBul(r.dokum_baglantisi ?? "", n(r.personel_id));
    const mevcut = onayliMap.get(kp) ?? { sayim: n(r.sayim_kurus ?? 0), hedefler: new Map<string, number>() };
    mevcut.hedefler.set(hedefAnahtar(n(r.personel_id), nn(r.istihdam_id)), n(r.net_kurus));
    onayliMap.set(kp, mevcut);
  }
  const odemeHarita = new Map(a.odemeTablosu.map((x) => [x.kaynakPersonelId, x]));
  const oneriler: ModulOnerisi[] = [];
  let degismeyen = 0, toplamKurus = 0;
  for (const k of a.kisiler) {
    const o = onayliMap.get(k.personelId), s = k.sonuc;
    const od = odemeHarita.get(k.personelId);
    if (!o && s.toplamKurus === 0) continue;
    toplamKurus += s.netKurus;
    const hedefler = od?.hedefler ?? [];
    if (!hedefler.length) continue;
    const ayni = !!o
      && o.sayim === s.sayimKurus
      && o.hedefler.size === hedefler.length
      && hedefler.every((h) => o.hedefler.get(hedefAnahtar(h.hedefPersonelId, h.hedefIstihdamId)) === h.tutarKurus);
    if (ayni) { degismeyen++; continue; }
    await q.query("INSERT INTO prim_sonuc (calisma_id, surum, personel_id, toplam_kurus, sayim_kurus, net_kurus, dokum) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [c.id, surum, k.personelId, s.toplamKurus, s.sayimKurus, s.netKurus, JSON.stringify({ gorevler: k.gorevler, satirlar: s.satirlar, degisiklikler: k.degisiklikler, parametreDonemi: a.parametreDonemi, dagitim: hedefler })]);
    for (const h of hedefler) {
      oneriler.push({ firmaId: h.firmaId, personelId: h.hedefPersonelId, istihdamId: h.hedefIstihdamId, yil, ay, kalem: PRIM_KALEMI, netKurus: h.tutarKurus, dokumBaglantisi: `prim:${yil}-${ay}:${k.personelId}` });
    }
  }
  await q.query("UPDATE prim_calisma SET surum = $2, durum = 'GÖNDERİLDİ' WHERE id = $1", [c.id, surum]);
  const gonderilen = await oner(q, { modul: "prim", id: c.id, surum }, oneriler, y);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_GONDERILDI", yeni: { yil, ay, surum, gonderilen, degismeyen, toplamKurus }, ip: y.ip });
  return { surum, gonderilen, degismeyen, toplamKurus };
}
/** Bordroda henüz onaylanmamış önerileri geri çeker; onaylananlar bordro tarafından geri alınır. */
export async function geriCek(q: Istemci, yil: number, ay: number, y: Yapan): Promise<number> {
  const c = await calismaBul(q, yil, ay, true);
  if (!c) throw new HttpHatasi(404, "bulunamadi", "Bu ayın prim çalışması yok");
  await ayAlaniAcik(q, c.id, "gonderim");
  const k = await oneriGeriCek(q, "prim", c.id, y);
  await q.query("UPDATE prim_calisma SET durum = 'TASLAK' WHERE id = $1", [c.id]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_GERI_CEKILDI", yeni: { yil, ay, adet: k }, ip: y.ip });
  return k;
}

/**
 * Multinet Ayrılış Uzlaştırma (`yemek:ayrilis*`, yalnız sunucu sürümü; PG migration 0026).
 * Kapsam: Merkez/Depo ön ödemeli kişilerin AY İÇİ çıkışı (çıkış kaydından otomatik listelenir).
 *   Hak edilmeyen = kalan takvim günü / ayın takvim günü × aylık tutar (tarihli tarifeden; onayda donar).
 *   Kartta kalan elle girilir (Multinet'ten bakılır). Geri çekim = min(hak edilmeyen, kartta kalan) → bakiye defteri (kaynak AYRILIS).
 *   Fazla harcama = hak edilmeyen − geri çekim. Fazla harcama çıkış ayı bordrosunda "MULTİNET KESİNTİSİ" olarak NETTEN kesilir
 *   (SGK/GV/damga matrahını azaltmaz). Net yetmezse yetmeyen kısım "Açık / 196 Avans" olarak izlenir; ödenince/kesilince elle kapatılır.
 *   Muhasebe fişi ÜRETİLMEZ. Kilitli aya yazmaz; onay geri alınabilir; elle girilmiş aynı adlı kesintiyi ezmez; her yazma denetim izinde.
 * Kesinti sırası: icra/nafaka/BES/avans motorda önce hesaplanır (haciz esası sair kesintiden ÖNCEKİ net), MULTİNET KESİNTİSİ yalnız
 *   bunlardan sonra kalan net kadar kesilir → onların önüne geçmez. (Hukuki sıra AÇIK: kullanıcı/mali müşavir doğrulayacak.)
 */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import type { LokasyonBirim, YemekAyrilisSatiri } from "@bordro/db/tipler";
import { z } from "zod";
import { bordroGetir, puantajYaz } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, type Kimlik } from "../kimlik.js";
import { kilitSahibiMi, kilitYokHatasi } from "../rotalar/kilit.js";
import type { Ctx } from "../sunucu.js";
import { tarifeBul, tarifeListe, yemekGrubuBul } from "./yemek.js";

export const MULTINET_KESINTISI = "MULTİNET KESİNTİSİ";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const idT = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const kurusT = z.number().int().min(0).max(100_000_000_00);
const iki = (n: number) => String(n).padStart(2, "0");
const kurusaMetin = (s: unknown): number => Math.round(Number(s) * 100);

/** Hak edilmeyen tutar (kuruş): kalanGün/ayGünü × aylık, yarım kuruş yukarı (ROUND_HALF_UP). Saf; testlerde doğrudan sınanır. */
export function hakEdilmeyenHesapla(aylikKurus: number, ayGunu: number, cikisGunu: number): { kalanGun: number; kurus: number } {
  const kalanGun = Math.max(0, Math.min(ayGunu, ayGunu - cikisGunu));      // çıkış günü çalışılmış sayılır
  return { kalanGun, kurus: Math.floor((aylikKurus * kalanGun * 2 + ayGunu) / (ayGunu * 2)) };
}

/** Geri çekim, fazla harcama ve (net yetmezse) kesilen/açık ayrımı. Saf. */
export function uzlastir(hakKurus: number, kartKalanKurus: number, netKurus: number): { geriCekim: number; fazla: number; kesinti: number; acik: number } {
  const geriCekim = Math.min(hakKurus, kartKalanKurus);
  const fazla = hakKurus - geriCekim;
  const kesinti = Math.min(fazla, Math.max(netKurus, 0));
  return { geriCekim, fazla, kesinti, acik: fazla - kesinti };
}

interface Satir {
  id: number; sicil_no: string | null; ad: string; soyad: string; lokasyon_ad: string | null; birim: LokasyonBirim | null;
  cikis: string | null; kart_kalan_kurus: number | null; a_id: number | null; a_cikis: string | null; aylik_kurus: number | null;
  hak: number | null; geri: number | null; fazla: number | null; kes: number | null; acik: number | null; durum: string | null;
  acik_kapanis: string | null; acik_kapanis_notu: string | null; yukleme_var: boolean;
}
const sayi = (v: unknown): number | null => (v == null ? null : Number(v));

type Sorgu = Havuz | Istemci;
type BordroCikti = Awaited<ReturnType<typeof bordroGetir>>;

async function satirlariKur(db: Sorgu, firmaId: number, yil: number, ay: number, bordroAl: () => Promise<BordroCikti>): Promise<YemekAyrilisSatiri[]> {
  const ayGunu = new Date(yil, ay, 0).getDate();
  const ilk = `${yil}-${iki(ay)}-01`, sonraki = ay === 12 ? `${yil + 1}-01-01` : `${yil}-${iki(ay + 1)}-01`;
  const rows = (await db.query<Satir>(
    `SELECT p.id, p.sicil_no, p.ad, p.soyad, l.ad AS lokasyon_ad, l.birim, to_char(c.cikis_tarihi, 'YYYY-MM-DD') AS cikis,
            a.kart_kalan_kurus, a.id AS a_id, to_char(a.cikis_tarihi, 'YYYY-MM-DD') AS a_cikis, a.aylik_kurus, a.hak_edilmeyen_kurus AS hak,
            a.geri_cekim_kurus AS geri, a.fazla_kurus AS fazla, a.kesinti_kurus AS kes, a.acik_kurus AS acik, a.durum,
            a.acik_kapanis::text AS acik_kapanis, a.acik_kapanis_notu,
            EXISTS (SELECT 1 FROM yemek_yukleme y WHERE y.personel_id = p.id AND y.yil = $2 AND y.ay = $3 AND y.durum = 'ONAYLI') AS yukleme_var
       FROM personel p
       LEFT JOIN cikis_kaydi c ON c.personel_id = p.id
       LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
       LEFT JOIN yemek_ayrilis a ON a.personel_id = p.id AND a.yil = $2 AND a.ay = $3
      WHERE p.firma_id = $1 AND ((c.cikis_tarihi >= $4::date AND c.cikis_tarihi < $5::date) OR a.id IS NOT NULL)
      ORDER BY p.ad COLLATE "C", p.soyad COLLATE "C", p.id`, [firmaId, yil, ay, ilk, sonraki])).rows;
  const tarifeler = await tarifeListe(db);
  const tarife = tarifeBul(tarifeler, "YEMEK", "MERKEZ_DEPO", "", ilk);
  const cikti: YemekAyrilisSatiri[] = [];
  for (const r of rows) {
    const onayli = r.durum === "ONAYLI";
    const grup = yemekGrubuBul(r.birim);
    if (!onayli && grup !== "MERKEZ_DEPO") continue;              // kapsam: Merkez/Depo ön ödemeli
    const uyarilar: string[] = [];
    const cikisTarihi = onayli ? (r.a_cikis ?? r.cikis!) : r.cikis;
    if (!cikisTarihi) continue;
    if (onayli && (!r.cikis || r.cikis !== r.a_cikis)) uyarilar.push(r.cikis ? `Çıkış tarihi onaydan sonra değişti (${r.a_cikis} → ${r.cikis}); onayı geri alıp yeniden hesaplayın` : "Çıkış kaydı silindi; onayı geri alın");
    if (onayli && grup !== "MERKEZ_DEPO") uyarilar.push("Kişi artık Merkez/Depo lokasyonunda görünmüyor");
    if (!r.yukleme_var) uyarilar.push("Bu ay için onaylı Multinet yüklemesi yok; ön ödeme yapıldığını kontrol edin");
    const aylik = onayli ? Number(r.aylik_kurus) : (tarife?.sabitKurus ?? 0);
    if (!onayli && !tarife?.sabitKurus) uyarilar.push("Merkez/Depo yemek tarifesi bulunamadı");
    const gun = Number(cikisTarihi.slice(8, 10));
    const h = hakEdilmeyenHesapla(aylik, ayGunu, gun);
    const hak = onayli ? Number(r.hak) : h.kurus;
    const kart = sayi(r.kart_kalan_kurus);
    let geri: number | null = null, fazla: number | null = null, kesinti: number | null = null, acik: number | null = null;
    if (onayli) { geri = Number(r.geri); fazla = Number(r.fazla); kesinti = Number(r.kes); acik = Number(r.acik); }
    else if (kart != null) {
      let net = 0;
      if (hak - Math.min(hak, kart) > 0) {                               // net yalnız fazla harcama varsa gerekli (bordro hesabı pahalı)
        const sat = (await bordroAl()).satirlar.find((s) => s.personelId === r.id && s.istihdamId === null);
        if (!sat?.sonuc) uyarilar.push("Çıkış ayı bordro satırı hesaplanamadı; kesinti tahmini yok");
        else net = kurusaMetin(sat.sonuc.netOdenecek) + (sat.puantaj.kesintiler[MULTINET_KESINTISI] ?? 0);
      }
      const u = uzlastir(hak, kart, net);
      geri = u.geriCekim; fazla = u.fazla; kesinti = u.kesinti; acik = u.acik;
    } else uyarilar.push("Kartta kalan tutar girilmedi (Multinet'ten bakıp girin)");
    cikti.push({
      personelId: r.id, sicilNo: r.sicil_no, ad: `${r.ad} ${r.soyad}`, lokasyonAd: r.lokasyon_ad, cikisTarihi, ayGunu, kalanGun: h.kalanGun,
      aylikKurus: aylik, hakEdilmeyenKurus: hak, kartKalanKurus: kart, geriCekimKurus: geri, fazlaKurus: fazla, kesintiKurus: kesinti, acikKurus: acik,
      acikKapali: !!r.acik_kapanis, acikKapanisNotu: r.acik_kapanis_notu, durum: onayli ? "ONAYLI" : "ONERI", uyarilar,
    });
  }
  return cikti;
}

async function kilitGerekli(c: Ctx, firmaId: number, yil: number, ay: number): Promise<void> {
  if (!(await kilitSahibiMi(c.db, c.kimlik!, firmaId, yil, ay))) throw kilitYokHatasi(firmaId, [[yil, ay]]);
}

/** "MULTİNET KESİNTİSİ" tanımı yoksa firma için oluşturur (matrah bayrakları kapalı: SGK/GV/damga matrahını azaltmaz). */
async function tanimGaranti(q: Istemci, k: Kimlik, ip: string | null, firmaId: number, yil: number, ay: number): Promise<void> {
  const donem = `${yil}-${iki(ay)}`;
  const var_ = (await q.query("SELECT 1 FROM kesinti_tanimi WHERE ad = $1 AND (firma_id IS NULL OR firma_id = $2) AND baslangic <= $3 LIMIT 1", [MULTINET_KESINTISI, firmaId, donem])).rows[0];
  if (var_) return;
  const id = Number((await q.query<{ id: number }>("INSERT INTO kesinti_tanimi (firma_id, baslangic, ad, sira) VALUES ($1, '2000-01', $2, 100) RETURNING id", [firmaId, MULTINET_KESINTISI])).rows[0]!.id);
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kesinti_tanimi", kayitId: id, islem: "EKLE", eski: undefined, yeni: { firmaId, ad: MULTINET_KESINTISI }, ip });
}

const personelKapisi = async (q: Sorgu, firmaId: number, personelId: number): Promise<void> => {
  const r = (await q.query("SELECT 1 FROM personel WHERE id = $1 AND firma_id = $2", [personelId, firmaId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Personel bu firmada yok");
};

export const multinetAyrilisKanallari = {
  async ayrilis(c: Ctx, a: unknown[]): Promise<YemekAyrilisSatiri[]> {
    const [firmaId, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    firmaKapisi(c.kimlik!, firmaId);
    let onbellek: BordroCikti | null = null;
    return satirlariKur(c.db, firmaId, yil, ay, async () => (onbellek ??= await bordroGetir(c.db, firmaId, yil, ay)));
  },

  /** Kartta kalan tutarı (Multinet'ten bakılan) girer/siler. Onaylı satır önce geri alınmalı. */
  async ayrilisKaydet(c: Ctx, a: unknown[]): Promise<{ tamam: true }> {
    const [firmaId, yil, ay, personelId, kalan] = dogrula(z.tuple([idT, yilT, ayT, idT, kurusT.nullable()]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    await personelKapisi(c.db, firmaId, personelId);
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ id: number; durum: string; kart_kalan_kurus: number | null }>("SELECT id, durum, kart_kalan_kurus FROM yemek_ayrilis WHERE personel_id = $1 AND yil = $2 AND ay = $3 FOR UPDATE", [personelId, yil, ay])).rows[0];
      if (eski?.durum === "ONAYLI") throw new HttpHatasi(409, "onayli", "Onaylı kaydı değiştirmek için önce onayı geri alın");
      const id = Number((await q.query<{ id: number }>(
        `INSERT INTO yemek_ayrilis (firma_id, personel_id, yil, ay, kart_kalan_kurus) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (personel_id, yil, ay) DO UPDATE SET kart_kalan_kurus = EXCLUDED.kart_kalan_kurus, guncelleme = now() RETURNING id`, [firmaId, personelId, yil, ay, kalan])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_ayrilis", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ? { kartKalanKurus: sayi(eski.kart_kalan_kurus) } : undefined, yeni: { personelId, yil, ay, kartKalanKurus: kalan }, ip: c.ip });
    });
    return { tamam: true };
  },

  /** Onay: değerler donar, geri çekim bakiye defterine, fazla harcama (kesilebilen kadarı) çıkış ayı bordrosuna "MULTİNET KESİNTİSİ" olarak yazılır. */
  async ayrilisOnayla(c: Ctx, a: unknown[]): Promise<{ geriCekimKurus: number; kesintiKurus: number; acikKurus: number }> {
    const [firmaId, yil, ay, personelId] = dogrula(z.tuple([idT, yilT, ayT, idT]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    await kilitGerekli(c, firmaId, yil, ay);
    return islem(c.db, async (q) => {
      let onbellek: BordroCikti | null = null;
      const bordroAl = async () => (onbellek ??= await bordroGetir(q, firmaId, yil, ay));
      const bordro = await bordroAl();
      if (bordro.durum === "KİLİTLİ") throw new HttpHatasi(409, "ay-kilitli", "Bu ayın bordrosu kilitli; kesinti yazılamaz. Önce kilidi açın");
      const s = (await satirlariKur(q, firmaId, yil, ay, bordroAl)).find((x) => x.personelId === personelId);
      if (!s) throw new HttpHatasi(404, "bulunamadi", "Bu ayda bu kişi için ayrılış uzlaştırma kaydı yok (Merkez/Depo çıkışı değil)");
      if (s.durum === "ONAYLI") throw new HttpHatasi(409, "onayli", "Zaten onaylı");
      if (s.kartKalanKurus == null) throw new HttpHatasi(422, "kart-kalan-yok", "Önce kartta kalan tutarı girin");
      if (!s.aylikKurus) throw new HttpHatasi(422, "tarife-yok", "Merkez/Depo yemek tarifesi bulunamadı");
      const sat = bordro.satirlar.find((x) => x.personelId === personelId && x.istihdamId === null);
      if ((s.fazlaKurus ?? 0) > 0) {
        if (!sat?.sonuc) throw new HttpHatasi(422, "bordro-yok", "Çıkış ayı bordro satırı hesaplanamadı; kesinti yazılamaz");
        if (sat.puantaj.kesintiler[MULTINET_KESINTISI]) throw new HttpHatasi(409, "elle-kesinti", `Bordroda elle girilmiş "${MULTINET_KESINTISI}" var; önce onu silin ya da bu işlemi elle yönetin`);
      }
      const kesinti = s.kesintiKurus ?? 0;
      if (kesinti > 0 && sat) {
        await tanimGaranti(q, k, c.ip, firmaId, yil, ay);
        await puantajYaz(q, k.kullaniciAdi, c.ip, firmaId, yil, ay,
          [{ personelId, istihdamId: null, puantaj: { ...sat.puantaj, kesintiler: { ...sat.puantaj.kesintiler, [MULTINET_KESINTISI]: kesinti } } }], false);
      }
      const id = Number((await q.query<{ id: number }>(
        `INSERT INTO yemek_ayrilis (firma_id, personel_id, yil, ay, kart_kalan_kurus, cikis_tarihi, aylik_kurus, hak_edilmeyen_kurus, geri_cekim_kurus, fazla_kurus, kesinti_kurus, acik_kurus, durum, onay_zamani, acik_kapanis, acik_kapanis_notu)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ONAYLI', now(), NULL, NULL)
         ON CONFLICT (personel_id, yil, ay) DO UPDATE SET kart_kalan_kurus = EXCLUDED.kart_kalan_kurus, cikis_tarihi = EXCLUDED.cikis_tarihi, aylik_kurus = EXCLUDED.aylik_kurus,
           hak_edilmeyen_kurus = EXCLUDED.hak_edilmeyen_kurus, geri_cekim_kurus = EXCLUDED.geri_cekim_kurus, fazla_kurus = EXCLUDED.fazla_kurus, kesinti_kurus = EXCLUDED.kesinti_kurus,
           acik_kurus = EXCLUDED.acik_kurus, durum = 'ONAYLI', onay_zamani = now(), acik_kapanis = NULL, acik_kapanis_notu = NULL, guncelleme = now() RETURNING id`,
        [firmaId, personelId, yil, ay, s.kartKalanKurus, s.cikisTarihi, s.aylikKurus, s.hakEdilmeyenKurus, s.geriCekimKurus ?? 0, s.fazlaKurus ?? 0, kesinti, s.acikKurus ?? 0])).rows[0]!.id);
      if ((s.geriCekimKurus ?? 0) > 0) {
        await q.query(
          `INSERT INTO yemek_bakiye_hareketi (personel_id, yil, ay, geri_cekim_kurus, kaynak) VALUES ($1,$2,$3,$4,'AYRILIS')
           ON CONFLICT (personel_id, yil, ay, kaynak) DO UPDATE SET geri_cekim_kurus = EXCLUDED.geri_cekim_kurus`, [personelId, yil, ay, s.geriCekimKurus]);
      }
      await denetimYaz(q, {
        kullanici: k.kullaniciAdi, tablo: "yemek_ayrilis", kayitId: id, islem: "GÜNCELLE", eski: { durum: "ONERI" },
        yeni: { durum: "ONAYLI", personelId, yil, ay, hakEdilmeyenKurus: s.hakEdilmeyenKurus, geriCekimKurus: s.geriCekimKurus, fazlaKurus: s.fazlaKurus, kesintiKurus: kesinti, acikKurus: s.acikKurus }, ip: c.ip,
      });
      return { geriCekimKurus: s.geriCekimKurus ?? 0, kesintiKurus: kesinti, acikKurus: s.acikKurus ?? 0 };
    });
  },

  /** Onayı geri alır: bordrodaki kesinti (değeri hâlâ bizim yazdığımızsa) silinir, bakiye hareketi kalkar. Kilitli ayda yapılmaz. */
  async ayrilisGeriAl(c: Ctx, a: unknown[]): Promise<{ uyari: string | null }> {
    const [firmaId, yil, ay, personelId] = dogrula(z.tuple([idT, yilT, ayT, idT]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    await kilitGerekli(c, firmaId, yil, ay);
    return islem(c.db, async (q) => {
      const kayit = (await q.query<{ id: number; durum: string; kesinti_kurus: number | null }>("SELECT id, durum, kesinti_kurus FROM yemek_ayrilis WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND firma_id = $4 FOR UPDATE", [personelId, yil, ay, firmaId])).rows[0];
      if (!kayit || kayit.durum !== "ONAYLI") throw new HttpHatasi(404, "bulunamadi", "Onaylı kayıt yok");
      const bordro = await bordroGetir(q, firmaId, yil, ay);
      if (bordro.durum === "KİLİTLİ") throw new HttpHatasi(409, "ay-kilitli", "Bu ayın bordrosu kilitli; onay geri alınamaz. Önce kilidi açın");
      let uyari: string | null = null;
      const yazilan = Number(kayit.kesinti_kurus ?? 0);
      if (yazilan > 0) {
        const sat = bordro.satirlar.find((x) => x.personelId === personelId && x.istihdamId === null);
        const simdi = sat?.puantaj.kesintiler[MULTINET_KESINTISI];
        if (sat && simdi === yazilan) {
          const kes = { ...sat.puantaj.kesintiler }; delete kes[MULTINET_KESINTISI];
          await puantajYaz(q, k.kullaniciAdi, c.ip, firmaId, yil, ay, [{ personelId, istihdamId: null, puantaj: { ...sat.puantaj, kesintiler: kes } }], false);
        } else uyari = `Bordrodaki "${MULTINET_KESINTISI}" elle değiştirilmiş ya da yok; bordroya dokunulmadı, kontrol edin`;
      }
      await q.query("DELETE FROM yemek_bakiye_hareketi WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND kaynak = 'AYRILIS'", [personelId, yil, ay]);
      await q.query(
        `UPDATE yemek_ayrilis SET durum = 'ONERI', onay_zamani = NULL, cikis_tarihi = NULL, aylik_kurus = NULL, hak_edilmeyen_kurus = NULL, geri_cekim_kurus = NULL,
           fazla_kurus = NULL, kesinti_kurus = NULL, acik_kurus = NULL, acik_kapanis = NULL, acik_kapanis_notu = NULL, guncelleme = now() WHERE id = $1`, [kayit.id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_ayrilis", kayitId: Number(kayit.id), islem: "GÜNCELLE", eski: { durum: "ONAYLI", kesintiKurus: yazilan }, yeni: { durum: "ONERI" }, ip: c.ip });
      return { uyari };
    });
  },

  /** "Açık / 196 Avans" kalemini kapatır (ödendi / sonraki aya kesildi) ya da yeniden açar; kapanış notu denetim izinde. */
  async ayrilisAcikKapat(c: Ctx, a: unknown[]): Promise<{ tamam: true }> {
    const [firmaId, yil, ay, personelId, kapali, not] = dogrula(z.tuple([idT, yilT, ayT, idT, z.boolean(), z.string().max(300).nullable().optional()]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    await islem(c.db, async (q) => {
      const kayit = (await q.query<{ id: number; durum: string; acik_kurus: number | null }>("SELECT id, durum, acik_kurus FROM yemek_ayrilis WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND firma_id = $4 FOR UPDATE", [personelId, yil, ay, firmaId])).rows[0];
      if (!kayit || kayit.durum !== "ONAYLI") throw new HttpHatasi(404, "bulunamadi", "Onaylı kayıt yok");
      if (!Number(kayit.acik_kurus)) throw new HttpHatasi(422, "acik-yok", "Bu kayıtta açık (196 Avans) tutar yok");
      await q.query("UPDATE yemek_ayrilis SET acik_kapanis = CASE WHEN $2 THEN now() ELSE NULL END, acik_kapanis_notu = CASE WHEN $2 THEN $3 ELSE NULL END, guncelleme = now() WHERE id = $1", [kayit.id, kapali, not ?? null]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yemek_ayrilis", kayitId: Number(kayit.id), islem: "GÜNCELLE", eski: undefined, yeni: { acikKapali: kapali, not: not ?? null, acikKurus: Number(kayit.acik_kurus) }, ip: c.ip });
    });
    return { tamam: true };
  },
};

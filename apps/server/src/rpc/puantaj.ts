/**
 * Puantaj / PDKS okuma ve düzenleme kanalları (`puantaj:*`, `pdks:aktarimlar`, `pdks:eslestir`).
 * Kurallar packages/db/src/puantaj.ts ile aynıdır (saf hesap `@bordro/db/puantaj-hesap` ortak). Bordroya YAZMAZ.
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { DUZELTME_KAYNAKLARI, GUN_KODLARI, VARSAYILAN_KURALLAR, YOK_SAYILAN_KODLAR, gunHesapla, type KirpmaKarari, type PuantajKurallari } from "@bordro/db/puantaj-hesap";
import type { PdksAktarim, PuantajAyi, PuantajAyKisi, PuantajGun } from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, type Kimlik } from "../kimlik.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const id = z.number().int().positive();
const tarihS = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((t) => new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t, "Geçersiz tarih");
const saatS = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat SS:DD biçiminde olmalı (ör. 09:30)");
const KURAL_ANAHTARI = "puantaj.kurallar";
const ZAMAN = (a: string) => `to_char(${a} AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS')`;

interface Basim { kisi_id: number; tarih: string; giris: string | null; cikis: string | null; kod: string | null; lokasyon: string | null }

export async function kurallariOku(db: Havuz | Istemci): Promise<PuantajKurallari> {
  const r = (await db.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [KURAL_ANAHTARI])).rows[0];
  return { ...VARSAYILAN_KURALLAR, ...(r ? (JSON.parse(r.deger) as Partial<PuantajKurallari>) : {}) };
}

/** Firmanın [bas, son] aralığındaki geçerli kişi-günleri: ham basım, üstüne düzeltme ve kırpma kararı. Anahtar "kisiId|tarih". */
async function etkinGunler(db: Havuz | Istemci, firmaId: number, bas: string, son: string): Promise<Map<string, PuantajGun>> {
  const gunler = new Map<string, PuantajGun>();
  const hamlar = new Map<string, Basim>();
  const kodu = (k: string | null) => (k && YOK_SAYILAN_KODLAR.has(k) ? null : k);
  const basimlar = (await db.query<Basim>(
    `SELECT b.kisi_id, b.tarih, b.giris, b.cikis, b.kod, b.lokasyon FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
      WHERE k.firma_id = $1 AND b.tarih BETWEEN $2 AND $3
        AND b.id = (SELECT max(x.id) FROM pdks_basim x WHERE x.kisi_id = b.kisi_id AND x.tarih = b.tarih)`, [firmaId, bas, son])).rows;
  for (const s of basimlar) {
    const anahtar = `${s.kisi_id}|${s.tarih}`;
    hamlar.set(anahtar, s);
    const kod = kodu(s.kod);
    if (s.kod && !kod && !s.giris && !s.cikis) continue;
    gunler.set(anahtar, { giris: s.giris, cikis: s.cikis, kod, lokasyon: s.lokasyon, kirpma: null, duzeltme: null });
  }
  const duzeltmeler = (await db.query<{
    kisi_id: number; tarih: string; giris: string | null; cikis: string | null; kod: string | null; ham_giris: string | null; ham_cikis: string | null;
    ham_kod: string | null; kaynak: "E-POSTA" | "TELEFON" | "YAZILI" | "DİĞER"; bildiren: string | null; aciklama: string; zaman: string; kullanici: string;
  }>(`SELECT x.kisi_id, x.tarih, x.giris, x.cikis, x.kod, x.ham_giris, x.ham_cikis, x.ham_kod, x.kaynak, x.bildiren, x.aciklama, ${ZAMAN("x.zaman")} AS zaman, x.kullanici
        FROM pdks_duzeltme x JOIN pdks_kisi k ON k.id = x.kisi_id WHERE k.firma_id = $1 AND x.tarih BETWEEN $2 AND $3`, [firmaId, bas, son])).rows;
  for (const d of duzeltmeler) {
    const anahtar = `${d.kisi_id}|${d.tarih}`;
    const ham = hamlar.get(anahtar);
    gunler.set(anahtar, {
      giris: d.giris, cikis: d.cikis, kod: d.kod, lokasyon: ham?.lokasyon ?? null, kirpma: null,
      duzeltme: {
        kaynak: d.kaynak, bildiren: d.bildiren, aciklama: d.aciklama, zaman: d.zaman, kullanici: d.kullanici,
        ham: { giris: d.ham_giris, cikis: d.ham_cikis, kod: d.ham_kod },
        hamDegisti: (ham?.giris ?? null) !== d.ham_giris || (ham?.cikis ?? null) !== d.ham_cikis || (ham?.kod ?? null) !== d.ham_kod,
      },
    });
  }
  const kirpmalar = (await db.query<{ kisi_id: number; tarih: string; karar: KirpmaKarari; giris: string; cikis: string }>(
    `SELECT x.kisi_id, x.tarih, x.karar, x.giris, x.cikis FROM pdks_kirpma x JOIN pdks_kisi k ON k.id = x.kisi_id
      WHERE k.firma_id = $1 AND x.tarih BETWEEN $2 AND $3`, [firmaId, bas, son])).rows;
  for (const k of kirpmalar) {
    const g = gunler.get(`${k.kisi_id}|${k.tarih}`);
    if (g && g.giris === k.giris && g.cikis === k.cikis) g.kirpma = k.karar;
  }
  return gunler;
}

async function kisiDenetle(q: Havuz | Istemci, firmaId: number, kisiId: number): Promise<void> {
  const k = (await q.query<{ firma_id: number }>("SELECT firma_id FROM pdks_kisi WHERE id = $1", [kisiId])).rows[0];
  if (!k || Number(k.firma_id) !== firmaId) throw new HttpHatasi(404, "bulunamadi", "PDKS kişisi bu firmada bulunamadı");
}

export const puantajKanallari = {
  async ay(db: Havuz, k: Kimlik, a: unknown[]): Promise<PuantajAyi> {
    const [firmaId, yil, ay] = dogrula(z.tuple([id, z.number().int().min(2000).max(2100), z.number().int().min(1).max(12)]), a);
    firmaKapisi(k, firmaId);
    const gunSayisi = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
    const onEk = `${yil}-${String(ay).padStart(2, "0")}`;
    const kisiler = new Map<number, PuantajAyKisi>((await db.query<{ id: number; sicil: string; ad: string; lokasyon: string | null; gorev: string | null; personel_id: number | null; personel_ad: string | null; sube_ad: string | null; kart_lokasyon_ad: string | null }>(
      `SELECT k.id, k.sicil, k.ad, k.lokasyon, k.gorev, k.personel_id, p.ad || ' ' || p.soyad AS personel_ad, s.ad AS sube_ad, l.ad AS kart_lokasyon_ad
         FROM pdks_kisi k LEFT JOIN personel p ON p.id = k.personel_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE k.firma_id = $1`, [firmaId])).rows
      .map((r) => [Number(r.id), { kisiId: Number(r.id), sicil: r.sicil, ad: r.ad, lokasyon: r.lokasyon, gorev: r.gorev, personelId: r.personel_id === null ? null : Number(r.personel_id), personelAd: r.personel_ad, subeAd: r.sube_ad, kartLokasyonAd: r.kart_lokasyon_ad, gunler: new Array(gunSayisi).fill(null) }]));
    const dolu = new Set<number>();
    const sonLokasyon = new Map<number, { tarih: string; lokasyon: string }>();
    for (const [anahtar, g] of await etkinGunler(db, firmaId, `${onEk}-01`, `${onEk}-${String(gunSayisi).padStart(2, "0")}`)) {
      const [kimlik, tarih] = anahtar.split("|") as [string, string];
      const kisiId = Number(kimlik);
      const kisi = kisiler.get(kisiId);
      if (!kisi) continue;
      kisi.gunler[Number(tarih.slice(8)) - 1] = g;
      dolu.add(kisiId);
      const o = sonLokasyon.get(kisiId);
      if (g.lokasyon && !["0", "-", "?"].includes(g.lokasyon) && (!o || tarih > o.tarih)) sonLokasyon.set(kisiId, { tarih, lokasyon: g.lokasyon });
    }
    // Aynı ayda son aktarılan kadro ve varsa onu izleyen elle onaylı rotasyon (masaüstü puantajAyi ile aynı).
    const sonGun = `${onEk}-${String(gunSayisi).padStart(2, "0")}`;
    const kadro = new Map<number, string>();
    for (const r of (await db.query<{ kisi_id: number; ad: string }>(
      `SELECT a.kisi_id, coalesce(l.ad, a.lokasyon) AS ad FROM pdks_ay_kadro a JOIN pdks_kisi k ON k.id = a.kisi_id
         LEFT JOIN lokasyon l ON l.id = coalesce((
           SELECT h.lokasyon_id FROM personel_gecmis h
            WHERE h.personel_id = k.personel_id AND h.tur = 'LOKASYON' AND h.tarih BETWEEN a.tarih AND $3::date
              AND (h.tarih > a.tarih OR (a.gecmis_son_id IS NOT NULL AND h.id > a.gecmis_son_id) OR (a.gecmis_son_id IS NULL AND h.id >= a.gecmis_id))
            ORDER BY h.tarih DESC, h.id DESC LIMIT 1), a.lokasyon_id)
        WHERE k.firma_id = $1 AND a.tarih BETWEEN $2::date AND $3::date ORDER BY a.tarih, a.aktarim_id`, [firmaId, `${onEk}-01`, sonGun])).rows) kadro.set(Number(r.kisi_id), r.ad);
    const liste = [...kisiler.values()].filter((x) => dolu.has(x.kisiId))
      .map((x) => ({ ...x, lokasyon: kadro.get(x.kisiId) ?? sonLokasyon.get(x.kisiId)?.lokasyon ?? x.lokasyon }))
      .sort((x, y) => (x.lokasyon ?? "").localeCompare(y.lokasyon ?? "", "tr") || x.ad.localeCompare(y.ad, "tr"));
    return { yil, ay, gunSayisi, kisiler: liste, kurallar: await kurallariOku(db), donemler: await puantajKanallari.donemlerOku(db, firmaId) };
  },

  async donemlerOku(db: Havuz | Istemci, firmaId: number): Promise<string[]> {
    return (await db.query<{ d: string }>(
      `SELECT DISTINCT to_char(b.tarih, 'YYYY-MM') AS d FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id WHERE k.firma_id = $1 ORDER BY d`, [firmaId])).rows.map((r) => r.d);
  },
  async donemler(db: Havuz, k: Kimlik, a: unknown[]): Promise<string[]> {
    const [firmaId] = dogrula(z.tuple([id]), a);
    firmaKapisi(k, firmaId);
    return puantajKanallari.donemlerOku(db, firmaId);
  },

  async kurallarKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [girdi] = dogrula(z.tuple([z.record(z.string(), z.number())]), a);
    const temiz = { ...VARSAYILAN_KURALLAR };
    for (const anahtar of Object.keys(temiz) as Array<keyof PuantajKurallari>) {
      const v = girdi[anahtar];
      if (v === undefined || !Number.isInteger(v) || v < 0 || v > 1440) throw new HttpHatasi(422, "gecersiz-girdi", "Puantaj kuralları 0 ile 24 saat arasında olmalı");
      temiz[anahtar] = v;
    }
    if (temiz.kisaMolaEsigiDk > temiz.uzunMolaEsigiDk) throw new HttpHatasi(422, "gecersiz-girdi", "Kısa mola eşiği uzun mola eşiğinden büyük olamaz");
    await islem(db, async (q) => {
      const eski = await kurallariOku(q);
      await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [KURAL_ANAHTARI, JSON.stringify(temiz)]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "ayar", kayitId: 0, islem: "GÜNCELLE", eski, yeni: temiz, ip });
    });
  },

  /** Günü nedeniyle düzeltir (basımı olmayan gün de olabilir). Aynı güne ikinci düzeltme öncekinin yerine geçer; eskisi denetim izinde kalır. */
  async duzelt(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [firmaId, d] = dogrula(z.tuple([id, z.object({
      kisiId: id, tarih: tarihS, giris: saatS.nullish(), cikis: saatS.nullish(), kod: z.string().max(10).nullish(),
      kaynak: z.enum(DUZELTME_KAYNAKLARI as [string, ...string[]]), bildiren: z.string().max(200).nullish(), aciklama: z.string().max(1000),
    })]), a);
    firmaKapisi(k, firmaId);
    const bos = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);
    const giris = bos(d.giris), cikis = bos(d.cikis), kod = bos(d.kod), aciklama = bos(d.aciklama);
    if (kod && !(kod in GUN_KODLARI)) throw new HttpHatasi(422, "gecersiz-girdi", "Bilinmeyen gün kodu");
    if (!giris && !cikis && !kod) throw new HttpHatasi(422, "gecersiz-girdi", "Giriş, çıkış ya da gün kodu girin");
    if (!aciklama) throw new HttpHatasi(422, "gecersiz-girdi", "Düzeltme nedeni yazın");
    await islem(db, async (q) => {
      await kisiDenetle(q, firmaId, d.kisiId);
      const eski = (await q.query("SELECT * FROM pdks_duzeltme WHERE kisi_id = $1 AND tarih = $2", [d.kisiId, d.tarih])).rows[0];
      const ham = (await q.query<Basim>("SELECT giris, cikis, kod FROM pdks_basim WHERE kisi_id = $1 AND tarih = $2 ORDER BY id DESC LIMIT 1", [d.kisiId, d.tarih])).rows[0];
      await q.query("DELETE FROM pdks_duzeltme WHERE kisi_id = $1 AND tarih = $2", [d.kisiId, d.tarih]);
      const yeni = { kisi_id: d.kisiId, tarih: d.tarih, giris, cikis, kod, ham_giris: ham?.giris ?? null, ham_cikis: ham?.cikis ?? null, ham_kod: ham?.kod ?? null, kaynak: d.kaynak, bildiren: bos(d.bildiren), aciklama, kullanici: k.kullaniciAdi };
      const r = await q.query<{ id: number }>(
        `INSERT INTO pdks_duzeltme (kisi_id, tarih, giris, cikis, kod, ham_giris, ham_cikis, ham_kod, kaynak, bildiren, aciklama, kullanici)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [yeni.kisi_id, yeni.tarih, yeni.giris, yeni.cikis, yeni.kod, yeni.ham_giris, yeni.ham_cikis, yeni.ham_kod, yeni.kaynak, yeni.bildiren, yeni.aciklama, yeni.kullanici]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "pdks_duzeltme", kayitId: Number(r.rows[0]!.id), islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni, ip });
    });
  },

  async duzeltmeSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [firmaId, kisiId, tarih] = dogrula(z.tuple([id, id, tarihS]), a);
    firmaKapisi(k, firmaId);
    await islem(db, async (q) => {
      await kisiDenetle(q, firmaId, kisiId);
      const eski = (await q.query("SELECT * FROM pdks_duzeltme WHERE kisi_id = $1 AND tarih = $2", [kisiId, tarih])).rows[0];
      if (!eski) return;
      await q.query("DELETE FROM pdks_duzeltme WHERE kisi_id = $1 AND tarih = $2", [kisiId, tarih]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "pdks_duzeltme", kayitId: kisiId, islem: "SİL", eski, ip });
    });
  },

  /** Günlük kırpma kararı, bir ya da çok gün için tek işlemde (null = kararı geri al). Yazılan gün sayısını döndürür. */
  async kirpmaKarar(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [firmaId, gunler, karar] = dogrula(z.tuple([id, z.array(z.object({ kisiId: id, tarih: tarihS })).max(5000), z.enum(["ONAY", "RET"]).nullable()]), a);
    firmaKapisi(k, firmaId);
    if (!gunler.length) return 0;
    return islem(db, async (q) => {
      for (const kid of new Set(gunler.map((g) => g.kisiId))) await kisiDenetle(q, firmaId, kid);
      const tarihler = gunler.map((g) => g.tarih).sort();
      const etkin = await etkinGunler(q, firmaId, tarihler[0]!, tarihler.at(-1)!);
      const kurallar = await kurallariOku(q);
      let n = 0;
      for (const g of gunler) {
        if (karar === null) {
          n += (await q.query("DELETE FROM pdks_kirpma WHERE kisi_id = $1 AND tarih = $2", [g.kisiId, g.tarih])).rowCount ?? 0;
          continue;
        }
        const e = etkin.get(`${g.kisiId}|${g.tarih}`);
        const fark = e ? gunHesapla(e, kurallar).kirpFarkDk : 0;
        if (!e || fark <= 0) throw new HttpHatasi(422, "gecersiz-girdi", `${g.tarih} gününde kırpılacak süre yok`);
        await q.query(
          `INSERT INTO pdks_kirpma (kisi_id, tarih, karar, giris, cikis, kullanici) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (kisi_id, tarih) DO UPDATE SET karar = EXCLUDED.karar, giris = EXCLUDED.giris, cikis = EXCLUDED.cikis, kullanici = EXCLUDED.kullanici, zaman = now()`,
          [g.kisiId, g.tarih, karar, e.giris!, e.cikis!, k.kullaniciAdi]);
        n++;
      }
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "pdks_kirpma", kayitId: gunler[0]!.kisiId, islem: karar === null ? "SİL" : "GÜNCELLE",
        yeni: { karar, adet: n, ilkTarih: tarihler[0], sonTarih: tarihler.at(-1), gunler: gunler.map((g) => `${g.kisiId}:${g.tarih}`) }, ip });
      return n;
    });
  },

  async aktarimlar(db: Havuz, k: Kimlik, a: unknown[]): Promise<PdksAktarim[]> {
    const [firmaId] = dogrula(z.tuple([id.nullable()]), a);
    if (firmaId !== null) firmaKapisi(k, firmaId);
    return (await db.query<PdksAktarim>(
      `SELECT id, firma_id, dosya, sayfa, bicim, ${ZAMAN("zaman")} AS zaman, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni
         FROM pdks_aktarim WHERE $1::bigint[] IS NULL OR firma_id = ANY($1) ORDER BY id DESC`, [firmaId !== null ? [firmaId] : firmaSuzgeci(k)])).rows;
  },

  async eslestir(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [kisiId, personelId] = dogrula(z.tuple([id, id.nullable()]), a);
    await islem(db, async (q) => {
      const kisi = (await q.query<{ firma_id: number; personel_id: number | null }>("SELECT firma_id, personel_id FROM pdks_kisi WHERE id = $1", [kisiId])).rows[0];
      if (!kisi) throw new HttpHatasi(404, "bulunamadi", "PDKS kişisi bulunamadı");
      firmaKapisi(k, Number(kisi.firma_id));
      if (personelId !== null) {
        const p = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0];
        if (!p || Number(p.firma_id) !== Number(kisi.firma_id)) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen personel bu firmaya ait değil");
        const diger = (await q.query<{ sicil: string }>("SELECT sicil FROM pdks_kisi WHERE personel_id = $1 AND id <> $2", [personelId, kisiId])).rows[0];
        if (diger) throw new HttpHatasi(409, "cakisma", `Bu personel zaten ${diger.sicil} sicil numarasıyla eşleştirilmiş`);
      }
      await q.query("UPDATE pdks_kisi SET personel_id = $1 WHERE id = $2", [personelId, kisiId]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "pdks_kisi", kayitId: kisiId, islem: "GÜNCELLE", eski: { personel_id: kisi.personel_id }, yeni: { personel_id: personelId }, ip });
    });
  },
};

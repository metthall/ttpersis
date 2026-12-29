/** Kullanıcı, oturum, kilitleme ve parola işlemleri (PostgreSQL). */
import { acikIzinKumesi } from "./yetki/servis.js";
import { createHash, randomBytes } from "node:crypto";
import { islem, type Havuz } from "@bordro/db-pg";
import { denetimYaz } from "./denetim.js";
import { HttpHatasi, type Kimlik } from "./kimlik.js";
import { geciciParolaUret, parolaDogrula, parolaKuraliIhlali, parolaOzetle, sahteDogrula } from "./parola.js";

export interface OturumAyari {
  /** Boşta zaman aşımı (dakika) */
  bostaDk: number;
  /** Mutlak ömür (saat) */
  mutlakSa: number;
  maxDeneme: number;
  kilitDk: number;
  /** Aynı IP'den 10 dakikada izin verilen başarısız giriş */
  ipLimit: number;
  scryptN: number;
  kilitSureDk: number;
}

export const VARSAYILAN_AYAR: OturumAyari = { bostaDk: 30, mutlakSa: 12, maxDeneme: 5, kilitDk: 15, ipLimit: 20, scryptN: 32768, kilitSureDk: 10 };

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");
const KULLANICI_ADI = /^[a-z0-9._-]{3,40}$/;
export const adNormalle = (s: string): string => s.trim().toLowerCase();

interface KimlikSatiri {
  oturum_id: number; csrf: string; kullanici_id: number; kullanici_adi: string; ad_soyad: string; rol_kod: string;
  tum_firmalar: boolean; parola_degistirmeli: boolean; firmalar: number[]; eskimis: boolean;
}

export async function oturumDogrula(havuz: Havuz, belirtec: string, ayar: OturumAyari): Promise<Kimlik | null> {
  const r = await havuz.query<KimlikSatiri>(
    `SELECT o.id AS oturum_id, o.csrf, k.id AS kullanici_id, k.kullanici_adi, k.ad_soyad, k.rol_kod, k.tum_firmalar, k.parola_degistirmeli,
            COALESCE((SELECT array_agg(firma_id) FROM kullanici_firma WHERE kullanici_id = k.id), '{}') AS firmalar,
            (o.son_etkinlik < now() - interval '60 seconds') AS eskimis
       FROM oturum o JOIN kullanici k ON k.id = o.kullanici_id
      WHERE o.belirtec_ozeti = $1 AND o.sonlandirma IS NULL AND k.aktif
        AND o.bitis > now() AND o.son_etkinlik > now() - make_interval(mins => $2)`,
    [sha256(belirtec), ayar.bostaDk],
  );
  const s = r.rows[0];
  if (!s) return null;
  if (s.eskimis) await havuz.query("UPDATE oturum SET son_etkinlik = now() WHERE id = $1", [s.oturum_id]);
  return {
    kullaniciId: s.kullanici_id, kullaniciAdi: s.kullanici_adi, adSoyad: s.ad_soyad, rol: s.rol_kod,
    izinler: await acikIzinKumesi(havuz, s.kullanici_id), tumFirmalar: s.tum_firmalar, firmalar: new Set(s.firmalar.map(Number)),
    oturumId: s.oturum_id, csrf: s.csrf, parolaDegistirmeli: s.parola_degistirmeli,
  };
}

export interface GirisSonucu { belirtec: string; csrf: string; kullaniciId: number; parolaDegistirmeli: boolean; mutlakSn: number }

export async function girisYap(havuz: Havuz, ayar: OturumAyari, ad: string, parola: string, ip: string | null, ajan: string | null, cihazId: number | null = null): Promise<GirisSonucu> {
  const kadi = adNormalle(ad);
  const ipSay = ip
    ? (await havuz.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM giris_denemesi WHERE ip = $1 AND NOT basarili AND zaman > now() - interval '10 minutes'", [ip])).rows[0]!.n
    : 0;
  if (ipSay >= ayar.ipLimit) {
    await denetimYaz(havuz, { kullanici: kadi || "-", tablo: "oturum", olay: "GIRIS_ENGELLENDI", ip });
    throw new HttpHatasi(429, "cok-fazla-deneme", "Çok fazla başarısız deneme; sonra tekrar deneyin");
  }
  const r = await havuz.query<{ id: number; parola_ozeti: string; aktif: boolean; kilitli: boolean; basarisiz_deneme: number; parola_degistirmeli: boolean }>(
    `SELECT id, parola_ozeti, aktif, parola_degistirmeli, basarisiz_deneme, (kilit_bitis IS NOT NULL AND kilit_bitis > now()) AS kilitli
       FROM kullanici WHERE kullanici_adi = $1`, [kadi]);
  const k = r.rows[0];
  const gecerliParola = k ? await parolaDogrula(parola, k.parola_ozeti) : (await sahteDogrula(parola), false);
  const basarili = Boolean(k && k.aktif && !k.kilitli && gecerliParola);
  await havuz.query("INSERT INTO giris_denemesi (kullanici_adi, ip, basarili) VALUES ($1,$2,$3)", [kadi.slice(0, 80), ip, basarili]);

  if (!basarili || !k) {
    if (k && k.aktif && !k.kilitli) {
      const yeni = k.basarisiz_deneme + 1;
      const kilitle = yeni >= ayar.maxDeneme;
      await havuz.query(
        `UPDATE kullanici SET basarisiz_deneme = $2, kilit_bitis = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE kilit_bitis END WHERE id = $1`,
        [k.id, kilitle ? 0 : yeni, kilitle, ayar.kilitDk]);
      if (kilitle) await denetimYaz(havuz, { kullanici: kadi, tablo: "kullanici", kayitId: k.id, islem: "GÜNCELLE", olay: "HESAP_KILITLENDI", ip });
    }
    await denetimYaz(havuz, { kullanici: kadi || "-", tablo: "oturum", olay: "GIRIS_BASARISIZ", ip });
    throw new HttpHatasi(401, "kimlik-hatali", "Kullanıcı adı veya parola hatalı");
  }

  const belirtec = randomBytes(32).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  await islem(havuz, async (c) => {
    await c.query("UPDATE kullanici SET basarisiz_deneme = 0, kilit_bitis = NULL, son_giris = now() WHERE id = $1", [k.id]);
    const o = await c.query<{ id: number }>(
      `INSERT INTO oturum (belirtec_ozeti, csrf, kullanici_id, bitis, ip, ajan, cihaz_id) VALUES ($1,$2,$3, now() + make_interval(hours => $4), $5, $6, (SELECT id FROM cihaz WHERE id = $7)) RETURNING id`,
      [sha256(belirtec), csrf, k.id, ayar.mutlakSa, ip, ajan?.slice(0, 200) ?? null, cihazId]);
    await denetimYaz(c, { kullanici: kadi, tablo: "oturum", kayitId: o.rows[0]!.id, olay: "GIRIS", ip });
  });
  return { belirtec, csrf, kullaniciId: k.id, parolaDegistirmeli: k.parola_degistirmeli, mutlakSn: ayar.mutlakSa * 3600 };
}

export async function cikisYap(havuz: Havuz, kimlik: Kimlik, ip: string | null): Promise<void> {
  await havuz.query("UPDATE oturum SET sonlandirma = now(), sonlandiran = $2 WHERE id = $1 AND sonlandirma IS NULL", [kimlik.oturumId, kimlik.kullaniciAdi]);
  await denetimYaz(havuz, { kullanici: kimlik.kullaniciAdi, tablo: "oturum", kayitId: kimlik.oturumId, olay: "CIKIS", ip });
}

export async function parolaDegistir(havuz: Havuz, ayar: OturumAyari, kimlik: Kimlik, eski: string, yeni: string, ip: string | null): Promise<void> {
  const r = await havuz.query<{ parola_ozeti: string }>("SELECT parola_ozeti FROM kullanici WHERE id = $1", [kimlik.kullaniciId]);
  if (!(await parolaDogrula(eski, r.rows[0]!.parola_ozeti))) {
    await denetimYaz(havuz, { kullanici: kimlik.kullaniciAdi, tablo: "kullanici", kayitId: kimlik.kullaniciId, olay: "PAROLA_DEGISTIRME_BASARISIZ", ip });
    throw new HttpHatasi(401, "kimlik-hatali", "Mevcut parola hatalı");
  }
  const ihlal = parolaKuraliIhlali(yeni, kimlik.kullaniciAdi);
  if (ihlal) throw new HttpHatasi(422, "parola-zayif", ihlal);
  if (yeni === eski) throw new HttpHatasi(422, "parola-ayni", "Yeni parola eskisinden farklı olmalı");
  const ozet = await parolaOzetle(yeni, ayar.scryptN);
  await islem(havuz, async (c) => {
    await c.query("UPDATE kullanici SET parola_ozeti = $2, parola_degistirmeli = FALSE, guncelleme = now() WHERE id = $1", [kimlik.kullaniciId, ozet]);
    // Diğer oturumlar düşer
    await c.query("UPDATE oturum SET sonlandirma = now(), sonlandiran = $3 WHERE kullanici_id = $1 AND id <> $2 AND sonlandirma IS NULL", [kimlik.kullaniciId, kimlik.oturumId, kimlik.kullaniciAdi]);
    await denetimYaz(c, { kullanici: kimlik.kullaniciAdi, tablo: "kullanici", kayitId: kimlik.kullaniciId, islem: "GÜNCELLE", olay: "PAROLA_DEGISTI", ip });
  });
}

export interface YeniKullanici { kullaniciAdi: string; adSoyad: string; rol: string; tumFirmalar?: boolean; firmalar?: number[] }

/** Rol/firma kuralları: FIRMA_GORUNTULEYICI tüm firmaları göremez; tum_firmalar olmayanın en az bir firması olmalı. */
export function yetkiKuraliDogrula(rol: string, tumFirmalar: boolean, firmalar: number[]): void {
  if (rol === "FIRMA_GORUNTULEYICI" && tumFirmalar) throw new HttpHatasi(422, "gecersiz-yetki", "Firma bazlı görüntüleyici tüm firmalara yetkilendirilemez");
  if (!tumFirmalar && firmalar.length === 0 && rol !== "YONETICI") throw new HttpHatasi(422, "gecersiz-yetki", "Tüm firmalar seçili değilse en az bir firma verin");
  if (rol === "YONETICI" && !tumFirmalar) throw new HttpHatasi(422, "gecersiz-yetki", "Yönetici tüm firmalara yetkili olmalı");
}

/** Kullanıcı oluşturur; geçici parolayı BİR KEZ döndürür (ilk girişte değiştirilmeli). */
export async function kullaniciOlustur(havuz: Havuz, ayar: OturumAyari, y: YeniKullanici, yapan: string, ip: string | null): Promise<{ id: number; geciciParola: string }> {
  const kadi = adNormalle(y.kullaniciAdi);
  if (!KULLANICI_ADI.test(kadi)) throw new HttpHatasi(422, "gecersiz-ad", "Kullanıcı adı 3–40 karakter; a-z, 0-9, . _ - olabilir");
  if (!y.adSoyad?.trim()) throw new HttpHatasi(422, "gecersiz-ad", "Ad soyad gerekli");
  const tum = Boolean(y.tumFirmalar);
  const firmalar = [...new Set(y.firmalar ?? [])];
  yetkiKuraliDogrula(y.rol, tum, firmalar);
  const gecici = geciciParolaUret();
  const ozet = await parolaOzetle(gecici, ayar.scryptN);
  const id = await islem(havuz, async (c) => {
    const rolVar = await c.query("SELECT 1 FROM rol WHERE kod = $1", [y.rol]);
    if (!rolVar.rowCount) throw new HttpHatasi(422, "gecersiz-rol", "Bilinmeyen rol");
    let kid: number;
    try {
      kid = (await c.query<{ id: number }>(
        "INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, rol_kod, tum_firmalar) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [kadi, y.adSoyad.trim(), ozet, y.rol, tum])).rows[0]!.id;
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "kullanici-var", "Bu kullanıcı adı kullanılıyor");
      throw e;
    }
    for (const f of firmalar) {
      try { await c.query("INSERT INTO kullanici_firma (kullanici_id, firma_id) VALUES ($1,$2)", [kid, f]); }
      catch (e) { if ((e as { code?: string }).code === "23503") throw new HttpHatasi(422, "gecersiz-firma", `Firma yok: ${f}`); throw e; }
    }
    await denetimYaz(c, { kullanici: yapan, tablo: "kullanici", kayitId: kid, olay: "KULLANICI_OLUSTURULDU", yeni: { kullanici_adi: kadi, rol: y.rol, tum_firmalar: tum, firmalar }, ip });
    return kid;
  });
  return { id, geciciParola: gecici };
}

/** Yalnız kullanıcı tablosu BOŞSA ilk yöneticiyi üretir; parolayı yalnız döndürür (çağıran konsola bir kez yazar). */
export async function ilkYoneticiOlustur(havuz: Havuz, ayar: OturumAyari = VARSAYILAN_AYAR): Promise<{ kullaniciAdi: string; parola: string } | null> {
  const gecici = geciciParolaUret();
  const ozet = await parolaOzetle(gecici, ayar.scryptN);
  return islem(havuz, async (c) => {
    await c.query("LOCK TABLE kullanici IN EXCLUSIVE MODE");
    const n = (await c.query<{ n: number }>("SELECT count(*)::int AS n FROM kullanici")).rows[0]!.n;
    if (n > 0) return null;
    const id = (await c.query<{ id: number }>(
      "INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, rol_kod, tum_firmalar) VALUES ('admin','Yönetici',$1,'YONETICI',TRUE) RETURNING id", [ozet])).rows[0]!.id;
    await denetimYaz(c, { kullanici: "sistem", tablo: "kullanici", kayitId: id, olay: "ILK_YONETICI" });
    return { kullaniciAdi: "admin", parola: gecici };
  });
}

/**
 * Eski sürüm ilk yöneticiyi `yonetici` adıyla açıyordu; adı `admin` olur. YALNIZ tablodaki tek kullanıcı odur ve onu ilk kurulum açmışsa
 * değişir, yoksa hiçbir şey yapmaz (false). Hesap silinmez: parolası, yetkileri ve bağlı kayıtları aynen kalır, açık oturumları kapanır.
 */
export async function ilkYoneticiAdiniDuzelt(havuz: Havuz): Promise<boolean> {
  return islem(havuz, async (c) => {
    await c.query("LOCK TABLE kullanici IN EXCLUSIVE MODE");
    const r = await c.query<{ id: number }>(
      `UPDATE kullanici k SET kullanici_adi = 'admin', guncelleme = now()
        WHERE k.kullanici_adi = 'yonetici' AND (SELECT count(*) FROM kullanici) = 1
          AND EXISTS (SELECT 1 FROM denetim_izi d WHERE d.tablo = 'kullanici' AND d.kayit_id = k.id AND d.olay = 'ILK_YONETICI')
        RETURNING k.id`);
    if (!r.rowCount) return false;
    const id = r.rows[0]!.id;
    await c.query("UPDATE oturum SET sonlandirma = now(), sonlandiran = $2 WHERE kullanici_id = $1 AND sonlandirma IS NULL", [id, KONSOL_YAPAN]);
    await denetimYaz(c, { kullanici: KONSOL_YAPAN, tablo: "kullanici", kayitId: id, islem: "GÜNCELLE", olay: "KULLANICI_ADI_DEGISTI", eski: { kullanici_adi: "yonetici" }, yeni: { kullanici_adi: "admin" } });
    return true;
  });
}

export async function parolaSifirla(havuz: Havuz, ayar: OturumAyari, hedefId: number, yapan: string, ip: string | null): Promise<string> {
  const gecici = geciciParolaUret();
  const ozet = await parolaOzetle(gecici, ayar.scryptN);
  await islem(havuz, async (c) => {
    const r = await c.query<{ kullanici_adi: string }>(
      "UPDATE kullanici SET parola_ozeti=$2, parola_degistirmeli=TRUE, basarisiz_deneme=0, kilit_bitis=NULL WHERE id=$1 RETURNING kullanici_adi", [hedefId, ozet]);
    if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi");
    await c.query("UPDATE oturum SET sonlandirma = now(), sonlandiran = $2 WHERE kullanici_id = $1 AND sonlandirma IS NULL", [hedefId, yapan]);
    await denetimYaz(c, { kullanici: yapan, tablo: "kullanici", kayitId: hedefId, islem: "GÜNCELLE", olay: "PAROLA_SIFIRLANDI", ip });
  });
  return gecici;
}

export const KONSOL_YAPAN = "sistem (sunucu konsolu)";

/** Sunucu konsolundan kullanıcıyı ada göre bulur (parola sıfırlama onay ekranı için). */
export async function kullaniciBul(havuz: Havuz, ad: string): Promise<{ id: number; kullaniciAdi: string; adSoyad: string; aktif: boolean } | null> {
  const r = await havuz.query<{ id: number; kullanici_adi: string; ad_soyad: string; aktif: boolean }>(
    "SELECT id, kullanici_adi, ad_soyad, aktif FROM kullanici WHERE kullanici_adi = $1", [adNormalle(ad)]);
  const k = r.rows[0];
  return k ? { id: Number(k.id), kullaniciAdi: k.kullanici_adi, adSoyad: k.ad_soyad, aktif: k.aktif } : null;
}

/** Sunucu konsolu için parola sıfırlama: geçici parola üretir, ilk girişte değiştirme zorunlu, kilidi ve açık oturumları kapatır. Denetim izine konsol olarak yazılır. */
export async function parolaSifirlaKonsol(havuz: Havuz, ayar: OturumAyari, ad: string): Promise<{ kullaniciAdi: string; parola: string }> {
  const k = await kullaniciBul(havuz, ad);
  if (!k) throw new HttpHatasi(404, "kullanici_yok", `"${ad}" adında kullanıcı yok.`);
  const parola = await parolaSifirla(havuz, ayar, k.id, KONSOL_YAPAN, null);
  return { kullaniciAdi: k.kullaniciAdi, parola };
}

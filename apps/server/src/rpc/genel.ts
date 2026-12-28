/** Genel kanallar: motor:hesapla / motor:parametreler (salt hesap, veri yazmaz), denetim:son / denetim:kayit, bordro:yilKilidi. */
import type { Havuz } from "@bordro/db-pg";
import { KIDEM_TAVANI, PARAMETRE_SETLERI, hesapla, type BordroGirdi } from "@bordro/motor";
import { z } from "zod";
import { arindir } from "../denetim.js";
import { donemKilitle, donemKilidiAc } from "../bordro/servis.js";
import { denetimSuz } from "./kayit.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";

const gerek = (k: Kimlik, izin: string): void => { if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`); };
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const duz = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const genelKanallar = {
  /** Hızlı hesap: motorun saf hesabı; ücret/tutar girdisi olduğundan alan.ucret + bordro.oku gerekir. */
  motorHesapla(k: Kimlik, a: unknown[]) {
    gerek(k, "bordro.oku"); gerek(k, "alan.ucret");
    if (typeof a[0] !== "object" || a[0] === null || Array.isArray(a[0])) throw new HttpHatasi(422, "gecersiz-girdi", "Hesap girdisi geçersiz");
    try { return duz(hesapla(a[0] as BordroGirdi)); } catch (e) { throw new HttpHatasi(422, "gecersiz-girdi", `Hesaplanamadı: ${(e as Error).message}`); }
  },
  motorParametreler(k: Kimlik) {
    gerek(k, "firma.oku");
    return duz({ setler: PARAMETRE_SETLERI, kidemTavani: KIDEM_TAVANI });
  },

  async denetimSon(db: Havuz, k: Kimlik, a: unknown[]) {
    gerek(k, "denetim.oku");
    const adet = dogrula(z.number().int().min(1).max(500), a[0] ?? 100);
    return denetimSuz(k, arindir((await db.query("SELECT id, to_char(zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI:SS') AS zaman, kullanici, tablo, kayit_id, islem, olay, eski, yeni FROM denetim_izi ORDER BY id DESC LIMIT $1", [adet])).rows));
  },
  async denetimKayit(db: Havuz, k: Kimlik, a: unknown[]) {
    gerek(k, "denetim.oku");
    const [tablo, id] = dogrula(z.tuple([z.string().max(64), z.number().int().positive()]), a);
    return denetimSuz(k, arindir((await db.query("SELECT id, to_char(zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI:SS') AS zaman, kullanici, tablo, kayit_id, islem, olay, eski, yeni FROM denetim_izi WHERE tablo = $1 AND kayit_id = $2 ORDER BY id DESC LIMIT 500", [tablo, id])).rows));
  },

  /** Yılın kayıtlı aylarını sırayla kilitler / açar (masaüstündeki `yilKilidi` ile aynı kural). Başka kullanıcının tuttuğu dönem kilidi varsa reddedilir. */
  async yilKilidi(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number[]> {
    const [firmaId, yil, kilitle] = dogrula(z.tuple([z.number().int().positive(), z.number().int().min(2000).max(2100), z.boolean()]), a);
    gerek(k, "bordro.kilitle");
    if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    const aylar = (await db.query<{ ay: number }>(
      `SELECT DISTINCT d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
        WHERE s.firma_id = $1 AND d.yil = $2 AND d.puantaj_no = 1 AND d.durum = $3
          AND EXISTS (SELECT 1 FROM bordro_satiri b WHERE b.donem_id = d.id) ORDER BY d.ay`, [firmaId, yil, kilitle ? "TASLAK" : "KİLİTLİ"])).rows.map((r) => Number(r.ay));
    if (!aylar.length) throw new HttpHatasi(409, "ay-yok", `${yil} yılında ${kilitle ? "kilitlenecek" : "açılacak"} kayıtlı ay yok.`);
    const baskasi = (await db.query<{ ay: number; kullanici_adi: string }>(
      `SELECT d.ay, u.kullanici_adi FROM donem_kilidi d JOIN kullanici u ON u.id = d.kullanici_id
        WHERE d.firma_id = $1 AND d.yil = $2 AND d.bitis > now() AND d.kullanici_id <> $3 AND d.ay = ANY($4::int[]) LIMIT 1`, [firmaId, yil, k.kullaniciId, aylar])).rows[0];
    if (baskasi) throw new HttpHatasi(409, "donem-kilitli", `${baskasi.ay}. ay başka bir kullanıcı (${baskasi.kullanici_adi}) tarafından düzenleniyor`);
    if (!kilitle) aylar.reverse();
    for (const ay of aylar) {
      if (kilitle) await donemKilitle(db, k.kullaniciAdi, ip, firmaId, yil, ay);
      else await donemKilidiAc(db, k.kullaniciAdi, ip, firmaId, yil, ay);
    }
    return aylar;
  },
};

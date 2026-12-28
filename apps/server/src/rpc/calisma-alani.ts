/**
 * Çalışma alanları (`alan:*`). İki tür: KİŞİSEL (herkes açar, yalnız sahibi görür; yönetici dahil kimse göremez)
 * ve EKİP (yalnız `calisma.ekipYonet` kurar ve üyelerini belirler; içeriği yalnız üyeler görür, yönetici üye değilse yalnız adı/üyeleri).
 * Üye yetkisi: GORUNTULE (okur) / DUZENLE (görev, not, dosya ekler/değiştirir). Alan üyeliği bordro verisine erişim VERMEZ.
 * Kullanıcı kimliği oturumdan gelir. İçerik (not/dosya) denetim izine yazılmaz; yalnız kim, ne zaman, ne tür.
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";

type Db = Havuz | Istemci;
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const ad = z.string().trim().min(1).max(80);
const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const DOSYA_SINIRI = 512_000;
const ekipYonetici = (k: Kimlik) => izinVar(k, "calisma.ekipYonet");

interface AlanSatiri { id: number; tur: "KISISEL" | "EKIP"; ad: string; simge: string | null; renk: string | null; aciklama: string | null; sahip_id: number; firma_id: number | null; arsivde: boolean }
export type AlanYetkisi = "SAHIP" | "DUZENLE" | "GORUNTULE" | "YONETICI";

/** Çağıranın alandaki yetkisi. Yok (ya da kişisel alan başkasınındır) → 404: varlığı sızdırılmaz. `yonetici`: ekip alanında üye olmadan yalnız üye/ayar yönetimi. */
export async function alanKapisi(db: Db, k: Kimlik, alanId: number, gerek: "oku" | "yaz" | "yonet"): Promise<{ alan: AlanSatiri; yetki: AlanYetkisi }> {
  const a = (await db.query<AlanSatiri>("SELECT id, tur, ad, simge, renk, aciklama, sahip_id, firma_id, arsivde FROM calisma_alani WHERE id = $1", [alanId])).rows[0];
  const yok = () => new HttpHatasi(404, "bulunamadi", "Çalışma alanı bulunamadı");
  if (!a) throw yok();
  a.id = Number(a.id); a.sahip_id = Number(a.sahip_id); a.firma_id = a.firma_id === null ? null : Number(a.firma_id);
  if (a.tur === "KISISEL") {
    if (a.sahip_id !== k.kullaniciId) throw yok();
    return { alan: a, yetki: "SAHIP" };
  }
  const uye = (await db.query<{ yetki: "GORUNTULE" | "DUZENLE" }>("SELECT yetki FROM calisma_alani_uye WHERE alan_id = $1 AND kullanici_id = $2", [alanId, k.kullaniciId])).rows[0];
  if (gerek === "yonet") {
    if (!ekipYonetici(k)) throw uye ? new HttpHatasi(403, "yetki-yok", "Ekip alanını yalnız yönetici düzenler") : yok();
    return { alan: a, yetki: "YONETICI" };
  }
  if (!uye) throw yok();
  if (gerek === "yaz" && uye.yetki !== "DUZENLE") throw new HttpHatasi(403, "yetki-yok", "Bu alanda yalnız görüntüleme yetkiniz var");
  return { alan: a, yetki: uye.yetki };
}

export const alanKanallari = {
  /** Kişisel alanlarım + üyesi olduğum ekip alanları (+ yönetici için tüm ekip alanları, `uye: false`). */
  async liste(db: Havuz, k: Kimlik) {
    const r = await db.query(
      `SELECT a.id, a.tur, a.ad, a.simge, a.renk, a.aciklama, a.firma_id AS "firmaId", a.arsivde,
              u.yetki AS "uyeYetki",
              (SELECT count(*)::int FROM calisma_alani_uye x WHERE x.alan_id = a.id) AS "uyeSayisi",
              (SELECT count(*)::int FROM calisma_gorev g WHERE g.alan_id = a.id AND g.durum <> 'BITTI') AS "acikGorev"
         FROM calisma_alani a LEFT JOIN calisma_alani_uye u ON u.alan_id = a.id AND u.kullanici_id = $1
        WHERE (a.tur = 'KISISEL' AND a.sahip_id = $1) OR (a.tur = 'EKIP' AND (u.kullanici_id IS NOT NULL OR $2::boolean))
        ORDER BY (a.tur = 'KISISEL') DESC, lower(a.ad)`, [k.kullaniciId, ekipYonetici(k)]);
    return r.rows.map((s) => ({ ...s, id: Number(s.id), firmaId: s.firmaId === null ? null : Number(s.firmaId), uye: s.tur === "KISISEL" || s.uyeYetki !== null }));
  },

  /** Üye seçimi için etkin kullanıcılar (yalnız ad; yalnız ekip yöneticisi). */
  async kullanicilar(db: Havuz) {
    return (await db.query(`SELECT id, ad_soyad AS "adSoyad" FROM kullanici WHERE aktif ORDER BY ad_soyad`)).rows.map((r) => ({ id: Number(r.id), adSoyad: r.adSoyad as string }));
  },

  async olustur(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({ tur: z.enum(["KISISEL", "EKIP"]), ad, simge: z.string().max(8).nullish(), renk: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(), aciklama: z.string().max(500).nullish(), firmaId: id.nullish() }), a[0]);
    if (g.tur === "EKIP" && !ekipYonetici(k)) throw new HttpHatasi(403, "yetki-yok", "Ekip alanını yalnız yönetici kurar");
    if (g.firmaId && (g.tur !== "EKIP" || !firmaErisimi(k, g.firmaId))) throw hata422("Firma yalnız ekip alanına, erişebildiğiniz firmalardan bağlanır");
    return islem(db, async (q) => {
      const r = (await q.query<{ id: number }>(
        "INSERT INTO calisma_alani (tur, ad, simge, renk, aciklama, sahip_id, firma_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [g.tur, g.ad, g.simge ?? null, g.renk ?? null, g.aciklama ?? null, k.kullaniciId, g.firmaId ?? null])).rows[0]!;
      if (g.tur === "EKIP") {
        await q.query("INSERT INTO calisma_alani_uye (alan_id, kullanici_id, yetki) VALUES ($1,$2,'DUZENLE')", [r.id, k.kullaniciId]);
        await q.query("INSERT INTO calisma_kanal (alan_id, ad, aciklama, olusturan_id) VALUES ($1,'genel','Alanın genel kanalı',$2)", [r.id, k.kullaniciId]);
      }
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "calisma_alani", kayitId: Number(r.id), islem: "EKLE", yeni: { tur: g.tur, ad: g.ad, firmaId: g.firmaId ?? null }, ip });
      return { id: Number(r.id) };
    });
  },

  async guncelle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({ id, ad: ad.optional(), simge: z.string().max(8).nullish(), renk: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(), aciklama: z.string().max(500).nullish(), arsivde: z.boolean().optional() }), a[0]);
    const { alan } = await alanKapisi(db, k, g.id, (await kisiselMi(db, g.id)) ? "oku" : "yonet");
    await db.query(
      `UPDATE calisma_alani SET ad = COALESCE($2, ad), simge = CASE WHEN $3::boolean THEN $4 ELSE simge END, renk = CASE WHEN $5::boolean THEN $6 ELSE renk END,
              aciklama = CASE WHEN $7::boolean THEN $8 ELSE aciklama END, arsivde = COALESCE($9, arsivde), guncelleme = now() WHERE id = $1`,
      [alan.id, g.ad ?? null, g.simge !== undefined, g.simge ?? null, g.renk !== undefined, g.renk ?? null, g.aciklama !== undefined, g.aciklama ?? null, g.arsivde ?? null]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_alani", kayitId: alan.id, islem: "GÜNCELLE", yeni: { ad: g.ad, arsivde: g.arsivde }, ip });
  },

  async sil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const alanId = dogrula(id, a[0]);
    const { alan } = await alanKapisi(db, k, alanId, await kisiselMi(db, alanId) ? "oku" : "yonet");
    await db.query("DELETE FROM calisma_alani WHERE id = $1", [alan.id]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_alani", kayitId: alan.id, islem: "SİL", eski: { tur: alan.tur, ad: alan.ad }, ip });
  },

  /** Alanın içi: görevler, notlar (içeriksiz özet), dosyalar (içeriksiz), üyeler. */
  async ac(db: Havuz, k: Kimlik, a: unknown[]) {
    const alanId = dogrula(id, a[0]);
    const { alan, yetki } = await alanKapisi(db, k, alanId, "oku");
    const [gorevler, notlar, dosyalar, uyeler] = await Promise.all([
      db.query(`SELECT g.id, g.baslik, g.aciklama, g.durum, g.son_tarih::text AS "sonTarih", g.atanan_id AS "atananId", u.ad_soyad AS "atanan"
                  FROM calisma_gorev g LEFT JOIN kullanici u ON u.id = g.atanan_id WHERE g.alan_id = $1 ORDER BY (g.durum = 'BITTI'), g.son_tarih NULLS LAST, g.id`, [alanId]),
      db.query(`SELECT id, baslik, guncelleme FROM calisma_not WHERE alan_id = $1 ORDER BY guncelleme DESC`, [alanId]),
      db.query(`SELECT id, ad, boyut, olusturma FROM calisma_dosya WHERE alan_id = $1 ORDER BY olusturma DESC`, [alanId]),
      alan.tur === "EKIP"
        ? db.query(`SELECT x.kullanici_id AS "kullaniciId", u.ad_soyad AS "adSoyad", x.yetki FROM calisma_alani_uye x JOIN kullanici u ON u.id = x.kullanici_id WHERE x.alan_id = $1 ORDER BY u.ad_soyad`, [alanId])
        : Promise.resolve({ rows: [] }),
    ]);
    const duzenle = yetki === "SAHIP" || yetki === "DUZENLE";
    return {
      alan: { id: alan.id, tur: alan.tur, ad: alan.ad, simge: alan.simge, renk: alan.renk, aciklama: alan.aciklama, firmaId: alan.firma_id, arsivde: alan.arsivde },
      yetki, duzenle, yonet: alan.tur === "EKIP" && ekipYonetici(k),
      gorevler: gorevler.rows.map((r) => ({ ...r, id: Number(r.id), atananId: r.atananId === null ? null : Number(r.atananId) })),
      notlar: notlar.rows.map((r) => ({ ...r, id: Number(r.id) })),
      dosyalar: dosyalar.rows.map((r) => ({ ...r, id: Number(r.id) })),
      uyeler: uyeler.rows.map((r) => ({ ...r, kullaniciId: Number(r.kullaniciId) })),
    };
  },

  /** Yönetici: ekip alanının üyelerini tümüyle belirler. Bağlı firma varsa, o firmaya yetkisi olmayan üyeler uyarı olarak döner (ekleme engellenmez; bordro verisi yine görünmez). */
  async uyeleriBelirle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({ alanId: id, uyeler: z.array(z.object({ kullaniciId: id, yetki: z.enum(["GORUNTULE", "DUZENLE"]) })).max(200) }), a[0]);
    const { alan } = await alanKapisi(db, k, g.alanId, "yonet");
    if (alan.tur !== "EKIP") throw hata422("Üyeler yalnız ekip alanında olur");
    const ids = [...new Set(g.uyeler.map((u) => u.kullaniciId))];
    if (ids.length !== g.uyeler.length) throw hata422("Aynı kullanıcı iki kez eklenemez");
    const bilinen = (await db.query<{ id: number; ad_soyad: string; tum_firmalar: boolean }>("SELECT id, ad_soyad, tum_firmalar FROM kullanici WHERE id = ANY($1) AND aktif", [ids])).rows;
    if (bilinen.length !== ids.length) throw hata422("Etkin olmayan ya da olmayan kullanıcı var");
    await islem(db, async (q) => {
      await q.query("DELETE FROM calisma_alani_uye WHERE alan_id = $1", [alan.id]);
      for (const u of g.uyeler) await q.query("INSERT INTO calisma_alani_uye (alan_id, kullanici_id, yetki) VALUES ($1,$2,$3)", [alan.id, u.kullaniciId, u.yetki]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "calisma_alani_uye", kayitId: alan.id, islem: "GÜNCELLE", olay: "ALAN_UYELERI_DEGISTI", yeni: g.uyeler, ip });
    });
    let uyarilar: Array<{ kullaniciId: number; adSoyad: string; neden: string }> = [];
    if (alan.firma_id) {
      const yetkili = new Set((await db.query<{ kullanici_id: number }>("SELECT kullanici_id FROM kullanici_firma WHERE firma_id = $1 AND kullanici_id = ANY($2)", [alan.firma_id, ids])).rows.map((r) => Number(r.kullanici_id)));
      uyarilar = bilinen.filter((u) => !u.tum_firmalar && !yetkili.has(Number(u.id))).map((u) => ({ kullaniciId: Number(u.id), adSoyad: u.ad_soyad, neden: "Bağlı firmaya yetkisi yok: bordro verisi bu üyeye görünmez" }));
    }
    return { uyarilar };
  },

  async gorevKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({
      id: id.optional(), alanId: id, baslik: z.string().trim().min(1).max(200), aciklama: z.string().max(2000).nullish(),
      durum: z.enum(["YAPILACAK", "SURUYOR", "BEKLIYOR", "BITTI"]).default("YAPILACAK"), sonTarih: z.string().regex(TARIH).nullish(), atananId: id.nullish(),
    }), a[0]);
    const { alan } = await alanKapisi(db, k, g.alanId, "yaz");
    if (g.atananId) {
      const uygun = alan.tur === "KISISEL" ? g.atananId === k.kullaniciId : (await db.query("SELECT 1 FROM calisma_alani_uye WHERE alan_id = $1 AND kullanici_id = $2", [alan.id, g.atananId])).rowCount === 1;
      if (!uygun) throw hata422("Görev yalnız alanın üyesine atanır");
    }
    if (g.id) {
      const r = await db.query("UPDATE calisma_gorev SET baslik=$3, aciklama=$4, durum=$5, son_tarih=$6, atanan_id=$7, guncelleme=now() WHERE id=$1 AND alan_id=$2",
        [g.id, alan.id, g.baslik, g.aciklama ?? null, g.durum, g.sonTarih ?? null, g.atananId ?? null]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Görev bulunamadı");
      return { id: g.id };
    }
    const r = (await db.query<{ id: number }>("INSERT INTO calisma_gorev (alan_id, baslik, aciklama, durum, son_tarih, atanan_id, olusturan_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
      [alan.id, g.baslik, g.aciklama ?? null, g.durum, g.sonTarih ?? null, g.atananId ?? null, k.kullaniciId])).rows[0]!;
    void ip;
    return { id: Number(r.id) };
  },
  async gorevSil(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    await db.query("DELETE FROM calisma_gorev WHERE id = $1 AND alan_id = $2", [g.id, g.alanId]);
  },

  async notGetir(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    const r = (await db.query(`SELECT id, baslik, icerik, guncelleme FROM calisma_not WHERE id = $1 AND alan_id = $2`, [g.id, g.alanId])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Not bulunamadı");
    return { ...r, id: Number(r.id) };
  },
  async notKaydet(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ id: id.optional(), alanId: id, baslik: z.string().trim().min(1).max(200), icerik: z.string().max(100_000) }), a[0]);
    const { alan } = await alanKapisi(db, k, g.alanId, "yaz");
    if (g.id) {
      const r = await db.query("UPDATE calisma_not SET baslik=$3, icerik=$4, guncelleme=now() WHERE id=$1 AND alan_id=$2", [g.id, alan.id, g.baslik, g.icerik]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Not bulunamadı");
      return { id: g.id };
    }
    const r = (await db.query<{ id: number }>("INSERT INTO calisma_not (alan_id, baslik, icerik, olusturan_id) VALUES ($1,$2,$3,$4) RETURNING id", [alan.id, g.baslik, g.icerik, k.kullaniciId])).rows[0]!;
    return { id: Number(r.id) };
  },
  async notSil(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    await db.query("DELETE FROM calisma_not WHERE id = $1 AND alan_id = $2", [g.id, g.alanId]);
  },

  /** Küçük dosya: içerik base64 (≤ 500 KB). */
  async dosyaEkle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({ alanId: id, ad: z.string().trim().min(1).max(200), icerikB64: z.string().max(Math.ceil(DOSYA_SINIRI * 4 / 3) + 8) }), a[0]);
    const { alan } = await alanKapisi(db, k, g.alanId, "yaz");
    const icerik = Buffer.from(g.icerikB64, "base64");
    if (icerik.length > DOSYA_SINIRI) throw new HttpHatasi(413, "dosya-cok-buyuk", `Alan dosyası en çok ${DOSYA_SINIRI / 1000} KB olabilir`);
    const r = (await db.query<{ id: number }>("INSERT INTO calisma_dosya (alan_id, ad, boyut, icerik, yukleyen_id) VALUES ($1,$2,$3,$4,$5) RETURNING id", [alan.id, g.ad, icerik.length, icerik, k.kullaniciId])).rows[0]!;
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_dosya", kayitId: Number(r.id), islem: "EKLE", olay: "ALAN_DOSYASI_YUKLENDI", yeni: { alanId: alan.id, boyut: icerik.length }, ip });
    return { id: Number(r.id) };
  },
  async dosyaAl(db: Havuz, k: Kimlik, a: unknown[], ip: string | null) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "oku");
    const r = (await db.query<{ ad: string; icerik: Buffer }>("SELECT ad, icerik FROM calisma_dosya WHERE id = $1 AND alan_id = $2", [g.id, g.alanId])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Dosya bulunamadı");
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "calisma_dosya", kayitId: g.id, islem: "GÜNCELLE", olay: "ALAN_DOSYASI_INDIRILDI", ip });
    return { ad: r.ad, icerikB64: r.icerik.toString("base64") };
  },
  async dosyaSil(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ alanId: id, id }), a[0]);
    await alanKapisi(db, k, g.alanId, "yaz");
    await db.query("DELETE FROM calisma_dosya WHERE id = $1 AND alan_id = $2", [g.id, g.alanId]);
  },
};

async function kisiselMi(db: Db, alanId: number): Promise<boolean> {
  return (await db.query("SELECT 1 FROM calisma_alani WHERE id = $1 AND tur = 'KISISEL'", [alanId])).rowCount === 1;
}

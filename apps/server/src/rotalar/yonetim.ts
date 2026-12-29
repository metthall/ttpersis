import { denetimSuz } from "../rpc/kayit.js";
import { driveDurumuOku, yedekDurumuOku } from "../yedek-zamanlayici.js";
import { yedekUyarilari } from "../yedek-plan.js";
import { islem, uygulananlar } from "@bordro/db-pg";
import { yedekAyari } from "../calisma-ayari.js";
import { arindir, denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi } from "../kimlik.js";
import { sonYoneticiKorumasi } from "./yetki.js";
import { kullaniciOlustur, parolaSifirla, yetkiKuraliDogrula } from "../kimlik-servisi.js";
import type { Rota } from "../sunucu.js";
import { SURUM } from "./saglik.js";

const sayiDizisi = (v: unknown): number[] | undefined => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((x) => !Number.isSafeInteger(x))) throw new HttpHatasi(400, "gecersiz-alan", "firmalar tam sayı dizisi olmalı");
  return v as number[];
};

const sunucuAcilis = new Date();
export const yonetimRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/roller", izin: "kullanici.yonet",
    async yurut(c) {
      // hazir: yeni hazır roller (HAZIR_ ile başlar); eski: ilk kurulumdaki roller; kullanici_sayisi: bu rolde kaç kullanıcı var (arayüz, kullanan yoksa eski rolü gizler)
      const r = await c.db.query(
        `SELECT r.kod, r.ad, r.aciklama, r.kod LIKE 'HAZIR\\_%' AS hazir, r.kod IN ('BORDRO_SORUMLUSU','MUHASEBE','HUKUK','GORUNTULEYICI','FIRMA_GORUNTULEYICI') AS eski, r.sistem,
                (SELECT count(*)::int FROM kullanici k WHERE k.rol_kod = r.kod) AS kullanici_sayisi
           FROM rol r ORDER BY CASE r.kod WHEN 'YONETICI' THEN 0 ELSE 1 END, (r.kod LIKE 'HAZIR\\_%') DESC, r.ad`);
      jsonYanit(c.yanit, 200, { roller: r.rows });
    },
  },
  {
    yontem: "GET", desen: "/api/kullanicilar", izin: "kullanici.yonet",
    async yurut(c) {
      const r = await c.db.query(
        `SELECT k.id, k.kullanici_adi, k.ad_soyad, k.rol_kod, k.tum_firmalar, k.aktif, k.parola_degistirmeli, k.kilit_bitis, k.son_giris, k.surum,
                COALESCE((SELECT array_agg(firma_id ORDER BY firma_id) FROM kullanici_firma WHERE kullanici_id = k.id), '{}') AS firmalar
           FROM kullanici k ORDER BY k.kullanici_adi`);
      jsonYanit(c.yanit, 200, { kullanicilar: r.rows });
    },
  },
  {
    yontem: "POST", desen: "/api/kullanicilar", izin: "kullanici.yonet",
    async yurut(c) {
      const g = await c.govde();
      const s = await kullaniciOlustur(c.db, c.ayar, {
        kullaniciAdi: String(g.kullaniciAdi ?? ""), adSoyad: String(g.adSoyad ?? ""), rol: String(g.rol ?? ""),
        tumFirmalar: Boolean(g.tumFirmalar), firmalar: sayiDizisi(g.firmalar),
      }, c.kimlik!.kullaniciAdi, c.ip);
      jsonYanit(c.yanit, 201, { id: s.id, geciciParola: s.geciciParola });
    },
  },
  {
    yontem: "PUT", desen: "/api/kullanicilar/:id", izin: "kullanici.yonet",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const g = await c.govde();
      if (!Number.isSafeInteger(g.surum)) throw new HttpHatasi(400, "surum-gerekli", "surum gerekli");
      const ben = c.kimlik!;
      const sonuc = await islem(c.db, async (q) => {
        const eski = (await q.query("SELECT * FROM kullanici WHERE id = $1 FOR UPDATE", [id])).rows[0];
        if (!eski) throw new HttpHatasi(404, "bulunamadi");
        if (eski.surum !== g.surum) throw new HttpHatasi(409, "surum-cakismasi", "Kayıt başkası tarafından değiştirilmiş", { guncelSurum: eski.surum });
        const rol = g.rol === undefined ? eski.rol_kod : String(g.rol);
        const tum = g.tumFirmalar === undefined ? eski.tum_firmalar : Boolean(g.tumFirmalar);
        const aktif = g.aktif === undefined ? eski.aktif : Boolean(g.aktif);
        const adSoyad = g.adSoyad === undefined ? eski.ad_soyad : String(g.adSoyad).trim();
        if (!adSoyad || adSoyad.length > 100) throw new HttpHatasi(422, "gecersiz-girdi", "Ad soyad 1–100 karakter olmalı");
        const eskiFirmalar = (await q.query<{ firma_id: number }>("SELECT firma_id FROM kullanici_firma WHERE kullanici_id=$1 ORDER BY 1", [id])).rows.map((x) => x.firma_id);
        const firmalar = sayiDizisi(g.firmalar) ?? eskiFirmalar;
        if (id === ben.kullaniciId && (rol !== eski.rol_kod || !aktif)) throw new HttpHatasi(422, "kendi-yetkisi", "Kendi rolünüzü/aktifliğinizi değiştiremezsiniz");
        yetkiKuraliDogrula(rol, tum, firmalar);
        if (!(await q.query("SELECT 1 FROM rol WHERE kod=$1", [rol])).rowCount) throw new HttpHatasi(422, "gecersiz-rol");
        await q.query("UPDATE kullanici SET rol_kod=$2, tum_firmalar=$3, aktif=$4, ad_soyad=$5, guncelleme=now() WHERE id=$1", [id, rol, tum, aktif, adSoyad]);
        await q.query("DELETE FROM kullanici_firma WHERE kullanici_id=$1", [id]);
        for (const f of new Set(firmalar)) {
          try { await q.query("INSERT INTO kullanici_firma (kullanici_id, firma_id) VALUES ($1,$2)", [id, f]); }
          catch (e) { if ((e as { code?: string }).code === "23503") throw new HttpHatasi(422, "gecersiz-firma", `Firma yok: ${f}`); throw e; }
        }
        await sonYoneticiKorumasi(q);
        // Yetki küçüldüyse ya da hesap kapandıysa açık oturumlar düşer
        if (rol !== eski.rol_kod || !aktif || firmalar.length < eskiFirmalar.length || (eski.tum_firmalar && !tum)) {
          await q.query("UPDATE oturum SET sonlandirma=now(), sonlandiran=$2 WHERE kullanici_id=$1 AND sonlandirma IS NULL", [id, ben.kullaniciAdi]);
        }
        await denetimYaz(q, { kullanici: ben.kullaniciAdi, tablo: "kullanici", kayitId: id, islem: "GÜNCELLE", olay: "YETKI_DEGISTI",
          eski: { rol: eski.rol_kod, tum_firmalar: eski.tum_firmalar, aktif: eski.aktif, firmalar: eskiFirmalar, ad_soyad: eski.ad_soyad }, yeni: { rol, tum_firmalar: tum, aktif, firmalar, ad_soyad: adSoyad }, ip: c.ip });
        return (await q.query("SELECT surum FROM kullanici WHERE id=$1", [id])).rows[0].surum;
      });
      jsonYanit(c.yanit, 200, { surum: sonuc });
    },
  },
  {
    yontem: "POST", desen: "/api/kullanicilar/:id/parola-sifirla", izin: "kullanici.yonet",
    async yurut(c) {
      const gecici = await parolaSifirla(c.db, c.ayar, sayiParam(c.params.id), c.kimlik!.kullaniciAdi, c.ip);
      jsonYanit(c.yanit, 200, { geciciParola: gecici });
    },
  },
  {
    yontem: "GET", desen: "/api/oturumlar", izin: "kullanici.yonet",
    async yurut(c) {
      const r = await c.db.query(
        `SELECT o.id, k.kullanici_adi, o.olusturma, o.son_etkinlik, o.bitis, o.ip, o.ajan
           FROM oturum o JOIN kullanici k ON k.id = o.kullanici_id
          WHERE o.sonlandirma IS NULL AND o.bitis > now() ORDER BY o.son_etkinlik DESC`);
      jsonYanit(c.yanit, 200, { oturumlar: r.rows });
    },
  },
  {
    yontem: "DELETE", desen: "/api/oturumlar/:id", izin: "kullanici.yonet",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const r = await c.db.query("UPDATE oturum SET sonlandirma=now(), sonlandiran=$2 WHERE id=$1 AND sonlandirma IS NULL RETURNING kullanici_id", [id, c.kimlik!.kullaniciAdi]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi");
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "oturum", kayitId: id, olay: "OTURUM_SONLANDIRILDI", ip: c.ip });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "DELETE", desen: "/api/kullanicilar/:id/oturumlar", izin: "kullanici.yonet",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const r = await c.db.query("UPDATE oturum SET sonlandirma=now(), sonlandiran=$2 WHERE kullanici_id=$1 AND sonlandirma IS NULL", [id, c.kimlik!.kullaniciAdi]);
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "kullanici", kayitId: id, olay: "TUM_OTURUMLAR_SONLANDIRILDI", ip: c.ip });
      jsonYanit(c.yanit, 200, { sonlandirilan: r.rowCount });
    },
  },
  {
    // Denetim izi görüntüleme (yalnız izin: denetim.oku). Süzgeçler: kullanıcı, tablo, olay, tarih aralığı; sayfalama: `once` (id'den eskiler).
    yontem: "GET", desen: "/api/denetim", izin: "denetim.oku",
    async yurut(c) {
      const metin = (ad: string, en = 64): string | null => {
        const v = c.sorgu.get(ad);
        if (v === null || v === "") return null;
        if (v.length > en) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} çok uzun`);
        return v;
      };
      const tarih = (ad: string): string | null => {
        const v = metin(ad, 10);
        if (v !== null && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} YYYY-AA-GG olmalı`);
        return v;
      };
      const once = c.sorgu.get("once");
      if (once && !/^\d{1,15}$/.test(once)) throw new HttpHatasi(422, "gecersiz-girdi", "once geçersiz");
      const limit = Math.min(Number(c.sorgu.get("limit") ?? 100) || 100, 500);
      const r = await c.db.query(
        `SELECT id, zaman, kullanici, tablo, kayit_id, islem, olay, ip, eski, yeni FROM denetim_izi
          WHERE ($1::text IS NULL OR olay = $1) AND ($2::text IS NULL OR kullanici = $2) AND ($3::text IS NULL OR tablo = $3)
            AND ($4::date IS NULL OR zaman >= $4::date) AND ($5::date IS NULL OR zaman < $5::date + 1)
            AND ($6::bigint IS NULL OR id < $6)
          ORDER BY id DESC LIMIT $7`,
        [metin("olay"), metin("kullanici"), metin("tablo"), tarih("baslangic"), tarih("bitis"), once ?? null, limit]);
      jsonYanit(c.yanit, 200, { kayitlar: denetimSuz(c.kimlik!, arindir(r.rows)) });
    },
  },
  {
    // Yönetici "Genel durum": sunucu, bağlı kullanıcılar, yedek, ay kilitleri, onay bekleyenler, son işlemler. Gizli değer (parola, anahtar, yol) dönmez.
    yontem: "GET", desen: "/api/genel-durum", izin: "kullanici.yonet",
    async yurut(c) {
      const t0 = Date.now();
      await c.db.query("SELECT 1");
      const dbMs = Date.now() - t0;
      const uyg = await uygulananlar(c.db);
      const sema = uyg.length ? Math.max(...uyg.map((u) => u.surum)) : 0;
      const aktif = (await c.db.query(
        `SELECT k.kullanici_adi, k.ad_soyad, k.rol_kod, max(o.son_etkinlik) AS son_etkinlik, count(*)::int AS oturum
           FROM oturum o JOIN kullanici k ON k.id = o.kullanici_id
          WHERE o.sonlandirma IS NULL AND o.bitis > now() AND o.son_etkinlik > now() - interval '15 minutes'
          GROUP BY k.kullanici_adi, k.ad_soyad, k.rol_kod ORDER BY max(o.son_etkinlik) DESC`)).rows;
      const klasor = process.env.TT_BACKUP_DIR?.trim();
      let yedek: { tanimli: boolean; zaman: string | null; tamam: boolean; uyari: string | null; kopyaVar: boolean | null };
      if (!klasor) yedek = { tanimli: false, zaman: null, tamam: false, uyari: "Yedek klasörü tanımlı değil; yedek alınmıyor olabilir.", kopyaVar: null };
      else {
        const d = yedekDurumuOku(klasor);
        const uyarilar = yedekUyarilari(d, new Date(), sunucuAcilis, { graceDk: Number(process.env.TT_YEDEK_UYARI_BEKLEME_DK ?? 20), saatler: (await yedekAyari(c.db)).saatler, drive: driveDurumuOku(klasor) });
        yedek = { tanimli: true, zaman: d?.sonBasari ?? d?.zaman ?? null, tamam: uyarilar.length === 0, uyari: uyarilar.join(" ") || null, kopyaVar: driveDurumuOku(klasor) ? true : d?.kopyaVar ?? null };
      }
      const aylar = (await c.db.query(
        `SELECT f.id AS firma_id, f.kod AS firma_kod, d.yil, d.ay, count(*)::int AS sube,
                count(*) FILTER (WHERE d.durum = 'KİLİTLİ')::int AS kilitli
           FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id JOIN firma f ON f.id = s.firma_id
          GROUP BY f.id, f.kod, d.yil, d.ay ORDER BY d.yil DESC, d.ay DESC, f.kod LIMIT 36`)).rows;
      const bekleyenTalepler = (await c.db.query(
        "SELECT id, baslangic, aciklama, talep_eden, to_char(talep_zamani AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI') AS zaman FROM parametre_talebi WHERE durum = 'BEKLIYOR' ORDER BY id")).rows;
      const sonIslemler = (await c.db.query(
        "SELECT to_char(zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI:SS') AS zaman, kullanici, tablo, islem, olay FROM denetim_izi ORDER BY id DESC LIMIT 15")).rows;
      jsonYanit(c.yanit, 200, {
        sunucu: { surum: SURUM, sema, calismaSuresiSn: Math.round((Date.now() - sunucuAcilis.getTime()) / 1000), veritabaniMs: dbMs, node: process.version },
        aktifKullanicilar: aktif, yedek, aylar, bekleyenTalepler, sonIslemler,
      });
    },
  },
  {
    // Son yedeğin durumu (betik yedek-durum.json yazar). Zamanı gelen yedek alınmadıysa, başarısızsa ya da hiç yoksa uyarı döner. Yedek dosyası/parolası asla dönmez.
    yontem: "GET", desen: "/api/yedek-durum", izin: "yedek.yonet",
    async yurut(c) {
      const klasor = process.env.TT_BACKUP_DIR?.trim();
      if (!klasor) return jsonYanit(c.yanit, 200, { uyari: "Yedek klasörü tanımlı değil; yedek alınmıyor olabilir.", tamam: false });
      const uyarilar = yedekUyarilari(yedekDurumuOku(klasor), new Date(), sunucuAcilis, { graceDk: Number(process.env.TT_YEDEK_UYARI_BEKLEME_DK ?? 20), saatler: (await yedekAyari(c.db)).saatler, drive: driveDurumuOku(klasor) });
      const d = yedekDurumuOku(klasor);
      jsonYanit(c.yanit, 200, { zaman: d?.sonBasari ?? d?.zaman ?? null, tamam: uyarilar.length === 0, uyari: uyarilar.join(" ") || null });
    },
  },
];

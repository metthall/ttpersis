/**
 * Çekirdek veri uçları (kimlik/yetki doğrulaması için asgari API): her sorguda firma süzgeci SUNUCUDA uygulanır;
 * alan düzeyi izinler (ücret/IBAN/TC) yanıtı biçimlendirir. Kayıt güncellemesi sürüm kontrollüdür (409).
 */
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { firmaSuzgeci, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import type { Rota } from "../sunucu.js";
import { kilitSahibiMi, kilitYokHatasi } from "./kilit.js";
import { islem } from "@bordro/db-pg";
import { bordroGetir, kisiKilidiYaz } from "../bordro/servis.js";

type Satir = Record<string, unknown>;

/** Alan düzeyi izin: ücret / IBAN / TC yetkisi yoksa alan hiç gönderilmez. */
export function personelGorunumu(k: Kimlik, p: Satir): Satir {
  const { ucret_kurus, iban, tc_kimlik_no, ...gerisi } = p;
  return {
    ...gerisi,
    ...(izinVar(k, "alan.ucret") ? { ucret_kurus } : {}),
    ...(izinVar(k, "alan.iban") ? { iban } : {}),
    ...(izinVar(k, "alan.tc") ? { tc_kimlik_no } : {}),
  };
}

const KOLONLAR = "p.id, p.firma_id, p.sube_id, p.ad, p.soyad, p.departman, p.gorev, p.ise_giris, p.isten_cikis, p.ucret_kurus, p.iban, p.tc_kimlik_no, p.surum";
const GUNCELLENEBILIR = new Set(["ad", "soyad", "departman", "gorev"]);

export const veriRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/firmalar", izin: "firma.oku",
    async yurut(c) {
      const f = firmaSuzgeci(c.kimlik!);
      const r = await c.db.query("SELECT id, kod, unvan, aktif, surum FROM firma WHERE ($1::bigint[] IS NULL OR id = ANY($1)) ORDER BY kod", [f]);
      jsonYanit(c.yanit, 200, { firmalar: r.rows });
    },
  },
  {
    yontem: "GET", desen: "/api/firmalar/:id", izin: "firma.oku",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      c.firmaKontrol(id);
      const r = await c.db.query("SELECT id, kod, unvan, aktif, surum FROM firma WHERE id = $1", [id]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi");
      jsonYanit(c.yanit, 200, r.rows[0]);
    },
  },
  {
    yontem: "GET", desen: "/api/personel", izin: "personel.oku",
    async yurut(c) {
      const k = c.kimlik!;
      const firmaParam = c.sorgu.get("firmaId");
      let hedef = firmaSuzgeci(k);
      if (firmaParam) { const id = sayiParam(firmaParam, "firmaId"); c.firmaKontrol(id); hedef = [id]; }
      const q = c.sorgu.get("q")?.trim() || null;
      const limit = Math.min(Number(c.sorgu.get("limit") ?? 100) || 100, 500);
      // TC ile arama yalnız TC alanını görebilene açık (aksi halde varlık sızdırılır)
      const tcAra = izinVar(k, "alan.tc");
      const r = await c.db.query(
        `SELECT ${KOLONLAR} FROM personel p
          WHERE ($1::bigint[] IS NULL OR p.firma_id = ANY($1))
            AND ($2::text IS NULL OR p.ad ILIKE '%' || $2 || '%' OR p.soyad ILIKE '%' || $2 || '%' OR ($3 AND p.tc_kimlik_no = $2))
          ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu" LIMIT $4`, [hedef, q, tcAra, limit]);
      jsonYanit(c.yanit, 200, { personel: r.rows.map((p) => personelGorunumu(k, p)) });
    },
  },
  {
    yontem: "GET", desen: "/api/personel/:id", izin: "personel.oku",
    async yurut(c) {
      const r = await c.db.query(`SELECT ${KOLONLAR} FROM personel p WHERE p.id = $1`, [sayiParam(c.params.id)]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi");
      c.firmaKontrol(Number(r.rows[0].firma_id));
      jsonYanit(c.yanit, 200, personelGorunumu(c.kimlik!, r.rows[0]));
    },
  },
  {
    yontem: "PUT", desen: "/api/personel/:id", izin: "personel.yaz",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const g = await c.govde<{ surum?: number; alanlar?: Record<string, unknown> }>();
      if (!Number.isSafeInteger(g.surum)) throw new HttpHatasi(400, "surum-gerekli", "surum gerekli");
      const alanlar = g.alanlar ?? {};
      const adlar = Object.keys(alanlar);
      if (!adlar.length || adlar.some((a) => !GUNCELLENEBILIR.has(a))) throw new HttpHatasi(422, "gecersiz-alan", `Güncellenebilir alanlar: ${[...GUNCELLENEBILIR].join(", ")}`);
      const eski = (await c.db.query(`SELECT ${KOLONLAR} FROM personel p WHERE p.id = $1`, [id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi");
      c.firmaKontrol(Number(eski.firma_id));
      const set = adlar.map((a, i) => `${a} = $${i + 3}`).join(", ");
      const r = await c.db.query(`UPDATE personel SET ${set}, guncelleme = now() WHERE id = $1 AND surum = $2 RETURNING surum`, [id, g.surum, ...adlar.map((a) => alanlar[a])]);
      if (!r.rowCount) {
        const guncel = (await c.db.query("SELECT surum FROM personel WHERE id=$1", [id])).rows[0]?.surum;
        throw new HttpHatasi(409, "surum-cakismasi", "Kayıt başkası tarafından değiştirilmiş; yeniden okuyun", { guncelSurum: guncel });
      }
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "personel", kayitId: id, islem: "GÜNCELLE",
        eski: Object.fromEntries(adlar.map((a) => [a, eski[a]])), yeni: alanlar, ip: c.ip });
      jsonYanit(c.yanit, 200, { surum: r.rows[0].surum });
    },
  },
  {
    yontem: "GET", desen: "/api/rapor/personel-ozet", izin: "rapor.oku",
    async yurut(c) {
      const k = c.kimlik!;
      const r = await c.db.query(
        `SELECT f.id AS firma_id, f.kod, count(p.id)::int AS personel_sayisi, sum(p.ucret_kurus)::bigint AS ucret_toplam_kurus
           FROM firma f LEFT JOIN personel p ON p.firma_id = f.id AND p.isten_cikis IS NULL
          WHERE ($1::bigint[] IS NULL OR f.id = ANY($1)) GROUP BY f.id, f.kod ORDER BY f.kod`, [firmaSuzgeci(k)]);
      const ucretGorur = izinVar(k, "alan.ucret");
      jsonYanit(c.yanit, 200, { firmalar: r.rows.map((x) => ({ firma_id: x.firma_id, kod: x.kod, personel_sayisi: x.personel_sayisi, ...(ucretGorur ? { ucret_toplam_kurus: x.ucret_toplam_kurus } : {}) })) });
    },
  },
  {
    yontem: "GET", desen: "/api/bordro-donemleri", izin: "bordro.oku",
    async yurut(c) {
      const r = await c.db.query(
        `SELECT d.id, s.firma_id, d.yil, d.ay, d.puantaj_no, d.durum, d.surum FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
          WHERE ($1::bigint[] IS NULL OR s.firma_id = ANY($1)) ORDER BY d.yil DESC, d.ay DESC, d.id`, [firmaSuzgeci(c.kimlik!)]);
      jsonYanit(c.yanit, 200, { donemler: r.rows });
    },
  },
  {
    // Ayı kapatma/açma: yalnız bordro.kilitle izni (yönetici) + dönem düzenleme kilidini elinde tutma + sürüm kontrolü.
    yontem: "PUT", desen: "/api/bordro-donemleri/:id", izin: "bordro.kilitle",
    async yurut(c) {
      const id = sayiParam(c.params.id);
      const g = await c.govde<{ surum?: number; durum?: string }>();
      if (!Number.isSafeInteger(g.surum)) throw new HttpHatasi(400, "surum-gerekli", "surum gerekli");
      if (g.durum !== "TASLAK" && g.durum !== "KİLİTLİ") throw new HttpHatasi(422, "gecersiz-durum", "durum TASLAK veya KİLİTLİ olmalı");
      const d = (await c.db.query("SELECT d.id, s.firma_id, d.sube_id, d.yil, d.ay, d.durum FROM bordro_donemi d JOIN sube s ON s.id=d.sube_id WHERE d.id=$1", [id])).rows[0];
      if (!d) throw new HttpHatasi(404, "bulunamadi");
      c.firmaKontrol(Number(d.firma_id));
      if (!(await kilitSahibiMi(c.db, c.kimlik!, Number(d.firma_id), d.yil, d.ay))) throw kilitYokHatasi(Number(d.firma_id), [[d.yil, d.ay]], "Önce dönem düzenleme kilidini alın");
      const surum = await islem(c.db, async (q) => {
        await q.query("SELECT pg_advisory_xact_lock($1,$2)", [Number(d.firma_id), d.yil * 12 + d.ay]);
        const eski = (await q.query("SELECT surum,durum FROM bordro_donemi WHERE id=$1 FOR UPDATE", [id])).rows[0];
        if (!eski || Number(eski.surum) !== g.surum) throw new HttpHatasi(409, "surum-cakismasi", "Kayıt başkası tarafından değiştirilmiş", { guncelSurum: eski?.surum });
        const satirlar = (await bordroGetir(q, Number(d.firma_id), d.yil, d.ay)).satirlar.filter((s) => s.subeId === Number(d.sube_id));
        const idler = [...new Set(satirlar.map((s) => s.personelId))];
        if (!idler.length) throw new HttpHatasi(422, "personel-yok", "Bu dönemde kilit uygulanacak bordro yok");
        await kisiKilidiYaz(q, c.kimlik!.kullaniciAdi, c.ip, Number(d.firma_id), d.yil, d.ay, idler, g.durum === "KİLİTLİ");
        // Kişi işaretleri değişse de eski HTTP sözleşmesinin sürüm sayacı ilerler.
        const yeni = (await q.query("UPDATE bordro_donemi SET kilit_zamani=kilit_zamani WHERE id=$1 RETURNING surum", [id])).rows[0];
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "bordro_donemi", kayitId: id, islem: "GÜNCELLE", olay: g.durum === "KİLİTLİ" ? "AY_KILITLENDI" : "AY_ACILDI", eski: { durum: eski.durum }, yeni: { durum: g.durum, firmaId: Number(d.firma_id), yil: d.yil, ay: d.ay, personelIdler: idler }, ip: c.ip });
        return yeni.surum;
      });
      jsonYanit(c.yanit, 200, { surum });
    },
  },
];

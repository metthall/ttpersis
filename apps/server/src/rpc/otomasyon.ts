/**
 * Otomasyon (`otomasyon:*`): tetikleyici → koşul → eylem kuralları. HESAP YAPMAZ, kendiliğinden kayda YAZMAZ:
 * gerçek bir olayda (işe giriş, çıkış, izin, icra, ay kilidi) aktif kurallar yalnız ÖNERİ üretir; öneriyi kullanıcı onaylar.
 * Onayda yapılan işler kullanıcının kendi yetkisiyle yapılır (görev → çalışma alanı görev panosu, ödeme → Finans planı,
 * belge → özlük dosyası, e-posta → posta programında taslak bağlantısı). Olay kancası en iyi çabayla çalışır: hata asıl işlemi bozmaz.
 */
import type { Havuz } from "@bordro/db-pg";
type Db = Havuz;
import {
  akisCalistir, akisDenetle, akisTetigi, EYLEMLER, TETIKLER, type Akis, type EylemAyari, type OneriKarari, type OtomasyonKurali,
  type OtomasyonOnerisi, type TetikKodu,
} from "@bordro/db/otomasyon-hesap";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { alanKanallari } from "./calisma-alani.js";
import { belgeKanallari } from "./belge.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const AKIS_AZAMI = 256 * 1024;

const dugumT = z.object({
  id: z.string().min(1).max(40), type: z.string().max(20).optional(),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
  data: z.object({ tur: z.enum(["tetik", "kosul", "eylem"]) }).passthrough(),
}).passthrough();
const kenarT = z.object({ id: z.string().min(1).max(60), source: z.string(), target: z.string(), sourceHandle: z.string().nullish() }).passthrough();
const akisT = z.object({ nodes: z.array(dugumT).max(200), edges: z.array(kenarT).max(400) });
const kuralGirdiT = z.object({ id: idT.optional(), firmaId: idT.nullable(), ad: z.string().trim().min(1).max(200), aktif: z.boolean(), akis: akisT });

/** Ücret/tutar taşıyan değişkenler: `alan.ucret` izni olmayan kullanıcıya gösterilmez. */
const HASSAS = new Set(["ucret", "net", "brut", "maliyet", "kidemTutari", "ihbarTutari", "izinUcreti", "toplamNet", "toplamMaliyet", "borc"]);
const tarihT = (d: unknown) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : d == null ? null : String(d).slice(0, 10));
const tl = (kurus: number | string | null | undefined) => (Number(kurus ?? 0) / 100).toFixed(2);
const bugun = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date());
const gunEkle = (tarih: string, gun: number) => {
  const [y, a, g] = tarih.split("-").map(Number) as [number, number, number];
  const d = new Date(Date.UTC(y, a - 1, g + gun));
  return d.toISOString().slice(0, 10);
};

// ---------- Kural satırı ----------
interface KuralSatiri { id: string | number; firma_id: string | number | null; ad: string; tetik: TetikKodu; aktif: boolean; akis: Akis; guncelleme: Date }
const kuralCevir = (r: KuralSatiri): OtomasyonKurali => ({
  id: Number(r.id), firmaId: r.firma_id === null ? null : Number(r.firma_id), ad: r.ad, tetik: r.tetik, aktif: r.aktif, akis: r.akis,
  guncelleme: r.guncelleme instanceof Date ? r.guncelleme.toISOString() : String(r.guncelleme),
});

/** Kuralı görebilir/değiştirebilir mi: genel kural (firma boş) yalnız tüm firmalara erişimi olanlara; firmaya özel kural firma erişimiyle. */
const kuralErisimi = (k: Kimlik, firmaId: number | null) => (firmaId === null ? k.tumFirmalar : firmaErisimi(k, firmaId));

// ---------- Olay değerleri ----------
type Olay = { firmaId: number; personelId: number | null; tetik: TetikKodu; anahtar: string; tarih: string; degerler: Record<string, string> };

async function personelDegerleri(db: Db, personelId: number, tarih: string): Promise<{ firmaId: number; degerler: Record<string, string> } | null> {
  const p = (await db.query(
    `SELECT p.firma_id, p.ad, p.soyad, p.grup, p.departman, p.gorev, p.dogum_tarihi, p.ise_giris, p.ucret_kurus, p.cinsiyet, s.kod AS sube_kod, s.ad AS sube_ad
     FROM personel p JOIN sube s ON s.id = p.sube_id WHERE p.id = $1`, [personelId])).rows[0];
  if (!p) return null;
  const yilFarki = (bas: string | null) => {
    if (!bas) return "";
    const [y1, a1, g1] = bas.split("-").map(Number) as [number, number, number];
    const [y2, a2, g2] = tarih.split("-").map(Number) as [number, number, number];
    let f = y2 - y1;
    if (a2 < a1 || (a2 === a1 && g2 < g1)) f -= 1;
    return String(Math.max(0, f));
  };
  return {
    firmaId: Number(p.firma_id),
    degerler: {
      adSoyad: `${p.ad} ${p.soyad}`, grup: p.grup ?? "", sube: `${p.sube_kod} ${p.sube_ad}`, departman: p.departman ?? "", gorev: p.gorev ?? "",
      yas: yilFarki(tarihT(p.dogum_tarihi)), kidemYili: yilFarki(tarihT(p.ise_giris)), ucret: tl(p.ucret_kurus),
      iseGiris: tarihT(p.ise_giris) ?? "", cinsiyet: p.cinsiyet ?? "",
    },
  };
}

async function girisOlayi(db: Db, personelId: number): Promise<Olay | null> {
  const t = (await db.query("SELECT ise_giris FROM personel WHERE id = $1", [personelId])).rows[0];
  if (!t) return null;
  const tarih = tarihT(t.ise_giris)!;
  const p = await personelDegerleri(db, personelId, tarih);
  return p && { firmaId: p.firmaId, personelId, tetik: "giris", anahtar: `giris:${personelId}:${tarih}`, tarih, degerler: p.degerler };
}

async function cikisOlayi(db: Db, personelId: number): Promise<Olay | null> {
  const c = (await db.query("SELECT cikis_tarihi, cikis_kodu, kidem_hak, kidem_brut_kurus, ihbar_kurus, izin_gun, izin_kurus FROM cikis_kaydi WHERE personel_id = $1", [personelId])).rows[0];
  if (!c) return null;
  const tarih = tarihT(c.cikis_tarihi)!;
  const p = await personelDegerleri(db, personelId, tarih);
  if (!p) return null;
  return {
    firmaId: p.firmaId, personelId, tetik: "cikis", anahtar: `cikis:${personelId}:${tarih}`, tarih,
    degerler: {
      ...p.degerler, cikisTarihi: tarih, cikisKodu: c.cikis_kodu ?? "", kidemHakki: c.kidem_hak ? "EVET" : "HAYIR",
      kidemTutari: tl(c.kidem_brut_kurus), ihbarTutari: tl(c.ihbar_kurus), izinGunu: String(c.izin_gun ?? ""), izinUcreti: tl(c.izin_kurus),
    },
  };
}

async function izinOlayi(db: Db, izinId: number): Promise<Olay | null> {
  const i = (await db.query("SELECT personel_id, tur, baslangic, bitis, gun FROM personel_izni WHERE id = $1", [izinId])).rows[0];
  if (!i) return null;
  const tarih = tarihT(i.baslangic)!;
  const p = await personelDegerleri(db, Number(i.personel_id), tarih);
  if (!p) return null;
  return {
    firmaId: p.firmaId, personelId: Number(i.personel_id), tetik: "izin", anahtar: `izin:${izinId}`, tarih,
    degerler: { ...p.degerler, izinTuru: i.tur ?? "", izinGunu: String(i.gun ?? ""), baslangic: tarih, bitis: tarihT(i.bitis) ?? "" },
  };
}

async function icraOlayi(db: Db, icraId: number): Promise<Olay | null> {
  const i = (await db.query("SELECT personel_id, tur, toplam_borc_kurus, teblig_tarihi, dosya_no FROM icra_dosyasi WHERE id = $1", [icraId])).rows[0];
  if (!i) return null;
  const tarih = tarihT(i.teblig_tarihi) ?? bugun();
  const p = await personelDegerleri(db, Number(i.personel_id), tarih);
  if (!p) return null;
  return {
    firmaId: p.firmaId, personelId: Number(i.personel_id), tetik: "icra", anahtar: `icra:${icraId}`, tarih,
    degerler: { ...p.degerler, icraTuru: i.tur ?? "", borc: tl(i.toplam_borc_kurus), tebligTarihi: tarihT(i.teblig_tarihi) ?? "", dosyaNo: i.dosya_no ?? "" },
  };
}

async function kilitOlaylari(db: Db, firmaId: number, yil: number, ay: number): Promise<Olay[]> {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  const tarih = `${donem}-${String(new Date(Date.UTC(yil, ay, 0)).getUTCDate()).padStart(2, "0")}`;
  const satirlar = (await db.query(
    `SELECT b.id, b.personel_id, b.net_odenecek_kurus, b.brut_toplam_kurus, b.girdi, b.sonuc
     FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
     WHERE s.firma_id = $1 AND d.yil = $2 AND d.ay = $3 AND d.durum = 'KİLİTLİ' ORDER BY b.id`, [firmaId, yil, ay])).rows;
  const maliyet = (s: { toplamMaliyet?: string } | null) => Math.round(Number(s?.toplamMaliyet ?? 0) * 100);
  const olaylar: Olay[] = [{
    firmaId, personelId: null, tetik: "kilit", anahtar: `kilit:${firmaId}:${donem}`, tarih,
    degerler: {
      donem, kisiSayisi: String(new Set(satirlar.map((s: { personel_id: unknown }) => String(s.personel_id))).size),
      toplamNet: tl(satirlar.reduce((t: number, s: { net_odenecek_kurus: unknown }) => t + Number(s.net_odenecek_kurus), 0)),
      toplamMaliyet: tl(satirlar.reduce((t: number, s: { sonuc: { toplamMaliyet?: string } | null }) => t + maliyet(s.sonuc), 0)),
    },
  }];
  for (const s of satirlar) {
    const p = await personelDegerleri(db, Number(s.personel_id), tarih);
    if (!p) continue;
    const g = (s.girdi as { puantaj?: { primGunu?: number; fm1Saat?: string; fm2Saat?: string } } | null)?.puantaj ?? {};
    olaylar.push({
      firmaId, personelId: Number(s.personel_id), tetik: "kilitKisi", anahtar: `kilitKisi:${donem}:${s.id}`, tarih,
      degerler: {
        ...p.degerler, donem, net: tl(s.net_odenecek_kurus), brut: tl(s.brut_toplam_kurus), maliyet: tl(maliyet(s.sonuc)),
        primGunu: String(g.primGunu ?? ""), fmSaat: String(Number(g.fm1Saat ?? 0) + Number(g.fm2Saat ?? 0)),
      },
    });
  }
  return olaylar;
}

// ---------- Öneri üretimi ----------
/** Olayları firmanın aktif kurallarına uygular; her üretilen eylem için öneri yazar (aynı olay + kural + düğüm bir kez). */
export async function otomasyonCalistir(db: Db, olaylar: Olay[]): Promise<number> {
  let yeni = 0;
  const onbellek = new Map<string, OtomasyonKurali[]>();
  for (const o of olaylar) {
    const anahtar = `${o.firmaId}:${o.tetik}`;
    let kurallar = onbellek.get(anahtar);
    if (!kurallar) {
      kurallar = (await db.query<KuralSatiri>(
        "SELECT * FROM otomasyon_kurali WHERE aktif AND tetik = $1 AND (firma_id IS NULL OR firma_id = $2) ORDER BY id", [o.tetik, o.firmaId])).rows.map(kuralCevir);
      onbellek.set(anahtar, kurallar!);
    }
    for (const k of kurallar!) {
      for (const { dugumId, eylem } of akisCalistir(k.akis, o.degerler).eylemler) {
        if ((eylem.tur === "belge" || eylem.tur === "eposta") && o.personelId == null) continue;
        const vade = eylem.tur === "gorev" || eylem.tur === "finans" ? gunEkle(o.tarih, Math.max(0, Math.round(eylem.gun ?? 0))) : null;
        const r = await db.query(
          `INSERT INTO otomasyon_onerisi (kural_id, kural_adi, firma_id, personel_id, tetik, olay_anahtari, olay_tarihi, dugum_id, eylem, degerler, vade)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11) ON CONFLICT (kural_id, olay_anahtari, dugum_id) DO NOTHING`,
          [k.id, k.ad, o.firmaId, o.personelId, o.tetik, o.anahtar, o.tarih, dugumId, JSON.stringify(eylem), JSON.stringify(o.degerler), vade]);
        yeni += r.rowCount ?? 0;
      }
    }
  }
  return yeni;
}

/**
 * Asıl işlem BAŞARIYLA bitince çağrılır (rpc.ts sarmalayıcısı). Hata yutulur: otomasyon asıl işlemi hiçbir zaman bozmaz.
 * `sonuc` asıl işlemin döndürdüğü değerdir (yeni kayıt kimliği vb.).
 */
export async function otomasyonOlayi(c: Ctx, kanal: string, a: unknown[], sonuc: unknown): Promise<void> {
  try {
    const olaylar: Olay[] = [];
    const sayi = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
    const obje = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
    if (kanal === "kayit:ekle") {
      const id = sayi(sonuc) ?? sayi(obje(sonuc)?.id);
      if (id == null) return;
      const o = a[0] === "personel" ? await girisOlayi(c.db, id) : a[0] === "personel_izni" ? await izinOlayi(c.db, id) : a[0] === "icra_dosyasi" ? await icraOlayi(c.db, id) : null;
      if (o) olaylar.push(o);
    } else if (kanal === "personel:iseGiris") {
      const id = sayi(obje(sonuc)?.id) ?? sayi(sonuc);
      const o = id == null ? null : await girisOlayi(c.db, id);
      if (o) olaylar.push(o);
    } else if (kanal === "personel:yenidenGiris") {
      const id = sayi(a[0]);
      const o = id == null ? null : await girisOlayi(c.db, id);
      if (o) olaylar.push(o);
    } else if (kanal === "cikis:kaydet") {
      const id = sayi(a[0]);
      const o = id == null ? null : await cikisOlayi(c.db, id);
      if (o) olaylar.push(o);
    } else if (kanal === "bordro:kilitle") {
      const [f, y, m] = [sayi(a[0]), sayi(a[1]), sayi(a[2])];
      if (f != null && y != null && m != null) olaylar.push(...(await kilitOlaylari(c.db, f, y, m)));
    }
    if (olaylar.length) await otomasyonCalistir(c.db, olaylar);
  } catch {
    /* otomasyon hatası asıl işlemi bozmaz */
  }
}
/** `otomasyonOlayi` ile izlenen asıl kanallar (rpc.ts bu kanalları sarar). */
export const OTOMASYON_KANCALARI = ["kayit:ekle", "personel:iseGiris", "personel:yenidenGiris", "cikis:kaydet", "bordro:kilitle"] as const;

// ---------- Öneri satırı ----------
interface OneriSatiri {
  id: string | number; kural_id: string | number | null; kural_adi: string; firma_id: string | number; personel_id: string | number | null; personel_adi: string | null; eposta: string | null;
  tetik: TetikKodu; olay_tarihi: Date | string; eylem: EylemAyari; degerler: Record<string, string>; durum: OtomasyonOnerisi["durum"]; vade: Date | string | null;
  sonuc: string | null; karar_veren: string | null; karar_zamani: Date | null; olusturma: Date;
}
const ONERI_SQL = `SELECT o.*, CASE WHEN p.id IS NULL THEN NULL ELSE p.ad || ' ' || p.soyad END AS personel_adi, p.eposta
  FROM otomasyon_onerisi o LEFT JOIN personel p ON p.id = o.personel_id`;
const oneriCevir = (r: OneriSatiri, ucretGorur: boolean): OtomasyonOnerisi => ({
  id: Number(r.id), kuralId: r.kural_id === null ? null : Number(r.kural_id), kuralAdi: r.kural_adi, firmaId: Number(r.firma_id),
  personelId: r.personel_id === null ? null : Number(r.personel_id), personelAdi: r.personel_adi, eposta: r.eposta, tetik: r.tetik,
  olayTarihi: tarihT(r.olay_tarihi) ?? "", eylem: r.eylem,
  degerler: ucretGorur ? r.degerler : Object.fromEntries(Object.entries(r.degerler).filter(([ad]) => !HASSAS.has(ad))),
  durum: r.durum, vade: tarihT(r.vade), sonuc: r.sonuc, kararVeren: r.karar_veren, kararZamani: r.karar_zamani ? r.karar_zamani.toISOString() : null, olusturma: r.olusturma.toISOString(),
});

const yaz = (k: Kimlik, izin: string) => { if (!izinVar(k, izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${izin})`); };
const firmaKapisi = (k: Kimlik, firmaId: number) => { if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId }); };

function akisKontrol(akis: Akis, aktif: boolean) {
  if (JSON.stringify(akis).length > AKIS_AZAMI) throw hata422("Akış çok büyük");
  const sorun = akisDenetle(akis);
  if (aktif && sorun.length) throw hata422(`Aktif kural kaydedilemez: ${sorun[0]}`);
  const tetik = akisTetigi(akis);
  if (!tetik || !(tetik in TETIKLER)) throw hata422("Tetikleyici olayı seçilmedi");
  return tetik;
}

export const otomasyonKanallari = {
  async kurallar(c: Ctx, a: unknown[]): Promise<OtomasyonKurali[]> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT, a[0]);
    firmaKapisi(k, firmaId);
    return (await c.db.query<KuralSatiri>("SELECT * FROM otomasyon_kurali WHERE firma_id IS NULL OR firma_id = $1 ORDER BY id", [firmaId])).rows.map(kuralCevir);
  },

  async kuralKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const k = c.kimlik!;
    yaz(k, "otomasyon.yaz");
    const g = dogrula(kuralGirdiT, a[0]);
    if (!kuralErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", g.firmaId === null ? "Tüm firmalara geçerli kural için tüm firmalara erişim gerekir" : "Bu firmaya erişim izniniz yok");
    const tetik = akisKontrol(g.akis as Akis, g.aktif);
    if (g.id) {
      const eski = (await c.db.query<KuralSatiri>("SELECT * FROM otomasyon_kurali WHERE id = $1", [g.id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Kural bulunamadı");
      if (!kuralErisimi(k, eski.firma_id === null ? null : Number(eski.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu kurala erişim izniniz yok");
      await c.db.query("UPDATE otomasyon_kurali SET firma_id=$2, ad=$3, tetik=$4, aktif=$5, akis=$6::jsonb, guncelleme=now() WHERE id=$1", [g.id, g.firmaId, g.ad, tetik, g.aktif, JSON.stringify(g.akis)]);
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "otomasyon_kurali", kayitId: g.id, islem: "GÜNCELLE", eski: { ad: eski.ad, aktif: eski.aktif }, yeni: { ad: g.ad, aktif: g.aktif }, ip: c.ip });
      return g.id;
    }
    const id = Number((await c.db.query<{ id: string }>(
      "INSERT INTO otomasyon_kurali (firma_id, ad, tetik, aktif, akis, olusturan_id) VALUES ($1,$2,$3,$4,$5::jsonb,$6) RETURNING id",
      [g.firmaId, g.ad, tetik, g.aktif, JSON.stringify(g.akis), k.kullaniciId])).rows[0]!.id);
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "otomasyon_kurali", kayitId: id, islem: "EKLE", yeni: { ad: g.ad, aktif: g.aktif, tetik }, ip: c.ip });
    return id;
  },

  async kuralSil(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!;
    yaz(k, "otomasyon.yaz");
    const id = dogrula(idT, a[0]);
    const r = (await c.db.query<KuralSatiri>("SELECT * FROM otomasyon_kurali WHERE id = $1", [id])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Kural bulunamadı");
    if (!kuralErisimi(k, r.firma_id === null ? null : Number(r.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu kurala erişim izniniz yok");
    await c.db.query("DELETE FROM otomasyon_kurali WHERE id = $1", [id]);
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "otomasyon_kurali", kayitId: id, islem: "SİL", eski: { ad: r.ad, aktif: r.aktif }, ip: c.ip });
  },

  async oneriler(c: Ctx, a: unknown[]): Promise<OtomasyonOnerisi[]> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT, a[0]);
    const sadeceAcik = a[1] === true;
    firmaKapisi(k, firmaId);
    const r = await c.db.query<OneriSatiri>(
      `${ONERI_SQL} WHERE o.firma_id = $1 ${sadeceAcik ? "AND o.durum IN ('BEKLİYOR', 'YAPILACAK')" : ""}
       ORDER BY (o.durum NOT IN ('BEKLİYOR', 'YAPILACAK')), COALESCE(o.vade, o.olay_tarihi), o.id DESC LIMIT 500`, [firmaId]);
    const ucret = izinVar(k, "alan.ucret");
    return r.rows.map((x) => oneriCevir(x, ucret));
  },

  async acikSayisi(c: Ctx, a: unknown[]): Promise<{ bekliyor: number; yapilacak: number }> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT, a[0]);
    firmaKapisi(k, firmaId);
    const r = (await c.db.query<{ b: string | null; y: string | null }>(
      "SELECT count(*) FILTER (WHERE durum = 'BEKLİYOR') AS b, count(*) FILTER (WHERE durum = 'YAPILACAK') AS y FROM otomasyon_onerisi WHERE firma_id = $1", [firmaId])).rows[0];
    return { bekliyor: Number(r?.b ?? 0), yapilacak: Number(r?.y ?? 0) };
  },

  /** Simülasyon için gerçek kayıttan örnek değerler (alan.ucret yoksa ücret/tutar alanları çıkarılır). */
  async ornekDegerler(c: Ctx, a: unknown[]): Promise<Record<string, string>> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT, a[0]);
    const tetik = dogrula(z.enum(["giris", "cikis", "izin", "icra", "kilitKisi", "kilit"]), a[1]);
    const personelId = a[2] == null ? null : dogrula(idT, a[2]);
    firmaKapisi(k, firmaId);
    yaz(k, "personel.oku");
    let o: Olay | null = null;
    if (tetik === "kilit" || tetik === "kilitKisi") {
      const son = (await c.db.query<{ yil: number; ay: number }>(
        `SELECT d.yil, d.ay FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = $1 AND d.durum = 'KİLİTLİ' ORDER BY d.yil DESC, d.ay DESC LIMIT 1`, [firmaId])).rows[0];
      if (son) { const ol = await kilitOlaylari(c.db, firmaId, son.yil, son.ay); o = tetik === "kilit" ? ol[0] ?? null : ol.find((x) => x.personelId === personelId) ?? ol[1] ?? null; }
    } else if (personelId != null) {
      const kart = await personelDegerleri(c.db, personelId, bugun());
      if (kart && kart.firmaId !== firmaId) throw new HttpHatasi(403, "firma-izni-yok", "Personel bu firmaya ait değil");
      if (tetik === "cikis") o = await cikisOlayi(c.db, personelId);
      else if (tetik === "izin") { const i = (await c.db.query<{ id: string }>("SELECT id FROM personel_izni WHERE personel_id = $1 ORDER BY baslangic DESC LIMIT 1", [personelId])).rows[0]; o = i ? await izinOlayi(c.db, Number(i.id)) : null; }
      else if (tetik === "icra") { const i = (await c.db.query<{ id: string }>("SELECT id FROM icra_dosyasi WHERE personel_id = $1 ORDER BY id DESC LIMIT 1", [personelId])).rows[0]; o = i ? await icraOlayi(c.db, Number(i.id)) : null; }
      else o = await girisOlayi(c.db, personelId);
      if (!o && kart) o = { firmaId, personelId, tetik, anahtar: "", tarih: bugun(), degerler: kart.degerler };
    }
    if (!o) return {};
    if (o.firmaId !== firmaId) return {};
    return izinVar(k, "alan.ucret") ? o.degerler : Object.fromEntries(Object.entries(o.degerler).filter(([ad]) => !HASSAS.has(ad)));
  },

  /** Karar: onayla (yetkin yetiyorsa uygula) / reddet / geriAl. Uygulama kullanıcının kendi yetkisiyle yapılır. */
  async karar(c: Ctx, a: unknown[]): Promise<{ durum: OtomasyonOnerisi["durum"]; sonuc: string | null; baglanti?: string }> {
    const k = c.kimlik!;
    yaz(k, "otomasyon.onayla");
    const id = dogrula(idT, a[0]);
    const karar = dogrula(z.enum(["onayla", "reddet", "geriAl"]), a[1]) as OneriKarari;
    const o = (await c.db.query<OneriSatiri>(`${ONERI_SQL} WHERE o.id = $1`, [id])).rows[0];
    if (!o) throw new HttpHatasi(404, "bulunamadi", "Öneri bulunamadı");
    firmaKapisi(k, Number(o.firma_id));
    const yazDurum = async (durum: OtomasyonOnerisi["durum"], sonuc: string | null) => {
      await c.db.query("UPDATE otomasyon_onerisi SET durum=$2, sonuc=$3, karar_veren=$4, karar_zamani=now() WHERE id=$1", [id, durum, sonuc, k.kullaniciAdi]);
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "otomasyon_onerisi", kayitId: id, islem: "GÜNCELLE", olay: `OTOMASYON_${karar.toUpperCase()}`, eski: { durum: o.durum }, yeni: { durum, sonuc }, ip: c.ip });
      return { durum, sonuc };
    };
    if (karar === "geriAl") {
      if (o.durum !== "REDDEDİLDİ" && o.durum !== "HATA") throw hata422("Yalnız reddedilen ya da hatalı öneri geri alınır");
      return yazDurum("BEKLİYOR", null);
    }
    if (o.durum !== "BEKLİYOR") throw hata422("Bu öneri için karar zaten verilmiş");
    if (karar === "reddet") return yazDurum("REDDEDİLDİ", null);
    const e = o.eylem;
    try {
      // Doldurulmamış {alan} kalmışsa (kuralda yanlış/bilinmeyen alan) hiçbir şey yazılmaz: öneri HATA olur.
      const bos = [...`${e.metin ?? ""} ${e.aciklama ?? ""}`.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
      if (bos.length) throw hata422(`Metinde doldurulamayan alan var: ${[...new Set(bos)].map((x) => `{${x}}`).join(", ")}. Kuralı düzeltin.`);
      if (e.tur === "uyari") return await yazDurum("UYGULANDI", "Okundu");
      if (e.tur === "gorev") {
        let alanId = e.alanId ?? null;
        if (alanId == null) {
          alanId = Number((await c.db.query<{ id: string }>("SELECT id FROM calisma_alani WHERE tur = 'KISISEL' AND sahip_id = $1 LIMIT 1", [k.kullaniciId])).rows[0]?.id ?? 0) || null;
          if (alanId == null) throw hata422("Kişisel çalışma alanınız yok; önce Çalışma alanları'nı açın ya da kuralda görev alanı seçin");
        }
        const g = await alanKanallari.gorevKaydet(c.db, k, [{
          alanId, baslik: (e.metin || o.kural_adi).slice(0, 200), aciklama: [e.aciklama, `Otomasyon: ${o.kural_adi}`].filter(Boolean).join("\n"),
          durum: "YAPILACAK", sonTarih: tarihT(o.vade), atananId: k.kullaniciId,
        }], c.ip);
        return await yazDurum("UYGULANDI", `Görev #${g.id} (çalışma alanı #${alanId})`);
      }
      if (e.tur === "finans") {
        yaz(k, "finans.yaz");
        const tutar = Number(o.degerler[e.tutarDegiskeni ?? ""] ?? "");
        if (!(tutar > 0)) throw hata422(`Ödeme tutarı bulunamadı (${e.tutarDegiskeni ?? "alan seçilmedi"} = ${o.degerler[e.tutarDegiskeni ?? ""] ?? "boş"})`);
        const odeme = (await c.db.query<{ id: string }>(
          `INSERT INTO finans_odeme (firma_id, personel_id, tur, baslik, alici, vade_tarihi, tutar_kurus, kaynak_turu, aciklama)
           VALUES ($1,$2,'DIGER',$3,$4,$5,$6,'ELLE',$7) RETURNING id`,
          [o.firma_id, o.personel_id, e.metin || o.kural_adi, o.personel_adi, tarihT(o.vade) ?? tarihT(o.olay_tarihi), Math.round(tutar * 100),
            `Otomasyon: ${o.kural_adi}${e.aciklama ? ` — ${e.aciklama}` : ""}`])).rows[0]!;
        return await yazDurum("UYGULANDI", `Ödeme planı #${odeme.id}`);
      }
      if (e.tur === "belge") {
        if (o.personel_id == null || !e.sablonId) throw hata422("Belge için personel ve şablon gerekli");
        const b = await belgeKanallari.belgeUret(c, [{ sablonId: e.sablonId, personelIdler: [Number(o.personel_id)], pdf: false, ozluk: true }]);
        if (b.hatalar.length) throw hata422(b.hatalar[0]!);
        return await yazDurum("UYGULANDI", `Özlük dosyasına eklendi (${b.dosyaAdi})`);
      }
      if (e.tur === "eposta") {
        if (!o.eposta) throw hata422("Personelin e-posta adresi kayıtlı değil");
        const baglanti = `mailto:${encodeURIComponent(o.eposta)}?subject=${encodeURIComponent(e.metin)}&body=${encodeURIComponent(e.aciklama ?? "")}`;
        return { ...(await yazDurum("UYGULANDI", "E-posta taslağı açıldı (gönderme sizde)")), baglanti };
      }
      throw hata422(`Bilinmeyen eylem: ${String((e as { tur: string }).tur)}`);
    } catch (err) {
      if (err instanceof HttpHatasi && (err.durum === 403 || err.durum === 404 || err.durum === 422)) {
        // Yetki/veri eksikliği: öneri HATA'ya düşer (neden yazılır) ve kullanıcı geri alabilir; hata ayrıca kullanıcıya da döner.
        await yazDurum("HATA", err.message);
        throw err;
      }
      throw err;
    }
  },
};

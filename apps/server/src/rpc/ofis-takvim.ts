/**
 * Ofis takvimi (`takvim:ofis*`): TEK takvimin bütünü. Aynı `takvim_etkinligi` tablosunu kullanır (alan_id boş = ofis etkinliği);
 * çalışma alanındaki Takvim sekmesi aynı takvimin o alana süzülmüş görünümüdür (`calisma-takvim.ts`).
 * Gizlilik: kişisel alan etkinlikleri/görevleri YALNIZ sahibine görünür (yönetici dahil kimse görmez); ekip alanı yalnız üyesine görünür.
 * Bordro/izin/hukuk tarihleri kullanıcının mevcut izinlerine ve firma erişimine göre süzülür.
 */
import { type Havuz } from "@bordro/db-pg";
import { tatilMi } from "@bordro/db/tatil";
import { z } from "zod";
import { HttpHatasi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();
const GUN = /^\d{4}-\d{2}-\d{2}$/;
const ZAMAN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

export type OfisKaynak = "etkinlik" | "alan" | "gorev" | "evrak" | "tatil" | "izin" | "odeme" | "hukuk" | "personel";
export interface OfisTakvimOgesi {
  id: string; kaynak: OfisKaynak; baslik: string; baslangic: string; bitis: string | null; tumGun: boolean;
  kayitId: number | null; aciklama: string | null; durum: string | null; renk: string | null; duzenlenebilir: boolean;
  /** Öğenin geldiği çalışma alanı (kaynak = alan | gorev). */
  alanAdi?: string | null;
}

const gunEkle = (t: string, n: number) => { const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TATIL_ADLARI: Record<string, string> = { "01-01": "Yılbaşı", "04-23": "Ulusal Egemenlik ve Çocuk Bayramı", "05-01": "Emek ve Dayanışma Günü", "05-19": "Atatürk'ü Anma, Gençlik ve Spor Bayramı", "07-15": "Demokrasi ve Millî Birlik Günü", "08-30": "Zafer Bayramı", "10-29": "Cumhuriyet Bayramı" };
const ad = (r: { ad: string; soyad: string }) => `${r.ad} ${r.soyad}`;

/** Deneme süresi sonu: işe giriş + 2 ay (4857 s. m.15; bordroda uyarı amaçlı). */
export const denemeSonu = (iseGiris: string): string => {
  const [y, a, g] = iseGiris.split("-").map(Number) as [number, number, number];
  const d = new Date(Date.UTC(y, a - 1 + 2, 1)); // 2 ay sonrası, ayın 1'i
  const son = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(g, son));
  return d.toISOString().slice(0, 10);
};

/** Kullanıcının görebildiği çalışma alanları: kişisel = yalnız sahibi; ekip = yalnız üyesi (yönetici de üye değilse görmez). */
export async function gorunenAlanlar(db: Havuz, k: Kimlik): Promise<{ id: number; ad: string; tur: string }[]> {
  const r = await db.query(
    `SELECT a.id, a.ad, a.tur FROM calisma_alani a
      WHERE a.arsivde = false AND ((a.tur = 'KISISEL' AND a.sahip_id = $1)
         OR (a.tur = 'EKIP' AND EXISTS (SELECT 1 FROM calisma_alani_uye u WHERE u.alan_id = a.id AND u.kullanici_id = $1)))`, [k.kullaniciId]);
  return r.rows.map((x) => ({ id: Number(x.id), ad: x.ad, tur: x.tur }));
}

export const ofisTakvimKanallari = {
  async ofis(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ bas: z.string().regex(GUN), son: z.string().regex(GUN) }), a[0]);
    if (g.son < g.bas || g.son > gunEkle(g.bas, 400)) throw hata422("Tarih aralığı en çok 400 gün olabilir");
    const fs = firmaSuzgeci(k); // null = tüm firmalar
    const firmaKosul = (kolon: string, n: number) => (fs === null ? "" : ` AND ${kolon} = ANY($${n}::bigint[])`);
    const fp = fs === null ? [] : [fs];
    const ogeler: OfisTakvimOgesi[] = [];
    const yaz = izinVar(k, "takvim.yaz");

    // 1) Ofis etkinlikleri (alan_id boş). Firmaya bağlıysa firma erişimi gerekir.
    const et = await db.query(
      `SELECT id, baslik, baslangic, bitis, tum_gun, renk, aciklama FROM takvim_etkinligi
        WHERE alan_id IS NULL AND substr(baslangic,1,10) <= $2 AND substr(COALESCE(bitis, baslangic),1,10) >= $1
          ${fs === null ? "" : "AND (firma_id IS NULL OR firma_id = ANY($3::bigint[]))"} ORDER BY baslangic, id`, [g.bas, g.son, ...fp]);
    for (const r of et.rows) ogeler.push({ id: `etkinlik:${r.id}`, kaynak: "etkinlik", baslik: r.baslik, baslangic: r.baslangic, bitis: r.bitis, tumGun: r.tum_gun, kayitId: Number(r.id), aciklama: r.aciklama, durum: null, renk: r.renk, duzenlenebilir: yaz });

    // 2) Görebildiğim çalışma alanlarının etkinlikleri ve görev son tarihleri (salt okunur; düzenleme alanın kendi sekmesinde).
    const alanlar = await gorunenAlanlar(db, k);
    if (alanlar.length) {
      const ids = alanlar.map((x) => x.id);
      const adi = new Map(alanlar.map((x) => [x.id, x.ad]));
      const ae = await db.query(
        `SELECT id, alan_id, baslik, baslangic, bitis, tum_gun, renk, aciklama FROM takvim_etkinligi
          WHERE alan_id = ANY($1::bigint[]) AND substr(baslangic,1,10) <= $3 AND substr(COALESCE(bitis, baslangic),1,10) >= $2 ORDER BY baslangic, id`, [ids, g.bas, g.son]);
      for (const r of ae.rows) ogeler.push({ id: `alan:${r.id}`, kaynak: "alan", baslik: r.baslik, baslangic: r.baslangic, bitis: r.bitis, tumGun: r.tum_gun, kayitId: Number(r.id), aciklama: r.aciklama, durum: null, renk: r.renk, duzenlenebilir: false, alanAdi: adi.get(Number(r.alan_id)) ?? null });
      const gv = await db.query(
        `SELECT id, alan_id, baslik, aciklama, durum, to_char(son_tarih,'YYYY-MM-DD') AS son FROM calisma_gorev
          WHERE alan_id = ANY($1::bigint[]) AND son_tarih BETWEEN $2 AND $3 ORDER BY son_tarih, id`, [ids, g.bas, g.son]);
      for (const r of gv.rows) ogeler.push({ id: `gorev:${r.id}`, kaynak: "gorev", baslik: `Görev: ${r.baslik}`, baslangic: r.son, bitis: null, tumGun: true, kayitId: Number(r.id), aciklama: r.aciklama, durum: r.durum, renk: null, duzenlenebilir: false, alanAdi: adi.get(Number(r.alan_id)) ?? null });

      const ev = await db.query(
        `SELECT id, alan_id, baslik, durum, tarih FROM calisma_oge WHERE alan_id = ANY($1::bigint[]) AND tur = 'EVRAK' AND tarih BETWEEN $2 AND $3 AND COALESCE(durum,'') NOT IN ('TAMAM','IPTAL') ORDER BY tarih, id`, [ids, g.bas, g.son]);
      for (const r of ev.rows) ogeler.push({ id: `evrak:${r.id}`, kaynak: "evrak", baslik: `Evrak: ${r.baslik}`, baslangic: r.tarih, bitis: null, tumGun: true, kayitId: Number(r.id), aciklama: null, durum: r.durum, renk: null, duzenlenebilir: false, alanAdi: adi.get(Number(r.alan_id)) ?? null });
    }

    // 3) Resmî tatiller.
    for (let t = g.bas; t <= g.son; t = gunEkle(t, 1)) {
      if (tatilMi(t)) ogeler.push({ id: `tatil:${t}`, kaynak: "tatil", baslik: TATIL_ADLARI[t.slice(5)] ?? "Resmi tatil / dini bayram", baslangic: t, bitis: null, tumGun: true, kayitId: null, aciklama: null, durum: null, renk: null, duzenlenebilir: false });
    }

    // 4) İzinler (izin.oku + personel firma erişimi).
    if (izinVar(k, "izin.oku")) {
      const r = await db.query(
        `SELECT i.id, i.tur, to_char(i.baslangic,'YYYY-MM-DD') AS bas, to_char(i.bitis,'YYYY-MM-DD') AS bit, p.ad, p.soyad FROM personel_izni i
           JOIN personel p ON p.id = i.personel_id WHERE i.baslangic <= $2 AND i.bitis >= $1${firmaKosul("p.firma_id", 3)} ORDER BY i.baslangic, i.id`, [g.bas, g.son, ...fp]);
      for (const x of r.rows) ogeler.push({ id: `izin:${x.id}`, kaynak: "izin", baslik: `${ad(x)} · ${String(x.tur).toLocaleLowerCase("tr")}`, baslangic: x.bas, bitis: x.bit === x.bas ? null : x.bit, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: x.tur, renk: null, duzenlenebilir: false });
    }

    // 5) Ödeme vadeleri (finans.oku; iptal edilen ve ödenenler dahil değil).
    if (izinVar(k, "finans.oku")) {
      const r = await db.query(
        `SELECT id, tur, baslik, durum, to_char(vade_tarihi,'YYYY-MM-DD') AS vade FROM finans_odeme
          WHERE vade_tarihi BETWEEN $1 AND $2 AND durum NOT IN ('IPTAL','ODENDI')${firmaKosul("firma_id", 3)} ORDER BY vade_tarihi, id`, [g.bas, g.son, ...fp]);
      for (const x of r.rows) ogeler.push({ id: `odeme:${x.id}`, kaynak: "odeme", baslik: `Ödeme vadesi: ${x.baslik}`, baslangic: x.vade, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: x.durum, renk: null, duzenlenebilir: false });
    }

    // 6) Hukuki süreler (hukuk.oku): icra cevap son günü (açık dosyalar), arabuluculuk toplantı ve ödeme vadesi.
    if (izinVar(k, "hukuk.oku")) {
      const ic = await db.query(
        `SELECT d.id, d.durum, to_char(d.cevap_son_tarihi,'YYYY-MM-DD') AS son, p.ad, p.soyad FROM icra_dosyasi d JOIN personel p ON p.id = d.personel_id
          WHERE d.cevap_son_tarihi BETWEEN $1 AND $2 AND d.cevap_tarihi IS NULL AND d.durum = 'AÇIK'${firmaKosul("p.firma_id", 3)} ORDER BY d.cevap_son_tarihi, d.id`, [g.bas, g.son, ...fp]);
      for (const x of ic.rows) ogeler.push({ id: `hukuk:icra:${x.id}`, kaynak: "hukuk", baslik: `İcra cevap süresi: ${ad(x)}`, baslangic: x.son, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: x.durum, renk: null, duzenlenebilir: false });
      const ar = await db.query(
        `SELECT a.id, a.durum, a.basvurucu, to_char(a.toplanti_tarihi,'YYYY-MM-DD') AS top, to_char(a.odeme_vadesi,'YYYY-MM-DD') AS vade FROM arabuluculuk a
          WHERE ((a.toplanti_tarihi BETWEEN $1 AND $2) OR (a.odeme_vadesi BETWEEN $1 AND $2)) AND a.durum <> 'KAPANDI'${firmaKosul("a.firma_id", 3)} ORDER BY a.id`, [g.bas, g.son, ...fp]);
      for (const x of ar.rows) {
        const kim = x.basvurucu ? ` (${x.basvurucu})` : "";
        if (x.top && x.top >= g.bas && x.top <= g.son) ogeler.push({ id: `hukuk:arb-top:${x.id}`, kaynak: "hukuk", baslik: `Arabuluculuk toplantısı${kim}`, baslangic: x.top, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: x.durum, renk: null, duzenlenebilir: false });
        if (x.vade && x.vade >= g.bas && x.vade <= g.son) ogeler.push({ id: `hukuk:arb-vade:${x.id}`, kaynak: "hukuk", baslik: `Arabuluculuk ödeme vadesi${kim}`, baslangic: x.vade, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: x.durum, renk: null, duzenlenebilir: false });
      }
    }

    // 7) Personel tarihleri (personel.oku): işe giriş / işten çıkış / deneme süresi sonu; doğum günü yalnız alan.dogum ile.
    if (izinVar(k, "personel.oku")) {
      const r = await db.query(
        `SELECT id, ad, soyad, to_char(ise_giris,'YYYY-MM-DD') AS giris, to_char(isten_cikis,'YYYY-MM-DD') AS cikis, to_char(dogum_tarihi,'YYYY-MM-DD') AS dogum FROM personel
          WHERE (ise_giris BETWEEN $1 AND $2 OR isten_cikis BETWEEN $1 AND $2 OR ise_giris BETWEEN ($1::date - 62) AND $2 OR (dogum_tarihi IS NOT NULL AND isten_cikis IS NULL))${firmaKosul("firma_id", 3)} ORDER BY id`, [g.bas, g.son, ...fp]);
      const dogumGorur = izinVar(k, "alan.dogum");
      for (const x of r.rows) {
        if (x.giris >= g.bas && x.giris <= g.son) ogeler.push({ id: `personel:giris:${x.id}`, kaynak: "personel", baslik: `İşe giriş: ${ad(x)}`, baslangic: x.giris, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: null, renk: null, duzenlenebilir: false });
        if (x.cikis && x.cikis >= g.bas && x.cikis <= g.son) ogeler.push({ id: `personel:cikis:${x.id}`, kaynak: "personel", baslik: `İşten çıkış: ${ad(x)}`, baslangic: x.cikis, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: null, renk: null, duzenlenebilir: false });
        const dn = denemeSonu(x.giris);
        if (!x.cikis && dn >= g.bas && dn <= g.son) ogeler.push({ id: `personel:deneme:${x.id}`, kaynak: "personel", baslik: `Deneme süresi sonu: ${ad(x)}`, baslangic: dn, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: "İşe giriş + 2 ay", durum: null, renk: null, duzenlenebilir: false });
        if (dogumGorur && x.dogum && !x.cikis) {
          for (let y = Number(g.bas.slice(0, 4)); y <= Number(g.son.slice(0, 4)); y++) {
            const gun = `${y}-${x.dogum.slice(5)}`;
            if (gun >= g.bas && gun <= g.son) ogeler.push({ id: `personel:dogum:${x.id}:${y}`, kaynak: "personel", baslik: `Doğum günü: ${ad(x)}`, baslangic: gun, bitis: null, tumGun: true, kayitId: Number(x.id), aciklama: null, durum: null, renk: null, duzenlenebilir: false });
          }
        }
      }
    }
    return ogeler;
  },

  async ofisKaydet(db: Havuz, k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({
      id: id.optional(), baslik: z.string().trim().min(1).max(200), baslangic: z.string().regex(ZAMAN), bitis: z.string().regex(ZAMAN).nullish(),
      tumGun: z.boolean(), renk: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(), aciklama: z.string().max(2000).nullish(),
    }), a[0]);
    if (g.tumGun !== !g.baslangic.includes("T")) throw hata422("Tüm gün etkinliğinde saat olmaz, saatli etkinlikte saat zorunlu");
    if (g.bitis && g.bitis < g.baslangic) throw hata422("Bitiş başlangıçtan önce olamaz");
    if (g.id) {
      const r = await db.query("UPDATE takvim_etkinligi SET baslik=$2, baslangic=$3, bitis=$4, tum_gun=$5, renk=$6, aciklama=$7, guncelleme=now() WHERE id=$1 AND alan_id IS NULL",
        [g.id, g.baslik, g.baslangic, g.bitis ?? null, g.tumGun, g.renk ?? null, g.aciklama ?? null]);
      if (!r.rowCount) throw new HttpHatasi(404, "bulunamadi", "Etkinlik bulunamadı");
      return { id: g.id };
    }
    const r = (await db.query<{ id: number }>("INSERT INTO takvim_etkinligi (alan_id, baslik, baslangic, bitis, tum_gun, renk, aciklama, olusturan_id) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7) RETURNING id",
      [g.baslik, g.baslangic, g.bitis ?? null, g.tumGun, g.renk ?? null, g.aciklama ?? null, k.kullaniciId])).rows[0]!;
    return { id: Number(r.id) };
  },

  async ofisSil(db: Havuz, _k: Kimlik, a: unknown[]) {
    const g = dogrula(z.object({ id }), a[0]);
    await db.query("DELETE FROM takvim_etkinligi WHERE id = $1 AND alan_id IS NULL", [g.id]);
  },
};

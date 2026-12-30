/**
 * Puantajdaki Yİ, Aİ, R, Üİ, DZ, Dİ, Cİ, Eİ günlerinden izin önerileri (`puantaj:izinOnerileri`, `puantaj:izinKarar`).
 * Dönem kuralı `@bordro/db/izin-bul`. Öneri kendiliğinden kayda dönüşmez: yalnız onaylanan dönem `personel_izni` olur.
 * Aynı türde izin kaydı bulunan günler önerilmez; bu yüzden aynı dönem iki kez yazılmaz.
 */
import { islem, type Istemci, type Sorgulayici } from "@bordro/db-pg";
import { birlikteOlur, bosluklar, IZIN_KODU_TURU, izinDonemleri, kesisir, KOD_KURALI, resmiSure, type KayitliIzin, type PuantajGunu, type PuantajIzinKodu } from "@bordro/db/izin-bul";
import { GUN_KODLARI } from "@bordro/db/puantaj-hesap";
import type { PuantajIzinOnerisi, PuantajIzinSecimi, PuantajIzinSonucu } from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { etkilenenAylar, izinAvansKontrol } from "./izin-avans.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const tarihT = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const secimT = z.object({ kisiId: idT, tur: z.enum(["YILLIK", "ALACAK", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK", "MAZERET"]), baslangic: tarihT, bitis: tarihT });
const trTarih = (t: string) => `${t.slice(8)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
const TUR_ADI: Record<string, string> = { YILLIK: "yıllık izin", ALACAK: "alacak izin", MAZERET: "mazeret izni", RAPOR: "rapor", "ÜCRETSİZ": "ücretsiz izin", DEVAMSIZLIK: "devamsızlık" };
const anahtar = (x: PuantajIzinSecimi) => `${x.kisiId}|${x.tur}|${x.baslangic}|${x.bitis}`;

/** Geçerli gün = en son basım; düzeltme varsa düzeltme (puantaj.ts `etkinGunler` ile aynı). `b` basım, tarihli satır. */
const GECERLI = `NOT EXISTS (SELECT 1 FROM pdks_basim x WHERE x.kisi_id = b.kisi_id AND x.tarih = b.tarih AND x.id > b.id)
  AND NOT EXISTS (SELECT 1 FROM pdks_duzeltme d WHERE d.kisi_id = b.kisi_id AND d.tarih = b.tarih)`;

const KODLAR = Object.keys(IZIN_KODU_TURU).map((k) => `'${k}'`).join(", ");

interface Kisi { id: number; firma_id: number; firma_kod: string; personel_id: number | null; sicil: string; ad: string; lokasyon: string | null }

/** @param firmalar null = tüm firmalar */
async function bul(q: Sorgulayici, firmalar: number[] | null): Promise<PuantajIzinOnerisi[]> {
  const kodlu = (await q.query<{ kisi_id: number; tarih: string; kod: PuantajIzinKodu }>(
    `SELECT t.kisi_id, to_char(t.tarih, 'YYYY-MM-DD') AS tarih, t.kod FROM (
       SELECT b.kisi_id, b.tarih, b.kod FROM pdks_basim b WHERE b.kod IN (${KODLAR}) AND ${GECERLI}
       UNION ALL SELECT d.kisi_id, d.tarih, d.kod FROM pdks_duzeltme d WHERE d.kod IN (${KODLAR})) t
       JOIN pdks_kisi k ON k.id = t.kisi_id WHERE $1::bigint[] IS NULL OR k.firma_id = ANY($1) ORDER BY t.kisi_id, t.tarih`, [firmalar])).rows;
  if (!kodlu.length) return [];
  const kisiler = new Map((await q.query<Kisi>(
    `SELECT k.id, k.firma_id, coalesce(f.kisa_kod, f.kod) AS firma_kod, k.personel_id, k.sicil, coalesce(p.ad || ' ' || p.soyad, k.ad) AS ad, coalesce(l.ad, k.lokasyon) AS lokasyon
       FROM pdks_kisi k JOIN firma f ON f.id = k.firma_id LEFT JOIN personel p ON p.id = k.personel_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
      WHERE k.id = ANY($1)`, [[...new Set(kodlu.map((g) => Number(g.kisi_id)))]])).rows.map((k) => [Number(k.id), k]));

  const kayitlar = new Map<number, KayitliIzin[]>();
  for (const i of (await q.query<KayitliIzin & { personel_id: number }>(
    `SELECT personel_id, tur, to_char(baslangic, 'YYYY-MM-DD') AS baslangic, to_char(bitis, 'YYYY-MM-DD') AS bitis, puantajdan
       FROM personel_izni WHERE baslangic IS NOT NULL AND personel_id = ANY($1)`, [[...kisiler.values()].flatMap((k) => (k.personel_id === null ? [] : [Number(k.personel_id)]))])).rows) {
    const pid = Number(i.personel_id);
    kayitlar.set(pid, [...(kayitlar.get(pid) ?? []), i]);
  }
  const kayitli = (k: Kisi) => (k.personel_id === null ? [] : kayitlar.get(Number(k.personel_id)) ?? []);

  // Kişi + kod → kaydı olmayan izin günleri
  const gruplar = new Map<string, { kisi: Kisi; kod: PuantajIzinKodu; gunler: string[] }>();
  for (const g of kodlu) {
    const kisi = kisiler.get(Number(g.kisi_id))!;
    const tur = IZIN_KODU_TURU[g.kod];
    if (kayitli(kisi).some((i) => i.tur === tur && i.baslangic <= g.tarih && i.bitis >= g.tarih)) continue;
    const a = `${kisi.id}|${g.kod}`;
    const x = gruplar.get(a) ?? { kisi, kod: g.kod, gunler: [] };
    x.gunler.push(g.tarih);
    gruplar.set(a, x);
  }

  // Yalnız iki izin günü arasındaki kısa boşlukların günleri okunur
  const ara = [...gruplar.values()].flatMap((x) => bosluklar(x.gunler).map(([b, s]) => [Number(x.kisi.id), b, s] as const));
  const gunler = new Map<string, PuantajGunu>();
  if (ara.length) {
    for (const r of (await q.query<PuantajGunu & { kisi_id: number; tarih: string }>(
      `WITH a AS (SELECT * FROM unnest($1::bigint[], $2::date[], $3::date[]) AS t(kisi_id, bas, son))
       SELECT b.kisi_id, to_char(b.tarih, 'YYYY-MM-DD') AS tarih, b.giris, b.cikis, b.kod FROM a JOIN pdks_basim b ON b.kisi_id = a.kisi_id AND b.tarih BETWEEN a.bas AND a.son WHERE ${GECERLI}
       UNION SELECT d.kisi_id, to_char(d.tarih, 'YYYY-MM-DD'), d.giris, d.cikis, d.kod FROM a JOIN pdks_duzeltme d ON d.kisi_id = a.kisi_id AND d.tarih BETWEEN a.bas AND a.son`,
      [ara.map((x) => x[0]), ara.map((x) => x[1]), ara.map((x) => x[2])])).rows) gunler.set(`${Number(r.kisi_id)}|${r.tarih}`, r);
  }
  const gunMetni = (kisiId: number, t: string) => {
    const g = gunler.get(`${kisiId}|${t}`);
    return `${trTarih(t)} ${g?.giris || g?.cikis ? "çalışma" : g?.kod ? GUN_KODLARI[g.kod] ?? g.kod : "kayıt yok"}`;
  };

  const kilitli = new Set((await q.query<{ a: string }>(
    `SELECT DISTINCT s.firma_id || '-' || d.yil || '-' || d.ay AS a FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE d.durum = 'KİLİTLİ' AND ($1::bigint[] IS NULL OR s.firma_id = ANY($1))`, [firmalar])).rows.map((r) => r.a));
  const ret = new Set((await q.query<PuantajIzinSecimi>(
    `SELECT kisi_id::int AS "kisiId", tur, to_char(baslangic, 'YYYY-MM-DD') AS baslangic, to_char(bitis, 'YYYY-MM-DD') AS bitis FROM puantaj_izin_ret`)).rows.map(anahtar));

  // İzne aktarılmamış SGK raporu varsa tarihler ondan alınır (yatış varsa yatıştan; sgk-rapor.ts izinAraligi)
  const sgkRaporlari = (await q.query<{ personel_id: number; baslangic: string; bitis: string }>(
    `SELECT p.id AS personel_id, to_char(coalesce(r.hastane_yatis, r.ayakta_baslama), 'YYYY-MM-DD') AS baslangic, to_char(r.ayakta_bitis, 'YYYY-MM-DD') AS bitis
       FROM sgk_rapor r JOIN personel p ON p.tc_kimlik_no = r.tc_kimlik_no
      WHERE r.izin_id IS NULL AND r.ayakta_bitis IS NOT NULL AND coalesce(r.hastane_yatis, r.ayakta_baslama) IS NOT NULL AND p.id = ANY($1)`,
    [[...gruplar.values()].flatMap((x) => (x.kod === "R" && x.kisi.personel_id !== null ? [Number(x.kisi.personel_id)] : []))])).rows;

  const liste: PuantajIzinOnerisi[] = [];
  for (const { kisi, kod, gunler: izinli } of gruplar.values()) {
    const tur = IZIN_KODU_TURU[kod];
    const kisiId = Number(kisi.id), mevcut = kayitli(kisi);
    // Aradaki güne başka izin kaydı değiyorsa dönem orada kesilir; tek günlük başka tür kayıt dönemin içinde kalabilir
    const ayir = (t: string) => mevcut.some((i) => i.baslangic <= t && i.bitis >= t && (i.tur === tur || i.baslangic !== i.bitis));
    for (const d of izinDonemleri(izinli, (t) => gunler.get(`${kisiId}|${t}`), ayir, KOD_KURALI[kod])) {
      const o: PuantajIzinOnerisi = {
        firmaId: Number(kisi.firma_id), firmaKod: kisi.firma_kod, kisiId, personelId: kisi.personel_id === null ? null : Number(kisi.personel_id), sicil: kisi.sicil, ad: kisi.ad, lokasyon: kisi.lokasyon,
        kod, tur, baslangic: d.baslangic, bitis: d.bitis, isbasi: null, gun: d.gun, durum: "YENİ", neden: null, arada: d.aradaki.map((t) => gunMetni(kisiId, t)).join(", ") || null, uyari: null,
      };
      const sure = resmiSure(kod, d.baslangic);
      if (sure !== null && d.gun > sure) o.uyari = `Yasal süre ${sure} gün, puantajda ${d.gun} gün yazıyor`;
      const sgkRaporu = kod === "R" && sgkRaporlari.some((r) => Number(r.personel_id) === o.personelId && kesisir(r, d));
      const cakisan = mevcut.find((i) => kesisir(i, d) && !birlikteOlur(i, { ...d, tur, puantajdan: true }));
      const kilit = etkilenenAylar("personel_izni", null, { ...d }).find(([y, a]) => kilitli.has(`${o.firmaId}-${y}-${a}`));
      if (ret.has(anahtar(o))) o.durum = "YOK SAYILDI";
      else if (o.personelId === null) [o.durum, o.neden] = ["EŞLEŞMEMİŞ", "Puantajdaki kişi personel kartıyla eşleşmemiş"];
      else if (cakisan) [o.durum, o.neden] = ["ÇAKIŞMA", `Bu günlerde ${TUR_ADI[cakisan.tur] ?? cakisan.tur} kayıtlı (${trTarih(cakisan.baslangic)} – ${trTarih(cakisan.bitis)})`];
      else if (sgkRaporu) [o.durum, o.neden] = ["ÇAKIŞMA", "Bu günler için SGK raporu var; SGK Raporlu Günler ekranından aktarın"];
      else if (kilit) [o.durum, o.neden] = ["KİLİTLİ", `${String(kilit[1]).padStart(2, "0")}.${kilit[0]} bordrosu kilitli; önce kilidi açın`];
      liste.push(o);
    }
  }
  // İşbaşı: bitişten sonra basımı olan ilk gün
  const isbasi = (await q.query<{ no: number; t: string | null }>(
    `SELECT a.no::int AS no, to_char(least(
        (SELECT b.tarih FROM pdks_basim b WHERE b.kisi_id = a.kisi_id AND b.tarih > a.bitis AND (b.giris IS NOT NULL OR b.cikis IS NOT NULL) AND (b.kod IS NULL OR b.kod NOT IN (${KODLAR})) AND ${GECERLI} ORDER BY b.tarih LIMIT 1),
        (SELECT d.tarih FROM pdks_duzeltme d WHERE d.kisi_id = a.kisi_id AND d.tarih > a.bitis AND (d.giris IS NOT NULL OR d.cikis IS NOT NULL) AND (d.kod IS NULL OR d.kod NOT IN (${KODLAR})) ORDER BY d.tarih LIMIT 1)), 'YYYY-MM-DD') AS t
       FROM unnest($1::bigint[], $2::date[]) WITH ORDINALITY AS a(kisi_id, bitis, no)`, [liste.map((o) => o.kisiId), liste.map((o) => o.bitis)])).rows;
  for (const r of isbasi) liste[Number(r.no) - 1]!.isbasi = r.t;
  return liste.sort((a, b) => b.baslangic.localeCompare(a.baslangic) || a.ad.localeCompare(b.ad, "tr"));
}

export const puantajIzinKanallari = {
  async oneriler(c: Ctx, a: unknown[]): Promise<PuantajIzinOnerisi[]> {
    const [firmaId] = dogrula(z.tuple([idT.nullable()]), a);
    if (firmaId !== null && !firmaErisimi(c.kimlik!, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    return bul(c.db, firmaId !== null ? [firmaId] : firmaSuzgeci(c.kimlik!));
  },

  /** Seçilen dönemler puantajdan yeniden bulunur; artık aynı olmayan (puantajı değişmiş) dönem yazılmaz, nedeniyle döner. */
  async karar(c: Ctx, a: unknown[]): Promise<PuantajIzinSonucu> {
    const [secilenler, karar] = dogrula(z.tuple([z.array(secimT).max(20_000), z.enum(["ONAY", "RET"]).nullable()]), a);
    const k = c.kimlik!;
    if (!secilenler.length) return { islenen: 0, atlanan: [] };
    const firmalar = (await c.db.query<{ firma_id: number }>("SELECT DISTINCT firma_id FROM pdks_kisi WHERE id = ANY($1)", [[...new Set(secilenler.map((s) => s.kisiId))]])).rows.map((r) => Number(r.firma_id));
    for (const f of firmalar) if (!firmaErisimi(k, f)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: f });
    return islem(c.db, async (q) => {
      const guncel = new Map((await bul(q, firmalar)).map((o) => [anahtar(o), o]));
      const atlanan: PuantajIzinSonucu["atlanan"] = [];
      const islenecek: PuantajIzinOnerisi[] = [];
      for (const s of new Map(secilenler.map((x) => [anahtar(x), x])).values()) {
        const o = guncel.get(anahtar(s));
        if (!o) atlanan.push({ ad: `${trTarih(s.baslangic)} – ${trTarih(s.bitis)}`, neden: "Puantaj ya da izin kaydı değişmiş; listeyi yenileyin" });
        else if (karar === "ONAY" && o.durum !== "YENİ") atlanan.push({ ad: o.ad, neden: o.neden ?? "Yok sayılmış" });
        else islenecek.push(o);
      }
      if (karar !== "ONAY") {
        for (const o of islenecek) {
          const p = [o.kisiId, o.tur, o.baslangic, o.bitis];
          if (karar === null) await q.query("DELETE FROM puantaj_izin_ret WHERE kisi_id = $1 AND tur = $2 AND baslangic = $3::date AND bitis = $4::date", p);
          else await q.query("INSERT INTO puantaj_izin_ret (kisi_id, tur, baslangic, bitis, kullanici) VALUES ($1,$2,$3::date,$4::date,$5) ON CONFLICT DO NOTHING", [...p, k.kullaniciAdi]);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "puantaj_izin_ret", kayitId: o.kisiId, islem: karar === null ? "SİL" : "EKLE", yeni: { tur: o.tur, baslangic: o.baslangic, bitis: o.bitis }, ip: c.ip });
        }
        return { islenen: islenecek.length, atlanan };
      }
      await donemKilitleri(q, k.kullaniciId, islenecek);
      let islenen = 0;
      for (const o of islenecek.sort((x, y) => x.baslangic.localeCompare(y.baslangic))) {
        const kayit: Record<string, string | number | boolean | null> = {
          personel_id: o.personelId, tur: o.tur, baslangic: o.baslangic, bitis: o.bitis, gun: o.gun, isbasi: o.isbasi, puantajdan: true,
          aciklama: `Puantajdan${o.tur === "MAZERET" ? ` (${GUN_KODLARI[o.kod]})` : ""}${o.arada ? `. Arada: ${o.arada}` : ""}`,
        };
        try { await izinAvansKontrol(q, "personel_izni", null, kayit); } catch (e) {
          if (!(e instanceof HttpHatasi)) throw e;
          atlanan.push({ ad: o.ad, neden: e.message });
          continue;
        }
        const adlar = Object.keys(kayit);
        const id = Number((await q.query<{ id: number }>(`INSERT INTO personel_izni (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, Object.values(kayit))).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel_izni", kayitId: id, islem: "EKLE", olay: "PUANTAJDAN_IZIN", yeni: kayit, ip: c.ip });
        islenen++;
      }
      return { islenen, atlanan };
    });
  },
};

/** İzin yazımı bordro ayını değiştirir: dokunulan her firma-ay için dönem düzenleme kilidi (istemci listeyi alıp çağrıyı yineler). */
async function donemKilitleri(q: Istemci, kullaniciId: number, l: PuantajIzinOnerisi[]): Promise<void> {
  const aylar = new Map<string, { firmaId: number; yil: number; ay: number }>();
  for (const o of l) for (const [yil, ay] of etkilenenAylar("personel_izni", null, { baslangic: o.baslangic, bitis: o.bitis })) aylar.set(`${o.firmaId}-${yil}-${ay}`, { firmaId: o.firmaId, yil, ay });
  const benim = new Set((await q.query<{ a: string }>("SELECT firma_id || '-' || yil || '-' || ay AS a FROM donem_kilidi WHERE kullanici_id = $1 AND bitis > now()", [kullaniciId])).rows.map((r) => r.a));
  const kilitler = [...aylar].filter(([a]) => !benim.has(a)).map(([, d]) => d);
  if (kilitler.length) {
    const etiket = [...new Set(kilitler.map((d) => `${String(d.ay).padStart(2, "0")}.${d.yil}`))];
    throw new HttpHatasi(423, "donem-kilidi-yok", `Önce şu aylar için dönem düzenleme kilidini alın: ${etiket.join(", ")}`, { firmaId: kilitler[0]!.firmaId, aylar: etiket, kilitler });
  }
}

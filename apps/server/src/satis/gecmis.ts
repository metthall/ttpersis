/**
 * Satış geçmişi (PG göçü 0033, ürün kırılımı 0035): aylık satış dökümü ve kişisel kota dosyaları; ay ay saklanır, performans ekranı ve Database sorguları buradan okur.
 *  - Yükleme BEKLİYOR yazılır; onaylanınca aynı ay ve türün eski dosyası silinir. Aynı dosya iki kez yüklenirse kayıt çoğalmaz.
 *  - Primler ekranında alınan aylık dosya ayın geçmişine kendiliğinden (onaylı) yazılır: `gecmiseYaz(..., "ONAYLI")`.
 *  - Kişi anahtarı sicildir; personel kartı sicille okuma anında bulunur, sonradan eklenen kart kendiliğinden bağlanır.
 */
import { kisiselYuzde } from "@bordro/motor";
import type { Istemci } from "@bordro/db-pg";
import { sade } from "@bordro/db/ice-alanlar";
import type { PrimGecmisAyi, SatisDosyasi, SatisDosyaTuru, SatisGunUrunu, SatisUrunGrubu, SatisUrunOzeti, SatisKisiAyi, SatisKisisi, SatisMagazasi, SatisPerformansi } from "@bordro/db/tipler";
import type { Yapan } from "../bordro/modul-onerisi.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";

type Q = Pick<Istemci, "query">;
type Durum = "BEKLİYOR" | "ONAYLI";
/** [gün ("" = tarihsiz), sicil, ad, mağaza, ürün, belge, satış, iade, net] */
export type GunlukSatis = [string, string, string, string, number, number, number, number, number];
/** [gün, sicil, ad, mağaza, grup, cinsiyet, ürün kodu, ürün adı, adet, satış, iade, net] */
export type UrunSatisi = [string, string, string, string, string, string, string, string, number, number, number, number];
export interface GecmisDosyasi {
  gunluk?: GunlukSatis[]; urunler?: UrunSatisi[]; satisOzeti?: { satir: number; okunamayan: number; aylar: Record<string, number> };
  kotalar?: Array<{ donem?: string; sicil: string; ad: string; magaza: string; gorev?: string; kotaKurus: number }>;
  magazaKotalari?: Array<{ ad: string; adlar: string[]; kotaKurus: number }>;
  /** Mağazanın satış belgesi ve satılan ürün sayısı (çorap, poşet, sarf ve iadeler hariç); `donem` "YYYY-MM" ya da "". */
  satisBelgeleri?: Array<{ magaza: string; faturaAdedi: number; urunAdedi: number; donem: string }>;
}
const n = (v: unknown): number => Number(v);
const donemMetni = (yil: number, ay: number) => `${yil}-${String(ay).padStart(2, "0")}`;
const sira = (donem: string) => n(donem.slice(0, 4)) * 12 + n(donem.slice(5)) - 1;
const kisiAnahtari = (sicil: string, ad: string) => sicil || `ad:${sade(ad)}`;
const AY_ADLARI = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];

/** Dosya adındaki ay ("Kasım 2025", "2025-11", "11.2025"); yoksa null. */
export function addanDonem(dosyaAdi: string): string | null {
  const s = sade(dosyaAdi.replace(/\.[a-z]+$/i, "")), yil = /(?:^| )(20\d\d)(?: |$)/.exec(s)?.[1];
  if (!yil) return null;
  const ad = AY_ADLARI.findIndex((a) => s.split(" ").includes(a)), ay = ad >= 0 ? ad + 1 : n(/(?:^| )(0?[1-9]|1[0-2])(?: |$)/.exec(s.replace(yil, " ").replace(/ +/g, " "))?.[1] ?? 0);
  return ay ? donemMetni(n(yil), ay) : null;
}

/** Mağaza adları dosyadan dosyaya değişir: bilinen yazılış → kayıt. Aynı mağaza olduğu dosyadan öğrenilen iki kayıt birleştirilir. */
class Magazalar {
  private readonly ada = new Map<string, number>();
  private readonly yazilis = new Set<string>();
  private readonly asil = new Map<number, number>();
  private primAdlari: Map<string, string[]> | null = null;
  constructor(private readonly q: Istemci) {}
  static async ac(q: Istemci): Promise<Magazalar> {
    const m = new Magazalar(q);
    for (const r of (await q.query<{ id: number; birlesen_id: number | null }>("SELECT id, birlesen_id FROM satis_magaza")).rows) m.asil.set(n(r.id), n(r.birlesen_id ?? r.id));
    for (const r of (await q.query<{ ad: string; magaza_id: number }>("SELECT ad, magaza_id FROM satis_magaza_adi")).rows) { m.yazilis.add(r.ad); m.ada.set(sade(r.ad), m.asil.get(n(r.magaza_id))!); }
    return m;
  }
  /** Primler ekranından bilinen diğer yazılışlar. */
  private async bilinen(ad: string): Promise<string[]> {
    if (!this.primAdlari) {
      this.primAdlari = new Map();
      for (const r of (await this.q.query<{ ad: string; adlar: string[] }>("SELECT ad, adlar FROM prim_magaza ORDER BY calisma_id")).rows) { const l = [r.ad, ...r.adlar]; for (const a of l) if (sade(a)) this.primAdlari.set(sade(a), l); }
    }
    return this.primAdlari.get(sade(ad)) ?? [];
  }
  async al(ad: string, adlar: string[] = []): Promise<number> {
    if (!adlar.length && this.yazilis.has(ad)) return this.ada.get(sade(ad))!;
    const hepsi = [...new Set([ad, ...adlar, ...(this.ada.has(sade(ad)) ? [] : await this.bilinen(ad))])].filter((a) => sade(a));
    const idler = [...new Set(hepsi.map((a) => this.ada.get(sade(a))).filter((x): x is number => x !== undefined))];
    const id = idler[0] ?? n((await this.q.query<{ id: number }>("INSERT INTO satis_magaza (ad) VALUES ($1) RETURNING id", [ad])).rows[0]!.id);
    if (idler.length > 1) { await magazaBirlestir(this.q, idler.slice(1), id); for (const [a, i] of this.ada) if (idler.includes(i)) this.ada.set(a, id); }
    for (const a of hepsi) {
      this.ada.set(sade(a), id);
      if (!this.yazilis.has(a)) { await this.q.query("INSERT INTO satis_magaza_adi (ad, magaza_id) VALUES ($1,$2)", [a, id]); this.yazilis.add(a); }
    }
    return id;
  }
}
async function magazaBirlestir(q: Istemci, idler: number[], asil: number): Promise<void> {
  await q.query("UPDATE satis_magaza SET birlesen_id = $2 WHERE id = ANY($1) OR birlesen_id = ANY($1)", [idler, asil]);
}

/** `unnest` ile toplu ekler; milyonluk dosyada tek sorgu çok büyümesin diye parça parça. `catisma`: "ON CONFLICT ..." (geçmişte aynı ayın ikinci kitabı toplanır). */
async function topluEkle(q: Istemci, tablo: string, sutunlar: Array<[string, string]>, l: unknown[][], catisma = ""): Promise<void> {
  for (let i = 0; i < l.length; i += 50_000) {
    const p = l.slice(i, i + 50_000);
    await q.query(`INSERT INTO ${tablo} (${sutunlar.map(([a]) => a).join(", ")}) SELECT * FROM unnest(${sutunlar.map(([, t], k) => `$${k + 1}::${t}[]`).join(", ")}) ${catisma}`, sutunlar.map((_, k) => p.map((x) => x[k])));
  }
}
/** Çakışan satırın sayı sütunları toplanır (aynı kişi-gün-mağaza iki kitaba bölünmüşse). */
const topla = (tablo: string, anahtar: string, sutunlar: string[]) => `ON CONFLICT (${anahtar}) DO UPDATE SET ${sutunlar.map((c) => `${c} = ${tablo}.${c} + EXCLUDED.${c}`).join(", ")}`;

/** Dosyanın aylık özeti (0062): ayrıntı tablolarından SQL'de toplanır; aylık raporlar milyonlarca satırı değil bunu okur. Dosya silinince birlikte silinir. */
async function ozetYaz(q: Istemci, dosyaId: number): Promise<void> {
  await q.query("DELETE FROM satis_ay_kisi WHERE dosya_id = $1", [dosyaId]);
  await q.query("DELETE FROM satis_ay_urun_grubu WHERE dosya_id = $1", [dosyaId]);
  await q.query(
    `INSERT INTO satis_ay_kisi (dosya_id, kisi, sicil, ad, magaza_id, urun_adedi, belge_adedi, satis_kurus, iade_kurus, net_kurus)
     SELECT dosya_id, kisi, MAX(sicil), MAX(ad), magaza_id, SUM(urun_adedi), SUM(belge_adedi), SUM(satis_kurus), SUM(iade_kurus), SUM(net_kurus) FROM satis_gunluk WHERE dosya_id = $1 GROUP BY dosya_id, kisi, magaza_id`, [dosyaId]);
  await q.query(
    `INSERT INTO satis_ay_urun_grubu (dosya_id, grup, cinsiyet, adet, satis_kurus, iade_kurus, net_kurus)
     SELECT x.dosya_id, u.grup, u.cinsiyet, SUM(x.adet), SUM(x.satis_kurus), SUM(x.iade_kurus), SUM(x.net_kurus) FROM satis_gunluk_urun x JOIN satis_urun u ON u.id = x.urun_id WHERE x.dosya_id = $1 GROUP BY x.dosya_id, u.grup, u.cinsiyet`, [dosyaId]);
}

/** Mağaza kotaları asıl mağazada; birleştirilen iki yazılışın aynı kotası bir kez sayılır. */
const MAGAZA_KOTASI = "(SELECT DISTINCT k.dosya_id, COALESCE(a.birlesen_id, a.id) AS magaza_id, k.kota_kurus FROM satis_magaza_kota k JOIN satis_magaza a ON a.id = k.magaza_id)";
const urunAnahtari = (...a: string[]) => a.join("\u0001");
/** Dosyadaki ürünlerin kayıtları; ilk kez görülen eklenir. */
async function urunKimlikleri(q: Istemci, l: UrunSatisi[]): Promise<Map<string, number>> {
  const tek = [...new Map(l.map((u) => [urunAnahtari(u[4], u[5], u[6], u[7]), [u[4], u[5], u[6], u[7]]])).values()];
  if (!tek.length) return new Map();
  const s = [0, 1, 2, 3].map((i) => tek.map((u) => u[i]!)), kaynak = "unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS k(grup, cinsiyet, kod, ad)";
  await q.query(`INSERT INTO satis_urun (grup, cinsiyet, kod, ad) SELECT * FROM ${kaynak} ON CONFLICT DO NOTHING`, s);
  return new Map((await q.query<{ id: number; grup: string; cinsiyet: string; kod: string; ad: string }>(`SELECT u.* FROM satis_urun u JOIN ${kaynak} USING (grup, cinsiyet, kod, ad)`, s)).rows.map((r) => [urunAnahtari(r.grup, r.cinsiyet, r.kod, r.ad), n(r.id)]));
}

/** Dosyadaki ayları yazar; yazılan küme kimlikleri döner. `donem`: ayı dosyadan anlaşılmayan kotalar için. */
export interface GecmisSecenegi {
  /** Geçmiş yüklemesi: dosyadaki HER ay ayrı ay sayılır (otomatik kuralda %10'dan az payı olan aylar en kalabalık aya katılır) ve bekleyen ayın başka kitaptan gelen parçasına eklenir. `izi`: kitabın içerik özeti. */
  gecmis?: { izi: string };
}
export async function gecmiseYaz(q: Istemci, d: GecmisDosyasi, dosyaAdi: string, donem: string | null, durum: Durum, y: Yapan, sec: GecmisSecenegi = {}): Promise<number[]> {
  await q.query("SELECT pg_advisory_xact_lock(hashtext('satis_gecmisi'))");
  const magazalar = await Magazalar.ac(q), idler: number[] = [];
  const kume = async (don: string, tur: SatisDosyaTuru, satir: number, uyari: string[]): Promise<number> => {
    const [yil, ay] = [n(don.slice(0, 4)), n(don.slice(5))];
    // Onaylı yazılan ayın bekleyeni de eskimiştir
    await q.query("DELETE FROM satis_dosya WHERE yil = $1 AND ay = $2 AND tur = $3 AND (durum = 'BEKLİYOR' OR $4 = 'ONAYLI')", [yil, ay, tur, durum]);
    const id = n((await q.query<{ id: number }>("INSERT INTO satis_dosya (yil, ay, tur, durum, dosya_adi, satir, uyari, kaydeden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [yil, ay, tur, durum, dosyaAdi, satir, uyari.join(". "), y.kullanici])).rows[0]!.id);
    idler.push(id);
    return id;
  };
  // Dosyanın satış ayları: payı %10'u bulan aylar ayrı ay, tek tük kalan satırlar en kalabalık aya sayılır
  const aylar = Object.entries(d.satisOzeti?.aylar ?? {}).sort((a, b) => b[1] - a[1]), toplamSatir = aylar.reduce((t, [, k]) => t + k, 0);
  const izi = sec.gecmis?.izi, asilAylar = aylar.filter(([, k], i) => izi || !i || k >= toplamSatir * 0.1).map(([a]) => a), anaAy = asilAylar[0] ?? donem;
  // Mağaza listesi önce: aynı mağazanın diğer yazılışları buradan öğrenilir
  for (const m of d.magazaKotalari ?? []) await magazalar.al(m.ad, m.adlar);

  if (d.gunluk?.length) {
    if (!anaAy) throw new HttpHatasi(422, "ay-gerekli", "Satışların tarihi okunamadı; dosyanın ayını seçin");
    const ayda = new Map<string, Map<string, unknown[]>>(asilAylar.length ? asilAylar.map((a) => [a, new Map()]) : [[anaAy, new Map()]]);
    const yer = (gun: string) => { const kendi = gun.slice(0, 7), don = ayda.has(kendi) ? kendi : anaAy; return { kendi, don, tarih: gun || `${don}-01` }; };
    const urunId = await urunKimlikleri(q, d.urunler ?? []), urunde = new Map<string, Map<string, unknown[]>>();
    for (const [gun, sicil, ad, mag, grup, cins, kod, uad, adet, satis, iade, net] of d.urunler ?? []) {
      const { don, tarih } = yer(gun), mid = await magazalar.al(mag), kisi = kisiAnahtari(sicil, ad), u = urunId.get(urunAnahtari(grup, cins, kod, uad))!;
      if (!urunde.has(don)) urunde.set(don, new Map());
      const m = urunde.get(don)!, a = `${tarih}|${kisi}|${mid}|${u}`, e = m.get(a);
      if (e) [adet, satis, iade, net].forEach((v, i) => { e[i + 4] = n(e[i + 4]) + v; });
      else m.set(a, [kisi, tarih, mid, u, adet, satis, iade, net]);
    }
    let disi = 0, tarihsiz = 0;
    for (const [gun, sicil, ad, mag, urun, belge, satis, iade, net] of d.gunluk) {
      const { kendi, don, tarih } = yer(gun), mid = await magazalar.al(mag), kisi = kisiAnahtari(sicil, ad);
      if (!gun) tarihsiz++; else if (don !== kendi) disi++;
      const m = ayda.get(don)!, a = `${tarih}|${kisi}|${mid}`, e = m.get(a);
      if (e) [urun, belge, satis, iade, net].forEach((v, i) => { e[i + 5] = n(e[i + 5]) + v; });
      else m.set(a, [tarih, kisi, sicil, ad, mid, urun, belge, satis, iade, net]);
    }
    const atlanan: string[] = [];
    for (const [don, m] of ayda) {
      const u: string[] = [];
      if (don === anaAy) {
        if (disi) u.push(`Tarihi ayın dışında kalan ${disi} kayıt bu aya sayıldı`);
        if (tarihsiz) u.push(`Tarihi okunamayan ${tarihsiz} kayıt ayın ilk gününe yazıldı`);
        if (d.satisOzeti?.okunamayan) u.push(`${d.satisOzeti.okunamayan} satırın tutarı ya da mağazası okunamadı, alınmadı`);
      }
      const satir = d.satisOzeti?.aylar[don] ?? m.size;
      // Geçmiş yüklemesi: ayın bekleyen kümesi varsa başka kitaptan gelen parçadır, ona eklenir (aynı kitap ikinci kez eklenmez)
      let id: number, ekle = false;
      // Aynı kitap bu aya zaten eklenmişse (bekliyor ya da onaylı) bir daha sayılmaz
      if (izi && (await q.query("SELECT 1 FROM satis_dosya_parca p JOIN satis_dosya d ON d.id = p.dosya_id WHERE d.yil = $1 AND d.ay = $2 AND d.tur = 'satis' AND p.izi = $3", [n(don.slice(0, 4)), n(don.slice(5)), izi])).rowCount) { atlanan.push(don); continue; }
      const bekleyen = izi ? (await q.query<{ id: number }>("SELECT id FROM satis_dosya WHERE yil = $1 AND ay = $2 AND tur = 'satis' AND durum = 'BEKLİYOR'", [n(don.slice(0, 4)), n(don.slice(5))])).rows[0] : undefined;
      if (bekleyen) {
        id = n(bekleyen.id); ekle = true; idler.push(id);
        await q.query("UPDATE satis_dosya SET satir = satir + $2, dosya_adi = left(dosya_adi || ' + ' || $3, 300) WHERE id = $1", [id, satir, dosyaAdi]);
      } else {
        if (izi) {
          const onayli = (await q.query<{ dosya_adi: string }>("SELECT dosya_adi FROM satis_dosya WHERE yil = $1 AND ay = $2 AND tur = 'satis' AND durum = 'ONAYLI'", [n(don.slice(0, 4)), n(don.slice(5))])).rows[0];
          if (onayli) u.push(`Bu ay zaten onaylı (${onayli.dosya_adi}); onaylanırsa onun YERİNE geçer. Ay birden çok kitaba bölünmüşse hepsini yükleyip öyle onaylayın`);
        }
        id = await kume(don, "satis", satir, u);
      }
      if (izi) await q.query("INSERT INTO satis_dosya_parca (dosya_id, izi, dosya_adi, satir) VALUES ($1,$2,$3,$4)", [id, izi, dosyaAdi, satir]);
      await topluEkle(q, "satis_gunluk", [["dosya_id", "bigint"], ["tarih", "date"], ["kisi", "text"], ["sicil", "text"], ["ad", "text"], ["magaza_id", "bigint"], ["urun_adedi", "bigint"], ["belge_adedi", "int"], ["satis_kurus", "bigint"], ["iade_kurus", "bigint"], ["net_kurus", "bigint"]], [...m.values()].map((x) => [id, ...x]),
        ekle ? topla("satis_gunluk", "dosya_id, tarih, kisi, magaza_id", ["urun_adedi", "belge_adedi", "satis_kurus", "iade_kurus", "net_kurus"]) : "");
      await topluEkle(q, "satis_gunluk_urun", [["dosya_id", "bigint"], ["kisi", "text"], ["tarih", "date"], ["magaza_id", "bigint"], ["urun_id", "bigint"], ["adet", "bigint"], ["satis_kurus", "bigint"], ["iade_kurus", "bigint"], ["net_kurus", "bigint"]], [...(urunde.get(don)?.values() ?? [])].map((x) => [id, ...x]),
        ekle ? topla("satis_gunluk_urun", "dosya_id, kisi, tarih, magaza_id, urun_id", ["adet", "satis_kurus", "iade_kurus", "net_kurus"]) : "");
      const belge = new Map<number, [number, number]>();
      for (const b of d.satisBelgeleri ?? []) {
        if (yer(b.donem ? `${b.donem}-01` : "").don !== don) continue;
        const mid = await magazalar.al(b.magaza), t = belge.get(mid) ?? [0, 0];
        belge.set(mid, [t[0] + b.faturaAdedi, t[1] + b.urunAdedi]);
      }
      await ozetYaz(q, id);
      await topluEkle(q, "satis_magaza_belge", [["dosya_id", "bigint"], ["magaza_id", "bigint"], ["fatura_adedi", "int"], ["urun_adedi", "int"]], [...belge].map(([m, t]) => [id, m, ...t]),
        ekle ? topla("satis_magaza_belge", "dosya_id, magaza_id", ["fatura_adedi", "urun_adedi"]) : "");
    }
    if (atlanan.length && atlanan.length === ayda.size && !idler.length && !d.kotalar?.length && !d.magazaKotalari?.length) throw new HttpHatasi(409, "zaten-yuklu", `Bu dosya ${atlanan.join(", ")} aylarına daha önce eklenmiş; tekrar eklenmedi`);
  }
  if (d.kotalar?.length) {
    const ayda = new Map<string, { satir: number; l: Map<string, unknown[]> }>();
    let aysiz = 0;
    const satirAyi = d.kotalar.some((k) => k.donem);
    for (const k of d.kotalar) {
      const don = satirAyi ? k.donem : (donem ?? anaAy);
      if (!don) { if (!satirAyi) throw new HttpHatasi(422, "ay-gerekli", "Kotaların hangi aya ait olduğu dosyadan anlaşılmadı; ayı seçin"); aysiz++; continue; }
      const g = ayda.get(don) ?? { satir: 0, l: new Map() }, mid = await magazalar.al(k.magaza || "Mağazası yazılmamış"), kisi = kisiAnahtari(k.sicil, k.ad), a = `${kisi}|${mid}`, e = g.l.get(a);
      if (e) e[5] = n(e[5]) + k.kotaKurus; else g.l.set(a, [kisi, k.sicil, k.ad, k.gorev ?? "", mid, k.kotaKurus]);
      g.satir++; ayda.set(don, g);
    }
    for (const [don, g] of ayda) {
      const id = await kume(don, "kota", g.satir, aysiz ? [`Dosyada ayı okunamayan ${aysiz} kota satırı alınmadı`] : []);
      await topluEkle(q, "satis_kota", [["dosya_id", "bigint"], ["kisi", "text"], ["sicil", "text"], ["ad", "text"], ["gorev", "text"], ["magaza_id", "bigint"], ["kota_kurus", "bigint"]], [...g.l.values()].map((x) => [id, ...x]));
    }
  }
  const mk = (d.magazaKotalari ?? []).filter((m) => m.kotaKurus > 0), mkAyi = donem ?? anaAy;
  if (mk.length && !mkAyi && !idler.length) throw new HttpHatasi(422, "ay-gerekli", "Mağaza kotalarının hangi aya ait olduğu dosyadan anlaşılmadı; ayı seçin");
  if (mk.length && mkAyi) {
    // Aynı mağazanın aynı kotalı ikinci satırı tekrardır; farklı kotalı satırlar (tek mağaza sayılan iki yer) toplanır
    const kotalari = new Map<number, Set<number>>(), tekrar: string[] = [];
    for (const m of mk) { const i = await magazalar.al(m.ad), k = kotalari.get(i) ?? new Set(); if (k.has(m.kotaKurus)) tekrar.push(m.ad); kotalari.set(i, k.add(m.kotaKurus)); }
    const l = [...kotalari].map(([i, k]) => [i, [...k].reduce((t, x) => t + x, 0)]);
    const id = await kume(mkAyi, "magaza", mk.length, tekrar.length ? [`Aynı mağazanın tekrar eden kotası bir kez sayıldı: ${tekrar.slice(0, 10).join(", ")}`] : []);
    await topluEkle(q, "satis_magaza_kota", [["dosya_id", "bigint"], ["magaza_id", "bigint"], ["kota_kurus", "bigint"]], l.map((x) => [id, ...x]));
  }
  if (!idler.length) throw new HttpHatasi(422, "bos-dosya", "Dosyada satış ya da kişisel kota satırı bulunamadı");
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "satis_dosya", kayitId: idler[0]!, olay: durum === "ONAYLI" ? "SATIS_GECMISI_YAZILDI" : "SATIS_GECMISI_YUKLENDI", yeni: { dosyaAdi, idler }, ip: y.ip });
  return idler;
}

export async function dosyalar(q: Q, idler?: number[]): Promise<SatisDosyasi[]> {
  const r = (await q.query<{ id: number; yil: number; ay: number; tur: SatisDosyaTuru; durum: Durum; dosya_adi: string; satir: number; uyari: string; kaydeden: string; zaman: Date; kisi: number; magaza: number; toplam: string | null }>(
    `SELECT d.*, t.kisi, t.magaza, t.toplam FROM satis_dosya d CROSS JOIN LATERAL (
       SELECT COUNT(DISTINCT kisi)::int AS kisi, COUNT(DISTINCT magaza_id)::int AS magaza, SUM(net_kurus)::bigint AS toplam FROM satis_ay_kisi WHERE d.tur = 'satis' AND dosya_id = d.id
       UNION ALL SELECT COUNT(DISTINCT kisi)::int, COUNT(DISTINCT magaza_id)::int, SUM(kota_kurus)::bigint FROM satis_kota WHERE d.tur = 'kota' AND dosya_id = d.id
       UNION ALL SELECT 0, COUNT(DISTINCT magaza_id)::int, SUM(kota_kurus)::bigint FROM ${MAGAZA_KOTASI} mk WHERE d.tur = 'magaza' AND dosya_id = d.id) t
      WHERE t.magaza > 0 ORDER BY d.yil DESC, d.ay DESC, d.tur DESC`)).rows;
  const onayli = new Map(r.filter((x) => x.durum === "ONAYLI").map((x) => [`${x.yil}|${x.ay}|${x.tur}`, n(x.toplam)]));
  return r.filter((x) => !idler || idler.includes(n(x.id))).map((x) => ({ id: n(x.id), donem: donemMetni(x.yil, x.ay), tur: x.tur, durum: x.durum, dosyaAdi: x.dosya_adi, satir: x.satir, kisi: x.kisi, magaza: x.magaza, toplamKurus: n(x.toplam), oncekiKurus: x.durum === "BEKLİYOR" ? (onayli.get(`${x.yil}|${x.ay}|${x.tur}`) ?? null) : null, uyari: x.uyari, kaydeden: x.kaydeden, zaman: x.zaman.toISOString() }));
}
/** Ayın onaylı satışı, kişisel ve mağaza kotaları; satış yoksa null. Birleştirilmiş mağazalar tek mağazadır. */
export async function gecmistenOku(q: Q, yil: number, ay: number): Promise<{
  satislar: Array<{ sicil: string; ad: string; magaza: string; satisKurus: number; iadeKurus: number; netKurus: number }>; satisMagazalari: Array<{ ad: string; kod: string; adlar: string[]; ciroKurus: number }>;
  satisBelgeleri?: NonNullable<GecmisDosyasi["satisBelgeleri"]>; kotalar?: Array<{ sicil: string; ad: string; magaza: string; kotaKurus: number }>; magazaKotalari?: Array<{ kod: string; ad: string; adlar: string[]; belgeOrt: null; kotaKurus: number }>;
} | null> {
  const dosya = new Map((await q.query<{ id: number; tur: SatisDosyaTuru }>("SELECT id, tur FROM satis_dosya WHERE yil = $1 AND ay = $2 AND durum = 'ONAYLI'", [yil, ay])).rows.map((r) => [r.tur, n(r.id)]));
  const satis = dosya.get("satis"), kota = dosya.get("kota"), mag = dosya.get("magaza");
  if (!satis) return null;
  const asil = "JOIN satis_magaza a ON a.id = x.magaza_id JOIN satis_magaza m ON m.id = COALESCE(a.birlesen_id, a.id)";
  const adlar = new Map<string, string[]>();
  for (const r of (await q.query<{ ad: string; diger: string }>("SELECT m.ad, d.ad AS diger FROM satis_magaza_adi d JOIN satis_magaza a ON a.id = d.magaza_id JOIN satis_magaza m ON m.id = COALESCE(a.birlesen_id, a.id) WHERE d.ad <> m.ad ORDER BY d.ad")).rows) adlar.set(r.ad, [...(adlar.get(r.ad) ?? []), r.diger]);
  const satislar = (await q.query<{ sicil: string; ad: string; magaza: string; s: string; i: string; k: string }>(
    `SELECT MAX(x.sicil) AS sicil, MAX(x.ad) AS ad, m.ad AS magaza, SUM(x.satis_kurus)::bigint AS s, SUM(x.iade_kurus)::bigint AS i, SUM(x.net_kurus)::bigint AS k FROM satis_gunluk x ${asil} WHERE x.dosya_id = $1 GROUP BY x.kisi, m.id, m.ad ORDER BY m.ad, x.kisi`, [satis])).rows
    .map((r) => ({ sicil: r.sicil, ad: r.ad, magaza: r.magaza, satisKurus: n(r.s), iadeKurus: n(r.i), netKurus: n(r.k) }));
  const ciro = new Map<string, number>();
  for (const s of satislar) ciro.set(s.magaza, (ciro.get(s.magaza) ?? 0) + s.netKurus);
  const satisBelgeleri = (await q.query<{ magaza: string; f: number; u: number }>(`SELECT m.ad AS magaza, SUM(x.fatura_adedi)::int AS f, SUM(x.urun_adedi)::int AS u FROM satis_magaza_belge x ${asil} WHERE x.dosya_id = $1 GROUP BY m.id, m.ad`, [satis])).rows
    .map((r) => ({ magaza: r.magaza, faturaAdedi: r.f, urunAdedi: r.u, donem: "" }));
  const kotalar = kota ? (await q.query<{ sicil: string; ad: string; magaza: string; k: string }>(`SELECT x.sicil, x.ad, m.ad AS magaza, SUM(x.kota_kurus)::bigint AS k FROM satis_kota x ${asil} WHERE x.dosya_id = $1 GROUP BY x.kisi, x.sicil, x.ad, m.id, m.ad ORDER BY m.ad, x.kisi`, [kota])).rows
    .map((r) => ({ sicil: r.sicil, ad: r.ad, magaza: r.magaza, kotaKurus: n(r.k) })) : undefined;
  const magazaKotalari = mag ? (await q.query<{ magaza: string; k: string }>(`SELECT m.ad AS magaza, SUM(x.kota_kurus)::bigint AS k FROM ${MAGAZA_KOTASI} x ${asil} WHERE x.dosya_id = $1 GROUP BY m.id, m.ad`, [mag])).rows
    .map((r) => ({ kod: "", ad: r.magaza, adlar: adlar.get(r.magaza) ?? [], belgeOrt: null, kotaKurus: n(r.k) })) : undefined;
  return { satislar, satisMagazalari: [...ciro].map(([ad, k]) => ({ ad, kod: "", adlar: adlar.get(ad) ?? [], ciroKurus: k })), satisBelgeleri, kotalar, magazaKotalari };
}
/** Kümenin mağaza toplamları: onaydan önce raporla karşılaştırmak için. */
export async function dosyaMagazalari(q: Q, id: number): Promise<Array<{ magaza: string; kisi: number; toplamKurus: number }>> {
  return (await q.query<{ magaza: string; kisi: number; toplam: string }>(
    `SELECT m.ad AS magaza, COUNT(DISTINCT x.kisi)::int AS kisi, SUM(x.k)::bigint AS toplam FROM (
       SELECT magaza_id, kisi, net_kurus AS k FROM satis_gunluk WHERE dosya_id = $1 UNION ALL SELECT magaza_id, kisi, kota_kurus FROM satis_kota WHERE dosya_id = $1 UNION ALL SELECT magaza_id, NULL, kota_kurus FROM ${MAGAZA_KOTASI} mk WHERE dosya_id = $1) x
       JOIN satis_magaza a ON a.id = x.magaza_id JOIN satis_magaza m ON m.id = COALESCE(a.birlesen_id, a.id) GROUP BY m.id, m.ad ORDER BY m.ad`, [id])).rows.map((r) => ({ magaza: r.magaza, kisi: r.kisi, toplamKurus: n(r.toplam) }));
}

export async function onayla(q: Istemci, idler: number[], y: Yapan): Promise<number> {
  await q.query("SELECT pg_advisory_xact_lock(hashtext('satis_gecmisi'))");
  const l = (await q.query<{ id: number; yil: number; ay: number; tur: string }>("SELECT id, yil, ay, tur FROM satis_dosya WHERE id = ANY($1) AND durum = 'BEKLİYOR'", [idler])).rows;
  if (l.length !== new Set(idler).size) throw new HttpHatasi(409, "degismis", "Bekleyen dosyalar değişmiş; ekranı yenileyin");
  const eski = (await q.query("DELETE FROM satis_dosya e USING satis_dosya b WHERE b.id = ANY($1) AND e.durum = 'ONAYLI' AND e.yil = b.yil AND e.ay = b.ay AND e.tur = b.tur RETURNING e.yil, e.ay, e.tur, e.dosya_adi, e.satir", [idler])).rows;
  await q.query("UPDATE satis_dosya SET durum = 'ONAYLI' WHERE id = ANY($1)", [idler]);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "satis_dosya", kayitId: n(l[0]!.id), islem: "GÜNCELLE", olay: "SATIS_GECMISI_ONAYLANDI", eski: { yerineGecilen: eski }, yeni: { onaylanan: l }, ip: y.ip });
  return l.length;
}
export async function sil(q: Istemci, id: number, y: Yapan): Promise<void> {
  const r = (await q.query("DELETE FROM satis_dosya WHERE id = $1 RETURNING yil, ay, tur, durum, dosya_adi, satir", [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı; ekranı yenileyin");
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "satis_dosya", kayitId: id, islem: "SİL", eski: r, ip: y.ip });
}
/** `kaynak` mağazasının bütün satış ve kotaları `hedef`e sayılır (aynı mağazanın iki yazılışı). */
export async function birlestir(q: Istemci, kaynak: number, hedef: number, y: Yapan): Promise<void> {
  await q.query("SELECT pg_advisory_xact_lock(hashtext('satis_gecmisi'))");
  const l = (await q.query<{ id: number; ad: string }>("SELECT id, ad FROM satis_magaza WHERE id = ANY($1) AND birlesen_id IS NULL", [[kaynak, hedef]])).rows;
  if (kaynak === hedef || l.length !== 2) throw new HttpHatasi(422, "gecersiz-girdi", "Birleştirilecek iki ayrı mağaza seçin");
  await magazaBirlestir(q, [kaynak], hedef);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "satis_magaza", kayitId: kaynak, islem: "GÜNCELLE", olay: "SATIS_MAGAZA_BIRLESTI", eski: l, yeni: { kaynak, hedef }, ip: y.ip });
}

export async function performans(q: Q, bas: string | null, bit: string | null): Promise<SatisPerformansi> {
  const tumAylar = (await q.query<{ yil: number; ay: number }>("SELECT DISTINCT yil, ay FROM satis_dosya WHERE durum = 'ONAYLI' AND tur IN ('satis', 'kota') ORDER BY yil, ay")).rows.map((r) => donemMetni(r.yil, r.ay));
  const aylar = tumAylar.filter((a) => (!bas || a >= bas) && (!bit || a <= bit)), yer = new Map(aylar.map((a, i) => [a, i]));
  if (!aylar.length) return { aylar, tumAylar, kisiler: [], magazalar: [] };
  const aralik = [sira(aylar[0]!), sira(aylar.at(-1)!)], bos = () => aylar.map(() => 0);
  const satirlar = (await q.query<{ yil: number; ay: number; kisi: string; sicil: string; ad: string; magaza_id: number; magaza: string; net: string; kota: string }>(
    "SELECT yil, ay, kisi, sicil, ad, magaza_id, magaza, (net_tl * 100)::bigint AS net, (kota_tl * 100)::bigint AS kota FROM v_satis_performans WHERE yil * 12 + ay - 1 BETWEEN $1 AND $2 ORDER BY yil, ay, net_tl", aralik)).rows;
  // Satıcı kodu (boşsa sicil) → çalışan kaydı varsa o, yoksa en son giren
  const personel = new Map((await q.query<{ sicil: string; id: number; ad: string; calisiyor: boolean }>(
    "SELECT DISTINCT ON (TRIM(COALESCE(NULLIF(TRIM(satici_kodu), ''), sicil_no))) TRIM(COALESCE(NULLIF(TRIM(satici_kodu), ''), sicil_no)) AS sicil, id, TRIM(ad || ' ' || soyad) AS ad, (isten_cikis IS NULL OR isten_cikis >= CURRENT_DATE) AS calisiyor FROM personel WHERE TRIM(COALESCE(NULLIF(TRIM(satici_kodu), ''), sicil_no, '')) <> '' ORDER BY TRIM(COALESCE(NULLIF(TRIM(satici_kodu), ''), sicil_no)), (isten_cikis IS NULL OR isten_cikis >= CURRENT_DATE) DESC, ise_giris DESC, id DESC")).rows.map((r) => [r.sicil, r]));
  const kisiler = new Map<string, SatisKisisi>(), magazalar = new Map<number, SatisMagazasi & { kim: Set<string> }>();
  for (const s of satirlar) {
    const i = yer.get(donemMetni(s.yil, s.ay))!, net = n(s.net), kota = n(s.kota), p = personel.get(s.sicil);
    let k = kisiler.get(s.kisi);
    if (!k) kisiler.set(s.kisi, (k = { kisi: s.kisi, sicil: s.sicil, ad: "", personelId: p ? n(p.id) : null, calisiyor: p?.calisiyor ?? false, magaza: "", net: bos(), kota: bos(), kotaliNet: bos() }));
    // Satırlar ay ve ciro sırasında: en son ayın en çok sattığı mağazası ve o aydaki adı kalır
    k.ad = p?.ad ?? s.ad; k.magaza = s.magaza;
    k.net[i]! += net; k.kota[i]! += kota; if (kota > 0) k.kotaliNet[i]! += net;
    let m = magazalar.get(n(s.magaza_id));
    if (!m) magazalar.set(n(s.magaza_id), (m = { id: n(s.magaza_id), ad: s.magaza, net: bos(), kota: bos(), satici: 0, kim: new Set() }));
    m.net[i]! += net; if (net) m.kim.add(s.kisi);
  }
  for (const r of (await q.query<{ yil: number; ay: number; id: number; kota: string }>(
    `SELECT d.yil, d.ay, k.magaza_id AS id, SUM(k.kota_kurus)::bigint AS kota FROM ${MAGAZA_KOTASI} k JOIN satis_dosya d ON d.id = k.dosya_id AND d.durum = 'ONAYLI' WHERE d.yil * 12 + d.ay - 1 BETWEEN $1 AND $2 GROUP BY 1, 2, 3`, aralik)).rows) {
    const m = magazalar.get(n(r.id)), i = yer.get(donemMetni(r.yil, r.ay));
    if (m && i !== undefined) m.kota[i]! += n(r.kota);
  }
  const tr = (a: { ad: string }, b: { ad: string }) => a.ad.localeCompare(b.ad, "tr");
  return { aylar, tumAylar, kisiler: [...kisiler.values()].sort(tr), magazalar: [...magazalar.values()].map(({ kim, ...m }) => ({ ...m, satici: kim.size })).sort(tr) };
}
export async function kisiAylari(q: Q, kisi: string): Promise<SatisKisiAyi[]> {
  return (await q.query<{ yil: number; ay: number; magaza: string; satis: string; iade: string; net: string; urun: string; belge: string; kota: string; basari: string | null }>(
    "SELECT yil, ay, magaza, (satis_tl * 100)::bigint AS satis, (iade_tl * 100)::bigint AS iade, (net_tl * 100)::bigint AS net, urun_adedi AS urun, belge_adedi AS belge, (kota_tl * 100)::bigint AS kota, basari::text AS basari FROM v_satis_performans WHERE kisi = $1 ORDER BY yil DESC, ay DESC, net_tl DESC", [kisi])).rows
    .map((r) => ({ donem: donemMetni(r.yil, r.ay), magaza: r.magaza, satisKurus: n(r.satis), iadeKurus: n(r.iade), netKurus: n(r.net), urun: n(r.urun), belge: n(r.belge), kotaKurus: n(r.kota), basari: r.basari }));
}
/** Verilen aydan önceki `adet` ayda satışı ya da kotası olan her sicil, ay ay. Kaydı olmayan ay dönmez. */
export async function oncekiAylar(q: Q, yil: number, ay: number, adet = 3): Promise<PrimGecmisAyi[]> {
  const son = yil * 12 + ay - 1;
  return (await q.query<{ yil: number; ay: number; sicil: string; satis: string; iade: string; net: string; kota: string; kotali: string; magazalar: string[] }>(
    `SELECT yil, ay, sicil, (SUM(satis_tl) * 100)::bigint AS satis, (SUM(iade_tl) * 100)::bigint AS iade, (SUM(net_tl) * 100)::bigint AS net, (SUM(kota_tl) * 100)::bigint AS kota,
            (COALESCE(SUM(net_tl) FILTER (WHERE kota_tl > 0), 0) * 100)::bigint AS kotali, ARRAY_AGG(magaza ORDER BY net_tl DESC) AS magazalar
       FROM v_satis_performans WHERE yil * 12 + ay - 1 BETWEEN $1 AND $2 AND sicil <> '' GROUP BY yil, ay, sicil ORDER BY sicil, yil DESC, ay DESC`, [son - adet, son - 1])).rows
    .map((r) => ({ sicil: r.sicil, donem: donemMetni(r.yil, r.ay), satisKurus: n(r.satis), iadeKurus: n(r.iade), netKurus: n(r.net), kotaKurus: n(r.kota), basari: n(r.kota) ? kisiselYuzde(n(r.kotali), n(r.kota)).toNumber() : null, magazalar: r.magazalar }));
}
/** Kişinin bir aydaki satışı: gün gün, ürün ürün. */
export async function kisiGunleri(q: Q, kisi: string, donem: string): Promise<SatisGunUrunu[]> {
  return (await q.query<{ tarih: string; magaza: string; grup: string; cinsiyet: string; urun: string; adet: string; iade: string; net: string }>(
    `SELECT tarih::text AS tarih, magaza, urun_grubu AS grup, cinsiyet, TRIM(urun_kodu || ' ' || urun_adi) AS urun, SUM(adet)::bigint AS adet, (SUM(iade_tl) * 100)::bigint AS iade, (SUM(net_tl) * 100)::bigint AS net
       FROM v_satis_urun WHERE kisi = $1 AND yil = $2 AND ay = $3 GROUP BY tarih, magaza, urun_grubu, cinsiyet, urun_kodu, urun_adi ORDER BY v_satis_urun.tarih, magaza, net DESC`, [kisi, n(donem.slice(0, 4)), n(donem.slice(5))])).rows
    .map((r) => ({ tarih: r.tarih, magaza: r.magaza, grup: r.grup, cinsiyet: r.cinsiyet, urun: r.urun, adet: n(r.adet), iadeKurus: n(r.iade), netKurus: n(r.net) }));
}
/** Ürün grubu × ay toplamları. */
export async function urunler(q: Q, bas: string | null, bit: string | null): Promise<SatisUrunOzeti> {
  const satirlar = (await q.query<{ yil: number; ay: number; grup: string; cinsiyet: string; adet: string; net: string }>(
    "SELECT d.yil, d.ay, o.grup, o.cinsiyet, SUM(o.adet)::bigint AS adet, SUM(o.net_kurus)::bigint AS net FROM satis_ay_urun_grubu o JOIN satis_dosya d ON d.id = o.dosya_id AND d.durum = 'ONAYLI' WHERE d.yil * 12 + d.ay - 1 BETWEEN $1 AND $2 GROUP BY d.yil, d.ay, o.grup, o.cinsiyet ORDER BY d.yil, d.ay", [bas ? sira(bas) : 0, bit ? sira(bit) : 99_999])).rows;
  const aylar = [...new Set(satirlar.map((r) => donemMetni(r.yil, r.ay)))], gruplar = new Map<string, SatisUrunGrubu>();
  for (const r of satirlar) {
    const a = urunAnahtari(r.grup, r.cinsiyet), i = aylar.indexOf(donemMetni(r.yil, r.ay)), g = gruplar.get(a) ?? { grup: r.grup, cinsiyet: r.cinsiyet, adet: aylar.map(() => 0), net: aylar.map(() => 0) };
    g.adet[i] = n(r.adet); g.net[i] = n(r.net); gruplar.set(a, g);
  }
  return { aylar, gruplar: [...gruplar.values()].sort((a, b) => a.grup.localeCompare(b.grup, "tr") || a.cinsiyet.localeCompare(b.cinsiyet, "tr")) };
}

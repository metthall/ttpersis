/**
 * Eksik gün mutabakatı (`eksikGun:*`), Norm Kadro (`puantaj:normKadro`, `puantaj:normKadroAta`) ve kadro lokasyonu değişiklik önerileri
 * (`puantaj:kadroOnerileri`, `puantaj:kadroKarar`) — packages/db/src/eksik-gun.ts, norm-kadro.ts, kadro-oneri.ts ile aynı kurallar, PostgreSQL üzerinde.
 * Hiçbiri bordroya yazmaz. Firma kapsamı: kullanıcının erişemediği firmaların personeli/lokasyonu listelenmez ve değiştirilemez.
 * Kadro önerisi ONAY'ında rotasyon tarihi: önerinin ilk puantaj günü ya da o ayki aylık kadro aktarımının tarihi (hangisi sonraysa) — masaüstüyle aynı.
 */
import { islem, type Havuz, type Istemci, type Sorgulayici } from "@bordro/db-pg";
import type { EksikGunler, EksikTuru, KadroOneriKarari, MutabakatDurumu, MutabakatOzeti, MutabakatSatiri, NormKadroKisi, NormKadroOzeti, PdksKadroOnerisi } from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, type Kimlik } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { puantajKanallari } from "./puantaj.js";
import { gecmisYaz } from "./personel-gecmis.js";

const EKSIK_TURLERI = ["RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"] as const;
const KOD_TUR: Record<string, EksikTuru> = { R: "RAPOR", "Üİ": "ÜCRETSİZ", DZ: "DEVAMSIZLIK" };
const KADRO_ONERI_GUN_ESIGI = 16;   // packages/db/src/puantaj.ts ile aynı

const sifir = (): EksikGunler => ({ RAPOR: 0, "ÜCRETSİZ": 0, DEVAMSIZLIK: 0 });
const topla = (g: EksikGunler) => g.RAPOR + g["ÜCRETSİZ"] + g.DEVAMSIZLIK;
const ayniMi = (a: EksikGunler, b: EksikGunler) => EKSIK_TURLERI.every((t) => a[t] === b[t]);
const iki = (n: number) => String(n).padStart(2, "0");
const gunNo = (t: string) => Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10))) / 86_400_000;

const idT = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const ayAraligi = (yil: number, ay: number) => ({ bas: `${yil}-${iki(ay)}-01`, son: `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}` });

/** Kullanıcının firma kapsamına göre SQL ekleri: `null` = kısıtsız. */
const kapsam = (k: Kimlik): number[] | null => firmaSuzgeci(k);

/* ---------------- Eksik gün ---------------- */

async function izinEksikGunleri(q: Sorgulayici, personelId: number, yil: number, ay: number, iseGiris: string, istenCikis: string | null): Promise<EksikGunler> {
  const { bas, son } = ayAraligi(yil, ay);
  const ilk = iseGiris > bas ? iseGiris : bas;
  const cikis = istenCikis?.slice(0, 10) ?? null;
  const sonGun = cikis && cikis < son ? cikis : son;
  const sonuc = sifir();
  if (ilk > sonGun) return sonuc;
  const kayitlar = (await q.query<{ tur: string; baslangic: string; bitis: string }>(
    `SELECT tur, to_char(baslangic,'YYYY-MM-DD') AS baslangic, to_char(bitis,'YYYY-MM-DD') AS bitis FROM personel_izni
      WHERE personel_id = $1 AND tur IN ('RAPOR','ÜCRETSİZ','DEVAMSIZLIK') AND baslangic <= $3::date AND bitis >= $2::date`, [personelId, ilk, sonGun])).rows;
  const dolu = new Set<number>();
  for (const x of kayitlar) {
    for (let g = Math.max(gunNo(x.baslangic), gunNo(ilk)); g <= Math.min(gunNo(x.bitis), gunNo(sonGun)); g++) {
      if (dolu.has(g)) continue;
      dolu.add(g);
      sonuc[x.tur as EksikTuru]++;
    }
  }
  return sonuc;
}

async function mutabakat(c: Ctx, firmaId: number, yil: number, ay: number): Promise<MutabakatOzeti> {
  const pa = await puantajKanallari.ay(c.db, c.kimlik!, [firmaId, yil, ay]);
  const puantajHaritasi = new Map<number, EksikGunler>();
  for (const k of pa.kisiler) {
    if (k.personelId == null) continue;
    const g = puantajHaritasi.get(k.personelId) ?? sifir();
    for (const gun of k.gunler) {
      const tur = gun?.kod ? KOD_TUR[gun.kod] : undefined;
      if (tur) g[tur]++;
    }
    puantajHaritasi.set(k.personelId, g);
  }
  const { bas, son } = ayAraligi(yil, ay);
  const personeller = (await c.db.query<{ id: number; sicil_no: string | null; ad: string; soyad: string; ise_giris: string; isten_cikis: string | null; sube_ad: string | null; lokasyon_ad: string | null }>(
    `SELECT p.id, p.sicil_no, p.ad, p.soyad, to_char(p.ise_giris,'YYYY-MM-DD') AS ise_giris, to_char(p.isten_cikis,'YYYY-MM-DD') AS isten_cikis, s.ad AS sube_ad, l.ad AS lokasyon_ad
       FROM personel p LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE p.firma_id = $1 AND p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`,
    [firmaId, bas, son])).rows;
  const onaylar = new Map((await c.db.query<{ personel_id: number; rapor: number; ucretsiz: number; devamsiz: number; belge_islendi: boolean; not_metni: string | null; kullanici: string; zaman: Date }>(
    "SELECT o.* FROM eksik_gun_onay o JOIN personel p ON p.id = o.personel_id WHERE o.yil = $1 AND o.ay = $2 AND p.firma_id = $3", [yil, ay, firmaId])).rows.map((o) => [Number(o.personel_id), o]));
  const satirlar: MutabakatSatiri[] = [];
  const sayilar: Record<MutabakatDurumu, number> = { ESIT: 0, FARK: 0, YALNIZ_PUANTAJ: 0, YALNIZ_IZIN: 0, ONAYLI: 0, ONAY_BAYAT: 0 };
  for (const p of personeller) {
    const pid = Number(p.id);
    const puantaj = puantajHaritasi.get(pid) ?? sifir();
    const izin = await izinEksikGunleri(c.db, pid, yil, ay, p.ise_giris, p.isten_cikis);
    const o = onaylar.get(pid);
    if (!topla(puantaj) && !topla(izin) && !o) continue;
    const fark = sifir();
    for (const t of EKSIK_TURLERI) fark[t] = izin[t] - puantaj[t];
    let durum: MutabakatDurumu;
    if (o) {
      const kayitli: EksikGunler = { RAPOR: o.rapor, "ÜCRETSİZ": o.ucretsiz, DEVAMSIZLIK: o.devamsiz };
      durum = ayniMi(kayitli, izin) && ayniMi(kayitli, puantaj) ? "ONAYLI" : "ONAY_BAYAT";
    } else if (ayniMi(puantaj, izin)) durum = "ESIT";
    else if (!topla(izin)) durum = "YALNIZ_PUANTAJ";
    else if (!topla(puantaj)) durum = "YALNIZ_IZIN";
    else durum = "FARK";
    sayilar[durum]++;
    satirlar.push({
      personelId: pid, sicil: p.sicil_no, ad: `${p.ad} ${p.soyad}`, subeAd: p.sube_ad, lokasyonAd: p.lokasyon_ad, puantaj, izin, fark, durum,
      belgeIslendi: !!o?.belge_islendi, onay: o ? { zaman: new Date(o.zaman).toISOString().slice(0, 23), kullanici: o.kullanici, not: o.not_metni } : null,
    });
  }
  return { yil, ay, satirlar, sayilar, puantajYok: pa.kisiler.length === 0 };
}

async function personelFirma(q: Sorgulayici, k: Kimlik, personelId: number): Promise<number> {
  const p = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0];
  if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  firmaKapisi(k, Number(p.firma_id));
  return Number(p.firma_id);
}

/* ---------------- Norm kadro ---------------- */

async function normKadro(c: Ctx, yil: number, ay: number): Promise<NormKadroOzeti> {
  const { bas, son } = ayAraligi(yil, ay);
  const f = kapsam(c.kimlik!);
  const q = c.db;
  const kisiler = (await q.query<{ personel_id: number; firma_id: number; firma_kod: string; ad: string; soyad: string; sicil: string | null; kart_lok: number | null; sube_kod: string; gorev: string | null; disi: boolean }>(
    `SELECT p.id AS personel_id, p.firma_id, f.kod AS firma_kod, p.ad, p.soyad, p.sicil_no AS sicil, p.lokasyon_id AS kart_lok, s.kod AS sube_kod, p.gorev, p.norm_kadro_disi AS disi
       FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id
      WHERE p.ise_giris <= $2::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date) AND ($3::bigint[] IS NULL OR p.firma_id = ANY($3::bigint[]))
      ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, [bas, son, f])).rows;
  const lokasyonlar = (await q.query<{ id: number; firma_kod: string; kod: string; ad: string; norm: number | null; birim: string | null }>(
    `SELECT l.id, f.kod AS firma_kod, l.kod, l.ad, l.norm_kadro AS norm, l.birim FROM lokasyon l JOIN firma f ON f.id = l.firma_id
      WHERE l.aktif AND ($1::bigint[] IS NULL OR l.firma_id = ANY($1::bigint[])) ORDER BY l.kod`, [f])).rows
    .map((l) => ({ id: Number(l.id), firmaKod: l.firma_kod, kod: l.kod, ad: l.ad, norm: l.norm === null ? null : Number(l.norm), birim: l.birim }));
  const lokKod = new Map(lokasyonlar.map((l) => [l.id, l.kod]));
  const gunler = (await q.query<{ personel_id: number; lokasyon_id: number; gun: string }>(
    `SELECT k.personel_id, b.lokasyon_id, COUNT(*) AS gun FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
      WHERE b.id IN (SELECT MAX(id) FROM pdks_basim WHERE tarih BETWEEN $1::date AND $2::date GROUP BY kisi_id, tarih)
        AND k.personel_id IS NOT NULL AND b.lokasyon_id IS NOT NULL AND (b.giris IS NOT NULL OR b.kod IS NULL)
        AND ($3::bigint[] IS NULL OR k.firma_id = ANY($3::bigint[]))
      GROUP BY k.personel_id, b.lokasyon_id`, [bas, son, f])).rows;
  const dagilim = new Map<number, Array<{ lokasyonId: number; gun: number }>>();
  for (const g of gunler) {
    const l = dagilim.get(Number(g.personel_id)) ?? [];
    l.push({ lokasyonId: Number(g.lokasyon_id), gun: Number(g.gun) });
    dagilim.set(Number(g.personel_id), l);
  }
  const elle = new Map((await q.query<{ personel_id: number; lokasyon_id: number }>("SELECT personel_id, lokasyon_id FROM norm_kadro_donem WHERE yil = $1 AND ay = $2", [yil, ay])).rows
    .map((r) => [Number(r.personel_id), Number(r.lokasyon_id)]));
  const sonuc: NormKadroKisi[] = kisiler.map((r) => {
    const pid = Number(r.personel_id);
    const kart = r.kart_lok === null ? null : Number(r.kart_lok);
    const k = { personelId: pid, firmaId: Number(r.firma_id), firmaKod: r.firma_kod, ad: r.ad, soyad: r.soyad, sicil: r.sicil, subeKod: r.sube_kod, gorev: r.gorev, disi: r.disi ? 1 : 0 };
    const d = (dagilim.get(pid) ?? []).sort((x, y) => y.gun - x.gun || x.lokasyonId - y.lokasyonId);
    const metin = d.map((x) => `${lokKod.get(x.lokasyonId) ?? x.lokasyonId} ${x.gun} gün`).join(", ");
    const el = elle.get(pid);
    if (el) return { ...k, lokasyonId: el, kaynak: "ELLE" as const, dagilim: metin };
    if (d.length) return { ...k, lokasyonId: d[0]!.lokasyonId, kaynak: "PUANTAJ" as const, dagilim: metin };
    return { ...k, lokasyonId: kart, kaynak: kart ? "KART" as const : "YOK" as const, dagilim: "" };
  });
  const sayilan = sonuc.filter((x) => !x.disi);
  const satirlar = lokasyonlar.map((l) => {
    const bu = sayilan.filter((x) => x.lokasyonId === l.id);
    return { ...l, fiili: bu.length, fark: bu.length - (l.norm ?? 0), kisiler: bu };
  });
  return {
    yil, ay, lokasyonlar: satirlar, kadrosuz: sayilan.filter((x) => x.lokasyonId === null), sayilmayan: sonuc.filter((x) => x.disi),
    toplamNorm: lokasyonlar.reduce((t, l) => t + (l.norm ?? 0), 0), toplamFiili: satirlar.reduce((t, l) => t + l.fiili, 0),
  };
}

/* ---------------- Kadro önerileri ---------------- */

async function bekleyenOneriler(c: Ctx): Promise<PdksKadroOnerisi[]> {
  const f = kapsam(c.kimlik!);
  const q = c.db;
  const satirlar = (await q.query<{ personel_id: number; donem: string; lokasyon_id: number; gun: string; ilk: string; toplam: string }>(
    `WITH gecerli AS (
       SELECT b.kisi_id, b.tarih, to_char(b.tarih,'YYYY-MM') AS ay, b.lokasyon_id, b.giris, b.cikis, max(b.tarih) OVER (PARTITION BY b.kisi_id) AS son
         FROM pdks_basim b JOIN pdks_kisi pk ON pk.id = b.kisi_id
        WHERE b.id IN (SELECT MAX(id) FROM pdks_basim GROUP BY kisi_id, tarih) AND ($1::bigint[] IS NULL OR pk.firma_id = ANY($1::bigint[]))
     )
     SELECT k.personel_id, g.ay AS donem, g.lokasyon_id, COUNT(*) AS gun, to_char(MIN(g.tarih),'YYYY-MM-DD') AS ilk,
            (SELECT COUNT(*) FROM gecerli g2 WHERE g2.kisi_id = g.kisi_id AND g2.ay = g.ay) AS toplam
       FROM gecerli g JOIN pdks_kisi k ON k.id = g.kisi_id
      WHERE k.personel_id IS NOT NULL AND g.lokasyon_id IS NOT NULL AND (g.giris IS NOT NULL OR g.cikis IS NOT NULL)
        AND to_char(g.tarih,'YYYY-MM') = to_char(g.son,'YYYY-MM')
      GROUP BY k.personel_id, g.ay, g.lokasyon_id, g.kisi_id`, [f])).rows
    .map((r) => ({ personel_id: Number(r.personel_id), donem: r.donem, lokasyon_id: Number(r.lokasyon_id), gun: Number(r.gun), ilk: r.ilk, toplam: Number(r.toplam) }));
  const enCok = new Map<number, (typeof satirlar)[number]>();
  for (const s of satirlar) {
    const o = enCok.get(s.personel_id);
    if (!o || s.gun > o.gun || (s.gun === o.gun && s.lokasyon_id < o.lokasyon_id)) enCok.set(s.personel_id, s);
  }
  const kararlilar = new Set((await q.query<{ personel_id: number; donem: string }>("SELECT personel_id, donem FROM kadro_oneri_karar WHERE karar = 'RET'")).rows.map((r) => `${r.personel_id}|${r.donem}`));
  const personeller = new Map((await q.query<{ id: number; ad: string; soyad: string; sicil_no: string | null; lokasyon_id: number | null; isten_cikis: string | null; norm_kadro_disi: boolean }>(
    "SELECT id, ad, soyad, sicil_no, lokasyon_id, isten_cikis, norm_kadro_disi FROM personel WHERE $1::bigint[] IS NULL OR firma_id = ANY($1::bigint[])", [f])).rows.map((p) => [Number(p.id), p]));
  const loklar = new Map((await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon")).rows.map((l) => [Number(l.id), l.ad]));
  const sonuc: PdksKadroOnerisi[] = [];
  for (const [pid, s] of enCok) {
    const p = personeller.get(pid);
    if (!p || p.isten_cikis || p.norm_kadro_disi || !p.lokasyon_id) continue;
    const mevcut = Number(p.lokasyon_id);
    if (s.gun < KADRO_ONERI_GUN_ESIGI || s.lokasyon_id === mevcut) continue;
    if (kararlilar.has(`${pid}|${s.donem}`)) continue;
    sonuc.push({
      personelId: pid, personelAd: `${p.ad} ${p.soyad}`, sicil: p.sicil_no ?? "", donem: s.donem, mevcutLokasyonId: mevcut, mevcutLokasyon: loklar.get(mevcut) ?? null,
      onerilenLokasyonId: s.lokasyon_id, onerilenLokasyon: loklar.get(s.lokasyon_id) ?? String(s.lokasyon_id), calisilanGun: s.gun, toplamGun: s.toplam, ilkTarih: s.ilk,
    });
  }
  return sonuc.sort((a, b) => b.calisilanGun - a.calisilanGun || a.personelAd.localeCompare(b.personelAd, "tr"));
}

/** Kadro lokasyonu taşıma çekirdeği (pdks:kadroTasi ve PDKS aktarımı ortak kullanır). Hedef: ortak katalogdan, kullanıcının erişebildiği firmaların lokasyonu. */
export async function kadroTasiYaz(q: Istemci, k: Kimlik, ip: string | null, firmaId: number, tasimalar: Array<{ personelId: number; lokasyonId: number; tarih: string; aciklama?: string }>): Promise<{ tasinan: number; gecmisIdler: number[] }> {
  let tasinan = 0;
  const gecmisIdler: number[] = [];
  for (const t of tasimalar) {
    const p = (await q.query<{ id: number; firma_id: number; lokasyon_id: number | null }>("SELECT id, firma_id, lokasyon_id FROM personel WHERE id = $1 FOR UPDATE", [t.personelId])).rows[0];
    if (!p || Number(p.firma_id) !== firmaId) throw new HttpHatasi(404, "bulunamadi", "Seçilen personel bu firmaya ait değil");
    const hedef = (await q.query<{ id: number; kod: string; ad: string; firma_id: number | null }>("SELECT id, kod, ad, firma_id FROM lokasyon WHERE id = $1", [t.lokasyonId])).rows[0];
    // Katalog firmalar arasında ortaktır: personel, erişilebilen başka bir firmaya kayıtlı mağazada da kadrolu olabilir.
    if (!hedef || (hedef.firma_id != null && !firmaErisimi(k, Number(hedef.firma_id)))) throw new HttpHatasi(404, "bulunamadi", "Hedef lokasyon bulunamadı");
    const eski = p.lokasyon_id ? (await q.query<{ kod: string; ad: string }>("SELECT kod, ad FROM lokasyon WHERE id = $1", [p.lokasyon_id])).rows[0] : undefined;
    gecmisIdler.push(await gecmisYaz(q, k.kullaniciAdi, ip, {
      personelId: p.id, tarih: t.tarih, tur: "LOKASYON", eski: eski ? eski.ad : null, yeni: hedef.ad,
      lokasyonId: Number(hedef.id), kaynak: "PUANTAJ", aciklama: t.aciklama?.trim() || "Fiili çalışma önerisiyle kadro taşıma",
    }));
    const enSon = (await q.query<{ tarih: string }>("SELECT to_char(tarih,'YYYY-MM-DD') AS tarih FROM personel_gecmis WHERE personel_id = $1 AND tur = 'LOKASYON' ORDER BY tarih DESC, id DESC LIMIT 1", [p.id])).rows[0];
    if (!enSon || t.tarih >= enSon.tarih) await q.query("UPDATE personel SET lokasyon_id = $1, guncelleme = now() WHERE id = $2", [hedef.id, p.id]);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel", kayitId: Number(p.id), islem: "GÜNCELLE", eski: { lokasyon_id: p.lokasyon_id }, yeni: { lokasyon_id: Number(hedef.id), tarih: t.tarih, kaynak: "PUANTAJ" }, ip });
    tasinan++;
  }
  return { tasinan, gecmisIdler };
}

export const kadroKanallari = {
  /**
   * `pdks:kadroTasi(firmaId, [{personelId, lokasyonId, tarih, aciklama?}])` — fiili çalışma önerisiyle kadro lokasyonunu kalıcı değiştirir
   * (packages/db `pdksKadroTasi` ile aynı: LOKASYON geçmişi yazılır; kart yalnız en güncel tarihliyse değişir; denetim izi). Tek işlem.
   * İzin: personel.yaz + lokasyon.oku + puantaj.yaz (kanal-izin). Personel verilen firmadan olmalı; lokasyon ortak katalogdan, kullanıcının erişebildiği bir firmadan seçilir.
   */
  async kadroTasi(c: Ctx, a: unknown[]): Promise<{ tasinan: number }> {
    const k = c.kimlik!;
    const [firmaId, tasimalar] = dogrula(z.tuple([idT, z.array(z.object({
      personelId: idT, lokasyonId: idT, tarih: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/), aciklama: z.string().max(500).optional(),
    }).strict()).max(2000)]), a);
    firmaKapisi(k, firmaId);
    if (!tasimalar.length) return { tasinan: 0 };
    return islem(c.db, async (q) => { const r = await kadroTasiYaz(q, k, c.ip, firmaId, tasimalar); return { tasinan: r.tasinan }; });
  },

  async eksikGunAy(c: Ctx, a: unknown[]): Promise<MutabakatOzeti> {
    const [firmaId, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    firmaKapisi(c.kimlik!, firmaId);
    return mutabakat(c, firmaId, yil, ay);
  },

  /** Kişi-ay mutabakatını onaylar; iki taraf eşit değilse reddedilir. Onay anındaki gün sayıları saklanır (sonradan değişirse "bayat" görünür). */
  async eksikGunOnayla(c: Ctx, a: unknown[]): Promise<void> {
    const [firmaId, personelId, yil, ay, belgeIslendi, notMetni] = dogrula(z.tuple([idT, idT, yilT, ayT, z.boolean(), z.string().max(500).nullish()]), a);
    const k = c.kimlik!;
    firmaKapisi(k, firmaId);
    if ((await personelFirma(c.db, k, personelId)) !== firmaId) throw new HttpHatasi(404, "bulunamadi", "Personel bu firmada değil");
    const s = (await mutabakat(c, firmaId, yil, ay)).satirlar.find((x) => x.personelId === personelId);
    if (!s) throw hata422("Bu personelde bu ay eksik gün kaydı yok");
    if (!ayniMi(s.puantaj, s.izin)) throw hata422("Puantaj ve izin kayıtları eşit değil; önce farkı giderin");
    await islem(c.db as Havuz, async (q) => {
      await q.query(
        `INSERT INTO eksik_gun_onay (personel_id, yil, ay, rapor, ucretsiz, devamsiz, belge_islendi, not_metni, kullanici) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (personel_id, yil, ay) DO UPDATE SET rapor = $4, ucretsiz = $5, devamsiz = $6, belge_islendi = $7, not_metni = $8, kullanici = $9, zaman = now()`,
        [personelId, yil, ay, s.izin.RAPOR, s.izin["ÜCRETSİZ"], s.izin.DEVAMSIZLIK, belgeIslendi, notMetni?.trim() || null, k.kullaniciAdi]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "eksik_gun_onay", kayitId: personelId, islem: "EKLE", yeni: { yil, ay, ...s.izin, belgeIslendi }, ip: c.ip });
    });
  },

  async eksikGunGeriAl(c: Ctx, a: unknown[]): Promise<void> {
    const [personelId, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    const k = c.kimlik!;
    await personelFirma(c.db, k, personelId);
    await islem(c.db as Havuz, async (q) => {
      await q.query("DELETE FROM eksik_gun_onay WHERE personel_id = $1 AND yil = $2 AND ay = $3", [personelId, yil, ay]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "eksik_gun_onay", kayitId: personelId, islem: "SİL", eski: { yil, ay }, ip: c.ip });
    });
  },

  async normKadro(c: Ctx, a: unknown[]): Promise<NormKadroOzeti> {
    const [yil, ay] = dogrula(z.tuple([yilT, ayT]), a);
    return normKadro(c, yil, ay);
  },

  /** Seçilen kişilerin o ayki fiili yerini elle belirler; lokasyonId null ise elle atamayı kaldırır (puantaja döner). */
  async normKadroAta(c: Ctx, a: unknown[]): Promise<number> {
    const [yil, ay, personelIdler, lokasyonId] = dogrula(z.tuple([yilT, ayT, z.array(idT).max(5000), idT.nullable()]), a);
    const k = c.kimlik!;
    return islem(c.db as Havuz, async (q) => {
      if (lokasyonId !== null) {
        const l = (await q.query<{ firma_id: number }>("SELECT firma_id FROM lokasyon WHERE id = $1", [lokasyonId])).rows[0];
        if (!l) throw hata422("Lokasyon bulunamadı");
        firmaKapisi(k, Number(l.firma_id));
      }
      let n = 0;
      for (const pid of personelIdler) {
        const p = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [pid])).rows[0];
        if (!p) continue;
        firmaKapisi(k, Number(p.firma_id));
        const eski = (await q.query<{ lokasyon_id: number }>("SELECT lokasyon_id FROM norm_kadro_donem WHERE personel_id = $1 AND yil = $2 AND ay = $3", [pid, yil, ay])).rows[0];
        if (lokasyonId === null) await q.query("DELETE FROM norm_kadro_donem WHERE personel_id = $1 AND yil = $2 AND ay = $3", [pid, yil, ay]);
        else {
          await q.query(
            `INSERT INTO norm_kadro_donem (personel_id, yil, ay, lokasyon_id, kullanici) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (personel_id, yil, ay) DO UPDATE SET lokasyon_id = $4, kullanici = $5, zaman = now()`, [pid, yil, ay, lokasyonId, k.kullaniciAdi]);
        }
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "norm_kadro_donem", kayitId: pid, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ?? undefined, yeni: { yil, ay, lokasyon_id: lokasyonId }, ip: c.ip });
        n++;
      }
      return n;
    });
  },

  async kadroOnerileri(c: Ctx): Promise<PdksKadroOnerisi[]> { return bekleyenOneriler(c); },

  /** Onay: tarihli kadro lokasyonu değişikliği (personel_gecmis) yazılır ve karar kaydedilir; ret: yalnız karar kaydedilir. */
  async kadroKarar(c: Ctx, a: unknown[]): Promise<{ onaylanan: number; reddedilen: number }> {
    const [kararlar] = dogrula(z.tuple([z.array(z.object({ personelId: idT, donem: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), karar: z.enum(["ONAY", "RET"]) })).max(2000)]), a);
    const k = c.kimlik!;
    const bekleyen = new Map((await bekleyenOneriler(c)).map((o) => [`${o.personelId}|${o.donem}`, o]));
    return islem(c.db as Havuz, async (q) => {
      let onaylanan = 0, reddedilen = 0;
      for (const kr of kararlar as KadroOneriKarari[]) {
        const o = bekleyen.get(`${kr.personelId}|${kr.donem}`);
        if (!o) continue;
        await personelFirma(q, k, kr.personelId);
        if (kr.karar === "ONAY") {
          const hedef = (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon WHERE id = $1", [o.onerilenLokasyonId])).rows[0];
          if (!hedef) throw hata422("Hedef lokasyon bulunamadı");
          const eski = (await q.query<{ kod: string; ad: string }>("SELECT kod, ad FROM lokasyon WHERE id = $1", [o.mevcutLokasyonId])).rows[0];
          const ayKadro = (await q.query<{ tarih: string | null }>(`SELECT to_char(max(a.tarih),'YYYY-MM-DD') AS tarih FROM pdks_ay_kadro a JOIN pdks_kisi p ON p.id = a.kisi_id WHERE p.personel_id = $1 AND to_char(a.tarih,'YYYY-MM') = $2`, [kr.personelId, kr.donem])).rows[0]?.tarih;
          const rotasyonTarihi = ayKadro && ayKadro > o.ilkTarih ? ayKadro : o.ilkTarih;
          await q.query(
            `INSERT INTO personel_gecmis (personel_id, tarih, tur, eski_deger, yeni_deger, lokasyon_id, kaynak, aciklama, kullanici) VALUES ($1,$2::date,'LOKASYON',$3,$4,$5,'PUANTAJ',$6,$7)`,
            [kr.personelId, rotasyonTarihi, eski ? eski.ad : null, hedef.ad, hedef.id,
              `Puantaj ${o.donem}: ${o.calisilanGun}/${o.toplamGun} gün — kadro değişikliği onayı`, k.kullaniciAdi]);
          const enSon = (await q.query<{ tarih: string }>("SELECT to_char(tarih,'YYYY-MM-DD') AS tarih FROM personel_gecmis WHERE personel_id = $1 AND tur = 'LOKASYON' ORDER BY tarih DESC, id DESC LIMIT 1", [kr.personelId])).rows[0];
          if (!enSon || rotasyonTarihi >= enSon.tarih) await q.query("UPDATE personel SET lokasyon_id = $1, guncelleme = now() WHERE id = $2", [hedef.id, kr.personelId]);
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel", kayitId: kr.personelId, islem: "GÜNCELLE", eski: { lokasyon_id: o.mevcutLokasyonId }, yeni: { lokasyon_id: hedef.id, tarih: rotasyonTarihi, kaynak: "PUANTAJ" }, ip: c.ip });
          onaylanan++;
        } else reddedilen++;
        await q.query(
          `INSERT INTO kadro_oneri_karar (personel_id, donem, lokasyon_id, karar, kullanici) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (personel_id, donem) DO UPDATE SET lokasyon_id = $3, karar = $4, kullanici = $5, zaman = now()`, [kr.personelId, kr.donem, o.onerilenLokasyonId, kr.karar, k.kullaniciAdi]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "kadro_oneri_karar", kayitId: kr.personelId, islem: "EKLE", yeni: { donem: kr.donem, lokasyon_id: o.onerilenLokasyonId, karar: kr.karar }, ip: c.ip });
      }
      return { onaylanan, reddedilen };
    });
  },
};

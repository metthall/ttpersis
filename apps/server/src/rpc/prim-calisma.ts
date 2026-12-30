/** İkramiye ve Merkez – Depo prim çalışmaları (`prim:calisma*`): kişi listesi, tutar, bordroya öneri. Mağaza Primleri gibi bütün firmaları kapsar. */
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { PRIM_CALISMA_KALEMI, primCalismaTutari, type PrimCalismaKisisi, type PrimCalismaOzeti, type PrimCalismasi, type PrimCalismaTuru } from "@bordro/db/prim-calisma";
import { aySiniri, YANHAK_BIRIMLERI } from "@bordro/db/yan-hak-kayit";
import type { LokasyonBirim } from "@bordro/db/tipler";
import { z } from "zod";
import { degisenOneriler, oner, oneriGeriCek, type Yapan } from "../bordro/modul-onerisi.js";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { merkezDepoLokasyonlari } from "../prim/servis.js";
import type { Ctx } from "../sunucu.js";
import { ayT, dogrula, idT, yilT } from "./multinet-kart.js";

export const PRIM_CALISMA_MODULU = "primcalisma";
const turT = z.enum(["IKRAMIYE", "MERKEZ_DEPO"]), kurusT = z.number().int().min(0).max(1e11), idlerT = z.array(idT).min(1).max(20_000);
const girdiT = z.object({
  tur: turT, ad: z.string().trim().min(1).max(120), yil: yilT, ay: ayT, yontem: z.enum(["SABIT", "MAAS", "ELLE"]), sabitKurus: kurusT.nullable(), maasYuzde: z.number().int().min(1).max(1000).nullable(),
  aciklama: z.string().trim().max(1000).nullable().transform((a) => a || null),
}).strict().transform((g) => ({ ...g, sabitKurus: g.yontem === "SABIT" ? g.sabitKurus : null, maasYuzde: g.yontem === "MAAS" ? g.maasYuzde : null }))
  .refine((g) => g.yontem !== "SABIT" || !!g.sabitKurus, "Kişi başı tutarı yazın").refine((g) => g.yontem !== "MAAS" || !!g.maasYuzde, "Yüzdeyi yazın");
const kapsamT = z.object({ firmaId: idT.nullable(), birim: z.enum(YANHAK_BIRIMLERI as unknown as [LokasyonBirim, ...LokasyonBirim[]]).nullable(), kidemAy: z.number().int().min(0).max(600) }).strict();
const degisimT = z.object({ performans: z.number().int().min(0).max(300).optional(), elleKurus: kurusT.nullable().optional(), notu: z.string().trim().max(500).nullable().optional() }).strict().refine((d) => Object.keys(d).length > 0, "Değişiklik yok");

type Q = Pick<Istemci, "query">;
interface Satir { id: number; tur: PrimCalismaTuru; ad: string; yil: number; ay: number; yontem: PrimCalismaOzeti["yontem"]; sabit_kurus: number | null; maas_yuzde: number | null; aciklama: string | null; durum: PrimCalismaOzeti["durum"]; surum: number }
const nn = (x: unknown) => (x == null ? null : Number(x));
const cevir = (r: Satir) => ({ id: Number(r.id), tur: r.tur, ad: r.ad, yil: r.yil, ay: r.ay, yontem: r.yontem, sabitKurus: nn(r.sabit_kurus), maasYuzde: r.maas_yuzde, aciklama: r.aciklama, durum: r.durum, surum: r.surum });
const kapi = (c: Ctx): Yapan => {
  if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Prim çalışması bütün firmaları kapsar; tüm firmalara yetkili kullanıcı gerekir");
  return { kullanici: c.kimlik!.kullaniciAdi, ip: c.ip };
};
async function bul(q: Q, id: number, kilitle = false) {
  const r = (await q.query<Satir>(`SELECT * FROM prim_ozel_calisma WHERE id = $1${kilitle ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
  return cevir(r);
}

/** Çalışmalar ve kişileri tek okumada. `oneri`: kişinin bu çalışmadan giden en son önerisi. */
async function oku(q: Q, kosul: string, deger: unknown): Promise<PrimCalismasi[]> {
  const l = (await q.query<Satir>(`SELECT * FROM prim_ozel_calisma WHERE ${kosul} ORDER BY yil DESC, ay DESC, id DESC`, [deger])).rows.map(cevir);
  const kisiler = (await q.query<Record<string, unknown>>(
    `SELECT k.*, p.ad || ' ' || p.soyad AS ad, p.sicil_no, f.kod AS firma_kod, l.birim, l.ad AS lokasyon, COALESCE(g.ad, p.gorev) AS gorev, o.durum AS oneri
       FROM prim_ozel_kisi k JOIN personel p ON p.id = k.personel_id JOIN firma f ON f.id = k.firma_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
       LEFT JOIN (SELECT DISTINCT ON (kaynak_id, personel_id) kaynak_id, personel_id, durum FROM modul_onerisi WHERE kaynak_modul = '${PRIM_CALISMA_MODULU}' AND kaynak_id = ANY($1::bigint[]) AND durum <> 'dustu' ORDER BY kaynak_id, personel_id, kaynak_surum DESC, id DESC) o ON o.kaynak_id = k.calisma_id AND o.personel_id = k.personel_id
      WHERE k.calisma_id = ANY($1::bigint[]) ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`, [l.map((c) => c.id)])).rows;
  const grup = new Map<number, Record<string, unknown>[]>();
  for (const k of kisiler) { const id = Number(k.calisma_id), g = grup.get(id); if (g) g.push(k); else grup.set(id, [k]); }
  return l.map((c) => {
    const ks = (grup.get(c.id) ?? []).map((r): PrimCalismaKisisi => {
      const k = { ucretKurus: nn(r.ucret_kurus), performans: Number(r.performans), elleKurus: nn(r.elle_kurus) };
      return { ...k, personelId: Number(r.personel_id), ad: r.ad as string, sicilNo: r.sicil_no as string | null, firmaId: Number(r.firma_id), firmaKod: r.firma_kod as string, birim: r.birim as LokasyonBirim | null, lokasyon: r.lokasyon as string | null, gorev: r.gorev as string | null, notu: r.notu as string | null, tutarKurus: primCalismaTutari(c, k), oneri: r.oneri as PrimCalismaKisisi["oneri"] };
    });
    const say = (d: string) => ks.filter((k) => k.oneri === d).length;
    return { ...c, kisiler: ks, kisiSayisi: ks.length, eksikSayisi: ks.filter((k) => k.tutarKurus === null).length, toplamKurus: ks.reduce((t, k) => t + (k.tutarKurus ?? 0), 0), oneri: { bekleyen: say("onerildi"), onayli: say("onaylandi"), reddedilen: say("reddedildi") + say("geri_alindi") } };
  });
}
const listele = async (q: Q, tur: PrimCalismaTuru): Promise<PrimCalismaOzeti[]> => (await oku(q, "tur = $1", tur)).map(({ kisiler: _k, ...o }) => o);

/** Karşılama ekranındaki bloklar için türün özeti. */
export async function calismaOzeti(q: Q, tur: PrimCalismaTuru): Promise<{ calismaSayisi: number; sonDonem: { yil: number; ay: number } | null; toplamKurus: number; kisiSayisi: number }> {
  const l = await listele(q, tur), son = l[0] ? { yil: l[0].yil, ay: l[0].ay } : null, s = l.filter((c) => c.yil === son?.yil && c.ay === son.ay);
  return { calismaSayisi: l.length, sonDonem: son, toplamKurus: s.reduce((t, c) => t + c.toplamKurus, 0), kisiSayisi: s.reduce((t, c) => t + c.kisiSayisi, 0) };
}

/**
 * "Net ücretin yüzdesi" için kişinin çalışma ayındaki net aylık ücreti: önce o ayın bordrosu, bordroda yoksa kart. Brüt ya da günlük ücretlide null.
 * Yalnız kayıtlı ücretten farklı olanlar döner.
 */
async function ucretFarklari(q: Istemci, id: number, yil: number, ay: number): Promise<Array<{ personelId: number; eski: number | null; yeni: number | null }>> {
  const l = (await q.query<{ personel_id: number; firma_id: number; ucret_kurus: number | null; kart: number | null }>(
    `SELECT k.personel_id, k.firma_id, k.ucret_kurus, CASE WHEN p.tahakkuk_sekli = 'NET' AND p.ucret_sekli = 'AYLIK' AND p.ucret_kurus > 0 THEN p.ucret_kurus END AS kart
       FROM prim_ozel_kisi k JOIN personel p ON p.id = k.personel_id WHERE k.calisma_id = $1`, [id])).rows;
  const bordro = new Map<number, number | null>();
  for (const f of new Set(l.map((x) => Number(x.firma_id))))
    for (const s of (await bordroGetir(q, f, yil, ay)).satirlar) if (s.istihdamId === null) bordro.set(s.personelId, s.tahakkukSekli === "NET" && s.ucretSekli === "AYLIK" && s.ucretKurus ? s.ucretKurus : null);
  return l.map((x) => { const p = Number(x.personel_id); return { personelId: p, eski: nn(x.ucret_kurus), yeni: bordro.has(p) ? bordro.get(p)! : nn(x.kart) }; }).filter((x) => x.eski !== x.yeni);
}
async function ucretleriYaz(q: Istemci, id: number, l: Awaited<ReturnType<typeof ucretFarklari>>): Promise<void> {
  if (l.length) await q.query("UPDATE prim_ozel_kisi k SET ucret_kurus = x.yeni FROM unnest($2::bigint[], $3::bigint[]) AS x(pid, yeni) WHERE k.calisma_id = $1 AND k.personel_id = x.pid", [id, l.map((x) => x.personelId), l.map((x) => x.yeni)]);
}

/** Çalışmayı değiştiren her işlem: kilitler, işi yapar, durumu taslağa çeker, denetim izi yazar. */
const degistir = <T>(c: Ctx, id: number, olay: string, is: (q: Istemci, k: Awaited<ReturnType<typeof bul>>, y: Yapan) => Promise<{ sonuc: T; yeni: Record<string, unknown> | null; eski?: Record<string, unknown> }>): Promise<T> => {
  const y = kapi(c);
  return islem(c.db, async (q) => {
    const r = await is(q, await bul(q, id, true), y);
    if (r.yeni) {
      // Eski tutarla onaylanmasın: bekleyen öneri aynı işlemde düşer, çalışma yeniden gönderilir
      const dusen = await oneriGeriCek(q, PRIM_CALISMA_MODULU, id, y);
      if (dusen) r.yeni = { ...r.yeni, dusenOneri: dusen };
      await q.query("UPDATE prim_ozel_calisma SET durum = 'TASLAK', guncelleme = now() WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "GÜNCELLE", olay, eski: r.eski, yeni: r.yeni, ip: y.ip });
    }
    return r.sonuc;
  });
};

export const primCalismaKanallari = {
  liste: async (c: Ctx, a: unknown[]): Promise<PrimCalismaOzeti[]> => { kapi(c); return listele(c.db as Havuz, dogrula(z.tuple([turT]), a)[0]); },
  getir: async (c: Ctx, a: unknown[]): Promise<PrimCalismasi> => { kapi(c); const [id] = dogrula(z.tuple([idT]), a); await bul(c.db as Havuz, id); return (await oku(c.db as Havuz, "id = $1", id))[0]!; },

  async kaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [id, g] = dogrula(z.tuple([idT.nullable(), girdiT]), a);
    const y = kapi(c), deger = [g.ad, g.yil, g.ay, g.yontem, g.sabitKurus, g.maasYuzde, g.aciklama];
    const ayni = async (q: Q) => { if ((await q.query("SELECT 1 FROM prim_ozel_calisma WHERE tur = $1 AND yil = $2 AND ay = $3 AND ad = $4 AND id IS DISTINCT FROM $5", [g.tur, g.yil, g.ay, g.ad, id])).rowCount) throw new HttpHatasi(409, "cakisma", "Bu ayda aynı adla çalışma var"); };
    if (id !== null) return degistir(c, id, "PRIM_CALISMA", async (q, k) => {
      if (k.tur !== g.tur) throw new HttpHatasi(422, "gecersiz-girdi", "Çalışmanın türü değiştirilemez");
      if ((k.yil !== g.yil || k.ay !== g.ay) && k.surum > 0) throw new HttpHatasi(409, "gonderildi", "Bordroya gönderilmiş çalışmanın ayı değiştirilemez; yeni çalışma açın");
      if ((k.yil !== g.yil || k.ay !== g.ay) && (await q.query("SELECT 1 FROM prim_ozel_kisi WHERE calisma_id = $1 LIMIT 1", [id])).rowCount) throw new HttpHatasi(409, "kisi-var", "Listede kişi varken ay değiştirilemez (o ayda çalışanlar farklıdır). Önce kişileri çıkarın ya da yeni çalışma açın");
      await ayni(q);
      await q.query("UPDATE prim_ozel_calisma SET ad = $2, yil = $3, ay = $4, yontem = $5, sabit_kurus = $6, maas_yuzde = $7, aciklama = $8 WHERE id = $1", [id, ...deger]);
      return { sonuc: id, eski: k, yeni: g };
    });
    return islem(c.db, async (q) => {
      await ayni(q);
      const yeni = Number((await q.query<{ id: number }>("INSERT INTO prim_ozel_calisma (tur, ad, yil, ay, yontem, sabit_kurus, maas_yuzde, aciklama, olusturan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", [g.tur, ...deger, y.kullanici])).rows[0]!.id);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: yeni, islem: "EKLE", yeni: g, ip: y.ip });
      return yeni;
    });
  },

  async sil(c: Ctx, a: unknown[]): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a), y = kapi(c);
    await islem(c.db, async (q) => {
      const k = await bul(q, id, true);
      if ((await q.query("SELECT 1 FROM modul_onerisi WHERE kaynak_modul = $1 AND kaynak_id = $2 AND durum = 'onaylandi' LIMIT 1", [PRIM_CALISMA_MODULU, id])).rowCount) throw new HttpHatasi(409, "onayli-oneri", "Bu çalışmadan bordroya onaylanmış tutar var. Önce Aylık Bordro'da onayı geri alın.");
      const kisiler = (await q.query("SELECT personel_id, firma_id, ucret_kurus, performans, elle_kurus, notu FROM prim_ozel_kisi WHERE calisma_id = $1", [id])).rows;
      await oneriGeriCek(q, PRIM_CALISMA_MODULU, id, y);
      await q.query("DELETE FROM prim_ozel_calisma WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "SİL", eski: { ...k, kisiler }, ip: y.ip });
    });
    return null;
  },

  /** O ayda çalışan ve kapsama uyan, listede olmayan kişileri ekler. Ay içinde firma değiştiren kişi bir kez, son kartıyla eklenir (AÇIK: bölünür mü). Merkez – Depo çalışmasında yalnız merkez ve depo lokasyonları. */
  kisiEkle: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id, kapsam] = dogrula(z.tuple([idT, kapsamT]), a);
    return degistir(c, id, "KISI_EKLENDI", async (q, k) => {
      const [bas, son] = aySiniri(k.yil, k.ay), lok = k.tur === "MERKEZ_DEPO" ? await merkezDepoLokasyonlari(q) : null;
      const r = await q.query<{ personel_id: number }>(
        `INSERT INTO prim_ozel_kisi (calisma_id, personel_id, firma_id, ucret_kurus)
         SELECT DISTINCT ON (COALESCE(p.kisi_id, -p.id)) $1::bigint, p.id, p.firma_id, CASE WHEN p.tahakkuk_sekli = 'NET' AND p.ucret_sekli = 'AYLIK' AND p.ucret_kurus > 0 THEN p.ucret_kurus END
           FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
          WHERE p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date) AND ($4::bigint[] IS NULL OR p.lokasyon_id = ANY($4::bigint[]))
            AND ($5::bigint IS NULL OR p.firma_id = $5) AND ($6::text IS NULL OR COALESCE(l.birim, 'DİĞER') = $6) AND COALESCE(p.kidem_baslangic, p.ise_giris) + make_interval(months => $7) <= $3::date
            AND NOT EXISTS (SELECT 1 FROM prim_ozel_kisi v JOIN personel vp ON vp.id = v.personel_id WHERE v.calisma_id = $1 AND vp.kisi_id = p.kisi_id)
          ORDER BY COALESCE(p.kisi_id, -p.id), p.ise_giris DESC, p.id DESC
         ON CONFLICT DO NOTHING RETURNING personel_id`, [id, bas, son, lok, kapsam.firmaId, kapsam.birim, kapsam.kidemAy]);
      if (r.rowCount) { const yeniler = new Set(r.rows.map((x) => Number(x.personel_id))); await ucretleriYaz(q, id, (await ucretFarklari(q, id, k.yil, k.ay)).filter((x) => yeniler.has(x.personelId))); }
      return { sonuc: r.rowCount ?? 0, yeni: r.rowCount ? { kapsam, personelIdler: r.rows.map((x) => Number(x.personel_id)) } : null };
    });
  },

  /** Listedeki ücretleri çalışma ayının bordrosundan yeniler; değişen kişi sayısını döner. */
  ucretYenile: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id] = dogrula(z.tuple([idT]), a);
    return degistir(c, id, "UCRET_YENILENDI", async (q, k) => {
      const l = await ucretFarklari(q, id, k.yil, k.ay);
      await ucretleriYaz(q, id, l);
      return { sonuc: l.length, eski: { kisiler: l.map((x) => ({ personelId: x.personelId, ucret_kurus: x.eski })) }, yeni: l.length ? { kisiler: l.map((x) => ({ personelId: x.personelId, ucret_kurus: x.yeni })) } : null };
    });
  },

  kisiYaz: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id, idler, d] = dogrula(z.tuple([idT, idlerT, degisimT]), a);
    return degistir(c, id, "KISI_DEGISTI", async (q) => {
      const eski = (await q.query<{ personel_id: number; performans: number; elle_kurus: number | null; notu: string | null }>("SELECT personel_id, performans, elle_kurus, notu FROM prim_ozel_kisi WHERE calisma_id = $1 AND personel_id = ANY($2::bigint[]) FOR UPDATE", [id, idler])).rows;
      if (eski.length !== new Set(idler).size) throw new HttpHatasi(404, "bulunamadi", "Kişi bu çalışmada yok; listeyi yenileyin");
      await q.query("UPDATE prim_ozel_kisi SET performans = COALESCE($3, performans), elle_kurus = CASE WHEN $4 THEN $5::bigint ELSE elle_kurus END, notu = CASE WHEN $6 THEN $7::text ELSE notu END WHERE calisma_id = $1 AND personel_id = ANY($2::bigint[])",
        [id, idler, d.performans ?? null, d.elleKurus !== undefined, d.elleKurus ?? null, d.notu !== undefined, d.notu || null]);
      return { sonuc: eski.length, eski: { kisiler: eski }, yeni: { personelIdler: idler, ...d } };
    });
  },

  kisiCikar: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id, idler] = dogrula(z.tuple([idT, idlerT]), a);
    return degistir(c, id, "KISI_CIKARILDI", async (q) => {
      const r = (await q.query("DELETE FROM prim_ozel_kisi WHERE calisma_id = $1 AND personel_id = ANY($2::bigint[]) RETURNING personel_id, performans, elle_kurus, notu", [id, idler])).rows;
      return { sonuc: r.length, eski: { kisiler: r }, yeni: r.length ? { cikarilan: r.length } : null };
    });
  },

  /** Net tutarları bordroya önerir. Aynı kişi aynı ayda aynı kalemle iki çalışmada olamaz (biri öbürünün yerine geçerdi). */
  async gonder(c: Ctx, a: unknown[]): Promise<{ onerilen: number; degismeyen: number; toplamKurus: number }> {
    const [id] = dogrula(z.tuple([idT]), a), y = kapi(c);
    return islem(c.db, async (q) => {
      const { surum } = await bul(q, id, true), k = (await oku(q, "id = $1", id))[0]!, kalem = PRIM_CALISMA_KALEMI[k.tur];
      if (k.yontem === "MAAS") {
        const elle = new Set(k.kisiler.filter((x) => x.elleKurus !== null).map((x) => x.personelId)), fark = (await ucretFarklari(q, id, k.yil, k.ay)).filter((x) => !elle.has(x.personelId));
        if (fark.length) throw new HttpHatasi(409, "ucret-degisti", `${fark.length} kişinin ücreti listeye eklendikten sonra değişmiş. "Ücretleri yenile" ile güncelleyip yeniden gönderin.`);
      }
      if (k.eksikSayisi) throw new HttpHatasi(422, "eksik-veri", `${k.eksikSayisi} kişinin tutarı belli değil (ücreti brüt ya da günlük); tutarlarını elle yazın`);
      await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${PRIM_CALISMA_MODULU}|${k.yil}|${k.ay}`]);
      const hedef = k.kisiler.filter((x) => x.tutarKurus! > 0).map((x) => ({ firmaId: x.firmaId, personelId: x.personelId, kalem, netKurus: x.tutarKurus!, dokumBaglantisi: `prim-calisma:${id}` }));
      const cift = (await q.query<{ ad: string; calisma: string }>(
        `SELECT DISTINCT p.ad || ' ' || p.soyad AS ad, c.ad AS calisma FROM modul_onerisi o JOIN prim_ozel_calisma c ON c.id = o.kaynak_id JOIN personel p ON p.id = o.personel_id
          WHERE o.kaynak_modul = $1 AND o.kaynak_id <> $2 AND o.yil = $3 AND o.ay = $4 AND o.kalem = $5 AND (o.durum = 'onerildi' OR (o.durum = 'onaylandi' AND o.net_kurus > 0)) AND COALESCE(p.kisi_id, -p.id) IN (SELECT COALESCE(kisi_id, -id) FROM personel WHERE id = ANY($6::bigint[])) ORDER BY 1`,
        [PRIM_CALISMA_MODULU, id, k.yil, k.ay, kalem, hedef.map((h) => h.personelId)])).rows;
      if (cift.length) throw new HttpHatasi(409, "cift-calisma", `${cift.length} kişi bu ay başka bir çalışmayla da ${kalem} almış: ${cift.slice(0, 3).map((x) => `${x.ad} (${x.calisma})`).join(", ")}. Kişiyi birinden çıkarın.`);
      const onayli = (await q.query<{ firma_id: number; personel_id: number; kalem: string; net_kurus: number }>("SELECT firma_id, personel_id, kalem, net_kurus FROM modul_onerisi WHERE kaynak_modul = $1 AND kaynak_id = $2 AND durum = 'onaylandi'", [PRIM_CALISMA_MODULU, id])).rows
        .map((o) => ({ firmaId: Number(o.firma_id), personelId: Number(o.personel_id), kalem: o.kalem, netKurus: Number(o.net_kurus) }));
      const gonder = degisenOneriler(hedef, onayli);
      if (!hedef.length && !gonder.length) throw new HttpHatasi(422, "bos-calisma", "Tutarı olan kişi yok");
      const onerilen = await oner(q, { modul: PRIM_CALISMA_MODULU, id, surum: surum + 1 }, gonder.map((g) => ({ ...g, yil: k.yil, ay: k.ay })), y);
      await q.query("UPDATE prim_ozel_calisma SET surum = $2, durum = 'GÖNDERİLDİ', guncelleme = now() WHERE id = $1", [id, surum + 1]);
      await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_ozel_calisma", kayitId: id, islem: "GÜNCELLE", olay: "BORDROYA_ONERILDI", eski: { surum, durum: k.durum }, yeni: { surum: surum + 1, durum: "GÖNDERİLDİ", onerilen }, ip: y.ip });
      return { onerilen, degismeyen: hedef.length - gonder.filter((g) => g.netKurus > 0).length, toplamKurus: hedef.reduce((t, h) => t + h.netKurus, 0) };
    });
  },
  geriCek: async (c: Ctx, a: unknown[]): Promise<number> => {
    const [id] = dogrula(z.tuple([idT]), a);
    return degistir(c, id, "ONERI_GERI_CEKILDI", async (q, _k, y) => { const n = await oneriGeriCek(q, PRIM_CALISMA_MODULU, id, y); return { sonuc: n, yeni: n ? { geriCekilen: n } : null }; });
  },
};

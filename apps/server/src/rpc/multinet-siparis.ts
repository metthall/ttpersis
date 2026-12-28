/**
 * Multinet ek yüklemeleri, sipariş/fatura takibi, bakiye raporu okuma ve tarife girişi (`yemek:ek*`, `yemek:siparis*`; yalnız sunucu, PG göçü 0036).
 *  - Ek yükleme kişi × ay × türdür; öneridir, onaylanınca bakiye defterine türüyle yazılır. Bordroya yansımaz.
 *  - FARK önerisi: onaylı ana yükleme, ayın bugünkü tarifesiyle yeniden hesaplanıp eksik kalan bulunur (onay anındaki gün ve bölge kullanılır).
 *  - Sipariş ve fatura Multinet portalından elle girilir; onaylı listeyle tür tür karşılaştırılır.
 *  - Bakiye raporu saklanmaz: kartta muhasebenin benzin yüklemesi de durduğu için mahsup buradan yazılmaz, yalnız gösterilir.
 */
import { islem, type Istemci } from "@bordro/db-pg";
import type { IceKaynak, MultinetBakiyeRaporu, MultinetSiparis, MultinetSiparisOzeti, YemekEkSatiri, YemekEkTuru } from "@bordro/db/tipler";
import { bosMu, hucreCoz } from "@bordro/db/ice-alanlar";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { dogrula, excelUret, firmaKapisi, idT, ayT, yilT, kartAnahtari, kartlaraDagit, SICIL_BASLIK, sutunBul, type KartGrubu } from "./multinet-kart.js";
import { yuklemeKimligi } from "./pdks.js";
import { tarifeBul, tarifeListe, yolHesapla } from "./yemek.js";

const EK_TURLERI = ["FARK", "EK", "LIMIT", "PRIM", "HAFTASONU", "MAGAZACILIK_GUNU", "GUN_TAMAMLAMA", "IL_DISI"] as const satisfies readonly YemekEkTuru[];
const ekTurT = z.enum(EK_TURLERI), kurusT = z.number().int().min(0).max(100_000_000_000), tarihT = z.iso.date(), idlerT = z.array(idT).min(1).max(5000);
const n = (v: unknown): number => Number(v);
const BAKIYE_ALANI = { alan: "bakiye", ad: "Bakiye", tip: "tutar", eksiOlur: true } as const;

const ekGirdiT = z.object({
  tur: ekTurT, personelIdler: idlerT, gun: z.number().int().min(1).max(366).nullable(), gunlukKurus: kurusT.nullable(), tutarKurus: kurusT.nullable(), aciklama: z.string().trim().max(300),
}).refine((g) => (g.gun !== null && !!g.gunlukKurus) !== !!g.tutarKurus, "gün ve günlük tutar ya da toplam tutar girin");
const siparisT = z.object({
  id: idT.nullable(), yil: yilT, ay: ayT, tur: z.enum(["ANA", ...EK_TURLERI]), siparisNo: z.string().trim().min(1, "sipariş numarası girin").max(60), siparisTarihi: tarihT, aktifTarihi: tarihT.nullable(),
  tutarKurus: kurusT.min(1, "sipariş tutarı girin"), aciklama: z.string().trim().max(300), faturaNo: z.string().trim().max(60), faturaTarihi: tarihT.nullable(), faturaKurus: kurusT.nullable(), odenenKurus: kurusT.nullable(),
});
const tarifeT = z.object({
  kalem: z.enum(["YEMEK", "YOL"]), grup: z.enum(["", "MAGAZA", "MERKEZ_DEPO"]), bolge: z.enum(["", "ISTANBUL", "ANKARA", "IZMIR", "BURSA"]), gecerlilikBas: tarihT.refine((t) => t.endsWith("-01"), "tarife ayın ilk gününde başlar"),
  gunlukKurus: kurusT, ustSinirKurus: kurusT.nullable(), sabitKurus: kurusT.nullable(), tamAyGun: z.number().int().min(1).max(31).nullable(), kapsam: z.string().trim().max(300),
}).refine((t) => (t.kalem === "YEMEK" ? t.grup !== "" && t.bolge === "" : t.grup === "" && t.bolge !== ""), "kalem ile grup/bölge uyuşmuyor").refine((t) => t.gunlukKurus > 0 || !!t.sabitKurus, "tutar girin");

async function ekler(q: Pick<Istemci, "query">, firmaId: number, yil: number, ay: number): Promise<YemekEkSatiri[]> {
  return (await q.query<{ id: number; personel_id: number; ad: string; sicil_no: string | null; tur: YemekEkTuru; gun: number | null; gunluk_kurus: number | null; tutar_kurus: number; aciklama: string; durum: "ONERI" | "ONAYLI"; kaydeden: string }>(
    `SELECT e.*, p.ad || ' ' || p.soyad AS ad, p.sicil_no FROM multinet_ek e JOIN personel p ON p.id = e.personel_id
      WHERE e.firma_id = $1 AND e.yil = $2 AND e.ay = $3 ORDER BY e.tur, p.ad COLLATE "C", p.soyad COLLATE "C", e.id`, [firmaId, yil, ay])).rows
    .map((r) => ({ id: n(r.id), personelId: n(r.personel_id), ad: r.ad, sicilNo: r.sicil_no, tur: r.tur, gun: r.gun, gunlukKurus: r.gunluk_kurus === null ? null : n(r.gunluk_kurus), tutarKurus: n(r.tutar_kurus), aciklama: r.aciklama, durum: r.durum, kaydeden: r.kaydeden }));
}

/** Kişinin ay × tür defter satırı = onaylı ek yüklemelerinin toplamı. */
async function deftereYaz(q: Istemci, l: Array<{ personel_id: number; yil: number; ay: number; tur: string }>): Promise<void> {
  for (const x of new Map(l.map((r) => [`${r.personel_id}|${r.yil}|${r.ay}|${r.tur}`, r])).values()) {
    const p = [x.personel_id, x.yil, x.ay, x.tur], t = n((await q.query<{ t: string }>("SELECT COALESCE(SUM(tutar_kurus), 0) AS t FROM multinet_ek WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND tur = $4 AND durum = 'ONAYLI'", p)).rows[0]!.t);
    if (t) await q.query("INSERT INTO yemek_bakiye_hareketi (personel_id, yil, ay, kaynak, yuklenen_kurus) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (personel_id, yil, ay, kaynak) DO UPDATE SET yuklenen_kurus = EXCLUDED.yuklenen_kurus", [...p, t]);
    else await q.query("DELETE FROM yemek_bakiye_hareketi WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND kaynak = $4", p);
  }
}

export const multinetSiparisKanallari = {
  async ekler(c: Ctx, a: unknown[]): Promise<YemekEkSatiri[]> {
    const [f, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    firmaKapisi(c.kimlik!, f);
    return ekler(c.db, f, yil, ay);
  },
  /** Seçilen herkese aynı ek yükleme: gün × günlük tutar ya da sabit tutar. */
  async ekEkle(c: Ctx, a: unknown[]): Promise<{ eklenen: number; toplamKurus: number }> {
    const [f, yil, ay, g] = dogrula(z.tuple([idT, yilT, ayT, ekGirdiT]), a), k = c.kimlik!, idler = [...new Set(g.personelIdler)];
    firmaKapisi(k, f);
    const tutar = g.gun !== null ? g.gun * g.gunlukKurus! : g.tutarKurus!;
    return islem(c.db, async (q) => {
      if (n((await q.query<{ n: string }>("SELECT COUNT(*) AS n FROM personel WHERE firma_id = $1 AND id = ANY($2)", [f, idler])).rows[0]!.n) !== idler.length) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen kişilerden bazıları bu firmada yok");
      await q.query("INSERT INTO multinet_ek (firma_id, personel_id, yil, ay, tur, gun, gunluk_kurus, tutar_kurus, aciklama, kaydeden) SELECT $1, unnest($2::bigint[]), $3, $4, $5, $6, $7, $8, $9, $10",
        [f, idler, yil, ay, g.tur, g.gun, g.gun !== null ? g.gunlukKurus : null, tutar, g.aciklama, k.kullaniciAdi]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_ek", kayitId: f, islem: "EKLE", yeni: { yil, ay, tur: g.tur, personelIdler: idler, kisiBasiKurus: tutar, aciklama: g.aciklama }, ip: c.ip });
      return { eklenen: idler.length, toplamKurus: tutar * idler.length };
    });
  },
  async ekSil(c: Ctx, a: unknown[]): Promise<number> {
    const [f, idler] = dogrula(z.tuple([idT, idlerT]), a), k = c.kimlik!;
    firmaKapisi(k, f);
    return islem(c.db, async (q) => {
      const l = (await q.query("DELETE FROM multinet_ek WHERE firma_id = $1 AND id = ANY($2) AND durum = 'ONERI' RETURNING id, personel_id, yil, ay, tur, tutar_kurus", [f, idler])).rows;
      if (!l.length) throw new HttpHatasi(409, "onayli", "Onaylı ek yükleme silinmez; önce onayı geri alın");
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_ek", kayitId: f, islem: "SİL", eski: { silinen: l }, ip: c.ip });
      return l.length;
    });
  },
  async ekOnayla(c: Ctx, a: unknown[]): Promise<number> {
    const [f, idler, onay] = dogrula(z.tuple([idT, idlerT, z.boolean()]), a), k = c.kimlik!;
    firmaKapisi(k, f);
    return islem(c.db, async (q) => {
      const l = (await q.query<{ id: number; personel_id: number; yil: number; ay: number; tur: string; tutar_kurus: number }>(
        "UPDATE multinet_ek SET durum = $3, onay_zamani = CASE WHEN $3 = 'ONAYLI' THEN now() END WHERE firma_id = $1 AND id = ANY($2) AND durum <> $3 RETURNING id, personel_id, yil, ay, tur, tutar_kurus", [f, idler, onay ? "ONAYLI" : "ONERI"])).rows;
      if (!l.length) return 0;
      await deftereYaz(q, l);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_ek", kayitId: f, islem: "GÜNCELLE", olay: onay ? "MULTINET_EK_ONAY" : "MULTINET_EK_ONAY_GERI", yeni: { satirlar: l }, ip: c.ip });
      return l.length;
    });
  },
  /** Onaylı ana yüklemesi bugünkü tarifeden az kalanlara FARK önerir; daha önce yazılmış farklar düşülür. */
  async farkOner(c: Ctx, a: unknown[]): Promise<{ eklenen: number; toplamKurus: number }> {
    const [f, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a), k = c.kimlik!, ilk = `${yil}-${String(ay).padStart(2, "0")}-01`;
    firmaKapisi(k, f);
    return islem(c.db, async (q) => {
      await q.query("SELECT pg_advisory_xact_lock(hashtext('multinet_fark'), $1::int)", [f]);
      const tarifeler = await tarifeListe(q);
      const l = (await q.query<{ personel_id: number; grup: "MAGAZA" | "MERKEZ_DEPO"; fiili_gun: number; yol_bolge: string; yol_gun: number; toplam_kurus: number; lokasyon: string | null; fark: string }>(
        `SELECT y.*, l.ad AS lokasyon, (SELECT COALESCE(SUM(tutar_kurus), 0) FROM multinet_ek e WHERE e.personel_id = y.personel_id AND e.yil = y.yil AND e.ay = y.ay AND e.tur = 'FARK') AS fark
           FROM yemek_yukleme y JOIN personel p ON p.id = y.personel_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE y.firma_id = $1 AND y.yil = $2 AND y.ay = $3 AND y.durum = 'ONAYLI'`, [f, yil, ay])).rows;
      const eklenen: Array<[number, number]> = [];
      for (const r of l) {
        const y = tarifeBul(tarifeler, "YEMEK", r.grup, "", ilk), yol = r.yol_bolge ? tarifeBul(tarifeler, "YOL", "", r.yol_bolge, ilk) : null;
        const olmali = (r.grup === "MAGAZA" ? (y?.gunlukKurus ?? 0) * r.fiili_gun : (y?.sabitKurus ?? 0)) + (yol ? yolHesapla(yol, r.yol_gun, r.lokasyon) : 0), fark = olmali - n(r.toplam_kurus) - n(r.fark);
        if (fark > 0) eklenen.push([n(r.personel_id), fark]);
      }
      if (!eklenen.length) return { eklenen: 0, toplamKurus: 0 };
      await q.query("INSERT INTO multinet_ek (firma_id, personel_id, yil, ay, tur, tutar_kurus, aciklama, kaydeden) SELECT $1, x.p, $4, $5, 'FARK', x.t, 'Tarife farkı', $6 FROM unnest($2::bigint[], $3::bigint[]) AS x(p, t)", [f, eklenen.map((x) => x[0]), eklenen.map((x) => x[1]), yil, ay, k.kullaniciAdi]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_ek", kayitId: f, islem: "EKLE", olay: "MULTINET_FARK_ONERI", yeni: { yil, ay, kisiler: eklenen }, ip: c.ip });
      return { eklenen: eklenen.length, toplamKurus: eklenen.reduce((t, x) => t + x[1], 0) };
    });
  },
  /** Bir türün onaylı ek yüklemelerinden Multinet KartYukleme dosyası. */
  async ekExcel(c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string }> {
    const [f, yil, ay, tur] = dogrula(z.tuple([idT, yilT, ayT, ekTurT]), a), k = c.kimlik!, gruplar = new Map<string, KartGrubu>();
    firmaKapisi(k, f);
    for (const r of (await c.db.query<{ personel_id: number; kisi_id: number | null; ad: string; sicil_no: string | null; tutar_kurus: number }>(
      `SELECT e.personel_id, p.kisi_id, p.ad || ' ' || p.soyad AS ad, p.sicil_no, e.tutar_kurus FROM multinet_ek e JOIN personel p ON p.id = e.personel_id
        WHERE e.firma_id = $1 AND e.yil = $2 AND e.ay = $3 AND e.tur = $4 AND e.durum = 'ONAYLI' ORDER BY p.ad COLLATE "C", p.soyad COLLATE "C", p.id`, [f, yil, ay, tur])).rows) {
      const s = kartAnahtari(r.kisi_id, n(r.personel_id)), g = gruplar.get(s) ?? { personelId: n(r.personel_id), ad: r.ad, sicilNo: r.sicil_no, tutar: 0 };
      g.tutar += n(r.tutar_kurus); gruplar.set(s, g);
    }
    if (!gruplar.size) throw new HttpHatasi(422, "onayli-yok", "Bu türde onaylı ek yükleme yok");
    const { kalemler, sorunlar } = await kartlaraDagit(c.db, f, gruplar);
    if (sorunlar.length) throw new HttpHatasi(409, "kart-sorunu", `${sorunlar.length} kişide kart numarası sorunu var, dosya üretilmedi: ${sorunlar.slice(0, 5).map((s) => s.ad).join(", ")}${sorunlar.length > 5 ? "…" : ""}`, { sorunlar });
    const kisa = (await c.db.query<{ kisa_kod: string | null }>("SELECT kisa_kod FROM firma WHERE id = $1", [f])).rows[0]?.kisa_kod, veri = await excelUret(kalemler);
    await islem(c.db, (q) => denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_ek", kayitId: f, islem: "EKLE", olay: "MULTINET_EXCEL_INDIR", yeni: { yil, ay, tur, kisi: kalemler.length, toplamKurus: kalemler.reduce((t, x) => t + x.kurus, 0) }, ip: c.ip }));
    return { dosyaAdi: `01.${String(ay).padStart(2, "0")}.${yil} Multinet${kisa ? ` ${kisa}` : ""} ${tur}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: veri.toString("base64") };
  },

  async siparisler(c: Ctx, a: unknown[]): Promise<MultinetSiparisOzeti> {
    const [f, yil] = dogrula(z.tuple([idT, yilT]), a);
    firmaKapisi(c.kimlik!, f);
    const siparisler = (await c.db.query<Record<string, unknown>>("SELECT * FROM multinet_siparis WHERE firma_id = $1 AND yil = $2 ORDER BY ay DESC, siparis_tarihi DESC, id DESC", [f, yil])).rows.map((r) => ({
      id: n(r.id), yil: n(r.yil), ay: n(r.ay), tur: r.tur as MultinetSiparis["tur"], siparisNo: String(r.siparis_no), siparisTarihi: String(r.siparis_tarihi), aktifTarihi: r.aktif_tarihi as string | null, tutarKurus: n(r.tutar_kurus),
      aciklama: String(r.aciklama), faturaNo: String(r.fatura_no), faturaTarihi: r.fatura_tarihi as string | null, faturaKurus: r.fatura_kurus === null ? null : n(r.fatura_kurus), odenenKurus: r.odenen_kurus === null ? null : n(r.odenen_kurus),
    }));
    const listeler = (await c.db.query<{ ay: number; tur: MultinetSiparis["tur"]; kurus: string }>(
      `SELECT ay, 'ANA' AS tur, SUM(yuklenecek_kurus) AS kurus FROM yemek_yukleme WHERE firma_id = $1 AND yil = $2 AND durum = 'ONAYLI' GROUP BY ay
       UNION ALL SELECT ay, tur, SUM(tutar_kurus) FROM multinet_ek WHERE firma_id = $1 AND yil = $2 AND durum = 'ONAYLI' GROUP BY ay, tur`, [f, yil])).rows.map((r) => ({ ay: r.ay, tur: r.tur, kurus: n(r.kurus) }));
    return { siparisler, listeler };
  },
  async siparisKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const [f, s] = dogrula(z.tuple([idT, siparisT]), a), k = c.kimlik!;
    firmaKapisi(k, f);
    return islem(c.db, async (q) => {
      if ((await q.query("SELECT 1 FROM multinet_siparis WHERE firma_id = $1 AND siparis_no = $2 AND id <> $3", [f, s.siparisNo, s.id ?? 0])).rowCount) throw new HttpHatasi(409, "zaten-var", "Bu sipariş numarası zaten kayıtlı");
      const eski = s.id ? (await q.query("SELECT * FROM multinet_siparis WHERE id = $1 AND firma_id = $2 FOR UPDATE", [s.id, f])).rows[0] : undefined;
      if (s.id && !eski) throw new HttpHatasi(404, "bulunamadi", "Sipariş bulunamadı; ekranı yenileyin");
      const p = [f, s.yil, s.ay, s.tur, s.siparisNo, s.siparisTarihi, s.aktifTarihi, s.tutarKurus, s.aciklama, s.faturaNo, s.faturaTarihi, s.faturaKurus, s.odenenKurus, k.kullaniciAdi];
      const sutun = "firma_id, yil, ay, tur, siparis_no, siparis_tarihi, aktif_tarihi, tutar_kurus, aciklama, fatura_no, fatura_tarihi, fatura_kurus, odenen_kurus, kaydeden", deger = p.map((_, i) => `$${i + 1}`).join(", ");
      const id = n((await q.query<{ id: number }>(s.id ? `UPDATE multinet_siparis SET (${sutun}) = (${deger}), zaman = now() WHERE id = $${p.length + 1} RETURNING id` : `INSERT INTO multinet_siparis (${sutun}) VALUES (${deger}) RETURNING id`, s.id ? [...p, s.id] : p)).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_siparis", kayitId: id, islem: s.id ? "GÜNCELLE" : "EKLE", eski, yeni: s, ip: c.ip });
      return id;
    });
  },
  async siparisSil(c: Ctx, a: unknown[]): Promise<void> {
    const [f, id] = dogrula(z.tuple([idT, idT]), a), k = c.kimlik!;
    firmaKapisi(k, f);
    await islem(c.db, async (q) => {
      const eski = (await q.query("DELETE FROM multinet_siparis WHERE id = $1 AND firma_id = $2 RETURNING *", [id, f])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Sipariş bulunamadı; ekranı yenileyin");
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "multinet_siparis", kayitId: id, islem: "SİL", eski, ip: c.ip });
    });
  },

  /** Portalın bakiye raporu Excel'i: sicille eşleşir, bizim o yıl yüklediğimizle yan yana döner. Hiçbir şey saklanmaz; kart ve TC sütunları okunmaz. */
  async bakiyeRaporu(c: Ctx, a: unknown[]): Promise<MultinetBakiyeRaporu> {
    const [f, yil, yol] = dogrula(z.tuple([idT, yilT, z.string()]), a), k = c.kimlik!;
    firmaKapisi(k, f);
    const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "multinetBakiye");
    let x: IceKaynak;
    try { x = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: null, baslik_satiri: 1 }, 300_000); } finally { await g.bitir(); }
    const s = sutunBul(x.basliklar, SICIL_BASLIK), b = sutunBul(x.basliklar, ["bakiye", "toplam bakiye", "kullanilabilir bakiye"]), t = sutunBul(x.basliklar, ["son islem", "son islem tarihi"]);
    if (s === null || b === null) throw new HttpHatasi(422, "sutun-yok", "Dosyada 'Sicil No' ve 'Bakiye' sütunları bulunamadı (ilk satır başlık olmalı)");
    const kisiler = new Map((await c.db.query<{ sicil: string; ad: string; ayrildi: boolean; yuklenen: string }>(
      `SELECT TRIM(p.sicil_no) AS sicil, MAX(p.ad || ' ' || p.soyad) AS ad, BOOL_AND(p.isten_cikis IS NOT NULL AND p.isten_cikis < CURRENT_DATE) AS ayrildi, COALESCE(SUM(h.t), 0) AS yuklenen
         FROM personel p LEFT JOIN (SELECT personel_id, SUM(yuklenen_kurus - geri_cekim_kurus) AS t FROM yemek_bakiye_hareketi WHERE yil = $2 GROUP BY personel_id) h ON h.personel_id = p.id
        WHERE p.firma_id = $1 AND TRIM(COALESCE(p.sicil_no, '')) <> '' GROUP BY TRIM(p.sicil_no)`, [f, yil])).rows.map((r) => [r.sicil, r]));
    let okunamayan = 0;
    const satirlar: MultinetBakiyeRaporu["satirlar"] = [];
    for (const r of x.satirlar) {
      const sicil = String(r.h[s] ?? "").trim(), ham = r.h[b] ?? null, p = kisiler.get(sicil);
      if (!sicil && bosMu(ham)) continue;
      const bakiye = bosMu(ham) ? null : hucreCoz(BAKIYE_ALANI, ham);
      if (!sicil || !bakiye?.tamam) { okunamayan++; continue; }
      satirlar.push({ satir: r.no, sicilNo: sicil, ad: p?.ad ?? null, ayrildi: p?.ayrildi ?? false, bakiyeKurus: Number(bakiye.deger), yuklenenKurus: n(p?.yuklenen ?? 0), sonIslem: t === null ? "" : String(r.h[t] ?? "") });
    }
    return { dosya: g.dosyaAdi, okunamayan, satirlar };
  },

  /** Yeni tarihli tarife; aynı ayda başlayan varsa düzeltir. Onaylı yüklemeler değişmez. Tarife bütün firmalar için ortaktır. */
  async tarifeKaydet(c: Ctx, a: unknown[]): Promise<void> {
    const [t] = dogrula(z.tuple([tarifeT]), a), k = c.kimlik!;
    if (!k.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Tarife bütün firmaları etkiler; tüm firmalara yetkili kullanıcı gerekir");
    await islem(c.db, async (q) => {
      const eski = (await q.query("SELECT * FROM yan_hak_tarife WHERE kalem = $1 AND grup = $2 AND bolge = $3 AND gecerlilik_bas = $4 FOR UPDATE", [t.kalem, t.grup, t.bolge, t.gecerlilikBas])).rows[0];
      const id = n((await q.query<{ id: number }>(
        `INSERT INTO yan_hak_tarife (kalem, grup, bolge, gecerlilik_bas, gunluk_kurus, ust_sinir_kurus, sabit_kurus, tam_ay_gun, kapsam) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (kalem, grup, bolge, gecerlilik_bas) DO UPDATE SET gunluk_kurus = EXCLUDED.gunluk_kurus, ust_sinir_kurus = EXCLUDED.ust_sinir_kurus, sabit_kurus = EXCLUDED.sabit_kurus, tam_ay_gun = EXCLUDED.tam_ay_gun, kapsam = EXCLUDED.kapsam RETURNING id`,
        [t.kalem, t.grup, t.bolge, t.gecerlilikBas, t.gunlukKurus, t.ustSinirKurus, t.sabitKurus, t.tamAyGun, t.kapsam])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "yan_hak_tarife", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni: t, ip: c.ip });
    });
  },
};

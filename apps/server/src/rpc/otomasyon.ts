/**
 * Otomasyon kanalları (`otomasyon:*`): akış taslağı, yayımlama, deneme, çalışma geçmişi ve onay kutusu. Motor: ../otomasyon/motor.ts.
 * Yayımlayan kişi akışın sahibi olur ve akış onun yetkisiyle çalışır; onaylanan iş onaylayanın yetkisiyle yapılır.
 * Ücret ve tutarlar `alan.ucret` izni olmayana gönderilmez; çalışma içerikleri akışın gerektirdiği bütün izinleri ister.
 */
import {
  akisiDenetle, dugumAdi, dugumTanimi, gerekenIzinler, istanbulTarihi, ogeleriBirlestir, olayBul, siralama, tetikDugumu, TARIH_KONULARI,
  type AdimKaydi, type AkisCizimi, type AkisDetayi, type AkisOnerisi, type AkisOzeti, type AkisSecenekleri, type CalismaDetayi, type CalismaDurumu, type CalismaHali, type CalismaOzeti,
  type DenemeAdimi, type DenemeSonucu, type GorunenOge, type Girdi, type IsOnizlemesi, type KararSonucu, type Oge, type OneriDurumu,
  sutunlariBilinmez,
} from "@bordro/db/akis";
import { islem, type Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { firmaErisimi, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import { adimCalistir, durMesaji, hataMetni, tamAyarli } from "../otomasyon/adim.js";
import { eskiEylem, uygula } from "../otomasyon/eylemler.js";
import { baglantilar } from "../baglanti/depo.js";
import { alanlariBul, kaynakMi } from "../otomasyon/kaynaklar.js";
import { anOgesi, ilerlet, siradakiIs, tetikSutunlari, yayimla } from "../otomasyon/motor.js";
import { ALAN_KOSULU, cikisOlayi, girisOlayi, icraOlayi, izinOlayi, kilitOlaylari, olayOrnegi, yaklasanlar } from "../otomasyon/olaylar.js";
import { gerek, type Ortam } from "../otomasyon/ortak.js";
import type { Ctx } from "../sunucu.js";
import { acikIzinKumesi } from "../yetki/servis.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const cizimT = z.object({
  nodes: z.array(z.object({
    id: z.string().min(1).max(40), type: z.string().max(20).optional(), position: z.object({ x: z.number(), y: z.number() }).optional(),
    data: z.object({
      tur: z.string().min(1).max(40), ad: z.string().max(80).optional(), ayar: z.record(z.string(), z.unknown()), kapali: z.boolean().optional(), not: z.string().max(2000).optional(),
      hata: z.object({ deneme: z.number().int().min(0).max(10), bekleDk: z.number().min(1).max(1440), sonra: z.enum(["dur", "devam", "dal"]) }).optional(),
    }),
  })).max(200),
  edges: z.array(z.object({ id: z.string().min(1).max(120), source: z.string().max(40), target: z.string().max(40), sourceHandle: z.string().max(40).nullish() })).max(600),
}).refine((v) => JSON.stringify(v).length <= 512 * 1024, "Akış çok büyük");
const akisGirdiT = z.object({ id: idT.optional(), ad: z.string().trim().min(1).max(200), aciklama: z.string().max(2000).nullish(), firmaId: idT.nullable(), taslak: cizimT });
const girdilerT = z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]));

// ---------- Akış erişimi ----------
interface AkisSatiri {
  id: string; ad: string; aciklama: string | null; firma_id: string | null; firma: string | null; sahip_id: string | null; sahip: string | null; surum: number | null; acik: boolean; tetik: string | null; olay: string | null;
  sonraki: Date | null; guncelleme: Date; taslak: AkisCizimi; farkli: boolean; son_id: string | null; son_durum: CalismaHali | null; son_zaman: Date | null; bekleyen: string; hatali: string;
}
const AKIS_SQL = `SELECT a.*, f.kod AS firma, k.ad_soyad AS sahip, COALESCE(a.taslak <> s.cizim, FALSE) AS farkli, c.id AS son_id, c.durum AS son_durum, c.baslangic AS son_zaman,
    (SELECT count(*) FROM otomasyon_onerisi o WHERE o.akis_id = a.id AND o.durum = 'BEKLİYOR') AS bekleyen, (SELECT count(*) FROM otomasyon_calismasi h WHERE h.akis_id = a.id AND h.durum = 'HATA') AS hatali
  FROM otomasyon_akisi a LEFT JOIN firma f ON f.id = a.firma_id LEFT JOIN kullanici k ON k.id = a.sahip_id LEFT JOIN otomasyon_surumu s ON s.akis_id = a.id AND s.no = a.surum
  LEFT JOIN LATERAL (SELECT id, durum, baslangic FROM otomasyon_calismasi x WHERE x.akis_id = a.id ORDER BY x.id DESC LIMIT 1) c ON TRUE`;
const akisCevir = (r: AkisSatiri, k: Kimlik): AkisOzeti => ({
  id: Number(r.id), ad: r.ad, aciklama: r.aciklama, firmaId: r.firma_id === null ? null : Number(r.firma_id), firma: r.firma, sahipId: r.sahip_id === null ? null : Number(r.sahip_id), sahip: r.sahip, benim: Number(r.sahip_id) === k.kullaniciId,
  surum: r.surum, acik: r.acik, tetik: r.tetik, olay: r.olay, sonraki: r.acik ? r.sonraki?.toISOString() ?? null : null, guncelleme: r.guncelleme.toISOString(), taslakFarkli: r.farkli,
  sonCalisma: r.son_id === null ? null : { id: Number(r.son_id), durum: r.son_durum!, zaman: r.son_zaman!.toISOString() }, bekleyen: Number(r.bekleyen), hatali: Number(r.hatali),
});
/** Firması boş akış sahibinin bütün firmalarında çalışır: sahibi ve tüm firmalara erişenler görür. */
const akisGorur = (k: Kimlik, r: { firma_id: string | null; sahip_id: string | null }): boolean => (Number(r.sahip_id) === k.kullaniciId && r.sahip_id !== null) || (r.firma_id === null ? k.tumFirmalar : firmaErisimi(k, Number(r.firma_id)));
async function akisOku(c: Ctx, id: unknown): Promise<AkisSatiri> {
  const r = (await c.db.query<AkisSatiri>(`${AKIS_SQL} WHERE a.id = $1`, [dogrula(idT, id)])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Akış bulunamadı");
  if (!akisGorur(c.kimlik!, r)) throw new HttpHatasi(403, "firma-izni-yok", "Bu akışa erişim izniniz yok");
  return r;
}
const iz = (c: Ctx, id: number, olay: string, eski: unknown, yeni: unknown, islemi: "EKLE" | "GÜNCELLE" | "SİL" = "GÜNCELLE", tablo = "otomasyon_akisi") =>
  denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo, kayitId: id, islem: islemi, olay, eski, yeni, ip: c.ip });

// ---------- Görünüm süzgeci ----------
/** Ücret izni yoksa para biçimindeki değerler çıkarılır; iç alanlar hiç gönderilmez. */
const gorunen = (o: Oge, ucret: boolean): GorunenOge => Object.fromEntries(Object.entries(o).filter(([k, v]) => !k.startsWith("_") && (ucret || !(typeof v === "string" && /^-?\d+\.\d{2}$/.test(v)))));

interface CalismaSatiri { id: string; akis_id: string; ad: string; surum: number; durum: CalismaHali; baslatan: string; neden: string | null; kayit_sayisi: number; durum_verisi: CalismaDurumu; baslangic: Date; bitis: Date | null; uyanma: Date | null; hata: string | null; hata_dugumu: string | null; soru: string; firma_id: string | null; sahip_id: string | null }
const CALISMA_SQL = `SELECT c.*, a.ad, a.firma_id, a.sahip_id, (SELECT count(*) FROM otomasyon_onerisi o WHERE o.calisma_id = c.id AND o.durum = 'BEKLİYOR') AS soru FROM otomasyon_calismasi c JOIN otomasyon_akisi a ON a.id = c.akis_id`;
const calismaCevir = (r: CalismaSatiri): CalismaOzeti => ({
  id: Number(r.id), akisId: Number(r.akis_id), akisAdi: r.ad, surum: r.surum, durum: r.durum, baslatan: r.baslatan, neden: r.neden, kayitSayisi: r.kayit_sayisi, baslangic: r.baslangic.toISOString(), bitis: r.bitis?.toISOString() ?? null,
  uyanma: r.durum === "BEKLİYOR" ? r.uyanma?.toISOString() ?? null : null, hata: r.hata, hataDugumu: r.hata_dugumu, bekleyenSoru: Number(r.soru),
});
async function calismaOku(c: Ctx, id: unknown): Promise<CalismaSatiri> {
  const r = (await c.db.query<CalismaSatiri>(`${CALISMA_SQL} WHERE c.id = $1`, [dogrula(idT, id)])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Çalışma bulunamadı");
  if (!akisGorur(c.kimlik!, r)) throw new HttpHatasi(403, "firma-izni-yok", "Bu akışa erişim izniniz yok");
  return r;
}

// ---------- Öneri ----------
interface OneriSatiri {
  id: string; kural_adi: string; akis_id: string | null; calisma_id: string | null; firma_id: string | null; firma: string | null; personel_id: string | null; personel_adi: string | null; eylem: Record<string, unknown> & { tur: string }; degerler: Oge; durum: OneriDurumu;
  olay_tarihi: string; vade: string | null; son_zaman: Date | null; atanan_id: string | null; atanan: string | null; sahip_id: string | null; islendi: boolean; sonuc: string | null; karar_veren: string | null; karar_zamani: Date | null; olusturma: Date; zincir: string[] | null;
}
const ONERI_SQL = `SELECT o.*, to_char(o.olay_tarihi, 'YYYY-MM-DD') AS olay_tarihi, to_char(o.vade, 'YYYY-MM-DD') AS vade, f.kod AS firma, p.ad || ' ' || p.soyad AS personel_adi, u.ad_soyad AS atanan, a.sahip_id, c.zincir
  FROM otomasyon_onerisi o LEFT JOIN firma f ON f.id = o.firma_id LEFT JOIN personel p ON p.id = o.personel_id LEFT JOIN kullanici u ON u.id = o.atanan_id LEFT JOIN otomasyon_akisi a ON a.id = o.akis_id LEFT JOIN otomasyon_calismasi c ON c.id = o.calisma_id`;
/** Görebilenler: yöneltilen kişi, akışın sahibi, firmaya erişenler. $1 kullanıcı, $2 tüm firmalar, $3 firmaları */
const ONERI_KAPISI = "(o.atanan_id = $1 OR a.sahip_id = $1 OR (o.atanan_id IS NULL AND ($2 OR o.firma_id = ANY($3))))";
const kapi = (k: Kimlik): unknown[] => [k.kullaniciId, k.tumFirmalar, [...k.firmalar]];
/** Yöneltilmişse o kişi ya da akışın sahibi; değilse onay yetkisi olan herkes. */
const yanitlar = (k: Kimlik, o: OneriSatiri): boolean => izinVar(k, "otomasyon.onayla") && (o.atanan_id !== null ? Number(o.atanan_id) === k.kullaniciId || Number(o.sahip_id) === k.kullaniciId : (o.firma_id === null ? k.tumFirmalar || Number(o.sahip_id) === k.kullaniciId : firmaErisimi(k, Number(o.firma_id))));
function oneriCevir(o: OneriSatiri, k: Kimlik): AkisOnerisi {
  const ucret = izinVar(k, "alan.ucret"), e = o.eylem as unknown as IsOnizlemesi & { secenekler?: string[] };
  return {
    id: Number(o.id), akisId: o.akis_id === null ? null : Number(o.akis_id), akisAdi: o.kural_adi, calismaId: o.calisma_id === null ? null : Number(o.calisma_id), firmaId: o.firma_id === null ? null : Number(o.firma_id), firma: o.firma,
    personelId: o.personel_id === null ? null : Number(o.personel_id), personelAdi: o.personel_adi,
    eylem: { tur: e.tur, metin: e.metin ?? "", aciklama: e.aciklama ?? "", ozet: (e.ozet ?? []).filter(([ad]) => ucret || !/tutar/i.test(ad)), ...(e.secenekler ? { secenekler: e.secenekler } : {}) },
    degerler: gorunen(o.degerler, ucret), durum: o.durum, olayTarihi: o.olay_tarihi, vade: o.vade, sonZaman: o.son_zaman?.toISOString() ?? null, atanan: o.atanan,
    yanitlayabilir: o.durum === "BEKLİYOR" && yanitlar(k, o), geriAlinabilir: !o.islendi && (o.durum === "REDDEDİLDİ" || o.durum === "HATA") && yanitlar(k, o),
    sonuc: o.sonuc, kararVeren: o.karar_veren, kararZamani: o.karar_zamani?.toISOString() ?? null, olusturma: o.olusturma.toISOString(),
  };
}

/** Elle tetikleyicisinin soruları: tipine göre çevrilir, eksikse hata. */
function girdiOgesi(cizim: AkisCizimi, girdiler: Record<string, unknown>): Oge {
  const o = anOgesi();
  for (const g of (tetikDugumu(cizim)!.data.ayar.girdiler ?? []) as Girdi[]) {
    const v = girdiler[g.ad], s = v === undefined || v === null ? "" : String(v).trim();
    if (!s) { if (g.zorunlu) throw hata422(`${g.etiket || g.ad} boş`); o[g.ad] = null; continue; }
    if (g.tip === "sayi" || g.tip === "para") {
      const m = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
      if (!/^-?\d+(\.\d+)?$/.test(m)) throw hata422(`${g.etiket || g.ad}: sayı yazın`);
      o[g.ad] = g.tip === "para" ? Number(m).toFixed(2) : Number(m);
    } else if (g.tip === "tarih") { if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw hata422(`${g.etiket || g.ad}: tarih seçin`); o[g.ad] = s; }
    else o[g.ad] = g.tip === "evet" ? (["true", "EVET"].includes(s) ? "EVET" : "HAYIR") : s;
  }
  return o;
}

/** Denemede tetikleyicinin kayıtları: gerçek son örnek, yoksa katalogdaki örnek değerler. */
async function denemeKayitlari(c: Ctx, cizim: AkisCizimi, firmaId: number | null, girdiler: Record<string, unknown>): Promise<{ ogeler: Oge[]; not: string | null }> {
  const d = tamAyarli(tetikDugumu(cizim)!), k = c.kimlik!, a = d.data.ayar, uydur = (alanlar: Array<{ ad: string; ornek?: string }>): Oge => ({ _id: "ornek", _tarih: istanbulTarihi(new Date()), ...Object.fromEntries(alanlar.map((x) => [x.ad, x.ornek || null])) });
  if (d.data.tur === "zaman") return { ogeler: [anOgesi()], not: null };
  if (d.data.tur === "elle") return { ogeler: [girdiOgesi(cizim, girdiler)], not: null };
  if (d.data.tur === "hata") return { ogeler: [uydur(dugumTanimi("hata")!.alanlar!)], not: "Örnek bir hata kaydıyla denendi." };
  if (d.data.tur === "olay") {
    const t = olayBul(a.olay)!; gerek(k, ...t.izin);
    const l = await olayOrnegi(c.db, k, t.kod, firmaId);
    return l.length ? { ogeler: l.slice(0, 200).map((o) => (izinVar(k, "alan.ucret") ? o : { ...o, ucret: null })), not: `Son gerçek kayıtla denendi: ${t.ad}.` } : { ogeler: [uydur(t.alanlar)], not: "Bu olayın kaydı henüz yok; örnek değerlerle denendi." };
  }
  const t = TARIH_KONULARI.find((x) => x.kod === a.konu)!; gerek(k, ...t.izin);
  const suz = (l: Oge[]) => l.filter((o) => firmaId === null || !o.firmaId || Number(o.firmaId) === firmaId), bugun = istanbulTarihi(new Date());
  const l = suz(await yaklasanlar(c.db, k, t.kod, Number(a.gun ?? 7), bugun));
  if (l.length) return { ogeler: l.slice(0, 200), not: `${l.length} yaklaşan kayıtla denendi.` };
  const uzak = suz(await yaklasanlar(c.db, k, t.kod, 366, bugun)).sort((x, y) => String(x.tarih).localeCompare(String(y.tarih)))[0];
  return uzak ? { ogeler: [uzak], not: "Bu aralıkta kayıt yok; en yakın kayıtla denendi." } : { ogeler: [uydur(t.alanlar)], not: "Bu tarihin kaydı yok; örnek değerlerle denendi." };
}

export const otomasyonKanallari = {
  async akislar(c: Ctx): Promise<AkisOzeti[]> {
    const k = c.kimlik!;
    return (await c.db.query<AkisSatiri>(`${AKIS_SQL} ORDER BY a.ad COLLATE "tr-TR-x-icu", a.id`)).rows.filter((r) => akisGorur(k, r)).map((r) => akisCevir(r, k));
  },
  async akis(c: Ctx, a: unknown[]): Promise<AkisDetayi> {
    const r = await akisOku(c, a[0]);
    const s = (await c.db.query<{ no: number; yayimlayan: string; zaman: Date }>("SELECT no, yayimlayan, zaman FROM otomasyon_surumu WHERE akis_id = $1 ORDER BY no DESC LIMIT 50", [r.id])).rows;
    return { ...akisCevir(r, c.kimlik!), taslak: r.taslak, surumler: s.map((x) => ({ ...x, zaman: x.zaman.toISOString() })) };
  },
  async akisSurum(c: Ctx, a: unknown[]): Promise<AkisCizimi> {
    const r = await akisOku(c, a[0]), s = (await c.db.query<{ cizim: AkisCizimi }>("SELECT cizim FROM otomasyon_surumu WHERE akis_id = $1 AND no = $2", [r.id, dogrula(idT, a[1])])).rows[0];
    if (!s) throw new HttpHatasi(404, "bulunamadi", "Sürüm bulunamadı");
    return s.cizim;
  },
  /** Taslağı kaydeder; çalışan sürüm değişmez. Eksik taslak da kaydedilir. */
  async akisKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const k = c.kimlik!, g = dogrula(akisGirdiT, a[0]);
    if (g.firmaId !== null && !firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    if (g.id) {
      const eski = await akisOku(c, g.id);
      await c.db.query("UPDATE otomasyon_akisi SET ad = $2, aciklama = $3, firma_id = $4, taslak = $5, guncelleme = now() WHERE id = $1", [g.id, g.ad, g.aciklama ?? null, g.firmaId, JSON.stringify(g.taslak)]);
      await iz(c, g.id, "OTOMASYON_TASLAK", { ad: eski.ad, firmaId: eski.firma_id === null ? null : Number(eski.firma_id), adim: eski.taslak.nodes.length }, { ad: g.ad, firmaId: g.firmaId, adim: g.taslak.nodes.length });
      return g.id;
    }
    const id = Number((await c.db.query<{ id: string }>("INSERT INTO otomasyon_akisi (ad, aciklama, firma_id, sahip_id, taslak, olusturan) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [g.ad, g.aciklama ?? null, g.firmaId, k.kullaniciId, JSON.stringify(g.taslak), k.kullaniciAdi])).rows[0]!.id);
    await iz(c, id, "OTOMASYON_TASLAK", undefined, { ad: g.ad, firmaId: g.firmaId, adim: g.taslak.nodes.length }, "EKLE");
    return id;
  },
  /** Taslak yeni sürüm olur ve açılır. Yayımlayan akışın sahibidir; akışın gerektirdiği izinler onda yoksa reddedilir. */
  async akisYayimla(c: Ctx, a: unknown[]): Promise<{ surum: number }> {
    const k = c.kimlik!, r = await akisOku(c, a[0]), id = Number(r.id), sorun = akisiDenetle(r.taslak)[0];
    if (sorun) { const d = r.taslak.nodes.find((n) => n.id === sorun.dugum); throw hata422(`Yayımlanamadı. ${d ? `${dugumAdi(d)}: ` : ""}${sorun.mesaj}`); }
    const eksik = gerekenIzinler(r.taslak).filter((i) => !izinVar(k, i));
    if (eksik.length) throw new HttpHatasi(403, "izin-yok", `Akış sizin yetkinizle çalışacak; şu izinleriniz eksik: ${eksik.join(", ")}`);
    if (r.firma_id !== null && !firmaErisimi(k, Number(r.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    const surum = await islem(c.db, async (q) => {
      await q.query("UPDATE otomasyon_akisi SET sahip_id = $2 WHERE id = $1", [id, k.kullaniciId]);
      return yayimla(q, id, r.taslak, k.kullaniciAdi);
    });
    await iz(c, id, "OTOMASYON_YAYIM", { surum: r.surum, sahip: r.sahip, acik: r.acik }, { surum, sahip: k.adSoyad, acik: true });
    return { surum };
  },
  async akisAc(c: Ctx, a: unknown[]): Promise<void> {
    const r = await akisOku(c, a[0]), acik = dogrula(z.boolean(), a[1]);
    if (acik) {
      if (r.surum === null) throw hata422("Önce akışı yayımlayın");
      const cizim = (await c.db.query<{ cizim: AkisCizimi }>("SELECT cizim FROM otomasyon_surumu WHERE akis_id = $1 AND no = $2", [r.id, r.surum])).rows[0]!.cizim;
      await c.db.query("UPDATE otomasyon_akisi SET acik = TRUE, sonraki = $2, izleme_zamani = now() WHERE id = $1", [r.id, tetikSutunlari(cizim).sonraki]);
    } else await c.db.query("UPDATE otomasyon_akisi SET acik = FALSE WHERE id = $1", [r.id]);
    await iz(c, Number(r.id), "OTOMASYON_AC", { acik: r.acik }, { acik });
  },
  async akisSil(c: Ctx, a: unknown[]): Promise<void> {
    const r = await akisOku(c, a[0]);
    for (const x of (await c.db.query<{ id: string }>("SELECT id FROM otomasyon_calismasi WHERE akis_id = $1 AND durum NOT IN ('BİTTİ','DURDURULDU')", [r.id])).rows) await c.otomasyon.calismayiDurdur(Number(x.id));
    await c.db.query("DELETE FROM otomasyon_akisi WHERE id = $1", [r.id]);
    await iz(c, Number(r.id), "OTOMASYON_SIL", { ad: r.ad, surum: r.surum, acik: r.acik, taslak: r.taslak }, undefined, "SİL");
  },

  /** Yayımlanmış akışı şimdi çalıştırır (kapalı olsa da). Olayla başlayan akış elle çalıştırılmaz. */
  async calistir(c: Ctx, a: unknown[]): Promise<number | null> {
    const r = await akisOku(c, a[0]), girdiler = dogrula(girdilerT, a[1] ?? {}), k = c.kimlik!;
    if (r.surum === null) throw hata422("Önce akışı yayımlayın");
    if (c.zincir?.includes(Number(r.id))) throw hata422("Akışlar birbirini döngüde çağırıyor");
    const cizim = await otomasyonKanallari.akisSurum(c, [Number(r.id), r.surum]), neden = `${k.adSoyad} çalıştırdı`;
    if (r.tetik !== "elle" && r.tetik !== "zaman" && r.tetik !== "yaklasan") throw hata422("Bu akış olay gelince çalışır. Sonucunu görmek için Dene'yi kullanın.");
    let id: number | null;
    if (r.tetik === "yaklasan") {
      const s = tamAyarli(tetikDugumu(cizim)!).data.ayar;
      if (Number(r.sahip_id) !== k.kullaniciId) throw hata422("Bu akışı elle yalnız sahibi çalıştırabilir");
      const l = (await yaklasanlar(c.db, k, String(s.konu), Number(s.gun ?? 7), istanbulTarihi(new Date()))).filter((o) => r.firma_id === null || !o.firmaId || Number(o.firmaId) === Number(r.firma_id));
      id = l.length ? await c.otomasyon.calismaAc({ akis: { id: r.id, surum: r.surum }, ogeler: l, baslatan: "elle", neden, gorulen: true }) : null;
    } else id = await c.otomasyon.calismaAc({ akis: { id: r.id, surum: r.surum }, ogeler: [r.tetik === "elle" ? girdiOgesi(cizim, girdiler) : anOgesi()], baslatan: "elle", neden, zincir: c.zincir });
    await iz(c, Number(r.id), "OTOMASYON_CALISTIR", undefined, { calismaId: id });
    return id;
  },

  /** Çizimi bellekte, deneyen kişinin yetkisiyle yürütür. Hiçbir yere yazılmaz; beklemeler geçilir, sorular ilk çıkıştan devam eder. */
  async dene(c: Ctx, a: unknown[]): Promise<DenemeSonucu> {
    const g = dogrula(z.object({ cizim: cizimT, firmaId: idT.nullable(), girdiler: girdilerT.optional(), sonra: z.string().max(40).optional() }), a[0]), cizim = g.cizim as AkisCizimi, k = c.kimlik!;
    if (g.firmaId !== null && !firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    const sorunlar = akisiDenetle(cizim), sira = siralama(cizim), tetik = tetikDugumu(cizim), bos = { adimlar: [], sorunlar, not: null };
    const tetikSorunu = tetik && sorunlar.find((s) => s.dugum === tetik.id && !s.mesaj.startsWith("Tetikleyiciden sonra"));
    if (!sira || !tetik || tetikSorunu) return bos;
    const { ogeler, not } = await denemeKayitlari(c, cizim, g.firmaId, g.girdiler ?? {}), ucret = izinVar(k, "alan.ucret");
    const o: Ortam = { c, akisFirma: g.firmaId, bugun: istanbulTarihi(new Date()) }, durum: CalismaDurumu = { kuyruk: [{ dugum: tetik.id, ogeler: ogeleriBirlestir([ogeler]) }], bekleyen: [] };
    const adimlar: DenemeAdimi[] = [], sorunlu = new Set(sorunlar.map((s) => s.dugum)), bitis = Date.now() + 60_000;
    while (durum.kuyruk.length) {
      const is = siradakiIs(cizim, sira, durum)!, d = cizim.nodes.find((n) => n.id === is.dugum)!;
      durum.kuyruk.shift();
      const x: DenemeAdimi = { id: adimlar.length + 1, dugum: d.id, ad: dugumAdi(d), durum: "TAMAM", giren: is.ogeler.length, cikan: {}, girenOrnek: is.ogeler.slice(0, 50).map((y) => gorunen(y, ucret)), cikanOrnek: {}, mesaj: null, baslangic: null, bitis: null, onizleme: [] };
      adimlar.push(x);
      if (Date.now() > bitis) { x.durum = "HATA"; x.mesaj = "Deneme bir dakikayı geçti, durduruldu"; break; }
      if (sorunlu.has(d.id) && !d.data.kapali) { x.durum = "HATA"; x.mesaj = sorunlar.find((s) => s.dugum === d.id)!.mesaj; continue; }
      if (d.data.tur === "dur" && !d.data.kapali) { x.durum = "HATA"; x.mesaj = durMesaji(tamAyarli(d), is.ogeler[0]); continue; }
      try {
        const s = await adimCalistir(o, d, is.ogeler, { deneme: true, akisAdi: "Deneme" });
        if (s.hatalar.length) { x.durum = "HATA"; x.mesaj = `${s.hatalar.length > 1 ? `${s.hatalar.length} kayıtta hata. İlki: ` : ""}${s.hatalar[0]!.mesaj}`; if (d.data.hata?.sonra === "dal") s.cikan.hata = s.hatalar.map((y) => ({ ...y.oge, hataMesaji: y.mesaj })); }
        x.cikan = Object.fromEntries(Object.entries(s.cikan).map(([p, l]) => [p, l.length]));
        x.cikanOrnek = Object.fromEntries(Object.entries(s.cikan).map(([p, l]) => [p, l.slice(0, 50).map((y) => gorunen(y, ucret))]));
        x.onizleme = s.onizleme.slice(0, 50).map((e) => ({ tur: e.tur, metin: e.metin, aciklama: e.aciklama ?? "", ozet: e.ozet.filter(([ad]) => ucret || !/tutar/i.test(ad)) }));
        ilerlet(cizim, durum, d.id, s.cikan);
      } catch (e) { x.durum = "HATA"; x.mesaj = hataMetni(e); }
      if (d.id === g.sonra) break;
    }
    return { adimlar, sorunlar, not };
  },
  /** Rapor ya da sorgu adımının sütunları (ayar panelindeki "Alanları getir"). */
  async alanBul(c: Ctx, a: unknown[]) {
    const g = dogrula(z.object({ tur: z.string().refine((t) => kaynakMi(t) && sutunlariBilinmez(t), "Bu adımın alanları zaten belli"), ayar: z.record(z.string(), z.unknown()), firmaId: idT.nullable(), ornek: z.record(z.string().max(60), z.string().max(500)).optional() }), a[0]);
    if (g.firmaId !== null && !firmaErisimi(c.kimlik!, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    const s = await adimCalistir({ c, akisFirma: g.firmaId, bugun: istanbulTarihi(new Date()) }, { id: "x", data: { tur: g.tur, ayar: g.ayar } }, [{ ...g.ornek, ...anOgesi() }], { deneme: true, akisAdi: "" });
    if (s.hatalar.length) throw hata422(s.hatalar[0]!.mesaj);
    const once = new Set([...Object.keys(anOgesi()), ...Object.keys(g.ornek ?? {})]);
    const l = alanlariBul(s.cikan.cikis ?? []).filter((x) => x.ad === "donem" || !once.has(x.ad));
    if (!l.length) throw hata422("Hiç satır gelmedi; alanlar öğrenilemedi");
    return l;
  },

  // ---------- Çalışmalar ----------
  async calismalar(c: Ctx, a: unknown[]): Promise<CalismaOzeti[]> {
    const g = dogrula(z.object({ akisId: idT.nullish(), durum: z.string().max(20).nullish(), once: idT.nullish() }), a[0] ?? {}), k = c.kimlik!;
    return (await c.db.query<CalismaSatiri>(`${CALISMA_SQL} WHERE ($1::bigint IS NULL OR c.akis_id = $1) AND ($2::text IS NULL OR c.durum = $2) AND ($3::bigint IS NULL OR c.id < $3)
        AND (a.sahip_id = $4 OR (a.firma_id IS NULL AND $5) OR (a.firma_id IS NOT NULL AND ($5 OR a.firma_id = ANY($6)))) ORDER BY c.id DESC LIMIT 100`, [g.akisId ?? null, g.durum ?? null, g.once ?? null, ...kapi(k)])).rows.map(calismaCevir);
  },
  async calisma(c: Ctx, a: unknown[]): Promise<CalismaDetayi> {
    const k = c.kimlik!, r = await calismaOku(c, a[0]);
    const cizim = (await c.db.query<{ cizim: AkisCizimi }>("SELECT cizim FROM otomasyon_surumu WHERE akis_id = $1 AND no = $2", [r.akis_id, r.surum])).rows[0]!.cizim;
    const ucret = izinVar(k, "alan.ucret"), gorur = gerekenIzinler(cizim).every((i) => izinVar(k, i));
    const temiz = (l: Oge[]) => (gorur ? l.map((o) => gorunen(o, ucret)) : []);
    const s = (await c.db.query<{ id: string; dugum_id: string; dugum_adi: string; durum: AdimKaydi["durum"]; giren: number; cikan: Record<string, number>; giren_ornek: Oge[]; cikan_ornek: Record<string, Oge[]>; mesaj: string | null; baslangic: Date; bitis: Date | null }>(
      "SELECT id, dugum_id, dugum_adi, durum, giren, cikan, giren_ornek, cikan_ornek, mesaj, baslangic, bitis FROM otomasyon_adimi WHERE calisma_id = $1 ORDER BY id LIMIT 500", [r.id])).rows;
    const bek = new Map<string, CalismaDetayi["bekleyenler"][number]>();
    const yanitsiz = new Set((await c.db.query<{ id: string }>("SELECT id FROM otomasyon_onerisi WHERE calisma_id = $1 AND durum NOT IN ('UYGULANDI','REDDEDİLDİ','SÜRESİ DOLDU','DÜŞTÜ')", [r.id])).rows.map((x) => Number(x.id)));
    if (r.durum !== "DURDURULDU") for (const b of r.durum_verisi.bekleyen) {
      if (b.tur === "onay" && !yanitsiz.has(b.oneriId)) continue; // yanıtlanmış; çalışma sürünce işlenir
      const an = `${b.dugum}:${b.tur}`, x = bek.get(an) ?? { dugum: b.dugum, adet: 0, tur: b.tur, uyanma: null };
      x.adet += b.tur === "onay" ? 1 : b.ogeler.length;
      if (b.tur === "sure" && (!x.uyanma || b.uyanma < x.uyanma)) x.uyanma = b.uyanma;
      bek.set(an, x);
    }
    return { ...calismaCevir(r), cizim, veriGizli: !gorur, bekleyenler: [...bek.values()],
      adimlar: s.map((x) => ({ id: Number(x.id), dugum: x.dugum_id, ad: x.dugum_adi, durum: x.durum, giren: x.giren, cikan: x.cikan, girenOrnek: temiz(x.giren_ornek), cikanOrnek: Object.fromEntries(Object.entries(x.cikan_ornek).map(([p, l]) => [p, temiz(l)])), mesaj: x.mesaj, baslangic: x.baslangic.toISOString(), bitis: x.bitis?.toISOString() ?? null })) };
  },
  async surdur(c: Ctx, a: unknown[]): Promise<void> {
    const r = await calismaOku(c, a[0]);
    if (!(await c.otomasyon.surdur(Number(r.id)))) throw hata422("Yalnız hatayla duran çalışma sürdürülür");
    await iz(c, Number(r.id), "OTOMASYON_SURDUR", { durum: r.durum }, { durum: "SIRADA" }, "GÜNCELLE", "otomasyon_calismasi");
  },
  async calismaDurdur(c: Ctx, a: unknown[]): Promise<void> {
    const r = await calismaOku(c, a[0]);
    if (!(await c.otomasyon.calismayiDurdur(Number(r.id)))) throw hata422("Bu çalışma zaten bitmiş");
    await iz(c, Number(r.id), "OTOMASYON_DURDUR", { durum: r.durum }, { durum: "DURDURULDU" }, "GÜNCELLE", "otomasyon_calismasi");
  },

  /** Ayar panelindeki seçim listeleri; kişinin görebildikleri. */
  async listeler(c: Ctx): Promise<AkisSecenekleri> {
    const k = c.kimlik!, l = async (sql: string, p: unknown[] = []) => (await c.db.query<{ id: string; ad: string }>(sql, p)).rows.map((x) => ({ id: Number(x.id), ad: x.ad }));
    const kisiler = await l(`SELECT id, ad_soyad AS ad FROM kullanici WHERE aktif ORDER BY ad_soyad COLLATE "tr-TR-x-icu"`), kullanicilar: AkisSecenekleri["kullanicilar"] = [];
    for (const x of kisiler) { const z = await acikIzinKumesi(c.db, x.id); if (z.has("otomasyon.oku")) kullanicilar.push({ ...x, onaylar: z.has("otomasyon.onayla") }); }
    const kalemler = (await c.db.query<{ ad: string }>("SELECT DISTINCT ad FROM odeme_tanimi WHERE net_mi AND (firma_id IS NULL OR $1 OR firma_id = ANY($2)) ORDER BY ad", kapi(k).slice(1))).rows.map((x) => x.ad);
    const dis = izinVar(k, "baglanti.kullan") ? (await baglantilar(c.db)).filter((b) => b.acik) : [];
    return {
      baglantilar: dis.map((b) => ({ id: b.id, ad: b.ad, tur: b.tur, araclar: b.araclar.map((x) => ({ ad: x.ad, baslik: x.baslik, aciklama: x.aciklama.slice(0, 300), girdiler: Object.keys((x.sema?.properties ?? {}) as object).map((ad) => ({ ad, zorunlu: ((x.sema?.required ?? []) as string[]).includes(ad) })) })), sohbetler: (b.ayar.sohbetler ?? []).filter((x) => x.izinli).map((x) => ({ id: x.id, ad: x.ad })) })),
      kalemler, akislar: (await otomasyonKanallari.akislar(c)).map((x) => ({ id: x.id, ad: x.ad, tetik: x.tetik })), kullanicilar,
      sablonlar: await l(`SELECT s.id, s.ad || COALESCE(' (' || f.kod || ')', '') AS ad FROM belge_sablonu s LEFT JOIN firma f ON f.id = s.firma_id WHERE s.aktif AND (s.firma_id IS NULL OR $1 OR s.firma_id = ANY($2)) ORDER BY 2`, kapi(k).slice(1)),
      calismaAlanlari: izinVar(k, "calisma.oku") ? await l(`SELECT a.id, a.ad FROM calisma_alani a WHERE ${ALAN_KOSULU("$1")} AND NOT a.arsivde ORDER BY a.ad`, [k.kullaniciId]) : [],
      kanallar: izinVar(k, "calisma.oku") ? await l(`SELECT n.id, a.ad || ' #' || n.ad AS ad FROM calisma_kanal n JOIN calisma_alani a ON a.id = n.alan_id WHERE ${ALAN_KOSULU("$1")} AND NOT a.arsivde AND NOT n.arsivde AND NOT n.ozel ORDER BY 2`, [k.kullaniciId]) : [],
      sorgular: izinVar(k, "model.oku") ? await l(`SELECT q.id, q.ad FROM model_sorgu q WHERE (q.alan_id IS NULL AND q.sahip_id = $1) OR q.alan_id IN (SELECT a.id FROM calisma_alani a WHERE ${ALAN_KOSULU("$1")}) ORDER BY 2`, [k.kullaniciId]) : [],
    };
  },

  // ---------- Onay kutusu ----------
  async oneriler(c: Ctx, a: unknown[]): Promise<AkisOnerisi[]> {
    const k = c.kimlik!, acik = a[0] !== false;
    return (await c.db.query<OneriSatiri>(`${ONERI_SQL} WHERE ${ONERI_KAPISI} AND ($4 = FALSE OR o.durum IN ('BEKLİYOR','YAPILACAK','UYGULANIYOR','HATA'))
      ORDER BY ${acik ? "COALESCE(o.vade, o.olay_tarihi), o.id" : "COALESCE(o.karar_zamani, o.olusturma) DESC, o.id DESC"} LIMIT 1000`, [...kapi(k), acik])).rows.map((o) => oneriCevir(o, k));
  },
  /** Menü rozeti: yanıtlayabileceğim bekleyenler ve hatayla duran akışlarım */
  async acikSayisi(c: Ctx): Promise<{ bekliyor: number; hatali: number }> {
    const k = c.kimlik!, onay = izinVar(k, "otomasyon.onayla");
    const r = (await c.db.query<{ b: string; h: string }>(`SELECT (SELECT count(*) FROM otomasyon_onerisi o LEFT JOIN otomasyon_akisi a ON a.id = o.akis_id WHERE o.durum = 'BEKLİYOR' AND ${ONERI_KAPISI} AND $4) AS b,
      (SELECT count(*) FROM otomasyon_calismasi c JOIN otomasyon_akisi a ON a.id = c.akis_id WHERE c.durum = 'HATA' AND a.sahip_id = $1) AS h`, [...kapi(k), onay])).rows[0]!;
    return { bekliyor: Number(r.b), hatali: Number(r.h) };
  },
  /** Karar. Onaylanan iş, onaylayanın kendi yetkisiyle yapılır; başarısızsa öneri HATA olur ve geri alınıp yeniden denenebilir. */
  async karar(c: Ctx, a: unknown[]): Promise<KararSonucu> {
    const k = c.kimlik!, id = dogrula(idT, a[0]), karar = dogrula(z.enum(["onayla", "reddet", "geriAl"]), a[1]), ek = dogrula(z.object({ secenek: z.number().int().min(0).max(50).optional(), not: z.string().max(1000).optional() }), a[2] ?? {});
    const o = (await c.db.query<OneriSatiri>(`${ONERI_SQL} WHERE o.id = $1`, [id])).rows[0];
    if (!o) throw new HttpHatasi(404, "bulunamadi", "Öneri bulunamadı");
    if (!yanitlar(k, o)) throw new HttpHatasi(403, "izin-yok", o.atanan_id !== null ? `Bunu yalnız ${o.atanan} yanıtlayabilir` : "Bu öneri için karar verme izniniz yok");
    const calismaId = o.calisma_id === null ? null : Number(o.calisma_id), e = o.eylem, soru = e.tur === "onay" || e.tur === "sor";
    const yaz = async (durum: OneriDurumu, cikis: string | null, ekler: Oge | null, sonuc: string | null, baglanti?: string): Promise<KararSonucu> => {
      await c.db.query("UPDATE otomasyon_onerisi SET durum = $2, cikis = $3, ek = $4, sonuc = $5, karar_veren = $6, karar_zamani = now() WHERE id = $1", [id, durum, cikis, ekler === null ? null : JSON.stringify(ekler), sonuc, k.kullaniciAdi]);
      await iz(c, id, `OTOMASYON_${karar.toUpperCase()}`, { durum: o.durum }, { durum, sonuc }, "GÜNCELLE", "otomasyon_onerisi");
      if (cikis !== null && calismaId !== null) await c.otomasyon.uyandir(calismaId);
      return { durum, sonuc, ...(baglanti ? { baglanti } : {}) };
    };
    if (karar === "geriAl") {
      if (o.durum !== "REDDEDİLDİ" && o.durum !== "HATA") throw hata422("Yalnız reddedilen ya da hatalı öneri geri alınır");
      if (!(await c.db.query("UPDATE otomasyon_onerisi SET cikis = NULL WHERE id = $1 AND NOT islendi AND durum = $2", [id, o.durum])).rowCount) throw hata422("Akış bu karara göre ilerledi; geri alınamaz");
      return yaz("BEKLİYOR", null, null, null);
    }
    const cevap = e.tur === "sor" ? (e.secenekler as string[])[ek.secenek ?? -1] : undefined;
    if (e.tur === "sor" && (karar !== "onayla" || cevap === undefined)) throw hata422("Seçeneklerden birini seçin");
    // İki kişi aynı anda karar verirse ilki kazanır.
    if (!(await c.db.query("UPDATE otomasyon_onerisi SET durum = 'UYGULANIYOR' WHERE id = $1 AND durum = 'BEKLİYOR' AND (son_zaman IS NULL OR son_zaman > now())", [id])).rowCount) throw hata422(o.durum === "BEKLİYOR" ? "Yanıt süresi dolmuş ya da karar az önce verilmiş" : "Bu öneri için karar zaten verilmiş");
    const yanit: Oge = { yanitlayan: k.adSoyad, yanitNotu: ek.not ?? "" };
    if (e.tur === "sor") return yaz("UYGULANDI", `s${ek.secenek}`, { ...yanit, cevap: cevap! }, `Cevap: ${cevap}${ek.not ? ` (${ek.not})` : ""}`);
    if (soru) return yaz(karar === "onayla" ? "UYGULANDI" : "REDDEDİLDİ", karar === "onayla" ? "onaylandi" : "reddedildi", yanit, ek.not || null);
    if (karar === "reddet") return yaz("REDDEDİLDİ", "red", {}, ek.not || null);
    try {
      const is = eskiEylem(e, o.degerler, o.vade, o.personel_id === null ? null : Number(o.personel_id), o.firma_id === null ? null : Number(o.firma_id));
      const s = await uygula({ ...c, zincir: [...(o.zincir ?? []).map(Number), ...(o.akis_id === null ? [] : [Number(o.akis_id)])] }, is, o.kural_adi, id);
      return await yaz("UYGULANDI", "cikis", { sonuc: s.sonuc }, s.sonuc, s.baglanti);
    } catch (h) { await yaz("HATA", null, null, hataMetni(h)); throw h; }
  },
  async topluKarar(c: Ctx, a: unknown[]): Promise<{ tamam: number; hatalar: Array<{ id: number; mesaj: string }>; baglantilar: string[] }> {
    const idler = dogrula(z.array(idT).min(1).max(500), a[0]), karar = dogrula(z.enum(["onayla", "reddet"]), a[1]), r = { tamam: 0, hatalar: [] as Array<{ id: number; mesaj: string }>, baglantilar: [] as string[] };
    for (const id of new Set(idler)) {
      try { const s = await otomasyonKanallari.karar(c, [id, karar]); r.tamam++; if (s.baglanti) r.baglantilar.push(s.baglanti); }
      catch (e) { if (!(e instanceof HttpHatasi)) c.log("hata", "toplu karar hatası", { id, hata: (e as Error).message }); r.hatalar.push({ id, mesaj: hataMetni(e) }); }
    }
    return r;
  },
};

// ---------- Olay kancası ----------
/** Bu kanallar başarıyla bitince karşılığı olan olay motora verilir (rpc.ts sarmalar). */
export const OTOMASYON_KANCALARI = ["kayit:ekle", "personel:iseGiris", "personel:yenidenGiris", "cikis:kaydet", "bordro:kilitle"] as const;
const sayiOl = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
const kimlikOl = (v: unknown): number | null => sayiOl(v) ?? sayiOl((v as { id?: unknown } | null)?.id);
async function kancaKayitlari(db: Havuz, kanal: string, a: unknown[], sonuc: unknown): Promise<Array<[string, Oge[]]>> {
  if (kanal === "bordro:kilitle") {
    const [f, y, m] = [sayiOl(a[0]), sayiOl(a[1]), sayiOl(a[2])];
    if (f === null || y === null || m === null) return [];
    const k = await kilitOlaylari(db, f, y, m);
    return [["kilit", k.kilit], ["kilitKisi", k.kilitKisi]];
  }
  const id = kanal === "personel:yenidenGiris" || kanal === "cikis:kaydet" ? sayiOl(a[0]) : kimlikOl(sonuc);
  if (id === null) return [];
  if (kanal === "cikis:kaydet") return [["cikis", await cikisOlayi(db, id)]];
  if (kanal !== "kayit:ekle" || a[0] === "personel") return [["giris", await girisOlayi(db, id)]];
  return a[0] === "personel_izni" ? [["izin", await izinOlayi(db, id)]] : a[0] === "icra_dosyasi" ? [["icra", await icraOlayi(db, id)]] : [];
}
/** Asıl işlem bittikten sonra çağrılır; otomasyon hatası asıl işlemi bozmaz. */
export async function otomasyonOlayi(c: Ctx, kanal: string, a: unknown[], sonuc: unknown): Promise<void> {
  try { for (const [kod, ogeler] of await kancaKayitlari(c.db, kanal, a, sonuc)) await c.otomasyon.olayGeldi(kod, ogeler, c.zincir ?? []); }
  catch (e) { c.log("hata", "otomasyon olayı işlenemedi", { kanal, hata: (e as Error).message }); }
}

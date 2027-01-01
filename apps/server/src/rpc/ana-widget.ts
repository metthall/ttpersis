/**
 * Ana Sayfa Widget Sistemi RPC katmanı:
 * - `ozet:duzenGetir` / `ozet:duzenKaydet`: kullanıcının kendi widget düzeni, rol profili ve kişisel notu (`kullanici_ana_duzen`).
 * - `ozet:widgetVeri`: yalnız istenen ve kullanıcının yetkisinin yettiği widget veri dilimlerini paralel döndürür (tembel yükleme).
 * TC ve IBAN hiçbir yanıtta dönmez. Firma kapsamı ve alan izinleri (`alan.ucret`, `alan.dogum`, `alan.saglik`, `alan.icra`) sunucuda zorlanır.
 */
import { totalmem } from "node:os";
import { createHash } from "node:crypto";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { D } from "@bordro/motor";
import { z } from "zod";
import { diskDurumu } from "../izleme.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { driveDurumuOku, yedekDurumuOku } from "../yedek-zamanlayici.js";
import { GOREV_ANAHTARI } from "./gorev-anahtar.js";
import { denetimYaz } from "../denetim.js";
import { tasarimSema, widgetTasarimId, type WidgetTasarimi } from "../../../desktop/src/shared/widget-tasarim.js";

export const duzenOgesiSema = z.object({
  oid: z.string().min(1).max(40),
  wid: z.string().min(1).max(48),
  w: z.number().int().min(1).max(24),
  h: z.number().int().min(1).max(40),
  x: z.number().int().min(1).max(24).optional(),
  y: z.number().int().min(1).max(3200).optional(),
  ayar: z.record(z.string().max(40), z.unknown()).default({}),
}).superRefine((o, c) => {
  const yeni = o.ayar.izgaraSurumu === 2;
  const sutun = yeni ? 24 : 12;
  if (o.w > sutun || o.h > (yeni ? 40 : 3) || (o.y ?? 1) > (yeni ? 3200 : 200) || (o.x ?? 1) + o.w - 1 > sutun || (yeni && (o.y ?? 1) + o.h - 1 > 3200)) {
    c.addIssue({ code: "custom", message: "Widget ızgara sınırını aşamaz" });
  }
  if (o.wid === "tasarim") {
    if (!yeni || o.w < 2 || o.h < 3 || !tasarimSema.safeParse(o.ayar.tasarim).success) c.addIssue({ code: "custom", message: "Widget tasarımı veya boyutu geçersiz" });
    if (o.ayar.tasarimId !== undefined && !z.string().min(1).max(40).safeParse(o.ayar.tasarimId).success) c.addIssue({ code: "custom", message: "Widget tasarım kimliği geçersiz" });
  }
});

const widgetListesiSema = z.array(duzenOgesiSema).max(60).refine(
  (v) => Buffer.byteLength(JSON.stringify(v), "utf8") <= 65536,
  "Düzen boyutu 64 KB sınırını aşamaz",
);
const tuvalSema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  ad: z.string().trim().min(1).max(60),
  duzen: widgetListesiSema,
  notMetin: z.string().max(4000).default(""),
});

export const duzenSema = z.tuple([
  z.object({
    profil: z.string().trim().min(1).max(40),
    duzen: widgetListesiSema,
    notMetin: z.string().max(4000).default(""),
    tasarimKaydi: z.object({ id: z.string().min(1).max(40), w: z.number().int().min(2).max(24), h: z.number().int().min(3).max(40), tasarim: tasarimSema }).optional(),
    tuvaller: z.array(tuvalSema).max(12).refine(
      (v) => new Set(v.map((t) => t.id)).size === v.length && new Set(v.map((t) => t.ad)).size === v.length,
      "Tuval kimlikleri ve adları farklı olmalı",
    ).optional(),
  }),
]);

const veriSema = z.tuple([
  z.number().int().min(2000).max(2100),
  z.number().int().min(1).max(12),
  z.number().int().positive().nullable().optional(),
  z.array(z.string().min(1).max(40)).max(50),
]);

function aySinirlari(yil: number, ay: number): { bas: string; son: string; donem: string; gunSayisi: number } {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  const gunSayisi = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  return {
    bas: `${donem}-01`,
    son: `${donem}-${String(gunSayisi).padStart(2, "0")}`,
    donem,
    gunSayisi,
  };
}

function oncekiAy(yil: number, ay: number): { yil: number; ay: number } {
  const t = yil * 12 + ay - 2;
  return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
}

function istanbulBugun(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
}

function gunFarki(hedefTarih: string, bugun: string): number {
  const a = Date.parse(`${hedefTarih.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${bugun.slice(0, 10)}T00:00:00Z`);
  return Math.round((a - b) / 86_400_000);
}

/** Yalnız opsiyonel tablo henüz göç edilmemişse (42P01) boş sonuç döndürür; şema/kolon hataları (42703) gizlenmez. */
async function tabloYoksa<T>(fn: () => Promise<{ rows: T[] }>, yedek: { rows: T[] }): Promise<{ rows: T[] }> {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") return yedek;
    throw e;
  }
}

async function tabloYoksaDeger<T>(fn: () => Promise<T>, yedek: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") return yedek;
    throw e;
  }
}

export async function anaDuzenGetir(db: Sorgulayici, k: Kimlik) {
  const r = await db.query<{
    profil: string; duzen: unknown; not_metin: string; guncelleme: Date;
    tuvaller: Array<{ id: string; ad: string; duzen: unknown[]; notMetin: string }>;
  }>(
    `SELECT d.profil, d.duzen, d.not_metin, d.guncelleme,
       COALESCE((SELECT jsonb_agg(jsonb_build_object(
         'id', t.id, 'ad', t.ad, 'duzen', t.duzen, 'notMetin', t.not_metin) ORDER BY t.ad, t.id)
         FROM kullanici_ana_tuval t WHERE t.kullanici_id = d.kullanici_id), '[]'::jsonb) AS tuvaller
     FROM kullanici_ana_duzen d WHERE d.kullanici_id = $1`,
    [k.kullaniciId],
  );
  const s = r.rows[0];
  if (!s) return null;
  const kutuphane = await db.query<{ id: string; w: number; h: number; tasarim: WidgetTasarimi }>(
    "SELECT id, w, h, tasarim FROM kullanici_widget_tasarimi WHERE kullanici_id = $1 AND NOT silindi ORDER BY tasarim->>'baslik', id",
    [k.kullaniciId],
  );
  const tasarimHaritasi = new Map(kutuphane.rows.map((t) => [t.id, t]));
  const guncelDuzen = (ham: unknown) => (Array.isArray(ham) ? ham : []).map((o) => {
    if (o?.wid !== "tasarim" || !o.ayar) return o;
    const t = tasarimHaritasi.get(widgetTasarimId(o));
    return t ? { ...o, ayar: { ...o.ayar, tasarim: t.tasarim, baslik: t.tasarim.baslik } } : o;
  });
  return {
    profil: s.profil,
    duzen: guncelDuzen(s.duzen),
    notMetin: s.not_metin ?? "",
    tuvaller: s.tuvaller.map((t) => ({ ...t, duzen: guncelDuzen(t.duzen) })),
    kutuphane: kutuphane.rows,
    guncelleme: s.guncelleme instanceof Date ? s.guncelleme.toISOString() : String(s.guncelleme),
  };
}

export async function anaDuzenKaydet(db: Havuz, k: Kimlik, a: unknown[]) {
  const g = duzenSema.safeParse(a);
  if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz düzen verisi: ${g.error.issues[0]?.message ?? ""}`);
  const { profil, duzen, notMetin, tuvaller, tasarimKaydi } = g.data[0];
  try {
    return await islem(db, async (c) => {
      // Üst kayıt kilidi aynı kullanıcının eşzamanlı tuval eklemelerini sıraya alır.
      await c.query(
        `INSERT INTO kullanici_ana_duzen (kullanici_id, profil, duzen, not_metin, guncelleme)
         VALUES ($1, $2, $3::jsonb, $4, now())
         ON CONFLICT (kullanici_id) DO UPDATE
           SET profil = EXCLUDED.profil, duzen = EXCLUDED.duzen, not_metin = EXCLUDED.not_metin, guncelleme = now()`,
        [k.kullaniciId, profil, JSON.stringify(duzen), notMetin],
      );
      // Aynı üst kayıt kilidi tam silme ile kayıt yarışını sıraya koyar.
      // Kütüphane tuvalden bağımsızdır; tuvalden kaldırmak tasarımı silmez.
      const tasarimlar = new Map<string, { id: string; w: number; h: number; tasarim: WidgetTasarimi }>();
      for (const o of [...(tuvaller ?? []).flatMap((t) => t.duzen), ...duzen]) {
        if (o.wid === "tasarim") tasarimlar.set(widgetTasarimId(o), { id: widgetTasarimId(o), w: o.w, h: o.h, tasarim: tasarimSema.parse(o.ayar.tasarim) });
      }
      const tasarimKartlaGeldi = tasarimKaydi ? tasarimlar.has(tasarimKaydi.id) : false;
      if (tasarimKaydi) tasarimlar.set(tasarimKaydi.id, tasarimKaydi);
      if (tasarimlar.size) {
        const eskiTasarimlar = await c.query<{ id: string; silindi: boolean; w: number | null; h: number | null; tasarim: unknown }>(
          "SELECT id, silindi, w, h, tasarim FROM kullanici_widget_tasarimi WHERE kullanici_id = $1", [k.kullaniciId],
        );
        if (eskiTasarimlar.rows.some((r) => r.silindi && tasarimlar.has(r.id))) throw new HttpHatasi(409, "widget-silinmis", "Bu widget tamamen silinmiş. Güncel kütüphaneyi görmek için sayfayı yenileyin.");
        const mevcut = new Set(eskiTasarimlar.rows.map((r) => r.id));
        // Kütüphaneden düzenleme yeni kart üretmez; kullanılmayan tasarım da
        // düzenlenebilir. Kart olmadan yalnız kullanıcının mevcut kaydı açılır.
        if (tasarimKaydi && !tasarimKartlaGeldi && !mevcut.has(tasarimKaydi.id)) throw new HttpHatasi(404, "bulunamadi", "Düzenlenecek widget tasarımı bulunamadı.");
        // Eski editör tasarimId alanını atıyordu. Bilinmeyen kullanım oid'sini
        // yeni tasarım kabul etmek, tamamen silinmiş bir kartı geri getirirdi.
        const yeniEskiKart = [...(tuvaller ?? []).flatMap((t) => t.duzen), ...duzen].some((o) => o.wid === "tasarim" && !o.ayar.tasarimId && !mevcut.has(o.oid));
        if (yeniEskiKart) throw new HttpHatasi(409, "widget-eski-istemci", "Widget kimliği eski biçimde. Sayfayı yenileyip güncel editörü kullanın.");
        if (eskiTasarimlar.rows.filter((r) => !r.silindi).length + [...tasarimlar.keys()].filter((id) => !mevcut.has(id)).length > 1000) throw new HttpHatasi(422, "gecersiz-girdi", "Kütüphaneye en fazla 1000 widget kaydedilebilir.");
        const degisen = await c.query<{ id: string }>(
          `INSERT INTO kullanici_widget_tasarimi (kullanici_id, id, w, h, tasarim)
           SELECT $1, t.id, t.w, t.h, t.tasarim FROM jsonb_to_recordset($2::jsonb) AS t(id text, w int, h int, tasarim jsonb)
           ON CONFLICT (kullanici_id, id) DO UPDATE SET w = EXCLUDED.w, h = EXCLUDED.h, tasarim = EXCLUDED.tasarim, guncelleme = now()
           WHERE NOT kullanici_widget_tasarimi.silindi
             AND EXCLUDED.id = $3::text
             AND (kullanici_widget_tasarimi.w, kullanici_widget_tasarimi.h, kullanici_widget_tasarimi.tasarim) IS DISTINCT FROM (EXCLUDED.w, EXCLUDED.h, EXCLUDED.tasarim)
           RETURNING id`,
          [k.kullaniciId, JSON.stringify([...tasarimlar.values()]), tasarimKaydi?.id ?? null],
        );
        if (degisen.rowCount) {
          const ids = new Set(degisen.rows.map((r) => r.id));
          const ozetle = (r: { id: string; w: number | null; h: number | null; tasarim: unknown }) => ({ id: r.id, icerikOzeti: createHash("sha256").update(JSON.stringify([r.w, r.h, r.tasarim])).digest("hex") });
          await denetimYaz(c, { kullanici: k.kullaniciAdi, tablo: "kullanici_widget_tasarimi", islem: "GÜNCELLE", olay: "WIDGET_TASARIM_KAYDET", eski: eskiTasarimlar.rows.filter((r) => ids.has(r.id)).map(ozetle), yeni: [...tasarimlar.values()].filter((r) => ids.has(r.id)).map(ozetle) });
        }
      }
      if (tuvaller?.length) {
        const eski = await c.query<{ id: string; ad: string; duzen: unknown[]; notMetin: string }>(
          'SELECT id, ad, duzen, not_metin AS "notMetin" FROM kullanici_ana_tuval WHERE kullanici_id = $1 AND id = ANY($2::text[]) ORDER BY id',
          [k.kullaniciId, tuvaller.map((t) => t.id)],
        );
        await c.query(
          `INSERT INTO kullanici_ana_tuval (kullanici_id, id, ad, duzen, not_metin)
           SELECT $1, t.id, t.ad, t.duzen, t."notMetin"
           FROM jsonb_to_recordset($2::jsonb) AS t(id text, ad text, duzen jsonb, "notMetin" text)
           ON CONFLICT (kullanici_id, id) DO UPDATE
             SET ad = EXCLUDED.ad, duzen = EXCLUDED.duzen, not_metin = EXCLUDED.not_metin, guncelleme = now()`,
          [k.kullaniciId, JSON.stringify(tuvaller)],
        );
        const sayi = await c.query<{ adet: number }>("SELECT count(*)::int AS adet FROM kullanici_ana_tuval WHERE kullanici_id = $1", [k.kullaniciId]);
        if (sayi.rows[0]!.adet > 12) throw new HttpHatasi(422, "gecersiz-girdi", "En fazla 12 kişisel tuval oluşturabilirsiniz");
        // Kişisel notu, başlığı ve widget ayarlarını ortak denetim ekranına açmadan değişikliği izle.
        const ozetle = (t: { id: string; ad: string; duzen: unknown[]; notMetin: string }) => ({
          id: t.id, widgetSayisi: t.duzen.length,
          icerikOzeti: createHash("sha256").update(JSON.stringify([t.ad, t.duzen, t.notMetin])).digest("hex"),
        });
        await denetimYaz(c, {
          kullanici: k.kullaniciAdi, tablo: "kullanici_ana_tuval", islem: "GÜNCELLE", olay: "ANA_TUVAL_KAYDET",
          eski: eski.rows.map(ozetle), yeni: tuvaller.map(ozetle),
        });
      }
      return (await anaDuzenGetir(c, k))!;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpHatasi(422, "gecersiz-girdi", "Bu adda bir tuval zaten var");
    throw e;
  }
}

/** Kişisel tasarım ve bütün tuval kullanımları aynı işlemde silinir; içerik saklanmaz. */
export async function anaWidgetTamamenSil(db: Havuz, k: Kimlik, a: unknown[]) {
  const g = z.tuple([z.string().min(1).max(40)]).safeParse(a);
  if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz widget kimliği");
  const [id] = g.data;
  return islem(db, async (c) => {
    const ust = await c.query("SELECT kullanici_id FROM kullanici_ana_duzen WHERE kullanici_id = $1 FOR UPDATE", [k.kullaniciId]);
    if (!ust.rowCount) throw new HttpHatasi(404, "bulunamadi", "Widget bulunamadı");
    const eski = await c.query<{ id: string; silindi: boolean }>("SELECT id, silindi FROM kullanici_widget_tasarimi WHERE kullanici_id = $1 AND id = $2", [k.kullaniciId, id]);
    if (!eski.rowCount) throw new HttpHatasi(404, "bulunamadi", "Widget bulunamadı");
    if (!eski.rows[0]!.silindi) {
      // WITH ORDINALITY diğer kartların sırasını ve yerleşimlerini korur.
      for (const tablo of ["kullanici_ana_duzen", "kullanici_ana_tuval"] as const) {
        await c.query(
          `UPDATE ${tablo} d SET duzen = (
             SELECT COALESCE(jsonb_agg(e ORDER BY sira), '[]'::jsonb)
             FROM jsonb_array_elements(d.duzen) WITH ORDINALITY AS a(e, sira)
             WHERE NOT (e->>'wid' = 'tasarim' AND COALESCE(NULLIF(e->'ayar'->>'tasarimId', ''), e->>'oid') = $2)
           ), guncelleme = now()
           WHERE d.kullanici_id = $1 AND EXISTS (
             SELECT 1 FROM jsonb_array_elements(d.duzen) e
             WHERE e->>'wid' = 'tasarim' AND COALESCE(NULLIF(e->'ayar'->>'tasarimId', ''), e->>'oid') = $2
           )`, [k.kullaniciId, id],
        );
      }
      await c.query("UPDATE kullanici_widget_tasarimi SET tasarim = NULL, w = NULL, h = NULL, silindi = true, guncelleme = now() WHERE kullanici_id = $1 AND id = $2", [k.kullaniciId, id]);
      await denetimYaz(c, { kullanici: k.kullaniciAdi, tablo: "kullanici_widget_tasarimi", islem: "SİL", olay: "WIDGET_TAMAMEN_SIL", eski: { id, silindi: false }, yeni: { id, silindi: true } });
    }
    return (await anaDuzenGetir(c, k))!;
  });
}

export async function anaWidgetVeri(db: Havuz, k: Kimlik, a: unknown[]) {
  if (!izinVar(k, "firma.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (firma.oku)");
  const g = veriSema.safeParse(a);
  if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz widget veri isteği");
  const [yil, ay, hamFirmaId, hamAnahtarlar] = g.data;
  const firmaId = hamFirmaId ?? null;
  if (firmaId !== null && !k.tumFirmalar && !firmaErisimi(k, firmaId)) {
    throw new HttpHatasi(403, "izin-yok", "Bu firmaya erişim izniniz yok");
  }

  let firmaIds: number[];
  if (firmaId !== null) {
    firmaIds = [firmaId];
  } else {
    const fr = await db.query<{ id: number }>("SELECT id::int AS id FROM firma WHERE aktif ORDER BY kod, id");
    firmaIds = fr.rows.map((r) => r.id).filter((id) => k.tumFirmalar || firmaErisimi(k, id));
  }

  const istek = new Set(hamAnahtarlar);
  const { bas, son, donem, gunSayisi } = aySinirlari(yil, ay);
  const bugun = istanbulBugun();
  const ucretGor = izinVar(k, "alan.ucret") && izinVar(k, "bordro.oku");
  const sonuc: Record<string, unknown> = {};
  const gorevler: Array<Promise<void>> = [];
  const bosFirma = firmaIds.length === 0;

  if (istek.has("onayKuyrugu")) {
    gorevler.push((async () => {
      if (bosFirma || !(izinVar(k, "bordro.oku") || izinVar(k, "puantaj.oku") || izinVar(k, "otomasyon.oku"))) {
        sonuc.onayKuyrugu = null;
        return;
      }
      const satirlar: Array<{
        id: string;
        tur: "Kadro" | "Mesai" | "Prim" | "Yan Hak" | "Otomasyon";
        baslik: string;
        kisi: string;
        firmaKisa: string;
        tutarKurus: number | null;
        tarih: string;
        hedefModul: string;
      }> = [];

      if (izinVar(k, "bordro.oku")) {
        const alanUcret = izinVar(k, "alan.ucret");
        const mr = await tabloYoksa(() => db.query<{
          id: number; kaynak_modul: string; kalem: string; net_kurus: string | null; oneri_zamani: Date;
          ad: string; soyad: string; kod: string;
        }>(
          `SELECT m.id::int AS id, m.kaynak_modul, m.kalem,
                  ${alanUcret ? "m.net_kurus::text" : "NULL::text"} AS net_kurus,
                  m.oneri_zamani, p.ad, p.soyad, f.kod
           FROM modul_onerisi m
           JOIN personel p ON p.id = m.personel_id
           JOIN firma f ON f.id = m.firma_id
           WHERE m.firma_id = ANY($1::bigint[]) AND m.yil = $2 AND m.ay = $3 AND m.durum = 'onerildi'
           ORDER BY m.oneri_zamani DESC LIMIT 15`,
          [firmaIds, yil, ay],
        ), { rows: [] });
        for (const x of mr.rows) {
          const km = x.kaynak_modul.toLocaleLowerCase("tr");
          const tur: "Mesai" | "Prim" | "Yan Hak" = km.includes("mesai") ? "Mesai" : km.includes("yan") || km.includes("yemek") ? "Yan Hak" : "Prim";
          satirlar.push({
            id: `mo-${x.id}`,
            tur,
            baslik: `${x.kalem} önerisi`,
            kisi: `${x.ad} ${x.soyad}`,
            firmaKisa: x.kod,
            tutarKurus: alanUcret && x.net_kurus !== null ? D(x.net_kurus).round().toNumber() : null,
            tarih: x.oneri_zamani instanceof Date ? x.oneri_zamani.toISOString().slice(0, 10) : String(x.oneri_zamani).slice(0, 10),
            hedefModul: tur === "Mesai" ? "mesai" : tur === "Yan Hak" ? "yhOzet" : "prim",
          });
        }
      }

      if (izinVar(k, "otomasyon.oku")) {
        const or = await tabloYoksa(() => db.query<{
          id: number; olusturma: Date; kural_adi: string; kod: string;
        }>(
          `SELECT o.id::int AS id, o.olusturma, o.kural_adi, f.kod
           FROM otomasyon_onerisi o
           JOIN firma f ON f.id = o.firma_id
           WHERE o.firma_id = ANY($1::bigint[]) AND o.durum IN ('BEKLİYOR', 'YAPILACAK')
           ORDER BY o.olusturma DESC LIMIT 8`,
          [firmaIds],
        ), { rows: [] });
        for (const x of or.rows) {
          satirlar.push({
            id: `ot-${x.id}`,
            tur: "Otomasyon",
            baslik: x.kural_adi,
            kisi: "Onay kutusu",
            firmaKisa: x.kod,
            tutarKurus: null,
            tarih: x.olusturma instanceof Date ? x.olusturma.toISOString().slice(0, 10) : String(x.olusturma).slice(0, 10),
            hedefModul: "otomasyon",
          });
        }
      }

      sonuc.onayKuyrugu = { toplam: satirlar.length, satirlar };
    })());
  }

  if (istek.has("riskEk")) {
    gorevler.push((async () => {
      if (bosFirma) {
        sonuc.riskEk = { mesai270: null, eksikEvrak: null, sgkPdf: null, eksikGun: null };
        return;
      }
      const [mesai270, eksikEvrak, sgkPdf, eksikGun] = await Promise.all([
        (izinVar(k, "mesai.oku") && izinVar(k, "puantaj.oku"))
          ? tabloYoksaDeger(async () => {
              const r = await db.query<{ c: number }>(
                `SELECT COUNT(*)::int AS c FROM (
                   SELECT m.personel_id FROM mesai_onay m JOIN personel p ON p.id = m.personel_id
                   WHERE p.firma_id = ANY($1::bigint[]) AND m.yil = $2 AND p.isten_cikis IS NULL
                   GROUP BY m.personel_id HAVING SUM(m.fazla_dk) >= 14400
                 ) t`,
                [firmaIds, yil],
              );
              return r.rows[0]?.c ?? 0;
            }, 0)
          : Promise.resolve(null),
        izinVar(k, "personel.oku")
          ? tabloYoksaDeger(async () => {
              // SÖZLEŞME döneme bağlıdır: yalnız kendi personel_id kaydı sayılır (kisi_id ile eski istihdamdan sayılmaz)
              const r = await db.query<{ c: number }>(
                `SELECT COUNT(*)::int AS c FROM personel p
                 WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL
                   AND NOT EXISTS (
                     SELECT 1 FROM personel_belgesi b
                     WHERE b.personel_id = p.id AND b.tur = 'SÖZLEŞME'
                   )`,
                [firmaIds],
              );
              return r.rows[0]?.c ?? 0;
            }, 0)
          : Promise.resolve(null),
        (izinVar(k, "sgkrapor.oku") && izinVar(k, "kaynak.oku"))
          ? tabloYoksaDeger(async () => {
              const r = await db.query<{ c: number }>(
                `SELECT COUNT(*)::int AS c FROM veri_kaynagi_dosya d
                 JOIN veri_kaynagi v ON v.id = d.kaynak_id
                 WHERE v.hedef = 'sgk_rapor' AND d.okundu IS NULL AND (v.firma_id = ANY($1::bigint[]) OR ($2::boolean AND v.firma_id IS NULL))`,
                [firmaIds, k.tumFirmalar],
              );
              return r.rows[0]?.c ?? 0;
            }, 0)
          : Promise.resolve(null),
        (izinVar(k, "puantaj.oku") && izinVar(k, "izin.oku"))
          ? tabloYoksaDeger(async () => {
              const r = await db.query<{ c: number }>(
                `SELECT COUNT(*)::int AS c FROM eksik_gun_onay e
                 JOIN personel p ON p.id = e.personel_id
                 WHERE p.firma_id = ANY($1::bigint[]) AND e.yil = $2 AND e.ay = $3 AND e.belge_islendi = FALSE`,
                [firmaIds, yil, ay],
              );
              return r.rows[0]?.c ?? 0;
            }, 0)
          : Promise.resolve(null),
      ]);
      sonuc.riskEk = { mesai270, eksikEvrak, sgkPdf, eksikGun };
    })());
  }

  if (istek.has("denemeSuresi")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "personel.oku")) { sonuc.denemeSuresi = null; return; }
      const r = await db.query<{
        id: number; ad: string; soyad: string; yer: string; kod: string; sozlesme_turu: string; bitis: string;
      }>(
        `SELECT p.id::int AS id, p.ad, p.soyad, COALESCE(l.ad, s.ad, '') AS yer, f.kod,
                p.sozlesme_turu, (p.ise_giris + INTERVAL '60 days')::date::text AS bitis
         FROM personel p
         JOIN firma f ON f.id = p.firma_id
         LEFT JOIN sube s ON s.id = p.sube_id
         LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
         WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL
           AND (
             (p.ise_giris + INTERVAL '60 days')::date BETWEEN ($2::date - 3) AND ($2::date + 35)
             OR p.sozlesme_turu = 'BELİRLİ'
           )
         ORDER BY (p.ise_giris + INTERVAL '60 days') ASC LIMIT 12`,
        [firmaIds, bugun],
      );
      sonuc.denemeSuresi = r.rows.map((x) => ({
        id: x.id,
        adSoyad: `${x.ad} ${x.soyad}`,
        yer: x.yer,
        firmaKisa: x.kod,
        tip: x.sozlesme_turu === "BELİRLİ" ? "Belirli süreli" as const : "Deneme süresi" as const,
        kalanGun: gunFarki(x.bitis, bugun),
        tarih: x.bitis,
      }));
    })());
  }

  if (istek.has("aydanAyaFark")) {
    gorevler.push((async () => {
      if (bosFirma || !ucretGor) { sonuc.aydanAyaFark = null; return; }
      const o = oncekiAy(yil, ay);
      const sorgu = async (yy: number, aa: number) => {
        const s = aySinirlari(yy, aa);
        const r = await db.query<{
          brut: string; maliyet: string; giris_brut: string; cikis_brut: string; giris_maliyet: string; cikis_maliyet: string;
        }>(
          `WITH satir AS (
             SELECT b.brut_toplam_kurus::numeric AS brut,
                    (b.brut_toplam_kurus::numeric
                      + COALESCE((b.sonuc->>'isverenSgk')::numeric, 0) * 100
                      + COALESCE((b.sonuc->>'isverenIssizlik')::numeric, 0) * 100
                      - COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0) * 100) AS maliyet,
                    (p.ise_giris BETWEEN $4::date AND $5::date) AS yeni_giris,
                    (p.isten_cikis BETWEEN $4::date AND $5::date) AS cikis
             FROM bordro_satiri b
             JOIN bordro_donemi d ON d.id = b.donem_id
             JOIN sube s ON s.id = d.sube_id
             JOIN personel p ON p.id = b.personel_id
             WHERE s.firma_id = ANY($1::bigint[]) AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1
           )
           SELECT COALESCE(SUM(brut), 0)::text AS brut,
                  COALESCE(SUM(maliyet), 0)::text AS maliyet,
                  COALESCE(SUM(brut) FILTER (WHERE yeni_giris), 0)::text AS giris_brut,
                  COALESCE(SUM(brut) FILTER (WHERE cikis), 0)::text AS cikis_brut,
                  COALESCE(SUM(maliyet) FILTER (WHERE yeni_giris), 0)::text AS giris_maliyet,
                  COALESCE(SUM(maliyet) FILTER (WHERE cikis), 0)::text AS cikis_maliyet
           FROM satir`,
          [firmaIds, yy, aa, s.bas, s.son],
        );
        const row = r.rows[0]!;
        return {
          brut: D(row.brut).round().toNumber(),
          maliyet: D(row.maliyet).round().toNumber(),
          girisBrut: D(row.giris_brut).round().toNumber(),
          cikisBrut: D(row.cikis_brut).round().toNumber(),
          girisMaliyet: D(row.giris_maliyet).round().toNumber(),
          cikisMaliyet: D(row.cikis_maliyet).round().toNumber(),
        };
      };
      const [bu, onc] = await Promise.all([sorgu(yil, ay), sorgu(o.yil, o.ay)]);
      const girisBrutEtkisi = bu.girisBrut;
      const cikisBrutEtkisi = -onc.cikisBrut;
      const girisMaliyetEtkisi = bu.girisMaliyet;
      const cikisMaliyetEtkisi = -onc.cikisMaliyet;
      sonuc.aydanAyaFark = {
        oncekiBrutKurus: onc.brut,
        buBrutKurus: bu.brut,
        oncekiMaliyetKurus: onc.maliyet,
        buMaliyetKurus: bu.maliyet,
        girisEtkisiKurus: girisBrutEtkisi,
        cikisEtkisiKurus: cikisBrutEtkisi,
        girisMaliyetEtkisiKurus: girisMaliyetEtkisi,
        cikisMaliyetEtkisiKurus: cikisMaliyetEtkisi,
        digerBrutFarkKurus: (bu.brut - onc.brut) - girisBrutEtkisi - cikisBrutEtkisi,
        digerMaliyetFarkKurus: (bu.maliyet - onc.maliyet) - girisMaliyetEtkisi - cikisMaliyetEtkisi,
      };
    })());
  }

  if (istek.has("eksikEvrak")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "personel.oku")) { sonuc.eksikEvrak = null; return; }
      const aranan = ["SÖZLEŞME", "KİMLİK", "SAĞLIK RAPORU"];
      const cte = `
        WITH durum AS (
          SELECT p.id, p.ad, p.soyad, COALESCE(l.ad, s.ad, '') AS yer, p.ise_giris,
                 EXISTS (SELECT 1 FROM personel_belgesi b WHERE b.personel_id = p.id AND b.tur = 'SÖZLEŞME') AS soz_var,
                 (EXISTS (SELECT 1 FROM personel_belgesi b WHERE b.personel_id = p.id AND b.tur = 'KİMLİK')
                  OR (p.kisi_id IS NOT NULL AND EXISTS (SELECT 1 FROM personel_belgesi b WHERE b.kisi_id = p.kisi_id AND b.tur = 'KİMLİK'))) AS kim_var,
                 (EXISTS (SELECT 1 FROM personel_belgesi b WHERE b.personel_id = p.id AND b.tur = 'SAĞLIK RAPORU')
                  OR (p.kisi_id IS NOT NULL AND EXISTS (SELECT 1 FROM personel_belgesi b WHERE b.kisi_id = p.kisi_id AND b.tur = 'SAĞLIK RAPORU'))) AS sag_var
          FROM personel p
          LEFT JOIN sube s ON s.id = p.sube_id
          LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
          WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL
        )`;
      const [ozetR, listeR] = await Promise.all([
        tabloYoksa(() => db.query<{
          toplam: number; tam: number; soz_eksik: number; kim_eksik: number; sag_eksik: number;
        }>(
          `${cte}
           SELECT COUNT(*)::int AS toplam,
                  COUNT(*) FILTER (WHERE soz_var AND kim_var AND sag_var)::int AS tam,
                  COUNT(*) FILTER (WHERE NOT soz_var)::int AS soz_eksik,
                  COUNT(*) FILTER (WHERE NOT kim_var)::int AS kim_eksik,
                  COUNT(*) FILTER (WHERE NOT sag_var)::int AS sag_eksik
           FROM durum`,
          [firmaIds],
        ), { rows: [{ toplam: 0, tam: 0, soz_eksik: 0, kim_eksik: 0, sag_eksik: 0 }] }),
        tabloYoksa(() => db.query<{ id: number; ad: string; soyad: string; yer: string; tur: string; ise_giris: string }>(
          `${cte}, eksikler AS (
             SELECT id, ad, soyad, yer, 'SÖZLEŞME' AS tur, ise_giris FROM durum WHERE NOT soz_var
             UNION ALL
             SELECT id, ad, soyad, yer, 'KİMLİK' AS tur, ise_giris FROM durum WHERE NOT kim_var
             UNION ALL
             SELECT id, ad, soyad, yer, 'SAĞLIK RAPORU' AS tur, ise_giris FROM durum WHERE NOT sag_var
           )
           SELECT id::int, ad, soyad, yer, tur, ise_giris::text FROM eksikler ORDER BY ise_giris DESC, id DESC LIMIT 24`,
          [firmaIds],
        ), { rows: [] }),
      ]);
      const o = ozetR.rows[0] ?? { toplam: 0, tam: 0, soz_eksik: 0, kim_eksik: 0, sag_eksik: 0 };
      sonuc.eksikEvrak = {
        skorYuzde: o.toplam ? Number(((o.tam / o.toplam) * 100).toFixed(1)) : 100,
        toplamKisi: o.toplam,
        tamKisi: o.tam,
        turler: [
          { tur: aranan[0]!, eksik: o.soz_eksik },
          { tur: aranan[1]!, eksik: o.kim_eksik },
          { tur: aranan[2]!, eksik: o.sag_eksik },
        ],
        liste: listeR.rows.map((x) => ({
          id: x.id,
          adSoyad: `${x.ad} ${x.soyad}`,
          yer: x.yer,
          tur: x.tur,
          girisGun: Math.max(0, -gunFarki(x.ise_giris, bugun)),
        })),
      };
    })());
  }

  if (istek.has("tesvik")) {
    gorevler.push((async () => {
      if (bosFirma || !ucretGor) { sonuc.tesvik = null; return; }
      const oku = async (ayKosul: string) => {
        const r = await db.query<{ kanun: string; tutar: string }>(
          `SELECT COALESCE(NULLIF(p.kanun_no, ''), 'DİĞER') AS kanun,
                  COALESCE(SUM(COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0) * 100), 0)::text AS tutar
           FROM bordro_satiri b
           JOIN bordro_donemi d ON d.id = b.donem_id
           JOIN sube s ON s.id = d.sube_id
           JOIN personel p ON p.id = b.personel_id
           WHERE s.firma_id = ANY($1::bigint[]) AND d.yil = $2 AND ${ayKosul} AND d.puantaj_no = 1
           GROUP BY 1 ORDER BY SUM(COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0)) DESC`,
          [firmaIds, yil, ay],
        );
        const kalemler = r.rows
          .map((x) => ({ kod: x.kanun, tutarKurus: D(x.tutar).round().toNumber() }))
          .filter((x) => x.tutarKurus > 0);
        const toplam = kalemler.reduce((t, x) => t + x.tutarKurus, 0);
        return { kalemler, toplam };
      };
      const [buAy, buYil] = await Promise.all([oku("d.ay = $3"), oku("d.ay <= $3")]);
      sonuc.tesvik = {
        ayToplamKurus: buAy.toplam,
        yilToplamKurus: buYil.toplam,
        ayKalemler: buAy.kalemler,
        yilKalemler: buYil.kalemler,
      };
    })());
  }

  if (istek.has("magazaReel")) {
    gorevler.push((async () => {
      // Satış verisi grup genelidir (satis_dosya'da firma_id yok): yalnız tumFirmalar kullanıcılarına açıktır.
      if (bosFirma || !k.tumFirmalar || !ucretGor || !izinVar(k, "muhasebe.oku")) { sonuc.magazaReel = null; return; }
      const r = await tabloYoksa(() => db.query<{
        lokasyon_id: number; ad: string; maliyet: string; ciro: string;
      }>(
        `WITH lm AS (
           SELECT l.id AS lokasyon_id, l.ad,
                  COALESCE(SUM(b.brut_toplam_kurus::numeric + (COALESCE((b.sonuc->>'isverenSgk')::numeric, 0) + COALESCE((b.sonuc->>'isverenIssizlik')::numeric, 0) - COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0)) * 100), 0) AS maliyet
           FROM bordro_satiri b
           JOIN bordro_donemi d ON d.id = b.donem_id
           JOIN sube s ON s.id = d.sube_id
           JOIN personel p ON p.id = b.personel_id
           JOIN lokasyon l ON l.id = p.lokasyon_id
           WHERE s.firma_id = ANY($1::bigint[]) AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1
           GROUP BY l.id, l.ad
         ), sc AS (
           SELECT UPPER(BTRIM(COALESCE(m2.ad, m.ad)) COLLATE "tr-TR-x-icu") AS ad_key, SUM(sk.net_kurus::numeric) AS ciro
           FROM satis_ay_kisi sk
           JOIN satis_dosya sd ON sd.id = sk.dosya_id AND sd.durum = 'ONAYLI' AND sd.yil = $2 AND sd.ay = $3
           JOIN satis_magaza m ON m.id = sk.magaza_id
           LEFT JOIN satis_magaza m2 ON m2.id = m.birlesen_id
           GROUP BY 1
         )
         SELECT lm.lokasyon_id::int, lm.ad, lm.maliyet::text AS maliyet, COALESCE(sc.ciro, 0)::text AS ciro
         FROM lm LEFT JOIN sc ON sc.ad_key = UPPER(BTRIM(lm.ad) COLLATE "tr-TR-x-icu")
         WHERE COALESCE(sc.ciro, 0) > 0
         ORDER BY (lm.maliyet / NULLIF(sc.ciro, 0)) DESC LIMIT 12`,
        [firmaIds, yil, ay],
      ), { rows: [] });
      sonuc.magazaReel = r.rows.map((x) => {
        const m = D(x.maliyet);
        const c = D(x.ciro);
        return {
          lokasyonId: x.lokasyon_id,
          ad: x.ad,
          maliyetKurus: m.round().toNumber(),
          ciroKurus: c.round().toNumber(),
          oranYuzde: c.gt(0) ? Number(m.div(c).mul(100).toFixed(1)) : 0,
        };
      });
    })());
  }

  if (istek.has("kidemYuku")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "personel.oku")) { sonuc.kidemYuku = null; return; }
      const r = await db.query<{
        ise_giris: string; kidem_baslangic: string | null; yillik_izin_devir_gun: string; ucret_kurus: string;
      }>(
        `SELECT p.ise_giris::text, p.kidem_baslangic::text,
                COALESCE(p.yillik_izin_devir_gun, 0)::text AS yillik_izin_devir_gun,
                ${ucretGor ? "COALESCE(p.ucret_kurus, 0)::text" : "'0'"} AS ucret_kurus
         FROM personel p
         WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL`,
        [firmaIds],
      );
      const kovalar = [
        { etiket: "0-1y", kisi: 0 },
        { etiket: "1-3y", kisi: 0 },
        { etiket: "3-5y", kisi: 0 },
        { etiket: "5+y", kisi: 0 },
      ];
      let toplamIzinGun = D(0);
      let toplamKidem = D(0);
      for (const p of r.rows) {
        const bas = p.kidem_baslangic || p.ise_giris;
        const gun = Math.max(0, -gunFarki(bas, bugun));
        const yilSure = gun / 365.25;
        if (yilSure < 1) kovalar[0]!.kisi++;
        else if (yilSure < 3) kovalar[1]!.kisi++;
        else if (yilSure < 5) kovalar[2]!.kisi++;
        else kovalar[3]!.kisi++;
        toplamIzinGun = toplamIzinGun.plus(p.yillik_izin_devir_gun || "0");
        if (ucretGor && yilSure >= 1) {
          toplamKidem = toplamKidem.plus(D(p.ucret_kurus || "0").mul(yilSure));
        }
      }
      const aktif = r.rows.length;
      sonuc.kidemYuku = {
        toplamKidemKurus: ucretGor ? toplamKidem.round().toNumber() : null,
        toplamIzinGun: toplamIzinGun.round().toNumber(),
        aktifKisi: aktif,
        dilimler: kovalar.map((x) => ({
          etiket: x.etiket,
          kisi: x.kisi,
          oranYuzde: aktif ? Math.round((x.kisi / aktif) * 100) : 0,
        })),
      };
    })());
  }

  if (istek.has("beyanname")) {
    gorevler.push((async () => {
      if (bosFirma || !(izinVar(k, "beyanname.oku") || izinVar(k, "bordro.oku"))) { sonuc.beyanname = null; return; }
      const r = await db.query<{
        firma_id: number; kod: string; unvan: string; sube_say: number; kilitli_say: number; kayitli_kisi: number; aktif_kisi: number; banka_hazir: number;
      }>(
        `WITH sub AS (SELECT firma_id, COUNT(*)::int AS sube_say FROM sube WHERE firma_id = ANY($1::bigint[]) GROUP BY firma_id),
              brd AS (SELECT s.firma_id,
                             COUNT(DISTINCT d.id) FILTER (WHERE d.durum = 'KİLİTLİ')::int AS kilitli_say,
                             COUNT(DISTINCT b.personel_id)::int AS kayitli_kisi
                      FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
                      LEFT JOIN bordro_satiri b ON b.donem_id = d.id
                      WHERE s.firma_id = ANY($1::bigint[]) AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1
                      GROUP BY s.firma_id),
              prs AS (SELECT firma_id, COUNT(*)::int AS aktif_kisi FROM personel WHERE firma_id = ANY($1::bigint[]) AND isten_cikis IS NULL GROUP BY firma_id),
              bnk AS (SELECT firma_id, COUNT(*)::int AS banka_hazir FROM finans_odeme WHERE firma_id = ANY($1::bigint[]) AND donem = $4 AND tur IN ('MAAS_1','MAAS_2') GROUP BY firma_id)
         SELECT f.id::int AS firma_id, f.kod, f.unvan,
                COALESCE(sub.sube_say, 0)::int AS sube_say,
                COALESCE(brd.kilitli_say, 0)::int AS kilitli_say,
                COALESCE(brd.kayitli_kisi, 0)::int AS kayitli_kisi,
                COALESCE(prs.aktif_kisi, 0)::int AS aktif_kisi,
                COALESCE(bnk.banka_hazir, 0)::int AS banka_hazir
         FROM firma f
         LEFT JOIN sub ON sub.firma_id = f.id
         LEFT JOIN brd ON brd.firma_id = f.id
         LEFT JOIN prs ON prs.firma_id = f.id
         LEFT JOIN bnk ON bnk.firma_id = f.id
         WHERE f.id = ANY($1::bigint[]) ORDER BY f.kod`,
        [firmaIds, yil, ay, donem],
      );
      sonuc.beyanname = r.rows.map((x) => {
        const tamKilit = x.sube_say > 0 && x.kilitli_say >= x.sube_say;
        const durum: "Hazır" | "Kontrol" | "Eksik" = tamKilit ? "Hazır" : x.kayitli_kisi > 0 ? "Kontrol" : "Eksik";
        return {
          firmaId: x.firma_id,
          kod: x.kod,
          unvan: x.unvan,
          eBildirge: durum,
          muhsgk: durum,
          karsilastirma: x.kayitli_kisi >= x.aktif_kisi && x.aktif_kisi > 0 ? "Hazır" : x.kayitli_kisi > 0 ? "Kontrol" : "Eksik",
          banka: x.banka_hazir > 0 ? "Hazır" : x.kayitli_kisi > 0 ? "Kontrol" : "Eksik",
        };
      });
    })());
  }

  if (istek.has("normKadro")) {
    gorevler.push((async () => {
      if (bosFirma || !(izinVar(k, "puantaj.oku") && izinVar(k, "lokasyon.oku"))) { sonuc.normKadro = null; return; }
      const [lr, tr] = await Promise.all([
        db.query<{ id: number; kod: string; ad: string; norm: number; fiili: number }>(
          `WITH fiili AS (
             SELECT lokasyon_id, COUNT(*)::int AS adet FROM personel
             WHERE firma_id = ANY($1::bigint[]) AND isten_cikis IS NULL AND norm_kadro_disi = FALSE AND lokasyon_id IS NOT NULL
             GROUP BY lokasyon_id
           )
           SELECT l.id::int AS id, l.kod, l.ad,
                  COALESCE(h.norm, l.norm_kadro, 0)::int AS norm,
                  COALESCE(fiili.adet, 0)::int AS fiili
           FROM lokasyon l
           LEFT JOIN norm_kadro_hedef h ON h.lokasyon_id = l.id AND h.yil = $2 AND h.ay = $3
           LEFT JOIN fiili ON fiili.lokasyon_id = l.id
           WHERE l.firma_id = ANY($1::bigint[]) AND l.aktif = TRUE AND COALESCE(h.norm, l.norm_kadro, 0) > 0
           ORDER BY ABS(COALESCE(fiili.adet, 0) - COALESCE(h.norm, l.norm_kadro, 0)) DESC, l.ad
           LIMIT 20`,
          [firmaIds, yil, ay],
        ),
        tabloYoksaDeger(async () => {
          const t = await db.query<{ c: number }>(
            `SELECT COUNT(*)::int AS c FROM norm_kadro_talep t
             JOIN lokasyon l ON l.id = t.lokasyon_id
             WHERE l.firma_id = ANY($1::bigint[]) AND t.durum NOT IN ('KAPANDI','İPTAL')`,
            [firmaIds],
          );
          return t.rows[0]?.c ?? 0;
        }, 0),
      ]);
      sonuc.normKadro = {
        acikTalep: tr,
        satirlar: lr.rows.map((x) => ({
          lokasyonId: x.id,
          kod: x.kod,
          ad: x.ad,
          norm: x.norm,
          fiili: x.fiili,
          fark: x.fiili - x.norm,
        })),
      };
    })());
  }

  if (istek.has("primKota")) {
    gorevler.push((async () => {
      // Satış ve kota tabloları grup genelidir (firma_id yok): yalnız tumFirmalar kullanıcılarına açıktır.
      if (bosFirma || !k.tumFirmalar || !izinVar(k, "prim.oku") || !izinVar(k, "alan.ucret")) { sonuc.primKota = null; return; }
      const r = await tabloYoksa(() => db.query<{
        magaza_id: number; ad: string; satis: string; kota: string;
      }>(
        `WITH satis AS (
           SELECT COALESCE(m.birlesen_id, m.id) AS magaza_id, SUM(sk.net_kurus::numeric) AS satis_kurus
           FROM satis_ay_kisi sk
           JOIN satis_dosya sd ON sd.id = sk.dosya_id AND sd.durum = 'ONAYLI' AND sd.yil = $1 AND sd.ay = $2
           JOIN satis_magaza m ON m.id = sk.magaza_id
           GROUP BY 1
         ), kota AS (
           SELECT COALESCE(m.birlesen_id, m.id) AS magaza_id, SUM(mk.kota_kurus::numeric) AS kota_kurus
           FROM satis_magaza_kota mk
           JOIN satis_dosya sd ON sd.id = mk.dosya_id AND sd.durum = 'ONAYLI' AND sd.yil = $1 AND sd.ay = $2
           JOIN satis_magaza m ON m.id = mk.magaza_id
           GROUP BY 1
         )
         SELECT sm.id::int AS magaza_id, sm.ad, COALESCE(s.satis_kurus, 0)::text AS satis, COALESCE(k.kota_kurus, 0)::text AS kota
         FROM satis s
         JOIN kota k ON k.magaza_id = s.magaza_id
         JOIN satis_magaza sm ON sm.id = s.magaza_id
         WHERE k.kota_kurus > 0
         ORDER BY (s.satis_kurus / NULLIF(k.kota_kurus, 0)) DESC LIMIT 16`,
        [yil, ay],
      ), { rows: [] });
      sonuc.primKota = r.rows.map((x) => {
        const s = D(x.satis);
        const q = D(x.kota);
        return {
          magazaId: x.magaza_id,
          ad: x.ad,
          satisKurus: s.round().toNumber(),
          kotaKurus: q.round().toNumber(),
          oranYuzde: q.gt(0) ? Math.round(s.div(q).mul(100).toNumber()) : 0,
        };
      });
    })());
  }

  if (istek.has("puantajIsi")) {
    gorevler.push((async () => {
      if (bosFirma || !(izinVar(k, "puantaj.oku") && izinVar(k, "izin.oku"))) { sonuc.puantajIsi = null; return; }
      const r = await db.query<{
        gun: number; yillik: number; rapor: number; devamsiz: number; diger: number;
      }>(
        `WITH gunler AS (SELECT generate_series($2::date, $3::date, '1 day')::date AS g)
         SELECT EXTRACT(DAY FROM g.g)::int AS gun,
                COUNT(*) FILTER (WHERE i.tur = 'YILLIK')::int AS yillik,
                COUNT(*) FILTER (WHERE i.tur = 'RAPOR')::int AS rapor,
                COUNT(*) FILTER (WHERE i.tur = 'DEVAMSIZLIK')::int AS devamsiz,
                COUNT(*) FILTER (WHERE i.tur IS NOT NULL AND i.tur NOT IN ('YILLIK','RAPOR','DEVAMSIZLIK'))::int AS diger
         FROM gunler g
         LEFT JOIN personel_izni i ON g.g BETWEEN i.baslangic AND i.bitis
           AND EXISTS (SELECT 1 FROM personel p WHERE p.id = i.personel_id AND p.firma_id = ANY($1::bigint[]))
         GROUP BY g.g ORDER BY g.g`,
        [firmaIds, bas, son],
      );
      sonuc.puantajIsi = r.rows.length
        ? r.rows.map((x) => ({ ...x, toplam: x.yillik + x.rapor + x.devamsiz + x.diger }))
        : Array.from({ length: gunSayisi }, (_, i) => ({ gun: i + 1, yillik: 0, rapor: 0, devamsiz: 0, diger: 0, toplam: 0 }));
    })());
  }

  if (istek.has("pdksDurum")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "puantaj.oku")) { sonuc.pdksDurum = null; return; }
      const [akt, esl, basim] = await Promise.all([
        tabloYoksa(() => db.query<{ zaman: Date; dosya: string }>(
          "SELECT zaman, dosya FROM pdks_aktarim WHERE firma_id = ANY($1::bigint[]) ORDER BY zaman DESC LIMIT 1",
          [firmaIds],
        ), { rows: [] }),
        tabloYoksa(() => db.query<{ c: number }>(
          "SELECT COUNT(*)::int AS c FROM pdks_kisi WHERE firma_id = ANY($1::bigint[]) AND personel_id IS NULL",
          [firmaIds],
        ), { rows: [{ c: 0 }] }),
        tabloYoksa(() => db.query<{ toplam: number; eksik_cikis: number; lok: number }>(
          `SELECT COUNT(*)::int AS toplam,
                  COUNT(*) FILTER (WHERE b.giris IS NOT NULL AND b.cikis IS NULL)::int AS eksik_cikis,
                  COUNT(DISTINCT b.lokasyon_id)::int AS lok
           FROM pdks_basim b
           JOIN pdks_kisi pk ON pk.id = b.kisi_id
           WHERE pk.firma_id = ANY($1::bigint[]) AND b.tarih BETWEEN $2::date AND $3::date`,
          [firmaIds, bas, son],
        ), { rows: [{ toplam: 0, eksik_cikis: 0, lok: 0 }] }),
      ]);
      sonuc.pdksDurum = {
        sonAktarim: akt.rows[0]?.zaman instanceof Date ? akt.rows[0].zaman.toISOString() : null,
        dosyaAdi: akt.rows[0]?.dosya ?? null,
        eslesmeyenKisi: esl.rows[0]?.c ?? 0,
        eksikCikis: basim.rows[0]?.eksik_cikis ?? 0,
        toplamBasim: basim.rows[0]?.toplam ?? 0,
        lokasyonSayisi: basim.rows[0]?.lok ?? 0,
      };
    })());
  }

  if (istek.has("hukukIcra")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "hukuk.oku")) { sonuc.hukukIcra = null; return; }
      const alanUcret = izinVar(k, "alan.ucret");
      const ar = await tabloYoksa(() => db.query<{
        id: number; basvurucu: string | null; toplanti_tarihi: string | null; basvuru_tarihi: string; durum: string; anlasma_tutar_kurus: string | null;
      }>(
        `SELECT id::int AS id, basvurucu, toplanti_tarihi::text, basvuru_tarihi::text, durum,
                ${alanUcret ? "anlasma_tutar_kurus::text" : "NULL::text"} AS anlasma_tutar_kurus
         FROM arabuluculuk
         WHERE firma_id = ANY($1::bigint[]) AND durum <> 'KAPANDI'
         ORDER BY COALESCE(toplanti_tarihi, basvuru_tarihi) ASC LIMIT 6`,
        [firmaIds],
      ), { rows: [] });
      let icraDosyaSayisi: number | null = null;
      let icraAylikKurus: number | null = null;
      if (izinVar(k, "alan.icra")) {
        const ir = await tabloYoksa(() => db.query<{ c: number; top: string | null }>(
          `SELECT COUNT(*)::int AS c,
                  ${alanUcret ? "COALESCE(SUM(i.aylik_tutar_kurus::numeric), 0)::text" : "NULL::text"} AS top
           FROM icra_dosyasi i
           JOIN personel p ON p.id = i.personel_id
           WHERE p.firma_id = ANY($1::bigint[]) AND i.aktif = TRUE AND i.durum <> 'KAPANDI'`,
          [firmaIds],
        ), { rows: [{ c: 0, top: null }] });
        icraDosyaSayisi = ir.rows[0]?.c ?? 0;
        icraAylikKurus = ir.rows[0]?.top !== null && ir.rows[0]?.top !== undefined ? D(ir.rows[0].top).round().toNumber() : null;
      }
      sonuc.hukukIcra = {
        arabuluculuk: ar.rows.map((x) => ({
          id: x.id,
          tip: "Arabulucu",
          baslik: x.basvurucu || `Dosya #${x.id}`,
          tarih: x.toplanti_tarihi || x.basvuru_tarihi,
          durum: x.durum,
          tutarKurus: alanUcret && x.anlasma_tutar_kurus !== null ? D(x.anlasma_tutar_kurus).round().toNumber() : null,
        })),
        icraDosyaSayisi,
        icraAylikKurus,
      };
    })());
  }

  if (istek.has("demografi")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "personel.oku")) { sonuc.demografi = null; return; }
      const saglikGor = izinVar(k, "alan.saglik");
      const [fr, sr] = await Promise.all([
        db.query<{ id: number; kod: string; unvan: string; calisan: number; engelli: number }>(
          `SELECT f.id::int AS id, f.kod, f.unvan,
                  COUNT(p.id)::int AS calisan,
                  ${saglikGor ? "COUNT(p.id) FILTER (WHERE p.engelli_derece IS NOT NULL)::int" : "0::int"} AS engelli
           FROM firma f
           LEFT JOIN personel p ON p.firma_id = f.id AND p.isten_cikis IS NULL
           WHERE f.id = ANY($1::bigint[])
           GROUP BY f.id, f.kod, f.unvan ORDER BY f.kod`,
          [firmaIds],
        ),
        db.query<{ belirsiz: number; kismi: number; belirli: number }>(
          `SELECT COUNT(*) FILTER (WHERE sozlesme_turu = 'BELİRSİZ')::int AS belirsiz,
                  COUNT(*) FILTER (WHERE sozlesme_turu = 'KISMİ SÜRELİ')::int AS kismi,
                  COUNT(*) FILTER (WHERE sozlesme_turu = 'BELİRLİ')::int AS belirli
           FROM personel WHERE firma_id = ANY($1::bigint[]) AND isten_cikis IS NULL`,
          [firmaIds],
        ),
      ]);
      sonuc.demografi = {
        firmalar: fr.rows.map((x) => ({
          firmaId: x.id,
          kod: x.kod,
          unvan: x.unvan,
          calisan: x.calisan,
          gerekliEngelli: x.calisan >= 50 ? Math.round(x.calisan * 0.03) : 0,
          mevcutEngelli: saglikGor ? x.engelli : null,
        })),
        belirsiz: sr.rows[0]?.belirsiz ?? 0,
        kismi: sr.rows[0]?.kismi ?? 0,
        belirli: sr.rows[0]?.belirli ?? 0,
      };
    })());
  }

  if (istek.has("taseron")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "taseron.oku")) { sonuc.taseron = null; return; }
      const alanUcret = izinVar(k, "alan.ucret");
      const r = await tabloYoksa(() => db.query<{
        id: number; ad: string; hizmet: string; kisi: number; fatura_tutar: string | null; puantaj_var: boolean; fatura_var: boolean; sgk_var: boolean;
      }>(
        `SELECT ti.id::int AS id, tf.ad, ti.hizmet,
                (SELECT COUNT(DISTINCT tp.personel_id)::int FROM taseron_puantaj tp WHERE tp.iliski_id = ti.id AND tp.tarih BETWEEN $2::date AND $3::date) AS kisi,
                ${alanUcret
                  ? "(SELECT COALESCE(SUM(f.odenecek_kurus::numeric), 0)::text FROM taseron_fatura f WHERE f.iliski_id = ti.id AND f.bas <= $3::date AND f.bit >= $2::date)"
                  : "NULL::text"} AS fatura_tutar,
                EXISTS (SELECT 1 FROM taseron_puantaj tp WHERE tp.iliski_id = ti.id AND tp.tarih BETWEEN $2::date AND $3::date) AS puantaj_var,
                EXISTS (SELECT 1 FROM taseron_fatura f WHERE f.iliski_id = ti.id AND f.bas <= $3::date AND f.bit >= $2::date) AS fatura_var,
                EXISTS (SELECT 1 FROM taseron_sgk_liste sl WHERE sl.taseron_firma_id = ti.taseron_firma_id AND sl.donem = $4) AS sgk_var
         FROM taseron_iliski ti
         JOIN taseron_firma tf ON tf.id = ti.taseron_firma_id
         WHERE ti.firma_id = ANY($1::bigint[]) AND ti.aktif = TRUE
         ORDER BY tf.ad LIMIT 10`,
        [firmaIds, bas, son, donem],
      ), { rows: [] });
      sonuc.taseron = r.rows.map((x) => ({
        id: x.id,
        ad: x.ad,
        hizmet: x.hizmet,
        kisi: x.kisi,
        tutarKurus: alanUcret && x.fatura_tutar !== null ? D(x.fatura_tutar).round().toNumber() : null,
        puantaj: x.puantaj_var ? "tamam" as const : "eksik" as const,
        fatura: x.fatura_var ? "tamam" as const : "eksik" as const,
        sgk: x.sgk_var ? "tamam" as const : "eksik" as const,
      }));
    })());
  }

  if (istek.has("kutlamalar")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "personel.oku")) { sonuc.kutlamalar = null; return; }
      const dogumGor = izinVar(k, "alan.dogum");
      const [dogum, kidem] = await Promise.all([
        dogumGor
          ? db.query<{ id: number; ad: string; soyad: string; yer: string; dogum_tarihi: string }>(
              `SELECT p.id::int AS id, p.ad, p.soyad, COALESCE(l.ad, s.ad, '') AS yer, p.dogum_tarihi::text
               FROM personel p
               LEFT JOIN sube s ON s.id = p.sube_id
               LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
               WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL AND p.dogum_tarihi IS NOT NULL
                 AND EXTRACT(MONTH FROM p.dogum_tarihi)::int = $2
               ORDER BY EXTRACT(DAY FROM p.dogum_tarihi) ASC LIMIT 12`,
              [firmaIds, ay],
            ).then((r) => r.rows.map((x) => {
              const hamGun = Math.min(Number(x.dogum_tarihi.slice(8, 10)), gunSayisi);
              const dt = `${yil}-${String(ay).padStart(2, "0")}-${String(hamGun).padStart(2, "0")}`;
              return { id: x.id, adSoyad: `${x.ad} ${x.soyad}`, yer: x.yer, tarih: x.dogum_tarihi.slice(5, 10), kalanGun: gunFarki(dt, bugun) };
            }))
          : Promise.resolve(null),
        db.query<{ id: number; ad: string; soyad: string; yer: string; bas: string }>(
          `SELECT p.id::int AS id, p.ad, p.soyad, COALESCE(l.ad, s.ad, '') AS yer,
                  COALESCE(p.kidem_baslangic, p.ise_giris)::text AS bas
           FROM personel p
           LEFT JOIN sube s ON s.id = p.sube_id
           LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
           WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL
             AND EXTRACT(MONTH FROM COALESCE(p.kidem_baslangic, p.ise_giris))::int = $2
             AND EXTRACT(YEAR FROM COALESCE(p.kidem_baslangic, p.ise_giris))::int < $3
           ORDER BY COALESCE(p.kidem_baslangic, p.ise_giris) ASC LIMIT 12`,
          [firmaIds, ay, yil],
        ).then((r) => r.rows.map((x) => ({
          id: x.id,
          adSoyad: `${x.ad} ${x.soyad}`,
          yer: x.yer,
          tarih: x.bas.slice(5, 10),
          yil: yil - Number(x.bas.slice(0, 4)),
        }))),
      ]);
      sonuc.kutlamalar = { dogum, kidem };
    })());
  }

  if (istek.has("yanhak")) {
    gorevler.push((async () => {
      if (bosFirma || !(izinVar(k, "yanhak.oku") || izinVar(k, "multinet.oku"))) { sonuc.yanhak = null; return; }
      const u = izinVar(k, "alan.ucret");
      const [multinet, yol, saglik, aracGsm] = await Promise.all([
        izinVar(k, "multinet.oku")
          ? tabloYoksaDeger(() => db.query<{ kisi: number; top: string | null; onayli: number; oneri: number }>(
              `SELECT COUNT(*)::int AS kisi,
                      ${u ? "COALESCE(SUM(yuklenecek_kurus::numeric), 0)::text" : "NULL::text"} AS top,
                      COUNT(*) FILTER (WHERE durum = 'ONAYLI')::int AS onayli,
                      COUNT(*) FILTER (WHERE durum = 'ONERI')::int AS oneri
               FROM yemek_yukleme WHERE firma_id = ANY($1::bigint[]) AND yil = $2 AND ay = $3`,
              [firmaIds, yil, ay],
            ).then((r) => r.rows[0] ? { kisi: r.rows[0].kisi, tutarKurus: u && r.rows[0].top !== null ? D(r.rows[0].top).round().toNumber() : null, onayli: r.rows[0].onayli, oneri: r.rows[0].oneri } : null), null)
          : Promise.resolve(null),
        izinVar(k, "yanhak.oku")
          ? tabloYoksaDeger(() => db.query<{ kisi: number; top: string | null }>(
              `SELECT COUNT(DISTINCT h.personel_id)::int AS kisi,
                      ${u ? "COALESCE(SUM(h.tutar_kurus::numeric), 0)::text" : "NULL::text"} AS top
               FROM yanhak_hak h JOIN personel p ON p.id = h.personel_id
               WHERE p.firma_id = ANY($1::bigint[]) AND h.tur = 'YOL' AND h.baslangic <= $3::date AND (h.bitis IS NULL OR h.bitis >= $2::date)`,
              [firmaIds, bas, son],
            ).then((r) => ({ kisi: r.rows[0]?.kisi ?? 0, tutarKurus: u && r.rows[0]?.top != null ? D(r.rows[0].top).round().toNumber() : null })), null)
          : Promise.resolve(null),
        izinVar(k, "yanhak.oku")
          ? tabloYoksaDeger(() => db.query<{ kisi: number; top: string | null; yakin: number }>(
              `SELECT COUNT(DISTINCT h.personel_id)::int AS kisi,
                      ${u ? "COALESCE(SUM(h.tutar_kurus::numeric), 0)::text" : "NULL::text"} AS top,
                      COUNT(*) FILTER (WHERE h.bitis BETWEEN $4::date AND ($4::date + 45))::int AS yakin
               FROM yanhak_hak h JOIN personel p ON p.id = h.personel_id
               WHERE p.firma_id = ANY($1::bigint[]) AND h.tur = 'SAĞLIK' AND h.baslangic <= $3::date AND (h.bitis IS NULL OR h.bitis >= $2::date)`,
              [firmaIds, bas, son, bugun],
            ).then((r) => ({ kisi: r.rows[0]?.kisi ?? 0, tutarKurus: u && r.rows[0]?.top != null ? D(r.rows[0].top).round().toNumber() : null, yakinBitis: r.rows[0]?.yakin ?? 0 })), null)
          : Promise.resolve(null),
        izinVar(k, "yanhak.oku")
          ? tabloYoksaDeger(() => db.query<{ adet: number; top: string | null }>(
              `SELECT COUNT(*)::int AS adet,
                      ${u ? "COALESCE(SUM(aylik_kurus::numeric), 0)::text" : "NULL::text"} AS top
               FROM yanhak_varlik WHERE firma_id = ANY($1::bigint[]) AND baslangic <= $3::date AND (bitis IS NULL OR bitis >= $2::date)`,
              [firmaIds, bas, son],
            ).then((r) => ({ adet: r.rows[0]?.adet ?? 0, tutarKurus: u && r.rows[0]?.top != null ? D(r.rows[0].top).round().toNumber() : null })), null)
          : Promise.resolve(null),
      ]);
      sonuc.yanhak = { multinet, yol, saglik, aracGsm };
    })());
  }

  if (istek.has("ucretBant")) {
    gorevler.push((async () => {
      if (bosFirma || !ucretGor) { sonuc.ucretBant = null; return; }
      const r = await tabloYoksa(() => db.query<{
        ad: string; alt_kurus: string; orta_kurus: string; ust_kurus: string; ort: string | null; kisi: number; altinda: number; ustunde: number;
      }>(
        `WITH son_bant AS (
           SELECT DISTINCT ON (kademe_id) kademe_id, alt_kurus, orta_kurus, ust_kurus
           FROM ucret_bandi WHERE tahakkuk_sekli = 'NET'
           ORDER BY kademe_id, yururluk DESC
         ), prs AS (
           SELECT ${GOREV_ANAHTARI} AS anahtar, p.ucret_kurus
           FROM personel p
           LEFT JOIN org_gorev g ON g.id = p.org_gorev_id
           WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL AND p.tahakkuk_sekli = 'NET'
         )
         SELECT uk.ad, sb.alt_kurus::text, sb.orta_kurus::text, sb.ust_kurus::text,
                ROUND(AVG(prs.ucret_kurus))::text AS ort,
                COUNT(prs.ucret_kurus)::int AS kisi,
                COUNT(prs.ucret_kurus) FILTER (WHERE prs.ucret_kurus < sb.alt_kurus)::int AS altinda,
                COUNT(prs.ucret_kurus) FILTER (WHERE prs.ucret_kurus > sb.ust_kurus)::int AS ustunde
         FROM son_bant sb
         JOIN ucret_kademesi uk ON uk.id = sb.kademe_id
         LEFT JOIN gorev_kademesi gk ON gk.kademe_id = uk.id
         LEFT JOIN prs ON prs.anahtar = gk.gorev_anahtar
         GROUP BY uk.id, uk.ad, uk.sira, sb.alt_kurus, sb.orta_kurus, sb.ust_kurus
         ORDER BY uk.sira, uk.ad LIMIT 8`,
        [firmaIds],
      ), { rows: [] });
      sonuc.ucretBant = r.rows.map((x) => ({
        kademe: x.ad,
        altKurus: D(x.alt_kurus).round().toNumber(),
        ortaKurus: D(x.orta_kurus).round().toNumber(),
        ustKurus: D(x.ust_kurus).round().toNumber(),
        ortKurus: D(x.ort ?? x.orta_kurus).round().toNumber(),
        kisi: x.kisi,
        altinda: x.altinda,
        ustunde: x.ustunde,
      }));
    })());
  }

  if (istek.has("kariyer")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "kariyer.oku")) { sonuc.kariyer = null; return; }
      const notYil = yil - 1;
      const [roller, dagilim] = await Promise.all([
        tabloYoksa(() => db.query<{ ad: string; kritik: number; yedekli: number }>(
          `SELECT kg.gorev_ad AS ad,
                  COUNT(DISTINCT kg.id)::int AS kritik,
                  COUNT(DISTINCT ha.kritik_gorev_id)::int AS yedekli
           FROM kritik_gorev kg
           LEFT JOIN halef_adayi ha ON ha.kritik_gorev_id = kg.id
           WHERE kg.firma_id = ANY($1::bigint[])
           GROUP BY kg.gorev_ad ORDER BY kritik DESC LIMIT 8`,
          [firmaIds],
        ), { rows: [] }),
        tabloYoksa(() => db.query<{ harf: string; adet: number }>(
          `SELECT pn.harf, COUNT(*)::int AS adet
           FROM performans_notu pn
           JOIN personel p ON p.id = pn.personel_id
           WHERE p.firma_id = ANY($1::bigint[]) AND pn.yil = $2
           GROUP BY pn.harf ORDER BY pn.harf`,
          [firmaIds, notYil],
        ), { rows: [] }),
      ]);
      const toplamNot = dagilim.rows.reduce((t, x) => t + x.adet, 0);
      sonuc.kariyer = {
        yil: notYil,
        roller: roller.rows.map((x) => ({
          ad: x.ad,
          kritikSayisi: x.kritik,
          yedekliSayisi: x.yedekli,
          oranYuzde: x.kritik ? Math.round((x.yedekli / x.kritik) * 100) : 0,
        })),
        dagilim: ["A", "B", "C", "D"].map((harf) => {
          const adet = dagilim.rows.find((d) => d.harf === harf)?.adet ?? 0;
          return { harf, adet, oranYuzde: toplamNot ? Math.round((adet / toplamNot) * 100) : 0 };
        }),
      };
    })());
  }

  if (istek.has("gorevlerim")) {
    gorevler.push((async () => {
      if (!izinVar(k, "calisma.oku")) { sonuc.gorevlerim = null; return; }
      const [ar, gr] = await Promise.all([
        tabloYoksa(() => db.query<{ id: number }>(
          "SELECT id::int AS id FROM calisma_alani WHERE tur = 'KISISEL' AND sahip_id = $1 ORDER BY id LIMIT 1",
          [k.kullaniciId],
        ), { rows: [] }),
        tabloYoksa(() => db.query<{
          id: number; alan_id: number; baslik: string; aciklama: string | null; atanan_id: number | null;
          durum: "YAPILACAK" | "SURUYOR" | "BEKLIYOR" | "BITTI"; son_tarih: string | null; alan_adi: string;
        }>(
          `SELECT g.id::int AS id, g.alan_id::int AS alan_id, g.baslik, g.aciklama, g.atanan_id::int AS atanan_id,
                  g.durum, g.son_tarih::text, a.ad AS alan_adi
           FROM calisma_gorev g
           JOIN calisma_alani a ON a.id = g.alan_id
           WHERE (g.atanan_id = $1 OR (a.tur = 'KISISEL' AND a.sahip_id = $1))
             AND g.durum <> 'BITTI'
           ORDER BY COALESCE(g.son_tarih, '2099-12-31') ASC, g.id DESC LIMIT 12`,
          [k.kullaniciId],
        ), { rows: [] }),
      ]);
      sonuc.gorevlerim = {
        kisiselAlanId: ar.rows[0]?.id ?? null,
        satirlar: gr.rows.map((x) => ({
          id: x.id,
          alanId: x.alan_id,
          baslik: x.baslik,
          aciklama: x.aciklama,
          atananId: x.atanan_id,
          durum: x.durum,
          sonTarih: x.son_tarih,
          alanAdi: x.alan_adi,
        })),
      };
    })());
  }

  if (istek.has("takvim")) {
    gorevler.push((async () => {
      const muhsgkTarih = `${yil}-${String(ay).padStart(2, "0")}-26`;
      const sgkTarih = son;
      const items: Array<{ id: string; gun: string; baslik: string; tip: "Yasal" | "Ekip" | "Finans"; kalanGun: number }> = [
        { id: "yasal-muhsgk", gun: muhsgkTarih, baslik: "MUHSGK beyan son günü", tip: "Yasal", kalanGun: gunFarki(muhsgkTarih, bugun) },
        { id: "yasal-sgk", gun: sgkTarih, baslik: "SGK prim ödeme son günü", tip: "Yasal", kalanGun: gunFarki(sgkTarih, bugun) },
      ];
      if (izinVar(k, "takvim.oku")) {
        const er = await tabloYoksa(() => db.query<{ id: number; baslik: string; baslangic: string }>(
          `SELECT id::int AS id, baslik, baslangic FROM takvim_etkinligi
           WHERE alan_id IS NULL AND (firma_id = ANY($1::bigint[]) OR ($3::boolean AND firma_id IS NULL))
             AND LEFT(baslangic, 10) >= $2
           ORDER BY baslangic ASC LIMIT 6`,
          [firmaIds, bas, k.tumFirmalar],
        ), { rows: [] });
        for (const e of er.rows) {
          const gStr = e.baslangic.slice(0, 10);
          items.push({ id: `et-${e.id}`, gun: gStr, baslik: e.baslik, tip: "Ekip", kalanGun: gunFarki(gStr, bugun) });
        }
      }
      sonuc.takvim = items.sort((x, y) => x.gun.localeCompare(y.gun)).slice(0, 8);
    })());
  }

  if (istek.has("belgeStudyo")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "personel.oku")) { sonuc.belgeStudyo = null; return; }
      const [sayac, durumlar, sablonlar] = await Promise.all([
        tabloYoksa(() => db.query<{ son_sira: number }>(
          `SELECT COALESCE(MAX(son_sira), 0)::int AS son_sira FROM evrak_sayac
           WHERE yil = $1 AND (firma_anahtar = ANY($2::bigint[]) OR ($3::boolean AND firma_anahtar = 0))`,
          [yil, firmaIds, k.tumFirmalar],
        ), { rows: [{ son_sira: 0 }] }),
        tabloYoksa(() => db.query<{ taslak: number; yayinda: number }>(
          `SELECT COUNT(*) FILTER (WHERE durum IN ('TASLAK','INCELEMEDE','ONAY_BEKLIYOR'))::int AS taslak,
                  COUNT(*) FILTER (WHERE durum = 'YAYINDA')::int AS yayinda
           FROM studyo_belge
           WHERE (firma_id = ANY($1::bigint[]) OR ($2::boolean AND firma_id IS NULL))`,
          [firmaIds, k.tumFirmalar],
        ), { rows: [{ taslak: 0, yayinda: 0 }] }),
        tabloYoksa(() => db.query<{ id: number; ad: string; tur_kodu: string }>(
          `SELECT id::int AS id, ad, COALESCE(tur_kodu, 'FRM') AS tur_kodu
           FROM belge_sablonu WHERE aktif = TRUE AND (firma_id = ANY($1::bigint[]) OR ($2::boolean AND firma_id IS NULL))
           ORDER BY id DESC LIMIT 4`,
          [firmaIds, k.tumFirmalar],
        ), { rows: [] }),
      ]);
      const sira = sayac.rows[0]?.son_sira ?? 0;
      sonuc.belgeStudyo = {
        sonEvrakNo: sira > 0 ? `İK-${yil}/${String(sira).padStart(4, "0")}` : null,
        taslakSayisi: durumlar.rows[0]?.taslak ?? 0,
        yayindaSayisi: durumlar.rows[0]?.yayinda ?? 0,
        sablonlar: sablonlar.rows.map((s) => ({ id: s.id, ad: s.ad, turKodu: s.tur_kodu })),
      };
    })());
  }

  if (istek.has("sunucuNabiz")) {
    gorevler.push((async () => {
      if (!izinVar(k, "kullanici.yonet")) { sonuc.sunucuNabiz = null; return; }
      const t0 = performance.now();
      await db.query("SELECT 1");
      const dbMs = Math.round(performance.now() - t0);
      const klasor = process.env.TT_BACKUP_DIR?.trim() || null;
      const yedekAcik = Boolean(klasor && process.env.TT_BACKUP_PASSWORD && process.env.TT_YEDEK_ZAMANLAYICI !== "0");
      const y = klasor ? yedekDurumuOku(klasor) : null;
      const d = klasor ? driveDurumuOku(klasor) : null;
      const [disk, vk, bekleyen] = await Promise.all([
        diskDurumu(),
        tabloYoksa(
          () => k.tumFirmalar
            ? db.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM veri_kaynagi WHERE aktif = TRUE")
            : db.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM veri_kaynagi WHERE aktif = TRUE AND firma_id = ANY($1::bigint[])", [firmaIds]),
          { rows: [{ c: 0 }] },
        ),
        tabloYoksa(
          () => k.tumFirmalar
            ? db.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM belge_gelen WHERE durum IN ('HAZIR','ELLE_BAK','OKUNAMADI')")
            : db.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM belge_gelen WHERE durum IN ('HAZIR','ELLE_BAK','OKUNAMADI') AND firma_id = ANY($1::bigint[])", [firmaIds]),
          { rows: [{ c: 0 }] },
        ),
      ]);
      sonuc.sunucuNabiz = {
        dbMs,
        bellekMb: Math.round(process.memoryUsage().rss / 1048576),
        toplamBellekMb: Math.round(totalmem() / 1048576),
        bosDiskMb: disk?.bosMb ?? null,
        yedekAcik,
        yedekSonBasari: y?.sonBasari ?? (y?.tamam ? y.zaman : null) ?? null,
        yedekTamam: y?.tamam ?? null,
        driveAcik: d !== null,
        driveSonBasari: d?.sonBasari ?? null,
        aktifKaynak: vk.rows[0]?.c ?? 0,
        bekleyenBelge: bekleyen.rows[0]?.c ?? 0,
      };
    })());
  }

  if (istek.has("veriModeli")) {
    gorevler.push((async () => {
      if (bosFirma || !izinVar(k, "model.oku")) { sonuc.veriModeli = null; return; }
      const [birimler, sorgular] = await Promise.all([
        ucretGor
          ? db.query<{ ad: string; kisi: number; maliyet: string | null }>(
              `WITH agg AS (
                 SELECT COALESCE(NULLIF(BTRIM(p.departman), ''), 'Tanımsız') AS ad,
                        COUNT(DISTINCT p.id)::int AS kisi,
                        COALESCE(SUM(b.brut_toplam_kurus::numeric + (COALESCE((b.sonuc->>'isverenSgk')::numeric, 0) + COALESCE((b.sonuc->>'isverenIssizlik')::numeric, 0) - COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0)) * 100), 0) AS maliyet_num
                 FROM personel p
                 LEFT JOIN bordro_satiri b ON b.personel_id = p.id
                   AND EXISTS (SELECT 1 FROM bordro_donemi d WHERE d.id = b.donem_id AND d.yil = $2 AND d.ay = $3 AND d.puantaj_no = 1)
                 WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL
                 GROUP BY 1
               )
               SELECT ad, kisi, maliyet_num::text AS maliyet FROM agg ORDER BY maliyet_num DESC, kisi DESC LIMIT 6`,
              [firmaIds, yil, ay],
            )
          : db.query<{ ad: string; kisi: number; maliyet: string | null }>(
              `SELECT COALESCE(NULLIF(BTRIM(p.departman), ''), 'Tanımsız') AS ad,
                      COUNT(*)::int AS kisi,
                      NULL::text AS maliyet
               FROM personel p
               WHERE p.firma_id = ANY($1::bigint[]) AND p.isten_cikis IS NULL
               GROUP BY 1 ORDER BY kisi DESC LIMIT 6`,
              [firmaIds],
            ),
        tabloYoksa(() => db.query<{ id: number; ad: string; gorunum: string }>(
          "SELECT id::int AS id, ad, gorunum FROM model_sorgu WHERE sahip_id = $1 ORDER BY guncelleme DESC LIMIT 4",
          [k.kullaniciId],
        ), { rows: [] }),
      ]);
      sonuc.veriModeli = {
        birimler: birimler.rows.map((x) => ({
          ad: x.ad,
          kisi: x.kisi,
          maliyetKurus: ucretGor && x.maliyet !== null ? D(x.maliyet).round().toNumber() : null,
        })),
        kayitliSorgular: sorgular.rows,
      };
    })());
  }

  if (istek.has("trendUzun")) {
    gorevler.push((async () => {
      if (bosFirma) { sonuc.trendUzun = []; return; }
      const bas12 = aySinirlari(yil - (ay < 12 ? 1 : 0), ay < 12 ? ay + 1 : 1).bas;
      const son12 = son;
      const [kisiR, bordroR] = await Promise.all([
        db.query<{ yil: number; ay: number; kisi: number }>(
          `WITH aylar AS (
             SELECT g::date AS bas, (g + INTERVAL '1 month - 1 day')::date AS son
             FROM generate_series($2::date, $3::date, '1 month') AS g
           )
           SELECT EXTRACT(YEAR FROM a.bas)::int AS yil,
                  EXTRACT(MONTH FROM a.bas)::int AS ay,
                  (SELECT COUNT(*)::int FROM personel p
                   WHERE p.firma_id = ANY($1::bigint[])
                     AND ((p.ise_giris <= a.son AND (p.isten_cikis IS NULL OR p.isten_cikis >= a.bas))
                       OR EXISTS (SELECT 1 FROM istihdam_gecmisi ih WHERE ih.personel_id = p.id AND ih.ise_giris <= a.son AND ih.isten_cikis >= a.bas))) AS kisi
           FROM aylar a ORDER BY a.bas`,
          [firmaIds, bas12, son12],
        ),
        ucretGor
          ? db.query<{ yil: number; ay: number; brut: string; net: string; maliyet: string }>(
              `SELECT d.yil::int, d.ay::int,
                      COALESCE(SUM(b.brut_toplam_kurus::numeric), 0)::text AS brut,
                      COALESCE(SUM(b.net_odenecek_kurus::numeric), 0)::text AS net,
                      COALESCE(SUM(b.brut_toplam_kurus::numeric + (COALESCE((b.sonuc->>'isverenSgk')::numeric, 0) + COALESCE((b.sonuc->>'isverenIssizlik')::numeric, 0) - COALESCE((b.sonuc->>'isverenIstisna')::numeric, 0)) * 100), 0)::text AS maliyet
               FROM bordro_satiri b
               JOIN bordro_donemi d ON d.id = b.donem_id
               JOIN sube s ON s.id = d.sube_id
               WHERE s.firma_id = ANY($1::bigint[]) AND d.puantaj_no = 1
                 AND make_date(d.yil, d.ay, 1) BETWEEN $2::date AND $3::date
               GROUP BY d.yil, d.ay`,
              [firmaIds, bas12, son12],
            )
          : Promise.resolve({ rows: [] as Array<{ yil: number; ay: number; brut: string; net: string; maliyet: string }> }),
      ]);
      const brMap = new Map(bordroR.rows.map((r) => [`${r.yil}-${r.ay}`, r]));
      sonuc.trendUzun = kisiR.rows.map((x) => {
        const bRow = brMap.get(`${x.yil}-${x.ay}`);
        return {
          yil: x.yil,
          ay: x.ay,
          kisi: x.kisi,
          brutToplamKurus: ucretGor ? D(bRow?.brut ?? "0").round().toNumber() : null,
          netOdenecekKurus: ucretGor ? D(bRow?.net ?? "0").round().toNumber() : null,
          maliyetKurus: ucretGor ? D(bRow?.maliyet ?? "0").round().toNumber() : null,
        };
      });
    })());
  }

  if (istek.has("subelerTumu")) {
    gorevler.push((async () => {
      if (bosFirma) { sonuc.subelerTumu = []; return; }
      const r = await db.query<{ sube_id: number; firma_kisa: string; kod: string; ad: string; kisi: number; kayitli: number; durum: string | null }>(
        `WITH prs AS (
           SELECT p.sube_id, COUNT(*)::int AS kisi
           FROM personel p
           WHERE p.firma_id = ANY($1::bigint[])
             AND ((p.ise_giris <= $3::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $2::date))
               OR EXISTS (SELECT 1 FROM istihdam_gecmisi ih WHERE ih.personel_id = p.id AND ih.ise_giris <= $3::date AND ih.isten_cikis >= $2::date))
           GROUP BY p.sube_id
         ), brd AS (
           SELECT d.sube_id,
                  MAX(d.durum) AS durum,
                  COUNT(DISTINCT b.personel_id)::int AS kayitli
           FROM bordro_donemi d
           LEFT JOIN bordro_satiri b ON b.donem_id = d.id
           WHERE d.yil = $4 AND d.ay = $5 AND d.puantaj_no = 1
           GROUP BY d.sube_id
         )
         SELECT s.id::int AS sube_id, f.kod AS firma_kisa, s.kod, s.ad,
                COALESCE(prs.kisi, 0)::int AS kisi,
                COALESCE(brd.kayitli, 0)::int AS kayitli,
                brd.durum
         FROM sube s
         JOIN firma f ON f.id = s.firma_id
         LEFT JOIN prs ON prs.sube_id = s.id
         LEFT JOIN brd ON brd.sube_id = s.id
         WHERE s.firma_id = ANY($1::bigint[])
         ORDER BY f.kod, s.kod LIMIT 48`,
        [firmaIds, bas, son, yil, ay],
      );
      sonuc.subelerTumu = r.rows.map((x) => ({
        subeId: x.sube_id,
        firmaKisa: x.firma_kisa,
        kod: x.kod,
        ad: x.ad,
        kisi: x.kisi,
        kayitli: x.kayitli,
        durum: x.durum === "KİLİTLİ" ? "KİLİTLİ" as const : x.kayitli > 0 ? "TASLAK" as const : "BAŞLANMADI" as const,
      }));
    })());
  }

  if (istek.has("odemeTakvimi")) {
    gorevler.push((async () => {
      if (bosFirma || !(izinVar(k, "finans.oku") && izinVar(k, "alan.ucret"))) { sonuc.odemeTakvimi = null; return; }
      const AD: Record<string, string> = {
        MAAS_1: "1. Maaş Ödemesi",
        MAAS_2: "2. Maaş Ödemesi",
        SGK: "SGK Prim Tahakkuk",
        MUHTASAR: "Muhtasar (MUHSGK)",
        ICRA: "İcra Ödemeleri",
        TAZMINAT: "Tazminatlar",
        ARABULUCULUK: "Arabuluculuk",
        BES: "BES Ödemeleri",
        DIGER: "Diğer Ödemeler",
      };
      const r = await tabloYoksa(() => db.query<{
        tur: string; tutar: string; odenen: string; vade: string;
      }>(
        `SELECT tur, COALESCE(SUM(tutar_kurus::numeric), 0)::text AS tutar,
                COALESCE(SUM(odenen_kurus::numeric), 0)::text AS odenen,
                MIN(vade_tarihi)::text AS vade
         FROM finans_odeme
         WHERE firma_id = ANY($1::bigint[]) AND donem = $2 AND durum <> 'IPTAL'
         GROUP BY tur ORDER BY MIN(vade_tarihi) ASC LIMIT 8`,
        [firmaIds, donem],
      ), { rows: [] });
      sonuc.odemeTakvimi = r.rows.map((x) => ({
        tur: x.tur,
        baslik: AD[x.tur] ?? x.tur,
        tutarKurus: D(x.tutar).round().toNumber(),
        odenenKurus: D(x.odenen).round().toNumber(),
        vadeTarihi: x.vade,
      }));
    })());
  }

  await Promise.all(gorevler);
  return sonuc;
}

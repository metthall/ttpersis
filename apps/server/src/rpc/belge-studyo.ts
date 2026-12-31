/**
 * Belge Stüdyosu (`studyo:*`): görsel editörde (TipTap) şablon hazırlama, tasarım tarifleri ve canlı önizleme.
 * Kaynak JSON `belge_sablonu.studyo_kaynak`'ta, tasarım metadata'sı `belge_sablonu.tasarim`'da saklanır;
 * Word şablonu (`icerik`) Python işçisinde (`belge.studyo`) bu kaynaktan üretilir; böylece Belgeler > Şablonlar,
 * belge üretme ve özlük dosyası aynı şablonu kullanır.
 */
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { islem, type Sorgulayici } from "@bordro/db-pg";
import { BELGE_ALANLARI, BELGE_TURLERI, STUDYO_BELGE_DURUMLARI, STUDYO_TURLERI, STUDYO_TUR_KODLARI } from "@bordro/db/belge-saf";
import type {
  EvrakKaydi,
  IcKontrolBulgusu,
  IcKontrolRaporu,
  SablonBilgisi,
  SablonTasarimi,
  StudyoBelge,
  StudyoBelgeDurumu,
  StudyoBelgeGecmisOgesi,
  StudyoSema,
  StudyoSemaOzeti,
  StudyoTarifi,
} from "@bordro/db/tipler";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";
import { belgeVerisi } from "./belge.js";
import { markaYukle } from "./marka.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const KAYNAK_AZAMI = 1024 * 1024;
const SEMA_AZAMI = 480 * 1024;
const BELGE_KODU_RE = /^İK-[A-Z]{2,4}-[0-9]{5}(\.[0-9]{2})?$/;
const TARIH_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const istanbulBugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const istanbulYil = () => Number(istanbulBugun().slice(0, 4));
const adTemiz = (s: string) => s.replace(/[\\/:*?"<>|\r\n\t]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "belge";
const turKurali = (kod: string) => STUDYO_TURLERI.find((t) => t.kod === kod);

function ortakYetkiKontrol(k: Kimlik, firmaId: number | null): void {
  if (firmaId === null && !k.tumFirmalar) {
    throw new HttpHatasi(403, "firma-izni-yok", "Ortak (tüm firmalar) kayıtlar için tüm firmalara erişim yetkisi gerekir");
  }
  if (firmaId !== null && !firmaErisimi(k, firmaId)) {
    throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
  }
}

function firmaKodTemiz(kod: string | null | undefined, firmaId?: number | null): string {
  const ascii = (kod ?? "")
    .replace(/İ/g, "I").replace(/ı/g, "I")
    .replace(/Ş/g, "S").replace(/ş/g, "S")
    .replace(/Ğ/g, "G").replace(/ğ/g, "G")
    .replace(/Ü/g, "U").replace(/ü/g, "U")
    .replace(/Ö/g, "O").replace(/ö/g, "O")
    .replace(/Ç/g, "C").replace(/ç/g, "C")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
  if (firmaId !== undefined && firmaId !== null) {
    return !ascii || ascii === "GRUP" ? `F${firmaId}` : ascii;
  }
  return ascii || "GRUP";
}

function belgeOzetiHesapla(kod: string, revizyon: number, durum: string, sablonId: number | null, sablonGuncelleme: string | null): string {
  return createHash("sha256")
    .update(`${kod}|${revizyon}|${durum}|${sablonId ?? ""}|${sablonGuncelleme ?? ""}`)
    .digest("hex")
    .slice(0, 12);
}

function gecmisEkle(mevcut: unknown, kullanici: string, mesaj: string): StudyoBelgeGecmisOgesi[] {
  const dizi = Array.isArray(mevcut) ? (mevcut as StudyoBelgeGecmisOgesi[]) : [];
  return [...dizi, { zaman: new Date().toISOString(), kullanici, mesaj }].slice(-50);
}

function evrakNoBicim(yil: number, firmaKod: string | null | undefined, sira: number, firmaId?: number | null): string {
  return `${yil}-${firmaKodTemiz(firmaKod, firmaId)}-${String(sira).padStart(4, "0")}`;
}

/** Firma + yıl bazlı atomik evrak numarası ayırır ve `evrak_kayit` satırını yazar. Çağıran işlem içinde çağırmalıdır. */
export async function evrakNumarasiVer(
  q: Sorgulayici,
  k: Kimlik,
  ip: string | null | undefined,
  g: {
    firmaId: number | null;
    belgeId?: number | null;
    sablonId?: number | null;
    personelId?: number | null;
    belgeKodu?: string;
    baslik: string;
    muhatap?: string;
    birim?: string;
    aciklama?: string | null;
  },
): Promise<{ id: number; evrakNo: string; yil: number; sira: number }> {
  const yil = istanbulYil();
  const firmaAnahtar = g.firmaId ?? 0;
  let firmaKod: string | null = null;
  if (g.firmaId !== null) {
    const f = (await q.query<{ kod: string }>("SELECT kod FROM firma WHERE id = $1", [g.firmaId])).rows[0];
    if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    firmaKod = f.kod;
  }
  const sayac = (await q.query<{ son_sira: number }>(
    `INSERT INTO evrak_sayac (firma_anahtar, yil, son_sira)
     VALUES ($1, $2, 1)
     ON CONFLICT (firma_anahtar, yil)
     DO UPDATE SET son_sira = evrak_sayac.son_sira + 1
     RETURNING son_sira`,
    [firmaAnahtar, yil],
  )).rows[0]!;
  const sira = Number(sayac.son_sira);
  const evrakNo = evrakNoBicim(yil, firmaKod, sira, g.firmaId);
  let ins: { id: number };
  try {
    ins = (await q.query<{ id: number }>(
      `INSERT INTO evrak_kayit (evrak_no, yil, sira, firma_id, belge_id, sablon_id, personel_id, belge_kodu, baslik, muhatap, birim, aciklama, olusturan)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [
        evrakNo, yil, sira, g.firmaId, g.belgeId ?? null, g.sablonId ?? null, g.personelId ?? null,
        (g.belgeKodu ?? "").slice(0, 40), g.baslik.trim().slice(0, 240),
        (g.muhatap ?? "").trim().slice(0, 160), (g.birim ?? "").trim().slice(0, 160),
        g.aciklama ? g.aciklama.trim().slice(0, 1000) : null, k.kullaniciAdi,
      ],
    )).rows[0]!;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      throw hata422(`Evrak numarası çakışması (${evrakNo}); lütfen tekrar deneyin.`);
    }
    throw e;
  }
  const id = Number(ins.id);
  if (g.belgeId) {
    const b = (await q.query<{ gecmis: unknown }>("SELECT gecmis FROM studyo_belge WHERE id = $1 FOR UPDATE", [g.belgeId])).rows[0];
    if (b) {
      await q.query(
        "UPDATE studyo_belge SET gecmis = $2::jsonb, guncelleme = now() WHERE id = $1",
        [g.belgeId, JSON.stringify(gecmisEkle(b.gecmis, k.kullaniciAdi, `Resmî evrak sayısı verildi: ${evrakNo}`))],
      );
    }
  }
  await denetimYaz(q, {
    kullanici: k.kullaniciAdi,
    tablo: "evrak_kayit",
    kayitId: id,
    islem: "EKLE",
    olay: "EVRAK_KAYDEDILDI",
    yeni: { evrakNo, firmaId: g.firmaId, belgeId: g.belgeId ?? null, sablonId: g.sablonId ?? null, personelId: g.personelId ?? null, belgeKodu: g.belgeKodu ?? "" },
    ip,
  });
  return { id, evrakNo, yil, sira };
}

const BELGE_SUTUN = `b.id, b.kod, b.tur_kodu, b.surec_kodu, b.ad, b.durum, b.firma_id, b.sablon_id, b.revizyon,
  to_char(b.yayin_tarihi, 'YYYY-MM-DD') AS yayin_tarihi, b.duzenleyen, b.onaylayan,
  b.yk_onayli, to_char(b.yk_onay_tarihi AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS yk_onay_tarihi, b.yk_onaylayan,
  b.kontrol_ozeti, to_char(b.kontrol_tarihi AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS kontrol_tarihi, b.kontrol_yapan,
  b.gecmis,
  to_char(b.olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS olusturma,
  to_char(b.guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme,
  f.kod AS firma_kod, f.unvan AS firma_unvan,
  s.ad AS sablon_ad, s.surum AS sablon_surum,
  to_char(s.guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS sablon_guncelleme`;

function belgeSatirCevir(r: Record<string, unknown>): StudyoBelge {
  const sablonId = r.sablon_id === null ? null : Number(r.sablon_id);
  const revizyon = Number(r.revizyon ?? 0);
  const durum = String(r.durum) as StudyoBelgeDurumu;
  const kod = String(r.kod);
  const sablonGuncelleme = r.sablon_guncelleme ? String(r.sablon_guncelleme) : null;
  return {
    id: Number(r.id),
    kod,
    turKodu: String(r.tur_kodu),
    surecKodu: String(r.surec_kodu),
    ad: String(r.ad),
    durum,
    firmaId: r.firma_id === null ? null : Number(r.firma_id),
    firmaKod: r.firma_kod ? String(r.firma_kod) : null,
    firmaUnvan: r.firma_unvan ? String(r.firma_unvan) : null,
    sablonId,
    sablonAd: r.sablon_ad ? String(r.sablon_ad) : null,
    sablonSurum: r.sablon_surum === null || r.sablon_surum === undefined ? null : Number(r.sablon_surum),
    revizyon,
    yayinTarihi: r.yayin_tarihi ? String(r.yayin_tarihi) : null,
    duzenleyen: String(r.duzenleyen ?? ""),
    onaylayan: String(r.onaylayan ?? ""),
    ykOnayli: Boolean(r.yk_onayli),
    ykOnayTarihi: r.yk_onay_tarihi ? String(r.yk_onay_tarihi) : null,
    ykOnaylayan: r.yk_onaylayan ? String(r.yk_onaylayan) : null,
    kontrolOzeti: r.kontrol_ozeti ? String(r.kontrol_ozeti) : null,
    mevcutOzet: belgeOzetiHesapla(kod, revizyon, durum, sablonId, sablonGuncelleme),
    kontrolTarihi: r.kontrol_tarihi ? String(r.kontrol_tarihi) : null,
    kontrolYapan: r.kontrol_yapan ? String(r.kontrol_yapan) : null,
    gecmis: Array.isArray(r.gecmis) ? (r.gecmis as StudyoBelgeGecmisOgesi[]) : [],
    olusturma: String(r.olusturma),
    guncelleme: String(r.guncelleme),
  };
}
/** Şablona girebilecek üst düzey sözlük adları (BELGE_ALANLARI'nın ilk parçası); dışındakiler uyarı olarak döner. */
const BILINEN = new Set(BELGE_ALANLARI.map((x) => x.alan.split(/[.\s/]/)[0]!).filter(Boolean));

const sayfaT = z.object({ kenarMm: z.number().min(5).max(50).optional(), yazi: z.string().max(40).optional(), boyutPt: z.number().min(7).max(24).optional() }).strict();

const renkT = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const tasarimT = z.object({
  tarifId: z.string().max(80).optional(),
  tasarimDili: z.enum(["modern", "editorial", "grid", "minimal", "brutalist"]),
  kagitTonu: z.enum(["white", "pastel", "cream", "slate", "dark"]),
  doku: z.enum(["none", "dots", "grid", "diag"]),
  vurguSeridi: z.enum(["none", "left", "top", "frame", "corner", "brutal"]),
  koseYaricapi: z.union([z.literal(0), z.literal(8), z.literal(14), z.literal(22)]),
  ustRozet: z.string().max(40),
  qrGoster: z.boolean(),
  muhurGoster: z.boolean(),
  yogunluk: z.enum(["compact", "balanced", "airy"]),
  vurguRengi: renkT,
  antetDuzeni: z.enum(["classic", "centered", "minimal", "none"]),
  yazi: z.string().min(1).max(40),
  boyutPt: z.number().min(7).max(24),
  satirAraligi: z.number().min(1).max(2.5),
  kenarMm: z.number().min(5).max(50),
  filigran: z.string().max(40),
  isoAltbilgi: z.boolean(),
  iletisimAltbilgi: z.boolean(),
}).strict();

const LISTE_SUTUN = `id, firma_id, ad, tur, tur_kodu, surum, dosya_adi, octet_length(icerik)::int AS boyut, aciklama, aktif::int AS aktif, (studyo_kaynak IS NOT NULL) AS studyo, tasarim,
  to_char(guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme`;

export const belgeStudyoKanallari = {
  /** Tüm firmalardaki (erişilebilen) + genel şablonları SQL firma filtresi ve Türkçe sıralamayla döndürür. */
  async liste(c: Ctx, a: unknown[]): Promise<SablonBilgisi[]> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT.nullish(), a[0]);
    if (firmaId !== undefined && firmaId !== null && !firmaErisimi(k, firmaId)) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    }
    const izinliFirmalar = firmaSuzgeci(k);
    const rows = (await c.db.query<SablonBilgisi>(
      `SELECT ${LISTE_SUTUN} FROM belge_sablonu
       WHERE ($1::bigint IS NULL OR firma_id IS NULL OR firma_id = $1)
         AND ($2::bigint[] IS NULL OR firma_id IS NULL OR firma_id = ANY($2::bigint[]))
       ORDER BY tur_kodu, ad COLLATE "tr-TR-x-icu"`,
      [firmaId ?? null, izinliFirmalar],
    )).rows;
    return rows.map((x) => ({
      ...x,
      id: Number(x.id),
      firma_id: x.firma_id === null ? null : Number(x.firma_id),
      surum: Number(x.surum ?? 1),
      boyut: Number(x.boyut),
      aktif: Number(x.aktif),
      tasarim: (x.tasarim ?? null) as Partial<SablonTasarimi> | null,
    }));
  },

  /** Stüdyoda düzenlemek için şablonun kaynağını döndürür (wordIcerikOku true ise Word .docx içeriğini TipTap JSON'a çevirir). */
  async ac(c: Ctx, a: unknown[]) {
    const k = c.kimlik!;
    const id = dogrula(idT, a[0]);
    const secenek = dogrula(z.object({ wordIcerikOku: z.boolean().optional() }).strict().optional(), a[1]);
    const wordOku = Boolean(secenek?.wordIcerikOku);
    const r = (await c.db.query(
      `SELECT id, firma_id, ad, tur, tur_kodu, surum, aciklama, studyo_kaynak, tasarim,
              CASE WHEN studyo_kaynak IS NULL AND $2::boolean THEN icerik ELSE NULL END AS icerik
       FROM belge_sablonu WHERE id = $1`,
      [id, wordOku],
    )).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
    if (r.firma_id !== null && !firmaErisimi(k, Number(r.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    const temel = {
      id: Number(r.id),
      firmaId: r.firma_id === null ? null : Number(r.firma_id),
      ad: r.ad as string,
      tur: r.tur as string,
      turKodu: (r.tur_kodu as string) || "FRM",
      surum: Number(r.surum ?? 1),
      aciklama: r.aciklama as string | null,
      tasarim: (r.tasarim ?? null) as Partial<SablonTasarimi> | null,
    };
    if (r.studyo_kaynak === null && wordOku && r.icerik) {
      const klasor = await mkdtemp(join(tmpdir(), "hrstudyo-oku-"));
      try {
        const yol = join(klasor, "sablon.docx");
        await writeFile(yol, r.icerik as Buffer);
        const donusen = await c.isci.cagir<{ kaynak: unknown; jinjaBasitlestirildi?: boolean }>("belge.docx_oku", { yol }, 30_000)
          .catch((e: unknown) => { throw hata422(`Word şablonu okunamadı: ${e instanceof Error ? e.message : String(e)}`); });
        return {
          ...temel,
          kaynak: donusen.kaynak,
          worddenAktarildi: true,
          jinjaBasitlestirildi: Boolean(donusen.jinjaBasitlestirildi),
        };
      } finally {
        await rm(klasor, { recursive: true, force: true });
      }
    }
    return {
      ...temel,
      kaynak: r.studyo_kaynak as unknown,
    };
  },

  /** Kaynaktan Word şablonu üretip kaydeder (id yoksa yeni şablon). Kullanılan sözlük adlarından bilinmeyenleri uyarı olarak döndürür. */
  async kaydet(c: Ctx, a: unknown[]) {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const g = dogrula(z.object({
      id: idT.optional(),
      firmaId: idT.nullable(),
      ad: z.string().trim().min(1).max(200),
      tur: z.enum(BELGE_TURLERI),
      turKodu: z.enum(STUDYO_TUR_KODLARI).optional(),
      aciklama: z.string().max(1000).nullish(),
      kaynak: z.object({ type: z.literal("doc"), content: z.array(z.unknown()).max(5000) }).passthrough(),
      sayfa: sayfaT.optional(),
      tasarim: tasarimT.partial().optional(),
      surumArtir: z.boolean().optional(),
    }), a[0]);
    const kaynakJson = JSON.stringify(g.kaynak);
    if (Buffer.byteLength(kaynakJson, "utf8") > KAYNAK_AZAMI) throw hata422("Belge çok büyük (en çok 1 MB)");
    ortakYetkiKontrol(k, g.firmaId);
    if (g.firmaId !== null) {
      const varFirma = (await c.db.query("SELECT 1 FROM firma WHERE id = $1", [g.firmaId])).rows[0];
      if (!varFirma) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    }
    let eski: { firma_id: number | null; tur_kodu: string; surum: number; tasarim: Record<string, unknown> } | undefined;
    if (g.id) {
      eski = (await c.db.query("SELECT firma_id, tur_kodu, surum, tasarim FROM belge_sablonu WHERE id = $1", [g.id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
      ortakYetkiKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
    }
    const klasor = await mkdtemp(join(tmpdir(), "hrstudyo-"));
    try {
      const yol = join(klasor, "sablon.docx");
      const birlesikTasarim: Record<string, unknown> = { ...(eski?.tasarim ?? {}), ...(g.tasarim ?? {}) };
      const sayfaObj = {
        kenarMm: g.sayfa?.kenarMm ?? (birlesikTasarim.kenarMm as number | undefined),
        yazi: g.sayfa?.yazi ?? (birlesikTasarim.yazi as string | undefined),
        boyutPt: g.sayfa?.boyutPt ?? (birlesikTasarim.boyutPt as number | undefined),
      };
      let antet: Record<string, unknown> | undefined;
      if (g.firmaId !== null) {
        const f = (await c.db.query<{ unvan: string; adres: string | null; telefon: string | null; eposta: string | null }>(
          "SELECT unvan, adres, telefon, eposta FROM firma WHERE id = $1",
          [g.firmaId],
        )).rows[0];
        if (f) {
          const marka = await markaYukle(c.db, g.firmaId);
          let logoYolu = "";
          if (marka.logo && marka.logoTuru) {
            logoYolu = join(klasor, `logo.${marka.logoTuru === "png" ? "png" : "jpg"}`);
            await writeFile(logoYolu, marka.logo);
          }
          antet = {
            unvan: f.unvan,
            adres: f.adres ?? "",
            telefon: f.telefon ?? "",
            eposta: f.eposta ?? "",
            altBilgi: marka.altBilgi ?? "",
            logoYolu,
          };
        }
      }
      const isciGirdi: Record<string, unknown> = { belge: g.kaynak, cikti: yol, sayfa: sayfaObj };
      if (Object.keys(birlesikTasarim).length) isciGirdi.tasarim = birlesikTasarim;
      if (antet) isciGirdi.antet = antet;
      const s = await c.isci.cagir<{ degiskenler: string[]; hata: string | null }>("belge.studyo", isciGirdi, 60_000)
        .catch((e: unknown) => { throw hata422(`Şablon üretilemedi: ${e instanceof Error ? e.message : String(e)}`); });
      if (s.hata) throw hata422(`Şablonda yazım hatası: ${s.hata}`);
      const icerik = await readFile(yol);
      const dosyaAdi = `${adTemiz(g.ad)}.docx`;
      const sonuc = await islem(c.db, async (q) => {
        if (g.id) {
          const guncelEski = (await q.query<{ firma_id: number | null; ad: string; tur: string; tur_kodu: string; surum: number; tasarim: Record<string, unknown> }>(
            "SELECT firma_id, ad, tur, tur_kodu, surum, tasarim FROM belge_sablonu WHERE id = $1 FOR UPDATE",
            [g.id],
          )).rows[0];
          if (!guncelEski) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
          ortakYetkiKontrol(k, guncelEski.firma_id === null ? null : Number(guncelEski.firma_id));
          const turKodu = g.turKodu ?? guncelEski.tur_kodu ?? "FRM";
          const tasarimSon = { ...(guncelEski.tasarim ?? {}), ...(g.tasarim ?? {}) };
          const upd = (await q.query<{ surum: number }>(
            `UPDATE belge_sablonu
             SET firma_id=$2, ad=$3, tur=$4, tur_kodu=$5, aciklama=$6, dosya_adi=$7, icerik=$8,
                 studyo_kaynak=$9::jsonb, tasarim=$10::jsonb,
                 surum = CASE WHEN $11::boolean THEN surum + 1 ELSE surum END,
                 guncelleme=now()
             WHERE id=$1 RETURNING surum`,
            [g.id, g.firmaId, g.ad, g.tur, turKodu, g.aciklama ?? null, dosyaAdi, icerik, kaynakJson, JSON.stringify(tasarimSon), Boolean(g.surumArtir)],
          )).rows[0];
          if (!upd) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
          await denetimYaz(q, {
            kullanici: k.kullaniciAdi,
            tablo: "belge_sablonu",
            kayitId: g.id,
            islem: "GÜNCELLE",
            olay: "STUDYO_KAYDEDILDI",
            eski: { ad: guncelEski.ad, tur: guncelEski.tur, turKodu: guncelEski.tur_kodu, surum: Number(guncelEski.surum) },
            yeni: { ad: g.ad, tur: g.tur, turKodu, surum: Number(upd.surum), boyut: icerik.length },
            ip: c.ip,
          });
          return { id: g.id, surum: Number(upd.surum) };
        }
        const turKodu = g.turKodu ?? "FRM";
        const ins = (await q.query<{ id: number; surum: number }>(
          `INSERT INTO belge_sablonu (firma_id, ad, tur, tur_kodu, surum, dosya_adi, icerik, aciklama, studyo_kaynak, tasarim)
           VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8::jsonb,$9::jsonb) RETURNING id, surum`,
          [g.firmaId, g.ad, g.tur, turKodu, dosyaAdi, icerik, g.aciklama ?? null, kaynakJson, JSON.stringify(g.tasarim ?? {})],
        )).rows[0]!;
        await denetimYaz(q, {
          kullanici: k.kullaniciAdi,
          tablo: "belge_sablonu",
          kayitId: Number(ins.id),
          islem: "EKLE",
          olay: "STUDYO_KAYDEDILDI",
          yeni: { ad: g.ad, tur: g.tur, turKodu, surum: Number(ins.surum), boyut: icerik.length },
          ip: c.ip,
        });
        return { id: Number(ins.id), surum: Number(ins.surum) };
      });
      return { id: sonuc.id, surum: sonuc.surum, degiskenler: s.degiskenler, bilinmeyen: s.degiskenler.filter((d) => !BILINEN.has(d)) };
    } finally { await rm(klasor, { recursive: true, force: true }); }
  },

  /** Var olan şablonu ` (Kopya)` ekiyle ve sürüm 1 olarak çoğaltır. */
  async kopyala(c: Ctx, a: unknown[]): Promise<number> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const id = dogrula(idT, a[0]);
    return await islem(c.db, async (q) => {
      const eski = (await q.query<{ firma_id: number | null; ad: string }>(
        "SELECT firma_id, ad FROM belge_sablonu WHERE id = $1 FOR UPDATE",
        [id],
      )).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
      ortakYetkiKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
      const yeniAd = `${String(eski.ad).slice(0, 190)} (Kopya)`;
      const ins = (await q.query<{ id: number }>(
        `INSERT INTO belge_sablonu (firma_id, ad, tur, tur_kodu, surum, dosya_adi, icerik, aciklama, aktif, studyo_kaynak, tasarim)
         SELECT firma_id, $2, tur, tur_kodu, 1, $3, icerik, aciklama, TRUE, studyo_kaynak, tasarim
         FROM belge_sablonu WHERE id = $1 RETURNING id`,
        [id, yeniAd, `${adTemiz(yeniAd)}.docx`],
      )).rows[0];
      if (!ins) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
      const yeniId = Number(ins.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: yeniId, islem: "EKLE", olay: "STUDYO_KOPYALANDI", yeni: { kaynakId: id, ad: yeniAd }, ip: c.ip });
      return yeniId;
    });
  },

  /** Kullanıcının kaydettiği özel tasarım tariflerini listeler. */
  async tarifListe(c: Ctx): Promise<StudyoTarifi[]> {
    const rows = (await c.db.query<{ id: number; ad: string; tasarim: SablonTasarimi; olusturan: string; guncelleme: string }>(
      `SELECT id, ad, tasarim, olusturan,
              to_char(guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme
       FROM studyo_tarif ORDER BY id DESC`,
    )).rows;
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  },

  /** Özel tasarım tarifini ekler veya günceller. */
  async tarifKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const g = dogrula(z.object({
      id: idT.optional(),
      ad: z.string().trim().min(1).max(80),
      tasarim: tasarimT,
    }), a[0]);
    return await islem(c.db, async (q) => {
      if (g.id) {
        const eski = (await q.query<{ ad: string }>("SELECT ad FROM studyo_tarif WHERE id = $1 FOR UPDATE", [g.id])).rows[0];
        if (!eski) throw new HttpHatasi(404, "bulunamadi", "Tarif bulunamadı");
        await q.query(
          "UPDATE studyo_tarif SET ad = $2, tasarim = $3::jsonb, guncelleme = now() WHERE id = $1",
          [g.id, g.ad, JSON.stringify(g.tasarim)],
        );
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_tarif", kayitId: g.id, islem: "GÜNCELLE", eski: { ad: eski.ad }, yeni: { ad: g.ad, tasarimDili: g.tasarim.tasarimDili, kagitTonu: g.tasarim.kagitTonu }, ip: c.ip });
        return g.id;
      }
      const id = Number((await q.query<{ id: number }>(
        "INSERT INTO studyo_tarif (ad, tasarim, olusturan) VALUES ($1, $2::jsonb, $3) RETURNING id",
        [g.ad, JSON.stringify(g.tasarim), k.kullaniciAdi],
      )).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_tarif", kayitId: id, islem: "EKLE", yeni: { ad: g.ad, tasarimDili: g.tasarim.tasarimDili, kagitTonu: g.tasarim.kagitTonu }, ip: c.ip });
      return id;
    });
  },

  /** Özel tasarım tarifini siler. */
  async tarifSil(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ ad: string }>("SELECT ad FROM studyo_tarif WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!eski) return;
      await q.query("DELETE FROM studyo_tarif WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_tarif", kayitId: id, islem: "SİL", eski: { ad: eski.ad }, ip: c.ip });
    });
  },

  /** Seçilen personelin (yetkiye göre maskelenmiş) belge sözlüğünü ve firma marka kitini canlı önizleme için döndürür. */
  async veriOnizle(c: Ctx, a: unknown[]) {
    const k = c.kimlik!;
    const g = dogrula(z.object({
      personelId: idT,
      izinId: idT.nullish(),
      avansId: idT.nullish(),
      icraId: idT.nullish(),
      arabuluculukId: idT.nullish(),
    }).strict(), a[0]);
    if (g.izinId && !izinVar(k, "izin.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izin okuma yetkiniz yok (izin.oku)");
    if (g.avansId && !izinVar(k, "avans.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için avans okuma yetkiniz yok (avans.oku)");
    if ((g.icraId || g.arabuluculukId) && !izinVar(k, "hukuk.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için hukuk okuma yetkiniz yok (hukuk.oku)");

    const p = (await c.db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [g.personelId])).rows[0];
    if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
    const firmaId = Number(p.firma_id);
    if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });

    const veri = await belgeVerisi(c.db, g.personelId, {
      izinId: g.izinId ?? null,
      avansId: g.avansId ?? null,
      icraId: g.icraId ?? null,
      arabuluculukId: g.arabuluculukId ?? null,
    }, k);

    if (!izinVar(k, "cikis.oku")) delete veri.cikis;

    // KVKK sıkı süzgeci: ilgili alan izni yoksa hassas değerler önizlemeye girmez.
    const per = veri.personel as Record<string, string | number> | undefined;
    if (per) {
      if (!izinVar(k, "alan.tc")) {
        per.tc = "";
        per.sgk_sicil = "";
      }
      if (!izinVar(k, "alan.iban")) {
        per.iban = "";
        per.banka = "";
      }
      if (!izinVar(k, "alan.ucret")) {
        per.ucret = "";
        per.ucret_yazi = "";
      }
    }
    if (!izinVar(k, "alan.iban") && veri.icra && typeof veri.icra === "object") {
      (veri.icra as Record<string, string | number>).iban = "";
    }
    if (!izinVar(k, "alan.ucret")) {
      if (veri.avans && typeof veri.avans === "object") {
        const av = veri.avans as Record<string, string | number>;
        av.tutar = "";
        av.tutar_yazi = "";
      }
      if (veri.cikis && typeof veri.cikis === "object") {
        const ck = veri.cikis as Record<string, string | number>;
        ck.kidem = "";
        ck.kidem_damga = "";
        ck.ihbar = "";
        ck.izin_ucreti = "";
        ck.toplam = "";
        ck.toplam_yazi = "";
      }
      if (veri.icra && typeof veri.icra === "object") {
        const ic = veri.icra as Record<string, string | number>;
        ic.toplam_borc = "";
        ic.toplam_borc_yazi = "";
        ic.kesilen = "";
        ic.kalan = "";
        ic.kalan_yazi = "";
      }
      if (veri.arabuluculuk && typeof veri.arabuluculuk === "object") {
        const ar = veri.arabuluculuk as Record<string, string | number>;
        ar.ucret = "";
        ar.hakedis_toplam = "";
        ar.kesinti_toplam = "";
        ar.anlasma_tutar = "";
        ar.anlasma_tutar_yazi = "";
        ar.kalemler_ozet = "";
        ar.vadeler_ozet = "";
      }
    }

    const marka = await markaYukle(c.db, firmaId);
    const firmaV = veri.firma as Record<string, string | number> | undefined;
    if (firmaV) firmaV.alt_bilgi = marka.altBilgi ?? "";

    await denetimYaz(c.db, {
      kullanici: k.kullaniciAdi,
      tablo: "personel",
      kayitId: g.personelId,
      olay: "STUDYO_ONIZLEME",
      yeni: {
        firmaId,
        ek: [g.izinId ? "izin" : "", g.avansId ? "avans" : "", g.icraId ? "icra" : "", g.arabuluculukId ? "arabuluculuk" : ""].filter(Boolean),
      },
      ip: c.ip,
    });

    return {
      veri,
      marka: {
        renk: marka.renk,
        altBilgi: marka.altBilgi,
        logo: marka.logo && marka.logoTuru ? `data:image/${marka.logoTuru};base64,${marka.logo.toString("base64")}` : null,
      },
    };
  },

  /* ================================================================== Faz 4: Envanter, İç Kontrol & Kayıt Defteri */

  /** Kurumsal Belge Envanterini firma kapsamı ve süzgeçlerle listeler. */
  async belgeListe(c: Ctx, a: unknown[]): Promise<StudyoBelge[]> {
    const k = c.kimlik!;
    const f = dogrula(z.object({
      firmaId: idT.nullish(),
      surecKodu: z.string().regex(/^(0[0-9]|1[0-3])$/).nullish(),
      turKodu: z.enum(STUDYO_TUR_KODLARI).nullish(),
      durum: z.enum(STUDYO_BELGE_DURUMLARI).nullish(),
      arama: z.string().max(120).nullish(),
    }).strict().optional(), a[0]);
    if (f?.firmaId && !firmaErisimi(k, f.firmaId)) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: f.firmaId });
    }
    const izinliFirmalar = firmaSuzgeci(k);
    const arama = f?.arama?.trim() ? `%${f.arama.trim()}%` : null;
    const rows = (await c.db.query<Record<string, unknown>>(
      `SELECT ${BELGE_SUTUN}
         FROM studyo_belge b
         LEFT JOIN firma f ON f.id = b.firma_id
         LEFT JOIN belge_sablonu s ON s.id = b.sablon_id
        WHERE ($1::bigint IS NULL OR b.firma_id IS NULL OR b.firma_id = $1)
          AND ($2::bigint[] IS NULL OR b.firma_id IS NULL OR b.firma_id = ANY($2::bigint[]))
          AND ($3::text IS NULL OR b.surec_kodu = $3)
          AND ($4::text IS NULL OR b.tur_kodu = $4)
          AND ($5::text IS NULL OR b.durum = $5)
          AND ($6::text IS NULL OR b.kod ILIKE $6 OR b.ad ILIKE $6)
        ORDER BY b.kod`,
      [f?.firmaId ?? null, izinliFirmalar, f?.surecKodu ?? null, f?.turKodu ?? null, f?.durum ?? null, arama],
    )).rows;
    return rows.map(belgeSatirCevir);
  },

  /** Envanter belgesi ekler veya günceller. */
  async belgeKaydet(c: Ctx, a: unknown[]): Promise<{ id: number; kod: string }> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const g = dogrula(z.object({
      id: idT.optional(),
      kod: z.string().trim().regex(BELGE_KODU_RE, "Belge kodu İK-TÜR-SSNNN[.ALT] biçiminde olmalı"),
      turKodu: z.enum(STUDYO_TUR_KODLARI),
      surecKodu: z.string().regex(/^(0[0-9]|1[0-3])$/),
      ad: z.string().trim().min(1).max(200),
      durum: z.enum(STUDYO_BELGE_DURUMLARI),
      firmaId: idT.nullable(),
      sablonId: idT.nullish(),
      revizyon: z.number().int().min(0).max(999).default(0),
      yayinTarihi: z.string().regex(TARIH_RE).nullish(),
      duzenleyen: z.string().trim().max(120).optional(),
      onaylayan: z.string().trim().max(120).optional(),
      not: z.string().trim().max(240).optional(),
    }).strict(), a[0]);

    ortakYetkiKontrol(k, g.firmaId);
    if (g.firmaId !== null) {
      const f = (await c.db.query("SELECT 1 FROM firma WHERE id = $1", [g.firmaId])).rows[0];
      if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    }
    if (g.sablonId) {
      const sb = (await c.db.query<{ firma_id: number | null }>("SELECT firma_id FROM belge_sablonu WHERE id = $1", [g.sablonId])).rows[0];
      if (!sb) throw new HttpHatasi(404, "bulunamadi", "Bağlı şablon bulunamadı");
      if (sb.firma_id !== null && !firmaErisimi(k, Number(sb.firma_id))) {
        throw new HttpHatasi(403, "firma-izni-yok", "Bu şablona erişim izniniz yok");
      }
      if (sb.firma_id !== null && Number(sb.firma_id) !== g.firmaId) {
        throw hata422("Bağlı şablon başka bir firmaya ait");
      }
    }
    const yayinTarihi = g.yayinTarihi ?? (g.durum === "YAYINDA" ? istanbulBugun() : null);
    try {
      return await islem(c.db, async (q) => {
        if (g.id) {
          const eski = (await q.query<{ firma_id: number | null; kod: string; ad: string; durum: string; revizyon: number; gecmis: unknown }>(
            "SELECT firma_id, kod, ad, durum, revizyon, gecmis FROM studyo_belge WHERE id = $1 FOR UPDATE",
            [g.id],
          )).rows[0];
          if (!eski) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
          ortakYetkiKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
          const mesaj = g.not || (eski.durum !== g.durum ? `Durum değişti: ${eski.durum} → ${g.durum}` : `Belge güncellendi (Rev ${String(g.revizyon).padStart(2, "0")})`);
          const yeniGecmis = gecmisEkle(eski.gecmis, k.kullaniciAdi, mesaj);
          await q.query(
            `UPDATE studyo_belge
                SET kod=$2, tur_kodu=$3, surec_kodu=$4, ad=$5, durum=$6, firma_id=$7, sablon_id=$8,
                    revizyon=$9, yayin_tarihi=$10::date, duzenleyen=$11, onaylayan=$12,
                    gecmis=$13::jsonb, guncelleme=now()
              WHERE id=$1`,
            [
              g.id, g.kod, g.turKodu, g.surecKodu, g.ad, g.durum, g.firmaId, g.sablonId ?? null,
              g.revizyon, yayinTarihi, g.duzenleyen ?? "", g.onaylayan ?? "", JSON.stringify(yeniGecmis),
            ],
          );
          await denetimYaz(q, {
            kullanici: k.kullaniciAdi,
            tablo: "studyo_belge",
            kayitId: g.id,
            islem: "GÜNCELLE",
            eski: { kod: eski.kod, ad: eski.ad, durum: eski.durum, revizyon: eski.revizyon },
            yeni: { kod: g.kod, ad: g.ad, durum: g.durum, revizyon: g.revizyon, firmaId: g.firmaId },
            ip: c.ip,
          });
          return { id: g.id, kod: g.kod };
        }
        const ilkGecmis = gecmisEkle([], k.kullaniciAdi, g.not || `Belge oluşturuldu (Rev ${String(g.revizyon).padStart(2, "0")})`);
        const ins = (await q.query<{ id: number }>(
          `INSERT INTO studyo_belge
            (kod, tur_kodu, surec_kodu, ad, durum, firma_id, sablon_id, revizyon, yayin_tarihi, duzenleyen, onaylayan, gecmis)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11,$12::jsonb) RETURNING id`,
          [
            g.kod, g.turKodu, g.surecKodu, g.ad, g.durum, g.firmaId, g.sablonId ?? null,
            g.revizyon, yayinTarihi, g.duzenleyen ?? "", g.onaylayan ?? "", JSON.stringify(ilkGecmis),
          ],
        )).rows[0]!;
        const id = Number(ins.id);
        await denetimYaz(q, {
          kullanici: k.kullaniciAdi,
          tablo: "studyo_belge",
          kayitId: id,
          islem: "EKLE",
          yeni: { kod: g.kod, ad: g.ad, durum: g.durum, revizyon: g.revizyon, firmaId: g.firmaId },
          ip: c.ip,
        });
        return { id, kod: g.kod };
      });
    } catch (e) {
      if ((e as { code?: string }).code === "23505") {
        throw hata422(`Bu belge kodu zaten kayıtlı: ${g.kod}`);
      }
      throw e;
    }
  },

  /** Envanter belgesini siler (evrak kayıtları korunur, belge bağı boşalır). */
  async belgeSil(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ firma_id: number | null; kod: string; ad: string }>(
        "SELECT firma_id, kod, ad FROM studyo_belge WHERE id = $1 FOR UPDATE",
        [id],
      )).rows[0];
      if (!eski) return;
      ortakYetkiKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
      await q.query("DELETE FROM studyo_belge WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_belge", kayitId: id, islem: "SİL", eski: { kod: eski.kod, ad: eski.ad }, ip: c.ip });
    });
  },

  /** Envanter belgesine YK onayı veya iç kontrol parmak izi onayı verir. */
  async belgeOnayla(c: Ctx, a: unknown[]): Promise<{ id: number; kontrolOzeti: string | null; ykOnayli: boolean }> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const g = dogrula(z.object({ id: idT, tur: z.enum(["YK", "IC_KONTROL"]) }).strict(), a[0]);
    return await islem(c.db, async (q) => {
      const r = (await q.query<{
        id: number; firma_id: number | null; kod: string; durum: string; revizyon: number; sablon_id: number | null;
        yk_onayli: boolean; kontrol_ozeti: string | null; gecmis: unknown; sablon_guncelleme: string | null;
      }>(
        `SELECT b.id, b.firma_id, b.kod, b.durum, b.revizyon, b.sablon_id, b.yk_onayli, b.kontrol_ozeti, b.gecmis,
                to_char(s.guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS sablon_guncelleme
           FROM studyo_belge b
           LEFT JOIN belge_sablonu s ON s.id = b.sablon_id
          WHERE b.id = $1 FOR UPDATE OF b`,
        [g.id],
      )).rows[0];
      if (!r) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
      ortakYetkiKontrol(k, r.firma_id === null ? null : Number(r.firma_id));
      if (g.tur === "YK") {
        const gecmis = gecmisEkle(r.gecmis, k.kullaniciAdi, "Yönetim Kurulu onayı verildi");
        await q.query(
          "UPDATE studyo_belge SET yk_onayli = TRUE, yk_onay_tarihi = now(), yk_onaylayan = $2, gecmis = $3::jsonb, guncelleme = now() WHERE id = $1",
          [g.id, k.kullaniciAdi, JSON.stringify(gecmis)],
        );
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_belge", kayitId: g.id, islem: "GÜNCELLE", olay: "STUDYO_YK_ONAYI", yeni: { kod: r.kod }, ip: c.ip });
        return { id: g.id, kontrolOzeti: r.kontrol_ozeti, ykOnayli: true };
      }
      const ozet = belgeOzetiHesapla(
        r.kod,
        Number(r.revizyon),
        r.durum,
        r.sablon_id === null ? null : Number(r.sablon_id),
        r.sablon_guncelleme,
      );
      const gecmis = gecmisEkle(r.gecmis, k.kullaniciAdi, `İç kontrol onayı verildi (#${ozet})`);
      await q.query(
        "UPDATE studyo_belge SET kontrol_ozeti = $2, kontrol_tarihi = now(), kontrol_yapan = $3, gecmis = $4::jsonb, guncelleme = now() WHERE id = $1",
        [g.id, ozet, k.kullaniciAdi, JSON.stringify(gecmis)],
      );
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_belge", kayitId: g.id, islem: "GÜNCELLE", olay: "STUDYO_IC_KONTROL", yeni: { kod: r.kod, ozet }, ip: c.ip });
      return { id: g.id, kontrolOzeti: ozet, ykOnayli: Boolean(r.yk_onayli) };
    });
  },

  /** Kurumsal uyum ve iç kontrol radarını hesaplar. */
  async icKontrol(c: Ctx, a: unknown[]): Promise<IcKontrolRaporu> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT.nullish(), a[0]);
    if (firmaId && !firmaErisimi(k, firmaId)) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    }
    const belgeler = await belgeStudyoKanallari.belgeListe(c, [firmaId ? { firmaId } : {}]);
    const bulgular: IcKontrolBulgusu[] = [];
    const sorunluIdler = new Set<number>();
    let hata = 0, eksik = 0, kontrol = 0;

    for (const b of belgeler) {
      if (b.durum === "ARSIV" || b.durum === "REZERV") continue;
      const kural = turKurali(b.turKodu);
      if (b.durum === "YAYINDA" && !b.yayinTarihi) {
        bulgular.push({ seviye: "HATA", belgeId: b.id, kod: b.kod, ad: b.ad, turKodu: b.turKodu, sablonId: b.sablonId, mesaj: "Yayındaki belgenin ilk yayın tarihi eksik.", onayTuru: null, ozet: null });
        hata++; sorunluIdler.add(b.id);
      }
      if (kural?.ykOnay && !b.ykOnayli) {
        const seviye = b.durum === "YAYINDA" ? "HATA" : "EKSIK";
        bulgular.push({ seviye, belgeId: b.id, kod: b.kod, ad: b.ad, turKodu: b.turKodu, sablonId: b.sablonId, mesaj: "Yönetim Kurulu onayı bekleniyor.", onayTuru: "YK", ozet: null });
        if (seviye === "HATA") hata++; else eksik++;
        sorunluIdler.add(b.id);
      }
      if (b.durum === "YAYINDA" && !b.sablonId) {
        bulgular.push({ seviye: "EKSIK", belgeId: b.id, kod: b.kod, ad: b.ad, turKodu: b.turKodu, sablonId: null, mesaj: "Yayındaki belgeye bağlı şablon tanımlanmamış.", onayTuru: null, ozet: null });
        eksik++; sorunluIdler.add(b.id);
      }
      if (kural?.icKontrol && b.kontrolOzeti !== b.mevcutOzet) {
        bulgular.push({ seviye: "KONTROL", belgeId: b.id, kod: b.kod, ad: b.ad, turKodu: b.turKodu, sablonId: b.sablonId, mesaj: `İç kontrol parmak izi onayı bekleniyor (#${b.mevcutOzet}).`, onayTuru: "IC_KONTROL", ozet: b.mevcutOzet });
        kontrol++; sorunluIdler.add(b.id);
      }
    }
    const aktifBelgeler = belgeler.filter((b) => b.durum !== "ARSIV" && b.durum !== "REZERV").length;
    return {
      ozet: {
        toplamBelge: belgeler.length,
        hata,
        eksik,
        kontrol,
        uyumlu: Math.max(0, aktifBelgeler - sorunluIdler.size),
      },
      bulgular,
    };
  },

  /** Resmî evrak kayıt defterini ve bir sonraki evrak numarası önizlemesini döndürür (kişisel hassas alan dönmez). */
  async evrakListe(c: Ctx, a: unknown[]): Promise<{ kayitlar: EvrakKaydi[]; sonrakiOnizleme: string }> {
    const k = c.kimlik!;
    const f = dogrula(z.object({
      firmaId: idT.nullish(),
      yil: z.number().int().min(2020).max(2100).nullish(),
      arama: z.string().max(120).nullish(),
      limit: z.number().int().min(1).max(500).optional(),
    }).strict().optional(), a[0]);
    if (f?.firmaId && !firmaErisimi(k, f.firmaId)) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: f.firmaId });
    }
    const izinliFirmalar = firmaSuzgeci(k);
    const arama = f?.arama?.trim() ? `%${f.arama.trim()}%` : null;
    const rows = (await c.db.query<Record<string, unknown>>(
      `SELECT e.id, e.evrak_no, e.yil, e.sira, e.firma_id, e.belge_id, e.sablon_id, e.personel_id,
              e.belge_kodu, e.baslik, e.muhatap, e.birim, e.aciklama, e.olusturan,
              to_char(e.olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS olusturma,
              f.kod AS firma_kod, f.unvan AS firma_unvan,
              CASE WHEN p.id IS NULL THEN NULL ELSE p.ad || ' ' || p.soyad END AS personel_ad
         FROM evrak_kayit e
         LEFT JOIN firma f ON f.id = e.firma_id
         LEFT JOIN personel p ON p.id = e.personel_id
        WHERE ($1::bigint IS NULL OR e.firma_id = $1)
          AND ($2::bigint[] IS NULL OR e.firma_id IS NULL OR e.firma_id = ANY($2::bigint[]))
          AND ($2::bigint[] IS NULL OR e.personel_id IS NULL OR p.firma_id = ANY($2::bigint[]))
          AND ($3::integer IS NULL OR e.yil = $3)
          AND ($4::text IS NULL OR e.evrak_no ILIKE $4 OR e.baslik ILIKE $4 OR e.muhatap ILIKE $4 OR e.belge_kodu ILIKE $4)
        ORDER BY e.yil DESC, e.id DESC
        LIMIT $5`,
      [f?.firmaId ?? null, izinliFirmalar, f?.yil ?? null, arama, f?.limit ?? 200],
    )).rows;

    const aktifYil = f?.yil ?? istanbulYil();
    const firmaAnahtar = f?.firmaId ?? 0;
    const sayac = (await c.db.query<{ son_sira: number }>(
      "SELECT son_sira FROM evrak_sayac WHERE firma_anahtar = $1 AND yil = $2",
      [firmaAnahtar, aktifYil],
    )).rows[0];
    let firmaKod: string | null = null;
    if (f?.firmaId) {
      firmaKod = (await c.db.query<{ kod: string }>("SELECT kod FROM firma WHERE id = $1", [f.firmaId])).rows[0]?.kod ?? null;
    }
    return {
      kayitlar: rows.map((r) => ({
        id: Number(r.id),
        evrakNo: String(r.evrak_no),
        yil: Number(r.yil),
        sira: Number(r.sira),
        firmaId: r.firma_id === null ? null : Number(r.firma_id),
        firmaKod: r.firma_kod ? String(r.firma_kod) : null,
        firmaUnvan: r.firma_unvan ? String(r.firma_unvan) : null,
        belgeId: r.belge_id === null ? null : Number(r.belge_id),
        sablonId: r.sablon_id === null ? null : Number(r.sablon_id),
        personelId: r.personel_id === null ? null : Number(r.personel_id),
        personelAd: r.personel_ad ? String(r.personel_ad) : null,
        belgeKodu: String(r.belge_kodu ?? ""),
        baslik: String(r.baslik),
        muhatap: String(r.muhatap ?? ""),
        birim: String(r.birim ?? ""),
        aciklama: r.aciklama ? String(r.aciklama) : null,
        olusturan: String(r.olusturan),
        olusturma: String(r.olusturma),
      })),
      sonrakiOnizleme: evrakNoBicim(aktifYil, firmaKod, Number(sayac?.son_sira ?? 0) + 1, f?.firmaId ?? null),
    };
  },

  /** Firma bazlı atomik evrak numarası ayırıp kayıt defterine işler. */
  async evrakKaydet(c: Ctx, a: unknown[]): Promise<{ id: number; evrakNo: string }> {
    const k = c.kimlik!;
    if (!izinVar(k, "personel.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (personel.yaz)");
    const g = dogrula(z.object({
      firmaId: idT.nullable(),
      belgeId: idT.nullish(),
      sablonId: idT.nullish(),
      personelId: idT.nullish(),
      belgeKodu: z.string().trim().max(40).optional(),
      baslik: z.string().trim().min(1).max(240),
      muhatap: z.string().trim().max(160).optional(),
      birim: z.string().trim().max(160).optional(),
      aciklama: z.string().trim().max(1000).nullish(),
    }).strict(), a[0]);

    ortakYetkiKontrol(k, g.firmaId);
    let belgeKodu = g.belgeKodu ?? "";
    let sablonId = g.sablonId ?? null;
    if (g.personelId) {
      const p = (await c.db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [g.personelId])).rows[0];
      if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
      if (!firmaErisimi(k, Number(p.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu personelin firmasına erişim izniniz yok");
      if (g.firmaId === null || Number(p.firma_id) !== g.firmaId) {
        throw hata422("Personel seçildiğinde evrak firmanın kendi sayacından verilmelidir");
      }
    }
    if (g.belgeId) {
      const b = (await c.db.query<{ firma_id: number | null; kod: string; sablon_id: number | null }>("SELECT firma_id, kod, sablon_id FROM studyo_belge WHERE id = $1", [g.belgeId])).rows[0];
      if (!b) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
      if (b.firma_id !== null && !firmaErisimi(k, Number(b.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu belgeye erişim izniniz yok");
      if (b.firma_id !== null && Number(b.firma_id) !== g.firmaId) {
        throw hata422("Seçilen belge başka bir firmaya ait");
      }
      if (!belgeKodu) belgeKodu = b.kod;
      if (!sablonId && b.sablon_id) sablonId = Number(b.sablon_id);
    }
    if (sablonId) {
      const sb = (await c.db.query<{ firma_id: number | null }>("SELECT firma_id FROM belge_sablonu WHERE id = $1", [sablonId])).rows[0];
      if (!sb) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
      if (sb.firma_id !== null && !firmaErisimi(k, Number(sb.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu şablona erişim izniniz yok");
      if (sb.firma_id !== null && Number(sb.firma_id) !== g.firmaId) {
        throw hata422("Seçilen şablon başka bir firmaya ait");
      }
    }
    const sonuc = await islem(c.db, (q) => evrakNumarasiVer(q, k, c.ip, {
      firmaId: g.firmaId,
      belgeId: g.belgeId ?? null,
      sablonId,
      personelId: g.personelId ?? null,
      belgeKodu,
      baslik: g.baslik,
      muhatap: g.muhatap ?? "",
      birim: g.birim ?? "",
      aciklama: g.aciklama ?? null,
    }));
    return { id: sonuc.id, evrakNo: sonuc.evrakNo };
  },

  /* ================================================================== Faz 5: Belge Mimarisi Whiteboard */

  /** Kayıtlı whiteboard şemalarını (çizim içeriği olmadan) listeler. */
  async semaListe(c: Ctx, a: unknown[]): Promise<StudyoSemaOzeti[]> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT.nullish(), a[0]);
    if (firmaId && !firmaErisimi(k, firmaId)) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    }
    const izinliFirmalar = firmaSuzgeci(k);
    const rows = (await c.db.query<Record<string, unknown>>(
      `SELECT s.id, s.ad, s.firma_id, f.kod AS firma_kod, s.aciklama,
              CASE WHEN jsonb_typeof(s.cizim->'nodes') = 'array' THEN jsonb_array_length(s.cizim->'nodes')::int ELSE 0 END AS dugum_sayisi,
              s.olusturan,
              to_char(s.olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS olusturma,
              to_char(s.guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme
         FROM studyo_sema s
         LEFT JOIN firma f ON f.id = s.firma_id
        WHERE ($1::bigint IS NULL OR s.firma_id IS NULL OR s.firma_id = $1)
          AND ($2::bigint[] IS NULL OR s.firma_id IS NULL OR s.firma_id = ANY($2::bigint[]))
        ORDER BY s.guncelleme DESC, s.id DESC`,
      [firmaId ?? null, izinliFirmalar],
    )).rows;
    return rows.map((r) => ({
      id: Number(r.id),
      ad: String(r.ad),
      firmaId: r.firma_id === null ? null : Number(r.firma_id),
      firmaKod: r.firma_kod ? String(r.firma_kod) : null,
      aciklama: r.aciklama ? String(r.aciklama) : null,
      dugumSayisi: Number(r.dugum_sayisi ?? 0),
      olusturan: String(r.olusturan),
      olusturma: String(r.olusturma),
      guncelleme: String(r.guncelleme),
    }));
  },

  /** Whiteboard şemasını düğüm ve bağlantılarıyla açar. */
  async semaAc(c: Ctx, a: unknown[]): Promise<StudyoSema> {
    const k = c.kimlik!;
    const id = dogrula(idT, a[0]);
    const r = (await c.db.query<Record<string, unknown>>(
      `SELECT s.id, s.ad, s.firma_id, f.kod AS firma_kod, s.aciklama, s.cizim, s.olusturan,
              to_char(s.olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS olusturma,
              to_char(s.guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme
         FROM studyo_sema s
         LEFT JOIN firma f ON f.id = s.firma_id
        WHERE s.id = $1`,
      [id],
    )).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Şema bulunamadı");
    if (r.firma_id !== null && !firmaErisimi(k, Number(r.firma_id))) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok");
    }
    const cizim = (r.cizim && typeof r.cizim === "object" ? r.cizim : { nodes: [], edges: [] }) as { nodes?: unknown[]; edges?: unknown[] };
    const nodes = Array.isArray(cizim.nodes) ? cizim.nodes : [];
    const edges = Array.isArray(cizim.edges) ? cizim.edges : [];
    return {
      id: Number(r.id),
      ad: String(r.ad),
      firmaId: r.firma_id === null ? null : Number(r.firma_id),
      firmaKod: r.firma_kod ? String(r.firma_kod) : null,
      aciklama: r.aciklama ? String(r.aciklama) : null,
      dugumSayisi: nodes.length,
      cizim: { nodes, edges },
      olusturan: String(r.olusturan),
      olusturma: String(r.olusturma),
      guncelleme: String(r.guncelleme),
    };
  },

  /** Whiteboard şemasını kaydeder veya günceller. */
  async semaKaydet(c: Ctx, a: unknown[]): Promise<number> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const g = dogrula(z.object({
      id: idT.optional(),
      ad: z.string().trim().min(1).max(120),
      firmaId: idT.nullable(),
      aciklama: z.string().trim().max(500).nullish(),
      cizim: z.object({
        nodes: z.array(z.unknown()).max(300),
        edges: z.array(z.unknown()).max(600),
      }).strict(),
    }).strict(), a[0]);
    ortakYetkiKontrol(k, g.firmaId);
    if (g.firmaId !== null) {
      const f = (await c.db.query("SELECT 1 FROM firma WHERE id = $1", [g.firmaId])).rows[0];
      if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    }
    const cizimJson = JSON.stringify(g.cizim);
    if (Buffer.byteLength(cizimJson, "utf8") > SEMA_AZAMI) throw hata422("Şema çok büyük (en çok 480 KB)");
    return await islem(c.db, async (q) => {
      if (g.id) {
        const eski = (await q.query<{ firma_id: number | null; ad: string }>(
          "SELECT firma_id, ad FROM studyo_sema WHERE id = $1 FOR UPDATE",
          [g.id],
        )).rows[0];
        if (!eski) throw new HttpHatasi(404, "bulunamadi", "Şema bulunamadı");
        ortakYetkiKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
        await q.query(
          "UPDATE studyo_sema SET ad=$2, firma_id=$3, aciklama=$4, cizim=$5::jsonb, guncelleme=now() WHERE id=$1",
          [g.id, g.ad, g.firmaId, g.aciklama ?? null, cizimJson],
        );
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_sema", kayitId: g.id, islem: "GÜNCELLE", eski: { ad: eski.ad }, yeni: { ad: g.ad, dugum: g.cizim.nodes.length, bag: g.cizim.edges.length }, ip: c.ip });
        return g.id;
      }
      const ins = (await q.query<{ id: number }>(
        "INSERT INTO studyo_sema (ad, firma_id, aciklama, cizim, olusturan) VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING id",
        [g.ad, g.firmaId, g.aciklama ?? null, cizimJson, k.kullaniciAdi],
      )).rows[0]!;
      const id = Number(ins.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_sema", kayitId: id, islem: "EKLE", yeni: { ad: g.ad, dugum: g.cizim.nodes.length, bag: g.cizim.edges.length }, ip: c.ip });
      return id;
    });
  },

  /** Whiteboard şemasını siler. */
  async semaSil(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (parametre.yaz)");
    const id = dogrula(idT, a[0]);
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ firma_id: number | null; ad: string }>(
        "SELECT firma_id, ad FROM studyo_sema WHERE id = $1 FOR UPDATE",
        [id],
      )).rows[0];
      if (!eski) return;
      ortakYetkiKontrol(k, eski.firma_id === null ? null : Number(eski.firma_id));
      await q.query("DELETE FROM studyo_sema WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "studyo_sema", kayitId: id, islem: "SİL", eski: { ad: eski.ad }, ip: c.ip });
    });
  },
};

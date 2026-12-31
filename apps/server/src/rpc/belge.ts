/**
 * Belgeler kanalları: Word şablonları (`sablon:*`), şablondan belge üretme (`belge:*`) ve personel/kişi özlük dosyası (`ozluk:*`, `kisi:ozluk*`).
 * packages/db/src/belge.ts ile aynı kurallar; veri sözlüğü ve yazıyla tutar `@bordro/db/belge-saf` ile ORTAK koddur.
 * Dosyalar tarayıcıdan `/api/yukle` ile gelir (amaç `sablon` / `belge`), kanala `yukleme:<kimlik>` olarak verilir; indirme `/api/belge/...` uçlarından.
 * Doldurma Python işçisinde (docxtpl, sandbox). PDF'e çevirme sunucuda Word ya da LibreOffice gerektirir (yoksa o personel için hata iletisi döner).
 * Marka kiti (rpc/marka.ts): firma logosu ve altbilgisi şablonda `firma.logo` / `firma.alt_bilgi` ile gelir; boş üstbilgi/altbilgi Python tarafında doldurulur.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { BELGE_ALANLARI, BELGE_TURLERI, OZLUK_TURLERI, AYLAR, iban4, iseDonus, tarihTr, tlMetin, tutarYazi } from "@bordro/db/belge-saf";
import { CIKIS_KODLARI, type OzlukBelgesi, type OzlukTakibi, type OzlukTakipSatiri, type SablonBilgisi } from "@bordro/db/tipler";
import { D } from "@bordro/motor";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { markaYukle } from "./marka.js";
import { evrakNumarasiVer } from "./belge-studyo.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx, Rota } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

const OZLUK_AZAMI = 25 * 1024 * 1024;
const TOPLU_AZAMI = 20 * 1024 * 1024;
const VARSAYILAN_AYARI = "sablon.varsayilan_yuklendi";
const ZORUNLU_AYARI = "ozluk.zorunlu_turler";
/** AÇIK: özlük dosyasında bulunması zorunlu belgelerin tam listesi İK / mali müşavir kararıdır; bu üçü başlangıç değeridir, ekrandan değişir. */
const ZORUNLU_VARSAYILAN: readonly string[] = ["SÖZLEŞME", "KİMLİK", "SAĞLIK RAPORU"];
/** Çalışma dönemine bağlı belgeler: kişinin başka firmadaki ya da önceki dönemindeki belge bu dönem için sayılmaz. */
const DONEME_BAGLI: readonly string[] = ["SÖZLEŞME", "ÇIKIŞ"];
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const TARIH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const istanbulBugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const yaz = (k: Kimlik, p: string) => { if (!izinVar(k, p)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${p})`); };
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const adTemiz = (s: string) => s.replace(/[\\/:*?"<>|\r\n\t]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "belge";

/* ------------------------------------------------------------------ yardımcılar */

const SABLON_SUTUN = `id, firma_id, ad, tur, tur_kodu, surum, dosya_adi, octet_length(icerik)::int AS boyut, aciklama, aktif::int AS aktif, (studyo_kaynak IS NOT NULL) AS studyo,
  to_char(guncelleme AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS guncelleme`;
const OZLUK_SUTUN = `id, kisi_id, personel_id, ad, tur, to_char(tarih, 'YYYY-MM-DD') AS tarih, dosya_adi, boyut, aciklama,
  to_char(olusturma AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD"T"HH24:MI:SS') AS olusturma`;

async function sablonKaydi(q: Sorgulayici, id: number): Promise<{ id: number; firma_id: number | null; ad: string; tur: string; tur_kodu: string; surum: number; dosya_adi: string; aciklama: string | null; aktif: boolean }> {
  const r = (await q.query("SELECT id, firma_id, ad, tur, tur_kodu, surum, dosya_adi, aciklama, aktif FROM belge_sablonu WHERE id = $1", [id])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Şablon bulunamadı");
  return r;
}
/** Şablonu görmek için firma yetkisi (genel şablon herkese açık); yazmak için ayrıca parametre.yaz. */
async function sablonErisim(k: Kimlik, firmaId: number | null): Promise<void> {
  if (firmaId !== null) firmaKapisi(k, Number(firmaId));
}

async function personelKaydi(q: Sorgulayici, k: Kimlik, personelId: number): Promise<{ id: number; firma_id: number; kisi_id: number | null }> {
  const p = (await q.query<{ id: number; firma_id: number; kisi_id: number | null }>("SELECT id, firma_id, kisi_id FROM personel WHERE id = $1", [personelId])).rows[0];
  if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  firmaKapisi(k, Number(p.firma_id));
  return p;
}
/** Özlük belgesinin sahibi: personel kaydı (firma yetkisi) ya da kişi kartı (kişinin herhangi bir personel kaydının firması). */
async function ozlukErisim(q: Sorgulayici, k: Kimlik, b: { kisi_id: number | null; personel_id: number | null }): Promise<void> {
  if (k.tumFirmalar) return;
  const r = (await q.query<{ firma_id: number }>(
    "SELECT firma_id FROM personel WHERE id = $1 OR (kisi_id IS NOT NULL AND kisi_id = $2)", [b.personel_id ?? 0, b.kisi_id ?? 0])).rows;
  if (!r.length || !r.some((x) => firmaErisimi(k, Number(x.firma_id)))) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
}

async function geciciKlasor(): Promise<{ klasor: string; bitir: () => Promise<void> }> {
  const klasor = await mkdtemp(join(tmpdir(), "hrbelge-"));
  return { klasor, bitir: () => rm(klasor, { recursive: true, force: true }) };
}

async function alanlarOku(c: Ctx, icerik: Buffer): Promise<{ degiskenler: string[]; hata: string | null }> {
  const t = await geciciKlasor();
  try {
    const yol = join(t.klasor, "sablon.docx");
    await writeFile(yol, icerik);
    return await c.isci.cagir<{ degiskenler: string[]; hata: string | null }>("belge.alanlar", { sablon: yol }, 60_000);
  } finally { await t.bitir(); }
}

/* ------------------------------------------------------------------ belge verisi (şablona giden sözlük) */

type Satir = Record<string, string | number | boolean | null>;
type BelgeVerisi = Record<string, Record<string, string | number> | string>;

export async function belgeVerisi(
  q: Sorgulayici, personelId: number, ek: { izinId?: number | null; avansId?: number | null; icraId?: number | null; arabuluculukId?: number | null } = {},
  kim?: Kimlik,
): Promise<BelgeVerisi> {
  // kim verilirse korumalı alanlar (iletişim, doğum/aile, icra) ilgili alan izni yoksa belgeye girmez
  const izinli = (iz: string) => !kim || izinVar(kim, iz);
  const tek = async (sql: string, p: unknown[]): Promise<Satir | undefined> => (await q.query(sql, p)).rows[0] as Satir | undefined;
  const tum = async (sql: string, p: unknown[]): Promise<Satir[]> => (await q.query(sql, p)).rows as Satir[];
  const p = await tek(
    `SELECT p.*, to_char(p.dogum_tarihi,'YYYY-MM-DD') AS dogum_t, to_char(p.ise_giris,'YYYY-MM-DD') AS ise_giris_t, to_char(p.isten_cikis,'YYYY-MM-DD') AS isten_cikis_t
       FROM personel p WHERE p.id = $1`, [personelId]);
  if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  const f = (await tek("SELECT * FROM firma WHERE id = $1", [p.firma_id]))!;
  const s = (await tek("SELECT * FROM sube WHERE id = $1", [p.sube_id])) ?? {};
  const l = p.lokasyon_id ? await tek("SELECT * FROM lokasyon WHERE id = $1", [p.lokasyon_id]) : undefined;
  const m = (v: unknown) => (v == null ? "" : String(v));
  const ucret = D(Number(p.ucret_kurus ?? 0)).div(100);
  const veri: BelgeVerisi = {
    bugun: tarihTr(istanbulBugun()),
    belge: { kod: "", revizyon: "00", evrak_no: "" },
    firma: { unvan: m(f.unvan), adres: m(f.adres), vergi_dairesi: m(f.vergi_dairesi), vergi_no: m(f.vergi_no), telefon: m(f.telefon), eposta: m(f.eposta), alt_bilgi: "" },
    sube: { ad: m(s.ad), kod: m(s.kod), sicil: m(s.sgk_sicil_no), il: m(s.il), ilce: m(s.ilce) },
    lokasyon: { ad: m(l?.ad), kod: m(l?.kod), adres: m(l?.adres) },
    personel: {
      sicil: m(p.sicil_no), ad: m(p.ad), soyad: m(p.soyad), ad_soyad: `${m(p.ad)} ${m(p.soyad)}`, tc: m(p.tc_kimlik_no),
      sgk_sicil: m(p.sgk_sicil_no), dogum_tarihi: izinli("alan.dogum") ? tarihTr(p.dogum_t as string) : "", dogum_yeri: izinli("alan.dogum") ? m(p.dogum_yeri) : "",
      baba_adi: izinli("alan.dogum") ? m(p.baba_adi) : "", ana_adi: izinli("alan.dogum") ? m(p.ana_adi) : "",
      adres: izinli("alan.iletisim") ? m(p.adres) : "", telefon: izinli("alan.iletisim") ? m(p.telefon) : "", eposta: izinli("alan.iletisim") ? m(p.eposta) : "",
      gorev: m(p.gorev), departman: m(p.departman), meslek_kodu: m(p.meslek_kodu),
      ise_giris: tarihTr(p.ise_giris_t as string), isten_cikis: tarihTr(p.isten_cikis_t as string),
      ucret: tlMetin(ucret.toString()), ucret_yazi: tutarYazi(ucret.toString()),
      ucret_turu: p.tahakkuk_sekli === "BRÜT" ? "brüt" : "net", ucret_sekli: p.ucret_sekli === "GÜNLÜK" ? "günlük" : "aylık",
      iban: iban4(p.iban as string | null), banka: m(p.banka_adi), sozlesme_turu: m(p.sozlesme_turu).toLocaleLowerCase("tr-TR"),
    },
  };
  if (ek.izinId) {
    const i = await tek("SELECT *, to_char(baslangic,'YYYY-MM-DD') AS bas_t, to_char(bitis,'YYYY-MM-DD') AS bit_t, to_char(isbasi,'YYYY-MM-DD') AS isb_t FROM personel_izni WHERE id = $1 AND personel_id = $2", [ek.izinId, personelId]);
    if (!i) throw hata422("İzin kaydı bu personele ait değil");
    const tur = m(i.tur);
    const isbasi = tarihTr((i.isb_t as string | null) ?? (i.bit_t ? iseDonus(i.bit_t as string) : null));
    const [oy, oa] = m(i.odeme_donemi).split("-");
    veri.izin = {
      form_no: m(i.form_no),
      kullanim: i.kullanim === "ÖDEME" ? "Ödeme" : "İzin", isbasi, odeme_ayi: oa ? `${AYLAR[Number(oa) - 1] ?? ""} ${oy}` : "",
      tur: tur.charAt(0) + tur.slice(1).toLocaleLowerCase("tr-TR"), baslangic: tarihTr(i.bas_t as string), bitis: tarihTr(i.bit_t as string),
      gun: String(i.gun).replace(".", ","), ise_donus: isbasi, aciklama: m(i.aciklama),
    };
  }
  if (ek.avansId) {
    const a = await tek("SELECT *, to_char(tarih,'YYYY-MM-DD') AS tarih_t FROM avans WHERE id = $1 AND personel_id = $2", [ek.avansId, personelId]);
    if (!a) throw hata422("Avans kaydı bu personele ait değil");
    const tutar = D(Number(a.tutar_kurus)).div(100).toString();
    const [ky, ka] = m(a.kesinti_donemi).split("-");
    veri.avans = {
      tarih: tarihTr(a.tarih_t as string), tutar: tlMetin(tutar), tutar_yazi: tutarYazi(tutar),
      kesinti_ayi: `${AYLAR[Number(ka) - 1] ?? ""} ${ky}`, aciklama: m(a.aciklama),
    };
  }
  const c = await tek("SELECT *, to_char(cikis_tarihi,'YYYY-MM-DD') AS cikis_t FROM cikis_kaydi WHERE personel_id = $1", [personelId]);
  if (c) {
    const tl = (k: unknown) => D(Number(k ?? 0)).div(100);
    const toplam = tl(c.kidem_brut_kurus).minus(tl(c.kidem_damga_kurus)).plus(tl(c.ihbar_kurus)).plus(tl(c.izin_kurus));
    const kod = m(c.cikis_kodu);
    veri.cikis = {
      tarih: tarihTr(c.cikis_t as string), kod, neden: (CIKIS_KODLARI.find((x) => x.kod === kod)?.ad ?? kod).toLocaleLowerCase("tr-TR"),
      kidem: tlMetin(tl(c.kidem_brut_kurus).toString()), kidem_damga: tlMetin(tl(c.kidem_damga_kurus).toString()),
      ihbar: tlMetin(tl(c.ihbar_kurus).toString()), ihbar_gun: c.ihbar_hak ? Number(c.ihbar_gun ?? 0) : 0,
      izin_ucreti: tlMetin(tl(c.izin_kurus).toString()), izin_gun: m(c.izin_gun).replace(".", ","),
      toplam: tlMetin(toplam.toString()), toplam_yazi: tutarYazi(toplam.toString()),
    };
  }
  if (ek.icraId) {
    if (!izinli("alan.icra")) throw new HttpHatasi(403, "izin-yok", "İcra belgesi için icra bilgileri izni gerekir", { izin: "alan.icra" });
    const ic = await tek(
      `SELECT *, to_char(teblig_tarihi,'YYYY-MM-DD') AS teblig_t, to_char(cevap_son_tarihi,'YYYY-MM-DD') AS cevap_son_t, to_char(cevap_tarihi,'YYYY-MM-DD') AS cevap_t
         FROM icra_dosyasi WHERE id = $1 AND personel_id = $2`, [ek.icraId, personelId]);
    if (!ic) throw hata422("İcra dosyası bu personele ait değil");
    const kesilenKurus = Number((await tek(
      `SELECT COALESCE(SUM(tutar_kurus), 0)::bigint AS t FROM v_icra_kesinti WHERE dosya_id = $1`, [ek.icraId]))?.t ?? 0);
    const toplamTl = ic.toplam_borc_kurus == null ? null : D(Number(ic.toplam_borc_kurus)).div(100).toString();
    const kesilenTl = D(kesilenKurus).div(100).toString();
    const kalanTl = ic.toplam_borc_kurus == null ? null : D(Math.max(0, Number(ic.toplam_borc_kurus) - kesilenKurus)).div(100).toString();
    veri.icra = {
      tur: m(ic.tur), daire: m(ic.icra_dairesi), dosya_no: m(ic.dosya_no), alacakli: m(ic.alacakli), sira: Number(ic.sira ?? 1),
      toplam_borc: toplamTl ? tlMetin(toplamTl) : "", toplam_borc_yazi: toplamTl ? tutarYazi(toplamTl) : "",
      kesilen: tlMetin(kesilenTl), kalan: kalanTl ? tlMetin(kalanTl) : "", kalan_yazi: kalanTl ? tutarYazi(kalanTl) : "",
      teblig_tarihi: tarihTr(ic.teblig_t as string), cevap_son_tarihi: tarihTr(ic.cevap_son_t as string),
      cevap_tarihi: tarihTr(ic.cevap_t as string), iban: iban4(ic.icra_iban as string | null), aciklama: m(ic.aciklama),
    };
  }
  if (ek.arabuluculukId) {
    const ar = await tek(
      `SELECT *, to_char(basvuru_tarihi,'YYYY-MM-DD') AS bas_t, to_char(toplanti_tarihi,'YYYY-MM-DD') AS top_t, to_char(anlasma_tarihi,'YYYY-MM-DD') AS anl_t,
              to_char(odeme_vadesi,'YYYY-MM-DD') AS vade_t, to_char(odeme_tarihi,'YYYY-MM-DD') AS odeme_t
         FROM arabuluculuk WHERE id = $1 AND personel_id = $2`, [ek.arabuluculukId, personelId]);
    if (!ar) throw hata422("Arabuluculuk kaydı bu personele ait değil");
    const kalemler = await tum("SELECT yon, ad, tutar_kurus, aciklama FROM arabuluculuk_kalem WHERE arabuluculuk_id = $1 ORDER BY yon, sira, id", [ek.arabuluculukId]);
    const vadeler = await tum("SELECT to_char(vade_tarihi,'YYYY-MM-DD') AS vade_t, tutar_kurus, to_char(odeme_tarihi,'YYYY-MM-DD') AS odeme_t FROM arabuluculuk_vade WHERE arabuluculuk_id = $1 ORDER BY vade_tarihi, sira, id", [ek.arabuluculukId]);
    const payEtiket: Record<string, string> = { "İŞVEREN": "1/1 İşveren", ORTAK: "1/2 Ortak", PERSONEL: "1/1 Personel" };
    const tl = (k: unknown) => D(Number(k ?? 0)).div(100).toString();
    const tutarTl = ar.anlasma_tutar_kurus == null ? null : tl(ar.anlasma_tutar_kurus);
    const ucretTl = ar.arabulucu_ucret_kurus == null ? null : tl(ar.arabulucu_ucret_kurus);
    const hakedisTop = kalemler.filter((x) => x.yon === "HAKEDİŞ").reduce((t, x) => t + Number(x.tutar_kurus), 0);
    const kesintiTop = kalemler.filter((x) => x.yon === "KESİNTİ").reduce((t, x) => t + Number(x.tutar_kurus), 0);
    const kalemlerOzet = kalemler.map((x) => `${x.yon === "KESİNTİ" ? "Kesinti — " : ""}${x.ad}: ${tlMetin(tl(x.tutar_kurus))} TL${x.aciklama ? ` (${x.aciklama})` : ""}`).join(" | ");
    const vadelerOzet = vadeler.map((v) => `${tarihTr(v.vade_t as string)}: ${tlMetin(tl(v.tutar_kurus))} TL${v.odeme_t ? ` (Ödendi: ${tarihTr(v.odeme_t as string)})` : ""}`).join(" | ");
    veri.arabuluculuk = {
      basvuru_tarihi: tarihTr(ar.bas_t as string), arabulucu: m(ar.arabulucu), dosya_no: m(ar.buro_dosya_no),
      toplanti_tarihi: tarihTr(ar.top_t as string), durum: m(ar.durum),
      bordro_donemi: m(ar.bordro_donemi), ucret_payi: payEtiket[m(ar.arabulucu_ucret_payi)] ?? "",
      ucret: ucretTl ? tlMetin(ucretTl) : "",
      anlasma_tarihi: tarihTr(ar.anl_t as string),
      hakedis_toplam: kalemler.length ? tlMetin(tl(hakedisTop)) : "",
      kesinti_toplam: kalemler.length ? tlMetin(tl(kesintiTop)) : "",
      anlasma_tutar: tutarTl ? tlMetin(tutarTl) : "", anlasma_tutar_yazi: tutarTl ? tutarYazi(tutarTl) : "",
      kalemler_ozet: kalemlerOzet, vadeler_ozet: vadelerOzet,
      odeme_vadesi: tarihTr(ar.vade_t as string), odeme_tarihi: tarihTr(ar.odeme_t as string),
      aciklama: m(ar.aciklama),
    };
  }
  return veri;
}

/* ------------------------------------------------------------------ kanallar */

const belgeIstegi = z.object({
  sablonId: idT, personelIdler: z.array(idT).min(1).max(50),
  izinId: idT.nullish(), avansId: idT.nullish(), icraId: idT.nullish(), arabuluculukId: idT.nullish(),
  pdf: z.boolean(), ozluk: z.boolean(),
  evrakKayit: z.boolean().optional(),
  belgeId: idT.nullish(),
  muhatap: z.string().trim().max(160).optional(),
  birim: z.string().trim().max(160).optional(),
}).strict();

export const belgeKanallari = {
  /* ---- şablonlar ---- */
  async sablonListe(c: Ctx, a: unknown[]): Promise<SablonBilgisi[]> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT.nullable(), a[0] ?? null);
    if (firmaId !== null) firmaKapisi(k, firmaId);
    await belgeKanallari.varsayilanlariYukle(c);
    return (await c.db.query<SablonBilgisi>(
      `SELECT ${SABLON_SUTUN} FROM belge_sablonu WHERE firma_id IS NULL OR firma_id = $1 ORDER BY tur, ad`, [firmaId ?? -1])).rows;
  },

  /** İlk kullanımda örnek şablonları ekler (bir kez; kullanıcı silerse geri gelmez). Yalnız şablon yazma yetkisi olan kullanıcı tetikler. */
  async varsayilanlariYukle(c: Ctx): Promise<void> {
    const k = c.kimlik!;
    if (!izinVar(k, "parametre.yaz")) return;
    const talep = await c.db.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO NOTHING", [VARSAYILAN_AYARI, istanbulBugun()]);
    if (!talep.rowCount) return;
    const t = await geciciKlasor();
    try {
      const liste = await c.isci.cagir<Array<{ dosya: string; ad: string; tur: string; yol: string }>>("sablon.varsayilanlar", { klasor: t.klasor }, 120_000);
      await islem(c.db, async (q) => {
        for (const s of liste) {
          await q.query("INSERT INTO belge_sablonu (firma_id, ad, tur, dosya_adi, icerik, aciklama) VALUES (NULL,$1,$2,$3,$4,'Örnek şablon')", [s.ad, s.tur, s.dosya, await readFile(s.yol)]);
        }
      });
    } catch (e) {
      await c.db.query("DELETE FROM ayar WHERE anahtar = $1", [VARSAYILAN_AYARI]);   // sonraki listelemede yeniden denenir
      c.log("uyari", "örnek şablonlar yüklenemedi", { hata: (e as Error).message.slice(0, 200) });
    } finally { await t.bitir(); }
  },

  async sablonEkle(c: Ctx, a: unknown[]): Promise<number | null> {
    const k = c.kimlik!; yaz(k, "parametre.yaz");
    const [firmaId, yol] = dogrula(z.tuple([idT.nullable(), z.string()]), [a[0] ?? null, a[1]]);
    if (firmaId !== null) firmaKapisi(k, firmaId);
    const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "sablon");
    try {
      const icerik = await readFile(g.yol);
      const al = await alanlarOku(c, icerik);
      if (al.hata) throw hata422(`Şablonda yazım hatası: ${al.hata}`);
      const ad = adTemiz(g.dosyaAdi.replace(/\.docx$/i, ""));
      return await islem(c.db, async (q) => {
        const id = Number((await q.query<{ id: number }>(
          "INSERT INTO belge_sablonu (firma_id, ad, tur, dosya_adi, icerik) VALUES ($1,$2,'DİĞER',$3,$4) RETURNING id", [firmaId, ad, g.dosyaAdi, icerik])).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: id, islem: "EKLE", yeni: { firma_id: firmaId, ad, tur: "DİĞER", dosya_adi: g.dosyaAdi, boyut: icerik.length }, ip: c.ip });
        return id;
      });
    } finally { await g.bitir(); }
  },

  async sablonGuncelle(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!; yaz(k, "parametre.yaz");
    const [id, d] = dogrula(z.tuple([idT, z.object({
      ad: z.string().trim().min(1).max(200).optional(), tur: z.enum(BELGE_TURLERI).optional(), aciklama: z.string().max(1000).nullish(), aktif: z.number().int().min(0).max(1).optional(),
    }).strict()]), a);
    const eski = await sablonKaydi(c.db, id);
    await sablonErisim(k, eski.firma_id);
    const alanlar: Array<[string, unknown]> = [["ad", d.ad], ["tur", d.tur], ["aciklama", d.aciklama], ["aktif", d.aktif === undefined ? undefined : d.aktif === 1]];
    const set = alanlar.filter(([, v]) => v !== undefined);
    if (!set.length) return;
    await islem(c.db, async (q) => {
      await q.query(`UPDATE belge_sablonu SET ${set.map(([n], i) => `${n} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
      const yeni = await sablonKaydi(q, id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip: c.ip });
    });
  },

  async sablonDosyaDegistir(c: Ctx, a: unknown[]): Promise<boolean> {
    const k = c.kimlik!; yaz(k, "parametre.yaz");
    const [id, yol] = dogrula(z.tuple([idT, z.string()]), a);
    const eski = await sablonKaydi(c.db, id);
    await sablonErisim(k, eski.firma_id);
    const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "sablon");
    try {
      const icerik = await readFile(g.yol);
      const al = await alanlarOku(c, icerik);
      if (al.hata) throw hata422(`Şablonda yazım hatası: ${al.hata}`);
      await islem(c.db, async (q) => {
        await q.query("UPDATE belge_sablonu SET dosya_adi = $2, icerik = $3, studyo_kaynak = NULL, guncelleme = now() WHERE id = $1", [id, g.dosyaAdi, icerik]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: id, islem: "GÜNCELLE", eski, yeni: { ...eski, dosya_adi: g.dosyaAdi, boyut: icerik.length }, ip: c.ip });
      });
      return true;
    } finally { await g.bitir(); }
  },

  async sablonSil(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!; yaz(k, "parametre.yaz");
    const id = dogrula(idT, a[0]);
    const eski = await sablonKaydi(c.db, id);
    await sablonErisim(k, eski.firma_id);
    await islem(c.db, async (q) => {
      await q.query("DELETE FROM belge_sablonu WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: id, islem: "SİL", eski, ip: c.ip });
    });
  },

  async sablonAlanlar(c: Ctx, a: unknown[]): Promise<{ degiskenler: string[]; hata: string | null }> {
    const k = c.kimlik!;
    const id = dogrula(idT, a[0]);
    const s = await sablonKaydi(c.db, id);
    await sablonErisim(k, s.firma_id);
    const icerik = (await c.db.query<{ icerik: Buffer }>("SELECT icerik FROM belge_sablonu WHERE id = $1", [id])).rows[0]!.icerik;
    return alanlarOku(c, icerik);
  },

  belgeAlanlar: () => BELGE_ALANLARI,

  /* ---- belge üretme ---- */
  /** Şablonu seçilen personeller için doldurur. Tek dosya ise onu, birden çoksa .zip döndürür (base64). */
  async belgeUret(c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string; dosyalar: string[]; hatalar: string[] }> {
    const k = c.kimlik!;
    for (const iz of ["personel.oku", "alan.tc", "alan.ucret", "alan.iban"]) yaz(k, iz);
    const istek = dogrula(belgeIstegi, a[0]);
    if (istek.ozluk || istek.evrakKayit) yaz(k, "personel.yaz");
    const sablon = await sablonKaydi(c.db, istek.sablonId);
    await sablonErisim(k, sablon.firma_id);
    if (!sablon.aktif) throw hata422("Şablon pasif");
    let belgeKayitBilgi: { id: number; firmaId: number | null; kod: string; ad: string } | null = null;
    if (istek.belgeId) {
      const b = (await c.db.query<{ id: number; firma_id: number | null; kod: string; ad: string }>(
        "SELECT id, firma_id, kod, ad FROM studyo_belge WHERE id = $1",
        [istek.belgeId],
      )).rows[0];
      if (!b) throw new HttpHatasi(404, "bulunamadi", "Envanter belgesi bulunamadı");
      if (b.firma_id !== null) firmaKapisi(k, Number(b.firma_id));
      belgeKayitBilgi = { id: Number(b.id), firmaId: b.firma_id === null ? null : Number(b.firma_id), kod: b.kod, ad: b.ad };
    }
    const ekIstegi = istek.personelIdler.length === 1;
    const kisiler = new Map<number, { ad: string; firma: number }>();
    for (const id of istek.personelIdler) {
      const p = await personelKaydi(c.db, k, id);
      if (sablon.firma_id !== null && Number(sablon.firma_id) !== Number(p.firma_id)) throw hata422("Şablon başka bir firmaya ait");
      if (belgeKayitBilgi && belgeKayitBilgi.firmaId !== null && belgeKayitBilgi.firmaId !== Number(p.firma_id)) {
        throw hata422("Envanter belgesi başka bir firmaya ait");
      }
      const ad = (await c.db.query<{ ad: string; soyad: string }>("SELECT ad, soyad FROM personel WHERE id = $1", [id])).rows[0]!;
      kisiler.set(id, { ad: `${ad.ad} ${ad.soyad}`, firma: Number(p.firma_id) });
    }
    const t = await geciciKlasor();
    const dosyalar: string[] = [];
    const yollar: string[] = [];
    const hatalar: string[] = [];
    const olusanEvrakIdler: number[] = [];
    const evraklariGeriAl = async (idler: number[]) => {
      if (!idler.length) return;
      await islem(c.db, async (q) => {
        for (const eid of idler) {
          const sil = (await q.query<{ evrak_no: string }>("DELETE FROM evrak_kayit WHERE id = $1 RETURNING evrak_no", [eid])).rows[0];
          if (sil) {
            await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "evrak_kayit", kayitId: eid, islem: "SİL", olay: "EVRAK_IPTAL", eski: { evrakNo: sil.evrak_no }, ip: c.ip });
          }
        }
      });
    };
    try {
      const icerik = (await c.db.query<{ icerik: Buffer }>("SELECT icerik FROM belge_sablonu WHERE id = $1", [istek.sablonId])).rows[0]!.icerik;
      if (istek.evrakKayit) {
        const kontrol = await alanlarOku(c, icerik);
        if (kontrol.hata) throw hata422(`Şablonda yazım hatası: ${kontrol.hata}`);
      }
      const sablonYolu = join(t.klasor, "sablon.docx");
      await writeFile(sablonYolu, icerik);
      let n = 0;
      for (const id of istek.personelIdler) {
        const kim = kisiler.get(id)!.ad;
        let buKisiEvrakId: number | null = null;
        try {
          const veri = await belgeVerisi(c.db, id, {
            izinId: ekIstegi ? istek.izinId : null, avansId: ekIstegi ? istek.avansId : null,
            icraId: ekIstegi ? istek.icraId : null, arabuluculukId: ekIstegi ? istek.arabuluculukId : null,
          }, k);
          const fid = kisiler.get(id)!.firma;
          const belgeKod = belgeKayitBilgi?.kod ?? `İK-${sablon.tur_kodu || "FRM"}-${String(sablon.id).padStart(5, "0")}`;
          let evrakNo = "";
          if (istek.evrakKayit) {
            const ev = await islem(c.db, (q) => evrakNumarasiVer(q, k, c.ip, {
              firmaId: fid,
              belgeId: belgeKayitBilgi?.id ?? null,
              sablonId: sablon.id,
              personelId: id,
              belgeKodu: belgeKod,
              baslik: belgeKayitBilgi?.ad ?? `${sablon.ad} — ${kim}`,
              muhatap: istek.muhatap || kim,
              birim: istek.birim ?? "",
            }));
            evrakNo = ev.evrakNo;
            buKisiEvrakId = ev.id;
            olusanEvrakIdler.push(ev.id);
          }
          veri.belge = {
            kod: belgeKod,
            revizyon: `Rev ${String(Math.max(0, Number(sablon.surum ?? 1) - 1)).padStart(2, "0")}`,
            evrak_no: evrakNo,
          };
          const firmaV = veri.firma as Record<string, string | number>;
          const marka = await markaYukle(c.db, fid);
          firmaV.alt_bilgi = marka.altBilgi ?? "";
          firmaV.logo_yolu = "";
          if (marka.logo && marka.logoTuru) {
            const lp = join(t.klasor, `logo-${fid}.${marka.logoTuru === "png" ? "png" : "jpg"}`);
            await writeFile(lp, marka.logo);
            firmaV.logo_yolu = lp;
          }
          const cikti = join(t.klasor, `b${++n}.docx`);
          let s: { docx: string; pdf: string | null };
          try {
            s = await c.isci.cagir<{ docx: string; pdf: string | null }>("belge.doldur", { sablon: sablonYolu, veri, cikti, pdf: istek.pdf }, 180_000);
          } catch (e) {
            if (!istek.pdf) throw e;
            // PDF'e çevirici (Word / LibreOffice) sunucuda yoksa ya da çökerse belge yine de Word olarak verilir
            s = await c.isci.cagir<{ docx: string; pdf: string | null }>("belge.doldur", { sablon: sablonYolu, veri, cikti, pdf: false }, 180_000);
            hatalar.push(`${kim}: PDF'e çevrilemedi, Word (.docx) olarak verildi`);
          }
          const yol = s.pdf ?? s.docx;
          const ad = `${adTemiz(`${sablon.ad} - ${kim}`)}${yol.endsWith(".pdf") ? ".pdf" : ".docx"}`;
          dosyalar.push(ad); yollar.push(yol);
          if (istek.ozluk) {
            const bayt = await readFile(yol);
            await belgeKanallari.ozlukYaz(c, id, { ad: sablon.ad, tur: "ÜRETİLEN BELGE", tarih: istanbulBugun(), dosyaAdi: ad, icerik: bayt });
          }
        } catch (e) {
          if (buKisiEvrakId !== null) {
            await evraklariGeriAl([buKisiEvrakId]);
            const idx = olusanEvrakIdler.indexOf(buKisiEvrakId);
            if (idx >= 0) olusanEvrakIdler.splice(idx, 1);
          }
          hatalar.push(`${kim}: ${e instanceof Error ? e.message.replace(/^\w+Error: /, "") : String(e)}`);
        }
      }
      if (!yollar.length) {
        await evraklariGeriAl(olusanEvrakIdler);
        throw hata422(hatalar.join(" | ") || "Belge üretilemedi");
      }
      let ad: string, mime: string, yol: string;
      if (yollar.length === 1) {
        ad = dosyalar[0]!; yol = yollar[0]!;
        mime = ad.endsWith(".pdf") ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      } else {
        ad = `${adTemiz(sablon.ad)} - ${yollar.length} belge.zip`; mime = "application/zip";
        yol = join(t.klasor, "toplu.zip");
        await c.isci.cagir("belge.zip", { yollar, adlar: dosyalar, cikti: yol }, 120_000);
      }
      const bayt = await readFile(yol);
      if (bayt.length > TOPLU_AZAMI) {
        await evraklariGeriAl(olusanEvrakIdler);
        throw hata422("Üretilen belgeler çok büyük; daha az personel seçin");
      }
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: istek.sablonId, olay: "BELGE_URETILDI", yeni: { adet: yollar.length, hata: hatalar.length, pdf: istek.pdf, ozluk: istek.ozluk }, ip: c.ip });
      return { dosyaAdi: basename(ad), mime, veri: bayt.toString("base64"), dosyalar, hatalar };
    } finally { await t.bitir(); }
  },

  /* ---- özlük dosyası ---- */
  async ozlukListe(c: Ctx, a: unknown[]): Promise<OzlukBelgesi[]> {
    const k = c.kimlik!;
    const personelId = dogrula(idT, a[0]);
    const p = await personelKaydi(c.db, k, personelId);
    return (await c.db.query<OzlukBelgesi>(
      `SELECT ${OZLUK_SUTUN} FROM personel_belgesi WHERE personel_id = $1 OR ($2::bigint IS NOT NULL AND kisi_id = $2) ORDER BY tarih DESC, id DESC`,
      [personelId, p.kisi_id])).rows;
  },
  /** Çalışanların zorunlu özlük belgelerinden eksik olanlar. İçerik okunmaz, yalnız belge türü sayılır. */
  async ozlukTakip(c: Ctx, a: unknown[]): Promise<OzlukTakibi> {
    const k = c.kimlik!;
    const firmaId = dogrula(idT, a[0]);
    firmaKapisi(k, firmaId);
    const ayar = (await c.db.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [ZORUNLU_AYARI])).rows[0];
    const zorunlu = ayar ? JSON.parse(ayar.deger) as string[] : [...ZORUNLU_VARSAYILAN];
    const satirlar = (await c.db.query<Omit<OzlukTakipSatiri, "eksik">>(
      `WITH calisan AS (SELECT * FROM personel WHERE firma_id = $1 AND (isten_cikis IS NULL OR isten_cikis >= $2::date)),
       belge AS (
         SELECT p.id AS pid, b.tur FROM calisan p JOIN personel_belgesi b ON b.personel_id = p.id
         UNION ALL
         SELECT p.id, b.tur FROM calisan p JOIN personel_belgesi b ON b.kisi_id = p.kisi_id AND b.personel_id IS DISTINCT FROM p.id
          WHERE b.personel_id IS NULL OR NOT (b.tur = ANY($3))),
       sayi AS (SELECT pid, jsonb_object_agg(tur, n) AS turler FROM (SELECT pid, tur, count(*)::int AS n FROM belge GROUP BY pid, tur) x GROUP BY pid)
       SELECT p.id::int AS "personelId", p.sicil_no AS sicil, p.ad || ' ' || p.soyad AS ad, s.ad AS "subeAd", l.ad AS lokasyon, p.gorev, to_char(p.ise_giris, 'YYYY-MM-DD') AS "iseGiris", COALESCE(y.turler, '{}') AS turler
         FROM calisan p LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN sayi y ON y.pid = p.id
        ORDER BY p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", p.id`, [firmaId, istanbulBugun(), DONEME_BAGLI])).rows;
    return { zorunlu, satirlar: satirlar.map((s) => ({ ...s, eksik: zorunlu.filter((t) => !s.turler[t]) })) };
  },
  async ozlukZorunluKaydet(c: Ctx, a: unknown[]): Promise<void> {
    const turler = OZLUK_TURLERI.filter((t) => dogrula(z.array(z.enum(OZLUK_TURLERI)), a[0]).includes(t));
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1 FOR UPDATE", [ZORUNLU_AYARI])).rows[0];
      await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [ZORUNLU_AYARI, JSON.stringify(turler)]);
      await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ayar", kayitId: 0, islem: eski ? "GÜNCELLE" : "EKLE", eski: { anahtar: ZORUNLU_AYARI, turler: eski ? JSON.parse(eski.deger) : ZORUNLU_VARSAYILAN }, yeni: { anahtar: ZORUNLU_AYARI, turler }, ip: c.ip });
    });
  },
  async kisiOzlukListe(c: Ctx, a: unknown[]): Promise<OzlukBelgesi[]> {
    const k = c.kimlik!;
    const kisiId = dogrula(idT, a[0]);
    await ozlukErisim(c.db, k, { kisi_id: kisiId, personel_id: null });
    return (await c.db.query<OzlukBelgesi>(`SELECT ${OZLUK_SUTUN} FROM personel_belgesi WHERE kisi_id = $1 ORDER BY tarih DESC, id DESC`, [kisiId])).rows;
  },

  /** İçeriği + üst bilgiyi yazar; denetim izine yalnız üst bilgi (içerik değil). */
  async ozlukYaz(c: Ctx, personelId: number | null, d: { kisiId?: number | null; ad: string; tur: string; tarih: string; dosyaAdi: string; icerik: Buffer; aciklama?: string | null }): Promise<number> {
    const k = c.kimlik!;
    if (d.icerik.length > OZLUK_AZAMI) throw hata422(`${d.dosyaAdi}: dosya 25 MB'tan büyük`);
    let kisiId = d.kisiId ?? null;
    if (personelId !== null) kisiId = (await personelKaydi(c.db, k, personelId)).kisi_id;
    return islem(c.db, async (q) => {
      const id = Number((await q.query<{ id: number }>(
        `INSERT INTO personel_belgesi (kisi_id, personel_id, ad, tur, tarih, dosya_adi, icerik, boyut, aciklama) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9) RETURNING id`,
        [kisiId, personelId, d.ad.trim() || d.dosyaAdi, d.tur, d.tarih, d.dosyaAdi, d.icerik, d.icerik.length, d.aciklama ?? null])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel_belgesi", kayitId: id, islem: "EKLE", yeni: { kisi_id: kisiId, personel_id: personelId, ad: d.ad, tur: d.tur, tarih: d.tarih, dosya_adi: d.dosyaAdi, boyut: d.icerik.length }, ip: c.ip });
      return id;
    });
  },

  async ozlukEkle(c: Ctx, a: unknown[], kisiModu: boolean): Promise<number> {
    const k = c.kimlik!; yaz(k, "personel.yaz");
    const [hedef, tur, tarih, yollar] = dogrula(z.tuple([idT, z.enum(OZLUK_TURLERI), TARIH, z.array(z.string()).min(1).max(20)]), a);
    if (kisiModu) await ozlukErisim(c.db, k, { kisi_id: hedef, personel_id: null });
    else await personelKaydi(c.db, k, hedef);
    let n = 0;
    for (const yol of yollar) {
      const g = await geciciDosya(c.db, k, yuklemeKimligi(yol), "belge");
      try {
        const icerik = await readFile(g.yol);
        const ad = g.dosyaAdi.replace(/\.[A-Za-z0-9]{1,5}$/, "");
        await belgeKanallari.ozlukYaz(c, kisiModu ? null : hedef, { kisiId: kisiModu ? hedef : undefined, ad, tur, tarih, dosyaAdi: g.dosyaAdi, icerik });
        n++;
      } finally { await g.bitir(); }
    }
    return n;
  },

  async ozlukGuncelle(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!; yaz(k, "personel.yaz");
    const [id, d] = dogrula(z.tuple([idT, z.object({ ad: z.string().trim().min(1).max(200).optional(), tur: z.enum(OZLUK_TURLERI).optional(), tarih: TARIH.optional(), aciklama: z.string().max(1000).nullish() }).strict()]), a);
    const eski = (await c.db.query("SELECT id, kisi_id, personel_id, ad, tur, to_char(tarih,'YYYY-MM-DD') AS tarih, aciklama FROM personel_belgesi WHERE id = $1", [id])).rows[0];
    if (!eski) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
    await ozlukErisim(c.db, k, eski);
    const set = Object.entries({ ad: d.ad, tur: d.tur, tarih: d.tarih, aciklama: d.aciklama }).filter(([, v]) => v !== undefined);
    if (!set.length) return;
    await islem(c.db, async (q) => {
      await q.query(`UPDATE personel_belgesi SET ${set.map(([n], i) => `${n} = $${i + 2}${n === "tarih" ? "::date" : ""}`).join(", ")} WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
      const yeni = (await q.query("SELECT id, kisi_id, personel_id, ad, tur, to_char(tarih,'YYYY-MM-DD') AS tarih, aciklama FROM personel_belgesi WHERE id = $1", [id])).rows[0];
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel_belgesi", kayitId: id, islem: "GÜNCELLE", eski, yeni, ip: c.ip });
    });
  },

  async ozlukSil(c: Ctx, a: unknown[]): Promise<void> {
    const k = c.kimlik!; yaz(k, "personel.yaz");
    const id = dogrula(idT, a[0]);
    const eski = (await c.db.query("SELECT id, kisi_id, personel_id, ad, tur, to_char(tarih,'YYYY-MM-DD') AS tarih, dosya_adi, boyut FROM personel_belgesi WHERE id = $1", [id])).rows[0];
    if (!eski) return;
    await ozlukErisim(c.db, k, eski);
    await islem(c.db, async (q) => {
      await q.query("DELETE FROM personel_belgesi WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel_belgesi", kayitId: id, islem: "SİL", eski, ip: c.ip });
    });
  },
};

/* ------------------------------------------------------------------ indirme uçları */

function indir(c: Ctx, d: { icerik: Buffer; dosya_adi: string }): void {
  const uzanti = (/\.([A-Za-z0-9]{1,5})$/.exec(d.dosya_adi)?.[1] ?? "").toLowerCase();
  const mime: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  c.yanit.writeHead(200, {
    "content-type": mime[uzanti] ?? "application/octet-stream", "content-length": d.icerik.length, "x-content-type-options": "nosniff",
    "content-disposition": `attachment; filename="belge"; filename*=UTF-8''${encodeURIComponent(d.dosya_adi)}`,
  });
  c.yanit.end(d.icerik);
}
const kimlik = (c: Ctx) => { const id = Number(c.params.id); if (!Number.isSafeInteger(id) || id <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik"); return id; };

export const belgeRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/belge/sablon/:id",
    async yurut(c) {
      const k = c.kimlik!; yaz(k, "personel.oku");
      const id = kimlik(c);
      const s = await sablonKaydi(c.db, id);
      await sablonErisim(k, s.firma_id);
      const d = (await c.db.query<{ icerik: Buffer; dosya_adi: string }>("SELECT icerik, dosya_adi FROM belge_sablonu WHERE id = $1", [id])).rows[0]!;
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "belge_sablonu", kayitId: id, olay: "SABLON_INDIRILDI", ip: c.ip });
      indir(c, d);
    },
  },
  {
    yontem: "GET", desen: "/api/belge/ozluk/:id",
    async yurut(c) {
      const k = c.kimlik!; yaz(k, "personel.oku");
      const id = kimlik(c);
      const d = (await c.db.query<{ icerik: Buffer; dosya_adi: string; kisi_id: number | null; personel_id: number | null }>("SELECT icerik, dosya_adi, kisi_id, personel_id FROM personel_belgesi WHERE id = $1", [id])).rows[0];
      if (!d) throw new HttpHatasi(404, "bulunamadi", "Belge bulunamadı");
      await ozlukErisim(c.db, k, d);
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "personel_belgesi", kayitId: id, olay: "OZLUK_INDIRILDI", ip: c.ip });
      indir(c, d);
    },
  },
];

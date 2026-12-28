/**
 * İcra/haciz kesinti geçmişi, kapama yazıları ve haciz Excel'inden aktarım.
 *
 *  icra:gecmis(personelId)            kişinin bütün dosyaları sırayla; her dosyada ay ay kesintiler (bordro + elle + Excel) ve kapama yazıları
 *  icra:kesintiKaydet / kesintiSil    bordro dışı (elle) aylık kesinti; kalan borçtan düşer (bkz. v_icra_kesinti, göç 0073)
 *  icra:kapamaYukle / kapamaSil       kapama yazısı dosyası (PDF/resim/Word); indirme `GET /api/icra/kapama/:id`
 *  icra:gecmisExcelOnizle / Uygula    haciz takip Excel'i (açık + biten sayfalar); önizleme hiçbir şey yazmaz
 *
 * Bordroya ve net ödemeye dokunmaz: yalnız kalan borç hesabını ve Hukuki Takip görünümünü besler.
 * Kişisel veri (ad, sicil, tutar) yalnız yanıtta kullanıcıya döner; denetim izine ve hata iletilerine yazılmaz.
 */
import { createHash } from "node:crypto";
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { dosyaNoAnahtari, gecmisCozumle, type GecmisDosya, type HamSayfa } from "@bordro/db/icra-gecmis-saf";
import { sade } from "@bordro/db/ice-alanlar";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import { geciciDosya, yuklemeGetir } from "../rotalar/yukleme.js";
import type { Ctx, Rota } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";
import { icraDosyasiKontrol } from "./izin-avans.js";

const DONEM = /^\d{4}-(0[1-9]|1[0-2])$/;
const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const idT = z.number().int().positive();
function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
}
const buAy = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
const kapi = (k: Kimlik, firmaId: number) => { if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId }); };

async function personelFirmasi(db: Havuz | Istemci, personelId: number): Promise<number> {
  const r = (await db.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  return Number(r.firma_id);
}
async function dosyaBaglami(db: Havuz | Istemci, dosyaId: number): Promise<{ personelId: number; firmaId: number }> {
  const r = (await db.query<{ personel_id: number; firma_id: number }>(
    "SELECT d.personel_id, p.firma_id FROM icra_dosyasi d JOIN personel p ON p.id = d.personel_id WHERE d.id = $1", [dosyaId])).rows[0];
  if (!r) throw new HttpHatasi(404, "bulunamadi", "İcra dosyası bulunamadı");
  return { personelId: Number(r.personel_id), firmaId: Number(r.firma_id) };
}

/* ---------------------------------------------------------------- geçmiş (okuma) */

export interface IcraGecmisKesinti { id: number | null; donem: string; tutarKurus: number; kaynak: "BORDRO" | "ELLE" | "EXCEL"; aciklama: string | null }
export interface IcraKapamaYazisi { id: number; dosyaAdi: string; boyut: number; yaziTarihi: string | null; aciklama: string | null; olusturma: string }
export interface IcraGecmisDosya {
  id: number; sira: number; tur: "HACİZ" | "NAFAKA"; icraDairesi: string | null; dosyaNo: string | null; alacakli: string | null;
  toplamBorcKurus: number | null; kesilenKurus: number; kalanKurus: number | null; durum: "AÇIK" | "CEVAPLANDI" | "KAPANDI"; aktif: boolean;
  baslangic: string; bitis: string | null; kesintiler: IcraGecmisKesinti[]; yazilar: IcraKapamaYazisi[];
}

async function gecmis(db: Havuz, personelId: number): Promise<IcraGecmisDosya[]> {
  const dosyalar = (await db.query(
    `SELECT id, sira, tur, icra_dairesi, dosya_no, alacakli, toplam_borc_kurus, durum, aktif, baslangic, bitis FROM icra_dosyasi WHERE personel_id = $1 ORDER BY sira, id`, [personelId])).rows;
  if (!dosyalar.length) return [];
  const idler = dosyalar.map((d) => Number(d.id));
  const kes = (await db.query(
    `SELECT v.dosya_id, v.donem, v.tutar_kurus, v.kaynak, k.id AS kid, k.aciklama
       FROM v_icra_kesinti v LEFT JOIN icra_kesinti k ON k.dosya_id = v.dosya_id AND k.donem = v.donem AND v.kaynak <> 'BORDRO'
      WHERE v.dosya_id = ANY($1) ORDER BY v.donem`, [idler])).rows;
  const yaz = (await db.query(
    `SELECT id, dosya_id, dosya_adi, boyut, to_char(yazi_tarihi,'YYYY-MM-DD') AS yazi_tarihi, aciklama, olusturma FROM icra_kapama_yazisi WHERE dosya_id = ANY($1) ORDER BY id`, [idler])).rows;
  return dosyalar.map((d) => {
    const kesintiler: IcraGecmisKesinti[] = kes.filter((x) => Number(x.dosya_id) === Number(d.id))
      .map((x) => ({ id: x.kid == null ? null : Number(x.kid), donem: x.donem, tutarKurus: Number(x.tutar_kurus), kaynak: x.kaynak, aciklama: x.aciklama ?? null }));
    const kesilen = kesintiler.reduce((t, x) => t + x.tutarKurus, 0);
    const toplam = d.toplam_borc_kurus == null ? null : Number(d.toplam_borc_kurus);
    return {
      id: Number(d.id), sira: Number(d.sira), tur: d.tur, icraDairesi: d.icra_dairesi, dosyaNo: d.dosya_no, alacakli: d.alacakli, toplamBorcKurus: toplam,
      kesilenKurus: kesilen, kalanKurus: toplam == null ? null : Math.max(0, toplam - kesilen), durum: d.durum, aktif: !!d.aktif, baslangic: d.baslangic, bitis: d.bitis,
      kesintiler,
      yazilar: yaz.filter((y) => Number(y.dosya_id) === Number(d.id)).map((y) => ({ id: Number(y.id), dosyaAdi: y.dosya_adi, boyut: Number(y.boyut), yaziTarihi: y.yazi_tarihi, aciklama: y.aciklama, olusturma: new Date(y.olusturma).toISOString() })),
    };
  });
}

/* ---------------------------------------------------------------- Excel aktarımı */

export interface IcraGecmisSatir {
  anahtar: string; sayfa: string; satir: number; durum: "YENI" | "GUNCELLE" | "AYNI" | "HATA";
  kisi: string; eslesme: "SICIL" | "AD" | null; dosyaNo: string | null; tur: "HACİZ" | "NAFAKA"; kapali: boolean;
  sira: number | null; toplamBorcKurus: number | null; kesintiAdet: number; kesintiToplamKurus: number; ilkDonem: string | null; sonDonem: string | null;
  mesaj: string; uyarilar: string[];
}
export interface IcraGecmisSonuc {
  dosya: string; uygulandi: boolean;
  ozet: { yeni: number; guncellenen: number; ayni: number; hata: number; kesinti: number };
  satirlar: IcraGecmisSatir[]; genel: string[];
}
const secimT = z.object({
  /** sayfa adı → açık/kapalı. Verilmezse adına bakılır ("BİTEN" geçen sayfa kapalı, "ANA" geçen açık). */
  sayfalar: z.record(z.string().max(100), z.enum(["ACIK", "KAPALI"])).optional(),
  /** Açık sayfalardan gelen yeni dosyalar bordroda otomatik kesilsin mi (varsayılan hayır). */
  aktifYap: z.boolean().default(false),
  /** Yılsız ay sütunlarının yılı. */
  yilsizYil: z.number().int().min(2000).max(2100).default(2016),
  /** Uygulanacak satır anahtarları (boşsa hatasız bütün satırlar). */
  secilen: z.array(z.string().max(160)).max(5000).optional(),
});
type Secim = z.infer<typeof secimT>;

interface KisiAday { id: number; firmaId: number; ad: string; sicil: string | null; cikis: string | null }
const jeton = (s: string) => sade(s).split(" ").filter(Boolean).sort().join(" ");

function sayfaTuru(ad: string, secim: Secim): "ACIK" | "KAPALI" | null {
  const e = secim.sayfalar?.[ad];
  if (e) return e;
  if (secim.sayfalar) return null;
  const s = sade(ad);
  if (/^haciz ana liste$/.test(s)) return "ACIK";
  if (/^\d{8} biten$/.test(s)) return "KAPALI";
  return null;
}

async function excelOku(c: Ctx, yol: string, secim: Secim): Promise<{ dosya: string; sayfalar: Array<{ ad: string; tur: "ACIK" | "KAPALI"; ham: HamSayfa }>; atlanan: string[] }> {
  const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "icraGecmis");
  try {
    const ilk = await c.isci.cagir<{ sayfalar: string[]; sayfa: string; basliklar: Array<string | null>; satirlar: HamSayfa["satirlar"] }>("excel.oku", { yol: g.yol, sayfa: null, baslik_satiri: 1 }, 300_000);
    const sonuc: Array<{ ad: string; tur: "ACIK" | "KAPALI"; ham: HamSayfa }> = [];
    const atlanan: string[] = [];
    for (const ad of ilk.sayfalar) {
      const tur = sayfaTuru(ad, secim);
      if (!tur) { atlanan.push(ad); continue; }
      const o = ad === ilk.sayfa ? ilk : await c.isci.cagir<typeof ilk>("excel.oku", { yol: g.yol, sayfa: ad, baslik_satiri: 1 }, 300_000);
      sonuc.push({ ad, tur, ham: { basliklar: o.basliklar, satirlar: o.satirlar } });
    }
    return { dosya: g.dosyaAdi, sayfalar: sonuc, atlanan };
  } finally { await g.bitir(); }
}

interface Birlesik {
  anahtar: string; d: GecmisDosya; kapali: boolean; kisi: KisiAday | null; eslesme: "SICIL" | "AD" | null; mesajlar: string[]; hata: string | null;
  kesintiler: Map<string, number>; mevcutId: number | null; sira: number | null; durum: IcraGecmisSatir["durum"]; atlananDonem: string[]; birlesenSatirlar?: string[];
}

async function planla(db: Havuz | Istemci, k: Kimlik, sayfalar: Array<{ ad: string; tur: "ACIK" | "KAPALI"; ham: HamSayfa }>, secim: Secim): Promise<{ plan: Birlesik[]; genel: string[] }> {
  const genel: string[] = [];
  const suzgec = firmaSuzgeci(k);
  const adaylar = (await db.query<{ id: number; firma_id: number; ad: string; soyad: string; sicil_no: string | null; isten_cikis: string | null }>(
    `SELECT id, firma_id, ad, soyad, sicil_no, to_char(isten_cikis,'YYYY-MM-DD') AS isten_cikis FROM personel WHERE ($1::bigint[] IS NULL OR firma_id = ANY($1))`, [suzgec])).rows
    .map((p): KisiAday => ({ id: Number(p.id), firmaId: Number(p.firma_id), ad: `${p.ad} ${p.soyad}`, sicil: p.sicil_no, cikis: p.isten_cikis }));
  const sicilIndeks = new Map<string, KisiAday[]>(), adIndeks = new Map<string, KisiAday[]>();
  for (const p of adaylar) {
    if (p.sicil) sicilIndeks.set(String(Number(p.sicil) || p.sicil), [...(sicilIndeks.get(String(Number(p.sicil) || p.sicil)) ?? []), p]);
    adIndeks.set(jeton(p.ad), [...(adIndeks.get(jeton(p.ad)) ?? []), p]);
  }
  const plan: Birlesik[] = [];
  const kayit = new Map<string, Birlesik>();
  for (const s of sayfalar) {
    const c = gecmisCozumle(s.ad, s.ham, secim.yilsizYil);
    for (const g of c.genel) genel.push(`${s.ad}: ${g}`);
    for (const d of c.dosyalar) {
      const b: Birlesik = { anahtar: `${s.ad}|${d.satir}`, d, kapali: s.tur === "KAPALI", kisi: null, eslesme: null, mesajlar: [...d.uyarilar], hata: d.hata, kesintiler: new Map(), mevcutId: null, sira: null, durum: "YENI", atlananDonem: [] };
      if (!b.hata) {
        // kişi eşleştirme: önce sicil (tek kişi + ad uyumu), sonra ad soyad
        const sicilAday = d.sicil ? (sicilIndeks.get(String(Number(d.sicil) || d.sicil)) ?? []) : [];
        const adAday = adIndeks.get(jeton(d.ad)) ?? [];
        if (sicilAday.length === 1 && (adAday.length === 0 || adAday.some((x) => x.id === sicilAday[0]!.id))) { b.kisi = sicilAday[0]!; b.eslesme = "SICIL"; }
        else if (sicilAday.length === 1) { b.hata = "Sicil no başka bir kişiyle eşleşiyor, ad uyuşmuyor"; }
        else if (adAday.length === 1) { b.kisi = adAday[0]!; b.eslesme = "AD"; }
        else if (adAday.length > 1) {
          const aktif = adAday.filter((x) => !x.cikis);
          if (aktif.length === 1) { b.kisi = aktif[0]!; b.eslesme = "AD"; b.mesajlar.push("Aynı adda birden çok kayıt var; çıkışı olmayan seçildi"); }
          else b.hata = `Aynı adda ${adAday.length} personel kaydı var; sicil no gerekli`;
        } else b.hata = "Personel programda bulunamadı";
      }
      if (!b.hata && b.kisi) {
        const anahtar = dosyaNoAnahtari(d.dosyaNo) || `${sade(d.icraDairesi ?? "")}|${d.toplamBorcKurus ?? ""}|${d.tur}`;
        const tam = `${b.kisi.id}|${anahtar}`;
        const onceki = kayit.get(tam);
        if (onceki && !onceki.hata) {
          // aynı dosya iki sayfada: tek kayıt; biten sayfada varsa kapalı
          if (b.kapali) onceki.kapali = true;
          for (const x of d.kesintiler) {
            const var_ = onceki.kesintiler.get(x.donem);
            if (var_ === undefined) onceki.kesintiler.set(x.donem, x.tutarKurus);
            else if (var_ !== x.tutarKurus) onceki.mesajlar.push(`${x.donem}: iki sayfada farklı tutar; ilki alındı`);
          }
          onceki.mesajlar.push(`Aynı dosya ${s.ad} sayfasında da var (${d.satir}. satır); tek kayıt olarak birleştirildi`);
          onceki.birlesenSatirlar = [...(onceki.birlesenSatirlar ?? []), `${s.ad}|${d.satir}`];
          continue;
        }
        for (const x of d.kesintiler) b.kesintiler.set(x.donem, x.tutarKurus);
        kayit.set(tam, b);
      }
      plan.push(b);
    }
  }
  // mevcut dosyalarla eşleştir, sıra ata
  const kisiIdler = [...new Set(plan.filter((b) => b.kisi && !b.hata).map((b) => b.kisi!.id))];
  const mevcut = kisiIdler.length
    ? (await db.query(`SELECT id, personel_id, sira, tur, dosya_no, toplam_borc_kurus, icra_dairesi, durum FROM icra_dosyasi WHERE personel_id = ANY($1) ORDER BY sira, id`, [kisiIdler])).rows
    : [];
  const bordroKesinti = kisiIdler.length
    ? (await db.query(`SELECT dosya_id, donem FROM v_icra_kesinti WHERE personel_id = ANY($1) AND kaynak = 'BORDRO'`, [kisiIdler])).rows
    : [];
  const bordroAy = new Set(bordroKesinti.map((x) => `${x.dosya_id}|${x.donem}`));
  const kisiBasi = new Map<number, Birlesik[]>();
  for (const b of plan) if (b.kisi && !b.hata) kisiBasi.set(b.kisi.id, [...(kisiBasi.get(b.kisi.id) ?? []), b]);
  for (const [pid, liste] of kisiBasi) {
    const kendi = mevcut.filter((m) => Number(m.personel_id) === pid);
    for (const b of liste) {
      const no = dosyaNoAnahtari(b.d.dosyaNo);
      const m = kendi.find((x) => (no && dosyaNoAnahtari(x.dosya_no) === no) || (!no && x.tur === b.d.tur && x.toplam_borc_kurus != null && b.d.toplamBorcKurus != null && Number(x.toplam_borc_kurus) === b.d.toplamBorcKurus && sade(x.icra_dairesi ?? "") === sade(b.d.icraDairesi ?? "")));
      if (m) {
        b.mevcutId = Number(m.id); b.sira = Number(m.sira);
        if (b.kapali && m.durum !== "KAPANDI") b.mesajlar.push("Excel'de kapalı; programdaki dosya açık kalıyor (kapamak için Hukuki Takip'ten durumunu değiştirin)");
        if (b.d.toplamBorcKurus != null && m.toplam_borc_kurus != null && Number(m.toplam_borc_kurus) !== b.d.toplamBorcKurus) b.mesajlar.push("Borç tutarı programdakinden farklı; programdaki korunuyor");
        for (const [donem] of [...b.kesintiler]) if (bordroAy.has(`${b.mevcutId}|${donem}`)) { b.kesintiler.delete(donem); b.atlananDonem.push(donem); }
        if (b.atlananDonem.length) b.mesajlar.push(`${b.atlananDonem.join(", ")}: bordroda zaten kesinti var; bordro tutarı geçerli`);
      }
    }
    // yeni dosyalara sıra: önce kapalılar (Excel sırasıyla), sonra açıklar; mevcut dosyaların sırası korunur
    const yeniler = liste.filter((b) => !b.mevcutId);
    const kapalilar = yeniler.filter((b) => b.kapali), aciklar = yeniler.filter((b) => !b.kapali);
    // kapalılar eskiden yeniye: ilk kesinti ayı, yoksa alınma tarihi, yoksa Excel sırası
    const eskilik = (b: Birlesik) => [...b.kesintiler.keys()].sort()[0] ?? b.d.alinmaTarihi?.slice(0, 7) ?? "9999-99";
    kapalilar.sort((x, y) => eskilik(x).localeCompare(eskilik(y)));
    let n = 0;
    for (const b of kapalilar) b.sira = ++n;
    let a = Math.max(n, ...kendi.map((x) => Number(x.sira)), 0);
    for (const b of aciklar) b.sira = ++a;
  }
  // durum
  for (const b of plan) {
    if (b.hata) { b.durum = "HATA"; continue; }
    if (b.mevcutId) b.durum = b.kesintiler.size ? "GUNCELLE" : "AYNI";
    else b.durum = "YENI";
  }
  return { plan, genel };
}

function satiraCevir(b: Birlesik): IcraGecmisSatir {
  const donemler = [...b.kesintiler.keys()].sort();
  const dosyaNo = b.d.dosyaNo;
  const mesaj = b.hata ?? (b.durum === "YENI" ? (b.kapali ? "Yeni dosya, kapalı olarak eklenecek" : "Yeni dosya, açık olarak eklenecek") : b.durum === "GUNCELLE" ? "Mevcut dosyaya kesinti geçmişi eklenecek" : "Yeni bilgi yok");
  return {
    anahtar: b.anahtar, sayfa: b.d.sayfa, satir: b.d.satir, durum: b.durum, kisi: b.d.ad, eslesme: b.eslesme, dosyaNo, tur: b.d.tur, kapali: b.kapali,
    sira: b.sira, toplamBorcKurus: b.d.toplamBorcKurus, kesintiAdet: donemler.length, kesintiToplamKurus: [...b.kesintiler.values()].reduce((t, x) => t + x, 0),
    ilkDonem: donemler[0] ?? null, sonDonem: donemler.at(-1) ?? null, mesaj, uyarilar: b.mesajlar,
  };
}

async function excelCalistir(c: Ctx, a: unknown[], uygula: boolean, ip: string | null): Promise<IcraGecmisSonuc> {
  const [yol, secimHam] = dogrula(z.tuple([z.string(), secimT.optional()]), a);
  const secim = secimT.parse(secimHam ?? {});
  const k = c.kimlik!;
  const o = await excelOku(c, yol, secim);
  const ozet = { yeni: 0, guncellenen: 0, ayni: 0, hata: 0, kesinti: 0 };
  let satirlar: IcraGecmisSatir[] = [];
  let genel: string[] = [];
  const calis = async (q: Istemci | Havuz) => {
    const { plan, genel: g } = await planla(q, k, o.sayfalar, secim);
    genel = g;
    if (o.atlanan.length) genel.push(`Okunmayan sayfalar: ${o.atlanan.join(", ")}`);
    if (!o.sayfalar.length) genel.push("Açık ya da biten haciz sayfası bulunamadı (sayfa adında \"HACİZ ANA LİSTE\" ya da \"BİTEN\" geçmeli)");
    const secilenler = secim.secilen ? new Set(secim.secilen) : null;
    satirlar = plan.map(satiraCevir);
    if (!uygula) return;
    for (const b of plan) {
      if (b.hata || (secilenler && !secilenler.has(b.anahtar) && !(b.birlesenSatirlar ?? []).some((x) => secilenler.has(x)))) continue;
      let dosyaId = b.mevcutId;
      if (!dosyaId) {
        const donemler = [...b.kesintiler.keys()].sort();
        const ay = buAy();
        const baslangic = donemler[0] ?? (b.d.alinmaTarihi ? b.d.alinmaTarihi.slice(0, 7) : ay);
        const bitis = b.kapali ? (donemler.at(-1) ?? baslangic) : null;
        const kayit: Record<string, unknown> = {
          personel_id: b.kisi!.id, tur: b.d.tur, sira: b.sira ?? 1, icra_dairesi: b.d.icraDairesi, dosya_no: b.d.dosyaNo, alacakli: b.d.alacakli,
          toplam_borc_kurus: b.d.toplamBorcKurus, oran: "0.25", aylik_tutar_kurus: b.d.tur === "NAFAKA" ? (b.kesintiler.get(donemler.at(-1) ?? "") ?? null) : null,
          baslangic, bitis, aktif: b.kapali ? false : secim.aktifYap, aciklama: b.d.aciklama, durum: b.kapali ? "KAPANDI" : "AÇIK",
        };
        try { await icraDosyasiKontrol(q as Istemci, null, kayit); } catch (e) { b.hata = e instanceof Error ? e.message : String(e); b.durum = "HATA"; continue; }
        const adlar = Object.keys(kayit);
        dosyaId = Number((await q.query<{ id: number }>(`INSERT INTO icra_dosyasi (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, adlar.map((x) => kayit[x]))).rows[0]!.id);
        await denetimYaz(q as Istemci, { kullanici: k.kullaniciAdi, tablo: "icra_dosyasi", kayitId: dosyaId, islem: "EKLE", olay: "HACIZ_EXCEL_AKTARIMI", yeni: { personel_id: kayit.personel_id, tur: kayit.tur, durum: kayit.durum, kesintiAdedi: b.kesintiler.size }, ip });
      }
      let eklenen = 0;
      for (const [donem, tutar] of b.kesintiler) {
        const r = await q.query("INSERT INTO icra_kesinti (dosya_id, donem, tutar_kurus, kaynak) VALUES ($1,$2,$3,'EXCEL') ON CONFLICT (dosya_id, donem) DO NOTHING", [dosyaId, donem, tutar]);
        eklenen += r.rowCount ?? 0;
      }
      if (b.mevcutId && eklenen) await denetimYaz(q as Istemci, { kullanici: k.kullaniciAdi, tablo: "icra_kesinti", kayitId: dosyaId, islem: "EKLE", olay: "HACIZ_EXCEL_AKTARIMI", yeni: { dosyaId, adet: eklenen }, ip });
      ozet.kesinti += eklenen;
      if (b.mevcutId) ozet.guncellenen++; else ozet.yeni++;
    }
  };
  if (uygula) await islem(c.db, async (q) => { await calis(q); }); else await calis(c.db);
  if (!uygula) { ozet.yeni = satirlar.filter((s) => s.durum === "YENI").length; ozet.guncellenen = satirlar.filter((s) => s.durum === "GUNCELLE").length; ozet.kesinti = satirlar.filter((s) => s.durum !== "HATA").reduce((t, s) => t + s.kesintiAdet, 0); }
  ozet.ayni = satirlar.filter((s) => s.durum === "AYNI").length;
  ozet.hata = satirlar.filter((s) => s.durum === "HATA").length;
  return { dosya: o.dosya, uygulandi: uygula, ozet, satirlar, genel };
}

/* ---------------------------------------------------------------- kanallar */

export const icraGecmisKanallari = {
  async gecmis(db: Havuz, k: Kimlik, a: unknown[]): Promise<IcraGecmisDosya[]> {
    const [personelId] = dogrula(z.tuple([idT]), a);
    kapi(k, await personelFirmasi(db, personelId));
    return gecmis(db, personelId);
  },

  async kesintiKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [dosyaId, donem, tutarKurus, aciklama] = dogrula(z.tuple([idT, z.string().regex(DONEM, "Dönem YYYY-AA olmalı"), z.number().int().min(1).max(1e13), z.string().max(300).nullish()]), a);
    const { firmaId } = await dosyaBaglami(db, dosyaId);
    kapi(k, firmaId);
    if (donem > buAy()) throw hata422("Gelecek aya kesinti girilemez");
    return islem(db, async (q) => {
      const bordro = (await q.query("SELECT 1 FROM v_icra_kesinti WHERE dosya_id = $1 AND donem = $2 AND kaynak = 'BORDRO'", [dosyaId, donem])).rows[0];
      if (bordro) throw new HttpHatasi(409, "bordroda-var", `${donem} ayında bu dosyaya bordrodan kesinti yapılmış; bordro tutarı geçerlidir, ayrıca girilemez.`);
      const eski = (await q.query("SELECT id, tutar_kurus FROM icra_kesinti WHERE dosya_id = $1 AND donem = $2", [dosyaId, donem])).rows[0];
      const id = Number((await q.query<{ id: number }>(
        `INSERT INTO icra_kesinti (dosya_id, donem, tutar_kurus, kaynak, aciklama) VALUES ($1,$2,$3,'ELLE',$4)
         ON CONFLICT (dosya_id, donem) DO UPDATE SET tutar_kurus = excluded.tutar_kurus, kaynak = 'ELLE', aciklama = excluded.aciklama RETURNING id`, [dosyaId, donem, tutarKurus, aciklama?.trim() || null])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "icra_kesinti", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE", eski: eski ? { tutar_kurus: Number(eski.tutar_kurus) } : undefined, yeni: { dosya_id: dosyaId, donem, tutar_kurus: tutarKurus }, ip });
      return id;
    });
  },

  async kesintiSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a);
    const r = (await db.query<{ dosya_id: number; donem: string; tutar_kurus: number }>("SELECT dosya_id, donem, tutar_kurus FROM icra_kesinti WHERE id = $1", [id])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Kesinti kaydı bulunamadı");
    kapi(k, (await dosyaBaglami(db, Number(r.dosya_id))).firmaId);
    await islem(db, async (q) => {
      await q.query("DELETE FROM icra_kesinti WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "icra_kesinti", kayitId: id, islem: "SİL", eski: { dosya_id: Number(r.dosya_id), donem: r.donem, tutar_kurus: Number(r.tutar_kurus) }, ip });
    });
    return null;
  },

  async kapamaYukle(c: Ctx, a: unknown[]): Promise<number> {
    const [dosyaId, yol, yaziTarihi, aciklama] = dogrula(z.tuple([idT, z.string(), z.string().regex(TARIH, "Tarih YYYY-AA-GG olmalı").nullish(), z.string().max(300).nullish()]), a);
    const k = c.kimlik!;
    const { firmaId } = await dosyaBaglami(c.db, dosyaId);
    kapi(k, firmaId);
    const y = await yuklemeGetir(c.db, k, yuklemeKimligi(yol), "icraKapama");
    const sha = createHash("sha256").update(y.icerik).digest("hex");
    return islem(c.db, async (q) => {
      const id = Number((await q.query<{ id: number }>(
        `INSERT INTO icra_kapama_yazisi (dosya_id, dosya_adi, uzanti, boyut, sha256, icerik, yazi_tarihi, aciklama, kullanici) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [dosyaId, y.dosya_adi, y.uzanti, y.icerik.length, sha, y.icerik, yaziTarihi ?? null, aciklama?.trim() || null, k.kullaniciAdi])).rows[0]!.id);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "icra_kapama_yazisi", kayitId: id, islem: "EKLE", olay: "KAPAMA_YAZISI_YUKLENDI", yeni: { dosya_id: dosyaId, uzanti: y.uzanti, boyut: y.icerik.length, sha256: sha }, ip: c.ip });
      return id;
    });
  },

  async kapamaSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<null> {
    const [id] = dogrula(z.tuple([idT]), a);
    const r = (await db.query<{ dosya_id: number; uzanti: string; boyut: number }>("SELECT dosya_id, uzanti, boyut FROM icra_kapama_yazisi WHERE id = $1", [id])).rows[0];
    if (!r) throw new HttpHatasi(404, "bulunamadi", "Kapama yazısı bulunamadı");
    kapi(k, (await dosyaBaglami(db, Number(r.dosya_id))).firmaId);
    await islem(db, async (q) => {
      await q.query("DELETE FROM icra_kapama_yazisi WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "icra_kapama_yazisi", kayitId: id, islem: "SİL", olay: "KAPAMA_YAZISI_SILINDI", eski: { dosya_id: Number(r.dosya_id), uzanti: r.uzanti, boyut: Number(r.boyut) }, ip });
    });
    return null;
  },

  gecmisExcelOnizle: (c: Ctx, a: unknown[]) => excelCalistir(c, a, false, c.ip),
  gecmisExcelUygula: (c: Ctx, a: unknown[]) => excelCalistir(c, a, true, c.ip),
};

export const icraGecmisRotalari: Rota[] = [{
  yontem: "GET", desen: "/api/icra/kapama/:id",
  async yurut(c) {
    const k = c.kimlik!;
    if (!izinVar(k, "hukuk.oku") || !izinVar(k, "alan.icra")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok");
    const id = Number(c.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik");
    const d = (await c.db.query<{ icerik: Buffer; dosya_adi: string; dosya_id: number }>("SELECT icerik, dosya_adi, dosya_id FROM icra_kapama_yazisi WHERE id = $1", [id])).rows[0];
    if (!d) throw new HttpHatasi(404, "bulunamadi", "Kapama yazısı bulunamadı");
    kapi(k, (await dosyaBaglami(c.db, Number(d.dosya_id))).firmaId);
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "icra_kapama_yazisi", kayitId: id, olay: "KAPAMA_YAZISI_INDIRILDI", ip: c.ip });
    const uzanti = (/\.([A-Za-z0-9]{1,5})$/.exec(d.dosya_adi)?.[1] ?? "").toLowerCase();
    const mime: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
    c.yanit.writeHead(200, {
      "content-type": mime[uzanti] ?? "application/octet-stream", "content-length": d.icerik.length, "x-content-type-options": "nosniff",
      "content-disposition": `attachment; filename="belge"; filename*=UTF-8''${encodeURIComponent(d.dosya_adi)}`,
    });
    c.yanit.end(d.icerik);
  },
}];

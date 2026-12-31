/**
 * Veri Kaynakları (`vk:*`): klasör, Excel dosyası, veritabanı, Google Sheets, REST API, e-posta ve Synology bağlantıları.
 * Kaynağa bağlanılınca sunucu veriyi kendi sıklığında çeker (kaynak/motor.ts). Bu modül iş tablolarına YAZMAZ: çekilen veri ilgili aktarım ekranına
 * verilir, eşleştirme/önizleme/onay o ekranın kendi izin ve kurallarıyla yürür.
 * Klasör: sunucunun diskindeki tam yol, ağ paylaşımı (`\\bilgisayar\paylasim`, gerekirse Windows kullanıcısıyla) ya da kök klasörün altındaki göreli ad
 * (TT_VERI_KLASOR; yoksa program klasöründe `veri-gelen`). Programın kendi klasörü, yedek, anahtar ve Windows klasörü kapalıdır (kaynak/klasor.ts).
 * İzin: görme `kaynak.oku`, açma/şimdi çekme `kaynak.isle`, tanımlama `kaynak.yaz`; çekilen satırları görmek ayrıca `alan.tc` + `alan.ucret` ister (içinde ne olduğu bilinmez).
 * Firmaya bağlı kaynak yalnız o firmaya yetkiliye görünür; firmasız kaynağın İÇERİĞİNİ yalnız tüm firmalara yetkili kullanıcı açar.
 * Parola/anahtar hiçbir yanıtta, denetimde ve günlükte dönmez.
 */
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { islem, type Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { AYAR_SEMALARI, agOturumu, cek, dosyaTablosu, dosyaTuru, gozat, hataMetni, kaynakYapisi, kokteGozat, nasParametre, nasYeri, parolaAdresi, sutunGizle, TURLER, ZAMAN_ASIMI_MS, type Ayar, type KaynakTuru, type KaynakYapisi, type Oge, type Tanim } from "../kaynak/baglayici.js";
import { gizliCoz, gizliSifrele } from "../kaynak/gizli.js";
import { sheetOkuYetkili } from "../google/sheets.js";
import { agPaylasimi, csvdenXlsx, gercekKlasor, hata422, klasorCoz, klasorHatasi, METIN_DOSYASI, dosyaKalibi, okunanHedef, TABLO_DOSYASI, tabloXlsx, tamYol, tara, veriKoku, type Hedef } from "../kaynak/klasor.js";
import { secimDosyasi, secimListesi, type SecimKaynagi } from "../kaynak/secim.js";
import { baglantiOku, cekiliyor, kaynakCek, kaynakIscisi } from "../kaynak/motor.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { AMACLAR, YUKLEME_BOYUT_SINIRI } from "../rotalar/yukleme.js";
import type { Ctx, Rota } from "../sunucu.js";
export { csvCoz, desenUyar, klasorTemizle } from "../kaynak/klasor.js";

const ONIZLEME_SATIR = 200;

const gerekli = (k: Kimlik, ...izinler: string[]): void => { for (const i of izinler) if (!izinVar(k, i)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${i})`); };
const kimlik = z.number().int().positive();
const semaMesaji = (e: z.ZodError): string => `Geçersiz girdi: ${e.issues[0]?.path.join(".") || "?"} ${e.issues[0]?.message ?? ""}`.trim();
const dogrula = <T>(sema: z.ZodType<T>, v: unknown): T => { const s = sema.safeParse(v); if (!s.success) throw hata422("Geçersiz girdi"); return s.data; };
const kaynakSema = z.object({
  ad: z.string().trim().min(2).max(80), tur: z.enum(TURLER).default("KLASOR"), hedef: z.enum(["excel", "pdks", "zirve", "sgk_rapor", "belge"]).nullable(), klasor: z.string().trim().max(400).nullish(),
  desen: z.string().trim().min(1).max(120).default("*"), firmaId: kimlik.nullish(), aciklama: z.string().max(500).nullish(), aktif: z.boolean().default(true),
  siklikDk: z.number().int().min(0).max(1440).default(1), ayar: z.record(z.string(), z.unknown()).default({}),
  /** Boş/verilmemiş: kayıtlı parola korunur. */
  gizli: z.string().max(4000).nullish(),
}).strict();
type Girdi = z.infer<typeof kaynakSema>;

interface Kaynak { id: number; ad: string; tur: KaynakTuru; hedef: Hedef | null; klasor: string | null; desen: string; firma_id: number | null; aciklama: string | null; aktif: boolean; son_tarama: Date | null; son_hata: string | null;
  siklik_dk: number; durum: "BEKLIYOR" | "BAGLI" | "HATA"; son_deneme: Date | null; son_basari: Date | null; son_degisim: Date | null; son_satir: number; son_bilgi: string | null; baglanti_hatasi: string | null; secilen?: string[] | null }
const cevir = (r: Record<string, unknown>): Kaynak => ({ ...r, id: Number(r.id), firma_id: r.firma_id === null ? null : Number(r.firma_id) } as Kaynak);
const gorur = (k: Kimlik, x: Kaynak): boolean => (x.firma_id === null ? true : k.tumFirmalar || firmaErisimi(k, x.firma_id));
const icerikGorur = (k: Kimlik, x: Kaynak): boolean => k.tumFirmalar || (x.firma_id !== null && firmaErisimi(k, x.firma_id));
const VERI_IZNI = ["kaynak.oku", "kaynak.isle", "alan.tc", "alan.ucret"];
/** Dosya seçme menüsü: kaynağın bağlı olduğu ekranı açamayan, o kaynağın dosyasını buradan da alamaz. SGK raporu kişiye göre süzülemediğinden tüm firmalar ister. */
const secimIzni = (k: Kimlik, x: Kaynak): boolean => x.hedef === null || (x.hedef === "sgk_rapor" ? k.tumFirmalar && izinVar(k, "sgkrapor.oku")
  : (x.hedef === "belge" ? ["belgeoku.oku"] : AMACLAR[x.hedef]!.izinler).every((i) => izinVar(k, i)));
const hedefIzni = (k: Kimlik, x: Kaynak): boolean => x.hedef !== null && !okunanHedef(x.hedef) && izinVar(k, "kaynak.isle") && icerikGorur(k, x) && AMACLAR[x.hedef]!.izinler.every((i) => izinVar(k, i));

async function kaynakGetir(db: Havuz, k: Kimlik, id: number): Promise<Kaynak> {
  const r = (await db.query("SELECT * FROM veri_kaynagi WHERE id = $1", [id])).rows[0];
  const x = r && cevir(r);
  if (!x || !gorur(k, x)) throw new HttpHatasi(404, "bulunamadi", "Veri kaynağı bulunamadı");
  return x;
}
async function icerikIcinGetir(db: Havuz, k: Kimlik, id: number, hedefli: boolean): Promise<Kaynak> {
  const x = await kaynakGetir(db, k, id);
  if (!icerikGorur(k, x)) throw new HttpHatasi(403, "firma-yetkisi-yok", "Bu kaynak bir firmaya bağlı değil; içeriğini yalnız tüm firmalara yetkili kullanıcı açabilir");
  if (hedefli && x.hedef === "belge") throw new HttpHatasi(409, "hedef-yok", "Bu klasörün dosyaları Belge Okuyucu ekranında görünür");
  if (hedefli && x.hedef === "sgk_rapor") throw new HttpHatasi(409, "hedef-yok", "SGK rapor kaynağının dosyaları aktarım ekranında açılmaz; raporlar SGK Raporları ekranında görünür");
  if (hedefli) { if (!x.hedef) throw new HttpHatasi(409, "hedef-yok", "Bu kaynağın açılacağı ekran seçilmemiş"); gerekli(k, ...AMACLAR[x.hedef]!.izinler); }
  return x;
}

/** Formdan gelen girdi → doğrulanmış tanım + kullanılacak parola (yeni yazılan ya da adres aynıysa kayıtlı olan). */
/** Klasör ayarında boş "işaretlenen dosyalar" listesi: listeleme/bağlanma isteğinde ve SGK rapor kaynağında "dosya işaretlenmedi" demektir, hata değildir. */
function bosDosyaListesi(ham: unknown, temizle: boolean): unknown {
  const g = ham as { ayar?: Record<string, unknown>; hedef?: unknown; tur?: unknown } | null;
  if (!g || typeof g !== "object" || !g.ayar || typeof g.ayar !== "object" || g.tur !== "KLASOR") return ham;
  const bos = Array.isArray(g.ayar.dosyalar) && g.ayar.dosyalar.length === 0;
  if (!(g.hedef === "sgk_rapor" || g.hedef === "belge" ? "dosyalar" in g.ayar : bos && temizle)) return ham;
  return { ...g, ayar: { ...g.ayar, dosyalar: null } };
}
async function tanimCoz(db: Havuz, k: Kimlik, ham0: unknown, idHam: unknown, listeleme = false): Promise<{ g: Girdi; t: Tanim; eski: Kaynak | null; gizli: string | null; gizliDegisti: boolean }> {
  const ham = bosDosyaListesi(ham0, listeleme);
  const s = kaynakSema.safeParse(ham);
  if (!s.success) throw hata422(semaMesaji(s.error));
  const g = s.data, a = AYAR_SEMALARI[g.tur].safeParse(g.ayar);
  if (!a.success) throw hata422(semaMesaji(a.error));
  const eski = idHam === undefined || idHam === null ? null : await kaynakGetir(db, k, dogrula(kimlik, idHam));
  if (/[\\/]/.test(g.desen)) throw hata422("Dosya deseni klasör içeremez (ör. *.xlsx ya da puantaj*.xlsx)");
  if (g.tur === "EXCEL_DOSYA" && (/[*?]/.test(g.desen) || !dosyaKalibi(g.hedef).test(g.desen))) throw hata422(g.hedef === "belge" ? "Dosyanın tam adını yazın (ör. rapor.pdf); Excel, CSV, PDF ve resim okunur" : g.hedef === "sgk_rapor" ? "Dosyanın tam adını yazın (ör. rapor.pdf); PDF ve resim (png, jpg, tif) okunur" : g.hedef === null ? "Dosyanın tam adını yazın (ör. rapor.pdf ya da puantaj.xlsx)" : "Dosyanın tam adını yazın (ör. puantaj.xlsx); Excel, LibreOffice (.ods) ve CSV okunur");
  const klasor = dosyaTuru(g.tur) ? klasorCoz(g.klasor ?? "") : null, ayar = a.data as Record<string, unknown>;
  const firmaId = g.firmaId ?? null;
  if (firmaId !== null && !(k.tumFirmalar || firmaErisimi(k, firmaId))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  if (firmaId !== null && !(await db.query("SELECT 1 FROM firma WHERE id = $1", [firmaId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  const adres = parolaAdresi(g.tur, ayar, klasor);
  let gizli = adres && g.gizli ? g.gizli : null; const gizliDegisti = gizli !== null;
  if (eski && !gizli && adres && eski.tur === g.tur) {
    const b = await baglantiOku(db, eski.id);
    if (b.gizliMetin) {
      if (parolaAdresi(eski.tur, b.ayar, eski.klasor) !== adres) throw hata422("Bağlantı adresi ya da kullanıcı değişti; parolayı yeniden yazın");
      try { gizli = gizliCoz(b.gizliMetin, eski.id); } catch (e) { throw hata422((e as Error).message); }
    }
  }
  return { g, t: { tur: g.tur, hedef: g.hedef, klasor, desen: g.desen, ayar }, eski, gizli, gizliDegisti };
}

export const veriKaynagiKanallari = {
  /** `vk:liste()` → kaynaklar, bağlantı durumları ve klasör kaynaklarındaki dosyalar (yerel klasör her çağrıda, ağdaki klasör yalnız kendi sıklığında okunur: kapalı bir bilgisayar ekranı bekletmesin). */
  async liste(db: Havuz, k: Kimlik) {
    gerekli(k, "kaynak.oku");
    const oku = async () => (await db.query("SELECT k.*, NULLIF(b.ayar->'dosyalar', 'null'::jsonb) AS secilen FROM veri_kaynagi k LEFT JOIN veri_kaynagi_baglanti b ON b.kaynak_id = k.id ORDER BY lower(k.ad)")).rows.map(cevir).filter((x) => gorur(k, x));
    for (const x of await oku()) if (x.aktif && dosyaTuru(x.tur) && !agPaylasimi(x.klasor)) await tara(db, { ...x, klasor: x.klasor! });
    const kaynaklar = await oku();
    const dosyalar = (await db.query(
      `SELECT id, kaynak_id, ad, boyut, degisim_ms, durum, durum_kullanici, durum_zaman FROM veri_kaynagi_dosya WHERE mevcut AND kaynak_id = ANY($1::bigint[]) ORDER BY degisim_ms DESC, ad`,
      [kaynaklar.map((x) => x.id)])).rows;
    const iso = (t: Date | null) => t?.toISOString() ?? null;
    return {
      kok: izinVar(k, "kaynak.yaz") ? veriKoku() : null,
      kaynaklar: kaynaklar.map((x) => ({
        id: x.id, ad: x.ad, tur: x.tur, hedef: x.hedef, klasor: x.klasor, desen: x.desen, firmaId: x.firma_id, aciklama: x.aciklama, aktif: x.aktif, siklikDk: x.siklik_dk, cokDosya: (x.secilen?.length ?? 0) > 1,
        durum: !x.aktif ? "PASIF" as const : cekiliyor(x.id) ? "CEKIYOR" as const : x.durum,
        sonDeneme: iso(x.son_deneme), sonBasari: iso(x.son_basari), sonDegisim: iso(x.son_degisim), satir: x.son_satir, bilgi: x.son_bilgi, hata: x.baglanti_hatasi,
        sonTarama: iso(x.son_tarama), sonHata: x.son_hata, acabilir: hedefIzni(k, x), gorebilir: icerikGorur(k, x) && VERI_IZNI.every((i) => izinVar(k, i)),
        dosyalar: dosyalar.filter((d) => Number(d.kaynak_id) === x.id).map((d) => ({
          id: Number(d.id), ad: d.ad as string, boyut: Number(d.boyut), degisim: new Date(Number(d.degisim_ms)).toISOString(), durum: d.durum,
          durumKullanici: d.durum_kullanici as string | null, durumZaman: iso(d.durum_zaman as Date | null),
        })),
      })),
    };
  },

  async kaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    gerekli(k, "kaynak.yaz");
    const { g, t, eski, gizli, gizliDegisti } = await tanimCoz(db, k, a[0], a[1]);
    if (t.klasor && t.klasor !== eski?.klasor) {   // değişmeyen klasör yeniden denenmez: karşı bilgisayar kapalıyken de kaynak düzenlenebilir
      try { if (!tamYol(t.klasor)) await mkdir(join(veriKoku(), ...t.klasor.split("/")), { recursive: true }); await agOturumu(t, gizli, kaynakIscisi()); await gercekKlasor(t.klasor); }
      catch (e) { throw hata422(`${t.klasor}: ${hataMetni((e as NodeJS.ErrnoException).code ? new Error(klasorHatasi(e, t.klasor)) : e, gizli)}`); }
    }
    const firmaId = g.firmaId ?? null, aciklama = g.aciklama?.trim() || null;
    const v = [g.ad, g.tur, g.hedef, t.klasor, g.desen, firmaId, aciklama, g.aktif, g.siklikDk];
    try {
      return await islem(db, async (c) => {
        let id: number, baglantiDegisti = true;
        if (eski) {
          id = eski.id;
          const b = (await c.query("SELECT ayar FROM veri_kaynagi_baglanti WHERE kaynak_id = $1", [id])).rows[0];
          baglantiDegisti = gizliDegisti || eski.tur !== g.tur || eski.klasor !== t.klasor || eski.desen !== g.desen || !(await c.query("SELECT $1::jsonb = $2::jsonb AS ayni", [JSON.stringify(b?.ayar ?? { baslikSatiri: 1 }), JSON.stringify(t.ayar)])).rows[0].ayni;
          await c.query("UPDATE veri_kaynagi SET ad=$1, tur=$2, hedef=$3, klasor=$4, desen=$5, firma_id=$6, aciklama=$7, aktif=$8, siklik_dk=$9 WHERE id=$10", [...v, id]);
          if (baglantiDegisti) {   // başka bir yere bağlandı: eski veri ve durum yeni bağlantınınmış gibi görünmesin
            await c.query("UPDATE veri_kaynagi SET ayar_surum = ayar_surum + 1, durum = 'BEKLIYOR', son_deneme = NULL, son_basari = NULL, son_degisim = NULL, son_satir = 0, son_bilgi = NULL, baglanti_hatasi = NULL, hata_sayisi = 0 WHERE id = $1", [id]);
            await c.query("DELETE FROM veri_kaynagi_veri WHERE kaynak_id = $1", [id]);
          }
        } else {
          id = Number((await c.query("INSERT INTO veri_kaynagi (ad, tur, hedef, klasor, desen, firma_id, aciklama, aktif, siklik_dk, olusturan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [...v, k.kullaniciAdi])).rows[0].id);
        }
        if (baglantiDegisti) await c.query("INSERT INTO veri_kaynagi_baglanti (kaynak_id, ayar, gizli) VALUES ($1, $2, $3) ON CONFLICT (kaynak_id) DO UPDATE SET ayar = EXCLUDED.ayar, gizli = EXCLUDED.gizli", [id, JSON.stringify(t.ayar), gizli ? gizliSifrele(gizli, id) : null]);
        await denetimYaz(c, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi", kayitId: id, islem: eski ? "GÜNCELLE" : "EKLE",
          ...(eski ? { eski: { ad: eski.ad, tur: eski.tur, hedef: eski.hedef, klasor: eski.klasor, desen: eski.desen, firma_id: eski.firma_id, aktif: eski.aktif, siklik_dk: eski.siklik_dk } } : {}),
          yeni: { ad: g.ad, tur: g.tur, hedef: g.hedef, klasor: t.klasor, desen: g.desen, firma_id: firmaId, aktif: g.aktif, siklik_dk: g.siklikDk, baglanti_degisti: baglantiDegisti, parola_degisti: gizliDegisti }, ip });
        return id;
      });
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new HttpHatasi(409, "ad-var", "Bu adda bir veri kaynağı zaten var");
      throw e;
    }
  },

  /** Tanımı, çekilmiş veriyi ve dosya durumlarını siler; klasördeki dosyalara ve karşı sisteme dokunmaz. */
  async sil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "kaynak.yaz");
    const x = await kaynakGetir(db, k, dogrula(kimlik, a[0]));
    await db.query("DELETE FROM veri_kaynagi WHERE id = $1", [x.id]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi", kayitId: x.id, islem: "SİL", eski: { ad: x.ad, tur: x.tur, hedef: x.hedef, klasor: x.klasor }, ip });
  },

  /** `vk:ayar(id)` → düzenleme formu; parola dönmez, yalnız kayıtlı olup olmadığı. */
  async ayar(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "kaynak.oku", "kaynak.yaz");
    const x = await kaynakGetir(db, k, dogrula(kimlik, a[0])), b = await baglantiOku(db, x.id);
    return { ayar: b.ayar, gizliVar: b.gizliMetin !== null };
  },

  /** `vk:test(girdi, id?)` → bağlanıp okur, hiçbir şey kaydetmez. Bağlantı hatası normal sonuçtur (`tamam: false`). */
  async test(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, "kaynak.oku", "kaynak.yaz");
    const { t, gizli } = await tanimCoz(db, k, a[0], a[1], true);
    try {
      const s = await cek(t, gizli, kaynakIscisi(), null, {
        googleSheetsOku: (url, sayfaAdi) => sheetOkuYetkili(db, url, sayfaAdi, false),
      });
      if (!("ozet" in s)) return { tamam: true, mesaj: "bos" in s ? s.bos : "Bağlandı", sutunlar: [] as string[], satir: 0 };
      return { tamam: true, mesaj: s.bilgi, sutunlar: s.sutunlar, satir: s.toplam };
    } catch (e) { return { tamam: false, mesaj: hataMetni(e, gizli), sutunlar: [] as string[], satir: 0 }; }
  },

  /** `vk:gozat(yol, girdi?, id?)` → girdi yoksa sunucunun diskleri/klasörleri; varsa ağ paylaşımı, NAS klasörü ya da veritabanı tabloları. */
  async gozat(db: Havuz, k: Kimlik, a: unknown[]): Promise<Oge[]> {
    gerekli(k, "kaynak.oku", "kaynak.yaz");
    const yol = dogrula(z.string().max(500), a[0] ?? "");
    if (a[1] === undefined || a[1] === null) return kokteGozat(yol);
    const { t, gizli } = await tanimCoz(db, k, a[1], a[2], true);
    try { if (dosyaTuru(t.tur)) { await agOturumu(t, gizli, kaynakIscisi()); return await kokteGozat(yol); } return await gozat(t, gizli, kaynakIscisi(), yol); } catch (e) { throw e instanceof HttpHatasi ? e : hata422(hataMetni(e, gizli)); }
  },

  /** `vk:yapi(girdi, id?)` → seçim listeleri: klasördeki dosyalar, sayfalar, sütun adları. */
  async yapi(db: Havuz, k: Kimlik, a: unknown[]): Promise<KaynakYapisi> {
    gerekli(k, "kaynak.oku", "kaynak.yaz");
    const { t, gizli } = await tanimCoz(db, k, a[0], a[1], true);
    if (!dosyaTuru(t.tur)) throw hata422("Bu kaynak türünde sayfa listesi yok");
    try { return await kaynakYapisi(t, gizli, kaynakIscisi()); } catch (e) { throw hata422(hataMetni(e, gizli)); }
  },

  /** `vk:suruculer()` → sunucu PC'deki ağ sürücüleri; program SYSTEM hesabıyla çalıştığından harfleri (X:) kendisi göremez, adresleri kayıttan okunur. */
  async suruculer(k: Kimlik): Promise<Array<{ harf: string; yol: string }>> {
    gerekli(k, "kaynak.oku", "kaynak.yaz");
    return kaynakIscisi().cagir("ag.suruculer", {}, 20_000);
  },

  /** `vk:cek(id)` → şimdi çeker, bitince döner. */
  async cek(db: Havuz, k: Kimlik, a: unknown[]): Promise<void> {
    gerekli(k, "kaynak.oku", "kaynak.isle");
    const x = await kaynakGetir(db, k, dogrula(kimlik, a[0]));
    if (!x.aktif) throw new HttpHatasi(409, "duraklatildi", "Kaynak duraklatılmış; önce düzenleyip açın");
    await kaynakCek(db, x.id);
  },

  /** `vk:detay(id)` → çekilen verinin ilk satırları ve çalışma geçmişi. */
  async detay(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, ...VERI_IZNI);
    const x = await icerikIcinGetir(db, k, dogrula(kimlik, a[0]), false);
    const v = (await db.query(`SELECT sutunlar, toplam, zaman, jsonb_path_query_array(satirlar, '$[0 to ${ONIZLEME_SATIR - 1}]') AS satirlar FROM veri_kaynagi_veri WHERE kaynak_id = $1`, [x.id])).rows[0];
    const g = (await db.query("SELECT zaman, sure_ms, sonuc, satir, aciklama FROM veri_kaynagi_calisma WHERE kaynak_id = $1 ORDER BY id DESC LIMIT 50", [x.id])).rows;
    return {
      veri: v ? { sutunlar: v.sutunlar as string[], satirlar: v.satirlar as unknown[][], toplam: Number(v.toplam), zaman: (v.zaman as Date).toISOString() } : null,
      gecmis: g.map((r) => ({ zaman: (r.zaman as Date).toISOString(), sureMs: Number(r.sure_ms), sonuc: r.sonuc as "DEGISTI" | "AYNI" | "HATA", satir: Number(r.satir), aciklama: r.aciklama as string | null })),
    };
  },

  /** `vk:secilebilir()` → dosya seçtiren ekranların kaynak menüsü: içeriğini açabileceği, duraklatılmamış kaynaklar. Adres ve ayar dönmez. */
  async secilebilir(db: Havuz, k: Kimlik) {
    gerekli(k, ...VERI_IZNI);
    const r = (await db.query("SELECT * FROM veri_kaynagi WHERE aktif ORDER BY lower(ad)")).rows.map(cevir).filter((x) => gorur(k, x) && icerikGorur(k, x) && secimIzni(k, x));
    return r.map((x) => ({ id: x.id, ad: x.ad, tur: x.tur, durum: cekiliyor(x.id) ? "CEKIYOR" as const : x.durum, dosyali: dosyaTuru(x.tur) || x.tur === "SYNOLOGY_DSM", sonVeri: x.son_degisim?.toISOString() ?? null }));
  },

  /** `vk:secimDosyalari(id, altKlasor, uzantilar)` → kaynağın içindeki klasörler ve ekranın kabul ettiği dosyalar (canlı okunur). */
  async secimDosyalari(db: Havuz, k: Kimlik, a: unknown[]) {
    gerekli(k, ...VERI_IZNI);
    const s = await secimKaynagi(db, k, dogrula(kimlik, a[0]));
    try { return await secimListesi(s, secimYolu(a[1]), dogrula(uzantiSema, a[2]), kaynakIscisi()); } catch (e) { throw e instanceof HttpHatasi ? e : hata422(hataMetni(e, s.gizli)); }
  },

  async durum(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    gerekli(k, "kaynak.oku"); gerekli(k, "kaynak.isle");
    const id = dogrula(kimlik, a[0]), durum = dogrula(z.enum(["YENI", "ISLENDI", "ATLANDI"]), a[1]);
    const d = (await db.query("SELECT kaynak_id, durum FROM veri_kaynagi_dosya WHERE id = $1", [id])).rows[0];
    if (!d) throw new HttpHatasi(404, "bulunamadi", "Dosya bulunamadı");
    await icerikIcinGetir(db, k, Number(d.kaynak_id), true);
    await db.query("UPDATE veri_kaynagi_dosya SET durum = $2, durum_kullanici = $3, durum_zaman = now() WHERE id = $1", [id, durum, k.kullaniciAdi]);
    await denetimYaz(db, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi_dosya", kayitId: id, islem: "GÜNCELLE", eski: { durum: d.durum }, yeni: { durum }, ip });
  },
};

const uzantiSema = z.array(z.string().regex(/^[a-z0-9]{1,5}$/)).max(20);
/** "Kasım/liste.xlsx" → parçalar. Üst klasöre çıkan, gizli ya da sürücü/akış belirten ad kabul edilmez. */
function secimYolu(ham: unknown): string[] {
  const p = dogrula(z.string().max(1000), ham ?? "").split("/").filter(Boolean);
  // eslint-disable-next-line no-control-regex -- dosya adında yer alamaz
  if (p.length > 20 || p.some((x) => /^[.~]|[\\:\u0000-\u001f]|[. ]$/.test(x))) throw hata422("Klasör yolu geçersiz");
  return p;
}
/** Dosya seçme menüsünden açılan kaynak; hedefi olan kaynakta o ekranın izni de aranır. Alt klasöre yalnız kaynağı tanımlayabilen (`kaynak.yaz`) iner. */
async function secimKaynagi(db: Havuz, k: Kimlik, id: number): Promise<SecimKaynagi> {
  const x = await icerikIcinGetir(db, k, id, false);
  if (!secimIzni(k, x)) throw new HttpHatasi(403, "izin-yok", "Bu kaynağın bağlı olduğu ekran için izniniz yok");
  if (!x.aktif) throw new HttpHatasi(409, "duraklatildi", "Kaynak duraklatılmış; önce düzenleyip açın");
  const b = await baglantiOku(db, x.id); let gizli: string | null = null;
  try { gizli = b.gizliMetin ? gizliCoz(b.gizliMetin, x.id) : null; } catch (e) { throw hata422((e as Error).message); }
  return { tanim: { tur: x.tur, hedef: x.hedef, klasor: x.klasor, desen: x.desen, ayar: b.ayar }, gizli, altKlasor: izinVar(k, "kaynak.yaz") };
}
/** Son çekilen veri: gelen .xlsx aynen, ötekiler satırlardan üretilir. */
async function sonVeriXlsx(db: Havuz, x: Kaynak): Promise<{ ad: string; icerik: Buffer; toplam: number }> {
  const v = (await db.query("SELECT sutunlar, satirlar, toplam, dosya_ad, dosya FROM veri_kaynagi_veri WHERE kaynak_id = $1", [x.id])).rows[0];
  if (!v) throw new HttpHatasi(409, "veri-yok", "Bu kaynaktan henüz veri çekilmedi");
  const toplam = Number(v.toplam);
  if (v.dosya && /\.xlsx$/i.test(v.dosya_ad ?? "")) return { ad: (v.dosya_ad as string).replace(/[\\/]/g, "_"), icerik: v.dosya as Buffer, toplam };
  const satirlar = v.satirlar as unknown[][];
  if (satirlar.length < toplam) throw hata422(`Kaynakta ${toplam} satır var, en çok ${satirlar.length} satır aktarılabilir; sorguyu daraltın`);
  return { ad: `${x.ad.replace(/[^\p{L}\p{N} ._-]/gu, "_")}.xlsx`, icerik: await tabloXlsx(v.sutunlar as string[], satirlar), toplam };
}

async function baskaTablodanXlsx(x: Kaynak, ad: string): Promise<Buffer> {
  try { return Buffer.from((await kaynakIscisi().cagir<{ dosyaB64: string }>("excel.cevir", { yol: join(await gercekKlasor(x.klasor!), ad) }, 60_000)).dosyaB64, "base64"); }
  catch (e) { throw hata422(hataMetni(e, null)); }
}
const dosyaYanit = (c: Ctx, icerik: Buffer, ad: string): void => {
  c.yanit.writeHead(200, { "content-type": "application/octet-stream", "content-length": icerik.length, "cache-control": "no-store", "content-disposition": `attachment; filename="dosya"; filename*=UTF-8''${encodeURIComponent(ad)}` });
  c.yanit.end(icerik);
};
/** Dosyanın kendisi: `GET /api/veri-kaynagi/dosya/:id` (tarayıcı alır, hedef ekrana normal yükleme olarak verir). */
export const veriKaynagiRotalari: Rota[] = [{
  yontem: "GET", desen: "/api/veri-kaynagi/dosya/:id",
  async yurut(c) {
    const k = c.kimlik!, id = Number(c.params.id);
    gerekli(k, "kaynak.oku"); gerekli(k, "kaynak.isle");
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik");
    const d = (await c.db.query("SELECT kaynak_id, ad, boyut, degisim_ms FROM veri_kaynagi_dosya WHERE id = $1", [id])).rows[0];
    if (!d) throw new HttpHatasi(404, "bulunamadi", "Dosya bulunamadı");
    const x = await icerikIcinGetir(c.db, k, Number(d.kaynak_id), true);
    const degisti = () => new HttpHatasi(409, "dosya-degisti", "Dosya değişmiş ya da kaldırılmış; listeyi yenileyip tekrar deneyin");
    if (Number(d.boyut) > YUKLEME_BOYUT_SINIRI) throw new HttpHatasi(413, "dosya-cok-buyuk", `En çok ${YUKLEME_BOYUT_SINIRI / 1024 / 1024} MB dosya açılabilir`);
    const { ayar, gizliMetin } = await baglantiOku(c.db, x.id), gizliSutunlar = ayar.gizliSutunlar as string[] | undefined;
    const nas = x.tur === "SYNOLOGY_DSM";
    let icerik: Buffer, ad = d.ad as string, gizli: string | null = null, gecici: string | null = null;
    try {
      let dosyaYolu: string;
      if (nas) {
        try { gizli = gizliMetin ? gizliCoz(gizliMetin, x.id) : null; } catch (e) { throw hata422((e as Error).message); }
        const r = await kaynakIscisi().cagir<{ dosyaB64: string }>("synology.indir", { ...nasParametre(ayar as Ayar<"SYNOLOGY_DSM">, gizli), yol: `${nasYeri(String(ayar.yol)).klasor}/${ad}`, azami_bayt: YUKLEME_BOYUT_SINIRI }, ZAMAN_ASIMI_MS * 2);
        icerik = Buffer.from(r.dosyaB64, "base64");
        if (icerik.length > YUKLEME_BOYUT_SINIRI) throw new HttpHatasi(413, "dosya-cok-buyuk", `En çok ${YUKLEME_BOYUT_SINIRI / 1024 / 1024} MB dosya açılabilir`);
        dosyaYolu = "";
      } else {
        const klasor = await gercekKlasor(x.klasor!), yol = await realpath(join(klasor, d.ad));
        if (yol !== join(klasor, d.ad)) throw degisti();
        const s = await stat(yol);
        if (!s.isFile() || s.size !== Number(d.boyut) || Math.trunc(s.mtimeMs) !== Number(d.degisim_ms)) throw degisti();
        icerik = await readFile(yol);
        dosyaYolu = yol;
      }
      const cevrilecek = TABLO_DOSYASI.test(ad) && (!!gizliSutunlar?.length || (!!ayar.sayfa && x.hedef === "excel") || !/\.xlsx$/i.test(ad));
      if (cevrilecek && nas && !METIN_DOSYASI.test(ad)) {
        gecici = await mkdtemp(join(tmpdir(), "tt-vk-"));
        dosyaYolu = join(gecici, `${randomUUID()}${extname(ad).toLowerCase()}`);
        await writeFile(dosyaYolu, icerik, { mode: 0o600 });
      }
      if (gizliSutunlar?.length || (ayar.sayfa && x.hedef === "excel")) {   // yalnız seçilen sayfa ve sütunlar; seçim yoksa dosyanın kendisi (PDKS/Zirve bütün düzeni okur)
        const t = sutunGizle(await dosyaTablosu({ ad, yol: dosyaYolu, boyut: icerik.length }, ayar, kaynakIscisi(), AbortSignal.timeout(ZAMAN_ASIMI_MS)), gizliSutunlar);
        if (t.satirlar.length < t.toplam) throw new Error(`Dosyada ${t.toplam} satır var, en çok ${t.satirlar.length} satır aktarılabilir`);
        icerik = await tabloXlsx(t.sutunlar, t.satirlar);
        ad = ad.replace(/\.[^.]+$/, ".xlsx");
      } else if (TABLO_DOSYASI.test(ad) && !/\.xlsx$/i.test(ad)) {   // aktarım ekranları yalnız .xlsx okur
        icerik = METIN_DOSYASI.test(ad) ? await csvdenXlsx(icerik) : nas
          ? Buffer.from((await kaynakIscisi().cagir<{ dosyaB64: string }>("excel.cevir", { yol: dosyaYolu }, 60_000)).dosyaB64, "base64")
          : await baskaTablodanXlsx(x, ad);
        ad = ad.replace(/\.[^.]+$/, ".xlsx");
      }
    } catch (e) {
      if (e instanceof HttpHatasi) throw e;
      if (nas) throw hata422(hataMetni(e, gizli));
      throw (e as NodeJS.ErrnoException).code === "ENOENT" ? degisti() : new HttpHatasi(409, "dosya-okunamadi", "Dosya okunamadı; Excel'de açıksa kapatıp tekrar deneyin");
    } finally {
      if (gecici) await rm(gecici, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => undefined);
    }
    await c.db.query("UPDATE veri_kaynagi_dosya SET durum = 'ACILDI', durum_kullanici = $2, durum_zaman = now() WHERE id = $1 AND durum = 'YENI'", [id, k.kullaniciAdi]);
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi_dosya", kayitId: id, olay: "DOSYA_ACILDI", yeni: { kaynak: x.id, hedef: x.hedef, boyut: icerik.length }, ip: c.ip });
    dosyaYanit(c, icerik, ad);
  },
}, {
  /** Çekilen veri Excel olarak: e-posta/NAS'tan gelen .xlsx aynen, ötekiler satırlardan üretilir. */
  yontem: "GET", desen: "/api/veri-kaynagi/veri/:id",
  async yurut(c) {
    const k = c.kimlik!, id = Number(c.params.id);
    gerekli(k, ...VERI_IZNI);
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik");
    const x = await icerikIcinGetir(c.db, k, id, true);
    const { ad, icerik, toplam } = await sonVeriXlsx(c.db, x);
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi", kayitId: id, olay: "DOSYA_ACILDI", yeni: { kaynak: id, hedef: x.hedef, satir: toplam }, ip: c.ip });
    dosyaYanit(c, icerik, ad);
  },
}, {
  /** Dosya seçme menüsü: `?yol=` verilirse kaynaktaki o dosya (`uzantilar`: ekranın kabul ettikleri), verilmezse son çekilen veri. Denetime dosya adı yazılmaz (kişisel veri olabilir). */
  yontem: "GET", desen: "/api/veri-kaynagi/secim/:id",
  async yurut(c) {
    const k = c.kimlik!, id = Number(c.params.id);
    gerekli(k, ...VERI_IZNI);
    if (!Number.isSafeInteger(id) || id <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik");
    const s = await secimKaynagi(c.db, k, id), yol = secimYolu(c.sorgu.get("yol"));
    const dosyali = dosyaTuru(s.tanim.tur) || s.tanim.tur === "SYNOLOGY_DSM";
    if (dosyali && !yol.length) throw hata422("Dosya seçilmedi");
    let d: { ad: string; icerik: Buffer };
    if (!dosyali) d = await sonVeriXlsx(c.db, await icerikIcinGetir(c.db, k, id, false));
    else {
      const uzantilar = dogrula(uzantiSema, (c.sorgu.get("uzantilar") ?? "").split(",").filter(Boolean));
      try { d = await secimDosyasi(s, yol, uzantilar, kaynakIscisi()); } catch (e) { throw e instanceof HttpHatasi ? e : hata422(hataMetni(e, s.gizli)); }
    }
    await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "veri_kaynagi", kayitId: id, olay: "DOSYA_ACILDI", yeni: { kaynak: id, secim: true, uzanti: d.ad.split(".").pop(), boyut: d.icerik.length }, ip: c.ip });
    dosyaYanit(c, d.icerik, d.ad);
  },
}];

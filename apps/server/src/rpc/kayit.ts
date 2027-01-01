/**
 * Genel kayıt kanalları (`kayit:liste|getir|ekle|guncelle|sil`) — masaüstü `api.ts` sözleşmesinin PostgreSQL karşılığı.
 * Sunucuda zorlananlar: tablo beyaz listesi, kolon doğrulaması (SQL enjeksiyonu yok), rol izni, FİRMA KAPSAMI (her okuma/yazma),
 * alan düzeyi izin (ücret/IBAN/TC), kayıt sürümü (409), aynı işlemde denetim izi.
 * İstemci uyumu: boolean → 0/1, zaman damgası → yerel ISO metni, JSONB → JSON metni (SQLite biçimi).
 */
import { personelGuncellemeSonrasi } from "./personel-gecmis.js";
import { sablonKanallari } from "./db.js";
import { taseronFirmaKapisi, taseronKayitKontrol } from "./taseron.js";
import { islem, type Havuz, type Istemci } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { etkilenenAylar, icraDosyasiKontrol, izinAvansKontrol } from "./izin-avans.js";
import { kilitSahibiMi, kilitYokHatasi } from "../rotalar/kilit.js";
import { alanDuzenle, firmaSuzgeci, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";

type Kapsam = "firma" | "firmaId" | "firmaIdGenel" | "personel" | "kisi" | "taseronFirma" | "iliski" | "taseronPersonel";

interface TabloTanimi {
  kapsam: Kapsam;
  oku: string;
  yaz: string;
  /** izin → o izin yoksa görünmeyen/yazılamayan kolonlar */
  maske?: Record<string, string[]>;
  /** izin/avans iş kuralları (kilitli ay, çakışma) */
  kontrol?: "izinAvans" | "icra" | "taseron";
  /** true: bu tabloya kayıt kanalından yazılamaz (parametre değişikliği çift onaylı talep yoluyla yapılır) */
  ciftOnay?: boolean;
  /** İnce taneli işlem izinleri (katalog anahtarı); `yaz` genel anahtarıyla BİRLİKTE aranır. */
  islemIzni?: { ekle?: string; guncelle?: string; sil?: string };
}

/** Tablo → ince taneli işlem izinleri. */
const ISLEM: Record<string, NonNullable<TabloTanimi["islemIzni"]>> = {
  firma: { ekle: "firma.ekle", guncelle: "firma.guncelle", sil: "firma.sil" },
  sube: { ekle: "firma.ekle", guncelle: "firma.guncelle", sil: "firma.sil" },
  lokasyon: { ekle: "firma.ekle", guncelle: "firma.guncelle", sil: "firma.sil" },
  kisi: { ekle: "kisi.kaydet", guncelle: "kisi.kaydet", sil: "kisi.sil" },
  personel: { ekle: "personel.ekle", guncelle: "personel.guncelle", sil: "personel.sil" },
  personel_gecmis: { ekle: "personel.gecmisYaz", guncelle: "personel.gecmisYaz", sil: "personel.gecmisYaz" },
  istihdam_gecmisi: { ekle: "personel.gecmisYaz", guncelle: "personel.gecmisYaz", sil: "personel.gecmisYaz" },
  avans: { ekle: "avans.ekle", guncelle: "avans.guncelle", sil: "avans.sil" },
  personel_izni: { ekle: "izin.ekle", guncelle: "izin.guncelle", sil: "izin.sil" },
};
function islemKapisi(k: Kimlik, ad: string, islemAdi: "ekle" | "guncelle" | "sil"): void {
  const gerek = ISLEM[ad]?.[islemAdi];
  if (gerek && !izinVar(k, gerek)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${gerek})`);
}

const UCRET = "alan.ucret", IBAN = "alan.iban", TC = "alan.tc";
const SAGLIK = "alan.saglik", ILETISIM = "alan.iletisim", NOTLAR = "alan.notlar", DOGUM = "alan.dogum", AILE = "alan.aile", BES = "alan.bes", ICRA = "alan.icra";
/** Personel ve Kişi Kartı için hassas alan grupları (izin → kolonlar). Görme izni yoksa kolon yanıtta yoktur; değiştirme izni yoksa yazılamaz. */
const KISISEL_MASKE: Record<string, string[]> = {
  [SAGLIK]: ["engelli_derece", "kan_grubu"],
  [ILETISIM]: ["telefon", "eposta", "adres"],
  [NOTLAR]: ["notlar", "kara_liste_nedeni"],
  [DOGUM]: ["dogum_tarihi", "dogum_yeri", "baba_adi", "ana_adi"],
  [AILE]: ["evli", "cocuk_sayisi", "cocuk_0_6_sayisi"],
  [BES]: ["bes_uygula", "bes_tutar_kurus", "bes_cikis_tarihi", "bes_sekli", "bes_orani"],
};

export const TABLOLAR: Record<string, TabloTanimi> = {
  firma: { kapsam: "firma", oku: "firma.oku", yaz: "parametre.yaz" },
  sube: { kapsam: "firmaId", oku: "firma.oku", yaz: "parametre.yaz" },
  lokasyon: { kapsam: "firmaId", oku: "firma.oku", yaz: "parametre.yaz" },
  kisi: { kapsam: "kisi", oku: "personel.oku", yaz: "personel.yaz", maske: { [TC]: ["tc_kimlik_no", "sgk_sicil_no"], [IBAN]: ["iban", "banka_adi", "banka_sube_kodu", "banka_hesap_no"], ...KISISEL_MASKE } },
  personel: {
    kapsam: "firmaId", oku: "personel.oku", yaz: "personel.yaz",
    maske: {
      [UCRET]: ["ucret_kurus", "ise_giris_devir_kurus", "ise_giris_au_devir_kurus", "aktarim_devir_kurus", "aktarim_au_devir_kurus", "bes_tutar_kurus"],
      [IBAN]: ["iban", "banka_adi", "banka_sube_kodu", "banka_hesap_no"], [TC]: ["tc_kimlik_no", "sgk_sicil_no"], ...KISISEL_MASKE,
    },
  },
  personel_gecmis: { kapsam: "personel", oku: "personel.oku", yaz: "personel.yaz", maske: { [UCRET]: ["ucret_kurus"] } },
  istihdam_gecmisi: { kapsam: "personel", oku: "personel.oku", yaz: "personel.yaz", maske: { [UCRET]: ["ucret_kurus", "ise_giris_devir_kurus", "ise_giris_au_devir_kurus"] } },
  avans: { kapsam: "personel", oku: "avans.oku", yaz: "bordro.yaz", maske: { [UCRET]: ["tutar_kurus"] }, kontrol: "izinAvans" },
  icra_dosyasi: { kapsam: "personel", oku: "bordro.oku", yaz: "bordro.yaz", maske: { [UCRET]: ["toplam_borc_kurus", "aylik_tutar_kurus"], [IBAN]: ["icra_iban"], [ICRA]: ["alacakli", "dosya_no", "icra_dairesi", "aciklama"] }, kontrol: "icra" },
  personel_izni: { kapsam: "personel", oku: "izin.oku", yaz: "bordro.yaz", kontrol: "izinAvans" },
  arabuluculuk: { kapsam: "firmaId", oku: "hukuk.oku", yaz: "hukuk.yaz", maske: { [UCRET]: ["anlasma_tutar_kurus", "arabulucu_ucret_kurus"] } },
  odeme_tanimi: { kapsam: "firmaIdGenel", oku: "bordro.oku", yaz: "parametre.yaz" },
  kesinti_tanimi: { kapsam: "firmaIdGenel", oku: "bordro.oku", yaz: "parametre.yaz" },
  taseron_firma: { kapsam: "taseronFirma", oku: "taseron.oku", yaz: "taseron.yaz", kontrol: "taseron" },
  taseron_iliski: { kapsam: "firmaId", oku: "taseron.oku", yaz: "taseron.yaz", kontrol: "taseron" },
  taseron_yer: { kapsam: "iliski", oku: "taseron.oku", yaz: "taseron.yaz", kontrol: "taseron" },
  taseron_sozlesme: { kapsam: "iliski", oku: "taseron.oku", yaz: "taseron.yaz", kontrol: "taseron" },
  taseron_personel: { kapsam: "taseronPersonel", oku: "taseron.oku", yaz: "taseron.yaz", kontrol: "taseron" },
  taseron_puantaj: { kapsam: "iliski", oku: "taseron.oku", yaz: "taseron.yaz", kontrol: "taseron" },
  parametre_seti: { kapsam: "firmaIdGenel", oku: "bordro.oku", yaz: "parametre.yaz", ciftOnay: true },
};

interface KolonBilgisi { tur: string; }
const kolonOnbellek = new WeakMap<Havuz, Promise<Map<string, Map<string, KolonBilgisi>>>>();

async function kolonlar(db: Havuz): Promise<Map<string, Map<string, KolonBilgisi>>> {
  let p = kolonOnbellek.get(db);
  if (!p) {
    p = db.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = ANY($1)`, [Object.keys(TABLOLAR)],
    ).then((r) => {
      const m = new Map<string, Map<string, KolonBilgisi>>();
      for (const x of r.rows) {
        if (!m.has(x.table_name)) m.set(x.table_name, new Map());
        m.get(x.table_name)!.set(x.column_name, { tur: x.data_type });
      }
      return m;
    });
    kolonOnbellek.set(db, p);
  }
  return p;
}

const KORUNAN = new Set(["id", "olusturma", "guncelleme", "surum", "form_no", "form_sira", "puantajdan"]);
const ISO = (d: Date): string => {
  const o = (n: number, u = 2) => String(n).padStart(u, "0");
  return `${d.getFullYear()}-${o(d.getMonth() + 1)}-${o(d.getDate())}T${o(d.getHours())}:${o(d.getMinutes())}:${o(d.getSeconds())}.${o(d.getMilliseconds(), 3)}`;
};

/** PG satırı → SQLite uyumlu istemci biçimi */
function disaCevir(satir: Record<string, unknown>, k: Map<string, KolonBilgisi>): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  for (const [ad, v] of Object.entries(satir)) {
    const tur = k.get(ad)?.tur;
    if (v === null || v === undefined) s[ad] = null;
    else if (tur === "boolean") s[ad] = v ? 1 : 0;
    else if (v instanceof Date) s[ad] = ISO(v);
    else if (tur === "jsonb" || tur === "json") s[ad] = typeof v === "string" ? v : JSON.stringify(v);
    else s[ad] = v;
  }
  return s;
}

function iceCevir(ad: string, v: unknown, k: Map<string, KolonBilgisi>): unknown {
  const tur = k.get(ad)?.tur;
  if (v === null || v === undefined) return null;
  if (tur === "boolean") return v === true || v === 1 || v === "1";
  if (tur === "jsonb" || tur === "json") return typeof v === "string" ? v : JSON.stringify(v);
  return v;
}

/** Argüman biçimi doğrulaması (Zod): tablo adı, kimlik, süzgeç, sıralama ve kayıt değerleri yalnız basit türler. */
const tekil = z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()]);
const sema = {
  tablo: z.string().min(1).max(64),
  id: z.number().int().positive(),
  filtre: z.record(z.string().max(64), tekil).default({}),
  sira: z.array(z.string().max(64)).max(8).default(["id"]),
  kayit: z.record(z.string().max(64), tekil),
};
function dogrulaArg<T>(s: z.ZodType<T>, v: unknown, ne: string): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `${ne}: ${r.error.issues[0]?.message ?? "geçersiz"}`);
  return r.data;
}

const tabloBul = (ad: unknown): { ad: string; t: TabloTanimi } => {
  if (typeof ad !== "string" || !Object.hasOwn(TABLOLAR, ad)) throw new HttpHatasi(400, "bilinmeyen-tablo", `Bilinmeyen tablo: ${String(ad)}`);
  return { ad, t: TABLOLAR[ad]! };
};

/** Kullanıcının göremeyeceği kolonlar */
function yasakKolonlar(t: TabloTanimi, k: Kimlik): Set<string> {
  const y = new Set<string>();
  for (const [izin, cols] of Object.entries(t.maske ?? {})) if (!izinVar(k, izin)) cols.forEach((c) => y.add(c));
  return y;
}

/**
 * Tablodan bağımsız, KOLON ADINA göre gizleme: tüm tablo maskelerinin birleşimi + kişisel alan grupları.
 * Denetim izi (eski/yeni JSON), Kişi Kartı gibi tablo tanımı dışındaki çıktılar bunu kullanır → yeni korunan kolon tek yerde (maske) tanımlanır.
 */
export function yasakKolonlarGlobal(k: Kimlik): Set<string> {
  const y = new Set<string>();
  const ekle = (izin: string, cols: readonly string[]): void => { if (!izinVar(k, izin)) cols.forEach((c) => y.add(c)); };
  for (const t of Object.values(TABLOLAR)) for (const [izin, cols] of Object.entries(t.maske ?? {})) ekle(izin, cols);
  for (const [izin, cols] of Object.entries(KISISEL_MASKE)) ekle(izin, cols);
  // TABLOLAR'da olmayan kayıtların denetim izi: ücret bandı ve performans notu / halef adayı
  ekle(UCRET, ["altKurus", "ortaKurus", "ustKurus", "bantlar"]);
  ekle("kariyer.oku", ["harf", "notAciklamasi", "hazirlik", "adaylar"]);
  return y;
}

/** Tablo tanımı olmayan modüllerin denetim izinde geçen, kişiye ödenen tutarlar (yan hak, prim çalışması, kişiye özel mesai, bordro önerisi). */
const DENETIM_UCRETI = ["sabit_kurus", "sabitKurus", "elle_kurus", "elleKurus", "hak_kurus", "birim_kurus", "kullanilan_kurus", "calisan_kurus", "net_kurus", "netKurus", "oncekiKurus"];

/** Denetim izi satırlarında (eski/yeni) kullanıcının göremeyeceği kolonları çıkarır; iç nesne ve listelere de bakar. */
export function denetimSuz<T extends Record<string, unknown>>(k: Kimlik, satirlar: T[]): T[] {
  const y = yasakKolonlarGlobal(k);
  if (!izinVar(k, UCRET)) DENETIM_UCRETI.forEach((x) => y.add(x));
  const suz = (v: unknown, hesapGorur: boolean): unknown => {
    if (v === null || typeof v !== "object" || v instanceof Date) return v;
    if (Array.isArray(v)) return v.map((x) => suz(x, hesapGorur));
    return Object.fromEntries(Object.entries(v as object).filter(([c]) => !y.has(c) && (c !== "hesaplar" || hesapGorur)).map(([c, x]) => [c, suz(x, hesapGorur)]));
  };
  return satirlar.map((r) => {
    const yeni = r.yeni as { firmaId?: unknown } | null, eski = r.eski as { firmaId?: unknown } | null;
    const firmaId = Number(yeni?.firmaId ?? eski?.firmaId);
    const hesapGorur = izinVar(k, UCRET) && (k.tumFirmalar || (Number.isSafeInteger(firmaId) && k.firmalar.has(firmaId)));
    return { ...r, ...("eski" in r ? { eski: suz(r.eski, hesapGorur) } : {}), ...("yeni" in r ? { yeni: suz(r.yeni, hesapGorur) } : {}) };
  });
}

/** Görebildiği ama değiştirme izni olmayan kolonlar (alan "değiştirme" izni yok). */
function saltOkunurKolonlar(t: TabloTanimi, k: Kimlik): Set<string> {
  const y = new Set<string>();
  for (const [izin, cols] of Object.entries(t.maske ?? {})) if (izinVar(k, izin) && !alanDuzenle(k, izin)) cols.forEach((c) => y.add(c));
  return y;
}

/** WHERE parçası: $1 = firma dizisi (null = hepsi). Tablo takma adı `t`. */
function kapsamSql(t: TabloTanimi): string {
  switch (t.kapsam) {
    case "firma": return "($1::bigint[] IS NULL OR t.id = ANY($1))";
    case "firmaId": return "($1::bigint[] IS NULL OR t.firma_id = ANY($1))";
    case "firmaIdGenel": return "($1::bigint[] IS NULL OR t.firma_id IS NULL OR t.firma_id = ANY($1))";
    case "personel": return "($1::bigint[] IS NULL OR EXISTS (SELECT 1 FROM personel p WHERE p.id = t.personel_id AND p.firma_id = ANY($1)))";
    case "kisi": return "($1::bigint[] IS NULL OR EXISTS (SELECT 1 FROM personel p WHERE p.kisi_id = t.id AND p.firma_id = ANY($1)))";
    case "taseronFirma": return "($1::bigint[] IS NULL OR NOT EXISTS (SELECT 1 FROM taseron_iliski i WHERE i.taseron_firma_id = t.id) OR EXISTS (SELECT 1 FROM taseron_iliski i WHERE i.taseron_firma_id = t.id AND i.firma_id = ANY($1)))";
    case "taseronPersonel": return "($1::bigint[] IS NULL OR NOT EXISTS (SELECT 1 FROM taseron_iliski i WHERE i.taseron_firma_id = t.taseron_firma_id) OR EXISTS (SELECT 1 FROM taseron_iliski i WHERE i.taseron_firma_id = t.taseron_firma_id AND i.firma_id = ANY($1)))";
    case "iliski": return "($1::bigint[] IS NULL OR EXISTS (SELECT 1 FROM taseron_iliski i WHERE i.id = t.iliski_id AND i.firma_id = ANY($1)))";
  }
}

const kimlikDogru = (v: unknown): number => dogrulaArg(sema.id, v, "id");

/** Kayıt var ve kapsamda mı? Yok → 404; var ama kapsam dışı → 403 (denetim izine yazılır). */
async function erisimKontrol(q: Istemci | Havuz, ad: string, t: TabloTanimi, id: number, k: Kimlik, kilitle = false): Promise<Record<string, unknown>> {
  const satir = (await q.query(`SELECT t.* FROM ${ad} t WHERE t.id = $1${kilitle ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!satir) throw new HttpHatasi(404, "bulunamadi");
  const izinli = (await q.query(`SELECT 1 FROM ${ad} t WHERE t.id = $2 AND ${kapsamSql(t)}`, [firmaSuzgeci(k), id])).rowCount === 1;
  if (!izinli) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı", { denetle: true, neden: "firma-izni-yok", tablo: ad, kayitId: id });
  return satir;
}

/** Yazılacak kayıtta hedef firma yetkisi: firma_id doğrudan, personel_id üzerinden; genel (NULL) tanım yalnız tüm firmalar yetkisiyle. */
async function hedefFirmaKontrol(q: Istemci, ad: string, t: TabloTanimi, kayit: Record<string, unknown>, k: Kimlik): Promise<void> {
  const firmaVar = (f: unknown) => {
    if (!Number.isSafeInteger(f)) throw new HttpHatasi(422, "firma-gerekli", "firma_id gerekli");
    if (!k.tumFirmalar && !k.firmalar.has(f as number)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya yazma izniniz yok", { firmaId: f });
  };
  switch (t.kapsam) {
    case "firma":
      if (!k.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Firma ekleme yetkiniz yok");
      return;
    case "firmaId": if ("firma_id" in kayit) firmaVar(kayit.firma_id); return;
    case "firmaIdGenel":
      if ("firma_id" in kayit) { if (kayit.firma_id === null) { if (!k.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Genel tanım yalnız tüm firmalara yetkili kullanıcıyla değiştirilir"); } else firmaVar(kayit.firma_id); }
      return;
    case "personel": {
      if (!("personel_id" in kayit)) return;
      const f = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [kayit.personel_id])).rows[0]?.firma_id;
      if (f === undefined) throw new HttpHatasi(422, "personel-yok", "personel_id geçersiz");
      firmaVar(f);
      return;
    }
    case "kisi": return;
    case "iliski": {
      if (!("iliski_id" in kayit)) return;
      const f = (await q.query<{ firma_id: number }>("SELECT firma_id FROM taseron_iliski WHERE id = $1", [kayit.iliski_id])).rows[0]?.firma_id;
      if (f === undefined) throw new HttpHatasi(422, "iliski-yok", "iliski_id geçersiz");
      firmaVar(Number(f));
      return;
    }
    case "taseronPersonel": {
      if (!("taseron_firma_id" in kayit)) return;
      await taseronFirmaKapisi(q, k, Number(kayit.taseron_firma_id));
      return;
    }
    case "taseronFirma": return;
  }
  void ad;
}

function kayitAlanlari(ad: string, t: TabloTanimi, k: Kimlik, kolon: Map<string, KolonBilgisi>, kayit: unknown): string[] {
  if (kayit === null || typeof kayit !== "object" || Array.isArray(kayit)) throw new HttpHatasi(400, "gecersiz-kayit");
  const yasak = yasakKolonlar(t, k);
  const saltOkunur = saltOkunurKolonlar(t, k);
  const adlar = Object.keys(kayit);
  for (const a of adlar) {
    if (!kolon.has(a) || KORUNAN.has(a)) throw new HttpHatasi(422, "gecersiz-alan", `${ad}: geçersiz alan "${a}"`);
    if (yasak.has(a) || saltOkunur.has(a)) throw new HttpHatasi(403, "alan-izni-yok", `${ad}.${a} alanını değiştirme izniniz yok`);
  }
  return adlar;
}

/** İzin/avans yazımı bordro ayını değiştirir: dokunulan her ay için çağıranın dönem düzenleme kilidi olmalı (423). */
async function izinAvansKilit(db: Havuz, q: Istemci, k: Kimlik, ad: string, eski: Record<string, unknown> | null, yeni: Record<string, unknown> | null): Promise<void> {
  const personelId = Number({ ...(eski ?? {}), ...(yeni ?? {}) }.personel_id);
  const f = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0]?.firma_id;
  if (f === undefined) return;
  for (const [yil, ay] of etkilenenAylar(ad as "avans" | "personel_izni", eski, yeni)) {
    if (!(await kilitSahibiMi(db, k, Number(f), yil, ay))) throw kilitYokHatasi(Number(f), [[yil, ay]], `${ay}/${yil} için önce dönem düzenleme kilidini alın`);
  }
}

async function kuralKontrol(q: Istemci, ad: string, t: TabloTanimi, eski: Record<string, unknown> | null, yeni: Record<string, unknown> | null): Promise<Record<string, unknown>> {
  if (t.kontrol === "taseron") { await taseronKayitKontrol(q, ad, { ...(eski ?? {}), ...(yeni ?? {}) }, eski); return {}; }
  if (t.kontrol === "icra") { await icraDosyasiKontrol(q, eski, yeni); return {}; }
  return izinAvansKontrol(q, ad as "avans" | "personel_izni", eski, yeni);
}

export type Filtre = Record<string, unknown>;

export const kayitKanallari = {
  async liste(db: Havuz, k: Kimlik, args: unknown[]): Promise<unknown[]> {
    if (args[0] === "sorgu_sablonu") return sablonKanallari.liste(db, k);
    const { ad, t } = tabloBul(args[0]);
    if (!izinVar(k, t.oku)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.oku})`);
    const kol = (await kolonlar(db)).get(ad)!;
    const yasak = yasakKolonlar(t, k);
    const filtre = dogrulaArg(sema.filtre, args[1] ?? {}, "filtre");
    const sira = dogrulaArg(sema.sira, args[2] ?? ["id"], "sıralama");
    const p: unknown[] = [firmaSuzgeci(k)];
    const kosul = [kapsamSql(t)];
    for (const [f, v] of Object.entries(filtre)) {
      if (!kol.has(f) || yasak.has(f)) throw new HttpHatasi(422, "gecersiz-filtre", `${ad}: geçersiz filtre "${f}"`);
      if (v === null) kosul.push(`t.${f} IS NULL`);
      else { p.push(iceCevir(f, v, kol)); kosul.push(`t.${f} = $${p.length}`); }
    }
    const siralama = sira.map((s) => {
      const azalan = typeof s === "string" && s.startsWith("-");
      const c = azalan ? s.slice(1) : s;
      if (typeof c !== "string" || !kol.has(c) || yasak.has(c)) throw new HttpHatasi(422, "gecersiz-siralama", `${ad}: geçersiz sıralama`);
      return `t.${c}${azalan ? " DESC" : ""}`;
    });
    const secilen = [...kol.keys()].filter((c) => !yasak.has(c)).map((c) => `t.${c}`).join(", ");
    const r = await db.query(`SELECT ${secilen} FROM ${ad} t WHERE ${kosul.join(" AND ")} ORDER BY ${siralama.join(", ") || "t.id"} LIMIT 20000`, p);
    return r.rows.map((s) => disaCevir(s, kol));
  },

  async getir(db: Havuz, k: Kimlik, args: unknown[]): Promise<unknown> {
    const { ad, t } = tabloBul(args[0]);
    if (!izinVar(k, t.oku)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.oku})`);
    const kol = (await kolonlar(db)).get(ad)!;
    const satir = await erisimKontrol(db, ad, t, kimlikDogru(args[1]), k);
    const yasak = yasakKolonlar(t, k);
    return disaCevir(Object.fromEntries(Object.entries(satir).filter(([c]) => !yasak.has(c))), kol);
  },

  async ekle(db: Havuz, k: Kimlik, args: unknown[], ip: string | null): Promise<number> {
    if (args[0] === "sorgu_sablonu") return sablonKanallari.ekle(db, k, args, ip);
    const { ad, t } = tabloBul(args[0]);
    if (t.ciftOnay) throw new HttpHatasi(403, "cift-onay-gerekli", "Bu tablo doğrudan değiştirilemez; parametre değişikliği için çift onaylı talep açın");
    if (!izinVar(k, t.yaz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.yaz})`);
    islemKapisi(k, ad, "ekle");
    const kol = (await kolonlar(db)).get(ad)!;
    const kayit = dogrulaArg(sema.kayit, args[1], "kayıt");
    const adlar = kayitAlanlari(ad, t, k, kol, kayit);
    if (!adlar.length) throw new HttpHatasi(422, "bos-kayit");
    return islem(db, async (q) => {
      await hedefFirmaKontrol(q, ad, t, kayit, k);
      if (t.kontrol) {
        if (t.kontrol === "izinAvans") await izinAvansKilit(db, q, k, ad, null, kayit);
        const ek = await kuralKontrol(q, ad, t, null, kayit);
        for (const [a, v] of Object.entries(ek)) if (!(a in kayit)) { kayit[a] = v as never; adlar.push(a); }
      }
      const degerler = adlar.map((a) => iceCevir(a, kayit[a], kol));
      let id: number;
      try {
        id = (await q.query<{ id: number }>(
          `INSERT INTO ${ad} (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, degerler)).rows[0]!.id;
      } catch (e) { throw pgHatasi(e); }
      const yeni = (await q.query(`SELECT * FROM ${ad} WHERE id = $1`, [id])).rows[0];
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: ad, kayitId: id, islem: "EKLE", yeni, ip });
      return id;
    });
  },

  /** `degisiklik.surum` ZORUNLUDUR (iyimser kilit); uyuşmazlıkta 409. Yeni sürümü döndürür. */
  async guncelle(db: Havuz, k: Kimlik, args: unknown[], ip: string | null): Promise<{ surum: number }> {
    if (args[0] === "sorgu_sablonu") return sablonKanallari.guncelle(db, k, args, ip);
    const { ad, t } = tabloBul(args[0]);
    if (t.ciftOnay) throw new HttpHatasi(403, "cift-onay-gerekli", "Bu tablo doğrudan değiştirilemez; parametre değişikliği için çift onaylı talep açın");
    if (!izinVar(k, t.yaz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.yaz})`);
    islemKapisi(k, ad, "guncelle");
    const id = kimlikDogru(args[1]);
    const kol = (await kolonlar(db)).get(ad)!;
    const { surum, ...degisiklik } = dogrulaArg(sema.kayit, args[2] ?? {}, "değişiklik");
    const adlar = kayitAlanlari(ad, t, k, kol, degisiklik);
    if (!adlar.length) throw new HttpHatasi(422, "bos-kayit");
    const surumlu = kol.has("surum");
    if (surumlu && !Number.isSafeInteger(surum)) throw new HttpHatasi(400, "surum-gerekli", "Güncellemede kayıt sürümü (surum) gerekli");
    return islem(db, async (q) => {
      const eski = await erisimKontrol(q, ad, t, id, k, true);
      await hedefFirmaKontrol(q, ad, t, degisiklik, k);
      if (t.kontrol === "izinAvans") await izinAvansKilit(db, q, k, ad, eski, degisiklik);
      if (t.kontrol) {
        const ek = await kuralKontrol(q, ad, t, eski, degisiklik);
        for (const [a, v] of Object.entries(ek)) if (!(a in degisiklik)) { degisiklik[a] = v as never; adlar.push(a); }
      }
      if (surumlu && eski.surum !== surum) throw new HttpHatasi(409, "surum-cakismasi", "Kayıt başkası tarafından değiştirilmiş; yeniden okuyun", { guncelSurum: eski.surum });
      const set = adlar.map((a, i) => `${a} = $${i + 2}`).join(", ") + (kol.has("guncelleme") ? ", guncelleme = now()" : "");
      try { await q.query(`UPDATE ${ad} SET ${set} WHERE id = $1`, [id, ...adlar.map((a) => iceCevir(a, degisiklik[a], kol))]); }
      catch (e) { throw pgHatasi(e); }
      const yeni = (await q.query(`SELECT * FROM ${ad} WHERE id = $1`, [id])).rows[0];
      const fark = (r: Record<string, unknown>) => Object.fromEntries(adlar.map((a) => [a, r[a]]));
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: ad, kayitId: id, islem: "GÜNCELLE", eski: fark(eski), yeni: fark(yeni), ip });
      if (ad === "personel") await personelGuncellemeSonrasi(q, k.kullaniciAdi, ip, id, eski, yeni, degisiklik);
      return { surum: Number(yeni.surum ?? 0) };
    });
  },

  async sil(db: Havuz, k: Kimlik, args: unknown[], ip: string | null): Promise<null> {
    if (args[0] === "sorgu_sablonu") return sablonKanallari.sil(db, k, args, ip);
    const { ad, t } = tabloBul(args[0]);
    if (t.ciftOnay) throw new HttpHatasi(403, "cift-onay-gerekli", "Bu tablo doğrudan değiştirilemez; parametre değişikliği için çift onaylı talep açın");
    if (!izinVar(k, t.yaz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.yaz})`);
    islemKapisi(k, ad, "sil");
    const id = kimlikDogru(args[1]);
    await islem(db, async (q) => {
      const eski = await erisimKontrol(q, ad, t, id, k, true);
      if (t.kapsam === "firmaIdGenel" && eski.firma_id === null && !k.tumFirmalar) throw new HttpHatasi(403, "firma-izni-yok", "Genel tanımı silme yetkiniz yok");
      if (t.kontrol === "izinAvans") await izinAvansKilit(db, q, k, ad, eski, null);
      if (t.kontrol) await kuralKontrol(q, ad, t, eski, null);
      try { await q.query(`DELETE FROM ${ad} WHERE id = $1`, [id]); } catch (e) { throw pgHatasi(e); }
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: ad, kayitId: id, islem: "SİL", eski, ip });
    });
    return null;
  },
};

/**
 * İşlem içinde, `kayit:ekle` ile AYNI doğrulamalarla (rol izni, kolon beyaz listesi, alan izni, hedef firma yetkisi, denetim) kayıt ekler.
 * `personel:iseGiris` gibi bileşik kanallar kullanır; izin/avans gibi özel kural gerektiren tablolar için KULLANILMAZ.
 */
export async function kayitEkleTx(db: Havuz, q: Istemci, k: Kimlik, tabloAdi: string, kayit: Record<string, unknown>, ip: string | null): Promise<number> {
  const { ad, t } = tabloBul(tabloAdi);
  if (t.ciftOnay || t.kontrol) throw new HttpHatasi(500, "ic-hata", "Bu tablo bu yolla yazılamaz");
  if (!izinVar(k, t.yaz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.yaz})`);
  islemKapisi(k, ad, "ekle");
  const kol = (await kolonlar(db)).get(ad)!;
  const adlar = kayitAlanlari(ad, t, k, kol, kayit);
  if (!adlar.length) throw new HttpHatasi(422, "bos-kayit");
  await hedefFirmaKontrol(q, ad, t, kayit, k);
  let id: number;
  try {
    id = (await q.query<{ id: number }>(`INSERT INTO ${ad} (${adlar.join(", ")}) VALUES (${adlar.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, adlar.map((a) => iceCevir(a, kayit[a], kol)))).rows[0]!.id;
  } catch (e) { throw pgHatasi(e); }
  const yeni = (await q.query(`SELECT * FROM ${ad} WHERE id = $1`, [id])).rows[0];
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: ad, kayitId: id, islem: "EKLE", yeni, ip });
  return id;
}

/**
 * İşlem içinde, `kayit:guncelle` ile AYNI doğrulamalarla (rol izni, kolon beyaz listesi, alan izni, kayıt/firma erişimi, denetim, personel geçmişi) günceller.
 * Sürüm (iyimser kilit) denetlenmez: satır işlem içinde kilitlenerek okunur (toplu aktarım). Çift onaylı ve özel kuralı olan tablolar için KULLANILMAZ.
 */
export async function kayitGuncelleTx(db: Havuz, q: Istemci, k: Kimlik, tabloAdi: string, id: number, degisiklik: Record<string, unknown>, ip: string | null, kaynak = "ELLE", gecmis: { tarih?: string; aciklama?: string } = {}): Promise<void> {
  const { ad, t } = tabloBul(tabloAdi);
  if (t.ciftOnay || t.kontrol) throw new HttpHatasi(500, "ic-hata", "Bu tablo bu yolla yazılamaz");
  if (!izinVar(k, t.yaz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${t.yaz})`);
  islemKapisi(k, ad, "guncelle");
  const kol = (await kolonlar(db)).get(ad)!;
  const adlar = kayitAlanlari(ad, t, k, kol, degisiklik);
  if (!adlar.length) throw new HttpHatasi(422, "bos-kayit");
  const eski = await erisimKontrol(q, ad, t, id, k, true);
  await hedefFirmaKontrol(q, ad, t, degisiklik, k);
  const set = adlar.map((a, i) => `${a} = $${i + 2}`).join(", ") + (kol.has("guncelleme") ? ", guncelleme = now()" : "");
  try { await q.query(`UPDATE ${ad} SET ${set} WHERE id = $1`, [id, ...adlar.map((a) => iceCevir(a, degisiklik[a], kol))]); }
  catch (e) { throw pgHatasi(e); }
  const yeni = (await q.query(`SELECT * FROM ${ad} WHERE id = $1`, [id])).rows[0];
  const fark = (r: Record<string, unknown>) => Object.fromEntries(adlar.map((a) => [a, r[a]]));
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: ad, kayitId: id, islem: "GÜNCELLE", eski: fark(eski), yeni: fark(yeni), ip });
  if (ad === "personel") await personelGuncellemeSonrasi(q, k.kullaniciAdi, ip, id, eski, yeni, degisiklik, kaynak, gecmis);
}

/** Bütünlük ihlallerini anlamlı HTTP hatasına çevirir (ham SQL iletisi sızdırılmaz). */
export function pgHatasi(e: unknown): unknown {
  const kod = (e as { code?: string }).code;
  if (kod === "23505") return new HttpHatasi(409, "tekrar-kayit", "Aynı kayıt zaten var (benzersizlik ihlali)");
  if (kod === "23503") return new HttpHatasi(409, "bagli-kayit", "Başka kayıtlarla ilişkili olduğu için işlem yapılamaz ya da ilişkili kayıt yok");
  if (kod === "23502") return new HttpHatasi(422, "zorunlu-alan", "Zorunlu alan eksik");
  if (kod === "23514" || kod === "22P02" || kod === "22007" || kod === "22008") return new HttpHatasi(422, "gecersiz-deger", "Alan değeri geçersiz");
  return e;
}

/**
 * Güvenli dosya yükleme: `POST /api/yukle?amac=<amaç>[&firmaId=..]&ad=<dosya adı>` (gövde = ham dosya, application/octet-stream).
 * Kontroller (hepsi sunucuda): oturum + CSRF, amaca özgü rol izni, firma yetkisi, boyut sınırı, uzantı beyaz listesi, İÇERİK imzası (magic),
 * kişisel veri olabilecek dosya adı yalnız tabloda; denetim izine yalnız amaç/uzantı/boyut/sha256 yazılır.
 * Excel amaçları yalnız .xlsx kabul eder (Python okuyucusu eski .xls/.csv biçimini okumaz; kullanıcıdan "farklı kaydet" istenir).
 * Dosyalar `yukleme` tablosunda geçici tutulur (24 saat); işçiye geçici dosya olarak verilir ve işlem sonunda silinir.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { z } from "zod";
import type { Havuz } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { jsonYanit } from "../http.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

export const YUKLEME_BOYUT_SINIRI = 25 * 1024 * 1024;
const KULLANICI_BASINA_EN_COK = 40;       // süresi dolmamış yükleme sayısı
const SAAT_BASINA_EN_COK = 30;            // kullanıcı başına yükleme sayısı

type Imza = "zip" | "ole" | "pdf" | "png" | "jpg" | "metin";
const UZANTI_IMZA: Record<string, Imza> = { xlsx: "zip", xlsm: "zip", tsv: "metin", docx: "zip", xls: "ole", pdf: "pdf", png: "png", jpg: "jpg", jpeg: "jpg", csv: "metin", txt: "metin" };

export interface Amac { izinler: string[]; uzantilar: string[]; firmaGerekli: boolean; /** Varsayılandan büyük dosya gereken amaçlar için bayt sınırı. */ sinir?: number }
export const AMACLAR: Record<string, Amac> = {
  excel: { izinler: ["personel.yaz"], uzantilar: ["xlsx"], firmaGerekli: false },        // Excel aktarım (firma seçili değilse satırdan çözülür; firma erişimi ice kanallarında denetlenir) (personel, izin, avans, ek ödeme …)
  pdks: { izinler: ["puantaj.yaz"], uzantilar: ["xlsx"], firmaGerekli: false },           // PDKS / puantaj (bütün firmalar tek dosyada olabilir; erişim kanallarda denetlenir)
  zirve: { izinler: ["bordro.yaz", "alan.tc", "alan.ucret"], uzantilar: ["xlsx"], firmaGerekli: false }, // Zirve aktarım/karşılaştırma (Tüm firmalar: firma erişimi kanallarda denetlenir)
  sablon: { izinler: ["parametre.yaz"], uzantilar: ["docx"], firmaGerekli: false },                    // Word şablonu
  belge: { izinler: ["personel.yaz"], uzantilar: ["pdf", "docx", "png", "jpg", "jpeg"], firmaGerekli: true }, // özlük belgesi
  lokasyon: { izinler: ["parametre.yaz"], uzantilar: ["xlsx"], firmaGerekli: false },         // lokasyon eşleştirme Excel'i
  pdf: { izinler: ["personel.oku"], uzantilar: ["pdf"], firmaGerekli: false },              // PDF araçları (birleştir/böl)
  tablo: { izinler: ["bordro.oku", "alan.ucret"], uzantilar: ["xlsx", "xlsm", "csv", "tsv", "txt"], firmaGerekli: false }, // Maaş Çalışmaları: tablo/Excel okuma
  taseron: { izinler: ["taseron.yaz"], uzantilar: ["xlsx", "xlsm", "pdf"], firmaGerekli: false },   // taşeron puantaj Excel / SGK hizmet listesi PDF / e-fatura PDF
  dokuman: { izinler: ["dokuman.yaz"], uzantilar: ["docx", "xlsx", "xlsm", "pdf"], firmaGerekli: false },   // Ofis Araçları > Dokümanlar (sürümlü saklama)
  multinet: { izinler: ["multinet.kartyaz"], uzantilar: ["xlsx"], firmaGerekli: true },     // Multinet kart numarası Excel'i
  multinetBakiye: { izinler: ["multinet.oku"], uzantilar: ["xlsx"], firmaGerekli: true },   // Multinet portalının bakiye raporu (yalnız gösterilir)
  yanhak: { izinler: ["yanhak.yaz"], uzantilar: ["xlsx"], firmaGerekli: false },            // Yan Haklar: araç/GSM, gider ve hak listesi (satırdaki firma ve kişiye göre denetlenir)
  prim: { izinler: ["prim.yaz", "alan.ucret"], uzantilar: ["xlsx"], firmaGerekli: false },   // aylık prim dosyası (bütün firmalar)
  belgeOku: { izinler: ["belgeoku.yaz", "alan.tc", "alan.ucret"], uzantilar: ["xlsx", "xlsm", "xls", "csv", "tsv", "txt", "pdf", "png", "jpg", "jpeg"], firmaGerekli: false },   // Belge Okuyucu (hedef ekranın yazma izni onayda ayrıca aranır)
  org: { izinler: ["org.yaz"], uzantilar: ["xlsx"], firmaGerekli: false },                 // Organizasyon Excel içe aktarma (grup geneli ya da firma bazlı)
  isa: { izinler: ["isa.yaz"], uzantilar: ["xlsx"], firmaGerekli: false },                 // İş analizi Excel içe aktarma (grup geneli ya da firma bazlı)
  "norm-kadro": { izinler: ["puantaj.yaz", "lokasyon.oku"], uzantilar: ["xlsx"], firmaGerekli: false }, // Norm Kadro hedef aktarımı (firma erişimi satırdan denetlenir)
  icraGecmis: { izinler: ["hukuk.yaz", "alan.ucret"], uzantilar: ["xlsx", "xls"], firmaGerekli: false, sinir: 64 * 1024 * 1024 },   // haciz takip Excel'i (ay ay kesinti geçmişi)
  icraKapama: { izinler: ["hukuk.yaz"], uzantilar: ["pdf", "png", "jpg", "jpeg", "docx"], firmaGerekli: false },   // icra kapama yazısı
  logo: { izinler: ["parametre.yaz"], uzantilar: ["png", "jpg", "jpeg"], firmaGerekli: true },         // firma marka kiti
};

function imzaDogru(imza: Imza, b: Buffer): boolean {
  switch (imza) {
    case "zip": return b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) ;
    case "ole": return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    case "pdf": return b.subarray(0, 5).toString("latin1") === "%PDF-";
    case "png": return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "jpg": return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "metin": {
      const bas = b.subarray(0, Math.min(b.length, 8192));
      return !bas.includes(0) && !(bas[0] === 0x4d && bas[1] === 0x5a) && !(bas[0] === 0x7f && bas[1] === 0x45);   // NUL yok; MZ (exe) / ELF değil
    }
  }
}
/** Dosya adı: yalnız son bileşen, denetim/boşluk dışı karakterler, en çok 120 karakter. */
export function dosyaAdiTemizle(ad: string): string {
  const t = basename(ad.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").trim().slice(0, 120);
  return t && t !== "." && t !== ".." ? t : "dosya";
}

const sorguSema = z.object({
  amac: z.enum(Object.keys(AMACLAR) as [string, ...string[]]),
  ad: z.string().min(1).max(300),
  firmaId: z.coerce.number().int().positive().optional(),
});

export async function govdeOku(c: Ctx, sinir: number): Promise<Buffer> {
  const uzunluk = Number(c.istek.headers["content-length"]);
  if (!Number.isFinite(uzunluk) || uzunluk <= 0) throw new HttpHatasi(411, "uzunluk-gerekli", "Content-Length gerekli (parçalı aktarım kabul edilmez)");
  if (uzunluk > sinir) throw new HttpHatasi(413, "dosya-cok-buyuk", `En çok ${sinir / 1024 / 1024} MB yüklenebilir`);
  const parcalar: Buffer[] = []; let n = 0;
  for await (const p of c.istek) {
    n += (p as Buffer).length;
    if (n > sinir || n > uzunluk) throw new HttpHatasi(413, "dosya-cok-buyuk", `En çok ${sinir / 1024 / 1024} MB yüklenebilir`);
    parcalar.push(p as Buffer);
  }
  if (n !== uzunluk) throw new HttpHatasi(400, "eksik-govde", "Gövde uzunluğu bildirilenle uyuşmuyor");
  return Buffer.concat(parcalar);
}

export async function yuklemeTemizle(db: Havuz): Promise<number> {
  return (await db.query("DELETE FROM yukleme WHERE son_kullanma < now()")).rowCount ?? 0;
}

/** Yüklenen dosyanın sahibi (ya da kullanıcı yöneticisi) ve amaç eşleşmesiyle kaydını döndürür; aksi 404. */
export async function yuklemeGetir(db: Havuz, k: Kimlik, id: number, amac: string): Promise<{ id: number; firma_id: number | null; dosya_adi: string; uzanti: string; icerik: Buffer }> {
  const r = (await db.query("SELECT id, kullanici_id, firma_id, amac, dosya_adi, uzanti, icerik FROM yukleme WHERE id = $1 AND son_kullanma > now()", [id])).rows[0];
  if (!r || r.amac !== amac || (Number(r.kullanici_id) !== k.kullaniciId && !izinVar(k, "kullanici.yonet")) || (r.firma_id !== null && !firmaErisimi(k, Number(r.firma_id)))) {
    throw new HttpHatasi(404, "bulunamadi", "Yüklenen dosya bulunamadı ya da süresi doldu");
  }
  return r;
}

/** İşçiye verilecek geçici dosya; `bitir()` mutlaka çağrılmalı (klasörü siler). */
export async function geciciDosya(db: Havuz, k: Kimlik, id: number, amac: string): Promise<{ yol: string; dosyaAdi: string; bitir: () => Promise<void> }> {
  const y = await yuklemeGetir(db, k, id, amac);
  const klasor = join(tmpdir(), `hr-yukleme-${randomUUID()}`);
  await mkdir(klasor, { mode: 0o700 });
  const yol = join(klasor, `dosya.${y.uzanti}`);
  await writeFile(yol, y.icerik, { mode: 0o600 });
  return { yol, dosyaAdi: y.dosya_adi, bitir: () => rm(klasor, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => undefined) };   // iptalde işçi dosyayı henüz bırakmamış olabilir (Windows kilidi): tekrar dener, hata fırlatmaz
}

async function yukle(c: Ctx): Promise<void> {
  const k = c.kimlik!;
  const g = sorguSema.safeParse(Object.fromEntries(c.sorgu));
  if (!g.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz parametre: ${g.error.issues[0]?.path.join(".") ?? "?"}`);
  const { amac, ad, firmaId } = g.data;
  const tanim = AMACLAR[amac]!;
  for (const iz of tanim.izinler) if (!izinVar(k, iz)) throw new HttpHatasi(403, "izin-yok", `Bu yükleme için izniniz yok (${iz})`);
  if (tanim.firmaGerekli && !firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "firmaId gerekli");
  if (firmaId) c.firmaKontrol(firmaId);
  if (firmaId) {
    if (!(await c.db.query("SELECT 1 FROM firma WHERE id = $1", [firmaId])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  }
  const temiz = dosyaAdiTemizle(ad);
  const uzanti = (/\.([A-Za-z0-9]{1,5})$/.exec(temiz)?.[1] ?? "").toLowerCase();
  if (!tanim.uzantilar.includes(uzanti)) throw new HttpHatasi(415, "dosya-turu-desteklenmiyor", `Bu amaç için yalnız ${tanim.uzantilar.join(", ")} yüklenebilir`);
  // sınırlar gövde okunmadan önce denetlenir
  await yuklemeTemizle(c.db);
  const q = (await c.db.query<{ aktif: number; saat: number }>(
    "SELECT count(*)::int AS aktif, count(*) FILTER (WHERE olusturma > now() - interval '1 hour')::int AS saat FROM yukleme WHERE kullanici_id = $1", [k.kullaniciId])).rows[0]!;
  if (q.aktif >= KULLANICI_BASINA_EN_COK || q.saat >= SAAT_BASINA_EN_COK) throw new HttpHatasi(429, "cok-istek", "Çok fazla yükleme; birkaç saat bekleyin ya da eski yüklemeleri silin");
  const b = await govdeOku(c, tanim.sinir ?? YUKLEME_BOYUT_SINIRI);
  if (!imzaDogru(UZANTI_IMZA[uzanti]!, b)) throw new HttpHatasi(415, "dosya-icerigi-uyusmuyor", "Dosya içeriği uzantısıyla uyuşmuyor");
  const sha = createHash("sha256").update(b).digest("hex");
  const id = Number((await c.db.query<{ id: number }>(
    "INSERT INTO yukleme (kullanici_id, firma_id, amac, dosya_adi, uzanti, boyut, sha256, icerik) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
    [k.kullaniciId, firmaId ?? null, amac, temiz, uzanti, b.length, sha, b])).rows[0]!.id);
  await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "yukleme", kayitId: id, olay: "DOSYA_YUKLENDI", yeni: { amac, uzanti, boyut: b.length, sha256: sha, firmaId: firmaId ?? null }, ip: c.ip });
  jsonYanit(c.yanit, 201, { id, amac, dosyaAdi: temiz, boyut: b.length, sha256: sha });
}

export const yuklemeRotalari: Rota[] = [
  { yontem: "POST", desen: "/api/yukle", yurut: yukle },
  {
    yontem: "DELETE", desen: "/api/yukle/:id",
    async yurut(c) {
      const k = c.kimlik!; const id = Number(c.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) throw new HttpHatasi(400, "gecersiz-girdi", "Geçersiz kimlik");
      const r = (await c.db.query("SELECT kullanici_id, firma_id, amac FROM yukleme WHERE id = $1", [id])).rows[0];
      if (!r || (Number(r.kullanici_id) !== k.kullaniciId && !izinVar(k, "kullanici.yonet")) || (r.firma_id !== null && !firmaErisimi(k, Number(r.firma_id)))) throw new HttpHatasi(404, "bulunamadi", "Yüklenen dosya bulunamadı");
      await c.db.query("DELETE FROM yukleme WHERE id = $1", [id]);
      await denetimYaz(c.db, { kullanici: k.kullaniciAdi, tablo: "yukleme", kayitId: id, olay: "DOSYA_SILINDI", yeni: { amac: r.amac }, ip: c.ip });
      jsonYanit(c.yanit, 200, { sonuc: null });
    },
  },
  {
    yontem: "GET", desen: "/api/yukle",
    async yurut(c) {
      const k = c.kimlik!;
      const r = await c.db.query("SELECT id, firma_id, amac, dosya_adi, boyut, olusturma, son_kullanma FROM yukleme WHERE kullanici_id = $1 AND son_kullanma > now() ORDER BY id DESC LIMIT 100", [k.kullaniciId]);
      jsonYanit(c.yanit, 200, { yuklemeler: r.rows.filter((x) => x.firma_id === null || firmaErisimi(k, Number(x.firma_id))).map((x) => ({ id: Number(x.id), firmaId: x.firma_id === null ? null : Number(x.firma_id), amac: x.amac, dosyaAdi: x.dosya_adi, boyut: Number(x.boyut), olusturma: x.olusturma, sonKullanma: x.son_kullanma })) });
    },
  },
];

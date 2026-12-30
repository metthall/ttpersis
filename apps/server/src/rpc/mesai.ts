/**
 * Mesai Hesabı kanalları (`mesai:ay`, `mesai:donemler`, `mesai:kurallarKaydet`, `mesai:depoyaYaz`, `mesai:mahsup`, `mesai:ozelKuralKaydet|Sil`, `mesai:kapat|ac`).
 * Kurallar packages/db/src/mesai.ts ile aynıdır: tutar = net aylık / 225 × saat × çarpan; ay bitmeden hesap yok; hafta tatili (Hİ) çalışması hesap dışı.
 * Yalnız sunucuda olanlar: PDKS'den resmi tatil saati (`tatilOtomatik`, varsayılan kapalı), ÖZEL biçimin kişisel kuralı, ay kapanışı.
 * Resmi tatil saati norm süreyle sınırlıdır; normu aşan kısım zaten fazla saattir, iki kez sayılmaz.
 * AÇIK: İş K. 47 tatilde çalışılan güne "bir günlük ücret" der; projede saatle orantılı ödenir. Arife yarım günleri takvimde yok, sayılmaz.
 * Tutar ücret bilgisi taşıdığından `alan.ucret` gerekir. AÇIK (sunucuya taşınmadı): (Excel işleme ve Onayla → bordroya artık mesai-excel.ts içinde.)
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { ayHesapla, gunHesapla } from "@bordro/db/puantaj-hesap";
import type { BordroSatiri, MesaiAyi, MesaiBicimi, MesaiKaynagi, MesaiKurallari, MesaiOzelKural, PuantajAyKisi, PuantajGun } from "@bordro/db/tipler";
import { tatilMi } from "@bordro/db/tatil";
import { z } from "zod";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, type Kimlik } from "../kimlik.js";
import { puantajKanallari } from "./puantaj.js";

export const FM_ODEMESI = "FAZLA MESAİ";
export const VARSAYILAN: MesaiKurallari = { fazlaSaatYuzde: 150, resmiTatilYuzde: 100 };
const KURAL_ANAHTARI = "mesai.kurallar";
const HAFTA_TATILI = "Hİ";
const AYLIK_SAAT = 225;
const DEPOLU: ReadonlySet<MesaiBicimi> = new Set(["ÜCRET", "İZİN"]);
const BICIM_ADI: Record<MesaiBicimi, string> = { "ÜCRET": "Ücret", "İZİN": "İzin", ALMAZ: "Mesai almaz", "ÖZEL": "Kişiye özel" };

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};
const id = z.number().int().positive();
const donemT = z.tuple([id, z.number().int().min(2000).max(2100), z.number().int().min(1).max(12)]);
const ZAMAN = (a: string) => `to_char(${a} AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI:SS')`;

/** Tam sayı işlemle: yarım kuruş yukarı. */
export function mesaiTutari(netAylikKurus: number, dk: number, carpanYuzde = VARSAYILAN.fazlaSaatYuzde): number {
  if (netAylikKurus <= 0 || dk <= 0 || carpanYuzde <= 0) return 0;
  const pay = BigInt(netAylikKurus) * BigInt(dk) * BigInt(carpanYuzde);
  const payda = BigInt(AYLIK_SAAT) * 60n * 100n;
  return Number((pay * 2n + payda) / (payda * 2n));
}
export const ayBitti = (yil: number, ay: number, bugun: Date) => bugun.getTime() >= new Date(yil, ay, 1).getTime();
export const netAylik = (b: BordroSatiri | undefined): number | null => (b && b.tahakkukSekli === "NET" && b.ucretKurus ? b.ucretKurus * (b.ucretSekli === "GÜNLÜK" ? 30 : 1) : null);

export async function kurallariOku(q: Havuz | Istemci): Promise<MesaiKurallari> {
  const r = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [KURAL_ANAHTARI])).rows[0];
  return { ...VARSAYILAN, ...(r ? (JSON.parse(r.deger) as Partial<MesaiKurallari>) : {}) };
}

interface KuralSatiri { personel_id: number; baslangic: string; tur: MesaiOzelKural["tur"]; fazla_yuzde: number | null; tatil_yuzde: number | null; ust_sinir_dk: number | null; sabit_kurus: number | null; aciklama: string | null }

const ayKilidi = (q: Havuz | Istemci, firmaId: number, yil: number, ay: number) => q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mesai|${firmaId}|${yil}|${ay}`]);
/** Özel kural birden çok ayı etkiler: kural yazma ve ay kapatma firma başına sıraya girer (kapatmada önce bu, sonra ay kilidi). */
const kuralKilidi = (q: Istemci, firmaId: number) => q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mesai-kural|${firmaId}`]);
/** Kapalı mesai ayına yazan her işlem bunu YAZMA İŞLEMİNİN İÇİNDE çağırır: kapatma ile aynı kilidi alır, işlem bitene kadar ay kapatılamaz. */
export async function mesaiAyiAcik(q: Havuz | Istemci, firmaId: number, yil: number, ay: number): Promise<void> {
  await ayKilidi(q, firmaId, yil, ay);
  if ((await q.query("SELECT 1 FROM mesai_kapanis WHERE firma_id = $1 AND yil = $2 AND ay = $3", [firmaId, yil, ay])).rows.length) throw new HttpHatasi(409, "mesai-ay-kapali", "Bu mesai ayı kapatılmış; önce ayı yeniden açın");
}

interface DepoSatiri { id: number; personel_id: number; yil: number; ay: number; tur: "EKSİ" | "MAHSUP"; dk: number }
interface ExcelSatiri { personel_id: number; fazla_dk: number; tatil_dk: number; tutar_kurus: number | null }
interface OnaySatiri { personel_id: number; kaynak: MesaiKaynagi; fazla_dk: number; tatil_dk: number; tutar_kurus: number; zaman: string; kullanici: string }

function kisileriBirlestir(kisiler: PuantajAyKisi[]): PuantajAyKisi[] {
  const sonuc = new Map<string, PuantajAyKisi>();
  for (const k of kisiler) {
    const anahtar = k.personelId === null ? `k${k.kisiId}` : String(k.personelId);
    const o = sonuc.get(anahtar);
    if (!o) sonuc.set(anahtar, { ...k, gunler: [...k.gunler] });
    else o.gunler = o.gunler.map((g, i) => g ?? k.gunler[i] ?? null);
  }
  return [...sonuc.values()];
}

export async function mesaiAyiHesapla(db: Havuz | Istemci, k: Kimlik, firmaId: number, yil: number, ay: number, bugun = new Date()): Promise<MesaiAyi> {
  const p = await puantajKanallari.ay(db as Havuz, k, [firmaId, yil, ay]);
  const bordroVerisi = await bordroGetir(db, firmaId, yil, ay);
  const bordroKilitli = bordroVerisi.durum === "KİLİTLİ";
  const exceller = new Map((await db.query<ExcelSatiri>(
    "SELECT e.personel_id, e.fazla_dk, e.tatil_dk, e.tutar_kurus FROM mesai_excel e JOIN personel p ON p.id = e.personel_id WHERE p.firma_id = $1 AND e.yil = $2 AND e.ay = $3",
    [firmaId, yil, ay])).rows.map((e) => [Number(e.personel_id), e]));
  const kapanis = (await db.query<{ kullanici: string; zaman: string; kurallar: string }>(`SELECT kurallar, kullanici, ${ZAMAN("zaman")} AS zaman FROM mesai_kapanis WHERE firma_id = $1 AND yil = $2 AND ay = $3`, [firmaId, yil, ay])).rows[0];
  const kurallar: MesaiKurallari = kapanis ? { ...VARSAYILAN, ...(JSON.parse(kapanis.kurallar) as Partial<MesaiKurallari>) } : await kurallariOku(db);
  const sonuc: MesaiAyi = { yil, ay, bitti: ayBitti(yil, ay, bugun), bordroKilitli, kurallar, ...(kapanis ? { kapanis: { kullanici: kapanis.kullanici, zaman: kapanis.zaman } } : {}), excelAdet: exceller.size, satirlar: [] };
  if (!sonuc.bitti) return sonuc;
  const onaylar = new Map((await db.query<OnaySatiri>(
    `SELECT o.personel_id, o.kaynak, o.fazla_dk, o.tatil_dk, o.tutar_kurus, ${ZAMAN("o.zaman")} AS zaman, o.kullanici
       FROM mesai_onay o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = $1 AND o.yil = $2 AND o.ay = $3`, [firmaId, yil, ay])).rows.map((o) => [Number(o.personel_id), o]));
  if (!p.kisiler.length && !exceller.size && !onaylar.size) return sonuc;

  const bordro = new Map(bordroVerisi.satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
  const kartlar = new Map((await db.query<{ id: number; ad: string; sicil_no: string | null; mesai_bicimi: MesaiBicimi; lokasyon: string | null; sube: string | null }>(
    `SELECT p.id, p.ad || ' ' || p.soyad AS ad, p.sicil_no, p.mesai_bicimi, l.ad AS lokasyon, s.ad AS sube
       FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN sube s ON s.id = p.sube_id WHERE p.firma_id = $1`, [firmaId])).rows.map((x) => [Number(x.id), x]));
  const kayitlar = (await db.query<DepoSatiri>(
    "SELECT d.id, d.personel_id, d.yil, d.ay, d.tur, d.dk FROM mesai_depo d JOIN personel p ON p.id = d.personel_id WHERE p.firma_id = $1", [firmaId])).rows
    .map((d) => ({ ...d, personel_id: Number(d.personel_id) }));

  const ozelKurallar = new Map((await db.query<KuralSatiri>(
    `SELECT DISTINCT ON (o.personel_id) o.personel_id, to_char(o.baslangic, 'YYYY-MM') AS baslangic, o.tur, o.fazla_yuzde, o.tatil_yuzde, o.ust_sinir_dk, o.sabit_kurus, o.aciklama
       FROM mesai_ozel_kural o JOIN personel p ON p.id = o.personel_id
      WHERE p.firma_id = $1 AND o.baslangic <= make_date($2::int, $3::int, 1) ORDER BY o.personel_id, o.baslangic DESC`, [firmaId, yil, ay])).rows.map((o): [number, MesaiOzelKural] => [Number(o.personel_id), {
    baslangic: o.baslangic, tur: o.tur, fazlaYuzde: o.fazla_yuzde, tatilYuzde: o.tatil_yuzde, ustSinirDk: o.ust_sinir_dk, sabitKurus: o.sabit_kurus === null ? null : Number(o.sabit_kurus), aciklama: o.aciklama,
  }]));
  const gunTarihi = (i: number) => `${yil}-${String(ay).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;

  const kisiler = kisileriBirlestir(p.kisiler);
  const mevcut = new Set(kisiler.map((x) => x.personelId).filter((v): v is number => v !== null));
  for (const pid of new Set([...exceller.keys(), ...onaylar.keys()])) {
    if (mevcut.has(pid)) continue;
    const kart = kartlar.get(pid);
    if (!kart) continue;
    kisiler.push({ kisiId: -pid, sicil: kart.sicil_no ?? "", ad: kart.ad, lokasyon: kart.lokasyon ?? bordro.get(pid)?.lokasyonAdi ?? null, gorev: null, personelId: pid, personelAd: kart.ad, gunler: [] });
  }

  for (const kisi of kisiler) {
    const kart = kisi.personelId === null ? undefined : kartlar.get(kisi.personelId);
    const tatilde = (g: PuantajGun | null) => !!g && g.kod === HAFTA_TATILI && !!(g.giris || g.cikis);
    const gunler = kisi.gunler.filter((g) => !tatilde(g));
    const a = ayHesapla(gunler, p.kurallar);
    const htDk = kisi.gunler.filter(tatilde).reduce((t, g) => t + (gunHesapla(g!, p.kurallar).sureDk ?? 0), 0);
    const bekleyenKirpma = gunler.filter((g) => g && !g.kirpma && gunHesapla(g, p.kurallar).kirpFarkDk > 0).length;
    const kendi = kart ? kayitlar.filter((d) => d.personel_id === kart.id) : [];
    const buAy = (tur: DepoSatiri["tur"]) => kendi.find((d) => d.yil === yil && d.ay === ay && d.tur === tur)?.dk ?? 0;
    const bakiyeDk = kendi.reduce((t, d) => t + (d.tur === "EKSİ" ? d.dk : -d.dk), 0);
    const bicim = kart?.mesai_bicimi ?? null;
    const arti = Math.max(0, a.mesaiDk);
    const mahsupDk = buAy("MAHSUP");
    const ozel = kart && bicim === "ÖZEL" ? ozelKurallar.get(kart.id) ?? null : null;
    const carpanli = ozel?.tur === "ÇARPAN" ? ozel : null;
    const pdksOdenecekDk = bicim === "ÜCRET" ? Math.max(0, arti - mahsupDk) : carpanli ? Math.min(arti, carpanli.ustSinirDk ?? arti) : 0;
    const pdksTatilDk = kurallar.tatilOtomatik && (bicim === "ÜCRET" || carpanli) ? kisi.gunler.reduce((t, g, i) => {
      if (!g || tatilde(g) || !tatilMi(gunTarihi(i))) return t;
      const s = gunHesapla(g, p.kurallar);
      return s.calisilan ? t + Math.max(0, Math.min(s.normDk, s.sureDk! - s.molaDk)) : t;
    }, 0) : 0;
    const fazlaYuzde = carpanli?.fazlaYuzde ?? kurallar.fazlaSaatYuzde, tatilYuzde = carpanli?.tatilYuzde ?? kurallar.resmiTatilYuzde;
    const b = kart ? bordro.get(kart.id) : undefined;
    const netAylikKurus = netAylik(b);
    const excel = kart ? exceller.get(kart.id) : undefined;
    const kaynak: MesaiKaynagi = excel ? "EXCEL" : "PDKS";
    const odenecekDk = excel ? excel.fazla_dk : pdksOdenecekDk;
    const tatilDk = excel ? excel.tatil_dk : pdksTatilDk;
    const excelTutarMi = !!excel && excel.tutar_kurus !== null;
    let tutarKurus = 0;
    if (excel) {
      tutarKurus = excel.tutar_kurus !== null ? excel.tutar_kurus
        : (netAylikKurus === null ? 0 : mesaiTutari(netAylikKurus, excel.fazla_dk, kurallar.fazlaSaatYuzde) + mesaiTutari(netAylikKurus, excel.tatil_dk, kurallar.resmiTatilYuzde)); // Excel sonucunda genel çarpan (önizlemeyle aynı)
    } else if (ozel?.tur === "SABİT") tutarKurus = a.cg > 0 ? ozel.sabitKurus! : 0; // o ay hiç çalışmadıysa sabit tutar önerilmez
    else tutarKurus = netAylikKurus === null ? 0 : mesaiTutari(netAylikKurus, odenecekDk, fazlaYuzde) + mesaiTutari(netAylikKurus, tatilDk, tatilYuzde);

    const uyarilar: string[] = [];
    if (!kart) uyarilar.push("Kartla eşleşmemiş");
    else if (!b) uyarilar.push("Bu ayın bordrosunda yok");
    else if (!excelTutarMi && !(ozel?.tur === "SABİT" && !excel)) {
      if (b.tahakkukSekli !== "NET") uyarilar.push("Brüt ücretli: tutar hesaplanmadı");
      else if (!b.ucretKurus) uyarilar.push("Kartta ücret yok");
    }
    if (excel && bicim && bicim !== "ÜCRET" && tutarKurus > 0) uyarilar.push(`Kartta mesai biçimi ${BICIM_ADI[bicim]} (Excel değeri esas alındı)`);
    if (!excel && carpanli?.ustSinirDk != null && arti > carpanli.ustSinirDk) uyarilar.push(`Üst sınır nedeniyle ${Math.floor((arti - carpanli.ustSinirDk) / 60)}:${String((arti - carpanli.ustSinirDk) % 60).padStart(2, "0")} saat ödenmiyor`);
    const eksiDk = bicim && DEPOLU.has(bicim) ? Math.max(0, -a.mesaiDk) : 0;
    const depoEksiDk = buAy("EKSİ");
    if (mahsupDk > arti) uyarilar.push("Mahsup bu ayın artı saatinden büyük");
    const bordroTutarKurus = b?.puantaj.odemeler[FM_ODEMESI] ?? 0;
    const o = kart ? onaylar.get(kart.id) : undefined;
    const onay = o ? {
      kaynak: o.kaynak, fazlaDk: o.fazla_dk, tatilDk: o.tatil_dk, tutarKurus: o.tutar_kurus, zaman: o.zaman, kullanici: o.kullanici,
      degisti: o.tutar_kurus !== tutarKurus || o.kaynak !== kaynak || o.fazla_dk !== odenecekDk || o.tatil_dk !== tatilDk,
    } : null;
    if (onay && onay.tutarKurus !== bordroTutarKurus) uyarilar.push("Bordrodaki FAZLA MESAİ tutarı onaydan farklı");
    sonuc.satirlar.push({
      anahtar: kisi.personelId === null ? `k${kisi.kisiId}` : String(kisi.personelId),
      personelId: kart ? kart.id : null, sicil: kart?.sicil_no ?? kisi.sicil, ad: kart?.ad ?? kisi.ad, lokasyon: kisi.lokasyon, subeAd: kart?.sube ?? null, kartLokasyonAd: kart?.lokasyon ?? null,
      bicim, kaynak, cg: a.cg, csDk: a.csDk, normDk: a.normDk, molaDk: a.molaDk, mesaiDk: a.mesaiDk, htDk,
      mahsupDk, odenecekDk, tatilDk, excelTutarMi, netAylikKurus, tutarKurus, bordroTutarKurus, onay,
      bakiyeDk, eksiDk, depoEksiDk, eksikBasim: a.eksikBasim, bekleyenKirpma, uyarilar,
      ...(bicim === "ÖZEL" ? { ozelKural: ozel } : {}),
    });
  }
  sonuc.satirlar.sort((x, y) => (x.lokasyon ?? "").localeCompare(y.lokasyon ?? "", "tr") || x.ad.localeCompare(y.ad, "tr"));
  return sonuc;
}

/** Depo sonradan eksiye düşmesin: düşülen saat biriken eksiden büyük olamaz. */
async function bakiyeKontrol(q: Istemci, personelId: number): Promise<void> {
  const b = Number((await q.query<{ b: number | null }>("SELECT SUM(CASE tur WHEN 'EKSİ' THEN dk ELSE -dk END) AS b FROM mesai_depo WHERE personel_id = $1", [personelId])).rows[0]?.b ?? 0);
  if (b < 0) {
    const ad = (await q.query<{ ad: string }>("SELECT ad || ' ' || soyad AS ad FROM personel WHERE id = $1", [personelId])).rows[0]?.ad;
    throw new HttpHatasi(409, "depo-asimi", `${ad}: depodan yapılan mahsup biriken eksi saati aşıyor; önce mahsubu geri alın`);
  }
}

async function depoYaz(q: Istemci, k: Kimlik, ip: string | null, personelId: number, yil: number, ay: number, tur: DepoSatiri["tur"], dk: number): Promise<boolean> {
  const eski = (await q.query<DepoSatiri>("SELECT id, personel_id, yil, ay, tur, dk FROM mesai_depo WHERE personel_id = $1 AND yil = $2 AND ay = $3 AND tur = $4", [personelId, yil, ay, tur])).rows[0];
  if ((eski?.dk ?? 0) === dk) return false;
  if (!dk) {
    await q.query("DELETE FROM mesai_depo WHERE id = $1", [eski!.id]);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_depo", kayitId: Number(eski!.id), islem: "SİL", eski, ip });
    return true;
  }
  const yeni = { personel_id: personelId, yil, ay, tur, dk };
  const r = await q.query<{ id: number }>(
    `INSERT INTO mesai_depo (personel_id, yil, ay, tur, dk, kullanici) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (personel_id, yil, ay, tur) DO UPDATE SET dk = EXCLUDED.dk, kullanici = EXCLUDED.kullanici, zaman = now() RETURNING id`,
    [personelId, yil, ay, tur, dk, k.kullaniciAdi]);
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_depo", kayitId: Number(r.rows[0]!.id), islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni, ip });
  return true;
}

export const mesaiKanallari = {
  async ay(db: Havuz, k: Kimlik, a: unknown[]): Promise<MesaiAyi> {
    const [firmaId, yil, ay] = dogrula(donemT, a);
    firmaKapisi(k, firmaId);
    return mesaiAyiHesapla(db, k, firmaId, yil, ay);
  },
  async donemler(db: Havuz, k: Kimlik, a: unknown[]): Promise<string[]> {
    const [firmaId] = dogrula(z.tuple([id]), a);
    firmaKapisi(k, firmaId);
    const diger = (await db.query<{ d: string }>(
      `SELECT DISTINCT to_char(make_date(x.yil, x.ay, 1), 'YYYY-MM') AS d FROM (
         SELECT yil, ay, personel_id FROM mesai_excel UNION ALL SELECT yil, ay, personel_id FROM mesai_onay) x
        JOIN personel p ON p.id = x.personel_id WHERE p.firma_id = $1`, [firmaId])).rows.map((r) => r.d);
    return [...new Set([...(await puantajKanallari.donemlerOku(db, firmaId)), ...diger])].sort();
  },
  async kurallarKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [g] = dogrula(z.tuple([z.object({ fazlaSaatYuzde: z.number().int().min(1).max(500), resmiTatilYuzde: z.number().int().min(1).max(500), tatilOtomatik: z.boolean().optional() })]), a);
    await islem(db, async (q) => {
      const eski = await kurallariOku(q);
      // Alanı göndermeyen ekran ayarı değiştirmez
      const otomatik = g.tatilOtomatik ?? eski.tatilOtomatik;
      const temiz: MesaiKurallari = { fazlaSaatYuzde: g.fazlaSaatYuzde, resmiTatilYuzde: g.resmiTatilYuzde, ...(otomatik ? { tatilOtomatik: true } : {}) };
      await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [KURAL_ANAHTARI, JSON.stringify(temiz)]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "ayar", kayitId: 0, islem: "GÜNCELLE", eski, yeni: temiz, ip });
    });
  },
  /** Ayın eksi saatlerini depoya yazar (yeniden çalıştırılınca günceller). Eksik basımı olan kişi atlanır. */
  async depoyaYaz(db: Havuz, k: Kimlik, a: unknown[], ip: string | null, bugun = new Date()): Promise<{ yazilan: number; atlanan: number }> {
    const [firmaId, yil, ay] = dogrula(donemT, a);
    firmaKapisi(k, firmaId);
    const m = await mesaiAyiHesapla(db, k, firmaId, yil, ay, bugun);
    if (!m.bitti) throw new HttpHatasi(409, "ay-bitmedi", "Ay bitmeden mesai hesaplanmaz");
    return islem(db, async (q) => {
      await mesaiAyiAcik(q, firmaId, yil, ay);
      let yazilan = 0, atlanan = 0;
      for (const s of m.satirlar) {
        if (s.personelId === null) continue;
        if (s.eksikBasim) { if (s.eksiDk !== s.depoEksiDk) atlanan++; continue; }
        let degisti = await depoYaz(q, k, ip, s.personelId, yil, ay, "EKSİ", s.eksiDk);
        if (s.mesaiDk <= 0) degisti = (await depoYaz(q, k, ip, s.personelId, yil, ay, "MAHSUP", 0)) || degisti;
        if (degisti) { await bakiyeKontrol(q, s.personelId); yazilan++; }
      }
      return { yazilan, atlanan };
    });
  },
  /** Elle mahsup: ayın artı saatinden depodaki eksi saati düşer (0 = geri al). */
  async mahsup(db: Havuz, k: Kimlik, a: unknown[], ip: string | null, bugun = new Date()): Promise<void> {
    const [firmaId, personelId, yil, ay, dk] = dogrula(z.tuple([id, id, z.number().int().min(2000).max(2100), z.number().int().min(1).max(12), z.number().int().min(0).max(100000)]), a);
    firmaKapisi(k, firmaId);
    const s = (await mesaiAyiHesapla(db, k, firmaId, yil, ay, bugun)).satirlar.find((x) => x.personelId === personelId);
    if (!s) throw new HttpHatasi(404, "bulunamadi", "Kişinin bu ayda puantajı yok");
    if (dk > 0) {
      if (s.bicim !== "ÜCRET") throw new HttpHatasi(422, "gecersiz-girdi", "Mahsup yalnız mesaisi ücret olarak ödenen personelde yapılır");
      if (dk > s.mesaiDk) throw new HttpHatasi(422, "gecersiz-girdi", "Mahsup bu ayın artı saatinden büyük olamaz");
      if (dk > s.bakiyeDk + s.mahsupDk) throw new HttpHatasi(422, "gecersiz-girdi", "Mahsup depodaki eksi saatten büyük olamaz");
    }
    await islem(db, async (q) => { await mesaiAyiAcik(q, firmaId, yil, ay); await depoYaz(q, k, ip, personelId, yil, ay, "MAHSUP", dk); await bakiyeKontrol(q, personelId); });
  },
  /** Kişiye özel hesap kuralı: verilen aydan başlayarak geçerli. Aynı ay yeniden kaydedilirse güncellenir. */
  async ozelKuralKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [firmaId, personelId, g] = dogrula(z.tuple([id, id, z.object({
      baslangic: ayMetni, tur: z.enum(["ÇARPAN", "SABİT"]), fazlaYuzde: z.number().int().min(1).max(500).nullish(), tatilYuzde: z.number().int().min(1).max(500).nullish(),
      ustSinirDk: z.number().int().min(1).max(30000).nullish(), sabitKurus: z.number().int().positive().max(1_000_000_000_00).nullish(), aciklama: z.string().trim().max(300).nullish(),
    })]), a);
    const carpan = g.tur === "ÇARPAN";
    if (carpan && (g.fazlaYuzde == null || g.tatilYuzde == null)) throw new HttpHatasi(422, "gecersiz-girdi", "Fazla saat ve resmi tatil çarpanlarını girin");
    if (!carpan && g.sabitKurus == null) throw new HttpHatasi(422, "gecersiz-girdi", "Aylık sabit net tutarı girin");
    await ozelKuralYaz(db, k, ip, firmaId, personelId, g.baslangic, {
      tur: g.tur, fazla_yuzde: carpan ? g.fazlaYuzde! : null, tatil_yuzde: carpan ? g.tatilYuzde! : null, ust_sinir_dk: carpan ? g.ustSinirDk ?? null : null, sabit_kurus: carpan ? null : g.sabitKurus!, aciklama: g.aciklama || null,
    });
  },
  async ozelKuralSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [firmaId, personelId, baslangic] = dogrula(z.tuple([id, id, ayMetni]), a);
    await ozelKuralYaz(db, k, ip, firmaId, personelId, baslangic, null);
  },
  async kapat(db: Havuz, k: Kimlik, a: unknown[], ip: string | null, bugun = new Date()): Promise<void> {
    const [firmaId, yil, ay] = dogrula(donemT, a);
    firmaKapisi(k, firmaId);
    if (!ayBitti(yil, ay, bugun)) throw new HttpHatasi(409, "ay-bitmedi", "Ay bitmeden mesai ayı kapatılmaz");
    await islem(db, async (q) => {
      await kuralKilidi(q, firmaId);
      await ayKilidi(q, firmaId, yil, ay);
      const kurallar = JSON.stringify(await kurallariOku(q));
      const r = await q.query<{ id: number }>("INSERT INTO mesai_kapanis (firma_id, yil, ay, kurallar, kullanici) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id", [firmaId, yil, ay, kurallar, k.kullaniciAdi]);
      if (r.rows[0]) await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_kapanis", kayitId: Number(r.rows[0].id), islem: "EKLE", yeni: { firma_id: firmaId, yil, ay, kurallar }, ip });
    });
  },
  async ac(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [firmaId, yil, ay] = dogrula(donemT, a);
    firmaKapisi(k, firmaId);
    await islem(db, async (q) => {
      const eski = (await q.query<{ id: number }>("DELETE FROM mesai_kapanis WHERE firma_id = $1 AND yil = $2 AND ay = $3 RETURNING *", [firmaId, yil, ay])).rows[0];
      if (eski) await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_kapanis", kayitId: Number(eski.id), islem: "SİL", eski, ip });
    });
  },
};

const ayMetni = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, "YYYY-AA olmalı");

/** Kuralı yazar ya da (yeni = null) siler. Kapalı bir ayın hesabını değiştirecek kural reddedilir. */
async function ozelKuralYaz(db: Havuz, k: Kimlik, ip: string | null, firmaId: number, personelId: number, baslangic: string, yeni: Omit<KuralSatiri, "personel_id" | "baslangic"> | null): Promise<void> {
  firmaKapisi(k, firmaId);
  const gun = `${baslangic}-01`;
  await islem(db, async (q) => {
    const p = (await q.query<{ mesai_bicimi: MesaiBicimi }>("SELECT mesai_bicimi FROM personel WHERE id = $1 AND firma_id = $2", [personelId, firmaId])).rows[0];
    if (!p) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
    if (yeni && p.mesai_bicimi !== "ÖZEL") throw new HttpHatasi(422, "gecersiz-girdi", "Kişiye özel hesap yalnız kartında mesai biçimi \"Kişiye özel\" olan personelde girilir");
    await kuralKilidi(q, firmaId);
    const kapali = (await q.query<{ d: string }>("SELECT to_char(make_date(yil, ay, 1), 'MM.YYYY') AS d FROM mesai_kapanis WHERE firma_id = $1 AND make_date(yil, ay, 1) >= $2::date ORDER BY yil, ay LIMIT 1", [firmaId, gun])).rows[0];
    if (kapali) throw new HttpHatasi(409, "mesai-ay-kapali", `${kapali.d} mesai ayı kapalı; bu kural o ayın hesabını değiştirir. Sonraki aydan başlatın ya da ayı yeniden açın`);
    const eski = (await q.query<{ id: number }>("SELECT * FROM mesai_ozel_kural WHERE personel_id = $1 AND baslangic = $2::date FOR UPDATE", [personelId, gun])).rows[0];
    if (!yeni) {
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Kural bulunamadı");
      await q.query("DELETE FROM mesai_ozel_kural WHERE id = $1", [eski.id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_ozel_kural", kayitId: Number(eski.id), islem: "SİL", eski, ip });
      return;
    }
    const kid = Number((await q.query<{ id: number }>(
      `INSERT INTO mesai_ozel_kural (personel_id, baslangic, tur, fazla_yuzde, tatil_yuzde, ust_sinir_dk, sabit_kurus, aciklama, kullanici) VALUES ($1,$2::date,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (personel_id, baslangic) DO UPDATE SET tur = EXCLUDED.tur, fazla_yuzde = EXCLUDED.fazla_yuzde, tatil_yuzde = EXCLUDED.tatil_yuzde, ust_sinir_dk = EXCLUDED.ust_sinir_dk,
         sabit_kurus = EXCLUDED.sabit_kurus, aciklama = EXCLUDED.aciklama, kullanici = EXCLUDED.kullanici, zaman = now() RETURNING id`,
      [personelId, gun, yeni.tur, yeni.fazla_yuzde, yeni.tatil_yuzde, yeni.ust_sinir_dk, yeni.sabit_kurus, yeni.aciklama, k.kullaniciAdi])).rows[0]!.id);
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "mesai_ozel_kural", kayitId: kid, islem: eski ? "GÜNCELLE" : "EKLE", eski, yeni: { personel_id: personelId, baslangic: gun, ...yeni }, ip });
  });
}

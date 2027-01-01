/**
 * Esnek çoklu maaş ödeme listesi ve Ödeme Kodları RPC kanalları (göç 0095).
 * - `odemeKodu:liste|kaydet|sil` — tüm firmalar için ortak sayısal/alfanümerik ödeme kodları (335, 196, 195, HUZ vb.)
 * - `maasOdeme:donem` — SGK şubesine göre sıralı personel listesi, dinamik `gg.aa.yy ödemesi` sütunları, bloke devri, banka kontrolü
 * - `maasOdeme:sutunEkle|sutunSil` — sınırsız sayıda ödeme sütunu; her kayda benzersiz `FNS-<KOD>-<SICIL>-<SIRA4>` işlem kodu
 * - `maasOdeme:bloke` — `YOK` | `KISMI` (erteler) | `TAM` (tüm sonraki sütunları durdurur)
 * - `maasOdeme:kilitle|kilidiAc|finansaGonder` — yalnızca kilitlenen sütun Finans'a tek kalem olarak gönderilir
 */
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { iki } from "@bordro/db/bordro-saf";
import {
  bankaHesapDegerlendir,
  fnsIslemKoduUret,
  ilkOdemedeOtomatikKismiBlokeMi,
  nakilCikisiMi,
  odemeSutunBasligi,
  sutunTutarlariniHesapla,
} from "@bordro/db/maas-odeme-saf";
import { kurusa } from "@bordro/db/para";
import type {
  FinansOdemeDurumu,
  FinansOdemeTuru,
  MaasOdemeBloke,
  MaasOdemeDonemVerisi,
  MaasOdemeGrupOzeti,
  MaasOdemeHucre,
  MaasOdemeKaynagi,
  MaasOdemeSatiri,
  MaasOdemeSutunu,
  OdemeKoduSatiri,
} from "@bordro/db/tipler";
import { z } from "zod";
import { bordroGetir, type BordroCikti } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { arabuluculukBordroDahilKisiler } from "./hukuk.js";
import { odemeMutabakatlari } from '../bordro/odeme-mutabakat.js';

const TARIH_DESENI = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ODEME_KODU_DESENI = /^[A-Z0-9_-]{1,16}$/;

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const tarihGecerliMi = (t: string): boolean => {
  if (!TARIH_DESENI.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
const kodNormalize = (s: string) => s.trim().toUpperCase();
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};

const idT = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const kaynakT = z.enum(["KOK_MAAS", "BORDRO_NET"]);
const blokeT = z.enum(["YOK", "KISMI", "TAM"]);

const odemeKoduGirdiT = z.object({
  id: idT.optional(),
  kod: z.string().min(1).max(16),
  ad: z.string().min(1).max(120),
  bankaIslemTipi: z.string().max(10).nullish(),
  varsayilan: z.boolean().optional(),
  aktif: z.boolean().optional(),
  sira: z.number().int().min(0).max(9999).optional(),
  aciklama: z.string().max(500).nullish(),
});

const sutunEkleGirdiT = z.object({
  firmaId: idT,
  yil: yilT,
  ay: ayT,
  odemeTarihi: z.string().regex(TARIH_DESENI),
  odemeKodu: z.string().min(1).max(16),
  kaynak: kaynakT,
  aciklama: z.string().max(500).nullish(),
});

const blokeGirdiT = z.object({
  sutunId: idT,
  personelIdler: z.array(idT).min(1).max(5000),
  bloke: blokeT,
  neden: z.string().max(300).nullish(),
});

interface OdemeKoduHam {
  id: number | string;
  kod: string;
  ad: string;
  banka_islem_tipi: string | null;
  varsayilan: boolean;
  aktif: boolean;
  sira: number | string;
  aciklama: string | null;
}

interface SutunHam {
  id: number | string;
  firma_id: number | string;
  yil: number | string;
  ay: number | string;
  sira: number | string;
  odeme_tarihi: string;
  odeme_kodu: string;
  odeme_kodu_ad: string;
  banka_islem_tipi: string | null;
  kaynak: MaasOdemeKaynagi;
  baslik: string;
  kilitli: boolean;
  kilit_zamani: Date | string | null;
  kilit_kullanici: string | null;
  finans_odeme_id: number | string | null;
  finans_durum: FinansOdemeDurumu | null;
  finans_odenen_kurus: number | string | null;
  finans_zamani: Date | string | null;
  aciklama: string | null;
}

interface KalemHam {
  id: number | string;
  sutun_id: number | string;
  personel_id: number | string;
  islem_kodu: string;
  bloke: MaasOdemeBloke;
  otomatik_bloke: boolean;
  bloke_nedeni: string | null;
  tutar_kurus: number | string;
}

interface PersonelHam {
  id: number | string;
  sicil_no: string | null;
  tc_kimlik_no: string | null;
  banka_adi: string | null;
  banka_sube_kodu: string | null;
  banka_hesap_no: string | null;
  iban: string | null;
  departman: string | null;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
  lokasyon_kod: string | null;
  lokasyon_ad: string | null;
}

const tarihStr = (v: unknown): string | null => {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
};

/** Sayacı tek SQL ile `adet` kadar artırıp ayrılan ilk sıra numarasını döndürür. */
async function topluSiraAl(q: Sorgulayici, yil: number, ay: number, odemeKodu: string, adet: number): Promise<number> {
  if (adet <= 0) return 0;
  const r = await q.query<{ son_sira: number | string }>(
    `INSERT INTO maas_odeme_sayac (yil, ay, odeme_kodu, son_sira)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (yil, ay, odeme_kodu)
     DO UPDATE SET son_sira = maas_odeme_sayac.son_sira + $4
     RETURNING son_sira`,
    [yil, ay, odemeKodu, adet],
  );
  return Number(r.rows[0]!.son_sira) - adet + 1;
}

async function donemHesapla(
  q: Sorgulayici,
  firmaId: number,
  yil: number,
  ay: number,
  hazirBordro?: BordroCikti,
): Promise<MaasOdemeDonemVerisi> {
  // Tekil işlem bağlantısında (pg.PoolClient) paralel query() çağrısı olmaması için sıralı çalışır
  const bordro = hazirBordro ?? (await bordroGetir(q, firmaId, yil, ay));
  const arabDahil = await arabuluculukBordroDahilKisiler(q, firmaId, yil, ay);
  const donemBlokeleri=new Map((await q.query<{personel_id:number;bloke:boolean}>('SELECT b.personel_id,b.bloke FROM maas_donem_bloke b JOIN personel p ON p.id=b.personel_id WHERE p.firma_id=$1 AND b.yil=$2 AND b.ay=$3',[firmaId,yil,ay])).rows.map(x=>[Number(x.personel_id),x.bloke]));
  const mutabakat=await odemeMutabakatlari(q,firmaId,`${yil}-${iki(ay)}`);
  const personelRes = await q.query<PersonelHam>(
    `SELECT p.id, p.sicil_no, p.tc_kimlik_no, p.banka_adi, p.banka_sube_kodu, p.banka_hesap_no, p.iban,
            p.departman, to_char(p.isten_cikis, 'YYYY-MM-DD') AS isten_cikis, p.cikis_nedeni,
            l.kod AS lokasyon_kod, l.ad AS lokasyon_ad
       FROM personel p
       LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
      WHERE p.firma_id = $1`,
    [firmaId],
  );
  const sutunRes = await q.query<SutunHam>(
    `SELECT s.id, s.firma_id, s.yil, s.ay, s.sira, to_char(s.odeme_tarihi, 'YYYY-MM-DD') AS odeme_tarihi,
            s.odeme_kodu, ok.ad AS odeme_kodu_ad, ok.banka_islem_tipi, s.kaynak, s.baslik,
            s.kilitli, s.kilit_zamani, s.kilit_kullanici, s.finans_odeme_id,
            fo.durum AS finans_durum, fo.odenen_kurus AS finans_odenen_kurus, s.finans_zamani, s.aciklama
       FROM maas_odeme_sutunu s
       JOIN odeme_kodu ok ON ok.kod = s.odeme_kodu
       LEFT JOIN finans_odeme fo ON fo.id = s.finans_odeme_id
      WHERE s.firma_id = $1 AND s.yil = $2 AND s.ay = $3
      ORDER BY s.sira ASC, s.id ASC`,
    [firmaId, yil, ay],
  );

  const sutunIdler = sutunRes.rows.map((s) => Number(s.id));
  const kalemHarita = new Map<string, KalemHam>();
  if (sutunIdler.length > 0) {
    const kalemRes = await q.query<KalemHam>(
      `SELECT id, sutun_id, personel_id, islem_kodu, bloke, otomatik_bloke, bloke_nedeni, tutar_kurus
         FROM maas_odeme_kalemi
        WHERE sutun_id = ANY($1::bigint[])`,
      [sutunIdler],
    );
    for (const k of kalemRes.rows) {
      kalemHarita.set(`${Number(k.sutun_id)}:${Number(k.personel_id)}`, k);
    }
  }

  const personelMap = new Map<number, PersonelHam>();
  for (const p of personelRes.rows) personelMap.set(Number(p.id), p);

  // Bordro satırlarını kişi bazında birleştir (ay içi çift bordro tek ödeme satırında toplanır)
  const gruplar = new Map<number, typeof bordro.satirlar>();
  for (const s of bordro.satirlar) {
    gruplar.set(s.personelId, [...(gruplar.get(s.personelId) ?? []), s]);
  }

  const sutunlar: MaasOdemeSutunu[] = sutunRes.rows.map((s) => ({
    id: Number(s.id),
    firmaId: Number(s.firma_id),
    yil: Number(s.yil),
    ay: Number(s.ay),
    sira: Number(s.sira),
    odemeTarihi: s.odeme_tarihi,
    odemeKodu: s.odeme_kodu,
    odemeKoduAd: s.odeme_kodu_ad,
    bankaIslemTipi: s.banka_islem_tipi,
    kaynak: s.kaynak,
    baslik: s.baslik,
    kilitli: Boolean(s.kilitli),
    kilitZamani: tarihStr(s.kilit_zamani),
    kilitKullanici: s.kilit_kullanici,
    finansOdemeId: s.finans_odeme_id == null ? null : Number(s.finans_odeme_id),
    finansDurum: s.finans_durum ?? null,
    finansOdenenKurus: Number(s.finans_odenen_kurus ?? 0),
    finansZamani: tarihStr(s.finans_zamani),
    aciklama: s.aciklama,
    toplamKurus: 0,
    odenecekKisi: 0,
    kismiBlokeKisi: 0,
    tamBlokeKisi: 0,
    bankaEksikKisi: 0,
  }));
  const sutunMap = new Map(sutunlar.map((s) => [s.id, s]));

  const satirlar: MaasOdemeSatiri[] = [];
  const subeMap = new Map<string, MaasOdemeGrupOzeti>();
  const bankaMap = new Map<string, MaasOdemeGrupOzeti>();

  let toplamBordroNetKurus = 0;
  let toplamOdemeKurus = 0;
  let toplamKalanNetKurus = 0;
  let bankaEksikKisi = 0;
  let bankaEksikKurus = 0;
  let tamBlokeKisi = 0;
  let kismiBlokeKisi = 0;
  let arabuluculukHaricKisi = 0;

  for (const [personelId, grup] of gruplar) {
    const son = grup.find((x) => x.istihdamId === null) ?? grup.at(-1)!;
    const p = personelMap.get(personelId);
    const arabuluculuk = arabDahil.has(personelId);
    const donemBlokesi=donemBlokeleri.get(personelId)??Boolean(p?.isten_cikis?.startsWith(`${yil}-${iki(ay)}`)&&!nakilCikisiMi(p?.cikis_nedeni));

    const sonNetKurus = grup.reduce((t, s) => t + (s.sonuc ? kurusa(String(s.sonuc.netOdenecek)) : 0), 0);
    let ekOdemeNetKurus = 0;
    for (const s of grup) {
      const kalemler = (s.sonuc?.kalemler as Array<{ net?: string }> | undefined) ?? [];
      for (const kl of kalemler) {
        if (kl.net != null) {
          const kr = kurusa(String(kl.net));
          if (kr > 0) ekOdemeNetKurus += kr;
        }
      }
    }
    const bordroNetKurus = arabuluculuk ? 0 : Math.max(0, sonNetKurus);
    const kokMaasNetKurus = arabuluculuk ? 0 : Math.max(0, bordroNetKurus - ekOdemeNetKurus);

    const hesap = sutunTutarlariniHesapla({
      bordroNetKurus,
      kokMaasNetKurus,
      arabuluculuk,
      sutunlar: sutunlar.map((st) => {
        const kl = kalemHarita.get(`${st.id}:${personelId}`);
        return {
          sutunId: st.id,
          kaynak: st.kaynak,
          kilitli: st.kilitli,
          bloke: !st.kilitli&&donemBlokesi?'TAM':kl?.bloke ?? "YOK",
          kayitliTutarKurus: Number(kl?.tutar_kurus ?? 0),
        };
      }),
    });

    const hucreler: Record<number, MaasOdemeHucre> = {};
    let kisiTamBloke = false;
    let kisiKismiBloke = false;

    for (const h of hesap.hucreler) {
      const kl = kalemHarita.get(`${h.sutunId}:${personelId}`);
      const st = sutunMap.get(h.sutunId)!;
      hucreler[h.sutunId] = {
        sutunId: h.sutunId,
        islemKodu: kl?.islem_kodu ?? null,
        bloke: kl?.bloke ?? "YOK",
        etkinBloke: h.etkinBloke,
        otomatikBloke: Boolean(kl?.otomatik_bloke),
        blokeNedeni: kl?.bloke_nedeni ?? null,
        tutarKurus: h.tutarKurus,
      };
      st.toplamKurus += h.tutarKurus;
      if (h.tutarKurus > 0) st.odenecekKisi++;
      if (!arabuluculuk && h.etkinBloke === "KISMI") { st.kismiBlokeKisi++; kisiKismiBloke = true; }
      if (!arabuluculuk && (h.etkinBloke === "TAM" || h.etkinBloke === "TAM_DEVAM")) { st.tamBlokeKisi++; kisiTamBloke = true; }
    }

    const banka = bankaHesapDegerlendir({
      bankaAdi: p?.banka_adi,
      subeKodu: p?.banka_sube_kodu,
      hesapNo: p?.banka_hesap_no,
      iban: p?.iban,
    });
    const bankaSorunlu = banka.durum === "EKSIK" || banka.durum === "HATALI";
    const istenCikis = p?.isten_cikis ?? son.istenCikis ?? null;
    const cikisNedeni = p?.cikis_nedeni ?? son.cikisNedeni ?? null;

    toplamBordroNetKurus += sonNetKurus;
    if (arabuluculuk) {
      arabuluculukHaricKisi++;
    } else {
      toplamOdemeKurus += hesap.toplamOdemeKurus;
      toplamKalanNetKurus += hesap.kalanNetKurus;
      if (bankaSorunlu && (bordroNetKurus > 0 || hesap.toplamOdemeKurus > 0)) {
        bankaEksikKisi++;
        bankaEksikKurus += hesap.toplamOdemeKurus > 0 ? hesap.toplamOdemeKurus : bordroNetKurus;
      }
      if (bankaSorunlu) {
        for (const h of hesap.hucreler) {
          if (h.tutarKurus > 0) sutunMap.get(h.sutunId)!.bankaEksikKisi++;
        }
      }
      if (kisiTamBloke) tamBlokeKisi++;
      if (kisiKismiBloke) kismiBlokeKisi++;
    }

    const satir: MaasOdemeSatiri = {
      personelId,
      donemBlokesi,
      sicilNo: (son.sicilNo || p?.sicil_no || "").trim(),
      adSoyad: `${son.ad} ${son.soyad}`.trim(),
      ad: son.ad,
      soyad: son.soyad,
      tcKimlikNo: p?.tc_kimlik_no ?? null,
      subeId: son.subeId,
      subeKodu: son.subeKodu || "",
      subeAdi: son.subeAdi || "",
      lokasyonAdi: p?.lokasyon_ad ? `${p.lokasyon_kod ?? ""} ${p.lokasyon_ad}`.trim() : "",
      departman: p?.departman ?? "",
      istenCikis,
      cikisNedeni,
      nakilMi: Boolean(istenCikis) && nakilCikisiMi(cikisNedeni),
      arabuluculuk,
      bankaAdi: p?.banka_adi?.trim() || null,
      bankaSubeKodu: p?.banka_sube_kodu?.trim() || null,
      bankaHesapNo: p?.banka_hesap_no?.trim() || null,
      iban: p?.iban?.trim() || null,
      etkinIban: banka.etkinIban,
      ibanUretildi: banka.ibanUretildi,
      bankaDurum: banka.durum,
      bankaNotu: arabuluculuk ? "Arabuluculuk anlaşmasına dahil (ödemeye çıkmaz)" : banka.not,
      bordroNetKurus: sonNetKurus,
      kokMaasNetKurus,
      ekOdemeNetKurus: arabuluculuk ? 0 : ekOdemeNetKurus,
      mutabakat: {
        tazminatKurus:mutabakat.tazminat.get(personelId)??0,
        ekMahsupKurus:mutabakat.mahsup.get(personelId)??0,
        gerceklesenKurus:(mutabakat.maas.get(personelId)??0)+(mutabakat.odeme.get(personelId)??0),
        farkKurus:sonNetKurus+(mutabakat.tazminat.get(personelId)??0)-(mutabakat.mahsup.get(personelId)??0)-(mutabakat.maas.get(personelId)??0)-(mutabakat.odeme.get(personelId)??0),
      },
      toplamOdemeKurus: hesap.toplamOdemeKurus,
      kalanNetKurus: hesap.kalanNetKurus,
      hucreler,
    };
    satirlar.push(satir);

    const biriktir = (map: Map<string, MaasOdemeGrupOzeti>, ad: string) => {
      let g = map.get(ad);
      if (!g) {
        g = { ad, kisiSayisi: 0, hazirSayisi: 0, sorunluSayisi: 0, bordroNetKurus: 0, toplamOdemeKurus: 0, kalanNetKurus: 0 };
        map.set(ad, g);
      }
      g.kisiSayisi++;
      if (bankaSorunlu && !arabuluculuk) g.sorunluSayisi++;
      else if (!arabuluculuk) g.hazirSayisi++;
      g.bordroNetKurus += satir.bordroNetKurus;
      g.toplamOdemeKurus += satir.toplamOdemeKurus;
      g.kalanNetKurus += satir.kalanNetKurus;
    };
    biriktir(subeMap, satir.subeAdi || "(Şubesiz)");
    biriktir(bankaMap, satir.bankaAdi ?? "(Banka Girilmemiş)");
  }

  // Varsayılan sıralama: önce SGK Şubesi, sonra Ad Soyad
  satirlar.sort(
    (a, b) =>
      a.subeKodu.localeCompare(b.subeKodu, "tr") ||
      a.subeAdi.localeCompare(b.subeAdi, "tr") ||
      a.ad.localeCompare(b.ad, "tr") ||
      a.soyad.localeCompare(b.soyad, "tr"),
  );

  const grupSirala = (a: MaasOdemeGrupOzeti, b: MaasOdemeGrupOzeti) =>
    b.bordroNetKurus - a.bordroNetKurus || a.ad.localeCompare(b.ad, "tr");

  const uyarilar: string[] = [];
  const farkli=satirlar.filter(s=>s.mutabakat?.farkKurus!==0).length;
  if(farkli) uyarilar.push(`${farkli} kişinin tahakkuku ile gerçekleşen ödeme/mahsup karşılığı eşit değil. Planlanan ödeme, gerçekleşmiş sayılmaz.`);
  if (bordro.durum !== "KİLİTLİ") uyarilar.push("Bordro kilitli değil; tutarlar taslak bordrodan hesaplandı.");
  if (sutunlar.length === 0) uyarilar.push("Bu dönem için henüz ödeme sütunu eklenmedi. Üstteki \"Ödeme Ekle\" düğmesiyle ödeme sütunu oluşturun.");
  if (bankaEksikKisi > 0) uyarilar.push(`${bankaEksikKisi} kişinin banka hesap bilgileri eksik veya hatalı.`);
  if (arabuluculukHaricKisi > 0) uyarilar.push(`${arabuluculukHaricKisi} kişi arabuluculuk anlaşmasına dahil olduğu için ödeme dışı bırakıldı.`);
  if (tamBlokeKisi > 0) uyarilar.push(`${tamBlokeKisi} kişide Tam Bloke var.`);
  if (kismiBlokeKisi > 0) uyarilar.push(`${kismiBlokeKisi} kişide Kısmi Bloke var (ödenmeyen tutar sonraki sütuna devreder).`);

  return {
    firmaId,
    yil,
    ay,
    bordroDurum: bordro.durum,
    sutunlar,
    satirlar,
    subeOzeti: [...subeMap.values()].sort(grupSirala),
    bankaOzeti: [...bankaMap.values()].sort(grupSirala),
    toplamKisi: satirlar.length,
    toplamBordroNetKurus,
    toplamOdemeKurus,
    toplamKalanNetKurus,
    bankaEksikKisi,
    bankaEksikKurus,
    tamBlokeKisi,
    kismiBlokeKisi,
    arabuluculukHaricKisi,
    uyarilar,
  };
}

async function sutunBul(q: Sorgulayici, k: Kimlik, sutunId: number, kilitle = false): Promise<SutunHam> {
  if (kilitle) {
    const var_ = await q.query<{ firma_id: number | string }>(
      "SELECT firma_id FROM maas_odeme_sutunu WHERE id = $1 FOR UPDATE",
      [sutunId],
    );
    if (!var_.rowCount) throw new HttpHatasi(404, "bulunamadi", "Ödeme sütunu bulunamadı");
    if (!firmaErisimi(k, Number(var_.rows[0]!.firma_id))) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: Number(var_.rows[0]!.firma_id) });
    }
  }
  const r = await q.query<SutunHam>(
    `SELECT s.id, s.firma_id, s.yil, s.ay, s.sira, to_char(s.odeme_tarihi, 'YYYY-MM-DD') AS odeme_tarihi,
            s.odeme_kodu, ok.ad AS odeme_kodu_ad, ok.banka_islem_tipi, s.kaynak, s.baslik,
            s.kilitli, s.kilit_zamani, s.kilit_kullanici, s.finans_odeme_id,
            fo.durum AS finans_durum, fo.odenen_kurus AS finans_odenen_kurus, s.finans_zamani, s.aciklama
       FROM maas_odeme_sutunu s
       JOIN odeme_kodu ok ON ok.kod = s.odeme_kodu
       LEFT JOIN finans_odeme fo ON fo.id = s.finans_odeme_id
      WHERE s.id = $1`,
    [sutunId],
  );
  const s = r.rows[0];
  if (!s) throw new HttpHatasi(404, "bulunamadi", "Ödeme sütunu bulunamadı");
  if (!firmaErisimi(k, Number(s.firma_id))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: Number(s.firma_id) });
  return s;
}

export const maasOdemeKanallari = {
  async donemBloke(db:Havuz,k:Kimlik,a:unknown[],ip:string|null) {
    const [firma,yil,ay,pid,bloke]=dogrula(z.tuple([idT,yilT,ayT,idT,z.boolean()]),a);
    if(!firmaErisimi(k,firma)) throw new HttpHatasi(403,'firma-izni-yok');
    return islem(db,async q=>{
      await q.query('SELECT pg_advisory_xact_lock($1,$2)',[firma,yil*12+ay]);
      if(!(await q.query('SELECT 1 FROM personel WHERE id=$1 AND firma_id=$2',[pid,firma])).rowCount) throw new HttpHatasi(404,'bulunamadi');
      if((await q.query(`SELECT 1 FROM maas_odeme_sutunu s JOIN maas_odeme_kalemi x ON x.sutun_id=s.id WHERE s.firma_id=$1 AND s.yil=$2 AND s.ay=$3 AND x.personel_id=$4 AND s.kilitli AND x.tutar_kurus>0`,[firma,yil,ay,pid])).rowCount) throw new HttpHatasi(409,'sutun-kilitli','Önce kişiye tutar ayrılmış ödeme sütununun kilidini açın');
      const eski=(await q.query('SELECT bloke FROM maas_donem_bloke WHERE personel_id=$1 AND yil=$2 AND ay=$3',[pid,yil,ay])).rows[0];
      await q.query('INSERT INTO maas_donem_bloke(personel_id,yil,ay,bloke) VALUES($1,$2,$3,$4) ON CONFLICT(personel_id,yil,ay) DO UPDATE SET bloke=excluded.bloke',[pid,yil,ay,bloke]);
      await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'maas_donem_bloke',kayitId:pid,islem:eski?'GÜNCELLE':'EKLE',eski,yeni:{yil,ay,bloke},ip});
      return null;
    });
  },
  async kodListe(db: Havuz): Promise<OdemeKoduSatiri[]> {
    const r = await db.query<OdemeKoduHam>(
      "SELECT id, kod, ad, banka_islem_tipi, varsayilan, aktif, sira, aciklama FROM odeme_kodu ORDER BY sira ASC, kod ASC",
    );
    return r.rows.map((x) => ({
      id: Number(x.id),
      kod: x.kod,
      ad: x.ad,
      bankaIslemTipi: x.banka_islem_tipi,
      varsayilan: Boolean(x.varsayilan),
      aktif: Boolean(x.aktif),
      sira: Number(x.sira),
      aciklama: x.aciklama,
    }));
  },

  async kodKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    if (!k.tumFirmalar) {
      throw new HttpHatasi(403, "tum-firma-gerekli", "Ödeme kodları tüm firmalar için ortaktır; bu işlem için tüm firmalara yetki gerekir.");
    }
    const g = dogrula(z.tuple([odemeKoduGirdiT]), a)[0];
    const kod = kodNormalize(g.kod);
    if (!ODEME_KODU_DESENI.test(kod)) throw hata422("Ödeme kodu 1–16 karakter, yalnız büyük harf, rakam, '-' ve '_' içerebilir (örn. 335, HUZ)");
    const ad = g.ad.trim();
    if (!ad) throw hata422("Ödeme kodu adı zorunlu");
    const bankaIslemTipi = g.bankaIslemTipi?.trim() || null;
    const varsayilan = Boolean(g.varsayilan);
    const aktif = g.aktif ?? true;
    const sira = g.sira ?? 100;
    const aciklama = g.aciklama?.trim() || null;

    return islem(db, async (q) => {
      try {
        if (varsayilan) {
          await q.query("UPDATE odeme_kodu SET varsayilan = FALSE WHERE varsayilan = TRUE");
        }
        if (g.id) {
          const eski = (await q.query<OdemeKoduHam>("SELECT * FROM odeme_kodu WHERE id = $1 FOR UPDATE", [g.id])).rows[0];
          if (!eski) throw new HttpHatasi(404, "bulunamadi", "Ödeme kodu bulunamadı");
          await q.query(
            `UPDATE odeme_kodu
                SET kod = $1, ad = $2, banka_islem_tipi = $3, varsayilan = $4, aktif = $5, sira = $6, aciklama = $7, guncelleme = now()
              WHERE id = $8`,
            [kod, ad, bankaIslemTipi, varsayilan, aktif, sira, aciklama, g.id],
          );
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "odeme_kodu", kayitId: g.id, islem: "GÜNCELLE", eski, yeni: { kod, ad, bankaIslemTipi, varsayilan, aktif, sira }, ip });
          return g.id;
        }
        const yeniId = Number(
          (await q.query<{ id: number }>(
            `INSERT INTO odeme_kodu (kod, ad, banka_islem_tipi, varsayilan, aktif, sira, aciklama)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
            [kod, ad, bankaIslemTipi, varsayilan, aktif, sira, aciklama],
          )).rows[0]!.id,
        );
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "odeme_kodu", kayitId: yeniId, islem: "EKLE", yeni: { kod, ad, bankaIslemTipi, varsayilan, aktif, sira }, ip });
        return yeniId;
      } catch (e) {
        if ((e as { code?: string }).code === "23505") {
          throw new HttpHatasi(409, "tekrar-kayit", `"${kod}" ödeme kodu zaten tanımlı`);
        }
        throw e;
      }
    });
  },

  async kodSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    if (!k.tumFirmalar) {
      throw new HttpHatasi(403, "tum-firma-gerekli", "Ödeme kodları tüm firmalar için ortaktır; bu işlem için tüm firmalara yetki gerekir.");
    }
    const [id] = dogrula(z.tuple([idT]), a);
    await islem(db, async (q) => {
      const eski = (await q.query<OdemeKoduHam>("SELECT * FROM odeme_kodu WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!eski) throw new HttpHatasi(404, "bulunamadi", "Ödeme kodu bulunamadı");
      const kullanim = (await q.query("SELECT 1 FROM maas_odeme_sutunu WHERE odeme_kodu = $1 LIMIT 1", [eski.kod])).rowCount ?? 0;
      if (kullanim > 0) throw new HttpHatasi(409, "bagli-kayit", "Bu ödeme kodu mevcut ödeme sütunlarında kullanılıyor; silmek yerine pasife alabilirsiniz.");
      await q.query("DELETE FROM odeme_kodu WHERE id = $1", [id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "odeme_kodu", kayitId: id, islem: "SİL", eski, ip });
    });
  },

  async donem(db: Havuz, k: Kimlik, a: unknown[]): Promise<MaasOdemeDonemVerisi> {
    const [firmaId, yil, ay] = dogrula(z.tuple([idT, yilT, ayT]), a);
    if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    const v = await donemHesapla(db, firmaId, yil, ay);
    const tcYok = !izinVar(k, "alan.tc");
    const ibanYok = !izinVar(k, "alan.iban");
    if (!tcYok && !ibanYok) return v;
    return {
      ...v,
      ...(ibanYok ? { bankaOzeti: [] } : {}),
      satirlar: v.satirlar.map((s) => ({
        ...s,
        ...(tcYok ? { tcKimlikNo: null } : {}),
        ...(ibanYok
          ? {
              bankaAdi: null,
              bankaSubeKodu: null,
              bankaHesapNo: null,
              iban: null,
              etkinIban: null,
              ibanUretildi: false,
            }
          : {}),
      })),
    };
  },

  async sutunEkle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ sutunId: number; kisiSayisi: number; otomatikBlokeKisi: number }> {
    const g = dogrula(z.tuple([sutunEkleGirdiT]), a)[0];
    if (!tarihGecerliMi(g.odemeTarihi)) throw hata422("Ödeme tarihi geçersiz (YYYY-AA-GG)");
    if (!firmaErisimi(k, g.firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: g.firmaId });
    const odemeKodu = kodNormalize(g.odemeKodu);

    // Tekil PoolClient üstünde paralel query olmaması için bordro okuması işlem dışında havuzla yapılır
    const hazirBordro = await bordroGetir(db, g.firmaId, g.yil, g.ay);

    return islem(db, async (q) => {
      const fLock = await q.query("SELECT id FROM firma WHERE id = $1 FOR UPDATE", [g.firmaId]);
      if (!fLock.rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");

      const kodKayit = (await q.query<OdemeKoduHam>("SELECT * FROM odeme_kodu WHERE kod = $1 AND aktif = TRUE", [odemeKodu])).rows[0];
      if (!kodKayit) throw hata422(`"${odemeKodu}" aktif bir ödeme kodu değil`);

      const sira = Number(
        (await q.query<{ s: number }>(
          "SELECT COALESCE(MAX(sira), 0) + 1 AS s FROM maas_odeme_sutunu WHERE firma_id = $1 AND yil = $2 AND ay = $3",
          [g.firmaId, g.yil, g.ay],
        )).rows[0]!.s,
      );
      const baslik = odemeSutunBasligi(g.odemeTarihi);

      const sutunId = Number(
        (await q.query<{ id: number }>(
          `INSERT INTO maas_odeme_sutunu (firma_id, yil, ay, sira, odeme_tarihi, odeme_kodu, kaynak, baslik, aciklama, olusturan)
           VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10) RETURNING id`,
          [g.firmaId, g.yil, g.ay, sira, g.odemeTarihi, odemeKodu, g.kaynak, baslik, g.aciklama?.trim() || null, k.kullaniciAdi],
        )).rows[0]!.id,
      );

      const hesap = await donemHesapla(q, g.firmaId, g.yil, g.ay, hazirBordro);
      const kisiSayisi = hesap.satirlar.length;
      let otomatikBlokeKisi = 0;

      if (kisiSayisi > 0) {
        const ilkSiraNo = await topluSiraAl(q, g.yil, g.ay, odemeKodu, kisiSayisi);
        const personelIdler: number[] = [];
        const islemKodlari: string[] = [];
        const blokeler: MaasOdemeBloke[] = [];
        const otomatikBayraklar: boolean[] = [];
        const nedenler: Array<string | null> = [];
        const tutarlar: number[] = [];

        for (let i = 0; i < kisiSayisi; i++) {
          const s = hesap.satirlar[i]!;
          const otoKismi = sira === 1 && !s.arabuluculuk && ilkOdemedeOtomatikKismiBlokeMi(s.istenCikis, s.cikisNedeni);
          const bloke: MaasOdemeBloke = otoKismi ? "KISMI" : "YOK";
          if (otoKismi) otomatikBlokeKisi++;

          personelIdler.push(s.personelId);
          islemKodlari.push(fnsIslemKoduUret(odemeKodu, s.sicilNo, s.personelId, ilkSiraNo + i));
          blokeler.push(bloke);
          otomatikBayraklar.push(otoKismi);
          nedenler.push(otoKismi ? "İşten çıkış — ilk ödemede otomatik kısmi bloke" : null);
          tutarlar.push(otoKismi ? 0 : (s.hucreler[sutunId]?.tutarKurus ?? 0));
        }

        await q.query(
          `INSERT INTO maas_odeme_kalemi (sutun_id, personel_id, islem_kodu, bloke, otomatik_bloke, bloke_nedeni, tutar_kurus)
           SELECT $1, u.personel_id, u.islem_kodu, u.bloke, u.otomatik_bloke, u.bloke_nedeni, u.tutar_kurus
             FROM unnest($2::bigint[], $3::text[], $4::text[], $5::boolean[], $6::text[], $7::bigint[])
               AS u(personel_id, islem_kodu, bloke, otomatik_bloke, bloke_nedeni, tutar_kurus)`,
          [sutunId, personelIdler, islemKodlari, blokeler, otomatikBayraklar, nedenler, tutarlar],
        );
      }

      await denetimYaz(q, {
        kullanici: k.kullaniciAdi,
        tablo: "maas_odeme_sutunu",
        kayitId: sutunId,
        islem: "EKLE",
        yeni: { firmaId: g.firmaId, yil: g.yil, ay: g.ay, sira, odemeTarihi: g.odemeTarihi, odemeKodu, kaynak: g.kaynak, baslik, kisiSayisi, otomatikBlokeKisi },
        ip,
      });
      return { sutunId, kisiSayisi, otomatikBlokeKisi };
    });
  },

  async sutunSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [sutunId] = dogrula(z.tuple([idT]), a);
    await islem(db, async (q) => {
      const s = await sutunBul(q, k, sutunId, true);
      if (s.kilitli) throw new HttpHatasi(409, "sutun-kilitli", "Kilitli ödeme sütunu silinemez; önce kilidi açın");
      await q.query("DELETE FROM maas_odeme_sutunu WHERE id = $1", [sutunId]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maas_odeme_sutunu", kayitId: sutunId, islem: "SİL", eski: s, ip });
    });
  },

  async bloke(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ guncellenen: number }> {
    const g = dogrula(z.tuple([blokeGirdiT]), a)[0];
    return islem(db, async (q) => {
      const s = await sutunBul(q, k, g.sutunId, true);
      if (s.kilitli) throw new HttpHatasi(409, "sutun-kilitli", "Kilitli ödeme sütununda bloke değiştirilemez");
      const firmaId = Number(s.firma_id), yil = Number(s.yil), ay = Number(s.ay);
      const tekilIdler = [...new Set(g.personelIdler)];
      const neden = g.bloke === "YOK" ? null : (g.neden?.trim() || null);

      const pRes = await q.query<{ id: number | string; sicil_no: string | null }>(
        "SELECT id, sicil_no FROM personel WHERE firma_id = $1 AND id = ANY($2::bigint[])",
        [firmaId, tekilIdler],
      );
      if (pRes.rows.length === 0) return { guncellenen: 0 };

      const gecerliIdler = pRes.rows.map((p) => Number(p.id));
      const mevcutRes = await q.query<{ personel_id: number | string }>(
        "SELECT personel_id FROM maas_odeme_kalemi WHERE sutun_id = $1 AND personel_id = ANY($2::bigint[]) FOR UPDATE",
        [g.sutunId, gecerliIdler],
      );
      const mevcutSet = new Set(mevcutRes.rows.map((m) => Number(m.personel_id)));
      const guncellenecekIdler = gecerliIdler.filter((id) => mevcutSet.has(id));
      const eklenecekler = pRes.rows.filter((p) => !mevcutSet.has(Number(p.id)));

      if (guncellenecekIdler.length > 0) {
        await q.query(
          `UPDATE maas_odeme_kalemi
              SET bloke = $1, otomatik_bloke = FALSE, bloke_nedeni = $2, guncelleme = now()
            WHERE sutun_id = $3 AND personel_id = ANY($4::bigint[])`,
          [g.bloke, neden, g.sutunId, guncellenecekIdler],
        );
      }

      if (eklenecekler.length > 0) {
        const ilkSiraNo = await topluSiraAl(q, yil, ay, s.odeme_kodu, eklenecekler.length);
        const yeniPidler = eklenecekler.map((p) => Number(p.id));
        const yeniKodlar = eklenecekler.map((p, i) => fnsIslemKoduUret(s.odeme_kodu, p.sicil_no, Number(p.id), ilkSiraNo + i));
        await q.query(
          `INSERT INTO maas_odeme_kalemi (sutun_id, personel_id, islem_kodu, bloke, otomatik_bloke, bloke_nedeni, tutar_kurus)
           SELECT $1, u.personel_id, u.islem_kodu, $2, FALSE, $3, 0
             FROM unnest($4::bigint[], $5::text[]) AS u(personel_id, islem_kodu)`,
          [g.sutunId, g.bloke, neden, yeniPidler, yeniKodlar],
        );
      }

      await denetimYaz(q, {
        kullanici: k.kullaniciAdi,
        tablo: "maas_odeme_kalemi",
        kayitId: g.sutunId,
        islem: "GÜNCELLE",
        yeni: { sutunId: g.sutunId, bloke: g.bloke, blokeNedeni: neden, adet: gecerliIdler.length, personelIdler: gecerliIdler.slice(0, 50) },
        ip,
      });
      return { guncellenen: gecerliIdler.length };
    });
  },

  async kilitle(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ kilitliKisi: number; toplamKurus: number; bankaEksikKisi: number }> {
    const [sutunId] = dogrula(z.tuple([idT]), a);
    // Ön okuma: bordroGetir havuzla çağrılır ki PoolClient içinde paralel sorgu olmasın
    const meta = await sutunBul(db, k, sutunId, false);
    const hazirBordro = await bordroGetir(db, Number(meta.firma_id), Number(meta.yil), Number(meta.ay));

    return islem(db, async (q) => {
      const s = await sutunBul(q, k, sutunId, true);
      if (s.kilitli) throw new HttpHatasi(409, "sutun-kilitli", "Bu ödeme sütunu zaten kilitli");
      const firmaId = Number(s.firma_id), yil = Number(s.yil), ay = Number(s.ay);
      const hesap = await donemHesapla(q, firmaId, yil, ay, hazirBordro);

      const mevcutRes = await q.query<{ personel_id: number | string }>(
        "SELECT personel_id FROM maas_odeme_kalemi WHERE sutun_id = $1 FOR UPDATE",
        [sutunId],
      );
      const mevcutSet = new Set(mevcutRes.rows.map((m) => Number(m.personel_id)));

      const updPid: number[] = [];
      const updTutar: number[] = [];
      const insSatirlar: Array<{ personelId: number; sicilNo: string; tutar: number }> = [];

      let toplamKurus = 0;
      let kilitliKisi = 0;
      let bankaEksikKisi = 0;

      for (const satir of hesap.satirlar) {
        const tutar = satir.hucreler[sutunId]?.tutarKurus ?? 0;
        if (mevcutSet.has(satir.personelId)) {
          updPid.push(satir.personelId);
          updTutar.push(tutar);
        } else {
          insSatirlar.push({ personelId: satir.personelId, sicilNo: satir.sicilNo, tutar });
        }
        if (tutar > 0) {
          toplamKurus += tutar;
          kilitliKisi++;
          if (satir.bankaDurum === "EKSIK" || satir.bankaDurum === "HATALI") bankaEksikKisi++;
        }
      }

      if (updPid.length > 0) {
        await q.query(
          `UPDATE maas_odeme_kalemi k
              SET tutar_kurus = u.tutar_kurus, guncelleme = now()
             FROM unnest($2::bigint[], $3::bigint[]) AS u(personel_id, tutar_kurus)
            WHERE k.sutun_id = $1 AND k.personel_id = u.personel_id`,
          [sutunId, updPid, updTutar],
        );
      }

      if (insSatirlar.length > 0) {
        const ilkSiraNo = await topluSiraAl(q, yil, ay, s.odeme_kodu, insSatirlar.length);
        const insPid = insSatirlar.map((x) => x.personelId);
        const insKod = insSatirlar.map((x, i) => fnsIslemKoduUret(s.odeme_kodu, x.sicilNo, x.personelId, ilkSiraNo + i));
        const insTutar = insSatirlar.map((x) => x.tutar);
        await q.query(
          `INSERT INTO maas_odeme_kalemi (sutun_id, personel_id, islem_kodu, bloke, otomatik_bloke, bloke_nedeni, tutar_kurus)
           SELECT $1, u.personel_id, u.islem_kodu, 'YOK', FALSE, NULL, u.tutar_kurus
             FROM unnest($2::bigint[], $3::text[], $4::bigint[]) AS u(personel_id, islem_kodu, tutar_kurus)`,
          [sutunId, insPid, insKod, insTutar],
        );
      }

      await q.query(
        "UPDATE maas_odeme_sutunu SET kilitli = TRUE, kilit_zamani = now(), kilit_kullanici = $1, guncelleme = now() WHERE id = $2",
        [k.kullaniciAdi, sutunId],
      );
      await denetimYaz(q, {
        kullanici: k.kullaniciAdi,
        tablo: "maas_odeme_sutunu",
        kayitId: sutunId,
        islem: "GÜNCELLE",
        eski: { kilitli: false },
        yeni: { kilitli: true, kilitliKisi, toplamKurus, bankaEksikKisi },
        ip,
      });
      return { kilitliKisi, toplamKurus, bankaEksikKisi };
    });
  },

  async kilidiAc(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [sutunId] = dogrula(z.tuple([idT]), a);
    await islem(db, async (q) => {
      const s = await sutunBul(q, k, sutunId, true);
      if (!s.kilitli) return;
      if (s.finans_odeme_id != null) {
        const fo = (await q.query<{ id: number; durum: FinansOdemeDurumu; odenen_kurus: number | string }>(
          "SELECT id, durum, odenen_kurus FROM finans_odeme WHERE id = $1 FOR UPDATE",
          [s.finans_odeme_id],
        )).rows[0];
        if (fo && (Number(fo.odenen_kurus) > 0 || fo.durum === "ODENDI" || fo.durum === "KISMI")) {
          throw new HttpHatasi(409, "finans-odenmis", "Finans'ta ödemesi yapılmış sütunun kilidi açılamaz");
        }
        if (fo && fo.durum !== "IPTAL") {
          await q.query(
            "UPDATE finans_odeme SET durum = 'IPTAL', aciklama = 'Ödeme sütunu kilidi açıldığı için iptal edildi', guncelleme = now() WHERE id = $1",
            [fo.id],
          );
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "finans_odeme", kayitId: Number(fo.id), islem: "GÜNCELLE", eski: { durum: fo.durum }, yeni: { durum: "IPTAL" }, ip });
        }
      }
      await q.query(
        `UPDATE maas_odeme_sutunu
            SET kilitli = FALSE, kilit_zamani = NULL, kilit_kullanici = NULL,
                finans_odeme_id = NULL, finans_zamani = NULL, guncelleme = now()
          WHERE id = $1`,
        [sutunId],
      );
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maas_odeme_sutunu", kayitId: sutunId, islem: "GÜNCELLE", eski: { kilitli: true }, yeni: { kilitli: false }, ip });
    });
  },

  async finansaGonder(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ finansOdemeId: number; tutarKurus: number; kisiSayisi: number }> {
    const [sutunId] = dogrula(z.tuple([idT]), a);
    return islem(db, async (q) => {
      const s = await sutunBul(q, k, sutunId, true);
      if (!s.kilitli) throw new HttpHatasi(409, "sutun-kilitli-degil", "Yalnızca kilitlenmiş ödeme sütunları Finans bölümüne gönderilebilir");

      const oz = (await q.query<{ toplam: string | null; kisi: string }>(
        "SELECT SUM(tutar_kurus)::text AS toplam, count(*)::text AS kisi FROM maas_odeme_kalemi WHERE sutun_id = $1 AND tutar_kurus > 0",
        [sutunId],
      )).rows[0];
      const toplamKurus = Number(oz?.toplam ?? 0);
      const kisiSayisi = Number(oz?.kisi ?? 0);
      if (toplamKurus <= 0) throw hata422("Bu sütunda ödenecek tutar yok");

      const firmaId = Number(s.firma_id), yil = Number(s.yil), ay = Number(s.ay);
      const donem = `${yil}-${iki(ay)}`;
      const kaynakAnahtar = `MAAS_SUTUN:${sutunId}`;
      const tur: FinansOdemeTuru = s.odeme_kodu === "335" ? (Number(s.sira) === 1 ? "MAAS_1" : "MAAS_2") : "DIGER";
      const baslik = `${yil}/${iki(ay)} ${s.baslik} [${s.odeme_kodu} · ${s.odeme_kodu_ad}] (${kisiSayisi} kişi)`;
      const aciklama = `Ödeme kodu: ${s.odeme_kodu} · Kaynak: ${s.kaynak === "KOK_MAAS" ? "Kök Maaş" : "Bordro Rakamı"}`;

      const mevcut = (await q.query<{ id: number; durum: FinansOdemeDurumu; odenen_kurus: number | string; tutar_kurus: number | string }>(
        "SELECT id, durum, odenen_kurus, tutar_kurus FROM finans_odeme WHERE firma_id = $1 AND kaynak_anahtar = $2 FOR UPDATE",
        [firmaId, kaynakAnahtar],
      )).rows[0];

      let finansOdemeId: number;
      if (!mevcut) {
        finansOdemeId = Number(
          (await q.query<{ id: number }>(
            `INSERT INTO finans_odeme (firma_id, personel_id, tur, donem, baslik, alici, alici_iban, vade_tarihi, tutar_kurus, odenen_kurus, durum, kaynak_turu, kaynak_anahtar, kaynak_id, odeme_kodu, aciklama)
             VALUES ($1, NULL, $2, $3, $4, 'Personel Banka Listesi', NULL, $5::date, $6, 0, 'PLANLANDI', 'BORDRO', $7, $8, $9, $10) RETURNING id`,
            [firmaId, tur, donem, baslik, s.odeme_tarihi, toplamKurus, kaynakAnahtar, sutunId, s.odeme_kodu, aciklama],
          )).rows[0]!.id,
        );
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "finans_odeme", kayitId: finansOdemeId, islem: "EKLE", yeni: { kaynakAnahtar, tur, odemeKodu: s.odeme_kodu, toplamKurus, kisiSayisi }, ip });
      } else {
        finansOdemeId = Number(mevcut.id);
        if (mevcut.durum !== "ODENDI") {
          const yeniDurum: FinansOdemeDurumu = Number(mevcut.odenen_kurus) >= toplamKurus
            ? "ODENDI"
            : Number(mevcut.odenen_kurus) > 0
              ? "KISMI"
              : "PLANLANDI";
          await q.query(
            `UPDATE finans_odeme
                SET tur = $1, donem = $2, baslik = $3, vade_tarihi = $4::date, tutar_kurus = $5,
                    durum = $6, odeme_kodu = $7, aciklama = $8, guncelleme = now()
              WHERE id = $9`,
            [tur, donem, baslik, s.odeme_tarihi, toplamKurus, yeniDurum, s.odeme_kodu, aciklama, finansOdemeId],
          );
          await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "finans_odeme", kayitId: finansOdemeId, islem: "GÜNCELLE", eski: mevcut, yeni: { tutar_kurus: toplamKurus, durum: yeniDurum, odeme_kodu: s.odeme_kodu }, ip });
        }
      }

      await q.query(
        "UPDATE maas_odeme_sutunu SET finans_odeme_id = $1, finans_zamani = now(), guncelleme = now() WHERE id = $2",
        [finansOdemeId, sutunId],
      );
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maas_odeme_sutunu", kayitId: sutunId, islem: "GÜNCELLE", yeni: { finansOdemeId, toplamKurus, kisiSayisi }, ip });
      return { finansOdemeId, tutarKurus: toplamKurus, kisiSayisi };
    });
  },
};

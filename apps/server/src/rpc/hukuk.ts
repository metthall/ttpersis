/**
 * Hukuki takip kanalları (`hukuk:ozet`, `hukuk:arabuluculukOner`, `hukuk:arabuluculukKaydet`) — packages/db/src/hukuk.ts ile aynı kurallar.
 * İcra/nafaka dosyaları `kayit:*` ile, arabuluculuk silme `kayit:sil` ile yürür; burada özet, bordrodan öneri ve kalem/vadeli kayıt vardır.
 * AÇIK: İİK m.355 cevap süresi (7 gün) hukuki teyit bekliyor (masaüstüyle aynı); belge şablonları (`belge:uret`) sunucuya taşınmadı.
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import { hukukBaglamiUygula, hukukOzetiBirlestir, type HukukKisiBaglami } from "@bordro/db/hukuk-saf";
import { kurusa } from "@bordro/db/para";
import { tazminatSonucu } from "@bordro/db/bordro-saf";
import { CIKISLAR_PG } from '@bordro/db/tazminat-saf';
import { maasGerceklesen, ONCEKI_ODEME_KALEMI } from '../bordro/odeme-mutabakat.js';
import type {
  ArabulucuUcretPayi, ArabuluculukBordroMutabakat, ArabuluculukDurumu, ArabuluculukKalem, ArabuluculukKalemKaynagi, ArabuluculukKalemTuru,
  ArabuluculukKalemYonu, ArabuluculukKayitGirdi, ArabuluculukOneri, ArabuluculukSatiri, ArabuluculukVade, HukukOzeti, HukukSuresi, IcraDurumu, IcraTakipSatiri,
} from "@bordro/db/tipler";
import { z } from "zod";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";

export const ICRA_CEVAP_GUN = 7;
const TARIH_DESENI = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DONEM_DESENI = /^\d{4}-(0[1-9]|1[0-2])$/;
const tarihGecerliMi = (t: string): boolean => {
  if (!TARIH_DESENI.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
export const gunFarki = (bugun: string, hedef: string): number => Math.round((new Date(`${hedef}T00:00:00Z`).getTime() - new Date(`${bugun}T00:00:00Z`).getTime()) / 86_400_000);
const istanbulBugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const id = z.number().int().positive();
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};

interface IcraHam {
  id: number; personel_id: number; personel_ad: string; sicil_no: string | null; isten_cikis: string | null; tur: "HACİZ" | "NAFAKA"; sira: number;
  icra_dairesi: string | null; dosya_no: string | null; alacakli: string | null; toplam_borc_kurus: number | null; oran: string; aylik_tutar_kurus: number | null;
  baslangic: string; bitis: string | null; aktif: boolean; teblig_tarihi: string | null; cevap_son_tarihi: string | null; cevap_tarihi: string | null;
  durum: IcraDurumu; icra_iban: string | null; aciklama: string | null;
}
interface ArabuluculukHam {
  id: number; firma_id: number; personel_id: number | null; personel_ad: string | null; basvurucu: string | null; basvuru_tarihi: string; arabulucu: string | null;
  buro_dosya_no: string | null; toplanti_tarihi: string | null; durum: ArabuluculukDurumu; anlasma_tarihi: string | null; anlasma_tutar_kurus: number | null;
  odeme_vadesi: string | null; odeme_tarihi: string | null; bordro_donemi: string | null; arabulucu_ucret_payi: ArabulucuUcretPayi | null; arabulucu_ucret_kurus: number | null; aciklama: string | null;
}
interface KalemHam { id: number; arabuluculuk_id: number; yon: ArabuluculukKalemYonu; tur: ArabuluculukKalemTuru; ad: string; kaynak: ArabuluculukKalemKaynagi; tutar_kurus: number; aciklama: string | null; sira: number }
interface VadeHam { id: number; arabuluculuk_id: number; vade_tarihi: string; tutar_kurus: number; odeme_tarihi: string | null; aciklama: string | null; sira: number }
const sayilar = <T extends object>(r: T, alanlar: string[]): T => {
  const o = { ...r } as Record<string, unknown>;
  for (const a of alanlar) if (o[a] !== null && o[a] !== undefined) o[a] = Number(o[a]);
  return o as T;
};

function odemeKalemTuru(ad: string): ArabuluculukKalemTuru {
  if (ad === "İHBAR TAZMİNATI") return "IHBAR";
  if (ad.startsWith("YILLIK İZİN")) return "YILLIK_IZIN";
  if (ad.startsWith("F.MESAİ") || ad.includes("FAZLA MESAİ")) return "MESAI";
  if (ad.includes("PRİM")) return "PRIM";
  return "DIGER";
}
function kesintiKalemTuru(ad: string): ArabuluculukKalemTuru {
  if (ad === "AVANS KESİNTİSİ") return "AVANS";
  if (ad === "HACİZ KESİNTİSİ" || ad === "NAFAKA KESİNTİSİ") return "HACIZ";
  return "DIGER";
}

async function oner(db: Havuz | Istemci, firmaId: number, personelId: number, bordroDonemi?: string | null): Promise<ArabuluculukOneri> {
  const p = (await db.query<{ id: number; firma_id: number; isten_cikis: string | null }>("SELECT id, firma_id, isten_cikis FROM personel WHERE id = $1", [personelId])).rows[0];
  if (!p || Number(p.firma_id) !== firmaId) throw new HttpHatasi(404, "bulunamadi", "Personel bu firmada bulunamadı");
  const cikisHam = (await db.query<{ cikis_tarihi: string; kidem_brut_kurus: number; kidem_damga_kurus: number; ihbar_kurus: number; ihbar_gun: number | null; izin_kurus: number; izin_gun: string; ihbar_bordroya_yaz: boolean }>(
    `SELECT c.ihbar_bordroya_yaz,c.cikis_tarihi,c.kidem_brut_kurus,c.kidem_damga_kurus,c.ihbar_kurus,c.ihbar_gun,c.izin_kurus,'0' AS izin_gun FROM ${CIKISLAR_PG} c
      WHERE c.personel_id=$1 AND ($2::text IS NULL OR to_char(c.cikis_tarihi,'YYYY-MM')=$2) ORDER BY c.cikis_tarihi DESC LIMIT 1`, [personelId,bordroDonemi?.trim()||null])).rows[0];
  const cikis = cikisHam ? sayilar(cikisHam, ["kidem_brut_kurus", "kidem_damga_kurus", "ihbar_kurus", "ihbar_gun", "izin_kurus"]) : undefined;
  const hedefDonem = bordroDonemi?.trim() || cikis?.cikis_tarihi.slice(0, 7) || p.isten_cikis?.slice(0, 7) || null;
  if (hedefDonem && !DONEM_DESENI.test(hedefDonem)) throw hata422("Bordro dönemi YYYY-AA biçiminde olmalı");
  const kalemler: ArabuluculukKalem[] = [];
  const uyarilar: string[] = [];
  let sira = 1;
  if (cikis && cikis.kidem_brut_kurus > 0 && cikis.cikis_tarihi.slice(0,7)===hedefDonem) {
    const netKidem = Math.max(0, cikis.kidem_brut_kurus - cikis.kidem_damga_kurus);
    kalemler.push({ yon: "HAKEDİŞ", tur: "KIDEM", ad: "Kıdem Tazminatı", kaynak: "KIDEM", tutarKurus: netKidem, aciklama: `Net kıdem (${cikis.cikis_tarihi.slice(0, 10).split("-").reverse().join(".")})`, sira: sira++ });
  }
  let bordroNetKurus: number | null = null;
  if (hedefDonem) {
    const [yil, ay] = hedefDonem.split("-").map(Number) as [number, number];
    const bordro = await bordroGetir(db, firmaId, yil, ay);
    const satirlar = bordro.satirlar.filter((s) => s.personelId === personelId && s.sonuc);
    if (satirlar.length) {
      bordroNetKurus = satirlar.reduce((t, s) => t + kurusa(String(s.sonuc!.netOdenecek)), 0);
      const ekHakedis: ArabuluculukKalem[] = [], kesintiler: ArabuluculukKalem[] = [];
      const kalemToplam = new Map<string, number>(), kesintiToplam = new Map<string, number>();
      let primGunu = 0;
      for (const s of satirlar) {
        primGunu += s.puantaj.primGunu;
        for (const k of (s.sonuc!.kalemler as Array<{ ad: string; net: string }> | undefined) ?? []) { const kr = kurusa(k.net); if (kr > 0) kalemToplam.set(k.ad, (kalemToplam.get(k.ad) ?? 0) + kr); }
        for (const [ad, kr] of Object.entries(s.puantaj.kesintiler)) if (kr > 0) kesintiToplam.set(ad, (kesintiToplam.get(ad) ?? 0) + kr);
      }
      let ekNetToplam = 0;
      for (const [ad, kr] of kalemToplam) { ekNetToplam += kr; ekHakedis.push({ yon: "HAKEDİŞ", tur: odemeKalemTuru(ad), ad, kaynak: "BORDRO", tutarKurus: kr, aciklama: null, sira: 0 }); }
      let kesToplam = 0;
      for (const [ad, kr] of kesintiToplam) { kesToplam += kr; kesintiler.push({ yon: "KESİNTİ", tur: kesintiKalemTuru(ad), ad, kaynak: "BORDRO", tutarKurus: kr, aciklama: null, sira: 0 }); }
      const maasNet = bordroNetKurus + kesToplam - ekNetToplam;
      if (maasNet < 0) uyarilar.push("Kesintiler bordro kazancını aştığı için maaş kalemi 0 alındı");
      if (maasNet > 0) kalemler.push({ yon: "HAKEDİŞ", tur: "MAAS", ad: "Maaş", kaynak: "BORDRO", tutarKurus: maasNet, aciklama: primGunu < 30 ? `${primGunu} günlük maaş` : null, sira: sira++ });
      for (const k of ekHakedis) kalemler.push({ ...k, sira: sira++ });
      if (cikis && !cikisHam!.ihbar_bordroya_yaz && cikis.cikis_tarihi.slice(0, 7) === hedefDonem && cikis.ihbar_kurus > 0) {
        const tz = tazminatSonucu(satirlar.find((x) => x.istihdamId === null)?.sonuc);
        kalemler.push({ yon: "HAKEDİŞ", tur: "IHBAR", ad: tz ? "İhbar Tazminatı" : "İhbar Tazminatı (brüt)", kaynak: "EK", tutarKurus: tz ? kurusa(tz.net) : cikis.ihbar_kurus,
          aciklama: `Tazminat Bordrosu${tz ? ", net" : ""}${cikis.ihbar_gun ? ` (${cikis.ihbar_gun} gün)` : ""}`, sira: sira++ });
      }
      let ks = 1;
      for (const k of kesintiler) kalemler.push({ ...k, sira: ks++ });
    } else {
      uyarilar.push(`${hedefDonem} ayında bordro satırı bulunamadı`);
      if (cikis) {
        if (cikis.ihbar_kurus > 0) kalemler.push({ yon: "HAKEDİŞ", tur: "IHBAR", ad: "İhbar Tazminatı (brüt)", kaynak: "EK", tutarKurus: cikis.ihbar_kurus, aciklama: cikis.ihbar_gun ? `${cikis.ihbar_gun} gün` : null, sira: sira++ });
        if (cikis.izin_kurus > 0) kalemler.push({ yon: "HAKEDİŞ", tur: "YILLIK_IZIN", ad: "Yıllık İzin Ücreti", kaynak: "EK", tutarKurus: cikis.izin_kurus, aciklama: `${cikis.izin_gun} gün`, sira: sira++ });
      }
    }
  }
  if(hedefDonem) {
    const odenen=(await maasGerceklesen(db,firmaId,hedefDonem)).get(personelId)??0;
    if(odenen>0) kalemler.push({yon:'KESİNTİ',tur:'DIGER',ad:ONCEKI_ODEME_KALEMI,kaynak:'EK',tutarKurus:odenen,aciklama:'Finans hareketlerinde kişiyle eşlenmiş maaş ödemesi; ikinci kez ödenmez',sira:sira++});
  }
  return { bordroDonemi: hedefDonem, kalemler, bordroNetKurus, uyarilar };
}

async function arabuluculukKontrol(q: Istemci, veri: Record<string, string | number | null>, mevcutId: number | null): Promise<void> {
  const firmaId = Number(veri.firma_id);
  if (mevcutId) {
    const eski = (await q.query<{ firma_id: number }>("SELECT firma_id FROM arabuluculuk WHERE id = $1", [mevcutId])).rows[0];
    if (!eski) throw new HttpHatasi(404, "bulunamadi", "Kayıt bulunamadı");
    if (Number(eski.firma_id) !== firmaId) throw hata422("Kaydın firması değiştirilemez");
  }
  const pid = veri.personel_id == null ? null : Number(veri.personel_id);
  if (pid !== null) {
    const p = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [pid])).rows[0];
    if (!p || Number(p.firma_id) !== firmaId) throw hata422("Seçilen personel bu firmaya ait değil");
  } else if (!String(veri.basvurucu ?? "").trim()) throw hata422("Personel seçilmediyse başvurucu adını yazın");
  if (!tarihGecerliMi(String(veri.basvuru_tarihi ?? ""))) throw hata422("Başvuru tarihi geçersiz (YYYY-AA-GG)");
  for (const [alan, ad] of [["toplanti_tarihi", "Toplantı tarihi"], ["anlasma_tarihi", "Anlaşma tarihi"], ["odeme_vadesi", "Ödeme vadesi"], ["odeme_tarihi", "Ödeme tarihi"]] as const) {
    const v = veri[alan]; if (v != null && v !== "" && !tarihGecerliMi(String(v))) throw hata422(`${ad} geçersiz (YYYY-AA-GG)`);
  }
  if (veri.bordro_donemi != null && veri.bordro_donemi !== "" && !DONEM_DESENI.test(String(veri.bordro_donemi))) throw hata422("Bordro dönemi geçersiz (YYYY-AA)");
  if (veri.arabulucu_ucret_payi != null && !["İŞVEREN", "ORTAK", "PERSONEL"].includes(String(veri.arabulucu_ucret_payi))) throw hata422("Arabulucu ücret paylaşımı geçersiz");
  for (const [alan, ad] of [["anlasma_tutar_kurus", "Anlaşma tutarı"], ["arabulucu_ucret_kurus", "Arabulucu ücreti"]] as const) {
    const v = veri[alan]; if (v != null && v !== "" && (!Number.isInteger(Number(v)) || Number(v) < 0)) throw hata422(`${ad} 0 veya büyük kuruş olmalı`);
  }
}

const kalemT = z.object({
  yon: z.enum(["HAKEDİŞ", "KESİNTİ"]), tur: z.enum(["KIDEM", "IHBAR", "MAAS", "MESAI", "YILLIK_IZIN", "PRIM", "AVANS", "HACIZ", "DIGER"]),
  ad: z.string().max(200), kaynak: z.enum(["BORDRO", "KIDEM", "EK"]), tutarKurus: z.number().int(), aciklama: z.string().max(500).nullish(),
});
const vadeT = z.object({ vadeTarihi: z.string(), tutarKurus: z.number().int(), odemeTarihi: z.string().nullish(), aciklama: z.string().max(500).nullish() });
const girdiT = z.object({
  id: z.number().int().positive().nullish(), personelId: z.number().int().positive().nullable(), basvurucu: z.string().max(200).nullish(), basvuruTarihi: z.string(),
  arabulucu: z.string().max(200).nullish(), buroDosyaNo: z.string().max(100).nullish(), toplantiTarihi: z.string().nullish(),
  durum: z.enum(["BAŞVURU", "GÖRÜŞME", "ANLAŞMA", "ANLAŞMAMA", "KAPANDI"]), anlasmaTarihi: z.string().nullish(), anlasmaTutarKurus: z.number().int().nullable(),
  odemeVadesi: z.string().nullish(), odemeTarihi: z.string().nullish(), bordroDonemi: z.string().nullish(),
  arabulucuUcretPayi: z.enum(["İŞVEREN", "ORTAK", "PERSONEL"]).nullish(), arabulucuUcretKurus: z.number().int().nullable(),
  aciklama: z.string().max(1000).nullish(), kalemler: z.array(kalemT).max(200), vadeler: z.array(vadeT).max(100),
}) as unknown as z.ZodType<ArabuluculukKayitGirdi>;

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};

export const hukukKanallari = {
  async arabuluculukOner(db: Havuz, k: Kimlik, a: unknown[]): Promise<ArabuluculukOneri> {
    const [firmaId, personelId, donem] = dogrula(z.tuple([id, id, z.string().nullish()]), a);
    firmaKapisi(k, firmaId);
    return oner(db, firmaId, personelId, donem);
  },

  async arabuluculukKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> {
    const [firmaId, girdi] = dogrula(z.tuple([id, girdiT]), a);
    firmaKapisi(k, firmaId);
    const kalemler = girdi.kalemler.map((x, i) => {
      if (!x.ad.trim()) throw hata422("Kalem adı boş olamaz");
      if (x.tutarKurus < 0) throw hata422(`${x.ad}: tutar geçersiz`);
      return { ...x, ad: x.ad.trim(), aciklama: x.aciklama?.trim() || null, sira: i + 1 };
    });
    const vadeler = girdi.vadeler.map((v, i) => {
      if (!tarihGecerliMi(v.vadeTarihi)) throw hata422("Vade tarihi geçersiz (YYYY-AA-GG)");
      if (v.odemeTarihi && !tarihGecerliMi(v.odemeTarihi)) throw hata422("Vade ödeme tarihi geçersiz (YYYY-AA-GG)");
      if (v.tutarKurus < 0) throw hata422("Vade tutarı geçersiz");
      return { ...v, odemeTarihi: v.odemeTarihi || null, aciklama: v.aciklama?.trim() || null, sira: i + 1 };
    }).sort((x, y) => x.vadeTarihi.localeCompare(y.vadeTarihi));
    const hakedis = kalemler.filter((x) => x.yon === "HAKEDİŞ").reduce((t, x) => t + x.tutarKurus, 0);
    const kesinti = kalemler.filter((x) => x.yon === "KESİNTİ").reduce((t, x) => t + x.tutarKurus, 0);
    const anlasmaTutarKurus = kalemler.length > 0 ? Math.max(0, hakedis - kesinti) : girdi.anlasmaTutarKurus;
    const odemeVadesi = vadeler.length > 0 ? vadeler[0]!.vadeTarihi : (girdi.odemeVadesi || null);
    let odemeTarihi = girdi.odemeTarihi || null;
    if (vadeler.length > 0) odemeTarihi = vadeler.every((v) => !!v.odemeTarihi) ? vadeler.map((v) => v.odemeTarihi!).sort().at(-1)! : null;
    const veri: Record<string, string | number | null> = {
      firma_id: firmaId, personel_id: girdi.personelId, basvurucu: girdi.basvurucu?.trim() || null, basvuru_tarihi: girdi.basvuruTarihi,
      arabulucu: girdi.arabulucu?.trim() || null, buro_dosya_no: girdi.buroDosyaNo?.trim() || null, toplanti_tarihi: girdi.toplantiTarihi || null,
      durum: girdi.durum, anlasma_tarihi: girdi.anlasmaTarihi || null, anlasma_tutar_kurus: anlasmaTutarKurus, odeme_vadesi: odemeVadesi, odeme_tarihi: odemeTarihi,
      bordro_donemi: girdi.bordroDonemi || null, arabulucu_ucret_payi: girdi.arabulucuUcretPayi || null, arabulucu_ucret_kurus: girdi.arabulucuUcretKurus,
      aciklama: girdi.aciklama?.trim() || null,
    };
    const mevcutId = girdi.id ? Number(girdi.id) : null;
    return islem(db, async (q) => {
      await arabuluculukKontrol(q, veri, mevcutId);
      const eskiKayit=mevcutId?(await q.query<{personel_id:number|null;bordro_donemi:string|null;firma_id:number}>('SELECT personel_id,bordro_donemi,firma_id FROM arabuluculuk WHERE id=$1',[mevcutId])).rows[0]:null;
      for(const d of [...new Set([girdi.bordroDonemi,eskiKayit?.bordro_donemi].filter((x):x is string=>!!x))].sort()) {
        const [y,a]=d.split('-').map(Number); await q.query('SELECT pg_advisory_xact_lock($1,$2)',[firmaId,y!*12+a!]);
      }
      for(const pid of [...new Set([girdi.personelId,eskiKayit?.personel_id].filter((x):x is number=>x!=null))].sort((a,b)=>a-b)) await q.query('SELECT id FROM personel WHERE id=$1 FOR UPDATE',[pid]);
      if(mevcutId) {
        const eskiVadeler=(await q.query<{id:number}>('SELECT id FROM arabuluculuk_vade WHERE arabuluculuk_id=$1',[mevcutId])).rows;
        const anahtarlar=[`ARABULUCULUK:tek:${mevcutId}`,`ARABULUCU_UCRET:arab:${mevcutId}`,...eskiVadeler.map(v=>`ARABULUCULUK:vade:${v.id}`)];
        const planlar=(await q.query<{id:number;durum:string;odenen_kurus:number}>(`SELECT id,durum,odenen_kurus FROM finans_odeme WHERE firma_id=$1 AND kaynak_anahtar=ANY($2::text[]) FOR UPDATE`,[firmaId,anahtarlar])).rows;
        if(planlar.some(p=>p.odenen_kurus>0)||(await q.query('SELECT 1 FROM finans_hareket WHERE odeme_id=ANY($1::bigint[])',[planlar.map(p=>p.id)])).rowCount) throw new HttpHatasi(409,'odeme-var','Bu arabulucu anlaşmasında gerçekleşen ödeme var. Ödeme hareketleri düzeltilmeden anlaşma veya taksitler değiştirilemez.');
        for(const p of planlar.filter(p=>p.durum!=='IPTAL')) {
          await q.query(`UPDATE finans_odeme SET durum='IPTAL',aciklama='Arabulucu anlaşması yeniden düzenlendi; ödeme planını yeniden aktarın',guncelleme=now() WHERE id=$1`,[p.id]);
          await denetimYaz(q,{kullanici:k.kullaniciAdi,tablo:'finans_odeme',kayitId:p.id,islem:'GÜNCELLE',eski:{durum:p.durum},yeni:{durum:'IPTAL'},ip});
        }
      }
      if(girdi.personelId && girdi.bordroDonemi && ['ANLAŞMA','KAPANDI'].includes(girdi.durum)) {
        const onerilen=await oner(q,firmaId,girdi.personelId,girdi.bordroDonemi);
        const onceki=onerilen.kalemler.filter(x=>x.ad===ONCEKI_ODEME_KALEMI).reduce((t,x)=>t+x.tutarKurus,0);
        const mahsup=kalemler.filter(x=>x.ad===ONCEKI_ODEME_KALEMI);
        if(mahsup.reduce((t,x)=>t+x.tutarKurus,0)!==onceki || mahsup.some(x=>x.yon!=='KESİNTİ'||x.kaynak!=='EK')) throw hata422('Önceki maaş ödemesi mahsubu Finans kayıtlarıyla eşleşmeli; bordrodan öneriyi yenileyin');
        for(const tur of ['KIDEM','IHBAR'] as const) {
          const beklenen=onerilen.kalemler.filter(x=>x.yon==='HAKEDİŞ'&&x.tur===tur).reduce((t,x)=>t+x.tutarKurus,0);
          const verilen=kalemler.filter(x=>x.yon==='HAKEDİŞ'&&x.tur===tur).reduce((t,x)=>t+x.tutarKurus,0);
          if(beklenen!==verilen) throw hata422(`${tur==='KIDEM'?'Kıdem':'İhbar'} tutarı kesinleşmiş tazminat bordrosuyla eşleşmeli; önce Tazminat bölümünü düzenleyin`);
        }
        const net=kalemler.filter(x=>x.kaynak==='BORDRO').reduce((t,x)=>t+(x.yon==='HAKEDİŞ'?x.tutarKurus:-x.tutarKurus),0);
        if(net!==(onerilen.bordroNetKurus??0)) throw hata422('Ücret hakedişi bordro netiyle eşleşmeli; bütün hakedişler bordrodan gelmelidir');
        if(kalemler.some(x=>x.yon==='HAKEDİŞ'&&x.kaynak!=='BORDRO'&&!['KIDEM','IHBAR'].includes(x.tur))) throw hata422('Ek hakedişleri önce ücret bordrosuna işleyin');
        if(vadeler.length && vadeler.reduce((t,v)=>t+v.tutarKurus,0)!==anlasmaTutarKurus) throw hata422('Taksitlerin toplamı anlaşmanın net tutarına eşit olmalı');
        if(kesinti>hakedis) throw hata422('Kesintiler hakediş toplamını aşamaz');
        if((await q.query(`SELECT 1 FROM arabuluculuk WHERE personel_id=$1 AND bordro_donemi=$2 AND durum IN ('ANLAŞMA','KAPANDI') AND ($3::bigint IS NULL OR id<>$3)`,[girdi.personelId,girdi.bordroDonemi,mevcutId])).rowCount) throw hata422('Aynı dönem için başka kesin arabulucu anlaşması var');
      }
      let kayitId: number;
      const kolonlar = Object.keys(veri).filter((x) => x !== "firma_id");
      if (mevcutId) {
        const eski = (await q.query("SELECT * FROM arabuluculuk WHERE id = $1", [mevcutId])).rows[0];
        await q.query(`UPDATE arabuluculuk SET ${kolonlar.map((c, i) => `${c} = $${i + 2}`).join(", ")}, guncelleme = now() WHERE id = $1`, [mevcutId, ...kolonlar.map((c) => veri[c])]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "arabuluculuk", kayitId: mevcutId, islem: "GÜNCELLE", eski, yeni: veri, ip });
        kayitId = mevcutId;
      } else {
        const tum = Object.keys(veri);
        kayitId = Number((await q.query<{ id: number }>(`INSERT INTO arabuluculuk (${tum.join(", ")}) VALUES (${tum.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, tum.map((c) => veri[c]))).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "arabuluculuk", kayitId, islem: "EKLE", yeni: veri, ip });
      }
      await q.query("DELETE FROM arabuluculuk_kalem WHERE arabuluculuk_id = $1", [kayitId]);
      for (const x of kalemler) await q.query("INSERT INTO arabuluculuk_kalem (arabuluculuk_id, yon, tur, ad, kaynak, tutar_kurus, aciklama, sira) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [kayitId, x.yon, x.tur, x.ad, x.kaynak, x.tutarKurus, x.aciklama, x.sira]);
      await q.query("DELETE FROM arabuluculuk_vade WHERE arabuluculuk_id = $1", [kayitId]);
      for (const v of vadeler) await q.query("INSERT INTO arabuluculuk_vade (arabuluculuk_id, vade_tarihi, tutar_kurus, odeme_tarihi, aciklama, sira) VALUES ($1,$2,$3,$4,$5,$6)", [kayitId, v.vadeTarihi, v.tutarKurus, v.odemeTarihi, v.aciklama, v.sira]);
      return kayitId;
    });
  },

  /** firmaId null = Tüm firmalar: kullanıcının erişebildiği firmaların özetleri birleşir; satırlara firma/şube/lokasyon bağlamı eklenir. */
  async ozet(db: Havuz, k: Kimlik, a: unknown[], bugun = istanbulBugun()): Promise<HukukOzeti> {
    const [firmaId] = dogrula(z.tuple([id.nullable()]), a);
    if (firmaId !== null) {
      firmaKapisi(k, firmaId);
      return this.ozetBagla(db, k, [firmaId], bugun);
    }
    const suzgec = firmaSuzgeci(k);
    const idler = (await db.query<{ id: number }>("SELECT id FROM firma WHERE ($1::bigint[] IS NULL OR id = ANY($1)) ORDER BY kod", [suzgec])).rows.map((r) => Number(r.id));
    return this.ozetBagla(db, k, idler, bugun);
  },

  async ozetBagla(db: Havuz, k: Kimlik, firmaIdler: number[], bugun: string): Promise<HukukOzeti> {
    const parcalar: HukukOzeti[] = [];
    for (const f of firmaIdler) parcalar.push(await this.ozetTek(db, k, f, bugun));
    const kisiler = new Map<number, HukukKisiBaglami>();
    for (const r of (await db.query<{ id: number; firma_id: number; firma_kod: string; sube_kod: string | null; lokasyon_ad: string | null }>(
      `SELECT p.id, p.firma_id, f.kod AS firma_kod, s.kod AS sube_kod, l.ad AS lokasyon_ad
         FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
        WHERE p.firma_id = ANY($1)`, [firmaIdler])).rows) {
      kisiler.set(Number(r.id), { firmaId: Number(r.firma_id), firmaKod: r.firma_kod, subeKod: r.sube_kod, lokasyonAd: r.lokasyon_ad });
    }
    const kodlar = new Map((await db.query<{ id: number; kod: string }>("SELECT id, kod FROM firma WHERE id = ANY($1)", [firmaIdler])).rows.map((r) => [Number(r.id), r.kod] as [number, string]));
    return hukukBaglamiUygula(hukukOzetiBirlestir(parcalar), kisiler, kodlar);
  },

  async ozetTek(db: Havuz, k: Kimlik, firmaId: number, bugun: string): Promise<HukukOzeti> {
    firmaKapisi(k, firmaId);
    const ibanGorur = izinVar(k, "alan.iban"), icraGorur = izinVar(k, "alan.icra");
    const kesilenHarita = new Map((await db.query<{ anahtar: string; toplam: string }>(
      `SELECT v.dosya_id::text AS anahtar, SUM(v.tutar_kurus) AS toplam
         FROM v_icra_kesinti v JOIN personel p ON p.id = v.personel_id
        WHERE p.firma_id = $1 GROUP BY v.dosya_id`, [firmaId])).rows.map((r) => [r.anahtar, Number(r.toplam)]));
    const icraHam = (await db.query<IcraHam>(
      `SELECT i.*, p.ad || ' ' || p.soyad AS personel_ad, p.sicil_no, p.isten_cikis
         FROM icra_dosyasi i JOIN personel p ON p.id = i.personel_id WHERE p.firma_id = $1
        ORDER BY (i.durum = 'KAPANDI'), i.aktif DESC, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", i.sira, i.id`, [firmaId])).rows
      .map((r) => sayilar(r, ["id", "personel_id", "sira", "toplam_borc_kurus", "aylik_tutar_kurus"]));
    const sureler: HukukSuresi[] = [];
    const icralar: IcraTakipSatiri[] = icraHam.map((r) => {
      const kesilenKurus = kesilenHarita.get(String(r.id)) ?? 0;
      const kalanKurus = r.toplam_borc_kurus == null ? null : Math.max(0, r.toplam_borc_kurus - kesilenKurus);
      const cevapKalanGun = r.durum === "AÇIK" && !r.cevap_tarihi && r.cevap_son_tarihi ? gunFarki(bugun, r.cevap_son_tarihi) : null;
      if (cevapKalanGun !== null) sureler.push({
        anahtar: `icra-${r.id}`, kaynak: "İCRA", kayitId: r.id, personelId: r.personel_id,
        baslik: `${r.tur} cevap süresi (${(icraGorur ? [r.icra_dairesi, r.dosya_no] : []).filter(Boolean).join(" ") || `#${r.id}`})`, kisi: r.personel_ad, tarih: r.cevap_son_tarihi!, kalanGun: cevapKalanGun, tur: "İCRA_CEVAP",
      });
      return {
        id: r.id, personelId: r.personel_id, personelAd: r.personel_ad, sicil: r.sicil_no ?? "", istenCikis: r.isten_cikis, tur: r.tur, sira: r.sira, icraDairesi: icraGorur ? r.icra_dairesi : null,
        dosyaNo: icraGorur ? r.dosya_no : null, alacakli: icraGorur ? r.alacakli : null, toplamBorcKurus: r.toplam_borc_kurus, kesilenKurus, kalanKurus, oran: r.oran, aylikTutarKurus: r.aylik_tutar_kurus,
        baslangic: r.baslangic, bitis: r.bitis, aktif: r.aktif === true, tebligTarihi: r.teblig_tarihi, cevapSonTarihi: r.cevap_son_tarihi, cevapTarihi: r.cevap_tarihi,
        cevapKalanGun, durum: r.durum, icraIban: ibanGorur ? r.icra_iban : null, aciklama: icraGorur ? r.aciklama : null,
      };
    });
    const arabHam = (await db.query<ArabuluculukHam>(
      `SELECT a.*, CASE WHEN p.id IS NOT NULL THEN p.ad || ' ' || p.soyad ELSE NULL END AS personel_ad
         FROM arabuluculuk a LEFT JOIN personel p ON p.id = a.personel_id WHERE a.firma_id = $1
        ORDER BY (a.durum = 'KAPANDI'), a.basvuru_tarihi DESC, a.id DESC`, [firmaId])).rows
      .map((r) => sayilar(r, ["id", "firma_id", "personel_id", "anlasma_tutar_kurus", "arabulucu_ucret_kurus"]));
    const kalemMap = new Map<number, ArabuluculukKalem[]>();
    for (const x of (await db.query<KalemHam>(
      `SELECT k.* FROM arabuluculuk_kalem k JOIN arabuluculuk a ON a.id = k.arabuluculuk_id WHERE a.firma_id = $1 ORDER BY k.yon, k.sira, k.id`, [firmaId])).rows.map((r) => sayilar(r, ["id", "arabuluculuk_id", "tutar_kurus"]))) {
      const l = kalemMap.get(x.arabuluculuk_id) ?? [];
      l.push({ id: x.id, yon: x.yon, tur: x.tur, ad: x.ad, kaynak: x.kaynak, tutarKurus: x.tutar_kurus, aciklama: x.aciklama, sira: x.sira });
      kalemMap.set(x.arabuluculuk_id, l);
    }
    const vadeMap = new Map<number, ArabuluculukVade[]>();
    for (const v of (await db.query<VadeHam>(
      `SELECT v.* FROM arabuluculuk_vade v JOIN arabuluculuk a ON a.id = v.arabuluculuk_id WHERE a.firma_id = $1 ORDER BY v.vade_tarihi, v.sira, v.id`, [firmaId])).rows.map((r) => sayilar(r, ["id", "arabuluculuk_id", "tutar_kurus"]))) {
      const l = vadeMap.get(v.arabuluculuk_id) ?? [];
      l.push({ id: v.id, vadeTarihi: v.vade_tarihi, tutarKurus: v.tutar_kurus, odemeTarihi: v.odeme_tarihi, aciklama: v.aciklama, sira: v.sira });
      vadeMap.set(v.arabuluculuk_id, l);
    }
    const bordroCache = new Map<string, Map<number, number>>();
    const bordroNetAl = async (donem: string, personelId: number): Promise<number | null> => {
      let m = bordroCache.get(donem);
      if (!m) {
        const [y, ay] = donem.split("-").map(Number) as [number, number];
        m = new Map<number, number>();
        for (const s of (await bordroGetir(db, firmaId, y, ay)).satirlar) { if (!s.sonuc) continue; m.set(s.personelId, (m.get(s.personelId) ?? 0) + kurusa(String(s.sonuc.netOdenecek))); }
        bordroCache.set(donem, m);
      }
      return m.get(personelId) ?? null;
    };
    const arabuluculuklar: ArabuluculukSatiri[] = [];
    for (const r of arabHam) {
      const kisi = r.personel_ad ?? r.basvurucu ?? "—";
      const kalemler = kalemMap.get(r.id) ?? [], vadeler = vadeMap.get(r.id) ?? [];
      const hakedisToplamKurus = kalemler.filter((x) => x.yon === "HAKEDİŞ").reduce((t, x) => t + x.tutarKurus, 0);
      const kesintiToplamKurus = kalemler.filter((x) => x.yon === "KESİNTİ").reduce((t, x) => t + x.tutarKurus, 0);
      const vadeToplamKurus = vadeler.reduce((t, v) => t + v.tutarKurus, 0);
      const vadeFarkKurus = vadeler.length && r.anlasma_tutar_kurus != null ? vadeToplamKurus - r.anlasma_tutar_kurus : null;
      let mutabakat: ArabuluculukBordroMutabakat | null = null;
      if (r.bordro_donemi && r.personel_id !== null) {
        const bordroNetKurus = await bordroNetAl(r.bordro_donemi, r.personel_id);
        const kalemBordroNetKurus = kalemler.filter((x) => x.kaynak === "BORDRO").reduce((t, x) => t + (x.yon === "HAKEDİŞ" ? x.tutarKurus : -x.tutarKurus), 0);
        const farkKurus = bordroNetKurus === null ? null : kalemBordroNetKurus - bordroNetKurus;
        mutabakat = { donem: r.bordro_donemi, bordroNetKurus, kalemBordroNetKurus, farkKurus, uyumlu: farkKurus === 0 };
      }
      const toplantiKalanGun = (r.durum === "BAŞVURU" || r.durum === "GÖRÜŞME") && r.toplanti_tarihi ? gunFarki(bugun, r.toplanti_tarihi) : null;
      if (toplantiKalanGun !== null) sureler.push({ anahtar: `arab-t-${r.id}`, kaynak: "ARABULUCULUK", kayitId: r.id, personelId: r.personel_id, baslik: `Arabuluculuk toplantısı (${r.buro_dosya_no || `#${r.id}`})`, kisi, tarih: r.toplanti_tarihi!, kalanGun: toplantiKalanGun, tur: "TOPLANTI" });
      let odemeKalanGun: number | null = null;
      if (r.durum === "ANLAŞMA") {
        if (vadeler.length > 0) {
          for (const v of vadeler.filter((x) => !x.odemeTarihi)) {
            const kalan = gunFarki(bugun, v.vadeTarihi);
            if (odemeKalanGun === null || kalan < odemeKalanGun) odemeKalanGun = kalan;
            sureler.push({ anahtar: `arab-v-${v.id ?? v.sira}`, kaynak: "ARABULUCULUK", kayitId: r.id, personelId: r.personel_id, baslik: `Arabuluculuk vadesi (${r.buro_dosya_no || `#${r.id}`})`, kisi, tarih: v.vadeTarihi, kalanGun: kalan, tur: "ODEME" });
          }
        } else if (!r.odeme_tarihi && r.odeme_vadesi) {
          odemeKalanGun = gunFarki(bugun, r.odeme_vadesi);
          sureler.push({ anahtar: `arab-o-${r.id}`, kaynak: "ARABULUCULUK", kayitId: r.id, personelId: r.personel_id, baslik: `Arabuluculuk anlaşma ödemesi (${r.buro_dosya_no || `#${r.id}`})`, kisi, tarih: r.odeme_vadesi, kalanGun: odemeKalanGun, tur: "ODEME" });
        }
      }
      arabuluculuklar.push({
        id: r.id, firmaId: r.firma_id, personelId: r.personel_id, personelAd: r.personel_ad, basvurucu: kisi, basvuruTarihi: r.basvuru_tarihi, arabulucu: r.arabulucu, buroDosyaNo: r.buro_dosya_no,
        toplantiTarihi: r.toplanti_tarihi, toplantiKalanGun, durum: r.durum, anlasmaTarihi: r.anlasma_tarihi, anlasmaTutarKurus: r.anlasma_tutar_kurus, odemeVadesi: r.odeme_vadesi, odemeKalanGun,
        odemeTarihi: r.odeme_tarihi, bordroDonemi: r.bordro_donemi, arabulucuUcretPayi: r.arabulucu_ucret_payi, arabulucuUcretKurus: r.arabulucu_ucret_kurus,
        hakedisToplamKurus, kesintiToplamKurus, vadeToplamKurus, vadeFarkKurus, kalemler, vadeler, mutabakat, aciklama: r.aciklama,
      });
    }
    sureler.sort((x, y) => x.kalanGun - y.kalanGun || x.tarih.localeCompare(y.tarih));
    return { bugun, icralar, arabuluculuklar, sureler };
  },
};

/** O ayın bordrosu arabuluculuk anlaşmasına dahil edilen personeller (maaş listesi/finans planında ödemeye çıkmaz). */
export async function arabuluculukBordroDahilKisiler(q: { query: Havuz["query"] }, firmaId: number, yil: number, ay: number): Promise<Set<number>> {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  return new Set((await q.query<{ personel_id: number }>(
    `SELECT DISTINCT personel_id FROM arabuluculuk WHERE firma_id = $1 AND personel_id IS NOT NULL AND bordro_donemi = $2 AND durum IN ('ANLAŞMA', 'KAPANDI')`,
    [firmaId, donem])).rows.map((r) => Number(r.personel_id)));
}

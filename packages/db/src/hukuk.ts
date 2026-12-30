/**
 * Hukuki takip (Faz 10c): icra/nafaka dosya takibi, cevap süreleri (İİK m.355 — 7 gün, hukuki teyit AÇIK)
 * ve arabuluculuk süreçleri (başvuru, toplantı, anlaşma kalemleri, bordro mutabakatı ve çoklu vadeler).
 */
import { bordroGetir } from "./bordro.js";
import { denetle, type Kayit } from "./kayitlar.js";
import { hukukBaglamiUygula, hukukOzetiBirlestir, type HukukKisiBaglami } from "./hukuk-saf.js";
import { kurusa } from "./para.js";
import type {
  ArabulucuUcretPayi, ArabuluculukBordroMutabakat, ArabuluculukDurumu, ArabuluculukKalem,
  ArabuluculukKalemKaynagi, ArabuluculukKalemTuru, ArabuluculukKalemYonu, ArabuluculukKayitGirdi,
  ArabuluculukOneri, ArabuluculukSatiri, ArabuluculukVade, HukukOzeti, HukukSuresi, IcraDurumu, IcraTakipSatiri,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

/** İİK m.355 maaş haczi müzekkeresine cevap süresi (gün; hukuki teyit AÇIK). */
export const ICRA_CEVAP_GUN = 7;

const TARIH_DESENI = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DONEM_DESENI = /^\d{4}-(0[1-9]|1[0-2])$/;

function tarihGecerliMi(t: string): boolean {
  if (!TARIH_DESENI.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

export function cevapSonTarihiOner(tebligTarihi: string, gun = ICRA_CEVAP_GUN): string {
  if (!tarihGecerliMi(tebligTarihi)) throw new Error("Geçersiz tebliğ tarihi (YYYY-AA-GG)");
  const d = new Date(`${tebligTarihi}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
}

export function gunFarki(bugun: string, hedef: string): number {
  const a = new Date(`${bugun}T00:00:00Z`).getTime();
  const b = new Date(`${hedef}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

const istanbulBugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

/** Arabuluculuk kayıt öncesi kontrol (kayit:* kanalları). */
export function arabuluculukKontrol(vt: Veritabani, kayit: Kayit | null, id?: number): void {
  if (!kayit) return;
  const eski = id ? vt.tek<Kayit>("SELECT * FROM arabuluculuk WHERE id = :id", { id }) : undefined;
  if (id && !eski) throw new Error("Kayıt bulunamadı");
  const y = { ...(eski ?? {}), ...kayit };
  const firmaId = Number(y.firma_id);
  if (!vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: firmaId })) throw new Error("Firma bulunamadı");
  if (eski && Number(eski.firma_id) !== firmaId) throw new Error("Kaydın firması değiştirilemez");

  const pid = y.personel_id == null || y.personel_id === "" ? null : Number(y.personel_id);
  if (pid !== null) {
    const p = vt.tek<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = :p", { p: pid });
    if (!p || p.firma_id !== firmaId) throw new Error("Seçilen personel bu firmaya ait değil");
  } else if (!String(y.basvurucu ?? "").trim()) {
    throw new Error("Personel seçilmediyse başvurucu adını yazın");
  }

  const basvuru = String(y.basvuru_tarihi ?? "");
  if (!tarihGecerliMi(basvuru)) throw new Error("Başvuru tarihi geçersiz (YYYY-AA-GG)");
  for (const [alan, ad] of [
    ["toplanti_tarihi", "Toplantı tarihi"], ["anlasma_tarihi", "Anlaşma tarihi"],
    ["odeme_vadesi", "Ödeme vadesi"], ["odeme_tarihi", "Ödeme tarihi"],
  ] as const) {
    const v = y[alan];
    if (v != null && v !== "" && !tarihGecerliMi(String(v))) throw new Error(`${ad} geçersiz (YYYY-AA-GG)`);
  }
  if (y.bordro_donemi != null && y.bordro_donemi !== "" && !DONEM_DESENI.test(String(y.bordro_donemi))) {
    throw new Error("Bordro dönemi geçersiz (YYYY-AA)");
  }
  if (y.arabulucu_ucret_payi != null && y.arabulucu_ucret_payi !== ""
    && !["İŞVEREN", "ORTAK", "PERSONEL"].includes(String(y.arabulucu_ucret_payi))) {
    throw new Error("Arabulucu ücret paylaşımı geçersiz");
  }
  for (const [alan, ad] of [["anlasma_tutar_kurus", "Anlaşma tutarı"], ["arabulucu_ucret_kurus", "Arabulucu ücreti"]] as const) {
    const v = y[alan];
    if (v != null && v !== "") {
      const t = Number(v);
      if (!Number.isInteger(t) || t < 0) throw new Error(`${ad} 0 veya büyük kuruş olmalı`);
    }
  }
}

interface IcraHam {
  id: number;
  personel_id: number;
  personel_ad: string;
  sicil_no: string | null;
  isten_cikis: string | null;
  tur: "HACİZ" | "NAFAKA";
  sira: number;
  icra_dairesi: string | null;
  dosya_no: string | null;
  alacakli: string | null;
  toplam_borc_kurus: number | null;
  oran: string;
  aylik_tutar_kurus: number | null;
  baslangic: string;
  bitis: string | null;
  aktif: number;
  teblig_tarihi: string | null;
  cevap_son_tarihi: string | null;
  cevap_tarihi: string | null;
  durum: IcraDurumu;
  icra_iban: string | null;
  aciklama: string | null;
}

interface ArabuluculukHam {
  id: number;
  firma_id: number;
  personel_id: number | null;
  personel_ad: string | null;
  basvurucu: string | null;
  basvuru_tarihi: string;
  arabulucu: string | null;
  buro_dosya_no: string | null;
  toplanti_tarihi: string | null;
  durum: ArabuluculukDurumu;
  anlasma_tarihi: string | null;
  anlasma_tutar_kurus: number | null;
  odeme_vadesi: string | null;
  odeme_tarihi: string | null;
  bordro_donemi: string | null;
  arabulucu_ucret_payi: ArabulucuUcretPayi | null;
  arabulucu_ucret_kurus: number | null;
  aciklama: string | null;
}

interface KalemHam {
  id: number;
  arabuluculuk_id: number;
  yon: ArabuluculukKalemYonu;
  tur: ArabuluculukKalemTuru;
  ad: string;
  kaynak: ArabuluculukKalemKaynagi;
  tutar_kurus: number;
  aciklama: string | null;
  sira: number;
}

interface VadeHam {
  id: number;
  arabuluculuk_id: number;
  vade_tarihi: string;
  tutar_kurus: number;
  odeme_tarihi: string | null;
  aciklama: string | null;
  sira: number;
}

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

/** Personelin çıkış kaydından (kıdem) ve ilgili ay bordrosundan arabuluculuk kalem önerisi üretir. */
export function arabuluculukBordrodanOner(
  vt: Veritabani, firmaId: number, personelId: number, bordroDonemi?: string | null,
): ArabuluculukOneri {
  const p = vt.tek<{ id: number; firma_id: number; isten_cikis: string | null }>(
    "SELECT id, firma_id, isten_cikis FROM personel WHERE id = :id", { id: personelId });
  if (!p || p.firma_id !== firmaId) throw new Error("Personel bu firmada bulunamadı");

  const cikis = vt.tek<{
    cikis_tarihi: string; kidem_brut_kurus: number; kidem_damga_kurus: number;
    ihbar_kurus: number; ihbar_gun: number | null; izin_kurus: number; izin_gun: string; bordroya_yaz: number;
  }>("SELECT cikis_tarihi, kidem_brut_kurus, kidem_damga_kurus, ihbar_kurus, ihbar_gun, izin_kurus, izin_gun, bordroya_yaz FROM cikis_kaydi WHERE personel_id = :p",
    { p: personelId });

  const hedefDonem = bordroDonemi?.trim() || cikis?.cikis_tarihi.slice(0, 7) || p.isten_cikis?.slice(0, 7) || null;
  if (hedefDonem && !DONEM_DESENI.test(hedefDonem)) throw new Error("Bordro dönemi YYYY-AA biçiminde olmalı");

  const kalemler: ArabuluculukKalem[] = [];
  const uyarilar: string[] = [];
  let sira = 1;

  if (cikis && cikis.kidem_brut_kurus > 0) {
    const netKidem = Math.max(0, cikis.kidem_brut_kurus - cikis.kidem_damga_kurus);
    kalemler.push({
      yon: "HAKEDİŞ", tur: "KIDEM", ad: "Kıdem Tazminatı", kaynak: "KIDEM",
      tutarKurus: netKidem, aciklama: `Net kıdem (${cikis.cikis_tarihi.slice(0, 10).split("-").reverse().join(".")})`, sira: sira++,
    });
  }

  let bordroNetKurus: number | null = null;
  if (hedefDonem) {
    const [yil, ay] = hedefDonem.split("-").map(Number) as [number, number];
    const bordro = bordroGetir(vt, firmaId, yil, ay);
    const satirlar = bordro.satirlar.filter((s) => s.personelId === personelId && s.sonuc);
    if (satirlar.length) {
      bordroNetKurus = satirlar.reduce((t, s) => t + kurusa(String(s.sonuc!.netOdenecek)), 0);
      const ekHakedis: ArabuluculukKalem[] = [];
      const kesintiler: ArabuluculukKalem[] = [];

      const kalemToplam = new Map<string, number>();
      const kesintiToplam = new Map<string, number>();
      let primGunu = 0;
      for (const s of satirlar) {
        primGunu += s.puantaj.primGunu;
        const kList = (s.sonuc!.kalemler as Array<{ ad: string; net: string }> | undefined) ?? [];
        for (const k of kList) {
          const kr = kurusa(k.net);
          if (kr > 0) kalemToplam.set(k.ad, (kalemToplam.get(k.ad) ?? 0) + kr);
        }
        for (const [ad, kr] of Object.entries(s.puantaj.kesintiler)) {
          if (kr > 0) kesintiToplam.set(ad, (kesintiToplam.get(ad) ?? 0) + kr);
        }
      }

      let ekNetToplam = 0;
      for (const [ad, kr] of kalemToplam) {
        ekNetToplam += kr;
        ekHakedis.push({ yon: "HAKEDİŞ", tur: odemeKalemTuru(ad), ad, kaynak: "BORDRO", tutarKurus: kr, aciklama: null, sira: 0 });
      }
      let kesToplam = 0;
      for (const [ad, kr] of kesintiToplam) {
        kesToplam += kr;
        kesintiler.push({ yon: "KESİNTİ", tur: kesintiKalemTuru(ad), ad, kaynak: "BORDRO", tutarKurus: kr, aciklama: null, sira: 0 });
      }

      const maasNet = bordroNetKurus + kesToplam - ekNetToplam;
      if (maasNet < 0) uyarilar.push("Kesintiler bordro kazancını aştığı için maaş kalemi 0 alındı");
      if (maasNet > 0) {
        kalemler.push({
          yon: "HAKEDİŞ", tur: "MAAS", ad: "Maaş", kaynak: "BORDRO", tutarKurus: maasNet,
          aciklama: primGunu < 30 ? `${primGunu} günlük maaş` : null, sira: sira++,
        });
      }
      for (const k of ekHakedis) kalemler.push({ ...k, sira: sira++ });
      if (cikis && cikis.bordroya_yaz === 0 && cikis.cikis_tarihi.slice(0, 7) === hedefDonem && (cikis.ihbar_kurus > 0 || cikis.izin_kurus > 0)) {
        uyarilar.push("Çıkış hesabındaki ihbar ve izin ücreti bordroya yazılmamış; tutarlar çıkış kaydından eklendi.");
        if (cikis.ihbar_kurus > 0) kalemler.push({ yon: "HAKEDİŞ", tur: "IHBAR", ad: "İhbar Tazminatı (brüt)", kaynak: "EK", tutarKurus: cikis.ihbar_kurus, aciklama: cikis.ihbar_gun ? `${cikis.ihbar_gun} gün` : null, sira: sira++ });
        if (cikis.izin_kurus > 0) kalemler.push({ yon: "HAKEDİŞ", tur: "YILLIK_IZIN", ad: "Yıllık İzin Ücreti", kaynak: "EK", tutarKurus: cikis.izin_kurus, aciklama: `${cikis.izin_gun} gün`, sira: sira++ });
      }
      let ks = 1;
      for (const k of kesintiler) kalemler.push({ ...k, sira: ks++ });
    } else {
      uyarilar.push(`${hedefDonem} ayında bordro satırı bulunamadı`);
      if (cikis) {
        if (cikis.ihbar_kurus > 0) {
          kalemler.push({ yon: "HAKEDİŞ", tur: "IHBAR", ad: "İhbar Tazminatı (brüt)", kaynak: "EK", tutarKurus: cikis.ihbar_kurus, aciklama: cikis.ihbar_gun ? `${cikis.ihbar_gun} gün` : null, sira: sira++ });
        }
        if (cikis.izin_kurus > 0) {
          kalemler.push({ yon: "HAKEDİŞ", tur: "YILLIK_IZIN", ad: "Yıllık İzin Ücreti", kaynak: "EK", tutarKurus: cikis.izin_kurus, aciklama: `${cikis.izin_gun} gün`, sira: sira++ });
        }
      }
    }
  }

  return { bordroDonemi: hedefDonem, kalemler, bordroNetKurus, uyarilar };
}

/** Arabuluculuk kaydını kalemleri ve vadeleriyle tek işlemde kaydeder. */
export function arabuluculukKaydet(vt: Veritabani, firmaId: number, girdi: ArabuluculukKayitGirdi): number {
  return vt.islem(() => {
    const kalemler = girdi.kalemler.map((k, i) => {
      if (!k.ad.trim()) throw new Error("Kalem adı boş olamaz");
      if (!Number.isInteger(k.tutarKurus) || k.tutarKurus < 0) throw new Error(`${k.ad}: tutar geçersiz`);
      return { ...k, ad: k.ad.trim(), aciklama: k.aciklama?.trim() || null, sira: i + 1 };
    });
    const vadeler = girdi.vadeler.map((v, i) => {
      if (!tarihGecerliMi(v.vadeTarihi)) throw new Error("Vade tarihi geçersiz (YYYY-AA-GG)");
      if (v.odemeTarihi && !tarihGecerliMi(v.odemeTarihi)) throw new Error("Vade ödeme tarihi geçersiz (YYYY-AA-GG)");
      if (!Number.isInteger(v.tutarKurus) || v.tutarKurus < 0) throw new Error("Vade tutarı geçersiz");
      return { ...v, odemeTarihi: v.odemeTarihi || null, aciklama: v.aciklama?.trim() || null, sira: i + 1 };
    }).sort((a, b) => a.vadeTarihi.localeCompare(b.vadeTarihi));

    const hakedis = kalemler.filter((k) => k.yon === "HAKEDİŞ").reduce((t, k) => t + k.tutarKurus, 0);
    const kesinti = kalemler.filter((k) => k.yon === "KESİNTİ").reduce((t, k) => t + k.tutarKurus, 0);
    const anlasmaTutarKurus = kalemler.length > 0 ? Math.max(0, hakedis - kesinti) : girdi.anlasmaTutarKurus;

    const odemeVadesi = vadeler.length > 0 ? vadeler[0]!.vadeTarihi : (girdi.odemeVadesi || null);
    let odemeTarihi = girdi.odemeTarihi || null;
    if (vadeler.length > 0) {
      odemeTarihi = vadeler.every((v) => !!v.odemeTarihi)
        ? vadeler.map((v) => v.odemeTarihi!).sort().at(-1)!
        : null;
    }

    const veri: Record<string, string | number | null> = {
      firma_id: firmaId,
      personel_id: girdi.personelId,
      basvurucu: girdi.basvurucu?.trim() || null,
      basvuru_tarihi: girdi.basvuruTarihi,
      arabulucu: girdi.arabulucu?.trim() || null,
      buro_dosya_no: girdi.buroDosyaNo?.trim() || null,
      toplanti_tarihi: girdi.toplantiTarihi || null,
      durum: girdi.durum,
      anlasma_tarihi: girdi.anlasmaTarihi || null,
      anlasma_tutar_kurus: anlasmaTutarKurus,
      odeme_vadesi: odemeVadesi,
      odeme_tarihi: odemeTarihi,
      bordro_donemi: girdi.bordroDonemi || null,
      arabulucu_ucret_payi: girdi.arabulucuUcretPayi || null,
      arabulucu_ucret_kurus: girdi.arabulucuUcretKurus,
      aciklama: girdi.aciklama?.trim() || null,
    };

    const id = girdi.id ? Number(girdi.id) : null;
    arabuluculukKontrol(vt, veri, id ?? undefined);

    let kayitId: number;
    if (id) {
      const eski = vt.tek<Kayit>("SELECT * FROM arabuluculuk WHERE id = :id", { id });
      vt.calistir(
        `UPDATE arabuluculuk SET
           personel_id = :personel_id, basvurucu = :basvurucu, basvuru_tarihi = :basvuru_tarihi,
           arabulucu = :arabulucu, buro_dosya_no = :buro_dosya_no, toplanti_tarihi = :toplanti_tarihi,
           durum = :durum, anlasma_tarihi = :anlasma_tarihi, anlasma_tutar_kurus = :anlasma_tutar_kurus,
           odeme_vadesi = :odeme_vadesi, odeme_tarihi = :odeme_tarihi, bordro_donemi = :bordro_donemi,
           arabulucu_ucret_payi = :arabulucu_ucret_payi, arabulucu_ucret_kurus = :arabulucu_ucret_kurus,
           aciklama = :aciklama, guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')
         WHERE id = :id`,
        { ...veri, id });
      denetle(vt, "arabuluculuk", id, "GÜNCELLE", eski, veri);
      kayitId = id;
    } else {
      kayitId = vt.calistir(
        `INSERT INTO arabuluculuk (
           firma_id, personel_id, basvurucu, basvuru_tarihi, arabulucu, buro_dosya_no, toplanti_tarihi,
           durum, anlasma_tarihi, anlasma_tutar_kurus, odeme_vadesi, odeme_tarihi, bordro_donemi,
           arabulucu_ucret_payi, arabulucu_ucret_kurus, aciklama
         ) VALUES (
           :firma_id, :personel_id, :basvurucu, :basvuru_tarihi, :arabulucu, :buro_dosya_no, :toplanti_tarihi,
           :durum, :anlasma_tarihi, :anlasma_tutar_kurus, :odeme_vadesi, :odeme_tarihi, :bordro_donemi,
           :arabulucu_ucret_payi, :arabulucu_ucret_kurus, :aciklama
         )`,
        veri).sonId;
      denetle(vt, "arabuluculuk", kayitId, "EKLE", undefined, veri);
    }

    vt.calistir("DELETE FROM arabuluculuk_kalem WHERE arabuluculuk_id = :id", { id: kayitId });
    const kEkle = vt.db.prepare(
      "INSERT INTO arabuluculuk_kalem (arabuluculuk_id, yon, tur, ad, kaynak, tutar_kurus, aciklama, sira) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const k of kalemler) kEkle.run(kayitId, k.yon, k.tur, k.ad, k.kaynak, k.tutarKurus, k.aciklama, k.sira);

    vt.calistir("DELETE FROM arabuluculuk_vade WHERE arabuluculuk_id = :id", { id: kayitId });
    const vEkle = vt.db.prepare(
      "INSERT INTO arabuluculuk_vade (arabuluculuk_id, vade_tarihi, tutar_kurus, odeme_tarihi, aciklama, sira) VALUES (?, ?, ?, ?, ?, ?)");
    for (const v of vadeler) vEkle.run(kayitId, v.vadeTarihi, v.tutarKurus, v.odemeTarihi, v.aciklama, v.sira);

    return kayitId;
  });
}

/** O ayın bordrosu arabuluculuk anlaşmasına dahil edilen personeller (Banka ödeme listesinde ödemeye çıkmaz). */
export function arabuluculukBordroDahilKisiler(vt: Veritabani, firmaId: number, yil: number, ay: number): Set<number> {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`;
  return new Set(vt.tum<{ personel_id: number }>(
    `SELECT DISTINCT personel_id FROM arabuluculuk
     WHERE firma_id = :f AND personel_id IS NOT NULL AND bordro_donemi = :d AND durum IN ('ANLAŞMA', 'KAPANDI')`,
    { f: firmaId, d: donem }).map((r) => r.personel_id));
}

function hukukOzetiTekFirma(vt: Veritabani, firmaId: number, bugun = istanbulBugun()): HukukOzeti {
  const kesilenHarita = new Map(vt.tum<{ anahtar: string; toplam: number }>(
    `SELECT j.key AS anahtar, SUM(CAST(j.value AS INTEGER)) AS toplam
     FROM bordro_satiri b
     JOIN personel p ON p.id = b.personel_id,
          json_each(b.girdi, '$.icra') j
     WHERE p.firma_id = :f
     GROUP BY j.key`,
    { f: firmaId }).map((r) => [r.anahtar, r.toplam]));

  const icraHam = vt.tum<IcraHam>(
    `SELECT i.*, p.ad || ' ' || p.soyad AS personel_ad, p.sicil_no, p.isten_cikis
     FROM icra_dosyasi i JOIN personel p ON p.id = i.personel_id
     WHERE p.firma_id = :f
     ORDER BY (i.durum = 'KAPANDI'), i.aktif DESC, p.ad, p.soyad, i.sira, i.id`,
    { f: firmaId });

  const sureler: HukukSuresi[] = [];
  const icralar: IcraTakipSatiri[] = icraHam.map((r) => {
    const kesilenKurus = kesilenHarita.get(String(r.id)) ?? 0;
    const kalanKurus = r.toplam_borc_kurus == null ? null : Math.max(0, r.toplam_borc_kurus - kesilenKurus);
    const cevapKalanGun = r.durum === "AÇIK" && !r.cevap_tarihi && r.cevap_son_tarihi
      ? gunFarki(bugun, r.cevap_son_tarihi)
      : null;
    if (cevapKalanGun !== null) {
      sureler.push({
        anahtar: `icra-${r.id}`, kaynak: "İCRA", kayitId: r.id, personelId: r.personel_id,
        baslik: `${r.tur} cevap süresi (${[r.icra_dairesi, r.dosya_no].filter(Boolean).join(" ") || `#${r.id}`})`,
        kisi: r.personel_ad, tarih: r.cevap_son_tarihi!, kalanGun: cevapKalanGun, tur: "İCRA_CEVAP",
      });
    }
    return {
      id: r.id, personelId: r.personel_id, personelAd: r.personel_ad, sicil: r.sicil_no ?? "", istenCikis: r.isten_cikis,
      tur: r.tur, sira: r.sira, icraDairesi: r.icra_dairesi, dosyaNo: r.dosya_no, alacakli: r.alacakli,
      toplamBorcKurus: r.toplam_borc_kurus, kesilenKurus, kalanKurus, oran: r.oran, aylikTutarKurus: r.aylik_tutar_kurus,
      baslangic: r.baslangic, bitis: r.bitis, aktif: r.aktif === 1,
      tebligTarihi: r.teblig_tarihi, cevapSonTarihi: r.cevap_son_tarihi, cevapTarihi: r.cevap_tarihi,
      cevapKalanGun, durum: r.durum, icraIban: r.icra_iban, aciklama: r.aciklama,
    };
  });

  const arabHam = vt.tum<ArabuluculukHam>(
    `SELECT a.*, CASE WHEN p.id IS NOT NULL THEN p.ad || ' ' || p.soyad ELSE NULL END AS personel_ad
     FROM arabuluculuk a LEFT JOIN personel p ON p.id = a.personel_id
     WHERE a.firma_id = :f
     ORDER BY (a.durum = 'KAPANDI'), a.basvuru_tarihi DESC, a.id DESC`,
    { f: firmaId });

  const kalemMap = new Map<number, ArabuluculukKalem[]>();
  for (const k of vt.tum<KalemHam>(
    `SELECT k.* FROM arabuluculuk_kalem k JOIN arabuluculuk a ON a.id = k.arabuluculuk_id
     WHERE a.firma_id = :f ORDER BY k.yon, k.sira, k.id`, { f: firmaId })) {
    const l = kalemMap.get(k.arabuluculuk_id) ?? [];
    l.push({ id: k.id, yon: k.yon, tur: k.tur, ad: k.ad, kaynak: k.kaynak, tutarKurus: k.tutar_kurus, aciklama: k.aciklama, sira: k.sira });
    kalemMap.set(k.arabuluculuk_id, l);
  }
  const vadeMap = new Map<number, ArabuluculukVade[]>();
  for (const v of vt.tum<VadeHam>(
    `SELECT v.* FROM arabuluculuk_vade v JOIN arabuluculuk a ON a.id = v.arabuluculuk_id
     WHERE a.firma_id = :f ORDER BY v.vade_tarihi, v.sira, v.id`, { f: firmaId })) {
    const l = vadeMap.get(v.arabuluculuk_id) ?? [];
    l.push({ id: v.id, vadeTarihi: v.vade_tarihi, tutarKurus: v.tutar_kurus, odemeTarihi: v.odeme_tarihi, aciklama: v.aciklama, sira: v.sira });
    vadeMap.set(v.arabuluculuk_id, l);
  }

  const bordroCache = new Map<string, Map<number, number>>();
  const bordroNetAl = (donem: string, personelId: number): number | null => {
    let m = bordroCache.get(donem);
    if (!m) {
      const [y, a] = donem.split("-").map(Number) as [number, number];
      m = new Map<number, number>();
      for (const s of bordroGetir(vt, firmaId, y, a).satirlar) {
        if (!s.sonuc) continue;
        m.set(s.personelId, (m.get(s.personelId) ?? 0) + kurusa(String(s.sonuc.netOdenecek)));
      }
      bordroCache.set(donem, m);
    }
    return m.get(personelId) ?? null;
  };

  const arabuluculuklar: ArabuluculukSatiri[] = arabHam.map((r) => {
    const kisi = r.personel_ad ?? r.basvurucu ?? "—";
    const kalemler = kalemMap.get(r.id) ?? [];
    const vadeler = vadeMap.get(r.id) ?? [];
    const hakedisToplamKurus = kalemler.filter((k) => k.yon === "HAKEDİŞ").reduce((t, k) => t + k.tutarKurus, 0);
    const kesintiToplamKurus = kalemler.filter((k) => k.yon === "KESİNTİ").reduce((t, k) => t + k.tutarKurus, 0);
    const vadeToplamKurus = vadeler.reduce((t, v) => t + v.tutarKurus, 0);
    const vadeFarkKurus = vadeler.length && r.anlasma_tutar_kurus != null ? vadeToplamKurus - r.anlasma_tutar_kurus : null;

    let mutabakat: ArabuluculukBordroMutabakat | null = null;
    if (r.bordro_donemi && r.personel_id !== null) {
      const bordroNetKurus = bordroNetAl(r.bordro_donemi, r.personel_id);
      const kalemBordroNetKurus = kalemler
        .filter((k) => k.kaynak === "BORDRO")
        .reduce((t, k) => t + (k.yon === "HAKEDİŞ" ? k.tutarKurus : -k.tutarKurus), 0);
      const farkKurus = bordroNetKurus === null ? null : kalemBordroNetKurus - bordroNetKurus;
      mutabakat = { donem: r.bordro_donemi, bordroNetKurus, kalemBordroNetKurus, farkKurus, uyumlu: farkKurus === 0 };
    }

    const toplantiKalanGun = (r.durum === "BAŞVURU" || r.durum === "GÖRÜŞME") && r.toplanti_tarihi
      ? gunFarki(bugun, r.toplanti_tarihi)
      : null;
    if (toplantiKalanGun !== null) {
      sureler.push({
        anahtar: `arab-t-${r.id}`, kaynak: "ARABULUCULUK", kayitId: r.id, personelId: r.personel_id,
        baslik: `Arabuluculuk toplantısı (${r.buro_dosya_no || `#${r.id}`})`,
        kisi, tarih: r.toplanti_tarihi!, kalanGun: toplantiKalanGun, tur: "TOPLANTI",
      });
    }

    let odemeKalanGun: number | null = null;
    if (r.durum === "ANLAŞMA") {
      if (vadeler.length > 0) {
        const bekleyenler = vadeler.filter((v) => !v.odemeTarihi);
        for (const v of bekleyenler) {
          const kalan = gunFarki(bugun, v.vadeTarihi);
          if (odemeKalanGun === null || kalan < odemeKalanGun) odemeKalanGun = kalan;
          sureler.push({
            anahtar: `arab-v-${v.id ?? v.sira}`, kaynak: "ARABULUCULUK", kayitId: r.id, personelId: r.personel_id,
            baslik: `Arabuluculuk vadesi (${r.buro_dosya_no || `#${r.id}`})`,
            kisi, tarih: v.vadeTarihi, kalanGun: kalan, tur: "ODEME",
          });
        }
      } else if (!r.odeme_tarihi && r.odeme_vadesi) {
        odemeKalanGun = gunFarki(bugun, r.odeme_vadesi);
        sureler.push({
          anahtar: `arab-o-${r.id}`, kaynak: "ARABULUCULUK", kayitId: r.id, personelId: r.personel_id,
          baslik: `Arabuluculuk anlaşma ödemesi (${r.buro_dosya_no || `#${r.id}`})`,
          kisi, tarih: r.odeme_vadesi, kalanGun: odemeKalanGun, tur: "ODEME",
        });
      }
    }

    return {
      id: r.id, firmaId: r.firma_id, personelId: r.personel_id, personelAd: r.personel_ad, basvurucu: kisi,
      basvuruTarihi: r.basvuru_tarihi, arabulucu: r.arabulucu, buroDosyaNo: r.buro_dosya_no,
      toplantiTarihi: r.toplanti_tarihi, toplantiKalanGun, durum: r.durum,
      anlasmaTarihi: r.anlasma_tarihi, anlasmaTutarKurus: r.anlasma_tutar_kurus,
      odemeVadesi: r.odeme_vadesi, odemeKalanGun, odemeTarihi: r.odeme_tarihi,
      bordroDonemi: r.bordro_donemi, arabulucuUcretPayi: r.arabulucu_ucret_payi, arabulucuUcretKurus: r.arabulucu_ucret_kurus,
      hakedisToplamKurus, kesintiToplamKurus, vadeToplamKurus, vadeFarkKurus, kalemler, vadeler, mutabakat,
      aciklama: r.aciklama,
    };
  });

  sureler.sort((a, b) => a.kalanGun - b.kalanGun || a.tarih.localeCompare(b.tarih));
  return { bugun, icralar, arabuluculuklar, sureler };
}

/** firmaId null = Tüm firmalar. Satırlara firma / SGK şube / kadro lokasyonu bağlamı eklenir. */
export function hukukOzeti(vt: Veritabani, firmaId: number | null, bugun = istanbulBugun()): HukukOzeti {
  const firmalar = vt.tum<{ id: number; kod: string }>("SELECT id, kod FROM firma ORDER BY kod").filter((f) => firmaId == null || f.id === firmaId);
  const birlesik = hukukOzetiBirlestir(firmalar.map((f) => hukukOzetiTekFirma(vt, f.id, bugun)));
  const kisiler = new Map<number, HukukKisiBaglami>();
  for (const r of vt.tum<{ id: number; firma_id: number; firma_kod: string; sube_kod: string | null; lokasyon_ad: string | null }>(
    `SELECT p.id, p.firma_id, f.kod AS firma_kod, s.kod AS sube_kod, l.ad AS lokasyon_ad
     FROM personel p JOIN firma f ON f.id = p.firma_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE (:f IS NULL OR p.firma_id = :f)`, { f: firmaId })) {
    kisiler.set(r.id, { firmaId: r.firma_id, firmaKod: r.firma_kod, subeKod: r.sube_kod, lokasyonAd: r.lokasyon_ad });
  }
  return hukukBaglamiUygula(birlesik, kisiler, new Map(firmalar.map((f) => [f.id, f.kod])));
}

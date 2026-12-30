/**
 * Muhasebe ve Maliyet Raporu modülü (Faz 10d, şema v26):
 * - Tahakkuk İcmali (Şube × Grup 18 sütun) & Kişi Bazlı Kesintiler
 * - Aylık Konsolide Maliyet (Firma yan yana + Genel Toplam, Bordro + Yan Hak + Tazminat/Arabulucu + Ticari KPI)
 * - Yıllık Maliyet/Ciro Raporu (Ocak–Aralık + Departman Maliyetleri + Tazminat Dökümü)
 * - Mağaza / Lokasyon Reel Maliyet (Performans + Görev Bazlı Kazançlar)
 */
import { D } from "@bordro/motor";
import { bordroGetir } from "./bordro.js";
import { IHBAR_TAZMINATI } from "./cikis.js";
import { HACIZ_KESINTISI, NAFAKA_KESINTISI } from "./icra.js";
import { AVANS_KESINTISI } from "./izin.js";
import { BES_KESINTISI } from "./bordro.js";
import { denetle } from "./kayitlar.js";
import { kurusa } from "./para.js";
import { tazminatSonucu, type TazminatSonucu } from "./bordro-saf.js";
import { CIKISLAR_SQLITE } from "./tazminat-saf.js";
import { kadroLokasyonuTarihte } from "./lokasyon.js";
import type {
  BordroSatiri, DepartmanAyMaliyet, KesintiSatiri, KonsolideMaliyetVerisi, KonsolideMetrik,
  LokasyonBirim, LokasyonDurum, MaliyetTicariGirdi, MaliyetTicariSatiri, MaliyetYanHakGirdi,
  MaliyetYanHakSatiri, ReelMaliyetDagilimi, ReelMaliyetSatiri, ReelMaliyetVerisi, TahakkukKesintiVerisi, TahakkukSatiri,
  TazminatDokumSatiri, YillikMaliyetVerisi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const iki = (n: number) => String(n).padStart(2, "0");
const str = (v: unknown) => (v == null ? "0" : String(v));
const simdi = () => new Date().toISOString().slice(0, 23).replace("T", " ");
const kurus = (v: unknown) => kurusa(str(v));

const LOKASYON_BIRIM_SET = new Set<LokasyonBirim>(["MAĞAZA", "MERKEZ", "DEPO", "BÖLGE", "DİĞER"]);
const LOKASYON_DURUM_SET = new Set<LokasyonDurum>(["NORMAL", "TADİLAT", "YENİ", "KAPALI"]);

interface FirmaRow { id: number; kod: string; unvan: string; aktif: number }
interface PersonelEk { id: number; firma_id: number; sicil_no: string | null; departman: string | null; gorev: string | null }
interface LokasyonRow {
  id: number;
  firma_id: number;
  kod: string;
  ad: string;
  birim: LokasyonBirim;
  konsept: string | null;
  kategori: string | null;
  bolge: string | null;
  derece: string | null;
  il: string | null;
  m2: number | null;
  norm_kadro: number | null;
  durum: LokasyonDurum;
  aktif: number;
}

function hedefFirmalar(vt: Veritabani, firmaId: number | null): FirmaRow[] {
  if (firmaId !== null) {
    const f = vt.tek<FirmaRow>("SELECT id, kod, unvan, aktif FROM firma WHERE id = :f", { f: firmaId });
    if (!f) throw new Error("Firma bulunamadı");
    return [f];
  }
  return vt.tum<FirmaRow>("SELECT id, kod, unvan, aktif FROM firma WHERE aktif = 1 ORDER BY kod, id");
}

function personelEkHaritasi(vt: Veritabani, firmaId: number | null): Map<number, PersonelEk> {
  const rows = firmaId !== null
    ? vt.tum<PersonelEk>("SELECT id, firma_id, sicil_no, departman, gorev FROM personel WHERE firma_id = :f", { f: firmaId })
    : vt.tum<PersonelEk>("SELECT id, firma_id, sicil_no, departman, gorev FROM personel");
  return new Map(rows.map((r) => [r.id, r]));
}

function lokasyonHaritasi(vt: Veritabani): Map<number, LokasyonRow> {
  const rows = vt.tum<LokasyonRow>(
    `SELECT id, firma_id, kod, ad, birim, konsept, kategori, bolge, derece, il, m2, norm_kadro, durum, aktif FROM lokasyon`,
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Satır bazlı bordro ayrıştırması:
 * Net Ödenen + Net SGK Primi (İşçi + İşveren − İstisna) + Vergi (GV + Damga) + Kesintiler = İşveren Maliyeti (PM).
 */
function satirMetrikleri(s: BordroSatiri) {
  const r = s.sonuc!;
  const aylikBrutKurus = kurus(r.aylikBrut);
  const fazlaMesaiBrutKurus = kurus(r.fazlaMesaiBrut);
  const sairOdemeBrutKurus = kurus(r.sairOdemeBrut);
  const isverenSgkKurus = kurus(r.isverenSgk);
  const isverenIstisnaKurus = kurus(r.isverenIstisna);
  const netIsverenSgkKurus = isverenSgkKurus - isverenIstisnaKurus;
  const isverenIssizlikKurus = kurus(r.isverenIssizlik);
  const odenecekGvKurus = kurus(r.odenecekGv);
  const damgaKurus = kurus(r.damga);
  const netOdenecekKurus = kurus(r.netOdenecek);
  const kesintilerKurus = kurus(r.sairKesinti);
  const netSgkPrimiKurus = kurusa(
    D(str(r.isciSgk)).plus(str(r.isciIssizlik)).plus(str(r.isverenSgk)).plus(str(r.isverenIssizlik)).minus(str(r.isverenIstisna)).toFixed(2),
  );
  const sgkMatrahiKurus = kurus(r.sgkMatrahi);
  const gvMatrahiKurus = kurus(r.gvMatrahi);
  const vergiKurus = odenecekGvKurus + damgaKurus;
  // Cebirsel olarak Brüt + İşveren SGK + İşveren İşsizlik − İşveren İstisna toplamına birebir eşittir.
  const isverenMaliyetiKurus = netOdenecekKurus + netSgkPrimiKurus + vergiKurus + kesintilerKurus;

  // Prim (Net)
  let primNetKurus = (s.puantaj.odemeler["TEŞVİK PRİMİ"] ?? 0) + (s.puantaj.odemeler["GEÇMİŞ DÖNEM TEŞVİK PRİMİ"] ?? 0);
  const kalemler = Array.isArray(r.kalemler) ? (r.kalemler as Array<{ ad?: string; net?: string; brut?: string }>) : [];
  if (primNetKurus === 0 && kalemler.length > 0) {
    for (const k of kalemler) {
      if ((k.ad ?? "").toLocaleUpperCase("tr-TR").includes("PRİM")) primNetKurus += kurus(k.net);
    }
  }

  // Mesai (Net) ve saat
  let mesaiNetKurus = 0;
  for (const k of kalemler) {
    const ad = k.ad ?? "";
    if (ad === "F.MESAİ 1" || ad === "F.MESAİ 2" || ad === "FAZLA MESAİ" || ad === "GEÇMİŞ DÖNEM FAZLA MESAİ") {
      mesaiNetKurus += kurus(k.net);
    }
  }
  const fmSaat = (Number(s.puantaj.fm1Saat || 0) || 0) + (Number(s.puantaj.fm2Saat || 0) || 0);
  const eleGecenKurus = netOdenecekKurus + kesintilerKurus;

  const ihbarBordroda = (s.puantaj.odemeler[IHBAR_TAZMINATI] ?? 0) > 0
    || kalemler.some((k) => k.ad === IHBAR_TAZMINATI && kurus(k.brut) > 0);

  return {
    aylikBrutKurus, fazlaMesaiBrutKurus, sairOdemeBrutKurus, isverenSgkKurus, isverenIstisnaKurus,
    netIsverenSgkKurus, isverenIssizlikKurus, odenecekGvKurus, damgaKurus, netOdenecekKurus,
    netSgkPrimiKurus, sgkMatrahiKurus, gvMatrahiKurus, vergiKurus, kesintilerKurus,
    isverenMaliyetiKurus, primNetKurus, mesaiNetKurus, fmSaat, eleGecenKurus, ihbarBordroda,
  };
}

function bosTahakkukSatiri(firmaId = 0, firmaKod = "", subeId = 0, subeAdi = "Toplam", grup = ""): TahakkukSatiri {
  return {
    firmaId, firmaKod, subeId, subeAdi, grup, kisiSayisi: 0,
    aylikBrutKurus: 0, fazlaMesaiBrutKurus: 0, sairOdemeBrutKurus: 0,
    isverenSgkKurus: 0, isverenIstisnaKurus: 0, netIsverenSgkKurus: 0, isverenIssizlikKurus: 0,
    odenecekGvKurus: 0, damgaKurus: 0, netOdenecekKurus: 0, netSgkPrimiKurus: 0,
    sgkMatrahiKurus: 0, gvMatrahiKurus: 0, besKurus: 0, isverenMaliyetiKurus: 0,
  };
}

function tahakkukEkle(hedef: TahakkukSatiri, m: ReturnType<typeof satirMetrikleri>, besKurus: number): void {
  hedef.kisiSayisi++;
  hedef.aylikBrutKurus += m.aylikBrutKurus;
  hedef.fazlaMesaiBrutKurus += m.fazlaMesaiBrutKurus;
  hedef.sairOdemeBrutKurus += m.sairOdemeBrutKurus;
  hedef.isverenSgkKurus += m.isverenSgkKurus;
  hedef.isverenIstisnaKurus += m.isverenIstisnaKurus;
  hedef.netIsverenSgkKurus += m.netIsverenSgkKurus;
  hedef.isverenIssizlikKurus += m.isverenIssizlikKurus;
  hedef.odenecekGvKurus += m.odenecekGvKurus;
  hedef.damgaKurus += m.damgaKurus;
  hedef.netOdenecekKurus += m.netOdenecekKurus;
  hedef.netSgkPrimiKurus += m.netSgkPrimiKurus;
  hedef.sgkMatrahiKurus += m.sgkMatrahiKurus;
  hedef.gvMatrahiKurus += m.gvMatrahiKurus;
  hedef.besKurus += besKurus;
  hedef.isverenMaliyetiKurus += m.isverenMaliyetiKurus;
}

/** Beyanname öncesi kontrol: Şube × Personel Grubu 18 sütun Tahakkuk İcmali + Kişi Bazlı Kesintiler. */
export function tahakkukIcmali(vt: Veritabani, firmaId: number | null, yil: number, ay: number): TahakkukKesintiVerisi {
  const firmalar = hedefFirmalar(vt, firmaId);
  const pEk = personelEkHaritasi(vt, firmaId);
  const gruplar = new Map<string, TahakkukSatiri>();
  const kesintiler: KesintiSatiri[] = [];
  const uyarilar: string[] = [];
  let taslakFirma = 0, tazminatli = 0;

  for (const f of firmalar) {
    const donem = bordroGetir(vt, f.id, yil, ay);
    if (donem.satirlar.length === 0) continue;
    if (donem.durum !== "KİLİTLİ") taslakFirma++;

    for (const s of donem.satirlar) {
      if (!s.sonuc) continue;
      if (tazminatSonucu(s.sonuc)) tazminatli++;
      const m = satirMetrikleri(s);
      const bes = s.puantaj.kesintiler[BES_KESINTISI] ?? 0;
      const anahtar = `${f.id}:${s.subeId}:${s.grup}`;
      let t = gruplar.get(anahtar);
      if (!t) {
        t = bosTahakkukSatiri(f.id, f.kod, s.subeId, s.subeAdi, s.grup);
        gruplar.set(anahtar, t);
      }
      tahakkukEkle(t, m, bes);

      const avans = s.puantaj.kesintiler[AVANS_KESINTISI] ?? 0;
      const nafaka = s.puantaj.kesintiler[NAFAKA_KESINTISI] ?? 0;
      const haciz = s.puantaj.kesintiler[HACIZ_KESINTISI] ?? 0;
      let diger = 0;
      for (const [ad, tutar] of Object.entries(s.puantaj.kesintiler)) {
        if (ad !== AVANS_KESINTISI && ad !== BES_KESINTISI && ad !== NAFAKA_KESINTISI && ad !== HACIZ_KESINTISI) {
          diger += tutar ?? 0;
        }
      }
      const top = avans + bes + nafaka + haciz + diger;
      if (top > 0) {
        const ek = pEk.get(s.personelId);
        kesintiler.push({
          firmaId: f.id,
          firmaKod: f.kod,
          personelId: s.personelId,
          sicilNo: ek?.sicil_no ?? "",
          adSoyad: `${s.ad} ${s.soyad}`,
          grup: s.grup,
          subeAdi: s.subeAdi,
          lokasyonAdi: s.lokasyonAdi,
          departman: ek?.departman ?? "",
          avansKurus: avans,
          besKurus: bes,
          nafakaKurus: nafaka,
          hacizKurus: haciz,
          digerKesintiKurus: diger,
          toplamKesintiKurus: top,
        });
      }
    }
  }

  if (taslakFirma > 0) {
    uyarilar.push(`${taslakFirma} firmada dönem kilitli değil; taslak bordrodan hesaplandı.`);
  }

  if (tazminatli) uyarilar.push(`Tazminat Bordrosu'ndaki ${tazminatli} kişinin ihbarı ve vergisi bu tabloda yoktur; muhtasarda ikisi toplanır.`);

  const tahakkuk = [...gruplar.values()].sort((a, b) =>
    a.firmaKod.localeCompare(b.firmaKod, "tr")
    || a.subeAdi.localeCompare(b.subeAdi, "tr")
    || a.grup.localeCompare(b.grup, "tr"));

  const tahakkukToplam = bosTahakkukSatiri(firmaId ?? 0, "", 0, "Toplam", "");
  for (const t of tahakkuk) {
    tahakkukToplam.kisiSayisi += t.kisiSayisi;
    tahakkukToplam.aylikBrutKurus += t.aylikBrutKurus;
    tahakkukToplam.fazlaMesaiBrutKurus += t.fazlaMesaiBrutKurus;
    tahakkukToplam.sairOdemeBrutKurus += t.sairOdemeBrutKurus;
    tahakkukToplam.isverenSgkKurus += t.isverenSgkKurus;
    tahakkukToplam.isverenIstisnaKurus += t.isverenIstisnaKurus;
    tahakkukToplam.netIsverenSgkKurus += t.netIsverenSgkKurus;
    tahakkukToplam.isverenIssizlikKurus += t.isverenIssizlikKurus;
    tahakkukToplam.odenecekGvKurus += t.odenecekGvKurus;
    tahakkukToplam.damgaKurus += t.damgaKurus;
    tahakkukToplam.netOdenecekKurus += t.netOdenecekKurus;
    tahakkukToplam.netSgkPrimiKurus += t.netSgkPrimiKurus;
    tahakkukToplam.sgkMatrahiKurus += t.sgkMatrahiKurus;
    tahakkukToplam.gvMatrahiKurus += t.gvMatrahiKurus;
    tahakkukToplam.besKurus += t.besKurus;
    tahakkukToplam.isverenMaliyetiKurus += t.isverenMaliyetiKurus;
  }

  kesintiler.sort((a, b) => a.firmaKod.localeCompare(b.firmaKod, "tr") || a.adSoyad.localeCompare(b.adSoyad, "tr"));
  const kesintiToplam = kesintiler.reduce((acc, k) => {
    acc.avansKurus += k.avansKurus;
    acc.besKurus += k.besKurus;
    acc.nafakaKurus += k.nafakaKurus;
    acc.hacizKurus += k.hacizKurus;
    acc.digerKesintiKurus += k.digerKesintiKurus;
    acc.toplamKesintiKurus += k.toplamKesintiKurus;
    return acc;
  }, { avansKurus: 0, besKurus: 0, nafakaKurus: 0, hacizKurus: 0, digerKesintiKurus: 0, toplamKesintiKurus: 0 });

  return { firmaId, yil, ay, tahakkuk, tahakkukToplam, kesintiler, kesintiToplam, uyarilar };
}

// ---- Dış Veriler: Yan Hak (Multinet vb.) ve Ticari (Ciro / Kota / Adet) ----

export function maliyetYanHakListe(vt: Veritabani, firmaId: number | null, yil: number, ay?: number): MaliyetYanHakSatiri[] {
  const rows = vt.tum<{
    id: number; firma_id: number; firma_kod: string; yil: number; ay: number;
    tur: string; birim: LokasyonBirim; toplam_kurus: number; indirim_kurus: number; net_kurus: number; aciklama: string | null;
  }>(
    `SELECT y.id, y.firma_id, f.kod AS firma_kod, y.yil, y.ay, y.tur, y.birim,
            y.toplam_kurus, y.indirim_kurus, y.net_kurus, y.aciklama
     FROM maliyet_yan_hak y JOIN firma f ON f.id = y.firma_id
     WHERE y.yil = :y AND (:f IS NULL OR y.firma_id = :f) AND (:a IS NULL OR y.ay = :a)
     ORDER BY y.ay, f.kod, y.tur, y.birim`,
    { y: yil, f: firmaId, a: ay ?? null });
  return rows.map((r) => ({
    id: r.id, firmaId: r.firma_id, firmaKod: r.firma_kod, yil: r.yil, ay: r.ay,
    tur: r.tur, birim: r.birim, toplamKurus: r.toplam_kurus, indirimKurus: r.indirim_kurus,
    netKurus: r.net_kurus, aciklama: r.aciklama,
  }));
}

export function maliyetYanHakKaydet(vt: Veritabani, girdi: MaliyetYanHakGirdi): number {
  if (!Number.isInteger(girdi.yil) || girdi.ay < 1 || girdi.ay > 12) throw new Error("Dönem geçersiz");
  if (!LOKASYON_BIRIM_SET.has(girdi.birim)) throw new Error("Geçersiz birim");
  const tur = (girdi.tur ?? "MULTİNET").trim().toLocaleUpperCase("tr-TR") || "MULTİNET";
  const toplam = Math.max(0, Math.round(girdi.toplamKurus));
  const indirim = Math.max(0, Math.round(girdi.indirimKurus ?? 0));
  const net = Math.max(0, toplam - indirim);
  const aciklama = girdi.aciklama?.trim() || null;

  return vt.islem(() => {
    if (girdi.id) {
      const eski = vt.tek("SELECT * FROM maliyet_yan_hak WHERE id = :id", { id: girdi.id });
      if (!eski) throw new Error("Yan hak kaydı bulunamadı");
      vt.calistir(
        `UPDATE maliyet_yan_hak
         SET firma_id = :f, yil = :y, ay = :a, tur = :t, birim = :b,
             toplam_kurus = :top, indirim_kurus = :ind, net_kurus = :net, aciklama = :ack, guncelleme = :z
         WHERE id = :id`,
        { id: girdi.id, f: girdi.firmaId, y: girdi.yil, a: girdi.ay, t: tur, b: girdi.birim, top: toplam, ind: indirim, net, ack: aciklama, z: simdi() });
      denetle(vt, "maliyet_yan_hak", girdi.id, "GÜNCELLE", eski, { tur, birim: girdi.birim, toplam, indirim, net });
      return girdi.id;
    }
    const mevcut = vt.tek<{ id: number }>(
      "SELECT id FROM maliyet_yan_hak WHERE firma_id = :f AND yil = :y AND ay = :a AND tur = :t AND birim = :b",
      { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, t: tur, b: girdi.birim });
    if (mevcut) {
      return maliyetYanHakKaydet(vt, { ...girdi, id: mevcut.id });
    }
    const { sonId } = vt.calistir(
      `INSERT INTO maliyet_yan_hak (firma_id, yil, ay, tur, birim, toplam_kurus, indirim_kurus, net_kurus, aciklama)
       VALUES (:f, :y, :a, :t, :b, :top, :ind, :net, :ack)`,
      { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, t: tur, b: girdi.birim, top: toplam, ind: indirim, net, ack: aciklama });
    denetle(vt, "maliyet_yan_hak", sonId, "EKLE", undefined, { firmaId: girdi.firmaId, yil: girdi.yil, ay: girdi.ay, tur, birim: girdi.birim, net });
    return sonId;
  });
}

export function maliyetYanHakSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek("SELECT * FROM maliyet_yan_hak WHERE id = :id", { id });
    if (!eski) return;
    vt.calistir("DELETE FROM maliyet_yan_hak WHERE id = :id", { id });
    denetle(vt, "maliyet_yan_hak", id, "SİL", eski);
  });
}

export function maliyetTicariListe(vt: Veritabani, firmaId: number | null, yil: number, ay: number): MaliyetTicariSatiri[] {
  const rows = vt.tum<{
    id: number; firma_id: number; firma_kod: string; yil: number; ay: number;
    lokasyon_id: number | null; lokasyon_kod: string | null; lokasyon_ad: string | null;
    kanal: "MAGAZA" | "ONLINE"; ciro_kurus: number; kota_kurus: number; adet: number;
    durum: LokasyonDurum | null; aciklama: string | null;
  }>(
    `SELECT t.id, t.firma_id, f.kod AS firma_kod, t.yil, t.ay, t.lokasyon_id,
            COALESCE(l.kod, 'ONLINE') AS lokasyon_kod, COALESCE(l.ad, 'Online Satış') AS lokasyon_ad,
            t.kanal, t.ciro_kurus, t.kota_kurus, t.adet, t.durum, t.aciklama
     FROM maliyet_ticari t
     JOIN firma f ON f.id = t.firma_id
     LEFT JOIN lokasyon l ON l.id = t.lokasyon_id
     WHERE t.yil = :y AND t.ay = :a AND (:f IS NULL OR t.firma_id = :f)
     ORDER BY f.kod, t.kanal, lokasyon_kod`,
    { y: yil, a: ay, f: firmaId });
  return rows.map((r) => ({
    id: r.id, firmaId: r.firma_id, firmaKod: r.firma_kod, yil: r.yil, ay: r.ay,
    lokasyonId: r.lokasyon_id, lokasyonKod: r.lokasyon_kod ?? "ONLINE",
    lokasyonAd: r.lokasyon_ad ?? "Online Satış", kanal: r.kanal,
    ciroKurus: r.ciro_kurus, kotaKurus: r.kota_kurus, adet: r.adet,
    durum: r.durum, aciklama: r.aciklama,
  }));
}

export function maliyetTicariKaydet(vt: Veritabani, girdi: MaliyetTicariGirdi): number {
  if (!Number.isInteger(girdi.yil) || girdi.ay < 1 || girdi.ay > 12) throw new Error("Dönem geçersiz");
  const lokId = girdi.lokasyonId ?? null;
  const kanal: "MAGAZA" | "ONLINE" = lokId === null ? "ONLINE" : (girdi.kanal ?? "MAGAZA");
  const ciro = Math.max(0, Math.round(girdi.ciroKurus));
  const kota = Math.max(0, Math.round(girdi.kotaKurus ?? 0));
  const adet = Math.max(0, Math.round(girdi.adet ?? 0));
  const durum = girdi.durum ?? null;
  if (durum && !LOKASYON_DURUM_SET.has(durum)) throw new Error("Geçersiz mağaza durumu");
  const aciklama = girdi.aciklama?.trim() || null;

  return vt.islem(() => {
    const mevcut = lokId !== null
      ? vt.tek<{ id: number }>(
        "SELECT id FROM maliyet_ticari WHERE firma_id = :f AND yil = :y AND ay = :a AND lokasyon_id = :l",
        { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, l: lokId })
      : vt.tek<{ id: number }>(
        "SELECT id FROM maliyet_ticari WHERE firma_id = :f AND yil = :y AND ay = :a AND lokasyon_id IS NULL AND kanal = 'ONLINE'",
        { f: girdi.firmaId, y: girdi.yil, a: girdi.ay });

    if (mevcut) {
      vt.calistir(
        `UPDATE maliyet_ticari
         SET ciro_kurus = :c, kota_kurus = :k, adet = :ad, durum = :d, aciklama = :ack, guncelleme = :z
         WHERE id = :id`,
        { id: mevcut.id, c: ciro, k: kota, ad: adet, d: durum, ack: aciklama, z: simdi() });
      denetle(vt, "maliyet_ticari", mevcut.id, "GÜNCELLE", undefined, { ciro, kota, adet, durum });
      return mevcut.id;
    }
    const { sonId } = vt.calistir(
      `INSERT INTO maliyet_ticari (firma_id, yil, ay, lokasyon_id, kanal, ciro_kurus, kota_kurus, adet, durum, aciklama)
       VALUES (:f, :y, :a, :l, :kn, :c, :k, :ad, :d, :ack)`,
      { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, l: lokId, kn: kanal, c: ciro, k: kota, ad: adet, d: durum, ack: aciklama });
    denetle(vt, "maliyet_ticari", sonId, "EKLE", undefined, { firmaId: girdi.firmaId, yil: girdi.yil, ay: girdi.ay, lokId, kanal, ciro });
    return sonId;
  });
}

export function maliyetTicariTopluKaydet(
  vt: Veritabani,
  firmaId: number,
  yil: number,
  ay: number,
  satirlar: Array<{ kod: string; ciroKurus: number; kotaKurus: number; adet?: number; durum?: LokasyonDurum | null }>,
): { yazilan: number; bulunamayan: string[] } {
  const loklar = vt.tum<{ id: number; kod: string }>("SELECT id, kod FROM lokasyon WHERE firma_id = :f", { f: firmaId });
  const kodHaritasi = new Map(loklar.map((l) => [l.kod.trim().toLocaleUpperCase("tr-TR"), l.id]));
  const bulunamayan: string[] = [];
  let yazilan = 0;

  vt.islem(() => {
    for (const s of satirlar) {
      const temizKod = s.kod.trim().toLocaleUpperCase("tr-TR");
      if (!temizKod) continue;
      if (temizKod === "ONLINE" || temizKod === "ONLİNE") {
        maliyetTicariKaydet(vt, {
          firmaId, yil, ay, lokasyonId: null, kanal: "ONLINE",
          ciroKurus: s.ciroKurus, kotaKurus: s.kotaKurus, adet: s.adet ?? 0, durum: s.durum ?? null,
        });
        yazilan++;
        continue;
      }
      const lokId = kodHaritasi.get(temizKod);
      if (!lokId) {
        bulunamayan.push(s.kod.trim());
        continue;
      }
      maliyetTicariKaydet(vt, {
        firmaId, yil, ay, lokasyonId: lokId, kanal: "MAGAZA",
        ciroKurus: s.ciroKurus, kotaKurus: s.kotaKurus, adet: s.adet ?? 0, durum: s.durum ?? null,
      });
      yazilan++;
    }
  });
  return { yazilan, bulunamayan };
}

// ---- Konsolide, Yıllık ve Mağaza Reel Maliyet ----

function bosMetrik(): KonsolideMetrik {
  return {
    bordroKurus: 0, netOdenecekKurus: 0, sgkPrimiKurus: 0, vergiKurus: 0, gvKurus: 0, damgaKurus: 0, kesintilerKurus: 0,
    yanHakKurus: 0, yanHakMagazaKurus: 0, yanHakMerkezKurus: 0, yanHakDepoKurus: 0, yanHakDigerKurus: 0,
    tazminatKurus: 0, kidemKurus: 0, ihbarKurus: 0, arabulucuUcretKurus: 0,
    toplamMaliyetKurus: 0,
    magazaPrimNetKurus: 0, mesaiNetKurus: 0, mesaiMagazaNetKurus: 0, mesaiDepoNetKurus: 0, mesaiMerkezNetKurus: 0,
    ortMesaiSaat: 0, kisiSayisi: 0,
    genelCiroKurus: 0, magazaCiroKurus: 0, onlineCiroKurus: 0, kotaKurus: 0,
    kotaAlti80Sayisi: 0, kotaUstu100Sayisi: 0,
    magazaSayisi: 0, magazaNormalSayisi: 0, magazaTadilatSayisi: 0, magazaYeniSayisi: 0,
    maliyetCiroOrani: null, primCiroOrani: null, kotaBasariOrani: null,
  };
}

function metrikOranla(m: KonsolideMetrik): KonsolideMetrik {
  m.vergiKurus = m.gvKurus + m.damgaKurus;
  m.bordroKurus = m.netOdenecekKurus + m.sgkPrimiKurus + m.vergiKurus + m.kesintilerKurus;
  m.yanHakKurus = m.yanHakMagazaKurus + m.yanHakMerkezKurus + m.yanHakDepoKurus + m.yanHakDigerKurus;
  m.tazminatKurus = m.kidemKurus + m.ihbarKurus + m.arabulucuUcretKurus;
  m.toplamMaliyetKurus = m.bordroKurus + m.yanHakKurus + m.tazminatKurus;
  m.genelCiroKurus = m.magazaCiroKurus + m.onlineCiroKurus;
  m.maliyetCiroOrani = m.genelCiroKurus > 0 ? m.toplamMaliyetKurus / m.genelCiroKurus : null;
  m.primCiroOrani = m.magazaCiroKurus > 0 ? m.magazaPrimNetKurus / m.magazaCiroKurus : null;
  m.kotaBasariOrani = m.kotaKurus > 0 ? m.magazaCiroKurus / m.kotaKurus : null;
  return m;
}

function metrikTopla(hedef: KonsolideMetrik, k: KonsolideMetrik): void {
  hedef.netOdenecekKurus += k.netOdenecekKurus;
  hedef.sgkPrimiKurus += k.sgkPrimiKurus;
  hedef.gvKurus += k.gvKurus;
  hedef.damgaKurus += k.damgaKurus;
  hedef.kesintilerKurus += k.kesintilerKurus;
  hedef.yanHakMagazaKurus += k.yanHakMagazaKurus;
  hedef.yanHakMerkezKurus += k.yanHakMerkezKurus;
  hedef.yanHakDepoKurus += k.yanHakDepoKurus;
  hedef.yanHakDigerKurus += k.yanHakDigerKurus;
  hedef.kidemKurus += k.kidemKurus;
  hedef.ihbarKurus += k.ihbarKurus;
  hedef.arabulucuUcretKurus += k.arabulucuUcretKurus;
  hedef.magazaPrimNetKurus += k.magazaPrimNetKurus;
  hedef.mesaiNetKurus += k.mesaiNetKurus;
  hedef.mesaiMagazaNetKurus += k.mesaiMagazaNetKurus;
  hedef.mesaiDepoNetKurus += k.mesaiDepoNetKurus;
  hedef.mesaiMerkezNetKurus += k.mesaiMerkezNetKurus;
  hedef.kisiSayisi += k.kisiSayisi;
  hedef.magazaCiroKurus += k.magazaCiroKurus;
  hedef.onlineCiroKurus += k.onlineCiroKurus;
  hedef.kotaKurus += k.kotaKurus;
  hedef.kotaAlti80Sayisi += k.kotaAlti80Sayisi;
  hedef.kotaUstu100Sayisi += k.kotaUstu100Sayisi;
  hedef.magazaSayisi += k.magazaSayisi;
  hedef.magazaNormalSayisi += k.magazaNormalSayisi;
  hedef.magazaTadilatSayisi += k.magazaTadilatSayisi;
  hedef.magazaYeniSayisi += k.magazaYeniSayisi;
}

/** "firma:ay:personel" → ihbar ücret bordrosunda mı, Tazminat Bordrosu'ndaysa vergileri. */
type IhbarHaritasi = Map<string, { bordroda: boolean; tazminat: TazminatSonucu | null }>;
function ihbarlariTopla(h: IhbarHaritasi, satirlar: ReadonlyArray<BordroSatiri>, onek: string): void {
  for (const s of satirlar) {
    if (!s.sonuc) continue;
    const k = `${onek}:${s.personelId}`, tazminat = tazminatSonucu(s.sonuc), bordroda = satirMetrikleri(s).ihbarBordroda;
    if (bordroda || tazminat) h.set(k, { bordroda: bordroda || !!h.get(k)?.bordroda, tazminat: tazminat ?? h.get(k)?.tazminat ?? null });
  }
}

function tazminatlariTopla(
  vt: Veritabani,
  firmaId: number | null,
  yil: number,
  ay: number | null,
  ihbarlar: IhbarHaritasi,
): TazminatDokumSatiri[] {
  const donemFiltre = ay === null ? `${yil}-%` : `${yil}-${iki(ay)}`;
  const firmalar = new Map(hedefFirmalar(vt, firmaId).map((f) => [f.id, f.kod]));

  // Arabuluculukta KIDEM / IHBAR kalemi bulunan kişiler (çıkış kaydıyla çift sayımı önlemek için)
  const arabKalemler = new Set(vt.tum<{ k: string }>(
    `SELECT DISTINCT k.tur || ':' || a.personel_id AS k
     FROM arabuluculuk a
     JOIN arabuluculuk_kalem k ON k.arabuluculuk_id = a.id
     WHERE (:f IS NULL OR a.firma_id = :f)
       AND a.personel_id IS NOT NULL
       AND a.durum IN ('ANLAŞMA', 'KAPANDI')
       AND k.yon = 'HAKEDİŞ' AND k.tur IN ('KIDEM', 'IHBAR') AND k.tutar_kurus > 0`,
    { f: firmaId }).map((r) => r.k));

  const sonuc: TazminatDokumSatiri[] = [];

  // 1) Arabuluculuk kalemleri (KIDEM / IHBAR) ve arabulucu ücreti
  const arablar = vt.tum<{
    id: number; firma_id: number; personel_id: number | null;
    kisi_ad: string; donem: string; durum: string;
    arabulucu_ucret_payi: string | null; arabulucu_ucret_kurus: number | null;
  }>(
    `SELECT a.id, a.firma_id, a.personel_id,
            COALESCE(p.ad || ' ' || p.soyad, a.basvurucu, 'Başvurucu') AS kisi_ad,
            substr(COALESCE(a.anlasma_tarihi, a.basvuru_tarihi), 1, 7) AS donem,
            a.durum, a.arabulucu_ucret_payi, a.arabulucu_ucret_kurus
     FROM arabuluculuk a
     LEFT JOIN personel p ON p.id = a.personel_id
     WHERE (:f IS NULL OR a.firma_id = :f)
       AND a.durum IN ('ANLAŞMA', 'KAPANDI')
       AND substr(COALESCE(a.anlasma_tarihi, a.basvuru_tarihi), 1, 7) LIKE :d`,
    { f: firmaId, d: donemFiltre });

  for (const a of arablar) {
    const fKod = firmalar.get(a.firma_id) ?? "";
    const y = Number(a.donem.slice(0, 4));
    const m = Number(a.donem.slice(5, 7));
    const kalemler = vt.tum<{ tur: "KIDEM" | "IHBAR"; ad: string; tutar_kurus: number }>(
      `SELECT tur, ad, tutar_kurus FROM arabuluculuk_kalem
       WHERE arabuluculuk_id = :a AND yon = 'HAKEDİŞ' AND tur IN ('KIDEM', 'IHBAR') AND tutar_kurus > 0`,
      { a: a.id });
    for (const k of kalemler) {
      sonuc.push({
        kaynak: "ARABULUCULUK",
        kaynakId: a.id,
        yil: y,
        ay: m,
        donem: a.donem,
        firmaId: a.firma_id,
        firmaKod: fKod,
        personelId: a.personel_id,
        adSoyad: a.kisi_ad,
        neden: `Arabuluculuk (${k.ad})`,
        tur: k.tur,
        bordroyaDahil: false,
        netKurus: k.tutar_kurus,
        damgaKurus: 0,
        gvKurus: 0,
        toplamKurus: k.tutar_kurus,
      });
    }
    if ((a.arabulucu_ucret_kurus ?? 0) > 0 && (a.arabulucu_ucret_payi === "İŞVEREN" || a.arabulucu_ucret_payi === "ORTAK")) {
      const pay = a.arabulucu_ucret_payi === "İŞVEREN"
        ? a.arabulucu_ucret_kurus!
        : Math.round(a.arabulucu_ucret_kurus! / 2);
      if (pay > 0) {
        sonuc.push({
          kaynak: "ARABULUCULUK",
          kaynakId: a.id,
          yil: y,
          ay: m,
          donem: a.donem,
          firmaId: a.firma_id,
          firmaKod: fKod,
          personelId: a.personel_id,
          adSoyad: a.kisi_ad,
          neden: a.arabulucu_ucret_payi === "ORTAK" ? "Arabulucu Ücreti (1/2)" : "Arabulucu Ücreti",
          tur: "ARABULUCU_UCRET",
          bordroyaDahil: false,
          netKurus: pay,
          damgaKurus: 0,
          gvKurus: 0,
          toplamKurus: pay,
        });
      }
    }
  }

  // 2) Çıkış kayıtları (kıdem + ihbar)
  const cikislar = vt.tum<{
    id: number; firma_id: number; personel_id: number; cikis_tarihi: string; cikis_kodu: string;
    kidem_brut_kurus: number; kidem_damga_kurus: number; ihbar_kurus: number; ihbar_bordroya_yaz: number; kisi_ad: string;
  }>(
    `SELECT c.id, p.firma_id, c.personel_id, c.cikis_tarihi, c.cikis_kodu,
            c.kidem_brut_kurus, c.kidem_damga_kurus, c.ihbar_kurus, c.ihbar_bordroya_yaz,
            p.ad || ' ' || p.soyad AS kisi_ad
     FROM ${CIKISLAR_SQLITE} c
     JOIN personel p ON p.id = c.personel_id
     WHERE (:f IS NULL OR p.firma_id = :f)
       AND substr(c.cikis_tarihi, 1, 7) LIKE :d`,
    { f: firmaId, d: donemFiltre });

  for (const c of cikislar) {
    const fKod = firmalar.get(c.firma_id) ?? "";
    const dStr = c.cikis_tarihi.slice(0, 7);
    const y = Number(dStr.slice(0, 4));
    const m = Number(dStr.slice(5, 7));

    if (c.kidem_brut_kurus > 0 && !arabKalemler.has(`KIDEM:${c.personel_id}`)) {
      sonuc.push({
        kaynak: "CIKIS",
        kaynakId: c.id,
        yil: y,
        ay: m,
        donem: dStr,
        firmaId: c.firma_id,
        firmaKod: fKod,
        personelId: c.personel_id,
        adSoyad: c.kisi_ad,
        neden: `İşten Çıkış (${c.cikis_kodu})`,
        tur: "KIDEM",
        bordroyaDahil: false,
        netKurus: Math.max(0, c.kidem_brut_kurus - c.kidem_damga_kurus),
        damgaKurus: c.kidem_damga_kurus,
        gvKurus: 0,
        toplamKurus: c.kidem_brut_kurus,
      });
    }
    // Tazminat Bordrosu'ndaki ihbar vergisiyle gider sayılır; arabuluculukta ihbar kalemi varsa neti oradan sayılmıştır, burada yalnız vergisi
    const kayit = ihbarlar.get(`${c.firma_id}:${dStr}:${c.personel_id}`);
    const tz = c.ihbar_bordroya_yaz === 1 ? null : kayit?.tazminat;
    if (c.ihbar_kurus > 0 && (c.ihbar_bordroya_yaz === 1 || !arabKalemler.has(`IHBAR:${c.personel_id}`))) {
      sonuc.push({
        kaynak: "CIKIS",
        kaynakId: c.id,
        yil: y,
        ay: m,
        donem: dStr,
        firmaId: c.firma_id,
        firmaKod: fKod,
        personelId: c.personel_id,
        adSoyad: c.kisi_ad,
        neden: `İşten Çıkış (${c.cikis_kodu})`,
        tur: "IHBAR",
        bordroyaDahil: c.ihbar_bordroya_yaz === 1 && !!kayit?.bordroda,
        netKurus: tz ? kurusa(tz.net) : c.ihbar_kurus,
        damgaKurus: tz ? kurusa(tz.damga) : 0,
        gvKurus: tz ? kurusa(tz.odenecekGv) : 0,
        toplamKurus: c.ihbar_kurus,
      });
    } else if (tz && kurusa(tz.odenecekGv) + kurusa(tz.damga) > 0) {
      const gv = kurusa(tz.odenecekGv), damga = kurusa(tz.damga);
      sonuc.push({
        kaynak: "CIKIS", kaynakId: c.id, yil: y, ay: m, donem: dStr, firmaId: c.firma_id, firmaKod: fKod, personelId: c.personel_id, adSoyad: c.kisi_ad,
        neden: "İhbar vergisi (neti arabuluculukta)", tur: "IHBAR", bordroyaDahil: false, netKurus: 0, damgaKurus: damga, gvKurus: gv, toplamKurus: gv + damga,
      });
    }
  }

  return sonuc.sort((a, b) => a.donem.localeCompare(b.donem) || a.firmaKod.localeCompare(b.firmaKod, "tr") || a.adSoyad.localeCompare(b.adSoyad, "tr"));
}

function ayFirmaMetrigiHesapla(
  satirlar: BordroSatiri[],
  lokHarita: Map<number, LokasyonRow>,
  yanHaklar: MaliyetYanHakSatiri[],
  ticariler: MaliyetTicariSatiri[],
  tazminatlar: TazminatDokumSatiri[],
  firmaLokasyonlar: LokasyonRow[],
): { metrik: KonsolideMetrik; mesaiSaatToplam: number; mesaiSaatKisi: number; ihbarBordroKisiler: number[] } {
  const m = bosMetrik();
  let mesaiSaatToplam = 0;
  let mesaiSaatKisi = 0;
  const kisiler = new Set<number>();
  const ihbarBordroKisiler: number[] = [];

  for (const s of satirlar) {
    if (!s.sonuc) continue;
    const sm = satirMetrikleri(s);
    kisiler.add(s.personelId);
    m.netOdenecekKurus += sm.netOdenecekKurus;
    m.sgkPrimiKurus += sm.netSgkPrimiKurus;
    m.gvKurus += sm.odenecekGvKurus;
    m.damgaKurus += sm.damgaKurus;
    m.kesintilerKurus += sm.kesintilerKurus;
    m.mesaiNetKurus += sm.mesaiNetKurus;
    if (sm.ihbarBordroda) ihbarBordroKisiler.push(s.personelId);

    const lok = s.lokasyonId ? lokHarita.get(s.lokasyonId) : undefined;
    const birim: LokasyonBirim = lok?.birim ?? "MAĞAZA";
    if (birim === "MAĞAZA") {
      m.magazaPrimNetKurus += sm.primNetKurus;
      m.mesaiMagazaNetKurus += sm.mesaiNetKurus;
    } else if (birim === "DEPO") {
      m.mesaiDepoNetKurus += sm.mesaiNetKurus;
    } else if (birim === "MERKEZ") {
      m.mesaiMerkezNetKurus += sm.mesaiNetKurus;
    }

    if (s.puantaj.primGunu > 25 && sm.fmSaat > 0) {
      mesaiSaatToplam += sm.fmSaat;
      mesaiSaatKisi++;
    } else if (s.puantaj.primGunu > 25) {
      mesaiSaatKisi++;
    }
  }
  m.kisiSayisi = kisiler.size;
  m.ortMesaiSaat = mesaiSaatKisi > 0 ? Number((mesaiSaatToplam / mesaiSaatKisi).toFixed(2)) : 0;

  for (const yh of yanHaklar) {
    if (yh.birim === "MAĞAZA") m.yanHakMagazaKurus += yh.netKurus;
    else if (yh.birim === "MERKEZ") m.yanHakMerkezKurus += yh.netKurus;
    else if (yh.birim === "DEPO") m.yanHakDepoKurus += yh.netKurus;
    else m.yanHakDigerKurus += yh.netKurus;
  }

  for (const t of tazminatlar) {
    if (t.bordroyaDahil) continue;
    if (t.tur === "KIDEM") m.kidemKurus += t.toplamKurus;
    else if (t.tur === "IHBAR") m.ihbarKurus += t.toplamKurus;
    else if (t.tur === "ARABULUCU_UCRET") m.arabulucuUcretKurus += t.toplamKurus;
  }

  const ticariLokHarita = new Map<number, MaliyetTicariSatiri>();
  for (const tc of ticariler) {
    if (tc.kanal === "ONLINE" || tc.lokasyonId === null) {
      m.onlineCiroKurus += tc.ciroKurus;
    } else {
      m.magazaCiroKurus += tc.ciroKurus;
      m.kotaKurus += tc.kotaKurus;
      ticariLokHarita.set(tc.lokasyonId, tc);
      if (tc.kotaKurus > 0) {
        const oran = tc.ciroKurus / tc.kotaKurus;
        if (oran < 0.8) m.kotaAlti80Sayisi++;
        else if (oran >= 1.0) m.kotaUstu100Sayisi++;
      }
    }
  }

  for (const l of firmaLokasyonlar) {
    if (l.birim !== "MAĞAZA" || l.aktif === 0) continue;
    if ((l.konsept ?? "").toLocaleUpperCase("tr-TR") === "ONLINE") continue;
    const durum = ticariLokHarita.get(l.id)?.durum ?? l.durum;
    if (durum === "KAPALI") continue;
    m.magazaSayisi++;
    if (durum === "TADİLAT") m.magazaTadilatSayisi++;
    else if (durum === "YENİ") m.magazaYeniSayisi++;
    else m.magazaNormalSayisi++;
  }

  metrikOranla(m);
  return { metrik: m, mesaiSaatToplam, mesaiSaatKisi, ihbarBordroKisiler };
}

/** Aylık Konsolide Maliyet Raporu (seçili firma veya tüm firmalar yan yana + Genel Toplam). */
export function konsolideMaliyet(vt: Veritabani, firmaId: number | null, yil: number, ay: number): KonsolideMaliyetVerisi {
  const firmalar = hedefFirmalar(vt, firmaId);
  const lokHarita = lokasyonHaritasi(vt);
  const tumYanHak = maliyetYanHakListe(vt, firmaId, yil, ay);
  const tumTicari = maliyetTicariListe(vt, firmaId, yil, ay);
  const uyarilar: string[] = [];

  const bordroSonuclari = new Map<number, ReturnType<typeof bordroGetir>>();
  const ihbarlar: IhbarHaritasi = new Map();
  let taslak = 0;

  for (const f of firmalar) {
    const donem = bordroGetir(vt, f.id, yil, ay);
    bordroSonuclari.set(f.id, donem);
    if (donem.satirlar.some((s) => s.sonuc) && donem.durum !== "KİLİTLİ") taslak++;
    ihbarlariTopla(ihbarlar, donem.satirlar, `${f.id}:${yil}-${iki(ay)}`);
  }
  if (taslak > 0) uyarilar.push(`${taslak} firmada dönem kilitli değil; taslak bordrodan hesaplandı.`);

  const tumTazminat = tazminatlariTopla(vt, firmaId, yil, ay, ihbarlar);
  const firmaKolonlari: KonsolideMaliyetVerisi["firmalar"] = [];
  const toplam = bosMetrik();
  let topSaat = 0;
  let topSaatKisi = 0;

  for (const f of firmalar) {
    const donem = bordroSonuclari.get(f.id)!;
    const fLok = [...lokHarita.values()].filter((l) => l.firma_id === f.id);
    const fYh = tumYanHak.filter((y) => y.firmaId === f.id);
    const fTc = tumTicari.filter((t) => t.firmaId === f.id);
    const fTz = tumTazminat.filter((t) => t.firmaId === f.id);
    const hasData = donem.satirlar.some((s) => s.sonuc) || fYh.length > 0 || fTc.length > 0 || fTz.length > 0;
    if (firmaId === null && !hasData) continue;

    const r = ayFirmaMetrigiHesapla(donem.satirlar, lokHarita, fYh, fTc, fTz, fLok);
    firmaKolonlari.push({ firmaId: f.id, firmaKod: f.kod, firmaUnvan: f.unvan, metrik: r.metrik });
    metrikTopla(toplam, r.metrik);
    topSaat += r.mesaiSaatToplam;
    topSaatKisi += r.mesaiSaatKisi;
  }

  toplam.ortMesaiSaat = topSaatKisi > 0 ? Number((topSaat / topSaatKisi).toFixed(2)) : 0;
  metrikOranla(toplam);

  return {
    firmaId, yil, ay, firmalar: firmaKolonlari, toplam,
    yanHaklar: tumYanHak, tazminatlar: tumTazminat, uyarilar,
  };
}

/** Yıllık Maliyet / Ciro Raporu (Ocak–Aralık + Departman Maliyetleri + Tazminat Dökümü). */
export function yillikMaliyet(vt: Veritabani, firmaId: number | null, yil: number): YillikMaliyetVerisi {
  const firmalar = hedefFirmalar(vt, firmaId);
  const pEk = personelEkHaritasi(vt, firmaId);
  const lokHarita = lokasyonHaritasi(vt);
  const uyarilar: string[] = [];

  // Kayıtlı bordro dönemleri (yil içinde)
  const kayitliDonemler = new Set(vt.tum<{ k: string }>(
    `SELECT DISTINCT s.firma_id || ':' || d.ay AS k
     FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id
     WHERE d.yil = :y AND (:f IS NULL OR s.firma_id = :f)`,
    { y: yil, f: firmaId }).map((r) => r.k));

  const yilYanHak = maliyetYanHakListe(vt, firmaId, yil);
  const yilTicariRows = vt.tum<{
    id: number; firma_id: number; firma_kod: string; yil: number; ay: number;
    lokasyon_id: number | null; lokasyon_kod: string | null; lokasyon_ad: string | null;
    kanal: "MAGAZA" | "ONLINE"; ciro_kurus: number; kota_kurus: number; adet: number;
    durum: LokasyonDurum | null; aciklama: string | null;
  }>(
    `SELECT t.id, t.firma_id, f.kod AS firma_kod, t.yil, t.ay, t.lokasyon_id,
            COALESCE(l.kod, 'ONLINE') AS lokasyon_kod, COALESCE(l.ad, 'Online Satış') AS lokasyon_ad,
            t.kanal, t.ciro_kurus, t.kota_kurus, t.adet, t.durum, t.aciklama
     FROM maliyet_ticari t JOIN firma f ON f.id = t.firma_id LEFT JOIN lokasyon l ON l.id = t.lokasyon_id
     WHERE t.yil = :y AND (:f IS NULL OR t.firma_id = :f)`,
    { y: yil, f: firmaId });

  const ihbarlar: IhbarHaritasi = new Map();
  const ayBordrolari = new Map<string, BordroSatiri[]>();
  let taslakAy = 0;

  for (let ay = 1; ay <= 12; ay++) {
    for (const f of firmalar) {
      if (!kayitliDonemler.has(`${f.id}:${ay}`)) continue;
      const donem = bordroGetir(vt, f.id, yil, ay);
      if (donem.durum !== "KİLİTLİ") taslakAy++;
      ayBordrolari.set(`${f.id}:${ay}`, donem.satirlar);
    ihbarlariTopla(ihbarlar, donem.satirlar, `${f.id}:${yil}-${iki(ay)}`);
    }
  }
  if (taslakAy > 0) uyarilar.push(`${taslakAy} firma-ay kilitli değil; taslak bordrodan hesaplandı.`);

  const yilTazminat = tazminatlariTopla(vt, firmaId, yil, null, ihbarlar);
  const aylar: YillikMaliyetVerisi["aylar"] = [];
  const toplam = bosMetrik();
  let topSaat = 0;
  let topSaatKisi = 0;
  let sonKayitliMagaza = { total: 0, normal: 0, tadilat: 0, yeni: 0 };

  const deptHarita = new Map<string, Map<number, { maliyetKurus: number; kisiler: Set<number> }>>();

  for (let ay = 1; ay <= 12; ay++) {
    const ayMetrik = bosMetrik();
    let aySaat = 0;
    let aySaatKisi = 0;
    let kayitli = false;

    for (const f of firmalar) {
      const satirlar = ayBordrolari.get(`${f.id}:${ay}`) ?? [];
      const fLok = [...lokHarita.values()].filter((l) => l.firma_id === f.id);
      const fYh = yilYanHak.filter((y) => y.firmaId === f.id && y.ay === ay);
      const fTc = yilTicariRows
        .filter((t) => t.firma_id === f.id && t.ay === ay)
        .map((r) => ({
          id: r.id, firmaId: r.firma_id, firmaKod: r.firma_kod, yil: r.yil, ay: r.ay,
          lokasyonId: r.lokasyon_id, lokasyonKod: r.lokasyon_kod ?? "ONLINE",
          lokasyonAd: r.lokasyon_ad ?? "Online Satış", kanal: r.kanal,
          ciroKurus: r.ciro_kurus, kotaKurus: r.kota_kurus, adet: r.adet,
          durum: r.durum, aciklama: r.aciklama,
        }));
      const fTz = yilTazminat.filter((t) => t.firmaId === f.id && t.ay === ay);

      if (satirlar.length > 0 || fYh.length > 0 || fTc.length > 0 || fTz.length > 0) {
        kayitli = true;
        const r = ayFirmaMetrigiHesapla(satirlar, lokHarita, fYh, fTc, fTz, fLok);
        metrikTopla(ayMetrik, r.metrik);
        aySaat += r.mesaiSaatToplam;
        aySaatKisi += r.mesaiSaatKisi;
      }

      // Departman maliyet birikimi
      for (const s of satirlar) {
        if (!s.sonuc) continue;
        const ek = pEk.get(s.personelId);
        const deptAd = ek?.departman?.trim();
        if (!deptAd) continue;
        let aMap = deptHarita.get(deptAd);
        if (!aMap) deptHarita.set(deptAd, (aMap = new Map()));
        let rec = aMap.get(ay);
        if (!rec) aMap.set(ay, (rec = { maliyetKurus: 0, kisiler: new Set() }));
        rec.maliyetKurus += satirMetrikleri(s).isverenMaliyetiKurus;
        rec.kisiler.add(s.personelId);
      }
    }

    ayMetrik.ortMesaiSaat = aySaatKisi > 0 ? Number((aySaat / aySaatKisi).toFixed(2)) : 0;
    metrikOranla(ayMetrik);
    aylar.push({ ay, kayitli, metrik: ayMetrik });

    if (kayitli) {
      metrikTopla(toplam, ayMetrik);
      topSaat += aySaat;
      topSaatKisi += aySaatKisi;
      sonKayitliMagaza = {
        total: ayMetrik.magazaSayisi,
        normal: ayMetrik.magazaNormalSayisi,
        tadilat: ayMetrik.magazaTadilatSayisi,
        yeni: ayMetrik.magazaYeniSayisi,
      };
    }
  }

  toplam.ortMesaiSaat = topSaatKisi > 0 ? Number((topSaat / topSaatKisi).toFixed(2)) : 0;
  metrikOranla(toplam);
  // Mağaza sayısı yıllık toplamda anlamsızdır; son kayıtlı ayın mağaza sayısını koru
  toplam.magazaSayisi = sonKayitliMagaza.total;
  toplam.magazaNormalSayisi = sonKayitliMagaza.normal;
  toplam.magazaTadilatSayisi = sonKayitliMagaza.tadilat;
  toplam.magazaYeniSayisi = sonKayitliMagaza.yeni;

  const departmanlar: DepartmanAyMaliyet[] = [...deptHarita.entries()].map(([departman, aMap]) => {
    const dAylar = Array.from({ length: 12 }, (_, i) => {
      const a = i + 1;
      const rec = aMap.get(a);
      return { ay: a, maliyetKurus: rec?.maliyetKurus ?? 0, kisiSayisi: rec?.kisiler.size ?? 0 };
    });
    const toplamMaliyetKurus = dAylar.reduce((t, x) => t + x.maliyetKurus, 0);
    const aktifAylar = dAylar.filter((x) => x.kisiSayisi > 0);
    const ortKisiSayisi = aktifAylar.length > 0
      ? Number((aktifAylar.reduce((t, x) => t + x.kisiSayisi, 0) / aktifAylar.length).toFixed(1))
      : 0;
    return { departman, aylar: dAylar, toplamMaliyetKurus, ortKisiSayisi };
  }).sort((a, b) => b.toplamMaliyetKurus - a.toplamMaliyetKurus);

  return { firmaId, yil, aylar, toplam, departmanlar, tazminatlar: yilTazminat, uyarilar };
}

/** Kuruş tutarını oranlara böler; yuvarlama artığını en yüksek paya vererek toplamı birebir korur. */
function paylastir(tutar: number, paylar: Array<{ lokasyonId: number | null; oran: number }>): number[] {
  if (paylar.length === 1) return [tutar];
  const ham = paylar.map((p) => Math.round(tutar * p.oran));
  const fark = tutar - ham.reduce((a, b) => a + b, 0);
  if (fark !== 0) {
    let enYuksekIdx = 0;
    for (let i = 1; i < paylar.length; i++) {
      if (paylar[i]!.oran > paylar[enYuksekIdx]!.oran) enYuksekIdx = i;
    }
    ham[enYuksekIdx] = ham[enYuksekIdx]! + fark;
  }
  return ham;
}

/**
 * Mağaza / Lokasyon Reel Maliyet ve Görev Bazlı Kazanç Raporu.
 * `dagilim = "FIILI"` (varsayılan): PDKS günlük lokasyon günlerine göre orantılı dağıtır (kayıt yoksa kadro lokasyonuna düşer).
 * `dagilim = "KADRO"`: ay sonu itibarıyla dönemsel Norm Kadro lokasyonuna %100 yazar.
 */
export function reelMaliyet(
  vt: Veritabani,
  firmaId: number | null,
  yil: number,
  ay: number,
  dagilim: ReelMaliyetDagilimi = "FIILI",
): ReelMaliyetVerisi {
  const firmalar = hedefFirmalar(vt, firmaId);
  const firmaKodHarita = new Map(
    vt.tum<{ id: number; kod: string }>("SELECT id, kod FROM firma").map((f) => [f.id, f.kod]),
  );
  const pEk = personelEkHaritasi(vt, firmaId);
  const lokHarita = lokasyonHaritasi(vt);
  const ticariler = maliyetTicariListe(vt, firmaId, yil, ay);
  const uyarilar: string[] = [];

  const sonGun = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const ayBas = `${yil}-${iki(ay)}-01`;
  const aySon = `${yil}-${iki(ay)}-${iki(sonGun)}`;

  // Fiili modda o ayın en son PDKS basımlarından personel -> lokasyon gün dağılımını çıkar
  const fiiliGunHarita = new Map<number, Array<{ lokasyonId: number; gun: number }>>();
  if (dagilim === "FIILI") {
    const satirlar = vt.tum<{ personel_id: number; lokasyon_id: number; gun: number }>(
      `SELECT k.personel_id, b.lokasyon_id, COUNT(*) AS gun
       FROM pdks_basim b
       JOIN pdks_kisi k ON k.id = b.kisi_id
       WHERE k.personel_id IS NOT NULL
         AND b.lokasyon_id IS NOT NULL
         AND b.tarih BETWEEN :bas AND :son
         AND b.id = (SELECT max(x.id) FROM pdks_basim x WHERE x.kisi_id = b.kisi_id AND x.tarih = b.tarih)
       GROUP BY k.personel_id, b.lokasyon_id`,
      { bas: ayBas, son: aySon },
    );
    for (const r of satirlar) {
      const list = fiiliGunHarita.get(r.personel_id) ?? [];
      list.push({ lokasyonId: r.lokasyon_id, gun: r.gun });
      fiiliGunHarita.set(r.personel_id, list);
    }
  }

  const ticariLok = new Map<string, MaliyetTicariSatiri>();
  for (const tc of ticariler) {
    if (tc.lokasyonId !== null) {
      const key = firmaId === null ? `L:${tc.lokasyonId}` : `${tc.firmaId}:${tc.lokasyonId}`;
      ticariLok.set(key, tc);
    }
  }

  interface GrupBirikim {
    firmaId: number;
    firmaKod: string;
    lokasyonId: number | null;
    lok?: LokasyonRow;
    kisiPaylari: Map<number, number>;
    primNetKurus: number;
    mesaiNetKurus: number;
    mesaiSaatTop: number;
    mesaiSaatKisi: number;
    personelMaliyetiKurus: number;
    mudur: number[];
    mudurYard: number[];
    satisTum: number[];
    satis15Ustu: number[];
    kasa: number[];
    depo: number[];
  }

  const gruplar = new Map<string, GrupBirikim>();
  const grupAl = (fId: number, fKod: string, lokId: number | null): GrupBirikim => {
    const lok = lokId ? lokHarita.get(lokId) : undefined;
    const key = firmaId === null ? `L:${lokId ?? 0}` : `${fId}:${lokId ?? 0}`;
    let g = gruplar.get(key);
    if (!g) {
      const sahipFirmaId = firmaId === null && lok ? lok.firma_id : fId;
      const sahipFirmaKod = firmaId === null && lok ? (firmaKodHarita.get(lok.firma_id) ?? fKod) : fKod;
      g = {
        firmaId: sahipFirmaId, firmaKod: sahipFirmaKod, lokasyonId: lokId,
        lok,
        kisiPaylari: new Map(), primNetKurus: 0, mesaiNetKurus: 0,
        mesaiSaatTop: 0, mesaiSaatKisi: 0, personelMaliyetiKurus: 0,
        mudur: [], mudurYard: [], satisTum: [], satis15Ustu: [], kasa: [], depo: [],
      };
      gruplar.set(key, g);
    }
    return g;
  };

  // Cirosu olup personeli olmayan açık mağazaları da listeye al
  for (const tc of ticariler) {
    if (tc.lokasyonId !== null) grupAl(tc.firmaId, tc.firmaKod, tc.lokasyonId);
  }

  let taslak = 0;
  let kadroyaDusen = 0;
  for (const f of firmalar) {
    const donem = bordroGetir(vt, f.id, yil, ay);
    if (donem.satirlar.some((s) => s.sonuc) && donem.durum !== "KİLİTLİ") taslak++;

    for (const s of donem.satirlar) {
      if (!s.sonuc) continue;
      const sm = satirMetrikleri(s);

      let paylar: Array<{ lokasyonId: number | null; oran: number }>;
      if (dagilim === "FIILI") {
        const gunler = fiiliGunHarita.get(s.personelId);
        if (gunler && gunler.length > 0) {
          const topGun = gunler.reduce((a, b) => a + b.gun, 0);
          paylar = gunler.map((x) => ({ lokasyonId: x.lokasyonId, oran: x.gun / topGun }));
        } else {
          kadroyaDusen++;
          const kadroLok = kadroLokasyonuTarihte(vt, s.personelId, aySon) ?? s.lokasyonId;
          paylar = [{ lokasyonId: kadroLok, oran: 1 }];
        }
      } else {
        const kadroLok = kadroLokasyonuTarihte(vt, s.personelId, aySon) ?? s.lokasyonId;
        paylar = [{ lokasyonId: kadroLok, oran: 1 }];
      }

      const pmPay = paylastir(sm.isverenMaliyetiKurus, paylar);
      const primPay = paylastir(sm.primNetKurus, paylar);
      const mesaiPay = paylastir(sm.mesaiNetKurus, paylar);

      // Görev kazançları en yüksek paylı lokasyona yazılır (çift sayım olmasın)
      let anaIdx = 0;
      for (let i = 1; i < paylar.length; i++) {
        if (paylar[i]!.oran > paylar[anaIdx]!.oran) anaIdx = i;
      }

      for (let i = 0; i < paylar.length; i++) {
        const pay = paylar[i]!;
        const g = grupAl(f.id, f.kod, pay.lokasyonId);
        g.kisiPaylari.set(s.personelId, (g.kisiPaylari.get(s.personelId) ?? 0) + pay.oran);
        g.primNetKurus += primPay[i]!;
        g.mesaiNetKurus += mesaiPay[i]!;
        g.personelMaliyetiKurus += pmPay[i]!;
        if (i === anaIdx) {
          if (s.puantaj.primGunu > 20) {
            g.mesaiSaatTop += sm.fmSaat;
            g.mesaiSaatKisi++;
          }
          const gorev = (pEk.get(s.personelId)?.gorev ?? "").toLocaleLowerCase("tr-TR");
          if (gorev.includes("müdür")) {
            if (gorev.includes("yardımcı") || gorev.includes("yrd")) g.mudurYard.push(sm.eleGecenKurus);
            else g.mudur.push(sm.eleGecenKurus);
          } else if (gorev.includes("satış")) {
            g.satisTum.push(sm.eleGecenKurus);
            if (s.puantaj.primGunu > 15) g.satis15Ustu.push(sm.eleGecenKurus);
          } else if (gorev.includes("kasa")) {
            g.kasa.push(sm.eleGecenKurus);
          } else if (gorev.includes("depo")) {
            g.depo.push(sm.eleGecenKurus);
          }
        }
      }
    }
  }
  if (taslak > 0) uyarilar.push(`${taslak} firmada dönem kilitli değil; taslak bordrodan hesaplandı.`);
  if (dagilim === "FIILI" && kadroyaDusen > 0) {
    uyarilar.push(`${kadroyaDusen} personelde bu ay PDKS lokasyon kaydı yok; Norm Kadro lokasyonuna yazıldı.`);
  }

  const ort = (arr: number[]) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const mak = (arr: number[]) => (arr.length ? Math.max(...arr) : null);

  const satirlar: ReelMaliyetSatiri[] = [...gruplar.values()].map((g) => {
    const tcKey = g.lokasyonId !== null ? (firmaId === null ? `L:${g.lokasyonId}` : `${g.firmaId}:${g.lokasyonId}`) : "";
    const tc = tcKey ? ticariLok.get(tcKey) : undefined;
    const ciro = tc?.ciroKurus ?? 0;
    const kota = tc?.kotaKurus ?? 0;
    const mudurArr = g.mudur.length ? g.mudur : g.mudurYard;
    const kisiToplam = [...g.kisiPaylari.values()].reduce((a, b) => a + b, 0);
    return {
      firmaId: g.firmaId,
      firmaKod: g.firmaKod,
      lokasyonId: g.lokasyonId,
      kod: g.lok?.kod ?? "YOK",
      ad: g.lok?.ad ?? "(Lokasyon atanmamış)",
      birim: g.lok?.birim ?? "DİĞER",
      konsept: g.lok?.konsept ?? null,
      kategori: g.lok?.kategori ?? null,
      bolge: g.lok?.bolge ?? null,
      derece: g.lok?.derece ?? null,
      il: g.lok?.il ?? null,
      m2: g.lok?.m2 ?? null,
      normKadro: g.lok?.norm_kadro ?? null,
      durum: tc?.durum ?? g.lok?.durum ?? "NORMAL",
      kisiSayisi: Math.round(kisiToplam * 100) / 100,
      ciroKurus: ciro,
      kotaKurus: kota,
      basariOrani: kota > 0 ? ciro / kota : null,
      adet: tc?.adet ?? 0,
      primNetKurus: g.primNetKurus,
      mesaiNetKurus: g.mesaiNetKurus,
      ortMesaiSaat: g.mesaiSaatKisi > 0 ? Number((g.mesaiSaatTop / g.mesaiSaatKisi).toFixed(2)) : 0,
      personelMaliyetiKurus: g.personelMaliyetiKurus,
      pmCiroOrani: ciro > 0 ? g.personelMaliyetiKurus / ciro : null,
      mudurKurus: ort(mudurArr),
      satisMakKurus: mak(g.satisTum),
      satisOrtKurus: ort(g.satis15Ustu),
      kasaKurus: mak(g.kasa),
      depoKurus: mak(g.depo),
    };
  }).sort((a, b) => a.firmaKod.localeCompare(b.firmaKod, "tr") || a.kod.localeCompare(b.kod, "tr"));

  const toplam = satirlar.reduce((acc, s) => {
    acc.kisiSayisi = Math.round((acc.kisiSayisi + s.kisiSayisi) * 100) / 100;
    acc.normKadro += s.normKadro ?? 0;
    acc.ciroKurus += s.ciroKurus;
    acc.kotaKurus += s.kotaKurus;
    acc.adet += s.adet;
    acc.primNetKurus += s.primNetKurus;
    acc.mesaiNetKurus += s.mesaiNetKurus;
    acc.personelMaliyetiKurus += s.personelMaliyetiKurus;
    return acc;
  }, {
    kisiSayisi: 0, normKadro: 0, ciroKurus: 0, kotaKurus: 0, basariOrani: null as number | null,
    adet: 0, primNetKurus: 0, mesaiNetKurus: 0, personelMaliyetiKurus: 0, pmCiroOrani: null as number | null,
  });
  toplam.basariOrani = toplam.kotaKurus > 0 ? toplam.ciroKurus / toplam.kotaKurus : null;
  toplam.pmCiroOrani = toplam.ciroKurus > 0 ? toplam.personelMaliyetiKurus / toplam.ciroKurus : null;

  return { firmaId, yil, ay, dagilim, satirlar, toplam, uyarilar };
}

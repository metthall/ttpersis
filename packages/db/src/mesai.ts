/**
 * Mesai Hesabı (yol haritası Faz 10a-2, izole modül): puantajdan ayın artı / eksi saati, net maaş üzerinden tutar,
 * eksi saat deposu, Excel sonucu işleme ve onayla bordroya yazma.
 *
 * tutar = net aylık / 225 × saat × çarpan (varsayılan fazla saat ×1,5, resmi tatil ×1,0; ROUND_HALF_UP kuruş).
 * Hafta tatili (Hİ kodlu) günde yapılan çalışma şimdilik hesaba girmez (kullanıcı, 2026-12-13); ayrıca gösterilir.
 */
import { bordroGetir, puantajKaydet } from "./bordro.js";
import { bosMu, hucreCoz, sade, type AlanTanimi } from "./ice-alanlar.js";
import { denetle } from "./kayitlar.js";
import { ayHesapla, gunHesapla } from "./puantaj-hesap.js";
import { puantajAyi, puantajDonemleri } from "./puantaj.js";
import type {
  BordroSatiri, IceKaynak, MesaiAyi, MesaiBicimi, MesaiExcelEslesme, MesaiExcelOnizleme, MesaiExcelOnizlemeSatiri,
  MesaiKaynagi, MesaiKurallari, MesaiSatiri, PuantajAyKisi, PuantajGun, PuantajKaydi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export const FM_ODEMESI = "FAZLA MESAİ";
export const VARSAYILAN_MESAI_KURALLARI: MesaiKurallari = { fazlaSaatYuzde: 150, resmiTatilYuzde: 100 };

const KURAL_ANAHTARI = "mesai.kurallar";
const HAFTA_TATILI = "Hİ";
const AYLIK_SAAT = 225;
const DEPOLU: ReadonlySet<MesaiBicimi> = new Set(["ÜCRET", "İZİN"]);
const BICIM_ADI: Record<MesaiBicimi, string> = { "ÜCRET": "Ücret", "İZİN": "İzin", ALMAZ: "Mesai almaz", "ÖZEL": "Kişiye özel" };

export function mesaiKurallari(vt: Veritabani): MesaiKurallari {
  const r = vt.tek<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = :a", { a: KURAL_ANAHTARI });
  return { ...VARSAYILAN_MESAI_KURALLARI, ...(r ? (JSON.parse(r.deger) as Partial<MesaiKurallari>) : {}) };
}

export function mesaiKurallariKaydet(vt: Veritabani, k: MesaiKurallari): void {
  const temiz: MesaiKurallari = { fazlaSaatYuzde: k.fazlaSaatYuzde, resmiTatilYuzde: k.resmiTatilYuzde };
  for (const v of [temiz.fazlaSaatYuzde, temiz.resmiTatilYuzde]) {
    if (!Number.isInteger(v) || v < 1 || v > 500) throw new Error("Mesai çarpanları %1 ile %500 arasında tam sayı olmalı (ör. 150 = ×1,5)");
  }
  vt.islem(() => {
    const eski = mesaiKurallari(vt);
    vt.calistir(
      "INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
      { a: KURAL_ANAHTARI, d: JSON.stringify(temiz) });
    denetle(vt, "ayar", 0, "GÜNCELLE", eski, temiz);
  });
}

/** Tam sayı işlemle: yarım kuruş yukarı. */
export function mesaiTutari(netAylikKurus: number, dk: number, carpanYuzde = VARSAYILAN_MESAI_KURALLARI.fazlaSaatYuzde): number {
  if (netAylikKurus <= 0 || dk <= 0 || carpanYuzde <= 0) return 0;
  const pay = BigInt(netAylikKurus) * BigInt(dk) * BigInt(carpanYuzde);
  const payda = BigInt(AYLIK_SAAT) * 60n * 100n;
  return Number((pay * 2n + payda) / (payda * 2n));
}

const ayBitti = (yil: number, ay: number, bugun: Date) =>
  bugun.getTime() >= new Date(yil, ay, 1).getTime();

const netAylik = (b: BordroSatiri | undefined): number | null =>
  b && b.tahakkukSekli === "NET" && b.ucretKurus ? b.ucretKurus * (b.ucretSekli === "GÜNLÜK" ? 30 : 1) : null;

interface DepoSatiri { id: number; personel_id: number; yil: number; ay: number; tur: "EKSİ" | "MAHSUP"; dk: number }
interface ExcelSatiri {
  id: number; personel_id: number; yil: number; ay: number; fazla_dk: number; tatil_dk: number; tutar_kurus: number | null;
  dosya: string; zaman: string; kullanici: string;
}
interface OnaySatiri {
  id: number; personel_id: number; yil: number; ay: number; kaynak: MesaiKaynagi; fazla_dk: number; tatil_dk: number;
  tutar_kurus: number; zaman: string; kullanici: string;
}

function depo(vt: Veritabani, firmaId: number): DepoSatiri[] {
  return vt.tum<DepoSatiri>("SELECT d.* FROM mesai_depo d JOIN personel p ON p.id = d.personel_id WHERE p.firma_id = :f", { f: firmaId });
}

export function mesaiDonemleri(vt: Veritabani, firmaId: number): string[] {
  const pdks = puantajDonemleri(vt, firmaId);
  const diger = vt.tum<{ d: string }>(
    `SELECT DISTINCT printf('%04d-%02d', x.yil, x.ay) AS d FROM (
       SELECT yil, ay, personel_id FROM mesai_excel
       UNION ALL
       SELECT yil, ay, personel_id FROM mesai_onay
     ) x JOIN personel p ON p.id = x.personel_id WHERE p.firma_id = :f`,
    { f: firmaId }).map((r) => r.d);
  return [...new Set([...pdks, ...diger])].sort();
}

/** Bir kişinin birden çok sicili aynı karta bağlıysa günleri birleştirilir. */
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

export function mesaiAyi(vt: Veritabani, firmaId: number, yil: number, ay: number, bugun = new Date()): MesaiAyi {
  const p = puantajAyi(vt, firmaId, yil, ay);
  const kurallar = mesaiKurallari(vt);
  const bordroVerisi = bordroGetir(vt, firmaId, yil, ay);
  const bordroKilitli = bordroVerisi.durum === "KİLİTLİ";
  const exceller = new Map(vt.tum<ExcelSatiri>(
    "SELECT e.* FROM mesai_excel e JOIN personel p ON p.id = e.personel_id WHERE p.firma_id = :f AND e.yil = :y AND e.ay = :a",
    { f: firmaId, y: yil, a: ay }).map((e) => [e.personel_id, e]));
  const sonuc: MesaiAyi = { yil, ay, bitti: ayBitti(yil, ay, bugun), bordroKilitli, kurallar, excelAdet: exceller.size, satirlar: [] };
  // Kural: ay bitmeden mesai hesaplanmaz (kalan günler için tahmin yok)
  if (!sonuc.bitti) return sonuc;

  const onaylar = new Map(vt.tum<OnaySatiri>(
    "SELECT o.* FROM mesai_onay o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = :f AND o.yil = :y AND o.ay = :a",
    { f: firmaId, y: yil, a: ay }).map((o) => [o.personel_id, o]));
  if (!p.kisiler.length && !exceller.size && !onaylar.size) return sonuc;

  // O ayın ücreti bordrodan (bu aya özel ücret, dönem ücreti); ayın son dönemi esas
  const bordro = new Map(bordroVerisi.satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
  const kartlar = new Map(vt.tum<{ id: number; ad: string; sicil_no: string | null; mesai_bicimi: MesaiBicimi; lokasyon: string | null; sube: string | null }>(
    `SELECT p.id, p.ad || ' ' || p.soyad AS ad, p.sicil_no, p.mesai_bicimi, l.ad AS lokasyon, s.ad AS sube
     FROM personel p LEFT JOIN lokasyon l ON l.id = p.lokasyon_id LEFT JOIN sube s ON s.id = p.sube_id WHERE p.firma_id = :f`, { f: firmaId }).map((k) => [k.id, k]));
  const kayitlar = depo(vt, firmaId);

  const kisiler = kisileriBirlestir(p.kisiler);
  const mevcutPersoneller = new Set(kisiler.map((k) => k.personelId).filter((v): v is number => v !== null));
  for (const pid of new Set([...exceller.keys(), ...onaylar.keys()])) {
    if (mevcutPersoneller.has(pid)) continue;
    const kart = kartlar.get(pid);
    if (!kart) continue;
    kisiler.push({
      kisiId: -pid, sicil: kart.sicil_no ?? "", ad: kart.ad, lokasyon: kart.lokasyon ?? bordro.get(pid)?.lokasyonAdi ?? null,
      gorev: null, personelId: pid, personelAd: kart.ad, gunler: [],
    });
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
    const pdksOdenecekDk = bicim === "ÜCRET" ? Math.max(0, arti - mahsupDk) : 0;

    const b = kart ? bordro.get(kart.id) : undefined;
    const netAylikKurus = netAylik(b);
    const excel = kart ? exceller.get(kart.id) : undefined;
    const kaynak: MesaiKaynagi = excel ? "EXCEL" : "PDKS";
    const odenecekDk = excel ? excel.fazla_dk : pdksOdenecekDk;
    const tatilDk = excel ? excel.tatil_dk : 0;
    const excelTutarMi = !!excel && excel.tutar_kurus !== null;

    let tutarKurus = 0;
    if (excel) {
      tutarKurus = excel.tutar_kurus !== null
        ? excel.tutar_kurus
        : (netAylikKurus === null ? 0
          : mesaiTutari(netAylikKurus, excel.fazla_dk, kurallar.fazlaSaatYuzde) + mesaiTutari(netAylikKurus, excel.tatil_dk, kurallar.resmiTatilYuzde));
    } else {
      tutarKurus = netAylikKurus === null ? 0 : mesaiTutari(netAylikKurus, odenecekDk, kurallar.fazlaSaatYuzde);
    }

    const uyarilar: string[] = [];
    if (!kart) uyarilar.push("Kartla eşleşmemiş");
    else if (!b) uyarilar.push("Bu ayın bordrosunda yok");
    else if (!excelTutarMi) {
      if (b.tahakkukSekli !== "NET") uyarilar.push("Brüt ücretli: tutar hesaplanmadı");
      else if (!b.ucretKurus) uyarilar.push("Kartta ücret yok");
    }
    if (excel && bicim && bicim !== "ÜCRET" && tutarKurus > 0) {
      uyarilar.push(`Kartta mesai biçimi ${BICIM_ADI[bicim]} (Excel değeri esas alındı)`);
    }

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
    });
  }
  sonuc.satirlar.sort((x, y) => (x.lokasyon ?? "").localeCompare(y.lokasyon ?? "", "tr") || x.ad.localeCompare(y.ad, "tr"));
  return sonuc;
}

/** Depo sonradan eksiye düşmesin: düşülen saat biriken eksiden büyük olamaz. */
function bakiyeKontrol(vt: Veritabani, personelId: number): void {
  const b = vt.tek<{ b: number | null }>("SELECT SUM(CASE tur WHEN 'EKSİ' THEN dk ELSE -dk END) AS b FROM mesai_depo WHERE personel_id = :p", { p: personelId })?.b ?? 0;
  if (b < 0) {
    const ad = vt.tek<{ ad: string }>("SELECT ad || ' ' || soyad AS ad FROM personel WHERE id = :p", { p: personelId })?.ad;
    throw new Error(`${ad}: depodan yapılan mahsup biriken eksi saati aşıyor; önce mahsubu geri alın`);
  }
}

function depoYaz(vt: Veritabani, personelId: number, yil: number, ay: number, tur: DepoSatiri["tur"], dk: number): boolean {
  const eski = vt.tek<DepoSatiri>("SELECT * FROM mesai_depo WHERE personel_id = :p AND yil = :y AND ay = :a AND tur = :t",
    { p: personelId, y: yil, a: ay, t: tur });
  if ((eski?.dk ?? 0) === dk) return false;
  if (!dk) {
    vt.calistir("DELETE FROM mesai_depo WHERE id = :id", { id: eski!.id });
    denetle(vt, "mesai_depo", eski!.id, "SİL", eski);
    return true;
  }
  const yeni = { personel_id: personelId, yil, ay, tur, dk };
  vt.calistir(`INSERT INTO mesai_depo (personel_id, yil, ay, tur, dk, kullanici) VALUES (:personel_id, :yil, :ay, :tur, :dk, :kullanici)
    ON CONFLICT (personel_id, yil, ay, tur) DO UPDATE SET dk = excluded.dk, kullanici = excluded.kullanici, zaman = strftime('%Y-%m-%d %H:%M:%f', 'now')`,
    { ...yeni, kullanici: vt.kullanici });
  const id = vt.tek<{ id: number }>("SELECT id FROM mesai_depo WHERE personel_id = :p AND yil = :y AND ay = :a AND tur = :t",
    { p: personelId, y: yil, a: ay, t: tur })!.id;
  denetle(vt, "mesai_depo", id, eski ? "GÜNCELLE" : "EKLE", eski, yeni);
  return true;
}

/**
 * Ayın eksi saatlerini depoya yazar (yeniden çalıştırılınca günceller). Eksik basımı olan kişi atlanır: eksik saat
 * yanlışlıkla borç yazılmasın.
 */
export function mesaiDepoyaYaz(vt: Veritabani, firmaId: number, yil: number, ay: number, bugun = new Date()): { yazilan: number; atlanan: number } {
  return vt.islem(() => {
    const m = mesaiAyi(vt, firmaId, yil, ay, bugun);
    if (!m.bitti) throw new Error("Ay bitmeden mesai hesaplanmaz");
    let yazilan = 0;
    let atlanan = 0;
    for (const s of m.satirlar) {
      if (s.personelId === null) continue;
      if (s.eksikBasim) {
        if (s.eksiDk !== s.depoEksiDk) atlanan++;
        continue;
      }
      let degisti = depoYaz(vt, s.personelId, yil, ay, "EKSİ", s.eksiDk);
      // Eksiye dönen ayda mahsup anlamsızdır
      if (s.mesaiDk <= 0) degisti = depoYaz(vt, s.personelId, yil, ay, "MAHSUP", 0) || degisti;
      if (degisti) {
        bakiyeKontrol(vt, s.personelId);
        yazilan++;
      }
    }
    return { yazilan, atlanan };
  });
}

/** Elle mahsup: ayın artı saatinden depodaki eksi saati düşer (0 = geri al). */
export function mesaiMahsup(vt: Veritabani, firmaId: number, personelId: number, yil: number, ay: number, dk: number, bugun = new Date()): void {
  if (!Number.isInteger(dk) || dk < 0) throw new Error("Mahsup saati geçersiz");
  vt.islem(() => {
    const s = mesaiAyi(vt, firmaId, yil, ay, bugun).satirlar.find((x) => x.personelId === personelId);
    if (!s) throw new Error("Kişinin bu ayda puantajı yok");
    if (dk > 0) {
      if (s.bicim !== "ÜCRET") throw new Error("Mahsup yalnız mesaisi ücret olarak ödenen personelde yapılır");
      if (dk > s.mesaiDk) throw new Error("Mahsup bu ayın artı saatinden büyük olamaz");
      if (dk > s.bakiyeDk + s.mahsupDk) throw new Error("Mahsup depodaki eksi saatten büyük olamaz");
    }
    depoYaz(vt, personelId, yil, ay, "MAHSUP", dk);
    bakiyeKontrol(vt, personelId);
  });
}

/* ------------------------------------------------------------------ Excel sonucu işleme */

const EXCEL_ALANLARI = {
  tc: { alan: "tc", ad: "TC kimlik no", tip: "tc" } as AlanTanimi,
  sicil: { alan: "sicil", ad: "Sicil no", tip: "metin" } as AlanTanimi,
  fazlaSaat: { alan: "fazlaSaat", ad: "Fazla saat", tip: "saat" } as AlanTanimi,
  tatilSaat: { alan: "tatilSaat", ad: "Resmi tatil saati", tip: "saat" } as AlanTanimi,
  tutar: { alan: "tutar", ad: "Net tutar", tip: "tutar" } as AlanTanimi,
};

const EXCEL_ES_ADLAR: Record<keyof MesaiExcelEslesme, string[]> = {
  tc: ["tc", "tc no", "tckn", "tc kimlik", "tc kimlik no", "tc kimlik numarasi", "kimlik no"],
  sicil: ["sicil", "sicil no", "personel no", "musteri no personel", "musteri personel no", "kart no"],
  fazlaSaat: ["fazla saat", "fazla mesai", "fazla mesai saati", "fm1", "fm 1", "fm saat", "mesai saati", "odenecek saat", "mesai"],
  tatilSaat: ["resmi tatil", "resmi tatil saati", "tatil saati", "bayram saati", "bayram mesaisi", "fm2", "fm 2", "tatil"],
  tutar: ["net tutar", "mesai tutari", "fazla mesai tutari", "odenecek tutar", "tutar", "mesai ucreti"],
};

export function mesaiExcelOtomatikEslestir(basliklar: readonly string[]): MesaiExcelEslesme {
  const sutunlar = basliklar.map(sade);
  const kullanilan = new Set<number>();
  const sonuc: MesaiExcelEslesme = {};
  for (const alan of Object.keys(EXCEL_ES_ADLAR) as Array<keyof MesaiExcelEslesme>) {
    for (const ad of EXCEL_ES_ADLAR[alan].map(sade)) {
      const i = sutunlar.findIndex((s, n) => s === ad && !kullanilan.has(n));
      if (i >= 0) {
        sonuc[alan] = i;
        kullanilan.add(i);
        break;
      }
    }
  }
  return sonuc;
}

export function mesaiExcelOnizle(
  vt: Veritabani, firmaId: number, yil: number, ay: number, kaynak: IceKaynak, eslesme: MesaiExcelEslesme,
): MesaiExcelOnizleme {
  const genelHatalar: string[] = [];
  const secili = (Object.entries(eslesme) as Array<[keyof MesaiExcelEslesme, number | null | undefined]>)
    .filter(([, v]) => v !== null && v !== undefined);
  if (eslesme.tc == null && eslesme.sicil == null) genelHatalar.push("TC kimlik no ya da Sicil no sütunu seçilmeli");
  if (eslesme.fazlaSaat == null && eslesme.tatilSaat == null && eslesme.tutar == null) {
    genelHatalar.push("Fazla saat, Resmi tatil saati ya da Net tutar sütunlarından en az biri seçilmeli");
  }
  for (const [alan, sutun] of secili) {
    if (!Number.isInteger(sutun) || sutun! < 0 || sutun! >= kaynak.basliklar.length) {
      genelHatalar.push(`${EXCEL_ALANLARI[alan].ad}: seçilen sütun dosyada yok`);
    }
  }
  if (genelHatalar.length) {
    return { dosya: kaynak.dosya, sayfa: kaynak.sayfa, genelHatalar, satirlar: [], gecerli: 0, hatali: 0 };
  }

  const personeller = vt.tum<{ id: number; ad: string; soyad: string; tc_kimlik_no: string | null; sicil_no: string | null }>(
    "SELECT id, ad, soyad, tc_kimlik_no, sicil_no FROM personel WHERE firma_id = :f", { f: firmaId });
  const tcHarita = new Map<string, typeof personeller>();
  const sicilHarita = new Map<string, typeof personeller>();
  for (const p of personeller) {
    const tc = p.tc_kimlik_no?.trim();
    if (tc) tcHarita.set(tc, [...(tcHarita.get(tc) ?? []), p]);
    const sicil = p.sicil_no?.trim();
    if (sicil) sicilHarita.set(sicil, [...(sicilHarita.get(sicil) ?? []), p]);
  }
  const mevcutExcel = new Set(vt.tum<{ personel_id: number }>(
    "SELECT e.personel_id FROM mesai_excel e JOIN personel p ON p.id = e.personel_id WHERE p.firma_id = :f AND e.yil = :y AND e.ay = :a",
    { f: firmaId, y: yil, a: ay }).map((r) => r.personel_id));
  const bordro = new Map(bordroGetir(vt, firmaId, yil, ay).satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
  const k = mesaiKurallari(vt);

  const birlesik = new Map<number, MesaiExcelOnizlemeSatiri>();
  const hataliSatirlar: MesaiExcelOnizlemeSatiri[] = [];

  for (const r of kaynak.satirlar) {
    const hucre = (alan: keyof MesaiExcelEslesme) => (eslesme[alan] != null ? r.h[eslesme[alan]!] : undefined);
    const tumuBos = secili.every(([alan]) => bosMu(hucre(alan)));
    if (tumuBos) continue;

    const notlar: string[] = [];
    let tc: string | null = null;
    let sicil: string | null = null;
    let kisi: (typeof personeller)[number] | null = null;

    if (eslesme.tc != null && !bosMu(hucre("tc"))) {
      const c = hucreCoz(EXCEL_ALANLARI.tc, hucre("tc")!);
      if (!c.tamam) notlar.push(`Satır ${r.no}: ${c.hata}`);
      else {
        tc = String(c.deger);
        const aday = tcHarita.get(tc) ?? [];
        if (aday.length === 1) kisi = aday[0]!;
        else if (aday.length > 1) notlar.push(`Satır ${r.no}: aynı TC ile birden çok kart var`);
        else notlar.push(`Satır ${r.no}: TC firmada bulunamadı`);
      }
    }
    if (!kisi && !tc && eslesme.sicil != null && !bosMu(hucre("sicil"))) {
      const c = hucreCoz(EXCEL_ALANLARI.sicil, hucre("sicil")!);
      if (!c.tamam) notlar.push(`Satır ${r.no}: ${c.hata}`);
      else {
        sicil = String(c.deger);
        const aday = sicilHarita.get(sicil) ?? [];
        if (aday.length === 1) kisi = aday[0]!;
        else if (aday.length > 1) notlar.push(`Satır ${r.no}: sicil (${sicil}) birden çok kartta tanımlı`);
        else notlar.push(`Satır ${r.no}: sicil (${sicil}) firmada bulunamadı`);
      }
    }
    if (!kisi && !notlar.length) notlar.push(`Satır ${r.no}: TC veya sicil boş`);

    let fazlaDk = 0;
    let tatilDk = 0;
    let tutarKurus: number | null = null;
    let degerVar = false;

    if (eslesme.fazlaSaat != null && !bosMu(hucre("fazlaSaat"))) {
      degerVar = true;
      const c = hucreCoz(EXCEL_ALANLARI.fazlaSaat, hucre("fazlaSaat")!);
      if (!c.tamam) notlar.push(`Satır ${r.no} fazla saat: ${c.hata}`);
      else fazlaDk = Math.round(Number(c.deger) * 60);
    }
    if (eslesme.tatilSaat != null && !bosMu(hucre("tatilSaat"))) {
      degerVar = true;
      const c = hucreCoz(EXCEL_ALANLARI.tatilSaat, hucre("tatilSaat")!);
      if (!c.tamam) notlar.push(`Satır ${r.no} resmi tatil: ${c.hata}`);
      else tatilDk = Math.round(Number(c.deger) * 60);
    }
    if (eslesme.tutar != null && !bosMu(hucre("tutar"))) {
      degerVar = true;
      const c = hucreCoz(EXCEL_ALANLARI.tutar, hucre("tutar")!);
      if (!c.tamam) notlar.push(`Satır ${r.no} tutar: ${c.hata}`);
      else tutarKurus = Number(c.deger);
    }
    if (!degerVar) notlar.push(`Satır ${r.no}: saat ya da tutar boş`);

    if (!kisi || notlar.length) {
      hataliSatirlar.push({
        personelId: kisi?.id ?? null, tc: tc ?? kisi?.tc_kimlik_no ?? null, sicil: sicil ?? kisi?.sicil_no ?? null,
        ad: kisi ? `${kisi.ad} ${kisi.soyad}` : (tc ?? sicil ?? `Satır ${r.no}`),
        fazlaDk, tatilDk, tutarKurus, hesapTutarKurus: 0, durum: "HATA", notlar,
      });
      continue;
    }

    const onceki = birlesik.get(kisi.id);
    if (onceki) {
      onceki.fazlaDk += fazlaDk;
      onceki.tatilDk += tatilDk;
      if (tutarKurus !== null) onceki.tutarKurus = (onceki.tutarKurus ?? 0) + tutarKurus;
      if (!onceki.notlar.includes("Birden çok satır birleştirildi")) onceki.notlar.push("Birden çok satır birleştirildi");
    } else {
      birlesik.set(kisi.id, {
        personelId: kisi.id, tc: kisi.tc_kimlik_no, sicil: kisi.sicil_no, ad: `${kisi.ad} ${kisi.soyad}`,
        fazlaDk, tatilDk, tutarKurus, hesapTutarKurus: 0, durum: mevcutExcel.has(kisi.id) ? "GÜNCELLE" : "YENİ", notlar: [],
      });
    }
  }

  for (const s of birlesik.values()) {
    const na = netAylik(bordro.get(s.personelId!));
    if (s.tutarKurus !== null) {
      s.hesapTutarKurus = s.tutarKurus;
    } else {
      if (na === null) {
        s.hesapTutarKurus = 0;
        if (s.fazlaDk > 0 || s.tatilDk > 0) s.notlar.push("Net maaş bulunamadı; tutar 0");
      } else {
        s.hesapTutarKurus = mesaiTutari(na, s.fazlaDk, k.fazlaSaatYuzde) + mesaiTutari(na, s.tatilDk, k.resmiTatilYuzde);
      }
    }
  }

  const satirlar = [...birlesik.values(), ...hataliSatirlar];
  return {
    dosya: kaynak.dosya, sayfa: kaynak.sayfa, genelHatalar, satirlar,
    gecerli: birlesik.size, hatali: hataliSatirlar.length,
  };
}

export function mesaiExcelKaydet(
  vt: Veritabani, firmaId: number, yil: number, ay: number, kaynak: IceKaynak, eslesme: MesaiExcelEslesme,
  personelIdler?: number[], bugun = new Date(),
): { yazilan: number; atlanan: number } {
  if (!ayBitti(yil, ay, bugun)) throw new Error("Ay bitmeden mesai işlenemez");
  return vt.islem(() => {
    const bordro = bordroGetir(vt, firmaId, yil, ay);
    if (bordro.durum === "KİLİTLİ") throw new Error("Bu ayın bordrosu kilitli; önce kilidi açın");
    const onizleme = mesaiExcelOnizle(vt, firmaId, yil, ay, kaynak, eslesme);
    if (onizleme.genelHatalar.length) throw new Error(onizleme.genelHatalar[0]!);
    const secim = personelIdler ? new Set(personelIdler) : null;
    let yazilan = 0;
    let atlanan = 0;
    for (const s of onizleme.satirlar) {
      if (s.durum === "HATA" || s.personelId === null) {
        atlanan++;
        continue;
      }
      if (secim && !secim.has(s.personelId)) continue;
      const eski = vt.tek<ExcelSatiri>(
        "SELECT * FROM mesai_excel WHERE personel_id = :p AND yil = :y AND ay = :a",
        { p: s.personelId, y: yil, a: ay });
      const yeni = {
        personel_id: s.personelId, yil, ay, fazla_dk: s.fazlaDk, tatil_dk: s.tatilDk, tutar_kurus: s.tutarKurus,
        dosya: kaynak.dosya, kullanici: vt.kullanici,
      };
      vt.calistir(
        `INSERT INTO mesai_excel (personel_id, yil, ay, fazla_dk, tatil_dk, tutar_kurus, dosya, kullanici)
         VALUES (:personel_id, :yil, :ay, :fazla_dk, :tatil_dk, :tutar_kurus, :dosya, :kullanici)
         ON CONFLICT (personel_id, yil, ay) DO UPDATE SET
           fazla_dk = excluded.fazla_dk, tatil_dk = excluded.tatil_dk, tutar_kurus = excluded.tutar_kurus,
           dosya = excluded.dosya, kullanici = excluded.kullanici, zaman = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')`,
        yeni);
      const id = vt.tek<{ id: number }>(
        "SELECT id FROM mesai_excel WHERE personel_id = :p AND yil = :y AND ay = :a",
        { p: s.personelId, y: yil, a: ay })!.id;
      denetle(vt, "mesai_excel", id, eski ? "GÜNCELLE" : "EKLE", eski, yeni);
      yazilan++;
    }
    return { yazilan, atlanan };
  });
}

export function mesaiExcelSil(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler?: number[]): number {
  return vt.islem(() => {
    const bordro = bordroGetir(vt, firmaId, yil, ay);
    if (bordro.durum === "KİLİTLİ") throw new Error("Bu ayın bordrosu kilitli; önce kilidi açın");
    const tumu = vt.tum<ExcelSatiri>(
      "SELECT e.* FROM mesai_excel e JOIN personel p ON p.id = e.personel_id WHERE p.firma_id = :f AND e.yil = :y AND e.ay = :a",
      { f: firmaId, y: yil, a: ay });
    const secim = personelIdler ? new Set(personelIdler) : null;
    let silinen = 0;
    for (const e of tumu) {
      if (secim && !secim.has(e.personel_id)) continue;
      vt.calistir("DELETE FROM mesai_excel WHERE id = :id", { id: e.id });
      denetle(vt, "mesai_excel", e.id, "SİL", e);
      silinen++;
    }
    return silinen;
  });
}

/* ------------------------------------------------------------------ Bordroya onay */

export function mesaiBordroyaOnayla(
  vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: number[], bugun = new Date(),
): { onaylanan: number; toplamKurus: number } {
  const tekil = [...new Set(personelIdler)];
  if (!tekil.length) return { onaylanan: 0, toplamKurus: 0 };
  return vt.islem(() => {
    const m = mesaiAyi(vt, firmaId, yil, ay, bugun);
    if (!m.bitti) throw new Error("Ay bitmeden mesai onaylanmaz");
    if (m.bordroKilitli) throw new Error("Bu ayın bordrosu kilitli; mesai onaylamak için önce kilidi açın");
    const bordro = bordroGetir(vt, firmaId, yil, ay);
    const sonSatirlar = new Map(bordro.satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
    const mesaiMap = new Map(m.satirlar.filter((s) => s.personelId !== null).map((s) => [s.personelId!, s]));

    const kayitlar: PuantajKaydi[] = [];
    const onayKayitlari: Array<{ s: MesaiSatiri }> = [];
    let toplamKurus = 0;

    for (const pid of tekil) {
      const s = mesaiMap.get(pid);
      if (!s) throw new Error(`Personel #${pid} bu ayın mesai listesinde yok`);
      const bs = sonSatirlar.get(pid);
      if (!bs) throw new Error(`${s.ad}: bu ayın bordrosunda yok`);
      if (!s.excelTutarMi && (s.odenecekDk > 0 || s.tatilDk > 0) && s.netAylikKurus === null) {
        throw new Error(`${s.ad}: net maaş bulunamadığı için tutar hesaplanamadı`);
      }
      const odemeler = { ...bs.puantaj.odemeler };
      if (s.tutarKurus > 0) odemeler[FM_ODEMESI] = s.tutarKurus;
      else delete odemeler[FM_ODEMESI];
      kayitlar.push({ personelId: pid, istihdamId: null, puantaj: { ...bs.puantaj, odemeler } });
      onayKayitlari.push({ s });
      toplamKurus += s.tutarKurus;
    }

    puantajKaydet(vt, firmaId, yil, ay, kayitlar);
    for (const { s } of onayKayitlari) {
      const pid = s.personelId!;
      const eski = vt.tek<OnaySatiri>(
        "SELECT * FROM mesai_onay WHERE personel_id = :p AND yil = :y AND ay = :a",
        { p: pid, y: yil, a: ay });
      const yeni = {
        personel_id: pid, yil, ay, kaynak: s.kaynak, fazla_dk: s.odenecekDk, tatil_dk: s.tatilDk,
        tutar_kurus: s.tutarKurus, kullanici: vt.kullanici,
      };
      vt.calistir(
        `INSERT INTO mesai_onay (personel_id, yil, ay, kaynak, fazla_dk, tatil_dk, tutar_kurus, kullanici)
         VALUES (:personel_id, :yil, :ay, :kaynak, :fazla_dk, :tatil_dk, :tutar_kurus, :kullanici)
         ON CONFLICT (personel_id, yil, ay) DO UPDATE SET
           kaynak = excluded.kaynak, fazla_dk = excluded.fazla_dk, tatil_dk = excluded.tatil_dk,
           tutar_kurus = excluded.tutar_kurus, kullanici = excluded.kullanici,
           zaman = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')`,
        yeni);
      const id = vt.tek<{ id: number }>(
        "SELECT id FROM mesai_onay WHERE personel_id = :p AND yil = :y AND ay = :a",
        { p: pid, y: yil, a: ay })!.id;
      denetle(vt, "mesai_onay", id, eski ? "GÜNCELLE" : "EKLE", eski, yeni);
    }
    return { onaylanan: onayKayitlari.length, toplamKurus };
  });
}

export function mesaiOnayGeriAl(vt: Veritabani, firmaId: number, yil: number, ay: number, personelIdler: number[]): { geriAlinan: number } {
  const tekil = [...new Set(personelIdler)];
  if (!tekil.length) return { geriAlinan: 0 };
  return vt.islem(() => {
    const bordro = bordroGetir(vt, firmaId, yil, ay);
    if (bordro.durum === "KİLİTLİ") throw new Error("Bu ayın bordrosu kilitli; önce kilidi açın");
    const sonSatirlar = new Map(bordro.satirlar.filter((s) => s.istihdamId === null).map((s) => [s.personelId, s]));
    const kayitlar: PuantajKaydi[] = [];
    let geriAlinan = 0;

    for (const pid of tekil) {
      const eski = vt.tek<OnaySatiri>(
        "SELECT o.* FROM mesai_onay o JOIN personel p ON p.id = o.personel_id WHERE p.firma_id = :f AND o.personel_id = :p AND o.yil = :y AND o.ay = :a",
        { f: firmaId, p: pid, y: yil, a: ay });
      if (!eski) continue;
      const bs = sonSatirlar.get(pid);
      if (bs && FM_ODEMESI in bs.puantaj.odemeler) {
        const odemeler = { ...bs.puantaj.odemeler };
        delete odemeler[FM_ODEMESI];
        kayitlar.push({ personelId: pid, istihdamId: null, puantaj: { ...bs.puantaj, odemeler } });
      }
      vt.calistir("DELETE FROM mesai_onay WHERE id = :id", { id: eski.id });
      denetle(vt, "mesai_onay", eski.id, "SİL", eski);
      geriAlinan++;
    }
    if (kayitlar.length) puantajKaydet(vt, firmaId, yil, ay, kayitlar);
    return { geriAlinan };
  });
}

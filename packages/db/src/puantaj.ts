/**
 * Puantaj (Faz 10a-1): PDKS / puantaj Excel'i → ham basım (değişmez) → ay görünümü. Bordroya yazmaz.
 * Dosyayı Python okur (`pdks.oku`); burada önizleme, kişi eşleştirme, yazma ve okuma var.
 */
import { sade } from "./ice-alanlar.js";
import { denetle, ekle, sil } from "./kayitlar.js";
import { lokasyonHariciAdHaritasi, lokasyonKodAnahtari, lokasyonKodHaritasi, type LokasyonTemel } from "./lokasyon.js";
import {
  DUZELTME_KAYNAKLARI, GUN_KODLARI, VARSAYILAN_KURALLAR, YOK_SAYILAN_KODLAR, gunHesapla, type KirpmaKarari, type PuantajKurallari,
} from "./puantaj-hesap.js";
import type {
  PdksAktarim, PdksBicim, PdksEslesmeyenLokasyon, PdksKadroOnerisi, PdksKadroTasimaGirdi, PdksKayit, PdksOnizleme,
  PdksSablon, PdksSonuc, PdksVeri, PuantajAyi, PuantajAyKisi, PuantajDuzeltme, PuantajGun, PuantajKisiGun,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const KURAL_ANAHTARI = "puantaj.kurallar";

export function puantajKurallari(vt: Veritabani): PuantajKurallari {
  const r = vt.tek<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = :a", { a: KURAL_ANAHTARI });
  return { ...VARSAYILAN_KURALLAR, ...(r ? (JSON.parse(r.deger) as Partial<PuantajKurallari>) : {}) };
}

export function puantajKurallariKaydet(vt: Veritabani, k: PuantajKurallari): void {
  const temiz = { ...VARSAYILAN_KURALLAR };
  for (const a of Object.keys(temiz) as Array<keyof PuantajKurallari>) {
    const v = k[a];
    if (!Number.isInteger(v) || v < 0 || v > 1440) throw new Error("Puantaj kuralları 0 ile 24 saat arasında olmalı");
    temiz[a] = v;
  }
  if (temiz.kisaMolaEsigiDk > temiz.uzunMolaEsigiDk) throw new Error("Kısa mola eşiği uzun mola eşiğinden büyük olamaz");
  vt.islem(() => {
    const eski = puantajKurallari(vt);
    vt.calistir("INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
      { a: KURAL_ANAHTARI, d: JSON.stringify(temiz) });
    denetle(vt, "ayar", 0, "GÜNCELLE", eski, temiz);
  });
}

/** Ad karşılaştırması: Türkçe küçük harf, tek boşluk. */
const adAnahtari = (s: string) => s.toLocaleLowerCase("tr-TR").split(/\s+/).filter(Boolean).join(" ");

interface KisiSatiri { id: number; sicil: string; personel_id: number | null }
interface BasimSatiri {
  kisi_id: number; tarih: string; giris: string | null; cikis: string | null; kod: string | null;
  lokasyon: string | null; lokasyon_kod: string | null; lokasyon_id: number | null;
}

/** Her kişi-günün geçerli (son aktarılan) basımı. */
const GECERLI = `SELECT b.kisi_id, b.tarih, b.giris, b.cikis, b.kod, b.lokasyon, b.lokasyon_kod, b.lokasyon_id
  FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
  WHERE k.firma_id = :f AND b.tarih BETWEEN :bas AND :son
    AND b.id = (SELECT max(x.id) FROM pdks_basim x WHERE x.kisi_id = b.kisi_id AND x.tarih = b.tarih)`;

export const KADRO_ONERI_GUN_ESIGI = 16;

interface CozulmusLokasyon {
  lokasyonId: number | null;
  lokasyonKod: string | null;
  lokasyonAd: string | null;
  eslesmeyenKod: string | null;
  eslesmeyenKaynak?: "KOD" | "AD";
}

function lokasyonAdHaritasi(lokHarita: Map<string, LokasyonTemel>): Map<string, LokasyonTemel | null> {
  const adHarita = new Map<string, LokasyonTemel | null>();
  for (const l of lokHarita.values()) {
    const anahtar = sade(l.ad);
    if (!anahtar) continue;
    const mevcut = adHarita.get(anahtar);
    if (mevcut === undefined) {
      adHarita.set(anahtar, l);
    } else if (mevcut !== null && mevcut.id !== l.id) {
      adHarita.set(anahtar, null);
    }
  }
  return adHarita;
}

/**
 * Lokasyon çözümleme:
 * - `hariciHarita` verilirse (Lokasyon İsmiyle Eşleştirerek Al), önce harici isim -> ortak lokasyon bakılır.
 * - Sonra ortak `kod` (`lokasyonKod`) ve `hamAd` içindeki kod denenir.
 * - `hariciHarita` aktifken kod bulunamazsa benzersiz ortak lokasyon adına (`adHarita`) bakılır.
 */
function lokasyonCoz(
  harita: Map<string, LokasyonTemel>,
  k: PdksKayit,
  hariciHarita: Map<string, LokasyonTemel> | null = null,
  adHarita: Map<string, LokasyonTemel | null> | null = null,
): CozulmusLokasyon {
  const hamKod = k.lokasyonKod?.trim() || null;
  const hamAd = k.lokasyon?.trim() || null;
  if (hariciHarita) {
    if (hamAd) {
      const es = hariciHarita.get(sade(hamAd));
      if (es) {
        return { lokasyonId: es.id, lokasyonKod: es.kod, lokasyonAd: es.ad, eslesmeyenKod: null };
      }
    }
    if (hamKod) {
      const es = harita.get(lokasyonKodAnahtari(hamKod));
      if (es) {
        return { lokasyonId: es.id, lokasyonKod: es.kod, lokasyonAd: es.ad, eslesmeyenKod: null };
      }
    }
    if (hamAd) {
      const tam = harita.get(lokasyonKodAnahtari(hamAd));
      if (tam) return { lokasyonId: tam.id, lokasyonKod: tam.kod, lokasyonAd: tam.ad, eslesmeyenKod: null };
      if (adHarita) {
        const adEs = adHarita.get(sade(hamAd));
        if (adEs) return { lokasyonId: adEs.id, lokasyonKod: adEs.kod, lokasyonAd: adEs.ad, eslesmeyenKod: null };
      }
      return { lokasyonId: null, lokasyonKod: hamKod, lokasyonAd: hamAd, eslesmeyenKod: hamAd, eslesmeyenKaynak: "AD" };
    }
    if (hamKod) {
      return { lokasyonId: null, lokasyonKod: hamKod, lokasyonAd: null, eslesmeyenKod: hamKod, eslesmeyenKaynak: "KOD" };
    }
    return { lokasyonId: null, lokasyonKod: null, lokasyonAd: null, eslesmeyenKod: null };
  }
  if (hamKod) {
    const bulunan = harita.get(lokasyonKodAnahtari(hamKod));
    if (bulunan) {
      return { lokasyonId: bulunan.id, lokasyonKod: bulunan.kod, lokasyonAd: bulunan.ad, eslesmeyenKod: null };
    }
    return { lokasyonId: null, lokasyonKod: hamKod, lokasyonAd: hamAd, eslesmeyenKod: hamKod, eslesmeyenKaynak: "KOD" };
  }
  if (hamAd) {
    const tam = harita.get(lokasyonKodAnahtari(hamAd));
    if (tam) return { lokasyonId: tam.id, lokasyonKod: tam.kod, lokasyonAd: tam.ad, eslesmeyenKod: null };
    const ilk = hamAd.split(/\s+/)[0] ?? "";
    if (ilk && ilk !== hamAd) {
      const onek = harita.get(lokasyonKodAnahtari(ilk));
      if (onek) return { lokasyonId: onek.id, lokasyonKod: onek.kod, lokasyonAd: onek.ad, eslesmeyenKod: null };
    }
  }
  return { lokasyonId: null, lokasyonKod: null, lokasyonAd: hamAd, eslesmeyenKod: null };
}

function eslesmeyenLokasyonlariTopla(
  kayitlar: PdksKayit[],
  lokHarita: Map<string, LokasyonTemel>,
  hariciHarita: Map<string, LokasyonTemel> | null = null,
  adHarita: Map<string, LokasyonTemel | null> | null = null,
): PdksEslesmeyenLokasyon[] {
  const map = new Map<string, { kod: string; ad: string | null; gun: number; kisiler: Set<string>; kaynak: "KOD" | "AD" }>();
  for (const k of kayitlar) {
    const c = lokasyonCoz(lokHarita, k, hariciHarita, adHarita);
    if (!c.eslesmeyenKod) continue;
    const kaynak = c.eslesmeyenKaynak ?? "KOD";
    const key = `${kaynak}|${kaynak === "AD" ? sade(c.eslesmeyenKod) : lokasyonKodAnahtari(c.eslesmeyenKod)}`;
    const e = map.get(key) ?? { kod: c.eslesmeyenKod, ad: c.lokasyonAd, gun: 0, kisiler: new Set(), kaynak };
    e.gun++;
    if (!e.ad && c.lokasyonAd) e.ad = c.lokasyonAd;
    e.kisiler.add(k.sicil);
    map.set(key, e);
  }
  return [...map.values()]
    .map((e) => ({ kod: e.kod, ad: e.ad, gun: e.gun, kisi: e.kisiler.size, kaynak: e.kaynak }))
    .sort((a, b) => b.gun - a.gun || a.kod.localeCompare(b.kod, "tr"));
}

/** Aylık dosyanın sabit lokasyonu. Önizleme ve yazma aynı kararı kullanır. */
function aylikKadroPlani(
  vt: Veritabani, firmaId: number, veri: PdksVeri, tarih: string,
  loklar: Map<string, LokasyonTemel>, harici: Map<string, LokasyonTemel> | null,
) {
  const yerler = new Map<string, CozulmusLokasyon>();
  const aktarilacak = new Map<string, CozulmusLokasyon>();
  const eslesmeyen = new Set<string>();
  let kayitGerekli = false;
  const kartlar = new Map(vt.tum<{ id: number; lokasyon_id: number | null; son: string | null }>(
    `SELECT p.id, p.lokasyon_id,
       (SELECT MAX(h.tarih) FROM personel_gecmis h WHERE h.personel_id=p.id AND h.tur='LOKASYON') AS son
     FROM personel p WHERE p.firma_id=:f`, { f: firmaId }).map(p => [p.id, p]));
  if (veri.bicim === "AYLIK") {
    const adlar = lokasyonAdHaritasi(loklar);
    const sonKayit = new Map(vt.surum < 45 ? [] : vt.tum<{ sicil: string; tarih: string; lokasyon_id: number | null; lokasyon: string }>(
      `SELECT k.sicil, a.tarih, a.lokasyon_id, a.lokasyon FROM pdks_ay_kadro a JOIN pdks_kisi k ON k.id=a.kisi_id
       WHERE k.firma_id=:f ORDER BY a.tarih, a.aktarim_id`, { f: firmaId }).map(a => [a.sicil, a]));
    const gorulen = new Map<string, string>();
    const isimler = harici ?? new Map<string, LokasyonTemel>();
    for (const k of veri.kayitlar) {
      const ad = k.kadroLokasyon?.trim() || null;
      const kod = k.kadroLokasyonKod?.trim() || null;
      if (!ad && !kod) continue;
      const anahtar = JSON.stringify([ad, kod]);
      if (gorulen.get(k.sicil) === anahtar) continue;
      if (gorulen.has(k.sicil)) throw new Error(`Sicil ${k.sicil} için farklı kadro lokasyonları var. Dosyayı kontrol edin.`);
      gorulen.set(k.sicil, anahtar);
      const c = lokasyonCoz(loklar, { ...k, lokasyon: ad, lokasyonKod: kod }, isimler, adlar);
      yerler.set(k.sicil, c);
      if (c.lokasyonId === null) {
        eslesmeyen.add(c.eslesmeyenKod ?? ad ?? kod!);
      }
      const eski = sonKayit.get(k.sicil);
      if (eski && eski.tarih > tarih) continue;
      if (!eski || eski.tarih !== tarih || eski.lokasyon_id !== c.lokasyonId || eski.lokasyon !== (c.lokasyonAd ?? c.lokasyonKod)) kayitGerekli = true;
      aktarilacak.set(k.sicil, c);
    }
  }
  const degisimler = (kisiler: Map<string, number>) => {
    const hedefler = new Map<number, number>();
    for (const [sicil, pid] of kisiler) {
      const kart = kartlar.get(pid);
      const hedef = aktarilacak.get(sicil)?.lokasyonId;
      if (kart && hedef && kart.lokasyon_id !== hedef && (!kart.son || tarih >= kart.son)) hedefler.set(pid, hedef);
    }
    return hedefler;
  };
  return { yerler, aktarilacak, kartlar, degisimler, kayitGerekli, eslesmeyen: [...eslesmeyen] };
}

function kadroOnerileriHesapla(
  vt: Veritabani,
  firmaId: number,
  kayitlar: PdksKayit[],
  sicildenPersonel: Map<string, number>,
  lokHarita: Map<string, LokasyonTemel>,
  hariciHarita: Map<string, LokasyonTemel> | null = null,
  adHarita: Map<string, LokasyonTemel | null> | null = null,
  yeniKadrolar = new Map<number, number>(),
): PdksKadroOnerisi[] {
  if (!kayitlar.length || !sicildenPersonel.size) return [];
  const lokById = new Map<number, LokasyonTemel>();
  for (const l of lokHarita.values()) lokById.set(l.id, l);

  const personeller = new Map(
    vt.tum<{ id: number; ad: string; soyad: string; lokasyon_id: number | null }>(
      "SELECT id, ad, soyad, lokasyon_id FROM personel WHERE firma_id = :f", { f: firmaId },
    ).map((p) => [p.id, p]),
  );

  // (personelId|YYYY-AA) -> lokasyon gün dağılımı
  const sayac = new Map<string, { personelId: number; sicil: string; donem: string; toplamGun: number; loklar: Map<number, { gun: number; ilkTarih: string }> }>();
  for (const k of kayitlar) {
    const pid = sicildenPersonel.get(k.sicil);
    if (!pid || (!k.giris && !k.cikis)) continue;
    const c = lokasyonCoz(lokHarita, k, hariciHarita, adHarita);
    if (c.lokasyonId === null) continue;
    const donem = k.tarih.slice(0, 7);
    const key = `${pid}|${donem}`;
    let rec = sayac.get(key);
    if (!rec) {
      rec = { personelId: pid, sicil: k.sicil, donem, toplamGun: 0, loklar: new Map() };
      sayac.set(key, rec);
    }
    rec.toplamGun++;
    const cur = rec.loklar.get(c.lokasyonId) ?? { gun: 0, ilkTarih: k.tarih };
    cur.gun++;
    if (k.tarih < cur.ilkTarih) cur.ilkTarih = k.tarih;
    rec.loklar.set(c.lokasyonId, cur);
  }

  const oneriler: PdksKadroOnerisi[] = [];
  for (const rec of sayac.values()) {
    const p = personeller.get(rec.personelId);
    if (!p) continue;
    let enCokLokId: number | null = null;
    let enCokGun = 0;
    let ilkTarih = "";
    for (const [lid, info] of rec.loklar) {
      if (info.gun > enCokGun) {
        enCokLokId = lid;
        enCokGun = info.gun;
        ilkTarih = info.ilkTarih;
      }
    }
    const kadroId = yeniKadrolar.get(p.id) ?? p.lokasyon_id;
    if (enCokLokId === null || enCokGun < KADRO_ONERI_GUN_ESIGI || enCokLokId === kadroId) continue;
    const mevcutLok = kadroId ? lokById.get(kadroId) : undefined;
    const hedefLok = lokById.get(enCokLokId);
    if (!hedefLok) continue;
    oneriler.push({
      personelId: p.id,
      personelAd: `${p.ad} ${p.soyad}`,
      sicil: rec.sicil,
      donem: rec.donem,
      mevcutLokasyonId: kadroId,
      mevcutLokasyon: mevcutLok ? mevcutLok.ad : null,
      onerilenLokasyonId: hedefLok.id,
      onerilenLokasyon: hedefLok.ad,
      calisilanGun: enCokGun,
      toplamGun: rec.toplamGun,
      ilkTarih,
    });
  }
  return oneriler.sort((a, b) => a.donem.localeCompare(b.donem) || b.calisilanGun - a.calisilanGun || a.personelAd.localeCompare(b.personelAd, "tr"));
}

const ayniGun = (a: BasimSatiri, k: PdksKayit, lok: CozulmusLokasyon) =>
  a.giris === k.giris && a.cikis === k.cikis && a.kod === k.kod
  && a.lokasyon === (lok.lokasyonAd ?? k.lokasyon) && a.lokasyon_kod === lok.lokasyonKod && a.lokasyon_id === lok.lokasyonId;

function aralik(kayitlar: PdksKayit[]): { bas: string; son: string } {
  if (!kayitlar.length) throw new Error("Sayfada aktarılacak kişi-gün yok");
  let bas = kayitlar[0]!.tarih, son = bas;
  for (const k of kayitlar) {
    if (k.tarih < bas) bas = k.tarih;
    if (k.tarih > son) son = k.tarih;
  }
  return { bas, son };
}

function mevcutDurum(
  vt: Veritabani,
  firmaId: number,
  kayitlar: PdksKayit[],
  lokHarita: Map<string, LokasyonTemel>,
  hariciHarita: Map<string, LokasyonTemel> | null = null,
  adHarita: Map<string, LokasyonTemel | null> | null = null,
) {
  const { bas, son } = aralik(kayitlar);
  const kisiler = new Map(vt.tum<KisiSatiri>("SELECT id, sicil, personel_id FROM pdks_kisi WHERE firma_id = :f", { f: firmaId }).map((k) => [k.sicil, k]));
  const gunler = new Map(vt.tum<BasimSatiri>(GECERLI, { f: firmaId, bas, son }).map((g) => [`${g.kisi_id}|${g.tarih}`, g]));
  const durum = (k: PdksKayit): "yeni" | "degisen" | "ayni" => {
    const kisi = kisiler.get(k.sicil);
    const eski = kisi && gunler.get(`${kisi.id}|${k.tarih}`);
    const lok = lokasyonCoz(lokHarita, k, hariciHarita, adHarita);
    return !eski ? "yeni" : ayniGun(eski, k, lok) ? "ayni" : "degisen";
  };
  return { bas, son, kisiler, durum };
}

/**
 * Ne yazılacağını gösterir. Eşleşme sırası: kayıtlı PDKS eşleşmesi → karttaki sicil no (firmada tek) → firmada ve
 * dosyada tek olan ad-soyad. Ayrıca eşleşmeyen lokasyonları ve kadro taşıma önerilerini raporlar.
 */
export function pdksOnizle(
  vt: Veritabani,
  firmaId: number,
  veri: PdksVeri,
  lokasyonKaynakId?: number | null,
): PdksOnizleme {
  const lokHarita = lokasyonKodHaritasi(vt);
  const hariciHarita = lokasyonKaynakId ? lokasyonHariciAdHaritasi(vt, lokasyonKaynakId) : null;
  const adHarita = hariciHarita ? lokasyonAdHaritasi(lokHarita) : null;
  const m = mevcutDurum(vt, firmaId, veri.kayitlar, lokHarita, hariciHarita, adHarita);
  const plan = aylikKadroPlani(vt, firmaId, veri, m.son, lokHarita, hariciHarita);
  const personeller = vt.tum<{ id: number; ad: string; soyad: string; sicil_no: string | null }>(
    "SELECT id, ad, soyad, sicil_no FROM personel WHERE firma_id = :f ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC", { f: firmaId });
  const adlar = new Map<string, number[]>();
  const siciller = new Map<string, number[]>();
  for (const p of personeller) {
    const a = adAnahtari(`${p.ad} ${p.soyad}`);
    adlar.set(a, [...(adlar.get(a) ?? []), p.id]);
    const s = p.sicil_no?.trim();
    if (s) siciller.set(s, [...(siciller.get(s) ?? []), p.id]);
  }
  const kisiler = new Map<string, PdksOnizleme["kisiler"][number]>();
  const sayac = { yeni: 0, degisen: 0, ayni: 0 };
  for (const k of veri.kayitlar) {
    let x = kisiler.get(k.sicil);
    if (!x) {
      const kayitli = m.kisiler.get(k.sicil);
      const c = veri.bicim === "AYLIK" ? plan.yerler.get(k.sicil) : lokasyonCoz(lokHarita, k, hariciHarita, adHarita);
      const lokEtiket = c?.lokasyonKod ? (c.lokasyonAd ? `${c.lokasyonKod} — ${c.lokasyonAd}` : c.lokasyonKod) : (c?.lokasyonAd ?? null);
      x = { sicil: k.sicil, ad: k.ad ?? k.sicil, lokasyon: lokEtiket, gun: 0, personelId: kayitli?.personel_id ?? null, kaynak: kayitli?.personel_id ? "KAYITLI" : null };
      kisiler.set(k.sicil, x);
    }
    x.gun++;
    sayac[m.durum(k)]++;
  }
  const kullanilan = new Set([...m.kisiler.values()].map((k) => k.personel_id).filter((v): v is number => v !== null));
  const adSayisi = new Map<string, number>();
  for (const x of kisiler.values()) adSayisi.set(adAnahtari(x.ad), (adSayisi.get(adAnahtari(x.ad)) ?? 0) + 1);
  for (const x of kisiler.values()) {
    if (x.personelId) continue;
    const aday = siciller.get(x.sicil.trim());
    if (aday?.length === 1 && !kullanilan.has(aday[0]!)) {
      x.personelId = aday[0]!;
      x.kaynak = "SİCİL";
      kullanilan.add(aday[0]!);
    }
  }
  for (const x of kisiler.values()) {
    if (x.personelId) continue;
    const aday = adlar.get(adAnahtari(x.ad));
    if (aday?.length === 1 && adSayisi.get(adAnahtari(x.ad)) === 1 && !kullanilan.has(aday[0]!)) {
      x.personelId = aday[0]!;
      x.kaynak = "AD";
      kullanilan.add(aday[0]!);
    }
  }
  const sicildenPersonel = new Map<string, number>();
  for (const x of kisiler.values()) {
    if (x.personelId !== null) sicildenPersonel.set(x.sicil, x.personelId);
  }
  const eslesmeyenLokasyonlar = eslesmeyenLokasyonlariTopla(veri.kayitlar, lokHarita, hariciHarita, adHarita);
  // Sadece sabit sütunda geçen bir adı da aynı ekrandan eşleştirebilmek için göster.
  for (const kod of plan.eslesmeyen) {
    if (eslesmeyenLokasyonlar.some(e => sade(e.kod) === sade(kod))) continue;
    const ilgili = [...plan.yerler.values()].filter(c => c.eslesmeyenKod === kod);
    eslesmeyenLokasyonlar.push({ kod, ad: ilgili[0]?.lokasyonAd ?? null, gun: 0, kisi: ilgili.length,
      kaynak: ilgili[0]?.eslesmeyenKaynak ?? "AD" });
  }
  const hedefler = plan.degisimler(sicildenPersonel);
  const kadroOnerileri = kadroOnerileriHesapla(vt, firmaId, veri.kayitlar, sicildenPersonel, lokHarita, hariciHarita, adHarita, hedefler);
  return { ilkTarih: m.bas, sonTarih: m.son, ...sayac, kisiler: [...kisiler.values()], eslesmeyenLokasyonlar, kadroOnerileri,
    kadroDegisen: hedefler.size, kadroKaydiGerekli: plan.kayitGerekli, kadroEslesmeyen: plan.eslesmeyen };
}

function eslesmeDenetle(vt: Veritabani, firmaId: number, personelId: number): void {
  const p = vt.tek<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = :id", { id: personelId });
  if (!p || p.firma_id !== firmaId) throw new Error("Seçilen personel bu firmaya ait değil");
}

/**
 * Tek işlemde yazar. `eslesme`: sicil → personel (null = eşleşmemiş bırak); yalnız eşleşmesi olmayan kişiye uygulanır
 * (kayıtlı eşleşmeyi aktarım değiştirmez). Günlük çalışılan lokasyon `pdks_basim` içinde tutulur; personelin
 * kadro lokasyonu yalnızca aylık dosyanın eşleşen sabit sütunundan güncellenir.
 */
export function pdksUygula(
  vt: Veritabani,
  firmaId: number,
  veri: PdksVeri,
  eslesme: Record<string, number | null>,
  lokasyonKaynakId?: number | null,
): PdksSonuc {
  if (!veri.sayfa || !veri.bicim) throw new Error("Önce bir sayfa seçilmeli");
  return vt.islem(() => {
    const lokHarita = lokasyonKodHaritasi(vt);
    const hariciHarita = lokasyonKaynakId ? lokasyonHariciAdHaritasi(vt, lokasyonKaynakId) : null;
    const adHarita = hariciHarita ? lokasyonAdHaritasi(lokHarita) : null;
    const m = mevcutDurum(vt, firmaId, veri.kayitlar, lokHarita, hariciHarita, adHarita);
    const plan = aylikKadroPlani(vt, firmaId, veri, m.son, lokHarita, hariciHarita);
    const sayac = { yeni: 0, degisen: 0, ayni: 0 };
    for (const k of veri.kayitlar) sayac[m.durum(k)]++;
    const aktarimId = vt.calistir(
      `INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni)
       VALUES (:f, :d, :s, :b, :k, :bas, :son, :yeni, :degisen, :ayni)`,
      { f: firmaId, d: veri.dosya, s: veri.sayfa!, b: veri.bicim!, k: vt.kullanici, bas: m.bas, son: m.son, ...sayac },
    ).sonId;

    const kisiIdleri = new Map<string, number>();
    const sonBilgi = new Map<string, PdksKayit>();
    for (const k of veri.kayitlar) {
      const o = sonBilgi.get(k.sicil);
      if (!o || k.tarih >= o.tarih) sonBilgi.set(k.sicil, k);
    }
    const dolu = new Set(vt.tum<{ p: number }>("SELECT personel_id AS p FROM pdks_kisi WHERE personel_id IS NOT NULL").map((r) => r.p));
    let eslesen = 0;
    const sicildenPersonel = new Map<string, number>();
    for (const [sicil, k] of sonBilgi) {
      const mevcut = m.kisiler.get(sicil);
      let personelId = mevcut?.personel_id ?? null;
      const secilen = eslesme[sicil] ?? null;
      if (personelId === null && secilen !== null) {
        eslesmeDenetle(vt, firmaId, secilen);
        if (dolu.has(secilen)) throw new Error(`Aynı personel iki PDKS siciline eşleştirilemez (sicil ${sicil})`);
        dolu.add(secilen);
        personelId = secilen;
      }
      if (personelId !== null) {
        eslesen++;
        sicildenPersonel.set(sicil, personelId);
      }
      const lok = veri.bicim === "AYLIK" && plan.yerler.has(sicil)
        ? plan.aktarilacak.get(sicil) : lokasyonCoz(lokHarita, k, hariciHarita, adHarita);
      const p = { ad: k.ad ?? sicil, l: lok?.lokasyonAd ?? lok?.lokasyonKod ?? null, lk: lok?.lokasyonKod ?? null, lid: lok?.lokasyonId ?? null, g: k.gorev ?? null, p: personelId };
      if (mevcut) {
        vt.calistir(`UPDATE pdks_kisi SET ad = :ad, lokasyon = coalesce(:l, lokasyon), lokasyon_kod = coalesce(:lk, lokasyon_kod),
          lokasyon_id = coalesce(:lid, lokasyon_id), gorev = coalesce(:g, gorev), personel_id = :p,
          guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id`, { ...p, id: mevcut.id });
        kisiIdleri.set(sicil, mevcut.id);
      } else {
        kisiIdleri.set(sicil, vt.calistir(
          "INSERT INTO pdks_kisi (firma_id, sicil, ad, lokasyon, lokasyon_kod, lokasyon_id, gorev, personel_id) VALUES (:f, :s, :ad, :l, :lk, :lid, :g, :p)",
          { ...p, f: firmaId, s: sicil }).sonId);
      }
    }
    const hedefler = plan.degisimler(sicildenPersonel);
    for (const [sicil, yer] of plan.aktarilacak) {
      const hedef = yer.lokasyonId;
      const pid = sicildenPersonel.get(sicil);
      let gecmisId: number | null = null;
      if (pid && hedef && hedefler.has(pid)) {
        pdksKadroTasi(vt, firmaId, [{ personelId: pid, lokasyonId: hedef, tarih: m.son,
          aciklama: `Aylık puantaj kadro lokasyonu · ${veri.dosya}` }]);
        gecmisId = vt.tek<{ id: number }>("SELECT id FROM personel_gecmis WHERE personel_id=:p AND tur='LOKASYON' ORDER BY id DESC LIMIT 1", { p: pid })!.id;
      }
      vt.calistir(`INSERT INTO pdks_ay_kadro (aktarim_id,kisi_id,tarih,lokasyon_id,lokasyon,eski_lokasyon_id,gecmis_id,gecmis_son_id)
        VALUES (:a,:k,:t,:l,:ad,:e,:g,(SELECT COALESCE(MAX(id),0) FROM personel_gecmis))`, { a: aktarimId, k: kisiIdleri.get(sicil)!, t: m.son, l: hedef, ad: yer.lokasyonAd ?? yer.lokasyonKod,
        e: pid ? plan.kartlar.get(pid)?.lokasyon_id ?? null : null, g: gecmisId });
    }
    const ekleBasim = vt.db.prepare(
      "INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, kod, lokasyon, lokasyon_kod, lokasyon_id, aktarim_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const k of veri.kayitlar) {
      if (m.durum(k) !== "ayni") {
        const lok = lokasyonCoz(lokHarita, k, hariciHarita, adHarita);
        ekleBasim.run(kisiIdleri.get(k.sicil)!, k.tarih, k.giris, k.cikis, k.kod, lok.lokasyonAd ?? k.lokasyon, lok.lokasyonKod, lok.lokasyonId, aktarimId);
      }
    }
    const eslesmeyenLokasyonSayisi = eslesmeyenLokasyonlariTopla(veri.kayitlar, lokHarita, hariciHarita, adHarita).length;
    const kadroOnerileri = kadroOnerileriHesapla(vt, firmaId, veri.kayitlar, sicildenPersonel, lokHarita, hariciHarita, adHarita);
    denetle(vt, "pdks_aktarim", aktarimId, "EKLE", undefined, { dosya: veri.dosya, sayfa: veri.sayfa, ...sayac, eslesmeyenLokasyonSayisi, lokasyonDegisen: hedefler.size, kadroOneriSayisi: kadroOnerileri.length });
    return { aktarimId, ...sayac, kisi: sonBilgi.size, eslesen, lokasyonDegisen: hedefler.size, eslesmeyenLokasyonSayisi, kadroOnerileri };
  });
}

/**
 * Kullanıcının onayladığı Norm Kadro Lokasyonu taşımalarını tarihli `personel_gecmis` kaydıyla uygular.
 * Hedef lokasyon 4 firma genelinde ortak katalogdan seçilebilir; geçmiş tarihli taşıma güncel kadroyu geri almaz.
 */
export function pdksKadroTasi(vt: Veritabani, firmaId: number, tasimalar: PdksKadroTasimaGirdi[]): { tasinan: number } {
  if (!tasimalar.length) return { tasinan: 0 };
  return vt.islem(() => {
    let tasinan = 0;
    for (const t of tasimalar) {
      tarihDenetle(t.tarih);
      const p = vt.tek<{ id: number; firma_id: number; lokasyon_id: number | null }>(
        "SELECT id, firma_id, lokasyon_id FROM personel WHERE id = :id", { id: t.personelId },
      );
      if (!p || p.firma_id !== firmaId) throw new Error("Seçilen personel bu firmaya ait değil");
      const hedef = vt.tek<{ id: number; kod: string; ad: string }>(
        "SELECT id, kod, ad FROM lokasyon WHERE id = :id", { id: t.lokasyonId },
      );
      if (!hedef) throw new Error("Hedef lokasyon bulunamadı");
      const eski = p.lokasyon_id
        ? vt.tek<{ kod: string; ad: string }>("SELECT kod, ad FROM lokasyon WHERE id = :id", { id: p.lokasyon_id })
        : undefined;
      ekle(vt, "personel_gecmis", {
        personel_id: p.id,
        tarih: t.tarih,
        tur: "LOKASYON",
        eski_deger: eski ? eski.ad : null,
        yeni_deger: hedef.ad,
        lokasyon_id: hedef.id,
        kaynak: "PUANTAJ",
        aciklama: t.aciklama?.trim() || "Fiili çalışma önerisiyle kadro taşıma",
        kullanici: vt.kullanici,
      });
      const enSon = vt.tek<{ tarih: string }>(
        "SELECT tarih FROM personel_gecmis WHERE personel_id = :p AND tur = 'LOKASYON' ORDER BY tarih DESC, id DESC LIMIT 1",
        { p: p.id },
      );
      if (!enSon || t.tarih >= enSon.tarih) {
        vt.calistir(
          "UPDATE personel SET lokasyon_id = :l, guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id",
          { l: hedef.id, id: p.id },
        );
      }
      denetle(vt, "personel", p.id, "GÜNCELLE", { lokasyon_id: p.lokasyon_id }, { lokasyon_id: hedef.id, tarih: t.tarih, kaynak: "PUANTAJ" });
      tasinan++;
    }
    return { tasinan };
  });
}

export function puantajDonemleri(vt: Veritabani, firmaId: number): string[] {
  return vt.tum<{ d: string }>(
    "SELECT DISTINCT substr(b.tarih, 1, 7) AS d FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id WHERE k.firma_id = :f ORDER BY d",
    { f: firmaId }).map((r) => r.d);
}

interface DuzeltmeSatiri {
  kisi_id: number; tarih: string; giris: string | null; cikis: string | null; kod: string | null;
  ham_giris: string | null; ham_cikis: string | null; ham_kod: string | null;
  kaynak: PuantajDuzeltme["kaynak"]; bildiren: string | null; aciklama: string; zaman: string; kullanici: string;
}

/** Firmanın [bas, son] aralığındaki geçerli kişi-günleri: ham basım, üstüne düzeltme ve kırpma kararı. Anahtar "kisiId|tarih". */
function etkinGunler(vt: Veritabani, firmaId: number, bas: string, son: string): Map<string, PuantajGun> {
  const p = { f: firmaId, bas, son };
  const gunler = new Map<string, PuantajGun>();
  const hamlar = new Map<string, BasimSatiri>();
  const kodu = (k: string | null) => (k && YOK_SAYILAN_KODLAR.has(k) ? null : k);
  for (const s of vt.tum<BasimSatiri>(GECERLI, p)) {
    const anahtar = `${s.kisi_id}|${s.tarih}`;
    hamlar.set(anahtar, s);
    const kod = kodu(s.kod);
    if (s.kod && !kod && !s.giris && !s.cikis) continue;
    gunler.set(anahtar, { giris: s.giris, cikis: s.cikis, kod, lokasyon: s.lokasyon, kirpma: null, duzeltme: null });
  }
  const aralikta = "JOIN pdks_kisi k ON k.id = x.kisi_id WHERE k.firma_id = :f AND x.tarih BETWEEN :bas AND :son";
  for (const d of vt.tum<DuzeltmeSatiri>(`SELECT x.* FROM pdks_duzeltme x ${aralikta}`, p)) {
    const anahtar = `${d.kisi_id}|${d.tarih}`;
    const ham = hamlar.get(anahtar);
    gunler.set(anahtar, {
      giris: d.giris, cikis: d.cikis, kod: d.kod, lokasyon: ham?.lokasyon ?? null, kirpma: null,
      duzeltme: {
        kaynak: d.kaynak, bildiren: d.bildiren, aciklama: d.aciklama, zaman: d.zaman, kullanici: d.kullanici,
        ham: { giris: d.ham_giris, cikis: d.ham_cikis, kod: d.ham_kod },
        hamDegisti: (ham?.giris ?? null) !== d.ham_giris || (ham?.cikis ?? null) !== d.ham_cikis || (ham?.kod ?? null) !== d.ham_kod,
      },
    });
  }
  for (const k of vt.tum<{ kisi_id: number; tarih: string; karar: KirpmaKarari; giris: string; cikis: string }>(
    `SELECT x.* FROM pdks_kirpma x ${aralikta}`, p)) {
    const g = gunler.get(`${k.kisi_id}|${k.tarih}`);
    if (g && g.giris === k.giris && g.cikis === k.cikis) g.kirpma = k.karar;
  }
  return gunler;
}

export function puantajAyi(vt: Veritabani, firmaId: number, yil: number, ay: number): PuantajAyi {
  const gunSayisi = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const onEk = `${yil}-${String(ay).padStart(2, "0")}`;
  const kisiler = new Map<number, PuantajAyKisi>(vt.tum<{
    id: number; sicil: string; ad: string; lokasyon: string | null; gorev: string | null; personel_id: number | null; personel_ad: string | null; sube_ad: string | null; kart_lokasyon_ad: string | null;
  }>(`SELECT k.id, k.sicil, k.ad, k.lokasyon, k.gorev, k.personel_id, p.ad || ' ' || p.soyad AS personel_ad, s.ad AS sube_ad, l.ad AS kart_lokasyon_ad
      FROM pdks_kisi k LEFT JOIN personel p ON p.id = k.personel_id LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id WHERE k.firma_id = :f`, { f: firmaId })
    .map((k) => [k.id, {
      kisiId: k.id, sicil: k.sicil, ad: k.ad, lokasyon: k.lokasyon, gorev: k.gorev, personelId: k.personel_id, personelAd: k.personel_ad, subeAd: k.sube_ad, kartLokasyonAd: k.kart_lokasyon_ad,
      gunler: new Array(gunSayisi).fill(null),
    }]));
  const dolu = new Set<number>();
  const sonLokasyon = new Map<number, { tarih: string; lokasyon: string }>();
  for (const [anahtar, g] of etkinGunler(vt, firmaId, `${onEk}-01`, `${onEk}-${gunSayisi}`)) {
    const [kimlik, tarih] = anahtar.split("|") as [string, string];
    const kisiId = Number(kimlik);
    kisiler.get(kisiId)!.gunler[Number(tarih.slice(8)) - 1] = g;
    dolu.add(kisiId);
    const o = sonLokasyon.get(kisiId);
    if (g.lokasyon && !["0", "-", "?"].includes(g.lokasyon) && (!o || tarih > o.tarih)) sonLokasyon.set(kisiId, { tarih, lokasyon: g.lokasyon });
  }
  // Aynı ayda son aktarılan kadro ve varsa onu izleyen elle onaylı rotasyon.
  const kadro = new Map<number, string>();
  if (vt.surum >= 45) {
    const satirlar = vt.tum<{ kisi_id: number; ad: string }>(
      `SELECT a.kisi_id, coalesce(l.ad, a.lokasyon) AS ad FROM pdks_ay_kadro a JOIN pdks_kisi k ON k.id=a.kisi_id
       LEFT JOIN lokasyon l ON l.id=coalesce((
         SELECT h.lokasyon_id FROM personel_gecmis h
         WHERE h.personel_id=k.personel_id AND h.tur='LOKASYON' AND h.tarih BETWEEN a.tarih AND :son
           AND (h.tarih>a.tarih
             OR (a.gecmis_son_id IS NOT NULL AND h.id>a.gecmis_son_id)
             OR (a.gecmis_son_id IS NULL AND (h.id>=a.gecmis_id OR h.zaman>=(SELECT zaman FROM pdks_aktarim WHERE id=a.aktarim_id))))
         ORDER BY h.tarih DESC,h.id DESC LIMIT 1), a.lokasyon_id)
       WHERE k.firma_id=:f AND a.tarih BETWEEN :bas AND :son ORDER BY a.tarih,a.aktarim_id`,
      { f: firmaId, bas: `${onEk}-01`, son: `${onEk}-${gunSayisi}` });
    for (const r of satirlar) kadro.set(r.kisi_id, r.ad);
  }
  const liste = [...kisiler.values()].filter((k) => dolu.has(k.kisiId))
    .map((k) => ({ ...k, lokasyon: kadro.get(k.kisiId) ?? sonLokasyon.get(k.kisiId)?.lokasyon ?? k.lokasyon }))
    .sort((a, b) => (a.lokasyon ?? "").localeCompare(b.lokasyon ?? "", "tr") || a.ad.localeCompare(b.ad, "tr"));
  return { yil, ay, gunSayisi, kisiler: liste, kurallar: puantajKurallari(vt), donemler: puantajDonemleri(vt, firmaId) };
}

function kisiDenetle(vt: Veritabani, firmaId: number, kisiId: number): void {
  const k = vt.tek<{ firma_id: number }>("SELECT firma_id FROM pdks_kisi WHERE id = :id", { id: kisiId });
  if (!k || k.firma_id !== firmaId) throw new Error("PDKS kişisi bu firmada bulunamadı");
}

function tarihDenetle(tarih: string): void {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(tarih) ? new Date(`${tarih}T00:00:00Z`) : null;
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== tarih) throw new Error("Geçersiz tarih");
}

const duzeltmeOku = (vt: Veritabani, kisiId: number, tarih: string) =>
  vt.tek<DuzeltmeSatiri>("SELECT * FROM pdks_duzeltme WHERE kisi_id = :k AND tarih = :t", { k: kisiId, t: tarih });

/** Günü nedeniyle düzeltir (basımı olmayan gün de olabilir). Aynı güne ikinci düzeltme öncekinin yerine geçer; eskisi denetim izinde kalır. */
export function puantajDuzelt(vt: Veritabani, firmaId: number, d: PuantajDuzeltme): void {
  const bos = (s: string | null) => (s?.trim() ? s.trim() : null);
  const giris = bos(d.giris), cikis = bos(d.cikis), kod = bos(d.kod), aciklama = bos(d.aciklama);
  for (const s of [giris, cikis]) if (s && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new Error("Saat SS:DD biçiminde olmalı (ör. 09:30)");
  if (kod && !(kod in GUN_KODLARI)) throw new Error("Bilinmeyen gün kodu");
  if (!giris && !cikis && !kod) throw new Error("Giriş, çıkış ya da gün kodu girin");
  if (!DUZELTME_KAYNAKLARI.includes(d.kaynak)) throw new Error("Bilginin kaynağını seçin");
  if (!aciklama) throw new Error("Düzeltme nedeni yazın");
  tarihDenetle(d.tarih);
  vt.islem(() => {
    kisiDenetle(vt, firmaId, d.kisiId);
    const eski = duzeltmeOku(vt, d.kisiId, d.tarih);
    const ham = vt.tek<BasimSatiri>("SELECT * FROM pdks_basim WHERE kisi_id = :k AND tarih = :t ORDER BY id DESC LIMIT 1", { k: d.kisiId, t: d.tarih });
    const yeni = {
      kisi_id: d.kisiId, tarih: d.tarih, giris, cikis, kod, ham_giris: ham?.giris ?? null, ham_cikis: ham?.cikis ?? null, ham_kod: ham?.kod ?? null,
      kaynak: d.kaynak, bildiren: bos(d.bildiren), aciklama, kullanici: vt.kullanici,
    };
    vt.calistir("DELETE FROM pdks_duzeltme WHERE kisi_id = :k AND tarih = :t", { k: d.kisiId, t: d.tarih });
    const id = vt.calistir(
      `INSERT INTO pdks_duzeltme (kisi_id, tarih, giris, cikis, kod, ham_giris, ham_cikis, ham_kod, kaynak, bildiren, aciklama, kullanici)
       VALUES (:kisi_id, :tarih, :giris, :cikis, :kod, :ham_giris, :ham_cikis, :ham_kod, :kaynak, :bildiren, :aciklama, :kullanici)`, yeni).sonId;
    denetle(vt, "pdks_duzeltme", id, eski ? "GÜNCELLE" : "EKLE", eski, yeni);
  });
}

/** Düzeltmeyi kaldırır: gün ham kayda döner. */
export function puantajDuzeltmeSil(vt: Veritabani, firmaId: number, kisiId: number, tarih: string): void {
  vt.islem(() => {
    kisiDenetle(vt, firmaId, kisiId);
    const eski = duzeltmeOku(vt, kisiId, tarih);
    if (!eski) return;
    vt.calistir("DELETE FROM pdks_duzeltme WHERE kisi_id = :k AND tarih = :t", { k: kisiId, t: tarih });
    denetle(vt, "pdks_duzeltme", kisiId, "SİL", eski);
  });
}

/** Günlük kırpma kararı, bir ya da çok gün için tek işlemde (null = kararı geri al). Yazılan gün sayısını döndürür. */
export function puantajKirpmaKarar(vt: Veritabani, firmaId: number, gunler: PuantajKisiGun[], karar: KirpmaKarari | null): number {
  if (!gunler.length) return 0;
  if (karar !== null && karar !== "ONAY" && karar !== "RET") throw new Error("Geçersiz karar");
  return vt.islem(() => {
    for (const g of gunler) tarihDenetle(g.tarih);
    for (const id of new Set(gunler.map((g) => g.kisiId))) kisiDenetle(vt, firmaId, id);
    const tarihler = gunler.map((g) => g.tarih).sort();
    const etkin = etkinGunler(vt, firmaId, tarihler[0]!, tarihler.at(-1)!);
    const kurallar = puantajKurallari(vt);
    let n = 0;
    for (const g of gunler) {
      const p = { k: g.kisiId, t: g.tarih };
      if (karar === null) {
        n += vt.calistir("DELETE FROM pdks_kirpma WHERE kisi_id = :k AND tarih = :t", p).degisen;
        continue;
      }
      const e = etkin.get(`${g.kisiId}|${g.tarih}`);
      const fark = e ? gunHesapla(e, kurallar).kirpFarkDk : 0;
      if (!e || fark <= 0) throw new Error(`${g.tarih} gününde kırpılacak süre yok`);
      vt.calistir(
        `INSERT INTO pdks_kirpma (kisi_id, tarih, karar, giris, cikis, kullanici) VALUES (:k, :t, :karar, :giris, :cikis, :u)
         ON CONFLICT (kisi_id, tarih) DO UPDATE SET karar = excluded.karar, giris = excluded.giris, cikis = excluded.cikis,
           kullanici = excluded.kullanici, zaman = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')`,
        { ...p, karar, giris: e.giris!, cikis: e.cikis!, u: vt.kullanici });
      n++;
    }
    denetle(vt, "pdks_kirpma", gunler[0]!.kisiId, karar === null ? "SİL" : "GÜNCELLE", undefined,
      { karar, adet: n, ilkTarih: tarihler[0], sonTarih: tarihler.at(-1), gunler: gunler.map((g) => `${g.kisiId}:${g.tarih}`) });
    return n;
  });
}

export function pdksEslestir(vt: Veritabani, kisiId: number, personelId: number | null): void {
  vt.islem(() => {
    const k = vt.tek<{ firma_id: number; personel_id: number | null }>("SELECT firma_id, personel_id FROM pdks_kisi WHERE id = :id", { id: kisiId });
    if (!k) throw new Error("PDKS kişisi bulunamadı");
    if (personelId !== null) {
      eslesmeDenetle(vt, k.firma_id, personelId);
      const diger = vt.tek<{ sicil: string }>("SELECT sicil FROM pdks_kisi WHERE personel_id = :p AND id <> :id", { p: personelId, id: kisiId });
      if (diger) throw new Error(`Bu personel zaten ${diger.sicil} sicil numarasıyla eşleştirilmiş`);
    }
    vt.calistir("UPDATE pdks_kisi SET personel_id = :p WHERE id = :id", { p: personelId, id: kisiId });
    denetle(vt, "pdks_kisi", kisiId, "GÜNCELLE", { personel_id: k.personel_id }, { personel_id: personelId });
  });
}

export function pdksAktarimlar(vt: Veritabani, firmaId: number): PdksAktarim[] {
  return vt.tum<PdksAktarim>("SELECT * FROM pdks_aktarim WHERE firma_id = :f ORDER BY id DESC", { f: firmaId });
}

/** Aktarımı geri alır: onun eklediği basımlar silinir (önceki hal geçerli olur); basımı kalmayan eşleşmemiş kişi de silinir. */
export function pdksAktarimSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const a = vt.tek<PdksAktarim>("SELECT * FROM pdks_aktarim WHERE id = :id", { id });
    if (!a) return;
    // Yalnızca bu aktarımın hâlâ geçerli kadro değişikliklerini geri al.
    const degisimler = vt.tum<{ pid: number; eski: number | null; yeni: number; gecmis: number }>(
      `SELECT h.personel_id AS pid, a.eski_lokasyon_id AS eski, a.lokasyon_id AS yeni, h.id AS gecmis
       FROM pdks_ay_kadro a JOIN personel_gecmis h ON h.id=a.gecmis_id
       JOIN personel p ON p.id=h.personel_id AND p.lokasyon_id=a.lokasyon_id
       WHERE a.aktarim_id=:id AND h.id=(SELECT id FROM personel_gecmis
         WHERE personel_id=p.id AND tur='LOKASYON' ORDER BY tarih DESC,id DESC LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM pdks_ay_kadro b WHERE b.kisi_id=a.kisi_id AND b.aktarim_id>a.aktarim_id)`,
      { id });
    for (const d of degisimler) {
      vt.calistir("UPDATE personel SET lokasyon_id=:l, guncelleme=strftime('%Y-%m-%dT%H:%M:%f','now','localtime') WHERE id=:p",
        { l: d.eski, p: d.pid });
      sil(vt, "personel_gecmis", d.gecmis);
      denetle(vt, "personel", d.pid, "GÜNCELLE", { lokasyon_id: d.yeni }, { lokasyon_id: d.eski, geriAlinanAktarim: id });
    }
    vt.calistir("DELETE FROM pdks_aktarim WHERE id = :id", { id });
    vt.calistir(`DELETE FROM pdks_kisi WHERE firma_id = :f AND personel_id IS NULL AND id NOT IN (SELECT kisi_id FROM pdks_basim)
      AND id NOT IN (SELECT kisi_id FROM pdks_duzeltme)`, { f: a.firma_id });
    denetle(vt, "pdks_aktarim", id, "SİL", a);
  });
}

/* ---------------- Kayıtlı PDKS sütun eşleştirmeleri (ayar tablosu) ---------------- */

const PDKS_SABLON_ANAHTARI = "pdks_aktarim_eslesmeleri";

export function pdksSablonListe(vt: Veritabani): PdksSablon[] {
  const r = vt.tek<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = :a", { a: PDKS_SABLON_ANAHTARI });
  return r ? (JSON.parse(r.deger) as PdksSablon[]) : [];
}

function pdksSablonYaz(vt: Veritabani, liste: PdksSablon[]) {
  vt.calistir(
    "INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
    { a: PDKS_SABLON_ANAHTARI, d: JSON.stringify(liste) },
  );
}

/** Aynı biçim ve adla kayıtlı PDKS eşleştirmesinin üzerine yazar. */
export function pdksSablonKaydet(vt: Veritabani, s: PdksSablon): void {
  const ad = s.ad.trim();
  if (!ad) throw new Error("Eşleştirme adı boş olamaz");
  vt.islem(() => pdksSablonYaz(vt, [...pdksSablonListe(vt).filter((x) => !(x.bicim === s.bicim && x.ad === ad)), { ...s, ad }]));
}

export function pdksSablonSil(vt: Veritabani, bicim: PdksBicim, ad: string): void {
  vt.islem(() => pdksSablonYaz(vt, pdksSablonListe(vt).filter((x) => !(x.bicim === bicim && x.ad === ad))));
}

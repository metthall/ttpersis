/**
 * Ortak Lokasyon Kataloğu (4 firma arası tekil kod), Lokasyon Tipleri, Gruplamalı/Bölgesel
 * hiyerarşi ve dönemsel kadro lokasyonu sorguları.
 */
import { sade } from "./ice-alanlar.js";
import { denetle } from "./kayitlar.js";
import type {
  LokasyonEslesmeExcelSonuc, LokasyonEslesmeSatiri, LokasyonEslesmeTablosu,
  LokasyonGrupDetay, LokasyonGrupGirdi, LokasyonKatalogSatiri, LokasyonKaynak, LokasyonTipi, LokasyonTipiGirdi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

/** Lokasyon kodu karşılaştırma anahtarı: baştaki/sondaki boşluklar atılır, Türkçe büyük harfe çevrilir. */
export function lokasyonKodAnahtari(kod: string): string {
  return kod.trim().toLocaleUpperCase("tr-TR");
}

export interface LokasyonTemel {
  id: number;
  firma_id: number;
  kod: string;
  ad: string;
}

/** Tüm firmalardaki lokasyonları `lokasyonKodAnahtari(kod)` anahtarıyla haritalar. */
export function lokasyonKodHaritasi(vt: Veritabani): Map<string, LokasyonTemel> {
  const harita = new Map<string, LokasyonTemel>();
  for (const l of vt.tum<LokasyonTemel>("SELECT id, firma_id, kod, ad FROM lokasyon ORDER BY id")) {
    const k = lokasyonKodAnahtari(l.kod);
    if (k && !harita.has(k)) harita.set(k, l);
  }
  return harita;
}

/** Tüm firmaların ortak lokasyon kataloğu (firma kodu ve grup üyelikleriyle). */
export function lokasyonKatalogu(vt: Veritabani): LokasyonKatalogSatiri[] {
  const satirlar = vt.tum<Omit<LokasyonKatalogSatiri, "gruplar">>(
    `SELECT l.id, l.firma_id, f.kod AS firmaKod, l.kod, l.ad, l.birim, l.konsept, l.kategori,
            l.bolge, l.derece, l.il, l.m2, l.norm_kadro, l.durum, l.adres, l.aktif
     FROM lokasyon l
     JOIN firma f ON f.id = l.firma_id
     ORDER BY l.kod, l.id`,
  );
  const uyelikler = vt.tum<{
    lokasyon_id: number; grup_id: number; tip_id: number; tip_ad: string; grup_kod: string; grup_ad: string;
  }>(
    `SELECT u.lokasyon_id, g.id AS grup_id, g.tip_id, t.ad AS tip_ad, g.kod AS grup_kod, g.ad AS grup_ad
     FROM lokasyon_grup_uye u
     JOIN lokasyon_grup g ON g.id = u.grup_id
     JOIN lokasyon_tipi t ON t.id = g.tip_id
     ORDER BY t.sira, t.ad, g.kod`,
  );
  const grupHarita = new Map<number, LokasyonKatalogSatiri["gruplar"]>();
  for (const u of uyelikler) {
    const liste = grupHarita.get(u.lokasyon_id) ?? [];
    liste.push({
      grupId: u.grup_id,
      tipId: u.tip_id,
      tipAd: u.tip_ad,
      grupKod: u.grup_kod,
      grupAd: u.grup_ad,
    });
    grupHarita.set(u.lokasyon_id, liste);
  }
  return satirlar.map((s) => ({ ...s, gruplar: grupHarita.get(s.id) ?? [] }));
}

/* ---------------- Lokasyon Tipleri ---------------- */

export function lokasyonTipListe(vt: Veritabani): LokasyonTipi[] {
  return vt.tum<LokasyonTipi>("SELECT * FROM lokasyon_tipi ORDER BY sira, ad, id");
}

export function lokasyonTipKaydet(vt: Veritabani, girdi: LokasyonTipiGirdi, id?: number): number {
  const kod = girdi.kod.trim().toLocaleUpperCase("tr-TR");
  const ad = girdi.ad.trim();
  if (!kod) throw new Error("Lokasyon tipi kodu boş olamaz");
  if (!ad) throw new Error("Lokasyon tipi adı boş olamaz");
  return vt.islem(() => {
    const eski = id ? vt.tek<LokasyonTipi>("SELECT * FROM lokasyon_tipi WHERE id = :id", { id }) : undefined;
    if (id && !eski) throw new Error("Lokasyon tipi bulunamadı");
    if (eski?.sistem === 1 && kod !== eski.kod) throw new Error("Sistem lokasyon tipinin kodu değiştirilemez");
    const gruplamali = eski?.sistem === 1 ? 0 : (girdi.gruplamali ? 1 : 0);
    const coklu = girdi.coklu_uyelik ? 1 : 0;
    const aciklama = girdi.aciklama?.trim() || null;
    const sira = Number.isInteger(girdi.sira) ? girdi.sira! : (eski?.sira ?? 100);
    const aktif = girdi.aktif === undefined ? (eski?.aktif ?? 1) : (girdi.aktif ? 1 : 0);
    const cakisan = vt.tek<{ id: number }>(
      "SELECT id FROM lokasyon_tipi WHERE upper(trim(kod)) = upper(:kod) AND (:id IS NULL OR id <> :id)",
      { kod, id: id ?? null },
    );
    if (cakisan) throw new Error(`"${kod}" kodlu lokasyon tipi zaten var`);
    if (id) {
      vt.calistir(
        `UPDATE lokasyon_tipi
         SET kod = :kod, ad = :ad, gruplamali = :gruplamali, coklu_uyelik = :coklu,
             aciklama = :aciklama, sira = :sira, aktif = :aktif
         WHERE id = :id`,
        { id, kod, ad, gruplamali, coklu, aciklama, sira, aktif },
      );
      denetle(vt, "lokasyon_tipi", id, "GÜNCELLE", eski, { kod, ad, gruplamali, coklu_uyelik: coklu, aciklama, sira, aktif });
      return id;
    }
    const yeniId = vt.calistir(
      `INSERT INTO lokasyon_tipi (kod, ad, gruplamali, coklu_uyelik, sistem, aciklama, sira, aktif)
       VALUES (:kod, :ad, :gruplamali, :coklu, 0, :aciklama, :sira, :aktif)`,
      { kod, ad, gruplamali, coklu, aciklama, sira, aktif },
    ).sonId;
    denetle(vt, "lokasyon_tipi", yeniId, "EKLE", undefined, { kod, ad, gruplamali, coklu_uyelik: coklu, aciklama, sira, aktif });
    return yeniId;
  });
}

export function lokasyonTipSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek<LokasyonTipi>("SELECT * FROM lokasyon_tipi WHERE id = :id", { id });
    if (!eski) return;
    if (eski.sistem === 1) throw new Error("Sistem lokasyon tipleri silinemez");
    vt.calistir("DELETE FROM lokasyon_tipi WHERE id = :id", { id });
    denetle(vt, "lokasyon_tipi", id, "SİL", eski);
  });
}

/* ---------------- Gruplamalı Lokasyonlar ve Üyelikler ---------------- */

export function lokasyonGrupListe(vt: Veritabani, tipId?: number): LokasyonGrupDetay[] {
  const gruplar = tipId !== undefined
    ? vt.tum<Omit<LokasyonGrupDetay, "uyeIds">>(
      `SELECT g.*, t.kod AS tipKod, t.ad AS tipAd
       FROM lokasyon_grup g
       JOIN lokasyon_tipi t ON t.id = g.tip_id
       WHERE g.tip_id = :tipId
       ORDER BY g.kod, g.id`,
      { tipId },
    )
    : vt.tum<Omit<LokasyonGrupDetay, "uyeIds">>(
      `SELECT g.*, t.kod AS tipKod, t.ad AS tipAd
       FROM lokasyon_grup g
       JOIN lokasyon_tipi t ON t.id = g.tip_id
       ORDER BY t.sira, t.ad, g.kod, g.id`,
    );
  const uyeler = vt.tum<{ grup_id: number; lokasyon_id: number }>(
    "SELECT grup_id, lokasyon_id FROM lokasyon_grup_uye ORDER BY lokasyon_id",
  );
  const uyeHarita = new Map<number, number[]>();
  for (const u of uyeler) {
    const list = uyeHarita.get(u.grup_id) ?? [];
    list.push(u.lokasyon_id);
    uyeHarita.set(u.grup_id, list);
  }
  return gruplar.map((g) => ({ ...g, uyeIds: uyeHarita.get(g.id) ?? [] }));
}

function donguVarMi(vt: Veritabani, id: number, adayUstId: number): boolean {
  let simdiki: number | null = adayUstId;
  const gorulen = new Set<number>([id]);
  while (simdiki !== null) {
    if (gorulen.has(simdiki)) return true;
    gorulen.add(simdiki);
    const ust: { ust_id: number | null } | undefined = vt.tek<{ ust_id: number | null }>(
      "SELECT ust_id FROM lokasyon_grup WHERE id = :id", { id: simdiki },
    );
    simdiki = ust?.ust_id ?? null;
  }
  return false;
}

export function lokasyonGrupKaydet(vt: Veritabani, girdi: LokasyonGrupGirdi, id?: number): number {
  const kod = girdi.kod.trim().toLocaleUpperCase("tr-TR");
  const ad = girdi.ad.trim();
  if (!kod) throw new Error("Grup kodu boş olamaz");
  if (!ad) throw new Error("Grup adı boş olamaz");
  return vt.islem(() => {
    const tip = vt.tek<LokasyonTipi>("SELECT * FROM lokasyon_tipi WHERE id = :id", { id: girdi.tip_id });
    if (!tip) throw new Error("Lokasyon tipi bulunamadı");
    if (tip.gruplamali !== 1) throw new Error("Yalnız gruplamalı lokasyon tiplerine grup eklenebilir");

    const ustId = girdi.ust_id ?? null;
    if (ustId !== null) {
      const ust = vt.tek<{ id: number; tip_id: number }>("SELECT id, tip_id FROM lokasyon_grup WHERE id = :id", { id: ustId });
      if (!ust || ust.tip_id !== tip.id) throw new Error("Üst grup aynı lokasyon tipinde olmalı");
      if (id && donguVarMi(vt, id, ustId)) throw new Error("Üst grup seçiminde döngü oluşturulamaz");
    }

    const cakisan = vt.tek<{ id: number }>(
      "SELECT id FROM lokasyon_grup WHERE tip_id = :tipId AND upper(trim(kod)) = upper(:kod) AND (:id IS NULL OR id <> :id)",
      { tipId: tip.id, kod, id: id ?? null },
    );
    if (cakisan) throw new Error(`Bu tipte "${kod}" kodlu grup zaten var`);

    const aciklama = girdi.aciklama?.trim() || null;
    const aktif = girdi.aktif === undefined ? 1 : (girdi.aktif ? 1 : 0);
    if (id) {
      const eski = vt.tek("SELECT * FROM lokasyon_grup WHERE id = :id", { id });
      if (!eski) throw new Error("Lokasyon grubu bulunamadı");
      vt.calistir(
        `UPDATE lokasyon_grup
         SET tip_id = :tipId, ust_id = :ustId, kod = :kod, ad = :ad, aciklama = :aciklama, aktif = :aktif
         WHERE id = :id`,
        { id, tipId: tip.id, ustId, kod, ad, aciklama, aktif },
      );
      denetle(vt, "lokasyon_grup", id, "GÜNCELLE", eski, { tip_id: tip.id, ust_id: ustId, kod, ad, aciklama, aktif });
      return id;
    }
    const yeniId = vt.calistir(
      `INSERT INTO lokasyon_grup (tip_id, ust_id, kod, ad, aciklama, aktif)
       VALUES (:tipId, :ustId, :kod, :ad, :aciklama, :aktif)`,
      { tipId: tip.id, ustId, kod, ad, aciklama, aktif },
    ).sonId;
    denetle(vt, "lokasyon_grup", yeniId, "EKLE", undefined, { tip_id: tip.id, ust_id: ustId, kod, ad, aciklama, aktif });
    return yeniId;
  });
}

export function lokasyonGrupSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek("SELECT * FROM lokasyon_grup WHERE id = :id", { id });
    if (!eski) return;
    vt.calistir("DELETE FROM lokasyon_grup WHERE id = :id", { id });
    denetle(vt, "lokasyon_grup", id, "SİL", eski);
  });
}

/**
 * Seçili grubun iç lokasyon üyelerini günceller.
 * Lokasyon tipinde `coklu_uyelik = 0` ise bir lokasyon aynı tipteki yalnız bir grupta bulunabilir;
 * eski grup üyeliği otomatik kaldırılıp bu gruba taşınır (raporlarda çift sayımı önler).
 */
export function lokasyonGrupUyeleriKaydet(vt: Veritabani, grupId: number, lokasyonIdler: number[]): void {
  vt.islem(() => {
    const grup = vt.tek<{ id: number; tip_id: number; coklu_uyelik: number }>(
      `SELECT g.id, g.tip_id, t.coklu_uyelik
       FROM lokasyon_grup g
       JOIN lokasyon_tipi t ON t.id = g.tip_id
       WHERE g.id = :id`,
      { id: grupId },
    );
    if (!grup) throw new Error("Lokasyon grubu bulunamadı");
    const temizIds = [...new Set(lokasyonIdler.filter((n) => Number.isInteger(n) && n > 0))];
    const eski = vt.tum<{ lokasyon_id: number }>(
      "SELECT lokasyon_id FROM lokasyon_grup_uye WHERE grup_id = :g ORDER BY lokasyon_id",
      { g: grupId },
    ).map((r) => r.lokasyon_id);

    vt.calistir("DELETE FROM lokasyon_grup_uye WHERE grup_id = :g", { g: grupId });
    const silDiger = vt.db.prepare(
      `DELETE FROM lokasyon_grup_uye
       WHERE lokasyon_id = ? AND grup_id IN (SELECT id FROM lokasyon_grup WHERE tip_id = ?)`,
    );
    const ekle = vt.db.prepare("INSERT INTO lokasyon_grup_uye (grup_id, lokasyon_id) VALUES (?, ?)");
    for (const lid of temizIds) {
      const varMi = vt.tek<{ id: number }>("SELECT id FROM lokasyon WHERE id = :id", { id: lid });
      if (!varMi) throw new Error(`Lokasyon bulunamadı: ${lid}`);
      if (grup.coklu_uyelik === 0) silDiger.run(lid, grup.tip_id);
      ekle.run(grupId, lid);
    }
    denetle(vt, "lokasyon_grup_uye", grupId, "GÜNCELLE", { uyeIds: eski }, { uyeIds: temizIds });
  });
}

/**
 * Verilen tarihte personelin Norm Kadro lokasyonu (personel_gecmis tarihçesinden).
 * Tarihçe yoksa karttaki güncel `personel.lokasyon_id` döner.
 */
export function kadroLokasyonuTarihte(vt: Veritabani, personelId: number, tarih: string): number | null {
  const kayit = vt.tek<{ lokasyon_id: number | null }>(
    `SELECT lokasyon_id FROM personel_gecmis
     WHERE personel_id = :p AND tur IN ('GİRİŞ', 'LOKASYON') AND tarih <= :t
     ORDER BY tarih DESC, id DESC LIMIT 1`,
    { p: personelId, t: tarih },
  );
  if (kayit && kayit.lokasyon_id !== null) return kayit.lokasyon_id;
  const p = vt.tek<{ lokasyon_id: number | null }>("SELECT lokasyon_id FROM personel WHERE id = :p", { p: personelId });
  return p?.lokasyon_id ?? null;
}

/* ---------------- Lokasyon Tanım Eşleştirme (Harici İsim ↔ Ortak Kod) ---------------- */

export function lokasyonKaynakListe(vt: Veritabani): LokasyonKaynak[] {
  return vt.tum<LokasyonKaynak>("SELECT * FROM lokasyon_kaynak ORDER BY sira, ad, id");
}

export function lokasyonKaynakKaydet(vt: Veritabani, ad: string, id?: number): number {
  const temiz = ad.trim();
  if (!temiz) throw new Error("Kaynak sütun adı boş olamaz");
  return vt.islem(() => {
    const cakisan = vt.tek<{ id: number }>(
      "SELECT id FROM lokasyon_kaynak WHERE upper(trim(ad)) = upper(:ad) AND (:id IS NULL OR id <> :id)",
      { ad: temiz, id: id ?? null },
    );
    if (cakisan) throw new Error(`"${temiz}" adında bir eşleştirme sütunu zaten var`);
    if (id) {
      const eski = vt.tek<LokasyonKaynak>("SELECT * FROM lokasyon_kaynak WHERE id = :id", { id });
      if (!eski) throw new Error("Eşleştirme sütunu bulunamadı");
      vt.calistir("UPDATE lokasyon_kaynak SET ad = :ad WHERE id = :id", { id, ad: temiz });
      denetle(vt, "lokasyon_kaynak", id, "GÜNCELLE", eski, { ad: temiz });
      return id;
    }
    const maxSira = vt.tek<{ s: number | null }>("SELECT max(sira) AS s FROM lokasyon_kaynak")?.s ?? 30;
    const yeniId = vt.calistir(
      "INSERT INTO lokasyon_kaynak (ad, sira) VALUES (:ad, :sira)",
      { ad: temiz, sira: maxSira + 10 },
    ).sonId;
    denetle(vt, "lokasyon_kaynak", yeniId, "EKLE", undefined, { ad: temiz });
    return yeniId;
  });
}

export function lokasyonKaynakSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek<LokasyonKaynak>("SELECT * FROM lokasyon_kaynak WHERE id = :id", { id });
    if (!eski) return;
    vt.calistir("DELETE FROM lokasyon_kaynak WHERE id = :id", { id });
    denetle(vt, "lokasyon_kaynak", id, "SİL", eski);
  });
}

export function lokasyonEslesmeTablosu(vt: Veritabani): LokasyonEslesmeTablosu {
  const kaynaklar = lokasyonKaynakListe(vt);
  const loklar = vt.tum<{ id: number; kod: string; ad: string; firmaKod: string; aktif: number }>(
    `SELECT l.id, l.kod, l.ad, f.kod AS firmaKod, l.aktif
     FROM lokasyon l JOIN firma f ON f.id = l.firma_id
     ORDER BY l.kod, l.id`,
  );
  const eslesmeler = vt.tum<{ kaynak_id: number; lokasyon_id: number; harici_ad: string }>(
    "SELECT kaynak_id, lokasyon_id, harici_ad FROM lokasyon_eslesme",
  );
  const harita = new Map<number, Record<number, string>>();
  for (const e of eslesmeler) {
    const d = harita.get(e.lokasyon_id) ?? {};
    d[e.kaynak_id] = e.harici_ad;
    harita.set(e.lokasyon_id, d);
  }
  const satirlar: LokasyonEslesmeSatiri[] = loklar.map((l) => ({
    lokasyonId: l.id,
    kod: l.kod,
    ad: l.ad,
    firmaKod: l.firmaKod,
    aktif: l.aktif,
    degerler: harita.get(l.id) ?? {},
  }));
  return { kaynaklar, satirlar };
}

export function lokasyonEslesmeHucreKaydet(
  vt: Veritabani,
  kaynakId: number,
  lokasyonId: number,
  hariciAd: string | null,
): void {
  const temiz = hariciAd?.trim() || "";
  vt.islem(() => {
    const kaynak = vt.tek<{ id: number }>("SELECT id FROM lokasyon_kaynak WHERE id = :id", { id: kaynakId });
    if (!kaynak) throw new Error("Eşleştirme sütunu bulunamadı");
    const lok = vt.tek<{ id: number }>("SELECT id FROM lokasyon WHERE id = :id", { id: lokasyonId });
    if (!lok) throw new Error("Lokasyon bulunamadı");
    const eski = vt.tek<{ harici_ad: string }>(
      "SELECT harici_ad FROM lokasyon_eslesme WHERE kaynak_id = :k AND lokasyon_id = :l",
      { k: kaynakId, l: lokasyonId },
    );
    if (!temiz) {
      if (eski) {
        vt.calistir("DELETE FROM lokasyon_eslesme WHERE kaynak_id = :k AND lokasyon_id = :l", { k: kaynakId, l: lokasyonId });
        denetle(vt, "lokasyon_eslesme", lokasyonId, "SİL", { kaynak_id: kaynakId, harici_ad: eski.harici_ad });
      }
      return;
    }
    vt.calistir(
      `INSERT INTO lokasyon_eslesme (kaynak_id, lokasyon_id, harici_ad) VALUES (:k, :l, :a)
       ON CONFLICT (kaynak_id, lokasyon_id) DO UPDATE SET harici_ad = excluded.harici_ad`,
      { k: kaynakId, l: lokasyonId, a: temiz },
    );
    denetle(vt, "lokasyon_eslesme", lokasyonId, eski ? "GÜNCELLE" : "EKLE", eski ?? undefined, { kaynak_id: kaynakId, harici_ad: temiz });
  });
}

/** 2 sütunlu (Kod, Lokasyon İsmi) Excel'den bir kaynak sütununu oluşturur veya toplu günceller. */
export function lokasyonEslesmeTopluKaydet(
  vt: Veritabani,
  kaynakAdVeyaId: string | number,
  satirlar: Array<{ kod: string; ad: string }>,
): LokasyonEslesmeExcelSonuc {
  return vt.islem(() => {
    let kaynak: LokasyonKaynak | undefined;
    if (typeof kaynakAdVeyaId === "number") {
      kaynak = vt.tek<LokasyonKaynak>("SELECT * FROM lokasyon_kaynak WHERE id = :id", { id: kaynakAdVeyaId });
      if (!kaynak) throw new Error("Eşleştirme sütunu bulunamadı");
    } else {
      const temizAd = kaynakAdVeyaId.trim();
      if (!temizAd) throw new Error("Kaynak sütun adı boş olamaz");
      kaynak = vt.tek<LokasyonKaynak>("SELECT * FROM lokasyon_kaynak WHERE upper(trim(ad)) = upper(:ad)", { ad: temizAd });
      if (!kaynak) {
        const id = lokasyonKaynakKaydet(vt, temizAd);
        kaynak = vt.tek<LokasyonKaynak>("SELECT * FROM lokasyon_kaynak WHERE id = :id", { id })!;
      }
    }

    const kodHarita = lokasyonKodHaritasi(vt);
    const bulunamayanSet = new Set<string>();
    const adKullanim = new Map<string, Set<string>>();
    let yazilan = 0;
    let atlananBos = 0;

    const upsert = vt.db.prepare(
      `INSERT INTO lokasyon_eslesme (kaynak_id, lokasyon_id, harici_ad) VALUES (?, ?, ?)
       ON CONFLICT (kaynak_id, lokasyon_id) DO UPDATE SET harici_ad = excluded.harici_ad`,
    );

    for (const s of satirlar) {
      const kod = String(s.kod ?? "").trim();
      const ad = String(s.ad ?? "").trim();
      if (!kod || !ad) {
        atlananBos++;
        continue;
      }
      const lok = kodHarita.get(lokasyonKodAnahtari(kod));
      if (!lok) {
        bulunamayanSet.add(kod);
        continue;
      }
      const na = sade(ad);
      if (na) {
        const kodlar = adKullanim.get(na) ?? new Set<string>();
        kodlar.add(lok.kod);
        adKullanim.set(na, kodlar);
      }
      upsert.run(kaynak.id, lok.id, ad);
      yazilan++;
    }

    const cakisanAdlar: string[] = [];
    for (const [na, kodlar] of adKullanim) {
      if (kodlar.size > 1) cakisanAdlar.push(`${na} (${[...kodlar].join(", ")})`);
    }
    denetle(vt, "lokasyon_kaynak", kaynak.id, "GÜNCELLE", undefined, {
      topluEslesme: true,
      kaynakAd: kaynak.ad,
      yazilan,
      atlananBos,
      bulunamayanSayisi: bulunamayanSet.size,
    });
    return {
      kaynakId: kaynak.id,
      kaynakAd: kaynak.ad,
      yazilan,
      atlananBos,
      bulunamayanKodlar: [...bulunamayanSet].sort((a, b) => a.localeCompare(b, "tr")),
      cakisanAdlar,
    };
  });
}

/** Seçili kaynak sütunu için `sade(harici_ad) -> Ortak Lokasyon` haritası döndürür. */
export function lokasyonHariciAdHaritasi(vt: Veritabani, kaynakId: number): Map<string, LokasyonTemel> {
  const harita = new Map<string, LokasyonTemel>();
  const rows = vt.tum<LokasyonTemel & { harici_ad: string }>(
    `SELECT l.id, l.firma_id, l.kod, l.ad, e.harici_ad
     FROM lokasyon_eslesme e
     JOIN lokasyon l ON l.id = e.lokasyon_id
     WHERE e.kaynak_id = :k
     ORDER BY e.id`,
    { k: kaynakId },
  );
  for (const r of rows) {
    const k = sade(r.harici_ad);
    if (k && !harita.has(k)) harita.set(k, { id: r.id, firma_id: r.firma_id, kod: r.kod, ad: r.ad });
  }
  return harita;
}

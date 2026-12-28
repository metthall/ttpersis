/**
 * Bekleyen kadro lokasyonu değişiklik önerileri: puantajı içe aktarılmış son ayda kişi, kartındaki Kadro Lokasyonundan
 * farklı bir lokasyonda 15 günden fazla çalışmışsa önerilir. Kullanıcı onaylarsa tarihli rotasyon yazılır (kart kadrosu değişir),
 * reddederse aynı kişi-ay bir daha sorulmaz. Kartında kadro lokasyonu olmayanlar burada değil, Norm Kadro'daki
 * "yeri belli olmayanlar" listesindedir. Bordroya yazmaz.
 */
import { denetle } from "./kayitlar.js";
import { KADRO_ONERI_GUN_ESIGI, pdksKadroTasi } from "./puantaj.js";
import type { KadroOneriKarari, PdksKadroOnerisi } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export function bekleyenKadroOnerileri(vt: Veritabani): PdksKadroOnerisi[] {
  const satirlar = vt.tum<{
    personel_id: number; donem: string; lokasyon_id: number; gun: number; ilk: string; toplam: number;
  }>(
    `WITH gecerli AS (
       SELECT b.kisi_id, b.tarih, b.lokasyon_id, b.giris, b.cikis, max(b.tarih) OVER (PARTITION BY b.kisi_id) AS son
       FROM pdks_basim b
       WHERE b.id IN (SELECT MAX(id) FROM pdks_basim GROUP BY kisi_id, tarih)
     )
     SELECT k.personel_id, substr(g.tarih, 1, 7) AS donem, g.lokasyon_id, COUNT(*) AS gun, MIN(g.tarih) AS ilk,
            (SELECT COUNT(*) FROM gecerli g2 WHERE g2.kisi_id = g.kisi_id AND substr(g2.tarih, 1, 7) = substr(g.tarih, 1, 7)) AS toplam
     FROM gecerli g JOIN pdks_kisi k ON k.id = g.kisi_id
     WHERE k.personel_id IS NOT NULL AND g.lokasyon_id IS NOT NULL AND (g.giris IS NOT NULL OR g.cikis IS NOT NULL)
       AND substr(g.tarih,1,7)=substr(g.son,1,7)
     GROUP BY k.personel_id, donem, g.lokasyon_id`,
  );
  const enCok = new Map<number, (typeof satirlar)[number]>();
  for (const s of satirlar) {
    const o = enCok.get(s.personel_id);
    if (!o || s.gun > o.gun || (s.gun === o.gun && s.lokasyon_id < o.lokasyon_id)) enCok.set(s.personel_id, s);
  }
  const kararlilar = new Set(
    vt.tum<{ personel_id: number; donem: string }>("SELECT personel_id, donem FROM kadro_oneri_karar WHERE karar='RET'").map((r) => `${r.personel_id}|${r.donem}`),
  );
  const personeller = new Map(
    vt.tum<{ id: number; ad: string; soyad: string; sicil_no: string | null; lokasyon_id: number | null; isten_cikis: string | null; norm_kadro_disi: number }>(
      "SELECT id, ad, soyad, sicil_no, lokasyon_id, isten_cikis, norm_kadro_disi FROM personel",
    ).map((p) => [p.id, p]),
  );
  const loklar = new Map(
    vt.tum<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon").map((l) => [l.id, l.ad]),
  );
  const sonuc: PdksKadroOnerisi[] = [];
  for (const [pid, s] of enCok) {
    const p = personeller.get(pid);
    if (!p || p.isten_cikis || p.norm_kadro_disi || !p.lokasyon_id) continue;
    if (s.gun < KADRO_ONERI_GUN_ESIGI || s.lokasyon_id === p.lokasyon_id) continue;
    if (kararlilar.has(`${pid}|${s.donem}`)) continue;
    sonuc.push({
      personelId: pid, personelAd: `${p.ad} ${p.soyad}`, sicil: p.sicil_no ?? "",
      donem: s.donem, mevcutLokasyonId: p.lokasyon_id, mevcutLokasyon: loklar.get(p.lokasyon_id) ?? null,
      onerilenLokasyonId: s.lokasyon_id, onerilenLokasyon: loklar.get(s.lokasyon_id) ?? String(s.lokasyon_id),
      calisilanGun: s.gun, toplamGun: s.toplam, ilkTarih: s.ilk,
    });
  }
  return sonuc.sort((a, b) => b.calisilanGun - a.calisilanGun || a.personelAd.localeCompare(b.personelAd, "tr"));
}

/** Onay: tarihli rotasyon yazılır ve karar kaydedilir; ret: yalnız karar kaydedilir. */
export function kadroOneriKararVer(vt: Veritabani, kararlar: KadroOneriKarari[]): { onaylanan: number; reddedilen: number } {
  return vt.islem(() => {
    let onaylanan = 0, reddedilen = 0;
    const bekleyen = new Map(bekleyenKadroOnerileri(vt).map((o) => [`${o.personelId}|${o.donem}`, o]));
    const onaylar = new Map<number, Array<{ personelId: number; lokasyonId: number; tarih: string; aciklama: string }>>();
    for (const k of kararlar) {
      const o = bekleyen.get(`${k.personelId}|${k.donem}`);
      if (!o) continue;
      if (k.karar === "ONAY") {
        const firma = vt.tek<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = :id", { id: k.personelId })!.firma_id;
        const l = onaylar.get(firma) ?? [];
        const son = vt.tek<{ tarih: string | null }>(
          `SELECT max(a.tarih) AS tarih FROM pdks_ay_kadro a JOIN pdks_kisi p ON p.id=a.kisi_id
           WHERE p.personel_id=:p AND substr(a.tarih,1,7)=:d`, { p: k.personelId, d: k.donem })?.tarih;
        l.push({ personelId: k.personelId, lokasyonId: o.onerilenLokasyonId, tarih: son && son > o.ilkTarih ? son : o.ilkTarih, aciklama: `Puantaj ${o.donem}: ${o.calisilanGun}/${o.toplamGun} gün — kadro değişikliği onayı` });
        onaylar.set(firma, l);
        onaylanan++;
      } else reddedilen++;
      vt.calistir(
        `INSERT INTO kadro_oneri_karar (personel_id, donem, lokasyon_id, karar, kullanici) VALUES (:p, :d, :l, :k, :u)
         ON CONFLICT (personel_id, donem) DO UPDATE SET lokasyon_id = :l, karar = :k, kullanici = :u`,
        { p: k.personelId, d: k.donem, l: o.onerilenLokasyonId, k: k.karar, u: vt.kullanici },
      );
      denetle(vt, "kadro_oneri_karar", k.personelId, "EKLE", undefined, { donem: k.donem, lokasyon_id: o.onerilenLokasyonId, karar: k.karar });
    }
    for (const [firmaId, tasimalar] of onaylar) pdksKadroTasi(vt, firmaId, tasimalar);
    return { onaylanan, reddedilen };
  });
}

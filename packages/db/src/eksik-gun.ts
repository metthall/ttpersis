/**
 * Eksik gün mutabakatı: puantajdaki (PDKS) eksik gün kodları ile program içindeki izin kayıtlarını (rapor, ücretsiz izin,
 * devamsızlık) kişi-ay bazında karşılaştırır. Karşılaştırma izin kayıtlarına bakar; kayıtlar Excel'den aktarılsa da
 * doğrudan girilse de aynıdır. Bordroya yazmaz; onay yalnız mutabakatı kaydeder.
 * Kodlar: R = rapor, Üİ = ücretsiz izin, DZ = devamsız (puantaj-hesap.ts GUN_KODLARI).
 */
import { denetle } from "./kayitlar.js";
import { puantajAyi } from "./puantaj.js";
import type { Veritabani } from "./veritabani.js";

import type { EksikGunler, EksikTuru, MutabakatDurumu, MutabakatOzeti, MutabakatSatiri } from "./tipler.js";

export const EKSIK_TURLERI = ["RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"] as const;
const KOD_TUR: Record<string, EksikTuru> = { R: "RAPOR", "Üİ": "ÜCRETSİZ", DZ: "DEVAMSIZLIK" };

const sifir = (): EksikGunler => ({ RAPOR: 0, "ÜCRETSİZ": 0, DEVAMSIZLIK: 0 });
const topla = (g: EksikGunler) => g.RAPOR + g["ÜCRETSİZ"] + g.DEVAMSIZLIK;
const ayniMi = (a: EksikGunler, b: EksikGunler) => EKSIK_TURLERI.every((t) => a[t] === b[t]);
const iki = (n: number) => String(n).padStart(2, "0");
const gunNo = (t: string) => Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10))) / 86_400_000;

/** Personelin o aydaki izin kayıtlarından tür bazında takvim günü (çalışma aralığıyla kesiştirilir, çakışan günler tek sayılır). */
export function izinEksikGunleri(vt: Veritabani, personelId: number, yil: number, ay: number, iseGiris: string, istenCikis: string | null): EksikGunler {
  const bas = `${yil}-${iki(ay)}-01`;
  const son = `${yil}-${iki(ay)}-${iki(new Date(yil, ay, 0).getDate())}`;
  const ilk = iseGiris > bas ? iseGiris : bas;
  const cikis = istenCikis?.slice(0, 10) ?? null;
  const sonGun = cikis && cikis < son ? cikis : son;
  const sonuc = sifir();
  if (ilk > sonGun) return sonuc;
  const kayitlar = vt.tum<{ tur: string; baslangic: string; bitis: string }>(
    `SELECT tur, baslangic, bitis FROM izin WHERE personel_id = :p AND tur IN ('RAPOR','ÜCRETSİZ','DEVAMSIZLIK') AND baslangic <= :son AND bitis >= :bas`,
    { p: personelId, bas: ilk, son: sonGun });
  const dolu = new Set<number>();
  for (const k of kayitlar) {
    for (let g = Math.max(gunNo(k.baslangic), gunNo(ilk)); g <= Math.min(gunNo(k.bitis), gunNo(sonGun)); g++) {
      if (dolu.has(g)) continue;
      dolu.add(g);
      sonuc[k.tur as EksikTuru]++;
    }
  }
  return sonuc;
}

export function eksikGunMutabakati(vt: Veritabani, firmaId: number, yil: number, ay: number): MutabakatOzeti {
  const pa = puantajAyi(vt, firmaId, yil, ay);
  const puantajHaritasi = new Map<number, EksikGunler>();
  for (const k of pa.kisiler) {
    if (k.personelId == null) continue;
    const g = puantajHaritasi.get(k.personelId) ?? sifir();
    for (const gun of k.gunler) {
      const tur = gun?.kod ? KOD_TUR[gun.kod] : undefined;
      if (tur) g[tur]++;
    }
    puantajHaritasi.set(k.personelId, g);
  }
  const personeller = vt.tum<{ id: number; sicil_no: string | null; ad: string; soyad: string; ise_giris: string; isten_cikis: string | null; sube_ad: string | null; lokasyon_ad: string | null }>(
    `SELECT p.id, p.sicil_no, p.ad, p.soyad, p.ise_giris, p.isten_cikis, s.ad AS sube_ad, l.ad AS lokasyon_ad FROM personel p JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE s.firma_id = :f AND p.ise_giris <= :son AND (p.isten_cikis IS NULL OR p.isten_cikis >= :bas) ORDER BY p.ad, p.soyad`,
    { f: firmaId, bas: `${yil}-${iki(ay)}-01`, son: `${yil}-${iki(ay)}-${iki(new Date(yil, ay, 0).getDate())}` });
  const onaylar = new Map(vt.tum<{ personel_id: number; rapor: number; ucretsiz: number; devamsiz: number; belge_islendi: number; not_metni: string | null; kullanici: string; zaman: string }>(
    "SELECT * FROM eksik_gun_onay WHERE yil = :y AND ay = :a", { y: yil, a: ay }).map((o) => [o.personel_id, o]));
  const satirlar: MutabakatSatiri[] = [];
  const sayilar: Record<MutabakatDurumu, number> = { ESIT: 0, FARK: 0, YALNIZ_PUANTAJ: 0, YALNIZ_IZIN: 0, ONAYLI: 0, ONAY_BAYAT: 0 };
  for (const p of personeller) {
    const puantaj = puantajHaritasi.get(p.id) ?? sifir();
    const izin = izinEksikGunleri(vt, p.id, yil, ay, p.ise_giris, p.isten_cikis);
    const o = onaylar.get(p.id);
    if (!topla(puantaj) && !topla(izin) && !o) continue;
    const fark = sifir();
    for (const t of EKSIK_TURLERI) fark[t] = izin[t] - puantaj[t];
    let durum: MutabakatDurumu;
    if (o) {
      const kayitli: EksikGunler = { RAPOR: o.rapor, "ÜCRETSİZ": o.ucretsiz, DEVAMSIZLIK: o.devamsiz };
      durum = ayniMi(kayitli, izin) && ayniMi(kayitli, puantaj) ? "ONAYLI" : "ONAY_BAYAT";
    } else if (ayniMi(puantaj, izin)) durum = "ESIT";
    else if (!topla(izin)) durum = "YALNIZ_PUANTAJ";
    else if (!topla(puantaj)) durum = "YALNIZ_IZIN";
    else durum = "FARK";
    sayilar[durum]++;
    satirlar.push({
      personelId: p.id, sicil: p.sicil_no, ad: `${p.ad} ${p.soyad}`, subeAd: p.sube_ad, lokasyonAd: p.lokasyon_ad, puantaj, izin, fark, durum,
      belgeIslendi: !!o?.belge_islendi, onay: o ? { zaman: o.zaman, kullanici: o.kullanici, not: o.not_metni } : null,
    });
  }
  return { yil, ay, satirlar, sayilar, puantajYok: pa.kisiler.length === 0 };
}

/** Kişi-ay mutabakatını onaylar; iki taraf eşit değilse reddedilir. Onay anındaki gün sayıları saklanır (sonradan değişirse "bayat" görünür). */
export function eksikGunOnayla(vt: Veritabani, firmaId: number, personelId: number, yil: number, ay: number, belgeIslendi: boolean, notMetni: string | null): void {
  const s = eksikGunMutabakati(vt, firmaId, yil, ay).satirlar.find((x) => x.personelId === personelId);
  if (!s) throw new Error("Bu personelde bu ay eksik gün kaydı yok");
  if (!ayniMi(s.puantaj, s.izin)) throw new Error("Puantaj ve izin kayıtları eşit değil; önce farkı giderin");
  vt.islem(() => {
    vt.calistir(
      `INSERT INTO eksik_gun_onay (personel_id, yil, ay, rapor, ucretsiz, devamsiz, belge_islendi, not_metni, kullanici)
       VALUES (:p, :y, :a, :r, :u, :d, :b, :n, :k)
       ON CONFLICT (personel_id, yil, ay) DO UPDATE SET rapor = :r, ucretsiz = :u, devamsiz = :d, belge_islendi = :b, not_metni = :n, kullanici = :k, zaman = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')`,
      { p: personelId, y: yil, a: ay, r: s.izin.RAPOR, u: s.izin["ÜCRETSİZ"], d: s.izin.DEVAMSIZLIK, b: belgeIslendi ? 1 : 0, n: notMetni?.trim() || null, k: vt.kullanici });
    denetle(vt, "eksik_gun_onay", personelId, "EKLE", null, { yil, ay, ...s.izin, belgeIslendi });
  });
}

export function eksikGunOnayGeriAl(vt: Veritabani, personelId: number, yil: number, ay: number): void {
  vt.islem(() => {
    vt.calistir("DELETE FROM eksik_gun_onay WHERE personel_id = :p AND yil = :y AND ay = :a", { p: personelId, y: yil, a: ay });
    denetle(vt, "eksik_gun_onay", personelId, "SİL", { yil, ay }, null);
  });
}

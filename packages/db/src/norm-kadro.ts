/**
 * Norm kadro (dönemli): seçilen ayda her kişinin fiili yeri, o ayın puantajındaki lokasyondan (en çok gün) alınır;
 * kullanıcı kişi-ay bazında elle değiştirebilir (`norm_kadro_donem`). Puantaj yoksa kartın Kadro Lokasyonu kullanılır.
 * Lokasyon eşleştirmesi puantaj aktarımında yapılmıştır (kod/ad eşleştirme tablosu). Bordroya yazmaz.
 * "Norm kadro dışı" işaretli kişiler sayılmaz.
 */
import { denetle } from "./kayitlar.js";
import type { NormKadroKisi, NormKadroOzeti } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

function ayAraligi(yil: number, ay: number): { bas: string; son: string } {
  const a = String(ay).padStart(2, "0");
  const sonGun = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  return { bas: `${yil}-${a}-01`, son: `${yil}-${a}-${String(sonGun).padStart(2, "0")}` };
}

export function normKadroOzeti(vt: Veritabani, yil: number, ay: number): NormKadroOzeti {
  const { bas, son } = ayAraligi(yil, ay);
  const kisiler = vt.tum<Omit<NormKadroKisi, "kaynak" | "dagilim"> & { kartLokasyonId: number | null }>(
    `SELECT p.id AS personelId, p.firma_id AS firmaId, f.kod AS firmaKod, p.ad, p.soyad, p.sicil_no AS sicil,
            p.lokasyon_id AS kartLokasyonId, p.lokasyon_id AS lokasyonId, s.kod AS subeKod, p.gorev, p.norm_kadro_disi AS disi
     FROM personel p
     JOIN firma f ON f.id = p.firma_id
     JOIN sube s ON s.id = p.sube_id
     WHERE p.ise_giris <= :son AND (p.isten_cikis IS NULL OR p.isten_cikis >= :bas)
     ORDER BY p.ad, p.soyad`,
    { bas, son },
  );
  const lokasyonlar = vt.tum<{ id: number; firmaKod: string; kod: string; ad: string; norm: number | null; birim: string | null }>(
    `SELECT l.id, f.kod AS firmaKod, l.kod, l.ad, l.norm_kadro AS norm, l.birim
     FROM lokasyon l JOIN firma f ON f.id = l.firma_id
     WHERE l.aktif = 1 ORDER BY l.kod`,
  );
  const lokKod = new Map(lokasyonlar.map((l) => [l.id, l.kod]));

  // Puantajdan: kişi başına lokasyon gün dağılımı (kişi-günün geçerli = en yüksek id'li basımı)
  const gunler = vt.tum<{ personel_id: number; lokasyon_id: number; gun: number }>(
    `SELECT k.personel_id, b.lokasyon_id, COUNT(*) AS gun
     FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
     WHERE b.id IN (SELECT MAX(id) FROM pdks_basim WHERE tarih BETWEEN :bas AND :son GROUP BY kisi_id, tarih)
       AND k.personel_id IS NOT NULL AND b.lokasyon_id IS NOT NULL
       AND (b.giris IS NOT NULL OR b.kod IS NULL)
     GROUP BY k.personel_id, b.lokasyon_id`,
    { bas, son },
  );
  const dagilim = new Map<number, Array<{ lokasyonId: number; gun: number }>>();
  for (const g of gunler) {
    const l = dagilim.get(g.personel_id) ?? [];
    l.push({ lokasyonId: g.lokasyon_id, gun: g.gun });
    dagilim.set(g.personel_id, l);
  }
  const elle = new Map(
    vt.tum<{ personel_id: number; lokasyon_id: number }>(
      "SELECT personel_id, lokasyon_id FROM norm_kadro_donem WHERE yil = :y AND ay = :a", { y: yil, a: ay },
    ).map((r) => [r.personel_id, r.lokasyon_id]),
  );

  const sonuc: NormKadroKisi[] = kisiler.map(({ kartLokasyonId, ...k }) => {
    const d = (dagilim.get(k.personelId) ?? []).sort((x, y) => y.gun - x.gun || x.lokasyonId - y.lokasyonId);
    const metin = d.map((x) => `${lokKod.get(x.lokasyonId) ?? x.lokasyonId} ${x.gun} gün`).join(", ");
    const el = elle.get(k.personelId);
    if (el) return { ...k, lokasyonId: el, kaynak: "ELLE", dagilim: metin };
    if (d.length) return { ...k, lokasyonId: d[0]!.lokasyonId, kaynak: "PUANTAJ", dagilim: metin };
    return { ...k, lokasyonId: kartLokasyonId, kaynak: kartLokasyonId ? "KART" : "YOK", dagilim: "" };
  });

  const sayilan = sonuc.filter((k) => !k.disi);
  const satirlar = lokasyonlar.map((l) => {
    const bu = sayilan.filter((k) => k.lokasyonId === l.id);
    return { ...l, fiili: bu.length, fark: bu.length - (l.norm ?? 0), kisiler: bu };
  });
  return {
    yil, ay,
    lokasyonlar: satirlar,
    kadrosuz: sayilan.filter((k) => k.lokasyonId === null),
    sayilmayan: sonuc.filter((k) => k.disi),
    toplamNorm: lokasyonlar.reduce((t, l) => t + (l.norm ?? 0), 0),
    toplamFiili: satirlar.reduce((t, l) => t + l.fiili, 0),
  };
}

/** Seçilen kişilerin o ayki fiili yerini elle belirler; lokasyonId null ise elle atamayı kaldırır (puantaja döner). */
export function normKadroAta(vt: Veritabani, yil: number, ay: number, personelIdler: number[], lokasyonId: number | null): number {
  if (!Number.isInteger(yil) || ay < 1 || ay > 12) throw new Error("Geçersiz dönem");
  return vt.islem(() => {
    if (lokasyonId !== null && !vt.tek("SELECT 1 FROM lokasyon WHERE id = :id", { id: lokasyonId })) throw new Error("Lokasyon bulunamadı");
    let n = 0;
    for (const pid of personelIdler) {
      if (!vt.tek("SELECT 1 FROM personel WHERE id = :id", { id: pid })) continue;
      const eski = vt.tek<{ lokasyon_id: number }>("SELECT lokasyon_id FROM norm_kadro_donem WHERE personel_id = :p AND yil = :y AND ay = :a", { p: pid, y: yil, a: ay });
      if (lokasyonId === null) {
        vt.calistir("DELETE FROM norm_kadro_donem WHERE personel_id = :p AND yil = :y AND ay = :a", { p: pid, y: yil, a: ay });
      } else {
        vt.calistir(
          `INSERT INTO norm_kadro_donem (personel_id, yil, ay, lokasyon_id, kullanici) VALUES (:p, :y, :a, :l, :u)
           ON CONFLICT (personel_id, yil, ay) DO UPDATE SET lokasyon_id = :l, kullanici = :u`,
          { p: pid, y: yil, a: ay, l: lokasyonId, u: vt.kullanici },
        );
      }
      denetle(vt, "norm_kadro_donem", pid, eski ? "GÜNCELLE" : "EKLE", eski, { yil, ay, lokasyon_id: lokasyonId });
      n++;
    }
    return n;
  });
}

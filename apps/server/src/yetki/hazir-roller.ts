/**
 * Hazır roller (ilk kurulumda bir kez, `ayar` işaretiyle): Müdür, Bordro girişi, Muhasebe, Yalnız görüntüleme, Yalnız görüntüleme (maaşlar gizli).
 * Yönetici zaten vardır. Yalnızca YENİ rol + grup eklenir; var olan kullanıcıların etkin izni DEĞİŞMEZ. Roller kopyalanıp düzenlenebilir (sistem = false).
 * İzin kümeleri katalog kurallarından türetilir (yeni katalog maddesi kendiliğinden yanlış kümeye girmez: kümeler "görme/oku" ya da açık listedir).
 */
import { type Havuz, islem, type Sorgulayici } from "@bordro/db-pg";
import { KATALOG_KODLARI } from "./katalog.js";

export interface HazirRol { kod: string; ad: string; aciklama: string; izinler: string[] }
/** Katalog döngüsel içe aktarma yüzünden kümeler ilk çağrıda hesaplanır. */
function kume() {
  const tum = [...KATALOG_KODLARI];
  const YONETIM = new Set(["kullanici.yonet", "yetki.yonet", "yedek.yonet", "sql.calistir", "calisma.ekipYonet", "google.yonet"]);
  const SISTEM = (k: string) => k.startsWith("sistem.");
  const ALAN_GORME = tum.filter((k) => /^alan\.[a-z]+$/.test(k));
  const ALAN_YAZMA = tum.filter((k) => /^alan\.[a-z]+\.degistir$/.test(k));
  const MAAS_ALANLARI = new Set(["alan.ucret", "alan.iban", "alan.bes", "alan.icra"]);
  const OKUMA_TURU = (k: string) => k.endsWith(".oku") || k === "motor.hesapla" || k === "rapor.indir" || k === "muhasebe.indir" || k.startsWith("cikti.");
  const MAAS_GORUNEN = new Set(["finans.oku", "muhasebe.oku", "muhasebe.indir", "odeme.oku", "bordro.oku", "prim.oku", "hukuk.oku", "rapor.oku", "rapor.indir", "multinet.oku", "yanhak.oku", "cikis.oku", "beyanname.oku"]);
  // Performans notu ve yedekleme planı genel "okuma" sayılmaz: yalnız personeli yöneten rollere açıkça verilir.
  const SADECE_OKUMA = tum.filter((k) => OKUMA_TURU(k) && !YONETIM.has(k) && !SISTEM(k) && k !== "denetim.oku" && k !== "kariyer.oku");
  const MAAS_GIZLI = SADECE_OKUMA.filter((k) => !MAAS_GORUNEN.has(k) && !k.startsWith("cikti."));
  const IS_YAZMA = (onek: string[]) => tum.filter((k) => onek.some((o) => k === o || k.startsWith(`${o}.`)));
  return { tum, SADECE_OKUMA, ALAN_GORME, ALAN_YAZMA, MAAS_GIZLI, MAAS_ALANLARI, YONETIM, SISTEM, IS_YAZMA };
}

export function hazirRoller(): HazirRol[] {
  const { tum, SADECE_OKUMA, ALAN_GORME, ALAN_YAZMA, MAAS_GIZLI, MAAS_ALANLARI, YONETIM, SISTEM, IS_YAZMA } = kume();
  return [
  { kod: "HAZIR_MUDUR", ad: "Müdür", aciklama: "Yönetim ve sistem ekranları hariç her şey; yasal parametre taleplerinde ikinci onaylayan.",
    izinler: tum.filter((k) => !YONETIM.has(k) && !SISTEM(k)) },
  { kod: "HAZIR_BORDRO_GIRISI", ad: "Bordro girişi", aciklama: "Personel, izin, avans, puantaj, mesai, bordro girişi ve çıktılar; silme, kilitleme, parametre ve finans yok.",
    izinler: [...new Set([...SADECE_OKUMA, ...ALAN_GORME, ...ALAN_YAZMA.filter((k) => !k.includes("icra")),
      "anasayfa.widgetSil", "personel.yaz", "personel.ekle", "personel.guncelle", "personel.iseGiris", "personel.nakil", "kisi.kaydet",
      "izin.ekle", "izin.guncelle", "avans.ekle", "avans.guncelle", "puantaj.yaz", "mesai.onayla", "eksikgun.onayla", "bordro.yaz", "bordro.donemAc", "odeme.yaz", "cikis.yaz", "rapor.sablon", "kariyer.oku", "kariyer.yaz"])] },
  { kod: "HAZIR_MUHASEBE", ad: "Muhasebe", aciklama: "Maliyet, finans, Multinet, raporlar ve çıktılar; personel kartında yalnız görme.",
    izinler: [...new Set([...SADECE_OKUMA, ...ALAN_GORME, ...IS_YAZMA(["muhasebe", "finans", "multinet", "yanhak"]), "odeme.yaz", "rapor.sablon", "anasayfa.widgetSil"])] },
  { kod: "HAZIR_YALNIZ_GORUNTULE", ad: "Yalnız görüntüleme", aciklama: "Her ekranı görür ve çıktı alır; hiçbir kaydı değiştiremez.",
    izinler: [...new Set([...SADECE_OKUMA, ...ALAN_GORME])] },
  { kod: "HAZIR_YALNIZ_GORUNTULE_GIZLI", ad: "Yalnız görüntüleme (maaşlar gizli)", aciklama: "Personel ve puantajı görür; ücret, IBAN, BES, icra, bordro, finans ve maliyet verisini görmez.",
    izinler: [...new Set([...MAAS_GIZLI, ...ALAN_GORME.filter((k) => !MAAS_ALANLARI.has(k))])] },

  ];
}

export async function hazirRolleriKur(db: Havuz): Promise<number> {
  return islem(db, async (q) => {
    if ((await q.query("SELECT 1 FROM ayar WHERE anahtar = 'hazir_roller_v1'")).rowCount) { await hazirRolleriEsitle(q); return 0; }
    let eklenen = 0;
    for (const r of hazirRoller()) {
      if ((await q.query("SELECT 1 FROM rol WHERE kod = $1", [r.kod])).rowCount) continue;
      await q.query("INSERT INTO rol (kod, ad, sistem, aciklama) VALUES ($1,$2,FALSE,$3)", [r.kod, r.ad, r.aciklama]);
      const g = (await q.query<{ id: number }>("INSERT INTO izin_grubu (kod, ad, aciklama) VALUES ($1,$2,$3) RETURNING id", [`G_${r.kod}`, `${r.ad} (hazır grup)`, r.aciklama])).rows[0]!;
      await q.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT $1, k, 'ver' FROM unnest($2::text[]) AS k WHERE EXISTS (SELECT 1 FROM izin WHERE kod = k)", [g.id, r.izinler]);
      await q.query("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ($1,$2)", [r.kod, g.id]);
      eklenen++;
    }
    await q.query("INSERT INTO ayar (anahtar, deger) VALUES ('hazir_roller_v1', '1') ON CONFLICT (anahtar) DO NOTHING");
    await hazirRolleriEsitle(q);
    return eklenen;
  });
}

/**
 * Hazır rolün tanımı sonradan genişlerse (yeni izin eklenirse) KULLANICININ DEĞİŞTİRMEDİĞİ hazır roller güncellenir; değiştirilenlere dokunulmaz.
 * "Değiştirilmemiş" = grubun şimdiki izin kümesi, en son uygulanan tanımın imzasıyla aynı (ayar: hazir_roller_imza_<ROL>).
 * İmzası olmayan (ilk sürümle kurulmuş) rol, yalnız o ilk sürümün tanımı içinde kalıyorsa (yasak yok, fazladan izin yok) değiştirilmemiş sayılır.
 */
async function hazirRolleriEsitle(q: Sorgulayici): Promise<void> {
  const ESKI_FAZLA = new Set(["avans.oku"]);  // ilk sürümde "maaşlar gizli" rolünde vardı, sonra çıkarıldı
  for (const r of hazirRoller()) {
    const g = (await q.query<{ id: number }>("SELECT id FROM izin_grubu WHERE kod = $1", [`G_${r.kod}`])).rows[0];
    if (!g) continue;
    const satirlar = (await q.query<{ izin_kod: string; durum: string }>("SELECT izin_kod, durum FROM izin_grubu_izin WHERE grup_id = $1", [g.id])).rows;
    const yeni = [...new Set(r.izinler)].filter((k) => KATALOG_KODLARI.has(k)).sort();
    const yeniImza = yeni.join(",");
    const anahtar = `hazir_roller_imza_${r.kod}`;
    const kayitli = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [anahtar])).rows[0]?.deger;
    const simdi = satirlar.filter((x) => x.durum === "ver").map((x) => x.izin_kod).sort();
    const yasakVar = satirlar.some((x) => x.durum !== "ver");
    const degismedi = !yasakVar && (kayitli !== undefined ? simdi.join(",") === kayitli : simdi.every((k) => yeni.includes(k) || ESKI_FAZLA.has(k)));
    if (degismedi && simdi.join(",") !== yeniImza) {
      await q.query("DELETE FROM izin_grubu_izin WHERE grup_id = $1", [g.id]);
      await q.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT $1, k, 'ver' FROM unnest($2::text[]) AS k WHERE EXISTS (SELECT 1 FROM izin WHERE kod = k)", [g.id, yeni]);
    }
    if (degismedi) await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [anahtar, yeniImza]);
  }
}

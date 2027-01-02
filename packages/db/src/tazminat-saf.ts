/**
 * Tazminat Bordrosu (saf): işten çıkanların kıdem ve ihbar tazminatı, kesintileri ve neti. Tutarlar çıkış kaydından, ihbarın vergisi çıkış
 * ayı bordro satırındaki `sonuc.tazminat` alanından gelir; burada hesap yapılmaz. SQLite ve PostgreSQL aynı tabloyu kurar.
 */
import { D, hizmetSuresi, type Decimal } from "@bordro/motor";
import { IHBAR_TAZMINATI, cikisSatiri, tazminatIhbari, tazminatSonucu, type CikisTutarlari } from "./bordro-saf.js";
import type { BordroSatiri, DonemDurumu, RaporTablosu } from "./tipler.js";

export interface TazminatKaydi extends CikisTutarlari {
  personel_id: number; istihdam_id: number | null; sicil_no: string | null; ad: string; soyad: string; sube: string; lokasyon_id: number | null;
  cikis_tarihi: string; cikis_kodu: string; kidem_baslangic: string; kidem_brut_kurus: number; kidem_damga_kurus: number; ihbar_gun: number | null;
  /** Arabuluculuk anlaşmasında KIDEM / IHBAR kalemi var (ödeme oradan yapılır) */
  arab_kidem: boolean | number; arab_ihbar: boolean | number;
  /** Açık icra/nafaka dosyası var */
  icra: boolean | number;
  /** Kullanıcı hukuk kayıtlarını göremez: arabuluculuk adı yazılmaz */
  hukukGizli?: boolean;
  onay_durumu?: 'KESINLESEN' | 'ESKI_KAYIT';
}
export interface TazminatFirmasi { kod: string; durum: DonemDurumu; kayitlar: ReadonlyArray<TazminatKaydi>; satirlar: ReadonlyArray<BordroSatiri> }

const CIKIS_ALANLARI: ReadonlyArray<readonly [string, string]> = [
  ["cikis_tarihi", "date"], ["cikis_kodu", "text"], ["kidem_baslangic", "date"], ["kidem_brut_kurus", "bigint"], ["kidem_damga_kurus", "bigint"],
  ["ihbar_kurus", "bigint"], ["ihbar_gun", "int"], ["izin_kurus", "bigint"], ["izin_tanimi", "text"],
];
const cikislarSql = (vt: "pg" | "sqlite") => {
  const oku = (ad: string, tur: string) => (vt === "pg" ? `(g.cikis_kaydi->>'${ad}')::${tur}` : `json_extract(g.cikis_kaydi, '$.${ad}')`);
  return `(SELECT ck.id, ck.personel_id, ${vt === "pg" ? "NULL::bigint" : "NULL"} AS istihdam_id, ${CIKIS_ALANLARI.map(([ad]) => `ck.${ad}`).join(", ")}, ck.ihbar_bordroya_yaz FROM cikis_kaydi ck
    UNION ALL SELECT ${oku("id", "bigint")}, g.personel_id, g.id, ${CIKIS_ALANLARI.map(([ad, tur]) => oku(ad, tur)).join(", ")}, COALESCE(${oku("ihbar_bordroya_yaz", "boolean")}, ${vt === "pg" ? "TRUE" : "1"})
      FROM istihdam_gecmisi g WHERE g.cikis_kaydi IS NOT NULL)`;
};
/**
 * Bütün çıkışlar (FROM içinde kullanılır): kartın çıkış kaydı + yeniden işe girişte `istihdam_gecmisi`ne arşivlenenler (`istihdam_id` dolu).
 * Kişi geri dönünce tazminatı, vergisi ve ödemesi kaybolmasın. Alanı olmayan eski arşivde ihbar ücret bordrosundadır.
 */
export const CIKISLAR_HAM_PG = cikislarSql("pg");
/** Taslaklar tahakkuk üretmez; izin ücretinin kaynağı çıkış kaydı olarak kalır. */
export const CIKISLAR_PG = `(SELECT c.id, c.personel_id, c.istihdam_id, c.cikis_tarihi, c.cikis_kodu, c.kidem_baslangic,
  CASE WHEN b.id IS NOT NULL THEN CASE WHEN b.durum='KESINLESEN' THEN b.kidem_brut_kurus ELSE 0 END WHEN o.oneri THEN 0 ELSE c.kidem_brut_kurus END AS kidem_brut_kurus,
  CASE WHEN b.id IS NOT NULL THEN CASE WHEN b.durum='KESINLESEN' THEN b.kidem_damga_kurus ELSE 0 END WHEN o.oneri THEN 0 ELSE c.kidem_damga_kurus END AS kidem_damga_kurus,
  CASE WHEN b.id IS NOT NULL THEN CASE WHEN b.durum='KESINLESEN' THEN b.ihbar_kurus ELSE 0 END WHEN o.oneri THEN 0 ELSE c.ihbar_kurus END AS ihbar_kurus,
  c.ihbar_gun, c.izin_kurus, c.izin_tanimi, CASE WHEN b.id IS NOT NULL THEN FALSE ELSE c.ihbar_bordroya_yaz END AS ihbar_bordroya_yaz
  FROM ${CIKISLAR_HAM_PG} c
  LEFT JOIN tazminat_bordrosu b ON b.personel_id=c.personel_id AND b.cikis_tarihi=c.cikis_tarihi
  LEFT JOIN LATERAL (SELECT CASE WHEN c.istihdam_id IS NULL THEN
    (SELECT ck.tazminat_oneri FROM cikis_kaydi ck WHERE ck.id=c.id)
    ELSE (SELECT COALESCE((g.cikis_kaydi->>'tazminat_oneri')::boolean,FALSE) FROM istihdam_gecmisi g WHERE g.id=c.istihdam_id) END AS oneri) o ON TRUE
  UNION ALL SELECT b.id,b.personel_id,NULL::bigint,b.cikis_tarihi,b.girdi->'cikis'->>'cikisKodu',
    (b.hesap->'cikis'->'girdi'->>'kidemBaslangic')::date,b.kidem_brut_kurus,b.kidem_damga_kurus,b.ihbar_kurus,
    (b.hesap->'cikis'->'ihbar'->>'gun')::int,0::bigint,NULL::text,FALSE
  FROM tazminat_bordrosu b WHERE b.durum='KESINLESEN' AND NOT EXISTS
    (SELECT 1 FROM ${CIKISLAR_HAM_PG} c WHERE c.personel_id=b.personel_id AND c.cikis_tarihi=b.cikis_tarihi))`;
export const CIKISLAR_SQLITE = cikislarSql("sqlite");

/** Bir firmanın bir aydaki tazminat kayıtları. `f` ve `d` sorgu değişkenlerinin adı. */
export const tazminatKaydiSql = (f: string, d: string, vt: "pg" | "sqlite") => {
  const ay = vt === "pg" ? "to_char(c.cikis_tarihi, 'YYYY-MM')" : "substr(c.cikis_tarihi, 1, 7)";
  const arab = (tur: string) => `EXISTS (SELECT 1 FROM arabuluculuk a JOIN arabuluculuk_kalem k ON k.arabuluculuk_id = a.id
    WHERE a.personel_id = c.personel_id AND a.firma_id = p.firma_id AND COALESCE(a.bordro_donemi, ${vt === 'pg' ? "to_char(COALESCE(a.anlasma_tarihi,a.basvuru_tarihi),'YYYY-MM')" : "substr(COALESCE(a.anlasma_tarihi,a.basvuru_tarihi),1,7)"}) = ${ay} AND a.durum IN ('ANLAŞMA', 'KAPANDI') AND k.yon = 'HAKEDİŞ' AND k.tur = '${tur}' AND k.tutar_kurus > 0)`;
  return `SELECT ${vt === 'pg' ? "CASE WHEN EXISTS (SELECT 1 FROM tazminat_bordrosu tb WHERE tb.personel_id=c.personel_id AND tb.cikis_tarihi=c.cikis_tarihi AND tb.durum='KESINLESEN') THEN 'KESINLESEN' ELSE 'ESKI_KAYIT' END" : "'ESKI_KAYIT'"} AS onay_durumu,
      c.personel_id, c.istihdam_id, p.sicil_no, p.ad, p.soyad, s.ad AS sube, p.lokasyon_id, c.cikis_tarihi, c.cikis_kodu, c.kidem_baslangic,
      c.kidem_brut_kurus, c.kidem_damga_kurus, c.ihbar_kurus, c.ihbar_gun, c.izin_kurus, c.izin_tanimi, c.ihbar_bordroya_yaz,
      ${arab("KIDEM")} AS arab_kidem, ${arab("IHBAR")} AS arab_ihbar,
      EXISTS (SELECT 1 FROM icra_dosyasi i WHERE i.personel_id = c.personel_id AND i.durum <> 'KAPANDI') AS icra
    FROM ${vt === "pg" ? CIKISLAR_PG : CIKISLAR_SQLITE} c JOIN personel p ON p.id = c.personel_id JOIN sube s ON s.id = p.sube_id
    WHERE p.firma_id = ${f} AND ${ay} = ${d} AND (c.kidem_brut_kurus > 0 OR c.ihbar_kurus > 0)
      ${vt === 'pg' ? "AND EXISTS (SELECT 1 FROM tazminat_bordrosu tb WHERE tb.personel_id=c.personel_id AND tb.cikis_tarihi=c.cikis_tarihi AND tb.durum='KESINLESEN')" : ''}
    ORDER BY c.cikis_tarihi, c.id`;
};

const gun = (t: string) => String(t).slice(0, 10);
const tl = (k: Decimal) => k.toFixed(2);
const trPara = (d: Decimal) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(d.toNumber())} TL`;
const PARA = ["kidemBrut", "kidemDamga", "kidemNet", "ihbarBrut", "ihbarGv", "ihbarDamga", "ihbarNet", "toplamBrut", "toplamVergi", "toplamNet"] as const;

export function tazminatBordrosuTablosu(firmalar: ReadonlyArray<TazminatFirmasi>, coklu: boolean, donem: string, grup?: { etiket: string; ids: ReadonlySet<number> } | null): RaporTablosu {
  const satirlar: RaporTablosu["satirlar"] = [];
  const toplam = Object.fromEntries(PARA.map((a) => [a, D(0)])) as Record<(typeof PARA)[number], Decimal>;
  let taslak = 0, icra = 0, hesapsiz = 0, istisna = 0;
  for (const f of firmalar) {
    for (const c of f.kayitlar) {
      if (grup && (c.lokasyon_id == null || !grup.ids.has(Number(c.lokasyon_id)))) continue;
      const satir = cikisSatiri(f.satirlar, Number(c.personel_id), c.istihdam_id);
      const ihbar = tazminatIhbari(c);
      const vergi = ihbar ? tazminatSonucu(satir?.sonuc) : null; // hesap satırda yapılır, burada yalnız okunur
      const not: string[] = [];
      const kidemBrut = D(Number(c.kidem_brut_kurus)).div(100), kidemDamga = D(Number(c.kidem_damga_kurus)).div(100);
      const t: Record<(typeof PARA)[number], Decimal> = {
        kidemBrut, kidemDamga, kidemNet: kidemBrut.minus(kidemDamga),
        ihbarBrut: D(ihbar).div(100), ihbarGv: D(vergi?.odenecekGv ?? 0), ihbarDamga: D(vergi?.damga ?? 0), ihbarNet: D(vergi?.net ?? 0),
        toplamBrut: D(0), toplamVergi: D(0), toplamNet: D(0),
      };
      if (ihbar && !vergi) { hesapsiz++; not.push("İhbarın vergisi hesaplanamadı"); }
      if (!ihbar && Number(c.ihbar_kurus) > 0) {
        const bordroda = satir?.puantaj.odemeler[IHBAR_TAZMINATI] ?? 0;
        istisna++;
        not.push(bordroda ? "İhbar ücret bordrosunda" : "İhbar ücret bordrosundan silinmiş");
      }
      if (c.arab_kidem || c.arab_ihbar) not.push(`${[c.arab_kidem && "Kıdem", c.arab_ihbar && "İhbar"].filter(Boolean).join(" ve ")} ${c.hukukGizli ? "bu listeden ödenmez, ödemesi ayrı" : "arabuluculuktan ödenir"}`);
      if (c.icra) { icra++; not.push("Açık icra/nafaka dosyası var"); }
      t.toplamBrut = t.kidemBrut.plus(t.ihbarBrut);
      t.toplamVergi = t.kidemDamga.plus(t.ihbarGv).plus(t.ihbarDamga);
      t.toplamNet = t.kidemNet.plus(t.ihbarNet);
      if (f.durum !== "KİLİTLİ") taslak++;
      for (const a of PARA) toplam[a] = toplam[a].plus(t[a]);
      const sure = hizmetSuresi(gun(c.kidem_baslangic), gun(c.cikis_tarihi));
      satirlar.push({
        personelId:Number(c.personel_id), onay:c.onay_durumu==='KESINLESEN'?'Kullanıcı kesinleştirdi':'Eski kayıt · onay bekliyor',
        ...(coklu ? { firma: f.kod } : {}), sicil: c.sicil_no ?? "", personel: `${c.ad} ${c.soyad}`, sube: c.sube, cikis: gun(c.cikis_tarihi), kod: c.cikis_kodu,
        sure: `${sure.yil}y ${sure.ay}a ${sure.gun}g`, ...Object.fromEntries(PARA.map((a) => [a, tl(t[a])])), not: not.join("; "),
      });
    }
  }
  const uyarilar: string[] = [];
  if (taslak) uyarilar.push("Bu ayın bordrosu kilitli değil; ihbarın gelir vergisi ücret bordrosu değiştikçe değişebilir. Muhasebeye göndermeden önce ayı kilitleyin.");
  if (hesapsiz) uyarilar.push(`${hesapsiz} kişinin ihbar vergisi hesaplanamadı (çıkış ayında ücret bordrosu satırı yok ya da hatalı); neti toplama girmedi.`);
  if (istisna) uyarilar.push(`${istisna} kişinin ihbarı ücret bordrosuna yazılmak üzere kayıtlı, burada yok. Buraya almak için Personel > İşten çıkış penceresinde istisna kutusunu kaldırıp kaydedin.`);
  if (icra) uyarilar.push(`${icra} kişinin açık icra/nafaka dosyası var. Tazminattan icra kesintisi otomatik yapılmaz; ödemeden önce kontrol edin (AÇIK).`);
  const [yil, ay] = donem.split("-");
  return {
    baslik: `Tazminat Bordrosu${grup ? ` · ${grup.etiket}` : ""} ${yil}/${ay}`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" }, { alan: "personel", baslik: "Ad Soyad", tur: "metin" }, { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "onay", baslik: "Onay durumu", tur: "metin" },
      { alan: "cikis", baslik: "Çıkış Tarihi", tur: "tarih" }, { alan: "kod", baslik: "Çıkış Kodu", tur: "metin" }, { alan: "sure", baslik: "Hizmet Süresi", tur: "metin" },
      { alan: "kidemBrut", baslik: "Kıdem Brüt", tur: "para" }, { alan: "kidemDamga", baslik: "Kıdem Damga", tur: "para" }, { alan: "kidemNet", baslik: "Kıdem Net", tur: "para" },
      { alan: "ihbarBrut", baslik: "İhbar Brüt", tur: "para" }, { alan: "ihbarGv", baslik: "İhbar Gelir Vergisi", tur: "para" }, { alan: "ihbarDamga", baslik: "İhbar Damga", tur: "para" }, { alan: "ihbarNet", baslik: "İhbar Net", tur: "para" },
      { alan: "toplamBrut", baslik: "Toplam Brüt", tur: "para" }, { alan: "toplamVergi", baslik: "Toplam Vergi", tur: "para" }, { alan: "toplamNet", baslik: "Net Ödenecek", tur: "para" },
      ...(satirlar.some((s) => s.not) ? [{ alan: "not", baslik: "Not", tur: "metin" as const }] : []),
    ],
    satirlar,
    toplam: { personel: `${satirlar.length} kişi`, ...Object.fromEntries(PARA.map((a) => [a, tl(toplam[a])])) },
    uyarilar,
    kpiler: [
      { etiket: "Kıdem (brüt)", deger: trPara(toplam.kidemBrut) },
      { etiket: "İhbar (brüt)", deger: trPara(toplam.ihbarBrut) },
      { etiket: "Muhtasara giden vergi", deger: trPara(toplam.toplamVergi), alt: "Gelir vergisi + damga" },
      { etiket: "Net ödenecek", deger: trPara(toplam.toplamNet), alt: `${satirlar.length} kişi` },
    ],
  };
}

/** Kaynağı kalmayan tazminat planı iptal edilirken yazılır; kaynak geri gelirse yalnız bu işaretli plan yeniden açılır (elle iptal açılmaz). */
export const TAZMINAT_IPTAL_NOTU = "Otomatik iptal: Tazminat Bordrosu'nda ödenecek tutar kalmadı";

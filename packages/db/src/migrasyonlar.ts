/**
 * Şema migration'ları. Sürüm `PRAGMA user_version` ile izlenir; her kayıt bir kez, sırayla, işlem içinde uygulanır.
 * Kurallar: yayınlanmış bir migration DEĞİŞTİRİLMEZ, yenisi eklenir. Para alanları tam sayı kuruş (`*_kurus`),
 * oranlar metin Decimal ("0.02"), tarihler ISO metin ("2026-11-01"), dönem "YYYY-MM".
 */
export interface Migrasyon {
  surum: number;
  ad: string;
  sql: string;
}

const zaman = "(strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime'))";

export const MIGRASYONLAR: readonly Migrasyon[] = [
  {
    surum: 1,
    ad: "temel şema: firma, şube, personel, parametre, ödeme tanımı, bordro, denetim izi",
    sql: `
CREATE TABLE firma (
  id            INTEGER PRIMARY KEY,
  kod           TEXT NOT NULL UNIQUE,            -- tanıtıcı ad
  unvan         TEXT NOT NULL,
  vergi_no      TEXT,
  vergi_dairesi TEXT,
  adres         TEXT,
  notlar        TEXT,
  aktif         INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma     TEXT NOT NULL DEFAULT ${zaman},
  guncelleme    TEXT NOT NULL DEFAULT ${zaman}
) STRICT;

CREATE TABLE sube (
  id                    INTEGER PRIMARY KEY,
  firma_id              INTEGER NOT NULL REFERENCES firma(id),
  kod                   TEXT NOT NULL,
  ad                    TEXT NOT NULL,
  sgk_sicil_no          TEXT,
  il                    TEXT,
  ilce                  TEXT,
  isveren_istisna_orani TEXT NOT NULL DEFAULT '0.02',
  aktif                 INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma             TEXT NOT NULL DEFAULT ${zaman},
  guncelleme            TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (firma_id, kod)
) STRICT;

CREATE TABLE personel (
  id                       INTEGER PRIMARY KEY,
  firma_id                 INTEGER NOT NULL REFERENCES firma(id),
  sube_id                  INTEGER NOT NULL REFERENCES sube(id),
  ad                       TEXT NOT NULL,
  soyad                    TEXT NOT NULL,
  tc_kimlik_no             TEXT,
  sgk_sicil_no             TEXT,
  cinsiyet                 TEXT CHECK (cinsiyet IN ('E', 'K')),
  dogum_tarihi             TEXT,
  ise_giris                TEXT NOT NULL,
  isten_cikis              TEXT,
  cikis_nedeni             TEXT,
  grup                     TEXT NOT NULL DEFAULT 'NORMAL',
  ucret_kurus              INTEGER NOT NULL DEFAULT 0,
  ucret_tipi               TEXT NOT NULL DEFAULT 'DİĞER' CHECK (ucret_tipi IN ('ASGARİ', 'DİĞER')),
  ucret_sekli              TEXT NOT NULL DEFAULT 'AYLIK' CHECK (ucret_sekli IN ('AYLIK', 'GÜNLÜK')),
  tahakkuk_sekli           TEXT NOT NULL DEFAULT 'NET' CHECK (tahakkuk_sekli IN ('NET', 'BRÜT')),
  kanun_no                 TEXT NOT NULL DEFAULT '05510',
  engelli_derece           INTEGER CHECK (engelli_derece IN (1, 2, 3)),
  ise_giris_devir_kurus    INTEGER NOT NULL DEFAULT 0,
  ise_giris_au_devir_kurus INTEGER NOT NULL DEFAULT 0,
  asgari_istisna_uygula    INTEGER NOT NULL DEFAULT 1 CHECK (asgari_istisna_uygula IN (0, 1)),
  iban                     TEXT,
  notlar                   TEXT,
  olusturma                TEXT NOT NULL DEFAULT ${zaman},
  guncelleme               TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_personel_sube ON personel (sube_id);
CREATE UNIQUE INDEX ux_personel_tc ON personel (firma_id, tc_kimlik_no) WHERE tc_kimlik_no IS NOT NULL;

-- Yasal parametre geçersiz kılma (motorun yerleşik setleri varsayılan; firma_id NULL = genel)
CREATE TABLE parametre_seti (
  id        INTEGER PRIMARY KEY,
  baslangic TEXT NOT NULL,                       -- 'YYYY-MM'
  firma_id  INTEGER REFERENCES firma(id),
  veri      TEXT NOT NULL CHECK (json_valid(veri)),
  aciklama  TEXT,
  UNIQUE (baslangic, firma_id)
) STRICT;

-- Zirve: Ayar Bilgileri > Ek Ödeme Bilgileri
CREATE TABLE odeme_tanimi (
  id        INTEGER PRIMARY KEY,
  firma_id  INTEGER REFERENCES firma(id),        -- NULL = genel
  baslangic TEXT NOT NULL,                       -- 'YYYY-MM'
  ad        TEXT NOT NULL,
  net_mi    INTEGER NOT NULL DEFAULT 1 CHECK (net_mi IN (0, 1)),
  sgk_li    INTEGER NOT NULL DEFAULT 1 CHECK (sgk_li IN (0, 1)),
  gv_li     INTEGER NOT NULL DEFAULT 1 CHECK (gv_li IN (0, 1)),
  damga_li  INTEGER NOT NULL DEFAULT 1 CHECK (damga_li IN (0, 1)),
  sekil     TEXT NOT NULL DEFAULT 'AÜ' CHECK (sekil IN ('AÜ', 'GÜ', 'SABİT')),
  UNIQUE (firma_id, baslangic, ad)
) STRICT;

CREATE TABLE bordro_donemi (
  id          INTEGER PRIMARY KEY,
  sube_id     INTEGER NOT NULL REFERENCES sube(id),
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  puantaj_no  INTEGER NOT NULL DEFAULT 1,
  durum       TEXT NOT NULL DEFAULT 'TASLAK' CHECK (durum IN ('TASLAK', 'KİLİTLİ')),
  hesaplama   TEXT,
  kilit_zamani TEXT,
  UNIQUE (sube_id, yil, ay, puantaj_no)
) STRICT;

CREATE TABLE bordro_satiri (
  id                   INTEGER PRIMARY KEY,
  donem_id             INTEGER NOT NULL REFERENCES bordro_donemi(id) ON DELETE CASCADE,
  personel_id          INTEGER NOT NULL REFERENCES personel(id),
  girdi                TEXT NOT NULL CHECK (json_valid(girdi)),
  sonuc                TEXT NOT NULL CHECK (json_valid(sonuc)),
  brut_toplam_kurus    INTEGER NOT NULL,
  net_odenecek_kurus   INTEGER NOT NULL,
  gv_matrahi_kurus     INTEGER NOT NULL,
  devir_sonra_kurus    INTEGER NOT NULL,
  au_devir_sonra_kurus INTEGER NOT NULL,
  UNIQUE (donem_id, personel_id)
) STRICT;
CREATE INDEX ix_bordro_satiri_personel ON bordro_satiri (personel_id);

CREATE TABLE denetim_izi (
  id        INTEGER PRIMARY KEY,
  zaman     TEXT NOT NULL DEFAULT ${zaman},
  kullanici TEXT NOT NULL,
  tablo     TEXT NOT NULL,
  kayit_id  INTEGER NOT NULL,
  islem     TEXT NOT NULL CHECK (islem IN ('EKLE', 'GÜNCELLE', 'SİL')),
  eski      TEXT,
  yeni      TEXT
) STRICT;
CREATE INDEX ix_denetim_kayit ON denetim_izi (tablo, kayit_id);

CREATE TABLE ayar (
  anahtar TEXT PRIMARY KEY,
  deger   TEXT NOT NULL
) STRICT;
`,
  },
  {
    surum: 2,
    ad: "personel kartı alanları, kesinti tanımı, varsayılan ödeme/kesinti tanımları",
    sql: `
-- Personel kartı (Zirve: Sicil, Kimlik/Adres, Öğrenim/Banka sekmeleri)
ALTER TABLE personel ADD COLUMN baba_adi TEXT;
ALTER TABLE personel ADD COLUMN ana_adi TEXT;
ALTER TABLE personel ADD COLUMN dogum_yeri TEXT;
ALTER TABLE personel ADD COLUMN telefon TEXT;
ALTER TABLE personel ADD COLUMN eposta TEXT;
ALTER TABLE personel ADD COLUMN adres TEXT;
ALTER TABLE personel ADD COLUMN ogrenim TEXT;
ALTER TABLE personel ADD COLUMN banka_adi TEXT;
ALTER TABLE personel ADD COLUMN departman TEXT;
ALTER TABLE personel ADD COLUMN gorev TEXT;
ALTER TABLE personel ADD COLUMN meslek_kodu TEXT;
ALTER TABLE personel ADD COLUMN kidem_baslangic TEXT;
ALTER TABLE personel ADD COLUMN sozlesme_turu TEXT NOT NULL DEFAULT 'BELİRSİZ'
  CHECK (sozlesme_turu IN ('BELİRSİZ', 'BELİRLİ', 'KISMİ SÜRELİ'));

-- NULL firma_id (genel tanım) UNIQUE kısıtında ayrı sayıldığından tekilliği indeksle sağla
CREATE UNIQUE INDEX ux_odeme_tanimi ON odeme_tanimi (ifnull(firma_id, 0), baslangic, ad);
ALTER TABLE odeme_tanimi ADD COLUMN sira INTEGER NOT NULL DEFAULT 100;

-- Zirve: Ayar Bilgileri > Ek Kesinti Bilgileri (hangi matrahlardan düşülür). Motor şimdilik yalnız
-- toplam sair kesintiyi netten düşer; matrah bayrakları ve kesinti sırası AÇIK.
CREATE TABLE kesinti_tanimi (
  id                   INTEGER PRIMARY KEY,
  firma_id             INTEGER REFERENCES firma(id),
  baslangic            TEXT NOT NULL,
  ad                   TEXT NOT NULL,
  sgk_matrahindan      INTEGER NOT NULL DEFAULT 0 CHECK (sgk_matrahindan IN (0, 1)),
  gv_matrahindan       INTEGER NOT NULL DEFAULT 0 CHECK (gv_matrahindan IN (0, 1)),
  damga_matrahindan    INTEGER NOT NULL DEFAULT 0 CHECK (damga_matrahindan IN (0, 1)),
  isci_prim_tutarindan INTEGER NOT NULL DEFAULT 0 CHECK (isci_prim_tutarindan IN (0, 1)),
  sira                 INTEGER NOT NULL DEFAULT 100
) STRICT;
CREATE UNIQUE INDEX ux_kesinti_tanimi ON kesinti_tanimi (ifnull(firma_id, 0), baslangic, ad);

-- Varsayılan (genel) tanımlar: 2026 Zirve verisine göre; firmaya özel tanım bunları geçersiz kılar.
INSERT INTO odeme_tanimi (firma_id, baslangic, ad, net_mi, sgk_li, gv_li, damga_li, sekil, sira) VALUES
  (NULL, '2026-01', 'ALACAK İZİN',               1, 1, 1, 1, 'AÜ', 1),
  (NULL, '2026-01', 'DİĞER ÖDEMELER',            1, 1, 1, 1, 'AÜ', 2),
  (NULL, '2026-01', 'EK ÖDEME',                  1, 1, 1, 1, 'AÜ', 3),
  (NULL, '2026-01', 'GEÇMİŞ DÖNEM FAZLA MESAİ',  1, 1, 1, 1, 'AÜ', 4),
  (NULL, '2026-01', 'GEÇMİŞ DÖNEM TEŞVİK PRİMİ', 1, 1, 1, 1, 'AÜ', 5),
  (NULL, '2026-01', 'HUZUR HAKKI',               1, 0, 1, 1, 'AÜ', 6),
  (NULL, '2026-01', 'İKRAMİYE',                  1, 1, 1, 1, 'AÜ', 7),
  (NULL, '2026-01', 'KASA TAZMİNATI',            1, 0, 1, 1, 'AÜ', 8),
  (NULL, '2026-01', 'KİRA YARDIMI',              1, 1, 1, 1, 'AÜ', 9),
  (NULL, '2026-01', 'TEŞVİK PRİMİ',              1, 1, 1, 1, 'AÜ', 10),
  (NULL, '2026-01', 'UGBT',                      1, 1, 1, 1, 'AÜ', 11),
  (NULL, '2026-01', 'YABANCI DİL ÜCRETİ',        1, 1, 1, 1, 'AÜ', 12),
  (NULL, '2026-01', 'YEMEK ÜCRETİ',              1, 1, 1, 1, 'AÜ', 13),
  (NULL, '2026-01', 'YILLIK İZİN ÜCRETİ',        1, 1, 1, 1, 'AÜ', 14),
  (NULL, '2026-01', 'YOL ÜCRETİ',                1, 1, 1, 1, 'AÜ', 15);

-- Zirve ayar ekranı (Kasım 2026): AVANS işçi prim tutarı "Evet" (anlamı AÇIK), HACİZ hepsi "Hayır".
INSERT INTO kesinti_tanimi (firma_id, baslangic, ad, sgk_matrahindan, gv_matrahindan, damga_matrahindan, isci_prim_tutarindan, sira) VALUES
  (NULL, '2026-01', 'AVANS KESİNTİSİ',  0, 0, 0, 1, 1),
  (NULL, '2026-01', 'HACİZ KESİNTİSİ',  0, 0, 0, 0, 2),
  (NULL, '2026-01', 'NAFAKA KESİNTİSİ', 0, 0, 0, 0, 3),
  (NULL, '2026-01', 'BES KESİNTİSİ',    0, 0, 0, 0, 4);
`,
  },
  {
    surum: 3,
    ad: "Zirve aktarımı: başlangıç ayı ve o aya devreden kümülatif matrahlar",
    sql: `
-- Aktarım ayında (aynı yıl) önceki bordro satırı yoksa devir buradan alınır.
ALTER TABLE personel ADD COLUMN aktarim_donemi TEXT;                 -- 'YYYY-MM'
ALTER TABLE personel ADD COLUMN aktarim_devir_kurus INTEGER NOT NULL DEFAULT 0;
ALTER TABLE personel ADD COLUMN aktarim_au_devir_kurus INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    surum: 4,
    ad: "izin ve avans",
    sql: `
-- İzin: ÜCRETSİZ / RAPOR / DEVAMSIZLIK prim gününü düşürür; YILLIK ve MAZERET ücretlidir.
-- gun: YILLIK için iş günü (bakiyeden düşen), diğerleri takvim günü. Yarım gün olabilir.
CREATE TABLE izin (
  id          INTEGER PRIMARY KEY,
  personel_id INTEGER NOT NULL REFERENCES personel(id),
  tur         TEXT NOT NULL CHECK (tur IN ('YILLIK', 'MAZERET', 'RAPOR', 'ÜCRETSİZ', 'DEVAMSIZLIK')),
  baslangic   TEXT NOT NULL,
  bitis       TEXT NOT NULL CHECK (bitis >= baslangic),
  gun         REAL NOT NULL CHECK (gun >= 0),
  aciklama    TEXT,
  olusturma   TEXT NOT NULL DEFAULT ${zaman},
  guncelleme  TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_izin_personel ON izin (personel_id, baslangic);

-- Avans: kesinti_donemi ayının bordrosunda AVANS KESİNTİSİ olarak otomatik düşülür.
CREATE TABLE avans (
  id             INTEGER PRIMARY KEY,
  personel_id    INTEGER NOT NULL REFERENCES personel(id),
  tarih          TEXT NOT NULL,
  tutar_kurus    INTEGER NOT NULL CHECK (tutar_kurus > 0),
  kesinti_donemi TEXT NOT NULL CHECK (kesinti_donemi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  aciklama       TEXT,
  olusturma      TEXT NOT NULL DEFAULT ${zaman},
  guncelleme     TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_avans_personel ON avans (personel_id, kesinti_donemi);

-- Yıllık izin açılış bakiyesi: devir_tarihi itibarıyla kalan gün (önceki hak/kullanımlar buna dahil).
ALTER TABLE personel ADD COLUMN yillik_izin_devir_gun REAL NOT NULL DEFAULT 0;
ALTER TABLE personel ADD COLUMN yillik_izin_devir_tarihi TEXT;
`,
  },
  {
    surum: 5,
    ad: "otomatik BES",
    sql: `
-- Zirve: Otomatik BES / Özel Sigorta sekmesi. Taban SGK matrahı, en az %3, tam TL (kuruş atılır).
-- bes_sekli NULL = %3; ORAN = bes_orani (%3'ten az olamaz); TUTAR = bes_tutar_kurus (%3'ün altına düşmez).
-- bes_cikis_tarihi: cayma/çıkış; bu tarihin ayından itibaren kesilmez.
ALTER TABLE personel ADD COLUMN bes_uygula INTEGER NOT NULL DEFAULT 0 CHECK (bes_uygula IN (0, 1));
ALTER TABLE personel ADD COLUMN bes_cikis_tarihi TEXT;
ALTER TABLE personel ADD COLUMN bes_sekli TEXT CHECK (bes_sekli IN ('ORAN', 'TUTAR'));
ALTER TABLE personel ADD COLUMN bes_orani TEXT;
ALTER TABLE personel ADD COLUMN bes_tutar_kurus INTEGER CHECK (bes_tutar_kurus >= 0);
`,
  },
  {
    surum: 6,
    ad: "Database bölümü: sorgu şablonları ve hazır görünümler",
    sql: `
CREATE TABLE sorgu_sablonu (
  id         INTEGER PRIMARY KEY,
  klasor     TEXT NOT NULL DEFAULT 'Genel',
  ad         TEXT NOT NULL,
  aciklama   TEXT,
  sql        TEXT NOT NULL,
  olusturma  TEXT NOT NULL DEFAULT ${zaman},
  guncelleme TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (klasor, ad)
) STRICT;

-- Okumayı kolaylaştıran görünümler (yalnız SELECT; para TL olarak da verilir).
CREATE VIEW v_personel AS
SELECT p.id, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan, p.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
       p.ad, p.soyad, p.tc_kimlik_no, p.grup, p.ise_giris, p.isten_cikis,
       p.ucret_kurus / 100.0 AS ucret_tl, p.ucret_tipi, p.ucret_sekli, p.tahakkuk_sekli, p.kanun_no,
       p.departman, p.gorev, p.bes_uygula
FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id;

CREATE VIEW v_bordro AS
SELECT d.yil, d.ay, d.durum, d.puantaj_no, f.id AS firma_id, f.kod AS firma_kod, s.id AS sube_id, s.kod AS sube_kod,
       p.id AS personel_id, p.ad, p.soyad,
       b.brut_toplam_kurus / 100.0 AS brut_toplam_tl, b.net_odenecek_kurus / 100.0 AS net_odenecek_tl,
       b.gv_matrahi_kurus / 100.0 AS gv_matrahi_tl, b.devir_sonra_kurus / 100.0 AS devir_sonra_tl,
       b.girdi, b.sonuc
FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
JOIN firma f ON f.id = s.firma_id JOIN personel p ON p.id = b.personel_id;

INSERT INTO sorgu_sablonu (klasor, ad, aciklama, sql) VALUES
('Örnekler', 'Firma bazında personel sayısı', 'Aktif (çıkmamış) personel sayısı',
 'SELECT firma_kod, firma_unvan, COUNT(*) AS personel
FROM v_personel
WHERE isten_cikis IS NULL
GROUP BY firma_id
ORDER BY personel DESC'),
('Örnekler', 'Dönem bordro toplamı', 'Parametreler: :yil, :ay',
 'SELECT firma_kod, sube_kod, COUNT(*) AS kisi, SUM(brut_toplam_tl) AS brut, SUM(net_odenecek_tl) AS net
FROM v_bordro
WHERE yil = :yil AND ay = :ay
GROUP BY firma_id, sube_id'),
('Örnekler', 'Son değişiklikler', 'Denetim izinden son 100 kayıt',
 'SELECT zaman, kullanici, tablo, kayit_id, islem, yeni
FROM denetim_izi
ORDER BY id DESC
LIMIT 100');
`,
  },
  {
    surum: 7,
    ad: "her ay tekrarlanan ödeme/kesinti tanımları",
    sql: `
-- tekrar = 1: kalem, elle değiştirilmedikçe personelin önceki kayıtlı ayındaki tutarla her ay otomatik gelir
-- (Kasa Tazminatı gibi sabit ödemeler). 0: yalnız girildiği ayda kalır (Teşvik Primi gibi değişkenler).
-- Varsayılanlar TZ2026'da önceki ayla aynı tutar oranına göre: Kasa %86, Huzur %100, Kira %100, Yemek %86,
-- Yol %79, Ek Ödeme %89, Nafaka %100; Teşvik %1, İkramiye/Alacak İzin/Yıllık İzin %0, Haciz %12.
ALTER TABLE odeme_tanimi ADD COLUMN tekrar INTEGER NOT NULL DEFAULT 0 CHECK (tekrar IN (0, 1));
ALTER TABLE kesinti_tanimi ADD COLUMN tekrar INTEGER NOT NULL DEFAULT 0 CHECK (tekrar IN (0, 1));
UPDATE odeme_tanimi SET tekrar = 1 WHERE firma_id IS NULL
  AND ad IN ('EK ÖDEME', 'HUZUR HAKKI', 'KASA TAZMİNATI', 'KİRA YARDIMI', 'YEMEK ÜCRETİ', 'YOL ÜCRETİ');
UPDATE kesinti_tanimi SET tekrar = 1 WHERE firma_id IS NULL AND ad = 'NAFAKA KESİNTİSİ';
`,
  },
  {
    surum: 8,
    ad: "kısmi istisnalar, teşvik ayarı, aile bilgisi, icra/nafaka dosyaları",
    sql: `
-- Ödemenin kısmi istisna türü: tutarın yasal sınıra kadar olan kısmı SGK/GV/damga matrahına girmez
-- (sınırlar motorda yıllık: YEMEK, YOL, ÇOCUK, AİLE, SAĞLIK). NULL = istisna yok (tanım bayrakları geçerli).
ALTER TABLE odeme_tanimi ADD COLUMN istisna_turu TEXT CHECK (istisna_turu IN ('YEMEK', 'YOL', 'ÇOCUK', 'AİLE', 'SAĞLIK'));
INSERT INTO odeme_tanimi (firma_id, baslangic, ad, net_mi, sgk_li, gv_li, damga_li, sekil, sira, tekrar, istisna_turu) VALUES
  (NULL, '2026-01', 'ÇOCUK YARDIMI',         1, 1, 1, 1, 'AÜ', 16, 1, 'ÇOCUK'),
  (NULL, '2026-01', 'AİLE YARDIMI',          1, 1, 1, 1, 'AÜ', 17, 1, 'AİLE'),
  (NULL, '2026-01', 'ÖZEL SAĞLIK SİGORTASI', 1, 1, 1, 1, 'AÜ', 18, 1, 'SAĞLIK'),
  (NULL, '2026-01', 'YEMEK BEDELİ (KART)',   1, 1, 1, 1, 'AÜ', 19, 1, 'YEMEK');

-- Çocuk / aile yardımı istisnası için
ALTER TABLE personel ADD COLUMN evli INTEGER NOT NULL DEFAULT 0 CHECK (evli IN (0, 1));
ALTER TABLE personel ADD COLUMN cocuk_sayisi INTEGER NOT NULL DEFAULT 0 CHECK (cocuk_sayisi >= 0);
ALTER TABLE personel ADD COLUMN cocuk_0_6_sayisi INTEGER NOT NULL DEFAULT 0 CHECK (cocuk_0_6_sayisi >= 0);

-- 14857 engelli teşvikinde asgari ücreti aşan matraha şubenin 5510 oranı uygulansın mı
-- (TZ2026: 20 satırda evet, 37 satırda hayır -> şube/firma ayarı).
ALTER TABLE sube ADD COLUMN engelli_asan_istisna INTEGER NOT NULL DEFAULT 1 CHECK (engelli_asan_istisna IN (0, 1));

-- İcra (haciz) ve nafaka dosyaları: bordroda HACİZ / NAFAKA KESİNTİSİ otomatik hesaplanır (İİK 83).
CREATE TABLE icra_dosyasi (
  id                INTEGER PRIMARY KEY,
  personel_id       INTEGER NOT NULL REFERENCES personel(id),
  tur               TEXT NOT NULL DEFAULT 'HACİZ' CHECK (tur IN ('HACİZ', 'NAFAKA')),
  sira              INTEGER NOT NULL DEFAULT 1,
  icra_dairesi      TEXT,
  dosya_no          TEXT,
  alacakli          TEXT,
  toplam_borc_kurus INTEGER CHECK (toplam_borc_kurus IS NULL OR toplam_borc_kurus >= 0),
  oran              TEXT NOT NULL DEFAULT '0.25',
  aylik_tutar_kurus INTEGER CHECK (aylik_tutar_kurus IS NULL OR aylik_tutar_kurus >= 0),
  baslangic         TEXT NOT NULL CHECK (baslangic GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  bitis             TEXT CHECK (bitis IS NULL OR bitis GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  aktif             INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  aciklama          TEXT,
  olusturma         TEXT NOT NULL DEFAULT ${zaman},
  guncelleme        TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_icra_personel ON icra_dosyasi (personel_id, sira);
`,
  },
  {
    surum: 9,
    ad: "işten çıkış: kıdem, ihbar, kullanılmayan izin ücreti",
    sql: `
-- Personel başına tek çıkış kaydı. Tutarlar kayıt anında hesaplanıp saklanır (bordro ve döküm bunları kullanır).
-- ihbar_gun NULL = yasal süre (4857 m.17). izin_gun ondalıklı metin ("7.5").
CREATE TABLE cikis_kaydi (
  id                     INTEGER PRIMARY KEY,
  personel_id            INTEGER NOT NULL UNIQUE REFERENCES personel(id),
  cikis_tarihi           TEXT NOT NULL CHECK (cikis_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  cikis_kodu             TEXT NOT NULL,
  kidem_baslangic        TEXT NOT NULL,
  giydirilmis_brut_kurus INTEGER NOT NULL CHECK (giydirilmis_brut_kurus >= 0),
  kidem_hak              INTEGER NOT NULL DEFAULT 0 CHECK (kidem_hak IN (0, 1)),
  ihbar_hak              INTEGER NOT NULL DEFAULT 0 CHECK (ihbar_hak IN (0, 1)),
  ihbar_gun              INTEGER CHECK (ihbar_gun IS NULL OR ihbar_gun >= 0),
  izin_gun               TEXT NOT NULL DEFAULT '0',
  kidem_brut_kurus       INTEGER NOT NULL DEFAULT 0,
  kidem_damga_kurus      INTEGER NOT NULL DEFAULT 0,
  ihbar_kurus            INTEGER NOT NULL DEFAULT 0,
  izin_kurus             INTEGER NOT NULL DEFAULT 0,
  izin_tanimi            TEXT,
  aciklama               TEXT,
  olusturma              TEXT NOT NULL DEFAULT ${zaman},
  guncelleme             TEXT NOT NULL DEFAULT ${zaman}
) STRICT;

-- İhbar tazminatı brüt kalem: SGK'sız, GV ve damgalı (GVK 61, SGK 5510 m.80). Kıdem bordroya girmez (yalnız damga; dökümde).
-- Brüt ücretli personelin kullanılmayan izin ücreti için brüt tanım (net ücretlilerde mevcut YILLIK İZİN ÜCRETİ, NET).
INSERT INTO odeme_tanimi (firma_id, baslangic, ad, net_mi, sgk_li, gv_li, damga_li, sekil, sira, tekrar) VALUES
  (NULL, '2026-01', 'İHBAR TAZMİNATI',           0, 0, 1, 1, 'AÜ', 20, 0),
  (NULL, '2026-01', 'YILLIK İZİN ÜCRETİ (BRÜT)', 0, 1, 1, 1, 'AÜ', 21, 0);
`,
  },
  {
    surum: 10,
    ad: "beyanname: firma vergi dairesi kodu, telefon, e-posta",
    sql: `
-- GİB e-Beyanname (MUHSGK) zorunlu alanları: vdKodu (6 hane), mükellef telefonu (alan kodu 3 + numara 7 hane).
ALTER TABLE firma ADD COLUMN vergi_dairesi_kodu TEXT;
ALTER TABLE firma ADD COLUMN telefon TEXT;
ALTER TABLE firma ADD COLUMN eposta TEXT;
`,
  },
  {
    surum: 11,
    ad: "çalışma lokasyonu (SGK şubesinden ayrı)",
    sql: `
-- Personelin fiilen çalıştığı yer; SGK işyeri (şube) ile aynı olmak zorunda değil. Raporlarda gruplama içindir.
-- Bordro satırı o ayın lokasyonunu girdi JSON'unda (lokasyonId) saklar; kart sonradan değişse de kilitli ay değişmez.
CREATE TABLE lokasyon (
  id         INTEGER PRIMARY KEY,
  firma_id   INTEGER NOT NULL REFERENCES firma(id),
  kod        TEXT NOT NULL,
  ad         TEXT NOT NULL,
  adres      TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma  TEXT NOT NULL DEFAULT ${zaman},
  guncelleme TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (firma_id, kod)
) STRICT;
ALTER TABLE personel ADD COLUMN lokasyon_id INTEGER REFERENCES lokasyon(id);
CREATE INDEX ix_personel_lokasyon ON personel (lokasyon_id);

DROP VIEW v_personel;
CREATE VIEW v_personel AS
SELECT p.id, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan, p.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
       p.lokasyon_id, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad,
       p.ad, p.soyad, p.tc_kimlik_no, p.grup, p.ise_giris, p.isten_cikis,
       p.ucret_kurus / 100.0 AS ucret_tl, p.ucret_tipi, p.ucret_sekli, p.tahakkuk_sekli, p.kanun_no,
       p.departman, p.gorev, p.bes_uygula
FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id;
`,
  },
  {
    surum: 12,
    ad: "belge şablonları (Word) ve personel özlük belgeleri",
    sql: `
-- Word şablonu (docxtpl / Jinja2 değişkenleri). firma_id NULL = tüm firmalar. Dosya içeriği DB'de (yedek ve kopyaya girer).
CREATE TABLE belge_sablonu (
  id         INTEGER PRIMARY KEY,
  firma_id   INTEGER REFERENCES firma(id),
  ad         TEXT NOT NULL,
  tur        TEXT NOT NULL,
  dosya_adi  TEXT NOT NULL,
  icerik     BLOB NOT NULL,
  aciklama   TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma  TEXT NOT NULL DEFAULT ${zaman},
  guncelleme TEXT NOT NULL DEFAULT ${zaman}
) STRICT;

-- Personelin özlük dosyası: üretilen belgeler ve taranmış/imzalı belgeler (PDF, resim, Word).
CREATE TABLE personel_belgesi (
  id          INTEGER PRIMARY KEY,
  personel_id INTEGER NOT NULL REFERENCES personel(id),
  ad          TEXT NOT NULL,
  tur         TEXT NOT NULL,
  tarih       TEXT NOT NULL,
  dosya_adi   TEXT NOT NULL,
  icerik      BLOB NOT NULL,
  boyut       INTEGER NOT NULL,
  aciklama    TEXT,
  olusturma   TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_personel_belgesi ON personel_belgesi (personel_id, tarih);
`,
  },
  {
    surum: 13,
    ad: "istihdam geçmişi: aynı işverende önceki çalışma dönemleri (yeniden işe giriş)",
    sql: `
-- Personel kartı içinde bulunulan (son) dönemi tutar; daha önce bitmiş dönemler burada. Bordro, ay hangi döneme düşüyorsa
-- o dönemin giriş/çıkış tarihlerini kullanır (prim günü, SGK giriş/çıkış günü, çıkış nedeni).
-- cikis_kaydi: yeniden girişte o dönemin kıdem/ihbar kaydının JSON kopyası (cikis_kaydi tablosu personel başına tek kayıt).
CREATE TABLE istihdam_gecmisi (
  id           INTEGER PRIMARY KEY,
  personel_id  INTEGER NOT NULL REFERENCES personel(id),
  ise_giris    TEXT NOT NULL CHECK (ise_giris GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  isten_cikis  TEXT NOT NULL CHECK (isten_cikis GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  cikis_nedeni TEXT,
  aciklama     TEXT,
  cikis_kaydi  TEXT,
  olusturma    TEXT NOT NULL DEFAULT ${zaman},
  guncelleme   TEXT NOT NULL DEFAULT ${zaman},
  CHECK (isten_cikis >= ise_giris),
  UNIQUE (personel_id, ise_giris)
) STRICT;
`,
  },
  {
    surum: 14,
    ad: "FAZLA MESAİ ödeme tanımı: tutar olarak girilen fazla mesai (Zirve 'Fazla Mesai' ek ödeme sütunu)",
    sql: `
-- Saatle hesaplanan F.Mesai 1/2'den ayrı; Zirve sütun sırasında EK ÖDEME'den sonra (motor ODEME_SIRASI ile aynı).
UPDATE odeme_tanimi SET sira = sira + 1 WHERE firma_id IS NULL AND sira >= 4;
INSERT OR IGNORE INTO odeme_tanimi (firma_id, baslangic, ad, net_mi, sgk_li, gv_li, damga_li, sekil, sira)
  VALUES (NULL, '2026-01', 'FAZLA MESAİ', 1, 1, 1, 1, 'AÜ', 4);
`,
  },
  {
    surum: 15,
    ad: "çift bordro: ay içinde çıkıp yeniden girişte her dönemin ayrı bordro satırı; önceki dönemin şube/grup/ücret/devirleri",
    sql: `
-- Önceki dönemin bordro bilgileri (boş = karttaki değer). Aynı ayda yeni girişle biten dönem bu değerlerle ayrı satır açar.
ALTER TABLE istihdam_gecmisi ADD COLUMN sube_id INTEGER REFERENCES sube(id);
ALTER TABLE istihdam_gecmisi ADD COLUMN grup TEXT;
ALTER TABLE istihdam_gecmisi ADD COLUMN ucret_kurus INTEGER CHECK (ucret_kurus IS NULL OR ucret_kurus >= 0);
ALTER TABLE istihdam_gecmisi ADD COLUMN ucret_sekli TEXT CHECK (ucret_sekli IS NULL OR ucret_sekli IN ('AYLIK', 'GÜNLÜK'));
ALTER TABLE istihdam_gecmisi ADD COLUMN ise_giris_devir_kurus INTEGER;
ALTER TABLE istihdam_gecmisi ADD COLUMN ise_giris_au_devir_kurus INTEGER;

-- bordro_satiri: istihdam_id = o ayda yeni girişle biten (önceki) dönem; ayın son dönemi NULL. Anahtar (dönem, personel, dönem).
DROP VIEW v_bordro;
CREATE TABLE bordro_satiri_yeni (
  id                   INTEGER PRIMARY KEY,
  donem_id             INTEGER NOT NULL REFERENCES bordro_donemi(id) ON DELETE CASCADE,
  personel_id          INTEGER NOT NULL REFERENCES personel(id),
  istihdam_id          INTEGER REFERENCES istihdam_gecmisi(id),
  girdi                TEXT NOT NULL CHECK (json_valid(girdi)),
  sonuc                TEXT NOT NULL CHECK (json_valid(sonuc)),
  brut_toplam_kurus    INTEGER NOT NULL,
  net_odenecek_kurus   INTEGER NOT NULL,
  gv_matrahi_kurus     INTEGER NOT NULL,
  devir_sonra_kurus    INTEGER NOT NULL,
  au_devir_sonra_kurus INTEGER NOT NULL
) STRICT;
INSERT INTO bordro_satiri_yeni (id, donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus,
  devir_sonra_kurus, au_devir_sonra_kurus)
SELECT id, donem_id, personel_id, girdi, sonuc, brut_toplam_kurus, net_odenecek_kurus, gv_matrahi_kurus,
  devir_sonra_kurus, au_devir_sonra_kurus FROM bordro_satiri;
DROP TABLE bordro_satiri;
ALTER TABLE bordro_satiri_yeni RENAME TO bordro_satiri;
CREATE UNIQUE INDEX ux_bordro_satiri ON bordro_satiri (donem_id, personel_id, ifnull(istihdam_id, 0));
CREATE INDEX ix_bordro_satiri_personel ON bordro_satiri (personel_id);

CREATE VIEW v_bordro AS
SELECT d.yil, d.ay, d.durum, d.puantaj_no, f.id AS firma_id, f.kod AS firma_kod, s.id AS sube_id, s.kod AS sube_kod,
       p.id AS personel_id, p.ad, p.soyad, b.istihdam_id,
       b.brut_toplam_kurus / 100.0 AS brut_toplam_tl, b.net_odenecek_kurus / 100.0 AS net_odenecek_tl,
       b.gv_matrahi_kurus / 100.0 AS gv_matrahi_tl, b.devir_sonra_kurus / 100.0 AS devir_sonra_tl,
       b.girdi, b.sonuc
FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id
JOIN firma f ON f.id = s.firma_id JOIN personel p ON p.id = b.personel_id;
`,
  },
  {
    surum: 16,
    ad: "firma marka kiti: logo, vurgu rengi, belge altbilgisi",
    sql: `
CREATE TABLE firma_marka (
  firma_id   INTEGER PRIMARY KEY REFERENCES firma(id) ON DELETE CASCADE,
  renk       TEXT CHECK (renk IS NULL OR renk GLOB '#[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]'),
  alt_bilgi  TEXT,
  logo       BLOB,
  logo_turu  TEXT CHECK (logo_turu IN ('png', 'jpeg')),
  guncelleme TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
`,
  },
  {
    surum: 17,
    ad: "puantaj (Faz 10a-1): PDKS aktarımları, PDKS kişileri ve değişmeyen ham basımlar",
    sql: `
CREATE TABLE pdks_aktarim (
  id        INTEGER PRIMARY KEY,
  firma_id  INTEGER NOT NULL REFERENCES firma(id),
  dosya     TEXT NOT NULL,
  sayfa     TEXT NOT NULL,
  bicim     TEXT NOT NULL CHECK (bicim IN ('AYLIK', 'LISTE')),
  zaman     TEXT NOT NULL DEFAULT ${zaman},
  kullanici TEXT NOT NULL,
  ilk_tarih TEXT NOT NULL,
  son_tarih TEXT NOT NULL,
  yeni      INTEGER NOT NULL,
  degisen   INTEGER NOT NULL,
  ayni      INTEGER NOT NULL
) STRICT;

-- PDKS'deki kişi (sicil no); personel kartıyla eşleştirme burada. Eşleşmeyen kişinin basımları da saklanır.
CREATE TABLE pdks_kisi (
  id          INTEGER PRIMARY KEY,
  firma_id    INTEGER NOT NULL REFERENCES firma(id),
  sicil       TEXT NOT NULL,
  ad          TEXT NOT NULL,
  lokasyon    TEXT,
  gorev       TEXT,
  personel_id INTEGER REFERENCES personel(id) ON DELETE SET NULL,
  guncelleme  TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (firma_id, sicil)
) STRICT;
CREATE UNIQUE INDEX ux_pdks_kisi_personel ON pdks_kisi (personel_id) WHERE personel_id IS NOT NULL;

-- Ham basım değişmez: yeniden aktarımda yalnız farklı gelen gün yeni satır açar; geçerli olan en yüksek id'li satırdır.
CREATE TABLE pdks_basim (
  id         INTEGER PRIMARY KEY,
  kisi_id    INTEGER NOT NULL REFERENCES pdks_kisi(id) ON DELETE CASCADE,
  tarih      TEXT NOT NULL CHECK (tarih GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  giris      TEXT CHECK (giris IS NULL OR giris GLOB '[0-2][0-9]:[0-5][0-9]'),
  cikis      TEXT CHECK (cikis IS NULL OR cikis GLOB '[0-2][0-9]:[0-5][0-9]'),
  kod        TEXT,
  lokasyon   TEXT,
  aktarim_id INTEGER NOT NULL REFERENCES pdks_aktarim(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX ix_pdks_basim_gun ON pdks_basim (kisi_id, tarih, id);
CREATE INDEX ix_pdks_basim_aktarim ON pdks_basim (aktarim_id);
`,
  },
  {
    surum: 18,
    ad: "personel sicil no (Zirve 'Müşteri No Personel'; PDKS eşleştirmesi)",
    sql: `
-- Firmanın kendi personel numarası; PDKS (Passgage) sicil no ile aynı. SGK sicil noundan ayrıdır.
ALTER TABLE personel ADD COLUMN sicil_no TEXT;
CREATE INDEX ix_personel_sicil ON personel (firma_id, sicil_no);

DROP VIEW v_personel;
CREATE VIEW v_personel AS
SELECT p.id, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan, p.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
       p.lokasyon_id, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad,
       p.sicil_no, p.ad, p.soyad, p.tc_kimlik_no, p.grup, p.ise_giris, p.isten_cikis,
       p.ucret_kurus / 100.0 AS ucret_tl, p.ucret_tipi, p.ucret_sekli, p.tahakkuk_sekli, p.kanun_no,
       p.departman, p.gorev, p.bes_uygula
FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id;
`,
  },
  {
    surum: 19,
    ad: "puantaj (Faz 10a-1): nedeniyle saklanan gün düzeltmesi ve günlük kırpma kararı",
    sql: `
-- Ham basım değişmez; düzeltme o günün yerine geçer. ham_* = düzeltme girilirken geçerli olan ham kayıt.
CREATE TABLE pdks_duzeltme (
  id        INTEGER PRIMARY KEY,
  kisi_id   INTEGER NOT NULL REFERENCES pdks_kisi(id) ON DELETE CASCADE,
  tarih     TEXT NOT NULL CHECK (tarih GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  giris     TEXT CHECK (giris IS NULL OR giris GLOB '[0-2][0-9]:[0-5][0-9]'),
  cikis     TEXT CHECK (cikis IS NULL OR cikis GLOB '[0-2][0-9]:[0-5][0-9]'),
  kod       TEXT,
  ham_giris TEXT,
  ham_cikis TEXT,
  ham_kod   TEXT,
  kaynak    TEXT NOT NULL CHECK (kaynak IN ('E-POSTA', 'TELEFON', 'YAZILI', 'DİĞER')),
  bildiren  TEXT,
  aciklama  TEXT NOT NULL,
  zaman     TEXT NOT NULL DEFAULT ${zaman},
  kullanici TEXT NOT NULL,
  UNIQUE (kisi_id, tarih)
) STRICT;

-- Günlük kırpma kararı; yalnız kararın verildiği giriş-çıkış için geçerlidir (saat değişirse yeniden onaya düşer).
CREATE TABLE pdks_kirpma (
  kisi_id   INTEGER NOT NULL REFERENCES pdks_kisi(id) ON DELETE CASCADE,
  tarih     TEXT NOT NULL CHECK (tarih GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  karar     TEXT NOT NULL CHECK (karar IN ('ONAY', 'RET')),
  giris     TEXT NOT NULL,
  cikis     TEXT NOT NULL,
  zaman     TEXT NOT NULL DEFAULT ${zaman},
  kullanici TEXT NOT NULL,
  PRIMARY KEY (kisi_id, tarih)
) STRICT;
`,
  },
  {
    surum: 20,
    ad: "mesai hesabı (Faz 10a-2): kartta mesai alma biçimi, eksi saat deposu",
    sql: `
ALTER TABLE personel ADD COLUMN mesai_bicimi TEXT NOT NULL DEFAULT 'ÜCRET' CHECK (mesai_bicimi IN ('ÜCRET', 'İZİN', 'ALMAZ', 'ÖZEL'));

-- Depo bakiyesi = EKSİ toplamı − MAHSUP toplamı (dakika). Kişi-ay başına birer kayıt.
CREATE TABLE mesai_depo (
  id          INTEGER PRIMARY KEY,
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  tur         TEXT NOT NULL CHECK (tur IN ('EKSİ', 'MAHSUP')),
  dk          INTEGER NOT NULL CHECK (dk > 0),
  zaman       TEXT NOT NULL DEFAULT ${zaman},
  kullanici   TEXT NOT NULL,
  UNIQUE (personel_id, yil, ay, tur)
) STRICT;
`,
  },
  {
    surum: 21,
    ad: "mesai hesabı (Faz 10a-2): Excel sonucu ve bordroya onay",
    sql: `
-- Excel'de hesaplanıp işlenen mesai sonucu (saat ve/veya net tutar). Kişi-ay başına bir kayıt; temizlenince PDKS hesabına döner.
CREATE TABLE mesai_excel (
  id          INTEGER PRIMARY KEY,
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  fazla_dk    INTEGER NOT NULL DEFAULT 0 CHECK (fazla_dk >= 0),
  tatil_dk    INTEGER NOT NULL DEFAULT 0 CHECK (tatil_dk >= 0),
  tutar_kurus INTEGER CHECK (tutar_kurus IS NULL OR tutar_kurus >= 0),
  dosya       TEXT NOT NULL,
  zaman       TEXT NOT NULL DEFAULT ${zaman},
  kullanici   TEXT NOT NULL,
  UNIQUE (personel_id, yil, ay)
) STRICT;

-- Bordroya onaylanan mesai sonucu; onay sonrası kaynak/puantaj/mahsup değişirse karşılaştırma içindir.
CREATE TABLE mesai_onay (
  id          INTEGER PRIMARY KEY,
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  kaynak      TEXT NOT NULL CHECK (kaynak IN ('PDKS', 'EXCEL')),
  fazla_dk    INTEGER NOT NULL DEFAULT 0 CHECK (fazla_dk >= 0),
  tatil_dk    INTEGER NOT NULL DEFAULT 0 CHECK (tatil_dk >= 0),
  tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus >= 0),
  zaman       TEXT NOT NULL DEFAULT ${zaman},
  kullanici   TEXT NOT NULL,
  UNIQUE (personel_id, yil, ay)
) STRICT;
`,
  },
  {
    surum: 22,
    ad: "ikinci ödeme takibi (Faz 10a-2): ödeme tanımı sırası ve bordro_odeme",
    sql: `
-- Ödemenin hangi ödeme diliminde ödeneceği: 1 = ay sonu (1. ödeme), 2 = sonraki ayın ilk günleri (2. ödeme, mesai/prim).
ALTER TABLE odeme_tanimi ADD COLUMN odeme_sirasi INTEGER NOT NULL DEFAULT 1 CHECK (odeme_sirasi IN (1, 2));
UPDATE odeme_tanimi SET odeme_sirasi = 2
  WHERE firma_id IS NULL AND ad IN ('FAZLA MESAİ', 'GEÇMİŞ DÖNEM FAZLA MESAİ', 'TEŞVİK PRİMİ', 'GEÇMİŞ DÖNEM TEŞVİK PRİMİ', 'UGBT');

-- Kişi-ay bazında sabitlenen 1. ödeme, kişi-ay ödeme zamanı istisnaları ve 2. ödeme eksi fark kararı.
CREATE TABLE bordro_odeme (
  id                INTEGER PRIMARY KEY,
  personel_id       INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil               INTEGER NOT NULL,
  ay                INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  istisnalar        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(istisnalar)),
  birinci_kurus     INTEGER CHECK (birinci_kurus IS NULL OR birinci_kurus >= 0),
  birinci_zaman     TEXT,
  birinci_kullanici TEXT,
  eksi_karar        TEXT CHECK (eksi_karar IS NULL OR eksi_karar IN ('AVANS', 'TAMAMLA')),
  avans_id          INTEGER REFERENCES avans(id) ON DELETE SET NULL,
  tamamla_kalem     TEXT,
  tamamla_kurus     INTEGER CHECK (tamamla_kurus IS NULL OR tamamla_kurus >= 0),
  karar_zaman       TEXT,
  karar_kullanici   TEXT,
  UNIQUE (personel_id, yil, ay)
) STRICT;
`,
  },
  {
    surum: 23,
    ad: "hukuki takip (Faz 10c): icra cevap süreleri ve arabuluculuk",
    sql: `
-- İcra müzekkeresi tebliğ/cevap süreleri (İİK m.355/356) ve ödeme IBAN bilgisi.
ALTER TABLE icra_dosyasi ADD COLUMN teblig_tarihi TEXT CHECK (teblig_tarihi IS NULL OR teblig_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]');
ALTER TABLE icra_dosyasi ADD COLUMN cevap_son_tarihi TEXT CHECK (cevap_son_tarihi IS NULL OR cevap_son_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]');
ALTER TABLE icra_dosyasi ADD COLUMN cevap_tarihi TEXT CHECK (cevap_tarihi IS NULL OR cevap_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]');
ALTER TABLE icra_dosyasi ADD COLUMN durum TEXT NOT NULL DEFAULT 'AÇIK' CHECK (durum IN ('AÇIK', 'CEVAPLANDI', 'KAPANDI'));
ALTER TABLE icra_dosyasi ADD COLUMN icra_iban TEXT;

CREATE TABLE arabuluculuk (
  id                  INTEGER PRIMARY KEY,
  firma_id            INTEGER NOT NULL REFERENCES firma(id),
  personel_id         INTEGER REFERENCES personel(id) ON DELETE SET NULL,
  basvurucu           TEXT,
  basvuru_tarihi      TEXT NOT NULL CHECK (basvuru_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  arabulucu           TEXT,
  buro_dosya_no       TEXT,
  toplanti_tarihi     TEXT CHECK (toplanti_tarihi IS NULL OR toplanti_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  durum               TEXT NOT NULL DEFAULT 'BAŞVURU' CHECK (durum IN ('BAŞVURU', 'GÖRÜŞME', 'ANLAŞMA', 'ANLAŞMAMA', 'KAPANDI')),
  anlasma_tarihi      TEXT CHECK (anlasma_tarihi IS NULL OR anlasma_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  anlasma_tutar_kurus INTEGER CHECK (anlasma_tutar_kurus IS NULL OR anlasma_tutar_kurus >= 0),
  odeme_vadesi        TEXT CHECK (odeme_vadesi IS NULL OR odeme_vadesi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  odeme_tarihi        TEXT CHECK (odeme_tarihi IS NULL OR odeme_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  aciklama            TEXT,
  olusturma           TEXT NOT NULL DEFAULT ${zaman},
  guncelleme          TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_arabuluculuk_firma ON arabuluculuk (firma_id, durum, basvuru_tarihi);
`,
  },
  {
    surum: 24,
    ad: "arabuluculuk anlaşma kalemleri, vadeler ve bordro bağı (Faz 10c-2)",
    sql: `
-- Anlaşmanın kapsadığı bordro dönemi (YYYY-AA) ve arabulucu ücret paylaşımı/tutarı (finans modülü hazırlığı).
ALTER TABLE arabuluculuk ADD COLUMN bordro_donemi TEXT CHECK (bordro_donemi IS NULL OR bordro_donemi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]');
ALTER TABLE arabuluculuk ADD COLUMN arabulucu_ucret_payi TEXT CHECK (arabulucu_ucret_payi IS NULL OR arabulucu_ucret_payi IN ('İŞVEREN', 'ORTAK', 'PERSONEL'));
ALTER TABLE arabuluculuk ADD COLUMN arabulucu_ucret_kurus INTEGER CHECK (arabulucu_ucret_kurus IS NULL OR arabulucu_ucret_kurus >= 0);

-- Anlaşma kalemleri: HAKEDİŞ (kıdem, ihbar, maaş, mesai, yıllık izin, prim…) ve KESİNTİ (avans, haciz…).
CREATE TABLE arabuluculuk_kalem (
  id              INTEGER PRIMARY KEY,
  arabuluculuk_id INTEGER NOT NULL REFERENCES arabuluculuk(id) ON DELETE CASCADE,
  yon             TEXT NOT NULL CHECK (yon IN ('HAKEDİŞ', 'KESİNTİ')),
  tur             TEXT NOT NULL CHECK (tur IN ('KIDEM', 'IHBAR', 'MAAS', 'MESAI', 'YILLIK_IZIN', 'PRIM', 'AVANS', 'HACIZ', 'DIGER')),
  ad              TEXT NOT NULL,
  kaynak          TEXT NOT NULL DEFAULT 'EK' CHECK (kaynak IN ('BORDRO', 'KIDEM', 'EK')),
  tutar_kurus     INTEGER NOT NULL DEFAULT 0 CHECK (tutar_kurus >= 0),
  aciklama        TEXT,
  sira            INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX ix_arabuluculuk_kalem ON arabuluculuk_kalem (arabuluculuk_id, yon, sira, id);

-- Çoklu ödeme vadeleri (taksit planı).
CREATE TABLE arabuluculuk_vade (
  id              INTEGER PRIMARY KEY,
  arabuluculuk_id INTEGER NOT NULL REFERENCES arabuluculuk(id) ON DELETE CASCADE,
  vade_tarihi     TEXT NOT NULL CHECK (vade_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  tutar_kurus     INTEGER NOT NULL CHECK (tutar_kurus >= 0),
  odeme_tarihi    TEXT CHECK (odeme_tarihi IS NULL OR odeme_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  aciklama        TEXT,
  sira            INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX ix_arabuluculuk_vade ON arabuluculuk_vade (arabuluculuk_id, vade_tarihi, id);
`,
  },
  {
    surum: 25,
    ad: "finans modülü (Faz 10e): konsolide ödeme takibi ve hareketler",
    sql: `
-- Tüm ödeme yükümlülükleri: 1./2. maaş, kıdem/tazminat, arabuluculuk vadeleri, arabulucu ücreti, icra, BES, SGK, Muhtasar, diğer.
CREATE TABLE finans_odeme (
  id             INTEGER PRIMARY KEY,
  firma_id       INTEGER NOT NULL REFERENCES firma(id),
  personel_id    INTEGER REFERENCES personel(id) ON DELETE SET NULL,
  tur            TEXT NOT NULL CHECK (tur IN ('MAAS_1', 'MAAS_2', 'TAZMINAT', 'ARABULUCULUK', 'ARABULUCU_UCRET', 'ICRA', 'BES', 'SGK', 'MUHTASAR', 'DIGER')),
  donem          TEXT CHECK (donem IS NULL OR donem GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  baslik         TEXT NOT NULL,
  alici          TEXT,
  alici_iban     TEXT,
  vade_tarihi    TEXT NOT NULL CHECK (vade_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  tutar_kurus    INTEGER NOT NULL CHECK (tutar_kurus >= 0),
  odenen_kurus   INTEGER NOT NULL DEFAULT 0 CHECK (odenen_kurus >= 0),
  durum          TEXT NOT NULL DEFAULT 'PLANLANDI' CHECK (durum IN ('PLANLANDI', 'ONAYLANDI', 'KISMI', 'ODENDI', 'IPTAL')),
  odeme_tarihi   TEXT CHECK (odeme_tarihi IS NULL OR odeme_tarihi GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  banka          TEXT,
  dekont_no      TEXT,
  kaynak_turu    TEXT NOT NULL DEFAULT 'ELLE' CHECK (kaynak_turu IN ('ELLE', 'BORDRO', 'CIKIS', 'ARABULUCULUK', 'ICRA')),
  kaynak_anahtar TEXT,
  kaynak_id      INTEGER,
  aciklama       TEXT,
  olusturma      TEXT NOT NULL DEFAULT ${zaman},
  guncelleme     TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE UNIQUE INDEX ux_finans_kaynak ON finans_odeme (firma_id, kaynak_anahtar) WHERE kaynak_anahtar IS NOT NULL;
CREATE INDEX ix_finans_vade ON finans_odeme (firma_id, vade_tarihi, durum);
CREATE INDEX ix_finans_donem ON finans_odeme (firma_id, donem, tur);

-- Ödeme hareketleri (kısmi veya tam ödeme + dekont geçmişi).
CREATE TABLE finans_hareket (
  id          INTEGER PRIMARY KEY,
  odeme_id    INTEGER NOT NULL REFERENCES finans_odeme(id) ON DELETE CASCADE,
  tarih       TEXT NOT NULL CHECK (tarih GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
  banka       TEXT,
  dekont_no   TEXT,
  aciklama    TEXT,
  kullanici   TEXT NOT NULL,
  zaman       TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX ix_finans_hareket_odeme ON finans_hareket (odeme_id, tarih, id);
`,
  },
  {
    surum: 26,
    ad: "muhasebe ve maliyet raporu (Faz 10d): lokasyon nitelikleri, yan hak ve ticari veri",
    sql: `
-- Çalışma lokasyonlarına birim/konsept/bölge/norm kadro bilgileri (mağaza reel maliyet ve konsolide kırılım için).
ALTER TABLE lokasyon ADD COLUMN birim TEXT NOT NULL DEFAULT 'MAĞAZA' CHECK (birim IN ('MAĞAZA', 'MERKEZ', 'DEPO', 'BÖLGE', 'DİĞER'));
ALTER TABLE lokasyon ADD COLUMN konsept TEXT;
ALTER TABLE lokasyon ADD COLUMN kategori TEXT;
ALTER TABLE lokasyon ADD COLUMN bolge TEXT;
ALTER TABLE lokasyon ADD COLUMN derece TEXT;
ALTER TABLE lokasyon ADD COLUMN il TEXT;
ALTER TABLE lokasyon ADD COLUMN m2 INTEGER CHECK (m2 IS NULL OR m2 >= 0);
ALTER TABLE lokasyon ADD COLUMN norm_kadro INTEGER CHECK (norm_kadro IS NULL OR norm_kadro >= 0);
ALTER TABLE lokasyon ADD COLUMN durum TEXT NOT NULL DEFAULT 'NORMAL' CHECK (durum IN ('NORMAL', 'TADİLAT', 'YENİ', 'KAPALI'));

-- Bordro dışı yan haklar (Multinet, yemek kartı, servis vb.) — Firma × Dönem × Birim bazında.
CREATE TABLE maliyet_yan_hak (
  id            INTEGER PRIMARY KEY,
  firma_id      INTEGER NOT NULL REFERENCES firma(id),
  yil           INTEGER NOT NULL,
  ay            INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  tur           TEXT NOT NULL DEFAULT 'MULTİNET',
  birim         TEXT NOT NULL DEFAULT 'MAĞAZA' CHECK (birim IN ('MAĞAZA', 'MERKEZ', 'DEPO', 'BÖLGE', 'DİĞER')),
  toplam_kurus  INTEGER NOT NULL DEFAULT 0 CHECK (toplam_kurus >= 0),
  indirim_kurus INTEGER NOT NULL DEFAULT 0 CHECK (indirim_kurus >= 0),
  net_kurus     INTEGER NOT NULL DEFAULT 0 CHECK (net_kurus >= 0),
  aciklama      TEXT,
  olusturma     TEXT NOT NULL DEFAULT ${zaman},
  guncelleme    TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (firma_id, yil, ay, tur, birim)
) STRICT;
CREATE INDEX ix_maliyet_yan_hak_donem ON maliyet_yan_hak (yil, ay, firma_id);

-- Aylık mağaza/lokasyon ve online ciro, kota, satış adedi.
CREATE TABLE maliyet_ticari (
  id          INTEGER PRIMARY KEY,
  firma_id    INTEGER NOT NULL REFERENCES firma(id),
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE CASCADE,
  kanal       TEXT NOT NULL DEFAULT 'MAGAZA' CHECK (kanal IN ('MAGAZA', 'ONLINE')),
  ciro_kurus  INTEGER NOT NULL DEFAULT 0 CHECK (ciro_kurus >= 0),
  kota_kurus  INTEGER NOT NULL DEFAULT 0 CHECK (kota_kurus >= 0),
  adet        INTEGER NOT NULL DEFAULT 0 CHECK (adet >= 0),
  durum       TEXT CHECK (durum IS NULL OR durum IN ('NORMAL', 'TADİLAT', 'YENİ', 'KAPALI')),
  aciklama    TEXT,
  olusturma   TEXT NOT NULL DEFAULT ${zaman},
  guncelleme  TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE UNIQUE INDEX ux_maliyet_ticari_lok ON maliyet_ticari (firma_id, yil, ay, lokasyon_id) WHERE lokasyon_id IS NOT NULL;
CREATE UNIQUE INDEX ux_maliyet_ticari_online ON maliyet_ticari (firma_id, yil, ay, kanal) WHERE lokasyon_id IS NULL;
CREATE INDEX ix_maliyet_ticari_donem ON maliyet_ticari (yil, ay, firma_id);
`,
  },
  {
    surum: 32,
    ad: "kişi kartı (TC ile tekil), personel istihdam ayrımı ve personel hareket geçmişi",
    sql: `
-- Benzersiz kişi kartı (TC kimlik no ile tekil; işe giriş/çıkış dönemselliği yok).
CREATE TABLE IF NOT EXISTS kisi (
  id                INTEGER PRIMARY KEY,
  tc_kimlik_no      TEXT NOT NULL UNIQUE,
  ad                TEXT NOT NULL,
  soyad             TEXT NOT NULL,
  sgk_sicil_no      TEXT,
  cinsiyet          TEXT CHECK (cinsiyet IS NULL OR cinsiyet IN ('E', 'K')),
  dogum_tarihi      TEXT,
  dogum_yeri        TEXT,
  kan_grubu         TEXT,
  baba_adi          TEXT,
  ana_adi           TEXT,
  ogrenim           TEXT,
  telefon           TEXT,
  eposta            TEXT,
  adres             TEXT,
  evli              INTEGER NOT NULL DEFAULT 0 CHECK (evli IN (0, 1)),
  cocuk_sayisi      INTEGER NOT NULL DEFAULT 0 CHECK (cocuk_sayisi >= 0),
  cocuk_0_6_sayisi  INTEGER NOT NULL DEFAULT 0 CHECK (cocuk_0_6_sayisi >= 0),
  banka_adi         TEXT,
  iban              TEXT,
  durum             TEXT NOT NULL DEFAULT 'PASİF' CHECK (durum IN ('AKTİF', 'PASİF', 'KARA_LİSTE')),
  kara_liste_nedeni TEXT,
  notlar            TEXT,
  olusturma         TEXT NOT NULL DEFAULT ${zaman},
  guncelleme        TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX IF NOT EXISTS ix_kisi_ad ON kisi (soyad, ad);
CREATE INDEX IF NOT EXISTS ix_kisi_durum ON kisi (durum);

-- Personel kaydı (istihdam/bordro): kişi kartına bağlı, aynı firmada aynı anda en fazla 1 aktif kayıt.
ALTER TABLE personel ADD COLUMN kisi_id INTEGER REFERENCES kisi(id);
ALTER TABLE personel ADD COLUMN bordro_no TEXT;
CREATE INDEX IF NOT EXISTS ix_personel_kisi ON personel (kisi_id);
CREATE INDEX IF NOT EXISTS ix_personel_bordro_no ON personel (firma_id, bordro_no);
DROP INDEX IF EXISTS ux_personel_tc;
CREATE UNIQUE INDEX IF NOT EXISTS ux_personel_aktif_tc ON personel (firma_id, tc_kimlik_no) WHERE tc_kimlik_no IS NOT NULL AND isten_cikis IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_personel_aktif_kisi ON personel (firma_id, kisi_id) WHERE kisi_id IS NOT NULL AND isten_cikis IS NULL;

UPDATE personel
SET bordro_no = 'BR-' || substr(ise_giris, 1, 4) || '-' || printf('%04d', id)
WHERE bordro_no IS NULL;

-- Mevcut personel kayıtlarından benzersiz kişi kartlarını doldur ve bağla.
INSERT OR IGNORE INTO kisi (
  tc_kimlik_no, ad, soyad, sgk_sicil_no, cinsiyet, dogum_tarihi, dogum_yeri,
  baba_adi, ana_adi, ogrenim, telefon, eposta, adres,
  evli, cocuk_sayisi, cocuk_0_6_sayisi, banka_adi, iban, durum
)
SELECT
  trim(tc_kimlik_no), ad, soyad, sgk_sicil_no, cinsiyet, dogum_tarihi, dogum_yeri,
  baba_adi, ana_adi, ogrenim, telefon, eposta, adres,
  evli, cocuk_sayisi, cocuk_0_6_sayisi, banka_adi, iban,
  CASE WHEN EXISTS (
    SELECT 1 FROM personel p2
    WHERE trim(p2.tc_kimlik_no) = trim(personel.tc_kimlik_no) AND p2.isten_cikis IS NULL
  ) THEN 'AKTİF' ELSE 'PASİF' END
FROM personel
WHERE tc_kimlik_no IS NOT NULL AND trim(tc_kimlik_no) <> ''
ORDER BY (isten_cikis IS NULL) DESC, guncelleme DESC, id DESC;

UPDATE personel
SET kisi_id = (SELECT k.id FROM kisi k WHERE k.tc_kimlik_no = trim(personel.tc_kimlik_no))
WHERE kisi_id IS NULL AND tc_kimlik_no IS NOT NULL AND trim(tc_kimlik_no) <> '';

-- Özlük dosyası: kişi kartına bağlı (personel_id isteğe bağlı kalır).
CREATE TABLE personel_belgesi_yeni (
  id          INTEGER PRIMARY KEY,
  kisi_id     INTEGER REFERENCES kisi(id) ON DELETE CASCADE,
  personel_id INTEGER REFERENCES personel(id) ON DELETE CASCADE,
  ad          TEXT NOT NULL,
  tur         TEXT NOT NULL,
  tarih       TEXT NOT NULL,
  dosya_adi   TEXT NOT NULL,
  icerik      BLOB NOT NULL,
  boyut       INTEGER NOT NULL,
  aciklama    TEXT,
  olusturma   TEXT NOT NULL DEFAULT ${zaman},
  CHECK (kisi_id IS NOT NULL OR personel_id IS NOT NULL)
) STRICT;
INSERT INTO personel_belgesi_yeni (id, kisi_id, personel_id, ad, tur, tarih, dosya_adi, icerik, boyut, aciklama, olusturma)
SELECT b.id, p.kisi_id, b.personel_id, b.ad, b.tur, b.tarih, b.dosya_adi, b.icerik, b.boyut, b.aciklama, b.olusturma
FROM personel_belgesi b
LEFT JOIN personel p ON p.id = b.personel_id;
DROP TABLE personel_belgesi;
ALTER TABLE personel_belgesi_yeni RENAME TO personel_belgesi;
CREATE INDEX IF NOT EXISTS ix_personel_belgesi ON personel_belgesi (personel_id, tarih);
CREATE INDEX IF NOT EXISTS ix_personel_belgesi_kisi ON personel_belgesi (kisi_id, tarih);

-- Personel (istihdam) hareket geçmişi: giriş, puantajdan lokasyon değişimi, şube, görev, ücret, çıkış.
CREATE TABLE IF NOT EXISTS personel_gecmis (
  id          INTEGER PRIMARY KEY,
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  tarih       TEXT NOT NULL CHECK (tarih GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  tur         TEXT NOT NULL CHECK (tur IN ('GİRİŞ', 'LOKASYON', 'ŞUBE', 'GÖREV', 'ÜCRET', 'ÇIKIŞ', 'DİĞER')),
  eski_deger  TEXT,
  yeni_deger  TEXT,
  lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE SET NULL,
  sube_id     INTEGER REFERENCES sube(id) ON DELETE SET NULL,
  ucret_kurus INTEGER,
  kaynak      TEXT NOT NULL DEFAULT 'ELLE' CHECK (kaynak IN ('ELLE', 'PUANTAJ', 'AKTARIM', 'SİSTEM')),
  aciklama    TEXT,
  kullanici   TEXT NOT NULL,
  zaman       TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX IF NOT EXISTS ix_personel_gecmis_personel ON personel_gecmis (personel_id, tarih DESC, id DESC);

-- Mevcut personel kayıtları için başlangıç GİRİŞ geçmişi (yoksa).
INSERT INTO personel_gecmis (personel_id, tarih, tur, yeni_deger, lokasyon_id, sube_id, ucret_kurus, kaynak, aciklama, kullanici)
SELECT p.id, p.ise_giris, 'GİRİŞ', s.kod || ' ' || s.ad, p.lokasyon_id, p.sube_id, p.ucret_kurus, 'SİSTEM', 'Mevcut kayıt açılışı', 'sistem'
FROM personel p
JOIN sube s ON s.id = p.sube_id
WHERE NOT EXISTS (SELECT 1 FROM personel_gecmis g WHERE g.personel_id = p.id AND g.tur = 'GİRİŞ');

DROP VIEW IF EXISTS v_personel;
CREATE VIEW v_personel AS
SELECT p.id, p.firma_id, f.kod AS firma_kod, f.unvan AS firma_unvan, p.sube_id, s.kod AS sube_kod, s.ad AS sube_ad,
       p.lokasyon_id, l.kod AS lokasyon_kod, l.ad AS lokasyon_ad,
       p.kisi_id, k.durum AS kisi_durum, p.bordro_no,
       p.sicil_no, p.ad, p.soyad, p.tc_kimlik_no, p.grup, p.ise_giris, p.isten_cikis,
       p.ucret_kurus / 100.0 AS ucret_tl, p.ucret_tipi, p.ucret_sekli, p.tahakkuk_sekli, p.kanun_no,
       p.departman, p.gorev, p.bes_uygula
FROM personel p
JOIN firma f ON f.id = p.firma_id
JOIN sube s ON s.id = p.sube_id
LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
LEFT JOIN kisi k ON k.id = p.kisi_id;

CREATE VIEW IF NOT EXISTS v_kisi AS
SELECT k.*,
       (SELECT count(*) FROM personel p WHERE p.kisi_id = k.id AND p.isten_cikis IS NULL) AS aktif_istihdam,
       (SELECT count(*) FROM personel p WHERE p.kisi_id = k.id) AS toplam_istihdam
FROM kisi k;
`,
  },
  {
    surum: 33,
    ad: "SGK tavan aşımı için ödeme seçimi ve bordro satırında dönemli devir bakiyesi",
    sql: `
ALTER TABLE odeme_tanimi ADD COLUMN sgk_devir_uygun INTEGER NOT NULL DEFAULT 0 CHECK (sgk_devir_uygun IN (0, 1));
UPDATE odeme_tanimi SET sgk_devir_uygun = 1
WHERE firma_id IS NULL AND sgk_li = 1 AND ad IN ('İKRAMİYE', 'TEŞVİK PRİMİ', 'GEÇMİŞ DÖNEM TEŞVİK PRİMİ');

-- SgkDevirOzeti: kuruş cinsinden tutarlar ve kaynak aylar. Eski kilitli bordrolar NULL kalır.
ALTER TABLE bordro_satiri ADD COLUMN sgk_devir TEXT CHECK (sgk_devir IS NULL OR json_valid(sgk_devir));
`,
  },
  {
    surum: 34,
    ad: "Aynı kişi için farklı SGK işyerlerinde eşzamanlı istihdam",
    sql: `
DROP INDEX IF EXISTS ux_personel_aktif_tc;
DROP INDEX IF EXISTS ux_personel_aktif_kisi;
CREATE UNIQUE INDEX ux_personel_aktif_tc ON personel (firma_id, sube_id, tc_kimlik_no)
  WHERE tc_kimlik_no IS NOT NULL AND isten_cikis IS NULL;
CREATE UNIQUE INDEX ux_personel_aktif_kisi ON personel (firma_id, sube_id, kisi_id)
  WHERE kisi_id IS NOT NULL AND isten_cikis IS NULL;
`,
  },
  {
    surum: 35,
    ad: "Ortak lokasyon kodu, lokasyon tipleri/grupları ve PDKS lokasyon kodu bağlamı",
    sql: `
-- Grup genelinde tekil lokasyon kodu (4 firma arası ortak katalog)
CREATE UNIQUE INDEX IF NOT EXISTS ux_lokasyon_kod ON lokasyon (upper(trim(kod)));

-- Lokasyon tipleri: 3 temel sistem tipi + kullanıcı tanımlı (gruplamalı/bölgesel vb.) tipler
CREATE TABLE IF NOT EXISTS lokasyon_tipi (
  id           INTEGER PRIMARY KEY,
  kod          TEXT NOT NULL UNIQUE,
  ad           TEXT NOT NULL,
  gruplamali   INTEGER NOT NULL DEFAULT 0 CHECK (gruplamali IN (0, 1)),
  coklu_uyelik INTEGER NOT NULL DEFAULT 0 CHECK (coklu_uyelik IN (0, 1)),
  sistem       INTEGER NOT NULL DEFAULT 0 CHECK (sistem IN (0, 1)),
  aciklama     TEXT,
  sira         INTEGER NOT NULL DEFAULT 100,
  aktif        INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime'))
) STRICT;

INSERT OR IGNORE INTO lokasyon_tipi (kod, ad, gruplamali, coklu_uyelik, sistem, aciklama, sira) VALUES
  ('SGK', 'SGK İşyeri', 0, 0, 1, 'Resmi SGK şubesi — beyanname ve resmi muhasebe', 1),
  ('KADRO', 'Norm Kadro Lokasyonu', 0, 0, 1, 'Personelin dönemsel norm kadrosunda bağlı olduğu lokasyon', 2),
  ('CALISMA', 'Çalışılan Lokasyon', 0, 0, 1, 'Puantajda günlük değişebilen fiili çalışma yeri (çadır, garaj, mağaza)', 3),
  ('BOLGESEL', 'Bölgesel', 1, 0, 0, 'Gruplamalı coğrafi/operasyonel bölge lokasyonları (ör. İstanbul Avrupa)', 10);

-- Gruplamalı lokasyon tipleri için üst/alt ağaç destekli gruplar
CREATE TABLE IF NOT EXISTS lokasyon_grup (
  id        INTEGER PRIMARY KEY,
  tip_id    INTEGER NOT NULL REFERENCES lokasyon_tipi(id) ON DELETE CASCADE,
  ust_id    INTEGER REFERENCES lokasyon_grup(id) ON DELETE SET NULL,
  kod       TEXT NOT NULL,
  ad        TEXT NOT NULL,
  aciklama  TEXT,
  aktif     INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  UNIQUE (tip_id, kod)
) STRICT;

-- Grup içi lokasyon üyelikleri
CREATE TABLE IF NOT EXISTS lokasyon_grup_uye (
  id          INTEGER PRIMARY KEY,
  grup_id     INTEGER NOT NULL REFERENCES lokasyon_grup(id) ON DELETE CASCADE,
  lokasyon_id INTEGER NOT NULL REFERENCES lokasyon(id) ON DELETE CASCADE,
  UNIQUE (grup_id, lokasyon_id)
) STRICT;

-- PDKS kayıtlarında kod bazlı lokasyon bağlamı
ALTER TABLE pdks_basim ADD COLUMN lokasyon_kod TEXT;
ALTER TABLE pdks_basim ADD COLUMN lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE SET NULL;
ALTER TABLE pdks_kisi ADD COLUMN lokasyon_kod TEXT;
ALTER TABLE pdks_kisi ADD COLUMN lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_pdks_basim_lok ON pdks_basim (lokasyon_id, tarih);
`,
  },
  {
    surum: 36,
    ad: "Lokasyon tanım eşleştirme kaynak sütunları ve harici isim tablosu",
    sql: `
CREATE TABLE IF NOT EXISTS lokasyon_kaynak (
  id        INTEGER PRIMARY KEY,
  ad        TEXT NOT NULL,
  sira      INTEGER NOT NULL DEFAULT 100,
  olusturma TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime'))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_lokasyon_kaynak_ad ON lokasyon_kaynak (upper(trim(ad)));
INSERT OR IGNORE INTO lokasyon_kaynak (ad, sira) VALUES
  ('Korgün', 10),
  ('Puantaj', 20),
  ('Zirve', 30);

CREATE TABLE IF NOT EXISTS lokasyon_eslesme (
  id          INTEGER PRIMARY KEY,
  kaynak_id   INTEGER NOT NULL REFERENCES lokasyon_kaynak(id) ON DELETE CASCADE,
  lokasyon_id INTEGER NOT NULL REFERENCES lokasyon(id) ON DELETE CASCADE,
  harici_ad   TEXT NOT NULL,
  olusturma   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  UNIQUE (kaynak_id, lokasyon_id)
) STRICT;
CREATE INDEX IF NOT EXISTS ix_lokasyon_eslesme_kaynak ON lokasyon_eslesme (kaynak_id);
`,
  },
  {
    surum: 37,
    ad: "Yan haklar: Multinet yemek/yol tarifesi, aylık yükleme önerisi ve kişi bazlı bakiye defteri (Faz 6.1)",
    sql: `
-- Tarihli tarife: yemek (grup bazlı) ve yol (bölge bazlı). Geçmiş aylar kendi dönemindeki tarifeyi kullanır.
CREATE TABLE IF NOT EXISTS yan_hak_tarife (
  id              INTEGER PRIMARY KEY,
  kalem           TEXT NOT NULL CHECK (kalem IN ('YEMEK', 'YOL')),
  grup            TEXT NOT NULL DEFAULT '' CHECK (grup IN ('', 'MAGAZA', 'MERKEZ_DEPO')),
  bolge           TEXT NOT NULL DEFAULT '',
  gecerlilik_bas  TEXT NOT NULL,
  gunluk_kurus    INTEGER NOT NULL DEFAULT 0 CHECK (gunluk_kurus >= 0),
  ust_sinir_kurus INTEGER CHECK (ust_sinir_kurus IS NULL OR ust_sinir_kurus >= 0),
  sabit_kurus     INTEGER CHECK (sabit_kurus IS NULL OR sabit_kurus >= 0),
  aciklama        TEXT,
  olusturma       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  UNIQUE (kalem, grup, bolge, gecerlilik_bas)
) STRICT;
INSERT OR IGNORE INTO yan_hak_tarife (kalem, grup, bolge, gecerlilik_bas, gunluk_kurus, ust_sinir_kurus, sabit_kurus, aciklama) VALUES
  ('YEMEK', 'MAGAZA',      '',         '2026-01-01', 42300, NULL,   NULL,    'Mağaza: önceki ayın fiili günü × günlük'),
  ('YEMEK', 'MERKEZ_DEPO', '',         '2026-01-01', 0,     NULL,   1000000, 'Merkez/Depo: ön ödemeli net sabit, takvim gününe göre'),
  ('YOL',   '',            'ISTANBUL', '2026-01-01', 13900, 362800, NULL,    'Üst sınırı İBB belirler; dönemsel değişir'),
  ('YOL',   '',            'ANKARA',   '2026-01-01', 3500,  90000,  NULL,    'Parametrik'),
  ('YOL',   '',            'IZMIR',    '2026-01-01', 3500,  90000,  NULL,    'Westpark, Novada; parametrik'),
  ('YOL',   '',            'BURSA',    '2026-01-01', 3900,  100000, NULL,    'Parametrik');

-- Aylık yükleme: hesap öneridir, ONAYLI olunca donar. Mahsup = içerdeki bakiye (manuel tek kalem).
CREATE TABLE IF NOT EXISTS yemek_yukleme (
  id                 INTEGER PRIMARY KEY,
  firma_id           INTEGER NOT NULL REFERENCES firma(id),
  personel_id        INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil                INTEGER NOT NULL,
  ay                 INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  grup               TEXT NOT NULL CHECK (grup IN ('MAGAZA', 'MERKEZ_DEPO')),
  fiili_gun          INTEGER NOT NULL DEFAULT 0,
  yemek_kurus        INTEGER NOT NULL DEFAULT 0,
  yol_bolge          TEXT NOT NULL DEFAULT '',
  yol_gun            INTEGER NOT NULL DEFAULT 0,
  yol_kurus          INTEGER NOT NULL DEFAULT 0,
  toplam_kurus       INTEGER NOT NULL DEFAULT 0,
  mahsup_kurus       INTEGER NOT NULL DEFAULT 0 CHECK (mahsup_kurus >= 0),
  yuklenecek_kurus   INTEGER NOT NULL DEFAULT 0,
  durum              TEXT NOT NULL DEFAULT 'ONERI' CHECK (durum IN ('ONERI', 'ONAYLI')),
  onay_zamani        TEXT,
  olusturma          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  guncelleme         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  UNIQUE (personel_id, yil, ay)
) STRICT;
CREATE INDEX IF NOT EXISTS ix_yemek_yukleme_donem ON yemek_yukleme (firma_id, yil, ay);

-- Yalnız şirketin kendi yüklediği bakiye (kart no saklanmaz); kişi bazlı defter, yükleme esaslıdır.
CREATE TABLE IF NOT EXISTS yemek_bakiye_hareketi (
  id               INTEGER PRIMARY KEY,
  personel_id      INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil              INTEGER NOT NULL,
  ay               INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  yuklenen_kurus   INTEGER NOT NULL DEFAULT 0,
  mahsup_kurus     INTEGER NOT NULL DEFAULT 0,
  geri_cekim_kurus INTEGER NOT NULL DEFAULT 0,
  kaynak           TEXT NOT NULL DEFAULT 'YUKLEME',
  olusturma        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  UNIQUE (personel_id, yil, ay, kaynak)
) STRICT;
`,
  },
  {
    surum: 38,
    ad: "Database: gruplu sorgu şablonları (personel, bordro, izin, puantaj, hukuk/finans, maliyet, sistem)",
    sql: `
-- Salt okunur SELECT şablonları; aynı klasör/ad varsa dokunulmaz (kullanıcının düzenlediği şablon korunur).
INSERT OR IGNORE INTO sorgu_sablonu (klasor, ad, aciklama, sql) VALUES
('Personel', 'Aktif personel listesi', 'Çıkmamış personel, firma ve şube ile',
 'SELECT firma_kod, sube_kod, sicil_no, ad, soyad, grup, departman, gorev, ise_giris, ucret_tl
FROM v_personel
WHERE isten_cikis IS NULL
ORDER BY firma_kod, sube_kod, ad, soyad'),
('Personel', 'Şube bazında personel sayısı', 'Aktif personel, şube ve lokasyon dağılımı',
 'SELECT firma_kod, sube_kod, sube_ad, COUNT(*) AS personel
FROM v_personel
WHERE isten_cikis IS NULL
GROUP BY firma_id, sube_id
ORDER BY firma_kod, sube_kod'),
('Personel', 'Lokasyon bazında personel sayısı', 'Aktif personelin ortak lokasyona göre dağılımı',
 'SELECT firma_kod, COALESCE(lokasyon_kod, ''(lokasyonsuz)'') AS lokasyon, COALESCE(lokasyon_ad, '''') AS lokasyon_ad, COUNT(*) AS personel
FROM v_personel
WHERE isten_cikis IS NULL
GROUP BY firma_id, lokasyon_id
ORDER BY firma_kod, personel DESC'),
('Personel', 'Lokasyonu olmayan personel', 'Kartta ortak lokasyon seçilmemiş aktif personel',
 'SELECT firma_kod, sube_kod, sicil_no, ad, soyad, departman
FROM v_personel
WHERE isten_cikis IS NULL AND lokasyon_id IS NULL
ORDER BY firma_kod, ad'),
('Personel', 'Grup bazında personel sayısı', 'NORMAL, EMEKLİ, ÇIRAK vb. dağılım',
 'SELECT firma_kod, grup, COUNT(*) AS personel
FROM v_personel
WHERE isten_cikis IS NULL
GROUP BY firma_id, grup
ORDER BY firma_kod, personel DESC'),
('Personel', 'Ücret tipi ve şekli dağılımı', 'ASGARİ/DİĞER, aylık/günlük, net/brüt',
 'SELECT firma_kod, ucret_tipi, ucret_sekli, tahakkuk_sekli, COUNT(*) AS personel
FROM v_personel
WHERE isten_cikis IS NULL
GROUP BY firma_id, ucret_tipi, ucret_sekli, tahakkuk_sekli
ORDER BY firma_kod, personel DESC'),
('Personel', 'Kanun numarasına göre personel', 'Teşvik kanunu dağılımı (14857, 05510 vb.)',
 'SELECT firma_kod, kanun_no, COUNT(*) AS personel
FROM v_personel
WHERE isten_cikis IS NULL
GROUP BY firma_id, kanun_no
ORDER BY firma_kod, personel DESC'),
('Personel', 'Dönemde işe girenler', 'Parametreler: :bas, :bit (YYYY-AA-GG)',
 'SELECT firma_kod, sube_kod, ad, soyad, ise_giris, grup
FROM v_personel
WHERE ise_giris BETWEEN :bas AND :bit
ORDER BY ise_giris'),
('Personel', 'Dönemde işten çıkanlar', 'Parametreler: :bas, :bit (YYYY-AA-GG)',
 'SELECT p.firma_kod, p.sube_kod, p.ad, p.soyad, p.isten_cikis, pe.cikis_nedeni
FROM v_personel p JOIN personel pe ON pe.id = p.id
WHERE p.isten_cikis BETWEEN :bas AND :bit
ORDER BY p.isten_cikis'),
('Personel', 'Kıdem yılına göre personel', 'İşe girişten bugüne tamamlanmış yıl',
 'SELECT firma_kod, ad, soyad, ise_giris,
       CAST((julianday(''now'') - julianday(ise_giris)) / 365.25 AS INTEGER) AS kidem_yil
FROM v_personel
WHERE isten_cikis IS NULL
ORDER BY kidem_yil DESC'),
('Personel', 'Engelli personel', 'Engelli derecesi olan aktif personel',
 'SELECT f.kod AS firma_kod, p.ad, p.soyad, p.engelli_derece, p.ise_giris
FROM personel p JOIN firma f ON f.id = p.firma_id
WHERE p.isten_cikis IS NULL AND p.engelli_derece IS NOT NULL AND p.engelli_derece > 0
ORDER BY f.kod, p.engelli_derece'),
('Personel', 'Eksik IBAN''lı aktif personel', 'IBAN''ı boş olan aktif personel',
 'SELECT f.kod AS firma_kod, p.sicil_no, p.ad, p.soyad
FROM personel p JOIN firma f ON f.id = p.firma_id
WHERE p.isten_cikis IS NULL AND (p.iban IS NULL OR TRIM(p.iban) = '''')
ORDER BY f.kod, p.ad'),
('Personel', 'Eksik TC kimlik no kontrolü', 'TC''si boş veya 11 haneli olmayan kayıtlar',
 'SELECT f.kod AS firma_kod, p.id, p.ad, p.soyad, LENGTH(p.tc_kimlik_no) AS tc_uzunluk
FROM personel p JOIN firma f ON f.id = p.firma_id
WHERE p.tc_kimlik_no IS NULL OR LENGTH(p.tc_kimlik_no) <> 11
ORDER BY f.kod, p.ad'),
('Personel', 'Tekrarlanan TC (aynı firmada çift aktif kayıt)', 'Aynı firmada birden çok aktif kaydı olan kişi',
 'SELECT f.kod AS firma_kod, p.tc_kimlik_no, COUNT(*) AS kayit
FROM personel p JOIN firma f ON f.id = p.firma_id
WHERE p.isten_cikis IS NULL
GROUP BY p.firma_id, p.tc_kimlik_no
HAVING COUNT(*) > 1'),
('Personel', 'Birden fazla istihdamı olan kişiler', 'Kişi Kartı: toplam istihdam sayısı 2 ve üzeri',
 'SELECT tc_kimlik_no, ad, soyad, aktif_istihdam, toplam_istihdam
FROM v_kisi
WHERE toplam_istihdam > 1
ORDER BY toplam_istihdam DESC'),
('Personel', 'Yaklaşan doğum günleri (30 gün)', 'Aktif personelin önümüzdeki 30 gündeki doğum günleri',
 'SELECT f.kod AS firma_kod, p.ad, p.soyad, p.dogum_tarihi
FROM personel p JOIN firma f ON f.id = p.firma_id
WHERE p.isten_cikis IS NULL AND p.dogum_tarihi IS NOT NULL
  AND ((CAST(strftime(''%j'', p.dogum_tarihi) AS INTEGER) - CAST(strftime(''%j'', ''now'') AS INTEGER) + 366) % 366) <= 30
ORDER BY strftime(''%m-%d'', p.dogum_tarihi)'),
('Bordro', 'Firma-ay bordro toplamı', 'Parametreler: :yil, :ay',
 'SELECT firma_kod, COUNT(*) AS kisi, SUM(brut_toplam_tl) AS brut, SUM(net_odenecek_tl) AS net, SUM(gv_matrahi_tl) AS gv_matrahi
FROM v_bordro
WHERE yil = :yil AND ay = :ay
GROUP BY firma_id
ORDER BY firma_kod'),
('Bordro', 'Aylık net ödenecek trendi', 'Parametre: :yil — ay ay firma toplamı',
 'SELECT ay, firma_kod, COUNT(*) AS kisi, ROUND(SUM(net_odenecek_tl), 2) AS net
FROM v_bordro
WHERE yil = :yil
GROUP BY ay, firma_id
ORDER BY ay, firma_kod'),
('Bordro', 'Dönem durumları', 'Hangi şube-ay TASLAK / KİLİTLİ',
 'SELECT f.kod AS firma_kod, s.kod AS sube_kod, d.yil, d.ay, d.durum, d.kilit_zamani
FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id JOIN firma f ON f.id = s.firma_id
ORDER BY d.yil DESC, d.ay DESC, f.kod, s.kod'),
('Bordro', 'Taslakta kalan dönemler', 'Kilitlenmemiş bordro dönemleri',
 'SELECT f.kod AS firma_kod, s.kod AS sube_kod, d.yil, d.ay
FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id JOIN firma f ON f.id = s.firma_id
WHERE d.durum <> ''KİLİTLİ''
ORDER BY d.yil, d.ay'),
('Bordro', 'En yüksek net ödenenler', 'Parametreler: :yil, :ay — ilk 20 (kişisel veri: yetkisiz paylaşma)',
 'SELECT firma_kod, ad, soyad, ROUND(net_odenecek_tl, 2) AS net, ROUND(brut_toplam_tl, 2) AS brut
FROM v_bordro
WHERE yil = :yil AND ay = :ay
ORDER BY net_odenecek_tl DESC
LIMIT 20'),
('Bordro', 'Net ödenecek sıfır veya eksi satırlar', 'Parametreler: :yil, :ay',
 'SELECT firma_kod, sube_kod, ad, soyad, net_odenecek_tl
FROM v_bordro
WHERE yil = :yil AND ay = :ay AND net_odenecek_tl <= 0
ORDER BY net_odenecek_tl'),
('Bordro', 'Bordrosu olmayan aktif personel', 'Parametreler: :yil, :ay — o ay satırı olmayanlar',
 'SELECT p.firma_kod, p.sube_kod, p.ad, p.soyad, p.ise_giris
FROM v_personel p
WHERE p.isten_cikis IS NULL AND p.ise_giris < printf(''%04d-%02d-01'', :yil, :ay)
  AND NOT EXISTS (SELECT 1 FROM v_bordro b WHERE b.personel_id = p.id AND b.yil = :yil AND b.ay = :ay)
ORDER BY p.firma_kod, p.ad'),
('Bordro', 'Şube bazlı bordro toplamı', 'Parametreler: :yil, :ay',
 'SELECT firma_kod, sube_kod, COUNT(*) AS kisi, ROUND(SUM(brut_toplam_tl), 2) AS brut, ROUND(SUM(net_odenecek_tl), 2) AS net
FROM v_bordro
WHERE yil = :yil AND ay = :ay
GROUP BY firma_id, sube_id
ORDER BY firma_kod, sube_kod'),
('Bordro', 'Yıl başından kümülatif GV matrahı', 'Parametreler: :yil — kişi bazlı yıl toplamı',
 'SELECT firma_kod, ad, soyad, ROUND(SUM(gv_matrahi_tl), 2) AS yillik_gv_matrahi
FROM v_bordro
WHERE yil = :yil
GROUP BY personel_id
ORDER BY yillik_gv_matrahi DESC
LIMIT 100'),
('Bordro', 'Ödeme takibi: 1. ödeme sabitlenenler', 'Parametreler: :yil, :ay',
 'SELECT p.ad, p.soyad, o.birinci_kurus / 100.0 AS birinci_tl, o.birinci_zaman, o.eksi_karar
FROM bordro_odeme o JOIN personel p ON p.id = o.personel_id
WHERE o.yil = :yil AND o.ay = :ay
ORDER BY p.ad'),
('Bordro', 'Çözülmemiş eksi fark kararları', 'İkinci ödeme eksi farkı karar bekleyenler',
 'SELECT p.ad, p.soyad, o.yil, o.ay, o.eksi_karar, o.birinci_kurus / 100.0 AS birinci_tl
FROM bordro_odeme o JOIN personel p ON p.id = o.personel_id
WHERE o.birinci_kurus IS NOT NULL AND (o.eksi_karar IS NULL OR o.eksi_karar = '''')
ORDER BY o.yil DESC, o.ay DESC'),
('İzin ve Avans', 'Tür bazında izin günleri', 'Parametre: :yil',
 'SELECT tur, COUNT(*) AS kayit, SUM(gun) AS toplam_gun
FROM izin
WHERE substr(baslangic, 1, 4) = CAST(:yil AS TEXT)
GROUP BY tur
ORDER BY toplam_gun DESC'),
('İzin ve Avans', 'Devam eden izinler', 'Bugün izinde olanlar',
 'SELECT p.firma_kod, p.ad, p.soyad, i.tur, i.baslangic, i.bitis, i.gun
FROM izin i JOIN v_personel p ON p.id = i.personel_id
WHERE date(''now'') BETWEEN i.baslangic AND i.bitis
ORDER BY i.bitis'),
('İzin ve Avans', 'Kişi bazında yıllık izin kullanımı', 'Parametre: :yil',
 'SELECT p.firma_kod, p.ad, p.soyad, SUM(i.gun) AS kullanilan_gun
FROM izin i JOIN v_personel p ON p.id = i.personel_id
WHERE i.tur LIKE ''YILLIK%'' AND substr(i.baslangic, 1, 4) = CAST(:yil AS TEXT)
GROUP BY i.personel_id
ORDER BY kullanilan_gun DESC'),
('İzin ve Avans', 'Rapor ve ücretsiz izin günleri', 'Parametre: :yil',
 'SELECT p.firma_kod, p.ad, p.soyad, i.tur, i.baslangic, i.bitis, i.gun
FROM izin i JOIN v_personel p ON p.id = i.personel_id
WHERE i.tur NOT LIKE ''YILLIK%'' AND substr(i.baslangic, 1, 4) = CAST(:yil AS TEXT)
ORDER BY i.baslangic'),
('İzin ve Avans', 'Dönem avans toplamı', 'Parametre: :donem (kesinti dönemi, ör. 2026-11)',
 'SELECT p.firma_kod, COUNT(*) AS kayit, ROUND(SUM(a.tutar_kurus) / 100.0, 2) AS toplam_tl
FROM avans a JOIN v_personel p ON p.id = a.personel_id
WHERE a.kesinti_donemi = :donem
GROUP BY p.firma_id'),
('İzin ve Avans', 'Kesintisi bekleyen avanslar', 'Kesinti dönemi gelmemiş veya boş avanslar',
 'SELECT p.firma_kod, p.ad, p.soyad, a.tarih, ROUND(a.tutar_kurus / 100.0, 2) AS tutar_tl, a.kesinti_donemi
FROM avans a JOIN v_personel p ON p.id = a.personel_id
WHERE a.kesinti_donemi IS NULL OR a.kesinti_donemi >= strftime(''%Y-%m'', ''now'')
ORDER BY a.tarih DESC'),
('İzin ve Avans', 'BES uygulanan personel', 'BES oranı ve şekli',
 'SELECT f.kod AS firma_kod, p.ad, p.soyad, p.bes_sekli, p.bes_orani, p.bes_tutar_kurus / 100.0 AS bes_tutar_tl
FROM personel p JOIN firma f ON f.id = p.firma_id
WHERE p.isten_cikis IS NULL AND p.bes_uygula = 1
ORDER BY f.kod, p.ad'),
('Puantaj ve Mesai', 'PDKS aktarım geçmişi', 'Yüklenen dosyalar ve sonuçları',
 'SELECT f.kod AS firma_kod, a.zaman, a.dosya, a.sayfa, a.ilk_tarih, a.son_tarih, a.yeni, a.degisen, a.ayni
FROM pdks_aktarim a JOIN firma f ON f.id = a.firma_id
ORDER BY a.id DESC'),
('Puantaj ve Mesai', 'PDKS''de eşleşmeyen kişiler', 'Personel kartına bağlanmamış sicil',
 'SELECT f.kod AS firma_kod, k.sicil, k.ad, k.lokasyon, k.gorev
FROM pdks_kisi k JOIN firma f ON f.id = k.firma_id
WHERE k.personel_id IS NULL
ORDER BY f.kod, k.ad'),
('Puantaj ve Mesai', 'Eksik basımlı günler', 'Girişi var, çıkışı olmayan (veya tersi) günler',
 'SELECT k.firma_id, k.sicil, k.ad, b.tarih, b.giris, b.cikis
FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
WHERE (b.giris IS NULL) <> (b.cikis IS NULL) AND b.kod IS NULL
ORDER BY b.tarih DESC
LIMIT 200'),
('Puantaj ve Mesai', 'Puantaj düzeltmeleri', 'Elle düzeltilen günler',
 'SELECT k.ad, d.tarih, d.ham_giris, d.ham_cikis, d.giris, d.cikis, d.kod, d.kaynak, d.kullanici, d.zaman
FROM pdks_duzeltme d JOIN pdks_kisi k ON k.id = d.kisi_id
ORDER BY d.id DESC
LIMIT 200'),
('Puantaj ve Mesai', 'Mesai depo bakiyesi', 'Kişi bazında artı / eksi mesai (saat)',
 'SELECT p.firma_kod, p.ad, p.soyad, ROUND(SUM(m.dk) / 60.0, 1) AS depo_saat
FROM mesai_depo m JOIN v_personel p ON p.id = m.personel_id
GROUP BY m.personel_id
HAVING SUM(m.dk) <> 0
ORDER BY depo_saat'),
('Puantaj ve Mesai', 'Bordroya onaylanan mesailer', 'Parametreler: :yil, :ay',
 'SELECT p.firma_kod, p.ad, p.soyad, o.kaynak, o.fazla_dk, o.tatil_dk, o.tutar_kurus / 100.0 AS tutar_tl, o.zaman
FROM mesai_onay o JOIN v_personel p ON p.id = o.personel_id
WHERE o.yil = :yil AND o.ay = :ay
ORDER BY p.firma_kod, p.ad'),
('Hukuk ve Finans', 'Aktif icra dosyaları', 'İcra / nafaka kesintisi süren dosyalar',
 'SELECT p.firma_kod, p.ad, p.soyad, i.tur, i.sira, i.icra_dairesi, i.dosya_no, i.alacakli, i.toplam_borc_kurus / 100.0 AS borc_tl, i.aylik_tutar_kurus / 100.0 AS aylik_tl
FROM icra_dosyasi i JOIN v_personel p ON p.id = i.personel_id
WHERE i.aktif = 1
ORDER BY p.firma_kod, i.tur, i.sira'),
('Hukuk ve Finans', 'Cevap süresi yaklaşan icra yazıları', 'Cevap son tarihi 14 gün içinde ve cevaplanmamış',
 'SELECT p.firma_kod, p.ad, p.soyad, i.dosya_no, i.icra_dairesi, i.teblig_tarihi, i.cevap_son_tarihi
FROM icra_dosyasi i JOIN v_personel p ON p.id = i.personel_id
WHERE i.cevap_tarihi IS NULL AND i.cevap_son_tarihi IS NOT NULL AND i.cevap_son_tarihi <= date(''now'', ''+14 day'')
ORDER BY i.cevap_son_tarihi'),
('Hukuk ve Finans', 'Arabuluculuk dosyaları', 'Durum ve anlaşma tutarı',
 'SELECT f.kod AS firma_kod, a.basvurucu, a.basvuru_tarihi, a.durum, a.anlasma_tarihi, a.anlasma_tutar_kurus / 100.0 AS anlasma_tl, a.odeme_vadesi
FROM arabuluculuk a JOIN firma f ON f.id = a.firma_id
ORDER BY a.basvuru_tarihi DESC'),
('Hukuk ve Finans', 'Arabuluculuk açık vadeler', 'Ödenmemiş vadeler',
 'SELECT f.kod AS firma_kod, a.basvurucu, v.vade_tarihi, v.tutar_kurus / 100.0 AS tutar_tl
FROM arabuluculuk_vade v JOIN arabuluculuk a ON a.id = v.arabuluculuk_id JOIN firma f ON f.id = a.firma_id
WHERE v.odeme_tarihi IS NULL
ORDER BY v.vade_tarihi'),
('Hukuk ve Finans', 'Finans: bekleyen ödemeler', 'Ödenmemiş veya kısmi ödemeler, vadeye göre',
 'SELECT f.kod AS firma_kod, o.tur, o.baslik, o.alici, o.vade_tarihi, o.tutar_kurus / 100.0 AS tutar_tl, o.odenen_kurus / 100.0 AS odenen_tl, o.durum
FROM finans_odeme o JOIN firma f ON f.id = o.firma_id
WHERE o.durum NOT IN (''ODENDI'', ''IPTAL'')
ORDER BY o.vade_tarihi'),
('Hukuk ve Finans', 'Finans: vadesi geçmiş ödemeler', 'Vade tarihi bugünden önce ve ödenmemiş',
 'SELECT f.kod AS firma_kod, o.tur, o.baslik, o.vade_tarihi, (o.tutar_kurus - o.odenen_kurus) / 100.0 AS kalan_tl
FROM finans_odeme o JOIN firma f ON f.id = o.firma_id
WHERE o.vade_tarihi < date(''now'') AND o.odenen_kurus < o.tutar_kurus AND o.durum <> ''IPTAL''
ORDER BY o.vade_tarihi'),
('Hukuk ve Finans', 'Finans: tür bazında aylık yük', 'Parametre: :yil — ödeme türü ve dönem toplamı',
 'SELECT o.donem, o.tur, COUNT(*) AS kayit, ROUND(SUM(o.tutar_kurus) / 100.0, 2) AS toplam_tl
FROM finans_odeme o
WHERE o.donem LIKE :yil || ''%''
GROUP BY o.donem, o.tur
ORDER BY o.donem, o.tur'),
('Hukuk ve Finans', 'İşten çıkış kayıtları', 'Kıdem ve ihbar tutarları',
 'SELECT p.firma_kod, p.ad, p.soyad, c.cikis_tarihi, c.cikis_kodu, c.kidem_hak, c.ihbar_hak, c.kidem_brut_kurus / 100.0 AS kidem_tl, c.ihbar_kurus / 100.0 AS ihbar_tl, c.izin_kurus / 100.0 AS izin_tl
FROM cikis_kaydi c JOIN v_personel p ON p.id = c.personel_id
ORDER BY c.cikis_tarihi DESC'),
('Maliyet ve Yan Haklar', 'Dış veriler: yan hak maliyeti', 'Parametre: :yil — tür ve birim toplamı',
 'SELECT f.kod AS firma_kod, m.ay, m.tur, m.birim, m.toplam_kurus / 100.0 AS toplam_tl, m.indirim_kurus / 100.0 AS indirim_tl, m.net_kurus / 100.0 AS net_tl
FROM maliyet_yan_hak m JOIN firma f ON f.id = m.firma_id
WHERE m.yil = :yil
ORDER BY m.ay, f.kod, m.tur'),
('Maliyet ve Yan Haklar', 'Mağaza ciro ve kota', 'Parametre: :yil — lokasyon bazında',
 'SELECT l.kod AS lokasyon, l.ad, t.ay, t.kanal, t.ciro_kurus / 100.0 AS ciro_tl, t.kota_kurus / 100.0 AS kota_tl, t.durum
FROM maliyet_ticari t JOIN lokasyon l ON l.id = t.lokasyon_id
WHERE t.yil = :yil
ORDER BY t.ay, l.kod'),
('Maliyet ve Yan Haklar', 'Multinet: aylık yükleme özeti', 'Parametreler: :yil, :ay (firma ve durum bazında)',
 'SELECT f.kod AS firma_kod, y.durum, COUNT(*) AS kisi, ROUND(SUM(y.yemek_kurus) / 100.0, 2) AS yemek_tl, ROUND(SUM(y.yol_kurus) / 100.0, 2) AS yol_tl, ROUND(SUM(y.mahsup_kurus) / 100.0, 2) AS mahsup_tl, ROUND(SUM(y.yuklenecek_kurus) / 100.0, 2) AS yuklenecek_tl
FROM yemek_yukleme y JOIN firma f ON f.id = y.firma_id
WHERE y.yil = :yil AND y.ay = :ay
GROUP BY y.firma_id, y.durum'),
('Maliyet ve Yan Haklar', 'Multinet: kişi bakiye defteri', 'Yükleme / mahsup / geri çekim hareketleri',
 'SELECT p.firma_kod, p.ad, p.soyad, h.yil, h.ay, h.yuklenen_kurus / 100.0 AS yuklenen_tl, h.mahsup_kurus / 100.0 AS mahsup_tl, h.geri_cekim_kurus / 100.0 AS geri_cekim_tl, h.kaynak
FROM yemek_bakiye_hareketi h JOIN v_personel p ON p.id = h.personel_id
ORDER BY h.yil DESC, h.ay DESC, p.firma_kod, p.ad'),
('Maliyet ve Yan Haklar', 'Yemek ve yol tarifeleri', 'Tarihli yan hak tarifeleri',
 'SELECT kalem, grup, bolge, gecerlilik_bas, gunluk_kurus / 100.0 AS gunluk_tl, ust_sinir_kurus / 100.0 AS ust_sinir_tl, sabit_kurus / 100.0 AS sabit_tl
FROM yan_hak_tarife
ORDER BY kalem, grup, bolge, gecerlilik_bas DESC'),
('Maliyet ve Yan Haklar', 'Ödeme tanımları', 'Net/brüt, SGK, GV, damga bayrakları',
 'SELECT COALESCE(f.kod, ''(genel)'') AS firma, o.ad, o.net_mi, o.sgk_li, o.gv_li, o.damga_li, o.tekrar, o.istisna_turu, o.odeme_sirasi, o.baslangic
FROM odeme_tanimi o LEFT JOIN firma f ON f.id = o.firma_id
ORDER BY firma, o.sira, o.ad'),
('Sistem ve Kontrol', 'Denetim izi: kullanıcı ve tablo özeti', 'Hangi kullanıcı hangi tabloyu kaç kez değiştirdi',
 'SELECT kullanici, tablo, islem, COUNT(*) AS adet, MAX(zaman) AS son
FROM denetim_izi
GROUP BY kullanici, tablo, islem
ORDER BY son DESC'),
('Sistem ve Kontrol', 'Denetim izi: bir kaydın geçmişi', 'Parametreler: :tablo, :kayit_id',
 'SELECT zaman, kullanici, islem, eski, yeni
FROM denetim_izi
WHERE tablo = :tablo AND kayit_id = :kayit_id
ORDER BY id'),
('Sistem ve Kontrol', 'Denetim izi: bugünkü değişiklikler', 'Bugün yapılan tüm yazmalar',
 'SELECT zaman, kullanici, tablo, kayit_id, islem
FROM denetim_izi
WHERE date(zaman) = date(''now'', ''localtime'')
ORDER BY id DESC'),
('Sistem ve Kontrol', 'Personel ücret değişim geçmişi', 'Ücret değişikliği kayıtları',
 'SELECT g.tarih, p.firma_kod, p.ad, p.soyad, g.eski_deger, g.yeni_deger, g.kaynak, g.kullanici
FROM personel_gecmis g JOIN v_personel p ON p.id = g.personel_id
WHERE g.tur = ''ÜCRET''
ORDER BY g.id DESC
LIMIT 200'),
('Sistem ve Kontrol', 'Parametre setleri', 'Yasal parametre sürümleri',
 'SELECT id, baslangic, firma_id, aciklama
FROM parametre_seti
ORDER BY baslangic DESC'),
('Sistem ve Kontrol', 'Tablo satır sayıları', 'Önemli tabloların satır adedi',
 'SELECT ''firma'' AS tablo, COUNT(*) AS satir FROM firma
UNION ALL SELECT ''personel'', COUNT(*) FROM personel
UNION ALL SELECT ''kisi'', COUNT(*) FROM kisi
UNION ALL SELECT ''bordro_satiri'', COUNT(*) FROM bordro_satiri
UNION ALL SELECT ''izin'', COUNT(*) FROM izin
UNION ALL SELECT ''avans'', COUNT(*) FROM avans
UNION ALL SELECT ''pdks_basim'', COUNT(*) FROM pdks_basim
UNION ALL SELECT ''denetim_izi'', COUNT(*) FROM denetim_izi'),
('Sistem ve Kontrol', 'Şube SGK sicil kontrolü', 'SGK sicil numarası boş veya kısa şubeler',
 'SELECT f.kod AS firma_kod, s.kod, s.ad, s.sgk_sicil_no, s.isveren_istisna_orani
FROM sube s JOIN firma f ON f.id = s.firma_id
WHERE s.sgk_sicil_no IS NULL OR LENGTH(s.sgk_sicil_no) < 20
ORDER BY f.kod, s.kod'),
('Sistem ve Kontrol', 'Lokasyon kataloğu', 'Birim, konsept, il ve norm kadro',
 'SELECT f.kod AS firma_kod, l.kod, l.ad, l.birim, l.konsept, l.kategori, l.bolge, l.il, l.m2, l.norm_kadro, l.durum
FROM lokasyon l JOIN firma f ON f.id = l.firma_id
ORDER BY f.kod, l.kod'),
('Sistem ve Kontrol', 'Norm kadro ve fiili kadro', 'Lokasyon norm kadrosu ile aktif personel sayısı',
 'SELECT l.kod, l.ad, l.norm_kadro, COUNT(p.id) AS fiili, COUNT(p.id) - COALESCE(l.norm_kadro, 0) AS fark
FROM lokasyon l LEFT JOIN personel p ON p.lokasyon_id = l.id AND p.isten_cikis IS NULL
WHERE l.aktif = 1
GROUP BY l.id
ORDER BY fark DESC');
`,
  },
  {
    surum: 39,
    ad: "Eksik gün mutabakatı onayı (puantaj eksik günü = izin kayıtları)",
    sql: `
CREATE TABLE IF NOT EXISTS eksik_gun_onay (
  id             INTEGER PRIMARY KEY,
  personel_id    INTEGER NOT NULL REFERENCES personel(id),
  yil            INTEGER NOT NULL,
  ay             INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  rapor          INTEGER NOT NULL DEFAULT 0,
  ucretsiz       INTEGER NOT NULL DEFAULT 0,
  devamsiz       INTEGER NOT NULL DEFAULT 0,
  belge_islendi  INTEGER NOT NULL DEFAULT 0,
  not_metni      TEXT,
  kullanici      TEXT NOT NULL DEFAULT '',
  zaman          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  UNIQUE (personel_id, yil, ay)
) STRICT;
`,
  },
  {
    surum: 40,
    ad: "Firma kısa kodu (BRD bordro kodunda kullanılır; tanıtıcı ad değişmez)",
    sql: `
ALTER TABLE firma ADD COLUMN kisa_kod TEXT;
`,
  },
  {
    surum: 41,
    ad: "Sicil no Kişi Kartına taşındı (kişi başına tek sicil, personel kartlarına yayılır); BR- numarası kullanımdan kalktı",
    sql: `
ALTER TABLE kisi ADD COLUMN sicil_no TEXT;
CREATE INDEX IF NOT EXISTS ix_kisi_sicil ON kisi (sicil_no);

-- Mevcut personel kayıtlarından kişi sicili: aktif kayıt önce, sonra en eski kayıt.
UPDATE kisi SET sicil_no = (
  SELECT trim(p.sicil_no) FROM personel p
  WHERE p.kisi_id = kisi.id AND p.sicil_no IS NOT NULL AND trim(p.sicil_no) <> ''
  ORDER BY (p.isten_cikis IS NULL) DESC, p.id LIMIT 1
) WHERE sicil_no IS NULL;
-- Siciline sahip kişinin sicilsiz personel kartlarına aynı sicil yazılır.
UPDATE personel SET sicil_no = (SELECT k.sicil_no FROM kisi k WHERE k.id = personel.kisi_id)
WHERE (sicil_no IS NULL OR trim(sicil_no) = '') AND kisi_id IN (SELECT id FROM kisi WHERE sicil_no IS NOT NULL);

-- Senkron: personel kartından gelen sicil kişide boşsa kişiye yazılır; kişide sicil varsa boş kartlara yayılır.
CREATE TRIGGER IF NOT EXISTS tr_personel_sicil_kisiye AFTER INSERT ON personel
WHEN NEW.kisi_id IS NOT NULL AND NEW.sicil_no IS NOT NULL AND trim(NEW.sicil_no) <> ''
BEGIN
  UPDATE kisi SET sicil_no = trim(NEW.sicil_no) WHERE id = NEW.kisi_id AND (sicil_no IS NULL OR trim(sicil_no) = '');
END;
CREATE TRIGGER IF NOT EXISTS tr_personel_sicil_kisiye_g AFTER UPDATE OF sicil_no, kisi_id ON personel
WHEN NEW.kisi_id IS NOT NULL AND NEW.sicil_no IS NOT NULL AND trim(NEW.sicil_no) <> ''
BEGIN
  UPDATE kisi SET sicil_no = trim(NEW.sicil_no) WHERE id = NEW.kisi_id AND (sicil_no IS NULL OR trim(sicil_no) = '');
END;
CREATE TRIGGER IF NOT EXISTS tr_personel_sicil_kisiden AFTER INSERT ON personel
WHEN NEW.kisi_id IS NOT NULL AND (NEW.sicil_no IS NULL OR trim(NEW.sicil_no) = '')
BEGIN
  UPDATE personel SET sicil_no = (SELECT sicil_no FROM kisi WHERE id = NEW.kisi_id) WHERE id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS tr_kisi_sicil_yay AFTER UPDATE OF sicil_no ON kisi
WHEN NEW.sicil_no IS NOT NULL AND trim(NEW.sicil_no) <> ''
BEGIN
  UPDATE personel SET sicil_no = NEW.sicil_no WHERE kisi_id = NEW.id AND (sicil_no IS NULL OR trim(sicil_no) = '');
END;
`,
  },
  {
    surum: 42,
    ad: "Personel kartında norm kadro dışı işareti (kişiyi norm kadro raporunda saymama)",
    sql: `
ALTER TABLE personel ADD COLUMN norm_kadro_disi INTEGER NOT NULL DEFAULT 0 CHECK (norm_kadro_disi IN (0, 1));
UPDATE sorgu_sablonu
SET sql = replace(sql, 'p.lokasyon_id = l.id AND p.isten_cikis IS NULL', 'p.lokasyon_id = l.id AND p.isten_cikis IS NULL AND p.norm_kadro_disi = 0')
WHERE ad = 'Norm kadro ve fiili kadro';
`,
  },
  {
    surum: 43,
    ad: "Norm kadro dönemli elle yer atamaları (kişi-ay)",
    sql: `
CREATE TABLE IF NOT EXISTS norm_kadro_donem (
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  lokasyon_id INTEGER NOT NULL REFERENCES lokasyon(id) ON DELETE CASCADE,
  kullanici   TEXT NOT NULL DEFAULT '',
  zaman       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  PRIMARY KEY (personel_id, yil, ay)
) STRICT;
`,
  },
  {
    surum: 44,
    ad: "Kadro lokasyonu değişiklik önerisi kararları (onay/ret, kişi-ay)",
    sql: `
CREATE TABLE IF NOT EXISTS kadro_oneri_karar (
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  donem       TEXT NOT NULL CHECK (donem GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  lokasyon_id INTEGER NOT NULL REFERENCES lokasyon(id) ON DELETE CASCADE,
  karar       TEXT NOT NULL CHECK (karar IN ('ONAY', 'RET')),
  kullanici   TEXT NOT NULL DEFAULT '',
  zaman       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')),
  PRIMARY KEY (personel_id, donem)
) STRICT;
`,
  },
  {
    surum: 45,
    ad: "Aylık puantajda günlük mağazadan ayrı kadro lokasyonu",
    sql: `
CREATE TABLE IF NOT EXISTS pdks_ay_kadro (
  aktarim_id INTEGER NOT NULL REFERENCES pdks_aktarim(id) ON DELETE CASCADE,
  kisi_id INTEGER NOT NULL REFERENCES pdks_kisi(id) ON DELETE CASCADE,
  tarih TEXT NOT NULL,
  lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE SET NULL,
  lokasyon TEXT NOT NULL,
  eski_lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE SET NULL,
  gecmis_id INTEGER REFERENCES personel_gecmis(id) ON DELETE SET NULL,
  PRIMARY KEY (aktarim_id, kisi_id)
) STRICT;
CREATE INDEX IF NOT EXISTS ix_pdks_ay_kadro_kisi ON pdks_ay_kadro(kisi_id, tarih DESC, aktarim_id DESC);
`,
  },
  {
    surum: 46,
    ad: "Aylık kadro aktarımında zaman damgası yerine kimlik sırası (aynı milisaniye yarışını önler)",
    sql: `
-- Aktarım anındaki en büyük personel_gecmis kimliği: bundan SONRA yazılan lokasyon geçmişi kadroyu değiştirir sayılır.
-- Eski satırlarda NULL kalır (eski zaman damgası kuralı sürer).
ALTER TABLE pdks_ay_kadro ADD COLUMN gecmis_son_id INTEGER;
`,
  },
  {
    surum: 47,
    ad: "Taşeron personel takibi: taşeron firma, ilişki (eş çalışma), yer, fiyat sürümü, sözleşme, puantaj, fatura, SGK hizmet listesi",
    sql: `
CREATE TABLE IF NOT EXISTS taseron_firma (
  id         INTEGER PRIMARY KEY,
  ad         TEXT NOT NULL,
  vergi_no   TEXT,
  sgk_sicil  TEXT,
  hizmet_turu TEXT,
  yetkili    TEXT,
  telefon    TEXT,
  aciklama   TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma  TEXT NOT NULL DEFAULT ${zaman},
  guncelleme TEXT NOT NULL DEFAULT ${zaman}
) STRICT;

-- Hizmeti alan (bordro) firma ile taşeron arasındaki ilişki; aynı firmada birden çok taşeron çalışabilir (eş çalışma).
CREATE TABLE IF NOT EXISTS taseron_iliski (
  id               INTEGER PRIMARY KEY,
  firma_id         INTEGER NOT NULL REFERENCES firma(id),
  taseron_firma_id INTEGER NOT NULL REFERENCES taseron_firma(id),
  hizmet           TEXT NOT NULL DEFAULT '',
  baslangic        TEXT CHECK (baslangic IS NULL OR baslangic GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  bitis            TEXT CHECK (bitis IS NULL OR bitis GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  aktif            INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  aciklama         TEXT,
  olusturma        TEXT NOT NULL DEFAULT ${zaman},
  guncelleme       TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (firma_id, taseron_firma_id, hizmet)
) STRICT;
CREATE INDEX IF NOT EXISTS ix_taseron_iliski_firma ON taseron_iliski (firma_id, aktif);

-- Çalışma yeri (puantajdaki "çalıştığı firma/şube"); fiyat grubu hesap parametrelerinde kullanılır.
CREATE TABLE IF NOT EXISTS taseron_yer (
  id          INTEGER PRIMARY KEY,
  iliski_id   INTEGER NOT NULL REFERENCES taseron_iliski(id) ON DELETE CASCADE,
  ad          TEXT NOT NULL,
  grup        TEXT NOT NULL DEFAULT 'A',
  lokasyon_id INTEGER REFERENCES lokasyon(id) ON DELETE SET NULL,
  aktif       INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  olusturma   TEXT NOT NULL DEFAULT ${zaman},
  guncelleme  TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (iliski_id, ad)
) STRICT;

CREATE TABLE IF NOT EXISTS taseron_sozlesme (
  id             INTEGER PRIMARY KEY,
  iliski_id      INTEGER NOT NULL REFERENCES taseron_iliski(id) ON DELETE CASCADE,
  ad             TEXT NOT NULL,
  baslangic      TEXT CHECK (baslangic IS NULL OR baslangic GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  bitis          TEXT CHECK (bitis IS NULL OR bitis GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  otomatik_uzama INTEGER NOT NULL DEFAULT 0 CHECK (otomatik_uzama IN (0, 1)),
  dosya_yolu     TEXT,
  aciklama       TEXT,
  olusturma      TEXT NOT NULL DEFAULT ${zaman},
  guncelleme     TEXT NOT NULL DEFAULT ${zaman}
) STRICT;

-- Hesap parametreleri (JSON); gecerli_from tarihinden itibaren geçerli, her zam yeni sürümdür.
CREATE TABLE IF NOT EXISTS taseron_surum (
  id          INTEGER PRIMARY KEY,
  iliski_id   INTEGER NOT NULL REFERENCES taseron_iliski(id) ON DELETE CASCADE,
  sozlesme_id INTEGER REFERENCES taseron_sozlesme(id) ON DELETE SET NULL,
  gecerli_from TEXT NOT NULL CHECK (gecerli_from GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  parametre   TEXT NOT NULL,
  aciklama    TEXT,
  olusturma   TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (iliski_id, gecerli_from)
) STRICT;

CREATE TABLE IF NOT EXISTS taseron_personel (
  id               INTEGER PRIMARY KEY,
  taseron_firma_id INTEGER NOT NULL REFERENCES taseron_firma(id) ON DELETE CASCADE,
  ad_soyad         TEXT NOT NULL,
  anahtar          TEXT NOT NULL,
  tc               TEXT,
  kisi_id          INTEGER REFERENCES kisi(id) ON DELETE SET NULL,
  ise_giris        TEXT,
  cikis            TEXT,
  aktif            INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  aciklama         TEXT,
  olusturma        TEXT NOT NULL DEFAULT ${zaman},
  guncelleme       TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (taseron_firma_id, anahtar)
) STRICT;

-- Gün gün çalışma kaydı. Tutar saklanmaz (parametrelerden hesaplanır); excel_tutar_kurus yalnız karşılaştırma içindir.
CREATE TABLE IF NOT EXISTS taseron_puantaj (
  id              INTEGER PRIMARY KEY,
  iliski_id       INTEGER NOT NULL REFERENCES taseron_iliski(id) ON DELETE CASCADE,
  personel_id     INTEGER NOT NULL REFERENCES taseron_personel(id) ON DELETE CASCADE,
  yer_id          INTEGER REFERENCES taseron_yer(id) ON DELETE SET NULL,
  tarih           TEXT NOT NULL CHECK (tarih GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  giris           TEXT,
  cikis           TEXT,
  mesai_saat      REAL CHECK (mesai_saat IS NULL OR mesai_saat >= 0),
  excel_tutar_kurus INTEGER,
  kaynak          TEXT,
  olusturma       TEXT NOT NULL DEFAULT ${zaman},
  guncelleme      TEXT NOT NULL DEFAULT ${zaman}
) STRICT;
CREATE INDEX IF NOT EXISTS ix_taseron_puantaj_tarih ON taseron_puantaj (iliski_id, tarih);
CREATE INDEX IF NOT EXISTS ix_taseron_puantaj_personel ON taseron_puantaj (personel_id, tarih);

-- 15 günlük fatura dönemi (bas: ayın 1'i veya 16'sı).
CREATE TABLE IF NOT EXISTS taseron_fatura (
  id              INTEGER PRIMARY KEY,
  iliski_id       INTEGER NOT NULL REFERENCES taseron_iliski(id) ON DELETE CASCADE,
  bas             TEXT NOT NULL CHECK (bas GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  bit             TEXT NOT NULL CHECK (bit GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  fatura_no       TEXT,
  tarih           TEXT,
  matrah_kurus    INTEGER NOT NULL DEFAULT 0,
  kdv_kurus       INTEGER NOT NULL DEFAULT 0,
  tevkifat_kurus  INTEGER NOT NULL DEFAULT 0,
  odenecek_kurus  INTEGER NOT NULL DEFAULT 0,
  aciklama        TEXT,
  olusturma       TEXT NOT NULL DEFAULT ${zaman},
  guncelleme      TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (iliski_id, bas)
) STRICT;

CREATE TABLE IF NOT EXISTS taseron_sgk_liste (
  id               INTEGER PRIMARY KEY,
  taseron_firma_id INTEGER NOT NULL REFERENCES taseron_firma(id) ON DELETE CASCADE,
  donem            TEXT NOT NULL CHECK (donem GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  belge_cesidi     TEXT NOT NULL DEFAULT '',
  isyeri_sicil     TEXT,
  olusturma        TEXT NOT NULL DEFAULT ${zaman},
  UNIQUE (taseron_firma_id, donem, belge_cesidi)
) STRICT;
CREATE TABLE IF NOT EXISTS taseron_sgk_satir (
  id            INTEGER PRIMARY KEY,
  liste_id      INTEGER NOT NULL REFERENCES taseron_sgk_liste(id) ON DELETE CASCADE,
  tc            TEXT NOT NULL,
  ad_soyad      TEXT NOT NULL,
  anahtar       TEXT NOT NULL,
  prim_gun      INTEGER NOT NULL DEFAULT 0,
  eksik_gun     INTEGER NOT NULL DEFAULT 0,
  ucret_kurus   INTEGER NOT NULL DEFAULT 0,
  ikramiye_kurus INTEGER NOT NULL DEFAULT 0,
  giris_gg      INTEGER NOT NULL DEFAULT 0,
  cikis_gg      INTEGER NOT NULL DEFAULT 0,
  cikis_nedeni  TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS ix_taseron_sgk_satir ON taseron_sgk_satir (liste_id, anahtar);
`,
  },
  {
    surum: 48,
    ad: "Kişi bazında bordro kilidi: kişinin o ay puantaj/hücre değişikliği kapatılır (ay kilidinden bağımsız, hesabı dondurmaz)",
    sql: `
CREATE TABLE IF NOT EXISTS bordro_kisi_kilidi (
  personel_id INTEGER NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  zaman       TEXT NOT NULL DEFAULT ${zaman},
  PRIMARY KEY (personel_id, yil, ay)
) STRICT;
`,
  },
  {
    surum: 49,
    ad: "Personel hizmet tarihi: yıllık izin hesabı hizmet tarihinden, tazminat kıdem başlangıcından (ilk değer kıdem/işe girişten bir kez kopyalanır)",
    sql: `
ALTER TABLE personel ADD COLUMN hizmet_tarihi TEXT;
UPDATE personel SET hizmet_tarihi = COALESCE(kidem_baslangic, ise_giris);
`,
  },
  {
    surum: 50,
    ad: "Firma otomatik BES (OKS) kapsamı: 4632 s. K. ek m.2 (5 çalışan eşiği)",
    sql: `
ALTER TABLE firma ADD COLUMN otomatik_bes TEXT NOT NULL DEFAULT 'OTOMATIK' CHECK (otomatik_bes IN ('OTOMATIK', 'DAHIL', 'HARIC'));
`,
  },
  {
    surum: 51,
    ad: "Operasyon tipi lokasyon grubu ve varsayılan operasyon grupları",
    sql: `
INSERT OR IGNORE INTO lokasyon_tipi (kod, ad, gruplamali, coklu_uyelik, sistem, aciklama, sira)
VALUES ('OPERASYON', 'Operasyon Tipi', 1, 0, 0, 'Mağaza, Merkez, Lojistik ve Diğer operasyon grupları (Prim kapsamı dahil)', 15);

INSERT OR IGNORE INTO lokasyon_grup (tip_id, kod, ad, aciklama)
SELECT id, 'MAGAZA_OP', 'Mağaza Operasyonu', 'Mağaza satış ve operasyon lokasyonları' FROM lokasyon_tipi WHERE kod = 'OPERASYON';
INSERT OR IGNORE INTO lokasyon_grup (tip_id, kod, ad, aciklama)
SELECT id, 'MERKEZ_OP', 'Merkez Operasyonu', 'Genel müdürlük / merkez ofis lokasyonları' FROM lokasyon_tipi WHERE kod = 'OPERASYON';
INSERT OR IGNORE INTO lokasyon_grup (tip_id, kod, ad, aciklama)
SELECT id, 'LOJISTIK_OP', 'Lojistik Operasyonu', 'Merkez depo ve lojistik lokasyonları' FROM lokasyon_tipi WHERE kod = 'OPERASYON';
INSERT OR IGNORE INTO lokasyon_grup (tip_id, kod, ad, aciklama)
SELECT id, 'DIGER_OP', 'Diğer Operasyon', 'Diğer operasyon lokasyonları' FROM lokasyon_tipi WHERE kod = 'OPERASYON';
`,
  },
  {
    surum: 52,
    ad: "Personel kartına satıcı kodu eklendi (ilk değer sicil numarasından kopyalanır)",
    sql: `
ALTER TABLE personel ADD COLUMN satici_kodu TEXT;
UPDATE personel SET satici_kodu = sicil_no WHERE satici_kodu IS NULL AND sicil_no IS NOT NULL AND trim(sicil_no) <> '';
`,
  },
  {
    surum: 53,
    ad: "İşten çıkış: ihbar Tazminat Bordrosu'na gider, ücret bordrosuna yalnız istisna seçilirse yazılır (eski kayıtlar yazılır kabul edilir)",
    sql: `
ALTER TABLE cikis_kaydi ADD COLUMN ihbar_bordroya_yaz INTEGER NOT NULL DEFAULT 1 CHECK (ihbar_bordroya_yaz IN (0, 1));
`,
  },
];

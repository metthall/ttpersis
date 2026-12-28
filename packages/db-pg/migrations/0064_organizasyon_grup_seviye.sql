-- Organizasyon ve İş Analizi modüllerini firma bağımsız (grup geneli ortak) ve 10 kademeli seviye yapısına taşır.
-- Mevcut yayımlanmış göçler (0038, 0039) değiştirilmez; tüm işlemler veri kaybettirmeden yapılır.

-- 1) Firma bağımsız (grup geneli) kayıt desteği: firma_id NULL olabilir.
ALTER TABLE org_birim    ALTER COLUMN firma_id DROP NOT NULL;
ALTER TABLE org_gorev    ALTER COLUMN firma_id DROP NOT NULL;
ALTER TABLE isa_surec    ALTER COLUMN firma_id DROP NOT NULL;
ALTER TABLE isa_thread   ALTER COLUMN firma_id DROP NOT NULL;
ALTER TABLE isa_pipeline ALTER COLUMN firma_id DROP NOT NULL;

-- Grup geneli (firma_id IS NULL) tekillik indeksleri.
CREATE UNIQUE INDEX IF NOT EXISTS ux_org_birim_kod_genel    ON org_birim    (upper(kod)) WHERE firma_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_org_gorev_kod_genel    ON org_gorev    (upper(kod)) WHERE firma_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_isa_surec_kod_genel    ON isa_surec    (upper(kod)) WHERE firma_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_isa_thread_kod_genel   ON isa_thread   (upper(kod)) WHERE firma_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_isa_pipeline_kod_genel ON isa_pipeline (upper(kod)) WHERE firma_id IS NULL;

-- Grup geneli kod sayacı tablosu.
CREATE TABLE IF NOT EXISTS org_kod_sayac_genel (
  onek   TEXT PRIMARY KEY,
  son_no INTEGER NOT NULL DEFAULT 0
);

-- 2) 10 kademeli seviye yapısı (eski YONETIM varsa YONETICI'ye çevrilir).
UPDATE org_gorev SET seviye = 'YONETICI' WHERE seviye = 'YONETIM';
ALTER TABLE org_gorev DROP CONSTRAINT IF EXISTS org_gorev_seviye_check;
ALTER TABLE org_gorev ADD CONSTRAINT org_gorev_seviye_check
  CHECK (seviye IN ('UST_YONETIM','MUDUR','YONETICI','SEF_SORUMLU','KIDEMLI_UZMAN','UZMAN','UZMAN_YRD','OPERASYON','DESTEK','OZEL'));

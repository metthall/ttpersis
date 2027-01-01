-- Çıkış önerisinden bağımsız, sürümlü tazminat bordrosu. Eski kayıtlar korunur.
ALTER TABLE cikis_kaydi ADD COLUMN IF NOT EXISTS tazminat_oneri BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS tazminat_bordrosu (
  id BIGSERIAL PRIMARY KEY,
  personel_id BIGINT NOT NULL REFERENCES personel(id),
  cikis_tarihi DATE NOT NULL,
  durum TEXT NOT NULL DEFAULT 'TASLAK' CHECK (durum IN ('TASLAK','KESINLESEN')),
  surum INTEGER NOT NULL DEFAULT 1 CHECK (surum > 0),
  girdi JSONB NOT NULL CHECK (jsonb_typeof(girdi) = 'object'),
  hesap JSONB NOT NULL CHECK (jsonb_typeof(hesap) = 'object'),
  kidem_brut_kurus BIGINT NOT NULL CHECK (kidem_brut_kurus BETWEEN 0 AND 10000000000000),
  kidem_damga_kurus BIGINT NOT NULL CHECK (kidem_damga_kurus BETWEEN 0 AND kidem_brut_kurus),
  ihbar_kurus BIGINT NOT NULL CHECK (ihbar_kurus BETWEEN 0 AND 10000000000000),
  net_kurus BIGINT NOT NULL CHECK (net_kurus BETWEEN 0 AND 10000000000000),
  olusturma TIMESTAMPTZ NOT NULL DEFAULT now(),
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (personel_id, cikis_tarihi)
);
CREATE INDEX IF NOT EXISTS tazminat_bordrosu_donem ON tazminat_bordrosu (cikis_tarihi, durum);
CREATE UNIQUE INDEX IF NOT EXISTS tazminat_bordrosu_kisi_ay ON tazminat_bordrosu
  (personel_id,(date_trunc('month',cikis_tarihi::timestamp)));
ALTER TABLE finans_hareket ADD COLUMN IF NOT EXISTS odeme_kanali TEXT NOT NULL DEFAULT 'FINANS_TALIMATI'
  CHECK (odeme_kanali IN ('FINANS_TALIMATI','IK_MAAS_HESABI'));
CREATE TABLE IF NOT EXISTS finans_maas_esleme (
  hareket_id BIGINT NOT NULL REFERENCES finans_hareket(id) ON DELETE CASCADE,
  personel_id BIGINT NOT NULL REFERENCES personel(id),
  tutar_kurus BIGINT NOT NULL CHECK (tutar_kurus BETWEEN 1 AND 10000000000000),
  PRIMARY KEY (hareket_id,personel_id)
);
CREATE INDEX IF NOT EXISTS finans_maas_esleme_personel ON finans_maas_esleme(personel_id);
CREATE TABLE IF NOT EXISTS maas_donem_bloke (
  personel_id BIGINT NOT NULL REFERENCES personel(id),
  yil INTEGER NOT NULL CHECK (yil BETWEEN 2000 AND 2100),
  ay INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  bloke BOOLEAN NOT NULL,
  PRIMARY KEY(personel_id,yil,ay)
);

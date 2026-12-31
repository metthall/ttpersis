-- 0093: İkramiye ve Merkez – Depo prim çalışmaları gelişmiş alanları.
-- Senaryo bayrağı (bordroya önerilemez), kural yapılandırması JSONB ve kişi anlık görüntü sütunları.
-- Mevcut kayıtlar senaryo=false, kurallar='{}', yeni kişi alanları NULL/0/false ile geriye dönük uyumlu kalır.
ALTER TABLE prim_ozel_calisma ADD COLUMN IF NOT EXISTS senaryo BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE prim_ozel_calisma ADD COLUMN IF NOT EXISTS kurallar JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(kurallar) = 'object');

ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS kidem_ay INTEGER CHECK (kidem_ay >= 0);
ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS calisilan_gun INTEGER CHECK (calisilan_gun >= 0);
ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS donem_gun INTEGER CHECK (donem_gun > 0);
ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS dusulen_izin_gun INTEGER NOT NULL DEFAULT 0 CHECK (dusulen_izin_gun >= 0);
ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS kademe_kod TEXT CHECK (kademe_kod IS NULL OR length(btrim(kademe_kod)) BETWEEN 1 AND 20);
ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS performans_harf TEXT CHECK (performans_harf IN ('A', 'B', 'C', 'D'));
ALTER TABLE prim_ozel_kisi ADD COLUMN IF NOT EXISTS brut_ucret_mi BOOLEAN NOT NULL DEFAULT false;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_prim_ozel_kisi_gun') THEN
    ALTER TABLE prim_ozel_kisi ADD CONSTRAINT ck_prim_ozel_kisi_gun
      CHECK (calisilan_gun IS NULL OR donem_gun IS NULL OR calisilan_gun <= donem_gun);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_prim_ozel_calisma_tur_donem ON prim_ozel_calisma (tur, yil DESC, ay DESC, id DESC);

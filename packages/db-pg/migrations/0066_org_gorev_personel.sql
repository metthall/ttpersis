-- 0066: Organizasyon görevlerine prim rolü ve personel görev geçmişine org_gorev/org_birim bağları.
-- Yalnız PostgreSQL; mevcut veriler korunur, SQLite karşılığı yoktur.
ALTER TABLE org_gorev
  ADD COLUMN IF NOT EXISTS prim_rolu TEXT
  CHECK (prim_rolu IS NULL OR prim_rolu IN ('SATIS', 'MUDUR', 'KASA', 'DEPO', 'BOLGE', 'DIGER'));

ALTER TABLE personel_gecmis
  ADD COLUMN IF NOT EXISTS org_gorev_id BIGINT REFERENCES org_gorev(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS org_birim_id BIGINT REFERENCES org_birim(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ix_personel_gecmis_gorev_tarih
  ON personel_gecmis (personel_id, tarih DESC, id DESC)
  WHERE tur IN ('GİRİŞ', 'GÖREV');

-- Adım 4 / 2. dilim: Aylık Bordro çekirdeği (sunucuda hesap).
-- bordro_donemi / bordro_satiri 0001'de vardı; burada yeniden üretilebilirlik ve eşzamanlılık alanları eklenir.
ALTER TABLE bordro_satiri
  ADD COLUMN surum           BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN motor_surumu    TEXT,
  ADD COLUMN parametre_ozeti TEXT,
  ADD COLUMN hesap_zamani    TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TRIGGER tr_surum BEFORE UPDATE ON bordro_satiri FOR EACH ROW EXECUTE FUNCTION tf_surum_artir();

-- Aynı kişi/dönem için ay içi geçmiş sorguları
CREATE INDEX ix_bordro_donemi_sube_ay ON bordro_donemi (sube_id, yil, ay);

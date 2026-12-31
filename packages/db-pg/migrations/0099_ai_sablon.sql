-- Persis AI merkezi şablon kütüphanesi (Excel, PDF, Word, PowerPoint, Grafik, Generative UI).
-- Yalnız ekleme, tekrar çalıştırılabilir. Marka kiti (firma_marka) ile otomatik miras kurar.

CREATE TABLE IF NOT EXISTS ai_sablon (
  id BIGSERIAL PRIMARY KEY,
  kod TEXT NOT NULL CHECK (char_length(btrim(kod)) BETWEEN 2 AND 60 AND kod ~ '^[a-z0-9_-]+$'),
  ad TEXT NOT NULL CHECK (char_length(btrim(ad)) BETWEEN 2 AND 120),
  aciklama TEXT NOT NULL DEFAULT '' CHECK (char_length(aciklama) <= 400),
  bicim TEXT NOT NULL CHECK (bicim IN ('xlsx', 'pdf', 'docx', 'pptx', 'grafik', 'ui')),
  yontem TEXT NOT NULL DEFAULT 'hazir' CHECK (yontem IN ('hazir', 'ogrenilen', 'iskelet')),
  tablo_tipi TEXT NOT NULL DEFAULT 'duz' CHECK (tablo_tipi IN ('duz', 'kpi', 'gruplu', 'karsilastirma', 'pivot', 'karne', 'ikikat', 'coksekme')),
  tema TEXT NOT NULL DEFAULT 'marka' CHECK (tema IN ('marka', 'lacivert', 'antrasit', 'baski', 'yesil', 'ozel')),
  firma_id BIGINT REFERENCES firma(id) ON DELETE SET NULL,
  marka_kullan BOOLEAN NOT NULL DEFAULT TRUE,
  ayar JSONB NOT NULL DEFAULT '{}'::jsonb,
  dosya BYTEA CHECK (dosya IS NULL OR (octet_length(dosya) > 0 AND octet_length(dosya) <= 10485760)),
  dosya_adi TEXT CHECK (dosya_adi IS NULL OR char_length(dosya_adi) <= 200),
  varsayilan BOOLEAN NOT NULL DEFAULT FALSE,
  olusturan TEXT NOT NULL CHECK (char_length(btrim(olusturan)) >= 1),
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_sablon_kod ON ai_sablon (lower(kod));
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_sablon_varsayilan ON ai_sablon (bicim) WHERE varsayilan;
CREATE INDEX IF NOT EXISTS idx_ai_sablon_bicim ON ai_sablon (bicim, guncelleme DESC);

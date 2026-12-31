-- Görsel rapor çıktıları (AI gorsel_rapor aracı ve otomasyon grafikRapor adımı).
-- Yalnız ekleme yapılır; 90 günü geçen kayıtlar sunucu tarafından günde bir partili temizlenir.
-- Ücret ve şirket içi analiz verisi içerebileceği için salt okunur SQL rolüne (GRANT SELECT) açılmaz.
CREATE TABLE IF NOT EXISTS ai_gorsel_rapor (
  id uuid PRIMARY KEY,
  kullanici_id bigint NOT NULL REFERENCES kullanici(id) ON DELETE CASCADE,
  firma_id bigint REFERENCES firma(id) ON DELETE SET NULL,
  baslik text NOT NULL CHECK (char_length(btrim(baslik)) BETWEEN 1 AND 200),
  tema text NOT NULL CHECK (tema IN ('koyu_neon', 'acik_baski')),
  bicim text NOT NULL CHECK (bicim IN ('png', 'pdf')),
  dosya_adi text NOT NULL CHECK (char_length(btrim(dosya_adi)) BETWEEN 1 AND 200),
  mime text NOT NULL CHECK (mime IN ('image/png', 'application/pdf')),
  boyut integer NOT NULL CHECK (boyut > 0 AND boyut <= 15728640),
  kart_sayisi smallint NOT NULL CHECK (kart_sayisi BETWEEN 1 AND 16),
  spec jsonb NOT NULL CHECK (jsonb_typeof(spec) = 'object' AND pg_column_size(spec) <= 2097152),
  icerik bytea NOT NULL,
  ucret_icerir boolean NOT NULL DEFAULT false,
  olusturma timestamptz NOT NULL DEFAULT now(),
  CHECK (boyut = octet_length(icerik)),
  CHECK ((bicim = 'png' AND mime = 'image/png') OR (bicim = 'pdf' AND mime = 'application/pdf'))
);

CREATE INDEX IF NOT EXISTS idx_ai_gorsel_rapor_kullanici_zaman
  ON ai_gorsel_rapor (kullanici_id, olusturma DESC);

CREATE INDEX IF NOT EXISTS idx_ai_gorsel_rapor_olusturma
  ON ai_gorsel_rapor (olusturma);

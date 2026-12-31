-- Persis AI tarafından üretilen ofis dosyaları ve görsel çıktılar (xlsx, pdf, docx, pptx, csv, json, html, png).
-- Yalnız ekleme yapılır; 90 günü geçen kayıtlar sunucu tarafından partili temizlenir.
-- Ücret ve şirket içi analiz verisi içerebileceği için salt okunur SQL rolüne (DB_DISLANAN) kapalıdır.
CREATE TABLE IF NOT EXISTS ai_cikti (
  id uuid PRIMARY KEY,
  kullanici_id bigint NOT NULL REFERENCES kullanici(id) ON DELETE CASCADE,
  firma_id bigint REFERENCES firma(id) ON DELETE SET NULL,
  baslik text NOT NULL CHECK (char_length(baslik) <= 200 AND char_length(btrim(baslik)) >= 1),
  bicim text NOT NULL CHECK (bicim IN ('xlsx', 'pdf', 'docx', 'pptx', 'csv', 'json', 'html', 'png')),
  dosya_adi text NOT NULL CHECK (char_length(dosya_adi) <= 200 AND char_length(btrim(dosya_adi)) >= 1),
  mime text NOT NULL CHECK (char_length(mime) <= 120 AND char_length(btrim(mime)) >= 3),
  boyut integer NOT NULL CHECK (boyut > 0 AND boyut <= 20971520),
  ozet text NOT NULL DEFAULT '' CHECK (char_length(ozet) <= 500),
  icerik bytea NOT NULL,
  ucret_icerir boolean NOT NULL DEFAULT false,
  olusturma timestamptz NOT NULL DEFAULT now(),
  CHECK (boyut = octet_length(icerik)),
  CHECK (
    (bicim = 'xlsx' AND mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') OR
    (bicim = 'pdf'  AND mime = 'application/pdf') OR
    (bicim = 'docx' AND mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') OR
    (bicim = 'pptx' AND mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation') OR
    (bicim = 'csv'  AND mime = 'text/csv; charset=utf-8') OR
    (bicim = 'json' AND mime = 'application/json; charset=utf-8') OR
    (bicim = 'html' AND mime = 'text/html; charset=utf-8') OR
    (bicim = 'png'  AND mime = 'image/png')
  )
);

CREATE INDEX IF NOT EXISTS idx_ai_cikti_kullanici_zaman
  ON ai_cikti (kullanici_id, olusturma DESC);

CREATE INDEX IF NOT EXISTS idx_ai_cikti_olusturma
  ON ai_cikti (olusturma);

CREATE INDEX IF NOT EXISTS idx_ai_cikti_firma
  ON ai_cikti (firma_id)
  WHERE firma_id IS NOT NULL;

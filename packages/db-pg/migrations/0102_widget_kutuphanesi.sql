-- Kişisel tasarım kütüphanesi. Silinen tasarımın içeriği temizlenir; yalnız kimliği
-- eski bir istemcinin tasarımı yeniden oluşturmasını engellemek için korunur.
CREATE TABLE IF NOT EXISTS kullanici_widget_tasarimi (
  kullanici_id BIGINT NOT NULL REFERENCES kullanici_ana_duzen(kullanici_id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (char_length(id) BETWEEN 1 AND 40),
  w INTEGER,
  h INTEGER,
  tasarim JSONB,
  silindi BOOLEAN NOT NULL DEFAULT false,
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kullanici_id, id),
  CHECK (
    (silindi AND tasarim IS NULL AND w IS NULL AND h IS NULL)
    OR (NOT silindi AND w IS NOT NULL AND h IS NOT NULL AND tasarim IS NOT NULL
      AND w BETWEEN 2 AND 24 AND h BETWEEN 3 AND 40
      AND COALESCE(jsonb_typeof(tasarim) = 'object'
        AND tasarim->'surum' = '1'::jsonb
        AND jsonb_typeof(tasarim->'baslik') = 'string'
        AND char_length(tasarim->>'baslik') BETWEEN 1 AND 80
        AND tasarim->>'renk' IN ('primary','success','info','warning','destructive')
        AND jsonb_typeof(tasarim->'sekmeler') = 'array', false)
      AND octet_length(tasarim::text) <= 65536)
  )
);

-- Mevcut özel kartları kaybetmeden kütüphaneye al. Aktif düzen önce gelir;
-- aynı kimlik birden çok tuvaldeyse en son kaydedilen tasarım seçilir.
WITH kaynak AS (
  SELECT kullanici_id, duzen, guncelleme, 0 AS oncelik FROM kullanici_ana_duzen
  UNION ALL
  SELECT kullanici_id, duzen, guncelleme, 1 FROM kullanici_ana_tuval
), ham AS (
  SELECT k.kullanici_id, COALESCE(NULLIF(o->'ayar'->>'tasarimId', ''), o->>'oid') AS id,
    CASE WHEN o->>'w' ~ '^[0-9]{1,2}$' THEN (o->>'w')::int END AS w,
    CASE WHEN o->>'h' ~ '^[0-9]{1,2}$' THEN (o->>'h')::int END AS h,
    o->'ayar'->'tasarim' AS tasarim, k.oncelik, k.guncelleme
  FROM kaynak k CROSS JOIN LATERAL jsonb_array_elements(k.duzen) o
  WHERE o->>'wid' = 'tasarim'
), uygun AS (
  SELECT * FROM ham WHERE char_length(id) BETWEEN 1 AND 40
    AND w BETWEEN 2 AND 24 AND h BETWEEN 3 AND 40
    AND jsonb_typeof(tasarim) = 'object' AND tasarim->'surum' = '1'::jsonb
    AND jsonb_typeof(tasarim->'baslik') = 'string' AND char_length(tasarim->>'baslik') BETWEEN 1 AND 80
    AND tasarim->>'renk' IN ('primary','success','info','warning','destructive')
    AND jsonb_typeof(tasarim->'sekmeler') = 'array' AND octet_length(tasarim::text) <= 65536
)
INSERT INTO kullanici_widget_tasarimi (kullanici_id, id, w, h, tasarim)
SELECT DISTINCT ON (kullanici_id, id) kullanici_id, id, w, h, tasarim
FROM uygun ORDER BY kullanici_id, id, oncelik, guncelleme DESC, tasarim::text
ON CONFLICT (kullanici_id, id) DO NOTHING;

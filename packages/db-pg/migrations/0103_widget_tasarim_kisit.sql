-- 0102'nin deneme ortamında da uygulanmış özeti korunur; ek biçim/aralık
-- kontrolleri ayrı göçle eklenir. İş kuralı veya trigger eklenmez.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'kullanici_widget_tasarimi'::regclass AND conname = 'ck_widget_tasarim_detay') THEN
    ALTER TABLE kullanici_widget_tasarimi ADD CONSTRAINT ck_widget_tasarim_detay CHECK (
      silindi OR COALESCE(
        tasarim->>'baslik' = btrim(tasarim->>'baslik')
        AND CASE WHEN jsonb_typeof(tasarim->'sekmeler') = 'array'
          THEN jsonb_array_length(tasarim->'sekmeler') BETWEEN 1 AND 8 ELSE false END,
      false)
    );
  END IF;
END $$;

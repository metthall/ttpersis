-- Prim ayının dış kaynakları ve hesap parametreleri o aya ait kalır.
-- Mevcut aylar kullanıcı ilk kez düzenleme/kilitleme yaptığında kopyalanır.
CREATE TABLE IF NOT EXISTS prim_ay_yalitim (
  calisma_id BIGINT PRIMARY KEY REFERENCES prim_calisma(id) ON DELETE CASCADE,
  parametre JSONB NOT NULL CHECK (jsonb_typeof(parametre) = 'object'),
  parametre_donemi TEXT NOT NULL CHECK (parametre_donemi ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  baglam JSONB NOT NULL CHECK (jsonb_typeof(baglam) = 'object' AND COALESCE(baglam->>'bicim' = '1', FALSE)),
  acik_alanlar TEXT[] NOT NULL DEFAULT '{}'
    CHECK (acik_alanlar <@ ARRAY['veriler','parametreler','gonderim']::text[]
      AND array_position(acik_alanlar, NULL) IS NULL AND cardinality(acik_alanlar) <= 3
      AND cardinality(array_positions(acik_alanlar, 'veriler')) <= 1
      AND cardinality(array_positions(acik_alanlar, 'parametreler')) <= 1
      AND cardinality(array_positions(acik_alanlar, 'gonderim')) <= 1
      AND COALESCE(array_ndims(acik_alanlar), 1) = 1),
  surum INTEGER NOT NULL DEFAULT 1 CHECK (surum > 0),
  kaynak_zamani TIMESTAMPTZ NOT NULL DEFAULT now(),
  kilit_zamani TIMESTAMPTZ,
  kilitleyen TEXT,
  CHECK ((cardinality(acik_alanlar) = 0 AND kilit_zamani IS NOT NULL AND kilitleyen IS NOT NULL)
    OR (cardinality(acik_alanlar) > 0 AND kilit_zamani IS NULL AND kilitleyen IS NULL))
);

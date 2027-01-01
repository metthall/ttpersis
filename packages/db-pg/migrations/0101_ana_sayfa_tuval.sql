-- Hazır profillerden bağımsız, kullanıcıya özel adlandırılmış ana ekranlar.
CREATE TABLE IF NOT EXISTS kullanici_ana_tuval (
  kullanici_id BIGINT NOT NULL REFERENCES kullanici_ana_duzen(kullanici_id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (id ~ '^[a-f0-9]{32}$'),
  ad TEXT NOT NULL CHECK (ad = btrim(ad) AND char_length(ad) BETWEEN 1 AND 60),
  duzen JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(duzen) = 'array' AND jsonb_array_length(duzen) <= 60 AND octet_length(duzen::text) <= 131072
  ),
  not_metin TEXT NOT NULL DEFAULT '' CHECK (char_length(not_metin) <= 4000),
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kullanici_id, id),
  UNIQUE (kullanici_id, ad)
);

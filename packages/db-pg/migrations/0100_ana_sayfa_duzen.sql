-- Kullanıcıya özel Ana Sayfa widget düzeni, seçili rol profili ve kişisel yapışkan not.
-- Yalnız ekleme, tekrar çalıştırılabilir. Salt okunur SQL rolüne kapalıdır (DB_DISLANAN).
CREATE TABLE IF NOT EXISTS kullanici_ana_duzen (
  kullanici_id BIGINT PRIMARY KEY REFERENCES kullanici(id) ON DELETE CASCADE,
  profil       TEXT NOT NULL DEFAULT 'yonetici' CHECK (char_length(btrim(profil)) BETWEEN 1 AND 40),
  duzen        JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(duzen) = 'array' AND pg_column_size(duzen) <= 65536),
  not_metin    TEXT NOT NULL DEFAULT '' CHECK (char_length(not_metin) <= 4000),
  guncelleme   TIMESTAMPTZ NOT NULL DEFAULT now()
);

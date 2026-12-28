-- Kurumsal Google Workspace entegrasyonu (yalnız PostgreSQL; SQLite karşılığı yoktur).
-- Tek kurumsal Workspace hesabı sunucu düzeyinde OAuth 2.0 + PKCE ile bağlanır; sırlar/belirteçler AES-256-GCM şifrelidir.

CREATE TABLE IF NOT EXISTS google_baglanti (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  client_id TEXT,
  client_secret_sifreli TEXT,
  izinli_alan_adi TEXT,
  durum TEXT NOT NULL DEFAULT 'BAGLI_DEGIL' CHECK (durum IN ('BAGLI_DEGIL', 'BAGLI', 'SURESI_DOLDU', 'HATA')),
  hesap_eposta TEXT,
  hesap_ad TEXT,
  hesap_sub TEXT,
  kapsamlar TEXT[] NOT NULL DEFAULT '{}',
  access_token_sifreli TEXT,
  refresh_token_sifreli TEXT,
  token_bitis TIMESTAMPTZ,
  etkin_servisler JSONB NOT NULL DEFAULT '{"gmail":true,"drive":true,"takvim":true,"sheets":true}'::jsonb,
  varsayilan_drive_klasor_id TEXT,
  varsayilan_drive_klasor_ad TEXT,
  varsayilan_takvim_id TEXT NOT NULL DEFAULT 'primary',
  varsayilan_takvim_ad TEXT,
  baglayan_kullanici TEXT,
  baglanti_zamani TIMESTAMPTZ,
  son_hata TEXT,
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS google_oauth_durum (
  state_ozeti TEXT PRIMARY KEY,
  code_verifier_sifreli TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  kullanici_id BIGINT NOT NULL REFERENCES kullanici(id) ON DELETE CASCADE,
  kullanici_adi TEXT NOT NULL,
  kapsamlar TEXT[] NOT NULL,
  olusturma TIMESTAMPTZ NOT NULL DEFAULT now(),
  bitis TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_google_oauth_durum_bitis ON google_oauth_durum (bitis);

CREATE TABLE IF NOT EXISTS google_takvim_eslesme (
  id BIGSERIAL PRIMARY KEY,
  yerel_anahtar TEXT NOT NULL,
  takvim_id TEXT NOT NULL,
  google_event_id TEXT NOT NULL,
  son_ozet TEXT NOT NULL,
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (yerel_anahtar, takvim_id)
);

CREATE TABLE IF NOT EXISTS google_islem_gunlugu (
  id BIGSERIAL PRIMARY KEY,
  zaman TIMESTAMPTZ NOT NULL DEFAULT now(),
  kullanici TEXT NOT NULL,
  servis TEXT NOT NULL CHECK (servis IN ('AUTH', 'GMAIL', 'DRIVE', 'TAKVIM', 'SHEETS')),
  islem TEXT NOT NULL,
  ozet TEXT NOT NULL,
  durum TEXT NOT NULL CHECK (durum IN ('BASARILI', 'HATA')),
  hata TEXT,
  dis_id TEXT,
  dis_url TEXT
);

CREATE INDEX IF NOT EXISTS ix_google_islem_gunlugu_zaman ON google_islem_gunlugu (zaman DESC);

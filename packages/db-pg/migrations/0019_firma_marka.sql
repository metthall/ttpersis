-- Firma marka kiti (logo, vurgu rengi, belge altbilgisi). SQLite karşılığı: firma_marka (v16).
-- Logo BYTEA (en çok 1 MB, PNG/JPEG); denetim izine içerik değil yalnız tür ve boyut yazılır.
CREATE TABLE firma_marka (
  firma_id   BIGINT PRIMARY KEY REFERENCES firma(id) ON DELETE CASCADE,
  renk       TEXT CHECK (renk IS NULL OR renk ~ '^#[0-9A-Fa-f]{6}$'),
  alt_bilgi  TEXT,
  logo       BYTEA,
  logo_turu  TEXT CHECK (logo_turu IS NULL OR logo_turu IN ('png','jpeg')),
  guncelleme TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kişi bazında bordro kilidi: kişinin o ay puantaj/hücre değişikliği kapatılır. Ay kilidinden bağımsızdır ve hesabı dondurmaz.
CREATE TABLE bordro_kisi_kilidi (
  personel_id BIGINT NOT NULL REFERENCES personel(id) ON DELETE CASCADE,
  yil         INTEGER NOT NULL,
  ay          INTEGER NOT NULL CHECK (ay BETWEEN 1 AND 12),
  kullanici   TEXT NOT NULL,
  zaman       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (personel_id, yil, ay)
);

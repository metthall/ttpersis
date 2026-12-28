-- 0027: aylık puantaj dosyasının günlük mağazadan ayrı "kadro lokasyonu" kaydı (yalnız ekleyen).
-- SQLite karşılığı: pdks_ay_kadro (v45 + v46 gecmis_son_id). Geri alma (aktarım silme) ve ay görünümündeki kadro adı buna bakar.
CREATE TABLE pdks_ay_kadro (
  aktarim_id       BIGINT NOT NULL REFERENCES pdks_aktarim(id) ON DELETE CASCADE,
  kisi_id          BIGINT NOT NULL REFERENCES pdks_kisi(id) ON DELETE CASCADE,
  tarih            DATE NOT NULL,
  lokasyon_id      BIGINT REFERENCES lokasyon(id) ON DELETE SET NULL,
  lokasyon         TEXT NOT NULL,
  eski_lokasyon_id BIGINT REFERENCES lokasyon(id) ON DELETE SET NULL,
  gecmis_id        BIGINT REFERENCES personel_gecmis(id) ON DELETE SET NULL,
  gecmis_son_id    BIGINT,
  PRIMARY KEY (aktarim_id, kisi_id)
);
CREATE INDEX ix_pdks_ay_kadro_kisi ON pdks_ay_kadro (kisi_id, tarih DESC, aktarim_id DESC);

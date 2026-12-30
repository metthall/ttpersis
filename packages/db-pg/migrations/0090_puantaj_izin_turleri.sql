-- Puantajdan izin önerisi artık rapor, ücretsiz izin, devamsızlık, babalık ve cenaze günlerini de kapsar (0044'ün genişletilmesi).
ALTER TABLE puantaj_izin_ret DROP CONSTRAINT puantaj_izin_ret_tur_check;
ALTER TABLE puantaj_izin_ret ADD CONSTRAINT puantaj_izin_ret_tur_check CHECK (tur IN ('YILLIK', 'ALACAK', 'RAPOR', 'ÜCRETSİZ', 'DEVAMSIZLIK', 'MAZERET'));
DROP INDEX ix_pdks_basim_izin;
CREATE INDEX ix_pdks_basim_izin ON pdks_basim (kisi_id, tarih) WHERE kod IN ('Yİ', 'Aİ', 'R', 'Üİ', 'DZ', 'Dİ', 'Cİ');

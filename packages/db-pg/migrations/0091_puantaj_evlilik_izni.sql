-- Evlilik izni (Eİ) puantajdan izin önerisine eklendi; sorgu bu kodu da aradığı için kısmi indeks genişletilir.
DROP INDEX ix_pdks_basim_izin;
CREATE INDEX ix_pdks_basim_izin ON pdks_basim (kisi_id, tarih) WHERE kod IN ('Yİ', 'Aİ', 'R', 'Üİ', 'DZ', 'Dİ', 'Cİ', 'Eİ');

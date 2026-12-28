-- Veri kaynağı klasörü tam yol ya da ağ paylaşımı olabilir: uzunluk sınırı genişler.
ALTER TABLE veri_kaynagi DROP CONSTRAINT IF EXISTS veri_kaynagi_klasor_check;
ALTER TABLE veri_kaynagi ADD CONSTRAINT veri_kaynagi_klasor_check CHECK (length(btrim(klasor)) BETWEEN 1 AND 400);

-- SGK raporundan İzin & Avans'a aktarılan kayıt: aynı rapor ikinci kez aktarılmasın (izin silinirse bağ düşer, yeniden aktarılabilir).
ALTER TABLE sgk_rapor ADD COLUMN izin_id BIGINT REFERENCES personel_izni(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX ux_sgk_rapor_izin ON sgk_rapor (izin_id) WHERE izin_id IS NOT NULL;

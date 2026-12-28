-- 0025: Multinet kartı KİŞİYE (kisi_id) + firmaya bağlanır; aynı kişinin aynı firmadaki bütün istihdam kayıtları (yeniden giriş, nakil) aynı kartı kullanır.
-- kisi_id'si olmayan eski personel kaydında kart personel_id ile tutulmaya devam eder. 0024 değiştirilmedi.
ALTER TABLE multinet_kart ADD COLUMN kisi_id BIGINT REFERENCES kisi(id);
UPDATE multinet_kart m SET kisi_id = p.kisi_id FROM personel p WHERE p.id = m.personel_id AND p.kisi_id IS NOT NULL;
DROP INDEX ux_multinet_kart_kisi;
CREATE UNIQUE INDEX ux_multinet_kart_kisi_f ON multinet_kart (firma_id, kisi_id) WHERE bitis IS NULL AND kisi_id IS NOT NULL;
CREATE UNIQUE INDEX ux_multinet_kart_personel ON multinet_kart (personel_id) WHERE bitis IS NULL AND kisi_id IS NULL;
CREATE INDEX ix_multinet_kart_kisi ON multinet_kart (kisi_id);

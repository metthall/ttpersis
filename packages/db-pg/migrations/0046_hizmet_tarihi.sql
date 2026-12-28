-- Personel hizmet tarihi: yıllık izin hesabı hizmet tarihinden, tazminat kıdem başlangıcından yapılır.
-- İlk değer mevcut kayıtlar için bir kez kıdem başlangıcından (yoksa işe girişten) kopyalanır; sonradan elle değiştirilebilir.
ALTER TABLE personel ADD COLUMN hizmet_tarihi DATE;
UPDATE personel SET hizmet_tarihi = COALESCE(kidem_baslangic, ise_giris);

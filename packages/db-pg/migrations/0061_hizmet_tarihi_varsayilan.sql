-- Hizmet tarihi boş kalmasın: yeni personel kartı yazılırken boşsa kıdem başlangıcı (yoksa işe giriş) kopyalanır.
-- Dolu bir hizmet tarihine hiç dokunulmaz (elle girilen tarihler korunur); güncellemede de otomatik değişmez.
CREATE OR REPLACE FUNCTION personel_hizmet_tarihi_varsayilan() RETURNS trigger AS $$
BEGIN
  IF NEW.hizmet_tarihi IS NULL THEN
    NEW.hizmet_tarihi := COALESCE(NEW.kidem_baslangic, NEW.ise_giris);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_personel_hizmet_tarihi
  BEFORE INSERT ON personel
  FOR EACH ROW EXECUTE FUNCTION personel_hizmet_tarihi_varsayilan();

-- Bugün boş olanlar için tek seferlik doldurma (0046'dan sonra açılan kartlar).
UPDATE personel SET hizmet_tarihi = COALESCE(kidem_baslangic, ise_giris) WHERE hizmet_tarihi IS NULL;

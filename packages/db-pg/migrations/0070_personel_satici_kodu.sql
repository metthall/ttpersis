-- 0070: Personel kartına satış / prim eşleştirmesi için satıcı kodu eklendi.
-- İlk değer mevcut sicil_no değerinden kopyalanır; farklı olanlar Personel Kartı veya Excel Kayıtlı Liste ile güncellenir.

ALTER TABLE personel ADD COLUMN IF NOT EXISTS satici_kodu TEXT;

UPDATE personel
   SET satici_kodu = sicil_no
 WHERE satici_kodu IS NULL
   AND sicil_no IS NOT NULL
   AND trim(sicil_no) <> '';

CREATE INDEX IF NOT EXISTS ix_personel_satici_kodu
  ON personel (satici_kodu)
  WHERE satici_kodu IS NOT NULL;

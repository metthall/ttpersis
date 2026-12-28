-- Yıllık iznin parasının ödenmesi ("ÖDEME") ve işbaşı tarihi. ÖDEME kaydında izin tarihi yoktur (bordro ayını, prim gününü ve
-- izin listelerini etkilemez), yalnız ödeme ayı ve gün vardır; yıllık izin bakiyesinden düşer. Var olan kayıtların hepsi İZİN'dir.
ALTER TABLE personel_izni ADD COLUMN kullanim TEXT NOT NULL DEFAULT 'İZİN' CHECK (kullanim IN ('İZİN', 'ÖDEME'));
ALTER TABLE personel_izni ADD COLUMN isbasi DATE;
ALTER TABLE personel_izni ADD COLUMN odeme_donemi TEXT CHECK (odeme_donemi ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE personel_izni ALTER COLUMN baslangic DROP NOT NULL;
ALTER TABLE personel_izni ALTER COLUMN bitis DROP NOT NULL;
ALTER TABLE personel_izni ADD CONSTRAINT ck_personel_izni_kullanim CHECK (
  (kullanim = 'İZİN' AND baslangic IS NOT NULL AND bitis IS NOT NULL AND odeme_donemi IS NULL AND (isbasi IS NULL OR isbasi >= bitis))
  OR (kullanim = 'ÖDEME' AND tur = 'YILLIK' AND baslangic IS NULL AND bitis IS NULL AND isbasi IS NULL AND odeme_donemi IS NOT NULL AND gun > 0)
);

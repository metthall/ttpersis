-- Prim modülü: franchise mağaza ayrımı (ör. Erzincan Cadde)
ALTER TABLE prim_magaza ADD COLUMN IF NOT EXISTS franchise BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE prim_magaza SET franchise = TRUE WHERE upper(ad) LIKE '%ERZINCAN%' OR upper(ad) LIKE '%ERZİNCAN%';

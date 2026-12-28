-- Kişisel kota elle: prim_degisiklik 'kot' + magaza_id (kuruş). Dosyadaki kota prim_kota'da kalır, yeniden aktarım elle değeri silmez.
ALTER TABLE prim_degisiklik DROP CONSTRAINT prim_degisiklik_hucre_check;
ALTER TABLE prim_degisiklik DROP CONSTRAINT prim_degisiklik_check;
ALTER TABLE prim_degisiklik ADD CONSTRAINT prim_degisiklik_hucre_check CHECK (hucre IN ('sat', 'mud', 'bol', 'kas', 'bel', 'onl', 'kam', 'ek', 'say', 'yuz', 'myz', 'kot'));
ALTER TABLE prim_degisiklik ADD CONSTRAINT prim_degisiklik_check CHECK (CASE WHEN hucre IN ('yuz', 'myz', 'kot') THEN magaza_id > 0 WHEN hucre = 'mud' THEN magaza_id >= 0 ELSE magaza_id = 0 END);

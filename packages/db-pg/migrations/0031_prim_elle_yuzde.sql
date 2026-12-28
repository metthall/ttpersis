-- Mağaza yüzdesi elle: mağazanın tamamı için prim_magaza.elle_yuzde (sebepli), tek kişi için prim_degisiklik 'myz'. Oran metni: 1 = %100. Bölge hesabını etkilemez.
ALTER TABLE prim_magaza ADD COLUMN elle_yuzde TEXT CHECK (elle_yuzde ~ '^[0-9]+(\.[0-9]+)?$');
ALTER TABLE prim_magaza ADD COLUMN elle_yuzde_sebep TEXT NOT NULL DEFAULT '';
ALTER TABLE prim_magaza ADD COLUMN elle_yuzde_kaydeden TEXT NOT NULL DEFAULT '';
ALTER TABLE prim_magaza ADD CONSTRAINT prim_magaza_elle_yuzde_sebep CHECK (elle_yuzde IS NULL OR elle_yuzde_sebep <> '');
-- Müdür çarpanı iki mağazada görevi olan kişide mağaza bazında verilir ('mud' + magaza_id).
ALTER TABLE prim_degisiklik DROP CONSTRAINT prim_degisiklik_hucre_check;
ALTER TABLE prim_degisiklik DROP CONSTRAINT prim_degisiklik_check;
ALTER TABLE prim_degisiklik ADD CONSTRAINT prim_degisiklik_hucre_check CHECK (hucre IN ('sat', 'mud', 'bol', 'kas', 'bel', 'onl', 'kam', 'ek', 'say', 'yuz', 'myz'));
ALTER TABLE prim_degisiklik ADD CONSTRAINT prim_degisiklik_check CHECK (CASE WHEN hucre IN ('yuz', 'myz') THEN magaza_id > 0 WHEN hucre = 'mud' THEN magaza_id >= 0 ELSE magaza_id = 0 END);

-- Puantajdaki Yİ / Aİ günlerinden izin kaydı: ALACAK türü, kaydın kaynağı, "yok say" kararları ve form numarası.
-- ALACAK ücretlidir: prim gününü ve yıllık izin bakiyesini etkilemez (alacak izin bakiyesi ayrı modülde tutulacak).
ALTER TABLE personel_izni DROP CONSTRAINT personel_izni_tur_check;
ALTER TABLE personel_izni ADD CONSTRAINT personel_izni_tur_check CHECK (tur IN ('YILLIK', 'ALACAK', 'MAZERET', 'RAPOR', 'ÜCRETSİZ', 'DEVAMSIZLIK'));
ALTER TABLE personel_izni ADD COLUMN puantajdan BOOLEAN NOT NULL DEFAULT false;

-- Onaylanan öneri personel_izni kaydı olur; burada yalnız yok sayılanlar durur (dönem değişirse yeniden sorulur).
CREATE TABLE puantaj_izin_ret (
  kisi_id   BIGINT NOT NULL REFERENCES pdks_kisi(id) ON DELETE CASCADE,
  tur       TEXT NOT NULL CHECK (tur IN ('YILLIK', 'ALACAK')),
  baslangic DATE NOT NULL,
  bitis     DATE NOT NULL CHECK (bitis >= baslangic),
  kullanici TEXT NOT NULL,
  zaman     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kisi_id, tur, baslangic, bitis)
);
CREATE INDEX ix_pdks_basim_izin ON pdks_basim (kisi_id, tarih) WHERE kod IN ('Yİ', 'Aİ');

-- GEÇİCİ form numarası (form/belge numaralandırma sistemi gelince baştan verilecek): FRM-YI-<sicil>-<sıra>, alacak izinde FRM-AI-….
-- Türkçe harf yok. Sıra tek sayaçtan artar; sayaç ayrı tabloda olduğundan silinen numara yeniden verilmez, geri alınan işlem boşluk bırakmaz.
CREATE TABLE form_sayaci (
  ad  TEXT PRIMARY KEY,
  son BIGINT NOT NULL CHECK (son >= 0)
);
INSERT INTO form_sayaci (ad, son) VALUES ('IZIN', 0);
ALTER TABLE personel_izni ADD COLUMN form_sira BIGINT;
ALTER TABLE personel_izni ADD COLUMN form_no TEXT;

CREATE FUNCTION f_izin_form_no(p_personel BIGINT, p_tur TEXT, p_sira BIGINT) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT 'FRM-' || CASE p_tur WHEN 'YILLIK' THEN 'YI' ELSE 'AI' END || '-'
    || coalesce(nullif(regexp_replace(upper(translate(p.sicil_no, 'çğıiöşüÇĞİÖŞÜ', 'CGIIOSUCGIOSU') COLLATE "C"), '[^A-Z0-9]', '', 'g'), ''), '0')
    || '-' || CASE WHEN p_sira < 100000 THEN lpad(p_sira::text, 5, '0') ELSE p_sira::text END
    FROM personel p WHERE p.id = p_personel
$$;

-- Hangi yoldan eklenirse eklensin (ekran, Excel, puantaj) numara burada verilir; tür değişirse ön ek değişir, sıra kalır.
CREATE FUNCTION tf_izin_form_no() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.form_sira := NULL;
  ELSE
    NEW.form_sira := OLD.form_sira;
    NEW.form_no := OLD.form_no;
    IF NEW.tur = OLD.tur AND OLD.form_no IS NOT NULL THEN RETURN NEW; END IF;
  END IF;
  IF NEW.tur NOT IN ('YILLIK', 'ALACAK') THEN
    NEW.form_no := NULL;
    RETURN NEW;
  END IF;
  IF NEW.form_sira IS NULL THEN
    UPDATE form_sayaci SET son = son + 1 WHERE ad = 'IZIN' RETURNING son INTO NEW.form_sira;
  END IF;
  NEW.form_no := f_izin_form_no(NEW.personel_id, NEW.tur, NEW.form_sira);
  RETURN NEW;
END $$;

-- Var olan kayıtlar izin tarihine göre sıralanır
WITH s AS (
  SELECT id, row_number() OVER (ORDER BY coalesce(baslangic, (odeme_donemi || '-01')::date), id) AS no FROM personel_izni WHERE tur IN ('YILLIK', 'ALACAK')
)
UPDATE personel_izni i SET form_sira = s.no, form_no = f_izin_form_no(i.personel_id, i.tur, s.no) FROM s WHERE s.id = i.id;
UPDATE form_sayaci SET son = (SELECT coalesce(max(form_sira), 0) FROM personel_izni) WHERE ad = 'IZIN';
CREATE UNIQUE INDEX ux_personel_izni_form_no ON personel_izni (form_no);
CREATE TRIGGER tr_izin_form_no BEFORE INSERT OR UPDATE ON personel_izni FOR EACH ROW EXECUTE FUNCTION tf_izin_form_no();

-- 0067: Operasyon tipi lokasyon grupları ve prim çalışması kapsam grubu.
INSERT INTO lokasyon_tipi (kod, ad, gruplamali, coklu_uyelik, sistem, aciklama, sira)
VALUES ('OPERASYON', 'Operasyon Tipi', 1, 0, 0, 'Mağaza, Merkez, Lojistik ve Diğer operasyon grupları (Prim kapsamı dahil)', 15)
ON CONFLICT (kod) DO NOTHING;

INSERT INTO lokasyon_grup (tip_id, kod, ad, aciklama)
SELECT t.id, v.kod, v.ad, v.aciklama
FROM lokasyon_tipi t
CROSS JOIN (VALUES
  ('MAGAZA_OP',   'Mağaza Operasyonu',   'Mağaza satış ve operasyon lokasyonları'),
  ('MERKEZ_OP',   'Merkez Operasyonu',   'Genel müdürlük / merkez ofis lokasyonları'),
  ('LOJISTIK_OP', 'Lojistik Operasyonu', 'Merkez depo ve lojistik lokasyonları'),
  ('DIGER_OP',    'Diğer Operasyon',     'Diğer operasyon lokasyonları')
) AS v(kod, ad, aciklama)
WHERE t.kod = 'OPERASYON'
ON CONFLICT (tip_id, kod) DO NOTHING;

ALTER TABLE prim_calisma
  ADD COLUMN IF NOT EXISTS lokasyon_grup_id BIGINT REFERENCES lokasyon_grup(id) ON DELETE SET NULL;

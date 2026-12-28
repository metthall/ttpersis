-- 0062: Satış aylık özet tabloları. Milyonlarca satırlık günlük/ürün dökümünü her okumada baştan taramamak için, her satış dosyası yazılırken (gecmiseYaz) özeti de aynı işlemde yazılır.
-- Özet satırları dosyaya (dosya_id) bağlıdır: dosya silinince, yeniden yüklenince ya da yerine yenisi onaylanınca ayrıca bir şey yapmak gerekmez, çift sayım olmaz.
-- Ayrıntı tabloları (satis_gunluk, satis_gunluk_urun) değişmez; gün gün ve ürün ürün sorgular onlardan okur. Özet yalnız aylık toplam isteyen raporlar içindir.
CREATE TABLE IF NOT EXISTS satis_ay_kisi (
  dosya_id    BIGINT NOT NULL REFERENCES satis_dosya(id) ON DELETE CASCADE,
  kisi        TEXT NOT NULL,
  sicil       TEXT NOT NULL,
  ad          TEXT NOT NULL,
  magaza_id   BIGINT NOT NULL REFERENCES satis_magaza(id),   -- yazıldığı andaki kayıt; birleştirilmiş mağaza okuma anında asıl kayda sayılır
  urun_adedi  BIGINT NOT NULL,
  belge_adedi BIGINT NOT NULL,
  satis_kurus BIGINT NOT NULL,
  iade_kurus  BIGINT NOT NULL,
  net_kurus   BIGINT NOT NULL,
  PRIMARY KEY (dosya_id, kisi, magaza_id)
);
CREATE TABLE IF NOT EXISTS satis_ay_urun_grubu (
  dosya_id    BIGINT NOT NULL REFERENCES satis_dosya(id) ON DELETE CASCADE,
  grup        TEXT NOT NULL,
  cinsiyet    TEXT NOT NULL,
  adet        BIGINT NOT NULL,
  satis_kurus BIGINT NOT NULL,
  iade_kurus  BIGINT NOT NULL,
  net_kurus   BIGINT NOT NULL,
  PRIMARY KEY (dosya_id, grup, cinsiyet)
);

-- Geçmiş yüklemesinde bir ay birden çok Excel kitabına bölünmüş olabilir: parçalar aynı bekleyen aya eklenir. Aynı kitap ikinci kez eklenirse (içerik özeti aynı) sayılmaz.
CREATE TABLE IF NOT EXISTS satis_dosya_parca (
  dosya_id  BIGINT NOT NULL REFERENCES satis_dosya(id) ON DELETE CASCADE,
  izi       TEXT NOT NULL,                                   -- kitabın SHA-256 özeti
  dosya_adi TEXT NOT NULL,
  satir     INTEGER NOT NULL,
  zaman     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (dosya_id, izi)
);

-- Var olan satış dosyaları için özet (bu göçten sonra yazılanlarınkini uygulama yazar)
INSERT INTO satis_ay_kisi (dosya_id, kisi, sicil, ad, magaza_id, urun_adedi, belge_adedi, satis_kurus, iade_kurus, net_kurus)
SELECT dosya_id, kisi, MAX(sicil), MAX(ad), magaza_id, SUM(urun_adedi), SUM(belge_adedi), SUM(satis_kurus), SUM(iade_kurus), SUM(net_kurus)
  FROM satis_gunluk GROUP BY dosya_id, kisi, magaza_id
ON CONFLICT DO NOTHING;
INSERT INTO satis_ay_urun_grubu (dosya_id, grup, cinsiyet, adet, satis_kurus, iade_kurus, net_kurus)
SELECT x.dosya_id, u.grup, u.cinsiyet, SUM(x.adet), SUM(x.satis_kurus), SUM(x.iade_kurus), SUM(x.net_kurus)
  FROM satis_gunluk_urun x JOIN satis_urun u ON u.id = x.urun_id GROUP BY x.dosya_id, u.grup, u.cinsiyet
ON CONFLICT DO NOTHING;

-- Kişi × ay × mağaza performansı artık özetten okunur (sütunlar ve değerler 0033'teki görünümle aynı)
CREATE OR REPLACE VIEW v_satis_performans AS
WITH s AS (
  SELECT d.yil, d.ay, o.kisi, MAX(o.sicil) AS sicil, MAX(o.ad) AS ad, m.id AS magaza_id, MAX(m.ad) AS magaza, SUM(o.urun_adedi)::bigint AS urun_adedi, SUM(o.belge_adedi)::bigint AS belge_adedi,
         SUM(o.satis_kurus) / 100.0 AS satis_tl, SUM(o.iade_kurus) / 100.0 AS iade_tl, SUM(o.net_kurus) / 100.0 AS net_tl
    FROM satis_ay_kisi o JOIN satis_dosya d ON d.id = o.dosya_id AND d.durum = 'ONAYLI' JOIN satis_magaza k ON k.id = o.magaza_id JOIN satis_magaza m ON m.id = COALESCE(k.birlesen_id, k.id)
   GROUP BY d.yil, d.ay, o.kisi, m.id
)
SELECT yil, ay, kisi, COALESCE(s.sicil, q.sicil) AS sicil, COALESCE(s.ad, q.ad) AS ad, COALESCE(q.gorev, '') AS gorev, magaza_id, COALESCE(s.magaza, q.magaza) AS magaza,
       COALESCE(s.urun_adedi, 0) AS urun_adedi, COALESCE(s.belge_adedi, 0) AS belge_adedi, COALESCE(s.satis_tl, 0) AS satis_tl, COALESCE(s.iade_tl, 0) AS iade_tl, COALESCE(s.net_tl, 0) AS net_tl,
       COALESCE(q.kota_tl, 0) AS kota_tl, CASE WHEN q.kota_tl > 0 THEN ROUND(COALESCE(s.net_tl, 0) / q.kota_tl, 4) END AS basari
  FROM s FULL JOIN v_kisisel_kota q USING (yil, ay, kisi, magaza_id);

-- Database ekranının salt okunur rolü kuruluysa yeni tabloları da görsün (0033 ile aynı kural)
DO $$
DECLARE r RECORD; t TEXT;
BEGIN
  FOR r IN SELECT DISTINCT g.rolname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) x JOIN pg_roles g ON g.oid = x.grantee
            WHERE n.nspname = current_schema() AND c.relname = 'v_bordro' AND x.privilege_type = 'SELECT' AND x.grantee <> c.relowner LOOP
    FOREACH t IN ARRAY ARRAY['satis_ay_kisi', 'satis_ay_urun_grubu', 'satis_dosya_parca'] LOOP
      EXECUTE format('GRANT SELECT ON %I TO %I', t, r.rolname);
    END LOOP;
  END LOOP;
END $$;

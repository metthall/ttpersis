-- Satış dökümünden mağazanın belge ortalaması girdisi: satılan ürün ÷ satış belgesi (çorap, poşet, sarf ve iadeler hariç). Belge numarası saklanmaz, yalnız sayısı tutulur.
CREATE TABLE satis_magaza_belge (
  dosya_id     BIGINT NOT NULL REFERENCES satis_dosya(id) ON DELETE CASCADE,
  magaza_id    BIGINT NOT NULL REFERENCES satis_magaza(id),
  fatura_adedi INTEGER NOT NULL CHECK (fatura_adedi >= 0),
  urun_adedi   INTEGER NOT NULL CHECK (urun_adedi >= 0),
  PRIMARY KEY (dosya_id, magaza_id)
);

-- Database ekranının salt okunur rolü kuruluysa yeni tabloyu da görsün (0033 ile aynı kural)
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT DISTINCT g.rolname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) x JOIN pg_roles g ON g.oid = x.grantee
            WHERE n.nspname = current_schema() AND c.relname = 'v_bordro' AND x.privilege_type = 'SELECT' AND x.grantee <> c.relowner LOOP
    EXECUTE format('GRANT SELECT ON satis_magaza_belge TO %I', r.rolname);
  END LOOP;
END $$;

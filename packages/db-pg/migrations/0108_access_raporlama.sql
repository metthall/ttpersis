-- Access yalnız bu görünümleri okur. Hesap/JSON/özel nitelikli veri açılmaz.
-- Oturum hesabı esas alınır; SET ROLE ile firma kapsamı değiştirilemez.
CREATE TABLE IF NOT EXISTS access_rapor_yetki (
  rol TEXT NOT NULL CHECK (rol ~ '^tt_access_[a-z0-9_]{1,30}$'),
  firma_id BIGINT NOT NULL REFERENCES firma(id),
  ucret BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (rol, firma_id)
);

CREATE OR REPLACE VIEW v_access_personel WITH (security_barrier = true) AS
SELECT p.id AS personel_id, p.firma_id, f.kod AS firma_kodu, f.unvan AS firma_unvani,
       p.sube_id, s.kod AS isyeri_kodu, s.ad AS isyeri_adi,
       p.lokasyon_id, l.kod AS lokasyon_kodu, l.ad AS lokasyon_adi,
       p.sicil_no, p.ad, p.soyad, p.departman, p.gorev,
       p.ise_giris, p.isten_cikis
FROM personel p
JOIN firma f ON f.id = p.firma_id
JOIN sube s ON s.id = p.sube_id AND s.firma_id = p.firma_id
LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
JOIN access_rapor_yetki y ON y.firma_id = p.firma_id AND y.rol = session_user::text;

CREATE OR REPLACE VIEW v_access_bordro_satirlari WITH (security_barrier = true) AS
SELECT b.id AS bordro_satiri_id, d.id AS donem_id,
       s.firma_id, f.kod AS firma_kodu, f.unvan AS firma_unvani,
       d.sube_id, s.kod AS isyeri_kodu, s.ad AS isyeri_adi,
       d.yil, d.ay, d.puantaj_no, d.durum AS donem_durumu,
       b.personel_id, b.istihdam_id,
       p.sicil_no AS guncel_sicil_no, p.ad AS guncel_ad, p.soyad AS guncel_soyad,
       b.brut_toplam_kurus, b.net_odenecek_kurus, b.gv_matrahi_kurus,
       b.hesap_zamani
FROM bordro_satiri b
JOIN bordro_donemi d ON d.id = b.donem_id
JOIN sube s ON s.id = d.sube_id
JOIN firma f ON f.id = s.firma_id
JOIN personel p ON p.id = b.personel_id AND p.firma_id = s.firma_id
JOIN access_rapor_yetki y ON y.firma_id = s.firma_id AND y.rol = session_user::text AND y.ucret;

-- Aynı kişi iki istihdam satırıyla gelebilir: kişi ve satır sayıları ayrıdır.
-- Lokasyon/görev geçmişi mevcut karttan türetilmez; dönem SGK işyeri kullanılır.
CREATE OR REPLACE VIEW v_access_bordro_aylik WITH (security_barrier = true) AS
SELECT donem_id, firma_id, firma_kodu, firma_unvani, sube_id, isyeri_kodu, isyeri_adi,
       yil, ay, puantaj_no, donem_durumu,
       count(*) AS satir_sayisi, count(DISTINCT personel_id) AS personel_sayisi,
       sum(brut_toplam_kurus)::numeric(28,0) AS brut_toplam_kurus,
       sum(net_odenecek_kurus)::numeric(28,0) AS net_odenecek_kurus,
       sum(gv_matrahi_kurus)::numeric(28,0) AS gv_matrahi_kurus
FROM v_access_bordro_satirlari
GROUP BY donem_id, firma_id, firma_kodu, firma_unvani, sube_id, isyeri_kodu, isyeri_adi,
         yil, ay, puantaj_no, donem_durumu;

REVOKE ALL ON access_rapor_yetki, v_access_personel, v_access_bordro_satirlari, v_access_bordro_aylik FROM PUBLIC;

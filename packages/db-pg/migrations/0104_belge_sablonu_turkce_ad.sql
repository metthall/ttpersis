-- Belge Okuyucu: Türkçe I/ı ve İ/i eşitliği locale=C kurulumlarında da korunur.
-- 0088'deki indeks değiştirilmez. Yeni indeks, kayıtları/adları değiştirmeden eklenir.
-- Eski veride bu kurala göre yinelenen ad varsa silmek veya bir şablonu kendiliğinden
-- seçmek yerine göç durur; adlar kullanıcı kararıyla ayrıştırılmalıdır.
CREATE UNIQUE INDEX IF NOT EXISTS ux_belge_okuma_sablonu_ad_tr
  ON belge_okuma_sablonu
  (lower(translate(normalize(btrim(ad), NFC), 'ÇĞIİÖŞÜ', 'çğıiöşü') COLLATE "C"));

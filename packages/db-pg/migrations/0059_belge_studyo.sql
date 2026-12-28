-- Belge Stüdyosu: görsel editörde hazırlanan şablonun kaynağı (TipTap JSON). Boş = Word'de hazırlanıp yüklenmiş şablon.
-- Stüdyoda kaydedilince Word dosyası (`icerik`) bu kaynaktan yeniden üretilir; Word dosyası değiştirilirse kaynak silinir.
ALTER TABLE belge_sablonu ADD COLUMN studyo_kaynak JSONB;

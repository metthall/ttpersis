-- 0022: Maaş Çalışmaları çalışma alanları (masaüstünde yerel dosya `maas-calisma-alanlari.json`; sunucuda kullanıcıya ait tek belge).
-- Varsayılan yalnız sahibi görür; içerik maaş listesinden alınmış anlık verileri içerebilir (TC/IBAN alınmaz). Paylaşım AÇIK (ekranda henüz yok).
CREATE TABLE maas_calisma (
  kullanici_id BIGINT PRIMARY KEY REFERENCES kullanici(id) ON DELETE CASCADE,
  icerik       TEXT NOT NULL,
  boyut        INTEGER NOT NULL,
  guncelleme   TIMESTAMPTZ NOT NULL DEFAULT now()
);

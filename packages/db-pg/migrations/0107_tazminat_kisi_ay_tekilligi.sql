-- Uygulanmış 0106 korunur; kişi/ay tekilliği ayrı göçle eklenir.
-- Çift kayıt varsa veri silinmez; göç hata vererek durur.
CREATE UNIQUE INDEX IF NOT EXISTS tazminat_bordrosu_kisi_ay ON tazminat_bordrosu
  (personel_id,(date_trunc('month',cikis_tarihi::timestamp)));

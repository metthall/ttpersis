-- İhbar tazminatı Tazminat Bordrosu'na aittir; ücret bordrosuna yalnız bu alan doğruysa (istisna) yazılır. İzin ücreti her zaman ücret bordrosundadır.
-- Eski kayıtların ihbarı ücret bordrosundaydı; varsayılan TRUE onların davranışını değiştirmez. Yeni kayıtta değeri uygulama FALSE yazar.
ALTER TABLE cikis_kaydi ADD COLUMN IF NOT EXISTS ihbar_bordroya_yaz BOOLEAN NOT NULL DEFAULT TRUE;

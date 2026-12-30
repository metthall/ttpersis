-- İşten çıkışta ihbar ve kullanılmayan izin ücreti çıkış ayı bordrosuna yalnız bu alan doğruysa eklenir.
-- Eski kayıtlar bordroya yazılıyordu; varsayılan TRUE onların davranışını değiştirmez.
ALTER TABLE cikis_kaydi ADD COLUMN IF NOT EXISTS bordroya_yaz BOOLEAN NOT NULL DEFAULT TRUE;

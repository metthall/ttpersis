-- Sayım kesintisi her ay ayrıca seçilir: yeni ay "seçilmedi" (NULL) gelir; borçlu kişi varken seçilmeden bordroya gönderilmez. Var olan ayların seçimi korunur.
ALTER TABLE prim_calisma ALTER COLUMN sayim_kesintisi DROP NOT NULL;
ALTER TABLE prim_calisma ALTER COLUMN sayim_kesintisi DROP DEFAULT;

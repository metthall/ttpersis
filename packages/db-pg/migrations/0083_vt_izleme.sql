-- Yönetim sayfası > Veritabanı (apps/server/src/vt-izleme.ts). Yalnız sayı ve parametresiz sorgu metni tutulur; kişisel veri yoktur.
-- vt_boyut: günde bir, tablo başına boyut. tarama: baştan sona okumalarda PostgreSQL'in başından beri okuduğu satır (günler arası farkı anlamlıdır). 400 gün saklanır.
CREATE TABLE vt_boyut (
  gun    DATE NOT NULL,
  tablo  TEXT NOT NULL,
  satir  BIGINT NOT NULL CHECK (satir >= 0),   -- PostgreSQL'in tahmini
  boyut  BIGINT NOT NULL CHECK (boyut >= 0),   -- bayt; indeksler ve dosya içerikleri dahil
  tarama BIGINT NOT NULL DEFAULT 0 CHECK (tarama >= 0),
  PRIMARY KEY (gun, tablo)
);

-- vt_yavas_sorgu: programın yarım saniyeyi aşan sorguları, gün başına toplanmış. Metindeki sabitler ve tırnaklı adlar silinmiştir. 30 gün saklanır.
CREATE TABLE vt_yavas_sorgu (
  gun        DATE NOT NULL,
  ozet       TEXT NOT NULL,
  sorgu      TEXT NOT NULL,
  adet       INTEGER NOT NULL CHECK (adet > 0),
  toplam_ms  DOUBLE PRECISION NOT NULL CHECK (toplam_ms >= 0),
  en_uzun_ms DOUBLE PRECISION NOT NULL CHECK (en_uzun_ms >= 0),
  PRIMARY KEY (gun, ozet)
);

-- vt_denetim: veri bütünlüğü denetiminin sonuçları (rpc/sistem.ts kuralları + satış özeti). Örnekler yalnız kayıt numarasıdır. 90 gün saklanır.
CREATE TABLE vt_denetim (
  zaman    TIMESTAMPTZ PRIMARY KEY DEFAULT now(),
  baslatan TEXT NOT NULL,
  sonuc    JSONB NOT NULL
);

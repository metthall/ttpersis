-- Sunucu izleme ölçümleri (yönetim sayfası > Sunucu). Sunucu açıkken dakikada bir satır yazılır, 30 gün saklanır (apps/server/src/izleme.ts).
-- acilis: ölçümü yazan sunucu sürecinin başlama anı. İki satır arasında değişmişse sunucu yeniden başlamıştır; satır eksikse o sürede ölçüm yazılamamıştır.
CREATE TABLE metrics (
  zaman          TIMESTAMPTZ PRIMARY KEY DEFAULT now(),
  acilis         TIMESTAMPTZ NOT NULL,
  db_ms          REAL NOT NULL CHECK (db_ms >= 0),
  islemci_yuzde  REAL CHECK (islemci_yuzde BETWEEN 0 AND 100),
  bellek_mb      INTEGER NOT NULL CHECK (bellek_mb >= 0),
  bos_bellek_mb  INTEGER NOT NULL CHECK (bos_bellek_mb >= 0),
  bos_disk_mb    INTEGER CHECK (bos_disk_mb >= 0),
  istek          INTEGER NOT NULL DEFAULT 0 CHECK (istek >= 0),
  hata           INTEGER NOT NULL DEFAULT 0 CHECK (hata >= 0),
  yanit_ms       REAL CHECK (yanit_ms >= 0)
);

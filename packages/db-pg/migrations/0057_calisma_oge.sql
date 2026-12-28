-- 0057: Çalışma alanı genel öğeleri: evrak takibi, aday panosu, toplantı notu, akış şeması, sunum.
-- Her öğe bir satır; türe özgü içerik `veri` JSONB'de (sunucu türe göre doğrular). `surum`: eşzamanlı yazma denetimi (uyuşmazsa 409).
-- `durum` ve `tarih` listelemek/süzmek için ayrı sütun (evrakta durum + son tarih, adayda aşama, toplantıda tarih).
CREATE TABLE calisma_oge (
  id           BIGSERIAL PRIMARY KEY,
  alan_id      BIGINT NOT NULL REFERENCES calisma_alani(id) ON DELETE CASCADE,
  tur          TEXT NOT NULL CHECK (tur IN ('EVRAK','ADAY','TOPLANTI','SEMA','SUNUM')),
  baslik       TEXT NOT NULL CHECK (length(baslik) BETWEEN 1 AND 200),
  durum        TEXT,
  tarih        TEXT CHECK (tarih IS NULL OR tarih ~ '^\d{4}-\d{2}-\d{2}$'),
  veri         JSONB NOT NULL DEFAULT '{}',
  surum        INTEGER NOT NULL DEFAULT 1,
  olusturan_id BIGINT REFERENCES kullanici(id) ON DELETE SET NULL,
  olusturma    TIMESTAMPTZ NOT NULL DEFAULT now(),
  guncelleme   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX calisma_oge_alan_tur ON calisma_oge (alan_id, tur);

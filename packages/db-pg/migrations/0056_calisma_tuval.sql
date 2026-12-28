-- 0056: Çalışma alanı "Çalışmalar" (eski Maaş Çalışmaları tuvali): alan içinde yapıt sekmeli çalışma belgesi (tablo, sayfa, pano, ...).
-- `maasli`: içerik maaş verisi taşıyor (maaş tablosu işaretli ya da modül verisi bağlı); sunucu içerikten türetir, yalnız bordro.oku + alan.ucret olan açar/yazar.
-- `surum`: her kayıtta artar; kaydederken beklenen sürüm uymazsa 409 (başkasının işi sessizce ezilmez). TC/IBAN içeriğe alınmaz.
CREATE TABLE calisma_tuval (
  id           BIGSERIAL PRIMARY KEY,
  alan_id      BIGINT NOT NULL REFERENCES calisma_alani(id) ON DELETE CASCADE,
  ad           TEXT NOT NULL CHECK (length(ad) BETWEEN 1 AND 120),
  ikon         TEXT NOT NULL DEFAULT 'tablo',
  renk         INTEGER NOT NULL DEFAULT 0,
  icerik       TEXT NOT NULL DEFAULT '{"yapitlar":[],"aktifId":null,"durum":{}}',
  yapit_sayisi INTEGER NOT NULL DEFAULT 0,
  maasli       BOOLEAN NOT NULL DEFAULT false,
  surum        INTEGER NOT NULL DEFAULT 1,
  boyut        INTEGER NOT NULL DEFAULT 0,
  kaynak_id    TEXT,
  olusturan_id BIGINT REFERENCES kullanici(id) ON DELETE SET NULL,
  olusturma    TIMESTAMPTZ NOT NULL DEFAULT now(),
  guncelleme   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX calisma_tuval_kaynak ON calisma_tuval (alan_id, kaynak_id) WHERE kaynak_id IS NOT NULL;
CREATE INDEX calisma_tuval_alan ON calisma_tuval (alan_id);

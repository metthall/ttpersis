# Arşivlenen modüller

Deneme dalı `deneme/acik-kaynak-eklentiler` (commit `ef857a7`, 2026-12-14) `main`'e alınmadı. Şu modüller **eski depoda** `docs/arsiv/moduller/` altında kod, mantık, çözülen sorunlar, geri ekleme adımları ve migration SQL'iyle saklanır:

| Modül | Yol haritası |
|---|---|
| Veri Modeli | 7.2 (hazır; sonradan PG'de tam modül olarak yazıldı) |
| Otomasyon | 8.4 |
| Takvim | 8.4 (sonradan PG göç 0054 ile çalışma alanı içinde yazıldı) |
| Küçük ekler | — |

## Geri ekleme kuralı
Eski depodaki `moduller/README.md` izlenir. Testler projenin o günkü durumuna göre yazılır. Migration **bir sonraki boş numarayla** ve `CREATE TABLE IF NOT EXISTS` ile eklenir; şema numarası çakışırsa (eski SQLite v27–v31 deneme dalında kullanıldı) sıradaki numara alınır.
Veri Modeli, Takvim ve Çalışma Alanları sonradan PostgreSQL tarafında yeniden yazıldığı için bu modüller için arşiv yalnız tarihsel referanstır.

import { defineConfig } from "vitest/config";

// PostgreSQL testleri her dosyada ayrı şema kurar ve migration uygular; migration sayısı arttıkça ve testler paralel koşarken
// varsayılan 5 sn (test) / 10 sn (hazırlık) sınırı yük altında aşılıyor. Sınırlar gevşetildi, doğrulamalar aynı kaldı.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 60_000 } });

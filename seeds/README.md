# seeds — örnek ve ilk kurulum verisi

**Durum: planlı.** İki ayrı şey, ayrı klasörlerde olacak:
- `seeds/demo/` — **uydurma** örnek veri (3 firma, 60 kişi, 12 aylık bordro). Yerel deneme bunu kullanır; bugün kodun içinde (`apps/server/src/deneme-veri.ts`).
- `seeds/base/` — her kurulumda gereken ilk veri: yasal parametre setleri, hazır roller, izin kataloğu başlangıcı.
Gerçek kişisel veri buraya **asla** girmez.

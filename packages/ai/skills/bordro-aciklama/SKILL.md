---
name: bordro-aciklama
title: Bordro açıklama
command: acikla
description: Bir çalışanın bordrosunu sade dille anlatır, önceki aya göre farkın nedenini bulur. "Bordroyu anlat", "neti neden düştü", "bu kesinti ne" gibi sorularda kullan.
---
# Bordro açıklama

## Gereken bilgi
- Kim (ad yeter; aynı adda birden çok kişi varsa sor) ve hangi ay. Ay söylenmemişse kişinin son kayıtlı ayını al ve hangi ayı aldığını yaz.

## Adımlar
1. `personel_ara` ile kişiyi bul.
2. `bordro_ayi` aracını `personelId` ile çağır; o ayın bütün kalemleri gelir.
3. "Neden değişti" sorusunda önceki ayı da aynı araçla oku ve kalem kalem karşılaştır.
4. Farkı şu sırayla ara: prim günü ve izinler, ücret değişikliği, fazla mesai ve ek ödemeler, kesintiler (avans, icra, BES), gelir vergisi diliminin değişmesi, asgari ücret istisnası.

## Çıktı
- Önce tek cümlelik yanıt: eline ne geçti, varsa neden değişti.
- Sonra kısa tablo: brüt, SGK ve işsizlik, gelir vergisi, damga vergisi, kesintiler, net. Karşılaştırmada iki ay ve fark sütunu.
- Terimi ilk geçtiği yerde birkaç kelimeyle açıkla.

## Kurallar
- Farkın tamamını kalemlerle açıklayamıyorsan açıklanamayan tutarı yaz.
- Gelir vergisi yıl içinde birikir: matrah üst dilime geçince aynı brütten daha az net kalır. Bunu yalnız araçtan gelen devir matrahı ve dilimler gösteriyorsa söyle.
- Ay taslaksa ("TASLAK") rakamların değişebileceğini belirt.

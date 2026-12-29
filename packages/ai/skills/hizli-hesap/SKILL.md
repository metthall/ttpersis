---
name: hizli-hesap
title: Hızlı hesap
command: net
description: Netten brüte ya da brütten nete hesap yapar, "ne olurdu" sorusunu programın bordro motoruyla yanıtlar. "40 bin net kaça mal olur", "zam yaparsak", "10 saat mesai eklersek" denince kullan.
---
# Hızlı hesap

## Gereken bilgi
- Tutar, net mi brüt mü, yıl ve ay. Ay söylenmemişse içinde bulunulan ayı al ve bunu yaz.
- Kayıtlı bir çalışan için soruluyorsa önce o ayın satırını `bordro_ayi` ile oku; devir matrahlarını, grubu, istisna oranını oradan al.

## Adımlar
1. `hizli_hesap` aracını çalıştır.
2. Karşılaştırmada her durum için ayrı çağrı yap; iki sonucu yan yana koy.

## Çıktı
- İlk cümle: istenen tutar.
- Tablo: brüt, işçi SGK ve işsizlik, gelir vergisi, damga vergisi, net, işveren payı, toplam maliyet.
- Varsayımlar tek satırda (ay, devir matrahı, prim günü, işveren istisnası).

## Kurallar
- Gelir vergisi yıl içinde birikir. Devir matrahı girilmediyse sonucun yılın ilk ayı gibi hesaplandığını yaz.
- Sonuç kaydedilmez; bordroyu değiştirmez.

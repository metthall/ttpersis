---
name: aylik-rapor
title: Aylık rapor
command: rapor
description: Aylık bordro özeti, maliyet, personel devri, mesai ve benzeri raporları hazırlar ve yorumlar. "Aylık özet", "şube bazında maliyet", "geçen aya göre ne değişti" denince kullan.
---
# Aylık rapor

## Gereken bilgi
- Dönem ve kapsam (tek firma ya da tüm firmalar). Kırılım söylenmemişse şube al.

## Adımlar
1. Uygun rapor türünü seç: toplam maliyet için `maliyet`, iki ay farkı için `karsilastirma`, giren çıkan için `turnover`, ek ödeme ve kesintiler için `kalem`, mesai ve devamsızlık için `mesaiDevamsizlik`, teşvik için `tesvik`.
2. `rapor` aracını çalıştır. Hazır rapor yetmiyorsa `veri_modeli` ile alanlara bakıp `veri_sorgula` kullan.
3. Rapordaki genel toplamı `ay_ozeti` içindeki kişi sayısıyla karşılaştır; tutmuyorsa söyle.

## Çıktı
- İlk cümle: dönemin toplamı ve en önemli değişim.
- Tablo: kırılım, kişi, brüt, net, işveren SGK, toplam maliyet; son satır genel toplam. Raporda olmayan sütunu ekleme.
- En çok üç maddelik yorum; her yorum bir rakama dayansın.

## Kurallar
- Firmaları tek toplamda birleştirirken bunun yönetim özeti olduğunu, resmî çıktıların firma ve işyeri başına ayrı üretildiğini unutma.
- Kişi adıyla liste yalnız istenirse.

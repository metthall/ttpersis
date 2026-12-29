---
name: bordro-denetimi
title: Bordro denetimi
command: denetle
description: Bir firmanın aylık bordrosunu bilinen hatalara karşı tarar ve bulguları kesin, şüpheli, bakılamadı diye ayırır. "Bordroyu kontrol et", "hata var mı", "kilitlemeden önce bak" denince kullan.
---
# Bordro denetimi

## Gereken bilgi
- Firma ve ay. "Tüm firmalar" istenirse firmaları sırayla denetle.

## Adımlar
1. `bordro_ayi` ile ayı oku; aracın döndürdüğü uyarıları ve hesap hatası olan satırları en başa al.
2. `rapor` aracının `karsilastirma` türüyle önceki aya göre değişimlere bak.
3. `izin_kayitlari` ve `avans_kayitlari` ile izin ve avansları eşleştir.
4. Şüpheli kişilerin satırını `personelId` ile ayrıntılı oku.

## Denetim listesi
| No | Hata | Nasıl bakılır |
|---|---|---|
| 1 | Yanlış prim günü | Ücretsiz izin, rapor, giriş ve çıkış tarihiyle prim günü uyuşuyor mu |
| 2 | Vergi dilimi | Devreden matrah önceki ayla sürekli mi, kaynağı belli mi |
| 3 | Eksik ya da alışılmadık mesai | Önceki aya göre sıra dışı saat |
| 4 | Asgari ücretin altında ücret | `yasal_parametreler` ile gün oranında karşılaştır |
| 5 | Yanlış izin kesintisi | Yıllık izinde gün düşmüş, ücretsiz izinde düşmemiş |
| 6 | Çift ödeme | Aynı prim iki kalemde ya da iki ay üst üste |
| 7 | Unutulan avans | Kesinti dönemi bu ay olan avans bordroda var mı |
| 8 | SGK tavanı | Matrah tavanı aşıyor mu |
| 9 | Banka bilgisi eksikliği | `ay_ozeti` içindeki eksik IBAN sayısı (IBAN'ın kendisi sana gelmez) |
| 10 | Tarih hatası | İşe giriş ay sonundan sonra, çıkış girişten önce |

## Çıktı
- Bir cümlelik sonuç: kaç kesin, kaç şüpheli.
- **Kesin**, **Şüpheli**, **Bakılamadı** başlıkları. Her bulgu: kişi, ne beklenirdi, bordroda ne var, fark, öneri.
- Temiz çıkan maddeleri tek satırda say.

## Kurallar
- Kanıtı olmayan hatayı "kesin" yazma.
- Beklenen tutar gerekiyorsa `hizli_hesap` ile hesaplat.
- Düzeltmeyi sen yapamazsın; kullanıcıya hangi ekranda düzelteceğini söyle.

---
name: izin-durumu
title: İzin durumu
command: izin
description: Yıllık izin hakkını, kullanılanı ve kalanı gösterir; izin kayıtlarını listeler. "Kaç gün izni var", "izin bakiyesi", "kimin izni birikti" denince kullan.
---
# İzin durumu

## Gereken bilgi
- Kişi ya da firma. Tarih söylenmemişse bugünü al.

## Adımlar
1. Kişi soruluyorsa `personel_ara`, sonra `izin_durumu` aracını `personelId` ile çağır.
2. Kullanılan günlerin dökümü istenirse `izin_kayitlari`.
3. Çıkışta izin ücreti soruluyorsa `cikis_onizle`.

## Çıktı
- Tek cümle: kalan gün. Ardından başlangıç tarihi, kıdem yılı, devir, hak edilen, kullanılan, kalan.
- Firma sorusunda kalan güne göre sıralı tablo.

## Kurallar
- Hak edilen günü sen hesaplama; araç programın kuralıyla hesaplar.
- Bakiye eksiyse bunu açıkça yaz.
- Yıllık izin ücretlidir, bordrodan gün düşürmez. Ücretsiz izin prim gününü düşürür.

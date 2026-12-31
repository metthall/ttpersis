---
name: gorsel-rapor
title: Görsel rapor
command: gorsel
description: Koyu-neon veya açık baskı temalı, çok kartlı PNG/PDF yönetici grafiği ve poster raporu hazırlar. "Görsel rapor", "koyu neon grafik", "poster özet", "ısı haritası", "dağılım grafiği", "yönetici grafiği çıkar" denince kullan.
---
# Görsel rapor

## Altın kurallar
- **Rakam uydurma:** Önce `ay_ozeti`, `rapor`, `magaza_reel_maliyet`, `konsolide_maliyet`, `norm_kadro`, `veri_sorgula` gibi okuma araçlarıyla gerçek veriyi al.
- **Kişisel veri:** Görsele TC ve IBAN girmez; kişi adı yalnız kullanıcı açıkça isterse yazılır. Varsayılan kırılım firma, bölge, mağaza veya aydır.
- **Okunabilirlik:** İdeal kart sayısı 4–9 (üst sınır 16). Uzun etiketleri kısalt, her karta kısa bir `altEtiket` ve uygunsa `kpi` rozeti ekle.

## Grafik türü seçimi
| Veri sorusu | Uygun `tur` |
|---|---|
| Maliyet / yan hak / bölge kırılımı | `cubuk` (çok uzun etiketlerde `yatay: true`) |
| Toplam içindeki pay dağılımı | `halka` (`merkezMetin`, `birim`) |
| Geçen aydan bu aya artış/azalış köprüsü | `selale` (`toplamlar` indeksleri) |
| Aylık trend, hedef veya tahmin bandı | `cizgi_bant` (`alt`, `ust`, `hedef`) |
| Hedefe aylar içinde yakınsama izi | `hedef_halka` (`hedefX`, `hedefY`) |
| İki sayısal değişken (ciro vs maliyet) ve sapmalar | `dagilim_bant` |
| Mağaza segmentleri ve aykırı noktalar | `kume_aykiri` (`gruplar`, `aykiri`) |
| Mağaza × Ay mesai / devamsızlık yoğunluğu | `isi_haritasi` |
| Zam öncesi / sonrası ücret dağılımı | `yogunluk` (`seriler`) |
| Kota–prim eşik geçiş analizi | `esik_egri` (`esikX`, `esikY`) |
| Kümülatif bütçe veya norm kadro ilerleyişi | `basamak_yol` (`hedef`) |
| Organizasyon veya yedekleme hiyerarşisi | `agac` (`kok`) |
| Giriş → Bölge → Durum / maliyet akışı | `akis_agi` (`katmanlar`, `baglar`) |

## Tema ve biçim
- Ekran, sohbet, Telegram ve sunum için `tema: "koyu_neon"` (varsayılan), `bicim: "png"`.
- Yazıcı / baskı çıktısı istenirse `tema: "acik_baski"`, `bicim: "pdf"`.

## Dağıtım (yalnız agent / otomasyonda)
- `gorsel_rapor` aracı bir `raporId` döndürür.
- Klasöre kaydetmek için `klasore_yaz` (`.png` veya `.pdf` uzantısıyla `raporId`).
- Telegram grubuna atmak için `telegram_gonder` (`raporId` ile; PNG fotoğraf, PDF belge olarak gider; **ücret içeren raporlar her zaman Onay kutusu'na düşer**).
- E-posta ile göndermek için `eposta_hazirla` (`gmail: true`, `raporId` — **her zaman Onay kutusu'na düşer**, kendiliğinden gitmez).

## Çıktı
- Kartları ürettikten sonra en çok 3 kısa maddede öne çıkan sapmayı veya eğilimi rakamla özetle.

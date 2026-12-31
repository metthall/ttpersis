---
name: yonetici-gorsel-ozet
title: Yönetici görsel özeti
command: nabiz
description: Aylık İK ve mağaza nabız özetini 6–9 kartlı koyu-neon görsel rapor (PNG/PDF) olarak üretir. "Aylık nabız posteri", "yönetici görsel özeti", "mağaza nabız raporu" denince kullan.
---
# Yönetici görsel özeti

## Gereken bilgi
- Dönem (YYYY-AA; belirtilmezse içinde bulunulan veya en son kapalı ay) ve kapsam (varsayılan: tüm firmalar).

## Adımlar
1. `ay_ozeti` ile dönem durumunu ve toplam çalışan sayısını al.
2. `rapor` (`maliyet`, `turnover`, `mesaiDevamsizlik`) ve varsa `magaza_reel_maliyet` / `norm_kadro` araçlarıyla özet rakamları çek.
3. Yalnız araçlardan gelen verilerle 6–9 kartlık bir `gorsel_rapor` reçetesi oluştur (`tema: "koyu_neon"`, `bicim: "png"` ya da istenirse `"pdf"`):
   - İşveren maliyet kırılımı (`cubuk`, `vurgu` ile en dikkat çeken kalem)
   - Aylık trend / hedef kıyası (`cizgi_bant` veya `basamak_yol`)
   - Ciro vs personel maliyeti (`dagilim_bant`) — veri varsa
   - Mağaza × Ay veya bölge yoğunluğu (`isi_haritasi`) — çoklu dönem varsa
   - Mağaza / bölge segmentasyonu veya sapma (`kume_aykiri`) — veri varsa
   - Ücret/prim dağılımı veya norm kadro hiyerarşisi (`yogunluk` / `agac`) — veri varsa
4. Veri olmayan kartı uydurarak ekleme; elindeki gerçek verinin desteklediği kartlarla üret (en az 3–4 kart).
5. Üretilen `raporId` ile kullanıcı istediyse dağıtım yap (`eposta_hazirla` her zaman onay kutusuna gider).

## Kurallar
- Yönetim özetinde firmalar birleştirilirse `altBaslik` alanında "Yönetim özeti — resmî çıktılar firma bazındadır" notunu belirt.
- Taslak bordro ayıysa `sagEtiket` alanında "TASLAK" yaz.
- Raporun altında en çok 3 maddelik yönetici yorumu ver.

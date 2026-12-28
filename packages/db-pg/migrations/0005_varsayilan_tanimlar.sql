-- Varsayılan (genel) ödeme/kesinti tanımları: SQLite'ın son durumuyla aynı (2026 Zirve verisine göre). Firmaya özel tanım geçersiz kılar.
INSERT INTO odeme_tanimi (firma_id, baslangic, ad, net_mi, sgk_li, gv_li, damga_li, sekil, sira, tekrar, istisna_turu, odeme_sirasi, sgk_devir_uygun) VALUES
  (NULL, '2026-01', 'ALACAK İZİN', TRUE, TRUE, TRUE, TRUE, 'AÜ', 1, FALSE, NULL, 1, FALSE),
  (NULL, '2026-01', 'DİĞER ÖDEMELER', TRUE, TRUE, TRUE, TRUE, 'AÜ', 2, FALSE, NULL, 1, FALSE),
  (NULL, '2026-01', 'EK ÖDEME', TRUE, TRUE, TRUE, TRUE, 'AÜ', 3, TRUE, NULL, 1, FALSE),
  (NULL, '2026-01', 'FAZLA MESAİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 4, FALSE, NULL, 2, FALSE),
  (NULL, '2026-01', 'GEÇMİŞ DÖNEM FAZLA MESAİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 5, FALSE, NULL, 2, FALSE),
  (NULL, '2026-01', 'GEÇMİŞ DÖNEM TEŞVİK PRİMİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 6, FALSE, NULL, 2, TRUE),
  (NULL, '2026-01', 'HUZUR HAKKI', TRUE, FALSE, TRUE, TRUE, 'AÜ', 7, TRUE, NULL, 1, FALSE),
  (NULL, '2026-01', 'İKRAMİYE', TRUE, TRUE, TRUE, TRUE, 'AÜ', 8, FALSE, NULL, 1, TRUE),
  (NULL, '2026-01', 'KASA TAZMİNATI', TRUE, FALSE, TRUE, TRUE, 'AÜ', 9, TRUE, NULL, 1, FALSE),
  (NULL, '2026-01', 'KİRA YARDIMI', TRUE, TRUE, TRUE, TRUE, 'AÜ', 10, TRUE, NULL, 1, FALSE),
  (NULL, '2026-01', 'TEŞVİK PRİMİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 11, FALSE, NULL, 2, TRUE),
  (NULL, '2026-01', 'UGBT', TRUE, TRUE, TRUE, TRUE, 'AÜ', 12, FALSE, NULL, 2, FALSE),
  (NULL, '2026-01', 'YABANCI DİL ÜCRETİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 13, FALSE, NULL, 1, FALSE),
  (NULL, '2026-01', 'YEMEK ÜCRETİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 14, TRUE, NULL, 1, FALSE),
  (NULL, '2026-01', 'YILLIK İZİN ÜCRETİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 15, FALSE, NULL, 1, FALSE),
  (NULL, '2026-01', 'YOL ÜCRETİ', TRUE, TRUE, TRUE, TRUE, 'AÜ', 16, TRUE, NULL, 1, FALSE),
  (NULL, '2026-01', 'ÇOCUK YARDIMI', TRUE, TRUE, TRUE, TRUE, 'AÜ', 17, TRUE, 'ÇOCUK', 1, FALSE),
  (NULL, '2026-01', 'AİLE YARDIMI', TRUE, TRUE, TRUE, TRUE, 'AÜ', 18, TRUE, 'AİLE', 1, FALSE),
  (NULL, '2026-01', 'ÖZEL SAĞLIK SİGORTASI', TRUE, TRUE, TRUE, TRUE, 'AÜ', 19, TRUE, 'SAĞLIK', 1, FALSE),
  (NULL, '2026-01', 'YEMEK BEDELİ (KART)', TRUE, TRUE, TRUE, TRUE, 'AÜ', 20, TRUE, 'YEMEK', 1, FALSE),
  (NULL, '2026-01', 'İHBAR TAZMİNATI', FALSE, FALSE, TRUE, TRUE, 'AÜ', 21, FALSE, NULL, 1, FALSE),
  (NULL, '2026-01', 'YILLIK İZİN ÜCRETİ (BRÜT)', FALSE, TRUE, TRUE, TRUE, 'AÜ', 22, FALSE, NULL, 1, FALSE)
ON CONFLICT DO NOTHING;

INSERT INTO kesinti_tanimi (firma_id, baslangic, ad, sgk_matrahindan, gv_matrahindan, damga_matrahindan, isci_prim_tutarindan, sira, tekrar) VALUES
  (NULL, '2026-01', 'AVANS KESİNTİSİ', FALSE, FALSE, FALSE, TRUE, 1, FALSE),
  (NULL, '2026-01', 'HACİZ KESİNTİSİ', FALSE, FALSE, FALSE, FALSE, 2, FALSE),
  (NULL, '2026-01', 'NAFAKA KESİNTİSİ', FALSE, FALSE, FALSE, FALSE, 3, TRUE),
  (NULL, '2026-01', 'BES KESİNTİSİ', FALSE, FALSE, FALSE, FALSE, 4, FALSE)
ON CONFLICT DO NOTHING;

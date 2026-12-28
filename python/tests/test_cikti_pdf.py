"""Rapor PDF'i (isci.cikti.pdf): çok sütunlu, uzun adlı, Türkçe harfli uydurma tablo sığar, başlık tekrarlanır, sayfa numarası 'X / Y'."""
from __future__ import annotations

from pypdf import PdfReader

from isci.cikti import pdf

KOLONLAR = ["TC", "Personel kartı", "Ad soyad (SGK)", "Başlangıç", "Bitiş", "Gün", "Vaka", "Durum", "Yatış", "Çıkış", "İzin başı", "İzin sonu", "İzin günü", "İzne aktarıldı", "Takip no / sıra"]
SAYI = {"Gün", "İzin günü"}


def _belge(n: int) -> dict:
    adlar = ["Şükrü Çağlayan Öztürk-Yıldırım", "Ayşe Örnek", "İbrahim Halil Gümüşoğlu"]
    satirlar = [[f"1{i:010d}"[:11], adlar[i % 3], adlar[i % 3].upper(), "03.11.2026", "09.11.2026", 7, "HASTALIK", "ÇALIŞIR", "", "", "03.11.2026", "08.11.2026", 6, "Evet" if i % 4 == 0 else "", f"2000000000000{i:05d} / 1"] for i in range(n)]
    return {"baslik": "SGK İş Göremezlik Raporları", "altBaslik": "Tüm Firmalar", "yatay": True, "notlar": ["Not satırı"],
            "bolumler": [{"baslik": "", "kolonlar": [{"ad": k, "tur": "sayi" if k in SAYI else "metin"} for k in KOLONLAR], "satirlar": satirlar, "toplam": False, "toplamKolonlari": []}], "marka": None}


def test_cok_sutunlu_tablo_sayfalara_boler_basligi_tekrarlar(tmp_path):
    yol = tmp_path / "r.pdf"
    pdf(_belge(90), str(yol))
    r = PdfReader(str(yol))
    n = len(r.pages)
    assert n >= 2
    metinler = [p.extract_text() for p in r.pages]
    for i, m in enumerate(metinler, 1):
        assert "Başlangıç" in m and "İzne" in m, f"sayfa {i} başlığı yok"        # başlık satırı her sayfada, Türkçe harfler bozulmadan
        assert f"Sayfa {i} / {n}" in m
    assert "Şükrü" in metinler[0] and "Not satırı" in metinler[-1]
    kutu = r.pages[0].mediabox
    assert float(kutu.width) > float(kutu.height)                                   # 7'den çok sütun: yatay


def test_sutunlar_kagit_genisligine_sigar(tmp_path):
    from isci.cikti import _font, _kolon_genislikleri

    _font()

    veri = [KOLONLAR] + [[("x" * 40) if j in (1, 2) else "12345678901" if j == 14 else "03.11.2026" for j in range(len(KOLONLAR))] for _ in range(3)]
    turler = ["sayi" if k in SAYI else "metin" for k in KOLONLAR]
    for genislik in (780.0, 530.0):
        fs, w = _kolon_genislikleri(veri, turler, genislik, "DejaVuSans", "DejaVuSans-Bold", False)
        assert 5.5 <= fs <= 8
        assert abs(sum(w) - genislik) < 1.0 or sum(w) <= genislik + 1.0


def test_para_sutunu_ve_toplam_satiri(tmp_path):
    b = {"baslik": "Maliyet", "altBaslik": "Örnek", "yatay": False, "notlar": [],
         "bolumler": [{"baslik": "Şube 1", "kolonlar": [{"ad": "Ad", "tur": "metin"}, {"ad": "Tutar", "tur": "para"}], "satirlar": [["Ayşe", 123456], ["Öykü", 7890]], "toplam": True, "toplamKolonlari": [1]}], "marka": None}
    yol = tmp_path / "m.pdf"
    pdf(b, str(yol))
    m = PdfReader(str(yol)).pages[0].extract_text()
    assert "TOPLAM" in m and "Şube 1" in m and "Sayfa 1 / 1" in m

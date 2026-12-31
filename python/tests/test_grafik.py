"""Koyu-neon / açık baskı görsel rapor motoru (isci.grafik.uret) testleri.

Yalnız uydurma veriler kullanılır.
"""
from __future__ import annotations

import pytest
from PIL import Image
from pypdf import PdfReader

from isci import YONTEMLER
from isci.grafik import _metin_suz, uret


def _dokuz_kartli_spec(tema: str = "koyu_neon") -> dict:
    aylar = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]
    return {
        "baslik": "Aylık İK & Mağaza Nabız Özeti",
        "altBaslik": "Tüm firmalar · Uydurma örnek veri · 9 grafik türü",
        "sagEtiket": "2026 · ÖRNEK",
        "altNot": "Not: Bu görsel tamamen uydurma veri ile üretilmiştir.",
        "tema": tema,
        "kartlar": [
            {
                "tur": "cubuk",
                "baslik": "İşveren Maliyet Kırılımı",
                "altEtiket": "paylar (bin TL)",
                "kpi": "4,2M TL",
                "veri": {
                    "etiketler": ["Net Maaş", "SGK", "Vergi", "Mesai", "Prim", "Yan Hak"],
                    "degerler": [2450, 780, 460, 210, 190, 140],
                    "vurgu": [3],
                    "birim": "B",
                },
            },
            {
                "tur": "cizgi_bant",
                "baslik": "12 Aylık Mesai Trendi",
                "altEtiket": "hedef bandı içinde",
                "kpi": "+8,4%",
                "veri": {
                    "etiketler": aylar,
                    "seriler": [
                        {"ad": "Gerçekleşen", "degerler": [320, 305, 340, 360, 390, 420, 460, 490, 430, 380, 410, 475]},
                    ],
                    "alt": [290, 285, 310, 330, 355, 380, 410, 430, 390, 350, 370, 420],
                    "ust": [350, 345, 375, 400, 425, 455, 495, 520, 465, 420, 445, 500],
                    "hedef": 400,
                    "hedefAdi": "Tavan",
                },
            },
            {
                "tur": "dagilim_bant",
                "baslik": "Ciro vs Personel Maliyeti",
                "altEtiket": "bant dışı mağazalar",
                "veri": {
                    "x": [1.1, 1.4, 1.6, 1.8, 2.0, 2.2, 2.5, 2.7, 3.0, 3.3, 3.6, 1.9, 2.8],
                    "y": [140, 165, 185, 195, 215, 232, 260, 275, 305, 330, 365, 285, 210],
                    "etiketler": [f"M{i:02d}" for i in range(1, 14)],
                    "xAd": "Ciro (M TL)",
                    "yAd": "Maliyet (B TL)",
                },
            },
            {
                "tur": "kume_aykiri",
                "baslik": "Mağaza Segmentasyonu",
                "altEtiket": "kümeler ve anomali halkası",
                "veri": {
                    "x": [1.2, 1.4, 1.5, 1.3, 1.6, 3.1, 3.3, 3.2, 3.4, 3.5, 2.2, 2.4, 2.1, 2.3, 2.5, 3.8],
                    "y": [18, 21, 19, 22, 20, 10, 12, 11, 9, 13, 30, 33, 28, 31, 34, 42],
                    "gruplar": ["Verimli"] * 5 + ["Yüksek Ciro"] * 5 + ["Yoğun Mesai"] * 5 + ["Yoğun Mesai"],
                    "aykiri": [15],
                    "etiketler": [f"M{i:02d}" for i in range(1, 17)],
                    "xAd": "Kişi başı ciro",
                    "yAd": "Mesai oranı %",
                },
            },
            {
                "tur": "isi_haritasi",
                "baslik": "Mağaza × Ay Mesai",
                "altEtiket": "yoğunluk haritası (saat)",
                "veri": {
                    "satirlar": ["Mağaza 01", "Mağaza 02", "Mağaza 03", "Mağaza 04", "Mağaza 05"],
                    "sutunlar": ["Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"],
                    "matris": [
                        [18, 22, 15, 12, 19, 28],
                        [12, 14, 11, 16, 25, 34],
                        [30, 36, 24, 18, 22, 40],
                        [9, 11, 10, 13, 15, 20],
                        [21, 26, 20, 19, 27, 32],
                    ],
                },
            },
            {
                "tur": "yogunluk",
                "baslik": "Zam Öncesi / Sonrası",
                "altEtiket": "ücret dağılımı kayması",
                "veri": {
                    "seriler": [
                        {"ad": "Önce", "degerler": [22, 23, 23, 24, 25, 26, 27, 29, 31, 35, 39, 24, 25, 26, 28]},
                        {"ad": "Sonra", "degerler": [28, 29, 30, 31, 32, 33, 35, 36, 39, 43, 47, 30, 31, 33, 34]},
                    ],
                    "xAd": "Aylık net (B TL)",
                },
            },
            {
                "tur": "esik_egri",
                "baslik": "Kota & Prim Eşik Analizi",
                "altEtiket": "hedefe ramak kala",
                "veri": {
                    "x": [72, 78, 82, 86, 89, 92, 95, 97, 99, 101, 104, 108, 112, 118, 124],
                    "y": [0.05, 0.08, 0.12, 0.18, 0.25, 0.34, 0.44, 0.48, 0.56, 0.68, 0.78, 0.86, 0.92, 0.95, 0.98],
                    "esikX": 100,
                    "esikY": 0.5,
                    "xAd": "Kota gerçekleşme %",
                    "yAd": "Prim olasılığı",
                },
            },
            {
                "tur": "basamak_yol",
                "baslik": "Kümülatif Bütçe Yolu",
                "altEtiket": "yıllık bordro ilerleyişi",
                "kpi": "82%",
                "veri": {
                    "etiketler": aylar,
                    "degerler": [3.8, 7.5, 11.4, 15.2, 19.3, 23.6, 28.1, 32.9, 37.1, 41.2, 45.6, 50.4],
                    "hedef": 52.0,
                    "hedefAdi": "Bütçe",
                },
            },
            {
                "tur": "agac",
                "baslik": "Yedekleme Ağacı",
                "altEtiket": "bölge müdürü hazırlığı",
                "veri": {
                    "kok": {
                        "ad": "Perakende Dir.",
                        "deger": "100 mağaza",
                        "alt": [
                            {"ad": "Marmara", "deger": "42 mağaza", "alt": [{"ad": "Hazır", "deger": "3 aday"}, {"ad": "Gelişim", "deger": "5 aday"}]},
                            {"ad": "Anadolu", "deger": "35 mağaza", "alt": [{"ad": "Hazır", "deger": "2 aday"}, {"ad": "Açık", "deger": "1 pozisyon"}]},
                            {"ad": "Ege-Akd.", "deger": "23 mağaza", "alt": [{"ad": "Hazır", "deger": "2 aday"}]},
                        ],
                    }
                },
            },
        ],
    }


def test_yontem_kayitli():
    assert "grafik.uret" in YONTEMLER


def test_koyu_neon_png_tum_turler(tmp_path):
    yol = tmp_path / "nabiz.png"
    sonuc = uret(_dokuz_kartli_spec("koyu_neon"), str(yol), bicim="png")
    assert yol.is_file()
    assert sonuc["bicim"] == "png"
    assert sonuc["tema"] == "koyu_neon"
    assert sonuc["kartSayisi"] == 9
    assert sonuc["boyutBayt"] > 10_000
    with Image.open(yol) as img:
        assert img.width == sonuc["genislikPx"]
        assert img.height == sonuc["yukseklikPx"]
        assert img.width > 1200 and img.height > 900


def test_acik_baski_ve_pdf_turkce(tmp_path):
    png_yol = tmp_path / "acik.png"
    s_png = uret(_dokuz_kartli_spec("acik_baski"), str(png_yol), bicim="png")
    assert s_png["tema"] == "acik_baski"
    assert png_yol.stat().st_size > 10_000

    pdf_yol = tmp_path / "rapor.pdf"
    s_pdf = uret(_dokuz_kartli_spec("koyu_neon"), str(pdf_yol), bicim="pdf")
    assert s_pdf["bicim"] == "pdf"
    assert pdf_yol.stat().st_size > 10_000
    okuyucu = PdfReader(str(pdf_yol))
    assert len(okuyucu.pages) == 1
    metin = okuyucu.pages[0].extract_text()
    assert "Aylık İK & Mağaza Nabız Özeti" in metin
    assert "İşveren Maliyet Kırılımı" in metin


def test_uc_durumlar_tek_nokta_ve_sabit_dizi(tmp_path):
    yol = tmp_path / "uc.png"
    spec = {
        "baslik": "Uç Durum Testi",
        "kartlar": [
            {"tur": "yogunluk", "baslik": "Sabit Ücret", "veri": {"degerler": [25, 25, 25, 25]}},
            {"tur": "kume_aykiri", "baslik": "Küçük Küme", "veri": {"x": [1, 2], "y": [3, 3], "gruplar": ["A", "B"], "aykiri": [1]}},
            {"tur": "cubuk", "baslik": "Yatay Çubuk", "veri": {"etiketler": ["Şube A", "Şube B"], "degerler": [12, 8], "yatay": True}},
        ],
    }
    sonuc = uret(spec, str(yol))
    assert sonuc["kartSayisi"] == 3
    assert yol.is_file()


def test_hatali_girdiler_reddedilir(tmp_path):
    yol = tmp_path / "hata.png"
    with pytest.raises(ValueError):
        uret({"baslik": "Boş", "kartlar": []}, str(yol))
    with pytest.raises(ValueError):
        uret({"baslik": "Fazla", "kartlar": [{"tur": "cubuk", "veri": {"etiketler": ["A"], "degerler": [1]}}] * 17}, str(yol))
    with pytest.raises(ValueError):
        uret({"baslik": "Tür", "kartlar": [{"tur": "bilinmeyen", "veri": {}}]}, str(yol))
    with pytest.raises(ValueError):
        uret({"baslik": "Tema", "tema": "pembe", "kartlar": [{"tur": "cubuk", "veri": {"etiketler": ["A"], "degerler": [1]}}]}, str(yol))
    with pytest.raises(ValueError):
        uret({"baslik": "Biçim", "kartlar": [{"tur": "cubuk", "veri": {"etiketler": ["A"], "degerler": [1]}}]}, str(yol), bicim="svg")


def test_metin_suz_tc_iban_maskeler():
    assert "[TC GİZLENDİ]" in _metin_suz("Kayıt 12345678901 kontrol")
    assert "[TC GİZLENDİ]" in _metin_suz("Kayıt 123 456 789 01 kontrol")
    assert _metin_suz("Hesap TR120006200119000006672315 kontrol") == "Hesap [IBAN GİZLENDİ] kontrol"
    assert "[IBAN GİZLENDİ]" in _metin_suz("TR12.0006.2001.1900.0006.6723.15")
    assert _metin_suz("Mağaza 01 · 2026") == "Mağaza 01 · 2026"


def test_negatif_ve_sinir_durumlar(tmp_path):
    yol = tmp_path / "negatif.png"
    spec = {
        "baslik": "Negatif & Sabit Matris ($100 $200)",
        "kartlar": [
            {"tur": "cubuk", "baslik": "Norm Farkı", "veri": {"etiketler": ["M1", "M2", "M3"], "degerler": [-2, 0, 3]}},
            {"tur": "basamak_yol", "baslik": "Negatif Fark", "veri": {"etiketler": ["Oca", "Şub", "Mar"], "degerler": [-5, -3, -1]}},
            {"tur": "isi_haritasi", "baslik": "Sabit", "veri": {"satirlar": ["A", "B"], "sutunlar": ["1", "2"], "matris": [[5, 5], [5, 5]]}},
            {"tur": "esik_egri", "baslik": "Null Eşik", "veri": {"x": [1, 2, 3, 4], "y": [0.1, 0.4, 0.7, 0.9], "esikX": None, "esikY": None, "egim": None}},
        ],
    }
    sonuc = uret(spec, str(yol))
    assert sonuc["kartSayisi"] == 4
    assert yol.is_file()

    with pytest.raises(ValueError):
        uret({"baslik": "NaN", "kartlar": [{"tur": "cubuk", "veri": {"etiketler": ["A"], "degerler": [float("nan")]}}]}, str(tmp_path / "nan.png"))


def test_yeni_dort_tur_ve_sinirlar(tmp_path):
    yol = tmp_path / "dort_tur.png"
    spec = {
        "baslik": "Yeni 4 Grafik Türü",
        "tema": "koyu_neon",
        "kartlar": [
            {
                "tur": "halka",
                "baslik": "Yan Hak Payları",
                "veri": {
                    "etiketler": ["Yemek", "Yol", "Sağlık", "Araç"],
                    "degerler": [240, 145, 92, 78],
                    "merkezMetin": "555B",
                },
            },
            {
                "tur": "selale",
                "baslik": "Maliyet Köprüsü",
                "veri": {
                    "etiketler": ["Önceki", "Giriş", "Çıkış", "Bu Ay"],
                    "degerler": [1000, 150, -80, 1070],
                    "toplamlar": [0, 3],
                },
            },
            {
                "tur": "hedef_halka",
                "baslik": "Hedef Yakınsama",
                "veri": {
                    "x": [13.5, 12.2, 11.0, 10.6],
                    "y": [9.0, 7.5, 5.8, 5.1],
                    "etiketler": ["Eyl", "Eki", "Kas", "Ara"],
                    "hedefX": 10.5,
                    "hedefY": 5.0,
                },
            },
            {
                "tur": "akis_agi",
                "baslik": "Akış Ağı",
                "veri": {
                    "katmanlar": [
                        [{"id": "a", "ad": "Giriş"}],
                        [{"id": "b", "ad": "Aktif"}, {"id": "c", "ad": "Ayrıldı"}],
                    ],
                    "baglar": [
                        {"kaynak": "a", "hedef": "b", "deger": 80},
                        {"kaynak": "a", "hedef": "c", "deger": 20},
                    ],
                },
            },
        ],
    }
    sonuc = uret(spec, str(yol), bicim="png")
    assert sonuc["kartSayisi"] == 4
    assert sonuc["boyutBayt"] > 10_000

    pdf_yol = tmp_path / "dort_tur.pdf"
    assert uret({**spec, "tema": "acik_baski"}, str(pdf_yol), bicim="pdf")["bicim"] == "pdf"
    assert "Yeni 4 Grafik Türü" in PdfReader(str(pdf_yol)).pages[0].extract_text()

    with pytest.raises(ValueError):
        uret({"baslik": "Negatif Halka", "kartlar": [{"tur": "halka", "veri": {"etiketler": ["A"], "degerler": [-5]}}]}, str(tmp_path / "nh.png"))
    with pytest.raises(ValueError):
        uret({"baslik": "Boş Akış", "kartlar": [{"tur": "akis_agi", "veri": {"katmanlar": [[{"id": "a"}]], "baglar": []}}]}, str(tmp_path / "ba.png"))
    with pytest.raises(ValueError):
        uret({"baslik": "Tekrar ID", "kartlar": [{"tur": "akis_agi", "veri": {"katmanlar": [[{"id": "a"}], [{"id": "a"}]], "baglar": [{"kaynak": "a", "hedef": "a", "deger": 1}]}}]}, str(tmp_path / "ti.png"))
    with pytest.raises(ValueError):
        uret({"baslik": "Çok Bağ", "kartlar": [{"tur": "akis_agi", "veri": {"katmanlar": [[{"id": "a"}], [{"id": "b"}]], "baglar": [{"kaynak": "a", "hedef": "b", "deger": 1}] * 201}}]}, str(tmp_path / "cb.png"))

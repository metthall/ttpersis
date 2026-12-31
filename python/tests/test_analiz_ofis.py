"""Persis AI izole Python analiz sandbox'ı, hazır veri bilimi işlemleri ve ofis üretim testleri."""
from __future__ import annotations

import base64

import pytest

from isci import analiz, ofis_uret


class TestAnalizSandboxGuvenlik:
    @pytest.mark.parametrize(
        "kod",
        [
            "import os\nsonuc = os.listdir('.')",
            "import subprocess\nsonuc = subprocess.check_output(['whoami'])",
            "import urllib.request",
            "sonuc = open('/etc/passwd').read()",
            "sonuc = eval('1+1')",
            "exec('x=1')",
            "sonuc = ().__class__.__bases__[0].__subclasses__()",
            "sonuc = __import__('os')",
            "sonuc = getattr(int, '__mro__')",
            "sonuc = '{0.__class__}'.format(1)",
            "veri['magaza'].to_csv('cikti.csv')",
        ],
    )
    def test_tehlikeli_kod_reddedilir(self, kod: str) -> None:
        with pytest.raises(ValueError, match="Güvenlik"):
            analiz.calistir(kod)

    def test_alt_surec_cevre_degiskenleri_temizdir(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("TTPERSIS_GIZLI_TEST", "cok-gizli-deger")
        r = analiz.calistir("sonuc = 2 + 2")
        assert r["hata"] is None
        assert r["sonuc"] == 4
        assert "cok-gizli-deger" not in str(r)

    def test_guvenli_pandas_ve_grafik_calisir(self) -> None:
        r = analiz.calistir(
            """
df = veri['magaza']
sonuc = {'toplam': int(df['ciro'].sum()), 'ort': float(df['ciro'].mean())}
print('ok')
plt.figure()
plt.bar(df['ad'], df['ciro'])
plt.title('Ornek')
""",
            tablolar={"magaza": [{"ad": "M1", "ciro": 100}, {"ad": "M2", "ciro": 300}]},
        )
        assert r["hata"] is None
        assert r["sonuc"] == {"toplam": 400, "ort": 200.0}
        assert "ok" in r["stdout"]
        assert len(r["grafikler"]) == 1
        assert base64.b64decode(r["grafikler"][0]).startswith(b"\x89PNG")


class TestHazirAnalizIslemleri:
    def test_tanimlayici_ve_yuzdelik(self) -> None:
        r = analiz.hazir("tanimlayici", {"degerler": [10, 20, 30, 40, 50]})
        assert r["ortalama"] == 30.0
        assert r["toplam"] == 150.0
        p = analiz.hazir("yuzdelik", {"degerler": [10, 20, 30, 40, 50], "dilimler": [50]})
        assert p["dilimler"]["p50"] == 30.0

    def test_anomali_pareto_regresyon_kume(self) -> None:
        an = analiz.hazir(
            "zscore_anomali",
            {"satirlar": [{"ad": f"M{i}", "deger": 100 if i < 9 else 1000} for i in range(10)], "esik": 2.0},
        )
        assert an["anomaliSayisi"] == 1
        assert an["anomaliler"][0]["ad"] == "M9"

        pa = analiz.hazir(
            "pareto",
            {"satirlar": [{"ad": "A", "deger": 80}, {"ad": "B", "deger": 15}, {"ad": "C", "deger": 5}]},
        )
        assert pa["satirlar"][0]["sinif"] == "A"

        reg = analiz.hazir("lineer_regresyon", {"degerler": [10, 20, 30, 40], "ileriAdim": 2})
        assert reg["r2"] == 1.0
        assert reg["gelecekTahmin"] == [50.0, 60.0]

        km = analiz.hazir(
            "kmeans",
            {"satirlar": [{"ad": "A", "x": 0, "y": 0}, {"ad": "B", "x": 1, "y": 0}, {"ad": "C", "x": 50, "y": 50}, {"ad": "D", "x": 51, "y": 50}], "alanlar": ["x", "y"], "k": 2},
        )
        assert km["k"] == 2
        assert sum(km["kumeBoyutlari"].values()) == 4

    def test_optimizasyon_ve_eslestirme(self) -> None:
        kd = analiz.hazir(
            "kadro_dengeleme",
            {"lokasyonlar": [{"ad": "M1", "norm": 5, "fiili": 7}, {"ad": "M2", "norm": 6, "fiili": 4}]},
        )
        assert kd["oneriler"] == [{"kimden": "M1", "kime": "M2", "kisi": 2.0}]

        bl = analiz.hazir("bulanik_eslestir", {"kaynak": ["Kadikoy Magaza"], "hedef": ["Kadıköy Mağaza", "Ankara Merkez"], "esik": 0.6})
        assert bl["eslesenSayisi"] == 1

    def test_grafik_pareto(self) -> None:
        g = analiz.grafik("pareto", "Pareto Ornek", {"etiketler": ["A", "B", "C"], "degerler": [50, 30, 20]})
        assert base64.b64decode(g["icerikBase64"]).startswith(b"\x89PNG")


class TestOfisUretimVeOkuma:
    def test_excel_uret_ve_geri_oku(self) -> None:
        u = ofis_uret.excel_uret("Test Rapor", [{"ad": "Ozet", "kolonlar": ["Magaza", "Tutar"], "satirlar": [["M1", 100], ["M2", 250]], "toplamSatiri": True}])
        raw = base64.b64decode(u["icerikBase64"])
        assert raw.startswith(b"PK")
        oku = ofis_uret.dosya_oku(u["icerikBase64"], ".xlsx")
        assert oku["kolonlar"][0] == "Test Rapor"
        assert ["Magaza", "Tutar"] in oku["satirlar"]
        assert ["M1", "100"] in oku["satirlar"]

    def test_pdf_docx_pptx_uret(self) -> None:
        pdf = ofis_uret.pdf_uret("Test PDF", "Alt baslik", [{"etiket": "Toplam", "deger": "100 TL"}], [{"baslik": "Bolum 1", "metin": "Ornek metin"}])
        assert base64.b64decode(pdf["icerikBase64"]).startswith(b"%PDF")

        docx = ofis_uret.docx_uret("Test Word", "Alt baslik", [{"baslik": "Bolum", "metin": "Icerik", "kolonlar": ["A", "B"], "satirlar": [["1", "2"]]}])
        assert base64.b64decode(docx["icerikBase64"]).startswith(b"PK")

        pptx = ofis_uret.pptx_uret("Test Sunum", [{"baslik": "Slayt 1", "maddeler": ["Madde A", "Madde B"]}])
        assert base64.b64decode(pptx["icerikBase64"]).startswith(b"PK")
        assert pptx["slaytSayisi"] == 1

    def test_excel_fark(self) -> None:
        f = ofis_uret.excel_fark(
            [{"kod": "1", "ad": "A", "tutar": 10}, {"kod": "2", "ad": "B", "tutar": 20}],
            [{"kod": "1", "ad": "A", "tutar": 15}, {"kod": "3", "ad": "C", "tutar": 30}],
            "kod",
        )
        assert f["eklenen"] == ["3"]
        assert f["silinen"] == ["2"]
        assert f["degisenSayisi"] == 1

    def test_ofis_guvenlik_kontrolleri(self) -> None:
        # Bilinmeyen uzantı reddedilir
        with pytest.raises(ValueError, match="Desteklenmeyen"):
            ofis_uret.dosya_oku(base64.b64encode(b"abc").decode("ascii"), ".exe")

        # XML ENTITY / DOCTYPE reddedilir
        xxe = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x "1">]><foo>&x;</foo>'
        with pytest.raises(ValueError, match="DTD/ENTITY"):
            ofis_uret.dosya_oku(base64.b64encode(xxe.encode("utf-8")).decode("ascii"), ".xml")

        # Excel formül enjeksiyonu tek tırnakla kaçırılır
        u = ofis_uret.excel_uret("Formül Test", [{"ad": "S1", "kolonlar": ["Deger"], "satirlar": [["=1+1"], ["+SUM(A1:A2)"]]}])
        oku = ofis_uret.dosya_oku(u["icerikBase64"], ".xlsx")
        assert ["'=1+1"] in oku["satirlar"]
        assert ["'+SUM(A1:A2)"] in oku["satirlar"]

"""SGK iş göremezlik raporu okuyucusu: UYDURMA veriyle (gerçek kişi verisi teste girmez)."""
import pytest
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from isci.sgk_rapor import oku, rapor_metin_coz


def _pdf(yol, raporlar, uzun_takip=True):
    c = canvas.Canvas(str(yol), pagesize=A4)
    for r in raporlar:
        c.drawString(60, 800, "IS GOREMEZLIK RAPORU")
        satir = [
            ("TC Kimlik No:", r["tc"]), ("Ad Soyad:", r["ad"]), ("Rapor Takip No:", r["takip"]), ("Rapor Sira No:", r["sira"]),
            ("Tesis Kodu:", "12345678"), ("Brans Kodu:", "2600"), ("Poliklinik Tarihi:", r["bas"]), ("Ekrana Dustugu Tarih:", r["bas"]),
            ("Vaka:", "HASTALIK"), ("Rapor Durumu:", "CALISIR"), ("Hastane Yatis Tarihi:", "0001-01-01"), ("Hastane Cikis Tarihi:", "0001-01-01"),
            ("Ayakta Baslama Tarihi:", r["bas"]), ("Ayakta Bitis Tarihi:", r["bit"]),
        ]
        y = 770
        for e, d in satir:
            c.drawString(60, y, e); c.drawString(240, y, str(d)); y -= 18
        c.showPage()
    c.save()


R = {"tc": "10000000146", "ad": "PERSONEL ORNEK", "takip": "100000000000001234", "sira": 1, "bas": "2026-11-03", "bit": "2026-11-09"}


def test_metin_katmanli_pdf(tmp_path):
    _pdf(tmp_path / "a.pdf", [R])
    s = oku(str(tmp_path / "a.pdf"))
    assert s["durum"] == "METIN" and len(s["raporlar"]) == 1
    r = s["raporlar"][0]
    assert (r["tc"], r["takip_no"], r["sira_no"], r["ad_soyad"]) == ("10000000146", "100000000000001234", 1, "PERSONEL ORNEK")
    assert (r["ayakta_baslama"], r["ayakta_bitis"], r["vaka"], r["rapor_durumu"]) == ("2026-11-03", "2026-11-09", "HASTALIK", "CALISIR")
    assert r["hastane_yatis"] is None and r["hastane_cikis"] is None      # 0001-01-01 boş


def test_birden_cok_rapor_ayni_dosyada(tmp_path):
    _pdf(tmp_path / "b.pdf", [R, {**R, "takip": "100000000000005678", "sira": 2}])
    assert [r["sira_no"] for r in oku(str(tmp_path / "b.pdf"))["raporlar"]] == [1, 2]


def test_alt_satira_kayan_deger_birlesir():
    metin = "IS GOREMEZLIK RAPORU\nTC Kimlik No: 10000000146 Ad Soyad: AD\nSOYAD\nRapor Takip No: 100000000000001\n234\nRapor Sira No: 1\nAyakta Baslama\nTarihi:\n2026-11-03 Ayakta Bitis Tarihi: 2026-11-09"
    r = rapor_metin_coz(metin)
    assert r["takip_no"] == "100000000000001234" and r["ad_soyad"] == "AD SOYAD" and r["ayakta_baslama"] == "2026-11-03"


def test_turkce_etiket_ve_gg_aa_yyyy():
    r = rapor_metin_coz("TC Kimlik No: 10000000146 Rapor Takip No: 12345 Rapor Sıra No: 2 Ayakta Başlama Tarihi: 03.11.2026 Ayakta Bitiş Tarihi: 09.11.2026")
    assert r["sira_no"] == 2 and r["ayakta_baslama"] == "2026-11-03" and r["ayakta_bitis"] == "2026-11-09"


def test_tanimayan_dosya(tmp_path):
    c = canvas.Canvas(str(tmp_path / "x.pdf")); c.drawString(50, 800, "Baska bir belge, hicbir rapor alani yok burada."); c.save()
    assert oku(str(tmp_path / "x.pdf"))["durum"] == "TANINMADI"


def test_metinsiz_pdf_ocr_yoksa_hata_degil(tmp_path, monkeypatch):
    c = canvas.Canvas(str(tmp_path / "t.pdf")); c.showPage(); c.save()
    monkeypatch.setattr("isci.sgk_rapor._ocr", lambda p: None)
    assert oku(str(tmp_path / "t.pdf"))["durum"] == "OCR_YOK"

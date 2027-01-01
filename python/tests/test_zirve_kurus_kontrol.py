"""Kurgusal kayıtlarla salt okunur karşılaştırmanın eşleşme güvenliği."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from zirve_kurus_kontrol import eslestir


def test_kaynak_satir_ikinci_kez_kullanilmaz():
    row = {"Adı Soyadı": "Personel A", "Net Ücret": "1234.56"}
    item = {"Ad Soyad": "PERSONEL A", "Zirve-Net": "1.234,56"}
    matched, ambiguous = eslestir([row], [item, dict(item)])
    assert matched == [(item, row)]
    assert ambiguous == 1


def test_birden_fazla_kaynak_satiri_arasindan_tahmin_yapilmaz():
    row = {"Adı Soyadı": "Personel A", "Net Ücret": "1234.56"}
    matched, ambiguous = eslestir([row, dict(row)], [{"Ad Soyad": "Personel A", "Zirve-Net": "1234.56"}])
    assert matched == []
    assert ambiguous == 1


def test_bosluk_yazim_farki_eslesir_ama_bulunamayan_satir_hata_sayilir():
    row = {"Adı Soyadı": "  PERSONEL   A ", "Net Ücret": "1234.56"}
    item = {"Ad Soyad": "Personel A", "Zirve-Net": "1234.56"}
    matched, ambiguous = eslestir([row], [item, {"Ad Soyad": "Personel B", "Zirve-Net": "1234.56"}])
    assert matched == [(item, row)]
    assert ambiguous == 1

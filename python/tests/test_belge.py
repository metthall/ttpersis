"""Belge yöntemleri: varsayılan şablonlar, doldurma (StrictUndefined), alan listesi, PDF birleştir/böl."""
import pytest
from docx import Document

from isci.belge import _araliklar, belge_alanlar, belge_doldur, pdf_birlestir, pdf_bilgi, pdf_bol, varsayilan_sablonlar

VERI = {
    "bugun": "03.12.2026",
    "firma": {"unvan": "Acme & Ortakları Ltd.", "adres": "Deneme Cad. 1", "vergi_dairesi": "Kadıköy", "vergi_no": "1234567890"},
    "sube": {"ad": "Merkez", "sicil": "2 4772 07 07 1234567 034 24 94 000"},
    "personel": {"sicil": 1, "ad_soyad": "Ayşe Çelik", "tc": "10000000146", "dogum_tarihi": "01.01.1990", "adres": "Ev",
                 "gorev": "Usta", "ise_giris": "01.01.2025", "ucret_turu": "net", "ucret": "40.000,00",
                 "ucret_yazi": "kırk bin Türk lirası", "iban": "TR33 0006 1005 1978 6457 8413 26"},
    "izin": {"tur": "Yıllık", "baslangic": "01.06.2026", "bitis": "05.06.2026", "gun": 5, "ise_donus": "08.06.2026", "aciklama": ""},
    "avans": {"tarih": "10.03.2026", "tutar": "5.000,00", "tutar_yazi": "beş bin Türk lirası", "kesinti_ayi": "Mart 2026", "aciklama": ""},
    "cikis": {"tarih": "15.12.2026", "neden": "işveren feshi", "kod": "04", "kidem": "1,00", "ihbar": "2,00", "izin_ucreti": "3,00",
              "toplam": "6,00", "toplam_yazi": "altı Türk lirası", "ihbar_gun": 56},
    "icra": {"daire": "İstanbul 1. İcra", "dosya_no": "2026/100", "alacakli": "ABC Finans", "sira": 1,
             "teblig_tarihi": "01.11.2026", "toplam_borc": "10.000,00", "iban": "TR33 0006 1005 1978 6457 8413 26"},
    "arabuluculuk": {"arabulucu": "Av. Can Ak", "dosya_no": "2026/45", "basvuru_tarihi": "01.11.2026",
                     "toplanti_tarihi": "20.11.2026", "durum": "ANLAŞMA", "bordro_donemi": "2026-10",
                     "ucret_payi": "1/1 İşveren", "ucret": "15.000,00",
                     "anlasma_tarihi": "21.11.2026",
                     "anlasma_tutar": "50.000,00", "anlasma_tutar_yazi": "elli bin Türk lirası",
                     "kalemler_ozet": "Kıdem Tazminatı: 50.000,00 TL",
                     "vadeler_ozet": "30.11.2026: 50.000,00 TL",
                     "odeme_vadesi": "30.11.2026", "odeme_tarihi": "", "aciklama": ""},
}


def metin(yol):
    return "\n".join(p.text for p in Document(yol).paragraphs)


def test_varsayilan_sablonlar_dolar(tmp_path):
    liste = varsayilan_sablonlar(str(tmp_path / "s"))
    assert len(liste) == 7
    for s in liste:
        a = belge_alanlar(s["yol"])
        assert a["hata"] is None and "personel" in a["degiskenler"]
        r = belge_doldur(s["yol"], VERI, str(tmp_path / "c" / s["dosya"]))
        t = metin(r["docx"])
        assert "{{" not in t and "Ayşe Çelik" in t
    assert "Acme & Ortakları Ltd." in metin(str(tmp_path / "c" / "is_sozlesmesi.docx"))
    assert "TR33 0006" in metin(str(tmp_path / "c" / "is_sozlesmesi.docx"))


def test_eksik_veri_hata(tmp_path):
    s = varsayilan_sablonlar(str(tmp_path))[1]  # izin formu
    with pytest.raises(ValueError, match="izin"):
        belge_doldur(s["yol"], {k: v for k, v in VERI.items() if k != "izin"}, str(tmp_path / "x.docx"))


def _pdf(yol, sayfa):
    from pypdf import PdfWriter
    w = PdfWriter()
    for _ in range(sayfa):
        w.add_blank_page(width=200, height=200)
    with open(yol, "wb") as f:
        w.write(f)
    return str(yol)


def test_pdf_birlestir_bol(tmp_path):
    a, b = _pdf(tmp_path / "a.pdf", 2), _pdf(tmp_path / "b.pdf", 3)
    r = pdf_birlestir([a, b], str(tmp_path / "t.pdf"))
    assert r["sayfa"] == 5 and pdf_bilgi(r["pdf"])["sayfa"] == 5
    d = pdf_bol(r["pdf"], str(tmp_path / "bol"), "1-2, 4-")["dosyalar"]
    assert [pdf_bilgi(x)["sayfa"] for x in d] == [2, 2]
    assert len(pdf_bol(r["pdf"], str(tmp_path / "bol2"))["dosyalar"]) == 5
    assert _araliklar("3", 5) == [[3]]
    with pytest.raises(ValueError):
        _araliklar("4-9", 5)

"""Belge Stüdyosu: TipTap JSON → Word şablonu (docxtpl ile doldurulabilir)."""
import pytest
from docx import Document

from isci.belge import belge_doldur, belge_studyo

BELGE = {"type": "doc", "content": [
    {"type": "heading", "attrs": {"level": 1, "textAlign": "center"}, "content": [{"type": "text", "text": "HİZMET BELGESİ"}]},
    {"type": "paragraph", "content": [
        {"type": "text", "text": "Sayın "}, {"type": "alan", "attrs": {"ad": "personel.ad_soyad"}},
        {"type": "text", "text": ", ", "marks": [{"type": "bold"}]}, {"type": "text", "text": "{{ kaçak }} metin"}]},
    {"type": "bulletList", "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "alan", "attrs": {"ad": "firma.unvan"}}]}]}]},
    {"type": "table", "content": [{"type": "tableRow", "content": [
        {"type": "tableHeader", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Ücret"}]}]},
        {"type": "tableCell", "content": [{"type": "paragraph", "content": [{"type": "alan", "attrs": {"ad": "personel.ucret"}}]}]}]}]},
]}


def test_olustur_ve_doldur(tmp_path):
    cikti = str(tmp_path / "s.docx")
    s = belge_studyo(BELGE, cikti, {"kenarMm": 25})
    assert s["hata"] is None
    assert set(s["degiskenler"]) == {"personel", "firma"}
    d = Document(cikti)
    assert d.sections[0].page_width.mm == pytest.approx(210, abs=0.5)
    veri = {"personel": {"ad_soyad": "Ayşe Örnek", "ucret": "40.000,00"}, "firma": {"unvan": "Deneme A.Ş.", "logo_yolu": ""}}
    hedef = str(tmp_path / "o.docx")
    belge_doldur(cikti, veri, hedef)
    metin = "\n".join(p.text for p in Document(hedef).paragraphs)
    assert "Sayın Ayşe Örnek" in metin and "Deneme A.Ş." in metin
    assert "{{ kaçak }} metin" in metin          # kullanıcı metnindeki süslü parantez şablon olarak yorumlanmaz
    assert Document(hedef).tables[0].cell(0, 1).text == "40.000,00"


def test_gecersiz_alan_adi(tmp_path):
    kotu = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "alan", "attrs": {"ad": "x }} {% import os"}}]}]}
    with pytest.raises(ValueError):
        belge_studyo(kotu, str(tmp_path / "k.docx"))


def test_sayfa_sinirlari(tmp_path):
    with pytest.raises(ValueError):
        belge_studyo(BELGE, str(tmp_path / "k.docx"), {"kenarMm": 2})

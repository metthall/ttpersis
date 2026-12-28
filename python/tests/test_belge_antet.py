"""Marka kiti anteti: boş üstbilgi/altbilgiye logo ve metin eklenir; şablonun kendi anteti korunur."""
import struct
import zlib

from docx import Document

from isci.belge import belge_doldur


def _png(yol):
    def parca(ad, veri):
        return struct.pack(">I", len(veri)) + ad + veri + struct.pack(">I", zlib.crc32(ad + veri))

    ham = b"".join(b"\x00" + b"\x1e\x5b\x84" * 8 for _ in range(4))
    yol.write_bytes(b"\x89PNG\r\n\x1a\n" + parca(b"IHDR", struct.pack(">IIBBBBB", 8, 4, 8, 2, 0, 0, 0))
                    + parca(b"IDAT", zlib.compress(ham)) + parca(b"IEND", b""))
    return str(yol)


def _sablon(yol, metin, ustbilgi=None):
    d = Document()
    d.add_paragraph(metin)
    if ustbilgi:
        s = d.sections[0]
        s.header.is_linked_to_previous = False
        s.header.paragraphs[0].text = ustbilgi
    d.save(str(yol))
    return str(yol)


def _doldur(tmp_path, sablon, **firma):
    veri = {"firma": {"unvan": "Örnek Ltd.", "alt_bilgi": "", "logo_yolu": "", **firma}}
    return Document(belge_doldur(sablon, veri, str(tmp_path / "cikti.docx"))["docx"])


def _resim(bolum):
    return len(bolum._element.xpath(".//w:drawing"))


def test_bos_antet_doldurulur(tmp_path):
    d = _doldur(tmp_path, _sablon(tmp_path / "s.docx", "{{ firma.unvan }}"),
                logo_yolu=_png(tmp_path / "l.png"), alt_bilgi="Adres · Tel")
    assert d.paragraphs[0].text == "Örnek Ltd."
    assert _resim(d.sections[0].header) == 1
    assert d.sections[0].footer.paragraphs[0].text == "Adres · Tel"


def test_sablonun_kendi_anteti_korunur(tmp_path):
    d = _doldur(tmp_path, _sablon(tmp_path / "s.docx", "metin", ustbilgi="KENDİ ANTET"), logo_yolu=_png(tmp_path / "l.png"))
    assert d.sections[0].header.paragraphs[0].text == "KENDİ ANTET"
    assert _resim(d.sections[0].header) == 0


def test_logo_degiskeni_kullanilirsa_ustbilgiye_eklenmez(tmp_path):
    d = _doldur(tmp_path, _sablon(tmp_path / "s.docx", "{{ firma.logo }}"), logo_yolu=_png(tmp_path / "l.png"))
    assert len(d.element.body.xpath(".//w:drawing")) == 1
    assert _resim(d.sections[0].header) == 0


def test_marka_yoksa_degisiklik_yok(tmp_path):
    d = _doldur(tmp_path, _sablon(tmp_path / "s.docx", "[{{ firma.logo }}]"))
    assert d.paragraphs[0].text == "[]"
    assert d.sections[0].header.is_linked_to_previous


def test_izin_form_no(tmp_path):
    """Şablonda alan yoksa numara ilk satıra yazılır; varsa yalnız şablondaki yerinde durur."""
    def doldur(metin, form_no):
        veri = {"firma": {"unvan": "Örnek Ltd."}, "izin": {"form_no": form_no}}
        return [p.text for p in Document(belge_doldur(_sablon(tmp_path / "s.docx", metin), veri, str(tmp_path / "c.docx"))["docx"]).paragraphs]

    assert doldur("İzin formu", "FRM-YI-8001-00001") == ["Form no: FRM-YI-8001-00001", "İzin formu"]
    assert doldur("No {{ izin.form_no }}", "FRM-AI-8001-00002") == ["No FRM-AI-8001-00002"]
    assert doldur("İzin formu", "") == ["İzin formu"]

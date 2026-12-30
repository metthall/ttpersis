"""Belge Okuyucu dosya okuyucusu: UYDURMA veriyle."""
import matplotlib
import pytest
from openpyxl import Workbook
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from isci.belge_oku import oku

YAZI = str(Path(matplotlib.get_data_path()) / "fonts" / "ttf" / "DejaVuSans.ttf")
pdfmetrics.registerFont(TTFont("DV", YAZI))


def _pdf(yol, satirlar):
    c = canvas.Canvas(str(yol))
    c.setFont("DV", 11)
    for y, parcalar in satirlar:
        for x, m in parcalar:
            c.drawString(x, y, m)
    c.save()


def test_excel_tum_sayfalar_ve_tipler(tmp_path):
    import datetime as dt
    wb = Workbook()
    wb.active.title = "Izin"
    wb.active.append([])
    wb.active.append(["Sicil", "Başlangıç", "Gün"])
    wb.active.append(["0012", dt.date(2026, 12, 1), 3])
    wb.create_sheet("Boş")
    wb.save(tmp_path / "a.xlsx")
    s = oku(str(tmp_path / "a.xlsx"), str(tmp_path))["sayfalar"]
    assert [x["ad"] for x in s] == ["Izin"]                      # boş sayfa gelmez
    assert s[0]["satirlar"] == [{"no": 2, "h": ["Sicil", "Başlangıç", "Gün"]}, {"no": 3, "h": ["0012", "2026-12-01", 3]}]


@pytest.mark.parametrize("ayrac,kod", [(";", "cp1254"), (",", "utf-8"), ("\t", "utf-8-sig")])
def test_csv_ayrac_ve_kodlama(tmp_path, ayrac, kod):
    (tmp_path / "a.csv").write_bytes(f'Sicil{ayrac}Açıklama{ayrac}Tutar\n0012{ayrac}"şube, iş"{ayrac}"1.250,50"\n'.encode(kod))
    s = oku(str(tmp_path / "a.csv"), str(tmp_path))["sayfalar"][0]["satirlar"]
    assert s[1]["h"] == ["0012", "şube, iş", "1.250,50"]         # baştaki sıfır korunur


def test_pdf_sozcukleri_ve_yerleri(tmp_path):
    _pdf(tmp_path / "a.pdf", [(800, [(60, "İş Göremezlik Belgesi")]), (770, [(60, "Rapor Başlangıcı:"), (240, "01.12.2026")])])
    s = oku(str(tmp_path / "a.pdf"), str(tmp_path))["sayfalar"][0]
    k = {x["m"]: x for x in s["kelimeler"]}
    assert set(k) == {"İş", "Göremezlik", "Belgesi", "Rapor", "Başlangıcı:", "01.12.2026"}
    assert abs(k["01.12.2026"]["x0"] - 240) < 3 and abs(k["Rapor"]["y0"] - k["01.12.2026"]["y0"]) < 2
    assert k["İş"]["y0"] < k["Rapor"]["y0"]                      # yukarıdan aşağı


def test_metinsiz_pdf_ve_resim_ocr_icin_png_olur(tmp_path):
    im = Image.new("RGB", (800, 300), "white")
    ImageDraw.Draw(im).text((40, 40), "Sicil No: 0012", font=ImageFont.truetype(YAZI, 28), fill="black")
    im.save(tmp_path / "t.png")
    im.save(tmp_path / "t.pdf")
    for ad in ("t.png", "t.pdf"):
        k = tmp_path / ad.replace(".", "_")
        k.mkdir()
        s = oku(str(tmp_path / ad), str(k))["sayfalar"]
        assert len(s) == 1 and "kelimeler" not in s[0] and Path(s[0]["resim"]).is_file() and s[0]["olcek"] > 0


def test_okunamayan_dosyalar_acik_hata_verir(tmp_path):
    for ad in ("a.pdf", "a.xlsx", "a.png"):
        (tmp_path / ad).write_bytes(b"bozuk")
        with pytest.raises(ValueError, match="açılamadı"):
            oku(str(tmp_path / ad), str(tmp_path))
    (tmp_path / "a.docx").write_bytes(b"x")
    with pytest.raises(ValueError, match="okunmaz"):
        oku(str(tmp_path / "a.docx"), str(tmp_path))

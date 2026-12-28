"""İşçi `excel.oku`: başlık satırı, tiplerin korunması, boş satırların atlanması."""
import datetime as dt
from pathlib import Path

import pytest
from openpyxl import Workbook

from isci.excel import oku


def test_oku(tmp_path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Liste"
    ws.append(["Rapor başlığı"])
    ws.append(["TC", None, "Tarih", "Saat", "Tutar"])
    ws.append([10000000146, "x", dt.datetime(2026, 11, 5), dt.time(4, 30), 1250.0, "fazla sütun"])
    ws.append([])
    ws.append(["  ", None, None, dt.timedelta(hours=30, minutes=15), 1.5])
    wb.create_sheet("İkinci")
    yol = tmp_path / "a.xlsx"
    wb.save(yol)

    s = oku(str(yol), "Liste", 2)
    assert s["sayfalar"] == ["Liste", "İkinci"]
    assert s["basliklar"] == ["TC", "Sütun B", "Tarih", "Saat", "Tutar", "Sütun F"]
    assert s["satirlar"][0] == {"no": 3, "h": [10000000146, "x", "2026-11-05", "4:30", 1250, "fazla sütun"]}
    assert s["satirlar"][1] == {"no": 5, "h": [None, None, None, "30:15", 1.5, None]}
    assert oku(str(yol), "İkinci")["satirlar"] == []


@pytest.mark.parametrize("ad", ["liste.ods", "liste.xls"])
def test_eski_excel_ve_libreoffice(ad):
    yol = Path(__file__).parents[2] / "apps/server/test/veri" / ad
    k = oku(str(yol))
    assert k["basliklar"] == ["Sicil", "Ad", "Tarih", "Tutar"]
    assert [s["h"] for s in k["satirlar"]] == [["0012", "Personel A", "2026-11-02", 1250.5], ["0013", "Personel B", "2026-11-03", 900]]


def test_bozuk_ods(tmp_path):
    p = tmp_path / "a.ods"
    p.write_bytes(b"x")
    with pytest.raises(ValueError, match="açılamadı"):
        oku(str(p))

import isci  # noqa: F401
from isci.yontemler import YONTEMLER


def test_csv_ve_xlsx(tmp_path):
    c = tmp_path / "a.csv"
    c.write_text("Ad;Tutar;Tutar\nPersonel A;100;5\n;;\nPersonel B;200;6\n", encoding="utf-8")
    r = YONTEMLER["tablo.oku"](str(c))
    s = r["sayfalar"][0]
    assert s["basliklar"] == ["Ad", "Tutar", "Tutar (2)"] and len(s["satirlar"]) == 2
    from openpyxl import Workbook

    wb = Workbook(); ws = wb.active; ws.title = "Ocak"; ws.append(["Ad", "Net"]); ws.append(["Personel A", 28075.5]); ws.append(["Personel B", 3000.0])
    wb.create_sheet("Boş")
    x = tmp_path / "b.xlsx"; wb.save(x)
    r = YONTEMLER["tablo.oku"](str(x))
    assert [s["ad"] for s in r["sayfalar"]] == ["Ocak"] and r["sayfalar"][0]["satirlar"] == [["Personel A", 28075.5], ["Personel B", 3000]]

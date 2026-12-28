"""Python işçisinin stdio JSON-RPC protokolü."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]


@pytest.fixture()
def isci():
    p = subprocess.Popen([sys.executable, "-m", "isci"], cwd=KOK, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, encoding="utf-8")

    def cagir(istek: dict) -> dict:
        p.stdin.write(json.dumps(istek, ensure_ascii=False) + "\n")
        p.stdin.flush()
        return json.loads(p.stdout.readline())

    yield cagir
    p.stdin.close()
    p.wait(timeout=10)


def test_ping(isci):
    r = isci({"id": 1, "yontem": "ping"})
    assert r["id"] == 1 and "excel.ozet" in r["sonuc"]["yontemler"]


def test_hata_doner_isci_ayakta_kalir(isci):
    r = isci({"id": 2, "yontem": "_test.hata", "parametre": {"mesaj": "çğü"}})
    assert r == {"id": 2, "hata": {"tur": "ValueError", "mesaj": "çğü"}}
    assert isci({"id": 3, "yontem": "yok"})["hata"]["tur"] == "LookupError"
    assert isci({"id": 4, "yontem": "ping"})["id"] == 4


def test_excel_ozet(isci, tmp_path):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.title = "Personel"
    ws.append(["Adı", "Ücret"])
    ws.append(["A", 28076])
    ws.append(["B", 30182])
    yol = tmp_path / "ornek.xlsx"
    wb.save(yol)
    r = isci({"id": 5, "yontem": "excel.ozet", "parametre": {"yol": str(yol), "ornek_satir": 1}})["sonuc"]
    assert r["sayfalar"] == [{"ad": "Personel", "sutunlar": ["Adı", "Ücret"], "satir_sayisi": 2, "ornek": [["A", 28076]]}]


def test_betik_takma_ad_ve_yaz():
    pytest.importorskip("matplotlib")
    sys.path.insert(0, str(KOK))
    from isci.betik import calistir

    k = [{"ad": "Maaş", "takma": "m", "basliklar": ["Ad", "Net"], "satirlar": [["A", 10], ["B", 20]]}]
    r = calistir('t = veri["m"].copy()\nt["Net"] = t["Net"] * 2\nyaz["Hedef"] = t\nsonuc = t', k, "Maaş")
    assert r["hata"] is None
    assert [y["ad"] for y in r["yazimlar"]] == ["Hedef"]
    assert r["yazimlar"][0]["satirlar"] == [["A", 20], ["B", 40]]
    assert veri_ayni(r)


def veri_ayni(r):
    return r["tablolar"][0]["ad"] == "sonuc"


def test_betik_bicimle():
    sys.path.insert(0, str(KOK))
    from isci.betik import bicimle

    r = bicimle("x=[1,2,3]\nif x :\n  print( 'a' )\n")
    assert r["hata"] is None and r["kod"] == 'x = [1, 2, 3]\nif x:\n    print("a")\n'
    assert bicimle("x=[1,2,3]\nprint('a')\n", tirnak_duzenle=False)["kod"].endswith("print('a')\n")
    r = bicimle("def (:\n")
    assert r["hata"] and r["kod"] == "def (:\n"

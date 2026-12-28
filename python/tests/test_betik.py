import base64

import isci  # noqa: F401
from isci.yontemler import YONTEMLER

KAYNAK = [{"ad": "Maas.Sayfa1", "basliklar": ["Firma", "Odenecek"], "satirlar": [["A", 100], ["A", 50], ["B", 30]]}]


def test_betik_sonuc_ve_grafik():
    kod = "s = maas.groupby('Firma', as_index=False)['Odenecek'].sum()\nsonuc = s\nplt.bar(s['Firma'], s['Odenecek'])\nprint('tamam')"
    r = YONTEMLER["betik.calistir"](kod, KAYNAK, "Maas.Sayfa1")
    assert r["hata"] is None and "tamam" in r["stdout"]
    assert r["tablolar"][0]["ad"] == "sonuc" and r["tablolar"][0]["satirlar"] == [["A", 150], ["B", 30]]
    assert base64.b64decode(r["grafikler"][0])[:4] == b"\x89PNG"


def test_betik_hata_dondurur():
    r = YONTEMLER["betik.calistir"]("1/0", KAYNAK, None)
    assert r["hata"] and "ZeroDivisionError" in r["hata"]


def test_betik_coklu_cikti():
    r = YONTEMLER["betik.calistir"]("cikti['ozet'] = maas.describe().reset_index()\ncikti['ham'] = maas", KAYNAK, "Maas.Sayfa1")
    assert [t["ad"] for t in r["tablolar"]] == ["ozet", "ham"]

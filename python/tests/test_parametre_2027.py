from datetime import date

import pytest

from bordro import BordroGirdi, D, hesapla, parametre
from bordro.cikis import kidem_tazminati
from bordro.parametreler import istisna_limiti, kidem_tavani


def test_2027_asgari_ucret():
    p = parametre(2027, 1)
    assert p.asgari_brut == D("42966.00")
    assert p.sgk_tavan == D("386694.00")
    assert [d[0] for d in p.gv_dilimleri[:-1]] == list(map(D, (240000, 500000, 1900000, 6700000)))
    for ay in range(1, 13):
        s = hesapla(BordroGirdi(2027, ay, D("42966"), tahakkuk_sekli="BRÜT",
                              au_devir_matrah=p.asgari_gv_matrahi * (ay - 1),
                              devir_matrah=p.asgari_gv_matrahi * (ay - 1)))
        assert s.net_odenecek == D("36521.10")
        assert s.isci_sgk == D("6015.24")
        assert s.isci_issizlik == D("429.66")


def test_kidem_acik_ve_eski_yil_korunur():
    assert kidem_tavani(2026, 12) == D("73729.87")
    for ay in (1, 7, 12):
        with pytest.raises(LookupError, match="açıklanmadı"):
            kidem_tavani(2027, ay)
    with pytest.raises(LookupError, match="açıklanmadı"):
        kidem_tazminati(date(2020, 1, 1), date(2027, 1, 1), D("50000"))


def test_istisnalar_eski_yildan_tasinmaz():
    assert istisna_limiti("YOL", 2027, 1, is_gunu=20).gv == D(4000)
    for tur, kw in (("YEMEK", {"is_gunu": 20}), ("ÇOCUK", {"cocuk": 1}), ("AİLE", {"evli": True})):
        with pytest.raises(LookupError, match="doğrulanmadı"):
            istisna_limiti(tur, 2027, 1, **kw)

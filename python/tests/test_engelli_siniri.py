"""Kurgusal tutarlarla Zirve uyumlu engellilik indirimi sınırları."""
from dataclasses import replace

import pytest

from bordro import BordroGirdi, D, hesapla


def girdi(**ek):
    alanlar = dict(yil=2026, ay=12, ucret=D("42000"), tahakkuk_sekli="BRÜT",
                   devir_matrah=D("750000"), au_devir_matrah=D("308830.50"),
                   engelli_derece=1)
    alanlar.update(ek)
    return BordroGirdi(**alanlar)


def test_asgari_matrahi_asan_kisimla_sinirlanir():
    s = hesapla(girdi())
    assert s.vergi_indirimi == D("7624.50")
    assert s.gv_matrahi == D("28075.50")
    assert s.gelir_vergisi == D("7580.39")
    assert s.asgari_istisna == D("5615.10")
    assert s.net_odenecek == D("33666.63")
    assert s.devir_matrah_sonra == D("778075.50")


@pytest.mark.parametrize("brut,indirim", [("33000", "0"), ("33030", "0"), ("33030.01", "0.01")])
def test_asgari_sinirinin_alti_esiti_ve_bir_kurus_ustu(brut, indirim):
    s = hesapla(girdi(ucret=D(brut)))
    assert s.vergi_indirimi == D(indirim)
    assert s.gv_matrahi >= 0


@pytest.mark.parametrize("derece,tutar", [(1, "12000"), (2, "7000"), (3, "3000")])
def test_yeterli_matrahta_tam_indirim(derece, tutar):
    assert hesapla(girdi(ucret=D("60000"), engelli_derece=derece)).vergi_indirimi == D(tutar)


def test_asgari_istisna_kapaliyken_asgari_taban_yok():
    s = hesapla(girdi(asgari_istisna_uygula=False))
    assert s.vergi_indirimi == D("12000")
    assert s.gv_matrahi == D("23700")
    assert s.asgari_istisna == 0


def test_parametre_bordro_yilindan_alinir():
    s = hesapla(girdi(yil=2025, ucret=D("30000")))
    assert s.vergi_indirimi == D("3395.33")
    assert s.gv_matrahi == D("22104.67")


@pytest.mark.parametrize("tavan", ["0", "100"])
def test_ay_ici_kalan_istisna_tavani_tam_aylik_matrah_tabanini_degistirmez(tavan):
    s = hesapla(girdi(asgari_istisna_tavani=D(tavan)))
    assert s.vergi_indirimi == D("7624.50")
    assert s.asgari_istisna == D(tavan)


def test_normal_grupta_engelli_yakini_icin_de_ayni_indirim():
    g = girdi()
    assert hesapla(g).vergi_indirimi == hesapla(replace(g, grup="ENGELLİ")).vergi_indirimi


def test_net_brutlestirme_ve_primler_degismez():
    g = girdi(ucret=D("31000"), tahakkuk_sekli="NET")
    s, normal = hesapla(g), hesapla(replace(g, engelli_derece=None))
    assert s.aylik_brut == normal.aylik_brut
    assert s.isci_sgk == normal.isci_sgk
    assert s.isci_issizlik == normal.isci_issizlik
    assert s.damga == normal.damga
    assert s.net_odenecek > normal.net_odenecek


@pytest.mark.parametrize("grup", ["KAPICI", "ÇIRAK"])
def test_gv_olmayan_gruplarda_indirim_yok(grup):
    s = hesapla(girdi(grup=grup))
    assert s.vergi_indirimi == s.gv_matrahi == s.gelir_vergisi == 0

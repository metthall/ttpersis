"""SGK devrinde net ücret korunur; tüm girdiler kurgusaldır."""
from dataclasses import replace

import pytest

from bordro import BordroGirdi, D, Odeme, SgkDevirKalemi, hesapla, parametre, r2


def girdi(**ek):
    g = BordroGirdi(
        yil=2026, ay=12, ucret=D("47413.29"), devir_matrah=D("1754321.12"),
        au_devir_matrah=D("308830.50"), sair_kesinti=D("789.12"),
        odemeler=(Odeme("EK ÖDEME", D("1234.56")),),
        sgk_devir=(SgkDevirKalemi(2026, 10, D("4321.09")), SgkDevirKalemi(2026, 11, D("8765.43"))),
    )
    return replace(g, **ek)


def test_net_maas_ve_ek_odeme_devreden_primle_birlikte_korunur():
    g = girdi()
    s = hesapla(g)
    assert s.net_odenecek == g.ucret + g.odemeler[0].tutar - g.sair_kesinti
    assert s.sgk_devir_kullanilan == D("13086.52")
    assert s.sgk_devir_kalan == ()
    assert s.brut_toplam > hesapla(replace(g, sgk_devir=())).brut_toplam
    assert g.sgk_devir[0].tutar == D("4321.09")


def test_tavana_dolarken_brut_ile_kullanilan_devir_birlikte_cozulur():
    p = replace(parametre(2026, 12), sgk_tavan=D("100000"))
    g = girdi(sgk_devir=(SgkDevirKalemi(2026, 11, D("56789.12")),))
    s = hesapla(g, p)
    assert s.net_odenecek == g.ucret + g.odemeler[0].tutar - g.sair_kesinti
    assert s.sgk_matrahi == p.sgk_tavan
    assert s.sgk_devir_kullanilan == p.sgk_tavan - s.brut_toplam
    assert s.sgk_devir_kalan == (SgkDevirKalemi(2026, 11, g.sgk_devir[0].tutar - s.sgk_devir_kullanilan),)


def test_kismi_gun_ve_fazla_mesaide_net_korunur():
    g = girdi(prim_gunu=17, fm1_saat=D("6.5"))
    s = hesapla(g)
    hedef = r2(g.ucret * D(17) / 30) + r2(g.ucret / 225 * g.fm1_saat * D("1.5")) + g.odemeler[0].tutar - g.sair_kesinti
    assert abs(s.net_odenecek - hedef) <= D("0.01")
    assert s.sgk_devir_kullanilan > 0


def test_brut_ucret_sabit_kalir_devir_primde_kullanilir():
    g = girdi(tahakkuk_sekli="BRÜT", odemeler=())
    s = hesapla(g)
    eski = hesapla(replace(g, sgk_devir=()))
    assert s.brut_toplam == eski.brut_toplam == g.ucret
    assert s.sgk_matrahi == s.brut_toplam + s.sgk_devir_kullanilan
    assert s.net_odenecek < eski.net_odenecek


def test_suresi_dolmus_ve_ayni_ay_bakiyesi_brutlestirmeye_girmez():
    g = girdi(sgk_devir=(SgkDevirKalemi(2026, 9, D("6543.21")), SgkDevirKalemi(2026, 12, D("8765.43"))))
    s = hesapla(g)
    assert s.net_odenecek == hesapla(replace(g, sgk_devir=())).net_odenecek
    assert s.sgk_devir_kullanilan == 0
    assert s.sgk_devir_kalan == (g.sgk_devir[1],)


def test_ilk_net_kalemden_onceki_negatif_taban_devir_yukunu_yok_saymaz():
    g = girdi(ucret=D(0))
    s = hesapla(g)
    assert abs(s.net_odenecek - (g.odemeler[0].tutar - g.sair_kesinti)) <= D("0.01")
    assert s.sgk_devir_kullanilan > 0


def test_yeni_bakiye_ve_yil_gecisi_kaynak_donemle_korunur():
    p = replace(parametre(2026, 12), sgk_tavan=D("100000"))
    g = girdi(ucret=D("90000"), tahakkuk_sekli="BRÜT", sgk_devir=(), odemeler=(Odeme("İKRAMİYE", D("40000"), brut_mu=True, sgk_devir_uygun=True),))
    s = hesapla(g, p)
    assert s.sgk_devir_yeni == D("30000")
    ocak = hesapla(replace(g, yil=2027, ay=1, ucret=D("85000"), odemeler=(), sgk_devir=s.sgk_devir_kalan), p)
    assert ocak.sgk_devir_kullanilan == D("15000")
    assert ocak.sgk_devir_kalan == (SgkDevirKalemi(2026, 12, D("15000")),)


@pytest.mark.parametrize("k", [SgkDevirKalemi(2027, 1, D(1)), SgkDevirKalemi(2026, 13, D(1)), SgkDevirKalemi(2026, 11, D(-1))])
def test_gecersiz_bakiye_reddedilir(k):
    with pytest.raises(ValueError, match="Geçersiz SGK devir"):
        hesapla(girdi(sgk_devir=(k,)))


@pytest.mark.parametrize("limit", ["100", "2000", "5000"])
def test_sifir_maasta_ilk_istisnali_net_odeme_devir_yukunu_karsilar(limit):
    g = girdi(ucret=D(0), sair_kesinti=D(0), sgk_devir=(SgkDevirKalemi(2026, 11, D("8765.43")),),
              odemeler=(Odeme("İSTİSNALI ÖDEME", D("1234.56"), sgk_istisna=D(limit), gv_istisna=D(limit), damga_istisna=D(limit)),))
    assert hesapla(g).net_odenecek == D("1234.56")

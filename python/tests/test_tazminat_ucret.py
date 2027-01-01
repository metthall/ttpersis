from decimal import Decimal as D
from bordro.cikis import tazminat_ucret_bilesenleri


def test_uygun_ay_boleni_ve_sinir():
    primler = [(D('999.99'), True), (D('1000'), True), (D('2000'), True), (D('3000.01'), True), (D('9000'), False)]
    s = tazminat_ucret_bilesenleri(D('40000'), D('5000'), primler, True)
    assert s == {'ay_sayisi': 2, 'ortalama': D('2500.01'), 'giydirilmis': D('47500.01')}


def test_satis_disinda_prim_eklenmez():
    s = tazminat_ucret_bilesenleri(D('40000'), D('5000'), [(D('2000'), True)], False)
    assert s['ortalama'] == 0
    assert s['giydirilmis'] == D('45000')

"""Altın küme testleri: motoru Zirve'nin 2026 çıktısına (data/TZ2026.xlsx, 7.126 satır) karşı ölçer.

Her kural için alt eşik vardır (ölçülen oranın biraz altı). Eşik düşerse bir kural bozulmuştur;
oran yükselirse eşiği yukarı çekin. Veri dosyası kişisel veri içerdiği için repoda yoktur -> yoksa atlanır.
"""
from pathlib import Path

import pytest

from bordro.sinama import altin_kume, excel_yukle, kural_olcumleri, motor_olcumleri

VERI = Path(__file__).resolve().parents[2] / "data" / "TZ2026.xlsx"

pytestmark = [
    pytest.mark.golden,
    pytest.mark.skipif(not VERI.exists(), reason="data/TZ2026.xlsx yok"),
]

# ölçüm adı -> asgari oran (2026-12-02 ölçümü parantez içinde)
ESIKLER = {
    "bes_kesintisi": 0.995,                # (99,78) kalan 3 satır sabit tutar şekli (Excel'de tutar sütunu yok)
    "net_kimligi": 1.0,                    # (100,00)
    "gv_matrahi": 1.0,                     # (100,00)
    "gelir_vergisi": 1.0,                  # (100,00)
    "asgari_istisna": 0.998,               # (99,86) kısmi gün EMEKLİ, AÇIK
    "damga": 0.999,                        # (99,96)
    "sgk_matrahi": 0.985,                  # (98,68) Kasa SGK'lı firma ayarı, AÇIK
    "isci_sgk_issizlik": 1.0,              # (100,00)
    "isveren_hissesi_issizlik": 1.0,       # (100,00)
    "isveren_istisnasi": 1.0,              # (100,00) teşvik kuralları (kanun + grup)
    "isveren_istisnasi_tesvikli": 1.0,     # (100,00) 14857 (57), 6111 (4), EMEKLİ 00000 (1.055)
    "maas_tam_ay_kurus": 0.975,            # (97,67) bayat Ücret sütunu
    "maas_tam_ay_tl": 0.975,               # (97,67)
    "maas_kismi_gun_tl": 0.98,             # (98,65)
    "maas_engelli_tl": 0.95,               # (97,73)
    "maas_gunluk_tl": 0.90,                # (93,65) GÜNLÜK, AÇIK
    "fm1_net": 0.98,                       # (98,31)
    "fm2_net": 0.98,                       # (98,65)
    "cok_kalemli_tum_kalemler_tl": 0.965,  # (96,9)
    "kalem:FAZLA MESAİ": 0.98,             # (98,28)
    "kalem:TEŞVİK PRİMİ": 0.995,           # (99,72)
    "kalem:EK ÖDEME": 0.99,                # (99,49)
    "kalem:KASA TAZMİNATI": 0.91,          # (91,63) firma bazlı SGK bayrağı, AÇIK
    "kalem:YOL ÜCRETİ": 0.99,              # (100,00)
    "kalem:ALACAK İZİN": 0.99,             # (100,00)
    "uctan_uca_net_tl": 0.975,             # (97,99)
}


@pytest.fixture(scope="module")
def olcumler():
    y = altin_kume(excel_yukle(VERI))
    assert len(y) == 7126
    return {**kural_olcumleri(y), **motor_olcumleri(y)}


@pytest.mark.parametrize("ad", list(ESIKLER))
def test_esik(olcumler, ad):
    o = olcumler[ad]
    assert o.oran >= ESIKLER[ad], str(o)

"""Bordro hesap motoru (Zirve Müşavir davranışı). Saf fonksiyonlar, Decimal, platformdan bağımsız."""
from .hesap import ODEME_SIRASI, BordroGirdi, BordroSonuc, Kalem, Odeme, SgkDevirKalemi, hesapla
from .parametreler import GrupOrani, ParametreSeti, kidem_tavani, parametre
from .vergi import asgari_gv_istisnasi, damga_vergisi, gelir_vergisi
from .yuvarlama import D, r2

__all__ = [
    "ODEME_SIRASI", "BordroGirdi", "BordroSonuc", "Kalem", "Odeme", "SgkDevirKalemi", "hesapla",
    "GrupOrani", "ParametreSeti", "kidem_tavani", "parametre",
    "asgari_gv_istisnasi", "damga_vergisi", "gelir_vergisi", "D", "r2",
]

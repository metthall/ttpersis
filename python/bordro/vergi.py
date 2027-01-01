"""GV/istisna ham Decimal, damga vergisi ayrı kuruşlanmış Decimal döner."""
from decimal import Decimal

from .parametreler import ParametreSeti
from .yuvarlama import SIFIR, D, r2


def gelir_vergisi(devir, matrah, dilimler) -> Decimal:
    """Kümülatif `devir` matrahının üzerine `matrah` eklenirken dilim geçişli (artan oranlı) vergi."""
    kalan, konum, vergi = D(matrah), D(devir), SIFIR
    if kalan <= 0:
        return SIFIR
    for ust, oran in dilimler:
        if konum >= ust:
            continue
        pay = min(ust - konum, kalan)
        vergi += pay * oran
        konum += pay
        kalan -= pay
        if kalan <= 0:
            break
    return vergi


def asgari_istisna_potansiyeli(au_devir, p: ParametreSeti) -> Decimal:
    """Asgari ücret matrahının, ayrı tutulan asgari kümülatifine göre vergisi."""
    return gelir_vergisi(au_devir, p.asgari_gv_matrahi, p.gv_dilimleri)


def asgari_gv_istisnasi(au_devir, gv, p: ParametreSeti) -> Decimal:
    """min(vergi(A.Ü. devir, asgari matrah), hesaplanan GV) — istisna GV'yi aşamaz."""
    return min(asgari_istisna_potansiyeli(au_devir, p), D(gv))


def damga_vergisi(brut_toplam, p: ParametreSeti) -> Decimal:
    """Zirve: toplamın vergisi ve asgari istisnası ayrı kuruşlanır, sonra çıkarılır."""
    return max(r2(D(brut_toplam) * p.damga_orani) - r2(p.asgari_brut * p.damga_orani), SIFIR)

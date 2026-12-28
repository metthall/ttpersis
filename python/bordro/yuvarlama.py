"""Decimal yardımcıları. Motorun hiçbir yerinde float kullanılmaz; yuvarlama ROUND_HALF_UP, 0,01."""
from decimal import ROUND_HALF_UP, Decimal

KURUS = Decimal("0.01")
SIFIR = Decimal(0)


def D(x) -> Decimal:
    """Her girdiyi Decimal'e çevirir. float (ör. Excel'den) metin gösterimi üzerinden çevrilir."""
    if isinstance(x, Decimal):
        return x
    if isinstance(x, float):
        return Decimal(repr(x))
    if isinstance(x, (int, str)):
        return Decimal(x)
    return Decimal(str(x))


def r2(x) -> Decimal:
    """Kuruşa yuvarla (ROUND_HALF_UP)."""
    return D(x).quantize(KURUS, rounding=ROUND_HALF_UP)

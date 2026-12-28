"""Otomatik BES katkı payı kesintisi (4632 s. K. ek m.2; Zirve davranışı TZ2026 ile ölçüldü).

- Taban: SGK prime esas kazanç (Sigorta Matrahı), oran en az %3.
- Tutar kuruşları atılarak tam TL'ye indirilir (Zirve 2026: 1.366/1.369 satır).
- Şekil: varsayılan %3; ORAN = kişiye özel oran (%3'ten az olamaz); TUTAR = sabit net tutar,
  %3'ün altına düşerse %3 kesilir (kalan 3 satır sabit tutar).
- Kimden kesilir (karar kartta): 45 yaş altı ve emekli olmayanlar zorunlu; diğerleri isteğe bağlı.
"""
from __future__ import annotations

from decimal import ROUND_DOWN, Decimal

from .yuvarlama import D, SIFIR

ASGARI_ORAN = D("3")


def bes_kesintisi(sgk_matrahi: Decimal, oran: Decimal | None = None, tutar: Decimal | None = None) -> Decimal:
    if sgk_matrahi <= 0:
        return SIFIR
    yuzde = max(oran if oran is not None else ASGARI_ORAN, ASGARI_ORAN)
    asgari = (sgk_matrahi * yuzde / 100).quantize(D("1"), rounding=ROUND_DOWN)
    if tutar is not None and tutar > asgari:
        return D(tutar).quantize(D("0.01"))
    return asgari.quantize(D("0.01"))

"""İcra (haciz) ve nafaka kesintisi (İİK 83).

- Hacze esas tutar: yasal kesintiler sonrası net ücret (sair kesintiler öncesi).
- NAFAKA dosyaları önce ve tam tutarla kesilir (İİK 83/1: nafaka alacağı diğer hacizlere tercih edilir).
- HACİZ dosyaları sıra numarasıyla, biri bitmeden sonrakine geçilmez (İİK 100 sıra cetveli mantığı); aylık
  kesinti en çok esas x oran (varsayılan 1/4), tam TL'ye aşağı yuvarlanır (altın kümede 364/364 tam TL),
  varsa aylık sabit tutar ve kalan borçla sınırlı. Ay içinde biten dosyanın kalan payı sıradakine geçer.
- AÇIK: nafaka kesildiğinde haciz sınırının (1/4) esas tutardan mı yoksa nafaka sonrası tutardan mı
  alınacağı; burada esas tutardan, toplam kesinti ise esas tutarı aşmaz. Altın kümede haciz tutarları
  elle girilmiş (364 satırın 354'ü net/4 altında, formülle eşleşme yok).
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_FLOOR, Decimal
from typing import Optional, Sequence

from .yuvarlama import SIFIR, D


@dataclass(frozen=True)
class IcraDosyasi:
    anahtar: str
    tur: str                              # NAFAKA | HACİZ
    sira: int = 1
    oran: Decimal = D("0.25")
    aylik_tutar: Optional[Decimal] = None # nafakada zorunlu; hacizde isteğe bağlı üst sınır
    kalan: Optional[Decimal] = None       # kalan borç (None: sınırsız)


def icra_kesintileri(esas: Decimal, dosyalar: Sequence[IcraDosyasi]) -> dict[str, Decimal]:
    esas = max(D(esas), SIFIR)
    sonuc: dict[str, Decimal] = {}
    kalan_net = esas

    def sinirla(v: Decimal, d: IcraDosyasi) -> Decimal:
        if d.kalan is not None:
            v = min(v, D(d.kalan))
        return max(min(v, kalan_net), SIFIR)

    for d in sorted((d for d in dosyalar if d.tur == "NAFAKA"), key=lambda d: d.sira):
        v = sinirla(D(d.aylik_tutar or 0), d)
        if v > 0:
            sonuc[d.anahtar] = v
            kalan_net -= v
    hak = None
    for d in sorted((d for d in dosyalar if d.tur == "HACİZ"), key=lambda d: d.sira):
        if d.kalan is not None and D(d.kalan) <= 0:
            continue
        if hak is None:
            hak = (esas * D(d.oran)).to_integral_value(ROUND_FLOOR)
        v = hak if d.aylik_tutar is None else min(hak, D(d.aylik_tutar))
        v = sinirla(v, d)
        if v <= 0:
            break
        sonuc[d.anahtar] = v
        kalan_net -= v
        hak -= v
        if d.kalan is None or v < D(d.kalan):
            break  # dosya bitmedi: sıradaki beklemede
    return sonuc

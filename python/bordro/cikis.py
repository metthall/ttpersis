"""İşten çıkış hesapları: kıdem tazminatı, ihbar tazminatı, kullanılmayan yıllık izin ücreti.

Kaynaklar ve kurallar (altın kümede çıkış örneği yok -> kural mevzuattan, AÇIK işaretli yerler kullanıcıyla sınanacak):
- Kıdem (1475 s. K. m.14, yürürlükteki madde): her tam hizmet yılı için 30 günlük giydirilmiş brüt ücret; yıldan artan süre
  oranlanır (ay/12, gün/365). Esas ücret çıkış tarihindeki kıdem tavanını aşamaz (2026: 01.01–30.06 64.948,77;
  01.07–31.12 73.729,87 — Hazine ve Maliye Bak. genelgeleri). Hak için en az 1 yıl hizmet ve hak doğuran çıkış nedeni.
  Yalnız damga vergisi kesilir (GVK 25/7 GV istisnası; SGK primine tabi değil).
- İhbar (4857 s. K. m.17): hizmet < 6 ay 2 hafta, 6 ay–1,5 yıl 4 hafta, 1,5–3 yıl 6 hafta, ≥ 3 yıl 8 hafta;
  tutar = giydirilmiş günlük brüt × gün. GV ve damgaya tabi, SGK'ya tabi değil -> çıkış ayı bordrosunda brüt kalem.
- Kullanılmayan yıllık izin ücreti (4857 m.59): son ücret üzerinden günlük ücret × kalan gün; ücret gibi SGK/GV/damgalı.
- Hizmet süresi: başlangıç ve çıkış günü dahil takvim farkı (yıl, ay, gün).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from .parametreler import kidem_tavani, parametre
from .yuvarlama import SIFIR, D, r2


@dataclass(frozen=True)
class HizmetSuresi:
    yil: int
    ay: int
    gun: int

    @property
    def toplam_ay(self) -> Decimal:
        return D(self.yil * 12 + self.ay) + D(self.gun) / 30


def hizmet_suresi(bas: date, bit: date) -> HizmetSuresi:
    """bas ve bit dahil; takvim farkı (bit + 1 gün) - bas."""
    if bit < bas:
        return HizmetSuresi(0, 0, 0)
    son = bit + timedelta(days=1)
    yil = son.year - bas.year
    ay = son.month - bas.month
    gun = son.day - bas.day
    if gun < 0:
        ay -= 1
        onceki_ay_son = date(son.year, son.month, 1) - timedelta(days=1)
        gun += onceki_ay_son.day
    if ay < 0:
        yil -= 1
        ay += 12
    return HizmetSuresi(yil, ay, gun)


def ihbar_gunu(sure: HizmetSuresi) -> int:
    ay = sure.toplam_ay
    if ay < 6:
        return 14
    if ay < 18:
        return 28
    if ay < 36:
        return 42
    return 56


@dataclass(frozen=True)
class KidemSonuc:
    sure: HizmetSuresi
    esas_ucret: Decimal        # tavan uygulanmış giydirilmiş aylık brüt
    tavan: Decimal
    brut: Decimal
    damga: Decimal
    net: Decimal


def kidem_tazminati(bas: date, bit: date, giydirilmis_brut: Decimal) -> KidemSonuc:
    sure = hizmet_suresi(bas, bit)
    tavan = kidem_tavani(bit.year, bit.month)
    esas = min(D(giydirilmis_brut), tavan)
    brut = r2(esas * sure.yil + esas * sure.ay / 12 + esas * sure.gun / 365)
    damga = r2(brut * parametre(bit.year, bit.month).damga_orani)
    return KidemSonuc(sure, esas, tavan, brut, damga, brut - damga)


def ihbar_tazminati(sure: HizmetSuresi, giydirilmis_brut: Decimal, gun: int | None = None) -> tuple[int, Decimal]:
    g = ihbar_gunu(sure) if gun is None else gun
    return g, r2(D(giydirilmis_brut) / 30 * g)


def izin_ucreti(aylik: Decimal, gun: Decimal) -> Decimal:
    """Kullanılmayan yıllık izin ücreti: aylık / 30 × gün (aylık NET ise net, BRÜT ise brüt tutar)."""
    return r2(D(aylik) / 30 * D(gun)) if gun > 0 else SIFIR


def tazminat_ucret_bilesenleri(aylik: Decimal, yemek: Decimal, primler: list[tuple[Decimal, bool]], satis: bool) -> dict:
    """Şirket kuralı: yalnız seçili ve 1.000 TL üzerindeki ayların brüt ortalaması."""
    uygun = [D(t) for t, dahil in primler if satis and dahil and D(t) > D('1000')]
    ortalama = r2(sum(uygun, SIFIR) / len(uygun)) if uygun else SIFIR
    return {'ay_sayisi': len(uygun), 'ortalama': ortalama, 'giydirilmis': r2(D(aylik) + D(yemek) + ortalama)}

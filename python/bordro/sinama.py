"""Zirve Excel çıktısına karşı geri test (yalnız oran üretir, kişisel veri döndürmez).

Altın küme: 2026 dönemleri, Brüt Toplam > 0. Kasım–Aralık 2025 firma bazlı ayar farkları nedeniyle dışarıda.
"""
from __future__ import annotations

import pickle
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Callable, Iterable

from .bes import bes_kesintisi
from .hesap import hesapla, isveren_istisnasi
from .parametreler import parametre
from .vergi import asgari_gv_istisnasi, damga_vergisi, gelir_vergisi
from .yuvarlama import SIFIR, D, r2
from .zirve_excel import EXCEL_ODEME_SUTUNU, kanun_no, satir_girdisi, sayi

TOL_KURUS = D("0.021")   # Excel değerlerinden yeniden hesaplanan kurallar için
TOL_TAM = D("0.03")
TOL_TL = D("1")


@dataclass(frozen=True)
class Olcum:
    ad: str
    uyan: int
    toplam: int

    @property
    def oran(self) -> float:
        return self.uyan / self.toplam if self.toplam else 1.0

    def __str__(self) -> str:
        return f"{self.ad:<44s} {self.oran:8.2%}  ({self.toplam - self.uyan} uyuşmayan / {self.toplam})"


def excel_yukle(yol: str | Path) -> list[dict]:
    """Excel'i satır sözlüklerine çevirir; aynı klasörde .pkl önbelleği tutar (Excel okuma yavaş)."""
    yol = Path(yol)
    onbellek = yol.with_suffix(".pkl")
    if onbellek.exists() and onbellek.stat().st_mtime >= yol.stat().st_mtime:
        return pickle.loads(onbellek.read_bytes())
    import warnings

    import pandas as pd
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        df = pd.read_excel(yol, header=0)
    satirlar = [
        {k: (v.to_pydatetime() if hasattr(v, "to_pydatetime") else v) for k, v in r.items()}
        for r in df.to_dict("records")
    ]
    onbellek.write_bytes(pickle.dumps(satirlar))
    return satirlar


def altin_kume(satirlar: Iterable[dict]) -> list[dict]:
    return [s for s in satirlar if s["Dönem"].year >= 2026 and sayi(s["Brüt Toplam"]) > 0]


def _olc(ad: str, satirlar: list[dict], kosul: Callable[[dict], bool], tamam: Callable[[dict], bool]) -> Olcum:
    secili = [s for s in satirlar if kosul(s)]
    return Olcum(ad, sum(1 for s in secili if tamam(s)), len(secili))


def _yakin(a: Decimal, b: Decimal, tol: Decimal) -> bool:
    return abs(a - b) <= tol


def _p(s):
    return parametre(s["Dönem"].year, s["Dönem"].month)


def _x(s, sutun) -> Decimal:
    return sayi(s[sutun])


# ---------------- kural ölçümleri (Excel değerleri girdi olarak) ----------------

def kural_olcumleri(y: list[dict]) -> dict[str, Olcum]:
    hep = lambda s: True  # noqa: E731
    sgkli = lambda s: _x(s, "Sigorta Matrahı") > 0  # noqa: E731

    def net_kimligi(s):
        b = (_x(s, "Brüt Toplam") - _x(s, "Sigorta Kesintisi") - _x(s, "İşs.Sig.Kes.(işçi)")
             - _x(s, "Gelir Vergisi") + _x(s, "A.Ü. Ver. İstis.") - _x(s, "Damga Vrg.") - _x(s, "Sair Kesintiler"))
        return _yakin(_x(s, "Net Ücret"), b, TOL_KURUS)

    def gv_matrahi(s):
        b = _x(s, "Brüt Toplam") - _x(s, "Sigorta Kesintisi") - _x(s, "İşs.Sig.Kes.(işçi)") - _x(s, "Vergi İnd.")
        return _yakin(_x(s, "Gelir Ver.Matrahı"), b, TOL_KURUS)

    def gv(s):
        b = gelir_vergisi(_x(s, "Devir V.Matrahı"), _x(s, "Gelir Ver.Matrahı"), _p(s).gv_dilimleri)
        return _yakin(_x(s, "Gelir Vergisi"), b, TOL_KURUS)

    def asgari(s):
        b = asgari_gv_istisnasi(_x(s, "A.Ü. Devir V.Matrahı"), _x(s, "Gelir Vergisi"), _p(s))
        return _yakin(_x(s, "A.Ü. Ver. İstis."), b, TOL_KURUS)

    def damga(s):
        return _yakin(_x(s, "Damga Vrg."), damga_vergisi(_x(s, "Brüt Toplam"), _p(s)), TOL_KURUS)

    def sgk_matrahi(s):
        p = _p(s)
        taban = _x(s, "Aylık Brüt Ücret") + _x(s, "Fazla Mesai Top.") + _x(s, "Sair Ödem.Top.") - _x(s, "Kasa Tazminatı_brut")
        return _yakin(_x(s, "Sigorta Matrahı"), min(taban, p.sgk_tavan * int(s["Prim Günü"]) / 30), TOL_KURUS)

    def isci_sgk(s):
        o = _p(s).gruplar[s["Personel Grubu"]]
        m = _x(s, "Sigorta Matrahı")
        return (_yakin(_x(s, "Sigorta Kesintisi"), r2(m * o.isci_sgk), TOL_KURUS)
                and _yakin(_x(s, "İşs.Sig.Kes.(işçi)"), r2(m * o.isci_issizlik), TOL_KURUS))

    def isveren(s):
        o = _p(s).gruplar[s["Personel Grubu"]]
        m = _x(s, "Sigorta Matrahı")
        return (_yakin(_x(s, "İşv.Sgk Hissesi"), r2(m * o.isveren_sgk), TOL_KURUS)
                and _yakin(_x(s, "İşs.Sig.Kes.(işv.)"), r2(m * o.isveren_issizlik), TOL_KURUS))

    def istisna(s):
        # teşvik kuralı (kanun no + grup); şube oranı Excel'den çıkarıldığı için 5510 kısmı döngüsel
        o = _p(s).gruplar[s["Personel Grubu"]]
        m = _x(s, "Sigorta Matrahı")
        g = satir_girdisi(s)
        return _yakin(_x(s, "İşv.Sgk İstis."), isveren_istisnasi(g, _p(s), o, m, r2(m * o.isveren_sgk)), TOL_KURUS)

    tesvikli = lambda s: sgkli(s) and kanun_no(s) not in ("05510", "")  # noqa: E731

    def bes(s):
        o = _x(s, "Bes Kesinti Oranı (%) :")
        oran = o if D(3) <= o <= D(100) else None
        return _yakin(_x(s, "Bes Kesintisi"), bes_kesintisi(_x(s, "Sigorta Matrahı"), oran), TOL_KURUS)

    besli = lambda s: _x(s, "Bes Kesintisi") > 0  # noqa: E731

    return {o.ad: o for o in (
        _olc("bes_kesintisi", y, besli, bes),
        _olc("net_kimligi", y, hep, net_kimligi),
        _olc("gv_matrahi", y, hep, gv_matrahi),
        _olc("gelir_vergisi", y, hep, gv),
        _olc("asgari_istisna", y, hep, asgari),
        _olc("damga", y, hep, damga),
        _olc("sgk_matrahi", y, hep, sgk_matrahi),
        _olc("isci_sgk_issizlik", y, sgkli, isci_sgk),
        _olc("isveren_hissesi_issizlik", y, sgkli, isveren),
        _olc("isveren_istisnasi", y, sgkli, istisna),
        _olc("isveren_istisnasi_tesvikli", y, tesvikli, istisna),
    )}


# ---------------- motor ölçümleri (hesapla() çalıştırılır) ----------------

def _izinsiz(s) -> bool:
    return sum(_x(s, c) for c in ("Sıhhi", "Yıllık", "Ücretsiz", "Mazeretsiz", "Vergi İnd.")) == 0


def motor_olcumleri(y: list[dict]) -> dict[str, Olcum]:
    sonuc: dict[str, Olcum] = {}
    tam = lambda s: (int(s["Prim Günü"]) == 30 and _izinsiz(s) and s["Ücret Ş."] == "AYLIK"  # noqa: E731
                     and s["Personel Grubu"] in ("NORMAL", "EMEKLİ"))
    kismi = lambda s: (0 < int(s["Prim Günü"]) < 30 and s["Ücret Ş."] == "AYLIK"  # noqa: E731
                       and _x(s, "Vergi İnd.") == 0)
    engelli = lambda s: _x(s, "Vergi İnd.") > 0 and int(s["Prim Günü"]) == 30  # noqa: E731
    gunluk = lambda s: s["Ücret Ş."] == "GÜNLÜK"  # noqa: E731

    maas = {}

    def maas_brutu(s):
        k = id(s)
        if k not in maas:
            maas[k] = hesapla(satir_girdisi(s)).aylik_brut
        return maas[k]

    hata = lambda s: abs(maas_brutu(s) - _x(s, "Aylık Brüt Ücret"))  # noqa: E731
    for ad, kosul, tol in (("maas_tam_ay_kurus", tam, TOL_TAM), ("maas_tam_ay_tl", tam, TOL_TL),
                           ("maas_kismi_gun_tl", kismi, TOL_TL), ("maas_engelli_tl", engelli, TOL_TL),
                           ("maas_gunluk_tl", gunluk, TOL_TL)):
        sonuc[ad] = _olc(ad, y, kosul, lambda s, tol=tol: hata(s) <= tol)

    # Fazla mesai NET formülü
    def fm(sira):
        def tamam(s):
            r = hesapla(satir_girdisi(s, maas_brutu_excelden=True))
            k = [x for x in r.kalemler if x.ad == f"F.MESAİ {sira}"]
            return _yakin(k[0].net if k else SIFIR, _x(s, f"F.Mesai{sira} Tutar"), D("0.011"))
        return tamam
    for sira in (1, 2):
        kosul = lambda s, sira=sira: _x(s, f"{sira}.Fzl.M.(s)") > 0 and s["Ücret Ş."] == "AYLIK"  # noqa: E731
        sonuc[f"fm{sira}_net"] = _olc(f"fm{sira}_net", y, kosul, fm(sira))

    # Çok kalemli brütleştirme (maaş brütü Excel'den: bayat Ücret sütununu ayıklar)
    cok = [s for s in y if _x(s, "Fazla Mesai Top.") > 0 or _x(s, "Sair Ödem.Top.") > 0]
    kalem_say: dict[str, list[int]] = {}
    tum_uyan = 0
    for s in cok:
        r = hesapla(satir_girdisi(s, maas_brutu_excelden=True))
        brutler = {k.ad: k.brut for k in r.kalemler}
        ok_hepsi = True
        ciftler = [("FAZLA MESAİ", r.fazla_mesai_brut, _x(s, "Fazla Mesai Top."))] if _x(s, "Fazla Mesai Top.") > 0 else []
        ciftler += [(ad, brutler.get(ad, SIFIR), _x(s, sutun + "_brut"))
                    for ad, sutun in EXCEL_ODEME_SUTUNU.items() if _x(s, sutun + "_brut") > 0]
        for ad, bizim, zirve in ciftler:
            ok = abs(bizim - zirve) <= TOL_TL
            ok_hepsi &= ok
            kalem_say.setdefault(ad, [0, 0])
            kalem_say[ad][0] += ok
            kalem_say[ad][1] += 1
        tum_uyan += ok_hepsi
    sonuc["cok_kalemli_tum_kalemler_tl"] = Olcum("cok_kalemli_tum_kalemler_tl", tum_uyan, len(cok))
    for ad, (u, n) in sorted(kalem_say.items()):
        sonuc[f"kalem:{ad}"] = Olcum(f"kalem:{ad}", u, n)

    # Uçtan uca: Ücret + saat + net ödemelerden net ödenecek (bayat Ücret sapmalarını içerir)
    def uctan_uca(s):
        r = hesapla(satir_girdisi(s))
        return _yakin(r.net_odenecek, _x(s, "Net Ücret"), TOL_TL)
    sonuc["uctan_uca_net_tl"] = _olc("uctan_uca_net_tl", y, lambda s: s["Ücret Ş."] == "AYLIK", uctan_uca)
    return sonuc

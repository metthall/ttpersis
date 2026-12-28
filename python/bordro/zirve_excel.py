"""Zirve "bordro Excel" dışa aktarımı satırını motor girdisine çeviren adaptör.

Geri test ve ileride Zirve'den veri aktarımı için kullanılır. Kişisel alanlara (ad, TC) dokunmaz.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from decimal import Decimal, InvalidOperation
from typing import Mapping

from .hesap import BordroGirdi, Odeme
from .yuvarlama import SIFIR, D

# motor ödeme adı -> Excel net sütunu (brüt sütunu: aynı ad + "_brut")
EXCEL_ODEME_SUTUNU: dict[str, str] = {
    "ALACAK İZİN": "Alacak İzin",
    "DİĞER ÖDEMELER": "Diğer Ödemeler",
    "EK ÖDEME": "Ek Ödeme",
    # Zirve "Fazla Mesai" ek ödeme sütunu: saat değil TUTAR olarak girilen fazla mesai (F.Mesai1/2 saatlerinden ayrı)
    "FAZLA MESAİ": "Fazla Mesai",
    "GEÇMİŞ DÖNEM FAZLA MESAİ": "Gçm.Dnm.Fm",
    "GEÇMİŞ DÖNEM TEŞVİK PRİMİ": "Gçm.Dnm.Tşv.Prm",
    "HUZUR HAKKI": "Huzur Hakkı",
    "İKRAMİYE": "İkramiye",
    "KASA TAZMİNATI": "Kasa Tazminatı",
    "KİRA YARDIMI": "Kira Yardımı",
    "TEŞVİK PRİMİ": "Teşvik Primi",
    "UGBT": "Ugbt",
    "YABANCI DİL ÜCRETİ": "Yabancı Dil Ücr",
    "YEMEK ÜCRETİ": "Yemek Ücreti",
    "YILLIK İZİN ÜCRETİ": "Yıllık İzin Ücr",
    "YOL ÜCRETİ": "Yol Ücreti",
}

# Varsayılan ödeme tanımı (gerçekte firma/ay bazlı ayar, Zirve: Ek Ödeme Bilgileri "Sigorta Kes. E/H"):
# Kasa Tazminatı SGK'sız (832/908 satır); Huzur Hakkı SGK'sız varsayımı 9/10, SGK'lı 4/10.
SGK_SIZ_ODEMELER = frozenset({"KASA TAZMİNATI", "HUZUR HAKKI"})

ENGELLI_DERECE = {Decimal(12000): 1, Decimal(7000): 2, Decimal(3000): 3}


def sayi(v) -> Decimal:
    """Excel hücresi -> Decimal (boş/NaN = 0; Türkçe/İngilizce metin sayıları desteklenir)."""
    if v is None:
        return SIFIR
    if isinstance(v, Decimal):
        return SIFIR if v.is_nan() or v.is_infinite() else v
    if isinstance(v, float):
        return SIFIR if math.isnan(v) or math.isinf(v) else D(v)
    if isinstance(v, bool):
        return SIFIR
    if isinstance(v, int):
        return D(v)
    if isinstance(v, str):
        s = v.strip().replace("₺", "").replace("TL", "").replace("tl", "").replace("\u00a0", "").replace(" ", "").strip()
        if not s:
            return SIFIR
        if "," in s and "." in s:
            if s.rfind(",") > s.rfind("."):
                s = s.replace(".", "").replace(",", ".")
            else:
                s = s.replace(",", "")
        elif "," in s:
            parcalar = s.split(",")
            if len(parcalar) > 2 and all(len(p) == 3 for p in parcalar[1:]):
                s = "".join(parcalar)
            else:
                s = s.replace(",", ".")
        try:
            d = Decimal(s)
            return SIFIR if d.is_nan() or d.is_infinite() else d
        except InvalidOperation:
            return SIFIR
    return D(v)


def kanun_no(satir: Mapping) -> str:
    k = satir.get("Kanun No")
    if k is None or (isinstance(k, float) and math.isnan(k)):
        return ""
    if isinstance(k, (int, float)):
        return str(int(k)).zfill(5)
    rakam = re.sub(r"\D", "", str(k).strip())
    if not rakam:
        return ""
    return str(int(rakam)).zfill(5)


def _donem_yil_ay(d) -> tuple[int, int] | None:
    if isinstance(d, (dt.datetime, dt.date)):
        return d.year, d.month
    if d is None:
        return None
    s = str(d).strip()
    m = re.match(r"^(\d{4})[-/.](\d{1,2})", s)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.match(r"^(\d{1,2})[-/.](\d{4})$", s)
    if m:
        return int(m.group(2)), int(m.group(1))
    m = re.match(r"^\d{1,2}[./](\d{1,2})[./](\d{4})", s)
    if m:
        return int(m.group(2)), int(m.group(1))
    return None


def isveren_istisna_orani(satir: Mapping) -> Decimal:
    """Şube oranı Excel'de yok; istisna/matrah oranından çıkarılır (%5 değilse %2).
    14857'de asgari ücreti aşan matraha uygulanan orandan çıkarılır."""
    m = sayi(satir.get("Sigorta Matrahı"))
    if m <= 0:
        return SIFIR
    ist = sayi(satir.get("İşv.Sgk İstis."))
    if kanun_no(satir) == "14857":
        from .parametreler import parametre
        ya = _donem_yil_ay(satir.get("Dönem"))
        if not ya:
            return D("0.02")
        p = parametre(ya[0], ya[1])
        asg = p.asgari_brut * sayi(satir.get("Prim Günü")) / 30
        if m - asg > 100:  # aşan matraha uygulanan oran: şubeye göre 0, %2 veya %5
            r = (ist - asg * p.gruplar["NORMAL"].isveren_sgk) / (m - asg)
            return min((D(0), D("0.02"), D("0.05")), key=lambda o: abs(o - r))
        return D("0.02")
    return D("0.05") if abs(ist / m - D("0.05")) < D("0.0005") else D("0.02")


def engelli_derecesi(satir: Mapping):
    ind = sayi(satir.get("Vergi İnd."))
    if ind <= 0:
        return None
    # Tutar tam değilse indirim matrahla sınırlanmıştır; derece fark etmez (en küçük tutar).
    return ENGELLI_DERECE.get(ind, 3)


def satir_girdisi(satir: Mapping, maas_brutu_excelden: bool = False) -> BordroGirdi:
    donem = satir["Dönem"]
    odemeler = tuple(
        Odeme(ad, sayi(satir[sutun]), sgk_li=ad not in SGK_SIZ_ODEMELER)
        for ad, sutun in EXCEL_ODEME_SUTUNU.items() if sayi(satir[sutun]) > 0
    )
    return BordroGirdi(
        yil=donem.year, ay=donem.month,
        ucret=sayi(satir["Ücret"]),
        grup=satir["Personel Grubu"],
        ucret_sekli=satir["Ücret Ş."],
        tahakkuk_sekli=satir["Tahak.Şekli"],
        prim_gunu=int(satir["Prim Günü"]),
        fm1_saat=sayi(satir["1.Fzl.M.(s)"]),
        fm2_saat=sayi(satir["2.Fzl.M.(s)"]),
        odemeler=odemeler,
        devir_matrah=sayi(satir["Devir V.Matrahı"]),
        au_devir_matrah=sayi(satir["A.Ü. Devir V.Matrahı"]),
        engelli_derece=engelli_derecesi(satir),
        sair_kesinti=sayi(satir["Sair Kesintiler"]),
        isveren_istisna_orani=isveren_istisna_orani(satir),
        kanun_no=kanun_no(satir),
        aylik_brut=sayi(satir["Aylık Brüt Ücret"]) if maas_brutu_excelden else None,
    )

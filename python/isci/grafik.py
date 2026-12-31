"""Koyu-neon / açık baskı çok kartlı görsel rapor üreticisi (matplotlib + numpy).

Veriyi sunucu hazırlar (DB'ye erişilmez, bordro hesabı yapılmaz).
İşçi yöntemi: `@yontem("grafik.uret")` -> `uret(spec: dict, yol: str, bicim: str = "png") -> dict`

Desteklenen grafik türleri (`kart["tur"]`):
  - `cubuk`        : Dikey veya yatay çubuk grafik (kırılım / maliyet payları)
  - `cizgi_bant`   : Tek/çoklu çizgi + opsiyonel güven/hedef bandı + hedef çizgisi
  - `dagilim_bant` : Dağılım noktaları + doğrusal eğilim + tolerans bandı
  - `kume_aykiri`  : Renkli kümeler + kovaryans elipsleri + aykırı değer hedef halkası
  - `isi_haritasi` : İnce boşluklu kare/dikdörtgen matris ısı haritası
  - `yogunluk`     : 1–2 seri için Gaussian KDE çan eğrileri + medyan çizgisi
  - `esik_egri`    : Eşik altı/üstü renkli dağılım + yumuşak S-eğrisi
  - `basamak_yol`  : Izgara üzerinde basamaklı neon ilerleme yolu + dönüm noktaları
  - `agac`         : 2–3 seviyeli temiz düğüm-dal hiyerarşisi
"""
from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")

import matplotlib.patheffects as pe  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap, to_rgba  # noqa: E402
from matplotlib.patches import Ellipse, FancyBboxPatch, Rectangle  # noqa: E402

from .yontemler import yontem  # noqa: E402

EN_COK_KART = 16
EN_COK_NOKTA = 5000
MIN_DPI = 100
MAX_DPI = 300
GECERLI_BICIMLER = ("png", "pdf")

# Savunma katmanı: TC (boşluk/tire/nokta ayraçlı dahil) ve TR IBAN (nokta/boşluk/tire ayraçlı dahil) maskele
_RE_IBAN = re.compile(r"(?<![A-Za-z0-9])TR[\s.\-]*\d(?:[\s.\-]*\d){23}(?![0-9])", re.IGNORECASE)
_RE_TC = re.compile(r"(?<!\d)\d{3}[\s.\-]?\d{3}[\s.\-]?\d{3}[\s.\-]?\d{2}(?!\d)")

TEMALAR: dict[str, dict[str, Any]] = {
    "koyu_neon": {
        "koyu": True,
        "zemin": "#0E1117",
        "kart": "#161B26",
        "kart_ic": "#131722",
        "kart_kenar": "#262D3D",
        "izgara": "#232938",
        "baslik": "#F8FAFC",
        "alt_baslik": "#C4B5FD",
        "metin": "#CBD5E1",
        "soluk": "#64748B",
        "etiket_zemin": "#1E2534",
        "palet": [
            "#6EE7B7",  # mint yeşili
            "#C4B5FD",  # lavanta
            "#FDBA74",  # şeftali
            "#FDE68A",  # pastel sarı
            "#93C5FD",  # buz mavisi
            "#F9A8D4",  # pudra pembe
        ],
        "uyari": "#FB7185",
        "isi_renkler": ["#1B2233", "#243B55", "#3B6E8C", "#6EE7B7", "#FDE68A", "#FDBA74"],
    },
    "acik_baski": {
        "koyu": False,
        "zemin": "#FFFFFF",
        "kart": "#F8FAFC",
        "kart_ic": "#FFFFFF",
        "kart_kenar": "#CBD5E1",
        "izgara": "#E2E8F0",
        "baslik": "#0F172A",
        "alt_baslik": "#5B21B6",
        "metin": "#334155",
        "soluk": "#64748B",
        "etiket_zemin": "#EEF2FF",
        "palet": [
            "#059669",  # zümrüt
            "#7C3AED",  # mor
            "#EA580C",  # turuncu
            "#CA8A04",  # kehribar
            "#2563EB",  # mavi
            "#DB2777",  # pembe
        ],
        "uyari": "#E11D48",
        "isi_renkler": ["#F1F5F9", "#DBEAFE", "#93C5FD", "#34D399", "#FBBF24", "#EA580C"],
    },
}


def _metin_suz(v: Any) -> str:
    """Metindeki TC ve IBAN benzeri dizileri maskeler."""
    if v is None:
        return ""
    s = str(v)
    s = _RE_IBAN.sub("[IBAN GİZLENDİ]", s)
    s = _RE_TC.sub("[TC GİZLENDİ]", s)
    return s


def _kisalt(s: str, en_cok: int) -> str:
    s = _metin_suz(s).strip()
    if len(s) <= en_cok:
        return s
    return s[: max(1, en_cok - 1)].rstrip() + "…"


def _renk(tema: dict[str, Any], idx: int) -> str:
    palet = tema["palet"]
    return palet[idx % len(palet)]


def _sayi_yaz(v: float, birim: str = "") -> str:
    """Türkçe okunaklı kısa sayı biçimi."""
    if not math.isfinite(v):
        return "—"
    a = abs(v)
    kisaltma = ""
    if a >= 999_950:
        s = f"{v / 1_000_000:.1f}M"
        kisaltma = "M"
    elif a >= 9_950:
        s = f"{v / 1_000:.0f}B"
        kisaltma = "B"
    elif a >= 999.5:
        s = f"{v / 1_000:.1f}B"
        kisaltma = "B"
    elif abs(v - round(v)) < 1e-6:
        s = f"{int(round(v))}"
    else:
        s = f"{v:.1f}"
    s = s.replace(".", ",")
    if birim and birim.upper() == kisaltma:
        return s
    return f"{s} {birim}".strip() if birim else s


def _eksen_sadele(ax: plt.Axes, tema: dict[str, Any], y_izgara: bool = True, x_izgara: bool = False) -> None:
    """Eksen çizgilerini sadeleştir, ince ızgara uygula."""
    ax.set_facecolor(tema["kart_ic"])
    for kenar in ("top", "right"):
        ax.spines[kenar].set_visible(False)
    for kenar in ("left", "bottom"):
        ax.spines[kenar].set_color(tema["kart_kenar"])
        ax.spines[kenar].set_linewidth(0.8)
    ax.tick_params(colors=tema["soluk"], labelsize=7.2, length=2.5, width=0.6, pad=3)
    ax.grid(False)
    if y_izgara:
        ax.yaxis.grid(True, color=tema["izgara"], linewidth=0.65, linestyle="-", alpha=0.85)
    if x_izgara:
        ax.xaxis.grid(True, color=tema["izgara"], linewidth=0.65, linestyle="-", alpha=0.85)
    ax.set_axisbelow(True)


def _glow(tema: dict[str, Any], lw: float = 4.0, alpha: float = 0.24) -> list[Any]:
    if not tema["koyu"]:
        return []
    return [pe.Stroke(linewidth=lw, foreground="white", alpha=0.06), pe.Normal()]


def _cizgi_glow(ax: plt.Axes, x, y, renk: str, tema: dict[str, Any], lw: float = 2.0, **kw) -> None:
    """Koyu temada yumuşak neon hale efekti olan çizgi."""
    if tema["koyu"]:
        ax.plot(x, y, color=renk, linewidth=lw * 3.1, alpha=0.14, solid_capstyle="round", zorder=kw.get("zorder", 3) - 0.1)
        ax.plot(x, y, color=renk, linewidth=lw * 1.8, alpha=0.28, solid_capstyle="round", zorder=kw.get("zorder", 3) - 0.05)
    ax.plot(x, y, color=renk, linewidth=lw, solid_capstyle="round", **kw)


def _nokta_kontrol(n: int, ad: str) -> None:
    if n == 0:
        raise ValueError(f"{ad}: veri boş olamaz")
    if n > EN_COK_NOKTA:
        raise ValueError(f"{ad}: en çok {EN_COK_NOKTA} nokta desteklenir (gelen: {n})")


def _dizi(veri: dict[str, Any], anahtar: str, zorunlu: bool = True) -> np.ndarray:
    ham = veri.get(anahtar)
    if ham is None:
        if zorunlu:
            raise ValueError(f"Eksik veri alanı: '{anahtar}'")
        return np.array([], dtype=float)
    arr = np.asarray(ham, dtype=float)
    if arr.ndim != 1:
        raise ValueError(f"'{anahtar}' tek boyutlu dizi olmalı")
    if zorunlu and arr.size == 0:
        raise ValueError(f"'{anahtar}' boş olamaz")
    if arr.size > EN_COK_NOKTA:
        raise ValueError(f"'{anahtar}' en çok {EN_COK_NOKTA} eleman alabilir")
    if arr.size > 0 and not np.all(np.isfinite(arr)):
        raise ValueError(f"'{anahtar}' geçersiz (NaN/sonsuz) değer içeremez")
    return arr


# ---------------------------------------------------------------------------
# Grafik primitifleri
# ---------------------------------------------------------------------------


def _ciz_cubuk(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    etiketler = [_kisalt(e, 14) for e in (veri.get("etiketler") or [])]
    degerler = _dizi(veri, "degerler")
    if len(etiketler) != len(degerler):
        raise ValueError("cubuk: etiketler ve degerler uzunluğu eşit olmalı")
    _nokta_kontrol(len(degerler), "cubuk")

    yatay = bool(veri.get("yatay", False))
    birim = _metin_suz(veri.get("birim", ""))
    vurgu = set(int(i) for i in (veri.get("vurgu") or []))
    ana_renk = _renk(tema, renk_idx)
    vurgu_renk = _renk(tema, renk_idx + 2)

    renkler = [
        vurgu_renk if i in vurgu else _renk(tema, renk_idx + (i % 3) if not vurgu else renk_idx)
        for i in range(len(degerler))
    ]
    if not vurgu and len(degerler) <= 6:
        renkler = [_renk(tema, (renk_idx + i) % len(tema["palet"])) for i in range(len(degerler))]
    elif not vurgu:
        renkler = [ana_renk] * len(degerler)

    pos = np.arange(len(degerler))
    dmin = float(np.min(degerler))
    dmax = float(np.max(degerler))
    span = max(abs(dmin), abs(dmax), 1.0)
    alt_sinir = min(0.0, dmin - span * 0.24)
    ust_sinir = max(0.0, dmax + span * 0.24)
    if ust_sinir <= alt_sinir:
        ust_sinir = alt_sinir + 1.0

    if yatay:
        _eksen_sadele(ax, tema, y_izgara=False, x_izgara=True)
        bars = ax.barh(pos, degerler, height=0.62, color=renkler, alpha=0.92, edgecolor="none", zorder=3)
        if tema["koyu"]:
            for b, c in zip(bars, renkler):
                b.set_edgecolor(to_rgba(c, 0.35))
                b.set_linewidth(0.8)
        if dmin < 0:
            ax.axvline(0, color=tema["kart_kenar"], linewidth=0.9, zorder=2.5)
        ax.set_yticks(pos)
        ax.set_yticklabels(etiketler, color=tema["metin"], fontsize=7.4)
        ax.invert_yaxis()
        ax.set_xlim(alt_sinir, ust_sinir)
        ax.xaxis.set_major_locator(plt.MaxNLocator(4))
        for p, v in zip(pos, degerler):
            ofset = span * 0.025 if v >= 0 else -span * 0.025
            ax.text(v + ofset, p, _sayi_yaz(v, birim), va="center", ha="left" if v >= 0 else "right", fontsize=6.9, color=tema["metin"], fontweight="bold")
    else:
        _eksen_sadele(ax, tema, y_izgara=True, x_izgara=False)
        bars = ax.bar(pos, degerler, width=0.60, color=renkler, alpha=0.92, edgecolor="none", zorder=3)
        if tema["koyu"]:
            for b, c in zip(bars, renkler):
                b.set_edgecolor(to_rgba(c, 0.35))
                b.set_linewidth(0.8)
        if dmin < 0:
            ax.axhline(0, color=tema["kart_kenar"], linewidth=0.9, zorder=2.5)
        ax.set_xticks(pos)
        rot = 22 if max((len(e) for e in etiketler), default=0) > 7 or len(etiketler) > 6 else 0
        ax.set_xticklabels(etiketler, color=tema["metin"], fontsize=6.9, rotation=rot, ha="right" if rot else "center")
        ax.set_ylim(alt_sinir, ust_sinir)
        ax.yaxis.set_major_locator(plt.MaxNLocator(4))
        for p, v in zip(pos, degerler):
            ofset = span * 0.03 if v >= 0 else -span * 0.03
            ax.text(p, v + ofset, _sayi_yaz(v, birim), ha="center", va="bottom" if v >= 0 else "top", fontsize=6.8, color=tema["metin"], fontweight="bold")


def _ciz_cizgi_bant(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    etiketler = [_kisalt(e, 10) for e in (veri.get("etiketler") or [])]
    seriler = veri.get("seriler")
    if not seriler:
        tek = veri.get("degerler")
        if tek is None:
            raise ValueError("cizgi_bant: 'seriler' veya 'degerler' gerekli")
        seriler = [{"ad": _metin_suz(veri.get("seriAdi", "")), "degerler": tek}]

    uzunluk = len(seriler[0].get("degerler") or [])
    _nokta_kontrol(uzunluk, "cizgi_bant")
    x = np.arange(uzunluk)
    if etiketler and len(etiketler) != uzunluk:
        raise ValueError("cizgi_bant: etiketler ve seri uzunluğu eşit olmalı")

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=False)
    alt = _dizi(veri, "alt", zorunlu=False)
    ust = _dizi(veri, "ust", zorunlu=False)
    if alt.size == uzunluk and ust.size == uzunluk:
        bant_renk = _renk(tema, renk_idx)
        ax.fill_between(x, alt, ust, color=bant_renk, alpha=0.14 if tema["koyu"] else 0.16, linewidth=0, zorder=1, label=_metin_suz(veri.get("bantAdi", "Beklenen aralık")))

    tum_y = []
    for i, s in enumerate(seriler[:5]):
        y = np.asarray(s.get("degerler") or [], dtype=float)
        if y.size != uzunluk:
            raise ValueError("cizgi_bant: tüm seriler aynı uzunlukta olmalı")
        c = _renk(tema, renk_idx + i)
        _cizgi_glow(ax, x, y, c, tema, lw=2.1, zorder=3 + i * 0.1, label=_metin_suz(s.get("ad")) or None)
        if uzunluk <= 18:
            ax.scatter(x, y, s=18, color=c, edgecolor=tema["kart_ic"], linewidth=0.7, zorder=4 + i * 0.1)
        tum_y.append(y)

    hedef = veri.get("hedef")
    if hedef is not None:
        h = float(hedef)
        ax.axhline(h, color=tema["uyari"], linestyle="--", linewidth=1.1, alpha=0.85, zorder=2.5, label=_metin_suz(veri.get("hedefAdi", "Hedef")))
        tum_y.append(np.array([h]))

    if alt.size == uzunluk and ust.size == uzunluk:
        tum_y.extend([alt, ust])

    arr_tum = np.concatenate(tum_y)
    ymin, ymax = float(np.min(arr_tum)), float(np.max(arr_tum))
    pad = (ymax - ymin) * 0.16 if ymax > ymin else max(1.0, abs(ymax) * 0.15)
    ax.set_ylim(ymin - pad * 0.7, ymax + pad)
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))

    if etiketler:
        adim = max(1, math.ceil(uzunluk / 7))
        idx = list(range(0, uzunluk, adim))
        if (uzunluk - 1) not in idx and uzunluk <= 14:
            idx.append(uzunluk - 1)
        ax.set_xticks(idx)
        ax.set_xticklabels([etiketler[i] for i in idx], color=tema["metin"], fontsize=6.9)
    else:
        ax.xaxis.set_major_locator(plt.MaxNLocator(6))

    etiketli_var = any(s.get("ad") for s in seriler[:5]) or hedef is not None
    if etiketli_var:
        leg = ax.legend(loc="upper left", frameon=False, fontsize=6.6, ncol=2, handlelength=1.4, labelcolor=tema["metin"])
        for t in leg.get_texts():
            t.set_color(tema["metin"])


def _ciz_dagilim_bant(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    x = _dizi(veri, "x")
    y = _dizi(veri, "y")
    if x.size != y.size:
        raise ValueError("dagilim_bant: x ve y uzunluğu eşit olmalı")
    _nokta_kontrol(x.size, "dagilim_bant")

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=True)
    ana = _renk(tema, renk_idx)
    bant = _renk(tema, renk_idx + 1)

    if x.size >= 2 and float(np.std(x)) > 1e-12:
        egim, kesisim = np.polyfit(x, y, 1)
        xs = np.linspace(float(np.min(x)), float(np.max(x)), 120)
        ys = egim * xs + kesisim
        kalinti = y - (egim * x + kesisim)
        std = float(np.std(kalinti))
        bant_yaricapi = max(std * 1.2, (float(np.max(y)) - float(np.min(y))) * 0.04, 1e-6)
        ax.fill_between(xs, ys - bant_yaricapi, ys + bant_yaricapi, color=bant, alpha=0.14 if tema["koyu"] else 0.12, linewidth=0, zorder=1)
        ax.plot(xs, ys + bant_yaricapi, color=bant, linestyle="--", linewidth=0.9, alpha=0.7, zorder=2)
        ax.plot(xs, ys - bant_yaricapi, color=bant, linestyle="--", linewidth=0.9, alpha=0.7, zorder=2)
        _cizgi_glow(ax, xs, ys, bant, tema, lw=1.9, zorder=2.5)
        disarda = np.abs(kalinti) > bant_yaricapi
    else:
        disarda = np.zeros(x.size, dtype=bool)

    ic = ~disarda
    ax.scatter(x[ic], y[ic], s=26, color=ana, alpha=0.88, edgecolor=tema["kart_ic"], linewidth=0.5, zorder=3.5)
    if np.any(disarda):
        ax.scatter(x[disarda], y[disarda], s=36, color=tema["uyari"], alpha=0.95, edgecolor=tema["kart_ic"], linewidth=0.6, zorder=4)
        etiketler = veri.get("etiketler") or []
        if len(etiketler) == x.size:
            dis_indeks = np.where(disarda)[0][:4]
            for i in dis_indeks:
                ax.annotate(
                    _kisalt(etiketler[i], 10),
                    (x[i], y[i]),
                    xytext=(4, 4),
                    textcoords="offset points",
                    fontsize=6.3,
                    color=tema["uyari"],
                    fontweight="bold",
                )

    x_ad = _metin_suz(veri.get("xAd", ""))
    y_ad = _metin_suz(veri.get("yAd", ""))
    if x_ad:
        ax.set_xlabel(x_ad, color=tema["soluk"], fontsize=6.9, labelpad=2)
    if y_ad:
        ax.set_ylabel(y_ad, color=tema["soluk"], fontsize=6.9, labelpad=2)
    ax.xaxis.set_major_locator(plt.MaxNLocator(4))
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))


def _kovaryans_elips(ax: plt.Axes, gx: np.ndarray, gy: np.ndarray, renk: str, tema: dict[str, Any]) -> None:
    if gx.size < 2:
        return
    mx, my = float(np.mean(gx)), float(np.mean(gy))
    if gx.size >= 3 and float(np.std(gx)) > 1e-12 and float(np.std(gy)) > 1e-12:
        cov = np.cov(gx, gy)
        ozdeger, ozvektor = np.linalg.eigh(cov)
        ozdeger = np.maximum(ozdeger, 1e-9)
        sira = ozdeger.argsort()[::-1]
        ozdeger, ozvektor = ozdeger[sira], ozvektor[:, sira]
        aci = math.degrees(math.atan2(float(ozvektor[1, 0]), float(ozvektor[0, 0])))
        genislik = 2.0 * 1.9 * math.sqrt(float(ozdeger[0]))
        yukseklik = 2.0 * 1.9 * math.sqrt(float(ozdeger[1]))
    else:
        aci = 0.0
        genislik = max(float(np.std(gx)) * 3.5, 0.2)
        yukseklik = max(float(np.std(gy)) * 3.5, 0.2)

    elips = Ellipse(
        xy=(mx, my),
        width=genislik,
        height=yukseklik,
        angle=aci,
        facecolor=to_rgba(renk, 0.09 if tema["koyu"] else 0.08),
        edgecolor=to_rgba(renk, 0.72),
        linewidth=1.1,
        linestyle="-",
        zorder=2,
    )
    ax.add_patch(elips)


def _ciz_kume_aykiri(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    x = _dizi(veri, "x")
    y = _dizi(veri, "y")
    if x.size != y.size:
        raise ValueError("kume_aykiri: x ve y uzunluğu eşit olmalı")
    _nokta_kontrol(x.size, "kume_aykiri")

    ham_gruplar = veri.get("gruplar")
    if ham_gruplar is None:
        gruplar = ["Grup 1"] * x.size
    elif len(ham_gruplar) != x.size:
        raise ValueError("kume_aykiri: gruplar uzunluğu x ile eşit olmalı")
    else:
        gruplar = [_metin_suz(g) for g in ham_gruplar]

    aykiri = set(int(i) for i in (veri.get("aykiri") or []) if 0 <= int(i) < x.size)
    etiketler = veri.get("etiketler") or []

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=True)
    benzersiz = list(dict.fromkeys(gruplar))
    for gi, g_ad in enumerate(benzersiz[:6]):
        mask = np.array([g == g_ad for g in gruplar])
        c = _renk(tema, renk_idx + gi)
        _kovaryans_elips(ax, x[mask], y[mask], c, tema)
        ax.scatter(x[mask], y[mask], s=26, color=c, alpha=0.9, edgecolor=tema["kart_ic"], linewidth=0.5, zorder=3, label=_kisalt(g_ad, 14))

    if aykiri:
        ai = sorted(aykiri)
        ax.scatter(x[ai], y[ai], s=145, facecolors="none", edgecolors=tema["uyari"], linewidths=1.3, alpha=0.9, zorder=4)
        ax.scatter(x[ai], y[ai], s=280, facecolors="none", edgecolors=to_rgba(tema["uyari"], 0.35), linewidths=1.0, zorder=3.8)
        ax.scatter(x[ai], y[ai], s=30, color=tema["uyari"], edgecolor=tema["kart_ic"], linewidth=0.6, zorder=4.5)
        if len(etiketler) == x.size:
            for i in ai[:4]:
                ax.annotate(
                    _kisalt(etiketler[i], 10),
                    (x[i], y[i]),
                    xytext=(6, 6),
                    textcoords="offset points",
                    fontsize=6.3,
                    color=tema["uyari"],
                    fontweight="bold",
                )

    # Eksen dışına taşan aykırı halkaları ve etiketleri koru
    ax.margins(x=0.14, y=0.18)

    x_ad = _metin_suz(veri.get("xAd", ""))
    y_ad = _metin_suz(veri.get("yAd", ""))
    if x_ad:
        ax.set_xlabel(x_ad, color=tema["soluk"], fontsize=6.9, labelpad=3)
    if y_ad:
        ax.set_ylabel(y_ad, color=tema["soluk"], fontsize=6.9, labelpad=3)
    ax.xaxis.set_major_locator(plt.MaxNLocator(4))
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))
    if len(benzersiz) > 1:
        leg = ax.legend(
            loc="lower left",
            bbox_to_anchor=(0.0, 1.01),
            frameon=False,
            fontsize=6.3,
            ncol=min(3, len(benzersiz)),
            handletextpad=0.25,
            columnspacing=0.9,
            borderaxespad=0.0,
        )
        for t in leg.get_texts():
            t.set_color(tema["metin"])


def _ciz_isi_haritasi(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], _renk_idx: int) -> None:
    satirlar = [_kisalt(s, 11) for s in (veri.get("satirlar") or [])]
    sutunlar = [_kisalt(s, 6) for s in (veri.get("sutunlar") or [])]
    ham_matris = veri.get("matris") or []
    mat = np.asarray(ham_matris, dtype=float)
    if mat.ndim != 2 or mat.size == 0:
        raise ValueError("isi_haritasi: matris iki boyutlu ve boş olmamalı")
    if satirlar and len(satirlar) != mat.shape[0]:
        raise ValueError("isi_haritasi: satirlar uzunluğu matris satır sayısına eşit olmalı")
    if sutunlar and len(sutunlar) != mat.shape[1]:
        raise ValueError("isi_haritasi: sutunlar uzunluğu matris sütun sayısına eşit olmalı")
    _nokta_kontrol(int(mat.size), "isi_haritasi")

    cmap = LinearSegmentedColormap.from_list("tt_isi", tema["isi_renkler"])
    ax.set_facecolor(tema["kart_ic"])
    im = ax.imshow(mat, cmap=cmap, aspect="auto", interpolation="nearest", zorder=2)

    # Hücreler arası koyu kart boşluğu efekti (Matrix ALS / NMF görünümü)
    ax.set_xticks(np.arange(-0.5, mat.shape[1], 1), minor=True)
    ax.set_yticks(np.arange(-0.5, mat.shape[0], 1), minor=True)
    ax.grid(which="minor", color=tema["kart_ic"], linestyle="-", linewidth=1.6, zorder=3)
    ax.tick_params(which="minor", bottom=False, left=False)

    ax.set_xticks(np.arange(mat.shape[1]))
    ax.set_yticks(np.arange(mat.shape[0]))
    ax.set_xticklabels(sutunlar if sutunlar else [str(i + 1) for i in range(mat.shape[1])], color=tema["metin"], fontsize=6.4)
    ax.set_yticklabels(satirlar if satirlar else [str(i + 1) for i in range(mat.shape[0])], color=tema["metin"], fontsize=6.6)
    ax.tick_params(length=0, pad=3)
    for kenar in ax.spines.values():
        kenar.set_visible(False)

    if mat.shape[0] <= 7 and mat.shape[1] <= 7:
        vmin, vmax = float(np.nanmin(mat)), float(np.nanmax(mat))
        sabit = abs(vmax - vmin) < 1e-12
        esik = vmin + (vmax - vmin) * 0.58
        for r in range(mat.shape[0]):
            for c in range(mat.shape[1]):
                val = float(mat[r, c])
                txt_renk = (tema["metin"] if tema["koyu"] else "#1E293B") if sabit else ("#0F172A" if val >= esik else (tema["metin"] if tema["koyu"] else "#1E293B"))
                ax.text(c, r, _sayi_yaz(val), ha="center", va="center", fontsize=6.2, fontweight="bold", color=txt_renk, zorder=4)
    else:
        _ = im


def _kde_egri(degerler: np.ndarray, grid: np.ndarray) -> np.ndarray:
    n = degerler.size
    std = float(np.std(degerler))
    if std < 1e-12:
        span = max(float(np.max(grid) - np.min(grid)), 1.0)
        bw = span * 0.04
    else:
        bw = 1.06 * std * (n ** (-0.2))
        bw = max(bw, 1e-6)
    fark = (grid[:, None] - degerler[None, :]) / bw
    yogunluk = np.mean(np.exp(-0.5 * fark * fark), axis=1) / (bw * math.sqrt(2.0 * math.pi))
    return yogunluk


def _ciz_yogunluk(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    seriler = veri.get("seriler") or []
    if not seriler:
        tek = veri.get("degerler")
        if tek is None:
            raise ValueError("yogunluk: 'seriler' veya 'degerler' gerekli")
        seriler = [{"ad": _metin_suz(veri.get("seriAdi", "")), "degerler": tek}]

    arrays = []
    for s in seriler[:3]:
        a = np.asarray(s.get("degerler") or [], dtype=float)
        _nokta_kontrol(a.size, "yogunluk")
        arrays.append((_metin_suz(s.get("ad", "")), a))

    birlesik = np.concatenate([a for _, a in arrays])
    xmin, xmax = float(np.min(birlesik)), float(np.max(birlesik))
    pad = (xmax - xmin) * 0.22 if xmax > xmin else max(1.0, abs(xmax) * 0.25)
    grid = np.linspace(xmin - pad, xmax + pad, 220)

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=False)
    ymax = 0.0
    for i, (ad, a) in enumerate(arrays):
        c = _renk(tema, renk_idx + i)
        yd = _kde_egri(a, grid)
        ymax = max(ymax, float(np.max(yd)))
        ax.fill_between(grid, 0, yd, color=c, alpha=0.16 if tema["koyu"] else 0.14, linewidth=0, zorder=2 + i * 0.1)
        _cizgi_glow(ax, grid, yd, c, tema, lw=2.0, zorder=3 + i * 0.1, label=ad or None)
        med = float(np.median(a))
        ax.axvline(med, color=c, linestyle="--", linewidth=0.95, alpha=0.75, zorder=2.5)

    ax.set_ylim(0, ymax * 1.24 if ymax > 0 else 1.0)
    ax.set_yticks([])
    ax.spines["left"].set_visible(False)
    ax.xaxis.set_major_locator(plt.MaxNLocator(5))
    x_ad = _metin_suz(veri.get("xAd", ""))
    if x_ad:
        ax.set_xlabel(x_ad, color=tema["soluk"], fontsize=6.9, labelpad=2)
    if any(ad for ad, _ in arrays):
        leg = ax.legend(loc="upper right", frameon=False, fontsize=6.5, handlelength=1.4)
        for t in leg.get_texts():
            t.set_color(tema["metin"])


def _ciz_esik_egri(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    x = _dizi(veri, "x")
    y = _dizi(veri, "y")
    if x.size != y.size:
        raise ValueError("esik_egri: x ve y uzunluğu eşit olmalı")
    _nokta_kontrol(x.size, "esik_egri")

    esik_x = float(np.median(x)) if veri.get("esikX") is None else float(veri["esikX"])
    esik_y = 0.5 if veri.get("esikY") is None else float(veri["esikY"])

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=True)
    alt_renk = _renk(tema, renk_idx + 2)
    ust_renk = _renk(tema, renk_idx)
    egri_renk = _renk(tema, renk_idx + 1)

    ust_mask = y >= esik_y
    ax.scatter(x[~ust_mask], y[~ust_mask], s=26, color=alt_renk, alpha=0.88, edgecolor=tema["kart_ic"], linewidth=0.5, zorder=3, label=_metin_suz(veri.get("altEtiket", "Eşik altı")))
    ax.scatter(x[ust_mask], y[ust_mask], s=26, color=ust_renk, alpha=0.92, edgecolor=tema["kart_ic"], linewidth=0.5, zorder=3, label=_metin_suz(veri.get("ustEtiket", "Eşik üstü")))

    # Yumuşak lojistik S-eğrisi (ölçeklendirilmiş sigmoid uyumu)
    xs = np.linspace(float(np.min(x)), float(np.max(x)), 160)
    span_x = max(float(np.std(x)), 1e-6)
    k = (2.6 / span_x) if veri.get("egim") is None else float(veri["egim"])
    ymin, ymax = float(np.min(y)), float(np.max(y))
    y_aralik = ymax - ymin if ymax > ymin else 1.0
    egri = ymin + y_aralik / (1.0 + np.exp(-np.clip(k * (xs - esik_x), -20, 20)))
    _cizgi_glow(ax, xs, egri, egri_renk, tema, lw=2.2, zorder=3.8)

    ax.axvline(esik_x, color=tema["soluk"], linestyle="--", linewidth=0.95, alpha=0.8, zorder=2)
    ax.axhline(esik_y, color=tema["uyari"], linestyle=":", linewidth=0.95, alpha=0.75, zorder=2)

    x_ad = _metin_suz(veri.get("xAd", ""))
    y_ad = _metin_suz(veri.get("yAd", ""))
    if x_ad:
        ax.set_xlabel(x_ad, color=tema["soluk"], fontsize=6.9, labelpad=2)
    if y_ad:
        ax.set_ylabel(y_ad, color=tema["soluk"], fontsize=6.9, labelpad=2)
    ax.xaxis.set_major_locator(plt.MaxNLocator(5))
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))
    leg = ax.legend(loc="upper left", frameon=False, fontsize=6.4, handletextpad=0.3)
    for t in leg.get_texts():
        t.set_color(tema["metin"])


def _ciz_basamak_yol(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    degerler = _dizi(veri, "degerler")
    _nokta_kontrol(degerler.size, "basamak_yol")
    etiketler = [_kisalt(e, 6) for e in (veri.get("etiketler") or [])]
    if etiketler and len(etiketler) != degerler.size:
        raise ValueError("basamak_yol: etiketler ve degerler uzunluğu eşit olmalı")

    n = degerler.size
    x = np.arange(n)
    renk = _renk(tema, renk_idx)
    hedef_renk = _renk(tema, renk_idx + 3)

    _eksen_sadele(ax, tema, y_izgara=False, x_izgara=False)
    dmin = float(np.min(degerler))
    dmax = float(np.max(degerler))
    if veri.get("hedef") is not None:
        h_val = float(veri["hedef"])
        dmin = min(dmin, h_val)
        dmax = max(dmax, h_val)
    vmin = min(0.0, dmin) if dmin >= 0 else dmin - max(abs(dmin) * 0.14, 0.5)
    pad = max((dmax - vmin) * 0.16, 0.5)
    ymax = dmax + pad

    # Arka plan ızgara hücreleri (Q-learning / PPO tarzı)
    satir_say = 5
    sutun_say = min(n, 12)
    dx = (n - 0.2) / max(1, sutun_say)
    dy = (ymax - vmin) / satir_say
    for r in range(satir_say):
        for c in range(sutun_say):
            # Yolun geçtiği hücreleri hafif vurgula
            merkez_x = -0.35 + (c + 0.5) * dx
            ix = min(n - 1, max(0, int(round(merkez_x))))
            y_ust = vmin + (r + 1) * dy
            y_alt = vmin + r * dy
            aktif = y_alt <= degerler[ix] <= y_ust
            hucre_renk = to_rgba(renk, 0.22 if aktif else 0.04) if tema["koyu"] else to_rgba(renk, 0.16 if aktif else 0.03)
            ax.add_patch(Rectangle((-0.35 + c * dx, y_alt + dy * 0.06), dx * 0.88, dy * 0.84, facecolor=hucre_renk, edgecolor=tema["izgara"], linewidth=0.5, zorder=1))

    _cizgi_glow(ax, x, degerler, renk, tema, lw=2.3, drawstyle="steps-post", zorder=3)
    ax.scatter(x, degerler, s=26, color=renk, edgecolor=tema["kart_ic"], linewidth=0.7, zorder=4)
    ax.scatter([x[-1]], [degerler[-1]], s=68, color=hedef_renk, edgecolor=tema["kart_ic"], linewidth=1.0, zorder=5)

    if veri.get("hedef") is not None:
        h = float(veri["hedef"])
        ax.axhline(h, color=tema["uyari"], linestyle="--", linewidth=1.1, alpha=0.85, zorder=2.5, label=_metin_suz(veri.get("hedefAdi", "Yıl sonu bütçe")))
        leg = ax.legend(loc="upper left", frameon=False, fontsize=6.5)
        for t in leg.get_texts():
            t.set_color(tema["metin"])

    ax.set_xlim(-0.5, n - 0.4)
    ax.set_ylim(vmin, ymax)
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))
    if etiketler:
        adim = max(1, math.ceil(n / 7))
        idx = list(range(0, n, adim))
        ax.set_xticks(idx)
        ax.set_xticklabels([etiketler[i] for i in idx], color=tema["metin"], fontsize=6.7)
    else:
        ax.xaxis.set_major_locator(plt.MaxNLocator(6))


def _ciz_agac(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    kok = veri.get("kok")
    if not isinstance(kok, dict) or not kok.get("ad"):
        raise ValueError("agac: 'kok' nesnesi ve 'ad' alanı gerekli")

    ax.set_facecolor(tema["kart_ic"])
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    # Yaprak sayısına göre x konumlarını hesapla (derinlik <= 4 ile sınırlı)
    def yaprak_say(n: dict[str, Any], d: int = 1) -> int:
        alt = n.get("alt") or []
        return 1 if (not alt or d >= 4) else sum(yaprak_say(a, d + 1) for a in alt)

    derinlik_max = 1

    def derinlik_bul(n: dict[str, Any], d: int) -> None:
        nonlocal derinlik_max
        derinlik_max = max(derinlik_max, d)
        if d >= 4:
            return
        for a in (n.get("alt") or []):
            derinlik_bul(a, d + 1)

    derinlik_bul(kok, 1)

    dugumler: list[tuple[float, float, int, str, str | None]] = []
    kenarlar: list[tuple[float, float, float, float, int]] = []

    def yerlestir(n: dict[str, Any], d: int, x0: float, x1: float, ebeveyn: tuple[float, float] | None, renk_i: int) -> None:
        if d > 4:
            return
        mx = (x0 + x1) / 2.0
        y = 0.84 if derinlik_max == 1 else 0.86 - (d - 1) * (0.68 / (derinlik_max - 1))
        dugumler.append((mx, y, d, _kisalt(n.get("ad", ""), 14), _kisalt(n.get("deger", ""), 10) if n.get("deger") is not None else None))
        if ebeveyn is not None:
            kenarlar.append((ebeveyn[0], ebeveyn[1], mx, y, renk_i))
        alt = n.get("alt") or []
        if alt and d < 4:
            toplam = sum(yaprak_say(a, d + 1) for a in alt)
            cur = x0
            for idx, a in enumerate(alt):
                pay = (x1 - x0) * (yaprak_say(a, d + 1) / toplam)
                alt_renk = renk_idx + idx if d == 1 else renk_i
                yerlestir(a, d + 1, cur, cur + pay, (mx, y), alt_renk)
                cur += pay

    yerlestir(kok, 1, 0.04, 0.96, None, renk_idx)

    for x0, y0, x1, y1, ri in kenarlar:
        c = _renk(tema, ri)
        ys = np.linspace(y0, y1, 40)
        t = (ys - y0) / (y1 - y0) if y1 != y0 else np.zeros_like(ys)
        s = t * t * (3 - 2 * t)
        xs = x0 + (x1 - x0) * s
        _cizgi_glow(ax, xs, ys, c, tema, lw=1.6, zorder=1.5)

    for idx, (mx, my, d, ad, deg) in enumerate(dugumler):
        c = _renk(tema, renk_idx + (0 if d == 1 else min(idx, 5)))
        kutu_g = 0.24 if d == 1 else (0.19 if d == 2 else 0.135)
        kutu_y = 0.13 if d <= 2 else 0.12
        patch = FancyBboxPatch(
            (mx - kutu_g / 2, my - kutu_y / 2),
            kutu_g,
            kutu_y,
            boxstyle="round,pad=0.008,rounding_size=0.03",
            facecolor=tema["etiket_zemin"],
            edgecolor=c,
            linewidth=1.3 if d == 1 else 1.0,
            zorder=3,
        )
        ax.add_patch(patch)
        if deg:
            ax.text(mx, my + kutu_y * 0.14, ad, ha="center", va="center", fontsize=6.4 if d <= 2 else 5.8, color=tema["baslik"], fontweight="bold", zorder=4)
            ax.text(mx, my - kutu_y * 0.22, deg, ha="center", va="center", fontsize=5.8 if d <= 2 else 5.4, color=c, fontweight="bold", zorder=4)
        else:
            ax.text(mx, my, ad, ha="center", va="center", fontsize=6.5 if d <= 2 else 5.8, color=tema["baslik"], fontweight="bold", zorder=4)


def _ciz_halka(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    """Donut / pay dağılımı: solda halka + merkez özet, sağda renkli yüzdeli liste."""
    degerler = _dizi(veri, "degerler")
    ham_etiketler = veri.get("etiketler") or []
    if len(ham_etiketler) != len(degerler):
        raise ValueError("halka: etiketler ve degerler uzunluğu eşit olmalı")
    _nokta_kontrol(len(degerler), "halka")
    etiketler = [_kisalt(e, 16) for e in ham_etiketler]
    if np.any(degerler < 0):
        raise ValueError("halka: negatif değer desteklenmez")
    toplam = float(np.sum(degerler))
    if not math.isfinite(toplam) or toplam <= 0:
        raise ValueError("halka: toplam sıfırdan büyük ve sonlu olmalı")

    birim = _kisalt(veri.get("birim", ""), 16)
    # En çok 8 dilim; fazlası "Diğer" olarak toplanır
    ciftler = sorted(zip(etiketler, degerler.tolist()), key=lambda x: x[1], reverse=True)
    if len(ciftler) > 8:
        diger = sum(v for _, v in ciftler[7:])
        ciftler = ciftler[:7] + [("Diğer", diger)]
    ciftler = [(e, v) for e, v in ciftler if v > 0]
    v_son = [v for _, v in ciftler]
    renkler = [_renk(tema, renk_idx + i) for i in range(len(v_son))]

    ax.set_facecolor(tema["kart_ic"])
    ax.axis("off")

    # Dilimleri çiz
    ax.pie(
        v_son,
        colors=renkler,
        startangle=90,
        counterclock=False,
        radius=0.84,
        center=(-0.28, 0.0),
        wedgeprops={"width": 0.28, "edgecolor": tema["kart_ic"], "linewidth": 2.0},
    )
    # ax.pie eksen sınırlarını sıfırladığı için xlim/ylim çağrısını pie sonrası yap
    ax.set_xlim(-1.22, 2.48)
    ax.set_ylim(-1.02, 1.02)
    ax.set_aspect("equal")

    ham_merkez = veri.get("merkezMetin")
    merkez_metin = _kisalt(_sayi_yaz(toplam, birim) if (ham_merkez is None or str(ham_merkez) == "") else ham_merkez, 14)
    ham_alt = veri.get("merkezAlt")
    merkez_alt = _kisalt("toplam" if (ham_alt is None or str(ham_alt) == "") else ham_alt, 14)
    ax.text(-0.28, 0.06, merkez_metin, ha="center", va="center", fontsize=11.0, fontweight="bold", color=tema["baslik"], zorder=4)
    ax.text(-0.28, -0.14, merkez_alt, ha="center", va="center", fontsize=6.6, color=tema["soluk"], zorder=4)

    # Sağda çakışmasız liste
    n = len(v_son)
    y_ust = 0.68 if n <= 6 else 0.78
    y_alt = -0.68 if n <= 6 else -0.78
    adim = 0.0 if n == 1 else (y_ust - y_alt) / (n - 1)
    for i, (ad, val) in enumerate(ciftler):
        yy = 0.0 if n == 1 else y_ust - i * adim
        yuzde = (val / toplam) * 100.0
        yuzde_yazi = "<%1" if 0 < yuzde < 0.5 else f"%{yuzde:.0f}"
        ax.scatter([0.82], [yy], s=32, color=renkler[i], edgecolor="none", zorder=4)
        ax.text(0.92, yy, _kisalt(ad, 15), ha="left", va="center", fontsize=6.8, color=tema["metin"], zorder=4)
        ax.text(2.40, yy, yuzde_yazi, ha="right", va="center", fontsize=6.8, fontweight="bold", color=renkler[i], zorder=4)


def _ciz_selale(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    """Şelale / maliyet köprüsü: toplamlar 0'dan, ara adımlar önceki toplamdan çizilir."""
    degerler = _dizi(veri, "degerler")
    ham_etiketler = veri.get("etiketler") or []
    if len(ham_etiketler) != len(degerler):
        raise ValueError("selale: etiketler ve degerler uzunluğu eşit olmalı")
    _nokta_kontrol(len(degerler), "selale")
    etiketler = [_kisalt(e, 11) for e in ham_etiketler]

    ham_toplamlar = veri.get("toplamlar")
    if ham_toplamlar is None:
        toplamlar: set[int] = set()
    elif isinstance(ham_toplamlar, list):
        toplamlar = {int(i) for i in ham_toplamlar if not isinstance(i, bool) and 0 <= int(i) < len(degerler)}
    else:
        raise ValueError("selale: 'toplamlar' indeks listesi olmalı")
    birim = _kisalt(veri.get("birim", ""), 16)
    renk_toplam = _renk(tema, renk_idx + 1)
    renk_artis = _renk(tema, 0)
    renk_azalis = tema["uyari"]

    baslangic: list[float] = []
    yukseklik: list[float] = []
    renkler: list[str] = []
    seviye = 0.0
    bitis_noktalari: list[float] = []

    for i, v in enumerate(degerler.tolist()):
        if i in toplamlar:
            baslangic.append(0.0)
            yukseklik.append(v)
            renkler.append(renk_toplam)
            seviye = v
        else:
            baslangic.append(seviye)
            yukseklik.append(v)
            renkler.append(renk_artis if v >= 0 else renk_azalis)
            seviye += v
        bitis_noktalari.append(seviye)

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=False)
    pos = np.arange(len(degerler))
    ax.bar(pos, yukseklik, bottom=baslangic, width=0.58, color=renkler, alpha=0.92, edgecolor="none", zorder=3)

    # Çubuklar arası ince kesikli köprü çizgileri
    for i in range(len(degerler) - 1):
        ax.plot([pos[i] + 0.29, pos[i + 1] - 0.29], [bitis_noktalari[i], bitis_noktalari[i]], color=tema["soluk"], linestyle=":", linewidth=0.9, zorder=2.5)

    tum_uclar = [0.0] + baslangic + [b + h for b, h in zip(baslangic, yukseklik)]
    ymin, ymax = min(tum_uclar), max(tum_uclar)
    span = max(ymax - ymin, 1.0)
    ax.set_ylim(ymin - (span * 0.18 if ymin < 0 else 0.0), ymax + span * 0.24)
    if ymin < 0:
        ax.axhline(0, color=tema["kart_kenar"], linewidth=0.9, zorder=2.5)

    for i, (b, h, v) in enumerate(zip(baslangic, yukseklik, degerler.tolist())):
        if i in toplamlar:
            etiket = _sayi_yaz(v, birim)
            yy = (v + span * 0.03) if v >= 0 else (v - span * 0.03)
            va = "bottom" if v >= 0 else "top"
        else:
            on = "+" if v > 0 else ""
            etiket = f"{on}{_sayi_yaz(v, birim)}"
            ust = max(b, b + h)
            alt = min(b, b + h)
            yy = (ust + span * 0.03) if v >= 0 else (alt - span * 0.03)
            va = "bottom" if v >= 0 else "top"
        ax.text(pos[i], yy, etiket, ha="center", va=va, fontsize=6.4, fontweight="bold", color=tema["metin"])

    ax.set_xticks(pos)
    rot = 20 if max((len(e) for e in etiketler), default=0) > 7 or len(etiketler) > 6 else 0
    ax.set_xticklabels(etiketler, color=tema["metin"], fontsize=6.7, rotation=rot, ha="right" if rot else "center")
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))


def _ciz_hedef_halka(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    """Eşyükselti hedef halkaları üzerinde yakınsama izi (Adam / SGD estetiği)."""
    x = _dizi(veri, "x")
    y = _dizi(veri, "y")
    if x.size != y.size:
        raise ValueError("hedef_halka: x ve y uzunluğu eşit olmalı")
    _nokta_kontrol(x.size, "hedef_halka")

    ham_hx = veri.get("hedefX")
    ham_hy = veri.get("hedefY")
    if isinstance(ham_hx, bool) or isinstance(ham_hy, bool):
        raise ValueError("hedef_halka: hedef koordinatları sayı olmalı")
    hx = float(x[-1]) if ham_hx is None else float(ham_hx)
    hy = float(y[-1]) if ham_hy is None else float(ham_hy)
    if not (math.isfinite(hx) and math.isfinite(hy)):
        raise ValueError("hedef_halka: hedef koordinatları geçersiz")

    etiketler = veri.get("etiketler") or []
    iz_renk = _renk(tema, renk_idx + 1)
    halka_renk = _renk(tema, renk_idx + 4)
    hedef_renk = _renk(tema, 0)

    _eksen_sadele(ax, tema, y_izgara=True, x_izgara=True)
    x_span = float(np.max(np.abs(x - hx)))
    y_span = float(np.max(np.abs(y - hy)))
    xr = max(x_span, float(np.std(x)) * 0.5, 1e-6)
    yr = max(y_span, float(np.std(y)) * 0.5, 1e-6)

    for k in (0.28, 0.52, 0.78, 1.04, 1.32):
        el = Ellipse(
            xy=(hx, hy),
            width=xr * 2.0 * k,
            height=yr * 2.0 * k,
            facecolor="none",
            edgecolor=to_rgba(halka_renk, 0.34 - k * 0.16),
            linewidth=0.9,
            zorder=1.5,
        )
        ax.add_patch(el)

    _cizgi_glow(ax, x, y, iz_renk, tema, lw=2.0, zorder=3)
    ax.scatter(x, y, s=18, color=iz_renk, edgecolor=tema["kart_ic"], linewidth=0.5, zorder=3.5)
    # Başlangıç ve bitiş
    ax.scatter([x[0]], [y[0]], s=46, color=_renk(tema, renk_idx + 2), edgecolor=tema["kart_ic"], linewidth=0.9, zorder=4.2)
    ax.scatter([x[-1]], [y[-1]], s=62, color=hedef_renk, edgecolor=tema["kart_ic"], linewidth=1.0, zorder=4.5)
    # Hedef noktası çift halka
    ax.scatter([hx], [hy], s=140, facecolors="none", edgecolors=hedef_renk, linewidths=1.3, zorder=4.0)
    ax.scatter([hx], [hy], s=26, color=hedef_renk, zorder=4.4)

    if len(etiketler) == x.size and x.size >= 2:
        ax.annotate(_kisalt(etiketler[0], 8), (x[0], y[0]), xytext=(5, 5), textcoords="offset points", fontsize=6.3, color=_renk(tema, renk_idx + 2), fontweight="bold")
        ax.annotate(_kisalt(etiketler[-1], 8), (x[-1], y[-1]), xytext=(5, -10), textcoords="offset points", fontsize=6.3, color=hedef_renk, fontweight="bold")

    ax.margins(x=0.18, y=0.20)
    x_ad = _metin_suz(veri.get("xAd", ""))
    y_ad = _metin_suz(veri.get("yAd", ""))
    if x_ad:
        ax.set_xlabel(x_ad, color=tema["soluk"], fontsize=6.9, labelpad=3)
    if y_ad:
        ax.set_ylabel(y_ad, color=tema["soluk"], fontsize=6.9, labelpad=3)
    ax.xaxis.set_major_locator(plt.MaxNLocator(4))
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))


def _ciz_akis_agi(ax: plt.Axes, veri: dict[str, Any], tema: dict[str, Any], renk_idx: int) -> None:
    """Katmanlı akış ağı (Backprop / DQN / Viterbi estetiği)."""
    katmanlar = veri.get("katmanlar") or []
    baglar = veri.get("baglar") or []
    if not isinstance(katmanlar, list) or len(katmanlar) < 2 or len(katmanlar) > 4:
        raise ValueError("akis_agi: 2..4 katman gerekli")
    if not isinstance(baglar, list) or len(baglar) == 0:
        raise ValueError("akis_agi: 'baglar' boş olamaz")
    if len(baglar) > 200:
        raise ValueError(f"akis_agi: en çok 200 bağ desteklenir (gelen: {len(baglar)})")

    ax.set_facecolor(tema["kart_ic"])
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    konum: dict[str, tuple[float, float, int]] = {}
    dugum_bilgi: list[tuple[float, float, int, str, str | None]] = []
    n_kat = len(katmanlar)
    xs = [0.14 + i * (0.72 / (n_kat - 1)) for i in range(n_kat)]

    for ki, kat in enumerate(katmanlar):
        if not isinstance(kat, list) or len(kat) == 0 or len(kat) > 6:
            raise ValueError(f"akis_agi: katman #{ki + 1} 1..6 düğüm içermeli")
        m = len(kat)
        ys = [0.5] if m == 1 else [0.82 - j * (0.64 / (m - 1)) for j in range(m)]
        for j, d in enumerate(kat):
            if not isinstance(d, dict):
                raise ValueError("akis_agi: her düğüm nesne (dict) olmalı")
            did = str(d.get("id") or "")
            if not did:
                raise ValueError("akis_agi: her düğümde 'id' alanı gerekli")
            if did in konum:
                raise ValueError(f"akis_agi: tekrarlanan düğüm id '{did}'")
            konum[did] = (xs[ki], ys[j], ki)
            dugum_bilgi.append((xs[ki], ys[j], ki, _kisalt(d.get("ad") or did, 13), _kisalt(d.get("deger"), 9) if d.get("deger") is not None else None))

    gecerli_baglar: list[tuple[str, str, float]] = []
    for b in baglar:
        if not isinstance(b, dict):
            continue
        k_id = str(b.get("kaynak") if b.get("kaynak") is not None else "")
        h_id = str(b.get("hedef") if b.get("hedef") is not None else "")
        if k_id not in konum or h_id not in konum:
            continue
        ham_val = b.get("deger", 1.0)
        if ham_val is None or isinstance(ham_val, bool):
            raise ValueError("akis_agi: bağ 'deger' alanı sayı olmalı")
        val = float(ham_val)
        if not math.isfinite(val) or val < 0:
            raise ValueError("akis_agi: bağ değerleri sonlu ve negatif olmamalı")
        gecerli_baglar.append((k_id, h_id, val))

    if not gecerli_baglar:
        raise ValueError("akis_agi: düğümlerle eşleşen geçerli bağ yok")
    max_v = max(v for _, _, v in gecerli_baglar) or 1.0

    for k_id, h_id, val in gecerli_baglar:
        x0, y0, ki = konum[k_id]
        x1, y1, _ = konum[h_id]
        lw = 1.0 + 4.2 * (val / max_v)
        c = _renk(tema, renk_idx + ki)
        t = np.linspace(0.0, 1.0, 40)
        s = t * t * (3.0 - 2.0 * t)
        bx = x0 + (x1 - x0) * t
        by = y0 + (y1 - y0) * s
        ax.plot(bx, by, color=c, linewidth=lw * 1.6, alpha=0.14 if tema["koyu"] else 0.12, solid_capstyle="round", zorder=1.2)
        ax.plot(bx, by, color=c, linewidth=lw, alpha=0.68 if tema["koyu"] else 0.62, solid_capstyle="round", zorder=1.5)

    for mx, my, ki, ad, deg in dugum_bilgi:
        c = _renk(tema, renk_idx + ki)
        kw_d = 0.21 if n_kat <= 3 else 0.17
        kh_d = 0.14
        ax.add_patch(
            FancyBboxPatch(
                (mx - kw_d / 2, my - kh_d / 2),
                kw_d,
                kh_d,
                boxstyle="round,pad=0.008,rounding_size=0.03",
                facecolor=tema["etiket_zemin"],
                edgecolor=c,
                linewidth=1.2,
                zorder=3,
            )
        )
        if deg:
            ax.text(mx, my + kh_d * 0.15, ad, ha="center", va="center", fontsize=6.1, color=tema["baslik"], fontweight="bold", zorder=4)
            ax.text(mx, my - kh_d * 0.22, deg, ha="center", va="center", fontsize=5.6, color=c, fontweight="bold", zorder=4)
        else:
            ax.text(mx, my, ad, ha="center", va="center", fontsize=6.2, color=tema["baslik"], fontweight="bold", zorder=4)


CIZICILER = {
    "cubuk": _ciz_cubuk,
    "cizgi_bant": _ciz_cizgi_bant,
    "dagilim_bant": _ciz_dagilim_bant,
    "kume_aykiri": _ciz_kume_aykiri,
    "isi_haritasi": _ciz_isi_haritasi,
    "yogunluk": _ciz_yogunluk,
    "esik_egri": _ciz_esik_egri,
    "basamak_yol": _ciz_basamak_yol,
    "agac": _ciz_agac,
    "halka": _ciz_halka,
    "selale": _ciz_selale,
    "hedef_halka": _ciz_hedef_halka,
    "akis_agi": _ciz_akis_agi,
}


# ---------------------------------------------------------------------------
# Ana yerleşim ve çıktı
# ---------------------------------------------------------------------------


def _otomatik_sutun(kart_sayisi: int) -> int:
    if kart_sayisi <= 1:
        return 1
    if kart_sayisi == 2:
        return 2
    if kart_sayisi == 3:
        return 3
    if kart_sayisi == 4:
        return 2
    if kart_sayisi <= 9:
        return 3
    return 4


def _spec_dogrula(spec: dict[str, Any], bicim: str) -> tuple[str, int, int, list[dict[str, Any]]]:
    if bicim not in GECERLI_BICIMLER:
        raise ValueError(f"Desteklenmeyen biçim: {bicim} (geçerli: {', '.join(GECERLI_BICIMLER)})")
    if not isinstance(spec, dict):
        raise ValueError("spec bir sözlük olmalı")
    tema_adi = str(spec.get("tema") or "koyu_neon")
    if tema_adi not in TEMALAR:
        raise ValueError(f"Bilinmeyen tema: {tema_adi} (geçerli: {', '.join(TEMALAR)})")
    kartlar = spec.get("kartlar")
    if not isinstance(kartlar, list) or len(kartlar) == 0:
        raise ValueError("kartlar boş olamaz")
    if len(kartlar) > EN_COK_KART:
        raise ValueError(f"Bir raporda en çok {EN_COK_KART} kart olabilir (gelen: {len(kartlar)})")
    for i, k in enumerate(kartlar):
        if not isinstance(k, dict) or k.get("tur") not in CIZICILER:
            raise ValueError(f"Kart #{i + 1}: geçersiz grafik türü '{k.get('tur') if isinstance(k, dict) else k}'")
        if not isinstance(k.get("veri"), dict):
            raise ValueError(f"Kart #{i + 1}: 'veri' nesnesi gerekli")
    dpi = int(spec.get("dpi") or 180)
    if dpi < MIN_DPI or dpi > MAX_DPI:
        raise ValueError(f"dpi {MIN_DPI}–{MAX_DPI} arasında olmalı")
    sutun = int(spec["sutun"]) if spec.get("sutun") is not None else _otomatik_sutun(len(kartlar))
    sutun = max(1, min(4, sutun))
    return tema_adi, dpi, sutun, kartlar


@yontem("grafik.uret")
def uret(spec: dict[str, Any], yol: str, bicim: str = "png") -> dict[str, Any]:
    """Koyu-neon veya açık baskı temalı çok kartlı görsel rapor (PNG / PDF) üretir."""
    bicim = str(bicim or "png").lower()
    tema_adi, dpi, sutun, kartlar = _spec_dogrula(spec, bicim)
    tema = TEMALAR[tema_adi]
    satir = math.ceil(len(kartlar) / sutun)

    plt.rcParams["font.family"] = "DejaVu Sans"
    plt.rcParams["axes.unicode_minus"] = False
    plt.rcParams["text.parse_math"] = False

    kart_g_inc = 4.65 if sutun <= 3 else 4.05
    kart_y_inc = 3.25 if satir <= 3 else 2.85
    ust_bosluk_inc = 1.15
    alt_bosluk_inc = 0.45
    yan_bosluk_inc = 0.36
    ara_x_inc = 0.28
    ara_y_inc = 0.30

    fig_w = yan_bosluk_inc * 2 + sutun * kart_g_inc + (sutun - 1) * ara_x_inc
    fig_h = ust_bosluk_inc + alt_bosluk_inc + satir * kart_y_inc + (satir - 1) * ara_y_inc

    fig = plt.figure(figsize=(fig_w, fig_h), dpi=dpi, facecolor=tema["zemin"])
    try:
        # Üst başlık şeridi
        baslik = _kisalt(spec.get("baslik") or "Görsel Rapor", 72)
        alt_baslik = _kisalt(spec.get("altBaslik") or "", 110)
        sag_etiket = _kisalt(spec.get("sagEtiket") or "", 36)
        alt_not = _kisalt(spec.get("altNot") or "", 150)

        sol_oran = yan_bosluk_inc / fig_w
        sag_oran = 1.0 - yan_bosluk_inc / fig_w
        ust_y = 1.0 - 0.32 / fig_h

        fig.text(sol_oran, ust_y, baslik, fontsize=20 if sutun >= 3 else 17, fontweight="bold", color=tema["baslik"], va="top", ha="left")
        if alt_baslik:
            fig.text(sol_oran, ust_y - 0.42 / fig_h, alt_baslik, fontsize=10.5, color=tema["alt_baslik"], va="top", ha="left", fontweight="bold")
        if sag_etiket:
            fig.text(sag_oran, ust_y - 0.08 / fig_h, sag_etiket, fontsize=9.2, color=tema["soluk"], va="top", ha="right", fontweight="bold")

        # İnce üst ayraç çizgisi
        ayrac_y = 1.0 - (ust_bosluk_inc - 0.16) / fig_h
        fig.lines.append(
            plt.Line2D([sol_oran, sag_oran], [ayrac_y, ayrac_y], transform=fig.transFigure, color=tema["kart_kenar"], linewidth=1.0)
        )

        # Kart yerleşimleri (figür koordinatlarında)
        for idx, kart in enumerate(kartlar):
            r = idx // sutun
            c = idx % sutun
            renk_idx = int(kart["renk"]) if kart.get("renk") is not None else idx
            v_renk = _renk(tema, renk_idx)

            x0_inc = yan_bosluk_inc + c * (kart_g_inc + ara_x_inc)
            y_ust_inc = fig_h - ust_bosluk_inc - r * (kart_y_inc + ara_y_inc)
            y0_inc = y_ust_inc - kart_y_inc

            x0 = x0_inc / fig_w
            y0 = y0_inc / fig_h
            kw = kart_g_inc / fig_w
            kh = kart_y_inc / fig_h

            # Yuvarlatılmış kart arka planı
            kart_kutu = FancyBboxPatch(
                (x0, y0),
                kw,
                kh,
                boxstyle="round,pad=0.0,rounding_size=0.011",
                transform=fig.transFigure,
                facecolor=tema["kart"],
                edgecolor=tema["kart_kenar"],
                linewidth=1.0,
                zorder=-2,
            )
            fig.patches.append(kart_kutu)

            # Üst ince neon aksan şeridi
            aksan = Rectangle(
                (x0 + kw * 0.04, y0 + kh - 0.032 / fig_h),
                kw * 0.22,
                0.028 / fig_h,
                transform=fig.transFigure,
                facecolor=v_renk,
                edgecolor="none",
                alpha=0.92,
                zorder=3,
            )
            fig.patches.append(aksan)

            # Kart içi çizim alanı (başlık ve alt etiket kartın alt bandında sabitlenir)
            ic_sol = x0 + (0.14 if kart["tur"] in ("agac", "halka", "akis_agi") else 0.46) / fig_w
            if kart["tur"] == "cubuk" and kart["veri"].get("yatay"):
                ic_sol = x0 + 0.92 / fig_w
            elif kart["tur"] == "isi_haritasi":
                ic_sol = x0 + 0.72 / fig_w
            elif kart["tur"] == "yogunluk":
                ic_sol = x0 + 0.26 / fig_w

            ic_sag = x0 + kw - (0.14 if kart["tur"] in ("agac", "halka", "akis_agi") else 0.18) / fig_w
            ic_alt = y0 + (0.86 if kart["tur"] in ("cubuk", "dagilim_bant", "kume_aykiri", "yogunluk", "esik_egri", "selale", "hedef_halka") else 0.72) / fig_h
            ic_ust = y0 + kh - (0.42 if kart["tur"] == "kume_aykiri" else 0.32) / fig_h
            ax = fig.add_axes([ic_sol, ic_alt, ic_sag - ic_sol, ic_ust - ic_alt])
            ax.set_zorder(1)

            # Opsiyonel sağ üst KPI rozeti
            if kart.get("kpi"):
                kpi_metin = _kisalt(kart["kpi"], 22)
                fig.text(
                    x0 + kw - 0.16 / fig_w,
                    y0 + kh - 0.09 / fig_h,
                    kpi_metin,
                    ha="right",
                    va="top",
                    fontsize=7.6,
                    fontweight="bold",
                    color=v_renk,
                    bbox=dict(boxstyle="round,pad=0.25", facecolor=tema["etiket_zemin"], edgecolor=to_rgba(v_renk, 0.45), linewidth=0.7),
                    zorder=5,
                )

            CIZICILER[kart["tur"]](ax, kart["veri"], tema, renk_idx)

            # Kart altı başlık + alt etiket (görseldeki hiyerarşi)
            kart_baslik = _kisalt(kart.get("baslik") or kart["tur"], 40)
            kart_alt = _kisalt(kart.get("altEtiket") or "", 52)
            fig.text(
                x0 + kw / 2.0,
                y0 + 0.36 / fig_h,
                kart_baslik,
                ha="center",
                va="center",
                fontsize=9.4,
                fontweight="bold",
                color=tema["baslik"],
                zorder=5,
            )
            if kart_alt:
                fig.text(
                    x0 + kw / 2.0,
                    y0 + 0.15 / fig_h,
                    kart_alt,
                    ha="center",
                    va="center",
                    fontsize=7.8,
                    color=v_renk,
                    zorder=5,
                )

        if alt_not:
            fig.text(sol_oran, 0.16 / fig_h, alt_not, ha="left", va="center", fontsize=7.6, color=tema["soluk"])
        fig.text(sag_oran, 0.16 / fig_h, "TT Persis · Görsel Rapor", ha="right", va="center", fontsize=7.6, color=tema["soluk"])

        hedef = Path(yol)
        hedef.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(str(hedef), format=bicim, dpi=dpi, facecolor=tema["zemin"])
        boyut = hedef.stat().st_size
        return {
            "yol": str(hedef),
            "bicim": bicim,
            "tema": tema_adi,
            "kartSayisi": len(kartlar),
            "genislikPx": int(round(fig_w * dpi)),
            "yukseklikPx": int(round(fig_h * dpi)),
            "boyutBayt": int(boyut),
        }
    finally:
        plt.close(fig)

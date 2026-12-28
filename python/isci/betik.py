"""Maaş Çalışmaları > Python betiği. Kullanıcının kendi betiğini yerel makinede çalıştırır (ağ/dosya kısıtı yok: yalnız kendi
bilgisayarında kendi yazdığı kod). Kaynak tablolar `veri["Ad"]` (pandas DataFrame) ve `maas` olarak verilir; betik DB'ye yazamaz,
çıktı (stdout, matplotlib şekilleri, `sonuc` DataFrame ve `cikti` sözlüğündeki DataFrame'ler) yalnız geri döner."""
from __future__ import annotations

import base64
import contextlib
import io
import traceback
from typing import Any

from .yontemler import yontem

MAKS_SATIR = 500


def _hucre(v: Any):
    import math

    if v is None:
        return None
    try:
        if isinstance(v, float) and math.isnan(v):
            return None
        if hasattr(v, "item"):
            v = v.item()
    except Exception:  # noqa: BLE001
        pass
    return v if isinstance(v, (int, float, str)) else str(v)


@yontem("betik.calistir")
def calistir(kod: str, kaynaklar: list[dict[str, Any]], maas: str | None = None) -> dict:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import pandas as pd

    veri = {k["ad"]: pd.DataFrame(k["satirlar"], columns=k["basliklar"]) for k in kaynaklar}
    for k in kaynaklar:  # kullanıcının verdiği takma ad aynı tabloya ikinci anahtar olur
        takma = (k.get("takma") or "").strip()
        if takma and takma not in veri:
            veri[takma] = veri[k["ad"]]
    ortam: dict[str, Any] = {"__name__": "betik", "pd": pd, "plt": plt, "veri": veri, "maas": veri.get(maas) if maas else None, "cikti": {}, "yaz": {}}
    try:
        import numpy as np

        ortam["np"] = np
    except Exception:  # noqa: BLE001
        pass
    cikti = io.StringIO()
    hata = None
    plt.close("all")
    with contextlib.redirect_stdout(cikti), contextlib.redirect_stderr(cikti):
        try:
            exec(compile(kod, "<betik>", "exec"), ortam)  # noqa: S102
        except BaseException:  # noqa: BLE001
            hata = traceback.format_exc(limit=-3)
    grafikler = []
    for no in plt.get_fignums():
        fig = plt.figure(no)
        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=120, bbox_inches="tight", facecolor="white")
        grafikler.append(base64.b64encode(buf.getvalue()).decode("ascii"))
    plt.close("all")
    def tabloya(adaylar: dict[str, Any], sinir: int | None) -> list[dict]:
        sonuc_l = []
        for ad, df in adaylar.items():
            if not isinstance(df, pd.DataFrame):
                continue
            d = df if sinir is None else df.head(sinir)
            sonuc_l.append({"ad": str(ad), "basliklar": [str(c) for c in d.columns], "satirlar": [[_hucre(v) for v in r] for r in d.itertuples(index=False)], "kesildi": sinir is not None and len(df) > sinir})
        return sonuc_l

    adaylar = dict(ortam["cikti"]) if isinstance(ortam.get("cikti"), dict) else {}
    if isinstance(ortam.get("sonuc"), pd.DataFrame):
        adaylar = {"sonuc": ortam["sonuc"], **adaylar}
    yazimlar = tabloya(dict(ortam["yaz"]) if isinstance(ortam.get("yaz"), dict) else {}, None)
    return {"stdout": cikti.getvalue()[-20000:], "hata": hata, "grafikler": grafikler, "tablolar": tabloya(adaylar, MAKS_SATIR), "yazimlar": yazimlar}


@yontem("betik.bicimle")
def bicimle(kod: str, satir_uzunlugu: int = 88, tirnak_duzenle: bool = True, sondaki_virgul: bool = True) -> dict:
    """Betik kodunu black ile biçimlendirir (Prettier benzeri). Sözdizimi hatasında kod değişmez, `hata` döner."""
    import black

    mod = black.Mode(
        line_length=max(40, min(int(satir_uzunlugu), 200)),
        string_normalization=bool(tirnak_duzenle),
        magic_trailing_comma=bool(sondaki_virgul),
    )
    try:
        return {"kod": black.format_str(kod, mode=mod), "hata": None}
    except black.InvalidInput as e:
        return {"kod": kod, "hata": f"Biçimlenemedi (sözdizimi hatası): {e}"}

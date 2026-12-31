"""Persis AI yalıtılmış Python analiz, hazır veri bilimi işlemleri ve ileri grafik işçisi.

Güvenlik:
- `analiz.calistir` kodu AST seviyesinde denetlenir; yalnız izin verilen saf matematik/veri modülleri içe aktarılır.
- `os`, `sys`, `subprocess`, `socket`, `urllib`, `http`, `pathlib`, `shutil`, `ctypes`, `importlib`,
  `open`, `eval`, `exec`, `compile`, `__import__`, `getattr`, `setattr`, `delattr`, `globals`, `locals`,
  `vars`, `dir`, `object`, `type` ve herhangi bir `__*__` öznitelik erişimi kesinlikle reddedilir.
- Veritabanına, ağa veya dosya sistemine erişim yoktur; yalnız verilen tablo verisiyle çalışır.
"""
from __future__ import annotations

import ast
import base64
import contextlib
import difflib
import io
import json
import math
import os
import re
import statistics
import subprocess
import sys
import tempfile
import traceback
from collections import Counter
from decimal import Decimal
from typing import Any

from .yontemler import yontem

IZINLI_MODULLER = frozenset({
    "math", "statistics", "decimal", "datetime", "collections", "itertools", "functools", "re", "json",
    "pandas", "numpy", "matplotlib", "matplotlib.pyplot",
    "scipy", "scipy.stats", "scipy.optimize", "sklearn", "statsmodels",
})
YASAK_ISIMLER = frozenset({
    "open", "eval", "exec", "compile", "__import__", "input", "breakpoint", "help",
    "globals", "locals", "vars", "dir", "getattr", "setattr", "delattr", "hasattr",
    "memoryview", "object", "type", "super", "classmethod", "staticmethod", "property",
    "__builtins__", "__loader__", "__spec__", "__package__", "__file__", "__doc__", "__class__",
})
YASAK_OZNITELIKLER = frozenset({
    "func_globals", "gi_frame", "cr_frame", "f_globals", "f_builtins", "tb_frame", "subclasses",
    "format", "format_map",
    "to_csv", "read_csv", "to_excel", "read_excel", "to_pickle", "read_pickle",
    "to_sql", "read_sql", "savefig", "save", "to_parquet", "read_parquet",
    "to_json", "read_json", "fromfile", "tofile", "loadtxt", "savetxt", "load",
    "to_hdf", "read_hdf", "to_feather", "read_feather",
})
SANDBOX_ZAMAN_ASIMI = 15
_DOSYA_SATIR_RE = re.compile(r'File "[^"]*", line (\d+)')
GUVENLI_YAPI_TASLARI = (
    "abs", "all", "any", "bool", "bytes", "chr", "dict", "divmod", "enumerate",
    "filter", "float", "frozenset", "int", "isinstance", "issubclass", "iter",
    "len", "list", "map", "max", "min", "next", "ord", "pow", "print", "range",
    "repr", "reversed", "round", "set", "slice", "sorted", "str", "sum", "tuple", "zip",
    "Exception", "ValueError", "TypeError", "KeyError", "IndexError", "ZeroDivisionError",
)
MAKS_SATIR = 500
MAKS_STDOUT = 40_000
MAKS_GRAFIK = 6


def _hucre(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        return None if (math.isnan(v) or math.isinf(v)) else round(v, 6)
    if hasattr(v, "item"):
        try:
            return _hucre(v.item())
        except Exception:  # noqa: BLE001
            pass
    if isinstance(v, Decimal):
        return str(v)
    return str(v)


def _df_sozluk(df: Any, sinir: int = MAKS_SATIR) -> dict[str, Any]:
    sutunlar = [str(c) for c in list(df.columns)]
    satirlar = [[_hucre(x) for x in row] for row in df.head(sinir).itertuples(index=False, name=None)]
    return {"toplam": int(len(df)), "gosterilen": len(satirlar), "kolonlar": sutunlar, "satirlar": satirlar}


def _ast_denetle(kod: str) -> ast.AST:
    if not isinstance(kod, str) or not kod.strip():
        raise ValueError("Çalıştırılacak Python kodu boş olamaz.")
    if len(kod) > 60_000:
        raise ValueError("Python kodu çok uzun (en çok 60.000 karakter).")
    agac = ast.parse(kod, "<persis-ai-analiz>", "exec")
    for dugum in ast.walk(agac):
        if isinstance(dugum, ast.Import):
            for alias in dugum.names:
                ad = alias.name
                if ad not in IZINLI_MODULLER:
                    raise ValueError(f"Güvenlik: '{ad}' modülünü içe aktarmaya izin verilmiyor.")
        elif isinstance(dugum, ast.ImportFrom):
            mod = dugum.module or ""
            if dugum.level > 0 or mod not in IZINLI_MODULLER:
                raise ValueError(f"Güvenlik: '{mod}' modülünden içe aktarmaya izin verilmiyor.")
            for alias in dugum.names:
                if alias.name == "*" or alias.name.startswith("__"):
                    raise ValueError("Güvenlik: joker veya gizli import kullanılamaz.")
        elif isinstance(dugum, ast.Name):
            if dugum.id in YASAK_ISIMLER or dugum.id.startswith("__"):
                raise ValueError(f"Güvenlik: '{dugum.id}' adı kullanılamaz.")
        elif isinstance(dugum, ast.Attribute):
            if dugum.attr.startswith("__") or dugum.attr in YASAK_OZNITELIKLER:
                raise ValueError(f"Güvenlik: '{dugum.attr}' özniteliğine erişim kapalıdır.")
    return agac


def _traceback_temizle(metin: str) -> str:
    return _DOSYA_SATIR_RE.sub(r'File "<analiz>", line \1', metin)


def _guvenli_import(ad: str, globals_: Any = None, locals_: Any = None, fromlist: Any = (), level: int = 0) -> Any:
    if level != 0 or ad not in IZINLI_MODULLER:
        raise ImportError(f"Güvenlik: '{ad}' modülüne izin verilmiyor.")
    return __import__(ad, globals_, locals_, fromlist, level)


_SANDBOX_RUNNER = r'''
import ast, base64, builtins, contextlib, io, json, math, re, statistics, sys, traceback
from decimal import Decimal

payload = json.loads(sys.stdin.read())
kod = payload["kod"]
tablolar = payload.get("tablolar") or {}
IZINLI_MODULLER = set(payload["izinliModuller"])
GUVENLI_YAPI_TASLARI = payload["guvenliYapiTaslari"]
MAKS_SATIR = int(payload["maksSatir"])
MAKS_STDOUT = int(payload["maksStdout"])
MAKS_GRAFIK = int(payload["maksGrafik"])

def _hucre(v):
    if v is None:
        return None
    if isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        return None if (math.isnan(v) or math.isinf(v)) else round(v, 6)
    if hasattr(v, "item"):
        try:
            return _hucre(v.item())
        except Exception:
            pass
    if isinstance(v, Decimal):
        return str(v)
    return str(v)

def _df_sozluk(df, sinir=MAKS_SATIR):
    sutunlar = [str(c) for c in list(df.columns)]
    satirlar = [[_hucre(x) for x in row] for row in df.head(sinir).itertuples(index=False, name=None)]
    return {"toplam": int(len(df)), "gosterilen": len(satirlar), "kolonlar": sutunlar, "satirlar": satirlar}

def _guvenli_import(ad, globals_=None, locals_=None, fromlist=(), level=0):
    if level != 0 or ad not in IZINLI_MODULLER:
        raise ImportError(f"Güvenlik: '{ad}' modülüne izin verilmiyor.")
    return __import__(ad, globals_, locals_, fromlist, level)

def _tb_temizle(metin):
    return re.sub(r'File "[^"]*", line (\d+)', r'File "<analiz>", line \1', metin)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

agac = ast.parse(kod, "<persis-ai-analiz>", "exec")
guvenli_built = {k: getattr(builtins, k) for k in GUVENLI_YAPI_TASLARI if hasattr(builtins, k)}
guvenli_built["__import__"] = _guvenli_import
veri = {str(k): pd.DataFrame(v) for k, v in tablolar.items()}
ortam = {
    "__builtins__": guvenli_built,
    "pd": pd, "np": np, "plt": plt,
    "math": math, "statistics": statistics, "Decimal": Decimal,
    "veri": veri, "sonuc": None, "cikti": {},
}

stdout_buf = io.StringIO()
hata = None
plt.close("all")
with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stdout_buf):
    try:
        exec(compile(agac, "<persis-ai-analiz>", "exec"), ortam, ortam)
    except BaseException:
        hata = _tb_temizle(traceback.format_exc(limit=-3))

grafikler = []
for no in plt.get_fignums()[:MAKS_GRAFIK]:
    fig = plt.figure(no)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=130, bbox_inches="tight", facecolor="white")
    grafikler.append(base64.b64encode(buf.getvalue()).decode("ascii"))
plt.close("all")

sonuc_obj = ortam.get("sonuc")
if isinstance(sonuc_obj, pd.DataFrame):
    sonuc_veri = _df_sozluk(sonuc_obj)
elif isinstance(sonuc_obj, pd.Series):
    sonuc_veri = {str(k): _hucre(v) for k, v in sonuc_obj.head(MAKS_SATIR).items()}
elif isinstance(sonuc_obj, (dict, list, tuple, int, float, str, bool)) or sonuc_obj is None:
    sonuc_veri = sonuc_obj
else:
    sonuc_veri = str(sonuc_obj)

cikti_tablolar = {}
ham_cikti = ortam.get("cikti")
if isinstance(ham_cikti, dict):
    for k, v in list(ham_cikti.items())[:10]:
        cikti_tablolar[str(k)] = _df_sozluk(v) if isinstance(v, pd.DataFrame) else _hucre(v)

metin = stdout_buf.getvalue()
if len(metin) > MAKS_STDOUT:
    metin = metin[:MAKS_STDOUT] + "\n... (çıktı kısaltıldı)"

sys.stdout.write(json.dumps({
    "stdout": metin,
    "hata": hata,
    "sonuc": sonuc_veri,
    "tablolar": cikti_tablolar,
    "grafikler": grafikler,
}, ensure_ascii=False))
'''


@yontem("analiz.calistir")
def calistir(kod: str, tablolar: dict[str, list[dict[str, Any]]] | None = None) -> dict[str, Any]:
    """AST denetimli, temiz çevre değişkenli, izole alt süreçte çalışan Python analiz yürütücüsü."""
    _ast_denetle(kod)
    payload = json.dumps({
        "kod": kod,
        "tablolar": tablolar or {},
        "izinliModuller": sorted(IZINLI_MODULLER),
        "guvenliYapiTaslari": list(GUVENLI_YAPI_TASLARI),
        "maksSatir": MAKS_SATIR,
        "maksStdout": MAKS_STDOUT,
        "maksGrafik": MAKS_GRAFIK,
    }, ensure_ascii=False)

    with tempfile.TemporaryDirectory(prefix="persis-ai-sbx-") as tmp_dir:
        temiz_env: dict[str, str] = {
            "PATH": os.environ.get("PATH", ""),
            "TEMP": tmp_dir,
            "TMP": tmp_dir,
            "MPLCONFIGDIR": tmp_dir,
            "PYTHONIOENCODING": "utf-8",
            "PYTHONUTF8": "1",
        }
        for anahtar in ("SYSTEMROOT", "WINDIR"):
            if os.environ.get(anahtar):
                temiz_env[anahtar] = os.environ[anahtar]
        try:
            proc = subprocess.run(
                [sys.executable, "-I", "-c", _SANDBOX_RUNNER],
                input=payload,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=SANDBOX_ZAMAN_ASIMI,
                cwd=tmp_dir,
                env=temiz_env,
                check=False,
            )
        except subprocess.TimeoutExpired:
            return {
                "stdout": "",
                "hata": f"Kod çalışma süresi sınırı ({SANDBOX_ZAMAN_ASIMI} sn) aşıldı.",
                "sonuc": None,
                "tablolar": {},
                "grafikler": [],
            }

        if proc.returncode != 0:
            err = _traceback_temizle((proc.stderr or proc.stdout or "Alt süreç hatası.").strip())
            return {
                "stdout": "",
                "hata": err[-1500:],
                "sonuc": None,
                "tablolar": {},
                "grafikler": [],
            }
        try:
            return json.loads(proc.stdout)
        except json.JSONDecodeError:
            return {
                "stdout": "",
                "hata": "Analiz çıktısı ayrıştırılamadı.",
                "sonuc": None,
                "tablolar": {},
                "grafikler": [],
            }


def _sayilar(v: Any) -> list[float]:
    if not isinstance(v, list):
        return []
    out: list[float] = []
    for x in v:
        if isinstance(x, bool):
            continue
        try:
            f = float(str(x).replace(",", ".")) if isinstance(x, str) else float(x)
            if math.isfinite(f):
                out.append(f)
        except Exception:  # noqa: BLE001
            continue
    return out


def _df(satirlar: Any) -> Any:
    import pandas as pd

    if not isinstance(satirlar, list) or not satirlar:
        return pd.DataFrame()
    return pd.DataFrame(satirlar)


def _kmeans_saf(X: Any, k: int, adim: int = 30) -> tuple[list[int], list[list[float]]]:
    import numpy as np

    n = X.shape[0]
    k = max(1, min(k, n))
    rng = np.random.default_rng(42)
    sec = rng.choice(n, size=k, replace=False)
    merkezler = X[sec].astype(float).copy()
    etiket = np.zeros(n, dtype=int)
    for _ in range(adim):
        mesafe = np.linalg.norm(X[:, None, :] - merkezler[None, :, :], axis=2)
        yeni = np.argmin(mesafe, axis=1)
        if np.array_equal(yeni, etiket):
            break
        etiket = yeni
        for i in range(k):
            uye = X[etiket == i]
            if len(uye):
                merkezler[i] = uye.mean(axis=0)
    return [int(x) for x in etiket], [[round(float(v), 4) for v in row] for row in merkezler]


@yontem("analiz.hazir")
def hazir(islem: str, veri: dict[str, Any] | None = None) -> dict[str, Any]:
    """45 parametreli veri bilimi, istatistik, tahmin, anomali, kümeleme ve optimizasyon işlemi."""
    import numpy as np
    import pandas as pd

    p = veri or {}
    if islem == "tanimlayici":
        s = _sayilar(p.get("degerler"))
        if not s:
            return {"hata": "Sayısal değer listesi boş."}
        a = np.array(s, dtype=float)
        return {
            "adet": int(len(a)),
            "toplam": round(float(a.sum()), 4),
            "ortalama": round(float(a.mean()), 4),
            "medyan": round(float(np.median(a)), 4),
            "std": round(float(a.std(ddof=1)) if len(a) > 1 else 0.0, 4),
            "varyans": round(float(a.var(ddof=1)) if len(a) > 1 else 0.0, 4),
            "min": round(float(a.min()), 4),
            "max": round(float(a.max()), 4),
            "aralik": round(float(a.max() - a.min()), 4),
            "q25": round(float(np.percentile(a, 25)), 4),
            "q75": round(float(np.percentile(a, 75)), 4),
            "degiskenlikKatsayisi": round(float(a.std(ddof=1) / a.mean() * 100), 2) if len(a) > 1 and a.mean() != 0 else 0.0,
        }

    if islem == "yuzdelik":
        s = _sayilar(p.get("degerler"))
        dilimler = _sayilar(p.get("dilimler")) or [10, 25, 50, 75, 90, 95]
        if not s:
            return {"hata": "Sayısal değer listesi boş."}
        a = np.array(s, dtype=float)
        return {"adet": int(len(a)), "dilimler": {f"p{int(d)}": round(float(np.percentile(a, min(100, max(0, d)))), 4) for d in dilimler}}

    if islem == "korelasyon":
        df = _df(p.get("satirlar"))
        sayisal = df.select_dtypes(include=[np.number])
        if sayisal.shape[1] < 2:
            return {"hata": "En az 2 sayısal sütun gerekli."}
        corr = sayisal.corr(method=str(p.get("yontem", "pearson"))).round(4)
        return {"kolonlar": list(corr.columns), "matris": {c: {r: _hucre(corr.loc[r, c]) for r in corr.index} for c in corr.columns}}

    if islem == "carpiklik":
        s = _sayilar(p.get("degerler"))
        if len(s) < 3:
            return {"hata": "En az 3 değer gerekli."}
        sr = pd.Series(s, dtype=float)
        return {"carpiklik": _hucre(float(sr.skew())), "basiklik": _hucre(float(sr.kurt()))}

    if islem == "anova":
        gruplar = p.get("gruplar") or {}
        temiz = {str(k): np.array(_sayilar(v), dtype=float) for k, v in gruplar.items() if len(_sayilar(v)) >= 2}
        if len(temiz) < 2:
            return {"hata": "En az 2 grup ve her grupta >= 2 değer gerekli."}
        tum = np.concatenate(list(temiz.values()))
        genel_ort = tum.mean()
        ss_ara = sum(len(v) * ((v.mean() - genel_ort) ** 2) for v in temiz.values())
        ss_ici = sum(((v - v.mean()) ** 2).sum() for v in temiz.values())
        df_ara = len(temiz) - 1
        df_ici = len(tum) - len(temiz)
        ms_ara = ss_ara / df_ara if df_ara else 0.0
        ms_ici = ss_ici / df_ici if df_ici else 0.0
        f_stat = ms_ara / ms_ici if ms_ici > 0 else 0.0
        return {
            "fIstatistigi": round(float(f_stat), 4),
            "dfAra": int(df_ara),
            "dfIci": int(df_ici),
            "grupOrtalamalari": {k: round(float(v.mean()), 4) for k, v in temiz.items()},
            "aciklama": "F değeri büyüdükçe gruplar arası fark belirginleşir (kesin p-değeri için scipy gerekir).",
        }

    if islem == "iki_grup_test":
        a = np.array(_sayilar(p.get("grupA")), dtype=float)
        b = np.array(_sayilar(p.get("grupB")), dtype=float)
        if len(a) < 2 or len(b) < 2:
            return {"hata": "Her iki grupta en az 2 değer gerekli."}
        va = float(a.var(ddof=1)) / len(a)
        vb = float(b.var(ddof=1)) / len(b)
        se = math.sqrt(va + vb)
        t_stat = (float(a.mean()) - float(b.mean())) / se if se > 0 else 0.0
        fark = float(a.mean() - b.mean())
        return {
            "ortA": round(float(a.mean()), 4),
            "ortB": round(float(b.mean()), 4),
            "fark": round(fark, 4),
            "welchT": round(float(t_stat), 4),
            "anlamliIpucu": abs(t_stat) >= 2.0,
        }

    if islem == "ki_kare":
        matris = p.get("matris") or []
        arr = np.array(matris, dtype=float)
        if arr.ndim != 2 or arr.size == 0 or arr.sum() <= 0:
            return {"hata": "Geçerli 2 boyutlu frekans matrisi gerekli."}
        satir_top = arr.sum(axis=1, keepdims=True)
        sutun_top = arr.sum(axis=0, keepdims=True)
        beklenen = (satir_top @ sutun_top) / arr.sum()
        with np.errstate(divide="ignore", invalid="ignore"):
            katki = np.where(beklenen > 0, ((arr - beklenen) ** 2) / beklenen, 0.0)
        return {"kiKare": round(float(katki.sum()), 4), "serbestlik": int((arr.shape[0] - 1) * (arr.shape[1] - 1))}

    if islem == "gini":
        s = sorted([x for x in _sayilar(p.get("degerler")) if x >= 0])
        if not s or sum(s) == 0:
            return {"hata": "Pozitif değer listesi boş."}
        n = len(s)
        top = sum(s)
        gini = (2 * sum((i + 1) * v for i, v in enumerate(s))) / (n * top) - (n + 1) / n
        return {"gini": round(float(gini), 4), "esitlikYorumu": "Düşük (dengeli)" if gini < 0.25 else ("Orta" if gini < 0.4 else "Yüksek yoğunlaşma")}

    if islem == "pareto":
        satirlar = p.get("satirlar") or []
        ad_al = str(p.get("adAlani", "ad"))
        deg_al = str(p.get("degerAlani", "deger"))
        ciftler = sorted([(str(r.get(ad_al, "")), float(r.get(deg_al, 0) or 0)) for r in satirlar], key=lambda x: x[1], reverse=True)
        top = sum(max(0.0, v) for _, v in ciftler) or 1.0
        kum = 0.0
        out = []
        for ad, v in ciftler[:100]:
            kum += max(0.0, v)
            oran = kum / top * 100
            out.append({"ad": ad, "deger": round(v, 2), "payYuzde": round(max(0.0, v) / top * 100, 2), "kumulatifYuzde": round(oran, 2), "sinif": "A" if oran <= 80 else ("B" if oran <= 95 else "C")})
        return {"toplam": round(top, 2), "kalemSayisi": len(ciftler), "satirlar": out}

    if islem == "agirlikli_ortalama":
        deg = _sayilar(p.get("degerler"))
        ag = _sayilar(p.get("agirliklar"))
        n = min(len(deg), len(ag))
        if n == 0 or sum(ag[:n]) == 0:
            return {"hata": "Geçerli değer ve ağırlık listesi gerekli."}
        ort = sum(deg[i] * ag[i] for i in range(n)) / sum(ag[:n])
        return {"agirlikliOrtalama": round(float(ort), 4), "toplamAgirlik": round(float(sum(ag[:n])), 4)}

    if islem in ("trend", "lineer_regresyon", "yil_sonu_projeksiyon"):
        y = _sayilar(p.get("degerler"))
        if len(y) < 2:
            return {"hata": "En az 2 dönem değeri gerekli."}
        x_ham = _sayilar(p.get("x"))
        x = np.array(x_ham[:len(y)], dtype=float) if len(x_ham) >= len(y) else np.arange(len(y), dtype=float)
        ya = np.array(y, dtype=float)
        egim, kesim = np.polyfit(x, ya, 1)
        tahmin = egim * x + kesim
        ss_res = float(((ya - tahmin) ** 2).sum())
        ss_tot = float(((ya - ya.mean()) ** 2).sum())
        r2 = 1.0 - ss_res / ss_tot if ss_tot > 0 else 1.0
        ileri = int(p.get("ileriAdim", 3))
        if islem == "yil_sonu_projeksiyon":
            ileri = max(0, 12 - len(y))
        son_x = float(x[-1])
        gelecek = [round(float(egim * (son_x + i + 1) + kesim), 2) for i in range(min(24, max(0, ileri)))]
        return {
            "egim": round(float(egim), 4),
            "kesim": round(float(kesim), 4),
            "r2": round(float(r2), 4),
            "yon": "artış" if egim > 0 else ("azalış" if egim < 0 else "yatay"),
            "gelecekTahmin": gelecek,
            "mevcutToplam": round(float(ya.sum()), 2),
            "projeksiyonToplam": round(float(ya.sum() + sum(gelecek)), 2),
        }

    if islem == "ustel_tahmin":
        y = _sayilar(p.get("degerler"))
        alfa = min(0.99, max(0.05, float(p.get("alfa", 0.35))))
        ileri = min(24, max(1, int(p.get("ileriAdim", 3))))
        if not y:
            return {"hata": "En az 1 değer gerekli."}
        seviye = y[0]
        gecmis = [round(seviye, 2)]
        for v in y[1:]:
            seviye = alfa * v + (1 - alfa) * seviye
            gecmis.append(round(seviye, 2))
        return {"alfa": alfa, "duzeltilmis": gecmis, "tahmin": [round(seviye, 2)] * ileri}

    if islem == "mevsimsellik":
        y = _sayilar(p.get("degerler"))
        periyot = max(2, int(p.get("periyot", 12)))
        if len(y) < periyot:
            return {"hata": f"En az {periyot} dönem verisi gerekli."}
        genel = sum(y) / len(y) or 1.0
        kovalar: list[list[float]] = [[] for _ in range(periyot)]
        for i, v in enumerate(y):
            kovalar[i % periyot].append(v / genel)
        indeks = [round(sum(k) / len(k), 4) if k else 1.0 for k in kovalar]
        return {"periyot": periyot, "indeksler": indeks}

    if islem == "buyume_hizi":
        y = _sayilar(p.get("degerler"))
        if len(y) < 2:
            return {"hata": "En az 2 değer gerekli."}
        donemsel = [round((y[i] - y[i - 1]) / abs(y[i - 1]) * 100, 2) if y[i - 1] != 0 else None for i in range(1, len(y))]
        cagr = round(((y[-1] / y[0]) ** (1 / (len(y) - 1)) - 1) * 100, 2) if y[0] > 0 and y[-1] > 0 else None
        return {"donemselYuzde": donemsel, "toplamDegisimYuzde": round((y[-1] - y[0]) / abs(y[0]) * 100, 2) if y[0] != 0 else None, "cagrYuzde": cagr}

    if islem == "selale_fark":
        once = {str(k): float(v or 0) for k, v in (p.get("once") or {}).items()}
        sonra = {str(k): float(v or 0) for k, v in (p.get("sonra") or {}).items()}
        anahtarlar = sorted(set(once) | set(sonra))
        farklar = [{"kalem": k, "once": round(once.get(k, 0.0), 2), "sonra": round(sonra.get(k, 0.0), 2), "fark": round(sonra.get(k, 0.0) - once.get(k, 0.0), 2)} for k in anahtarlar]
        return {"onceToplam": round(sum(once.values()), 2), "sonraToplam": round(sum(sonra.values()), 2), "netFark": round(sum(sonra.values()) - sum(once.values()), 2), "kalemler": sorted(farklar, key=lambda x: abs(x["fark"]), reverse=True)}

    if islem == "basabas":
        sabit = float(p.get("sabitMaliyet", 0))
        birim_gelir = float(p.get("birimGelir", 0))
        birim_degisken = float(p.get("birimDegisken", 0))
        katki = birim_gelir - birim_degisken
        if katki <= 0:
            return {"hata": "Birim gelir, birim değişken maliyetten büyük olmalıdır."}
        adet = sabit / katki
        return {"basabasAdet": round(adet, 2), "basabasCiro": round(adet * birim_gelir, 2), "birimKatki": round(katki, 2)}

    if islem in ("zscore_anomali", "iqr_anomali"):
        satirlar = p.get("satirlar") or []
        deg_al = str(p.get("degerAlani", "deger"))
        ad_al = str(p.get("adAlani", "ad"))
        vals = [(str(r.get(ad_al, i)), float(r.get(deg_al, 0) or 0)) for i, r in enumerate(satirlar)]
        if len(vals) < 3:
            return {"hata": "Anomali için en az 3 kayıt gerekli."}
        arr = np.array([v for _, v in vals], dtype=float)
        if islem == "zscore_anomali":
            esik = float(p.get("esik", 2.0))
            ort, sd = float(arr.mean()), float(arr.std(ddof=1)) or 1e-9
            anomaliler = [{"ad": ad, "deger": round(v, 2), "zScore": round((v - ort) / sd, 2)} for ad, v in vals if abs((v - ort) / sd) >= esik]
            return {"ortalama": round(ort, 2), "std": round(sd, 2), "esik": esik, "anomaliSayisi": len(anomaliler), "anomaliler": anomaliler}
        q1, q3 = float(np.percentile(arr, 25)), float(np.percentile(arr, 75))
        iqr = q3 - q1
        carpan = float(p.get("carpan", 1.5))
        alt, ust = q1 - carpan * iqr, q3 + carpan * iqr
        anomaliler = [{"ad": ad, "deger": round(v, 2), "yon": "yüksek" if v > ust else "düşük"} for ad, v in vals if v < alt or v > ust]
        return {"q1": round(q1, 2), "q3": round(q3, 2), "altSinir": round(alt, 2), "ustSinir": round(ust, 2), "anomaliSayisi": len(anomaliler), "anomaliler": anomaliler}

    if islem in ("cok_boyutlu_anomali", "kmeans", "benzerlik_grupla"):
        df = _df(p.get("satirlar"))
        alanlar = [str(a) for a in (p.get("alanlar") or []) if str(a) in df.columns]
        if not alanlar:
            alanlar = list(df.select_dtypes(include=[np.number]).columns)
        if len(df) < 2 or not alanlar:
            return {"hata": "Yeterli satır ve sayısal alan gerekli."}
        X = df[alanlar].apply(pd.to_numeric, errors="coerce").fillna(0.0).to_numpy(dtype=float)
        sd = np.where(X.std(axis=0) > 0, X.std(axis=0), 1.0)
        Z = (X - X.mean(axis=0)) / sd
        ad_al = str(p.get("adAlani", df.columns[0]))
        if islem == "cok_boyutlu_anomali":
            uzaklik = np.linalg.norm(Z, axis=1)
            esik = float(p.get("esik", 2.5))
            anomaliler = [{"ad": str(df.iloc[i][ad_al]), "uzaklik": round(float(uzaklik[i]), 3)} for i in range(len(df)) if uzaklik[i] >= esik]
            return {"alanlar": alanlar, "anomaliSayisi": len(anomaliler), "anomaliler": sorted(anomaliler, key=lambda x: x["uzaklik"], reverse=True)}
        k = max(2, min(int(p.get("k", 3)), len(df)))
        etiketler, merkezler = _kmeans_saf(Z, k)
        return {
            "k": k,
            "alanlar": alanlar,
            "merkezler": merkezler,
            "atamalar": [{"ad": str(df.iloc[i][ad_al]), "kume": int(etiketler[i])} for i in range(min(len(df), MAKS_SATIR))],
            "kumeBoyutlari": dict(Counter(etiketler)),
        }

    if islem == "coklu_regresyon":
        df = _df(p.get("satirlar"))
        hedef = str(p.get("hedef", ""))
        ozellikler = [str(a) for a in (p.get("ozellikler") or []) if str(a) in df.columns]
        if hedef not in df.columns or not ozellikler or len(df) < len(ozellikler) + 1:
            return {"hata": "Hedef, özellik alanları ve yeterli satır gerekli."}
        X = df[ozellikler].apply(pd.to_numeric, errors="coerce").fillna(0.0).to_numpy(dtype=float)
        y = pd.to_numeric(df[hedef], errors="coerce").fillna(0.0).to_numpy(dtype=float)
        Xb = np.column_stack([np.ones(len(X)), X])
        katsayi, _, _, _ = np.linalg.lstsq(Xb, y, rcond=None)
        tahmin = Xb @ katsayi
        ss_res = float(((y - tahmin) ** 2).sum())
        ss_tot = float(((y - y.mean()) ** 2).sum())
        return {
            "kesim": round(float(katsayi[0]), 4),
            "katsayilar": {ozellikler[i]: round(float(katsayi[i + 1]), 4) for i in range(len(ozellikler))},
            "r2": round(float(1 - ss_res / ss_tot) if ss_tot > 0 else 1.0, 4),
        }

    if islem == "monte_carlo":
        baz = float(p.get("bazTutar", 0))
        ort_oran = float(p.get("ortalamaArtisYuzde", 0)) / 100.0
        std_oran = float(p.get("stdYuzde", 5)) / 100.0
        tekrar = min(10_000, max(100, int(p.get("tekrar", 2000))))
        rng = np.random.default_rng(42)
        sonuc = baz * (1.0 + rng.normal(ort_oran, std_oran, size=tekrar))
        return {
            "tekrar": tekrar,
            "ortalama": round(float(sonuc.mean()), 2),
            "p10": round(float(np.percentile(sonuc, 10)), 2),
            "p50": round(float(np.percentile(sonuc, 50)), 2),
            "p90": round(float(np.percentile(sonuc, 90)), 2),
            "min": round(float(sonuc.min()), 2),
            "max": round(float(sonuc.max()), 2),
        }

    if islem == "duyarlilik":
        baz = float(p.get("bazTutar", 0))
        satir = _sayilar(p.get("oranA")) or [0, 5, 10, 15, 20]
        sutun = _sayilar(p.get("oranB")) or [0, 2, 5]
        return {"matris": [{"oranA": a, "degerler": {f"{b}%": round(baz * (1 + a / 100) * (1 + b / 100), 2) for b in sutun}} for a in satir]}

    if islem == "kadro_dengeleme":
        lokasyonlar = p.get("lokasyonlar") or []
        fazla = sorted([{"ad": str(x.get("ad")), "fark": float(x.get("fiili", 0)) - float(x.get("norm", 0))} for x in lokasyonlar if float(x.get("fiili", 0)) > float(x.get("norm", 0))], key=lambda x: x["fark"], reverse=True)
        eksik = sorted([{"ad": str(x.get("ad")), "fark": float(x.get("norm", 0)) - float(x.get("fiili", 0))} for x in lokasyonlar if float(x.get("norm", 0)) > float(x.get("fiili", 0))], key=lambda x: x["fark"], reverse=True)
        oneriler = []
        i = j = 0
        while i < len(fazla) and j < len(eksik):
            adet = min(fazla[i]["fark"], eksik[j]["fark"])
            if adet > 0:
                oneriler.append({"kimden": fazla[i]["ad"], "kime": eksik[j]["ad"], "kisi": round(adet, 2)})
            fazla[i]["fark"] -= adet
            eksik[j]["fark"] -= adet
            if fazla[i]["fark"] <= 1e-6:
                i += 1
            if eksik[j]["fark"] <= 1e-6:
                j += 1
        return {"oneriSayisi": len(oneriler), "oneriler": oneriler}

    if islem == "vardiya_dengeleme":
        saatler = _sayilar(p.get("saatler"))
        if not saatler:
            return {"hata": "Saat listesi boş."}
        ort = sum(saatler) / len(saatler)
        return {"ortalamaSaat": round(ort, 2), "sapma": [round(s - ort, 2) for s in saatler], "maksFark": round(max(saatler) - min(saatler), 2)}

    if islem == "prim_olcekle":
        tutarlar = [max(0.0, x) for x in _sayilar(p.get("tutarlar"))]
        butce = max(0.0, float(p.get("hedefButce", 0)))
        ham = sum(tutarlar)
        carpan = butce / ham if ham > 0 else 0.0
        return {"hamToplam": round(ham, 2), "hedefButce": round(butce, 2), "carpan": round(carpan, 6), "olceklenmis": [round(x * carpan, 2) for x in tutarlar[:MAKS_SATIR]]}

    if islem == "hedef_coz":
        bas = float(p.get("mevcut", 0))
        hedef = float(p.get("hedef", 0))
        fark = hedef - bas
        return {"mevcut": round(bas, 2), "hedef": round(hedef, 2), "fark": round(fark, 2), "gerekliDegisimYuzde": round(fark / abs(bas) * 100, 2) if bas != 0 else None}

    if islem == "bulanik_eslestir":
        kaynak = [str(x) for x in (p.get("kaynak") or [])]
        hedef = [str(x) for x in (p.get("hedef") or [])]
        esik = float(p.get("esik", 0.6))
        sonuc = []
        for k in kaynak[:300]:
            en_iyi = max(hedef, key=lambda h: difflib.SequenceMatcher(None, k.lower(), h.lower()).ratio(), default=None)
            if en_iyi is not None:
                oran = difflib.SequenceMatcher(None, k.lower(), en_iyi.lower()).ratio()
                if oran >= esik:
                    sonuc.append({"kaynak": k, "hedef": en_iyi, "benzerlik": round(oran, 3)})
        return {"eslesenSayisi": len(sonuc), "eslesmeler": sonuc}

    if islem == "yineleme_bul":
        df = _df(p.get("satirlar"))
        alanlar = [str(a) for a in (p.get("alanlar") or list(df.columns)) if str(a) in df.columns]
        if df.empty or not alanlar:
            return {"yinelemeSayisi": 0, "satirlar": []}
        tekrar = df[df.duplicated(subset=alanlar, keep=False)]
        return {"yinelemeSayisi": int(len(tekrar)), **_df_sozluk(tekrar, 200)}

    if islem == "eksik_profil":
        df = _df(p.get("satirlar"))
        if df.empty:
            return {"toplamSatir": 0, "alanlar": {}}
        return {"toplamSatir": int(len(df)), "alanlar": {str(c): {"eksik": int(df[c].isna().sum() + (df[c].astype(str).str.strip() == "").sum()), "benzersiz": int(df[c].nunique(dropna=True))} for c in df.columns}}

    if islem == "pivot":
        df = _df(p.get("satirlar"))
        satir, sutun, deger = str(p.get("satir")), str(p.get("sutun")), str(p.get("deger"))
        pv = pd.pivot_table(df, index=satir, columns=sutun, values=deger, aggfunc=str(p.get("toplama", "sum")), fill_value=0).reset_index()
        return _df_sozluk(pv, 300)

    if islem == "unpivot":
        df = _df(p.get("satirlar"))
        id_vars = [str(a) for a in (p.get("sabitAlanlar") or []) if str(a) in df.columns]
        er = pd.melt(df, id_vars=id_vars, var_name="alan", value_name="deger")
        return _df_sozluk(er, 300)

    if islem == "tablo_birlestir":
        a = _df(p.get("tabloA"))
        b = _df(p.get("tabloB"))
        anahtar = str(p.get("anahtar", ""))
        tur = str(p.get("tur", "outer"))
        if tur not in ("inner", "left", "right", "outer"):
            tur = "outer"
        m = pd.merge(a, b, on=anahtar, how=tur)
        return _df_sozluk(m, 300)

    if islem == "tablo_fark":
        a = _df(p.get("tabloA"))
        b = _df(p.get("tabloB"))
        anahtar = str(p.get("anahtar", ""))
        sa = set(a[anahtar].astype(str)) if anahtar in a.columns else set()
        sb = set(b[anahtar].astype(str)) if anahtar in b.columns else set()
        return {"yalnizA": sorted(sa - sb)[:200], "yalnizB": sorted(sb - sa)[:200], "ortakSayisi": len(sa & sb)}

    if islem == "normalizasyon":
        s = _sayilar(p.get("degerler"))
        if not s:
            return {"hata": "Sayısal değer listesi boş."}
        a = np.array(s, dtype=float)
        if p.get("yontem") == "zscore":
            sd = float(a.std(ddof=1)) or 1.0
            norm = [round(float((v - a.mean()) / sd), 4) for v in a]
        else:
            ar = float(a.max() - a.min()) or 1.0
            norm = [round(float((v - a.min()) / ar), 4) for v in a]
        return {"normDegerler": norm[:MAKS_SATIR]}

    if islem == "tarih_cakisma":
        araliklar = p.get("araliklar") or []
        sirali = sorted([(str(x.get("ad", i)), str(x.get("bas", "")), str(x.get("bit", ""))) for i, x in enumerate(araliklar)], key=lambda x: x[1])
        cakisan = []
        for i in range(len(sirali)):
            for j in range(i + 1, len(sirali)):
                if sirali[j][1] <= sirali[i][2]:
                    cakisan.append({"a": sirali[i][0], "b": sirali[j][0], "kesisimBas": sirali[j][1], "kesisimBit": min(sirali[i][2], sirali[j][2])})
                else:
                    break
        return {"cakismaSayisi": len(cakisan), "cakismalar": cakisan[:200]}

    if islem == "saat_topla":
        degerler = p.get("sureler") or []
        toplam_dk = 0
        for s in degerler:
            st = str(s).strip()
            if ":" in st:
                parca = st.split(":")
                toplam_dk += int(parca[0]) * 60 + int(parca[1])
            else:
                toplam_dk += round(float(st.replace(",", ".")) * 60)
        return {"toplamDakika": toplam_dk, "toplamSaatOndalik": round(toplam_dk / 60, 2), "bicimli": f"{toplam_dk // 60}:{toplam_dk % 60:02d}"}

    if islem == "kurus_topla":
        toplam = Decimal("0")
        for x in (p.get("tutarlar") or []):
            toplam += Decimal(str(x).replace(",", "."))
        return {"toplam": str(toplam.quantize(Decimal("0.01"))), "adet": len(p.get("tutarlar") or [])}

    if islem == "metin_frekans":
        metinler = p.get("metinler") or []
        c = Counter(str(x).strip().lower() for x in metinler if str(x).strip())
        return {"enCok": [{"metin": k, "adet": v} for k, v in c.most_common(int(p.get("limit", 25)))]}

    if islem == "top_n":
        satirlar = p.get("satirlar") or []
        alan = str(p.get("degerAlani", "deger"))
        n = max(1, min(100, int(p.get("n", 10))))
        sirali = sorted(satirlar, key=lambda r: float(r.get(alan, 0) or 0), reverse=True)
        return {"enYuksek": sirali[:n], "enDusuk": list(reversed(sirali[-n:]))}

    if islem == "kohort":
        matris = p.get("matris") or []
        if not matris:
            return {"hata": "Kohort matrisi boş."}
        oran = []
        for satir in matris:
            baz = float(satir[0]) if satir and float(satir[0]) > 0 else 1.0
            oran.append([round(float(x) / baz * 100, 1) for x in satir])
        return {"oranYuzde": oran}

    if islem == "abc_sinifla":
        satirlar = p.get("satirlar") or []
        ad_al = str(p.get("adAlani", "ad"))
        deg_al = str(p.get("degerAlani", "deger"))
        s = sorted([(str(r.get(ad_al, "")), max(0.0, float(r.get(deg_al, 0) or 0))) for r in satirlar], key=lambda x: x[1], reverse=True)
        top = sum(v for _, v in s) or 1.0
        kum = 0.0
        sayim = {"A": 0, "B": 0, "C": 0}
        out = []
        for ad, v in s[:MAKS_SATIR]:
            kum += v
            pct = kum / top * 100
            sinif = "A" if pct <= 80 else ("B" if pct <= 95 else "C")
            sayim[sinif] += 1
            out.append({"ad": ad, "deger": round(v, 2), "sinif": sinif, "kumulatifYuzde": round(pct, 2)})
        return {"sinifDagilimi": sayim, "satirlar": out}

    raise ValueError(f"Bilinmeyen analiz işlemi: {islem}")


@yontem("analiz.grafik")
def grafik(
    tur: str,
    baslik: str,
    veri: dict[str, Any] | None = None,
    tema: str = "acik_baski",
    markaRenk: str | None = None,
    altBilgi: str | None = None,
) -> dict[str, Any]:
    """İleri Python grafik üretici (PNG base64); Firma Marka Kiti rengi ve altbilgi destekler."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import numpy as np

    p = veri or {}
    koyu = tema == "koyu_neon"
    bg = "#161514" if koyu else "#fbf9f5"
    fg = "#f0ede8" if koyu else "#1b1917"
    palet = ["#f47d5c", "#4fc3f7", "#81c784", "#ffd54f", "#ba68c8", "#ff8a65"] if koyu else ["#a8381f", "#355f80", "#42663a", "#7d5510", "#5d4e6d", "#8a5a44"]
    if isinstance(markaRenk, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", markaRenk.strip()):
        palet = [markaRenk.strip(), *palet[1:]]

    fig, ax = plt.subplots(figsize=(8.6, 4.8), facecolor=bg)
    ax.set_facecolor(bg)
    ax.tick_params(colors=fg, labelsize=9)
    for spine in ax.spines.values():
        spine.set_color("#383532" if koyu else "#d9d3c8")

    etiketler = [str(x) for x in (p.get("etiketler") or [])]
    degerler = [float(x or 0) for x in (p.get("degerler") or [])]

    if tur == "pareto" and etiketler and degerler:
        cift = sorted(zip(etiketler, degerler), key=lambda x: x[1], reverse=True)
        lab, val = [c[0] for c in cift], [c[1] for c in cift]
        kum = np.cumsum(val) / (sum(val) or 1.0) * 100
        ax.bar(lab, val, color=palet[0], alpha=0.88)
        ax2 = ax.twinx()
        ax2.plot(lab, kum, color=palet[1], marker="o", linewidth=2)
        ax2.set_ylim(0, 108)
        ax2.tick_params(colors=fg, labelsize=8)
        ax2.axhline(80, color=palet[3], linestyle="--", linewidth=1)
        ax.tick_params(axis="x", rotation=28)
    elif tur == "kutu" and isinstance(p.get("gruplar"), dict):
        g = p["gruplar"]
        ax.boxplot([_sayilar(v) for v in g.values()], tick_labels=[str(k) for k in g.keys()], patch_artist=True,
                   boxprops=dict(facecolor=palet[0], alpha=0.65), medianprops=dict(color=fg, linewidth=2))
    elif tur in ("kohort", "korelasyon") and isinstance(p.get("matris"), list):
        arr = np.array(p["matris"], dtype=float)
        im = ax.imshow(arr, cmap="YlOrRd" if not koyu else "inferno", aspect="auto")
        if etiketler and len(etiketler) == arr.shape[1]:
            ax.set_xticks(range(len(etiketler)), etiketler, rotation=30, ha="right")
        satirlar = [str(x) for x in (p.get("satirlar") or [])]
        if satirlar and len(satirlar) == arr.shape[0]:
            ax.set_yticks(range(len(satirlar)), satirlar)
        fig.colorbar(im, ax=ax)
    elif tur == "radar" and etiketler and degerler:
        plt.close(fig)
        fig, ax = plt.subplots(figsize=(6.4, 6.0), subplot_kw=dict(polar=True), facecolor=bg)
        ax.set_facecolor(bg)
        acilar = np.linspace(0, 2 * np.pi, len(etiketler), endpoint=False).tolist()
        vals = degerler + degerler[:1]
        acilar += acilar[:1]
        ax.plot(acilar, vals, color=palet[0], linewidth=2)
        ax.fill(acilar, vals, color=palet[0], alpha=0.25)
        ax.set_xticks(acilar[:-1], etiketler, color=fg, fontsize=9)
        ax.tick_params(colors=fg)
    elif tur == "selale" and etiketler and degerler:
        bas = np.cumsum([0] + degerler[:-1])
        renkler = [palet[2] if v >= 0 else palet[0] for v in degerler]
        ax.bar(etiketler, degerler, bottom=bas, color=renkler, alpha=0.88)
        ax.axhline(0, color=fg, linewidth=0.8)
        ax.tick_params(axis="x", rotation=25)
    elif tur == "tahmin" and degerler:
        x = np.arange(len(degerler))
        ax.plot(x, degerler, color=palet[0], marker="o", label="Gerçekleşen")
        tahmin = _sayilar(p.get("tahmin"))
        if tahmin:
            xt = np.arange(len(degerler) - 1, len(degerler) - 1 + len(tahmin) + 1)
            ax.plot(xt, [degerler[-1]] + tahmin, color=palet[1], linestyle="--", marker="s", label="Tahmin")
            ax.legend(facecolor=bg, edgecolor=fg, labelcolor=fg)
    elif tur in ("kume", "anomali") and isinstance(p.get("x"), list) and isinstance(p.get("y"), list):
        xv, yv = _sayilar(p["x"]), _sayilar(p["y"])
        gruplar = p.get("gruplar") or [0] * min(len(xv), len(yv))
        for i in range(min(len(xv), len(yv))):
            g_id = int(gruplar[i]) if i < len(gruplar) else 0
            ax.scatter(xv[i], yv[i], color=palet[g_id % len(palet)], s=68, alpha=0.85)
    elif tur == "gantt" and isinstance(p.get("gorevler"), list):
        gorevler = p["gorevler"][:20]
        for i, gr in enumerate(gorevler):
            bas = float(gr.get("bas", 0))
            sure = float(gr.get("sure", 1))
            ax.barh(str(gr.get("ad", f"İş {i+1}")), sure, left=bas, color=palet[i % len(palet)], alpha=0.88)
        ax.invert_yaxis()
    else:
        if not etiketler:
            etiketler = [str(i + 1) for i in range(len(degerler))]
        ax.barh(etiketler[:20], degerler[:20], color=palet[0], alpha=0.88) if len(etiketler) > 6 else ax.bar(etiketler, degerler, color=palet[0], alpha=0.88)

    ax.set_title(baslik, color=fg, fontsize=12, fontweight="bold", pad=12)
    ax.grid(alpha=0.18, color=fg)
    if altBilgi and str(altBilgi).strip():
        fig.text(0.01, -0.02, str(altBilgi).strip()[:160], color="#888888", fontsize=7.5)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=140, bbox_inches="tight", facecolor=bg)
    plt.close(fig)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii"), "tur": tur, "tema": tema}

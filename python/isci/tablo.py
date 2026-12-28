"""Maaş Çalışmaları > tablo içe aktarma (xlsx/xlsm/xls/csv/tsv/txt). Dosyayı yalnız okur; her sayfa {ad, basliklar, satirlar} döner."""
from __future__ import annotations

import csv
import math
from pathlib import Path
from typing import Any

from .yontemler import yontem

MAKS_SATIR = 20000


def _hucre(v: Any):
    if v is None:
        return None
    if isinstance(v, float):
        if math.isnan(v):
            return None
        return int(v) if v.is_integer() and abs(v) < 1e15 else v
    if hasattr(v, "isoformat"):
        return v.isoformat()[:10]
    if isinstance(v, (int, str)):
        return v
    if hasattr(v, "item"):
        return _hucre(v.item())
    return str(v)


def _csv_oku(p: Path) -> list[list[Any]]:
    for kodlama in ("utf-8-sig", "cp1254", "latin-1"):
        try:
            metin = p.read_text(encoding=kodlama)
            break
        except UnicodeDecodeError:
            continue
    ornek = metin[:4096]
    try:
        ayrac = csv.Sniffer().sniff(ornek, delimiters=";,\t|").delimiter
    except csv.Error:
        ayrac = ";" if ornek.count(";") >= ornek.count(",") else ","
    return [list(r) for r in csv.reader(metin.splitlines(), delimiter=ayrac)]


@yontem("tablo.oku")
def tablo_oku(yol: str) -> dict:
    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    uzanti = p.suffix.lower()
    ham: dict[str, list[list[Any]]] = {}
    if uzanti in (".csv", ".tsv", ".txt"):
        ham[p.stem] = _csv_oku(p)
    elif uzanti in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook

        wb = load_workbook(p, read_only=True, data_only=True)
        try:
            for ws in wb.worksheets:
                ham[ws.title] = [list(r) for r in ws.iter_rows(values_only=True)]
        finally:
            wb.close()
    elif uzanti == ".xls":
        import pandas as pd

        for ad, df in pd.read_excel(p, sheet_name=None, header=None).items():
            ham[str(ad)] = df.values.tolist()
    else:
        raise ValueError(f"Desteklenmeyen dosya türü: {uzanti}")
    sayfalar = []
    for ad, satirlar in ham.items():
        satirlar = [r for r in satirlar if any(c not in (None, "") for c in r)]
        if not satirlar:
            continue
        gen = max(len(r) for r in satirlar)
        norm = [[_hucre(c) for c in r] + [None] * (gen - len(r)) for r in satirlar]
        baslik = [str(c).strip() if c not in (None, "") else f"Sütun {i + 1}" for i, c in enumerate(norm[0])]
        gorulen: dict[str, int] = {}
        for i, b in enumerate(baslik):  # yinelenen başlıkları ayır
            gorulen[b] = gorulen.get(b, 0) + 1
            if gorulen[b] > 1:
                baslik[i] = f"{b} ({gorulen[b]})"
        sayfalar.append({"ad": ad, "basliklar": baslik, "satirlar": norm[1 : MAKS_SATIR + 1], "kesildi": len(norm) - 1 > MAKS_SATIR})
    if not sayfalar:
        raise ValueError("Dosyada veri bulunamadı.")
    return {"dosya": p.name, "sayfalar": sayfalar}

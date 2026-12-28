"""Eşleştirmeli içe aktarma için Excel okuma: seçilen sayfa, başlık satırı ve tipleri korunmuş hücreler (yazmaz)."""
from __future__ import annotations

import datetime as dt
from pathlib import Path

SATIR_SINIRI = 20_000


def hucre(v):
    """JSON'a çevrilir hücre: tarih "YYYY-AA-GG", saat/süre "S:DD", tam sayılı ondalık int."""
    if v is None or isinstance(v, (bool, int)):
        return v
    if isinstance(v, float):
        return int(v) if v.is_integer() else v
    if isinstance(v, dt.datetime):
        # Excel'de yalnız saat biçimli hücre 1899/1900 tarihli gelebilir
        if v.year < 1901:
            toplam = (v - dt.datetime(1899, 12, 30)).total_seconds()
            return _saat(toplam)
        if v.time() == dt.time(0, 0):
            return v.date().isoformat()
        return v.strftime("%Y-%m-%d %H:%M")
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, dt.time):
        return f"{v.hour}:{v.minute:02d}"
    if isinstance(v, dt.timedelta):
        return _saat(v.total_seconds())
    s = str(v).strip()
    return s or None


def _saat(saniye: float) -> str:
    dakika = round(saniye / 60)
    return f"{dakika // 60}:{dakika % 60:02d}"


def _harf(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, k = divmod(i - 1, 26)
        s = chr(65 + k) + s
    return s


# openpyxl'in açamadığı tablo biçimleri (eski Excel, ikili Excel, LibreOffice/OpenOffice)
CALAMINE = (".xls", ".xlsb", ".ods")


def _calamine(p: Path):
    from python_calamine import CalamineError, CalamineWorkbook

    try:
        return CalamineWorkbook.from_path(str(p))
    except CalamineError as e:
        raise ValueError(f"{p.name} açılamadı; dosya bozuk ya da parolalı olabilir") from e


def cevir(yol: str) -> dict:
    """Herhangi bir tablo dosyasını değerleri koruyarak .xlsx'e çevirir (base64); kaynağa yazmaz."""
    import base64
    import io

    from openpyxl import Workbook

    k = _calamine(Path(yol))
    wb = Workbook(write_only=True)
    try:
        for ad in k.sheet_names:
            ws = wb.create_sheet(ad)
            for r in k.get_sheet_by_name(ad).to_python(skip_empty_area=False):
                ws.append([None if v == "" else v for v in r])
        b = io.BytesIO()
        wb.save(b)
    finally:
        k.close()
    return {"dosyaB64": base64.b64encode(b.getvalue()).decode("ascii")}


def oku(yol: str, sayfa: str | None = None, baslik_satiri: int = 1) -> dict:
    from openpyxl import load_workbook

    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    eski = p.suffix.lower() in CALAMINE
    if not eski and p.suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Yalnız Excel (.xlsx, .xlsm, .xlsb, .xls) ve LibreOffice (.ods) dosyaları okunur")
    if baslik_satiri < 1:
        raise ValueError("Başlık satırı 1 veya daha büyük olmalı")
    wb = _calamine(p) if eski else load_workbook(p, read_only=True, data_only=True)
    try:
        adlar = list(wb.sheet_names) if eski else [ws.title for ws in wb.worksheets]
        ad = sayfa if sayfa in adlar else adlar[0]
        if eski:
            satirlar = iter([None if v == "" else v for v in r] for r in wb.get_sheet_by_name(ad).to_python(skip_empty_area=False)[baslik_satiri - 1:])
        else:
            ws = wb[ad]
            ws.reset_dimensions()  # bazı programların yazdığı hatalı boyut bilgisine güvenme
            satirlar = ws.iter_rows(min_row=baslik_satiri, values_only=True)
        baslik = list(next(satirlar, ()))
        veri = []
        genislik = len(baslik)
        for no, r in enumerate(satirlar, start=baslik_satiri + 1):
            h = [hucre(v) for v in r]
            while h and h[-1] is None:
                h.pop()
            if not h:
                continue
            if len(veri) >= SATIR_SINIRI:
                raise ValueError(f"Sayfada {SATIR_SINIRI} satırdan fazla veri var; dosyayı bölün")
            genislik = max(genislik, len(h))
            veri.append({"no": no, "h": h})
        while baslik and baslik[-1] is None and len(baslik) > max((len(s["h"]) for s in veri), default=0):
            baslik.pop()
            genislik = max(len(baslik), max((len(s["h"]) for s in veri), default=0))
        basliklar = []
        for i in range(genislik):
            b = hucre(baslik[i]) if i < len(baslik) else None
            basliklar.append(" ".join(str(b).split()) if b is not None else f"Sütun {_harf(i)}")
        for s in veri:
            s["h"] += [None] * (genislik - len(s["h"]))
        return {"dosya": p.name, "sayfalar": adlar, "sayfa": ad, "baslikSatiri": baslik_satiri, "basliklar": basliklar, "satirlar": veri}
    finally:
        wb.close()

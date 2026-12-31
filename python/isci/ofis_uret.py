"""Persis AI ofis dosyası üretim, şablon çözümleme, okuma ve karşılaştırma işçisi.

Kurulu kütüphanelerle %100 çalışır: openpyxl, reportlab, python-docx, docxtpl, pypdf, python-calamine, zipfile (OOXML pptx).
Destekler: Firma Marka Kiti (logo, vurgu rengi, altbilgi), 8 hazır tablo tipi, örnek .xlsx/.docx stil öğrenme ve birebir iskelet doldurma.
"""
from __future__ import annotations

import base64
import csv
import io
import json
import os
import re
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from typing import Any
from xml.sax.saxutils import escape

from .yontemler import yontem

_XML_KONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_HEX_RE = re.compile(r"^#?([0-9a-fA-F]{6})$")
_HUCRE_RE = re.compile(r"^([A-Za-z]{1,3})(\d{1,5})$")
_ZIP_MAKS_BOYUT = 60_000_000
_ZIP_MAKS_ORAN = 100
_XML_MAKS_BOYUT = 5_000_000
_IZINLI_UZANTILAR = frozenset({".csv", ".xlsx", ".xls", ".pdf", ".docx", ".json", ".xml", ".txt"})

_TEMALAR: dict[str, dict[str, str]] = {
    "marka": {"hdr": "1E5B84", "hdrText": "FFFFFF", "sub": "E6EFF5", "zebra": "F5F8FA", "tot": "DCE7F0", "border": "D0D8E0"},
    "lacivert": {"hdr": "1B365D", "hdrText": "FFFFFF", "sub": "E7ECF3", "zebra": "F4F6FA", "tot": "DCE3EE", "border": "CFD6E3"},
    "antrasit": {"hdr": "1F1D1B", "hdrText": "FBF9F5", "sub": "ECE9E4", "zebra": "F7F5F2", "tot": "E4DFD7", "border": "D9D3C8"},
    "baski": {"hdr": "FFFFFF", "hdrText": "1B1917", "sub": "F5F5F5", "zebra": "FAFAFA", "tot": "EFEFEF", "border": "BFBFBF"},
    "yesil": {"hdr": "1E5631", "hdrText": "FFFFFF", "sub": "E6F0E9", "zebra": "F4F8F5", "tot": "D9E8DE", "border": "CADACE"},
    "ozel": {"hdr": "1E5B84", "hdrText": "FFFFFF", "sub": "E6EFF5", "zebra": "F5F8FA", "tot": "DCE7F0", "border": "D0D8E0"},
}


def _excel_hucre(v: Any) -> Any:
    """Excel formül enjeksiyonuna karşı tehlikeli önekleri tek tırnakla kaçırır."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{v}"
    return v


def _xml_temiz(s: str) -> str:
    """XML 1.0 için geçersiz kontrol karakterlerini temizler."""
    return _XML_KONTROL_RE.sub("", s)


def _zip_guvenlik_kontrol(ham: bytes) -> None:
    """ZIP bombalarına karşı sıkıştırılmamış toplam boyut ve sıkıştırma oranını denetler."""
    with zipfile.ZipFile(io.BytesIO(ham)) as z:
        toplam = sum(info.file_size for info in z.infolist())
    if toplam > _ZIP_MAKS_BOYUT:
        raise ValueError("ZIP dosyası güvenlik sınırını aşıyor (sıkıştırılmamış boyut > 60 MB).")
    if toplam > max(len(ham) * _ZIP_MAKS_ORAN, 1_000_000):
        raise ValueError("ZIP dosyası güvenlik sınırını aşıyor (şüpheli sıkıştırma oranı).")


def _hex(v: Any, yedek: str) -> str:
    if not isinstance(v, str):
        return yedek
    m = _HEX_RE.match(v.strip())
    return m.group(1).upper() if m else yedek


def _acik_ton(hex6: str, oran: float = 0.88) -> str:
    r = int(hex6[0:2], 16)
    g = int(hex6[2:4], 16)
    b = int(hex6[4:6], 16)
    nr = round(r + (255 - r) * oran)
    ng = round(g + (255 - g) * oran)
    nb = round(b + (255 - b) * oran)
    return f"{nr:02X}{ng:02X}{nb:02X}"


def _koyu_yazi_mu(hex6: str) -> bool:
    r = int(hex6[0:2], 16)
    g = int(hex6[2:4], 16)
    b = int(hex6[4:6], 16)
    return (0.299 * r + 0.587 * g + 0.114 * b) > 180


def _tema_coz(sablon: dict[str, Any] | None, marka: dict[str, Any] | None) -> dict[str, Any]:
    s = sablon or {}
    m = marka or {}
    ayar = s.get("ayar") if isinstance(s.get("ayar"), dict) else {}
    tema_adi = str(s.get("tema") or "marka")
    taban = dict(_TEMALAR.get(tema_adi, _TEMALAR["marka"]))

    if tema_adi == "marka" and m.get("renk"):
        ana = _hex(m.get("renk"), taban["hdr"])
        taban["hdr"] = ana
        taban["hdrText"] = "1B1917" if _koyu_yazi_mu(ana) else "FFFFFF"
        taban["sub"] = _acik_ton(ana, 0.88)
        taban["zebra"] = _acik_ton(ana, 0.94)
        taban["tot"] = _acik_ton(ana, 0.82)
    elif tema_adi == "ozel" and ayar.get("baslikRenk"):
        ana = _hex(ayar.get("baslikRenk"), taban["hdr"])
        taban["hdr"] = ana
        taban["hdrText"] = "1B1917" if _koyu_yazi_mu(ana) else "FFFFFF"
        taban["sub"] = _acik_ton(ana, 0.88)
        taban["zebra"] = _hex(ayar.get("zebraRenk"), _acik_ton(ana, 0.94))
        taban["tot"] = _hex(ayar.get("toplamRenk"), _acik_ton(ana, 0.82))
    else:
        if ayar.get("baslikRenk"):
            taban["hdr"] = _hex(ayar.get("baslikRenk"), taban["hdr"])
            taban["hdrText"] = "1B1917" if _koyu_yazi_mu(taban["hdr"]) else "FFFFFF"
        if ayar.get("zebraRenk"):
            taban["zebra"] = _hex(ayar.get("zebraRenk"), taban["zebra"])
        if ayar.get("toplamRenk"):
            taban["tot"] = _hex(ayar.get("toplamRenk"), taban["tot"])

    yogunluk = str(ayar.get("yogunluk") or "standard")
    satir_yuk = 16 if yogunluk == "compact" else 24 if yogunluk == "wide" else 19
    return {
        **taban,
        "tema": tema_adi,
        "tabloTipi": str(s.get("tabloTipi") or "duz"),
        "fontAdi": str(ayar.get("fontAdi") or "Calibri")[:60],
        "fontBoyut": float(ayar.get("fontBoyut") or 10),
        "yogunluk": yogunluk,
        "satirYukseklik": satir_yuk,
        "zebraAcik": bool(ayar.get("zebra", True)),
        "kenarlikAcik": bool(ayar.get("kenarlik", True)),
        "otofiltreAcik": bool(ayar.get("otofiltre", True)),
        "sabitBaslikAcik": bool(ayar.get("sabitBaslik", True)),
        "paraBicimi": bool(ayar.get("paraBicimi", True)),
        "yataySayfa": bool(ayar.get("yataySayfa", False)),
        "logoGoster": bool(ayar.get("logoGoster", True)),
        "altBilgi": str(ayar.get("altBilgi") or m.get("altBilgi") or "").strip()[:300],
        "logoBase64": m.get("logoBase64") if ayar.get("logoGoster", True) else None,
        "logoTuru": m.get("logoTuru") or "png",
        "sekmeAdi": str(ayar.get("sekmeAdi") or "").strip()[:31],
        "baslangicHucresi": str(ayar.get("baslangicHucresi") or "A4").strip().upper(),
        "yerTutucu": str(ayar.get("yerTutucu") or "{{VERI}}").strip()[:80],
        "iskeletBase64": s.get("iskeletBase64") if isinstance(s.get("iskeletBase64"), str) else None,
    }


def _renk_temiz(openpyxl_color: Any) -> str | None:
    if not openpyxl_color or openpyxl_color.type != "rgb" or not openpyxl_color.rgb:
        return None
    rgb = str(openpyxl_color.rgb).upper()
    if len(rgb) == 8:
        rgb = rgb[2:]
    if len(rgb) == 6 and _HEX_RE.match(rgb) and rgb not in ("000000",):
        return f"#{rgb}"
    return None


@yontem("ofis.sablon_cozumle")
def sablon_cozumle(icerikBase64: str, uzanti: str) -> dict[str, Any]:
    """Örnek .xlsx veya .docx dosyasından stil DNA'sı (renkler, font, zebra, sayı biçimi, yön) çıkarır."""
    ham = base64.b64decode(icerikBase64)
    uz = uzanti.lower().strip()
    if uz not in (".xlsx", ".docx"):
        raise ValueError("Stil çözümleme yalnız .xlsx ve .docx dosyalarını destekler.")
    _zip_guvenlik_kontrol(ham)

    if uz == ".xlsx":
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(ham), data_only=False)
        try:
            ws = wb.active
            font_adi = "Calibri"
            font_boyut = 10.0
            baslik_renk = None
            zebra_renk = None
            toplam_renk = None
            kenarlik = False
            para_bicimi = None
            baslik_satir = 1

            yedek_baslik: tuple[str, int, str, float] | None = None
            for r in range(1, min(ws.max_row, 15) + 1):
                renkler = []
                for c in range(1, min(ws.max_column, 20) + 1):
                    cell = ws.cell(r, c)
                    if cell.fill and cell.fill.fill_type == "solid":
                        rc = _renk_temiz(cell.fill.fgColor)
                        if rc and rc != "#FFFFFF":
                            renkler.append(rc)
                    if cell.border and any(getattr(s, "style", None) for s in (cell.border.top, cell.border.bottom, cell.border.left, cell.border.right)):
                        kenarlik = True
                if renkler and not baslik_renk:
                    baskin = max(set(renkler), key=renkler.count)
                    sample_font = ws.cell(r, 1).font
                    sf_ad = str(sample_font.name) if sample_font and sample_font.name else font_adi
                    sf_boy = float(sample_font.size) if sample_font and sample_font.size else font_boyut
                    if yedek_baslik is None:
                        yedek_baslik = (baskin, r, sf_ad, sf_boy)
                    if not _koyu_yazi_mu(baskin[1:]):
                        baslik_renk = baskin
                        baslik_satir = r
                        font_adi = sf_ad
                        font_boyut = sf_boy
            if not baslik_renk and yedek_baslik is not None:
                baslik_renk, baslik_satir, font_adi, font_boyut = yedek_baslik

            for r in range(baslik_satir + 1, min(ws.max_row, baslik_satir + 10) + 1):
                for c in range(1, min(ws.max_column, 12) + 1):
                    cell = ws.cell(r, c)
                    if cell.fill and cell.fill.fill_type == "solid":
                        rc = _renk_temiz(cell.fill.fgColor)
                        if rc and rc != "#FFFFFF" and rc != baslik_renk:
                            if not zebra_renk:
                                zebra_renk = rc
                            elif rc != zebra_renk and not toplam_renk:
                                toplam_renk = rc
                    if not para_bicimi and isinstance(cell.number_format, str) and ("#" in cell.number_format or "%" in cell.number_format or "₺" in cell.number_format):
                        para_bicimi = cell.number_format

            yuk = ws.row_dimensions[baslik_satir + 1].height
            yogunluk = "compact" if (yuk and yuk <= 16.5) else "wide" if (yuk and yuk >= 23) else "standard"
            yatay = (ws.page_setup.orientation == "landscape")
            return {
                "bicim": "xlsx",
                "sekmeSayisi": len(wb.sheetnames),
                "sekmeAdlari": list(wb.sheetnames)[:10],
                "fontAdi": font_adi,
                "fontBoyut": font_boyut,
                "baslikRenk": baslik_renk or "#1E5B84",
                "zebraRenk": zebra_renk or "#F5F8FA",
                "toplamRenk": toplam_renk or "#DCE7F0",
                "kenarlik": kenarlik,
                "zebra": bool(zebra_renk),
                "otofiltre": bool(ws.auto_filter and ws.auto_filter.ref),
                "sabitBaslik": bool(ws.freeze_panes),
                "baslangicHucresi": str(ws.freeze_panes or f"A{baslik_satir + 1}"),
                "paraBicimi": bool(para_bicimi),
                "ornekSayiBicimi": para_bicimi or "#,##0.00",
                "yataySayfa": yatay,
                "yogunluk": yogunluk,
            }
        finally:
            wb.close()

    # .docx
    from docx import Document

    doc = Document(io.BytesIO(ham))
    font_adi = "Calibri"
    font_boyut = 10.5
    baslik_renk = "#1E5B84"
    try:
        normal = doc.styles["Normal"].font
        if normal.name:
            font_adi = str(normal.name)
        if normal.size:
            font_boyut = round(normal.size.pt, 1)
    except Exception:  # noqa: BLE001
        pass
    for p in doc.paragraphs[:10]:
        if p.style and "Heading" in str(p.style.name):
            for run in p.runs:
                if run.font.color and run.font.color.rgb:
                    baslik_renk = f"#{str(run.font.color.rgb).upper()}"
                    break
            break
    return {
        "bicim": "docx",
        "paragrafSayisi": len(doc.paragraphs),
        "tabloSayisi": len(doc.tables),
        "fontAdi": font_adi,
        "fontBoyut": font_boyut,
        "baslikRenk": baslik_renk,
        "kenarlik": len(doc.tables) > 0,
        "yogunluk": "standard",
    }


def _hucre_koordinat(ad: str) -> tuple[int, int]:
    from openpyxl.utils import column_index_from_string

    m = _HUCRE_RE.match(ad.strip())
    if not m:
        return 1, 4
    col = column_index_from_string(m.group(1).upper())
    row = max(1, int(m.group(2)))
    return col, row


def _sayisal_mi(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


@yontem("ofis.excel_uret")
def excel_uret(
    baslik: str,
    sekmeler: list[dict[str, Any]],
    sablon: dict[str, Any] | None = None,
    marka: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """8 tablo tipi, Marka Kiti ve opsiyonel birebir iskelet şablon destekli .xlsx üretici."""
    from openpyxl import Workbook, load_workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    t = _tema_coz(sablon, marka)

    # ── Birebir iskelet modu: mevcut formül, grafik ve logo korunur ──
    if t["iskeletBase64"]:
        ham = base64.b64decode(t["iskeletBase64"])
        _zip_guvenlik_kontrol(ham)
        wb = load_workbook(io.BytesIO(ham))
        hedef_ad = t["sekmeAdi"]
        ws = wb[hedef_ad] if hedef_ad and hedef_ad in wb.sheetnames else wb.active
        bas_col, bas_row = _hucre_koordinat(t["baslangicHucresi"])
        ilk_sekme = sekmeler[0] if sekmeler else {"kolonlar": [], "satirlar": []}
        kolonlar = [str(k) for k in (ilk_sekme.get("kolonlar") or [])]
        satirlar = ilk_sekme.get("satirlar") or []
        r_idx = bas_row
        for satir in satirlar[:10_000]:
            vals = [satir.get(k) for k in kolonlar] if isinstance(satir, dict) else list(satir)
            for offset, val in enumerate(vals):
                ws.cell(row=r_idx, column=bas_col + offset, value=_excel_hucre(val))
            r_idx += 1
        buf = io.BytesIO()
        wb.save(buf)
        return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii"), "sekmeSayisi": len(wb.sheetnames), "mod": "iskelet"}

    # ── Stilli 8 tablo tipi modu ──
    wb = Workbook()
    wb.remove(wb.active)

    ince_side = Side(style="thin", color=t["border"])
    kalin_alt = Side(style="medium", color=t["hdr"])
    hucre_kenar = Border(left=ince_side, right=ince_side, top=ince_side, bottom=ince_side) if t["kenarlikAcik"] else Border(bottom=Side(style="thin", color="EEEEEE"))
    baslik_dolgu = PatternFill("solid", fgColor=t["hdr"])
    baslik_font = Font(name=t["fontAdi"], size=t["fontBoyut"], bold=True, color=t["hdrText"])
    alt_dolgu = PatternFill("solid", fgColor=t["sub"])
    zebra_dolgu = PatternFill("solid", fgColor=t["zebra"])
    toplam_dolgu = PatternFill("solid", fgColor=t["tot"])
    toplam_font = Font(name=t["fontAdi"], size=t["fontBoyut"], bold=True, color="1B1917")
    veri_font = Font(name=t["fontAdi"], size=t["fontBoyut"], color="1B1917")
    pozitif_dolgu = PatternFill("solid", fgColor="DCFCE7")
    pozitif_font = Font(name=t["fontAdi"], size=t["fontBoyut"], bold=True, color="166534")
    negatif_dolgu = PatternFill("solid", fgColor="FEE2E2")
    negatif_font = Font(name=t["fontAdi"], size=t["fontBoyut"], bold=True, color="991B1B")
    uyari_dolgu = PatternFill("solid", fgColor="FEF3C7")
    uyari_font = Font(name=t["fontAdi"], size=t["fontBoyut"], bold=True, color="92400E")

    tablo_tipi = t["tabloTipi"]

    for idx, sekme in enumerate(sekmeler[:20]):
        ad = str(sekme.get("ad") or f"Sayfa{idx + 1}")[:31].replace("/", "-").replace("\\", "-").replace("*", "").replace("?", "").replace("[", "").replace("]", "").replace(":", "-")
        ws = wb.create_sheet(title=ad or f"Sayfa{idx + 1}")
        kolonlar = [str(k) for k in (sekme.get("kolonlar") or [])]
        satirlar = sekme.get("satirlar") or []
        toplam_satiri = bool(sekme.get("toplamSatiri", False))
        ust_basliklar = sekme.get("ustBasliklar") if isinstance(sekme.get("ustBasliklar"), list) else None
        kpiler = sekme.get("kpiler") if isinstance(sekme.get("kpiler"), list) else None
        n_col = max(1, len(kolonlar))

        if t["yataySayfa"]:
            ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
            ws.page_setup.fitToWidth = 1
            ws.page_setup.fitToHeight = 0

        # Satır 1: Antet / Başlık (logo varsa yer açılır)
        ws.row_dimensions[1].height = 30
        ws.cell(row=1, column=1, value=_excel_hucre(str(sekme.get("baslik") or baslik))).font = Font(name=t["fontAdi"], size=13, bold=True, color="1B1917")
        ws.cell(row=1, column=1).fill = alt_dolgu
        ws.cell(row=1, column=1).alignment = Alignment(vertical="center", indent=5 if t["logoBase64"] else 1)
        if n_col > 1:
            ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=n_col)
            for c_i in range(2, n_col + 1):
                ws.cell(row=1, column=c_i).fill = alt_dolgu

        if t["logoBase64"] and idx == 0:
            try:
                from openpyxl.drawing.image import Image as XLImage

                img_buf = io.BytesIO(base64.b64decode(t["logoBase64"]))
                xl_img = XLImage(img_buf)
                xl_img.height = 24
                xl_img.width = max(24, min(90, int(xl_img.width * (24 / max(1, xl_img.height)))))
                ws.add_image(xl_img, "A1")
            except Exception:  # noqa: BLE001
                pass

        cur_row = 2

        # KPI şeridi (kpi / coksekme ilk sekme)
        if (tablo_tipi == "kpi" or (tablo_tipi == "coksekme" and idx == 0)) and n_col >= 2:
            k_list = kpiler[:4] if kpiler else [{"etiket": "Kayıt Sayısı", "deger": len(satirlar)}]
            if not kpiler:
                for c_i, kol in enumerate(kolonlar):
                    vals = [r.get(kol) if isinstance(r, dict) else (r[c_i] if c_i < len(r) else None) for r in satirlar]
                    sayilar = [float(v) for v in vals if _sayisal_mi(v)]
                    if sayilar and len(k_list) < 4:
                        k_list.append({"etiket": f"Toplam {kol}", "deger": round(sum(sayilar), 2)})
            if k_list:
                adim = max(1, n_col // len(k_list))
                ws.row_dimensions[cur_row].height = 17
                ws.row_dimensions[cur_row + 1].height = 22
                for ki, k in enumerate(k_list):
                    c1 = 1 + ki * adim
                    c2 = n_col if ki == len(k_list) - 1 else min(n_col, c1 + adim - 1)
                    ce1 = ws.cell(row=cur_row, column=c1, value=_excel_hucre(str(k.get("etiket", ""))))
                    ce1.font = Font(name=t["fontAdi"], size=8.5, bold=True, color="555555")
                    ce1.fill = PatternFill("solid", fgColor="FAFAFA")
                    ce1.border = Border(top=kalin_alt, left=ince_side, right=ince_side)
                    ce1.alignment = Alignment(horizontal="center", vertical="center")
                    deger_raw = k.get("deger", "")
                    ce2 = ws.cell(row=cur_row + 1, column=c1, value=_excel_hucre(deger_raw))
                    ce2.font = Font(name=t["fontAdi"], size=11, bold=True, color=t["hdr"])
                    ce2.fill = PatternFill("solid", fgColor="FAFAFA")
                    ce2.border = Border(bottom=ince_side, left=ince_side, right=ince_side)
                    ce2.alignment = Alignment(horizontal="center", vertical="center")
                    if _sayisal_mi(deger_raw) and t["paraBicimi"]:
                        ce2.number_format = "#,##0.00"
                    if c2 > c1:
                        ws.merge_cells(start_row=cur_row, start_column=c1, end_row=cur_row, end_column=c2)
                        ws.merge_cells(start_row=cur_row + 1, start_column=c1, end_row=cur_row + 1, end_column=c2)
                cur_row += 2

        ws.row_dimensions[cur_row].height = 6
        cur_row += 1

        # İki katlı üst başlık (ikikat)
        if tablo_tipi == "ikikat" and ust_basliklar:
            c_ptr = 1
            for ub in ust_basliklar:
                if c_ptr > n_col:
                    break
                span = max(1, min(int(ub.get("span", 1)), n_col - c_ptr + 1))
                cell = ws.cell(row=cur_row, column=c_ptr, value=_excel_hucre(str(ub.get("ad", ""))))
                cell.fill = baslik_dolgu
                cell.font = baslik_font
                cell.alignment = Alignment(horizontal="center", vertical="center")
                cell.border = hucre_kenar
                if span > 1:
                    ws.merge_cells(start_row=cur_row, start_column=c_ptr, end_row=cur_row, end_column=c_ptr + span - 1)
                c_ptr += span
            cur_row += 1

        hdr_row = cur_row
        if kolonlar:
            ws.row_dimensions[hdr_row].height = t["satirYukseklik"] + 4
            for c_idx, k_ad in enumerate(kolonlar, 1):
                cell = ws.cell(row=hdr_row, column=c_idx, value=_excel_hucre(k_ad))
                cell.fill = alt_dolgu if (tablo_tipi == "ikikat" and ust_basliklar) else baslik_dolgu
                cell.font = toplam_font if (tablo_tipi == "ikikat" and ust_basliklar) else baslik_font
                cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
                cell.border = Border(left=ince_side, right=ince_side, top=ince_side, bottom=kalin_alt)
            cur_row += 1

        veri_bas = cur_row

        # Gruplu modda veri hazırlığı (ilk kolona göre gruplama + ara toplam + outline katlama)
        if tablo_tipi == "gruplu" and len(kolonlar) >= 2 and satirlar:
            gruplar: dict[str, list[list[Any]]] = {}
            for satir in satirlar[:10_000]:
                vals = [satir.get(k) for k in kolonlar] if isinstance(satir, dict) else list(satir)
                grup_ad = str(vals[0] if vals else "") or "Diğer"
                gruplar.setdefault(grup_ad, []).append(vals)
            sayac = 0
            for g_ad, g_satirlar in gruplar.items():
                g_bas = cur_row
                for vals in g_satirlar:
                    ws.row_dimensions[cur_row].height = t["satirYukseklik"]
                    ws.row_dimensions[cur_row].outlineLevel = 1
                    for c_i in range(n_col):
                        raw = vals[c_i] if c_i < len(vals) else None
                        cell = ws.cell(row=cur_row, column=c_i + 1, value=_excel_hucre(raw))
                        cell.font = veri_font
                        cell.border = hucre_kenar
                        if t["zebraAcik"] and sayac % 2 == 1:
                            cell.fill = zebra_dolgu
                        if _sayisal_mi(raw) and t["paraBicimi"]:
                            cell.number_format = "#,##0.00"
                    cur_row += 1
                    sayac += 1
                g_son = cur_row - 1
                ws.row_dimensions[cur_row].height = t["satirYukseklik"] + 1
                etik = ws.cell(row=cur_row, column=1, value=_excel_hucre(f"Ara Toplam — {g_ad}"))
                etik.font = toplam_font
                etik.fill = toplam_dolgu
                etik.border = hucre_kenar
                for c_i in range(2, n_col + 1):
                    sc = ws.cell(row=cur_row, column=c_i)
                    sc.fill = toplam_dolgu
                    sc.font = toplam_font
                    sc.border = hucre_kenar
                    if any(_sayisal_mi(ws.cell(rr, c_i).value) for rr in range(g_bas, g_son + 1)):
                        harf = get_column_letter(c_i)
                        sc.value = f"=SUBTOTAL(9,{harf}{g_bas}:{harf}{g_son})"
                        sc.number_format = "#,##0.00"
                cur_row += 1
        else:
            # Pivot ısı haritası için sayısal aralık hesabı
            sayisal_min = sayisal_max = None
            if tablo_tipi == "pivot":
                tum_s = []
                for satir in satirlar[:5000]:
                    vals = [satir.get(k) for k in kolonlar] if isinstance(satir, dict) else list(satir)
                    for v in vals[1:]:
                        if _sayisal_mi(v):
                            tum_s.append(float(v))
                if tum_s:
                    sayisal_min, sayisal_max = min(tum_s), max(tum_s)

            for r_i, satir in enumerate(satirlar[:10_000]):
                vals = [satir.get(k) for k in kolonlar] if isinstance(satir, dict) else list(satir)
                ws.row_dimensions[cur_row].height = t["satirYukseklik"]
                for c_i in range(n_col):
                    raw = vals[c_i] if c_i < len(vals) else None
                    cell = ws.cell(row=cur_row, column=c_i + 1, value=_excel_hucre(raw))
                    cell.font = veri_font
                    cell.border = hucre_kenar
                    if t["zebraAcik"] and r_i % 2 == 1:
                        cell.fill = zebra_dolgu
                    kol_k = (kolonlar[c_i] if c_i < len(kolonlar) else "").lower()
                    if _sayisal_mi(raw):
                        if t["paraBicimi"]:
                            cell.number_format = '0.0"%"' if "%" in kol_k or "oran" in kol_k else "#,##0.00"
                        if tablo_tipi == "karsilastirma" and ("fark" in kol_k or "%" in kol_k or "degisim" in kol_k or "değişim" in kol_k):
                            if raw > 0:
                                cell.fill, cell.font = pozitif_dolgu, pozitif_font
                            elif raw < 0:
                                cell.fill, cell.font = negatif_dolgu, negatif_font
                        elif tablo_tipi == "pivot" and c_i >= 1 and sayisal_min is not None and sayisal_max is not None and sayisal_max > sayisal_min:
                            oran = (float(raw) - sayisal_min) / (sayisal_max - sayisal_min)
                            renk_p = "FECACA" if oran >= 0.75 else "FDE68A" if oran >= 0.5 else "E0F2FE" if oran >= 0.25 else "BBF7D0"
                            cell.fill = PatternFill("solid", fgColor=renk_p)
                        elif tablo_tipi == "karne" and ("başarı" in kol_k or "basari" in kol_k or "%" in kol_k):
                            if raw >= 95:
                                cell.fill, cell.font = pozitif_dolgu, pozitif_font
                            elif raw >= 85:
                                cell.fill, cell.font = uyari_dolgu, uyari_font
                            else:
                                cell.fill, cell.font = negatif_dolgu, negatif_font
                cur_row += 1

        veri_son = cur_row - 1

        if toplam_satiri and kolonlar and veri_son >= veri_bas and tablo_tipi != "gruplu":
            ws.row_dimensions[cur_row].height = t["satirYukseklik"] + 2
            t_etik = ws.cell(row=cur_row, column=1, value="TOPLAM")
            t_etik.font = toplam_font
            t_etik.fill = toplam_dolgu
            t_etik.border = Border(top=kalin_alt, bottom=ince_side, left=ince_side, right=ince_side)
            for c_idx in range(2, n_col + 1):
                sayisal = all(_sayisal_mi(ws.cell(r, c_idx).value) or ws.cell(r, c_idx).value is None for r in range(veri_bas, veri_son + 1))
                dolu = any(_sayisal_mi(ws.cell(r, c_idx).value) for r in range(veri_bas, veri_son + 1))
                cell = ws.cell(row=cur_row, column=c_idx)
                cell.fill = toplam_dolgu
                cell.font = toplam_font
                cell.border = Border(top=kalin_alt, bottom=ince_side, left=ince_side, right=ince_side)
                if sayisal and dolu:
                    harf = get_column_letter(c_idx)
                    cell.value = f"=SUM({harf}{veri_bas}:{harf}{veri_son})"
                    cell.number_format = "#,##0.00"
            cur_row += 1

        if t["altBilgi"]:
            alt_r = cur_row + 1
            c_alt = ws.cell(row=alt_r, column=1, value=_excel_hucre(t["altBilgi"]))
            c_alt.font = Font(name=t["fontAdi"], size=8.5, italic=True, color="666666")
            if n_col > 1:
                ws.merge_cells(start_row=alt_r, start_column=1, end_row=alt_r, end_column=n_col)

        if t["otofiltreAcik"] and kolonlar and veri_son >= veri_bas:
            ws.auto_filter.ref = f"A{hdr_row}:{get_column_letter(n_col)}{veri_son}"
        if t["sabitBaslikAcik"] and kolonlar:
            ws.freeze_panes = f"A{veri_bas}"

        for c_idx in range(1, n_col + 1):
            uzunluk = max((len(str(ws.cell(r, c_idx).value or "")) for r in range(hdr_row, min(ws.max_row, hdr_row + 200) + 1)), default=12)
            ws.column_dimensions[get_column_letter(c_idx)].width = min(48, max(12, uzunluk + 4))

    buf = io.BytesIO()
    wb.save(buf)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii"), "sekmeSayisi": len(wb.sheetnames), "tabloTipi": tablo_tipi}


def _tr_font_kaydet() -> str:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    adaylar = [
        ("DejaVuSans", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        ("ArialTR", "C:/Windows/Fonts/arial.ttf"),
        ("SegoeTR", "C:/Windows/Fonts/segoeui.ttf"),
    ]
    for ad, yol in adaylar:
        if ad in pdfmetrics.getRegisteredFontNames():
            return ad
        if os.path.exists(yol):
            try:
                pdfmetrics.registerFont(TTFont(ad, yol))
                return ad
            except Exception:  # noqa: BLE001
                continue
    return "Helvetica"


@yontem("ofis.pdf_uret")
def pdf_uret(
    baslik: str,
    altBaslik: str = "",
    kpiler: list[dict[str, str]] | None = None,
    bolumler: list[dict[str, Any]] | None = None,
    sablon: dict[str, Any] | None = None,
    marka: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Marka Kiti, logo, tema ve altbilgi destekli Türkçe PDF raporu üretir."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import Image as RLImage, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    t = _tema_coz(sablon, marka)
    font = _tr_font_kaydet()
    sayfa = landscape(A4) if t["yataySayfa"] else A4
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=sayfa, leftMargin=1.5 * cm, rightMargin=1.5 * cm, topMargin=1.5 * cm, bottomMargin=1.5 * cm, title=baslik)

    ana_renk = colors.HexColor(f"#{t['hdr']}")
    alt_renk = colors.HexColor(f"#{t['sub']}")
    zebra_renk = colors.HexColor(f"#{t['zebra']}")
    kenar_renk = colors.HexColor(f"#{t['border']}")
    hdr_yazi = colors.HexColor(f"#{t['hdrText']}")

    s_baslik = ParagraphStyle("baslik", fontName=font, fontSize=16.5, leading=20, textColor=colors.HexColor("#1b1917"))
    s_alt = ParagraphStyle("alt", fontName=font, fontSize=9.5, leading=13, textColor=colors.HexColor("#5c5750"))
    s_bolum = ParagraphStyle("bolum", fontName=font, fontSize=11.5, leading=15, textColor=ana_renk, spaceBefore=10, spaceAfter=4)
    s_metin = ParagraphStyle("metin", fontName=font, fontSize=9.2, leading=13, textColor=colors.HexColor("#1b1917"))
    s_footer = ParagraphStyle("footer", fontName=font, fontSize=8, leading=10, textColor=colors.HexColor("#666666"))

    elemanlar: list[Any] = []
    if t["logoBase64"]:
        try:
            img = RLImage(io.BytesIO(base64.b64decode(t["logoBase64"])), width=2.4 * cm, height=1.1 * cm, kind="proportional")
            elemanlar.append(Table([[img, Paragraph(escape(baslik), s_baslik)]], colWidths=[2.8 * cm, sayfa[0] - 5.8 * cm], style=[("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        except Exception:  # noqa: BLE001
            elemanlar.append(Paragraph(escape(baslik), s_baslik))
    else:
        elemanlar.append(Paragraph(escape(baslik), s_baslik))

    if altBaslik:
        elemanlar.append(Spacer(1, 4))
        elemanlar.append(Paragraph(escape(altBaslik), s_alt))
    elemanlar.append(Spacer(1, 10))

    if kpiler:
        satir = [[f"{k.get('etiket', '')}\n{k.get('deger', '')}" for k in kpiler[:4]]]
        tbl = Table(satir, colWidths=[(sayfa[0] - 3.0 * cm) / len(satir[0])] * len(satir[0]))
        tbl.setStyle(TableStyle([
            ("FONTNAME", (0, 0), (-1, -1), font),
            ("FONTSIZE", (0, 0), (-1, -1), 9.5),
            ("BACKGROUND", (0, 0), (-1, -1), alt_renk),
            ("LINEABOVE", (0, 0), (-1, 0), 2, ana_renk),
            ("BOX", (0, 0), (-1, -1), 0.5, kenar_renk),
            ("INNERGRID", (0, 0), (-1, -1), 0.5, kenar_renk),
            ("PADDING", (0, 0), (-1, -1), 8),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        elemanlar.append(tbl)
        elemanlar.append(Spacer(1, 10))

    for b in (bolumler or [])[:30]:
        if b.get("baslik"):
            elemanlar.append(Paragraph(escape(str(b["baslik"])), s_bolum))
        if b.get("metin"):
            for satir in str(b["metin"]).split("\n"):
                if satir.strip():
                    elemanlar.append(Paragraph(escape(satir), s_metin))
            elemanlar.append(Spacer(1, 4))
        kolonlar = b.get("kolonlar") or []
        satirlar = b.get("satirlar") or []
        if kolonlar and satirlar:
            tablo_veri = [[str(k) for k in kolonlar]]
            for r in satirlar[:300]:
                if isinstance(r, dict):
                    tablo_veri.append([str(r.get(k, "")) for k in kolonlar])
                else:
                    tablo_veri.append([str(x) for x in r])
            pad = 3 if t["yogunluk"] == "compact" else 7 if t["yogunluk"] == "wide" else 5
            st = [
                ("FONTNAME", (0, 0), (-1, -1), font),
                ("FONTSIZE", (0, 0), (-1, -1), 8 if t["yogunluk"] == "compact" else 8.5),
                ("BACKGROUND", (0, 0), (-1, 0), ana_renk),
                ("TEXTCOLOR", (0, 0), (-1, 0), hdr_yazi),
                ("PADDING", (0, 0), (-1, -1), pad),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
            if t["zebraAcik"]:
                st.append(("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, zebra_renk]))
            if t["kenarlikAcik"]:
                st.append(("GRID", (0, 0), (-1, -1), 0.35, kenar_renk))
            tbl2 = Table(tablo_veri, repeatRows=1)
            tbl2.setStyle(TableStyle(st))
            elemanlar.append(tbl2)
            elemanlar.append(Spacer(1, 8))

    if t["altBilgi"]:
        elemanlar.append(Spacer(1, 12))
        elemanlar.append(Paragraph(escape(t["altBilgi"]), s_footer))

    doc.build(elemanlar)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii")}


@yontem("ofis.docx_uret")
def docx_uret(
    baslik: str,
    altBaslik: str = "",
    bolumler: list[dict[str, Any]] | None = None,
    sablon: dict[str, Any] | None = None,
    marka: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Word (.docx) raporu üretir; iskelet şablon, Marka Kiti rengi ve altbilgi destekler."""
    from docx import Document
    from docx.shared import Inches, RGBColor

    t = _tema_coz(sablon, marka)

    if t["iskeletBase64"]:
        ham = base64.b64decode(t["iskeletBase64"])
        _zip_guvenlik_kontrol(ham)
        try:
            from docxtpl import DocxTemplate

            tpl = DocxTemplate(io.BytesIO(ham))
            tpl.render({"baslik": baslik, "altBaslik": altBaslik, "altBilgi": t["altBilgi"]})
            tmp = io.BytesIO()
            tpl.save(tmp)
            doc = Document(io.BytesIO(tmp.getvalue()))
        except Exception:  # noqa: BLE001
            doc = Document(io.BytesIO(ham))
    else:
        doc = Document()

    if t["logoBase64"] and not t["iskeletBase64"]:
        try:
            doc.add_picture(io.BytesIO(base64.b64decode(t["logoBase64"])), width=Inches(1.1))
        except Exception:  # noqa: BLE001
            pass

    h = doc.add_heading(baslik, level=0)
    try:
        r_c, g_c, b_c = int(t["hdr"][0:2], 16), int(t["hdr"][2:4], 16), int(t["hdr"][4:6], 16)
        for run in h.runs:
            run.font.color.rgb = RGBColor(r_c, g_c, b_c)
    except Exception:  # noqa: BLE001
        pass

    if altBaslik:
        doc.add_paragraph(altBaslik)

    for b in (bolumler or [])[:30]:
        if b.get("baslik"):
            doc.add_heading(str(b["baslik"]), level=1)
        if b.get("metin"):
            doc.add_paragraph(str(b["metin"]))
        kolonlar = b.get("kolonlar") or []
        satirlar = b.get("satirlar") or []
        if kolonlar and satirlar:
            tbl = doc.add_table(rows=1, cols=len(kolonlar))
            tbl.style = "Table Grid"
            for i, k in enumerate(kolonlar):
                tbl.rows[0].cells[i].text = str(k)
            for r in satirlar[:500]:
                cells = tbl.add_row().cells
                vals = [r.get(k, "") for k in kolonlar] if isinstance(r, dict) else list(r)
                for i in range(len(kolonlar)):
                    cells[i].text = str(vals[i] if i < len(vals) else "")

    if t["altBilgi"]:
        try:
            doc.sections[0].footer.paragraphs[0].text = t["altBilgi"]
        except Exception:  # noqa: BLE001
            pass

    buf = io.BytesIO()
    doc.save(buf)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii")}


def _slayt_xml(baslik: str, maddeler: list[str], renk_hex: str = "1E5B84", alt_bilgi: str = "") -> str:
    paragraflar = "".join(
        f'<a:p><a:r><a:rPr lang="tr-TR" sz="1800"/><a:t>• {escape(_xml_temiz(m)[:220])}</a:t></a:r></a:p>'
        for m in maddeler[:10]
    )
    temiz_baslik = escape(_xml_temiz(baslik)[:140])
    alt_xml = ""
    if alt_bilgi:
        alt_xml = f'''<p:sp>
        <p:nvSpPr><p:cNvPr id="5" name="AltBilgi"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="6250000"/><a:ext cx="10820400" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="tr-TR" sz="1000"><a:solidFill><a:srgbClr val="666666"/></a:solidFill></a:rPr><a:t>{escape(_xml_temiz(alt_bilgi)[:160])}</a:t></a:r></a:p></p:txBody>
      </p:sp>'''
    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="VurguCubugu"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="180000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="{renk_hex}"/></a:solidFill></p:spPr>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Baslik"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="457200"/><a:ext cx="10820400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="tr-TR" sz="2800" b="1"><a:solidFill><a:srgbClr val="{renk_hex}"/></a:solidFill></a:rPr><a:t>{temiz_baslik}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Icerik"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="1554480"/><a:ext cx="10820400" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>{paragraflar or '<a:p/>'}</p:txBody>
      </p:sp>
      {alt_xml}
    </p:spTree>
  </p:cSld>
</p:sld>'''


@yontem("ofis.pptx_uret")
def pptx_uret(
    baslik: str,
    slaytlar: list[dict[str, Any]],
    sablon: dict[str, Any] | None = None,
    marka: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Tema/marka renkli üst vurgu çubuklu ve altbilgili OOXML PowerPoint (.pptx) sunumu üretir."""
    t = _tema_coz(sablon, marka)
    liste = slaytlar[:30] or [{"baslik": baslik, "maddeler": []}]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        ct_overrides = "".join(
            f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
            for i in range(1, len(liste) + 1)
        )
        z.writestr("[Content_Types].xml", f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  {ct_overrides}
</Types>''')
        z.writestr("_rels/.rels", '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>''')
        sld_ids = "".join(f'<p:sldId id="{255 + i}" r:id="rId{i + 1}"/>' for i in range(1, len(liste) + 1))
        sld_rels = "".join(
            f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>'
            for i in range(1, len(liste) + 1)
        )
        z.writestr("ppt/presentation.xml", f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>{sld_ids}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>''')
        z.writestr("ppt/_rels/presentation.xml.rels", f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  {sld_rels}
</Relationships>''')
        z.writestr("ppt/slideMasters/slideMaster1.xml", '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>''')
        z.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>''')
        z.writestr("ppt/slideLayouts/slideLayout1.xml", '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>''')
        for i, s in enumerate(liste, 1):
            maddeler = [str(m) for m in (s.get("maddeler") or [])]
            if s.get("metin"):
                maddeler.extend([x.strip() for x in str(s["metin"]).splitlines() if x.strip()])
            z.writestr(f"ppt/slides/slide{i}.xml", _slayt_xml(str(s.get("baslik") or baslik), maddeler, t["hdr"], t["altBilgi"]))
            z.writestr(f"ppt/slides/_rels/slide{i}.xml.rels", '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>''')
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii"), "slaytSayisi": len(liste)}


@yontem("ofis.dosya_oku")
def dosya_oku(icerikBase64: str, uzanti: str, sayfa: str | None = None, limit: int = 200) -> dict[str, Any]:
    """Base64 gelen .xlsx/.xls/.csv/.pdf/.docx/.json/.xml/.txt dosyasını güvenli geçici dosyada okur."""
    ham = base64.b64decode(icerikBase64)
    uz = uzanti.lower().strip()
    if uz not in _IZINLI_UZANTILAR:
        raise ValueError(f"Desteklenmeyen dosya uzantısı: {uz}")
    limit = max(1, min(1000, int(limit)))

    if uz == ".csv":
        metin = ham.decode("utf-8-sig", errors="replace")
        ayrac = ";" if metin.count(";") > metin.count(",") else ","
        kolonlar: list[str] = []
        satirlar: list[list[str]] = []
        toplam = 0
        for i, row in enumerate(csv.reader(io.StringIO(metin), delimiter=ayrac)):
            if i == 0:
                kolonlar = row
            else:
                toplam += 1
                if len(satirlar) < limit:
                    satirlar.append(row)
        return {"tur": "csv", "toplam": toplam, "kolonlar": kolonlar, "satirlar": satirlar}

    if uz in (".xlsx", ".xls"):
        if uz == ".xlsx":
            _zip_guvenlik_kontrol(ham)
        from openpyxl import load_workbook

        fd, yol = tempfile.mkstemp(suffix=uz)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(ham)
            if uz == ".xlsx":
                wb = load_workbook(yol, read_only=True, data_only=True)
                try:
                    sayfalar = list(wb.sheetnames)
                    secilen = sayfa if sayfa in sayfalar else sayfalar[0]
                    ws = wb[secilen]
                    kolonlar = []
                    satirlar = []
                    toplam = 0
                    for i, row in enumerate(ws.iter_rows(values_only=True)):
                        if i == 0:
                            kolonlar = ["" if x is None else str(x) for x in row]
                        else:
                            toplam += 1
                            if len(satirlar) < limit:
                                satirlar.append(["" if x is None else str(x) for x in row])
                finally:
                    wb.close()
            else:
                from python_calamine import CalamineWorkbook

                wb = CalamineWorkbook.from_path(yol)
                sayfalar = list(wb.sheet_names)
                secilen = sayfa if sayfa in sayfalar else sayfalar[0]
                ham_satirlar = wb.get_sheet_by_name(secilen).to_python()
                kolonlar = ["" if x is None else str(x) for x in ham_satirlar[0]] if ham_satirlar else []
                toplam = max(0, len(ham_satirlar) - 1)
                satirlar = [["" if x is None else str(x) for x in row] for row in ham_satirlar[1:1 + limit]]
            return {"tur": uz[1:], "sayfalar": sayfalar, "secilenSayfa": secilen, "toplam": toplam, "kolonlar": kolonlar, "satirlar": satirlar}
        finally:
            try:
                os.unlink(yol)
            except OSError:
                pass

    if uz == ".pdf":
        from pypdf import PdfReader

        okuyucu = PdfReader(io.BytesIO(ham))
        metinler = [(p.extract_text() or "") for p in okuyucu.pages[:50]]
        birlesik = "\n\n".join(metinler)
        return {"tur": "pdf", "sayfaSayisi": len(okuyucu.pages), "metin": birlesik[:50_000]}

    if uz == ".docx":
        _zip_guvenlik_kontrol(ham)
        from docx import Document

        doc = Document(io.BytesIO(ham))
        paragraflar = [p.text for p in doc.paragraphs if p.text.strip()]
        tablolar = [[[c.text.strip() for c in row.cells] for row in t.rows[:100]] for t in doc.tables[:10]]
        return {"tur": "docx", "metin": "\n".join(paragraflar)[:50_000], "tablolar": tablolar}

    if uz == ".json":
        veri = json.loads(ham.decode("utf-8-sig", errors="replace"))
        return {"tur": "json", "veri": veri}

    if uz == ".xml":
        if len(ham) > _XML_MAKS_BOYUT:
            raise ValueError("XML dosyası güvenlik sınırını aşıyor (> 5 MB).")
        metin = ham.decode("utf-8-sig", errors="replace")
        kucuk = metin.lower()
        if "<!doctype" in kucuk or "<!entity" in kucuk:
            raise ValueError("XML içinde DTD/ENTITY tanımlarına izin verilmiyor.")
        kok = ET.fromstring(metin)
        etiketler: dict[str, int] = {}
        for el in kok.iter():
            ad = el.tag.split("}")[-1]
            etiketler[ad] = etiketler.get(ad, 0) + 1
        return {"tur": "xml", "kokEtiket": kok.tag.split("}")[-1], "etiketSayilari": dict(list(etiketler.items())[:80])}

    return {"tur": "txt", "metin": ham.decode("utf-8-sig", errors="replace")[:50_000]}


@yontem("ofis.excel_fark")
def excel_fark(tabloA: list[dict[str, Any]], tabloB: list[dict[str, Any]], anahtar: str) -> dict[str, Any]:
    """İki tablo arasında anahtar sütuna göre eklenen, silinen ve değişen hücreleri raporlar."""
    ma = {str(r.get(anahtar, "")): r for r in tabloA if anahtar in r}
    mb = {str(r.get(anahtar, "")): r for r in tabloB if anahtar in r}
    eklenen = sorted(set(mb) - set(ma))
    silinen = sorted(set(ma) - set(mb))
    degisen = []
    for k in sorted(set(ma) & set(mb)):
        ra, rb = ma[k], mb[k]
        farklar = {}
        for col in set(ra) | set(rb):
            va, vb = ra.get(col), rb.get(col)
            if ("" if va is None else str(va)) != ("" if vb is None else str(vb)):
                farklar[col] = {"eski": va, "yeni": vb}
        if farklar:
            degisen.append({"anahtar": k, "farklar": farklar})
    return {
        "eklenenSayisi": len(eklenen),
        "silinenSayisi": len(silinen),
        "degisenSayisi": len(degisen),
        "eklenen": eklenen[:100],
        "silinen": silinen[:100],
        "degisen": degisen[:150],
    }

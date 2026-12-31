"""Persis AI ofis dosyası üretim, okuma ve karşılaştırma işçisi.

Kurulu kütüphanelerle %100 çalışır: openpyxl, reportlab, python-docx, pypdf, python-calamine, zipfile (OOXML pptx).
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
_ZIP_MAKS_BOYUT = 60_000_000
_ZIP_MAKS_ORAN = 100
_XML_MAKS_BOYUT = 5_000_000
_IZINLI_UZANTILAR = frozenset({".csv", ".xlsx", ".xls", ".pdf", ".docx", ".json", ".xml", ".txt"})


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


@yontem("ofis.excel_uret")
def excel_uret(baslik: str, sekmeler: list[dict[str, Any]]) -> dict[str, Any]:
    """Çok sekmeli, başlıklı, otomatik genişlikli ve opsiyonel SUM/AVERAGE satırlı .xlsx üretir."""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    wb.remove(wb.active)
    baslik_dolgu = PatternFill("solid", fgColor="1B1917")
    baslik_font = Font(bold=True, color="FBF9F5")
    toplam_dolgu = PatternFill("solid", fgColor="F1EDE5")
    toplam_font = Font(bold=True)

    for idx, sekme in enumerate(sekmeler[:20]):
        ad = str(sekme.get("ad") or f"Sayfa{idx + 1}")[:31].replace("/", "-").replace("\\", "-").replace("*", "").replace("?", "").replace("[", "").replace("]", "").replace(":", "-")
        ws = wb.create_sheet(title=ad or f"Sayfa{idx + 1}")
        kolonlar = [str(k) for k in (sekme.get("kolonlar") or [])]
        satirlar = sekme.get("satirlar") or []
        toplam_satiri = bool(sekme.get("toplamSatiri", False))

        ws.append([_excel_hucre(str(sekme.get("baslik") or baslik))])
        ws.cell(row=1, column=1).font = Font(bold=True, size=13)
        if len(kolonlar) > 1:
            ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(kolonlar))
        ws.append([])
        if kolonlar:
            ws.append([_excel_hucre(k) for k in kolonlar])
            for c_idx in range(1, len(kolonlar) + 1):
                cell = ws.cell(row=3, column=c_idx)
                cell.fill = baslik_dolgu
                cell.font = baslik_font
                cell.alignment = Alignment(horizontal="center", vertical="center")
        veri_bas = 4
        for satir in satirlar[:10_000]:
            if isinstance(satir, dict):
                row_vals = [_excel_hucre(satir.get(k)) for k in kolonlar]
            else:
                row_vals = [_excel_hucre(x) for x in satir]
            ws.append(row_vals)
        veri_son = ws.max_row

        if toplam_satiri and kolonlar and veri_son >= veri_bas:
            t_satir = veri_son + 1
            ws.cell(row=t_satir, column=1, value="TOPLAM").font = toplam_font
            ws.cell(row=t_satir, column=1).fill = toplam_dolgu
            for c_idx in range(2, len(kolonlar) + 1):
                sayisal = all(isinstance(ws.cell(r, c_idx).value, (int, float)) or ws.cell(r, c_idx).value is None for r in range(veri_bas, veri_son + 1))
                dolu = any(isinstance(ws.cell(r, c_idx).value, (int, float)) for r in range(veri_bas, veri_son + 1))
                cell = ws.cell(row=t_satir, column=c_idx)
                cell.fill = toplam_dolgu
                cell.font = toplam_font
                if sayisal and dolu:
                    harf = get_column_letter(c_idx)
                    cell.value = f"=SUM({harf}{veri_bas}:{harf}{veri_son})"
                    cell.number_format = "#,##0.00"

        for c_idx in range(1, max(1, len(kolonlar)) + 1):
            uzunluk = max((len(str(ws.cell(r, c_idx).value or "")) for r in range(3, min(ws.max_row, 200) + 1)), default=12)
            ws.column_dimensions[get_column_letter(c_idx)].width = min(48, max(12, uzunluk + 4))
        ws.freeze_panes = "A4"

    buf = io.BytesIO()
    wb.save(buf)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii"), "sekmeSayisi": len(wb.sheetnames)}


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
def pdf_uret(baslik: str, altBaslik: str = "", kpiler: list[dict[str, str]] | None = None, bolumler: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Türkçe karakter destekli, KPI kutulu ve tablolu antetli PDF raporu üretir."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font = _tr_font_kaydet()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=1.6 * cm, rightMargin=1.6 * cm, topMargin=1.6 * cm, bottomMargin=1.6 * cm, title=baslik)

    s_baslik = ParagraphStyle("baslik", fontName=font, fontSize=17, leading=21, textColor=colors.HexColor("#1b1917"))
    s_alt = ParagraphStyle("alt", fontName=font, fontSize=10, leading=14, textColor=colors.HexColor("#5c5750"))
    s_bolum = ParagraphStyle("bolum", fontName=font, fontSize=12, leading=16, textColor=colors.HexColor("#a8381f"), spaceBefore=10, spaceAfter=4)
    s_metin = ParagraphStyle("metin", fontName=font, fontSize=9.5, leading=13.5, textColor=colors.HexColor("#1b1917"))

    elemanlar: list[Any] = [Paragraph(escape(baslik), s_baslik)]
    if altBaslik:
        elemanlar.append(Spacer(1, 4))
        elemanlar.append(Paragraph(escape(altBaslik), s_alt))
    elemanlar.append(Spacer(1, 10))

    if kpiler:
        satir = [[f"{k.get('etiket', '')}\n{k.get('deger', '')}" for k in kpiler[:4]]]
        tbl = Table(satir, colWidths=[(A4[0] - 3.2 * cm) / len(satir[0])] * len(satir[0]))
        tbl.setStyle(TableStyle([
            ("FONTNAME", (0, 0), (-1, -1), font),
            ("FONTSIZE", (0, 0), (-1, -1), 10),
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f4f1ea")),
            ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#d9d3c8")),
            ("INNERGRID", (0, 0), (-1, -1), 0.6, colors.HexColor("#d9d3c8")),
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
            t = Table(tablo_veri, repeatRows=1)
            t.setStyle(TableStyle([
                ("FONTNAME", (0, 0), (-1, -1), font),
                ("FONTSIZE", (0, 0), (-1, -1), 8.2),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1b1917")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#fbf9f5")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f9f7f2")]),
                ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#d9d3c8")),
                ("PADDING", (0, 0), (-1, -1), 5),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]))
            elemanlar.append(t)
            elemanlar.append(Spacer(1, 8))

    doc.build(elemanlar)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii")}


@yontem("ofis.docx_uret")
def docx_uret(baslik: str, altBaslik: str = "", bolumler: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Word (.docx) raporu üretir."""
    from docx import Document

    doc = Document()
    doc.add_heading(baslik, level=0)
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
            t = doc.add_table(rows=1, cols=len(kolonlar))
            t.style = "Table Grid"
            for i, k in enumerate(kolonlar):
                t.rows[0].cells[i].text = str(k)
            for r in satirlar[:500]:
                cells = t.add_row().cells
                vals = [r.get(k, "") for k in kolonlar] if isinstance(r, dict) else list(r)
                for i in range(len(kolonlar)):
                    cells[i].text = str(vals[i] if i < len(vals) else "")

    buf = io.BytesIO()
    doc.save(buf)
    return {"icerikBase64": base64.b64encode(buf.getvalue()).decode("ascii")}


def _slayt_xml(baslik: str, maddeler: list[str]) -> str:
    paragraflar = "".join(
        f'<a:p><a:r><a:rPr lang="tr-TR" sz="1800"/><a:t>• {escape(_xml_temiz(m)[:220])}</a:t></a:r></a:p>'
        for m in maddeler[:10]
    )
    temiz_baslik = escape(_xml_temiz(baslik)[:140])
    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Baslik"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="457200"/><a:ext cx="10820400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="tr-TR" sz="2800" b="1"/><a:t>{temiz_baslik}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Icerik"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="1554480"/><a:ext cx="10820400" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>{paragraflar or '<a:p/>'}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>'''


@yontem("ofis.pptx_uret")
def pptx_uret(baslik: str, slaytlar: list[dict[str, Any]]) -> dict[str, Any]:
    """Ek bağımlılık gerektirmeden geçerli OOXML PowerPoint (.pptx) sunumu üretir."""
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
            z.writestr(f"ppt/slides/slide{i}.xml", _slayt_xml(str(s.get("baslik") or baslik), maddeler))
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

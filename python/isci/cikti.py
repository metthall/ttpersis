"""Sunucu çıktıları: tablo → Excel (openpyxl) / PDF (reportlab); XML şema doğrulama.

Veriyi sunucu hazırlar (DB'ye erişilmez). Girdi biçimi (`belge`):
  {"baslik", "altBaslik", "taslak": bool, "yatay": bool, "sayfaBol": bool, "notlar": [str],
   "bolumler": [{"baslik", "kolonlar": [{"ad", "tur": "metin|para|sayi"}], "satirlar": [[...]], "toplam": bool}]}
`para` hücreleri "1234.56" metnidir (kuruş kaybı olmasın diye); Excel'de sayıya çevrilir, toplam SUM formülüdür.
Taslak çıktılara "TASLAK" damgası konur (PDF: çapraz filigran; Excel: üst satır + sayfa başlığı).
"""
from __future__ import annotations

from decimal import Decimal
import re
from pathlib import Path

from .yontemler import yontem

_ESKI = "TASLAK"


def _tl(v) -> str:
    """'1234.5' -> '1.234,50' (Türkçe biçim; hesap yapılmaz, yalnız gösterim)."""
    if v is None or v == "":
        return ""
    d = Decimal(str(v))
    s = f"{d:,.2f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def _sayi(v) -> str:
    if v is None or v == "":
        return ""
    d = Decimal(str(v))
    return str(int(d)) if d == d.to_integral() else str(d)


def _excel_metin(v) -> str:
    """Excel formül enjeksiyonuna karşı kullanıcı metnini nötrleştirir (=, +, -, @, sekme, satır başı)."""
    s = str(v)
    return "'" + s if s.startswith(("=", "+", "-", "@", "\t", "\r")) else s


@yontem("cikti.xlsx")
def xlsx(belge: dict, yol: str) -> dict:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    wb.remove(wb.active)
    taslak = bool(belge.get("taslak"))
    for i, b in enumerate(belge.get("bolumler", []), 1):
        ad = (b.get("baslik") or f"Sayfa{i}")[:31]
        for ch in '[]:*?/\\':
            ad = ad.replace(ch, "-")
        ws = wb.create_sheet(ad)
        satir = 1
        c_bas = ws.cell(satir, 1, _excel_metin(belge.get("baslik", "")))
        c_bas.data_type = "s"
        c_bas.font = Font(bold=True, size=13)
        satir += 1
        if belge.get("altBaslik"):
            c_alt = ws.cell(satir, 1, _excel_metin(belge["altBaslik"]))
            c_alt.data_type = "s"
            satir += 1
        if taslak:
            h = ws.cell(satir, 1, f"{_ESKI} — kilitli değil, resmi çıktı değildir")
            h.font = Font(bold=True, color="C00000")
            ws.oddHeader.center.text = _ESKI
            satir += 1
        satir += 1
        kol = b.get("kolonlar", [])
        for j, k in enumerate(kol, 1):
            c = ws.cell(satir, j, k["ad"])
            c.font = Font(bold=True)
            c.fill = PatternFill("solid", fgColor="E8E4DC")
        bas = satir + 1
        for r in b.get("satirlar", []):
            satir += 1
            for j, (k, v) in enumerate(zip(kol, r), 1):
                if v is None or v == "":
                    continue
                if k.get("tur") == "para":
                    c = ws.cell(satir, j, float(Decimal(str(v))))
                    c.number_format = "#,##0.00"
                elif k.get("tur") == "sayi":
                    c = ws.cell(satir, j, int(Decimal(str(v))))
                else:
                    c = ws.cell(satir, j, _excel_metin(v))
                    c.data_type = "s"
        tk = b.get("toplamKolonlari")
        if b.get("toplam") and b.get("satirlar"):
            satir += 1
            ws.cell(satir, 1, "TOPLAM").font = Font(bold=True)
            for j, k in enumerate(kol, 1):
                if k.get("tur") in ("para", "sayi") and (tk is None or (j - 1) in tk):
                    L = get_column_letter(j)
                    c = ws.cell(satir, j, f"=SUM({L}{bas}:{L}{satir - 1})")
                    c.font = Font(bold=True)
                    if k.get("tur") == "para":
                        c.number_format = "#,##0.00"
        for j, k in enumerate(kol, 1):
            ws.column_dimensions[get_column_letter(j)].width = max(10, min(40, len(k["ad"]) + 4))
    if belge.get("notlar"):
        ws = wb.create_sheet("Notlar")
        for i, n in enumerate(belge["notlar"], 1):
            c_not = ws.cell(i, 1, _excel_metin(n))
            c_not.data_type = "s"
    if not wb.sheetnames:
        wb.create_sheet("Boş")
    Path(yol).parent.mkdir(parents=True, exist_ok=True)
    wb.save(yol)
    return {"yol": yol, "sayfa": len(wb.sheetnames)}


def _font() -> tuple[str, str]:
    """Türkçe karakterli (ı İ ş ğ) font: DejaVu (reportlab ile gelmez) → matplotlib'in paketlediği DejaVu."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    if "DejaVuSans" not in pdfmetrics.getRegisteredFontNames():
        try:
            import matplotlib

            k = Path(matplotlib.get_data_path()) / "fonts" / "ttf"
        except ImportError:   # matplotlib yoksa sistem DejaVu'su
            k = next((Path(d) for d in ("/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/dejavu", "/Library/Fonts") if (Path(d) / "DejaVuSans.ttf").exists()), None)
            if k is None:
                raise
        pdfmetrics.registerFont(TTFont("DejaVuSans", str(k / "DejaVuSans.ttf")))
        pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", str(k / "DejaVuSans-Bold.ttf")))
    return "DejaVuSans", "DejaVuSans-Bold"


@yontem("cikti.pdf")
def pdf(belge: dict, yol: str) -> dict:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    normal, kalin = _font()
    taslak = bool(belge.get("taslak"))
    boyut = landscape(A4) if belge.get("yatay", True) else A4
    st_b = ParagraphStyle("b", fontName=kalin, fontSize=13, spaceAfter=3)
    st_a = ParagraphStyle("a", fontName=normal, fontSize=8.5, textColor=colors.HexColor("#555555"), spaceAfter=4)
    st_h = ParagraphStyle("h", fontName=kalin, fontSize=10, spaceBefore=6, spaceAfter=3)
    st_n = ParagraphStyle("n", fontName=normal, fontSize=7.5, textColor=colors.HexColor("#444444"))

    marka = belge.get("marka") or {}
    renk = colors.HexColor(marka["renk"]) if marka.get("renk") else None
    if renk is not None:
        st_b.textColor = renk
    alt_satirlar = [x.strip() for x in str(marka.get("altBilgi") or "").splitlines() if x.strip()][:4]

    def sayfa(canvas, doc):
        canvas.saveState()
        canvas.setFont(normal, 7)
        canvas.setFillColor(colors.HexColor("#777777"))
        for n, satir_metni in enumerate(alt_satirlar):
            canvas.drawString(12 * mm, 8 * mm + (len(alt_satirlar) - 1 - n) * 3 * mm, satir_metni)
        if taslak:
            canvas.setFont(kalin, 90)
            canvas.setFillColor(colors.Color(0.8, 0.1, 0.1, alpha=0.12))
            canvas.translate(boyut[0] / 2, boyut[1] / 2)
            canvas.rotate(35)
            canvas.drawCentredString(0, 0, _ESKI)
        canvas.restoreState()

    doc = SimpleDocTemplate(yol, pagesize=boyut, leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm, bottomMargin=(14 + 3 * max(0, len(alt_satirlar) - 1)) * mm,
                            title=belge.get("baslik", ""), author="")
    ak: list = []
    if marka.get("logoYolu"):
        from reportlab.lib.utils import ImageReader
        from reportlab.platypus import Image

        gw, gh = ImageReader(marka["logoYolu"]).getSize()
        yuk = 12 * mm
        ak.append(Image(marka["logoYolu"], width=yuk * gw / gh, height=yuk, hAlign="LEFT"))
        ak.append(Spacer(1, 2))
    ak.append(Paragraph(_kac(belge.get("baslik", "")), st_b))
    if belge.get("altBaslik"):
        ak.append(Paragraph(_kac(belge["altBaslik"]), st_a))
    if taslak:
        ak.append(Paragraph(f"<b>{_ESKI}</b> — dönem kilitli değil; resmi çıktı değildir.", st_a))
    bolumler = belge.get("bolumler", [])
    for i, b in enumerate(bolumler):
        if i and belge.get("sayfaBol"):
            ak.append(PageBreak())
            ak.append(Paragraph(_kac(belge.get("baslik", "")), st_b))
        if b.get("baslik"):
            ak.append(Paragraph(_kac(b["baslik"]), st_h))
        kol = b.get("kolonlar", [])
        veri = [[k["ad"] for k in kol]]
        sag = [j for j, k in enumerate(kol) if k.get("tur") in ("para", "sayi")]
        toplam = [Decimal(0) for _ in kol]
        for r in b.get("satirlar", []):
            satir = []
            for j, (k, v) in enumerate(zip(kol, r)):
                if k.get("tur") == "para":
                    satir.append(_tl(v))
                    if v not in (None, ""):
                        toplam[j] += Decimal(str(v))
                elif k.get("tur") == "sayi":
                    satir.append(_sayi(v))
                    if v not in (None, ""):
                        toplam[j] += Decimal(str(v))
                else:
                    satir.append(_bolunmez("" if v is None else str(v)))
            veri.append(satir)
        tk = b.get("toplamKolonlari")
        if b.get("toplam") and b.get("satirlar"):
            veri.append(["TOPLAM" if j == 0 else (_tl(toplam[j]) if k.get("tur") == "para" and (tk is None or j in tk)
                                                  else (_sayi(toplam[j]) if k.get("tur") == "sayi" and (tk is None or j in tk) else ""))
                         for j, k in enumerate(kol)])
        genislik = boyut[0] - 24 * mm
        tur_ler = [k.get("tur") for k in kol]
        fs, w = _kolon_genislikleri(veri, tur_ler, genislik, normal, kalin, bool(b.get("toplam") and b.get("satirlar")))
        st_hucre = ParagraphStyle("hc", fontName=normal, fontSize=fs, leading=fs * 1.22, splitLongWords=True)
        st_sag = ParagraphStyle("hs", parent=st_hucre, alignment=2)
        st_bas = ParagraphStyle("hb", parent=st_hucre, fontName=kalin)
        st_bas_sag = ParagraphStyle("hbs", parent=st_bas, alignment=2)
        son_toplam = bool(b.get("toplam") and b.get("satirlar"))
        paragraf = []
        for i, satir in enumerate(veri):
            ust = i == 0 or (son_toplam and i == len(veri) - 1)
            paragraf.append([Paragraph(_kac(str(h)), (st_bas_sag if j in sag else st_bas) if ust else (st_sag if j in sag else st_hucre)) for j, h in enumerate(satir)])
        tablo = Table(paragraf, colWidths=w, repeatRows=1)
        stil = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8E4DC")),
            ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#CCCCCC")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
            ("LEFTPADDING", (0, 0), (-1, -1), _PAD / 2), ("RIGHTPADDING", (0, 0), (-1, -1), _PAD / 2),
            ("ROWBACKGROUNDS", (0, 1), (-1, -2 if son_toplam else -1), [colors.white, colors.HexColor("#F7F5F0")]),
        ]
        if son_toplam:
            stil.append(("LINEABOVE", (0, -1), (-1, -1), 0.8, colors.black))
        if renk is not None:
            stil.append(("LINEBELOW", (0, 0), (-1, 0), 1.2, renk))
        tablo.setStyle(TableStyle(stil))
        ak.append(tablo)
    for n in belge.get("notlar", []):
        ak.append(Spacer(1, 3))
        ak.append(Paragraph(_kac(str(n)), st_n))
    Path(yol).parent.mkdir(parents=True, exist_ok=True)
    doc.build(ak, onFirstPage=sayfa, onLaterPages=sayfa, canvasmaker=_sayfa_no_tuvali(normal, boyut, 12 * mm))
    return {"yol": yol}


_PAD = 6.0   # hücre iç boşluğu toplamı (sol + sağ), pt


def _kolon_genislikleri(veri: list, turler: list, genislik: float, normal: str, kalin: str, toplam_var: bool) -> tuple[float, list[float]]:
    """Sütunlar sığsın diye yazı boyutunu (8 → 5,5) ve sütun genişliklerini seçer. Sayı/tarih sütunları tek satır kalır;
    metin sütunları gerekirse satır kırar (Paragraph). Hiç sığmazsa en küçük boyutta orantılı daraltılır."""
    from reportlab.pdfbase.pdfmetrics import stringWidth

    n = len(turler)
    for fs in (8.0, 7.5, 7.0, 6.5, 6.0, 5.5):
        want, minw, sabit = [], [], []
        for j in range(n):
            # Toplam satırı kalın yazılır; normal yazıyla ölçülürse tutar iki satıra bölünür
            govde = [(str(r[j]), kalin if toplam_var and i == len(veri) - 1 else normal) for i, r in enumerate(veri) if i and r[j] is not None]
            ust = max([stringWidth(x, kalin, fs) for x in str(veri[0][j]).split(" ")] or [0])
            tam = max([stringWidth(x, y, fs) for x, y in govde] or [0])
            en_uzun_sozcuk = max([stringWidth(w, y, fs) for x, y in govde for w in x.split(" ")] or [0])
            if turler[j] in ("para", "sayi"):
                w = max(tam, ust) + _PAD + 1
                want.append(w); minw.append(w); sabit.append(True)
            else:
                want.append(max(min(tam, 150.0), ust) + _PAD + 1)
                minw.append(max(ust, min(en_uzun_sozcuk, 115.0), min(tam, 32.0)) + _PAD + 1)
                sabit.append(False)
        if sum(want) <= genislik:
            ek = genislik - sum(want)                       # artan yer metin sütunlarına (en geniş istek payı)
            esn = [want[j] for j in range(n) if not sabit[j]]
            top = sum(esn) or 1
            return fs, [want[j] + (0 if sabit[j] else ek * want[j] / top) for j in range(n)]
        if sum(minw) <= genislik:
            kalan = genislik - sum(minw)
            fark = [0 if sabit[j] else want[j] - minw[j] for j in range(n)]
            ft = sum(fark) or 1
            return fs, [minw[j] + kalan * fark[j] / ft if fark[j] else minw[j] for j in range(n)] if kalan <= sum(fark) else want
    oran = genislik / (sum(minw) or 1)
    return 5.5, [m * oran for m in minw]


def _sayfa_no_tuvali(yazi: str, boyut: tuple, kenar: float):
    """'Sayfa X / Y' için toplam sayfa sayısını bilen canvas (iki geçiş)."""
    from reportlab.lib import colors
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas as _canvas

    class Numarali(_canvas.Canvas):
        def __init__(self, *a, **k):
            super().__init__(*a, **k)
            self._sayfalar: list = []

        def showPage(self):
            self._sayfalar.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            toplam = len(self._sayfalar)
            for durum in self._sayfalar:
                self.__dict__.update(durum)
                self.setFont(yazi, 7)
                self.setFillColor(colors.HexColor("#777777"))
                self.drawRightString(boyut[0] - kenar, 8 * mm, f"Sayfa {self._pageNumber} / {toplam}")
                super().showPage()
            super().save()

    return Numarali


def _bolunmez(s: str) -> str:
    """"123 / 1" gibi rakam çiftleri satır sonunda ayrılmasın (bölünmeyen boşluk)."""
    return re.sub(r"(?<=\d) / (?=\d)", "\u00a0/\u00a0", s)


def _kac(s: str) -> str:
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


@yontem("xml.dogrula")
def xml_dogrula(yol: str, sema: str) -> dict:
    """XML'i bordro/semalar altındaki şemaya göre doğrular. sema: ebildirge | muhsgk."""
    import xmlschema

    k = Path(__file__).resolve().parent.parent / "bordro" / "semalar"
    xsd = {"ebildirge": "ebildirge_v2_3.1.xsd", "muhsgk": "MUHSGK_22.xsd"}[sema]
    s = xmlschema.XMLSchema(str(k / xsd))
    hatalar = [str(e).splitlines()[0] for e in s.iter_errors(yol)]
    return {"gecerli": not hatalar, "hatalar": hatalar[:20]}


@yontem("ice.sablon")
def ice_sablon(baslik: str, alanlar: list, yol: str) -> dict:
    """Boş Excel aktarım şablonu: 'Veri' sayfasında başlıklar (zorunlu *), 'Açıklama' sayfasında alan bilgileri.

    `alanlar`: [{"ad", "zorunlu": ""|"Zorunlu"|"Yeni kayıtta zorunlu", "tip", "not", "bicim": "metin|tarih|tutar|"}]
    """
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = "Veri"
    ws.freeze_panes = "A2"
    for i, a in enumerate(alanlar, 1):
        c = ws.cell(1, i, a["ad"] + (" *" if a.get("zorunlu") == "Zorunlu" else ""))
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="FFFDE68A" if a.get("zorunlu") == "Zorunlu" else "FFE5E7EB")
        ws.column_dimensions[c.column_letter].width = max(14, len(a["ad"]) + 4)
        bicim = {"metin": "@", "tarih": "dd.mm.yyyy", "tutar": "#,##0.00"}.get(a.get("bicim", ""))
        if bicim:
            for r in range(2, 502):
                ws.cell(r, i).number_format = bicim
    ac = wb.create_sheet("Açıklama")
    for i, h in enumerate(["Alan", "Zorunlu", "Tip", "Kabul edilen değerler / not"], 1):
        ac.cell(1, i, h).font = Font(bold=True)
    for r, a in enumerate(alanlar, 2):
        for i, k in enumerate(["ad", "zorunlu", "tip", "not"], 1):
            ac.cell(r, i, a.get(k, ""))
    for col, w in zip("ABCD", (32, 26, 30, 70)):
        ac.column_dimensions[col].width = w
    wb.save(yol)
    return {"baslik": baslik}

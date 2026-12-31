"""Belge işleri (Faz 9): Word şablonu doldurma (docxtpl / Jinja2), DOCX→PDF, PDF birleştir/böl, varsayılan şablonlar.

Şablon değişkenleri `{{ personel.ad_soyad }}` biçimindedir; veri sözlüğünü ana süreç hazırlar (DB'ye erişilmez).
PDF'e çevirme: Microsoft Word (COM, pywin32) varsa o; yoksa LibreOffice (soffice); ikisi de yoksa hata.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from .yontemler import yontem


def _dosya(yol: str) -> Path:
    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    return p


@yontem("belge.alanlar")
def belge_alanlar(sablon: str) -> dict:
    """Şablonda kullanılan (veriden gelmesi gereken) üst düzey değişkenler ve sözdizimi hatası."""
    from docxtpl import DocxTemplate

    tpl = DocxTemplate(str(_dosya(sablon)))
    try:
        degiskenler = sorted(tpl.get_undeclared_template_variables())
        return {"degiskenler": degiskenler, "hata": None}
    except Exception as e:  # noqa: BLE001 — Jinja sözdizimi hatası kullanıcıya gösterilir
        return {"degiskenler": [], "hata": str(e)}


@yontem("belge.doldur")
def belge_doldur(sablon: str, veri: dict, cikti: str, pdf: bool = False) -> dict:
    """Şablonu veriyle doldurur; `cikti` .docx yolu. pdf=True ise yanına aynı adla .pdf de üretir."""
    from docx.shared import Mm
    from docxtpl import DocxTemplate, InlineImage
    from jinja2 import StrictUndefined
    from jinja2.sandbox import SandboxedEnvironment

    tpl = DocxTemplate(str(_dosya(sablon)))
    env = SandboxedEnvironment(undefined=StrictUndefined, autoescape=True)
    firma = dict(veri.get("firma") or {})
    logo = firma.pop("logo_yolu", "") or ""
    logo_sablonda = _sablonda_geciyor(sablon, "firma.logo")
    firma["logo"] = InlineImage(tpl, str(_dosya(logo)), height=Mm(14)) if logo else ""
    veri = {**veri, "firma": firma}
    try:
        tpl.render(veri, jinja_env=env)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"Şablon doldurulamadı: {e}") from e
    hedef = Path(cikti)
    hedef.parent.mkdir(parents=True, exist_ok=True)
    tpl.save(str(hedef))
    form_no = str((veri.get("izin") or {}).get("form_no") or "")
    if form_no and not _sablonda_geciyor(sablon, "form_no"):
        _form_no_ekle(hedef, form_no)
    _antet_ekle(hedef, "" if logo_sablonda else logo, firma.get("alt_bilgi", ""))
    sonuc = {"docx": str(hedef), "pdf": None}
    if pdf:
        sonuc["pdf"] = docx_pdf(str(hedef), str(hedef.with_suffix(".pdf")))["pdf"]
    return sonuc


def _sablonda_geciyor(sablon: str, metin: str) -> bool:
    """Şablonun gövde/üstbilgi XML'inde ifade geçiyor mu (Word metni parçalara bölse de)."""
    with zipfile.ZipFile(_dosya(sablon)) as z:
        return any(metin in re.sub(r"<[^>]+>", "", z.read(ad).decode("utf-8", "ignore"))
                   for ad in z.namelist() if re.fullmatch(r"word/(document|header\d*|footer\d*)\.xml", ad))


def _form_no_ekle(yol: Path, form_no: str) -> None:
    """Şablonda `izin.form_no` alanı yoksa numara belgenin ilk satırına, sağa yazılır."""
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt

    d = Document(str(yol))
    p = d.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p.add_run(f"Form no: {form_no}").font.size = Pt(9)
    d.element.body.insert(0, p._p)
    d.save(str(yol))


def _antet_ekle(yol: Path, logo: str, alt_bilgi: str) -> None:
    """Marka kiti: şablonun üstbilgisi boşsa logoyu, altbilgisi boşsa altbilgi metnini ekler; dolu olana dokunmaz."""
    if not logo and not alt_bilgi:
        return
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Mm, Pt

    def bos(bolum) -> bool:
        govde = bolum._element
        return not "".join(govde.itertext()).strip() and not govde.xpath(".//w:drawing | .//w:pict | .//w:fldSimple | .//w:instrText")

    d = Document(str(yol))
    degisti = False
    ilk = d.sections[0]
    if logo and (ilk.header.is_linked_to_previous or bos(ilk.header)):
        ilk.header.is_linked_to_previous = False
        p = ilk.header.paragraphs[0] if ilk.header.paragraphs else ilk.header.add_paragraph()
        p.add_run().add_picture(logo, height=Mm(14))
        degisti = True
    if alt_bilgi and (ilk.footer.is_linked_to_previous or bos(ilk.footer)):
        ilk.footer.is_linked_to_previous = False
        p = ilk.footer.paragraphs[0] if ilk.footer.paragraphs else ilk.footer.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run(alt_bilgi).font.size = Pt(8)
        degisti = True
    if degisti:
        d.save(str(yol))


@yontem("belge.pdf")
def docx_pdf(yol: str, cikti: str) -> dict:
    """DOCX → PDF (Word, yoksa LibreOffice)."""
    kaynak = _dosya(yol).resolve()
    hedef = Path(cikti).resolve()
    hedef.parent.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32" and _word_ile(kaynak, hedef):
        return {"pdf": str(hedef), "arac": "Word"}
    soffice = _soffice()
    if soffice:
        with tempfile.TemporaryDirectory() as gecici:
            subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", gecici, str(kaynak)],
                           check=True, capture_output=True, timeout=180)
            uretilen = Path(gecici) / (kaynak.stem + ".pdf")
            if not uretilen.is_file():
                raise RuntimeError("LibreOffice PDF üretemedi")
            shutil.move(str(uretilen), hedef)
        return {"pdf": str(hedef), "arac": "LibreOffice"}
    raise RuntimeError("PDF için Microsoft Word veya LibreOffice gerekli (DOCX üretildi).")


def _word_ile(kaynak: Path, hedef: Path) -> bool:
    try:
        import pythoncom
        import win32com.client
    except ImportError:
        return False
    pythoncom.CoInitialize()
    word = None
    try:
        try:
            word = win32com.client.DispatchEx("Word.Application")
        except Exception:  # noqa: BLE001 — Word kurulu değil
            return False
        word.Visible = False
        word.DisplayAlerts = 0
        doc = word.Documents.Open(str(kaynak), ReadOnly=True, AddToRecentFiles=False, ConfirmConversions=False)
        try:
            doc.SaveAs2(str(hedef), FileFormat=17)  # wdFormatPDF
        finally:
            doc.Close(False)
        return True
    finally:
        if word is not None:
            try:
                word.Quit()
            except Exception:  # noqa: BLE001
                pass
        pythoncom.CoUninitialize()


def _soffice() -> str | None:
    bul = shutil.which("soffice")
    if bul:
        return bul
    for aday in (r"C:\Program Files\LibreOffice\program\soffice.exe", r"C:\Program Files (x86)\LibreOffice\program\soffice.exe"):
        if os.path.isfile(aday):
            return aday
    return None


# ------------------------------------------------------------------ PDF araçları

@yontem("pdf.bilgi")
def pdf_bilgi(yol: str) -> dict:
    from pypdf import PdfReader

    r = PdfReader(str(_dosya(yol)))
    return {"sayfa": len(r.pages), "sifreli": r.is_encrypted}


@yontem("pdf.birlestir")
def pdf_birlestir(yollar: list[str], cikti: str) -> dict:
    """PDF'leri sırayla tek dosyada birleştirir."""
    from pypdf import PdfWriter

    if len(yollar) < 2:
        raise ValueError("Birleştirmek için en az iki PDF seçin")
    w = PdfWriter()
    for y in yollar:
        w.append(str(_dosya(y)))
    hedef = Path(cikti)
    hedef.parent.mkdir(parents=True, exist_ok=True)
    with hedef.open("wb") as f:
        w.write(f)
    return {"pdf": str(hedef), "sayfa": len(w.pages)}


def _araliklar(metin: str, toplam: int) -> list[list[int]]:
    """"1-3, 5, 7-" → [[1,2,3],[5],[7..toplam]] (1 tabanlı). Boş metin = her sayfa ayrı."""
    if not metin.strip():
        return [[i] for i in range(1, toplam + 1)]
    sonuc = []
    for parca in metin.replace(";", ",").split(","):
        parca = parca.strip()
        if not parca:
            continue
        if "-" in parca:
            a, b = parca.split("-", 1)
            bas = int(a) if a.strip() else 1
            son = int(b) if b.strip() else toplam
        else:
            bas = son = int(parca)
        if not (1 <= bas <= son <= toplam):
            raise ValueError(f"Geçersiz sayfa aralığı: {parca} (belge {toplam} sayfa)")
        sonuc.append(list(range(bas, son + 1)))
    return sonuc


@yontem("pdf.bol")
def pdf_bol(yol: str, klasor: str, araliklar: str = "") -> dict:
    """PDF'i aralıklara göre ayrı dosyalara böler: <ad>_1.pdf, <ad>_2.pdf ..."""
    from pypdf import PdfReader, PdfWriter

    kaynak = _dosya(yol)
    r = PdfReader(str(kaynak))
    gruplar = _araliklar(araliklar, len(r.pages))
    hedef = Path(klasor)
    hedef.mkdir(parents=True, exist_ok=True)
    dosyalar = []
    for i, sayfalar in enumerate(gruplar, 1):
        w = PdfWriter()
        for s in sayfalar:
            w.add_page(r.pages[s - 1])
        p = hedef / f"{kaynak.stem}_{i}.pdf"
        with p.open("wb") as f:
            w.write(f)
        dosyalar.append(str(p))
    return {"dosyalar": dosyalar}


# ------------------------------------------------------------------ Varsayılan şablonlar

UYARI = ("Bu belge programın örnek şablonudur; kullanmadan önce hukuki açıdan kontrol edin ve firmanıza göre düzenleyin.")

VARSAYILANLAR: list[dict] = [
    {
        "dosya": "is_sozlesmesi.docx", "ad": "Belirsiz süreli iş sözleşmesi", "tur": "İŞ SÖZLEŞMESİ",
        "baslik": "BELİRSİZ SÜRELİ İŞ SÖZLEŞMESİ",
        "paragraflar": [
            "İŞVEREN: {{ firma.unvan }}, {{ firma.adres }} (Vergi Dairesi / No: {{ firma.vergi_dairesi }} / {{ firma.vergi_no }})",
            "İŞÇİ: {{ personel.ad_soyad }}, T.C. Kimlik No: {{ personel.tc }}, Doğum tarihi: {{ personel.dogum_tarihi }}, Adres: {{ personel.adres }}",
            "İŞYERİ: {{ sube.ad }} (SGK işyeri sicil no: {{ sube.sicil }})",
            "Madde 1 — İşçi, {{ personel.ise_giris }} tarihinden itibaren işverene ait işyerinde {{ personel.gorev }} olarak çalışacaktır.",
            "Madde 2 — İşçinin aylık ücreti {{ personel.ucret_turu }} {{ personel.ucret }} TL ({{ personel.ucret_yazi }}) olup her ay sonunda "
            "{% if personel.iban %}{{ personel.iban }} numaralı hesaba{% else %}işçinin banka hesabına{% endif %} ödenir.",
            "Madde 3 — Haftalık çalışma süresi 45 saattir. Fazla çalışma ve diğer konularda 4857 sayılı İş Kanunu hükümleri uygulanır.",
            "Madde 4 — Deneme süresi iki aydır. Bu süre içinde taraflar sözleşmeyi bildirimsiz ve tazminatsız feshedebilir.",
            "Madde 5 — Bu sözleşme iki nüsha olarak {{ bugun }} tarihinde düzenlenip taraflarca imzalanmıştır.",
        ],
        "imza": ["İŞVEREN", "İŞÇİ"],
    },
    {
        "dosya": "izin_formu.docx", "ad": "İzin talep formu", "tur": "İZİN FORMU", "baslik": "İZİN TALEP FORMU",
        "paragraflar": [
            "Firma: {{ firma.unvan }} — {{ sube.ad }}",
            "Personel: {{ personel.ad_soyad }} (Sicil {{ personel.sicil }}), Görevi: {{ personel.gorev }}",
            "İzin türü: {{ izin.tur }}",
            "İzin başlangıcı: {{ izin.baslangic }}    İzin bitişi: {{ izin.bitis }}    Süre: {{ izin.gun }} gün",
            "İşe başlama tarihi: {{ izin.ise_donus }}",
            "Açıklama: {{ izin.aciklama }}",
            "Yukarıda belirtilen tarihlerde izin kullanmak istiyorum. {{ bugun }}",
        ],
        "imza": ["PERSONEL", "ONAYLAYAN"],
    },
    {
        "dosya": "avans_makbuzu.docx", "ad": "Avans makbuzu", "tur": "AVANS MAKBUZU", "baslik": "AVANS MAKBUZU",
        "paragraflar": [
            "{{ firma.unvan }} işyerinden {{ avans.tarih }} tarihinde {{ avans.tutar }} TL ({{ avans.tutar_yazi }}) "
            "ücret avansı aldım. Bu tutarın {{ avans.kesinti_ayi }} ayı ücretimden kesilmesini kabul ederim.",
            "Personel: {{ personel.ad_soyad }}, T.C. Kimlik No: {{ personel.tc }}",
            "Açıklama: {{ avans.aciklama }}",
        ],
        "imza": ["TESLİM ALAN", "TESLİM EDEN"],
    },
    {
        "dosya": "ibraname.docx", "ad": "İbraname", "tur": "İBRANAME", "baslik": "İBRANAME",
        "paragraflar": [
            "{{ firma.unvan }} işyerinde {{ personel.ise_giris }} – {{ cikis.tarih }} tarihleri arasında {{ personel.gorev }} olarak çalıştım.",
            "İş sözleşmem {{ cikis.tarih }} tarihinde {{ cikis.neden }} nedeniyle sona ermiştir.",
            "Hesaplanan alacaklarım: kıdem tazminatı {{ cikis.kidem }} TL, ihbar tazminatı {{ cikis.ihbar }} TL, "
            "kullanılmayan izin ücreti {{ cikis.izin_ucreti }} TL; toplam {{ cikis.toplam }} TL ({{ cikis.toplam_yazi }}).",
            "Not: Türk Borçlar Kanunu m.420 gereği ibra sözleşmesi, sözleşmenin sona ermesinden itibaren bir ay geçmeden yapılamaz ve "
            "ödemenin banka aracılığıyla yapılması gerekir.",
            "Personel: {{ personel.ad_soyad }}, T.C. Kimlik No: {{ personel.tc }}    Tarih: {{ bugun }}",
        ],
        "imza": ["İŞÇİ"],
    },
    {
        "dosya": "fesih_bildirimi.docx", "ad": "İş sözleşmesi fesih bildirimi", "tur": "İŞTEN ÇIKIŞ",
        "baslik": "İŞ SÖZLEŞMESİ FESİH BİLDİRİMİ",
        "paragraflar": [
            "Sayın {{ personel.ad_soyad }} (T.C. {{ personel.tc }}),",
            "{{ personel.ise_giris }} tarihinden beri işyerimizde {{ personel.gorev }} olarak çalışmaktasınız. İş sözleşmeniz "
            "{{ cikis.tarih }} tarihi itibarıyla {{ cikis.neden }} (SGK çıkış kodu {{ cikis.kod }}) nedeniyle sona erecektir.",
            "{% if cikis.ihbar_gun %}İhbar süreniz {{ cikis.ihbar_gun }} gündür.{% endif %} "
            "Yasal alacaklarınız çıkış tarihinde banka hesabınıza ödenecektir.",
            "Bilgilerinize sunulur. {{ bugun }}",
            "{{ firma.unvan }}",
        ],
        "imza": ["İŞVEREN", "TEBELLÜĞ EDEN"],
    },
    {
        "dosya": "icra_cevap.docx", "ad": "İcra müzekkeresi cevap yazısı", "tur": "HUKUKİ",
        "baslik": "MAAŞ HACZİ MÜZEKKERESİNE CEVAP",
        "paragraflar": [
            "T.C. {{ icra.daire }} Müdürlüğü'ne — Dosya No: {{ icra.dosya_no }}",
            "Alacaklı: {{ icra.alacakli }}",
            "Müdürlüğünüzün {{ icra.teblig_tarihi }} tarihinde tebliğ alınan maaş haczi müzekkeresi gereği, "
            "işyerimizde çalışan {{ personel.ad_soyad }} (T.C. {{ personel.tc }}) adına kayda alınmıştır.",
            "Personelin net ücretinden İİK m.83 uyarınca yasal kesinti yapılacaktır. "
            "{% if icra.sira > 1 %}Dosyanız {{ icra.sira }}. sırada kayda alınmış olup önceki hacizler bittikçe kesinti yapılacaktır. {% endif %}"
            "{% if icra.toplam_borc %}Bildirilen toplam borç {{ icra.toplam_borc }} TL'dir.{% endif %}",
            "{% if icra.iban %}Ödemeler {{ icra.iban }} hesabına aktarılacaktır.{% endif %}",
            "Bilgilerinize arz ederiz. {{ bugun }} — {{ firma.unvan }}",
        ],
        "imza": ["İŞVEREN YETKİLİSİ"],
    },
    {
        "dosya": "arabuluculuk_notu.docx", "ad": "Arabuluculuk bilgi ve ödeme notu", "tur": "HUKUKİ",
        "baslik": "ARABULUCULUK ANLAŞMA VE ÖDEME NOTU",
        "paragraflar": [
            "İşveren: {{ firma.unvan }}    Personel: {{ personel.ad_soyad }} (T.C. {{ personel.tc }})",
            "Arabulucu: {{ arabuluculuk.arabulucu }}    Dosya No: {{ arabuluculuk.dosya_no }}    Durum: {{ arabuluculuk.durum }}",
            "Başvuru Tarihi: {{ arabuluculuk.basvuru_tarihi }}    Toplantı Tarihi: {{ arabuluculuk.toplanti_tarihi }}",
            "{% if arabuluculuk.ucret_payi %}Arabulucu Ücret Paylaşımı: {{ arabuluculuk.ucret_payi }}"
            "{% if arabuluculuk.ucret %} ({{ arabuluculuk.ucret }} TL){% endif %}.{% endif %}",
            "{% if arabuluculuk.kalemler_ozet %}Kalemler: {{ arabuluculuk.kalemler_ozet }}{% endif %}",
            "{% if arabuluculuk.anlasma_tutar %}Anlaşma Tarihi: {{ arabuluculuk.anlasma_tarihi }} — Anlaşma Tutarı: "
            "{{ arabuluculuk.anlasma_tutar }} TL ({{ arabuluculuk.anlasma_tutar_yazi }}).{% endif %}",
            "{% if arabuluculuk.vadeler_ozet %}Vadeler: {{ arabuluculuk.vadeler_ozet }}{% elif arabuluculuk.odeme_vadesi %}Ödeme Vadesi: {{ arabuluculuk.odeme_vadesi }}.{% endif %} "
            "{% if arabuluculuk.odeme_tarihi %}Ödeme Tarihi: {{ arabuluculuk.odeme_tarihi }}.{% endif %}",
            "Açıklama: {{ arabuluculuk.aciklama }}",
        ],
        "imza": ["HAZIRLAYAN"],
    },
]


@yontem("sablon.varsayilanlar")
def varsayilan_sablonlar(klasor: str) -> list[dict]:
    """Örnek şablonları (python-docx ile) klasöre yazar; [{dosya, ad, tur, yol}]."""
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt

    hedef = Path(klasor)
    hedef.mkdir(parents=True, exist_ok=True)
    sonuc = []
    for s in VARSAYILANLAR:
        d = Document()
        stil = d.styles["Normal"]
        stil.font.name = "Calibri"
        stil.font.size = Pt(11)
        b = d.add_paragraph()
        b.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = b.add_run(s["baslik"])
        r.bold = True
        r.font.size = Pt(14)
        for p in s["paragraflar"]:
            d.add_paragraph(p).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        d.add_paragraph()
        t = d.add_table(rows=2, cols=len(s["imza"]))
        for i, ad in enumerate(s["imza"]):
            t.cell(0, i).text = ad
            t.cell(1, i).text = "\n\nİmza"
        not_ = d.add_paragraph()
        nr = not_.add_run(UYARI)
        nr.italic = True
        nr.font.size = Pt(8)
        yol = hedef / s["dosya"]
        d.save(str(yol))
        sonuc.append({"dosya": s["dosya"], "ad": s["ad"], "tur": s["tur"], "yol": str(yol)})
    return sonuc


@yontem("belge.zip")
def belge_zip(yollar: list[str], adlar: list[str], cikti: str) -> dict:
    """Dosyaları (yollar) verilen adlarla (adlar) tek .zip'e koyar; aynı ad çakışırsa sayı eklenir."""
    if len(yollar) != len(adlar):
        raise ValueError("yollar ve adlar aynı uzunlukta olmalı")
    kullanilan: set[str] = set()
    with zipfile.ZipFile(cikti, "w", zipfile.ZIP_DEFLATED) as z:
        for yol, ad in zip(yollar, adlar):
            ad = Path(ad).name or "belge"
            taban, uzanti = os.path.splitext(ad)
            n, aday = 1, ad
            while aday in kullanilan:
                n += 1
                aday = f"{taban} ({n}){uzanti}"
            kullanilan.add(aday)
            z.write(str(_dosya(yol)), aday)
    return {"zip": cikti}


# ---------------------------------------------------------------- Belge Stüdyosu (görsel editör → DOCX şablonu)

_ALAN_AD = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$")
_BASLIK_PT = {1: 16, 2: 14, 3: 12}


def _jinja_kacis(metin: str) -> str:
    """Kullanıcının yazdığı düz metindeki `{{`, `{%`, `{#` Jinja olarak yorumlanmasın."""
    return re.sub(r"\{(?=[{%#])", "{{ '{' }}", metin)


def _tr_upper(metin: str) -> str:
    return metin.replace("i", "İ").replace("ı", "I").upper()


def _hex_rgb(deger: str | None) -> tuple[int, int, int] | None:
    if not deger:
        return None
    s = str(deger).strip()
    m_rgb = re.fullmatch(r"rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)", s, re.IGNORECASE)
    if m_rgb:
        r, g, b = int(m_rgb.group(1)), int(m_rgb.group(2)), int(m_rgb.group(3))
        if all(0 <= v <= 255 for v in (r, g, b)):
            return r, g, b
        return None
    h = s.lstrip("#")
    if len(h) == 6 and re.fullmatch(r"[0-9A-Fa-f]{6}", h):
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return None


def _pt_parse(deger: str | float | int | None) -> float | None:
    if deger is None or isinstance(deger, bool):
        return None
    m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(?:pt|px)?\s*", str(deger), re.IGNORECASE)
    if not m:
        return None
    v = float(m.group(1))
    return v if 6 <= v <= 72 else None


def _guvenli_logo(logo: str, cikti_dir: Path) -> Path | None:
    if not logo:
        return None
    p = Path(logo).resolve()
    try:
        p.relative_to(cikti_dir.resolve())
    except ValueError:
        return None
    if not p.is_file() or p.stat().st_size > 1024 * 1024:
        return None
    bas = p.read_bytes()[:8]
    if bas[:4] == b"\x89PNG" or bas[:3] == b"\xff\xd8\xff":
        return p
    return None


def _hucre_stil(hucre, sol_renk: str | None = None, zemin: str | None = None, ust_renk: str | None = None, alt_renk: str | None = None) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    tc_pr = hucre._tc.get_or_add_tcPr()
    if zemin:
        shd = OxmlElement("w:shd")
        shd.set(qn("w:fill"), zemin.lstrip("#").upper())
        tc_pr.append(shd)
    kenarlar = {}
    if sol_renk:
        kenarlar["left"] = (sol_renk.lstrip("#").upper(), "24")
    if ust_renk:
        kenarlar["top"] = (ust_renk.lstrip("#").upper(), "12")
    if alt_renk:
        kenarlar["bottom"] = (alt_renk.lstrip("#").upper(), "12")
    if kenarlar:
        tc_borders = OxmlElement("w:tcBorders")
        for yon in ("top", "left", "bottom", "right"):
            el = OxmlElement(f"w:{yon}")
            if yon in kenarlar:
                renk, kalinlik = kenarlar[yon]
                el.set(qn("w:val"), "single")
                el.set(qn("w:sz"), kalinlik)
                el.set(qn("w:space"), "0")
                el.set(qn("w:color"), renk)
            else:
                el.set(qn("w:val"), "none")
            tc_borders.append(el)
        tc_pr.append(tc_borders)


def _akis_yaz(par, ic: list | None, boyut_pt: float | None = None, kalin_baslik: bool = False) -> None:
    from docx.shared import Pt, RGBColor

    for d in ic or []:
        tip = d.get("type")
        if tip == "hardBreak":
            par.add_run().add_break()
            continue
        if tip == "alan":
            ad = str((d.get("attrs") or {}).get("ad", ""))
            if not _ALAN_AD.match(ad):
                raise ValueError(f"Geçersiz alan adı: {ad!r}")
            metin, markalar = "{{ " + ad + " }}", d.get("marks") or []
        elif tip == "text":
            ham = str(d.get("text", ""))
            metin = _jinja_kacis(ham)
            # Ardışık text düğümlerinin birleşip `{{`, `{%`, `{#` oluşturmasını önle
            if ham.endswith("{") and not metin.endswith("}}"):
                metin = metin[:-1] + "{{ '{' }}"
            markalar = d.get("marks") or []
        else:
            continue
        run = par.add_run(metin)
        if boyut_pt:
            run.font.size = Pt(boyut_pt)
        ad_set = {m.get("type") for m in markalar}
        run.bold = True if (kalin_baslik or "bold" in ad_set) else None
        run.italic = True if "italic" in ad_set else None
        run.underline = True if "underline" in ad_set else None
        if "strike" in ad_set:
            run.font.strike = True
        for m in markalar:
            if m.get("type") == "textStyle":
                attrs = m.get("attrs") or {}
                rgb = _hex_rgb(attrs.get("color"))
                if rgb:
                    run.font.color.rgb = RGBColor(*rgb)
                pt = _pt_parse(attrs.get("fontSize"))
                if pt:
                    run.font.size = Pt(pt)
                yazi = attrs.get("fontFamily")
                if yazi:
                    run.font.name = str(yazi).strip(" '\"").split(",")[0][:40]


def _hiza(par, attrs: dict | None, varsayilan_hiza: str | None = None) -> None:
    from docx.enum.text import WD_ALIGN_PARAGRAPH as H

    esle = {"left": H.LEFT, "center": H.CENTER, "right": H.RIGHT, "justify": H.JUSTIFY}
    ta = (attrs or {}).get("textAlign") or varsayilan_hiza
    if ta in esle:
        par.alignment = esle[ta]


def _blok_yaz(belge, dugum: dict, kap=None, derinlik: int = 0, vurgu_rengi: str = "#1E3A5F", varsayilan_hiza: str | None = None) -> None:
    """TipTap düğümünü belgeye (ya da tablo hücresine) yazar. `kap` = belge ya da hücre."""
    from docx.shared import Mm

    if derinlik > 32:
        raise ValueError("Belge iç içe blok derinliği çok fazla (en çok 32)")
    hedef = kap if kap is not None else belge
    tip = dugum.get("type")
    if tip == "studyoBlok":
        attrs = dugum.get("attrs") or {}
        blok_hiza = attrs.get("hiza") or varsayilan_hiza
        for alt in dugum.get("content") or []:
            _blok_yaz(belge, alt, kap=kap, derinlik=derinlik + 1, vurgu_rengi=vurgu_rengi, varsayilan_hiza=blok_hiza)
    elif tip == "callout":
        if kap is not None:
            for alt in dugum.get("content") or []:
                _blok_yaz(belge, alt, kap=kap, derinlik=derinlik + 1, vurgu_rengi=vurgu_rengi, varsayilan_hiza=varsayilan_hiza)
            return
        t = hedef.add_table(rows=1, cols=1)
        h = t.cell(0, 0)
        _hucre_stil(h, sol_renk=vurgu_rengi, zemin="F8FAFC")
        bos_mu = True
        for alt in dugum.get("content") or []:
            if alt.get("type") == "paragraph":
                p = h.paragraphs[0] if bos_mu else h.add_paragraph()
                bos_mu = False
                _hiza(p, alt.get("attrs"), varsayilan_hiza)
                _akis_yaz(p, alt.get("content"))
            else:
                _blok_yaz(belge, alt, kap=h, derinlik=derinlik + 1, vurgu_rengi=vurgu_rengi, varsayilan_hiza=varsayilan_hiza)
        belge.add_paragraph()
    elif tip == "blockquote":
        for alt in dugum.get("content") or []:
            if alt.get("type") == "paragraph":
                p = hedef.add_paragraph()
                p.paragraph_format.left_indent = Mm(8)
                _hiza(p, alt.get("attrs"), varsayilan_hiza)
                _akis_yaz(p, alt.get("content"))
                for r in p.runs:
                    r.italic = True
    elif tip == "pageBreak":
        if kap is None:
            belge.add_page_break()
    elif tip == "paragraph":
        p = hedef.add_paragraph()
        _hiza(p, dugum.get("attrs"), varsayilan_hiza)
        _akis_yaz(p, dugum.get("content"))
    elif tip == "heading":
        sev = int((dugum.get("attrs") or {}).get("level", 1))
        p = hedef.add_paragraph()
        _hiza(p, dugum.get("attrs"), varsayilan_hiza)
        _akis_yaz(p, dugum.get("content"), boyut_pt=_BASLIK_PT.get(sev, 12), kalin_baslik=True)
    elif tip in ("bulletList", "orderedList"):
        stil = "List Bullet" if tip == "bulletList" else "List Number"
        for oge in dugum.get("content") or []:
            for alt in oge.get("content") or []:
                if alt.get("type") == "paragraph":
                    p = hedef.add_paragraph(style=stil)
                    _hiza(p, alt.get("attrs"), varsayilan_hiza)
                    _akis_yaz(p, alt.get("content"))
    elif tip == "table":
        satirlar = dugum.get("content") or []
        if not satirlar:
            return
        sutun = max(len(s.get("content") or []) for s in satirlar)
        tablo = hedef.add_table(rows=len(satirlar), cols=max(sutun, 1))
        tablo.style = "Table Grid"
        for i, satir in enumerate(satirlar):
            for j, hucre in enumerate(satir.get("content") or []):
                h = tablo.cell(i, j)
                ilk = True
                for alt in hucre.get("content") or []:
                    if alt.get("type") == "paragraph":
                        p = h.paragraphs[0] if ilk else h.add_paragraph()
                        ilk = False
                        _hiza(p, alt.get("attrs"), varsayilan_hiza)
                        _akis_yaz(p, alt.get("content"), kalin_baslik=hucre.get("type") == "tableHeader")
    elif tip == "horizontalRule":
        p = hedef.add_paragraph()
        _akis_yaz(p, [{"type": "text", "text": "_" * 60}])
    # bilinmeyen düğümler yok sayılır (editör yalnız yukarıdakileri üretir)


def _studyo_antet_ekle(belge, tasarim: dict, antet: dict, vurgu_rengi: str, cikti_dir: Path, icerik_genisligi_mm: float = 170.0) -> None:
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Mm, Pt, RGBColor

    bolum = belge.sections[0]
    duzen = tasarim.get("antetDuzeni", "classic")
    rgb = _hex_rgb(vurgu_rengi) or (30, 58, 95)

    if duzen != "none" and antet:
        bolum.header.is_linked_to_previous = False
        unvan = _jinja_kacis(str(antet.get("unvan") or "").strip())
        eposta = _jinja_kacis(str(antet.get("eposta") or "").strip())
        rozet = _jinja_kacis(str(tasarim.get("ustRozet") or "").strip())
        logo_yol = _guvenli_logo(str(antet.get("logoYolu") or "").strip(), cikti_dir)
        t = bolum.header.add_table(rows=1, cols=2, width=Mm(max(80.0, icerik_genisligi_mm)))
        sol, sag = t.cell(0, 0), t.cell(0, 1)
        _hucre_stil(sol, alt_renk=vurgu_rengi)
        _hucre_stil(sag, alt_renk=vurgu_rengi)
        p_sol = sol.paragraphs[0]
        if logo_yol is not None:
            p_sol.add_run().add_picture(str(logo_yol), height=Mm(12))
            if unvan:
                p_sol.add_run("  ")
        if unvan:
            r = p_sol.add_run(unvan)
            r.bold = True
            r.font.size = Pt(10)
            r.font.color.rgb = RGBColor(*rgb)
        if eposta:
            pe = sol.add_paragraph()
            re_ = pe.add_run(eposta)
            re_.font.size = Pt(8)
        p_sag = sag.paragraphs[0]
        p_sag.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if rozet:
            rr = p_sag.add_run(_tr_upper(rozet))
            rr.bold = True
            rr.font.size = Pt(8)
            rr.font.color.rgb = RGBColor(*rgb)
            p_sag.add_run("\n")
        rk = p_sag.add_run("REF: {{ belge.kod }}")
        rk.font.size = Pt(7.5)

    if tasarim.get("isoAltbilgi") or tasarim.get("iletisimAltbilgi"):
        bolum.footer.is_linked_to_previous = False
        if tasarim.get("isoAltbilgi"):
            t = bolum.footer.add_table(rows=1, cols=5, width=Mm(max(80.0, icerik_genisligi_mm)))
            basliklar = [
                ("DOKÜMAN KODU", "{{ belge.kod }}"),
                ("İLK YAYIN", "{{ bugun }}"),
                ("REVİZYON", "{{ belge.revizyon }}"),
                ("SAYFA NO", "1 / 1"),
                ("EVRAK NO", "{{ belge.evrak_no }}"),
            ]
            for i, (et, val) in enumerate(basliklar):
                h = t.cell(0, i)
                _hucre_stil(h, ust_renk="374151", alt_renk="D1D5DB")
                p = h.paragraphs[0]
                re_ = p.add_run(et + "\n")
                re_.font.size = Pt(6.5)
                rv = p.add_run(val)
                rv.bold = True
                rv.font.size = Pt(7.5)
        if tasarim.get("iletisimAltbilgi") and antet:
            ozel_alt = _jinja_kacis(str(antet.get("altBilgi") or "").strip())
            if ozel_alt:
                satir = ozel_alt
            else:
                parcalar = [_jinja_kacis(str(antet.get("adres") or "").strip())]
                tel = _jinja_kacis(str(antet.get("telefon") or "").strip())
                eposta = _jinja_kacis(str(antet.get("eposta") or "").strip())
                alt_metin = " | ".join(x for x in (f"E-posta: {eposta}" if eposta else "", f"Tel: {tel}" if tel else "") if x)
                if alt_metin:
                    parcalar.append(alt_metin)
                satir = "\n".join(x for x in parcalar if x)
            if satir:
                pf = bolum.footer.add_paragraph()
                pf.alignment = WD_ALIGN_PARAGRAPH.CENTER
                rf = pf.add_run(satir)
                rf.font.size = Pt(7.5)


@yontem("belge.studyo")
def belge_studyo(belge: dict, cikti: str, sayfa: dict | None = None, tasarim: dict | None = None, antet: dict | None = None) -> dict:
    """Stüdyo belgesinden (TipTap JSON) Word şablonu üretir; üretileni docxtpl ile doğrular, kullanılan alanları döndürür."""
    from docx import Document
    from docx.shared import Mm, Pt
    from docxtpl import DocxTemplate

    sayfa = sayfa or {}
    tasarim = tasarim or {}
    ham_kenar = sayfa.get("kenarMm") if sayfa.get("kenarMm") is not None else tasarim.get("kenarMm")
    if isinstance(ham_kenar, bool):
        raise ValueError("Sayfa kenar boşluğu sayı olmalı")
    kenar = float(20 if ham_kenar is None else ham_kenar)
    if not 5 <= kenar <= 50:
        raise ValueError("Sayfa kenar boşluğu 5-50 mm olmalı")
    yogunluk = tasarim.get("yogunluk")
    if yogunluk == "compact":
        kenar = max(8.0, kenar - 3.0)
    elif yogunluk == "airy":
        kenar = min(45.0, kenar + 4.0)
    yazi = str(sayfa.get("yazi") if sayfa.get("yazi") is not None else (tasarim.get("yazi") or "Arial"))[:40]
    ham_boyut = sayfa.get("boyutPt") if sayfa.get("boyutPt") is not None else tasarim.get("boyutPt")
    if isinstance(ham_boyut, bool):
        raise ValueError("Yazı boyutu sayı olmalı")
    boyut = float(11 if ham_boyut is None else ham_boyut)
    if not 7 <= boyut <= 24:
        raise ValueError("Yazı boyutu 7-24 pt olmalı")
    vurgu_rengi = str(tasarim.get("vurguRengi") or "#1E3A5F")
    if not re.fullmatch(r"#[0-9A-Fa-f]{6}", vurgu_rengi):
        vurgu_rengi = "#1E3A5F"
    hedef = Path(cikti)
    hedef.parent.mkdir(parents=True, exist_ok=True)
    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Mm(210), Mm(297)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Mm(kenar)
    normal = d.styles["Normal"]
    normal.font.name, normal.font.size = yazi, Pt(boyut)
    satir_araligi = tasarim.get("satirAraligi")
    if not isinstance(satir_araligi, bool) and isinstance(satir_araligi, (int, float)) and 1.0 <= float(satir_araligi) <= 2.5:
        normal.paragraph_format.line_spacing = float(satir_araligi)
    if antet or tasarim.get("isoAltbilgi") or tasarim.get("iletisimAltbilgi"):
        _studyo_antet_ekle(d, tasarim, antet or {}, vurgu_rengi, hedef.parent, 210.0 - 2.0 * kenar)
    for dugum in (belge or {}).get("content") or []:
        _blok_yaz(d, dugum, vurgu_rengi=vurgu_rengi)
    d.save(str(hedef))
    try:
        degiskenler = sorted(DocxTemplate(str(hedef)).get_undeclared_template_variables())
        return {"degiskenler": degiskenler, "hata": None}
    except Exception as e:  # noqa: BLE001
        return {"degiskenler": [], "hata": str(e)}


# ---------------------------------------------------------------- DOCX → TipTap JSON (Stüdyoda Word şablonu açma)

_JINJA_TAG_RE = re.compile(r"\{#-?.*?-?#\}|\{%-?\s*(.*?)\s*-?%\}", re.DOTALL)
_ALAN_EXPR_RE = re.compile(r"\{\{-?\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*-?\}\}")
_AZAMI_DOCX_BLOK = 2000
_AZAMI_DOCX_KARAKTER = 200_000
_AZAMI_DOCX_TABLO_SATIR = 500


def _par_run_markalari(par) -> list[tuple[str, tuple[str, ...]]]:
    """Paragraftaki run'ları (metin, mark_demeti) listesi olarak döndürür."""
    sonuc: list[tuple[str, tuple[str, ...]]] = []
    if par.runs:
        for r in par.runs:
            metin = r.text or ""
            if not metin:
                continue
            markalar: list[str] = []
            if r.bold:
                markalar.append("bold")
            if r.italic:
                markalar.append("italic")
            if r.underline:
                markalar.append("underline")
            if r.font is not None and r.font.strike:
                markalar.append("strike")
            sonuc.append((metin, tuple(markalar)))
    elif par.text:
        sonuc.append((par.text, ()))
    return sonuc


def _metin_dugumleri_ekle(hedef: list[dict], metin: str, markalar: tuple[str, ...]) -> None:
    """Düz metni satır sonlarına bölerek TipTap text/hardBreak düğümlerine ekler; bitişik aynı markalı text'leri birleştirir."""
    if not metin:
        return
    parcalar = metin.split("\n")
    mark_listesi = [{"type": m} for m in markalar] if markalar else None
    for idx, parca in enumerate(parcalar):
        if idx > 0:
            hedef.append({"type": "hardBreak"})
        if not parca:
            continue
        if (
            hedef
            and hedef[-1].get("type") == "text"
            and hedef[-1].get("marks") == mark_listesi
        ):
            hedef[-1]["text"] += parca
        else:
            dugum: dict = {"type": "text", "text": parca}
            if mark_listesi:
                dugum["marks"] = mark_listesi
            hedef.append(dugum)


def _par_inline_donustur(par, yigin: list[bool] | None = None) -> tuple[list[dict], bool, bool]:
    """Paragrafı run-arası bölünmüş Jinja etiketlerini koruyarak TipTap inline düğümlerine çevirir.
    Dönüş: (dugum_listesi, jinja_basitlestirildi, gizli_dalda_kaldi)."""
    parcalar = _par_run_markalari(par)
    if not parcalar:
        return [], False, (yigin is not None and not all(yigin))

    tam_metin_parca: list[str] = []
    karakter_mark: list[tuple[str, ...]] = []
    for metin, markalar in parcalar:
        tam_metin_parca.append(metin)
        karakter_mark.extend([markalar] * len(metin))
    tam_metin = "".join(tam_metin_parca)

    # 1) {% if/elif/else/endif %} ve {# yorum #} etiketlerini ayıkla
    jinja_basitlestirildi = False
    aktif_yigin = yigin if yigin is not None else []
    baslangicta_gorunur = all(aktif_yigin)
    tutulan_karakter: list[str] = []
    tutulan_mark: list[tuple[str, ...]] = []
    konum = 0
    for m in _JINJA_TAG_RE.finditer(tam_metin):
        if all(aktif_yigin):
            tutulan_karakter.append(tam_metin[konum:m.start()])
            tutulan_mark.extend(karakter_mark[konum:m.start()])
        jinja_basitlestirildi = True
        if m.group(0).startswith("{%"):
            ifade = (m.group(1) or "").strip()
            kelime = ifade.split()[0].lower() if ifade else ""
            if kelime == "if":
                aktif_yigin.append(True)
            elif kelime in ("elif", "else"):
                if aktif_yigin:
                    aktif_yigin[-1] = False
            elif kelime == "endif":
                if aktif_yigin:
                    aktif_yigin.pop()
        konum = m.end()
    if all(aktif_yigin):
        tutulan_karakter.append(tam_metin[konum:])
        tutulan_mark.extend(karakter_mark[konum:])
    temiz_metin = "".join(tutulan_karakter)
    gizli_atla = (not baslangicta_gorunur or jinja_basitlestirildi) and not temiz_metin.strip()

    # 2) {{ alan.adi }} ifadelerini TipTap `alan` çip düğümlerine dönüştür
    ic: list[dict] = []

    def _duz_aralik_ekle(bas: int, son: int) -> None:
        if bas >= son:
            return
        i = bas
        while i < son:
            mk = tutulan_mark[i]
            j = i + 1
            while j < son and tutulan_mark[j] == mk:
                j += 1
            _metin_dugumleri_ekle(ic, temiz_metin[i:j], mk)
            i = j

    son_konum = 0
    for m in _ALAN_EXPR_RE.finditer(temiz_metin):
        _duz_aralik_ekle(son_konum, m.start())
        ad = m.group(1)
        alan_dugum: dict = {"type": "alan", "attrs": {"ad": ad}}
        if m.start() < len(tutulan_mark) and tutulan_mark[m.start()]:
            alan_dugum["marks"] = [{"type": mk} for mk in tutulan_mark[m.start()]]
        ic.append(alan_dugum)
        son_konum = m.end()
    _duz_aralik_ekle(son_konum, len(temiz_metin))
    return ic, jinja_basitlestirildi, gizli_atla


def _par_hiza_adi(par) -> str | None:
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    hiza = par.alignment
    if hiza == WD_ALIGN_PARAGRAPH.CENTER:
        return "center"
    if hiza == WD_ALIGN_PARAGRAPH.RIGHT:
        return "right"
    if hiza == WD_ALIGN_PARAGRAPH.JUSTIFY:
        return "justify"
    return None


def _par_baslik_seviyesi(par, stil_adi: str, hiza: str | None) -> int | None:
    s = stil_adi.strip().lower()
    if s.startswith(("heading 1", "başlık 1", "title", "konu başlığı")):
        return 1
    if s.startswith(("heading 2", "başlık 2", "subtitle", "alt başlık")):
        return 2
    if s.startswith(("heading 3", "başlık 3")):
        return 3
    # Düz Normal stilde ortalı, tamamı kalın ve >=13pt kısa paragrafları H1 başlık say
    if hiza == "center" and s in ("", "normal"):
        metin = (par.text or "").strip()
        dolu_runlar = [r for r in par.runs if (r.text or "").strip()]
        if 0 < len(metin) <= 140 and dolu_runlar and all(bool(r.bold) for r in dolu_runlar):
            azami_pt = 0.0
            for r in dolu_runlar:
                if r.font is not None and r.font.size is not None:
                    azami_pt = max(azami_pt, float(r.font.size.pt))
            if azami_pt >= 13.0:
                return 1
    return None


def _par_liste_turu(par, stil_adi: str) -> str | None:
    from docx.oxml.ns import qn

    s = stil_adi.strip().lower()
    if s.startswith(("list bullet", "madde", "bullet")):
        return "bulletList"
    if s.startswith(("list number", "numaralı", "number")):
        return "orderedList"
    p_pr = par._p.pPr
    if p_pr is not None and p_pr.find(qn("w:numPr")) is not None:
        if "number" in s or "decimal" in s or "numara" in s:
            return "orderedList"
        return "bulletList"
    return None


def _studyo_blok(blok_tipi: str, etiket: str, icerik: list[dict], alt_bosluk: int = 8) -> dict:
    return {
        "type": "studyoBlok",
        "attrs": {
            "blokTipi": blok_tipi,
            "etiket": etiket,
            "hiza": "",
            "zemin": "transparent",
            "altBosluk": alt_bosluk,
        },
        "content": icerik,
    }


def _par_dugumu(par, yigin: list[bool] | None = None) -> tuple[dict | None, str | None, int | None, bool]:
    """Paragrafı TipTap block düğümüne çevirir; (dugum|None, liste_turu, baslik_seviyesi, jinja_bayrak)."""
    stil_adi = par.style.name if par.style is not None and par.style.name else ""
    hiza = _par_hiza_adi(par)
    liste_turu = _par_liste_turu(par, stil_adi)
    baslik_sev = None if liste_turu else _par_baslik_seviyesi(par, stil_adi, hiza)
    ic, jinja, gizli_atla = _par_inline_donustur(par, yigin=yigin)
    if gizli_atla:
        return None, None, None, jinja
    if baslik_sev is not None:
        attrs: dict = {"level": baslik_sev}
        if hiza:
            attrs["textAlign"] = hiza
        dugum: dict = {"type": "heading", "attrs": attrs}
    else:
        dugum = {"type": "paragraph"}
        if hiza:
            dugum["attrs"] = {"textAlign": hiza}
    if ic:
        dugum["content"] = ic
    return dugum, liste_turu, baslik_sev, jinja


@yontem("belge.docx_oku")
def belge_docx_oku(yol: str) -> dict:
    """Word (.docx) şablonunu Stüdyoda düzenlenebilir TipTap JSON biçimine çevirir."""
    from docx import Document
    from docx.oxml.table import CT_Tbl
    from docx.oxml.text.paragraph import CT_P
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    d = Document(str(_dosya(yol)))
    jinja_basitlestirildi = False
    ham_bloklar: list[tuple[str, dict]] = []  # ("heading1"|"body"|"table", node)
    aktif_liste_turu: str | None = None
    aktif_liste_ogeleri: list[dict] = []
    govde_yigin: list[bool] = []
    toplam_karakter = 0
    toplam_tablo_satir = 0

    def _karakter_ekle(metin: str) -> None:
        nonlocal toplam_karakter
        toplam_karakter += len(metin or "")
        if toplam_karakter > _AZAMI_DOCX_KARAKTER:
            raise ValueError("Word şablonu çok büyük (en çok 200.000 karakter)")

    def _listeyi_kapat() -> None:
        nonlocal aktif_liste_turu, aktif_liste_ogeleri
        if aktif_liste_turu and aktif_liste_ogeleri:
            ham_bloklar.append(("body", {"type": aktif_liste_turu, "content": aktif_liste_ogeleri}))
        aktif_liste_turu = None
        aktif_liste_ogeleri = []

    sayac = 0
    for cocuk in d.element.body.iterchildren():
        if sayac >= _AZAMI_DOCX_BLOK:
            break
        if isinstance(cocuk, CT_P):
            sayac += 1
            par = Paragraph(cocuk, d)
            _karakter_ekle(par.text)
            dugum, liste_turu, baslik_sev, jinja = _par_dugumu(par, yigin=govde_yigin)
            if jinja:
                jinja_basitlestirildi = True
            if dugum is None:
                continue
            if liste_turu:
                if aktif_liste_turu != liste_turu:
                    _listeyi_kapat()
                    aktif_liste_turu = liste_turu
                aktif_liste_ogeleri.append({"type": "listItem", "content": [dugum]})
            else:
                _listeyi_kapat()
                if baslik_sev == 1 and not ham_bloklar:
                    ham_bloklar.append(("heading1", dugum))
                else:
                    ham_bloklar.append(("body", dugum))
        elif isinstance(cocuk, CT_Tbl):
            sayac += 1
            _listeyi_kapat()
            tbl = Table(cocuk, d)
            satir_dugumleri: list[dict] = []
            for r_idx, satir in enumerate(tbl.rows):
                toplam_tablo_satir += 1
                if toplam_tablo_satir > _AZAMI_DOCX_TABLO_SATIR:
                    raise ValueError("Word şablonundaki tablo satır sayısı çok fazla (en çok 500 satır)")
                gorulen_tc: set[int] = set()
                hucre_dugumleri: list[dict] = []
                for hucre in satir.cells:
                    tc_id = id(hucre._tc)
                    if tc_id in gorulen_tc:
                        continue
                    gorulen_tc.add(tc_id)
                    h_yigin: list[bool] = []
                    h_par_listesi: list[dict] = []
                    for hp in hucre.paragraphs:
                        _karakter_ekle(hp.text)
                        hp_dugum, _, _, hp_jinja = _par_dugumu(hp, yigin=h_yigin)
                        if hp_jinja:
                            jinja_basitlestirildi = True
                        if hp_dugum is not None:
                            h_par_listesi.append(hp_dugum)
                    if not h_par_listesi:
                        h_par_listesi = [{"type": "paragraph"}]
                    hucre_dugumleri.append({
                        "type": "tableHeader" if r_idx == 0 else "tableCell",
                        "content": h_par_listesi,
                    })
                if hucre_dugumleri:
                    satir_dugumleri.append({"type": "tableRow", "content": hucre_dugumleri})
            if satir_dugumleri:
                ham_bloklar.append(("table", {"type": "table", "content": satir_dugumleri}))
    _listeyi_kapat()

    # studyoBlok sarmalayıcılarıyla grupla ki Şablon Stüdyosu blok araçlarıyla yönetilebilsin
    sonuc_bloklar: list[dict] = []
    govde_tampon: list[dict] = []

    def _govdeyi_bosalt() -> None:
        nonlocal govde_tampon
        if govde_tampon:
            sonuc_bloklar.append(_studyo_blok("body_text", "Belge Metni", govde_tampon, alt_bosluk=8))
            govde_tampon = []

    for tur, dugum in ham_bloklar:
        if tur == "heading1":
            _govdeyi_bosalt()
            sonuc_bloklar.append(_studyo_blok("doc_title", "Belge Başlığı", [dugum], alt_bosluk=8))
        elif tur == "table":
            _govdeyi_bosalt()
            sonuc_bloklar.append(_studyo_blok("custom_table", "Tablo / İmza Bloğu", [dugum], alt_bosluk=10))
        else:
            govde_tampon.append(dugum)
    _govdeyi_bosalt()

    if not sonuc_bloklar:
        sonuc_bloklar = [_studyo_blok("body_text", "Belge Metni", [{"type": "paragraph"}], alt_bosluk=8)]

    return {
        "kaynak": {"type": "doc", "content": sonuc_bloklar},
        "jinjaBasitlestirildi": jinja_basitlestirildi,
    }

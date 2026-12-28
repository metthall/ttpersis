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


def _akis_yaz(par, ic: list | None, boyut_pt: float | None = None, kalin_baslik: bool = False) -> None:
    from docx.shared import Pt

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
            metin, markalar = _jinja_kacis(str(d.get("text", ""))), d.get("marks") or []
        else:
            continue
        run = par.add_run(metin)
        if boyut_pt:
            run.font.size = Pt(boyut_pt)
        ad_set = {m.get("type") for m in markalar}
        run.bold = True if (kalin_baslik or "bold" in ad_set) else None
        run.italic = True if "italic" in ad_set else None
        run.underline = True if "underline" in ad_set else None


def _hiza(par, attrs: dict | None) -> None:
    from docx.enum.text import WD_ALIGN_PARAGRAPH as H

    esle = {"left": H.LEFT, "center": H.CENTER, "right": H.RIGHT, "justify": H.JUSTIFY}
    ta = (attrs or {}).get("textAlign")
    if ta in esle:
        par.alignment = esle[ta]


def _blok_yaz(belge, dugum: dict, kap=None, derinlik: int = 0) -> None:
    """TipTap düğümünü belgeye (ya da tablo hücresine) yazar. `kap` = belge ya da hücre."""
    hedef = kap if kap is not None else belge
    tip = dugum.get("type")
    if tip == "paragraph":
        p = hedef.add_paragraph()
        _hiza(p, dugum.get("attrs"))
        _akis_yaz(p, dugum.get("content"))
    elif tip == "heading":
        sev = int((dugum.get("attrs") or {}).get("level", 1))
        p = hedef.add_paragraph()
        _hiza(p, dugum.get("attrs"))
        _akis_yaz(p, dugum.get("content"), boyut_pt=_BASLIK_PT.get(sev, 12), kalin_baslik=True)
    elif tip in ("bulletList", "orderedList"):
        stil = "List Bullet" if tip == "bulletList" else "List Number"
        for oge in dugum.get("content") or []:
            for alt in oge.get("content") or []:
                if alt.get("type") == "paragraph":
                    p = hedef.add_paragraph(style=stil)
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
                        _hiza(p, alt.get("attrs"))
                        _akis_yaz(p, alt.get("content"), kalin_baslik=hucre.get("type") == "tableHeader")
    elif tip == "horizontalRule":
        p = hedef.add_paragraph()
        _akis_yaz(p, [{"type": "text", "text": "_" * 60}])
    # bilinmeyen düğümler yok sayılır (editör yalnız yukarıdakileri üretir)


@yontem("belge.studyo")
def belge_studyo(belge: dict, cikti: str, sayfa: dict | None = None) -> dict:
    """Stüdyo belgesinden (TipTap JSON) Word şablonu üretir; üretileni docxtpl ile doğrular, kullanılan alanları döndürür."""
    from docx import Document
    from docx.shared import Mm, Pt
    from docxtpl import DocxTemplate

    sayfa = sayfa or {}
    kenar = float(sayfa.get("kenarMm", 20))
    if not 5 <= kenar <= 50:
        raise ValueError("Sayfa kenar boşluğu 5-50 mm olmalı")
    yazi = str(sayfa.get("yazi", "Arial"))[:40]
    boyut = float(sayfa.get("boyutPt", 11))
    if not 7 <= boyut <= 24:
        raise ValueError("Yazı boyutu 7-24 pt olmalı")
    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Mm(210), Mm(297)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Mm(kenar)
    normal = d.styles["Normal"]
    normal.font.name, normal.font.size = yazi, Pt(boyut)
    for dugum in (belge or {}).get("content") or []:
        _blok_yaz(d, dugum)
    hedef = Path(cikti)
    hedef.parent.mkdir(parents=True, exist_ok=True)
    d.save(str(hedef))
    try:
        degiskenler = sorted(DocxTemplate(str(hedef)).get_undeclared_template_variables())
        return {"degiskenler": degiskenler, "hata": None}
    except Exception as e:  # noqa: BLE001
        return {"degiskenler": [], "hata": str(e)}

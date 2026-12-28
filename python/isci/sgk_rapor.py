"""SGK iş göremezlik (raporlu gün) raporu okuyucusu (DB'ye yazmaz).

- `sgkrapor.oku`: tek dosya (PDF ya da resim) → rapor kayıtları. Önce PDF'in metin katmanı okunur; yalnız metni olmayan (taranmış) dosyada OCR denenir.
  OCR için `tesseract` programı ve `pytesseract` + `pypdfium2` paketleri gerekir; kurulu değilse dosya `OCR_YOK` durumuyla döner (hata değildir).
- Hesaplamaz, bordroya/izne yazmaz: yalnız alanları çıkarır. Kişi TC ile eşleştirilir (SGK çıktısında Türkçe harfler düşer, ad güvenilmez).
- Tarihler ISO (YYYY-AA-GG); SGK'nın "boş" tarihi 0001-01-01 None döner.
"""
from __future__ import annotations

import re
import shutil
from pathlib import Path

from .yontemler import yontem

RESIM = {".png", ".jpg", ".jpeg", ".tif", ".tiff"}
_BASLIK = "is goremezlik raporu"
# (alan, etiket) — etiketler ASCII'ye indirgenmiş metinde aranır (SGK çıktısında Türkçe harf yok; OCR de karıştırır)
_ETIKETLER = [
    ("tc", "tc kimlik no"), ("ad_soyad", "ad soyad"), ("takip_no", "rapor takip no"), ("sira_no", "rapor sira no"),
    ("tesis_kodu", "tesis kodu"), ("brans_kodu", "brans kodu"), ("poliklinik_tarihi", "poliklinik tarihi"),
    ("ekrana_dustugu_tarih", "ekrana dustugu tarih"), ("vaka", "vaka"), ("rapor_durumu", "rapor durumu"),
    ("hastane_yatis", "hastane yatis tarihi"), ("hastane_cikis", "hastane cikis tarihi"),
    ("ayakta_baslama", "ayakta baslama tarihi"), ("ayakta_bitis", "ayakta bitis tarihi"),
]
_TARIH_ALANLARI = ["poliklinik_tarihi", "ekrana_dustugu_tarih", "hastane_yatis", "hastane_cikis", "ayakta_baslama", "ayakta_bitis"]
_ASCII = str.maketrans("ıİşŞğĞüÜöÖçÇ", "iissgguuoocc")


def _indir(m: str) -> str:
    """Uzunluğu değişmeyen ASCII indirgeme (konum eşlemesi korunur)."""
    return m.translate(_ASCII).lower()


def _tarih(v: str) -> str | None:
    v = v.strip()
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", v) or None
    if m:
        y, a, g = m.groups()
    else:
        d = re.fullmatch(r"(\d{2})[./](\d{2})[./](\d{4})", v)
        if not d:
            return None
        g, a, y = d.groups()
    return None if y == "0001" else f"{y}-{a}-{g}"


def _bolumler(metin: str) -> list[str]:
    ind = _indir(metin)
    yerler = [m.start() for m in re.finditer(re.escape(_BASLIK), ind)]
    if len(yerler) <= 1:
        return [metin]
    yerler.append(len(metin))
    return [metin[yerler[i]:yerler[i + 1]] for i in range(len(yerler) - 1)]


def rapor_metin_coz(metin: str) -> dict | None:
    """Tek raporun metni → alanlar; tanınmazsa None. Uzun değerlerin alt satıra kayması etiketler arası metin birleştirilerek giderilir."""
    duz = re.sub(r"\s+", " ", metin)
    ind = _indir(duz)
    bulunan: list[tuple[int, int, str]] = []
    for alan, etiket in _ETIKETLER:
        kalip = r"\s".join(re.escape(p) for p in etiket.split(" ")) + r"\s?:"
        # "vaka" gibi kısa etiket başka sözcüğün parçası olmasın
        m = re.search(r"(?<![a-z])" + kalip, ind)
        if m:
            bulunan.append((m.start(), m.end(), alan))
    bulunan.sort()
    ham: dict[str, str] = {}
    for i, (_, son, alan) in enumerate(bulunan):
        bit = bulunan[i + 1][0] if i + 1 < len(bulunan) else len(duz)
        ham[alan] = duz[son:bit].strip()
    tc = re.sub(r"\D", "", ham.get("tc", ""))
    takip = re.sub(r"\D", "", ham.get("takip_no", ""))
    if len(tc) != 11 or not takip:
        return None
    r: dict = {"tc": tc, "ad_soyad": ham.get("ad_soyad", "").strip() or None, "takip_no": takip,
               "sira_no": int(re.sub(r"\D", "", ham.get("sira_no", "")) or 0) or None}
    for a in ("tesis_kodu", "brans_kodu"):
        r[a] = re.sub(r"\s", "", ham.get(a, "")) or None
    r["vaka"] = ham.get("vaka") or None
    r["rapor_durumu"] = ham.get("rapor_durumu") or None
    for a in _TARIH_ALANLARI:
        r[a] = _tarih(ham.get(a, ""))
    return r


def _ocr(yol: Path) -> str | None:
    """Taranmış dosyadan metin; OCR kurulu değilse None."""
    if not shutil.which("tesseract"):
        return None
    try:
        import pytesseract
        from PIL import Image
    except ImportError:
        return None
    dil = "tur+eng" if "tur" in pytesseract.get_languages(config="") else "eng"
    if yol.suffix.lower() in RESIM:
        return pytesseract.image_to_string(Image.open(yol), lang=dil)
    try:
        import pypdfium2
    except ImportError:
        return None
    pdf = pypdfium2.PdfDocument(str(yol))
    try:
        return "\n".join(pytesseract.image_to_string(pdf[i].render(scale=3).to_pil(), lang=dil) for i in range(len(pdf)))
    finally:
        pdf.close()


def _pdf_metni(yol: Path) -> str:
    from pypdf import PdfReader
    return "\n".join((s.extract_text() or "") for s in PdfReader(str(yol)).pages)


@yontem("sgkrapor.oku")
def oku(yol: str) -> dict:
    """→ {durum: METIN | OCR | OCR_YOK | TANINMADI, raporlar: [...], mesaj}. Hata (bozuk dosya) istisna olarak döner."""
    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    metin = "" if p.suffix.lower() in RESIM else _pdf_metni(p)
    durum = "METIN"
    if len(metin.strip()) < 20:     # metin katmanı yok: taranmış dosya
        ocr = _ocr(p)
        if ocr is None:
            return {"durum": "OCR_YOK", "raporlar": [], "mesaj": "Dosyada metin katmanı yok (taranmış); OCR için tesseract kurulmalı"}
        metin, durum = ocr, "OCR"
    raporlar = [r for b in _bolumler(metin) if (r := rapor_metin_coz(b))]
    if not raporlar:
        return {"durum": "TANINMADI", "raporlar": [], "mesaj": "İş göremezlik raporu alanları (TC, rapor takip no) bulunamadı"}
    return {"durum": durum, "raporlar": raporlar, "mesaj": None}

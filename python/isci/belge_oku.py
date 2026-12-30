"""Belge Okuyucu'nun dosya okuyucusu (yapay zekâ yok, internet yok, DB'ye yazmaz).

`belgeoku.oku` dosyayı ortak bir ara biçime çevirir; alanları seçmek, denetlemek ve kaydetmek sunucunun işidir:
- Excel / LibreOffice / CSV → sayfa başına satır ve hücreler (başlık aranmaz).
- PDF → sayfa başına sözcükler ve yerleri (metin katmanından). Metni olmayan sayfa ve resim dosyası `klasor`a PNG olarak yazılır;
  yazısını sunucudaki yerel OCR okur (apps/server/src/belge-oku/ocr.ts).
Konumlar sayfanın sol üst köşesinden, punto (PDF) cinsindendir.
"""
from __future__ import annotations

import csv
import io
from pathlib import Path

from .excel import SATIR_SINIRI, hucre
from .yontemler import yontem

RESIM = {".png", ".jpg", ".jpeg", ".tif", ".tiff"}
TABLO = {".xlsx", ".xlsm", ".xlsb", ".xls", ".ods"}
METIN = {".csv", ".tsv", ".txt"}
EN_COK_SAYFA = 60           # PDF
EN_COK_OCR = 20             # OCR bir sayfada birkaç saniye sürer; sunucu işini aksatmasın
EN_COK_CALISMA_SAYFASI = 30
EN_COK_SUTUN = 300
OCR_NOKTA = 300             # nokta/inç
EN_COK_PIKSEL = 60_000_000  # küçük dosyada devasa resim (sıkıştırma bombası) açılmasın
UZUN_KENAR = 3600


def _tablo(p: Path) -> list[dict]:
    from python_calamine import CalamineError, CalamineWorkbook

    try:
        k = CalamineWorkbook.from_path(str(p))
    except CalamineError as e:
        raise ValueError("Dosya açılamadı; bozuk ya da parolalı olabilir") from e
    try:
        sayfalar, toplam = [], 0
        for ad in k.sheet_names[:EN_COK_CALISMA_SAYFASI]:
            satirlar = []
            for no, r in enumerate(k.get_sheet_by_name(ad).to_python(skip_empty_area=False), start=1):
                h = [hucre(None if v == "" else v) for v in r[:EN_COK_SUTUN]]
                while h and h[-1] is None:
                    h.pop()
                if h:
                    toplam += 1
                    if toplam > SATIR_SINIRI:
                        raise ValueError(f"Dosyada {SATIR_SINIRI} satırdan fazla veri var; dosyayı bölün")
                    satirlar.append({"no": no, "h": h})
            if satirlar:
                sayfalar.append({"ad": ad, "tur": "TABLO", "satirlar": satirlar})
        return sayfalar
    finally:
        k.close()


def _metin_dosyasi(p: Path) -> list[dict]:
    ham = p.read_bytes()
    for kod in ("utf-8-sig", "cp1254"):
        try:
            m = ham.decode(kod)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ValueError("Dosyanın yazı kodlaması tanınmadı (UTF-8 ya da Windows Türkçe olmalı)")
    dolu = [s for s in m.splitlines() if s.strip()][:20]
    # Ayraç: satırların çoğunda aynı sayıda geçen, en çok sütun veren karakter
    def puan(a: str) -> tuple[int, int]:
        n = [s.count(a) for s in dolu]
        ortak = max(set(n), key=n.count) if n else 0
        return (n.count(ortak) if ortak else 0, ortak)
    ayrac = max((";", "\t", ",", "|"), key=puan)
    satirlar = []
    for no, r in enumerate(csv.reader(io.StringIO(m, newline=""), delimiter=ayrac), start=1):
        h = [(v.strip() or None) for v in r[:EN_COK_SUTUN]]
        while h and h[-1] is None:
            h.pop()
        if h:
            if len(satirlar) >= SATIR_SINIRI:
                raise ValueError(f"Dosyada {SATIR_SINIRI} satırdan fazla veri var; dosyayı bölün")
            satirlar.append({"no": no, "h": h})
    return [{"ad": "Veri", "tur": "TABLO", "satirlar": satirlar}] if satirlar else []


def _sozcukler(sayfa) -> list[dict]:
    """Sayfadaki sözcükler; harf kutuları boşlukta ya da belirgin aralıkta bölünür."""
    yuk = sayfa.get_height()
    tp = sayfa.get_textpage()
    try:
        n = tp.count_chars()
        metin = tp.get_text_range(0, n) if n else ""
        # get_text_range bazı karakterleri (birleşen, görünmeyen) atlayabilir; sıra kayarsa harf harf okunur
        harfler = metin if len(metin) == n else [tp.get_text_range(i, 1) for i in range(n)]
        l: list[dict] = []
        s: dict | None = None
        for i in range(n):
            c = harfler[i]
            if not c or not c.strip() or c in "\ufffe\ufeff\u00ad":
                s = None
                continue
            x0, y1, x1, y0 = tp.get_charbox(i, loose=True)      # sol, alt, sağ, üst (PDF'te y yukarı artar)
            ust, alt = yuk - y0, yuk - y1
            boy = max(1.0, alt - ust)
            if s is None or x0 - s["x1"] > boy * 0.35 or x0 < s["x0"] or abs(ust - s["y0"]) > boy * 0.6:
                s = {"m": "", "x0": x0, "x1": x1, "y0": ust, "y1": alt}
                l.append(s)
            s["m"] += c
            s["x1"], s["y0"], s["y1"] = max(s["x1"], x1), min(s["y0"], ust), max(s["y1"], alt)
        return [{k: (v if k == "m" else round(v, 1)) for k, v in w.items()} for w in l]
    finally:
        tp.close()


def _okunur(kelimeler: list[dict]) -> bool:
    """Metin katmanı kullanılabilir mi: boş ya da yazı tipi çözülemeyen (□) sayfa OCR'a gider."""
    m = "".join(k["m"] for k in kelimeler)
    bozuk = sum(1 for c in m if c == "\ufffd" or "\ue000" <= c <= "\uf8ff" or ord(c) < 32)
    return len(m) >= 15 and bozuk * 5 < len(m)


def _pdf(p: Path, klasor: Path) -> list[dict]:
    import pypdfium2

    try:
        pdf = pypdfium2.PdfDocument(str(p))
    except pypdfium2.PdfiumError as e:
        raise ValueError("PDF açılamadı; bozuk ya da parolalı olabilir") from e
    try:
        if len(pdf) > EN_COK_SAYFA:
            raise ValueError(f"PDF {len(pdf)} sayfa; en çok {EN_COK_SAYFA} sayfa okunur, dosyayı bölün")
        sayfalar, ocr = [], 0
        for i in range(len(pdf)):
            s = pdf[i]
            try:
                kelimeler = _sozcukler(s) if s.get_rotation() == 0 else []
                w, h = s.get_size()
                kayit = {"ad": f"Sayfa {i + 1}", "tur": "METIN", "en": round(w, 1), "boy": round(h, 1)}
                if _okunur(kelimeler):
                    sayfalar.append({**kayit, "kelimeler": kelimeler})
                    continue
                ocr += 1
                if ocr > EN_COK_OCR:
                    raise ValueError(f"PDF'te {EN_COK_OCR} sayfadan çok taranmış sayfa var; dosyayı bölün")
                olcek = min(OCR_NOKTA / 72, UZUN_KENAR / max(w, h, 1))
                yol = klasor / f"sayfa-{i + 1}.png"
                bmp = s.render(scale=olcek, grayscale=True)
                bmp.to_pil().save(yol)
                bmp.close()
                sayfalar.append({**kayit, "resim": str(yol), "olcek": olcek})
            finally:
                s.close()
        return sayfalar
    finally:
        pdf.close()


def _resim(p: Path, klasor: Path) -> list[dict]:
    from PIL import Image, ImageOps, ImageSequence, UnidentifiedImageError

    try:
        im = Image.open(p)
    except (UnidentifiedImageError, OSError) as e:
        raise ValueError("Resim açılamadı; dosya bozuk olabilir") from e
    sayfalar = []
    with im:
        for i, kare in enumerate(ImageSequence.Iterator(im)):
            if i >= EN_COK_OCR:
                raise ValueError(f"Resimde {EN_COK_OCR} sayfadan çok var; dosyayı bölün")
            if kare.width * kare.height > EN_COK_PIKSEL:
                raise ValueError("Resim çok büyük; daha düşük çözünürlükte tarayın")
            r = ImageOps.exif_transpose(kare)
            if r.mode in ("RGBA", "LA", "P"):                    # saydam zemin siyaha dönmesin
                r = r.convert("RGBA")
                r = Image.alpha_composite(Image.new("RGBA", r.size, "white"), r)
            r = r.convert("L")
            uzun = max(r.size)
            olcek = 2.0 if uzun < 1800 else min(1.0, UZUN_KENAR / uzun)     # küçük ekran yazısı büyütülünce daha iyi okunur
            if olcek != 1.0:
                r = r.resize((max(1, round(r.width * olcek)), max(1, round(r.height * olcek))), Image.Resampling.LANCZOS)
            yol = klasor / f"sayfa-{i + 1}.png"
            r.save(yol)
            sayfalar.append({"ad": f"Sayfa {i + 1}", "tur": "METIN", "en": round(r.width / olcek, 1), "boy": round(r.height / olcek, 1), "resim": str(yol), "olcek": olcek})
    return sayfalar


@yontem("belgeoku.oku")
def oku(yol: str, klasor: str) -> dict:
    """→ {sayfalar: [{ad, tur: TABLO, satirlar} | {ad, tur: METIN, en, boy, kelimeler | resim + olcek}]}"""
    p, k = Path(yol), Path(klasor)
    if not p.is_file():
        raise FileNotFoundError("Dosya bulunamadı")
    u = p.suffix.lower()
    if u in TABLO:
        s = _tablo(p)
    elif u in METIN:
        s = _metin_dosyasi(p)
    elif u == ".pdf":
        s = _pdf(p, k)
    elif u in RESIM:
        s = _resim(p, k)
    else:
        raise ValueError(f"Bu dosya türü okunmaz: {u or 'uzantısız'}")
    if not s:
        raise ValueError("Dosya boş")
    return {"sayfalar": s}

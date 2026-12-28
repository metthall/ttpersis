"""Taşeron personel takibi: taşeron firmanın gönderdiği dosyaları okur (DB'ye yazmaz).

- `taseron.puantaj_oku`: gün gün çalışma listesi (Excel, her sayfa bir dönem; sütunlar başlık adından bulunur).
- `taseron.sgk_oku`: SGK "Sigortalı Hizmet Listesi" PDF'i (pypdf, layout modu).
- `taseron.fatura_oku`: e-Fatura PDF'i (numara, tarih, matrah, KDV, tevkifat, ödenecek).
Tutarlar kuruş (tam sayı) döner; hesabı ana süreçteki TS fonksiyonu yapar, Excel'deki tutar yalnız karşılaştırma içindir.
"""
from __future__ import annotations

import re
from datetime import date, datetime, time
from pathlib import Path

from .yontemler import yontem


def _dosya(yol: str) -> Path:
    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    return p


def _norm(s: object) -> str:
    """Başlık karşılaştırması: büyük harf, Türkçe harfler sadeleşmiş, boşluklar tek."""
    t = str(s or "").translate(str.maketrans("İıŞşĞğÜüÖöÇç", "IiSsGgUuOoCc")).upper()
    return re.sub(r"\s+", " ", t).strip()


def _kurus(v: object) -> int | None:
    if v is None or v == "":
        return None
    try:
        return int(round(float(v) * 100))
    except (TypeError, ValueError):
        return None


def _saat(v: object) -> str | None:
    if isinstance(v, datetime):
        return v.strftime("%H:%M")
    if isinstance(v, time):
        return v.strftime("%H:%M")
    if isinstance(v, (int, float)) and 0 <= float(v) < 1:  # Excel gün kesri
        dk = int(round(float(v) * 24 * 60))
        return f"{dk // 60:02d}:{dk % 60:02d}"
    if isinstance(v, str):
        m = re.fullmatch(r"\s*(\d{1,2})[:.](\d{2})(?::\d{2})?\s*", v)
        if m:
            return f"{int(m.group(1)):02d}:{m.group(2)}"
    return None


_SUTUNLAR = {
    "tarih": ("TARIH",),
    "ad": ("ISIM SOYISIM", "AD SOYAD", "ADI SOYADI", "PERSONEL"),
    "yer": ("CALISTIGI FIRMA", "CALISTIGI YER", "LOKASYON", "SUBE", "YER"),
    "giris": ("GIRIS SAATI", "GIRIS"),
    "cikis": ("CIKIS SAATI", "CIKIS"),
    "mesai": ("MESAI SAATI",),
    "toplam": ("TOPLAM TUTAR", "GENEL TOPLAM", "TUTAR"),
}


def _baslik_bul(satirlar: list[tuple]) -> tuple[int, dict[str, int]] | None:
    for i, r in enumerate(satirlar[:8]):
        hucre = {_norm(c): j for j, c in enumerate(r) if c not in (None, "")}
        if "TARIH" in hucre and any(k in hucre for k in _SUTUNLAR["ad"]):
            harita: dict[str, int] = {}
            for alan, adaylar in _SUTUNLAR.items():
                for a in adaylar:
                    if a in hucre:
                        harita[alan] = hucre[a]
                        break
            return i, harita
    return None


@yontem("taseron.puantaj_oku")
def puantaj_oku(yol: str) -> dict:
    from openpyxl import load_workbook

    wb = load_workbook(str(_dosya(yol)), data_only=True, read_only=True)
    sayfalar: list[dict] = []
    satirlar: list[dict] = []
    for ws in wb.worksheets:
        tum = [tuple(r) for r in ws.iter_rows(values_only=True)]
        b = _baslik_bul(tum)
        if not b:
            continue
        bi, h = b
        say = 0
        toplam = 0
        for r in tum[bi + 1:]:
            def al(alan: str):
                j = h.get(alan)
                return r[j] if j is not None and j < len(r) else None

            t = al("tarih")
            ad = re.sub(r"\s+", " ", str(al("ad") or "")).strip()
            if isinstance(t, datetime):
                t = t.date()
            if not isinstance(t, date) or not ad:
                continue
            mesai = al("mesai")
            tutar = _kurus(al("toplam"))
            satirlar.append({
                "sayfa": ws.title,
                "tarih": t.isoformat(),
                "ad": ad,
                "yer": re.sub(r"\s+", " ", str(al("yer") or "")).strip(),
                "giris": _saat(al("giris")),
                "cikis": _saat(al("cikis")),
                "mesaiSaat": float(mesai) if isinstance(mesai, (int, float)) and not isinstance(mesai, bool) and mesai < 24 else None,
                "excelTutarKurus": tutar,
            })
            say += 1
            toplam += tutar or 0
        sayfalar.append({"ad": ws.title, "satir": say, "excelToplamKurus": toplam})
    wb.close()
    if not sayfalar:
        raise ValueError("Puantaj sayfası bulunamadı (TARİH ve İSİM SOYİSİM başlıkları aranır)")
    return {"sayfalar": sayfalar, "satirlar": satirlar}


# ---------------------------------------------------------------- SGK hizmet listesi

_SGK_SATIR = re.compile(
    r"^\s*(?P<sno>\d+)\s+(?P<tc>\d{11})\s+(?P<orta>.+?)\s+"
    r"(?P<ucret>\d{1,3}(?:\.\d{3})*,\d\d)\s+(?P<ikramiye>\d{1,3}(?:\.\d{3})*,\d\d)\s+"
    r"(?P<gun>\d+)\s+(?P<eksik>\d+)\s+(?P<ucg>\d+)\s+(?P<ggun>\d+)\s+(?P<cgun>\d+)\s+"
    r"(?P<icn>\d+)\s+(?P<egn>\d+)\s+(?P<meslek>\S+)\s*$"
)


def _tl_kurus(s: str) -> int:
    return int(s.replace(".", "").replace(",", ""))


def sgk_metin_coz(metin: str) -> dict:
    """SGK hizmet listesi metnini (layout modu) çözer; saf fonksiyon (test edilebilir)."""
    ust: dict[str, str] = {}
    for anahtar, desen in (
        ("donem", r"Y[ıi]l\s*-\s*Ay\s*:\s*(\d{4})/(\d{1,2})"),
        ("belge", r"Belge\s+Çeşidi\s*:\s*(\d+)"),
        ("sicil", r"İşyeri\s+Sicil\s+No\s*:\s*(\S+)"),
        ("unvan", r"İşyeri\s+Ünvanı\s*:\s*(.+)"),
    ):
        m = re.search(desen, metin)
        if m:
            ust[anahtar] = m.group(0) if anahtar == "donem" else m.group(1).strip()
    mm = re.search(r"Y[ıi]l\s*-\s*Ay\s*:\s*(\d{4})/(\d{1,2})", metin)
    donem = f"{mm.group(1)}-{int(mm.group(2)):02d}" if mm else None
    satirlar = []
    for s in metin.splitlines():
        m = _SGK_SATIR.match(s)
        if not m:
            continue
        parcalar = [p for p in re.split(r"\s{2,}", m.group("orta").strip()) if p]
        if len(parcalar) < 2:  # ad ve soyad tek boşlukla bitişikse son kelime soyad
            k = parcalar[0].split()
            parcalar = [" ".join(k[:-1]), k[-1]] if len(k) > 1 else [k[0], ""]
        satirlar.append({
            "sno": int(m.group("sno")),
            "tc": m.group("tc"),
            "ad": parcalar[0],
            "soyad": parcalar[1],
            "ucretKurus": _tl_kurus(m.group("ucret")),
            "ikramiyeKurus": _tl_kurus(m.group("ikramiye")),
            "primGun": int(m.group("gun")),
            "eksikGun": int(m.group("eksik")),
            "girisGg": int(m.group("ggun")),
            "cikisGg": int(m.group("cgun")),
            "cikisNedeni": m.group("icn"),
            "eksikGunNedeni": m.group("egn"),
            "meslekKodu": m.group("meslek"),
        })
    return {
        "donem": donem,
        "belgeCesidi": ust.get("belge"),
        "isyeriSicil": ust.get("sicil"),
        "unvan": ust.get("unvan"),
        "satirlar": satirlar,
    }


@yontem("taseron.sgk_oku")
def sgk_oku(yol: str) -> dict:
    from pypdf import PdfReader

    r = PdfReader(str(_dosya(yol)))
    metin = "\n".join((s.extract_text(extraction_mode="layout") or "") for s in r.pages)
    sonuc = sgk_metin_coz(metin)
    if not sonuc["satirlar"] or not sonuc["donem"]:
        raise ValueError("SGK sigortalı hizmet listesi tanınmadı (Yıl-Ay ve sigortalı satırları bulunamadı)")
    return sonuc


# ---------------------------------------------------------------- e-Fatura




def fatura_metin_coz(metin: str) -> dict:
    def bul(desen: str, grup: int = 1):
        m = re.search(desen, metin, re.S)
        return m.group(grup) if m else None

    para = r"([\d.]+,\d\d)\s*TL"
    matrah = bul(r"Mal Hizmet Toplam Tutar[ıi]\s*" + para)
    kdv = bul(r"Hesaplanan KDV GER[ÇC]EK\s*\(%[\d.,]+\)\s*" + para)
    tev = re.search(r"Hesaplanan KDV Tevkifat\s*\(%(\d+)\)\s*" + para, metin)
    odenecek = bul(r"Ödenecek Tutar\s*" + para)
    kdv_orani = bul(r"Hesaplanan KDV GER[ÇC]EK\s*\(%([\d.,]+)\)")
    sonuc = {
        "faturaNo": bul(r"Fatura Numaras[ıi]\s*([A-Z0-9]+)"),
        "tarih": None,
        "alici": (bul(r"Sayın\s*(.+?)\n") or "").strip() or None,
        "matrahKurus": _tl_kurus(matrah) if matrah else None,
        "kdvOrani": float(kdv_orani.replace(",", ".")) if kdv_orani else None,
        "kdvKurus": _tl_kurus(kdv) if kdv else None,
        "tevkifatYuzde": int(tev.group(1)) if tev else None,
        "tevkifatKurus": _tl_kurus(tev.group(2)) if tev else None,
        "odenecekKurus": _tl_kurus(odenecek) if odenecek else None,
    }
    mt = re.search(r"Fatura Tarihi\s*(\d{2})\.(\d{2})\.(\d{4})", metin)
    if mt:
        sonuc["tarih"] = f"{mt.group(3)}-{mt.group(2)}-{mt.group(1)}"
    return sonuc


@yontem("taseron.fatura_oku")
def fatura_oku(yol: str) -> dict:
    from pypdf import PdfReader

    r = PdfReader(str(_dosya(yol)))
    metin = "\n".join((s.extract_text() or "") for s in r.pages)
    sonuc = fatura_metin_coz(metin)
    if sonuc["matrahKurus"] is None or sonuc["faturaNo"] is None:
        raise ValueError("e-Fatura tanınmadı (fatura numarası ve Mal Hizmet Toplam Tutarı bulunamadı)")
    return sonuc

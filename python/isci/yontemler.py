"""İşçi yöntemleri. Yeni modül: bir fonksiyon yazıp `@yontem("modul.ad")` ile kaydetmek yeterli."""
from __future__ import annotations

import platform
import sys
from pathlib import Path
from typing import Any, Callable

YONTEMLER: dict[str, Callable[..., Any]] = {}
SURUM = "0.1.0"


def yontem(ad: str):
    def kaydet(fn):
        YONTEMLER[ad] = fn
        return fn
    return kaydet


@yontem("ping")
def ping() -> dict:
    return {"surum": SURUM, "python": platform.python_version(), "yontemler": sorted(YONTEMLER)}


@yontem("excel.ozet")
def excel_ozet(yol: str, ornek_satir: int = 0) -> dict:
    """Excel dosyasının sayfa, sütun ve satır sayısı özeti (içe aktarma sihirbazının ilk adımı)."""
    from openpyxl import load_workbook

    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    wb = load_workbook(p, read_only=True, data_only=True)
    try:
        sayfalar = []
        for ws in wb.worksheets:
            satirlar = ws.iter_rows(values_only=True)
            baslik = next(satirlar, ())
            ornek, adet = [], 0
            for r in satirlar:
                adet += 1
                if len(ornek) < ornek_satir:
                    ornek.append([_jsonla(v) for v in r])
            sayfalar.append({
                "ad": ws.title,
                "sutunlar": [str(v) if v is not None else "" for v in baslik],
                "satir_sayisi": adet,
                "ornek": ornek,
            })
        return {"dosya": p.name, "sayfalar": sayfalar}
    finally:
        wb.close()


def _jsonla(v):
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    return str(v)


@yontem("excel.oku")
def excel_oku(yol: str, sayfa: str | None = None, baslik_satiri: int = 1) -> dict:
    """Eşleştirmeli içe aktarma için sayfanın başlıkları ve satırları (yazmaz)."""
    from .excel import oku

    return oku(yol, sayfa, baslik_satiri)


@yontem("excel.cevir")
def excel_cevir(yol: str) -> dict:
    """Eski Excel / LibreOffice dosyasını .xlsx'e çevirir (base64 döner, dosyaya yazmaz)."""
    from .excel import cevir

    return cevir(yol)


@yontem("ag.suruculer")
def ag_suruculer() -> list[dict]:
    """Oturum açmış kullanıcıların kalıcı ağ sürücüleri."""
    from .ag import suruculer

    return suruculer()


@yontem("ag.baglan")
def ag_baglan(yol: str, kullanici: str, parola: str) -> dict:
    """Paylaşılan ağ klasörüne Windows kullanıcısıyla oturum açar."""
    from .ag import baglan

    return baglan(yol, kullanici, parola)


@yontem("pdks.dosyaOku")
def pdks_dosya_oku(
    yol: str,
    sayfa: str | None = None,
    baslik_satiri: int | None = None,
    bicim: str | None = None,
) -> dict:
    """PDKS / puantaj Excel'ini sütun eşleştirme için okur (yazmaz)."""
    from .pdks import dosya_oku

    return dosya_oku(yol, sayfa, baslik_satiri, bicim)


@yontem("pdks.oku")
def pdks_oku(
    yol: str,
    sayfa: str | None = None,
    bicim: str | None = None,
    baslik_satiri: int | None = None,
    eslesme: dict | None = None,
) -> dict:
    """PDKS / puantaj Excel'i: tanınan sayfalar ve seçilen sayfanın kişi-gün kayıtları (yazmaz)."""
    from .pdks import oku

    return oku(yol, sayfa, bicim, baslik_satiri, eslesme)


@yontem("prim.oku")
def prim_oku(yol: str, yalniz: list[str] | None = None) -> dict:
    """Aylık prim dosyası, E-Ticaret prim dosyası ya da belge ortalaması dosyası (yazmaz; satış dökümü kişi-mağaza toplamına indirilir)."""
    from .prim import oku

    return oku(yol, yalniz)


@yontem("_test.hata")
def _test_hata(mesaj: str = "deneme") -> None:
    raise ValueError(mesaj)


def log(*a) -> None:
    print(*a, file=sys.stderr, flush=True)


@yontem("zirve.dosyaOku")
def zirve_dosya_oku(yol: str, sayfa: str | None = None, baslik_satiri: int = 1) -> dict:
    """Zirve sütun eşleştirme için Excel sayfasının başlıkları, örnek değerleri ve satır sayısı (yazmaz)."""
    from bordro.zirve_aktarim import ham_excel_oku

    h = ham_excel_oku(yol, sayfa, baslik_satiri)
    return {
        "dosya": h["dosya"],
        "sayfalar": h["sayfalar"],
        "sayfa": h["sayfa"],
        "baslikSatiri": h["baslikSatiri"],
        "basliklar": h["basliklar"],
        "ornekler": h["ornekler"],
        "satirSayisi": h["satirSayisi"],
    }


@yontem("zirve.onizle")
def zirve_onizle(
    yol: str,
    baslangic: str | None = None,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    eslesme: dict | None = None,
) -> dict:
    """Zirve bordro Excel'inden personel + devir önizlemesi (yazmaz)."""
    from bordro.zirve_aktarim import eslesmeden_satirlar, excel_satirlari, ham_excel_oku, onizle

    if eslesme is not None or sayfa is not None or baslik_satiri != 1:
        ham = ham_excel_oku(yol, sayfa, baslik_satiri)
        satirlar, ek_uyarilar = eslesmeden_satirlar(ham, eslesme or {}, mod="aktarim")
        sonuc = onizle(satirlar, baslangic, eslesen_alanlar=sorted((eslesme or {}).keys()), ek_uyarilar=ek_uyarilar)
    else:
        sonuc = onizle(excel_satirlari(yol), baslangic)
    sonuc["dosya"] = Path(yol).name
    return sonuc


@yontem("zirve.karsilastirma")
def zirve_karsilastirma(
    yol: str,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    eslesme: dict | None = None,
) -> dict:
    """Zirve bordro Excel'inden kişi-ay puantajı ve sonuç alanları (Faz 10 fark raporu; yazmaz)."""
    from bordro.zirve_aktarim import eslesmeden_satirlar, excel_satirlari, ham_excel_oku, karsilastirma_verisi

    if eslesme is not None or sayfa is not None or baslik_satiri != 1:
        ham = ham_excel_oku(yol, sayfa, baslik_satiri)
        satirlar, ek_uyarilar = eslesmeden_satirlar(ham, eslesme or {}, mod="karsilastirma")
        sonuc = karsilastirma_verisi(satirlar, ek_uyarilar=ek_uyarilar)
    else:
        sonuc = karsilastirma_verisi(excel_satirlari(yol))
    sonuc["dosya"] = Path(yol).name
    return sonuc


# ---- Veri Kaynakları bağlayıcıları (parametreler ilgili modülün işlevindedir; hepsi salt okunur) ----
@yontem("harici_sql.sorgula")
def harici_sql_sorgula(**p) -> dict:
    from .harici_sql import harici_sql_sorgula as f

    return f(**p)


@yontem("harici_sql.tablolar")
def harici_sql_tablolar(**p) -> list[dict]:
    from .harici_sql import harici_sql_tablolar as f

    return f(**p)


@yontem("harici_sql.odbc_bilgi")
def harici_sql_odbc_bilgi() -> dict:
    from .harici_sql import odbc_bilgi

    return odbc_bilgi()


@yontem("eposta.ek_oku")
def eposta_ek_oku(**p) -> dict:
    from .eposta_imap import eposta_ek_oku as f

    return f(**p)


@yontem("synology.oku")
def synology_oku(**p) -> dict:
    from .synology import synology_oku as f

    return f(**p)


@yontem("synology.klasorler")
def synology_klasorler(**p) -> list[dict]:
    from .synology import synology_klasorler as f

    return f(**p)


@yontem("synology.indir")
def synology_indir(**p) -> dict:
    from .synology import synology_indir as f

    return f(**p)

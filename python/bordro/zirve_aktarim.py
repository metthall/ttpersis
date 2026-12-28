"""Zirve bordro Excel dışa aktarımından personel kartı + devreden matrah önizlemesi (Faz 4)
ve esnek sütun eşleştirmeli Zirve okuma.

Veritabanına yazmaz: her TC için en son satırdan kart alanlarını, başlangıç ayı için kümülatif
GV matrahı / A.Ü. matrahı devrini çıkarır; eşleştirme ve kayıt Electron ana süreçte yapılır.

Devir kuralı (TZ2026, Eylül→Ekim 687/690 ve 688/690 doğrulandı):
  sonraki ay Devir V.Matrahı = bu ay Devir V.Matrahı + Gelir Ver.Matrahı
  sonraki ay A.Ü. Devir      = bu ay A.Ü. Devir + o yılın asgari ücret GV matrahı (istisna uygulanıyorsa)
Ocak başlangıcında devir 0.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from collections import OrderedDict
from decimal import Decimal
from pathlib import Path
from typing import Any, Iterable, Mapping

from .parametreler import parametre
from .yuvarlama import D, SIFIR
from .zirve_excel import EXCEL_ODEME_SUTUNU, engelli_derecesi, isveren_istisna_orani, kanun_no as _kanun_no, sayi

GEREKLI_SUTUNLAR = (
    "Dönem", "Adı Soyadı", "Tc Kimlik No", "İşe Giriş Tar.", "Personel Grubu", "Ücret", "Ücret Ş.",
    "Tahak.Şekli", "Devir V.Matrahı", "A.Ü. Devir V.Matrahı", "Gelir Ver.Matrahı", "Şube Kodu",
)
KANUN = {5510: "05510", 0: "00000", 14857: "14857", 6111: "06111", 4447: "04447", 5746: "05746"}
CINSIYET = {"ERKEK": "E", "BAY": "E", "E": "E", "KADIN": "K", "KADIN ": "K", "BAYAN": "K", "K": "K"}
MEDENI = {"E": True, "EVLİ": True, "EVLI": True, "B": False, "BEKAR": False, "BEKÂR": False, "H": False}
BES_UYGULA = "Personele Otomatik Bes Uygulansın Mı? (e/h):"
BES_ORANI = "Bes Kesinti Oranı (%) :"

AY_ADLARI = {
    "OCAK": 1, "ŞUBAT": 2, "SUBAT": 2, "MART": 3, "NİSAN": 4, "NISAN": 4,
    "MAYIS": 5, "HAZİRAN": 6, "HAZIRAN": 6, "TEMMUZ": 7, "AĞUSTOS": 8, "AGUSTOS": 8,
    "EYLÜL": 9, "EYLUL": 9, "EKİM": 10, "EKIM": 10, "KASIM": 11, "ARALIK": 12,
}

# --- Faz 10: Zirve ↔ program karşılaştırması sabitleri ---
KARSILASTIRMA_ALANLARI: dict[str, str] = {
    "aylikBrut": "Aylık Brüt Ücret",
    "brutToplam": "Brüt Toplam",
    "sgkMatrahi": "Sigorta Matrahı",
    "isciSgk": "Sigorta Kesintisi",
    "isciIssizlik": "İşs.Sig.Kes.(işçi)",
    "gvMatrahi": "Gelir Ver.Matrahı",
    "gelirVergisi": "Gelir Vergisi",
    "asgariIstisna": "A.Ü. Ver. İstis.",
    "damga": "Damga Vrg.",
    "sairKesinti": "Sair Kesintiler",
    "netOdenecek": "Net Ücret",
    "isverenSgk": "İşv.Sgk Hissesi",
    "isverenIssizlik": "İşs.Sig.Kes.(işv.)",
    "isverenIstisna": "İşv.Sgk İstis.",
}
KESINTI_SUTUNU: dict[str, str] = {
    "AVANS KESİNTİSİ": "Avans Kesintisi",
    "HACİZ KESİNTİSİ": "Haciz Kesintisi",
    "NAFAKA KESİNTİSİ": "Nafaka Kesintis",
    "BES KESİNTİSİ": "Bes Kesintisi",
}

ALAN_TO_SUTUN: dict[str, str] = {
    # Temel & Kart
    "donem": "Dönem",
    "tc_kimlik_no": "Tc Kimlik No",
    "ad_soyad": "Adı Soyadı",
    "ad": "__AD__",
    "soyad": "__SOYAD__",
    "ise_giris": "İşe Giriş Tar.",
    "sube_kod": "Şube Kodu",
    "ucret": "Ücret",
    "ucret_sekli": "Ücret Ş.",
    "tahakkuk_sekli": "Tahak.Şekli",
    "grup": "Personel Grubu",
    # Devir & Matrah
    "devir_matrah": "Devir V.Matrahı",
    "gv_matrahi": "Gelir Ver.Matrahı",
    "au_devir_matrah": "A.Ü. Devir V.Matrahı",
    "au_istisna": "A.Ü. Ver. İstis.",
    "ise_giris_devir": "İşe Giriş Dev.Matrahı",
    "ise_giris_au_devir": "İşe Giriş Asg.Ücr.D.M.",
    # Lokasyon, Organizasyon ve Çıkış
    "lokasyon": "__LOKASYON__",
    "departman": "Departman (grup)",
    "gorev": "Görevi",
    "isten_cikis": "İşten Çık.Tar.",
    "cikis_nedeni": "İşten Çıkış Nedeni",
    "kidem_baslangic": "Kıdem Baş.Tarihi",
    "sicil_no": "Müşteri No Personel",
    "meslek_kodu": "Sigortalı Mes. Kodu",
    # SGK, Teşvik, BES ve Puantaj
    "kanun_no": "Kanun No",
    "ucret_tipi": "Personelin Ücreti",
    "sgk_matrahi": "Sigorta Matrahı",
    "isveren_istisna": "İşv.Sgk İstis.",
    "vergi_indirimi": "Vergi İnd.",
    "bes_uygula": BES_UYGULA,
    "bes_orani": BES_ORANI,
    "prim_gunu": "Prim Günü",
    "net_ucret": "Net Ücret",
    "sair_kesintiler": "Sair Kesintiler",
    "fm1_saat": "1.Fzl.M.(s)",
    "fm2_saat": "2.Fzl.M.(s)",
    "fm1_tutar": "F.Mesai1 Tutar",
    "fm2_tutar": "F.Mesai2 Tutar",
    # Kimlik, İletişim, Banka
    "cinsiyet": "Cinsiyeti",
    "dogum_tarihi": "Doğum Tarihi",
    "dogum_yeri": "Doğum Yeri",
    "evli": "Medeni Durumu",
    "ogrenim": "Öğrenim Durumu",
    "telefon": "Cep Telefonu",
    "eposta": "E - Posta",
    "adres": "Adres",
    "banka_adi": "__BANKA_ADI__",
    "iban": "__IBAN__",
    # Karşılaştırma sonuç alanları
    **KARSILASTIRMA_ALANLARI,
    # Karşılaştırma kesintileri
    "kesinti_avans": KESINTI_SUTUNU["AVANS KESİNTİSİ"],
    "kesinti_haciz": KESINTI_SUTUNU["HACİZ KESİNTİSİ"],
    "kesinti_nafaka": KESINTI_SUTUNU["NAFAKA KESİNTİSİ"],
    "kesinti_bes": KESINTI_SUTUNU["BES KESİNTİSİ"],
    # Karşılaştırma ödemeleri
    **{f"odeme_{ad}": sutun for ad, sutun in EXCEL_ODEME_SUTUNU.items()},
}

# Bellek içi ham Excel LRU önbelleği (kişisel veri diske yazılmaz; en fazla 3 çalışma sayfası).
_HAM_ONBELLEK: OrderedDict[tuple[str, str | None, int], dict[str, Any]] = OrderedDict()


def _harf(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, k = divmod(i - 1, 26)
        s = chr(65 + k) + s
    return s


def _ornek_metin(v) -> str | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, dt.datetime):
        return v.strftime("%d.%m.%Y") if v.time() == dt.time(0, 0) else v.strftime("%d.%m.%Y %H:%M")
    if isinstance(v, dt.date):
        return v.strftime("%d.%m.%Y")
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    s = str(v).strip()
    return s or None


def ham_excel_oku(yol: str | Path, sayfa: str | None = None, baslik_satiri: int = 1) -> dict[str, Any]:
    """Excel sayfasının başlıklarını, ham satırlarını ve sütun başına ilk 3 örneğini bellekten okur (yazmaz)."""
    from openpyxl import load_workbook

    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    if p.suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Yalnız .xlsx / .xlsm dosyaları okunur (eski .xls dosyasını Excel'de 'farklı kaydet' ile çevirin)")
    if baslik_satiri < 1:
        raise ValueError("Başlık satırı 1 veya daha büyük olmalı")

    mtime = p.stat().st_mtime_ns
    anahtar = (str(p.resolve()), sayfa, baslik_satiri)
    if anahtar in _HAM_ONBELLEK and _HAM_ONBELLEK[anahtar].get("_mtime") == mtime:
        _HAM_ONBELLEK.move_to_end(anahtar)
        return _HAM_ONBELLEK[anahtar]

    wb = load_workbook(p, read_only=True, data_only=True)
    try:
        sayfalar = [ws.title for ws in wb.worksheets]
        if not sayfalar:
            raise ValueError("Excel dosyasında sayfa yok")
        ad = sayfa if sayfa in sayfalar else sayfalar[0]
        ws = wb[ad]
        ws.reset_dimensions()
        satirlar_it = ws.iter_rows(min_row=baslik_satiri, values_only=True)
        ham_baslik = list(next(satirlar_it, ()))
        satirlar: list[tuple] = []
        genislik = len(ham_baslik)
        for r in satirlar_it:
            if not r or all(v is None or (isinstance(v, str) and not v.strip()) for v in r):
                continue
            satirlar.append(tuple(r))
            genislik = max(genislik, len(r))
        while ham_baslik and ham_baslik[-1] is None and len(ham_baslik) > max((len(r) for r in satirlar), default=0):
            ham_baslik.pop()
            genislik = max(len(ham_baslik), max((len(r) for r in satirlar), default=0))

        basliklar = [
            " ".join(str(ham_baslik[i]).split()) if i < len(ham_baslik) and ham_baslik[i] is not None and str(ham_baslik[i]).strip()
            else f"Sütun {_harf(i)}"
            for i in range(genislik)
        ]

        ornekler: list[list[str]] = [[] for _ in range(genislik)]
        for r in satirlar:
            if all(len(o) >= 3 for o in ornekler):
                break
            for i in range(min(genislik, len(r))):
                if len(ornekler[i]) < 3:
                    m = _ornek_metin(r[i])
                    if m is not None and m not in ornekler[i]:
                        ornekler[i].append(m)

        sonuc = {
            "_mtime": mtime,
            "dosya": p.name,
            "sayfalar": sayfalar,
            "sayfa": ad,
            "baslikSatiri": baslik_satiri,
            "basliklar": basliklar,
            "ornekler": ornekler,
            "satirSayisi": len(satirlar),
            "satirlar": satirlar,
        }
        _HAM_ONBELLEK[anahtar] = sonuc
        _HAM_ONBELLEK[(str(p.resolve()), ad, baslik_satiri)] = sonuc
        while len(_HAM_ONBELLEK) > 6:
            _HAM_ONBELLEK.popitem(last=False)
        return sonuc
    finally:
        wb.close()


def _baslik_anahtar(s: str) -> str:
    return " ".join(s.strip().replace("İ", "i").replace("I", "ı").lower().split())


def eslesmeden_satirlar(ham: Mapping[str, Any], eslesme: Mapping[str, Mapping[str, Any]], mod: str = "aktarim") -> tuple[list[dict], list[str]]:
    """Ham Excel satırlarını kullanıcının sütun eşleştirmesine göre kanonik Zirve satır sözlüklerine dönüştürür."""
    basliklar: list[str] = ham["basliklar"]
    ham_satirlar: list[tuple] = ham["satirlar"]
    baslik_indeks: dict[str, int] = {}
    baslik_indeks_kucuk: dict[str, int] = {}
    for idx, b in enumerate(basliklar):
        baslik_indeks.setdefault(b, idx)
        baslik_indeks_kucuk.setdefault(_baslik_anahtar(b), idx)

    aktif_sutunlar: list[tuple[str, int]] = []
    sabitler: list[tuple[str, Any]] = []
    brut_sutunlar: list[tuple[str, int]] = []

    def _brut_bul(ham_ad: str, kanonik_ad: str) -> int | None:
        for aday in (ham_ad + "_brut", kanonik_ad + "_brut"):
            i = baslik_indeks.get(aday)
            if i is None:
                i = baslik_indeks_kucuk.get(_baslik_anahtar(aday))
            if i is not None:
                return i
        return None

    for alan, secim in eslesme.items():
        kanonik = ALAN_TO_SUTUN.get(alan)
        if not kanonik or not isinstance(secim, Mapping):
            continue
        if "sutun" in secim and isinstance(secim["sutun"], int):
            idx = secim["sutun"]
            if 0 <= idx < len(basliklar):
                aktif_sutunlar.append((kanonik, idx))
                if mod == "karsilastirma" and alan.startswith("odeme_"):
                    b_idx = _brut_bul(basliklar[idx], kanonik)
                    if b_idx is not None:
                        brut_sutunlar.append((kanonik + "_brut", b_idx))
        elif "sabit" in secim:
            sabitler.append((kanonik, secim["sabit"]))

    # Hem aktarim (ay_ucreti / onceki_donemler hesabı) hem karsilastirma için ek ödeme sütunlarını taşı
    secili_kanonik = {k for k, _ in aktif_sutunlar} | {k for k, _ in sabitler}
    for sutun in EXCEL_ODEME_SUTUNU.values():
        if sutun in secili_kanonik:
            continue
        idx = baslik_indeks.get(sutun)
        if idx is None:
            idx = baslik_indeks_kucuk.get(_baslik_anahtar(sutun))
        if idx is not None:
            aktif_sutunlar.append((sutun, idx))
            b_idx = _brut_bul(basliklar[idx], sutun)
            if b_idx is not None:
                brut_sutunlar.append((sutun + "_brut", b_idx))

    sonuc: list[dict] = []
    atlanan_ozet = 0
    for r in ham_satirlar:
        d: dict[str, Any] = {}
        for kanonik, idx in aktif_sutunlar:
            d[kanonik] = r[idx] if idx < len(r) else None
        for kanonik, idx in brut_sutunlar:
            d[kanonik] = r[idx] if idx < len(r) else None
        for kanonik, val in sabitler:
            d[kanonik] = val

        tc = _tc(d.get("Tc Kimlik No"))
        donem = _donem_guvenli(d.get("Dönem"))
        # Alt toplam / boş alt özet satırları (hem TC boş hem Dönem yok)
        if not tc and not donem:
            atlanan_ozet += 1
            continue
        sonuc.append(d)

    uyarilar: list[str] = []
    if atlanan_ozet:
        uyarilar.append(f"{atlanan_ozet} boş veya toplam/özet satırı atlandı.")
    return sonuc, uyarilar


def excel_satirlari(yol: str | Path) -> list[dict]:
    """openpyxl ile salt okunur okuma (pandas/önbellek dosyası yok)."""
    from openpyxl import load_workbook

    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    wb = load_workbook(p, read_only=True, data_only=True)
    try:
        ws = wb.worksheets[0]
        satirlar = ws.iter_rows(values_only=True)
        baslik = [str(v).strip() if v is not None else "" for v in next(satirlar, ())]
        eksik = [s for s in GEREKLI_SUTUNLAR if s not in baslik]
        if eksik:
            raise ValueError("Zirve bordro Excel'i değil; eksik sütunlar: " + ", ".join(eksik))
        return [dict(zip(baslik, r)) for r in satirlar if r and r[0] is not None]
    finally:
        wb.close()


def _tarih(v) -> str | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    s = str(v).strip()
    if not s or s == "NaT":
        return None
    for b in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return dt.datetime.strptime(s[:10], b).date().isoformat()
        except ValueError:
            pass
    return None


def _donem_guvenli(v) -> str | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, (dt.datetime, dt.date)):
        return f"{v.year:04d}-{v.month:02d}"
    s = str(v).strip()
    if not s or s == "NaT":
        return None
    t = _tarih(s)
    if t:
        return t[:7]
    m = re.match(r"^(\d{4})[-/.](\d{1,2})$", s)
    if m and 1 <= int(m.group(2)) <= 12:
        return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}"
    m = re.match(r"^(\d{1,2})[-/.](\d{4})$", s)
    if m and 1 <= int(m.group(1)) <= 12:
        return f"{int(m.group(2)):04d}-{int(m.group(1)):02d}"
    ust = s.upper()
    yil_es = re.search(r"\b(19\d{2}|20\d{2})\b", ust)
    if yil_es:
        for ay_ad, ay_no in AY_ADLARI.items():
            if ay_ad in ust:
                return f"{int(yil_es.group(1)):04d}-{ay_no:02d}"
    return None


def _donem(v) -> str:
    d = _donem_guvenli(v)
    if not d:
        raise ValueError(f"Dönem okunamadı: {v!r}")
    return d


def _metin(v) -> str | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).strip()
    return s or None


def _tc(v) -> str | None:
    s = _metin(v)
    if not s:
        return None
    if s.endswith(".0") and s[:-2].isdigit():
        s = s[:-2]
    temiz = re.sub(r"[\s-]+", "", s)
    if temiz.isdigit():
        return temiz.zfill(11)
    return s


def _iban(v) -> str | None:
    s = _metin(v)
    return re.sub(r"\s+", "", s).upper() if s else None


def _kurus(v: Decimal) -> int:
    return int(D(v) * 100)


def _sonraki(donem: str) -> str:
    y, a = map(int, donem.split("-"))
    return f"{y + 1}-01" if a == 12 else f"{y}-{a + 1:02d}"


def _ad_soyad(tam: str) -> tuple[str, str]:
    parcalar = tam.split()
    if len(parcalar) < 2:
        return tam, ""
    return " ".join(parcalar[:-1]), parcalar[-1]


def devir_hesapla(satirlar: Iterable[Mapping], baslangic: str) -> tuple[Decimal, Decimal, str | None]:
    """Başlangıç ayına devreden (GV matrahı, A.Ü. matrahı, kaynak dönem). Aynı yılın son satırından; yoksa başlangıç ayının açılış devri."""
    yil, ay = map(int, baslangic.split("-"))
    if ay == 1:
        return SIFIR, SIFIR, None
    liste = list(satirlar)
    adaylar = [s for s in liste if _donem(s["Dönem"]) < baslangic and _donem(s["Dönem"]).startswith(f"{yil}-")]
    if adaylar:
        son = max(adaylar, key=lambda s: _donem(s["Dönem"]))
        d = _donem(son["Dönem"])
        devir = sayi(son.get("Devir V.Matrahı")) + sayi(son.get("Gelir Ver.Matrahı"))
        au = sayi(son.get("A.Ü. Devir V.Matrahı"))
        if sayi(son.get("A.Ü. Ver. İstis.")) > 0 or au > 0:
            au += parametre(yil, int(d[5:])).asgari_gv_matrahi
        return devir, au, d
    bas_satirlari = [s for s in liste if _donem(s["Dönem"]) == baslangic]
    if not bas_satirlari:
        return SIFIR, SIFIR, None
    ilk = min(bas_satirlari, key=lambda s: (_tarih(s.get("İşe Giriş Tar.")) or "", 0 if _tarih(s.get("İşten Çık.Tar.")) else 1))
    devir = sayi(ilk.get("Devir V.Matrahı"))
    au = sayi(ilk.get("A.Ü. Devir V.Matrahı"))
    if devir == SIFIR and au == SIFIR:
        return SIFIR, SIFIR, None
    return devir, au, baslangic


def meslek_kodu(deger) -> str | None:
    """SGK meslek kodu 'NNNN.NN'. Excel ay kısmı 01–12 olanları tarihe çevirir (5223.03 -> 5223-03-01): geri çözülür."""
    if deger is None:
        return None
    if isinstance(deger, (dt.datetime, dt.date)):
        return f"{deger.year:04d}.{deger.month:02d}"
    if isinstance(deger, (int, float)):
        if math.isnan(deger):
            return None
        return f"{deger:.2f}"
    m = str(deger).strip().replace(",", ".")
    return m or None


def _bes_orani_coz(deger) -> Decimal | None:
    if deger is None or (isinstance(deger, float) and math.isnan(deger)):
        return None
    if isinstance(deger, (int, float, Decimal)):
        d = D(deger)
        return None if d == 0 else d
    s = str(deger).strip().replace("%", "").strip()
    if not s:
        return None
    d = sayi(s)
    return None if d == 0 else d


def _donem_karti(satirlar: list[Mapping]) -> dict:
    """Bir çalışma döneminin son satırından dönemin şube/grup/ücret ve işe giriş devirleri (aynı ay çift bordro için)."""
    son = max(satirlar, key=lambda x: _donem(x["Dönem"]))
    au = ay_ucreti(son)
    return {
        "sube_kod": _metin(son.get("Şube Kodu")) or "0",
        "grup": (_metin(son.get("Personel Grubu")) or "NORMAL").upper(),
        "ucret_kurus": au["kurus"] if au else _kurus(sayi(son.get("Ücret"))),
        "ucret_sekli": au["sekil"] if au else (_metin(son.get("Ücret Ş.")) or "AYLIK").upper().replace("GUNLUK", "GÜNLÜK"),
        "ise_giris_devir_kurus": _kurus(sayi(son.get("İşe Giriş Dev.Matrahı"))),
        "ise_giris_au_devir_kurus": _kurus(sayi(son.get("İşe Giriş Asg.Ücr.D.M."))),
    }


def onceki_donemler(liste: list[Mapping]) -> tuple[list[dict], list[str]]:
    """Dönem sırasıyla bir kişinin satırlarından, son girişten önceki (bitmiş) çalışma dönemleri.
    Dönem = aynı "İşe Giriş Tar."; çıkış o dönemin satırlarındaki "İşten Çık.Tar." (yoksa son ayın sonu, uyarıyla).
    Her döneme son satırından şube/grup/ücret ve işe giriş devirleri eklenir (dönem aynı ayda yeni girişle bitebilir)."""
    gruplar: dict[str, list[Mapping]] = {}
    for s in liste:
        g = _tarih(s.get("İşe Giriş Tar."))
        if g:
            gruplar.setdefault(g, []).append(s)
    if len(gruplar) < 2:
        return [], []
    son_giris = _tarih(liste[-1].get("İşe Giriş Tar."))
    donemler, uyarilar = [], []
    for giris in sorted(gruplar):
        if son_giris and giris >= son_giris:
            continue
        satirlar = gruplar[giris]
        cikislar = [(_tarih(x.get("İşten Çık.Tar.")), x) for x in satirlar if _tarih(x.get("İşten Çık.Tar."))]
        if cikislar:
            cikis, x = max(cikislar, key=lambda c: c[0])
            neden = _metin(x.get("İşten Çıkış Nedeni"))
        else:
            d = max(_donem(x["Dönem"]) for x in satirlar)
            y, a = map(int, d.split("-"))
            cikis = (dt.date(y + (a == 12), a % 12 + 1, 1) - dt.timedelta(days=1)).isoformat()
            neden = None
            uyarilar.append(f"{giris} girişli önceki dönemin çıkış tarihi yok; {cikis} varsayıldı.")
        if son_giris and cikis >= son_giris:
            uyarilar.append(f"{giris} girişli önceki dönem son girişle çakışıyor; alınmadı.")
            continue
        donemler.append({"ise_giris": giris, "isten_cikis": cikis, "cikis_nedeni": neden, **_donem_karti(satirlar)})
    return donemler, uyarilar


def onizle(
    satirlar: list[Mapping],
    baslangic: str | None = None,
    eslesen_alanlar: list[str] | None = None,
    ek_uyarilar: list[str] | None = None,
) -> dict[str, Any]:
    if not satirlar:
        raise ValueError("Excel'de satır yok")

    uyarilar: list[str] = list(ek_uyarilar or [])
    gecerli_satirlar: list[Mapping] = []
    hatali_donem = 0
    for s in satirlar:
        if not _donem_guvenli(s.get("Dönem")):
            hatali_donem += 1
            continue
        gecerli_satirlar.append(s)

    if not gecerli_satirlar:
        raise ValueError("Geçerli 'Dönem' değeri içeren satır bulunamadı; Dönem sütunu eşleştirmesini kontrol edin.")
    if hatali_donem:
        uyarilar.append(f"{hatali_donem} satırda 'Dönem' değeri okunamadı; atlandı.")

    if eslesen_alanlar is not None:
        eslesen_set = set(eslesen_alanlar)
        if not ({"devir_matrah", "gv_matrahi"} & eslesen_set):
            uyarilar.append("Devir GV / Gelir Vergisi matrahı sütunları eşleştirilmedi: devreden matrahlar 0 hesaplandı.")

    donemler = sorted({_donem(s["Dönem"]) for s in gecerli_satirlar})
    son_donem = donemler[-1]
    baslangic = baslangic or _sonraki(son_donem)

    kisiler: dict[str, list[Mapping]] = {}
    tcsiz = 0
    for s in gecerli_satirlar:
        tc = _tc(s.get("Tc Kimlik No"))
        if not tc:
            tcsiz += 1
            continue
        kisiler.setdefault(tc, []).append(s)
    if tcsiz:
        uyarilar.append(f"{tcsiz} satırda TC kimlik no yok; atlandı.")

    subeler: dict[str, dict] = {}
    personeller = []
    # Aynı ay eşzamanlı iki işyerini, ardışık çıkış ve yeniden girişten ayır.
    def sube(s: Mapping) -> str:
        return _metin(s.get("Şube Kodu")) or "0"

    def cakisir(a: Mapping, b: Mapping) -> bool:
        if sube(a) == sube(b) or _donem(a["Dönem"]) != _donem(b["Dönem"]):
            return False
        bas = max(_tarih(s.get("İşe Giriş Tar.")) or "" for s in (a, b))
        son = min(_tarih(s.get("İşten Çık.Tar.")) or "9999-12-31" for s in (a, b))
        return bas <= son

    istihdamlar = []
    for tc, kayitlar in kisiler.items():
        if any(cakisir(a, b) for i, a in enumerate(kayitlar) for b in kayitlar[:i]):
            for kod in sorted({sube(s) for s in kayitlar}):
                istihdamlar.append((tc, [s for s in kayitlar if sube(s) == kod], True))
        else:
            istihdamlar.append((tc, kayitlar, False))
    for tc, liste, coklu in istihdamlar:
        # Aynı ay içinde çıkıp yeniden giriş varsa aktif / en yeni girişli satır sonda kalsın
        liste.sort(key=lambda s: (_donem(s["Dönem"]), _tarih(s.get("İşe Giriş Tar.")) or "", 0 if _tarih(s.get("İşten Çık.Tar.")) else 1))
        son = liste[-1]
        ayri_ad = _metin(son.get("__AD__"))
        ayri_soyad = _metin(son.get("__SOYAD__"))
        if ayri_ad or ayri_soyad:
            ad, soyad = ayri_ad or "", ayri_soyad or ""
        else:
            ad, soyad = _ad_soyad(_metin(son.get("Adı Soyadı")) or "")
        sube_kod = _metin(son.get("Şube Kodu")) or "0"
        sb = subeler.setdefault(sube_kod, {"kod": sube_kod, "oranlar": {}, "personelSayisi": 0})
        sb["personelSayisi"] += 1
        if sayi(son.get("Sigorta Matrahı")) > 0 and str(_kanun_no(son)).lstrip("0") != "14857":
            oran = str(isveren_istisna_orani(son))
            sb["oranlar"][oran] = sb["oranlar"].get(oran, 0) + 1
        devir, au, kaynak = devir_hesapla(liste, baslangic)
        grup = (_metin(son.get("Personel Grubu")) or "NORMAL").upper()
        kanun_kod = _kanun_no(son)
        kanun_no = KANUN.get(int(kanun_kod), kanun_kod) if kanun_kod else "05510"
        cikis = _tarih(son.get("İşten Çık.Tar."))
        cikis_neden = _metin(son.get("İşten Çıkış Nedeni"))
        kisi_uyari = []
        if not cikis:
            # Çıkış tarihi son satırda boş olabilir; aynı girişli dönemin başka bir satırından oku (Zirve çıkışı her satıra yazmaz).
            giris_son = _tarih(son.get("İşe Giriş Tar."))
            adaylar = [(_tarih(x.get("İşten Çık.Tar.")), x) for x in liste
                       if _tarih(x.get("İşten Çık.Tar.")) and _tarih(x.get("İşe Giriş Tar.")) == giris_son]
            if adaylar:
                c, x = max(adaylar, key=lambda a: a[0])
                if _donem(son["Dönem"]) > c[:7]:
                    kisi_uyari.append(f"Önceki bir satırda çıkış tarihi {c} yazıyor ama sonraki aylarda da bordro satırı var; çıkış yok sayıldı, kartta kontrol edin.")
                else:
                    cikis = c
                    cikis_neden = _metin(x.get("İşten Çıkış Nedeni")) or cikis_neden
        if son_donem != _donem(son["Dönem"]) and not cikis:
            kisi_uyari.append(f"Son satırı {_donem(son['Dönem'])}; çıkış tarihi yok.")
        bes_uygula = (_metin(son.get(BES_UYGULA)) or "H").upper().startswith("E")
        bes_oran_ham = _bes_orani_coz(son.get(BES_ORANI))
        bes_orani = None
        if bes_oran_ham is not None:
            if 3 <= bes_oran_ham <= 100:
                bes_orani = f"{float(bes_oran_ham):g}"
            else:  # AÇIK: 100'den büyük değerlerin anlamı bilinmiyor (BES tutarına eşit değil)
                kisi_uyari.append(f"BES kesinti oranı {float(bes_oran_ham):g} anlaşılamadı; kartta kontrol edin.")
        onceki, d_uyari = onceki_donemler(liste)
        kisi_uyari.extend(d_uyari)
        engelli = engelli_derecesi(son) if grup == "ENGELLİ" else None
        if grup == "ENGELLİ" and engelli is None:
            kisi_uyari.append("Engelli derecesi Excel'den çıkarılamadı; kartta girin.")
        kayit: dict[str, Any] = {
            "tc_kimlik_no": tc, "ad": ad, "soyad": soyad,
            "cinsiyet": CINSIYET.get((_metin(son.get("Cinsiyeti")) or "").upper()),
            "dogum_tarihi": _tarih(son.get("Doğum Tarihi")), "dogum_yeri": _metin(son.get("Doğum Yeri")),
            "ise_giris": _tarih(son.get("İşe Giriş Tar.")), "isten_cikis": cikis,
            "cikis_nedeni": cikis_neden,
            "kidem_baslangic": _tarih(son.get("Kıdem Baş.Tarihi")),
            "grup": grup, "ucret_kurus": _kurus(sayi(son.get("Ücret"))),
            "ucret_tipi": "ASGARİ" if (_metin(son.get("Personelin Ücreti")) or "").upper().startswith("ASG") else "DİĞER",
            "ucret_sekli": (_metin(son.get("Ücret Ş.")) or "AYLIK").upper().replace("GUNLUK", "GÜNLÜK"),
            "tahakkuk_sekli": "BRÜT" if (_metin(son.get("Tahak.Şekli")) or "NET").upper().startswith("BR") else "NET",
            "kanun_no": kanun_no,
            "engelli_derece": engelli,
            # Zirve kartındaki işe giriş devirleri (önceki işverenden / yeniden girişte); ay içi yeniden girişte ikinci satırın devri
            "ise_giris_devir_kurus": _kurus(sayi(son.get("İşe Giriş Dev.Matrahı"))),
            "ise_giris_au_devir_kurus": _kurus(sayi(son.get("İşe Giriş Asg.Ücr.D.M."))),
            "sube_kod": sube_kod,
            "lokasyon_kod": _metin(son.get("__LOKASYON__")),
            "departman": _metin(son.get("Departman (grup)")),
            "gorev": _metin(son.get("Görevi")), "ogrenim": _metin(son.get("Öğrenim Durumu")),
            "sicil_no": _metin(son.get("Müşteri No Personel")),
            "meslek_kodu": meslek_kodu(son.get("Sigortalı Mes. Kodu")), "eposta": _metin(son.get("E - Posta")),
            "evli": MEDENI.get((_metin(son.get("Medeni Durumu")) or "").upper()),
            "telefon": _metin(son.get("Cep Telefonu")), "adres": _metin(son.get("Adres")),
            "banka_adi": _metin(son.get("__BANKA_ADI__")),
            "iban": _iban(son.get("__IBAN__")),
            "bes_uygula": bes_uygula, "bes_sekli": "ORAN" if bes_orani else None, "bes_orani": bes_orani,
            "son_donem": _donem(son["Dönem"]),
            "aktarim_devir_kurus": _kurus(devir), "aktarim_au_devir_kurus": _kurus(au), "devir_kaynagi": kaynak,
            "onceki_donemler": onceki,
            "uyarilar": kisi_uyari,
        }
        if eslesen_alanlar is not None:
            kayit["eslesen_alanlar"] = eslesen_alanlar
        if coklu:
            kayit["cokluSube"] = True
        personeller.append(kayit)
    sube_listesi = []
    for sb in sorted(subeler.values(), key=lambda x: (len(x["kod"]), x["kod"])):
        oranlar = sb.pop("oranlar")
        sb["oranTespit"] = bool(oranlar)
        sb["isveren_istisna_orani"] = max(oranlar, key=oranlar.get) if oranlar else "0.02"
        sube_listesi.append(sb)
    personeller.sort(key=lambda p: (p["isten_cikis"] is not None, p["soyad"], p["ad"]))
    return {
        "donemler": donemler, "sonDonem": son_donem, "baslangic": baslangic,
        "satirSayisi": len(gecerli_satirlar), "subeler": sube_listesi, "personeller": personeller, "uyarilar": uyarilar,
    }


def _kurus_yuvarla(v) -> int:
    from .yuvarlama import r2
    return int(r2(sayi(v)) * 100)


def ay_ucreti(s: Mapping) -> dict | None:
    """O ayın gerçek ücreti (kuruş) ve ücret şekli. Excel "Ücret" sütunu kişinin GÜNCEL ücretidir (geçmiş aylarda bayat);
    net tahakkukta ay ücreti net kimliğinden çözülür: Net + Sair kesintiler − ödemeler − FM tutarları = ücret × gün/30
    (günlükte ücret × gün). Brüt tahakkuk ya da 0 gün: None (Excel ücreti kullanılır)."""
    gunluk = (_metin(s.get("Ücret Ş.")) or "AYLIK").upper().startswith("G")
    sekil = "GÜNLÜK" if gunluk else "AYLIK"
    gun = int(sayi(s.get("Prim Günü")))
    if gun <= 0 or not (_metin(s.get("Tahak.Şekli")) or "NET").upper().startswith("N"):
        return None
    taban = (sayi(s.get("Net Ücret")) + sayi(s.get("Sair Kesintiler"))
             - sum((sayi(s.get(c)) for c in EXCEL_ODEME_SUTUNU.values()), D(0))
             - sayi(s.get("F.Mesai1 Tutar")) - sayi(s.get("F.Mesai2 Tutar")))
    carpan = D(1) / gun if gunluk else D(30) / gun
    u = taban * carpan
    if u <= 0:
        return None
    excel = sayi(s.get("Ücret"))
    tolerans = D("0.005") * carpan + D("0.005")
    vergi_ind = sayi(s.get("Vergi İnd."))
    if abs(u - excel) <= max(tolerans, D("0.01")):
        u = excel
    elif vergi_ind > 0 and excel > 0 and D(0) < (u - excel) * (D(gun) / 30 if not gunluk else D(1)) <= vergi_ind * D("0.40"):
        # Engelli: Zirve brütleştirmede vergi indirimini ücrete eklemez; net kimliği ücret + indirimin vergi kazancını verir
        # (Eylül/Ekim 2026 sınaması: 5 engelli kişide ücret fazla çözülüyordu). Fark yalnız bu kazanç kadarsa Excel ücreti.
        u = excel
    elif abs(u - u.quantize(D(1))) <= tolerans:
        u = u.quantize(D(1))
    return {"kurus": _kurus_yuvarla(u), "sekil": sekil}


def karsilastirma_verisi(satirlar: list[Mapping], ek_uyarilar: list[str] | None = None) -> dict[str, Any]:
    """Her kişi-ay için Zirve puantajı (prim günü, FM saatleri, ödemeler net/brüt, kesintiler) ve sonuç alanları.
    Para kuruş; ad/soyad döndürülmez (eşleştirme TC ile, ana süreçte)."""
    if not satirlar:
        raise ValueError("Excel'de satır yok")
    baslik = set(satirlar[0].keys())
    alanlar = [a for a, s in KARSILASTIRMA_ALANLARI.items() if s in baslik]
    puantajli = all(s in baslik for s in ("Prim Günü", "1.Fzl.M.(s)", "2.Fzl.M.(s)"))
    sonuc, tcsiz, donemsiz = [], 0, 0
    for s in satirlar:
        donem = _donem_guvenli(s.get("Dönem"))
        if not donem:
            donemsiz += 1
            continue
        tc = _tc(s.get("Tc Kimlik No"))
        if not tc:
            tcsiz += 1
            continue
        odemeler = {}
        for ad, sutun in EXCEL_ODEME_SUTUNU.items():
            net, brut = sayi(s.get(sutun)), sayi(s.get(sutun + "_brut"))
            if net > 0 or brut > 0:
                odemeler[ad] = {"net": _kurus_yuvarla(net), "brut": _kurus_yuvarla(brut)}
        kesintiler = {ad: _kurus_yuvarla(s.get(sutun)) for ad, sutun in KESINTI_SUTUNU.items() if sayi(s.get(sutun)) > 0}
        sonuc.append({
            "tc": tc, "donem": donem, "subeKodu": _metin(s.get("Şube Kodu")) or "0",
            "iseGiris": _tarih(s.get("İşe Giriş Tar.")),
            "grup": (_metin(s.get("Personel Grubu")) or "").upper(),
            "ucret": _kurus_yuvarla(s.get("Ücret")),
            "devir": _kurus_yuvarla(s.get("Devir V.Matrahı")), "auDevir": _kurus_yuvarla(s.get("A.Ü. Devir V.Matrahı")),
            "puantaj": {
                "primGunu": int(sayi(s.get("Prim Günü"))),
                "fm1Saat": format(sayi(s.get("1.Fzl.M.(s)")).normalize(), "f"),
                "fm2Saat": format(sayi(s.get("2.Fzl.M.(s)")).normalize(), "f"),
                "odemeler": odemeler, "kesintiler": kesintiler,
                "ayUcreti": ay_ucreti(s),
            } if puantajli else None,
            "zirve": {a: _kurus_yuvarla(s.get(KARSILASTIRMA_ALANLARI[a])) for a in alanlar},
        })
    uyarilar = list(ek_uyarilar or [])
    if donemsiz:
        uyarilar.append(f"{donemsiz} satırda dönem okunamadı; atlandı.")
    if tcsiz:
        uyarilar.append(f"{tcsiz} satırda TC kimlik no yok; atlandı.")
    if not puantajli:
        uyarilar.append("Prim günü / fazla mesai sütunları yok: Zirve puantajı programa aktarılamaz, yalnız karşılaştırılır.")
    eksik = [s for a, s in KARSILASTIRMA_ALANLARI.items() if a not in alanlar]
    if eksik:
        uyarilar.append("Excel'de olmayan sütunlar karşılaştırılmaz: " + ", ".join(eksik))
    return {"donemler": sorted({x["donem"] for x in sonuc}), "alanlar": alanlar, "puantajli": puantajli,
            "satirlar": sonuc, "uyarilar": uyarilar}

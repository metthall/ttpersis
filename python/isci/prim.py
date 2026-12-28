"""Prim dosyalarını okur (yazmaz): aylık prim tablosu, E-Ticaret prim dosyası, belge ortalaması dosyası.

Sayfalar ADIYLA, sütunlar BAŞLIĞIYLA bulunur; bilinmeyen sayfalar atlanır, eksik/boş sayfa hata değildir. Satış dökümü (ayda ~100 bin satır)
kişi-mağaza ve gün-kişi-mağaza toplamına indirilir; satır ayrıntısı dönmez. Tutarlar kuruş (tam sayı), Decimal ile yarım yukarı yuvarlanır.
"""
from __future__ import annotations

import datetime as dt
import re
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path

_TR = str.maketrans("çğıöşüâîû", "cgiosuaiu")


def sade(v) -> str:
    """Karşılaştırma anahtarı: Türkçe küçük harf, aksansız, tek boşluk."""
    s = str(v if v is not None else "").replace("İ", "i").replace("I", "ı").lower().replace("i̇", "i").translate(_TR)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


@lru_cache(maxsize=1 << 16)
def _metin_str(v: str) -> str:
    return " ".join(v.split())                              # re.sub(r"\s+", " ", v).strip() ile aynı; satış dökümünde aynı metinler milyonlarca kez gelir


def metin(v) -> str:
    """Sicil/kod hücresi sayı ya da metin olabilir: 1234.0 → "1234"."""
    if v is None or isinstance(v, bool):
        return ""
    if isinstance(v, str):
        return _metin_str(v)
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return _metin_str(str(v))


def sayi(v) -> Decimal | None:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return Decimal(str(v))
    s = str(v).strip().replace(" ", "").replace("₺", "").replace("TL", "")
    if not s:
        return None
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"-?\d{1,3}(\.\d{3})+", s):
        s = s.replace(".", "")
    try:
        d = Decimal(s)
    except InvalidOperation:
        return None
    return d if d.is_finite() else None


def kurus(d: Decimal) -> int:
    return int((d * 100).quantize(Decimal(1), ROUND_HALF_UP))


def _kurus(v) -> int:
    d = sayi(v)
    return kurus(d) if d is not None else 0


def _tam(v) -> int | None:
    d = sayi(v)
    return int(d.quantize(Decimal(1), ROUND_HALF_UP)) if d is not None else None


def _tablo(ws, zorunlu: list[list[str]], son_sutun: int = 40, ara: int = 5):
    """Başlık satırını ilk `ara` satırda bulur; (başlık → ilk sütun, satır üreteci) ya da None. `zorunlu`: her biri için seçeneklerden biri olmalı."""
    satirlar = ws.iter_rows(min_row=1, max_col=son_sutun, values_only=True)
    for _ in range(ara):
        r = next(satirlar, None)
        if r is None:
            return None
        yer: dict[str, int] = {}
        for i, b in enumerate(r):
            yer.setdefault(sade(b), i)
        if all(any(a in yer for a in secenek) for secenek in zorunlu):
            return yer, satirlar
    return None


def _al(yer: dict[str, int], r, *adlar: str):
    for a in adlar:
        i = yer.get(a)
        if i is not None and i < len(r):
            return r[i]
    return None


def _toplam_satiri(*hucreler) -> bool:
    """Listenin altındaki (ya da aradaki) "Toplam", "Genel Toplam", "Mağaza 1 Toplamı" satırı."""
    return any(re.search(r"\btoplam(i|lar|lari)?\b", sade(h)) for h in hucreler)


# Bugünkü dökümde yalnız stok grubu var; ürün sütunu eklenirse kendiliğinden alınır
_URUN_KODU = ("urun kodu", "stok kodu", "model kodu", "urun kod", "stok kod", "model")
_URUN_ADI = ("urun adi", "stok adi", "model adi", "urun tanimi", "stok tanimi", "model tanimi", "urun")


# Belge ortalamasında ürün sayılmayan gruplar (Kasım 2026'da 102 mağazanın 102'sinde ayrı belge ortalaması dosyasıyla 0,01 içinde tuttu)
_BELGE_DISI = {"corap", "hediye paketi ve poset", "sarf"}


def _satislar(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["satis tipi"], ["satici kodu"], ["lokasyon tanim"], ["tutar"]])
    if not t:
        return False
    yer, satirlar = t
    kisi: dict[tuple[str, str, str], list] = {}
    magaza: dict[str, list] = {}
    gunler: dict[tuple, list] = {}
    urunler: dict[tuple, list] = {}
    belge: dict[str, list] = {}
    aylar: Counter = Counter()
    tipler: Counter = Counter()
    n = okunamayan = 0
    for r in satirlar:
        ham = _al(yer, r, "tutar")
        lok = metin(_al(yer, r, "lokasyon tanim"))
        if ham is None and not lok:
            continue
        tutar = sayi(ham)
        if tutar is None or not lok:
            okunamayan += 1
            continue
        n += 1
        # Ham raporda "Satış Tipi" sayıdır (0/1/3); yazısı "SatTip Tanim" sütunundadır
        tip = metin(_al(yer, r, *(["sattip tanim"] if "sattip tanim" in yer else ["satis tipi"])))
        tipler[tip] += 1
        iade = "iade" in sade(tip)
        miktar = sayi(_al(yer, r, "miktar")) or Decimal(0)
        tarih = _al(yer, r, "satis tarihi", "sattargun")
        gun = ""
        if isinstance(tarih, (dt.datetime, dt.date)):
            aylar[f"{tarih.year}-{tarih.month:02d}"] += 1
            gun = f"{tarih.year}-{tarih.month:02d}-{tarih.day:02d}"
        m = magaza.setdefault(lok, [metin(_al(yer, r, "lokasyon")), Decimal(0), Decimal(0)])
        m[1] += tutar
        m[2] += miktar
        anahtar = (metin(_al(yer, r, "satici kodu")), lok)
        k = kisi.setdefault(anahtar, [metin(_al(yer, r, "satici")), Decimal(0), Decimal(0)])
        k[2 if iade else 1] += tutar
        sicil, ad = anahtar[0], metin(_al(yer, r, "satici"))
        g = gunler.setdefault((gun, sicil, "" if sicil else sade(ad), lok), [ad, Decimal(0), Decimal(0), Decimal(0), set()])
        g[2 if iade else 1] += tutar
        g[3] += miktar
        if not iade:
            no = metin(_al(yer, r, "belge no"))
            g[4].add(no)
            if sade(_al(yer, r, "stok grubu tanimi")) not in _BELGE_DISI:
                b = belge.setdefault((gun[:7], lok), [Decimal(0), set()])
                b[0] += miktar
                b[1].add(no)
        urun = (metin(_al(yer, r, "stok grubu tanimi")) or metin(_al(yer, r, "stok grubu")), metin(_al(yer, r, "cinsiyet tanimi")) or metin(_al(yer, r, "cinsiyet")),
                metin(_al(yer, r, *_URUN_KODU)), metin(_al(yer, r, *_URUN_ADI)))
        u = urunler.setdefault((gun, sicil, "" if sicil else sade(ad), lok, *urun), [ad, Decimal(0), Decimal(0), Decimal(0)])
        u[2 if iade else 1] += tutar
        u[3] += miktar
    sonuc["satislar"] = [
        {"sicil": s, "ad": k[0], "magaza": lok, "satisKurus": kurus(k[1]), "iadeKurus": max(0, -kurus(k[2])), "netKurus": kurus(k[1] + k[2])}
        for (s, lok), k in kisi.items()
    ]
    # Satış geçmişi için: [gün (tarihsizse ""), sicil, ad, mağaza, ürün adedi, satış belgesi adedi, satış, iade (artı), net]; tutarlar kuruş
    sonuc["gunluk"] = [
        [gun, s, g[0], lok, int(g[3].quantize(Decimal(1), ROUND_HALF_UP)), len(g[4]), kurus(g[1]), max(0, -kurus(g[2])), kurus(g[1] + g[2])]
        for (gun, s, _, lok), g in gunler.items()
    ]
    # Ürün kırılımı: [gün, sicil, ad, mağaza, grup, cinsiyet, ürün kodu, ürün adı, adet, satış, iade (artı), net]
    sonuc["urunler"] = [
        [gun, s, u[0], lok, *urun, int(u[3].quantize(Decimal(1), ROUND_HALF_UP)), kurus(u[1]), max(0, -kurus(u[2])), kurus(u[1] + u[2])]
        for (gun, s, _, lok, *urun), u in urunler.items()
    ]
    sonuc["satisMagazalari"] = [{"ad": a, "kod": m[0], "ciroKurus": kurus(m[1])} for a, m in magaza.items()]
    # İadeler düşülmez; mağazanın belge ortalaması = ürün ÷ satış belgesi
    sonuc["satisBelgeleri"] = [{"magaza": a, "faturaAdedi": len(b[1]), "urunAdedi": max(0, int(b[0].quantize(Decimal(1), ROUND_HALF_UP))), "donem": d} for (d, a), b in belge.items() if b[1] - {""}]
    sonuc["satisOzeti"] = {"satir": n, "okunamayan": okunamayan, "aylar": dict(aylar), "tipler": dict(tipler)}
    return True


_AYLAR = {a: i for i, a in enumerate(["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"], 1)}


def donem(v, yil=None) -> str:
    """Ay bilgisi → "YYYY-MM"; anlaşılmazsa "". Tarih, "2025-11", "11.2025", "Kasım 2025" ya da ayrı yıl sütunuyla ay adı/numarası."""
    if isinstance(v, (dt.datetime, dt.date)):
        return f"{v.year}-{v.month:02d}"
    s = sade(metin(v))
    y = re.search(r"\b(20\d\d)\b", s) or re.search(r"\b(20\d\d)\b", metin(yil))
    a = next((i for ad, i in _AYLAR.items() if re.search(rf"\b{ad}\b", s)), None)
    if a is None:
        n = re.search(r"\b(0?[1-9]|1[0-2])\b", re.sub(r"\b20\d\d\b", " ", s))
        a = int(n.group(1)) if n else None
    return f"{y.group(1)}-{a:02d}" if y and a else ""


def _kotalar(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["sicil no", "sicil"], ["ad soyad", "adi soyadi"], ["magaza"], ["kisisel kota", "kota"]], 15)
    if not t:
        return False
    yer, satirlar = t
    l = []
    for r in satirlar:
        sicil, ad = metin(_al(yer, r, "sicil no", "sicil")), metin(_al(yer, r, "ad soyad", "adi soyadi"))
        k = _kurus(_al(yer, r, "kisisel kota", "kota"))
        if not sicil and _toplam_satiri(ad, _al(yer, r, "magaza")):
            continue
        if (sicil or ad) and k > 0:
            l.append({"donem": donem(_al(yer, r, "donem", "ay", "tarih"), _al(yer, r, "yil")), "sicil": sicil, "ad": ad, "magaza": metin(_al(yer, r, "magaza")), "gorev": metin(_al(yer, r, "gorevi", "gorev")), "kotaKurus": k})
    sonuc["kotalar"] = l
    return True


_MAGAZA_ADI = ("korgun", "magaza", "magaza adi", "lokasyon tanim")
_MAGAZA_KOTASI = ("kota", "magaza kota", "magaza kotasi")


def _magaza_kotalari(ws, sonuc: dict) -> bool:
    """Prim dosyasının Parametre sayfası (KOD, Korgun, Kota) ya da yalnız mağaza adı ve kota sütunu olan liste."""
    t = _tablo(ws, [list(_MAGAZA_ADI), list(_MAGAZA_KOTASI)], 15)
    if not t or "sicil" in t[0] or "sicil no" in t[0]:
        return False
    yer, satirlar = t
    puantaj = next((i for b, i in yer.items() if "puantaj" in b), None)
    zirve = next((i for b, i in yer.items() if "zirve" in b), None)
    l = []
    for r in satirlar:
        ad = metin(_al(yer, r, *_MAGAZA_ADI))
        kod, kota = metin(_al(yer, r, "kod", "magaza kodu")), max(0, _kurus(_al(yer, r, *_MAGAZA_KOTASI)))
        # Toplam satırı mağaza sayılırsa ayın mağaza kotası iki kat görünür. Adı "Toplam" olmasa da kodsuz ve öncekilerin toplamına eşitse toplamdır
        if not ad or _toplam_satiri(kod, ad) or (not kod and len(l) > 1 and kota > 0 and kota == sum(m["kotaKurus"] for m in l)):
            continue
        if not kota and "korgun" not in yer:                               # şablonda doldurulmamış mağaza
            continue
        ort = sayi(_al(yer, r, "belgeort", "belge ort"))
        diger = [metin(r[i]) for i in (puantaj, zirve) if i is not None and i < len(r)]
        l.append({"kod": kod, "ad": ad, "adlar": [a for a in diger if a and a != ad],
                  "belgeOrt": format(ort, "f") if ort and ort > 0 else None, "kotaKurus": kota})
    sonuc["magazaKotalari"] = l
    return True


def _bolge_ozeti(bolge: str, magaza: str) -> bool:
    """"Bölge Çal" sayfasındaki ara özet ("SATIŞ - KOTA BAŞARI", "TÜM MAĞAZALAR CİRO", "%80 Altı Kota"): bölge yerinde mağaza sayısı ya da boşluk vardır."""
    if bolge:
        return re.fullmatch(r"\d+([.,]0+)?", bolge) is not None
    return magaza.startswith("%") or re.search(r"\bciro(su)?\b|\bkota basari", sade(magaza)) is not None


def _bolgeler(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["bolge"], ["magaza"], ["ciro"], ["kota"]], 10)
    if not t:
        return False
    yer, satirlar = t
    l, ozetler = [], []
    for r in satirlar:
        bolge, magaza = metin(_al(yer, r, "bolge")), metin(_al(yer, r, "magaza"))
        if not magaza or _toplam_satiri(magaza, bolge):
            continue
        # Özet satırı mağaza sayılırsa ayın mağaza kotası iki kat görünür
        if _bolge_ozeti(bolge, magaza):
            ozetler.append(magaza)
            continue
        l.append({"bolge": bolge, "magaza": magaza, "ciroKurus": _kurus(_al(yer, r, "ciro")), "kotaKurus": max(0, _kurus(_al(yer, r, "kota")))})
    sonuc["bolgeler"], sonuc["bolgeOzetleri"] = l, ozetler
    return True


def _online_tutar(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["sicil"], ["personel"], ["toplam"]], 10)
    if not t:
        return False
    yer, satirlar = t
    l = []
    for r in satirlar:
        sicil, tutar = metin(_al(yer, r, "sicil")), _kurus(_al(yer, r, "toplam"))
        if sicil and tutar > 0:                                             # sicilsiz satır alttaki toplamdır
            l.append({"sicil": sicil, "ad": metin(_al(yer, r, "personel")), "magaza": "", "urun": 0, "kusurlu": 0, "tutarKurus": tutar})
    sonuc["online"] = (sonuc.get("online") or []) + l
    return True


def _eticaret(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["sicil"], ["kullanici"], ["cikis urun adedi"]], 10)
    if not t:
        return False
    yer, satirlar = t
    l = []
    for r in satirlar:
        sicil, ad = metin(_al(yer, r, "sicil")), metin(_al(yer, r, "kullanici"))
        urun = _tam(_al(yer, r, "cikis urun adedi"))
        if not (sicil or ad) or urun is None:                               # yalnız tutarı dolu toplam satırı
            continue
        birim, odenecek = sayi(_al(yer, r, "paket tutari")), sayi(_al(yer, r, "odenecek tutar"))
        fark = urun * birim - odenecek if birim is not None and odenecek is not None else Decimal(0)
        kusurlu, artik = divmod(fark, 100) if fark > 0 else (Decimal(0), fark)
        yazilan = _tam(_al(yer, r, "kusurlu siparis"))                     # şablonda sayı doğrudan yazılır
        if yazilan is not None:
            kusurlu, artik = max(0, yazilan), Decimal(0)
        l.append({"sicil": sicil, "ad": ad, "magaza": metin(_al(yer, r, "magaza")), "urun": max(0, urun), "kusurlu": int(kusurlu), "kusurluTutardan": yazilan is None and kusurlu > 0, "tutarKurus": None, "supheli": artik != 0})
    sonuc["online"] = (sonuc.get("online") or []) + l
    return True


def _sayim(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["sicil"], ["kalan"]], 10)
    if not t:
        return False
    yer, satirlar = t
    sonuc["sayim"] = [
        {"sicil": metin(_al(yer, r, "sicil")), "ad": metin(_al(yer, r, "adi soyadi", "ad soyad")), "borcKurus": max(0, _kurus(_al(yer, r, "kalan")))}
        for r in satirlar if metin(_al(yer, r, "sicil"))
    ]
    return True


def _belge_ortalamasi(ws, sonuc: dict) -> bool:
    t = _tablo(ws, [["satir etiketleri"], ["fatura adedi"], ["satis adedi"]], 6)
    if not t:
        return False
    yer, satirlar = t
    l = []
    for r in satirlar:
        ad = metin(_al(yer, r, "satir etiketleri"))
        fatura, urun = _tam(_al(yer, r, "fatura adedi")), _tam(_al(yer, r, "satis adedi"))
        if ad and "toplam" not in sade(ad) and fatura and fatura > 0 and urun is not None:
            l.append({"magaza": ad, "faturaAdedi": fatura, "urunAdedi": max(0, urun)})
    sonuc["belgeOrtalamalari"] = l
    return True


SAYFALAR = {
    "data": _satislar, "kisisel kota": _kotalar, "parametre": _magaza_kotalari, "bolge cal": _bolgeler, "online": _online_tutar, "sayim": _sayim,
    "tt": _eticaret, "valm": _eticaret, "online paket": _eticaret, "magaza kotasi": _magaza_kotalari, "sepet ort": _belge_ortalamasi,
}


class _HizliSayfa:
    """python-calamine sayfası; openpyxl'in salt okunur sayfasındaki `iter_rows(values_only=True)` sözleşmesini taşır.
    Satış dökümü yüz binlerce satırdır: openpyxl'de 300 bin satır ~150 sn, calamine'de ~6 sn (satır satır okur, bellekte tutmaz)."""

    def __init__(self, sayfa, ad: str):
        self._s, self.title = sayfa, ad

    def reset_dimensions(self) -> None:
        pass

    def iter_rows(self, min_row: int = 1, max_col: int | None = None, values_only: bool = True):
        if self._s.start is None:
            return
        onde = [None] * self._s.start[1]                    # calamine kullanılan alanın ilk sütunundan başlar; A sütunundan hizala
        for i, r in enumerate(self._s.iter_rows(), 1):
            if i < min_row:
                continue
            satir = onde + [None if v == "" else v for v in r]
            yield tuple(satir[:max_col] if max_col else satir)


class _HizliKitap:
    def __init__(self, yol: Path):
        from python_calamine import CalamineWorkbook

        self._k = CalamineWorkbook.from_path(str(yol))
        self.worksheets = [_HizliSayfa(self._k.get_sheet_by_name(a), a) for a in self._k.sheet_names]

    def close(self) -> None:
        self._k.close()


def _kitap_ac(p: Path, hizli: bool):
    if hizli:
        try:
            return _HizliKitap(p)
        except Exception:                                   # calamine yok ya da dosyayı açamadı: yavaş ama her zaman çalışan okuyucu
            pass
    from openpyxl import load_workbook

    return load_workbook(p, read_only=True, data_only=True)


def oku(yol: str, yalniz: list[str] | None = None, hizli: bool = True) -> dict:
    """`yalniz`: okunacak sayfa anahtarları (satış geçmişi yalnız döküm ve kotaları ister). `hizli`: python-calamine ile oku."""
    p = Path(yol)
    if p.suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Yalnız .xlsx / .xlsm dosyaları okunur (eski .xls dosyasını Excel'de 'farklı kaydet' ile çevirin)")
    wb = _kitap_ac(p, hizli)
    try:
        izinli = None if yalniz is None else {SAYFALAR[a] for a in yalniz}
        sonuc: dict = {"okunan": [], "taninmayan": []}
        for ws in wb.worksheets:
            f = SAYFALAR.get(sade(ws.title))
            if not f or (izinli is not None and f not in izinli):
                continue
            ws.reset_dimensions()                                          # bozuk "A1:A1" boyutu olan dosyalar
            sonuc["okunan" if f(ws, sonuc) else "taninmayan"].append(ws.title)
        # Ham satış raporu, kota ya da E-Ticaret listesi: sayfa adı ne olursa olsun sütunları tutan ilk sayfa
        bos = not sonuc["okunan"]
        for alan, f in (("satislar", _satislar), ("kotalar", _kotalar), ("magazaKotalari", _magaza_kotalari), ("online", _eticaret)):
            if alan in sonuc or (izinli is not None and f not in izinli) or not (bos or alan in ("kotalar", "magazaKotalari")):
                continue
            for ws in wb.worksheets:
                if ws.title in sonuc["okunan"] or sade(ws.title) in SAYFALAR:
                    continue
                ws.reset_dimensions()
                if f(ws, sonuc):
                    sonuc["okunan"].append(ws.title)
                    break
        if not sonuc["okunan"]:
            raise ValueError("Dosyada tanınan bir sayfa yok: satış raporu, kişisel kota, E-Ticaret, sayım ya da belge ortalaması sütunları bulunamadı")
        return sonuc
    finally:
        wb.close()

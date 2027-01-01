"""Tarih bazlı yasal parametreler.

Her ParametreSeti bir başlangıç tarihinden itibaren geçerlidir; `parametre(yil, ay)` o ayın ilk günü
itibarıyla en son başlayan seti döndürür. Zirve'de bu değerler "Bordro Ayar Bilgileri" ekranında
yıl/ay/puantaj (ve firma) bazında tutulur; firma bazlı sapmalar için `dataclasses.replace` ile
türetilmiş bir set `hesapla(..., p=...)` fonksiyonuna verilebilir.

Kaynak notları:
- 2026 değerleri: TZ2026.xlsx geri testi (7.126 satır) + Zirve ayar ekranı (Kasım 2026, zirve/parametre.png).
- 2025 değerleri: yalnız Kasım–Aralık 2025 satırlarından çıkarıldı; GV dilimleri AÇIK (bkz. şartname v0.2 §6/1).
"""
from __future__ import annotations

import dataclasses
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from types import MappingProxyType
from typing import Mapping, Optional

D = Decimal

SON_DILIM_UST = D("999999999")  # Zirve 5. dilimi 999.999.999,00 olarak tutar


@dataclass(frozen=True)
class GrupOrani:
    """Personel grubu bazında SGK oranları (Zirve: Personel Grupları tablosu)."""
    isci_sgk: Decimal
    isci_issizlik: Decimal
    isveren_sgk: Decimal          # işveren hissesi (kısa vade dahil toplam oran)
    isveren_issizlik: Decimal
    # Zirve "İşv. His. Hesabı": D = normal (şube istisnası / teşvik uygulanır), S = SGDP (emekli; istisna yok,
    # altın kümede 1.055/1.055 satır istisna 0), Ç = çırak / SGK'sız (istisna yok).
    isveren_hesabi: str = "D"
    gv_var: bool = True           # Zirve grup tablosu "GV" sütunu (H = gelir vergisi yok)
    damga_var: bool = True
    # Prim matrahı ücretten bağımsız, asgari brüt x oran x gün/30 (3308 çırak/öğrenci: %50; SGK Genelgesi 2026/2)
    sabit_matrah_orani: Optional[Decimal] = None


@dataclass(frozen=True)
class ParametreSeti:
    baslangic: date
    asgari_brut: Decimal
    asgari_gv_matrahi: Decimal            # asgari ücretin GV matrahı (istisna hesabı)
    sgk_taban: Decimal
    sgk_tavan: Decimal                    # aylık; günlük = tavan / 30 x prim günü
    gv_dilimleri: tuple                   # ((üst sınır, oran), ...) kümülatif matraha göre
    damga_orani: Decimal
    engelli_indirim: Mapping[int, Decimal]  # derece -> aylık vergi indirimi tutarı
    gruplar: Mapping[str, GrupOrani]
    fm_gunluk_saat: Decimal = D("7.5")    # fazla mesai saat ücreti = aylık / (30 x 7,5)
    kaynak: str = ""


def _gruplar(normal_isveren: str) -> Mapping[str, GrupOrani]:
    normal = GrupOrani(D("0.14"), D("0.01"), D(normal_isveren), D("0.02"))
    return MappingProxyType({
        "NORMAL": normal,
        "ENGELLİ": normal,
        "EMEKLİ": GrupOrani(D("0.075"), D(0), D("0.2475"), D(0), isveren_hesabi="S"),
        # Aşağıdaki üç grup Zirve ayar ekranındaki Personel Grupları tablosundan; altın kümede örnek yok -> AÇIK.
        # KAPICI (belge 01): SGK normal; GV ve damga yok (GVK 23/10 kat maliklerince ödenen kapıcı ücreti).
        "KAPICI": dataclasses.replace(normal, gv_var=False, damga_var=False),
        # ÇIRAK (belge 07): yalnız işveren primi (kısa vade + GSS), matrah asgari ücretin %50'si; GV yok
        # (GVK 23/? çırak ücreti istisnası), damga var. İşveren oranı Zirve ekranındaki 0,04 (AÇIK).
        "ÇIRAK": GrupOrani(D(0), D(0), D("0.04"), D(0), isveren_hesabi="Ç", gv_var=False,
                           sabit_matrah_orani=D("0.5")),
        # YÖNETİM (belge 07, Ç): SGK kesintisi yok (SGK'sız yönetim kurulu üyesi varsayımı); GV ve damga var.
        "YÖNETİM": GrupOrani(D(0), D(0), D(0), D(0), isveren_hesabi="Ç"),
    })


PARAMETRE_SETLERI: tuple[ParametreSeti, ...] = (
    ParametreSeti(
        baslangic=date(2025, 1, 1),
        asgari_brut=D("26005.50"),
        asgari_gv_matrahi=D("22104.67"),
        sgk_taban=D("26005.50"),
        sgk_tavan=D("195041.40"),
        # Ücret tarifesi: 329 Seri No.lu GVGT (3. dilim ücretlilerde 1.200.000; 800.000 ücret dışı gelirler içindir).
        gv_dilimleri=((D(158000), D("0.15")), (D(330000), D("0.20")), (D(1200000), D("0.27")),
                      (D(4300000), D("0.35")), (SON_DILIM_UST, D("0.40"))),
        damga_orani=D("0.00759"),
        # AÇIK: 2025 engelli indirim tutarları veriyle sınanmadı.
        engelli_indirim=MappingProxyType({1: D(9900), 2: D(5700), 3: D(2400)}),
        gruplar=_gruplar("0.2075"),
        kaynak="TZ2026.xlsx Kas–Ara 2025 + 329 Seri No.lu GVGT",
    ),
    ParametreSeti(
        baslangic=date(2026, 1, 1),
        asgari_brut=D("33030.00"),
        asgari_gv_matrahi=D("28075.50"),
        sgk_taban=D("33030.00"),
        sgk_tavan=D("297270.00"),
        gv_dilimleri=((D(190000), D("0.15")), (D(400000), D("0.20")), (D(1500000), D("0.27")),
                      (D(5300000), D("0.35")), (SON_DILIM_UST, D("0.40"))),
        damga_orani=D("0.00759"),
        engelli_indirim=MappingProxyType({1: D(12000), 2: D(7000), 3: D(3000)}),
        gruplar=_gruplar("0.2175"),
        kaynak="TZ2026.xlsx Oca–Eki 2026 geri testi + Zirve ayar ekranı Kasım 2026",
    ),
)

# 2027: RG 25.12.2026/33471, Asgari Ücret Kararı 2026/1; GVGT 337 (31.12.2026).
PARAMETRE_SETLERI += (ParametreSeti(
    baslangic=date(2027, 1, 1), asgari_brut=D("42966.00"), asgari_gv_matrahi=D("36521.10"),
    sgk_taban=D("42966.00"), sgk_tavan=D("386694.00"),
    gv_dilimleri=((D(240000), D("0.15")), (D(500000), D("0.20")), (D(1900000), D("0.27")),
                  (D(6700000), D("0.35")), (SON_DILIM_UST, D("0.40"))),
    damga_orani=D("0.00759"), engelli_indirim=MappingProxyType({1: D(15000), 2: D(8900), 3: D(3800)}),
    gruplar=_gruplar("0.2175"), kaynak="Asgari Ücret Kararı 2026/1 (RG 25.12.2026/33471) + 337 Seri No.lu GVGT",
),)

# Kıdem tazminatı tavanı dönemsel değişir (Ocak/Temmuz). AÇIK: 73.729,87'nin başlangıç ayı
# Temmuz 2026 varsayıldı; Zirve ayar ekranında Kasım 2026 için 73.729,87 görülüyor.
KIDEM_TAVANI: tuple[tuple[date, Decimal | None], ...] = (
    (date(2026, 1, 1), D("64948.77")),
    (date(2026, 7, 1), D("73729.87")),
    (date(2027, 1, 1), None),  # AÇIK: HMB genelgesi bekleniyor; eski tavan taşınmaz.
)


def _en_son(seri, yil: int, ay: int):
    gun = date(yil, ay, 1)
    adaylar = [x for x in seri if (x.baslangic if isinstance(x, ParametreSeti) else x[0]) <= gun]
    if not adaylar:
        raise LookupError(f"{yil}/{ay:02d} için parametre tanımlı değil")
    return adaylar[-1]


def parametre(yil: int, ay: int) -> ParametreSeti:
    return _en_son(PARAMETRE_SETLERI, yil, ay)


def kidem_tavani(yil: int, ay: int) -> Decimal:
    tavan = _en_son(KIDEM_TAVANI, yil, ay)[1]
    if tavan is None:
        raise LookupError(f"{yil}/{ay:02d} için kıdem tavanı açıklanmadı; hesap yapılamaz")
    return tavan


# Kısmi istisna tutarları (ödeme tanımındaki "istisna türü" için). Kaynaklar:
# - GV günlük yemek 300 TL, günlük yol 158 TL: 332 Seri No.lu GV Genel Tebliği (RG 31.12.2025, 5. mük.).
# - SGK: SGK Genelgesi 2026/2 — nakdi yemek günlük 158 TL, çocuk zammı asgari ücretin %2'si (660,60),
#   aile zammı %10'u (3.303,00); 3308 çırak/öğrenci prim matrahı asgari ücretin %50'si.
# - SGK Genelgesi 2026/12: 17.04.2026'dan itibaren çalışılan gün başına 300 TL'ye kadar yemek bedeli
#   (nakit/kart) prime esas kazanca girmez. AÇIK: Nisan 2026 ayı 158 TL kabul edildi (geçiş ayı bölünmedi).
# - GV çocuk/aile yardımı (memur aile yardımı tutarı kadar, GVK 25/7): 6 yaş üstü 346,97, 0–6 yaş 693,94,
#   aile 3.154,63 (Ocak 2026). Temmuz–Aralık 2026: memur aylık katsayısı 1,575512 (Hazine ve Maliye Bakanlığı
#   genelgesi, 03.07.2026): çocuk 250 gösterge = 393,88, 0–6 yaş 787,76, aile 2273 gösterge = 3.581,14.
#   Ocak ve Temmuz'da katsayıyla birlikte yenilenir.
# - Özel sağlık/hayat sigortası, BES işveren katkısı: SGK'da asgari ücretin %30'una kadar (5510 m.80);
#   GV'de ücretin %15'ine kadar (GVK 63/3; yıllık asgari ücret sınırı izlenmez -> AÇIK). Damga istisnası yok.
# - Yol: GV/damga istisnası; SGK'da nakdi yol yardımı prime tabidir (tanım bayrağı geçerli).
# - 2025 tutarları karşılaştırma içindir (Kas–Ara 2025 golden dışı).
@dataclass(frozen=True)
class IstisnaTutarlari:
    baslangic: date
    yemek_gv_gunluk: Decimal
    yemek_sgk_gunluk: Decimal | None
    yol_gv_gunluk: Decimal
    cocuk_sgk: Decimal          # çocuk başına, en çok 2 çocuk (AÇIK: SGK uygulaması)
    aile_sgk: Decimal
    cocuk_gv: Decimal | None           # 6 yaş üstü, çocuk başına
    cocuk_0_6_gv: Decimal | None
    aile_gv: Decimal | None
    saglik_sgk_orani: Decimal = D("0.30")   # asgari brüt x oran
    saglik_gv_orani: Decimal = D("0.15")    # maaş brütü x oran


ISTISNA_TUTARLARI: tuple[IstisnaTutarlari, ...] = (
    IstisnaTutarlari(date(2025, 1, 1), D(240), D(158), D(126), D("520.11"), D("2600.55"),
                     D("292.55"), D("585.10"), D("2659.89")),
    IstisnaTutarlari(date(2026, 1, 1), D(300), D(158), D(158), D("660.60"), D("3303.00"),
                     D("346.97"), D("693.94"), D("3154.63")),
    IstisnaTutarlari(date(2026, 5, 1), D(300), D(300), D(158), D("660.60"), D("3303.00"),
                     D("346.97"), D("693.94"), D("3154.63")),
    IstisnaTutarlari(date(2026, 7, 1), D(300), D(300), D(158), D("660.60"), D("3303.00"),
                     D("393.88"), D("787.76"), D("3581.14")),
)

ISTISNA_TURLERI = ("YEMEK", "YOL", "ÇOCUK", "AİLE", "SAĞLIK")
COCUK_SGK_SINIRI = 2


# AÇIK: SGK yemek genelgesi ve Ocak memur katsayısı henüz doğrulanmadı.
ISTISNA_TUTARLARI += (IstisnaTutarlari(date(2027, 1, 1), D(380), None, D(200),
    D("859.32"), D("4296.60"), None, None, None),)


def istisna_tutarlari(yil: int, ay: int) -> IstisnaTutarlari:
    gun = date(yil, ay, 1)
    adaylar = [x for x in ISTISNA_TUTARLARI if x.baslangic <= gun]
    if not adaylar:
        raise LookupError(f"{yil}/{ay:02d} için istisna tutarı tanımlı değil")
    return adaylar[-1]


@dataclass(frozen=True)
class IstisnaLimiti:
    """Ödemenin NET tutarından matrah dışı kalacak kısım (None: kural yok, tanım bayrağı geçerli)."""
    sgk: Optional[Decimal] = None
    gv: Optional[Decimal] = None
    damga: Optional[Decimal] = None
    gv_maas_orani: Optional[Decimal] = None   # GV limiti = maaş brütü x oran (motor hesaplar)


def istisna_limiti(tur: str, yil: int, ay: int, is_gunu: int = 0, cocuk: int = 0, cocuk_0_6: int = 0,
                   evli: bool = False) -> IstisnaLimiti:
    t = istisna_tutarlari(yil, ay)
    g = D(is_gunu)
    if ((tur == "YEMEK" and is_gunu > 0 and t.yemek_sgk_gunluk is None)
            or (tur == "ÇOCUK" and cocuk > 0 and (t.cocuk_gv is None or t.cocuk_0_6_gv is None))
            or (tur == "AİLE" and evli and t.aile_gv is None)):
        raise LookupError(f"{yil}/{ay:02d} için {tur} istisna tutarı doğrulanmadı; hesap yapılamaz")
    if tur == "YEMEK":
        return IstisnaLimiti(sgk=(t.yemek_sgk_gunluk or D(0)) * g, gv=t.yemek_gv_gunluk * g, damga=t.yemek_gv_gunluk * g)
    if tur == "YOL":
        return IstisnaLimiti(gv=t.yol_gv_gunluk * g, damga=t.yol_gv_gunluk * g)
    if tur == "ÇOCUK":
        c06 = min(cocuk_0_6, cocuk)
        gv = (t.cocuk_gv or D(0)) * (cocuk - c06) + (t.cocuk_0_6_gv or D(0)) * c06
        return IstisnaLimiti(sgk=t.cocuk_sgk * min(cocuk, COCUK_SGK_SINIRI), gv=gv, damga=gv)
    if tur == "AİLE":
        e = D(1 if evli else 0)
        return IstisnaLimiti(sgk=t.aile_sgk * e, gv=(t.aile_gv or D(0)) * e, damga=(t.aile_gv or D(0)) * e)
    if tur == "SAĞLIK":
        return IstisnaLimiti(sgk=parametre(yil, ay).asgari_brut * t.saglik_sgk_orani, gv_maas_orani=t.saglik_gv_orani)
    return IstisnaLimiti()

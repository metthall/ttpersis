"""Prim dosyası okuma (isci/prim.py). Dosyalar testte üretilir; ad ve tutarlar uydurmadır."""
import datetime as dt

import pytest
from openpyxl import Workbook

from isci.prim import donem, oku, sade

D = dt.datetime(2026, 11, 5)
DATA = ["Satış No", "Satış Tipi", "Belge No", "Satış Tarihi", "Satıcı Kodu", "Lokasyon", "Lokasyon Tanım", "Cinsiyet", "Cinsiyet Tanımı", "Stok Grubu", "Stok Grubu Tanımı", "Miktar", "Satıcı", "KDV Tutarı", "Tutar"]


def _satir(tip, sicil, lok, tutar, miktar=1, ad="Personel A", urun=("", "", "", "")):
    return [1, tip, "X1", D, sicil, "M1", lok, *urun, miktar, ad, 0, tutar]


def _yaz(tmp_path, sayfalar, ad="prim.xlsx"):
    wb = Workbook()
    wb.remove(wb.active)
    for baslik, satirlar in sayfalar.items():
        ws = wb.create_sheet(baslik)
        for s in satirlar:
            ws.append(s)
    yol = tmp_path / ad
    wb.save(yol)
    return str(yol)


def test_aylik_dosya(tmp_path):
    s = oku(_yaz(tmp_path, {
        "Data": [DATA, _satir("Satış", 1001, "Mağaza 1", 1000.10), _satir("Satış", " 1001 ", "Mağaza 1", 0.20), _satir("Satış İade", "1001", "Mağaza 1", -100.05, -1),
                 _satir("Satış İade", 1001, "Mağaza 2", -50, -1), _satir("Tax Free", 1002, "Mağaza 1", 10, 1, "Personel B")],
        "Kişisel Kota": [["Sicil No", "KOD", "TC", "Ad Soyad", "Görevi", "Mağaza", "Kişisel Kota", "Bölge Müdürü"], [1001, "M1", None, "Personel A", "Satış", "Mağaza 1", 2000, "R"], [1003, "M1", None, "Boş", "Kasa", "Mağaza 1", None, "R"]],
        "Parametre": [["KOD", "Korgun", "Puantaj Adı", "Zirve Adı", "BelgeOrt", "Kota", "2026 KTGR", None, "Kota"], ["M1", "Mağaza 1", "MAG-1", "Mağaza Bir", 1.8875, 5000, "A", None, 9]],
        "Bölge Çal": [["Bölge", "Mağaza", "CİRO", "KOTA", "Mağaza %"], ["Bölge Müdürü R", "Mağaza 1", 960.25, 5000, 0.19]],
        "Online": [["Sicil", "Personel", "Marka", "Valmenti", "Toplam"], [1001, "Personel A", 40, 20, 60], [None, None, None, None, 60]],
        "Sayım": [["TC Kimlik", "Sicil", "Adı Soyadı", "Mağaza", "Kalan"]],
        "PrimTBL": [["Bölge"]],
    }))
    assert s["okunan"] == ["Data", "Kişisel Kota", "Parametre", "Bölge Çal", "Online", "Sayım"] and s["taninmayan"] == []
    kisi = {(x["sicil"], x["magaza"]): x for x in s["satislar"]}
    assert kisi[("1001", "Mağaza 1")] == {"sicil": "1001", "ad": "Personel A", "magaza": "Mağaza 1", "satisKurus": 100030, "iadeKurus": 10005, "netKurus": 90025}
    assert kisi[("1001", "Mağaza 2")]["netKurus"] == -5000 and kisi[("1002", "Mağaza 1")]["satisKurus"] == 1000
    assert {m["ad"]: m["ciroKurus"] for m in s["satisMagazalari"]} == {"Mağaza 1": 91025, "Mağaza 2": -5000}
    assert sorted(s["gunluk"]) == [["2026-11-05", "1001", "Personel A", "Mağaza 1", 1, 1, 100030, 10005, 90025], ["2026-11-05", "1001", "Personel A", "Mağaza 2", -1, 0, 0, 5000, -5000], ["2026-11-05", "1002", "Personel B", "Mağaza 1", 1, 1, 1000, 0, 1000]]
    assert s["satisOzeti"]["aylar"] == {"2026-11": 5}
    assert s["kotalar"] == [{"sicil": "1001", "ad": "Personel A", "magaza": "Mağaza 1", "gorev": "Satış", "donem": "", "kotaKurus": 200000}]
    assert s["magazaKotalari"] == [{"kod": "M1", "ad": "Mağaza 1", "adlar": ["MAG-1", "Mağaza Bir"], "belgeOrt": "1.8875", "kotaKurus": 500000}]
    assert s["bolgeler"][0]["bolge"] == "Bölge Müdürü R" and s["online"] == [{"sicil": "1001", "ad": "Personel A", "magaza": "", "urun": 0, "kusurlu": 0, "tutarKurus": 6000}]
    assert s["sayim"] == []


def test_urun_kirilimi(tmp_path):
    ayk, canta = ("E", "Erkek", "10", "Ayakkabı"), ("K", "", "20", "")
    l = [_satir("Satış", 1001, "Mağaza 1", 100, 2, urun=ayk), _satir("Satış İade", 1001, "Mağaza 1", -40, -1, urun=ayk), _satir("Satış", 1001, "Mağaza 1", 7.5, urun=canta)]
    s = oku(_yaz(tmp_path, {"Data": [DATA, *l]}), ["data"])
    assert sorted(s["urunler"]) == [["2026-11-05", "1001", "Personel A", "Mağaza 1", "20", "K", "", "", 1, 750, 0, 750], ["2026-11-05", "1001", "Personel A", "Mağaza 1", "Ayakkabı", "Erkek", "", "", 1, 10000, 4000, 6000]]
    assert sum(u[11] for u in s["urunler"]) == sum(g[8] for g in s["gunluk"])
    s = oku(_yaz(tmp_path, {"Data": [[*DATA, "Stok Kodu", "Ürün Adı"], [*l[0], "AB-12", "Bot"]]}), ["data"])
    assert s["urunler"][0][4:8] == ["Ayakkabı", "Erkek", "AB-12", "Bot"]


def test_eticaret_kusurlu_tutardan_bulunur(tmp_path):
    b = ["Mağaza", "Sicil", "Kullanıcı", "Sipariş Adet", "Çıkış Ürün Adedi", "Paket Tutarı", "Ödenecek Tutar", "Not"]
    s = oku(_yaz(tmp_path, {
        "TT": [b, ["Mağaza 1", 1001, "Personel A", 200, 264, 20, 5180, "1 kusurlu"], ["Mağaza 1", 1002, "Personel B", 3, 4, 20, 45, None], [None, None, None, None, None, None, 5225, None]],
        "Valm": [b[:-1], ["Valmenti 1", "1001", "Personel A", 1, 2, 20, 40]], "Ana Tablo": [["Sicil"]],
    }))
    assert [(x["sicil"], x["urun"], x["kusurlu"], x["supheli"]) for x in s["online"]] == [("1001", 264, 1, False), ("1002", 4, 0, True), ("1001", 2, 0, False)]
    assert [x["kusurluTutardan"] for x in s["online"]] == [True, False, False]


def test_belge_ortalamasi_uc_satir_baslik(tmp_path):
    s = oku(_yaz(tmp_path, {"Sepet Ort": [["Tablo"], [], ["Satır Etiketleri", "Fatura Adedi", "Satış Adedi", "Belge Ort", "Tutar"], ["Mağaza 1", 1000, 1799, 1.799, 5], ["Genel Toplam", 1000, 1799, 1.799, 5]]}))
    assert s["belgeOrtalamalari"] == [{"magaza": "Mağaza 1", "faturaAdedi": 1000, "urunAdedi": 1799}]


def test_taninmayan_dosya(tmp_path):
    with pytest.raises(ValueError, match="tanınan"):
        oku(_yaz(tmp_path, {"Sayfa1": [["a"]]}))


def test_sade():
    assert sade("BÖLGE  ÇAL") == sade("Bölge Çal") == "bolge cal" and sade("KİŞİSEL IŞIK") == "kisisel isik"


def test_gecmis_kota_dosyasi(tmp_path):
    b = ["Dönem", "Sicil No", "Ad Soyad", "Mağaza", "Kota"]
    s = oku(_yaz(tmp_path, {"Sayfa1": [b, [dt.datetime(2026, 1, 1), 1001, "Personel A", "Mağaza 1", 2000], ["Şubat 2026", 1001, "Personel A", "Mağaza 1", 2500], ["03.2026", "1002", "Personel B", "Mağaza 2", "1.750,50"], ["?", 1003, "Personel C", "Mağaza 2", 10]]}), ["data", "kisisel kota"])
    assert [(x["donem"], x["sicil"], x["kotaKurus"]) for x in s["kotalar"]] == [("2026-01", "1001", 200000), ("2026-02", "1001", 250000), ("2026-03", "1002", 175050), ("", "1003", 1000)]
    assert [donem("Kasım", 2025), donem(7, "2025"), donem("2025-11"), donem("Kasım")] == ["2025-11", "2025-07", "2025-11", ""]
    with pytest.raises(ValueError):
        oku(_yaz(tmp_path, {"Sayfa1": [b]}), ["data"])


def test_toplam_satiri_magaza_ya_da_kisi_sayilmaz(tmp_path):
    kota = ["KOD", "Korgun", "Puantaj Adı", "Zirve Adı", "BelgeOrt", "Kota"]
    magazalar = [["M1", "Mağaza 1", "", "", 1.8, 5000], ["M2", "Mağaza 2", "", "", 1.7, 3000]]
    for toplam in ([None, "GENEL TOPLAM", None, None, None, 8000], ["TOPLAM", "Mağazalar", None, None, None, 8000], [None, "Türkiye", None, None, None, 8000]):
        s = oku(_yaz(tmp_path, {
            "Parametre": [kota, *magazalar, toplam],
            "Kişisel Kota": [["Sicil No", "Ad Soyad", "Mağaza", "Kişisel Kota"], [1001, "Personel A", "Mağaza 1", 5000], [None, "Toplam", None, 5000], [None, "Genel", "Mağaza 1 Toplamı", 5000]],
            "Bölge Çal": [["Bölge", "Mağaza", "CİRO", "KOTA"], ["R", "Mağaza 1", 1, 5000], [None, "Toplam", 1, 5000]],
        }))
        assert [(m["ad"], m["kotaKurus"]) for m in s["magazaKotalari"]] == [("Mağaza 1", 500000), ("Mağaza 2", 300000)], toplam
        assert [k["sicil"] for k in s["kotalar"]] == ["1001"] and [b["magaza"] for b in s["bolgeler"]] == ["Mağaza 1"]
    # Kodu olan mağazanın kotası öncekilerin toplamına eşit çıkabilir; o satır mağazadır
    s = oku(_yaz(tmp_path, {"Parametre": [kota, *magazalar, ["M3", "Mağaza 3", "", "", 1.7, 8000]]}))
    assert len(s["magazaKotalari"]) == 3


def test_bolge_sayfasinin_ozet_satirlari_magaza_sayilmaz(tmp_path):
    """Özet satırında bölge yerine mağaza sayısı (formül) ya da boşluk bulunur; adı "Toplam" değildir."""
    s = oku(_yaz(tmp_path, {"Bölge Çal": [
        ["Bölge", "Mağaza", "CİRO", "KOTA"], ["R", "Mağaza 1", 4000, 5000], ["R", "Mağaza 2", 3500, 3000], [2, "SATIŞ - KOTA BAŞARI", 7500, 8000],
        [None, "%100 Üzeri Kota", 1, 1], [None, "%80 Altı Kota", 0, 0], ["R", "Çadır 1", 500, None], [1, "KOTA DIŞI CİRO", 500, None], ["3", "TÜM MAĞAZALAR CİRO", 8000, None],
        ["E-TİCARET", "Online", 900, None], [1.0, "ONLİNE CİRO", 900, None], [None, "Bölgesiz Mağaza", 100, None], [None, "TÜM GENEL CİRO", 9000, None]]}))
    assert [b["magaza"] for b in s["bolgeler"]] == ["Mağaza 1", "Mağaza 2", "Çadır 1", "Online", "Bölgesiz Mağaza"]
    assert sum(b["kotaKurus"] for b in s["bolgeler"]) == 800000
    assert s["bolgeOzetleri"] == ["SATIŞ - KOTA BAŞARI", "%100 Üzeri Kota", "%80 Altı Kota", "KOTA DIŞI CİRO", "TÜM MAĞAZALAR CİRO", "ONLİNE CİRO", "TÜM GENEL CİRO"]


def test_ham_satis_raporu_sayfa_adina_bakilmadan_okunur(tmp_path):
    b = ["Satış No", "Satış Tipi", "SatTip Tanim", "Belge No", "SatTarGun", "Satıcı Kodu", "Lokasyon", "Lokasyon Tanım", "Stok Grubu", "Stok Grubu Tanımı", "Miktar", "Miktar %", "Satıcı", "Tutar", "Tutar %", "Ay"]
    def x(belge, tur, adet, tutar, grup="Ayakkabı", mag="Mağaza 1"):
        return [belge, 1 if "İade" in tur else 0, tur, belge, D, 1001, "M1", mag, 1, grup, adet, 0.1, "Personel A", tutar, 0.1, 11]
    s = oku(_yaz(tmp_path, {"Boş": [["a"]], "Rapor": [b, x(1, "Satış", 2, 200), x(1, "Satış", 3, 10, "Çorap"), x(2, "Satış", 1, 100), x(3, "Satış", 1, 1, "Hediye Paketi ve Poşet"), x(4, "Satış", 1, 1, "Sarf"),
                                                        x(5, "Satış İade", -1, -50), x(6, "Satış", 1, 5, "Çorap", "Mağaza 2")]}))
    assert s["okunan"] == ["Rapor"] and s["taninmayan"] == []
    assert s["satislar"][0] == {"sicil": "1001", "ad": "Personel A", "magaza": "Mağaza 1", "satisKurus": 31200, "iadeKurus": 5000, "netKurus": 26200}
    assert s["satisOzeti"]["aylar"] == {"2026-11": 7} and s["satisOzeti"]["tipler"] == {"Satış": 6, "Satış İade": 1}
    # Çorap, poşet ve sarf ürün sayılmaz; yalnız onlardan oluşan belge de sayılmaz; iade düşülmez
    assert s["satisBelgeleri"] == [{"magaza": "Mağaza 1", "faturaAdedi": 2, "urunAdedi": 3, "donem": "2026-11"}]


def test_kota_listeleri_tek_basina_okunur(tmp_path):
    kisi = [["Sicil No", "Ad Soyad", "Mağaza", "Kişisel Kota"], [1001, "Personel A", "Mağaza 1", 5000]]
    magaza = [["Mağaza", "Kota"], ["Mağaza 1", 8000], ["Mağaza 2", "3.000,50"], ["Toplam", 11000.5]]
    beklenen = [("Mağaza 1", 800000), ("Mağaza 2", 300050)]
    s = oku(_yaz(tmp_path, {"Aralık": kisi, "Aralık Mağaza": magaza}))
    assert s["okunan"] == ["Aralık", "Aralık Mağaza"] and s["kotalar"][0]["kotaKurus"] == 500000
    assert [(m["ad"], m["kotaKurus"]) for m in s["magazaKotalari"]] == beklenen
    s = oku(_yaz(tmp_path, {"Kişisel Kota": kisi, "Mağaza Kotaları": magaza}), ["data", "kisisel kota", "parametre"])
    assert len(s["kotalar"]) == 1 and [(m["ad"], m["kotaKurus"]) for m in s["magazaKotalari"]] == beklenen
    s = oku(_yaz(tmp_path, {"Sayfa1": magaza}))
    assert "kotalar" not in s and len(s["magazaKotalari"]) == 2


def test_doldurulan_sablon(tmp_path):
    """Sunucunun verdiği şablon (apps/server/src/rpc/sablon-excel.ts): boş satır ve boş sayfa alınmaz."""
    s = oku(_yaz(tmp_path, {
        "Mağaza Kotası": [["Kod", "Mağaza", "Kota"], ["M1", "Mağaza 1", 8000], ["M2", "Mağaza 2", None]],
        "Kişisel Kota": [["Sicil No", "Ad Soyad", "Mağaza", "Kişisel Kota"], ["1001", "Personel A", "Mağaza 1", None]],
        "Online Paket": [["Mağaza", "Sicil", "Kullanıcı", "Çıkış Ürün Adedi", "Kusurlu Sipariş"], ["Mağaza 1", "1001", "Personel A", 264, 2], ["Mağaza 1", "1002", "Personel B", 5, None]],
    }))
    assert [(m["kod"], m["kotaKurus"]) for m in s["magazaKotalari"]] == [("M1", 800000)] and s["kotalar"] == []
    assert [(x["sicil"], x["urun"], x["kusurlu"], x["kusurluTutardan"], x["supheli"]) for x in s["online"]] == [("1001", 264, 2, False, False), ("1002", 5, 0, False, False)]


def test_hizli_okuyucu_yavas_okuyucuyla_ayni(tmp_path):
    """python-calamine (hızlı) ile openpyxl (yavaş) aynı sonucu verir; boş satır/sütunla başlayan sayfa ve tarihsiz/metin tutarlı satır dahil."""
    satirlar = [_satir("Satış", "1001", "Mağaza 1", 100, urun=("A1", "Kadın", "Çanta", "")), _satir("İade", "1001", "Mağaza 1", -20), _satir("Satış", "", "Mağaza 2", "1.234,50", ad="Genel Kasa")]
    satirlar[2][3] = None                                           # tarihsiz satır
    dosya = _yaz(tmp_path, {"Data": [[], [], [None, *DATA], *[[None, *s] for s in satirlar]]}, "bosluklu.xlsx")
    assert oku(dosya, ["data"], hizli=True) == oku(dosya, ["data"], hizli=False)
    duz = _yaz(tmp_path, {"Data": [DATA, *satirlar]}, "duz.xlsx")
    assert oku(duz, ["data"], hizli=True) == oku(duz, ["data"], hizli=False)


def test_bos_sayfa_calamine_cokmez(tmp_path):
    """Boş Sayfa2/Sayfa3 içeren satış Excel'i python-calamine ile çökmeden okunur ve satisBelgeleri üretir."""
    b = ["Satış No", "Satış Tipi", "SatTip Tanim", "Belge No", "SatTarGun", "Satıcı Kodu", "Lokasyon", "Lokasyon Tanım", "Stok Grubu", "Stok Grubu Tanımı", "Miktar", "Satıcı", "Tutar"]
    dosya = _yaz(tmp_path, {
        "Sayfa1": [
            b,
            [1, 0, "Satış", "B-1", D, "1001", "M1", "Mağaza 1", 1, "Ayakkabı", 2, "Personel A", 1000],
            [2, 0, "Satış", "B-2", D, "1001", "M1", "Mağaza 1", 2, "Bot", 1, "Personel A", 2000],
        ],
        "Sayfa2": [],
        "Sayfa3": [],
    }, "bos_sayfali_satis.xlsx")
    s = oku(dosya, hizli=True)
    assert s["okunan"] == ["Sayfa1"]
    assert s["satisBelgeleri"] == [{"magaza": "Mağaza 1", "faturaAdedi": 2, "urunAdedi": 3, "donem": "2026-11"}]


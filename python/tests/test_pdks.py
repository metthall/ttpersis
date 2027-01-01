import datetime as dt

import pytest
from openpyxl import Workbook

from isci.pdks import dosya_oku, oku


def _dosya(tmp_path):
    wb = Workbook()
    ay = wb.active
    ay.title = "KASIM"
    ay.append(["2026 KASIM PUANTAJ"])
    ay.append(["Sicil No", "Lokasyon", "Görevi", "Adı-Soyadı", "GİRİŞ1", "ÇIKIŞ1", "MAĞAZA1", "TARİH1",
               "GİRİŞ2", "ÇIKIŞ2", "MAĞAZA2", "TARİH2", "GİRİŞ3", "ÇIKIŞ3", "MAĞAZA3", "TARİH3"])
    g = lambda n: dt.datetime(2026, 11, n)
    ay.append([101, "Merkez", "Satış", "Deneme Bir", dt.time(9, 58), dt.time(19, 31), "Mağaza A", g(1),
               "Hİ", "Hİ", "Mağaza A", g(2), dt.time(10, 0), "?", None, g(3)])
    ay.append([None, None, None, None])
    liste = wb.create_sheet("Passgage")
    liste.append(["Tarih", "Sicil No", "Personel", "Durum", "Giriş Saati", "Çıkış Saati", "SubePuantaj", "İzin Türü"])
    liste.append([g(4), 101, "Deneme Bir", "Normal", dt.time(9, 0), None, "Mağaza A", None])
    liste.append([g(4), 101, "Deneme Bir", "Normal", None, dt.time(18, 0), "Mağaza A", None])
    liste.append([g(4), 102, "Deneme İki", "Yıllık İzin", None, None, "Mağaza B", "Yİ"])
    wb.create_sheet("Rapor").append(["boş"])
    yol = tmp_path / "puantaj.xlsx"
    wb.save(yol)
    return str(yol)


def test_sayfalar_listelenir(tmp_path):
    s = oku(_dosya(tmp_path))
    assert s["sayfalar"] == [{"ad": "KASIM", "bicim": "AYLIK"}, {"ad": "Passgage", "bicim": "LISTE"}]
    assert s["sayfa"] is None and s["kayitlar"] == []


def test_ay_sayfasi(tmp_path):
    k = oku(_dosya(tmp_path), "KASIM")["kayitlar"]
    assert [(x["tarih"], x["giris"], x["cikis"], x["kod"]) for x in k] == [
        ("2026-11-01", "09:58", "19:31", None), ("2026-11-02", None, None, "Hİ"), ("2026-11-03", "10:00", None, None)]
    assert k[0]["sicil"] == "101" and k[0]["lokasyon"] == "Mağaza A" and k[2]["lokasyon"] == "Merkez"
    assert all(g["kadroLokasyon"] == "Merkez" for g in k)


def test_passgage_listesi(tmp_path):
    s = oku(_dosya(tmp_path), "Passgage")
    a, b = s["kayitlar"]
    assert (a["giris"], a["cikis"]) == ("09:00", "18:00")
    assert b["kod"] == "Yİ" and b["giris"] is None
    assert any("birden çok satır" in u for u in s["uyarilar"])


@pytest.mark.parametrize("evlilik_adi", ["Evlilik İzni", "Evlenme İzni", " evlilik izni "])
def test_ham_passgage_raporu(tmp_path, evlilik_adi):
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    ws.append(["Tarih", "Durum", "Sicil No", "Ad Soyad", "Şube", "Vardiya", "Giriş Saati", "Çıkış Saati", "İzin Tipi"])
    t = dt.datetime(2026, 11, 1)
    satirlar = [
        (201, "Normal Çalışma", "10:00-22:00", "09:56", "22:00", None),
        (202, "Hafta Tatili", "Haftalık İzin", None, None, "Hafta Tatili"),
        (203, "Hafta Tatili", "Rapor", None, None, "Hafta Tatili"),
        (204, "Hafta Tatili", "Günlük İzin", None, None, "Hafta Tatili"),
        (205, "Vefat İzni", None, None, None, "Vefat İzni"),
        (206, evlilik_adi, None, None, None, evlilik_adi),
        (207, "Vardiyasız", None, "09:00", "18:00", "Saatlik İzin"),
        (208, "Devamsız", "10:00-22:00", None, None, None),
        (209, "Özel İzin", None, None, None, "Özel İzin"),
        ("-", "Vardiyasız", None, None, None, None),
    ]
    for s, durum, vardiya, g, c, tip in satirlar:
        ws.append([t, durum, s, f"Deneme {s}", "Mağaza A", vardiya, g, c, tip])
    ws.append([t, "Vardiyasız", 208, "Deneme Başka", "Mağaza A", None, None, None, None])
    yol = tmp_path / "ham.xlsx"
    wb.save(yol)
    s = oku(str(yol))
    assert s["bicim"] == "LISTE"
    k = {x["sicil"]: x for x in s["kayitlar"]}
    assert [k[str(n)]["kod"] for n in range(201, 209)] == [None, "Hİ", "R", "Gİ", "Cİ", "Eİ", None, None]
    assert k["209"]["kod"] == "Özel İzin"
    assert k["201"]["ad"] == "Deneme 201" and k["201"]["lokasyon"] == "Mağaza A" and k["207"]["giris"] == "09:00"
    u = " ".join(s["uyarilar"])
    assert "1 satırda sicil" in u and "Özel İzin (1 gün)" in u and "1 saatlik izin" in u and "(208)" in u
    assert "Evlilik İzni (1 gün)" not in u and "Evlenme İzni (1 gün)" not in u


def test_taninmayan_dosya(tmp_path):
    wb = Workbook()
    wb.active.append(["a", "b"])
    yol = tmp_path / "x.xlsx"
    wb.save(yol)
    with pytest.raises(ValueError, match="tanınamadı"):
        oku(str(yol))


def test_dosya_oku_taninmayan_ve_coklu_sayfa(tmp_path):
    yol = _dosya(tmp_path)
    # Biçim tercihine göre sayfa seçimi
    s_liste = dosya_oku(yol, bicim="LISTE")
    assert s_liste["sayfa"] == "Passgage"
    assert s_liste["algilananBicim"] == "LISTE"
    assert s_liste["baslikSatiri"] == 1
    assert "Tarih" in s_liste["basliklar"]
    assert s_liste["satirSayisi"] == 3

    s_aylik = dosya_oku(yol, bicim="AYLIK")
    assert s_aylik["sayfa"] == "KASIM"
    assert s_aylik["algilananBicim"] == "AYLIK"
    assert s_aylik["baslikSatiri"] == 2
    on_ekler = {g["onEk"]: g["gunler"] for g in s_aylik["gunGruplari"]}
    assert on_ekler["GİRİŞ"] == [1, 2, 3]
    assert on_ekler["ÇIKIŞ"] == [1, 2, 3]
    assert on_ekler["TARİH"] == [1, 2, 3]

    # Tanınmayan başlıklı sayfada hata vermeden başlık ve örnek döndürür
    wb = Workbook()
    ws = wb.active
    ws.title = "Ozel"
    ws.append(["İşlem Günü", "Kart No", "İlk Basım", "Son Basım"])
    ws.append([dt.datetime(2026, 12, 1), 305, dt.time(9, 0), dt.time(18, 0)])
    ozel_yol = tmp_path / "ozel.xlsx"
    wb.save(ozel_yol)
    oz = dosya_oku(str(ozel_yol))
    assert oz["algilananBicim"] is None
    assert oz["basliklar"] == ["İşlem Günü", "Kart No", "İlk Basım", "Son Basım"]
    assert oz["satirSayisi"] == 1
    assert oz["ornekler"][1] == ["305"]


def test_liste_sutun_eslestirme(tmp_path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Gecis"
    ws.append(["İşlem Günü", "Kart No", "Çalışan", "İlk Basım", "Son Basım", "Kod"])
    ws.append([dt.datetime(2026, 12, 2), "501", "Test Bir", "08:30", "17:45", None])
    ws.append([dt.datetime(2026, 12, 3), "501", "Test Bir", None, None, "Yİ"])
    yol = tmp_path / "liste_eslesme.xlsx"
    wb.save(yol)

    s = oku(
        str(yol),
        sayfa="Gecis",
        bicim="LISTE",
        baslik_satiri=1,
        eslesme={
            "tarih": {"sutun": 0},
            "sicil": {"sutun": 1},
            "ad": {"sutun": 2},
            "lokasyon": {"sabit": "Merkez"},
            "giris": {"sutun": 3},
            "cikis": {"sutun": 4},
            "izin_turu": {"sutun": 5},
        },
    )
    assert s["bicim"] == "LISTE" and s["sayfa"] == "Gecis"
    assert [(x["tarih"], x["giris"], x["cikis"], x["kod"], x["lokasyon"]) for x in s["kayitlar"]] == [
        ("2026-12-02", "08:30", "17:45", None, "Merkez"),
        ("2026-12-03", None, None, "Yİ", "Merkez"),
    ]


def test_aylik_sutun_eslestirme_ve_sabit_donem(tmp_path):
    wb = Workbook()
    ws = wb.active
    ws.title = "OzelAy"
    ws.append(["Sicil No *", "Adı-Soyadı", "G1", "C1", "G2", "C2", "G31", "C31"])
    ws.append(["777", "Test Kişi", dt.time(9, 15), dt.time(18, 0), "Hİ", "Hİ", dt.time(9, 0), dt.time(17, 0)])
    yol = tmp_path / "aylik_eslesme.xlsx"
    wb.save(yol)

    s = oku(
        str(yol),
        sayfa="OzelAy",
        bicim="AYLIK",
        baslik_satiri=1,
        eslesme={
            "sicil": {"sutun": 0},
            "ad": {"sutun": 1},
            "lokasyon": {"sabit": "Depo"},
            "gun_giris": {"onEk": "G"},
            "gun_cikis": {"onEk": "C"},
            "gun_tarih": {"sabit": "2026-11"},  # Kasım 30 gün: G31/C31 atlanmalı
        },
    )
    assert s["bicim"] == "AYLIK"
    assert [(x["tarih"], x["giris"], x["cikis"], x["kod"], x["lokasyon"]) for x in s["kayitlar"]] == [
        ("2026-11-01", "09:15", "18:00", None, "Depo"),
        ("2026-11-02", None, None, "Hİ", "Depo"),
    ]

    # Yıldızlı şablon başlığı otomatik tanınmalı
    wb2 = Workbook()
    ws2 = wb2.active
    ws2.title = "SablonListe"
    ws2.append(["Tarih *", "Sicil No *", "Lokasyon Kodu *", "Lokasyon Adı", "Giriş Saati", "Çıkış Saati"])
    ws2.append([dt.datetime(2026, 12, 5), "888", "CK84", "Ankara Optimum Çadır", "09:00", "18:00"])
    yol2 = tmp_path / "sablon_liste.xlsx"
    wb2.save(yol2)
    oz2 = dosya_oku(str(yol2))
    assert oz2["algilananBicim"] == "LISTE"
    ok2 = oku(str(yol2))
    assert ok2["bicim"] == "LISTE" and len(ok2["kayitlar"]) == 1
    assert ok2["kayitlar"][0]["lokasyonKod"] == "CK84"
    assert ok2["kayitlar"][0]["lokasyon"] == "Ankara Optimum Çadır"


def test_excel_seri_tarih_ve_float_saat_ornekleri(tmp_path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws.append([
        "Sicil No", "Lokasyon", "Görevi", "Adı-Soyadı",
        "GİRİŞ1", "ÇIKIŞ1", "MAĞAZA1", "TARİH1",
        "GİRİŞ2", "ÇIKIŞ2", "MAĞAZA2", "TARİH2",
    ])
    ws.append([
        901, "Deneme Mağaza", "Satış", "Test Kullanıcı",
        0.395138888888889, 0.915277777777778, "Rotasyon", 46327,
        0.395138888888889, 0.915277777777778, 0, 46328,
    ])
    yol = tmp_path / "seri_tarih.xlsx"
    wb.save(yol)

    oz = dosya_oku(str(yol), bicim="AYLIK")
    assert oz["algilananBicim"] == "AYLIK"
    assert oz["ornekler"][4] == ["09:29"]
    assert oz["ornekler"][5] == ["21:58"]
    assert oz["ornekler"][7] == ["2026-11-01"]

    s = oku(
        str(yol),
        sayfa="Sheet1",
        bicim="AYLIK",
        baslik_satiri=1,
        eslesme={
            "sicil": {"sutun": 0},
            "lokasyon": {"sutun": 1},
            "gorev": {"sutun": 2},
            "ad": {"sutun": 3},
            "gun_giris": {"onEk": "GİRİŞ"},
            "gun_cikis": {"onEk": "ÇIKIŞ"},
            "gun_lokasyon": {"onEk": "MAĞAZA"},
            "gun_tarih": {"onEk": "TARİH"},
        },
    )
    assert [(x["kadroLokasyon"], x["lokasyon"]) for x in s["kayitlar"]] == [
        ("Deneme Mağaza", "Rotasyon"), ("Deneme Mağaza", None)]
    assert [(x["tarih"], x["giris"], x["cikis"]) for x in s["kayitlar"]] == [
        ("2026-11-01", "09:29", "21:58"),
        ("2026-11-02", "09:29", "21:58"),
    ]

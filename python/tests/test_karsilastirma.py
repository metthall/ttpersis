"""Faz 10: Zirve karşılaştırma verisi (sentetik satırlar, kişisel veri yok)."""
import datetime as dt

from bordro.zirve_aktarim import karsilastirma_verisi


def _satir(**k):
    s = {"Dönem": dt.datetime(2026, 3, 1), "Tc Kimlik No": 10000000146, "Şube Kodu": 1, "Personel Grubu": "NORMAL",
         "Ücret": 40000, "Devir V.Matrahı": 1000.5, "A.Ü. Devir V.Matrahı": 0, "Prim Günü": 28, "1.Fzl.M.(s)": 2.5,
         "2.Fzl.M.(s)": 0, "Net Ücret": 38123.456, "Brüt Toplam": 51000, "Yemek Ücreti": 1500, "Yemek Ücreti_brut": 2000.4,
         "Bes Kesintisi": 120, "Avans Kesintisi": 0}
    s.update(k)
    return s


def test_karsilastirma_verisi():
    v = karsilastirma_verisi([_satir(), _satir(**{"Tc Kimlik No": None})])
    assert v["donemler"] == ["2026-03"] and v["puantajli"]
    assert v["alanlar"] == ["brutToplam", "netOdenecek"]
    assert any("TC" in u for u in v["uyarilar"]) and any("karşılaştırılmaz" in u for u in v["uyarilar"])
    s = v["satirlar"][0]
    assert s["tc"] == "10000000146" and s["donem"] == "2026-03" and s["devir"] == 100050
    assert s["zirve"] == {"brutToplam": 5100000, "netOdenecek": 3812346}  # ROUND_HALF_UP
    p = s["puantaj"]
    assert p["primGunu"] == 28 and p["fm1Saat"] == "2.5" and p["fm2Saat"] == "0"
    assert p["odemeler"] == {"YEMEK ÜCRETİ": {"net": 150000, "brut": 200040}}
    assert p["kesintiler"] == {"BES KESİNTİSİ": 12000}


def test_puantajsiz_excel():
    s = _satir()
    del s["Prim Günü"]
    v = karsilastirma_verisi([s])
    assert not v["puantajli"] and v["satirlar"][0]["puantaj"] is None


def test_onceki_donemler():
    from bordro.zirve_aktarim import onceki_donemler

    def s(ay, giris, cikis=None, neden=None):
        return {"Dönem": dt.datetime(2026, ay, 1), "İşe Giriş Tar.": giris, "İşten Çık.Tar.": cikis, "İşten Çıkış Nedeni": neden}

    liste = [s(1, dt.datetime(2025, 5, 1)), s(2, dt.datetime(2025, 5, 1), dt.datetime(2026, 2, 10), "04"),
             s(3, dt.datetime(2026, 3, 1)), s(5, dt.datetime(2026, 5, 2))]
    liste[1].update({"Şube Kodu": "7", "Personel Grubu": "Normal", "Ücret": 40000, "Ücret Ş.": "AYLIK",
                     "İşe Giriş Dev.Matrahı": 1234.5})
    d, u = onceki_donemler(liste)
    temel = [{k: x[k] for k in ("ise_giris", "isten_cikis", "cikis_nedeni")} for x in d]
    assert temel == [{"ise_giris": "2025-05-01", "isten_cikis": "2026-02-10", "cikis_nedeni": "04"},
                     {"ise_giris": "2026-03-01", "isten_cikis": "2026-03-31", "cikis_nedeni": None}]
    # Dönemin şube/grup/ücret ve işe giriş devri son satırından (aynı ay çift bordro)
    assert {k: d[0][k] for k in ("sube_kod", "grup", "ucret_kurus", "ucret_sekli", "ise_giris_devir_kurus")} == {
        "sube_kod": "7", "grup": "NORMAL", "ucret_kurus": 4_000_000, "ucret_sekli": "AYLIK", "ise_giris_devir_kurus": 123_450}
    assert len(u) == 1 and "2026-03-31" in u[0]
    assert onceki_donemler(liste[:2]) == ([], [])


def test_meslek_kodu_tarihten_cozulur():
    import datetime as dt
    from bordro.zirve_aktarim import meslek_kodu
    assert meslek_kodu(dt.datetime(5223, 3, 1)) == "5223.03"
    assert meslek_kodu("1420.04") == "1420.04"
    assert meslek_kodu(None) is None
    assert meslek_kodu("  ") is None


def test_ay_ucreti_bayat_ucret_sutunundan_cozulur():
    from bordro.zirve_aktarim import ay_ucreti
    # Excel "Ücret" güncel (80.000 günlük); o ay aylık 31.000, 1 gün çalışmış: net 1.033,33
    s = {"Ücret Ş.": "AYLIK", "Tahak.Şekli": "NET", "Prim Günü": 1, "Ücret": 80000, "Net Ücret": 1033.33}
    assert ay_ucreti(s) == {"kurus": 3100000, "sekil": "AYLIK"}
    # Günlük, ödeme ve kesintili: taban = net + sair kesinti − ödemeler
    s = {"Ücret Ş.": "GÜNLÜK", "Tahak.Şekli": "NET", "Prim Günü": 1, "Ücret": 140000, "Net Ücret": 103000,
         "Diğer Ödemeler": 3000}
    assert ay_ucreti(s) == {"kurus": 10000000, "sekil": "GÜNLÜK"}
    # Excel ücretine 1 kuruş yakınsa Excel'deki alınır; brüt tahakkukta çözülmez
    assert ay_ucreti({"Ücret Ş.": "AYLIK", "Tahak.Şekli": "NET", "Prim Günü": 30, "Ücret": 50000, "Net Ücret": 49999.99}) == {"kurus": 5000000, "sekil": "AYLIK"}
    assert ay_ucreti({"Ücret Ş.": "AYLIK", "Tahak.Şekli": "BRÜT", "Prim Günü": 30, "Ücret": 50000, "Net Ücret": 40000}) is None

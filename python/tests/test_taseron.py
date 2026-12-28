"""Taşeron dosya okuyucuları: puantaj Excel, SGK hizmet listesi metni, e-Fatura metni (uydurma veri)."""
from datetime import date, datetime, time

import pytest
from openpyxl import Workbook

from isci.taseron import fatura_metin_coz, puantaj_oku, sgk_metin_coz


def _xlsx(tmp_path):
    wb = Workbook()
    a = wb.active
    a.title = "1-15 ARALIK"
    a.append(["S.NO", "TARİH", "İSİM SOYİSİM", "ÇALIŞTIĞI FİRMA", "GİRİŞ SAATİ", "ÇIKIŞ SAATİ", "GENEL TOPLAM"])
    a.append([1, datetime(2026, 12, 1), "Personel  A", "Yer  Bir ", time(8, 30), time(18, 0), 3100.0])
    a.append([2, datetime(2026, 12, 1), "Personel B", "Yer İki", time(8, 30), time(18, 0), 3650.0])
    a.append(["GENEL TOPLAM", None, None, None, None, None, 6750.0])
    b = wb.create_sheet("16-31 ARALIK")
    b.append(["S.NO", "TARİH", "İSİM SOYİSİM", "ÇALIŞTIĞI FİRMA", "GİRİŞ SAATİ", "ÇIKIŞ SAATİ", "MESAİ SAATİ", "BİRİM FİYATI", "MESAİ BİRİM FİYATI", "MESAİ TUTAR", "TOPLAM TUTAR"])
    b.append([1, date(2026, 12, 16), "Personel A", "Yer Bir", time(8, 30), time(22, 0), 4, 3100, 275, 1100, 4200])
    wb.create_sheet("Notlar").append(["başka sayfa"])
    yol = tmp_path / "p.xlsx"
    wb.save(yol)
    return str(yol)


def test_puantaj_oku_sayfalar_ve_sutunlar(tmp_path):
    r = puantaj_oku(_xlsx(tmp_path))
    assert [s["ad"] for s in r["sayfalar"]] == ["1-15 ARALIK", "16-31 ARALIK"]
    assert r["sayfalar"][0]["excelToplamKurus"] == 675000
    assert len(r["satirlar"]) == 3  # TOPLAM satırı ve "Notlar" sayfası atlanır
    ilk = r["satirlar"][0]
    assert ilk["ad"] == "Personel A" and ilk["yer"] == "Yer Bir"  # boşluklar sadeleşir
    assert (ilk["tarih"], ilk["giris"], ilk["cikis"]) == ("2026-12-01", "08:30", "18:00")
    son = r["satirlar"][2]
    assert son["mesaiSaat"] == 4 and son["cikis"] == "22:00" and son["excelTutarKurus"] == 420000


def test_puantaj_oku_basliksiz_dosya_hata(tmp_path):
    wb = Workbook()
    wb.active.append(["a", "b"])
    yol = tmp_path / "x.xlsx"
    wb.save(yol)
    with pytest.raises(ValueError, match="Puantaj sayfası"):
        puantaj_oku(str(yol))


SGK = """
Yıl - Ay                            :  2026/10
Belge Çeşidi                        :  02
İşyeri Sicil No                     :   1234567890123456789012-26/000
İşyeri Ünvanı                       :   ÖRNEK TAŞERON LTD

Sno     S.Güvenlik No          Adı             Soyadı           İlkSoyadı           Ücret           İkramiye     Gün   Eksik  UÇG   Ggün  Çgün  İÇN   EGN      Meslek Kod
   1    11111111110     PERSONEL          A                                       35.879,55         1.541,11 24     7     0      0     0    00    07        9333.01
   2    11111111111     PERSONEL B        KAYA                                          0,00             0,00  0    15     0      0   1510   03    06        9333.01
  10    11111111112     PERSONEL          C                                         1.101,00             0,00  1    30     0   2610      0   00    07        9333.01
"""


def test_sgk_metin_coz():
    r = sgk_metin_coz(SGK)
    assert (r["donem"], r["belgeCesidi"], r["isyeriSicil"]) == ("2026-10", "02", "1234567890123456789012-26/000")
    assert len(r["satirlar"]) == 3
    a, b, c = r["satirlar"]
    assert (a["tc"], a["ad"], a["soyad"], a["ucretKurus"], a["ikramiyeKurus"], a["primGun"], a["eksikGun"]) == (
        "11111111110", "PERSONEL", "A", 3587955, 154111, 24, 7)
    assert b["ad"] == "PERSONEL B" and b["cikisGg"] == 1510 and b["cikisNedeni"] == "03" and b["primGun"] == 0
    assert c["girisGg"] == 2610 and c["primGun"] == 1 and c["sno"] == 10


FATURA = """Fatura Numarası
AB12026000000001
Fatura Tarihi
15.12.2026
– 16:59:57
Sayın
ÖRNEK MÜŞTERİ A.Ş.
Mal Hizmet Toplam Tutarı
183.850,14 TL
Hesaplanan KDV GERÇEK (%20.0)
36.770,03 TL
Hesaplanan KDV Tevkifat (%90)
33.093,03 TL
Ödenecek Tutar
187.527,14 TL
"""


def test_fatura_metin_coz():
    r = fatura_metin_coz(FATURA)
    assert r["faturaNo"] == "AB12026000000001" and r["tarih"] == "2026-12-15"
    assert r["alici"] == "ÖRNEK MÜŞTERİ A.Ş."
    assert (r["matrahKurus"], r["kdvKurus"], r["tevkifatKurus"], r["odenecekKurus"]) == (18385014, 3677003, 3309303, 18752714)
    assert r["kdvOrani"] == 20.0 and r["tevkifatYuzde"] == 90

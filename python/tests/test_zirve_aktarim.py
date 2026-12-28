"""Zirve Excel aktarım önizlemesi: sentetik çalışma kitabıyla (kişisel veri yok) + altın küme ölçümü."""
import datetime as dt
from pathlib import Path

import pytest

from bordro.zirve_aktarim import GEREKLI_SUTUNLAR, excel_satirlari, onizle

SUTUNLAR = list(GEREKLI_SUTUNLAR) + ["İşten Çık.Tar.", "Cinsiyeti", "Kanun No", "Sigorta Matrahı", "İşv.Sgk İstis.",
                                     "A.Ü. Ver. İstis.", "Vergi İnd.", "Departman (grup)", "Personelin Ücreti",
                                     "Personele Otomatik Bes Uygulansın Mı? (e/h):", "Bes Kesinti Oranı (%) :"]


def satir(donem, tc, devir, matrah, au, cikis=None, sube=1, grup="NORMAL", cins="Kadın", bes="H", bes_oran=None):
    d = dict.fromkeys(SUTUNLAR)
    d.update({"Dönem": dt.datetime(*donem, 1), "Adı Soyadı": "Ayşe Nur Deneme", "Tc Kimlik No": tc,
              "İşe Giriş Tar.": dt.datetime(2024, 3, 1), "Personel Grubu": grup, "Ücret": 30000.5, "Ücret Ş.": "AYLIK",
              "Tahak.Şekli": "NET", "Devir V.Matrahı": devir, "A.Ü. Devir V.Matrahı": au, "Gelir Ver.Matrahı": matrah,
              "Şube Kodu": sube, "İşten Çık.Tar.": cikis, "Cinsiyeti": cins, "Kanun No": 5510, "Sigorta Matrahı": 40000.0,
              "İşv.Sgk İstis.": 2000.0, "A.Ü. Ver. İstis.": 100.0, "Vergi İnd.": 0, "Personelin Ücreti": "Diğer",
              "Personele Otomatik Bes Uygulansın Mı? (e/h):": bes, "Bes Kesinti Oranı (%) :": bes_oran})
    return d


def kitap(tmp_path: Path, satirlar) -> Path:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.append(SUTUNLAR)
    for s in satirlar:
        ws.append([s[k] for k in SUTUNLAR])
    yol = tmp_path / "zirve.xlsx"
    wb.save(yol)
    return yol


def test_es_zamanli_subeler_ve_engelli_orani():
    a = satir((2026, 11), 10000000146, 50000, 25000, 20000, sube=1)
    b = dict(a, **{"Şube Kodu": 2, "Kanun No": 14857, "İşv.Sgk İstis.": 7184.03})
    sonuc = onizle([a, b])
    assert {x["sube_kod"] for x in sonuc["personeller"] if x["cokluSube"]} == {"1", "2"}
    assert not sonuc["subeler"][1]["oranTespit"]


def test_onizleme_devir_ve_kart(tmp_path):
    yol = kitap(tmp_path, [
        satir((2026, 9), 10000000146, 300000.0, 34000.0, 224604.0),
        satir((2026, 10), 10000000146, 334000.0, 35000.10, 252679.5),
        satir((2026, 8), 20000000000, 100.0, 50.0, 0, cikis=dt.datetime(2026, 8, 15), sube=7, cins="ERKEK"),
    ])
    r = onizle(excel_satirlari(yol))
    assert (r["sonDonem"], r["baslangic"], r["satirSayisi"]) == ("2026-10", "2026-11", 3)
    a, b = r["personeller"]  # aktifler önce
    assert (a["ad"], a["soyad"], a["cinsiyet"], a["ucret_kurus"]) == ("Ayşe Nur", "Deneme", "K", 3000050)
    assert a["aktarim_devir_kurus"] == 36900010 and a["devir_kaynagi"] == "2026-10"
    assert a["aktarim_au_devir_kurus"] == 28075500  # 252.679,50 + 28.075,50
    assert b["isten_cikis"] == "2026-08-15" and b["cinsiyet"] == "E" and b["sube_kod"] == "7"
    assert b["aktarim_devir_kurus"] == 15000  # Ağustos satırından, ara ay olsa da yıl içi kümülatif
    assert [s["isveren_istisna_orani"] for s in r["subeler"]] == ["0.05", "0.05"]


def test_cikis_tarihi_onceki_satirdan_okunur():
    """Zirve çıkışı her satıra yazmaz: son satırda boşsa aynı girişli dönemin başka satırındaki çıkış alınır; sonraki aylarda satır varsa yok sayılır."""
    ek = {"İşten Çıkış Nedeni": "22"}
    a = dict(satir((2026, 6), 10000000146, 50000, 25000, 0, cikis=dt.datetime(2026, 6, 30)), **ek)
    b = satir((2026, 12), 20000000000, 1, 1, 0)       # dosyanın son ayında, çıkışsız
    c = satir((2026, 12), 10000000146, 1, 1, 0)       # çıkış satırından sonraki ay da var → çıkış yok sayılır
    sonuc = onizle([a, b, c])
    kisi = {p["tc_kimlik_no"]: p for p in sonuc["personeller"]}
    assert kisi["10000000146"]["isten_cikis"] is None
    assert any("çıkış yok sayıldı" in u for u in kisi["10000000146"]["uyarilar"])
    d = dict(satir((2026, 11), 30000000000, 1, 1, 0, cikis=dt.datetime(2026, 11, 30)), **ek)
    e = satir((2026, 12), 40000000000, 1, 1, 0)
    k2 = {p["tc_kimlik_no"]: p for p in onizle([d, e])["personeller"]}["30000000000"]
    assert (k2["isten_cikis"], k2["cikis_nedeni"]) == ("2026-11-30", "22")


def test_bes_alanlari(tmp_path):
    yol = kitap(tmp_path, [
        satir((2026, 10), 10000000146, 0, 0, 0, bes="E", bes_oran=10.0),
        satir((2026, 10), 20000000000, 0, 0, 0, bes="E", bes_oran=1535.0),
        satir((2026, 10), 30000000000, 0, 0, 0),
    ])
    k = {p["tc_kimlik_no"]: p for p in onizle(excel_satirlari(yol))["personeller"]}
    a, b, c = k["10000000146"], k["20000000000"], k["30000000000"]
    assert (a["bes_uygula"], a["bes_sekli"], a["bes_orani"]) == (True, "ORAN", "10")
    assert (b["bes_uygula"], b["bes_sekli"], b["bes_orani"]) == (True, None, None) and "BES" in b["uyarilar"][0]
    assert (c["bes_uygula"], c["bes_sekli"]) == (False, None)


def test_ocak_baslangici_sifir(tmp_path):
    yol = kitap(tmp_path, [satir((2026, 12), 10000000146, 900000.0, 40000.0, 300000.0)])
    p = onizle(excel_satirlari(yol))["personeller"][0]
    assert onizle(excel_satirlari(yol))["baslangic"] == "2027-01"
    assert (p["aktarim_devir_kurus"], p["aktarim_au_devir_kurus"], p["devir_kaynagi"]) == (0, 0, None)


def test_zirve_disi_excel_reddedilir(tmp_path):
    from openpyxl import Workbook
    wb = Workbook()
    wb.active.append(["A", "B"])
    wb.save(tmp_path / "x.xlsx")
    with pytest.raises(ValueError, match="eksik sütunlar"):
        excel_satirlari(tmp_path / "x.xlsx")


def test_esnek_sutun_eslestirme_sayfa_baslik_ayri_ad_ve_toplam_satiri(tmp_path):
    from openpyxl import Workbook
    from bordro.zirve_aktarim import eslesmeden_satirlar, ham_excel_oku, karsilastirma_verisi, onizle

    wb = Workbook()
    ws0 = wb.active
    ws0.title = "Özet"
    ws0.append(["Bilgi"])

    ws = wb.create_sheet("Bordro Verisi")
    ws.append(["Firma Raporu"])
    ws.append([])
    basliklar = [
        "Bordro Ayı", "Kimlik", "Ad", "Soyad", "Başlama Tarihi",
        "İşyeri", "Mağaza", "Net Maaş", "Kümülatif GV", "Kanun",
    ]
    ws.append(basliklar)
    ws.append([
        "10.2026", "10000000146", "Zeynep", "Deneme", dt.datetime(2024, 5, 1),
        "01", "KT15 İZMİR", "30.000,50", "125.400,25", "14857",
    ])
    ws.append(["Toplam", None, None, None, None, None, None, "30.000,50", "125.400,25", None])
    yol = tmp_path / "esnek.xlsx"
    wb.save(yol)

    ham = ham_excel_oku(yol, sayfa="Bordro Verisi", baslik_satiri=3)
    assert ham["basliklar"] == basliklar
    assert ham["sayfa"] == "Bordro Verisi"
    assert ham["baslikSatiri"] == 3
    assert len(ham["ornekler"][7]) == 1 and ham["ornekler"][7][0] == "30.000,50"

    eslesme = {
        "donem": {"sutun": 0},
        "tc_kimlik_no": {"sutun": 1},
        "ad": {"sutun": 2},
        "soyad": {"sutun": 3},
        "ise_giris": {"sutun": 4},
        "sube_kod": {"sutun": 5},
        "lokasyon": {"sutun": 6},
        "ucret": {"sutun": 7},
        "devir_matrah": {"sutun": 8},
        "kanun_no": {"sutun": 9},
        "ucret_sekli": {"sabit": "AYLIK"},
        "tahakkuk_sekli": {"sabit": "NET"},
        "grup": {"sabit": "NORMAL"},
    }
    satirlar, ek_uyarilar = eslesmeden_satirlar(ham, eslesme, mod="aktarim")
    assert len(satirlar) == 1
    assert any("atlandı" in u for u in ek_uyarilar)

    r = onizle(satirlar, eslesen_alanlar=sorted(eslesme.keys()), ek_uyarilar=ek_uyarilar)
    assert r["donemler"] == ["2026-10"]
    assert r["baslangic"] == "2026-11"
    kisi = r["personeller"][0]
    assert (kisi["ad"], kisi["soyad"], kisi["kanun_no"]) == ("Zeynep", "Deneme", "14857")
    assert (kisi["ucret_kurus"], kisi["aktarim_devir_kurus"]) == (3000050, 12540025)
    assert kisi["lokasyon_kod"] == "KT15 İZMİR"
    assert kisi["eslesen_alanlar"] == sorted(eslesme.keys())

    # Aynı mekanizma karşılaştırma verisi için de dönem/TC/ücret/devir üretir
    ks = karsilastirma_verisi(satirlar, ek_uyarilar=ek_uyarilar)
    assert ks["donemler"] == ["2026-10"]
    assert ks["satirlar"][0]["tc"] == "10000000146"
    assert ks["satirlar"][0]["ucret"] == 3000050
    assert ks["satirlar"][0]["devir"] == 12540025


def test_aktarim_eslestirme_onceki_donem_tesvik_primi_ucrete_karismaz(tmp_path):
    """Sütun eşleştirme modunda önceki dönemin ay_ucreti hesaplanırken Teşvik Primi vb. ek ödemeler ücrete dahil edilmez."""
    from openpyxl import Workbook
    from bordro.zirve_aktarim import eslesmeden_satirlar, ham_excel_oku, onizle

    wb = Workbook()
    ws = wb.active
    basliklar = [
        "Dönem", "Adı Soyadı", "Tc Kimlik No", "İşe Giriş Tar.", "İşten Çık.Tar.",
        "Personel Grubu", "Ücret", "Ücret Ş.", "Tahak.Şekli", "Şube Kodu",
        "Prim Günü", "Net Ücret", "Teşvik Primi", "Devir V.Matrahı", "A.Ü. Devir V.Matrahı", "Gelir Ver.Matrahı",
    ]
    ws.append(basliklar)
    # Önceki çalışma dönemi son ayı (2026-07): 40.000 TL maaş + 45.090 TL Teşvik Primi = 85.090 TL Net Ücret
    ws.append([
        dt.datetime(2026, 7, 1), "Örnek Personel", 10000000146,
        dt.datetime(2025, 7, 1), dt.datetime(2026, 7, 31),
        "EMEKLİ", 40000, "AYLIK", "NET", 1,
        30, 85090, 45090, 100000, 100000, 50000,
    ])
    # Sonraki çalışma dönemi (2026-10): 40.000 TL maaş
    ws.append([
        dt.datetime(2026, 10, 1), "Örnek Personel", 10000000146,
        dt.datetime(2026, 10, 1), None,
        "EMEKLİ", 40000, "AYLIK", "NET", 1,
        30, 40000, 0, 200000, 200000, 30000,
    ])
    yol = tmp_path / "tesvik.xlsx"
    wb.save(yol)

    ham = ham_excel_oku(yol)
    eslesme = {
        "donem": {"sutun": 0},
        "ad_soyad": {"sutun": 1},
        "tc_kimlik_no": {"sutun": 2},
        "ise_giris": {"sutun": 3},
        "isten_cikis": {"sutun": 4},
        "grup": {"sutun": 5},
        "ucret": {"sutun": 6},
        "ucret_sekli": {"sutun": 7},
        "tahakkuk_sekli": {"sutun": 8},
        "sube_kod": {"sutun": 9},
        "prim_gunu": {"sutun": 10},
        "net_ucret": {"sutun": 11},
        # Teşvik Primi (sütun 12) aktarım eşleştirmesinde seçili olmasa bile ay_ucreti hesabı için taşınmalı
        "devir_matrah": {"sutun": 13},
        "au_devir_matrah": {"sutun": 14},
        "gv_matrahi": {"sutun": 15},
    }
    satirlar, ek_uyarilar = eslesmeden_satirlar(ham, eslesme, mod="aktarim")
    r = onizle(satirlar, eslesen_alanlar=sorted(eslesme.keys()), ek_uyarilar=ek_uyarilar)
    onceki = r["personeller"][0]["onceki_donemler"]
    assert len(onceki) == 1
    assert onceki[0]["ucret_kurus"] == 4000000


def test_baslangic_ayi_acilis_devri_ve_sube_oran_tespit(tmp_path):
    """Başlangıç ayı Excel'in ilk ayıysa (ör. 2025-11) açılış devri o ayın satırından alınır ve oranTespit ayarlanır."""
    yol = kitap(tmp_path, [
        satir((2025, 11), 10000000146, 250000.50, 30000.0, 180000.25, sube=5),
        satir((2025, 12), 10000000146, 280000.50, 32000.0, 202104.92, sube=5),
    ])
    r = onizle(excel_satirlari(yol), "2025-11")
    p = r["personeller"][0]
    assert p["aktarim_devir_kurus"] == 25000050
    assert p["aktarim_au_devir_kurus"] == 18000025
    assert p["devir_kaynagi"] == "2025-11"
    assert r["subeler"][0]["oranTespit"] is True


EXCEL = Path(__file__).resolve().parents[2] / "data" / "TZ2026.xlsx"


@pytest.mark.golden
@pytest.mark.skipif(not EXCEL.exists(), reason="altın veri yok")
def test_altin_devir_ekim():
    """Eylül'e kadarki satırlardan Ekim devri hesaplanır, Excel'in Ekim devriyle karşılaştırılır."""
    from bordro.zirve_aktarim import _donem, _tc
    from bordro.zirve_excel import sayi
    satirlar = excel_satirlari(EXCEL)
    r = onizle(satirlar, "2026-10")
    ekim = {_tc(s["Tc Kimlik No"]): s for s in satirlar if _donem(s["Dönem"]) == "2026-10"}
    n = ok = au = 0
    for p in r["personeller"]:
        s = ekim.get(p["tc_kimlik_no"])
        if not s or p["devir_kaynagi"] is None:
            continue
        n += 1
        ok += p["aktarim_devir_kurus"] == int(sayi(s["Devir V.Matrahı"]) * 100)
        au += p["aktarim_au_devir_kurus"] == int(sayi(s["A.Ü. Devir V.Matrahı"]) * 100)
    assert n > 600 and ok / n >= 0.98 and au / n >= 0.99

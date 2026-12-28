"""Birim testleri: elle doğrulanmış vakalar ve kural davranışları (veri dosyası gerektirmez)."""
from datetime import date

import pytest

from bordro import BordroGirdi, D, Odeme, gelir_vergisi, hesapla, kidem_tavani, parametre, r2

P26 = parametre(2026, 1)


def vaka1(**degisiklik):
    """Vaka 1 (docs/bordro-kurallari.md): Kasım 2026, NET 28.076 + net Kasa Tazminatı 3.500 (SGK'sız)."""
    alanlar = dict(
        yil=2026, ay=11, ucret=D(28076), devir_matrah=D("468777.79"), au_devir_matrah=D("280755.00"),
        odemeler=(Odeme("KASA TAZMİNATI", D(3500), sgk_li=False),), isveren_istisna_orani=D("0.02"),
    )
    alanlar.update(degisiklik)
    return hesapla(BordroGirdi(**alanlar))


# ---------- yuvarlama ve parametreler ----------

def test_r2_round_half_up():
    assert r2(D("0.005")) == D("0.01")
    assert r2(D("2.675")) == D("2.68")      # float'ta 2.67 çıkar
    assert r2(2.675) == D("2.68")            # float girdi metin üzerinden çevrilir


def test_parametre_tarih_bazli():
    assert parametre(2026, 11).asgari_brut == D("33030.00")
    assert parametre(2025, 12).sgk_tavan == D("195041.40")
    assert parametre(2026, 1).baslangic == date(2026, 1, 1)
    with pytest.raises(LookupError):
        parametre(2024, 12)


def test_kidem_tavani_donemsel():
    assert kidem_tavani(2026, 3) == D("64948.77")
    assert kidem_tavani(2026, 11) == D("73729.87")


# ---------- vergi ----------

def test_vergi_dilim_gecisli():
    assert gelir_vergisi(0, 190000, P26.gv_dilimleri) == D("28500.00")
    # 189.000 devirle 2.000 matrah: 1.000 x %15 + 1.000 x %20
    assert gelir_vergisi(189000, 2000, P26.gv_dilimleri) == D("350.00")
    assert gelir_vergisi(1000, 0, P26.gv_dilimleri) == 0


# ---------- Vaka 1 (Zirve çıktısı birebir) ----------

def test_vaka1_birebir_kalemler():
    s = vaka1()
    assert s.aylik_brut == D("36237.29")
    assert s.sgk_matrahi == D("36237.29")
    assert s.isci_sgk == D("5073.22")
    assert s.isci_issizlik == D("362.37")
    assert s.odenecek_gv == D("4009.48")
    assert s.isveren_sgk == D("7881.61")
    assert s.isveren_issizlik == D("724.75")
    assert s.isveren_istisna == D("724.75")
    assert s.toplam_sgk_primi == D("14041.95")
    assert s.net_odenecek_sgk_primi == D("13317.20")


def test_vaka1_bilinen_kurus_farki():
    """AÇIK nokta 6: Zirve Kasa brütü 4.844,90, motor 4.844,89 (±0,01 kabul)."""
    s = vaka1()
    kasa = s.kalemler[0]
    assert kasa.ad == "KASA TAZMİNATI" and not kasa.sgk_li
    assert abs(kasa.brut - D("4844.90")) <= D("0.01")
    assert abs(s.brut_toplam - D("41082.19")) <= D("0.01")
    assert abs(s.gv_matrahi - D("35646.60")) <= D("0.01")
    assert abs(s.damga - D("61.11")) <= D("0.01")
    assert abs(s.net_odenecek - D("31576.00")) <= D("0.01")
    assert abs(s.toplam_maliyet - D("48963.80")) <= D("0.01")


def test_toplam_maliyet_yuzde5_istisna():
    """Maliyet = brüt + işveren SGK + işveren işsizlik − istisna (Vaka 1'de işsizlik = istisna olduğundan fark görünmez)."""
    s = hesapla(BordroGirdi(yil=2026, ay=12, ucret=D("89954.81"), tahakkuk_sekli="BRÜT", isveren_istisna_orani=D("0.05")))
    assert (s.isveren_sgk, s.isveren_issizlik, s.isveren_istisna) == (D("19565.17"), D("1799.10"), D("4497.74"))
    assert s.toplam_maliyet == D("106821.34")


def test_mutabakat_tahakkuk_odenecekler():
    s = vaka1()
    assert abs(s.tahakkuk_toplami - s.odenecekler_toplami) <= D("0.01")


def test_kumulatif_guncelleme():
    s = vaka1()
    assert s.devir_matrah_sonra == D("468777.79") + s.gv_matrahi
    assert s.au_devir_matrah_sonra == D("280755.00") + D("28075.50")


def test_prim_gunu_sifir_au_devir_artmaz():
    """Zirve: hiç günü olmayan ayda A.Ü. matrahı artmaz (GV devri de değişmez)."""
    s = vaka1(prim_gunu=0, odemeler=(), ucret=D(0))
    assert s.au_devir_matrah_sonra == D("280755.00")
    assert s.devir_matrah_sonra == D("468777.79")


# ---------- kural davranışları ----------

def test_net_hedefi_tutar():
    s = hesapla(BordroGirdi(2026, 3, D(45000), devir_matrah=D(100000), au_devir_matrah=D("56151")))
    assert abs(s.net_odenecek - D(45000)) <= D("0.02")


def test_eksik_gun_hedef_net_orantili():
    """Eksik gün: hedef net = ücret x gün/30, brüt yeniden çözülür (tam brüt x gün/30 DEĞİL)."""
    tam = hesapla(BordroGirdi(2026, 3, D(40000)))
    eksik = hesapla(BordroGirdi(2026, 3, D(40000), prim_gunu=20))
    assert abs(eksik.net_odenecek - D(40000) * 20 / 30) <= D("0.02")
    assert eksik.aylik_brut != r2(tam.aylik_brut * 20 / 30)


def test_emekli_issizlik_yok():
    s = hesapla(BordroGirdi(2026, 5, D(30182), grup="EMEKLİ", devir_matrah=D(120000), au_devir_matrah=D(112302)))
    assert s.isci_issizlik == 0 and s.isveren_issizlik == 0
    assert s.isci_sgk == r2(s.sgk_matrahi * D("0.075"))
    assert s.isveren_sgk == r2(s.sgk_matrahi * D("0.2475"))


def test_engelli_indirim_brutlestirmede_yok_sayilir():
    """Engelli: brüt normal personelle aynı çözülür, indirim yalnız GV matrahında -> net, ücretten yüksek."""
    normal = hesapla(BordroGirdi(2026, 2, D(40000)))
    engelli = hesapla(BordroGirdi(2026, 2, D(40000), grup="ENGELLİ", engelli_derece=3))
    assert engelli.aylik_brut == normal.aylik_brut
    assert engelli.vergi_indirimi == D(3000)
    assert engelli.net_odenecek > D(40000)


def test_sgk_tavani_gunluk():
    s = hesapla(BordroGirdi(2026, 4, D(400000), prim_gunu=15))
    assert s.sgk_matrahi == D("297270.00") * 15 / 30


def test_fazla_mesai_net():
    s = hesapla(BordroGirdi(2026, 6, D(40000), fm1_saat=D(10), fm2_saat=D(5)))
    assert [(k.ad, k.net) for k in s.kalemler] == [("F.MESAİ 1", D("2666.67")), ("F.MESAİ 2", D("888.89"))]
    assert s.fazla_mesai_brut == sum(k.brut for k in s.kalemler)


def test_odeme_sirasi_uygulanir():
    """Verilen sıra ne olursa olsun Zirve sırası (ALACAK İZİN ... YOL ÜCRETİ) kullanılır."""
    a = Odeme("YOL ÜCRETİ", D(1000))
    b = Odeme("EK ÖDEME", D(2000))
    s1 = hesapla(BordroGirdi(2026, 6, D(40000), odemeler=(a, b)))
    s2 = hesapla(BordroGirdi(2026, 6, D(40000), odemeler=(b, a)))
    assert [k.ad for k in s1.kalemler] == ["EK ÖDEME", "YOL ÜCRETİ"]
    assert s1 == s2


def test_sgksiz_odeme_sgk_matrahina_girmez():
    s = vaka1()
    assert s.sgk_matrahi == s.aylik_brut
    assert s.brut_toplam == s.aylik_brut + s.kalemler[0].brut


def test_brut_odeme_brutlestirilmez():
    s = hesapla(BordroGirdi(2026, 6, D(40000), odemeler=(Odeme("İKRAMİYE", D("5000.00"), brut_mu=True),)))
    assert s.kalemler[0].brut == D("5000.00")


def test_asgari_istisna_kapatilabilir():
    s = hesapla(BordroGirdi(2026, 6, D(40000), asgari_istisna_uygula=False))
    assert s.asgari_istisna == 0
    assert abs(s.net_odenecek - D(40000)) <= D("0.02")


def test_gvsiz_odeme_gv_matrahina_girmez_net_tutar_korunur():
    temel = vaka1(odemeler=())
    r = vaka1(odemeler=(Odeme("YEMEK ÜCRETİ", D(2000), gv_li=False),))
    k = r.kalemler[0]
    assert (k.gv_li, k.sgk_li) == (False, True)
    # SGK'lı ama GV'siz: GV matrahı = brüt - kalem brütü - SGK - işsizlik
    assert r.gv_matrahi == r.brut_toplam - k.brut - r.isci_sgk - r.isci_issizlik
    assert abs(r.net_odenecek - temel.net_odenecek - D(2000)) <= D("0.01")
    # GV'siz kalem GV'li olandan daha az brüt gerektirir
    assert k.brut < vaka1(odemeler=(Odeme("YEMEK ÜCRETİ", D(2000)),)).kalemler[0].brut


def test_damgasiz_ve_tamamen_istisna_odeme():
    temel = vaka1(odemeler=())
    r = vaka1(odemeler=(Odeme("YOL ÜCRETİ", D(1500), sgk_li=False, gv_li=False, damga_li=False),))
    # SGK, GV ve damga dışı net ödeme brütleştirilmez gibi davranır: brüt = net
    assert r.kalemler[0].brut == D("1500.00")
    assert (r.damga, r.gv_matrahi, r.sgk_matrahi) == (temel.damga, temel.gv_matrahi, temel.sgk_matrahi)
    assert r.net_odenecek == temel.net_odenecek + D(1500)


def test_matrah_indiren_kesinti():
    temel = vaka1(odemeler=(), sair_kesinti=D(1000))
    r = vaka1(odemeler=(), sair_kesinti=D(1000), gv_matrah_indirimi=D(1000), damga_matrah_indirimi=D(1000))
    assert r.aylik_brut == temel.aylik_brut              # brütleştirme kesintiden etkilenmez
    assert r.gv_matrahi == temel.gv_matrahi - D(1000)
    assert r.damga == temel.damga - r2(D(1000) * P26.damga_orani)
    assert r.net_odenecek > temel.net_odenecek           # vergi tasarrufu nete yansır
    s = vaka1(odemeler=(), sgk_matrah_indirimi=D(1000))
    assert s.sgk_matrahi == vaka1(odemeler=()).sgk_matrahi - D(1000)


def test_bes_kesintisi():
    from decimal import Decimal as Dec

    from bordro.bes import bes_kesintisi
    assert bes_kesintisi(Dec("82193.71")) == Dec("2465.00")          # %3, kuruş atılır
    assert bes_kesintisi(Dec("297270"), oran=Dec("10")) == Dec("29727.00")
    assert bes_kesintisi(Dec("50000"), oran=Dec("2")) == Dec("1500.00")  # %3'ten az olamaz
    assert bes_kesintisi(Dec("241617.81"), tutar=Dec("7300")) == Dec("7300.00")
    assert bes_kesintisi(Dec("241617.81"), tutar=Dec("5000")) == Dec("7248.00")  # tutar %3'ün altında
    assert bes_kesintisi(Dec("0")) == Dec("0")


# ---------- teşvikler, gruplar, kısmi istisnalar (Faz 6) ----------

def test_tesvik_kanunlari():
    from bordro.hesap import isveren_istisnasi
    p, o = P26, P26.gruplar["ENGELLİ"]
    g = BordroGirdi(yil=2026, ay=3, ucret=D(50000), isveren_istisna_orani=D("0.02"), kanun_no="14857")
    m = D(100000)
    isv = r2(m * o.isveren_sgk)
    assert isveren_istisnasi(g, p, o, m, isv) == D("7184.03") + r2((m - D(33030)) * D("0.02"))
    for k, beklenen in (("06111", isv), ("04447", isv), ("05746", r2(isv / 2)), ("05510", D(2000)), ("", D(2000))):
        assert isveren_istisnasi(BordroGirdi(yil=2026, ay=3, ucret=D(1), isveren_istisna_orani=D("0.02"), kanun_no=k),
                                 p, o, m, isv) == beklenen
    # emekli (SGDP): istisna yok
    r = vaka1(grup="EMEKLİ")
    assert r.isveren_istisna == 0


def test_kapici_gv_ve_damga_yok():
    r = vaka1(grup="KAPICI", odemeler=())
    assert r.gelir_vergisi == r.damga == r.asgari_istisna == 0
    assert r.net_odenecek == D(28076)
    assert r.isci_sgk == r2(r.sgk_matrahi * D("0.14"))


def test_cirak_sabit_matrah():
    r = vaka1(grup="ÇIRAK", odemeler=(), ucret=D(16515), prim_gunu=30)
    assert r.sgk_matrahi == D("16515.00") and r.isci_sgk == 0 and r.gelir_vergisi == 0
    assert r.isveren_sgk == r2(D("16515") * D("0.04")) and r.isveren_istisna == 0
    assert r.net_odenecek == D(16515)  # damga hariç net = brüt - damga
    assert r.aylik_brut - r.damga == D(16515)


def test_yemek_kismi_istisna():
    from bordro.parametreler import istisna_limiti
    lim = istisna_limiti("YEMEK", 2026, 3, is_gunu=22)
    assert (lim.gv, lim.sgk) == (D(6600), D(3476))
    assert istisna_limiti("YEMEK", 2026, 6, is_gunu=22).sgk == D(6600)
    o = Odeme("YEMEK ÜCRETİ", D(8000), sgk_istisna=lim.sgk, gv_istisna=lim.gv, damga_istisna=lim.damga)
    r = vaka1(odemeler=(o,))
    k = r.kalemler[0]
    assert k.gv_disi == D(6600) and k.sgk_disi == D(3476) and k.damga_disi == D(6600)
    # istisna içindeki kısım brüt = net; ayın neti tutarı korur
    taban = vaka1(odemeler=())
    assert abs(r.net_odenecek - taban.net_odenecek - D(8000)) <= D("0.02")  # dilim başına kuruş yuvarlaması
    assert k.brut > D(8000)
    # tamamı istisna içindeyse brüt = net
    r = vaka1(odemeler=(Odeme("YEMEK ÜCRETİ", D(3000), sgk_istisna=lim.sgk, gv_istisna=lim.gv, damga_istisna=lim.damga),))
    assert r.kalemler[0].brut == D(3000)


def test_resmi_tutarlar_2025_dilimi_ve_temmuz_2026_yardimlari():
    from bordro.parametreler import istisna_limiti, parametre
    # 329 Seri No.lu GVGT, ücret tarifesi
    assert [ust for ust, _ in parametre(2025, 12).gv_dilimleri][:4] == [D(158000), D(330000), D(1200000), D(4300000)]
    # Memur katsayısı 1,575512 (Temmuz–Aralık 2026)
    assert istisna_limiti("ÇOCUK", 2026, 6, cocuk=2, cocuk_0_6=1).gv == D("346.97") + D("693.94")
    assert istisna_limiti("ÇOCUK", 2026, 7, cocuk=2, cocuk_0_6=1).gv == D("393.88") + D("787.76")
    assert istisna_limiti("AİLE", 2026, 11, evli=True).gv == D("3581.14")
    # SGK istisnaları asgari ücrete bağlıdır, Temmuz'da değişmez
    assert istisna_limiti("AİLE", 2026, 11, evli=True).sgk == D("3303.00")
    assert istisna_limiti("YEMEK", 2026, 11, is_gunu=1).sgk == D(300)


def test_cocuk_aile_saglik_limitleri():
    from bordro.parametreler import istisna_limiti
    c = istisna_limiti("ÇOCUK", 2026, 3, cocuk=3, cocuk_0_6=1)
    assert c.sgk == D("1321.20") and c.gv == D("346.97") * 2 + D("693.94")
    assert istisna_limiti("AİLE", 2026, 3, evli=False).sgk == 0
    assert istisna_limiti("AİLE", 2026, 3, evli=True).sgk == D("3303.00")
    s = istisna_limiti("SAĞLIK", 2026, 3)
    assert s.sgk == D("9909.000") and s.gv is None and s.damga is None
    r = vaka1(odemeler=(Odeme("ÖZEL SAĞLIK", D(2000), sgk_istisna=s.sgk, gv_istisna_maas_orani=s.gv_maas_orani),))
    k = r.kalemler[0]
    assert k.sgk_disi == k.brut and k.gv_disi > 0 and k.damga_disi == 0


def test_icra_nafaka():
    from bordro.icra import IcraDosyasi as I, icra_kesintileri
    # nafaka önce, haciz 1/4 tam TL, sıra: ilk dosya bitmeden ikinci kesilmez
    r = icra_kesintileri(D("30001.99"), [I("h2", "HACİZ", 2), I("h1", "HACİZ", 1, kalan=D(100000)), I("n", "NAFAKA", aylik_tutar=D(3000))])
    assert r == {"n": D(3000), "h1": D(7500)}
    # ilk dosya ay içinde biterse kalan pay ikinciye geçer
    r = icra_kesintileri(D(30000), [I("h1", "HACİZ", 1, kalan=D(2000)), I("h2", "HACİZ", 2)])
    assert r == {"h1": D(2000), "h2": D(5500)}
    # sabit aylık tutar ve biten dosya
    assert icra_kesintileri(D(30000), [I("h", "HACİZ", aylik_tutar=D(5000))]) == {"h": D(5000)}
    assert icra_kesintileri(D(30000), [I("h", "HACİZ", kalan=D(0))]) == {}


def test_brut_tahakkuk_fazla_mesai():
    r = hesapla(BordroGirdi(yil=2026, ay=3, ucret=D(45000), tahakkuk_sekli="BRÜT", fm1_saat=D(10)))
    assert r.aylik_brut == D(45000)
    k = r.kalemler[0]
    assert k.brut == r2(D(45000) / 225 * 10 * D("1.5")) and D(0) < k.net < k.brut


# ---------- işten çıkış (Faz 7) ----------

def test_hizmet_suresi_ve_ihbar():
    from bordro.cikis import hizmet_suresi, ihbar_gunu
    s = hizmet_suresi(date(2020, 1, 1), date(2026, 12, 31))
    assert (s.yil, s.ay, s.gun) == (7, 0, 0)
    s = hizmet_suresi(date(2024, 3, 15), date(2026, 5, 10))
    assert (s.yil, s.ay, s.gun) == (2, 1, 26)
    assert ihbar_gunu(hizmet_suresi(date(2026, 1, 1), date(2026, 5, 31))) == 14
    assert ihbar_gunu(hizmet_suresi(date(2025, 1, 1), date(2026, 5, 31))) == 28
    assert ihbar_gunu(s) == 42
    assert ihbar_gunu(hizmet_suresi(date(2020, 1, 1), date(2026, 5, 31))) == 56


def test_kidem_tavan_ve_damga():
    from bordro.cikis import ihbar_tazminati, izin_ucreti, kidem_tazminati
    k = kidem_tazminati(date(2024, 3, 15), date(2026, 5, 10), D(50000))
    assert k.esas_ucret == D(50000) and k.tavan == D("64948.77")
    assert k.brut == r2(D(50000) * 2 + D(50000) / 12 + D(50000) * 26 / 365)
    assert k.damga == r2(k.brut * D("0.00759")) and k.net == k.brut - k.damga
    k = kidem_tazminati(date(2020, 1, 1), date(2026, 7, 31), D(100000))
    assert k.esas_ucret == D("73729.87")
    assert ihbar_tazminati(k.sure, D(60000)) == (56, D(112000))
    assert izin_ucreti(D(30000), D("7.5")) == D(7500)

"""Kurgusal girdilerle net/brüt çözümü ve damga yuvarlama sözleşmesi."""
from dataclasses import replace
import json
from pathlib import Path

import pytest

from bordro import BordroGirdi, D, Odeme, SgkDevirKalemi, hesapla, parametre, r2


def test_ayri_damga_yuvarlamasi():
    p = parametre(2026, 12)
    for i in range(100):
        brut = D("45321.19") + D(i) / 100
        s = hesapla(BordroGirdi(2026, 12, brut, tahakkuk_sekli="BRÜT"))
        assert s.damga == max(r2(brut * p.damga_orani) - r2(p.asgari_brut * p.damga_orani), D(0))


@pytest.mark.parametrize("ay,devir,au", [(1, "0", "0"), (7, "188765.43", "168453"), (12, "398765.43", "308830.50")])
@pytest.mark.parametrize("grup", ["NORMAL", "EMEKLİ"])
def test_net_hedefi_kurusu_kurusuna(ay, devir, au, grup):
    for i in range(30):
        net = D("33811.19") + D(i) * D("19.13")
        s = hesapla(BordroGirdi(2026, ay, net, grup=grup, devir_matrah=D(devir), au_devir_matrah=D(au)))
        assert s.net_odenecek == net


@pytest.mark.parametrize("sgk_li", [True, False])
def test_esit_nette_kucuk_brut_tercih_edilir(sgk_li):
    # Bilinen bir alt sınırın üstünde kalan kuruş basamaklarında aynı neti
    # veren daha küçük brüt bulunmamalı; maaş sabit tutularak ek ödeme sınanır.
    for i in range(30):
        g = BordroGirdi(2026, 12, D("33811.19"), devir_matrah=D("398765.43"),
                        au_devir_matrah=D("308830.50"),
                        odemeler=(Odeme("EK ÖDEME", D("1234.19") + D(i) / 100, sgk_li=sgk_li),))
        s = hesapla(g)
        hedef = g.ucret + g.odemeler[0].tutar
        assert s.net_odenecek == hedef
        for kurus in range(1, 11):
            # BRÜT ek ödemeyle mevcut kalemin daha küçük komşusu ileri hesaplanır.
            komsu = replace(g, aylik_brut=s.aylik_brut,
                            odemeler=(replace(g.odemeler[0], tutar=s.kalemler[0].brut - D(kurus) / 100, brut_mu=True),))
            assert hesapla(komsu).net_odenecek != hedef


def test_brut_ucret_degistirilmez():
    g = BordroGirdi(2026, 12, D("45321.19"), tahakkuk_sekli="BRÜT")
    assert hesapla(g).aylik_brut == g.ucret


def test_kurgusal_net_vakalarda_bagimsiz_hedef_kimligi():
    # Beklenen SONUÇTAN değil girdideki ücret/ödeme/kesintilerden hedef türetilir.
    path = Path(__file__).resolve().parents[2] / "packages/motor/test/fixtures/kurus-yuvarlama.json"
    cases = json.loads(path.read_text(encoding="utf-8"))
    checked = 0
    for case in cases:
        g = case["girdi"]
        if g["tahakkukSekli"] != "NET" or g.get("engelliDerece"):
            continue
        hedef = r2(D(g["ucret"]) * D(g["primGunu"]) / 30)
        hedef += sum((D(o["tutar"]) for o in g["odemeler"]), D(0)) - D(g["sairKesinti"])
        actual = hesapla(BordroGirdi(
            g["yil"], g["ay"], D(g["ucret"]), grup=g["grup"], prim_gunu=g["primGunu"],
            devir_matrah=D(g["devirMatrah"]), au_devir_matrah=D(g["auDevirMatrah"]),
            sair_kesinti=D(g["sairKesinti"]),
            odemeler=tuple(Odeme(o["ad"], D(o["tutar"]), sgk_li=o["sgkLi"]) for o in g["odemeler"]),
            sgk_devir=tuple(SgkDevirKalemi(x["yil"], x["ay"], D(x["tutar"])) for x in g["sgkDevir"]),
        ))
        assert actual.net_odenecek == hedef
        checked += 1
    assert checked == 288

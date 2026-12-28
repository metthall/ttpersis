"""TS motoru için eşitlik fikstürü üretir: altın kümedeki her satırın motor GİRDİSİ ve Python SONUCU.

Ad, TC, adres gibi kişisel alan yazılmaz; yalnız sayısal girdiler ve sonuçlar.
Çıktı data/ altında (gitignore'da). İki mod: maaş çözülür / maaş brütü Excel'den.

Kullanım:  uv run python tools/motor_fikstur.py ../data/TZ2026.xlsx ../data/motor-fikstur.json

Ek olarak aynı klasöre <ad>-bayrak.json yazılır: altın kümede örneği olmayan tanım bayrakları
(GV'siz / damgasız ödeme, matrah indiren kesinti, kısmi istisna, teşvik, grup) için sentetik varyasyonlar (her 10. satırdan).
"""
import dataclasses
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")

from bordro import D, Odeme, hesapla  # noqa: E402
from bordro.yuvarlama import SIFIR  # noqa: E402
from bordro.sinama import altin_kume, excel_yukle  # noqa: E402
from bordro.zirve_excel import satir_girdisi  # noqa: E402


def _camel(ad: str) -> str:
    bas, *kalan = ad.split("_")
    return bas + "".join(k[:1].upper() + k[1:] for k in kalan)


def _json(v):
    if dataclasses.is_dataclass(v):
        return {_camel(f.name): _json(getattr(v, f.name)) for f in dataclasses.fields(v)}
    if isinstance(v, (list, tuple)):
        return [_json(x) for x in v]
    if isinstance(v, bool) or v is None or isinstance(v, (int, str)):
        return v
    return str(v)  # Decimal


def main(excel: str, cikti: str) -> None:
    satirlar = altin_kume(excel_yukle(excel))
    vakalar = []
    for s in satirlar:
        for excelden in (False, True):
            g = satir_girdisi(s, maas_brutu_excelden=excelden)
            r = hesapla(g)
            gj = _json(g)
            gj = {k: v for k, v in gj.items() if v is not None}
            vakalar.append({"girdi": gj, "sonuc": {**_json(r), "odenecekGv": str(r.odenecek_gv)}})
    pathlib.Path(cikti).write_text(json.dumps(vakalar, ensure_ascii=False), encoding="utf-8")
    print(f"{len(vakalar)} vaka yazıldı -> {cikti}")

    bayrak = []
    for i, s in enumerate(satirlar[::10]):
        g = satir_girdisi(s, maas_brutu_excelden=False)
        odemeler = tuple(dataclasses.replace(o, gv_li=(j + i) % 2 == 0, damga_li=(j + i) % 3 != 0)
                         for j, o in enumerate(g.odemeler))
        odemeler += (Odeme("YEMEK ÜCRETİ", D(1000 + i % 700), sgk_li=i % 2 == 0, gv_li=False, damga_li=i % 4 != 0),)
        # kısmi istisnalar (brüt limitler), teşvik kanunları ve gruplar
        odemeler += (Odeme("ÖZEL YEMEK", D(3000 + 37 * i % 9000), sgk_istisna=D(158 * (i % 23)),
                           gv_istisna=D(300 * (i % 23)), damga_istisna=D(300 * (i % 23))),
                     Odeme("ÖZEL SAĞLIK", D(500 + i % 4000), sgk_istisna=D("9909"), gv_istisna_maas_orani=D("0.15"),
                           brut_mu=i % 7 == 0))
        grup = ("KAPICI", "ÇIRAK", "YÖNETİM", g.grup, g.grup, g.grup)[i % 6]
        kanun = ("05510", "14857", "06111", "05746", "")[i % 5]
        g = dataclasses.replace(g, grup=grup, kanun_no=kanun, tahakkuk_sekli="BRÜT" if i % 8 == 3 else g.tahakkuk_sekli,
                                engelli_derece=g.engelli_derece if grup == g.grup else None)
        g = dataclasses.replace(g, odemeler=odemeler, sair_kesinti=D(500),
                                gv_matrah_indirimi=D(500) if i % 2 else SIFIR,
                                damga_matrah_indirimi=D(500) if i % 3 else SIFIR,
                                sgk_matrah_indirimi=D(250) if i % 5 == 0 else SIFIR)
        r = hesapla(g)
        gj = {k: v for k, v in _json(g).items() if v is not None}
        bayrak.append({"girdi": gj, "sonuc": {**_json(r), "odenecekGv": str(r.odenecek_gv)}})
    yol = pathlib.Path(cikti).with_name(pathlib.Path(cikti).stem + "-bayrak.json")
    yol.write_text(json.dumps(bayrak, ensure_ascii=False), encoding="utf-8")
    print(f"{len(bayrak)} bayrak vakası yazıldı -> {yol}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

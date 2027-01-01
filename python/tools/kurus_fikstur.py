"""Kişisel veri içermeyen dönem/grup/tavan/yuvarlama eşitlik vakaları."""
from itertools import product
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bordro import BordroGirdi, D, Odeme, SgkDevirKalemi, hesapla, parametre
from motor_fikstur import _json


def main():
    cases = []
    grid = product((2025, 2026), (1, 7, 12), ("NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "YÖNETİM"),
                   (0, 17, 30), ("NET", "BRÜT"), (False, True), (False, True))
    for i, (yil, ay, grup, gun, sekil, devreden, sgk_li) in enumerate(grid):
        py, pm = divmod(yil * 12 + ay - 2, 12)
        g = BordroGirdi(yil, ay, D("347891.23") if i % 4 == 0 else D("33811.19") + D(i % 31) / 100,
                        grup=grup, prim_gunu=gun, tahakkuk_sekli=sekil,
                        engelli_derece=3 if grup == "ENGELLİ" else None,
                        devir_matrah=D("1754321.12") if i % 3 == 0 else D("188765.43"),
                        au_devir_matrah=parametre(yil, ay).asgari_gv_matrahi * (ay - 1),
                        sair_kesinti=D("789.12"),
                        odemeler=(Odeme("EK ÖDEME", D("1234.19") + D(i % 13) / 100, sgk_li=sgk_li),),
                        sgk_devir=(SgkDevirKalemi(py, pm + 1, D("4321.09")),) if devreden else ())
        s = hesapla(g)
        cases.append({"girdi": {k: v for k, v in _json(g).items() if v is not None},
                      "sonuc": {**_json(s), "odenecekGv": str(s.odenecek_gv)}})
    target = Path(__file__).resolve().parents[2] / "packages/motor/test/fixtures/kurus-yuvarlama.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(cases, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(cases)} kurgusal kuruş eşitlik vakası üretildi.")


if __name__ == "__main__":
    main()

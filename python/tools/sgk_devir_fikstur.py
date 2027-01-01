"""Kişisel veri içermeyen SGK devir eşitlik vakalarını üretir."""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from bordro import BordroGirdi, D, Odeme, SgkDevirKalemi, hesapla
from motor_fikstur import _json


def main():
    vakalar = []
    for grup in ("NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"):
        for sekil in ("NET", "BRÜT"):
            for gun in (0, 17, 30):
                for ucret in ("47413.29", "173456.78"):
                    g = BordroGirdi(
                        yil=2026, ay=12, grup=grup, tahakkuk_sekli=sekil,
                        prim_gunu=gun, ucret=D(ucret), devir_matrah=D("1754321.12"),
                        au_devir_matrah=D("308830.50"), sair_kesinti=D("789.12"),
                        odemeler=(Odeme("EK ÖDEME", D("1234.56")),),
                        sgk_devir=(SgkDevirKalemi(2026, 10, D("4321.09")), SgkDevirKalemi(2026, 11, D("8765.43"))),
                    )
                    s = hesapla(g)
                    vakalar.append({"girdi": {k: v for k, v in _json(g).items() if v is not None},
                                    "sonuc": {**_json(s), "odenecekGv": str(s.odenecek_gv)}})
    yol = pathlib.Path(__file__).resolve().parents[2] / "packages/motor/test/fixtures/sgk-devir.json"
    yol.parent.mkdir(parents=True, exist_ok=True)
    yol.write_text(json.dumps(vakalar, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(vakalar)} kurgusal vaka üretildi.")


if __name__ == "__main__":
    main()

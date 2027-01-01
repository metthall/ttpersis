"""Kişisel veri içermeyen engellilik indirimi Python/TS eşitlik vakaları."""
import json
from itertools import product
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bordro import BordroGirdi, D, Odeme, hesapla
from motor_fikstur import _json


def main():
    vakalar = []
    for grup, derece, sekil, gun, istisna, ucret in product(
        ("NORMAL", "ENGELLİ", "EMEKLİ"), (1, 2, 3), ("NET", "BRÜT"),
        (0, 17, 30), (False, True), ("33789.12", "61789.12"),
    ):
        g = BordroGirdi(
            yil=2026, ay=12, ucret=D(ucret), grup=grup, engelli_derece=derece,
            tahakkuk_sekli=sekil, prim_gunu=gun, asgari_istisna_uygula=istisna,
            devir_matrah=D("398765.43"), au_devir_matrah=D("308830.50"),
            odemeler=(Odeme("EK ÖDEME", D("456.78")),), gv_matrah_indirimi=D("123.45"),
        )
        s = hesapla(g)
        vakalar.append({"girdi": {k: v for k, v in _json(g).items() if v is not None},
                        "sonuc": {**_json(s), "odenecekGv": str(s.odenecek_gv)}})
    yol = Path(__file__).resolve().parents[2] / "packages/motor/test/fixtures/engelli-siniri.json"
    yol.parent.mkdir(parents=True, exist_ok=True)
    yol.write_text(json.dumps(vakalar, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(vakalar)} kurgusal engellilik indirimi vakası üretildi.")


if __name__ == "__main__":
    main()

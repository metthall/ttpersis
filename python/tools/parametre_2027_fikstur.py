"""2027 dönemleri için kişisel veri içermeyen Python/TS eşitlik fikstürü."""
from itertools import product
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bordro import BordroGirdi, D, Odeme, SgkDevirKalemi, hesapla, parametre
from motor_fikstur import _json


def main():
    vakalar = []
    for ay, grup, gun, sekil in product((1, 7, 12), ("NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"),
                                       (0, 17, 30), ("NET", "BRÜT")):
        p = parametre(2027, ay)
        for ucret in ("36521.10", "42966.00", "490123.45"):
            g = BordroGirdi(2027, ay, D(ucret), grup=grup, prim_gunu=gun, tahakkuk_sekli=sekil,
                            engelli_derece=2 if grup == "ENGELLİ" else None,
                            devir_matrah=D("239999.99"), au_devir_matrah=p.asgari_gv_matrahi * (ay - 1),
                            odemeler=(Odeme("EK ÖDEME", D("1234.56"), sgk_li=False),),
                            sgk_devir=(SgkDevirKalemi(2026 if ay == 1 else 2027, 12 if ay == 1 else ay - 1, D("4321.09")),))
            s = hesapla(g)
            vakalar.append({"girdi": {k: v for k, v in _json(g).items() if v is not None},
                            "sonuc": {**_json(s), "odenecekGv": str(s.odenecek_gv)}})
    hedef = Path(__file__).resolve().parents[2] / "packages/motor/test/fixtures/parametre-2027.json"
    hedef.write_text(json.dumps(vakalar, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(vakalar)} kurgusal 2027 eşitlik vakası üretildi.")


if __name__ == "__main__":
    main()

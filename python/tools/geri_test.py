"""Yeni motoru Zirve Excel'ine karşı ölçer; yalnız oranları basar (kişisel veri basmaz).

Kullanım:  python tools/geri_test.py ../data/TZ2026.xlsx
"""
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")

from bordro.sinama import altin_kume, excel_yukle, kural_olcumleri, motor_olcumleri  # noqa: E402


def main(yol: str) -> None:
    t = time.perf_counter()
    y = altin_kume(excel_yukle(yol))
    print(f"Altın küme: {len(y)} satır\n\n-- Kurallar (Excel değerleriyle) --")
    for o in kural_olcumleri(y).values():
        print(o)
    print("\n-- Motor (hesapla) --")
    for o in motor_olcumleri(y).values():
        print(o)
    print(f"\nSüre: {time.perf_counter() - t:.1f} sn")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../data/TZ2026.xlsx")

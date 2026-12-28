"""Tam yıl doğrulama fikstürü (Faz 10): Zirve Excel'i -> aktarım önizlemesi (Ocak başlangıcı) + kişi-ay karşılaştırma verisi.

Çıktı kişisel veri içerir (TC, ad): yalnız data/ altına yazılır (.gitignore). Ekrana yalnız sayılar basılır.
Kullanım:  uv run python tools/zirve_fikstur.py ../data/TZ2026.xlsx ../data/zirve-tam-yil.json [2026]
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")

from bordro.zirve_aktarim import excel_satirlari, karsilastirma_verisi, onizle  # noqa: E402


def main(yol: str, cikti: str, yil: int) -> None:
    satirlar = [s for s in excel_satirlari(yol) if getattr(s["Dönem"], "year", None) == yil]
    o = onizle(satirlar, f"{yil}-01")
    k = karsilastirma_verisi(satirlar)
    pathlib.Path(cikti).write_text(json.dumps({"onizleme": o, "karsilastirma": k}, ensure_ascii=False), encoding="utf-8")
    print(f"{yil}: {len(satirlar)} satır, {len(o['personeller'])} kişi, {len(o['subeler'])} şube, "
          f"{len(k['donemler'])} ay, alan {len(k['alanlar'])}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 2026)

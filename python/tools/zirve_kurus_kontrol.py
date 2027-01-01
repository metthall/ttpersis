"""Kullanıcının seçtiği XLSX/TSV dosyalarını bellekte karşılaştırır; veri yazmaz.

Örnek: python tools/zirve_kurus_kontrol.py --xlsx <dosya> --liste <tsv> --yil 2026 --ay 12
Ad/ücret/girdi/sonuç dökümü üretmez; yalnız toplu eşitlik sayıları döner.
"""
import argparse
from collections import Counter, defaultdict
from dataclasses import replace
from datetime import datetime
import csv
import json
from pathlib import Path
import subprocess
import sys
import unicodedata
import warnings

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from openpyxl import load_workbook
from bordro import SgkDevirKalemi, hesapla, parametre, r2
from bordro.zirve_excel import EXCEL_ODEME_SUTUNU, satir_girdisi, sayi
from motor_fikstur import _json

ALANLAR = {
    "aylikBrut": ("aylik_brut", "Aylık Brüt Ücret"),
    "brutToplam": ("brut_toplam", "Brüt Toplam"),
    "fazlaMesaiBrut": ("fazla_mesai_brut", "Fazla Mesai Top."),
    "sairOdemeBrut": ("sair_odeme_brut", "Sair Ödem.Top."),
    "sgkMatrahi": ("sgk_matrahi", "Sigorta Matrahı"),
    "vergiIndirimi": ("vergi_indirimi", "Vergi İnd."),
    "gvMatrahi": ("gv_matrahi", "Gelir Ver.Matrahı"),
    "isciSgk": ("isci_sgk", "Sigorta Kesintisi"),
    "isciIssizlik": ("isci_issizlik", "İşs.Sig.Kes.(işçi)"),
    "gelirVergisi": ("gelir_vergisi", "Gelir Vergisi"),
    "asgariIstisna": ("asgari_istisna", "A.Ü. Ver. İstis."),
    "damga": ("damga", "Damga Vrg."),
    "sairKesinti": ("sair_kesinti", "Sair Kesintiler"),
    "netOdenecek": ("net_odenecek", "Net Ücret"),
}


def kurus(v):
    return int(r2(sayi(v)) * 100)


def anahtar(v):
    text = unicodedata.normalize("NFKD", str(v or "")).replace("ı", "i").upper()
    return " ".join("".join(c for c in text if unicodedata.category(c) not in ("Mn", "Cf")).split())


def eslestir(rows, listed):
    """Her kaynak satırı en fazla bir kez kullanılır; belirsiz eşleşme seçilmez."""
    index = defaultdict(list)
    for i, row in enumerate(rows):
        index[(anahtar(row["Adı Soyadı"]), kurus(row["Net Ücret"]))].append((i, row))
    used = set()
    matched, ambiguous = [], 0
    for item in listed:
        candidates = index.get((anahtar(item["Ad Soyad"]), kurus(item["Zirve-Net"])), [])
        if len(candidates) != 1 or candidates[0][0] in used:
            ambiguous += 1
            continue
        i, row = candidates[0]
        used.add(i)
        matched.append((item, row))
    return matched, ambiguous


def kontrol(xlsx, liste, yil, ay):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        wb = load_workbook(xlsx, read_only=True, data_only=True)
        try:
            iterator = wb.worksheets[0].iter_rows(values_only=True)
            headers = [str(v).strip() if v is not None else "" for v in next(iterator)]
            rows = [dict(zip(headers, values)) for values in iterator]
        finally:
            wb.close()
    rows = [r for r in rows if r.get("Adı Soyadı") and r.get("Net Ücret") is not None]
    with Path(liste).open(encoding="utf-8-sig", newline="") as file:
        listed = list(csv.DictReader(file, delimiter="\t"))
    p = parametre(yil, ay)
    cases = []
    matched, ambiguous = eslestir(rows, listed)
    for item, row in matched:
        raw = {**row, "Dönem": datetime(yil, ay, 1), "Prim Günü": int(sayi(row["Prim Günü"]))}
        g = satir_girdisi(raw)
        # Kırpılmış kaynak indiriminde, tutarı karşılayan en düşük derece.
        indirim = sayi(row["Vergi İnd."])
        derece = next((de for de in (3, 2, 1) if p.engelli_indirim[de] >= indirim), 1) if indirim > 0 else None
        devir = []
        for geriye, kolon in ((1, "Bir Ay Öncesinden Devir"), (2, "İki Ay Öncesinden Devir")):
            if sayi(row.get(kolon)) > 0:
                sene, sifir_ay = divmod(yil * 12 + ay - 1 - geriye, 12)
                devir.append(SgkDevirKalemi(sene, sifir_ay + 1, sayi(row[kolon])))
        g = replace(g, ucret=sayi(item["Tanımlı ücret (TL)"]), engelli_derece=derece, sgk_devir=tuple(devir))
        cases.append((row, g))
    inputs = [{k: v for k, v in _json(g).items() if v is not None} for _, g in cases]
    script = '''import {hesapla} from "./packages/motor/src/index.ts";
let text=""; for await (const c of process.stdin) text+=c;
process.stdout.write(JSON.stringify(JSON.parse(text).map(g=>hesapla(g))));'''
    result = subprocess.run(["node", "--import", "tsx", "--input-type=module", "-e", script],
                            input=json.dumps(inputs, ensure_ascii=False), capture_output=True,
                            text=True, encoding="utf-8", cwd=Path(__file__).resolve().parents[2], check=True)
    ts_results = json.loads(result.stdout)
    py_equal, ts_equal = Counter(), Counter()
    all_py = all_ts = cross = extra_py = extra_ts = 0
    for (row, g), ts in zip(cases, ts_results, strict=True):
        py = hesapla(g)
        for key, (attr, col) in ALANLAR.items():
            py_equal[key] += kurus(getattr(py, attr)) == kurus(row[col])
            ts_equal[key] += kurus(ts[key]) == kurus(row[col])
        py_ok = all(kurus(getattr(py, attr)) == kurus(row[col]) for attr, col in ALANLAR.values())
        ts_ok = all(kurus(ts[key]) == kurus(row[col]) for key, (_, col) in ALANLAR.items())
        all_py += py_ok
        all_ts += ts_ok
        py_dict = {**_json(py), "odenecekGv": str(py.odenecek_gv)}

        def normal(v):
            if isinstance(v, str):
                try:
                    return str(sayi(v).normalize()) if v and all(c in "-+.0123456789" for c in v) else v
                except Exception:
                    return v
            if isinstance(v, list):
                return [normal(x) for x in v]
            if isinstance(v, dict):
                return {k: normal(x) for k, x in v.items()}
            return v

        cross += normal(py_dict) == normal(ts)
        source_extra = {name: kurus(row[col + "_brut"]) for name, col in EXCEL_ODEME_SUTUNU.items() if kurus(row[col + "_brut"])}
        extra_py += {k.ad: kurus(k.brut) for k in py.kalemler if k.ad in EXCEL_ODEME_SUTUNU} == source_extra
        extra_ts += {k["ad"]: kurus(k["brut"]) for k in ts["kalemler"] if k["ad"] in EXCEL_ODEME_SUTUNU} == source_extra
    report = {"kaynak_net_satiri": len(rows), "liste_satiri": len(listed), "eslesen": len(cases),
              "belirsiz_eslesme": ambiguous, "Python_Zirve_tum_alanlar": all_py,
              "TS_Zirve_tum_alanlar": all_ts, "Python_TS_butun_sonuc": cross,
              "Python_ek_odeme_brutleri": extra_py, "TS_ek_odeme_brutleri": extra_ts,
              "Python_alan_esitlikleri": dict(py_equal), "TS_alan_esitlikleri": dict(ts_equal)}
    ok = bool(cases) and ambiguous == 0 and all_py == all_ts == cross == extra_py == extra_ts == len(listed)
    return report, ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--xlsx", required=True)
    parser.add_argument("--liste", required=True)
    parser.add_argument("--yil", required=True, type=int)
    parser.add_argument("--ay", required=True, type=int, choices=range(1, 13))
    args = parser.parse_args()
    try:
        report, ok = kontrol(args.xlsx, args.liste, args.yil, args.ay)
    except Exception as error:
        # Kaynak satırı veya kişisel tutarlar istisna dökümüne taşınmaz.
        print(json.dumps({"hata": "Kontrol tamamlanamadı", "tur": type(error).__name__}, ensure_ascii=False))
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())

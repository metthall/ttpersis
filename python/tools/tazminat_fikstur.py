"""Yalnız sentetik ücretlerle TS/Python tazminat bileşeni eşitlik fikstürü."""
import json
from decimal import Decimal
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bordro.cikis import tazminat_ucret_bilesenleri

vakalar = []
for satis in (False, True):
    for sayi in (0, 1, 2, 8, 12):
        for yemek in ('0', '5000.01'):
            primler = [(Decimal('2000.01') + Decimal(i) / 100, i < sayi) for i in range(12)]
            if sayi == 0:
                primler[0] = (Decimal('1000'), True)
                primler[1] = (Decimal('999.99'), True)
            r = tazminat_ucret_bilesenleri(Decimal('40000.03'), Decimal(yemek), primler, satis)
            vakalar.append({'aylik': '40000.03', 'yemek': yemek, 'satis': satis,
                'primler': [{'brut': str(t), 'dahil': d} for t, d in primler],
                'beklenen': {'aySayisi': r['ay_sayisi'], 'ortalama': f"{r['ortalama']:.2f}", 'giydirilmis': f"{r['giydirilmis']:.2f}"}})
hedef = Path(__file__).resolve().parents[2] / 'packages/motor/test/fixtures/tazminat-ucret.json'
hedef.write_text(json.dumps(vakalar, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'{len(vakalar)} sentetik tazminat vakası üretildi.')

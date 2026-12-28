"""Kullanım: python3 sinama.py TZ2026.xlsx   (yalnızca özet oranlar basar, kişisel veri basmaz)"""
import sys, pathlib
import pandas as pd, numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")
from referans_motor import *

df = pd.read_excel(sys.argv[1], header=0)
num = ['Devir V.Matrahı','A.Ü. Devir V.Matrahı','Prim Günü','Aylık Brüt Ücret','Fazla Mesai Top.','Sair Ödem.Top.','Brüt Toplam',
       'Gelir Ver.Matrahı','Sigorta Matrahı','Vergi İnd.','Gelir Vergisi','A.Ü. Ver. İstis.','Sigorta Kesintisi','İşs.Sig.Kes.(işçi)',
       'Damga Vrg.','Sair Kesintiler','Net Ücret','İşv.Sgk Hissesi','Ücret','Kasa Tazminatı_brut','Sıhhi','Yıllık','Ücretsiz','Mazeretsiz']
for c in num: df[c] = pd.to_numeric(df[c], errors='coerce').fillna(0)
df['m'] = pd.to_datetime(df['Dönem']).dt.strftime('%Y-%m')
y = df[(df['m'] >= '2026-01') & (df['Brüt Toplam'] > 0)].copy()

def rep(ad, ok): print(f"{ad:<55s} {ok.mean():7.2%}  ({int((~ok).sum())} uyuşmayan / {len(ok)})")

rep("Net = brüt-SGK-işs-GV+AÜist-damga-sair kesinti", (y['Net Ücret'] - (y['Brüt Toplam']-y['Sigorta Kesintisi']-y['İşs.Sig.Kes.(işçi)']-y['Gelir Vergisi']+y['A.Ü. Ver. İstis.']-y['Damga Vrg.']-y['Sair Kesintiler'])).abs() <= .021)
rep("GV matrah = brüt-SGK-işs-vergi indirimi", (y['Gelir Ver.Matrahı'] - (y['Brüt Toplam']-y['Sigorta Kesintisi']-y['İşs.Sig.Kes.(işçi)']-y['Vergi İnd.'])).abs() <= .021)
rep("GV = vergi(devir, matrah) dilim geçişli", pd.Series([abs(g - vergi(c, m)) <= .021 for g, c, m in zip(y['Gelir Vergisi'], y['Devir V.Matrahı'], y['Gelir Ver.Matrahı'])], index=y.index))
rep("Asgari GV istisnası = min(vergi(AÜdevir,28075,5), GV)", pd.Series([abs(i - asgari_gv_istisnasi(a, g, 28075.5)) <= .021 for i, a, g in zip(y['A.Ü. Ver. İstis.'], y['A.Ü. Devir V.Matrahı'], y['Gelir Vergisi'])], index=y.index))
rep("Damga = (brüt toplam-33.030) x 0,00759", (y['Damga Vrg.'] - (y['Brüt Toplam']-33030).clip(lower=0)*DAMGA).abs() <= .021)
base = y['Aylık Brüt Ücret'] + y['Fazla Mesai Top.'] + y['Sair Ödem.Top.'] - y['Kasa Tazminatı_brut']
rep("SGK matrahı = min(kasa hariç brüt, tavan x gün/30)", (y['Sigorta Matrahı'] - np.minimum(base, 297270*y['Prim Günü']/30)).abs() <= .021)
n = y[y['Personel Grubu'].isin(['NORMAL', 'ENGELLİ']) & (y['Sigorta Matrahı'] > 0)]
rep("İşçi SGK = %14 x matrah", (n['Sigorta Kesintisi'] - (n['Sigorta Matrahı']*.14).round(2)).abs() <= .021)
rep("İşveren hissesi 2026 = %21,75 x matrah", (n['İşv.Sgk Hissesi'] - (n['Sigorta Matrahı']*.2175).round(2)).abs() <= .021)

tam = y[(y['Prim Günü'] == 30) & (y[['Sıhhi','Yıllık','Ücretsiz','Mazeretsiz','Vergi İnd.']].sum(axis=1) == 0) & y['Personel Grubu'].isin(['NORMAL','EMEKLİ'])]
rate = {'NORMAL': (.14, .01), 'EMEKLİ': (.075, 0.)}
B = [solve_brut(a, b, c, *rate[g]) for a, b, c, g in zip(tam['Ücret'], tam['Devir V.Matrahı'], tam['A.Ü. Devir V.Matrahı'], tam['Personel Grubu'])]
e = (tam['Aylık Brüt Ücret'] - pd.Series(B, index=tam.index)).abs()
print(f"{'NET->BRÜT çözüm (tam aylık satırlar)':<55s} ±0,03: {(e<=.03).mean():.2%}   ±1 TL: {(e<=1).mean():.2%}   (n={len(tam)})")

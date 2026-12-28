"""Zirve Müşavir bordro motoru - referans uygulama (v0.2, gözlemden çıkarıldı).
Her kural, 12 aylık (Kas 2025 - Eki 2026) 8.570 satırlık Zirve çıktısına karşı sınanmıştır.
Bkz. bordro-motor-sartnamesi.md ve sinama.py.
"""
BR26 = [(190_000, .15), (400_000, .20), (1_500_000, .27), (5_300_000, .35), (1e12, .40)]
BR25 = [(158_000, .15), (330_000, .20), (800_000, .27), (4_300_000, .35), (1e12, .40)]

PARAM = {  # dönem -> parametreler
    "2025": dict(asg_brut=26005.50, asg_matrah=22104.67, tavan=195041.40, brk=BR25, isv=.2075),
    "2026": dict(asg_brut=33030.00, asg_matrah=28075.50, tavan=297270.00, brk=BR26, isv=.2175),
}
DAMGA = 0.00759
GRUP = {  # grup -> (işçi SGK, işçi işsizlik, işveren hissesi 2026)
    "NORMAL": (.14, .01, .2175), "ENGELLİ": (.14, .01, .2175), "EMEKLİ": (.075, .0, .2475)}

def r2(x):
    from decimal import Decimal, ROUND_HALF_UP
    return float(Decimal(str(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))

def vergi(devir, matrah, brk=BR26):
    """Kümülatif matrah üzerine matrah eklenirken dilim geçişli (artan oranlı) vergi."""
    t, pos, rem = 0.0, devir, matrah
    for lim, rate in brk:
        if pos >= lim:
            continue
        take = min(lim - pos, rem)
        t += take * rate; pos += take; rem -= take
        if rem <= 1e-9:
            break
    return t

def sgk_matrah(sgkli_brut, prim_gunu, tavan):
    """SGK matrahı = SGK'lı kazançlar, günlük tavan (tavan/30 x prim günü) ile sınırlı."""
    return min(sgkli_brut, tavan * prim_gunu / 30)

def asgari_gv_istisnasi(au_devir, gv_brut, asg_matrah, brk=BR26):
    """Asgari ücret GV istisnası: asgari matrahın, asgari KÜMÜLATİFİNİN diliminden vergisi; hesaplanan GV'yi aşamaz."""
    return min(vergi(au_devir, asg_matrah, brk), gv_brut)

def damga(brut_toplam, asg_brut, oran=DAMGA):
    return max(brut_toplam - asg_brut, 0) * oran

def net_hesap(brut_toplam, sgk, iss, gv_brut, ist, damga_t, sair_kesinti=0.0):
    return brut_toplam - sgk - iss - gv_brut + ist - damga_t - sair_kesinti

def solve_brut(net, devir, au_devir, sgk_r, iss_r, vergi_ind=0.0, p=PARAM["2026"], prim_gunu=30):
    """NET ücretten BRÜT ücrete (ikiye bölme). Zirve ücret kısmını önce, ek ödemeleri sonra çözer."""
    lo, hi = net, net * 3 + 1000
    def f(B):
        S = min(B, p["tavan"] * prim_gunu / 30)   # SGK günlük tavanı
        sgk, iss = r2(S * sgk_r), r2(S * iss_r)
        m = max(B - sgk - iss - vergi_ind, 0)
        gv = vergi(devir, m, p["brk"])
        ist = min(vergi(au_devir, p["asg_matrah"], p["brk"]), gv)
        return B - sgk - iss - (gv - ist) - damga(B, p["asg_brut"])
    for _ in range(80):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if f(mid) < net else (lo, mid)
    return r2((lo + hi) / 2)


# ---------------- v0.3 eklemeleri ----------------
def net_toplam(S, N, devir, au_devir, sgk_r, iss_r, vergi_ind=0.0, p=PARAM["2026"], prim_gunu=30):
    """S=SGK'lı brüt toplam, N=SGK'sız brüt toplam -> ay toplam NET (net kimliği)."""
    X = S + N
    sm = min(S, p["tavan"] * prim_gunu / 30)
    sgk, iss = r2(sm * sgk_r), r2(sm * iss_r)
    m = max(X - sgk - iss - vergi_ind, 0)
    gv = vergi(devir, m, p["brk"])
    ist = min(vergi(au_devir, p["asg_matrah"], p["brk"]), gv)
    return X - sgk - iss - gv + ist - max(X - p["asg_brut"], 0) * DAMGA


def ek_brut(S, N, net_ek, sgk_li, devir, au_devir, sgk_r, iss_r, vergi_ind=0.0,
            p=PARAM["2026"], prim_gunu=30):
    """Net tutarlı bir kalemi brütleştir: NET(toplam+ekstra)-NET(önce) = net_ek (bisection).
    Dönüş: (ekstra brüt, yeni S, yeni N)."""
    base = net_toplam(S, N, devir, au_devir, sgk_r, iss_r, vergi_ind, p, prim_gunu)
    lo, hi = 0.0, net_ek * 4 + 1
    for _ in range(80):
        mid = (lo + hi) / 2
        S2, N2 = (S + mid, N) if sgk_li else (S, N + mid)
        if net_toplam(S2, N2, devir, au_devir, sgk_r, iss_r, vergi_ind, p, prim_gunu) - base < net_ek:
            lo = mid
        else:
            hi = mid
    x = r2((lo + hi) / 2)
    return (x, S + x, N) if sgk_li else (x, S, N + x)


def fm_net(ucret_net, saat1, saat2):
    """Fazla mesai NET tutarları. Ucret = NET aylık ücret; 225 = 30 x 7.5."""
    return r2(ucret_net / 225 * saat1 * 1.5), r2(ucret_net / 225 * saat2 * 1.0)


def aylik_brut_kismi(ucret_net, prim_gunu, devir, au_devir, sgk_r, iss_r, p=PARAM["2026"]):
    """Eksik gün: net = Ucret x prim/30 -> gross-up (vergi indirimi brütleştirmede YOK SAYILIR)."""
    return solve_brut(ucret_net * prim_gunu / 30, devir, au_devir, sgk_r, iss_r, 0.0, p, prim_gunu)

# Sıra: maaş -> F.Mesai1 -> F.Mesai2 -> diğer ödemeler (sütun sırası) ; Kasa Tazminatı SGK'sız (N).

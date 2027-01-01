"""Aylık bordro hesabı (Zirve davranışı, şartname v0.3).

Akış: maaş -> F.Mesai1 -> F.Mesai2 -> ek ödemeler (ODEME_SIRASI). NET girilen her kalem, AY TOPLAMI
üzerinden brütleştirilir: NET(önceki + kalem brütü) - NET(önceki) = kalem neti (ikiye bölme).
Engelli vergi indirimi brütleştirmede yok sayılır, yalnız GV matrahında uygulanır.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Optional, Sequence

from .parametreler import GrupOrani, ParametreSeti, parametre
from .vergi import asgari_istisna_potansiyeli, damga_vergisi, gelir_vergisi
from .yuvarlama import SIFIR, D, r2

# Zirve'nin ek ödemeleri brütleştirme sırası (sütun sırası). Ters sıra ~%80 hata verir.
ODEME_SIRASI: tuple[str, ...] = (
    "ALACAK İZİN", "DİĞER ÖDEMELER", "EK ÖDEME", "FAZLA MESAİ", "GEÇMİŞ DÖNEM FAZLA MESAİ",
    "GEÇMİŞ DÖNEM TEŞVİK PRİMİ", "HUZUR HAKKI", "İKRAMİYE", "KASA TAZMİNATI", "KİRA YARDIMI",
    "TEŞVİK PRİMİ", "UGBT", "YABANCI DİL ÜCRETİ", "YEMEK ÜCRETİ", "YILLIK İZİN ÜCRETİ", "YOL ÜCRETİ",
)

_ITERASYON = 50  # ikiye bölme adımı; 1e6 aralıkta ~1e-9 hassasiyet


@dataclass(frozen=True)
class Odeme:
    """Ek ödeme. Bayraklar firma/ay bazlı ödeme tanımından gelir
    (Zirve ayar ekranı > Ek Ödeme Bilgileri: Net/Brüt, Sigorta / Gelir Ver. / Damga Ver. Kes. E/H).
    gv_li / damga_li = Hayır: kalem GV matrahına / damga matrahına girmez (altın kümede örnek yok; mekanik kural)."""
    ad: str
    tutar: Decimal
    sgk_li: bool = True
    brut_mu: bool = False
    gv_li: bool = True
    damga_li: bool = True
    # Kısmi istisna (yemek, yol, çocuk/aile yardımı, sağlık/BES): NET tutarın bu kadarı ilgili matraha
    # girmez, aşan kısım tanım bayrağına göre. None: kural yok. gv_istisna_maas_orani: GV limiti = maaş x oran.
    sgk_istisna: Optional[Decimal] = None
    gv_istisna: Optional[Decimal] = None
    damga_istisna: Optional[Decimal] = None
    gv_istisna_maas_orani: Optional[Decimal] = None
    sgk_devir_uygun: bool = False


@dataclass(frozen=True)
class SgkDevirKalemi:
    """Kaynak yıl/ay ve TL tutarı korunmuş SGK bakiyesi."""
    yil: int
    ay: int
    tutar: Decimal


@dataclass(frozen=True)
class BordroGirdi:
    yil: int
    ay: int
    ucret: Decimal
    grup: str = "NORMAL"
    ucret_sekli: str = "AYLIK"            # AYLIK | GÜNLÜK
    tahakkuk_sekli: str = "NET"           # NET | BRÜT (BRÜT veriyle sınanmadı)
    prim_gunu: int = 30
    fm1_saat: Decimal = SIFIR
    fm2_saat: Decimal = SIFIR
    fm1_carpan: Decimal = D("1.5")
    fm2_carpan: Decimal = D("1.0")
    odemeler: Sequence[Odeme] = ()
    devir_matrah: Decimal = SIFIR         # kümülatif GV matrahı (önceki aylar)
    au_devir_matrah: Decimal = SIFIR      # kümülatif asgari ücret GV matrahı
    # Ay içi çift bordro: önceki satırın kullandığı asgari istisna düşülmüş kalan tavan (iki satırın toplamı aylık potansiyeli aşmaz)
    asgari_istisna_tavani: Optional[Decimal] = None
    engelli_derece: Optional[int] = None  # 1/2/3 -> parametredeki aylık indirim tutarı
    sair_kesinti: Decimal = SIFIR         # avans/icra/nafaka/BES toplamı (sıra AÇIK)
    isveren_istisna_orani: Decimal = SIFIR  # şube bazlı 5510 indirimi (2026: %2 veya %5)
    # Teşvik kanunu (personel kartı, Zirve "Kanun No"): 05510/boş = şube oranı; 14857 = engelli
    # (5510 MYÖ pay farkı ve 4857 taban indirimi ayrı ayrı yuvarlanır);
    # 06111/04447 = işveren hissesinin tamamı (4447 geç. 10; altın küme 4/4); 05746 = işveren hissesinin yarısı
    # (Ar-Ge, AÇIK: altın kümede yok). Grup "S"/"Ç" ise istisna yok.
    kanun_no: str = ""
    asgari_istisna_uygula: bool = True    # personel kartı: "asgari ücret istisnası uygulanmasın"
    aylik_brut: Optional[Decimal] = None  # bilinen maaş brütü (geri test için); verilirse çözülmez
    # Ek kesinti tanımı "ilgili matrahlardan düşülsün" (E) olan kesintilerin toplamları. Brütleştirmeyi
    # etkilemez (brüt kesintisiz çözülür), yalnız ayın matrahlarını azaltır. AÇIK: Zirve'de sınanmadı.
    sgk_matrah_indirimi: Decimal = SIFIR
    gv_matrah_indirimi: Decimal = SIFIR
    damga_matrah_indirimi: Decimal = SIFIR
    sgk_devir: Sequence[SgkDevirKalemi] = ()
    sgk_devir_ara_satir: bool = False


@dataclass(frozen=True)
class Kalem:
    ad: str
    net: Decimal
    brut: Decimal
    sgk_li: bool
    gv_li: bool = True
    damga_li: bool = True
    # kısmi istisna nedeniyle ilgili matraha girmeyen brüt
    sgk_disi: Decimal = SIFIR
    gv_disi: Decimal = SIFIR
    damga_disi: Decimal = SIFIR


@dataclass(frozen=True)
class BordroSonuc:
    aylik_brut: Decimal
    kalemler: tuple[Kalem, ...]           # maaş hariç: F.MESAİ 1, F.MESAİ 2, ek ödemeler
    fazla_mesai_brut: Decimal
    sair_odeme_brut: Decimal
    brut_toplam: Decimal
    sgk_matrahi: Decimal
    isci_sgk: Decimal
    isci_issizlik: Decimal
    vergi_indirimi: Decimal
    gv_matrahi: Decimal
    gelir_vergisi: Decimal                # hesaplanan (istisna öncesi)
    asgari_istisna: Decimal
    damga: Decimal
    sair_kesinti: Decimal
    net_odenecek: Decimal
    isveren_sgk: Decimal
    isveren_issizlik: Decimal
    isveren_istisna: Decimal
    toplam_sgk_primi: Decimal
    odenecek_sgk_primi: Decimal           # işçi SGK + işveren hissesi
    net_odenecek_sgk_primi: Decimal       # toplam SGK primi - işveren istisnası
    toplam_maliyet: Decimal               # brüt toplam + işveren hissesi + işveren işsizlik − işveren istisnası
    tahakkuk_toplami: Decimal
    odenecekler_toplami: Decimal
    devir_matrah_sonra: Decimal
    au_devir_matrah_sonra: Decimal

    sgk_devir_kullanilan: Decimal = SIFIR
    sgk_devir_yeni: Decimal = SIFIR
    sgk_devir_kalan: tuple[SgkDevirKalemi, ...] = ()

    @property
    def odenecek_gv(self) -> Decimal:
        return self.gelir_vergisi - self.asgari_istisna


@dataclass(frozen=True)
class _Baglam:
    p: ParametreSeti
    oran: GrupOrani
    tavan: Decimal
    devir: Decimal
    istisna_potansiyeli: Decimal
    sabit_matrah: Optional[Decimal] = None
    sgk_devir_matrahi: Decimal = SIFIR


@dataclass(frozen=True)
class _Toplam:
    """Ayın brüt toplamı ve matrah dışı kalan kısımları."""
    X: Decimal = SIFIR    # brüt toplam
    S: Decimal = SIFIR    # SGK'lı brüt
    Gh: Decimal = SIFIR   # GV matrahına girmeyen brüt
    Dh: Decimal = SIFIR   # damga matrahına girmeyen brüt

    def ekle(self, x: Decimal, sgk_li: bool = True, gv_li: bool = True, damga_li: bool = True) -> "_Toplam":
        return _Toplam(self.X + x, self.S + (x if sgk_li else SIFIR),
                       self.Gh + (SIFIR if gv_li else x), self.Dh + (SIFIR if damga_li else x))


def _ay_neti(t: _Toplam, b: _Baglam) -> Decimal:
    """Ayın toplam neti (vergi indirimi ve matrah indiren kesintiler yok sayılır)."""
    sm = b.sabit_matrah if b.sabit_matrah is not None else min(t.S + b.sgk_devir_matrahi, b.tavan)
    sgk, iss = r2(sm * b.oran.isci_sgk), r2(sm * b.oran.isci_issizlik)
    gv = r2(gelir_vergisi(b.devir, max(t.X - t.Gh - sgk - iss, SIFIR), b.p.gv_dilimleri)) if b.oran.gv_var else SIFIR
    ist = min(r2(b.istisna_potansiyeli), gv)
    damga = damga_vergisi(t.X - t.Dh, b.p) if b.oran.damga_var else SIFIR
    return t.X - sgk - iss - gv + ist - damga


def _brutlestir(t: _Toplam, net: Decimal, b: _Baglam, sgk_li: bool = True, gv_li: bool = True, damga_li: bool = True) -> Decimal:
    """Hedef nete en yakın, eşit net seçeneklerinde küçük kuruş brütünü seçer."""
    net = r2(net)
    if net <= 0:
        return SIFIR
    # İlk net kazanç geçmiş prim yükünü de karşılar; sonraki kalemler artışla çözülür.
    taban = SIFIR if b.sgk_devir_matrahi > 0 and t.X == 0 else _ay_neti(t, b)

    def artis(x: Decimal) -> Decimal:
        return _ay_neti(t.ekle(x, sgk_li, gv_li, damga_li), b) - taban

    lo, hi = SIFIR, net * 2 + 100
    while artis(hi) < net:
        hi *= 2
    for _ in range(_ITERASYON):
        mid = (lo + hi) / 2
        if artis(mid) < net:
            lo = mid
        else:
            hi = mid
    merkez = brut = r2((lo + hi) / 2)
    fark = abs(artis(brut) - net)
    # Kesintilerin kuruş basamakları kısa yerel geri adımlar oluşturabilir.
    # Komşu 10 kuruşta hedefe en yakın sonucu, eşitlikte en küçük brütü al.
    for kayma in range(-10, 11):
        aday = merkez + D(kayma) / 100
        if aday >= 0:
            aday_farki = abs(artis(aday) - net)
            if aday_farki < fark or (aday_farki == fark and aday < brut):
                brut, fark = aday, aday_farki
    return brut


def isveren_istisnasi(g: BordroGirdi, p: ParametreSeti, oran: GrupOrani, matrah: Decimal, isv: Decimal) -> Decimal:
    """İşveren SGK istisnası (teşvik). Ayrıntı: BordroGirdi.kanun_no."""
    if oran.isveren_hesabi != "D" or matrah <= 0:
        return SIFIR
    kanun = (g.kanun_no or "").lstrip("0")
    sube = D(g.isveren_istisna_orani)
    if kanun in ("6111", "4447"):
        return isv
    if kanun == "5746":
        return r2(isv / 2)
    if kanun == "14857":
        asg = r2(p.asgari_brut * D(g.prim_gunu) / 30)
        myo = oran.isveren_sgk - D("0.0225") - D("0.075")
        ind5510 = r2(matrah * myo) - r2(matrah * (myo - sube))
        return min(isv, ind5510 + r2(min(asg, matrah) * (oran.isveren_sgk - sube)))
    return r2(matrah * sube)


def _sgk_devrini_hesapla(g: BordroGirdi, matrah: Decimal, tavan: Decimal, yeni: Decimal):
    bu_ay = g.yil * 12 + g.ay
    for k in g.sgk_devir:
        if not isinstance(k.yil, int) or isinstance(k.yil, bool) or k.yil < 1 or not isinstance(k.ay, int) or isinstance(k.ay, bool) or not 1 <= k.ay <= 12 or not D(k.tutar).is_finite() or D(k.tutar) < 0 or k.yil * 12 + k.ay > bu_ay:
            raise ValueError("Geçersiz SGK devir kaydı")
    kapasite = max(r2(tavan) - matrah, SIFIR)
    kullanilan = SIFIR
    kalan = []
    for k in sorted(g.sgk_devir, key=lambda k: k.yil * 12 + k.ay):
        yas = bu_ay - (k.yil * 12 + k.ay)
        if yas > 2:
            continue
        tutar = r2(D(k.tutar))
        kullan = min(tutar, kapasite) if yas > 0 else SIFIR
        kullanilan += kullan
        kapasite -= kullan
        if (yas < 2 or g.sgk_devir_ara_satir) and tutar > kullan:
            kalan.append(SgkDevirKalemi(k.yil, k.ay, tutar - kullan))
    if yeni > 0:
        kalan.append(SgkDevirKalemi(g.yil, g.ay, yeni))
    return kullanilan, tuple(kalan)


def hesapla(g: BordroGirdi, p: Optional[ParametreSeti] = None) -> BordroSonuc:
    p = p or parametre(g.yil, g.ay)
    oran = p.gruplar[g.grup]
    gun = D(g.prim_gunu)
    ucret = D(g.ucret)
    au_devir = D(g.au_devir_matrah)
    tavan = p.sgk_tavan * gun / 30
    sabit_matrah = r2(p.asgari_brut * oran.sabit_matrah_orani * gun / 30) if oran.sabit_matrah_orani is not None else None
    devir_matrahi, _ = _sgk_devrini_hesapla(g, SIFIR, tavan if sabit_matrah is None else SIFIR, SIFIR)
    b = _Baglam(
        p=p, oran=oran, tavan=p.sgk_tavan * gun / 30, devir=D(g.devir_matrah),
        istisna_potansiyeli=(min(asgari_istisna_potansiyeli(au_devir, p), g.asgari_istisna_tavani) if g.asgari_istisna_tavani is not None else asgari_istisna_potansiyeli(au_devir, p)) if g.asgari_istisna_uygula and oran.gv_var else SIFIR,
        sabit_matrah=sabit_matrah, sgk_devir_matrahi=devir_matrahi,
    )

    # 1) Maaş: eksik günde hedef net = ücret x gün / 30 (günlük ücretlide ücret x gün)
    gunluk = g.ucret_sekli == "GÜNLÜK"
    hedef = ucret * gun if gunluk else ucret * gun / 30
    if g.aylik_brut is not None:
        maas = r2(g.aylik_brut)
    elif g.tahakkuk_sekli == "BRÜT":
        maas = r2(hedef)
    else:
        maas = _brutlestir(_Toplam(), hedef, b)
    t = _Toplam().ekle(maas)

    # 2) Fazla mesai (NET): saat ücreti = aylık net / (30 x 7,5). GÜNLÜK için aylık = ücret x 30 (AÇIK)
    saat_ucreti = (ucret * 30 if gunluk else ucret) / (30 * p.fm_gunluk_saat)
    kalemler: list[Kalem] = []
    fm_brut = SIFIR
    for ad, saat, carpan in (("F.MESAİ 1", g.fm1_saat, g.fm1_carpan), ("F.MESAİ 2", g.fm2_saat, g.fm2_carpan)):
        net = r2(saat_ucreti * D(saat) * D(carpan))
        if net > 0:
            if g.tahakkuk_sekli == "BRÜT":
                # brüt tahakkuklu: saat ücreti brüt ücretten, tutar brüttür; kalem neti ay netindeki artış (AÇIK: veri yok)
                x = net
                net = r2(_ay_neti(t.ekle(x), b) - _ay_neti(t, b))
            else:
                x = _brutlestir(t, net, b)
            t = t.ekle(x)
            fm_brut += x
            kalemler.append(Kalem(ad, net, x, True))

    # 3) Ek ödemeler, Zirve sırasıyla (bilinmeyen adlar sona, verildiği sırayla)
    sira = {ad: i for i, ad in enumerate(ODEME_SIRASI)}
    sair = SIFIR
    devir_uygun_brut = SIFIR
    for o in sorted(g.odemeler, key=lambda o: sira.get(o.ad, len(sira))):
        tutar = D(o.tutar)
        if tutar <= 0:
            continue
        gv_ist = o.gv_istisna
        if o.gv_istisna_maas_orani is not None:
            gv_ist = r2(maas * D(o.gv_istisna_maas_orani))
        limitler = (o.sgk_istisna, gv_ist, o.damga_istisna)
        bayraklar = (o.sgk_li, o.gv_li, o.damga_li)
        # Limitler BRÜT tutar üzerindendir (ör. günlük 300 TL yemek bedeli). Brüt ekseni limit noktalarında
        # dilimlere bölünür; her dilim kendi bayraklarıyla eklenir, net tutar karşılanınca durulur.
        noktalar = sorted({D(l) for l in limitler if l is not None and D(l) > 0})
        x = SIFIR
        disi = [SIFIR, SIFIR, SIFIR]
        kalan = tutar
        alt = SIFIR
        for ust in [*noktalar, None]:
            bay = [bayrak and not (l is not None and ust is not None and ust <= D(l))
                   for bayrak, l in zip(bayraklar, limitler)]
            if ust is None:
                px = r2(kalan) if o.brut_mu else _brutlestir(t, kalan, b, *bay)
            else:
                genislik = ust - alt
                ilk_devir_yuku = b.sgk_devir_matrahi > 0 and t.X == 0
                taban = SIFIR if ilk_devir_yuku else _ay_neti(t, b)
                kazanc = genislik if o.brut_mu else _ay_neti(t.ekle(genislik, *bay), b) - taban
                if kazanc >= kalan:
                    px = r2(kalan) if o.brut_mu or (not any(bay) and not ilk_devir_yuku) else _brutlestir(t, kalan, b, *bay)
                    ust = None
                else:
                    px = genislik
            t = t.ekle(px, *bay)
            for i, bayrak in enumerate(bayraklar):
                if bayrak and not bay[i]:
                    disi[i] += px
            x += px
            if ust is None:
                break
            kalan -= kazanc
            alt = ust
        sair += x
        if o.sgk_devir_uygun and o.sgk_li:
            devir_uygun_brut += max(x - disi[0], SIFIR)
        kalemler.append(Kalem(o.ad, tutar, x, o.sgk_li, o.gv_li, o.damga_li, *disi))

    # 4) Toplamlar ve kesintiler (matrah indiren kesintiler burada düşülür)
    X = t.X
    donem_sgk_brutu = max(t.S - D(g.sgk_matrah_indirimi), SIFIR)
    donem_sgk_matrahi = b.sabit_matrah if b.sabit_matrah is not None else r2(min(donem_sgk_brutu, b.tavan))
    devir_tavani = b.sabit_matrah if b.sabit_matrah is not None else b.tavan
    sgk_devir_yeni = SIFIR if b.sabit_matrah is not None else r2(min(devir_uygun_brut, max(donem_sgk_brutu - r2(devir_tavani), SIFIR)))
    devir_kullanilan, devir_kalan = _sgk_devrini_hesapla(g, donem_sgk_matrahi, devir_tavani, sgk_devir_yeni)
    sgk_matrahi = donem_sgk_matrahi + devir_kullanilan
    isci_sgk = r2(sgk_matrahi * oran.isci_sgk)
    isci_iss = r2(sgk_matrahi * oran.isci_issizlik)
    vergi_oncesi = max(X - t.Gh - D(g.gv_matrah_indirimi) - isci_sgk - isci_iss, SIFIR)
    indirim = SIFIR
    if g.engelli_derece:
        # Zirve uyumu (kullanıcı kararı): asgari istisna açıkken yalnız aşan matrah.
        # AÇIK: sınırın mevzuat yorumu docs/bordro-kurallari.md'de izlenir.
        indirim_tabani = p.asgari_gv_matrahi if g.asgari_istisna_uygula else SIFIR
        indirim = min(p.engelli_indirim[g.engelli_derece], max(vergi_oncesi - indirim_tabani, SIFIR))
    gv_matrahi = vergi_oncesi - indirim
    if not oran.gv_var:
        indirim, gv_matrahi = SIFIR, SIFIR
    gv = r2(gelir_vergisi(b.devir, gv_matrahi, p.gv_dilimleri))
    ist = min(r2(b.istisna_potansiyeli), gv)
    damga = r2(damga_vergisi(max(X - t.Dh - D(g.damga_matrah_indirimi), SIFIR), p)) if oran.damga_var else SIFIR
    sair_kes = D(g.sair_kesinti)
    net = X - isci_sgk - isci_iss - gv + ist - damga - sair_kes

    # 5) İşveren tarafı
    isv = r2(sgk_matrahi * oran.isveren_sgk)
    isv_iss = r2(sgk_matrahi * oran.isveren_issizlik)
    isv_ist = isveren_istisnasi(g, p, oran, sgk_matrahi, isv)
    toplam_prim = isci_sgk + isci_iss + isv + isv_iss

    return BordroSonuc(
        aylik_brut=maas, kalemler=tuple(kalemler), fazla_mesai_brut=fm_brut, sair_odeme_brut=sair,
        brut_toplam=X, sgk_matrahi=sgk_matrahi, isci_sgk=isci_sgk, isci_issizlik=isci_iss,
        vergi_indirimi=indirim, gv_matrahi=gv_matrahi, gelir_vergisi=gv, asgari_istisna=ist,
        damga=damga, sair_kesinti=sair_kes, net_odenecek=net,
        isveren_sgk=isv, isveren_issizlik=isv_iss, isveren_istisna=isv_ist,
        toplam_sgk_primi=toplam_prim, odenecek_sgk_primi=isci_sgk + isv,
        net_odenecek_sgk_primi=toplam_prim - isv_ist, toplam_maliyet=X + isv + isv_iss - isv_ist,
        tahakkuk_toplami=X + isv + isv_iss,
        odenecekler_toplami=net + (gv - ist) + damga + toplam_prim + sair_kes,
        sgk_devir_kullanilan=devir_kullanilan, sgk_devir_yeni=sgk_devir_yeni, sgk_devir_kalan=devir_kalan,
        devir_matrah_sonra=b.devir + gv_matrahi,
        # Zirve: prim günü 0 olan ayda A.Ü. matrahı artmaz (TZ2026 Ocak-Kasım: 25 kişi-ay)
        au_devir_matrah_sonra=au_devir + (p.asgari_gv_matrahi if g.asgari_istisna_uygula and g.prim_gunu != 0 else SIFIR),
    )

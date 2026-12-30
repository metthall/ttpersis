"""PDKS / puantaj Excel'i okuma (yazmaz). İki biçim tanınır:

- AYLIK: ay sayfası; kişi başına bir satır, GİRİŞ1 / ÇIKIŞ1 / MAĞAZA1 / TARİH1 … 31. gün.
- LISTE: Passgage dökümü; kişi-gün başına bir satır (Tarih, Sicil No, Giriş Saati, Çıkış Saati). İki hali var:
  kullanıcının Excel'indeki sayfa ("Personel", "İzin Türü" = hazır gün kodu) ve Passgage'dan indirilen ham
  "Tüm Personel Durumu" raporu ("Ad Soyad", "İzin Tipi" = izin adı, "Vardiya").

Saat yerine yazılan metin gün kodudur (Hİ, Yİ, R …); "?" basım yok demektir.
Ham rapordaki "Durum" okunmaz: Devamsız ve Vardiyasız günler kullanıcının ay sayfasında çok farklı kodlara
dönüşüyor (Kasım 2026), bu yüzden kodsuz bırakılır ve puantajda istisna olarak görünür.
"""
from __future__ import annotations

import calendar
import datetime as dt
import re
from pathlib import Path

from .excel import _harf, hucre

AYLIK, LISTE = "AYLIK", "LISTE"
BASLIK_ARAMA = 10
KAYIT_SINIRI = 100_000
# Ham rapordaki izin adı (_norm hali) -> gün kodu. Kaynak: kullanıcının Excel'indeki Params eşlemesi ve kod
# açıklamaları (2026-12-06). Listede olmayan ad ham haliyle gösterilir.
IZIN_KODLARI = {
    "HAFTALIK İZİN": "Hİ", "YILLIK İZİN": "Yİ", "ALACAK İZİN": "Aİ", "ÜCRETSİZ İZİN": "Üİ", "RAPOR": "R",
    "GÜNLÜK İZİN": "Gİ", "VEFAT İZNİ": "Cİ", "CENAZE İZNİ": "Cİ", "MAZERET İZNİ": "Mİ", "MAZARET İZNİ": "Mİ",
    "BABALIK İZNİ": "Dİ", "DOĞUM İZNİ": "Dİ", "DOĞUM İZİN": "Dİ", "DOĞUM SONRASI": "Dİ",
    "EVLİLİK İZNİ": "Eİ", "EVLENME İZNİ": "Eİ",
    "BAYRAM İZNİ": "Bİ", "23 NİSAN": "Bİ", "1 MAYIS": "Bİ", "19 MAYIS": "Bİ", "15 TEMMUZ": "Bİ",
    "30 AĞUSTOS": "Bİ", "29 EKİM": "Bİ",
}


def _norm(v) -> str:
    """Başlık karşılaştırması: Türkçe büyük harf, tek boşluk, sondaki '*' temizlenmiş."""
    if v is None:
        return ""
    temiz = " ".join(str(v).split()).rstrip("*").strip()
    return temiz.replace("i", "İ").replace("ı", "I").upper()


def _gun_gruplari_cikar(
    basliklar: list[str],
    ornekler: list[list[str]] | None = None,
) -> tuple[list[dict], dict[str, dict[int, int]]]:
    """Başlıklardan 1..31 gün bloklarını (ör. GİRİŞ1..31, G1..31) çıkarır."""
    gruplar: dict[str, dict] = {}
    harita: dict[str, dict[int, int]] = {}
    for idx, b in enumerate(basliklar):
        ham = " ".join(str(b).split()).rstrip("*").strip()
        m = re.match(r"^(.*?)[\s_\-\.]*(\d{1,2})$", ham)
        if not m:
            continue
        on_ek = m.group(1).strip()
        if not on_ek or on_ek.isdigit():
            continue
        gun = int(m.group(2))
        if not (1 <= gun <= 31):
            continue
        anahtar = _norm(on_ek)
        if not anahtar:
            continue
        gun_haritasi = harita.setdefault(anahtar, {})
        if gun in gun_haritasi:
            continue
        gun_haritasi[gun] = idx
        if anahtar not in gruplar:
            gruplar[anahtar] = {
                "onEk": on_ek,
                "ornekBaslik": ham,
                "ilkGun": gun,
                "ilkIdx": idx,
            }
        elif gun < gruplar[anahtar]["ilkGun"]:
            gruplar[anahtar].update(ornekBaslik=ham, ilkGun=gun, ilkIdx=idx)

    liste = []
    for anahtar, g in gruplar.items():
        ilk_idx = g["ilkIdx"]
        liste.append({
            "onEk": g["onEk"],
            "ornekBaslik": g["ornekBaslik"],
            "gunler": sorted(harita[anahtar].keys()),
            "ornekler": ornekler[ilk_idx] if ornekler and ilk_idx < len(ornekler) else [],
        })
    return liste, harita


def _bicim(baslik: list[str]) -> str | None:
    s = set(baslik)
    if "SİCİL NO" not in s:
        return None
    if {"GİRİŞ1", "ÇIKIŞ1", "TARİH1"} <= s:
        return AYLIK
    if {"TARİH", "GİRİŞ SAATİ", "ÇIKIŞ SAATİ"} <= s:
        return LISTE
    return None


def _baslik_bul(ws) -> tuple[int, str, list[str]] | None:
    ws.reset_dimensions()
    for no, r in enumerate(ws.iter_rows(max_row=BASLIK_ARAMA, values_only=True), start=1):
        b = [_norm(v) for v in r]
        tur = _bicim(b)
        if tur:
            return no, tur, b
    return None


def _saat_ve_kod(v) -> tuple[str | None, str | None]:
    """Giriş/çıkış hücresi -> ("SS:DD", None) | (None, kod) | (None, None)."""
    if isinstance(v, dt.datetime):
        v = v.time()
    if isinstance(v, dt.time):
        dakika = round((v.hour * 3600 + v.minute * 60 + v.second) / 60) % 1440
        return f"{dakika // 60:02d}:{dakika % 60:02d}", None
    if isinstance(v, (dt.timedelta, float)):
        gun = v.total_seconds() / 86400 if isinstance(v, dt.timedelta) else v
        dakika = round((gun % 1) * 1440) % 1440
        return f"{dakika // 60:02d}:{dakika % 60:02d}", None
    s = str(v).strip() if v is not None else ""
    if not s or s in ("?", "-"):
        return None, None
    p = s.split(":")
    if len(p) in (2, 3) and all(x.isdigit() for x in p) and int(p[0]) < 24 and int(p[1]) < 60:
        return f"{int(p[0]):02d}:{int(p[1]):02d}", None
    return None, s[:12]


def _excel_seri_tarih(v) -> str | None:
    """Excel seri tarih sayısını (1899-12-30 tabanlı) YYYY-AA-GG biçimine çevirir."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if 25569 <= v <= 73050:
            return (dt.date(1899, 12, 30) + dt.timedelta(days=int(v))).isoformat()
        return None
    if isinstance(v, str):
        s = v.strip()
        if re.fullmatch(r"\d{5}(?:\.0+)?", s):
            n = int(float(s))
            if 25569 <= n <= 73050:
                return (dt.date(1899, 12, 30) + dt.timedelta(days=n)).isoformat()
    return None


def _tarih(v) -> str | None:
    if isinstance(v, dt.datetime):
        return v.date().isoformat() if v.year > 1900 else None
    if isinstance(v, dt.date):
        return v.isoformat()
    seri = _excel_seri_tarih(v)
    if seri is not None:
        return seri
    s = str(v).strip() if v is not None else ""
    for f in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return dt.datetime.strptime(s, f).date().isoformat()
        except ValueError:
            pass
    return None


def _metin(v) -> str | None:
    h = hucre(v)
    return None if h is None else " ".join(str(h).split())


def _kayit(sicil, ad, gorev, lokasyon, tarih, giris, cikis, kod=None, lokasyon_kod=None) -> dict:
    g, gk = _saat_ve_kod(giris)
    c, ck = _saat_ve_kod(cikis)
    k = kod or gk or ck
    return {
        "sicil": sicil, "ad": ad, "gorev": gorev, "lokasyon": lokasyon,
        "lokasyonKod": lokasyon_kod, "tarih": tarih, "giris": g, "cikis": c, "kod": k,
    }


def _yeri(v):
    ad = _dolu_metin(v)
    return None if ad in ("0", "?") else ad


def _aylik_kayit(sicil, ad, gorev, kadro, kadro_kod, magaza, magaza_kod, t, g, c):
    # Günlük yer varsa kartın kodu o yerin adını gölgelememeli.
    yer, kod = _yeri(magaza), _yeri(magaza_kod)
    if not yer and not kod and magaza is None and magaza_kod is None:
        yer, kod = kadro, kadro_kod
    k = _kayit(sicil, ad, gorev, yer, t, g, c, None, kod)
    return {**k, "kadroLokasyon": kadro, "kadroLokasyonKod": kadro_kod}


def _aylik(satirlar, b: list[str]):
    i = {ad: n for n, ad in enumerate(b) if ad}
    al = lambda r, ad: r[i[ad]] if ad in i and i[ad] < len(r) else None
    for r in satirlar:
        sicil = _metin(al(r, "SİCİL NO"))
        ad = _metin(al(r, "ADI-SOYADI") or al(r, "ADI SOYADI") or al(r, "PERSONEL"))
        kadro = _yeri(al(r, "LOKASYON") or al(r, "LOKASYON ADI"))
        kadro_kod = _yeri(al(r, "LOKASYON KODU") or al(r, "LOKASYON KOD") or al(r, "MAĞAZA KODU") or al(r, "ŞUBE KODU"))
        if not sicil or sicil == "-":
            yield None if ad else False
            continue
        for gun in range(1, 32):
            g, c, t = al(r, f"GİRİŞ{gun}"), al(r, f"ÇIKIŞ{gun}"), _tarih(al(r, f"TARİH{gun}"))
            if t is None or (g is None and c is None):
                continue
            gun_kod = al(r, f"LOKASYON KODU{gun}") or al(r, f"MAĞAZA KODU{gun}")
            yield _aylik_kayit(sicil, ad, _metin(al(r, "GÖREVİ")), kadro, kadro_kod,
                               al(r, f"MAĞAZA{gun}"), gun_kod, t, g, c)


def _izin_kodu(tip: str, vardiya: str | None, bilgi: dict) -> str | None:
    """Ham rapor: izin adı -> gün kodu. "Hafta Tatili" altında asıl tür vardiya adında durur (Rapor, Günlük İzin)."""
    n = _norm(tip)
    if n == "SAATLİK İZİN":
        bilgi["saatlik"] += 1
        return None
    if n == "HAFTA TATİLİ":
        v = _norm(vardiya)
        if v in ("RAPOR", "GÜNLÜK İZİN"):
            return IZIN_KODLARI[v]
        if v != "FESİH":
            return "Hİ"
        tip, n = vardiya, v
    if n in IZIN_KODLARI:
        return IZIN_KODLARI[n]
    if "BAYRAMI" in n or n.startswith("BAYRAM "):
        return "Bİ"
    ham = tip[:12]
    bilgi["tanimsiz"][ham] = bilgi["tanimsiz"].get(ham, 0) + 1
    return ham


def _liste(satirlar, b: list[str], bilgi: dict):
    i = {ad: n for n, ad in enumerate(b) if ad}
    al = lambda r, ad: r[i[ad]] if ad in i and i[ad] < len(r) else None
    dolu = lambda v: v if v not in (None, "-") else None
    for r in satirlar:
        sicil = dolu(_metin(al(r, "SİCİL NO")))
        t = _tarih(al(r, "TARİH"))
        if not sicil or t is None:
            yield None if any(v is not None for v in r) else False
            continue
        kod = dolu(_metin(al(r, "İZİN TÜRÜ")))
        tip = dolu(_metin(al(r, "İZİN TİPİ")))
        if kod is None and tip is not None:
            kod = _izin_kodu(tip, _metin(al(r, "VARDİYA")), bilgi)
        yield _kayit(
            sicil, _metin(al(r, "PERSONEL") or al(r, "AD SOYAD")), _metin(al(r, "GÖREVİ")),
            dolu(_metin(al(r, "SUBEPUANTAJ") or al(r, "LOKASYON ADI") or al(r, "LOKASYON") or al(r, "ŞUBE"))),
            t, al(r, "GİRİŞ SAATİ"), al(r, "ÇIKIŞ SAATİ"), kod,
            dolu(_metin(al(r, "LOKASYON KODU") or al(r, "LOKASYON KOD") or al(r, "MAĞAZA KODU") or al(r, "ŞUBE KODU"))),
        )


def _birlestir(a: dict, b: dict) -> dict:
    """Aynı kişi-gün iki satır: en erken giriş, en geç çıkış; boş alanlar diğerinden."""
    girisler = [x for x in (a["giris"], b["giris"]) if x]
    cikislar = [x for x in (a["cikis"], b["cikis"]) if x]
    return {**a, "giris": min(girisler, default=None), "cikis": max(cikislar, default=None),
            "kod": a["kod"] or b["kod"], "lokasyon": a["lokasyon"] or b["lokasyon"],
            "lokasyonKod": a.get("lokasyonKod") or b.get("lokasyonKod"), "ad": a["ad"] or b["ad"]}


def _eslesme_deger(r, eslesme: dict, alan: str):
    sec = eslesme.get(alan)
    if not isinstance(sec, dict):
        return None
    if "sabit" in sec:
        return sec["sabit"]
    if "sutun" in sec:
        idx = sec["sutun"]
        if isinstance(idx, int) and 0 <= idx < len(r):
            return r[idx]
    return None


def _dolu_metin(v) -> str | None:
    m = _metin(v)
    return m if m not in (None, "-") else None


def _aylik_eslesmeli(satirlar, eslesme: dict, grup_harita: dict[str, dict[int, int]]):
    gun_sec = lambda alan: (
        grup_harita.get(_norm(eslesme[alan]["onEk"]), {})
        if isinstance(eslesme.get(alan), dict) and "onEk" in eslesme[alan]
        else {}
    )
    giris_g = gun_sec("gun_giris")
    cikis_g = gun_sec("gun_cikis")
    lok_kod_g = gun_sec("gun_lokasyon_kod")
    lok_g = gun_sec("gun_lokasyon")
    tarih_sec = eslesme.get("gun_tarih")
    sabit_donem = None
    tarih_g: dict[int, int] = {}
    if isinstance(tarih_sec, dict) and "sabit" in tarih_sec:
        s = str(tarih_sec["sabit"]).strip()
        m = re.match(r"^(\d{4})-(0[1-9]|1[0-2])$", s)
        if not m:
            raise ValueError("Sabit dönem YYYY-AA biçiminde olmalı (ör. 2026-12)")
        yil, ay = int(m.group(1)), int(m.group(2))
        sabit_donem = (yil, ay, calendar.monthrange(yil, ay)[1])
    elif isinstance(tarih_sec, dict) and "onEk" in tarih_sec:
        tarih_g = grup_harita.get(_norm(tarih_sec["onEk"]), {})

    al_idx = lambda r, harita, gun: r[harita[gun]] if gun in harita and harita[gun] < len(r) else None
    for r in satirlar:
        if not any(v is not None for v in r):
            continue
        sicil = _dolu_metin(_eslesme_deger(r, eslesme, "sicil"))
        ad = _metin(_eslesme_deger(r, eslesme, "ad"))
        gorev = _metin(_eslesme_deger(r, eslesme, "gorev"))
        kadro_kod = _yeri(_eslesme_deger(r, eslesme, "lokasyon_kod"))
        kadro = _yeri(_eslesme_deger(r, eslesme, "lokasyon"))
        if not sicil:
            yield None if ad else False
            continue
        for gun in range(1, 32):
            g = al_idx(r, giris_g, gun)
            c = al_idx(r, cikis_g, gun)
            if sabit_donem is not None:
                yil, ay, son_gun = sabit_donem
                t = f"{yil:04d}-{ay:02d}-{gun:02d}" if gun <= son_gun else None
            else:
                t = _tarih(al_idx(r, tarih_g, gun))
            if t is None or (g is None and c is None):
                continue
            yield _aylik_kayit(sicil, ad, gorev, kadro, kadro_kod,
                               al_idx(r, lok_g, gun), al_idx(r, lok_kod_g, gun), t, g, c)


def _liste_eslesmeli(satirlar, eslesme: dict, bilgi: dict):
    for r in satirlar:
        if not any(v is not None for v in r):
            continue
        sicil = _dolu_metin(_eslesme_deger(r, eslesme, "sicil"))
        t = _tarih(_eslesme_deger(r, eslesme, "tarih"))
        if not sicil or t is None:
            yield None
            continue
        kod = _dolu_metin(_eslesme_deger(r, eslesme, "izin_turu"))
        tip = _dolu_metin(_eslesme_deger(r, eslesme, "izin_tipi"))
        if kod is None and tip is not None:
            kod = _izin_kodu(tip, _metin(_eslesme_deger(r, eslesme, "vardiya")), bilgi)
        yield _kayit(
            sicil,
            _metin(_eslesme_deger(r, eslesme, "ad")),
            _metin(_eslesme_deger(r, eslesme, "gorev")),
            _dolu_metin(_eslesme_deger(r, eslesme, "lokasyon")),
            t,
            _eslesme_deger(r, eslesme, "giris"),
            _eslesme_deger(r, eslesme, "cikis"),
            kod,
            _dolu_metin(_eslesme_deger(r, eslesme, "lokasyon_kod")),
        )


def _ornek_metin(v, baslik_norm: str) -> str | None:
    if v is None:
        return None
    if isinstance(v, float) and not isinstance(v, bool) and 0 < v < 1 and ("GİRİŞ" in baslik_norm or "ÇIKIŞ" in baslik_norm):
        return _saat_ve_kod(v)[0]
    if isinstance(v, (int, float)) and not isinstance(v, bool) and "TARİH" in baslik_norm:
        seri = _excel_seri_tarih(v)
        if seri is not None:
            return seri
    h = hucre(v)
    return str(h) if h is not None else None


def _baslik_satiri_oku(ws, baslik_satiri: int) -> tuple[list[str], list[list[str]], int]:
    """Seçilen sayfanın başlık satırını, sütun başına en çok 3 örnek değeri ve dolu satır sayısını döndürür."""
    ws.reset_dimensions()
    satirlar = ws.iter_rows(min_row=baslik_satiri, values_only=True)
    ham_baslik = list(next(satirlar, ()))
    norm_baslik = [_norm(x) for x in ham_baslik]
    genislik = len(ham_baslik)
    ornekler: list[list[str]] = [[] for _ in range(genislik)]
    satir_sayisi = 0

    def genislet(yeni_len: int):
        nonlocal genislik
        if yeni_len > genislik:
            ornekler.extend([] for _ in range(yeni_len - genislik))
            genislik = yeni_len

    for r in satirlar:
        if not any(v is not None and str(v).strip() != "" for v in r):
            continue
        satir_sayisi += 1
        genislet(len(r))
        for idx, v in enumerate(r):
            if len(ornekler[idx]) >= 3:
                continue
            metin = _ornek_metin(v, norm_baslik[idx] if idx < len(norm_baslik) else "")
            if metin is not None:
                ornekler[idx].append(metin)

    while ham_baslik and ham_baslik[-1] is None and len(ham_baslik) > max(
        (i + 1 for i, o in enumerate(ornekler) if o), default=0
    ):
        ham_baslik.pop()
        genislik = max(len(ham_baslik), max((i + 1 for i, o in enumerate(ornekler) if o), default=0))
        ornekler = ornekler[:genislik]

    basliklar = []
    for i in range(genislik):
        b = hucre(ham_baslik[i]) if i < len(ham_baslik) else None
        basliklar.append(" ".join(str(b).split()) if b is not None else f"Sütun {_harf(i)}")
    return basliklar, ornekler[:genislik], satir_sayisi


def dosya_oku(
    yol: str,
    sayfa: str | None = None,
    baslik_satiri: int | None = None,
    bicim: str | None = None,
) -> dict:
    """Sütun eşleştirme için Excel sayfasının başlıklarını, örnek değerlerini ve gün bloklarını okur (yazmaz)."""
    from openpyxl import load_workbook

    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    if p.suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Yalnız .xlsx / .xlsm dosyaları okunur")
    if baslik_satiri is not None and baslik_satiri < 1:
        raise ValueError("Başlık satırı 1 veya daha büyük olmalı")
    wb = load_workbook(p, read_only=True, data_only=True)
    try:
        sayfa_bilgisi = []
        for ws in wb.worksheets:
            bulunan = _baslik_bul(ws)
            if bulunan:
                sayfa_bilgisi.append({"ad": ws.title, "bicim": bulunan[1], "baslikSatiri": bulunan[0]})
            else:
                sayfa_bilgisi.append({"ad": ws.title, "bicim": None, "baslikSatiri": 1})
        if not sayfa_bilgisi:
            raise ValueError("Dosyada çalışma sayfası bulunamadı")

        secilen = None
        if sayfa is not None:
            secilen = next((s for s in sayfa_bilgisi if s["ad"] == sayfa), None)
            if secilen is None:
                raise ValueError(f"Sayfa bulunamadı: {sayfa}")
        if secilen is None and bicim in (AYLIK, LISTE):
            secilen = next((s for s in sayfa_bilgisi if s["bicim"] == bicim), None)
        if secilen is None:
            secilen = next((s for s in sayfa_bilgisi if s["bicim"] is not None), sayfa_bilgisi[0])

        satir_no = baslik_satiri if baslik_satiri is not None else secilen["baslikSatiri"]
        ws = wb[secilen["ad"]]
        basliklar, ornekler, satir_sayisi = _baslik_satiri_oku(ws, satir_no)
        gun_gruplari, _ = _gun_gruplari_cikar(basliklar, ornekler)
        return {
            "dosya": p.name,
            "sayfalar": sayfa_bilgisi,
            "sayfa": secilen["ad"],
            "algilananBicim": secilen["bicim"],
            "baslikSatiri": satir_no,
            "basliklar": basliklar,
            "ornekler": ornekler,
            "gunGruplari": gun_gruplari,
            "satirSayisi": satir_sayisi,
        }
    finally:
        wb.close()


def _gunleri_topla(uretec, bilgi: dict) -> tuple[list[dict], list[str]]:
    gunler: dict[tuple[str, str], dict] = {}
    ortak_sicil: set[str] = set()
    sicilsiz = tekrar = 0
    for k in uretec:
        if k is None:
            sicilsiz += 1
        if not k:
            continue
        anahtar = (k["sicil"], k["tarih"])
        if anahtar in gunler:
            tekrar += 1
            if _norm(gunler[anahtar]["ad"]) != _norm(k["ad"]):
                ortak_sicil.add(k["sicil"])
            k = _birlestir(gunler[anahtar], k)
        gunler[anahtar] = k
        if len(gunler) > KAYIT_SINIRI:
            raise ValueError(f"Sayfada {KAYIT_SINIRI} kişi-günden fazla veri var; dosyayı bölün")
    uyarilar = []
    if sicilsiz:
        uyarilar.append(f"{sicilsiz} satırda sicil no veya tarih yok; atlandı.")
    if tekrar:
        uyarilar.append(f"{tekrar} kişi-gün birden çok satırda; en erken giriş ve en geç çıkış alındı.")
    if ortak_sicil:
        uyarilar.append(f"Aynı sicil no farklı adlarda ({', '.join(sorted(ortak_sicil)[:10])}); "
                        "bu kişilerin günleri tek kayıtta birleşti, Passgage'da sicilleri düzeltin.")
    if bilgi["tanimsiz"]:
        uyarilar.append("Kodu tanımlı olmayan izin adı ham haliyle alındı: "
                        + ", ".join(f"{ad} ({n} gün)" for ad, n in sorted(bilgi["tanimsiz"].items())) + ".")
    if bilgi["saatlik"]:
        uyarilar.append(f"{bilgi['saatlik']} saatlik izin gün koduna çevrilmedi; yalnız basımlar alındı.")
    return list(gunler.values()), uyarilar


def oku(
    yol: str,
    sayfa: str | None = None,
    bicim: str | None = None,
    baslik_satiri: int | None = None,
    eslesme: dict | None = None,
) -> dict:
    """sayfa verilmezse ve tanınan tek sayfa varsa o okunur; birden çoksa yalnız sayfa listesi döner.
    `eslesme` verilirse seçilen `bicim` ve `baslik_satiri` üzerinden sütun eşleştirmeli okuma yapılır.
    """
    from openpyxl import load_workbook

    p = Path(yol)
    if not p.is_file():
        raise FileNotFoundError(f"Dosya bulunamadı: {yol}")
    if p.suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Yalnız .xlsx / .xlsm dosyaları okunur")
    wb = load_workbook(p, read_only=True, data_only=True)
    try:
        if eslesme is not None:
            if bicim not in (AYLIK, LISTE):
                raise ValueError("Geçerli biçim seçilmeli (AYLIK veya LISTE)")
            satir_no = 1 if baslik_satiri is None else baslik_satiri
            if satir_no < 1:
                raise ValueError("Başlık satırı 1 veya daha büyük olmalı")
            adlar = [ws.title for ws in wb.worksheets]
            if not adlar:
                raise ValueError("Dosyada çalışma sayfası bulunamadı")
            hedef = sayfa if sayfa is not None else adlar[0]
            if hedef not in adlar:
                raise ValueError(f"Sayfa bulunamadı: {hedef}")
            taninan_sayfalar = []
            for ws_t in wb.worksheets:
                bulunan = _baslik_bul(ws_t)
                if ws_t.title == hedef:
                    taninan_sayfalar.append({"ad": hedef, "bicim": bicim})
                elif bulunan:
                    taninan_sayfalar.append({"ad": ws_t.title, "bicim": bulunan[1]})
            ws = wb[hedef]
            ws.reset_dimensions()
            satir_it = ws.iter_rows(min_row=satir_no, values_only=True)
            ham_baslik = list(next(satir_it, ()))
            baslik_str = [
                " ".join(str(hucre(v)).split()) if hucre(v) is not None else f"Sütun {_harf(i)}"
                for i, v in enumerate(ham_baslik)
            ]
            _, grup_harita = _gun_gruplari_cikar(baslik_str)
            bilgi: dict = {"saatlik": 0, "tanimsiz": {}}
            uretec = _aylik_eslesmeli(satir_it, eslesme, grup_harita) if bicim == AYLIK else _liste_eslesmeli(satir_it, eslesme, bilgi)
            kayitlar, uyarilar = _gunleri_topla(uretec, bilgi)
            return {
                "dosya": p.name,
                "sayfalar": taninan_sayfalar,
                "sayfa": hedef,
                "bicim": bicim,
                "kayitlar": kayitlar,
                "uyarilar": uyarilar,
            }

        taninan = {}
        for ws in wb.worksheets:
            bulunan = _baslik_bul(ws)
            if bulunan:
                taninan[ws.title] = bulunan
        if not taninan:
            raise ValueError("Dosyada puantaj sayfası tanınamadı: 'Sicil No' ile GİRİŞ1/ÇIKIŞ1/TARİH1 (ay sayfası) "
                             "ya da Tarih/Giriş Saati/Çıkış Saati (Passgage dökümü) başlıkları gerekli")
        sayfalar = [{"ad": ad, "bicim": t[1]} for ad, t in taninan.items()]
        sonuc = {"dosya": p.name, "sayfalar": sayfalar, "sayfa": None, "bicim": None, "kayitlar": [], "uyarilar": []}
        if sayfa is None and len(taninan) == 1:
            sayfa = next(iter(taninan))
        if sayfa is None:
            return sonuc
        if sayfa not in taninan:
            raise ValueError(f"Sayfa tanınmadı: {sayfa}")
        baslik_no, tur, baslik = taninan[sayfa]
        ws = wb[sayfa]
        ws.reset_dimensions()
        satirlar = ws.iter_rows(min_row=baslik_no + 1, values_only=True)
        bilgi = {"saatlik": 0, "tanimsiz": {}}
        uretec = _aylik(satirlar, baslik) if tur == AYLIK else _liste(satirlar, baslik, bilgi)
        kayitlar, uyarilar = _gunleri_topla(uretec, bilgi)
        sonuc.update(sayfa=sayfa, bicim=tur, kayitlar=kayitlar, uyarilar=uyarilar)
        return sonuc
    finally:
        wb.close()

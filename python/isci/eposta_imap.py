"""E-posta (Gmail / IMAP) eklerinden salt okunur Excel / CSV tablosu okuma modülü."""
from __future__ import annotations

import base64
import csv
import datetime as _dt
import email
import fnmatch
import imaplib
import io
import tempfile
from email.header import decode_header
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Callable

EXCEL_CSV_UZANTILARI = {".xlsx", ".xlsm", ".csv"}
_IMAP_AYLARI = ("", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _tarih_metni(ham: str | None) -> str:
    if not ham:
        return ""
    try:
        dt = parsedate_to_datetime(ham)
        if dt.tzinfo is not None:
            dt = dt.astimezone().replace(tzinfo=None)
        return dt.strftime("%Y-%m-%d %H:%M")
    except Exception:
        return str(ham).strip()[:25]


def _imap_since_tarihi(son_gun: int) -> str:
    hedef = _dt.date.today() - _dt.timedelta(days=max(0, son_gun - 1))
    return f"{hedef.day:02d}-{_IMAP_AYLARI[hedef.month]}-{hedef.year}"


def _baslik_coz(ham: str | None) -> str:
    if not ham:
        return ""
    parcalar: list[str] = []
    for veri, kodlama in decode_header(ham):
        if isinstance(veri, bytes):
            parcalar.append(veri.decode(kodlama or "utf-8", errors="replace"))
        else:
            parcalar.append(str(veri))
    return "".join(parcalar).strip()


def _desen_eslesir(ad: str, desen: str | None) -> bool:
    kirp = (desen or "").strip().lower()
    if not kirp:
        return True
    kucuk = ad.lower()
    if any(ch in kirp for ch in "*?[]"):
        return fnmatch.fnmatch(kucuk, kirp)
    return kirp in kucuk


def _ayirici_bul(ilk_satir: str) -> str:
    en_iyi = ","
    en_cok = -1
    for sep in (";", ",", "\t"):
        sayac = ilk_satir.count(sep)
        if sayac > en_cok:
            en_cok = sayac
            en_iyi = sep
    return en_iyi if en_cok > 0 else ","


def _benzersiz_sutunlar(ham_basliklar: list[str]) -> list[str]:
    kullanilan: set[str] = set()
    sonuc: list[str] = []
    for idx, b in enumerate(ham_basliklar):
        kok = (b or "").strip() or f"sutun_{idx + 1}"
        ad = kok
        n = 2
        while ad in kullanilan:
            ad = f"{kok}_{n}"
            n += 1
        kullanilan.add(ad)
        sonuc.append(ad)
    return sonuc


def _csv_bytes_oku(ham_bytes: bytes, azami_satir: int = 20000) -> dict[str, Any]:
    metin: str | None = None
    for enc in ("utf-8-sig", "cp1254", "latin-1"):
        try:
            metin = ham_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if metin is None:
        metin = ham_bytes.decode("utf-8", errors="replace")

    satirlar_metin = [s for s in metin.splitlines() if s.strip()]
    if not satirlar_metin:
        return {"sutunlar": [], "satirlar": [], "toplamSatir": 0}

    sep = _ayirici_bul(satirlar_metin[0])
    okuyucu = csv.reader(io.StringIO(metin), delimiter=sep)
    tum = [r for r in okuyucu if any(h.strip() for h in r)]
    if not tum:
        return {"sutunlar": [], "satirlar": [], "toplamSatir": 0}

    sutunlar = _benzersiz_sutunlar(tum[0])
    veri_satirlari = tum[1:]
    limit = max(1, min(int(azami_satir or 20000), 20000))
    sonuc: list[dict[str, Any]] = []
    for r in veri_satirlari[:limit]:
        nesne: dict[str, Any] = {}
        for i, col in enumerate(sutunlar):
            ham = r[i].strip() if i < len(r) and r[i] is not None else ""
            nesne[col] = None if ham == "" else ham
        sonuc.append(nesne)
    return {"sutunlar": sutunlar, "satirlar": sonuc, "toplamSatir": len(veri_satirlari)}


def dosya_paketi(ad: str, ham: bytes) -> dict[str, Any]:
    """Özgün dosya (aktarım ekranı bütün sayfalarıyla açabilsin); 15 MB üstü taşınmaz."""
    return {"dosyaAdi": ad, "dosyaB64": base64.b64encode(ham).decode("ascii")} if len(ham) <= 15 * 1024 * 1024 else {}


def tablo_bayttan_oku(
    dosya_adi: str,
    ham_bytes: bytes,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    azami_satir: int = 20000,
) -> dict[str, Any]:
    """Excel (.xlsx/.xlsm) veya CSV bayt içeriğini tabloya dönüştürür."""
    uzanti = Path(dosya_adi).suffix.lower()
    if uzanti == ".csv":
        return _csv_bytes_oku(ham_bytes, azami_satir)
    if uzanti not in (".xlsx", ".xlsm"):
        raise ValueError(f"Desteklenmeyen dosya uzantısı ({dosya_adi}). Yalnızca .xlsx, .xlsm ve .csv okunur.")

    from .excel import oku as excel_oku

    with tempfile.TemporaryDirectory(prefix="hrstudio_ek_") as gecici:
        yol = Path(gecici) / f"veri{uzanti}"
        yol.write_bytes(ham_bytes)
        k = excel_oku(str(yol), sayfa=(sayfa or "").strip() or None, baslik_satiri=int(baslik_satiri or 1))

    sutunlar = _benzersiz_sutunlar([str(b) for b in k["basliklar"]])
    limit = max(1, min(int(azami_satir or 20000), 20000))
    satirlar = [
        {sutunlar[i]: (s["h"][i] if i < len(s["h"]) else None) for i in range(len(sutunlar))}
        for s in k["satirlar"][:limit]
    ]
    return {"sutunlar": sutunlar, "satirlar": satirlar, "toplamSatir": len(k["satirlar"])}


def eposta_ekinden_tablolar(
    ham_mime_bytes: bytes,
    ek_deseni: str | None = None,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    azami_satir: int = 20000,
) -> list[dict[str, Any]]:
    """Ham MIME mesajındaki ölçüte uyan TÜM Excel/CSV eklerini çözer."""
    msg = email.message_from_bytes(ham_mime_bytes)
    konu = _baslik_coz(msg.get("Subject"))
    gonderen = _baslik_coz(msg.get("From"))
    tarih = _tarih_metni(msg.get("Date"))

    sonuclar: list[dict[str, Any]] = []
    for parca in msg.walk():
        if parca.get_content_maintype() == "multipart":
            continue
        dosya_adi = _baslik_coz(parca.get_filename())
        if not dosya_adi:
            continue
        if Path(dosya_adi).suffix.lower() not in EXCEL_CSV_UZANTILARI:
            continue
        if not _desen_eslesir(dosya_adi, ek_deseni):
            continue
        icerik = parca.get_payload(decode=True)
        if not icerik:
            continue
        tablo = tablo_bayttan_oku(
            dosya_adi,
            icerik,
            sayfa=sayfa,
            baslik_satiri=baslik_satiri,
            azami_satir=azami_satir,
        )
        sonuclar.append(
            {
                "dosya": dosya_adi,
                "gonderen": gonderen,
                "konu": konu,
                "tarih": tarih,
                "ham": icerik,
                **tablo,
            }
        )
    return sonuclar


def eposta_ekinden_tablo(
    ham_mime_bytes: bytes,
    ek_deseni: str | None = None,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    azami_satir: int = 20000,
) -> dict[str, Any]:
    """Ham MIME mesajından ilk eşleşen Excel/CSV ekini çıkarıp okur."""
    tablolar = eposta_ekinden_tablolar(
        ham_mime_bytes,
        ek_deseni=ek_deseni,
        sayfa=sayfa,
        baslik_satiri=baslik_satiri,
        azami_satir=azami_satir,
    )
    if not tablolar:
        raise FileNotFoundError(
            "Eşleşen e-postada ölçüte uyan (.xlsx / .xlsm / .csv) ek bulunamadı."
        )
    ilk = tablolar[0]
    konu = ilk.get("konu") or ""
    return {
        "sutunlar": ilk["sutunlar"],
        "satirlar": ilk["satirlar"],
        "toplamSatir": ilk["toplamSatir"],
        "bilgi": f"{ilk['dosya']}" + (f" · Konu: {konu[:60]}" if konu else ""),
    }


def _birlestir_alt_tablolar(alt_tablolar: list[dict[str, Any]], azami_satir: int) -> dict[str, Any]:
    if len(alt_tablolar) == 1:
        tek = alt_tablolar[0]
        konu = tek.get("konu") or ""
        return {
            "sutunlar": tek["sutunlar"],
            "satirlar": tek["satirlar"],
            "toplamSatir": tek["toplamSatir"],
            **dosya_paketi(tek["dosya"], tek["ham"]),
            "bilgi": f"{tek['dosya']}" + (f" · Konu: {konu[:60]}" if konu else ""),
        }

    meta_sutunlar = ["_dosya", "_mail_tarih", "_mail_konu", "_mail_gonderen"]
    gorulen = set(meta_sutunlar)
    dinamik_sutunlar: list[str] = []
    for t in alt_tablolar:
        for s in t["sutunlar"]:
            if s not in gorulen:
                gorulen.add(s)
                dinamik_sutunlar.append(s)

    limit = max(1, min(int(azami_satir or 20000), 20000))
    birlesik: list[dict[str, Any]] = []
    toplam = 0
    for t in alt_tablolar:
        toplam += int(t.get("toplamSatir") or len(t["satirlar"]))
        if len(birlesik) >= limit:
            continue
        meta = {
            "_dosya": t.get("dosya", ""),
            "_mail_tarih": t.get("tarih", ""),
            "_mail_konu": t.get("konu", ""),
            "_mail_gonderen": t.get("gonderen", ""),
        }
        for s in t["satirlar"]:
            if len(birlesik) >= limit:
                break
            birlesik.append({**meta, **s})

    return {
        "sutunlar": meta_sutunlar + dinamik_sutunlar,
        "satirlar": birlesik,
        "toplamSatir": toplam,
        "bilgi": f"{len(alt_tablolar)} e-posta/ek okundu",
    }


def eposta_ek_oku(
    sunucu: str,
    kullanici: str,
    parola: str,
    port: int | None = 993,
    klasor: str | None = "INBOX",
    gonderen: str | None = None,
    konu: str | None = None,
    ek_deseni: str | None = None,
    sadece_okunmamis: bool = False,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    zaman_asimi: int = 20,
    azami_satir: int = 20000,
    alim_modu: str = "EN_YENI",
    azami_mail: int = 20,
    son_gun: int = 0,
    baglanti_yapici: Callable[[str, int, int], Any] | None = None,
) -> dict[str, Any]:
    """IMAP sunucusuna salt okunur bağlanıp en yeni veya eşleşen tüm ekli e-postaları okur."""
    host = (sunucu or "").strip()
    user = (kullanici or "").strip()
    if not host:
        raise ValueError("IMAP sunucu adresi zorunludur (örn. imap.gmail.com).")
    if not user or not parola:
        raise ValueError("E-posta adresi ve Uygulama Şifresi zorunludur.")

    timeout = max(5, min(int(zaman_asimi or 20), 90))
    imap_port = int(port or 993)
    secili_klasor = (klasor or "").strip() or "INBOX"
    gonderen_filtre = (gonderen or "").strip().lower()
    konu_filtre = (konu or "").strip().lower()
    mod = (alim_modu or "EN_YENI").strip().upper()
    if mod not in ("EN_YENI", "TUMU"):
        mod = "EN_YENI"
    mail_limiti = 1 if mod == "EN_YENI" else max(1, min(int(azami_mail or 20), 50))
    tarama_limiti = 40 if mod == "EN_YENI" else 100

    con = (
        baglanti_yapici(host, imap_port, timeout)
        if baglanti_yapici is not None
        else imaplib.IMAP4_SSL(host, imap_port, timeout=timeout)
    )
    try:
        try:
            con.login(user, parola)
        except imaplib.IMAP4.error as exc:
            raise PermissionError(
                "IMAP girişi başarısız. Gmail kullanıyorsanız hesap şifresi yerine 16 haneli "
                "'Uygulama Şifresi' girin ve Gmail Ayarları > IMAP erişiminin açık olduğundan emin olun."
            ) from exc

        durum, _ = con.select(secili_klasor, readonly=True)
        if durum != "OK":
            durum, _ = con.select(f'"{secili_klasor}"', readonly=True)
        if durum != "OK":
            raise ValueError(f"IMAP klasörü/etiketi açılamadı: {secili_klasor}")

        kriterler: list[str] = []
        if sadece_okunmamis:
            kriterler.append("UNSEEN")
        if int(son_gun or 0) > 0:
            kriterler.extend(["SINCE", _imap_since_tarihi(int(son_gun))])
        if gonderen_filtre and gonderen_filtre.isascii():
            kriterler.extend(["FROM", f'"{gonderen_filtre}"'])
        if not kriterler:
            kriterler.append("ALL")

        durum, veri = con.search(None, *kriterler)
        if durum != "OK" or not veri or not veri[0]:
            raise FileNotFoundError("Belirtilen ölçütlere uyan e-posta bulunamadı.")

        idler = veri[0].split()
        alt_tablolar: list[dict[str, Any]] = []
        eklenen_mail = 0
        ek_sayaci = 0

        for mid in reversed(idler[-tarama_limiti:]):
            d, parca = con.fetch(mid, "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])")
            if d != "OK" or not parca or not isinstance(parca[0], tuple):
                continue
            hdr_msg = email.message_from_bytes(parca[0][1])
            from_val = _baslik_coz(hdr_msg.get("From")).lower()
            subj_val = _baslik_coz(hdr_msg.get("Subject")).lower()
            if gonderen_filtre and gonderen_filtre not in from_val:
                continue
            if konu_filtre and konu_filtre not in subj_val:
                continue

            d, icerik = con.fetch(mid, "(BODY.PEEK[])")
            if d != "OK" or not icerik or not isinstance(icerik[0], tuple):
                continue

            bulunanlar = eposta_ekinden_tablolar(
                icerik[0][1],
                ek_deseni=ek_deseni,
                sayfa=sayfa,
                baslik_satiri=baslik_satiri,
                azami_satir=azami_satir,
            )
            if not bulunanlar:
                # Eşleşen eki olmayan bilgilendirme maillerini atla
                continue

            eklenen_mail += 1
            for tablo in bulunanlar:
                ek_sayaci += 1
                tarih_ek = f" ({tablo['tarih'][:10]})" if tablo.get("tarih") else ""
                alt_tablolar.append(
                    {
                        "id": f"t{ek_sayaci}",
                        "baslik": f"{tablo['dosya']}{tarih_ek}",
                        **tablo,
                    }
                )
            if eklenen_mail >= mail_limiti:
                break

        if not alt_tablolar:
            raise FileNotFoundError("Ölçütlere uyan Excel/CSV ekli e-posta bulunamadı.")

        return _birlestir_alt_tablolar(alt_tablolar, azami_satir)
    finally:
        try:
            con.logout()
        except Exception:
            pass

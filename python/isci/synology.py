"""Synology NAS DSM File Station API üzerinden doğrudan dosya listeleme ve okuma modülü."""
from __future__ import annotations

import base64
import json
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

from .eposta_imap import EXCEL_CSV_UZANTILARI, _desen_eslesir, dosya_paketi, tablo_bayttan_oku

QC_SERV_URL = "https://global.quickconnect.to/Serv.php"
QC_HOST_RE = re.compile(r"^([a-zA-Z0-9-]+)\.(?:[a-z0-9-]+\.)*quickconnect\.to$", re.IGNORECASE)
QC_SADECE_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")

HATA_KODLARI: dict[int, str] = {
    100: "Bilinmeyen Synology API hatası.",
    101: "Geçersiz Synology API parametresi.",
    102: "İstenen API bileşeni NAS üzerinde etkin değil.",
    103: "API yöntemi bulunamadı.",
    104: "Synology API sürümü desteklenmiyor.",
    105: "Bu işlem için oturum kullanıcısının yetkisi yok (File Station yetkisi verin).",
    106: "Synology oturum süresi doldu.",
    119: "Geçersiz veya süresi dolmuş oturum kimliği (SID).",
    400: "Synology kullanıcı adı veya parola hatalı.",
    401: "Synology kullanıcı hesabı devre dışı.",
    402: "Bu kullanıcıya File Station / API erişim izni verilmemiş.",
    403: "Synology hesabında 2FA etkin — tek kullanımlık OTP kodu gerekiyor.",
    404: "2FA doğrulama kodu geçersiz.",
    407: "Çok fazla hatalı giriş nedeniyle IP geçici olarak engellendi.",
    408: "Synology parola süresi dolmuş.",
}


def synology_hata_mesaji(kod: int, varsayilan: str = "Synology isteği başarısız") -> str:
    return HATA_KODLARI.get(kod, f"{varsayilan} (hata kodu: {kod})")


def quickconnect_id_ayikla(girdi: str) -> str | None:
    """QuickConnect ID veya quickconnect.to linkinden kimliği çıkarır; doğrudan NAS adresi ise None döner."""
    kirp = (girdi or "").strip().rstrip("/")
    if not kirp:
        return None
    if "://" in kirp:
        p = urllib.parse.urlparse(kirp)
        host = (p.hostname or "").strip()
        m = QC_HOST_RE.match(host)
        if m and m.group(1).lower() not in ("global", "www"):
            return m.group(1)
        if host.lower() == "quickconnect.to" and p.path.strip("/"):
            ilk = p.path.strip("/").split("/")[0]
            if QC_SADECE_ID_RE.match(ilk):
                return ilk
        return None

    m = QC_HOST_RE.match(kirp)
    if m:
        return m.group(1)
    if kirp.lower().startswith("quickconnect.to/"):
        parca = kirp.split("/", 1)[1].split("/", 1)[0]
        if QC_SADECE_ID_RE.match(parca):
            return parca
    if QC_SADECE_ID_RE.match(kirp):
        return kirp
    return None


def _base_url_temizle(url: str) -> str:
    kirp = (url or "").strip().rstrip("/")
    if not kirp:
        raise ValueError("Synology DiskStation / QuickConnect ID veya DSM adresi zorunludur.")
    if "://" not in kirp:
        kirp = f"https://{kirp}"
    p = urllib.parse.urlparse(kirp)
    if p.scheme not in ("http", "https") or not p.netloc:
        raise ValueError("Synology DSM adresi http:// veya https:// ile başlamalıdır.")
    return f"{p.scheme}://{p.netloc}"


def _serv_cagir(
    url: str,
    payload: list[dict[str, Any]],
    acici: Callable[[urllib.request.Request, int], bytes] | None,
    timeout: int,
) -> list[dict[str, Any]]:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json; charset=UTF-8",
            "User-Agent": "HR-Studio/1.0",
        },
        method="POST",
    )
    if acici is not None:
        ham = acici(req, timeout)
    else:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl.create_default_context()) as resp:
            ham = resp.read()
    veri = json.loads(ham.decode("utf-8"))
    return veri if isinstance(veri, list) else []


def _pingpong_uygun_mu(
    aday_url: str,
    acici: Callable[[urllib.request.Request, int], bytes] | None,
    ssl_yoksay: bool,
    timeout: int = 4,
) -> bool:
    req = urllib.request.Request(f"{aday_url}/webman/pingpong.cgi?action=cors", method="GET")
    try:
        if acici is not None:
            ham = acici(req, timeout)
        else:
            ctx = ssl._create_unverified_context() if ssl_yoksay else ssl.create_default_context()
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                ham = resp.read()
        veri = json.loads(ham.decode("utf-8"))
        return bool(isinstance(veri, dict) and veri.get("success"))
    except Exception:
        return False


def _port_ekle(sema: str, host: str, port: int | str | None) -> str:
    p = int(port) if port else (443 if sema == "https" else 80)
    if (sema == "https" and p == 443) or (sema == "http" and p == 80):
        return f"{sema}://{host}"
    return f"{sema}://{host}:{p}"


def quickconnect_coz(
    qc_id: str,
    ssl_yoksay: bool = False,
    zaman_asimi: int = 20,
    acici: Callable[[urllib.request.Request, int], bytes] | None = None,
) -> str:
    """Synology QuickConnect ID'sini aktif NAS (LAN / DDNS / WAN / Relay) adresine çözer."""
    timeout = max(5, min(int(zaman_asimi or 20), 30))
    info_payload = [
        {
            "version": 1,
            "command": "get_server_info",
            "stop_when_error": False,
            "stop_when_success": False,
            "id": srv_id,
            "serverID": qc_id,
            "is_gofile": False,
        }
        for srv_id in ("dsm_portal_https", "dsm_portal")
    ]
    try:
        yanitlar = _serv_cagir(QC_SERV_URL, info_payload, acici, min(timeout, 15))
    except Exception as exc:
        raise ConnectionError(f"Synology QuickConnect sunucusuna bağlanılamadı: {exc}") from exc

    control_host = "global.quickconnect.to"
    adaylar: list[tuple[str, bool]] = []  # (url, lan_http_fallback_gerekli_ssl)
    basarili_var = False

    https_port: int | None = None
    http_port: int | None = None

    for y in yanitlar:
        if not isinstance(y, dict):
            continue
        kod = y.get("errno", y.get("result"))
        if kod not in (0, None) or ("errno" not in y and "result" not in y):
            continue
        basarili_var = True
        env = y.get("env") or {}
        if env.get("control_host"):
            control_host = str(env["control_host"])

        srv = y.get("server") or {}
        svc = y.get("service") or {}
        yid = y.get("id")
        if yid == "dsm_portal_https":
            https_port = int(svc.get("port") or 5001)
            ext_p = int(svc.get("ext_port") or https_port)
            for iface in srv.get("interface") or []:
                ip = str(iface.get("ip") or "").strip()
                if ip and ":" not in ip:
                    adaylar.append((_port_ekle("https", ip, https_port), True))
            ddns = str(srv.get("ddns") or "").strip()
            if ddns and ddns.upper() != "NULL":
                adaylar.append((_port_ekle("https", ddns, ext_p), ssl_yoksay))
            ext_ip = str((srv.get("external") or {}).get("ip") or "").strip()
            if ext_ip and ext_ip.upper() != "NULL":
                adaylar.append((_port_ekle("https", ext_ip, ext_p), ssl_yoksay))
        elif yid == "dsm_portal":
            http_port = int(svc.get("port") or 5000)
            for iface in srv.get("interface") or []:
                ip = str(iface.get("ip") or "").strip()
                if ip and ":" not in ip:
                    adaylar.append((_port_ekle("http", ip, http_port), True))

    if not basarili_var:
        raise RuntimeError(
            f"QuickConnect ID ('{qc_id}') çözümlenemedi. ID'yi ve Synology'de QuickConnect'in etkin olduğunu kontrol edin."
        )

    for aday, ic_ssl_izin in adaylar:
        if _pingpong_uygun_mu(aday, acici, bool(ssl_yoksay or ic_ssl_izin), timeout=min(4, timeout)):
            return aday

    # Doğrudan erişim yoksa QuickConnect Relay tüneli iste
    tunnel_url = f"https://{control_host}/Serv.php"
    tunnel_payload = [
        {
            "version": 1,
            "command": "request_tunnel",
            "stop_when_error": False,
            "stop_when_success": False,
            "id": srv_id,
            "serverID": qc_id,
            "is_gofile": False,
        }
        for srv_id in ("dsm_portal_https", "dsm_portal")
    ]
    tuneller = _serv_cagir(tunnel_url, tunnel_payload, acici, min(timeout, 15))
    for y in tuneller:
        if not isinstance(y, dict):
            continue
        kod = y.get("errno", y.get("result"))
        if kod not in (0, None):
            continue
        svc = y.get("service") or {}
        relay_host = str(svc.get("relay_dn") or svc.get("relay_ip") or "").strip()
        if relay_host:
            sema = "http" if y.get("id") == "dsm_portal" else "https"
            return _port_ekle(sema, relay_host, svc.get("relay_port"))

    raise RuntimeError(
        f"QuickConnect ID ('{qc_id}') için doğrudan bağlantı veya tünel kurulamadı. "
        "NAS cihazının açık ve QuickConnect servisinin bağlı olduğunu kontrol edin."
    )


class SynologyIstemci:
    """Synology File Station Web API istemcisi (parolalar URL'de değil POST gövdesinde gider)."""

    def __init__(
        self,
        base_url: str,
        ssl_yoksay: bool = False,
        zaman_asimi: int = 20,
        acici: Callable[[urllib.request.Request, int], bytes] | None = None,
    ) -> None:
        self.timeout = max(5, min(int(zaman_asimi or 20), 90))
        self.sid: str | None = None
        if acici is not None:
            self._acici = acici
        else:
            ctx = ssl._create_unverified_context() if ssl_yoksay else ssl.create_default_context()

            def _varsayilan_acici(req: urllib.request.Request, t: int) -> bytes:
                with urllib.request.urlopen(req, timeout=t, context=ctx) as resp:
                    return resp.read()

            self._acici = _varsayilan_acici

        qc_id = quickconnect_id_ayikla(base_url)
        if qc_id:
            self.base_url = quickconnect_coz(
                qc_id,
                ssl_yoksay=ssl_yoksay,
                zaman_asimi=self.timeout,
                acici=acici,
            )
        else:
            self.base_url = _base_url_temizle(base_url)

    def _cagir_ham(self, endpoint: str, params: dict[str, Any], post: bool = False) -> bytes:
        temiz = {k: v for k, v in params.items() if v is not None}
        if post:
            govde = urllib.parse.urlencode(temiz).encode("utf-8")
            req = urllib.request.Request(
                f"{self.base_url}/webapi/{endpoint}",
                data=govde,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                method="POST",
            )
        else:
            qs = urllib.parse.urlencode(temiz)
            req = urllib.request.Request(f"{self.base_url}/webapi/{endpoint}?{qs}", method="GET")
        try:
            return self._acici(req, self.timeout)
        except urllib.error.URLError as exc:
            raise ConnectionError(f"Synology NAS'a bağlanılamadı ({self.base_url}): {exc.reason}") from exc

    def _cagir_json(self, endpoint: str, params: dict[str, Any], post: bool = False) -> dict[str, Any]:
        ham = self._cagir_ham(endpoint, params, post=post)
        veri = json.loads(ham.decode("utf-8"))
        if not veri.get("success"):
            kod = int((veri.get("error") or {}).get("code") or 0)
            raise RuntimeError(synology_hata_mesaji(kod))
        return veri.get("data") or {}

    def giris(self, kullanici: str, parola: str, otp_kodu: str | None = None) -> str:
        if not (kullanici or "").strip() or not parola:
            raise ValueError("Synology kullanıcı adı ve parola zorunludur.")
        params: dict[str, Any] = {
            "api": "SYNO.API.Auth",
            "version": 3,
            "method": "login",
            "account": kullanici.strip(),
            "passwd": parola,
            "session": "FileStation",
            "format": "sid",
        }
        if (otp_kodu or "").strip():
            params["otp_code"] = otp_kodu.strip()
        data = self._cagir_json("auth.cgi", params, post=True)
        sid = data.get("sid")
        if not sid:
            raise RuntimeError("Synology oturum kimliği (SID) alınamadı.")
        self.sid = str(sid)
        return self.sid

    def cikis(self) -> None:
        if not self.sid:
            return
        try:
            self._cagir_ham(
                "auth.cgi",
                {
                    "api": "SYNO.API.Auth",
                    "version": 3,
                    "method": "logout",
                    "session": "FileStation",
                    "_sid": self.sid,
                },
                post=True,
            )
        except Exception:
            pass
        finally:
            self.sid = None

    def klasor_listele(self, yol: str | None = None) -> list[dict[str, Any]]:
        temiz_yol = (yol or "").strip()
        if not temiz_yol or temiz_yol == "/":
            data = self._cagir_json(
                "entry.cgi",
                {
                    "api": "SYNO.FileStation.List",
                    "version": 2,
                    "method": "list_share",
                    "additional": '["time"]',
                    "_sid": self.sid,
                },
            )
            ogeler = data.get("shares") or []
            return [
                {"ad": o["name"], "yol": o["path"], "klasor": True, "mtime": 0}
                for o in ogeler
            ]

        data = self._cagir_json(
            "entry.cgi",
            {
                "api": "SYNO.FileStation.List",
                "version": 2,
                "method": "list",
                "folder_path": temiz_yol,
                "sort_by": "mtime",
                "sort_direction": "desc",
                "additional": '["time","size"]',
                "_sid": self.sid,
            },
        )
        ogeler = data.get("files") or []
        sonuc: list[dict[str, Any]] = []
        for o in ogeler:
            zaman = ((o.get("additional") or {}).get("time") or {})
            mtime = int(zaman.get("mtime") or 0)
            boyut = int((o.get("additional") or {}).get("size") or 0)
            sonuc.append(
                {
                    "ad": o["name"],
                    "yol": o["path"],
                    "klasor": bool(o.get("isdir")),
                    "mtime": mtime,
                    "boyut": boyut,
                }
            )
        return sonuc

    def dosya_indir(self, dosya_yolu: str) -> bytes:
        return self._cagir_ham(
            "entry.cgi",
            {
                "api": "SYNO.FileStation.Download",
                "version": 2,
                "method": "download",
                "path": dosya_yolu,
                "mode": "download",
                "_sid": self.sid,
            },
        )


def synology_klasorler(
    url: str,
    kullanici: str,
    parola: str,
    yol: str | None = None,
    ssl_yoksay: bool = False,
    otp_kodu: str | None = None,
    zaman_asimi: int = 20,
    ayrinti: bool = False,
    acici: Callable[[urllib.request.Request, int], bytes] | None = None,
) -> list[dict[str, Any]]:
    """Synology paylaşılan klasörlerini veya belirtilen dizin içeriğini listeler."""
    istemci = SynologyIstemci(url, ssl_yoksay=ssl_yoksay, zaman_asimi=zaman_asimi, acici=acici)
    istemci.giris(kullanici, parola, otp_kodu=otp_kodu)
    try:
        ogeler = istemci.klasor_listele(yol)
        return [
            {"ad": o["ad"], "yol": o["yol"], "klasor": o["klasor"]}
            | ({"boyut": o.get("boyut", 0), "mtime": o["mtime"]} if ayrinti else {})
            for o in ogeler
        ]
    finally:
        istemci.cikis()


def synology_indir(
    url: str,
    kullanici: str,
    parola: str,
    yol: str,
    azami_bayt: int,
    ssl_yoksay: bool = False,
    otp_kodu: str | None = None,
    zaman_asimi: int = 60,
    acici: Callable[[urllib.request.Request, int], bytes] | None = None,
) -> dict[str, str]:
    """NAS'taki tek dosyayı olduğu gibi okur. Boyut indirmeden önce klasör listesinden denetlenir."""
    klasor, _, ad = (yol or "").strip().rpartition("/")
    if not klasor or not ad:
        raise ValueError("Synology dosya yolu zorunludur (örn. /paylasim/rapor.xlsx).")
    istemci = SynologyIstemci(url, ssl_yoksay=ssl_yoksay, zaman_asimi=zaman_asimi, acici=acici)
    istemci.giris(kullanici, parola, otp_kodu=otp_kodu)
    try:
        dosya = next((o for o in istemci.klasor_listele(klasor) if o["ad"] == ad and not o["klasor"]), None)
        if dosya is None:
            raise FileNotFoundError(f"Dosya NAS'ta bulunamadı: {ad}")
        if dosya["boyut"] > azami_bayt:
            raise ValueError(f"{ad} çok büyük (en çok {azami_bayt // (1024 * 1024)} MB); dosyayı bilgisayardan seçin")
        ham = istemci.dosya_indir(dosya["yol"])
        if len(ham) > azami_bayt:
            raise ValueError(f"{ad} çok büyük (en çok {azami_bayt // (1024 * 1024)} MB); dosyayı bilgisayardan seçin")
        if ham[:1] == b"{":  # DSM hatayı dosya yerine JSON olarak döndürür
            try:
                yanit = json.loads(ham)
            except ValueError:
                yanit = None
            if isinstance(yanit, dict) and yanit.get("success") is False:
                raise RuntimeError(synology_hata_mesaji(int((yanit.get("error") or {}).get("code") or 0)))
        return {"dosyaB64": base64.b64encode(ham).decode("ascii")}
    finally:
        istemci.cikis()


def synology_oku(
    url: str,
    kullanici: str,
    parola: str,
    yol: str,
    dosya_deseni: str | None = None,
    sayfa: str | None = None,
    baslik_satiri: int = 1,
    ssl_yoksay: bool = False,
    otp_kodu: str | None = None,
    zaman_asimi: int = 20,
    azami_satir: int = 20000,
    acici: Callable[[urllib.request.Request, int], bytes] | None = None,
) -> dict[str, Any]:
    """Synology NAS'taki belirli bir Excel/CSV dosyasını veya klasördeki en güncel dosyayı okur."""
    hedef_yol = (yol or "").strip()
    if not hedef_yol:
        raise ValueError("Synology klasör veya dosya yolu zorunludur (örn. /paylasim/raporlar).")

    istemci = SynologyIstemci(url, ssl_yoksay=ssl_yoksay, zaman_asimi=zaman_asimi, acici=acici)
    istemci.giris(kullanici, parola, otp_kodu=otp_kodu)
    try:
        uzanti = Path(hedef_yol).suffix.lower()
        if uzanti in EXCEL_CSV_UZANTILARI:
            dosya_yolu = hedef_yol
            dosya_adi = Path(hedef_yol).name
        else:
            ogeler = istemci.klasor_listele(hedef_yol)
            dosyalar = [
                o
                for o in ogeler
                if not o["klasor"]
                and not o["ad"].startswith("~$")
                and Path(o["ad"]).suffix.lower() in EXCEL_CSV_UZANTILARI
                and _desen_eslesir(o["ad"], dosya_deseni)
            ]
            dosyalar.sort(key=lambda x: x["mtime"], reverse=True)
            if not dosyalar:
                raise FileNotFoundError(
                    f"Synology dizininde ({hedef_yol}) ölçüte uyan (.xlsx / .xlsm / .csv) dosya bulunamadı."
                )
            dosya_yolu = dosyalar[0]["yol"]
            dosya_adi = dosyalar[0]["ad"]

        ham_bytes = istemci.dosya_indir(dosya_yolu)
        sonuc = tablo_bayttan_oku(
            dosya_adi,
            ham_bytes,
            sayfa=sayfa,
            baslik_satiri=baslik_satiri,
            azami_satir=azami_satir,
        )
        sonuc.update(dosya_paketi(dosya_adi, ham_bytes))
        sonuc["bilgi"] = dosya_adi
        return sonuc
    finally:
        istemci.cikis()

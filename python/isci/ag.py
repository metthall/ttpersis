"""Windows ağ paylaşımına kullanıcı adı ve parolayla oturum açma (sürücü harfi vermez, parola komut satırına yazılmaz)."""
from __future__ import annotations

import sys

HATALAR = {
    5: "Bu kullanıcının paylaşılan klasöre izni yok",
    53: "Bilgisayar ağda bulunamadı; açık ve aynı ağda olduğundan emin olun",
    67: "Bu adda bir paylaşım yok; paylaşım adını kontrol edin",
    86: "Kullanıcı adı ya da parola yanlış",
    1326: "Kullanıcı adı ya da parola yanlış",
    1327: "Windows bu hesaba izin vermedi; parolası boş hesapla bağlanılamaz",
    1331: "Bu Windows hesabı kapalı",
    1909: "Bu Windows hesabı çok fazla yanlış parola yüzünden kilitlendi",
}
ZATEN_BAGLI = 1219  # aynı bilgisayara başka kullanıcıyla açık oturum var: onunla okunabiliyorsa sorun değildir


def baglan(yol: str, kullanici: str, parola: str) -> dict:
    if sys.platform != "win32":
        raise RuntimeError("Kullanıcı adıyla ağ klasörüne bağlanma yalnız Windows sunucuda çalışır")
    import ctypes
    from ctypes import wintypes as w

    class Kaynak(ctypes.Structure):  # NETRESOURCEW
        _fields_ = [("dwScope", w.DWORD), ("dwType", w.DWORD), ("dwDisplayType", w.DWORD), ("dwUsage", w.DWORD),
                    ("lpLocalName", w.LPWSTR), ("lpRemoteName", w.LPWSTR), ("lpComment", w.LPWSTR), ("lpProvider", w.LPWSTR)]

    f = ctypes.WinDLL("mpr").WNetAddConnection2W
    f.argtypes = [ctypes.POINTER(Kaynak), w.LPCWSTR, w.LPCWSTR, w.DWORD]
    f.restype = w.DWORD
    kod = f(ctypes.byref(Kaynak(dwType=1, lpRemoteName=yol)), parola, kullanici, 4)  # 1: disk, 4: CONNECT_TEMPORARY
    if kod not in (0, ZATEN_BAGLI):
        raise ValueError(HATALAR.get(kod, f"Ağ klasörüne bağlanılamadı (Windows hatası {kod})"))
    return {"baskaOturum": kod == ZATEN_BAGLI}


def suruculer() -> list[dict]:
    """HKEY_USERS\\<kullanıcı>\\Network: oturumu açık kullanıcıların kalıcı eşlediği sürücüler (SYSTEM bunları sürücü olarak göremez)."""
    if sys.platform != "win32":
        return []
    import winreg

    return _suruculer(winreg)


def _alt_anahtarlar(winreg, anahtar) -> list[str]:
    return [winreg.EnumKey(anahtar, i) for i in range(winreg.QueryInfoKey(anahtar)[0])]


def _suruculer(winreg) -> list[dict]:
    bulunan: dict[str, str] = {}
    for sid in _alt_anahtarlar(winreg, winreg.HKEY_USERS):
        try:
            with winreg.OpenKey(winreg.HKEY_USERS, f"{sid}\\Network") as ag:
                for harf in _alt_anahtarlar(winreg, ag):
                    with winreg.OpenKey(ag, harf) as s:
                        yol = str(winreg.QueryValueEx(s, "RemotePath")[0])
                    if len(harf) == 1 and yol.startswith("\\\\"):
                        bulunan.setdefault(f"{harf.upper()}:", yol)
        except OSError:  # ağ sürücüsü olmayan ya da okunamayan kullanıcı
            continue
    return [{"harf": h, "yol": bulunan[h]} for h in sorted(bulunan)]

"""Çalıştırma: python -m isci   (stdin'den istek satırları okur, stdout'a yanıt yazar)."""
import json
import sys
import traceback

from .yontemler import YONTEMLER, log


def main() -> None:
    cikis = open(sys.stdout.fileno(), "w", encoding="utf-8", buffering=1, closefd=False)
    sys.stdout = sys.stderr  # kütüphanelerin print'leri protokolü bozmasın
    giris = open(sys.stdin.fileno(), "r", encoding="utf-8", closefd=False)
    log("isci: hazır")
    for satir in giris:
        satir = satir.strip()
        if not satir:
            continue
        istek_id = None
        try:
            istek = json.loads(satir)
            istek_id = istek.get("id")
            fn = YONTEMLER.get(istek.get("yontem", ""))
            if fn is None:
                raise LookupError(f"Bilinmeyen yöntem: {istek.get('yontem')}")
            yanit = {"id": istek_id, "sonuc": fn(**(istek.get("parametre") or {}))}
        except Exception as e:  # noqa: BLE001 — her hata istemciye döner, işçi ayakta kalır
            log(traceback.format_exc())
            yanit = {"id": istek_id, "hata": {"tur": type(e).__name__, "mesaj": str(e)}}
        cikis.write(json.dumps(yanit, ensure_ascii=False) + "\n")
        cikis.flush()


if __name__ == "__main__":
    main()

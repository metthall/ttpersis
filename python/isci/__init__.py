"""Bordro Modülü Python işçisi: Electron ana süreçle stdio üzerinden satır bazlı JSON-RPC.

İstek:  {"id": 1, "yontem": "excel.ozet", "parametre": {"yol": "C:/.../a.xlsx"}}
Yanıt:  {"id": 1, "sonuc": {...}}  veya  {"id": 1, "hata": {"tur": "ValueError", "mesaj": "..."}}

Kurallar: veritabanına YAZMAZ (sonuç döndürür, ana süreç kaydeder); dosyalar yol ile verilir;
stdout yalnız protokol içindir, loglar stderr'e gider.
"""
from .yontemler import YONTEMLER, yontem  # noqa: F401
from . import belge  # noqa: E402,F401 — belge.* / pdf.* / sablon.* yöntemlerini kaydeder
from . import betik  # noqa: E402,F401 — betik.calistir (Maaş Çalışmaları Python betiği)
from . import tablo  # noqa: E402,F401 — tablo.oku (xlsx/csv içe aktarma)
from . import taseron  # noqa: E402,F401 — taseron.* (puantaj Excel, SGK hizmet listesi, e-Fatura okuma)
from . import sgk_rapor  # noqa: E402,F401 — sgkrapor.oku (SGK iş göremezlik raporu PDF/resim)
from . import belge_oku  # noqa: E402,F401 — belgeoku.oku (Belge Okuyucu: tablo, PDF sözcükleri, OCR için sayfa resmi)
from . import cikti  # noqa: E402,F401 — cikti.xlsx / cikti.pdf / xml.dogrula (sunucu çıktıları)
from . import grafik  # noqa: E402,F401 — grafik.uret (koyu-neon / açık baskı görsel rapor)
from . import analiz  # noqa: E402,F401 — analiz.* (izole Python sandbox, 45 hazır analiz, ileri grafik)
from . import ofis_uret  # noqa: E402,F401 — ofis.* (xlsx, pdf, docx, pptx üretim, dosya okuma, fark)

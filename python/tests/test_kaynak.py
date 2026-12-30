"""Veri Kaynakları bağlayıcıları: harici SQL, e-posta eki, Synology. Veriler UYDURMADIR; ağa çıkılmaz."""
import pytest
from test_isci import isci  # noqa: F401 — işçi süreci fikstürü


def test_harici_sql_salt_okunur(isci, tmp_path):
    import sqlite3

    db = tmp_path / "harici.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE satis (kod TEXT, ciro INTEGER)")
    con.execute("INSERT INTO satis VALUES ('MG01', 125000)")
    con.execute("INSERT INTO satis VALUES ('MG02', 98000)")
    con.commit()
    con.close()

    ok = isci({
        "id": 6,
        "yontem": "harici_sql.sorgula",
        "parametre": {"motor": "SQLITE", "veritabani": str(db), "sorgu": "SELECT kod, ciro FROM satis ORDER BY kod"},
    })["sonuc"]
    assert ok["sutunlar"] == ["kod", "ciro"]
    assert ok["satirlar"] == [{"kod": "MG01", "ciro": 125000}, {"kod": "MG02", "ciro": 98000}]

    for kotu in ["DELETE FROM satis", "SELECT * INTO kopya FROM satis", "SELECT '/*', 1 INTO OUTFILE 'x' , '*/'", "SELECT 1 /*!50000 INTO OUTFILE 'x' */", "SELECT 1; DROP TABLE satis", "WITH x AS (DELETE FROM satis) SELECT 1"]:
        err = isci({
            "id": 7,
            "yontem": "harici_sql.sorgula",
            "parametre": {"motor": "SQLITE", "veritabani": str(db), "sorgu": kotu},
        })
        assert "hata" in err and err["hata"]["tur"] == "ValueError"


def test_eposta_ekinden_tablo_cozme(tmp_path):
    from email.header import Header
    from email.message import EmailMessage
    from openpyxl import Workbook
    from isci.eposta_imap import eposta_ekinden_tablo

    wb = Workbook()
    ws = wb.active
    ws.append(["Sicil", "Ad", "ÇalışmaSaati"])
    ws.append(["101", "Deneme", "45:00"])
    xlsx_yolu = tmp_path / "passgage_rapor.xlsx"
    wb.save(xlsx_yolu)

    msg = EmailMessage()
    msg["From"] = "noreply@passgage.com"
    msg["Subject"] = str(Header("Günlük Passgage Puantaj Raporu — Şube", "utf-8"))
    msg.set_content("Ekte bulunmaktadır.")
    msg.add_attachment(
        xlsx_yolu.read_bytes(),
        maintype="application",
        subtype="vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename="gunluk_passgage_rapor.xlsx",
    )
    msg.add_attachment(
        "\ufeffkod;ciro\nMG01;12500\n".encode("utf-8"),
        maintype="text",
        subtype="csv",
        filename="ek_ciro.csv",
    )

    sonuc_xlsx = eposta_ekinden_tablo(msg.as_bytes(), ek_deseni="*passgage*.xlsx")
    assert sonuc_xlsx["sutunlar"] == ["Sicil", "Ad", "ÇalışmaSaati"]
    assert sonuc_xlsx["satirlar"] == [{"Sicil": "101", "Ad": "Deneme", "ÇalışmaSaati": "45:00"}]
    assert "gunluk_passgage_rapor.xlsx" in sonuc_xlsx["bilgi"]

    sonuc_csv = eposta_ekinden_tablo(msg.as_bytes(), ek_deseni="*.csv")
    assert sonuc_csv["sutunlar"] == ["kod", "ciro"]
    assert sonuc_csv["satirlar"] == [{"kod": "MG01", "ciro": "12500"}]


def test_synology_akim_ve_hata_cevirisi():
    import json
    import urllib.parse
    from isci.synology import synology_klasorler, synology_oku

    cagrilar = []

    def mock_acici(req, _timeout):
        url = req.full_url
        govde = req.data.decode("utf-8") if req.data else ""
        cagrilar.append((req.get_method(), url, govde))
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(url).query or govde)
        api = qs.get("api", [""])[0]
        method = qs.get("method", [""])[0]

        if api == "SYNO.API.Auth" and method == "login":
            assert req.get_method() == "POST"
            if qs.get("passwd", [""])[0] == "2fa":
                return json.dumps({"success": False, "error": {"code": 403}}).encode("utf-8")
            if qs.get("passwd", [""])[0] != "dogru":
                return json.dumps({"success": False, "error": {"code": 400}}).encode("utf-8")
            return json.dumps({"success": True, "data": {"sid": "SID_TEST_1"}}).encode("utf-8")
        if api == "SYNO.API.Auth" and method == "logout":
            return json.dumps({"success": True}).encode("utf-8")
        if api == "SYNO.FileStation.List" and method == "list_share":
            return json.dumps({"success": True, "data": {"shares": [{"name": "passgage", "path": "/passgage"}]}}).encode("utf-8")
        if api == "SYNO.FileStation.List" and method == "list":
            return json.dumps({
                "success": True,
                "data": {
                    "files": [
                        {"name": "eski.csv", "path": "/passgage/eski.csv", "isdir": False, "additional": {"time": {"mtime": 100}}},
                        {"name": "~$kilit.xlsx", "path": "/passgage/~$kilit.xlsx", "isdir": False, "additional": {"time": {"mtime": 999}}},
                        {"name": "yeni_rapor.csv", "path": "/passgage/yeni_rapor.csv", "isdir": False, "additional": {"time": {"mtime": 200}}},
                    ]
                },
            }).encode("utf-8")
        if api == "SYNO.FileStation.Download":
            return "kod;ciro\nMG01;42000\n".encode("utf-8")
        raise AssertionError(f"Beklenmeyen çağrı: {api}.{method}")

    paylasimlar = synology_klasorler("https://192.168.1.50:5001", "metin", "dogru", acici=mock_acici)
    assert paylasimlar == [{"ad": "passgage", "yol": "/passgage", "klasor": True}]

    sonuc = synology_oku("https://192.168.1.50:5001", "metin", "dogru", "/passgage", acici=mock_acici)
    assert sonuc["sutunlar"] == ["kod", "ciro"]
    assert sonuc["satirlar"] == [{"kod": "MG01", "ciro": "42000"}]
    assert sonuc["bilgi"] == "yeni_rapor.csv"
    assert sonuc["dosyaAdi"] == "yeni_rapor.csv" and sonuc["dosyaB64"]
    assert any("method=logout" in g for _m, _u, g in cagrilar)

    with pytest.raises(RuntimeError, match="2FA"):
        synology_oku("https://192.168.1.50:5001", "metin", "2fa", "/passgage", acici=mock_acici)

    with pytest.raises(RuntimeError, match="parola hatalı"):
        synology_oku("https://192.168.1.50:5001", "metin", "yanlis", "/passgage", acici=mock_acici)


def test_synology_tek_dosya_indirme():
    import base64
    import json
    import urllib.parse
    from isci.synology import synology_indir, synology_klasorler

    icerik = {"ham": b"%PDF-1.4 deneme"}

    def acici(req, _timeout):
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(req.full_url).query or (req.data or b"").decode())
        api, method = qs["api"][0], qs["method"][0]
        if api == "SYNO.API.Auth":
            return json.dumps({"success": True, "data": {"sid": "S"}}).encode()
        if method == "list":
            assert qs["folder_path"] == ["/ortak/a"]
            return json.dumps({"success": True, "data": {"files": [
                {"name": "x.pdf", "path": "/ortak/a/x.pdf", "isdir": False, "additional": {"time": {"mtime": 200}, "size": 15}},
                {"name": "buyuk.pdf", "path": "/ortak/a/buyuk.pdf", "isdir": False, "additional": {"size": 5000}},
                {"name": "alt", "path": "/ortak/a/alt", "isdir": True},
            ]}}).encode()
        assert qs["path"] == ["/ortak/a/x.pdf"]
        return icerik["ham"]

    def indir(yol):
        return synology_indir("https://nas.example:5001", "u", "p", yol, 1000, acici=acici)

    assert base64.b64decode(indir("/ortak/a/x.pdf")["dosyaB64"]) == icerik["ham"]
    for yol, hata in [("/ortak/a/yok.pdf", FileNotFoundError), ("/ortak/a/alt", FileNotFoundError), ("/ortak/a/buyuk.pdf", ValueError), ("x.pdf", ValueError)]:
        with pytest.raises(hata):
            indir(yol)
    icerik["ham"] = b'{"error":{"code":105},"success":false}'
    with pytest.raises(RuntimeError, match="yetkisi yok"):
        indir("/ortak/a/x.pdf")
    liste = synology_klasorler("https://nas.example:5001", "u", "p", "/ortak/a", ayrinti=True, acici=acici)
    assert liste[0] == {"ad": "x.pdf", "yol": "/ortak/a/x.pdf", "klasor": False, "boyut": 15, "mtime": 200}


def test_synology_quickconnect_id_ve_tunel():
    import json
    import urllib.parse
    from isci.synology import quickconnect_id_ayikla, synology_oku

    assert quickconnect_id_ayikla("sirketnas") == "sirketnas"
    assert quickconnect_id_ayikla("sirketnas.quickconnect.to") == "sirketnas"
    assert quickconnect_id_ayikla("https://sirketnas.tr2.quickconnect.to/") == "sirketnas"
    assert quickconnect_id_ayikla("https://quickconnect.to/sirketnas") == "sirketnas"
    assert quickconnect_id_ayikla("https://192.168.1.50:5001") is None

    gorulen_hostlar = []

    def mock_qc_acici(req, _timeout):
        url = req.full_url
        govde = req.data.decode("utf-8") if req.data else ""
        gorulen_hostlar.append(url)

        if url.endswith("/Serv.php"):
            istek = json.loads(govde)
            cmd = istek[0]["command"]
            if cmd == "get_server_info":
                return json.dumps([
                    {
                        "id": "dsm_portal_https",
                        "errno": 0,
                        "env": {"control_host": "trc.quickconnect.to"},
                        "server": {"interface": [{"ip": "192.168.1.50"}], "ddns": "NULL"},
                        "service": {"port": 5001, "ext_port": 0},
                    }
                ]).encode("utf-8")
            if cmd == "request_tunnel":
                assert "trc.quickconnect.to" in url
                return json.dumps([
                    {
                        "id": "dsm_portal_https",
                        "errno": 0,
                        "service": {"relay_dn": "relay1.re.cs.quickconnect.to", "relay_port": 443},
                    }
                ]).encode("utf-8")

        if "pingpong.cgi" in url:
            raise ConnectionError("Yerel IP erişilemiyor, tünele geçilmeli")

        qs = urllib.parse.parse_qs(urllib.parse.urlparse(url).query or govde)
        api = qs.get("api", [""])[0]
        method = qs.get("method", [""])[0]
        if api == "SYNO.API.Auth" and method == "login":
            assert "relay1.re.cs.quickconnect.to" in url
            return json.dumps({"success": True, "data": {"sid": "SID_QC"}}).encode("utf-8")
        if api == "SYNO.API.Auth" and method == "logout":
            return json.dumps({"success": True}).encode("utf-8")
        if api == "SYNO.FileStation.List":
            return json.dumps({
                "success": True,
                "data": {"files": [{"name": "rapor.csv", "path": "/ortak/rapor.csv", "isdir": False, "additional": {"time": {"mtime": 500}}}]},
            }).encode("utf-8")
        if api == "SYNO.FileStation.Download":
            return "kod;ciro\nMG02;75000\n".encode("utf-8")
        raise AssertionError(f"Beklenmeyen URL: {url}")

    sonuc = synology_oku("sirketnas", "metin", "dogru", "/ortak", acici=mock_qc_acici)
    assert sonuc["satirlar"] == [{"kod": "MG02", "ciro": "75000"}]
    assert any("global.quickconnect.to/Serv.php" in u for u in gorulen_hostlar)
    assert any("relay1.re.cs.quickconnect.to/webapi/" in u for u in gorulen_hostlar)


def test_eposta_coklu_mail_ve_eksiz_atlama():
    from email.message import EmailMessage
    from isci.eposta_imap import eposta_ek_oku, eposta_ekinden_tablolar

    m1 = EmailMessage()
    m1["From"] = "rapor@sirket.com"
    m1["Subject"] = "Rapor 1 — Kadıköy"
    m1["Date"] = "Mon, 14 Dec 2026 09:00:00 +0300"
    m1.set_content("İlk ek")
    m1.add_attachment("kod;ciro\nMG01;10000\n".encode("utf-8"), maintype="text", subtype="csv", filename="kadikoy.csv")
    m1.add_attachment("kod;ciro\nMG01_EK;5000\n".encode("utf-8"), maintype="text", subtype="csv", filename="kadikoy_ek.csv")

    assert len(eposta_ekinden_tablolar(m1.as_bytes())) == 2

    # 2. mail eksiz bilgilendirme (atlanmalı)
    m2 = EmailMessage()
    m2["From"] = "rapor@sirket.com"
    m2["Subject"] = "Boş bildirim"
    m2["Date"] = "Tue, 15 Dec 2026 08:00:00 +0300"
    m2.set_content("Ek yok")

    # 3. mail en yeni ekli mail
    m3 = EmailMessage()
    m3["From"] = "rapor@sirket.com"
    m3["Subject"] = "Rapor 2 — Beşiktaş"
    m3["Date"] = "Tue, 15 Dec 2026 10:00:00 +0300"
    m3.set_content("İkinci ek")
    m3.add_attachment("kod;ciro\nMG02;25000\n".encode("utf-8"), maintype="text", subtype="csv", filename="besiktas.csv")

    mesajlar = {b"1": m1.as_bytes(), b"2": m2.as_bytes(), b"3": m3.as_bytes()}

    class SahteImap:
        def login(self, _u, _p):
            return ("OK", [])

        def select(self, _k, readonly=False):
            assert readonly is True
            return ("OK", [b"3"])

        def search(self, _c, *_args):
            return ("OK", [b"1 2 3"])

        def fetch(self, mid, query):
            raw = mesajlar[mid]
            if "HEADER.FIELDS" in query:
                # Header + boş gövde
                hdr = raw.split(b"\r\n\r\n", 1)[0].split(b"\n\n", 1)[0]
                return ("OK", [(b"1", hdr)])
            return ("OK", [(b"1", raw)])

        def logout(self):
            return ("BYE", [])

    # TUMU modu: m2 (eksiz) atlanır, m3 ve m1 tüm ekleriyle birleşik döner
    sonuc_tumu = eposta_ek_oku(
        "imap.gmail.com",
        "ik@sirket.com",
        "sifre",
        alim_modu="TUMU",
        baglanti_yapici=lambda _h, _p, _t: SahteImap(),
    )
    assert [s["_dosya"] for s in sonuc_tumu["satirlar"]] == ["besiktas.csv", "kadikoy.csv", "kadikoy_ek.csv"]
    assert sonuc_tumu["satirlar"][0]["ciro"] == "25000"
    assert sonuc_tumu["sutunlar"] == ["_dosya", "_mail_tarih", "_mail_konu", "_mail_gonderen", "kod", "ciro"]
    assert len(sonuc_tumu["satirlar"]) == 3

    # EN_YENI modu: yalnız en yeni ekli maili (m3) alır, eksiz m2 hata vermez
    sonuc_en_yeni = eposta_ek_oku(
        "imap.gmail.com",
        "ik@sirket.com",
        "sifre",
        alim_modu="EN_YENI",
        baglanti_yapici=lambda _h, _p, _t: SahteImap(),
    )
    assert sonuc_en_yeni["dosyaAdi"] == "besiktas.csv"
    assert sonuc_en_yeni["satirlar"] == [{"kod": "MG02", "ciro": "25000"}]


def test_odbc_bilgi_ve_sql_tablolar(isci, tmp_path):
    import sqlite3

    bilgi = isci({"id": 9, "yontem": "harici_sql.odbc_bilgi"})["sonuc"]
    assert isinstance(bilgi["pyodbcKurulu"], bool)
    assert isinstance(bilgi["suruculer"], list)
    assert isinstance(bilgi["dsnler"], list)
    assert isinstance(bilgi["localdbOrnekleri"], list)

    db = tmp_path / "tablo_test.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE bordro_zirve (id INTEGER, tutar INTEGER)")
    con.execute("CREATE VIEW v_ozet AS SELECT id, tutar FROM bordro_zirve")
    con.commit()
    con.close()

    tablolar = isci({
        "id": 10,
        "yontem": "harici_sql.tablolar",
        "parametre": {"motor": "SQLITE", "veritabani": str(db)},
    })["sonuc"]
    assert tablolar == [
        {"sema": "", "ad": "bordro_zirve", "tur": "TABLE"},
        {"sema": "", "ad": "v_ozet", "tur": "VIEW"},
    ]

    hata_mdf = isci({
        "id": 11,
        "yontem": "harici_sql.sorgula",
        "parametre": {"motor": "MSSQL_MDF", "veritabani": str(tmp_path / "yok.mdf"), "sorgu": "SELECT 1"},
    })
    assert hata_mdf["hata"]["tur"] == "FileNotFoundError"

    hata_odbc = isci({
        "id": 12,
        "yontem": "harici_sql.sorgula",
        "parametre": {"motor": "ODBC", "sorgu": "SELECT 1"},
    })
    assert hata_odbc["hata"]["tur"] == ("ValueError" if bilgi["pyodbcKurulu"] else "RuntimeError")


def test_ag_suruculeri_kayittan_okunur():
    from contextlib import nullcontext

    from isci.ag import _suruculer, suruculer

    class Kayit:  # winreg taklidi
        HKEY_USERS = {"S-1": {"Network": {"x": {"RemotePath": "\\\\nas\\ortak"}, "Y": {}}}, "S-2": {}, "S-3": {"Network": {"X": {"RemotePath": "\\\\baska\\y"}, "Z": {"RemotePath": "\\\\nas\\z"}}}}

        @staticmethod
        def QueryInfoKey(a):
            return (len(a),)

        @staticmethod
        def EnumKey(a, i):
            return list(a)[i]

        @staticmethod
        def OpenKey(a, yol):
            try:
                for p in yol.split("\\"):
                    a = a[p]
            except KeyError as e:
                raise FileNotFoundError from e
            return nullcontext(a)

        @staticmethod
        def QueryValueEx(a, ad):
            if ad not in a:
                raise FileNotFoundError
            return (a[ad], 1)

    assert _suruculer(Kayit) == [{"harf": "X:", "yol": "\\\\nas\\ortak"}, {"harf": "Z:", "yol": "\\\\nas\\z"}]
    assert isinstance(suruculer(), list)

"""Harici SQL, Windows ODBC (DSN) ve SQL Server .mdf (LocalDB) salt okunur sorgu yürütücü."""
from __future__ import annotations

import datetime as _dt
import re
import sqlite3
import subprocess
from decimal import Decimal
from pathlib import Path
from typing import Any

YAZMA_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|MERGE|GRANT|REVOKE|ATTACH|DETACH|PRAGMA|VACUUM|CALL|COPY|INTO"
    r"|OPENROWSET|OPENQUERY|OPENDATASOURCE)\b",
    re.IGNORECASE,
)


# Tek geçişte: metin içindeki "/*" yorum, yorum içindeki tırnak da metin sayılmasın (yasak sözcük böyle gizlenemez)
_ATLA_RE = re.compile(r"/\*[\s\S]*?\*/|--[^\n\r]*|'(?:''|[^'])*'|\"(?:\"\"|[^\"])*\"")


def _yorum_ve_metin_temizle(sql: str) -> str:
    return _ATLA_RE.sub(lambda m: " " if m.group()[0] in "/-" else m.group()[0] * 2, sql)


def sql_dogrula(sql: str) -> str:
    """Yalnızca tek ifadeli SELECT / WITH sorgularına izin verir."""
    kirp = (sql or "").strip()
    if not kirp:
        raise ValueError("SQL sorgusu boş olamaz.")
    if "/*!" in kirp or "/*M!" in kirp:
        raise ValueError("Sorguda çalıştırılabilir yorum (/*! ... */) kullanılamaz.")
    temiz = _yorum_ve_metin_temizle(kirp).strip()
    if temiz.endswith(";"):
        temiz = temiz[:-1].strip()
    if ";" in temiz:
        raise ValueError("Güvenlik nedeniyle yalnızca tek SQL ifadesi çalıştırılabilir.")
    if not re.match(r"^(SELECT|WITH)\b", temiz, re.IGNORECASE):
        raise ValueError("Yalnızca salt okunur SELECT veya WITH sorguları çalıştırılabilir.")
    yasak = YAZMA_RE.search(temiz)
    if yasak:
        raise ValueError(f"Salt okunur sorguda izin verilmeyen anahtar sözcük: {yasak.group(1).upper()}")
    return re.sub(r";\s*$", "", kirp)


def _hucre_jsonla(v: Any) -> Any:
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (_dt.datetime, _dt.date, _dt.time)):
        return v.isoformat()
    if isinstance(v, (bytes, bytearray, memoryview)):
        return bytes(v).hex()
    return str(v)


def _sonuc_paketle(cursor: Any, azami_satir: int) -> dict[str, Any]:
    aciklama = getattr(cursor, "description", None) or []
    sutunlar = [str(col[0]) for col in aciklama]
    ham_satirlar = cursor.fetchmany(azami_satir + 1)
    toplam_asildi = len(ham_satirlar) > azami_satir
    kesilen = ham_satirlar[:azami_satir]
    satirlar = [
        {sutunlar[i]: _hucre_jsonla(satir[i]) for i in range(len(sutunlar))}
        for satir in kesilen
    ]
    return {
        "sutunlar": sutunlar,
        "satirlar": satirlar,
        "toplamSatir": len(satirlar) + (1 if toplam_asildi else 0),
        "kesildi": toplam_asildi,
    }


def _mssql_surucu_bul(pyodbc_mod: Any) -> str:
    suruculer = sorted(
        (s for s in pyodbc_mod.drivers() if "SQL Server" in s),
        key=lambda ad: (
            2 if "ODBC Driver" in ad else 1,
            int(m.group(1)) if (m := re.search(r"(\d+)", ad)) else 0,
            ad,
        ),
    )
    if not suruculer:
        raise RuntimeError(
            "SQL Server ODBC sürücüsü bulunamadı. Kurmak için PowerShell'de "
            "'winget install --id Microsoft.msodbcsql.18 -e' çalıştırın."
        )
    return suruculer[-1]


def odbc_bilgi() -> dict[str, Any]:
    """Windows üzerinde kurulu ODBC sürücüleri, tanımlı DSN'ler ve LocalDB örneklerini döndürür."""
    pyodbc_kurulu = False
    suruculer: list[str] = []
    dsnler: list[str] = []
    try:
        import pyodbc  # type: ignore

        pyodbc_kurulu = True
        suruculer = sorted(pyodbc.drivers())
        dsnler = sorted(pyodbc.dataSources().keys())
    except ImportError:
        pass

    localdb_ornekleri: list[str] = []
    try:
        r = subprocess.run(
            ["sqllocaldb", "info"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
            timeout=3,
        )
        if r.returncode == 0:
            localdb_ornekleri = [s.strip() for s in r.stdout.splitlines() if s.strip()]
    except Exception:
        pass

    return {
        "pyodbcKurulu": pyodbc_kurulu,
        "suruculer": suruculer,
        "dsnler": dsnler,
        "localdbOrnekleri": localdb_ornekleri,
    }


def _baglanti_ac(
    motor: str,
    sunucu: str | None = None,
    port: int | None = None,
    veritabani: str | None = None,
    kullanici: str | None = None,
    parola: str | None = None,
    ssl: bool = False,
    zaman_asimi: int = 20,
    dsn_adi: str | None = None,
    baglanti_dizesi: str | None = None,
    windows_yetki: bool = False,
    localdb_ornek: str | None = None,
) -> tuple[str, Any]:
    tur = (motor or "").strip().upper()
    timeout = max(3, min(int(zaman_asimi or 20), 120))

    if tur == "SQLITE":
        if not veritabani:
            raise ValueError("SQLite dosya yolu belirtilmedi.")
        dosya = Path(veritabani).expanduser().resolve()
        if not dosya.exists():
            raise FileNotFoundError(f"SQLite dosyası bulunamadı: {dosya}")
        uri = f"{dosya.as_uri()}?mode=ro"
        return tur, sqlite3.connect(uri, uri=True, timeout=timeout)

    if tur == "POSTGRESQL":
        pg = None
        surum = 3
        try:
            import psycopg as pg  # type: ignore
        except ImportError:
            surum = 2
            try:
                import psycopg2 as pg  # type: ignore
            except ImportError as exc:
                raise RuntimeError(
                    "PostgreSQL sürücüsü yüklü değil. Kurmak için Python ortamına 'psycopg[binary]' ekleyin."
                ) from exc

        bag = pg.connect(
            host=sunucu or "localhost",
            port=int(port or 5432),
            dbname=veritabani or "",
            user=kullanici or "",
            password=parola or "",
            sslmode="require" if ssl else "prefer",
            connect_timeout=timeout,
            **(
                {"options": f"-c default_transaction_read_only=on -c statement_timeout={timeout * 1000}"}
                if surum in (2, 3)
                else {}
            ),
        )
        return tur, bag

    if tur == "MYSQL":
        drv = None
        try:
            import pymysql as drv  # type: ignore
        except ImportError:
            try:
                import mysql.connector as drv  # type: ignore
            except ImportError as exc:
                raise RuntimeError(
                    "MySQL sürücüsü yüklü değil. Kurmak için Python ortamına 'pymysql' ekleyin."
                ) from exc

        kw: dict[str, Any] = {
            "host": sunucu or "localhost",
            "port": int(port or 3306),
            "database": veritabani or "",
            "user": kullanici or "",
            "password": parola or "",
            "connect_timeout": timeout,
        }
        if drv.__name__ == "pymysql":
            kw["charset"] = "utf8mb4"
            kw["read_timeout"] = timeout
            if ssl:
                kw["ssl"] = {}
        bag = drv.connect(**kw)
        cur = bag.cursor()
        cur.execute("SET SESSION TRANSACTION READ ONLY")
        cur.close()
        return tur, bag

    if tur == "MSSQL":
        try:
            import pyodbc  # type: ignore

            surucu = _mssql_surucu_bul(pyodbc)
            srv = f"{sunucu or 'localhost'},{int(port or 1433)}"
            trust = "Yes" if not ssl else "No"
            parcalar = [
                f"DRIVER={{{surucu}}}",
                f"SERVER={srv}",
                f"DATABASE={veritabani or ''}",
                "Encrypt=Yes",
                f"TrustServerCertificate={trust}",
            ]
            if windows_yetki:
                parcalar.append("Trusted_Connection=Yes")
            else:
                parcalar.append(f"UID={kullanici or ''}")
                parcalar.append(f"PWD={parola or ''}")
            return tur, pyodbc.connect(";".join(parcalar) + ";", timeout=timeout)
        except ImportError:
            try:
                import pymssql  # type: ignore

                return tur, pymssql.connect(
                    server=sunucu or "localhost",
                    port=int(port or 1433),
                    database=veritabani or "",
                    user=kullanici or "",
                    password=parola or "",
                    timeout=timeout,
                )
            except ImportError as exc:
                raise RuntimeError(
                    "MSSQL sürücüsü yüklü değil. Kurmak için Python ortamına 'pyodbc' veya 'pymssql' ekleyin."
                ) from exc

    if tur == "MSSQL_MDF":
        yol_metin = (veritabani or "").strip()
        if not yol_metin:
            raise ValueError(".mdf veritabanı dosya yolu zorunludur.")
        dosya = Path(yol_metin).expanduser().resolve()
        if dosya.suffix.lower() != ".mdf":
            raise ValueError("Seçilen dosya .mdf uzantılı olmalıdır.")
        if not dosya.is_file():
            raise FileNotFoundError(f".mdf dosyası bulunamadı: {dosya}")

        try:
            import pyodbc  # type: ignore
        except ImportError as exc:
            raise RuntimeError("LocalDB .mdf bağlantısı için 'pyodbc' paketi gereklidir.") from exc

        surucu = _mssql_surucu_bul(pyodbc)
        ornek = (localdb_ornek or "").strip() or "MSSQLLocalDB"
        conn_str = (
            f"DRIVER={{{surucu}}};"
            f"SERVER=(localdb)\\{ornek};"
            f"AttachDbFilename={dosya};"
            "Integrated Security=True;Encrypt=Yes;TrustServerCertificate=Yes;"
        )
        try:
            return tur, pyodbc.connect(conn_str, timeout=timeout)
        except pyodbc.Error as exc:
            raise RuntimeError(
                f"LocalDB (.mdf) açılamadı ({exc}). SQL Server LocalDB'nin kurulu olduğunu "
                "('sqllocaldb info'), seçilen .mdf dosyasının yazılabilir bir kopya klasöründe "
                "durduğunu ve SQL Server sürümünün .mdf dosyasından eski olmadığını kontrol edin."
            ) from exc

    if tur == "ODBC":
        try:
            import pyodbc  # type: ignore
        except ImportError as exc:
            raise RuntimeError("Windows ODBC bağlantısı için 'pyodbc' paketi gereklidir.") from exc

        ozel = (baglanti_dizesi or "").strip()
        dsn = (dsn_adi or "").strip()
        if not ozel and not dsn:
            raise ValueError("Windows ODBC için bir DSN adı seçin veya özel bağlantı dizesi girin.")

        parcalar = [ozel.rstrip(";")] if ozel else [f"DSN={dsn}"]
        if windows_yetki:
            if not any(k in ozel.lower() for k in ("trusted_connection", "integrated security")):
                parcalar.append("Trusted_Connection=Yes")
        elif kullanici or parola:
            if kullanici:
                parcalar.append(f"UID={kullanici}")
            if parola:
                parcalar.append(f"PWD={parola}")
        return tur, pyodbc.connect(";".join(parcalar) + ";", timeout=timeout)

    raise ValueError(f"Desteklenmeyen SQL motoru: {motor}")


def harici_sql_tablolar(
    motor: str,
    sunucu: str | None = None,
    port: int | None = None,
    veritabani: str | None = None,
    kullanici: str | None = None,
    parola: str | None = None,
    ssl: bool = False,
    zaman_asimi: int = 20,
    dsn_adi: str | None = None,
    baglanti_dizesi: str | None = None,
    windows_yetki: bool = False,
    localdb_ornek: str | None = None,
) -> list[dict[str, str]]:
    """Harici veritabanındaki kullanıcı tablolarını ve görünümleri listeler."""
    tur, bag = _baglanti_ac(
        motor=motor,
        sunucu=sunucu,
        port=port,
        veritabani=veritabani,
        kullanici=kullanici,
        parola=parola,
        ssl=ssl,
        zaman_asimi=zaman_asimi,
        dsn_adi=dsn_adi,
        baglanti_dizesi=baglanti_dizesi,
        windows_yetki=windows_yetki,
        localdb_ornek=localdb_ornek,
    )
    try:
        cur = bag.cursor()
        try:
            if tur == "SQLITE":
                cur.execute(
                    "SELECT '' AS s, name AS a, UPPER(type) AS t FROM sqlite_master "
                    "WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 300"
                )
                return [{"sema": "", "ad": str(r[1]), "tur": str(r[2])} for r in cur.fetchall()]

            if tur in ("MSSQL", "MSSQL_MDF", "ODBC"):
                try:
                    cur.execute(
                        "SELECT TOP 300 TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE "
                        "FROM INFORMATION_SCHEMA.TABLES ORDER BY TABLE_SCHEMA, TABLE_NAME"
                    )
                    return [
                        {"sema": str(r[0] or ""), "ad": str(r[1]), "tur": str(r[2] or "TABLE")}
                        for r in cur.fetchall()
                    ]
                except Exception:
                    sonuc: list[dict[str, str]] = []
                    for r in cur.tables():
                        tab_tip = str(getattr(r, "table_type", "") or "").upper()
                        if tab_tip not in ("TABLE", "VIEW", ""):
                            continue
                        sonuc.append(
                            {
                                "sema": str(getattr(r, "table_schem", "") or ""),
                                "ad": str(getattr(r, "table_name", "") or ""),
                                "tur": tab_tip or "TABLE",
                            }
                        )
                        if len(sonuc) >= 300:
                            break
                    return sonuc

            if tur == "POSTGRESQL":
                cur.execute(
                    "SELECT table_schema, table_name, table_type FROM information_schema.tables "
                    "WHERE table_schema NOT IN ('pg_catalog', 'information_schema') "
                    "ORDER BY table_schema, table_name LIMIT 300"
                )
                return [{"sema": str(r[0] or ""), "ad": str(r[1]), "tur": str(r[2])} for r in cur.fetchall()]

            if tur == "MYSQL":
                cur.execute(
                    "SELECT table_schema, table_name, table_type FROM information_schema.tables "
                    "WHERE table_schema = DATABASE() ORDER BY table_name LIMIT 300"
                )
                return [{"sema": str(r[0] or ""), "ad": str(r[1]), "tur": str(r[2])} for r in cur.fetchall()]

            return []
        finally:
            cur.close()
    finally:
        bag.close()


def harici_sql_sorgula(
    motor: str,
    sorgu: str,
    sunucu: str | None = None,
    port: int | None = None,
    veritabani: str | None = None,
    kullanici: str | None = None,
    parola: str | None = None,
    ssl: bool = False,
    zaman_asimi: int = 20,
    azami_satir: int = 20000,
    dsn_adi: str | None = None,
    baglanti_dizesi: str | None = None,
    windows_yetki: bool = False,
    localdb_ornek: str | None = None,
) -> dict[str, Any]:
    """Harici SQL kaynağında salt okunur sorgu çalıştırır."""
    temiz_sql = sql_dogrula(sorgu)
    limit = max(1, min(int(azami_satir or 20000), 20000))
    _tur, bag = _baglanti_ac(
        motor=motor,
        sunucu=sunucu,
        port=port,
        veritabani=veritabani,
        kullanici=kullanici,
        parola=parola,
        ssl=ssl,
        zaman_asimi=zaman_asimi,
        dsn_adi=dsn_adi,
        baglanti_dizesi=baglanti_dizesi,
        windows_yetki=windows_yetki,
        localdb_ornek=localdb_ornek,
    )
    try:
        cur = bag.cursor()
        try:
            cur.execute(temiz_sql)
            return _sonuc_paketle(cur, limit)
        finally:
            cur.close()
    finally:
        bag.close()

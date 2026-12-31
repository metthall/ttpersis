"""Belge Stüdyosu: TipTap JSON → Word şablonu (docxtpl ile doldurulabilir)."""
import pytest
from docx import Document

from isci.belge import belge_docx_oku, belge_doldur, belge_studyo, varsayilan_sablonlar

BELGE = {"type": "doc", "content": [
    {"type": "heading", "attrs": {"level": 1, "textAlign": "center"}, "content": [{"type": "text", "text": "HİZMET BELGESİ"}]},
    {"type": "paragraph", "content": [
        {"type": "text", "text": "Sayın "}, {"type": "alan", "attrs": {"ad": "personel.ad_soyad"}},
        {"type": "text", "text": ", ", "marks": [{"type": "bold"}]}, {"type": "text", "text": "{{ kaçak }} metin"}]},
    {"type": "bulletList", "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "alan", "attrs": {"ad": "firma.unvan"}}]}]}]},
    {"type": "table", "content": [{"type": "tableRow", "content": [
        {"type": "tableHeader", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Ücret"}]}]},
        {"type": "tableCell", "content": [{"type": "paragraph", "content": [{"type": "alan", "attrs": {"ad": "personel.ucret"}}]}]}]}]},
]}


def test_olustur_ve_doldur(tmp_path):
    cikti = str(tmp_path / "s.docx")
    s = belge_studyo(BELGE, cikti, {"kenarMm": 25})
    assert s["hata"] is None
    assert set(s["degiskenler"]) == {"personel", "firma"}
    d = Document(cikti)
    assert d.sections[0].page_width.mm == pytest.approx(210, abs=0.5)
    veri = {"personel": {"ad_soyad": "Ayşe Örnek", "ucret": "40.000,00"}, "firma": {"unvan": "Deneme A.Ş.", "logo_yolu": ""}}
    hedef = str(tmp_path / "o.docx")
    belge_doldur(cikti, veri, hedef)
    metin = "\n".join(p.text for p in Document(hedef).paragraphs)
    assert "Sayın Ayşe Örnek" in metin and "Deneme A.Ş." in metin
    assert "{{ kaçak }} metin" in metin          # kullanıcı metnindeki süslü parantez şablon olarak yorumlanmaz
    assert Document(hedef).tables[0].cell(0, 1).text == "40.000,00"


def test_pro_bloklar_tasarim_ve_antet(tmp_path):
    belge = {
        "type": "doc",
        "content": [
            {
                "type": "studyoBlok",
                "attrs": {"blokTipi": "title_band", "etiket": "Başlık", "hiza": "center"},
                "content": [
                    {"type": "heading", "attrs": {"level": 1}, "content": [{"type": "text", "text": "KURUMSAL FORM"}]},
                ],
            },
            {
                "type": "callout",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [
                            {"type": "text", "text": "Önemli: ", "marks": [{"type": "bold"}, {"type": "textStyle", "attrs": {"color": "#DC2626", "fontSize": "12pt"}}]},
                            {"type": "text", "text": "İptal metin", "marks": [{"type": "strike"}]},
                            {"type": "text", "text": " — "},
                            {"type": "alan", "attrs": {"ad": "personel.ad_soyad"}},
                        ],
                    }
                ],
            },
            {"type": "blockquote", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Alıntı satırı"}]}]},
            {"type": "pageBreak"},
            {"type": "paragraph", "content": [{"type": "text", "text": "İkinci sayfa"}]},
        ],
    }
    tasarim = {
        "yogunluk": "compact",
        "kenarMm": 16,
        "satirAraligi": 1.35,
        "vurguRengi": "#1E3A5F",
        "antetDuzeni": "classic",
        "ustRozet": "izin bilgi",
        "isoAltbilgi": True,
        "iletisimAltbilgi": True,
    }
    antet = {
        "unvan": "Örnek Ticaret A.Ş.",
        "eposta": "ik@ornek.test",
        "adres": "Deneme Mah. 1. Cad. No: 1 İstanbul",
        "telefon": "0 212 000 00 00",
        "altBilgi": "Özel Altbilgi — ik@ornek.test",
        "logoYolu": "",
    }
    cikti = str(tmp_path / "pro.docx")
    s = belge_studyo(belge, cikti, {}, tasarim=tasarim, antet=antet)
    assert s["hata"] is None
    assert {"personel", "belge", "bugun"}.issubset(set(s["degiskenler"]))
    d = Document(cikti)
    assert d.sections[0].left_margin.mm == pytest.approx(13, abs=0.5)
    assert len(d.sections[0].header.tables) == 1
    assert "Örnek Ticaret A.Ş." in d.sections[0].header.tables[0].cell(0, 0).text
    assert "İZİN BİLGİ" in d.sections[0].header.tables[0].cell(0, 1).text
    assert len(d.sections[0].footer.tables) == 1
    assert "DOKÜMAN KODU" in d.sections[0].footer.tables[0].cell(0, 0).text
    assert "Özel Altbilgi — ik@ornek.test" in "\n".join(p.text for p in d.sections[0].footer.paragraphs)
    runs = d.tables[0].cell(0, 0).paragraphs[0].runs
    assert any(r.font.strike for r in runs)
    assert any(r.font.color and str(r.font.color.rgb) == "DC2626" for r in runs)


def test_turkce_ve_jinja_kacis_guvenligi(tmp_path):
    belge = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "{"},
                    {"type": "text", "text": "{ 1+1 }}", "marks": [{"type": "textStyle", "attrs": {"color": "rgb(220, 38, 38)"}}]},
                ],
            }
        ],
    }
    cikti = str(tmp_path / "kacis.docx")
    s = belge_studyo(belge, cikti, {}, tasarim={"antetDuzeni": "classic", "ustRozet": "{{ 1+1 }}"}, antet={"unvan": "Örnek {{ x }}"})
    assert s["hata"] is None
    assert s["degiskenler"] == ["belge"]
    hedef = str(tmp_path / "kacis_out.docx")
    belge_doldur(cikti, {"belge": {"kod": "İK-FRM-1"}, "firma": {"logo_yolu": ""}}, hedef)
    d = Document(hedef)
    assert "1+1" in d.paragraphs[0].text
    assert any(r.font.color and str(r.font.color.rgb) == "DC2626" for r in d.paragraphs[0].runs)


def test_gecersiz_alan_adi(tmp_path):
    kotu = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "alan", "attrs": {"ad": "x }} {% import os"}}]}]}
    with pytest.raises(ValueError):
        belge_studyo(kotu, str(tmp_path / "k.docx"))


def test_sayfa_ve_derinlik_sinirlari(tmp_path):
    with pytest.raises(ValueError):
        belge_studyo(BELGE, str(tmp_path / "k1.docx"), {"kenarMm": 2})
    with pytest.raises(ValueError):
        belge_studyo(BELGE, str(tmp_path / "k2.docx"), {"kenarMm": 0})
    with pytest.raises(ValueError):
        belge_studyo(BELGE, str(tmp_path / "k3.docx"), {"boyutPt": 0})
    with pytest.raises(ValueError):
        belge_studyo(BELGE, str(tmp_path / "k4.docx"), {"kenarMm": True})

    ic_ice = {"type": "paragraph", "content": [{"type": "text", "text": "derin"}]}
    for _ in range(40):
        ic_ice = {"type": "studyoBlok", "content": [ic_ice]}
    with pytest.raises(ValueError):
        belge_studyo({"type": "doc", "content": [ic_ice]}, str(tmp_path / "k5.docx"))


def _alanlari_topla(dugum: dict | list, out: set[str]) -> None:
    if isinstance(dugum, list):
        for x in dugum:
            _alanlari_topla(x, out)
    elif isinstance(dugum, dict):
        if dugum.get("type") == "alan":
            out.add((dugum.get("attrs") or {}).get("ad", ""))
        for alt in dugum.get("content") or []:
            _alanlari_topla(alt, out)


def _tipler_topla(dugum: dict | list, out: set[str]) -> None:
    if isinstance(dugum, list):
        for x in dugum:
            _tipler_topla(x, out)
    elif isinstance(dugum, dict):
        if "type" in dugum:
            out.add(dugum["type"])
        for alt in dugum.get("content") or []:
            _tipler_topla(alt, out)


def test_docx_oku_varsayilan_sablonlar_ve_round_trip(tmp_path):
    sablonlar = varsayilan_sablonlar(str(tmp_path / "vs"))
    assert len(sablonlar) == 7
    harita = {s["dosya"]: s["yol"] for s in sablonlar}

    # 1) Koşulsuz şablon: izin_formu.docx
    izin = belge_docx_oku(harita["izin_formu.docx"])
    assert izin["jinjaBasitlestirildi"] is False
    izin_kaynak = izin["kaynak"]
    assert izin_kaynak["type"] == "doc"
    tipler: set[str] = set()
    alanlar: set[str] = set()
    _tipler_topla(izin_kaynak, tipler)
    _alanlari_topla(izin_kaynak, alanlar)
    assert "heading" in tipler
    assert "table" in tipler
    assert {"firma.unvan", "personel.ad_soyad", "izin.tur", "bugun"}.issubset(alanlar)

    # 2) Koşullu şablonlar: is_sozlesmesi.docx ve arabuluculuk_notu.docx
    soz = belge_docx_oku(harita["is_sozlesmesi.docx"])
    assert soz["jinjaBasitlestirildi"] is True
    soz_alanlar: set[str] = set()
    _alanlari_topla(soz["kaynak"], soz_alanlar)
    assert {"personel.ad_soyad", "personel.iban", "firma.unvan"}.issubset(soz_alanlar)

    arab = belge_docx_oku(harita["arabuluculuk_notu.docx"])
    assert arab["jinjaBasitlestirildi"] is True
    arab_alanlar: set[str] = set()
    _alanlari_topla(arab["kaynak"], arab_alanlar)
    assert {"arabuluculuk.arabulucu", "arabuluculuk.vadeler_ozet", "arabuluculuk.odeme_tarihi"}.issubset(arab_alanlar)
    # else / elif dalları atlanmış olmalı (iç metin çakışmadan tek dal kalır)
    assert "arabuluculuk.odeme_vadesi" not in arab_alanlar

    # 3) Tüm 7 varsayılan şablonda round-trip: belge_docx_oku → belge_studyo
    for s in sablonlar:
        okunan = belge_docx_oku(s["yol"])
        cikti = str(tmp_path / f"rt_{s['dosya']}")
        sonuc = belge_studyo(okunan["kaynak"], cikti)
        assert sonuc["hata"] is None, f"{s['dosya']} round-trip hatası: {sonuc['hata']}"


def test_docx_oku_bolunmus_run_ve_bos_belge(tmp_path):
    d = Document()
    p = d.add_paragraph()
    p.add_run("Sayın ")
    p.add_run("{{").bold = True
    p.add_run(" personel.ad_soyad ").bold = True
    p.add_run("}}!").bold = True
    yol = str(tmp_path / "split.docx")
    d.save(yol)

    sonuc = belge_docx_oku(yol)
    assert sonuc["jinjaBasitlestirildi"] is False
    alanlar: set[str] = set()
    _alanlari_topla(sonuc["kaynak"], alanlar)
    assert alanlar == {"personel.ad_soyad"}
    # Bold markası bölünmüş run'da da korunmalı
    par_icerik = sonuc["kaynak"]["content"][0]["content"][0]["content"]
    alan_dugumu = next(x for x in par_icerik if x.get("type") == "alan")
    assert alan_dugumu.get("marks") == [{"type": "bold"}]

    # Çok paragraflı {% if %} ... {% else %} ... {% endif %} yalnız ilk dalı almalı
    d2 = Document()
    d2.add_paragraph("{% if personel.iban %}")
    d2.add_paragraph("IBAN mevcut: {{ personel.iban }}")
    d2.add_paragraph("{% else %}")
    d2.add_paragraph("IBAN bulunmuyor")
    d2.add_paragraph("{% endif %}")
    cok_yol = str(tmp_path / "cok_par.docx")
    d2.save(cok_yol)
    cok = belge_docx_oku(cok_yol)
    assert cok["jinjaBasitlestirildi"] is True
    cok_metin = str(cok["kaynak"])
    assert "IBAN mevcut" in cok_metin
    assert "IBAN bulunmuyor" not in cok_metin

    bos_yol = str(tmp_path / "bos.docx")
    Document().save(bos_yol)
    bos = belge_docx_oku(bos_yol)
    assert bos["kaynak"]["type"] == "doc"
    assert len(bos["kaynak"]["content"]) == 1

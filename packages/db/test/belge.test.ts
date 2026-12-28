import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, belgeVerisi, cikisKaydet, ekle, ozlukEkle, ozlukIcerik, ozlukListe, ozlukSil, sablonEkle, sablonGuncelle, sablonIcerik,
  sablonListe, sablonSil, sayiYazi, tarihTr, tlMetin, tutarYazi,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let p: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-belge-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd.", adres: "Deneme Cad." });
  const s = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez" });
  p = ekle(vt, "personel", { firma_id: firma, sube_id: s, ad: "Ayşe", soyad: "Çelik", ise_giris: "2020-01-01", ucret_kurus: 4000050,
    iban: "TR330006100519786457841326", dogum_tarihi: "1990-02-03" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("belge biçimleri", () => {
  it("sayı ve tutar yazıyla", () => {
    expect(sayiYazi(0)).toBe("sıfır");
    expect(sayiYazi(1001)).toBe("bin bir");
    expect(sayiYazi(115)).toBe("yüz on beş");
    expect(sayiYazi(2_345_678)).toBe("iki milyon üç yüz kırk beş bin altı yüz yetmiş sekiz");
    expect(sayiYazi(1_000_000)).toBe("bir milyon");
    expect(tutarYazi("1250.50")).toBe("bin iki yüz elli Türk lirası elli kuruş");
    expect(tutarYazi(40000)).toBe("kırk bin Türk lirası");
    expect(tlMetin("1234567.5")).toBe("1.234.567,50");
    expect(tarihTr("2026-03-05")).toBe("05.03.2026");
  });
});

describe("belge verisi ve kayıtlar", () => {
  it("personel, izin, avans, çıkış alanları", () => {
    const iz = ekle(vt, "izin", { personel_id: p, tur: "YILLIK", baslangic: "2026-05-11", bitis: "2026-05-16", gun: 6 });
    const av = ekle(vt, "avans", { personel_id: p, tarih: "2026-03-10", tutar_kurus: 500000, kesinti_donemi: "2026-03" });
    cikisKaydet(vt, p, { cikisTarihi: "2026-12-15", cikisKodu: "04" });
    const v = belgeVerisi(vt, p, { izinId: iz, avansId: av }) as Record<string, Record<string, string | number>>;
    expect(v.personel!.ad_soyad).toBe("Ayşe Çelik");
    expect(v.personel!.ucret).toBe("40.000,50");
    expect(v.personel!.iban).toBe("TR33 0006 1005 1978 6457 8413 26");
    expect(v.personel!.dogum_tarihi).toBe("03.02.1990");
    expect(v.izin!.ise_donus).toBe("18.05.2026"); // 16 Mayıs Cumartesi, 17 Pazar → 18 Pazartesi
    expect(v.avans!.tutar_yazi).toBe("beş bin Türk lirası");
    expect(v.avans!.kesinti_ayi).toBe("Mart 2026");
    expect(v.cikis!.kod).toBe("04");
    expect(String(v.cikis!.toplam_yazi)).toContain("Türk lirası");
    const baska = ekle(vt, "personel", { firma_id: firma, sube_id: 1, ad: "B", soyad: "C", ise_giris: "2020-01-01" });
    expect(() => belgeVerisi(vt, baska, { izinId: iz })).toThrow(/ait değil/);
  });

  it("şablon ve özlük kayıtları; denetim izinde içerik yok", () => {
    const icerik = new Uint8Array([80, 75, 3, 4, 1, 2, 3]);
    expect(() => sablonEkle(vt, { firmaId: null, ad: "X", tur: "DİĞER", dosyaAdi: "x.pdf", icerik })).toThrow(/docx/);
    const genel = sablonEkle(vt, { firmaId: null, ad: "Sözleşme", tur: "İŞ SÖZLEŞMESİ", dosyaAdi: "s.docx", icerik });
    const ozel = sablonEkle(vt, { firmaId: firma, ad: "Özel", tur: "DİĞER", dosyaAdi: "o.docx", icerik });
    const f2 = ekle(vt, "firma", { kod: "B", unvan: "B" });
    sablonEkle(vt, { firmaId: f2, ad: "Başka", tur: "DİĞER", dosyaAdi: "b.docx", icerik });
    expect(sablonListe(vt, firma).map((s) => s.id).sort()).toEqual([genel, ozel]);
    expect(sablonListe(vt, firma)[0]!.boyut).toBe(7);
    sablonGuncelle(vt, genel, { ad: "Sözleşme v2", icerik: new Uint8Array([9]) });
    expect([...sablonIcerik(vt, genel).icerik]).toEqual([9]);
    sablonSil(vt, ozel);
    expect(sablonListe(vt, firma)).toHaveLength(1);

    const b = ozlukEkle(vt, { personelId: p, ad: "İmzalı sözleşme", tur: "SÖZLEŞME", tarih: "2026-01-02", dosyaAdi: "a.pdf", icerik });
    expect(ozlukListe(vt, p)[0]!.boyut).toBe(7);
    expect([...ozlukIcerik(vt, b).icerik]).toEqual([...icerik]);
    ozlukSil(vt, b);
    expect(ozlukListe(vt, p)).toHaveLength(0);
    const iz = vt.tum<{ eski: string | null; yeni: string | null }>("SELECT eski, yeni FROM denetim_izi WHERE tablo IN ('belge_sablonu', 'personel_belgesi')");
    expect(iz.length).toBeGreaterThan(5);
    expect(iz.every((r) => !(r.eski ?? "").includes("icerik") && !(r.yeni ?? "").includes("icerik"))).toBe(true);
  });
});

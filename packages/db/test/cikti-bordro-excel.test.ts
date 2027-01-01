import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { bordroExcelUret } from "../src/cikti-bordro-excel.js";
import type { BordroDonemi, BordroSatiri } from "../src/tipler.js";

function satir(ek: Partial<BordroSatiri> = {}): BordroSatiri {
  return {
    personelId: 101, sicilNo: "0007", anahtar: "101", istihdamId: null, brd: "OR-01-0127-0007",
    ad: "Personel", soyad: "A", subeId: 1, subeAdi: "Şube A", lokasyonId: 1, lokasyonAdi: "Lokasyon A", grup: "NORMAL",
    ucretKurus: 3000000, tahakkukSekli: "NET", ucretSekli: "AYLIK", iseGiris: "2026-01-01", istenCikis: null,
    kayitli: true, devirMatrah: "0", auDevirMatrah: "0", devirKaynagi: "", izin: null, otomatikGun: 30,
    avansKurus: 0, tekrar: {}, puantaj: { primGunu: 30, fm1Saat: "1.5", fm2Saat: "0", odemeler: { PRİM: 12345, İKRAMİYE: 20000 }, kesintiler: { AVANS: 5000, BES: 3000 } },
    sonuc: { netOdenecek: "30043.45", brutToplam: "40000.00", sairKesinti: "80.00", isciSgk: "5600.00" }, hata: null,
    ...ek,
  };
}
const veri = (satirlar = [satir()], durum: BordroDonemi["durum"] = "TASLAK") => ({
  firma: { kod: "OR", unvan: "Örnek Firma", vergi_no: null, vergi_dairesi: null, adres: null }, baslik: "Ocak 2027",
  brutOdemeler: new Set(["İKRAMİYE"]),
  donem: { firmaId: 1, yil: 2027, ay: 1, durum, kilitZamani: null, odemeTanimlari: [], kesintiTanimlari: [], tekrarKalemleri: [], kullanilanOdemeler: [], kullanilanKesintiler: [], satirlar, uyarilar: [] },
});
async function oku(v = veri()) {
  const wb = new ExcelJS.Workbook();
  const bayt = await bordroExcelUret(v);
  await wb.xlsx.load(bayt.buffer.slice(bayt.byteOffset, bayt.byteOffset + bayt.byteLength) as ArrayBuffer);
  return wb;
}
function hucre(ws: ExcelJS.Worksheet, baslik: string, no = 8) {
  const bas = ws.getRow(7);
  const sutun = (bas.values as ExcelJS.CellValue[]).findIndex((x) => x === baslik);
  expect(sutun, baslik).toBeGreaterThan(0);
  return ws.getCell(no, sutun);
}

describe("Ortak aylık bordro Excel'i", () => {
  it("net ödemeleri, net/brüt girişleri, kesinti ayrıntısını ve motor sonucunu korur", async () => {
    const wb = await oku();
    expect(wb.worksheets.map((s) => s.name)).toEqual(["Ödeme özeti", "Bordro ayrıntısı"]);
    const o = wb.getWorksheet("Ödeme özeti")!, d = wb.getWorksheet("Bordro ayrıntısı")!;
    expect(hucre(o, "Sicil").value).toBe("0007"); // Dahili kimlik sicil değildir.
    expect(hucre(o, "Net ödenecek (TL)").value).toBe(30043.45);
    expect(hucre(d, "Tahakkuk").value).toBe("NET");
    expect(hucre(d, "PRİM (net)").value).toBe(123.45);
    expect(hucre(d, "İKRAMİYE (brüt)").value).toBe(200);
    expect(hucre(d, "AVANS").value).toBe(50);
    expect(hucre(d, "BES").value).toBe(30);
    expect(hucre(d, "Sair kesinti toplamı (TL)").value).toBe(80);
    expect(hucre(d, "İşçi SGK (TL)").value).toBe(5600);
    expect(hucre(d, "FM1 saat").value).toBe(1.5);
  });

  it("seçili çift bordro satırlarını birleştirmez; kuruş toplamı ve filtre toplamı geçerlidir", async () => {
    const s = satir();
    const wb = await oku(veri([s, satir({ istihdamId: 20, anahtar: "101-20", sonuc: { netOdenecek: "0.10", sairKesinti: "-0.20" } })]));
    const ws = wb.worksheets[0]!;
    expect(ws.getCell("A9").value).toBe("0007");
    expect(hucre(ws, "Net ödenecek (TL)", 10).value).toMatchObject({ formula: expect.stringMatching(/^SUBTOTAL\(109,.*8:.*9\)$/), result: 30043.55 });
    expect(hucre(ws, "Sair kesinti toplamı (TL)", 10).result).toBe(79.8);
    expect(hucre(wb.worksheets[1]!, "Tanımlı ücret (TL)", 10).value).toBeNull();
    expect(ws.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 7, showGridLines: false });
    expect(ws.autoFilter).toBe("A7:H9");
    expect(ws.getCell("A3").text).toContain("1 kişi · 2 bordro satırı");
  });

  it("metinleri formüle dönüştürmez; eksik sicil, sıfır, boş liste ve kilitli durum desteklenir", async () => {
    const s = satir({ ad: '=HYPERLINK("https://example.invalid")', sicilNo: null });
    s.puantaj.odemeler["=1+1"] = 10;
    const wb = await oku(veri([s], "KİLİTLİ"));
    const ws = wb.worksheets[1]!;
    expect(hucre(ws, "Ad Soyad").type).toBe(ExcelJS.ValueType.String);
    expect(hucre(ws, "=1+1 (net)").value).toBe(0.1);
    expect(hucre(ws, "Sicil").text).toBe("");
    expect(ws.getCell("A3").text).toContain("KİLİTLİ");
    const bos = await oku(veri([]));
    expect(bos.worksheets[0]!.getCell("A8").value).toBe("TOPLAM");
    expect(hucre(bos.worksheets[0]!, "Net ödenecek (TL)").value).toBe(0);
  });
});

/**
 * Muhasebe ve Maliyet Excel Çıktıları (Faz 10d, exceljs — canlı SUM ve oran formüllü).
 * - aylikKapanisExcel: Konsolide Rapor, Reel_Maliyet, Tahakkuk, Kesintiler, Multinet, Tazminat (6 sekme)
 * - yillikMaliyetExcel: Rapor (Ocak–Aralık + Yıl Toplam + Departmanlar), Tazminat (2 sekme)
 */
import ExcelJS from "exceljs";
import {
  konsolideMaliyet, reelMaliyet, tahakkukIcmali, yillikMaliyet, type Veritabani,
} from "@bordro/db";
import type { KonsolideMetrik } from "@bordro/db/tipler";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const tlSayi = (kurus: number) => Number((kurus / 100).toFixed(2));
const PARA_FMT = "#,##0.00";
const YUZDE_FMT = "0.0%";
const SAYI_FMT = "#,##0";

function otoGenislik(ws: ExcelJS.Worksheet, minW = 10, maxW = 36): void {
  ws.columns.forEach((col) => {
    let en = minW;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const v = cell.value;
      const metin = v && typeof v === "object" && "result" in v ? String(v.result ?? "") : String(v ?? "");
      if (metin.length + 3 > en) en = metin.length + 3;
    });
    col.width = Math.min(maxW, en);
  });
}

function baslikStili(row: ExcelJS.Row, renk = "FFE8EEF5"): void {
  row.font = { bold: true };
  row.alignment = { vertical: "middle", wrapText: true };
  row.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: renk } };
    c.border = { bottom: { style: "thin" } };
  });
}

function sumFormulluSatir(
  ws: ExcelJS.Worksheet,
  etiket: string,
  ilkSatir: number,
  sonSatir: number,
  paraKolonlar: number[],
  sayiKolonlar: number[] = [],
  sonucSatiri: Record<number, number> = {},
): void {
  const row = ws.addRow([etiket]);
  row.font = { bold: true };
  row.eachCell({ includeEmpty: true }, (c) => { c.border = { top: { style: "thin" } }; });
  for (const colIdx of paraKolonlar) {
    const h = ws.getColumn(colIdx).letter;
    const cell = row.getCell(colIdx);
    if (sonSatir >= ilkSatir) {
      cell.value = { formula: `SUM(${h}${ilkSatir}:${h}${sonSatir})`, result: sonucSatiri[colIdx] ?? 0 };
    } else {
      cell.value = 0;
    }
    cell.numFmt = PARA_FMT;
  }
  for (const colIdx of sayiKolonlar) {
    const h = ws.getColumn(colIdx).letter;
    const cell = row.getCell(colIdx);
    if (sonSatir >= ilkSatir) {
      cell.value = { formula: `SUM(${h}${ilkSatir}:${h}${sonSatir})`, result: sonucSatiri[colIdx] ?? 0 };
    } else {
      cell.value = 0;
    }
    cell.numFmt = SAYI_FMT;
  }
}

function konsolideSatirlari(
  ws: ExcelJS.Worksheet,
  baslik: string,
  kolonAdlari: string[],
  metrikler: KonsolideMetrik[],
  toplamKolonuFormullu: boolean,
): Record<string, number> {
  ws.addRow([baslik]).font = { bold: true, size: 12 };
  const basRow = ws.addRow(["Kalem", ...kolonAdlari]);
  baslikStili(basRow);

  const satirNo: Record<string, number> = {};
  const colLetter = (idx: number) => ws.getColumn(idx + 2).letter;
  const ilkL = colLetter(toplamKolonuFormullu ? 1 : 0);
  const sonL = colLetter(metrikler.length - 1);

  const ekle = (
    anahtar: string,
    ad: string,
    degerFn: (m: KonsolideMetrik) => number | null,
    opts: {
      fmt?: string;
      kalin?: boolean;
      dolgu?: string;
      formulaFn?: (colL: string) => string;
      toplamFormul?: (colL: string) => string;
    } = {},
  ) => {
    const vals: unknown[] = [ad];
    const row = ws.addRow(vals);
    const r = row.number;
    satirNo[anahtar] = r;
    const fmt = opts.fmt ?? PARA_FMT;

    metrikler.forEach((m, idx) => {
      const cIdx = idx + 2;
      const cell = row.getCell(cIdx);
      const l = colLetter(idx);
      const raw = degerFn(m);

      if (toplamKolonuFormullu && idx === 0 && metrikler.length > 1) {
        if (opts.toplamFormul) {
          cell.value = { formula: opts.toplamFormul(l), result: raw ?? undefined };
        } else if (opts.formulaFn) {
          cell.value = { formula: opts.formulaFn(l), result: raw ?? undefined };
        } else {
          cell.value = { formula: `SUM(${ilkL}${r}:${sonL}${r})`, result: raw ?? 0 };
        }
      } else if (opts.formulaFn) {
        cell.value = { formula: opts.formulaFn(l), result: raw ?? undefined };
      } else {
        cell.value = raw;
      }
      if (fmt) cell.numFmt = fmt;
    });

    if (opts.kalin) row.font = { bold: true };
    if (opts.dolgu) {
      row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opts.dolgu! } }; });
    }
    return r;
  };

  ekle("bordro", "BORDRO", (m) => tlSayi(m.bordroKurus), {
    kalin: true, dolgu: "FFF4F6F9",
    formulaFn: (l) => `${l}${satirNo.net ?? 0}+${l}${satirNo.sgk ?? 0}+${l}${satirNo.vergi ?? 0}+${l}${satirNo.kesintiler ?? 0}`,
  });
  const rNet = ekle("net", "  - Net Ödenen", (m) => tlSayi(m.netOdenecekKurus));
  const rSgk = ekle("sgk", "  - SGK Primi", (m) => tlSayi(m.sgkPrimiKurus));
  const rVergi = ekle("vergi", "  - Vergi (GV + Damga)", (m) => tlSayi(m.vergiKurus), { kalin: true });
  const rGv = ekle("gv", "      -- Gelir Vergisi", (m) => tlSayi(m.gvKurus));
  const rDv = ekle("dv", "      -- Damga Vergisi", (m) => tlSayi(m.damgaKurus));
  const rKes = ekle("kesintiler", "  - Kesintiler (Avans/BES/İcra)", (m) => tlSayi(m.kesintilerKurus));

  // Vergi ve Bordro formül satır numaralarını geriye dönük güncelle
  for (let i = 0; i < metrikler.length; i++) {
    const l = colLetter(i);
    ws.getRow(rVergi).getCell(i + 2).value = {
      formula: `${l}${rGv}+${l}${rDv}`, result: tlSayi(metrikler[i]!.vergiKurus),
    };
    ws.getRow(satirNo.bordro!).getCell(i + 2).value = {
      formula: `${l}${rNet}+${l}${rSgk}+${l}${rVergi}+${l}${rKes}`, result: tlSayi(metrikler[i]!.bordroKurus),
    };
  }

  const rYh = ekle("yanHak", "MULTİNET / YAN HAK", (m) => tlSayi(m.yanHakKurus), { kalin: true, dolgu: "FFF4F6F9" });
  const rYhM = ekle("yhMagaza", "  - Mağaza", (m) => tlSayi(m.yanHakMagazaKurus));
  const rYhMrk = ekle("yhMerkez", "  - Merkez", (m) => tlSayi(m.yanHakMerkezKurus));
  const rYhD = ekle("yhDepo", "  - Depo", (m) => tlSayi(m.yanHakDepoKurus));
  const rYhDig = ekle("yhDiger", "  - Bölge / Diğer", (m) => tlSayi(m.yanHakDigerKurus));
  for (let i = 0; i < metrikler.length; i++) {
    const l = colLetter(i);
    ws.getRow(rYh).getCell(i + 2).value = {
      formula: `SUM(${l}${rYhM}:${l}${rYhDig})`, result: tlSayi(metrikler[i]!.yanHakKurus),
    };
  }

  const rTz = ekle("tazminat", "TAZMİNAT & ARABULUCU", (m) => tlSayi(m.tazminatKurus), { kalin: true, dolgu: "FFF4F6F9" });
  const rKid = ekle("kidem", "  - Kıdem Tazminatı", (m) => tlSayi(m.kidemKurus));
  const rIhb = ekle("ihbar", "  - İhbar Tazminatı (Bordro Dışı)", (m) => tlSayi(m.ihbarKurus));
  const rArb = ekle("arabulucu", "  - Arabulucu Ücreti", (m) => tlSayi(m.arabulucuUcretKurus));
  for (let i = 0; i < metrikler.length; i++) {
    const l = colLetter(i);
    ws.getRow(rTz).getCell(i + 2).value = {
      formula: `SUM(${l}${rKid}:${l}${rArb})`, result: tlSayi(metrikler[i]!.tazminatKurus),
    };
  }

  const rTop = ekle("toplam", "TOPLAM MALİYET", (m) => tlSayi(m.toplamMaliyetKurus), {
    kalin: true, dolgu: "FFE2EDF8",
    formulaFn: (l) => `${l}${satirNo.bordro}+${l}${rYh}+${l}${rTz}`,
  });

  ws.addRow([]);
  const rPrim = ekle("prim", "PRİM ÖDEME (NET) (Mağaza)", (m) => tlSayi(m.magazaPrimNetKurus));
  ekle("mesai", "MESAİ TUTARI (NET)", (m) => tlSayi(m.mesaiNetKurus));
  ekle("mesaiMagaza", "  - Mağaza Mesai", (m) => tlSayi(m.mesaiMagazaNetKurus));
  ekle("mesaiDepo", "  - Depo Mesai", (m) => tlSayi(m.mesaiDepoNetKurus));
  ekle("mesaiMerkez", "  - Merkez Mesai", (m) => tlSayi(m.mesaiMerkezNetKurus));
  ekle("ortMesai", "ORTALAMA MESAİ (SAAT, PG>25)", (m) => m.ortMesaiSaat, {
    fmt: "0.00",
    toplamFormul: () => `AVERAGEIF(${ilkL}${satirNo.ortMesai}:${sonL}${satirNo.ortMesai},">0")`,
  });
  ekle("kisi", "KİŞİ SAYISI", (m) => m.kisiSayisi, { fmt: SAYI_FMT });

  ws.addRow([]);
  const rGnlCiro = ekle("genelCiro", "GENEL CİRO", (m) => tlSayi(m.genelCiroKurus), { kalin: true });
  const rMgzCiro = ekle("magazaCiro", "  - Mağaza Ciro", (m) => tlSayi(m.magazaCiroKurus));
  const rOnlCiro = ekle("onlineCiro", "  - Online Ciro", (m) => tlSayi(m.onlineCiroKurus));
  for (let i = 0; i < metrikler.length; i++) {
    const l = colLetter(i);
    ws.getRow(rGnlCiro).getCell(i + 2).value = {
      formula: `${l}${rMgzCiro}+${l}${rOnlCiro}`, result: tlSayi(metrikler[i]!.genelCiroKurus),
    };
  }
  const rKota = ekle("kota", "VERİLEN KOTA", (m) => tlSayi(m.kotaKurus));
  ekle("kota80", "KOTA ALTI (<%80)", (m) => m.kotaAlti80Sayisi, { fmt: SAYI_FMT });
  ekle("kota100", "KOTA ÜSTÜ (≥%100)", (m) => m.kotaUstu100Sayisi, { fmt: SAYI_FMT });
  ekle("kotaBasari", "KOTA BAŞARI (%)", (m) => m.kotaBasariOrani, {
    fmt: YUZDE_FMT,
    formulaFn: (l) => `IF(${l}${rKota}>0,${l}${rMgzCiro}/${l}${rKota},0)`,
  });
  ekle("malCiro", "MALİYET / GENEL CİRO (%)", (m) => m.maliyetCiroOrani, {
    fmt: YUZDE_FMT, kalin: true,
    formulaFn: (l) => `IF(${l}${rGnlCiro}>0,${l}${rTop}/${l}${rGnlCiro},0)`,
  });
  ekle("primCiro", "PRİM / MAĞAZA CİRO (%)", (m) => m.primCiroOrani, {
    fmt: YUZDE_FMT,
    formulaFn: (l) => `IF(${l}${rMgzCiro}>0,${l}${rPrim}/${l}${rMgzCiro},0)`,
  });
  ekle("mgzSay", "MAĞAZA SAYISI", (m) => m.magazaSayisi, { fmt: SAYI_FMT });
  ekle("mgzNorm", "  - Normal", (m) => m.magazaNormalSayisi, { fmt: SAYI_FMT });
  ekle("mgzTad", "  - Tadilat", (m) => m.magazaTadilatSayisi, { fmt: SAYI_FMT });
  ekle("mgzYeni", "  - Yeni", (m) => m.magazaYeniSayisi, { fmt: SAYI_FMT });

  return satirNo;
}

/** Aylık 6 sekmeli kapanış paketi (.xlsx). */
export async function aylikKapanisExcel(vt: Veritabani, firmaId: number | null, yil: number, ay: number): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Bordro Modülü";

  const kon = konsolideMaliyet(vt, firmaId, yil, ay);
  const reel = reelMaliyet(vt, firmaId, yil, ay);
  const tah = tahakkukIcmali(vt, firmaId, yil, ay);

  // 1) Konsolide Rapor
  const wsKon = wb.addWorksheet("Konsolide Rapor", { views: [{ state: "frozen", xSplit: 1, ySplit: 2 }] });
  if (firmaId === null && kon.firmalar.length > 0) {
    konsolideSatirlari(
      wsKon,
      `Aylık Konsolide Rapor — ${yil} / ${AYLAR[ay - 1]}`,
      ["GENEL TOPLAM", ...kon.firmalar.map((f) => f.firmaKod)],
      [kon.toplam, ...kon.firmalar.map((f) => f.metrik)],
      true,
    );
  } else {
    const ad = kon.firmalar[0]?.firmaKod ?? "FİRMA";
    konsolideSatirlari(wsKon, `Aylık Maliyet Raporu — ${yil} / ${AYLAR[ay - 1]}`, [ad], [kon.toplam], false);
  }
  otoGenislik(wsKon, 14, 34);

  // 2) Reel_Maliyet
  const wsReel = wb.addWorksheet("Reel_Maliyet", { views: [{ state: "frozen", xSplit: 3, ySplit: 2 }] });
  wsReel.addRow([`Mağaza / Lokasyon Reel Maliyet — ${yil} / ${AYLAR[ay - 1]}`]).font = { bold: true, size: 12 };
  baslikStili(wsReel.addRow([
    "Firma", "Kod", "Mağaza / Lokasyon", "Birim", "Konsept", "Kategori", "Bölge", "İl", "Durum",
    "Kişi", "Norm", "Ciro", "Kota", "Başarı %", "Adet", "Prim (Net)", "Mesai (Net)", "Ort. Saat",
    "Personel Maliyeti", "PM/Ciro %", "Müdür", "Satış (Mak)", "Satış (Ort)", "Kasa", "Depo",
  ]));
  const rIlk = wsReel.rowCount + 1;
  for (const s of reel.satirlar) {
    const r = wsReel.addRow([
      s.firmaKod, s.kod, s.ad, s.birim, s.konsept ?? "", s.kategori ?? "", s.bolge ?? "", s.il ?? "", s.durum,
      s.kisiSayisi, s.normKadro ?? 0, tlSayi(s.ciroKurus), tlSayi(s.kotaKurus),
      null, s.adet, tlSayi(s.primNetKurus), tlSayi(s.mesaiNetKurus), s.ortMesaiSaat,
      tlSayi(s.personelMaliyetiKurus), null,
      s.mudurKurus != null ? tlSayi(s.mudurKurus) : null,
      s.satisMakKurus != null ? tlSayi(s.satisMakKurus) : null,
      s.satisOrtKurus != null ? tlSayi(s.satisOrtKurus) : null,
      s.kasaKurus != null ? tlSayi(s.kasaKurus) : null,
      s.depoKurus != null ? tlSayi(s.depoKurus) : null,
    ]);
    const rn = r.number;
    r.getCell(14).value = { formula: `IF(M${rn}>0,L${rn}/M${rn},0)`, result: s.basariOrani ?? 0 };
    r.getCell(14).numFmt = YUZDE_FMT;
    r.getCell(20).value = { formula: `IF(L${rn}>0,S${rn}/L${rn},0)`, result: s.pmCiroOrani ?? 0 };
    r.getCell(20).numFmt = YUZDE_FMT;
    for (const c of [12, 13, 16, 17, 19, 21, 22, 23, 24, 25]) r.getCell(c).numFmt = PARA_FMT;
    r.getCell(18).numFmt = "0.00";
  }
  const rSon = wsReel.rowCount;
  sumFormulluSatir(wsReel, "TOPLAM", rIlk, rSon, [12, 13, 16, 17, 19], [10, 11, 15], {
    10: reel.toplam.kisiSayisi, 11: reel.toplam.normKadro,
    12: tlSayi(reel.toplam.ciroKurus), 13: tlSayi(reel.toplam.kotaKurus),
    15: reel.toplam.adet, 16: tlSayi(reel.toplam.primNetKurus),
    17: tlSayi(reel.toplam.mesaiNetKurus), 19: tlSayi(reel.toplam.personelMaliyetiKurus),
  });
  const topReelRow = wsReel.getRow(wsReel.rowCount);
  topReelRow.getCell(14).value = { formula: `IF(M${topReelRow.number}>0,L${topReelRow.number}/M${topReelRow.number},0)`, result: reel.toplam.basariOrani ?? 0 };
  topReelRow.getCell(14).numFmt = YUZDE_FMT;
  topReelRow.getCell(20).value = { formula: `IF(L${topReelRow.number}>0,S${topReelRow.number}/L${topReelRow.number},0)`, result: reel.toplam.pmCiroOrani ?? 0 };
  topReelRow.getCell(20).numFmt = YUZDE_FMT;
  otoGenislik(wsReel);

  // 3) Tahakkuk
  const wsTah = wb.addWorksheet("Tahakkuk", { views: [{ state: "frozen", xSplit: 3, ySplit: 2 }] });
  wsTah.addRow([`Tahakkuk İcmali — ${yil} / ${AYLAR[ay - 1]}`]).font = { bold: true, size: 12 };
  baslikStili(wsTah.addRow([
    "Firma", "Şube", "Grup", "Kişi", "Aylık Brüt", "Fazla Mesai", "Sair Ödeme",
    "İşv. SGK", "SGK İstisna", "Net İşv. SGK", "İşv. İşsizlik",
    "Ödenecek GV", "Damga Vergisi", "Ödenecek Net", "Net SGK Primi",
    "SGK Matrahı", "GV Matrahı", "BES", "İşveren Maliyeti",
  ]));
  const tIlk = wsTah.rowCount + 1;
  for (const t of tah.tahakkuk) {
    const r = wsTah.addRow([
      t.firmaKod, t.subeAdi, t.grup, t.kisiSayisi,
      tlSayi(t.aylikBrutKurus), tlSayi(t.fazlaMesaiBrutKurus), tlSayi(t.sairOdemeBrutKurus),
      tlSayi(t.isverenSgkKurus), tlSayi(t.isverenIstisnaKurus), tlSayi(t.netIsverenSgkKurus), tlSayi(t.isverenIssizlikKurus),
      tlSayi(t.odenecekGvKurus), tlSayi(t.damgaKurus), tlSayi(t.netOdenecekKurus), tlSayi(t.netSgkPrimiKurus),
      tlSayi(t.sgkMatrahiKurus), tlSayi(t.gvMatrahiKurus), tlSayi(t.besKurus), tlSayi(t.isverenMaliyetiKurus),
    ]);
    for (let c = 5; c <= 19; c++) r.getCell(c).numFmt = PARA_FMT;
  }
  const tSon = wsTah.rowCount;
  sumFormulluSatir(wsTah, "TOPLAM", tIlk, tSon, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19], [4], {
    4: tah.tahakkukToplam.kisiSayisi,
    5: tlSayi(tah.tahakkukToplam.aylikBrutKurus),
    6: tlSayi(tah.tahakkukToplam.fazlaMesaiBrutKurus),
    7: tlSayi(tah.tahakkukToplam.sairOdemeBrutKurus),
    8: tlSayi(tah.tahakkukToplam.isverenSgkKurus),
    9: tlSayi(tah.tahakkukToplam.isverenIstisnaKurus),
    10: tlSayi(tah.tahakkukToplam.netIsverenSgkKurus),
    11: tlSayi(tah.tahakkukToplam.isverenIssizlikKurus),
    12: tlSayi(tah.tahakkukToplam.odenecekGvKurus),
    13: tlSayi(tah.tahakkukToplam.damgaKurus),
    14: tlSayi(tah.tahakkukToplam.netOdenecekKurus),
    15: tlSayi(tah.tahakkukToplam.netSgkPrimiKurus),
    16: tlSayi(tah.tahakkukToplam.sgkMatrahiKurus),
    17: tlSayi(tah.tahakkukToplam.gvMatrahiKurus),
    18: tlSayi(tah.tahakkukToplam.besKurus),
    19: tlSayi(tah.tahakkukToplam.isverenMaliyetiKurus),
  });
  otoGenislik(wsTah);

  // 4) Kesintiler
  const wsKes = wb.addWorksheet("Kesintiler", { views: [{ state: "frozen", ySplit: 2 }] });
  wsKes.addRow([`Personel Kesintileri — ${yil} / ${AYLAR[ay - 1]}`]).font = { bold: true, size: 12 };
  baslikStili(wsKes.addRow([
    "Firma", "Sicil", "Ad Soyad", "Grup", "Şube", "Lokasyon", "Departman",
    "Avans", "BES", "Nafaka", "Haciz", "Diğer", "Toplam Kesinti",
  ]));
  const kIlk = wsKes.rowCount + 1;
  for (const k of tah.kesintiler) {
    const r = wsKes.addRow([
      k.firmaKod, k.sicilNo, k.adSoyad, k.grup, k.subeAdi, k.lokasyonAdi, k.departman,
      tlSayi(k.avansKurus), tlSayi(k.besKurus), tlSayi(k.nafakaKurus), tlSayi(k.hacizKurus), tlSayi(k.digerKesintiKurus), null,
    ]);
    const rn = r.number;
    r.getCell(13).value = { formula: `SUM(H${rn}:L${rn})`, result: tlSayi(k.toplamKesintiKurus) };
    for (let c = 8; c <= 13; c++) r.getCell(c).numFmt = PARA_FMT;
  }
  const kSon = wsKes.rowCount;
  sumFormulluSatir(wsKes, "TOPLAM", kIlk, kSon, [8, 9, 10, 11, 12, 13], [], {
    8: tlSayi(tah.kesintiToplam.avansKurus),
    9: tlSayi(tah.kesintiToplam.besKurus),
    10: tlSayi(tah.kesintiToplam.nafakaKurus),
    11: tlSayi(tah.kesintiToplam.hacizKurus),
    12: tlSayi(tah.kesintiToplam.digerKesintiKurus),
    13: tlSayi(tah.kesintiToplam.toplamKesintiKurus),
  });
  otoGenislik(wsKes);

  // 5) Multinet
  const wsYh = wb.addWorksheet("Multinet", { views: [{ state: "frozen", ySplit: 2 }] });
  wsYh.addRow([`Bordro Dışı Yan Haklar — ${yil} / ${AYLAR[ay - 1]}`]).font = { bold: true, size: 12 };
  baslikStili(wsYh.addRow(["Firma", "Tür", "Birim", "Toplam", "İndirim / İade", "Net Tutar", "Açıklama"]));
  const yIlk = wsYh.rowCount + 1;
  for (const yh of kon.yanHaklar) {
    const r = wsYh.addRow([yh.firmaKod, yh.tur, yh.birim, tlSayi(yh.toplamKurus), tlSayi(yh.indirimKurus), null, yh.aciklama ?? ""]);
    const rn = r.number;
    r.getCell(6).value = { formula: `MAX(0,D${rn}-E${rn})`, result: tlSayi(yh.netKurus) };
    for (const c of [4, 5, 6]) r.getCell(c).numFmt = PARA_FMT;
  }
  const ySon = wsYh.rowCount;
  sumFormulluSatir(wsYh, "TOPLAM", yIlk, ySon, [4, 5, 6], [], {
    4: tlSayi(kon.yanHaklar.reduce((t, x) => t + x.toplamKurus, 0)),
    5: tlSayi(kon.yanHaklar.reduce((t, x) => t + x.indirimKurus, 0)),
    6: tlSayi(kon.yanHaklar.reduce((t, x) => t + x.netKurus, 0)),
  });
  otoGenislik(wsYh);

  // 6) Tazminat
  const wsTz = wb.addWorksheet("Tazminat", { views: [{ state: "frozen", ySplit: 2 }] });
  wsTz.addRow([`Tazminat & Arabuluculuk Dökümü — ${yil} / ${AYLAR[ay - 1]}`]).font = { bold: true, size: 12 };
  baslikStili(wsTz.addRow(["Dönem", "Firma", "Ad Soyad", "Kaynak", "Neden", "Tür", "Bordroda mı?", "Net Ödenen", "Damga Vergisi", "Gelir Vergisi", "Toplam"]));
  const tzIlk = wsTz.rowCount + 1;
  for (const tz of kon.tazminatlar) {
    const r = wsTz.addRow([
      tz.donem, tz.firmaKod, tz.adSoyad, tz.kaynak, tz.neden, tz.tur, tz.bordroyaDahil ? "Evet (Bordroda)" : "Hayır",
      tlSayi(tz.netKurus), tlSayi(tz.damgaKurus), tlSayi(tz.gvKurus), null,
    ]);
    const rn = r.number;
    r.getCell(11).value = { formula: `SUM(H${rn}:J${rn})`, result: tlSayi(tz.toplamKurus) };
    for (const c of [8, 9, 10, 11]) r.getCell(c).numFmt = PARA_FMT;
  }
  const tzSon = wsTz.rowCount;
  sumFormulluSatir(wsTz, "TOPLAM", tzIlk, tzSon, [8, 9, 10, 11], [], {
    8: tlSayi(kon.tazminatlar.reduce((t, x) => t + x.netKurus, 0)),
    9: tlSayi(kon.tazminatlar.reduce((t, x) => t + x.damgaKurus, 0)),
    10: tlSayi(kon.tazminatlar.reduce((t, x) => t + x.gvKurus, 0)),
    11: tlSayi(kon.tazminatlar.reduce((t, x) => t + x.toplamKurus, 0)),
  });
  otoGenislik(wsTz);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Yıllık 2 sekmeli Maliyet/Ciro Excel'i (.xlsx). */
export async function yillikMaliyetExcel(vt: Veritabani, firmaId: number | null, yil: number): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Bordro Modülü";

  const yilVeri = yillikMaliyet(vt, firmaId, yil);

  // 1) Rapor (Yıllık özet + Departman maliyetleri)
  const ws = wb.addWorksheet("Rapor", { views: [{ state: "frozen", xSplit: 1, ySplit: 2 }] });
  konsolideSatirlari(
    ws,
    `${yil} Personel Maliyet / Ciro Tablosu`,
    ["YIL TOPLAM", ...AYLAR.map((a) => a.toLocaleUpperCase("tr-TR"))],
    [yilVeri.toplam, ...yilVeri.aylar.map((a) => a.metrik)],
    true,
  );

  // Departman maliyetleri (Maliyet + Kişi sütunları ayrı blok)
  if (yilVeri.departmanlar.length > 0) {
    ws.addRow([]);
    ws.addRow(["DEPARTMAN MALİYETLERİ (Maliyet TL)"]).font = { bold: true, size: 12 };
    baslikStili(ws.addRow(["Departman", "YIL TOPLAM", "Ort. Kişi", ...AYLAR.map((a) => a.toLocaleUpperCase("tr-TR"))]));
    const dIlk = ws.rowCount + 1;
    for (const d of yilVeri.departmanlar) {
      const r = ws.addRow([d.departman, null, d.ortKisiSayisi, ...d.aylar.map((a) => tlSayi(a.maliyetKurus))]);
      const rn = r.number;
      r.getCell(2).value = { formula: `SUM(D${rn}:O${rn})`, result: tlSayi(d.toplamMaliyetKurus) };
      r.getCell(2).numFmt = PARA_FMT;
      r.getCell(3).numFmt = "0.0";
      for (let c = 4; c <= 15; c++) r.getCell(c).numFmt = PARA_FMT;
    }
    const dSon = ws.rowCount;
    sumFormulluSatir(ws, "DEPARTMAN TOPLAM", dIlk, dSon, [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [], {
      2: tlSayi(yilVeri.departmanlar.reduce((t, d) => t + d.toplamMaliyetKurus, 0)),
    });
  }
  otoGenislik(ws, 12, 34);

  // 2) Tazminat
  const wsTz = wb.addWorksheet("Tazminat", { views: [{ state: "frozen", ySplit: 2 }] });
  wsTz.addRow([`${yil} Yılı Tazminat & Arabuluculuk Dökümü`]).font = { bold: true, size: 12 };
  baslikStili(wsTz.addRow(["Dönem", "Firma", "Ad Soyad", "Kaynak", "Neden", "Tür", "Bordroda mı?", "Net Ödenen", "Damga Vergisi", "Gelir Vergisi", "Toplam"]));
  const tzIlk = wsTz.rowCount + 1;
  for (const tz of yilVeri.tazminatlar) {
    const r = wsTz.addRow([
      tz.donem, tz.firmaKod, tz.adSoyad, tz.kaynak, tz.neden, tz.tur, tz.bordroyaDahil ? "Evet (Bordroda)" : "Hayır",
      tlSayi(tz.netKurus), tlSayi(tz.damgaKurus), tlSayi(tz.gvKurus), null,
    ]);
    const rn = r.number;
    r.getCell(11).value = { formula: `SUM(H${rn}:J${rn})`, result: tlSayi(tz.toplamKurus) };
    for (const c of [8, 9, 10, 11]) r.getCell(c).numFmt = PARA_FMT;
  }
  const tzSon = wsTz.rowCount;
  sumFormulluSatir(wsTz, "TOPLAM", tzIlk, tzSon, [8, 9, 10, 11], [], {
    8: tlSayi(yilVeri.tazminatlar.reduce((t, x) => t + x.netKurus, 0)),
    9: tlSayi(yilVeri.tazminatlar.reduce((t, x) => t + x.damgaKurus, 0)),
    10: tlSayi(yilVeri.tazminatlar.reduce((t, x) => t + x.gvKurus, 0)),
    11: tlSayi(yilVeri.tazminatlar.reduce((t, x) => t + x.toplamKurus, 0)),
  });
  otoGenislik(wsTz);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

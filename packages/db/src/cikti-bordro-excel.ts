/** Aylık Bordro'nun masaüstü ve sunucuda ortak Excel çıktısı. Yalnız mevcut tutarları sunar. */
import ExcelJS from "exceljs";
import { k, type CiktiVerisi } from "./cikti-ortak.js";
import type { BordroSatiri } from "./tipler.js";

type Veri = Pick<CiktiVerisi, "firma" | "baslik" | "donem" | "brutOdemeler">;
type Sutun = {
  ad: string; grup: string; genislik?: number; para?: boolean; toplam?: boolean;
  al: (s: BordroSatiri) => string | number;
};
const PARA = '#,##0.00;[Red](#,##0.00);"—"';
const RENK: Record<string, string> = {
  Personel: "334155", Puantaj: "475569", Ücret: "1D4ED8", Ödemeler: "047857",
  Kesintiler: "BE123C", Sonuç: "0F766E", Hesap: "475569",
};
const tutar = (ad: string, alan: string, grup = "Hesap", toplam = true): Sutun =>
  ({ ad, grup, para: true, toplam, al: (s) => k(s, alan) });
const KIMLIK: Sutun[] = [
  { ad: "Sicil", grup: "Personel", genislik: 14, al: (s) => s.sicilNo ?? "" },
  { ad: "Ad Soyad", grup: "Personel", genislik: 30, al: (s) => `${s.ad} ${s.soyad}` },
  { ad: "BRD", grup: "Personel", genislik: 27, al: (s) => s.brd ?? "" },
  { ad: "Şube", grup: "Personel", genislik: 24, al: (s) => s.subeAdi },
  { ad: "Lokasyon", grup: "Personel", genislik: 24, al: (s) => s.lokasyonAdi },
  { ad: "Grup", grup: "Personel", genislik: 16, al: (s) => s.grup },
];

/** Seçim çağıranda süzülür; çift bordrodaki her istihdam satırı ayrı kalır. */
export async function bordroExcelUret(v: Veri): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TT Persis";
  wb.calcProperties.fullCalcOnLoad = true;
  const satirlar = v.donem.satirlar;
  const gun: Sutun = { ad: "Prim günü", grup: "Puantaj", toplam: true, al: (s) => s.puantaj.primGunu };
  const ucret: Sutun[] = [
    { ad: "Tahakkuk", grup: "Ücret", genislik: 16, al: (s) => s.tahakkukSekli },
    { ad: "Ücret şekli", grup: "Ücret", genislik: 16, al: (s) => s.ucretSekli },
    { ad: "Tanımlı ücret (TL)", grup: "Ücret", para: true, al: (s) => s.ucretKurus },
  ];
  const odemeler = [...new Set(satirlar.flatMap((s) => Object.keys(s.puantaj.odemeler)))].sort((a, b) => a.localeCompare(b, "tr"));
  const kesintiler = [...new Set(satirlar.flatMap((s) => Object.keys(s.puantaj.kesintiler)))].sort((a, b) => a.localeCompare(b, "tr"));
  const net = tutar("Net ödenecek (TL)", "netOdenecek", "Sonuç");

  const sayfa = (ad: string, kolonlar: Sutun[], aciklama: string) => {
    const ws = wb.addWorksheet(ad, {
      views: [{ state: "frozen", xSplit: 2, ySplit: 7, showGridLines: false, zoomScale: 90 }],
      properties: { defaultRowHeight: 23 },
      pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const n = kolonlar.length;
    const bant = (no: number, metin: string, boyut: number, dolgu: string, renk: string) => {
      ws.mergeCells(no, 1, no, n);
      const c = ws.getCell(no, 1);
      c.value = metin; // ExcelJS metni string olarak yazar; formül nesnesi oluşturulmaz.
      c.font = { name: "Aptos", size: boyut, bold: no === 1, color: { argb: renk } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: dolgu } };
      c.alignment = { vertical: "middle", wrapText: true, indent: 1 };
    };
    bant(1, "AYLIK BORDRO", 22, "0F172A", "FFFFFF");
    bant(2, `${v.firma.unvan} · ${v.baslik}`, 12, "0F172A", "FFFFFF");
    const kilitli = v.donem.durum === "KİLİTLİ";
    bant(3, `${kilitli ? "KİLİTLİ" : "TASLAK — kesinleşmemiş"} · ${new Set(satirlar.map((s) => s.personelId)).size} kişi · ${satirlar.length} bordro satırı · Tutarlar TL`, 10,
      kilitli ? "E2E8F0" : "FEF3C7", "334155");
    bant(4, aciklama, 10, "F8FAFC", "475569");
    ws.getRow(1).height = 42;
    ws.getRow(2).height = 32;
    ws.getRow(3).height = 26;
    ws.getRow(4).height = 32;
    // İki kademeli başlık: bölüm bandı + filtrelenebilir kolon adları.
    for (let bas = 0; bas < n;) {
      const grup = kolonlar[bas]!.grup;
      let son = bas + 1;
      while (son < n && kolonlar[son]!.grup === grup) son++;
      if (son - bas > 1) ws.mergeCells(6, bas + 1, 6, son);
      const c = ws.getCell(6, bas + 1);
      c.value = grup;
      c.font = { name: "Aptos", size: 10, bold: true, color: { argb: "FFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: RENK[grup]! } };
      c.alignment = { vertical: "middle", indent: 1 };
      bas = son;
    }
    ws.getRow(6).height = 25;
    ws.getRow(7).height = 44;
    kolonlar.forEach((s, i) => {
      const c = ws.getCell(7, i + 1);
      c.value = s.ad;
      c.font = { name: "Aptos", size: 10, bold: true, color: { argb: RENK[s.grup]! } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "E2E8F0" } };
      c.alignment = { vertical: "middle", wrapText: true };
      ws.getColumn(i + 1).width = s.genislik ?? Math.min(26, Math.max(17, s.ad.length * 0.7));
    });
    const toplamlar = kolonlar.map(() => 0);
    satirlar.forEach((s, i) => {
      const no = 8 + i;
      kolonlar.forEach((kol, j) => {
        const deger = kol.al(s);
        const c = ws.getCell(no, j + 1);
        c.value = kol.para && typeof deger === "number" ? deger / 100 : deger;
        c.font = { name: "Aptos", size: 10, bold: kol.grup === "Sonuç", color: { argb: "0F172A" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: kol.grup === "Sonuç" ? "DCFCE7" : i % 2 ? "F1F5F9" : "FFFFFF" } };
        c.alignment = { vertical: "middle", horizontal: typeof deger === "number" ? "right" : "left" };
        if (kol.para) c.numFmt = PARA;
        // Önbellekli Excel toplamı için para tam sayı kuruş olarak toplanır.
        if (kol.toplam && typeof deger === "number") toplamlar[j] = toplamlar[j]! + deger;
      });
    });
    const son = 7 + satirlar.length;
    const toplam = ws.getRow(son + 1);
    toplam.height = 29;
    for (let j = 0; j < n; j++) {
      const c = toplam.getCell(j + 1);
      const kol = kolonlar[j]!;
      if (j === 0) c.value = "TOPLAM";
      else if (kol.toplam) {
        const harf = ws.getColumn(j + 1).letter;
        c.value = satirlar.length ? { formula: `SUBTOTAL(109,${harf}8:${harf}${son})`, result: toplamlar[j]! / (kol.para ? 100 : 1) } : 0;
      }
      c.font = { name: "Aptos", size: 10, bold: true, color: { argb: "FFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "0F172A" } };
      c.border = { top: { style: "medium", color: { argb: "0F766E" } } };
      if (kol.para) c.numFmt = PARA;
    }
    ws.autoFilter = { from: { row: 7, column: 1 }, to: { row: Math.max(7, son), column: n } };
    ws.pageSetup.printTitlesRow = "1:7";
    ws.pageSetup.printArea = `A1:${ws.getColumn(n).letter}${son + 1}`;
    ws.headerFooter.oddFooter = "&LTT Persis&RSayfa &P / &N";
    return ws;
  };

  sayfa("Ödeme özeti", [
    ...KIMLIK.filter((s) => ["Sicil", "Ad Soyad", "Şube", "Lokasyon"].includes(s.ad)), gun, net,
    tutar("Sair kesinti toplamı (TL)", "sairKesinti", "Kesintiler"),
    tutar("Brüt toplam (TL)", "brutToplam"),
  ], "Net ödenecek, bordro motorunun kesintiler sonrası sonucudur. Ödeme ve kesinti kalemleri ile ücret bilgileri Bordro ayrıntısı sayfasındadır.");
  sayfa("Bordro ayrıntısı", [
    ...KIMLIK, gun,
    ...(["fm1Saat", "fm2Saat"] as const).map((alan, i): Sutun => ({ ad: `FM${i + 1} saat`, grup: "Puantaj", toplam: true, al: (s) => Number(s.puantaj[alan]) })),
    ...ucret,
    ...odemeler.map((ad): Sutun => ({ ad: `${ad} (${v.brutOdemeler.has(ad) ? "brüt" : "net"})`, grup: "Ödemeler", para: true, toplam: true, al: (s) => (s.puantaj.odemeler[ad] ?? 0) })),
    ...kesintiler.map((ad): Sutun => ({ ad, grup: "Kesintiler", para: true, toplam: true, al: (s) => (s.puantaj.kesintiler[ad] ?? 0) })),
    tutar("Sair kesinti toplamı (TL)", "sairKesinti", "Kesintiler"), net,
    ...([
      ["Maaş brüt", "aylikBrut"], ["Fazla mesai brüt", "fazlaMesaiBrut"], ["Diğer ödeme brüt", "sairOdemeBrut"],
      ["Brüt toplam", "brutToplam"], ["SGK matrahı", "sgkMatrahi"], ["İşçi SGK", "isciSgk"], ["İşçi işsizlik", "isciIssizlik"],
      ["GV matrahı", "gvMatrahi"], ["Kümülatif GV matrahı", "devirMatrahSonra"], ["Gelir vergisi", "gelirVergisi"],
      ["Asgari ücret GV istisnası", "asgariIstisna"], ["Ödenecek GV", "odenecekGv"], ["Damga", "damga"],
      ["İşveren SGK", "isverenSgk"], ["İşveren işsizlik", "isverenIssizlik"], ["İşveren istisnası", "isverenIstisna"],
      ["Ödenecek SGK primi", "netOdenecekSgkPrimi"], ["Toplam maliyet", "toplamMaliyet"],
    ] as const).map(([ad, alan]) => tutar(`${ad} (TL)`, alan, "Hesap", alan !== "devirMatrahSonra")),
  ], "Ödemeler, bordrodaki giriş tutarlarıdır; net/brüt türü başlıkta belirtilir. Tanımlı ücret aylık hakediş değildir; tahakkuk ve ücret şekliyle birlikte okunur. Kesinti kalemleri ile sair kesinti toplamı birlikte toplanmaz.");
  if (v.donem.uyarilar.length) {
    const ws = wb.addWorksheet("Uyarılar");
    ws.columns = [{ header: "Bordro uyarıları", key: "uyari", width: 110 }];
    v.donem.uyarilar.forEach((uyari) => { const r = ws.addRow([uyari]); r.alignment = { wrapText: true }; r.height = 36; });
    ws.getRow(1).font = { bold: true, size: 12 };
  }
  wb.views = [{ activeTab: 0, firstSheet: 0, visibility: "visible", x: 0, y: 0, width: 1600, height: 900 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

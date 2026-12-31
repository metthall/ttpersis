/**
 * İkramiye ve Merkez – Depo prim çalışmaları: Excel şablonu, Excel içe aktarma ve yönetim sunum çıktısı (Excel / PDF).
 * Şablon ve okuma ExcelJS / Python işçisiyle; çıktı Python `cikti.xlsx` / `cikti.pdf` yöntemiyle üretilir.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import type { Istemci, Sorgulayici } from "@bordro/db-pg";
import { bosMu, sade } from "@bordro/db/ice-alanlar";
import {
  PRIM_CALISMA_KALEMI,
  kuralOzetiMetni,
  primKirilimHesapla,
  type PrimCalismasi,
  type PrimCiktiSecenek,
  type PrimExcelOnizleme,
  type PrimExcelSatirDurumu,
  type PrimKirilimSatiri,
} from "@bordro/db/prim-calisma";
import type { IceHucre, IceKaynak } from "@bordro/db/tipler";
import { aySiniri } from "@bordro/db/yan-hak-kayit";
import { HttpHatasi } from "../kimlik.js";
import { dosyaAdiTemizle, geciciDosya } from "../rotalar/yukleme.js";
import { getir, sakla } from "../rpc/multinet-kart.js";
import { yuklemeKimligi } from "../rpc/pdks.js";
import type { Ctx } from "../sunucu.js";
import { maliyetHesapla, senaryoKiyasla } from "./calisma-analiz.js";

const AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const tlMetin = (kurus: number | null | undefined): string | null => (kurus == null ? null : (kurus / 100).toFixed(2));
const excelMetin = (s: string): string => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const dosyaTemizle = (ad: string): string => dosyaAdiTemizle(ad).replace(/\.[^.]*$/, "") || "calisma";

export async function calismaSablonOlustur(calisma: PrimCalismasi): Promise<{ dosyaAdi: string; mime: string; veri: string }> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Liste");
  const basliklar = ["Firma Kodu", "Sicil No", "Ad Soyad", "Performans %", "Elle Net Tutar (TL)", "Not"];
  const ustSatir = ws.addRow(basliklar);
  ustSatir.font = { bold: true };
  ustSatir.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8E4DC" } };

  for (const k of calisma.kisiler) {
    ws.addRow([
      excelMetin(k.firmaKod),
      excelMetin(k.sicilNo ?? ""),
      excelMetin(k.ad),
      k.performans,
      k.elleKurus != null ? Number((k.elleKurus / 100).toFixed(2)) : "",
      excelMetin(k.notu ?? ""),
    ]);
  }
  if (!calisma.kisiler.length) {
    ws.addRow(["ORNEK", "1001", "Personel A", 100, "", "İsteğe bağlı not"]);
  }
  ws.columns.forEach((col, i) => {
    col.width = [14, 14, 28, 14, 22, 32][i] ?? 16;
  });
  ws.getColumn(5).numFmt = "#,##0.00";
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    dosyaAdi: `${dosyaTemizle(calisma.ad)}-sablon.xlsx`,
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    veri: buf.toString("base64"),
  };
}

function kolonIndeksi(basliklar: readonly unknown[], adaylar: readonly string[]): number {
  const norm = basliklar.map((b) => sade(String(b ?? "")));
  for (const a of adaylar) {
    const idx = norm.findIndex((n) => n === sade(a) || n.includes(sade(a)));
    if (idx >= 0) return idx;
  }
  return -1;
}

function kurusParse(ham: IceHucre | undefined): number | null {
  if (bosMu(ham)) return null;
  if (typeof ham === "number") {
    if (!Number.isFinite(ham) || ham < 0 || ham > 1e9) throw new Error("Negatif veya aralık dışı tutar");
    return Math.round(ham * 100);
  }
  let m = String(ham).trim().replace(/^(₺|TL)\s*|\s*(₺|TL)$/gi, "").replace(/\s+/g, "");
  if (!m) return null;
  if (m.includes(",") && m.includes(".")) {
    // 1.234,56 veya 1,234.56
    if (m.lastIndexOf(",") > m.lastIndexOf(".")) m = m.replace(/\./g, "").replace(",", ".");
    else m = m.replace(/,/g, "");
  } else if (m.includes(",")) {
    m = m.replace(",", ".");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(m)) throw new Error(`Geçersiz tutar: "${String(ham)}"`);
  const n = Number(m);
  if (!Number.isFinite(n) || n < 0 || n > 1e9) throw new Error("Tutar aralık dışı");
  return Math.round(n * 100);
}

function performansParse(ham: IceHucre | undefined): number | null {
  if (bosMu(ham)) return null;
  const s = String(ham).trim().replace(/%/g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 300) {
    throw new Error(`Performans % 0–300 arası tam sayı olmalı: "${String(ham)}"`);
  }
  return n;
}

interface AdayPersonel {
  id: number;
  kisi_id: number | null;
  firma_id: number;
  firma_kod: string;
  sicil_no: string | null;
  ad: string;
}

const kisiAnahtar = (p: { kisi_id: number | null; id: number }): number => (p.kisi_id != null ? p.kisi_id : -p.id);

async function excelSatirlariCoz(
  q: Sorgulayici,
  calisma: PrimCalismasi,
  kaynak: IceKaynak,
  merkezDepoLoklar: number[] | null,
): Promise<PrimExcelSatirDurumu[]> {
  const [bas, son] = aySiniri(calisma.yil, calisma.ay);
  const adaylar = (await q.query<AdayPersonel>(
    `SELECT p.id::int AS id, p.kisi_id::int AS kisi_id, p.firma_id::int AS firma_id, f.kod AS firma_kod, p.sicil_no, p.ad || ' ' || p.soyad AS ad
       FROM personel p JOIN firma f ON f.id = p.firma_id
      WHERE p.ise_giris <= $2::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= $1::date)
        AND ($3::bigint[] IS NULL OR p.lokasyon_id = ANY($3::bigint[]))`,
    [bas, son, merkezDepoLoklar],
  )).rows;

  const adayKisiMap = new Map(adaylar.map((p) => [p.id, kisiAnahtar(p)]));
  const firmaSicil = new Map<string, AdayPersonel[]>();
  const sadeceSicil = new Map<string, AdayPersonel[]>();
  for (const p of adaylar) {
    const sic = (p.sicil_no ?? "").trim();
    if (!sic) continue;
    const fk = `${p.firma_kod.trim().toLocaleUpperCase("tr")}|${sic}`;
    firmaSicil.set(fk, [...(firmaSicil.get(fk) ?? []), p]);
    sadeceSicil.set(sic, [...(sadeceSicil.get(sic) ?? []), p]);
  }
  const mevcutMap = new Map(calisma.kisiler.map((k) => [k.personelId, k]));
  const mevcutKisiAnahtar = new Map<number, number>();
  for (const k of calisma.kisiler) {
    const ka = adayKisiMap.get(k.personelId);
    if (ka != null) mevcutKisiAnahtar.set(ka, k.personelId);
  }

  if (!kaynak.basliklar.length) throw new HttpHatasi(422, "gecersiz-dosya", "Excel dosyasında okunabilir sayfa veya başlık satırı yok");
  const iFirma = kolonIndeksi(kaynak.basliklar, ["firma kodu", "firma"]);
  const iSicil = kolonIndeksi(kaynak.basliklar, ["sicil no", "sicil"]);
  const iAd = kolonIndeksi(kaynak.basliklar, ["ad soyad", "personel"]);
  const iPerf = kolonIndeksi(kaynak.basliklar, ["performans"]);
  const iElle = kolonIndeksi(kaynak.basliklar, ["elle net tutar", "elle tutar", "net tutar", "tutar"]);
  const iNot = kolonIndeksi(kaynak.basliklar, ["not", "aciklama"]);
  if (iSicil < 0) throw new HttpHatasi(422, "gecersiz-dosya", 'Excel dosyasında "Sicil No" sütunu bulunamadı');

  const gorulen = new Set<number>();
  const sonuc: PrimExcelSatirDurumu[] = [];
  for (const satirObj of kaynak.satirlar) {
    const row = satirObj.h;
    const firmaKod = iFirma >= 0 && !bosMu(row[iFirma]) ? String(row[iFirma]).trim() : "";
    const sicilNo = !bosMu(row[iSicil]) ? String(row[iSicil]).trim() : "";
    const adMetin = iAd >= 0 && !bosMu(row[iAd]) ? String(row[iAd]).trim() : "";
    if (!firmaKod && !sicilNo && !adMetin) continue;
    const satirNo = satirObj.no;

    try {
      if (!sicilNo) throw new Error("Sicil No boş");
      const eslesme = firmaKod
        ? (firmaSicil.get(`${firmaKod.toLocaleUpperCase("tr")}|${sicilNo}`) ?? [])
        : (sadeceSicil.get(sicilNo) ?? []);
      if (!eslesme.length) throw new Error(calisma.tur === "MERKEZ_DEPO" ? "Bu ayda merkez/depo kapsamında çalışan personel bulunamadı" : "Bu ayda çalışan personel bulunamadı");
      if (eslesme.length > 1) throw new Error("Bu sicil birden çok firmada var; Firma Kodu sütununu doldurun");
      const p = eslesme[0]!;
      const ka = kisiAnahtar(p);
      if (gorulen.has(ka)) throw new Error("Bu personel dosyada birden fazla satırda yer alıyor");
      gorulen.add(ka);

      const performans = iPerf >= 0 ? performansParse(row[iPerf]) : null;
      const elleKurus = iElle >= 0 ? kurusParse(row[iElle]) : null;
      const notu = iNot >= 0 && !bosMu(row[iNot]) ? String(row[iNot]).trim().slice(0, 500) : null;
      const mevcut = mevcutMap.get(p.id);
      if (!mevcut && mevcutKisiAnahtar.has(ka)) {
        throw new Error("Aynı kişinin farklı bir firma/dönem kartı bu çalışmada zaten kayıtlı");
      }

      if (!mevcut) {
        sonuc.push({ satirNo, firmaKod: p.firma_kod, sicilNo: p.sicil_no ?? sicilNo, ad: p.ad, personelId: p.id, durum: "YENI", performans: performans ?? 100, elleKurus, notu, mesaj: null });
      } else {
        const yeniPerf = performans ?? mevcut.performans;
        const yeniElle = iElle >= 0 ? elleKurus : mevcut.elleKurus;
        const yeniNot = iNot >= 0 ? notu : mevcut.notu;
        const degisti = yeniPerf !== mevcut.performans || yeniElle !== mevcut.elleKurus || (yeniNot ?? null) !== (mevcut.notu ?? null);
        sonuc.push({
          satirNo, firmaKod: p.firma_kod, sicilNo: p.sicil_no ?? sicilNo, ad: p.ad, personelId: p.id,
          durum: degisti ? "GUNCELLENECEK" : "DEGISMEDI",
          performans: yeniPerf, elleKurus: yeniElle, notu: yeniNot, mesaj: null,
        });
      }
    } catch (e) {
      sonuc.push({
        satirNo, firmaKod, sicilNo, ad: adMetin, personelId: null,
        durum: "HATA", performans: null, elleKurus: null, notu: null,
        mesaj: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return sonuc;
}

function onizlemeOzet(anahtar: string, dosyaAdi: string, satirlar: PrimExcelSatirDurumu[]): PrimExcelOnizleme {
  return {
    anahtar,
    dosyaAdi,
    yeniSayisi: satirlar.filter((s) => s.durum === "YENI").length,
    guncelleSayisi: satirlar.filter((s) => s.durum === "GUNCELLENECEK").length,
    degismeyenSayisi: satirlar.filter((s) => s.durum === "DEGISMEDI").length,
    hataSayisi: satirlar.filter((s) => s.durum === "HATA").length,
    satirlar,
  };
}

export async function calismaExcelOku(
  c: Ctx,
  calisma: PrimCalismasi,
  yol: string,
  merkezDepoLoklar: number[] | null,
): Promise<PrimExcelOnizleme> {
  const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "prim");
  let kaynak: IceKaynak;
  try {
    kaynak = await c.isci.cagir<IceKaynak>("excel.oku", { yol: g.yol, sayfa: null, baslik_satiri: 1 }, 300_000);
  } finally {
    await g.bitir();
  }
  kaynak.dosya = g.dosyaAdi;
  const anahtar = `primcalisma:${calisma.id}:${yol}`;
  sakla(c.kimlik!.kullaniciId, anahtar, 0, kaynak);
  const satirlar = await excelSatirlariCoz(c.db, calisma, kaynak, merkezDepoLoklar);
  return onizlemeOzet(anahtar, kaynak.dosya, satirlar);
}

export async function calismaExcelUygula(
  q: Istemci,
  c: Ctx,
  calisma: PrimCalismasi,
  anahtar: string,
  merkezDepoLoklar: number[] | null,
): Promise<{ eklenen: number; guncellenen: number; hataSayisi: number; eklenenIdler: number[] }> {
  if (!anahtar.startsWith(`primcalisma:${calisma.id}:`)) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Dosya başka bir çalışma için okunmuştu; yeniden yükleyin");
  }
  const kaynak = getir(c.kimlik!.kullaniciId, anahtar, 0);
  const satirlar = await excelSatirlariCoz(q, calisma, kaynak, merkezDepoLoklar);
  const hataSayisi = satirlar.filter((s) => s.durum === "HATA").length;
  const yeniler = satirlar.filter((s) => s.durum === "YENI" && s.personelId !== null);
  const gunceller = satirlar.filter((s) => s.durum === "GUNCELLENECEK" && s.personelId !== null);
  let eklenenIdler: number[] = [];
  if (yeniler.length) {
    const r = await q.query<{ personel_id: number }>(
      `INSERT INTO prim_ozel_kisi (calisma_id, personel_id, firma_id, performans, elle_kurus, notu)
       SELECT $1::bigint, p.id, p.firma_id, x.performans, x.elle_kurus, x.notu
         FROM unnest($2::bigint[], $3::int[], $4::bigint[], $5::text[]) AS x(pid, performans, elle_kurus, notu)
         JOIN personel p ON p.id = x.pid
       ON CONFLICT DO NOTHING RETURNING personel_id`,
      [
        calisma.id,
        yeniler.map((s) => s.personelId!),
        yeniler.map((s) => s.performans ?? 100),
        yeniler.map((s) => s.elleKurus),
        yeniler.map((s) => s.notu),
      ],
    );
    eklenenIdler = r.rows.map((x) => Number(x.personel_id));
  }
  if (gunceller.length) {
    await q.query(
      `UPDATE prim_ozel_kisi k
          SET performans = x.performans, elle_kurus = x.elle_kurus, notu = x.notu
         FROM unnest($2::bigint[], $3::int[], $4::bigint[], $5::text[]) AS x(pid, performans, elle_kurus, notu)
        WHERE k.calisma_id = $1::bigint AND k.personel_id = x.pid`,
      [
        calisma.id,
        gunceller.map((s) => s.personelId!),
        gunceller.map((s) => s.performans ?? 100),
        gunceller.map((s) => s.elleKurus),
        gunceller.map((s) => s.notu),
      ],
    );
  }
  return { eklenen: eklenenIdler.length, guncellenen: gunceller.length, hataSayisi, eklenenIdler };
}

function kirilimBolumu(baslik: string, etiket: string, satirlar: readonly PrimKirilimSatiri[], maliyetDahil: boolean) {
  return {
    baslik,
    kolonlar: [
      { ad: etiket, tur: "metin" },
      { ad: "Kişi", tur: "sayi" },
      { ad: "Toplam Net (TL)", tur: "para" },
      { ad: "Ortalama Net (TL)", tur: "para" },
      { ad: "Ortanca Net (TL)", tur: "para" },
      { ad: "Pay %", tur: "metin" },
      ...(maliyetDahil ? [
        { ad: "Brüt Fark (TL)", tur: "para" },
        { ad: "İşveren Maliyeti (TL)", tur: "para" },
        { ad: "Çarpan", tur: "metin" },
      ] : []),
    ],
    satirlar: satirlar.map((s) => [
      s.ad,
      s.kisiSayisi,
      tlMetin(s.netKurus),
      tlMetin(s.ortalamaNetKurus),
      tlMetin(s.ortancaNetKurus),
      `%${s.payYuzde.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`,
      ...(maliyetDahil ? [
        tlMetin(s.brutFarkKurus ?? 0),
        tlMetin(s.isverenMaliyetFarkKurus ?? 0),
        s.maliyetCarpani != null ? `${s.maliyetCarpani.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}x` : "—",
      ] : []),
    ]),
    toplam: true,
    toplamKolonlari: maliyetDahil ? [1, 2, 6, 7] : [1, 2],
  };
}

export async function calismaSunumCiktisi(
  c: Ctx,
  calisma: PrimCalismasi,
  bicim: "xlsx" | "pdf",
  secenek: PrimCiktiSecenek,
  kiyasCalismalar: readonly PrimCalismasi[],
): Promise<{ dosyaAdi: string; mime: string; veri: string }> {
  const maliyetDahil = secenek.maliyetDahil ?? false;
  const analiz = maliyetDahil ? await maliyetHesapla(c.db, calisma) : null;
  const maliyetMap = new Map((analiz?.satirlar ?? []).map((s) => [s.personelId, s]));
  const kirilim = analiz?.kirilim ?? primKirilimHesapla(calisma.kisiler);
  const kiyas = kiyasCalismalar.length >= 2 ? await senaryoKiyasla(c.db, kiyasCalismalar, maliyetDahil) : null;

  const ozetSatirlar: Array<[string, string | number | null]> = [
    ["Çalışma Adı", calisma.ad],
    ["Dönem", `${AY_ADLARI[calisma.ay - 1]} ${calisma.yil}`],
    ["Bordro Kalemi", PRIM_CALISMA_KALEMI[calisma.tur]],
    ["Tür", calisma.senaryo ? "Senaryo (bordroya önerilmez)" : calisma.durum === "TASLAK" ? "Taslak" : "Bordroya Gönderildi"],
    ["Kural Özeti", kuralOzetiMetni(calisma)],
    ["Kişi Sayısı", calisma.kisiSayisi],
    ["Toplam Net (TL)", tlMetin(calisma.toplamKurus)],
  ];
  if (analiz) {
    ozetSatirlar.push(
      ["Toplam Brüt Fark (TL)", tlMetin(analiz.ozet.toplamBrutFarkKurus)],
      ["Toplam İşveren SGK + İşsizlik (TL)", tlMetin(analiz.ozet.toplamIsverenSgkFarkKurus + analiz.ozet.toplamIsverenIssizlikFarkKurus)],
      ["Toplam İşveren İstisna Farkı (TL)", tlMetin(analiz.ozet.toplamIsverenIstisnaFarkKurus)],
      ["Toplam İşveren Maliyeti (TL)", tlMetin(analiz.ozet.toplamIsverenMaliyetFarkKurus)],
      ["Maliyet Çarpanı", analiz.ozet.maliyetCarpani != null ? `${analiz.ozet.maliyetCarpani.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}x` : "—"],
      ["SGK Tavanı Aşan Kişi", analiz.ozet.sgkTavanAsanSayisi],
      ["Sonraki Aya Devreden SGK Matrahı (TL)", tlMetin(analiz.ozet.toplamSgkDevirArtisKurus)],
      ["Vergi Dilimi Atlayan Kişi", analiz.ozet.gvDilimAtlayanSayisi],
    );
  }

  const bolumler: unknown[] = [
    {
      baslik: "Yönetici Özeti",
      kolonlar: [{ ad: "Gösterge", tur: "metin" }, { ad: "Değer", tur: "metin" }],
      satirlar: ozetSatirlar,
      toplam: false,
    },
  ];
  if (kiyas) {
    bolumler.push({
      baslik: "Senaryo Karşılaştırması",
      kolonlar: [
        { ad: "Çalışma", tur: "metin" },
        { ad: "Dönem", tur: "metin" },
        { ad: "Kural", tur: "metin" },
        { ad: "Kişi", tur: "sayi" },
        { ad: "Toplam Net (TL)", tur: "para" },
        { ad: "Net Fark (TL)", tur: "para" },
        ...(maliyetDahil ? [
          { ad: "İşveren Maliyeti (TL)", tur: "para" },
          { ad: "Maliyet Farkı (TL)", tur: "para" },
          { ad: "Çarpan", tur: "metin" },
        ] : []),
      ],
      satirlar: kiyas.satirlar.map((s) => [
        `${s.ad}${s.senaryo ? " (Senaryo)" : ""}`,
        `${AY_ADLARI[s.ay - 1]} ${s.yil}`,
        s.kuralMetni,
        s.kisiSayisi,
        tlMetin(s.toplamNetKurus),
        tlMetin(s.netFarkKurus),
        ...(maliyetDahil ? [
          tlMetin(s.toplamIsverenMaliyetFarkKurus ?? 0),
          tlMetin(s.maliyetFarkKurus ?? 0),
          s.maliyetCarpani != null ? `${s.maliyetCarpani.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}x` : "—",
        ] : []),
      ]),
      toplam: false,
    });
  }

  bolumler.push(kirilimBolumu("Firma Kırılımı", "Firma", kirilim.firma, maliyetDahil));
  bolumler.push(kirilimBolumu("Birim Kırılımı", "Birim", kirilim.birim, maliyetDahil));
  bolumler.push(kirilimBolumu("Lokasyon Kırılımı", "Lokasyon", kirilim.lokasyon, maliyetDahil));
  if (kirilim.kademe.some((k) => k.ad !== "Kademesiz")) {
    bolumler.push(kirilimBolumu("Kademe Kırılımı", "Kademe", kirilim.kademe, maliyetDahil));
  }

  bolumler.push({
    baslik: "Kişi Detayı",
    kolonlar: [
      { ad: "Personel", tur: "metin" },
      { ad: "Sicil", tur: "metin" },
      { ad: "Firma", tur: "metin" },
      { ad: "Birim", tur: "metin" },
      { ad: "Lokasyon", tur: "metin" },
      { ad: "Kademe", tur: "metin" },
      { ad: "Kıdem (Ay)", tur: "sayi" },
      { ad: "Perf %", tur: "sayi" },
      { ad: "Net Tutar (TL)", tur: "para" },
      ...(maliyetDahil ? [
        { ad: "Brüt Fark (TL)", tur: "para" },
        { ad: "İşveren Maliyeti (TL)", tur: "para" },
        { ad: "GV Dilim", tur: "metin" },
      ] : []),
      { ad: "Hesap / Not", tur: "metin" },
    ],
    satirlar: calisma.kisiler.map((k) => {
      const m = maliyetMap.get(k.personelId);
      const notParca = [k.hesapOzeti, k.notu].filter(Boolean).join(" | ");
      return [
        k.ad,
        k.sicilNo ?? "",
        k.firmaKod,
        k.birim ?? "",
        k.lokasyon ?? "",
        k.kademeKod ?? "",
        k.kidemAy ?? null,
        k.performans,
        tlMetin(k.tutarKurus),
        ...(maliyetDahil ? [
          tlMetin(m?.brutFarkKurus ?? 0),
          tlMetin(m?.isverenMaliyetFarkKurus ?? 0),
          m ? (m.gvDilimSonra > m.gvDilimOnce ? `%${m.gvDilimOnce}→%${m.gvDilimSonra}` : `%${m.gvDilimOnce}`) : "",
        ] : []),
        notParca,
      ];
    }),
    toplam: true,
    toplamKolonlari: maliyetDahil ? [8, 9, 10] : [8],
  });

  const notlar = [
    ...(calisma.aciklama ? [calisma.aciklama] : []),
    ...(analiz?.uyarilar ?? []),
    ...(kiyas?.uyarilar ?? []),
    "Tutarlar bilgilendirme ve yönetim onayı amaçlıdır; bordroya Aylık Bordro ekranında onaylanana kadar yazılmaz.",
  ];

  const belge = {
    baslik: `${calisma.ad} — ${PRIM_CALISMA_KALEMI[calisma.tur]} Sunumu`,
    altBaslik: `${AY_ADLARI[calisma.ay - 1]} ${calisma.yil} · ${calisma.kisiSayisi} kişi · ${kuralOzetiMetni(calisma)}`,
    taslak: calisma.senaryo || calisma.durum === "TASLAK",
    yatay: true,
    sayfaBol: true,
    notlar,
    bolumler,
    marka: null,
  };

  const klasor = await mkdtemp(join(tmpdir(), "ttprim-"));
  try {
    const yol = join(klasor, `sunum.${bicim}`);
    await c.isci.cagir(bicim === "xlsx" ? "cikti.xlsx" : "cikti.pdf", { belge, yol }, 180_000);
    const icerik = await readFile(yol);
    return {
      dosyaAdi: `${dosyaTemizle(calisma.ad)}-sunum.${bicim}`,
      mime: bicim === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      veri: icerik.toString("base64"),
    };
  } finally {
    await rm(klasor, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined);
  }
}

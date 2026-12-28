/**
 * PDF araçları (`pdf:bilgi`, `pdf:birlestir`, `pdf:bol`): Python işçisinin `pdf.*` yöntemleri (pypdf); masaüstüyle aynı kurallar.
 * Dosyalar tarayıcıdan `amac=pdf` ile yüklenir (`yukleme:<id>`), sonuç base64 olarak döner (tarayıcı indirir); sunucuda kalıcı dosya bırakılmaz.
 * Sınırlar: en çok 30 PDF birleştirilir, sonuç en çok 60 MB; bölmede en çok 200 parça. Yetki: `personel.oku`.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import type { Ctx } from "../sunucu.js";
import { yuklemeKimligi } from "./pdks.js";

const SONUC_AZAMI = 60 * 1024 * 1024;
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const yukT = z.string().regex(/^yukleme:\d+$/, "Önce dosyayı seçin (tarayıcıdan yükleme gerekir)");

/** Işçi hatasını kullanıcıya anlaşılır 422'ye çevirir (bozuk/şifreli PDF). */
const pdfHatasi = (e: unknown): never => {
  if (e instanceof HttpHatasi) throw e;
  const m = e instanceof Error ? e.message.replace(/^\w+Error: /, "") : String(e);
  throw hata422(`PDF işlenemedi: ${m}`.slice(0, 300));
};

export const pdfKanallari = {
  async bilgi(c: Ctx, a: unknown[]): Promise<{ sayfa: number; sifreli: boolean }> {
    const [yol] = dogrula(z.tuple([yukT]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "pdf");
    try { return await c.isci.cagir<{ sayfa: number; sifreli: boolean }>("pdf.bilgi", { yol: g.yol }, 60_000); }
    catch (e) { return pdfHatasi(e); }
    finally { await g.bitir(); }
  },

  async birlestir(c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string; sayfa: number }> {
    const [yollar] = dogrula(z.tuple([z.array(yukT).min(2, "Birleştirmek için en az iki PDF seçin").max(30, "En çok 30 PDF birleştirilebilir")]), a);
    const hazir: Array<Awaited<ReturnType<typeof geciciDosya>>> = [];
    const t = await mkdtemp(join(tmpdir(), "hrpdf-"));
    try {
      for (const y of yollar) hazir.push(await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(y), "pdf"));
      const cikti = join(t, "birlesik.pdf");
      let s: { pdf: string; sayfa: number };
      try { s = await c.isci.cagir<{ pdf: string; sayfa: number }>("pdf.birlestir", { yollar: hazir.map((h) => h.yol), cikti }, 180_000); }
      catch (e) { return pdfHatasi(e); }
      const bayt = await readFile(cikti);
      if (bayt.length > SONUC_AZAMI) throw hata422("Birleştirilen PDF çok büyük");
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "pdf", olay: "PDF_BIRLESTIRILDI", yeni: { adet: yollar.length, sayfa: s.sayfa }, ip: c.ip });
      return { dosyaAdi: "birlestirilmis.pdf", mime: "application/pdf", veri: bayt.toString("base64"), sayfa: s.sayfa };
    } finally {
      for (const h of hazir) await h.bitir().catch(() => undefined);
      await rm(t, { recursive: true, force: true });
    }
  },

  async bol(c: Ctx, a: unknown[]): Promise<{ dosyaAdi: string; mime: string; veri: string; dosyalar: string[] }> {
    const [yol, araliklar] = dogrula(z.tuple([yukT, z.string().max(200).nullish()]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "pdf");
    const t = await mkdtemp(join(tmpdir(), "hrpdf-"));
    try {
      let s: { dosyalar: string[] };
      try { s = await c.isci.cagir<{ dosyalar: string[] }>("pdf.bol", { yol: g.yol, klasor: join(t, "parca"), araliklar: araliklar ?? "" }, 180_000); }
      catch (e) { return pdfHatasi(e); }
      if (s.dosyalar.length > 200) throw hata422("Çok fazla parça (en çok 200); sayfa aralığı verin");
      // Parça adı kullanıcının dosya adından değil, yüklenen dosyanın adından türetilir (yükleme adı temizlenmiştir)
      const govde = basename(g.dosyaAdi).replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 60) || "belge";
      const adlar = s.dosyalar.map((_, i) => `${govde}_${i + 1}.pdf`);
      const zip = join(t, "parcalar.zip");
      await c.isci.cagir("belge.zip", { yollar: s.dosyalar, adlar, cikti: zip }, 120_000);
      const bayt = await readFile(zip);
      if (bayt.length > SONUC_AZAMI) throw hata422("Bölünen PDF'lerin toplamı çok büyük");
      await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "pdf", olay: "PDF_BOLUNDU", yeni: { parca: adlar.length }, ip: c.ip });
      return { dosyaAdi: `${govde} - ${adlar.length} parça.zip`, mime: "application/zip", veri: bayt.toString("base64"), dosyalar: adlar };
    } finally {
      await g.bitir().catch(() => undefined);
      await rm(t, { recursive: true, force: true });
    }
  },
};

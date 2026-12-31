/**
 * Belge Okuma, Dönüştürme & Ay Kapanış Denetimi araç paketi (16 araç).
 * Yüklenen dosyalardan çıkan her metin/hücre modele dönmeden `veriSuz` / `metinSuz` süzgecinden geçer.
 */
import { metinSuz, veriSuz } from "@bordro/ai";
import { z } from "zod";
import { dosyaAl, dosyaListele } from "../dosya.js";
import { arac, ay, firma, id, kanal, kucuk, yil, type Arac } from "../arac-ortak.js";
import { HttpHatasi } from "../../kimlik.js";
import { PythonHatasi } from "../../cikti/isci.js";

const MODUL = "Belge & Denetim";

const okuPython = async (c: Parameters<Arac["yurut"]>[0], dosyaId: string, sayfa?: string, limit = 200): Promise<Record<string, unknown>> => {
  const d = dosyaAl(c.kimlik!.kullaniciId, dosyaId);
  try {
    const r = await c.isci.cagir<Record<string, unknown>>("ofis.dosya_oku", { icerikBase64: d.icerik.toString("base64"), uzanti: d.uzanti, sayfa: sayfa ?? null, limit }, 45_000);
    return { dosyaAdi: d.ad, uzanti: d.uzanti, ...(veriSuz(r) as Record<string, unknown>) };
  } catch (e) {
    if (e instanceof PythonHatasi) throw new HttpHatasi(422, "dosya-okunamadi", e.message.replace(/^\w+:\s*/, "").slice(0, 300));
    throw e;
  }
};

export const BELGE_ARACLARI: Record<string, Arac> = {
  yuklenen_dosya_listele: arac({
    modul: MODUL, etiket: "Yüklenen dosyaları listele", sayfa: null, girdi: z.object({}),
    aciklama: "Kullanıcının sohbete eklediği geçici belgelerin kimliklerini, adlarını ve boyutlarını listeler.",
    async yurut(c) { return { dosyalar: dosyaListele(c.kimlik!.kullaniciId) }; },
  }),
  yuklenen_dosya_oku: arac({
    modul: MODUL, etiket: "Yüklenen dosyayı oku", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid(), sayfa: z.string().optional(), limit: z.number().int().min(1).max(1000).default(200) }),
    aciklama: "Sohbete yüklenen Excel, CSV, PDF, Word, JSON, XML veya TXT dosyasını TC/IBAN süzerek okur.",
    yurut: (c, g) => okuPython(c, g.dosyaId, g.sayfa, g.limit),
  }),
  yuklenen_excel_sayfalari: arac({
    modul: MODUL, etiket: "Excel sayfa ve kolon listesi", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid() }),
    aciklama: "Yüklenen Excel dosyasındaki sayfa adlarını ve ilk sayfanın kolon başlıklarını döndürür.",
    async yurut(c, g) {
      const r = await okuPython(c, g.dosyaId, undefined, 5);
      return { dosyaAdi: r.dosyaAdi, sayfalar: r.sayfalar, kolonlar: r.kolonlar, toplam: r.toplam };
    },
  }),
  yuklenen_pdf_metin: arac({
    modul: MODUL, etiket: "Yüklenen PDF metnini oku", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid() }),
    aciklama: "Yüklenen PDF dosyasının metnini (TC/IBAN maskelenmiş) çıkarır.",
    yurut: (c, g) => okuPython(c, g.dosyaId),
  }),
  yuklenen_pdf_tablolar: arac({
    modul: MODUL, etiket: "PDF satır/tablo ayrıştırıcı", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid() }),
    aciklama: "Yüklenen PDF metnindeki düzenli boşluklu veya sekme/noktalı virgül ayrılmış satırları tablo olarak çıkarır.",
    async yurut(c, g) {
      const r = await okuPython(c, g.dosyaId);
      const metin = String(r.metin ?? "");
      const satirlar = metin.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 300).map((s) => s.split(/\s{2,}|\t|;/).map((h) => h.trim()));
      return { dosyaAdi: r.dosyaAdi, sayfaSayisi: r.sayfaSayisi, ayristirilanSatir: satirlar.length, satirlar: veriSuz(satirlar) };
    },
  }),
  yuklenen_docx_oku: arac({
    modul: MODUL, etiket: "Yüklenen Word (.docx) oku", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid() }),
    aciklama: "Yüklenen Word belgesinin paragraflarını ve tablolarını TC/IBAN süzerek okur.",
    yurut: (c, g) => okuPython(c, g.dosyaId),
  }),
  yuklenen_csv_ozet: arac({
    modul: MODUL, etiket: "Yüklenen CSV özeti", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid(), limit: z.number().int().min(1).max(1000).default(100) }),
    aciklama: "Yüklenen CSV dosyasının kolonlarını, satır sayısını ve ilk satırlarını getirir.",
    yurut: (c, g) => okuPython(c, g.dosyaId, undefined, g.limit),
  }),
  yuklenen_json_sorgula: arac({
    modul: MODUL, etiket: "Yüklenen JSON oku", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid() }),
    aciklama: "Yüklenen JSON dosyasını okuyup TC/IBAN süzülmüş hâlini döner.",
    yurut: (c, g) => okuPython(c, g.dosyaId),
  }),
  yuklenen_xml_ozet: arac({
    modul: MODUL, etiket: "Yüklenen XML özeti", sayfa: null,
    girdi: z.object({ dosyaId: z.uuid() }),
    aciklama: "Yüklenen XML dosyasının kök etiketini ve etiket sayılarını çıkarır.",
    yurut: (c, g) => okuPython(c, g.dosyaId),
  }),
  iki_excel_fark: arac({
    modul: MODUL, etiket: "İki tablo hücre farkı", sayfa: "karsilastirma",
    girdi: z.object({
      tabloA: z.array(z.record(z.string(), z.unknown())).max(5000),
      tabloB: z.array(z.record(z.string(), z.unknown())).max(5000),
      anahtar: z.string().min(1),
    }),
    aciklama: "İki tablo/liste arasında anahtar sütuna göre eklenen, silinen ve değişen hücreleri karşılaştırır.",
    async yurut(c, g) {
      try {
        return await c.isci.cagir("ofis.excel_fark", { tabloA: veriSuz(g.tabloA), tabloB: veriSuz(g.tabloB), anahtar: g.anahtar }, 30_000);
      } catch (e) {
        if (e instanceof PythonHatasi) throw new HttpHatasi(422, "fark-hata", e.message);
        throw e;
      }
    },
  }),
  yuklenen_liste_personel_eslestir: arac({
    modul: MODUL, etiket: "Ad listesini personelle eşleştir", sayfa: "personel",
    girdi: z.object({ firmaId: firma, adlar: z.array(z.string()).min(1).max(200) }),
    aciklama: "Dışarıdan gelen ad-soyad listesini TT Persis personel kartlarıyla eşleştirir (bulunan/bulunamayan).",
    async yurut(c, g) {
      const l = await kanal<Array<{ id: number; ad: string; soyad: string; sicil_no?: string }>>(c, "kayit:liste", "personel", g.firmaId ? { firma_id: g.firmaId } : {}, ["id"]);
      const indeks = l.map((p) => ({ id: p.id, tam: `${p.ad} ${p.soyad}`, anahtar: kucuk(`${p.ad} ${p.soyad}`), sicil: p.sicil_no ?? null }));
      const eslesen = [], bulunamayan = [];
      for (const a of g.adlar) {
        const q = kucuk(a);
        const bul = indeks.find((x) => x.anahtar === q || x.anahtar.includes(q));
        if (bul) eslesen.push({ aranan: a, personelId: bul.id, eslesen: bul.tam, sicil: bul.sicil });
        else bulunamayan.push(a);
      }
      return { eslesenSayisi: eslesen.length, bulunamayanSayisi: bulunamayan.length, eslesen, bulunamayan };
    },
  }),
  yuklenen_liste_lokasyon_eslestir: arac({
    modul: MODUL, etiket: "Mağaza adlarını eşleştir", sayfa: "firmalar",
    girdi: z.object({ adlar: z.array(z.string()).min(1).max(200) }),
    aciklama: "Dışarıdan gelen mağaza/şube adlarını programdaki lokasyon kayıtlarıyla eşleştirir.",
    async yurut(c, g) {
      const l = await kanal<Array<{ id: number; kod: string; ad: string }>>(c, "kayit:liste", "lokasyon", {}, ["id"]);
      const eslesen = [], bulunamayan = [];
      for (const a of g.adlar) {
        const q = kucuk(a);
        const bul = l.find((x) => kucuk(x.ad) === q || kucuk(x.kod) === q || kucuk(x.ad).includes(q));
        if (bul) eslesen.push({ aranan: a, lokasyonId: bul.id, kod: bul.kod, ad: bul.ad });
        else bulunamayan.push(a);
      }
      return { eslesenSayisi: eslesen.length, bulunamayanSayisi: bulunamayan.length, eslesen, bulunamayan };
    },
  }),
  yuklenen_belge_alan_cikar: arac({
    modul: MODUL, etiket: "Belgeden tarih/tutar/sayı çıkar", sayfa: null,
    girdi: z.object({ metin: z.string().min(1).max(50_000) }),
    aciklama: "Verilen serbest metinden tarihleri ve TL tutarlarını (TC/IBAN maskelenmiş) düzenli ifadeyle ayıklar.",
    async yurut(_c, g) {
      const temiz = metinSuz(g.metin);
      const tarihler = [...new Set(temiz.match(/\b(\d{2}[./-]\d{2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\b/g) ?? [])];
      const tutarlar = [...new Set(temiz.match(/\b\d{1,3}(?:\.\d{3})*(?:,\d{2})\s*(?:TL|₺)?\b/gi) ?? [])];
      return { tarihler: tarihler.slice(0, 100), tutarlar: tutarlar.slice(0, 100) };
    },
  }),
  metin_tablo_ayristir: arac({
    modul: MODUL, etiket: "Metinden tablo ayrıştır", sayfa: null,
    girdi: z.object({ metin: z.string().min(1).max(50_000) }),
    aciklama: "Sekme, noktalı virgül veya Markdown '|' ile yapıştırılmış metni JSON satırlarına çevirir.",
    async yurut(_c, g) {
      const satirlar = metinSuz(g.metin).split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^\|?[-:\s|]+\|?$/.test(s));
      const bol = (s: string) => s.includes("|") ? s.replace(/^\||\|$/g, "").split("|").map((x) => x.trim()) : s.includes("\t") ? s.split("\t").map((x) => x.trim()) : s.split(";").map((x) => x.trim());
      const kolonlar = satirlar.length ? bol(satirlar[0]!) : [];
      const veri = satirlar.slice(1, 501).map(bol);
      return { kolonlar, satirSayisi: veri.length, satirlar: veri };
    },
  }),
  anomali_tara: arac({
    modul: MODUL, etiket: "Tek çağrı bordro/puantaj anomali taraması", sayfa: "bordro",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Bir firmanın seçilen ayında hatalı bordro satırlarını, eksik IBAN/uyarıları, yüksek mesaiyi ve eksik gün farklarını tek çağrıda tarar.",
    async yurut(c, g) {
      const [bordro, eksik] = await Promise.all([
        kanal<{ durum: string; uyarilar: string[]; satirlar: Array<{ ad: string; soyad: string; hata?: string; puantaj?: { fm1Saat?: number; fm2Saat?: number } }> }>(c, "bordro:getir", g.firmaId, g.yil, g.ay),
        kanal<{ sayilar?: unknown }>(c, "eksikGun:ay", g.firmaId, g.yil, g.ay).catch(() => null),
      ]);
      const hatali = bordro.satirlar.filter((s) => s.hata).map((s) => ({ ad: `${s.ad} ${s.soyad}`, hata: s.hata }));
      const yuksekMesai = bordro.satirlar.filter((s) => (Number(s.puantaj?.fm1Saat ?? 0) + Number(s.puantaj?.fm2Saat ?? 0)) >= 30).map((s) => ({ ad: `${s.ad} ${s.soyad}`, fmSaat: Number(s.puantaj?.fm1Saat ?? 0) + Number(s.puantaj?.fm2Saat ?? 0) }));
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, bordroDurum: bordro.durum, toplamSatir: bordro.satirlar.length, hataliSatirSayisi: hatali.length, hataliSatirlar: hatali.slice(0, 50), yuksekMesaiSayisi: yuksekMesai.length, yuksekMesai: yuksekMesai.slice(0, 50), bordroUyarilari: bordro.uyarilar.slice(0, 30), eksikGunOzet: eksik?.sayilar ?? null };
    },
  }),
  ay_kapanis_denetim_listesi: arac({
    modul: MODUL, etiket: "Ay kapanış kontrol raporu", sayfa: "bordro",
    girdi: z.object({ yil, ay }),
    aciklama: "Ay sonu bordro kilitleme öncesinde ana özet, eksik IBAN, bordro durumu ve bekleyen uyarıları tüm firmalar için kontrol eder.",
    async yurut(c, g) {
      const ozet = await kanal<{ firmalar: Array<Record<string, unknown>> }>(c, "ozet:ana", g.yil, g.ay);
      const kontrol = await kanal<unknown>(c, "uygulama:veriKontrol").catch(() => null);
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, firmalar: ozet.firmalar, veriKontrol: kontrol };
    },
  }),
};

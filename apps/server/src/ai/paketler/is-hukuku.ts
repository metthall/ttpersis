/**
 * İş Hukuku, Tazminat, İzin & Mesai Denetimi araç paketi (42 araç).
 * Tüm parasal çıkış hesapları `@bordro/motor` fonksiyonlarını kullanır.
 */
import { D, damgaVergisi, gelirVergisi, hizmetSuresi, ihbarGunu, ihbarTazminati, izinUcreti, kidemTavani, kidemTazminati, parametre, r2 } from "@bordro/motor";
import { z } from "zod";
import { arac, ay, firma, id, kanal, tarih, tutar, yil, type Arac } from "../arac-ortak.js";

const MODUL = "İş Hukuku & Mesai";

const yillikIzinHakki = (hizmetYil: number, yas: number): number => {
  const temel = hizmetYil < 1 ? 0 : hizmetYil <= 5 ? 14 : hizmetYil < 15 ? 20 : 26;
  if (hizmetYil >= 1 && (yas <= 18 || yas >= 50) && temel < 20) return 20;
  return temel;
};

export const IS_HUKUKU_ARACLARI: Record<string, Arac> = {
  hukuk_hizmet_suresi_hesapla: arac({
    modul: MODUL, etiket: "Hizmet süresi hesabı", sayfa: "tazminat",
    girdi: z.object({ baslangic: tarih, bitis: tarih }),
    aciklama: "İşe giriş ve çıkış tarihi dahil takvim hizmet süresini (yıl, ay, gün) motor kuralıyla hesaplar.",
    async yurut(_c, g) { return hizmetSuresi(g.baslangic, g.bitis); },
  }),
  hukuk_giydirilmis_brut_hesapla: arac({
    modul: MODUL, etiket: "Giydirilmiş brüt ücret", sayfa: "tazminat",
    girdi: z.object({ aylikBrutMaas: tutar, aylikYemekBrut: tutar.default(0), aylikYolBrut: tutar.default(0), yillikIkramiyeBrut: tutar.default(0), digerDuzenliAylikBrut: tutar.default(0) }),
    aciklama: "Kıdem tazminatına esas aylık giydirilmiş brüt ücreti hesaplar (düzenli/sürekli yan haklar dahil).",
    async yurut(_c, g) {
      const ikramiyeAylik = D(g.yillikIkramiyeBrut).div(12);
      const toplam = r2(D(g.aylikBrutMaas).plus(g.aylikYemekBrut).plus(g.aylikYolBrut).plus(ikramiyeAylik).plus(g.digerDuzenliAylikBrut));
      return { giydirilmisBrut: toplam.toFixed(2), aylikIkramiyePayi: r2(ikramiyeAylik).toFixed(2), acikNot: "AÇIK: Arızi/performans değişken primleri kural olarak giydirilmiş brüte eklenmez." };
    },
  }),
  hukuk_kidem_tazminati_hesapla: arac({
    modul: MODUL, etiket: "Kıdem tazminatı hesabı", sayfa: "tazminat",
    girdi: z.object({ baslangic: tarih, cikisTarihi: tarih, giydirilmisBrut: tutar }),
    aciklama: "Tavan kontrollü brüt ve damga vergili net kıdem tazminatını TS bordro motoruyla hesaplar.",
    async yurut(_c, g) {
      const k = kidemTazminati(g.baslangic, g.cikisTarihi, g.giydirilmisBrut);
      return { sure: k.sure, esasUcret: k.esasUcret.toFixed(2), tavan: k.tavan.toFixed(2), brut: k.brut.toFixed(2), damga: k.damga.toFixed(2), net: k.net.toFixed(2) };
    },
  }),
  hukuk_kidem_tavan_farki: arac({
    modul: MODUL, etiket: "Kıdem tavan farkı", sayfa: "tazminat",
    girdi: z.object({ cikisTarihi: tarih, giydirilmisBrut: tutar }),
    aciklama: "Giydirilmiş brütün geçerli kıdem tazminatı tavanını aşıp aşmadığını ve fark tutarını verir.",
    async yurut(_c, g) {
      const [y, a] = g.cikisTarihi.split("-").map(Number) as [number, number];
      const tavan = kidemTavani(y, a);
      const fark = D(g.giydirilmisBrut).gt(tavan) ? r2(D(g.giydirilmisBrut).minus(tavan)) : D(0);
      return { tavan: tavan.toFixed(2), giydirilmisBrut: g.giydirilmisBrut.toFixed(2), tavanAsimi: fark.toFixed(2) };
    },
  }),
  hukuk_ihbar_suresi_hesapla: arac({
    modul: MODUL, etiket: "İhbar süresi (4857 m.17)", sayfa: "tazminat",
    girdi: z.object({ baslangic: tarih, cikisTarihi: tarih }),
    aciklama: "4857 sayılı Kanun m.17'ye göre ihbar önel süresini (14/28/42/56 gün) verir.",
    async yurut(_c, g) {
      const s = hizmetSuresi(g.baslangic, g.cikisTarihi);
      const gun = ihbarGunu(s);
      return { sure: s, ihbarGunu: gun, hafta: gun / 7 };
    },
  }),
  hukuk_ihbar_tazminati_hesapla: arac({
    modul: MODUL, etiket: "İhbar tazminatı hesabı", sayfa: "tazminat",
    girdi: z.object({ baslangic: tarih, cikisTarihi: tarih, giydirilmisBrut: tutar, devirMatrah: tutar.default(0) }),
    aciklama: "Brüt, gelir vergisi, damga vergisi ve net ihbar tazminatını TS bordro motoruyla hesaplar.",
    async yurut(_c, g) {
      const [y, a] = g.cikisTarihi.split("-").map(Number) as [number, number];
      const sure = hizmetSuresi(g.baslangic, g.cikisTarihi);
      const p = parametre(y, a);
      const s = ihbarTazminati(sure, g.giydirilmisBrut);
      const gv = r2(gelirVergisi(g.devirMatrah, s.tutar, p.gvDilimleri));
      const damga = r2(s.tutar.mul(p.damgaOrani));
      return { gun: s.gun, brut: s.tutar.toFixed(2), gv: gv.toFixed(2), damga: damga.toFixed(2), net: r2(s.tutar.minus(gv).minus(damga)).toFixed(2), acikNot: "AÇIK: Bordro-entegre kesin net için cikis_onizle veya hizli_hesap kullanın." };
    },
  }),
  hukuk_is_arama_izni_hesapla: arac({
    modul: MODUL, etiket: "Yeni iş arama izni", sayfa: "izin",
    girdi: z.object({ ihbarGunu: z.number().int().min(14).max(56), gunlukSaat: z.number().min(2).max(8).default(2) }),
    aciklama: "4857 m.27 gereği ihbar öneli içinde verilecek en az günlük 2 saatlik yeni iş arama iznini hesaplar.",
    async yurut(_c, g) {
      const isGunu = Math.round((g.ihbarGunu / 7) * 6);
      return { ihbarGunu: g.ihbarGunu, tahminiIsGunu: isGunu, toplamSaat: isGunu * g.gunlukSaat, gunEsdegeri: r2(D(isGunu * g.gunlukSaat).div(7.5)).toFixed(2) };
    },
  }),
  hukuk_yillik_izin_ucreti_hesapla: arac({
    modul: MODUL, etiket: "Kullanılmayan izin ücreti", sayfa: "tazminat",
    girdi: z.object({ cikisTarihi: tarih, brutMaas: tutar, kalanGun: z.number().min(0).max(365), devirMatrah: tutar.default(0), auDevirMatrah: tutar.default(0) }),
    aciklama: "İşten çıkışta kullanılmayan yıllık izin ücretini TS motoruyla hesaplar.",
    async yurut(_c, g) {
      const [y, a] = g.cikisTarihi.split("-").map(Number) as [number, number];
      const p = parametre(y, a);
      const brut = izinUcreti(g.brutMaas, g.kalanGun);
      const gv = r2(gelirVergisi(g.devirMatrah, brut, p.gvDilimleri));
      const dv = r2(damgaVergisi(brut, p));
      return { kalanGun: g.kalanGun, brut: brut.toFixed(2), tahminiGv: gv.toFixed(2), tahminiDv: dv.toFixed(2), acikNot: "AÇIK: Yıllık izin ücreti çıkış ayı bordrosu içinde SGK + vergiye tabi hesaplanır; kesin net için hizli_hesap veya cikis_onizle kullanın." };
    },
  }),
  hukuk_ise_iade_simulasyonu: arac({
    modul: MODUL, etiket: "İşe iade tazminat simülasyonu", sayfa: "hukuk",
    girdi: z.object({ aylikBrutUcret: tutar, bosGecenAy: z.number().int().min(1).max(4).default(4), isGuvencesiAy: z.number().int().min(4).max(8).default(4) }),
    aciklama: "4857 m.21 işe iade davası riskinde boşta geçen süre (en çok 4 ay) + işe başlatmama (4–8 ay) maliyet aralığını hesaplar.",
    async yurut(_c, g) {
      const bos = r2(D(g.aylikBrutUcret).mul(g.bosGecenAy));
      const taz = r2(D(g.aylikBrutUcret).mul(g.isGuvencesiAy));
      return { bostaGecenSureBrut: bos.toFixed(2), iseBaslatmamaBrut: taz.toFixed(2), toplamBrutRisk: r2(bos.plus(taz)).toFixed(2), acikNot: "AÇIK: Yasal faiz, yargılama gideri ve vekalet ücreti hariçtir." };
    },
  }),
  hukuk_kotu_niyet_tazminati: arac({
    modul: MODUL, etiket: "Kötü niyet tazminatı", sayfa: "hukuk",
    girdi: z.object({ baslangic: tarih, cikisTarihi: tarih, giydirilmisBrut: tutar }),
    aciklama: "İş güvencesi dışındaki çalışanlarda 4857 m.17 kötü niyet tazminatını (ihbar süresinin 3 katı) hesaplar.",
    async yurut(_c, g) {
      const gun = ihbarGunu(hizmetSuresi(g.baslangic, g.cikisTarihi)) * 3;
      const brut = r2(D(g.giydirilmisBrut).div(30).mul(gun));
      return { gun, brutTutar: brut.toFixed(2), kural: "İhbar süresinin 3 katı (4857 m.17)" };
    },
  }),
  hukuk_ayrimcilik_tazminati: arac({
    modul: MODUL, etiket: "Ayrımcılık tazminatı", sayfa: "hukuk",
    girdi: z.object({ aylikBrutUcret: tutar, aySayisi: z.number().int().min(1).max(4).default(4) }),
    aciklama: "4857 m.5 eşit davranma borcuna aykırılık tazminatı üst sınırını (4 aya kadar ücret) hesaplar.",
    async yurut(_c, g) { return { ustSinirBrut: r2(D(g.aylikBrutUcret).mul(g.aySayisi)).toFixed(2), kural: "4857 m.5 — 4 aya kadar ücret" }; },
  }),
  hukuk_sendikal_tazminat: arac({
    modul: MODUL, etiket: "Sendikal tazminat riski", sayfa: "hukuk",
    girdi: z.object({ aylikBrutUcret: tutar }),
    aciklama: "6356 sayılı Kanun kapsamında sendikal tazminat alt sınırını (1 yıllık brüt ücret) verir.",
    async yurut(_c, g) { return { altSinirBrut: r2(D(g.aylikBrutUcret).mul(12)).toFixed(2), kural: "6356 m.25 — en az 1 yıllık ücret" }; },
  }),
  hukuk_bakiye_sure_ucreti: arac({
    modul: MODUL, etiket: "Belirli süreli bakiye süre ücreti", sayfa: "hukuk",
    girdi: z.object({ aylikBrutUcret: tutar, kalanAy: z.number().positive().max(60) }),
    aciklama: "Belirli süreli sözleşmenin haksız erken feshinde kalan süre brüt ücret tutarını hesaplar.",
    async yurut(_c, g) { return { brutTutar: r2(D(g.aylikBrutUcret).mul(g.kalanAy)).toFixed(2), acikNot: "AÇIK: Yeni işten elde edilen kazanç mahsup edilir (TBK m.438)." }; },
  }),
  hukuk_arabuluculuk_maliyet_kiyas: arac({
    modul: MODUL, etiket: "Arabuluculuk teklif kıyası", sayfa: "hukuk",
    girdi: z.object({ teklifTutari: tutar, davaRiskTutari: tutar, tahminiYargilamaMasrafi: tutar.default(25000) }),
    aciklama: "Arabuluculuk anlaşma teklifi ile olası dava maliyetini karşılaştırır.",
    async yurut(_c, g) {
      const toplamDava = r2(D(g.davaRiskTutari).plus(g.tahminiYargilamaMasrafi));
      return { teklif: g.teklifTutari.toFixed(2), toplamDavaRiski: toplamDava.toFixed(2), tasarruf: r2(toplamDava.minus(g.teklifTutari)).toFixed(2), oranYuzde: toplamDava.gt(0) ? r2(D(g.teklifTutari).div(toplamDava).mul(100)).toFixed(1) : "0" };
    },
  }),
  hukuk_toplu_cikis_esigi: arac({
    modul: MODUL, etiket: "Toplu işçi çıkarma eşiği (4857 m.29)", sayfa: "personel",
    girdi: z.object({ toplamCalisan: z.number().int().min(1), planlananCikis: z.number().int().min(1) }),
    aciklama: "Planlanan işten çıkarmaların 4857 m.29 toplu çıkarma bildirim eşiğine takılıp takılmadığını kontrol eder.",
    async yurut(_c, g) {
      const esik = g.toplamCalisan < 20 ? Infinity : g.toplamCalisan <= 100 ? 10 : g.toplamCalisan <= 300 ? D(g.toplamCalisan).mul("0.1").ceil().toNumber() : 30;
      return { toplamCalisan: g.toplamCalisan, yasalEsik: esik === Infinity ? "20 altı (kapsam dışı)" : esik, planlananCikis: g.planlananCikis, topluCikisMi: g.planlananCikis >= esik, not: "1 ay içinde bildirilir; en az 30 gün önce İŞKUR ve sendikaya yazı verilir." };
    },
  }),
  hukuk_zamanasimi_kontrol: arac({
    modul: MODUL, etiket: "İşçilik alacak zamanaşımı", sayfa: "hukuk",
    girdi: z.object({ cikisTarihi: tarih, bugun: tarih.optional() }),
    aciklama: "Kıdem, ihbar, yıllık izin ve ücret alacaklarında 5 yıllık zamanaşımı bitiş tarihini hesaplar.",
    async yurut(_c, g) {
      const [y, a, gun] = g.cikisTarihi.split("-").map(Number) as [number, number, number];
      const bitis = `${y + 5}-${String(a).padStart(2, "0")}-${String(gun).padStart(2, "0")}`;
      const simdi = g.bugun ?? new Date().toISOString().slice(0, 10);
      return { cikisTarihi: g.cikisTarihi, zamanasimiBitis: bitis, dolduMu: simdi > bitis, kural: "7036 / 4857 Ek m.3 — 5 yıl" };
    },
  }),
  hukuk_deneme_suresi_takip: arac({
    modul: MODUL, etiket: "Deneme süresi bitenler", sayfa: "personel",
    girdi: z.object({ firmaId: firma, gunIcerisinde: z.number().int().min(1).max(120).default(30), tisVarMi: z.boolean().default(false) }),
    aciklama: "Deneme süresi (2 ay; TİS ile 4 ay) yaklaşan veya dolmak üzere olan çalışanları listeler.",
    async yurut(c, g) {
      const sureGun = g.tisVarMi ? 120 : 60;
      const bugun = Date.now();
      const l = await kanal<Array<{ id: number; ad: string; soyad: string; ise_giris?: string | null; isten_cikis?: string | null }>>(c, "kayit:liste", "personel", g.firmaId ? { firma_id: g.firmaId } : {}, ["ise_giris"]);
      const yaklasan = l.filter((p) => !p.isten_cikis && p.ise_giris).map((p) => {
        const bit = new Date(`${p.ise_giris}T12:00:00Z`).getTime() + sureGun * 86_400_000;
        const kalan = Math.ceil((bit - bugun) / 86_400_000);
        return { personelId: p.id, ad: `${p.ad} ${p.soyad}`, iseGiris: p.ise_giris, bitis: new Date(bit).toISOString().slice(0, 10), kalanGun: kalan };
      }).filter((x) => x.kalanGun >= -7 && x.kalanGun <= g.gunIcerisinde);
      return { adet: yaklasan.length, liste: yaklasan };
    },
  }),
  hukuk_belirli_sureli_takip: arac({
    modul: MODUL, etiket: "Belirli süreli sözleşme kontrolü", sayfa: "belge",
    girdi: z.object({ yenilemeSayisi: z.number().int().min(0).max(10) }),
    aciklama: "4857 m.11 kapsamında esaslı neden olmadan yenilenen belirli süreli sözleşmenin belirsiz süreliye dönme riskini bildirir.",
    async yurut(_c, g) {
      return { yenilemeSayisi: g.yenilemeSayisi, risk: g.yenilemeSayisi >= 1 ? "Belirsiz süreliye dönüşme riski yüksek" : "Tek dönem (düşük risk)", kural: "4857 m.11" };
    },
  }),
  hukuk_ibraname_kontrol: arac({
    modul: MODUL, etiket: "İbraname geçerlilik kontrolü (TBK m.420)", sayfa: "hukuk",
    girdi: z.object({ cikisTarihi: tarih, ibranameTarihi: tarih, bankaIleOdendi: z.boolean(), kalemlerAcikYazili: z.boolean() }),
    aciklama: "TBK m.420'deki 1 ay bekleme, yazılılık, kalemlerin tek tek belirtilmesi ve banka ödeme şartlarını kontrol eder.",
    async yurut(_c, g) {
      const gunFark = Math.round((new Date(`${g.ibranameTarihi}T12:00:00Z`).getTime() - new Date(`${g.cikisTarihi}T12:00:00Z`).getTime()) / 86_400_000);
      const eksik = [gunFark < 30 && "Çıkıştan en az 1 ay sonra imzalanmalı", !g.bankaIleOdendi && "Ödeme banka aracılığıyla yapılmalı", !g.kalemlerAcikYazili && "Alacak tür ve miktarı açıkça yazılmalı"].filter(Boolean);
      return { gecerliGorunuyor: eksik.length === 0, gunFarki: gunFark, eksikSartlar: eksik };
    },
  }),
  hukuk_fesih_risk_ozeti: arac({
    modul: MODUL, etiket: "Hukuk & fesih risk özeti", sayfa: "hukuk",
    girdi: z.object({ firmaId: firma }),
    aciklama: "Hukuk ekranındaki aktif dava, arabuluculuk ve icra kayıtlarını özetler.",
    yurut: (c, g) => kanal(c, "hukuk:ozet", g.firmaId),
  }),
  izin_yas_kidem_hakedis: arac({
    modul: MODUL, etiket: "Yıllık izin gün hakedişi", sayfa: "izin",
    girdi: z.object({ hizmetYili: z.number().min(0).max(50), yas: z.number().int().min(15).max(80) }),
    aciklama: "4857 m.53'e göre kıdem ve yaş (18 ve altı / 50 ve üstü min 20 gün) yıllık izin hakkını verir.",
    async yurut(_c, g) { return { hizmetYili: g.hizmetYili, yas: g.yas, yillikIzinGunu: yillikIzinHakki(g.hizmetYili, g.yas) }; },
  }),
  izin_mazeret_sureleri: arac({
    modul: MODUL, etiket: "Mazeret izni süreleri (4857 Ek m.2)", sayfa: "izin",
    girdi: z.object({ tur: z.enum(["evlenme", "babalik", "olum", "evlat_edinme", "engelli_cocuk_tedavi", "tumu"]).default("tumu") }),
    aciklama: "Yasal ücretli mazeret izin sürelerini döner (7578 s. K., 01.05.2026 güncel).",
    async yurut(_c, g) {
      const m = { evlenme: 3, babalik: 10, olum: 3, evlat_edinme: 3, engelli_cocuk_tedavi: 10 };
      const acikNot = "7578 s. K. (01.05.2026, RG 33240) ile babalık izni 10 gün olmuştur; 01.05.2026 öncesi için 5 gün uygulanır.";
      return g.tur === "tumu" ? { ...m, acikNot } : { tur: g.tur, gun: m[g.tur], acikNot: g.tur === "babalik" ? acikNot : undefined };
    },
  }),
  izin_analik_dogum_takvimi: arac({
    modul: MODUL, etiket: "Analık/doğum izni takvimi", sayfa: "izin",
    girdi: z.object({ tahminiDogumTarihi: tarih, cogulGebelik: z.boolean().default(false) }),
    aciklama: "4857 m.74'e göre analık izni tarihlerini hesaplar (01.05.2026 ve sonrası: 7578 s. K. ile 8+16=24 hafta, çoğulda 26 hafta).",
    async yurut(_c, g) {
      const d = new Date(`${g.tahminiDogumTarihi}T12:00:00Z`);
      const yeniKural = g.tahminiDogumTarihi >= "2026-05-01";
      const oncesiHafta = g.cogulGebelik ? 10 : 8;
      const sonrasiHafta = yeniKural ? 16 : 8;
      const bas = new Date(d.getTime() - oncesiHafta * 7 * 86_400_000);
      const bit = new Date(d.getTime() + sonrasiHafta * 7 * 86_400_000);
      return {
        izinBaslangic: bas.toISOString().slice(0, 10),
        tahminiDogum: g.tahminiDogumTarihi,
        izinBitis: bit.toISOString().slice(0, 10),
        dogumOncesiHafta: oncesiHafta,
        dogumSonrasiHafta: sonrasiHafta,
        toplamHafta: oncesiHafta + sonrasiHafta,
        acikNot: yeniKural
          ? "7578 s. K. (01.05.2026, RG 33240) uyarınca doğum sonrası 16 hafta (toplam 24 / çoğul 26 hafta) uygulanmıştır."
          : "01.05.2026 öncesi için eski 8+8=16 (çoğul 18) hafta kuralı uygulanmıştır.",
      };
    },
  }),
  izin_sut_izni_hesapla: arac({
    modul: MODUL, etiket: "Süt izni hesabı", sayfa: "izin",
    girdi: z.object({ gunlukSaat: z.number().min(1).max(3).default(1.5), kalanIsGunu: z.number().int().min(1).max(310) }),
    aciklama: "1 yaş altı çocuk için günlük 1,5 saat süt izninin toplam saat ve gün karşılığını hesaplar.",
    async yurut(_c, g) { return { toplamSaat: r2(D(g.gunlukSaat).mul(g.kalanIsGunu)).toFixed(2), isGunuEsdegeri: r2(D(g.gunlukSaat).mul(g.kalanIsGunu).div(7.5)).toFixed(2) }; },
  }),
  izin_yarim_calisma_hesapla: arac({
    modul: MODUL, etiket: "Doğum sonrası yarım çalışma süresi", sayfa: "izin",
    girdi: z.object({ dogumSirasi: z.enum(["1", "2", "3+"]), cogulDogum: z.boolean().default(false), engelliBebek: z.boolean().default(false) }),
    aciklama: "4857 m.74 kapsamındaki ücretsiz yarım çalışma süresini (60/120/180/360 gün) verir.",
    async yurut(_c, g) {
      let gun = g.dogumSirasi === "1" ? 60 : g.dogumSirasi === "2" ? 120 : 180;
      if (g.cogulDogum) gun += 30;
      if (g.engelliBebek) gun = 360;
      return { yarimCalismaGunu: gun, kural: "4857 m.74" };
    },
  }),
  izin_birikmis_izin_yuku: arac({
    modul: MODUL, etiket: "Birikmiş yıllık izin yükü", sayfa: "rapor",
    girdi: z.object({ firmaId: firma, yil, ay }),
    aciklama: "Rapor Merkezi karşılık raporundan kıdem, ihbar ve birikmiş yıllık izin yükünü getirir.",
    yurut: (c, g) => kanal(c, "rapor:getir", g.firmaId, { tur: "karsilik", bas: `${g.yil}-${String(g.ay).padStart(2, "0")}`, son: `${g.yil}-${String(g.ay).padStart(2, "0")}` }),
  }),
  izin_ucretsiz_kidem_etkisi: arac({
    modul: MODUL, etiket: "Ücretsiz izin kıdem etkisi", sayfa: "tazminat",
    girdi: z.object({ toplamTakvimGunu: z.number().int().min(1), ucretsizIzinGunu: z.number().int().min(0) }),
    aciklama: "Yargıtay yerleşik uygulaması uyarınca ücretsiz izin günlerinin kıdem süresinden düşülmüş net hizmet süresini hesaplar.",
    async yurut(_c, g) {
      const net = Math.max(0, g.toplamTakvimGunu - g.ucretsizIzinGunu);
      return { netGun: net, netYil: r2(D(net).div(365)).toFixed(3), acikNot: "AÇIK: Yasal doğum/analık izinlerinin makul süreyi aşmayan kısmı kıdemden düşülmez." };
    },
  }),
  izin_parcalama_kurali_kontrol: arac({
    modul: MODUL, etiket: "Yıllık izin bölme kuralı", sayfa: "izin",
    girdi: z.object({ parcalar: z.array(z.number().int().min(1)).min(1) }),
    aciklama: "4857 m.56 gereği yıllık iznin bir bölümünün en az 10 gün olup olmadığını denetler.",
    async yurut(_c, g) {
      const enUzun = Math.max(...g.parcalar);
      return { parcalar: g.parcalar, enUzunParca: enUzun, uygun: enUzun >= 10, aciklama: enUzun >= 10 ? "Uygun (en az 10 günlük blok var)." : "En az bir bölüm 10 günden az olamaz." };
    },
  }),
  mesai_270_saat_radari: arac({
    modul: MODUL, etiket: "270 saat fazla mesai radarı", sayfa: "rapor",
    girdi: z.object({ firmaId: firma, yil, esikSaat: z.number().min(50).max(270).default(200) }),
    aciklama: "Yıl içinde 270 saat yasal fazla mesai sınırına yaklaşan veya aşan çalışanları raporlar.",
    async yurut(c, g) {
      const r = await kanal<{ satirlar: Array<Record<string, unknown>> }>(c, "rapor:getir", g.firmaId, { tur: "mesaiDevamsizlik", bas: `${g.yil}-01`, son: `${g.yil}-12` });
      return { yil: g.yil, esikSaat: g.esikSaat, satirSayisi: r.satirlar?.length ?? 0, veri: r };
    },
  }),
  mesai_yuzde50_hesapla: arac({
    modul: MODUL, etiket: "%50 fazla mesai ücreti", sayfa: "mesai",
    girdi: z.object({ aylikUcret: tutar, saat: z.number().min(0).max(300) }),
    aciklama: "Aylık ücret / 225 × 1,5 × saat formülüyle fazla çalışma ücretini hesaplar.",
    async yurut(_c, g) {
      const saatUcret = D(g.aylikUcret).div(225);
      return { saatUcreti: r2(saatUcret).toFixed(2), zamliSaatUcreti: r2(saatUcret.mul("1.5")).toFixed(2), toplamTutar: r2(saatUcret.mul("1.5").mul(g.saat)).toFixed(2) };
    },
  }),
  mesai_yuzde25_fazla_sure: arac({
    modul: MODUL, etiket: "%25 fazla sürelerle çalışma", sayfa: "mesai",
    girdi: z.object({ aylikUcret: tutar, saat: z.number().min(0).max(300) }),
    aciklama: "Haftalık sözleşme süresi 45 saatin altında olanlarda 45 saate kadar %25 zamlı ücreti hesaplar.",
    async yurut(_c, g) {
      const saatUcret = D(g.aylikUcret).div(225);
      return { zamliSaatUcreti: r2(saatUcret.mul("1.25")).toFixed(2), toplamTutar: r2(saatUcret.mul("1.25").mul(g.saat)).toFixed(2) };
    },
  }),
  mesai_ubgt_resmi_tatil_hesapla: arac({
    modul: MODUL, etiket: "UBGT resmî tatil ücreti", sayfa: "mesai",
    girdi: z.object({ aylikUcret: tutar, calisilanTatilGunu: z.number().min(0).max(15) }),
    aciklama: "4857 m.47 uyarınca resmî tatilde çalışılan her gün için 1 günlük ek ücreti hesaplar.",
    async yurut(_c, g) {
      const gunluk = D(g.aylikUcret).div(30);
      return { gunlukUcret: r2(gunluk).toFixed(2), ekTutar: r2(gunluk.mul(g.calisilanTatilGunu)).toFixed(2), acikNot: "AÇIK: Program mesai modülü saatle orantılı hesaplar; tam gün farkı kontrol edilmelidir." };
    },
  }),
  mesai_hafta_tatili_hesapla: arac({
    modul: MODUL, etiket: "Hafta tatili çalışma ücreti", sayfa: "mesai",
    girdi: z.object({ aylikUcret: tutar, calisilanSaat: z.number().min(0).max(60) }),
    aciklama: "Hafta tatilinde çalışıldığında 1,5 kat zamlı tutar tahminini hesaplar.",
    async yurut(_c, g) {
      const saatUcret = D(g.aylikUcret).div(225);
      return { toplamEkTutar: r2(saatUcret.mul("1.5").mul(g.calisilanSaat)).toFixed(2), acikNot: "AÇIK: Yargıtay hafta tatili çalışması için 1,5 günlük ücret (toplam 2,5) esası uygular." };
    },
  }),
  mesai_gece_calismasi_denetim: arac({
    modul: MODUL, etiket: "Gece çalışması 7,5 saat denetimi", sayfa: "puantaj",
    girdi: z.object({ geceSaati: z.number().min(0).max(15), turizmOzelGuvenlikSaglik: z.boolean().default(false) }),
    aciklama: "4857 m.69 uyarınca gece çalışması (20:00–06:00) 7,5 saat sınırını denetler.",
    async yurut(_c, g) {
      const asim = g.geceSaati > 7.5;
      return { geceSaati: g.geceSaati, sinirAsildiMi: asim, asanSaat: asim ? r2(D(g.geceSaati).minus("7.5")).toFixed(2) : "0", istisna: g.turizmOzelGuvenlikSaglik ? "Yazılı onayla aşılabilir" : "Genel sınır 7,5 saat" };
    },
  }),
  mesai_gunluk_11saat_denetim: arac({
    modul: MODUL, etiket: "Günlük 11 saat çalışma sınırı", sayfa: "puantaj",
    girdi: z.object({ gunlukNetSaat: z.number().min(0).max(24) }),
    aciklama: "Günlük fiili çalışmanın yasal 11 saat sınırını aşıp aşmadığını kontrol eder.",
    async yurut(_c, g) { return { gunlukNetSaat: g.gunlukNetSaat, uygun: g.gunlukNetSaat <= 11, asanSaat: g.gunlukNetSaat > 11 ? r2(D(g.gunlukNetSaat).minus(11)).toFixed(2) : "0" }; },
  }),
  mesai_ara_dinlenme_kontrol: arac({
    modul: MODUL, etiket: "Zorunlu ara dinlenme (4857 m.68)", sayfa: "puantaj",
    girdi: z.object({ gunlukCalismaSaati: z.number().min(0).max(24), verilenMolaDakika: z.number().int().min(0).max(240) }),
    aciklama: "Günlük çalışma süresine göre zorunlu minimum ara dinlenmeyi (15/30/60 dk) denetler.",
    async yurut(_c, g) {
      const gerek = g.gunlukCalismaSaati <= 4 ? 15 : g.gunlukCalismaSaati <= 7.5 ? 30 : 60;
      return { gerekenDakika: gerek, verilenDakika: g.verilenMolaDakika, uygun: g.verilenMolaDakika >= gerek };
    },
  }),
  mesai_denklestirme_hesapla: arac({
    modul: MODUL, etiket: "2 aylık denkleştirme hesabı", sayfa: "mesai",
    girdi: z.object({ haftalikSaatler: z.array(z.number().min(0).max(66)).min(2).max(16) }),
    aciklama: "4857 m.63 kapsamında haftalık çalışma saatlerinin 45 saat ortalamasını aşıp aşmadığını hesaplar.",
    async yurut(_c, g) {
      const ort = g.haftalikSaatler.reduce((a, b) => a + b, 0) / g.haftalikSaatler.length;
      const asanHafta = g.haftalikSaatler.filter((s) => s > 66).length;
      return { haftaSayisi: g.haftalikSaatler.length, ortalamaSaat: r2(ort).toFixed(2), fazlaMesaiDogduMu: ort > 45, asanHafta, acikNot: "AÇIK: Denkleştirme 2 ay (TİS ile 4 ay) ve yazılı onay gerektirir." };
    },
  }),
  mesai_serbest_zaman_donusum: arac({
    modul: MODUL, etiket: "Serbest zaman karşılığı", sayfa: "izin",
    girdi: z.object({ fazlaCalismaSaati: z.number().min(0), fazlaSureSaati: z.number().min(0).default(0) }),
    aciklama: "4857 m.41'e göre ücret yerine serbest zaman seçilirse hak edilen saat karşılığını (1:1,5 / 1:1,25) hesaplar.",
    async yurut(_c, g) {
      const toplam = r2(D(g.fazlaCalismaSaati).mul("1.5").plus(D(g.fazlaSureSaati).mul("1.25")));
      return { toplamSerbestSaat: toplam.toFixed(2), isGunuEsdegeri: r2(toplam.div(7.5)).toFixed(2), kullanimSuresi: "6 ay içinde (işçi talebiyle)" };
    },
  }),
  mesai_saat_ucreti_hesapla: arac({
    modul: MODUL, etiket: "Saatlik ücret hesaplayıcı", sayfa: "mesai",
    girdi: z.object({ aylikUcret: tutar, aylikSaat: z.number().positive().default(225) }),
    aciklama: "Aylık ücretten günlük ve saatlik ücret karşılığını çıkarır.",
    async yurut(_c, g) {
      const p = parametre(new Date().getFullYear(), 1);
      return { aylikUcret: g.aylikUcret.toFixed(2), gunlukUcret: r2(D(g.aylikUcret).div(30)).toFixed(2), saatlikUcret: r2(D(g.aylikUcret).div(g.aylikSaat)).toFixed(2), motorFmGunlukSaat: p.fmGunlukSaat.toFixed(2) };
    },
  }),
  mesai_puantaj_sgk_uclu_denetim: arac({
    modul: MODUL, etiket: "Puantaj-İzin-SGK 3'lü denetim", sayfa: "eksikGun",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Eksik gün mutabakatı ile SGK raporlarını aynı çağrıda okuyarak uyuşmayan kayıtları getirir.",
    async yurut(c, g) {
      const [eksik, rapor] = await Promise.all([kanal<unknown>(c, "eksikGun:ay", g.firmaId, g.yil, g.ay), kanal<unknown>(c, "sgkrapor:liste", g.firmaId, g.yil, g.ay)]);
      return { eksikGunMutabakat: eksik, sgkRaporlari: rapor };
    },
  }),
  mesai_kisi_bazli_sapma: arac({
    modul: MODUL, etiket: "Mesai ay verisi özeti", sayfa: "mesai",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Mesai Hesabı ekranındaki kişi bazlı saat ve öneri özetini getirir.",
    yurut: (c, g) => kanal(c, "mesai:ay", g.firmaId, g.yil, g.ay),
  }),
  mesai_vardiya_dinlenme_kontrol: arac({
    modul: MODUL, etiket: "İki vardiya arası 11 saat dinlenme", sayfa: "puantaj",
    girdi: z.object({ cikisSaati: z.string().regex(/^\d{2}:\d{2}$/), ertesiGirisSaati: z.string().regex(/^\d{2}:\d{2}$/) }),
    aciklama: "Gece çıkış saati ile ertesi gün giriş saati arasında en az 11 saat ara dinlenme olup olmadığını denetler.",
    async yurut(_c, g) {
      const [cs, cd] = g.cikisSaati.split(":").map(Number) as [number, number];
      const [gs, gd] = g.ertesiGirisSaati.split(":").map(Number) as [number, number];
      let farkDk = (gs * 60 + gd) - (cs * 60 + cd);
      if (farkDk <= 0) farkDk += 24 * 60;
      const saat = Math.round((farkDk / 60) * 100) / 100;
      return { araDinlenmeSaat: saat, uygun: saat >= 11 };
    },
  }),
};

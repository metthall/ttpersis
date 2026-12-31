/**
 * Vergi, İstisna, BES & İcra araç paketi (36 araç).
 * Tüm hesaplar `@bordro/motor` fonksiyonları ve `Decimal` ile yapılır.
 */
import { asgariGvIstisnasi, asgariIstisnaPotansiyeli, besKesintisi, D, Decimal, damgaVergisi, gelirVergisi, hesapla, icraKesintileri, istisnaLimiti, kidemTavani, parametre, r2 } from "@bordro/motor";
import { z } from "zod";
import { arac, ay, firma, id, kanal, tutar, yil, type Arac } from "../arac-ortak.js";

const MODUL = "Vergi, BES & İcra";

export const VERGI_ARACLARI: Record<string, Arac> = {
  vergi_kumulatif_dilim_hesapla: arac({
    modul: MODUL, etiket: "Kümülatif GV dilimi bul", sayfa: "parametreler",
    girdi: z.object({ yil, ay, kumulatifMatrah: tutar }),
    aciklama: "Verilen kümülatif gelir vergisi matrahının hangi vergi diliminde olduğunu ve sonraki dilime kalan tutarı hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      let prev = D(0);
      for (const [ust, oran] of p.gvDilimleri) {
        if (D(g.kumulatifMatrah).lt(ust)) {
          return { kumulatifMatrah: g.kumulatifMatrah.toFixed(2), oran: `${oran.mul(100).toFixed(0)}%`, dilimAlt: prev.toFixed(2), dilimUst: ust.gt(9e8) ? "Sınırsız" : ust.toFixed(2), sonrakiDilimeKalan: ust.gt(9e8) ? null : r2(ust.minus(g.kumulatifMatrah)).toFixed(2) };
        }
        prev = ust;
      }
      return { oran: "40%" };
    },
  }),
  vergi_dilim_gecis_ayi_tahmin: arac({
    modul: MODUL, etiket: "GV dilim geçiş ayı tahmini", sayfa: "bordro",
    girdi: z.object({ yil, aylikNetUcret: tutar, baslangicAy: ay.default(1) }),
    aciklama: "Yıl boyunca TS bordro motoruyla yürüyerek çalışanın %20, %27 ve %35 vergi dilimlerine hangi aylarda geçeceğini bulur.",
    async yurut(_c, g) {
      let devir = D(0), auDevir = D(0);
      const gecisler: Array<{ ay: number; kumulatif: string; oran: string }> = [];
      let sonOran = "";
      for (let m = g.baslangicAy; m <= 12; m++) {
        const s = hesapla({ yil: g.yil, ay: m, ucret: g.aylikNetUcret, devirMatrah: devir, auDevirMatrah: auDevir });
        const p = parametre(g.yil, m);
        devir = devir.plus(s.gvMatrahi);
        auDevir = auDevir.plus(p.asgariGvMatrahi);
        const oran = p.gvDilimleri.find(([ust]) => devir.lt(ust))?.[1].mul(100).toFixed(0) ?? "40";
        if (oran !== sonOran) { gecisler.push({ ay: m, kumulatif: r2(devir).toFixed(2), oran: `%${oran}` }); sonOran = oran; }
      }
      return { yil: g.yil, aylikNetUcret: g.aylikNetUcret.toFixed(2), gecisler };
    },
  }),
  vergi_yillik_net_brut_projeksiyon: arac({
    modul: MODUL, etiket: "12 aylık net→brüt projeksiyon", sayfa: "bordro",
    girdi: z.object({ yil, aylikNetUcret: tutar, isverenIstisnaOrani: z.enum(["0", "0.02", "0.05"]).default("0.02") }),
    aciklama: "Sabit net ücretin 12 ay boyunca brüt, vergi, SGK ve toplam işveren maliyeti akışını motorla üretir.",
    async yurut(_c, g) {
      let devir = D(0), auDevir = D(0), topBrut = D(0), topMaliyet = D(0), topGv = D(0);
      const aylar = [];
      for (let m = 1; m <= 12; m++) {
        const s = hesapla({ yil: g.yil, ay: m, ucret: g.aylikNetUcret, devirMatrah: devir, auDevirMatrah: auDevir, isverenIstisnaOrani: g.isverenIstisnaOrani });
        const p = parametre(g.yil, m);
        devir = devir.plus(s.gvMatrahi);
        auDevir = auDevir.plus(p.asgariGvMatrahi);
        topBrut = topBrut.plus(s.brutToplam);
        topMaliyet = topMaliyet.plus(s.toplamMaliyet);
        topGv = topGv.plus(s.odenecekGv);
        aylar.push({ ay: m, brut: s.brutToplam.toFixed(2), gv: s.odenecekGv.toFixed(2), damga: s.damga.toFixed(2), net: s.netOdenecek.toFixed(2), maliyet: s.toplamMaliyet.toFixed(2) });
      }
      return { yillikBrut: r2(topBrut).toFixed(2), yillikGv: r2(topGv).toFixed(2), yillikMaliyet: r2(topMaliyet).toFixed(2), aylar };
    },
  }),
  vergi_yillik_brut_net_projeksiyon: arac({
    modul: MODUL, etiket: "12 aylık brüt→net projeksiyon", sayfa: "bordro",
    girdi: z.object({ yil, aylikBrutUcret: tutar, isverenIstisnaOrani: z.enum(["0", "0.02", "0.05"]).default("0.02") }),
    aciklama: "Sabit brüt ücretin 12 ay boyunca ele geçen net ve toplam maliyet akışını TS motoruyla üretir.",
    async yurut(_c, g) {
      let devir = D(0), auDevir = D(0), topNet = D(0), topMaliyet = D(0);
      const aylar = [];
      for (let m = 1; m <= 12; m++) {
        const s = hesapla({ yil: g.yil, ay: m, ucret: g.aylikBrutUcret, aylikBrut: g.aylikBrutUcret, devirMatrah: devir, auDevirMatrah: auDevir, isverenIstisnaOrani: g.isverenIstisnaOrani });
        const p = parametre(g.yil, m);
        devir = devir.plus(s.gvMatrahi);
        auDevir = auDevir.plus(p.asgariGvMatrahi);
        topNet = topNet.plus(s.netOdenecek);
        topMaliyet = topMaliyet.plus(s.toplamMaliyet);
        aylar.push({ ay: m, net: s.netOdenecek.toFixed(2), gv: s.odenecekGv.toFixed(2), maliyet: s.toplamMaliyet.toFixed(2) });
      }
      return { yillikNet: r2(topNet).toFixed(2), yillikMaliyet: r2(topMaliyet).toFixed(2), aylar };
    },
  }),
  vergi_asgari_istisna_kontrol: arac({
    modul: MODUL, etiket: "Asgari ücret GV/DV istisnası", sayfa: "bordro",
    girdi: z.object({ yil, ay, auDevirMatrah: tutar.default(0), hesaplananGv: tutar, brutToplam: tutar }),
    aciklama: "Motor kurallarıyla uygulanacak asgari ücret GV istisnası ve damga vergisi tutarını doğrular.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const gvIst = r2(asgariGvIstisnasi(g.auDevirMatrah, g.hesaplananGv, p));
      const dv = r2(damgaVergisi(g.brutToplam, p));
      return { gvIstisnasi: gvIst.toFixed(2), odenecekGv: r2(D(g.hesaplananGv).minus(gvIst)).toFixed(2), odenecekDv: dv.toFixed(2) };
    },
  }),
  vergi_asgari_istisna_potansiyeli: arac({
    modul: MODUL, etiket: "Asgari GV istisna tavanı", sayfa: "parametreler",
    girdi: z.object({ yil, ay, auDevirMatrah: tutar.default(0) }),
    aciklama: "Verilen asgari ücret kümülatif matrahına göre ilgili aydaki maksimum GV istisna tutarını verir.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, potansiyelIstisna: r2(asgariIstisnaPotansiyeli(g.auDevirMatrah, p)).toFixed(2), asgariGvMatrahi: p.asgariGvMatrahi.toFixed(2) };
    },
  }),
  vergi_is_degisikligi_matrah_devri: arac({
    modul: MODUL, etiket: "İş değişikliği GV devir analizi", sayfa: "bordro",
    girdi: z.object({ yil, ay, aylikNetUcret: tutar, oncekiIsyeriMatrah: tutar }),
    aciklama: "Yıl içinde iş değiştiren çalışanda önceki işyeri kümülatif GV matrahının taşınıp taşınmamasının net/maliyet farkını hesaplar.",
    async yurut(_c, g) {
      const sifirdan = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, devirMatrah: 0 });
      const devirli = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, devirMatrah: g.oncekiIsyeriMatrah });
      return { sifirdanMaliyet: sifirdan.toplamMaliyet.toFixed(2), devirliMaliyet: devirli.toplamMaliyet.toFixed(2), fark: r2(devirli.toplamMaliyet.minus(sifirdan.toplamMaliyet)).toFixed(2), acikNot: "AÇIK: GVK 311 s. Tebliğ kapsamında yeni işverende kümülatif matrah kural olarak sıfırdan başlar." };
    },
  }),
  vergi_marjinal_yuk_hesapla: arac({
    modul: MODUL, etiket: "1.000 TL net artış maliyeti", sayfa: "ucretlendirme",
    girdi: z.object({ yil, ay, mevcutNet: tutar, ekNet: tutar.default(1000), devirMatrah: tutar.default(0), auDevirMatrah: tutar.default(0) }),
    aciklama: "Mevcut net ücrete eklenecek tutarın işverene gerçek ek maliyetini ve çarpanını TS motoruyla bulur.",
    async yurut(_c, g) {
      const a = hesapla({ yil: g.yil, ay: g.ay, ucret: g.mevcutNet, devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah });
      const b = hesapla({ yil: g.yil, ay: g.ay, ucret: g.mevcutNet + g.ekNet, devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah });
      const ekMaliyet = r2(b.toplamMaliyet.minus(a.toplamMaliyet));
      return { ekNet: g.ekNet.toFixed(2), ekIsverenMaliyeti: ekMaliyet.toFixed(2), maliyetCarpani: g.ekNet > 0 ? r2(ekMaliyet.div(g.ekNet)).toFixed(4) : "0" };
    },
  }),
  vergi_damga_hesapla: arac({
    modul: MODUL, etiket: "Damga vergisi hesabı", sayfa: "parametreler",
    girdi: z.object({ yil, ay, brutToplam: tutar }),
    aciklama: "Asgari ücreti aşan brüt tutar üzerinden ödenecek damga vergisini hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      return { brutToplam: g.brutToplam.toFixed(2), asgariBrut: p.asgariBrut.toFixed(2), damgaOrani: p.damgaOrani.toFixed(5), damgaVergisi: r2(damgaVergisi(g.brutToplam, p)).toFixed(2) };
    },
  }),
  vergi_engelli_indirimi_hesapla: arac({
    modul: MODUL, etiket: "Engelli vergi indirimi", sayfa: "parametreler",
    girdi: z.object({ yil, ay, derece: z.union([z.literal(1), z.literal(2), z.literal(3)]), aylikNetUcret: tutar, devirMatrah: tutar.default(0), auDevirMatrah: tutar.default(0) }),
    aciklama: "1., 2. veya 3. derece engelli vergi indirimi tutarını ve net ücrete etkisini motorla hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const indir = p.engelliIndirim[g.derece];
      const normal = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah });
      const eng = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah, engelliDerece: g.derece, grup: "ENGELLİ" });
      return { derece: g.derece, aylikMatrahIndirimi: indir.toFixed(2), normalNet: normal.netOdenecek.toFixed(2), engelliNet: eng.netOdenecek.toFixed(2), netArtis: r2(eng.netOdenecek.minus(normal.netOdenecek)).toFixed(2) };
    },
  }),
  vergi_yemek_istisna_kontrol: arac({
    modul: MODUL, etiket: "Yemek GV/DV istisna kontrolü", sayfa: "yhMultinet",
    girdi: z.object({ yil, ay, gunlukTutar: tutar, gunSayisi: z.number().int().min(1).max(31).default(22) }),
    aciklama: "Yemek kartı/yardımının günlük GV ve DV istisna tutarını ve aşan kısmı verir.",
    async yurut(_c, g) {
      const lim = istisnaLimiti("YEMEK", g.yil, g.ay, { isGunu: g.gunSayisi });
      const top = r2(D(g.gunlukTutar).mul(g.gunSayisi));
      const ist = r2(lim.gv ?? 0);
      const gunlukLimit = g.gunSayisi > 0 ? r2(ist.div(g.gunSayisi)) : D(0);
      return { gunlukGvLimiti: gunlukLimit.toFixed(2), aylikToplam: top.toFixed(2), gvIstisna: ist.toFixed(2), gvTabiKisim: r2(top.gt(ist) ? top.minus(ist) : 0).toFixed(2) };
    },
  }),
  vergi_yol_istisna_kontrol: arac({
    modul: MODUL, etiket: "Yol GV/DV istisna kontrolü", sayfa: "yhYolYakit",
    girdi: z.object({ yil, ay, gunlukTutar: tutar, gunSayisi: z.number().int().min(1).max(31).default(22) }),
    aciklama: "Toplu taşıma / yol yardımının günlük GV istisna sınırını ve aşan kısmı verir.",
    async yurut(_c, g) {
      const lim = istisnaLimiti("YOL", g.yil, g.ay, { isGunu: g.gunSayisi });
      const top = r2(D(g.gunlukTutar).mul(g.gunSayisi));
      const ist = r2(lim.gv ?? 0);
      const gunlukLimit = g.gunSayisi > 0 ? r2(ist.div(g.gunSayisi)) : D(0);
      return { gunlukGvLimiti: gunlukLimit.toFixed(2), aylikToplam: top.toFixed(2), gvIstisna: ist.toFixed(2), gvTabiKisim: r2(top.gt(ist) ? top.minus(ist) : 0).toFixed(2) };
    },
  }),
  vergi_yakit_arac_istisna: arac({
    modul: MODUL, etiket: "Yakıt/araç vergi değerlendirmesi", sayfa: "yhAracGsm",
    girdi: z.object({ aylikTutar: tutar, isIcinMi: z.boolean().default(true) }),
    aciklama: "İş amaçlı ve özel amaçlı yakıt/araç tahsisinin bordro vergi durumu özetini verir.",
    async yurut(_c, g) {
      return { aylikTutar: g.aylikTutar.toFixed(2), degerlendirme: g.isIcinMi ? "İş amaçlı gider yazımı (belgeli)" : "Menfaat/ücret olarak bordrolaştırılması önerilir.", acikNot: "AÇIK: Özel kullanım oranı mali müşavirle teyit edilmelidir." };
    },
  }),
  vergi_cocuk_yardimi_istisna: arac({
    modul: MODUL, etiket: "Çocuk yardımı istisnası", sayfa: "yhHediye",
    girdi: z.object({ yil, ay, cocukSayisi: z.number().int().min(0).max(10), cocuk06Sayisi: z.number().int().min(0).max(10).default(0), odenenToplam: tutar }),
    aciklama: "Çocuk yardımının SGK (en fazla 2 çocuk) ve GV istisna limitini ve aşan kısmı hesaplar.",
    async yurut(_c, g) {
      const lim = istisnaLimiti("ÇOCUK", g.yil, g.ay, { cocuk: g.cocukSayisi, cocuk06: g.cocuk06Sayisi });
      const adet = Math.min(2, g.cocukSayisi);
      const sgkIst = r2(lim.sgk ?? 0);
      const gvIst = r2(lim.gv ?? 0);
      return { dikkateAlinanCocuk: adet, sgkIstisna: sgkIst.toFixed(2), gvIstisna: gvIst.toFixed(2), asanKisim: r2(D(g.odenenToplam).gt(sgkIst) ? D(g.odenenToplam).minus(sgkIst) : 0).toFixed(2) };
    },
  }),
  vergi_aile_yardimi_istisna: arac({
    modul: MODUL, etiket: "Aile yardımı istisnası", sayfa: "yhHediye",
    girdi: z.object({ yil, ay, odenen: tutar, evli: z.boolean().default(true) }),
    aciklama: "Aile yardımının SGK (asgari ücretin %10'u) ve GV istisna limitini ve aşan kısmı hesaplar.",
    async yurut(_c, g) {
      const lim = istisnaLimiti("AİLE", g.yil, g.ay, { evli: g.evli });
      const sgkIst = r2(lim.sgk ?? 0);
      const gvIst = r2(lim.gv ?? 0);
      return { sgkIstisna: sgkIst.toFixed(2), gvIstisna: gvIst.toFixed(2), asanKisim: r2(D(g.odenen).gt(sgkIst) ? D(g.odenen).minus(sgkIst) : 0).toFixed(2) };
    },
  }),
  vergi_ayni_nakdi_yardim_kiyas: arac({
    modul: MODUL, etiket: "Ayni vs nakdi yardım kıyası", sayfa: "yhOzet",
    girdi: z.object({ yil, ay, tutar, aylikBrutUcret: tutar }),
    aciklama: "Aynı tutarda ayni yardım ile nakdi prim ödemesinin işveren maliyetini TS motoruyla karşılaştırır.",
    async yurut(_c, g) {
      const baz = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikBrutUcret, aylikBrut: g.aylikBrutUcret });
      const nakit = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikBrutUcret, aylikBrut: g.aylikBrutUcret, odemeler: [{ ad: "EK ÖDEME", tutar: g.tutar, brutMu: false, sgkLi: true }] });
      return { ayniTahminiMaliyet: g.tutar.toFixed(2), nakdiEkMaliyet: r2(nakit.toplamMaliyet.minus(baz.toplamMaliyet)).toFixed(2), fark: r2(nakit.toplamMaliyet.minus(baz.toplamMaliyet).minus(g.tutar)).toFixed(2), acikNot: "AÇIK: Ayni yardımlar 5510 m.80 gereği SGK'dan müstesna, ancak GV/DV durumu fatura ve yardım türüne göre değerlendirilir." };
    },
  }),
  vergi_ozel_saglik_tss_indirimi: arac({
    modul: MODUL, etiket: "Özel sağlık/TSS %15 indirimi", sayfa: "yhSaglik",
    girdi: z.object({ yil, ay, aylikBrutMaas: tutar, aylikPrim: tutar }),
    aciklama: "GVK 63/3 kapsamında özel sağlık / TSS priminin aylık GV matrah indirim sınırını (%15 brüt ücret ve asgari ücret sınırı) hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const yuzde15 = r2(D(g.aylikBrutMaas).mul("0.15"));
      const ust = D(yuzde15).lt(p.asgariBrut) ? yuzde15 : p.asgariBrut;
      const indirilecek = D(g.aylikPrim).lt(ust) ? D(g.aylikPrim) : ust;
      return { aylikBrut: g.aylikBrutMaas.toFixed(2), yuzde15Siniri: yuzde15.toFixed(2), asgariBrutSiniri: p.asgariBrut.toFixed(2), indirilecekTutar: r2(indirilecek).toFixed(2), acikNot: "AÇIK: Şahıs sigortası indirimi yıllık toplam asgari ücret sınırını aşamaz." };
    },
  }),
  vergi_hayat_sigortasi_indirimi: arac({
    modul: MODUL, etiket: "Hayat sigortası GV indirimi", sayfa: "yhSaglik",
    girdi: z.object({ yil, ay, aylikBrutMaas: tutar, aylikPrim: tutar, birikimliMi: z.boolean().default(false) }),
    aciklama: "Hayat sigortası priminin (%50 birikimli / %100 ölüm-kaza) GV matrahından indirilecek kısmını hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const esas = D(g.aylikPrim).mul(g.birikimliMi ? "0.5" : "1");
      const limit = D(g.aylikBrutMaas).mul("0.15").lt(p.asgariBrut) ? D(g.aylikBrutMaas).mul("0.15") : p.asgariBrut;
      return { esasTutar: r2(esas).toFixed(2), ustLimit: r2(limit).toFixed(2), indirilecek: r2(esas.lt(limit) ? esas : limit).toFixed(2) };
    },
  }),
  vergi_kres_destegi_istisna: arac({
    modul: MODUL, etiket: "Kreş/gündüz bakımevi istisnası", sayfa: "yhHediye",
    girdi: z.object({ yil, ay, aylikFaturaTutari: tutar }),
    aciklama: "GVK 23/16 kapsamında kadın çalışan kreş desteğinin asgari brüt %50 GV istisna sınırını hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const sinir = r2(p.asgariBrut.mul("0.5"));
      return { aylikSinir: sinir.toFixed(2), faturaTutari: g.aylikFaturaTutari.toFixed(2), istisna: r2(D(g.aylikFaturaTutari).lt(sinir) ? g.aylikFaturaTutari : sinir).toFixed(2), asan: r2(D(g.aylikFaturaTutari).gt(sinir) ? D(g.aylikFaturaTutari).minus(sinir) : 0).toFixed(2) };
    },
  }),
  vergi_dogum_evlenme_olum_istisna: arac({
    modul: MODUL, etiket: "Doğum/evlenme/ölüm yardımı", sayfa: "yhHediye",
    girdi: z.object({ tur: z.enum(["dogum", "evlenme", "olum"]), tutar }),
    aciklama: "Doğum, evlenme ve ölüm yardımlarının SGK/GV istisna notunu döner.",
    async yurut(_c, g) {
      return { tur: g.tur, tutar: g.tutar.toFixed(2), sgkIstisna: true, acikNot: "AÇIK: 5510 m.80 gereği doğum/evlenme/ölüm yardımları prime tabi değildir; GV/DV durumu GVK 25 kapsamında ayrıca teyit edilmelidir." };
    },
  }),
  vergi_kidem_tavan_vergi_kontrol: arac({
    modul: MODUL, etiket: "Kıdem tazminatı vergi kontrolü", sayfa: "tazminat",
    girdi: z.object({ cikisTarihi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), brutUcret: tutar, hizmetYili: z.number().positive() }),
    aciklama: "Kıdem tazminatı tavanını aşan kısım için gelir ve damga vergisi etkisini kontrol eder.",
    async yurut(_c, g) {
      const [y, a] = g.cikisTarihi.split("-").map(Number) as [number, number];
      const p = parametre(y, a);
      const tavan = kidemTavani(y, a);
      const istisna = r2(tavan.mul(g.hizmetYili));
      const ham = r2(D(g.brutUcret).mul(g.hizmetYili));
      const asan = ham.gt(istisna) ? r2(ham.minus(istisna)) : D(0);
      return { tavan: tavan.toFixed(2), gvIstisnaKismi: r2(ham.lt(istisna) ? ham : istisna).toFixed(2), gvTabiAsanKisim: asan.toFixed(2), damgaVergisi: r2(ham.mul(p.damgaOrani)).toFixed(2), acikNot: "AÇIK: Tavanı aşan kısım GV'ye tabi tutulur; yargı kararları takip edilmelidir." };
    },
  }),
  vergi_ihbar_vergi_hesapla: arac({
    modul: MODUL, etiket: "İhbar tazminatı vergi hesabı", sayfa: "tazminat",
    girdi: z.object({ yil, ay, brutIhbar: tutar, devirMatrah: tutar.default(0) }),
    aciklama: "Brüt ihbar tazminatından kesilecek gelir vergisi (kümülatif dilimli) ve damga vergisini hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const gv = r2(gelirVergisi(g.devirMatrah, g.brutIhbar, p.gvDilimleri));
      const dv = r2(D(g.brutIhbar).mul(p.damgaOrani));
      return { brutIhbar: g.brutIhbar.toFixed(2), gelirVergisi: gv.toFixed(2), damgaVergisi: dv.toFixed(2), netIhbar: r2(D(g.brutIhbar).minus(gv).minus(dv)).toFixed(2) };
    },
  }),
  vergi_prim_ikramiye_ek_vergi: arac({
    modul: MODUL, etiket: "Prim/ikramiye ek vergi yükü", sayfa: "prim",
    girdi: z.object({ yil, ay, aylikNetUcret: tutar, netPrim: tutar, devirMatrah: tutar.default(0), auDevirMatrah: tutar.default(0) }),
    aciklama: "Net prim/ikramiyenin brüte dönüşümü, vergi ve işveren maliyeti artışını motorla hesaplar.",
    async yurut(_c, g) {
      const baz = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah });
      const primli = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, devirMatrah: g.devirMatrah, auDevirMatrah: g.auDevirMatrah, odemeler: [{ ad: "TEŞVİK PRİMİ", tutar: g.netPrim, brutMu: false, sgkLi: true }] });
      return { netPrim: g.netPrim.toFixed(2), ekBrut: r2(primli.brutToplam.minus(baz.brutToplam)).toFixed(2), ekGv: r2(primli.odenecekGv.minus(baz.odenecekGv)).toFixed(2), ekMaliyet: r2(primli.toplamMaliyet.minus(baz.toplamMaliyet)).toFixed(2) };
    },
  }),
  vergi_huzur_hakki_hesapla: arac({
    modul: MODUL, etiket: "Huzur hakkı vergi hesabı", sayfa: "bordro",
    girdi: z.object({ yil, ay, tutar, brutMu: z.boolean().default(false) }),
    aciklama: "Yönetim kurulu huzur hakkı (SGK'sız, GV+DV'li) hesabını TS motoruyla yapar.",
    async yurut(_c, g) {
      const s = hesapla({ yil: g.yil, ay: g.ay, ucret: g.tutar, aylikBrut: g.brutMu ? g.tutar : null, grup: "YÖNETİM" });
      return { brut: s.brutToplam.toFixed(2), gv: s.odenecekGv.toFixed(2), dv: s.damga.toFixed(2), net: s.netOdenecek.toFixed(2) };
    },
  }),
  vergi_kasa_tazminati_hesapla: arac({
    modul: MODUL, etiket: "Kasa tazminatı vergi etkisi", sayfa: "bordro",
    girdi: z.object({ yil, ay, aylikNetUcret: tutar, netKasaTazminati: tutar }),
    aciklama: "Kasa tazminatı (SGK istisnalı, GV+DV tabi) ek maliyetini motorla hesaplar.",
    async yurut(_c, g) {
      const baz = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret });
      const ekli = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, odemeler: [{ ad: "KASA TAZMİNATI", tutar: g.netKasaTazminati, brutMu: false, sgkLi: false }] });
      return { netKasaTazminati: g.netKasaTazminati.toFixed(2), ekBrut: r2(ekli.brutToplam.minus(baz.brutToplam)).toFixed(2), ekMaliyet: r2(ekli.toplamMaliyet.minus(baz.toplamMaliyet)).toFixed(2) };
    },
  }),
  vergi_muhtasar_stopaj_ozet: arac({
    modul: MODUL, etiket: "Muhtasar stopaj özeti", sayfa: "beyanname",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Seçili firmanın MuhSGK gelir vergisi ve damga vergisi stopaj özetini okur.",
    yurut: (c, g) => kanal(c, "beyanname:muhsgk", g.firmaId, g.yil, g.ay),
  }),
  vergi_matrah_devri_denetim: arac({
    modul: MODUL, etiket: "Bordro GV matrah devri denetimi", sayfa: "bordro",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Bir firmanın bordro ayındaki devir matrahı sıfır veya anormal görünen kişilerini tarar.",
    async yurut(c, g) {
      const b = await kanal<{ satirlar: Array<{ ad: string; soyad: string; devirMatrah?: string | number; iseGiris?: string }> }>(c, "bordro:getir", g.firmaId, g.yil, g.ay);
      const supheli = g.ay > 1 ? b.satirlar.filter((s) => D(s.devirMatrah ?? 0).eq(0) && (!s.iseGiris || s.iseGiris < `${g.yil}-${String(g.ay).padStart(2, "0")}-01`)) : [];
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, supheliSayisi: supheli.length, liste: supheli.slice(0, 100).map((s) => ({ ad: `${s.ad} ${s.soyad}`, iseGiris: s.iseGiris, devirMatrah: D(s.devirMatrah ?? 0).toFixed(2) })) };
    },
  }),
  vergi_yillik_gelir_beyan_esigi: arac({
    modul: MODUL, etiket: "Ücret yıllık beyan sınırı kontrolü", sayfa: "parametreler",
    girdi: z.object({ yil, toplamGvMatrahi: tutar }),
    aciklama: "Tek işverenden alınan ücretin 4. gelir vergisi dilimi (yıllık beyanname sınırı) ile karşılaştırmasını yapar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, 12);
      const esik = p.gvDilimleri[3]?.[0] ?? p.gvDilimleri.at(-1)![0];
      return { toplamGvMatrahi: g.toplamGvMatrahi.toFixed(2), dorduncuDilimSiniri: esik.toFixed(2), beyanGerektirirMi: D(g.toplamGvMatrahi).gt(esik), acikNot: "AÇIK: Birden fazla işverenden ücret alınması hâlinde 2. dilim sınırı ayrıca uygulanır." };
    },
  }),
  bes_otomatik_esik_kontrol: arac({
    modul: MODUL, etiket: "BES yaş/kapsam kontrolü", sayfa: "personel",
    girdi: z.object({ yas: z.number().int().min(16).max(80), kisiSayisi: z.number().int().min(1) }),
    aciklama: "4632 sayılı Kanun kapsamında otomatik katılım BES yaş (<45) ve işyeri kapsamını kontrol eder.",
    async yurut(_c, g) {
      return { yasUygun: g.yas < 45, isyeriUygun: g.kisiSayisi >= 5, kapsamaGirer: g.yas < 45 && g.kisiSayisi >= 5, acikNot: "AÇIK: Güncel şirket grup çalışan sayısı eşiği firma ayarıyla doğrulanır." };
    },
  }),
  bes_kesinti_hesapla: arac({
    modul: MODUL, etiket: "BES katkı payı hesabı", sayfa: "bordro",
    girdi: z.object({ sgkMatrahi: tutar, oran: z.number().min(3).max(100).default(3), sabitTutar: tutar.optional() }),
    aciklama: "Otomatik BES kesintisini motor kuralıyla (tam TL, aşağı yuvarlama, min %3) hesaplar.",
    async yurut(_c, g) {
      const k = besKesintisi(g.sgkMatrahi, g.oran, g.sabitTutar ?? null);
      return { sgkMatrahi: g.sgkMatrahi.toFixed(2), oran: g.oran, kesinti: k.toFixed(2) };
    },
  }),
  bes_firma_ozet_analiz: arac({
    modul: MODUL, etiket: "Firmada BES özeti", sayfa: "bordro",
    girdi: z.object({ firmaId: id }),
    aciklama: "Firmadaki BES uygulanan personel sayısını özetler.",
    async yurut(c, g) {
      const p = await kanal<Array<{ bes_uygula?: number; ad: string; soyad: string }>>(c, "kayit:liste", "personel", { firma_id: g.firmaId }, ["id"]);
      const aktif = p.filter((x) => Number(x.bes_uygula) === 1);
      return { toplamPersonel: p.length, besAktif: aktif.length, oranYuzde: p.length ? Math.round((aktif.length / p.length) * 1000) / 10 : 0 };
    },
  }),
  icra_kesinti_hesapla: arac({
    modul: MODUL, etiket: "İcra/nafaka kesinti hesabı", sayfa: "hukuk",
    girdi: z.object({ netEsas: tutar, dosyalar: z.array(z.object({ ad: z.string(), tur: z.enum(["NAFAKA", "HACİZ"]), sira: z.number().int().min(1).default(1), oran: z.number().min(0.05).max(1).default(0.25), aylikTutar: tutar.optional(), kalan: tutar.optional() })).min(1).max(20) }),
    aciklama: "İİK m.83 uyarınca nafaka öncelikli, sıradaki haciz 1/4 sınırlı kesinti dağılımını TS motoruyla hesaplar.",
    async yurut(_c, g) {
      const s = icraKesintileri(g.netEsas, g.dosyalar.map((d, i) => ({ anahtar: `${i + 1}:${d.ad}`, tur: d.tur, sira: d.sira, oran: d.oran, aylikTutar: d.aylikTutar ?? null, kalan: d.kalan ?? null })));
      return { kesintiler: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.toFixed(2)])), toplamKesinti: r2(Object.values(s).reduce((a, b) => a.plus(b), D(0))).toFixed(2), acikNot: "AÇIK: Nafaka + haciz birlikteyken 1/4 sınır esası motor icra.ts notuna bakınız." };
    },
  }),
  icra_nafaka_oncelik_sirasi: arac({
    modul: MODUL, etiket: "İcra sıra planı", sayfa: "hukuk",
    girdi: z.object({ dosyalar: z.array(z.object({ ad: z.string(), tur: z.enum(["NAFAKA", "HACİZ"]), sira: z.number().int().min(1) })).min(1) }),
    aciklama: "Nafaka önce, sonra sıra numarasına göre haciz kesinti önceliğini sıralar.",
    async yurut(_c, g) {
      const sirali = [...g.dosyalar].sort((a, b) => (a.tur === b.tur ? a.sira - b.sira : a.tur === "NAFAKA" ? -1 : 1));
      return { siralama: sirali };
    },
  }),
  icra_kuyruk_bitis_tahmini: arac({
    modul: MODUL, etiket: "İcra borç bitiş ayı tahmini", sayfa: "hukuk",
    girdi: z.object({ aylikNet: tutar, kalanBorc: tutar, oran: z.number().min(0.05).max(1).default(0.25) }),
    aciklama: "Mevcut net ücret ve oranla kalan icra borcunun kaç ayda kapanacağını tahmin eder.",
    async yurut(_c, g) {
      const aylik = D(g.aylikNet).mul(g.oran).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
      const aySayisi = aylik.gt(0) ? D(g.kalanBorc).div(aylik).ceil().toNumber() : null;
      return { aylikKesinti: aylik.toFixed(0), kalanBorc: g.kalanBorc.toFixed(2), tahminiAySayisi: aySayisi };
    },
  }),
  icra_toplu_borc_ozeti: arac({
    modul: MODUL, etiket: "Firma icra borç özeti", sayfa: "hukuk",
    girdi: z.object({ firmaId: firma }),
    aciklama: "Hukuk ekranındaki aktif icra dosyalarını özetler.",
    yurut: (c, g) => kanal(c, "hukuk:ozet", g.firmaId),
  }),
  avans_kesinti_oran_kontrol: arac({
    modul: MODUL, etiket: "Avans / net ücret oranı", sayfa: "izin",
    girdi: z.object({ aylikNet: tutar, avansTutar: tutar }),
    aciklama: "Verilen avansın aylık net ücrete oranını ve risk durumunu değerlendirir.",
    async yurut(_c, g) {
      const oran = g.aylikNet > 0 ? r2(D(g.avansTutar).div(g.aylikNet).mul(100)) : D(0);
      return { oranYuzde: oran.toFixed(2), uyari: oran.gt(100) ? "Avans net ücreti aşıyor!" : oran.gt(50) ? "Yüksek oran (>%50)" : "Normal" };
    },
  }),
};

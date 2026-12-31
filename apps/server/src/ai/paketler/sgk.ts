/**
 * SGK, Teşvik & İstihdam araç paketi (42 araç).
 * Tüm hesaplar `@bordro/motor` parametreleri ve `Decimal` hassasiyetiyle yapılır; yoruma açık noktalara `AÇIK` notu düşülür.
 */
import { D, engelliIndirimi, hesapla, istisnaLimiti, parametre, r2 } from "@bordro/motor";
import { z } from "zod";
import { arac, ay, firma, id, kanal, tarih, tutar, yil, type Arac } from "../arac-ortak.js";

const MODUL = "SGK & Teşvik";
const gun30 = z.number().int().min(0).max(30).default(30);
const primGunu = z.number().int().min(1).max(30).default(30);

const sgkTabanTavan = (y: number, a: number, brut: number, gun = 30) => {
  const p = parametre(y, a);
  const taban = r2(p.sgkTaban.div(30).mul(gun));
  const tavan = r2(p.sgkTavan.div(30).mul(gun));
  const b = D(brut);
  const matrah = b.lt(taban) ? taban : b.gt(tavan) ? tavan : r2(b);
  return { p, taban, tavan, matrah, tavanAsimi: r2(b.gt(tavan) ? b.minus(tavan) : 0), tabanFarki: r2(b.lt(taban) ? taban.minus(b) : 0) };
};

export const EKSIK_GUN_SOZLUGU: Record<string, { ad: string; belge: string; sgkAciklama: string }> = {
  "01": { ad: "İstirahat", belge: "e-Rapor / Sağlık kurulu raporu", sgkAciklama: "İş göremezlik raporu sistemde onaylanmalı" },
  "04": { ad: "Gözaltına alınma", belge: "Resmî makam yazısı", sgkAciklama: "Gözaltı süresini gösteren belge saklanır" },
  "05": { ad: "Tutukluluk", belge: "Resmî makam yazısı / karar", sgkAciklama: "Tutukluluk belgesi saklanır" },
  "06": { ad: "Kısmi istihdam", belge: "Kısmi süreli iş sözleşmesi", sgkAciklama: "Ay içindeki toplam saat / 7,5 yukarı yuvarlanır" },
  "07": { ad: "Puantaj kayıtları", belge: "İmzalı puantaj cetveli", sgkAciklama: "İşveren ve işçi imzalı puantaj saklanır" },
  "08": { ad: "Grev", belge: "Grev kararı", sgkAciklama: "Sendika/mahkeme bildirimi" },
  "09": { ad: "Lokavt", belge: "Lokavt kararı", sgkAciklama: "Resmî bildirim" },
  "10": { ad: "Genel hayatı etkileyen olaylar", belge: "Resmî karar / ilan", sgkAciklama: "Mücbir sebep kararı" },
  "11": { ad: "Doğal afet", belge: "Valilik / AFAD yazısı", sgkAciklama: "Afet bölgesi kararı" },
  "12": { ad: "Birden fazla", belge: "Her nedene ait belgeler", sgkAciklama: "Birden fazla eksik gün nedeni aynı ayda varsa" },
  "13": { ad: "Diğer", belge: "Duruma uygun kanıtlayıcı belge", sgkAciklama: "Açıklama gerektirir" },
  "15": { ad: "Devamsızlık", belge: "Tutanak ve ihtarname", sgkAciklama: "En az 2 tanıklı devamsızlık tutanağı önerilir" },
  "16": { ad: "Fesih tarihinde çalışmamış", belge: "Çıkış/fesih belgesi", sgkAciklama: "İşten ayrılış belgesiyle uyumlu olmalı" },
  "17": { ad: "Ev hizmetlerinde 30 günden az", belge: "Sözleşme", sgkAciklama: "Ek-9 kapsamı kontrol edilmeli" },
  "18": { ad: "Kısa çalışma ödeneği", belge: "İŞKUR onay yazısı", sgkAciklama: "KÇÖ onay dönemiyle uyumlu" },
  "19": { ad: "Ücretsiz doğum izni", belge: "İzin dilekçesi ve rapor", sgkAciklama: "4857 m.74 kapsamında 6 aya kadar" },
  "20": { ad: "Ücretsiz yol izni", belge: "Yıllık izin ve dilekçe", sgkAciklama: "4857 m.56 kapsamında en çok 4 gün" },
  "21": { ad: "Diğer ücretsiz izin", belge: "İmzalı ücretsiz izin formu", sgkAciklama: "Karşılıklı yazılı onay önerilir" },
  "22": { ad: "5434 SK ek 76", belge: "Resmî kurum yazısı", sgkAciklama: "Kamu/özel durum" },
  "23": { ad: "Yarım çalışma ödeneği", belge: "İŞKUR onayı", sgkAciklama: "4857 m.74" },
  "24": { ad: "Yarım çalışma + diğer", belge: "İŞKUR onayı ve ek belge", sgkAciklama: "Birden fazla neden" },
  "25": { ad: "Diğer belge/kanun", belge: "Dayanak belge", sgkAciklama: "AÇIK: özel durumlarda SGK teyidi" },
  "26": { ad: "Kısmi istihdam + diğer", belge: "Kısmi sözleşme + ek belge", sgkAciklama: "Birden fazla neden" },
  "27": { ad: "KÇÖ + diğer", belge: "İŞKUR yazısı + ek belge", sgkAciklama: "Birden fazla neden" },
  "28": { ad: "Pandemi ücretsiz izin", belge: "Geçici madde kapsamında", sgkAciklama: "Tarihi geçmiş dönemlerde kullanılır" },
  "29": { ad: "Pandemi + diğer", belge: "Geçici madde + ek belge", sgkAciklama: "Tarihi geçmiş dönemlerde kullanılır" },
};

export const SGK_ARACLARI: Record<string, Arac> = {
  sgk_5510_tesvik_hesapla: arac({
    modul: MODUL, etiket: "5510 teşvik hesabı", sayfa: "beyanname",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu, oran: z.enum(["0.02", "0.05"]).default("0.02") }),
    aciklama: "5510 sayılı Kanun kapsamında %2 (genel) veya %5 (imalat vb.) işveren SGK prim indirimi tutarını motor parametreleriyle hesaplar.",
    async yurut(_c, g) {
      const { taban, tavan, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      const indirim = r2(matrah.mul(g.oran));
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, sgkMatrah: matrah.toFixed(2), taban: taban.toFixed(2), tavan: tavan.toFixed(2), oran: g.oran, aylikIndirim: indirim.toFixed(2), yillikTahmini: r2(indirim.mul(12)).toFixed(2), acikNot: "AÇIK: Sektör/imalat %5 uygunluğu ve borçsuzluk şartı SGK'dan teyit edilmelidir." };
    },
  }),
  sgk_6111_uygunluk_hesapla: arac({
    modul: MODUL, etiket: "6111 teşvik uygunluk ve tutar", sayfa: "beyanname",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu, son6AyCalismaYok: z.boolean(), ortalamayaIlave: z.boolean(), iskurKayitli: z.boolean().default(false), yas: z.number().int().min(18).max(75).default(25), kadin: z.boolean().default(false), meslekiBelgeVar: z.boolean().default(false) }),
    aciklama: "4447 Geçici 10. madde (6111) teşviki için ön uygunluk değerlendirmesi ve tahmini işveren hissesi tasarrufunu hesaplar.",
    async yurut(_c, g) {
      const { p, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      const uygun = g.son6AyCalismaYok && g.ortalamayaIlave && (g.kadin || g.yas <= 29 || g.meslekiBelgeVar || g.iskurKayitli);
      const isverenOran = p.gruplar.NORMAL!.isverenSgk;
      const tasarruf = uygun ? r2(matrah.mul(isverenOran)) : D(0);
      return { uygun, sgkMatrah: matrah.toFixed(2), aylikTahminiTasarruf: tasarruf.toFixed(2), eksikSartlar: [!g.son6AyCalismaYok && "Son 6 ayda sigortalılık olmamalı", !g.ortalamayaIlave && "Ortalama çalışan sayısına ilave olmalı", !(g.kadin || g.yas <= 29 || g.meslekiBelgeVar || g.iskurKayitli) && "Yaş/cinsiyet/belge/İŞKUR şartı"].filter(Boolean), acikNot: "AÇIK: Kesin süre ve hak ediş SGK e-Bildirge teşvik sorgulamasından teyit edilmelidir." };
    },
  }),
  sgk_17103_27103_hesapla: arac({
    modul: MODUL, etiket: "17103/27103 geçmiş dönem teşvik denetimi", sayfa: "beyanname",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu, imalatVeyaBilisim: z.boolean().default(false) }),
    aciklama: "4447 Geçici 19. madde (17103/27103) geçmiş dönem denetimi için tahmini SGK destek üst sınırını hesaplar (yeni işe alımlar için 31.12.2022'de sona ermiştir).",
    async yurut(_c, g) {
      const { p, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      const oran = D("0.375");
      const esasMatrah = g.imalatVeyaBilisim ? matrah : p.sgkTaban.div(30).mul(g.gun);
      return { gecmisDonemDenetimi: true, sgkMatrah: matrah.toFixed(2), esasMatrah: r2(esasMatrah).toFixed(2), tahminiDestek: r2(esasMatrah.mul(oran)).toFixed(2), acikNot: "AÇIK: 4447 Geçici m.19 (17103/27103) yeni işe alımlar için 31.12.2022 tarihinde sona ermiştir; bu araç yalnız geçmiş dönem denetimi/karşılaştırması içindir." };
    },
  }),
  sgk_14857_engelli_tesvik: arac({
    modul: MODUL, etiket: "14857 engelli teşviki", sayfa: "beyanname",
    girdi: z.object({ yil, ay, gun: primGunu, brutUcret: tutar.optional(), oran5510: z.enum(["0", "0.02", "0.05"]).default("0.02"), engelliKisiSayisi: z.number().int().min(1).max(1000).default(1) }),
    aciklama: "4857 sayılı Kanun m.30 (14857) kapsamında 5510 ve 4857 indirimlerini motor (`engelliIndirimi`) ile ayrı yuvarlayarak hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const taban = r2(p.sgkTaban.div(30).mul(g.gun));
      const pek = g.brutUcret != null ? sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun).matrah : taban;
      const isverenOran = p.gruplar["ENGELLİ"]!.isverenSgk;
      const ind = engelliIndirimi(pek, taban.lt(pek) ? taban : pek, D(g.oran5510), isverenOran);
      return {
        donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`,
        asgariTaban: taban.toFixed(2),
        pekMatrah: pek.toFixed(2),
        oran5510: g.oran5510,
        isverenSgkOrani: isverenOran.toFixed(4),
        kisiBasi5510: ind.ind5510.toFixed(2),
        kisiBasi4857: ind.ind4857.toFixed(2),
        kisiBasiAylikDestek: ind.toplam.toFixed(2),
        toplamAylikDestek: r2(ind.toplam.mul(g.engelliKisiSayisi)).toFixed(2),
      };
    },
  }),
  sgk_4447_tesvik_ozet: arac({
    modul: MODUL, etiket: "4447 teşvik karşılaştırma", sayfa: "beyanname",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu }),
    aciklama: "Verilen brüt ücret için 5510 (%2/%5), 14857 ve 6111 teşvik kalemlerinin tahmini aylık işveren prim tasarruflarını yan yana gösterir.",
    async yurut(_c, g) {
      const { p, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      const taban = r2(p.sgkTaban.div(30).mul(g.gun));
      return {
        sgkMatrah: matrah.toFixed(2),
        tesvik5510_yuzde2: r2(matrah.mul("0.02")).toFixed(2),
        tesvik5510_yuzde5: r2(matrah.mul("0.05")).toFixed(2),
        tesvik14857_asgariTaban: r2(taban.mul(p.gruplar.NORMAL!.isverenSgk)).toFixed(2),
        tesvik6111_tamIsverenSgk: r2(matrah.mul(p.gruplar.NORMAL!.isverenSgk)).toFixed(2),
        acikNot: "AÇIK: Bir çalışan aynı ayda tek bir SGK teşvik kanun numarasıyla bildirilir; çakışma yapılamaz.",
      };
    },
  }),
  sgk_5746_arge_tesvik: arac({
    modul: MODUL, etiket: "5746 AR-GE prim desteği", sayfa: "beyanname",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu, oran5510: z.enum(["0.02", "0.05"]).default("0.02") }),
    aciklama: "5746 AR-GE/Tasarım personeli için 5510 sonrası kalan işveren hissesinin %50 desteğini tahmin eder.",
    async yurut(_c, g) {
      const { p, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      const kalan = matrah.mul(p.gruplar.NORMAL!.isverenSgk.minus(g.oran5510));
      return { sgkMatrah: matrah.toFixed(2), oran5510: g.oran5510, argeEkDestekYuzde50: r2(kalan.mul("0.5")).toFixed(2), acikNot: "AÇIK: Yalnız onaylı AR-GE/tasarım projesi kapsamındaki çalışma günleri için geçerlidir. Motor `isverenIstisnasi` içinde 05746 şu an işveren hissesinin yarısı olarak modellenmiştir (AÇIK)." };
    },
  }),
  sgk_5225_kultur_tesvik: arac({
    modul: MODUL, etiket: "5225 kültür yatırımı teşviki", sayfa: "beyanname",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu, isletmeAsamasi: z.boolean().default(true) }),
    aciklama: "5225 sayılı Kanun yatırım (%50) / işletme (%25) işveren hissesi indirimi ön hesabı.",
    async yurut(_c, g) {
      const { p, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      const oran = g.isletmeAsamasi ? D("0.25") : D("0.50");
      return { sgkMatrah: matrah.toFixed(2), asama: g.isletmeAsamasi ? "İşletme (%25)" : "Yatırım (%50)", tahminiIndirim: r2(matrah.mul(p.gruplar.NORMAL!.isverenSgk).mul(oran)).toFixed(2), acikNot: "AÇIK: Kültür ve Turizm Bakanlığı belgesi gerektirir." };
    },
  }),
  sgk_6486_bolgesel_tesvik: arac({
    modul: MODUL, etiket: "6486/5510 ilave 6 puan", sayfa: "beyanname",
    girdi: z.object({ yil, ay, gun: primGunu, kisiSayisi: z.number().int().min(1).default(1) }),
    aciklama: "Kalkınmada öncelikli iller için uygulanan ilave 6 puan işveren indiriminin asgari taban üzerinden tutarını hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const kisiBasi = r2(p.sgkTaban.div(30).mul(g.gun).mul("0.06"));
      return { kisiBasi: kisiBasi.toFixed(2), toplam: r2(kisiBasi.mul(g.kisiSayisi)).toFixed(2), acikNot: "AÇIK: İlin teşvik bölgesi ve güncel uzatma kararnamesi kontrol edilmelidir." };
    },
  }),
  sgk_tesvik_karsilastir: arac({
    modul: MODUL, etiket: "Teşvik senaryo karşılaştırıcı", sayfa: "beyanname",
    girdi: z.object({ yil, ay, aylikNetUcret: tutar, oranA: z.enum(["0", "0.02", "0.05"]).default("0.02"), oranB: z.enum(["0", "0.02", "0.05"]).default("0.05") }),
    aciklama: "TS bordro motoruyla iki farklı işveren SGK indirim oranının toplam maliyete etkisini kuruşu kuruşuna karşılaştırır.",
    async yurut(_c, g) {
      const a = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, isverenIstisnaOrani: g.oranA });
      const b = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, isverenIstisnaOrani: g.oranB });
      return { oranA: g.oranA, maliyetA: a.toplamMaliyet.toFixed(2), oranB: g.oranB, maliyetB: b.toplamMaliyet.toFixed(2), aylikFark: r2(a.toplamMaliyet.minus(b.toplamMaliyet)).toFixed(2), yillikFark: r2(a.toplamMaliyet.minus(b.toplamMaliyet).mul(12)).toFixed(2) };
    },
  }),
  sgk_kayip_tesvik_tara: arac({
    modul: MODUL, etiket: "Kayıp teşvik taraması", sayfa: "rapor",
    girdi: z.object({ firmaId: firma, yil, ay }),
    aciklama: "Rapor Merkezi teşvik raporunu okuyarak yararlanılan ve potansiyel teşvik farklarını özetler.",
    async yurut(c, g) {
      const d = `${g.yil}-${String(g.ay).padStart(2, "0")}`;
      return kanal(c, "rapor:getir", g.firmaId, { tur: "tesvik", bas: d, son: d });
    },
  }),
  sgk_taban_tavan_kontrol: arac({
    modul: MODUL, etiket: "SGK taban/tavan kontrol", sayfa: "parametreler",
    girdi: z.object({ yil, ay, brutUcret: tutar, gun: primGunu }),
    aciklama: "Brüt kazancın SGK taban altında veya tavan üstünde olup olmadığını ve prim esas kazancı (SPEK) motor parametreleriyle denetler.",
    async yurut(_c, g) {
      const s = sgkTabanTavan(g.yil, g.ay, g.brutUcret, g.gun);
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, gun: g.gun, taban: s.taban.toFixed(2), tavan: s.tavan.toFixed(2), spekMatrah: s.matrah.toFixed(2), tavanAsimi: s.tavanAsimi.toFixed(2), tabanAltiFarki: s.tabanFarki.toFixed(2) };
    },
  }),
  sgk_tavan_devri_hesapla: arac({
    modul: MODUL, etiket: "SGK tavan devri hesabı (5510 m.80)", sayfa: "bordro",
    girdi: z.object({ yil, ay, aylikMaasBrut: tutar, ucretDisiPrimBrut: tutar, gun: primGunu }),
    aciklama: "Ücret dışı ödemeden (prim/ikramiye) SGK tavanını aşan ve sonraki 2 aya devreden tutarı hesaplar.",
    async yurut(_c, g) {
      const toplamBrut = D(g.aylikMaasBrut).plus(g.ucretDisiPrimBrut).toNumber();
      const s = sgkTabanTavan(g.yil, g.ay, toplamBrut, g.gun);
      const tavanBosluk = s.tavan.minus(D(g.aylikMaasBrut).gt(s.tavan) ? s.tavan : D(g.aylikMaasBrut));
      const devir = r2(D(g.ucretDisiPrimBrut).gt(tavanBosluk) ? D(g.ucretDisiPrimBrut).minus(tavanBosluk) : 0);
      return { tavan: s.tavan.toFixed(2), buAyKullanilanTavanBoslugu: r2(tavanBosluk).toFixed(2), sonrakiAyaDevreden: devir.toFixed(2), devirSuresi: "Ödemeyi izleyen en fazla 2 ay (5510 m.80)", acikNot: "AÇIK: Yalnız ücret dışı prim/ikramiye gibi ödemeler devreder; maaş ve fazla mesai devretmez." };
    },
  }),
  sgk_tavan_devri_takip: arac({
    modul: MODUL, etiket: "Firmada SGK devri takibi", sayfa: "bordro",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Seçili firmanın bordro ayındaki kayıtlı SGK tavan devri olan çalışanlarını listeler.",
    async yurut(c, g) {
      const b = await kanal<{ satirlar: Array<{ ad: string; soyad: string; sgkDevir?: { yeniKurus?: number; kullanilanKurus?: number } }> }>(c, "bordro:getir", g.firmaId, g.yil, g.ay);
      const l = b.satirlar.filter((s) => s.sgkDevir && ((s.sgkDevir.yeniKurus ?? 0) > 0 || (s.sgkDevir.kullanilanKurus ?? 0) > 0));
      return { adet: l.length, liste: l.map((s) => ({ ad: `${s.ad} ${s.soyad}`, yeniDevirTl: r2(D(s.sgkDevir?.yeniKurus ?? 0).div(100)).toFixed(2), kullanilanDevirTl: r2(D(s.sgkDevir?.kullanilanKurus ?? 0).div(100)).toFixed(2) })) };
    },
  }),
  sgk_coklu_isyeri_tavan_kontrol: arac({
    modul: MODUL, etiket: "Çoklu işyeri SGK tavan kontrol", sayfa: "kisiler",
    girdi: z.object({ yil, ay, matrahlar: z.array(tutar).min(2).max(10) }),
    aciklama: "Aynı kişinin birden fazla işyerindeki SGK matrah toplamının tavanı aşıp aşmadığını (iade hakkı) denetler.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const toplam = g.matrahlar.reduce((t, v) => t.plus(v), D(0));
      const asim = toplam.gt(p.sgkTavan) ? r2(toplam.minus(p.sgkTavan)) : D(0);
      return { toplamMatrah: r2(toplam).toFixed(2), sgkTavan: p.sgkTavan.toFixed(2), tavanAsimi: asim.toFixed(2), tahminiIsciSgkIadesi: r2(asim.mul("0.14")).toFixed(2), tahminiIsciIssizlikIadesi: r2(asim.mul("0.01")).toFixed(2), acikNot: "AÇIK: İade yalnız işçi payı için sigortalı başvurusuyla SGK'dan talep edilir." };
    },
  }),
  sgk_spek_matrah_kontrol: arac({
    modul: MODUL, etiket: "SPEK kalem denetimi", sayfa: "bordro",
    girdi: z.object({ kalem: z.string().min(1).max(80), yil, ay, tutar, isGunu: z.number().int().min(1).max(31).default(22), cocukSayisi: z.number().int().min(0).max(10).default(1), evli: z.boolean().default(true) }),
    aciklama: "Bir ödeme kaleminin (yemek, yol, çocuk, aile, ikramiye vb.) SGK istisna limitini ve matraha giren kısmını verir.",
    async yurut(_c, g) {
      const k = g.kalem.toLocaleLowerCase("tr");
      const tur = k.includes("yemek") ? "YEMEK" : k.includes("yol") ? "YOL" : k.includes("çocuk") || k.includes("cocuk") ? "ÇOCUK" : k.includes("aile") ? "AİLE" : null;
      if (!tur) return { kalem: g.kalem, tutar: g.tutar.toFixed(2), sgkTabi: true, aciklama: "Genel kural: aksi istisna yoksa prime tabidir." };
      const lim = istisnaLimiti(tur, g.yil, g.ay, { isGunu: g.isGunu, cocuk: g.cocukSayisi, evli: g.evli });
      return {
        kalem: g.kalem,
        tur,
        sgkIstisna: lim.sgk ? r2(lim.sgk).toFixed(2) : null,
        gvIstisna: lim.gv ? r2(lim.gv).toFixed(2) : null,
        damgaIstisna: lim.damga ? r2(lim.damga).toFixed(2) : null,
        acikNot: "AÇIK: Ayni/nakdi ödeme biçimine göre istisna uygulaması değişebilir.",
      };
    },
  }),
  sgk_sgdp_emekli_hesapla: arac({
    modul: MODUL, etiket: "SGDP emekli hesabı", sayfa: "bordro",
    girdi: z.object({ yil, ay, ucret: tutar, brutMu: z.boolean().default(false) }),
    aciklama: "Emekli (SGDP) çalışanın bordrosunu TS motoruyla hesaplar (işçi %7,5, işveren %24,75; işsizlik yok).",
    async yurut(_c, g) {
      const s = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ucret, aylikBrut: g.brutMu ? g.ucret : null, grup: "EMEKLİ" });
      return { brut: s.brutToplam.toFixed(2), isciSgk: s.isciSgk.toFixed(2), isverenSgk: s.isverenSgk.toFixed(2), net: s.netOdenecek.toFixed(2), maliyet: s.toplamMaliyet.toFixed(2) };
    },
  }),
  sgk_cirak_stajyer_hesapla: arac({
    modul: MODUL, etiket: "Çırak/stajyer bordro hesabı", sayfa: "bordro",
    girdi: z.object({ yil, ay, ucret: tutar, gun: primGunu }),
    aciklama: "3308 sayılı Kanun çırak/stajyer grubunu TS motoruyla hesaplar (sabit matrah oranı 0,5).",
    async yurut(_c, g) {
      const s = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ucret, primGunu: g.gun, grup: "ÇIRAK" });
      return { brut: s.brutToplam.toFixed(2), sgkMatrahi: s.sgkMatrahi.toFixed(2), isverenSgk: s.isverenSgk.toFixed(2), net: s.netOdenecek.toFixed(2), maliyet: s.toplamMaliyet.toFixed(2), acikNot: "AÇIK: Çırak/stajyer oran ve tavan ayrıntıları docs/bordro-kurallari.md kapsamındadır; okul/İŞKUR katkısı hariçtir." };
    },
  }),
  sgk_kapici_hesapla: arac({
    modul: MODUL, etiket: "Kapıcı bordro hesabı", sayfa: "bordro",
    girdi: z.object({ yil, ay, ucret: tutar, gun: primGunu }),
    aciklama: "Konut kapıcısı (GV ve DV muaf) bordrosunu TS motoruyla hesaplar.",
    async yurut(_c, g) {
      const s = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ucret, primGunu: g.gun, grup: "KAPICI" });
      return { brut: s.brutToplam.toFixed(2), sgkMatrahi: s.sgkMatrahi.toFixed(2), net: s.netOdenecek.toFixed(2), maliyet: s.toplamMaliyet.toFixed(2), acikNot: "AÇIK: Kapıcı grubu altın kümede örneklenmediğinden parametreler.ts notuna bakınız." };
    },
  }),
  sgk_yonetim_kurulu_hesapla: arac({
    modul: MODUL, etiket: "Yönetim kurulu/SGK'sız hesap", sayfa: "bordro",
    girdi: z.object({ yil, ay, ucret: tutar, brutMu: z.boolean().default(false) }),
    aciklama: "4/a dışı yönetim kurulu üyesi (yalnız GV+DV) bordrosunu TS motoruyla hesaplar.",
    async yurut(_c, g) {
      const s = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ucret, aylikBrut: g.brutMu ? g.ucret : null, grup: "YÖNETİM" });
      return { brut: s.brutToplam.toFixed(2), odenecekGv: s.odenecekGv.toFixed(2), damga: s.damga.toFixed(2), net: s.netOdenecek.toFixed(2), maliyet: s.toplamMaliyet.toFixed(2) };
    },
  }),
  sgk_kismi_sureli_30gun_hesapla: arac({
    modul: MODUL, etiket: "Kısmi süreli 30 gün tamamlama", sayfa: "puantaj",
    girdi: z.object({ aylikToplamSaat: z.number().min(0).max(225), gunlukSaat: z.number().positive().max(11).default(7.5) }),
    aciklama: "Kısmi süreli (part-time) çalışanın aylık toplam çalışma saatini SGK prim gününe (saat / 7,5 yukarı yuvarlama) çevirir.",
    async yurut(_c, g) {
      const gun = Math.min(30, Math.ceil(g.aylikToplamSaat / g.gunlukSaat));
      return { aylikToplamSaat: g.aylikToplamSaat, bolen: g.gunlukSaat, sgkPrimGunu: gun, eksikGunSayisi: Math.max(0, 30 - gun), onerilenKod: "06" };
    },
  }),
  sgk_prim_gunu_kontrol: arac({
    modul: MODUL, etiket: "SGK prim günü doğrulama", sayfa: "puantaj",
    girdi: z.object({ primGunu: gun30, eksikGun: z.number().int().min(0).max(31).default(0), ayGunu: z.union([z.literal(28), z.literal(29), z.literal(30), z.literal(31)]).default(30) }),
    aciklama: "Tam ayda 30 gün, eksik gün hâlinde ayın gerçek gün sayısı (28/29/30/31) parmak hesabı kuralına uyumu kontrol eder.",
    async yurut(_c, g) {
      const beklenen = g.eksikGun === 0 ? 30 : Math.min(30, Math.max(0, g.ayGunu - g.eksikGun));
      const toplam = g.primGunu + g.eksikGun;
      const gecerli = g.primGunu === beklenen;
      return {
        primGunu: g.primGunu,
        eksikGun: g.eksikGun,
        ayGunu: g.ayGunu,
        beklenenPrimGunu: beklenen,
        toplam,
        gecerli,
        aciklama: gecerli
          ? (g.eksikGun === 0 ? "Tam ay 30 gün kuralına uygun." : `${g.ayGunu} günlük ayda parmak hesabına uygun (${g.ayGunu} - ${g.eksikGun} = ${beklenen}).`)
          : `Beklenen prim günü ${beklenen}; girilen ${g.primGunu}.`,
      };
    },
  }),
  sgk_eksik_gun_kodu_dogrula: arac({
    modul: MODUL, etiket: "Eksik gün kodu doğrulama", sayfa: "eksikGun",
    girdi: z.object({ kod: z.string().min(1).max(4) }),
    aciklama: "SGK eksik gün kodunun (01–29) adını, zorunlu dayanak belgesini ve kontrol notunu döner.",
    async yurut(_c, g) {
      const k = g.kod.padStart(2, "0");
      const kayit = EKSIK_GUN_SOZLUGU[k];
      return kayit ? { kod: k, ...kayit } : { kod: k, gecerli: false, aciklama: "Tanımlı SGK eksik gün kodu bulunamadı." };
    },
  }),
  sgk_rapor_isgoremezlik_hesapla: arac({
    modul: MODUL, etiket: "Geçici iş göremezlik ödeneği", sayfa: "sgkRapor",
    girdi: z.object({ gunlukBrutOrtalama: tutar, raporGunSayisi: z.number().int().min(1).max(365), yatarakMi: z.boolean().default(false) }),
    aciklama: "SGK tarafından ödenen yaklaşık geçici iş göremezlik ödeneğini tahmin eder (ilk 2 gün hariç, ayakta 2/3, yatarak 1/2).",
    async yurut(_c, g) {
      const odemeGunu = Math.max(0, g.raporGunSayisi - 2);
      const oran = g.yatarakMi ? D("0.5") : D(2).div(3);
      const tut = r2(D(g.gunlukBrutOrtalama).mul(oran).mul(odemeGunu));
      return { raporGunSayisi: g.raporGunSayisi, odemeYapilanGun: odemeGunu, oran: g.yatarakMi ? "1/2 (yatarak)" : "2/3 (ayakta)", tahminiSgkOdenegi: tut.toFixed(2), acikNot: "AÇIK: İş kazası/meslek hastalığında ilk 2 gün istisnası uygulanmaz; kesin tutarı SGK belirler." };
    },
  }),
  sgk_rapor_isveren_tamamlama: arac({
    modul: MODUL, etiket: "Rapor işveren tamamlama farkı", sayfa: "sgkRapor",
    girdi: z.object({ gunlukNetUcret: tutar, raporGunSayisi: z.number().int().min(1).max(60), sgkOdenegi: tutar }),
    aciklama: "İşverenin raporlu çalışana gönüllü tamamlama yapması durumunda aradaki net farkı hesaplar.",
    async yurut(_c, g) {
      const tamNet = r2(D(g.gunlukNetUcret).mul(g.raporGunSayisi));
      const fark = r2(tamNet.minus(g.sgkOdenegi).gt(0) ? tamNet.minus(g.sgkOdenegi) : 0);
      return { donemTamNet: tamNet.toFixed(2), sgkOdenegi: g.sgkOdenegi.toFixed(2), tamamlanacakNetFark: fark.toFixed(2), acikNot: "AÇIK: Atıfet kabilinden tamamlanan ücretin SGK/GV tabi durumu bordro kuralıyla kontrol edilmelidir." };
    },
  }),
  sgk_ise_giris_bildirim_suresi: arac({
    modul: MODUL, etiket: "İşe giriş bildirim son günü", sayfa: "personel",
    girdi: z.object({ iseGirisTarihi: tarih, insaatTarimBalik: z.boolean().default(false) }),
    aciklama: "5510 m.8 uyarınca işe giriş bildirgesinin yasal son veriliş tarihini hesaplar.",
    async yurut(_c, g) {
      const d = new Date(`${g.iseGirisTarihi}T12:00:00Z`);
      if (!g.insaatTarimBalik) d.setUTCDate(d.getUTCDate() - 1);
      return { iseGirisTarihi: g.iseGirisTarihi, sonBildirimTarihi: d.toISOString().slice(0, 10), kural: g.insaatTarimBalik ? "Aynı gün (inşaat/balık/tarım)" : "En geç 1 gün önce (genel kural)" };
    },
  }),
  sgk_isten_cikis_bildirim_suresi: arac({
    modul: MODUL, etiket: "İşten çıkış bildirim son günü", sayfa: "personel",
    girdi: z.object({ cikisTarihi: tarih }),
    aciklama: "5510 m.9 uyarınca işten ayrılış bildirgesinin (10 gün) son veriliş tarihini hesaplar.",
    async yurut(_c, g) {
      const d = new Date(`${g.cikisTarihi}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 10);
      return { cikisTarihi: g.cikisTarihi, sonBildirimTarihi: d.toISOString().slice(0, 10), kural: "Ayrılışı takip eden 10 gün içinde (tatil gününe rastlarsa ilk iş günü)." };
    },
  }),
  sgk_ebildirge_tutarlilik: arac({
    modul: MODUL, etiket: "e-Bildirge tutarlılık kontrolü", sayfa: "beyanname",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Seçili firma ve ayın e-Bildirge (APHB) özetini bordro verisiyle karşılaştırır.",
    yurut: (c, g) => kanal(c, "beyanname:aphb", g.firmaId, g.yil, g.ay),
  }),
  sgk_muhsgk_capraz_denetim: arac({
    modul: MODUL, etiket: "MuhSGK çapraz denetim", sayfa: "beyanname",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "APHB ve MuhSGK özetlerini çekerek kişi sayısı, matrah ve prim tutarlarını karşılaştırır.",
    async yurut(c, g) {
      const [aphb, muh] = await Promise.all([kanal<Record<string, unknown>>(c, "beyanname:aphb", g.firmaId, g.yil, g.ay), kanal<Record<string, unknown>>(c, "beyanname:muhsgk", g.firmaId, g.yil, g.ay)]);
      return { aphb, muhsgk: muh };
    },
  }),
  sgk_tehlike_sinifi_prim_orani: arac({
    modul: MODUL, etiket: "KVSK oran bilgisi", sayfa: "parametreler",
    girdi: z.object({ yil, ay }),
    aciklama: "Kısa vadeli sigorta kolları ve işveren/işçi prim oranı dağılımını verir.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, normal: { isciSgk: p.gruplar.NORMAL!.isciSgk.toFixed(4), isciIssizlik: p.gruplar.NORMAL!.isciIssizlik.toFixed(4), isverenSgk: p.gruplar.NORMAL!.isverenSgk.toFixed(4), isverenIssizlik: p.gruplar.NORMAL!.isverenIssizlik.toFixed(4) }, acikNot: "AÇIK: KVSK (kısa vade) oranı 2024/09 sonrası %2,25 esas alınmıştır." };
    },
  }),
  sgk_belge_turu_dogrula: arac({
    modul: MODUL, etiket: "SGK belge türü rehberi", sayfa: "beyanname",
    girdi: z.object({ grup: z.enum(["NORMAL", "EMEKLİ", "ÇIRAK", "KAPICI", "ENGELLİ"]) }),
    aciklama: "Personel grubuna göre sık kullanılan SGK belge türü kodunu ve kısa açıklamasını verir.",
    async yurut(_c, g) {
      const map: Record<string, { kod: string; ad: string }> = {
        NORMAL: { kod: "01", ad: "Hizmet akdi ile tüm sigorta kollarına tabi çalışanlar" },
        ENGELLİ: { kod: "01", ad: "Tüm sigorta kollarına tabi (kanun no 14857 ile)" },
        EMEKLİ: { kod: "02", ad: "Sosyal Güvenlik Destek Primine (SGDP) tabi çalışanlar" },
        ÇIRAK: { kod: "07", ad: "Çırak / 3308 aday çırak" },
        KAPICI: { kod: "01", ad: "Konut kapıcısı (GV/DV muaf)" },
      };
      return { grup: g.grup, ...map[g.grup] };
    },
  }),
  sgk_nakil_devir_kontrol: arac({
    modul: MODUL, etiket: "Nakil / çıkış kodu 16 kontrol", sayfa: "kisiler",
    girdi: z.object({ eskiCikisTarihi: tarih, yeniGirisTarihi: tarih }),
    aciklama: "Grup içi nakilde (kod 16) gün boşluğu veya çakışma olup olmadığını denetler.",
    async yurut(_c, g) {
      const e = new Date(`${g.eskiCikisTarihi}T12:00:00Z`).getTime();
      const y = new Date(`${g.yeniGirisTarihi}T12:00:00Z`).getTime();
      const farkGun = Math.round((y - e) / 86_400_000);
      return { eskiCikisTarihi: g.eskiCikisTarihi, yeniGirisTarihi: g.yeniGirisTarihi, gunFarki: farkGun, durum: farkGun === 1 ? "Kesintisiz nakil (uygun)" : farkGun <= 0 ? "Çakışma var" : `${farkGun - 1} gün boşluk var` };
    },
  }),
  sgk_emeklilik_prim_gun_hesapla: arac({
    modul: MODUL, etiket: "Eksik emeklilik prim günü", sayfa: "personel",
    girdi: z.object({ mevcutGun: z.number().int().min(0), hedefGun: z.number().int().min(1).default(7200) }),
    aciklama: "Kalan prim gününü ve tam çalışmada gereken ay/yıl süresini hesaplar.",
    async yurut(_c, g) {
      const kalan = Math.max(0, g.hedefGun - g.mevcutGun);
      return { mevcutGun: g.mevcutGun, hedefGun: g.hedefGun, kalanGun: kalan, kalanAy: Math.ceil(kalan / 30), kalanYil: r2(D(kalan).div(360)).toFixed(2) };
    },
  }),
  sgk_borclanma_gun_tutar: arac({
    modul: MODUL, etiket: "SGK borçlanma maliyeti", sayfa: "parametreler",
    girdi: z.object({ yil, ay, gunSayisi: z.number().int().min(1).max(2000), tur: z.enum(["dogum", "askerlik_diger"]).default("dogum"), carpan: z.number().min(1).max(7.5).default(1) }),
    aciklama: "7566 s. K. (01.01.2026) uyarınca doğum borçlanmasını %32, askerlik ve diğer hizmet borçlanmalarını %45 üzerinden hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const oran = g.tur === "dogum" ? "0.32" : "0.45";
      const gunluk = p.sgkTaban.div(30).mul(g.carpan).mul(oran);
      return { tur: g.tur, oran, gunlukBorclanma: r2(gunluk).toFixed(2), gunSayisi: g.gunSayisi, toplamTahmini: r2(gunluk.mul(g.gunSayisi)).toFixed(2), acikNot: "AÇIK: 7566 s. K. (01.01.2026) ile yalnız doğum borçlanması %32, askerlik ve diğer hizmet borçlanmaları %45 olmuştur." };
    },
  }),
  sgk_ucretsiz_izin_etkisi: arac({
    modul: MODUL, etiket: "Ücretsiz izin SGK etkisi", sayfa: "izin",
    girdi: z.object({ yil, ay, aylikNetUcret: tutar, ucretsizIzinGunu: z.number().int().min(0).max(30) }),
    aciklama: "Ücretsiz iznin prim günü, net ücret ve işveren maliyetine etkisini TS motoruyla karşılaştırır.",
    async yurut(_c, g) {
      const tam = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, primGunu: 30 });
      const eksik = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret, primGunu: 30 - g.ucretsizIzinGunu });
      return { tamNet: tam.netOdenecek.toFixed(2), eksikGunNet: eksik.netOdenecek.toFixed(2), netFark: r2(tam.netOdenecek.minus(eksik.netOdenecek)).toFixed(2), maliyetFark: r2(tam.toplamMaliyet.minus(eksik.toplamMaliyet)).toFixed(2) };
    },
  }),
  sgk_ay_ortasi_giris_gun: arac({
    modul: MODUL, etiket: "Ay ortası giriş prim günü", sayfa: "puantaj",
    girdi: z.object({ girisTarihi: tarih }),
    aciklama: "SGK parmak hesabı kuralına göre ay ortasında işe giren kişinin prim gününü hesaplar.",
    async yurut(_c, g) {
      const [y, a, gun] = g.girisTarihi.split("-").map(Number) as [number, number, number];
      const aySonu = new Date(Date.UTC(y, a, 0)).getUTCDate();
      const primGun = gun === 1 ? 30 : Math.min(30, aySonu - gun + 1);
      return { girisTarihi: g.girisTarihi, aySonuGunu: aySonu, sgkPrimGunu: primGun, kural: gun === 1 ? "Ayın 1'inde giriş = tam ay 30 gün" : "Ayın gerçek gün sayısı - giriş günü + 1 (en çok 30)" };
    },
  }),
  sgk_ay_ortasi_cikis_gun: arac({
    modul: MODUL, etiket: "Ay ortası çıkış prim günü", sayfa: "puantaj",
    girdi: z.object({ cikisTarihi: tarih }),
    aciklama: "Ay ortasında işten çıkan kişinin SGK prim gününü parmak hesabıyla verir.",
    async yurut(_c, g) {
      const gun = Number(g.cikisTarihi.split("-")[2]);
      return { cikisTarihi: g.cikisTarihi, sgkPrimGunu: Math.min(30, gun), kural: "Çıkış günü kadar (tam ay çalışmada 30)" };
    },
  }),
  sgk_31_ceken_ay_kurali: arac({
    modul: MODUL, etiket: "31 çeken ay kuralı", sayfa: "puantaj",
    girdi: z.object({ calisilanGun: z.number().int().min(0).max(31), eksikGun: z.number().int().min(0).max(31) }),
    aciklama: "31 çeken aylarda parmak hesabına göre eksik ve prim günü kontrolü yapar.",
    async yurut(_c, g) {
      const parmak = Math.min(30, Math.max(0, 31 - g.eksikGun));
      return { calisilanGun: g.calisilanGun, eksikGun: g.eksikGun, sgkPrimGunu: parmak, kural: "Eksik gün varsa 31'den düşülür; sonuç 30'u geçmez." };
    },
  }),
  sgk_subat_ayi_30gun_kurali: arac({
    modul: MODUL, etiket: "Şubat ayı 28/29-30 kuralı", sayfa: "puantaj",
    girdi: z.object({ yil, eksikGun: z.number().int().min(0).max(29) }),
    aciklama: "Şubat ayında tam çalışma (30 gün) ve eksik gün hâlinde SGK parmak hesabını verir.",
    async yurut(_c, g) {
      const subat = new Date(Date.UTC(g.yil, 2, 0)).getUTCDate();
      const prim = g.eksikGun === 0 ? 30 : Math.max(0, subat - g.eksikGun);
      return { yil: g.yil, subatGunu: subat, eksikGun: g.eksikGun, sgkPrimGunu: prim };
    },
  }),
  sgk_istirahat_calismamazlik_kontrol: arac({
    modul: MODUL, etiket: "Rapor çalışamazlık onay kontrolü", sayfa: "sgkRapor",
    girdi: z.object({ firmaId: firma, yil, ay }),
    aciklama: "SGK Raporlu Günler ekranındaki kayıtları okuyarak bekleyen/eşleşmeyen raporları özetler.",
    yurut: (c, g) => kanal(c, "sgkrapor:liste", g.firmaId, g.yil, g.ay),
  }),
  sgk_isveren_hisse_dagilimi: arac({
    modul: MODUL, etiket: "İşveren SGK hisse kırılımı", sayfa: "bordro",
    girdi: z.object({ yil, ay, brutUcret: tutar, istisnaOrani: z.enum(["0", "0.02", "0.05"]).default("0.02") }),
    aciklama: "İşveren SGK ve işsizlik paylarını, teşvik indirimi öncesi ve sonrası olarak ayrı ayrı döker.",
    async yurut(_c, g) {
      const { p, matrah } = sgkTabanTavan(g.yil, g.ay, g.brutUcret, 30);
      const brutIsveren = r2(matrah.mul(p.gruplar.NORMAL!.isverenSgk));
      const indirim = r2(matrah.mul(g.istisnaOrani));
      const issizlik = r2(matrah.mul(p.gruplar.NORMAL!.isverenIssizlik));
      return { sgkMatrah: matrah.toFixed(2), brutIsverenSgk: brutIsveren.toFixed(2), istisnaIndirimi: indirim.toFixed(2), netIsverenSgk: r2(brutIsveren.minus(indirim)).toFixed(2), isverenIssizlik: issizlik.toFixed(2), toplamIsverenPayi: r2(brutIsveren.minus(indirim).plus(issizlik)).toFixed(2) };
    },
  }),
  sgk_yemek_yol_spek_istisna: arac({
    modul: MODUL, etiket: "Yemek/yol SGK istisna hesabı", sayfa: "yhMultinet",
    girdi: z.object({ yil, ay, tur: z.enum(["yemek", "yol"]), gunlukTutar: tutar, gunSayisi: z.number().int().min(1).max(31).default(22) }),
    aciklama: "Yemek veya yol yardımının günlük/aylık SGK istisna tutarını ve aşan prime tabi kısmı hesaplar.",
    async yurut(_c, g) {
      const motorTur = g.tur === "yemek" ? "YEMEK" : "YOL";
      const lim = istisnaLimiti(motorTur, g.yil, g.ay, { isGunu: g.gunSayisi });
      const aylikToplam = r2(D(g.gunlukTutar).mul(g.gunSayisi));
      const istisna = lim.sgk ? r2(lim.sgk) : D(0);
      const gunlukLimit = g.gunSayisi > 0 ? r2(istisna.div(g.gunSayisi)) : D(0);
      const asan = lim.sgk ? r2(aylikToplam.gt(istisna) ? aylikToplam.minus(istisna) : 0) : null;
      return {
        tur: g.tur,
        gunlukLimit: lim.sgk ? gunlukLimit.toFixed(2) : null,
        aylikToplam: aylikToplam.toFixed(2),
        sgkIstisna: lim.sgk ? istisna.toFixed(2) : null,
        sgkTabiKisim: asan ? asan.toFixed(2) : null,
        acikNot: lim.sgk ? undefined : "AÇIK: Yol yardımında toplu taşıma kartı/bileti için SGK istisnası ayrı değerlendirilir; parametrelerde sabit günlük SGK limiti yoktur.",
      };
    },
  }),
  sgk_ipc_risk_hesapla: arac({
    modul: MODUL, etiket: "SGK İPC risk tahmini", sayfa: "beyanname",
    girdi: z.object({ yil, ay, ihlalTuru: z.enum(["gec_ise_giris", "gec_cikis", "gec_bildirge", "defter_eksik"]), kisiSayisi: z.number().int().min(1).default(1) }),
    aciklama: "5510 m.102 kapsamındaki genel idari para cezası katsayılarını brüt asgari ücret üzerinden kabaca tahmin eder.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const katsayi: Record<string, string> = { gec_ise_giris: "1", gec_cikis: "0.1", gec_bildirge: "0.2", defter_eksik: "12" };
      const birim = r2(p.asgariBrut.mul(katsayi[g.ihlalTuru]!));
      return { ihlalTuru: g.ihlalTuru, asgariBrut: p.asgariBrut.toFixed(2), tahminiBirimCeza: birim.toFixed(2), toplamTahmin: r2(birim.mul(g.kisiSayisi)).toFixed(2), acikNot: "AÇIK: İPC katları, kendiliğinden bildirim ve 15 gün %25 peşin ödeme indirimi SGK kararında netleşir." };
    },
  }),
};

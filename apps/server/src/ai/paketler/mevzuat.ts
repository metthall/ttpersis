/**
 * Mevzuat & Kural Rehberi araç paketi (24 araç).
 * Yerel bilgi tabanı: yasal kesinlik gerektiren gri noktalara açıkça `AÇIK` notu düşülür.
 */
import { D, KIDEM_TAVANI, PARAMETRE_SETLERI, parametre, r2 } from "@bordro/motor";
import { z } from "zod";
import { arac, ay, tarih, tutar, yil, type Arac } from "../arac-ortak.js";
import { EKSIK_GUN_SOZLUGU } from "./sgk.js";

const MODUL = "Mevzuat Rehberi";

interface Madde { kanun: string; madde: string; baslik: string; ozet: string; acik?: string }
const MEVZUAT_DB: Madde[] = [
  { kanun: "4857", madde: "m.5", baslik: "Eşit davranma ilkesi", ozet: "İş ilişkisinde dil, ırk, cinsiyet, engellilik vb. nedenlerle ayrım yapılamaz; aykırılık hâlinde 4 aya kadar tazminat." },
  { kanun: "4857", madde: "m.11", baslik: "Belirli/belirsiz süreli iş sözleşmesi", ozet: "Esaslı neden olmadıkça belirli süreli sözleşme birden fazla üst üste yapılamaz; yapılırsa belirsiz süreli sayılır." },
  { kanun: "4857", madde: "m.15", baslik: "Deneme süresi", ozet: "En çok 2 ay; toplu iş sözleşmesiyle 4 aya kadar uzatılabilir. Bildirimsiz ve tazminatsız fesih hakkı vardır." },
  { kanun: "4857", madde: "m.17", baslik: "Süreli fesih / İhbar", ozet: "<6 ay: 2 hafta, 6–18 ay: 4 hafta, 18–36 ay: 6 hafta, 36+ ay: 8 hafta ihbar öneli." },
  { kanun: "4857", madde: "m.21", baslik: "İşe iade", ozet: "Geçersiz fesihte 4 aya kadar boşta geçen süre ücreti ve 4–8 ay arası işe başlatmama tazminatı." },
  { kanun: "4857", madde: "m.27", baslik: "Yeni iş arama izni", ozet: "İhbar önelinde günde en az 2 saat ücretli yeni iş arama izni verilir." },
  { kanun: "4857", madde: "m.29", baslik: "Toplu işçi çıkarma", ozet: "20–100 çalışanda 10, 101–300 çalışanda %10, 301+ çalışanda 30 kişi ve üzeri çıkış 30 gün önceden bildirilir." },
  { kanun: "4857", madde: "m.30", baslik: "Engelli çalıştırma zorunluluğu", ozet: "50 veya daha fazla işçi çalıştıran özel sektör işyerlerinde %3 engelli kontenjanı zorunludur." },
  { kanun: "4857", madde: "m.41", baslik: "Fazla çalışma", ozet: "Haftalık 45 saati aşan çalışma %50 zamlıdır; yılda toplam 270 saati geçemez. İsteğe bağlı serbest zaman 1,5 saat/saat." },
  { kanun: "4857", madde: "m.47", baslik: "Genel tatil ücreti", ozet: "Ulusal bayram ve genel tatil günlerinde çalışılırsa her gün için ayrıca 1 günlük ücret ödenir.", acik: "AÇIK: Program mesai ekranında saat bazlı orantı uygular." },
  { kanun: "4857", madde: "m.53", baslik: "Yıllık ücretli izin", ozet: "1–5 yıl: 14 gün, 5–15 yıl: 20 gün, 15+ yıl: 26 gün. 18 ve altı ile 50 ve üstü en az 20 gün." },
  { kanun: "4857", madde: "m.56", baslik: "Yıllık izin bölünmesi", ozet: "Tarafların anlaşmasıyla bir bölüm 10 günden aşağı olmamak üzere bölümler hâlinde kullanılabilir." },
  { kanun: "4857", madde: "m.63", baslik: "Çalışma süresi ve denkleştirme", ozet: "Haftalık normal çalışma en çok 45 saattir. 2 aylık (TİS ile 4 ay) denkleştirme yapılabilir." },
  { kanun: "4857", madde: "m.68", baslik: "Ara dinlenmesi", ozet: "4 saate kadar 15 dk, 4–7,5 saat 30 dk, 7,5 saat üstü 60 dk." },
  { kanun: "4857", madde: "m.69", baslik: "Gece çalışması", ozet: "20:00–06:00 dönemi; kural olarak 7,5 saati geçemez." },
  { kanun: "4857", madde: "m.74", baslik: "Analık hâlinde çalışma ve süt izni", ozet: "01.05.2026 (7578 s. K.) sonrası doğum öncesi 8 (çoğul 10) + sonrası 16 = 24 hafta (çoğul 26 hafta) izin; 1 yaş altı çocuk için günde 1,5 saat süt izni." },
  { kanun: "5510", madde: "m.8", baslik: "İşe giriş bildirgesi", ozet: "Genel kural en geç çalışmaya başlamadan 1 gün önce SGK'ya bildirilir." },
  { kanun: "5510", madde: "m.9", baslik: "İşten ayrılış bildirgesi", ozet: "Ayrılışı takip eden 10 gün içinde SGK'ya bildirilir." },
  { kanun: "5510", madde: "m.80", baslik: "Prime esas kazanç (SPEK)", ozet: "Ücret dışı prim/ikramiye tavan aşımı izleyen 2 aya devreder; ayni yardımlar prime tabi değildir." },
  { kanun: "5510", madde: "m.81", baslik: "Prim oranları ve 5510 indirimi", ozet: "İşçi %14 SGK + %1 işsizlik; işveren kısa vade dahil SGK + %2 işsizlik; şartlı %2/%5 Hazine indirimi." },
  { kanun: "5510", madde: "m.102", baslik: "İdari para cezaları", ozet: "Bildirge, kayıt ve belge yükümlülüklerinin ihlalinde brüt asgari ücret katlarıyla ceza uygulanır." },
  { kanun: "193", madde: "m.23/8", baslik: "Yemek bedeli istisnası", ozet: "Günlük belirlenen tutara kadar yemek kartı/bedeli GV'den müstesnadır." },
  { kanun: "193", madde: "m.23/10", baslik: "Yol bedeli istisnası", ozet: "Toplu taşıma kartı/bileti ödemeleri günlük sınıra kadar GV'den müstesnadır." },
  { kanun: "193", madde: "m.23/16", baslik: "Kreş desteği istisnası", ozet: "Kadın çalışana ödenen kreş desteği asgari brütün %50'sine kadar GV'den müstesnadır." },
  { kanun: "193", madde: "m.23/18", baslik: "Asgari ücret GV istisnası", ozet: "Tüm ücretlilerin asgari ücrete isabet eden GV matrahı istisnadır." },
  { kanun: "193", madde: "m.63/3", baslik: "Şahıs sigorta indirimi", ozet: "Özel sağlık/TSS/hayat primleri brüt ücretin %15'ini ve asgari brütü aşmamak kaydıyla GV matrahından düşülür." },
  { kanun: "193", madde: "m.103", baslik: "Gelir vergisi dilimleri", ozet: "Artan oranlı %15, %20, %27, %35 ve %40 dilimleri yıllık kümülatif matraha göre uygulanır." },
  { kanun: "488", madde: "m.1/Ek", baslik: "Damga vergisi", ozet: "Ücret bordrosunda binde 7,59 oranı asgari brütü aşan kısma uygulanır." },
  { kanun: "4447", madde: "m.50", baslik: "İşsizlik ödeneği", ozet: "Son 120 gün hizmet akdi + son 3 yılda 600/900/1080 gün prime göre 180/240/300 gün ödenek." },
  { kanun: "6331", madde: "m.15", baslik: "Sağlık gözetimi", ozet: "Tehlike sınıfına göre periyodik muayeneler: az tehlikeli 5, tehlikeli 3, çok tehlikeli 1 yıl." },
  { kanun: "6331", madde: "m.17", baslik: "İSG eğitimleri", ozet: "Tekrar süreleri: az tehlikeli 3 yıl (8 saat), tehlikeli 2 yıl (12 saat), çok tehlikeli 1 yıl (16 saat)." },
  { kanun: "6698", madde: "m.4-12", baslik: "KVKK ilkeleri ve güvenlik", ozet: "Amaçla sınırlı, ölçülü işleme; açık rıza/hukuki sebep; TC/IBAN/sağlık gibi hassas verilerde teknik tedbir." },
];

const CIKIS_KODLARI: Record<string, { ad: string; kidem: boolean; ihbar: boolean; issizlik: boolean }> = {
  "01": { ad: "Deneme süreli iş sözleşmesinin işverence feshi", kidem: false, ihbar: false, issizlik: false },
  "02": { ad: "Deneme süreli iş sözleşmesinin işçi tarafından feshi", kidem: false, ihbar: false, issizlik: false },
  "03": { ad: "Belirsiz süreli iş sözleşmesinin işçi tarafından feshi (istifa)", kidem: false, ihbar: false, issizlik: false },
  "04": { ad: "Belirsiz süreli iş sözleşmesinin işveren tarafından haklı sebep bildirilmeden feshi", kidem: true, ihbar: true, issizlik: true },
  "05": { ad: "Belirli süreli iş sözleşmesinin sona ermesi", kidem: false, ihbar: false, issizlik: true },
  "08": { ad: "Emeklilik (yaşlılık) veya toptan ödeme nedeniyle", kidem: true, ihbar: false, issizlik: false },
  "10": { ad: "Ölüm", kidem: true, ihbar: false, issizlik: false },
  "12": { ad: "Askerlik", kidem: true, ihbar: false, issizlik: false },
  "13": { ad: "Kadın işçinin evlenmesi", kidem: true, ihbar: false, issizlik: false },
  "14": { ad: "Emeklilik için yaş dışında diğer şartların tamamlanması", kidem: true, ihbar: false, issizlik: false },
  "16": { ad: "Sözleşme sona ermeden sigortalının aynı işverene ait diğer işyerine nakli", kidem: false, ihbar: false, issizlik: false },
  "17": { ad: "İşyerinin kapanması", kidem: true, ihbar: true, issizlik: true },
  "22": { ad: "Diğer nedenler", kidem: false, ihbar: false, issizlik: false },
  "24": { ad: "İşçi tarafından sağlık nedeniyle fesih", kidem: true, ihbar: false, issizlik: true },
  "25": { ad: "İşçi tarafından ahlak ve iyiniyet kurallarına aykırılık nedeniyle fesih", kidem: true, ihbar: false, issizlik: true },
  "34": { ad: "İşyerinin devri, işin veya işyerinin niteliğinin değişmesi nedeniyle fesih", kidem: true, ihbar: false, issizlik: true },
  "42": { ad: "4857 m.25/II-a (yanıltma)", kidem: false, ihbar: false, issizlik: false },
  "46": { ad: "4857 m.25/II-e (güveni kötüye kullanma)", kidem: false, ihbar: false, issizlik: false },
  "49": { ad: "4857 m.25/II-g (devamsızlık)", kidem: false, ihbar: false, issizlik: false },
};

const kanunAra = (kanun: string, sorgu: string) => {
  const q = sorgu.toLocaleLowerCase("tr").trim();
  return MEVZUAT_DB.filter((m) => (kanun === "*" || m.kanun === kanun) && (!q || `${m.madde} ${m.baslik} ${m.ozet}`.toLocaleLowerCase("tr").includes(q)));
};

const RESMI_TATILLER = (y: number) => [
  { tarih: `${y}-01-01`, ad: "Yılbaşı", gun: 1 },
  { tarih: `${y}-04-23`, ad: "Ulusal Egemenlik ve Çocuk Bayramı", gun: 1 },
  { tarih: `${y}-05-01`, ad: "Emek ve Dayanışma Günü", gun: 1 },
  { tarih: `${y}-05-19`, ad: "Atatürk'ü Anma, Gençlik ve Spor Bayramı", gun: 1 },
  { tarih: `${y}-07-15`, ad: "Demokrasi ve Millî Birlik Günü", gun: 1 },
  { tarih: `${y}-08-30`, ad: "Zafer Bayramı", gun: 1 },
  { tarih: `${y}-10-28`, ad: "Cumhuriyet Bayramı Arifesi", gun: 0.5 },
  { tarih: `${y}-10-29`, ad: "Cumhuriyet Bayramı", gun: 1 },
];

export const MEVZUAT_ARACLARI: Record<string, Arac> = {
  mevzuat_4857_ara: arac({ modul: MODUL, etiket: "4857 İş Kanunu ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "4857 sayılı İş Kanunu özet maddelerinde arama yapar.", async yurut(_c, g) { return kanunAra("4857", g.sorgu); } }),
  mevzuat_5510_ara: arac({ modul: MODUL, etiket: "5510 SGK Kanunu ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "5510 sayılı SGK Kanunu özet maddelerinde arama yapar.", async yurut(_c, g) { return kanunAra("5510", g.sorgu); } }),
  mevzuat_193_gvk_ara: arac({ modul: MODUL, etiket: "193 GVK ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "193 sayılı Gelir Vergisi Kanunu ücret/istisna maddelerinde arama yapar.", async yurut(_c, g) { return kanunAra("193", g.sorgu); } }),
  mevzuat_488_damga_ara: arac({ modul: MODUL, etiket: "488 Damga Vergisi ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "488 sayılı Damga Vergisi Kanunu özetini getirir.", async yurut(_c, g) { return kanunAra("488", g.sorgu); } }),
  mevzuat_4447_issizlik_ara: arac({ modul: MODUL, etiket: "4447 İşsizlik Sigortası ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "4447 sayılı Kanun işsizlik ödeneği özetini getirir.", async yurut(_c, g) { return kanunAra("4447", g.sorgu); } }),
  mevzuat_6331_isg_ara: arac({ modul: MODUL, etiket: "6331 İSG Kanunu ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "6331 sayılı İş Sağlığı ve Güvenliği Kanunu özet maddelerini getirir.", async yurut(_c, g) { return kanunAra("6331", g.sorgu); } }),
  mevzuat_6698_kvkk_ara: arac({ modul: MODUL, etiket: "6698 KVKK ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().default("") }), aciklama: "6698 sayılı KVKK özet ilkelerini getirir.", async yurut(_c, g) { return kanunAra("6698", g.sorgu); } }),
  mevzuat_tum_kanunlarda_ara: arac({ modul: MODUL, etiket: "Tüm mevzuatta ara", sayfa: "yardim", girdi: z.object({ sorgu: z.string().min(1) }), aciklama: "4857, 5510, 193, 488, 4447, 6331 ve 6698 özet bilgi tabanında toplu arama yapar.", async yurut(_c, g) { return { sonuclar: kanunAra("*", g.sorgu), acikNot: "AÇIK: Özet rehberdir; bağlayıcı hukuki/mali görüş için güncel Resmî Gazete ve mali müşavir/hukukçu teyidi alınmalıdır." }; } }),
  mevzuat_cikis_kodu_tablosu: arac({ modul: MODUL, etiket: "SGK çıkış kodları tablosu", sayfa: "personel", girdi: z.object({}), aciklama: "Sık kullanılan SGK işten çıkış kodlarının kıdem, ihbar ve işsizlik ödeneği hakkı özetini döner.", async yurut() { return CIKIS_KODLARI; } }),
  mevzuat_cikis_kodu_detay: arac({
    modul: MODUL, etiket: "Çıkış kodu detayı", sayfa: "personel", girdi: z.object({ kod: z.string().min(1).max(4) }),
    aciklama: "Belirli bir SGK çıkış kodunun kıdem, ihbar ve işsizlik hakkını verir.",
    async yurut(_c, g) {
      const k = g.kod.padStart(2, "0");
      return CIKIS_KODLARI[k] ? { kod: k, ...CIKIS_KODLARI[k], acikNot: "AÇIK: Somut olay ve fesih yazısı hukuken ayrıca değerlendirilir." } : { kod: k, bulunamadi: true };
    },
  }),
  mevzuat_eksik_gun_kodlari: arac({ modul: MODUL, etiket: "SGK eksik gün kodları", sayfa: "eksikGun", girdi: z.object({}), aciklama: "Tüm SGK eksik gün kodlarını ve zorunlu belge özetlerini listeler.", async yurut() { return EKSIK_GUN_SOZLUGU; } }),
  mevzuat_eksik_gun_belge_rehberi: arac({
    modul: MODUL, etiket: "Eksik gün belge rehberi", sayfa: "eksikGun", girdi: z.object({ kod: z.string() }),
    aciklama: "Seçilen eksik gün kodunun saklanması gereken kanıtlayıcı belgelerini açıklar.",
    async yurut(_c, g) { const k = g.kod.padStart(2, "0"); return EKSIK_GUN_SOZLUGU[k] ?? { kod: k, bulunamadi: true }; },
  }),
  mevzuat_issizlik_odenegi_hesapla: arac({
    modul: MODUL, etiket: "İşsizlik ödeneği tahmini", sayfa: "tazminat",
    girdi: z.object({ yil, ay, son4AyOrtBrut: tutar, son3YilPrimGunu: z.number().int().min(0).max(1095) }),
    aciklama: "4447 m.50 uyarınca işsizlik ödeneği süresini (180/240/300 gün) ve tahmini aylık tutarı hesaplar.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const gun = g.son3YilPrimGunu >= 1080 ? 300 : g.son3YilPrimGunu >= 900 ? 240 : g.son3YilPrimGunu >= 600 ? 180 : 0;
      const ham = D(g.son4AyOrtBrut).mul("0.40");
      const tavan = p.asgariBrut.mul("0.80");
      const brutOdenek = ham.gt(tavan) ? tavan : ham;
      const netOdenek = r2(brutOdenek.mul(D(1).minus(p.damgaOrani)));
      return { hakEdilenGun: gun, aylikBrutTahmin: r2(brutOdenek).toFixed(2), aylikNetTahmin: netOdenek.toFixed(2), acikNot: "AÇIK: Son 120 gün hizmet akdine tabi çalışma şartı ayrıca gerekir." };
    },
  }),
  mevzuat_resmi_tatiller: arac({
    modul: MODUL, etiket: "Sabit resmî tatiller", sayfa: "ofisTakvim", girdi: z.object({ yil }),
    aciklama: "Verilen yılın sabit resmî tatil günlerini listeler (dini bayramlar her yıl değiştiğinden AÇIK notludur).",
    async yurut(_c, g) { return { yil: g.yil, sabitTatiller: RESMI_TATILLER(g.yil), acikNot: "AÇIK: Ramazan ve Kurban Bayramı tarihleri Diyanet takviminden kontrol edilmelidir." }; },
  }),
  mevzuat_is_gunu_hesapla: arac({
    modul: MODUL, etiket: "İki tarih arası iş günü", sayfa: "ofisTakvim", girdi: z.object({ baslangic: tarih, bitis: tarih, cumartesiIsGunu: z.boolean().default(true) }),
    aciklama: "İki tarih arasındaki hafta sonu ve sabit resmî tatiller hariç iş günü sayısını hesaplar.",
    async yurut(_c, g) {
      const bas = new Date(`${g.baslangic}T12:00:00Z`), bit = new Date(`${g.bitis}T12:00:00Z`);
      const tatilSet = new Set(RESMI_TATILLER(bas.getUTCFullYear()).filter((t) => t.gun === 1).map((t) => t.tarih));
      if (bit.getUTCFullYear() !== bas.getUTCFullYear()) for (const t of RESMI_TATILLER(bit.getUTCFullYear())) if (t.gun === 1) tatilSet.add(t.tarih);
      let isGunu = 0, toplam = 0;
      for (const d = new Date(bas); d <= bit; d.setUTCDate(d.getUTCDate() + 1)) {
        toplam++;
        const gun = d.getUTCDay(), iso = d.toISOString().slice(0, 10);
        if (gun !== 0 && (g.cumartesiIsGunu || gun !== 6) && !tatilSet.has(iso)) isGunu++;
      }
      return { toplamTakvimGunu: toplam, isGunu, cumartesiIsGunu: g.cumartesiIsGunu };
    },
  }),
  mevzuat_arife_yarim_gun_takvimi: arac({
    modul: MODUL, etiket: "Arife yarım gün kuralı", sayfa: "mesai", girdi: z.object({ yil }),
    aciklama: "28 Ekim ve dini bayram arifelerinde 13:00 sonrası yarım gün tatil kuralını açıklar.",
    async yurut(_c, g) { return { sabitArife: `${g.yil}-10-28 (13:00 sonrası yarım gün)`, kural: "13:00 sonrası yapılan çalışma UBGT sayılır.", acikNot: "AÇIK: Program mesai ekranı arife yarım gününü otomatik ayırmaz." }; },
  }),
  mevzuat_saklama_sureleri: arac({
    modul: MODUL, etiket: "Yasal belge saklama süreleri", sayfa: "belge", girdi: z.object({}),
    aciklama: "Bordro, SGK, vergi ve İSG belgelerinin genel yasal saklama süreleri tablosunu döner.",
    async yurut() {
      return [
        { belge: "SGK belgeleri ve ücret bordroları", sure: "10 yıl", dayanak: "5510 m.86" },
        { belge: "Vergi defter ve belgeleri", sure: "5 yıl", dayanak: "213 VUK m.253" },
        { belge: "Türk Ticaret Kanunu defterleri", sure: "10 yıl", dayanak: "6102 TTK m.82" },
        { belge: "İSG kişisel sağlık dosyaları", sure: "15 yıl (işten ayrıldıktan sonra)", dayanak: "6331 Yönetmelik" },
      ];
    },
  }),
  mevzuat_zorunlu_engelli_kontenjan: arac({
    modul: MODUL, etiket: "Engelli kontenjan hesabı (4857 m.30)", sayfa: "personel", girdi: z.object({ calisanSayisi: z.number().int().min(0), mevcutEngelli: z.number().int().min(0).default(0) }),
    aciklama: "50+ çalışanlı işyerinde %3 zorunlu engelli kontenjanını ve açık/fazla sayıyı hesaplar.",
    async yurut(_c, g) {
      const zorunlu = g.calisanSayisi >= 50 ? Math.round(g.calisanSayisi * 0.03) : 0;
      return { calisanSayisi: g.calisanSayisi, zorunluKontenjan: zorunlu, mevcutEngelli: g.mevcutEngelli, fark: g.mevcutEngelli - zorunlu };
    },
  }),
  mevzuat_isg_sure_hesapla: arac({
    modul: MODUL, etiket: "İSG eğitim ve muayene periyodu", sayfa: "personel", girdi: z.object({ sinif: z.enum(["az_tehlikeli", "tehlikeli", "cok_tehlikeli"]) }),
    aciklama: "Tehlike sınıfına göre İSG periyodik muayene ve eğitim yenileme sürelerini verir.",
    async yurut(_c, g) {
      const m = { az_tehlikeli: { muayeneYil: 5, egitimYil: 3, egitimSaat: 8 }, tehlikeli: { muayeneYil: 3, egitimYil: 2, egitimSaat: 12 }, cok_tehlikeli: { muayeneYil: 1, egitimYil: 1, egitimSaat: 16 } };
      return { sinif: g.sinif, ...m[g.sinif] };
    },
  }),
  mevzuat_kvkk_kontrol_listesi: arac({
    modul: MODUL, etiket: "KVKK İK kontrol listesi", sayfa: "belge", girdi: z.object({}),
    aciklama: "İK ve bordro süreçleri için temel 6698 sayılı KVKK uyum kontrol maddelerini döner.",
    async yurut() {
      return ["Aydınlatma metni (işe girişte)", "Açık rıza gereken alanlar (sağlık, biyometrik, yurt dışı aktarım)", "VERBİS envanter güncelliği", "Saklama ve imha politikası", "Rol bazlı erişim ve şifreleme", "TC/IBAN yapay zekâ süzgeci"];
    },
  }),
  mevzuat_ipc_cetveli: arac({
    modul: MODUL, etiket: "İPC genel ceza özet tablosu", sayfa: "beyanname", girdi: z.object({ yil, ay }),
    aciklama: "Asgari brüt ücret üzerinden başlıca SGK ve İK idari para cezası katsayılarını özetler.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      return { asgariBrut: p.asgariBrut.toFixed(2), kalemler: [{ ihlal: "İşe giriş bildirgesi geç", kat: "1x", tutar: p.asgariBrut.toFixed(2) }, { ihlal: "İşten çıkış bildirgesi geç", kat: "0,1x", tutar: r2(p.asgariBrut.mul("0.1")).toFixed(2) }, { ihlal: "Engelli kontenjan açığı (kişi/ay)", kat: "sabit yıllık", tutar: "AÇIK: güncel yıllık tutar" }] };
    },
  }),
  mevzuat_asgari_ucret_gecmisi: arac({
    modul: MODUL, etiket: "Programdaki asgari ücret setleri", sayfa: "parametreler", girdi: z.object({}),
    aciklama: "TS bordro motorunda tanımlı tüm asgari ücret, SGK taban ve tavan setlerini listeler.",
    async yurut() { return PARAMETRE_SETLERI.map((s) => ({ baslangic: s.baslangic, asgariBrut: s.asgariBrut.toFixed(2), sgkTaban: s.sgkTaban.toFixed(2), sgkTavan: s.sgkTavan.toFixed(2) })); },
  }),
  mevzuat_kidem_tavani_gecmisi: arac({
    modul: MODUL, etiket: "Programdaki kıdem tavanları", sayfa: "parametreler", girdi: z.object({}),
    aciklama: "Motor parametrelerinde kayıtlı tüm dönemlik kıdem tazminatı tavanlarını listeler.",
    async yurut() { return KIDEM_TAVANI.map(([baslangic, tavan]) => ({ baslangic, tavan: tavan?.toFixed(2) ?? null })); },
  }),
  mevzuat_bordro_takvim_son_gunler: arac({
    modul: MODUL, etiket: "Aylık bordro/MuhSGK takvimi", sayfa: "ofisTakvim", girdi: z.object({ yil, ay: z.number().int().min(1).max(12) }),
    aciklama: "Seçili bordro ayı için MuhSGK beyanname ve SGK/vergi ödeme son gün hatırlatmalarını üretir.",
    async yurut(_c, g) {
      const sonYil = g.ay === 12 ? g.yil + 1 : g.yil;
      const sonAy = g.ay === 12 ? 1 : g.ay + 1;
      const aa = String(sonAy).padStart(2, "0");
      const sonGun = String(new Date(Date.UTC(sonYil, sonAy, 0)).getUTCDate()).padStart(2, "0");
      return { donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, muhsgkBeyanSonGun: `${sonYil}-${aa}-26`, sgkPrimOdemeSonGun: `${sonYil}-${aa}-${sonGun}`, acikNot: "AÇIK: 5510 s. K. gereği prim ödeme son günü takip eden ayın son günüdür; hafta sonu/resmî tatil veya GİB uzatmalarına göre değişebilir." };
    },
  }),
};

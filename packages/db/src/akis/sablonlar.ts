/** Hazır akışlar: "Şablonlar" sekmesinden taslak olarak açılır, kullanıcı düzenleyip yayımlar. */
import type { ModulKodu } from "./katalog.js";
import type { AkisCizimi, AkisDugumVerisi, KosulOp, Kosullar } from "./tipler.js";

export interface AkisSablonu { kod: string; ad: string; modul: ModulKodu; aciklama: string; cizim: AkisCizimi }

type D = [id: string, sutun: number, satir: number, tur: string, ayar: Record<string, unknown>, ek?: Partial<AkisDugumVerisi>];
const kosul = (...l: Array<[string, KosulOp, string?]>): Kosullar => ({ bagla: "ve", satirlar: l.map(([alan, op, deger]) => ({ alan, op, deger: deger ?? "" })) });
/** Bağ: "a>b" ya da çıkışlı "a.evet>b" */
const ciz = (dugumler: D[], baglar: string): AkisCizimi => ({
  nodes: dugumler.map(([id, x, y, tur, ayar, ek]) => ({ id, position: { x: x * 270, y: y * 130 }, data: { tur, ayar, ...ek } })),
  edges: baglar.trim().split(/\s+/).map((b) => { const [s, target] = b.split(">") as [string, string], [source, h] = s.split(".") as [string, string?]; return { id: `${s}-${target}`, source, target, sourceHandle: h ?? "cikis" }; }),
});

export const AKIS_SABLONLARI: AkisSablonu[] = [
  { kod: "ay-sonu", ad: "Ay sonu denetimi", modul: "bordro", aciklama: "Her ayın 28'inde eksik gün farklarını ve IBAN'ı eksik firmaları toplar, size tek görev açar.", cizim: ciz([
    ["t", 0, 1, "zaman", { siklik: "aylik", ayGunu: "28", saat: "09:00", tatil: "sonraki", kacan: "calis" }],
    ["e", 1, 0, "eksikGun", { firma: "kayit", donem: "bu", yalnizFark: true }], ["l1", 2, 0, "liste", { satir: "• {firma} {adSoyad}: puantajda {puantajEksik}, izinde {izinEksik} eksik gün" }, { ad: "Eksik gün listesi" }],
    ["o", 1, 2, "ayOzeti", { firma: "kayit", donem: "bu" }], ["f", 2, 2, "filtre", { kosullar: kosul(["ibanEksik", ">", "0"]) }], ["l2", 3, 2, "liste", { satir: "• {firma}: {ibanEksik} kişinin IBAN'ı eksik" }, { ad: "IBAN listesi" }],
    ["b", 4, 1, "birlestir", {}], ["l3", 5, 1, "liste", { satir: "{liste}" }, { ad: "Tek metin" }], ["g", 6, 1, "gorev", { metin: "Ay sonu denetimi", aciklama: "{liste}", gun: 2, onay: false }],
  ], "t>e t>o e>l1 o>f f>l2 l1>b l2>b b>l3 l3>g") },
  { kod: "yeni-personel", ad: "Yeni personel", modul: "personel", aciklama: "Giriş belgesini hazırlar, 45 yaş altına BES görevi açar, 50 gün sonra deneme süresini sorar.", cizim: ciz([
    ["t", 0, 1, "olay", { olay: "giris" }], ["b", 1, 0, "belge", { sablonId: null, onay: true, bekleme: true }, { ad: "Giriş belgesi" }],
    ["k", 1, 1, "kosul", { kosullar: kosul(["yas", "<", "45"]) }, { ad: "45 yaşından küçük mü" }], ["g", 2, 1, "gorev", { metin: "{adSoyad}: BES kaydı", gun: 30, onay: false }],
    ["w", 1, 2, "bekle", { bicim: "sure", miktar: 50, birim: "gun" }], ["p", 2, 2, "personelKarti", {}], ["f", 3, 2, "filtre", { kosullar: kosul(["istenCikis", "boş"]) }, { ad: "Hâlâ çalışıyor" }],
    ["s", 4, 2, "sor", { baslik: "{adSoyad} deneme süresini tamamlıyor. Devam mı?", metin: "İşe giriş: {iseGiris}. Deneme süresi 2 aydır.", secenekler: ["Devam", "Devam etmeyecek"] }], ["c", 5, 2, "gorev", { metin: "{adSoyad}: deneme süresi içinde çıkış işlemleri", gun: 3, onay: false }],
  ], "t>b t>k k.evet>g t>w w>p p>f f>s s.s1>c") },
  { kod: "cikis", ad: "İşten çıkış", modul: "personel", aciklama: "Kıdem varsa ödeme önerir, bildirge için 10 gün süreli görev açar.", cizim: ciz([
    ["t", 0, 1, "olay", { olay: "cikis" }], ["k", 1, 0, "kosul", { kosullar: kosul(["kidemHakki", "=", "EVET"]) }], ["o", 2, 0, "odeme", { metin: "{adSoyad} kıdem tazminatı", tutar: "kidemTutari", gun: 7, bekleme: true }],
    ["g", 1, 2, "gorev", { metin: "{adSoyad}: SGK işten ayrılış bildirgesi ({cikisTarihi})", gun: 10, onay: false }],
  ], "t>k k.evet>o t>g") },
  { kod: "kilit-eksik-gun", ad: "Ay kilitlenince eksik günlüler", modul: "bordro", aciklama: "Prim günü 30'dan az olanları tek uyarıda listeler.", cizim: ciz([
    ["t", 0, 0, "olay", { olay: "kilitKisi" }], ["f", 1, 0, "filtre", { kosullar: kosul(["primGunu", "<", "30"]) }], ["l", 2, 0, "liste", { satir: "• {adSoyad}: {primGunu} gün" }], ["u", 3, 0, "uyari", { metin: "{firma} {donem}: {kayitSayisi} kişinin prim günü eksik", aciklama: "{liste}" }],
  ], "t>f f>l l>u") },
  { kod: "bordro-degisim", ad: "Neti ücretinden çok sapanlar", modul: "bordro", aciklama: "Ay kilitlenince neti kartındaki ücretten belirgin sapanları listeler.", cizim: ciz([
    ["t", 0, 0, "olay", { olay: "kilitKisi" }], ["h", 1, 0, "hesapla", { alanlar: [{ ad: "sapma", tip: "sayi", formul: "YUVARLA(YÜZDE({net} - {ucret}; {ucret}); 0)" }] }], ["f", 2, 0, "filtre", { kosullar: { bagla: "veya", satirlar: [{ alan: "sapma", op: ">", deger: "30" }, { alan: "sapma", op: "<", deger: "-30" }] } }],
    ["l", 3, 0, "liste", { satir: "• {adSoyad}: ücret {ucret:TL}, net {net:TL} (%{sapma})" }], ["u", 4, 0, "uyari", { metin: "{firma} {donem}: neti ücretinden %30'dan çok sapan {kayitSayisi} kişi", aciklama: "{liste}" }],
  ], "t>h h>f f>l l>u") },
  { kod: "fazla-mesai", ad: "Fazla mesai sınırına yaklaşanlar", modul: "puantaj", aciklama: "Her pazartesi yıl içi fazla mesaisi 240 saati geçenleri bildirir (yıllık sınır 270 saat, 4857 m.41).", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "haftalik", gunler: [1], saat: "09:00", tatil: "sonraki", kacan: "calis" }], ["b", 1, 0, "bordrolar", { firma: "kayit", kimin: "hepsi", donem: "gecen" }], ["f", 2, 0, "filtre", { kosullar: kosul(["yilFmSaat", "≥", "240"]) }],
    ["s", 3, 0, "sirala", { alan: "yilFmSaat", yon: "azalan" }], ["l", 4, 0, "liste", { satir: "• {firma} {adSoyad}: {yilFmSaat} saat" }], ["u", 5, 0, "uyari", { metin: "Fazla mesaisi 240 saati geçen {kayitSayisi} kişi var", aciklama: "{liste}" }],
  ], "t>b b>f f>s s>l l>u") },
  { kod: "icra", ad: "İcra yazısı geldi", modul: "hukuk", aciklama: "Cevap süresi için görev açar.", cizim: ciz([
    ["t", 0, 0, "olay", { olay: "icra" }], ["g", 1, 0, "gorev", { metin: "{adSoyad}: {dosyaNo} icra yazısına cevap", aciklama: "Tür: {icraTuru}. Tebliğ: {tebligTarihi}. Borç: {borc:TL}", gun: 5, onay: false }],
  ], "t>g") },
  { kod: "icra-sure", ad: "İcra cevap süresi doluyor", modul: "hukuk", aciklama: "Cevap son tarihine 3 gün kala uyarır.", cizim: ciz([
    ["t", 0, 0, "yaklasan", { konu: "icraCevap", gun: 3, saat: "09:00" }], ["u", 1, 0, "uyari", { metin: "{adSoyad}: {dosyaNo} dosyasının cevap süresi {tarih} günü doluyor", aciklama: "{icraDairesi}" }],
  ], "t>u") },
  { kod: "rapor-izin", ad: "SGK raporu gelince izin öner", modul: "sgk", aciklama: "Rapor klasöründen okunan rapor için izin kaydı önerir; onaylayınca İzin & Avans'a yazılır.", cizim: ciz([
    ["t", 0, 0, "olay", { olay: "sgkRapor" }], ["f", 1, 0, "filtre", { kosullar: kosul(["izneAktarildi", "=", "HAYIR"], ["raporBitis", "dolu"]) }], ["i", 2, 0, "izinKaydi", { tur: "RAPOR", baslangic: "raporBaslangic", bitis: "raporBitis", aciklama: "SGK raporu", bekleme: true }],
  ], "t>f f>i") },
  { kod: "belge-geldi", ad: "Klasöre belge gelince haber ver", modul: "belge", aciklama: "Belge Okuyucu'nun izlediği klasöre dosya düşünce okunup okunmadığını bildirir.", cizim: ciz([
    ["t", 0, 0, "olay", { olay: "belgeGeldi" }], ["k", 1, 0, "kosul", { kosullar: kosul(["belgeDurumu", "=", "HAZIR"]) }],
    ["u", 2, 0, "uyari", { metin: "{dosya}: {satirSayisi} kayıt onayınızı bekliyor", aciklama: "{hedef}, şablon: {sablon}. Belge Okuyucu ekranından onaylayın." }], ["e", 2, 1, "uyari", { metin: "{dosya} elle bakılmayı bekliyor", aciklama: "{neden}" }],
  ], "t>k k.evet>u k.hayir>e") },
  { kod: "belge-eksik", ad: "Özlük belgesi eksik ya da eski", modul: "personel", aciklama: "Her ayın 1'inde sağlık raporu olmayan ya da 11 aydan eski olanları listeler.", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "aylik", ayGunu: "1", saat: "09:00", tatil: "sonraki", kacan: "calis" }], ["b", 1, 0, "belgeKontrol", { firma: "kayit", kimin: "hepsi", belge: "sağlık" }],
    ["h", 2, 0, "hesapla", { alanlar: [{ ad: "sorun", tip: "metin", formul: 'EĞER({belgeVar} = "HAYIR"; "yok"; EĞER(AY_FARKI({belgeTarihi}; BUGÜN()) >= 11; "eski"; ""))' }] }], ["f", 3, 0, "filtre", { kosullar: kosul(["sorun", "dolu"]) }],
    ["l", 4, 0, "liste", { satir: "• {firma} {adSoyad}: {sorun} {belgeTarihi}" }], ["u", 5, 0, "uyari", { metin: "{kayitSayisi} kişinin sağlık raporu eksik ya da eski", aciklama: "{liste}" }],
  ], "t>b b>h h>f f>l l>u") },
  { kod: "izin-biriken", ad: "Yıllık izni birikenler", modul: "izin", aciklama: "Her ayın 1'inde 28 günden çok izni kalanları listeler.", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "aylik", ayGunu: "1", saat: "09:00", tatil: "sonraki", kacan: "calis" }], ["b", 1, 0, "izinBakiyesi", { firma: "kayit", kimin: "hepsi" }], ["f", 2, 0, "filtre", { kosullar: kosul(["kalanGun", ">", "28"]) }], ["s", 3, 0, "sirala", { alan: "kalanGun", yon: "azalan" }],
    ["l", 4, 0, "liste", { satir: "• {firma} {adSoyad}: {kalanGun} gün" }], ["u", 5, 0, "uyari", { metin: "{kayitSayisi} kişinin 28 günden çok yıllık izni birikti", aciklama: "{liste}" }],
  ], "t>b b>f f>s s>l l>u") },
  { kod: "pdks", ad: "PDKS dosyası gecikti", modul: "puantaj", aciklama: "Her sabah son PDKS gününe bakar; 2 günden eskiyse uyarır.", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "gunluk", saat: "10:00", tatil: "atla", kacan: "calis" }], ["p", 1, 0, "pdksDurumu", { firma: "kayit" }], ["f", 2, 0, "filtre", { kosullar: kosul(["gecenGun", ">", "2"]) }], ["l", 3, 0, "liste", { satir: "• {firma}: son gün {sonGun} ({gecenGun} gün önce)" }], ["u", 4, 0, "uyari", { metin: "PDKS dosyası geciken firmalar", aciklama: "{liste}" }],
  ], "t>p p>f f>l l>u") },
  { kod: "norm-kadro", ad: "Norm kadrosu eksik mağazalar", modul: "puantaj", aciklama: "Her pazartesi kadrosu eksik lokasyonları kişi açığına göre sıralar.", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "haftalik", gunler: [1], saat: "09:30", tatil: "sonraki", kacan: "calis" }], ["n", 1, 0, "normKadro", { donem: "bu" }], ["f", 2, 0, "filtre", { kosullar: kosul(["kadroFarki", "<", "0"]) }], ["s", 3, 0, "sirala", { alan: "kadroFarki", yon: "artan" }],
    ["l", 4, 0, "liste", { satir: "• {lokasyon}: norm {norm}, fiili {fiili}" }], ["u", 5, 0, "uyari", { metin: "{kayitSayisi} lokasyonda kadro eksik", aciklama: "{liste}" }],
  ], "t>n n>f f>s s>l l>u") },
  { kod: "odeme-hafta", ad: "Haftanın ödemeleri", modul: "finans", aciklama: "Her pazartesi 7 gün içinde vadesi gelen ödemeleri toplamıyla bildirir.", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "haftalik", gunler: [1], saat: "09:00", tatil: "sonraki", kacan: "calis" }], ["o", 1, 0, "odemeler", { firma: "kayit", gun: 7 }], ["l", 2, 0, "liste", { satir: "• {vade} {firma} {odemeBasligi}: {kalanTutar:TL}" }],
    ["z", 2, 1, "ozetle", { grup: [], toplamlar: [{ alan: "kalanTutar", islem: "toplam", ad: "genelToplam" }] }], ["u", 3, 0, "uyari", { metin: "Bu hafta {kayitSayisi} ödeme var", aciklama: "{liste}" }], ["u2", 3, 1, "uyari", { metin: "Bu haftanın ödeme toplamı {genelToplam:TL}" }],
  ], "t>o o>l l>u o>z z>u2") },
  { kod: "taseron", ad: "Taşeron faturası uyuşmuyor", modul: "taseron", aciklama: "Ayın 5'inde faturası eksik ya da hesabı tutmayan taşeronları listeler.", cizim: ciz([
    ["t", 0, 0, "zaman", { siklik: "aylik", ayGunu: "5", saat: "09:00", tatil: "sonraki", kacan: "calis" }], ["d", 1, 0, "taseronDonem", { firma: "kayit" }], ["f", 2, 0, "filtre", { kosullar: kosul(["kontrolDurumu", "≠", "UYUMLU"]) }], ["l", 3, 0, "liste", { satir: "• {firma} {taseron}: {kontrolDurumu}, hesap {hesapTutari:TL}, fatura {faturaTutari:TL}" }], ["u", 4, 0, "uyari", { metin: "{kayitSayisi} taşeron döneminde sorun var", aciklama: "{liste}" }],
  ], "t>d d>f f>l l>u") },
  { kod: "dogum-gunu", ad: "Doğum günleri", modul: "personel", aciklama: "Doğum günü sabahı kanala yazar.", cizim: ciz([
    ["t", 0, 0, "yaklasan", { konu: "dogum", gun: 0, saat: "09:00" }], ["m", 1, 0, "ileti", { kanalId: null, metin: "Bugün {adSoyad} ({lokasyon}) doğum gününü kutluyor.", onay: false }],
  ], "t>m") },
  { kod: "hata", ad: "Akış hata verince haber ver", modul: "sistem", aciklama: "Herhangi bir akışınız hatayla durursa görev açar.", cizim: ciz([
    ["t", 0, 0, "hata", {}], ["g", 1, 0, "gorev", { metin: "“{akisAdi}” akışı durdu", aciklama: "{adim}: {hata}", gun: 0, onay: false }],
  ], "t>g") },
];

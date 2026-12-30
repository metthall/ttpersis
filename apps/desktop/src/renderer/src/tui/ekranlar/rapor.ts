/** Rapor Merkezi (16 rapor), Tazminat ve belge üretimi. */
import { BELGE_TURLERI, type OzlukTakipSatiri, type Personel, type RaporGrafik, type RaporIstegi, type RaporTablosu, type SablonBilgisi } from "../../../../shared/api";
import { islemIzni } from "@/lib/alan-izin";
import { tl } from "@/lib/bicim";
import { tarihGoster } from "@/lib/dogrulama";
import { tazminatDosyalari } from "@/lib/tazminat-cikti";
import { ayinSonu, bosNull, evetMi } from "../bicimle";
import { sekme, type Alan, type Baglam, type Cift, type Ekran, type FormDegeri, type HucreTuru, type Islem, type Kolon, type Renk } from "../tipler";
import { api, bolum, cift, cubuklar, dosya, formKaydet, onayla, para, personelSecenekleri, silIslemi, topla } from "./ortak";
import { ozlukDosyasi } from "./ozluk";
import { tazminatHesabi } from "./personel";

type Tur = RaporIstegi["tur"];
interface Rapor { tur: Tur; ad: string; grup: string; alanlar: ("aralik" | "ay" | "onceki" | "tarih" | "yil" | "kisi" | Alan)[]; istek: (d: FormDegeri) => RaporIstegi }
const S = (ad: string, etiket: string, l: [string, string][]): Alan => ({ ad, etiket, t: "secim", secenekler: l.map(([deger, e]) => ({ deger, etiket: e })) });
const ym = (d: string | undefined) => d!.split("-").map(Number) as [number, number];
const RAPORLAR: Rapor[] = [
  { tur: "maliyet", ad: "Maliyet raporu", grup: "Bordro ve maliyet", alanlar: ["aralik", S("grup", "Gruplama", [["AY", "Ay"], ["SUBE", "Şube"], ["LOKASYON", "Lokasyon"], ["PERSONEL", "Personel"]])], istek: (d) => ({ tur: "maliyet", bas: d.bas!, son: d.son!, grup: d.grup as "AY" }) },
  { tur: "karsilastirma", ad: "Aydan aya karşılaştırma", grup: "Bordro ve maliyet", alanlar: ["onceki", "ay"], istek: (d) => ({ tur: "karsilastirma", yil1: ym(d.onceki)[0], ay1: ym(d.onceki)[1], yil2: ym(d.ay)[0], ay2: ym(d.ay)[1] }) },
  { tur: "kalem", ad: "Ek ödeme ve kesinti", grup: "Bordro ve maliyet", alanlar: ["aralik", S("altTur", "Kalem türü", [["ODEME", "Ek ödeme"], ["KESINTI", "Kesinti"]])], istek: (d) => ({ tur: "kalem", bas: d.bas!, son: d.son!, altTur: d.altTur as "ODEME" }) },
  { tur: "karne", ad: "Kişinin 12 ay karnesi", grup: "Bordro ve maliyet", alanlar: ["kisi", "yil"], istek: (d) => ({ tur: "karne", personelId: Number(d.kisi), yil: Number(d.yil) }) },
  { tur: "banka", ad: "Banka ödeme listesi", grup: "Bordro ve maliyet", alanlar: ["ay", S("odeme", "Ödeme", [["TUMU", "Tüm maaş"], ["BIRINCI", "1. ödeme"], ["IKINCI", "2. ödeme"]])], istek: (d) => ({ tur: "banka", yil: ym(d.ay)[0], ay: ym(d.ay)[1], odeme: d.odeme as "TUMU" }) },
  { tur: "fis", ad: "Muhasebe fişi taslağı", grup: "Bordro ve maliyet", alanlar: ["ay"], istek: (d) => ({ tur: "fis", yil: ym(d.ay)[0], ay: ym(d.ay)[1] }) },
  { tur: "personel", ad: "Personel listesi", grup: "İK ve kadro", alanlar: ["tarih"], istek: (d) => ({ tur: "personel", tarih: d.tarih! }) },
  { tur: "turnover", ad: "Giriş çıkış ve turnover", grup: "İK ve kadro", alanlar: ["aralik", S("tgrup", "Gruplama", [["AY", "Ay"], ["SUBE", "Şube"], ["NEDEN", "Çıkış nedeni"], ["DETAY", "Kişi kişi"]])], istek: (d) => ({ tur: "turnover", bas: d.bas!, son: d.son!, grup: d.tgrup as "AY" }) },
  { tur: "demografi", ad: "Kadro ve demografi", grup: "İK ve kadro", alanlar: ["tarih"], istek: (d) => ({ tur: "demografi", tarih: d.tarih! }) },
  { tur: "ucret", ad: "Ücret değişim geçmişi", grup: "İK ve kadro", alanlar: ["aralik"], istek: (d) => ({ tur: "ucret", bas: `${d.bas}-01`, son: ayinSonu(d.son!) }) },
  { tur: "izin", ad: "İzin dökümü", grup: "İzin ve mesai", alanlar: ["aralik"], istek: (d) => ({ tur: "izin", bas: `${d.bas}-01`, son: ayinSonu(d.son!) }) },
  { tur: "mesaiDevamsizlik", ad: "Fazla mesai (270 saat) ve devam", grup: "İzin ve mesai", alanlar: ["aralik"], istek: (d) => ({ tur: "mesaiDevamsizlik", yil: ym(d.son)[0], basAy: ym(d.bas)[0] === ym(d.son)[0] ? ym(d.bas)[1] : 1, sonAy: ym(d.son)[1] }) },
  { tur: "avans", ad: "Avans dökümü", grup: "İzin ve mesai", alanlar: ["aralik"], istek: (d) => ({ tur: "avans", bas: `${d.bas}-01`, son: ayinSonu(d.son!) }) },
  { tur: "tazminat", ad: "Tazminat Bordrosu", grup: "Yasal ve karşılık", alanlar: ["ay"], istek: (d) => ({ tur: "tazminat", yil: ym(d.ay)[0], ay: ym(d.ay)[1] }) },
  { tur: "karsilik", ad: "Tazminat ve izin yükü", grup: "Yasal ve karşılık", alanlar: ["tarih"], istek: (d) => ({ tur: "karsilik", tarih: d.tarih! }) },
  { tur: "tesvik", ad: "SGK teşvik kazancı", grup: "Yasal ve karşılık", alanlar: ["aralik", S("sgrup", "Gruplama", [["KANUN", "Kanun"], ["SUBE", "Şube"], ["AY", "Ay"]])], istek: (d) => ({ tur: "tesvik", bas: d.bas!, son: d.son!, grup: d.sgrup as "AY" }) },
];
const TUR: Record<string, HucreTuru> = { para: "tutar", sayi: "sayi", tarih: "tarih", metin: "metin" };
type Satir = RaporTablosu["satirlar"][number] & { __i?: number };
/** Rapor satırlarındaki para alanı kuruş mu, TL metni mi: tablo kendi türünü taşır. */
const raporEkrani = (baslik: string, istek: RaporIstegi): Ekran => {
  /** Gösterilen ve dosyaya yazılan sütunlar; null = hepsi. */
  let secili: string[] | null = null;
  const gorunen = (v: RaporTablosu | undefined) => (v?.kolonlar ?? []).filter((k) => !secili || secili.includes(k.alan));
  const sutunSec = async (b: Baglam, v: RaporTablosu) => {
    const d = await b.arac.form("Gösterilecek sütunlar", v.kolonlar.map((k, i) => ({ ad: `k${i}`, etiket: k.baslik, t: "evet" as const })), Object.fromEntries(v.kolonlar.map((k, i) => [`k${i}`, !secili || secili.includes(k.alan) ? "1" : "0"])), { aciklama: "Excel ve PDF de yalnız bu sütunlarla hazırlanır.", dugme: "Uygula" });
    if (!d) return false;
    const l = v.kolonlar.filter((_, i) => d[`k${i}`] === "1").map((k) => k.alan);
    if (!l.length) { b.arac.ileti("En az bir sütun seçin.", "uyari"); return false; }
    secili = l.length === v.kolonlar.length ? null : l;
    return true;
  };
  const sablonSec = async (b: Baglam, soru: string) => {
    const l = (await api()["rapor:sablonlar"]()).filter((s) => s.tur === istek.tur);
    if (!l.length) { b.arac.ileti("Bu rapor için kayıtlı sütun şablonu yok.", "uyari"); return null; }
    const id = await b.arac.sec(soru, l.map((s) => ({ deger: s.id, etiket: `${s.ad} (${s.kolonlar.length} sütun)` })));
    return l.find((s) => s.id === id) ?? null;
  };
  const sablonIslemleri = (b: Baglam, v: RaporTablosu): Islem[] => [
    { ad: "Sütunları seç", fn: "duzenle", calis: () => sutunSec(b, v) },
    { ad: "Kayıtlı sütun şablonunu uygula", calis: async () => { const s = await sablonSec(b, "Sütun şablonu"); if (!s) return false; const l = s.kolonlar.filter((a) => v.kolonlar.some((k) => k.alan === a)); if (!l.length) { b.arac.ileti("Şablondaki sütunlar bu raporda yok.", "uyari"); return false; } secili = l; return true; } },
    ...(secili ? [{ ad: "Bütün sütunları göster", calis: () => { secili = null; return true; } }] : []),
    ...(!b.salt && islemIzni("rapor.sablon") ? [
      { ad: "Bu sütunları şablon olarak kaydet", calis: () => formKaydet(b, "Sütun şablonu", [{ ad: "ad", etiket: "Şablon adı", zorunlu: true, ipucu: "ör. Yönetim Özeti" }], { ad: "" }, (d) => api()["rapor:sablonKaydet"]({ id: `${istek.tur}-${Date.now()}`, ad: d.ad!, tur: istek.tur, kolonlar: gorunen(v).map((k) => k.alan) })) },
      { ad: "Kayıtlı sütun şablonunu sil", calis: async () => { const s = await sablonSec(b, "Hangi şablon silinsin?"); return s ? onayla(b, `"${s.ad}" şablonu silinsin mi?`, () => api()["rapor:sablonSil"](s.id), "Silindi.", { tehlike: true }) : false; } },
    ] satisfies Islem[] : []),
  ];
  const tazminatDosyasi = (b: Baglam, v: RaporTablosu, bicim: "excel" | "pdf") => tazminatDosyalari({ bicim, firmaId: b.firmaId, firmalar: b.firmalar, kolonlar: secili ?? undefined, getir: (f) => api()["rapor:getir"](f, istek) });
  const dosyalar = (b: Baglam, v: RaporTablosu): Islem[] => istek.tur === "tazminat" ? [
    { ad: "Excel'e aktar (firma başına ayrı dosya)", fn: "yeni", calis: () => dosya(b, () => tazminatDosyasi(b, v, "excel")) }, { ad: "PDF olarak kaydet (firma başına ayrı dosya)", calis: () => dosya(b, () => tazminatDosyasi(b, v, "pdf")) },
  ] : [{ ad: "Excel'e aktar", fn: "yeni", calis: () => dosya(b, () => api()["rapor:excel"](b.firmaId, v, secili ?? undefined)) }, { ad: "PDF olarak kaydet", calis: () => dosya(b, () => api()["rapor:pdf"](b.firmaId, v, secili ?? undefined)) }];
  const deger = (g: RaporGrafik, n: number) => (g.birim === "para" ? tl(n) : g.birim === "yuzde" ? `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}` : n.toLocaleString("tr-TR", { maximumFractionDigits: 2 }));
  return {
    baslik, firma: "hepsi",
    sekmeler: [sekme<Satir>({
      ad: "Rapor", anahtar: (r) => String(r.__i), bos: "Seçilen aralıkta kayıt yok.",
      yukle: async (b) => { const v = await api()["rapor:getir"](b.firmaId, istek); return { satirlar: v.satirlar.map((r, i) => ({ ...r, __i: i })), ek: v, uyarilar: v.uyarilar, ozet: [...(v.kpiler ?? []).map((k): Cift => [k.etiket, k.deger, k.vurgu === "tehlike" ? "hata" : k.vurgu === "normal" ? undefined : k.vurgu]), ...(secili ? [["Sütun", `${gorunen(v).length}/${v.kolonlar.length}`, "vurgu"] as Cift] : [])] }; },
      kolonlar: (ek) => gorunen(ek as RaporTablosu | undefined).map((k): Kolon<Satir> => ({ b: k.baslik, d: (r) => r[k.alan], t: TUR[k.tur] })),
      ayrinti: (r, ek) => { const v = ek as RaporTablosu; const yaz = (x: Satir, k: RaporTablosu["kolonlar"][number]) => { const d = x[k.alan]; return d === null || d === undefined ? "" : k.tur === "para" ? tl(d) : k.tur === "tarih" ? tarihGoster(String(d)) : String(d); }; return [bolum("Satır", v.kolonlar.map((k) => cift(k.baslik, yaz(r, k)))), ...(v.toplam ? [bolum("Rapor toplamı", v.kolonlar.filter((k) => v.toplam![k.alan] !== null && v.toplam![k.alan] !== undefined && k.tur !== "metin").map((k) => cift(k.baslik, yaz(v.toplam!, k), "vurgu")))] : [])]; },
      islemler: (_r, _s, b, ek) => (ek ? [...dosyalar(b, ek as RaporTablosu), ...sablonIslemleri(b, ek as RaporTablosu)] : []),
    }), sekme<{ i: number; m: string; renk?: Renk }>({
      ad: "Grafikler", anahtar: (r) => String(r.i), bos: "Bu raporun grafiği yok.",
      yukle: async (b) => { const v = await api()["rapor:getir"](b.firmaId, istek); return { ek: v, satirlar: (v.grafikler ?? []).flatMap((g) => [{ m: g.baslik, renk: "vurgu" as Renk }, ...cubuklar(g.noktalar.map((n) => ({ ad: n.etiket, v: n.deger, deger: deger(g, n.deger) }))).map((m, i) => ({ m: g.noktalar[i]!.alt ? `${m}  ${g.noktalar[i]!.alt}` : m })), { m: "" }]).map((r, i) => ({ ...r, i })) }; },
      kolonlar: [{ b: "Grafik", d: (r) => r.m, t: "ham", g: 160, renk: (r) => r.renk }], islemler: (_r, _s, b, ek) => (ek ? dosyalar(b, ek as RaporTablosu) : []),
    })],
  };
};
async function raporAc(b: Baglam, r: Rapor) {
  const l: Alan[] = [];
  for (const a of r.alanlar) {
    if (a === "aralik") l.push({ ad: "bas", etiket: "Başlangıç ayı", t: "ay", zorunlu: true }, { ad: "son", etiket: "Bitiş ayı", t: "ay", zorunlu: true, denetle: (d, t) => (d < t.bas! ? "Bitiş, başlangıçtan önce olamaz" : null) });
    else if (a === "ay") l.push({ ad: "ay", etiket: "Ay", t: "ay", zorunlu: true });
    else if (a === "onceki") l.push({ ad: "onceki", etiket: "Karşılaştırılan ay", t: "ay", zorunlu: true });
    else if (a === "tarih") l.push({ ad: "tarih", etiket: "Tarih", t: "tarih", zorunlu: true });
    else if (a === "yil") l.push({ ad: "yil", etiket: "Yıl", zorunlu: true, denetle: (d) => (/^20\d\d$/.test(d) ? null : "Yılı dört haneli yazın") });
    else if (a === "kisi") l.push({ ad: "kisi", etiket: "Personel", t: "secim", zorunlu: true, secenekler: (await personelSecenekleri(b)).secenekler });
    else l.push(a);
  }
  const onceki = b.ay === 1 ? `${b.yil - 1}-12` : `${b.yil}-${String(b.ay - 1).padStart(2, "0")}`;
  const d = await b.arac.form(r.ad, l, { bas: `${b.yil}-01`, son: b.donem, ay: b.donem, onceki, tarih: b.bugun, yil: String(b.yil), kisi: "", ...Object.fromEntries(l.filter((a) => a.t === "secim" && a.ad !== "kisi").map((a) => [a.ad, (a.secenekler![0] as { deger: string }).deger])) }, { dugme: "Raporu aç" });
  if (d) b.arac.ac(raporEkrani(r.ad, r.istek(d)));
}
export const rapor: Ekran = {
  baslik: "Rapor Merkezi", firma: "hepsi",
  sekmeler: [sekme<Rapor>({ ad: "Raporlar", anahtar: (r) => r.tur, yukle: async () => ({ satirlar: RAPORLAR }), kolonlar: [{ b: "Rapor", d: (r) => r.ad, g: 40 }, { b: "Bölüm", d: (r) => r.grup }], ac: (r, b) => raporAc(b, r), islemler: (r, _s, b) => (r ? [{ ad: `Aç: ${r.ad}`, fn: "duzenle", calis: () => raporAc(b, r) }] : []) })],
};

/** Tazminat: hesap (kaydetmez), Tazminat Bordrosu ve yük. */
export const tazminat: Ekran = {
  baslik: "Tazminat", firma: "hepsi",
  sekmeler: [sekme<{ ad: string; aciklama: string; ac: (b: Baglam) => unknown }>({
    ad: "Tazminat", anahtar: (r) => r.ad,
    yukle: async () => ({ satirlar: [
      ...(islemIzni("cikis.oku") && islemIzni("personel.oku") ? [{ ad: "Tazminat Hesabı", aciklama: "Kişinin olası çıkış tutarları; kaydetmez", ac: tazminatHesabi }] : []),
      ...RAPORLAR.filter((r) => r.tur === "tazminat" || r.tur === "karsilik").map((r) => ({ ad: r.tur === "karsilik" ? "Tazminat Yükü" : r.ad, aciklama: r.tur === "karsilik" ? "Bugün herkes çıkarılsa doğacak kıdem, ihbar ve izin yükü" : "Ayın kıdem ve ihbar tazminatları, vergileri ve neti", ac: (b: Baglam) => raporAc(b, r) })),
    ] }),
    kolonlar: [{ b: "Bölüm", d: (r) => r.ad, g: 30 }, { b: "Açıklama", d: (r) => r.aciklama }], ac: (r, b) => void r.ac(b), islemler: (r, _s, b) => (r ? [{ ad: `Aç: ${r.ad}`, fn: "duzenle", calis: async () => { await r.ac(b); } }] : []),
  })],
};

async function belgeUret(b: Baglam, s: SablonBilgisi, kisiler: Personel[]) {
  let izinId: number | null = null, avansId: number | null = null;
  if (s.tur === "İZİN FORMU" || s.tur === "AVANS MAKBUZU") {
    const izinMi = s.tur === "İZİN FORMU";
    if (kisiler.length !== 1) { b.arac.ileti(`${s.tur} için tek personel seçin.`, "uyari"); return; }
    const id = kisiler[0]!.id;
    const l = izinMi ? (await api()["kayit:liste"]("izin", { personel_id: id })).map((x) => ({ deger: String(x.id), etiket: `${tarihGoster(x.baslangic)} ${x.tur} ${x.gun} gün` })) : (await api()["kayit:liste"]("avans", { personel_id: id })).map((x) => ({ deger: String(x.id), etiket: `${tarihGoster(x.tarih)} ${para(x.tutar_kurus)} TL` }));
    if (!l.length) { b.arac.ileti(`Bu personelin ${izinMi ? "izin" : "avans"} kaydı yok.`, "uyari"); return; }
    const k = await b.arac.sec(izinMi ? "Hangi izin?" : "Hangi avans?", l);
    if (!k) return;
    if (izinMi) izinId = Number(k); else avansId = Number(k);
  }
  const d = await b.arac.form(s.ad, [{ ad: "pdf", etiket: "PDF de üret", t: "evet" }, ...(b.salt ? [] : [{ ad: "ozluk", etiket: "Özlük dosyasına ekle", t: "evet" } satisfies Alan])], { pdf: "1", ozluk: "0" }, { aciklama: `${kisiler.length} personel için belge üretilir.`, dugme: "Üret" });
  if (!d) return;
  b.arac.ileti("Belgeler hazırlanıyor…", "vurgu");
  const r = await api()["belge:uret"]({ sablonId: s.id, personelIdler: kisiler.map((p) => p.id), izinId, avansId, pdf: d.pdf === "1", ozluk: d.ozluk === "1" });
  if (!r) return b.arac.ileti("Vazgeçildi.", "soluk");
  b.arac.ileti(`${r.dosyalar.length} belge üretildi${r.hatalar.length ? `, ${r.hatalar.length} hata` : ""}.`, r.hatalar.length ? "uyari" : "iyi");
  if (r.hatalar.length) await b.arac.bilgi("Üretilemeyenler", [bolum("", r.hatalar.map((x) => cift("!", x, "hata")))]);
}
const kisiSec = (s: SablonBilgisi): Ekran => ({ baslik: s.ad, firma: "tek", sekmeler: [sekme<Personel>({ ad: "Personel seç", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: (await api()["kayit:liste"]("personel", { firma_id: b.firmaId! }, ["soyad", "ad"])), ozet: [["Belge", s.ad, "vurgu"], ["Seçim", "Boşluk ile işaretleyin, Enter ile üretin"]] }), kolonlar: [{ b: "Ad Soyad", d: (r) => `${r.ad} ${r.soyad}` }, { b: "Görev", d: (r) => r.gorev }, { b: "Giriş", d: (r) => r.ise_giris, t: "tarih" }, { b: "Çıkış", d: (r) => r.isten_cikis, t: "tarih" }], islemler: (_r, l, b) => (l.length ? [{ ad: `Belge üret (${l.length} kişi)`, fn: "duzenle", calis: () => belgeUret(b, s, l) }] : []) })] });

// ── Şablonlar ve PDF araçları ──
const bosOlamaz = (d: string) => (d.trim() ? null : "Boş olamaz");
const sablonDuzenle = (b: Baglam, r: SablonBilgisi) => formKaydet(b, `Şablon: ${r.ad}`, [{ ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "tur", etiket: "Tür", t: "secim", secenekler: BELGE_TURLERI }, { ad: "aciklama", etiket: "Açıklama" }, { ad: "aktif", etiket: "Aktif", t: "evet" }], { ad: r.ad, tur: r.tur, aciklama: r.aciklama ?? "", aktif: r.aktif ? "1" : "0" }, (d) => api()["sablon:guncelle"](r.id, { ad: d.ad, tur: d.tur, aciklama: bosNull(d.aciklama), aktif: evetMi(d.aktif) }));
async function sablonEkle(b: Baglam, firmaId: number | null) {
  const id = await api()["sablon:ekle"](firmaId);
  b.arac.ileti(id ? "Şablon eklendi. F4 ile adını ve türünü düzenleyin." : "Dosya seçilmedi.", id ? "iyi" : "soluk");
}
async function sablonKontrol(b: Baglam, r: SablonBilgisi) {
  const [s, alanlar] = await Promise.all([api()["sablon:alanlar"](r.id), api()["belge:alanlar"]()]);
  const ad = new Map(alanlar.map((a) => [a.alan, a.aciklama]));
  await b.arac.bilgi(`Şablon alanları: ${r.ad}`, [...(s.hata ? [bolum("Hata", [cift("!", s.hata, "hata")])] : []), bolum("Şablonda kullanılanlar", s.degiskenler.length ? s.degiskenler.map((x) => cift(x, ad.get(x) ?? "", undefined)) : [cift("", "Alan bulunamadı")])]);
}
type PdfDosyasi = Awaited<ReturnType<Window["api"]["pdf:sec"]>>[number];
/** Birleştirme sırası; ekran kapanınca kalır, sayfa yenilenince silinir. */
let pdfler: PdfDosyasi[] = [];
export const belge: Ekran = {
  baslik: "Belgeler", firma: "tek",
  sekmeler: [
    sekme<SablonBilgisi>({ ad: "Şablonlar", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: await api()["sablon:liste"](b.firmaId) }), bos: "Belge şablonu yok. F8 ile Word dosyası ekleyin.", kolonlar: [{ b: "Şablon", d: (r) => r.ad, g: 44 }, { b: "Tür", d: (r) => r.tur }, { b: "Kapsam", d: (r) => (r.firma_id ? "bu firma" : "genel") }, { b: "Dosya", d: (r) => r.dosya_adi, g: 40 }, { b: "Aktif", d: (r) => r.aktif, t: "evet" }, { b: "Güncelleme", d: (r) => r.guncelleme }],
      ac: (r, b) => b.arac.ac(kisiSec(r)),
      islemler: (r, _s, b) => [
        ...(r ? [{ ad: `Belge üret: ${r.ad}`, calis: () => b.arac.ac(kisiSec(r)) }] : []),
        { ad: "Bu firmaya şablon ekle (Word)", fn: "yeni", yazma: true, calis: () => sablonEkle(b, b.firmaId) }, { ad: "Genel şablon ekle (Word)", yazma: true, calis: () => sablonEkle(b, null) },
        ...(r ? [
          { ad: "Adını, türünü ve durumunu düzenle", fn: "duzenle" as const, yazma: true, calis: () => sablonDuzenle(b, r) }, { ad: "Şablon dosyasını değiştir", yazma: true, calis: async () => { const s = await api()["sablon:dosyaDegistir"](r.id); b.arac.ileti(s ? "Şablon dosyası değiştirildi." : "Dosya seçilmedi.", s ? "iyi" : "soluk"); } },
          { ad: "Şablonu Word'de aç", calis: () => api()["sablon:ac"](r.id) }, { ad: "Şablonu dışa aktar", calis: () => dosya(b, () => api()["sablon:disaAktar"](r.id)) }, { ad: "Şablondaki alanları kontrol et", calis: () => sablonKontrol(b, r) },
          silIslemi(b, "Şablonu sil", `${r.ad} şablonu silinsin mi?`, () => api()["sablon:sil"](r.id)),
        ] : []),
      ] }),
    sekme<OzlukTakipSatiri>({ ad: "Eksik evrak", anahtar: (r) => String(r.personelId), bos: "Çalışan yok.", yukle: async (b) => { const v = await api()["ozluk:takip"](b.firmaId!); return { satirlar: v.satirlar, ek: v, ozet: [["Zorunlu", v.zorunlu.join(", ") || "yok"], ["Eksiği olan", String(v.satirlar.filter((s) => s.eksik.length).length), "uyari"]] }; },
      kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad, g: 28 }, { b: "Lokasyon", d: (r) => r.lokasyon, g: 20 }, { b: "İşe giriş", d: (r) => r.iseGiris, t: "tarih" }, { b: "Eksik", d: (r) => r.eksik.join(", ") || "tamam", g: 50, renk: (r) => (r.eksik.length ? "hata" : "iyi") }, { b: "Belge", d: (r) => topla(Object.values(r.turler), (n) => n), t: "sayi" }],
      ac: (r, b) => b.arac.ac(ozlukDosyasi(r.ad, { personelId: r.personelId })), islemler: (r, _s, b) => (r ? [{ ad: `Özlük dosyası: ${r.ad}`, fn: "duzenle", calis: () => b.arac.ac(ozlukDosyasi(r.ad, { personelId: r.personelId })) }] : []) }),
    sekme<{ alan: string; aciklama: string }>({ ad: "Şablon alanları", anahtar: (r) => r.alan, yukle: async () => ({ satirlar: [...await api()["belge:alanlar"]()], ozet: [["Kullanım", "Word şablonuna {{ alan }} biçiminde yazılır"]] }), kolonlar: [{ b: "Alan", d: (r) => `{{ ${r.alan} }}`, g: 44 }, { b: "Açıklama", d: (r) => r.aciklama, g: 90 }] }),
    sekme<PdfDosyasi & { i: number }>({ ad: "PDF birleştir ve böl", anahtar: (r) => String(r.i), bos: "PDF seçilmedi. F8 ile ekleyin.", yukle: async () => ({ satirlar: pdfler.map((p, i) => ({ ...p, i })), ozet: [["Sıra", "Dosyalar bu sırayla birleşir"]] }), kolonlar: [{ b: "Sıra", d: (r) => r.i + 1, t: "sayi" }, { b: "Dosya", d: (r) => r.ad, g: 60 }, { b: "Sayfa", d: (r) => r.sayfa, t: "sayi", top: true }],
      islemler: (r, _s, b) => { const tasi = (n: number) => { const l = [...pdfler], x = l.splice(r!.i, 1)[0]!; l.splice(r!.i + n, 0, x); pdfler = l; return true; }; return [
        { ad: "PDF ekle", fn: "yeni", calis: async () => { const l = await api()["pdf:sec"](); pdfler = [...pdfler, ...l]; if (!l.length) b.arac.ileti("Dosya seçilmedi.", "soluk"); return l.length > 0; } },
        ...(pdfler.length > 1 ? [{ ad: `Birleştir (${pdfler.length} dosya)`, fn: "duzenle" as const, calis: () => dosya(b, () => api()["pdf:birlestir"](pdfler.map((p) => p.yol))) }] : []),
        ...(r ? [{ ad: `Böl: ${r.ad}`, calis: async () => { const d = await b.arac.form(`Böl: ${r.ad}`, [{ ad: "a", etiket: "Sayfa aralıkları", ipucu: "ör. 1-3, 4, 5-8", denetle: bosOlamaz }], { a: "" }, { aciklama: `${r.sayfa} sayfa. Her aralık ayrı dosya olur.`, dugme: "Böl" }); if (d) await dosya(b, () => api()["pdf:bol"](r.yol, d.a!)); } },
          ...(r.i > 0 ? [{ ad: "Yukarı taşı", calis: () => tasi(-1) }] : []), ...(r.i < pdfler.length - 1 ? [{ ad: "Aşağı taşı", calis: () => tasi(1) }] : []), { ad: "Listeden çıkar", fn: "sil" as const, calis: () => { pdfler = pdfler.filter((_, i) => i !== r.i); return true; } }] : []),
      ]; } }),
  ],
};

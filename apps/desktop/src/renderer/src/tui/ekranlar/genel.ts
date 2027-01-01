/** Ana sayfa, firmalar, tanımlar, parametreler, veritabanı, ayarlar, yardım. */
import type { DenetimKaydi, Firma, FirmaAyOzeti, KesintiTanimi, Lokasyon, OdemeTanimi, SemaNesnesi, SorguSablonu, Sube } from "../../../../shared/api";
import { ISTISNA_TURLERI, LOKASYON_BIRIMLERI, LOKASYON_DURUMLARI } from "../../../../shared/api";
import type { KontrolSonucu, LokasyonGrupDetay, LokasyonKatalogSatiri, LokasyonTipi } from "@bordro/db/tipler";
import { tl } from "@/lib/bicim";
import { KOMUTLAR } from "@/lib/terminal";
import { kullaniciIzinleri } from "@/moduller";
import { bosNull, evetMi, sayiNull } from "../bicimle";
import { firmaIste, sekme, type Alan, type Baglam, type Ekran, type Kolon } from "../tipler";
import { klasikTuslar, vimTuslar } from "../yardimMetni";
import { api, bolum, cift, degisenler, formKaydet, metin, onayla, silIslemi } from "./ortak";

const durumRengi = (d: string) => (d === "KİLİTLİ" ? "iyi" : d === "TASLAK" ? "uyari" : d === "BAŞLANMADI" ? "hata" : undefined);

export const ana: Ekran = {
  baslik: "Ana Sayfa", donem: "ay",
  sekmeler: [
    sekme<FirmaAyOzeti>({
      ad: "Bu ay", anahtar: (r) => String(r.firmaId),
      yukle: async (b) => {
        const o = await api()["ozet:ana"](b.yil, b.ay);
        const t = (f: (x: FirmaAyOzeti) => number) => String(o.firmalar.reduce((n, x) => n + f(x), 0));
        return { satirlar: o.firmalar, ozet: [["Personel", t((x) => x.kisi)], ["Giriş", t((x) => x.giris)], ["Çıkış", t((x) => x.cikis)], ["İzin", t((x) => x.izin)], ["Avans", t((x) => x.avans)], ["IBAN eksik", t((x) => x.ibanEksik), Number(t((x) => x.ibanEksik)) ? "uyari" : undefined]] };
      },
      kolonlar: [
        { b: "Kod", d: (r) => r.kod }, { b: "Firma", d: (r) => r.unvan, g: 40 }, { b: "Bordro", d: (r) => r.durum, renk: (r) => durumRengi(r.durum) },
        { b: "Personel", d: (r) => r.kisi, t: "sayi", top: true }, { b: "Hesaplı", d: (r) => r.kayitli, t: "sayi", top: true }, { b: "Giriş", d: (r) => r.giris, t: "sayi", top: true }, { b: "Çıkış", d: (r) => r.cikis, t: "sayi", top: true },
        { b: "İzin", d: (r) => r.izin, t: "sayi", top: true }, { b: "Avans", d: (r) => r.avans, t: "sayi", top: true }, { b: "IBAN eksik", d: (r) => r.ibanEksik, t: "sayi", top: true, renk: (r) => (r.ibanEksik ? "uyari" : undefined) }, { b: "SGK şubesi", d: (r) => r.sube, t: "sayi" },
      ],
      ac: (r, b) => { b.firmaSec(r.firmaId); b.arac.git("bordro"); },
      islemler: (r, _s, b) => (r ? [
        { ad: "Aylık bordroyu aç", calis: () => { b.firmaSec(r.firmaId); b.arac.git("bordro"); } },
        { ad: "Personel listesini aç", calis: () => { b.firmaSec(r.firmaId); b.arac.git("personel"); } },
        { ad: "İzin ve avansları aç", calis: () => { b.firmaSec(r.firmaId); b.arac.git("izin"); } },
      ] : []),
      bos: "Firma yok. Menüden Firmalar ekranını açıp F8 ile ekleyin.",
    }),
    degisiklikler(),
  ],
};

function degisiklikler() {
  return sekme<DenetimKaydi>({
    ad: "Son değişiklikler", anahtar: (r) => String(r.id),
    yukle: async () => ({ satirlar: await api()["denetim:son"](300) }),
    kolonlar: [{ b: "Zaman", d: (r) => r.zaman.replace("T", " ").slice(0, 16) }, { b: "Kullanıcı", d: (r) => r.kullanici }, { b: "Tablo", d: (r) => r.tablo }, { b: "Kayıt", d: (r) => r.kayit_id, t: "metin" }, { b: "İşlem", d: (r) => r.islem, renk: (r) => (r.islem === "SİL" || r.islem === "SIL" ? "hata" : r.islem === "EKLE" ? "iyi" : undefined) }, { b: "Yeni değer", d: (r) => r.yeni, g: 70 }],
    ayrinti: (r) => {
      const coz = (s: string | null) => { try { return s ? Object.entries(JSON.parse(s) as Record<string, unknown>) : []; } catch { return [["değer", s]] as [string, unknown][]; } };
      return [bolum("Kayıt", [cift("Tablo", r.tablo), cift("No", r.kayit_id), cift("İşlem", r.islem), cift("Kullanıcı", r.kullanici), cift("Zaman", r.zaman)]),
        bolum("Eski değer", coz(r.eski).map(([k, v]) => cift(k, typeof v === "object" ? JSON.stringify(v) : v))), bolum("Yeni değer", coz(r.yeni).map(([k, v]) => cift(k, typeof v === "object" ? JSON.stringify(v) : v)))].filter((x) => x.s.length);
    },
  });
}

// ── Firmalar ──
const FIRMA_ALAN: Alan[] = [
  { ad: "kod", etiket: "Kod", zorunlu: true }, { ad: "unvan", etiket: "Unvan", zorunlu: true }, { ad: "kisa_kod", etiket: "Kısa kod", denetle: (d) => (d.length > 4 ? "Kısa kod en çok 4 karakter" : null) },
  { ad: "vergi_no", etiket: "Vergi no" }, { ad: "vergi_dairesi", etiket: "Vergi dairesi" }, { ad: "vergi_dairesi_kodu", etiket: "Vergi dairesi kodu", ipucu: "GİB, 6 hane" },
  { ad: "telefon", etiket: "Telefon" }, { ad: "eposta", etiket: "E-posta" }, { ad: "adres", etiket: "Adres" }, { ad: "notlar", etiket: "Notlar" }, { ad: "aktif", etiket: "Aktif", t: "evet" },
];
const LOK_ALAN: Alan[] = [
  { ad: "kod", etiket: "Kod", zorunlu: true }, { ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "birim", etiket: "Birim", t: "secim", secenekler: LOKASYON_BIRIMLERI }, { ad: "durum", etiket: "Durum", t: "secim", secenekler: LOKASYON_DURUMLARI },
  { ad: "il", etiket: "İl" }, { ad: "bolge", etiket: "Bölge" }, { ad: "konsept", etiket: "Konsept" }, { ad: "kategori", etiket: "Kategori" }, { ad: "derece", etiket: "Derece" },
  { ad: "m2", etiket: "m²", t: "sayi" }, { ad: "norm_kadro", etiket: "Norm kadro", t: "sayi" }, { ad: "adres", etiket: "Adres" }, { ad: "aktif", etiket: "Aktif", t: "evet" },
];
const SUBE_ALAN: Alan[] = [
  { ad: "kod", etiket: "Kod", zorunlu: true }, { ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "sgk_sicil_no", etiket: "SGK işyeri sicil no", ipucu: "26 hane" }, { ad: "il", etiket: "İl" }, { ad: "ilce", etiket: "İlçe" },
  { ad: "isveren_istisna_orani", etiket: "İşveren istisna oranı", t: "secim", secenekler: [{ deger: "0.05", etiket: "%5" }, { deger: "0.02", etiket: "%2" }, { deger: "0", etiket: "yok" }] }, { ad: "aktif", etiket: "Aktif", t: "evet" },
];
/** Alan listesi → kayıt kolonları (sayı ve evet/hayır alanları sayıya çevrilir). */
const kayda = (alanlar: Alan[], d: Record<string, string>): Record<string, string | number | null> =>
  Object.fromEntries(alanlar.map((a) => [a.ad, a.t === "evet" ? evetMi(d[a.ad]) : a.t === "sayi" ? sayiNull(d[a.ad]) : a.zorunlu ? d[a.ad]! : bosNull(d[a.ad])]));
const formdan = (alanlar: Alan[], r: object | null, vars: Record<string, string> = {}): Record<string, string> =>
  Object.fromEntries(alanlar.map((a) => [a.ad, r ? metin((r as Record<string, unknown>)[a.ad]) : vars[a.ad] ?? (a.ad === "aktif" ? "1" : "")]));

type BasitTablo = "firma" | "sube" | "lokasyon" | "odeme_tanimi" | "kesinti_tanimi";
/** Ekle / düzenle / sil işlemleri tek kalıptan. */
const kayitIslemleri = <R extends { id: number }>(tablo: BasitTablo, adi: string, alanlar: Alan[], r: R | null, b: Baglam, ad: (r: R) => string, sabit: () => Record<string, unknown>, vars?: Record<string, string>) => [
  { ad: `Yeni ${adi}`, fn: "yeni" as const, yazma: true, calis: () => formKaydet(b, `Yeni ${adi}`, alanlar, formdan(alanlar, null, vars), (d) => api()["kayit:ekle"](tablo, { ...kayda(alanlar, d), ...sabit() } as never)) },
  ...(r ? [
    { ad: `Düzenle: ${ad(r)}`, fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, ad(r), alanlar, formdan(alanlar, r), async (d) => {
      const fark = degisenler(r as Record<string, unknown>, kayda(alanlar, d));
      if (Object.keys(fark).length) await api()["kayit:guncelle"](tablo, r.id, fark as never);
    }) },
    silIslemi(b, `Sil: ${ad(r)}`, `${ad(r)} silinsin mi?`, () => api()["kayit:sil"](tablo, r.id)),
  ] : []),
];

const lokKolonlari = (): Kolon<Lokasyon | LokasyonKatalogSatiri>[] => [
  { b: "Kod", d: (r) => r.kod }, { b: "Ad", d: (r) => r.ad }, { b: "Birim", d: (r) => r.birim }, { b: "Durum", d: (r) => r.durum, renk: (r) => (r.durum === "KAPALI" ? "soluk" : r.durum === "TADİLAT" ? "uyari" : undefined) },
  { b: "İl", d: (r) => r.il }, { b: "Bölge", d: (r) => r.bolge }, { b: "Konsept", d: (r) => r.konsept }, { b: "Kategori", d: (r) => r.kategori }, { b: "m²", d: (r) => r.m2, t: "sayi" }, { b: "Norm", d: (r) => r.norm_kadro, t: "sayi", top: true }, { b: "Aktif", d: (r) => r.aktif, t: "evet" },
];

export const firmalar: Ekran = {
  baslik: "Firmalar", firma: "hepsi",
  sekmeler: [
    sekme<Firma>({
      ad: "Firmalar", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["kayit:liste"]("firma", {}, ["kod"]) }),
      kolonlar: [{ b: "Kod", d: (r) => r.kod }, { b: "Unvan", d: (r) => r.unvan, g: 44 }, { b: "Kısa", d: (r) => r.kisa_kod }, { b: "Vergi no", d: (r) => r.vergi_no }, { b: "Vergi dairesi", d: (r) => r.vergi_dairesi }, { b: "Telefon", d: (r) => r.telefon }, { b: "E-posta", d: (r) => r.eposta }, { b: "Aktif", d: (r) => r.aktif, t: "evet" }],
      ayrinti: (r) => [bolum(r.unvan, FIRMA_ALAN.map((a) => cift(a.etiket, a.t === "evet" ? ((r as never)[a.ad] ? "evet" : "hayır") : (r as never)[a.ad])))],
      ac: (r, b) => { b.firmaSec(r.id); b.arac.ileti(`Çalışılan firma: ${r.unvan}`, "iyi"); },
      islemler: (r, _s, b) => [...(r ? [{ ad: `Bu firmayla çalış: ${r.kod}`, calis: () => { b.firmaSec(r.id); b.arac.ileti(`Çalışılan firma: ${r.unvan}`, "iyi"); } }] : []), ...kayitIslemleri<Firma>("firma", "firma", FIRMA_ALAN, r, b, (x) => x.unvan, () => ({}))],
    }),
    sekme<Sube>({
      ad: "SGK işyerleri", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: await api()["kayit:liste"]("sube", b.firmaId ? { firma_id: b.firmaId } : {}, ["kod"]), ek: b.firmalar }),
      kolonlar: (ek) => [{ b: "Firma", d: (r) => (ek as Firma[] | undefined)?.find((f) => f.id === r.firma_id)?.kod }, { b: "Kod", d: (r) => r.kod }, { b: "Ad", d: (r) => r.ad }, { b: "SGK sicil no", d: (r) => r.sgk_sicil_no, renk: () => undefined }, { b: "İl", d: (r) => r.il }, { b: "İlçe", d: (r) => r.ilce }, { b: "İşv. istisna", d: (r) => r.isveren_istisna_orani, t: "yuzde" }, { b: "Aktif", d: (r) => r.aktif, t: "evet" }],
      islemler: (r, _s, b) => firmaliYeni(b, (bb) => kayitIslemleri<Sube>("sube", "SGK işyeri", SUBE_ALAN, r, bb, (x) => `${x.kod} ${x.ad}`, () => ({ firma_id: bb.firmaId }), { isveren_istisna_orani: "0.05", aktif: "1" })),
    }),
    sekme<Lokasyon>({
      ad: "Çalışma lokasyonları", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: await api()["kayit:liste"]("lokasyon", b.firmaId ? { firma_id: b.firmaId } : {}, ["kod"]) }),
      kolonlar: lokKolonlari(), sabit: 2,
      islemler: (r, _s, b) => firmaliYeni(b, (bb) => kayitIslemleri<Lokasyon>("lokasyon", "lokasyon", LOK_ALAN, r, bb, (x) => `${x.kod} ${x.ad}`, () => ({ firma_id: bb.firmaId }), { birim: "MAĞAZA", durum: "NORMAL", aktif: "1" })),
    }),
  ],
};
/** Yeni kayıt bir firmaya bağlıysa ve firma seçili değilse (Tüm firmalar) firma form açılmadan önce sorulur. */
const firmaliYeni = <T extends { fn?: string; calis: () => unknown }>(b: Baglam, kur: (b: Baglam) => T[]): T[] =>
  kur(b).map((i) => (i.fn === "yeni" && !b.firmaId ? { ...i, calis: async () => { const b2 = await firmaIste(b); return b2 ? kur(b2).find((x) => x.fn === "yeni")?.calis() : false; } } : i));

// ── Tanımlar ──
const ODEME_ALAN: Alan[] = [
  { ad: "ad", etiket: "Ad", zorunlu: true, buyuk: true }, { ad: "baslangic", etiket: "Başlangıç ayı", t: "ay", zorunlu: true }, { ad: "net_mi", etiket: "Net girilir", t: "evet" }, { ad: "sgk_li", etiket: "SGK'lı", t: "evet" }, { ad: "gv_li", etiket: "Gelir vergili", t: "evet" }, { ad: "damga_li", etiket: "Damgalı", t: "evet" },
  { ad: "tekrar", etiket: "Her ay tekrarlanır", t: "evet" }, { ad: "istisna_turu", etiket: "Kısmi istisna", t: "secim", secenekler: ISTISNA_TURLERI, bosOlur: true }, { ad: "odeme_sirasi", etiket: "Ödeme sırası", t: "secim", secenekler: [{ deger: "1", etiket: "1. ödeme (ay sonu)" }, { deger: "2", etiket: "2. ödeme (mesai, prim)" }] }, { ad: "sira", etiket: "Sıra", t: "sayi" },
];
const KESINTI_ALAN: Alan[] = [
  { ad: "ad", etiket: "Ad", zorunlu: true, buyuk: true }, { ad: "baslangic", etiket: "Başlangıç ayı", t: "ay", zorunlu: true }, { ad: "sgk_matrahindan", etiket: "SGK matrahından", t: "evet" }, { ad: "gv_matrahindan", etiket: "GV matrahından", t: "evet" }, { ad: "damga_matrahindan", etiket: "Damga matrahından", t: "evet" }, { ad: "tekrar", etiket: "Her ay tekrarlanır", t: "evet" }, { ad: "sira", etiket: "Sıra", t: "sayi" },
];
const tanimSabit = (b: Baglam) => () => ({ firma_id: b.firmaId });
const tanimYukle = async <T extends "odeme_tanimi" | "kesinti_tanimi">(t: T, b: Baglam) => {
  const [g, f] = await Promise.all([api()["kayit:liste"](t, { firma_id: null }, ["sira", "ad"]), b.firmaId ? api()["kayit:liste"](t, { firma_id: b.firmaId }, ["sira", "ad"]) : Promise.resolve([])]);
  return { satirlar: [...f, ...g] };
};
const tanimIslem = <R extends OdemeTanimi | KesintiTanimi>(t: "odeme_tanimi" | "kesinti_tanimi", ad: string, alan: Alan[], r: R | null, b: Baglam) =>
  kayitIslemleri<R>(t, `${ad} (${b.firma ? b.firma.kod + " firmasına özel" : "tüm firmalar"})`, alan, r, b, (x) => `${x.ad}${x.firma_id ? "" : " (genel)"}`, tanimSabit(b), { baslangic: b.donem, net_mi: "1", sgk_li: "1", gv_li: "1", damga_li: "1", odeme_sirasi: "1", sira: "100" })
    .map((i) => ({ ...i, calis: async () => i.calis() }));

export const tanimlar: Ekran = {
  baslik: "Tanımlar", firma: "hepsi",
  sekmeler: [
    sekme<OdemeTanimi>({
      ad: "Ödemeler", anahtar: (r) => String(r.id), yukle: (b) => tanimYukle("odeme_tanimi", b),
      kolonlar: [{ b: "Ad", d: (r) => r.ad }, { b: "Kapsam", d: (r) => (r.firma_id ? "firma" : "genel"), renk: (r) => (r.firma_id ? "vurgu" : "soluk") }, { b: "Başlangıç", d: (r) => r.baslangic }, { b: "Net", d: (r) => r.net_mi, t: "evet" }, { b: "SGK", d: (r) => r.sgk_li, t: "evet" }, { b: "GV", d: (r) => r.gv_li, t: "evet" }, { b: "Damga", d: (r) => r.damga_li, t: "evet" }, { b: "Her ay", d: (r) => r.tekrar, t: "evet" }, { b: "İstisna", d: (r) => r.istisna_turu }, { b: "Ödeme", d: (r) => `${r.odeme_sirasi}.` }, { b: "Sıra", d: (r) => r.sira, t: "sayi" }],
      islemler: (r, _s, b) => tanimIslem("odeme_tanimi", "ödeme tanımı", ODEME_ALAN, r, b),
    }),
    sekme<KesintiTanimi>({
      ad: "Kesintiler", anahtar: (r) => String(r.id), yukle: (b) => tanimYukle("kesinti_tanimi", b),
      kolonlar: [{ b: "Ad", d: (r) => r.ad }, { b: "Kapsam", d: (r) => (r.firma_id ? "firma" : "genel"), renk: (r) => (r.firma_id ? "vurgu" : "soluk") }, { b: "Başlangıç", d: (r) => r.baslangic }, { b: "SGK matr.", d: (r) => r.sgk_matrahindan, t: "evet" }, { b: "GV matr.", d: (r) => r.gv_matrahindan, t: "evet" }, { b: "Damga matr.", d: (r) => r.damga_matrahindan, t: "evet" }, { b: "Her ay", d: (r) => r.tekrar, t: "evet" }, { b: "Sıra", d: (r) => r.sira, t: "sayi" }],
      islemler: (r, _s, b) => tanimIslem("kesinti_tanimi", "kesinti tanımı", KESINTI_ALAN, r, b),
    }),
    sekme<[string, string, string]>({
      ad: "Yasal parametreler", anahtar: (r) => r[0] + r[1],
      yukle: async () => {
        const p = await api()["motor:parametreler"]();
        const yuzde = (o: string) => `%${(Number(o) * 100).toLocaleString("tr-TR", { maximumFractionDigits: 3 })}`;
        return { satirlar: [...p.setler].reverse().flatMap((s): [string, string, string][] => [
          [s.baslangic, "Asgari ücret (brüt)", tl(s.asgariBrut)], [s.baslangic, "Asgari ücret GV matrahı", tl(s.asgariGvMatrahi)], [s.baslangic, "SGK tabanı", tl(s.sgkTaban)], [s.baslangic, "SGK tavanı", tl(s.sgkTavan)], [s.baslangic, "Damga vergisi oranı", yuzde(s.damgaOrani)],
          ...s.gvDilimleri.map(([u, o], i): [string, string, string] => [s.baslangic, `${i + 1}. vergi dilimi ${Number(u) > 1e12 || !Number.isFinite(Number(u)) ? "(üstü)" : `(${tl(u)} TL'ye kadar)`}`, yuzde(o)]),
          ...Object.entries(s.engelliIndirim).map(([d, t]): [string, string, string] => [s.baslangic, `Engelli indirimi ${d}. derece`, tl(t)]),
          ...Object.entries(s.gruplar).map(([g, o]): [string, string, string] => [s.baslangic, `${g}: işçi SGK / işsizlik / işveren SGK / işsizlik`, [o.isciSgk, o.isciIssizlik, o.isverenSgk, o.isverenIssizlik].map(yuzde).join(" / ")]),
        ]).concat(p.kidemTavani.map(([d, t]) => [d, "Kıdem tazminatı tavanı", (t === null ? "Açıklanmadı" : tl(t))])) };
      },
      kolonlar: [{ b: "Geçerlilik", d: (r) => r[0] }, { b: "Parametre", d: (r) => r[1], g: 64 }, { b: "Değer", d: (r) => r[2] }],
    }),
  ],
};

export const parametreler: Ekran = {
  baslik: "Parametreler",
  sekmeler: [
    sekme<LokasyonKatalogSatiri>({
      ad: "Lokasyon kataloğu", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["lokasyon:katalog"]() }), sabit: 2,
      kolonlar: [{ b: "Firma", d: (r) => r.firmaKod }, ...(lokKolonlari() as Kolon<LokasyonKatalogSatiri>[]), { b: "Gruplar", d: (r) => r.gruplar.map((g) => g.grupAd).join(", ") }],
      islemler: (r, _s, b) => (r ? kayitIslemleri("lokasyon", "lokasyon", LOK_ALAN, r, b, (x) => `${x.kod} ${x.ad}`, () => ({ firma_id: r.firma_id }), { birim: "MAĞAZA", durum: "NORMAL", aktif: "1" }) : []),
    }),
    sekme<LokasyonTipi>({ ad: "Lokasyon tipleri", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["lokasyon:tipListe"]() }), kolonlar: [{ b: "Kod", d: (r) => r.kod }, { b: "Ad", d: (r) => r.ad }, { b: "Gruplamalı", d: (r) => r.gruplamali, t: "evet" }, { b: "Sistem", d: (r) => r.sistem, t: "evet" }, { b: "Açıklama", d: (r) => r.aciklama, g: 60 }] }),
    sekme<LokasyonGrupDetay>({ ad: "Lokasyon grupları", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["lokasyon:grupListe"]() }), kolonlar: [{ b: "Tip", d: (r) => r.tipAd }, { b: "Kod", d: (r) => r.kod }, { b: "Ad", d: (r) => r.ad }, { b: "Lokasyon", d: (r) => r.uyeIds.length, t: "sayi", top: true }] }),
  ],
};

// ── Veritabanı ──
export const sorguEkrani = (ad: string, sql: string): Ekran => ({
  baslik: ad,
  sekmeler: [sekme<unknown[]>({
    ad: "Sonuç", anahtar: (r) => JSON.stringify(r).slice(0, 200),
    yukle: async () => { const s = await api()["db:sorgu"](sql, {}, 2000); return { satirlar: s.satirlar, ek: s.kolonlar, ozet: [["Satır", String(s.satirlar.length)], ["Süre", `${Math.round(s.sureMs)} ms`]], uyarilar: s.kesildi ? [`Yalnız ilk ${s.sinir} satır gösteriliyor.`] : [] }; },
    kolonlar: (ek) => ((ek as string[] | undefined) ?? []).map((k, i) => ({ b: k, d: (r: unknown[]) => r[i], t: "metin" as const })),
  })],
});
const sorguYaz = async (b: Baglam, ilk = "") => {
  const d = await b.arac.form("SQL sorgusu", [{ ad: "sql", etiket: "Sorgu", t: "uzun", zorunlu: true }], { sql: ilk }, { aciklama: "Yalnız okuma (SELECT). F10 çalıştırır.", dugme: "Çalıştır" });
  if (d) b.arac.ac(sorguEkrani("Sorgu sonucu", d.sql!));
};
export const db: Ekran = {
  baslik: "Database",
  sekmeler: [
    sekme<SemaNesnesi>({
      ad: "Tablolar", anahtar: (r) => r.ad, yukle: async () => { const s = await api()["db:sema"](); return { satirlar: s.tablolar, ozet: [["Şema sürümü", String(s.surum)]] }; },
      kolonlar: [{ b: "Ad", d: (r) => r.ad }, { b: "Tür", d: (r) => r.tur }, { b: "Satır", d: (r) => r.satirSayisi, t: "sayi" }, { b: "Kolonlar", d: (r) => r.kolonlar.map((k) => k.ad).join(", "), g: 80 }],
      ayrinti: (r) => [bolum("Kolonlar", r.kolonlar.map((k) => cift(k.ad, `${k.tip}${k.birincilAnahtar ? " PK" : ""}${k.bosOlamaz ? " NOT NULL" : ""}`)))],
      ac: (r, b) => b.arac.ac(sorguEkrani(r.ad, `SELECT * FROM ${r.ad}`)),
      islemler: (r, _s, b) => [{ ad: "Yeni sorgu yaz", fn: "yeni", calis: () => sorguYaz(b, r ? `SELECT * FROM ${r.ad}` : "") }],
    }),
    sekme<SorguSablonu>({
      ad: "Kayıtlı sorgular", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["kayit:liste"]("sorgu_sablonu", {}, ["klasor", "ad"]) }),
      kolonlar: [{ b: "Klasör", d: (r) => r.klasor }, { b: "Ad", d: (r) => r.ad, g: 44 }, { b: "Açıklama", d: (r) => r.aciklama, g: 70 }],
      ayrinti: (r) => [bolum(r.ad, [cift("SQL", r.sql)])], ac: (r, b) => (/:\w+/.test(r.sql) ? sorguYaz(b, r.sql) : b.arac.ac(sorguEkrani(r.ad, r.sql))),
      islemler: (r, _s, b) => [{ ad: "Yeni sorgu yaz", fn: "yeni", calis: () => sorguYaz(b) }, ...(r ? [{ ad: "Sorguyu düzenleyip çalıştır", fn: "duzenle" as const, calis: () => sorguYaz(b, r.sql) }] : [])],
    }),
  ],
};

// ── Ayarlar ──
/** Tarayıcı sürümünde bilgisayara özel ayar, kopya klasörü ve geri yükleme yoktur. */
const web = () => kullaniciIzinleri() !== null;
const izinli = (izin: string) => kullaniciIzinleri()?.includes(izin) ?? true;
const YENIDEN = "Kaydedildi. Uygulamayı yeniden başlatınca geçerli olur.";
async function ayarForm(b: Baglam) {
  const a = await api()["ayar:oku"]();
  const tam = (d: string) => (/^[1-9]\d*$/.test(d) ? null : "1 veya daha büyük bir sayı yazın");
  return formKaydet(b, "Bu bilgisayarın ayarları", [
    { ad: "kullanici", etiket: "Kullanıcı adı", zorunlu: true, ipucu: "denetim izine yazılır" }, { ad: "mod", etiket: "Çalışma biçimi", t: "secim", secenekler: [{ deger: "duzenle", etiket: "Düzenleme (ana bilgisayar)" }, { deger: "goruntule", etiket: "Görüntüleme (salt okunur)" }] },
    { ad: "klasor", etiket: "Ortak kopya klasörü", ipucu: "boş = kopya yayınlanmaz" }, { ad: "aralik", etiket: "Kopya aralığı (dakika)", denetle: tam }, { ad: "yedek", etiket: "Saklanacak yedek sayısı", denetle: tam },
  ], { kullanici: a.kullanici, mod: a.mod, klasor: a.kopyaKlasoru ?? "", aralik: String(a.kopyaAraligiDk), yedek: String(a.yedekSayisi) },
  (d) => api()["ayar:kaydet"]({ ...a, kullanici: d.kullanici!, mod: d.mod as typeof a.mod, kopyaKlasoru: bosNull(d.klasor), kopyaAraligiDk: Number(d.aralik), yedekSayisi: Number(d.yedek) }), { bitti: YENIDEN });
}
async function klasorSec(b: Baglam) {
  const k = await api()["dosya:klasorSec"]();
  if (!k) return b.arac.ileti("Klasör seçilmedi.", "soluk");
  await api()["ayar:kaydet"]({ ...(await api()["ayar:oku"]()), kopyaKlasoru: k });
  b.arac.ileti(YENIDEN, "iyi");
}
const geriYukle = (b: Baglam, r: { dosya: string; zaman: string }) => onayla(b, `${new Date(r.zaman).toLocaleString("tr-TR")} tarihli yedek geri yüklensin mi?`, () => api()["uygulama:geriYukle"](r.dosya), (s: { oncekiYedek: string }) => `Geri yüklendi. Önceki hâl yedeklendi: ${s.oncekiYedek.split(/[\\/]/).pop()}`, { tehlike: true, aciklama: "O tarihten sonra yapılan bütün değişiklikler görünmez olur. Şimdiki veritabanı önce yedeklenir." });
export const ayarlar: Ekran = {
  baslik: "Ayarlar",
  sekmeler: [
    sekme<[string, string]>({
      ad: "Genel", anahtar: (r) => r[0],
      yukle: async () => { const u = await api()["uygulama:bilgi"](); return { satirlar: [["Sürüm", u.surum], ["Kullanıcı", u.kullanici], ["Çalışma biçimi", u.mod === "duzenle" ? "Düzenleme" : "Görüntüleme"], ["Veritabanı", u.vtYolu], ["Şema sürümü", String(u.vtSurum)], ["Ortak kopya klasörü", u.kopyaKlasoru ?? "yok"], ["Son kopya", u.sonKopya ?? "yok"]] }; },
      kolonlar: [{ b: "Ayar", d: (r) => r[0] }, { b: "Değer", d: (r) => r[1], g: 90 }],
      islemler: (_r, _s, b) => (web() ? [] : [{ ad: "Kullanıcı, mod, kopya ve yedek ayarları", fn: "duzenle", calis: () => ayarForm(b) }, { ad: "Ortak kopya klasörünü seç", calis: () => klasorSec(b) }, { ad: "Görüntüleyici kopyasını şimdi yayınla", yazma: true, calis: async () => { const y = await api()["uygulama:kopyaAl"](); b.arac.ileti(y ? "Kopya yayınlandı." : "Ortak klasör seçilmemiş.", y ? "iyi" : "uyari"); } }]),
    }),
    sekme<KontrolSonucu>({
      ad: "Veri kontrolü", anahtar: (r) => r.kod, yukle: async () => { const l = await api()["uygulama:veriKontrol"](); return { satirlar: l, ozet: [["Sorunlu kural", String(l.filter((x) => x.adet).length), l.some((x) => x.adet) ? "uyari" : "iyi"]] }; },
      kolonlar: [{ b: "Kural", d: (r) => r.baslik, g: 80 }, { b: "Durum", d: (r) => (r.adet ? r.seviye : "tamam"), renk: (r) => (!r.adet ? "iyi" : r.seviye === "HATA" ? "hata" : "uyari") }, { b: "Adet", d: (r) => r.adet, t: "sayi" }],
      ayrinti: (r) => [bolum(r.baslik, r.ornekler.length ? r.ornekler.map((o, i) => cift(String(i + 1), o)) : [["", "Sorun yok", "iyi"]])],
    }),
    sekme<{ dosya: string; zaman: string; boyut: number }>({
      ad: "Yedekler", anahtar: (r) => r.dosya, yukle: async () => (izinli("yedek.yonet") ? { satirlar: await api()["uygulama:yedekler"]() } : { satirlar: [], uyarilar: ["Yedekleri görme izniniz yok; yöneticiye başvurun."] }), bos: "Henüz yedek yok.",
      kolonlar: [{ b: "Dosya", d: (r) => r.dosya.split(/[\\/]/).pop(), g: 60 }, { b: "Zaman", d: (r) => r.zaman }, { b: "MB", d: (r) => Math.round((r.boyut / 1048576) * 10) / 10, t: "sayi" }],
      islemler: (r, _s, b) => (!izinli("yedek.yonet") ? [] : [{ ad: "Şimdi yedek al", fn: "yeni", yazma: true, calis: async () => { const y = await api()["uygulama:yedekAl"](); b.arac.ileti(`Yedek alındı: ${y.dosya.split(/[\\/]/).pop()}`, "iyi"); } }, ...(r && !web() ? [{ ad: `Geri yükle: ${new Date(r.zaman).toLocaleString("tr-TR")}`, yazma: true, calis: () => geriYukle(b, r) }] : [])]),
    }),
    sekme<[number, string]>({ ad: "Günlük", anahtar: (r) => String(r[0]), yukle: async () => ({ satirlar: (await api()["uygulama:gunluk"](1000)).satirlar.map((x, i): [number, string] => [i + 1, x]).reverse() }), kolonlar: [{ b: "No", d: (r) => r[0], t: "sayi" }, { b: "Satır", d: (r) => r[1], g: 200, renk: (r) => (/error|hata/i.test(r[1]) ? "hata" : undefined) }] }),
    degisiklikler(),
  ],
};

export const yardim: Ekran = {
  baslik: "Yardım",
  sekmeler: [...[["Tuşlar", () => klasikTuslar], ["Vim tuşları (isteğe bağlı)", vimTuslar]].map(([ad, l]) => sekme<[string, string, string]>({
    ad: ad as string, anahtar: (r) => r.join(), yukle: async () => ({ satirlar: (l as typeof vimTuslar)().flatMap((x) => x.s.map(([t, a]): [string, string, string] => [t, a, x.b])) }),
    kolonlar: [{ b: "Tuş", d: (r) => r[0] }, { b: "Ne yapar", d: (r) => r[1], g: 74 }, { b: "Bölüm", d: (r) => r[2], g: 50 }],
  })), sekme<(typeof KOMUTLAR)[number]>({
    ad: "Komut paneli (Ctrl `)", anahtar: (r) => r.ad, yukle: async () => ({ satirlar: KOMUTLAR }),
    kolonlar: [{ b: "Komut", d: (r) => r.ad }, { b: "Ne yapar", d: (r) => r.aciklama, g: 74 }, { b: "Örnek", d: (r) => r.ornek, g: 60 }, { b: "Tür", d: (r) => r.tur }, { b: "Bölüm", d: (r) => r.grup }],
  })],
};

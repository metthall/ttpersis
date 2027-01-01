/** Aylık bordro (yerinde giriş), ödeme takibi, modül önerileri, satış geçmişi. */
import type { BordroDonemi, BordroSatiri, ModulOnerisiSatiri, OdemeSatiri, SatisDosyasi, SatisKisiAyi, SatisKisisi, SatisMagazasi } from "../../../../shared/api";
import { yuzde } from "@/sayfalar/prim/ortak";
import { islemIzni } from "@/lib/alan-izin";
import { tl } from "@/lib/bicim";

import { AY_ADI } from "@/lib/donem";
import { elleMi, puantajYaz } from "../puantajYaz";
import { sekme, type Baglam, type Bolum, type Cift, type Ekran, type FormDegeri, type Islem, type Kolon } from "../tipler";
import { api, bolum, cift, dosya, formKaydet, onayla, para, topla } from "./ortak";
import { personelDuzenle } from "./personel";

const son = (r: BordroSatiri, k: string): unknown => r.sonuc?.[k];
const ayAdi = (b: Baglam) => `${AY_ADI[b.ay - 1]} ${b.yil}`;
const kisa = (ad: string) => ad.replace(/ KESİNTİSİ$/, "").replace(/ TAZMİNATI$/, " TAZ.").replace(/ÜCRETİ/, "ÜCR.");

const kaydet = (b: Baglam, l: BordroSatiri[], kolon: string, t: string, veri: BordroDonemi) => {
  if (veri.durum === "KİLİTLİ" || l.some((r) => r.kilitli)) throw new Error("Kilitli bordro düzenlenemez; önce seçili kişilerin bordro kilidini açın.");
  const tekrarli = new Set(veri.tekrarKalemleri);
  return api()["bordro:puantajKaydet"](veri.firmaId, veri.yil, veri.ay, l.map((r) => ({ personelId: r.personelId, istihdamId: r.istihdamId, surum: (r as BordroSatiri & { kayitSurum?: number | null }).kayitSurum, puantaj: puantajYaz(r.puantaj, kolon, t, tekrarli) })));
};
function girisKolonu(b: string, kolon: string, t: Kolon<BordroSatiri>["t"], d: (r: BordroSatiri) => number, veri: BordroDonemi, bg: () => Baglam): Kolon<BordroSatiri> {
  const tekrarli = new Set(veri.tekrarKalemleri);
  const acik = veri.durum !== "KİLİTLİ";
  return {
    b, t, d, top: true, renk: (r) => (d(r) && !elleMi(r.puantaj, kolon, tekrarli) ? "soluk" : undefined),
    duzAcik: (r) => !r.kilitli,
    duzMetin: (r) => { const v = d(r); return !v && !elleMi(r.puantaj, kolon, tekrarli) ? "" : !v && !tekrarli.has(kolon) ? "" : t === "kurus" ? para(v) : String(v).replace(".", ","); },
    ...(acik ? { duz: (r: BordroSatiri, m: string) => kaydet(bg(), [r], kolon, m, veri) } : {}),
  };
}
const HESAP: [string, string][] = [["Aylık brüt", "aylikBrut"], ["Fazla mesai brüt", "fazlaMesaiBrut"], ["Diğer ödeme brüt", "sairOdemeBrut"], ["Brüt toplam", "brutToplam"], ["SGK matrahı", "sgkMatrahi"], ["İşçi SGK", "isciSgk"], ["İşçi işsizlik", "isciIssizlik"], ["Vergi indirimi", "vergiIndirimi"], ["GV matrahı", "gvMatrahi"], ["Gelir vergisi", "gelirVergisi"], ["Asgari istisna", "asgariIstisna"], ["Ödenecek GV", "odenecekGv"], ["Damga vergisi", "damga"], ["Diğer kesinti", "sairKesinti"], ["Net ödenecek", "netOdenecek"]];
const ISVEREN: [string, string][] = [["SGK işveren", "isverenSgk"], ["İşsizlik işveren", "isverenIssizlik"], ["SGK istisnası", "isverenIstisna"], ["Toplam maliyet", "toplamMaliyet"]];
const tutarlar = (r: BordroSatiri, l: [string, string][]): Cift[] => l.filter(([, k]) => son(r, k) !== undefined).map(([e, k]) => cift(e, tl(son(r, k) as string), k === "netOdenecek" ? "iyi" : k === "brutToplam" || k === "toplamMaliyet" ? "vurgu" : undefined));
const kalemler = (l: Record<string, number>): Cift[] => Object.entries(l).filter(([, v]) => v).map(([k, v]) => cift(k, para(v)));
const bordroAyrinti = (r: BordroSatiri): Bolum[] => [
  ...(r.hata ? [bolum("Hata", [cift("!", r.hata, "hata")])] : []),
  bolum("Puantaj", [cift("Prim günü", `${r.puantaj.primGunu}${r.puantaj.primGunuElle ? ` (elle, otomatik ${r.otomatikGun})` : ""}`), ...(r.izin ? [cift("İzin", `${r.izin.ozet}${r.izin.neden ? ` · ${r.izin.neden}` : ""}`)] : []), cift("Fazla mesai", `${r.puantaj.fm1Saat} / ${r.puantaj.fm2Saat} saat`), cift("Ücret", `${para(r.ucretKurus)} ${r.tahakkukSekli}`)]),
  ...(kalemler(r.puantaj.odemeler).length ? [bolum("Ek ödemeler", kalemler(r.puantaj.odemeler))] : []), ...(kalemler(r.puantaj.kesintiler).length ? [bolum("Kesintiler", kalemler(r.puantaj.kesintiler))] : []),
  bolum("Hesap", tutarlar(r, HESAP)), bolum("İşveren", tutarlar(r, ISVEREN)),
  bolum("Devir", [cift("GV matrahı", tl(r.devirMatrah)), cift("A.Ü. matrahı", tl(r.auDevirMatrah)), cift("Kaynak", r.devirKaynagi)]),
];

/** Kalemi seçili kişilere toplu yazar (bordroda henüz kullanılmayan kalem de böyle açılır). */
async function kalemEkle(b: Baglam, l: BordroSatiri[], veri: BordroDonemi) {
  const o = [...veri.odemeTanimlari.map((a) => ({ deger: `o:${a}`, etiket: `Ödeme   ${a}` })), ...veri.kesintiTanimlari.map((a) => ({ deger: `k:${a}`, etiket: `Kesinti ${a}` }))];
  return formKaydet(b, "Ek ödeme / kesinti gir", [
    { ad: "kalem", etiket: "Kalem", t: "secim", zorunlu: true, secenekler: o }, { ad: "tutar", etiket: "Tutar", t: "kurus", ipucu: "boş: elle girileni kaldırır" },
  ], { kalem: "", tutar: "" }, (d) => kaydet(b, l, d.kalem!, d.tutar!, veri), { aciklama: l.length === 1 ? `${l[0]!.ad} ${l[0]!.soyad}` : `İşaretli ${l.length} kişinin her birine aynı tutar yazılır.` });
}

const ODEME_RENK = { onerildi: "uyari", onaylandi: "iyi", reddedildi: "hata", geri_alindi: "soluk", dustu: "soluk" } as const;
const ODEME_AD = { onerildi: "Bekliyor", onaylandi: "Bordroda", reddedildi: "Reddedildi", geri_alindi: "Geri alındı", dustu: "Düştü" } as const;

export const bordro: Ekran = {
  baslik: "Aylık Bordro", firma: "tek", donem: "ay",
  sekmeler: [
    sekme<BordroSatiri>({
      ad: "Bordro", anahtar: (r) => r.anahtar, sabit: 1,
      yukle: async (b) => {
        const v = await api()["bordro:getir"](b.firmaId!, b.yil, b.ay);
        const t = (k: string) => tl(v.satirlar.reduce((x, r) => x + Number(son(r, k) ?? 0), 0).toFixed(2));
        return {
          satirlar: v.satirlar, ek: { v, b }, uyarilar: v.uyarilar,
          ozet: [["Durum", v.durum, v.durum === "KİLİTLİ" ? "iyi" : "uyari"], ["Kişi", String(v.satirlar.length)], ["Brüt", t("brutToplam")], ["Net", t("netOdenecek"), "iyi"], ["Maliyet", t("toplamMaliyet"), "vurgu"]],
        };
      },
      kolonlar: (ek) => {
        if (!ek) return [{ b: "Ad Soyad", d: (r) => `${r.kilitli ? "🔒 " : ""}${r.ad} ${r.soyad}` }];
        const { v, b } = ek as { v: BordroDonemi; b: Baglam };
        const bg = () => b;
        const g = (ad: string, k: string, t: Kolon<BordroSatiri>["t"], d: (r: BordroSatiri) => number) => girisKolonu(ad, k, t, d, v, bg);
        const s = (ad: string, k: string, renk?: Kolon<BordroSatiri>["renk"]): Kolon<BordroSatiri> => ({ b: ad, d: (r) => son(r, k), t: "tutar", top: true, renk });
        return [
          { b: "Ad Soyad", d: (r) => `${r.kilitli ? "🔒 " : ""}${r.ad} ${r.soyad}`, renk: (r) => (r.hata ? "hata" : undefined) },
          ...(new Set(v.satirlar.map((r) => r.subeId)).size > 1 ? [{ b: "Şube", d: (r: BordroSatiri) => r.subeAdi, g: 16 }] : []),
          { b: "Ücret", d: (r) => r.ucretKurus, t: "kurus", renk: () => "soluk" as const },
          { ...g("Gün", "gun", "sayi", (r) => r.puantaj.primGunu), top: false }, g("FM1", "fm1", "sayi", (r) => Number(r.puantaj.fm1Saat)), g("FM2", "fm2", "sayi", (r) => Number(r.puantaj.fm2Saat)),
          ...v.kullanilanOdemeler.map((a) => g(kisa(a), `o:${a}`, "kurus", (r) => r.puantaj.odemeler[a] ?? 0)),
          ...v.kullanilanKesintiler.map((a) => g(kisa(a), `k:${a}`, "kurus", (r) => r.puantaj.kesintiler[a] ?? 0)),
          s("Net ödenecek", "netOdenecek", () => "iyi"), s("Brüt", "brutToplam"), s("İşçi SGK", "isciSgk"), s("GV matrahı", "gvMatrahi"), s("Öden. GV", "odenecekGv"), s("Damga", "damga"), s("Maliyet", "toplamMaliyet"), { b: "Lokasyon", d: (r) => r.lokasyonAdi },
        ];
      },
      ayrinti: bordroAyrinti,
      ac: (r, b) => void b.arac.bilgi(`${r.ad} ${r.soyad}`, bordroAyrinti(r)),
      islemler: (r, secili, b, ek): Islem[] => {
        const v = (ek as { v: BordroDonemi }).v;
        const kilitli = v.durum === "KİLİTLİ";
        const f = b.firmaId!;
        const kisiler = [...new Set(secili.map((x) => x.personelId))];
        return [
          ...(!kilitli && r && !secili.some((s) => s.kilitli) && !r.kilitli ? [{ ad: secili.length > 1 ? `Ek ödeme / kesinti gir (${secili.length} kişi)` : "Ek ödeme / kesinti gir", fn: "yeni" as const, yazma: true, calis: () => kalemEkle(b, secili, v) }] : []),
          ...(r ? [{ ad: `Personel kartı: ${r.ad} ${r.soyad}`, fn: "duzenle" as const, yazma: true, calis: () => personelDuzenle(b, r.personelId) }, { ad: "Bordro hesabının dökümü", calis: () => b.arac.bilgi(`${r.ad} ${r.soyad}`, bordroAyrinti(r)) }] : []),
          ...(islemIzni("bordro.kilitle") ? [
            kilitli
              ? { ad: `Kilidi aç: ${ayAdi(b)}`, yazma: true, calis: () => onayla(b, `${ayAdi(b)} bordrosunun kilidi açılsın mı?`, () => api()["bordro:kilidiAc"](f, b.yil, b.ay), "Kilit açıldı.", { tehlike: true, aciklama: "Bordro yeniden düzenlenebilir hale gelir ve kart değişiklikleri yansır. İşlem denetim izine yazılır." }) }
              : { ad: `Ayı kilitle: ${ayAdi(b)}`, yazma: true, calis: () => onayla(b, `${ayAdi(b)} bordrosu kilitlensin mi?`, () => api()["bordro:kilitle"](f, b.yil, b.ay), "Bordro kilitlendi.", { aciklama: "Tüm personelin bordrosu güncel kart bilgileriyle son kez hesaplanıp dondurulur. Sonraki ayın devreden matrahları bu aydan alınır." }) },
            { ad: `${b.yil} yılının kayıtlı aylarını kilitle`, yazma: true, calis: () => onayla(b, `${b.yil} yılının kayıtlı ayları kilitlensin mi?`, () => api()["bordro:yilKilidi"](f, b.yil, true), "Kayıtlı aylar kilitlendi.", { aciklama: "Önce yedek alınır. Kayıtlı taslak bulunan her ay yeniden hesaplanıp sırayla kilitlenir. Kayıtsız aylar atlanır." }) },
            { ad: `${b.yil} yılının tüm kilitlerini aç`, yazma: true, calis: () => onayla(b, `${b.yil} yılının tüm ay kilitleri açılsın mı?`, () => api()["bordro:yilKilidi"](f, b.yil, false), "Yıl kilitleri açıldı.", { tehlike: true, aciklama: "Önce yedek alınır. Kilitli aylar son aydan başlayarak düzenlemeye açılır." }) },
          ] : []),
          ...(islemIzni("cikti.dokum") ? [{ ad: "Bordro dökümü (PDF)", calis: () => dosya(b, () => api()["bordro:cikti"](f, b.yil, b.ay, "dokum")) }] : []),
          ...(islemIzni("cikti.pusula") ? [{ ad: secili.length ? `Ücret pusulası (PDF): ${kisiler.length === 1 ? "bu kişi" : `${kisiler.length} kişi`}` : "Ücret pusulası (PDF)", calis: () => dosya(b, () => api()["bordro:cikti"](f, b.yil, b.ay, "pusula", kisiler)) }, { ad: "Ücret pusulası (PDF): herkes", calis: () => dosya(b, () => api()["bordro:cikti"](f, b.yil, b.ay, "pusula")) }] : []),
          { ad: "Excel'e aktar", calis: () => dosya(b, () => api()["bordro:cikti"](f, b.yil, b.ay, "excel")) },
        ];
      },
      bos: "Bu ayda çalışan personel yok.",
    }),
    sekme<OdemeSatiri>({
      ad: "Ödeme takibi", anahtar: (r) => String(r.personelId),
      yukle: async (b) => {
        const v = await api()["odeme:ay"](b.firmaId!, b.yil, b.ay);
        const eksi = v.satirlar.filter((r) => r.cozulmemisEksi).length;
        return { satirlar: v.satirlar, ek: v.netOdemeKalemleri, ozet: [["1. ödeme", para(topla(v.satirlar, (r) => r.birinciKurus ?? r.onerilenBirinciKurus))], ["2. ödeme", para(topla(v.satirlar, (r) => r.ikinciKurus))], ["Sabitlenen", `${v.satirlar.filter((r) => r.birinciKurus !== null).length}/${v.satirlar.length}`]], uyarilar: eksi ? [`${eksi} kişide çözülmemiş eksi fark var; çözülmeden ay kilitlenmez.`] : [] };
      },
      kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Sicil", d: (r) => r.sicil }, { b: "Şube", d: (r) => r.subeAdi, g: 16 }, { b: "Son net", d: (r) => r.sonNetKurus, t: "kurus", top: true }, { b: "1. ödeme", d: (r) => r.birinciKurus ?? r.onerilenBirinciKurus, t: "kurus", top: true, renk: (r) => (r.birinciKurus === null ? "soluk" : undefined) }, { b: "Sabit", d: (r) => r.birinciKurus !== null, t: "evet" }, { b: "2. ödeme", d: (r) => r.ikinciKurus, t: "kurus", top: true, renk: (r) => (r.cozulmemisEksi ? "hata" : undefined) }, { b: "Eksi fark", d: (r) => (r.cozulmemisEksi ? "çözülmedi" : r.eksiKarar?.tur ?? ""), renk: (r) => (r.cozulmemisEksi ? "hata" : "iyi") }],
      ayrinti: (r) => [bolum("Ödeme", [cift("Son net", para(r.sonNetKurus)), cift("1. ödeme", para(r.birinciKurus ?? r.onerilenBirinciKurus)), cift("Sabitleyen", r.birinciKullanici), cift("2. ödeme", para(r.ikinciKurus))]), bolum("Kalemler (net)", r.kalemler.map((k) => cift(`${k.sira}. ${k.ad}`, para(k.netKurus), k.degisti ? "uyari" : undefined)))],
      islemler: (r, secili, b, ek) => {
        const f = b.firmaId!;
        const acik = secili.filter((x) => x.birinciKurus === null), sabit = secili.filter((x) => x.birinciKurus !== null);
        const ids = (l: OdemeSatiri[]) => l.map((x) => x.personelId);
        return !r ? [] : [
          ...(acik.length ? [{ ad: `1. ödemeyi sabitle (${acik.length} kişi)`, fn: "yeni" as const, yazma: true, calis: () => onayla(b, `${acik.length} kişinin 1. ödemesi sabitlensin mi?`, () => api()["odeme:birinciSabitle"](f, b.yil, b.ay, acik.map((x) => ({ personelId: x.personelId }))), (s: { sabitlenen: number; toplamKurus: number }) => `${s.sabitlenen} kişi sabitlendi: ${para(s.toplamKurus)} TL`) }] : []),
          ...(sabit.length ? [{ ad: `1. ödeme sabitini aç (${sabit.length} kişi)`, yazma: true, calis: () => onayla(b, `${sabit.length} kişinin 1. ödeme sabiti açılsın mı?`, () => api()["odeme:birinciAc"](f, b.yil, b.ay, ids(sabit)), "Açıldı.", { tehlike: true }) }] : []),
          { ad: `Kalemin ödeme sırasını değiştir: ${r.ad}`, yazma: true, calis: async () => {
            const k = await b.arac.sec("Kalem", r.kalemler.map((x) => ({ deger: x.ad, etiket: `${x.sira}. ödemede  ${x.ad}  ${para(x.netKurus)}` })));
            if (!k) return false;
            const s = await b.arac.sec(k, [{ deger: "1", etiket: "1. ödemede" }, { deger: "2", etiket: "2. ödemede" }, { deger: "", etiket: "Tanımdaki sıra" }]);
            if (s === null) return false;
            await api()["odeme:kalemSirasi"](f, b.yil, b.ay, r.personelId, k, s ? (Number(s) as 1 | 2) : null);
          } },
          ...(r.cozulmemisEksi ? [{ ad: "Eksi farkı çöz", fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, `Eksi fark: ${r.ad} (${para(r.ikinciKurus)})`, [
            { ad: "tur", etiket: "Çözüm", t: "secim", secenekler: [{ deger: "AVANS", etiket: "196 Avans olarak sonraki aydan kes" }, { deger: "TAMAMLA", etiket: "Ek ödemeyle tamamla" }] }, { ad: "ay", etiket: "Kesinti ayı", t: "ay", ipucu: "avans için; boş: sonraki ay" }, { ad: "kalem", etiket: "Ödeme kalemi", t: "secim", bosOlur: true, secenekler: ek as string[], ipucu: "tamamlama için; boş: varsayılan" },
          ], { tur: "AVANS", ay: "", kalem: "" }, (d) => api()["odeme:eksiCoz"](f, b.yil, b.ay, d.tur === "AVANS" ? { personelId: r.personelId, tur: "AVANS", kesintiDonemi: d.ay || undefined } : { personelId: r.personelId, tur: "TAMAMLA", kalem: d.kalem || undefined })) }] : []),
          ...(r.eksiKarar ? [{ ad: "Eksi fark çözümünü geri al", fn: "sil" as const, yazma: true, calis: () => onayla(b, `${r.ad} için eksi fark çözümü geri alınsın mı?`, () => api()["odeme:eksiGeriAl"](f, b.yil, b.ay, [r.personelId]), "Geri alındı.", { tehlike: true }) }] : []),
        ];
      },
    }),
    sekme<ModulOnerisiSatiri>({
      ad: "Modül önerileri", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: await api()["oneri:liste"](b.firmaId!, b.yil, b.ay) }), bos: "Bu ay için modüllerden (prim, satış) gelen öneri yok.",
      kolonlar: [{ b: "Ad Soyad", d: (r) => r.adSoyad }, { b: "Modül", d: (r) => r.modul }, { b: "Kalem", d: (r) => r.kalem }, { b: "Net tutar", d: (r) => r.netKurus, t: "kurus", top: true }, { b: "Durum", d: (r) => ODEME_AD[r.durum], renk: (r) => ODEME_RENK[r.durum] }, { b: "Öneren", d: (r) => r.oneren }, { b: "Karar veren", d: (r) => r.kararVeren }],
      islemler: (_r, secili, b) => {
        const f = b.firmaId!;
        const bek = secili.filter((x) => x.durum === "onerildi").map((x) => x.id), ona = secili.filter((x) => x.durum === "onaylandi").map((x) => x.id);
        return [
          ...(bek.length ? [{ ad: `Bordroya işle (${bek.length} öneri)`, fn: "yeni" as const, yazma: true, calis: async () => {
            if (!(await b.arac.onay(`${bek.length} öneri bordroya yazılsın mı?`, { aciklama: "Önce yedek alınır." }))) return false;
            let s = await api()["oneri:onayla"](f, b.yil, b.ay, bek);
            if (s.cakisan.length) {
              if (!(await b.arac.onay(`${s.cakisan.length} kişide bu kalem bordroda zaten dolu. Üzerine yazılsın mı?`, { tehlike: true, aciklama: s.cakisan.slice(0, 5).map((c) => `${c.adSoyad}: ${para(c.mevcutKurus)} yerine ${para(c.yeniKurus)}`).join("\n") }))) return false;
              s = await api()["oneri:onayla"](f, b.yil, b.ay, bek, true);
            }
            b.arac.ileti(`${s.onaylanan} kişinin tutarı bordroya yazıldı: net ${para(s.toplamKurus)} TL`, "iyi");
          } }, { ad: `Reddet (${bek.length} öneri)`, fn: "sil" as const, yazma: true, calis: () => formKaydet(b, "Önerileri reddet", [{ ad: "neden", etiket: "Neden", zorunlu: true }], { neden: "" }, (d) => api()["oneri:reddet"](f, b.yil, b.ay, bek, d.neden!), { dugme: "Reddet", bitti: "Reddedildi." }) }] : []),
          ...(ona.length ? [{ ad: `Bordrodan geri al (${ona.length} öneri)`, yazma: true, calis: () => onayla(b, `${ona.length} öneri bordrodan geri alınsın mı?`, () => api()["oneri:geriAl"](f, b.yil, b.ay, ona), (s: { geriAlinan: number; degisen: unknown[] }) => `${s.geriAlinan} geri alındı${s.degisen.length ? `; ${s.degisen.length} kişide tutar sonradan değiştiği için bırakıldı` : ""}.`, { tehlike: true }) }] : []),
        ];
      },
    }),
  ],
};

// ── Satış geçmişi ──
const ayKisa = (d: string) => `${d.slice(5)}.${d.slice(2, 4)}`;
const aylikKolon = <R extends { net: number[] }>(aylar: string[]): Kolon<R>[] => [{ b: "Toplam", d: (r) => topla(r.net, (x) => x), t: "kurus", top: true, renk: () => "vurgu" }, ...aylar.map((a, i): Kolon<R> => ({ b: ayKisa(a), d: (r) => r.net[i] ?? 0, t: "kurus", top: true })).reverse()];
const satisKisi = (k: SatisKisisi): Ekran => ({ baslik: k.ad, sekmeler: [sekme<SatisKisiAyi>({ ad: "Aylar", anahtar: (r) => r.donem + r.magaza, yukle: async () => ({ satirlar: await api()["satis:kisi"](k.kisi) }), kolonlar: [{ b: "Ay", d: (r) => r.donem }, { b: "Mağaza", d: (r) => r.magaza }, { b: "Satış", d: (r) => r.satisKurus, t: "kurus", top: true }, { b: "İade", d: (r) => r.iadeKurus, t: "kurus", top: true }, { b: "Net", d: (r) => r.netKurus, t: "kurus", top: true }, { b: "Kota", d: (r) => r.kotaKurus, t: "kurus" }, { b: "Başarı", d: (r) => (r.basari ? yuzde(r.basari) : "") }, { b: "Ürün", d: (r) => r.urun, t: "sayi" }, { b: "Belge", d: (r) => r.belge, t: "sayi" }] })] });
const yilAraligi = (b: Baglam): [string, string] => [`${b.yil}-01`, `${b.yil}-12`];
/** Dosyalar sırayla okunur; ayı anlaşılamayan dosyada ay sorulur, biri okunamazsa diğerleri devam eder. */
async function satisDosyaAl(b: Baglam) {
  const yollar = await api()["dosya:excellerSec"]();
  if (!yollar.length) { b.arac.ileti("Dosya seçilmedi.", "soluk"); return false; }
  const sonuc: Cift[] = [];
  for (const [i, yol] of yollar.entries()) {
    const ad = yol.split(/[\\/]/).pop()!;
    let donem: string | null = null;
    for (;;) {
      b.arac.ileti(`${i + 1}/${yollar.length} okunuyor: ${ad}`, "vurgu");
      try { sonuc.push(cift(ad, (await api()["satis:dosyaOku"](yol, donem)).okunan.map((o) => `${o.donem} ${TUR_ADI[o.tur]} ${para(o.toplamKurus)}`).join(", ") || "okundu", "iyi")); break; } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        const d: FormDegeri | null = !donem && /ayı seçin|ayını seçin/.test(m) ? await b.arac.form(`${ad}: hangi ay?`, [{ ad: "d", etiket: "Ay", t: "ay", zorunlu: true }], { d: b.donem }, { aciklama: m }) : null;
        if (!d) { sonuc.push(cift(ad, m, "hata")); break; }
        donem = d.d!;
      }
    }
  }
  const hata = sonuc.filter((x) => x[2] === "hata").length;
  b.arac.ileti(`${sonuc.length - hata} dosya okundu${hata ? `, ${hata} dosya alınamadı` : ""}.`, hata ? "uyari" : "iyi");
  await b.arac.bilgi("Okunan dosyalar", [bolum("Onaylayana kadar performans tablosuna girmez", sonuc)]);
  return true;
}
const TUR_ADI = { satis: "Satış", kota: "Kişisel kota", magaza: "Mağaza kotası" } as const;
const dosyaMagazalari = (r: SatisDosyasi): Ekran => ({ baslik: `${r.donem} ${TUR_ADI[r.tur]}`, sekmeler: [sekme<{ magaza: string; kisi: number; toplamKurus: number }>({ ad: "Mağazalar", anahtar: (x) => x.magaza, yukle: async () => ({ satirlar: await api()["satis:dosyaMagazalari"](r.id), ozet: [["Dosya", r.dosyaAdi]] }), kolonlar: [{ b: "Mağaza", d: (x) => x.magaza, g: 36 }, { b: "Kişi", d: (x) => x.kisi, t: "sayi" }, { b: "Toplam", d: (x) => x.toplamKurus, t: "kurus", top: true }] })] });
export const satisGecmisi: Ekran = {
  baslik: "Satış Geçmişi", donem: "yil",
  sekmeler: [
    sekme<SatisKisisi>({ ad: "Kişiler", anahtar: (r) => r.kisi, yukle: async (b) => { const v = await api()["satis:performans"](...yilAraligi(b)); return { satirlar: v.kisiler, ek: v.aylar }; }, kolonlar: (ek) => [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Mağaza", d: (r) => r.magaza, g: 18 }, { b: "Çalışıyor", d: (r) => r.calisiyor, t: "evet" }, ...aylikKolon<SatisKisisi>((ek as string[] | undefined) ?? [])], ac: (r, b) => b.arac.ac(satisKisi(r)), bos: "Bu yıl satış verisi yok." }),
    sekme<SatisMagazasi>({ ad: "Mağazalar", anahtar: (r) => String(r.id), yukle: async (b) => { const v = await api()["satis:performans"](...yilAraligi(b)); return { satirlar: v.magazalar, ek: v.aylar }; }, kolonlar: (ek) => [{ b: "Mağaza", d: (r) => r.ad }, { b: "Satıcı", d: (r) => r.satici, t: "sayi" }, ...aylikKolon<SatisMagazasi>((ek as string[] | undefined) ?? [])], bos: "Bu yıl satış verisi yok." }),
    sekme<{ grup: string; cinsiyet: string; adet: number[]; net: number[] }>({ ad: "Ürün grupları", anahtar: (r) => r.grup + r.cinsiyet, yukle: async (b) => { const v = await api()["satis:urunler"](...yilAraligi(b)); return { satirlar: v.gruplar, ek: v.aylar }; }, kolonlar: (ek) => [{ b: "Grup", d: (r) => r.grup }, { b: "Cinsiyet", d: (r) => r.cinsiyet }, { b: "Adet", d: (r) => topla(r.adet, (x) => x), t: "sayi", top: true }, ...aylikKolon<{ grup: string; cinsiyet: string; adet: number[]; net: number[] }>((ek as string[] | undefined) ?? [])], bos: "Bu yıl ürün verisi yok." }),
    sekme<SatisDosyasi>({
      ad: "Dosyalar", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["satis:dosyalar"]() }),
      kolonlar: [{ b: "Dosya", d: (r) => r.dosyaAdi, g: 40 }, { b: "Dönem", d: (r) => r.donem }, { b: "Tür", d: (r) => TUR_ADI[r.tur] }, { b: "Durum", d: (r) => r.durum, renk: (r) => (r.durum === "ONAYLI" ? "iyi" : "uyari") }, { b: "Kişi", d: (r) => r.kisi, t: "sayi" }, { b: "Mağaza", d: (r) => r.magaza, t: "sayi" }, { b: "Toplam", d: (r) => r.toplamKurus, t: "kurus", top: true }, { b: "Geçerli kayıt", d: (r) => r.oncekiKurus, t: "kurus" }, { b: "Satır", d: (r) => r.satir, t: "sayi" }, { b: "Kaydeden", d: (r) => r.kaydeden }, { b: "Uyarı", d: (r) => r.uyari, renk: () => "uyari" as const }],
      ac: (r, b) => b.arac.ac(dosyaMagazalari(r)),
      islemler: (r, secili, b) => { const bek = secili.filter((x) => x.durum === "BEKLİYOR"); return [...(islemIzni("prim.yaz") ? [{ ad: "Satış ya da kota dosyası yükle", fn: "yeni" as const, yazma: true, calis: () => satisDosyaAl(b) }] : []), ...(bek.length ? [{ ad: `Onayla (${bek.length} dosya)`, yazma: true, calis: () => onayla(b, `${bek.length} satış dosyası onaylansın mı?`, () => api()["satis:onayla"](bek.map((x) => x.id)), "Onaylandı.") }] : []), ...(r ? [{ ad: "Dosyayı sil", fn: "sil" as const, yazma: true, calis: () => onayla(b, `${r.dosyaAdi} silinsin mi?`, () => api()["satis:sil"](r.id), "Silindi.", { tehlike: true }) }] : [])]; },
      bos: "Yüklenmiş satış dosyası yok.",
    }),
  ],
};

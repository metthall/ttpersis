/** Puantaj tablosu, mesai hesabı, eksik gün mutabakatı, norm kadro ve PDKS aktarımları. */
import { IZIN_TURU_ADI, type MesaiAyi, type MesaiSatiri, type PdksAktarim, type PdksKadroOnerisi, type PuantajAyi, type PuantajIzinOnerisi } from "../../../../shared/api";
import type { MutabakatSatiri, NormKadroKisi, NormKadroOzeti, NormKadroSatiri, PuantajIzinSonucu } from "@bordro/db/tipler";
import { ayHesapla, DUZELTME_KAYNAKLARI, dkMetni, GUN_KODLARI, gunHesapla, ISTISNA_ADI, type AySonucu, type GunSonucu } from "@bordro/db/puantaj-hesap";
import { AY_ADI } from "@/lib/donem";
import { kurustanMetin, tarihGoster } from "@/lib/dogrulama";
import { bosNull, kurusNull } from "../bicimle";
import { sekme, type Baglam, type Ekran, type Islem, type Kolon, type Renk } from "../tipler";
import { mesaiExcelAc, pdksDosyaAc, pdksSablonIslemleri } from "./aktarim";
import { api, bolum, cift, formKaydet, onayla, para, topla } from "./ortak";

type Kisi = PuantajAyi["kisiler"][number];
type Gun = NonNullable<Kisi["gunler"][number]>;
interface PuantajSatiri { k: Kisi; s: AySonucu }
interface GunSatiri { k: Kisi; tarih: string; g: Gun; r: GunSonucu }
const iki = (n: number) => String(n).padStart(2, "0");
const ayAdi = (b: Baglam) => `${AY_ADI[b.ay - 1]} ${b.yil}`;
const saat = (d: string) => { const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(d.trim()); return m ? `${iki(Number(m[1]))}:${m[2]}` : d.trim(); };
const saatDenetle = (d: string) => (d && !/^([01]\d|2[0-3]):[0-5]\d$/.test(saat(d)) ? "Saat 0930 ya da 09:30 biçiminde olmalı" : null);

const gunDuzelt = (b: Baglam, k: Kisi, tarih: string, g: Gun | null) => formKaydet(b, `${k.personelAd ?? k.ad} ${tarihGoster(tarih)}`, [
  { ad: "giris", etiket: "Giriş", denetle: saatDenetle, ipucu: "0930 ya da 09:30" }, { ad: "cikis", etiket: "Çıkış", denetle: saatDenetle },
  { ad: "kod", etiket: "Gün kodu", t: "secim", bosOlur: true, secenekler: Object.entries(GUN_KODLARI).map(([deger, ad]) => ({ deger, etiket: `${deger} ${ad}` })) },
  { ad: "kaynak", etiket: "Bilginin kaynağı", t: "secim", zorunlu: true, secenekler: DUZELTME_KAYNAKLARI }, { ad: "bildiren", etiket: "Bildiren" }, { ad: "aciklama", etiket: "Açıklama", zorunlu: true },
], { giris: g?.giris ?? "", cikis: g?.cikis ?? "", kod: g?.kod ?? "", kaynak: g?.duzeltme?.kaynak ?? "", bildiren: g?.duzeltme?.bildiren ?? "", aciklama: g?.duzeltme?.aciklama ?? "" },
(d) => api()["puantaj:duzelt"](b.firmaId!, { kisiId: k.kisiId, tarih, giris: bosNull(saat(d.giris!)), cikis: bosNull(saat(d.cikis!)), kod: bosNull(d.kod), kaynak: d.kaynak as (typeof DUZELTME_KAYNAKLARI)[number], bildiren: bosNull(d.bildiren), aciklama: d.aciklama! }),
{ aciklama: "Ham PDKS basımı değişmez; düzeltme ayrı saklanır ve kaynağıyla izlenir." });

const gunMetni = (g: Gun | null) => (!g ? "" : g.giris || g.cikis ? `${g.giris ?? "--:--"}` : g.kod ?? "");
const gunSatirlari = (v: PuantajAyi, b: Baglam): GunSatiri[] => v.kisiler.flatMap((k) => k.gunler.flatMap((g, i) => (g ? [{ k, g, tarih: `${b.donem}-${iki(i + 1)}`, r: gunHesapla(g, v.kurallar) }] : [])));
const gunKolon: Kolon<GunSatiri>[] = [{ b: "Ad Soyad", d: (r) => r.k.personelAd ?? r.k.ad }, { b: "Tarih", d: (r) => r.tarih, t: "tarih" }, { b: "Giriş", d: (r) => r.g.giris }, { b: "Çıkış", d: (r) => r.g.cikis }, { b: "Kod", d: (r) => r.g.kod }, { b: "Lokasyon", d: (r) => r.g.lokasyon ?? r.k.lokasyon }];
const kisiGunleri = (k: Kisi, b: Baglam): Ekran => ({
  baslik: k.personelAd ?? k.ad, firma: "tek", donem: "ay",
  sekmeler: [sekme<{ tarih: string; g: Gun | null; r: GunSonucu | null }>({
    ad: "Günler", anahtar: (r) => r.tarih,
    yukle: async (x) => {
      const v = await api()["puantaj:ay"](x.firmaId!, x.yil, x.ay);
      const kk = v.kisiler.find((y) => y.kisiId === k.kisiId);
      return { satirlar: Array.from({ length: v.gunSayisi }, (_, i) => { const g = kk?.gunler[i] ?? null; return { tarih: `${x.donem}-${iki(i + 1)}`, g, r: g ? gunHesapla(g, v.kurallar) : null }; }) };
    },
    kolonlar: [{ b: "Tarih", d: (r) => r.tarih, t: "tarih" }, { b: "Gün", d: (r) => new Date(`${r.tarih}T12:00:00Z`).toLocaleDateString("tr-TR", { weekday: "short", timeZone: "UTC" }) }, { b: "Giriş", d: (r) => r.g?.giris }, { b: "Çıkış", d: (r) => r.g?.cikis }, { b: "Süre", d: (r) => (r.r?.sureDk ? dkMetni(r.r.sureDk) : "") }, { b: "Kod", d: (r) => (r.g?.kod ? `${r.g.kod} ${GUN_KODLARI[r.g.kod] ?? ""}` : ""), renk: () => "vurgu" }, { b: "Uyarı", d: (r) => (r.r?.istisna ? ISTISNA_ADI[r.r.istisna] : ""), renk: () => "uyari" }, { b: "Düzeltme", d: (r) => (r.g?.duzeltme ? `${r.g.duzeltme.kaynak}: ${r.g.duzeltme.aciklama}` : "") }],
    islemler: (r, _s, x) => (r ? [{ ad: "Günü düzelt", fn: "duzenle", yazma: true, calis: () => gunDuzelt(x, k, r.tarih, r.g) }, ...(r.g?.duzeltme ? [{ ad: "Düzeltmeyi kaldır (ham basıma dön)", fn: "sil" as const, yazma: true, calis: () => onayla(x, `${tarihGoster(r.tarih)} düzeltmesi kaldırılsın mı?`, () => api()["puantaj:duzeltmeSil"](x.firmaId!, k.kisiId, r.tarih), "Düzeltme kaldırıldı.", { tehlike: true }) }] : [])] : []),
  })],
});
const kirpKarar = (b: Baglam, l: GunSatiri[], karar: "ONAY" | "RET" | null, ad: string): Islem => ({ ad: `${ad} (${l.length} gün)`, ...(karar === "ONAY" ? { fn: "yeni" as const } : {}), yazma: true, calis: () => onayla(b, `${l.length} gün için: ${ad.toLocaleLowerCase("tr")}. Devam edilsin mi?`, () => api()["puantaj:kirpmaKarar"](b.firmaId!, l.map((x) => ({ kisiId: x.k.kisiId, tarih: x.tarih })), karar), "Karar kaydedildi.") });

export const puantaj: Ekran = {
  baslik: "Puantaj Tablosu", firma: "tek", donem: "ay",
  sekmeler: [
    sekme<PuantajSatiri>({
      ad: "Tablo", anahtar: (r) => String(r.k.kisiId), sabit: 1, bos: "Bu ayda PDKS kaydı yok. F7 ile başka ay seçin.",
      yukle: async (b) => {
        const v = await api()["puantaj:ay"](b.firmaId!, b.yil, b.ay);
        const l = v.kisiler.map((k) => ({ k, s: ayHesapla(k.gunler, v.kurallar) })).sort((x, y) => (x.k.personelAd ?? x.k.ad).localeCompare(y.k.personelAd ?? y.k.ad, "tr"));
        const eksik = v.kisiler.filter((k) => !k.personelId).length;
        return { satirlar: l, ek: { v, b }, ozet: [["Kişi", String(l.length)], ["Mesai", dkMetni(topla(l, (r) => Math.max(0, r.s.mesaiDk)))], ["Uyarılı gün", String(topla(l, (r) => r.s.istisna)), "uyari"], ["Kayıtlı aylar", v.donemler.slice(0, 4).join(" ")]], uyarilar: eksik ? [`${eksik} PDKS kişisi personel kartıyla eşleşmemiş (PDKS İçe Aktar).`] : [] };
      },
      kolonlar: (ek) => {
        const v = (ek as { v: PuantajAyi } | undefined)?.v;
        return [
          { b: "Ad Soyad", d: (r) => r.k.personelAd ?? r.k.ad, g: 26 }, { b: "ÇG", d: (r) => r.s.cg, t: "sayi" }, { b: "Süre", d: (r) => dkMetni(r.s.csDk) }, { b: "Mesai", d: (r) => dkMetni(r.s.mesaiDk), renk: (r) => (r.s.mesaiDk < 0 ? "hata" : "iyi") }, { b: "Uyarı", d: (r) => r.s.istisna, t: "sayi", renk: () => "uyari" },
          ...Array.from({ length: v?.gunSayisi ?? 0 }, (_, i): Kolon<PuantajSatiri> => ({ b: iki(i + 1), g: 5, d: (r) => gunMetni(r.k.gunler[i] ?? null), renk: (r): Renk | undefined => { const g = r.k.gunler[i]; if (!g) return undefined; const x = gunHesapla(g, v!.kurallar); return x.istisna ? "uyari" : g.kod ? "vurgu" : undefined; } })),
        ];
      },
      ayrinti: (r) => [bolum("Kişi", [cift("Sicil", r.k.sicil), cift("Lokasyon", r.k.lokasyon), cift("Görev", r.k.gorev)]), bolum("Ay toplamı", [cift("Çalışılan gün", r.s.cg), cift("Süre", dkMetni(r.s.csDk)), cift("Norm", dkMetni(r.s.normDk)), cift("Mola", dkMetni(r.s.molaDk)), cift("Mesai", dkMetni(r.s.mesaiDk), r.s.mesaiDk < 0 ? "hata" : "iyi"), cift("Eksik basım", r.s.eksikBasim)]), bolum("Gün kodları", Object.entries(r.s.kodlar).map(([k, n]) => cift(`${k} ${GUN_KODLARI[k] ?? ""}`, n)))],
      ac: (r, b, kolon) => (kolon >= 5 && !b.salt ? gunDuzelt(b, r.k, `${b.donem}-${iki(kolon - 4)}`, r.k.gunler[kolon - 5] ?? null) : b.arac.ac(kisiGunleri(r.k, b))),
      islemler: (r, _s, b) => (r ? [{ ad: `Günleri aç: ${r.k.personelAd ?? r.k.ad}`, fn: "duzenle", calis: () => b.arac.ac(kisiGunleri(r.k, b)) }, { ad: "PDKS dosyası yükle", fn: "yeni", calis: () => b.arac.git("pdks") }] : []),
    }),
    sekme<GunSatiri>({ ad: "Uyarılı günler", anahtar: (r) => `${r.k.kisiId}-${r.tarih}`, bos: "Uyarılı gün yok.", yukle: async (b) => ({ satirlar: gunSatirlari(await api()["puantaj:ay"](b.firmaId!, b.yil, b.ay), b).filter((x) => x.r.istisna) }), kolonlar: [...gunKolon, { b: "Uyarı", d: (r) => ISTISNA_ADI[r.r.istisna!], renk: () => "uyari" }], islemler: (r, _s, b) => (r ? [{ ad: "Günü düzelt", fn: "duzenle", yazma: true, calis: () => gunDuzelt(b, r.k, r.tarih, r.g) }] : []) }),
    sekme<GunSatiri>({
      ad: "Kırpma onayı", anahtar: (r) => `${r.k.kisiId}-${r.tarih}`, bos: "Kırpılacak gün yok.", yukle: async (b) => { const l = gunSatirlari(await api()["puantaj:ay"](b.firmaId!, b.yil, b.ay), b).filter((x) => x.r.kirpFarkDk > 0); return { satirlar: l, ozet: [["Bekleyen", String(l.filter((x) => !x.g.kirpma).length), "uyari"]] }; },
      kolonlar: [...gunKolon, { b: "Ham süre", d: (r) => dkMetni(r.r.hamDk ?? 0) }, { b: "Kırpılacak", d: (r) => dkMetni(r.r.kirpFarkDk), renk: () => "vurgu" }, { b: "Karar", d: (r) => (r.g.kirpma === "ONAY" ? "kırpılır" : r.g.kirpma === "RET" ? "ham süre" : "bekliyor"), renk: (r) => (r.g.kirpma === "ONAY" ? "iyi" : r.g.kirpma ? "soluk" : "uyari") }],
      islemler: (_r, l, b) => (l.length ? [kirpKarar(b, l, "ONAY", "Kırpmayı onayla"), kirpKarar(b, l, "RET", "Ham süreyi kullan"), kirpKarar(b, l.filter((x) => x.g.kirpma), null, "Kararı kaldır")] : []),
    }),
    sekme<PuantajIzinOnerisi>({
      ad: "Bulunan izinler", anahtar: (r) => `${r.kisiId}-${r.tur}-${r.baslangic}`, bos: "Puantajda izin kaydı eksik olan izin yok.",
      yukle: async (b) => ({ satirlar: (await api()["puantaj:izinOnerileri"](b.firmaId!)).filter((x) => x.durum !== "YOK SAYILDI") }),
      kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad, g: 26 }, { b: "Tür", d: (r) => (r.tur === "MAZERET" ? GUN_KODLARI[r.kod] : IZIN_TURU_ADI[r.tur]) }, { b: "Başlangıç", d: (r) => r.baslangic, t: "tarih" }, { b: "Bitiş", d: (r) => r.bitis, t: "tarih" }, { b: "İşbaşı", d: (r) => r.isbasi, t: "tarih" }, { b: "Gün", d: (r) => r.gun, t: "sayi", top: true }, { b: "Durum", d: (r) => (r.durum === "YENİ" ? (r.isbasi ? "hazır" : "işbaşı görünmüyor") : r.durum.toLocaleLowerCase("tr")), renk: (r) => (r.durum === "YENİ" && r.isbasi ? "iyi" : "uyari") }, { b: "Not", d: (r) => r.neden ?? r.arada }],
      islemler: (_r, l, b) => {
        const hazir = l.filter((x) => x.durum === "YENİ");
        return hazir.length ? [izinKarar(b, hazir, "ONAY", "Onayla, izinlere aktar"), izinKarar(b, hazir, "RET", "Yok say")] : [];
      },
    }),
  ],
};

const izinKarar = (b: Baglam, l: PuantajIzinOnerisi[], karar: "ONAY" | "RET", ad: string): Islem => ({
  ad: `${ad} (${l.length} izin)`, fn: karar === "ONAY" ? "yeni" : "sil", yazma: true, calis: () => onayla(b, `${l.length} izin: ${ad.toLocaleLowerCase("tr")}?`, 
    () => api()["puantaj:izinKarar"](l.map(({ kisiId, tur, baslangic, bitis }) => ({ kisiId, tur, baslangic, bitis })), karar),
    (r: PuantajIzinSonucu) => `${r.islenen} izin işlendi${r.atlanan.length ? `, ${r.atlanan.length} izin atlandı: ${r.atlanan[0]!.neden}` : ""}.`),
});

/** Mesai biçimi "Kişiye özel" olan personelin hesap kuralı; seçili aydan başlar. */
const ozelKuralFormu = (b: Baglam, firmaId: number, r: MesaiSatiri) => {
  const o = r.ozelKural, say = (d?: string | null) => Number((d ?? "").trim().replace(",", "."));
  return formKaydet(b, `Kişiye özel hesap: ${r.ad}`, [
    { ad: "tur", etiket: "Hesap", t: "secim", secenekler: ["ÇARPAN", "SABİT"], zorunlu: true },
    { ad: "f", etiket: "Fazla saat çarpanı", ipucu: "ÇARPAN için, ör. 1,5" }, { ad: "t", etiket: "Resmi tatil çarpanı", ipucu: "ÇARPAN için, ör. 1" }, { ad: "s", etiket: "Ayda en çok saat", ipucu: "boş = sınır yok" },
    { ad: "n", etiket: "Aylık sabit net (TL)", t: "kurus", ipucu: "SABİT için" }, { ad: "a", etiket: "Açıklama" },
  ], { tur: o?.tur ?? "ÇARPAN", f: o?.fazlaYuzde ? String(o.fazlaYuzde / 100).replace(".", ",") : "1,5", t: o?.tatilYuzde ? String(o.tatilYuzde / 100).replace(".", ",") : "1", s: o?.ustSinirDk ? String(o.ustSinirDk / 60).replace(".", ",") : "", n: o?.sabitKurus ? kurustanMetin(o.sabitKurus) : "", a: o?.aciklama ?? "" },
  (d) => { const c = d.tur === "ÇARPAN"; return api()["mesai:ozelKuralKaydet"](firmaId, r.personelId!, { baslangic: `${b.yil}-${String(b.ay).padStart(2, "0")}`, tur: c ? "ÇARPAN" : "SABİT", fazlaYuzde: c ? Math.round(say(d.f) * 100) : null, tatilYuzde: c ? Math.round(say(d.t) * 100) : null, ustSinirDk: c && d.s ? Math.round(say(d.s) * 60) : null, sabitKurus: c ? null : kurusNull(d.n), aciklama: d.a || null }); },
  { aciklama: `${ayAdi(b)} ayından itibaren geçerli olur.` });
};

export const mesai: Ekran = {
  baslik: "Mesai Hesabı", firma: "tek", donem: "ay",
  sekmeler: [sekme<MesaiSatiri>({
    ad: "Mesai", anahtar: (r) => r.anahtar, bos: "Bu ayda mesai hesabı yok. F7 ile başka ay seçin.",
    yukle: async (b) => { const v = await api()["mesai:ay"](b.firmaId!, b.yil, b.ay); return { satirlar: v.satirlar, ek: v, ozet: [["Bordro", v.bordroKilitli ? "KİLİTLİ" : "TASLAK", v.bordroKilitli ? "iyi" : "uyari"], ["Mesai ayı", v.kapanis ? "KAPALI" : "AÇIK"], ["Ödenecek", dkMetni(topla(v.satirlar, (r) => r.odenecekDk))], ["Tutar", para(topla(v.satirlar, (r) => r.tutarKurus)), "iyi"], ["Bordroda", para(topla(v.satirlar, (r) => r.bordroTutarKurus))]], uyarilar: v.bitti ? [] : ["Ay henüz bitmedi; tutarlar değişebilir."] }; },
    kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Lokasyon", d: (r) => r.lokasyon, g: 18 }, { b: "Biçim", d: (r) => r.bicim }, { b: "ÇG", d: (r) => r.cg, t: "sayi" }, { b: "Süre", d: (r) => dkMetni(r.csDk) }, { b: "Mesai", d: (r) => dkMetni(r.mesaiDk), renk: (r) => (r.mesaiDk < 0 ? "hata" : undefined) }, { b: "Mahsup", d: (r) => (r.mahsupDk ? dkMetni(r.mahsupDk) : "") }, { b: "Ödenecek", d: (r) => dkMetni(r.odenecekDk), renk: () => "vurgu" }, { b: "Tatil", d: (r) => (r.tatilDk ? dkMetni(r.tatilDk) : "") }, { b: "Tutar", d: (r) => r.tutarKurus, t: "kurus", top: true }, { b: "Bordroda", d: (r) => r.bordroTutarKurus, t: "kurus", top: true }, { b: "Onay", d: (r) => (r.onay ? (r.onay.degisti ? "değişti" : "onaylı") : "bekliyor"), renk: (r) => (r.onay ? (r.onay.degisti ? "hata" : "iyi") : "uyari") }, { b: "Depo eksi", d: (r) => (r.bakiyeDk ? dkMetni(r.bakiyeDk) : "") }, { b: "Kaynak", d: (r) => r.kaynak }],
    ayrinti: (r) => [bolum("Süre", [cift("Çalışma", dkMetni(r.csDk)), cift("Norm", dkMetni(r.normDk)), cift("Mola", dkMetni(r.molaDk)), cift("Mesai", dkMetni(r.mesaiDk)), cift("Hafta tatili", dkMetni(r.htDk)), cift("Mahsup", dkMetni(r.mahsupDk)), cift("Ödenecek", dkMetni(r.odenecekDk), "vurgu")]), bolum("Tutar", [cift("Net aylık", para(r.netAylikKurus)), cift("Mesai tutarı", para(r.tutarKurus), "iyi"), cift("Bordroda", para(r.bordroTutarKurus))]), ...(r.uyarilar.length ? [bolum("Uyarılar", r.uyarilar.map((u) => cift("!", u, "uyari")))] : [])],
    islemler: (r, secili, b, ek) => {
      const f = b.firmaId!;
      const id = (l: MesaiSatiri[]) => l.flatMap((x) => (x.personelId ? [x.personelId] : []));
      const bek = secili.filter((x) => x.personelId && x.tutarKurus > 0 && (!x.onay || x.onay.degisti)), ona = secili.filter((x) => x.onay);
      const enCok = r ? Math.max(0, Math.min(r.mesaiDk, r.bakiyeDk + r.mahsupDk)) : 0;
      return [
        ...(bek.length ? [{ ad: `Onayla ve bordroya yaz (${bek.length} kişi)`, fn: "yeni" as const, yazma: true, calis: () => onayla(b, `${bek.length} kişinin mesaisi ${ayAdi(b)} bordrosuna yazılsın mı?`, () => api()["mesai:onayla"](f, b.yil, b.ay, id(bek)), (s: { onaylanan: number; toplamKurus: number }) => `${s.onaylanan} kişi onaylandı: ${para(s.toplamKurus)} TL`, { aciklama: `Toplam ${para(topla(bek, (x) => x.tutarKurus))} TL, FAZLA MESAİ ödemesine yazılır. Önce yedek alınır.` }) }] : []),
        ...(ona.length ? [{ ad: `Onayı geri al (${ona.length} kişi)`, fn: "sil" as const, yazma: true, calis: () => onayla(b, `${ona.length} kişinin mesai onayı geri alınsın mı?`, () => api()["mesai:onayGeriAl"](f, b.yil, b.ay, id(ona)), "Onay geri alındı.", { tehlike: true }) }] : []),
        ...(r?.personelId && r.bicim === "ÜCRET" && r.kaynak !== "EXCEL" && enCok > 0 ? [{ ad: `Eksi depodan mahsup: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, `Mahsup: ${r.ad}`, [{ ad: "s", etiket: "Düşülecek saat", zorunlu: true, ipucu: "ör. 2:30, 0 = geri al", denetle: (d) => { const m = /^(\d+)(?::([0-5]\d))?$/.exec(d); return !m ? "Saat 2:30 biçiminde olmalı" : Number(m[1]) * 60 + Number(m[2] ?? 0) > enCok ? `En çok ${dkMetni(enCok)}` : null; } }], { s: dkMetni(r.mahsupDk || enCok) }, (d) => { const [s, m] = d.s!.split(":"); return api()["mesai:mahsup"](f, r.personelId!, b.yil, b.ay, Number(s) * 60 + Number(m ?? 0)); }, { aciklama: `En çok ${dkMetni(enCok)} düşülebilir.` }) }] : []),
        { ad: "Ayın eksilerini depoya yaz", yazma: true, calis: () => onayla(b, `${ayAdi(b)} eksi saatleri depoya yazılsın mı?`, () => api()["mesai:depoyaYaz"](f, b.yil, b.ay), (s: { yazilan: number }) => `${s.yazilan} kişi yazıldı.`) },
        { ad: "Excel'den mesai al", yazma: true, calis: async () => { if ((await api()["mesai:ay"](f, b.yil, b.ay)).bordroKilitli) b.arac.ileti("Bu ayın bordrosu kilitli; mesai alınamaz.", "uyari"); else await mesaiExcelAc(b); return false; } },
        ...(secili.some((x) => x.kaynak === "EXCEL") ? [{ ad: `Excel mesaisini sil (${secili.filter((x) => x.kaynak === "EXCEL").length} kişi)`, yazma: true, calis: () => onayla(b, "Seçilen kişilerin Excel'den alınan mesaisi silinsin mi?", () => api()["mesai:excelSil"](f, b.yil, b.ay, id(secili.filter((x) => x.kaynak === "EXCEL"))), "Silindi; puantaj hesabına dönüldü.", { tehlike: true }) }] : []),
        ...(r?.personelId && r.bicim === "ÖZEL" ? [{ ad: `Kişiye özel hesap: ${r.ad}`, yazma: true, calis: () => ozelKuralFormu(b, f, r) }] : []),
        ...((ek as MesaiAyi).bitti ? [(ek as MesaiAyi).kapanis
          ? { ad: "Mesai ayını yeniden aç", yazma: true, calis: () => onayla(b, `${ayAdi(b)} mesai ayı yeniden açılsın mı?`, () => api()["mesai:ac"](f, b.yil, b.ay), "Mesai ayı açıldı.") }
          : { ad: "Mesai ayını kapat", yazma: true, calis: () => onayla(b, `${ayAdi(b)} mesai ayı kapatılsın mı?`, () => api()["mesai:kapat"](f, b.yil, b.ay), "Mesai ayı kapatıldı.", { aciklama: "Kapalı ayda Excel, onay, depo ve mahsup değiştirilemez. Bordro etkilenmez." }) }] : []),
        { ad: "Mesai çarpanları", yazma: true, calis: () => { const k = (ek as MesaiAyi).kurallar; const kat = (d: string) => Math.round(Number(d.replace(",", ".")) * 100); const denetle = (d: string) => (kat(d) >= 1 && kat(d) <= 500 ? null : "0,01 ile 5,00 arasında olmalı"); const yaz = (n: number) => (n / 100).toLocaleString("tr-TR"); return formKaydet(b, "Mesai çarpanları", [{ ad: "f", etiket: "Fazla mesai", zorunlu: true, denetle }, { ad: "t", etiket: "Resmi tatil", zorunlu: true, denetle }, { ad: "o", etiket: "Tatil saati PDKS'den", t: "evet" }], { f: yaz(k.fazlaSaatYuzde), t: yaz(k.resmiTatilYuzde), o: k.tatilOtomatik ? "1" : "0" }, (d) => api()["mesai:kurallarKaydet"]({ fazlaSaatYuzde: kat(d.f!), resmiTatilYuzde: kat(d.t!), tatilOtomatik: d.o === "1" }), { aciklama: "Tüm firmalar için geçerlidir. Onaylanmamış tutarlar yeniden hesaplanır." }); } },
      ];
    },
  })],
};

const DURUM = { ESIT: ["Eşit", "iyi"], FARK: ["Fark var", "hata"], YALNIZ_PUANTAJ: ["Yalnız puantajda", "uyari"], YALNIZ_IZIN: ["Yalnız izinde", "uyari"], ONAYLI: ["Onaylı", "iyi"], ONAY_BAYAT: ["Onay bayat", "hata"] } as const;
const eksikToplam = (e: Record<string, number>) => Object.values(e).reduce((t, x) => t + x, 0);
export const eksikGun: Ekran = {
  baslik: "Eksik Gün Mutabakatı", firma: "tek", donem: "ay",
  sekmeler: [sekme<MutabakatSatiri>({
    ad: "Mutabakat", anahtar: (r) => String(r.personelId), bos: "Bu ay eksik gün yok.",
    yukle: async (b) => { const v = await api()["eksikGun:ay"](b.firmaId!, b.yil, b.ay); return { satirlar: v.satirlar, ozet: Object.entries(v.sayilar).filter(([, n]) => n).map(([k, n]) => [DURUM[k as keyof typeof DURUM][0], String(n), DURUM[k as keyof typeof DURUM][1]]), uyarilar: v.puantajYok ? ["Bu ay için puantaj verisi yok; karşılaştırma yalnız izin kayıtlarıyla."] : [] }; },
    kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Sicil", d: (r) => r.sicil }, { b: "Puantaj", d: (r) => eksikToplam(r.puantaj), t: "sayi", top: true }, { b: "İzin kaydı", d: (r) => eksikToplam(r.izin), t: "sayi", top: true }, { b: "Durum", d: (r) => DURUM[r.durum][0], renk: (r) => DURUM[r.durum][1] }, { b: "Belge işlendi", d: (r) => r.belgeIslendi, t: "evet" }, { b: "Onaylayan", d: (r) => r.onay?.kullanici }, { b: "Not", d: (r) => r.onay?.not }],
    ayrinti: (r) => [bolum("Puantaj", Object.entries(r.puantaj).filter(([, n]) => n).map(([k, n]) => cift(k, n))), bolum("İzin kaydı", Object.entries(r.izin).filter(([, n]) => n).map(([k, n]) => cift(k, n))), bolum("Fark", Object.entries(r.fark).filter(([, n]) => n).map(([k, n]) => cift(k, n, "hata")))],
    islemler: (r, _s, b) => (r ? [
      { ad: `Onayla: ${r.ad}`, fn: "duzenle", yazma: true, calis: () => formKaydet(b, `Eksik gün onayı: ${r.ad}`, [{ ad: "belge", etiket: "Belge işlendi", t: "evet" }, { ad: "not", etiket: "Not" }], { belge: r.belgeIslendi ? "1" : "0", not: r.onay?.not ?? "" }, (d) => api()["eksikGun:onayla"](b.firmaId!, r.personelId, b.yil, b.ay, d.belge === "1", bosNull(d.not)), { dugme: "Onayla", bitti: "Onaylandı." }) },
      ...(r.onay ? [{ ad: "Onayı geri al", fn: "sil" as const, yazma: true, calis: () => onayla(b, `${r.ad} için eksik gün onayı geri alınsın mı?`, () => api()["eksikGun:geriAl"](r.personelId, b.yil, b.ay), "Onay geri alındı.", { tehlike: true }) }] : []),
      { ad: "İzin kayıtlarını aç", calis: () => b.arac.git("izin") },
    ] : []),
  })],
};

const kadroKolon: Kolon<NormKadroKisi & { yer?: string }>[] = [{ b: "Ad Soyad", d: (r) => `${r.ad} ${r.soyad}` }, { b: "Firma", d: (r) => r.firmaKod }, { b: "Yer", d: (r) => r.yer ?? "" }, { b: "Görev", d: (r) => r.gorev }, { b: "Sicil", d: (r) => r.sicil }, { b: "Kaynak", d: (r) => ({ ELLE: "elle", PUANTAJ: "puantaj", KART: "kart", YOK: "yok" })[r.kaynak] }, { b: "Dağılım", d: (r) => r.dagilim }];
const kadroIslem = (_r: NormKadroKisi | null, l: NormKadroKisi[], b: Baglam, ek: unknown): Islem[] => (l.length ? [{ ad: `Yer ata (${l.length} kişi)`, fn: "duzenle", yazma: true, calis: async () => {
  const v = ek as NormKadroOzeti;
  const s = await b.arac.sec("Hangi yer?", [{ deger: "", etiket: "(atamayı kaldır, otomatik olsun)" }, ...v.lokasyonlar.map((x) => ({ deger: String(x.id), etiket: `${x.kod} ${x.ad}` }))]);
  if (s === null) return false;
  await api()["puantaj:normKadroAta"](b.yil, b.ay, l.map((x) => x.personelId), s ? Number(s) : null);
  b.arac.ileti("Kaydedildi.", "iyi");
} }] : []);
export const normKadro: Ekran = {
  baslik: "Norm Kadro", donem: "ay",
  sekmeler: [
    sekme<NormKadroSatiri>({
      ad: "Yerler", anahtar: (r) => String(r.id), yukle: async (b) => { const v = await api()["puantaj:normKadro"](b.yil, b.ay); return { satirlar: v.lokasyonlar, ek: v, ozet: [["Norm", String(v.toplamNorm)], ["Fiili", String(v.toplamFiili)], ["Kadrosuz", String(v.kadrosuz.length), v.kadrosuz.length ? "uyari" : "iyi"]] }; },
      kolonlar: [{ b: "Yer", d: (r) => r.ad }, { b: "Kod", d: (r) => r.kod }, { b: "Firma", d: (r) => r.firmaKod }, { b: "Birim", d: (r) => r.birim }, { b: "Norm", d: (r) => r.norm, t: "sayi", top: true }, { b: "Fiili", d: (r) => r.fiili, t: "sayi", top: true }, { b: "Fark", d: (r) => (r.norm === null ? null : r.fark), t: "sayi", renk: (r) => (r.fark < 0 ? "hata" : r.fark > 0 ? "uyari" : "iyi") }],
      ayrinti: (r) => [bolum(r.ad, r.kisiler.map((k) => cift(`${k.ad} ${k.soyad}`, k.gorev ?? "")))],
      ac: (r, b) => b.arac.ac({ baslik: r.ad, donem: "ay", sekmeler: [sekme<NormKadroKisi>({ ad: "Kişiler", anahtar: (k) => String(k.personelId), yukle: async (x) => { const v = await api()["puantaj:normKadro"](x.yil, x.ay); return { satirlar: v.lokasyonlar.find((y) => y.id === r.id)?.kisiler ?? [], ek: v }; }, kolonlar: kadroKolon, islemler: kadroIslem })] }),
    }),
    sekme<NormKadroKisi & { yer: string }>({ ad: "Kişiler", anahtar: (r) => String(r.personelId), yukle: async (b) => { const v = await api()["puantaj:normKadro"](b.yil, b.ay); return { ek: v, satirlar: [...v.kadrosuz.map((k) => ({ ...k, yer: "KADROSUZ" })), ...v.lokasyonlar.flatMap((l) => l.kisiler.map((k) => ({ ...k, yer: l.ad }))), ...v.sayilmayan.map((k) => ({ ...k, yer: "sayılmayan" }))] }; }, kolonlar: kadroKolon, islemler: kadroIslem }),
    sekme<PdksKadroOnerisi>({
      ad: "Yer değişikliği önerileri", anahtar: (r) => `${r.personelId}-${r.donem}`, bos: "Bekleyen öneri yok.", yukle: async () => ({ satirlar: await api()["puantaj:kadroOnerileri"]() }),
      kolonlar: [{ b: "Ad Soyad", d: (r) => r.personelAd }, { b: "Ay", d: (r) => r.donem }, { b: "Karttaki yer", d: (r) => r.mevcutLokasyon }, { b: "Önerilen", d: (r) => r.onerilenLokasyon, renk: () => "vurgu" }, { b: "Gün", d: (r) => `${r.calisilanGun}/${r.toplamGun}` }, { b: "İlk gün", d: (r) => r.ilkTarih, t: "tarih" }],
      islemler: (_r, l, b) => (l.length ? [["ONAY", "Onayla", "yeni"], ["RET", "Reddet", "sil"]].map(([k, ad, fn]) => ({ ad: `${ad} (${l.length} öneri)`, fn: fn as "yeni" | "sil", yazma: true, calis: () => onayla(b, `${l.length} öneri için: ${ad!.toLocaleLowerCase("tr")}. Devam edilsin mi?`, () => api()["puantaj:kadroKarar"](l.map((x) => ({ personelId: x.personelId, donem: x.donem, karar: k as "ONAY" | "RET" }))), "Karar kaydedildi.") })) : []),
    }),
  ],
};

export const pdks: Ekran = {
  baslik: "PDKS İçe Aktar", firma: "hepsi",
  sekmeler: [sekme<PdksAktarim & { firmaKod: string }>({
    ad: "Yapılan aktarımlar", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: (await api()["pdks:aktarimlar"](b.firmaId)).map((r) => ({ ...r, firmaKod: b.firmalar.find((f) => f.id === r.firma_id)?.kod ?? "" })) }), bos: "PDKS aktarımı yok.",
    kolonlar: [{ b: "Firma", d: (r) => r.firmaKod }, { b: "Dosya", d: (r) => r.dosya, g: 44 }, { b: "Zaman", d: (r) => r.zaman }, { b: "Kullanıcı", d: (r) => r.kullanici }, { b: "İlk gün", d: (r) => r.ilk_tarih, t: "tarih" }, { b: "Son gün", d: (r) => r.son_tarih, t: "tarih" }, { b: "Yeni", d: (r) => r.yeni, t: "sayi" }, { b: "Değişen", d: (r) => r.degisen, t: "sayi" }, { b: "Aynı", d: (r) => r.ayni, t: "sayi" }],
    islemler: (r, _s, b) => [{ ad: "Yeni dosya yükle", fn: "yeni", yazma: true, calis: () => pdksDosyaAc(b) }, ...pdksSablonIslemleri(b), ...(r ? [{ ad: "Aktarımı sil", fn: "sil" as const, yazma: true, calis: () => onayla(b, `${r.dosya} aktarımı ve basımları silinsin mi?`, () => api()["pdks:aktarimSil"](r.id), "Silindi.", { tehlike: true }) }] : [])],
  })],
};

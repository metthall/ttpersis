/** Multinet / Yemek: ayın yüklemesi, ek yüklemeler, sipariş ve fatura, kartlar, ayrılış uzlaştırma, bakiye raporu, tarife. */
import type { MultinetBakiyeRaporu, MultinetSiparis, MultinetSiparisOzeti, YanHakTarifeGirdi, YemekBakiyeSatiri, YemekEkSatiri, YemekEkTuru, YemekYuklemeOzeti, YemekYuklemeSatiri } from "../../../../shared/api";
import type { MultinetKartExcelDosya, MultinetKartExcelOnizleme, MultinetKartSatiri, MultinetYuklemeTuru, YanHakTarifeSatiri, YemekAyrilisSatiri } from "@bordro/db/tipler";
import { islemIzni } from "@/lib/alan-izin";
import { AY_ADI } from "@/lib/donem";
import { tarihGoster } from "@/lib/dogrulama";
import { kullaniciIzinleri } from "@/moduller";
import { bosNull, kurusNull } from "../bicimle";
import { sekme, type Baglam, type Ekran, type Islem, type Renk, type Secenek, type Sekme } from "../tipler";
import { dosyaSec } from "./aktarimOrtak";
import { api, bolum, cift, dosya, formKaydet, onayla, para, silIslemi, topla } from "./ortak";

const EK_TUR: Record<YemekEkTuru, string> = { FARK: "Tarife farkı", EK: "Ek yükleme", LIMIT: "Limit yükleme", PRIM: "Prim", HAFTASONU: "Hafta sonu", MAGAZACILIK_GUNU: "Mağazacılık Günü", GUN_TAMAMLAMA: "Gün tamamlama", IL_DISI: "İl dışı" };
const TUR_AD: Record<string, string> = { ANA: "Ana yükleme", ...EK_TUR };
const secenekler = (o: Record<string, string>): Secenek[] => Object.entries(o).map(([deger, etiket]) => ({ deger, etiket }));
/** AÇIK: hafta sonu günlük tutarı ve saat sınırı kesinleşmedi, yalnız ilk değer (klasik ekranla aynı). */
const HAFTASONU_GUNLUK = 45_400;
const tam = (d: string) => (/^[1-9]\d*$/.test(d) ? null : "Tam sayı yazın");

// ── Ayın yüklemesi ──
async function yuklemeExcel(b: Baglam) {
  const f = b.firmaId!;
  const tur = (await b.arac.sec("Yükleme dosyası", [{ deger: "TOPLAM", etiket: "Yemek ve yol birlikte" }, { deger: "YEMEK", etiket: "Yalnız yemek" }, { deger: "YOL", etiket: "Yalnız yol" }])) as MultinetYuklemeTuru | null;
  if (!tur) return;
  const k = await api()["yemek:yuklemeKontrol"](f, b.yil, b.ay, tur);
  if (k.sorunlar.length) return b.arac.bilgi("Dosya üretilemez: önce kart numaralarını düzeltin", [bolum("Sorunlar", k.sorunlar.map((s) => cift(s.ad, s.ayrinti, "hata")))]);
  if (!k.kisi) return b.arac.ileti("Onaylı yükleme yok; önce yüklemeyi onaylayın.", "uyari");
  if (!(await b.arac.onay(`${k.kisi} kişi, ${para(k.toplamKurus)} TL için yükleme dosyası hazırlansın mı?`, { aciklama: k.sifirAtlanan ? `Tutarı sıfır olan ${k.sifirAtlanan} kişi dosyaya yazılmaz.` : undefined }))) return;
  await dosya(b, () => api()["yemek:yuklemeExcel"](f, b.yil, b.ay, tur));
}
const yukleme = sekme<YemekYuklemeSatiri>({
  ad: "Ayın yüklemesi", anahtar: (r) => String(r.personelId), bos: "Bu ay için yükleme önerisi yok.",
  yukle: async (b) => { const v: YemekYuklemeOzeti = await api()["yemek:yukleme"](b.firmaId!, b.yil, b.ay); return { satirlar: v.satirlar, ek: v, uyarilar: [...(v.onayEngeli ? [v.onayEngeli] : []), ...v.uyarilar], ozet: [["Puantaj ayı", v.puantajDonemi], ["Yemek", para(v.toplamYemekKurus)], ["Yol", para(v.toplamYolKurus)], ["Yüklenecek", para(v.toplamYuklenecekKurus), "iyi"]] }; },
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Yer", d: (r) => r.lokasyonAd, g: 22 }, { b: "Grup", d: (r) => r.grup }, { b: "Fiilî gün", d: (r) => r.fiiliGun, t: "sayi" }, { b: "Yemek", d: (r) => r.yemekKurus, t: "kurus", top: true }, { b: "Yol", d: (r) => r.yolKurus, t: "kurus", top: true }, { b: "Mahsup", d: (r) => r.mahsupKurus, t: "kurus", top: true }, { b: "Yüklenecek", d: (r) => r.yuklenecekKurus, t: "kurus", top: true, renk: () => "iyi" }, { b: "Durum", d: (r) => (r.durum === "ONERI" ? "öneri" : "onaylı"), renk: (r) => (r.durum === "ONERI" ? "uyari" : "iyi") }, { b: "Uyarı", d: (r) => r.uyarilar.join("; "), renk: () => "uyari" }],
  islemler: (r, l, b, ek) => {
    const f = b.firmaId!, v = ek as YemekYuklemeOzeti;
    const o = l.filter((x) => x.durum === "ONERI"), on = l.filter((x) => x.durum !== "ONERI");
    return [
      ...(o.length && !v.onayEngeli ? [{ ad: `Yüklemeyi onayla (${o.length} kişi)`, fn: "yeni" as const, yazma: true, calis: () => onayla(b, `${o.length} kişinin yüklemesi onaylansın mı?`, () => api()["yemek:onayla"](f, b.yil, b.ay, o.map((x) => x.personelId)), (s: { onaylanan: number; toplamKurus: number }) => `${s.onaylanan} kişi onaylandı: ${para(s.toplamKurus)} TL. Bordroya yansımaz.`) }] : []),
      ...(on.length ? [{ ad: `Onayı geri al (${on.length} kişi)`, fn: "sil" as const, yazma: true, calis: () => onayla(b, `${on.length} kişinin yükleme onayı geri alınsın mı?`, () => api()["yemek:onayGeriAl"](f, b.yil, b.ay, on.map((x) => x.personelId)), "Onay geri alındı.", { tehlike: true }) }] : []),
      ...(r?.durum === "ONERI" ? [{ ad: `Bakiyeden mahsup: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, `Mahsup: ${r.ad}`, [{ ad: "t", etiket: "Mahsup tutarı", t: "kurus", zorunlu: true, ipucu: "0 = kaldır" }], { t: para(r.mahsupKurus) }, (d) => api()["yemek:mahsup"](f, r.personelId, b.yil, b.ay, kurusNull(d.t)!)) }] : []),
      ...(kullaniciIzinleri() !== null && islemIzni("multinet.yukle") ? [{ ad: "Multinet yükleme dosyası (Excel)", calis: () => yuklemeExcel(b) }] : []),
      { ad: "Onaylananları Konsolide Maliyet'e aktar", yazma: true, calis: () => onayla(b, "Onaylı yüklemeler Konsolide Maliyet'e aktarılsın mı?", () => api()["yemek:maliyeteAktar"](f, b.yil, b.ay), (s: { yazilan: number }) => `${s.yazilan} birim yazıldı.`) },
    ];
  },
});

// ── Ek yüklemeler ──
const ekKisiSec = (): Ekran => ({
  baslik: "Ek yükleme: kişileri seçin", firma: "tek", donem: "ay",
  sekmeler: [sekme<MultinetKartSatiri>({
    ad: "Kişiler", anahtar: (r) => String(r.personelId), bos: "Kişi yok.",
    yukle: async (b) => ({ satirlar: await api()["yemek:kartlar"](b.firmaId!), ozet: [["Seçim", "Boşluk ile işaretleyin, F8 ile ekleyin", "vurgu"]] }),
    kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Sicil", d: (r) => r.sicilNo }, { b: "Kart", d: (r) => (r.kartMaske ? "var" : "yok"), renk: (r) => (r.kartMaske ? "iyi" : "uyari") }, { b: "Durum", d: (r) => (r.ayrildi ? "ayrıldı" : ""), renk: () => "soluk" }],
    islemler: (_r, l, b) => (l.length ? [{ ad: `Ek yükleme ekle (${l.length} kişi)`, fn: "yeni", yazma: true, calis: async () => {
      const magaza = (await api()["yemek:tarife"]()).filter((t) => t.kalem === "YEMEK" && t.grup === "MAGAZA" && t.gecerlilikBas <= `${b.donem}-31`).sort((x, y) => y.gecerlilikBas.localeCompare(x.gecerlilikBas))[0]?.gunlukKurus ?? 0;
      const d = await b.arac.form(`Ek yükleme: ${l.length} kişi`, [
        { ad: "tur", etiket: "Tür", t: "secim", secenekler: secenekler(EK_TUR), degisince: (x) => ({ gunluk: para(x === "HAFTASONU" ? HAFTASONU_GUNLUK : magaza) }) },
        { ad: "hesap", etiket: "Hesap", t: "secim", secenekler: [{ deger: "GUN", etiket: "Gün x günlük" }, { deger: "TUTAR", etiket: "Sabit tutar" }] },
        { ad: "gun", etiket: "Gün", denetle: (x, t) => (t.hesap === "GUN" ? tam(x) : null) }, { ad: "gunluk", etiket: "Günlük", t: "kurus", denetle: (x, t) => (t.hesap === "GUN" && !x ? "Günlük tutar gerekli" : null), ipucu: "hafta sonu tutarı kesinleşmedi, kontrol edin" },
        { ad: "tutar", etiket: "Sabit tutar", t: "kurus", denetle: (x, t) => (t.hesap === "TUTAR" && !x ? "Tutar gerekli" : null) }, { ad: "aciklama", etiket: "Açıklama" },
      ], { tur: "EK", hesap: "GUN", gun: "1", gunluk: para(magaza), tutar: "", aciklama: "" }, { aciklama: "Herkese aynı tutar öneri olarak eklenir. Onaylanmadan deftere ve Excel'e girmez.", dugme: "Ekle" });
      if (!d) return;
      const g = d.hesap === "GUN";
      const s = await api()["yemek:ekEkle"](b.firmaId!, b.yil, b.ay, { tur: d.tur as YemekEkTuru, personelIdler: l.map((x) => x.personelId), gun: g ? Number(d.gun) : null, gunlukKurus: g ? kurusNull(d.gunluk) : null, tutarKurus: g ? null : kurusNull(d.tutar), aciklama: d.aciklama ?? "" });
      b.arac.ileti(`${s.eklenen} kişiye öneri eklendi: ${para(s.toplamKurus)} TL. Esc ile listeye dönün.`, "iyi");
    } }] : []),
  })],
});
const ekler = sekme<YemekEkSatiri>({
  ad: "Ek yüklemeler", anahtar: (r) => String(r.id), bos: "Bu ay için ek yükleme yok. F8 ile ekleyin.",
  yukle: async (b) => { const l = await api()["yemek:ekler"](b.firmaId!, b.yil, b.ay); const on = l.filter((x) => x.durum === "ONAYLI"); return { satirlar: l, ek: l, ozet: [["Kişi", String(new Set(l.map((x) => x.personelId)).size)], ["Öneri", para(topla(l, (x) => x.tutarKurus) - topla(on, (x) => x.tutarKurus)), "uyari"], ["Onaylı", para(topla(on, (x) => x.tutarKurus)), "iyi"]] }; },
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Sicil", d: (r) => r.sicilNo }, { b: "Tür", d: (r) => EK_TUR[r.tur] }, { b: "Gün", d: (r) => r.gun, t: "sayi" }, { b: "Günlük", d: (r) => r.gunlukKurus, t: "kurus" }, { b: "Tutar", d: (r) => r.tutarKurus, t: "kurus", top: true }, { b: "Durum", d: (r) => (r.durum === "ONAYLI" ? "onaylı" : "öneri"), renk: (r) => (r.durum === "ONAYLI" ? "iyi" : "uyari") }, { b: "Açıklama", d: (r) => r.aciklama, g: 40 }, { b: "Kaydeden", d: (r) => r.kaydeden }],
  islemler: (_r, l, b, ek) => {
    const f = b.firmaId!, o = l.filter((x) => x.durum === "ONERI"), on = l.filter((x) => x.durum === "ONAYLI"), yaz = islemIzni("multinet.yaz"), ony = islemIzni("multinet.onayla");
    const turler = [...new Set(((ek as YemekEkSatiri[] | undefined) ?? []).filter((x) => x.durum === "ONAYLI").map((x) => x.tur))];
    return [
      ...(yaz ? [{ ad: "Ek yükleme ekle", fn: "yeni" as const, yazma: true, calis: () => b.arac.ac(ekKisiSec()) }, { ad: "Tarife farkını hesapla", yazma: true, calis: async () => { const s = await api()["yemek:farkOner"](f, b.yil, b.ay); b.arac.ileti(s.eklenen ? `${s.eklenen} kişiye tarife farkı önerildi: ${para(s.toplamKurus)} TL.` : "Tarife farkı çıkan onaylı yükleme yok.", s.eklenen ? "iyi" : "soluk"); } }] : []),
      ...(ony && o.length ? [{ ad: `Seçilenleri onayla (${o.length})`, fn: "duzenle" as const, yazma: true, calis: () => onayla(b, `${o.length} ek yükleme, ${para(topla(o, (x) => x.tutarKurus))} TL onaylansın mı?`, () => api()["yemek:ekOnayla"](f, o.map((x) => x.id), true), (n: number) => `${n} ek yükleme onaylandı.`) }] : []),
      ...(ony && on.length ? [{ ad: `Onayı geri al (${on.length})`, yazma: true, calis: () => onayla(b, `${on.length} satırın onayı geri alınsın mı?`, () => api()["yemek:ekOnayla"](f, on.map((x) => x.id), false), (n: number) => `${n} satırın onayı geri alındı.`, { tehlike: true }) }] : []),
      ...(yaz && o.length ? [silIslemi(b, `Önerileri sil (${o.length})`, `${o.length} öneri silinsin mi? Onaylı satırlar silinmez.`, () => api()["yemek:ekSil"](f, o.map((x) => x.id)))] : []),
      ...(islemIzni("multinet.yukle") ? turler.map((t): Islem => ({ ad: `Yükleme dosyası (Excel): ${EK_TUR[t]}`, calis: () => dosya(b, () => api()["yemek:ekExcel"](f, b.yil, b.ay, t)) })) : []),
    ];
  },
});

// ── Sipariş ve fatura ──
async function siparisForm(b: Baglam, s: MultinetSiparis | null) {
  const { listeler } = await api()["yemek:siparisler"](b.firmaId!, b.yil);
  const tutar = (ay: string, tur: string) => para(listeler.find((l) => l.ay === Number(ay) && l.tur === tur)?.kurus);
  return formKaydet(b, s ? `Sipariş: ${s.siparisNo}` : "Yeni sipariş", [
    { ad: "ay", etiket: "Yükleme ayı", t: "secim", secenekler: AY_ADI.map((etiket, i) => ({ deger: String(i + 1), etiket })), degisince: (d, t) => (s ? undefined : { tutar: tutar(d, t.tur!) }) }, { ad: "tur", etiket: "Tür", t: "secim", secenekler: secenekler(TUR_AD), degisince: (d, t) => (s ? undefined : { tutar: tutar(t.ay!, d) }) },
    { ad: "no", etiket: "Sipariş no", zorunlu: true }, { ad: "tarih", etiket: "Sipariş tarihi", t: "tarih", zorunlu: true }, { ad: "aktif", etiket: "Karta geçtiği gün", t: "tarih" }, { ad: "tutar", etiket: "Sipariş tutarı", t: "kurus", zorunlu: true, ipucu: "onaylı listeden gelir" }, { ad: "aciklama", etiket: "Açıklama" },
    { ad: "faturaNo", etiket: "Fatura no", bolum: "Fatura" }, { ad: "faturaTarihi", etiket: "Fatura tarihi", t: "tarih" }, { ad: "fatura", etiket: "Fatura tutarı", t: "kurus", ipucu: "gelmediyse boş" }, { ad: "odenen", etiket: "Ödenen", t: "kurus", ipucu: "ödenmediyse boş" },
  ], { ay: String(s?.ay ?? b.ay), tur: s?.tur ?? "ANA", no: s?.siparisNo ?? "", tarih: s?.siparisTarihi ?? b.bugun, aktif: s?.aktifTarihi ?? "", tutar: s ? para(s.tutarKurus) : tutar(String(b.ay), "ANA"), aciklama: s?.aciklama ?? "", faturaNo: s?.faturaNo ?? "", faturaTarihi: s?.faturaTarihi ?? "", fatura: para(s?.faturaKurus), odenen: para(s?.odenenKurus) },
  (d) => api()["yemek:siparisKaydet"](b.firmaId!, { id: s?.id ?? null, yil: b.yil, ay: Number(d.ay), tur: d.tur as MultinetSiparis["tur"], siparisNo: d.no!, siparisTarihi: d.tarih!, aktifTarihi: bosNull(d.aktif), tutarKurus: kurusNull(d.tutar)!, aciklama: d.aciklama ?? "", faturaNo: d.faturaNo ?? "", faturaTarihi: bosNull(d.faturaTarihi), faturaKurus: kurusNull(d.fatura), odenenKurus: kurusNull(d.odenen) }),
  { aciklama: "Bilgileri Multinet sitesinden girin." });
}
const siparis = sekme<MultinetSiparis>({
  ad: "Siparişler", anahtar: (r) => String(r.id), bos: "Bu yıl sipariş girilmedi. F8 ile ekleyin.",
  yukle: async (b) => { const v = await api()["yemek:siparisler"](b.firmaId!, b.yil); return { satirlar: v.siparisler, ozet: [["Sipariş", para(topla(v.siparisler, (s) => s.tutarKurus))], ["Fatura", para(topla(v.siparisler, (s) => s.faturaKurus))], ["Kalan ödeme", para(topla(v.siparisler, (s) => (s.faturaKurus ?? 0) - (s.odenenKurus ?? 0))), "uyari"]] }; },
  kolonlar: [{ b: "Sipariş no", d: (r) => r.siparisNo }, { b: "Ay", d: (r) => AY_ADI[r.ay - 1] }, { b: "Tür", d: (r) => TUR_AD[r.tur] }, { b: "Tarih", d: (r) => r.siparisTarihi, t: "tarih" }, { b: "Karta geçti", d: (r) => r.aktifTarihi, t: "tarih" }, { b: "Tutar", d: (r) => r.tutarKurus, t: "kurus", top: true }, { b: "Fatura no", d: (r) => r.faturaNo }, { b: "Fatura tarihi", d: (r) => r.faturaTarihi, t: "tarih" }, { b: "Fatura", d: (r) => r.faturaKurus, t: "kurus", top: true }, { b: "Ödenen", d: (r) => r.odenenKurus, t: "kurus", top: true }, { b: "Açıklama", d: (r) => r.aciklama, g: 40 }],
  islemler: (r, _s, b) => (islemIzni("multinet.yaz") ? [{ ad: "Yeni sipariş", fn: "yeni", yazma: true, calis: () => siparisForm(b, null) }, ...(r ? [{ ad: `Düzenle: ${r.siparisNo}`, fn: "duzenle" as const, yazma: true, calis: () => siparisForm(b, r) }, silIslemi(b, "Siparişi sil", `${r.siparisNo} numaralı sipariş ve fatura bilgisi silinsin mi? Multinet sitesindeki sipariş değişmez.`, () => api()["yemek:siparisSil"](b.firmaId!, r.id))] : [])] : []),
});
interface Karsilik { ay: number; tur: string; liste: number; siparis: number; fatura: number; faturasiz: number }
function karsilastir(v: MultinetSiparisOzeti): Karsilik[] {
  const m = new Map<string, Karsilik>();
  const al = (ay: number, tur: string) => { const k = `${ay}|${tur}`, x = m.get(k) ?? { ay, tur, liste: 0, siparis: 0, fatura: 0, faturasiz: 0 }; m.set(k, x); return x; };
  for (const l of v.listeler) al(l.ay, l.tur).liste += l.kurus;
  for (const s of v.siparisler) { const x = al(s.ay, s.tur); x.siparis += s.tutarKurus; x.fatura += s.faturaKurus ?? 0; if (s.faturaKurus === null) x.faturasiz++; }
  const sira = Object.keys(TUR_AD);
  return [...m.values()].sort((a, b) => b.ay - a.ay || sira.indexOf(a.tur) - sira.indexOf(b.tur));
}
const karsilikDurumu = (x: Karsilik): [string, Renk] => (!x.siparis ? ["Sipariş yok", "uyari"] : x.liste !== x.siparis ? [`Fark ${para(x.siparis - x.liste)}`, "hata"] : x.faturasiz ? ["Fatura bekliyor", "vurgu"] : x.fatura !== x.siparis ? [`Fatura farkı ${para(x.fatura - x.siparis)}`, "vurgu"] : ["Tuttu", "iyi"]);
const siparisKontrol = sekme<Karsilik>({
  ad: "Liste, sipariş, fatura", anahtar: (r) => `${r.ay}|${r.tur}`, bos: "Onaylı yükleme ya da sipariş yok.",
  yukle: async (b) => { const l = karsilastir(await api()["yemek:siparisler"](b.firmaId!, b.yil)), n = l.filter((x) => x.liste !== x.siparis).length; return { satirlar: l, ozet: [["Tutmayan yükleme", String(n), n ? "hata" : "iyi"]] }; },
  kolonlar: [{ b: "Ay", d: (r) => AY_ADI[r.ay - 1] }, { b: "Tür", d: (r) => TUR_AD[r.tur] }, { b: "Onaylı liste", d: (r) => r.liste, t: "kurus", top: true }, { b: "Sipariş", d: (r) => r.siparis, t: "kurus", top: true }, { b: "Fatura", d: (r) => r.fatura, t: "kurus", top: true }, { b: "Durum", d: (r) => karsilikDurumu(r)[0], renk: (r) => karsilikDurumu(r)[1] }],
});

// ── Kartlar ──
type KartSatiri = MultinetKartExcelOnizleme["satirlar"][number];
const KART_DURUM: Record<KartSatiri["durum"], [string, Renk]> = { YENI: ["yeni", "iyi"], DEGISIR: ["kart değişir", "uyari"], AYNI: ["aynı", "soluk"], HATA: ["hata", "hata"] };
const kartExcelEkrani = (d: MultinetKartExcelDosya, o: MultinetKartExcelOnizleme): Ekran => {
  let bitti = false;
  return { baslik: "Kart numaralarını Excel'den al", firma: "tek", sekmeler: [sekme<KartSatiri>({
    ad: "Önizleme", anahtar: (r) => String(r.satir),
    yukle: async () => ({ satirlar: o.satirlar, uyarilar: o.genelHatalar, ozet: [["Dosya", d.dosya], ["Yeni", String(o.yeni), "iyi"], ["Değişen", String(o.degisir), "uyari"], ["Aynı", String(o.ayni)], ["Hatalı", String(o.hatali), o.hatali ? "hata" : "iyi"], ...(bitti ? [["Durum", "Yazıldı", "iyi"] as [string, string, Renk]] : [])] }),
    kolonlar: [{ b: "Satır", d: (r) => r.satir, t: "sayi" }, { b: "Sicil / TC", d: (r) => r.kimlik }, { b: "Ad Soyad", d: (r) => r.ad }, { b: "Kart", d: (r) => r.kartMaske }, { b: "Sonuç", d: (r) => r.hata ?? KART_DURUM[r.durum][0], g: 60, renk: (r) => KART_DURUM[r.durum][1] }],
    islemler: (_r, _s, b) => (!bitti && o.yeni + o.degisir > 0 && !o.genelHatalar.length ? [{ ad: `Kartları kaydet (${o.yeni + o.degisir} kişi)`, fn: "yeni", yazma: true, calis: () => onayla(b, `${o.yeni} yeni, ${o.degisir} değişen kart yazılsın mı? Hatalı satırlar atlanır.`, async () => { const s = await api()["yemek:kartExcelUygula"](b.firmaId!, d.anahtar); bitti = true; return s; }, (s: { yeni: number; degisen: number; atlanan: number }) => `${s.yeni} yeni, ${s.degisen} değişen kart yazıldı${s.atlanan ? `, ${s.atlanan} satır atlandı` : ""}.`) }] : []),
  })] };
};
const kartGecmisi = (k: MultinetKartSatiri): Ekran => ({ baslik: `Kart geçmişi: ${k.ad}`, firma: "tek", sekmeler: [sekme<Awaited<ReturnType<Window["api"]["yemek:kartGecmisi"]>>[number]>({ ad: "Kartlar", anahtar: (r) => String(r.id), bos: "Kart kaydı yok.", yukle: async (b) => ({ satirlar: await api()["yemek:kartGecmisi"](b.firmaId!, k.personelId) }), kolonlar: [{ b: "Kart", d: (r) => r.kartMaske }, { b: "Başlangıç", d: (r) => r.baslangic, t: "tarih" }, { b: "Bitiş", d: (r) => r.bitis, t: "tarih" }, { b: "Neden", d: (r) => r.neden, g: 50 }, { b: "Kaydeden", d: (r) => r.olusturan }] })] });
const kartlar = sekme<MultinetKartSatiri>({
  ad: "Kartlar", anahtar: (r) => String(r.personelId), bos: "Kişi yok.",
  yukle: async (b) => { const l = await api()["yemek:kartlar"](b.firmaId!), yok = l.filter((x) => !x.kartMaske && !x.ayrildi).length, cift_ = l.filter((x) => x.yinelenen).length; return { satirlar: l, ozet: [["Kişi", String(l.length)], ["Kartı olmayan", String(yok), yok ? "uyari" : "iyi"], ...(cift_ ? [["Aynı numara", String(cift_), "hata"] as [string, string, Renk]] : [])] }; },
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Sicil", d: (r) => r.sicilNo }, { b: "Kart", d: (r) => r.kartNo ?? r.kartMaske ?? "yok", renk: (r) => (r.yinelenen ? "hata" : r.kartMaske ? undefined : "uyari") }, { b: "Başlangıç", d: (r) => r.baslangic, t: "tarih" }, { b: "Durum", d: (r) => [r.ayrildi ? "ayrıldı" : "", r.yinelenen ? "numara başka kişide de var" : ""].filter(Boolean).join(", "), renk: (r) => (r.yinelenen ? "hata" : "soluk") }],
  islemler: (r, _s, b) => {
    const f = b.firmaId!, yaz = islemIzni("multinet.kartyaz");
    return [
      ...(yaz ? [{ ad: "Excel'den kart numarası al", fn: "yeni" as const, yazma: true, calis: async () => { const yol = await dosyaSec(b); if (!yol) return; const s = await api()["yemek:kartExcelOnizle"](f, yol); b.arac.ac(kartExcelEkrani(s.dosya, s.onizleme)); } }] : []),
      ...(r && yaz ? [
        { ad: `Kart numarası: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, `Kart: ${r.ad}`, [{ ad: "no", etiket: "Yeni kart no", zorunlu: true }, { ad: "neden", etiket: "Değişim nedeni" }], { no: "", neden: "" }, (d) => api()["yemek:kartKaydet"](f, r.personelId, d.no!.trim(), bosNull(d.neden) ?? undefined), { aciklama: r.kartMaske ? `Şimdiki kart ${r.kartMaske}; geçmişe taşınır.` : "Numara metin olarak saklanır, baştaki sıfırlar korunur." }) },
        ...(r.kartMaske ? [{ ad: "Kartı kaldır", fn: "sil" as const, yazma: true, calis: () => onayla(b, `${r.ad} kişisinin kartı kaldırılsın mı? Geçmişte kalır.`, () => api()["yemek:kartKaydet"](f, r.personelId, null), "Kart kaldırıldı.", { tehlike: true }) }] : []),
      ] : []),
      ...(r ? [{ ad: "Kart geçmişi", calis: () => b.arac.ac(kartGecmisi(r)) }] : []),
    ];
  },
});

// ── Ayrılış uzlaştırma ──
const ayrilisDurumu = (s: YemekAyrilisSatiri): [string, Renk] => (s.durum === "ONERI" ? ["Öneri", "uyari"] : s.acikKurus && !s.acikKapali ? ["Açık, 196 Avans", "hata"] : s.acikKurus ? ["Açık kapandı", "iyi"] : s.kesintiKurus ? ["Maaştan kesildi", "vurgu"] : ["Geri çekim", "iyi"]);
const ayrilis = sekme<YemekAyrilisSatiri>({
  ad: "Ayrılış", anahtar: (r) => String(r.personelId), bos: "Bu ayda Merkez/Depo çıkışı yok.",
  yukle: async (b) => ({ satirlar: await api()["yemek:ayrilis"](b.firmaId!, b.yil, b.ay) }),
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Yer", d: (r) => r.lokasyonAd, g: 22 }, { b: "Çıkış", d: (r) => r.cikisTarihi, t: "tarih" }, { b: "Kalan gün", d: (r) => `${r.kalanGun}/${r.ayGunu}` }, { b: "Hak edilmeyen", d: (r) => r.hakEdilmeyenKurus, t: "kurus", top: true }, { b: "Kartta kalan", d: (r) => (r.kartKalanKurus === null ? "girilmedi" : para(r.kartKalanKurus) || "0,00"), t: "sag", renk: (r) => (r.kartKalanKurus === null ? "uyari" : undefined) }, { b: "Geri çekim", d: (r) => r.geriCekimKurus, t: "kurus", top: true }, { b: "Fazla harcama", d: (r) => r.fazlaKurus, t: "kurus", top: true }, { b: "Maaştan kesinti", d: (r) => r.kesintiKurus, t: "kurus", top: true }, { b: "Açık / 196", d: (r) => r.acikKurus, t: "kurus", top: true, renk: (r) => (r.acikKurus && !r.acikKapali ? "hata" : undefined) }, { b: "Durum", d: (r) => ayrilisDurumu(r)[0], renk: (r) => ayrilisDurumu(r)[1] }, { b: "Uyarı", d: (r) => r.uyarilar.join("; "), renk: () => "uyari" }],
  ayrinti: (r) => [bolum("Hesap", [cift("Aylık tutar", para(r.aylikKurus)), cift("Hak edilmeyen", para(r.hakEdilmeyenKurus)), cift("Kural", "Kartta kalan kadarı geri çekilir, fazlası çıkış ayı bordrosundan kesilir.")]), ...(r.acikKapanisNotu ? [bolum("Kapanış notu", [cift("", r.acikKapanisNotu)])] : []), ...(r.uyarilar.length ? [bolum("Uyarılar", r.uyarilar.map((u) => cift("!", u, "uyari")))] : [])],
  islemler: (r, _s, b) => {
    if (!r) return [];
    const f = b.firmaId!, id = r.personelId, ony = islemIzni("multinet.onayla") && islemIzni("bordro.yaz");
    return [
      ...(r.durum === "ONERI" && islemIzni("multinet.yaz") ? [{ ad: `Kartta kalan tutar: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, `Kartta kalan: ${r.ad}`, [{ ad: "t", etiket: "Kartta kalan", t: "kurus", ipucu: "Multinet'ten bakın; boş = girilmedi" }], { t: r.kartKalanKurus === null ? "" : para(r.kartKalanKurus) }, (d) => api()["yemek:ayrilisKaydet"](f, b.yil, b.ay, id, kurusNull(d.t))) }] : []),
      ...(r.durum === "ONERI" && ony && r.kartKalanKurus !== null ? [{ ad: "Onayla ve bordroya yaz", fn: "yeni" as const, yazma: true, calis: () => onayla(b, `${r.ad} için uzlaştırma onaylansın mı? Kesinti çıkış ayı bordrosuna yazılır.`, () => api()["yemek:ayrilisOnayla"](f, b.yil, b.ay, id), (s: { geriCekimKurus: number; kesintiKurus: number; acikKurus: number }) => `Geri çekim ${para(s.geriCekimKurus)}, maaştan kesinti ${para(s.kesintiKurus)}${s.acikKurus ? `, açık ${para(s.acikKurus)}` : ""} TL.`) }] : []),
      ...(r.durum === "ONAYLI" && ony ? [{ ad: "Onayı geri al", fn: "sil" as const, yazma: true, calis: async () => { if (!(await b.arac.onay(`${r.ad} için onay geri alınsın mı?`, { tehlike: true }))) return; const s = await api()["yemek:ayrilisGeriAl"](f, b.yil, b.ay, id); b.arac.ileti(s.uyari ?? "Onay geri alındı.", s.uyari ? "uyari" : "iyi"); } }] : []),
      ...(r.durum === "ONAYLI" && ony && r.acikKurus ? [r.acikKapali ? { ad: "Açık kalemi yeniden aç", yazma: true, calis: () => api()["yemek:ayrilisAcikKapat"](f, b.yil, b.ay, id, false) } : { ad: "Açık kalemi kapat", yazma: true, calis: () => formKaydet(b, "Açık kalemi kapat", [{ ad: "not", etiket: "Kapanış notu", ipucu: "ör. ödendi" }], { not: r.acikKapanisNotu ?? "" }, (d) => api()["yemek:ayrilisAcikKapat"](f, b.yil, b.ay, id, true, bosNull(d.not))) }] : []),
    ];
  },
});

// ── Bakiye raporu (saklanmaz) ──
const bakiyeEkrani = (v: MultinetBakiyeRaporu, yil: number): Ekran => ({ baslik: "Multinet bakiye raporu", firma: "tek", sekmeler: [sekme<MultinetBakiyeRaporu["satirlar"][number]>({
  ad: "Bakiyeler", anahtar: (r) => String(r.satir),
  yukle: async () => ({ satirlar: v.satirlar, ozet: [["Dosya", v.dosya], ["Toplam bakiye", para(topla(v.satirlar, (x) => x.bakiyeKurus))], ...(v.okunamayan ? [["Okunamayan satır", String(v.okunamayan), "uyari"] as [string, string, Renk]] : [])], uyarilar: ["Kaydedilmez. Karttaki bakiyeye muhasebenin benzin yüklemesi de dahildir, bu yüzden mahsup kendiliğinden yazılmaz."] }),
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad ?? "sicil bulunamadı", renk: (r) => (r.ad ? undefined : "hata") }, { b: "Sicil", d: (r) => r.sicilNo }, { b: "Karttaki bakiye", d: (r) => r.bakiyeKurus, t: "kurus", top: true }, { b: `${yil} yüklenen`, d: (r) => r.yuklenenKurus, t: "kurus", top: true }, { b: "Son işlem", d: (r) => r.sonIslem }, { b: "Durum", d: (r) => (!r.ad ? "bu firmada yok" : r.ayrildi && r.bakiyeKurus ? "ayrıldı, bakiyesi var" : r.bakiyeKurus > r.yuklenenKurus ? "yüklenenden fazla" : ""), renk: (r) => (r.ad ? "uyari" : "hata") }],
})] });

// ── Tarife ──
const TARIFE_TURU: Record<string, string> = { "YEMEK|MAGAZA": "Yemek, mağaza (günlük)", "YEMEK|MERKEZ_DEPO": "Yemek, merkez/depo (aylık sabit)", "YOL|ISTANBUL": "Yol, İstanbul", "YOL|ANKARA": "Yol, Ankara", "YOL|IZMIR": "Yol, İzmir", "YOL|BURSA": "Yol, Bursa" };
const tarifeAnahtari = (t: YanHakTarifeSatiri) => `${t.kalem}|${t.kalem === "YOL" ? t.bolge : t.grup}`;
async function tarifeForm(b: Baglam, r: YanHakTarifeSatiri | null) {
  const l = await api()["yemek:tarife"]();
  const doldur = (tur: string) => { const t = l.filter((x) => tarifeAnahtari(x) === tur).sort((x, y) => y.gecerlilikBas.localeCompare(x.gecerlilikBas))[0]; return { tutar: para(t?.sabitKurus ?? t?.gunlukKurus), ust: para(t?.ustSinirKurus), tamAy: t?.tamAyGun ? String(t.tamAyGun) : "", kapsam: t?.kapsam ?? "" }; };
  const ilk = r ? tarifeAnahtari(r) : "YEMEK|MAGAZA";
  return formKaydet(b, "Yeni tarife", [
    { ad: "tur", etiket: "Tarife", t: "secim", secenekler: secenekler(TARIFE_TURU), degisince: doldur }, { ad: "ay", etiket: "Geçerli olduğu ilk ay", t: "ay", zorunlu: true }, { ad: "tutar", etiket: "Tutar", t: "kurus", zorunlu: true, ipucu: "merkez/depoda aylık, ötekilerde günlük" },
    { ad: "ust", etiket: "Aylık üst sınır", t: "kurus", bolum: "Yalnız yol" }, { ad: "tamAy", etiket: "Tam ay sayılan gün", denetle: (d) => (!d || (/^\d+$/.test(d) && Number(d) >= 1 && Number(d) <= 31) ? null : "1 ile 31 arasında yazın"), ipucu: "bu gün ve üstünde üst sınır verilir" }, { ad: "kapsam", etiket: "Yalnız bu yerler", ipucu: "virgülle; boş = bölgenin tamamı" },
  ], { tur: ilk, ay: "", ...doldur(ilk) }, (d) => {
    const [kalem, kod] = d.tur!.split("|") as [YanHakTarifeGirdi["kalem"], string], yol = kalem === "YOL", sabit = kod === "MERKEZ_DEPO", tutar = kurusNull(d.tutar)!;
    return api()["yemek:tarifeKaydet"]({ kalem, grup: (yol ? "" : kod) as YanHakTarifeGirdi["grup"], bolge: (yol ? kod : "") as YanHakTarifeGirdi["bolge"], gecerlilikBas: `${d.ay}-01`, gunlukKurus: sabit ? 0 : tutar, sabitKurus: sabit ? tutar : null, ustSinirKurus: yol ? kurusNull(d.ust) : null, tamAyGun: yol && d.tamAy ? Number(d.tamAy) : null, kapsam: yol ? d.kapsam ?? "" : "" });
  }, { aciklama: "Bütün firmalar için geçerlidir. Onaylı aylar değişmez; geriye dönük artışın farkı Ek yüklemeler'de hesaplanır.", bitti: "Tarife kaydedildi. Onaylı yüklemeler değişmedi." });
}
const tarife = sekme<YanHakTarifeSatiri>({
  ad: "Tarife", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["yemek:tarife"]() }),
  kolonlar: [{ b: "Tarife", d: (r) => TARIFE_TURU[tarifeAnahtari(r)] ?? tarifeAnahtari(r), g: 40 }, { b: "Geçerli", d: (r) => tarihGoster(r.gecerlilikBas) }, { b: "Günlük", d: (r) => r.gunlukKurus, t: "kurus" }, { b: "Aylık sabit", d: (r) => r.sabitKurus, t: "kurus" }, { b: "Üst sınır", d: (r) => r.ustSinirKurus, t: "kurus" }, { b: "Tam ay günü", d: (r) => r.tamAyGun, t: "sayi" }, { b: "Yerler", d: (r) => r.kapsam }, { b: "Açıklama", d: (r) => r.aciklama, g: 40 }],
  islemler: (r, _s, b) => (kullaniciIzinleri() !== null && islemIzni("multinet.onayla") ? [{ ad: "Yeni tarife", fn: "yeni", yazma: true, calis: () => tarifeForm(b, r) }] : []),
});
const defter = sekme<YemekBakiyeSatiri>({
  ad: "Yıl defteri", anahtar: (r) => `${r.personelId}-${r.ay}-${r.kaynak}`, bos: "Bu yıl yükleme yok.", yukle: async (b) => ({ satirlar: await api()["yemek:defter"](b.firmaId!, b.yil) }),
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Ay", d: (r) => `${String(r.ay).padStart(2, "0")}.${r.yil}` }, { b: "Yüklenen", d: (r) => r.yuklenenKurus, t: "kurus", top: true }, { b: "Mahsup", d: (r) => r.mahsupKurus, t: "kurus", top: true }, { b: "Geri çekim", d: (r) => r.geriCekimKurus, t: "kurus", top: true }, { b: "Kaynak", d: (r) => r.kaynak }],
  islemler: (_r, _s, b) => (kullaniciIzinleri() === null ? [] : [{ ad: "Multinet bakiye raporunu aç (Excel)", fn: "yeni", calis: async () => { const yol = await dosyaSec(b); if (yol) b.arac.ac(bakiyeEkrani(await api()["yemek:bakiyeRaporu"](b.firmaId!, b.yil, yol), b.yil)); } }]),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MASAUSTU: Sekme<any>[] = [yukleme, defter, tarife];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const WEB: Sekme<any>[] = [yukleme, ekler, siparis, siparisKontrol, defter, kartlar, ayrilis, tarife];
export const yhMultinet: Ekran = {
  baslik: "Multinet / Yemek", firma: "tek", donem: "ay",
  /** Kart, sipariş, ek yükleme ve ayrılış kanalları yalnız sunucu sürümündedir. */
  get sekmeler() { return kullaniciIzinleri() === null ? MASAUSTU : WEB; },
};

/** Arabuluculuk kaydının hakediş, kesinti ve taksitleri. Her değişiklik kaydın tamamını yazar. */
import type { ArabuluculukSatiri } from "../../../../shared/api";
import type { ArabuluculukKalem, ArabuluculukKalemTuru, ArabuluculukVade } from "@bordro/db/tipler";
import { bosNull, kurusNull } from "../bicimle";
import { sekme, type Baglam, type Cift, type Ekran, type Secenek } from "../tipler";
import { api, bolum, cift, formKaydet, para, silIslemi, topla } from "./ortak";

const s = (o: Record<string, string>): Secenek[] => Object.entries(o).map(([deger, etiket]) => ({ deger, etiket }));
const HAKEDIS = { KIDEM: "Kıdem", IHBAR: "İhbar", MAAS: "Maaş", MESAI: "Fazla Mesai", YILLIK_IZIN: "Yıllık İzin", PRIM: "Prim", DIGER: "Diğer" };
const KESINTI = { AVANS: "Avans", HACIZ: "Haciz / Nafaka", DIGER: "Diğer" };
const TUR: Record<string, string> = { ...HAKEDIS, ...KESINTI };
const KAYNAK = { BORDRO: "Bordro", KIDEM: "Kıdem", EK: "Ek" };
const isaret = (k: ArabuluculukKalem) => (k.yon === "HAKEDİŞ" ? 1 : -1) * k.tutarKurus;

export const arabuluculukKalemleri = (id: number, ad: string): Ekran => {
  const oku = async (b: Baglam): Promise<ArabuluculukSatiri> => {
    const r = (await api()["hukuk:ozet"](b.firmaId)).arabuluculuklar.find((x) => x.id === id);
    if (!r) throw new Error("Arabuluculuk kaydı bulunamadı; silinmiş olabilir.");
    return r;
  };
  /** Kaydı yeniden okuyup değişikliği uygular, tamamını yazar. */
  const yaz = async (b: Baglam, degistir: (r: ArabuluculukSatiri) => Partial<Pick<ArabuluculukSatiri, "kalemler" | "vadeler" | "bordroDonemi">>) => {
    const eski = await oku(b), r = { ...eski, ...degistir(eski) };
    const kalemler = r.kalemler.map((k, i) => ({ yon: k.yon, tur: k.tur, ad: k.ad, kaynak: k.kaynak, tutarKurus: k.tutarKurus, aciklama: k.aciklama, sira: i + 1 }));
    const vadeler = r.vadeler.map((v, i) => ({ vadeTarihi: v.vadeTarihi, tutarKurus: v.tutarKurus, odemeTarihi: v.odemeTarihi, aciklama: v.aciklama, sira: i + 1 }));
    return api()["hukuk:arabuluculukKaydet"](r.firmaId, {
      id: r.id, personelId: r.personelId, basvurucu: r.basvurucu, basvuruTarihi: r.basvuruTarihi, arabulucu: r.arabulucu, buroDosyaNo: r.buroDosyaNo, toplantiTarihi: r.toplantiTarihi, durum: r.durum, anlasmaTarihi: r.anlasmaTarihi,
      anlasmaTutarKurus: kalemler.length ? Math.max(0, topla(r.kalemler, isaret)) : r.anlasmaTutarKurus, odemeVadesi: vadeler[0]?.vadeTarihi ?? (eski.vadeler.length ? null : r.odemeVadesi), odemeTarihi: vadeler.length ? null : r.odemeTarihi, bordroDonemi: r.bordroDonemi,
      arabulucuUcretPayi: r.arabulucuUcretPayi, arabulucuUcretKurus: r.arabulucuUcretKurus, aciklama: r.aciklama, kalemler, vadeler,
    });
  };
  const ozet = (r: ArabuluculukSatiri): Cift[] => {
    const fark = (r.anlasmaTutarKurus ?? 0) - topla(r.vadeler, (v) => v.tutarKurus), m = r.mutabakat;
    return [["Hakediş", para(r.hakedisToplamKurus)], ["Kesinti", para(r.kesintiToplamKurus)], ["Anlaşma tutarı", para(r.anlasmaTutarKurus), "vurgu"], ...(r.vadeler.length ? [["Taksitlerle fark", fark ? para(fark) : "yok", fark ? "hata" : "iyi"] as Cift] : []), ...(m ? [[`Bordro ${m.donem}`, m.farkKurus === null ? "yok" : m.uyumlu ? "uyumlu" : `fark ${para(m.farkKurus)}`, m.uyumlu ? "iyi" : "uyari"] as Cift] : [])];
  };
  type Sirali<T> = T & { i: number };
  const kalemForm = (b: Baglam, yon: ArabuluculukKalem["yon"], k: Sirali<ArabuluculukKalem> | null) => {
    const turler: Record<string, string> = yon === "HAKEDİŞ" ? HAKEDIS : KESINTI;
    return formKaydet(b, k ? k.ad : yon === "HAKEDİŞ" ? "Yeni hakediş" : "Yeni kesinti", [
      { ad: "tur", etiket: "Tür", t: "secim", secenekler: s(turler), degisince: (d, t) => (!t.ad || t.ad === "Ek Ödeme" || Object.values(turler).includes(t.ad) ? { ad: turler[d]! } : undefined) }, { ad: "ad", etiket: "Kalem adı", zorunlu: true }, { ad: "tutar", etiket: "Tutar", t: "kurus", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama" },
    ], { tur: k?.tur ?? (yon === "HAKEDİŞ" ? "DIGER" : "AVANS"), ad: k?.ad ?? (yon === "HAKEDİŞ" ? "Ek Ödeme" : "Avans"), tutar: para(k?.tutarKurus), aciklama: k?.aciklama ?? "" }, (d) => yaz(b, (r) => {
      const yeni: ArabuluculukKalem = { yon, tur: d.tur as ArabuluculukKalemTuru, ad: d.ad!, kaynak: k?.kaynak ?? "EK", tutarKurus: kurusNull(d.tutar)!, aciklama: bosNull(d.aciklama), sira: 0 };
      return { kalemler: k ? r.kalemler.map((x, i) => (i === k.i ? yeni : x)) : [...r.kalemler, yeni] };
    }));
  };
  const vadeForm = async (b: Baglam, v: Sirali<ArabuluculukVade> | null) => {
    const r = await oku(b), kalan = Math.max(0, (r.anlasmaTutarKurus ?? 0) - topla(r.vadeler, (x) => x.tutarKurus));
    return formKaydet(b, v ? `${v.i + 1}. taksit` : "Yeni taksit", [{ ad: "tarih", etiket: "Vade", t: "tarih", zorunlu: true }, { ad: "tutar", etiket: "Tutar", t: "kurus", zorunlu: true }, { ad: "odeme", etiket: "Ödendiği gün", t: "tarih", ipucu: "ödenmediyse boş" }, { ad: "aciklama", etiket: "Açıklama" }],
      { tarih: v?.vadeTarihi ?? r.odemeVadesi ?? r.anlasmaTarihi ?? b.bugun, tutar: v ? para(v.tutarKurus) : kalan ? para(kalan) : "", odeme: v?.odemeTarihi ?? "", aciklama: v?.aciklama ?? "" }, (d) => yaz(b, (x) => {
        const yeni: ArabuluculukVade = { vadeTarihi: d.tarih!, tutarKurus: kurusNull(d.tutar)!, odemeTarihi: bosNull(d.odeme), aciklama: bosNull(d.aciklama), sira: 0 };
        return { vadeler: v ? x.vadeler.map((y, i) => (i === v.i ? yeni : y)) : [...x.vadeler, yeni] };
      }));
  };
  const bordrodan = async (b: Baglam) => {
    const r = await oku(b);
    if (!r.personelId) return b.arac.ileti("Kayıtta personel seçili değil; önce kaydı düzenleyip personeli seçin.", "uyari");
    const d = await b.arac.form("Bordro ve çıkıştan getir", [{ ad: "ay", etiket: "Bordro ayı", t: "ay", ipucu: "boş = çıkış ayı" }], { ay: r.bordroDonemi ?? "" }, { dugme: "Getir" });
    if (!d) return;
    const o = await api()["hukuk:arabuluculukOner"](r.firmaId, r.personelId, bosNull(d.ay));
    const bolumler = [bolum("Gelecek kalemler", o.kalemler.map((k) => cift(k.ad, para(isaret(k))))), ...(o.uyarilar.length ? [bolum("Uyarılar", o.uyarilar.map((u) => cift("!", u, "uyari")))] : [])];
    if (!o.kalemler.length) return b.arac.bilgi("Kalem bulunamadı", bolumler);
    await b.arac.bilgi("Bordro ve çıkış kaydından gelenler", bolumler);
    if (!(await b.arac.onay(`${o.kalemler.length} kalem yazılsın mı?`, { aciklama: r.kalemler.length ? `Kayıttaki ${r.kalemler.length} kalemin yerine geçer.` : undefined, tehlike: r.kalemler.length > 0 }))) return;
    await yaz(b, () => ({ kalemler: o.kalemler, ...(o.bordroDonemi ? { bordroDonemi: o.bordroDonemi } : {}) }));
    b.arac.ileti(`${o.kalemler.length} kalem yazıldı.`, "iyi");
  };
  return {
    baslik: `Hakediş ve taksitler: ${ad}`, firma: "hepsi",
    sekmeler: [
      sekme<Sirali<ArabuluculukKalem>>({
        ad: "Kalemler", anahtar: (r) => String(r.i), bos: "Kalem yok. F8 ile hakediş ekleyin.", yukle: async (b) => { const r = await oku(b); return { satirlar: r.kalemler.map((k, i) => ({ ...k, i })), ozet: ozet(r) }; },
        kolonlar: [{ b: "Kalem", d: (r) => r.ad }, { b: "Yön", d: (r) => (r.yon === "HAKEDİŞ" ? "hakediş" : "kesinti"), renk: (r) => (r.yon === "HAKEDİŞ" ? "iyi" : "uyari") }, { b: "Tür", d: (r) => TUR[r.tur] ?? r.tur }, { b: "Kaynak", d: (r) => KAYNAK[r.kaynak] }, { b: "Tutar", d: isaret, t: "kurus", top: true }, { b: "Açıklama", d: (r) => r.aciklama, g: 50 }],
        islemler: (r, _s, b) => [{ ad: "Hakediş ekle", fn: "yeni", yazma: true, calis: () => kalemForm(b, "HAKEDİŞ", null) }, { ad: "Kesinti ekle", yazma: true, calis: () => kalemForm(b, "KESİNTİ", null) }, { ad: "Bordro ve çıkış kaydından getir", yazma: true, calis: () => bordrodan(b) }, ...(r ? [{ ad: `Düzenle: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => kalemForm(b, r.yon, r) }, silIslemi(b, "Kalemi sil", `${r.ad} silinsin mi?`, () => yaz(b, (x) => ({ kalemler: x.kalemler.filter((_, i) => i !== r.i) })))] : [])],
      }),
      sekme<Sirali<ArabuluculukVade>>({
        ad: "Taksitler", anahtar: (r) => String(r.i), bos: "Taksit yok. F8 ile ekleyin.", yukle: async (b) => { const r = await oku(b); return { satirlar: r.vadeler.map((v, i) => ({ ...v, i })), ozet: ozet(r) }; },
        kolonlar: [{ b: "Taksit", d: (r) => `${r.i + 1}. taksit` }, { b: "Vade", d: (r) => r.vadeTarihi, t: "tarih" }, { b: "Tutar", d: (r) => r.tutarKurus, t: "kurus", top: true }, { b: "Ödendi", d: (r) => r.odemeTarihi, t: "tarih", renk: () => "iyi" }, { b: "Açıklama", d: (r) => r.aciklama, g: 50 }],
        islemler: (r, _s, b) => [{ ad: "Taksit ekle", fn: "yeni", yazma: true, calis: () => vadeForm(b, null) }, ...(r ? [{ ad: `Düzenle: ${r.i + 1}. taksit`, fn: "duzenle" as const, yazma: true, calis: () => vadeForm(b, r) }, silIslemi(b, "Taksiti sil", `${r.i + 1}. taksit silinsin mi?`, () => yaz(b, (x) => ({ vadeler: x.vadeler.filter((_, i) => i !== r.i) })))] : [])],
      }),
    ],
  };
};

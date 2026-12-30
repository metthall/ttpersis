/**
 * Yan Haklar ekranlarının (Multinet dışı) sekme tanımları: satırlar, sütunlar, özet ve işlemler.
 * Klasik sayfa (`YanHakEkrani.tsx`) ile terminal ekranı (`tui/ekranlar/yanhak.ts`) aynı tanımı çizer; hesap `@bordro/db/yan-hak-kayit` içindedir.
 */
import { aySiniri, bordroOnerisi, CIFT_NAKIT, yanHakAlaniGecerli, YANHAK_ALANLARI, YANHAK_BIRIMLERI, YANHAK_MALIYET_TURLERI, type YanHakAyi, type YanHakExcelTuru, type YanHakHak, type YanHakKisi, type YanHakTablosu, type YanHakVarlik } from "@bordro/db/yan-hak-kayit";
import { kurustanMetin, metindenKurus, tarihGoster } from "@/lib/dogrulama";
import type { RozetTon } from "./YanHaklarOrtak";

export interface YhKpi { etiket: string; deger: string; alt: string; ton?: "uyari" | "tehlike" | "yesil" }
/** Sütunlar [başlık, hücre alanı, tür]; "durum" sütunu satırın `ton` rengini alır. */
export type YhKolon = readonly [baslik: string, alan: string, tur?: "kurus" | "sayi" | "tarih" | "durum"];
export interface YhSatir { anahtar: string; h: Record<string, string | number | null>; ton?: RozetTon; id?: number; tablo?: YanHakTablosu; /** Düzenlenecek kayıt */ kayit?: object }
export interface YhIslem {
  ad: string; onay?: string; /** Onayda gösterilen kapsam ve toplam (süzülmemiş ay) */ ozet?: (tum: YanHakAyi) => string; ilk?: boolean;
  /** Satır seçmeden çalışır. */
  genel?: boolean; izin?: string;
  calis: (v: YanHakAyi, secili: YhSatir[]) => Promise<string>;
}
export interface YhSekme {
  ad: string; kolonlar: readonly YhKolon[]; satirlar: (v: YanHakAyi) => YhSatir[]; kpi?: (v: YanHakAyi) => YhKpi[]; not?: string; bos: string;
  /** Yeni kayıt hangi tabloya, hangi hazır değerlerle açılır (hazır alanlar formda sorulmaz). */
  yeni?: { tablo: YanHakTablosu; ad: string; sabit?: Record<string, string> }[];
  excel?: YanHakExcelTuru; islemler?: YhIslem[];
}
export interface YhEkran { baslik: string; aciklama: string; sekmeler: YhSekme[] }

const tl = (k: number) => `${kurustanMetin(k)} ₺`;
const topla = <T,>(l: readonly T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0);
const kesisir = (v: YanHakAyi, x: { baslangic: string; bitis: string | null }) => { const [b, s] = aySiniri(v.yil, v.ay); return x.baslangic <= s && (!x.bitis || x.bitis >= b); };
const guncel = (v: YanHakAyi, x: { baslangic: string; bitis: string | null }) => kesisir(v, x) || x.baslangic > aySiniri(v.yil, v.ay)[1];

/** Seçili firmanın görünümü: varlık firmasına, kişi kayıtları kişinin firmasına göre. */
export function firmayaSuz(v: YanHakAyi, firmaId: number | null): YanHakAyi {
  if (firmaId === null) return v;
  const kisiler = v.kisiler.filter((k) => k.firmaId === firmaId), kisi = new Set(kisiler.map((k) => k.personelId));
  const varliklar = v.varliklar.filter((x) => x.firma_id === firmaId), varlik = new Set(varliklar.map((x) => x.id));
  const kisinin = <T extends { personel_id: number }>(l: T[]) => l.filter((x) => kisi.has(x.personel_id));
  return {
    ...v, varliklar, zimmetler: v.zimmetler.filter((z) => varlik.has(z.varlik_id)), giderler: v.giderler.filter((g) => varlik.has(g.varlik_id)),
    haklar: kisinin(v.haklar), zeyiller: kisinin(v.zeyiller), destekler: v.destekler.filter((d) => d.firma_id === null || d.firma_id === firmaId), destekKisileri: kisinin(v.destekKisileri),
    satirlar: v.satirlar.filter((s) => s.firmaId === firmaId), acikKalanlar: v.acikKalanlar.filter((a) => (a.tablo === "hak" ? kisi.has(a.personelId) : v.zimmetler.some((z) => z.id === a.id && varlik.has(z.varlik_id)))), eksikler: v.eksikler.filter((e) => kisi.has(e.personelId)),
    yansitmalar: v.yansitmalar.filter((y) => varlik.has(y.varlikId)), multinet: v.multinet.filter((m) => m.firmaId === firmaId),
    kisiler: v.kisiler.filter((k) => kisi.has(k.personelId) || v.zimmetler.some((z) => varlik.has(z.varlik_id) && z.personel_id === k.personelId)),
  };
}

const kisiler = (v: YanHakAyi) => { const m = new Map(v.kisiler.map((k) => [k.personelId, k])); return (id: number | null | undefined) => (id == null ? undefined : m.get(id)); };
const kisiHucre = (k: YanHakKisi | undefined) => ({ ad: k?.ad ?? "—", sicil: k?.sicilNo ?? "", firma: k?.firmaKod ?? "", lokasyon: k?.lokasyon ?? "" });
const donemYazi = (x: { baslangic: string; bitis: string | null }) => `${tarihGoster(x.baslangic)} – ${x.bitis ? tarihGoster(x.bitis) : "sürüyor"}`;
const hakDurumu = (v: YanHakAyi, h: YanHakHak, k: YanHakKisi | undefined, uyari: string | null | undefined): [string, RozetTon] =>
  v.acikKalanlar.some((a) => a.tablo === "hak" && a.id === h.id) ? [`Ayrıldı (${tarihGoster(k?.cikis)}), hak açık`, "tehlike"]
    : uyari ? [uyari === CIFT_NAKIT ? "İki nakit kayıt" : "Puantaj günü yok", "uyari"] : !kesisir(v, h) ? ["Başlamadı", "notr"] : h.odeme === "NAKİT" ? ["Bordroya önerilir", "uyari"] : ["Şirket öder", "yesil"];

function hakSatirlari(v: YanHakAyi, tur: YanHakHak["tur"]): YhSatir[] {
  const kisi = kisiler(v), maliyet = new Map(v.satirlar.filter((s) => s.kaynak === "hak").map((s) => [s.kaynakId, s]));
  return v.haklar.filter((h) => h.tur === tur && guncel(v, h)).map((h) => {
    const k = kisi(h.personel_id), m = maliyet.get(h.id), [durum, ton] = hakDurumu(v, h, k, m?.uyari);
    const birim = { "AYLIK": "ay", "GÜNLÜK": "gün", "YILLIK": "yıl" }[h.sekil];
    return {
      anahtar: `hak${h.id}`, id: h.id, tablo: "hak", kayit: h, ton,
      h: { ...kisiHucre(k), plan: h.plan ?? "", kapsam: h.kapsam ?? "", hesap: `${tl(h.tutar_kurus)} / ${birim}${h.ust_kurus != null ? `, üst ${tl(h.ust_kurus)}` : ""}`, gun: m?.gun ?? null, calisan: h.calisan_kurus, tutar: m?.kurus ?? 0, donem: donemYazi(h), saglayici: h.saglayici ?? "", belge: h.belge_no ?? "", durum },
    };
  });
}
/** Varlığın bu ayki zimmetlisi (sunucu hesabıyla aynı seçim: en son başlayan). */
function sahip(v: YanHakAyi, x: YanHakVarlik): number | null {
  return v.zimmetler.filter((z) => z.varlik_id === x.id && kesisir(v, z)).sort((a, b) => b.baslangic.localeCompare(a.baslangic))[0]?.personel_id ?? null;
}
function varlikSatirlari(v: YanHakAyi, tur: YanHakVarlik["tur"]): YhSatir[] {
  const kisi = kisiler(v), kod = new Map(v.kisiler.map((k) => [k.firmaId, k.firmaKod])), acik = new Map(v.acikKalanlar.filter((a) => a.tablo === "zimmet").map((a) => [a.id, a]));
  return v.varliklar.filter((x) => x.tur === tur && (guncel(v, x) || v.giderler.some((g) => g.varlik_id === x.id))).map((x) => {
    const g = (...t: string[]) => topla(v.giderler.filter((y) => y.varlik_id === x.id && t.includes(y.tur)), (y) => y.tutar_kurus);
    const k = kisi(sahip(v, x)), ana = tur === "ARAÇ" ? "KİRA" : "FATURA";
    const sabit = g(ana) + (v.giderler.some((y) => y.varlik_id === x.id && y.tur === ana && y.tutar_kurus > 0) || !kesisir(v, x) ? 0 : x.aylik_kurus ?? 0);
    const harcama = tur === "ARAÇ" ? g("YAKIT") : sabit, fark = x.limit_kurus == null ? null : harcama - x.limit_kurus;
    const cikan = v.zimmetler.map((z) => (z.varlik_id === x.id ? acik.get(z.id) : undefined)).find(Boolean);
    const [durum, ton]: [string, RozetTon] = cikan ? [`Zimmetli ayrıldı (${tarihGoster(cikan.cikis)})`, "tehlike"] : fark != null && fark > 0 ? ["Limit aşıldı", "tehlike"] : !k ? ["Zimmetsiz", "uyari"] : ["Kullanımda", "yesil"];
    return {
      anahtar: `varlik${x.id}`, id: x.id, tablo: "varlik", kayit: x, ton,
      h: { kod: x.kod, model: [x.ad, x.mulkiyet].filter(Boolean).join(" · "), ...kisiHucre(k), firma: kod.get(x.firma_id) ?? k?.firmaKod ?? "", saglayici: x.saglayici ?? "", sabit, limit: x.limit_kurus, harcama, fark, hgs: g("HGS"), ceza: g("CEZA"), toplam: sabit + (tur === "ARAÇ" ? g("YAKIT", "HGS", "CEZA", "FATURA") : g("YAKIT", "HGS", "CEZA", "KİRA")), durum },
    };
  });
}
const giderSatirlari = (v: YanHakAyi, tur?: string): YhSatir[] => {
  const varlik = new Map(v.varliklar.map((x) => [x.id, x])), kisi = kisiler(v);
  return v.giderler.filter((g) => !tur || g.tur === tur).map((g) => {
    const z = v.zimmetler.find((x) => x.varlik_id === g.varlik_id && x.baslangic <= g.tarih && (!x.bitis || x.bitis >= g.tarih));
    return { anahtar: `gider${g.id}`, id: g.id, tablo: "gider", kayit: g, h: { kod: varlik.get(g.varlik_id)?.kod ?? "", tarih: g.tarih, tur: g.tur, tutar: g.tutar_kurus, belge: g.belge_no ?? "", ad: kisi(z?.personel_id)?.ad ?? "—", aciklama: g.aciklama ?? "" } };
  });
};
const GIDER_KOLON: YhKolon[] = [["Plaka / hat", "kod"], ["Tarih", "tarih", "tarih"], ["Tür", "tur"], ["Tutar", "tutar", "kurus"], ["Belge no", "belge"], ["O günkü zimmetli", "ad"], ["Açıklama", "aciklama"]];
const kapatIslemi: YhIslem = {
  ad: "Çıkış tarihinde kapat", onay: "Ayrılan kişinin açık kalan kaydına çıkış tarihi bitiş olarak yazılacak.",
  calis: async (_v, l) => {
    const liste = l.flatMap((s) => (s.id && (s.tablo === "hak" || s.tablo === "zimmet") ? [{ tablo: s.tablo, id: s.id }] : []));
    const n = await window.api["yanhak:kapat"](liste);
    return n ? `${n} kayıt kapatıldı.` : "Seçilenler arasında ayrılmış kişinin açık kaydı yok.";
  },
};
const acikKpi = (v: YanHakAyi, konu: (k: string) => boolean): YhKpi => { const n = v.acikKalanlar.filter((a) => konu(a.konu)); return { etiket: "Ayrılanda açık kalan", deger: String(n.length), alt: "Maliyet & Mutabakat ekranından kapatılır", ton: n.length ? "tehlike" : undefined }; };
const turToplam = (v: YanHakAyi, ...t: string[]) => topla(v.satirlar.filter((s) => t.includes(s.tur)), (s) => s.kurus - s.iadeKurus);

export const YOL_YAKIT: YhEkran = {
  baslik: "Yol & Yakıt", aciklama: "Yol desteği ve şirket araçlarının yakıt harcaması, limit takibi.",
  sekmeler: [
    { ad: "Yol desteği", satirlar: (v) => hakSatirlari(v, "YOL"), bos: "Bu ay yol desteği kaydı yok.", excel: "hak", yeni: [{ tablo: "hak", ad: "Yol desteği", sabit: { tur: "YOL" } }],
      not: "Multinet ile verilen yol burada tutulmaz (Multinet ekranı). Günlük tutar puantajdaki çalışılan günle çarpılır; nakit destek bordroya yalnız önerilir.",
      kolonlar: [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Lokasyon", "lokasyon"], ["Yöntem", "plan"], ["Hesap", "hesap"], ["Gün", "gun", "sayi"], ["Bu ay", "tutar", "kurus"], ["Dönem", "donem"], ["Durum", "durum", "durum"]],
      kpi: (v) => { const l = v.satirlar.filter((s) => s.tur === "YOL"), nakit = l.filter((s) => s.bordroKalemi); return [
        { etiket: "Yol desteği alan", deger: String(new Set(l.map((s) => s.personelId)).size), alt: "Bu ay geçerli kayıt" }, { etiket: "Aylık toplam", deger: tl(topla(l, (s) => s.kurus)), alt: "Şirket öder + nakit" },
        { etiket: "Bordroya önerilecek", deger: tl(topla(nakit, (s) => s.kurus)), alt: `${nakit.length} kişi, YOL ÜCRETİ`, ton: nakit.length ? "uyari" : undefined }, acikKpi(v, (k) => k.startsWith("Yol")) ]; } },
    { ad: "Yakıt", satirlar: (v) => varlikSatirlari(v, "ARAÇ"), bos: "Araç kaydı yok. Araçlar, Araç, GSM & Lojman ekranında tutulur.", yeni: [{ tablo: "gider", ad: "Yakıt gideri", sabit: { tur: "YAKIT" } }],
      not: "Limit aşımı yalnız gösterilir; ücretten kesinti önerilmez.",
      kolonlar: [["Plaka", "kod"], ["Zimmetli personel", "ad"], ["Firma", "firma"], ["Sağlayıcı", "saglayici"], ["Aylık limit", "limit", "kurus"], ["Harcama", "harcama", "kurus"], ["Fark", "fark", "kurus"], ["Durum", "durum", "durum"]],
      kpi: (v) => { const l = varlikSatirlari(v, "ARAÇ"), asan = l.filter((s) => Number(s.h.fark) > 0); return [
        { etiket: "Araç", deger: String(l.length), alt: "Bu ay kayıtlı" }, { etiket: "Aylık yakıt", deger: tl(turToplam(v, "YAKIT")), alt: "İadeler düşülmüş" },
        { etiket: "Limit aşan", deger: `${asan.length} araç`, alt: `Toplam ${tl(topla(asan, (s) => Number(s.h.fark)))}`, ton: asan.length ? "uyari" : undefined }, acikKpi(v, (k) => k.startsWith("Araç")) ]; } },
    { ad: "Yakıt kayıtları", satirlar: (v) => giderSatirlari(v, "YAKIT"), bos: "Bu ay yakıt gideri yok.", excel: "gider", yeni: [{ tablo: "gider", ad: "Yakıt gideri", sabit: { tur: "YAKIT" } }], kolonlar: GIDER_KOLON },
  ],
};

export const SAGLIK: YhEkran = {
  baslik: "Özel Sağlık / TSS", aciklama: "Özel ve tamamlayıcı sağlık sigortası: katılımcılar, giriş ve çıkış zeyilleri, maliyet dağıtımı.",
  sekmeler: [
    { ad: "Poliçe ve katılımcılar", satirlar: (v) => hakSatirlari(v, "SAĞLIK"), bos: "Bu ay geçerli sigorta kaydı yok.", excel: "hak", yeni: [{ tablo: "hak", ad: "Sigorta kaydı", sabit: { tur: "SAĞLIK", odeme: "ŞİRKET ÖDER" } }],
      not: "Aile fertlerinin adı yazılmaz; kapsam sütununa yalnız \"Eş\", \"Aile\" gibi bilgi girin. Primin gelir vergisi matrahından indirimi hesaplanmaz (mali müşavir kararı bekleniyor).",
      kolonlar: [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Plan", "plan"], ["Kapsam", "kapsam"], ["Prim", "hesap"], ["Çalışan payı", "calisan", "kurus"], ["Şirket, bu ay", "tutar", "kurus"], ["Poliçe no", "belge"], ["Dönem", "donem"], ["Durum", "durum", "durum"]],
      kpi: (v) => { const l = v.satirlar.filter((s) => s.tur === "ÖZEL SAĞLIK" && s.kaynak === "hak"), b = v.zeyiller.filter((z) => z.durum !== "TAMAMLANDI" && z.tutar_kurus < 0); return [
        { etiket: "Sigortalı personel", deger: String(new Set(l.map((s) => s.personelId)).size), alt: "Bu ay geçerli" }, { etiket: "Aylık şirket payı", deger: tl(topla(l, (s) => s.kurus)), alt: "Yıllık primin 1/12'si" },
        { etiket: "Beklenen prim iadesi", deger: tl(-topla(b, (z) => z.tutar_kurus)), alt: `${b.length} zeyil`, ton: b.length ? "uyari" : undefined }, acikKpi(v, (k) => k.startsWith("Sağlık")) ]; } },
    { ad: "Zeyiller", bos: "Zeyil kaydı yok.", yeni: [{ tablo: "zeyil", ad: "Zeyil" }], not: "Tamamlanan zeyil, tarihindeki ayın maliyetine girer (iade mahsup edilir).",
      kolonlar: [["Personel", "ad"], ["Firma", "firma"], ["Tarih", "tarih", "tarih"], ["Tür", "tur"], ["Prim etkisi", "tutar", "kurus"], ["Açıklama", "aciklama"], ["Durum", "durum", "durum"]],
      satirlar: (v) => { const kisi = kisiler(v); return v.zeyiller.map((z) => ({ anahtar: `zeyil${z.id}`, id: z.id, tablo: "zeyil", kayit: z, ton: z.durum === "TAMAMLANDI" ? "yesil" : z.durum === "GÖNDERİLDİ" ? "bilgi" : "uyari", h: { ...kisiHucre(kisi(z.personel_id)), tarih: z.tarih, tur: z.tur, tutar: z.tutar_kurus, aciklama: z.aciklama ?? "", durum: z.durum } })); } },
    { ad: "Maliyet dağıtımı", bos: "Bu ay sağlık gideri yok.", kolonlar: [["Firma", "firma"], ["Birim", "birim"], ["Sigortalı", "kisi", "sayi"], ["Şirket payı", "pay", "kurus"], ["İade mahsubu", "iade", "kurus"], ["Net maliyet", "net", "kurus"]],
      satirlar: (v) => {
        const m = new Map<string, { firma: string; birim: string; kisi: Set<number | null>; pay: number; iade: number }>(), kod = new Map(v.kisiler.map((k) => [k.firmaId, k.firmaKod]));
        for (const s of v.satirlar) if (s.tur === "ÖZEL SAĞLIK") { const a = `${s.firmaId}|${s.birim}`, x = m.get(a) ?? { firma: kod.get(s.firmaId) ?? "", birim: s.birim, kisi: new Set(), pay: 0, iade: 0 }; if (s.kaynak === "hak") x.kisi.add(s.personelId); x.pay += s.kurus; x.iade += s.iadeKurus; m.set(a, x); }
        return [...m].map(([anahtar, x]) => ({ anahtar, h: { firma: x.firma, birim: x.birim, kisi: x.kisi.size, pay: x.pay, iade: x.iade, net: x.pay - x.iade } }));
      } },
  ],
};

const destekSekmesi = (ad: string, tur: "HEDİYE" | "GİYİM" | "ÖZEL GÜN", yeni: string): YhSekme => ({
  ad, bos: "Bu yıl kayıt yok.", yeni: [{ tablo: "destek", ad: yeni, sabit: { tur } }],
  not: "Önce desteği açın, sonra \"Kişileri ekle\" ile tarihte çalışan ve kıdem şartını dolduranları listeye alın. Ayni desteğin vergisi hesaplanmaz (mali müşavir kararı bekleniyor).",
  kolonlar: [["Destek", "ad"], ["Tarih", "tarih", "tarih"], ["Kapsam", "kapsam"], ["Kişi başı", "birim", "kurus"], ["Kişi", "kisi", "sayi"], ["Teslim edilen", "teslim", "sayi"], ["Toplam hak", "toplam", "kurus"], ...(tur === "GİYİM" ? [["Kullanılan", "kullanilan", "kurus"] as const] : []), ["Ödeme", "odeme"], ["Durum", "durum", "durum"]],
  satirlar: (v) => {
    const kod = new Map(v.kisiler.map((k) => [k.firmaId, k.firmaKod]));
    return v.destekler.filter((d) => d.tur === tur && d.tarih.startsWith(`${v.yil}-`)).map((d) => {
      const l = v.destekKisileri.filter((x) => x.destek_id === d.id), teslim = l.filter((x) => x.teslim).length;
      const [durum, ton]: [string, RozetTon] = !l.length ? ["Kişi eklenmedi", "uyari"] : teslim === l.length ? ["Dağıtıldı", "yesil"] : teslim ? ["Dağıtılıyor", "bilgi"] : ["Planlandı", "notr"];
      return { anahtar: `destek${d.id}`, id: d.id, tablo: "destek", kayit: d, ton, h: { ad: d.ad, tarih: d.tarih, kapsam: [d.firma_id === null ? "Tüm firmalar" : kod.get(d.firma_id) ?? "", d.birim, d.kidem_ay ? `en az ${d.kidem_ay} ay` : null].filter(Boolean).join(", "), birim: d.birim_kurus, kisi: l.length, teslim, toplam: topla(l, (x) => x.hak_kurus), kullanilan: topla(l, (x) => x.kullanilan_kurus ?? 0), odeme: d.odeme === "NAKİT" ? `Nakit: ${d.kalem ?? "kalem seçilmedi"}` : "Çek / ayni", durum } };
    });
  },
  islemler: [{ ad: "Kişileri ekle", calis: async (_v, l) => { let n = 0; for (const s of l) if (s.id) n += await window.api["yanhak:destekDoldur"](s.id); return n ? `${n} kişi eklendi.` : "Eklenecek yeni kişi yok."; } }],
});
const teslimYaz = async (l: YhSatir[], tarih: string | null): Promise<string> => {
  const m = new Map<number, number[]>();
  for (const s of l) if (s.id) { const d = (s.kayit as { destek_id: number }).destek_id; m.set(d, [...(m.get(d) ?? []), s.id]); }
  let n = 0;
  for (const [d, idler] of m) n += await window.api["yanhak:destekTeslim"](d, idler, tarih);
  return `${n} kişi güncellendi.`;
};
export const HEDIYE: YhEkran = {
  baslik: "Hediye & Destekler", aciklama: "Bayram ve hediye çekleri, personel giyim hakları, özel gün destekleri ve teslim takibi.",
  sekmeler: [
    { ...destekSekmesi("Bayram ve hediye", "HEDİYE", "Hediye"), kpi: (v) => { const l = v.destekler.filter((d) => d.tarih.startsWith(`${v.yil}-`)), id = new Set(l.map((d) => d.id)), k = v.destekKisileri.filter((x) => id.has(x.destek_id)), bekleyen = k.filter((x) => !x.teslim); return [
      { etiket: "Bu yılki destek", deger: String(l.length), alt: "Hediye, giyim, özel gün" }, { etiket: "Toplam hak", deger: tl(topla(k, (x) => x.hak_kurus)), alt: `${k.length} kişi kaydı` },
      { etiket: "Teslim bekleyen", deger: String(bekleyen.length), alt: tl(topla(bekleyen, (x) => x.hak_kurus)), ton: bekleyen.length ? "uyari" : undefined }, { etiket: "Bu ayın gideri", deger: tl(turToplam(v, "HEDİYE VE DESTEK")), alt: "Destek tarihine göre" } ]; } },
    destekSekmesi("Giyim", "GİYİM", "Giyim hakkı"), destekSekmesi("Özel gün", "ÖZEL GÜN", "Özel gün desteği"),
    { ad: "Kişiler ve teslim", bos: "Bu yıl destek alan kişi yok.", yeni: [{ tablo: "destek_kisi", ad: "Kişi" }], not: "Birden çok kişiyi seçip teslimi birlikte işaretleyebilirsiniz.",
      kolonlar: [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Lokasyon", "lokasyon"], ["Destek", "destek"], ["Hak", "hak", "kurus"], ["Kullanılan", "kullanilan", "kurus"], ["Teslim", "teslim", "tarih"], ["Durum", "durum", "durum"]],
      satirlar: (v) => { const kisi = kisiler(v), d = new Map(v.destekler.filter((x) => x.tarih.startsWith(`${v.yil}-`)).map((x) => [x.id, x])); return v.destekKisileri.filter((x) => d.has(x.destek_id)).map((x) => ({ anahtar: `kisi${x.id}`, id: x.id, tablo: "destek_kisi", kayit: x, ton: x.teslim ? "yesil" : "uyari", h: { ...kisiHucre(kisi(x.personel_id)), destek: d.get(x.destek_id)!.ad, hak: x.hak_kurus, kullanilan: x.kullanilan_kurus, teslim: x.teslim, durum: x.teslim ? "Teslim edildi" : "Bekliyor" } })); },
      islemler: [{ ad: "Bugün teslim edildi", calis: (v, l) => teslimYaz(l, v.bugun) }, { ad: "Teslimi geri al", calis: (_v, l) => teslimYaz(l, null) }] },
  ],
};

export const ARAC_GSM: YhEkran = {
  baslik: "Araç, GSM & Lojman", aciklama: "Şirket araçları ve hatları, zimmetleri, giderleri; lojman ve kira desteği.",
  sekmeler: [
    { ad: "Araçlar", excel: "varlik", bos: "Araç kaydı yok.", yeni: [{ tablo: "varlik", ad: "Araç", sabit: { tur: "ARAÇ" } }, { tablo: "zimmet", ad: "Zimmet" }, { tablo: "gider", ad: "Gider" }], satirlar: (v) => varlikSatirlari(v, "ARAÇ"),
      not: "O ayın kirası girilmemişse aylık sabit gider kullanılır. Cezalar yalnız gösterilir; ücretten kesinti önerilmez (yazılı rıza gerekir).",
      kolonlar: [["Plaka", "kod"], ["Araç", "model"], ["Zimmetli personel", "ad"], ["Firma", "firma"], ["Kira", "sabit", "kurus"], ["Yakıt", "harcama", "kurus"], ["HGS", "hgs", "kurus"], ["Ceza", "ceza", "kurus"], ["Toplam", "toplam", "kurus"], ["Durum", "durum", "durum"]],
      kpi: (v) => { const a = varlikSatirlari(v, "ARAÇ"), c = v.yansitmalar.filter((y) => y.konu.startsWith("Trafik")); return [
        { etiket: "Araç / hat", deger: `${a.length} / ${varlikSatirlari(v, "GSM").length}`, alt: "Bu ay kayıtlı" }, { etiket: "Araç gideri", deger: tl(turToplam(v, "ARAÇ", "YAKIT")), alt: "Kira, yakıt, HGS, ceza" },
        { etiket: "GSM ve lojman", deger: tl(turToplam(v, "GSM", "LOJMAN")), alt: "Bu ay" }, { etiket: "Trafik cezası", deger: tl(topla(c, (y) => y.kurus)), alt: `${c.length} ceza`, ton: c.length ? "uyari" : undefined } ]; } },
    { ad: "GSM hatları", excel: "varlik", bos: "Hat kaydı yok.", yeni: [{ tablo: "varlik", ad: "Hat", sabit: { tur: "GSM" } }, { tablo: "gider", ad: "Fatura", sabit: { tur: "FATURA" } }], satirlar: (v) => varlikSatirlari(v, "GSM"),
      kolonlar: [["Hat no", "kod"], ["Tarife", "model"], ["Personel", "ad"], ["Firma", "firma"], ["Operatör", "saglayici"], ["Aylık limit", "limit", "kurus"], ["Fatura", "harcama", "kurus"], ["Fark", "fark", "kurus"], ["Durum", "durum", "durum"]] },
    { ad: "Lojman ve kira", excel: "hak", bos: "Bu ay geçerli lojman ya da kira kaydı yok.", yeni: [{ tablo: "hak", ad: "Lojman / kira desteği", sabit: { tur: "LOJMAN" } }], satirlar: (v) => hakSatirlari(v, "LOJMAN"),
      not: "Kişiye nakit verilen kira desteği KİRA YARDIMI kalemiyle bordroya önerilir.",
      kolonlar: [["Personel", "ad"], ["Lokasyon", "lokasyon"], ["Firma", "firma"], ["Biçim", "plan"], ["Sözleşme", "donem"], ["Tutar", "hesap"], ["Bu ay", "tutar", "kurus"], ["Durum", "durum", "durum"]] },
    { ad: "Zimmetler", bos: "Zimmet kaydı yok.", yeni: [{ tablo: "zimmet", ad: "Zimmet" }], islemler: [kapatIslemi],
      kolonlar: [["Plaka / hat", "kod"], ["Tür", "tur"], ["Personel", "ad"], ["Firma", "firma"], ["Başlangıç", "baslangic", "tarih"], ["Bitiş", "bitis", "tarih"], ["Durum", "durum", "durum"]],
      satirlar: (v) => { const kisi = kisiler(v), x = new Map(v.varliklar.map((y) => [y.id, y])), acik = new Set(v.acikKalanlar.filter((a) => a.tablo === "zimmet").map((a) => a.id)); return v.zimmetler.map((z) => ({ anahtar: `zimmet${z.id}`, id: z.id, tablo: "zimmet", kayit: z, ton: acik.has(z.id) ? "tehlike" : z.bitis ? "notr" : "yesil", h: { ...kisiHucre(kisi(z.personel_id)), kod: x.get(z.varlik_id)?.kod ?? "", tur: x.get(z.varlik_id)?.tur ?? "", baslangic: z.baslangic, bitis: z.bitis, durum: acik.has(z.id) ? `Ayrıldı (${tarihGoster(kisi(z.personel_id)?.cikis)}), iade alın` : z.bitis ? "Bitti" : "Sürüyor" } })); } },
    { ad: "Giderler", excel: "gider", bos: "Bu ay gider kaydı yok.", yeni: [{ tablo: "gider", ad: "Gider" }], kolonlar: GIDER_KOLON, satirlar: (v) => giderSatirlari(v) },
  ],
};

const sonucMetni = (n: number, ne: string, atlanan: string[]) => `${n} ${ne}.${atlanan.length ? ` Atlanan: ${atlanan.join("; ")}` : ""}`;
export const OZET: YhEkran = {
  baslik: "Yan Hak Maliyet & Mutabakat", aciklama: "Yan hakların birim bazında maliyeti, ayrılan personelde açık kalanlar ve bordroya önerilecek tutarlar.",
  sekmeler: [
    { ad: "Maliyet", bos: "Bu ay yan hak gideri yok.", not: "Bordrodan nakit ödenenler ve Multinet, Konsolide Maliyet'e buradan aktarılmaz (bordro ve Multinet kendi yolundan gider).",
      kolonlar: [["Yan hak", "tur"], ...YANHAK_BIRIMLERI.map((b) => [b, b, "kurus"] as const), ["İade", "iade", "kurus"], ["Net toplam", "net", "kurus"], ["Bordrodan", "bordro", "kurus"]],
      satirlar: (v) => {
        const satir = (tur: string, l: Array<{ birim: string; kurus: number; iade: number; bordro: boolean }>): YhSatir => ({ anahtar: tur, h: { tur, ...Object.fromEntries(YANHAK_BIRIMLERI.map((b) => [b, topla(l.filter((x) => x.birim === b), (x) => x.kurus)])), iade: topla(l, (x) => x.iade), net: topla(l, (x) => x.kurus - x.iade), bordro: topla(l.filter((x) => x.bordro), (x) => x.kurus) } });
        const l = YANHAK_MALIYET_TURLERI.map((t) => satir(t, v.satirlar.filter((s) => s.tur === t).map((s) => ({ birim: s.birim, kurus: s.kurus, iade: s.iadeKurus, bordro: !!s.bordroKalemi }))));
        return [satir("MULTİNET (onaylı)", v.multinet.map((m) => ({ birim: m.birim, kurus: m.kurus, iade: 0, bordro: false }))), ...l].filter((s) => s.h.net || s.h.iade);
      },
      kpi: (v) => { const mt = topla(v.multinet, (m) => m.kurus), diger = topla(v.satirlar, (s) => s.kurus - s.iadeKurus), acik = v.acikKalanlar, o = bordroOnerisi(v.satirlar); return [
        { etiket: "Toplam yan hak", deger: tl(mt + diger), alt: "Multinet dahil" }, { etiket: "Multinet", deger: tl(mt), alt: "Onaylı yüklemeler" }, { etiket: "Diğer yan haklar", deger: tl(diger), alt: "Bu ekranın kayıtları" },
        { etiket: "Ayrılanda açık kalan", deger: String(acik.length), alt: `Aylık ${tl(topla(acik, (a) => a.aylikKurus))}`, ton: acik.length ? "tehlike" : undefined },
        { etiket: "Bordro önerisi", deger: tl(topla(o, (x) => x.netKurus)), alt: `${v.oneri.bekleyen} bekliyor, ${v.oneri.onayli} onaylı (bütün firmalar)`, ton: v.oneri.bekleyen ? "uyari" : undefined } ]; },
      islemler: [{ ad: "Konsolide Maliyet'e aktar", genel: true, ilk: true, izin: "yanhak.aktar", onay: "Bu ayın yan hak giderleri, yetkili olduğunuz bütün firmalar için Konsolide Maliyet'e yazılacak. Elle girilmiş kayıtların üstüne yazılmaz; artık gideri olmayan eski aktarım sıfırlanır.", ozet: (t) => `Bütün firmalar: net ${tl(topla(t.satirlar.filter((s) => !s.bordroKalemi), (s) => s.kurus - s.iadeKurus))}.`, calis: async (v) => { const r = await window.api["yanhak:maliyeteAktar"](v.yil, v.ay); return sonucMetni(r.yazilan, "maliyet kaydı yazıldı", r.atlanan); } }] },
    { ad: "Ayrılanda açık kalan", bos: "Ayrılan personelde açık kalan yan hak yok.", islemler: [kapatIslemi], kolonlar: [["Personel", "ad"], ["Firma", "firma"], ["Çıkış", "cikis", "tarih"], ["Açık kalan", "konu"], ["Aylık", "aylik", "kurus"]],
      satirlar: (v) => { const kisi = kisiler(v); return v.acikKalanlar.map((a) => ({ anahtar: `${a.tablo}${a.id}`, id: a.id, tablo: a.tablo, h: { ...kisiHucre(kisi(a.personelId)), cikis: a.cikis, konu: a.konu, aylik: a.aylikKurus } })); } },
    { ad: "Bordro önerisi", bos: "Bu ay nakit ödenecek yan hak yok.", not: "Tutar net olarak önerilir; bordroya Aylık Bordro ekranında onaylanınca yazılır.", kolonlar: [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Bordro kalemi", "kalem"], ["Net tutar", "tutar", "kurus"]],
      satirlar: (v) => { const kisi = kisiler(v); return bordroOnerisi(v.satirlar).map((o) => ({ anahtar: `${o.personelId}|${o.kalem}`, h: { ...kisiHucre(kisi(o.personelId)), kalem: o.kalem, tutar: o.netKurus } })); },
      islemler: [{ ad: "Bordroya öner", genel: true, ilk: true, izin: "yanhak.aktar", onay: "Nakit yan haklar, yetkili olduğunuz bütün firmalar için bordroya önerilecek. Kilitli aylar atlanır; bordroya ancak onaydan sonra yazılır. Artık hakkı olmayanın bekleyen önerisi kalkar.", ozet: (t) => { const o = bordroOnerisi(t.satirlar); return `Bütün firmalar: ${o.length} kişi kalemi, net ${tl(topla(o, (x) => x.netKurus))}.`; }, calis: async (v) => { const r = await window.api["yanhak:bordroyaOner"](v.yil, v.ay); return sonucMetni(r.onerilen, "öneri gönderildi", r.atlanan); } }] },
    { ad: "Yansıtılabilecekler", bos: "Bu ay ceza ya da limit aşımı yok.", not: "Yalnız bilgi: ücretten kesinti için kişinin yazılı rızası gerekir, program kesinti önermez.", kolonlar: [["Personel", "ad"], ["Firma", "firma"], ["Plaka / hat", "kod"], ["Konu", "konu"], ["Tutar", "tutar", "kurus"]],
      satirlar: (v) => { const kisi = kisiler(v), x = new Map(v.varliklar.map((y) => [y.id, y.kod])); return v.yansitmalar.map((y, i) => ({ anahtar: String(i), h: { ...kisiHucre(kisi(y.personelId)), kod: x.get(y.varlikId) ?? "", konu: y.konu, tutar: y.kurus } })); } },
  ],
};

export const KURALLAR: YhEkran = {
  baslik: "Hak Kuralları", aciklama: "Hangi birim, görev ve kıdem hangi yan hakkı alır; hakkı dolduğu hâlde kaydı olmayanlar.",
  sekmeler: [
    { ad: "Kurallar", bos: "Kural tanımlı değil. Kural eklenince eksik haklar kendiliğinden listelenir.", yeni: [{ tablo: "kural", ad: "Kural" }], not: "Kurallar yalnız uyarı üretir; kimseye kendiliğinden hak yazılmaz. Multinet tarifesi Multinet ekranındadır.",
      kolonlar: [["Hak", "tur"], ["Birim", "birim"], ["Görev", "gorev"], ["Kıdem (ay)", "kidem", "sayi"], ["Tutar", "tutar", "kurus"], ["Dönem", "donem"], ["Eksik kişi", "eksik", "sayi"], ["Açıklama", "aciklama"]],
      satirlar: (v) => v.kurallar.map((r) => ({ anahtar: `kural${r.id}`, id: r.id, tablo: "kural", kayit: r, h: { tur: r.tur, birim: r.birim ?? "Tümü", gorev: r.gorev ?? "Tümü", kidem: r.kidem_ay, tutar: r.tutar_kurus, donem: donemYazi(r), eksik: v.eksikler.filter((e) => e.kuralId === r.id).length, aciklama: r.aciklama ?? "" } })) },
    { ad: "Eksik haklar", bos: "Kurala göre eksik hak yok.", kolonlar: [["Personel", "ad"], ["Sicil", "sicil"], ["Firma", "firma"], ["Lokasyon", "lokasyon"], ["Hak", "tur"], ["Hak kazandığı gün", "dolum", "tarih"], ["Kuraldaki tutar", "tutar", "kurus"]],
      satirlar: (v) => { const kisi = kisiler(v); return v.eksikler.map((e) => ({ anahtar: `${e.personelId}|${e.tur}`, h: { ...kisiHucre(kisi(e.personelId)), tur: e.tur, dolum: e.dolum, tutar: e.tutarKurus } })); } },
  ],
};

/** Formdaki "bağlı" alanların ve kişinin seçenekleri. */
export function bagliSecenekler(v: YanHakAyi, alan: string): Array<{ deger: string; etiket: string }> {
  if (alan === "varlik_id") return v.varliklar.map((x) => ({ deger: String(x.id), etiket: `${x.kod}${x.ad ? ` · ${x.ad}` : ""}` }));
  if (alan === "destek_id") return v.destekler.map((x) => ({ deger: String(x.id), etiket: `${x.ad} (${tarihGoster(x.tarih)})` }));
  return [];
}

/** Kayıt → form metinleri. Yeni kayıtta alan tanımının varsayılanı gelir. */
export function kayittanForma(tablo: YanHakTablosu, kayit: object): Record<string, string> {
  const k = kayit as Record<string, unknown>;
  return Object.fromEntries(YANHAK_ALANLARI[tablo].map((a) => { const d = k[a.alan] ?? ("id" in k ? null : a.varsayilan) ?? null; return [a.alan, d === null ? "" : a.tip === "tutar" ? kurustanMetin(Number(d)) : String(d)]; }));
}
/** Form metinleri → kayıt. Boş alan null; bu türde sorulmayan alan gönderilmez. */
export function formdanKayda(tablo: YanHakTablosu, d: Record<string, string>): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  for (const a of YANHAK_ALANLARI[tablo]) {
    const m = (d[a.alan] ?? "").trim();
    if (!yanHakAlaniGecerli(a, d.tur)) continue;
    if (a.zorunlu && !m) throw new Error(`${a.ad} gerekli`);
    s[a.alan] = !m ? null : a.tip === "tutar" ? metindenKurus(m) : ["sayi", "firma", "personel", "bagli"].includes(a.tip) ? Number(m) : m;
  }
  return s;
}

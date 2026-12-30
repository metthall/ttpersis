/** Yan Haklar ekranları: klasik sayfayla aynı tanım (`sayfalar/yanhaklar/yanHakGorunum.ts`), gerçek veri. Excel'den alma klasik görünümdedir. */
import { yanHakAlaniGecerli, YANHAK_ALANLARI, type YanHakAyi, type YanHakTablosu } from "@bordro/db/yan-hak-kayit";
import { ARAC_GSM, bagliSecenekler, firmayaSuz, formdanKayda, HEDIYE, kayittanForma, KURALLAR, OZET, SAGLIK, YOL_YAKIT, type YhEkran, type YhKpi, type YhSatir, type YhSekme } from "@/sayfalar/yanhaklar/yanHakGorunum";
import { islemIzni } from "@/lib/alan-izin";
import type { RozetTon } from "@/sayfalar/yanhaklar/YanHaklarOrtak";
import { sekme, type Alan, type Baglam, type Ekran, type Islem, type Renk } from "../tipler";
import { formKaydet, silIslemi } from "./ortak";

const RENK: Record<RozetTon, Renk | undefined> = { yesil: "iyi", uyari: "uyari", tehlike: "hata", bilgi: "vurgu", notr: "soluk" };
const KPI_RENK: Record<NonNullable<YhKpi["ton"]>, Renk> = { yesil: "iyi", uyari: "uyari", tehlike: "hata" };

function alanlar(b: Baglam, v: YanHakAyi, tablo: YanHakTablosu, sabit: Record<string, string>, id: number | null, tur: string | undefined): Alan[] {
  return YANHAK_ALANLARI[tablo].filter((a) => !(a.alan in sabit) && (!tur || yanHakAlaniGecerli(a, tur))).map((a): Alan => ({
    ad: a.alan, etiket: a.ad, zorunlu: a.zorunlu, ipucu: a.turler && !tur ? `Yalnız ${a.turler.join(", ")}` : a.ipucu, bosOlur: !a.zorunlu, salt: a.tip === "bagli" && id !== null,
    t: a.tip === "tutar" ? "kurus" : a.tip === "tarih" ? "tarih" : a.tip === "sayi" ? "sayi" : a.tip === "uzun" ? "uzun" : a.tip === "metin" ? "metin" : "secim",
    secenekler: a.tip === "secim" ? a.secenekler : a.tip === "firma" ? b.firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod}  ${f.unvan}` })) : a.tip === "bagli" ? bagliSecenekler(v, a.alan)
      : a.tip === "personel" ? v.kisiler.map((k) => ({ deger: String(k.personelId), etiket: `${k.ad} (${k.firmaKod})${k.cikis ? " - ayrıldı" : ""}` })) : undefined,
  }));
}
const formAc = (b: Baglam, v: YanHakAyi, tablo: YanHakTablosu, ad: string, id: number | null, ilk: object, sabit: Record<string, string> = {}) => {
  const baslangic = { ...kayittanForma(tablo, ilk), ...sabit };
  return formKaydet(b, `${ad}: ${id ? "düzenle" : "yeni"}`, alanlar(b, v, tablo, sabit, id, baslangic.tur || undefined), baslangic, (d) => window.api["yanhak:kaydet"](tablo, id, formdanKayda(tablo, { ...d, ...sabit })));
};

const cevir = (s: YhSekme) => sekme<YhSatir>({
  ad: s.ad, bos: s.bos, anahtar: (r) => r.anahtar,
  kolonlar: s.kolonlar.map(([b, alan, tur]) => ({ b, d: (r) => r.h[alan], g: 44, t: tur && tur !== "durum" ? tur : "metin", renk: tur === "durum" ? (r) => (r.ton ? RENK[r.ton] : undefined) : undefined })),
  yukle: async (b) => { const v = firmayaSuz(await window.api["yanhak:ay"](b.yil, b.ay), b.firmaId); return { satirlar: s.satirlar(v), ozet: s.kpi?.(v).map((k) => [k.etiket, `${k.deger} (${k.alt})`, k.ton ? KPI_RENK[k.ton] : undefined]), uyarilar: [...(s.not ? [s.not] : []), ...v.uyarilar], ek: v }; },
  islemler: (r, secili, b, ek) => {
    const v = ek as YanHakAyi | undefined;
    if (!v) return [];
    const kayit = r?.tablo && r.id && r.kayit ? { tablo: r.tablo, id: r.id, kayit: r.kayit } : null;
    return [
      ...(s.yeni ?? []).map((y, i): Islem => ({ ad: `Yeni: ${y.ad}`, fn: i ? undefined : "yeni", yazma: true, calis: () => formAc(b, v, y.tablo, y.ad, null, b.firmaId ? { firma_id: b.firmaId } : {}, y.sabit) })),
      ...(kayit ? [{ ad: "Düzenle", fn: "duzenle" as const, yazma: true, calis: () => formAc(b, v, kayit.tablo, s.ad, kayit.id, kayit.kayit) }, silIslemi(b, "Sil", "Kayıt silinsin mi? Hak sona erdiyse bitiş tarihi verin.", () => window.api["yanhak:sil"](kayit.tablo, kayit.id))] : []),
      ...(s.islemler ?? []).filter((i) => (!i.izin || islemIzni(i.izin)) && (i.genel || secili.length)).map((i): Islem => ({ ad: i.ad, yazma: true, calis: async () => {
        if (i.onay && !(await b.arac.onay(`${i.ad}?`, { aciklama: i.onay }))) return false;
        b.arac.ileti(await i.calis(v, secili), "iyi");
        return true;
      } })),
    ];
  },
});
const ekran = (e: YhEkran): Ekran => ({ baslik: e.baslik, firma: "hepsi", donem: "ay", sekmeler: e.sekmeler.map(cevir) });

export const yhYolYakit = ekran(YOL_YAKIT);
export const yhSaglik = ekran(SAGLIK);
export const yhHediye = ekran(HEDIYE);
export const yhAracGsm = ekran(ARAC_GSM);
export const yhOzet = ekran(OZET);
export const yhKurallar = ekran(KURALLAR);

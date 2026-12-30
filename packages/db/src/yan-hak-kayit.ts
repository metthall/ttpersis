/**
 * Yan Haklar (Multinet dışı): yol, yakıt, sağlık sigortası, hediye ve destekler, araç, GSM, lojman. Saf katman: alan tanımları ve ay hesabı.
 * Alan tanımı TEK kaynaktır: ekrandaki form, Excel şablonu, Excel okuma ve sunucu doğrulaması aynı listeyi kullanır (alan adı = tablo sütunu).
 * Bordro hesabı DEĞİLDİR: brütleştirme, istisna ve vergi yapmaz. Nakit verilen haklar bordroya NET tutarla yalnız önerilir.
 * AÇIK: aylık tutar ay ortası giriş/çıkışta bölünmez; ayni desteklerin vergisi, sağlık priminin GV matrah indirimi ve ceza/GSM aşımının ücretten
 * kesilmesi (yazılı rıza) mali müşavir/hukuk kararı bekler, program yalnız tutarı gösterir.
 */
import type { LokasyonBirim } from "./tipler.js";

export type YanHakTablosu = "varlik" | "zimmet" | "gider" | "hak" | "zeyil" | "destek" | "destek_kisi" | "kural";
export type YanHakAlanTipi = "firma" | "personel" | "metin" | "uzun" | "tarih" | "tutar" | "sayi" | "secim" | "bagli";
export interface YanHakAlani {
  alan: string; ad: string; tip: YanHakAlanTipi; zorunlu?: boolean; secenekler?: readonly string[]; varsayilan?: string; ipucu?: string; eksiOlur?: boolean;
  /** Yalnız bu türlerde sorulur (kaydın `tur` alanı). */
  turler?: readonly string[];
}
export const YANHAK_BIRIMLERI: readonly LokasyonBirim[] = ["MAĞAZA", "MERKEZ", "DEPO", "BÖLGE", "DİĞER"];
/** Bordroda net ödeme olarak bulunan ve bu ekrandan önerilebilen kalemler. */
export const DESTEK_KALEMLERI = ["EK ÖDEME", "DİĞER ÖDEMELER", "İKRAMİYE"] as const;
const baslangic: YanHakAlani = { alan: "baslangic", ad: "Başlangıç", tip: "tarih", zorunlu: true };
const bitis: YanHakAlani = { alan: "bitis", ad: "Bitiş", tip: "tarih", ipucu: "Boş: sürüyor" };
const aciklama: YanHakAlani = { alan: "aciklama", ad: "Açıklama", tip: "uzun" };

export const YANHAK_ALANLARI: Record<YanHakTablosu, readonly YanHakAlani[]> = {
  varlik: [
    { alan: "firma_id", ad: "Firma", tip: "firma", zorunlu: true, ipucu: "Gideri ödeyen firma" },
    { alan: "tur", ad: "Tür", tip: "secim", zorunlu: true, secenekler: ["ARAÇ", "GSM"] },
    { alan: "kod", ad: "Plaka / hat no", tip: "metin", zorunlu: true },
    { alan: "ad", ad: "Model / tarife", tip: "metin" },
    { alan: "mulkiyet", ad: "Mülkiyet", tip: "secim", secenekler: ["KİRALIK", "ŞİRKET"], turler: ["ARAÇ"] },
    { alan: "saglayici", ad: "Kiralama / yakıt / operatör", tip: "metin" },
    { alan: "aylik_kurus", ad: "Aylık sabit gider", tip: "tutar", ipucu: "O ay kira ya da fatura girilmemişse bu tutar kullanılır" },
    { alan: "limit_kurus", ad: "Aylık limit", tip: "tutar", ipucu: "Araçta yakıt, hatta fatura limiti" },
    baslangic, bitis, aciklama,
  ],
  zimmet: [{ alan: "varlik_id", ad: "Varlık", tip: "bagli", zorunlu: true }, { alan: "personel_id", ad: "Personel", tip: "personel", zorunlu: true }, baslangic, bitis],
  gider: [
    { alan: "varlik_id", ad: "Varlık", tip: "bagli", zorunlu: true },
    { alan: "tarih", ad: "Tarih", tip: "tarih", zorunlu: true },
    { alan: "tur", ad: "Gider türü", tip: "secim", zorunlu: true, secenekler: ["YAKIT", "HGS", "CEZA", "KİRA", "FATURA"] },
    { alan: "tutar_kurus", ad: "Tutar", tip: "tutar", zorunlu: true, eksiOlur: true, ipucu: "İade eksi yazılır" },
    { alan: "belge_no", ad: "Belge no", tip: "metin" }, aciklama,
  ],
  hak: [
    { alan: "personel_id", ad: "Personel", tip: "personel", zorunlu: true },
    { alan: "tur", ad: "Tür", tip: "secim", zorunlu: true, secenekler: ["YOL", "SAĞLIK", "LOJMAN"] },
    { alan: "plan", ad: "Plan / yöntem", tip: "metin", ipucu: "Ör. Abonman, TSS Standart, Kira desteği" },
    { alan: "sekil", ad: "Tutar biçimi", tip: "secim", zorunlu: true, secenekler: ["AYLIK", "GÜNLÜK", "YILLIK"], varsayilan: "AYLIK", ipucu: "Günlük tutar puantajdaki çalışılan günle çarpılır" },
    { alan: "tutar_kurus", ad: "Tutar", tip: "tutar", zorunlu: true },
    { alan: "ust_kurus", ad: "Aylık üst sınır", tip: "tutar", turler: ["YOL"] },
    { alan: "calisan_kurus", ad: "Çalışan payı", tip: "tutar", turler: ["SAĞLIK"], ipucu: "Tutarla aynı biçimde (yıllıksa yıllık)" },
    { alan: "odeme", ad: "Ödeme", tip: "secim", zorunlu: true, secenekler: ["ŞİRKET ÖDER", "NAKİT"], varsayilan: "ŞİRKET ÖDER", ipucu: "Nakit: kişiye bordrodan net ödenir" },
    baslangic, bitis,
    { alan: "kapsam", ad: "Kapsam", tip: "metin", turler: ["SAĞLIK"], ipucu: "Ör. Kendisi, Eş, Aile" },
    { alan: "saglayici", ad: "Sağlayıcı", tip: "metin" },
    { alan: "belge_no", ad: "Poliçe / sözleşme no", tip: "metin" }, aciklama,
  ],
  zeyil: [
    { alan: "personel_id", ad: "Personel", tip: "personel", zorunlu: true },
    { alan: "tarih", ad: "Tarih", tip: "tarih", zorunlu: true },
    { alan: "tur", ad: "Zeyil türü", tip: "secim", zorunlu: true, secenekler: ["GİRİŞ", "ÇIKIŞ", "DEĞİŞİKLİK"] },
    { alan: "tutar_kurus", ad: "Prim etkisi", tip: "tutar", zorunlu: true, eksiOlur: true, ipucu: "İade eksi yazılır" },
    { alan: "durum", ad: "Durum", tip: "secim", zorunlu: true, secenekler: ["BEKLİYOR", "GÖNDERİLDİ", "TAMAMLANDI"], varsayilan: "BEKLİYOR", ipucu: "Yalnız tamamlanan zeyil maliyete girer" }, aciklama,
  ],
  destek: [
    { alan: "firma_id", ad: "Firma", tip: "firma", ipucu: "Boş: bütün firmalar" },
    { alan: "tur", ad: "Tür", tip: "secim", zorunlu: true, secenekler: ["HEDİYE", "GİYİM", "ÖZEL GÜN"] },
    { alan: "ad", ad: "Ad", tip: "metin", zorunlu: true, ipucu: "Ör. Yılbaşı hediye çeki" },
    { alan: "tarih", ad: "Tarih", tip: "tarih", zorunlu: true, ipucu: "Gider bu tarihin ayına yazılır" },
    { alan: "birim_kurus", ad: "Kişi başı tutar", tip: "tutar", zorunlu: true },
    { alan: "kidem_ay", ad: "En az kıdem (ay)", tip: "sayi", varsayilan: "0" },
    { alan: "birim", ad: "Birim", tip: "secim", secenekler: YANHAK_BIRIMLERI, ipucu: "Boş: bütün birimler" },
    { alan: "odeme", ad: "Ödeme", tip: "secim", zorunlu: true, secenekler: ["ÇEK / AYNİ", "NAKİT"], varsayilan: "ÇEK / AYNİ", ipucu: "Nakit: kişiye bordrodan net ödenir" },
    { alan: "kalem", ad: "Bordro kalemi", tip: "secim", secenekler: DESTEK_KALEMLERI, ipucu: "Yalnız nakit ödemede; hangi kalem olacağına mali müşavirle karar verin" }, aciklama,
  ],
  destek_kisi: [
    { alan: "destek_id", ad: "Destek", tip: "bagli", zorunlu: true }, { alan: "personel_id", ad: "Personel", tip: "personel", zorunlu: true },
    { alan: "hak_kurus", ad: "Hak", tip: "tutar", zorunlu: true }, { alan: "kullanilan_kurus", ad: "Kullanılan", tip: "tutar", ipucu: "Yalnız giyim hakkında: gider, kullanılan tutardır" },
    { alan: "teslim", ad: "Teslim tarihi", tip: "tarih" },
  ],
  kural: [
    { alan: "tur", ad: "Hak", tip: "secim", zorunlu: true, secenekler: ["YOL", "SAĞLIK", "LOJMAN", "ARAÇ", "GSM"] },
    { alan: "birim", ad: "Birim", tip: "secim", secenekler: YANHAK_BIRIMLERI, ipucu: "Boş: bütün birimler" },
    { alan: "gorev", ad: "Görev", tip: "metin", ipucu: "Boş: bütün görevler. Karttaki görev adıyla aynı yazılmalı" },
    { alan: "kidem_ay", ad: "Kıdem (ay)", tip: "sayi", varsayilan: "0", ipucu: "Bu kadar ayı dolduran hak kazanır" },
    { alan: "tutar_kurus", ad: "Tutar", tip: "tutar", ipucu: "Bilgi amaçlı; hak kaydına kendiliğinden yazılmaz" },
    baslangic, bitis, aciklama,
  ],
};
/** Alan bu türdeki kayıtta sorulur mu? */
export const yanHakAlaniGecerli = (a: YanHakAlani, tur: unknown): boolean => !a.turler || a.turler.includes(String(tur ?? ""));

export interface YanHakKisi { personelId: number; ad: string; sicilNo: string | null; firmaId: number; firmaKod: string; birim: LokasyonBirim | null; lokasyon: string | null; gorev: string | null; giris: string; kidemBaslangic: string; cikis: string | null }
export interface YanHakVarlik { id: number; firma_id: number; tur: "ARAÇ" | "GSM"; kod: string; ad: string | null; mulkiyet: string | null; saglayici: string | null; aylik_kurus: number | null; limit_kurus: number | null; baslangic: string; bitis: string | null; aciklama: string | null }
export interface YanHakZimmet { id: number; varlik_id: number; personel_id: number; baslangic: string; bitis: string | null }
export interface YanHakGider { id: number; varlik_id: number; tarih: string; tur: "YAKIT" | "HGS" | "CEZA" | "KİRA" | "FATURA"; tutar_kurus: number; belge_no: string | null; aciklama: string | null }
export interface YanHakHak { id: number; personel_id: number; tur: "YOL" | "SAĞLIK" | "LOJMAN"; plan: string | null; sekil: "AYLIK" | "GÜNLÜK" | "YILLIK"; tutar_kurus: number; ust_kurus: number | null; calisan_kurus: number | null; odeme: "ŞİRKET ÖDER" | "NAKİT"; baslangic: string; bitis: string | null; kapsam: string | null; saglayici: string | null; belge_no: string | null; aciklama: string | null }
export interface YanHakZeyil { id: number; personel_id: number; tarih: string; tur: "GİRİŞ" | "ÇIKIŞ" | "DEĞİŞİKLİK"; tutar_kurus: number; durum: "BEKLİYOR" | "GÖNDERİLDİ" | "TAMAMLANDI"; aciklama: string | null }
export interface YanHakDestek { id: number; firma_id: number | null; tur: "HEDİYE" | "GİYİM" | "ÖZEL GÜN"; ad: string; tarih: string; birim_kurus: number; kidem_ay: number; birim: LokasyonBirim | null; odeme: "ÇEK / AYNİ" | "NAKİT"; kalem: string | null; aciklama: string | null }
export interface YanHakDestekKisi { id: number; destek_id: number; personel_id: number; hak_kurus: number; kullanilan_kurus: number | null; teslim: string | null }
export interface YanHakKural { id: number; tur: "YOL" | "SAĞLIK" | "LOJMAN" | "ARAÇ" | "GSM"; birim: LokasyonBirim | null; gorev: string | null; kidem_ay: number; tutar_kurus: number | null; baslangic: string; bitis: string | null; aciklama: string | null }

export interface YanHakGirdisi {
  yil: number; ay: number; bugun: string;
  kisiler: YanHakKisi[]; varliklar: YanHakVarlik[]; zimmetler: YanHakZimmet[];
  /** Yalnız seçilen ayın giderleri */
  giderler: YanHakGider[];
  haklar: YanHakHak[]; zeyiller: YanHakZeyil[]; destekler: YanHakDestek[]; destekKisileri: YanHakDestekKisi[]; kurallar: YanHakKural[];
  /** Günlük tutarlı haklar için puantajdaki çalışılan gün; null: bu firmanın puantajı yok ya da okunamadı. */
  gunler: Record<number, Record<number, number> | null>;
}
export type YanHakMaliyetTuru = "YOL" | "YAKIT" | "ÖZEL SAĞLIK" | "ARAÇ" | "GSM" | "LOJMAN" | "HEDİYE VE DESTEK";
export const YANHAK_MALIYET_TURLERI: readonly YanHakMaliyetTuru[] = ["YOL", "YAKIT", "ÖZEL SAĞLIK", "ARAÇ", "GSM", "LOJMAN", "HEDİYE VE DESTEK"];
export interface YanHakMaliyetSatiri {
  tur: YanHakMaliyetTuru; kaynak: "hak" | "varlik" | "zeyil" | "destek"; kaynakId: number; firmaId: number; birim: LokasyonBirim; personelId: number | null; konu: string;
  gun: number | null; kurus: number; iadeKurus: number;
  /** Dolu: kişiye bordrodan net ödenir; bordro maliyetinde zaten vardır, Konsolide Maliyet'e ayrıca aktarılmaz. */
  bordroKalemi: string | null; uyari: string | null;
}
export interface YanHakAcik { tablo: "zimmet" | "hak"; id: number; personelId: number; cikis: string; konu: string; aylikKurus: number }
export interface YanHakEksik { personelId: number; tur: YanHakKural["tur"]; kuralId: number; tutarKurus: number | null; dolum: string }
/** Personele yansıtılabilecek tutar: yalnız gösterilir, bordroya yazılmaz (yazılı rıza gerekir; AÇIK). */
export interface YanHakYansitma { varlikId: number; personelId: number | null; konu: string; kurus: number }
export interface YanHakSonucu { satirlar: YanHakMaliyetSatiri[]; acikKalanlar: YanHakAcik[]; eksikler: YanHakEksik[]; yansitmalar: YanHakYansitma[] }

const iki = (n: number) => String(n).padStart(2, "0");
export const aySiniri = (yil: number, ay: number): [bas: string, son: string] => [`${yil}-${iki(ay)}-01`, `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}`];
const kesisir = (x: { baslangic: string; bitis: string | null }, bas: string, son: string) => x.baslangic <= son && (!x.bitis || x.bitis >= bas);
/** Tarihe ay ekler; ayın günü yoksa ayın son günü. */
export function ayEkle(tarih: string, n: number): string {
  const [y, a, g] = tarih.split("-").map(Number) as [number, number, number];
  const t = y * 12 + a - 1 + n, yy = Math.floor(t / 12), aa = (t % 12) + 1;
  return `${yy}-${iki(aa)}-${iki(Math.min(g, new Date(Date.UTC(yy, aa, 0)).getUTCDate()))}`;
}
/** Yıllık tutarın ay payı: yarım kuruş yukarı (tam sayı bölmesi). */
const onIkide = (k: number) => Math.floor((k + 6) / 12);
const HAK_MALIYETI: Record<YanHakHak["tur"], YanHakMaliyetTuru> = { "YOL": "YOL", "SAĞLIK": "ÖZEL SAĞLIK", "LOJMAN": "LOJMAN" };
const HAK_KALEMI: Record<YanHakHak["tur"], string | null> = { "YOL": "YOL ÜCRETİ", "SAĞLIK": null, "LOJMAN": "KİRA YARDIMI" };

/** Yıllık tutar 12 paydır: başlangıcın ay dönümü bitişi geçtiyse o aya pay yazılmaz (15.03 – 14.03 poliçesi 13 değil 12 ay). */
const taksitBitti = (h: YanHakHak, yil: number, ay: number): boolean => {
  const [y, a] = h.baslangic.split("-").map(Number) as [number, number], n = yil * 12 + ay - y * 12 - a;
  return n > 0 && !!h.bitis && ayEkle(h.baslangic, n) > h.bitis;
};
export const CIFT_NAKIT = "Bu ay aynı türde iki nakit kayıt var; geçerli tutarı seçip öbürünün tarihini düzeltin";

/** Hakkın bir aylık tutarı ve çalışan payı. Günlük hakta gün bilinmiyorsa tutar 0'dır, uyarı döner. */
export function hakAylik(h: YanHakHak, gun: number | null): { kurus: number; calisan: number; uyari: string | null } {
  if (h.sekil === "YILLIK") return { kurus: onIkide(h.tutar_kurus), calisan: onIkide(h.calisan_kurus ?? 0), uyari: null };
  if (h.sekil === "AYLIK") return { kurus: h.tutar_kurus, calisan: h.calisan_kurus ?? 0, uyari: null };
  if (gun === null) return { kurus: 0, calisan: 0, uyari: "Puantaj günü yok; günlük tutar hesaplanamadı" };
  const t = h.tutar_kurus * gun;
  return { kurus: h.ust_kurus != null ? Math.min(t, h.ust_kurus) : t, calisan: (h.calisan_kurus ?? 0) * gun, uyari: null };
}

export function yanHakHesapla(g: YanHakGirdisi): YanHakSonucu {
  const [bas, son] = aySiniri(g.yil, g.ay);
  const kisi = new Map(g.kisiler.map((k) => [k.personelId, k]));
  const birim = (id: number | null): LokasyonBirim => (id === null ? null : kisi.get(id)?.birim) ?? "DİĞER";
  const satirlar: YanHakMaliyetSatiri[] = [], yansitmalar: YanHakYansitma[] = [];
  const gunu = (k: YanHakKisi): number | null => { const f = g.gunler[k.firmaId]; return f?.[k.personelId] ?? null; };
  // Aynı ay içinde iki nakit kayıt: hangi tutarın geçerli olduğu AÇIK; toplanıp önerilmez, kişi uyarıyla atlanır
  const nakit = new Map<string, number>();
  for (const h of g.haklar) if (h.odeme === "NAKİT" && kesisir(h, bas, son)) { const a = `${h.personel_id}|${h.tur}`; nakit.set(a, (nakit.get(a) ?? 0) + 1); }

  for (const h of g.haklar) {
    const k = kisi.get(h.personel_id);
    if (!k || !kesisir(h, bas, son) || (k.cikis && k.cikis < bas) || (h.sekil === "YILLIK" && taksitBitti(h, g.yil, g.ay))) continue;
    const cift = h.odeme === "NAKİT" && nakit.get(`${h.personel_id}|${h.tur}`)! > 1;
    const gun = h.sekil === "GÜNLÜK" ? gunu(k) : null, t = hakAylik(h, gun);
    satirlar.push({
      tur: HAK_MALIYETI[h.tur], kaynak: "hak", kaynakId: h.id, firmaId: k.firmaId, birim: birim(k.personelId), personelId: k.personelId, konu: h.plan ?? "",
      gun, kurus: Math.max(0, t.kurus - t.calisan), iadeKurus: 0, bordroKalemi: h.odeme === "NAKİT" ? HAK_KALEMI[h.tur] : null, uyari: t.uyari ?? (cift ? CIFT_NAKIT : null),
    });
  }

  const zimmetler = new Map<number, YanHakZimmet[]>();
  for (const z of g.zimmetler) zimmetler.set(z.varlik_id, [...(zimmetler.get(z.varlik_id) ?? []), z]);
  const giderler = new Map<number, YanHakGider[]>();
  for (const x of g.giderler) if (x.tarih >= bas && x.tarih <= son) giderler.set(x.varlik_id, [...(giderler.get(x.varlik_id) ?? []), x]);
  for (const v of g.varliklar) {
    const gider = giderler.get(v.id) ?? [], acik = kesisir(v, bas, son);
    if (!acik && !gider.length) continue;
    const zim = zimmetler.get(v.id) ?? [];
    // Ay içinde el değiştirdiyse gider son zimmetlinin birimine yazılır; ceza ise kendi tarihindeki zimmetliye bağlanır
    const sahip = zim.filter((z) => kesisir(z, bas, son)).sort((a, b) => b.baslangic.localeCompare(a.baslangic))[0]?.personel_id ?? null;
    const topla = (...t: YanHakGider["tur"][]) => gider.filter((x) => t.includes(x.tur)).reduce((s, x) => s + x.tutar_kurus, 0);
    const ana = v.tur === "ARAÇ" ? "KİRA" : "FATURA";
    // Sabit tutarın yerini yalnız gerçek kira/fatura alır; tek başına iade sabit tutardan düşülür
    const sabit = topla(ana) + (gider.some((x) => x.tur === ana && x.tutar_kurus > 0) || !acik ? 0 : v.aylik_kurus ?? 0);
    const ekle = (tur: YanHakMaliyetTuru, kurus: number) => {
      if (kurus) satirlar.push({ tur, kaynak: "varlik", kaynakId: v.id, firmaId: v.firma_id, birim: birim(sahip), personelId: sahip, konu: v.kod, gun: null, kurus: Math.max(0, kurus), iadeKurus: Math.max(0, -kurus), bordroKalemi: null, uyari: sahip === null ? "Zimmetli kişi yok" : null });
    };
    const yakit = topla("YAKIT");
    if (v.tur === "ARAÇ") { ekle("ARAÇ", sabit + topla("HGS", "CEZA", "FATURA")); ekle("YAKIT", yakit); }
    else ekle("GSM", sabit + topla("HGS", "CEZA", "KİRA", "YAKIT"));
    for (const c of gider.filter((x) => x.tur === "CEZA" && x.tutar_kurus > 0)) {
      yansitmalar.push({ varlikId: v.id, personelId: zim.find((z) => z.baslangic <= c.tarih && (!z.bitis || z.bitis >= c.tarih))?.personel_id ?? null, konu: `Trafik cezası ${c.tarih.split("-").reverse().join(".")}`, kurus: c.tutar_kurus });
    }
    const harcama = v.tur === "ARAÇ" ? yakit : sabit;
    if (v.limit_kurus != null && harcama > v.limit_kurus) yansitmalar.push({ varlikId: v.id, personelId: sahip, konu: v.tur === "ARAÇ" ? "Yakıt limiti aşımı" : "Hat limiti aşımı", kurus: harcama - v.limit_kurus });
  }

  for (const z of g.zeyiller) {
    const k = kisi.get(z.personel_id);
    if (!k || z.durum !== "TAMAMLANDI" || z.tarih < bas || z.tarih > son || !z.tutar_kurus) continue;
    satirlar.push({ tur: "ÖZEL SAĞLIK", kaynak: "zeyil", kaynakId: z.id, firmaId: k.firmaId, birim: birim(k.personelId), personelId: k.personelId, konu: `Zeyil: ${z.tur}`, gun: null, kurus: Math.max(0, z.tutar_kurus), iadeKurus: Math.max(0, -z.tutar_kurus), bordroKalemi: null, uyari: null });
  }

  const destek = new Map(g.destekler.map((d) => [d.id, d]));
  for (const x of g.destekKisileri) {
    const d = destek.get(x.destek_id), k = kisi.get(x.personel_id);
    // Giyim hakkında gider, kullanılan tutardır; öbürlerinde hakkın tamamı
    const kurus = d?.tur === "GİYİM" ? x.kullanilan_kurus ?? 0 : x.hak_kurus;
    if (!d || !k || d.tarih < bas || d.tarih > son || !kurus) continue;
    satirlar.push({ tur: "HEDİYE VE DESTEK", kaynak: "destek", kaynakId: d.id, firmaId: k.firmaId, birim: birim(k.personelId), personelId: k.personelId, konu: d.ad, gun: null, kurus, iadeKurus: 0, bordroKalemi: d.odeme === "NAKİT" ? d.kalem : null, uyari: null });
  }

  const varlik = new Map(g.varliklar.map((v) => [v.id, v]));
  const acikKalanlar: YanHakAcik[] = [];
  const acikMi = (x: { bitis: string | null }, cikis: string | null | undefined): cikis is string => !!cikis && cikis < g.bugun && (!x.bitis || x.bitis > cikis);
  for (const z of g.zimmetler) {
    const cikis = kisi.get(z.personel_id)?.cikis, v = varlik.get(z.varlik_id);
    if (v && acikMi(z, cikis)) acikKalanlar.push({ tablo: "zimmet", id: z.id, personelId: z.personel_id, cikis, konu: `${v.tur === "ARAÇ" ? "Araç" : "GSM"} ${v.kod}`, aylikKurus: v.aylik_kurus ?? 0 });
  }
  for (const h of g.haklar) {
    const cikis = kisi.get(h.personel_id)?.cikis;
    if (acikMi(h, cikis)) acikKalanlar.push({ tablo: "hak", id: h.id, personelId: h.personel_id, cikis, konu: `${h.tur === "SAĞLIK" ? "Sağlık" : h.tur === "YOL" ? "Yol" : "Lojman"} ${h.plan ?? ""}`.trim(), aylikKurus: h.sekil === "GÜNLÜK" ? 0 : hakAylik(h, null).kurus });
  }

  // Kural bugünkü duruma bakar (geçmiş ayın eksiği sonradan girilemez): hakkı dolmuş ama kaydı olmayan çalışanlar
  const eksikler: YanHakEksik[] = [];
  const gecerliKural = g.kurallar.filter((r) => kesisir(r, g.bugun, g.bugun));
  if (gecerliKural.length) {
    const var_ = new Set<string>();
    for (const h of g.haklar) if (kesisir(h, g.bugun, g.bugun)) var_.add(`${h.personel_id}|${h.tur}`);
    for (const z of g.zimmetler) if (kesisir(z, g.bugun, g.bugun)) var_.add(`${z.personel_id}|${varlik.get(z.varlik_id)?.tur}`);
    const kucuk = (s: string | null) => (s ?? "").trim().toLocaleLowerCase("tr-TR");
    for (const k of g.kisiler) {
      if (k.giris > g.bugun || (k.cikis && k.cikis < g.bugun)) continue;
      const eklenen = new Set<string>();
      for (const r of gecerliKural) {
        if ((r.birim && r.birim !== k.birim) || (r.gorev && kucuk(r.gorev) !== kucuk(k.gorev)) || var_.has(`${k.personelId}|${r.tur}`) || eklenen.has(r.tur)) continue;
        const dolum = ayEkle(k.kidemBaslangic, r.kidem_ay);
        if (dolum > g.bugun) continue;
        eklenen.add(r.tur);
        eksikler.push({ personelId: k.personelId, tur: r.tur, kuralId: r.id, tutarKurus: r.tutar_kurus, dolum });
      }
    }
  }
  return { satirlar, acikKalanlar, eksikler, yansitmalar };
}

/** Kişi × bordro kalemi net toplamı (nakit verilen haklar). Uyarılı satır (gün yok, iki nakit kayıt) girmez. */
export function bordroOnerisi(satirlar: readonly YanHakMaliyetSatiri[]): Array<{ firmaId: number; personelId: number; kalem: string; netKurus: number }> {
  const m = new Map<string, { firmaId: number; personelId: number; kalem: string; netKurus: number }>();
  for (const s of satirlar) {
    if (!s.bordroKalemi || s.personelId === null || s.kurus <= 0 || s.uyari) continue;
    const a = `${s.personelId}|${s.bordroKalemi}`, o = m.get(a);
    if (o) o.netKurus += s.kurus; else m.set(a, { firmaId: s.firmaId, personelId: s.personelId, kalem: s.bordroKalemi, netKurus: s.kurus });
  }
  return [...m.values()];
}

/** Sunucunun tek okumada verdiği ay görünümü. */
export interface YanHakAyi extends Omit<YanHakGirdisi, "gunler">, YanHakSonucu {
  multinet: Array<{ firmaId: number; birim: LokasyonBirim; kurus: number }>;
  uyarilar: string[];
  /** Bu ay bordroya önerilmiş / onaylanmış kayıt sayıları */
  oneri: { bekleyen: number; onayli: number };
}
export interface YanHakExcelSonucu { anahtar: string; dosya: string; satirlar: Array<{ satir: number; durum: "YENİ" | "DEĞİŞİR" | "AYNI" | "HATA"; konu: string; hata: string | null; /** Değişen alanlar: eski → yeni */ degisen?: string }>; yeni: number; degisir: number; ayni: number; hatali: number }
export type YanHakExcelTuru = "varlik" | "gider" | "hak";

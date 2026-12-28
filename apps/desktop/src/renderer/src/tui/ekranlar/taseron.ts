/** Taşeron personel: dönem özeti, puantaj, fatura, SGK mutabakatı, sözleşme ve fiyat sürümleri, kişiler. */
import type { TaseronDonemHesabi, TaseronDonemOzeti, TaseronFaturaSatiri, TaseronFirmaSatiri, TaseronOzeti, TaseronParametreleri, TaseronPuantajDosyaOnizleme, TaseronPuantajSatiri, TaseronSgkMutabakatSatiri, TaseronSozlesmeSatiri, TaseronSurumu } from "../../../../shared/api";
import type { TaseronPersonel } from "../../../../shared/tablolar";
import { VARSAYILAN_TASERON_PARAMETRELERI } from "@bordro/db/taseron-hesap";
import { tarihGoster } from "@/lib/dogrulama";
import { kullaniciIzinleri } from "@/moduller";
import { ayinSonu, bosNull, evetMi, kurusNull, sayiNull } from "../bicimle";
import { sekme, type Alan, type Baglam, type Cift, type Ekran, type FormDegeri, type Islem, type Renk, type Secenek } from "../tipler";
import { api, bolum, cift, formKaydet, metin, para, silIslemi, topla } from "./ortak";

const DURUM = { FATURA_YOK: "Fatura yok", UYUMLU: "Uyumlu", FARKLI: "Farklı", PUANTAJ_YOK: "Puantaj yok", PARAMETRE_YOK: "Fiyat sürümü yok" } as const;
const SGK: Record<TaseronSgkMutabakatSatiri["durum"], [string, Renk]> = { UYUMLU: ["Uyumlu", "iyi"], SGK_FAZLA: ["SGK günü fazla", "uyari"], PUANTAJ_FAZLA: ["Puantaj fazla, eksik bildirim?", "hata"], SGK_YOK: ["SGK listesinde yok", "hata"], PUANTAJ_YOK: ["Puantajda yok", "uyari"], SIFIR_GUN: ["0 gün", "soluk"] };
const BIRIM: Secenek[] = [{ deger: "GUN", etiket: "Kişi / gün" }, { deger: "SAAT", etiket: "Kişi / saat" }, { deger: "AYLIK_SABIT", etiket: "Kişi / dönem (sabit)" }];
const YUVARLAMA: Secenek[] = [{ deger: "TAM", etiket: "Tam saate aşağı (2:45 = 2)" }, { deger: "YARIM", etiket: "Yarım saate aşağı (2:45 = 2,5)" }, { deger: "YOK", etiket: "Yuvarlama yok (2:45 = 2,75)" }];
const sayi = (n: number) => String(n).replace(".", ",");
const adi = (i: { taseron: string; hizmet: string }) => (i.hizmet ? `${i.taseron}, ${i.hizmet}` : i.taseron);
/** Fatura dönemleri: ayın 1-15'i ve 16'sı-ay sonu. */
const donemleri = (b: Baglam) => [`${b.donem}-01`, `${b.donem}-16`];
const donemSonu = (bas: string) => (bas.endsWith("-01") ? `${bas.slice(0, 7)}-15` : ayinSonu(bas.slice(0, 7)));
const donemAdi = (bas: string) => `${tarihGoster(bas).slice(0, 2)}-${tarihGoster(donemSonu(bas))}`;
const ozetAl = (b: Baglam): Promise<TaseronOzeti> => api()["taseron:ozet"](b.firmaId!, `${b.donem}-01`);

async function iliskiSec(b: Baglam): Promise<TaseronFirmaSatiri | null> {
  const l = (await ozetAl(b)).iliskiler.filter((x) => x.aktif);
  if (!l.length) { b.arac.ileti("Önce Taşeronlar sekmesinden taşeron ekleyin.", "uyari"); return null; }
  if (l.length === 1) return l[0]!;
  const s = await b.arac.sec("Hangi taşeron?", l.map((x) => ({ deger: String(x.iliskiId), etiket: adi(x) })));
  return l.find((x) => String(x.iliskiId) === s) ?? null;
}

// ── Taşeron, yer ──
async function taseronForm(b: Baglam, r: TaseronFirmaSatiri | null) {
  const firmalar = r ? [] : await api()["kayit:liste"]("taseron_firma", {}, ["ad"]);
  const yeni = (t: FormDegeri) => !!r || !t.f;
  return formKaydet(b, r ? `Taşeron: ${r.taseron}` : "Taşeron ekle", [
    ...(r || !firmalar.length ? [] : [{ ad: "f", etiket: "Kayıtlı taşeron firma", t: "secim", bosOlur: true, secenekler: firmalar.map((f) => ({ deger: String(f.id), etiket: f.ad })), ipucu: "yeni firma için boş bırakın" } satisfies Alan]),
    { ad: "ad", etiket: "Ünvan", denetle: (d, t) => (yeni(t) && !d ? "Ünvan gerekli" : null) }, { ad: "vergi", etiket: "Vergi no" }, ...(r ? [] : [{ ad: "tur", etiket: "Hizmet türü" }, { ad: "yetkili", etiket: "Yetkili" }, { ad: "telefon", etiket: "Telefon" }]),
    { ad: "hizmet", etiket: "Bu firmadaki hizmet", bolum: "Çalışma" }, { ad: "bas", etiket: "Başlangıç", t: "tarih" }, { ad: "bit", etiket: "Bitiş", t: "tarih", denetle: (d, t) => (d && t.bas && d < t.bas ? "Bitiş, başlangıçtan önce olamaz" : null) }, ...(r ? [{ ad: "aktif", etiket: "Aktif", t: "evet", ipucu: "pasif olan özet ve fatura takibinden çıkar" } satisfies Alan] : []),
  ], { f: "", ad: r?.taseron ?? "", vergi: r?.vergiNo ?? "", tur: "", yetkili: "", telefon: "", hizmet: r?.hizmet ?? "", bas: r?.baslangic ?? "", bit: r?.bitis ?? "", aktif: r && !r.aktif ? "0" : "1" }, async (d) => {
    const iliski = { hizmet: d.hizmet ?? "", baslangic: bosNull(d.bas), bitis: bosNull(d.bit), aktif: r ? evetMi(d.aktif) : 1 };
    if (r) { await api()["kayit:guncelle"]("taseron_firma", r.taseronFirmaId, { ad: d.ad, vergi_no: bosNull(d.vergi) }); return api()["kayit:guncelle"]("taseron_iliski", r.iliskiId, iliski); }
    const id = d.f ? Number(d.f) : await api()["kayit:ekle"]("taseron_firma", { ad: d.ad, vergi_no: bosNull(d.vergi), hizmet_turu: bosNull(d.tur), yetkili: bosNull(d.yetkili), telefon: bosNull(d.telefon) });
    return api()["kayit:ekle"]("taseron_iliski", { firma_id: b.firmaId!, taseron_firma_id: id, ...iliski });
  }, { aciklama: "Aynı hizmette birden fazla taşeron çalışıyorsa her biri ayrı eklenir." });
}
type Yer = TaseronFirmaSatiri["yerler"][number];
const yerler = (il: TaseronFirmaSatiri): Ekran => ({ baslik: `Çalışma yerleri: ${adi(il)}`, firma: "tek", donem: "ay", sekmeler: [sekme<Yer>({
  ad: "Yerler", anahtar: (r) => String(r.id), bos: "Yer yok; puantaj yüklenince kendiliğinden açılır.", yukle: async (b) => ({ satirlar: (await ozetAl(b)).iliskiler.find((x) => x.iliskiId === il.iliskiId)?.yerler ?? [] }),
  kolonlar: [{ b: "Yer", d: (r) => r.ad, g: 40 }, { b: "Fiyat grubu", d: (r) => r.grup }, { b: "Lokasyona bağlı", d: (r) => !!r.lokasyonId, t: "evet" }],
  islemler: (r, _s, b) => {
    const form = async (y: Yer | null) => { const loks = await api()["kayit:liste"]("lokasyon", { firma_id: il.firmaId }, ["ad"]); return formKaydet(b, y ? `Yer: ${y.ad}` : "Yeni çalışma yeri", [{ ad: "ad", etiket: "Yer adı", zorunlu: true, ipucu: "puantajdaki adla aynı yazın" }, { ad: "grup", etiket: "Fiyat grubu", zorunlu: true }, { ad: "lok", etiket: "Lokasyon", t: "secim", bosOlur: true, secenekler: loks.map((l) => ({ deger: String(l.id), etiket: l.ad })) }], { ad: y?.ad ?? "", grup: y?.grup ?? "A", lok: metin(y?.lokasyonId) }, (d): Promise<unknown> => { const v = { ad: d.ad, grup: d.grup, lokasyon_id: d.lok ? Number(d.lok) : null }; return y ? api()["kayit:guncelle"]("taseron_yer", y.id, v) : api()["kayit:ekle"]("taseron_yer", { ...v, iliski_id: il.iliskiId }); }); };
    return [{ ad: "Yeni yer", fn: "yeni", yazma: true, calis: () => form(null) }, ...(r ? [{ ad: `Düzenle: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => form(r) }, silIslemi(b, "Yeri sil", `${r.ad} silinsin mi? Puantaj satırları yersiz kalır.`, () => api()["kayit:sil"]("taseron_yer", r.id))] : [])];
  },
})] });
const kisiler = (il: TaseronFirmaSatiri): Ekran => ({ baslik: `Taşeron personeli: ${il.taseron}`, firma: "tek", sekmeler: [sekme<TaseronPersonel>({
  ad: "Kişiler", anahtar: (r) => String(r.id), bos: "Kişi yok; puantaj yüklenince kendiliğinden açılır.", yukle: async () => ({ satirlar: await api()["kayit:liste"]("taseron_personel", { taseron_firma_id: il.taseronFirmaId }, ["ad_soyad"]) }),
  kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad_soyad }, { b: "TC", d: (r) => r.tc, renk: (r) => (r.tc ? undefined : "uyari") }, { b: "İşe giriş", d: (r) => r.ise_giris, t: "tarih" }, { b: "Çıkış", d: (r) => r.cikis, t: "tarih" }, { b: "Durum", d: (r) => (r.aktif ? "aktif" : "ayrıldı"), renk: (r) => (r.aktif ? "iyi" : "soluk") }, { b: "Açıklama", d: (r) => r.aciklama, g: 40 }],
  islemler: (r, _s, b) => {
    const form = (p: TaseronPersonel | null) => formKaydet(b, p ? p.ad_soyad : "Yeni taşeron personeli", [{ ad: "ad", etiket: "Ad soyad", zorunlu: true }, { ad: "tc", etiket: "TC kimlik no", denetle: (d) => (!d || /^\d{11}$/.test(d) ? null : "11 rakam yazın"), ipucu: "girilirse SGK listesiyle kesin eşleşir" }, { ad: "bas", etiket: "İşe giriş", t: "tarih" }, { ad: "bit", etiket: "Çıkış", t: "tarih" }, { ad: "aktif", etiket: "Aktif", t: "evet" }, { ad: "aciklama", etiket: "Açıklama" }], { ad: p?.ad_soyad ?? "", tc: p?.tc ?? "", bas: p?.ise_giris ?? "", bit: p?.cikis ?? "", aktif: p && !p.aktif ? "0" : "1", aciklama: p?.aciklama ?? "" }, (d) => api()["taseron:personelKaydet"]({ ...(p ? { id: p.id } : {}), taseronFirmaId: il.taseronFirmaId, adSoyad: d.ad!, tc: bosNull(d.tc), iseGiris: bosNull(d.bas), cikis: bosNull(d.bit), aktif: d.aktif === "1", aciklama: bosNull(d.aciklama) }));
    return [{ ad: "Yeni kişi", fn: "yeni", yazma: true, calis: () => form(null) }, ...(r ? [{ ad: `Düzenle: ${r.ad_soyad}`, fn: "duzenle" as const, yazma: true, calis: () => form(r) }] : [])];
  },
})] });

// ── Puantaj ──
type PuantajSatiri = TaseronPuantajSatiri & { il: TaseronFirmaSatiri };
const saatAlan = (d: string) => (!d || /^([01]?\d|2[0-3]):[0-5]\d$/.test(d) ? null : "Saati 08:30 biçiminde yazın");
async function puantajForm(b: Baglam, r: PuantajSatiri | null) {
  const il = r?.il ?? (await iliskiSec(b));
  if (!il) return false;
  const l = await api()["kayit:liste"]("taseron_personel", { taseron_firma_id: il.taseronFirmaId }, ["ad_soyad"]);
  return formKaydet(b, r ? `${r.ad}, ${tarihGoster(r.tarih)}` : `Puantaj satırı: ${adi(il)}`, [
    { ad: "p", etiket: "Kişi", t: "secim", bosOlur: true, secenekler: l.map((x) => ({ deger: String(x.id), etiket: x.ad_soyad })), denetle: (d, t) => (!d && !t.yeni ? "Kişi seçin ya da yeni kişi adı yazın" : null) }, { ad: "yeni", etiket: "Yeni kişi adı", ipucu: "listede yoksa" },
    { ad: "yer", etiket: "Çalıştığı yer", t: "secim", bosOlur: true, secenekler: il.yerler.map((y) => ({ deger: String(y.id), etiket: `${y.ad} (${y.grup})` })) }, { ad: "tarih", etiket: "Tarih", t: "tarih", zorunlu: true }, { ad: "giris", etiket: "Giriş", denetle: saatAlan }, { ad: "cikis", etiket: "Çıkış", denetle: saatAlan }, { ad: "mesai", etiket: "Mesai saati", t: "sayi", ipucu: "boşsa çıkıştan hesaplanır" },
  ], { p: metin(r?.personelId), yeni: "", yer: r ? metin(r.yerId) : metin(il.yerler[0]?.id), tarih: r?.tarih ?? (b.bugun.startsWith(b.donem) ? b.bugun : `${b.donem}-01`), giris: r ? r.giris ?? "" : "08:30", cikis: r ? r.cikis ?? "" : "18:00", mesai: r?.mesaiSaat == null ? "" : sayi(r.mesaiSaat) }, async (d): Promise<unknown> => {
    const personel_id = d.p ? Number(d.p) : await api()["taseron:personelKaydet"]({ taseronFirmaId: il.taseronFirmaId, adSoyad: d.yeni! });
    const v = { personel_id, yer_id: d.yer ? Number(d.yer) : null, tarih: d.tarih, giris: bosNull(d.giris), cikis: bosNull(d.cikis), mesai_saat: sayiNull(d.mesai) };
    return r ? api()["kayit:guncelle"]("taseron_puantaj", r.id, v) : api()["kayit:ekle"]("taseron_puantaj", { ...v, iliski_id: il.iliskiId, kaynak: "elle" });
  }, { aciklama: "Tutar girilmez; sözleşmenin fiyat sürümüne göre hesaplanır." });
}
async function puantajAl(b: Baglam) {
  const il = await iliskiSec(b);
  if (!il) return;
  const on: TaseronPuantajDosyaOnizleme | null = await api()["taseron:puantajDosyaSec"](il.iliskiId);
  if (!on) return b.arac.ileti("Dosya seçilmedi.", "soluk");
  const o = on.onizleme, yeniYer = o.yerler.filter((y) => !y.yerId), yeniKisi = o.kisiler.filter((k) => !k.var);
  await b.arac.bilgi(`Puantaj aktarımı: ${adi(il)}`, [
    bolum(on.dosya, [cift("Satır", o.satir), cift("Tarih", `${tarihGoster(o.bas)} - ${tarihGoster(o.bit)}`), cift("Excel toplamı", para(o.excelToplamKurus)), cift("Kişi", `${o.kisiler.length} (${yeniKisi.length} yeni açılacak)`), ...(o.mevcutSatir ? [cift("Değiştirilecek", `${o.mevcutSatir} eski Excel satırı; elle girilenlere dokunulmaz`, "uyari")] : [])]),
    bolum("Çalışma yerleri", o.yerler.map((y) => cift(y.ad || "(boş)", `${y.satir} satır, ${y.yerId ? `kayıtlı, grup ${y.grup}` : "yeni yer"}`, y.yerId ? "iyi" : "uyari"))),
    ...(o.mukerrer.length ? [bolum("Aynı gün aynı yerde birden çok satır (hepsi sayılır)", o.mukerrer.slice(0, 20).map((m) => cift(m.ad, `${tarihGoster(m.tarih)} ${m.yer} x${m.adet}`, "uyari")))] : []),
  ]);
  const d = yeniYer.length ? await b.arac.form("Yeni yerlerin fiyat grubu", yeniYer.map((y, i) => ({ ad: `g${i}`, etiket: y.ad || "(boş)", zorunlu: true })), Object.fromEntries(yeniYer.map((y, i) => [`g${i}`, y.grup])), { dugme: "Aktar" }) : (await b.arac.onay(`${o.satir} satır aktarılsın mı?`)) ? {} as FormDegeri : null;
  if (!d) return b.arac.ileti("Vazgeçildi.", "soluk");
  const s = await api()["taseron:puantajAktar"](il.iliskiId, on.anahtar, o.yerler.map((y) => { const i = yeniYer.indexOf(y); return { ad: y.ad, yerId: y.yerId, grup: i < 0 ? y.grup : d[`g${i}`]! }; }));
  b.arac.ileti(`${s.yazilan} satır yazıldı${s.silinen ? `, ${s.silinen} eski satır değişti` : ""}${s.yeniKisi ? `, ${s.yeniKisi} yeni kişi` : ""}${s.yeniYer ? `, ${s.yeniYer} yeni yer` : ""}.`, "iyi");
}
const donemHesaplari = async (b: Baglam): Promise<{ il: TaseronFirmaSatiri; h: TaseronDonemHesabi }[]> =>
  Promise.all((await ozetAl(b)).iliskiler.filter((x) => x.aktif).flatMap((il) => donemleri(b).map(async (bas) => ({ il, h: await api()["taseron:donem"](il.iliskiId, bas) }))));

// ── Fatura ──
type FaturaSatiri = { il: TaseronFirmaSatiri; h: TaseronDonemHesabi };
type FaturaTutari = Partial<Record<"no" | "tarih" | "matrah" | "kdv" | "tevkifat" | "odenecek" | "aciklama", string>>;
const faturadan = (f: TaseronFaturaSatiri | null): FaturaTutari => ({ no: f?.faturaNo ?? "", tarih: f?.tarih ?? "", matrah: para(f?.matrahKurus), kdv: para(f?.kdvKurus), tevkifat: para(f?.tevkifatKurus), odenecek: para(f?.odenecekKurus), aciklama: f?.aciklama ?? "" });
const faturaForm = (b: Baglam, r: FaturaSatiri, dolu: FaturaTutari = {}) => {
  const h = r.h.hesap;
  return formKaydet(b, `Fatura: ${adi(r.il)}, ${donemAdi(r.h.bas)}`, [
    { ad: "no", etiket: "Fatura no" }, { ad: "tarih", etiket: "Tarih", t: "tarih" }, { ad: "matrah", etiket: "Matrah", t: "kurus", zorunlu: true }, { ad: "kdv", etiket: "KDV", t: "kurus" }, { ad: "tevkifat", etiket: "Tevkifat", t: "kurus" },
    { ad: "odenecek", etiket: "Ödenecek", t: "kurus", zorunlu: true, ipucu: "matrah + KDV - tevkifat" }, { ad: "aciklama", etiket: "Açıklama" },
  ], { ...faturadan(r.h.fatura), ...dolu } as FormDegeri, async (d) => {
    await api()["taseron:faturaKaydet"]({ iliskiId: r.il.iliskiId, bas: r.h.bas, bit: donemSonu(r.h.bas), faturaNo: bosNull(d.no), tarih: bosNull(d.tarih), matrahKurus: kurusNull(d.matrah)!, kdvKurus: kurusNull(d.kdv) ?? 0, tevkifatKurus: kurusNull(d.tevkifat) ?? 0, odenecekKurus: kurusNull(d.odenecek)!, aciklama: bosNull(d.aciklama) });
    const fark = kurusNull(d.matrah)! + (kurusNull(d.kdv) ?? 0) - (kurusNull(d.tevkifat) ?? 0) - kurusNull(d.odenecek)!;
    if (fark) await b.arac.bilgi("Fatura kendi içinde tutmuyor", [bolum("", [cift("Matrah + KDV - tevkifat ile ödenecek farkı", para(fark), "uyari")])]);
  }, { aciklama: h ? `Puantaja göre: matrah ${para(h.matrahKurus)}, KDV ${para(h.kdvKurus)}, tevkifat ${para(h.tevkifatKurus)}, ödenecek ${para(h.odenecekKurus)}.` : "Bu dönemde hesaplanan tutar yok." });
};
async function faturaPdf(b: Baglam, r: FaturaSatiri) {
  const s = await api()["taseron:faturaDosyaOku"]();
  if (!s) return b.arac.ileti("Dosya seçilmedi.", "soluk");
  const x = s.fatura;
  b.arac.ileti(`${s.dosya} okundu${x.alici ? ` (${x.alici})` : ""}; kontrol edip kaydedin.`, "vurgu");
  await faturaForm(b, r, { no: x.faturaNo ?? "", tarih: x.tarih ?? "", matrah: para(x.matrahKurus), kdv: para(x.kdvKurus), tevkifat: para(x.tevkifatKurus ?? 0), odenecek: para(x.odenecekKurus) });
}
const farkMetni = (r: FaturaSatiri) => (r.h.fark ? (r.h.fark.matrahKurus || r.h.fark.odenecekKurus || r.h.fark.kdvKurus || r.h.fark.tevkifatKurus ? "farklı" : "uyumlu") : r.h.fatura ? "" : "fatura yok");

// ── Sözleşme ve fiyat sürümü ──
type SurumSatiri = TaseronSurumu & { il: TaseronFirmaSatiri; son: boolean };
type SozlesmeSatiri = TaseronSozlesmeSatiri & { il: TaseronFirmaSatiri };
const fiyatMetni = (p: TaseronParametreleri) => Object.entries(p.fiyatlarKurus).map(([g, k]) => `${g}: ${para(k)}`).join("  ");
async function surumForm(b: Baglam, r: SurumSatiri | null) {
  const il = r?.il ?? (await iliskiSec(b));
  if (!il) return false;
  // Yeni sürüm en güncel sürümden başlar; zamda yalnız fiyat değişir
  const son = r ?? (await ozetAl(b)).surumler.filter((x) => x.iliskiId === il.iliskiId).sort((x, y) => y.gecerliFrom.localeCompare(x.gecerliFrom))[0];
  const p = son?.parametre ?? VARSAYILAN_TASERON_PARAMETRELERI, gruplar = [...new Set([...Object.keys(p.fiyatlarKurus), ...il.yerler.map((y) => y.grup)])];
  const oran = (d: string) => (d && Number.isFinite(Number(d.replace(",", "."))) && Number(d.replace(",", ".")) >= 0 ? null : "Sayı yazın");
  return formKaydet(b, r ? `Fiyat sürümü: ${tarihGoster(r.gecerliFrom)}` : `Yeni fiyat sürümü: ${adi(il)}`, [
    { ad: "tarih", etiket: "Geçerlilik başlangıcı", t: "tarih", zorunlu: true, salt: !!r }, { ad: "birim", etiket: "Hesap birimi", t: "secim", secenekler: BIRIM },
    ...gruplar.map((g, i): Alan => ({ ad: `g${i}`, etiket: `Grup ${g}`, t: "kurus", bolum: i ? undefined : "Birim fiyat", ipucu: "boş = grubu kaldır" })), { ad: "yeniGrup", etiket: "Yeni grup adı" }, { ad: "yeniFiyat", etiket: "Yeni grubun fiyatı", t: "kurus", denetle: (d, t) => (t.yeniGrup && !d ? "Fiyat gerekli" : null) },
    { ad: "acik", etiket: "Mesai ayrıca ücretli", t: "evet", bolum: "Mesai" }, { ad: "esik", etiket: "Eşik (çıkış saati)", denetle: (d, t) => (t.acik === "1" && !d ? "Eşik saati gerekli" : saatAlan(d)) }, { ad: "saat", etiket: "Saat ücreti", t: "kurus" }, { ad: "yuvarlama", etiket: "Saat yuvarlama", t: "secim", secenekler: YUVARLAMA },
    { ad: "carpan", etiket: "Hafta sonu çarpanı", denetle: oran, ipucu: "1 = fark yok", bolum: "Vergi ve diğer" }, { ad: "kdv", etiket: "KDV %", denetle: oran }, { ad: "tev", etiket: "KDV tevkifatı", t: "secim", secenekler: ["yok", "9/10", "7/10", "5/10", "4/10", "3/10", "2/10"] }, { ad: "aciklama", etiket: "Not", ipucu: "ör. Temmuz zammı" },
  ], { tarih: r?.gecerliFrom ?? b.bugun, birim: p.hesapBirimi, ...Object.fromEntries(gruplar.map((g, i) => [`g${i}`, para(p.fiyatlarKurus[g] ?? 0) || "0,00"])), yeniGrup: "", yeniFiyat: "", acik: p.mesai.acik ? "1" : "0", esik: p.mesai.esikCikis, saat: para(p.mesai.saatUcretiKurus) || "0,00", yuvarlama: p.mesai.yuvarlama, carpan: sayi(p.haftaSonuCarpan), kdv: sayi(p.kdvOrani), tev: p.tevkifat ? `${p.tevkifat.pay}/${p.tevkifat.payda}` : "yok", aciklama: r?.aciklama ?? "" }, (d) => {
    const fiyatlarKurus: Record<string, number> = {};
    gruplar.forEach((g, i) => { const k = kurusNull(d[`g${i}`]); if (k !== null) fiyatlarKurus[g] = k; });
    if (d.yeniGrup) fiyatlarKurus[d.yeniGrup] = kurusNull(d.yeniFiyat)!;
    const [pay, payda] = d.tev === "yok" ? [0, 0] : (d.tev!.split("/").map(Number) as [number, number]);
    const parametre: TaseronParametreleri = { ...p, hesapBirimi: d.birim as TaseronParametreleri["hesapBirimi"], fiyatlarKurus, mesai: { ...p.mesai, acik: d.acik === "1", esikCikis: d.esik!, saatUcretiKurus: kurusNull(d.saat) ?? 0, yuvarlama: d.yuvarlama as TaseronParametreleri["mesai"]["yuvarlama"] }, haftaSonuCarpan: Number(d.carpan!.replace(",", ".")), kdvOrani: Number(d.kdv!.replace(",", ".")), tevkifat: payda ? { pay, payda } : null };
    return api()["taseron:surumKaydet"]({ iliskiId: il.iliskiId, gecerliFrom: d.tarih!, parametre, sozlesmeId: r?.sozlesmeId ?? null, aciklama: bosNull(d.aciklama) });
  }, { aciklama: "Bu tarihten sonra başlayan fatura dönemleri bu fiyatlarla hesaplanır. Zamda yeni tarihli sürüm ekleyin; eski dönemler değişmez." });
}
async function sozlesmeForm(b: Baglam, r: SozlesmeSatiri | null) {
  const il = r?.il ?? (await iliskiSec(b));
  if (!il) return false;
  return formKaydet(b, r ? `Sözleşme: ${r.ad}` : `Yeni sözleşme: ${adi(il)}`, [{ ad: "ad", etiket: "Ad", zorunlu: true, ipucu: "ör. 2026 hizmet sözleşmesi" }, { ad: "bas", etiket: "Başlangıç", t: "tarih" }, { ad: "bit", etiket: "Bitiş", t: "tarih" }, { ad: "uzama", etiket: "Otomatik uzar", t: "evet" }, { ad: "aciklama", etiket: "Not" }],
    { ad: r?.ad ?? "", bas: r?.baslangic ?? "", bit: r?.bitis ?? "", uzama: r?.otomatikUzama ? "1" : "0", aciklama: r?.aciklama ?? "" }, (d): Promise<unknown> => { const v = { ad: d.ad, baslangic: bosNull(d.bas), bitis: bosNull(d.bit), otomatik_uzama: evetMi(d.uzama), aciklama: bosNull(d.aciklama) }; return r ? api()["kayit:guncelle"]("taseron_sozlesme", r.id, v) : api()["kayit:ekle"]("taseron_sozlesme", { ...v, iliski_id: il.iliskiId }); });
}
async function sgkYukle(b: Baglam) {
  const il = await iliskiSec(b);
  if (!il) return;
  const l = await api()["taseron:sgkYukle"](il.taseronFirmaId);
  if (!l.length) return b.arac.ileti("Dosya seçilmedi.", "soluk");
  await b.arac.bilgi("SGK hizmet listesi", [bolum("", l.map((s) => cift(s.dosya, s.hata ?? `${s.donem}${s.belgeCesidi ? `, belge ${s.belgeCesidi}` : ""}, ${s.satir} sigortalı`, s.hata ? "hata" : "iyi")))]);
  const d = l.find((s) => s.donem)?.donem;
  if (d && d !== b.donem) b.donemSec(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
}
const sgkIslem = (b: Baglam): Islem[] => [{ ad: "SGK hizmet listesi yükle (PDF)", fn: "yeni", yazma: true, calis: () => sgkYukle(b) }];

export const taseron: Ekran = {
  baslik: "Taşeron Personel", firma: "tek", donem: "ay",
  sekmeler: [
    sekme<TaseronDonemOzeti & { donemAdi: string }>({
      ad: "Dönem özeti", anahtar: (r) => r.donemAdi + r.iliskiId, bos: "Taşeron yok. Taşeronlar sekmesinden ekleyin.",
      yukle: async (b) => ({ satirlar: (await Promise.all(donemleri(b).map(async (g) => (await api()["taseron:ozet"](b.firmaId!, g)).donemler.map((d) => ({ ...d, donemAdi: donemAdi(g) }))))).flat() }),
      kolonlar: [{ b: "Dönem", d: (r) => r.donemAdi }, { b: "Taşeron", d: (r) => r.taseron }, { b: "Kişi", d: (r) => r.kisi, t: "sayi" }, { b: "Gün", d: (r) => r.gun, t: "sayi", top: true }, { b: "Hesap matrahı", d: (r) => r.hesapMatrahKurus, t: "kurus", top: true }, { b: "Fatura no", d: (r) => r.fatura?.faturaNo }, { b: "Fatura matrahı", d: (r) => r.fatura?.matrahKurus, t: "kurus", top: true }, { b: "Durum", d: (r) => DURUM[r.durum], renk: (r) => (r.durum === "UYUMLU" ? "iyi" : r.durum === "FARKLI" ? "hata" : "uyari") }],
      islemler: (_r, _s, b) => [{ ad: "Puantaj Excel'i al", fn: "yeni", yazma: true, calis: () => puantajAl(b) }, { ad: "SGK hizmet listesi yükle (PDF)", yazma: true, calis: () => sgkYukle(b) }],
    }),
    sekme<TaseronFirmaSatiri>({
      ad: "Taşeronlar", anahtar: (r) => String(r.iliskiId), bos: "Bu firmada taşeron yok. F8 ile ekleyin.", yukle: async (b) => ({ satirlar: (await ozetAl(b)).iliskiler }),
      kolonlar: [{ b: "Taşeron", d: (r) => r.taseron }, { b: "Hizmet", d: (r) => r.hizmet }, { b: "Vergi no", d: (r) => r.vergiNo }, { b: "Başlangıç", d: (r) => r.baslangic, t: "tarih" }, { b: "Bitiş", d: (r) => r.bitis, t: "tarih" }, { b: "Fiyat sürümü", d: (r) => (r.aktifSurum ? tarihGoster(r.aktifSurum) : "tanımsız"), renk: (r) => (r.aktifSurum ? undefined : "hata") }, { b: "Yer", d: (r) => r.yerler.length, t: "sayi" }, { b: "Personel", d: (r) => r.personelSayisi, t: "sayi", top: true }, { b: "Aktif", d: (r) => r.aktif, t: "evet" }],
      ayrinti: (r) => [bolum("Çalışma yerleri", r.yerler.map((y) => cift(y.ad, `grup ${y.grup}`)))],
      islemler: (r, _s, b) => [{ ad: "Taşeron ekle", fn: "yeni", yazma: true, calis: () => taseronForm(b, null) }, ...(r ? [{ ad: `Düzenle: ${r.taseron}`, fn: "duzenle" as const, yazma: true, calis: () => taseronForm(b, r) }, { ad: "Çalışma yerleri", calis: () => b.arac.ac(yerler(r)) }, { ad: "Taşeron personeli", calis: () => b.arac.ac(kisiler(r)) }, silIslemi(b, "Taşeronu bu firmadan sil", `${adi(r)} silinsin mi? Puantaj, fatura ve fiyat sürümleri de silinir, geri alınamaz.`, () => api()["kayit:sil"]("taseron_iliski", r.iliskiId))] : [])],
    }),
    sekme<PuantajSatiri>({
      ad: "Puantaj", anahtar: (r) => String(r.id), bos: "Bu ay puantaj yok. F8 ile Excel'den alın.",
      yukle: async (b) => {
        const l = await donemHesaplari(b), satirlar = l.flatMap(({ il, h }) => h.satirlar.map((s) => ({ ...s, il }))), farkli = satirlar.filter((s) => s.excelTutarKurus !== null && s.excelTutarKurus !== s.toplamKurus).length;
        return { satirlar, uyarilar: l.flatMap(({ il, h }) => [...(h.satirlar.length && !h.surum ? [`${adi(il)}, ${donemAdi(h.bas)}: geçerli fiyat sürümü yok, tutar hesaplanamadı.`] : []), ...(h.hesap?.uyarilar ?? [])]), ozet: [["Kişi", String(new Set(satirlar.map((s) => s.personelId)).size)], ["Kişi-gün", String(satirlar.length)], ["Matrah", para(topla(l, (x) => x.h.hesap?.matrahKurus)), "vurgu"], ["Excel'den farklı", String(farkli), farkli ? "uyari" : "iyi"]] as Cift[] };
      },
      kolonlar: [{ b: "Kişi", d: (r) => r.ad }, { b: "Tarih", d: (r) => r.tarih, t: "tarih" }, { b: "Taşeron", d: (r) => r.il.taseron, g: 22 }, { b: "Yer", d: (r) => r.yer, g: 22 }, { b: "Giriş", d: (r) => r.giris }, { b: "Çıkış", d: (r) => r.cikis }, { b: "Mesai", d: (r) => r.hesapMesaiSaat || null, t: "sayi", top: true }, { b: "Gün ücreti", d: (r) => r.gunTutarKurus, t: "kurus", top: true }, { b: "Mesai ücreti", d: (r) => r.mesaiTutarKurus, t: "kurus", top: true }, { b: "Toplam", d: (r) => r.toplamKurus, t: "kurus", top: true, renk: () => "vurgu" }, { b: "Excel tutarı", d: (r) => r.excelTutarKurus, t: "kurus", renk: (r) => (r.excelTutarKurus !== null && r.excelTutarKurus !== r.toplamKurus ? "hata" : undefined) }],
      islemler: (r, _s, b) => [{ ad: "Puantaj Excel'i al", fn: "yeni", yazma: true, calis: () => puantajAl(b) }, { ad: "Elle satır ekle", yazma: true, calis: () => puantajForm(b, null) }, ...(r ? [{ ad: `Düzenle: ${r.ad} ${tarihGoster(r.tarih)}`, fn: "duzenle" as const, yazma: true, calis: () => puantajForm(b, r) }, silIslemi(b, "Satırı sil", `${r.ad}, ${tarihGoster(r.tarih)} silinsin mi?`, () => api()["kayit:sil"]("taseron_puantaj", r.id))] : [])],
    }),
    sekme<FaturaSatiri>({
      ad: "Faturalar", anahtar: (r) => `${r.il.iliskiId}-${r.h.bas}`, bos: "Taşeron yok.", yukle: async (b) => ({ satirlar: await donemHesaplari(b) }), sabit: 2,
      kolonlar: [{ b: "Taşeron", d: (r) => adi(r.il) }, { b: "Dönem", d: (r) => donemAdi(r.h.bas) }, { b: "Hesap matrah", d: (r) => r.h.hesap?.matrahKurus, t: "kurus", top: true }, { b: "Hesap ödenecek", d: (r) => r.h.hesap?.odenecekKurus, t: "kurus", top: true }, { b: "Fatura no", d: (r) => r.h.fatura?.faturaNo }, { b: "Tarih", d: (r) => r.h.fatura?.tarih, t: "tarih" }, { b: "Fatura matrah", d: (r) => r.h.fatura?.matrahKurus, t: "kurus", top: true }, { b: "Fatura ödenecek", d: (r) => r.h.fatura?.odenecekKurus, t: "kurus", top: true }, { b: "Matrah farkı", d: (r) => r.h.fark?.matrahKurus, t: "kurus", renk: (r) => (r.h.fark?.matrahKurus ? "hata" : "iyi") }, { b: "Durum", d: farkMetni, renk: (r) => ({ uyumlu: "iyi", farklı: "hata" } as Record<string, Renk>)[farkMetni(r)] ?? "uyari" }],
      ayrinti: (r) => { const h = r.h.hesap, f = r.h.fatura, x = r.h.fark, s = (e: string, k: "matrahKurus" | "kdvKurus" | "tevkifatKurus" | "odenecekKurus") => cift(e, `${para(h?.[k]) || "yok"}  /  ${para(f?.[k]) || "yok"}${x?.[k] ? `  fark ${para(x[k])}` : ""}`, x ? (x[k] ? "hata" : "iyi") : undefined); return [bolum("Hesap / fatura", [s("Matrah", "matrahKurus"), s("KDV", "kdvKurus"), s("Tevkifat", "tevkifatKurus"), s("Ödenecek", "odenecekKurus")]), ...(h ? [bolum("Kişiler", h.satirlar.map((k) => cift(k.ad, `${k.gun} gün  ${para(k.toplamKurus)}`)))] : [])]; },
      islemler: (r, _s, b) => (r ? [
        { ad: "Faturayı PDF'den oku", fn: "yeni", yazma: true, calis: () => faturaPdf(b, r) }, { ad: r.h.fatura ? "Faturayı düzenle" : "Faturayı elle gir", fn: "duzenle", yazma: true, calis: () => faturaForm(b, r) },
        ...(r.h.hesap && !r.h.fatura ? [{ ad: "Hesaplanan tutarlarla doldurup gir", yazma: true, calis: () => faturaForm(b, r, { matrah: para(r.h.hesap!.matrahKurus), kdv: para(r.h.hesap!.kdvKurus), tevkifat: para(r.h.hesap!.tevkifatKurus), odenecek: para(r.h.hesap!.odenecekKurus) }) }] : []),
        ...(r.h.fatura ? [silIslemi(b, "Faturayı sil", `${r.h.fatura.faturaNo ?? "Fatura"} silinsin mi?`, () => api()["taseron:faturaSil"](r.h.fatura!.id))] : []),
      ] : []),
    }),
    sekme<TaseronSgkMutabakatSatiri & { taseron: string }>({
      ad: "SGK mutabakatı", anahtar: (r) => `${r.taseron}-${r.ad}-${r.tc}`, bos: "Bu ay puantaj ve SGK listesi yok. F8 ile listeyi yükleyin.",
      yukle: async (b) => { const l = await Promise.all((await ozetAl(b)).iliskiler.filter((x) => x.aktif).map(async (il) => ({ il, v: await api()["taseron:sgkMutabakat"](il.iliskiId, b.donem) }))); const fark = topla(l, (x) => x.v.ozet.fark + x.v.ozet.puantajdaSgkYok); return { satirlar: l.flatMap(({ il, v }) => v.satirlar.map((s) => ({ ...s, taseron: adi(il) }))), uyarilar: l.filter((x) => !x.v.listeler.length).map((x) => `${adi(x.il)}: bu ayın SGK listesi yüklenmedi.`), ozet: [["Uyumlu", String(topla(l, (x) => x.v.ozet.uyumlu)), "iyi"], ["Farklı / eksik", String(fark), fark ? "hata" : "iyi"], ["0 gün", String(topla(l, (x) => x.v.ozet.sifirGun))]] }; },
      kolonlar: [{ b: "Kişi", d: (r) => r.ad }, { b: "TC", d: (r) => r.tc }, { b: "Taşeron", d: (r) => r.taseron, g: 28 }, { b: "Puantaj günü", d: (r) => r.puantajGun, t: "sayi", top: true }, { b: "SGK günü", d: (r) => r.sgkPrimGun, t: "sayi", top: true }, { b: "Fark", d: (r) => r.fark, t: "sayi", renk: (r) => (r.fark ? "hata" : undefined) }, { b: "SGK ücreti", d: (r) => r.sgkUcretKurus, t: "kurus", top: true }, { b: "Belge", d: (r) => r.belge }, { b: "Durum", d: (r) => SGK[r.durum][0], renk: (r) => SGK[r.durum][1] }],
      islemler: (_r, _s, b) => sgkIslem(b),
    }),
    sekme<SurumSatiri>({
      ad: "Fiyat sürümleri", anahtar: (r) => String(r.id), bos: "Fiyat sürümü yok; puantaj hesaplanamaz. F8 ile ekleyin.",
      yukle: async (b) => { const o = await ozetAl(b); return { satirlar: o.surumler.flatMap((s) => { const il = o.iliskiler.find((x) => x.iliskiId === s.iliskiId); return il ? [{ ...s, il, son: !o.surumler.some((x) => x.iliskiId === s.iliskiId && x.gecerliFrom > s.gecerliFrom) }] : []; }) }; },
      kolonlar: [{ b: "Taşeron", d: (r) => adi(r.il) }, { b: "Geçerli", d: (r) => r.gecerliFrom, t: "tarih" }, { b: "En güncel", d: (r) => r.son, t: "evet", renk: () => "iyi" }, { b: "Birim", d: (r) => BIRIM.find((x) => x.deger === r.parametre.hesapBirimi)?.etiket }, { b: "Fiyatlar", d: (r) => fiyatMetni(r.parametre), g: 44 }, { b: "Mesai/saat", d: (r) => (r.parametre.mesai.acik ? r.parametre.mesai.saatUcretiKurus : null), t: "kurus" }, { b: "KDV", d: (r) => `%${sayi(r.parametre.kdvOrani)}` }, { b: "Tevkifat", d: (r) => (r.parametre.tevkifat ? `${r.parametre.tevkifat.pay}/${r.parametre.tevkifat.payda}` : "yok") }, { b: "Not", d: (r) => r.aciklama, g: 40 }],
      islemler: (r, _s, b) => [{ ad: "Yeni fiyat sürümü", fn: "yeni", yazma: true, calis: () => surumForm(b, null) }, ...(r ? [{ ad: `Düzenle: ${tarihGoster(r.gecerliFrom)}`, fn: "duzenle" as const, yazma: true, calis: () => surumForm(b, r) }, silIslemi(b, "Sürümü sil", `${tarihGoster(r.gecerliFrom)} tarihli fiyat sürümü silinsin mi?`, () => api()["taseron:surumSil"](r.id))] : [])],
    }),
    sekme<SozlesmeSatiri>({
      ad: "Sözleşmeler", anahtar: (r) => String(r.id), bos: "Sözleşme yok. F8 ile ekleyin.",
      yukle: async (b) => { const o = await ozetAl(b); return { satirlar: o.sozlesmeler.flatMap((s) => { const il = o.iliskiler.find((x) => x.iliskiId === s.iliskiId); return il ? [{ ...s, il }] : []; }) }; },
      kolonlar: [{ b: "Sözleşme", d: (r) => r.ad, g: 40 }, { b: "Taşeron", d: (r) => adi(r.il) }, { b: "Başlangıç", d: (r) => r.baslangic, t: "tarih" }, { b: "Bitiş", d: (r) => r.bitis, t: "tarih" }, { b: "Kalan gün", d: (r) => r.kalanGun, t: "sayi", renk: (r) => (r.kalanGun === null ? undefined : r.kalanGun < 0 ? "hata" : r.kalanGun <= 30 ? "uyari" : "iyi") }, { b: "Otomatik uzar", d: (r) => r.otomatikUzama, t: "evet" }, { b: "Dosya", d: (r) => r.dosyaYolu?.split(/[\\/]/).pop(), g: 40 }, { b: "Not", d: (r) => r.aciklama, g: 40 }],
      islemler: (r, _s, b) => [{ ad: "Yeni sözleşme", fn: "yeni", yazma: true, calis: () => sozlesmeForm(b, null) }, ...(r ? [
        { ad: `Düzenle: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => sozlesmeForm(b, r) }, ...(kullaniciIzinleri() === null ? [{ ad: "Sözleşme dosyasını seç", yazma: true, calis: async () => { const y = await api()["taseron:sozlesmeDosyaSec"](); if (!y) return b.arac.ileti("Dosya seçilmedi.", "soluk"); await api()["kayit:guncelle"]("taseron_sozlesme", r.id, { dosya_yolu: y }); b.arac.ileti("Dosya bağlandı.", "iyi"); } }] : []),
        ...(r.dosyaYolu && kullaniciIzinleri() === null ? [{ ad: "Sözleşme dosyasını aç", calis: () => api()["taseron:dosyaAc"](r.dosyaYolu!) }] : []), silIslemi(b, "Sözleşmeyi sil", `${r.ad} silinsin mi?`, () => api()["kayit:sil"]("taseron_sozlesme", r.id)),
      ] : [])],
    }),
  ],
};

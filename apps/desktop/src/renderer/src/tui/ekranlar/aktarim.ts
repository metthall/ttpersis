/** Excel aktarımı, Zirve aktarımı, Zirve karşılaştırma, PDKS dosyası ve mesai Excel'i. */
import { ICE_TURLERI, otomatikEslestir, turTanimi, type TurTanimi } from "@bordro/db/ice-alanlar";
import { pdksAlanlari, pdksOtomatikEslestir, pdksZorunluEksikler } from "@bordro/db/pdks-alanlar";
import type { AktarimKisi, AktarimOnizleme, IceDenetim, IceEslesme, IceSablon, IceSatir, IceSecim, IceTur, KarsilastirmaAyi, KarsilastirmaOzeti, MesaiExcelOnizlemeSatiri, PdksBicim, PdksEslesme, PdksEslesmeyenLokasyon, PdksKadroOnerisi, PdksOnizleme, RaporTablosu, ZirveEslesme, ZirveSablon } from "@bordro/db/tipler";
import { ZIRVE_AKTARIM_ALANLARI, ZIRVE_KARSILASTIRMA_ALANLARI, zirveZorunluEksikler, type ZirveAlanTanimi } from "@bordro/db/zirve-alanlar";
import { tarihGoster } from "@/lib/dogrulama";
import type { IceDosyaOzeti, MesaiExcelDosyaOzeti, MesaiExcelEslesme, PdksExcelDosyaOzeti, ZirveExcelDosyaOzeti } from "../../../../shared/api";
import { firmaIste, sekme, type Baglam, type Cift, type Ekran, type Islem, type Kolon, type Renk, type Secenek } from "../tipler";
import { dosyaSec, eslesmeSekmesi, onbellek, secim, type EslesenAlan, type Oturum } from "./aktarimOrtak";
import { api, bolum, cift, dosya, onayla, para, personelSecenekleri } from "./ortak";

const DURUM_RENK: Record<string, Renk> = { YENİ: "iyi", "YENİDEN İŞE GİRİŞ": "vurgu", GÜNCELLE: "uyari", AYNI: "soluk", HATA: "hata" };
const sayac = <R extends { durum: string }>(l: R[]): Cift[] => [...new Set(l.map((r) => r.durum))].map((d) => [d, String(l.filter((r) => r.durum === d).length), DURUM_RENK[d]]);
const lokListesi = async (): Promise<Secenek[]> => (await api()["kayit:liste"]("lokasyon", {}, ["kod"])).map((l) => ({ deger: l.kod, etiket: `${l.kod} ${l.ad}` }));
const subeListesi = async (firmaId: number): Promise<Secenek[]> => (await api()["kayit:liste"]("sube", { firma_id: firmaId }, ["kod"])).map((s) => ({ deger: s.kod, etiket: `${s.kod} ${s.ad}` }));
const YEDEK = "Aktarımdan önce veritabanı yedeği otomatik alınır.";

// ── Her düzendeki Excel ──
async function iceAc(b: Baglam, t: TurTanimi) {
  const tur = t.tur as IceTur;
  const firmaGerekli = tur === "sube" || tur === "lokasyon";
  if (firmaGerekli && !b.firmaId) { const b2 = await firmaIste(b); if (!b2) return; b = b2; }
  const yol = await dosyaSec(b);
  if (!yol) return;
  const f = b.firmaId;
  const [d, sube, lokasyon, odeme, kesinti] = await Promise.all([api()["ice:oku"](yol), f ? subeListesi(f) : [], lokListesi(), api()["kayit:liste"]("odeme_tanimi", {}, ["sira"]), api()["kayit:liste"]("kesinti_tanimi", {}, ["sira"])]);
  const listeler: Record<string, Secenek[]> = { sube, lokasyon, kalem: [...new Set([...odeme, ...kesinti].filter((x) => x.firma_id === null || x.firma_id === f).map((x) => x.ad))].map((a) => ({ deger: a, etiket: a })) };
  const oneri = (x: IceDosyaOzeti) => { const e = otomatikEslestir(tur, x.basliklar); if (tur === "personel" && !e.sube && sube.length === 1) e.sube = { sabit: sube[0]!.deger }; return e as PdksEslesme; };
  const o: Oturum<IceDosyaOzeti> = { yol, d, es: oneri(d), kaynakId: null };
  const ayar = { guncelle: true, asgari: false, adla: false, satirFirma: {} as Record<number, number> };
  const satirdan = (x: Baglam) => tur !== "kisi" && !firmaGerekli && !x.firmaId;
  const girdi = (x: Baglam): IceSecim => ({ tur, eslesme: o.es as IceEslesme, guncelle: ayar.guncelle, bosUcreteAsgari: tur === "personel" && ayar.asgari, lokasyonKaynakId: tur === "personel" ? o.kaynakId : null, adlaEslestir: satirdan(x) ? ayar.adla : undefined, satirFirma: satirdan(x) && Object.keys(ayar.satirFirma).length ? ayar.satirFirma : undefined });
  const denetim = onbellek<IceDenetim>((x) => JSON.stringify([x.firmaId, o.d.anahtar, girdi(x)]), (x) => api()["ice:denetle"](x.firmaId, o.d.anahtar, girdi(x)));
  const s = secim<IceSatir>((r) => String(r.id), (r) => ["YENİ", "GÜNCELLE", "YENİDEN İŞE GİRİŞ"].includes(r.durum));
  const alanAdi = (a: string) => t.alanlar.find((x) => x.alan === a)?.ad ?? a;
  const acKapa = (ad: string, k: "guncelle" | "asgari" | "adla"): Islem => ({ ad: `${ad}: ${ayar[k] ? "AÇIK (kapat)" : "KAPALI (aç)"}`, calis: () => { ayar[k] = !ayar[k]; return true; } });
  const secenekIslemleri = (x: Baglam): Islem[] => [
    ...(["sube", "lokasyon", "kisi", "personel"].includes(tur) ? [acKapa("Var olan kayıtları güncelle", "guncelle")] : []),
    ...(tur === "personel" ? [acKapa("Ücreti boş yeni kartlara asgari ücret öner", "asgari")] : []),
    ...(satirdan(x) ? [acKapa("Firmayı şube ya da firma adından da bul", "adla")] : []),
  ];
  b.arac.ileti(`${o.d.satirSayisi} satır okundu.`, "iyi");
  b.arac.ac({
    baslik: `Excel: ${t.ad}`, firma: firmaGerekli ? "tek" : "hepsi",
    sekmeler: [
      eslesmeSekmesi<IceDosyaOzeti>({
        o, oneri, oku: (y, sy, n) => api()["ice:oku"](y, sy, n), kaynak: tur === "personel" ? "Zirve" : undefined, eksik: () => [], sifirla: () => { s.sifirla(); ayar.satirFirma = {}; denetim.sil(); },
        alanlar: () => t.alanlar.map((a): EslesenAlan => ({ alan: a.alan, ad: a.ad, grup: a.grup, zorunlu: a.zorunlu, aciklama: a.aciklama, sabit: listeler[a.alan]?.length ? listeler[a.alan] : a.secenekler?.map((x) => ({ deger: x.deger, etiket: x.deger })) ?? "serbest" })),
        sablon: { liste: async () => (await api()["ice:eslesmeler"]()).filter((x) => x.tur === tur), kaydet: (x) => api()["ice:eslesmeKaydet"]({ ...x, tur, eslesme: x.eslesme as IceSablon["eslesme"] }), sil: (ad) => api()["ice:eslesmeSil"](tur, ad) },
        sayilar: async (x) => { const v = await denetim.al(x); if (v.genelHatalar.length) throw new Error(v.genelHatalar.join(" ")); return new Map(v.alanlar.map((a) => [a.alan, a])); },
        islemler: secenekIslemleri,
      }),
      sekme<IceSatir>({
        ad: "2. Önizleme ve aktarma", anahtar: (r) => String(r.id), bos: "Aktarılacak satır yok. Sütun eşleştirmesini kontrol edin.",
        yukle: async (x) => { const v = await denetim.al(x); const n = v.satirlar.filter(s.secili).length; return { satirlar: v.satirlar, ek: v, uyarilar: [...v.genelHatalar, ...(n ? [`${n} kayıt aktarılacak. Enter satırı alır ya da çıkarır, F8 aktarır.`] : [])], ozet: [["Aktarılacak", String(n), n ? "iyi" : "uyari"], ...sayac(v.satirlar)] }; },
        sabit: 3,
        kolonlar: (_e, l) => [s.kolon, { b: "Durum", d: (r) => r.durum, renk: (r) => DURUM_RENK[r.durum] }, { b: "Kayıt", d: (r) => r.kisi }, { b: tur === "sube" || tur === "lokasyon" ? "Kod" : "TC", d: (r) => r.tc || r.degerler.kod }, ...(l.some((r) => r.firma || r.firmaAdaylari) ? [{ b: "Firma", d: (r) => r.firma ?? (r.firmaAdaylari ? "seçin (F4)" : ""), renk: (r) => (r.firma ? undefined : "hata") } satisfies Kolon<IceSatir>] : []), { b: "Excel satırı", d: (r) => r.satirlar.join(", "), g: 12 }, { b: "Yapılacak", d: (r) => r.ozet, g: 60 }, { b: "Hata / uyarı", d: (r) => [...r.hatalar, ...r.uyarilar].join("; "), g: 90, renk: (r) => (r.hatalar.length ? "hata" : "uyari") }],
        ayrinti: (r) => [...(r.hatalar.length ? [bolum("Hatalar", r.hatalar.map((x) => cift("!", x, "hata")))] : []), ...(r.uyarilar.length ? [bolum("Uyarılar", r.uyarilar.map((x) => cift("!", x, "uyari")))] : []), bolum("Yapılacak", [cift("", r.ozet)]), bolum("Değerler", Object.entries(r.degerler).filter(([, v]) => v).map(([k, v]) => cift(alanAdi(k), v)))],
        ac: s.ac,
        islemler: (_r, l, x, ek) => {
          const v = ek as IceDenetim;
          const al = v.genelHatalar.length ? [] : v.satirlar.filter(s.secili);
          const aday = l.filter((r) => r.firmaAdaylari?.length);
          const yeniden = al.filter((r) => r.durum === "YENİDEN İŞE GİRİŞ").length, asgari = al.filter((r) => r.asgariUygulandi).length;
          return [
            ...(al.length ? [{ ad: `Aktar (${al.length} kayıt)`, fn: "yeni" as const, yazma: true, calis: async () => { const tamam = await onayla(x, `${al.length} kayıt aktarılsın mı?`, () => api()["ice:uygula"](x.firmaId, o.d.anahtar, girdi(x), al.map((r) => r.id)), (r: { eklenen: number; yenidenGiris?: number; guncellenen: number; atlanan: number }) => `${r.eklenen} yeni, ${r.guncellenen} güncellendi${r.yenidenGiris ? `, ${r.yenidenGiris} yeniden işe giriş` : ""}${r.atlanan ? `, ${r.atlanan} atlandı` : ""}.`, { aciklama: `${yeniden ? `${yeniden} kişinin önceki dönemi korunup yeni dönem açılır. ` : ""}${asgari ? `${asgari} yeni karta asgari ücret yazılır. ` : ""}${YEDEK}` }); if (tamam) denetim.sil(); return tamam; } }] : []),
            ...(aday.length ? [{ ad: `Firma seç (${aday.length} satır)`, fn: "duzenle" as const, calis: async () => { const k = await x.arac.sec("Firma", aday[0]!.firmaAdaylari!.map((a) => ({ deger: String(a.id), etiket: a.kod }))); if (!k) return false; ayar.satirFirma = { ...ayar.satirFirma, ...Object.fromEntries(aday.flatMap((r) => (r.firmaAdaylari!.some((a) => a.id === Number(k)) ? [[r.satirlar[0]!, Number(k)]] : []))) }; return true; } }] : []),
            ...s.islemler(l), ...secenekIslemleri(x), { ad: "Yeniden denetle", calis: () => { denetim.sil(); return true; } },
          ];
        },
      }),
    ],
  });
}
export const iceaktar: Ekran = {
  baslik: "Excel Aktarımı", firma: "hepsi",
  sekmeler: [sekme<TurTanimi>({
    ad: "Ne aktarılacak?", anahtar: (r) => r.tur, yukle: async () => ({ satirlar: [...ICE_TURLERI], ozet: [["Adımlar", "Enter ile dosya seç, sütunları eşleştir, önizle, aktar"]] }),
    kolonlar: [{ b: "Tür", d: (r) => r.ad, g: 40 }, { b: "Açıklama", d: (r) => r.aciklama, g: 110 }],
    ayrinti: (r) => [bolum("Alanlar", turTanimi(r.tur).alanlar.map((a) => cift(a.ad, a.zorunlu === true ? "zorunlu" : a.zorunlu ? "yeni kayıtta zorunlu" : "", a.zorunlu === true ? "uyari" : "soluk")))],
    ac: (r, b) => iceAc(b, r),
    islemler: (r, _s, b) => (r ? [{ ad: `Excel seç: ${r.ad}`, fn: "yeni", calis: () => iceAc(b, r) }, { ad: "Boş şablon indir", calis: () => dosya(b, () => api()["ice:sablonBos"](r.tur as IceTur)) }] : []),
  })],
};

// ── Zirve ──
const zirveSablon = (tur: ZirveSablon["tur"]) => ({ liste: async () => (await api()["aktarim:eslesmeler"]()).filter((x) => x.tur === tur), kaydet: (x: Pick<ZirveSablon, "ad" | "baslikSatiri"> & { eslesme: unknown }) => api()["aktarim:eslesmeKaydet"]({ ad: x.ad, baslikSatiri: x.baslikSatiri, tur, eslesme: x.eslesme as ZirveSablon["eslesme"] }), sil: (ad: string) => api()["aktarim:eslesmeSil"](tur, ad) });
const zirveAlan = (l: readonly ZirveAlanTanimi[], listeler: Record<string, Secenek[]> = {}) => l.map((a): EslesenAlan => ({ alan: a.alan, ad: a.ad, grup: a.grup, zorunlu: a.zorunlu, aciklama: a.aciklama, sabit: !a.sabitOlur ? undefined : listeler[a.alan]?.length ? listeler[a.alan] : a.sabitSecenekler?.map((x) => ({ deger: x, etiket: x })) ?? "serbest" }));
const yuzde = (o: string) => `%${Number(o) * 100}`;
async function zirveAc(b: Baglam) {
  const yol = await dosyaSec(b);
  if (!yol) return;
  const [d, sube_kod, lokasyon] = await Promise.all([api()["aktarim:dosyaOku"](yol), subeListesi(b.firmaId!), lokListesi()]);
  const oneri = (x: ZirveExcelDosyaOzeti): PdksEslesme => ({ ...x.oneri, ...(!x.oneri.sube_kod && sube_kod.length === 1 ? { sube_kod: { sabit: sube_kod[0]!.deger } } : {}) });
  const o: Oturum<ZirveExcelDosyaOzeti> = { yol, d, es: oneri(d), kaynakId: null };
  let bas = "", cikanlar = false;
  const eksik = () => zirveZorunluEksikler("aktarim", o.es as ZirveEslesme);
  const oniz = onbellek<AktarimOnizleme>((x) => JSON.stringify([x.firmaId, o.d.sayfa, o.d.baslikSatiri, o.es, o.kaynakId, bas]), (x) => api()["aktarim:onizle"](x.firmaId!, yol, bas || undefined, { sayfa: o.d.sayfa, baslikSatiri: o.d.baslikSatiri, eslesme: o.es as ZirveEslesme, lokasyonKaynakId: o.kaynakId }));
  let bas0 = "";
  const kaldi = (p: AktarimKisi) => !p.isten_cikis || p.isten_cikis.slice(0, 7) >= bas0;
  const anahtar = (p: AktarimKisi) => `${p.tc_kimlik_no}:${p.sube_kod}`;
  const s = secim<AktarimKisi>(anahtar, () => true, (p) => p.durum !== "AYNI" && kaldi(p));
  const al = async (x: Baglam) => { if (eksik().length) return null; const v = await oniz.al(x); bas0 = v.baslangic; return v; };
  b.arac.ileti(`${o.d.satirSayisi} satır okundu.`, "iyi");
  b.arac.ac({
    baslik: "Zirve Aktarımı", firma: "tek",
    sekmeler: [
      eslesmeSekmesi<ZirveExcelDosyaOzeti>({ o, oneri, eksik, oku: (y, sy, n) => api()["aktarim:dosyaOku"](y, sy, n), kaynak: "Zirve", alanlar: () => zirveAlan(ZIRVE_AKTARIM_ALANLARI, { sube_kod, lokasyon }), sablon: zirveSablon("aktarim"), sifirla: () => { bas = ""; s.sifirla(); oniz.sil(); } }),
      sekme<AktarimKisi>({
        ad: "2. Personel ve aktarma", anahtar, sabit: 3, bos: "Önizleme için önce zorunlu sütunları eşleştirin.",
        yukle: async (x) => {
          const v = await al(x);
          if (!v) return { satirlar: [], uyarilar: [`Eksik: ${eksik().join(", ")}`] };
          const n = v.personeller.filter(s.secili).length;
          return { satirlar: v.personeller.filter((p) => cikanlar || kaldi(p)), ek: v, ozet: [["Başlangıç ayı", v.baslangic, "vurgu"], ["Dönemler", `${v.donemler[0]} - ${v.sonDonem}`], ["Aktarılacak", String(n), n ? "iyi" : "uyari"], ...sayac(v.personeller)], uyarilar: [...v.uyarilar, "Enter satırı alır ya da çıkarır, F8 aktarır."] };
        },
        kolonlar: [s.kolon, { b: "Durum", d: (r) => r.durum, renk: (r) => DURUM_RENK[r.durum] }, { b: "Ad Soyad", d: (r) => `${r.ad} ${r.soyad}` }, { b: "TC", d: (r) => r.tc_kimlik_no }, { b: "Şube", d: (r) => r.sube_kod }, { b: "Lokasyon", d: (r) => r.lokasyon_ad ?? r.lokasyon_kod, g: 24 }, { b: "Departman", d: (r) => r.departman, g: 22 }, { b: "Grup", d: (r) => r.grup }, { b: "Ücret", d: (r) => r.ucret_kurus, t: "kurus" }, { b: "Giriş", d: (r) => r.ise_giris, t: "tarih" }, { b: "Çıkış", d: (r) => r.isten_cikis, t: "tarih" }, { b: "Son ay", d: (r) => r.son_donem }, { b: "Devir GV", d: (r) => r.aktarim_devir_kurus, t: "kurus" }, { b: "Devir A.Ü.", d: (r) => r.aktarim_au_devir_kurus, t: "kurus" }, { b: "Değişecek / not", d: (r) => [...r.farklar, ...r.uyarilar].join(", "), g: 90 }],
        ac: s.ac,
        islemler: (_r, l, x, ek) => {
          const v = ek as AktarimOnizleme | undefined;
          const secilen = v?.personeller.filter(s.secili) ?? [];
          return [
            ...(secilen.length ? [{ ad: `Aktar (${secilen.length} personel)`, fn: "yeni" as const, yazma: true, calis: async () => { const t = await onayla(x, `${secilen.length} personel aktarılsın mı?`, () => api()["aktarim:uygula"](x.firmaId!, v!.baslangic, v!.subeler, secilen), (r: { eklenen: number; guncellenen: number; subeEklenen: number }) => `${r.eklenen} yeni, ${r.guncellenen} güncellendi${r.subeEklenen ? `, ${r.subeEklenen} şube eklendi` : ""}.`, { aciklama: `${x.firma?.unvan} firmasına yazılır. Başlangıç ayı ${v!.baslangic}. Eşleştirilen alanlar Zirve'ye göre güncellenir; ad, soyad ve iletişim alanları korunur. ${YEDEK}` }); if (t) oniz.sil(); return t; } }] : []),
            ...s.islemler(l),
            { ad: "Başlangıç ayını değiştir", fn: "duzenle", calis: async () => { const d2 = await x.arac.form("Başlangıç ayı", [{ ad: "a", etiket: "Programa geçilecek ilk ay", t: "ay", zorunlu: true }], { a: v?.baslangic ?? "" }, { aciklama: "Devir matrahı bu aydan önceki son Excel satırından alınır; Ocak ise 0'dır." }); if (!d2) return false; bas = d2.a!; return true; } },
            { ad: `Başlangıçtan önce çıkanlar: ${cikanlar ? "GÖRÜNÜYOR (gizle)" : "GİZLİ (göster)"}`, calis: () => { cikanlar = !cikanlar; return true; } },
          ];
        },
      }),
      sekme<AktarimOnizleme["subeler"][number]>({
        ad: "Şubeler", anahtar: (r) => r.kod, bos: "Önce zorunlu sütunları eşleştirin.", yukle: async (x) => ({ satirlar: (await al(x))?.subeler ?? [] }),
        kolonlar: [{ b: "Kod", d: (r) => r.kod }, { b: "Ad", d: (r) => r.ad ?? `Şube ${r.kod}` }, { b: "Kişi", d: (r) => r.personelSayisi, t: "sayi", top: true }, { b: "Karttaki istisna", d: (r) => (r.mevcutOran ? yuzde(r.mevcutOran) : "") }, { b: "Dosyadaki istisna", d: (r) => yuzde(r.isveren_istisna_orani) }, { b: "Yapılacak", d: (r) => (!r.subeId ? "yeni şube açılır" : r.oranTespit && r.mevcutOran && r.mevcutOran !== r.isveren_istisna_orani ? "istisna oranı güncellenir" : "değişmez"), renk: (r) => (!r.subeId ? "iyi" : r.oranTespit && r.mevcutOran && r.mevcutOran !== r.isveren_istisna_orani ? "uyari" : "soluk") }],
      }),
    ],
  });
}
const adimEkrani = (baslik: string, adimlar: string[], ac: (b: Baglam) => unknown, ekIslem: (b: Baglam) => Islem[] = () => []): Ekran => ({
  baslik, firma: "tek",
  sekmeler: [sekme<[string, string]>({ ad: "Başlangıç", anahtar: (r) => r[0], yukle: async () => ({ satirlar: adimlar.map((a, i): [string, string] => [String(i + 1), a]), uyarilar: ["Enter ya da F8 ile Excel dosyasını seçin."] }), kolonlar: [{ b: "Adım", d: (r) => r[0] }, { b: "Ne yapılır", d: (r) => r[1], g: 120 }], ac: (_r, b) => ac(b), islemler: (_r, _s, b) => [{ ad: "Excel dosyası seç", fn: "yeni", calis: () => ac(b) }, ...ekIslem(b)] })],
});
export const aktarim = adimEkrani("Zirve Aktarımı", ["Zirve'den alınan bordro Excel'ini seçin.", "Sütunlar otomatik önerilir; gerekirse değiştirin ya da kayıtlı eşleştirme uygulayın.", "Personel kartları, şubeler ve devreden matrahlar önizlenir.", "Seçilenler F8 ile yazılır; öncesinde yedek alınır."], zirveAc);

type KSatir = RaporTablosu["satirlar"][number] & { __i?: number };
const SUZ: Record<string, (r: KSatir) => boolean> = { "Farklı olanlar": (r) => r.durum !== "AYNI", "İşveren istisnası farkı": (r) => Number(r.f_isverenIstisna ?? 0) !== 0, "Yalnız Zirve'de": (r) => r.durum === "YALNIZ ZİRVE", "Yalnız programda": (r) => r.durum === "YALNIZ PROGRAM", "Tümü": () => true };
async function karsilastirAc(b: Baglam) {
  const yol = await dosyaSec(b);
  if (!yol) return;
  const d = await api()["zirve:dosyaOku"](yol);
  const oneri = (x: ZirveExcelDosyaOzeti): PdksEslesme => x.oneri;
  const o: Oturum<ZirveExcelDosyaOzeti> = { yol, d, es: oneri(d), kaynakId: null };
  const a = { bas: "", son: "", tol: 100, suz: "Farklı olanlar" };
  const eksik = () => zirveZorunluEksikler("karsilastirma", o.es as ZirveEslesme);
  const okunan = onbellek(() => JSON.stringify([o.d.sayfa, o.d.baslikSatiri, o.es]), () => api()["zirve:oku"](yol, { sayfa: o.d.sayfa, baslikSatiri: o.d.baslikSatiri, eslesme: o.es as ZirveEslesme }));
  const sonuc = onbellek((x) => JSON.stringify([x.firmaId, o.d.sayfa, o.d.baslikSatiri, o.es, a.bas, a.son, a.tol]), async (x) => {
    const z = await okunan.al(x);
    const bas = z.donemler.includes(a.bas) ? a.bas : z.donemler[0]!, son = z.donemler.includes(a.son) ? a.son : z.donemler[z.donemler.length - 1]!;
    return { z, bas, son, v: await api()["zirve:karsilastir"](x.firmaId!, z.anahtar, { bas, son, toleransKurus: a.tol }) };
  });
  type S = Awaited<ReturnType<typeof sonuc.al>>;
  const al = async (x: Baglam): Promise<S | null> => (eksik().length ? null : sonuc.al(x));
  const eksikYaz = () => ({ satirlar: [], uyarilar: [`Eksik: ${eksik().join(", ")}`] });
  const TUR = { para: "tutar", sayi: "sayi", tarih: "tarih", metin: "metin" } as const;
  const islem = (x: Baglam, k: S | null): Islem[] => (!k ? [] : [
    { ad: "Dönem aralığı ve tolerans", fn: "duzenle", calis: async () => { const f = await x.arac.form("Karşılaştırma", [{ ad: "bas", etiket: "Başlangıç", t: "secim", secenekler: k.z.donemler }, { ad: "son", etiket: "Bitiş", t: "secim", secenekler: k.z.donemler, denetle: (y, t) => (y < t.bas! ? "Bitiş, başlangıçtan önce olamaz" : null) }, { ad: "tol", etiket: "Fark sayılmayan tutar", t: "secim", secenekler: [{ deger: "0", etiket: "yok (kuruşu kuruşuna)" }, { deger: "100", etiket: "1 TL" }, { deger: "500", etiket: "5 TL" }] }], { bas: k.bas, son: k.son, tol: String(a.tol) }); if (!f) return false; Object.assign(a, { bas: f.bas, son: f.son, tol: Number(f.tol) }); return true; } },
    { ad: "Excel'e aktar", calis: () => dosya(x, () => api()["rapor:excel"](x.firmaId, k.v.tablo)) },
    ...(k.z.puantajli ? [{ ad: "Zirve puantajını programa aktar", yazma: true, calis: async () => {
      const donemler = k.z.donemler.filter((y) => y >= k.bas && y <= k.son);
      if (!(await x.arac.onay(`${donemler.length} ayın puantajı (${k.bas} - ${k.son}) programa yazılsın mı?`, { aciklama: `Bu ayların gün, mesai, ödeme ve kesinti değerleri Zirve'dekiyle değişir. Kilitli aylar atlanır. ${YEDEK}`, tehlike: true }))) return false;
      const r = await api()["zirve:puantajAktar"](x.firmaId!, k.z.anahtar, donemler);
      sonuc.sil();
      await x.arac.bilgi("Puantaj aktarımı", [bolum("Aylar", r.aylar.map((y) => cift(y.donem, `${y.aktarilan} aktarıldı, ${y.atlanan} atlandı  ${y.durum}`))), ...(r.uyarilar.length ? [bolum("Uyarılar", r.uyarilar.map((u) => cift("!", u, "uyari")))] : [])]);
      return true;
    } }] : []),
  ]);
  b.arac.ileti(`${o.d.satirSayisi} satır okundu.`, "iyi");
  b.arac.ac({
    baslik: "Zirve Karşılaştırma", firma: "tek",
    sekmeler: [
      eslesmeSekmesi<ZirveExcelDosyaOzeti>({ o, oneri, eksik, oku: (y, sy, n) => api()["zirve:dosyaOku"](y, sy, n), alanlar: () => zirveAlan(ZIRVE_KARSILASTIRMA_ALANLARI), sablon: zirveSablon("karsilastirma"), sonraki: "Eşleştirme tamam. Ctrl → ile farklara geçin.", sifirla: () => { okunan.sil(); sonuc.sil(); } }),
      sekme<KSatir>({
        ad: "2. Farklar", anahtar: (r) => String(r.__i), sabit: 2, bos: "Bu süzgeçte satır yok.",
        yukle: async (x) => { const k = await al(x); if (!k) return eksikYaz(); const l = k.v.tablo.satirlar.map((r, i): KSatir => ({ ...r, __i: i })).filter(SUZ[a.suz]!); return { satirlar: l, ek: k, ozet: [["Dönem", `${k.bas} - ${k.son}`], ["Tolerans", `${para(a.tol)} TL`], ["Süzgeç", a.suz, "vurgu"], ["Satır", String(l.length)]], uyarilar: k.v.uyarilar }; },
        kolonlar: (ek) => ((ek as S | undefined)?.v.tablo.kolonlar ?? []).map((k): Kolon<KSatir> => ({ b: k.baslik, d: (r) => r[k.alan], t: TUR[k.tur], g: k.tur === "metin" ? 50 : undefined, renk: k.alan.startsWith("f_") ? (r) => (Number(r[k.alan] ?? 0) ? "hata" : "soluk") : k.alan === "durum" ? (r) => (r.durum === "AYNI" ? "iyi" : "uyari") : undefined })),
        islemler: (_r, _s, x, ek) => [{ ad: "Süzgeci değiştir", fn: "yeni", calis: async () => { const y = await x.arac.sec("Hangi satırlar?", Object.keys(SUZ).map((k) => ({ deger: k, etiket: k })), a.suz); if (!y) return false; a.suz = y; return true; } }, ...islem(x, (ek as S | undefined) ?? null)],
      }),
      sekme<KarsilastirmaOzeti>({ ad: "Alan uyumu", anahtar: (r) => r.alan, yukle: async (x) => { const k = await al(x); return k ? { satirlar: k.v.ozet, ek: k } : eksikYaz(); }, kolonlar: [{ b: "Alan", d: (r) => r.baslik, g: 40 }, { b: "Uyan", d: (r) => r.uyan, t: "sayi" }, { b: "Toplam", d: (r) => r.toplam, t: "sayi" }, { b: "Fark", d: (r) => r.toplam - r.uyan, t: "sayi", renk: (r) => (r.toplam > r.uyan ? "hata" : "iyi") }, { b: "Uyum", d: (r) => (r.toplam ? r.uyan / r.toplam : null), t: "yuzde" }], islemler: (_r, _s, x, ek) => islem(x, (ek as S | undefined) ?? null) }),
      sekme<KarsilastirmaAyi>({ ad: "Aylar", anahtar: (r) => r.donem, yukle: async (x) => { const k = await al(x); return k ? { satirlar: k.v.aylar, ek: k } : eksikYaz(); }, kolonlar: [{ b: "Ay", d: (r) => r.donem }, { b: "Eşleşen", d: (r) => r.eslesen, t: "sayi", top: true }, { b: "Aynı", d: (r) => r.ayni, t: "sayi", top: true, renk: () => "iyi" }, { b: "Farklı", d: (r) => r.farkli, t: "sayi", top: true, renk: (r) => (r.farkli ? "hata" : undefined) }, { b: "Hatalı", d: (r) => r.hatali, t: "sayi", top: true }, { b: "Yalnız Zirve", d: (r) => r.yalnizZirve, t: "sayi", top: true }, { b: "Yalnız program", d: (r) => r.yalnizProgram, t: "sayi", top: true }], islemler: (_r, _s, x, ek) => islem(x, (ek as S | undefined) ?? null) }),
      sekme<[string, number]>({ ad: "Olası nedenler", anahtar: (r) => r[0], bos: "Fark yok.", yukle: async (x) => { const k = await al(x); return k ? { satirlar: Object.entries(k.v.nedenler).sort((p, q) => q[1] - p[1]), uyarilar: ["Neden tahminidir: önce girdi farkları aranır, yoksa hesap farkı sayılır."] } : eksikYaz(); }, kolonlar: [{ b: "Neden", d: (r) => r[0], g: 80 }, { b: "Kişi-ay", d: (r) => r[1], t: "sayi", top: true }] }),
    ],
  });
}
export const karsilastirma = adimEkrani("Zirve Karşılaştırma", ["Zirve bordro Excel'ini seçin.", "Sütun önerisini kontrol edin.", "Kişi ve ay bazında farklar, alan uyumu ve olası nedenler listelenir.", "İsterseniz Zirve puantajını programa aktarın (kilitli aylar atlanır)."], karsilastirAc);

// ── PDKS dosyası ──
const BICIM: Record<PdksBicim, string> = { AYLIK: "Aylık puantaj", LISTE: "Passgage dökümü" };
type PdksKisi = PdksOnizleme["kisiler"][number];
const pdksAnahtar = (k: PdksKisi) => k.anahtar ?? k.sicil; // "Tüm firmalar" aktarımında aynı sicil iki firmada olabilir
export async function pdksDosyaAc(b: Baglam) {
  const yol = await dosyaSec(b);
  if (!yol) return;
  let bicim: PdksBicim = "AYLIK";
  let d = await api()["pdks:dosyaOku"](yol, undefined, undefined, bicim);
  if (!d.sayfalar.some((x) => x.bicim === "AYLIK") && d.sayfalar.some((x) => x.bicim === "LISTE")) { bicim = "LISTE"; d = await api()["pdks:dosyaOku"](yol, undefined, undefined, bicim); }
  const oneri = (x: PdksExcelDosyaOzeti) => pdksOtomatikEslestir(bicim, x.basliklar, x.gunGruplari);
  const o: Oturum<PdksExcelDosyaOzeti> = { yol, d, es: oneri(d), kaynakId: null };
  const elle = new Map<string, number | null>();
  let yazildi = false;
  const [lok, kisi] = await Promise.all([api()["kayit:liste"]("lokasyon", {}, ["kod"]), personelSecenekleri(b)]);
  const lokSec = lok.map((l) => ({ deger: l.kod, etiket: `${l.kod} ${l.ad}` }));
  const eksik = () => pdksZorunluEksikler(bicim, o.es, o.kaynakId !== null);
  const oniz = onbellek((x) => JSON.stringify([x.firmaId, bicim, o.d.sayfa, o.d.baslikSatiri, o.es, o.kaynakId]), async (x) => { const okunan = await api()["pdks:oku"](yol, o.d.sayfa, { bicim, baslikSatiri: o.d.baslikSatiri, eslesme: o.es, lokasyonKaynakId: o.kaynakId }); return { okunan, v: await api()["pdks:onizle"](x.firmaId, okunan.anahtar) }; });
  type S = Awaited<ReturnType<typeof oniz.al>>;
  const al = async (x: Baglam): Promise<S | null> => (eksik().length ? null : oniz.al(x));
  const eksikYaz = () => ({ satirlar: [], uyarilar: [`Eksik: ${eksik().join(", ")}`] });
  const ozet = ({ v }: S): Cift[] => [["Günler", `${tarihGoster(v.ilkTarih)} - ${tarihGoster(v.sonTarih)}`], ["Yeni", String(v.yeni), "iyi"], ["Değişen", String(v.degisen), v.degisen ? "uyari" : undefined], ["Aynı", String(v.ayni)], ["Kişi", String(v.kisiler.length)]];
  const pid = (k: PdksKisi) => (elle.has(pdksAnahtar(k)) ? elle.get(pdksAnahtar(k))! : k.personelId);
  const kisiAdi = (id: number | null) => (id ? kisi.secenekler.find((x) => x.deger === String(id))?.etiket ?? `#${id}` : "");
  const yaz = (x: Baglam, k: S): Islem => ({ ad: `Aktar (${k.v.yeni + k.v.degisen} gün)`, fn: "yeni", yazma: true, calis: async () => {
    const bos = k.v.kisiler.filter((y) => !pid(y) && (x.firmaId || y.firmaId)).length, firmasiz = k.v.kisiler.filter((y) => !pid(y) && !x.firmaId && !y.firmaId).length;
    const t = await onayla(x, `${k.v.yeni} yeni, ${k.v.degisen} değişen gün yazılsın mı?`, () => api()["pdks:uygula"](x.firmaId, k.okunan.anahtar, Object.fromEntries(k.v.kisiler.map((y) => [pdksAnahtar(y), pid(y)]))), (r: { yeni: number; degisen: number; kisi: number; eslesen: number; firmaSayisi?: number }) => `${r.firmaSayisi ? `${r.firmaSayisi} firmaya ` : ""}${r.yeni} yeni, ${r.degisen} değişen gün yazıldı (${r.eslesen}/${r.kisi} kişi eşleşti).`, { aciklama: `${firmasiz ? `${firmasiz} kişinin firması bulunamadı; günleri yazılmaz. ` : ""}${bos ? `${bos} kişi personelle eşleşmedi; günleri kaydedilir, sonra eşleştirilebilir. ` : ""}Bordroya yazmaz. ${YEDEK}` });
    if (t) { yazildi = true; oniz.sil(); }
    return t;
  } });
  b.arac.ileti(`${o.d.satirSayisi} satır okundu.`, "iyi");
  b.arac.ac({
    baslik: "PDKS Dosyası", firma: "hepsi",
    sekmeler: [
      eslesmeSekmesi<PdksExcelDosyaOzeti>({
        o, oneri, eksik, oku: (y, sy, n) => api()["pdks:dosyaOku"](y, sy, n, bicim), kaynak: "Puantaj", sifirla: () => { elle.clear(); oniz.sil(); },
        alanlar: () => pdksAlanlari(bicim).map((a): EslesenAlan => ({ alan: a.alan, ad: a.ad, grup: a.grup, zorunlu: a.zorunlu, aciklama: a.aciklama, gunGrubu: a.tur === "gunGrubu", sabit: !a.sabitOlur ? undefined : a.alan.includes("lokasyon") && lokSec.length ? lokSec : "serbest" })),
        sablon: { liste: async () => (await api()["pdks:eslesmeler"]()).filter((x) => x.bicim === bicim), kaydet: (x) => api()["pdks:eslesmeKaydet"]({ ...x, bicim }), sil: (ad) => api()["pdks:eslesmeSil"](bicim, ad) },
        islemler: () => [{ ad: `Dosya biçimi: ${BICIM[bicim]} (değiştir)`, calis: async () => { bicim = bicim === "AYLIK" ? "LISTE" : "AYLIK"; o.d = await api()["pdks:dosyaOku"](yol, o.d.sayfa, undefined, bicim); o.es = oneri(o.d); oniz.sil(); return true; } }],
      }),
      sekme<PdksKisi>({
        ad: "2. Kişiler ve aktarma", anahtar: pdksAnahtar, bos: "Önce zorunlu sütunları eşleştirin.",
        yukle: async (x) => { const k = await al(x); if (!k) return eksikYaz(); const bos = k.v.kisiler.filter((y) => !pid(y)).length; return { satirlar: k.v.kisiler, ek: k, ozet: [...ozet(k), ["Eşleşmeyen", String(bos), bos ? "hata" : "iyi"]], uyarilar: [...k.okunan.uyarilar, "Enter kişiyi personelle eşleştirir, F8 aktarır."] }; },
        kolonlar: [...(b.firmaId ? [] : [{ b: "Firma", d: (r: PdksKisi) => kisi.liste.find((p) => p.id === pid(r))?.firma_id ? b.firmalar.find((f) => f.id === kisi.liste.find((p) => p.id === pid(r))!.firma_id)?.kod ?? "" : r.firmaKod ?? (r.neden === "BELİRSİZ" ? "birden çok aday" : "bulunamadı"), renk: (r: PdksKisi) => (r.firmaId || pid(r) ? undefined : "hata" as const) }]), { b: "Dosyadaki ad", d: (r) => r.ad }, { b: "Sicil", d: (r) => r.sicil }, { b: "Lokasyon", d: (r) => r.lokasyon, g: 26 }, { b: "Gün", d: (r) => r.gun, t: "sayi", top: true }, { b: "Personel", d: (r) => kisiAdi(pid(r)) || "eşleşmedi", renk: (r) => (pid(r) ? "iyi" : "hata") }, { b: "Nasıl bulundu", d: (r) => (elle.has(pdksAnahtar(r)) ? "elle" : r.kaynak ? { KAYITLI: "kayıtlı", SİCİL: "sicil no", AD: "ad" }[r.kaynak] : "") }],
        ac: async (r, x) => { if (r.kaynak === "KAYITLI") { x.arac.ileti("Bu sicil daha önce eşleştirilmiş; değişiklik Puantaj ekranından yapılır.", "uyari"); return false; } const s = await x.arac.sec(`${r.ad} kim?`, [{ deger: "", etiket: "(eşleştirme)" }, ...kisi.secenekler], String(pid(r) ?? "")); if (s === null) return false; elle.set(pdksAnahtar(r), s ? Number(s) : null); return true; },
        islemler: (_r, _s, x, ek) => (ek ? [yaz(x, ek as S)] : []),
      }),
      sekme<PdksEslesmeyenLokasyon>({
        ad: "Tanınmayan lokasyonlar", anahtar: (r) => r.kod, bos: "Tanınmayan lokasyon yok.", yukle: async (x) => { const k = await al(x); return k ? { satirlar: k.v.eslesmeyenLokasyonlar, ozet: ozet(k) } : eksikYaz(); },
        kolonlar: [{ b: "Dosyadaki", d: (r) => r.kod }, { b: "Ad", d: (r) => r.ad }, { b: "Kişi", d: (r) => r.kisi, t: "sayi" }, { b: "Gün", d: (r) => r.gun, t: "sayi", top: true }],
        islemler: (_r, l, x) => {
          const kod = l.filter((r) => r.kaynak !== "AD"), ad = l.filter((r) => r.kaynak === "AD");
          return [
            ...(kod.length ? [{ ad: `Lokasyon kataloğuna ekle (${kod.length})`, fn: "yeni" as const, yazma: true, calis: async () => { const t = await onayla(x, `${kod.length} lokasyon kataloğa eklensin mi?`, async () => { for (const r of kod) await api()["kayit:ekle"]("lokasyon", { firma_id: x.firmaId ?? r.firmaId!, kod: r.kod.trim().toLocaleUpperCase("tr"), ad: r.ad?.trim() || r.kod.trim() }); }, "Eklendi."); oniz.sil(); return t; } }] : []),
            ...(ad.length && o.kaynakId ? [{ ad: `Bu ad hangi lokasyon? ${ad[0]!.ad ?? ad[0]!.kod}`, fn: "duzenle" as const, yazma: true, calis: async () => { const s = await x.arac.sec("Lokasyon", lok.map((q) => ({ deger: String(q.id), etiket: `${q.kod} ${q.ad}` }))); if (!s) return false; await api()["lokasyon:eslesmeHucreKaydet"](o.kaynakId!, Number(s), ad[0]!.ad ?? ad[0]!.kod, true); oniz.sil(); x.arac.ileti("Eşleştirme kaydedildi.", "iyi"); } }] : []),
          ];
        },
      }),
      sekme<PdksKadroOnerisi>({
        ad: "Kadro değişikliği önerileri", anahtar: (r) => `${r.personelId}|${r.donem}`, bos: "Öneri yok.", yukle: async (x) => { const k = await al(x); return k ? { satirlar: k.v.kadroOnerileri, ek: k, uyarilar: yazildi ? [] : ["Kadroyu taşımak için önce dosyayı aktarın (Kişiler sekmesi, F8)."] } : eksikYaz(); },
        kolonlar: [{ b: "Ad Soyad", d: (r) => r.personelAd }, { b: "Ay", d: (r) => r.donem }, { b: "Karttaki yer", d: (r) => r.mevcutLokasyon }, { b: "Önerilen", d: (r) => r.onerilenLokasyon, renk: () => "vurgu" }, { b: "Gün", d: (r) => `${r.calisilanGun}/${r.toplamGun}` }, { b: "İlk gün", d: (r) => r.ilkTarih, t: "tarih" }],
        islemler: (_r, l, x, ek) => (yazildi && l.length ? [{ ad: `Kadroyu taşı (${l.length} kişi)`, fn: "yeni", yazma: true, calis: async () => { const { v } = ek as S; const t = await onayla(x, `${l.length} kişinin kartındaki lokasyon değişsin mi?`, async () => { let tasinan = 0; for (const f of new Set(l.map((r) => r.firmaId ?? x.firmaId!))) tasinan += (await api()["pdks:kadroTasi"](f, l.filter((r) => (r.firmaId ?? x.firmaId) === f).map((r) => ({ personelId: r.personelId, lokasyonId: r.onerilenLokasyonId, tarih: bicim === "AYLIK" && v.sonTarih.startsWith(r.donem) ? v.sonTarih : r.ilkTarih, aciklama: `${r.donem} döneminde ${r.calisilanGun} gün fiili çalışma` })))).tasinan; return { tasinan }; }, (r: { tasinan: number }) => `${r.tasinan} kişi taşındı.`); if (t) oniz.sil(); return t; } }] : []),
      }),
    ],
  });
}
export const pdksSablonIslemleri = (b: Baglam): Islem[] => (["AYLIK", "LISTE"] as const).map((x) => ({ ad: `Boş şablon indir: ${BICIM[x]}`, calis: () => dosya(b, () => api()["pdks:sablonBos"](x)) }));

// ── Mesai Excel'i ──
const MESAI_ALAN: EslesenAlan[] = [{ alan: "tc", ad: "TC kimlik no", aciklama: "TC ya da sicil gerekli" }, { alan: "sicil", ad: "Sicil no", aciklama: "TC ya da sicil gerekli" }, { alan: "fazlaSaat", ad: "Fazla mesai saati" }, { alan: "tatilSaat", ad: "Resmi tatil saati" }, { alan: "tutar", ad: "Net tutar", aciklama: "Doluysa saatten hesaplanan tutarın yerine geçer" }];
export async function mesaiExcelAc(b: Baglam) {
  const yol = await dosyaSec(b);
  if (!yol) return;
  const { firmaId, yil, ay } = b;
  const oneri = (x: MesaiExcelDosyaOzeti): PdksEslesme => Object.fromEntries(Object.entries(x.oneri).flatMap(([k, v]) => (typeof v === "number" ? [[k, { sutun: v }]] : [])));
  const d = await api()["mesai:excelOku"](yol);
  const o: Oturum<MesaiExcelDosyaOzeti> = { yol, d, es: oneri(d), kaynakId: null };
  const es = () => Object.fromEntries(MESAI_ALAN.map((a) => { const v = o.es[a.alan]; return [a.alan, v && "sutun" in v ? v.sutun : null]; })) as MesaiExcelEslesme;
  const eksik = () => [...(o.es.tc || o.es.sicil ? [] : ["TC ya da sicil"]), ...(o.es.fazlaSaat || o.es.tatilSaat || o.es.tutar ? [] : ["saat ya da tutar"])];
  const oniz = onbellek(() => JSON.stringify([o.d.anahtar, o.es]), () => api()["mesai:excelOnizle"](firmaId!, yil, ay, o.d.anahtar, es()));
  const saat = (dk: number) => (dk ? `${Math.floor(dk / 60)}:${String(dk % 60).padStart(2, "0")}` : "");
  b.arac.ileti(`${o.d.satirSayisi} satır okundu.`, "iyi");
  b.arac.ac({
    baslik: `Mesai Excel'i ${String(ay).padStart(2, "0")}.${yil}`,
    sekmeler: [
      eslesmeSekmesi<MesaiExcelDosyaOzeti>({ o, oneri, eksik, alanlar: () => MESAI_ALAN, oku: (y, sy, n) => api()["mesai:excelOku"](y, sy, n), sifirla: oniz.sil }),
      sekme<MesaiExcelOnizlemeSatiri & { i: number }>({
        ad: "2. Önizleme ve kayıt", anahtar: (r) => String(r.i), bos: "Önce sütunları eşleştirin.",
        yukle: async (x) => { if (eksik().length) return { satirlar: [], uyarilar: [`Eksik: ${eksik().join(", ")}`] }; const v = await oniz.al(x); return { satirlar: v.satirlar.map((r, i) => ({ ...r, i })), ek: v.gecerli, uyarilar: [...v.genelHatalar, ...(v.gecerli ? ["F8 geçerli satırları kaydeder. Bordroya yazmak için sonra Mesai ekranında onaylanır."] : [])], ozet: [["Geçerli", String(v.gecerli), "iyi"], ["Hatalı", String(v.hatali), v.hatali ? "hata" : undefined]] }; },
        kolonlar: [{ b: "Ad Soyad", d: (r) => r.ad }, { b: "Durum", d: (r) => r.durum, renk: (r) => DURUM_RENK[r.durum] }, { b: "Sicil", d: (r) => r.sicil }, { b: "Fazla mesai", d: (r) => saat(r.fazlaDk) }, { b: "Tatil", d: (r) => saat(r.tatilDk) }, { b: "Hesaplanan", d: (r) => r.hesapTutarKurus, t: "kurus" }, { b: "Yazılacak", d: (r) => (r.durum === "HATA" ? null : r.tutarKurus ?? r.hesapTutarKurus), t: "kurus", top: true }, { b: "Not", d: (r) => r.notlar.join("; "), g: 90, renk: (r) => (r.durum === "HATA" ? "hata" : "uyari") }],
        islemler: (_r, _s, x, ek) => (ek ? [{ ad: `Kaydet (${String(ek)} kişi)`, fn: "yeni", yazma: true, calis: async () => { const t = await onayla(x, `${String(ek)} kişinin mesaisi kaydedilsin mi?`, () => api()["mesai:excelKaydet"](firmaId!, yil, ay, o.d.anahtar, es()), (r: { yazilan: number; atlanan: number }) => `${r.yazilan} kişi yazıldı${r.atlanan ? `, ${r.atlanan} atlandı` : ""}.`, { aciklama: "Bu ayda o kişilerin puantajdan hesaplanan mesaisi yerine Excel kullanılır." }); if (t) oniz.sil(); return t; } }] : []),
      }),
    ],
  });
}

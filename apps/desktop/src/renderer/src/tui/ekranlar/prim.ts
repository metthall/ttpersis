/** Primler (yalnız sunucu sürümü, bütün firmalar): ay özeti, kişi tablosu ve döküm, kotalar, eşleştirme, mağazalar, sayım, parametreler. */
import type { PrimAyi, PrimDegisenHucre, PrimEslesmeyen, PrimGorevGirdisi, PrimKisiMagazasi, PrimKisiSatiri, PrimMagazaGirdisi, PrimMagazaSatiri, PrimParametreDonemi, PrimSayimHareketi } from "../../../../shared/api";
import { PRIM_CALISMA_YONTEMI, type PrimCalismaKisisi, type PrimCalismaOzeti, type PrimCalismaTuru } from "@bordro/db/prim-calisma";
import type { PrimBolgeSatiri, PrimKontrolu } from "@bordro/db/tipler";
import { islemIzni } from "@/lib/alan-izin";
import { AY_ADI, donemAdi } from "@/lib/donem";
import { kullaniciIzinleri } from "../../moduller";
import { GOREVLER, gorevAdi, hucreBasligi, hucreDegeri, HUCRELER, hucreMetni, kurusOku, MAGAZA_TURLERI, oran, PRIM_TURLERI, sayiOku, tam, yuzde } from "@/sayfalar/prim/ortak";
import { sekme, type Alan, type Baglam, type Cift, type Ekran, type Islem, type Kolon, type Renk, type Secenek, type Sekme, type Yukleme } from "../tipler";
import { BOS_SENARYO, degisenSayisi, farklar, senaryoDegisen, type Senaryo } from "@/sayfalar/prim/simulasyonHesap";
import { gecmisHaritasi, magazaSiralari, oncekiDonemler, sonAylar, type PrimGecmisi } from "@/sayfalar/prim/tabloSuzgec";
import { dosyaSec } from "./aktarimOrtak";
import { api, bolum, cift, cubuklar, dosya, formKaydet, metin, onayla, para, topla } from "./ortak";

const ayAdi = (b: Baglam) => `${AY_ADI[b.ay - 1]} ${b.yil}`;
const yazar = () => islemIzni("prim.yaz");
const secenek = (l: readonly (readonly [string, string])[]): Secenek[] => l.map(([deger, etiket]) => ({ deger, etiket }));
const magazaSec = (v: PrimAyi): Secenek[] => v.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad }));
const magazaAd = (v: PrimAyi, id: number | null) => v.magazalar.find((m) => m.id === id)?.ad ?? "";
const kisiSec = (v: PrimAyi): Secenek[] => [...v.kisiler.map((k) => ({ deger: String(k.personelId), etiket: `${k.adSoyad} (${k.firmaAd})` })), ...v.digerKisiler.map((k) => ({ deger: String(k.id), etiket: k.ad }))];
const kisiAdi = (v: PrimAyi, id: number) => v.kisiler.find((k) => k.personelId === id)?.adSoyad ?? v.digerKisiler.find((k) => k.id === id)?.ad ?? "Kişi";
const zaman = (z: string) => new Date(z).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

async function ayOku(b: Baglam): Promise<PrimAyi> {
  if (kullaniciIzinleri() === null) throw new Error("Prim yalnız sunucu sürümünde çalışır.");
  return api()["prim:ay"](b.yil, b.ay);
}
const durum = (v: PrimAyi): Cift[] => {
  const o = v.ozet, n = o.oneri;
  return [["Durum", o.durum === "GÖNDERİLDİ" ? "bordroya gönderildi" : o.durum === "YOK" ? "veri yok" : "taslak", o.durum === "GÖNDERİLDİ" ? "iyi" : "uyari"], ["Prim alan", `${o.primliSayisi}/${o.kisiSayisi}`], ["Toplam", para(o.toplamKurus)], ["Sayım", para(o.sayimKurus)], ["Net", para(o.netKurus), "iyi"],
    ...(n.bekleyen ? [["Bordro onayı bekleyen", String(n.bekleyen), "uyari"] as Cift] : []), ...(n.onayli ? [["Onaylı", String(n.onayli), "iyi"] as Cift] : []), ...(n.reddedilen ? [["Reddedilen", String(n.reddedilen), "hata"] as Cift] : [])];
};
const durduran = (v: PrimAyi) => v.ozet.kontroller.filter((k) => k.seviye === "DURDURUR" && k.adet);

/* ---- Her sekmede bulunan ay işlemleri ---- */
async function dosyaAl(b: Baglam) {
  const yol = await dosyaSec(b);
  if (!yol) return false;
  const s = await api()["prim:dosyaAktar"](b.yil, b.ay, yol);
  b.arac.ileti(`${s.dosya} alındı.`, "iyi");
  await b.arac.bilgi(`Dosya alındı: ${s.dosya} · ${ayAdi(b)}`, [bolum("Okunan listeler", s.sayfalar.map((x) => cift(x.baslik, `yeni ${x.yeni}, değişen ${x.degisen}, aynı ${x.ayni}, silinen ${x.silinen}`))),
    ...(s.taninmayan.length ? [bolum("Tanınmayan sayfalar", s.taninmayan.map((x) => cift("!", x, "soluk")))] : []), ...(s.uyarilar.length ? [bolum("Uyarılar", s.uyarilar.map((x) => cift("!", x, "uyari")))] : [])]);
  return true;
}
const ayIslemleri = (b: Baglam, v: PrimAyi): Islem[] => {
  const o = v.ozet, eksik = durduran(v);
  return [
    ...(yazar() ? [
      { ad: "Satışı Satış Geçmişi'nden al", yazma: true, calis: () => onayla(b, `${ayAdi(b)} satışı ve kotaları Satış Geçmişi'nden alınsın mı?`, () => api()["prim:gecmistenAl"](b.yil, b.ay), (s: any) => ["Satış alındı", ...s.uyarilar].join(". ")) },
      { ad: "Dosya al (mağaza kotası, kişisel kota, online paket, sayım)", yazma: true, calis: () => dosyaAl(b) },
      ...([["magaza", "Mağaza kotası"], ["kisisel", "Kişisel kota"], ["online", "Online paket"]] as const).map(([tur, ad]): Islem => ({ ad: `${ad} şablonu indir`, calis: () => dosya(b, () => api()["prim:sablon"](b.yil, b.ay, tur)) })),
      { ad: "Kadroyu bordrodan al", yazma: true, calis: () => onayla(b, `${ayAdi(b)} için görev, mağaza, ücret ve prim günü bordrodan alınsın mı?`, () => api()["prim:kadroYenile"](b.yil, b.ay), (s: { kisi: number; korunan: number }) => `${s.kisi} kişi alındı${s.korunan ? `, elle düzenlenen ${s.korunan} kişi korundu` : ""}.`) },
      { ad: `Sayım kesintisi: ${o.sayimKesintisi === null ? "seçilmedi" : o.sayimKesintisi ? "yapılıyor" : "yapılmıyor"}`, yazma: true, calis: async () => {
        const s = await b.arac.sec(`${ayAdi(b)} sayım kesintisi`, secenek([["evet", "Kesinti yap"], ["hayir", "Kesinti yapma"]]), o.sayimKesintisi === false ? "hayir" : "evet");
        if (!s) return false;
        await api()["prim:sayimSecimi"](b.yil, b.ay, s === "evet");
      } },
    ] : []),
    ...(islemIzni("prim.gonder") ? [
      ...(o.durum !== "GÖNDERİLDİ" || o.oneri.reddedilen > 0 || o.oneri.geriAlinan > 0 ? [{ ad: "Bordroya öner", yazma: true, calis: async () => {
        if (eksik.length) { await b.arac.bilgi("Önce bu eksikler tamamlanmalı", eksik.map((k) => bolum(`${k.metin} (${k.adet})`, k.ayrinti.map((a) => cift("!", a, "hata"))))); return false; }
        if (!o.primliSayisi) { b.arac.ileti("Bu ay prim alan kişi yok.", "uyari"); return false; }
        return onayla(b, `${ayAdi(b)} primleri bordroya önerilsin mi?`, () => api()["prim:gonder"](b.yil, b.ay), (s: { gonderilen: number; toplamKurus: number }) => `${s.gonderilen} kişi, ${para(s.toplamKurus)} TL önerildi. Aylık Bordro > Modül önerileri sekmesinden onaylanır.`,
          { aciklama: `${o.primliSayisi} kişi, toplam net ${para(o.netKurus)} TL. Bordro, orada onaylanana kadar değişmez.` });
      } }] : []),
      ...(o.oneri.bekleyen ? [{ ad: `Bekleyen öneriyi geri çek (${o.oneri.bekleyen} kişi)`, yazma: true, calis: () => onayla(b, "Henüz onaylanmamış öneriler geri çekilsin mi?", () => api()["prim:geriCek"](b.yil, b.ay), (n: number) => `${n} öneri geri çekildi.`, { tehlike: true }) }] : []),
    ] : []),
  ];
};
/** Ayın verisini okuyan sekme: özet şeridi ve ay işlemleri hepsinde aynıdır. */
function aySekmesi<R>(t: Omit<Sekme<R>, "yukle" | "islemler" | "kolonlar" | "ayrinti"> & {
  /** Satırlardan önce okunacak ek veri */ once?: (b: Baglam, v: PrimAyi) => Promise<void>; satirlar: (v: PrimAyi) => R[]; ozet?: (v: PrimAyi) => Cift[]; uyarilar?: (v: PrimAyi) => string[];
  kolonlar: (v: PrimAyi, b: Baglam) => Kolon<R>[]; ayrinti?: (r: R, v: PrimAyi) => ReturnType<NonNullable<Sekme<R>["ayrinti"]>>;
  islemler?: (r: R | null, secili: R[], b: Baglam, v: PrimAyi) => Islem[];
}): Sekme<R> {
  type Ek = { v: PrimAyi; b: Baglam } | undefined;
  return sekme<R>({
    ...t,
    yukle: async (b): Promise<Yukleme<R>> => { const v = await ayOku(b); await t.once?.(b, v); return { satirlar: t.satirlar(v), ek: { v, b }, ozet: t.ozet?.(v) ?? durum(v), uyarilar: t.uyarilar?.(v) }; },
    kolonlar: (ek) => { const e = ek as Ek; return e ? t.kolonlar(e.v, e.b) : []; },
    ayrinti: t.ayrinti && ((r, ek) => t.ayrinti!(r, (ek as NonNullable<Ek>).v)),
    islemler: (r, s, b, ek) => { const e = ek as Ek; return e ? [...(t.islemler?.(r, s, b, e.v) ?? []), ...ayIslemleri(b, e.v)] : []; },
  });
}

/* ---- Görev ve mağaza ---- */
async function gorevForm(b: Baglam, v: PrimAyi, id: number) {
  const k = v.kisiler.find((x) => x.personelId === id), eski: PrimGorevGirdisi[] = (k?.gorevler ?? []).map((g) => ({ gorev: g.gorev, magazaId: g.magazaId, bolge: g.bolge ?? null, ucretKurus: g.ucretKurus, primGunu: g.primGunu }));
  const n = Math.max(2, eski.length + 1);
  const alanlar: Alan[] = [], ilk: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const g = eski[i] ?? (i === 0 ? { gorev: "SATIS", magazaId: null, bolge: null, ucretKurus: 0, primGunu: 30 } : null);
    alanlar.push(
      { ad: `g${i}`, etiket: "Görev", t: "secim", bosOlur: i > 0, zorunlu: i === 0, secenekler: secenek(GOREVLER), bolum: `${i + 1}. görev${i ? " (yoksa boş bırakın)" : ""}` }, { ad: `m${i}`, etiket: "Mağaza", t: "secim", bosOlur: true, secenekler: magazaSec(v) },
      { ad: `b${i}`, etiket: "Bölge", t: "secim", bosOlur: true, secenekler: v.bolgeler.map((x) => x.bolge), ipucu: "yalnız bölge müdüründe" }, { ad: `u${i}`, etiket: "Net ücret", t: "kurus" }, { ad: `p${i}`, etiket: "Prim günü", t: "sayi" });
    Object.assign(ilk, { [`g${i}`]: g?.gorev ?? "", [`m${i}`]: metin(g?.magazaId), [`b${i}`]: g?.bolge ?? "", [`u${i}`]: g ? para(g.ucretKurus) : "", [`p${i}`]: g ? String(g.primGunu) : "" });
  }
  return formKaydet(b, `${kisiAdi(v, id)}: görev ve mağaza`, alanlar, ilk, (d) => {
    const l: PrimGorevGirdisi[] = [];
    for (let i = 0; i < n; i++) if (d[`g${i}`]) { const bolge = d[`g${i}`] === "BOLGE"; l.push({ gorev: d[`g${i}`] as PrimGorevGirdisi["gorev"], magazaId: !bolge && d[`m${i}`] ? Number(d[`m${i}`]) : null, bolge: bolge ? d[`b${i}`] || null : null, ucretKurus: kurusOku(d[`u${i}`] ?? ""), primGunu: Number(d[`p${i}`] || 0) }); }
    return api()["prim:gorev"](b.yil, b.ay, id, l);
  }, { aciklama: "Yalnız bu ayın primi için geçerlidir. Ay içinde iki yerde çalıştıysa iki görev yazın ve günleri bölün." });
}
const sebepForm = (b: Baglam, k: PrimKisiSatiri) => formKaydet(b, `${k.adSoyad}: neden değiştirildi?`, [{ ad: "s", etiket: "Sebep", zorunlu: true }], { s: k.degisiklikler.find((d) => d.sebep)?.sebep ?? "" }, (d) => api()["prim:sebep"](b.yil, b.ay, k.personelId, d.s!), { aciklama: "Sebep yazılmadan primler bordroya gönderilmez." });
async function kisiListeyeEkle(b: Baglam, v: PrimAyi) {
  if (!v.digerKisiler.length) { b.arac.ileti("Bu ay çalışan herkes zaten listede.", "uyari"); return false; }
  const s = await b.arac.sec("Kimi ekleyelim?", v.digerKisiler.map((k) => ({ deger: String(k.id), etiket: k.ad })));
  return s ? gorevForm(b, v, Number(s)) : false;
}

/* ---- Kişinin dökümü: mağaza ve satır bazında değişiklik ---- */
interface DokumSatiri { anahtar: string; ad: string; aciklama: string; matrah: number; hucre: PrimDegisenHucre | null; magazaId: number; deger: string; elle: boolean; kurus: number | null; kural: number | null }
function dokumSatirlari(v: PrimAyi, k: PrimKisiSatiri): DokumSatiri[] {
  const s = k.sonuc, elle = (h: string, m: number) => k.degisiklikler.find((d) => d.hucre === h && d.magazaId === m);
  return [
    ...s.satirlar.map((r, i): DokumSatiri => {
      const mudur = r.tur === "MUDUR", h = mudur ? "mud" : "yuz";
      // Tek satırlı satış ve müdür çarpanı kişi tablosundan değişir; iki mağazası olanda buradan
      const degisir = r.magazaId !== null && r.kuralCarpan !== null && (["ROTASYON", "KENDI", "CADIR"].includes(r.tur) || !!s.hucreler[mudur ? "mud" : "sat"]?.coklu);
      return { anahtar: `s${i}`, ad: PRIM_TURLERI[r.tur] ?? r.tur, aciklama: r.aciklama.replace(/(\d)\.(\d{1,2})(?!\d)/g, "$1,$2"), matrah: r.matrahKurus ?? 0, hucre: degisir ? h : null, magazaId: r.magazaId ?? 0, deger: r.carpan ? oran(r.carpan) : "", elle: r.magazaId !== null && !!elle(h, r.magazaId), kurus: r.kurus, kural: r.kuralKurus };
    }),
    ...v.magazalar.filter((m) => m.kotaKurus > 0 && k.gorevler.some((g) => g.magazaId === m.id)).map((m): DokumSatiri => {
      const e = elle("myz", m.id);
      return { anahtar: `m${m.id}`, ad: "Mağaza yüzdesi", aciklama: `${m.ad}: ciro / kota ${yuzde(m.kuralYuzde)}; yalnız bu kişi için değişir`, matrah: 0, hucre: "myz", magazaId: m.id, deger: oran(String(Number(e?.verilen ?? m.yuzde) * 100)), elle: !!e, kurus: null, kural: null };
    }),
    ...(k.sayimBorcKurus > 0 ? [{ anahtar: "sayim", ad: "Sayım kesintisi", aciklama: `Borç ${tam(k.sayimBorcKurus)} TL, kesintiden sonra kalan ${tam(k.sayimBorcKurus - s.sayimKurus)} TL`, matrah: 0, hucre: null, magazaId: 0, deger: "", elle: false, kurus: -s.sayimKurus, kural: null } satisfies DokumSatiri] : []),
  ];
}
const dokumEkrani = (id: number, ad: string): Ekran => {
  let son: { v: PrimAyi; k: PrimKisiSatiri; b: Baglam } | null = null;
  return { baslik: `${ad}: prim dökümü`, donem: "ay", sekmeler: [sekme<DokumSatiri>({
    ad: "Döküm", anahtar: (r) => r.anahtar, bos: "Bu ay prim satırı yok.",
    yukle: async (b) => {
      const v = await ayOku(b), k = v.kisiler.find((x) => x.personelId === id);
      son = k ? { v, k, b } : null;
      if (!k) return { satirlar: [], uyarilar: [`${ad} bu ay prim listesinde değil.`] };
      const s = k.sonuc;
      return { satirlar: dokumSatirlari(v, k), uyarilar: s.uyarilar, ozet: [["Görev", k.gorevler.map((g) => `${gorevAdi(g.gorev)}${g.magazaId ? ` ${magazaAd(v, g.magazaId)}` : g.bolge ? ` ${g.bolge}` : ""}${g.primGunu < 30 ? ` ${g.primGunu} gün` : ""}`).join(" + ")], ["Kural", para(s.kuralToplamKurus)], ["Verilen", para(s.toplamKurus)], ["Net", para(s.netKurus), "iyi"], ...(k.onayliKurus !== null ? [["Bordroda", para(k.onayliKurus)] as Cift] : []), ...(k.degisiklikler.length ? [["Sebep", k.degisiklikler.find((d) => d.sebep)?.sebep || "yazılmadı", k.degisiklikler.some((d) => d.sebep) ? undefined : "hata"] as Cift] : [])] };
    },
    kolonlar: [{ b: "Prim", d: (r) => r.ad }, { b: "Matrah", d: (r) => r.matrah || null, t: "kurus" },
      { b: "Yüzde / çarpan", d: (r) => r.deger + (r.elle ? "*" : ""), t: "sag", renk: (r) => (r.elle ? "uyari" : r.hucre ? undefined : "soluk"), duzMetin: (r) => r.deger,
        duz: (r, m) => { if (!r.hucre) throw new Error("Bu değer kişi tablosundaki hücresinden değişir."); return api()["prim:hucre"](son!.b.yil, son!.b.ay, id, r.hucre, r.magazaId, hucreDegeri(r.hucre, m)); } },
      { b: "Prim (TL)", d: (r) => r.kurus, t: "kurus", top: true }, { b: "Kural (TL)", d: (r) => (r.kural !== r.kurus ? r.kural : null), t: "kurus" }, { b: "Açıklama", d: (r) => r.aciklama, g: 80 }],
    islemler: (_r, _s, b) => (!son || !yazar() ? [] : [
      { ad: "Görev ve mağazayı değiştir", yazma: true, calis: () => gorevForm(b, son!.v, id) },
      ...(son.k.gorevler.some((g) => g.elle) ? [{ ad: "Bordrodaki göreve dön", yazma: true, calis: () => onayla(b, "Elle yazılan görev silinip bordrodaki alınsın mı?", () => api()["prim:gorev"](b.yil, b.ay, id, null), "Bordrodaki görev alındı.") }] : []),
      ...(son.k.degisiklikler.length ? [{ ad: "Değişikliğin sebebini yaz", yazma: true, calis: () => sebepForm(b, son!.k) }, kuralaDon(b, son.k)] : []),
    ]),
  })] };
};
const kuralaDon = (b: Baglam, k: PrimKisiSatiri): Islem => ({ ad: `Kural değerlerine dön: ${k.adSoyad}`, yazma: true, calis: () => onayla(b, `${k.adSoyad} için elle verilen ${k.degisiklikler.length} değer silinsin mi?`, async () => { for (const d of k.degisiklikler) await api()["prim:hucre"](b.yil, b.ay, k.personelId, d.hucre, d.magazaId, null); }, "Kural değerlerine dönüldü.", { tehlike: true }) });

/* ---- Özet ---- */
const ozet = aySekmesi<PrimKontrolu>({
  ad: "Ay özeti", anahtar: (r) => r.kod, satirlar: (v) => v.ozet.kontroller, bos: "Kontrol yok.",
  uyarilar: (v) => (!v.magazalar.length && !v.kisiler.length ? ["Bu ay için veri yok. F2 ile önce satışı Satış Geçmişi'nden, sonra kota ve online paket dosyalarını alın; ardından kadroyu bordrodan alın."] : []),
  ozet: (v) => { const o = v.ozet, f = o.toplamKurus - o.kuralToplamKurus, d = durduran(v); return [...durum(v), ["Elle değişen", `${o.degisenSayisi} kişi, ${f > 0 ? "+" : ""}${tam(f)} TL`], ["Gönderim", d.length ? `${topla(d, (k) => k.adet)} eksik` : "hazır", d.length ? "hata" : "iyi"]]; },
  kolonlar: () => [{ b: "Göndermeden önce", d: (r) => r.metin, g: 70 }, { b: "Adet", d: (r) => r.adet, t: "sayi" }, { b: "Sonuç", d: (r) => (!r.adet ? "Yok" : r.seviye === "DURDURUR" ? "gönderimi durdurur" : "uyarı"), renk: (r) => (!r.adet ? "iyi" : r.seviye === "DURDURUR" ? "hata" : "uyari") }],
  ayrinti: (r) => [bolum(r.metin, r.ayrinti.length ? [...r.ayrinti.map((a) => cift("!", a, r.seviye === "DURDURUR" ? "hata" : "uyari")), ...(r.adet > r.ayrinti.length ? [cift("", `ve ${r.adet - r.ayrinti.length} satır daha`)] : [])] : [cift("", "Sorun yok.", "iyi")])],
});
const grafik = sekme<string>({
  ad: "Grafikler", anahtar: (r) => r, kolonlar: [{ b: "Primi oluşturan kalemler ve mağaza başarısı", d: (r) => r.replace(/^\d+\|/, ""), t: "ham", g: 200 }], bos: "Bu ay veri yok.",
  yukle: async (b) => {
    const v = await ayOku(b), h = new Map<string, number>();
    for (const k of v.kisiler) for (const s of k.sonuc.satirlar) { const ad = PRIM_TURLERI[s.tur] ?? s.tur; h.set(ad, (h.get(ad) ?? 0) + s.kurus); }
    const turler = [...h].filter(([, t]) => t).sort((x, y) => y[1] - x[1]), m = v.magazalar.filter((x) => x.kotaKurus > 0);
    const l = [...(turler.length ? ["── Primler (TL) ──", ...cubuklar(turler.map(([ad, t]) => ({ ad, v: Math.max(0, t), deger: tam(t) })))] : []), ...(m.length ? ["", `── Mağaza başarısı (eşik ${yuzde(v.parametre.magazaEsik)}) ──`, ...cubuklar(m.map((x) => ({ ad: x.ad, v: Number(x.yuzde), deger: yuzde(x.yuzde) + (Number(x.yuzde) < Number(v.parametre.magazaEsik) ? " eşik altı" : "") })))] : [])];
    return { satirlar: l.map((x, i) => `${i}|${x}`), ozet: durum(v) };
  },
});

/* ---- Kişiler ---- */
let gecmis: PrimGecmisi | null = null;
let siralar: ReturnType<typeof magazaSiralari> = new Map();
const magazaSirasi = (r: PrimKisiSatiri) => { const id = r.gorevler.find((g) => g.gorev === "SATIS" && g.magazaId !== null)?.magazaId, h = id ? siralar.get(id) : undefined, n = h?.get(r.personelId); return n ? `${n} / ${h!.size}` : ""; };
const kisiler = aySekmesi<PrimKisiSatiri>({
  ad: "Prim tablosu", anahtar: (r) => String(r.personelId), bos: "Bu ayın prim kadrosu yok. F2 ile dosya alın ve kadroyu bordrodan alın ya da başka ay seçin (F7).",
  satirlar: (v) => v.kisiler, once: async (b, v) => { siralar = magazaSiralari(v); gecmis = gecmisHaritasi(await api()["prim:gecmis"](b.yil, b.ay)); }, uyarilar: (v) => (v.eslesmeyenler.length ? [`${v.eslesmeyenler.length} satır kişi ya da mağazayla eşleşmedi: Eşleştirme sekmesi.`] : []),
  kolonlar: (v, b) => [
    { b: "Ad Soyad", d: (r) => r.adSoyad }, { b: "Firma", d: (r) => r.firmaAd, g: 10 }, { b: "Görev", d: (r) => [...new Set(r.gorevler.map((g) => gorevAdi(g.gorev)))].join(" + "), g: 18 }, { b: "Mağaza", d: (r) => r.gorevler.map((g) => (g.gorev === "BOLGE" ? g.bolge : magazaAd(v, g.magazaId)) ?? "").filter(Boolean).join(", "), g: 18 },
    ...HUCRELER.map((h): Kolon<PrimKisiSatiri> => ({
      b: h.baslik, g: 12, t: "sag", d: (r) => { const x = r.sonuc.hucreler[h.ad]; return x ? (x.coklu && h.carpan ? "çoklu" : hucreMetni(h.ad, x.deger)) + (x.elle ? "*" : "") : ""; }, renk: (r) => (r.sonuc.hucreler[h.ad]?.elle ? "uyari" : undefined),
      duzMetin: (r) => { const x = r.sonuc.hucreler[h.ad]; return x ? hucreMetni(h.ad, x.deger) : ""; },
      duz: (r, m) => { if (r.sonuc.hucreler[h.ad]?.coklu && h.carpan) throw new Error("İki mağazada ayrı değeri var; F2 > Döküm içinde mağaza satırından değiştirin."); return api()["prim:hucre"](b.yil, b.ay, r.personelId, h.ad, 0, hucreDegeri(h.ad, m)); },
    })),
    { b: "Net prim", d: (r) => r.sonuc.netKurus, t: "kurus", top: true, renk: () => "iyi" },
    { b: "Mağaza sırası", d: magazaSirasi, t: "sag" }, ...oncekiDonemler(b.yil, b.ay).map((d, i): Kolon<PrimKisiSatiri> => ({ b: AY_ADI[Number(d.slice(5)) - 1]!, t: "sag", d: (r) => { const x = gecmis && sonAylar(gecmis, r.sicil, b.yil, b.ay)[i]?.kayit?.basari; return x === null || x === undefined ? "" : yuzde(String(x)); } })),
    { b: "Bordroda", d: (r) => r.onayliKurus, t: "kurus", top: true }, { b: "Uyarı", d: (r) => r.sonuc.uyarilar[0], renk: () => "uyari", g: 40 },
  ],
  ayrinti: (r) => [bolum("Prim satırları", r.sonuc.satirlar.map((x) => cift(PRIM_TURLERI[x.tur] ?? x.tur, para(x.kurus)))), bolum("Toplam", [cift("Prim", para(r.sonuc.toplamKurus)), cift("Sayım kesintisi", para(r.sonuc.sayimKurus)), cift("Net", para(r.sonuc.netKurus), "iyi")]),
    ...(r.degisiklikler.length ? [bolum("Elle değişen", r.degisiklikler.map((d) => cift(hucreBasligi(d.hucre), `${hucreMetni(d.hucre, d.kural)} yerine ${hucreMetni(d.hucre, d.verilen)}`, "uyari")))] : []), ...(r.sonuc.uyarilar.length ? [bolum("Uyarılar", r.sonuc.uyarilar.map((u) => cift("!", u, "uyari")))] : [])],
  islemler: (r, _s, b, v) => [
    ...(r ? [{ ad: `Döküm: ${r.adSoyad}`, fn: "duzenle" as const, calis: () => b.arac.ac(dokumEkrani(r.personelId, r.adSoyad)) }] : []),
    ...(yazar() ? [...(r ? [{ ad: `Görev ve mağaza: ${r.adSoyad}`, yazma: true, calis: () => gorevForm(b, v, r.personelId) }] : []), ...(r?.degisiklikler.length ? [{ ad: "Değişikliğin sebebini yaz", yazma: true, calis: () => sebepForm(b, r) }, kuralaDon(b, r)] : []), { ad: "Listeye kişi ekle", fn: "yeni" as const, yazma: true, calis: () => kisiListeyeEkle(b, v) }] : []),
  ],
});

/* ---- Kişisel kotalar ---- */
interface Kota { k: PrimKisiSatiri; m: PrimKisiMagazasi; magaza: PrimMagazaSatiri }
function kotalar(v: PrimAyi): Kota[] {
  const l: Kota[] = [], ekle = (k: PrimKisiSatiri, m: PrimKisiMagazasi) => { const magaza = v.magazalar.find((x) => x.id === m.magazaId); if (magaza && !l.some((x) => x.k === k && x.m.magazaId === m.magazaId)) l.push({ k, m, magaza }); };
  for (const k of v.kisiler) {
    for (const m of k.magazalar) if (m.kotaKurus || m.dosyaKotaKurus || k.degisiklikler.some((d) => d.hucre === "kot" && d.magazaId === m.magazaId)) ekle(k, m);
    for (const g of k.gorevler) if (g.gorev === "SATIS" && g.magazaId !== null) ekle(k, k.magazalar.find((m) => m.magazaId === g.magazaId) ?? { magazaId: g.magazaId, satisKurus: 0, iadeKurus: 0, netKurus: 0, kotaKurus: 0, dosyaKotaKurus: 0, yuzde: null });
  }
  return l.sort((x, y) => x.magaza.ad.localeCompare(y.magaza.ad, "tr") || x.k.adSoyad.localeCompare(y.k.adSoyad, "tr"));
}
const kotaDegisikligi = (r: Kota) => r.k.degisiklikler.find((d) => d.hucre === "kot" && d.magazaId === r.m.magazaId);
const basariRengi = (y: string | null, esik: string): Renk => (y === null ? "soluk" : Number(y) >= 1 ? "iyi" : Number(y) < Number(esik) ? "hata" : "uyari");
const kota = aySekmesi<Kota>({
  ad: "Kişisel kotalar", anahtar: (r) => `${r.k.personelId}-${r.m.magazaId}`, satirlar: kotalar, bos: "Kişisel kota listesi henüz alınmadı. F2 ile şablonu indirin ya da dosyayı alın.",
  ozet: (v) => { const l = kotalar(v).filter((x) => x.m.kotaKurus > 0); return [["Kişisel kota", String(l.length)], ["Kotasını tutturan", String(l.filter((x) => Number(x.m.yuzde) >= 1).length), "iyi"]]; },
  uyarilar: (v) => {
    const n = v.eslesmeyenler.filter((e) => e.tur === "kota").length, l = kotalar(v);
    const fark = v.magazalar.map((m) => ({ m, t: topla(l.filter((x) => x.magaza === m), (x) => x.m.kotaKurus) })).filter((x) => x.t && x.t !== x.m.kotaKurus);
    return [...(n ? [`Dosyadaki ${n} kotanın kişisi ya da mağazası bulunamadı: Eşleştirme sekmesi.`] : []), ...(fark.length ? [`Kişisel toplamı mağaza kotasından farklı: ${fark.slice(0, 4).map((x) => `${x.m.ad} ${tam(Math.abs(x.t - x.m.kotaKurus))} TL ${x.t > x.m.kotaKurus ? "fazla" : "eksik"}`).join(", ")}${fark.length > 4 ? ` ve ${fark.length - 4} mağaza` : ""}`] : [])];
  },
  kolonlar: (v, b) => [{ b: "Ad Soyad", d: (r) => r.k.adSoyad }, { b: "Mağaza", d: (r) => r.magaza.ad, g: 22 }, { b: "Görev", d: (r) => [...new Set(r.k.gorevler.map((g) => gorevAdi(g.gorev)))].join(", "), g: 16 },
    { b: "Kota", d: (r) => r.m.kotaKurus || null, t: "kurus", top: true, renk: (r) => (kotaDegisikligi(r) ? "uyari" : undefined), duzMetin: (r) => (r.m.kotaKurus ? tam(r.m.kotaKurus) : ""), ...(yazar() ? { duz: (r: Kota, m: string) => api()["prim:hucre"](b.yil, b.ay, r.k.personelId, "kot", r.m.magazaId, hucreDegeri("kot", m)) } : {}) },
    { b: "Net satış", d: (r) => r.m.netKurus, t: "kurus", top: true }, { b: "Fark", d: (r) => (r.m.kotaKurus ? r.m.netKurus - r.m.kotaKurus : null), t: "kurus" }, { b: "Başarı", d: (r) => (r.m.yuzde === null ? "" : yuzde(r.m.yuzde)), t: "sag", renk: (r) => basariRengi(r.m.yuzde, v.parametre.magazaEsik) },
    { b: "Satış primi", d: (r) => r.k.sonuc.satirlar.find((s) => s.magazaId === r.m.magazaId && s.kuralCarpan !== null && s.tur !== "MUDUR")?.kurus, t: "kurus", top: true },
    { b: "Not", d: (r) => { const d = kotaDegisikligi(r); return d ? `dosyada ${tam(r.m.dosyaKotaKurus)}; ${d.sebep || "sebep yazılmadı"}` : r.m.kotaKurus ? "" : "kotası yok"; }, g: 40, renk: (r) => (kotaDegisikligi(r)?.sebep === "" ? "hata" : "uyari") }],
  islemler: (r, _s, b, v) => (!yazar() ? [] : [
    { ad: "Kişiye kota ver", fn: "yeni", yazma: true, calis: () => formKaydet(b, "Kişiye kota ver", [{ ad: "k", etiket: "Kişi", t: "secim", zorunlu: true, secenekler: kisiSec(v) }, { ad: "m", etiket: "Mağaza", t: "secim", zorunlu: true, secenekler: magazaSec(v) }, { ad: "t", etiket: "Kota", t: "kurus", zorunlu: true }], { k: metin(r?.k.personelId), m: metin(r?.m.magazaId), t: "" }, (d) => api()["prim:hucre"](b.yil, b.ay, Number(d.k), "kot", Number(d.m), hucreDegeri("kot", d.t!))) },
    ...(r && kotaDegisikligi(r) ? [{ ad: "Kota değişikliğinin sebebini yaz", yazma: true, calis: () => sebepForm(b, r.k) }] : []),
    ...(r ? [{ ad: `Döküm: ${r.k.adSoyad}`, calis: () => b.arac.ac(dokumEkrani(r.k.personelId, r.k.adSoyad)) }] : []),
  ]),
});

/* ---- Eşleştirme ---- */
const LISTE = { satis: "Satış", kota: "Kota", online: "Online" } as const;
async function eslestir(b: Baglam, v: PrimAyi, e: PrimEslesmeyen) {
  const yaz: { personelId?: number; magazaId?: number } = {};
  if (e.kisiYok) { const s = await b.arac.sec(`${e.ad || e.sicil}: kim?`, kisiSec(v), metin(e.oneriPersonelId)); if (!s) return false; yaz.personelId = Number(s); }
  if (e.magazaYok) { const s = await b.arac.sec(`${e.magazaAd || "Mağaza"}: hangi mağaza?`, magazaSec(v)); if (!s) { if (!yaz.personelId) return false; } else yaz.magazaId = Number(s); }
  for (const [k, id] of Object.entries(yaz)) await api()["prim:eslestir"](b.yil, b.ay, e.tur, e.id, { [k]: id });
  b.arac.ileti("Eşleştirildi.", "iyi");
  return true;
}
const eslestirme = aySekmesi<PrimEslesmeyen>({
  ad: "Eşleştirme", anahtar: (r) => r.tur + r.id, satirlar: (v) => v.eslesmeyenler, bos: "Bütün satırların kişisi ve mağazası bulundu.",
  ozet: (v) => [["Bekleyen satır", String(v.eslesmeyenler.length), v.eslesmeyenler.length ? "uyari" : "iyi"], ["Yok sayılan", String(v.yoksayilan)]],
  kolonlar: (v) => [{ b: "Dosyadaki ad", d: (r) => r.ad, g: 30 }, { b: "Liste", d: (r) => LISTE[r.tur] }, { b: "Sicil / kod", d: (r) => r.sicil }, { b: "Mağaza", d: (r) => r.magazaAd, g: 26 }, { b: "Tutar", d: (r) => r.kurus || null, t: "kurus", top: true }, { b: "Adet", d: (r) => r.adet || null, t: "sayi" }, { b: "Eksik", d: (r) => [r.kisiYok && "kişi", r.magazaYok && "mağaza"].filter(Boolean).join(" ve "), renk: () => "hata" }, { b: "Öneri", d: (r) => (r.oneriPersonelId ? kisiAdi(v, r.oneriPersonelId) : ""), renk: () => "vurgu" }],
  islemler: (r, secili, b, v) => (!yazar() ? [] : [
    ...(r ? [{ ad: `Eşleştir: ${r.ad || r.magazaAd || r.sicil}`, fn: "duzenle" as const, yazma: true, calis: () => eslestir(b, v, r) }] : []),
    ...(secili.some((x) => x.kisiYok && x.oneriPersonelId) ? [{ ad: `Önerilen kişiye bağla (${secili.filter((x) => x.kisiYok && x.oneriPersonelId).length} satır)`, yazma: true, calis: () => { const l = secili.filter((x) => x.kisiYok && x.oneriPersonelId); return onayla(b, `${l.length} satır önerilen kişiye bağlansın mı?`, async () => { for (const x of l) await api()["prim:eslestir"](b.yil, b.ay, x.tur, x.id, { personelId: x.oneriPersonelId! }); }, "Bağlandı.", { aciklama: l.slice(0, 6).map((x) => `${x.ad} = ${kisiAdi(v, x.oneriPersonelId!)}`).join("\n") }); } }] : []),
    ...(secili.length ? [{ ad: `Yok say (${secili.length} satır, prim hesabına girmez)`, fn: "sil" as const, yazma: true, calis: () => onayla(b, `${secili.length} satır prim hesabına girmesin mi?`, async () => { for (const x of secili) await api()["prim:eslestir"](b.yil, b.ay, x.tur, x.id, { yoksay: true }); }, "Yok sayıldı.", { tehlike: true }) }] : []),
    ...(v.yoksayilan ? [{ ad: `Yok sayılan ${v.yoksayilan} satırı geri getir`, yazma: true, calis: () => onayla(b, "Yok sayılan satırlar geri getirilsin mi?", () => api()["prim:yoksaymayiKaldir"](b.yil, b.ay), "Geri getirildi.") }] : []),
  ]),
});

/* ---- Değişiklikler ---- */
interface Degisiklik { anahtar: string; k: PrimKisiSatiri | null; kim: string; ne: string; kural: string; verilen: string; sebep: string; kaydeden: string; zaman: string; kuralDegisti: boolean }
const degisiklikler = aySekmesi<Degisiklik>({
  ad: "Değişiklikler", anahtar: (r) => r.anahtar, bos: "Bu ay kural dışında verilen prim yok.",
  satirlar: (v) => [
    ...v.magazalar.filter((m) => m.elleYuzde).map((m): Degisiklik => ({ anahtar: `m${m.id}`, k: null, kim: m.ad, ne: "Mağaza yüzdesi (herkes için)", kural: yuzde(m.kuralYuzde), verilen: yuzde(m.yuzde), sebep: m.elleYuzdeSebep, kaydeden: m.elleYuzdeKaydeden, zaman: "", kuralDegisti: false })),
    ...v.kisiler.flatMap((k) => k.degisiklikler.map((d): Degisiklik => ({ anahtar: `${k.personelId}${d.hucre}${d.magazaId}`, k, kim: k.adSoyad, ne: `${hucreBasligi(d.hucre)}${d.magazaId ? `, ${magazaAd(v, d.magazaId)}` : ""}`, kural: hucreMetni(d.hucre, d.kural), verilen: hucreMetni(d.hucre, d.verilen), sebep: d.sebep || (k.degisiklikler.find((x) => x.sebep)?.sebep ?? ""), kaydeden: d.kaydeden, zaman: d.zaman, kuralDegisti: d.kuralDegisti }))),
  ],
  ozet: (v) => [["Kural dışında verilen", `${tam(topla(v.kisiler, (k) => k.sonuc.toplamKurus - k.sonuc.kuralToplamKurus))} TL`], ["Kişi", String(v.ozet.degisenSayisi)]],
  kolonlar: () => [{ b: "Kime", d: (r) => r.kim }, { b: "Değişen", d: (r) => r.ne, g: 36 }, { b: "Kural", d: (r) => r.kural, t: "sag" }, { b: "Verilen", d: (r) => r.verilen, t: "sag", renk: () => "uyari" }, { b: "Kişide fark (TL)", d: (r) => (r.k ? r.k.sonuc.toplamKurus - r.k.sonuc.kuralToplamKurus : null), t: "kurus" }, { b: "Niçin", d: (r) => r.sebep || "Sebep yazılmadı", g: 40, renk: (r) => (r.sebep ? undefined : "hata") }, { b: "Kaydeden", d: (r) => r.kaydeden }, { b: "Zaman", d: (r) => (r.zaman ? zaman(r.zaman) : "") }, { b: "Not", d: (r) => (r.kuralDegisti ? "kural sonradan değişti" : ""), renk: () => "uyari" }],
  islemler: (r, _s, b) => (r?.k ? [...(yazar() ? [{ ad: `Sebep yaz: ${r.kim}`, fn: "duzenle" as const, yazma: true, calis: () => sebepForm(b, r.k!) }, kuralaDon(b, r.k)] : []), { ad: `Döküm: ${r.kim}`, calis: () => b.arac.ac(dokumEkrani(r.k!.personelId, r.kim)) }] : []),
});

/* ---- Mağazalar ---- */
async function magazaForm(b: Baglam, v: PrimAyi, m: PrimMagazaSatiri | null) {
  const lok = await api()["kayit:liste"]("lokasyon", {}, ["ad"]);
  const adet = (s: string) => (s.trim() ? Number(sayiOku(s)) : null);
  return formKaydet(b, m ? m.ad : "Yeni mağaza", [
    { ad: "ad", etiket: "Mağaza adı", zorunlu: true }, { ad: "bolge", etiket: "Bölge", ipucu: "müdürün adı" }, { ad: "tur", etiket: "Tür", t: "secim", zorunlu: true, secenekler: secenek(MAGAZA_TURLERI) },
    { ad: "tablo", etiket: "Oran tablosu", t: "secim", secenekler: v.parametre.kotasiz.map((k, i) => ({ deger: String(i), etiket: k.ad })), ipucu: "kotasız mağazada" }, { ad: "lok", etiket: "Programdaki lokasyon", t: "secim", bosOlur: true, secenekler: lok.map((l) => ({ deger: String(l.id), etiket: l.ad })), ipucu: "kadro buradan bağlanır" },
    { ad: "ciro", etiket: "Ciro", t: "kurus", bolum: "Ay verisi (sonraki dosya aktarımı yeniden yazar)" }, { ad: "kota", etiket: "Kota", t: "kurus" }, { ad: "urun", etiket: "Satılan ürün adedi" }, { ad: "fatura", etiket: "Fatura adedi" }, { ad: "ort", etiket: "Belge ortalaması", ipucu: "adetler boşsa" },
    { ad: "yuzde", etiket: "Mağaza yüzdesi (%)", bolum: `Yüzdeyi elle ver${m ? ` (hesaplanan ${yuzde(m.kuralYuzde)})` : ""}`, ipucu: "boş: hesaplanan" }, { ad: "sebep", etiket: "Neden değiştirildi?", denetle: (x, d) => (d.yuzde?.trim() && !x.trim() ? "Sebep yazın" : null) },
  ], { ad: m?.ad ?? "", bolge: m?.bolge ?? "", tur: m?.tur ?? "NORMAL", tablo: String(m?.kotasizTablo ?? 0), lok: metin(m?.lokasyonId), ciro: para(m?.ciroKurus ?? 0), kota: para(m?.kotaKurus ?? 0), urun: metin(m?.urunAdedi), fatura: metin(m?.faturaAdedi), ort: m?.belgeOrt ? oran(m.belgeOrt) : "", yuzde: m?.elleYuzde ? oran(String(Number(m.elleYuzde) * 100)) : "", sebep: m?.elleYuzdeSebep ?? "" },
  (d) => api()["prim:magaza"](b.yil, b.ay, { id: m?.id ?? null, ad: d.ad!, bolge: d.bolge || null, tur: d.tur as PrimMagazaGirdisi["tur"], kotasizTablo: Number(d.tablo || 0), lokasyonId: d.lok ? Number(d.lok) : null, urunAdedi: adet(d.urun!), faturaAdedi: adet(d.fatura!), belgeOrt: d.ort?.trim() ? sayiOku(d.ort) : null, elleYuzde: hucreDegeri("myz", d.yuzde!), elleYuzdeSebep: d.sebep!, ciroKurus: kurusOku(d.ciro!), kotaKurus: kurusOku(d.kota!) }),
  { aciklama: "Tür, bölge ve lokasyon sonraki aylara taşınır. Elle verilen yüzde mağazadaki herkesin primini etkiler." });
}
const magazalar = aySekmesi<PrimMagazaSatiri>({
  ad: "Mağazalar", anahtar: (r) => String(r.id), satirlar: (v) => v.magazalar, bos: "Mağaza kotası ve satış dosyasını alınca liste dolar.",
  uyarilar: (v) => { const n = v.magazalar.filter((m) => m.lokasyonId === null && m.tur !== "CADIR").length; return n ? [`${n} mağazanın programda lokasyonu yok, kadrosu bağlanmaz.`] : []; },
  kolonlar: (v) => [{ b: "Mağaza", d: (r) => r.ad, g: 26 }, { b: "Bölge", d: (r) => r.bolge }, { b: "Tür", d: (r) => MAGAZA_TURLERI.find(([k]) => k === r.tur)?.[1] }, { b: "Ciro", d: (r) => r.ciroKurus, t: "kurus", top: true }, { b: "Kota", d: (r) => r.kotaKurus, t: "kurus", top: true }, { b: "Başarı", d: (r) => (r.kotaKurus || r.elleYuzde ? yuzde(r.yuzde) + (r.elleYuzde ? "*" : "") : ""), t: "sag", renk: (r) => basariRengi(r.kotaKurus ? r.yuzde : null, v.parametre.magazaEsik) }, { b: "Müdür çarpanı", d: (r) => oran(r.mudurCarpani), t: "sag" }, { b: "Kasa, depo", d: (r) => r.kasaKurus, t: "kurus" }, { b: "Belge ort.", d: (r) => (r.belge ? oran(r.belge) : ""), t: "sag" }, { b: "Belge primi", d: (r) => r.belgePrimiKurus, t: "kurus" }, { b: "Lokasyon", d: (r) => (r.lokasyonId === null && r.tur !== "CADIR" ? "bağlı değil" : ""), renk: () => "uyari" }],
  islemler: (r, _s, b, v) => (yazar() ? [{ ad: "Mağaza ekle", fn: "yeni", yazma: true, calis: () => magazaForm(b, v, null) }, ...(r ? [{ ad: `Düzenle: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => magazaForm(b, v, r) }] : [])] : []),
});

/* ---- Bölge, online, iade ---- */
const bolgeMuduru = (v: PrimAyi, b: string) => v.kisiler.find((x) => x.gorevler.some((g) => g.gorev === "BOLGE" && g.bolge === b));
const bolgeler = aySekmesi<PrimBolgeSatiri>({
  ad: "Bölge müdürü primi", anahtar: (r) => r.bolge, satirlar: (v) => v.bolgeler, bos: "Bölge listesi henüz yok.",
  kolonlar: (v) => [{ b: "Bölge", d: (r) => r.bolge }, { b: "Müdür", d: (r) => bolgeMuduru(v, r.bolge)?.adSoyad ?? "eşleşmedi: kişinin görevini yazın", renk: (r) => (bolgeMuduru(v, r.bolge) ? undefined : "uyari"), g: 36 }, { b: "Mağaza", d: (r) => r.magazaSayisi, t: "sayi" }, { b: "Ciro", d: (r) => r.ciroKurus, t: "kurus", top: true }, { b: "Kota", d: (r) => r.kotaKurus, t: "kurus", top: true }, { b: "Başarı", d: (r) => yuzde(r.yuzde), t: "sag" }, { b: "Çarpan", d: (r) => oran(r.carpan), t: "sag" }, { b: "Mağaza farkı", d: (r) => r.farkKurus, t: "kurus" }, { b: "Belge ort.", d: (r) => oran(r.belgeOrt), t: "sag" }, { b: "Sepet primi", d: (r) => r.sepetKurus, t: "kurus" }, { b: "Toplam prim", d: (r) => bolgeMuduru(v, r.bolge)?.sonuc.toplamKurus, t: "kurus", top: true }],
  islemler: (r, _s, b, v) => { const k = r && bolgeMuduru(v, r.bolge); return k ? [{ ad: `Döküm: ${k.adSoyad}`, fn: "duzenle", calis: () => b.arac.ac(dokumEkrani(k.personelId, k.adSoyad)) }] : []; },
});
const belge = aySekmesi<PrimMagazaSatiri>({
  ad: "Belge ortalaması", anahtar: (r) => String(r.id), bos: "Mağaza listesi henüz yok.",
  satirlar: (v) => v.magazalar.filter((m) => m.tur !== "CADIR").sort((x, y) => Number(y.belge ?? -1) - Number(x.belge ?? -1) || x.ad.localeCompare(y.ad, "tr")),
  ozet: (v) => { const l = v.magazalar.filter((m) => m.tur !== "CADIR" && m.belge); return [["Ortalama", l.length ? oran((topla(l, (m) => Number(m.belge)) / l.length).toFixed(2)) : "yok"], ...v.parametre.belge.filter((x) => x.kurus).map((x): Cift => [`${oran(x.esik)} ve üstü`, `${tam(x.kurus)} TL`])]; },
  uyarilar: (v) => { const n = v.magazalar.filter((m) => m.tur !== "CADIR" && !m.belge).length; return n ? [`${n} mağazanın belge sayısı yok. Satış raporunu Satış Geçmişi'nde yeniden yükleyip onaylayın, sonra satışı buradan yeniden alın.`] : []; },
  kolonlar: (v) => [{ b: "Mağaza", d: (r) => r.ad, g: 26 }, { b: "Bölge müdürü", d: (r) => r.bolge }, { b: "Satılan ürün", d: (r) => r.urunAdedi, t: "sayi", top: true }, { b: "Fatura", d: (r) => r.faturaAdedi, t: "sayi", top: true }, { b: "Belge ort.", d: (r) => (r.belge ? oran(r.belge) : ""), t: "sag" }, { b: "Mağaza müdürü", d: (r) => v.kisiler.filter((k) => k.gorevler.some((g) => g.gorev === "MUDUR" && g.magazaId === r.id)).map((k) => k.adSoyad).join(", ") }, { b: "Belge primi", d: (r) => r.belgePrimiKurus, t: "kurus" }],
});

/* ---- Simülasyon: kaydedilmez, program açık kaldıkça ay başına hatırlanır ---- */
const senaryolar = new Map<string, Senaryo>();
const senaryo = (v: PrimAyi) => senaryolar.get(`${v.yil}-${v.ay}`) ?? BOS_SENARYO;
const fark = (n: number) => `${n > 0 ? "+" : ""}${tam(n)}`;
const sayi = (m: string) => Number(sayiOku(m.trim().replace(/^\+/, "").replace("−", "-") || "0"));
interface SimSatiri { anahtar: string; ad: string; magazaId: number | null; magaza: string; kota: number | null; basari: string; gercek: number; deneme: number; baslik: boolean }
async function senaryoForm(b: Baglam, v: PrimAyi) {
  const s = senaryo(v), p = s.parametre ?? v.parametre, i = p.basamaklar.findIndex((x) => Number(x.esik) === 1), yaz = (n: number) => oran(String(n)).replace(/,00$/, "");
  return formKaydet(b, `${ayAdi(b)}: neyi değiştirelim?`, [
    { ad: "k", etiket: "Bütün kotalar (%)", ipucu: "ör. -5: kotalar yüzde 5 düşerse" }, { ad: "e", etiket: "Mağaza eşiği (%)", zorunlu: true },
    ...(i >= 0 ? [{ ad: "s", etiket: "Kota %100 olunca satış primi (%)", zorunlu: true }, { ad: "m", etiket: "Mağaza %100 olunca müdür çarpanı", zorunlu: true }] : []),
  ], { k: yaz(s.kotaYuzde), e: yaz(Math.round(Number(p.magazaEsik) * 10000) / 100), ...(i >= 0 ? { s: oran(p.basamaklar[i]!.satis), m: oran(p.basamaklar[i]!.mudur) } : {}) }, async (d) => {
    const x = structuredClone(p); x.magazaEsik = String(Math.round(sayi(d.e!) * 100) / 10000);
    if (i >= 0) { x.basamaklar[i]!.satis = String(sayi(d.s!)); x.basamaklar[i]!.mudur = String(sayi(d.m!)); }
    senaryolar.set(`${v.yil}-${v.ay}`, { ...s, kotaYuzde: sayi(d.k!), parametre: degisenSayisi(x, v.parametre) ? x : null });
  }, { aciklama: "Yalnız dener; hiçbir şey kaydedilmez ve bordroya gitmez.", dugme: "Dene", bitti: "Hesaplandı." });
}
const simulasyon = sekme<SimSatiri>({
  ad: "Simülasyon", anahtar: (r) => r.anahtar, bos: "F4 ile bir değeri değiştirin; fark burada mağaza mağaza ve kişi kişi görünür.",
  yukle: async (b) => {
    const v = await ayOku(b), s = senaryo(v), n = senaryoDegisen(s, v.parametre);
    if (!n) return { satirlar: [], ek: v, ozet: [["Gerçek prim", para(v.ozet.netKurus)], ["Değişen değer", "yok"]] };
    const o = await api()["prim:onizle"](v.yil, v.ay, s.parametre ?? v.parametre, { yuzde: s.kotaYuzde, magazalar: Object.entries(s.magazaKota).map(([id, y]) => ({ magazaId: Number(id), yuzde: y })) });
    const ikili = (x: string | null, y: string | null) => (x === null ? "" : y === null || yuzde(x) === yuzde(y) ? yuzde(x) : `${yuzde(x)} > ${yuzde(y)}`), metni = (x: number | null) => (x === null ? null : String(x));
    const satirlar = farklar(v, o).flatMap((g): SimSatiri[] => {
      const l = g.kisiler.filter((k) => k.gercek !== k.deneme);
      return l.length || (g.magazaId !== null && s.magazaKota[g.magazaId] !== undefined) ? [{ anahtar: `g${g.anahtar}`, ad: g.ad, magazaId: g.magazaId, magaza: "", kota: g.magazaId === null ? null : (s.magazaKota[g.magazaId] ?? s.kotaYuzde), basari: ikili(g.yuzde, g.denemeYuzde), gercek: g.gercek, deneme: g.deneme, baslik: true },
        ...l.map((k): SimSatiri => ({ anahtar: String(k.r.kisi.personelId), ad: `  ${k.r.kisi.adSoyad}`, magazaId: g.magazaId, magaza: g.ad, kota: null, basari: ikili(metni(k.r.basari), metni(k.basari)), gercek: k.gercek, deneme: k.deneme, baslik: false }))] : [];
    });
    const f = o.netKurus - v.ozet.netKurus;
    return { satirlar, ek: v, ozet: [["Gerçek prim", para(v.ozet.netKurus)], ["Simülasyon", para(o.netKurus)], ["Fark", `${fark(f)} TL`, f > 0 ? "uyari" : "iyi"], ["Değişen değer", String(n)], ["Primi değişen kişi", String(satirlar.filter((x) => !x.baslik).length)]] };
  },
  kolonlar: [{ b: "Mağaza ve kişi", d: (r) => r.ad, renk: (r) => (r.baslik ? "vurgu" : undefined) }, { b: "Kota (%)", d: (r) => (r.kota ? fark(r.kota * 100) : ""), t: "sag" }, { b: "Başarı", d: (r) => r.basari, t: "sag" }, { b: "Gerçek", d: (r) => r.gercek, t: "kurus" }, { b: "Simülasyon", d: (r) => r.deneme, t: "kurus" }, { b: "Fark", d: (r) => r.deneme - r.gercek, t: "kurus", renk: (r) => (r.deneme > r.gercek ? "uyari" : "iyi") }],
  islemler: (r, _s, b, ek) => {
    const v = ek as PrimAyi | undefined;
    if (!v) return [];
    const s = senaryo(v);
    const magazaKota = async () => {
      const id = await b.arac.sec("Hangi mağazanın kotası?", v.magazalar.filter((m) => m.kotaKurus > 0).map((m) => ({ deger: String(m.id), etiket: m.ad })), metin(r?.magazaId));
      if (!id) return false;
      return formKaydet(b, `${magazaAd(v, Number(id))}: kota denemesi`, [{ ad: "y", etiket: "Kota değişimi (%)", ipucu: "ör. -10; boş: bütün kotalardaki oran" }], { y: s.magazaKota[Number(id)] === undefined ? "" : String(s.magazaKota[Number(id)]) }, async (d) => {
        const m = { ...s.magazaKota }; if (d.y?.trim()) m[Number(id)] = sayi(d.y); else delete m[Number(id)];
        senaryolar.set(`${v.yil}-${v.ay}`, { ...s, magazaKota: m });
      }, { dugme: "Dene", bitti: "Hesaplandı." });
    };
    return [{ ad: "Değerleri değiştir (kota, eşik, satış primi, müdür çarpanı)", fn: "duzenle", calis: () => senaryoForm(b, v) }, { ad: "Tek mağazanın kotasını dene", calis: magazaKota },
      ...(senaryoDegisen(s, v.parametre) ? [{ ad: "Denemeyi sıfırla", calis: () => { senaryolar.delete(`${v.yil}-${v.ay}`); return true; } }] : [])];
  },
});
const online = aySekmesi<PrimKisiSatiri>({
  ad: "Online paket", anahtar: (r) => String(r.personelId), satirlar: (v) => v.kisiler.filter((k) => k.onlineUrun || k.onlineKusurlu || Number(k.sonuc.hucreler.onl?.deger ?? 0)), bos: "Online listesi henüz alınmadı. Online paket dosyasını sonradan da alabilirsiniz.",
  ozet: (v) => [["Ürün başına", `${tam(v.parametre.onlineUrunKurus)} TL`], ["Kusurlu sipariş başına", `${tam(v.parametre.onlineKusurluKurus)} TL düşülür`]], uyarilar: (v) => { const n = v.eslesmeyenler.filter((e) => e.tur === "online").length; return n ? [`${n} satırın kişisi bulunamadı: Eşleştirme sekmesi.`] : []; },
  kolonlar: () => [{ b: "Ad Soyad", d: (r) => r.adSoyad }, { b: "Ürün", d: (r) => r.onlineUrun, t: "sayi", top: true }, { b: "Kusurlu sipariş", d: (r) => r.onlineKusurlu, t: "sayi", top: true }, { b: "Prim", d: (r) => Number(r.sonuc.hucreler.onl?.deger ?? 0), t: "kurus", top: true }],
});
const iadeOrani = (k: PrimKisiSatiri) => (k.satisKurus ? (k.iadeKendiKurus + k.iadeBaskaKurus) / k.satisKurus : null);
const iade = aySekmesi<PrimKisiSatiri>({
  ad: "İade raporu", anahtar: (r) => String(r.personelId), bos: "Bu ay iade kaydı yok.", satirlar: (v) => v.kisiler.filter((k) => k.bordroda && k.iadeKendiKurus + k.iadeBaskaKurus > 0).sort((x, y) => (iadeOrani(y) ?? 9) - (iadeOrani(x) ?? 9)),
  uyarilar: () => ["Kendi mağazasındaki iade cirodan düşer. Başka mağazaya gelen iade primi azaltmaz, bilgi olarak görünür."],
  kolonlar: (v) => [{ b: "Ad Soyad", d: (r) => r.adSoyad }, { b: "Mağaza", d: (r) => magazaAd(v, r.gorevler[0]?.magazaId ?? null) }, { b: "Satış", d: (r) => r.satisKurus, t: "kurus", top: true }, { b: "Kendi mağazasında iade", d: (r) => r.iadeKendiKurus, t: "kurus", top: true }, { b: "Başka mağazada iade", d: (r) => r.iadeBaskaKurus, t: "kurus", top: true }, { b: "İade oranı", d: (r) => { const o = iadeOrani(r); return o === null ? "satış yok" : `%${(o * 100).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`; }, t: "sag", renk: (r) => ((iadeOrani(r) ?? 1) > 0.1 ? "hata" : undefined) }],
});

/* ---- Sayım borcu ---- */
const SAYIM: Record<string, string> = { "BORÇ": "Borç", "KESİNTİ": "Kesinti", "GERİ ALMA": "Geri alma" };
const sayimEkle = (b: Baglam, personelId?: number): Islem[] => (yazar() ? [{ ad: "Sayım kaydı ekle", fn: "yeni", yazma: true, calis: async () => {
  const v = await ayOku(b);
  return formKaydet(b, "Sayım kaydı", [{ ad: "k", etiket: "Kişi", t: "secim", zorunlu: true, secenekler: kisiSec(v) }, { ad: "t", etiket: "Tutar (TL)", zorunlu: true, ipucu: "borcu azaltmak için başına eksi" }, { ad: "a", etiket: "Açıklama", zorunlu: true }], { k: metin(personelId), t: "", a: "" }, (d) => api()["prim:sayimEkle"](Number(d.k), kurusOku(d.t!), d.a!));
} }] : []);
interface Borc { personelId: number; adSoyad: string; bakiyeKurus: number }
const sayimOku = () => { if (kullaniciIzinleri() === null) throw new Error("Prim yalnız sunucu sürümünde çalışır."); return api()["prim:sayim"](); };

/* ---- Parametreler ---- */
type P = PrimParametreDonemi["deger"];
interface Deger { grup: string; ad: string; tur: "oran" | "tl" | "yuzde"; oku: (p: P) => string | number; yaz: (p: P, v: never) => void }
function degerler(p: P): Deger[] {
  const basari = (e: string, i: number, n: number) => (i === 0 ? "en düşük" : `${yuzde(e)}${i === n - 1 ? " ve üstü" : ""}`);
  const l: Deger[] = [];
  const ek = <K extends string>(grup: string, ad: string, tur: Deger["tur"], nesne: (p: P) => Record<K, string | number>, k: K) => l.push({ grup, ad, tur, oku: (x) => nesne(x)[k], yaz: (x, v) => { nesne(x)[k] = v; } });
  p.basamaklar.forEach((s, i) => { const a = basari(s.esik, i, p.basamaklar.length), n = (x: P) => x.basamaklar[i]!; ek("Mağaza ve kişi başarısı", `${a}: satış (%)`, "oran", n, "satis"); ek("Mağaza ve kişi başarısı", `${a}: Valmenti satış (%)`, "oran", n, "valmenti"); ek("Mağaza ve kişi başarısı", `${a}: müdür (× ücret)`, "oran", n, "mudur"); ek("Mağaza ve kişi başarısı", `${a}: kasa ve depo (TL)`, "tl", n, "kasaKurus"); ek("Mağaza ve kişi başarısı", `${a}: satışlı kasa ve depo (TL)`, "tl", n, "kasaSatisKurus"); });
  p.bolge.forEach((s, i) => ek("Bölge başarısı", `${basari(s.esik, i, p.bolge.length)}: çarpan (× ücret)`, "oran", (x) => x.bolge[i]!, "carpan"));
  p.bolgeMagaza.forEach((s, i) => { const son = p.bolgeMagaza[i + 1]?.enAz, a = son ? (i === 0 ? `${son - 1} ve altı` : `${s.enAz}-${son - 1}`) : `${s.enAz} ve üstü`, n = (x: P) => x.bolgeMagaza[i]!; ek("Bölgedeki mağaza sayısı", `${a} mağaza: fark (TL)`, "tl", n, "farkKurus"); ek("Bölgedeki mağaza sayısı", `${a} mağaza: sepet sabiti (TL)`, "tl", n, "sepetSabitKurus"); });
  p.belge.forEach((s, i) => ek("Belge ortalaması (müdür)", `${i ? `${oran(s.esik)} ve üstü` : `${oran(p.belge[1]?.esik ?? "0")} altı`} (TL)`, "tl", (x) => x.belge[i]!, "kurus"));
  p.kotasiz.forEach((k, ki) => k.basamaklar.forEach((s, i) => ek(`Kotasız mağaza, ${k.ad}`, `${basari(s.esik, i, k.basamaklar.length)}: satış (%)`, "oran", (x) => x.kotasiz[ki]!.basamaklar[i]!, "carpan")));
  const tek = (ad: string, tur: Deger["tur"], k: "magazaEsik" | "rotasyonYuzde" | "cadirYuzde" | "onlineUrunKurus" | "onlineKusurluKurus" | "sepetEsik" | "sepetMagazaKurus" | "sayimUstKurus") => ek("Tek değerler", ad, tur, (x) => x as unknown as Record<typeof k, string | number>, k);
  tek("Mağaza eşiği (%)", "yuzde", "magazaEsik"); tek("Diğer mağazadaki ve kişisel kotasız satış (%)", "oran", "rotasyonYuzde"); tek("Çadır, garaj ve kotası olmayan mağaza satışı (%)", "oran", "cadirYuzde"); tek("Online ürün başına (TL)", "tl", "onlineUrunKurus"); tek("Kusurlu sipariş başına (TL)", "tl", "onlineKusurluKurus"); tek("Bölge sepet eşiği (belge ort.)", "oran", "sepetEsik"); tek("Bölge sepet, mağaza başına (TL)", "tl", "sepetMagazaKurus"); tek("Sayım kesintisi, ayda en çok (TL)", "tl", "sayimUstKurus");
  return l;
}
const degerMetni = (d: Deger, p: P) => { const v = d.oku(p); return d.tur === "tl" ? tam(Number(v)) : d.tur === "yuzde" ? oran(String(Math.round(Number(v) * 10000) / 100)) : oran(String(v)); };
const etkilenen = (b: Baglam, s: { etkilenen: string[] }) => b.arac.ileti(s.etkilenen.length ? `Kaydedildi. Yeniden hesaplanan ay: ${s.etkilenen.map(donemAdi).join(", ")}` : "Kaydedildi.", "iyi");
const parametreEkrani = (gecerlilik: string): Ekran => {
  let d: PrimParametreDonemi | undefined, bg: Baglam;
  const acik = () => !!d && !d.kilitli && islemIzni("prim.parametre");
  return { baslik: `Prim parametreleri: ${donemAdi(gecerlilik)} ve sonrası`, sekmeler: [sekme<Deger>({
    ad: "Değerler", anahtar: (r) => r.grup + r.ad,
    yukle: async (b) => { bg = b; d = (await api()["prim:parametreler"]()).find((x) => x.gecerlilik === gecerlilik); return { satirlar: d ? degerler(d.deger) : [], ozet: d?.guncelleme ? [["Son değiştiren", d.guncelleyen], ["Tarih", zaman(d.guncelleme)]] : [], uyarilar: d?.kilitli ? ["Bu değerlerle bordroda onaylanmış prim var, değiştirilemez. Yeni değerler için yeni dönem açın."] : acik() ? ["Kaydedilen değer, bu dönemi kullanan ayların primini hemen yeniden hesaplar."] : [] }; },
    kolonlar: () => [{ b: "Değer", d: (r) => r.ad, g: 52 }, { b: "Tutar / oran", t: "sag", d: (r) => degerMetni(r, d!.deger), ...(acik() ? { duz: async (r: Deger, m: string) => {
      const v = r.tur === "tl" ? kurusOku(m) : r.tur === "yuzde" ? String(Math.round(Number(sayiOku(m)) * 100) / 10000) : sayiOku(m);
      if (Number(v) < 0) throw new Error("Sıfır veya daha büyük bir sayı yazın");
      const yeni = structuredClone(d!.deger); r.yaz(yeni, v as never);
      etkilenen(bg, await api()["prim:parametreKaydet"](gecerlilik, yeni, d!.surum));
    } } : {}) }, { b: "Bölüm", d: (r) => r.grup }],
  })] };
};
async function donemAc(b: Baglam, l: PrimParametreDonemi[]) {
  const son = l.at(-1)!;
  const d = await b.arac.form("Yeni parametre dönemi", [{ ad: "a", etiket: "Başlangıç ayı", t: "ay", zorunlu: true, denetle: (x) => (x > son.gecerlilik ? null : `${donemAdi(son.gecerlilik)} ayından sonra olmalı`) }], { a: "" }, { aciklama: "Son dönemin değerleri kopyalanır; sonra tek tek değiştirirsiniz.", kaydet: async (x) => etkilenen(b, await api()["prim:parametreKaydet"](x.a!, son.deger, 0)) });
  if (!d) return false;
  b.arac.ac(parametreEkrani(d.a!));
  return true;
}

/* ---- İkramiye ve merkez-depo çalışmaları: kurulum klasik görünümde, tutar ve öneri burada da yapılır ---- */
const calismaKisileri = (id: number, ad: string): Ekran => ({ baslik: ad, sekmeler: [sekme<PrimCalismaKisisi>({
  ad: "Kişiler", anahtar: (r) => String(r.personelId), bos: "Kişi yok. Kişiler klasik görünümde eklenir.",
  yukle: async () => { const c = await api()["prim:calismaGetir"](id); return { satirlar: c.kisiler, ozet: [["Kişi", String(c.kisiSayisi)], ["Toplam net", para(c.toplamKurus), "iyi"], ...(c.eksikSayisi ? [["Tutarı eksik", String(c.eksikSayisi), "hata"] as Cift] : [])] }; },
  kolonlar: [{ b: "Personel", d: (r) => r.ad }, { b: "Firma", d: (r) => r.firmaKod }, { b: "Birim", d: (r) => r.birim }, { b: "Net ücret", d: (r) => r.ucretKurus, t: "kurus" }, { b: "Performans %", d: (r) => r.performans, t: "sayi" }, { b: "Elle tutar", d: (r) => r.elleKurus, t: "kurus" }, { b: "Net tutar", d: (r) => r.tutarKurus, t: "kurus", top: true }, { b: "Bordro", d: (r) => ({ onerildi: "onay bekliyor", onaylandi: "bordroda", reddedildi: "reddedildi", geri_alindi: "geri alındı" })[r.oneri ?? "" as never] ?? "" }, { b: "Not", d: (r) => r.notu }],
  islemler: (r, _s, b) => (r && yazar() ? [{ ad: "Tutarı düzenle", fn: "duzenle", yazma: true, calis: () => formKaydet(b, r.ad, [{ ad: "p", etiket: "Performans %", t: "sayi", zorunlu: true }, { ad: "e", etiket: "Elle tutar", t: "kurus", ipucu: "boşsa yöntemle hesaplanır" }, { ad: "n", etiket: "Not" }], { p: String(r.performans), e: para(r.elleKurus), n: r.notu ?? "" }, (d) => api()["prim:calismaKisiYaz"](id, [r.personelId], { performans: Number(d.p), elleKurus: d.e ? kurusOku(d.e) : null, notu: d.n || null })) }] : []),
})] });
const calismaSekmesi = (ad: string, tur: PrimCalismaTuru) => sekme<PrimCalismaOzeti>({
  ad, anahtar: (r) => String(r.id), bos: "Çalışma yok. Yeni çalışma klasik görünümde açılır.", yukle: async () => ({ satirlar: await api()["prim:calismaListe"](tur) }),
  kolonlar: [{ b: "Çalışma", d: (r) => r.ad }, { b: "Ay", d: (r) => `${AY_ADI[r.ay - 1]} ${r.yil}` }, { b: "Yöntem", d: (r) => PRIM_CALISMA_YONTEMI[r.yontem] }, { b: "Kişi", d: (r) => r.kisiSayisi, t: "sayi" }, { b: "Toplam net", d: (r) => r.toplamKurus, t: "kurus" }, { b: "Durum", d: (r) => (r.senaryo ? "senaryo" : r.durum === "TASLAK" ? "taslak" : "gönderildi"), renk: (r) => (r.senaryo ? "soluk" : r.durum === "TASLAK" ? "uyari" : "iyi") }, { b: "Onay bekleyen", d: (r) => r.oneri.bekleyen, t: "sayi" }, { b: "Bordroda", d: (r) => r.oneri.onayli, t: "sayi" }],
  ac: (r, b) => b.arac.ac(calismaKisileri(r.id, r.ad)),
  islemler: (r, _s, b) => (r ? [
    ...(yazar() ? [{ ad: "Verileri yenile", yazma: true, calis: async () => { const n = await api()["prim:calismaUcretYenile"](r.id); b.arac.ileti(n ? `${n} kişinin verisi yenilendi.` : "Veriler güncel."); } } satisfies Islem] : []),
    ...(islemIzni("prim.gonder") ? [
      ...(!r.senaryo && (r.durum === "TASLAK" || r.oneri.reddedilen) ? [{ ad: "Bordroya öner", yazma: true, calis: () => onayla(b, `"${r.ad}" bordroya önerilsin mi?`, () => api()["prim:calismaGonder"](r.id), (s: { onerilen: number }) => `${s.onerilen} kişi önerildi. Aylık Bordro'da onaylanır.`, { aciklama: `${r.kisiSayisi} kişi, net ${para(r.toplamKurus)} TL.` }) }] : []),
      ...(r.oneri.bekleyen ? [{ ad: "Bekleyen öneriyi geri çek", yazma: true, calis: () => onayla(b, "Onaylanmamış öneriler geri çekilsin mi?", () => api()["prim:calismaGeriCek"](r.id), (n: number) => `${n} öneri geri çekildi.`, { tehlike: true }) }] : []),
    ] : []),
  ] : []),
});

export const prim: Ekran = {
  baslik: "Primler", donem: "ay",
  sekmeler: [
    ozet, simulasyon, kisiler, bolgeler, online, degisiklikler, magazalar, kota, belge, iade, eslestirme,
    sekme<Borc>({ ad: "Sayım borcu", anahtar: (r) => String(r.personelId), bos: "Açık sayım borcu yok.", yukle: async () => { const l = (await sayimOku()).bakiyeler.filter((x) => x.bakiyeKurus); return { satirlar: l, ozet: [["Açık borç", para(topla(l, (x) => x.bakiyeKurus))], ["Kişi", String(l.length)]] }; }, kolonlar: [{ b: "Ad Soyad", d: (r) => r.adSoyad }, { b: "Kalan borç", d: (r) => r.bakiyeKurus, t: "kurus", top: true }], islemler: (r, _s, b) => sayimEkle(b, r?.personelId) }),
    sekme<PrimSayimHareketi>({ ad: "Sayım hareketleri", anahtar: (r) => String(r.id), bos: "Hareket yok.", yukle: async () => ({ satirlar: (await sayimOku()).hareketler }), kolonlar: [{ b: "Ad Soyad", d: (r) => r.adSoyad }, { b: "Tarih", d: (r) => zaman(r.zaman) }, { b: "Tür", d: (r) => SAYIM[r.tur] ?? "Düzeltme" }, { b: "Dönem", d: (r) => (r.donem ? donemAdi(r.donem) : "") }, { b: "Tutar", d: (r) => r.kurus, t: "kurus" }, { b: "Açıklama", d: (r) => r.aciklama, g: 50 }, { b: "Kaydeden", d: (r) => r.kaydeden }], islemler: (r, _s, b) => sayimEkle(b, r?.personelId) }),
    calismaSekmesi("İkramiye", "IKRAMIYE"), calismaSekmesi("Merkez – Depo", "MERKEZ_DEPO"),
    grafik,
    sekme<PrimParametreDonemi>({ ad: "Parametreler", anahtar: (r) => r.gecerlilik, yukle: async () => { if (kullaniciIzinleri() === null) throw new Error("Prim yalnız sunucu sürümünde çalışır."); const l = await api()["prim:parametreler"](); return { satirlar: l, ek: l }; }, bos: "Parametre dönemi yok.",
      kolonlar: [{ b: "Geçerli olduğu dönem", d: (r) => `${donemAdi(r.gecerlilik)} ve sonrası` }, { b: "Durum", d: (r) => (r.kilitli ? "kilitli (onaylı ay var)" : "değiştirilebilir"), renk: (r) => (r.kilitli ? "soluk" : "iyi") }, { b: "Son değiştiren", d: (r) => r.guncelleyen }, { b: "Tarih", d: (r) => (r.guncelleme ? zaman(r.guncelleme) : "") }],
      ac: (r, b) => b.arac.ac(parametreEkrani(r.gecerlilik)),
      islemler: (r, _s, b, ek) => [...(r ? [{ ad: "Değerleri aç", fn: "duzenle" as const, calis: () => b.arac.ac(parametreEkrani(r.gecerlilik)) }] : []), ...(islemIzni("prim.parametre") && (ek as PrimParametreDonemi[] | undefined)?.length ? [{ ad: "Yeni dönem", fn: "yeni" as const, yazma: true, calis: () => donemAc(b, ek as PrimParametreDonemi[]) }] : [])],
    }),
  ],
};

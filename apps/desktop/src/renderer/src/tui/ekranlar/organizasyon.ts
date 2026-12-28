/**
 * Organizasyon (yalnız web/sunucu sürümü): departman, birim, görev, görev tanımı akışı ve kontroller.
 * Modülün kendisi ayrı dalda (PR 9); menüde ancak o dal birleşince görünür. `org:*` kanal tipleri o zaman `shared/api.ts`'ten alınmalı.
 */
import { islemIzni } from "@/lib/alan-izin";
import { sekme, type Alan, type Baglam, type Ekran, type Islem, type Renk, type Secenek } from "../tipler";
import { bolum, cift, formKaydet, onayla, silIslemi } from "./ortak";

interface Birim { id: number; firma_id: number; ust_id: number | null; tip: "DEPARTMAN" | "BIRIM"; kod: string; kisaltma: string; ad: string; maliyet_merkezi_kodu: string | null; aciklama: string | null; amir_gorev_id: number | null; aktif: number }
interface Gorev {
  id: number; birim_id: number; bagli_gorev_id: number | null; kod: string; kisaltma: string; ad: string; gorev_ailesi: string | null; seviye: string | null;
  sgk_meslek_kodu: string | null; sgk_yeterli: number | null; sgk_notu: string | null; aktif: number; personel_sayisi: number; yururluk_surum: number | null; tanim_sayisi: number;
}
interface Madde { id?: number; kod: string | null; tur: "GOREV" | "SORUMLULUK" | "YETKI"; metin: string; surec_kodu?: string | null }
type Durum = "TASLAK" | "ONAYLI" | "YURURLUKTE" | "ARSIV";
interface Tanim { id: number; surum_kodu: string; belge_kodu: string | null; revizyon: string | null; durum: Durum; amac: string | null; nitelikler: string | null; calisma_kosullari: string | null; yururluk_tarihi: string | null; hazirlayan: string | null; onaylayan: string | null; maddeler: Madde[] }
interface Agac { birimler: Birim[]; gorevler: Gorev[] }
interface Kisa { id: number; kod: string; ad: string }
interface Kontrol { gorevsizPersonel: number; eslesme: { gorev: string; personelSayisi: number; bagli: number; oneriKod: string | null }[]; tanimsizGorevler: Kisa[]; sgkKodsuzGorevler: Kisa[] }
interface OrgKanallari {
  "org:sema": (firmaId: number) => Promise<Agac>; "org:kontrol": (firmaId: number) => Promise<Kontrol>; "org:tanimListe": (gorevId: number) => Promise<Tanim[]>;
  "org:birimKaydet": (girdi: object, id?: number) => Promise<number>; "org:birimSil": (id: number) => Promise<void>; "org:gorevKaydet": (girdi: object, id?: number) => Promise<number>; "org:gorevSil": (id: number) => Promise<void>;
  "org:tanimKaydet": (girdi: object, id?: number) => Promise<number>; "org:tanimDurum": (id: number, durum: Durum) => Promise<void>;
}
const org = () => window.api as unknown as OrgKanallari;

const SEVIYE: Record<string, string> = { YONETIM: "Yönetim", UZMAN: "Uzman", OPERASYON: "Operasyon", DESTEK: "Destek" };
const DURUM: Record<Durum, [string, Renk | undefined]> = { TASLAK: ["Taslak", undefined], ONAYLI: ["Onaylı", "uyari"], YURURLUKTE: ["Yürürlükte", "iyi"], ARSIV: ["Arşiv", "soluk"] };
const TUR: Record<Madde["tur"], string> = { GOREV: "Görev", SORUMLULUK: "Sorumluluk", YETKI: "Yetki" };
const sec = (o: Record<string, string>): Secenek[] => Object.entries(o).map(([deger, etiket]) => ({ deger, etiket }));
const bosNull = (d: string | undefined) => d?.trim() || null;
const no = (d: string | undefined) => (d ? Number(d) : null);
const yaz = (l: Islem[], izin: string): Islem[] => (islemIzni(izin) ? l : []);

/* ---- Şema ---- */
interface Dugum { b?: Birim; g?: Gorev; d: number }
const dugumler = (a: Agac): Dugum[] => {
  const gez = (b: Birim, d: number): Dugum[] => [{ b, d }, ...a.gorevler.filter((g) => g.birim_id === b.id).map((g) => ({ g, d: d + 1 })), ...a.birimler.filter((x) => x.ust_id === b.id).flatMap((x) => gez(x, d + 1))];
  return a.birimler.filter((b) => b.tip === "DEPARTMAN").flatMap((b) => gez(b, 0));
};
const kisaltmaAlani = (salt: boolean): Alan => ({ ad: "kisaltma", etiket: "Kısaltma", zorunlu: true, salt, ipucu: salt ? "kodun parçası, değişmez" : "2-4 harf, kod bundan üretilir" });

function birimFormu(b: Baglam, a: Agac, eski: Birim | null, ust: Birim | null) {
  return formKaydet(b, eski ? `${eski.kod} ${eski.ad}` : ust ? `${ust.ad}: yeni birim` : "Yeni departman", [
    kisaltmaAlani(!!eski), { ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "amir", etiket: "Amir görevi", t: "secim", bosOlur: true, secenekler: a.gorevler.map((g) => ({ deger: String(g.id), etiket: `${g.kod} ${g.ad}` })) },
    { ad: "maliyet", etiket: "Maliyet merkezi" }, { ad: "aciklama", etiket: "Açıklama" }, ...(eski ? [{ ad: "aktif", etiket: "Kullanımda", t: "evet" as const }] : []),
  ], { kisaltma: eski?.kisaltma ?? "", ad: eski?.ad ?? "", amir: String(eski?.amir_gorev_id ?? ""), maliyet: eski?.maliyet_merkezi_kodu ?? "", aciklama: eski?.aciklama ?? "", aktif: eski?.aktif === 0 ? "0" : "1" },
  (d) => org()["org:birimKaydet"]({ firmaId: b.firmaId, ustId: eski ? eski.ust_id : ust?.id ?? null, kisaltma: d.kisaltma!.trim(), ad: d.ad!.trim(), amirGorevId: no(d.amir), maliyetMerkeziKodu: bosNull(d.maliyet), aciklama: bosNull(d.aciklama), aktif: d.aktif !== "0" }, eski?.id));
}
function gorevFormu(b: Baglam, a: Agac, eski: Gorev | null, birim: Birim) {
  return formKaydet(b, eski ? `${eski.kod} ${eski.ad}` : `${birim.ad}: yeni görev`, [
    kisaltmaAlani(!!eski), { ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "seviye", etiket: "Seviye", t: "secim", bosOlur: true, secenekler: sec(SEVIYE) },
    { ad: "bagli", etiket: "Bağlı olduğu görev", t: "secim", bosOlur: true, secenekler: a.gorevler.filter((g) => g.id !== eski?.id).map((g) => ({ deger: String(g.id), etiket: `${g.kod} ${g.ad}` })) }, { ad: "aile", etiket: "Görev ailesi" },
    { ad: "sgk", etiket: "SGK meslek kodu", ipucu: "örnek: 5223.03", denetle: (d) => (!d.trim() || /^\d{4}\.\d{2}$/.test(d.trim()) ? null : "Biçim 5223.03 olmalı.") },
    { ad: "yeterli", etiket: "SGK kodu görevi karşılıyor", t: "secim", bosOlur: true, secenekler: sec({ 1: "Evet", 0: "Hayır" }) }, { ad: "not", etiket: "SGK notu" }, ...(eski ? [{ ad: "aktif", etiket: "Kullanımda", t: "evet" as const }] : []),
  ], { kisaltma: eski?.kisaltma ?? "", ad: eski?.ad ?? "", seviye: eski?.seviye ?? "", bagli: String(eski?.bagli_gorev_id ?? ""), aile: eski?.gorev_ailesi ?? "", sgk: eski?.sgk_meslek_kodu ?? "", yeterli: String(eski?.sgk_yeterli ?? ""), not: eski?.sgk_notu ?? "", aktif: eski?.aktif === 0 ? "0" : "1" },
  (d) => org()["org:gorevKaydet"]({ birimId: birim.id, kisaltma: d.kisaltma!.trim(), ad: d.ad!.trim(), seviye: d.seviye || null, bagliGorevId: no(d.bagli), gorevAilesi: bosNull(d.aile), sgkMeslekKodu: bosNull(d.sgk), sgkYeterli: d.yeterli ? d.yeterli === "1" : null, sgkNotu: bosNull(d.not), aktif: d.aktif !== "0" }, eski?.id));
}

/* ---- Görev tanımı ---- */
const tanimGirdisi = (gorevId: number, t: Tanim | null, maddeler: Madde[]) => ({
  gorevId, amac: t?.amac ?? null, nitelikler: t?.nitelikler ?? null, calismaKosullari: t?.calisma_kosullari ?? null, hazirlayan: t?.hazirlayan ?? null,
  maddeler: maddeler.map((m) => ({ kod: m.kod, tur: m.tur, metin: m.metin, surecKodu: m.surec_kodu ?? null })),
});
const tanimFormu = (b: Baglam, gorev: Kisa, t: Tanim | null, ornek: Tanim | null) => {
  const k = t ?? ornek;
  return formKaydet(b, t ? t.surum_kodu : `${gorev.ad}: yeni taslak`, [
    { ad: "amac", etiket: "Görevin amacı", t: "uzun" }, { ad: "nitelikler", etiket: "Aranan nitelikler", t: "uzun" }, { ad: "kosullar", etiket: "Çalışma koşulları", t: "uzun" }, { ad: "hazirlayan", etiket: "Hazırlayan" },
  ], { amac: k?.amac ?? "", nitelikler: k?.nitelikler ?? "", kosullar: k?.calisma_kosullari ?? "", hazirlayan: t?.hazirlayan ?? "" },
  (d) => org()["org:tanimKaydet"]({ ...tanimGirdisi(gorev.id, k, k?.maddeler ?? []), amac: bosNull(d.amac), nitelikler: bosNull(d.nitelikler), calismaKosullari: bosNull(d.kosullar), hazirlayan: bosNull(d.hazirlayan) }, t?.id),
  { aciklama: t ? undefined : ornek ? `${ornek.surum_kodu} metni ve maddeleri kopyalanır; kaydettikten sonra maddeler Enter ile düzenlenir.` : "Kaydettikten sonra maddeler Enter ile eklenir." });
};
const tanimIslemleri = (b: Baglam, gorev: Kisa, t: Tanim): Islem[] => {
  const gec = (ad: string, durum: Durum, soru: string, bitti: string): Islem => ({ ad, yazma: true, calis: () => onayla(b, soru, () => org()["org:tanimDurum"](t.id, durum), bitti) });
  return [
    ...(t.durum === "TASLAK" ? yaz([{ ad: "Metnini düzenle", fn: "duzenle", yazma: true, calis: () => tanimFormu(b, gorev, t, null) }], "org.yaz") : []),
    ...yaz([
      ...(t.durum === "TASLAK" ? [gec("Onayla", "ONAYLI", `${t.surum_kodu} onaylansın mı? Belge kodu verilir ve metin artık değişmez.`, "Onaylandı.")] : []),
      ...(t.durum === "ONAYLI" ? [gec("Yürürlüğe al", "YURURLUKTE", `${t.surum_kodu} yürürlüğe alınsın mı? Önceki sürüm arşive geçer.`, "Yürürlüğe alındı.")] : []),
      ...(t.durum === "ONAYLI" || t.durum === "YURURLUKTE" ? [gec("Arşive al", "ARSIV", `${t.surum_kodu} arşive alınsın mı?`, "Arşive alındı.")] : []),
    ], "org.onayla"),
  ];
};
function maddeEkrani(gorev: Kisa, tanimId: number, surumKodu: string): Ekran {
  const oku = async () => { const t = (await org()["org:tanimListe"](gorev.id)).find((x) => x.id === tanimId); if (!t) throw new Error("Görev tanımı bulunamadı."); return t; };
  const kaydet = async (fn: (l: Madde[]) => Madde[]) => { const t = await oku(); await org()["org:tanimKaydet"](tanimGirdisi(gorev.id, t, fn(t.maddeler)), t.id); };
  const formu = (b: Baglam, i: number | null, m: Madde | null) => formKaydet(b, m?.kod ?? "Yeni madde", [
    { ad: "tur", etiket: "Tür", t: "secim", zorunlu: true, secenekler: sec(TUR) }, { ad: "metin", etiket: "Madde", t: "uzun", zorunlu: true, denetle: (d) => (d.trim().length < 3 ? "En az 3 harf yazın." : null) }, { ad: "surec", etiket: "Süreç kodu" },
  ], { tur: m?.tur ?? "GOREV", metin: m?.metin ?? "", surec: m?.surec_kodu ?? "" }, (d) => kaydet((l) => {
    const y: Madde = { kod: m?.kod ?? null, tur: d.tur as Madde["tur"], metin: d.metin!.trim(), surec_kodu: bosNull(d.surec) };
    return i === null ? [...l, y] : l.map((x, k) => (k === i ? y : x));
  }));
  return { baslik: `${surumKodu} ${gorev.ad}`, sekmeler: [sekme<Madde & { i: number }>({
    ad: "Maddeler", anahtar: (r) => String(r.i), bos: "Madde yok. Taslakta F8 ile eklenir.",
    yukle: async () => { const t = await oku(); return { satirlar: t.maddeler.map((m, i) => ({ ...m, i })), ek: t, ozet: [cift("Durum", DURUM[t.durum][0], DURUM[t.durum][1]), cift("Belge", [t.belge_kodu, t.revizyon].filter(Boolean).join(" ")), cift("Amaç", (t.amac ?? "").slice(0, 80))] }; },
    kolonlar: [{ b: "Kod", d: (r) => r.kod ?? "yeni" }, { b: "Tür", d: (r) => TUR[r.tur] }, { b: "Madde", d: (r) => r.metin, g: 110 }, { b: "Süreç", d: (r) => r.surec_kodu }],
    islemler: (r, _, b, ek) => {
      const t = ek as Tanim;
      return [
        ...(t.durum === "TASLAK" ? yaz([
          { ad: "Yeni madde", fn: "yeni", yazma: true, calis: () => formu(b, null, null) },
          ...(r ? [{ ad: "Maddeyi düzenle", fn: "duzenle" as const, yazma: true, calis: () => formu(b, r.i, r) }, silIslemi(b, "Maddeyi sil", "Madde silinsin mi? Kodu yeniden kullanılmaz.", () => kaydet((l) => l.filter((_, k) => k !== r.i)))] : []),
        ], "org.yaz") : []),
        ...tanimIslemleri(b, gorev, t).map(({ fn: _fn, ...x }) => x),
      ];
    },
  })] };
}
const surumEkrani = (gorev: Kisa): Ekran => ({ baslik: `${gorev.kod} ${gorev.ad}`, sekmeler: [sekme<Tanim>({
  ad: "Görev tanımı sürümleri", anahtar: (r) => String(r.id), bos: "Görev tanımı yok. F8 ile taslak açın.", ac: (r, b) => b.arac.ac(maddeEkrani(gorev, r.id, r.surum_kodu)),
  yukle: async () => ({ satirlar: await org()["org:tanimListe"](gorev.id) }),
  kolonlar: [{ b: "Sürüm", d: (r) => r.surum_kodu }, { b: "Durum", d: (r) => DURUM[r.durum][0], renk: (r) => DURUM[r.durum][1] }, { b: "Belge", d: (r) => [r.belge_kodu, r.revizyon].filter(Boolean).join(" ") }, { b: "Madde", d: (r) => r.maddeler.length, t: "sayi" }, { b: "Yürürlük", d: (r) => r.yururluk_tarihi?.slice(0, 10), t: "tarih" }, { b: "Hazırlayan", d: (r) => r.hazirlayan }, { b: "Onaylayan", d: (r) => r.onaylayan }],
  ayrinti: (r) => [bolum("Amaç", [cift("", r.amac)]), bolum("Aranan nitelikler", [cift("", r.nitelikler)]), bolum("Çalışma koşulları", [cift("", r.calisma_kosullari)]), bolum("Maddeler", r.maddeler.map((m) => cift(m.kod ?? TUR[m.tur], m.metin)))],
  islemler: (r, _, b) => [
    ...(r ? [{ ad: "Maddeleri aç", calis: () => b.arac.ac(maddeEkrani(gorev, r.id, r.surum_kodu)) }] : []),
    ...yaz([{ ad: r ? `Yeni taslak: ${r.surum_kodu} üzerinden` : "Yeni taslak", fn: "yeni", yazma: true, calis: () => tanimFormu(b, gorev, null, r) }], "org.yaz"),
    ...(r ? tanimIslemleri(b, gorev, r) : []),
  ],
})] });

/* ---- Kontroller ---- */
interface Bulgu { k: string; konu: string; ad: string; sonuc: string; renk?: Renk; gorev?: Kisa }
const KODLAR: [string, string, string][] = [
  ["Departman", "D-<2-4 harf>", "D-LD"], ["Birim", "D-<departman>-<2-4 harf>", "D-LD-TT"], ["Görev", "<departman>-<2-4 harf>", "LD-MK"], ["Görev maddesi", "G-<görev>-NN", "G-LD-MK-01"],
  ["Görev tanımı sürümü", "GT-<görev>/v<n>", "GT-LD-MK/v1"], ["Belge kodu", "İK-GT-NNN", "İK-GT-001"], ["SGK meslek kodu", "NNNN.NN", "5223.03"],
];

export const organizasyon: Ekran = { baslik: "Organizasyon", firma: "tek", sekmeler: [
  sekme<Dugum>({
    ad: "Şema", anahtar: (r) => (r.b ? `b${r.b.id}` : `g${r.g!.id}`), bos: "Departman yok. F8 ile ekleyin.",
    yukle: async (b) => { const a = await org()["org:sema"](b.firmaId!); return { satirlar: dugumler(a), ek: a, ozet: [cift("Departman", a.birimler.filter((x) => x.tip === "DEPARTMAN").length), cift("Birim", a.birimler.filter((x) => x.tip === "BIRIM").length), cift("Görev", a.gorevler.length)] }; },
    kolonlar: [
      { b: "Yapı", d: (r) => `${"   ".repeat(r.d)}${r.d ? "└─ " : ""}${(r.b ?? r.g!).ad}`, t: "ham", g: 50, renk: (r) => ((r.b ?? r.g!).aktif ? (r.b ? "vurgu" : undefined) : "soluk") }, { b: "Kod", d: (r) => (r.b ?? r.g!).kod }, { b: "Tür", d: (r) => (r.g ? "Görev" : r.b!.tip === "DEPARTMAN" ? "Departman" : "Birim") },
      { b: "Seviye", d: (r) => (r.g?.seviye ? SEVIYE[r.g.seviye] : "") }, { b: "SGK kodu", d: (r) => r.g?.sgk_meslek_kodu }, { b: "Personel", d: (r) => r.g?.personel_sayisi, t: "sayi" },
      { b: "Görev tanımı", d: (r) => (r.g ? (r.g.yururluk_surum ? `v${r.g.yururluk_surum} yürürlükte` : r.g.tanim_sayisi ? "yürürlükte değil" : "yok") : ""), renk: (r) => (r.g?.yururluk_surum ? "iyi" : "uyari") }, { b: "Kullanımda", d: (r) => ((r.b ?? r.g!).aktif ? "" : "hayır") },
    ],
    ac: (r, b) => (r.g ? b.arac.ac(surumEkrani(r.g)) : b.arac.bilgi(`${r.b!.kod} ${r.b!.ad}`, [bolum("", [cift("Tür", r.b!.tip === "DEPARTMAN" ? "Departman" : "Birim"), cift("Maliyet merkezi", r.b!.maliyet_merkezi_kodu), cift("Açıklama", r.b!.aciklama)])])),
    islemler: (r, _, b, ek) => {
      const a = ek as Agac, birim = r && (r.b ?? a.birimler.find((x) => x.id === r.g!.birim_id)), dep = birim && (birim.tip === "DEPARTMAN" ? birim : a.birimler.find((x) => x.id === birim.ust_id));
      return [
        ...(r?.g ? [{ ad: `Görev tanımı: ${r.g.ad}`, calis: () => b.arac.ac(surumEkrani(r.g!)) }] : []),
        ...yaz([
          { ad: "Yeni: departman, birim ya da görev", fn: "yeni", yazma: true, calis: async () => {
            const t = birim ? await b.arac.sec("Ne eklensin?", [{ deger: "g", etiket: `Görev: ${birim.ad} içine` }, ...(dep ? [{ deger: "b", etiket: `Birim: ${dep.ad} altına` }] : []), { deger: "d", etiket: "Departman" }]) : "d";
            return t === "g" ? gorevFormu(b, a, null, birim!) : t ? birimFormu(b, a, null, t === "b" ? dep! : null) : false;
          } },
          ...(r ? [{ ad: "Düzenle", fn: "duzenle" as const, yazma: true, calis: () => (r.g ? gorevFormu(b, a, r.g, birim!) : birimFormu(b, a, r.b!, null)) }] : []),
        ], "org.yaz"),
        ...(r ? yaz([silIslemi(b, "Sil", `${(r.b ?? r.g!).kod} ${(r.b ?? r.g!).ad} silinsin mi? Kodu yeniden kullanılmaz.`, () => (r.g ? org()["org:gorevSil"](r.g.id) : org()["org:birimSil"](r.b!.id)))], "org.sil") : []),
      ];
    },
  }),
  sekme<Bulgu>({
    ad: "Kontroller", anahtar: (r) => r.k, bos: "Eksik yok.",
    yukle: async (b) => {
      const k = await org()["org:kontrol"](b.firmaId!), es = k.eslesme.filter((x) => x.bagli < x.personelSayisi);
      return { satirlar: [
        ...es.map((x): Bulgu => ({ k: `e${x.gorev}`, konu: "Karttaki görev bağlanmamış", ad: x.gorev, sonuc: `${x.personelSayisi} kişi, ${x.oneriKod ? `öneri ${x.oneriKod}` : "katalogda yok"}`, renk: x.oneriKod ? undefined : "uyari" })),
        ...k.tanimsizGorevler.map((x): Bulgu => ({ k: `t${x.id}`, konu: "Yürürlükte görev tanımı yok", ad: `${x.kod} ${x.ad}`, sonuc: "Enter ile tanımını açın", renk: "uyari", gorev: x })),
        ...k.sgkKodsuzGorevler.map((x): Bulgu => ({ k: `s${x.id}`, konu: "SGK meslek kodu yok", ad: `${x.kod} ${x.ad}`, sonuc: "Şemada F4 ile yazılır", renk: "uyari" })),
      ], ozet: [cift("Görevi boş personel", k.gorevsizPersonel, k.gorevsizPersonel ? "uyari" : "iyi"), cift("Bağlanmamış yazım", es.length), cift("Tanımsız görev", k.tanimsizGorevler.length), cift("SGK kodsuz", k.sgkKodsuzGorevler.length)] };
    },
    kolonlar: [{ b: "Konu", d: (r) => r.konu }, { b: "Kayıt", d: (r) => r.ad, g: 50 }, { b: "Durum", d: (r) => r.sonuc, g: 50, renk: (r) => r.renk }],
    ac: (r, b) => { if (r.gorev) b.arac.ac(surumEkrani(r.gorev)); },
  }),
  sekme<[string, string, string]>({ ad: "Kod sözlüğü", anahtar: (r) => r[0], yukle: async () => ({ satirlar: KODLAR }), kolonlar: [{ b: "Varlık", d: (r) => r[0] }, { b: "Biçim", d: (r) => r[1] }, { b: "Örnek", d: (r) => r[2] }] }),
] };

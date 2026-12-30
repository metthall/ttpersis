/** Ücretlendirme terminal ekranı: gerçek veriye bağlıdır. */
import { sekme, type Ekran, type Kolon, type Renk } from "../tipler";
import { islemIzni } from "@/lib/alan-izin";
import { gecerliBant, type GorevSatiri, type UcretKademesi } from "@bordro/db/ucret-bant";
import type { UcretKararDurumu, UcretKararOzeti } from "@bordro/db/ucret-zam";
import { onayla, silIslemi } from "./ortak";

const KARAR_DURUM: Record<UcretKararDurumu, [string, Renk]> = { TASLAK: ["Taslak", "uyari"], UYGULANDI: ["Uygulandı", "iyi"], GERI_ALINDI: ["Geri alındı", "soluk"] };
/** Gerçek veri: ücret kararları. Taslak klasik görünümde hazırlanır; burada uygulanır, geri alınır, silinir. */
const kararlar = sekme<UcretKararOzeti>({
  ad: "Ücret kararları", anahtar: (r) => String(r.id), bos: "Karar yok. Zam taslağı klasik görünümde hazırlanır.",
  kolonlar: [{ b: "Karar", d: (r) => r.ad, g: 44 }, { b: "Yürürlük", d: (r) => r.yururluk, t: "tarih" }, { b: "Durum", d: (r) => KARAR_DURUM[r.durum][0], renk: (r) => KARAR_DURUM[r.durum][1] }, { b: "Kişi", d: (r) => r.kisi, t: "sayi" }, { b: "Net artış", d: (r) => r.farkNetKurus, t: "kurus" }, { b: "Brüt artış", d: (r) => r.farkBrutKurus, t: "kurus" }, { b: "Hazırlayan", d: (r) => r.olusturan }],
  yukle: async () => ({ satirlar: await window.api["ucret:kararlar"]() }),
  islemler: (r, _s, b) => {
    if (!r) return [];
    const uygular = islemIzni("personel.yaz") && islemIzni("alan.ucret.degistir");
    const bitti = (s: { kisi: number; yedek: string }) => `${s.kisi} kişinin ücreti değişti. ${s.yedek}.`;
    if (r.durum === "TASLAK") return [
      ...(uygular ? [{ ad: "Onayla ve uygula", yazma: true, calis: () => onayla(b, `"${r.ad}": ${r.kisi} kişinin ücreti değişsin mi?`, () => window.api["ucret:kararUygula"](r.id, r.surum), bitti, { tehlike: true }) }] : []),
      silIslemi(b, "Taslağı sil", `"${r.ad}" taslağı silinsin mi?`, () => window.api["ucret:kararSil"](r.id)),
    ];
    return r.durum === "UYGULANDI" && uygular ? [{ ad: "Geri al", yazma: true, calis: () => onayla(b, `"${r.ad}": ${r.kisi} kişinin ücreti eski tutarına dönsün mü?`, () => window.api["ucret:kararGeriAl"](r.id), bitti, { tehlike: true }) }] : [];
  },
});
export const ucretlendirme: Ekran = { baslik: "Ücretlendirme", sekmeler: [
  kararlar,
  sekme<GorevSatiri & { kademe: UcretKademesi | null }>({
    ad: "Görev ve kademe", anahtar: (r) => r.anahtar, bos: "Görev yok.",
    kolonlar: [{ b: "Görev", d: (r) => r.ad, g: 44 }, { b: "Çalışan", d: (r) => r.kisi, t: "sayi" }, { b: "Kademe", d: (r) => (r.kademe ? `${r.kademe.kod} ${r.kademe.ad}` : "Bağlı değil"), g: 44, renk: (r) => (r.kademe ? undefined : "uyari") },
      ...(["altKurus", "ortaKurus", "ustKurus"] as const).map((a, i): Kolon<GorevSatiri & { kademe: UcretKademesi | null }> => ({ b: `Net bant ${["alt", "orta", "üst"][i]}`, d: (r) => (r.kademe ? gecerliBant(r.kademe, "NET", new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }))?.[a] : undefined), t: "kurus" }))],
    yukle: async () => { const y = await window.api["ucret:yapi"](); return { satirlar: y.gorevler.map((g) => ({ ...g, kademe: y.kademeler.find((k) => k.id === g.kademeId) ?? null })), uyarilar: ["Kademe ve bantlar klasik görünümde düzenlenir."] }; },
    islemler: () => [],
  }),
] };

/**
 * Excel'den alma ekranlarının ortak parçası: sütun eşleştirme sekmesi (sayfa, başlık satırı, öneri, kayıtlı eşleştirme)
 * ve satır seçimi. Oturum bilgisi dosya açılınca kurulan ekranın kapanışındadır; ekran kapanınca kaybolur.
 */
import { pdksSablonCikar, pdksSablonUygula } from "@/components/PdksEslesmeTablosu";
import type { PdksEslesme, PdksGunGrubu, PdksSablon } from "@bordro/db/tipler";
import { sekme, type Baglam, type Cift, type Islem, type Kolon, type Secenek, type Sekme } from "../tipler";
import { api, bolum, cift, metin } from "./ortak";

export interface Dosya { dosya: string; sayfalar: readonly (string | { ad: string })[]; sayfa: string; baslikSatiri: number; basliklar: string[]; ornekler: string[][]; satirSayisi: number; gunGruplari?: PdksGunGrubu[] }
export interface EslesenAlan { alan: string; ad: string; grup?: string; zorunlu?: boolean | "yeni" | "kosullu"; aciklama?: string; /** Sabit değer verilebilir: liste ya da serbest metin */ sabit?: readonly Secenek[] | "serbest"; gunGrubu?: boolean }
export interface Oturum<D extends Dosya> { yol: string; d: D; es: PdksEslesme; kaynakId: number | null }
type Sablon = Pick<PdksSablon, "ad" | "baslikSatiri" | "eslesme">;

export interface EslesmeTanimi<D extends Dosya> {
  o: Oturum<D>;
  alanlar: () => EslesenAlan[];
  oku: (yol: string, sayfa?: string, satir?: number) => Promise<D>;
  oneri: (d: D) => PdksEslesme;
  sablon?: { liste: () => Promise<Sablon[]>; kaydet: (s: Sablon & { baslikSatiri: number }) => Promise<void>; sil: (ad: string) => Promise<void> };
  /** Lokasyon adıyla eşleştirme kaynağı seçilebilir; değer ilk önerilen kaynaktır. */
  kaynak?: string;
  eksik: () => string[];
  /** Alan başına dolu / uyumsuz sayıları (dosya denetlenebiliyorsa). */
  sayilar?: (b: Baglam) => Promise<Map<string, { dolu: number; uyumsuz: number; ornekler: string[] }>>;
  sonraki?: string;
  islemler?: (b: Baglam) => Islem[];
  /** Sayfa veya başlık satırı değişti. */
  sifirla?: () => void;
}

/** Anahtarı değişmedikçe aynı sonucu verir (denetim ve önizleme sekmeleri aynı sonucu paylaşır). */
export function onbellek<T>(anahtar: (b: Baglam) => string, getir: (b: Baglam) => Promise<T>) {
  let son: { a: string; s: Promise<T> } | null = null;
  return {
    al: (b: Baglam): Promise<T> => {
      const a = anahtar(b);
      if (son?.a !== a) { const s = getir(b); son = { a, s }; s.catch(() => { if (son?.s === s) son = null; }); }
      return son!.s;
    },
    sil: () => { son = null; },
  };
}

const harf = (i: number): string => (i < 26 ? "" : harf(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const ZORUNLU = { true: "Zorunlu", yeni: "Yeni kayıtta", kosullu: "Koşullu" } as Record<string, string>;
const sayfaAdi = (s: string | { ad: string }) => (typeof s === "string" ? s : s.ad);

export async function dosyaSec(b: Baglam): Promise<string | null> {
  const y = await api()["dosya:excelSec"]();
  b.arac.ileti(y ? "Dosya okunuyor…" : "Dosya seçilmedi.", y ? "vurgu" : "soluk");
  return y;
}

export function eslesmeSekmesi<D extends Dosya>(t: EslesmeTanimi<D>): Sekme<EslesenAlan> {
  const { o } = t;
  const degerMetni = (a: EslesenAlan): string => {
    const v = o.es[a.alan];
    if (!v) return "";
    if ("sabit" in v) return `sabit: ${(Array.isArray(a.sabit) ? a.sabit.find((x: Secenek) => x.deger === v.sabit)?.etiket : null) ?? v.sabit}`;
    return "onEk" in v ? `${v.onEk}1..31` : `${harf(v.sutun)}  ${o.d.basliklar[v.sutun] ?? ""}`;
  };
  const ornek = (a: EslesenAlan): string => { const v = o.es[a.alan]; return !v || "sabit" in v ? "" : ("onEk" in v ? o.d.gunGruplari?.find((g) => g.onEk === v.onEk)?.ornekler : o.d.ornekler[v.sutun])?.join(" | ") ?? ""; };
  const yenidenOku = async (b: Baglam, sayfa: string, satir: number, es?: (d: D) => PdksEslesme) => {
    b.arac.ileti("Dosya okunuyor…", "vurgu");
    o.d = await t.oku(o.yol, sayfa, satir);
    o.es = (es ?? t.oneri)(o.d);
    t.sifirla?.();
    b.arac.ileti(`${o.d.satirSayisi} satır okundu.`, "iyi");
    return true;
  };
  const alanSec = async (b: Baglam, a: EslesenAlan) => {
    const v = o.es[a.alan];
    const ilk = !v ? "" : "sabit" in v ? "sabit" : "onEk" in v ? `g:${v.onEk}` : `s:${v.sutun}`;
    const l: Secenek[] = [{ deger: "", etiket: "(eşleştirme yok)" }, ...(a.sabit ? [{ deger: "sabit", etiket: "Sabit değer yaz (her satıra aynısı)" }] : []),
      ...(a.gunGrubu ? (o.d.gunGruplari ?? []).map((g) => ({ deger: `g:${g.onEk}`, etiket: `${g.onEk}1..31  (${g.gunler.length} gün)` }))
        : o.d.basliklar.map((x, i) => ({ deger: `s:${i}`, etiket: `${harf(i).padEnd(3)}${x || "(başlıksız)"}${o.d.ornekler[i]?.[0] ? `   ör. ${o.d.ornekler[i]![0]!.slice(0, 30)}` : ""}` })))];
    const s = await b.arac.sec(a.ad, l, ilk);
    if (s === null) return false;
    if (s === "sabit") {
      const eski = v && "sabit" in v ? v.sabit : "";
      const d = Array.isArray(a.sabit) ? await b.arac.sec(`${a.ad}: sabit değer`, a.sabit as Secenek[], eski) : (await b.arac.form(`${a.ad}: sabit değer`, [{ ad: "d", etiket: "Değer", zorunlu: true }], { d: eski }))?.d;
      if (!d) return false;
      o.es = { ...o.es, [a.alan]: { sabit: d } };
    } else {
      const { [a.alan]: _, ...kalan } = o.es;
      o.es = !s ? kalan : { ...kalan, [a.alan]: s.startsWith("g:") ? { onEk: s.slice(2) } : { sutun: Number(s.slice(2)) } };
    }
    return true;
  };
  type Ek = { sayi?: Awaited<ReturnType<NonNullable<EslesmeTanimi<D>["sayilar"]>>> };
  let sayi: Ek["sayi"];
  return sekme<EslesenAlan>({
    ad: "1. Sütun eşleştirme", anahtar: (r) => r.alan, sabit: 1,
    yukle: async (b) => {
      const eksik = t.eksik();
      let uyari: string | null = null;
      sayi = undefined;
      if (t.sayilar && !eksik.length) try { sayi = await t.sayilar(b); } catch (e) { uyari = e instanceof Error ? e.message : String(e); }
      const kaynakAd = t.kaynak && o.kaynakId ? (await api()["lokasyon:kaynakListe"]()).find((k) => k.id === o.kaynakId)?.ad : null;
      const sorun = sayi ? [...sayi.values()].reduce((n, x) => n + x.uyumsuz, 0) : 0;
      return {
        satirlar: t.alanlar(),
        ozet: [["Dosya", o.d.dosya], ["Sayfa", o.d.sayfa], ["Başlık satırı", String(o.d.baslikSatiri)], ["Satır", String(o.d.satirSayisi)], ["Eşleşen", `${Object.keys(o.es).length}/${t.alanlar().length}`], ...(kaynakAd ? [["Lokasyon adları", kaynakAd] as Cift] : []), ...(sorun ? [["Uyumsuz hücre", String(sorun), "hata"] as Cift] : [])],
        uyarilar: [...(eksik.length ? [`Eksik: ${eksik.join(", ")}`] : []), ...(uyari ? [uyari] : []), ...(!eksik.length ? [t.sonraki ?? "Eşleştirme tamam. Ctrl → ile önizlemeye geçin."] : [])],
      };
    },
    kolonlar: (): Kolon<EslesenAlan>[] => [
      { b: "Alan", d: (r) => r.ad, g: 34 }, { b: "Gerekli", d: (r) => ZORUNLU[String(r.zorunlu)] ?? "", renk: (r) => (r.zorunlu === true && !o.es[r.alan] ? "hata" : "soluk") },
      { b: "Excel sütunu", d: degerMetni, g: 36, renk: (r) => (o.es[r.alan] ? "iyi" : "soluk") }, { b: "Örnek", d: ornek, g: 44 },
      ...(sayi ? [{ b: "Dolu", d: (r) => sayi!.get(r.alan)?.dolu, t: "sayi" }, { b: "Uyumsuz", d: (r) => sayi!.get(r.alan)?.uyumsuz || null, t: "sayi", renk: () => "hata" }] satisfies Kolon<EslesenAlan>[] : []),
      { b: "Bölüm", d: (r) => r.grup },
    ],
    ayrinti: (r) => [bolum(r.ad, [cift("Sütun", degerMetni(r)), cift("Örnek", ornek(r)), ...(r.aciklama ? [cift("Açıklama", r.aciklama)] : [])]), ...(sayi?.get(r.alan)?.ornekler.length ? [bolum("Uyumsuz hücreler", sayi.get(r.alan)!.ornekler.map((x) => cift("!", x, "hata")))] : [])],
    ac: (r, b) => alanSec(b, r),
    islemler: (r, _s, b) => [
      ...(r ? [{ ad: `Sütun seç: ${r.ad}`, fn: "duzenle" as const, calis: () => alanSec(b, r) }, ...(o.es[r.alan] ? [{ ad: "Bu alanın eşleştirmesini kaldır", fn: "sil" as const, calis: () => { const { [r.alan]: _, ...k } = o.es; o.es = k; return true; } }] : [])] : []),
      ...(o.d.sayfalar.length > 1 ? [{ ad: "Excel sayfasını değiştir", calis: async () => { const s = await b.arac.sec("Excel sayfası", o.d.sayfalar.map((x) => ({ deger: sayfaAdi(x), etiket: sayfaAdi(x) })), o.d.sayfa); return s && s !== o.d.sayfa ? yenidenOku(b, s, o.d.baslikSatiri) : false; } }] : []),
      { ad: "Başlık satırını değiştir", calis: async () => { const d = await b.arac.form("Başlık satırı", [{ ad: "n", etiket: "Sütun adlarının satırı", zorunlu: true, denetle: (x) => (/^[1-9]\d{0,3}$/.test(x) ? null : "1 veya daha büyük bir satır numarası yazın") }], { n: String(o.d.baslikSatiri) }); return d ? yenidenOku(b, o.d.sayfa, Number(d.n)) : false; } },
      { ad: "Önerilen eşleştirmeye dön", calis: () => { o.es = t.oneri(o.d); return true; } },
      ...(t.sablon ? [
        { ad: "Kayıtlı eşleştirmeyi uygula", calis: async () => {
          const l = await t.sablon!.liste();
          if (!l.length) { b.arac.ileti("Kayıtlı eşleştirme yok.", "uyari"); return false; }
          const ad = await b.arac.sec("Kayıtlı eşleştirmeler", l.map((x) => ({ deger: x.ad, etiket: x.ad })));
          const s = l.find((x) => x.ad === ad);
          if (!s) return false;
          let eksik: string[] = [];
          const uygula = (d: D) => { const x = pdksSablonUygula(s as PdksSablon, d.basliklar, d.gunGruplari ?? []); eksik = x.eksik; return x.eslesme; };
          if (s.baslikSatiri && s.baslikSatiri !== o.d.baslikSatiri) await yenidenOku(b, o.d.sayfa, s.baslikSatiri, uygula); else o.es = uygula(o.d);
          b.arac.ileti(eksik.length ? `Dosyada bulunamayan sütunlar: ${eksik.join(", ")}` : `"${s.ad}" uygulandı.`, eksik.length ? "uyari" : "iyi");
          return true;
        } },
        { ad: "Eşleştirmeyi kaydet", yazma: true, calis: async () => { const d = await b.arac.form("Eşleştirmeyi kaydet", [{ ad: "ad", etiket: "Ad", zorunlu: true, ipucu: "aynı ad üzerine yazar" }], { ad: "" }, { kaydet: (x) => t.sablon!.kaydet({ ad: x.ad!, baslikSatiri: o.d.baslikSatiri, eslesme: pdksSablonCikar(o.es, o.d.basliklar) }) }); if (d) b.arac.ileti(`"${d.ad}" kaydedildi.`, "iyi"); return false; } },
        { ad: "Kayıtlı eşleştirmeyi sil", yazma: true, calis: async () => { const l = await t.sablon!.liste(); const ad = l.length ? await b.arac.sec("Hangisi silinsin?", l.map((x) => ({ deger: x.ad, etiket: x.ad }))) : null; if (!ad || !(await b.arac.onay(`"${ad}" eşleştirmesi silinsin mi?`, { tehlike: true }))) return false; await t.sablon!.sil(ad); b.arac.ileti("Silindi.", "iyi"); return false; } },
      ] : []),
      ...(t.kaynak ? [{ ad: "Lokasyonu isimle eşleştir: isim kaynağı seç", calis: async () => {
        const l = await api()["lokasyon:kaynakListe"]();
        const s = await b.arac.sec("Lokasyon isim kaynağı", [{ deger: "", etiket: "(kullanma, lokasyon koduyla eşleştir)" }, ...l.map((k) => ({ deger: String(k.id), etiket: k.ad }))], metin(o.kaynakId ?? l.find((k) => k.ad.toLocaleLowerCase("tr") === t.kaynak!.toLocaleLowerCase("tr"))?.id));
        if (s === null) return false;
        o.kaynakId = s ? Number(s) : null;
        return true;
      } }] : []),
      ...(t.islemler?.(b) ?? []),
    ],
  });
}

/** Önizleme satırlarında "Aktar" sütunu: Enter açıp kapatır, elle verilen karar varsayılanı ezer. */
export function secim<R>(anahtar: (r: R) => string, uygun: (r: R) => boolean, varsayilan: (r: R) => boolean = uygun) {
  const elle = new Map<string, boolean>();
  const secili = (r: R) => uygun(r) && (elle.get(anahtar(r)) ?? varsayilan(r));
  const yaz = (l: R[], d: boolean) => { for (const r of l) if (uygun(r)) elle.set(anahtar(r), d); return true; };
  return {
    secili,
    sifirla: () => elle.clear(),
    kolon: { b: "Aktar", d: (r) => (secili(r) ? "[x]" : uygun(r) ? "[ ]" : ""), renk: (r) => (secili(r) ? "iyi" : "soluk") } as Kolon<R>,
    ac: (r: R, b: Baglam) => { if (!uygun(r)) { b.arac.ileti("Bu satır aktarılamaz; nedeni ayrıntıda.", "uyari"); return false; } return yaz([r], !secili(r)); },
    islemler: (l: R[]): Islem[] => { const u = l.filter(uygun); return u.length ? [{ ad: `Aktarıma al (${u.length} satır)`, calis: () => yaz(u, true) }, { ad: `Aktarımdan çıkar (${u.length} satır)`, calis: () => yaz(u, false) }] : []; },
  };
}

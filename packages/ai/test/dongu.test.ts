import { describe, expect, it } from "vitest";
import { gecmisBloklari, hataCevir } from "../src/claude.js";
import { turCalistir, type TurAyari } from "../src/dongu.js";
import { SaglayiciHatasi, type Blok, type Durma, type Mesaj, type ModelIstegi, type Saglayici } from "../src/saglayici.js";
import { skillCoz, skilleriOku } from "../src/skill.js";

const kullanim = { girdi: 1, cikti: 1, onbellek: 0 };
const metin = (t: string): Blok => ({ type: "text", text: t });
const arac = (id: string, ad = "x"): Blok => ({ type: "tool_use", id, name: ad, input: { a: 1 } });
type Adim = [Durma, ...Blok[]] | SaglayiciHatasi;

function kur(adimlar: Adim[], ek: Partial<TurAyari> = {}) {
  const istekler: Mesaj[][] = [], saklanan: Mesaj[] = [], olay: string[] = [];
  const saglayici: Saglayici = {
    model: "sahte",
    async uret(i: ModelIstegi) {
      istekler.push(structuredClone(i.mesajlar));
      const a = adimlar.length > 1 ? adimlar.shift()! : adimlar[0]!;
      if (a instanceof SaglayiciHatasi) throw a;
      const [durma, ...bloklar] = a;
      return { bloklar, durma, model: "sahte", kullanim };
    },
  };
  const calistir = () => turCalistir({
    saglayici, sistem: "s", araclar: [], gecmis: [{ role: "user", content: [metin("soru")] }], sinyal: new AbortController().signal, metin: () => {},
    aracYurut: async (c) => { olay.push(c.ad); return { metin: `sonuç ${c.id}`, hata: false }; },
    kaydet: async (m) => { saklanan.push(...m); }, dusunceAtildi: async () => { olay.push("dusunce-atildi"); }, ...ek,
  });
  return { calistir, istekler, saklanan, olay };
}

describe("asistan döngüsü", () => {
  it("araçları çalıştırır; geçmişe yalnız sonuna eklenir ve bloklar değişmez", async () => {
    const dusunce: Blok = { type: "thinking", thinking: "", signature: "imza" };
    const k = kur([["arac", dusunce, arac("1", "a"), arac("2", "b")], ["bitti", metin("yanıt")]]);
    expect(await k.calistir()).toEqual({ durma: "bitti" });
    expect(k.olay).toEqual(["a", "b"]);
    expect(k.istekler[1]!.slice(0, 1)).toEqual(k.istekler[0]);
    expect(k.istekler[1]![1]).toEqual({ role: "assistant", content: [dusunce, arac("1", "a"), arac("2", "b")] });
    expect(k.saklanan.map((m) => m.role)).toEqual(["assistant", "user", "assistant"]);
  });
  it("ret: yanıt saklanmaz, araç çalışmaz; uzunluk sınırında yarım araç çağrısı atılır", async () => {
    const r = kur([["ret", metin("yarım"), arac("1")]]);
    expect(await r.calistir()).toEqual({ durma: "ret" });
    expect([r.saklanan, r.olay]).toEqual([[], []]);
    const s = kur([["sinir", metin("uzun"), arac("1")]]);
    expect(await s.calistir()).toEqual({ durma: "sinir" });
    expect(s.saklanan).toEqual([{ role: "assistant", content: [metin("uzun")] }]);
    expect(s.olay).toEqual([]);
  });
  it("sonsuz araç isteği sınırda durur ve modele haber verilir", async () => {
    const k = kur([["arac", arac("1")]], { enCokAdim: 3 });
    expect(await k.calistir()).toEqual({ durma: "sinir" });
    expect(k.olay).toHaveLength(3);
    expect(JSON.stringify(k.istekler.at(-1)!.at(-1))).toContain("Araç kullanma sınırına gelindi");
  });
  it("geçersiz kalan düşünme blokları bir kez atılıp sürdürülür; ikinci kez olursa hata", async () => {
    const h = new SaglayiciHatasi("gecmis", "x");
    const gecmis: Mesaj[] = [{ role: "user", content: [metin("1")] }, { role: "assistant", content: [{ type: "thinking", signature: "eski" }, metin("2")] }, { role: "user", content: [metin("3")] }];
    const k = kur([h, ["bitti", metin("tamam")]], { gecmis });
    expect(await k.calistir()).toEqual({ durma: "bitti" });
    expect(k.olay).toEqual(["dusunce-atildi"]);
    expect(JSON.stringify(k.istekler[1])).not.toContain("thinking");
    await expect(kur([h], { gecmis }).calistir()).rejects.toBe(h);
  });
  it("kullanıcı durdurursa sonucu alınan araç adımı saklanmaz", async () => {
    const iptal = new AbortController();
    const k = kur([["arac", arac("1")], ["bitti", metin("x")]], { sinyal: iptal.signal, aracYurut: async () => { iptal.abort(); return { metin: "", hata: false }; } });
    await expect(k.calistir()).rejects.toThrow();
    expect(k.saklanan).toEqual([]);
  });
  it("yedek modele geçişte sınırdan önceki düşünme ve araç blokları atılır", () => {
    const f: Blok = { type: "fallback" }, d: Blok = { type: "thinking" };
    expect(gecmisBloklari([d, metin("a"), arac("1"), f, d, arac("2")])).toEqual([metin("a"), f, d, arac("2")]);
    expect(gecmisBloklari([d, metin("a")])).toEqual([d, metin("a")]);
  });
  it("bilinmeyen hata olduğu gibi kalır (iptal gibi)", () => { const e = new Error("x"); expect(hataCevir(e)).toBe(e); });
});

describe("skill dosyaları", () => {
  const liste = skilleriOku();
  it("hepsi okunur; ad ve komut tekil", () => {
    expect(liste.map((s) => s.ad)).toEqual(["aylik-rapor", "bordro-aciklama", "bordro-denetimi", "calisan-sorusu", "gorsel-rapor", "hizli-hesap", "izin-durumu", "yonetici-gorsel-ozet"]);
    expect(new Set(liste.map((s) => s.komut)).size).toBe(liste.length);
  });
  it("hesap betiği çağırmaz: rakam yalnız programdan gelir", () => { for (const s of liste) expect(s.metin).not.toMatch(/bordro\.py|python/i); });
  it("bozuk başlık reddedilir", () => {
    expect(() => skillCoz("başlıksız")).toThrow();
    expect(() => skillCoz("---\nname: Büyük Ad\ndescription: x\n---\nmetin")).toThrow();
  });
});

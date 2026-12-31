/** Sunucudaki küçük yerel model: araç seçimi, kısaltma, istek boyu. */
import { describe, expect, it } from "vitest";
import { skilleriOku } from "@bordro/ai";
import { eylemKumesi, programKumesi } from "./yardimci-kume.js";
import { aracSec, hafifGecmis, hafifKume, hafifSigar, hafifYonerge, sonucKisalt } from "../src/ai/hafif.js";
import { hafifMi } from "../src/ai/modeller.js";

const kume = programKumesi(), sec = (s: string, x = {}) => aracSec(kume.araclar, s, x).map((a) => a.ad);

describe("kısa düzen", () => {
  it.each([
    ["Ekim puantaj tablosunu oku", "puantaj_tablosu"], ["Dün mağazada kim kaçta gelmiş", "puantaj_tablosu"], ["Personel A'nın kasım maaşı ne kadar", "bordro_ayi"],
    ["Kasım bordrosunda toplam brüt", "bordro_ayi"], ["Kimin kaç gün yıllık izni kaldı", "izin_durumu"], ["Bu yıl kimler rapor aldı", "sgk_raporlari"], ["Kasımda avans alanlar", "avans_kayitlari"],
    ["Fazla mesai yapanları listele", "mesai_ayi"], ["Geçen ay en çok satan satıcı", "satis_performansi"], ["Kasım primleri", "prim_ayi"], ["Prim basamakları nedir", "prim_kurallari"],
    ["Personel A bugün çıkarsa kıdem tazminatı ne olur", "cikis_onizle"], ["Asgari ücret ve SGK tavanı", "yasal_parametreler"], ["Netten brüte 45000 hesapla", "hizli_hesap"],
    ["İcra dosyaları", "hukuk"], ["Arabuluculuk toplantıları", "hukuk"], ["Bu hafta vadesi gelen ödemeler", "finans_odemeleri"], ["Banka maaş listesinde IBAN'ı eksik olanlar", "maas_listesi"],
    ["Mağazaların personel maliyeti ve cirosu", "magaza_reel_maliyet"], ["Firmaların toplam maliyeti", "konsolide_maliyet"], ["Muhtasar özeti", "beyanname_ozeti"], ["Taşeron faturaları", "taseron"],
    ["Multinet yüklemesi", "multinet"], ["Norm kadroya göre eksik mağazalar", "norm_kadro"], ["Organizasyon şeması", "organizasyon"], ["Takvimde yarın ne var", "takvim"],
    ["Bu ay işe girenler ve ayrılanlar", "ay_ayrintisi"], ["Bu kaydı kim değiştirdi", "degisiklik_kayitlari"], ["Eksik gün mutabakatında fark olanlar", "eksik_gun"], ["İkinci ödemeler", "odeme_takibi"],
    ["Tahakkuk icmali", "tahakkuk_kesinti"], ["Veri kaynaklarında hata var mı", "veri_kaynaklari"], ["Hangi firmalar var", "firmalar"], ["Kaç çalışanımız var", "ay_ozeti"], ["İş analizi raporu", "is_analizi"], ["Dün kim geç kaldı", "puantaj_tablosu"], ["Kaç kişi istifa etti", "ay_ayrintisi"], ["Zam alanlar", "kisi_gecmisi"],
  ])("%s → %s", (soru, arac) => { expect(sec(soru)).toContain(arac); });

  it("az araç gider; kişi isteyen araç personel aramasıyla gelir; ağır araçlar girmez", () => {
    for (const s of ["maaş", "Kasım puantaj izin mesai prim satış maliyet rapor", "merhaba"]) expect(sec(s).length).toBeLessThanOrEqual(6);
    expect(sec("Personel A'nın maaşı")).toContain("personel_ara");
    expect(sec("rapor sql sorgu grafik kayıtları göster")).not.toContain("sql_sorgula");
    expect(sec("grafik rapor poster koyu neon ısı haritası")).not.toContain("gorsel_rapor");
    expect(sec("peki ekimde?", { onceki: ["prim_ayi"] })).toContain("prim_ayi");
    expect(sec("buradakileri özetle", { sayfa: "ofisTakvim" })).toContain("takvim");
  });
  it("kısa listesi olan agentın araçlarına dokunulmaz", () => {
    const l = kume.araclar.filter((a) => ["rapor", "sql_sorgula", "takvim"].includes(a.ad));
    expect(aracSec(l, "ilgisiz")).toEqual(l);
  });
  it("yönerge ve araçlar yavaş işlemcide bir dakikada okunur", () => {
    for (const s of ["Kasım bordrosunda toplam brüt", "Ekim puantaj tablosunu oku", "Multinet taşeron finans hukuk"]) expect((hafifYonerge() + JSON.stringify(hafifKume(kume, s).tanimlar)).length).toBeLessThan(8_500);
  });
  it("seçilmeyen araç çalıştırılmaz", async () => {
    expect(await hafifKume(kume, "takvim").yurut({} as never, { ad: "sql_sorgula", girdi: {} })).toMatchObject({ hata: true });
  });
  it("uzun sonuç kesilir: toplam ve sütun adları kalır, kesildiği yazar", () => {
    const ham = JSON.stringify([{ firma: "KX", sonuc: { toplam: 400, brut_tl: "123.45", kolonlar: ["ad", "net"], satirlar: Array.from({ length: 400 }, (_, i) => [`Personel ${i}`, `${i}.00`]) } }]);
    const [veri, not] = sonucKisalt(ham).split("\n") as [string, string], v = JSON.parse(veri);
    expect(veri.length).toBeLessThanOrEqual(6_000); expect(not).toContain("kısaltıldı");
    expect(v[0].sonuc).toMatchObject({ toplam: 400, brut_tl: "123.45", kolonlar: ["ad", "net"] });
    expect(v[0].sonuc.satirlar[0]).toEqual(["Personel 0", "0.00"]); expect(v[0].sonuc.satirlar.length).toBeGreaterThan(50);
    expect(sonucKisalt("{}")).toBe("{}"); expect(sonucKisalt("x".repeat(9_000)).length).toBeLessThan(6_400);
  });
  it("firma kimliği zorunlu araç, kimlikleri veren araçla gider", () => { expect(sec("Kasım bordrosunda toplam brüt")).toContain("firmalar"); });
  it("komutta yöntemin adını andığı araçlar gelir", () => {
    const s = skilleriOku().find((x) => x.komut === "denetle")!;
    for (const ad of ["bordro_ayi", "izin_kayitlari", "avans_kayitlari"]) expect(sec("/denetle kasım", { yontem: s.metin })).toContain(ad);
  });
  it("agentta sayılan her işin aracı gelir", () => {
    const l = [...kume.araclar, ...eylemKumesi()], a = (s: string) => aracSec(l, s, { agent: true }).map((x) => x.ad);
    expect(a("Dünkü puantajı denetle, sorunlu mağaza için görev aç ve bölge müdürüne e-posta gönder")).toEqual(expect.arrayContaining(["puantaj_tablosu", "gorev_ac", "eposta_hazirla"]));
    expect(a("Bordrodaki hataları, avansları, izinleri ve mesaileri kontrol et; bana bildirim gönder")).toEqual(expect.arrayContaining(["bordro_ayi", "avans_kayitlari", "izin_kayitlari", "mesai_ayi", "uyari_ver"]));
  });
  it("sonuç aracı kısa listede hep kalır", () => {
    const ver = { ad: "sonuc_ver", etiket: "", modul: "", aciklama: "", sayfa: null, girdi: { shape: {} } } as unknown as (typeof kume.araclar)[number];
    expect(aracSec([...kume.araclar, ver], "Kasım bordrosu", { agent: true }).at(-1)!.ad).toBe("sonuc_ver");
  });
  it.each([[2, 300], [5, 100], [8, 60], [12, 40]])("%i firmalı sonuçta her firmanın adı ve toplamı kalır", (firma, satir) => {
    const ham = Array.from({ length: firma }, (_, f) => ({ firmaId: f + 1, firma: `F${f}`, sonuc: { toplam: satir, brut_tl: `${f}00.00`, kolonlar: ["ad", "net"], satirlar: Array.from({ length: satir }, (_, i) => [`Personel ${i}`, `${i}.00`]) } }));
    const [veri, not] = sonucKisalt(JSON.stringify(ham)).split("\n") as [string, string], v = JSON.parse(veri);
    expect(v.map((x: any) => [x.firma, x.sonuc.brut_tl])).toEqual(ham.map((x) => [x.firma, x.sonuc.brut_tl]));
    expect(v[0].sonuc.gosterilen).toBe(v[0].sonuc.satirlar.length); expect(not).not.toContain("Şu firmalar");
  });
  it("firma düşmek zorundaysa adı yazılır", () => {
    const y = sonucKisalt(JSON.stringify(Array.from({ length: 40 }, (_, f) => ({ firma: `F${f}`, sonuc: { not: "x".repeat(300) } }))));
    expect(y).toContain("Şu firmalar hiç yok"); expect(y).toContain("F39");
  });
  it("yazı listesi de kısalır, sonuç bozulmaz", () => {
    const y = sonucKisalt(JSON.stringify({ uyarilar: Array.from({ length: 200 }, (_, i) => `Personel ${i}: ${"uzun uyarı ".repeat(8)}`), toplam: { brut_tl: "9.00" } }));
    expect(JSON.parse(y.split("\n")[0]!).toplam).toEqual({ brut_tl: "9.00" });
  });
  it("geçmişten son iki soru ve yanıtı gider; uzun metin reddedilir", () => {
    const m = (rol: "user" | "assistant", metin: string) => ({ rol, metin }), yazi = (l: ReturnType<typeof hafifGecmis>) => l.map((x) => (x.content[0] as unknown as { text: string }).text);
    expect(yazi(hafifGecmis([m("user", "s1"), m("assistant", "y1"), m("user", "s2"), m("assistant", "a"), m("assistant", "b"), m("assistant", "c"), m("assistant", "y2"), m("user", "s3"), m("assistant", "y3")]))).toEqual(["s2", "y2", "s3", "y3"]);
    expect(() => hafifSigar("x".repeat(8_001))).toThrow("uzun");
  });
  it("yalnız sunucunun kendi adresi kısa düzendir", () => {
    const h = (adres: string | null, tur: "yerel" | "openai" = "yerel") => hafifMi({ tur, adres });
    expect([h("http://localhost:11434/v1"), h("http://127.0.0.1:11434/v1"), h("http://[::1]:11434/v1")]).toEqual([true, true, true]);
    expect([h("http://192.168.1.20:11434/v1"), h("http://localhost.ornek.test/v1"), h(null, "openai")]).toEqual([false, false, false]);
  });
});

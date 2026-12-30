/** Sunucudaki küçük yerel model: araç seçimi, kısaltma, istek boyu. */
import { describe, expect, it } from "vitest";
import { programKumesi } from "./yardimci-kume.js";
import { aracSec, hafifGecmis, hafifKume, hafifYonerge, sonucKisalt } from "../src/ai/hafif.js";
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
    ["Tahakkuk icmali", "tahakkuk_kesinti"], ["Veri kaynaklarında hata var mı", "veri_kaynaklari"], ["Hangi firmalar var", "firmalar"], ["Kaç çalışanımız var", "ay_ozeti"], ["İş analizi raporu", "is_analizi"],
  ])("%s → %s", (soru, arac) => { expect(sec(soru)).toContain(arac); });

  it("az araç gider; kişi isteyen araç personel aramasıyla gelir; ağır araçlar girmez", () => {
    for (const s of ["maaş", "Kasım puantaj izin mesai prim satış maliyet rapor", "merhaba"]) expect(sec(s).length).toBeLessThanOrEqual(5);
    expect(sec("Personel A'nın maaşı")).toContain("personel_ara");
    expect(sec("rapor sql sorgu grafik kayıtları göster")).not.toContain("sql_sorgula");
    expect(sec("peki ekimde?", { onceki: ["prim_ayi"] })).toContain("prim_ayi");
    expect(sec("buradakileri özetle", { sayfa: "ofisTakvim" })).toContain("takvim");
  });
  it("kısa listesi olan agentın araçlarına dokunulmaz", () => {
    const l = kume.araclar.filter((a) => ["rapor", "sql_sorgula", "takvim"].includes(a.ad));
    expect(aracSec(l, "ilgisiz")).toEqual(l);
  });
  it("yönerge ve araçlar yavaş işlemcide bir dakikada okunur", () => {
    for (const s of ["Kasım bordrosunda toplam brüt", "Ekim puantaj tablosunu oku", "Multinet taşeron finans hukuk"]) expect((hafifYonerge() + JSON.stringify(hafifKume(kume, s).tanimlar)).length).toBeLessThan(7_500);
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
  it("geçmişten yalnız son yazılar gider, kullanıcıyla başlar", () => {
    const g = hafifGecmis([1, 2, 3, 4, 5, 6, 7].map((i) => ({ rol: i % 2 ? "user" as const : "assistant" as const, metin: `m${i}` })));
    expect(g.map((m) => (m.content[0] as unknown as { text: string }).text)).toEqual(["m5", "m6", "m7"]);
  });
  it("yalnız sunucunun kendi adresi kısa düzendir", () => {
    const h = (adres: string | null, tur: "yerel" | "openai" = "yerel") => hafifMi({ tur, adres });
    expect([h("http://localhost:11434/v1"), h("http://127.0.0.1:11434/v1"), h("http://[::1]:11434/v1")]).toEqual([true, true, true]);
    expect([h("http://192.168.1.20:11434/v1"), h("http://localhost.ornek.test/v1"), h(null, "openai")]).toEqual([false, false, false]);
  });
});

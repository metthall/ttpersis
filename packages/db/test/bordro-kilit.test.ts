import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Veritabani, bordroGetir, donemKilidiAc, donemKilitle, ekle, kisiKilidi, kisiKilitleri, puantajKaydet } from "../src/index.js";

describe("Tek bordro kilidi", () => {
  let vt: Veritabani, f: number, disFirma: number, s1: number, s2: number, a: number, b: number, c: number, dis: number;
  beforeEach(() => {
    vt = new Veritabani(":memory:", { kullanici: "test" }); vt.migrasyonUygula();
    f = ekle(vt, "firma", { kod: "K", unvan: "Kurgusal Firma" });
    disFirma = ekle(vt, "firma", { kod: "D", unvan: "Diğer Kurgusal Firma" });
    s1 = ekle(vt, "sube", { firma_id: f, kod: "1", ad: "Şube A" });
    s2 = ekle(vt, "sube", { firma_id: f, kod: "2", ad: "Şube B" });
    const sd = ekle(vt, "sube", { firma_id: disFirma, kod: "1", ad: "Dış Şube" });
    const kisi = (firma: number, sube: number, ad: string) => ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad, soyad: "Örnek", ise_giris: "2026-01-01", ucret_kurus: 4741329, bes_uygula: 0 });
    a = kisi(f, s1, "Personel A"); b = kisi(f, s1, "Personel B"); c = kisi(f, s2, "Personel C"); dis = kisi(disFirma, sd, "Personel D");
  });
  afterEach(() => vt.kapat());
  const oku = (ay = 11) => bordroGetir(vt, f, 2026, ay);
  const kilit = (idler: number[], deger: boolean, ay = 11) => kisiKilidi(vt, f, 2026, ay, idler, deger);
  const kayitlar = (ay = 11) => vt.tum("SELECT b.* FROM bordro_satiri b JOIN bordro_donemi d ON d.id=b.donem_id WHERE d.yil=2026 AND d.ay=:a ORDER BY b.id", { a: ay });

  it("kişi kilidi kayıtlı hesabı dondurur, diğer kişiyi serbest bırakır", () => {
    kilit([a], true);
    const eski = oku().satirlar.find((s) => s.personelId === a)!;
    expect(eski.kayitli).toBe(true); expect(eski.kilitli).toBe(true);
    vt.calistir("UPDATE personel SET ucret_kurus=5123456 WHERE id=:id", { id: a });
    expect(oku().satirlar.find((s) => s.personelId === a)!.sonuc).toEqual(eski.sonuc);
    expect(oku().satirlar.find((s) => s.personelId === a)!.ucretKurus).toBe(eski.ucretKurus);
    expect(() => puantajKaydet(vt, f, 2026, 11, [{ personelId: a, puantaj: eski.puantaj }])).toThrow(/kilitli/);
    const acik = oku().satirlar.find((s) => s.personelId === b)!;
    expect(acik.kilitli).toBe(false);
    expect(() => puantajKaydet(vt, f, 2026, 11, [{ personelId: b, puantaj: { ...acik.puantaj, primGunu: 25 } }])).not.toThrow();
  });
  it("Kasım ay kilidinden tek kişi açılır; diğerleri ve kilitli Aralık aynen korunur", () => {
    donemKilitle(vt, f, 2026, 11); donemKilitle(vt, f, 2026, 12);
    const aralik = kayitlar(12), diger = oku().satirlar.find((s) => s.personelId === b)!.sonuc;
    kilit([a], false);
    const son = oku();
    expect(son.durum).toBe("TASLAK");
    expect(son.satirlar.find((s) => s.personelId === a)!.kilitli).toBe(false);
    expect(son.satirlar.filter((s) => s.personelId !== a).every((s) => s.kilitli)).toBe(true);
    expect(son.satirlar.find((s) => s.personelId === b)!.sonuc).toEqual(diger);
    expect(kayitlar(12)).toEqual(aralik);
    const acik = son.satirlar.find((s) => s.personelId === a)!;
    expect(() => puantajKaydet(vt, f, 2026, 11, [{ personelId: a, puantaj: { ...acik.puantaj, primGunu: 23 } }])).not.toThrow();
  });
  it("şube ve çoklu kişi aynı kilidi kullanır; tüm kişiler kilitlenince firma kilitlidir", () => {
    kisiKilidi(vt, f, 2026, 11, { kapsam: "SUBE", subeId: s1 }, true); expect(oku().durum).toBe("TASLAK");
    kilit([c], true); expect(oku().durum).toBe("KİLİTLİ");
    const digerSube = oku().satirlar.find((s) => s.personelId === c)!.sonuc;
    kilit([a, b], false);
    expect(kisiKilitleri(vt, f, 2026, 11)).toEqual([c]);
    expect(oku().satirlar.find((s) => s.personelId === c)!.sonuc).toEqual(digerSube);
    expect(oku().satirlar.filter((s) => s.subeId === s1).every((s) => !s.kilitli)).toBe(true);
  });
  it("yinelenen kilitleme kayıtlı bordroyu yeniden hesaplamaz", () => {
    kilit([a], true); const once = kayitlar();
    vt.calistir("UPDATE personel SET ucret_kurus=5234567 WHERE id=:id", { id: a });
    kilit([a, a], true);
    expect(kayitlar()).toEqual(once);
  });
  it("yabancı kişi tüm işlemi geri alır", () => {
    expect(() => kilit([a, dis], true)).toThrow(/firmada/);
    expect(kisiKilitleri(vt, f, 2026, 11)).toEqual([]); expect(kayitlar()).toEqual([]);
  });
  it("firma kilidini eski kanaldan açmak da kişi kilitlerini kaldırır", () => {
    kisiKilidi(vt, f, 2026, 11, { kapsam: "FIRMA" }, true); donemKilidiAc(vt, f, 2026, 11);
    expect(kisiKilitleri(vt, f, 2026, 11)).toEqual([]);
    expect(oku().satirlar.every((s) => !s.kilitli)).toBe(true);
  });
  it("ay içi bağlı satır donmuş önceki hesabı kullanır; kilitli sonraki satırı dolaylı değiştirmez", () => {
    const kisi = vt.calistir("INSERT INTO kisi(tc_kimlik_no,ad,soyad) VALUES ('10000000146','Personel','Örnek')").sonId;
    vt.calistir("UPDATE personel SET kisi_id=:k,isten_cikis='2026-11-15' WHERE id=:id", { k: kisi, id: a });
    vt.calistir("UPDATE personel SET kisi_id=:k,ise_giris='2026-11-16' WHERE id=:id", { k: kisi, id: b });
    kilit([a], true);
    const eski = oku().satirlar.find((s) => s.personelId === a)!;
    vt.calistir("UPDATE personel SET ucret_kurus=5234567 WHERE id=:id", { id: a });
    const sonraki = oku().satirlar.find((s) => s.personelId === b)!;
    expect(sonraki.devirMatrah).toBe(String(eski.sonuc!.devirMatrahSonra));
    puantajKaydet(vt, f, 2026, 11, [{ personelId: b, puantaj: { ...sonraki.puantaj, primGunu: 10 } }]);
    expect(oku().satirlar.find((s) => s.personelId === a)!.sonuc).toEqual(eski.sonuc);
    kilit([b], true); kilit([a], false);
    const once = kayitlar();
    const acik = oku().satirlar.find((s) => s.personelId === a)!;
    expect(() => puantajKaydet(vt, f, 2026, 11, [{ personelId: a, puantaj: { ...acik.puantaj, primGunu: 12 } }])).toThrow(/Bağlı bordro satırı kilitli/);
    expect(kayitlar()).toEqual(once);
  });
  it("eski kişi kilidinde kayıtlı hesap yoksa canlı net kesinleşmiş gibi gösterilmez; yeniden kilitleme onarır", () => {
    vt.calistir("INSERT INTO bordro_kisi_kilidi(personel_id,yil,ay) VALUES (:id,2026,11)", { id: a });
    const s = oku().satirlar.find((s) => s.personelId === a)!;
    expect(s.kilitli).toBe(true); expect(s.sonuc).toBeNull(); expect(s.hata).toMatch(/yeniden uygulayın/);
    vt.calistir("UPDATE personel SET ucret_kurus=5123456 WHERE id=:id", { id: a });
    expect(oku().satirlar.find((s) => s.personelId === a)!.sonuc).toBeNull();
    kilit([a], true);
    const onarilan = oku().satirlar.find((s) => s.personelId === a)!;
    expect(onarilan.kayitli).toBe(true); expect(onarilan.hata).toBeNull(); expect(onarilan.sonuc).not.toBeNull();
  });
});

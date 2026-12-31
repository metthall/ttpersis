import { describe, expect, it } from "vitest";
import {
  akbankIbanUret,
  bankaHesapDegerlendir,
  fnsIslemKoduUret,
  ilkOdemedeOtomatikKismiBlokeMi,
  maasIbanGecerli,
  nakilCikisiMi,
  odemeSutunBasligi,
  sutunTutarlariniHesapla,
} from "../src/maas-odeme-saf.js";

describe("maas-odeme-saf", () => {
  it("odemeSutunBasligi gg.aa.yy ödemesi üretir", () => {
    expect(odemeSutunBasligi("2026-12-31")).toBe("31.12.26 ödemesi");
    expect(odemeSutunBasligi("2027-01-05")).toBe("05.01.27 ödemesi");
  });

  it("fnsIslemKoduUret FNS-KOD-SICIL-SIRA4 biçimini üretir", () => {
    expect(fnsIslemKoduUret("335", "1226", 10, 5)).toBe("FNS-335-1226-0005");
    expect(fnsIslemKoduUret("huz", "0001", 1, 1)).toBe("FNS-HUZ-0001-0001");
    expect(fnsIslemKoduUret("196", "0002", 2, 12)).toBe("FNS-196-0002-0012");
    expect(fnsIslemKoduUret("335", "", 42, 3)).toBe("FNS-335-P42-0003");
  });

  it("nakilCikisiMi ve ilkOdemedeOtomatikKismiBlokeMi doğru çalışır", () => {
    expect(nakilCikisiMi("16")).toBe(true);
    expect(nakilCikisiMi("16 - Aynı işveren nakil")).toBe(true);
    expect(nakilCikisiMi("NAKİL")).toBe(true);
    expect(nakilCikisiMi("03")).toBe(false);
    expect(nakilCikisiMi("04")).toBe(false);
    expect(nakilCikisiMi(null)).toBe(false);

    expect(ilkOdemedeOtomatikKismiBlokeMi("2026-12-15", "03")).toBe(true);
    expect(ilkOdemedeOtomatikKismiBlokeMi("2026-12-15", "04")).toBe(true);
    expect(ilkOdemedeOtomatikKismiBlokeMi("2026-12-15", "16")).toBe(false);
    expect(ilkOdemedeOtomatikKismiBlokeMi("2026-12-15", "NAKİL")).toBe(false);
    expect(ilkOdemedeOtomatikKismiBlokeMi(null, "03")).toBe(false);
  });

  it("akbankIbanUret sentetik şube ve hesap no ile geçerli 26 hane TR IBAN üretir", () => {
    const iban = akbankIbanUret("123", "45678-2");
    expect(iban).not.toBeNull();
    expect(iban).toHaveLength(26);
    expect(iban!.startsWith("TR")).toBe(true);
    expect(iban!.slice(4)).toBe("0004600123888000045678");
    expect(maasIbanGecerli(iban)).toBe(true);
    expect(akbankIbanUret("", "12345")).toBeNull();
    expect(akbankIbanUret("12345", "12345")).toBeNull();
    expect(akbankIbanUret("0", "12345")).toBeNull();
    expect(akbankIbanUret("12A", "45678")).toBeNull();
    expect(akbankIbanUret("123", "45B67")).toBeNull();
    expect(akbankIbanUret("123", "45678-2-3")).toBeNull();
  });

  it("bankaHesapDegerlendir şube+hesap öncelikli, IBAN alternatif ve eksik mesajını döner", () => {
    const s1 = bankaHesapDegerlendir({ bankaAdi: "Akbank", subeKodu: "123", hesapNo: "45678", iban: null });
    expect(s1.durum).toBe("HAZIR");
    expect(s1.ibanUretildi).toBe(true);
    expect(maasIbanGecerli(s1.etkinIban)).toBe(true);

    const s1Bos = bankaHesapDegerlendir({ bankaAdi: null, subeKodu: "123", hesapNo: "45678", iban: null });
    expect(s1Bos.durum).toBe("HAZIR");
    expect(s1Bos.ibanUretildi).toBe(true);

    const s2 = bankaHesapDegerlendir({ bankaAdi: "Örnek Banka", subeKodu: "12", hesapNo: "987654", iban: null });
    expect(s2.durum).toBe("HAZIR");
    expect(s2.ibanUretildi).toBe(false);
    expect(s2.etkinIban).toBeNull();

    const s2Bad = bankaHesapDegerlendir({ bankaAdi: "Akbank", subeKodu: "12A", hesapNo: "45678", iban: null });
    expect(s2Bad.durum).toBe("HATALI");

    const s2BadIban = bankaHesapDegerlendir({ bankaAdi: "Akbank", subeKodu: "123", hesapNo: "45678", iban: "TR000000000000000000000000" });
    expect(s2BadIban.durum).toBe("HATALI");

    const s3 = bankaHesapDegerlendir({ bankaAdi: "Örnek Banka", subeKodu: null, hesapNo: null, iban: "TR330006100519786457841326" });
    expect(s3.durum).toBe("HAZIR_IBAN");

    const s4 = bankaHesapDegerlendir({ bankaAdi: "Örnek Banka", subeKodu: null, hesapNo: null, iban: "TR000000000000000000000000" });
    expect(s4.durum).toBe("HATALI");

    const s5 = bankaHesapDegerlendir({ bankaAdi: null, subeKodu: "", hesapNo: "", iban: "" });
    expect(s5.durum).toBe("EKSIK");
    expect(s5.not).toBe("Banka hesap bilgileri eksik");
  });

  it("sutunTutarlariniHesapla 3+ sütun ardışık kısmi/tam bloke ve arabuluculuğu doğru işler", () => {
    const uc = sutunTutarlariniHesapla({
      bordroNetKurus: 5000000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: false, bloke: "KISMI", kayitliTutarKurus: 0 },
        { sutunId: 2, kaynak: "KOK_MAAS", kilitli: false, bloke: "KISMI", kayitliTutarKurus: 0 },
        { sutunId: 3, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(uc.hucreler.map((h) => [h.tutarKurus, h.etkinBloke])).toEqual([
      [0, "KISMI"],
      [0, "KISMI"],
      [5000000, "YOK"],
    ]);

    const ikinciTam = sutunTutarlariniHesapla({
      bordroNetKurus: 5000000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: true, bloke: "YOK", kayitliTutarKurus: 3000000 },
        { sutunId: 2, kaynak: "BORDRO_NET", kilitli: false, bloke: "TAM", kayitliTutarKurus: 0 },
        { sutunId: 3, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(ikinciTam.hucreler.map((h) => [h.tutarKurus, h.etkinBloke])).toEqual([
      [3000000, "YOK"],
      [0, "TAM"],
      [0, "TAM_DEVAM"],
    ]);

    const arb = sutunTutarlariniHesapla({
      bordroNetKurus: 5000000,
      kokMaasNetKurus: 3000000,
      arabuluculuk: true,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(arb.hucreler[0]!.tutarKurus).toBe(0);
    expect(arb.kalanNetKurus).toBe(0);
  });

  it("sutunTutarlariniHesapla kök maaş, bordro net, kısmi/tam bloke ve kilitli sütunu doğru dağıtır", () => {
    // Normal: 1. sütun Kök Maaş (30.000), 2. sütun Bordro Net (42.500 -> fark 12.500)
    const normal = sutunTutarlariniHesapla({
      bordroNetKurus: 4250000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
        { sutunId: 2, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(normal.hucreler.map((h) => h.tutarKurus)).toEqual([3000000, 1250000]);
    expect(normal.kalanNetKurus).toBe(0);

    // Kısmi Bloke: 1. sütun 0, tüm 42.500 2. sütuna devreder
    const kismi = sutunTutarlariniHesapla({
      bordroNetKurus: 4250000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: false, bloke: "KISMI", kayitliTutarKurus: 0 },
        { sutunId: 2, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(kismi.hucreler).toEqual([
      { sutunId: 1, tutarKurus: 0, etkinBloke: "KISMI" },
      { sutunId: 2, tutarKurus: 4250000, etkinBloke: "YOK" },
    ]);

    // Tam Bloke: 1. sütun ve sonraki tüm sütunlar 0
    const tam = sutunTutarlariniHesapla({
      bordroNetKurus: 4250000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: false, bloke: "TAM", kayitliTutarKurus: 0 },
        { sutunId: 2, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(tam.hucreler).toEqual([
      { sutunId: 1, tutarKurus: 0, etkinBloke: "TAM" },
      { sutunId: 2, tutarKurus: 0, etkinBloke: "TAM_DEVAM" },
    ]);
    expect(tam.kalanNetKurus).toBe(4250000);

    // Kilitli 1. sütunun donmuş tutarı korunur, 2. sütun farkı hesaplar
    const kilitli = sutunTutarlariniHesapla({
      bordroNetKurus: 4500000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: true, bloke: "YOK", kayitliTutarKurus: 2800000 },
        { sutunId: 2, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(kilitli.hucreler.map((h) => h.tutarKurus)).toEqual([2800000, 1700000]);

    // Avans nedeniyle bordro neti kök maaştan düşükse maksimum sınır bordro nettir
    const avansli = sutunTutarlariniHesapla({
      bordroNetKurus: 2000000,
      kokMaasNetKurus: 3000000,
      sutunlar: [
        { sutunId: 1, kaynak: "KOK_MAAS", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
        { sutunId: 2, kaynak: "BORDRO_NET", kilitli: false, bloke: "YOK", kayitliTutarKurus: 0 },
      ],
    });
    expect(avansli.hucreler.map((h) => h.tutarKurus)).toEqual([2000000, 0]);
  });
});

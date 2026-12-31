/** Persis AI sohbet kısayolları (`/`, `@`, `#`, `?`, `!`): şema, çıkarım, maskeleme ve yardımcı testleri. */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { kumeYap, type KumeAraci } from "../src/ai/arac-kumesi.js";
import { DB_DISLANAN } from "../src/db-okuma-rol.js";
import {
  EN_COK_KISAYOL,
  kisayolAracOzeti,
  kisayolFirmaId,
  kisayolMetni,
  kisayolSema,
  kisayolSkillKomutu,
  sonDonemler,
} from "../src/ai/kisayol.js";

describe("Persis AI kısayolları", () => {
  it("kisayolSema geçerli girdileri kabul eder, geçersiz tür/boş kodu reddeder", () => {
    expect(kisayolSema.safeParse({ tur: "artefact", kod: "excel", etiket: "Excel (.xlsx)" }).success).toBe(true);
    expect(kisayolSema.safeParse({ tur: "sablon", kod: "yonetim-bordro", etiket: "Yönetim Bordro" }).success).toBe(true);
    expect(kisayolSema.safeParse({ tur: "gecersiz", kod: "x", etiket: "X" }).success).toBe(false);
    expect(kisayolSema.safeParse({ tur: "arac", kod: "   ", etiket: "Boş" }).success).toBe(false);
    expect(EN_COK_KISAYOL).toBe(12);
  });

  it("kisayolFirmaId ve kisayolSkillKomutu doğru çıkarır", () => {
    expect(kisayolFirmaId([{ tur: "donem", kod: "2026-12", etiket: "2026-12" }])).toBeNull();
    expect(kisayolFirmaId([{ tur: "firma", kod: "F1", etiket: "Firma 1", deger: "42" }])).toBe(42);
    expect(kisayolFirmaId([{ tur: "firma", kod: "F1", etiket: "Firma 1", deger: "abc" }])).toBeNull();
    expect(kisayolSkillKomutu([{ tur: "skill", kod: "/Bordro-Kontrol", etiket: "/bordro-kontrol" }])).toBe("bordro-kontrol");
    expect(kisayolSkillKomutu([{ tur: "arac", kod: "sgk_5510_tesvik_hesapla", etiket: "5510" }])).toBeNull();
  });

  it("kisayolMetni tüm türleri üretir ve TC/IBAN bilgisini maskeler", () => {
    expect(kisayolMetni([])).toBeNull();
    const metin = kisayolMetni([
      { tur: "arac", kod: "sgk_5510_tesvik_hesapla", etiket: "5510 teşvik hesabı" },
      { tur: "firma", kod: "F1", etiket: "Test Firma 10000000146", deger: "1" },
      { tur: "donem", kod: "2026-12", etiket: "2026-12" },
      { tur: "mevzuat", kod: "parametre", etiket: "2026 Parametreler" },
      { tur: "artefact", kod: "excel", etiket: "Excel (.xlsx)" },
      { tur: "taslak", kod: "skill", etiket: "Skill taslağı" },
      { tur: "sablon", kod: "yonetim-bordro", etiket: "Yönetim Bordro" },
    ])!;
    expect(metin).toContain("<kisayollar>");
    expect(metin).toContain("sgk_5510_tesvik_hesapla");
    expect(metin).toContain("excel_uret");
    expect(metin).toContain('sablon="yonetim-bordro"');
    expect(metin).toContain("Taslak oluşturma modu");
    expect(metin).toContain("kullanıcı onayı iste");
    expect(metin).not.toContain("10000000146");
  });

  it("sonDonemler 6 ay ve içinde bulunulan yılı döndürür", () => {
    const d = sonDonemler("2026-02-15");
    expect(d.map((x) => x.kod)).toEqual([
      "2026-02",
      "2026-01",
      "2025-12",
      "2025-11",
      "2025-10",
      "2025-09",
      "2026",
    ]);
  });

  it("kisayolAracOzeti iç meta araçlarını dışlar ve açıklamayı kısaltır", () => {
    const uzun = "a".repeat(220);
    const sonuc = kisayolAracOzeti([
      { ad: "arac_ara", etiket: "Ara", modul: "Sistem", aciklama: "meta", yazan: false },
      { ad: "arac_calistir", etiket: "Çalıştır", modul: "Sistem", aciklama: "meta", yazan: false },
      { ad: "skill_oku", etiket: "Skill oku", modul: "Sistem", aciklama: "meta", yazan: false },
      { ad: "bordro_ozet", etiket: "Bordro özeti", modul: "Bordro", aciklama: uzun, yazan: false },
    ]);
    expect(sonuc).toHaveLength(1);
    expect(sonuc[0]!.ad).toBe("bordro_ozet");
    expect(sonuc[0]!.aciklama.length).toBe(140);
  });

  it("DB_DISLANAN ai_sablon tablosunu içerir", () => {
    expect(DB_DISLANAN).toContain("ai_sablon");
  });

  it("kumeYap arac_ara yanlış modül verilince tüm modüllerde yeniden arar", async () => {
    const bosYurut = async () => ({});
    const araclar: KumeAraci[] = [
      {
        ad: "arac_ara",
        modul: "Sistem",
        etiket: "Ara",
        sayfa: null,
        aciklama: "Katalogda ara",
        girdi: z.object({ sorgu: z.string().optional(), modul: z.string().optional(), limit: z.number().optional() }),
        yurut: bosYurut,
        kaynak: "program",
        yazan: false,
      },
      {
        ad: "excel_uret",
        modul: "Generative UI & Üretim",
        etiket: "Excel üret",
        sayfa: null,
        aciklama: "Raporu xlsx olarak üretir",
        girdi: z.object({ baslik: z.string() }),
        yurut: bosYurut,
        kaynak: "program",
        yazan: false,
      },
    ];
    const kume = kumeYap(araclar, []);
    const sonuc = await kume.yurut({} as never, {
      ad: "arac_ara",
      girdi: { sorgu: "excel", modul: "Olmayan Modül" },
    });
    expect(sonuc.hata).toBe(false);
    const veri = JSON.parse(sonuc.metin) as { eslesenSayisi: number; not?: string; sonuclar: Array<{ ad: string }> };
    expect(veri.eslesenSayisi).toBe(1);
    expect(veri.sonuclar[0]?.ad).toBe("excel_uret");
    expect(veri.not).toContain("Olmayan Modül");
  });
});

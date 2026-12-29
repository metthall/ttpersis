/** Hesap belleği ve tek kişilik okuma: sonuç, sıfırdan tam hesapla aynı kalmalı; veri değişince bayat sonuç dönmemeli. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { hesapBelleginiTemizle } from "../src/bordro/hesap-bellegi.js";
import { hesapIsitmaBaslat } from "../src/bordro/isitma.js";
import { bordroGetir, puantajKaydet } from "../src/bordro/servis.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

describe.skipIf(!process.env.TT_DB_PASSWORD)("Hesap belleği — gerçek PostgreSQL", () => {
  let yonetim: Havuz, h: Havuz, f = 0, a = 0, eski = 0, yeni = 0;
  const sema = `t_bellek_${Date.now().toString(36)}`;
  const id = async (q: string, p: unknown[] = []) => Number((await h.query(q, p)).rows[0].id);
  const temiz = async (ay: number, kisi?: number) => { hesapBelleginiTemizle(); return bordroGetir(h, f, 2026, ay, kisi); };
  const net = (d: Awaited<ReturnType<typeof bordroGetir>>, p: number) => d.satirlar.filter((s) => s.personelId === p).map((s) => s.sonuc!.netOdenecek);

  beforeAll(async () => {
    const c = pgYapilandirmasi();
    yonetim = havuzOlustur(c);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    h = havuzOlustur(c, { sema });
    await migrasyonUygula(h);
    f = await id("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A.Ş.') RETURNING id");
    const s = await id("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [f]);
    const kisi = await id("INSERT INTO kisi (tc_kimlik_no, ad, soyad) VALUES ('10000000146','Personel','B') RETURNING id");
    const ekle = (ad: string, tc: string, giris: string, cikis: string | null, k: number | null) => id(
      "INSERT INTO personel (firma_id, sube_id, ad, soyad, tc_kimlik_no, ise_giris, isten_cikis, kisi_id, ucret_kurus) VALUES ($1,$2,'Personel',$3,$4,$5,$6,$7,5000000) RETURNING id", [f, s, ad, tc, giris, cikis, k]);
    a = await ekle("A", "10000000078", "2025-01-05", null, null);
    // Aynı kişi ay içinde çıkıp yeni kartla döner: ikinci kartın devri ilk karttan gelir
    eski = await ekle("B", "10000000146", "2025-01-05", "2026-03-10", kisi);
    yeni = await ekle("B", "10000000146", "2026-03-15", null, kisi);
    for (const ay of [1, 2, 3, 4]) {
      const d = await temiz(ay);
      await puantajKaydet(h, "t", null, f, 2026, ay, d.satirlar.map((x) => ({ personelId: x.personelId, istihdamId: x.istihdamId, puantaj: x.puantaj })));
    }
  });
  beforeEach(() => hesapBelleginiTemizle());
  afterAll(async () => { await h?.end(); await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end(); });

  it("ikinci okuma ilkiyle aynıdır", async () => {
    const ilk = await temiz(4);
    expect(ilk.satirlar.every((s) => s.sonuc)).toBe(true);
    expect(await bordroGetir(h, f, 2026, 4)).toEqual(ilk);
  });

  it("tek kişilik okuma tam listedeki satırın aynısını verir (yeniden giriş dahil), kilitliyken de", async () => {
    const karsilastir = async () => {
      for (const ay of [1, 2, 3, 4]) for (const p of [a, eski, yeni]) {
        const tam = (await temiz(ay)).satirlar.filter((s) => s.personelId === p);
        expect((await temiz(ay, p)).satirlar.filter((s) => s.personelId === p)).toEqual(tam);
      }
    };
    await karsilastir();
    await h.query("UPDATE bordro_donemi SET durum = 'KİLİTLİ'");
    await karsilastir();
    await h.query("UPDATE bordro_donemi SET durum = 'TASLAK'");
  });

  it("kart ya da puantaj değişince bayat sonuç dönmez", async () => {
    const once = net(await bordroGetir(h, f, 2026, 4), a);
    await h.query("UPDATE personel SET ucret_kurus = 6000000 WHERE id = $1", [a]);
    const sonra = await bordroGetir(h, f, 2026, 4);
    expect(net(sonra, a)).not.toEqual(once);
    expect(sonra).toEqual(await temiz(4));
    const s = sonra.satirlar.find((x) => x.personelId === a)!;
    await puantajKaydet(h, "t", null, f, 2026, 4, [{ personelId: a, istihdamId: null, surum: s.kayitSurum, puantaj: { ...s.puantaj, primGunu: 20, primGunuElle: true } }]);
    const gun = await bordroGetir(h, f, 2026, 4);
    expect(net(gun, a)).not.toEqual(net(sonra, a));
    expect(gun).toEqual(await temiz(4));
  });

  it("açılış ısıtması kilitlenmemiş ayları hesaplar, hata vermez", async () => {
    const kayit = await new Promise<{ ileti: string; alan?: Record<string, unknown> }>((coz) => { hesapIsitmaBaslat(h, (_s, ileti, alan) => coz({ ileti, alan }), 0); });
    expect(kayit.ileti).toBe("bordro hesapları hazırlandı");
  });
});

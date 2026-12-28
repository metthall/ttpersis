/**
 * Büyük satış yüklemesi ölçümü (UYDURMA veri; gerçek dosya gerekmez).
 *   TT_PG_PASSWORD=... npx tsx scripts/satis-yuk-testi.ts [ay=40] [aylıkSatır=100000] [birDosyadaAy=1] [gecmis]
 * Geçici bir şema açar, ay ay "satış dökümü" yükler (BEKLİYOR → onay), süre ve bellek yazar, sonra raporları okutup ölçer; şemayı siler.
 * Okunan ekranlar: performans, ürünler, kişi ayları, prim geçmişi (oncekiAylar) ve prim için ay okuması (gecmistenOku).
 */
import { envYukle, havuzOlustur, islem, migrasyonUygula, pgYapilandirmasi } from "@bordro/db-pg";
import { dosyalar, gecmiseYaz, gecmistenOku, kisiAylari, kisiGunleri, onayla, oncekiAylar, performans, urunler, type GecmisDosyasi, type GunlukSatis, type UrunSatisi } from "../src/satis/gecmis.js";

envYukle(new URL("../../..", import.meta.url).pathname);
const AY = Number(process.argv[2] ?? 40), SATIR = Number(process.argv[3] ?? 100_000), DOSYADA = Number(process.argv[4] ?? 1), GECMIS = process.argv[5] === "gecmis";   // gecmis: "Geçmiş dosyası" yüklemesi
const y = { kullanici: "yuk-testi", ip: null };
const MAGAZA = 100, KISI_MAGAZA = 5, GRUP = 40, CINSIYET = ["Kadın", "Erkek", "Çocuk", "Unisex"], URUN = 6000;

let tohum = 12345;
const rnd = () => ((tohum = (tohum * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const ri = (a: number) => Math.floor(rnd() * a);
const gunSayisi = (yil: number, ay: number) => new Date(yil, ay, 0).getDate();
const donem = (i: number) => { const t = 2023 * 12 + 0 + i; return [Math.floor(t / 12), (t % 12) + 1] as const; };

/** Bir ayın satırları: (gün × satıcı × mağaza × ürün) ürün kırılımı ve günlük toplam, Python okuyucusunun ürettiği şekilde. */
function ayUret(yil: number, ay: number): { gunluk: GunlukSatis[]; urunler: UrunSatisi[]; belgeler: NonNullable<GecmisDosyasi["satisBelgeleri"]> } {
  const gunler = gunSayisi(yil, ay), g = new Map<string, GunlukSatis>(), u = new Map<string, UrunSatisi>();
  const d = `${yil}-${String(ay).padStart(2, "0")}`;
  for (let i = 0; i < SATIR; i++) {
    const gun = `${d}-${String(1 + ri(gunler)).padStart(2, "0")}`, mag = ri(MAGAZA), kisi = mag * KISI_MAGAZA + ri(KISI_MAGAZA), sicil = String(10_000 + kisi), magAd = `Mağaza ${mag + 1}`;
    const urun = ri(URUN), grup = `Grup ${urun % GRUP}`, cins = CINSIYET[urun % 4]!, kod = `K${urun}`;
    const iade = rnd() < 0.04, tutar = 50_000 + ri(400_000), net = iade ? -tutar : tutar;
    const ua = `${gun}|${sicil}|${mag}|${urun}`, uu = u.get(ua);
    if (uu) { uu[8] = (uu[8] as number) + 1; uu[iade ? 10 : 9] = (uu[iade ? 10 : 9] as number) + tutar; uu[11] = (uu[11] as number) + net; }
    else u.set(ua, [gun, sicil, `Personel ${kisi}`, magAd, grup, cins, kod, `Ürün ${urun}`, 1, iade ? 0 : tutar, iade ? tutar : 0, net]);
    const ga = `${gun}|${sicil}|${mag}`, gg = g.get(ga);
    if (gg) { gg[4] += 1; gg[5] += 1; gg[iade ? 7 : 6] += tutar; gg[8] += net; }
    else g.set(ga, [gun, sicil, `Personel ${kisi}`, magAd, 1, 1, iade ? 0 : tutar, iade ? tutar : 0, net]);
  }
  const belgeler = Array.from({ length: MAGAZA }, (_, m) => ({ magaza: `Mağaza ${m + 1}`, faturaAdedi: Math.round(SATIR / MAGAZA / 2), urunAdedi: Math.round(SATIR / MAGAZA), donem: d }));
  return { gunluk: [...g.values()], urunler: [...u.values()], belgeler };
}

const mb = () => Math.round(process.memoryUsage().rss / 1048576);
const olc = async <T>(ad: string, f: () => Promise<T>): Promise<T> => {
  const t = performance.now(), r = await f();
  console.log(`${ad.padEnd(46)} ${((performance.now() - t) / 1000).toFixed(2).padStart(8)} sn   bellek ${mb()} MB`);
  return r;
};

const cfg = pgYapilandirmasi(), yonetim = havuzOlustur(cfg), sema = `t_yuk_${Date.now().toString(36)}`;
await yonetim.query(`CREATE SCHEMA ${sema}`);
const havuz = havuzOlustur(cfg, { sema });
try {
  await migrasyonUygula(havuz);
  console.log(`${AY} ay × ${SATIR} satır = ${(AY * SATIR / 1e6).toFixed(1)} milyon ham satır; dosya başına ${DOSYADA} ay`);
  let satirUrun = 0, toplamSn = 0;
  for (let i = 0; i < AY; i += DOSYADA) {
    const d: GecmisDosyasi = { gunluk: [], urunler: [], satisBelgeleri: [], satisOzeti: { satir: 0, okunamayan: 0, aylar: {} } };
    for (let k = i; k < Math.min(AY, i + DOSYADA); k++) {
      const [yil, ay] = donem(k), a = ayUret(yil, ay);
      d.gunluk!.push(...a.gunluk); d.urunler!.push(...a.urunler); d.satisBelgeleri!.push(...a.belgeler);
      d.satisOzeti!.satir += SATIR; d.satisOzeti!.aylar[`${yil}-${String(ay).padStart(2, "0")}`] = SATIR;
    }
    satirUrun += d.urunler!.length;
    const t = performance.now();
    const idler = await islem(havuz, (q) => gecmiseYaz(q, d, `deneme-${i}.xlsx`, null, "BEKLİYOR", y, GECMIS ? { gecmis: { izi: `kitap-${i}` } } : {}));
    await islem(havuz, (q) => onayla(q, idler, y));
    toplamSn += (performance.now() - t) / 1000;
    if (i === 0 || (i / DOSYADA) % 10 === 9) console.log(`  dosya ${i / DOSYADA + 1}: ${d.urunler!.length} ürün satırı yazıldı, toplam ${satirUrun}, süre ${((performance.now() - t) / 1000).toFixed(1)} sn, bellek ${mb()} MB`);
  }
  console.log(`YÜKLEME TOPLAM ${toplamSn.toFixed(0)} sn`);
  await havuz.query("ANALYZE");
  const boyut = await havuz.query<{ ad: string; boyut: string }>("SELECT relname AS ad, pg_size_pretty(pg_total_relation_size(c.oid)) AS boyut FROM pg_class c WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r' AND relname LIKE 'satis%' ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 6");
  console.log(boyut.rows.map((r) => `${r.ad}=${r.boyut}`).join("  "));

  console.log("\nOKUMA");
  const [son] = [donem(AY - 1)];
  await olc("performans (tüm aylar)", () => performans(havuz, null, null));
  await olc("performans (son 12 ay)", () => performans(havuz, `${donem(AY - 12)[0]}-${String(donem(AY - 12)[1]).padStart(2, "0")}`, null));
  await olc("ürünler (tüm aylar)", () => urunler(havuz, null, null));
  await olc("kişi ayları", () => kisiAylari(havuz, "10007"));
  await olc("kişi günleri (bir ay)", () => kisiGunleri(havuz, "10007", `${son[0]}-${String(son[1]).padStart(2, "0")}`));
  await olc("prim için önceki 3 ay", () => oncekiAylar(havuz, son[0], son[1]));
  await olc("prim için ay okuması", () => gecmistenOku(havuz, son[0], son[1]));
  await olc("dosya listesi", () => dosyalar(havuz));

  console.log(`\nAYNI ${GECMIS ? "KİTABI" : "AYI"} İKİNCİ KEZ YÜKLEME`);
  tohum = 12345; // aynı veriyi yeniden üret
  const ikinci: GecmisDosyasi = { gunluk: [], urunler: [], satisBelgeleri: [], satisOzeti: { satir: 0, okunamayan: 0, aylar: {} } };
  for (let k = 0; k < (GECMIS ? DOSYADA : 1); k++) {
    const [yil0, ay0] = donem(k), a0 = ayUret(yil0, ay0);
    ikinci.gunluk!.push(...a0.gunluk); ikinci.urunler!.push(...a0.urunler); ikinci.satisBelgeleri!.push(...a0.belgeler);
    ikinci.satisOzeti!.satir += SATIR; ikinci.satisOzeti!.aylar[`${yil0}-${String(ay0).padStart(2, "0")}`] = SATIR;
  }
  const onceki = (await havuz.query<{ n: string }>("SELECT COUNT(*) AS n FROM satis_gunluk_urun")).rows[0]!.n;
  if (GECMIS) {
    await olc("aynı kitabı tekrar ekle (reddedilmeli)", () => islem(havuz, (q) => gecmiseYaz(q, ikinci, "deneme-0.xlsx", null, "BEKLİYOR", y, { gecmis: { izi: "kitap-0" } })).then(() => console.log("  UYARI: reddedilmedi"), (e: { kod?: string }) => console.log(`  reddedildi: ${e.kod}`)));
  } else {
    const idler = await olc("tekrar yükle (BEKLİYOR)", () => islem(havuz, (q) => gecmiseYaz(q, ikinci, "deneme-0.xlsx", null, "BEKLİYOR", y)));
    await olc("tekrar onayla (eskisinin yerine geçer)", () => islem(havuz, (q) => onayla(q, idler, y)));
  }
  const sonra = (await havuz.query<{ n: string }>("SELECT COUNT(*) AS n FROM satis_gunluk_urun")).rows[0]!.n;
  console.log(`ürün satırı: önce ${onceki}, sonra ${sonra} (${onceki === sonra ? "çift sayım yok" : "FARK VAR"})`);
} finally {
  await havuz.end();
  await yonetim.query(`DROP SCHEMA ${sema} CASCADE`);
  await yonetim.end();
}

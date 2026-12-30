/**
 * DENEME veritabanını UYDURMA veriyle doldurur (`scripts/deneme-baslat.mjs` çağırır). Gerçek ad/TC/IBAN/kart/ücret YOKTUR:
 * her şey burada üretilir ("Deneme Personel 001" gibi adlar, 6xxxxxxxxx kurgu TC'leri, TR00 IBAN'lar, 9999… kart numaraları, hesaplı tutarlar).
 * Yöntem: önce masaüstü motoruyla geçici bir SQLite kaynağı kurulur (bordro, puantaj, PDKS...), sonra taşıma aracıyla bu boş PostgreSQL veritabanına
 * aktarılır (taşıma aracının kendisi de böylece denenmiş olur); Multinet kartları ve örnek kullanıcılar doğrudan sunucu tablolarına yazılır.
 * Hedef boş değilse (ayar 'deneme.tohum' var) hiçbir şey yapmaz.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Veritabani, bordroGetir, donemKilitle, ekle, puantajKaydet, type PuantajGirdi } from "@bordro/db";
import { envYukle, havuzOlustur, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { parolaOzetle } from "./parola.js";
import { raporMetni, tasimaCalistir, uydurmaTc } from "./tasima/tasima.js";

export const DENEME_PAROLASI = "Deneme-Parola-26";
const log = (m: string) => console.log(`  ${m}`);

interface FirmaTanim { kod: string; unvan: string; kisi: number; subeler: string[]; lokasyonlar: Array<[string, string, "MAĞAZA" | "MERKEZ" | "DEPO"]> }
const FIRMALAR: FirmaTanim[] = [
  { kod: "DA", unvan: "Deneme Perakende A.Ş.", kisi: 30, subeler: ["Merkez", "Depo"], lokasyonlar: [["M01", "Deneme Mağaza 1", "MAĞAZA"], ["M02", "Deneme Mağaza 2", "MAĞAZA"], ["GM", "Deneme Genel Müdürlük", "MERKEZ"], ["DP", "Deneme Depo", "DEPO"]] },
  { kod: "DB", unvan: "Deneme Hizmet Ltd. Şti.", kisi: 20, subeler: ["Merkez"], lokasyonlar: [["M01", "Deneme Şube 1", "MAĞAZA"], ["GM", "Deneme Ofis", "MERKEZ"]] },
  { kod: "DC", unvan: "Deneme Üretim A.Ş.", kisi: 10, subeler: ["Merkez"], lokasyonlar: [["GM", "Deneme Yönetim", "MERKEZ"], ["DP", "Deneme Üretim Deposu", "DEPO"]] },
];
const AYLAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];   // 2026 Ocak–Aralık; Ocak–Kasım kilitli, Aralık taslak

function sqliteKaynagiKur(yol: string): { personeller: Array<{ id: number; firma: string; lokasyonBirimi: string; sira: number }> } {
  const vt = new Veritabani(yol, { kullanici: "yonetici" });
  vt.migrasyonUygula();
  const kayit: Array<{ id: number; firma: string; lokasyonBirimi: string; sira: number }> = [];
  const firmaIdleri: Array<{ t: FirmaTanim; id: number; personel: number[] }> = [];
  let sayac = 0;
  for (const t of FIRMALAR) {
    const f = ekle(vt, "firma", { kod: t.kod, unvan: t.unvan, adres: "Deneme Mah. Örnek Sok. No:1", vergi_no: `99${String(900000 + firmaIdleri.length)}` });
    const subeIdleri = t.subeler.map((ad, i) => ekle(vt, "sube", { firma_id: f, kod: String(i + 1).padStart(2, "0"), ad, isveren_istisna_orani: i === 0 ? "0.05" : "0.02" }));
    const lokIdleri = t.lokasyonlar.map(([kod, ad, birim]) => ({ id: ekle(vt, "lokasyon", { firma_id: f, kod: `${t.kod}-${kod}`, ad, birim, il: "Deneme İli" }), birim }));
    const personel: number[] = [];
    for (let i = 0; i < t.kisi; i++) {
      sayac++;
      const lok = lokIdleri[i % lokIdleri.length]!;
      const emekli = i % 17 === 5;
      const yeniGiris = i % 13 === 4;          // 2026 Ekim'de işe girenler
      const id = ekle(vt, "personel", {
        firma_id: f, sube_id: subeIdleri[i % subeIdleri.length]!, lokasyon_id: lok.id,
        ad: "Deneme", soyad: `Personel ${String(sayac).padStart(3, "0")}`, ise_giris: yeniGiris ? "2026-10-05" : i % 3 === 0 ? "2025-06-02" : "2026-01-01",
        ucret_kurus: 2_800_000 + (sayac * 53_000) % 3_400_000, tc_kimlik_no: uydurmaTc(61_000_000 + sayac), iban: `TR00000000000000000000${String(sayac).padStart(4, "0")}`,
        grup: emekli ? "EMEKLİ" : "NORMAL", departman: lok.birim === "MAĞAZA" ? "Satış" : lok.birim === "DEPO" ? "Depo" : "Ofis", gorev: lok.birim === "MAĞAZA" ? "Satış Danışmanı" : "Uzman",
        eposta: `personel${sayac}@ornek.invalid`,
      });
      personel.push(id);
      kayit.push({ id, firma: t.kod, lokasyonBirimi: lok.birim, sira: sayac });
    }
    firmaIdleri.push({ t, id: f, personel });
  }

  // Personel düzeyi örnek veriler (bordrodan ÖNCE: izin/avans/icra puantaja yansısın)
  const kisi = (firma: string, n: number) => kayit.filter((k) => k.firma === firma)[n]!.id;
  const izinler: Array<[string, number, string, string, number, string]> = [
    ["DA", 1, "YILLIK", "2026-12-07", 5, "Yıllık izin"], ["DA", 2, "RAPOR", "2026-12-14", 3, "Rapor"], ["DA", 3, "MAZERET", "2026-12-21", 1, "Mazeret"],
    ["DB", 1, "YILLIK", "2026-12-01", 4, "Yıllık izin"], ["DB", 2, "ÜCRETSİZ", "2026-12-16", 2, "Ücretsiz izin"], ["DC", 1, "RAPOR", "2026-12-09", 2, "Rapor"],
    ["DA", 6, "YILLIK", "2026-08-10", 5, "Yıllık izin"], ["DB", 4, "RAPOR", "2026-11-09", 2, "Rapor"],
  ];
  const gunSonu = (b: string, gun: number): string => { const d = new Date(`${b}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + gun - 1); return d.toISOString().slice(0, 10); };
  for (const [f, n, tur, bas, gun, ac] of izinler) ekle(vt, "izin", { personel_id: kisi(f, n), tur, baslangic: bas, bitis: gunSonu(bas, gun), gun, aciklama: ac });
  for (const [f, n, tutar] of [["DA", 2, 500_000], ["DA", 7, 300_000], ["DB", 3, 750_000], ["DC", 2, 400_000]] as const) ekle(vt, "avans", { personel_id: kisi(f, n), tarih: "2026-11-20", tutar_kurus: tutar, kesinti_donemi: "2026-12", aciklama: "Deneme avansı" });
  ekle(vt, "icra_dosyasi", { personel_id: kisi("DA", 8), tur: "HACİZ", icra_dairesi: "Deneme İcra Dairesi", dosya_no: "2026/1", alacakli: "Deneme Alacaklı", toplam_borc_kurus: 20_000_000, oran: "0.25", baslangic: "2026-09" });
  ekle(vt, "icra_dosyasi", { personel_id: kisi("DB", 5), tur: "NAFAKA", icra_dairesi: "Deneme Aile Mahkemesi", dosya_no: "2026/2", alacakli: "Deneme Alacaklı", aylik_tutar_kurus: 600_000, baslangic: "2026-02" });

  // Ay içi çıkış: biri Şubat ortası, biri Ekim sonu
  const cikanlar: Array<[number, string]> = [[kisi("DA", 9), "2026-02-15"], [kisi("DB", 6), "2026-10-31"]];
  for (const [pid, tarih] of cikanlar) {
    vt.calistir("UPDATE personel SET isten_cikis = :t, cikis_nedeni = 'İstifa' WHERE id = :p", { t: tarih, p: pid });
    vt.calistir(`INSERT INTO cikis_kaydi (personel_id, cikis_tarihi, cikis_kodu, kidem_baslangic, giydirilmis_brut_kurus, kidem_hak, ihbar_hak, izin_gun, aciklama)
                 VALUES (:p, :t, '01', '2025-06-02', 5000000, 0, 0, '0', 'Deneme çıkışı')`, { p: pid, t: tarih });
  }
  const cikis = new Map(cikanlar.map(([p, t]) => [p, t]));

  // Aylık puantaj → bordro (Ocak–Mart kilitli, Nisan taslak). Satır sayısı kadar kişi-ay.
  for (const ay of AYLAR) {
    for (const { t, id: firmaId, personel } of firmaIdleri) {
      const satirlar: Array<{ personelId: number; puantaj: PuantajGirdi }> = [];
      personel.forEach((pid, i) => {
        const giris = (vt.tum<{ ise_giris: string }>("SELECT ise_giris FROM personel WHERE id = :p", { p: pid })[0]!).ise_giris;
        const ayBasi = `2026-${String(ay).padStart(2, "0")}-01`, ayKadar = `2026-${String(ay).padStart(2, "0")}-31`;
        if (giris > ayKadar) return;                                      // henüz işe girmemiş
        const c = cikis.get(pid); if (c && c < ayBasi) return;              // çıkmış
        let gun = 30;
        if (giris > ayBasi) gun = Math.max(1, 30 - Number(giris.slice(8, 10)) + 1);
        if (c && c >= ayBasi && c <= ayKadar) gun = Number(c.slice(8, 10)) > 30 ? 30 : Number(c.slice(8, 10));
        const eksik = i % 11 === 3 && gun === 30 ? 2 : 0;
        satirlar.push({ personelId: pid, puantaj: { primGunu: gun - eksik, fm1Saat: i % 7 === 2 ? "6" : "0", fm2Saat: "0", odemeler: {}, kesintiler: {} } });
      });
      puantajKaydet(vt, firmaId, 2026, ay, satirlar);
      bordroGetir(vt, firmaId, 2026, ay);
      if (ay < 12) donemKilitle(vt, firmaId, 2026, ay);
      void t;
    }
  }

  // PDKS: Kasım ayı, Firma DA'nın ilk 15 kişisi (hafta içi 09:00–18:00, hafif oynama)
  const da = firmaIdleri[0]!;
  vt.calistir("INSERT INTO pdks_aktarim (firma_id,dosya,sayfa,bicim,kullanici,ilk_tarih,son_tarih,yeni,degisen,ayni) VALUES (:f,'deneme-pdks.xlsx','Kasım','AYLIK','yonetici','2026-11-01','2026-11-30',15,0,0)", { f: da.id });
  da.personel.slice(0, 15).forEach((pid, i) => {
    const k = vt.db.prepare("INSERT INTO pdks_kisi (firma_id,sicil,ad,personel_id) VALUES (?,?,?,?)").run(da.id, `D${String(i + 1).padStart(3, "0")}`, `Deneme Personel ${i + 1}`, pid).lastInsertRowid;
    for (let g = 1; g <= 30; g++) {
      const d = new Date(Date.UTC(2026, 10, g)); const h = d.getUTCDay();
      if (h === 0 || h === 6) continue;
      const kayma = (i * 7 + g) % 25;
      vt.db.prepare("INSERT INTO pdks_basim (kisi_id,tarih,giris,cikis,aktarim_id) VALUES (?,?,?,?,1)").run(k, d.toISOString().slice(0, 10), `09:${String(kayma % 12).padStart(2, "0")}`, `18:${String(kayma).padStart(2, "0")}`);
    }
  });
  vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  vt.kapat();
  return { personeller: kayit };
}

/** Yalnız sunucuda olan modüller: yan haklar, ikramiye çalışması, kişiye özel mesai kuralı, birkaç özlük belgesi. */
async function yanHakVePrim(havuz: Havuz): Promise<void> {
  const q = (sql: string, p: unknown[] = []) => havuz.query<{ id: number }>(sql, p);
  const firma = (await q("SELECT id FROM firma ORDER BY id LIMIT 1")).rows[0]!.id;
  const p = (await q("SELECT id FROM personel WHERE firma_id = $1 ORDER BY id LIMIT 12", [firma])).rows.map((x) => x.id);
  for (const [i, tur, kod, ad, aylik, limit] of [[0, "ARAÇ", "34 DNM 001", "Deneme otomobil", 2_450_000, 600_000], [1, "ARAÇ", "34 DNM 002", "Deneme kamyonet", 2_900_000, 900_000], [2, "GSM", "0500 000 00 01", "Deneme hat", 45_000, 50_000]] as const) {
    const v = (await q("INSERT INTO yanhak_varlik (firma_id, tur, kod, ad, mulkiyet, saglayici, aylik_kurus, limit_kurus, baslangic) VALUES ($1,$2,$3,$4,$5,'Deneme Sağlayıcı',$6,$7,'2026-01-01') RETURNING id", [firma, tur, kod, ad, tur === "ARAÇ" ? "KİRALIK" : null, aylik, limit])).rows[0]!.id;
    await q("INSERT INTO yanhak_zimmet (varlik_id, personel_id, baslangic) VALUES ($1,$2,'2026-01-01')", [v, p[i]]);
    if (tur === "ARAÇ") for (const [gun, t, k] of [["05", "YAKIT", 420_000], ["18", "YAKIT", 310_000], ["09", "HGS", 38_500], ["21", "CEZA", 99_300]] as const) if (t !== "CEZA" || i === 0) await q("INSERT INTO yanhak_gider (varlik_id, tarih, tur, tutar_kurus) VALUES ($1,$2,$3,$4)", [v, `2026-12-${gun}`, t, k + i * 10_000]);
  }
  for (const [i, tur, plan, sekil, tutar, odeme] of [[3, "YOL", "Şehir içi", "AYLIK", 180_000, "NAKİT"], [4, "YOL", "Şehir içi", "AYLIK", 180_000, "NAKİT"], [5, "SAĞLIK", "Tamamlayıcı", "YILLIK", 960_000, "ŞİRKET ÖDER"], [6, "SAĞLIK", "Tamamlayıcı", "YILLIK", 960_000, "ŞİRKET ÖDER"], [7, "LOJMAN", "Deneme lojman", "AYLIK", 1_500_000, "ŞİRKET ÖDER"]] as const) await q("INSERT INTO yanhak_hak (personel_id, tur, plan, sekil, tutar_kurus, odeme, baslangic) VALUES ($1,$2,$3,$4,$5,$6,'2026-02-01')", [p[i], tur, plan, sekil, tutar, odeme]);
  const d = (await q("INSERT INTO yanhak_destek (tur, ad, tarih, birim_kurus) VALUES ('HEDİYE','Deneme yılbaşı çeki','2026-12-25',150000) RETURNING id")).rows[0]!.id;
  for (const x of p) await q("INSERT INTO yanhak_destek_kisi (destek_id, personel_id, hak_kurus) VALUES ($1,$2,150000)", [d, x]);
  await q("INSERT INTO yanhak_kural (tur, kidem_ay, tutar_kurus, baslangic) VALUES ('SAĞLIK', 6, 960000, '2026-01-01')");
  const c = (await q("INSERT INTO prim_ozel_calisma (tur, ad, yil, ay, yontem, maas_yuzde, olusturan) VALUES ('IKRAMIYE','Deneme yıl sonu ikramiyesi',2026,12,'MAAS',50,'deneme') RETURNING id")).rows[0]!.id;
  await q("INSERT INTO prim_ozel_kisi (calisma_id, personel_id, firma_id, ucret_kurus) SELECT $1, id, firma_id, ucret_kurus FROM personel WHERE id = ANY($2)", [c, p]);
  await q("UPDATE personel SET mesai_bicimi = 'ÖZEL' WHERE id = $1", [p[8]]);
  await q("INSERT INTO mesai_ozel_kural (personel_id, baslangic, tur, fazla_yuzde, tatil_yuzde, ust_sinir_dk, kullanici) VALUES ($1,'2026-01-01','ÇARPAN',200,100,600,'deneme')", [p[8]]);
  for (const x of p.slice(0, 6)) for (const tur of ["SÖZLEŞME", "KİMLİK"]) await q("INSERT INTO personel_belgesi (personel_id, ad, tur, tarih, dosya_adi, icerik, boyut) VALUES ($1,'Deneme belge',$2,'2026-01-05','deneme.txt','\\x64656e656d65',6)", [x, tur]);
  log("Yan hak, ikramiye çalışması, kişiye özel mesai ve özlük belgesi örnekleri eklendi.");
}

export async function denemeVerisiYukle(havuz: Havuz): Promise<void> {
  if ((await havuz.query("SELECT 1 FROM ayar WHERE anahtar = 'deneme.tohum'")).rowCount) { log("Deneme verisi zaten yüklü (korunuyor)."); return; }
  if (Number((await havuz.query("SELECT count(*)::int n FROM personel")).rows[0].n) > 0) throw new Error("Bu veritabanında zaten personel var; deneme verisi yüklenmedi (güvenlik).");
  const klasor = mkdtempSync(join(tmpdir(), "bordro-deneme-"));
  try {
    const yol = join(klasor, "deneme.db");
    log("Uydurma veri üretiliyor (3 firma, ~60 kişi, Ocak–Aralık 2026 bordrosu)…");
    const k = sqliteKaynagiKur(yol);
    log("Sunucu veritabanına aktarılıyor…");
    const r = await tasimaCalistir(havuz, { yol, uygula: true, karsilastir: false });
    if (!r.basarili || r.hatalar.length) throw new Error(`Aktarım başarısız: ${r.hatalar.slice(0, 3).join(" | ")}\n${raporMetni(r).split("\n").slice(0, 12).join("\n")}`);

    // Multinet kart numaraları (yalnız sunucuda var): Merkez/Depo ve mağaza çalışanlarının yarısına, 9999… kurgu numaralar
    const personel = (await havuz.query<{ id: number; firma_id: number; ad: string }>("SELECT id, firma_id, soyad AS ad FROM personel ORDER BY id")).rows;
    let kart = 0;
    for (const p of personel) {
      if (Number(p.id) % 2 === 0) continue;
      await havuz.query("INSERT INTO multinet_kart (firma_id, personel_id, kart_no, baslangic, neden, olusturan) VALUES ($1,$2,$3,'2026-01-01','Deneme',$4)", [p.firma_id, p.id, `9999${String(Number(p.id)).padStart(12, "0")}`, "deneme"]);
      kart++;
    }
    log(`${kart} uydurma Multinet kartı eklendi.`);

    await yanHakVePrim(havuz);

    // Hazır rollerden örnek kullanıcılar (herkesin parolası aynı, yalnız bu yerel deneme için; ilk girişte değişiklik istenmez)
    const roller = (await havuz.query<{ kod: string; ad: string }>("SELECT kod, ad FROM rol ORDER BY kod")).rows;
    const firmalar = (await havuz.query<{ id: number }>("SELECT id FROM firma ORDER BY id")).rows;
    const ozet = await parolaOzetle(DENEME_PAROLASI);
    for (const r2 of roller) {
      const tum = r2.kod !== "FIRMA_GORUNTULEYICI";
      const id = (await havuz.query<{ id: number }>(
        "INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, rol_kod, tum_firmalar, parola_degistirmeli) VALUES ($1,$2,$3,$4,$5,FALSE) RETURNING id",
        [`deneme.${r2.kod.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 40), `Deneme ${r2.ad}`, ozet, r2.kod, tum])).rows[0]!.id;
      if (!tum) await havuz.query("INSERT INTO kullanici_firma (kullanici_id, firma_id) VALUES ($1,$2)", [id, firmalar[0]!.id]);
    }
    log(`${roller.length} örnek kullanıcı eklendi (kullanıcı adı: deneme.<rol>; parola ekranda gösterilir).`);
    await havuz.query("INSERT INTO ayar (anahtar, deger) VALUES ('deneme.tohum', $1) ON CONFLICT (anahtar) DO NOTHING", [new Date().toISOString()]);
    void k;
  } finally {
    try { rmSync(klasor, { recursive: true, force: true }); } catch { /* Windows kilidi */ }
  }
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("src/deneme-veri.ts")) {
  envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
  const havuz = havuzOlustur(pgYapilandirmasi());
  denemeVerisiYukle(havuz).then(() => havuz.end(), async (e) => { console.error(`HATA: ${(e as Error).message}`); await havuz.end().catch(() => undefined); process.exitCode = 1; });
}

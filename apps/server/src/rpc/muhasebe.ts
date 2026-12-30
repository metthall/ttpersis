/**
 * Muhasebe kanalları: `muhasebe:tahakkuk` (şube × grup tahakkuk icmali + kişi bazlı kesintiler), yan hak (Multinet vb.) ve ticari (ciro/kota/adet)
 * girişleri — packages/db/src/muhasebe.ts ile aynı kurallar. AÇIK (sunucuya taşınmadı): `muhasebe:konsolide`, `muhasebe:yillik`, `muhasebe:reel`
 * (büyük raporlar, ayrı dilim) ve Excel çıktıları (`muhasebe:aylikExcel|yillikExcel`).
 */
import { tazminatSonucu } from "@bordro/db/bordro-saf";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { D } from "@bordro/motor";
import { kurusa } from "@bordro/db/para";
import type {
  KesintiSatiri, LokasyonBirim, LokasyonDurum, MaliyetTicariGirdi, MaliyetTicariSatiri, MaliyetYanHakGirdi, MaliyetYanHakSatiri, TahakkukKesintiVerisi, TahakkukSatiri,
} from "@bordro/db/tipler";
import { z } from "zod";
import { AVANS_KESINTISI, BES_KESINTISI, HACIZ_KESINTISI, NAFAKA_KESINTISI } from "../bordro/cekirdek.js";
import { bordroGetir } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, type Kimlik } from "../kimlik.js";

const IHBAR_TAZMINATI = "İHBAR TAZMİNATI";
const BIRIMLER = ["MAĞAZA", "MERKEZ", "DEPO", "BÖLGE", "DİĞER"] as const;
const DURUMLAR = ["NORMAL", "TADİLAT", "YENİ", "KAPALI"] as const;
const str = (v: unknown) => (v == null ? "0" : String(v));
const kurus = (v: unknown) => kurusa(str(v));
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const trBuyuk = (s: string) => s.toLocaleUpperCase("tr-TR");

function adli(sql: string, p: Record<string, unknown>): [string, unknown[]] {
  const degerler: unknown[] = [];
  const yer = new Map<string, number>();
  const out = sql.replace(/'(?:[^']|'')*'|(?<!:):([A-Za-z_]\w*)/g, (m: string, ad: string | undefined) => {
    if (ad === undefined) return m;
    if (!yer.has(ad)) { degerler.push(p[ad] ?? null); yer.set(ad, degerler.length); }
    return `$${yer.get(ad)}`;
  });
  return [out, degerler];
}
const tum = async <T>(q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<T[]> => { const [s, v] = adli(sql, p); return (await q.query(s, v)).rows as T[]; };
const tek = async <T>(q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<T | undefined> => (await tum<T>(q, sql, p))[0];
const calistir = async (q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<void> => { const [s, v] = adli(sql, p); await q.query(s, v); };
const ekleId = async (q: Sorgulayici, sql: string, p: Record<string, unknown>): Promise<number> => {
  const [s, v] = adli(`${sql} RETURNING id`, p);
  return Number((await q.query<{ id: number }>(s, v)).rows[0]!.id);
};
const firmaKapisi = (k: Kimlik, firmaId: number): void => {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
};

function satirMetrikleri(s: Awaited<ReturnType<typeof bordroGetir>>["satirlar"][number]) {
  const r = s.sonuc!;
  const isverenSgkKurus = kurus(r.isverenSgk), isverenIstisnaKurus = kurus(r.isverenIstisna);
  const netOdenecekKurus = kurus(r.netOdenecek), kesintilerKurus = kurus(r.sairKesinti);
  const odenecekGvKurus = kurus(r.odenecekGv), damgaKurus = kurus(r.damga);
  const netSgkPrimiKurus = kurusa(D(str(r.isciSgk)).plus(str(r.isciIssizlik)).plus(str(r.isverenSgk)).plus(str(r.isverenIssizlik)).minus(str(r.isverenIstisna)).toFixed(2));
  const vergiKurus = odenecekGvKurus + damgaKurus;
  return {
    aylikBrutKurus: kurus(r.aylikBrut), fazlaMesaiBrutKurus: kurus(r.fazlaMesaiBrut), sairOdemeBrutKurus: kurus(r.sairOdemeBrut), isverenSgkKurus, isverenIstisnaKurus,
    netIsverenSgkKurus: isverenSgkKurus - isverenIstisnaKurus, isverenIssizlikKurus: kurus(r.isverenIssizlik), odenecekGvKurus, damgaKurus, netOdenecekKurus, netSgkPrimiKurus,
    sgkMatrahiKurus: kurus(r.sgkMatrahi), gvMatrahiKurus: kurus(r.gvMatrahi), vergiKurus, kesintilerKurus,
    isverenMaliyetiKurus: netOdenecekKurus + netSgkPrimiKurus + vergiKurus + kesintilerKurus,
  };
}
void IHBAR_TAZMINATI;

const bosSatir = (firmaId = 0, firmaKod = "", subeId = 0, subeAdi = "Toplam", grup = ""): TahakkukSatiri => ({
  firmaId, firmaKod, subeId, subeAdi, grup, kisiSayisi: 0, aylikBrutKurus: 0, fazlaMesaiBrutKurus: 0, sairOdemeBrutKurus: 0, isverenSgkKurus: 0, isverenIstisnaKurus: 0,
  netIsverenSgkKurus: 0, isverenIssizlikKurus: 0, odenecekGvKurus: 0, damgaKurus: 0, netOdenecekKurus: 0, netSgkPrimiKurus: 0, sgkMatrahiKurus: 0, gvMatrahiKurus: 0, besKurus: 0,
  isverenMaliyetiKurus: 0,
});
const TOPLANAN: Array<keyof TahakkukSatiri> = ["kisiSayisi", "aylikBrutKurus", "fazlaMesaiBrutKurus", "sairOdemeBrutKurus", "isverenSgkKurus", "isverenIstisnaKurus", "netIsverenSgkKurus",
  "isverenIssizlikKurus", "odenecekGvKurus", "damgaKurus", "netOdenecekKurus", "netSgkPrimiKurus", "sgkMatrahiKurus", "gvMatrahiKurus", "besKurus", "isverenMaliyetiKurus"];
function ekle(h: TahakkukSatiri, m: ReturnType<typeof satirMetrikleri>, bes: number): void {
  h.kisiSayisi++;
  for (const a of TOPLANAN) if (a !== "kisiSayisi" && a !== "besKurus") (h[a] as number) += (m as Record<string, number>)[a] ?? 0;
  h.besKurus += bes;
}

async function tahakkuk(q: Sorgulayici, k: Kimlik, firmaId: number | null, yil: number, ay: number): Promise<TahakkukKesintiVerisi> {
  let firmalar: Array<{ id: number; kod: string }>;
  if (firmaId !== null) {
    firmaKapisi(k, firmaId);
    const f = await tek<{ id: number; kod: string }>(q, "SELECT id, kod FROM firma WHERE id = :f", { f: firmaId });
    if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    firmalar = [{ id: Number(f.id), kod: f.kod }];
  } else {
    const izinli = firmaSuzgeci(k);
    firmalar = (await tum<{ id: number; kod: string }>(q, "SELECT id, kod FROM firma WHERE aktif ORDER BY kod, id")).map((f) => ({ id: Number(f.id), kod: f.kod })).filter((f) => !izinli || izinli.includes(f.id));
  }
  const ekHarita = new Map((await tum<{ id: number; sicil_no: string | null; departman: string | null }>(q, "SELECT id, sicil_no, departman FROM personel WHERE firma_id = ANY(:f::bigint[])", { f: firmalar.map((f) => f.id) })).map((r) => [Number(r.id), r]));
  const gruplar = new Map<string, TahakkukSatiri>();
  const kesintiler: KesintiSatiri[] = [];
  let taslakFirma = 0, tazminatli = 0;
  for (const f of firmalar) {
    const donem = await bordroGetir(q, f.id, yil, ay);
    if (donem.satirlar.length === 0) continue;
    if (donem.durum !== "KİLİTLİ") taslakFirma++;
    for (const s of donem.satirlar) {
      if (!s.sonuc) continue;
      if (tazminatSonucu(s.sonuc)) tazminatli++;
      const m = satirMetrikleri(s);
      const bes = s.puantaj.kesintiler[BES_KESINTISI] ?? 0;
      const anahtar = `${f.id}:${s.subeId}:${s.grup}`;
      let t = gruplar.get(anahtar);
      if (!t) { t = bosSatir(f.id, f.kod, s.subeId, s.subeAdi, s.grup); gruplar.set(anahtar, t); }
      ekle(t, m, bes);
      const avans = s.puantaj.kesintiler[AVANS_KESINTISI] ?? 0, nafaka = s.puantaj.kesintiler[NAFAKA_KESINTISI] ?? 0, haciz = s.puantaj.kesintiler[HACIZ_KESINTISI] ?? 0;
      let diger = 0;
      for (const [ad, tutar] of Object.entries(s.puantaj.kesintiler)) if (ad !== AVANS_KESINTISI && ad !== BES_KESINTISI && ad !== NAFAKA_KESINTISI && ad !== HACIZ_KESINTISI) diger += tutar ?? 0;
      const top = avans + bes + nafaka + haciz + diger;
      if (top > 0) {
        const ek = ekHarita.get(s.personelId);
        kesintiler.push({ firmaId: f.id, firmaKod: f.kod, personelId: s.personelId, sicilNo: ek?.sicil_no ?? "", adSoyad: `${s.ad} ${s.soyad}`, grup: s.grup, subeAdi: s.subeAdi,
          lokasyonAdi: s.lokasyonAdi, departman: ek?.departman ?? "", avansKurus: avans, besKurus: bes, nafakaKurus: nafaka, hacizKurus: haciz, digerKesintiKurus: diger, toplamKesintiKurus: top });
      }
    }
  }
  const tahakkukListe = [...gruplar.values()].sort((a, b) => a.firmaKod.localeCompare(b.firmaKod, "tr") || a.subeAdi.localeCompare(b.subeAdi, "tr") || a.grup.localeCompare(b.grup, "tr"));
  const toplam = bosSatir(firmaId ?? 0, "", 0, "Toplam", "");
  for (const t of tahakkukListe) for (const a of TOPLANAN) (toplam[a] as number) += t[a] as number;
  kesintiler.sort((a, b) => a.firmaKod.localeCompare(b.firmaKod, "tr") || a.adSoyad.localeCompare(b.adSoyad, "tr"));
  const kesintiToplam = kesintiler.reduce((acc, x) => {
    acc.avansKurus += x.avansKurus; acc.besKurus += x.besKurus; acc.nafakaKurus += x.nafakaKurus; acc.hacizKurus += x.hacizKurus; acc.digerKesintiKurus += x.digerKesintiKurus; acc.toplamKesintiKurus += x.toplamKesintiKurus;
    return acc;
  }, { avansKurus: 0, besKurus: 0, nafakaKurus: 0, hacizKurus: 0, digerKesintiKurus: 0, toplamKesintiKurus: 0 });
  const uyarilar = taslakFirma > 0 ? [`${taslakFirma} firmada dönem kilitli değil; taslak bordrodan hesaplandı.`] : [];
  if (tazminatli) uyarilar.push(`Tazminat Bordrosu'ndaki ${tazminatli} kişinin ihbarı ve vergisi bu tabloda yoktur; muhtasarda ikisi toplanır.`);
  return { firmaId, yil, ay, tahakkuk: tahakkukListe, tahakkukToplam: toplam, kesintiler, kesintiToplam, uyarilar };
}

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const idT = z.number().int().positive();
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
const firmaOpsT = idT.nullable();
const yanHakGirdiT = z.object({ id: idT.optional(), firmaId: idT, yil: yilT, ay: ayT, tur: z.string().max(60).nullish(), birim: z.enum(BIRIMLER), toplamKurus: z.number(),
  indirimKurus: z.number().nullish(), aciklama: z.string().max(500).nullish() }) as unknown as z.ZodType<MaliyetYanHakGirdi>;
const ticariGirdiT = z.object({ firmaId: idT, yil: yilT, ay: ayT, lokasyonId: idT.nullish(), kanal: z.enum(["MAGAZA", "ONLINE"]).nullish(), ciroKurus: z.number(), kotaKurus: z.number().nullish(),
  adet: z.number().nullish(), durum: z.enum(DURUMLAR).nullish(), aciklama: z.string().max(500).nullish() }) as unknown as z.ZodType<MaliyetTicariGirdi>;
const topluT = z.array(z.object({ kod: z.string().max(60), ciroKurus: z.number(), kotaKurus: z.number(), adet: z.number().optional(), durum: z.enum(DURUMLAR).nullish() })).max(5000);

export async function yanHakKaydet(q: Sorgulayici, k: Kimlik, ip: string | null, girdi: MaliyetYanHakGirdi): Promise<number> {
  firmaKapisi(k, girdi.firmaId);
  const tur = trBuyuk((girdi.tur ?? "MULTİNET").trim()) || "MULTİNET";
  const toplam = Math.max(0, Math.round(girdi.toplamKurus)), indirim = Math.max(0, Math.round(girdi.indirimKurus ?? 0)), net = Math.max(0, toplam - indirim);
  const aciklama = girdi.aciklama?.trim() || null;
  if (!(await tek(q, "SELECT 1 FROM firma WHERE id = :f", { f: girdi.firmaId }))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  let id = girdi.id ?? null;
  if (!id) id = (await tek<{ id: number }>(q, "SELECT id FROM maliyet_yan_hak WHERE firma_id = :f AND yil = :y AND ay = :a AND tur = :t AND birim = :b",
    { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, t: tur, b: girdi.birim }))?.id ?? null;
  const p = { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, t: tur, b: girdi.birim, top: toplam, ind: indirim, net, ack: aciklama };
  if (id) {
    const eski = await tek<{ firma_id: number }>(q, "SELECT * FROM maliyet_yan_hak WHERE id = :id", { id });
    if (!eski) throw new HttpHatasi(404, "bulunamadi", "Yan hak kaydı bulunamadı");
    firmaKapisi(k, Number(eski.firma_id));
    await calistir(q, `UPDATE maliyet_yan_hak SET firma_id = :f, yil = :y, ay = :a, tur = :t, birim = :b, toplam_kurus = :top, indirim_kurus = :ind, net_kurus = :net, aciklama = :ack, guncelleme = now() WHERE id = :id`, { ...p, id });
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maliyet_yan_hak", kayitId: id, islem: "GÜNCELLE", eski, yeni: { tur, birim: girdi.birim, toplam, indirim, net }, ip });
    return Number(id);
  }
  const yeni = await ekleId(q, `INSERT INTO maliyet_yan_hak (firma_id, yil, ay, tur, birim, toplam_kurus, indirim_kurus, net_kurus, aciklama) VALUES (:f, :y, :a, :t, :b, :top, :ind, :net, :ack)`, p);
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maliyet_yan_hak", kayitId: yeni, islem: "EKLE", eski: undefined, yeni: { firmaId: girdi.firmaId, yil: girdi.yil, ay: girdi.ay, tur, birim: girdi.birim, net }, ip });
  return yeni;
}

async function ticariKaydet(q: Sorgulayici, k: Kimlik, ip: string | null, girdi: MaliyetTicariGirdi): Promise<number> {
  firmaKapisi(k, girdi.firmaId);
  const lokId = girdi.lokasyonId ?? null;
  const kanal: "MAGAZA" | "ONLINE" = lokId === null ? "ONLINE" : (girdi.kanal ?? "MAGAZA");
  const ciro = Math.max(0, Math.round(girdi.ciroKurus)), kota = Math.max(0, Math.round(girdi.kotaKurus ?? 0)), adet = Math.max(0, Math.round(girdi.adet ?? 0));
  const durum = girdi.durum ?? null;
  const aciklama = girdi.aciklama?.trim() || null;
  if (!(await tek(q, "SELECT 1 FROM firma WHERE id = :f", { f: girdi.firmaId }))) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  if (lokId !== null) {
    const l = await tek<{ firma_id: number }>(q, "SELECT firma_id FROM lokasyon WHERE id = :l", { l: lokId });
    if (!l || Number(l.firma_id) !== girdi.firmaId) throw hata422("Lokasyon bu firmaya ait değil");
  }
  const mevcut = lokId !== null
    ? await tek<{ id: number }>(q, "SELECT id FROM maliyet_ticari WHERE firma_id = :f AND yil = :y AND ay = :a AND lokasyon_id = :l", { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, l: lokId })
    : await tek<{ id: number }>(q, "SELECT id FROM maliyet_ticari WHERE firma_id = :f AND yil = :y AND ay = :a AND lokasyon_id IS NULL AND kanal = 'ONLINE'", { f: girdi.firmaId, y: girdi.yil, a: girdi.ay });
  if (mevcut) {
    await calistir(q, "UPDATE maliyet_ticari SET ciro_kurus = :c, kota_kurus = :k, adet = :ad, durum = :d, aciklama = :ack, guncelleme = now() WHERE id = :id", { id: mevcut.id, c: ciro, k: kota, ad: adet, d: durum, ack: aciklama });
    await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maliyet_ticari", kayitId: Number(mevcut.id), islem: "GÜNCELLE", eski: undefined, yeni: { ciro, kota, adet, durum }, ip });
    return Number(mevcut.id);
  }
  const id = await ekleId(q, `INSERT INTO maliyet_ticari (firma_id, yil, ay, lokasyon_id, kanal, ciro_kurus, kota_kurus, adet, durum, aciklama) VALUES (:f, :y, :a, :l, :kn, :c, :k, :ad, :d, :ack)`,
    { f: girdi.firmaId, y: girdi.yil, a: girdi.ay, l: lokId, kn: kanal, c: ciro, k: kota, ad: adet, d: durum, ack: aciklama });
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maliyet_ticari", kayitId: id, islem: "EKLE", eski: undefined, yeni: { firmaId: girdi.firmaId, yil: girdi.yil, ay: girdi.ay, lokId, kanal, ciro }, ip });
  return id;
}

export const muhasebeKanallari = {
  tahakkuk: async (db: Havuz, k: Kimlik, a: unknown[]): Promise<TahakkukKesintiVerisi> => { const [f, y, m] = dogrula(z.tuple([firmaOpsT, yilT, ayT]), a); return tahakkuk(db, k, f, y, m); },

  async yanHakListe(db: Havuz, k: Kimlik, a: unknown[]): Promise<MaliyetYanHakSatiri[]> {
    const [firmaId, yil, ay] = dogrula(z.tuple([firmaOpsT, yilT, ayT.nullish()]), a);
    if (firmaId !== null) firmaKapisi(k, firmaId);
    const izinli = firmaId === null ? firmaSuzgeci(k) : null;
    const rows = await tum<{ id: number; firma_id: number; firma_kod: string; yil: number; ay: number; tur: string; birim: LokasyonBirim; toplam_kurus: number; indirim_kurus: number; net_kurus: number; aciklama: string | null }>(db,
      `SELECT y.id, y.firma_id, f.kod AS firma_kod, y.yil, y.ay, y.tur, y.birim, y.toplam_kurus, y.indirim_kurus, y.net_kurus, y.aciklama
         FROM maliyet_yan_hak y JOIN firma f ON f.id = y.firma_id
        WHERE y.yil = :y AND (:f::bigint IS NULL OR y.firma_id = :f::bigint) AND (:a::int IS NULL OR y.ay = :a::int) AND (:izinli::bigint[] IS NULL OR y.firma_id = ANY(:izinli::bigint[]))
        ORDER BY y.ay, f.kod, y.tur, y.birim`, { y: yil, f: firmaId, a: ay ?? null, izinli });
    return rows.map((r) => ({ id: Number(r.id), firmaId: Number(r.firma_id), firmaKod: r.firma_kod, yil: r.yil, ay: r.ay, tur: r.tur, birim: r.birim, toplamKurus: r.toplam_kurus, indirimKurus: r.indirim_kurus, netKurus: r.net_kurus, aciklama: r.aciklama }));
  },
  yanHakKaydet: (db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> => { const [g] = dogrula(z.tuple([yanHakGirdiT]), a); return islem(db, (q) => yanHakKaydet(q, k, ip, g)); },
  async yanHakSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<void> {
    const [id] = dogrula(z.tuple([idT]), a);
    await islem(db, async (q) => {
      const eski = await tek<{ firma_id: number }>(q, "SELECT * FROM maliyet_yan_hak WHERE id = :id", { id });
      if (!eski) return;
      firmaKapisi(k, Number(eski.firma_id));
      await calistir(q, "DELETE FROM maliyet_yan_hak WHERE id = :id", { id });
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "maliyet_yan_hak", kayitId: id, islem: "SİL", eski, yeni: undefined, ip });
    });
  },

  async ticariListe(db: Havuz, k: Kimlik, a: unknown[]): Promise<MaliyetTicariSatiri[]> {
    const [firmaId, yil, ay] = dogrula(z.tuple([firmaOpsT, yilT, ayT]), a);
    if (firmaId !== null) firmaKapisi(k, firmaId);
    const izinli = firmaId === null ? firmaSuzgeci(k) : null;
    const rows = await tum<{ id: number; firma_id: number; firma_kod: string; yil: number; ay: number; lokasyon_id: number | null; lokasyon_kod: string; lokasyon_ad: string; kanal: "MAGAZA" | "ONLINE";
      ciro_kurus: number; kota_kurus: number; adet: number; durum: LokasyonDurum | null; aciklama: string | null }>(db,
      `SELECT t.id, t.firma_id, f.kod AS firma_kod, t.yil, t.ay, t.lokasyon_id, COALESCE(l.kod, 'ONLINE') AS lokasyon_kod, COALESCE(l.ad, 'Online Satış') AS lokasyon_ad,
              t.kanal, t.ciro_kurus, t.kota_kurus, t.adet, t.durum, t.aciklama
         FROM maliyet_ticari t JOIN firma f ON f.id = t.firma_id LEFT JOIN lokasyon l ON l.id = t.lokasyon_id
        WHERE t.yil = :y AND t.ay = :a AND (:f::bigint IS NULL OR t.firma_id = :f::bigint) AND (:izinli::bigint[] IS NULL OR t.firma_id = ANY(:izinli::bigint[]))
        ORDER BY f.kod, t.kanal, lokasyon_kod`, { y: yil, a: ay, f: firmaId, izinli });
    return rows.map((r) => ({ id: Number(r.id), firmaId: Number(r.firma_id), firmaKod: r.firma_kod, yil: r.yil, ay: r.ay, lokasyonId: r.lokasyon_id === null ? null : Number(r.lokasyon_id), lokasyonKod: r.lokasyon_kod,
      lokasyonAd: r.lokasyon_ad, kanal: r.kanal, ciroKurus: r.ciro_kurus, kotaKurus: r.kota_kurus, adet: r.adet, durum: r.durum, aciklama: r.aciklama }));
  },
  ticariKaydet: (db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<number> => { const [g] = dogrula(z.tuple([ticariGirdiT]), a); return islem(db, (q) => ticariKaydet(q, k, ip, g)); },

  async ticariToplu(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<{ yazilan: number; bulunamayan: string[] }> {
    const [firmaId, yil, ay, satirlar] = dogrula(z.tuple([idT, yilT, ayT, topluT]), a);
    firmaKapisi(k, firmaId);
    return islem(db, async (q) => {
      const kodlar = new Map((await tum<{ id: number; kod: string }>(q, "SELECT id, kod FROM lokasyon WHERE firma_id = :f", { f: firmaId })).map((l) => [trBuyuk(l.kod.trim()), Number(l.id)]));
      const bulunamayan: string[] = [];
      let yazilan = 0;
      for (const s of satirlar) {
        const kod = trBuyuk(s.kod.trim());
        if (!kod) continue;
        if (kod === "ONLINE" || kod === "ONLİNE") {
          await ticariKaydet(q, k, ip, { firmaId, yil, ay, lokasyonId: null, kanal: "ONLINE", ciroKurus: s.ciroKurus, kotaKurus: s.kotaKurus, adet: s.adet ?? 0, durum: s.durum ?? null });
          yazilan++; continue;
        }
        const lokId = kodlar.get(kod);
        if (!lokId) { bulunamayan.push(s.kod.trim()); continue; }
        await ticariKaydet(q, k, ip, { firmaId, yil, ay, lokasyonId: lokId, kanal: "MAGAZA", ciroKurus: s.ciroKurus, kotaKurus: s.kotaKurus, adet: s.adet ?? 0, durum: s.durum ?? null });
        yazilan++;
      }
      return { yazilan, bulunamayan };
    });
  },
};

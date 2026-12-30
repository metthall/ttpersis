/**
 * Raporlar (`rapor:getir`, `rapor:sablonlar|sablonKaydet|sablonSil`) — packages/db/src/rapor.ts ile aynı kurallar ve aynı RaporTablosu biçimi.
 * Sunucuda olanlar: maliyet, personel listesi, ücret geçmişi, izin/avans dökümü, banka ödeme listesi, muhasebe fişi taslağı.
 * Rapor Merkezi raporları (karşılaştırma, turnover, kıdem/izin karşılığı, demografi, teşvik, kalem analizi, mesai/devamsızlık, karne) rpc/rapor-merkezi.ts'de.
 * Excel/PDF çıktıları rpc/rapor-cikti.ts içinde (`rapor:excel`, `rapor:pdf`).
 */
import type { Havuz, Sorgulayici } from "@bordro/db-pg";
import { islem } from "@bordro/db-pg";
import { D, type Decimal } from "@bordro/motor";
import type { BankaOdemeTuru, RaporGrafik, RaporKolonu, RaporKpi, RaporSablonu, RaporTablosu } from "@bordro/db/tipler";
import { z } from "zod";
import { AVANS_KESINTISI } from "../bordro/cekirdek.js";
import { odemeAyi } from "../bordro/odeme.js";
import { bordroGetir, kilitliMaliyetSatirlari, type MaliyetSatiri } from "../bordro/servis.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, firmaSuzgeci, izinVar, type Kimlik } from "../kimlik.js";
import { arabuluculukBordroDahilKisiler } from "./hukuk.js";
import { bordroKarsilastirma, demografiRaporu, kalemAnalizi, kidemIzinKarsiligi, mesaiDevamsizlikRaporu, personelBordroKarnesi, tazminatBordrosu, tesvikRaporu, turnoverRaporu } from "./rapor-merkezi.js";

type Satir = Awaited<ReturnType<typeof bordroGetir>>["satirlar"][number];
type MaliyetGrubu = "AY" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "PERSONEL";
interface MaliyetSecenegi { lokasyonTipId?: number | null; lokasyonGrupId?: number | null }

const iki = (n: number) => String(n).padStart(2, "0");
const str = (v: unknown) => (v == null ? "0" : String(v));
const para = (d: Decimal) => d.toFixed(2);
const kurus = (k: number | null | undefined) => D(k ?? 0).div(100).toFixed(2);
const trPara = (v: string | number) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))} TL`;
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const k0 = (alan: string, baslik: string, tur: RaporKolonu["tur"] = "metin"): RaporKolonu => ({ alan, baslik, tur });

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
export const tum = async <T>(q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<T[]> => { const [s, v] = adli(sql, p); return (await q.query(s, v)).rows as T[]; };
export const tek = async <T>(q: Sorgulayici, sql: string, p: Record<string, unknown> = {}): Promise<T | undefined> => (await tum<T>(q, sql, p))[0];

interface FirmaBilgi { id: number; kod: string; unvan: string }
export async function firmalar(q: Sorgulayici, k: Kimlik, firmaId: number | null): Promise<FirmaBilgi[]> {
  if (firmaId !== null) {
    if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
    const f = await tek<FirmaBilgi>(q, "SELECT id, kod, unvan FROM firma WHERE id = :f", { f: firmaId });
    if (!f) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
    return [{ ...f, id: Number(f.id) }];
  }
  const izinli = firmaSuzgeci(k);
  return (await tum<FirmaBilgi>(q, "SELECT id, kod, unvan FROM firma WHERE aktif ORDER BY kod, id")).map((f) => ({ ...f, id: Number(f.id) })).filter((f) => !izinli || izinli.includes(f.id));
}

export function aylar(bas: string, son: string): Array<[number, number]> {
  const [by, ba] = bas.split("-").map(Number) as [number, number];
  const [sy, sa] = son.split("-").map(Number) as [number, number];
  if (!by || !ba || !sy || !sa) throw hata422("Dönem YYYY-AA biçiminde olmalı");
  const b = by * 12 + ba - 1, s = sy * 12 + sa - 1;
  if (s < b) throw hata422("Bitiş ayı başlangıçtan önce olamaz");
  if (s - b >= 36) throw hata422("En çok 36 aylık aralık seçilebilir");
  return Array.from({ length: s - b + 1 }, (_, i) => [Math.floor((b + i) / 12), ((b + i) % 12) + 1]);
}
export async function kayitliAylar(q: Sorgulayici, firmaId: number, bas: string, son: string): Promise<Array<[number, number]>> {
  const var_ = new Set((await tum<{ d: string }>(q, "SELECT DISTINCT to_char(make_date(d.yil, d.ay, 1), 'YYYY-MM') AS d FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = :f", { f: firmaId })).map((r) => r.d));
  return aylar(bas, son).filter(([y, a]) => var_.has(`${y}-${iki(a)}`));
}

const MALIYET_KALEMLERI = [
  ["brut", "Brüt", (r: Record<string, unknown>) => D(str(r.brutToplam))],
  ["net", "Net ödenen", (r: Record<string, unknown>) => D(str(r.netOdenecek))],
  ["isciSgk", "İşçi SGK + işsizlik", (r: Record<string, unknown>) => D(str(r.isciSgk)).plus(str(r.isciIssizlik))],
  ["gv", "Gelir vergisi", (r: Record<string, unknown>) => D(str(r.odenecekGv))],
  ["damga", "Damga", (r: Record<string, unknown>) => D(str(r.damga))],
  ["sair", "Diğer kesintiler", (r: Record<string, unknown>) => D(str(r.sairKesinti))],
  ["isverenSgk", "İşveren SGK + işsizlik", (r: Record<string, unknown>) => D(str(r.isverenSgk)).plus(str(r.isverenIssizlik))],
  ["istisna", "SGK teşvik/istisna", (r: Record<string, unknown>) => D(str(r.isverenIstisna))],
] as const;
export const maliyet = (r: Record<string, unknown>) => D(str(r.brutToplam)).plus(str(r.isverenSgk)).plus(str(r.isverenIssizlik)).minus(str(r.isverenIstisna));

function grupAnahtari(x: MaliyetSatiri, grup: Exclude<MaliyetGrubu, "LOKASYON_GRUP">, y: number, a: number, firmaId?: number): [string, string, string] {
  const f = firmaId !== undefined ? `f${firmaId}:` : "";
  switch (grup) {
    case "AY": return [`${y}-${iki(a)}`, `${y}-${iki(a)}`, `${y}-${iki(a)}`];
    case "SUBE": return [`${f}s${x.subeId}`, x.subeAdi, x.subeAdi];
    case "LOKASYON": return x.lokasyonId ? [`${f}l${x.lokasyonId}`, x.lokasyonAdi || `Lokasyon ${x.lokasyonId}`, x.lokasyonAdi] : [`${f}l0`, "(Lokasyon girilmemiş)", "\uFFFF"];
    case "PERSONEL": return [`${f}p${x.personelId}`, `${x.ad} ${x.soyad} (${x.personelId})`, `${x.ad} ${x.soyad}`];
  }
}

/** Alt grupları (`ust_id`) döngüye girmeden toplayıp hedef grup kümesini döndürür. */
function altGrupKumesi(gruplar: ReadonlyArray<{ id: number; ust_id: number | null }>, kokId: number): Set<number> {
  const cocuklar = new Map<number, number[]>();
  for (const g of gruplar) {
    if (g.ust_id == null) continue;
    const liste = cocuklar.get(g.ust_id) ?? [];
    liste.push(g.id);
    cocuklar.set(g.ust_id, liste);
  }
  const sonuc = new Set<number>([kokId]);
  const kuyruk = [kokId];
  while (kuyruk.length) {
    const id = kuyruk.shift()!;
    for (const c of cocuklar.get(id) ?? []) {
      if (!sonuc.has(c)) { sonuc.add(c); kuyruk.push(c); }
    }
  }
  return sonuc;
}

export interface LokasyonGrupFiltre { ids: Set<number>; etiket: string }
export interface LokasyonTipGrupBilgisi {
  tip: { id: number; ad: string; coklu_uyelik: number };
  harita: Map<number, Array<{ id: number; etiket: string; sira: string }>>;
}
export const baslikGrupEki = (etiket?: string) => (etiket ? ` · ${etiket}` : "");

/** `lokasyonGrupId` verilmişse alt grupları (`ust_id`) ile birlikte kapsanan lokasyon id kümesini ve etiketini döner. */
export async function lokasyonGrupCoz(q: Sorgulayici, lokasyonGrupId?: number | null): Promise<LokasyonGrupFiltre | null> {
  if (!lokasyonGrupId) return null;
  const tumGruplar = (await tum<{ id: number | string; ust_id: number | string | null; kod: string; ad: string }>(q, "SELECT id, ust_id, kod, ad FROM lokasyon_grup"))
    .map((g) => ({ id: Number(g.id), ust_id: g.ust_id == null ? null : Number(g.ust_id), kod: g.kod, ad: g.ad }));
  const filtreGrup = tumGruplar.find((g) => g.id === lokasyonGrupId);
  if (!filtreGrup) throw new HttpHatasi(404, "bulunamadi", "Lokasyon grubu bulunamadı");
  const grupIds = altGrupKumesi(tumGruplar, filtreGrup.id);
  const ids = new Set(
    (await tum<{ grup_id: number | string; lokasyon_id: number | string }>(q, "SELECT grup_id, lokasyon_id FROM lokasyon_grup_uye"))
      .filter((u) => grupIds.has(Number(u.grup_id)))
      .map((u) => Number(u.lokasyon_id)),
  );
  return { ids, etiket: `${filtreGrup.kod} ${filtreGrup.ad}` };
}

/** Gruplamalı lokasyon tipi ve `lokasyon_id → grup[]` eşlemesini döner (`LOKASYON_GRUP` raporları için). */
export async function lokasyonTipGrubuCoz(q: Sorgulayici, lokasyonTipId?: number | null): Promise<LokasyonTipGrupBilgisi> {
  if (!lokasyonTipId) throw hata422("Lokasyon grubu bazında rapor için lokasyon tipi seçilmeli");
  const tipHam = await tek<{ id: number | string; kod: string; ad: string; gruplamali: number | string; coklu_uyelik: number | string }>(
    q, "SELECT id, kod, ad, gruplamali, coklu_uyelik FROM lokasyon_tipi WHERE id = :id", { id: lokasyonTipId },
  );
  if (!tipHam || Number(tipHam.gruplamali) !== 1) throw new HttpHatasi(404, "bulunamadi", "Gruplamalı lokasyon tipi bulunamadı");
  const tip = { id: Number(tipHam.id), ad: tipHam.ad, coklu_uyelik: Number(tipHam.coklu_uyelik) };
  const tipGruplar = (await tum<{ id: number | string; kod: string; ad: string }>(
    q, "SELECT id, kod, ad FROM lokasyon_grup WHERE tip_id = :t AND aktif = 1 ORDER BY kod, id", { t: tip.id },
  )).map((g) => ({ id: Number(g.id), kod: g.kod, ad: g.ad }));
  const grupMap = new Map(tipGruplar.map((g) => [g.id, { id: g.id, etiket: `${g.kod} ${g.ad}`, sira: `${g.kod} ${g.ad}` }]));
  const harita = new Map<number, Array<{ id: number; etiket: string; sira: string }>>();
  for (const u of await tum<{ grup_id: number | string; lokasyon_id: number | string }>(q, "SELECT grup_id, lokasyon_id FROM lokasyon_grup_uye")) {
    const h = grupMap.get(Number(u.grup_id));
    if (!h) continue;
    const lid = Number(u.lokasyon_id);
    const liste = harita.get(lid) ?? [];
    liste.push(h);
    harita.set(lid, liste);
  }
  return { tip, harita };
}

async function lokasyonGrupEtiketleri(q: Sorgulayici): Promise<{ varMi: boolean; harita: Map<number, string> }> {
  const rows = await tum<{ lokasyon_id: number | string; kod: string; ad: string }>(
    q, `SELECT u.lokasyon_id, g.kod, g.ad FROM lokasyon_grup_uye u JOIN lokasyon_grup g ON g.id = u.grup_id WHERE g.aktif = 1`,
  );
  if (!rows.length) return { varMi: false, harita: new Map() };
  const setMap = new Map<number, Set<string>>();
  for (const r of rows) {
    const lid = Number(r.lokasyon_id);
    let set = setMap.get(lid);
    if (!set) { set = new Set<string>(); setMap.set(lid, set); }
    set.add(`${r.kod} ${r.ad}`);
  }
  const harita = new Map<number, string>();
  for (const [lid, set] of setMap) harita.set(lid, [...set].sort((a, b) => a.localeCompare(b, "tr")).join(", "));
  return { varMi: true, harita };
}

async function maliyetRaporu(q: Sorgulayici, k: Kimlik, firmaId: number | null, bas: string, son: string, grup: MaliyetGrubu, secenek?: MaliyetSecenegi): Promise<RaporTablosu> {
  const hedef = await firmalar(q, k, firmaId);
  const cokluFirma = firmaId === null;
  const firmaKolonlu = cokluFirma && grup !== "AY" && grup !== "LOKASYON_GRUP";
  const uyarilar: string[] = [];

  const grupFiltre = await lokasyonGrupCoz(q, secenek?.lokasyonGrupId);
  const filtreLokasyonIds = grupFiltre?.ids ?? null;
  const filtreEtiketi = baslikGrupEki(grupFiltre?.etiket);

  const tipCozum = grup === "LOKASYON_GRUP" ? await lokasyonTipGrubuCoz(q, secenek?.lokasyonTipId) : null;
  const tipBilgi = tipCozum?.tip ?? null;
  const lokGrupHarita = tipCozum?.harita ?? new Map<number, Array<{ id: number; etiket: string; sira: string }>>();

  type Birikim = { firma: string; etiket: string; sira: string; kisiler: Set<string>; aylar: Set<string>; gun: number; t: Map<string, Decimal>; maliyet: Decimal };
  const gruplar = new Map<string, Birikim>();
  const genelKisiler = new Set<string>();
  let genelGun = 0;
  const genelKalem = new Map<string, Decimal>();
  let genelMaliyet = D(0);
  let cokluUyelikGoruldu = false;
  let taslak = 0, toplamKayitliAy = 0;

  const biriktir = (anahtar: string, firmaKod: string, etiket: string, sira: string, x: MaliyetSatiri, fId: number, y: number, a: number) => {
    let g = gruplar.get(anahtar);
    if (!g) { g = { firma: firmaKod, etiket, sira: firmaKolonlu ? `${firmaKod}|${sira}` : sira, kisiler: new Set(), aylar: new Set(), gun: 0, t: new Map(), maliyet: D(0) }; gruplar.set(anahtar, g); }
    g.kisiler.add(`${fId}:${x.personelId}`);
    g.aylar.add(`${y}-${a}`);
    g.gun += x.puantaj.primGunu;
    for (const [kk, , fn] of MALIYET_KALEMLERI) g.t.set(kk, (g.t.get(kk) ?? D(0)).plus(fn(x.sonuc)));
    g.maliyet = g.maliyet.plus(maliyet(x.sonuc));
  };

  for (const f of hedef) {
    const ay = await kayitliAylar(q, f.id, bas, son);
    toplamKayitliAy += ay.length;
    for (const [y, a] of ay) {
      // Kilitli ay kayıtlı sonuçtan tek sorguyla okunur; kilitli değilse eskisi gibi taslak hesabı.
      let satirlar: MaliyetSatiri[] | null = await kilitliMaliyetSatirlari(q, f.id, y, a);
      if (!satirlar) { taslak++; satirlar = (await bordroGetir(q, f.id, y, a)).satirlar.filter((x) => x.sonuc) as MaliyetSatiri[]; }
      for (const x of satirlar) {
        if (filtreLokasyonIds && (x.lokasyonId == null || !filtreLokasyonIds.has(x.lokasyonId))) continue;
        genelKisiler.add(`${f.id}:${x.personelId}`);
        genelGun += x.puantaj.primGunu;
        for (const [kk, , fn] of MALIYET_KALEMLERI) genelKalem.set(kk, (genelKalem.get(kk) ?? D(0)).plus(fn(x.sonuc)));
        genelMaliyet = genelMaliyet.plus(maliyet(x.sonuc));
        if (grup === "LOKASYON_GRUP") {
          const hedefler = x.lokasyonId != null ? lokGrupHarita.get(x.lokasyonId) : undefined;
          if (hedefler?.length) {
            if (hedefler.length > 1) cokluUyelikGoruldu = true;
            for (const h of hedefler) biriktir(`lg${h.id}`, f.kod, h.etiket, h.sira, x, f.id, y, a);
          } else {
            biriktir("lg0", f.kod, "(Gruba atanmamış)", "\uFFFF", x, f.id, y, a);
          }
        } else {
          const [anahtar, etiket, sira] = grupAnahtari(x, grup, y, a, cokluFirma ? f.id : undefined);
          biriktir(anahtar, f.kod, etiket, sira, x, f.id, y, a);
        }
      }
    }
  }
  if (!toplamKayitliAy) uyarilar.push("Seçilen aralıkta kayıtlı bordro yok.");
  if (taslak) uyarilar.push(`${taslak} ay kilitli değil; taslak bordrodan hesaplandı.`);
  if (tipBilgi?.coklu_uyelik === 1 && cokluUyelikGoruldu) {
    uyarilar.push("Çoklu üyelikli lokasyon tipi: birden fazla gruba üye lokasyonlar her grupta yer alır; genel toplam tekil bordro satırlarından hesaplanır.");
  }
  const basliklar: Record<MaliyetGrubu, string> = { AY: "Ay", SUBE: "Şube", LOKASYON: "Çalışma lokasyonu", LOKASYON_GRUP: "Lokasyon grubu", PERSONEL: "Personel" };
  const baslikEtiketi = grup === "LOKASYON_GRUP" ? tipBilgi!.ad : basliklar[grup];
  const kolonlar: RaporKolonu[] = [
    ...(firmaKolonlu ? [k0("firma", "Firma")] : []), k0("grup", baslikEtiketi), k0("kisi", grup === "PERSONEL" ? "Ay sayısı" : "Kişi", "sayi"), k0("gun", "Prim günü", "sayi"),
    ...MALIYET_KALEMLERI.map(([alan, baslik]) => k0(alan, baslik, "para")), k0("maliyet", "Toplam maliyet", "para"),
  ];
  const sirali = [...gruplar.values()].sort((x, z) => x.sira.localeCompare(z.sira, "tr"));
  const satirlar = sirali.map((g) => ({
    ...(firmaKolonlu ? { firma: g.firma } : {}), grup: g.etiket, kisi: grup === "PERSONEL" ? g.aylar.size : g.kisiler.size, gun: g.gun,
    ...Object.fromEntries(MALIYET_KALEMLERI.map(([kk]) => [kk, para(g.t.get(kk) ?? D(0))])), maliyet: para(g.maliyet),
  }));
  const toplamKalem = (kk: string) => genelKalem.get(kk) ?? D(0);
  const toplam: Record<string, string | number | null> = {
    ...(firmaKolonlu ? { firma: "Toplam" } : {}), grup: firmaKolonlu ? "" : "Toplam",
    kisi: grup === "PERSONEL" ? satirlar.reduce((t, s) => t + Number(s.kisi), 0) : genelKisiler.size, gun: genelGun,
    ...Object.fromEntries(MALIYET_KALEMLERI.map(([kk]) => [kk, para(toplamKalem(kk))])), maliyet: para(genelMaliyet),
  };
  const kpiler: RaporKpi[] = [
    { etiket: "Toplam Maliyet", deger: trPara(para(genelMaliyet)), alt: `${genelKisiler.size} tekil kişi` },
    { etiket: "Brüt Toplam", deger: trPara(para(toplamKalem("brut"))), alt: `${toplam.gun} prim günü` },
    { etiket: "Net Ödenen", deger: trPara(para(toplamKalem("net"))) },
    { etiket: "SGK Teşvik Kazancı", deger: trPara(para(toplamKalem("istisna"))), vurgu: "iyi" },
  ];
  const grafikNoktalar = (grup === "AY" ? sirali : [...sirali].sort((a, b) => b.maliyet.cmp(a.maliyet)).slice(0, 12)).map((g) => ({ etiket: firmaKolonlu ? `${g.firma} ${g.etiket}` : g.etiket, deger: Number(para(g.maliyet)) }));
  const grafikler: RaporGrafik[] = grafikNoktalar.length ? [{ baslik: `${baslikEtiketi} bazında maliyet`, tur: grup === "AY" ? "bar" : "yatay", birim: "para", noktalar: grafikNoktalar }] : [];
  return { baslik: `Maliyet raporu (${baslikEtiketi.toLocaleLowerCase("tr-TR")} bazında${filtreEtiketi}) ${bas} – ${son}`, kolonlar, satirlar, toplam, uyarilar, kpiler, grafikler };
}

async function personelListesi(q: Sorgulayici, k: Kimlik, firmaId: number | null, tarih: string | null, lokasyonGrupId?: number | null): Promise<RaporTablosu> {
  const coklu = firmaId === null;
  const izinli = (await firmalar(q, k, firmaId)).map((f) => f.id);
  const grupFiltre = await lokasyonGrupCoz(q, lokasyonGrupId);
  const grupEtiket = await lokasyonGrupEtiketleri(q);
  const satirlar = await tum<Record<string, string | number | null>>(q,
    `SELECT f.kod AS firma, COALESCE(p.sicil_no, '') AS sicil, p.soyad, p.ad, p.tc_kimlik_no AS tc, s.ad AS sube,
            p.lokasyon_id, COALESCE(l.ad, '') AS lokasyon, p.departman, p.gorev,
            p.ise_giris, p.isten_cikis, p.grup, p.ucret_tipi, p.ucret_sekli, p.tahakkuk_sekli,
            to_char(p.ucret_kurus / 100.0, 'FM999999990.00') AS ucret, p.meslek_kodu
       FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
      WHERE p.firma_id = ANY(:izinli::bigint[])
        AND (:t::date IS NULL OR (p.ise_giris <= :t::date AND (p.isten_cikis IS NULL OR p.isten_cikis >= :t::date)))
      ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, { izinli, t: tarih || null });
  const out = satirlar
    .filter((s) => !grupFiltre || (s.lokasyon_id != null && grupFiltre.ids.has(Number(s.lokasyon_id))))
    .map((s): Record<string, string | number | null> => {
      const lid = s.lokasyon_id == null ? null : Number(s.lokasyon_id);
      const r: Record<string, string | number | null> = { ...s, sicil: String(s.sicil ?? '') };
      delete r.lokasyon_id;
      if (grupEtiket.varMi) r.lokasyon_grubu = lid != null ? (grupEtiket.harita.get(lid) ?? "") : "";
      if (!coklu) delete r.firma;
      return r;
    });
  const ek = baslikGrupEki(grupFiltre?.etiket);
  return {
    baslik: `${tarih ? `Personel listesi (${tarih} itibarıyla çalışanlar)` : "Personel listesi (tümü)"}${ek}`,
    kolonlar: [...(coklu ? [k0("firma", "Firma")] : []), k0("sicil", "Sicil"), k0("ad", "Ad"), k0("soyad", "Soyad"), k0("tc", "TC kimlik no"), k0("sube", "Şube"), k0("lokasyon", "Lokasyon"),
      ...(grupEtiket.varMi ? [k0("lokasyon_grubu", "Lokasyon grubu")] : []),
      k0("departman", "Departman"), k0("gorev", "Görev"), k0("ise_giris", "İşe giriş", "tarih"), k0("isten_cikis", "İşten çıkış", "tarih"), k0("grup", "Grup"), k0("ucret_tipi", "Ücret tipi"),
      k0("ucret_sekli", "Ücret şekli"), k0("tahakkuk_sekli", "Net/Brüt"), k0("ucret", "Ücret", "para"), k0("meslek_kodu", "Meslek kodu")],
    satirlar: out, toplam: { ad: `${out.length} kişi` }, uyarilar: [],
    kpiler: [{ etiket: "Toplam Personel", deger: String(out.length) }, { etiket: "Aktif Çalışan", deger: String(out.filter((s) => !s.isten_cikis).length) }],
  };
}

async function ucretGecmisi(q: Sorgulayici, k: Kimlik, firmaId: number | null, bas: string | null, son: string | null, lokasyonGrupId?: number | null): Promise<RaporTablosu> {
  const coklu = firmaId === null;
  const izinli = (await firmalar(q, k, firmaId)).map((f) => f.id);
  const grupFiltre = await lokasyonGrupCoz(q, lokasyonGrupId);
  const kayitlar = await tum<{ firma: string; gun: string; kullanici: string; kayit_id: number; islem: string; eski: Record<string, unknown> | null; yeni: Record<string, unknown> | null; soyad: string; ad: string; sicil_no: string | null; lokasyon_id: number | string | null }>(q,
    `SELECT f.kod AS firma, to_char(d.zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS gun, d.kullanici, d.kayit_id, d.islem, d.eski, d.yeni, p.soyad, p.ad, p.sicil_no, p.lokasyon_id
       FROM denetim_izi d JOIN personel p ON p.id = d.kayit_id JOIN firma f ON f.id = p.firma_id
      WHERE d.tablo = 'personel' AND p.firma_id = ANY(:izinli::bigint[]) AND d.islem IN ('EKLE', 'GÜNCELLE') AND jsonb_exists(d.yeni, 'ucret_kurus')
        AND (:b::text IS NULL OR to_char(d.zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') >= :b::text)
        AND (:s::text IS NULL OR to_char(d.zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') <= :s::text)
      ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", d.id`, { izinli, b: bas || null, s: son || null });
  const satirlar: Record<string, string | number | null>[] = [];
  for (const kk of kayitlar) {
    if (grupFiltre && (kk.lokasyon_id == null || !grupFiltre.ids.has(Number(kk.lokasyon_id)))) continue;
    const yeni = kk.yeni ?? {}, eski = kk.eski ?? {};
    const y = Number(yeni.ucret_kurus ?? 0);
    const e = kk.islem === "EKLE" ? null : Number(eski.ucret_kurus ?? 0);
    if (e != null && e === y) continue;
    satirlar.push({ ...(coklu ? { firma: kk.firma } : {}), sicil: kk.sicil_no ?? '', personel: `${kk.ad} ${kk.soyad}`, tarih: kk.gun, islem: kk.islem === "EKLE" ? "İlk kayıt" : "Değişiklik",
      eski: e == null ? null : kurus(e), yeni: kurus(y), oran: e ? D(y).minus(e).div(e).times(100).toFixed(2) : null, kullanici: kk.kullanici });
  }
  return {
    baslik: `Ücret değişim geçmişi${baslikGrupEki(grupFiltre?.etiket)}`,
    kolonlar: [...(coklu ? [k0("firma", "Firma")] : []), k0("sicil", "Sicil"), k0("personel", "Personel"), k0("tarih", "Tarih", "tarih"), k0("islem", "İşlem"), k0("eski", "Eski ücret", "para"),
      k0("yeni", "Yeni ücret", "para"), k0("oran", "Değişim %", "sayi"), k0("kullanici", "Kullanıcı")],
    satirlar, toplam: null,
    uyarilar: ["Kayıt tarihi değişikliğin programa girildiği gündür (yürürlük tarihi değil). Zirve aktarımıyla gelen ücretler ilk kayıt görünür."],
  };
}

async function izinDokumu(q: Sorgulayici, k: Kimlik, firmaId: number | null, bas: string, son: string, lokasyonGrupId?: number | null): Promise<RaporTablosu> {
  const coklu = firmaId === null;
  const izinli = (await firmalar(q, k, firmaId)).map((f) => f.id);
  const grupFiltre = await lokasyonGrupCoz(q, lokasyonGrupId);
  const satirlar = (await tum<Record<string, string | number | null>>(q,
    `SELECT f.kod AS firma, p.lokasyon_id, COALESCE(p.sicil_no, '') AS sicil, p.ad || ' ' || p.soyad AS personel, i.tur, i.baslangic, i.bitis, i.isbasi, i.kullanim, i.odeme_donemi, i.gun, i.form_no, i.aciklama
       FROM personel_izni i JOIN personel p ON p.id = i.personel_id JOIN firma f ON f.id = p.firma_id
      WHERE p.firma_id = ANY(:izinli::bigint[]) AND ((i.baslangic <= :s::date AND i.bitis >= :b::date) OR i.odeme_donemi BETWEEN to_char(:b::date, 'YYYY-MM') AND to_char(:s::date, 'YYYY-MM'))
      ORDER BY f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu", coalesce(i.baslangic, (i.odeme_donemi || '-01')::date)`, { izinli, b: bas, s: son }))
    .filter((s) => !grupFiltre || (s.lokasyon_id != null && grupFiltre.ids.has(Number(s.lokasyon_id))))
    .map((s): Record<string, string | number | null> => { const r: Record<string, string | number | null> = { ...s, sicil: String(s.sicil ?? '') }; delete r.lokasyon_id; return r; });
  if (!coklu) for (const s of satirlar) delete s.firma;
  // Yeni sütunlar yalnız dolu oldukları dökümde görünür
  const formVar = satirlar.some((s) => s.form_no != null), isbasiVar = satirlar.some((s) => s.isbasi != null), odemeVar = satirlar.some((s) => s.kullanim === "ÖDEME");
  for (const s of satirlar) {
    s.kullanim = s.kullanim === "ÖDEME" ? "Ödeme" : "İzin";
    if (!formVar) delete s.form_no;
    if (!isbasiVar) delete s.isbasi;
    if (!odemeVar) { delete s.kullanim; delete s.odeme_donemi; }
  }
  const toplamGun = satirlar.reduce((t, s) => t + Number(s.gun ?? 0), 0);
  return {
    baslik: `İzin dökümü${baslikGrupEki(grupFiltre?.etiket)} ${bas} – ${son}`,
    kolonlar: [...(coklu ? [k0("firma", "Firma")] : []), k0("sicil", "Sicil"), k0("personel", "Personel"), ...(formVar ? [k0("form_no", "Form no")] : []), k0("tur", "Tür"), k0("baslangic", "Başlangıç", "tarih"), k0("bitis", "Bitiş", "tarih"),
      ...(isbasiVar ? [k0("isbasi", "İşbaşı", "tarih")] : []), ...(odemeVar ? [k0("kullanim", "Kullanım"), k0("odeme_donemi", "Ödeme ayı")] : []), k0("gun", "Gün", "sayi"), k0("aciklama", "Açıklama")],
    satirlar, toplam: { personel: `${satirlar.length} kayıt`, gun: toplamGun }, uyarilar: [],
    kpiler: [{ etiket: "İzin Kaydı", deger: String(satirlar.length) }, { etiket: "Toplam İzin Günü", deger: `${toplamGun} gün` }],
  };
}

async function avansDokumu(q: Sorgulayici, k: Kimlik, firmaId: number | null, bas: string, son: string, lokasyonGrupId?: number | null): Promise<RaporTablosu> {
  const coklu = firmaId === null;
  const izinli = (await firmalar(q, k, firmaId)).map((f) => f.id);
  const grupFiltre = await lokasyonGrupCoz(q, lokasyonGrupId);
  const satirlar = (await tum<Record<string, string | number | null>>(q,
    `SELECT f.kod AS firma, p.lokasyon_id, COALESCE(p.sicil_no, '') AS sicil, p.ad || ' ' || p.soyad AS personel, a.tarih, to_char(a.tutar_kurus / 100.0, 'FM999999990.00') AS tutar, a.kesinti_donemi, a.aciklama
       FROM avans a JOIN personel p ON p.id = a.personel_id JOIN firma f ON f.id = p.firma_id
      WHERE p.firma_id = ANY(:izinli::bigint[]) AND a.tarih BETWEEN :b::date AND :s::date
      ORDER BY a.tarih, f.kod, p.ad COLLATE "tr-TR-x-icu", p.soyad COLLATE "tr-TR-x-icu"`, { izinli, b: bas, s: son }))
    .filter((s) => !grupFiltre || (s.lokasyon_id != null && grupFiltre.ids.has(Number(s.lokasyon_id))))
    .map((s): Record<string, string | number | null> => { const r: Record<string, string | number | null> = { ...s, sicil: String(s.sicil ?? '') }; delete r.lokasyon_id; return r; });
  if (!coklu) for (const s of satirlar) delete s.firma;
  const topTutar = satirlar.reduce((t, s) => t.plus(str(s.tutar)), D(0)).toFixed(2);
  return {
    baslik: `Avans dökümü${baslikGrupEki(grupFiltre?.etiket)} ${bas} – ${son}`,
    kolonlar: [...(coklu ? [k0("firma", "Firma")] : []), k0("sicil", "Sicil"), k0("personel", "Personel"), k0("tarih", "Tarih", "tarih"), k0("tutar", "Tutar", "para"),
      k0("kesinti_donemi", "Kesinti ayı"), k0("aciklama", "Açıklama")],
    satirlar, toplam: { personel: `${satirlar.length} kayıt`, tutar: topTutar }, uyarilar: [],
    kpiler: [{ etiket: "Avans Kaydı", deger: String(satirlar.length) }, { etiket: "Toplam Avans", deger: trPara(topTutar) }],
  };
}

export function ibanGecerli(iban: string | null | undefined): boolean {
  const r = (iban ?? "").replace(/\s/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(r)) return false;
  const d = (r.slice(4) + r.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const c of d) m = (m * 10 + Number(c)) % 97;
  return m === 1;
}

async function bankaListesi(q: Sorgulayici, k: Kimlik, firmaId: number | null, yil: number, ay: number, odeme: BankaOdemeTuru, lokasyonGrupId?: number | null): Promise<RaporTablosu> {
  const hedef = await firmalar(q, k, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = await lokasyonGrupCoz(q, lokasyonGrupId);
  const uyarilar: string[] = [];
  const satirlar: Record<string, string | number | null>[] = [];
  let taslak = 0, ibansiz = 0, gecersiz = 0, arabuluculukHaric = 0, sabitsiz = 0, eksi = 0;
  for (const f of hedef) {
    const donem = await bordroGetir(q, f.id, yil, ay);
    if (donem.satirlar.some((s) => s.sonuc) && donem.durum !== "KİLİTLİ") taslak++;
    const arabDahil = await arabuluculukBordroDahilKisiler(q, f.id, yil, ay);
    const ek = new Map((await tum<{ id: number; iban: string | null; banka_adi: string | null; tc_kimlik_no: string | null; sicil_no: string | null; lokasyon_id: number | string | null }>(q, "SELECT id, iban, banka_adi, tc_kimlik_no, sicil_no, lokasyon_id FROM personel WHERE firma_id = :f", { f: f.id })).map((p) => [Number(p.id), p]));
    const ekleSatir = (personelId: number, personel: string, sube: string, tutar: string, aciklama: string) => {
      const p = ek.get(personelId);
      const iban = (p?.iban ?? "").replace(/\s/g, "").toUpperCase();
      if (!iban) ibansiz++; else if (!ibanGecerli(iban)) gecersiz++;
      satirlar.push({ ...(coklu ? { firma: f.kod } : {}), sicil: p?.sicil_no ?? '', personel, tc: p?.tc_kimlik_no ?? null, sube, banka: p?.banka_adi ?? null, iban: iban || null,
        durum: !iban ? "IBAN yok" : ibanGecerli(iban) ? "" : "IBAN hatalı", tutar, aciklama });
    };
    if (odeme === "TUMU") {
      for (const x of donem.satirlar) {
        if (!x.sonuc) continue;
        const lid = x.lokasyonId ?? (ek.get(x.personelId)?.lokasyon_id == null ? null : Number(ek.get(x.personelId)!.lokasyon_id));
        if (grupFiltre && (lid == null || !grupFiltre.ids.has(lid))) continue;
        if (arabDahil.has(x.personelId)) { arabuluculukHaric++; continue; }
        const net = D(str(x.sonuc.netOdenecek));
        if (net.lte(0)) continue;
        ekleSatir(x.personelId, `${x.ad} ${x.soyad}`, x.subeAdi, para(net), `${yil}/${iki(ay)} MAAŞ`);
      }
    } else {
      const o = await odemeAyi(q, f.id, yil, ay);
      for (const s of o.satirlar) {
        const lidRaw = ek.get(s.personelId)?.lokasyon_id;
        const lid = lidRaw == null ? null : Number(lidRaw);
        if (grupFiltre && (lid == null || !grupFiltre.ids.has(lid))) continue;
        if (arabDahil.has(s.personelId)) { arabuluculukHaric++; continue; }
        if (s.birinciKurus === null) sabitsiz++;
        if (s.cozulmemisEksi) eksi++;
        const kr = odeme === "BIRINCI" ? (s.birinciKurus ?? s.onerilenBirinciKurus) : s.ikinciKurus;
        if (kr <= 0) continue;
        ekleSatir(s.personelId, s.ad, s.subeAdi, (kr / 100).toFixed(2), `${yil}/${iki(ay)} ${odeme === "BIRINCI" ? "1. ÖDEME" : "2. ÖDEME"}`);
      }
    }
  }
  if (taslak) uyarilar.push("Bordro kilitli değil; liste taslak bordrodan üretildi.");
  if (sabitsiz) uyarilar.push(odeme === "BIRINCI" ? `${sabitsiz} personelin 1. ödemesi henüz sabitlenmedi; önerilen tutarlar listelendi.` : `${sabitsiz} personelin 1. ödemesi sabitlenmediği için 2. ödeme tahmini gösterildi.`);
  if (odeme === "IKINCI" && eksi) uyarilar.push(`${eksi} kişide 2. ödeme farkı eksi; Ödeme takibi'nden 196 avans veya tamamlama seçin.`);
  if (arabuluculukHaric) uyarilar.push(`${arabuluculukHaric} kişinin ${yil}/${iki(ay)} bordrosu arabuluculuk anlaşmasına dahil olduğu için ödeme listesine alınmadı.`);
  if (ibansiz) uyarilar.push(`${ibansiz} kişinin IBAN'ı yok.`);
  if (gecersiz) uyarilar.push(`${gecersiz} kişinin IBAN'ı geçersiz (kontrol hanesi tutmuyor).`);
  satirlar.sort((a, b) => String(a.firma ?? "").localeCompare(String(b.firma ?? ""), "tr") || String(a.personel).localeCompare(String(b.personel), "tr"));
  const ekBaslik = odeme === "BIRINCI" ? " (1. Ödeme)" : odeme === "IKINCI" ? " (2. Ödeme)" : "";
  const topTutar = satirlar.reduce((t, s) => t.plus(str(s.tutar)), D(0)).toFixed(2);
  return {
    baslik: `Banka ödeme listesi${baslikGrupEki(grupFiltre?.etiket)} ${yil}/${iki(ay)}${ekBaslik}`,
    kolonlar: [...(coklu ? [k0("firma", "Firma")] : []), k0("sicil", "Sicil"), k0("personel", "Ad soyad"), k0("tc", "TC kimlik no"), k0("sube", "Şube"), k0("banka", "Banka"), k0("iban", "IBAN"),
      k0("tutar", "Tutar", "para"), k0("aciklama", "Açıklama"), k0("durum", "Kontrol")],
    satirlar, toplam: { personel: `${satirlar.length} kişi`, tutar: topTutar }, uyarilar,
    kpiler: [{ etiket: "Ödenecek Kişi", deger: String(satirlar.length) }, { etiket: "Toplam Ödeme", deger: trPara(topTutar) },
      { etiket: "IBAN Sorunu", deger: String(ibansiz + gecersiz), vurgu: ibansiz + gecersiz > 0 ? "uyari" : "iyi" }],
  };
}

async function muhasebeFisi(q: Sorgulayici, k: Kimlik, firmaId: number | null, yil: number, ay: number, lokasyonGrupId?: number | null): Promise<RaporTablosu> {
  const hedef = await firmalar(q, k, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = await lokasyonGrupCoz(q, lokasyonGrupId);
  const uyarilar = ["Hesap kodları tek düzen hesap planı varsayılanıdır; firmanın planına göre düzenleyin (AÇIK).", "Tazminat Bordrosu'ndaki kıdem ve ihbar bu fişte yoktur; onlar için Tazminat Bordrosu'nu kullanın."];
  const satirlar: Record<string, string | number | null>[] = [];
  let taslak = 0, borc = D(0), alacak = D(0);
  for (const f of hedef) {
    const donem = await bordroGetir(q, f.id, yil, ay);
    const filtered = grupFiltre ? donem.satirlar.filter((x) => x.lokasyonId != null && grupFiltre.ids.has(x.lokasyonId)) : donem.satirlar;
    if (filtered.some((x) => x.sonuc) && donem.durum !== "KİLİTLİ") taslak++;
    const subeler = [...new Set(filtered.map((x) => x.subeAdi))].sort((a, b) => a.localeCompare(b, "tr"));
    for (const sube of subeler) {
      const xs = filtered.filter((x) => x.subeAdi === sube && x.sonuc);
      if (!xs.length) continue;
      const t = (fn: (r: Record<string, unknown>) => Decimal) => xs.reduce((z, x) => z.plus(fn(x.sonuc!)), D(0));
      const brut = t((r) => D(str(r.brutToplam)));
      const isverenNet = t((r) => D(str(r.isverenSgk)).plus(str(r.isverenIssizlik)).minus(str(r.isverenIstisna)));
      const net = t((r) => D(str(r.netOdenecek)));
      const vergi = t((r) => D(str(r.odenecekGv)).plus(str(r.damga)));
      const sgk = t((r) => D(str(r.isciSgk)).plus(str(r.isciIssizlik))).plus(isverenNet);
      const avans = xs.reduce((z, x) => z.plus(D(x.puantaj.kesintiler[AVANS_KESINTISI] ?? 0).div(100)), D(0));
      const diger = t((r) => D(str(r.sairKesinti))).minus(avans);
      const ekle = (hesap: string, ad: string, b: Decimal, a: Decimal) => {
        if (b.isZero() && a.isZero()) return;
        satirlar.push({ ...(coklu ? { firma: f.kod } : {}), sube, hesap, ad, borc: b.isZero() ? null : para(b), alacak: a.isZero() ? null : para(a), aciklama: `${yil}/${iki(ay)} ücret tahakkuku` });
        borc = borc.plus(b); alacak = alacak.plus(a);
      };
      ekle("770", "Ücret giderleri (brüt)", brut, D(0));
      ekle("770", "SGK işveren payı (teşvik sonrası)", isverenNet, D(0));
      ekle("335", "Personele borçlar (net ücret)", D(0), net);
      ekle("360", "Ödenecek vergi ve fonlar (GV + damga)", D(0), vergi);
      ekle("361", "Ödenecek sosyal güvenlik kesintileri", D(0), sgk);
      ekle("196", "Personel avansları (mahsup)", D(0), avans);
      ekle("369", "Ödenecek diğer yükümlülükler (BES, icra, diğer)", D(0), diger);
    }
  }
  if (taslak) uyarilar.unshift("Bordro kilitli değil; fiş taslak bordrodan üretildi.");
  if (!borc.eq(alacak)) uyarilar.push(`Fiş dengede değil: borç ${para(borc)}, alacak ${para(alacak)}.`);
  return {
    baslik: `Muhasebe fişi taslağı${baslikGrupEki(grupFiltre?.etiket)} ${yil}/${iki(ay)}`,
    kolonlar: [...(coklu ? [k0("firma", "Firma")] : []), k0("sube", "Şube"), k0("hesap", "Hesap"), k0("ad", "Hesap adı"), k0("borc", "Borç", "para"), k0("alacak", "Alacak", "para"), k0("aciklama", "Açıklama")],
    satirlar, toplam: { ad: "Toplam", borc: para(borc), alacak: para(alacak) }, uyarilar,
    kpiler: [{ etiket: "Borç Toplamı", deger: trPara(para(borc)) }, { etiket: "Alacak Toplamı", deger: trPara(para(alacak)) },
      { etiket: "Denge", deger: borc.eq(alacak) ? "Dengede" : "Farklı", vurgu: borc.eq(alacak) ? "iyi" : "tehlike" }],
  };
}

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw hata422(`Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const donemT = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const tarihT = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const yilT = z.number().int().min(2000).max(2100);
const ayT = z.number().int().min(1).max(12);
export const raporIstegi = z.discriminatedUnion("tur", [
  z.object({
    tur: z.literal("maliyet"), bas: donemT, son: donemT,
    grup: z.enum(["AY", "SUBE", "LOKASYON", "LOKASYON_GRUP", "PERSONEL"]),
    lokasyonTipId: z.number().int().positive().nullable().optional(),
    lokasyonGrupId: z.number().int().positive().nullable().optional(),
  }),
  z.object({ tur: z.literal("personel"), tarih: tarihT.nullable(), lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("ucret"), bas: tarihT.nullable(), son: tarihT.nullable(), lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("izin"), bas: tarihT, son: tarihT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("avans"), bas: tarihT, son: tarihT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("banka"), yil: yilT, ay: ayT, odeme: z.enum(["TUMU", "BIRINCI", "IKINCI"]).optional(), lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("fis"), yil: yilT, ay: ayT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("karsilastirma"), yil1: yilT, ay1: ayT, yil2: yilT, ay2: ayT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({
    tur: z.literal("turnover"), bas: donemT, son: donemT,
    grup: z.enum(["AY", "SUBE", "LOKASYON", "LOKASYON_GRUP", "NEDEN", "DETAY"]),
    lokasyonTipId: z.number().int().positive().nullable().optional(),
    lokasyonGrupId: z.number().int().positive().nullable().optional(),
  }),
  z.object({ tur: z.literal("tazminat"), yil: yilT, ay: ayT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("karsilik"), tarih: tarihT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("demografi"), tarih: tarihT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({
    tur: z.literal("tesvik"), bas: donemT, son: donemT,
    grup: z.enum(["KANUN", "SUBE", "LOKASYON", "LOKASYON_GRUP", "AY"]),
    lokasyonTipId: z.number().int().positive().nullable().optional(),
    lokasyonGrupId: z.number().int().positive().nullable().optional(),
  }),
  z.object({ tur: z.literal("kalem"), bas: donemT, son: donemT, altTur: z.enum(["ODEME", "KESINTI"]), lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("mesaiDevamsizlik"), yil: yilT, basAy: ayT, sonAy: ayT, lokasyonGrupId: z.number().int().positive().nullable().optional() }),
  z.object({ tur: z.literal("karne"), personelId: z.number().int().positive(), yil: yilT }),
]);

const SABLON_ANAHTARI = "rapor.sablonlar";
const sablonT = z.object({ id: z.string().max(100).optional(), ad: z.string().max(100), tur: z.string().max(40), kolonlar: z.array(z.string().max(60)).max(60) }) as unknown as z.ZodType<RaporSablonu>;
async function sablonlariOku(q: Sorgulayici): Promise<RaporSablonu[]> {
  const r = await tek<{ deger: string }>(q, "SELECT deger FROM ayar WHERE anahtar = :a", { a: SABLON_ANAHTARI });
  if (!r) return [];
  try { const arr = JSON.parse(r.deger) as RaporSablonu[]; return Array.isArray(arr) ? arr : []; } catch { return []; }
}
async function sablonlariYaz(q: Sorgulayici, k: Kimlik, ip: string | null, eski: RaporSablonu[], yeni: RaporSablonu[]): Promise<void> {
  await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [SABLON_ANAHTARI, JSON.stringify(yeni)]);
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "ayar", kayitId: 0, islem: "GÜNCELLE", eski: { anahtar: SABLON_ANAHTARI, adet: eski.length }, yeni: { anahtar: SABLON_ANAHTARI, adet: yeni.length }, ip });
}

const KORUMALI_SUTUNLAR: Record<string, string> = { tc: "alan.tc", tcKimlikNo: "alan.tc", iban: "alan.iban", banka: "alan.iban", bankaAdi: "alan.iban", banka_adi: "alan.iban" };
function korumaliSutunlariBosalt(k: Kimlik, t: RaporTablosu): RaporTablosu {
  const kapali = t.kolonlar.map((x) => x.alan).filter((alan) => KORUMALI_SUTUNLAR[alan] && !izinVar(k, KORUMALI_SUTUNLAR[alan]!));
  if (!kapali.length) return t;
  const bosalt = (o: Record<string, string | number | null>) => { const y = { ...o }; for (const alan of kapali) if (alan in y) y[alan] = null; return y; };
  return { ...t, satirlar: t.satirlar.map(bosalt), toplam: t.toplam ? bosalt(t.toplam) : t.toplam };
}

export const raporKanallari = {
  /** Rapor tablosu; kullanıcının göremediği korumalı alan sütunları (TC, IBAN, banka) boşaltılır — rapor ve Excel/PDF çıktısı aynı tablodan gelir. */
  async getir(db: Havuz, k: Kimlik, a: unknown[]): Promise<RaporTablosu> {
    return korumaliSutunlariBosalt(k, await this.getirHam(db, k, a));
  },
  async getirHam(db: Havuz, k: Kimlik, a: unknown[]): Promise<RaporTablosu> {
    const [firmaId, istek] = dogrula(z.tuple([z.number().int().positive().nullable(), raporIstegi]), a);
    // Ücret taşıyan raporlar alan.ucret ister (kanal izni); banka listesi ayrıca IBAN izni ister.
    if (istek.tur === "banka" && !izinVar(k, "alan.iban")) throw new HttpHatasi(403, "izin-yok", "Banka listesi için IBAN alanı izni gerekir", { izin: "alan.iban" });
    if (istek.tur === "tazminat" && !izinVar(k, "cikis.oku")) throw new HttpHatasi(403, "izin-yok", "Tazminat Bordrosu için çıkış hesabını görme izni gerekir", { izin: "cikis.oku" });
    switch (istek.tur) {
      case "maliyet": return maliyetRaporu(db, k, firmaId, istek.bas, istek.son, istek.grup, { lokasyonTipId: istek.lokasyonTipId, lokasyonGrupId: istek.lokasyonGrupId });
      case "personel": return personelListesi(db, k, firmaId, istek.tarih, istek.lokasyonGrupId);
      case "ucret": return ucretGecmisi(db, k, firmaId, istek.bas, istek.son, istek.lokasyonGrupId);
      case "izin": return izinDokumu(db, k, firmaId, istek.bas, istek.son, istek.lokasyonGrupId);
      case "avans": return avansDokumu(db, k, firmaId, istek.bas, istek.son, istek.lokasyonGrupId);
      case "banka": return bankaListesi(db, k, firmaId, istek.yil, istek.ay, istek.odeme ?? "TUMU", istek.lokasyonGrupId);
      case "fis": return muhasebeFisi(db, k, firmaId, istek.yil, istek.ay, istek.lokasyonGrupId);
      case "karsilastirma": return bordroKarsilastirma(db, k, firmaId, istek.yil1, istek.ay1, istek.yil2, istek.ay2, istek.lokasyonGrupId);
      case "turnover": return turnoverRaporu(db, k, firmaId, istek.bas, istek.son, istek.grup, { lokasyonTipId: istek.lokasyonTipId, lokasyonGrupId: istek.lokasyonGrupId });
      case "tazminat": return tazminatBordrosu(db, k, firmaId, istek.yil, istek.ay, istek.lokasyonGrupId);
      case "karsilik": return kidemIzinKarsiligi(db, k, firmaId, istek.tarih, istek.lokasyonGrupId);
      case "demografi": return demografiRaporu(db, k, firmaId, istek.tarih, istek.lokasyonGrupId);
      case "tesvik": return tesvikRaporu(db, k, firmaId, istek.bas, istek.son, istek.grup, { lokasyonTipId: istek.lokasyonTipId, lokasyonGrupId: istek.lokasyonGrupId });
      case "kalem": return kalemAnalizi(db, k, firmaId, istek.bas, istek.son, istek.altTur, istek.lokasyonGrupId);
      case "mesaiDevamsizlik": return mesaiDevamsizlikRaporu(db, k, firmaId, istek.yil, istek.basAy, istek.sonAy, istek.lokasyonGrupId);
      case "karne": return personelBordroKarnesi(db, k, istek.personelId, istek.yil);
    }
  },
  sablonlar: (db: Havuz): Promise<RaporSablonu[]> => sablonlariOku(db),
  async sablonKaydet(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<RaporSablonu[]> {
    const [s] = dogrula(z.tuple([sablonT]), a);
    const ad = s.ad.trim();
    if (!ad) throw hata422("Şablon adı boş olamaz");
    if (!s.kolonlar.length) throw hata422("En az bir sütun seçin");
    return islem(db, async (q) => {
      const eski = await sablonlariOku(q);
      const id = s.id || `${s.tur}-${Date.now()}`;
      const yeni = [...eski.filter((x) => x.id !== id), { id, ad, tur: s.tur, kolonlar: [...new Set(s.kolonlar)] } as RaporSablonu].sort((x, y) => x.ad.localeCompare(y.ad, "tr"));
      await sablonlariYaz(q, k, ip, eski, yeni);
      return yeni;
    });
  },
  async sablonSil(db: Havuz, k: Kimlik, a: unknown[], ip: string | null): Promise<RaporSablonu[]> {
    const [id] = dogrula(z.tuple([z.string().max(100)]), a);
    return islem(db, async (q) => {
      const eski = await sablonlariOku(q);
      const yeni = eski.filter((x) => x.id !== id);
      await sablonlariYaz(q, k, ip, eski, yeni);
      return yeni;
    });
  },
};

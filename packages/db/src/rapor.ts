/**
 * Faz 9 / 9b — Raporlar. Hepsi ortak `RaporTablosu` döndürür (ekran: AG Grid, çıktı: Excel / PDF); yazmaz.
 * - `firmaId = null` tüm aktif firmaları birleştirir (`Firma` kolonu eklenir).
 * - Maliyet: ay aralığında kayıtlı bordrolar (bordro dönemi olan aylar), ay / şube / lokasyon / personel bazında.
 *   Toplam maliyet = brüt + işveren SGK + işveren işsizlik − işveren SGK istisnası (teşvik).
 * - Personel listesi (tarih itibarıyla çalışanlar), ücret değişim geçmişi (denetim izinden), izin ve avans dökümleri.
 * - Banka ödeme listesi (net ödenecek + IBAN) ve muhasebe fişi taslağı (tek düzen hesap planı varsayılanları — AÇIK).
 */
import { D, type Decimal } from "@bordro/motor";
import { bordroGetir } from "./bordro.js";
import { arabuluculukBordroDahilKisiler } from "./hukuk.js";
import { AVANS_KESINTISI } from "./izin.js";
import { denetle } from "./kayitlar.js";
import { odemeAyi } from "./odeme.js";
import type { BankaOdemeTuru, BordroSatiri, RaporGrafik, RaporKolonu, RaporKpi, RaporSablonu, RaporTablosu } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export type MaliyetGrubu = "AY" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "PERSONEL";
export interface MaliyetSecenegi { lokasyonTipId?: number | null; lokasyonGrupId?: number | null }

const iki = (n: number) => String(n).padStart(2, "0");
const str = (v: unknown) => (v == null ? "0" : String(v));
const para = (d: Decimal) => d.toFixed(2);
const kurus = (k: number | null | undefined) => D(k ?? 0).div(100).toFixed(2);
const trPara = (v: string | number) =>
  `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))} TL`;

interface FirmaBilgi { id: number; kod: string; unvan: string }

function firmalar(vt: Veritabani, firmaId: number | null): FirmaBilgi[] {
  if (firmaId !== null) {
    const f = vt.tek<FirmaBilgi>("SELECT id, kod, unvan FROM firma WHERE id = :f", { f: firmaId });
    if (!f) throw new Error("Firma bulunamadı");
    return [f];
  }
  return vt.tum<FirmaBilgi>("SELECT id, kod, unvan FROM firma WHERE aktif = 1 ORDER BY kod, id");
}

function aylar(bas: string, son: string): Array<[number, number]> {
  const [by, ba] = bas.split("-").map(Number) as [number, number];
  const [sy, sa] = son.split("-").map(Number) as [number, number];
  if (!by || !ba || !sy || !sa) throw new Error("Dönem YYYY-AA biçiminde olmalı");
  const b = by * 12 + ba - 1;
  const s = sy * 12 + sa - 1;
  if (s < b) throw new Error("Bitiş ayı başlangıçtan önce olamaz");
  if (s - b >= 36) throw new Error("En çok 36 aylık aralık seçilebilir");
  return Array.from({ length: s - b + 1 }, (_, i) => [Math.floor((b + i) / 12), ((b + i) % 12) + 1]);
}

/** Firmanın bordro dönemi kaydı olan ayları (artan). */
function kayitliAylar(vt: Veritabani, firmaId: number, bas: string, son: string): Array<[number, number]> {
  const var_ = new Set(vt.tum<{ d: string }>(
    `SELECT DISTINCT printf('%04d-%02d', d.yil, d.ay) d FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = :f`,
    { f: firmaId }).map((r) => r.d));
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
const maliyet = (r: Record<string, unknown>) =>
  D(str(r.brutToplam)).plus(str(r.isverenSgk)).plus(str(r.isverenIssizlik)).minus(str(r.isverenIstisna));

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
export function lokasyonGrupCoz(vt: Veritabani, lokasyonGrupId?: number | null): LokasyonGrupFiltre | null {
  if (!lokasyonGrupId) return null;
  const tumGruplar = vt.tum<{ id: number; ust_id: number | null; kod: string; ad: string }>("SELECT id, ust_id, kod, ad FROM lokasyon_grup");
  const filtreGrup = tumGruplar.find((g) => g.id === lokasyonGrupId);
  if (!filtreGrup) throw new Error("Lokasyon grubu bulunamadı");
  const grupIds = altGrupKumesi(tumGruplar, filtreGrup.id);
  const ids = new Set(
    vt.tum<{ grup_id: number; lokasyon_id: number }>("SELECT grup_id, lokasyon_id FROM lokasyon_grup_uye")
      .filter((u) => grupIds.has(u.grup_id))
      .map((u) => u.lokasyon_id),
  );
  return { ids, etiket: `${filtreGrup.kod} ${filtreGrup.ad}` };
}

/** Gruplamalı lokasyon tipi ve `lokasyon_id → grup[]` eşlemesini döner (`LOKASYON_GRUP` raporları için). */
export function lokasyonTipGrubuCoz(vt: Veritabani, lokasyonTipId?: number | null): LokasyonTipGrupBilgisi {
  if (!lokasyonTipId) throw new Error("Lokasyon grubu bazında rapor için lokasyon tipi seçilmeli");
  const tip = vt.tek<{ id: number; kod: string; ad: string; gruplamali: number; coklu_uyelik: number }>(
    "SELECT id, kod, ad, gruplamali, coklu_uyelik FROM lokasyon_tipi WHERE id = :id", { id: lokasyonTipId },
  );
  if (!tip || tip.gruplamali !== 1) throw new Error("Gruplamalı lokasyon tipi bulunamadı");
  const tipGruplar = vt.tum<{ id: number; kod: string; ad: string }>(
    "SELECT id, kod, ad FROM lokasyon_grup WHERE tip_id = :t AND aktif = 1 ORDER BY kod, id", { t: tip.id },
  );
  const grupMap = new Map(tipGruplar.map((g) => [g.id, { id: g.id, etiket: `${g.kod} ${g.ad}`, sira: `${g.kod} ${g.ad}` }]));
  const harita = new Map<number, Array<{ id: number; etiket: string; sira: string }>>();
  for (const u of vt.tum<{ grup_id: number; lokasyon_id: number }>("SELECT grup_id, lokasyon_id FROM lokasyon_grup_uye")) {
    const h = grupMap.get(u.grup_id);
    if (!h) continue;
    const liste = harita.get(u.lokasyon_id) ?? [];
    liste.push(h);
    harita.set(u.lokasyon_id, liste);
  }
  return { tip, harita };
}

function lokasyonGrupEtiketleri(vt: Veritabani): { varMi: boolean; harita: Map<number, string> } {
  const rows = vt.tum<{ lokasyon_id: number; kod: string; ad: string }>(
    `SELECT u.lokasyon_id, g.kod, g.ad FROM lokasyon_grup_uye u JOIN lokasyon_grup g ON g.id = u.grup_id WHERE g.aktif = 1`,
  );
  if (!rows.length) return { varMi: false, harita: new Map() };
  const setMap = new Map<number, Set<string>>();
  for (const r of rows) {
    let set = setMap.get(r.lokasyon_id);
    if (!set) { set = new Set<string>(); setMap.set(r.lokasyon_id, set); }
    set.add(`${r.kod} ${r.ad}`);
  }
  const harita = new Map<number, string>();
  for (const [lid, set] of setMap) harita.set(lid, [...set].sort((a, b) => a.localeCompare(b, "tr")).join(", "));
  return { varMi: true, harita };
}

/** Maliyet raporu: kayıtlı bordro aylarından; grup = AY / SUBE / LOKASYON / LOKASYON_GRUP / PERSONEL. */
export function maliyetRaporu(vt: Veritabani, firmaId: number | null, bas: string, son: string, grup: MaliyetGrubu, secenek?: MaliyetSecenegi): RaporTablosu {
  const hedefFirmalar = firmalar(vt, firmaId);
  const cokluFirma = firmaId === null;
  const firmaKolonlu = cokluFirma && grup !== "AY" && grup !== "LOKASYON_GRUP";
  const uyarilar: string[] = [];

  const grupFiltre = lokasyonGrupCoz(vt, secenek?.lokasyonGrupId);
  const filtreLokasyonIds = grupFiltre?.ids ?? null;
  const filtreEtiketi = baslikGrupEki(grupFiltre?.etiket);

  const tipCozum = grup === "LOKASYON_GRUP" ? lokasyonTipGrubuCoz(vt, secenek?.lokasyonTipId) : null;
  const tipBilgi = tipCozum?.tip ?? null;
  const lokGrupHarita = tipCozum?.harita ?? new Map<number, Array<{ id: number; etiket: string; sira: string }>>();

  type Birikim = { firma: string; etiket: string; sira: string; kisiler: Set<string>; aylar: Set<string>; gun: number; t: Map<string, Decimal>; maliyet: Decimal };
  const gruplar = new Map<string, Birikim>();
  const genelKisiler = new Set<string>();
  let genelGun = 0;
  const genelKalem = new Map<string, Decimal>();
  let genelMaliyet = D(0);
  let cokluUyelikGoruldu = false;
  let taslak = 0;
  let toplamKayitliAy = 0;

  const biriktir = (anahtar: string, firmaKod: string, etiket: string, sira: string, x: BordroSatiri, fId: number, y: number, a: number) => {
    let g = gruplar.get(anahtar);
    if (!g) {
      g = { firma: firmaKod, etiket, sira: firmaKolonlu ? `${firmaKod}|${sira}` : sira, kisiler: new Set(), aylar: new Set(), gun: 0, t: new Map(), maliyet: D(0) };
      gruplar.set(anahtar, g);
    }
    g.kisiler.add(`${fId}:${x.personelId}`);
    g.aylar.add(`${y}-${a}`);
    g.gun += x.puantaj.primGunu;
    for (const [k, , fn] of MALIYET_KALEMLERI) g.t.set(k, (g.t.get(k) ?? D(0)).plus(fn(x.sonuc!)));
    g.maliyet = g.maliyet.plus(maliyet(x.sonuc!));
  };

  for (const f of hedefFirmalar) {
    const ay = kayitliAylar(vt, f.id, bas, son);
    toplamKayitliAy += ay.length;
    for (const [y, a] of ay) {
      const donem = bordroGetir(vt, f.id, y, a);
      if (donem.durum !== "KİLİTLİ") taslak++;
      for (const x of donem.satirlar) {
        if (!x.sonuc) continue;
        if (filtreLokasyonIds && (x.lokasyonId == null || !filtreLokasyonIds.has(x.lokasyonId))) continue;
        genelKisiler.add(`${f.id}:${x.personelId}`);
        genelGun += x.puantaj.primGunu;
        for (const [k, , fn] of MALIYET_KALEMLERI) genelKalem.set(k, (genelKalem.get(k) ?? D(0)).plus(fn(x.sonuc)));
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
    ...(firmaKolonlu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
    { alan: "grup", baslik: baslikEtiketi, tur: "metin" },
    { alan: "kisi", baslik: grup === "PERSONEL" ? "Ay sayısı" : "Kişi", tur: "sayi" },
    { alan: "gun", baslik: "Prim günü", tur: "sayi" },
    ...MALIYET_KALEMLERI.map(([alan, baslik]) => ({ alan, baslik, tur: "para" as const })),
    { alan: "maliyet", baslik: "Toplam maliyet", tur: "para" },
  ];
  const sirali = [...gruplar.values()].sort((x, z) => x.sira.localeCompare(z.sira, "tr"));
  const satirlar = sirali.map((g) => ({
    ...(firmaKolonlu ? { firma: g.firma } : {}),
    grup: g.etiket, kisi: grup === "PERSONEL" ? g.aylar.size : g.kisiler.size, gun: g.gun,
    ...Object.fromEntries(MALIYET_KALEMLERI.map(([k]) => [k, para(g.t.get(k) ?? D(0))])), maliyet: para(g.maliyet),
  }));
  const toplamKalem = (k: string) => genelKalem.get(k) ?? D(0);
  const toplam: Record<string, string | number | null> = {
    ...(firmaKolonlu ? { firma: "Toplam" } : {}),
    grup: firmaKolonlu ? "" : "Toplam",
    kisi: grup === "PERSONEL" ? satirlar.reduce((t, s) => t + Number(s.kisi), 0) : genelKisiler.size,
    gun: genelGun,
    ...Object.fromEntries(MALIYET_KALEMLERI.map(([k]) => [k, para(toplamKalem(k))])),
    maliyet: para(genelMaliyet),
  };

  const kpiler: RaporKpi[] = [
    { etiket: "Toplam Maliyet", deger: trPara(para(genelMaliyet)), alt: `${genelKisiler.size} tekil kişi` },
    { etiket: "Brüt Toplam", deger: trPara(para(toplamKalem("brut"))), alt: `${toplam.gun} prim günü` },
    { etiket: "Net Ödenen", deger: trPara(para(toplamKalem("net"))) },
    { etiket: "SGK Teşvik Kazancı", deger: trPara(para(toplamKalem("istisna"))), vurgu: "iyi" },
  ];
  const grafikNoktalar = (grup === "AY" ? sirali : [...sirali].sort((a, b) => b.maliyet.cmp(a.maliyet)).slice(0, 12))
    .map((g) => ({ etiket: firmaKolonlu ? `${g.firma} ${g.etiket}` : g.etiket, deger: Number(para(g.maliyet)) }));
  const grafikler: RaporGrafik[] = grafikNoktalar.length
    ? [{ baslik: `${baslikEtiketi} bazında maliyet`, tur: grup === "AY" ? "bar" : "yatay", birim: "para", noktalar: grafikNoktalar }]
    : [];

  return {
    baslik: `Maliyet raporu (${baslikEtiketi.toLocaleLowerCase("tr-TR")} bazında${filtreEtiketi}) ${bas} – ${son}`,
    kolonlar, satirlar, toplam, uyarilar, kpiler, grafikler,
  };
}

function grupAnahtari(x: BordroSatiri, grup: Exclude<MaliyetGrubu, "LOKASYON_GRUP">, y: number, a: number, firmaId?: number): [string, string, string] {
  const f = firmaId !== undefined ? `f${firmaId}:` : "";
  switch (grup) {
    case "AY": return [`${y}-${iki(a)}`, `${y}-${iki(a)}`, `${y}-${iki(a)}`];
    case "SUBE": return [`${f}s${x.subeId}`, x.subeAdi, x.subeAdi];
    case "LOKASYON": return x.lokasyonId
      ? [`${f}l${x.lokasyonId}`, x.lokasyonAdi || `Lokasyon ${x.lokasyonId}`, x.lokasyonAdi]
      : [`${f}l0`, "(Lokasyon girilmemiş)", "\uFFFF"];
    case "PERSONEL": return [`${f}p${x.personelId}`, `${x.ad} ${x.soyad} (${x.personelId})`, `${x.ad} ${x.soyad}`];
  }
}

/** Tarih itibarıyla çalışanlar (tarih boşsa tümü). */
export function personelListesi(vt: Veritabani, firmaId: number | null, tarih: string | null, lokasyonGrupId?: number | null): RaporTablosu {
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const grupEtiket = lokasyonGrupEtiketleri(vt);
  const ham = vt.tum<Record<string, string | number | null>>(
    `SELECT f.kod AS firma, COALESCE(p.sicil_no, '') AS sicil, p.soyad, p.ad, p.tc_kimlik_no AS tc, s.ad AS sube,
            p.lokasyon_id, COALESCE(l.ad, '') AS lokasyon, p.departman, p.gorev,
            p.ise_giris, p.isten_cikis, p.grup, p.ucret_tipi, p.ucret_sekli, p.tahakkuk_sekli,
            printf('%.2f', p.ucret_kurus / 100.0) AS ucret, p.meslek_kodu
     FROM personel p
     JOIN firma f ON f.id = p.firma_id
     JOIN sube s ON s.id = p.sube_id
     LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)
       AND (:t IS NULL OR (p.ise_giris <= :t AND (p.isten_cikis IS NULL OR p.isten_cikis >= :t)))
     ORDER BY f.kod, p.ad, p.soyad`, { f: firmaId, t: tarih || null });
  const satirlar = ham
    .filter((s) => !grupFiltre || (s.lokasyon_id != null && grupFiltre.ids.has(Number(s.lokasyon_id))))
    .map((s): Record<string, string | number | null> => {
      const lid = s.lokasyon_id == null ? null : Number(s.lokasyon_id);
      const r: Record<string, string | number | null> = { ...s };
      delete r.lokasyon_id;
      if (grupEtiket.varMi) r.lokasyon_grubu = lid != null ? (grupEtiket.harita.get(lid) ?? "") : "";
      if (!coklu) delete r.firma;
      return r;
    });
  const k = (alan: string, baslik: string, tur: RaporKolonu["tur"] = "metin"): RaporKolonu => ({ alan, baslik, tur });
  return {
    baslik: `${tarih ? `Personel listesi (${tarih} itibarıyla çalışanlar)` : "Personel listesi (tümü)"}${baslikGrupEki(grupFiltre?.etiket)}`,
    kolonlar: [
      ...(coklu ? [k("firma", "Firma")] : []),
      k("sicil", "Sicil"), k("ad", "Ad"), k("soyad", "Soyad"), k("tc", "TC kimlik no"), k("sube", "Şube"),
      k("lokasyon", "Lokasyon"), ...(grupEtiket.varMi ? [k("lokasyon_grubu", "Lokasyon grubu")] : []),
      k("departman", "Departman"), k("gorev", "Görev"), k("ise_giris", "İşe giriş", "tarih"),
      k("isten_cikis", "İşten çıkış", "tarih"), k("grup", "Grup"), k("ucret_tipi", "Ücret tipi"), k("ucret_sekli", "Ücret şekli"),
      k("tahakkuk_sekli", "Net/Brüt"), k("ucret", "Ücret", "para"), k("meslek_kodu", "Meslek kodu"),
    ],
    satirlar, toplam: { ad: `${satirlar.length} kişi` }, uyarilar: [],
    kpiler: [
      { etiket: "Toplam Personel", deger: String(satirlar.length) },
      { etiket: "Aktif Çalışan", deger: String(satirlar.filter((s) => !s.isten_cikis).length) },
    ],
  };
}

/** Ücret değişim geçmişi: denetim izindeki personel ücret değişiklikleri (ilk kayıt dahil). */
export function ucretGecmisi(vt: Veritabani, firmaId: number | null, bas: string | null, son: string | null, lokasyonGrupId?: number | null): RaporTablosu {
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const kayitlar = vt.tum<{ firma: string; zaman: string; kullanici: string; kayit_id: number; islem: string; eski: string | null; yeni: string | null; soyad: string; ad: string; sicil_no: string | null; lokasyon_id: number | null }>(
    `SELECT f.kod AS firma, d.zaman, d.kullanici, d.kayit_id, d.islem, d.eski, d.yeni, p.soyad, p.ad, p.sicil_no, p.lokasyon_id
     FROM denetim_izi d JOIN personel p ON p.id = d.kayit_id JOIN firma f ON f.id = p.firma_id
     WHERE d.tablo = 'personel' AND (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)
       AND d.islem IN ('EKLE', 'GÜNCELLE') AND d.yeni LIKE '%"ucret_kurus"%'
       AND (:b IS NULL OR substr(d.zaman, 1, 10) >= :b) AND (:s IS NULL OR substr(d.zaman, 1, 10) <= :s)
     ORDER BY f.kod, p.ad, p.soyad, d.id`, { f: firmaId, b: bas || null, s: son || null });
  const satirlar: Record<string, string | number | null>[] = [];
  for (const k of kayitlar) {
    if (grupFiltre && (k.lokasyon_id == null || !grupFiltre.ids.has(k.lokasyon_id))) continue;
    const yeni = JSON.parse(k.yeni ?? "{}") as Record<string, unknown>;
    const eski = k.eski ? (JSON.parse(k.eski) as Record<string, unknown>) : {};
    const y = Number(yeni.ucret_kurus ?? 0);
    const e = k.islem === "EKLE" ? null : Number(eski.ucret_kurus ?? 0);
    if (e != null && e === y) continue;
    satirlar.push({
      ...(coklu ? { firma: k.firma } : {}),
      sicil: k.sicil_no ?? "", personel: `${k.ad} ${k.soyad}`, tarih: k.zaman.slice(0, 10), islem: k.islem === "EKLE" ? "İlk kayıt" : "Değişiklik",
      eski: e == null ? null : kurus(e), yeni: kurus(y),
      oran: e ? D(y).minus(e).div(e).times(100).toFixed(2) : null, kullanici: k.kullanici,
    });
  }
  return {
    baslik: `Ücret değişim geçmişi${baslikGrupEki(grupFiltre?.etiket)}`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" }, { alan: "personel", baslik: "Personel", tur: "metin" },
      { alan: "tarih", baslik: "Tarih", tur: "tarih" }, { alan: "islem", baslik: "İşlem", tur: "metin" },
      { alan: "eski", baslik: "Eski ücret", tur: "para" }, { alan: "yeni", baslik: "Yeni ücret", tur: "para" },
      { alan: "oran", baslik: "Değişim %", tur: "sayi" }, { alan: "kullanici", baslik: "Kullanıcı", tur: "metin" },
    ],
    satirlar, toplam: null,
    uyarilar: ["Kayıt tarihi değişikliğin programa girildiği gündür (yürürlük tarihi değil). Zirve aktarımıyla gelen ücretler ilk kayıt görünür."],
  };
}

/** İzin dökümü: dönemle kesişen izinler. */
export function izinDokumu(vt: Veritabani, firmaId: number | null, bas: string, son: string, lokasyonGrupId?: number | null): RaporTablosu {
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const satirlar = vt.tum<Record<string, string | number | null>>(
    `SELECT f.kod AS firma, p.lokasyon_id, COALESCE(p.sicil_no, '') AS sicil, p.ad || ' ' || p.soyad AS personel, i.tur, i.baslangic, i.bitis, i.gun, i.aciklama
     FROM izin i JOIN personel p ON p.id = i.personel_id JOIN firma f ON f.id = p.firma_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)
       AND i.baslangic <= :s AND i.bitis >= :b
     ORDER BY f.kod, p.ad, p.soyad, i.baslangic`, { f: firmaId, b: bas, s: son })
    .filter((s) => !grupFiltre || (s.lokasyon_id != null && grupFiltre.ids.has(Number(s.lokasyon_id))))
    .map((s) => { const r = { ...s }; delete r.lokasyon_id; if (!coklu) delete r.firma; return r; });
  const toplamGun = satirlar.reduce((t, s) => t + Number(s.gun ?? 0), 0);
  return {
    baslik: `İzin dökümü${baslikGrupEki(grupFiltre?.etiket)} ${bas} – ${son}`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" }, { alan: "personel", baslik: "Personel", tur: "metin" },
      { alan: "tur", baslik: "Tür", tur: "metin" }, { alan: "baslangic", baslik: "Başlangıç", tur: "tarih" },
      { alan: "bitis", baslik: "Bitiş", tur: "tarih" }, { alan: "gun", baslik: "Gün", tur: "sayi" },
      { alan: "aciklama", baslik: "Açıklama", tur: "metin" },
    ],
    satirlar, toplam: { personel: `${satirlar.length} kayıt`, gun: toplamGun }, uyarilar: [],
    kpiler: [
      { etiket: "İzin Kaydı", deger: String(satirlar.length) },
      { etiket: "Toplam İzin Günü", deger: `${toplamGun} gün` },
    ],
  };
}

/** Avans dökümü: verildiği tarih aralığında. */
export function avansDokumu(vt: Veritabani, firmaId: number | null, bas: string, son: string, lokasyonGrupId?: number | null): RaporTablosu {
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const satirlar = vt.tum<Record<string, string | number | null>>(
    `SELECT f.kod AS firma, p.lokasyon_id, COALESCE(p.sicil_no, '') AS sicil, p.ad || ' ' || p.soyad AS personel, a.tarih,
            printf('%.2f', a.tutar_kurus / 100.0) AS tutar, a.kesinti_donemi, a.aciklama
     FROM avans a JOIN personel p ON p.id = a.personel_id JOIN firma f ON f.id = p.firma_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)
       AND a.tarih BETWEEN :b AND :s
     ORDER BY a.tarih, f.kod, p.ad, p.soyad`, { f: firmaId, b: bas, s: son })
    .filter((s) => !grupFiltre || (s.lokasyon_id != null && grupFiltre.ids.has(Number(s.lokasyon_id))))
    .map((s) => { const r = { ...s }; delete r.lokasyon_id; if (!coklu) delete r.firma; return r; });
  const topTutar = satirlar.reduce((t, s) => t.plus(str(s.tutar)), D(0)).toFixed(2);
  return {
    baslik: `Avans dökümü${baslikGrupEki(grupFiltre?.etiket)} ${bas} – ${son}`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" }, { alan: "personel", baslik: "Personel", tur: "metin" },
      { alan: "tarih", baslik: "Tarih", tur: "tarih" }, { alan: "tutar", baslik: "Tutar", tur: "para" },
      { alan: "kesinti_donemi", baslik: "Kesinti ayı", tur: "metin" }, { alan: "aciklama", baslik: "Açıklama", tur: "metin" },
    ],
    satirlar, toplam: { personel: `${satirlar.length} kayıt`, tutar: topTutar }, uyarilar: [],
    kpiler: [
      { etiket: "Avans Kaydı", deger: String(satirlar.length) },
      { etiket: "Toplam Avans", deger: trPara(topTutar) },
    ],
  };
}

/** IBAN kontrolü (ISO 13616 mod 97); boşluklar yok sayılır. */
export function ibanGecerli(iban: string | null | undefined): boolean {
  const r = (iban ?? "").replace(/\s/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(r)) return false;
  const d = (r.slice(4) + r.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const c of d) m = (m * 10 + Number(c)) % 97;
  return m === 1;
}

/** Banka ödeme listesi: ayın net ödenecekleri (tümü, 1. ödeme veya 2. ödeme) ve IBAN. Arabuluculuğa dahil edilenler ödemeye çıkmaz. */
export function bankaListesi(vt: Veritabani, firmaId: number | null, yil: number, ay: number, odeme: BankaOdemeTuru = "TUMU", lokasyonGrupId?: number | null): RaporTablosu {
  const hedefFirmalar = firmalar(vt, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const uyarilar: string[] = [];
  const satirlar: Record<string, string | number | null>[] = [];
  let taslak = 0;
  let ibansiz = 0;
  let gecersiz = 0;
  let arabuluculukHaric = 0;
  let sabitsiz = 0;
  let eksi = 0;

  for (const f of hedefFirmalar) {
    const donem = bordroGetir(vt, f.id, yil, ay);
    if (donem.satirlar.some((s) => s.sonuc) && donem.durum !== "KİLİTLİ") taslak++;
    const arabuluculukDahil = arabuluculukBordroDahilKisiler(vt, f.id, yil, ay);
    const ek = new Map(vt.tum<{ id: number; iban: string | null; banka_adi: string | null; tc_kimlik_no: string | null; sicil_no: string | null; lokasyon_id: number | null }>(
      "SELECT id, iban, banka_adi, tc_kimlik_no, sicil_no, lokasyon_id FROM personel WHERE firma_id = :f", { f: f.id }).map((p) => [p.id, p]));

    const ekleSatir = (personelId: number, personel: string, sube: string, tutar: string, aciklama: string) => {
      const p = ek.get(personelId);
      const iban = (p?.iban ?? "").replace(/\s/g, "").toUpperCase();
      if (!iban) ibansiz++;
      else if (!ibanGecerli(iban)) gecersiz++;
      satirlar.push({
        ...(coklu ? { firma: f.kod } : {}),
        sicil: p?.sicil_no ?? "", personel, tc: p?.tc_kimlik_no ?? null, sube,
        banka: p?.banka_adi ?? null, iban: iban || null, durum: !iban ? "IBAN yok" : ibanGecerli(iban) ? "" : "IBAN hatalı",
        tutar, aciklama,
      });
    };

    if (odeme === "TUMU") {
      for (const x of donem.satirlar) {
        if (!x.sonuc) continue;
        const lid = x.lokasyonId ?? ek.get(x.personelId)?.lokasyon_id ?? null;
        if (grupFiltre && (lid == null || !grupFiltre.ids.has(lid))) continue;
        if (arabuluculukDahil.has(x.personelId)) { arabuluculukHaric++; continue; }
        const net = D(str(x.sonuc.netOdenecek));
        if (net.lte(0)) continue;
        ekleSatir(x.personelId, `${x.ad} ${x.soyad}`, x.subeAdi, para(net), `${yil}/${iki(ay)} MAAŞ`);
      }
    } else {
      const o = odemeAyi(vt, f.id, yil, ay);
      for (const s of o.satirlar) {
        const lid = ek.get(s.personelId)?.lokasyon_id ?? null;
        if (grupFiltre && (lid == null || !grupFiltre.ids.has(lid))) continue;
        if (arabuluculukDahil.has(s.personelId)) { arabuluculukHaric++; continue; }
        if (s.birinciKurus === null) sabitsiz++;
        if (s.cozulmemisEksi) eksi++;
        const kr = odeme === "BIRINCI" ? (s.birinciKurus ?? s.onerilenBirinciKurus) : s.ikinciKurus;
        if (kr <= 0) continue;
        ekleSatir(s.personelId, s.ad, s.subeAdi, (kr / 100).toFixed(2), `${yil}/${iki(ay)} ${odeme === "BIRINCI" ? "1. ÖDEME" : "2. ÖDEME"}`);
      }
    }
  }

  if (taslak) uyarilar.push("Bordro kilitli değil; liste taslak bordrodan üretildi.");
  if (sabitsiz) {
    uyarilar.push(odeme === "BIRINCI"
      ? `${sabitsiz} personelin 1. ödemesi henüz sabitlenmedi; önerilen tutarlar listelendi.`
      : `${sabitsiz} personelin 1. ödemesi sabitlenmediği için 2. ödeme tahmini gösterildi.`);
  }
  if (odeme === "IKINCI" && eksi) uyarilar.push(`${eksi} kişide 2. ödeme farkı eksi; Ödeme takibi'nden 196 avans veya tamamlama seçin.`);
  if (arabuluculukHaric) {
    uyarilar.push(`${arabuluculukHaric} kişinin ${yil}/${iki(ay)} bordrosu arabuluculuk anlaşmasına dahil olduğu için ödeme listesine alınmadı.`);
  }
  if (ibansiz) uyarilar.push(`${ibansiz} kişinin IBAN'ı yok.`);
  if (gecersiz) uyarilar.push(`${gecersiz} kişinin IBAN'ı geçersiz (kontrol hanesi tutmuyor).`);
  satirlar.sort((a, b) =>
    String(a.firma ?? "").localeCompare(String(b.firma ?? ""), "tr")
    || String(a.personel).localeCompare(String(b.personel), "tr"));

  const ekBaslik = odeme === "BIRINCI" ? " (1. Ödeme)" : odeme === "IKINCI" ? " (2. Ödeme)" : "";
  const topTutar = satirlar.reduce((t, s) => t.plus(str(s.tutar)), D(0)).toFixed(2);
  return {
    baslik: `Banka ödeme listesi${baslikGrupEki(grupFiltre?.etiket)} ${yil}/${iki(ay)}${ekBaslik}`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" }, { alan: "personel", baslik: "Ad soyad", tur: "metin" },
      { alan: "tc", baslik: "TC kimlik no", tur: "metin" }, { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "banka", baslik: "Banka", tur: "metin" }, { alan: "iban", baslik: "IBAN", tur: "metin" },
      { alan: "tutar", baslik: "Tutar", tur: "para" }, { alan: "aciklama", baslik: "Açıklama", tur: "metin" },
      { alan: "durum", baslik: "Kontrol", tur: "metin" },
    ],
    satirlar,
    toplam: { personel: `${satirlar.length} kişi`, tutar: topTutar },
    uyarilar,
    kpiler: [
      { etiket: "Ödenecek Kişi", deger: String(satirlar.length) },
      { etiket: "Toplam Ödeme", deger: trPara(topTutar) },
      { etiket: "IBAN Sorunu", deger: String(ibansiz + gecersiz), vurgu: ibansiz + gecersiz > 0 ? "uyari" : "iyi" },
    ],
  };
}

/**
 * Muhasebe fişi taslağı (ay, şube bazında toplam). Tek düzen hesap planı varsayılanları — AÇIK (gider hesabı 720/730/760/770
 * firmaya göre değişir): 770 ücret gideri (brüt), 770 SGK işveren payı (net), 335 personele borçlar (net ücret),
 * 360 ödenecek vergi (GV + damga), 361 ödenecek SGK (işçi + işveren − teşvik), 196 personel avansları (avans kesintisi),
 * 369 diğer kesintiler (BES, icra, diğer). Borç = alacak.
 */
export function muhasebeFisi(vt: Veritabani, firmaId: number | null, yil: number, ay: number, lokasyonGrupId?: number | null): RaporTablosu {
  const hedefFirmalar = firmalar(vt, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const uyarilar = ["Hesap kodları tek düzen hesap planı varsayılanıdır; firmanın planına göre düzenleyin (AÇIK).", "Tazminat Bordrosu'ndaki kıdem ve ihbar bu fişte yoktur; onlar için Tazminat Bordrosu'nu kullanın."];
  const satirlar: Record<string, string | number | null>[] = [];
  let taslak = 0;
  let borc = D(0);
  let alacak = D(0);

  for (const f of hedefFirmalar) {
    const donem = bordroGetir(vt, f.id, yil, ay);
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
        satirlar.push({
          ...(coklu ? { firma: f.kod } : {}),
          sube, hesap, ad, borc: b.isZero() ? null : para(b), alacak: a.isZero() ? null : para(a),
          aciklama: `${yil}/${iki(ay)} ücret tahakkuku`,
        });
        borc = borc.plus(b);
        alacak = alacak.plus(a);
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
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sube", baslik: "Şube", tur: "metin" }, { alan: "hesap", baslik: "Hesap", tur: "metin" },
      { alan: "ad", baslik: "Hesap adı", tur: "metin" }, { alan: "borc", baslik: "Borç", tur: "para" },
      { alan: "alacak", baslik: "Alacak", tur: "para" }, { alan: "aciklama", baslik: "Açıklama", tur: "metin" },
    ],
    satirlar, toplam: { ad: "Toplam", borc: para(borc), alacak: para(alacak) }, uyarilar,
    kpiler: [
      { etiket: "Borç Toplamı", deger: trPara(para(borc)) },
      { etiket: "Alacak Toplamı", deger: trPara(para(alacak)) },
      { etiket: "Denge", deger: borc.eq(alacak) ? "Dengede" : "Farklı", vurgu: borc.eq(alacak) ? "iyi" : "tehlike" },
    ],
  };
}

// ---- Özel Rapor Sütun Şablonları (ayar tablosu) ----
const SABLON_ANAHTARI = "rapor.sablonlar";

export function raporSablonlari(vt: Veritabani): RaporSablonu[] {
  const r = vt.tek<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = :a", { a: SABLON_ANAHTARI });
  if (!r) return [];
  try {
    const arr = JSON.parse(r.deger) as RaporSablonu[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function raporSablonKaydet(vt: Veritabani, sablon: RaporSablonu): RaporSablonu[] {
  const ad = sablon.ad.trim();
  if (!ad) throw new Error("Şablon adı boş olamaz");
  if (!sablon.kolonlar.length) throw new Error("En az bir sütun seçin");
  return vt.islem(() => {
    const eski = raporSablonlari(vt);
    const id = sablon.id || `${sablon.tur}-${Date.now()}`;
    const temiz: RaporSablonu = { id, ad, tur: sablon.tur, kolonlar: [...new Set(sablon.kolonlar)] };
    const yeni = [...eski.filter((x) => x.id !== id), temiz].sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
    vt.calistir(
      "INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
      { a: SABLON_ANAHTARI, d: JSON.stringify(yeni) });
    denetle(vt, "ayar", 0, "GÜNCELLE", { anahtar: SABLON_ANAHTARI, adet: eski.length }, { anahtar: SABLON_ANAHTARI, adet: yeni.length });
    return yeni;
  });
}

export function raporSablonSil(vt: Veritabani, id: string): RaporSablonu[] {
  return vt.islem(() => {
    const eski = raporSablonlari(vt);
    const yeni = eski.filter((x) => x.id !== id);
    vt.calistir(
      "INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
      { a: SABLON_ANAHTARI, d: JSON.stringify(yeni) });
    denetle(vt, "ayar", 0, "GÜNCELLE", { anahtar: SABLON_ANAHTARI, adet: eski.length }, { anahtar: SABLON_ANAHTARI, adet: yeni.length });
    return yeni;
  });
}

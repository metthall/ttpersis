/**
 * "Tüm firmalar" puantaj aktarımı: tek dosyadaki kişi-günleri personelin kendi firmasına ayırır (yazmaz).
 * Kişi sırası: kayıtlı PDKS eşleşmesi → karttaki sicil no → ad soyad → daha önce eşleşmeden saklanan sicil.
 * Aynı kişinin birden çok firmada kartı varsa her gün, o gün çalıştığı firmaya gider (istihdam geçmişi dahil).
 * Tahmin yürütülmez: kişi ya da firma tek değilse gün "BELİRSİZ" kalır ve kullanıcı seçene kadar yazılmaz.
 * Yalnız kullanıcının erişebildiği firmaların kartları okunur.
 */
import type { Havuz, Istemci } from "@bordro/db-pg";
import type { PdksKayit } from "@bordro/db/tipler";
import { firmaSuzgeci, type Kimlik } from "../kimlik.js";

export const adAnahtari = (s: string): string => s.toLocaleLowerCase("tr-TR").split(/\s+/).filter(Boolean).join(" ");

interface Donem { bas: string; son: string | null }
interface Kart { id: number; firmaId: number; kisi: string; ad: string; sicil: string | null; donemler: Donem[] }
export interface PdksGrubu {
  sicil: string;
  /** null = firması bulunamadı ya da birden çok aday var */
  firmaId: number | null;
  neden: "YOK" | "BELİRSİZ" | null;
  /** firmadaki kart (tekse) */
  personelId: number | null;
  kayitlar: PdksKayit[];
}
/** Önizleme satırı ile uygulama arasındaki ortak anahtar. */
export const grupAnahtari = (g: Pick<PdksGrubu, "sicil" | "firmaId">): string => `${g.firmaId ?? 0}|${g.sicil}`;

const kapsar = (k: Kart, tarih: string) => k.donemler.some((d) => d.bas <= tarih && (d.son === null || d.son >= tarih));
const sonGunu = (k: Kart, tarih: string) => !k.donemler.some((d) => d.bas <= tarih && (d.son === null || d.son > tarih));
const tekFirma = (l: Kart[]): number | null => (l.length && l.every((k) => k.firmaId === l[0]!.firmaId) ? l[0]!.firmaId : null);

/** Kişinin o günkü firması; aynı gün birden çok firmada çalışıyorsa kayıtlı PDKS eşleşmesi belirler, o da tek değilse null. */
function gununFirmasi(kartlar: Kart[], tarih: string, kayitli: ReadonlySet<number>): number | null {
  if (kartlar.length === 1) return kartlar[0]!.firmaId;
  const uyan = kartlar.filter((k) => kapsar(k, tarih));
  if (uyan.length) {
    const kalan = uyan.filter((k) => !sonGunu(k, tarih)); // çıktığı gün yeni firmada başladıysa gün yeni firmanındır
    return tekFirma(uyan) ?? tekFirma(kalan) ?? tekFirma(uyan.filter((k) => kayitli.has(k.id)));
  }
  const bas = (k: Kart, sinir?: string) => k.donemler.map((d) => d.bas).filter((b) => !sinir || b <= sinir).sort().at(-1) ?? "";
  const once = kartlar.filter((k) => bas(k, tarih));
  const enYakin = once.length
    ? once.reduce((a, b) => (bas(b, tarih) > bas(a, tarih) ? b : a))
    : kartlar.reduce((a, b) => (bas(b) < bas(a) ? b : a));
  return enYakin.firmaId;
}

const grupla = <T,>(l: T[], anahtar: (x: T) => string | null): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const x of l) { const a = anahtar(x); if (a) { const d = m.get(a); if (d) d.push(x); else m.set(a, [x]); } }
  return m;
};

export async function firmalaraDagit(q: Havuz | Istemci, kim: Kimlik, kayitlar: PdksKayit[]): Promise<PdksGrubu[]> {
  const f = firmaSuzgeci(kim);
  const gecmis = grupla((await q.query<{ p: string; bas: string; son: string }>(
    `SELECT g.personel_id::text AS p, to_char(g.ise_giris,'YYYY-MM-DD') AS bas, to_char(g.isten_cikis,'YYYY-MM-DD') AS son
       FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id WHERE $1::bigint[] IS NULL OR p.firma_id = ANY($1)`, [f])).rows, (r) => r.p);
  const kartlar: Kart[] = (await q.query<{ id: number; firma_id: number; kisi_id: number | null; tc: string | null; ad: string; soyad: string; sicil_no: string | null; bas: string; son: string | null }>(
    `SELECT id, firma_id, kisi_id, tc_kimlik_no AS tc, ad, soyad, sicil_no, to_char(ise_giris,'YYYY-MM-DD') AS bas, to_char(isten_cikis,'YYYY-MM-DD') AS son
       FROM personel WHERE $1::bigint[] IS NULL OR firma_id = ANY($1)`, [f])).rows.map((p) => ({
    id: Number(p.id), firmaId: Number(p.firma_id), kisi: p.kisi_id !== null ? `k${p.kisi_id}` : p.tc ? `t${p.tc}` : `p${p.id}`,
    ad: adAnahtari(`${p.ad} ${p.soyad}`), sicil: p.sicil_no?.trim() || null,
    donemler: [{ bas: p.bas, son: p.son }, ...(gecmis.get(String(p.id)) ?? [])],
  }));
  const idIle = new Map(kartlar.map((k) => [k.id, k]));
  const kisiIle = grupla(kartlar, (k) => k.kisi), sicilIle = grupla(kartlar, (k) => k.sicil), adIle = grupla(kartlar, (k) => k.ad);
  const pdks = grupla((await q.query<{ firma_id: number; sicil: string; personel_id: number | null }>(
    "SELECT firma_id, sicil, personel_id FROM pdks_kisi WHERE $1::bigint[] IS NULL OR firma_id = ANY($1)", [f])).rows, (r) => r.sicil);
  const sicildekiler = grupla(kayitlar, (k) => k.sicil);
  const dosyadaAd = new Map<string, number>();
  const adlar = new Map([...sicildekiler].map(([s, l]) => [s, adAnahtari(l.find((k) => k.ad)?.ad ?? "")]));
  for (const a of adlar.values()) dosyadaAd.set(a, (dosyadaAd.get(a) ?? 0) + 1);

  const kisiler = (l: Kart[]) => [...new Set(l.map((k) => k.kisi))];
  /** Kişi anahtarı; "" = birden çok aday, null = aday yok */
  const kisiBul = (sicil: string, ad: string): string | null => {
    const daralt = (l: Kart[]): string | null => {
      const hepsi = kisiler(l);
      if (hepsi.length <= 1) return hepsi[0] ?? null;
      const adli = kisiler(l.filter((k) => k.ad === ad)); // firmalar aynı sicil numarasını farklı kişilere vermiş olabilir
      return adli.length === 1 ? adli[0]! : "";
    };
    const kayitli = daralt((pdks.get(sicil) ?? []).flatMap((r) => idIle.get(Number(r.personel_id)) ?? []));
    if (kayitli !== null) return kayitli;
    const adaylar = ad && dosyadaAd.get(ad) === 1 ? kisiler(adIle.get(ad) ?? []) : [];
    const sicille = daralt(sicilIle.get(sicil.trim()) ?? []);
    if (sicille) return adaylar.length === 1 && adaylar[0] !== sicille ? "" : sicille; // sicil bir kişiyi, ad başka kişiyi gösteriyor
    if (sicille === "") return "";
    return adaylar.length > 1 ? "" : adaylar[0] ?? null;
  };

  const sonuc = new Map<string, PdksGrubu>();
  for (const [sicil, gunler] of sicildekiler) {
    const kisi = kisiBul(sicil, adlar.get(sicil)!);
    const kart = kisi ? kisiIle.get(kisi)! : [];
    const eski = pdks.get(sicil) ?? [];
    const kayitli = new Set(eski.map((r) => Number(r.personel_id)));
    const saklanan = kisi === null && eski.length === 1 ? Number(eski[0]!.firma_id) : null;
    for (const g of gunler) {
      const firmaId = kart.length ? gununFirmasi(kart, g.tarih, kayitli) : saklanan;
      const a = grupAnahtari({ sicil, firmaId });
      let x = sonuc.get(a);
      if (!x) {
        const firmadaki = kart.filter((k) => k.firmaId === firmaId);
        const uygun = firmadaki.length > 1 ? firmadaki.filter((k) => kapsar(k, g.tarih)) : firmadaki;
        x = { sicil, firmaId, neden: firmaId !== null ? null : kisi === null ? "YOK" : "BELİRSİZ", personelId: uygun.length === 1 ? uygun[0]!.id : null, kayitlar: [] };
        sonuc.set(a, x);
      }
      x.kayitlar.push(g);
    }
  }
  return [...sonuc.values()];
}

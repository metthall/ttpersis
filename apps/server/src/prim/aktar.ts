/**
 * Okunan prim dosyasını (python isci/prim.py) aya yazar. Her sayfa kendi veri kümesinin tamamıdır: aynı dosya ikinci kez satır çoğaltmaz, dosyadan çıkan
 * satır silinir; yeni/değişen/aynı/silinen sayıları döner. Dosyada olmayan sayfanın verisine dokunulmaz (Online listesi sonradan ayrı gelebilir).
 * Elle yapılan kişi/mağaza eşleştirmesi, "yok say" seçimi, mağaza türü ve bölgesi korunur; önceki aydaki eşleştirme ve mağaza türü yeni aya taşınır.
 */
import type { Istemci } from "@bordro/db-pg";
import { sade } from "@bordro/db/ice-alanlar";
import type { PrimAktarimSayisi, PrimAktarimSonucu, PrimListeTuru } from "@bordro/db/tipler";
import type { PrimMagazaTuru } from "@bordro/motor";
import type { Yapan } from "../bordro/modul-onerisi.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi } from "../kimlik.js";
import { gecmiseYaz, gecmistenOku, type GecmisDosyasi } from "../satis/gecmis.js";
import { ayKaynakKopyasi, calismaDuzenle, kisiler, sayimBakiyesi, sayimHareketi, sicilBul, sicilHaritasi } from "./servis.js";

export interface PrimDosyasi extends Pick<GecmisDosyasi, "gunluk" | "satisBelgeleri"> {
  okunan: string[]; taninmayan: string[];
  satislar?: Array<{ sicil: string; ad: string; magaza: string; satisKurus: number; iadeKurus: number; netKurus: number }>;
  satisMagazalari?: Array<{ ad: string; kod: string; adlar?: string[]; ciroKurus: number }>;
  satisOzeti?: { satir: number; okunamayan: number; aylar: Record<string, number>; tipler: Record<string, number> };
  kotalar?: Array<{ donem?: string; gorev?: string; sicil: string; ad: string; magaza: string; kotaKurus: number }>;
  magazaKotalari?: Array<{ kod: string; ad: string; adlar: string[]; belgeOrt: string | null; kotaKurus: number }>;
  bolgeler?: Array<{ bolge: string; magaza: string; ciroKurus: number; kotaKurus: number }>;
  /** "Bölge Çal" sayfasında mağaza sayılmayan özet satırlarının adları. */
  bolgeOzetleri?: string[];
  online?: Array<{ sicil: string; ad: string; magaza: string; urun: number; kusurlu: number; tutarKurus: number | null; /** Kusurlu sayısı dosyada yazmıyor, ödenecek tutardan bulundu */ kusurluTutardan?: boolean; supheli?: boolean }>;
  sayim?: Array<{ sicil: string; ad: string; borcKurus: number }>;
  belgeOrtalamalari?: Array<{ magaza: string; faturaAdedi: number; urunAdedi: number }>;
}

interface Magaza {
  id: number; lokasyon_id: number | null; kod: string; ad: string; adlar: string[]; bolge: string | null; tur: PrimMagazaTuru; ciro_kurus: number; kota_kurus: number;
  urun_adedi: number | null; fatura_adedi: number | null; belge_ort: string | null; kotasiz_tablo: number; franchise: boolean;
}
const turTahmini = (ad: string): PrimMagazaTuru => { const s = sade(ad); return /cadir|garaj/.test(s) ? "CADIR" : /valm/.test(s) ? "VALMENTI" : "NORMAL"; };
const MAGAZA_ALANLARI = ["lokasyon_id", "kod", "adlar", "bolge", "tur", "ciro_kurus", "kota_kurus", "urun_adedi", "fatura_adedi", "belge_ort", "kotasiz_tablo", "franchise"] as const;

/** Ayın mağaza listesi: bir mağaza koduyla, adıyla ya da diğer dosyalardaki adlarıyla bulunur. */
class MagazaDefteri {
  private readonly ada = new Map<string, Magaza>();
  private readonly ilk = new Map<number, string>();
  private readonly liste: Magaza[] = [];
  /** Önceki ayların mağazaları: asıl adıyla, yoksa diğer adları ve koduyla. */
  private readonly onceki = new Map<string, Magaza>();
  readonly yeniler = new Set<Magaza>();
  constructor(private readonly q: Istemci, private readonly calismaId: number, onceki: Magaza[], private readonly lokasyonlar: Map<string, number>) {
    for (const m of onceki) this.onceki.set(sade(m.ad), m);
    for (const m of onceki) for (const a of [...m.adlar, m.kod]) { const k = sade(a); if (k && !this.onceki.has(k)) this.onceki.set(k, m); }
  }
  static async ac(q: Istemci, calismaId: number, yil: number, ay: number): Promise<MagazaDefteri> {
    const kopya = await ayKaynakKopyasi(q, calismaId);
    const say = (m: Magaza): Magaza => ({ ...m, id: Number(m.id), lokasyon_id: m.lokasyon_id == null ? null : Number(m.lokasyon_id), ciro_kurus: Number(m.ciro_kurus), kota_kurus: Number(m.kota_kurus) });
    const onceki = (kopya?.oncekiMagazalar ?? (await q.query<Magaza>(
      "SELECT DISTINCT ON (m.ad) m.* FROM prim_magaza m JOIN prim_calisma c ON c.id = m.calisma_id WHERE c.yil * 12 + c.ay < $1 ORDER BY m.ad, c.yil DESC, c.ay DESC", [yil * 12 + ay])).rows).map(say).sort((a, b) => b.id - a.id);
    const lok = new Map<string, number>(kopya?.lokasyonAdlari ?? []);
    if (!kopya) {
    const ekleLok = (ad: string, id: number) => { const k = sade(ad); if (k && !lok.has(k)) lok.set(k, id); };
    const eslesmeRows = (await q.query<{ lokasyon_id: number; harici_ad: string; kaynak_ad: string }>(
      `SELECT e.lokasyon_id, e.harici_ad, k.ad AS kaynak_ad
         FROM lokasyon_eslesme e
         JOIN lokasyon_kaynak k ON k.id = e.kaynak_id
        ORDER BY CASE WHEN lower(k.ad) LIKE 'korg%' THEN 0 ELSE 1 END, k.sira, e.id`,
    )).rows;
    const korgunRows = eslesmeRows.filter((e) => /^korg/i.test(sade(e.kaynak_ad)));
    const digerEslesmeRows = eslesmeRows.filter((e) => !/^korg/i.test(sade(e.kaynak_ad)));
    for (const e of korgunRows) for (const parca of e.harici_ad.split(/[;,\n]+/)) ekleLok(parca, Number(e.lokasyon_id));
    for (const l of (await q.query<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY aktif DESC, id DESC")).rows) { ekleLok(l.ad, Number(l.id)); ekleLok(l.kod, Number(l.id)); }
    for (const e of digerEslesmeRows) for (const parca of e.harici_ad.split(/[;,\n]+/)) ekleLok(parca, Number(e.lokasyon_id));
    }
    const d = new MagazaDefteri(q, calismaId, onceki, lok);
    for (const m of (await q.query<Magaza>("SELECT * FROM prim_magaza WHERE calisma_id = $1 ORDER BY id", [calismaId])).rows.map(say)) { d.kat(m); d.ilk.set(m.id, d.iz(m)); }
    return d;
  }
  private iz = (m: Magaza) => JSON.stringify(MAGAZA_ALANLARI.map((a) => m[a]));
  private kat(m: Magaza): void { if (!this.liste.includes(m)) this.liste.push(m); this.adlandir(m); }
  private adlandir(m: Magaza): void { for (const a of [m.ad, ...m.adlar, m.kod]) { const k = sade(a); if (k && !this.ada.has(k)) this.ada.set(k, m); } }
  bul(...adlar: string[]): Magaza | undefined { for (const a of adlar) { const m = this.ada.get(sade(a)); if (m) return m; } return undefined; }
  /** Bulur ya da ekler; bilinen diğer adlarını ve kodunu üstüne işler. */
  al(ad: string, kod = "", adlar: string[] = []): Magaza {
    let m = this.bul(ad, ...(kod ? [kod] : []), ...adlar);
    if (!m) {
      const o = [ad, ...adlar, kod].map((a) => this.onceki.get(sade(a))).find((x) => x && !this.liste.some((y) => y.ad === x.ad));
      m = { id: 0, lokasyon_id: o?.lokasyon_id ?? null, kod: kod || (o?.kod ?? ""), ad: o?.ad ?? ad, adlar: o?.adlar ?? [], bolge: o?.bolge ?? null, tur: o?.tur ?? turTahmini(ad), ciro_kurus: 0, kota_kurus: 0, urun_adedi: null, fatura_adedi: null, belge_ort: null, kotasiz_tablo: o?.kotasiz_tablo ?? 0, franchise: o?.franchise ?? /erzincan/.test(sade(ad)) };
      this.yeniler.add(m);
    }
    if (kod && !m.kod) m.kod = kod;
    const bilinen = new Set([sade(m.ad), ...m.adlar.map(sade)]);
    m.adlar = [...m.adlar, ...[ad, ...adlar].filter((a) => { const s = sade(a); if (!s || bilinen.has(s)) return false; bilinen.add(s); return true; })];
    this.kat(m);
    return m;
  }
  hepsi(): readonly Magaza[] { return this.liste; }
  async yaz(): Promise<PrimAktarimSayisi> {
    const dolu = new Set(this.liste.map((m) => m.lokasyon_id));
    for (const m of this.liste) if (m.lokasyon_id === null) {
      const l = [m.kod, m.ad, ...m.adlar].map((a) => this.lokasyonlar.get(sade(a))).find((x) => x !== undefined && !dolu.has(x));
      if (l !== undefined) { m.lokasyon_id = l; dolu.add(l); }
    }
    const s: PrimAktarimSayisi = { baslik: "Mağazalar", yeni: 0, degisen: 0, ayni: 0, silinen: 0 };
    for (const m of this.liste) {
      const d = MAGAZA_ALANLARI.map((a) => m[a]);
      if (!m.id) { m.id = Number((await this.q.query<{ id: number }>(`INSERT INTO prim_magaza (calisma_id, ad, ${MAGAZA_ALANLARI.join(", ")}) VALUES ($1,$2,${d.map((_, i) => `$${i + 3}`).join(",")}) RETURNING id`, [this.calismaId, m.ad, ...d])).rows[0]!.id); s.yeni++; }
      else if (this.ilk.get(m.id) !== this.iz(m)) { await this.q.query(`UPDATE prim_magaza SET ${MAGAZA_ALANLARI.map((a, i) => `${a} = $${i + 2}`).join(", ")} WHERE id = $1`, [m.id, ...d]); s.degisen++; }
      else s.ayni++;
    }
    return s;
  }
}

type Satir = { sicil: string; ad: string; magaza: string };
interface EskiSatir { id: number; personel_id: number | null; magaza_id: number | null; sicil: string; ad: string; magaza_ad: string; yoksay: boolean }

/** Bir veri kümesini dosyadakiyle eşitler. Aynı sicil+ad+mağaza satırı tek satırda toplanır. */
async function esitle<T extends Satir>(
  q: Istemci, calismaId: number, tablo: "prim_satis" | "prim_kota" | "prim_online", baslik: string, dosya: T[], sutunlar: Record<string, (s: T) => number | null>,
  topla: (a: T, b: T) => T, personelBul: (s: T) => number | null, magazaBul: ((s: T) => number | null) | null,
): Promise<PrimAktarimSayisi> {
  const anahtar = (sicil: string, ad: string, magaza: string) => `${sicil}\u0000${ad}\u0000${magaza}`;
  const yeni = new Map<string, T>();
  for (const s of dosya) { const a = anahtar(s.sicil, s.ad, s.magaza), o = yeni.get(a); yeni.set(a, o ? topla(o, s) : s); }
  const eski = new Map((await q.query<EskiSatir & Record<string, unknown>>(`SELECT * FROM ${tablo} WHERE calisma_id = $1`, [calismaId])).rows.map((r) => [anahtar(r.sicil, r.ad, r.magaza_ad), r]));
  const ad = Object.keys(sutunlar), say: PrimAktarimSayisi = { baslik, yeni: 0, degisen: 0, ayni: 0, silinen: 0 };
  const eklenecek: unknown[][] = [];
  for (const [a, s] of yeni) {
    const degerler = ad.map((k) => sutunlar[k]!(s)), e = eski.get(a);
    const kisi = e?.personel_id ?? personelBul(s), magaza = magazaBul ? (e?.magaza_id ?? magazaBul(s)) : null;
    if (!e) { eklenecek.push([calismaId, kisi, s.sicil, s.ad, s.magaza, ...(magazaBul ? [magaza] : []), ...degerler]); say.yeni++; continue; }
    const ayni = ad.every((k, i) => (e[k] == null ? null : Number(e[k])) === degerler[i]);
    if (ayni) say.ayni++; else say.degisen++;
    if (!ayni || kisi !== e.personel_id || (magazaBul && magaza !== e.magaza_id))
      await q.query(`UPDATE ${tablo} SET personel_id = $2${magazaBul ? ", magaza_id = $3" : ""}${ad.map((k, i) => `, ${k} = $${i + (magazaBul ? 4 : 3)}`).join("")} WHERE id = $1`, [e.id, kisi, ...(magazaBul ? [magaza] : []), ...degerler]);
  }
  const kolonlar = ["calisma_id", "personel_id", "sicil", "ad", "magaza_ad", ...(magazaBul ? ["magaza_id"] : []), ...ad];
  for (let i = 0; i < eklenecek.length; i += 500) {
    const dilim = eklenecek.slice(i, i + 500);
    await q.query(`INSERT INTO ${tablo} (${kolonlar.join(", ")}) VALUES ${dilim.map((_, j) => `(${kolonlar.map((__, k) => `$${j * kolonlar.length + k + 1}`).join(",")})`).join(",")}`, dilim.flat());
  }
  const silinecek = [...eski].filter(([a]) => !yeni.has(a)).map(([, e]) => Number(e.id));
  if (silinecek.length) await q.query(`DELETE FROM ${tablo} WHERE id = ANY($1)`, [silinecek]);
  say.silinen = silinecek.length;
  return say;
}

/** Satış Geçmişi'nde onaylı duran ayın satışını (varsa kotalarını) Primler'e alır. */
export async function gecmistenAl(q: Istemci, yil: number, ay: number, y: Yapan): Promise<PrimAktarimSonucu> {
  const d = await gecmistenOku(q, yil, ay);
  if (!d) throw new HttpHatasi(422, "satis-yok", `Satış Geçmişi'nde ${yil}-${String(ay).padStart(2, "0")} ayının onaylı satışı yok. Önce satış raporunu Satış Geçmişi ekranından yükleyip onaylayın.`);
  const r = await dosyaYaz(q, yil, ay, { okunan: [], taninmayan: [], ...d }, "Satış Geçmişi", y, false);
  if (!d.satisBelgeleri?.length) r.uyarilar.push("Bu ayın satışı belge sayısı tutulmadan önce yüklenmiş; belge ortalaması için satış raporunu Satış Geçmişi'ne yeniden yükleyin ya da belge ortalaması dosyasını alın");
  const eksik = [!d.magazaKotalari?.length && "mağaza", !d.kotalar?.length && "kişisel"].filter(Boolean).join(" ve ");
  if (eksik) r.uyarilar.push(`Bu ayın ${eksik} kota listesi Satış Geçmişi'nde yok; Dosya al ile ekleyin`);
  return r;
}

/** `gecmiseDe`: ayın satışı ve kotası Satış Geçmişi'ne de yazılır (oradan alınırken kapalı). */
export async function dosyaYaz(q: Istemci, yil: number, ay: number, d: PrimDosyasi, dosyaAdi: string, y: Yapan, gecmiseDe = true): Promise<PrimAktarimSonucu> {
  const donem = `${yil}-${String(ay).padStart(2, "0")}`, uyarilar: string[] = [], sayfalar: PrimAktarimSayisi[] = [];
  const aylar = Object.entries(d.satisOzeti?.aylar ?? {}).sort((a, b) => b[1] - a[1]);
  if (aylar.length && aylar[0]![0] !== donem) throw new HttpHatasi(422, "ay-uyusmuyor", `Dosyadaki satışlar ${aylar[0]![0]} ayına ait; seçili ay ${donem}. Hiçbir şey yazılmadı.`);
  const disi = aylar.filter(([a]) => a !== donem).reduce((t, [, n]) => t + n, 0);
  if (disi) uyarilar.push(`${disi} satış satırının tarihi seçili ayın dışında; toplama dahil edildi`);
  if (d.satisOzeti?.okunamayan) uyarilar.push(`${d.satisOzeti.okunamayan} satış satırının tutarı ya da mağazası okunamadı`);
  for (const s of d.taninmayan) uyarilar.push(`"${s}" sayfasının sütun başlıkları tanınmadı, atlandı`);

  const kotaDisi = d.kotalar?.filter((k) => k.donem && k.donem !== donem).length ?? 0;
  if (kotaDisi) { d = { ...d, kotalar: d.kotalar!.filter((k) => !k.donem || k.donem === donem) }; uyarilar.push(`${kotaDisi} kişisel kota başka aya ait, alınmadı; geçmiş kotaları Satış Geçmişi ekranından yükleyin`); }

  const c = await calismaDuzenle(q, yil, ay, y);
  // Eski aktarımda mağaza sanılan "Toplam" ve bölge özeti satırları, dosya yeniden alınınca listeden çıkar
  if (d.magazaKotalari) await q.query("DELETE FROM prim_magaza WHERE calisma_id = $1 AND lokasyon_id IS NULL AND ad ~* '(^|[^[:alpha:]])toplam([ıi]|lar|lar[ıi])?($|[^[:alpha:]])'", [c.id]);
  if (d.bolgeOzetleri?.length) await q.query("DELETE FROM prim_magaza WHERE calisma_id = $1 AND lokasyon_id IS NULL AND ad = ANY($2)", [c.id, d.bolgeOzetleri]);
  const defter = await MagazaDefteri.ac(q, c.id, yil, ay);
  // Kota dosyası önce: mağazanın bütün adları buradan öğrenilir
  for (const m of d.magazaKotalari ?? []) { const x = defter.al(m.ad, m.kod, m.adlar); x.kota_kurus = m.kotaKurus; if (m.belgeOrt && x.fatura_adedi === null) x.belge_ort = m.belgeOrt; }
  for (const b of d.bolgeler ?? []) {
    const x = defter.al(b.magaza);
    if (b.bolge) x.bolge = b.bolge;
    if (!d.magazaKotalari || (!x.kota_kurus && b.kotaKurus)) x.kota_kurus = b.kotaKurus;
    if (!d.satisMagazalari) x.ciro_kurus = b.ciroKurus;
  }
  if (d.satisMagazalari) {
    const ciro = new Map<Magaza, number>();
    for (const m of d.satisMagazalari) { const x = defter.al(m.ad, m.kod, m.adlar); ciro.set(x, (ciro.get(x) ?? 0) + m.ciroKurus); }
    for (const m of defter.hepsi()) m.ciro_kurus = ciro.get(m) ?? 0;
    const fark = (d.bolgeler ?? []).filter((b) => b.ciroKurus && Math.abs(b.ciroKurus - defter.bul(b.magaza)!.ciro_kurus) > 100).map((b) => b.magaza);
    if (fark.length) uyarilar.push(`Bölge listesindeki ciro satış dökümünden farklı (döküm esas alındı): ${fark.slice(0, 10).join(", ")}${fark.length > 10 ? ` ve ${fark.length - 10} mağaza daha` : ""}`);
  }
  // Belge ortalaması satış dökümünden çıkar; dosyada hazır ortalama varsa (prim tablosu ya da ayrı dosya) o geçerlidir
  const hazir = new Set((d.magazaKotalari ?? []).filter((m) => m.belgeOrt).map((m) => defter.bul(m.ad)));
  const belgeler = new Map<Magaza, [number, number]>();
  for (const b of d.satisBelgeleri ?? []) { const x = defter.al(b.magaza), t = belgeler.get(x) ?? [0, 0]; belgeler.set(x, [t[0] + b.faturaAdedi, t[1] + b.urunAdedi]); }
  for (const [x, [fatura, urun]] of belgeler) if (!hazir.has(x)) { x.fatura_adedi = fatura; x.urun_adedi = urun; }
  // Kota listesi satıştan önce gelebilir: mağazası burada açılır
  for (const k of d.kotalar ?? []) if (k.magaza) defter.al(k.magaza);
  const belgesiz: string[] = [];
  for (const b of d.belgeOrtalamalari ?? []) { const x = defter.bul(b.magaza); if (!x) { belgesiz.push(b.magaza); continue; } x.fatura_adedi = b.faturaAdedi; x.urun_adedi = b.urunAdedi; }
  if (belgesiz.length) uyarilar.push(`Belge ortalaması dosyasındaki mağaza ayın listesinde yok: ${belgesiz.slice(0, 10).join(", ")}`);
  if (d.magazaKotalari || d.bolgeler || d.satisMagazalari || d.belgeOrtalamalari || d.kotalar?.length) sayfalar.push(await defter.yaz());
  const bolgesiz = [...defter.yeniler].filter((m) => !m.bolge).map((m) => m.ad);
  if (bolgesiz.length && !d.bolgeler) uyarilar.push(`Bölgesi bilinmeyen yeni mağaza; Mağazalar sekmesinden seçin: ${bolgesiz.slice(0, 10).join(", ")}${bolgesiz.length > 10 ? ` ve ${bolgesiz.length - 10} mağaza daha` : ""}`);

  const kopya = await ayKaynakKopyasi(q, c.id);
  const herkes = kopya?.herkes ?? await kisiler(q, yil, ay), sicil = sicilHaritasi(herkes);
  // Önceki aylarda elle kişiye bağlanmış sicil+ad: kişinin o ayki kaydına taşınır
  const oncekiEsleme = new Map<string, number>();
  if (kopya) for (const r of kopya.oncekiEslemeler) oncekiEsleme.set(`${r.sicil}\u0000${r.ad}`, Number(r.personel_id));
  else for (const t of ["prim_satis", "prim_kota", "prim_online"])
    for (const r of (await q.query<{ sicil: string; ad: string; personel_id: number }>(`SELECT DISTINCT ON (sicil, ad) sicil, ad, personel_id FROM ${t} WHERE personel_id IS NOT NULL AND sicil <> '' ORDER BY sicil, ad, calisma_id DESC`)).rows) oncekiEsleme.set(`${r.sicil}\u0000${r.ad}`, Number(r.personel_id));
  const kayit = new Map(herkes.map((k) => [k.id, k]));
  const personelBul = (s: Satir): number | null => {
    const k = s.sicil ? sicilBul(sicil, s.sicil) : undefined;
    if (k) return k.id;
    const o = kayit.get(oncekiEsleme.get(`${s.sicil}\u0000${s.ad}`) ?? 0);
    if (!o) return null;
    return o.bordroda ? o.id : (herkes.find((h) => h.kisiAnahtari === o.kisiAnahtari && h.bordroda)?.id ?? o.id);
  };
  const magazaBul = (s: Satir): number | null => (s.magaza ? (defter.bul(s.magaza)?.id || null) : null);

  if (d.satislar) sayfalar.push(await esitle(q, c.id, "prim_satis", "Satış (kişi ve mağaza toplamları)", d.satislar, { satis_kurus: (s) => s.satisKurus, iade_kurus: (s) => s.iadeKurus, net_kurus: (s) => s.netKurus },
    (a, b) => ({ ...a, satisKurus: a.satisKurus + b.satisKurus, iadeKurus: a.iadeKurus + b.iadeKurus, netKurus: a.netKurus + b.netKurus }), personelBul, magazaBul));
  // Şablonun boş bırakılan sayfası, daha önce yüklenmiş kotaları silmez
  if (d.kotalar?.length) sayfalar.push(await esitle(q, c.id, "prim_kota", "Kişisel kotalar", d.kotalar, { kota_kurus: (s) => s.kotaKurus }, (a, b) => ({ ...a, kotaKurus: a.kotaKurus + b.kotaKurus }), personelBul, magazaBul));
  // Boş Online sayfası, daha önce yüklenmiş E-Ticaret listesini silmez
  if (d.online?.length) {
    const supheli = d.online.filter((o) => o.supheli).map((o) => o.ad || o.sicil);
    if (supheli.length) uyarilar.push(`Kusurlu sipariş sayısı tutardan tam çıkmadı, denetleyin: ${supheli.slice(0, 10).join(", ")}`);
    const bulunan = d.online.filter((o) => o.kusurluTutardan);
    if (bulunan.length) uyarilar.push(`Kusurlu sipariş sayısı ödenecek tutardan bulundu (${bulunan.reduce((t, o) => t + o.kusurlu, 0)} adet); Online paket sekmesinden denetleyin`);
    sayfalar.push(await esitle(q, c.id, "prim_online", "Online paket", d.online, { urun: (s) => s.urun, kusurlu: (s) => s.kusurlu, tutar_kurus: (s) => s.tutarKurus },
      (a, b) => ({ ...a, urun: a.urun + b.urun, kusurlu: a.kusurlu + b.kusurlu, tutarKurus: a.tutarKurus === null && b.tutarKurus === null ? null : (a.tutarKurus ?? 0) + (b.tutarKurus ?? 0) }), personelBul, null));
  }
  if (d.sayim?.length) {
    const s: PrimAktarimSayisi = { baslik: "Sayım borçları", yeni: 0, degisen: 0, ayni: 0, silinen: 0 }, bulunamayan: string[] = [];
    const borc = new Map<number, number>();
    for (const x of d.sayim) { const p = personelBul({ ...x, magaza: "" }); if (p === null) bulunamayan.push(x.ad || x.sicil); else borc.set(p, (borc.get(p) ?? 0) + x.borcKurus); }
    for (const [p, b] of borc) {
      const bakiye = await sayimBakiyesi(q, p), fark = b - bakiye;
      if (!fark) { s.ayni++; continue; }
      if (bakiye) s.degisen++; else s.yeni++;
      await sayimHareketi(q, p, bakiye ? "DÜZELTME" : "BORÇ", fark, null, `${dosyaAdi}, ${ay}/${yil}`, y);
    }
    if (bulunamayan.length) uyarilar.push(`Sayım listesinde sicili bulunamayan kişi, borcu yazılmadı: ${bulunamayan.slice(0, 20).join(", ")}`);
    sayfalar.push(s);
  }
  // Ayın satışı ve kotası performans geçmişine de girer
  if (gecmiseDe && (d.gunluk?.length || d.kotalar?.length || d.magazaKotalari?.some((m) => m.kotaKurus > 0))) await gecmiseYaz(q, d, dosyaAdi, donem, "ONAYLI", y);
  await denetimYaz(q, { kullanici: y.kullanici, tablo: "prim_calisma", kayitId: c.id, islem: "GÜNCELLE", olay: "PRIM_AKTARIM", yeni: { yil, ay, dosya: dosyaAdi, sayfalar }, ip: y.ip });
  const listeler: PrimListeTuru[] = [
    ...(d.magazaKotalari?.some((m) => m.kotaKurus > 0) || d.bolgeler?.some((b) => b.kotaKurus > 0) ? ["magaza" as const] : []), ...(d.kotalar?.length ? ["kisisel" as const] : []), ...(d.online?.length ? ["online" as const] : []),
  ];
  return { dosya: dosyaAdi, sayfalar, listeler, taninmayan: d.taninmayan, uyarilar };
}

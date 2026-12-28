/**
 * Genel kayıt işlemleri + denetim izi. Her ekle/güncelle/sil aynı işlem içinde eski/yeni değeri yazar.
 * Kolon adları tablo şemasına karşı doğrulanır (IPC'den gelen anahtarlarla SQL enjeksiyonu olmaz).
 */
import type { SQLInputValue } from "node:sqlite";
import type { Veritabani } from "./veritabani.js";

export const TABLOLAR = ["firma", "sube", "kisi", "personel", "personel_gecmis", "parametre_seti", "odeme_tanimi", "kesinti_tanimi", "izin", "avans", "sorgu_sablonu", "icra_dosyasi", "lokasyon", "istihdam_gecmisi", "arabuluculuk", "finans_odeme", "maliyet_yan_hak", "maliyet_ticari", "taseron_firma", "taseron_iliski", "taseron_yer", "taseron_sozlesme", "taseron_personel", "taseron_puantaj"] as const;
export type Tablo = (typeof TABLOLAR)[number];

export type Kayit = Record<string, SQLInputValue>;
const KORUNAN = new Set(["id", "olusturma", "guncelleme"]);

const kolonOnbellek = new WeakMap<Veritabani, Map<string, Set<string>>>();

function kolonlar(vt: Veritabani, tablo: Tablo): Set<string> {
  if (!TABLOLAR.includes(tablo)) throw new Error(`Bilinmeyen tablo: ${tablo}`);
  let m = kolonOnbellek.get(vt);
  if (!m) kolonOnbellek.set(vt, (m = new Map()));
  let k = m.get(tablo);
  if (!k) {
    k = new Set(vt.tum<{ name: string }>(`SELECT name FROM pragma_table_info('${tablo}')`).map((r) => r.name));
    m.set(tablo, k);
  }
  return k;
}

function dogrula(vt: Veritabani, tablo: Tablo, kayit: Kayit): string[] {
  const izinli = kolonlar(vt, tablo);
  const anahtarlar = Object.keys(kayit);
  for (const a of anahtarlar) {
    if (!izinli.has(a) || KORUNAN.has(a)) throw new Error(`${tablo}: geçersiz alan "${a}"`);
  }
  if (tablo === "firma" && typeof kayit.kisa_kod === "string" && kayit.kisa_kod.trim().length > 4) {
    throw new Error("Firma kısa kodu en çok 4 karakter olmalı");
  }
  return anahtarlar;
}

/** Denetim izine bir satır yazar (çağıran işlem içinde olmalı). */
export function denetle(vt: Veritabani, tablo: string, id: number, islem: "EKLE" | "GÜNCELLE" | "SİL", eski?: unknown, yeni?: unknown) {
  vt.calistir(
    "INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem, eski, yeni) VALUES (:k, :t, :id, :i, :e, :y)",
    { k: vt.kullanici, t: tablo, id, i: islem, e: eski ? JSON.stringify(eski) : null, y: yeni ? JSON.stringify(yeni) : null },
  );
}

/**
 * Eşitlik filtresiyle listeler (`null` = IS NULL). Sıralama kolonları da şemaya karşı doğrulanır;
 * "-ad" azalan demektir.
 */
export function listele<T = Kayit>(vt: Veritabani, tablo: Tablo, filtre: Kayit = {}, sira: string[] = ["id"]): T[] {
  const izinli = kolonlar(vt, tablo);
  const kosullar: string[] = [];
  const p: Kayit = {};
  for (const [k, v] of Object.entries(filtre)) {
    if (!izinli.has(k)) throw new Error(`${tablo}: geçersiz filtre "${k}"`);
    if (v === null) kosullar.push(`${k} IS NULL`);
    else {
      kosullar.push(`${k} = :${k}`);
      p[k] = v;
    }
  }
  const siralama = sira.map((s) => {
    const azalan = s.startsWith("-");
    const k = azalan ? s.slice(1) : s;
    if (!izinli.has(k)) throw new Error(`${tablo}: geçersiz sıralama "${k}"`);
    return `${k}${azalan ? " DESC" : ""}`;
  });
  const where = kosullar.length ? ` WHERE ${kosullar.join(" AND ")}` : "";
  return vt.tum<T>(`SELECT * FROM ${tablo}${where} ORDER BY ${siralama.join(", ") || "id"}`, p);
}

export function getir<T = Kayit>(vt: Veritabani, tablo: Tablo, id: number): T | undefined {
  kolonlar(vt, tablo);
  return vt.tek<T>(`SELECT * FROM ${tablo} WHERE id = :id`, { id });
}

export function ekle(vt: Veritabani, tablo: Tablo, kayit: Kayit): number {
  const a = dogrula(vt, tablo, kayit);
  return vt.islem(() => {
    const { sonId } = vt.calistir(
      `INSERT INTO ${tablo} (${a.join(", ")}) VALUES (${a.map((x) => `:${x}`).join(", ")})`, kayit,
    );
    denetle(vt, tablo, sonId, "EKLE", undefined, getir(vt, tablo, sonId));
    return sonId;
  });
}

export function guncelle(vt: Veritabani, tablo: Tablo, id: number, degisiklik: Kayit): void {
  const a = dogrula(vt, tablo, degisiklik);
  if (a.length === 0) return;
  vt.islem(() => {
    const eski = getir(vt, tablo, id);
    if (!eski) throw new Error(`${tablo} #${id} bulunamadı`);
    const zamanDamgasi = kolonlar(vt, tablo).has("guncelleme")
      ? ", guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')" : "";
    vt.calistir(`UPDATE ${tablo} SET ${a.map((x) => `${x} = :${x}`).join(", ")}${zamanDamgasi} WHERE id = :__id`,
      { ...degisiklik, __id: id });
    const yeni = getir<Kayit>(vt, tablo, id)!;
    const fark = (k: Kayit) => Object.fromEntries(a.map((x) => [x, k[x]]));
    denetle(vt, tablo, id, "GÜNCELLE", fark(eski as Kayit), fark(yeni));
  });
}

export function sil(vt: Veritabani, tablo: Tablo, id: number): void {
  vt.islem(() => {
    const eski = getir(vt, tablo, id);
    if (!eski) return;
    vt.calistir(`DELETE FROM ${tablo} WHERE id = :id`, { id });
    denetle(vt, tablo, id, "SİL", eski);
  });
}

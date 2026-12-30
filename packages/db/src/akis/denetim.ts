/** Çizim denetimi ve alan keşfi: bir adıma hangi alanlar gelir, adımın hangi çıkışları vardır, çizim yayımlanabilir mi. */
import { formulAlanlari, metindekiAlanlar } from "./formul.js";
import { baglantiIslemi } from "./baglanti.js";
import { dugumTanimi, olayBul, TARIH_KONULARI, type AyarAlani, type Cikis } from "./katalog.js";
import { cikisKodu, oncekiler, siralama, type DalAyari, type FormulAlani, type Toplam } from "./motor.js";
import type { AkisCizimi, AkisDugum, Alan, Kosullar } from "./tipler.js";
import { saatGecerli, zamanSorunu } from "./zaman.js";

export interface Girdi { ad: string; etiket: string; tip: Alan["tip"]; zorunlu?: boolean }
export const ALAN_ADI = /^[\p{L}_][\p{L}\d_]{0,39}$/u;

export const dugumAdi = (d: AkisDugum): string =>
  d.data.ad?.trim() || (d.data.tur === "olay" ? olayBul(d.data.ayar.olay)?.ad : d.data.tur === "yaklasan" ? TARIH_KONULARI.find((k) => k.kod === d.data.ayar.konu)?.ad : undefined) || dugumTanimi(d.data.tur)?.ad || d.data.tur;
export const tetikMi = (d: AkisDugum): boolean => dugumTanimi(d.data.tur)?.grup === "tetik";
export const tetikDugumu = (c: AkisCizimi): AkisDugum | undefined => c.nodes.find(tetikMi);

export function dugumCikislari(d: AkisDugum): Cikis[] {
  const a = d.data.ayar, t = dugumTanimi(d.data.tur);
  const l: Cikis[] = d.data.tur === "dal" ? [...((a.dallar ?? []) as DalAyari[]).map((x, i) => ({ kod: `d${i}`, ad: x.ad || `Dal ${i + 1}` })), { kod: "diger", ad: "Diğer", olumsuz: true }]
    : d.data.tur === "sor" ? [...((a.secenekler ?? []) as string[]).map((x, i) => ({ kod: `s${i}`, ad: x })), ...(Number(a.sureGun) > 0 ? [{ kod: "sureDoldu", ad: "Süre doldu", olumsuz: true }] : [])]
    : d.data.tur === "siniflandir" ? [...((a.siniflar ?? []) as string[]).map((x, i) => ({ kod: `s${i}`, ad: x })), { kod: "diger", ad: "Hiçbiri", olumsuz: true }]
    : (t?.cikislar ?? []).filter((c) => (c.kod !== "sureDoldu" || Number(a.sureGun) > 0) && (c.kod !== "red" || t?.onay === "daima" || a.onay === true)).filter((c) => c.kod !== "red" || a.bekleme !== true);
  return d.data.hata?.sonra === "dal" ? [...l, { kod: "hata", ad: "Hata olursa", olumsuz: true }] : l;
}

/** Düğümün kayda eklediği alanlar. `sil`: önceki alanlar taşınmaz (gruplama ve liste yalnız ortak alanları taşır; emin olunamaz). */
export function dugumAlanlari(d: AkisDugum): Alan[] {
  const a = d.data.ayar, t = dugumTanimi(d.data.tur);
  const l: Alan[] = [...(t?.alanlar ?? [])];
  if (d.data.tur === "olay") l.push(...(olayBul(a.olay)?.alanlar ?? []));
  if (d.data.tur === "yaklasan") l.push(...(TARIH_KONULARI.find((k) => k.kod === a.konu)?.alanlar ?? []));
  if (d.data.tur === "elle") l.push(...((a.girdiler ?? []) as Girdi[]).map((g) => ({ ad: g.ad, etiket: g.etiket || g.ad, tip: g.tip })));
  if (t?.grup === "ai") l.push(...((a.cikanlar ?? []) as Girdi[]).map((g) => ({ ad: g.ad, etiket: g.etiket || g.ad, tip: g.tip })));
  if (d.data.tur === "hesapla") l.push(...((a.alanlar ?? []) as FormulAlani[]).map((f) => ({ ad: f.ad, etiket: f.ad, tip: f.tip as Alan["tip"] })));
  if (d.data.tur === "ozetle") l.push(...((a.toplamlar ?? []) as Toplam[]).map((x) => ({ ad: x.ad, etiket: x.ad, tip: x.islem === "dolu" ? "sayi" as const : "para" as const })));
  // Rapor ve sorgu sütunları denemede öğrenilir
  if (Array.isArray(a.bulunanAlanlar)) l.push(...(a.bulunanAlanlar as Alan[]));
  if (d.data.hata?.sonra === "dal") l.push({ ad: "hataMesaji", etiket: "Hata iletisi", tip: "metin" });
  return l;
}
/** Adıma gelebilecek alanlar (önceki bütün adımların ekledikleri). */
export function gelenAlanlar(c: AkisCizimi, id: string): Alan[] {
  const once = oncekiler(c, id), sira = siralama(c), s = new Map<string, Alan>();
  for (const n of c.nodes.filter((x) => once.has(x.id)).sort((x, y) => (sira?.get(x.id) ?? 0) - (sira?.get(y.id) ?? 0))) for (const a of dugumAlanlari(n)) s.set(a.ad, a);
  return [...s.values()];
}
/** Sütunları çalışınca belli olan adım; “Alanları getir” ile öğrenilir. */
export const sutunlariBilinmez = (tur: string): boolean => tur === "rapor" || tur === "sorgu" || baglantiIslemi(tur)?.acik === true;
/** Sütunları önceden bilinmeyen kaynak (rapor, sorgu) ya da başka akıştan gelen kayıt var; bilinmeyen alan hata değil. */
const acikUcluMu = (c: AkisCizimi, id: string): boolean => {
  const once = oncekiler(c, id);
  return c.nodes.some((n) => once.has(n.id) && (n.data.tur === "elle" || (n.data.tur === "olay" && n.data.ayar.olay === "webhook") || (sutunlariBilinmez(n.data.tur) && !Array.isArray(n.data.ayar.bulunanAlanlar))));
};

export const ayarGorunur = (x: AyarAlani, ayar: Record<string, unknown>, tum: readonly AyarAlani[]): boolean =>
  !x.goster || x.goster.esit.includes(String(ayar[x.goster.ad] ?? tum.find((y) => y.ad === x.goster!.ad)?.varsayilan ?? ""));
export const varsayilanAyar = (tur: string): Record<string, unknown> => Object.fromEntries((dugumTanimi(tur)?.ayarlar ?? []).filter((x) => x.varsayilan !== undefined).map((x) => [x.ad, structuredClone(x.varsayilan)]));

export interface Sorun { dugum: string | null; mesaj: string }

export function akisiDenetle(c: AkisCizimi): Sorun[] {
  const s: Sorun[] = [], ekle = (dugum: string | null, mesaj: string) => { s.push({ dugum, mesaj }); };
  const tetikler = c.nodes.filter(tetikMi);
  if (tetikler.length !== 1) ekle(tetikler[1]?.id ?? null, tetikler.length ? "Bir akışta tek tetikleyici olur." : "Akışın tetikleyicisi yok.");
  const idler = new Set(c.nodes.map((n) => n.id));
  if (idler.size !== c.nodes.length) ekle(null, "Aynı kimlikte iki adım var.");
  const sira = siralama(c);
  if (!sira) ekle(null, "Bağlantılar daire çiziyor; akış geriye dönemez.");
  const ulasilan = new Set<string>(tetikler.slice(0, 1).map((n) => n.id)), kuyruk = [...ulasilan];
  while (kuyruk.length) { const id = kuyruk.pop()!; for (const e of c.edges) if (e.source === id && idler.has(e.target) && !ulasilan.has(e.target)) { ulasilan.add(e.target); kuyruk.push(e.target); } }
  if (c.nodes.length === 1 && tetikler.length === 1) ekle(tetikler[0]!.id, "Tetikleyiciden sonra adım yok.");
  for (const n of c.nodes) {
    const t = dugumTanimi(n.data.tur), a = n.data.ayar ?? {};
    if (!t) { ekle(n.id, `Bilinmeyen adım: ${n.data.tur}`); continue; }
    if (n.data.kapali && t.grup !== "tetik") continue;
    if (!ulasilan.has(n.id)) ekle(n.id, "Adım akışa bağlı değil.");
    const cikislar = new Set(dugumCikislari(n).map((x) => x.kod));
    for (const e of c.edges) if (e.source === n.id && !cikislar.has(cikisKodu(e.sourceHandle))) ekle(n.id, "Artık olmayan bir çıkışa bağlı çizgi var; çizgiyi silin.");
    const alanlar = gelenAlanlar(c, n.id), adlar = new Set(alanlar.map((x) => x.ad)), acik = !sira || acikUcluMu(c, n.id);
    const alanVar = (ad: string, nerede: string) => { if (!acik && !adlar.has(ad)) ekle(n.id, `${nerede}: {${ad}} alanı bu adıma gelmiyor.`); };
    const kosulBak = (k: Kosullar | undefined, nerede: string) => {
      if (!k?.satirlar?.length) return ekle(n.id, `${nerede} boş.`);
      for (const x of k.satirlar) {
        if (!x.alan) { ekle(n.id, `${nerede}: alan seçilmedi.`); continue; }
        alanVar(x.alan, nerede); metindekiAlanlar(x.deger ?? "").forEach((y) => alanVar(y, nerede));
        if (x.op !== "boş" && x.op !== "dolu" && !String(x.deger ?? "").trim()) ekle(n.id, `${nerede}: “${alanlar.find((y) => y.ad === x.alan)?.etiket ?? x.alan}” için değer yazılmadı.`);
      }
    };
    for (const x of t.ayarlar) {
      if (!ayarGorunur(x, a, t.ayarlar)) continue;
      const v = a[x.ad] ?? x.varsayilan;
      const bos = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
      if (x.zorunlu && bos && x.tip !== "kosullar") { ekle(n.id, `${x.etiket} seçilmedi ya da yazılmadı.`); continue; }
      if (x.tip === "kosullar") kosulBak(v as Kosullar, x.etiket);
      else if (bos) continue;
      else if (x.tip === "dallar") (v as DalAyari[]).forEach((d, i) => kosulBak(d.kosullar, d.ad || `Dal ${i + 1}`));
      else if (x.tip === "alan") alanVar(String(v), x.etiket);
      else if (x.tip === "alanListe") (v as string[]).forEach((y) => alanVar(y, x.etiket));
      else if (x.tip === "metin" || x.tip === "uzun") {
        const bak = n.data.tur === "onay" || n.data.tur === "sor" || t.grup === "eylem" || t.grup === "ai" || n.data.tur === "liste" || n.data.tur === "dur" || baglantiIslemi(n.data.tur) !== undefined;
        if (bak) metindekiAlanlar(String(v)).forEach((y) => alanVar(y, x.etiket));
      } else if (x.tip === "sayi" && !Number.isFinite(Number(v))) ekle(n.id, `${x.etiket}: sayı yazın.`);
      else if (x.tip === "saat" && !saatGecerli(v)) ekle(n.id, `${x.etiket}: 09:00 gibi yazın.`);
      else if (x.tip === "toplamlar") for (const y of v as Toplam[]) { if (!ALAN_ADI.test(y.ad ?? "")) ekle(n.id, "Hesap için yeni alan adı yazın (boşluksuz)."); if (!y.alan) ekle(n.id, "Hesaplanacak alan seçilmedi."); else alanVar(y.alan, x.etiket); }
      else if (x.tip === "girdiler") { for (const y of v as Girdi[]) if (!ALAN_ADI.test(y.ad ?? "")) ekle(n.id, `Bilgi adı geçersiz: ${y.ad || "boş"} (boşluksuz yazın).`); }
      else if (x.tip === "secenekler" && (v as string[]).some((y) => !y.trim())) ekle(n.id, "Boş seçenek var.");
      else if (x.tip === "formuller") {
        const bilinen = new Set(adlar);
        for (const f of v as FormulAlani[]) {
          if (!ALAN_ADI.test(f.ad ?? "")) { ekle(n.id, `Alan adı geçersiz: ${f.ad || "boş"} (boşluksuz yazın).`); continue; }
          try { for (const y of formulAlanlari(f.formul ?? "")) if (!acik && !bilinen.has(y)) ekle(n.id, `${f.ad}: {${y}} alanı bu adıma gelmiyor.`); } catch (e) { ekle(n.id, `${f.ad}: ${(e as Error).message}`); }
          bilinen.add(f.ad);
        }
      }
    }
    if (n.data.tur === "zaman") { const z = zamanSorunu({ ...varsayilanAyar("zaman"), ...a }); if (z) ekle(n.id, z); }
    if (n.data.tur === "olay" && a.olay && !olayBul(a.olay)) ekle(n.id, "Olay tanınmıyor.");
    if (n.data.tur === "bekle" && a.bicim === "tarih" && !a.alan) ekle(n.id, "Beklenecek tarih alanı seçilmedi.");
    if (n.data.tur === "eposta" && a.kime === "adres" && !/^(\s*[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+\s*[,;]?)+$/.test(String(a.adres ?? "")) && !metindekiAlanlar(String(a.adres ?? "")).length) ekle(n.id, "E-posta adresi yazılmadı ya da geçersiz.");
    if ((t.kisi || (n.data.tur === "eposta" && (a.kime ?? "personel") === "personel") || (a.kimin ?? (t.ayarlar.some((x) => x.ad === "kimin") ? "kayit" : "")) === "kayit") && !acik && !adlar.has("personelId")) ekle(n.id, "Bu adım kayıtta personel ister; önce personel getiren bir adım gerekir.");
  }
  return s.filter((x, i) => s.findIndex((y) => y.dugum === x.dugum && y.mesaj === x.mesaj) === i);
}

/** Akışın çalışması için sahibinde olması gereken izinler. */
export function gerekenIzinler(c: AkisCizimi): string[] {
  const s = new Set<string>();
  for (const n of c.nodes) {
    if (n.data.kapali) continue;
    const t = dugumTanimi(n.data.tur), a = n.data.ayar;
    // Onaylı adım onaylayanın yetkisiyle yapılır
    if (!(t?.onay === "daima" || a.onay === true)) t?.izin?.forEach((i) => s.add(i));
    if (n.data.tur === "olay") olayBul(a.olay)?.izin.forEach((i) => s.add(i));
    if (n.data.tur === "yaklasan") TARIH_KONULARI.find((k) => k.kod === a.konu)?.izin.forEach((i) => s.add(i));
  }
  return [...s];
}

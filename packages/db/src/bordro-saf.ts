/**
 * Bordro hesabının sürücüden bağımsız (saf) yardımcıları. Hem SQLite yolu (bordro.ts) hem PostgreSQL sunucu yolu
 * (apps/server) aynı kodu kullanır: iki yol aynı kuruşu verir.
 */
import { D, type BordroGirdi, type BordroSonuc, type Odeme } from "@bordro/motor";
import { tatilMi } from "./tatil.js";
import type { PuantajGirdi, TekrarDegeri } from "./tipler.js";

export const iki = (n: number) => String(n).padStart(2, "0");

export const ayAraligi = (yil: number, ay: number) => {
  const gun = new Date(yil, ay, 0).getDate();
  return { bas: `${yil}-${iki(ay)}-01`, son: `${yil}-${iki(ay)}-${iki(gun)}` };
};

/** Varsayılan prim günü: tam ay 30; ay içinde giriş/çıkışta fiilî gün sayısı (en çok 30). */
export function varsayilanPrimGunu(iseGiris: string, istenCikis: string | null, yil: number, ay: number): number {
  const { bas, son } = ayAraligi(yil, ay);
  const ilk = iseGiris > bas ? iseGiris : bas;
  const cikis = istenCikis?.slice(0, 10) ?? null;
  const sonGun = cikis && cikis < son ? cikis : son;
  if (ilk > sonGun) return 0;
  if (ilk === bas && sonGun === son) return 30;
  return Math.min(30, Number(sonGun.slice(8, 10)) - Number(ilk.slice(8, 10)) + 1);
}

/**
 * Kayıtlı bordro sonucunun işveren maliyeti, saklanan kalemlerden yeniden toplanır: motor 24.12.2026'ya kadar işveren
 * işsizliğini ve SGK istisnasını maliyete katmıyordu; o tarihten önce kilitlenen aylar da doğru görünsün (kayıt değişmez).
 */
export function maliyetiTazele<T extends Record<string, unknown> | null>(sonuc: T): T {
  if (!sonuc || sonuc.brutToplam == null || sonuc.isverenSgk == null) return sonuc;
  const al = (ad: string) => D(String(sonuc[ad] ?? "0"));
  return { ...sonuc, toplamMaliyet: al("brutToplam").plus(al("isverenSgk")).plus(al("isverenIssizlik")).minus(al("isverenIstisna")).toString() };
}

export const bosPuantaj = (primGunu: number): PuantajGirdi => ({
  primGunu, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, primGunuElle: false, avansElle: false, elleTekrar: [],
});

function istisnaGunuDogrula(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 31) throw new Error("İstisna günü 0–31 arası tam sayı olmalı");
  return n;
}

/**
 * Yemek/yol istisnası için çalışılan gün varsayılanı: ay içinde (giriş–çıkış arası) hafta içi, resmî/dinî
 * tatil olmayan günler, eksik gün (varsayılan prim günü − prim günü) kadar azaltılır. AÇIK: Cumartesi
 * çalışan işyerleri ve vardiya; puantajda "istisnaGunu" ile elle girilebilir.
 */
export function isGunu(p: { ise_giris: string; isten_cikis: string | null }, yil: number, ay: number, primGunu: number): number {
  const { bas, son } = ayAraligi(yil, ay);
  const ilk = p.ise_giris > bas ? p.ise_giris : bas;
  const cikis = p.isten_cikis?.slice(0, 10) ?? null;
  const sonGun = cikis && cikis < son ? cikis : son;
  let n = 0;
  for (let g = Number(ilk.slice(8, 10)); ilk <= sonGun && g <= Number(sonGun.slice(8, 10)); g++) {
    const t = `${yil}-${iki(ay)}-${iki(g)}`;
    const hg = new Date(yil, ay - 1, g).getDay();
    if (hg !== 0 && hg !== 6 && !tatilMi(t)) n++;
  }
  const eksik = Math.max(0, varsayilanPrimGunu(p.ise_giris, p.isten_cikis, yil, ay) - primGunu);
  return Math.max(0, n - eksik);
}

export function puantajDogrula(p: PuantajGirdi): PuantajGirdi {
  const gun = Number(p.primGunu);
  if (!Number.isInteger(gun) || gun < 0 || gun > 30) throw new Error("Prim günü 0–30 arası tam sayı olmalı");
  const saat = (s: string, ad: string) => {
    const t = String(s ?? "0").trim() || "0";
    if (!/^\d+(\.\d+)?$/.test(t)) throw new Error(`${ad} geçersiz: ${s}`);
    return t;
  };
  const tutarlar = (r: Record<string, number> | undefined, ne: string) => {
    const o: Record<string, number> = {};
    for (const [k, v] of Object.entries(r ?? {})) {
      if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${ne} "${k}" geçersiz tutar`);
      if (v) o[k] = v;
    }
    return o;
  };
  return {
    primGunu: gun, fm1Saat: saat(p.fm1Saat, "F.Mesai 1 saati"), fm2Saat: saat(p.fm2Saat, "F.Mesai 2 saati"),
    odemeler: tutarlar(p.odemeler, "Ödeme"), kesintiler: tutarlar(p.kesintiler, "Kesinti"),
    ...(p.primGunuElle === undefined ? {} : { primGunuElle: !!p.primGunuElle }),
    ...(p.avansElle === undefined ? {} : { avansElle: !!p.avansElle }),
    ...(p.besElle === undefined ? {} : { besElle: !!p.besElle }),
    ...(p.icraElle === undefined ? {} : { icraElle: !!p.icraElle }),
    ...(p.cikisElle === undefined ? {} : { cikisElle: !!p.cikisElle }),
    ...(p.istisnaGunu == null || (p.istisnaGunu as unknown) === "" ? {} : { istisnaGunu: istisnaGunuDogrula(p.istisnaGunu) }),
    ...(Array.isArray(p.elleTekrar) ? { elleTekrar: p.elleTekrar.map(String) } : {}),
    ...ozelUcret(p),
  };
}

/** Bu aya özel ücret: ikisi birlikte; boş/0 = kart ücreti. */
function ozelUcret(p: PuantajGirdi): Pick<PuantajGirdi, "ucretKurus" | "ucretSekli"> {
  if (p.ucretKurus == null || (p.ucretKurus as unknown) === "" || Number(p.ucretKurus) === 0) return {};
  const k = Number(p.ucretKurus);
  if (!Number.isSafeInteger(k) || k < 0) throw new Error("Bu aya özel ücret geçersiz");
  const sekil = p.ucretSekli ?? "AYLIK";
  if (sekil !== "AYLIK" && sekil !== "GÜNLÜK") throw new Error("Ücret şekli AYLIK ya da GÜNLÜK olmalı");
  return { ucretKurus: k, ucretSekli: sekil };
}


/**
 * Tanım satırlarını birleştirir (saf): `satirlar` = geçerli genel + firma tanımları (firmaya özel sonra gelir),
 * `erkenler` = sistem adı olup dönemde karşılığı bulunmayan tanımların en erken başlangıçlı kayıtları için tüm satırlar.
 */
export function tanimlariBirlestir<T extends { ad: string }>(
  satirlar: T[], sistemAdlari: Set<string>, erkenler: Array<T & { baslangic: string }>,
): Map<string, T> {
  const m = new Map<string, T>();
  for (const s of satirlar) m.set(s.ad, s);
  const zatenVar = new Set(m.keys());
  const enErkenBaslangic = new Map<string, string>();
  for (const s of erkenler) {
    if (!sistemAdlari.has(s.ad) || zatenVar.has(s.ad)) continue;
    const ilk = enErkenBaslangic.get(s.ad);
    if (ilk === undefined) {
      enErkenBaslangic.set(s.ad, s.baslangic);
      m.set(s.ad, s);
    } else if (s.baslangic === ilk) {
      m.set(s.ad, s);
    }
  }
  return new Map([...m.entries()].sort(([, a], [, b]) => (Number((a as { sira?: number }).sira ?? 100) - Number((b as { sira?: number }).sira ?? 100)) || a.ad.localeCompare(b.ad, "tr")));
}

/** Kendi otomasyonu olan kesintiler tekrar kapsamı dışında. */
export const TEKRAR_DISI = new Set(["k:AVANS KESİNTİSİ", "k:BES KESİNTİSİ"]);

interface TekrarTanim { ad: string; tekrar: number }

/** Tekrarlanan tanımların anahtarları ("o:AD" / "k:AD"). */
export function tekrarAnahtarlari(o: Map<string, TekrarTanim>, k: Map<string, TekrarTanim>): string[] {
  return [
    ...[...o.values()].filter((t) => t.tekrar === 1).map((t) => `o:${t.ad}`),
    ...[...k.values()].filter((t) => t.tekrar === 1).map((t) => `k:${t.ad}`),
  ].filter((a) => !TEKRAR_DISI.has(a));
}

/** Önceki kayıtlı ayın puantajından tekrar değerleri. */
export function tekrarDegerleriCikar(anahtarlar: string[], pu: PuantajGirdi, donem: string): Record<string, TekrarDegeri> {
  const sonuc: Record<string, TekrarDegeri> = {};
  for (const k of anahtarlar) {
    const kurus = (k.startsWith("o:") ? pu.odemeler : pu.kesintiler)[k.slice(2)];
    if (kurus) sonuc[k] = { kurus, donem };
  }
  return sonuc;
}

/** Elle girilmeyen tekrar kalemlerini önceki ay değerleriyle doldurur (saf; girdileri değiştirmez). */
export function tekrarUygula(
  puantaj: PuantajGirdi, o: Map<string, TekrarTanim>, k: Map<string, TekrarTanim>, tekrar: Record<string, TekrarDegeri>,
  odemeler: Record<string, number>, kesintiler: Record<string, number>,
): { elleTekrar: string[] } {
  const tekrarAnahtari = (a: string) => {
    const t = a.startsWith("o:") ? o.get(a.slice(2)) : k.get(a.slice(2));
    return t?.tekrar === 1 && !TEKRAR_DISI.has(a);
  };
  const elleTekrar = new Set(puantaj.elleTekrar
    ?? [...Object.keys(puantaj.odemeler).map((a) => `o:${a}`), ...Object.keys(puantaj.kesintiler).map((a) => `k:${a}`)].filter(tekrarAnahtari));
  const tumTekrar = new Set([...[...o.keys()].map((a) => `o:${a}`), ...[...k.keys()].map((a) => `k:${a}`)].filter(tekrarAnahtari));
  for (const a of tumTekrar) {
    if (elleTekrar.has(a)) continue;
    const hedef = a.startsWith("o:") ? odemeler : kesintiler;
    const v = tekrar[a]?.kurus;
    if (v) hedef[a.slice(2)] = v;
    else delete hedef[a.slice(2)];
  }
  return { elleTekrar: [...elleTekrar].filter((a) => tumTekrar.has(a)).sort() };
}

/**
 * Otomatik BES (OKS) işveren eşiği — 4632 sayılı Kanun Ek Madde 2 ve OKS Yönetmeliği.
 * 1.1.2019 itibarıyla tüm SGK şubelerinde toplam 5 ve üzeri sigortalı çalışanı olan işverenler kapsamdadır.
 * Bir kez kapsama giren işveren sonradan 5'in altına düşse de yükümlülüğü sürer ('DAHIL').
 * İlk kez 5'e ulaşan işveren ertesi takvim yılının başından itibaren kapsama girer; o tarihe kadar 'HARIC' seçilebilir.
 * AÇIK: SGK dışı (grup = 'YÖNETİM') çalışanlar 5510 4/1-a sigortalısı sayılmadığından çalışan sayısına katılmaz;
 * emekli (SGDP) ve 45 yaş üstü çalışanlar işverenin çalışan sayısına dahildir.
 */
export const BES_FIRMA_ESIK = 5;
export type OtomatikBesKapsam = "OTOMATIK" | "DAHIL" | "HARIC";

export function firmaBesKapsamindaMi(kapsam: OtomatikBesKapsam, sigortaliSayisi: number): boolean {
  if (kapsam === "DAHIL") return true;
  if (kapsam === "HARIC") return false;
  return sigortaliSayisi >= BES_FIRMA_ESIK;
}

/** İstihdam dönemi (kart ya da geçmiş kaydı): [bas, son] ayına düşen tüm dönemler, girişe göre sıralı (çift bordro için). */
export interface IstihdamDonemiSaf { ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null }
export function aydakiDonemler<K extends IstihdamDonemiSaf, G extends IstihdamDonemiSaf>(
  kart: K, gecmis: ReadonlyArray<G> | undefined, bas: string, son: string,
): Array<K | G> {
  const ortusur = (d: IstihdamDonemiSaf) => d.ise_giris <= son && (d.isten_cikis === null || d.isten_cikis >= bas);
  const l: Array<K | G> = (gecmis ?? []).filter(ortusur);
  if (ortusur(kart)) l.push(kart);
  return l.sort((a, b) => a.ise_giris.localeCompare(b.ise_giris));
}

export const IHBAR_TAZMINATI = "İHBAR TAZMİNATI";
/** Çıkış kaydından ücret bordrosuna gelebilen ödemeler. */
export const CIKIS_ODEMELERI: ReadonlyArray<string> = [IHBAR_TAZMINATI, "YILLIK İZİN ÜCRETİ", "YILLIK İZİN ÜCRETİ (BRÜT)"];

/** Çıkış kaydının tutarları (kuruş). İhbar Tazminat Bordrosu'na aittir; `ihbar_bordroya_yaz` yalnız istisnadır. */
export interface CikisTutarlari { ihbar_kurus: number; izin_kurus: number; izin_tanimi: string | null; ihbar_bordroya_yaz: boolean | number }

/** Çıkış kaydının ücret bordrosuna verdiği ödemeler: izin ücreti her zaman, ihbar yalnız istisna seçildiyse. */
export function cikisOdemeleri(k: CikisTutarlari | null | undefined): Record<string, number> {
  const r: Record<string, number> = {};
  if (k?.ihbar_bordroya_yaz && Number(k.ihbar_kurus)) r[IHBAR_TAZMINATI] = Number(k.ihbar_kurus);
  if (k?.izin_tanimi && Number(k.izin_kurus)) r[k.izin_tanimi] = Number(k.izin_kurus);
  return r;
}

/** Tazminat Bordrosu'na giden ihbar (kuruş). */
export const tazminatIhbari = (k: CikisTutarlari | null | undefined): number => (k && !k.ihbar_bordroya_yaz ? Number(k.ihbar_kurus) : 0);

/** Çıkış kaydı ve ait olduğu dönem: kartın dönemiyse `istihdam_id` null, yeniden işe girişte arşivlendiyse o dönemin id'si. */
export interface DonemCikisi extends CikisTutarlari { istihdam_id: number | null; cikis_tarihi: string }

/**
 * Bir bordro satırının çıkış kaydı. `kayitlar`: kişinin o aydaki çıkışları. Yeniden işe giriş çıkış kaydını
 * dönem geçmişine taşır; aynı ayda dönülürse eski dönemin satırına, sonraki ayda dönülürse o ayın tek satırına (çıkış tarihiyle) bağlanır.
 */
export function donemCikisi(kayitlar: ReadonlyArray<DonemCikisi> | undefined, istihdamId: number | null, istenCikis: string | null): DonemCikisi | null {
  const l = kayitlar ?? [];
  return (istihdamId !== null ? l.find((x) => x.istihdam_id != null && Number(x.istihdam_id) === istihdamId)
    : l.find((x) => x.istihdam_id == null) ?? l.find((x) => x.cikis_tarihi.slice(0, 10) === istenCikis)) ?? null;
}

/** Satırın çıkış ödemeleri (izin ücreti, istisna ihbar). Arşivdeki çıkışta satır kayıtlıysa tutarlar zaten satırdadır; elle düzeltme ezilmez. */
export const donemCikisOdemeleri = (k: DonemCikisi | null, kayitli: boolean): Record<string, number> | null =>
  (k && (k.istihdam_id == null || !kayitli) ? cikisOdemeleri(k) : null);

/** Çıkış kaydının bordro satırı (`donemCikisi` ile aynı bağ). */
export const cikisSatiri = <T extends { personelId: number; istihdamId: number | null }>(satirlar: ReadonlyArray<T>, personelId: number, istihdamId: number | null): T | undefined =>
  (istihdamId == null ? undefined : satirlar.find((x) => x.personelId === personelId && x.istihdamId === Number(istihdamId)))
  ?? satirlar.find((x) => x.personelId === personelId && x.istihdamId === null);

/**
 * Çıkış kaydı değişince (`eski` → `yeni`; geri almada `yeni` null) kayıtlı satırdaki çıkış ödemelerini eşitler (saf); değişecek bir şey yoksa null.
 * - Satır otomatikse çıkış ödemeleri satırdan kalkar; hesap onları yeni kayıttan alır.
 * - Elle yazılan ya da silinen tutar (kayıttan farklı) korunur. Üç durumda kayıt geçerli olur: kayıttaki tutar değiştiyse,
 *   ihbar Tazminat Bordrosu'na gidiyorsa (ücret bordrosunda kalamaz), istisna yeniden seçildiyse (`ihbarYenile`).
 */
export function cikisSatiriniEsitle(p: PuantajGirdi, eski: CikisTutarlari | null, yeni: CikisTutarlari | null, ihbarYenile = false): PuantajGirdi | null {
  const once = cikisOdemeleri(eski), sonra = cikisOdemeleri(yeni);
  const elle = new Map<string, number>();
  if (p.cikisElle) {
    for (const ad of CIKIS_ODEMELERI) {
      const v = p.odemeler[ad] ?? 0, o = once[ad] ?? 0, s = sonra[ad] ?? 0;
      if (v === o || (!yeni && !v) || (s > 0 && s !== o)) continue;
      if (ad === IHBAR_TAZMINATI && yeni && (!yeni.ihbar_bordroya_yaz || ihbarYenile)) continue;
      elle.set(ad, v);
    }
  }
  const odemeler = Object.fromEntries(Object.entries(p.odemeler).filter(([ad]) => !CIKIS_ODEMELERI.includes(ad)));
  if (elle.size) {
    Object.assign(odemeler, sonra);
    for (const [ad, v] of elle) if (v) odemeler[ad] = v; else delete odemeler[ad];
  }
  const cikisElle = elle.size > 0;
  const adlar = new Set([...Object.keys(odemeler), ...Object.keys(p.odemeler)]);
  if (!!p.cikisElle === cikisElle && [...adlar].every((ad) => (odemeler[ad] ?? 0) === (p.odemeler[ad] ?? 0))) return null;
  return { ...p, odemeler, cikisElle };
}

/** Tazminat Bordrosu'ndaki ihbarın vergileri; bordro satırının `sonuc.tazminat` alanında saklanır ve ayla birlikte kilitlenir. */
export interface TazminatSonucu { ihbarBrut: string; gvMatrahi: string; gelirVergisi: string; asgariIstisna: string; odenecekGv: string; damga: string; net: string }
export type TazminatliSonuc = BordroSonuc & { tazminat?: TazminatSonucu };

/**
 * İhbarın gelir ve damga vergisi: ay ihbarla birlikte bir kez daha hesaplanır, aradaki fark ihbarındır. Böylece vergi, ihbar ücret
 * bordrosundaymış gibi aynı kümülatif matrah ve dilimle çıkar; ücret bordrosunun kendisi değişmez, yalnız sonraki aya devreden matrah
 * ihbarı içerir. Kullanılmamış asgari ücret istisnası ihbara da uygulanır (önceki davranışla aynı; AÇIK).
 */
export function tazminatEkle(girdi: BordroGirdi, sonuc: BordroSonuc, ihbar: Odeme, hesap: (g: BordroGirdi) => BordroSonuc): TazminatliSonuc {
  const t = hesap({ ...girdi, odemeler: [...(girdi.odemeler ?? []), { ...ihbar, sgkLi: false, sgkDevirUygun: false }] });
  const fark = (ad: "brutToplam" | "gvMatrahi" | "gelirVergisi" | "asgariIstisna" | "odenecekGv" | "damga" | "netOdenecek") => t[ad].minus(sonuc[ad]).toFixed(2);
  return {
    ...sonuc, devirMatrahSonra: t.devirMatrahSonra,
    tazminat: {
      ihbarBrut: fark("brutToplam"), gvMatrahi: fark("gvMatrahi"), gelirVergisi: fark("gelirVergisi"), asgariIstisna: fark("asgariIstisna"),
      odenecekGv: fark("odenecekGv"), damga: fark("damga"), net: fark("netOdenecek"),
    },
  };
}

/** Saklanan bordro sonucundaki ihbar tazminatı (Tazminat Bordrosu); yoksa null. */
export const tazminatSonucu = (sonuc: unknown): TazminatSonucu | null => (sonuc as { tazminat?: TazminatSonucu } | null | undefined)?.tazminat ?? null;

/** Muhtasar için: ücret bordrosu sonucu + Tazminat Bordrosu'ndaki ihbar (brüt ve vergiler; net ve SGK ücret bordrosununkidir). */
export function vergiyeEsasSonuc<T>(sonuc: T): T {
  const t = tazminatSonucu(sonuc);
  if (!t) return sonuc;
  const s = sonuc as Record<string, unknown>;
  const topla = (ad: string, ek: string) => D(String(s[ad] ?? "0")).plus(ek).toString();
  return {
    ...sonuc, brutToplam: topla("brutToplam", t.ihbarBrut), gvMatrahi: topla("gvMatrahi", t.gvMatrahi), gelirVergisi: topla("gelirVergisi", t.gelirVergisi),
    asgariIstisna: topla("asgariIstisna", t.asgariIstisna), odenecekGv: topla("odenecekGv", t.odenecekGv), damga: topla("damga", t.damga),
  };
}

/** Finans ödemesinin adı. */
export const tazminatOdemeAdi = (kidem: number, ihbar: number): string => (kidem > 0 && ihbar > 0 ? "Kıdem ve İhbar Tazminatı" : ihbar > 0 ? "İhbar Tazminatı" : "Kıdem Tazminatı");

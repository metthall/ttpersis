/**
 * PDKS dosyası içe aktarma kanalları (`pdks:dosyaOku`, `pdks:oku`, `pdks:onizle`, `pdks:uygula`, `pdks:aktarimSil`).
 * Dosyayı Python işçisi okur (aynı `pdks.dosyaOku` / `pdks.oku`); dosya tarayıcıdan `POST /api/yukle?amac=pdks` ile yüklenir ve
 * kanallara `yukleme:<kimlik>` olarak verilir. Okunan sayfa bellekte (kullanıcı başına en çok 3, 1 saat) tutulur; veritabanına yalnız
 * `pdks:uygula` yazar. Ham basım değişmez; yeniden aktarımda yalnız farklı gelen gün yeni satır açar.
 * Lokasyon çözümleme, "Lokasyon İsmiyle Eşleştirerek Al" (`lokasyonKaynakId`), aylık dosyanın sabit kadro lokasyonunun kartlara taşınması (`pdks_ay_kadro`) ve
 * kadro önerileri masaüstüyle aynı kurallardır (pdks-lokasyon.ts; eşitlik testi: pdks-esitlik.pg.test.ts).
 * AÇIK: aktarım öncesi otomatik yedek (sunucunun zamanlanmış yedeği esas).
 */
import { type Havuz, type Istemci, islem } from "@bordro/db-pg";
import type { PdksBicim, PdksKadroOnerisi, PdksSablon, PdksExcelDosyaOzeti, PdksKayit, PdksOkumaSecenegi, PdksOnizleme, PdksSonuc, PdksVeri } from "@bordro/db/tipler";
import { sade } from "@bordro/db/ice-alanlar";
import { z } from "zod";
import { pdksSablonExcel } from "./sablon-excel.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, type Kimlik } from "../kimlik.js";
import { geciciDosya } from "../rotalar/yukleme.js";
import { kadroTasiYaz } from "./kadro.js";
import { adAnahtari, firmalaraDagit, grupAnahtari } from "./pdks-dagitim.js";
import { adHaritasi, eslesmeyenTopla, hariciAdlar, kodHaritasi, lokasyonCoz, type CozulmusLokasyon, type LokTemel } from "./pdks-lokasyon.js";
import type { Ctx } from "../sunucu.js";

const dogrula = <T>(s: z.ZodType<T>, v: unknown): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", `Geçersiz girdi: ${r.error.issues[0]?.path.join(".") || "?"} ${r.error.issues[0]?.message ?? ""}`.trim());
  return r.data;
};
const id = z.number().int().positive();

/** `yukleme:<kimlik>` → yüklenen dosya kimliği. */
export function yuklemeKimligi(arg: unknown): number {
  const m = typeof arg === "string" ? /^yukleme:(\d+)$/.exec(arg) : null;
  if (!m) throw new HttpHatasi(422, "gecersiz-girdi", "Önce dosyayı seçin (tarayıcıdan yükleme gerekir)");
  return Number(m[1]);
}

/* ---- Bellekte tutulan okunmuş sayfalar ---- */
const SAKLAMA_MS = 3_600_000;
interface Saklanan { veri: PdksVeri; lokasyonKaynakId: number | null; zaman: number }
const veriler = new Map<string, Saklanan>();
const anahtarla = (kullaniciId: number, anahtar: string) => `${kullaniciId}|${anahtar}`;
function sakla(kullaniciId: number, anahtar: string, veri: PdksVeri, lokasyonKaynakId: number | null): void {
  const simdi = Date.now();
  for (const [k, v] of veriler) if (simdi - v.zaman > SAKLAMA_MS) veriler.delete(k);
  veriler.delete(anahtarla(kullaniciId, anahtar));
  veriler.set(anahtarla(kullaniciId, anahtar), { veri, lokasyonKaynakId, zaman: simdi });
  const benim = [...veriler.keys()].filter((k) => k.startsWith(`${kullaniciId}|`));
  while (benim.length > 3) veriler.delete(benim.shift()!);
}
function getir(kullaniciId: number, anahtar: string): Saklanan {
  const v = veriler.get(anahtarla(kullaniciId, anahtar));
  if (!v || Date.now() - v.zaman > SAKLAMA_MS) throw new HttpHatasi(409, "dosya-yeniden-okunmali", "Dosya yeniden okunmalı (süre doldu ya da sunucu yeniden başladı).");
  return v;
}

/* ---- Lokasyon çözümleme (ortak katalog; kullanıcının erişebildiği firmalar) ---- */
interface LokBag { loklar: Map<string, LokTemel>; harici: Map<string, LokTemel> | null; adH: Map<string, LokTemel | null> | null }
async function lokasyonBagla(q: Havuz | Istemci, kim: Kimlik, lokasyonKaynakId: number | null): Promise<LokBag> {
  const liste = (await q.query<LokTemel>("SELECT id, firma_id, kod, ad FROM lokasyon ORDER BY id")).rows
    .map((l) => ({ id: Number(l.id), firma_id: Number(l.firma_id), kod: l.kod, ad: l.ad }))
    .filter((l) => kim.tumFirmalar || firmaErisimi(kim, l.firma_id));
  const loklar = kodHaritasi(liste);
  let harici: Map<string, LokTemel> | null = null;
  if (lokasyonKaynakId) {
    harici = new Map();
    for (const r of (await q.query<LokTemel & { harici_ad: string }>(
      `SELECT l.id, l.firma_id, l.kod, l.ad, e.harici_ad FROM lokasyon_eslesme e JOIN lokasyon l ON l.id = e.lokasyon_id WHERE e.kaynak_id = $1 ORDER BY e.id`, [lokasyonKaynakId])).rows) {
      if (!kim.tumFirmalar && !firmaErisimi(kim, Number(r.firma_id))) continue;
      for (const a of hariciAdlar(r.harici_ad).map(sade)) if (a && !harici.has(a)) harici.set(a, { id: Number(r.id), firma_id: Number(r.firma_id), kod: r.kod, ad: r.ad });
    }
  }
  return { loklar, harici, adH: harici ? adHaritasi(loklar) : null };
}

interface Basim { kisi_id: number; tarih: string; giris: string | null; cikis: string | null; kod: string | null; lokasyon: string | null; lokasyon_kod: string | null; lokasyon_id: number | null }
const ayniGun = (a: Basim, k: PdksKayit, lok: CozulmusLokasyon) =>
  a.giris === k.giris && a.cikis === k.cikis && a.kod === k.kod
  && a.lokasyon === (lok.lokasyonAd ?? k.lokasyon) && a.lokasyon_kod === lok.lokasyonKod && (a.lokasyon_id === null ? null : Number(a.lokasyon_id)) === lok.lokasyonId;

async function mevcutDurum(q: Havuz | Istemci, firmaId: number, kayitlar: PdksKayit[], lb: LokBag) {
  if (!kayitlar.length) throw new HttpHatasi(422, "gecersiz-girdi", "Sayfada aktarılacak kişi-gün yok");
  let bas = kayitlar[0]!.tarih, son = bas;
  for (const k of kayitlar) { if (k.tarih < bas) bas = k.tarih; if (k.tarih > son) son = k.tarih; }
  const kisiler = new Map((await q.query<{ id: number; sicil: string; personel_id: number | null }>("SELECT id, sicil, personel_id FROM pdks_kisi WHERE firma_id = $1", [firmaId])).rows
    .map((k) => [k.sicil, { id: Number(k.id), sicil: k.sicil, personel_id: k.personel_id === null ? null : Number(k.personel_id) }]));
  const gunler = new Map((await q.query<Basim>(
    `SELECT b.kisi_id, b.tarih, b.giris, b.cikis, b.kod, b.lokasyon, b.lokasyon_kod, b.lokasyon_id FROM pdks_basim b JOIN pdks_kisi k ON k.id = b.kisi_id
      WHERE k.firma_id = $1 AND b.tarih BETWEEN $2 AND $3 AND b.id = (SELECT max(x.id) FROM pdks_basim x WHERE x.kisi_id = b.kisi_id AND x.tarih = b.tarih)`, [firmaId, bas, son])).rows
    .map((g) => [`${g.kisi_id}|${g.tarih}`, g]));
  const durum = (k: PdksKayit): "yeni" | "degisen" | "ayni" => {
    const kisi = kisiler.get(k.sicil);
    const eski = kisi && gunler.get(`${kisi.id}|${k.tarih}`);
    return !eski ? "yeni" : ayniGun(eski, k, lokasyonCoz(lb.loklar, k, lb.harici, lb.adH)) ? "ayni" : "degisen";
  };
  return { bas, son, kisiler, durum };
}

/** Aylık dosyanın sabit kadro lokasyonu (günlük mağazadan ayrı). Önizleme ve yazma aynı kararı kullanır. */
async function kadroPlani(q: Havuz | Istemci, firmaId: number, veri: PdksVeri, tarih: string, lb: LokBag) {
  const yerler = new Map<string, CozulmusLokasyon>();
  const aktarilacak = new Map<string, CozulmusLokasyon>();
  const eslesmeyen = new Set<string>();
  let kayitGerekli = false;
  const kartlar = new Map((await q.query<{ id: number; lokasyon_id: number | null; son: string | null }>(
    `SELECT p.id, p.lokasyon_id, (SELECT to_char(MAX(h.tarih),'YYYY-MM-DD') FROM personel_gecmis h WHERE h.personel_id = p.id AND h.tur = 'LOKASYON') AS son FROM personel p WHERE p.firma_id = $1`, [firmaId])).rows
    .map((p) => [Number(p.id), { id: Number(p.id), lokasyon_id: p.lokasyon_id === null ? null : Number(p.lokasyon_id), son: p.son }]));
  if (veri.bicim === "AYLIK") {
    const adlar = adHaritasi(lb.loklar);
    const sonKayit = new Map((await q.query<{ sicil: string; tarih: string; lokasyon_id: number | null; lokasyon: string }>(
      `SELECT k.sicil, to_char(a.tarih,'YYYY-MM-DD') AS tarih, a.lokasyon_id, a.lokasyon FROM pdks_ay_kadro a JOIN pdks_kisi k ON k.id = a.kisi_id
        WHERE k.firma_id = $1 ORDER BY a.tarih, a.aktarim_id`, [firmaId])).rows.map((a) => [a.sicil, a]));
    const gorulen = new Map<string, string>();
    const isimler = lb.harici ?? new Map<string, LokTemel>();
    for (const k of veri.kayitlar) {
      const ad = k.kadroLokasyon?.trim() || null;
      const kod = k.kadroLokasyonKod?.trim() || null;
      if (!ad && !kod) continue;
      const anahtar = JSON.stringify([ad, kod]);
      if (gorulen.get(k.sicil) === anahtar) continue;
      if (gorulen.has(k.sicil)) throw new HttpHatasi(422, "gecersiz-girdi", `Sicil ${k.sicil} için farklı kadro lokasyonları var. Dosyayı kontrol edin.`);
      gorulen.set(k.sicil, anahtar);
      const c = lokasyonCoz(lb.loklar, { ...k, lokasyon: ad, lokasyonKod: kod }, isimler, adlar);
      yerler.set(k.sicil, c);
      if (c.lokasyonId === null) eslesmeyen.add(c.eslesmeyenKod ?? ad ?? kod!);
      const eski = sonKayit.get(k.sicil);
      if (eski && eski.tarih > tarih) continue;
      if (!eski || eski.tarih !== tarih || (eski.lokasyon_id === null ? null : Number(eski.lokasyon_id)) !== c.lokasyonId || eski.lokasyon !== (c.lokasyonAd ?? c.lokasyonKod)) kayitGerekli = true;
      aktarilacak.set(k.sicil, c);
    }
  }
  const degisimler = (kisiler: Map<string, number>) => {
    const hedefler = new Map<number, number>();
    for (const [sicil, pid] of kisiler) {
      const kart = kartlar.get(pid);
      const hedef = aktarilacak.get(sicil)?.lokasyonId;
      if (kart && hedef && kart.lokasyon_id !== hedef && (!kart.son || tarih >= kart.son)) hedefler.set(pid, hedef);
    }
    return hedefler;
  };
  return { yerler, aktarilacak, kartlar, degisimler, kayitGerekli, eslesmeyen: [...eslesmeyen] };
}

const KADRO_ONERI_GUN_ESIGI = 16;
async function kadroOnerileriHesapla(q: Havuz | Istemci, firmaId: number, kayitlar: PdksKayit[], sicildenPersonel: Map<string, number>, lb: LokBag, yeniKadrolar = new Map<number, number>()): Promise<PdksKadroOnerisi[]> {
  if (!kayitlar.length || !sicildenPersonel.size) return [];
  const lokById = new Map<number, LokTemel>();
  for (const l of lb.loklar.values()) lokById.set(l.id, l);
  const personeller = new Map((await q.query<{ id: number; ad: string; soyad: string; lokasyon_id: number | null }>(
    "SELECT id, ad, soyad, lokasyon_id FROM personel WHERE firma_id = $1", [firmaId])).rows.map((p) => [Number(p.id), { id: Number(p.id), ad: p.ad, soyad: p.soyad, lokasyon_id: p.lokasyon_id === null ? null : Number(p.lokasyon_id) }]));
  const sayac = new Map<string, { personelId: number; sicil: string; donem: string; toplamGun: number; loklar: Map<number, { gun: number; ilkTarih: string }> }>();
  for (const k of kayitlar) {
    const pid = sicildenPersonel.get(k.sicil);
    if (!pid || (!k.giris && !k.cikis)) continue;
    const c = lokasyonCoz(lb.loklar, k, lb.harici, lb.adH);
    if (c.lokasyonId === null) continue;
    const donem = k.tarih.slice(0, 7);
    const key = `${pid}|${donem}`;
    let rec = sayac.get(key);
    if (!rec) { rec = { personelId: pid, sicil: k.sicil, donem, toplamGun: 0, loklar: new Map() }; sayac.set(key, rec); }
    rec.toplamGun++;
    const cur = rec.loklar.get(c.lokasyonId) ?? { gun: 0, ilkTarih: k.tarih };
    cur.gun++;
    if (k.tarih < cur.ilkTarih) cur.ilkTarih = k.tarih;
    rec.loklar.set(c.lokasyonId, cur);
  }
  const oneriler: PdksKadroOnerisi[] = [];
  for (const rec of sayac.values()) {
    const p = personeller.get(rec.personelId);
    if (!p) continue;
    let enCokLokId: number | null = null, enCokGun = 0, ilkTarih = "";
    for (const [lid, info] of rec.loklar) if (info.gun > enCokGun) { enCokLokId = lid; enCokGun = info.gun; ilkTarih = info.ilkTarih; }
    const kadroId = yeniKadrolar.get(p.id) ?? p.lokasyon_id;
    if (enCokLokId === null || enCokGun < KADRO_ONERI_GUN_ESIGI || enCokLokId === kadroId) continue;
    const mevcutLok = kadroId ? lokById.get(kadroId) : undefined;
    const hedefLok = lokById.get(enCokLokId);
    if (!hedefLok) continue;
    oneriler.push({
      personelId: p.id, personelAd: `${p.ad} ${p.soyad}`, sicil: rec.sicil, donem: rec.donem, mevcutLokasyonId: kadroId,
      mevcutLokasyon: mevcutLok ? mevcutLok.ad : null, onerilenLokasyonId: hedefLok.id, onerilenLokasyon: hedefLok.ad,
      calisilanGun: enCokGun, toplamGun: rec.toplamGun, ilkTarih,
    });
  }
  return oneriler.sort((a, b) => a.donem.localeCompare(b.donem) || b.calisilanGun - a.calisilanGun || a.personelAd.localeCompare(b.personelAd, "tr"));
}

async function firmaKapisi(k: Kimlik, firmaId: number): Promise<void> {
  if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
}

/** Bir firmaya ne yazılacağı (yazmaz). `ipucu`: sicil → dağıtımın bulduğu kart (yalnız firma içi eşleştirme sonuç vermezse). */
async function onizleFirma(q: Havuz | Istemci, firmaId: number, veri: PdksVeri, lb: LokBag, ipucu?: Map<string, number>): Promise<PdksOnizleme> {
  const m = await mevcutDurum(q, firmaId, veri.kayitlar, lb);
  const plan = await kadroPlani(q, firmaId, veri, m.son, lb);
  const personeller = (await q.query<{ id: number; ad: string; soyad: string; sicil_no: string | null }>(
    "SELECT id, ad, soyad, sicil_no FROM personel WHERE firma_id = $1 ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC", [firmaId])).rows;
  const adlar = new Map<string, number[]>(), siciller = new Map<string, number[]>();
  for (const p of personeller) {
    const an = adAnahtari(`${p.ad} ${p.soyad}`);
    adlar.set(an, [...(adlar.get(an) ?? []), Number(p.id)]);
    const s = p.sicil_no?.trim();
    if (s) siciller.set(s, [...(siciller.get(s) ?? []), Number(p.id)]);
  }
  const adlariyla = new Map(personeller.map((p) => [Number(p.id), adAnahtari(`${p.ad} ${p.soyad}`)]));
  const kisiler = new Map<string, PdksOnizleme["kisiler"][number]>();
  const sayac = { yeni: 0, degisen: 0, ayni: 0 };
  for (const k of veri.kayitlar) {
    let x = kisiler.get(k.sicil);
    if (!x) {
      const kayitli = m.kisiler.get(k.sicil);
      const cz = veri.bicim === "AYLIK" ? plan.yerler.get(k.sicil) : lokasyonCoz(lb.loklar, k, lb.harici, lb.adH);
      const etiket = cz?.lokasyonKod ? (cz.lokasyonAd ? `${cz.lokasyonKod} — ${cz.lokasyonAd}` : cz.lokasyonKod) : (cz?.lokasyonAd ?? null);
      x = { sicil: k.sicil, ad: k.ad ?? k.sicil, lokasyon: etiket, gun: 0, personelId: kayitli?.personel_id ?? null, kaynak: kayitli?.personel_id ? "KAYITLI" : null };
      kisiler.set(k.sicil, x);
    }
    x.gun++;
    sayac[m.durum(k)]++;
  }
  const kullanilan = new Set([...m.kisiler.values()].map((k) => k.personel_id).filter((v): v is number => v !== null));
  const adSayisi = new Map<string, number>();
  for (const x of kisiler.values()) adSayisi.set(adAnahtari(x.ad), (adSayisi.get(adAnahtari(x.ad)) ?? 0) + 1);
  for (const x of kisiler.values()) {
    if (x.personelId) continue;
    const aday = siciller.get(x.sicil.trim());
    if (aday?.length === 1 && !kullanilan.has(aday[0]!)) { x.personelId = aday[0]!; x.kaynak = "SİCİL"; kullanilan.add(aday[0]!); }
  }
  for (const x of kisiler.values()) {
    if (x.personelId) continue;
    const aday = adlar.get(adAnahtari(x.ad));
    if (aday?.length === 1 && adSayisi.get(adAnahtari(x.ad)) === 1 && !kullanilan.has(aday[0]!)) { x.personelId = aday[0]!; x.kaynak = "AD"; kullanilan.add(aday[0]!); }
  }
  for (const x of kisiler.values()) {
    const oneri = x.personelId ? null : ipucu?.get(x.sicil);
    if (oneri && !kullanilan.has(oneri)) { x.personelId = oneri; x.kaynak = adAnahtari(x.ad) === adlariyla.get(oneri) ? "AD" : "SİCİL"; kullanilan.add(oneri); }
  }
  const sicildenPersonel = new Map<string, number>();
  for (const x of kisiler.values()) if (x.personelId !== null) sicildenPersonel.set(x.sicil, x.personelId);
  const eslesmeyenLokasyonlar = eslesmeyenTopla(veri.kayitlar, lb.loklar, lb.harici, lb.adH);
  for (const kod of plan.eslesmeyen) {
    if (eslesmeyenLokasyonlar.some((e) => sade(e.kod) === sade(kod))) continue;
    const ilgili = [...plan.yerler.values()].filter((cz) => cz.eslesmeyenKod === kod);
    eslesmeyenLokasyonlar.push({ kod, ad: ilgili[0]?.lokasyonAd ?? null, gun: 0, kisi: ilgili.length, kaynak: ilgili[0]?.eslesmeyenKaynak ?? "AD" });
  }
  const hedefler = plan.degisimler(sicildenPersonel);
  const kadroOnerileri = await kadroOnerileriHesapla(q, firmaId, veri.kayitlar, sicildenPersonel, lb, hedefler);
  return {
    ilkTarih: m.bas, sonTarih: m.son, ...sayac, kisiler: [...kisiler.values()], eslesmeyenLokasyonlar, kadroOnerileri,
    kadroDegisen: hedefler.size, kadroKaydiGerekli: plan.kayitGerekli, kadroEslesmeyen: plan.eslesmeyen,
  };
}

/** Bir firmanın kişi-günlerini yazar (açık işlem içinde). `eslesme`: sicil → personel. */
async function uygulaFirma(q: Istemci, k: Kimlik, ip: string | null, firmaId: number, veri: PdksVeri, eslesme: Record<string, number | null>, lb: LokBag, sicilSahibiKorunur = false): Promise<PdksSonuc> {
  const m = await mevcutDurum(q, firmaId, veri.kayitlar, lb);
  const plan = await kadroPlani(q, firmaId, veri, m.son, lb);
  const sayac = { yeni: 0, degisen: 0, ayni: 0 };
  for (const r of veri.kayitlar) sayac[m.durum(r)]++;
  const aktarimId = Number((await q.query<{ id: number }>(
    `INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [firmaId, veri.dosya, veri.sayfa!, veri.bicim!, k.kullaniciAdi, m.bas, m.son, sayac.yeni, sayac.degisen, sayac.ayni])).rows[0]!.id);
  const kisiIdleri = new Map<string, number>();
  const sonBilgi = new Map<string, PdksKayit>();
  for (const r of veri.kayitlar) { const o = sonBilgi.get(r.sicil); if (!o || r.tarih >= o.tarih) sonBilgi.set(r.sicil, r); }
  const dolu = new Set((await q.query<{ p: number }>("SELECT personel_id AS p FROM pdks_kisi WHERE personel_id IS NOT NULL")).rows.map((r) => Number(r.p)));
  let eslesen = 0;
  const sicildenPersonel = new Map<string, number>();
  for (const [sicil, r] of sonBilgi) {
    const mevcut = m.kisiler.get(sicil);
    let personelId = mevcut?.personel_id ?? null;
    const secilen = eslesme[sicil] ?? null;
    if (sicilSahibiKorunur && secilen !== null && personelId !== null && secilen !== personelId) throw new HttpHatasi(409, "cakisma", `Sicil ${sicil} bu firmada başka bir personelle kayıtlı; önce Puantaj tablosundan düzeltin.`);
    if (personelId === null && secilen !== null) {
      const p = (await q.query<{ firma_id: number }>("SELECT firma_id FROM personel WHERE id = $1", [secilen])).rows[0];
      if (!p || Number(p.firma_id) !== firmaId) throw new HttpHatasi(422, "gecersiz-girdi", "Seçilen personel bu firmaya ait değil");
      if (dolu.has(secilen)) throw new HttpHatasi(409, "cakisma", `Aynı personel iki PDKS siciline eşleştirilemez (sicil ${sicil})`);
      dolu.add(secilen);
      personelId = secilen;
    }
    if (personelId !== null) { eslesen++; sicildenPersonel.set(sicil, personelId); }
    const lok = veri.bicim === "AYLIK" && plan.yerler.has(sicil) ? plan.aktarilacak.get(sicil) : lokasyonCoz(lb.loklar, r, lb.harici, lb.adH);
    const ad = r.ad ?? sicil, l = lok?.lokasyonAd ?? lok?.lokasyonKod ?? null, lk = lok?.lokasyonKod ?? null, lid = lok?.lokasyonId ?? null, g = r.gorev ?? null;
    if (mevcut) {
      await q.query(`UPDATE pdks_kisi SET ad = $1, lokasyon = coalesce($2, lokasyon), lokasyon_kod = coalesce($3, lokasyon_kod), lokasyon_id = coalesce($4, lokasyon_id),
        gorev = coalesce($5, gorev), personel_id = $6, guncelleme = now() WHERE id = $7`, [ad, l, lk, lid, g, personelId, mevcut.id]);
      kisiIdleri.set(sicil, mevcut.id);
    } else {
      kisiIdleri.set(sicil, Number((await q.query<{ id: number }>(
        "INSERT INTO pdks_kisi (firma_id, sicil, ad, lokasyon, lokasyon_kod, lokasyon_id, gorev, personel_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        [firmaId, sicil, ad, l, lk, lid, g, personelId])).rows[0]!.id));
    }
  }
  const hedefler = plan.degisimler(sicildenPersonel);
  for (const [sicil, yer] of plan.aktarilacak) {
    const hedef = yer.lokasyonId;
    const pid = sicildenPersonel.get(sicil);
    let gecmisId: number | null = null;
    if (pid && hedef && hedefler.has(pid)) {
      const t = await kadroTasiYaz(q, k, ip, firmaId, [{ personelId: pid, lokasyonId: hedef, tarih: m.son, aciklama: `Aylık puantaj kadro lokasyonu · ${veri.dosya}` }]);
      gecmisId = t.gecmisIdler[0] ?? null;
    }
    await q.query(`INSERT INTO pdks_ay_kadro (aktarim_id, kisi_id, tarih, lokasyon_id, lokasyon, eski_lokasyon_id, gecmis_id, gecmis_son_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT COALESCE(MAX(id),0) FROM personel_gecmis))`,
      [aktarimId, kisiIdleri.get(sicil)!, m.son, hedef, yer.lokasyonAd ?? yer.lokasyonKod, pid ? plan.kartlar.get(pid)?.lokasyon_id ?? null : null, gecmisId]);
  }
  const yazilacak = veri.kayitlar.filter((r) => m.durum(r) !== "ayni").map((r) => {
    const lok = lokasyonCoz(lb.loklar, r, lb.harici, lb.adH);
    return { kisi_id: kisiIdleri.get(r.sicil)!, tarih: r.tarih, giris: r.giris, cikis: r.cikis, kod: r.kod, lokasyon: lok.lokasyonAd ?? r.lokasyon, lokasyon_kod: lok.lokasyonKod, lokasyon_id: lok.lokasyonId };
  });
  for (let i = 0; i < yazilacak.length; i += 1000) {   // toplu yazma: bütün firmaların ayı binlerce kişi-gündür
    await q.query(`INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, kod, lokasyon, lokasyon_kod, lokasyon_id, aktarim_id)
      SELECT r.kisi_id, r.tarih, r.giris, r.cikis, r.kod, r.lokasyon, r.lokasyon_kod, r.lokasyon_id, $2
        FROM jsonb_populate_recordset(NULL::pdks_basim, $1::jsonb) WITH ORDINALITY r ORDER BY r.ordinality`, [JSON.stringify(yazilacak.slice(i, i + 1000)), aktarimId]);
  }
  const eslesmeyenLokasyonSayisi = eslesmeyenTopla(veri.kayitlar, lb.loklar, lb.harici, lb.adH).length;
  const kadroOnerileri = await kadroOnerileriHesapla(q, firmaId, veri.kayitlar, sicildenPersonel, lb);
  await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "pdks_aktarim", kayitId: aktarimId, islem: "EKLE", yeni: { dosya: veri.dosya, sayfa: veri.sayfa, ...sayac, eslesmeyenLokasyonSayisi, lokasyonDegisen: hedefler.size, kadroOneriSayisi: kadroOnerileri.length }, ip: ip });
  return { aktarimId, ...sayac, kisi: sonBilgi.size, eslesen, lokasyonDegisen: hedefler.size, eslesmeyenLokasyonSayisi, kadroOnerileri };
}

async function firmaKodlari(q: Havuz | Istemci): Promise<Map<number, string>> {
  return new Map((await q.query<{ id: number; kod: string }>("SELECT id, kod FROM firma ORDER BY kod")).rows.map((f) => [Number(f.id), f.kod]));
}

/** Bütün firmalar: dağıtım + firma firma önizleme, tek listede. */
async function onizleHepsi(q: Havuz | Istemci, k: Kimlik, veri: PdksVeri, lb: LokBag): Promise<PdksOnizleme> {
  if (!veri.kayitlar.length) throw new HttpHatasi(422, "gecersiz-girdi", "Sayfada aktarılacak kişi-gün yok");
  const gruplar = await firmalaraDagit(q, k, veri.kayitlar);
  const s: PdksOnizleme = { ilkTarih: "9999", sonTarih: "", yeni: 0, degisen: 0, ayni: 0, kisiler: [], eslesmeyenLokasyonlar: [], kadroOnerileri: [], kadroDegisen: 0, kadroKaydiGerekli: false, kadroEslesmeyen: [], firmalar: [] };
  for (const r of veri.kayitlar) { if (r.tarih < s.ilkTarih) s.ilkTarih = r.tarih; if (r.tarih > s.sonTarih) s.sonTarih = r.tarih; }
  for (const g of gruplar) {
    if (g.firmaId !== null) continue;
    const r = g.kayitlar[0]!;
    s.kisiler.push({ anahtar: grupAnahtari(g), firmaId: null, firmaKod: null, neden: g.neden ?? "YOK", sicil: g.sicil, ad: r.ad ?? g.sicil, lokasyon: r.kadroLokasyon ?? r.lokasyon ?? r.lokasyonKod ?? null, gun: g.kayitlar.length, personelId: null, kaynak: null });
  }
  for (const [firmaId, kod] of await firmaKodlari(q)) {
    const benim = gruplar.filter((g) => g.firmaId === firmaId);
    if (!benim.length) continue;
    const o = await onizleFirma(q, firmaId, { ...veri, kayitlar: benim.flatMap((g) => g.kayitlar) }, lb, new Map(benim.flatMap((g) => (g.personelId ? [[g.sicil, g.personelId] as const] : []))));
    s.yeni += o.yeni; s.degisen += o.degisen; s.ayni += o.ayni; s.kadroDegisen += o.kadroDegisen;
    s.kadroKaydiGerekli ||= o.kadroKaydiGerekli;
    s.kadroEslesmeyen = [...new Set([...s.kadroEslesmeyen, ...o.kadroEslesmeyen])];
    s.kisiler.push(...o.kisiler.map((x) => ({ ...x, anahtar: grupAnahtari({ sicil: x.sicil, firmaId }), firmaId, firmaKod: kod })));
    s.kadroOnerileri.push(...o.kadroOnerileri.map((x) => ({ ...x, firmaId })));
    for (const e of o.eslesmeyenLokasyonlar) {
      const v = s.eslesmeyenLokasyonlar.find((x) => x.kaynak === e.kaynak && sade(x.kod) === sade(e.kod));
      if (v) { v.gun += e.gun; v.kisi += e.kisi; } else s.eslesmeyenLokasyonlar.push({ ...e, firmaId });
    }
    s.firmalar!.push({ firmaId, kod, kisi: o.kisiler.length, gun: o.yeni + o.degisen });
  }
  return s;
}

/** Bütün firmalar: her kişi-gün kendi firmasına, tek işlemde (bir firmada hata olursa hiçbiri yazılmaz). */
async function uygulaHepsi(q: Istemci, k: Kimlik, ip: string | null, veri: PdksVeri, eslesme: Record<string, number | null>, lb: LokBag): Promise<PdksSonuc> {
  const gruplar = await firmalaraDagit(q, k, veri.kayitlar);
  const secilenler = [...new Set(Object.values(eslesme).filter((v): v is number => v !== null))];
  const kartFirmasi = new Map((await q.query<{ id: number; firma_id: number }>("SELECT id, firma_id FROM personel WHERE id = ANY($1::bigint[])", [secilenler])).rows.map((p) => [Number(p.id), Number(p.firma_id)]));
  const isler = new Map<number, { kayitlar: PdksKayit[]; eslesme: Record<string, number | null> }>();
  const s: PdksSonuc = { aktarimId: 0, yeni: 0, degisen: 0, ayni: 0, kisi: 0, eslesen: 0, lokasyonDegisen: 0, eslesmeyenLokasyonSayisi: 0, kadroOnerileri: [], firmaSayisi: 0, yazilmayanKisi: 0 };
  for (const g of gruplar) {
    const secilen = eslesme[grupAnahtari(g)] ?? null;
    let hedef = g.firmaId;
    if (secilen !== null) {
      const f = kartFirmasi.get(secilen);
      if (f === undefined || !firmaErisimi(k, f)) throw new HttpHatasi(422, "gecersiz-girdi", `Sicil ${g.sicil} için seçilen personel bulunamadı`);
      hedef = f;
    }
    if (hedef === null) { s.yazilmayanKisi!++; continue; }
    const is = isler.get(hedef) ?? { kayitlar: [], eslesme: {} };
    const onceki = is.eslesme[g.sicil];
    if (onceki && secilen && onceki !== secilen) throw new HttpHatasi(409, "cakisma", `Sicil ${g.sicil} aynı firmada iki ayrı personele eşleştirilemez`);
    is.eslesme[g.sicil] = secilen ?? onceki ?? null;
    is.kayitlar.push(...g.kayitlar);
    isler.set(hedef, is);
  }
  if (!isler.size) throw new HttpHatasi(422, "gecersiz-girdi", "Dosyadaki hiçbir kişinin firması bulunamadı. Önce personel kartlarını açın ya da kişileri elle seçin.");
  for (const [firmaId, is] of [...isler].sort((a, b) => a[0] - b[0])) {
    const r = await uygulaFirma(q, k, ip, firmaId, { ...veri, kayitlar: is.kayitlar }, is.eslesme, lb, true);
    s.aktarimId = r.aktarimId; s.yeni += r.yeni; s.degisen += r.degisen; s.ayni += r.ayni; s.kisi += r.kisi; s.eslesen += r.eslesen; s.firmaSayisi!++;
    s.lokasyonDegisen! += r.lokasyonDegisen ?? 0; s.eslesmeyenLokasyonSayisi! += r.eslesmeyenLokasyonSayisi ?? 0;
    s.kadroOnerileri!.push(...(r.kadroOnerileri ?? []).map((x) => ({ ...x, firmaId })));
  }
  return s;
}

const PDKS_SABLON_ANAHTARI = "pdks_aktarim_eslesmeleri";
const pdksSablonGirdi = z.object({ ad: z.string().max(100), bicim: z.enum(["AYLIK", "LISTE"]) }).passthrough();
async function pdksSablonOku(q: Havuz | Istemci): Promise<PdksSablon[]> {
  const r = (await q.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [PDKS_SABLON_ANAHTARI])).rows[0];
  try { const a = r ? JSON.parse(r.deger) as PdksSablon[] : []; return Array.isArray(a) ? a : []; } catch { return []; }
}
const pdksSablonYaz = (q: Istemci, l: PdksSablon[]) =>
  q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [PDKS_SABLON_ANAHTARI, JSON.stringify(l)]);

export const pdksKanallari = {
  /** `pdks:sablonBos(bicim)` → boş Excel şablonu (base64); tarayıcı indirir. */
  async sablonBos(_c: Ctx, a: unknown[]) {
    const r = z.tuple([z.enum(["AYLIK", "LISTE"])]).safeParse(a);
    if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz şablon biçimi");
    const ad = r.data[0] === "AYLIK" ? "Aylık Puantaj Şablonu.xlsx" : "Passgage Dökümü Şablonu.xlsx";
    return { dosyaAdi: ad, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", veri: (await pdksSablonExcel(r.data[0])).toString("base64") };
  },
  /* Sütun eşleştirme şablonları (ayar tablosu; masaüstüyle aynı anahtar ve kurallar) */
  async eslesmeler(c: Ctx): Promise<PdksSablon[]> { return pdksSablonOku(c.db); },
  async eslesmeKaydet(c: Ctx, a: unknown[]): Promise<void> {
    const s = pdksSablonGirdi.safeParse(a[0]);
    if (!s.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz eşleştirme");
    const ad = s.data.ad.trim();
    if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", "Eşleştirme adı boş olamaz");
    await islem(c.db, async (q) => { await pdksSablonYaz(q, [...(await pdksSablonOku(q)).filter((x) => !(x.bicim === s.data.bicim && x.ad === ad)), { ...s.data, ad } as PdksSablon]); });
  },
  async eslesmeSil(c: Ctx, a: unknown[]): Promise<void> {
    const r = z.tuple([z.enum(["AYLIK", "LISTE"]), z.string().max(100)]).safeParse(a);
    if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", "Geçersiz girdi");
    const [bicim, ad] = r.data;
    await islem(c.db, async (q) => { await pdksSablonYaz(q, (await pdksSablonOku(q)).filter((x) => !(x.bicim === bicim && x.ad === ad))); });
  },
  async dosyaOku(c: Ctx, a: unknown[]): Promise<PdksExcelDosyaOzeti> {
    const [yol, sayfa, baslikSatiri, bicim] = dogrula(z.tuple([z.string(), z.string().nullish(), z.number().int().min(1).max(200).nullish(), z.enum(["AYLIK", "LISTE"]).nullish()]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "pdks");
    try {
      const o = await c.isci.cagir<PdksExcelDosyaOzeti>("pdks.dosyaOku", { yol: g.yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? null, bicim: bicim ?? null }, 300_000);
      return { ...o, dosya: g.dosyaAdi }; // işçi geçici dosya adını ("dosya.xlsx") görür; kullanıcıya seçtiği gerçek ad gösterilir
    } finally { await g.bitir(); }
  },

  async oku(c: Ctx, a: unknown[]): Promise<{ anahtar: string; dosya: string; sayfalar: PdksVeri["sayfalar"]; sayfa: string | null; bicim: PdksBicim | null; gunSayisi: number; uyarilar: string[] }> {
    const [yol, sayfa, secenek] = dogrula(z.tuple([z.string(), z.string().nullish(), z.custom<Partial<PdksOkumaSecenegi>>((v) => v === undefined || v === null || typeof v === "object").nullish()]), a);
    const g = await geciciDosya(c.db, c.kimlik!, yuklemeKimligi(yol), "pdks");
    let v: PdksVeri;
    try {
      v = await c.isci.cagir<PdksVeri>("pdks.oku", { yol: g.yol, sayfa: sayfa ?? null, bicim: secenek?.bicim ?? null, baslik_satiri: secenek?.baslikSatiri ?? null, eslesme: secenek?.eslesme ?? null }, 300_000);
      v.dosya = g.dosyaAdi;
    } finally { await g.bitir(); }
    const lokasyonKaynakId = secenek?.lokasyonKaynakId ?? null;
    const anahtar = `${yol}|${v.sayfa ?? ""}|${v.bicim ?? ""}|${secenek?.baslikSatiri ?? ""}|${lokasyonKaynakId ?? ""}`;
    if (v.sayfa) sakla(c.kimlik!.kullaniciId, anahtar, v, lokasyonKaynakId);
    return { anahtar, dosya: v.dosya, sayfalar: v.sayfalar, sayfa: v.sayfa, bicim: v.bicim, gunSayisi: v.kayitlar.length, uyarilar: v.uyarilar };
  },

  /** Ne yazılacağını gösterir (yazmaz). `firmaId` null = bütün firmalar: kişiler kendi firmasına ayrılır (pdks-dagitim.ts), firması bulunamayan kişi firmasız listelenir.
   * Firma içinde eşleşme sırası: kayıtlı PDKS eşleşmesi → karttaki sicil no (firmada tek) → firmada ve dosyada tek olan ad-soyad. */
  async onizle(c: Ctx, a: unknown[]): Promise<PdksOnizleme> {
    const [firmaId, anahtar] = dogrula(z.tuple([id.nullable(), z.string()]), a);
    const k = c.kimlik!;
    if (firmaId !== null) await firmaKapisi(k, firmaId);
    const { veri, lokasyonKaynakId } = getir(k.kullaniciId, anahtar);
    const lb = await lokasyonBagla(c.db, k, lokasyonKaynakId);
    if (firmaId !== null) return onizleFirma(c.db, firmaId, veri, lb);
    return onizleHepsi(c.db, k, veri, lb);
  },

  /** Tek işlemde yazar. `eslesme`: sicil → personel (null = eşleşmemiş bırak); yalnız eşleşmesi olmayan kişiye uygulanır. Aylık dosyanın sabit kadro lokasyonu kartlara tarihli taşınır.
   * `firmaId` null = bütün firmalar: anahtarlar önizlemedeki `anahtar`dır; kişi, seçilen kartın firmasına yazılır, firması belli olmayan yazılmaz. */
  async uygula(c: Ctx, a: unknown[]): Promise<PdksSonuc & { yedek: string }> {
    const [firmaId, anahtar, eslesme] = dogrula(z.tuple([id.nullable(), z.string(), z.record(z.string(), id.nullable())]), a);
    const k = c.kimlik!;
    if (firmaId !== null) await firmaKapisi(k, firmaId);
    const { veri, lokasyonKaynakId } = getir(k.kullaniciId, anahtar);
    if (!veri.sayfa || !veri.bicim) throw new HttpHatasi(422, "gecersiz-girdi", "Önce bir sayfa seçilmeli");
    const sonuc = await islem(c.db, async (q) => {
      const lb = await lokasyonBagla(q, k, lokasyonKaynakId);
      return firmaId !== null ? uygulaFirma(q, k, c.ip, firmaId, veri, eslesme, lb) : uygulaHepsi(q, k, c.ip, veri, eslesme, lb);
    });
    return { ...sonuc, yedek: "" };
  },

  /** Aktarımı geri alır: onun eklediği basımlar silinir (önceki hal geçerli olur); hâlâ geçerli kadro değişikliği de geri alınır; basımı kalmayan eşleşmemiş kişi de silinir. */
  async aktarimSil(c: Ctx, a: unknown[]): Promise<void> {
    const [aktarimId] = dogrula(z.tuple([id]), a);
    const k = c.kimlik!;
    await islem(c.db, async (q) => {
      const eski = (await q.query<{ firma_id: number }>("SELECT * FROM pdks_aktarim WHERE id = $1", [aktarimId])).rows[0];
      if (!eski) return;
      await firmaKapisi(k, Number(eski.firma_id));
      const degisimler = (await q.query<{ pid: number; eski: number | null; yeni: number; gecmis: number }>(
        `SELECT h.personel_id AS pid, a.eski_lokasyon_id AS eski, a.lokasyon_id AS yeni, h.id AS gecmis
           FROM pdks_ay_kadro a JOIN personel_gecmis h ON h.id = a.gecmis_id
           JOIN personel p ON p.id = h.personel_id AND p.lokasyon_id = a.lokasyon_id
          WHERE a.aktarim_id = $1 AND h.id = (SELECT id FROM personel_gecmis WHERE personel_id = p.id AND tur = 'LOKASYON' ORDER BY tarih DESC, id DESC LIMIT 1)
            AND NOT EXISTS (SELECT 1 FROM pdks_ay_kadro b WHERE b.kisi_id = a.kisi_id AND b.aktarim_id > a.aktarim_id)`, [aktarimId])).rows;
      for (const d of degisimler) {
        await q.query("UPDATE personel SET lokasyon_id = $1, guncelleme = now() WHERE id = $2", [d.eski, d.pid]);
        const gecmis = (await q.query("SELECT * FROM personel_gecmis WHERE id = $1", [d.gecmis])).rows[0];
        await q.query("DELETE FROM personel_gecmis WHERE id = $1", [d.gecmis]);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel_gecmis", kayitId: Number(d.gecmis), islem: "SİL", eski: gecmis, ip: c.ip });
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "personel", kayitId: Number(d.pid), islem: "GÜNCELLE", eski: { lokasyon_id: d.yeni }, yeni: { lokasyon_id: d.eski, geriAlinanAktarim: aktarimId }, ip: c.ip });
      }
      await q.query("DELETE FROM pdks_aktarim WHERE id = $1", [aktarimId]);
      await q.query(`DELETE FROM pdks_kisi WHERE firma_id = $1 AND personel_id IS NULL AND id NOT IN (SELECT kisi_id FROM pdks_basim) AND id NOT IN (SELECT kisi_id FROM pdks_duzeltme)`, [eski.firma_id]);
      await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "pdks_aktarim", kayitId: aktarimId, islem: "SİL", eski, ip: c.ip });
    });
  },
};

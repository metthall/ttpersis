/**
 * Otomasyon motoru: akışları başlatır (olay, zaman, yaklaşan tarih, elle, başka akış, hata), adım adım yürütür, bekletir, sürdürür.
 *
 * - Her adımdan sonra çalışmanın durumu (`durum_verisi`: kuyruk + bekleyenler) veritabanına yazılır; sunucu kapanıp açılınca kaldığı yerden sürer.
 *   Yazan bir adımın ortasında kapanmışsa kendiliğinden sürmez: yapılanlar bellidir, yarım kalanı insan kontrol edip "Sürdür" der.
 * - Akış, sahibinin (yayımlayan) o andaki yetkisi ve firmalarıyla çalışır. Onaylı işi onaylayan kişi kendi yetkisiyle yapar (rpc/otomasyon.ts `karar`).
 * - Olay asıl işlemi hiçbir zaman bozmaz ve aynı olay bir akışta ikinci kez işlenmez (`otomasyon_gorulen`).
 * Tek sunucu süreci varsayılır; zamanlayıcı TT_OTOMASYON_ZAMANLAYICI=0 ile kapatılır.
 */
import {
  akisiDenetle, dugumAdi, eskiKuraliCevir, gerekenIzinler, istanbulSaati, istanbulTarihi, donemEkle, ogeleriBirlestir, oncekiler, siralama, sonrakiZaman, tetikDugumu,
  type AkisCizimi, type AkisDugum, type Bekleyen, type CalismaDurumu, type HataAyari, type Is, type Oge,
} from "@bordro/db/akis";
import type { Akis } from "@bordro/db/otomasyon-hesap";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { firmaErisimi, HttpHatasi, izinVar, type Kimlik } from "../kimlik.js";
import type { Log } from "../log.js";
import type { Ctx } from "../sunucu.js";
import { AgentMotoru } from "../ai/agent-motoru.js";
import { BaglantiIzleyici } from "../baglanti/izleyici.js";
import { adimCalistir, durMesaji, hataMetni, tamAyarli, type AdimSonucu } from "./adim.js";
import { IZLEMELER, yaklasanlar } from "./olaylar.js";
import { kullaniciKimligi, type Ortam } from "./ortak.js";

export type MotorTabani = Pick<Ctx, "db" | "ayar" | "https" | "log" | "kuyruk" | "isci" | "ai" | "chatgpt" | "cihaz">;
interface AkisSatiri { id: string; ad: string; firma_id: string | null; sahip_id: string | null; surum: number; tetik: string | null; olay: string | null; sonraki: Date | null; izleme_zamani: Date | null }
interface CalismaSatiri { id: string; akis_id: string; surum: number; durum_verisi: CalismaDurumu; zincir: string[]; ust_id: string | null; baslatan: string }
export interface Baslatma { akis: Pick<AkisSatiri, "id" | "surum">; ogeler: Oge[]; baslatan: "olay" | "zaman" | "elle" | "alt" | "hata"; neden: string; zincir?: number[]; ustId?: number; gorulen?: boolean }

const TIK_MS = 20_000, ES_ZAMANLI = 2, ORNEK = 50, ZINCIR_AZAMI = 8, SAKLAMA_GUN = 90;
const no = (v: string | number | null): number | null => (v === null ? null : Number(v));
const ornek = (l: Oge[]): Oge[] => l.slice(0, ORNEK);

/** Zaman ve elle tetikleyicisinin kaydı */
export function anOgesi(simdi = new Date()): Oge {
  const bugun = istanbulTarihi(simdi), donem = bugun.slice(0, 7);
  return { _id: "an", _tarih: bugun, bugun, donem, oncekiDonem: donemEkle(donem, -1), saat: istanbulSaati(simdi) };
}
/** Yayımlanan çizimin zamanlama sütunları */
export function tetikSutunlari(cizim: AkisCizimi, simdi = new Date()): { tetik: string; olay: string | null; sonraki: Date | null } {
  const d = tamAyarli(tetikDugumu(cizim)!), a = d.data.ayar, tur = d.data.tur;
  return { tetik: tur, olay: tur === "olay" ? String(a.olay) : tur === "yaklasan" ? String(a.konu) : null,
    sonraki: tur === "zaman" ? sonrakiZaman(a, simdi) : tur === "yaklasan" ? sonrakiZaman({ siklik: "gunluk", saat: a.saat }, simdi) : null };
}

export class OtomasyonMotoru {
  readonly #t: MotorTabani;
  readonly #db: Havuz;
  readonly #log: Log;
  readonly #cizimler = new Map<string, AkisCizimi>();
  readonly #durdurulan = new Set<number>();
  readonly #isciler = new Set<Promise<void>>();
  #yeniIs = false;
  #kapali = false;
  #zaman: NodeJS.Timeout | null = null;
  #tik: Promise<void> | null = null;
  #sonTemizlik = 0;
  readonly #suren = new Set<number>();
  /** AI > Agentlar çalışmaları; zamanlayıcıyı otomasyonla paylaşır */
  readonly agentlar: AgentMotoru = new AgentMotoru(this);
  /** Dış bağlantılardan gelenler (Telegram, klasör, e-posta); yalnız zamanlayıcı açıkken kendiliğinden çalışır */
  readonly baglantilar: BaglantiIzleyici;
  #kuskulu = new Set<number>();

  get db(): Havuz { return this.#db; }
  get log(): Log { return this.#log; }
  constructor(taban: MotorTabani) { this.#t = taban; this.#db = taban.db; this.#log = taban.log; this.baglantilar = new BaglantiIzleyici(taban.db, taban.log); }

  /** Oturumsuz çalışma ortamı: kanallar gerçek istek almış gibi çağrılır, yanıt nesnesi yoktur. */
  baglam(kimlik: Kimlik, zincir: number[]): Ctx {
    const yok = (): never => { throw new HttpHatasi(422, "istek-gerekli", "Bu işlem arka planda yapılamaz"); };
    return { ...this.#t, istek: undefined as never, yanit: undefined as never, istekId: "otomasyon", sorgu: new URLSearchParams(), params: {}, kimlik, ip: null, zincir, otomasyon: this,
      govde: yok, cerezAyarla: yok, firmaKontrol: (f) => { if (!firmaErisimi(kimlik, f)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izni yok", { firmaId: f }); } };
  }

  // ---------- Açılış, kapanış ----------
  async baslat(env: NodeJS.ProcessEnv = process.env): Promise<void> {
    await this.eskiKurallariCevir();
    await this.#db.query("UPDATE otomasyon_onerisi SET durum = 'HATA', sonuc = 'Sunucu bu iş yapılırken kapandı. Yapılıp yapılmadığını kontrol edin; yapılmadıysa geri alıp yeniden onaylayın.' WHERE durum = 'UYGULANIYOR'");
    await this.#toparla(null);
    await this.agentlar.toparla();
    if (env.TT_OTOMASYON_ZAMANLAYICI === "0") this.#log("bilgi", "otomasyon zamanlayıcı kapalı", { neden: "TT_OTOMASYON_ZAMANLAYICI=0" });
    else { this.#zaman = setInterval(() => { this.#tik ??= this.tik().catch((e) => this.#log("hata", "otomasyon zamanlayıcı hatası", { hata: (e as Error).message })).finally(() => { this.#tik = null; }); }, TIK_MS); this.#zaman.unref(); }
    this.pompala();
  }
  async durdur(): Promise<void> {
    this.#kapali = true;
    this.agentlar.durdur();
    if (this.#zaman) clearInterval(this.#zaman);
    // Süren adım bitsin; uzun sürerse beklenmez (açılışta toparlanır).
    await Promise.race([Promise.allSettled([...this.#isciler, this.#tik ?? Promise.resolve(), this.baglantilar.bekle()]), new Promise((c) => setTimeout(c, 4_000).unref())]);
  }
  /** Kuyruktaki bütün işler bitene kadar bekler (sınamalar ve deneme için). */
  async sakinles(): Promise<void> { while (this.#isciler.size) await Promise.all(this.#isciler); }

  /** Yarıda kalmış çalışmalar: açılışta hepsi (null), sonra veritabanı bağlantısı koptuğu için sahipsiz kalanlar. */
  async #toparla(idler: number[] | null): Promise<void> {
    for (const r of (await this.#db.query<CalismaSatiri>("SELECT * FROM otomasyon_calismasi WHERE durum = 'ÇALIŞIYOR' AND ($1::bigint[] IS NULL OR id = ANY($1)) ORDER BY id", [idler])).rows) {
      const adim = (await this.#db.query<{ id: string; dugum_id: string; dugum_adi: string; biten: Oge[]; yazan: boolean }>("SELECT id, dugum_id, dugum_adi, biten, yazan FROM otomasyon_adimi WHERE calisma_id = $1 AND durum = 'ÇALIŞIYOR' ORDER BY id DESC LIMIT 1", [r.id])).rows[0];
      if (!adim?.yazan) {
        if (adim) await this.#db.query("DELETE FROM otomasyon_adimi WHERE id = $1", [adim.id]);
        await this.#db.query("UPDATE otomasyon_calismasi SET durum = 'SIRADA' WHERE id = $1", [r.id]);
        continue;
      }
      // Yazan adımdan önce kuyruk tek işe indirilmişti (#yurut); bitenler baştan sayılır.
      const durum = r.durum_verisi, cizim = await this.#cizim(Number(r.akis_id), r.surum), is = durum.kuyruk.find((x) => x.dugum === adim.dugum_id);
      if (is) is.ogeler = is.ogeler.slice(adim.biten.length);
      if (is && !is.ogeler.length) durum.kuyruk = durum.kuyruk.filter((x) => x !== is);
      ilerlet(cizim, durum, adim.dugum_id, { cikis: adim.biten });
      const mesaj = is?.ogeler.length ? `Sunucu bu adım yapılırken kapandı. ${adim.biten.length} kayıt yapıldı, ${is.ogeler.length} kayıt kaldı; sıradaki kaydın yapılıp yapılmadığını kontrol edip sürdürün.` : "Sunucu kapandı; adım bitmişti.";
      await this.#db.query("UPDATE otomasyon_adimi SET durum = 'HATA', mesaj = $2, bitis = now(), cikan = $3 WHERE id = $1", [adim.id, mesaj, JSON.stringify({ cikis: adim.biten.length })]);
      if (is?.ogeler.length) { await this.#db.query("UPDATE otomasyon_calismasi SET durum = 'HATA', durum_verisi = $2, hata = $3, hata_dugumu = $4, bitis = now() WHERE id = $1", [r.id, JSON.stringify(durum), mesaj, adim.dugum_id]); await this.#hataBildir(r, adim.dugum_adi, mesaj); }
      else await this.#db.query("UPDATE otomasyon_calismasi SET durum = 'SIRADA', durum_verisi = $2 WHERE id = $1", [r.id, JSON.stringify(durum)]);
    }
  }

  /** Eski kuralları (0060) bir kez akışa çevirir; daha önce işlenmiş olaylar yeni akışta da işlenmiş sayılır. */
  async eskiKurallariCevir(): Promise<void> {
    const kurallar = (await this.#db.query<{ id: string; firma_id: string | null; ad: string; aktif: boolean; akis: Akis; olusturan_id: string | null }>("SELECT id, firma_id, ad, aktif, akis, olusturan_id FROM otomasyon_kurali WHERE akis_id IS NULL ORDER BY id")).rows;
    if (!kurallar.length) return;
    const yonetici = no((await this.#db.query<{ id: string }>("SELECT id FROM kullanici WHERE aktif AND tum_firmalar ORDER BY (rol_kod = 'YONETICI') DESC, id LIMIT 1")).rows[0]?.id ?? null);
    for (const k of kurallar) {
      try {
        const cizim = eskiKuraliCevir(k.akis), kuran = await kullaniciKimligi(this.#db, no(k.olusturan_id));
        // Eski kural izin sormadan okurdu: kuranın izni yetmiyorsa akış yöneticinin yetkisiyle sürer.
        const yeter = kuran && gerekenIzinler(cizim).every((i) => izinVar(kuran, i)) && (k.firma_id === null ? kuran.tumFirmalar : firmaErisimi(kuran, Number(k.firma_id)));
        const sahip = yeter ? kuran.kullaniciId : yonetici;
        const acik = k.aktif && sahip !== null && !akisiDenetle(cizim).length;
        await islem(this.#db, async (q) => {
          const id = Number((await q.query<{ id: string }>("INSERT INTO otomasyon_akisi (ad, aciklama, firma_id, sahip_id, taslak, olusturan) VALUES ($1, 'Eski otomasyon kuralından çevrildi', $2, $3, $4, 'sistem') RETURNING id", [k.ad, k.firma_id, sahip, JSON.stringify(cizim)])).rows[0]!.id);
          if (acik) await yayimla(q, id, cizim, "sistem");
          await q.query("INSERT INTO otomasyon_gorulen (akis_id, anahtar) SELECT DISTINCT $1::bigint, olay_anahtari FROM otomasyon_onerisi WHERE kural_id = $2 ON CONFLICT DO NOTHING", [id, k.id]);
          await q.query("UPDATE otomasyon_onerisi SET akis_id = $1 WHERE kural_id = $2", [id, k.id]);
          await q.query("UPDATE otomasyon_kurali SET akis_id = $1, aktif = FALSE, guncelleme = now() WHERE id = $2", [id, k.id]);
          await denetimYaz(q, { kullanici: "sistem", tablo: "otomasyon_akisi", kayitId: id, islem: "EKLE", olay: "OTOMASYON_CEVRILDI", eski: { kuralId: Number(k.id), aktif: k.aktif }, yeni: { ad: k.ad, acik } });
        });
      } catch (e) { this.#log("uyari", "eski otomasyon kuralı akışa çevrilemedi", { kuralId: Number(k.id), hata: hataMetni(e) }); }
    }
  }

  // ---------- Başlatma ----------
  async #cizim(akisId: number, surum: number): Promise<AkisCizimi> {
    const a = `${akisId}:${surum}`, var_ = this.#cizimler.get(a);
    if (var_) return var_;
    const c = (await this.#db.query<{ cizim: AkisCizimi }>("SELECT cizim FROM otomasyon_surumu WHERE akis_id = $1 AND no = $2", [akisId, surum])).rows[0]?.cizim;
    if (!c) throw new Error("Akışın yayımlanmış sürümü bulunamadı");
    if (this.#cizimler.size > 500) this.#cizimler.clear();
    this.#cizimler.set(a, c);
    return c;
  }

  /** Çalışma açar; bütün kayıtlar daha önce işlenmişse null. */
  async calismaAc(b: Baslatma): Promise<number | null> {
    const akisId = Number(b.akis.id), tetik = tetikDugumu(await this.#cizim(akisId, b.akis.surum))!;
    const id = await islem(this.#db, async (q) => {
      let ogeler = b.ogeler;
      if (b.gorulen) {
        const yeni = new Set((await q.query<{ anahtar: string }>("INSERT INTO otomasyon_gorulen (akis_id, anahtar) SELECT DISTINCT $1::bigint, x FROM unnest($2::text[]) x ON CONFLICT DO NOTHING RETURNING anahtar", [akisId, ogeler.map((o) => String(o._anahtar))])).rows.map((x) => x.anahtar));
        ogeler = ogeler.filter((o) => yeni.has(String(o._anahtar)));
      }
      if (!ogeler.length) return null;
      const durum: CalismaDurumu = { kuyruk: [{ dugum: tetik.id, ogeler }], bekleyen: [] };
      return Number((await q.query<{ id: string }>("INSERT INTO otomasyon_calismasi (akis_id, surum, baslatan, neden, kayit_sayisi, durum_verisi, zincir, ust_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        [akisId, b.akis.surum, b.baslatan, b.neden, ogeler.length, JSON.stringify(durum), b.zincir ?? [], b.ustId ?? null])).rows[0]!.id);
    });
    if (id !== null) this.pompala();
    return id;
  }

  /** Programdaki bir olay: açık akışların firmasına ve sahibinin yetkisine uyan kayıtlar işlenir. */
  async olayGeldi(kod: string, ogeler: Oge[], zincir: number[] = []): Promise<void> {
    if (!ogeler.length || zincir.length >= ZINCIR_AZAMI) return;
    const akislar = (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE acik AND tetik = 'olay' AND olay = $1 AND NOT id = ANY($2) ORDER BY id", [kod, zincir])).rows;
    for (const a of akislar) await this.#olayiVer(a, ogeler, zincir).catch((e) => this.#log("hata", "otomasyon olayı işlenemedi", { akisId: Number(a.id), olay: kod, hata: hataMetni(e) }));
  }
  async #olayiVer(a: AkisSatiri, ogeler: Oge[], zincir: number[], neden?: string): Promise<void> {
    const sahip = await kullaniciKimligi(this.#db, no(a.sahip_id)), firma = no(a.firma_id);
    if (!sahip) return this.#log("uyari", "otomasyon akışının sahibi etkin değil", { akisId: Number(a.id) });
    const ucret = izinVar(sahip, "alan.ucret");
    const uygun = ogeler.filter((o) => !o.firmaId || ((firma === null || Number(o.firmaId) === firma) && firmaErisimi(sahip, Number(o.firmaId)))).map((o) => (ucret || o.ucret === undefined ? o : { ...o, ucret: null }));
    if (uygun.length) await this.calismaAc({ akis: a, ogeler: uygun, baslatan: "olay", neden: neden ?? String(uygun.length === 1 && uygun[0]!.adSoyad ? uygun[0]!.adSoyad : `${uygun.length} kayıt`), zincir, gorulen: true });
  }

  // ---------- Zamanlayıcı ----------
  async tik(simdi = new Date()): Promise<void> {
    if (this.#zaman) this.baglantilar.tik();
    const guvenli = async (a: AkisSatiri, f: () => Promise<void>) => { try { await f(); } catch (e) { this.#log("hata", "otomasyon akışı başlatılamadı", { akisId: Number(a.id), hata: hataMetni(e) }); } };
    for (const a of (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE acik AND sonraki <= $1 ORDER BY sonraki", [simdi])).rows) await guvenli(a, async () => {
      const cizim = await this.#cizim(Number(a.id), a.surum), ayar = tamAyarli(tetikDugumu(cizim)!).data.ayar;
      // Aynı an iki kez çalışmasın: sıradaki zamanı ilerleten kazanır.
      if (!(await this.#db.query("UPDATE otomasyon_akisi SET sonraki = $3 WHERE id = $1 AND sonraki = $2", [a.id, a.sonraki, tetikSutunlari(cizim, simdi).sonraki])).rowCount) return;
      if (a.tetik === "yaklasan") {
        const sahip = await kullaniciKimligi(this.#db, no(a.sahip_id));
        if (sahip) await this.#olayiVer(a, await yaklasanlar(this.#db, sahip, String(ayar.konu), Number(ayar.gun ?? 7), istanbulTarihi(simdi)), []);
        return;
      }
      const gecikme = simdi.getTime() - a.sonraki!.getTime();
      if (gecikme > 10 * 60_000 && ayar.kacan === "atla") return;
      if ((await this.#db.query("SELECT 1 FROM otomasyon_calismasi WHERE akis_id = $1 AND durum IN ('SIRADA','ÇALIŞIYOR') LIMIT 1", [a.id])).rowCount) return; // önceki daha bitmedi
      await this.calismaAc({ akis: a, ogeler: [anOgesi(simdi)], baslatan: "zaman", neden: gecikme > 10 * 60_000 ? "Zamanı geldi (sunucu kapalıydı)" : "Zamanı geldi" });
    });
    for (const a of (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE acik AND tetik = 'olay' AND olay = ANY($1) ORDER BY id", [Object.keys(IZLEMELER)])).rows) await guvenli(a, async () => {
      const sahip = await kullaniciKimligi(this.#db, no(a.sahip_id));
      if (sahip) await this.#olayiVer(a, await IZLEMELER[a.olay!]!(this.#db, a.izleme_zamani ?? simdi, sahip), []);
      // 10 dakika geriden gelinir: uzun süren bir kayıt işlemi geç görünür olursa kaçmaz (tekrarları otomasyon_gorulen eler).
      await this.#db.query("UPDATE otomasyon_akisi SET izleme_zamani = GREATEST(izleme_zamani, $2::timestamptz - interval '10 minutes') WHERE id = $1", [a.id, simdi]);
    });
    await this.agentlar.tik(simdi).catch((e) => this.#log("hata", "agent zamanlayıcı hatası", { hata: (e as Error).message }));
    const sahipsiz = (await this.#db.query<{ id: string }>("SELECT id FROM otomasyon_calismasi WHERE durum = 'ÇALIŞIYOR'")).rows.map((x) => Number(x.id)).filter((x) => !this.#suren.has(x));
    await this.#toparla(sahipsiz.filter((x) => this.#kuskulu.has(x)));
    this.#kuskulu = new Set(sahipsiz);
    if (Date.now() - this.#sonTemizlik > 86_400_000) {
      this.#sonTemizlik = Date.now();
      await this.#db.query("DELETE FROM otomasyon_calismasi WHERE bitis < now() - make_interval(days => $1) AND durum IN ('BİTTİ','HATA','DURDURULDU') AND ust_id IS NULL", [SAKLAMA_GUN]);
      await this.#db.query("DELETE FROM otomasyon_gorulen WHERE zaman < now() - interval '800 days'");
    }
    this.pompala();
  }

  // ---------- Yürütme ----------
  pompala(): void {
    this.#yeniIs = true;
    while (!this.#kapali && this.#isciler.size < ES_ZAMANLI) {
      const p: Promise<void> = this.#isci().catch((e) => this.#log("hata", "otomasyon işçisi hatası", { hata: (e as Error).message })).finally(() => { this.#isciler.delete(p); });
      this.#isciler.add(p);
    }
  }
  async #isci(): Promise<void> {
    do {
      this.#yeniIs = false;
      while (!this.#kapali) {
        const r = (await this.#db.query<CalismaSatiri>(`UPDATE otomasyon_calismasi SET durum = 'ÇALIŞIYOR', uyanma = NULL WHERE id = (
          SELECT id FROM otomasyon_calismasi WHERE durum = 'SIRADA' OR (durum = 'BEKLİYOR' AND uyanma <= now()) ORDER BY COALESCE(uyanma, baslangic), id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows[0];
        if (!r) break;
        this.#suren.add(Number(r.id));
        await this.#yurut(r).catch(async (e) => {
          this.#log("hata", "otomasyon çalışması hatası", { calismaId: Number(r.id), hata: (e as Error).message });
          await this.#bitir(r, r.durum_verisi, "HATA", hataMetni(e), null).catch(async (x) => {
            // Verisi yazılamayan çalışma ÇALIŞIYOR'da kalıp sürekli yeniden başlamasın
            this.#log("hata", "otomasyon çalışması kapatılamadı", { calismaId: Number(r.id), hata: (x as Error).message });
            await this.#db.query("UPDATE otomasyon_calismasi SET durum = 'HATA', hata = 'Çalışmanın verisi kaydedilemedi', bitis = now(), uyanma = NULL WHERE id = $1 AND durum = 'ÇALIŞIYOR'", [r.id]).catch(() => {});
          });
        });
        this.#durdurulan.delete(Number(r.id));
        this.#suren.delete(Number(r.id));
      }
    } while (this.#yeniIs && !this.#kapali);
  }

  async #yurut(r: CalismaSatiri): Promise<void> {
    const calismaId = Number(r.id), akisId = Number(r.akis_id), zincir = [...r.zincir.map(Number), akisId], durum = r.durum_verisi;
    const akis = (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE id = $1", [akisId])).rows[0];
    if (!akis) return;
    const cizim = await this.#cizim(akisId, r.surum), sira = siralama(cizim), dugumler = new Map(cizim.nodes.map((n) => [n.id, n]));
    if (!sira) return this.#bitir(r, durum, "HATA", "Akışın bağlantıları daire çiziyor", null);
    const sahip = await kullaniciKimligi(this.#db, no(akis.sahip_id));
    if (!sahip) return this.#bitir(r, durum, "HATA", "Akışın sahibi etkin bir kullanıcı değil. Akışı yayımlayan kişi sahibi olur.", null);
    const eksik = gerekenIzinler(cizim).filter((i) => !izinVar(sahip, i));
    if (eksik.length) return this.#bitir(r, durum, "HATA", `Akışın sahibinin (${sahip.adSoyad}) izni eksik: ${eksik.join(", ")}`, null);
    const o: Ortam = { c: this.baglam(sahip, zincir), akisFirma: no(akis.firma_id), bugun: istanbulTarihi(new Date()) };

    const altHata = await this.#bekleyenleriCoz(r, cizim, durum);
    if (altHata) return this.#bitir(r, durum, "HATA", altHata.mesaj, altHata.dugum);

    while (durum.kuyruk.length) {
      if (this.#kapali) { await this.#db.query("UPDATE otomasyon_calismasi SET durum = 'SIRADA', durum_verisi = $2 WHERE id = $1 AND durum = 'ÇALIŞIYOR'", [calismaId, JSON.stringify(durum)]); return; }
      const is = siradakiIs(cizim, sira, durum);
      if (!is) break; // kalanlar bekleyen dalları bekliyor (Birleştir)
      const d = dugumler.get(is.dugum), ad = d ? dugumAdi(d) : is.dugum;
      if (!d) return this.#bitir(r, durum, "HATA", "Akışta olmayan bir adıma kayıt geldi", is.dugum);
      // Kuyruk normalleşti (birleşen kayıtlar tek iş); yazan adım yarıda kalırsa `biten` bu sıraya göre okunur.
      const adimId = await islem(this.#db, async (q) => {
        if (!(await q.query("UPDATE otomasyon_calismasi SET durum_verisi = $2 WHERE id = $1 AND durum = 'ÇALIŞIYOR'", [calismaId, JSON.stringify(durum)])).rowCount) return null;
        return Number((await q.query<{ id: string }>("INSERT INTO otomasyon_adimi (calisma_id, dugum_id, dugum_adi, durum, giren, giren_ornek, yazan) VALUES ($1,$2,$3,'ÇALIŞIYOR',$4,$5,$6) RETURNING id",
          [calismaId, d.id, ad, is.ogeler.length, JSON.stringify(ornek(is.ogeler)), EYLEM.has(d.data.tur)])).rows[0]!.id);
      });
      if (adimId === null) return; // durduruldu
      let s: AdimSonucu;
      if (d.data.tur === "dur" && !d.data.kapali) s = { ...BOS(), hatalar: is.ogeler.map((oge) => ({ oge, mesaj: durMesaji(tamAyarli(d), is.ogeler[0]) })) };
      else {
        try {
          s = await adimCalistir(o, d, is.ogeler, { deneme: false, akisAdi: akis.ad, dur: () => this.#durdurulan.has(calismaId),
            yapildi: async (oge) => { await this.#db.query("UPDATE otomasyon_adimi SET biten = biten || $2::jsonb WHERE id = $1", [adimId, JSON.stringify([oge])]); } });
        } catch (e) { this.#log("uyari", "otomasyon adımı hatası", { calismaId, adim: ad, hata: (e as Error).message }); s = { ...BOS(), hatalar: is.ogeler.map((oge) => ({ oge, mesaj: hataMetni(e) })) }; }
      }
      durum.kuyruk = durum.kuyruk.filter((x) => x !== is);
      const hata = await this.#adimiYaz(r, akis, cizim, durum, d, is, s, adimId, zincir);
      if (hata === "durdu") return;
      if (hata) return this.#bitir(r, durum, "HATA", hata, d.id);
    }
    await this.#bitir(r, durum, durum.kuyruk.length || durum.bekleyen.length ? "BEKLİYOR" : "BİTTİ", null, null);
  }

  /** Adımın sonucunu tek işlemde yazar: kuyruk, bekleyenler, öneriler, alt çalışmalar, adım kaydı. Dönen ileti çalışmayı durdurur. */
  async #adimiYaz(r: CalismaSatiri, akis: AkisSatiri, cizim: AkisCizimi, durum: CalismaDurumu, d: AkisDugum, is: Is, s: AdimSonucu, adimId: number, zincir: number[]): Promise<string | null> {
    const h: HataAyari = { deneme: 0, bekleDk: 5, sonra: "dur", ...d.data.hata }, hatali = s.hatalar.map((x) => x.oge), ilk = s.hatalar[0]?.mesaj ?? "";
    const ozet = s.hatalar.length > 1 ? `${s.hatalar.length} kayıtta hata. İlki: ${ilk}` : ilk;
    const onceki = structuredClone({ kuyruk: [is, ...durum.kuyruk], bekleyen: durum.bekleyen });
    let durdur: string | null = null, mesaj: string | null = null, altlar: Array<{ akis: AkisSatiri; ogeler: Oge[]; zincir: number[] }> = [];
    const tekrar = s.hatalar.length > 0 && d.data.tur !== "dur" && (is.deneme ?? 0) < Math.min(10, Number(h.deneme) || 0);
    if (tekrar) {
      durum.bekleyen.push({ tur: "sure", dugum: d.id, uyanma: new Date(Date.now() + Math.max(1, Number(h.bekleDk) || 1) * 60_000).toISOString(), ogeler: hatali, tekrar: (is.deneme ?? 0) + 1 });
      mesaj = `${ozet} (${(is.deneme ?? 0) + 1}. yeniden deneme bekleniyor)`;
    } else if (s.hatalar.length) {
      mesaj = ozet;
      if (d.data.tur !== "dur" && h.sonra === "dal") s.cikan.hata = s.hatalar.map((x) => ({ ...x.oge, hataMesaji: x.mesaj }));
      else if (d.data.tur === "dur" || h.sonra !== "devam") { durdur = ozet; durum.kuyruk.unshift({ dugum: d.id, ogeler: hatali }); }
    }
    if (s.alt.length) {
      try { altlar = await this.#altHazirla(akis, d, s.alt, zincir); }
      catch (e) { durdur = mesaj = hataMetni(e); s.alt = []; s.cikan = {}; durum.kuyruk.unshift({ dugum: d.id, ogeler: is.ogeler }); }
    }
    ilerlet(cizim, durum, d.id, s.cikan);
    for (const b of s.bekleyen) durum.bekleyen.push({ tur: "sure", dugum: d.id, uyanma: b.uyanma.toISOString(), ogeler: b.ogeler });
    const bekler = s.bekleyen.length + s.oneriler.filter((x) => x.bekle).length + (altlar.length && d.data.ayar.bekle !== false ? altlar.length : 0) + (tekrar ? 1 : 0) > 0;
    const yazildi = await islem(this.#db, async (q) => {
      for (const x of s.oneriler) {
        const id = await oneriYaz(q, { akis, calismaId: Number(r.id), dugumId: d.id, ...x });
        if (x.bekle) durum.bekleyen.push({ tur: "onay", dugum: d.id, oneriId: id, oge: x.oge });
      }
      for (const x of altlar) {
        const c = tetikDugumu(await this.#cizim(Number(x.akis.id), x.akis.surum))!;
        const bekle = d.data.ayar.bekle !== false;
        const id = Number((await q.query<{ id: string }>("INSERT INTO otomasyon_calismasi (akis_id, surum, baslatan, neden, kayit_sayisi, durum_verisi, zincir, ust_id) VALUES ($1,$2,'alt',$3,$4,$5,$6,$7) RETURNING id",
          [x.akis.id, x.akis.surum, akis.ad, x.ogeler.length, JSON.stringify({ kuyruk: [{ dugum: c.id, ogeler: x.ogeler }], bekleyen: [] }), x.zincir, bekle ? r.id : null])).rows[0]!.id);
        if (bekle) durum.bekleyen.push({ tur: "alt", dugum: d.id, calismaId: id, ogeler: x.ogeler });
      }
      await q.query("UPDATE otomasyon_adimi SET durum = $2, cikan = $3, cikan_ornek = $4, mesaj = $5, bitis = now() WHERE id = $1", [adimId, durdur ? "HATA" : bekler ? "BEKLİYOR" : "TAMAM",
        JSON.stringify(Object.fromEntries(Object.entries(s.cikan).map(([k, l]) => [k, l.length]))), JSON.stringify(Object.fromEntries(Object.entries(s.cikan).map(([k, l]) => [k, ornek(l)]))), mesaj]);
      return (await q.query("UPDATE otomasyon_calismasi SET durum_verisi = $2 WHERE id = $1 AND durum = 'ÇALIŞIYOR'", [r.id, JSON.stringify(durum)])).rowCount;
    }).catch((e) => {
      // Sorular ve alt çalışmalar yazılamadıysa adım hiç yapılmamış sayılır; yapılmış iş ise bir daha yapılmaz.
      if (s.oneriler.length || altlar.length) Object.assign(durum, onceki);
      throw e;
    });
    if (altlar.length) this.pompala();
    // Durdurulmuşsa az önce açılan sorular da düşer.
    if (!yazildi) { await this.#acikOnerileriDusur(durum); return "durdu"; }
    return durdur;
  }
  async #altHazirla(akis: AkisSatiri, d: AkisDugum, gruplar: Oge[][], zincir: number[]): Promise<Array<{ akis: AkisSatiri; ogeler: Oge[]; zincir: number[] }>> {
    const id = Number(d.data.ayar.akisId), hedef = (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE id = $1", [id])).rows[0];
    if (!hedef || hedef.surum === null) throw new HttpHatasi(422, "akis-yok", "Çağrılan akış bulunamadı ya da yayımlanmamış");
    if (hedef.tetik !== "elle") throw new HttpHatasi(422, "akis-tetik", `“${hedef.ad}” akışı başka akıştan çağrılamaz (tetikleyicisi “Elle ya da başka akıştan” olmalı)`);
    if (zincir.includes(id) || zincir.length >= ZINCIR_AZAMI) throw new HttpHatasi(422, "akis-dongu", "Akışlar birbirini döngüde çağırıyor");
    const sahip = await kullaniciKimligi(this.#db, no(akis.sahip_id)), f = no(hedef.firma_id);
    if (!sahip || !(f === null ? sahip.tumFirmalar : firmaErisimi(sahip, f))) throw new HttpHatasi(403, "firma-izni-yok", `“${hedef.ad}” akışını çağırma yetkisi yok`);
    return gruplar.map((ogeler) => ({ akis: hedef, ogeler: ogeler.map((o) => ({ ...anOgesi(), ...o })), zincir }));
  }

  /** Kararı verilmiş soruları, süresi gelen beklemeleri ve biten alt çalışmaları kuyruğa alır. */
  async #bekleyenleriCoz(r: CalismaSatiri, cizim: AkisCizimi, durum: CalismaDurumu): Promise<{ dugum: string; mesaj: string } | null> {
    if (!durum.bekleyen.length) return null;
    const simdi = Date.now(), kalan: Bekleyen[] = [], onayli = durum.bekleyen.filter((b) => b.tur === "onay"), alt = durum.bekleyen.filter((b) => b.tur === "alt");
    let hata: { dugum: string; mesaj: string } | null = null;
    const gecen = new Map<string, Record<string, Oge[]>>(), gecir = (dugum: string, cikis: string, l: Oge[]) => { ilerlet(cizim, durum, dugum, { [cikis]: l }); const g = gecen.get(dugum) ?? {}; (g[cikis] ??= []).push(...l); gecen.set(dugum, g); };
    await islem(this.#db, async (q) => {
      const idler = onayli.map((b) => b.oneriId);
      if (idler.length) await q.query("UPDATE otomasyon_onerisi SET durum = 'SÜRESİ DOLDU', cikis = 'sureDoldu', ek = '{}' WHERE id = ANY($1) AND durum = 'BEKLİYOR' AND son_zaman <= now()", [idler]);
      const karar = new Map((idler.length ? (await q.query<{ id: string; cikis: string; ek: Oge | null }>("UPDATE otomasyon_onerisi SET islendi = TRUE WHERE id = ANY($1) AND cikis IS NOT NULL AND durum NOT IN ('BEKLİYOR','UYGULANIYOR','HATA') RETURNING id, cikis, ek", [idler])).rows : []).map((x) => [Number(x.id), x]));
      const altDurum = new Map((alt.length ? (await q.query<{ id: string; durum: string; hata: string | null; ad: string }>("SELECT c.id, c.durum, c.hata, a.ad FROM otomasyon_calismasi c JOIN otomasyon_akisi a ON a.id = c.akis_id WHERE c.id = ANY($1)", [alt.map((b) => b.calismaId)])).rows : []).map((x) => [Number(x.id), x]));
      for (const b of durum.bekleyen) {
        if (b.tur === "onay") {
          const k = karar.get(b.oneriId);
          if (k) gecir(b.dugum, k.cikis, [{ ...b.oge, ...(k.ek ?? {}) }]); else kalan.push(b);
        } else if (b.tur === "sure") {
          if (Date.parse(b.uyanma) > simdi) kalan.push(b);
          else if (b.tekrar) durum.kuyruk.push({ dugum: b.dugum, ogeler: b.ogeler, deneme: b.tekrar });
          else gecir(b.dugum, "cikis", b.ogeler);
        } else {
          const x = altDurum.get(b.calismaId);
          if (x?.durum === "BİTTİ") gecir(b.dugum, "cikis", b.ogeler);
          else if (!x || x.durum === "HATA" || x.durum === "DURDURULDU") { durum.kuyruk.unshift({ dugum: b.dugum, ogeler: b.ogeler }); hata ??= { dugum: b.dugum, mesaj: `Çağrılan akış ${x?.durum === "HATA" ? "hata verdi" : "bitmedi"}${x ? ` (${x.ad}${x.hata ? `: ${x.hata}` : ""})` : ""}` }; }
          else kalan.push(b);
        }
      }
      durum.bekleyen = kalan;
      // Beklemeden çıkan kayıtlar, bekleten adımın geçmişine de işlenir.
      for (const [dugum, g] of gecen) {
        const x = (await q.query<{ id: string; cikan: Record<string, number>; cikan_ornek: Record<string, Oge[]> }>("SELECT id, cikan, cikan_ornek FROM otomasyon_adimi WHERE calisma_id = $1 AND dugum_id = $2 ORDER BY id DESC LIMIT 1", [r.id, dugum])).rows[0];
        if (!x) continue;
        for (const [k, l] of Object.entries(g)) { x.cikan[k] = (x.cikan[k] ?? 0) + l.length; x.cikan_ornek[k] = ornek([...(x.cikan_ornek[k] ?? []), ...l]); }
        await q.query("UPDATE otomasyon_adimi SET cikan = $2, cikan_ornek = $3, durum = $4, bitis = now() WHERE id = $1", [x.id, JSON.stringify(x.cikan), JSON.stringify(x.cikan_ornek), kalan.some((b) => b.dugum === dugum) ? "BEKLİYOR" : "TAMAM"]);
      }
      await q.query("UPDATE otomasyon_calismasi SET durum_verisi = $2 WHERE id = $1 AND durum = 'ÇALIŞIYOR'", [r.id, JSON.stringify(durum)]);
    });
    return hata;
  }

  async #bitir(r: CalismaSatiri, durum: CalismaDurumu, hal: "BİTTİ" | "BEKLİYOR" | "HATA", hata: string | null, dugum: string | null): Promise<void> {
    const oneriler = durum.bekleyen.flatMap((b) => (b.tur === "onay" ? [b.oneriId] : [])), altlar = durum.bekleyen.flatMap((b) => (b.tur === "alt" ? [b.calismaId] : []));
    const sure = Math.min(...durum.bekleyen.flatMap((b) => (b.tur === "sure" ? [Date.parse(b.uyanma)] : [])));
    // Bu sırada verilmiş bir karar ya da biten alt çalışma varsa hemen uyanır.
    const n = (await this.#db.query(`UPDATE otomasyon_calismasi SET durum = $2, durum_verisi = $3, hata = $4, hata_dugumu = $5, bitis = CASE WHEN $2 = 'BEKLİYOR' THEN NULL ELSE now() END,
        uyanma = CASE WHEN $2 <> 'BEKLİYOR' THEN NULL
          WHEN EXISTS (SELECT 1 FROM otomasyon_onerisi x WHERE x.id = ANY($7) AND x.cikis IS NOT NULL AND NOT x.islendi) OR EXISTS (SELECT 1 FROM otomasyon_calismasi y WHERE y.id = ANY($8) AND y.durum IN ('BİTTİ','HATA','DURDURULDU')) THEN now()
          ELSE LEAST($6::timestamptz, (SELECT min(son_zaman) FROM otomasyon_onerisi x WHERE x.id = ANY($7) AND x.durum = 'BEKLİYOR')) END
      WHERE id = $1 AND durum = 'ÇALIŞIYOR'`, [r.id, hal, JSON.stringify(durum), hata, dugum, Number.isFinite(sure) ? new Date(sure) : null, oneriler, altlar])).rowCount;
    if (!n || hal === "BEKLİYOR") { if (n) this.#yeniIs = true; return; }
    await this.#ustuUyandir(r.ust_id);
    if (hal === "HATA") {
      const d = (await this.#cizim(Number(r.akis_id), r.surum).catch(() => null))?.nodes.find((x) => x.id === dugum);
      await this.#hataBildir(r, d ? dugumAdi(d) : "", hata ?? "");
    }
  }
  async #ustuUyandir(ustId: string | number | null): Promise<void> { if (ustId !== null) { await this.uyandir(Number(ustId)); } }
  /** Karar verildi ya da alt çalışma bitti: bekleyen çalışma hemen bakılacaklar arasına girer. */
  async uyandir(calismaId: number): Promise<void> {
    await this.#db.query("UPDATE otomasyon_calismasi SET uyanma = now() WHERE id = $1 AND durum IN ('BEKLİYOR','ÇALIŞIYOR')", [calismaId]);
    this.pompala();
  }

  /** Hata: "Bir akış hata verince" akışları başlar; hiçbiri yoksa sahibin onay kutusuna bir uyarı düşer. */
  async #hataBildir(r: CalismaSatiri, adim: string, mesaj: string): Promise<void> {
    try {
      const akis = (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE id = $1", [r.akis_id])).rows[0], zincir = [...r.zincir.map(Number), Number(r.akis_id)];
      if (!akis) return;
      const oge: Oge = { ...anOgesi(), akisAdi: akis.ad, adim, hata: mesaj, calismaNo: Number(r.id) };
      let n = 0;
      for (const h of (await this.#db.query<AkisSatiri>("SELECT * FROM otomasyon_akisi WHERE acik AND tetik = 'hata' AND sahip_id IS NOT DISTINCT FROM $1 AND NOT id = ANY($2)", [akis.sahip_id, zincir])).rows) {
        const hedef = Number(tetikDugumu(await this.#cizim(Number(h.id), h.surum))!.data.ayar.akisId) || null;
        if ((hedef === null || hedef === Number(akis.id)) && zincir.length < ZINCIR_AZAMI) { await this.calismaAc({ akis: h, ogeler: [oge], baslatan: "hata", neden: akis.ad, zincir }); n++; }
      }
      if (n || (await this.#db.query("SELECT 1 FROM otomasyon_onerisi WHERE akis_id = $1 AND durum = 'BEKLİYOR' AND eylem->>'akisHatasi' = 'true' LIMIT 1", [akis.id])).rowCount) return;
      await oneriYaz(this.#db, { akis, calismaId: Number(r.id), dugumId: "hata", atanan: no(akis.sahip_id), son: null, oge, eylem: { tur: "uyari", akisHatasi: true, metin: `“${akis.ad}” akışı durdu`, aciklama: `${adim ? `${adim}: ` : ""}${mesaj}`, ozet: [["Çalışma", `#${r.id}`]] } });
    } catch (e) { this.#log("hata", "otomasyon hata bildirimi yazılamadı", { calismaId: Number(r.id), hata: (e as Error).message }); }
  }

  // ---------- Elle yönetim ----------
  async #acikOnerileriDusur(durum: CalismaDurumu): Promise<void> {
    const l = durum.bekleyen.flatMap((b) => (b.tur === "onay" ? [b.oneriId] : []));
    if (l.length) await this.#db.query("UPDATE otomasyon_onerisi SET durum = 'DÜŞTÜ', sonuc = 'Çalışma durduruldu' WHERE id = ANY($1) AND durum IN ('BEKLİYOR','HATA')", [l]);
  }
  async calismayiDurdur(id: number): Promise<boolean> {
    this.#durdurulan.add(id);
    const r = (await this.#db.query<CalismaSatiri>("UPDATE otomasyon_calismasi SET durum = 'DURDURULDU', uyanma = NULL, bitis = now() WHERE id = $1 AND durum IN ('SIRADA','ÇALIŞIYOR','BEKLİYOR','HATA') RETURNING *", [id])).rows[0];
    if (!r) { this.#durdurulan.delete(id); return false; }
    await this.#acikOnerileriDusur(r.durum_verisi);
    for (const x of (await this.#db.query<{ id: string }>("SELECT id FROM otomasyon_calismasi WHERE ust_id = $1 AND durum IN ('SIRADA','ÇALIŞIYOR','BEKLİYOR')", [id])).rows) await this.calismayiDurdur(Number(x.id));
    await this.#ustuUyandir(r.ust_id);
    return true;
  }
  /** Hatayla duran çalışma, hata veren kayıtlardan sürer. */
  async surdur(id: number): Promise<boolean> {
    this.#durdurulan.delete(id);
    const n = (await this.#db.query("UPDATE otomasyon_calismasi SET durum = 'SIRADA', hata = NULL, hata_dugumu = NULL, bitis = NULL WHERE id = $1 AND durum = 'HATA'", [id])).rowCount;
    if (n) this.pompala();
    return Boolean(n);
  }
}

const EYLEM = new Set(["gorev", "takvim", "ileti", "not", "belge", "agent"]);
const BOS = (): AdimSonucu => ({ cikan: {}, hatalar: [], oneriler: [], bekleyen: [], alt: [], onizleme: [] });

/** Çıkışlardaki kayıtları bağlı adımların kuyruğuna koyar; bağlı olmayan çıkışın kayıtları düşer. */
export function ilerlet(c: AkisCizimi, durum: { kuyruk: Is[] }, dugum: string, cikan: Record<string, Oge[]>): void {
  for (const e of c.edges) if (e.source === dugum) { const l = cikan[e.sourceHandle || "cikis"]; if (l?.length) durum.kuyruk.push({ dugum: e.target, ogeler: l, bag: e.id }); }
}
/** Sıradaki iş: akışta en önde olan adım. Aynı adıma gelen işler birleşir; Birleştir adımı önündeki dallar bitene kadar bekler. Kuyruğu yerinde günceller. */
export function siradakiIs(c: AkisCizimi, sira: Map<string, number>, durum: CalismaDurumu): Is | null {
  const bekleyen = new Set(durum.bekleyen.map((b) => b.dugum)), tur = new Map(c.nodes.map((n) => [n.id, n.data.tur]));
  const dugum = [...new Set(durum.kuyruk.map((x) => x.dugum))].sort((x, y) => (sira.get(x) ?? 0) - (sira.get(y) ?? 0))
    .find((id) => tur.get(id) !== "birlestir" || ![...oncekiler(c, id)].some((x) => bekleyen.has(x)));
  if (dugum === undefined) return null;
  const isler = durum.kuyruk.filter((x) => x.dugum === dugum), tekrar = isler.find((x) => x.deneme);
  const alinan = tekrar ? [tekrar] : isler, is: Is = { dugum, ogeler: ogeleriBirlestir(alinan.map((x) => x.ogeler)), ...(tekrar ? { deneme: tekrar.deneme } : {}) };
  durum.kuyruk = [is, ...durum.kuyruk.filter((x) => !alinan.includes(x))];
  return is;
}

/** Taslağı yeni sürüm olarak yayımlar ve açar. */
export async function yayimla(q: Sorgulayici, akisId: number, cizim: AkisCizimi, kullanici: string): Promise<number> {
  const surum = Number((await q.query<{ no: number }>("INSERT INTO otomasyon_surumu (akis_id, no, cizim, yayimlayan) SELECT $1, COALESCE(max(no), 0) + 1, $2::jsonb, $3 FROM otomasyon_surumu WHERE akis_id = $1 RETURNING no", [akisId, JSON.stringify(cizim), kullanici])).rows[0]!.no);
  const t = tetikSutunlari(cizim);
  await q.query("UPDATE otomasyon_akisi SET surum = $2, acik = TRUE, tetik = $3, olay = $4, sonraki = $5, izleme_zamani = now(), guncelleme = now() WHERE id = $1", [akisId, surum, t.tetik, t.olay, t.sonraki]);
  return surum;
}

/** Onay kutusuna kayıt; `akis.id` boşsa öneri bir akıştan değil agenttan gelmiştir. */
export async function oneriYaz(q: Pick<Sorgulayici, "query">, x: { akis: Pick<AkisSatiri, "ad" | "firma_id" | "olay" | "tetik"> & { id: string | null }; calismaId: number | null; dugumId: string; eylem: { tur: string; [k: string]: unknown }; oge: Oge; atanan: number | null; son: Date | null }): Promise<number> {
  const degerler = Object.fromEntries(Object.entries(x.oge).filter(([k]) => !k.startsWith("_"))), tarih = String(x.oge._tarih ?? istanbulTarihi(new Date()));
  const vade = [x.eylem.sonTarih, x.eylem.vade, x.eylem.tarih].find((v) => typeof v === "string") ?? null;
  return Number((await q.query<{ id: string }>(
    `INSERT INTO otomasyon_onerisi (kural_adi, akis_id, calisma_id, firma_id, personel_id, tetik, olay_anahtari, olay_tarihi, dugum_id, eylem, degerler, vade, atanan_id, son_zaman)
     VALUES ($1,$2,$3,COALESCE((SELECT id FROM firma WHERE id = $4), $5),(SELECT id FROM personel WHERE id = $6),$7,$8,$9,$10,$11,$12,$13,(SELECT id FROM kullanici WHERE id = $14),$15) RETURNING id`,
    [x.akis.ad, x.akis.id, x.calismaId, Number(x.oge.firmaId) || null, x.akis.firma_id, Number(x.oge.personelId) || null, x.akis.olay ?? x.akis.tetik ?? "elle", String(x.oge._anahtar ?? `calisma:${x.calismaId}`), tarih, x.dugumId,
      JSON.stringify(x.eylem), JSON.stringify(degerler), vade, x.atanan, x.son])).rows[0]!.id);
}

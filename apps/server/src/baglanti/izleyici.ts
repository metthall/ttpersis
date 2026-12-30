/**
 * Dışarıdan gelenleri izler: Telegram iletileri, klasöre konan dosyalar, gelen e-postalar. Hepsi `baglanti_olayi` tablosuna yazılır;
 * otomasyon oradan okur (otomasyon/olaylar.ts). Dakikada bir çalışır, otomasyonun zamanlayıcısını bekletmez.
 */
import { istanbulTarihi, type Oge } from "@bordro/db/akis";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { baglantiSatiriOku, servisleriNormallestir } from "../google/oauth.js";
import { izinVar } from "../kimlik.js";
import { kullaniciKimligi } from "../otomasyon/ortak.js";
import type { Log } from "../log.js";
import { baglantilar, cagriYaz, durumYaz, sirCoz, type Baglanti } from "./depo.js";
import { epostaAra, epostaOku } from "./google-islem.js";
import { temizJson, temizYazi } from "./kayit.js";
import { dosyaIzi, dosyalar, KENDI_YAZDIGI } from "./klasor.js";
import { kisiAdi, telegramIstek, type TelegramIletisi } from "./telegram.js";

const ARA_MS = 55_000, GMAIL_IMLEC = "baglanti.gmail", EN_COK_POSTA = 1000, EN_COK_SOHBET = 50, OLAY_GUN = 30, GUNLUK_GUN = 90;

export const olayEkle = async (q: Sorgulayici, baglantiId: number | null, olay: string, anahtar: string, veri: Oge, zaman = new Date()): Promise<void> => {
  await q.query("INSERT INTO baglanti_olayi (baglanti_id, olay, anahtar, veri) VALUES ($1,$2,$3,$4) ON CONFLICT (olay, anahtar) DO NOTHING", [baglantiId, olay, anahtar, temizJson({ ...veri, gelisTarihi: istanbulTarihi(zaman) })]);
};

async function telegram(db: Havuz, b: Baglanti): Promise<void> {
  const s = sirCoz(b), bot = s.anahtar?.split(":")[0] ?? "", sira = Number(b.imlec.sira ?? 0);
  const l = await telegramIstek<TelegramIletisi[]>(s, "getUpdates", { offset: sira, timeout: 0, limit: 100, allowed_updates: ["message"] });
  if (!l.length) return;
  await islem(db, async (q) => {
    const r = (await q.query<{ ayar: Baglanti["ayar"]; sir: string | null }>("SELECT ayar, sir FROM baglanti WHERE id = $1 FOR UPDATE", [b.id])).rows[0];
    if (!r || r.sir !== b.sir) return; // bu sırada bot değişmiş olabilir; sonraki turda yeniden okunur
    const sohbetler = r.ayar.sohbetler ?? [];
    for (const { message: m } of l) {
      if (!m) continue;
      const id = String(m.chat.id), ad = temizYazi(kisiAdi(m.chat).slice(0, 80)); let x = sohbetler.find((y) => y.id === id);
      if (!x) {
        // Liste dolunca en eski izinsiz sohbet düşer; yabancılar yer kaplayıp gerçek sohbeti engelleyemez
        if (sohbetler.length >= EN_COK_SOHBET) { const i = sohbetler.findIndex((y) => !y.izinli); if (i < 0) continue; sohbetler.splice(i, 1); }
        sohbetler.push(x = { id, ad, izinli: false });
      }
      if (!x?.izinli || !(m.text ?? m.caption)) continue; // izinsiz sohbetin iletisi saklanmaz
      await olayEkle(q, b.id, "telegramIleti", `${b.id}:${bot}:${id}:${m.message_id}`, { baglanti: b.ad, sohbetAdi: x.ad, sohbet: id, gonderen: kisiAdi(m.from), metin: m.text ?? m.caption ?? "" }, new Date(m.date * 1000));
    }
    await q.query("UPDATE baglanti SET ayar = $2, imlec = $3 WHERE id = $1", [b.id, JSON.stringify({ ...r.ayar, sohbetler }), JSON.stringify({ sira: Math.max(...l.map((x) => x.update_id)) + 1 })]);
  });
}

/** İlk bakışta klasördekiler olay olmaz. Kopyalanması süren dosya, iki bakışta aynı kalınca bildirilir. */
async function klasor(db: Havuz, b: Baglanti): Promise<void> {
  const eski = b.imlec.gorulen as Record<string, string> | undefined, bekleyen = (b.imlec.bekleyen ?? {}) as Record<string, string>;
  const gorulen: Record<string, string> = {}, yeniBekleyen: Record<string, string> = {}, olaylar: Array<{ ad: string; boyut: number; iz: string }> = [];
  for (const d of await dosyalar(b)) {
    const iz = `${d.ms}:${d.boyut}`;
    if (!eski || eski[d.ad] === iz || KENDI_YAZDIGI.delete(dosyaIzi(b, d))) gorulen[d.ad] = iz;
    else if (bekleyen[d.ad] === iz) { gorulen[d.ad] = iz; olaylar.push({ ...d, iz }); }
    else { yeniBekleyen[d.ad] = iz; if (eski[d.ad]) gorulen[d.ad] = eski[d.ad]!; }
  }
  const imlec = { gorulen, bekleyen: yeniBekleyen };
  if (JSON.stringify(imlec) === JSON.stringify(b.imlec)) return;
  await islem(db, async (q) => {
    // Adres ya da desen değiştiyse (imleç sıfırlanır) bu bakışın sonucu yazılmaz
    if (!(await q.query("SELECT 1 FROM baglanti WHERE id = $1 AND acik AND adres = $2 AND ayar->>'desen' IS NOT DISTINCT FROM $3 FOR UPDATE", [b.id, b.adres, b.ayar.desen ?? null])).rowCount) return;
    for (const d of olaylar) await olayEkle(q, b.id, "klasorDosya", `${b.id}:${d.ad}:${d.iz}`, { baglanti: b.ad, dosyaAdi: d.ad, boyutKb: Math.ceil(d.boyut / 1024) });
    await q.query("UPDATE baglanti SET imlec = $2 WHERE id = $1", [b.id, JSON.stringify(imlec)]);
  });
}

/** Gelen kutusu yalnız, sahibinin izni olan açık bir akış istiyorsa okunur. İzleme bırakılınca imleç silinir: sonra açılan akış eski postaları yeni sanmaz. */
async function gmail(db: Havuz, log: Log, simdi: Date): Promise<void> {
  const g = await baglantiSatiriOku(db), imlecSil = () => db.query("DELETE FROM ayar WHERE anahtar = $1", [GMAIL_IMLEC]);
  if (!g || !servisleriNormallestir(g.etkin_servisler).gmailOku) { await imlecSil(); return; }
  const sahipler = (await db.query<{ sahip_id: string | null }>("SELECT DISTINCT sahip_id FROM otomasyon_akisi WHERE acik AND olay = 'gelenEposta'")).rows;
  let izinli = false;
  for (const x of sahipler) { const k = x.sahip_id === null ? null : await kullaniciKimligi(db, Number(x.sahip_id)); if (k && izinVar(k, "google.gmailOku")) { izinli = true; break; } }
  if (!izinli) { await imlecSil(); return; }
  if (g.durum !== "BAGLI") return; // geçici kopma: imleç durur, bağlanınca aradakiler alınır
  const hesap = g.hesap_eposta ?? "", sn = Math.floor(simdi.getTime() / 1000), kayitli = (await db.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [GMAIL_IMLEC])).rows[0]?.deger ?? "";
  const eski = kayitli.endsWith(`|${hesap}`) ? Number(kayitli.split("|")[0]) : 0;
  const imlecYaz = () => db.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [GMAIL_IMLEC, `${sn}|${hesap}`]);
  if (!eski) { await imlecYaz(); return; }
  // On dakika geriden bakılır; Gmail'in geç gösterdiği ileti kaçmaz, yinelenen anahtar yazılmaz
  const idler = await epostaAra(db, `in:inbox after:${eski - 600}`, EN_COK_POSTA);
  if (idler.length === EN_COK_POSTA) log("uyari", `gelen e-posta çok; en yeni ${EN_COK_POSTA} ileti alındı`, {});
  const var_ = new Set((await db.query<{ anahtar: string }>("SELECT anahtar FROM baglanti_olayi WHERE olay = 'gelenEposta' AND anahtar = ANY($1)", [idler])).rows.map((x) => x.anahtar));
  let okunan = 0, sonHata: unknown = null;
  for (const id of idler.filter((x) => !var_.has(x)).reverse()) {
    // Okunamayan tek ileti ötekileri durdurmaz; hiçbiri okunamadıysa sorun bağlantıdadır, imleç ilerlemez
    try {
      const p = await epostaOku(db, id); okunan++;
      if (p.zaman.getTime() < (eski - 600) * 1000) continue;
      await olayEkle(db, null, "gelenEposta", id, { postaId: id, gonderen: p.gonderen, konu: p.konu, metin: p.metin, ekler: p.ekler.join(", "), ekVar: p.ekler.length ? "EVET" : "HAYIR" }, p.zaman);
    } catch (e) { sonHata = e; log("uyari", "bir e-posta okunamadı", { hata: (e as Error).message }); }
  }
  if (sonHata && !okunan) throw sonHata;
  await imlecYaz();
}

export class BaglantiIzleyici {
  #son = 0;
  #temizlik = 0;
  #gmailHata = "";
  #suren: Promise<void> | null = null;
  constructor(readonly db: Havuz, readonly log: Log) {}
  /** Zamanlayıcıdan: süresi geldiyse başlatır, beklemez. */
  tik(): void { if (!this.#suren && Date.now() - this.#son >= ARA_MS) { this.#son = Date.now(); this.#suren = this.izle().catch((e) => this.log("hata", "bağlantı izleme hatası", { hata: (e as Error).message })).finally(() => { this.#suren = null; }); } }
  bekle(): Promise<void> { return this.#suren ?? Promise.resolve(); }

  /** Bir tur; bir bağlantının hatası ötekileri etkilemez. */
  async izle(simdi = new Date()): Promise<void> {
    await Promise.all((await baglantilar(this.db)).filter((b) => b.acik && (b.tur === "telegram" || b.tur === "klasor")).map(async (b) => {
      try { await (b.tur === "telegram" ? telegram : klasor)(this.db, b); if (b.sonHata) await durumYaz(this.db, b.id, null); } catch (e) {
        const m = (e as Error).message;
        if (m !== b.sonHata) { this.log("uyari", "bağlantı izlenemedi", { baglantiId: b.id, hata: m }); await durumYaz(this.db, b.id, m); }
      }
    }));
    await gmail(this.db, this.log, simdi).then(() => { this.#gmailHata = ""; }, async (e) => {
      const hata = (e as Error).message;
      if (hata === this.#gmailHata) return;
      this.#gmailHata = hata; this.log("uyari", "gelen e-postalar okunamadı", { hata });
      await cagriYaz(this.db, { baglanti: null, tur: "google", islem: "Gelen e-postaları izleme", yazan: false, kullanici: "sistem", ozet: "", hata, ms: 0 });
    });
    if (Date.now() - this.#temizlik > 86_400_000) {
      this.#temizlik = Date.now();
      await this.db.query("DELETE FROM baglanti_olayi WHERE zaman < now() - make_interval(days => $1)", [OLAY_GUN]);
      await this.db.query("DELETE FROM baglanti_gunlugu WHERE zaman < now() - make_interval(days => $1)", [GUNLUK_GUN]);
    }
  }
}

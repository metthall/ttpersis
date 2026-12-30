/**
 * Dışarıdan gelenleri izler: Telegram iletileri, klasöre konan dosyalar, gelen e-postalar. Hepsi `baglanti_olayi` tablosuna yazılır;
 * otomasyon oradan okur (otomasyon/olaylar.ts). Dakikada bir çalışır, otomasyonun zamanlayıcısını bekletmez.
 */
import { istanbulTarihi, type Oge } from "@bordro/db/akis";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { baglantiSatiriOku, servisleriNormallestir } from "../google/oauth.js";
import type { Log } from "../log.js";
import { baglantilar, durumYaz, sirCoz, type Baglanti } from "./depo.js";
import { epostaAra, epostaOku } from "./google-islem.js";
import { dosyalar } from "./klasor.js";
import { kisiAdi, telegramIstek, type TelegramIletisi } from "./telegram.js";

const ARA_MS = 55_000, GMAIL_IMLEC = "baglanti.gmail", EN_COK_POSTA = 200, OLAY_GUN = 30, GUNLUK_GUN = 90;

export const olayEkle = async (q: Sorgulayici, baglantiId: number | null, olay: string, anahtar: string, veri: Oge, zaman = new Date()): Promise<void> => {
  await q.query("INSERT INTO baglanti_olayi (baglanti_id, olay, anahtar, veri) VALUES ($1,$2,$3,$4) ON CONFLICT (olay, anahtar) DO NOTHING", [baglantiId, olay, anahtar, JSON.stringify({ ...veri, gelisTarihi: istanbulTarihi(zaman) })]);
};

async function telegram(db: Havuz, b: Baglanti): Promise<void> {
  const s = sirCoz(b), sira = Number(b.imlec.sira ?? 0);
  const l = await telegramIstek<TelegramIletisi[]>(s, "getUpdates", { offset: sira, timeout: 0, limit: 100, allowed_updates: ["message"] });
  if (!l.length) return;
  await islem(db, async (q) => {
    const r = (await q.query<{ ayar: Baglanti["ayar"] }>("SELECT ayar FROM baglanti WHERE id = $1 FOR UPDATE", [b.id])).rows[0];
    if (!r) return;
    const sohbetler = r.ayar.sohbetler ?? [];
    for (const { message: m } of l) {
      if (!m) continue;
      const id = String(m.chat.id), ad = kisiAdi(m.chat).slice(0, 80); let x = sohbetler.find((y) => y.id === id);
      if (!x && sohbetler.length < 50) sohbetler.push(x = { id, ad, izinli: false });
      if (!x?.izinli || !(m.text ?? m.caption)) continue; // izinsiz sohbetin iletisi saklanmaz
      await olayEkle(q, b.id, "telegramIleti", `${b.id}:${id}:${m.message_id}`, { baglanti: b.ad, sohbetAdi: x.ad, sohbet: id, gonderen: kisiAdi(m.from), metin: m.text ?? m.caption ?? "" }, new Date(m.date * 1000));
    }
    await q.query("UPDATE baglanti SET ayar = $2, imlec = $3 WHERE id = $1", [b.id, JSON.stringify({ ...r.ayar, sohbetler }), JSON.stringify({ sira: Math.max(...l.map((x) => x.update_id)) + 1 })]);
  });
}

/** İlk bakışta klasördekiler olay olmaz. Kopyalanması süren dosya, iki bakışta aynı kalınca bildirilir. */
async function klasor(db: Havuz, b: Baglanti): Promise<void> {
  const eski = b.imlec.gorulen as Record<string, string> | undefined, bekleyen = (b.imlec.bekleyen ?? {}) as Record<string, string>;
  const gorulen: Record<string, string> = {}, yeniBekleyen: Record<string, string> = {}, olaylar: Array<{ ad: string; boyut: number; iz: string }> = [];
  for (const d of (await dosyalar(b)).slice(0, 10_000)) {
    const iz = `${d.ms}:${d.boyut}`;
    if (!eski || eski[d.ad] === iz) gorulen[d.ad] = iz;
    else if (bekleyen[d.ad] === iz) { gorulen[d.ad] = iz; olaylar.push({ ...d, iz }); }
    else { yeniBekleyen[d.ad] = iz; if (eski[d.ad]) gorulen[d.ad] = eski[d.ad]!; }
  }
  const imlec = { gorulen, bekleyen: yeniBekleyen };
  if (JSON.stringify(imlec) === JSON.stringify(b.imlec)) return;
  await islem(db, async (q) => {
    for (const d of olaylar) await olayEkle(q, b.id, "klasorDosya", `${b.id}:${d.ad}:${d.iz}`, { baglanti: b.ad, dosyaAdi: d.ad, boyutKb: Math.ceil(d.boyut / 1024) });
    // Adres değiştiyse (imleç sıfırlanır) bu bakışın sonucu yazılmaz
    await q.query("UPDATE baglanti SET imlec = $2 WHERE id = $1 AND adres = $3", [b.id, JSON.stringify(imlec), b.adres]);
  });
}

/** Gelen kutusu yalnız bir akış istiyorsa okunur. */
async function gmail(db: Havuz, log: Log, simdi: Date): Promise<void> {
  const g = await baglantiSatiriOku(db);
  if (g?.durum !== "BAGLI" || !servisleriNormallestir(g.etkin_servisler).gmailOku) return;
  if (!(await db.query("SELECT 1 FROM otomasyon_akisi WHERE (acik AND olay = 'gelenEposta') OR taslak::text LIKE '%gelenEposta%' LIMIT 1")).rowCount) return;
  const sn = Math.floor(simdi.getTime() / 1000), eski = Number((await db.query<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = $1", [GMAIL_IMLEC])).rows[0]?.deger ?? 0);
  const imlecYaz = (q: Sorgulayici) => q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [GMAIL_IMLEC, String(sn)]);
  if (!eski) { await imlecYaz(db); return; }
  // On dakika geriden bakılır; Gmail'in geç gösterdiği ileti kaçmaz, yinelenen anahtar yazılmaz
  const idler = await epostaAra(db, `in:inbox after:${eski - 600}`, EN_COK_POSTA);
  if (idler.length === EN_COK_POSTA) log("uyari", "gelen e-posta çok; en yeni 200 ileti alındı", {});
  const var_ = new Set((await db.query<{ anahtar: string }>("SELECT anahtar FROM baglanti_olayi WHERE olay = 'gelenEposta' AND anahtar = ANY($1)", [idler])).rows.map((x) => x.anahtar));
  for (const id of idler.filter((x) => !var_.has(x)).reverse()) {
    const p = await epostaOku(db, id);
    if (p.zaman.getTime() < (eski - 600) * 1000) continue;
    await olayEkle(db, null, "gelenEposta", id, { postaId: id, gonderen: p.gonderen, konu: p.konu, metin: p.metin, ekler: p.ekler.join(", "), ekVar: p.ekler.length ? "EVET" : "HAYIR" }, p.zaman);
  }
  await imlecYaz(db);
}

export class BaglantiIzleyici {
  #son = 0;
  #temizlik = 0;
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
    await gmail(this.db, this.log, simdi).catch((e) => this.log("uyari", "gelen e-postalar okunamadı", { hata: (e as Error).message }));
    if (Date.now() - this.#temizlik > 86_400_000) {
      this.#temizlik = Date.now();
      await this.db.query("DELETE FROM baglanti_olayi WHERE zaman < now() - make_interval(days => $1)", [OLAY_GUN]);
      await this.db.query("DELETE FROM baglanti_gunlugu WHERE zaman < now() - make_interval(days => $1)", [GUNLUK_GUN]);
    }
  }
}

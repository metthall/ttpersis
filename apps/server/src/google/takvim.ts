/**
 * Kurumsal Google Takvim servisi: takvim listeleme, etkinlik okuma ve idempotent eşitleme.
 * Kişisel çalışma alanı etkinlikleri (`alan`, `gorev`, `evrak`) varsayılan olarak kurumsal takvime AKTARILMAZ.
 */
import { createHash } from "node:crypto";
import type { Havuz } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { ofisTakvimKanallari, type OfisKaynak, type OfisTakvimOgesi } from "../rpc/ofis-takvim.js";
import { baglantiSatiriOku, googleIstek, islemGunluguYaz } from "./oauth.js";

const VARSAYILAN_KAYNAKLAR: readonly OfisKaynak[] = ["etkinlik", "izin", "tatil", "odeme", "hukuk", "personel"];
const GUN = /^\d{4}-\d{2}-\d{2}$/;

/** Google Calendar tüm gün etkinliğinde `end.date` hariç tutulduğu için +1 gün ekler. */
export function tumGunBitis(tarih: string): string {
  const [y, a, g] = tarih.slice(0, 10).split("-").map(Number) as [number, number, number];
  const d = new Date(Date.UTC(y, a - 1, g + 1));
  return d.toISOString().slice(0, 10);
}

const ogeOzeti = (o: OfisTakvimOgesi): string =>
  createHash("sha256").update(JSON.stringify([o.baslik, o.baslangic, o.bitis, o.tumGun, o.aciklama ?? ""])).digest("hex");

function googleEtkinlikGovdesi(o: OfisTakvimOgesi): Record<string, unknown> {
  const desc = [o.aciklama ?? "", `Kaynak: TT Persis (${o.id})`].filter(Boolean).join("\n");
  if (o.tumGun) {
    return {
      summary: o.baslik,
      description: desc,
      start: { date: o.baslangic.slice(0, 10) },
      end: { date: tumGunBitis((o.bitis ?? o.baslangic).slice(0, 10)) },
    };
  }
  const bas = o.baslangic.length === 16 ? `${o.baslangic}:00` : o.baslangic;
  const bit = o.bitis ? (o.bitis.length === 16 ? `${o.bitis}:00` : o.bitis) : `${o.baslangic.slice(0, 10)}T${String(Math.min(23, Number(o.baslangic.slice(11, 13)) + 1)).padStart(2, "0")}:${o.baslangic.slice(14, 16)}:00`;
  return {
    summary: o.baslik,
    description: desc,
    start: { dateTime: bas, timeZone: "Europe/Istanbul" },
    end: { dateTime: bit, timeZone: "Europe/Istanbul" },
  };
}

export interface GoogleTakvimBilgisi { id: string; ad: string; birincil: boolean; erisim: string }

export async function takvimleriListele(db: Havuz): Promise<GoogleTakvimBilgisi[]> {
  const r = await googleIstek<{
    items?: Array<{ id: string; summary: string; primary?: boolean; accessRole?: string }>;
  }>(db, "takvim", "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=100");
  return (r.items ?? []).map((t) => ({
    id: t.id,
    ad: t.summary,
    birincil: Boolean(t.primary),
    erisim: t.accessRole ?? "reader",
  }));
}

export async function googleEtkinlikleriListele(
  db: Havuz,
  p: { bas: string; son: string; takvimId?: string | null },
): Promise<Array<{ id: string; baslik: string; baslangic: string; bitis: string | null; tumGun: boolean; url: string | null }>> {
  if (!GUN.test(p.bas) || !GUN.test(p.son) || p.son < p.bas) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli başlangıç ve bitiş tarihi (YYYY-AA-GG) girin");
  }
  const satir = await baglantiSatiriOku(db);
  const takvimId = p.takvimId || satir?.varsayilan_takvim_id || "primary";
  const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(takvimId)}/events`);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "250");
  url.searchParams.set("timeMin", `${p.bas}T00:00:00+03:00`);
  url.searchParams.set("timeMax", `${tumGunBitis(p.son)}T00:00:00+03:00`);
  const r = await googleIstek<{
    items?: Array<{
      id: string; summary?: string; htmlLink?: string;
      start?: { date?: string; dateTime?: string };
      end?: { date?: string; dateTime?: string };
    }>;
  }>(db, "takvim", url.toString());
  return (r.items ?? []).map((e) => {
    const tumGun = Boolean(e.start?.date && !e.start?.dateTime);
    return {
      id: e.id,
      baslik: e.summary ?? "(Başlıksız)",
      baslangic: (tumGun ? e.start?.date : e.start?.dateTime?.slice(0, 16)) ?? p.bas,
      bitis: tumGun ? (e.end?.date ?? null) : (e.end?.dateTime?.slice(0, 16) ?? null),
      tumGun,
      url: e.htmlLink ?? null,
    };
  });
}

export async function ofisTakviminiEsitle(
  db: Havuz,
  kimlik: Kimlik,
  ip: string | null,
  p: { bas: string; son: string; kaynaklar?: OfisKaynak[]; takvimId?: string | null },
): Promise<{ eklenen: number; guncellenen: number; degismeyen: number; toplam: number; takvimId: string }> {
  if (!GUN.test(p.bas) || !GUN.test(p.son) || p.son < p.bas) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli başlangıç ve bitiş tarihi (YYYY-AA-GG) girin");
  }
  const satir = await baglantiSatiriOku(db);
  const takvimId = p.takvimId || satir?.varsayilan_takvim_id || "primary";
  const seciliKaynaklar = new Set<OfisKaynak>(p.kaynaklar?.length ? p.kaynaklar : VARSAYILAN_KAYNAKLAR);

  const tumOgeler = await ofisTakvimKanallari.ofis(db, kimlik, [{ bas: p.bas, son: p.son }]);
  const ogeler = tumOgeler.filter((o) => seciliKaynaklar.has(o.kaynak));
  if (!ogeler.length) {
    return { eklenen: 0, guncellenen: 0, degismeyen: 0, toplam: 0, takvimId };
  }

  // N+1 önlemek için mevcut eşleşmeler tek sorguda okunur.
  const mevcutlar = new Map<string, { googleEventId: string; sonOzet: string }>();
  const m = await db.query<{ yerel_anahtar: string; google_event_id: string; son_ozet: string }>(
    "SELECT yerel_anahtar, google_event_id, son_ozet FROM google_takvim_eslesme WHERE takvim_id = $1 AND yerel_anahtar = ANY($2::text[])",
    [takvimId, ogeler.map((o) => o.id)],
  );
  for (const r of m.rows) mevcutlar.set(r.yerel_anahtar, { googleEventId: r.google_event_id, sonOzet: r.son_ozet });

  let eklenen = 0, guncellenen = 0, degismeyen = 0;
  const tabanUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(takvimId)}/events`;

  const olustur = async (o: OfisTakvimOgesi, ozet: string): Promise<void> => {
    const r = await googleIstek<{ id: string }>(db, "takvim", tabanUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(googleEtkinlikGovdesi(o)),
    });
    await db.query(
      `INSERT INTO google_takvim_eslesme (yerel_anahtar, takvim_id, google_event_id, son_ozet, guncelleme)
       VALUES ($1,$2,$3,$4,now())
       ON CONFLICT (yerel_anahtar, takvim_id) DO UPDATE SET google_event_id = EXCLUDED.google_event_id, son_ozet = EXCLUDED.son_ozet, guncelleme = now()`,
      [o.id, takvimId, r.id, ozet],
    );
    eklenen++;
  };

  try {
    for (const o of ogeler) {
      const ozet = ogeOzeti(o);
      const var_ = mevcutlar.get(o.id);
      if (var_ && var_.sonOzet === ozet) { degismeyen++; continue; }
      if (var_) {
        try {
          await googleIstek(db, "takvim", `${tabanUrl}/${encodeURIComponent(var_.googleEventId)}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(googleEtkinlikGovdesi(o)),
          });
          await db.query(
            "UPDATE google_takvim_eslesme SET son_ozet = $3, guncelleme = now() WHERE yerel_anahtar = $1 AND takvim_id = $2",
            [o.id, takvimId, ozet],
          );
          guncellenen++;
        } catch (e) {
          if (e instanceof HttpHatasi && (e.durum === 404 || e.message.includes("(410)"))) await olustur(o, ozet);
          else throw e;
        }
      } else {
        await olustur(o, ozet);
      }
    }
    await denetimYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      tablo: "google_baglanti",
      kayitId: 1,
      islem: "GÜNCELLE",
      olay: "GOOGLE_TAKVIM_ESITLENDI",
      yeni: { bas: p.bas, son: p.son, takvimId, eklenen, guncellenen, degismeyen },
      ip,
    });
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "TAKVIM",
      islem: "ESITLE",
      ozet: `${p.bas}..${p.son}: ${eklenen} yeni, ${guncellenen} güncelleme, ${degismeyen} aynı`,
      durum: "BASARILI",
      disId: takvimId,
    });
    return { eklenen, guncellenen, degismeyen, toplam: ogeler.length, takvimId };
  } catch (e) {
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "TAKVIM",
      islem: "ESITLE",
      ozet: `${p.bas}..${p.son}`,
      durum: "HATA",
      hata: (e as Error).message,
    }).catch(() => {});
    throw e;
  }
}

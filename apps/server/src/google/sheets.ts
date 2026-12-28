/**
 * Kurumsal Google Sheets servisi: Rapor Merkezi tablolarını biçimli yeni Sheet'e aktarma
 * ve Veri Kaynakları'nda paylaşıma kapalı özel Google Sheets tablolarını okuma.
 */
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { baglantiSatiriOku, googleIstek, islemGunluguYaz, servisleriNormallestir, SERVIS_KAPSAM } from "./oauth.js";

const AZAMI_SATIR = 20_000;
const AZAMI_SUTUN = 200;

export const sheetAktarT = z.object({
  baslik: z.string().trim().min(1, "Başlık boş olamaz").max(160),
  sayfaAdi: z.string().trim().min(1).max(80).optional(),
  sutunlar: z.array(z.string().max(120)).min(1, "En az bir sütun gerekli").max(AZAMI_SUTUN),
  satirlar: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).max(AZAMI_SATIR),
  klasorId: z.string().trim().max(160).nullish(),
});
export type SheetAktarGirdi = z.input<typeof sheetAktarT>;

/** 1-tabanlı sütun numarasını A1 harfine çevirir (1→A, 26→Z, 27→AA, 702→ZZ). */
export function sheetSutunHarfi(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error("Sütun numarası 1 veya daha büyük olmalı");
  let s = "";
  let k = n;
  while (k > 0) {
    const r = (k - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    k = Math.floor((k - 1) / 26);
  }
  return s;
}

/** Google Sheets bağlantısından `spreadsheetId` ve varsa `gid` çıkarır. */
export function sheetKimligiCoz(urlMetin: string): { spreadsheetId: string; gid: string | null } {
  let u: URL;
  try { u = new URL(urlMetin); } catch { throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli bir Google Sheets bağlantısı girin"); }
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
  if (u.hostname !== "docs.google.com" || !m) {
    throw new HttpHatasi(422, "gecersiz-girdi", "Geçerli bir docs.google.com/spreadsheets bağlantısı girin");
  }
  const gid = u.searchParams.get("gid") ?? /gid=(\d+)/.exec(u.hash)?.[1] ?? null;
  return { spreadsheetId: m[1]!, gid: gid && /^\d+$/.test(gid) ? gid : null };
}

const sayfaAdiTemiz = (ad?: string): string => (ad?.trim().replace(/[[\]*?:/\\]/g, " ").slice(0, 80) || "Rapor");

export async function sheetsAktar(
  db: Havuz,
  kimlik: Kimlik,
  ip: string | null,
  ham: unknown,
): Promise<{ id: string; ad: string; url: string; satirSayisi: number }> {
  const s = sheetAktarT.safeParse(ham);
  if (!s.success) throw new HttpHatasi(422, "gecersiz-girdi", s.error.issues[0]?.message ?? "Geçersiz tablo verisi");
  const g = s.data;
  const sayfa = sayfaAdiTemiz(g.sayfaAdi ?? g.baslik);

  try {
    const yeni = await googleIstek<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets?: Array<{ properties?: { sheetId?: number } }>;
    }>(db, "sheets", "https://sheets.googleapis.com/v4/spreadsheets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        properties: { title: g.baslik, locale: "tr_TR", timeZone: "Europe/Istanbul" },
        sheets: [{ properties: { title: sayfa, gridProperties: { frozenRowCount: 1 } } }],
      }),
    });

    const sonSutun = sheetSutunHarfi(g.sutunlar.length);
    const tumSatirlar = [g.sutunlar, ...g.satirlar.map((r) => g.sutunlar.map((_, i) => r[i] ?? ""))];
    const aralik = `'${sayfa.replace(/'/g, "''")}'!A1:${sonSutun}${tumSatirlar.length}`;

    await googleIstek(
      db,
      "sheets",
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(yeni.spreadsheetId)}/values/${encodeURIComponent(aralik)}?valueInputOption=USER_ENTERED`,
      { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ range: aralik, values: tumSatirlar }) },
    );

    const sheetId = yeni.sheets?.[0]?.properties?.sheetId ?? 0;
    await googleIstek(
      db,
      "sheets",
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(yeni.spreadsheetId)}:batchUpdate`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: g.sutunlar.length },
                cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.93, green: 0.95, blue: 0.98 } } },
                fields: "userEnteredFormat(textFormat.bold,backgroundColor)",
              },
            },
          ],
        }),
      },
    ).catch(() => {});

    // Varsayılan Drive klasörü ayarlıysa ve Drive izni varsa dosyayı o klasöre taşı (başarısız olursa tablo yine de geçerli).
    const satir = await baglantiSatiriOku(db);
    const hedefKlasor = g.klasorId ?? satir?.varsayilan_drive_klasor_id ?? null;
    if (hedefKlasor && satir && servisleriNormallestir(satir.etkin_servisler).drive && satir.kapsamlar.includes(SERVIS_KAPSAM.drive)) {
      await googleIstek(
        db,
        "drive",
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(yeni.spreadsheetId)}?addParents=${encodeURIComponent(hedefKlasor)}&supportsAllDrives=true&fields=id`,
        { method: "PATCH" },
      ).catch(() => {});
    }

    await denetimYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      tablo: "google_baglanti",
      kayitId: 1,
      islem: "EKLE",
      olay: "GOOGLE_SHEETS_AKTARILDI",
      yeni: { baslik: g.baslik, satirSayisi: g.satirlar.length, sutunSayisi: g.sutunlar.length },
      ip,
    });
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "SHEETS",
      islem: "AKTAR",
      ozet: `${g.baslik} (${g.satirlar.length} satır)`,
      durum: "BASARILI",
      disId: yeni.spreadsheetId,
      disUrl: yeni.spreadsheetUrl,
    });
    return { id: yeni.spreadsheetId, ad: g.baslik, url: yeni.spreadsheetUrl, satirSayisi: g.satirlar.length };
  } catch (e) {
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "SHEETS",
      islem: "AKTAR",
      ozet: g.baslik,
      durum: "HATA",
      hata: (e as Error).message,
    }).catch(() => {});
    throw e;
  }
}

export interface SheetOkumaSonucu { sutunlar: string[]; satirlar: unknown[][]; toplam: number; bilgi: string | null }

/**
 * Kurumsal Google Sheets hesabı bağlı ve etkinse özel tabloyu API ile okur.
 * `zorunlu === false` iken Google bağlı/etkin değilse `null` döner (Veri Kaynakları genel CSV export yoluna düşebilir).
 */
export async function sheetOkuYetkili(
  db: Havuz,
  url: string,
  sayfaAdi?: string | null,
  zorunlu = true,
): Promise<SheetOkumaSonucu | null> {
  const satir = await baglantiSatiriOku(db);
  const hazir = Boolean(
    satir &&
    satir.durum === "BAGLI" &&
    servisleriNormallestir(satir.etkin_servisler).sheets &&
    (satir.kapsamlar.length === 0 || satir.kapsamlar.includes(SERVIS_KAPSAM.sheets)),
  );
  if (!hazir) {
    if (!zorunlu) return null;
    throw new HttpHatasi(409, "google-bagli-degil", "Kurumsal Google Sheets bağlantısı etkin değil");
  }
  const { spreadsheetId, gid } = sheetKimligiCoz(url);
  const meta = await googleIstek<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    db,
    "sheets",
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties(sheetId,title)`,
  );
  const sayfalar = meta.sheets ?? [];
  let hedefSayfa = sayfaAdi?.trim() || null;
  if (!hedefSayfa && gid) {
    hedefSayfa = sayfalar.find((s) => String(s.properties?.sheetId) === gid)?.properties?.title ?? null;
  }
  if (!hedefSayfa) hedefSayfa = sayfalar[0]?.properties?.title ?? null;
  if (!hedefSayfa) throw new HttpHatasi(422, "sheet-bos", "Google Sheets dosyasında sayfa bulunamadı");

  const aralik = `'${hedefSayfa.replace(/'/g, "''")}'!A1:${sheetSutunHarfi(AZAMI_SUTUN)}${AZAMI_SATIR + 1}`;
  const veri = await googleIstek<{ values?: unknown[][] }>(
    db,
    "sheets",
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(aralik)}`,
  );
  const satirlarHam = veri.values ?? [];
  if (!satirlarHam.length) return { sutunlar: [], satirlar: [], toplam: 0, bilgi: hedefSayfa };
  const baslik = (satirlarHam[0] ?? []).map((h, i) => String(h ?? "").trim() || `Sütun ${i + 1}`);
  const govde = satirlarHam.slice(1, AZAMI_SATIR + 1);
  return {
    sutunlar: baslik,
    satirlar: govde.map((r) => baslik.map((_, i) => r[i] ?? null)),
    toplam: Math.max(0, satirlarHam.length - 1),
    bilgi: meta.properties?.title ? `${meta.properties.title} · ${hedefSayfa}` : hedefSayfa,
  };
}

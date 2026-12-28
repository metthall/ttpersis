/**
 * Kurumsal Google Drive servisi: klasör/dosya listeleme ve Dokümanlar modülünden Drive'a aktarma.
 */
import { randomBytes } from "node:crypto";
import type { Havuz } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { baglantiSatiriOku, googleIstek, islemGunluguYaz } from "./oauth.js";

const KLASOR_MIME = "application/vnd.google-apps.folder";
const DOKUMAN_MIME: Record<string, string> = {
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  PDF: "application/pdf",
};
const sorguKacis = (s: string): string => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export interface DriveOge {
  id: string;
  ad: string;
  mimeType: string;
  klasor: boolean;
  boyut: number | null;
  guncelleme: string | null;
  url: string | null;
}

export async function driveListele(
  db: Havuz,
  secenek: { klasorId?: string | null; arama?: string | null; yalnizKlasor?: boolean } = {},
): Promise<DriveOge[]> {
  const satir = await baglantiSatiriOku(db);
  const klasor = secenek.klasorId === undefined ? (satir?.varsayilan_drive_klasor_id ?? null) : secenek.klasorId;
  const parcalar = ["trashed = false"];
  if (secenek.yalnizKlasor) parcalar.push(`mimeType = '${KLASOR_MIME}'`);
  if (klasor && !secenek.yalnizKlasor) parcalar.push(`'${sorguKacis(klasor)}' in parents`);
  if (secenek.arama?.trim()) parcalar.push(`name contains '${sorguKacis(secenek.arama.trim().slice(0, 80))}'`);

  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", parcalar.join(" and "));
  url.searchParams.set("pageSize", "100");
  url.searchParams.set("orderBy", "folder,modifiedTime desc");
  url.searchParams.set("fields", "files(id,name,mimeType,size,modifiedTime,webViewLink)");
  url.searchParams.set("supportsAllDrives", "true");
  url.searchParams.set("includeItemsFromAllDrives", "true");

  const r = await googleIstek<{
    files?: Array<{ id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string }>;
  }>(db, "drive", url.toString());

  return (r.files ?? []).map((f) => ({
    id: f.id,
    ad: f.name,
    mimeType: f.mimeType,
    klasor: f.mimeType === KLASOR_MIME,
    boyut: f.size ? Number(f.size) : null,
    guncelleme: f.modifiedTime ?? null,
    url: f.webViewLink ?? null,
  }));
}

export async function driveDosyaYukle(
  db: Havuz,
  kimlik: Kimlik,
  ip: string | null,
  p: { ad: string; mimeType: string; icerik: Buffer; klasorId?: string | null },
): Promise<{ id: string; ad: string; url: string | null }> {
  const satir = await baglantiSatiriOku(db);
  const hedefKlasor = p.klasorId ?? satir?.varsayilan_drive_klasor_id ?? null;
  const sinir = `hr_drv_${randomBytes(12).toString("hex")}`;
  const meta = JSON.stringify({
    name: p.ad,
    ...(hedefKlasor ? { parents: [hedefKlasor] } : {}),
  });
  const body = Buffer.concat([
    Buffer.from(`--${sinir}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${sinir}\r\nContent-Type: ${p.mimeType}\r\n\r\n`, "utf8"),
    p.icerik,
    Buffer.from(`\r\n--${sinir}--`, "utf8"),
  ]);
  const r = await googleIstek<{ id: string; name: string; webViewLink?: string }>(
    db,
    "drive",
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink",
    { method: "POST", headers: { "content-type": `multipart/related; boundary=${sinir}` }, body },
  );
  await denetimYaz(db, {
    kullanici: kimlik.kullaniciAdi,
    tablo: "google_baglanti",
    kayitId: 1,
    islem: "EKLE",
    olay: "GOOGLE_DRIVE_YUKLENDI",
    yeni: { ad: r.name, boyut: p.icerik.length, klasorId: hedefKlasor },
    ip,
  });
  await islemGunluguYaz(db, {
    kullanici: kimlik.kullaniciAdi,
    servis: "DRIVE",
    islem: "YUKLE",
    ozet: r.name,
    durum: "BASARILI",
    disId: r.id,
    disUrl: r.webViewLink ?? null,
  });
  return { id: r.id, ad: r.name, url: r.webViewLink ?? null };
}

export async function dokumaniDriveaAktar(
  db: Havuz,
  kimlik: Kimlik,
  ip: string | null,
  p: { dokumanId: number; surumNo?: number | null; klasorId?: string | null },
): Promise<{ id: string; ad: string; url: string | null }> {
  if (!izinVar(kimlik, "dokuman.oku")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (dokuman.oku)");
  const d = (await db.query<{ id: number; firma_id: number | null; tur: string; guncel_no: number; ad: string }>(
    "SELECT id, firma_id, tur, guncel_no, ad FROM dokuman WHERE id = $1", [p.dokumanId],
  )).rows[0];
  if (!d) throw new HttpHatasi(404, "bulunamadi", "Doküman bulunamadı");
  if (d.firma_id !== null && !firmaErisimi(kimlik, Number(d.firma_id))) {
    throw new HttpHatasi(403, "firma-izni-yok", "Bu dokümanın firmasına erişim izniniz yok");
  }
  const no = p.surumNo ?? d.guncel_no;
  const sv = (await db.query<{ dosya_adi: string; icerik: Buffer }>(
    "SELECT dosya_adi, icerik FROM dokuman_surum WHERE dokuman_id = $1 AND no = $2", [d.id, no],
  )).rows[0];
  if (!sv) throw new HttpHatasi(404, "bulunamadi", "Doküman sürümü bulunamadı");

  try {
    return await driveDosyaYukle(db, kimlik, ip, {
      ad: sv.dosya_adi || d.ad,
      mimeType: DOKUMAN_MIME[d.tur] ?? "application/octet-stream",
      icerik: sv.icerik,
      klasorId: p.klasorId,
    });
  } catch (e) {
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "DRIVE",
      islem: "YUKLE",
      ozet: sv.dosya_adi || d.ad,
      durum: "HATA",
      hata: (e as Error).message,
    }).catch(() => {});
    throw e;
  }
}

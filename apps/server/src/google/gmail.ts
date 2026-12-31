/**
 * Kurumsal Gmail gönderme servisi (RFC 2822 / MIME + RFC 2047 Türkçe başlık + isteğe bağlı doküman eki).
 * Her gönderim denetim izine (gövdesiz) ve `google_islem_gunlugu` tablosuna yazılır.
 */
import { randomBytes } from "node:crypto";
import type { Havuz } from "@bordro/db-pg";
import { z } from "zod";
import { gorselRaporOku } from "../ai/gorsel-rapor.js";
import { denetimYaz } from "../denetim.js";
import { HttpHatasi, firmaErisimi, izinVar, type Kimlik } from "../kimlik.js";
import { googleIstek, islemGunluguYaz } from "./oauth.js";

const EK_BOYUT_SINIRI = 15 * 1024 * 1024;
const MIME_TUR: Record<string, string> = {
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  PDF: "application/pdf",
};
const EPOSTA = z.string().trim().email("Geçersiz e-posta adresi").max(200);
const gmailGirdiT = z.object({
  kime: z.array(EPOSTA).min(1, "En az bir alıcı girin").max(20),
  cc: z.array(EPOSTA).max(20).optional().default([]),
  konu: z.string().trim().min(1, "Konu boş olamaz").max(200),
  metin: z.string().min(1, "Mesaj boş olamaz").max(50_000),
  dokumanId: z.number().int().positive().nullish(),
  surumNo: z.number().int().positive().nullish(),
  raporId: z.uuid().nullish(),
});
export type GmailGirdi = z.input<typeof gmailGirdiT>;

const baslikKontrol = (s: string, ad: string): string => {
  if (/[\r\n\0]/.test(s)) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} satır sonu içeremez`);
  return s;
};
const rfc2047 = (s: string): string => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const dosyaAdiTemiz = (ad: string): string => ad.replace(/[\r\n"\\/:\0]/g, "_").trim() || "ek";
const base64Sar = (b: Buffer): string => b.toString("base64").replace(/.{1,76}/g, "$&\r\n").trimEnd();

export interface MimeEk { ad: string; mimeType: string; icerik: Buffer }

/** Saf MIME üretici: base64url encoded RFC 2822 mesaj döner. */
export function mimeOlustur(p: {
  kimden?: string | null;
  kime: string[];
  cc?: string[];
  konu: string;
  metin: string;
  ekler?: MimeEk[];
}): string {
  const kime = p.kime.map((e) => baslikKontrol(e.trim(), "Alıcı"));
  const cc = (p.cc ?? []).map((e) => baslikKontrol(e.trim(), "CC"));
  const konu = baslikKontrol(p.konu.trim(), "Konu");
  const basliklar: string[] = [];
  if (p.kimden) basliklar.push(`From: ${baslikKontrol(p.kimden.trim(), "Gönderen")}`);
  basliklar.push(`To: ${kime.join(", ")}`);
  if (cc.length) basliklar.push(`Cc: ${cc.join(", ")}`);
  basliklar.push(`Subject: ${rfc2047(konu)}`);
  basliklar.push("MIME-Version: 1.0");

  const ekler = p.ekler ?? [];
  let govde: string;
  if (!ekler.length) {
    basliklar.push('Content-Type: text/plain; charset="UTF-8"');
    basliklar.push("Content-Transfer-Encoding: base64");
    govde = base64Sar(Buffer.from(p.metin, "utf8"));
  } else {
    const sinir = `hr_${randomBytes(12).toString("hex")}`;
    basliklar.push(`Content-Type: multipart/mixed; boundary="${sinir}"`);
    const parcalar: string[] = [
      `--${sinir}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      base64Sar(Buffer.from(p.metin, "utf8")),
    ];
    for (const ek of ekler) {
      const ad = dosyaAdiTemiz(ek.ad);
      const adUtf8 = encodeURIComponent(ad);
      parcalar.push(
        `--${sinir}`,
        `Content-Type: ${baslikKontrol(ek.mimeType, "MIME türü")}; name="${rfc2047(ad)}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; filename="${ad.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${adUtf8}`,
        "",
        base64Sar(ek.icerik),
      );
    }
    parcalar.push(`--${sinir}--`);
    govde = parcalar.join("\r\n");
  }
  const ham = `${basliklar.join("\r\n")}\r\n\r\n${govde}\r\n`;
  return Buffer.from(ham, "utf8").toString("base64url");
}

export async function epostaGonder(
  db: Havuz,
  kimlik: Kimlik,
  ip: string | null,
  ham: unknown,
): Promise<{ id: string; threadId?: string }> {
  const s = gmailGirdiT.safeParse(ham);
  if (!s.success) throw new HttpHatasi(422, "gecersiz-girdi", s.error.issues[0]?.message ?? "Geçersiz e-posta bilgisi");
  const g = s.data;
  const ekler: MimeEk[] = [];

  if (g.dokumanId) {
    if (!izinVar(kimlik, "dokuman.oku")) throw new HttpHatasi(403, "izin-yok", "Doküman eki için izniniz yok (dokuman.oku)");
    const d = (await db.query<{
      id: number; firma_id: number | null; tur: string; guncel_no: number; ad: string;
    }>("SELECT id, firma_id, tur, guncel_no, ad FROM dokuman WHERE id = $1", [g.dokumanId])).rows[0];
    if (!d) throw new HttpHatasi(404, "bulunamadi", "Ek olarak seçilen doküman bulunamadı");
    if (d.firma_id !== null && !firmaErisimi(kimlik, Number(d.firma_id))) {
      throw new HttpHatasi(403, "firma-izni-yok", "Bu dokümanın firmasına erişim izniniz yok");
    }
    const no = g.surumNo ?? d.guncel_no;
    const sv = (await db.query<{ dosya_adi: string; boyut: number; icerik: Buffer }>(
      "SELECT dosya_adi, boyut::int AS boyut, icerik FROM dokuman_surum WHERE dokuman_id = $1 AND no = $2", [d.id, no],
    )).rows[0];
    if (!sv) throw new HttpHatasi(404, "bulunamadi", "Doküman sürümü bulunamadı");
    if (sv.boyut > EK_BOYUT_SINIRI) throw new HttpHatasi(422, "dosya-buyuk", "E-posta eki en çok 15 MB olabilir");
    ekler.push({ ad: sv.dosya_adi || d.ad, mimeType: MIME_TUR[d.tur] ?? "application/octet-stream", icerik: sv.icerik });
  }

  if (g.raporId) {
    const gr = await gorselRaporOku(db, kimlik, g.raporId);
    const toplamEk = ekler.reduce((t, e) => t + e.icerik.length, 0) + gr.icerik.length;
    if (toplamEk > EK_BOYUT_SINIRI) throw new HttpHatasi(422, "dosya-buyuk", "E-posta eki en çok 15 MB olabilir");
    ekler.push({ ad: gr.dosyaAdi, mimeType: gr.mime, icerik: gr.icerik });
  }

  const raw = mimeOlustur({ kime: g.kime, cc: g.cc, konu: g.konu, metin: g.metin, ekler });
  try {
    const r = await googleIstek<{ id: string; threadId?: string }>(
      db,
      "gmail",
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ raw }) },
    );
    await denetimYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      tablo: "google_baglanti",
      kayitId: 1,
      islem: "EKLE",
      olay: "GOOGLE_GMAIL_GONDERILDI",
      yeni: { aliciSayisi: g.kime.length, ccSayisi: g.cc.length, konu: g.konu.slice(0, 80), dokumanId: g.dokumanId ?? null, raporId: g.raporId ?? null, ekSayisi: ekler.length },
      ip,
    });
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "GMAIL",
      islem: "GONDER",
      ozet: `${g.konu.slice(0, 80)} (${g.kime.length} alıcı${ekler.length ? `, ek: ${ekler.map((e) => e.ad).join(", ")}` : ""})`,
      durum: "BASARILI",
      disId: r.id,
    });
    return r;
  } catch (e) {
    await islemGunluguYaz(db, {
      kullanici: kimlik.kullaniciAdi,
      servis: "GMAIL",
      islem: "GONDER",
      ozet: g.konu.slice(0, 80),
      durum: "HATA",
      hata: (e as Error).message,
    }).catch(() => {});
    throw e;
  }
}

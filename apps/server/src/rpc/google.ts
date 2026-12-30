/**
 * Google Workspace RPC kanalları (`google:*`).
 * Yönetim kanalları `google.yonet` + `tumFirmalar` ister; servis kanalları kendi izniyle korunur.
 * Sırlar (Client Secret, access/refresh token) hiçbir yanıtta veya denetimde dönmez.
 */
import { z } from "zod";
import { denetimYaz } from "../denetim.js";
import { dokumaniDriveaAktar, driveListele } from "../google/drive.js";
import { epostaGonder } from "../google/gmail.js";
import {
  BAGLAM_SECRET,
  baglantiSatiriOku,
  baglantiUrlOlustur,
  baglantiyiKes,
  etkinYapilandirma,
  googleIstek,
  islemGunluguYaz,
  redirectUriHesapla,
  servisleriNormallestir,
  SERVIS_KAPSAM,
  TUM_SERVISLER,
  type GoogleServis,
} from "../google/oauth.js";
import { sheetOkuYetkili, sheetsAktar } from "../google/sheets.js";
import { googleEtkinlikleriListele, ofisTakviminiEsitle, takvimleriListele } from "../google/takvim.js";
import { alanSifrele } from "../kaynak/gizli.js";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx } from "../sunucu.js";

const yonetimKapisi = (c: Ctx): void => {
  if (!c.kimlik!.tumFirmalar) {
    throw new HttpHatasi(403, "firma-izni-yok", "Google Workspace yönetimi bütün firmaları kapsar; tüm firmalara yetkili kullanıcı gerekir");
  }
};

const ayarT = z.object({
  clientId: z.string().trim().max(300).nullish(),
  clientSecret: z.string().trim().max(500).nullish(),
  izinliAlanAdi: z.string().trim().max(120).nullish(),
  etkinServisler: z.object({
    gmail: z.boolean(),
    drive: z.boolean(),
    takvim: z.boolean(),
    sheets: z.boolean(),
    gmailOku: z.boolean().default(false),
  }).optional(),
  varsayilanDriveKlasorId: z.string().trim().max(160).nullish(),
  varsayilanDriveKlasorAd: z.string().trim().max(200).nullish(),
  varsayilanTakvimId: z.string().trim().max(200).nullish(),
  varsayilanTakvimAd: z.string().trim().max(200).nullish(),
});

const driveListeT = z.object({
  klasorId: z.string().trim().max(160).nullish(),
  arama: z.string().trim().max(80).nullish(),
  yalnizKlasor: z.boolean().optional(),
}).optional().default({});

const driveAktarT = z.object({
  dokumanId: z.number().int().positive(),
  surumNo: z.number().int().positive().nullish(),
  klasorId: z.string().trim().max(160).nullish(),
});

const takvimEtkinlikT = z.object({
  bas: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  son: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  takvimId: z.string().trim().max(200).nullish(),
});

const takvimEsitleT = z.object({
  bas: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  son: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kaynaklar: z.array(z.enum(["etkinlik", "alan", "gorev", "evrak", "tatil", "izin", "odeme", "hukuk", "personel"])).optional(),
  takvimId: z.string().trim().max(200).nullish(),
});

const sheetOkuT = z.object({
  url: z.string().trim().min(10).max(1000),
  sayfaAdi: z.string().trim().max(100).nullish(),
});

function dogrula<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) throw new HttpHatasi(422, "gecersiz-girdi", r.error.issues[0]?.message ?? "Geçersiz girdi");
  return r.data;
}

const iso = (d: Date | string | null | undefined): string | null =>
  d ? (d instanceof Date ? d.toISOString() : String(d)) : null;

export const googleKanallari = {
  async durum(c: Ctx) {
    const satir = await baglantiSatiriOku(c.db);
    return {
      durum: satir?.durum ?? "BAGLI_DEGIL",
      hesapEposta: satir?.hesap_eposta ?? null,
      etkinServisler: servisleriNormallestir(satir?.etkin_servisler),
    };
  },

  async yonetimOzet(c: Ctx) {
    yonetimKapisi(c);
    const yapi = await etkinYapilandirma(c.db);
    const s = yapi.satir;
    let redirectUri = "";
    try { redirectUri = redirectUriHesapla(c.istek.headers.host, c.https); } catch { redirectUri = ""; }
    const gunluk = (await c.db.query<{
      id: number; zaman: Date; kullanici: string; servis: string; islem: string; ozet: string;
      durum: string; hata: string | null; dis_id: string | null; dis_url: string | null;
    }>("SELECT id, zaman, kullanici, servis, islem, ozet, durum, hata, dis_id, dis_url FROM google_islem_gunlugu ORDER BY id DESC LIMIT 40")).rows;

    return {
      durum: s?.durum ?? "BAGLI_DEGIL",
      hesapEposta: s?.hesap_eposta ?? null,
      hesapAd: s?.hesap_ad ?? null,
      kapsamlar: s?.kapsamlar ?? [],
      baglayanKullanici: s?.baglayan_kullanici ?? null,
      baglantiZamani: iso(s?.baglanti_zamani),
      tokenBitis: iso(s?.token_bitis),
      sonHata: s?.son_hata ?? null,
      clientId: yapi.clientId ?? "",
      clientSecretKayitli: Boolean(yapi.clientSecret),
      izinliAlanAdi: yapi.izinliAlanAdi ?? "",
      redirectUri,
      envClientId: yapi.envClientId,
      envClientSecret: yapi.envClientSecret,
      envAlanAdi: yapi.envAlanAdi,
      envRedirectUri: yapi.envRedirectUri,
      etkinServisler: servisleriNormallestir(s?.etkin_servisler),
      varsayilanDriveKlasorId: s?.varsayilan_drive_klasor_id ?? null,
      varsayilanDriveKlasorAd: s?.varsayilan_drive_klasor_ad ?? null,
      varsayilanTakvimId: s?.varsayilan_takvim_id ?? "primary",
      varsayilanTakvimAd: s?.varsayilan_takvim_ad ?? null,
      gunluk: gunluk.map((g) => ({
        id: Number(g.id),
        zaman: iso(g.zaman)!,
        kullanici: g.kullanici,
        servis: g.servis,
        islem: g.islem,
        ozet: g.ozet,
        durum: g.durum,
        hata: g.hata,
        disId: g.dis_id,
        disUrl: g.dis_url,
      })),
    };
  },

  async ayarKaydet(c: Ctx, a: unknown[]) {
    yonetimKapisi(c);
    const g = dogrula(ayarT, a[0] ?? {});
    const mevcut = await baglantiSatiriOku(c.db);
    const alanAdi = (g.izinliAlanAdi ?? "").trim().toLowerCase().replace(/^@/, "") || null;
    if (alanAdi && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(alanAdi)) {
      throw new HttpHatasi(422, "gecersiz-girdi", "İzinli alan adı geçersiz (ör. sirketiniz.com)");
    }
    const clientId = g.clientId === undefined ? (mevcut?.client_id ?? null) : (g.clientId?.trim() || null);
    const secretSifreli = g.clientSecret?.trim()
      ? alanSifrele(g.clientSecret.trim(), BAGLAM_SECRET)
      : (mevcut?.client_secret_sifreli ?? null);
    const servisler = g.etkinServisler ? servisleriNormallestir(g.etkinServisler) : servisleriNormallestir(mevcut?.etkin_servisler);
    const driveId = g.varsayilanDriveKlasorId === undefined ? (mevcut?.varsayilan_drive_klasor_id ?? null) : (g.varsayilanDriveKlasorId || null);
    const driveAd = g.varsayilanDriveKlasorAd === undefined ? (mevcut?.varsayilan_drive_klasor_ad ?? null) : (g.varsayilanDriveKlasorAd || null);
    const takvimId = g.varsayilanTakvimId === undefined ? (mevcut?.varsayilan_takvim_id ?? "primary") : (g.varsayilanTakvimId || "primary");
    const takvimAd = g.varsayilanTakvimAd === undefined ? (mevcut?.varsayilan_takvim_ad ?? null) : (g.varsayilanTakvimAd || null);

    await c.db.query(
      `INSERT INTO google_baglanti (id, client_id, client_secret_sifreli, izinli_alan_adi, etkin_servisler, varsayilan_drive_klasor_id, varsayilan_drive_klasor_ad, varsayilan_takvim_id, varsayilan_takvim_ad, guncelleme)
       VALUES (1,$1,$2,$3,$4::jsonb,$5,$6,$7,$8,now())
       ON CONFLICT (id) DO UPDATE SET
         client_id = EXCLUDED.client_id,
         client_secret_sifreli = EXCLUDED.client_secret_sifreli,
         izinli_alan_adi = EXCLUDED.izinli_alan_adi,
         etkin_servisler = EXCLUDED.etkin_servisler,
         varsayilan_drive_klasor_id = EXCLUDED.varsayilan_drive_klasor_id,
         varsayilan_drive_klasor_ad = EXCLUDED.varsayilan_drive_klasor_ad,
         varsayilan_takvim_id = EXCLUDED.varsayilan_takvim_id,
         varsayilan_takvim_ad = EXCLUDED.varsayilan_takvim_ad,
         guncelleme = now()`,
      [clientId, secretSifreli, alanAdi, JSON.stringify(servisler), driveId, driveAd, takvimId, takvimAd],
    );
    await denetimYaz(c.db, {
      kullanici: c.kimlik!.kullaniciAdi,
      tablo: "google_baglanti",
      kayitId: 1,
      islem: "GÜNCELLE",
      olay: "GOOGLE_AYAR_GUNCELLENDI",
      yeni: { clientIdVar: Boolean(clientId), secretDegisti: Boolean(g.clientSecret?.trim()), izinliAlanAdi: alanAdi, servisler, driveId, takvimId },
      ip: c.ip,
    });
    return { tamam: true };
  },

  async baglantiBaslat(c: Ctx) {
    yonetimKapisi(c);
    const redirectUri = redirectUriHesapla(c.istek.headers.host, c.https);
    return baglantiUrlOlustur(c.db, c.kimlik!, redirectUri);
  },

  async baglantiKes(c: Ctx) {
    yonetimKapisi(c);
    await baglantiyiKes(c.db, c.kimlik!, c.ip);
    return { tamam: true };
  },

  async test(c: Ctx) {
    yonetimKapisi(c);
    const satir = await baglantiSatiriOku(c.db);
    const etkin = servisleriNormallestir(satir?.etkin_servisler);
    const info = await googleIstek<{ email?: string; name?: string }>(c.db, undefined, "https://openidconnect.googleapis.com/v1/userinfo");
    const servisSonuclari: Record<GoogleServis, { tamam: boolean; mesaj: string }> = {
      gmail: { tamam: false, mesaj: "Kapalı" },
      drive: { tamam: false, mesaj: "Kapalı" },
      takvim: { tamam: false, mesaj: "Kapalı" },
      sheets: { tamam: false, mesaj: "Kapalı" },
      gmailOku: { tamam: false, mesaj: "Kapalı" },
    };

    for (const s of TUM_SERVISLER) {
      if (!etkin[s]) continue;
      if (satir?.kapsamlar.length && !satir.kapsamlar.includes(SERVIS_KAPSAM[s])) {
        servisSonuclari[s] = { tamam: false, mesaj: "İzin kapsamı eksik (yeniden bağlayın)" };
        continue;
      }
      try {
        if (s === "drive") {
          await googleIstek(c.db, "drive", "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)");
          servisSonuclari.drive = { tamam: true, mesaj: "Erişim başarılı" };
        } else if (s === "takvim") {
          const t = await takvimleriListele(c.db);
          servisSonuclari.takvim = { tamam: true, mesaj: `Erişim başarılı (${t.length} takvim)` };
        } else if (s === "gmail") {
          servisSonuclari.gmail = { tamam: true, mesaj: "Gönderme izni hazır" };
        } else if (s === "sheets") {
          servisSonuclari.sheets = { tamam: true, mesaj: "Erişim izni hazır" };
        } else if (s === "gmailOku") {
          await googleIstek(c.db, "gmailOku", "https://gmail.googleapis.com/gmail/v1/users/me/profile");
          servisSonuclari.gmailOku = { tamam: true, mesaj: "Erişim başarılı" };
        }
      } catch (e) {
        servisSonuclari[s] = { tamam: false, mesaj: (e as Error).message };
      }
    }

    const tamam = TUM_SERVISLER.every((s) => !etkin[s] || servisSonuclari[s].tamam);
    await islemGunluguYaz(c.db, {
      kullanici: c.kimlik!.kullaniciAdi,
      servis: "AUTH",
      islem: "TEST",
      ozet: `Bağlantı testi: ${tamam ? "başarılı" : "uyarı var"}`,
      durum: tamam ? "BASARILI" : "HATA",
    });
    return { tamam, hesap: info.email ?? satir?.hesap_eposta ?? null, servisler: servisSonuclari };
  },

  async gmailGonder(c: Ctx, a: unknown[]) {
    return epostaGonder(c.db, c.kimlik!, c.ip, a[0]);
  },

  async driveListe(c: Ctx, a: unknown[]) {
    return driveListele(c.db, dogrula(driveListeT, a[0]));
  },

  async driveDokumanAktar(c: Ctx, a: unknown[]) {
    return dokumaniDriveaAktar(c.db, c.kimlik!, c.ip, dogrula(driveAktarT, a[0]));
  },

  async takvimListe(c: Ctx) {
    return takvimleriListele(c.db);
  },

  async takvimEtkinlikler(c: Ctx, a: unknown[]) {
    return googleEtkinlikleriListele(c.db, dogrula(takvimEtkinlikT, a[0]));
  },

  async takvimEsitle(c: Ctx, a: unknown[]) {
    return ofisTakviminiEsitle(c.db, c.kimlik!, c.ip, dogrula(takvimEsitleT, a[0]));
  },

  async sheetsAktar(c: Ctx, a: unknown[]) {
    return sheetsAktar(c.db, c.kimlik!, c.ip, a[0]);
  },

  async sheetsOku(c: Ctx, a: unknown[]) {
    const g = dogrula(sheetOkuT, a[0]);
    return sheetOkuYetkili(c.db, g.url, g.sayfaAdi, true);
  },
};

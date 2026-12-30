/**
 * Kurumsal Google Workspace OAuth 2.0 + PKCE yönetimi.
 * Tek kurumsal Workspace hesabı (`Internal` OAuth uygulaması) sunucu düzeyinde bağlanır.
 * Tüm sır/belirteçler AES-256-GCM (`alanSifrele`) ile saklanır; hiçbir yanıta veya günlüğe düz metin sızmaz.
 */
import { createHash, randomBytes } from "node:crypto";
import { islem, type Havuz, type Sorgulayici } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { alanCoz, alanSifrele } from "../kaynak/gizli.js";
import { HttpHatasi, type Kimlik } from "../kimlik.js";

export type GoogleServis = "gmail" | "drive" | "takvim" | "sheets" | "gmailOku";
export type GoogleBaglantiDurumu = "BAGLI_DEGIL" | "BAGLI" | "SURESI_DOLDU" | "HATA";
export type GoogleGunlukServis = "AUTH" | "GMAIL" | "DRIVE" | "TAKVIM" | "SHEETS";
export type GoogleEtkinServisler = Record<GoogleServis, boolean>;

export const TEMEL_KAPSAM = ["openid", "email", "profile"] as const;
export const SERVIS_KAPSAM: Record<GoogleServis, string> = {
  gmail: "https://www.googleapis.com/auth/gmail.send",
  drive: "https://www.googleapis.com/auth/drive",
  takvim: "https://www.googleapis.com/auth/calendar",
  sheets: "https://www.googleapis.com/auth/spreadsheets",
  gmailOku: "https://www.googleapis.com/auth/gmail.readonly",
};
const SERVIS_ADI: Record<GoogleServis, string> = { gmail: "Gmail gönderme", drive: "Drive", takvim: "Takvim", sheets: "Tablolar", gmailOku: "gelen e-postaları okuma" };
export const TUM_SERVISLER: readonly GoogleServis[] = ["gmail", "drive", "takvim", "sheets", "gmailOku"];
export const VARSAYILAN_SERVISLER: GoogleEtkinServisler = { gmail: true, drive: true, takvim: true, sheets: true, gmailOku: false };

const ZAMAN_ASIMI_MS = 20_000;
const HOST_DESEN = /^[a-z0-9.-]+(?::\d{1,5})?$/i;
const BAGLAM_SECRET = "google:client_secret";
const BAGLAM_PKCE = "google:pkce";
const BAGLAM_ACCESS = "google:access_token";
const BAGLAM_REFRESH = "google:refresh_token";
const GUNLUK_AZAMI = 500;

export const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");
const base64urlSha256 = (s: string): string => createHash("sha256").update(s).digest("base64url");

export interface GoogleBaglantiSatiri {
  id: number;
  client_id: string | null;
  client_secret_sifreli: string | null;
  izinli_alan_adi: string | null;
  durum: GoogleBaglantiDurumu;
  hesap_eposta: string | null;
  hesap_ad: string | null;
  hesap_sub: string | null;
  kapsamlar: string[];
  access_token_sifreli: string | null;
  refresh_token_sifreli: string | null;
  token_bitis: Date | null;
  etkin_servisler: Partial<GoogleEtkinServisler> | null;
  varsayilan_drive_klasor_id: string | null;
  varsayilan_drive_klasor_ad: string | null;
  varsayilan_takvim_id: string;
  varsayilan_takvim_ad: string | null;
  baglayan_kullanici: string | null;
  baglanti_zamani: Date | null;
  son_hata: string | null;
  guncelleme: Date;
}

export interface EtkinGoogleYapilandirma {
  clientId: string | null;
  clientSecret: string | null;
  izinliAlanAdi: string | null;
  redirectUri: string | null;
  envClientId: boolean;
  envClientSecret: boolean;
  envAlanAdi: boolean;
  envRedirectUri: boolean;
  satir: GoogleBaglantiSatiri | null;
}

export const servisleriNormallestir = (ham: Partial<GoogleEtkinServisler> | null | undefined): GoogleEtkinServisler => ({
  gmail: ham?.gmail !== false,
  drive: ham?.drive !== false,
  takvim: ham?.takvim !== false,
  sheets: ham?.sheets !== false,
  // Gelen kutusunu okumak yeni bir izindir; yalnız açıkça açılırsa istenir
  gmailOku: ham?.gmailOku === true,
});

export async function baglantiSatiriOku(db: Sorgulayici): Promise<GoogleBaglantiSatiri | null> {
  const r = await db.query<GoogleBaglantiSatiri>("SELECT * FROM google_baglanti WHERE id = 1");
  return r.rows[0] ?? null;
}

export async function etkinYapilandirma(db: Sorgulayici, env: NodeJS.ProcessEnv = process.env): Promise<EtkinGoogleYapilandirma> {
  const satir = await baglantiSatiriOku(db);
  const envClientId = env.TT_GOOGLE_CLIENT_ID?.trim() || null;
  const envClientSecret = env.TT_GOOGLE_CLIENT_SECRET?.trim() || null;
  const envAlanAdi = env.TT_GOOGLE_ALLOWED_DOMAIN?.trim().toLowerCase() || null;
  const envRedirectUri = env.TT_GOOGLE_REDIRECT_URI?.trim() || null;

  let clientSecret = envClientSecret;
  if (!clientSecret && satir?.client_secret_sifreli) {
    try { clientSecret = alanCoz(satir.client_secret_sifreli, BAGLAM_SECRET); } catch { clientSecret = null; }
  }
  return {
    clientId: envClientId ?? (satir?.client_id?.trim() || null),
    clientSecret,
    izinliAlanAdi: envAlanAdi ?? (satir?.izinli_alan_adi?.trim().toLowerCase() || null),
    redirectUri: envRedirectUri,
    envClientId: Boolean(envClientId),
    envClientSecret: Boolean(envClientSecret),
    envAlanAdi: Boolean(envAlanAdi),
    envRedirectUri: Boolean(envRedirectUri),
    satir,
  };
}

/** `TT_GOOGLE_REDIRECT_URI` varsa onu kullanır; yoksa `Host` başlığını doğrulayıp dönüş adresini üretir. */
export function redirectUriHesapla(istekHost: string | undefined, https: boolean, env: NodeJS.ProcessEnv = process.env): string {
  const envUri = env.TT_GOOGLE_REDIRECT_URI?.trim();
  if (envUri) return envUri;
  const temizHost = (istekHost ?? "").trim();
  if (!temizHost || !HOST_DESEN.test(temizHost)) {
    throw new HttpHatasi(422, "google-host-gecersiz", "Geçerli bir sunucu adresi (Host) bulunamadı; TT_GOOGLE_REDIRECT_URI tanımlayın");
  }
  return `${https ? "https" : "http"}://${temizHost}/api/google/donus`;
}

export function sirTemizle(metin: string, sirlar: Array<string | null | undefined>): string {
  let s = metin;
  for (const x of sirlar) if (x && x.length >= 6) s = s.replaceAll(x, "***");
  return s.replace(/\s+/g, " ").trim().slice(0, 300);
}

export async function islemGunluguYaz(
  db: Sorgulayici,
  kayit: { kullanici: string; servis: GoogleGunlukServis; islem: string; ozet: string; durum: "BASARILI" | "HATA"; hata?: string | null; disId?: string | null; disUrl?: string | null },
): Promise<void> {
  await db.query(
    `INSERT INTO google_islem_gunlugu (kullanici, servis, islem, ozet, durum, hata, dis_id, dis_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      kayit.kullanici.slice(0, 80),
      kayit.servis,
      kayit.islem.slice(0, 80),
      kayit.ozet.slice(0, 400),
      kayit.durum,
      kayit.hata ? kayit.hata.slice(0, 400) : null,
      kayit.disId ? kayit.disId.slice(0, 200) : null,
      kayit.disUrl ? kayit.disUrl.slice(0, 500) : null,
    ],
  );
  await db.query(
    `DELETE FROM google_islem_gunlugu
      WHERE id < (SELECT id FROM google_islem_gunlugu ORDER BY id DESC OFFSET ${GUNLUK_AZAMI - 1} LIMIT 1)`,
  );
}

export async function baglantiUrlOlustur(
  db: Havuz,
  kimlik: Kimlik,
  redirectUri: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ url: string; redirectUri: string }> {
  const yapi = await etkinYapilandirma(db, env);
  if (!yapi.clientId || !yapi.clientSecret) {
    throw new HttpHatasi(422, "google-ayar-eksik", "Önce Google Client ID ve Client Secret ayarlarını kaydedin");
  }
  const servisler = servisleriNormallestir(yapi.satir?.etkin_servisler);
  const secili = TUM_SERVISLER.filter((s) => servisler[s]);
  const kapsamaAlinacak = secili.length ? secili : TUM_SERVISLER.filter((s) => VARSAYILAN_SERVISLER[s]);
  const kapsamlar = [...TEMEL_KAPSAM, ...kapsamaAlinacak.map((s) => SERVIS_KAPSAM[s])];

  const state = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = base64urlSha256(codeVerifier);

  await islem(db, async (q) => {
    await q.query("DELETE FROM google_oauth_durum WHERE bitis <= now()");
    await q.query(
      `INSERT INTO google_oauth_durum (state_ozeti, code_verifier_sifreli, redirect_uri, kullanici_id, kullanici_adi, kapsamlar, bitis)
       VALUES ($1,$2,$3,$4,$5,$6, now() + interval '10 minutes')`,
      [sha256Hex(state), alanSifrele(codeVerifier, BAGLAM_PKCE), redirectUri, kimlik.kullaniciId, kimlik.kullaniciAdi, kapsamlar],
    );
  });

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", yapi.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", kapsamlar.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent select_account");
  url.searchParams.set("include_granted_scopes", "true");
  if (yapi.izinliAlanAdi) url.searchParams.set("hd", yapi.izinliAlanAdi);
  return { url: url.toString(), redirectUri };
}

export interface OAuthDonusSonucu { basarili: boolean; mesaj: string; eposta?: string }

interface TokenYaniti {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface UserInfoYaniti {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  hd?: string;
}

export async function donusIsle(
  db: Havuz,
  sorgu: URLSearchParams,
  ip: string | null,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OAuthDonusSonucu> {
  const hataParam = sorgu.get("error");
  const state = sorgu.get("state");
  const code = sorgu.get("code");

  if (hataParam) {
    if (state) await db.query("DELETE FROM google_oauth_durum WHERE state_ozeti = $1", [sha256Hex(state)]);
    const mesaj = hataParam === "access_denied" ? "Google yetkilendirmesi iptal edildi." : `Google yetkilendirme hatası: ${hataParam}`;
    return { basarili: false, mesaj };
  }
  if (!state || !code) return { basarili: false, mesaj: "Eksik OAuth dönüş parametresi (code/state)." };

  const durumSatiri = (
    await db.query<{
      state_ozeti: string; code_verifier_sifreli: string; redirect_uri: string; kullanici_id: number; kullanici_adi: string; kapsamlar: string[];
    }>("DELETE FROM google_oauth_durum WHERE state_ozeti = $1 AND bitis > now() RETURNING *", [sha256Hex(state)])
  ).rows[0];
  if (!durumSatiri) return { basarili: false, mesaj: "OAuth oturumu bulunamadı veya süresi dolmuş; bağlantıyı yeniden başlatın." };

  const yapi = await etkinYapilandirma(db, env);
  if (!yapi.clientId || !yapi.clientSecret) {
    return { basarili: false, mesaj: "Sunucuda Google Client ID veya Client Secret tanımlı değil." };
  }

  let codeVerifier: string;
  try { codeVerifier = alanCoz(durumSatiri.code_verifier_sifreli, BAGLAM_PKCE); }
  catch { return { basarili: false, mesaj: "PKCE doğrulayıcısı açılamadı; bağlantıyı yeniden başlatın." }; }

  const tokenGovde = new URLSearchParams({
    code,
    client_id: yapi.clientId,
    client_secret: yapi.clientSecret,
    redirect_uri: durumSatiri.redirect_uri,
    grant_type: "authorization_code",
    code_verifier: codeVerifier,
  });

  let token: TokenYaniti;
  try {
    const tr = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: tokenGovde.toString(),
      signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
    });
    token = (await tr.json().catch(() => ({}))) as TokenYaniti;
    if (!tr.ok || !token.access_token) {
      const m = sirTemizle(token.error_description || token.error || `Token alınamadı (${tr.status})`, [yapi.clientSecret]);
      await islemGunluguYaz(db, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLAN", ozet: "Token değişimi başarısız", durum: "HATA", hata: m });
      return { basarili: false, mesaj: m };
    }
  } catch (e) {
    const m = sirTemizle((e as Error).message || "Google token sunucusuna ulaşılamadı", [yapi.clientSecret]);
    await islemGunluguYaz(db, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLAN", ozet: "Token isteği hata verdi", durum: "HATA", hata: m });
    return { basarili: false, mesaj: m };
  }

  let info: UserInfoYaniti;
  try {
    const ur = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
    });
    info = (await ur.json().catch(() => ({}))) as UserInfoYaniti;
    if (!ur.ok || !info.email) {
      const m = `Google hesap bilgisi okunamadı (${ur.status})`;
      await islemGunluguYaz(db, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLAN", ozet: "UserInfo okunamadı", durum: "HATA", hata: m });
      return { basarili: false, mesaj: m };
    }
  } catch (e) {
    const m = sirTemizle((e as Error).message || "Google kullanıcı bilgisi sunucusuna ulaşılamadı", [yapi.clientSecret, token.access_token]);
    return { basarili: false, mesaj: m };
  }

  if (info.email_verified !== true) {
    await islemGunluguYaz(db, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLAN", ozet: "Doğrulanmamış e-posta reddedildi", durum: "HATA", hata: "E-posta doğrulanmamış" });
    return { basarili: false, mesaj: "Seçilen Google hesabının e-posta adresi doğrulanmamış." };
  }

  const eposta = info.email.trim().toLowerCase();
  const alan = eposta.split("@")[1] ?? "";
  if (yapi.izinliAlanAdi) {
    const hdUygun = !info.hd || info.hd.trim().toLowerCase() === yapi.izinliAlanAdi;
    if (alan !== yapi.izinliAlanAdi || !hdUygun) {
      const m = `Yalnız ${yapi.izinliAlanAdi} alan adındaki kurumsal Workspace hesabı bağlanabilir.`;
      await islemGunluguYaz(db, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLAN", ozet: "Yetkisiz alan adı reddedildi", durum: "HATA", hata: m });
      return { basarili: false, mesaj: m };
    }
  }

  const mevcut = yapi.satir;
  const refreshSifreli = token.refresh_token ? alanSifrele(token.refresh_token, BAGLAM_REFRESH) : mevcut?.refresh_token_sifreli ?? null;
  if (!refreshSifreli) {
    const m = "Google yenileme belirteci (refresh token) döndürmedi; hesabın uygulama erişimini kaldırıp yeniden deneyin.";
    await islemGunluguYaz(db, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLAN", ozet: "Refresh token eksik", durum: "HATA", hata: m });
    return { basarili: false, mesaj: m };
  }

  const bitis = new Date(Date.now() + Math.max(60, Number(token.expires_in ?? 3600)) * 1000);
  const verilenKapsamlar = token.scope ? token.scope.split(/\s+/).filter(Boolean) : durumSatiri.kapsamlar;
  const accessSifreli = alanSifrele(token.access_token, BAGLAM_ACCESS);

  await islem(db, async (q) => {
    await q.query(
      `INSERT INTO google_baglanti (id, durum, hesap_eposta, hesap_ad, hesap_sub, kapsamlar, access_token_sifreli, refresh_token_sifreli, token_bitis, baglayan_kullanici, baglanti_zamani, son_hata, guncelleme)
       VALUES (1,'BAGLI',$1,$2,$3,$4,$5,$6,$7,$8,now(),NULL,now())
       ON CONFLICT (id) DO UPDATE SET
         durum = 'BAGLI', hesap_eposta = EXCLUDED.hesap_eposta, hesap_ad = EXCLUDED.hesap_ad, hesap_sub = EXCLUDED.hesap_sub,
         kapsamlar = EXCLUDED.kapsamlar, access_token_sifreli = EXCLUDED.access_token_sifreli,
         refresh_token_sifreli = EXCLUDED.refresh_token_sifreli, token_bitis = EXCLUDED.token_bitis,
         baglayan_kullanici = EXCLUDED.baglayan_kullanici, baglanti_zamani = now(), son_hata = NULL, guncelleme = now()`,
      [eposta, info.name ?? null, info.sub ?? null, verilenKapsamlar, accessSifreli, refreshSifreli, bitis, durumSatiri.kullanici_adi],
    );
    await denetimYaz(q, { kullanici: durumSatiri.kullanici_adi, tablo: "google_baglanti", kayitId: 1, islem: "GÜNCELLE", olay: "GOOGLE_BAGLANDI", yeni: { hesap_eposta: eposta, kapsam_sayisi: verilenKapsamlar.length }, ip });
    await islemGunluguYaz(q, { kullanici: durumSatiri.kullanici_adi, servis: "AUTH", islem: "BAGLANDI", ozet: `Kurumsal hesap bağlandı (${eposta})`, durum: "BASARILI" });
  });
  return { basarili: true, mesaj: `Kurumsal Google Workspace hesabı bağlandı: ${eposta}`, eposta };
}

let yenilemeKilidi: Promise<string> | null = null;

async function belirtecYenile(db: Havuz, satir: GoogleBaglantiSatiri, env: NodeJS.ProcessEnv): Promise<string> {
  if (yenilemeKilidi) return yenilemeKilidi;
  yenilemeKilidi = (async () => {
    const yapi = await etkinYapilandirma(db, env);
    if (!yapi.clientId || !yapi.clientSecret) {
      throw new HttpHatasi(409, "google-ayar-eksik", "Google Client ID/Secret eksik; bağlantıyı yenileyin");
    }
    if (!satir.refresh_token_sifreli) {
      await db.query("UPDATE google_baglanti SET durum = 'SURESI_DOLDU', son_hata = 'Yenileme belirteci yok', guncelleme = now() WHERE id = 1");
      throw new HttpHatasi(409, "google-suresi-doldu", "Google bağlantısının süresi dolmuş; Ayarlar > Google Workspace ekranından yeniden bağlayın");
    }
    let refreshToken: string;
    try { refreshToken = alanCoz(satir.refresh_token_sifreli, BAGLAM_REFRESH); }
    catch {
      await db.query("UPDATE google_baglanti SET durum = 'HATA', son_hata = 'Kayıtlı yenileme belirteci açılamadı', guncelleme = now() WHERE id = 1");
      throw new HttpHatasi(409, "google-suresi-doldu", "Kayıtlı Google belirteci açılamadı; hesabı yeniden bağlayın");
    }

    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: yapi.clientId,
        client_secret: yapi.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
      signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
    });
    const j = (await r.json().catch(() => ({}))) as TokenYaniti;
    if (!r.ok || !j.access_token) {
      const m = sirTemizle(j.error_description || j.error || `Token yenilenemedi (${r.status})`, [yapi.clientSecret, refreshToken]);
      const yeniDurum = j.error === "invalid_grant" ? "SURESI_DOLDU" : "HATA";
      await db.query("UPDATE google_baglanti SET durum = $1, son_hata = $2, guncelleme = now() WHERE id = 1", [yeniDurum, m]);
      throw new HttpHatasi(409, "google-suresi-doldu", `Google erişimi yenilenemedi; hesabı yeniden bağlayın (${m})`);
    }
    const bitis = new Date(Date.now() + Math.max(60, Number(j.expires_in ?? 3600)) * 1000);
    await db.query(
      "UPDATE google_baglanti SET durum = 'BAGLI', access_token_sifreli = $1, token_bitis = $2, son_hata = NULL, guncelleme = now() WHERE id = 1",
      [alanSifrele(j.access_token, BAGLAM_ACCESS), bitis],
    );
    return j.access_token;
  })().finally(() => { yenilemeKilidi = null; });
  return yenilemeKilidi;
}

export async function gecerliBelirtec(
  db: Havuz,
  servis?: GoogleServis,
  env: NodeJS.ProcessEnv = process.env,
  zorlaYenile = false,
): Promise<string> {
  const satir = await baglantiSatiriOku(db);
  if (!satir || satir.durum !== "BAGLI") {
    throw new HttpHatasi(409, "google-bagli-degil", "Kurumsal Google Workspace bağlı değil; Ayarlar > Google Workspace ekranından bağlayın");
  }
  if (servis) {
    const etkin = servisleriNormallestir(satir.etkin_servisler);
    if (!etkin[servis]) {
      throw new HttpHatasi(409, "google-servis-kapali", `Google ${SERVIS_ADI[servis]} servisi Ayarlar > Google Workspace ekranında kapalı`);
    }
    const gereken = SERVIS_KAPSAM[servis];
    if (satir.kapsamlar.length > 0 && !satir.kapsamlar.includes(gereken)) {
      throw new HttpHatasi(409, "google-kapsam-eksik", `Google hesabında ${SERVIS_ADI[servis]} izni eksik; Ayarlar > Google Workspace ekranından yeniden bağlayın`);
    }
  }
  const taze = !zorlaYenile && satir.access_token_sifreli && satir.token_bitis && satir.token_bitis.getTime() > Date.now() + 60_000;
  if (taze) {
    try { return alanCoz(satir.access_token_sifreli!, BAGLAM_ACCESS); }
    catch { /* yenilemeye düş */ }
  }
  return belirtecYenile(db, satir, env);
}

/** Google REST API çağrısı: 401 alırsa 1 kez belirteci yenileyip yineler. */
export async function googleIstek<T = unknown>(
  db: Havuz,
  servis: GoogleServis | undefined,
  url: string,
  secenek: RequestInit = {},
  env: NodeJS.ProcessEnv = process.env,
): Promise<T> {
  const dene = async (zorla: boolean): Promise<Response> => {
    const belirtec = await gecerliBelirtec(db, servis, env, zorla);
    const headers = new Headers(secenek.headers);
    headers.set("authorization", `Bearer ${belirtec}`);
    return fetch(url, { ...secenek, headers, signal: secenek.signal ?? AbortSignal.timeout(ZAMAN_ASIMI_MS) });
  };
  let r = await dene(false);
  if (r.status === 401) r = await dene(true);
  if (!r.ok) {
    let detay = "";
    try {
      const t = await r.text();
      if (t) {
        const j = JSON.parse(t) as { error?: { message?: string } | string; error_description?: string };
        detay = typeof j.error === "object" ? (j.error?.message ?? "") : (j.error_description || j.error || t);
      }
    } catch { /* boş */ }
    const m = sirTemizle(detay || `HTTP ${r.status}`, []);
    throw new HttpHatasi(r.status === 404 ? 404 : r.status === 403 ? 403 : 502, "google-api-hatasi", `Google API hatası (${r.status}): ${m}`);
  }
  if (r.status === 204) return undefined as T;
  return (await r.json()) as T;
}

export async function baglantiyiKes(db: Havuz, kimlik: Kimlik, ip: string | null): Promise<void> {
  const satir = await baglantiSatiriOku(db);
  if (satir?.refresh_token_sifreli) {
    try {
      const rt = alanCoz(satir.refresh_token_sifreli, BAGLAM_REFRESH);
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: rt }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch { /* iptal isteği best-effort */ }
  }
  await islem(db, async (q) => {
    await q.query(
      `INSERT INTO google_baglanti (id, durum, guncelleme) VALUES (1,'BAGLI_DEGIL',now())
       ON CONFLICT (id) DO UPDATE SET
         durum = 'BAGLI_DEGIL', hesap_eposta = NULL, hesap_ad = NULL, hesap_sub = NULL, kapsamlar = '{}',
         access_token_sifreli = NULL, refresh_token_sifreli = NULL, token_bitis = NULL,
         baglayan_kullanici = NULL, baglanti_zamani = NULL, son_hata = NULL, guncelleme = now()`,
    );
    await denetimYaz(q, { kullanici: kimlik.kullaniciAdi, tablo: "google_baglanti", kayitId: 1, islem: "GÜNCELLE", olay: "GOOGLE_BAGLANTI_KESILDI", ip });
    await islemGunluguYaz(q, { kullanici: kimlik.kullaniciAdi, servis: "AUTH", islem: "KESILDI", ozet: "Kurumsal Google bağlantısı kesildi", durum: "BASARILI" });
  });
}

export { BAGLAM_SECRET };

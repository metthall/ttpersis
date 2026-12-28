import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { sheetOkuYetkili } from "../src/google/sheets.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Google Workspace entegrasyon testleri — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  let fX = 0, geciciKlasor = "";
  const sema = `t_ggl_${Date.now().toString(36)}`;
  const eskiAnahtar = process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
  const gercekFetch = globalThis.fetch;

  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await gercekFetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    let json: any = null;
    try { json = m ? JSON.parse(m) : null; } catch { json = m; }
    return { durum: r.status, json, metin: m };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${encodeURIComponent(kanal)}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;

  async function kullanici(ad: string, rol: string, firmalar: number[], tumFirmalar = false): Promise<{ id: number; token: string }> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    const t = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
    return { id: o.json.id, token: t };
  }

  beforeAll(async () => {
    geciciKlasor = mkdtempSync(join(tmpdir(), "hr-google-pg-"));
    process.env.TT_KAYNAK_ANAHTAR_DOSYASI = join(geciciKlasor, "anahtar");
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('GX','Örnek Firma A.Ş.') RETURNING id"))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });

  afterAll(async () => {
    globalThis.fetch = gercekFetch;
    await durdur?.();
    await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`);
    await yonetim?.end();
    if (eskiAnahtar === undefined) delete process.env.TT_KAYNAK_ANAHTAR_DOSYASI;
    else process.env.TT_KAYNAK_ANAHTAR_DOSYASI = eskiAnahtar;
    rmSync(geciciKlasor, { recursive: true, force: true });
  });

  it("yetki matrisi, OAuth PKCE akışı, Gmail/Drive/Takvim/Sheets, token yenileme ve bağlantı kesme", async () => {
    // 1) Yetkisiz ve kısıtlı kullanıcı kontrolleri
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('GGL_YOK','İzinsiz',FALSE) ON CONFLICT DO NOTHING");
    const yok = await kullanici("ggl.yok", "GGL_YOK", [fX]);
    expect((await rpc(yok.token, "google:durum")).durum).toBe(403);
    expect((await rpc(yok.token, "google:yonetimOzet")).durum).toBe(403);
    expect((await rpc(yok.token, "google:gmailGonder", {})).durum).toBe(403);

    // 2) Sadece google.yonet izni olup tumFirmalar=false olan kullanıcı reddedilmeli
    await sql("INSERT INTO rol (kod, ad, sistem) VALUES ('GGL_KISIT','Kısıtlı',FALSE) ON CONFLICT DO NOTHING");
    const { id: gId } = (await sql("INSERT INTO izin_grubu (kod, ad) VALUES ('G_GGL_KISIT','Google Kısıtlı') RETURNING id"))[0];
    await sql("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'google.yonet','ver'), ($1,'google.oku','ver')", [gId]);
    await sql("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ('GGL_KISIT',$1)", [gId]);
    const kisit = await kullanici("ggl.kisit", "GGL_KISIT", [fX], false);
    expect((await rpc(kisit.token, "google:durum")).durum).toBe(200);
    expect((await rpc(kisit.token, "google:yonetimOzet")).durum).toBe(403);

    // 3) Ayarları kaydet ve bağlantıyı başlat
    const ayarYanit = await rpc(admin, "google:ayarKaydet", {
      clientId: "test-client.apps.googleusercontent.com",
      clientSecret: "GOCSPX-test-secret-0001",
      izinliAlanAdi: "sirketiniz.com",
      etkinServisler: { gmail: true, drive: true, takvim: true, sheets: true },
    });
    expect(ayarYanit.durum).toBe(200);

    const ozetOnce = (await rpc(admin, "google:yonetimOzet")).json.sonuc;
    expect(ozetOnce.clientSecretKayitli).toBe(true);
    expect(JSON.stringify(ozetOnce)).not.toContain("GOCSPX-test-secret-0001");

    const baslat = await rpc(admin, "google:baglantiBaslat");
    expect(baslat.durum).toBe(200);
    const authUrl = new URL(baslat.json.sonuc.url);
    expect(authUrl.origin).toBe("https://accounts.google.com");
    expect(authUrl.searchParams.get("hd")).toBe("sirketiniz.com");
    const state = authUrl.searchParams.get("state")!;
    expect(state).toBeTruthy();

    // Mock Google API'leri
    const gidenIstekler: Array<{ url: string; method: string; body?: string }> = [];
    let olaySayac = 0;
    let accessSayac = 0;
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      // Yerel test sunucusuna giden istekleri gerçek fetch ile geçir
      if (url.startsWith(taban)) return gercekFetch(input, init);
      const method = init?.method ?? "GET";
      const bodyStr = typeof init?.body === "string" ? init.body : undefined;
      gidenIstekler.push({ url, method, body: bodyStr });

      const jsonRes = (veri: unknown, status = 200) => new Response(JSON.stringify(veri), { status, headers: { "content-type": "application/json" } });
      if (url === "https://oauth2.googleapis.com/token") {
        accessSayac++;
        return jsonRes({
          access_token: `access-tok-${accessSayac}`,
          refresh_token: "refresh-tok-1",
          expires_in: 3600,
          scope: "openid email profile https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/spreadsheets",
        });
      }
      if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
        const hdr = new Headers(init?.headers).get("authorization") ?? "";
        if (hdr.includes("wrong-domain")) {
          return jsonRes({ sub: "sub-2", email: "dis@baska.com", email_verified: true, hd: "baska.com" });
        }
        return jsonRes({ sub: "sub-1", email: "ornek@sirketiniz.com", email_verified: true, name: "Örnek Kurumsal", hd: "sirketiniz.com" });
      }
      if (url === "https://oauth2.googleapis.com/revoke") return new Response(null, { status: 200 });
      if (url.includes("/gmail/v1/users/me/messages/send")) return jsonRes({ id: "msg-1", threadId: "thr-1" });
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
        return jsonRes({ files: [{ id: "fld-1", name: "HR Klasör", mimeType: "application/vnd.google-apps.folder", webViewLink: "https://drive.google.com/fld-1" }] });
      }
      if (url.includes("/upload/drive/v3/files")) return jsonRes({ id: "drv-1", name: "test.pdf", webViewLink: "https://drive.google.com/drv-1" });
      if (url.includes("/drive/v3/about")) return jsonRes({ user: { emailAddress: "ornek@sirketiniz.com" } });
      if (url.includes("/calendar/v3/users/me/calendarList")) return jsonRes({ items: [{ id: "primary", summary: "Ana Takvim", primary: true, accessRole: "owner" }] });
      if (url.includes("/calendar/v3/calendars/") && method === "POST") return jsonRes({ id: `evt-${++olaySayac}` });
      if (url.includes("/calendar/v3/calendars/") && method === "PATCH") return jsonRes({ id: "evt-updated" });
      if (url === "https://sheets.googleapis.com/v4/spreadsheets" && method === "POST") {
        return jsonRes({ spreadsheetId: "sh-1", spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sh-1", sheets: [{ properties: { sheetId: 0 } }] });
      }
      if (url.includes("/values/") && method === "PUT") return jsonRes({ updatedCells: 4 });
      if (url.includes(":batchUpdate") && method === "POST") return jsonRes({});
      if (url.includes("/drive/v3/files/sh-1")) return jsonRes({ id: "sh-1" });
      if (url.includes("/spreadsheets/1AbCdEfGhIjKlMnOpQrSt?fields=")) {
        return jsonRes({ properties: { title: "Özel Tablo" }, sheets: [{ properties: { sheetId: 0, title: "Sayfa1" } }] });
      }
      if (url.includes("/spreadsheets/1AbCdEfGhIjKlMnOpQrSt/values/")) {
        return jsonRes({ values: [["Ad", "Not"], ["Personel A", "Tamam"]] });
      }
      return jsonRes({ error: { message: `Mock tanımsız: ${method} ${url}` } }, 500);
    });
    globalThis.fetch = mockFetch as typeof fetch;

    // 4) OAuth dönüşü — başarılı
    const donus = await http("GET", `/api/google/donus?code=kod-123&state=${encodeURIComponent(state)}`);
    expect(donus.durum).toBe(200);
    expect(donus.metin).toContain("ornek@sirketiniz.com");

    // Tek kullanımlık state tekrar kullanılamaz
    const donusTekrar = await http("GET", `/api/google/donus?code=kod-123&state=${encodeURIComponent(state)}`);
    expect(donusTekrar.durum).toBe(400);

    // 5) Yanlış alan adı reddi
    const b2 = await rpc(admin, "google:baglantiBaslat");
    const state2 = new URL(b2.json.sonuc.url).searchParams.get("state")!;
    const eskiImpl = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementationOnce(async () => new Response(JSON.stringify({ access_token: "wrong-domain", expires_in: 3600 }), { status: 200, headers: { "content-type": "application/json" } }));
    const donusYanlis = await http("GET", `/api/google/donus?code=kod-456&state=${encodeURIComponent(state2)}`);
    expect(donusYanlis.durum).toBe(400);
    expect(donusYanlis.metin).toContain("sirketiniz.com");
    mockFetch.mockImplementation(eskiImpl);

    // 6) Bağlantı testi
    const testR = await rpc(admin, "google:test");
    expect(testR.durum).toBe(200);
    expect(testR.json.sonuc.tamam).toBe(true);

    // 7) Gmail gönderme (normal + doküman ekli)
    const dokId = (await sql("INSERT INTO dokuman (firma_id, klasor, ad, tur, olusturan) VALUES ($1,'','deneme.pdf','PDF','yonetici') RETURNING id", [fX]))[0].id;
    await sql("INSERT INTO dokuman_surum (dokuman_id, no, dosya_adi, boyut, sha256, icerik, kullanici) VALUES ($1,1,'deneme.pdf',8,'abc',$2,'yonetici')", [dokId, Buffer.from("%PDF-1.4")]);
    const mailR = await rpc(admin, "google:gmailGonder", { kime: ["ornek@sirketiniz.com"], konu: "Deneme", metin: "Ektedir", dokumanId: Number(dokId), surumNo: 1 });
    expect(mailR.durum).toBe(200);
    expect(mailR.json.sonuc.id).toBe("msg-1");

    // 8) Drive listeleme + doküman yükleme
    const drvListe = await rpc(admin, "google:driveListe", { yalnizKlasor: true });
    expect(drvListe.durum).toBe(200);
    expect(drvListe.json.sonuc[0].id).toBe("fld-1");
    const drvYukle = await rpc(admin, "google:driveDokumanAktar", { dokumanId: Number(dokId) });
    expect(drvYukle.durum).toBe(200);
    expect(drvYukle.json.sonuc.id).toBe("drv-1");

    // 9) Takvim idempotent eşitleme (1. çalışma ekler, 2. çalışma değiştirmez)
    await sql("INSERT INTO takvim_etkinligi (alan_id, baslik, baslangic, bitis, tum_gun, olusturan_id) VALUES (NULL,'Test Toplantı','2026-06-10',NULL,TRUE,(SELECT id FROM kullanici WHERE kullanici_adi='yonetici'))");
    const eq1 = await rpc(admin, "google:takvimEsitle", { bas: "2026-06-01", son: "2026-06-30", kaynaklar: ["etkinlik"] });
    expect(eq1.durum).toBe(200);
    expect(eq1.json.sonuc.eklenen).toBe(1);
    const eq2 = await rpc(admin, "google:takvimEsitle", { bas: "2026-06-01", son: "2026-06-30", kaynaklar: ["etkinlik"] });
    expect(eq2.durum).toBe(200);
    expect(eq2.json.sonuc.eklenen).toBe(0);
    expect(eq2.json.sonuc.degismeyen).toBe(1);

    // 10) Sheets aktarma ve yetkili okuma
    const shAktar = await rpc(admin, "google:sheetsAktar", { baslik: "Örnek Rapor", sutunlar: ["Ad", "Tutar"], satirlar: [["Personel A", 1000]] });
    expect(shAktar.durum).toBe(200);
    expect(shAktar.json.sonuc.id).toBe("sh-1");

    const okunan = await sheetOkuYetkili(havuz, "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrSt/edit#gid=0");
    expect(okunan?.sutunlar).toEqual(["Ad", "Not"]);
    expect(okunan?.satirlar).toEqual([["Personel A", "Tamam"]]);

    // 11) İşlem günlüğü ve denetim izi yazılmış
    const ozetSon = (await rpc(admin, "google:yonetimOzet")).json.sonuc;
    expect(ozetSon.gunluk.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(ozetSon)).not.toContain("refresh-tok-1");
    expect(JSON.stringify(ozetSon)).not.toContain("access-tok-");

    // 12) Token süresi dolmuşsa otomatik yenileme
    await sql("UPDATE google_baglanti SET token_bitis = now() - interval '5 minutes' WHERE id = 1");
    const onceSay = accessSayac;
    expect((await rpc(admin, "google:takvimListe")).durum).toBe(200);
    expect(accessSayac).toBe(onceSay + 1);

    // 13) Bağlantıyı kes
    expect((await rpc(admin, "google:baglantiKes")).durum).toBe(200);
    expect((await rpc(admin, "google:durum")).json.sonuc.durum).toBe("BAGLI_DEGIL");
  });
});

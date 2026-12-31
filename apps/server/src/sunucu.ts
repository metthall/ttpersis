/**
 * HTTP(S) sunucusu: yönlendirme + kimlik/yetki ara katmanı + güvenlik başlıkları.
 * Her istekte: cihaz onayı (açıksa) → oturum doğrulama → parola değişimi zorunluluğu → CSRF → rol izni → (işleyicide) firma yetkisi.
 * Bilerek bağımlılıksız (node:http/https).
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as httpSunucu, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as httpsSunucu } from "node:https";
import type { AddressInfo } from "node:net";
import type { ChatgptUyeligi, Saglayici } from "@bordro/ai";
import type { Havuz } from "@bordro/db-pg";
import { API_KOKU, apiIstegi } from "./api/kapi.js";
import { denetimYaz } from "./denetim.js";
import { cerezOku, jsonGovde, jsonYanit } from "./http.js";
import { firmaErisimi, HttpHatasi, izinVar, type Kimlik } from "./kimlik.js";
import { WEB_CSP, webUygulamaYaniti } from "./web-uygulama.js";
import { katalogEsitle } from "./yetki/katalog.js";
import { oturumDogrula, VARSAYILAN_AYAR, type OturumAyari } from "./kimlik-servisi.js";
import { cihazCerezi, CihazKapisi, sunucununKendisi } from "./cihaz.js";
import { istekSay } from "./izleme.js";
import type { Log } from "./log.js";
import { kimlikRotalari } from "./rotalar/kimlik.js";
import { kilitRotalari } from "./rotalar/kilit.js";
import { rpcRotasi } from "./rotalar/rpc.js";
import { saglikRotasi } from "./rotalar/saglik.js";
import { veriRotalari } from "./rotalar/veri.js";
import { chatgptUyeligi, ortamSaglayicisi } from "./ai/modeller.js";
import { aiRotalari } from "./rotalar/ai.js";
import { aiGelistirmeRotalari } from "./rotalar/ai-gelistirme.js";
import { aiModelRotalari } from "./rotalar/ai-modeller.js";
import { aiSablonRotalari } from "./rotalar/ai-sablon.js";
import { baglantilarRotasi } from "./rotalar/baglantilar.js";
import { cihazRotalari } from "./rotalar/cihaz.js";
import { islerRotasi } from "./rotalar/isler.js";
import { kayitlarRotasi } from "./rotalar/kayitlar.js";
import { modullerRotasi } from "./rotalar/moduller.js";
import { sunucuAyarRotalari } from "./rotalar/sunucu-ayarlari.js";
import { sunucuDurumRotasi } from "./rotalar/sunucu-durum.js";
import { veritabaniRotalari } from "./rotalar/veritabani.js";
import { yonetimRotalari } from "./rotalar/yonetim.js";
import { yetkiRotalari } from "./rotalar/yetki.js";
import { CiktiKuyrugu } from "./cikti/kuyruk.js";
import { IptalEdildi, PythonHatasi, PythonIsci, type Isci } from "./cikti/isci.js";
import { ciktiRotalari } from "./rotalar/cikti.js";
import { yuklemeRotalari } from "./rotalar/yukleme.js";
import { veriKaynagiRotalari } from "./rpc/veri-kaynagi.js";
import { OtomasyonMotoru } from "./otomasyon/motor.js";
import { disBaglantiRotalari } from "./rotalar/dis-baglanti.js";
import { googleRotalari } from "./rotalar/google.js";
import { belgeRotalari } from "./rpc/belge.js";
import { icraGecmisRotalari } from "./rpc/icra-gecmis.js";
import { dokumanRotalari } from "./rpc/dokuman.js";
import { parametreRotalari } from "./rotalar/parametre.js";
import type { SunucuYapilandirmasi } from "./yapilandirma.js";

export { jsonYanit } from "./http.js";

/** Tarayıcı çerezi porta göre ayırmaz: aynı makinedeki eski sistemin çereziyle (`hr_oturum`) ad çakışırsa biri diğerinin oturumunu kapatır. */
export const CEREZ_ADI = "tt_oturum";

/** Statik giriş sayfası (yalnız bu beyaz liste; yol gezintisi yok). */
const STATIK: Record<string, { dosya: string; tur: string }> = {
  "/admin/": { dosya: "index.html", tur: "text/html; charset=utf-8" },
  "/stil.css": { dosya: "stil.css", tur: "text/css; charset=utf-8" },
  "/uygulama.js": { dosya: "uygulama.js", tur: "text/javascript; charset=utf-8" },
  "/yetki.js": { dosya: "yetki.js", tur: "text/javascript; charset=utf-8" },
  "/genel.js": { dosya: "genel.js", tur: "text/javascript; charset=utf-8" },
  "/sunucu.js": { dosya: "sunucu.js", tur: "text/javascript; charset=utf-8" },
  "/veritabani.js": { dosya: "veritabani.js", tur: "text/javascript; charset=utf-8" },
  "/kayitlar.js": { dosya: "kayitlar.js", tur: "text/javascript; charset=utf-8" },
  "/ayarlar.js": { dosya: "ayarlar.js", tur: "text/javascript; charset=utf-8" },
  "/cihazlar.js": { dosya: "cihazlar.js", tur: "text/javascript; charset=utf-8" },
  "/isler.js": { dosya: "isler.js", tur: "text/javascript; charset=utf-8" },
  "/moduller.js": { dosya: "moduller.js", tur: "text/javascript; charset=utf-8" },
  "/baglantilar.js": { dosya: "baglantilar.js", tur: "text/javascript; charset=utf-8" },
  "/duzen.js": { dosya: "duzen.js", tur: "text/javascript; charset=utf-8" },
  "/logo.svg": { dosya: "logo.svg", tur: "image/svg+xml" },
  "/sunucu-odasi.svg": { dosya: "sunucu-odasi.svg", tur: "image/svg+xml" },
  "/favicon.ico": { dosya: "favicon.ico", tur: "image/x-icon" },
};
/** Cihaz onayı açıkken tanınmayan bilgisayarın gördüğü sayfa ve o sayfanın ihtiyaçları; bunların dışındaki her şey kapalıdır. */
const ONAY_SAYFASI = { dosya: "cihaz.html", tur: "text/html; charset=utf-8" };
const ONAY_BETIGI = { dosya: "cihaz.js", tur: "text/javascript; charset=utf-8" };
const ONAYSIZ_STATIK = new Set(["/stil.css", "/logo.svg", "/favicon.ico"]);
const ONAYSIZ_UC = new Set(["/api/cihaz/durum", "/api/cihaz/istek"]);
const STATIK_KLASOR = new URL("../public/", import.meta.url);
const STATIK_CSP = "default-src 'none'; img-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export interface SunucuBagimliliklari {
  cfg: Pick<SunucuYapilandirmasi, "host" | "port" | "tls"> & { minIstemci?: string | null };
  havuz: Havuz;
  log: Log;
  ayar?: Partial<OturumAyari>;
  /** Python işçisi (test için sahte verilebilir); verilmezse gerçek işçi ihtiyaç anında başlar */
  isci?: Isci;
  /** Yapay zekâ sağlayıcısı (test için sahte verilebilir); verilmezse ortamdaki anahtardan kurulur, null: dosyada anahtar yok */
  ai?: Saglayici | null;
  /** Kişisel ChatGPT üyeliği (test için sahte verilebilir); süreç ilk kullanımda başlar */
  chatgpt?: ChatgptUyeligi;
}

/** "1.2.3" biçimli sürüm `en az` değerine eşit veya büyük mü? Geçersiz/eksik sürüm yetersizdir. */
export function surumYeterli(surum: string, enAz: string): boolean {
  const ayir = (v: string) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null);
  const a = ayir(surum.trim()), b = ayir(enAz);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  return true;
}

export interface Ctx {
  istek: IncomingMessage;
  yanit: ServerResponse;
  istekId: string;
  sorgu: URLSearchParams;
  params: Record<string, string>;
  /** Oturum gerektirmeyen rotalarda null */
  kimlik: Kimlik | null;
  ip: string | null;
  db: Havuz;
  ayar: OturumAyari;
  https: boolean;
  log: Log;
  kuyruk: CiktiKuyrugu;
  isci: Isci;
  ai: Saglayici | null;
  chatgpt: ChatgptUyeligi;
  /** `id`: isteği gönderen onaylı cihaz (yoksa null); `kendisi`: istek sunucu bilgisayarından mı */
  cihaz: { kapi: CihazKapisi; id: number | null; kendisi: boolean };
  otomasyon: OtomasyonMotoru;
  /** İşi başlatan otomasyon akışları; doğurduğu olaylar bu akışları yeniden başlatmaz */
  zincir?: number[];
  govde<T = Record<string, unknown>>(): Promise<T>;
  /** Firma yetkisi yoksa 403 (denetim izine yazılır) */
  firmaKontrol(firmaId: number): void;
  cerezAyarla(deger: string | null, maxAgeSn?: number): void;
}

export interface Rota {
  yontem: "GET" | "POST" | "PUT" | "DELETE";
  desen: string;
  /** false: oturumsuz (giriş gibi). Varsayılan true */
  oturum?: boolean;
  izin?: string;
  /** true: parola değiştirmesi beklenen kullanıcı da çağırabilir */
  parolaGerekmez?: boolean;
  yurut(c: Ctx): Promise<void>;
}

interface DerlenmisRota extends Rota { parcalar: string[] }

function eslestir(rotalar: DerlenmisRota[], yontem: string, yol: string): { rota?: DerlenmisRota; params: Record<string, string>; yolVar: boolean } {
  const p = yol.split("/");
  let yolVar = false;
  for (const r of rotalar) {
    if (r.parcalar.length !== p.length) continue;
    const params: Record<string, string> = {};
    let uyar = true;
    for (let i = 0; i < p.length; i++) {
      const d = r.parcalar[i]!;
      if (d.startsWith(":")) params[d.slice(1)] = decodeURIComponent(p[i]!);
      else if (d !== p[i]) { uyar = false; break; }
    }
    if (!uyar) continue;
    yolVar = true;
    if (r.yontem === yontem) return { rota: r, params, yolVar };
  }
  return { params: {}, yolVar };
}

export function sunucuOlustur(bag: SunucuBagimliliklari) {
  const { cfg, havuz, log } = bag;
  const isci: Isci = bag.isci ?? new PythonIsci();
  const kuyruk = new CiktiKuyrugu(havuz, isci, log);
  const kapi = new CihazKapisi();
  const ai = bag.ai === undefined ? ortamSaglayicisi() : bag.ai;
  const chatgpt = bag.chatgpt ?? chatgptUyeligi();
  const ayar: OturumAyari = { ...VARSAYILAN_AYAR, ...bag.ayar };
  const https = cfg.tls !== null;
  const otomasyon = new OtomasyonMotoru({ db: havuz, ayar, https, log, kuyruk, isci, ai, chatgpt, cihaz: { kapi, id: null, kendisi: true } });
  // Yetki kataloğu ilk istekte (süreç başına bir kez) veritabanına eşitlenir; başarısızsa sonraki istekte yeniden denenir.
  let katalogSozu: Promise<unknown> | null = null;
  const katalogHazir = (): Promise<unknown> => (katalogSozu ??= katalogEsitle(havuz).catch((e) => { katalogSozu = null; throw e; }));
  const rotalar: DerlenmisRota[] = [
    saglikRotasi, rpcRotasi, ...kimlikRotalari, ...googleRotalari, ...disBaglantiRotalari, ...yonetimRotalari, sunucuDurumRotasi, ...veritabaniRotalari, kayitlarRotasi, ...sunucuAyarRotalari, ...cihazRotalari, islerRotasi, modullerRotasi, baglantilarRotasi, ...yetkiRotalari, ...kilitRotalari, ...veriRotalari, ...ciktiRotalari, ...belgeRotalari, ...icraGecmisRotalari, ...dokumanRotalari, ...parametreRotalari, ...yuklemeRotalari, ...veriKaynagiRotalari, ...aiRotalari, ...aiModelRotalari, ...aiGelistirmeRotalari, ...aiSablonRotalari,
  ].map((r) => ({ ...r, parcalar: r.desen.split("/") }));

  async function yonlendir(istek: IncomingMessage, yanit: ServerResponse): Promise<void> {
    const istekId = randomUUID();
    const baslangic = Date.now();
    const url = new URL(istek.url ?? "/", "http://x");
    const yolAdi = url.pathname;
    /** Webhook adresi parola gibidir; günlüğe ve denetim izine yazılmaz */
    const yolIzi = yolAdi.replace(/^(\/api\/kanca\/).+/, "$1***");
    yanit.setHeader("x-istek-id", istekId);
    yanit.setHeader("x-content-type-options", "nosniff");
    yanit.setHeader("cache-control", "no-store");
    yanit.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    yanit.setHeader("referrer-policy", "no-referrer");
    if (https) yanit.setHeader("strict-transport-security", "max-age=31536000");
    yanit.on("finish", () => {
      const ms = Date.now() - baslangic;
      if (yolAdi !== "/api/saglik") istekSay(yanit.statusCode, ms); // bekçinin yoklamaları kullanım sayılmaz
      log("bilgi", "istek", { istekId, yontem: istek.method, yol: yolIzi, durum: yanit.statusCode, ms });
    });

    let kimlik: Kimlik | null = null;
    const ip = istek.socket.remoteAddress ?? null;
    const statikYaz = (durum: number, s: { dosya: string; tur: string }): void => {
      yanit.setHeader("content-security-policy", STATIK_CSP);
      yanit.writeHead(durum, { "content-type": s.tur });
      yanit.end(readFileSync(new URL(s.dosya, STATIK_KLASOR)));
    };
    try {
      // Cihaz kapısı her şeyden önce gelir: statik dosyalar, giriş, program uçları ve dış API dahil.
      const cihazAnahtari = cerezOku(istek, cihazCerezi.ad);
      const cihaz = { kapi, id: kapi.cihazId(cihazAnahtari), kendisi: sunucununKendisi(istek.socket.remoteAddress, istek.socket.localAddress) };
      const sayfaIstegi = istek.method === "GET" && !yolAdi.startsWith("/api/") && String(istek.headers.accept ?? "").includes("text/html");
      if (kapi.gecer(cihaz.kendisi, cihaz.id)) {
        if (cihaz.id !== null) {
          kapi.goruldu(havuz, cihaz.id, ip);
          if (sayfaIstegi) yanit.appendHeader("set-cookie", cihazCerezi.yaz(cihazAnahtari!, https));
        }
      } else if (istek.method === "GET" && yolAdi === "/cihaz.js") return statikYaz(200, ONAY_BETIGI);
      else if (sayfaIstegi) return statikYaz(403, ONAY_SAYFASI);
      else if (!(istek.method === "GET" && ONAYSIZ_STATIK.has(yolAdi)) && !ONAYSIZ_UC.has(yolAdi)) {
        return jsonYanit(yanit, 403, { hata: "cihaz-onaysiz", mesaj: "Bu bilgisayar onaylı değil. Sayfayı yenileyip onay isteyin." });
      }

      const statik = istek.method === "GET" && Object.hasOwn(STATIK, yolAdi) ? STATIK[yolAdi]! : null;
      if (statik) return statikYaz(200, statik);

      // Tarayıcı sürümü (masaüstü arayüzünün web derlemesi): yalnız GET, yalnız güvenli yollar.
      // Eski adresler: /uygulama/... → /...; /admin → /admin/ (kullanıcı ve yetki yönetimi sayfası).
      if (istek.method === "GET" && (yolAdi === "/uygulama" || yolAdi.startsWith("/uygulama/") || yolAdi === "/admin")) {
        const hedef = yolAdi === "/admin" ? "/admin/" : yolAdi.slice("/uygulama".length) || "/";
        yanit.writeHead(302, { location: `${hedef}${url.search}` }); yanit.end(); return;
      }
      // Tarayıcı sürümü artık kökte: /, /assets/..., /pyodide/... (API ve yönetim yolları aşağıda/yukarıda kendi işleyicilerinde).
      if (istek.method === "GET") {
        const w = webUygulamaYaniti(yolAdi);
        if (w && "govde" in w) {
          yanit.setHeader("content-security-policy", w.csp ?? WEB_CSP);
          if (w.onbellek) yanit.setHeader("cache-control", w.onbellek);
          else if (yolAdi.startsWith("/assets/")) yanit.setHeader("cache-control", "public, max-age=31536000, immutable"); // adı içerik özetli
          yanit.writeHead(200, { "content-type": w.tur });
          yanit.end(w.govde);
          return;
        }
        if (w && "yok" in w) return jsonYanit(yanit, 404, { hata: "bulunamadi" });
      }

      // Dış API: kendi anahtarı ve günlüğü var, oturum kullanmaz (varsayılan kapalı).
      if (yolAdi === API_KOKU || yolAdi.startsWith(`${API_KOKU}/`)) return await apiIstegi(istek, yanit, url, havuz, log, ip);

      const { rota, params, yolVar } = eslestir(rotalar, istek.method ?? "", yolAdi);
      if (!rota) {
        if (yolVar) {
          yanit.setHeader("allow", rotalar.filter((r) => r.desen === yolAdi).map((r) => r.yontem).join(", "));
          return jsonYanit(yanit, 405, { hata: "yöntem desteklenmiyor" });
        }
        return jsonYanit(yanit, 404, { hata: "bulunamadi" });
      }

      // Asgari istemci sürümü: eski istemci iş kanallarına (RPC) giremez (426); sağlık ve giriş etkilenmez.
      // (Sunucunun kendi web sayfası çerezle gelir ve her zaman günceldir; denetim Bearer ile gelen Electron/terminal istemcileri içindir.)
      if (cfg.minIstemci && yolAdi.startsWith("/api/rpc/") && /^Bearer /.test(String(istek.headers.authorization ?? "")) && !surumYeterli(String(istek.headers["x-istemci-surum"] ?? ""), cfg.minIstemci)) {
        throw new HttpHatasi(426, "istemci-eski", `İstemci sürümü eski; en az ${cfg.minIstemci} gerekli. Uygulamayı güncelleyin.`, { minIstemci: cfg.minIstemci });
      }

      let cerezle = false;
      if (rota.oturum !== false) {
        const bearer = /^Bearer (\S+)$/.exec(String(istek.headers.authorization ?? ""))?.[1];
        const cerez = cerezOku(istek, CEREZ_ADI);
        const belirtec = bearer ?? cerez;
        cerezle = !bearer && Boolean(cerez);
        if (belirtec) await katalogHazir();
        kimlik = belirtec ? await oturumDogrula(havuz, belirtec, ayar) : null;
        if (!kimlik) throw new HttpHatasi(401, "oturum-yok", "Oturum açın");
        if (kimlik.parolaDegistirmeli && !rota.parolaGerekmez) throw new HttpHatasi(403, "parola-degistir", "Önce parolanızı değiştirin");
      }
      // CSRF: yalnız çerezle kimlik doğrulanan, durum değiştiren isteklerde (Bearer ortam kimlik bilgisi değildir)
      if (kimlik && cerezle && istek.method !== "GET") {
        const origin = istek.headers.origin;
        if (origin && new URL(origin).host !== istek.headers.host) throw new HttpHatasi(403, "origin-hatali");
        if (istek.headers["x-csrf-token"] !== kimlik.csrf) throw new HttpHatasi(403, "csrf-hatali", "CSRF belirteci eksik veya hatalı");
      }
      if (rota.izin && kimlik && !izinVar(kimlik, rota.izin)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${rota.izin})`);

      // İstemci bağlantıyı keserse (tarayıcıda İptal) bu isteğin işçi çağrıları bırakılır; yanıt yazılmış olarak kapanan bağlantı iptal sayılmaz.
      const iptal = new AbortController();
      yanit.once("close", () => { if (!yanit.writableFinished) iptal.abort(); });
      const istekIsci: Isci = { cagir: (y, p, ms, s) => isci.cagir(y, p, ms, { signal: iptal.signal, ...s }), durdur: () => isci.durdur() };
      const c: Ctx = {
        istek, yanit, istekId, sorgu: url.searchParams, params, kimlik, ip, db: havuz, ayar, https, log, kuyruk, isci: istekIsci, ai, chatgpt, cihaz, otomasyon,
        govde: <T>() => jsonGovde<T>(istek) as Promise<T>,
        firmaKontrol(firmaId) {
          if (!kimlik || !firmaErisimi(kimlik, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId });
        },
        cerezAyarla(deger, maxAgeSn) {
          const ozellikler = ["Path=/", "HttpOnly", "SameSite=Strict", ...(https ? ["Secure"] : [])];
          if (deger === null) ozellikler.push("Max-Age=0");
          else if (maxAgeSn) ozellikler.push(`Max-Age=${maxAgeSn}`);
          yanit.setHeader("set-cookie", `${CEREZ_ADI}=${deger === null ? "" : encodeURIComponent(deger)}; ${ozellikler.join("; ")}`);
        },
      };
      await rota.yurut(c);
    } catch (e) {
      if (e instanceof HttpHatasi) {
        if ((e.durum === 403 || e.ek.denetle === true) && kimlik) {
          await denetimYaz(havuz, { kullanici: kimlik.kullaniciAdi, tablo: "erisim", olay: "IZIN_YOK", yeni: { yontem: istek.method, yol: yolIzi, neden: e.kod, ...e.ek }, ip }).catch(() => {});
        }
        if (!yanit.headersSent) jsonYanit(yanit, e.durum, e.ek.denetle === true ? { hata: e.kod, mesaj: e.message } : { hata: e.kod, mesaj: e.message, ...e.ek });
        return;
      }
      // Okuyucunun bilinçli verdiği iletiler (ör. "puantaj sayfası tanınamadı") kullanıcıya gösterilir; diğer Python hataları gizli kalır.
      if (e instanceof PythonHatasi && e.tur === "ValueError") {
        if (!yanit.headersSent) jsonYanit(yanit, 422, { hata: "dosya-okunamadi", mesaj: e.message.slice("ValueError: ".length) });
        return;
      }
      if (e instanceof IptalEdildi) { log("bilgi", "istek iptal edildi", { istekId, yol: yolIzi }); if (!yanit.headersSent && !yanit.destroyed) jsonYanit(yanit, 499, { hata: "iptal-edildi", mesaj: "İptal edildi" }); return; }
      log("hata", "işlenmeyen hata", { istekId, yontem: istek.method, yol: yolIzi, hata: (e as Error).message });
      if (!yanit.headersSent) jsonYanit(yanit, 500, { hata: "sunucu-hatasi", istekId });
      else yanit.end();
    }
  }

  const server: Server = cfg.tls
    ? httpsSunucu({ cert: cfg.tls.cert, key: cfg.tls.key, minVersion: "TLSv1.2" }, yonlendir)
    : httpSunucu(yonlendir);
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;

  return {
    server,
    kuyruk,
    otomasyon,
    baslat: () => new Promise<AddressInfo>((coz, red) => {
      server.once("error", red);
      // kuyruk temizliği başarısız olursa (örn. veritabanı yok) sunucu yine açılır; sağlık ucu durumu bildirir
      kuyruk.baslat().catch(() => log("hata", "çıktı kuyruğu başlatılamadı")).then(() => kapi.baslat(havuz))
        .then(() => katalogHazir()).then(() => otomasyon.baslat()).catch((e) => log("hata", "otomasyon başlatılamadı", { hata: (e as Error).message })).then(() => server.listen(cfg.port, cfg.host, () => coz(server.address() as AddressInfo)), red);
    }),
    durdur: async () => {
      await otomasyon.durdur();
      return new Promise<void>((coz) => {
      kuyruk.durdur();
      kapi.durdur();
      chatgpt.kapat();
      server.close(() => coz());
      server.closeIdleConnections();
      setTimeout(() => server.closeAllConnections(), 5_000).unref();
      });
    },
  };
}

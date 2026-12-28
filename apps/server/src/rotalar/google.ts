/**
 * Google OAuth 2.0 dönüş rotası: `GET /api/google/donus`.
 * `hr_oturum` çerezi `SameSite=Strict` olduğu için Google yönlendirmesinde gelmez; bu yüzden `oturum: false`.
 * Güvenlik tek kullanımlık 256-bit `state` + PKCE `code_verifier` (`google_oauth_durum`) ile sağlanır.
 */
import { donusIsle } from "../google/oauth.js";
import type { Rota } from "../sunucu.js";

const htmlKacis = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const googleRotalari: Rota[] = [
  {
    yontem: "GET",
    desen: "/api/google/donus",
    oturum: false,
    async yurut(c) {
      const sonuc = await donusIsle(c.db, c.sorgu, c.ip);
      const baslik = sonuc.basarili ? "Google Workspace bağlandı" : "Bağlantı kurulamadı";
      const renk = sonuc.basarili ? "#059669" : "#dc2626";
      const veri = JSON.stringify({ tur: "google-oauth", basarili: sonuc.basarili, mesaj: sonuc.mesaj }).replace(/</g, "\\u003c");
      const html = `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <title>${htmlKacis(baslik)}</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a}
    .k{max-width:440px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:24px;box-shadow:0 2px 10px rgba(15,23,42,.06);text-align:center}
    h1{font-size:18px;margin:0 0 8px;color:${renk}}
    p{font-size:14px;line-height:1.5;margin:0 0 16px;color:#334155}
    a,button{display:inline-block;padding:8px 16px;border-radius:6px;border:1px solid #cbd5e1;background:#f1f5f9;color:#0f172a;text-decoration:none;font-size:13px;cursor:pointer}
  </style>
</head>
<body>
  <div class="k">
    <h1>${htmlKacis(baslik)}</h1>
    <p>${htmlKacis(sonuc.mesaj)}</p>
    <a href="/uygulama/">Uygulamaya dön</a>
  </div>
  <script>
    (function(){
      var veri = ${veri};
      if (window.opener && !window.opener.closed) {
        try { window.opener.postMessage(veri, window.location.origin); } catch (e) {}
        if (veri.basarili) setTimeout(function(){ window.close(); }, 900);
      }
    })();
  </script>
</body>
</html>`;
      c.yanit.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'");
      c.yanit.writeHead(sonuc.basarili ? 200 : 400, { "content-type": "text/html; charset=utf-8" });
      c.yanit.end(html);
    },
  },
];

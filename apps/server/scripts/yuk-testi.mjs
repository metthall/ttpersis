// Yük testi: N eşzamanlı kullanıcı oturum açar, sonra firma/personel/bordro okur ve ölçer (p50/p95/hata).
// Kullanım: TT_YUK_ADRES=http://127.0.0.1:8443 TT_YUK_KULLANICI=... TT_YUK_PAROLA=... npm run yuk-testi -w @bordro/server -- [kullanıcı=20] [tekrar=10]
// UYARI: gerçek firma verisiyle değil, deneme verisiyle çalıştırın; yalnız OKUMA yapar. Parola konsola yazılmaz.
const adres = (process.env.TT_YUK_ADRES || "http://127.0.0.1:8443").replace(/\/$/, "");
const kullanici = process.env.TT_YUK_KULLANICI, parola = process.env.TT_YUK_PAROLA;
const N = Number(process.argv[2] || 20), TEKRAR = Number(process.argv[3] || 10);
if (!kullanici || !parola) { console.error("TT_YUK_KULLANICI ve TT_YUK_PAROLA tanımlı olmalı"); process.exit(2); }

const sureler = []; let hata = 0; const hatalar = new Map();
async function olc(ad, f) {
  const t = performance.now();
  try { const r = await f(); sureler.push([ad, performance.now() - t]); if (r && r.status >= 400) { hata++; hatalar.set(`${ad}:${r.status}`, (hatalar.get(`${ad}:${r.status}`) ?? 0) + 1); } return r; }
  catch (e) { hata++; hatalar.set(`${ad}:${e.code ?? e.message}`, (hatalar.get(`${ad}:${e.code ?? e.message}`) ?? 0) + 1); return null; }
}
const rpc = (belirtec, kanal, ...a) => fetch(`${adres}/api/rpc/${encodeURIComponent(kanal)}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${belirtec}` }, body: JSON.stringify({ a }) });

async function kullaniciDongusu(i) {
  const g = await olc("giriş", () => fetch(`${adres}/api/oturum`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kullaniciAdi: kullanici, parola }) }));
  if (!g || g.status !== 200) return;
  const j = await g.json();
  const b = j.belirtec;
  if (!b) { hata++; return; }
  const firmalar = await (await rpc(b, "kayit:liste", "firma")).json();
  const firma = firmalar.sonuc?.[0]?.id;
  for (let k = 0; k < TEKRAR; k++) {
    await olc("firma listesi", () => rpc(b, "kayit:liste", "firma"));
    await olc("personel listesi", () => rpc(b, "kayit:liste", "personel"));
    if (firma) await olc("bordro getir", () => rpc(b, "bordro:getir", firma, 2026, 1 + (k % 12)));
  }
}

const t0 = performance.now();
await Promise.all(Array.from({ length: N }, (_, i) => kullaniciDongusu(i)));
const toplamSn = (performance.now() - t0) / 1000;
const grup = new Map();
for (const [ad, ms] of sureler) { if (!grup.has(ad)) grup.set(ad, []); grup.get(ad).push(ms); }
const yuzde = (d, p) => d[Math.min(d.length - 1, Math.floor(d.length * p))];
console.log(`${N} eşzamanlı kullanıcı × ${TEKRAR} tekrar — toplam ${toplamSn.toFixed(1)} sn, ${sureler.length} istek, hata ${hata}`);
for (const [ad, d] of grup) { d.sort((a, b) => a - b); console.log(`  ${ad.padEnd(16)} n=${String(d.length).padStart(4)}  p50=${yuzde(d, 0.5).toFixed(0)} ms  p95=${yuzde(d, 0.95).toFixed(0)} ms  en yavaş=${d[d.length - 1].toFixed(0)} ms`); }
if (hatalar.size) console.log("  Hatalar:", Object.fromEntries(hatalar));
process.exitCode = hata ? 1 : 0;

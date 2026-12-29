"use strict";
// Tanınmayan bilgisayarın gördüğü tek sayfa: onay ister, kodu gösterir, onaylanınca asıl sayfayı açar. Çerez HttpOnly'dir; anahtar bu betiğe hiç verilmez.
const $ = (id) => document.getElementById(id);
async function cagir(yontem, yol, govde) {
  const r = await fetch(yol, { method: yontem, headers: govde ? { "content-type": "application/json" } : {}, body: govde && JSON.stringify(govde), credentials: "same-origin" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.mesaj || "İşlem başarısız.");
  return j;
}
function ciz(d) {
  if (d.durum === "onayli") { location.reload(); return; }
  const bekliyor = d.durum === "bekliyor", degisti = $("bekle").hidden === bekliyor;
  $("ist").hidden = bekliyor; $("bekle").hidden = !bekliyor;
  if (bekliyor) { $("kod").textContent = `${d.kod.slice(0, 3)} ${d.kod.slice(3)}`; $("bekle-ad").textContent = d.ad; }
  else if (degisti || document.activeElement === document.body) $("ad").focus();
}
async function bak() {
  try { ciz(await cagir("GET", "/api/cihaz/durum")); $("hata").textContent = ""; }
  catch { $("hata").textContent = "Sunucuya ulaşılamıyor; yeniden deneniyor."; }
}
$("ist").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("hata").textContent = "";
  try { ciz(await cagir("POST", "/api/cihaz/istek", { ad: $("ad").value })); }
  catch (h) { $("hata").textContent = h instanceof TypeError ? "Sunucuya ulaşılamadı." : h.message; }
});
bak();
// Yalnız beklerken yoklanır; form açıkken yazılan ad ve hata iletisi bozulmaz.
setInterval(() => { if (!$("bekle").hidden) bak(); }, 5000);

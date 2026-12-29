"use strict";
// Yönetim > Cihazlar (yalnız kullanici.yonet): cihaz onayını açma/kapama, bekleyen istekler, onaylı bilgisayarlar. Değerler textContent ile yazılır.
let hVeri = null;
const hTarayici = (a) => {
  const t = /Edg\//.test(a) ? "Edge" : /OPR\//.test(a) ? "Opera" : /Firefox\//.test(a) ? "Firefox" : /Chrome\//.test(a) ? "Chrome" : /Safari\//.test(a) ? "Safari" : "Bilinmeyen tarayıcı";
  const s = /Windows/.test(a) ? "Windows" : /Android/.test(a) ? "Android" : /iPhone|iPad/.test(a) ? "iOS" : /Mac OS/.test(a) ? "Mac" : /Linux/.test(a) ? "Linux" : "";
  return s ? `${t}, ${s}` : t;
};
function hDugme(metin, aciklama, sinif, is) {
  const b = oge("button", metin, sinif); b.type = "button"; b.setAttribute("aria-label", aciklama);
  b.addEventListener("click", is); return b;
}
function hAdHucre(c, ek) { const td = oge("td", c.ad); td.append(oge("small", ek)); return td; }

function cihazCiz(d) {
  if (JSON.stringify(d) === JSON.stringify(hVeri)) return; // değişmediyse yeniden çizilmez; klavye odağı yerinde kalır
  hVeri = d;
  const bekleyen = d.liste.filter((c) => c.durum === "BEKLIYOR"), onayli = d.liste.filter((c) => c.durum === "ONAYLI");
  $("h-durum").textContent = d.acik ? "Açık: yalnız onaylı bilgisayarlar ve sunucu bilgisayarı girebilir." : "Kapalı: ağdaki her bilgisayar giriş sayfasını açabilir.";
  $("h-durum").className = d.acik ? "" : "uyari";
  $("h-degistir").textContent = d.acik ? "Cihaz onayını kapat" : "Cihaz onayını aç";
  $("h-degistir").className = d.acik ? "ikincil" : "";
  $("h-ad-kutu").hidden = d.acik || d.sunucuda || d.liste.some((c) => c.bu);
  $("h-ben").hidden = !d.sunucuda;
  gDoldur("h-bekleyen", bekleyen.map((c) => {
    const kod = oge("td"); kod.append(oge("b", `${c.kod.slice(0, 3)} ${c.kod.slice(3)}`, "h-kod"));
    const is = oge("td", undefined, "h-is");
    is.append(hDugme("Onayla", `${c.ad} bilgisayarını onayla`, "", () => { if (confirm(`${c.ad} onaylansın mı?\n\nKod: ${c.kod.slice(0, 3)} ${c.kod.slice(3)}\nKişinin ekranında bu kodu gördüğünden emin olun.`)) hGonder("POST", `/api/cihazlar/${c.id}/onayla`, {}, `${c.ad} onaylandı.`); }),
      hDugme("Reddet", `${c.ad} isteğini reddet`, "ikincil", () => hGonder("POST", `/api/cihazlar/${c.id}/kaldir`, {}, `${c.ad} isteği reddedildi.`)));
    return [kod, hAdHucre(c, hTarayici(c.ajan || "")), c.ip || "", sZaman(c.istek), is];
  }), "Bekleyen istek yok.", 5);
  gDoldur("h-onayli", onayli.map((c) => {
    const is = oge("td", undefined, "h-is");
    is.append(hDugme("Kaldır", `${c.ad} bilgisayarını kaldır`, "ikincil", () => hKaldir(c)));
    return [hAdHucre(c, hTarayici(c.ajan || "") + (c.bu ? " · bu bilgisayar" : "")), c.ip || "", c.sonGorulme ? sZaman(c.sonGorulme) : "Henüz girmedi", `${sZaman(c.onay)}, ${c.onaylayan}`, is];
  }), "Onaylı bilgisayar yok.", 5);
}
async function cihazlarYukle() {
  if (!ben || $("cihazlar").hidden) return;
  try { cihazCiz(await api("GET", "/api/cihazlar")); $("h-hata").textContent = ""; } catch (e) { $("h-hata").textContent = hataMetni(e); }
}
async function hGonder(yontem, yol, govde, ileti) {
  $("h-hata").textContent = ""; $("h-tamam").textContent = "";
  try { cihazCiz(await api(yontem, yol, govde)); $("h-tamam").textContent = ileti; }
  catch (e) { await cihazlarYukle(); $("h-hata").textContent = hataMetni(e); }
}
function hKaldir(c) {
  if (!confirm(c.bu && !hVeri.sunucuda ? `${c.ad} şu an kullandığınız bilgisayar. Kaldırırsanız oturumunuz kapanır${hVeri.acik ? " ve yeniden onay gerekir" : ""}. Kaldırılsın mı?` : `${c.ad} kaldırılsın mı? Açık oturumu hemen kapanır${hVeri.acik ? "; yeniden girmek için onay gerekir" : ""}.`)) return;
  hGonder("POST", `/api/cihazlar/${c.id}/kaldir`, { onay: true }, `${c.ad} kaldırıldı.`);
}
$("h-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!hVeri) return;
  const acik = !hVeri.acik;
  if (!acik && !confirm("Cihaz onayı kapatılsın mı? Ağdaki her bilgisayar giriş sayfasını açabilir. Onaylı bilgisayarlar silinmez.")) return;
  hGonder("PUT", "/api/cihazlar/ayar", $("h-ad-kutu").hidden ? { acik } : { acik, ad: $("h-ad").value }, acik ? "Cihaz onayı açıldı." : "Cihaz onayı kapatıldı.");
});
$("h-yenile").addEventListener("click", () => { $("h-tamam").textContent = ""; cihazlarYukle(); });
// Sayfa açık dururken yeni istekler kendiliğinden görünür.
setInterval(() => { if (sekmeAktif === "cihazlar" && !document.hidden && !$("panel").hidden) cihazlarYukle(); }, 10000);

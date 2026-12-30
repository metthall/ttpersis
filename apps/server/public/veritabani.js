"use strict";
// Yönetim > Veritabanı (yalnız kullanici.yonet): performans, kapasite, bakım, yedek, bütünlük, güvenlik, yapı denetimleri; iki eylem: tabloya bakım, bütünlük denetimi.
// Değerler textContent ile yazılır. Sekme görünürken dakikada bir yenilenir; sol menüdeki sayı aynı sonucu okur.
const V_DURUM = { iyi: ["Yolunda", "iyi"], dikkat: ["Dikkat", "dikkat"], kotu: ["Sorun", "kotu"], bilgi: ["Bilgi", ""], bilinmiyor: ["Bilinmiyor", ""] };
const V_ALAN = { performans: "Performans", kapasite: "Kapasite", bakim: "Bakım", yedek: "Yedek ve geri yükleme", butunluk: "Veri bütünlüğü", guvenlik: "Güvenlik", yapi: "Yapı değişiklikleri" };
const vMs = (ms) => (ms >= 1000 ? `${sSayi(ms / 1000, 1)} sn` : `${sSayi(ms)} ms`);
let vZamanlayici = null, vIstekNo = 0;

function vRozet(sorun, kotu) {
  const r = $("v-rozet"); r.hidden = !sorun; r.textContent = String(sorun); r.dataset.durum = kotu ? "kotu" : "dikkat";
  r.setAttribute("aria-label", `${sorun} konu dikkat istiyor`);
}
async function veritabaniRozeti() {
  if (!ben || !ben.izinler.includes("kullanici.yonet")) return;
  try { const o = await api("GET", "/api/veritabani/ozet"); vRozet(o.sorun, o.kotu); } catch { const r = $("v-rozet"); r.hidden = false; r.textContent = "?"; r.dataset.durum = "dikkat"; r.setAttribute("aria-label", "Veritabanı durumu okunamadı"); }
}

function vGoster(d) {
  vRozet(d.sorun, d.kotu);
  $("v-ozet").dataset.durum = d.kotu ? "kotu" : d.sorun ? "dikkat" : "iyi";
  $("v-ozet-b").textContent = d.sorun ? `Dikkat edilmesi gereken ${d.sorun} konu var` : "Veritabanı sağlıklı";
  const sorunlar = d.denetimler.filter((x) => x.durum === "kotu" || x.durum === "dikkat").sort((a, b) => (a.durum === "kotu" ? 0 : 1) - (b.durum === "kotu" ? 0 : 1));
  $("v-uyarilar").replaceChildren(...sorunlar.map((x) => oge("li", `${V_ALAN[x.alan]} · ${x.ad}: ${x.deger}.${x.not ? ` ${x.not}` : ""}`)));

  const kutu = $("v-alanlar"); bos(kutu);
  for (const [alan, ad] of Object.entries(V_ALAN)) {
    const kart = oge("div", undefined, "kart"), tablo = oge("table", undefined, "k-tablo v-denetim"), govde = oge("tbody");
    kart.append(oge("h3", ad));
    for (const x of d.denetimler.filter((y) => y.alan === alan)) gSatir(govde, iHucre(x.ad, x.not), oge("td", x.deger), etiket(...V_DURUM[x.durum]));
    tablo.append(govde); kart.append(tablo); kutu.append(kart);
  }

  gDoldur("v-yavas", d.yavas.map((y) => [oge("code", y.sorgu, "v-sorgu"), sSayi(y.adet), vMs(y.ortMs), vMs(y.enUzunMs), y.sonGun.split("-").reverse().join(".")]), "Son 7 günde yarım saniyeyi aşan sorgu yok.", 5);

  const suruyor = d.bakim && !d.bakim.bitis;
  gDoldur("v-tablolar", d.tablolar.map((t) => {
    const b = oge("button", suruyor && d.bakim.tablo === t.tablo ? "Sürüyor…" : "Bakım yap", "ikincil"); b.type = "button"; b.disabled = Boolean(suruyor); b.dataset.tablo = t.tablo;
    b.setAttribute("aria-label", `${t.tablo} tablosuna bakım yap`);
    return [t.tablo, sSayi(t.satir), sBoyut(t.boyut), t.buyume === null ? "—" : `${t.buyume < 0 ? "-" : "+"}${sBoyut(Math.abs(t.buyume))} (${t.buyumeGun} gün)`, t.bakimGerek ? etiket("Bakım gerek", "dikkat") : sZaman(t.sonBakim), d.bakimYapabilir ? b : "—"];
  }), "Tablo yok.", 6);
  $("v-bakim").textContent = !d.bakim ? "" : suruyor ? `${d.bakim.tablo} tablosuna bakım yapılıyor. Program bu sırada kullanılabilir.` : d.bakim.tamam ? `${d.bakim.tablo} tablosunun bakımı bitti (${sZaman(d.bakim.bitis)}).` : `${d.bakim.tablo} tablosunun bakımı yapılamadı.`;

  $("v-denetle").hidden = !d.denetleyebilir; $("v-denetle").disabled = d.denetimSuruyor;
  $("v-butunluk-kart").hidden = !d.denetleyebilir;
  gDoldur("v-butunluk", (d.butunluk ? d.butunluk.sonuc : []).map((x) => [iHucre(x.baslik, x.ornekler.join(", ")), sSayi(x.adet), etiket(x.seviye === "HATA" ? "Hata" : "Uyarı", x.seviye === "HATA" ? "kotu" : "dikkat")]), d.butunluk ? "Sorun bulunmadı." : "Henüz denetlenmedi.", 3);
  gDoldur("v-gocler", d.gocler.map((g) => [String(g.surum), g.ad.replaceAll("_", " "), sZaman(g.uygulama)]), "Kayıt yok.", 3);
  clearTimeout(vZamanlayici);
  if (suruyor) vZamanlayici = setTimeout(() => { if (sekmeAktif === "veritabani") veritabaniYukle(); }, 3000);
}

async function veritabaniYukle(taze) {
  if (!ben || !ben.izinler.includes("kullanici.yonet")) return;
  const no = ++vIstekNo;
  try {
    const d = await api("GET", `/api/veritabani${taze === true ? "?taze=1" : ""}`);
    if (no !== vIstekNo) return;
    $("v-hata").textContent = "";
    vGoster(d);
    $("v-guncel").textContent = `Ölçüm: ${new Date(d.zaman).toLocaleTimeString("tr-TR")}`;
  } catch (e) {
    if (no !== vIstekNo) return;
    $("v-ozet").dataset.durum = "kotu"; veritabaniRozeti(); $("v-ozet-b").textContent = "Durum okunamadı"; bos($("v-uyarilar"));
    $("v-hata").textContent = hataMetni(e);
  }
}
$("v-yenile").addEventListener("click", () => veritabaniYukle(true));
$("v-denetle").addEventListener("click", async () => {
  $("v-denetle").disabled = true; $("v-hata").textContent = ""; $("v-denetim-durum").textContent = "Denetleniyor…";
  try { const r = await api("POST", "/api/veritabani/denetim", {}); $("v-denetim-durum").textContent = r.hatali ? `${r.kural} kuraldan ${r.hatali} tanesinde sorun var.` : `${r.kural} kuralın hepsi temiz.`; }
  catch (e) { $("v-denetim-durum").textContent = ""; $("v-hata").textContent = hataMetni(e); }
  await veritabaniYukle();
});
$("v-tablolar").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-tablo]"); if (!b) return;
  for (const x of $("v-tablolar").querySelectorAll("button")) x.disabled = true;
  let hata = "";
  try { await api("POST", "/api/veritabani/bakim", { tablo: b.dataset.tablo }); } catch (h) { hata = hataMetni(h); }
  await veritabaniYukle();
  if (hata) $("v-hata").textContent = hata;
});
setInterval(() => { if ($("panel").hidden || document.hidden) return; if (sekmeAktif === "veritabani") veritabaniYukle(); else veritabaniRozeti(); }, 60000);

"use strict";
// Yönetim > Veritabanı (yalnız kullanici.yonet): performans, kapasite, bakım, yedek, bütünlük, güvenlik, yapı denetimleri; iki eylem: tabloya bakım, bütünlük denetimi.
// Değerler textContent ile yazılır. Sekme görünürken dakikada bir yenilenir; sol menüdeki sayı aynı sonucu okur.
const V_DURUM = { iyi: ["Yolunda", "iyi"], dikkat: ["Dikkat", "dikkat"], kotu: ["Sorun", "kotu"], bilgi: ["Bilgi", ""], bilinmiyor: ["Bilinmiyor", ""] };
const V_ALAN = { performans: "Performans", kapasite: "Kapasite", bakim: "Bakım", yedek: "Yedek ve geri yükleme", butunluk: "Veri bütünlüğü", guvenlik: "Güvenlik", yapi: "Yapı değişiklikleri" };
const V_SIRA = ["kotu", "dikkat", "bilinmiyor"], V_OKUNAMADI = "Okunamadı; birazdan yenileyin.";
const vMs = (ms) => (ms >= 1000 ? `${sSayi(ms / 1000, 1)} sn` : `${sSayi(ms)} ms`);
let vZamanlayici = null, vIstekNo = 0;

function vRozet(sorun, kotu, okunamayan) {
  const r = $("v-rozet"); r.hidden = !sorun && !okunamayan; r.textContent = sorun ? String(sorun) : "?"; r.dataset.durum = kotu ? "kotu" : "dikkat";
  r.setAttribute("aria-label", sorun ? `${sorun} konu dikkat istiyor` : `${okunamayan} denetim okunamadı`);
}
async function veritabaniRozeti() {
  if (!ben || !ben.izinler.includes("kullanici.yonet")) return;
  try { const o = await api("GET", "/api/veritabani/ozet"); vRozet(o.sorun, o.kotu, o.okunamayan); } catch { const r = $("v-rozet"); r.hidden = false; r.textContent = "?"; r.dataset.durum = "dikkat"; r.setAttribute("aria-label", "Veritabanı durumu okunamadı"); }
}

function vGoster(d) {
  vRozet(d.sorun, d.kotu, d.okunamayan);
  $("v-ozet").dataset.durum = d.kotu ? "kotu" : d.sorun || d.okunamayan ? "dikkat" : "iyi";
  $("v-ozet-b").textContent = d.sorun ? `Dikkat edilmesi gereken ${d.sorun} konu var` : d.okunamayan ? `Sorun görünmüyor, ama ${d.okunamayan} denetim okunamadı` : "Veritabanı sağlıklı";
  const sorunlar = d.denetimler.filter((x) => V_SIRA.includes(x.durum)).sort((a, b) => V_SIRA.indexOf(a.durum) - V_SIRA.indexOf(b.durum));
  $("v-uyarilar").replaceChildren(...sorunlar.map((x) => oge("li", `${V_ALAN[x.alan]} · ${x.ad}: ${x.deger}.${x.not ? ` ${x.not}` : ""}`)));

  const kutu = $("v-alanlar"); bos(kutu);
  for (const [alan, ad] of Object.entries(V_ALAN)) {
    const kart = oge("div", undefined, "kart"), tablo = oge("table", undefined, "k-tablo v-denetim"), govde = oge("tbody");
    kart.append(oge("h3", ad));
    for (const x of d.denetimler.filter((y) => y.alan === alan)) gSatir(govde, iHucre(x.ad, x.not), oge("td", x.deger), etiket(...V_DURUM[x.durum]));
    tablo.append(govde); kart.append(tablo); kutu.append(kart);
  }

  gDoldur("v-yavas", (d.yavas || []).map((y) => [oge("code", y.sorgu, "v-sorgu"), sSayi(y.adet), vMs(y.ortMs), vMs(y.enUzunMs), y.sonGun.split("-").reverse().join(".")]), d.yavas ? "Son 7 günde yarım saniyeyi aşan sorgu yok." : V_OKUNAMADI, 5);

  const suruyor = d.bakim && !d.bakim.bitis;
  const odak = document.activeElement?.dataset?.tablo; // yenileme klavyedeki yeri kaybettirmesin
  gDoldur("v-tablolar", (d.tablolar || []).map((t) => {
    const b = oge("button", suruyor && d.bakim.tablo === t.tablo ? "Sürüyor…" : "Bakım yap", "ikincil"); b.type = "button"; b.disabled = Boolean(suruyor); b.dataset.tablo = t.tablo;
    b.setAttribute("aria-label", `${t.tablo} tablosuna bakım yap`);
    return [t.tablo, sSayi(t.satir), sBoyut(t.boyut), t.buyume === null ? "—" : `${t.buyume < 0 ? "-" : "+"}${sBoyut(Math.abs(t.buyume))} (${t.buyumeGun} gün)`, t.bakimGerek ? etiket("Bakım gerek", "dikkat") : sZaman(t.sonBakim), d.bakimYapabilir ? b : "—"];
  }), d.tablolar ? "Tablo yok." : V_OKUNAMADI, 6);
  if (odak) [...$("v-tablolar").querySelectorAll("button")].find((b) => b.dataset.tablo === odak)?.focus();
  $("v-bakim").textContent = !d.bakim ? "" : suruyor ? `${d.bakim.tablo} tablosuna bakım yapılıyor. Program bu sırada kullanılabilir.` : d.bakim.tamam ? `${d.bakim.tablo} tablosunun bakımı bitti (${sZaman(d.bakim.bitis)}).` : `${d.bakim.tablo} tablosunun bakımı yapılamadı. Biraz sonra yeniden deneyin; yine olmazsa Kayıtlar bölümüne bakın.`;

  $("v-denetle").hidden = !d.denetleyebilir; $("v-denetle").disabled = d.denetimSuruyor;
  $("v-butunluk-kart").hidden = !d.denetleyebilir;
  gDoldur("v-butunluk", (d.butunluk ? d.butunluk.sonuc : []).map((x) => [iHucre(x.baslik, x.ornekler.join(", ")), sSayi(x.adet), etiket(x.seviye === "HATA" ? "Hata" : "Uyarı", x.seviye === "HATA" ? "kotu" : "dikkat")]), d.butunluk ? "Sorun bulunmadı." : d.denetimler.some((x) => x.alan === "butunluk" && x.durum === "bilinmiyor") ? V_OKUNAMADI : "Henüz denetlenmedi.", 3);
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
    $("v-hata").textContent = `${hataMetni(e)} Aşağıdaki bilgiler son ölçümden kalmadır.`;
  }
}
$("v-yenile").addEventListener("click", () => veritabaniYukle(true));
$("v-denetle").addEventListener("click", async () => {
  $("v-denetle").disabled = true; $("v-hata").textContent = ""; $("v-denetim-durum").textContent = "Denetleniyor…"; let hata = "";
  try { const r = await api("POST", "/api/veritabani/denetim", {}); $("v-denetim-durum").textContent = r.hatali ? `${r.kural} kuraldan ${r.hatali} tanesinde sorun var.` : `${r.kural} kuralın hepsi temiz.`; }
  catch (e) { $("v-denetim-durum").textContent = "Denetim yapılamadı."; hata = hataMetni(e); }
  await veritabaniYukle();
  if (hata) $("v-hata").textContent = hata;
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

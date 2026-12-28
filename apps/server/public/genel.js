"use strict";
// Yönetici "Genel durum" (yalnız kullanici.yonet): sunucu, bağlı kullanıcılar, yedek, ay kilitleri, onay bekleyenler, son işlemler.
// Değerler textContent ile yazılır. Görünürken 30 sn'de bir kendiliğinden yenilenir.
let genelZamanlayici = null;

function gSatir(govde, ...hucreler) {
  const tr = document.createElement("tr");
  for (const h of hucreler) {
    if (h instanceof HTMLTableCellElement) { tr.append(h); continue; }
    const td = oge("td", h instanceof Node ? undefined : h == null ? "—" : String(h)); if (h instanceof Node) td.append(h); tr.append(td);
  }
  govde.append(tr);
}
function gDoldur(id, satirlar, bosMetni, kolonlar) {
  const govde = $(id); bos(govde);
  if (!satirlar.length) { const tr = document.createElement("tr"); const td = oge("td", bosMetni); td.colSpan = kolonlar; tr.append(td); govde.append(tr); return; }
  for (const s of satirlar) gSatir(govde, ...s);
}
function sureMetni(sn) {
  if (sn < 90) return `${sn} sn`;
  if (sn < 5400) return `${Math.round(sn / 60)} dk`;
  if (sn < 172800) return `${Math.round(sn / 3600)} sa`;
  return `${Math.round(sn / 86400)} gün`;
}

const trZaman = (z) => String(z).replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}).*$/, "$3.$2.$1 $4");

async function genelYukle() {
  $("g-hata").textContent = "";
  try {
    const d = await api("GET", "/api/genel-durum");
    $("g-sunucu-b").textContent = "Çalışıyor"; $("g-k-sunucu").dataset.durum = "iyi";
    $("g-sunucu").textContent = `${sureMetni(d.sunucu.calismaSuresiSn)} önce başladı · sürüm ${d.sunucu.surum || "?"} · veritabanı ${d.sunucu.sema}`;
    const son = d.yedek.zaman ? new Date(d.yedek.zaman) : null;
    $("g-yedek-b").textContent = son ? son.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "Yok";
    $("g-yedek").textContent = d.yedek.uyari || (d.yedek.kopyaVar === false ? "Yedek düzgün, ikinci kopya yok" : "Yedek düzgün");
    $("g-k-yedek").dataset.durum = d.yedek.tamam ? "iyi" : son ? "dikkat" : "kotu";
    $("g-bagli-b").textContent = String(d.aktifKullanicilar.length);
    $("g-onay-b").textContent = String(d.bekleyenTalepler.length);
    $("g-k-onay").dataset.durum = d.bekleyenTalepler.length ? "dikkat" : "";
    $("g-talep-kart").hidden = !d.bekleyenTalepler.length;
    const rolAd = (kod) => (typeof yRoller !== "undefined" && yRoller.find((r) => r.kod === kod)?.ad) || (kod === ben.rol && ben.rolAd) || kod;
    gDoldur("g-aktif", d.aktifKullanicilar.map((k) => [k.ad_soyad, rolAd(k.rol_kod), new Date(k.son_etkinlik).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }), k.oturum]), "Şu an bağlı kullanıcı yok.", 4);
    gDoldur("g-aylar", d.aylar.map((a) => [a.firma_kod, `${AYLAR[a.ay - 1]} ${a.yil}`, a.kilitli === a.sube ? etiket("Kilitli", "iyi") : a.kilitli === 0 ? etiket("Taslak") : etiket(`Kısmen kilitli (${a.kilitli}/${a.sube})`, "dikkat")]), "Henüz bordro dönemi yok.", 3);
    gDoldur("g-talepler", d.bekleyenTalepler.map((t) => [`#${t.id}`, t.baslangic, t.aciklama, t.talep_eden, t.zaman]), "Onay bekleyen parametre talebi yok.", 5);
    gDoldur("g-islemler", d.sonIslemler.map((i) => [trZaman(i.zaman), i.kullanici, olayHucre(i.olay, i.islem), oge("td", i.tablo, "soluk")]), "Kayıt yok.", 4);
    $("g-guncel").textContent = `Son yenileme: ${new Date().toLocaleTimeString("tr-TR")}`;
  } catch (e) { $("g-k-sunucu").dataset.durum = "kotu"; $("g-sunucu-b").textContent = "Yanıt yok"; $("g-hata").textContent = hataMetni(e); }
}
function genelBaslat() {
  genelYukle();
  clearInterval(genelZamanlayici);
  genelZamanlayici = setInterval(() => { if (!$("panel").hidden && !$("genel").hidden && !document.hidden) genelYukle(); }, 30000);
}
$("g-yenile").addEventListener("click", genelYukle);

"use strict";
// Yönetim sayfası düzeni (yalnız arayüz): sol menü sekmeleri, kullanıcı kartı ("Bu kişi ne görüyor?", kişiye özel yetki), roller (rol seç → modül × işlem tablosu, kopyala).
// Yetki kuralları sunucuda uygulanır; bu dosya yalnız gösterir ve mevcut API'leri çağırır. Değerler textContent ile yazılır.
let sekmeAktif = null;

function sekmeGoster(ad) {
  if (ad !== sekmeAktif && !yDegisiklikSor()) return;
  sekmeAktif = ad;
  for (const d of document.querySelectorAll(".sekme")) d.hidden = d.dataset.sekme !== ad;
  for (const b of document.querySelectorAll("#y-nav button")) b.setAttribute("aria-current", b.dataset.sekme === ad ? "page" : "false");
  if (ad === "sunucu") sunucuYukle();
  if (ad === "veritabani") veritabaniYukle();
  if (ad === "kayitlar") kayitlarYukle();
  if (ad === "isler") islerYukle();
  if (ad === "ayarlar") ayarlarYukle();
  if (ad === "moduller") modullerYukle();
  if (ad === "baglantilar") baglantilarYukle();
  if (ad === "cihazlar") cihazlarYukle();
  if (location.hash !== `#${ad}`) history.replaceState(null, "", `#${ad}`);
}

// Panel açılırken (yetkiler belli olunca): izni olmayan sekme düğmesi gizlenir; ilk görünen sekme açılır.
function duzenGuncelle() {
  const yonetici = ben.izinler.includes("kullanici.yonet");
  const gorunur = {};
  for (const d of document.querySelectorAll(".sekme")) {
    const ad = d.dataset.sekme;
    gorunur[ad] = ad === "sistem" ? yonetici : [...d.children].some((c) => !c.hidden);
  }
  for (const b of document.querySelectorAll("#y-nav button")) b.hidden = !gorunur[b.dataset.sekme];
  const istenen = location.hash.slice(1);
  sekmeGoster(gorunur[istenen] ? istenen : (yonetici ? "genel" : Object.keys(gorunur).find((a) => gorunur[a]) || "firmalar"));
}
$("y-nav").addEventListener("click", (e) => { const b = e.target.closest("button[data-sekme]"); if (b) sekmeGoster(b.dataset.sekme); });

// ── Kullanıcılar: liste ↔ kart ──
function kullaniciListeGoster() { $("k-liste").hidden = false; $("k-kart").hidden = true; }
function kullaniciKartiGoster(u) {
  $("k-liste").hidden = true; $("k-kart").hidden = false;
  $("k-ek").hidden = !u;
  if (u && typeof yKisiSecimi === "function") {
    yKisiSecimi(); $("y-kisi").value = String(u.id);
    $("k-ozel-host").replaceChildren(); $("y-duzenleyici").hidden = true;
    yKisiGoster(); setTimeout(yOnizle, 300);
  }
  $("k-kart").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
$("k-yeni").addEventListener("click", () => { formuSifirla(); kullaniciKartiGoster(null); });
$("k-geri").addEventListener("click", () => { if (yDegisiklikSor()) formuSifirla(); });
$("k-parola").addEventListener("click", () => { if (duzenlenen) kullaniciParolaSifirla(duzenlenen); });
$("k-oturum").addEventListener("click", () => { if (duzenlenen) kullaniciOturumKapat(duzenlenen); });
$("k-ozel").addEventListener("click", async () => {
  const u = duzenlenen; if (!u) return;
  const ad = `Kişiye özel: ${u.kullanici_adi}`;
  try {
    let g = yGruplar.find((x) => x.ad === ad);
    if (!g) {
      const r = await api("POST", "/api/izin-gruplari", { ad, aciklama: "Yalnız bu kişiye özel yetkiler", izinler: {} });
      const mevcut = (await api("GET", `/api/kullanicilar/${u.id}/gruplar`)).gruplar;
      await api("PUT", `/api/kullanicilar/${u.id}/gruplar`, { gruplar: [...mevcut, r.id] });
      await yetkiYukle(); g = yGruplar.find((x) => x.id === r.id);
      await yKisiGoster();
    }
    yGrupAc(g, $("k-ozel-host"), "kisi");
  } catch (e) { alert(hataMetni(e)); }
});

// ── Roller ──
let rSecili = null;
function rolKoduUret(ad) {
  const harita = { Ç: "C", Ğ: "G", İ: "I", I: "I", Ö: "O", Ş: "S", Ü: "U" };
  let k = ad.toLocaleUpperCase("tr").replace(/[ÇĞİIÖŞÜ]/g, (c) => harita[c]).replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  if (k.length < 2) k = `ROL_${Date.now() % 100000}`;
  const var_ = new Set(yRoller.map((r) => r.kod));
  for (let i = 2, taban = k; var_.has(k); i++) k = `${taban.slice(0, 36)}_${i}`;
  return k;
}
function rolListeCiz() {
  const kutu = $("r-liste"); bos(kutu);
  const hazirAd = new Set(yRoller.filter((r) => r.hazir).map((r) => r.ad));
  const eskiKutu = document.createElement("details"); eskiKutu.append(oge("summary", "Eski roller (kullanılmayan)"));
  for (const r of yRoller) {
    const b = oge("button", undefined, "rol-dugme"); b.type = "button"; b.setAttribute("role", "listitem");
    b.append(oge("span", r.eski && hazirAd.has(r.ad) ? `${r.ad} (eski)` : r.ad));
    b.append(oge("small", r.kod === "YONETICI" ? "Tüm yetkiler" : `${r.kullanici_sayisi} kullanıcı`));
    if (r.kod === rSecili) b.setAttribute("aria-current", "true");
    b.addEventListener("click", () => rolAc(r.kod));
    if (r.eski && !r.kullanici_sayisi && r.kod !== rSecili) eskiKutu.append(b); else kutu.append(b);
  }
  if (eskiKutu.children.length > 1) kutu.append(eskiKutu);
}
function rolAc(kod) {
  if (kod !== rSecili && !yDegisiklikSor()) return;
  rSecili = kod; rolListeCiz();
  const r = yRoller.find((x) => x.kod === kod); if (!r) { $("r-detay").hidden = true; return; }
  $("r-detay").hidden = false;
  $("r-baslik").textContent = r.ad;
  $("r-aciklama").textContent = r.aciklama || "";
  $("r-kullanan").textContent = r.kod === "YONETICI" ? "" : `Bu rolü ${r.kullanici_sayisi} kullanıcı kullanıyor; değişiklik hepsine hemen yansır.`;
  $("r-kopyala").hidden = r.kod === "YONETICI";
  const not = $("r-not"); bos(not);
  $("y-duzenleyici").hidden = true; $("r-editor-host").append($("y-duzenleyici"));
  if (r.kod === "YONETICI") { not.append(oge("p", "Yönetici her şeyi görür ve değiştirir; bu rol değiştirilemez.", "ipucu")); return; }
  const gr = r.gruplar.map((id) => yGruplar.find((g) => g.id === id)).filter(Boolean);
  if (!gr.length) {
    not.append(oge("p", "Bu rolün henüz yetkisi yok.", "ipucu"));
    const b = oge("button", "Yetkileri tanımlamaya başla"); b.type = "button";
    b.addEventListener("click", async () => {
      try { const g = await api("POST", "/api/izin-gruplari", { ad: r.ad, aciklama: `${r.ad} rolü`, izinler: {} }); await api("PUT", `/api/roller/${encodeURIComponent(r.kod)}`, { gruplar: [g.id] }); await yetkiYukle(); rolAc(r.kod); }
      catch (e) { alert(hataMetni(e)); }
    });
    not.append(b); return;
  }
  const ac = (g) => {
    const baskasi = g.roller.filter((k) => k !== r.kod);
    bos(not);
    if (gr.length > 1) not.append(oge("p", `Bu rol ${gr.length} yetki paketinden oluşuyor. Şu an düzenlenen: “${g.ad}”.`, "ipucu"));
    if (baskasi.length) not.append(oge("p", `Dikkat: bu yetki paketi başka rollerde de kullanılıyor (${baskasi.join(", ")}); değişiklik onları da etkiler.`, "hata"));
    yGrupAc(g, $("r-editor-host"), "rol");
  };
  if (gr.length > 1) {
    const sat = oge("div", undefined, "satir-grup");
    for (const g of gr) { const b = oge("button", g.ad, "ikincil"); b.type = "button"; b.addEventListener("click", () => ac(g)); sat.append(b); }
    not.append(sat);
  }
  ac(gr[0]);
}
function duzenYenile() {
  if (!$("roller")) return;
  if (!yRoller.length) return;
  rolListeCiz();
  if (rSecili && yRoller.some((r) => r.kod === rSecili) && $("y-duzenleyici").hidden && $("r-detay").contains($("y-duzenleyici"))) rolAc(rSecili);
  if (duzenlenen && typeof yOnizle === "function") yOnizle();
}
$("r-yeni").addEventListener("click", async () => {
  const ad = (prompt("Yeni rolün adı (ör. İşe alım uzmanı):") || "").trim(); if (!ad) return;
  try {
    const g = await api("POST", "/api/izin-gruplari", { ad, aciklama: `${ad} rolü`, izinler: {} });
    const kod = rolKoduUret(ad);
    await api("POST", "/api/roller", { kod, ad, gruplar: [g.id] });
    await yetkiYukle(); rolAc(kod);
  } catch (e) { alert(hataMetni(e)); }
});
$("r-kopyala").addEventListener("click", async () => {
  const r = yRoller.find((x) => x.kod === rSecili); if (!r) return;
  const ad = (prompt(`“${r.ad}” rolünün kopyası için yeni ad:`, `${r.ad} (kopya)`) || "").trim(); if (!ad) return;
  try {
    const birlesik = {};
    for (const id of r.gruplar) { const g = yGruplar.find((x) => x.id === id); if (!g) continue; for (const [k, d] of Object.entries(g.izinler)) if (d === "yasakla" || !birlesik[k]) birlesik[k] = d; }
    const g = await api("POST", "/api/izin-gruplari", { ad, aciklama: `${r.ad} rolünden kopyalandı`, izinler: birlesik });
    const kod = rolKoduUret(ad);
    await api("POST", "/api/roller", { kod, ad, gruplar: [g.id] });
    await yetkiYukle(); rolAc(kod);
  } catch (e) { alert(hataMetni(e)); }
});
// Eski ekrandaki "Şube ekleyin" bağlantısı kapalı kutudaki forma gider: önce kutuyu aç.
$("b-sube-link").addEventListener("click", () => { sekmeGoster("firmalar"); $("sube-ekle").closest("details").open = true; });

"use strict";
// Çerez tabanlı oturum (HttpOnly): belirteç sayfaya hiç verilmez. Yazma isteklerinde CSRF başlığı kendiliğinden eklenir.
// Değerler her yerde textContent ile yazılır (XSS yok).
const $ = (id) => document.getElementById(id);
let csrf = "";
let ben = null;
let kullanicilar = [];
let firmaListesi = [];
let duzenlenen = null;

async function api(yontem, yol, govde, yinelendi) {
  const baslik = {};
  if (govde !== undefined) baslik["content-type"] = "application/json";
  if (csrf && yontem !== "GET") baslik["x-csrf-token"] = csrf;
  const r = await fetch(yol, { method: yontem, headers: baslik, body: govde === undefined ? undefined : JSON.stringify(govde), credentials: "same-origin" });
  const t = await r.text();
  const json = t ? JSON.parse(t) : null;
  if (r.status === 403 && json && json.hata === "csrf-hatali" && !yinelendi && yontem !== "GET" && yol !== "/api/oturum") {
    // Başka sekmede yeniden giriş yapılmış olabilir: sunucu işi yapmadan reddetti. Aynı kullanıcıysa yeni belirteçle bir kez yinele; farklıysa sayfayı yenile.
    const b = await fetch("/api/ben", { credentials: "same-origin" });
    if (b.ok) {
      const yeni = await b.json();
      if (ben && yeni.kullaniciId !== ben.kullaniciId) { alert("Bu tarayıcıda başka bir kullanıcıyla giriş yapıldı; sayfa yenileniyor."); location.reload(); throw Object.assign(new Error("Sayfa yenileniyor."), { durum: 403 }); }
      csrf = yeni.csrf; return api(yontem, yol, govde, true);
    }
  }
  if (r.status === 403 && json && json.hata === "cihaz-onaysiz") location.reload(); // bu bilgisayarın onayı kaldırıldı: onay sayfası açılır
  if (!r.ok) throw Object.assign(new Error((json && json.mesaj) || "İşlem başarısız"), { durum: r.status, kod: json && json.hata });
  if (yazmaMi(yontem, yol)) veriDegisti();
  return json;
}

// ---- Kaydettikten sonra kendiliğinden yenileme (ortak yol) ----
// Başarılı her yazma yukarıda tek yerden duyurulur; yetkili olunan bütün listeler sayfa yenilenmeden tazelenir. Aynı tarayıcıdaki öteki sekmeler
// (program dahil) BroadcastChannel ile haber alır; pencereye 1 dakikadan uzun aradan sonra dönülünce de tazelenir.
// Doldurulmakta olan form, kaydedilmemiş yetki seçimi ve açık bordro satırları korunur.
const YAZAN_RPC = /^\/api\/rpc\/(kayit:(ekle|guncelle|sil)|bordro:(puantajKaydet|kilitle|kilidiAc|donemAc))$/;
const yazmaMi = (yontem, yol) => yontem !== "GET" && !/^\/api\/(oturum|kilit)\b/.test(yol) && (!yol.startsWith("/api/rpc/") || YAZAN_RPC.test(yol));
let tazeleZamani = null, veriYayini = null;
try { veriYayini = new BroadcastChannel("hrstudio-veri"); veriYayini.addEventListener("message", () => tazelePlanla()); } catch { /* sekmeler arası haber yok */ }
function tazelePlanla() { clearTimeout(tazeleZamani); tazeleZamani = setTimeout(() => { ekranlariTazele().catch(() => {}); }, 300); }
function veriDegisti() { try { if (veriYayini) veriYayini.postMessage("degisti"); } catch { /* yok */ } tazelePlanla(); }
async function ekranlariTazele() {
  if (!ben || $("panel").hidden) return;
  const izin = (k) => ben.izinler.includes(k);
  await firmalariYukle();
  if (izin("kullanici.yonet")) { await kullaniciListesiniTazele(); await yetkiYukle(); await genelYukle(); }
  if (izin("denetim.oku") && $("denetim-listesi").rows.length <= 50) await denetimYukle(true);   // "daha fazla" açılmışsa liste başa sarılmaz
  if (izin("parametre.yaz")) await parametreYukle();
}
let ayrilmaZamani = null;
const pencereAyrildi = () => { ayrilmaZamani ??= Date.now(); };
const pencereDondu = () => { if (ayrilmaZamani !== null && Date.now() - ayrilmaZamani > 60000) tazelePlanla(); ayrilmaZamani = null; };
window.addEventListener("blur", pencereAyrildi);
window.addEventListener("focus", pencereDondu);
document.addEventListener("visibilitychange", () => { if (document.hidden) pencereAyrildi(); else pencereDondu(); });
const rpc = async (kanal, ...a) => (await api("POST", `/api/rpc/${kanal}`, { a })).sonuc;

function hataMetni(e) {
  if (e.durum === 429) return "Çok fazla hatalı deneme yapıldı. Birkaç dakika sonra tekrar deneyin.";
  if (e.durum === 401 && e.kod === "kimlik-hatali") return "Kullanıcı adı veya parola hatalı. (Hesap, art arda 5 hatalı denemede 15 dakika kilitlenir.)";
  if (e.durum === 409 && e.kod === "surum-cakismasi") return "Kayıt başka biri tarafından değiştirilmiş. Listeyi yenileyip tekrar deneyin.";
  if (e.durum === 403) return "Bu işlem için izniniz yok.";
  if (e.durum === 0 || e instanceof TypeError) return "Sunucuya ulaşılamadı.";
  return e.message;
}

function goster(hangisi) {
  for (const id of ["giris", "parola", "panel"]) $(id).hidden = id !== hangisi;
  if (hangisi === "panel") return;
  $(hangisi).querySelector("input").focus();
  kapiDurumu();
}
// Giriş ekranındaki göstergeler: oturum istemeyen sağlık ucundan okunur.
async function kapiDurumu() {
  let durum = null;
  try { durum = (await (await fetch("/api/saglik")).json()).durum; } catch { /* sunucuya ulaşılamıyor */ }
  const yaz = (ad, iyi, metin) => { $(`kapi-${ad}`).dataset.durum = iyi; $(`kapi-${ad}-b`).textContent = metin; };
  yaz("sunucu", durum ? "iyi" : "kotu", durum ? "Çalışıyor" : "Ulaşılamıyor");
  if (durum === "ok") yaz("vt", "iyi", "Bağlı");
  else if (durum === "sema-geride") yaz("vt", "dikkat", "Güncelleme bekliyor");
  else yaz("vt", durum ? "kotu" : "", durum ? "Bağlantı yok" : "Bilinmiyor");
}
function bos(el) { el.replaceChildren(); }
function oge(etiket, metin, sinif) {
  const e = document.createElement(etiket);
  if (metin !== undefined) e.textContent = metin;
  if (sinif) e.className = sinif;
  return e;
}

const IZIN_ADLARI = {
  "firma.oku": "Firmaları görme", "personel.oku": "Personeli görme", "personel.yaz": "Personel düzenleme",
  "alan.ucret": "Ücret alanlarını görme", "alan.iban": "IBAN görme", "alan.tc": "TC kimlik no görme",
  "bordro.oku": "Bordroyu görme", "bordro.yaz": "Bordro düzenleme", "bordro.kilitle": "Ay kilitleme",
  "parametre.yaz": "Parametre/tanım değiştirme", "finans.oku": "Finansı görme", "finans.yaz": "Finans düzenleme",
  "muhasebe.oku": "Muhasebeyi görme", "muhasebe.yaz": "Muhasebe düzenleme", "hukuk.oku": "Hukuki takibi görme", "hukuk.yaz": "Hukuki takip düzenleme",
  "rapor.oku": "Rapor görme", "kullanici.yonet": "Kullanıcı yönetimi", "yedek.yonet": "Yedek/geri yükleme", "sql.calistir": "SQL ekranı", "denetim.oku": "Denetim izini görme",
};

// Denetim izi kodlarının okunur karşılığı; listede olmayan kod olduğu gibi yazılır.
const OLAY_ADLARI = {
  GIRIS: "Giriş yaptı", CIKIS: "Çıkış yaptı", GIRIS_BASARISIZ: "Hatalı giriş denemesi", GIRIS_ENGELLENDI: "Giriş engellendi", HESAP_KILITLENDI: "Hesap kilitlendi",
  IZIN_YOK: "Yetkisiz deneme", PAROLA_DEGISTI: "Parola değişti", PAROLA_DEGISTIRME_BASARISIZ: "Parola değiştirilemedi", PAROLA_SIFIRLANDI: "Parola sıfırlandı",
  OTURUM_SONLANDIRILDI: "Oturum kapatıldı", TUM_OTURUMLAR_SONLANDIRILDI: "Bütün oturumlar kapatıldı", KULLANICI_OLUSTURULDU: "Kullanıcı oluşturuldu", ILK_YONETICI: "İlk yönetici oluşturuldu", KULLANICI_ADI_DEGISTI: "Kullanıcı adı değişti",
  YETKI_DEGISTI: "Yetki değişti", YETKI_GRUBU_DEGISTI: "Yetki grubu değişti", YETKI_ROLU_DEGISTI: "Rol değişti", YETKI_KISIYE_OZEL_DEGISTI: "Kişiye özel yetki değişti",
  AY_KILITLENDI: "Ay kilitlendi", AY_KILIDI_ACILDI: "Ay kilidi açıldı", DONEM_ACILDI: "Dönem açıldı", DONEM_KILIDI_ALINDI: "Düzenlemeye başladı", DONEM_KILIDI_BIRAKILDI: "Düzenlemeyi bıraktı",
  PARAMETRE_TALEBI: "Parametre talebi açıldı", PARAMETRE_ONAYLANDI: "Parametre onaylandı", DOSYA_YUKLENDI: "Dosya yüklendi", DOSYA_SILINDI: "Dosya silindi",
  CIKTI_ISTENDI: "Çıktı istendi", CIKTI_INDIRILDI: "Çıktı indirildi", BELGE_URETILDI: "Belge üretildi", OZLUK_INDIRILDI: "Özlük belgesi indirildi", SABLON_INDIRILDI: "Şablon indirildi",
  PDF_BIRLESTIRILDI: "PDF birleştirildi", PDF_BOLUNDU: "PDF bölündü", EXCEL_AKTARIMI: "Excel aktarımı", ZIRVE_AKTARIMI: "Zirve aktarımı", ZIRVE_PUANTAJ_AKTARIMI: "Zirve puantaj aktarımı",
  PRIM_PARAMETRE: "Prim parametreleri değişti", PRIM_KADRO: "Prim kadrosu bordrodan alındı", PRIM_DEGISIKLIK: "Prim elle değişti", PRIM_SEBEP: "Prim değişikliğinin sebebi yazıldı", PRIM_GOREV: "Prim görevi değişti",
  PRIM_ESLESTIRME: "Prim satırı eşleştirildi", PRIM_AKTARIM: "Prim dosyası alındı", PRIM_GONDERILDI: "Prim bordroya önerildi", PRIM_GERI_CEKILDI: "Prim önerisi geri çekildi",
  ONERI_ONAYLANDI: "Modül önerisi bordroya işlendi", ONERI_REDDEDILDI: "Modül önerisi reddedildi", ONERI_GERI_ALINDI: "Modül önerisi geri alındı",
  MULTINET_KART: "Multinet kartı işlemi", MULTINET_EXCEL_INDIR: "Multinet Excel'i indirildi", LOKASYON_EXCEL_ONIZLEME: "Lokasyon Excel'i önizlendi", VERI_KONTROLU: "Veri kontrolü", VERITABANI_BAKIMI: "Veritabanı bakımı", SUNUCU_GUNLUGU_GORULDU: "Sunucu günlüğüne bakıldı", SUNUCU_AYARI_DEGISTI: "Sunucu ayarı değişti", YEDEK_ALINDI: "Yedek alındı", YEDEK_BASARISIZ: "Yedek alınamadı", API_ACILDI: "Dış API açıldı", API_KAPATILDI: "Dış API kapatıldı",
  CIHAZ_ONAYLANDI: "Bilgisayar onaylandı", CIHAZ_KALDIRILDI: "Bilgisayar kaldırıldı", CIHAZ_REDDEDILDI: "Bilgisayar isteği reddedildi", CIHAZ_ONAYI_DEGISTI: "Cihaz onayı açıldı/kapatıldı",
};
const ISLEM_ADLARI = { EKLE: "Eklendi", GUNCELLE: "Değiştirildi", "GÜNCELLE": "Değiştirildi", SIL: "Silindi", "SİL": "Silindi" };
const TEHLIKE_OLAY = new Set(["GIRIS_BASARISIZ", "GIRIS_ENGELLENDI", "HESAP_KILITLENDI", "IZIN_YOK", "PAROLA_DEGISTIRME_BASARISIZ"]);
function olayHucre(olay, islem) {
  const td = oge("td"), kod = olay || islem || "";
  const ad = OLAY_ADLARI[olay] || ISLEM_ADLARI[kod] || kod;
  td.append(TEHLIKE_OLAY.has(olay) ? etiket(ad, "kotu") : document.createTextNode(ad)); td.title = kod;
  return td;
}
const etiket = (metin, tur) => oge("span", metin, `etiket ${tur || ""}`.trim());
const basHarf = (ad) => String(ad || "?").trim().split(/\s+/).map((p) => p[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join("").toLocaleUpperCase("tr");

async function panelYukle() {
  $("ad").textContent = ben.adSoyad || ben.kullaniciAdi;
  $("rol").textContent = ben.rolAd || ben.rol;
  $("avatar").textContent = basHarf(ben.adSoyad || ben.kullaniciAdi);
  const iz = $("izinler");
  bos(iz);
  // yalnız görünüm: yetki etiketi grup adını (data-grup) alır, CSS gruplayıp renklendirir
  $("izin-ozet").textContent = `Yetkileriniz (${ben.izinler.length})`;
  for (const k of ben.izinler) { const li = oge("li", IZIN_ADLARI[k] || k); li.dataset.grup = k.split(".")[0]; iz.append(li); }
  try {
    const s = await (await fetch("/api/saglik")).json();
    $("durum").textContent = `Sunucu ${s.durum === "ok" ? "çalışıyor" : s.durum} · sürüm ${s.surum || "?"}`;
  } catch { $("durum").textContent = "Sunucu durumu okunamadı."; }
  if (ben.izinler.includes("yedek.yonet")) {
    // yedek uyarısı yalnız yetkili kişiye gösterilir
    try { const y = await api("GET", "/api/yedek-durum"); if (y.uyari) $("durum").textContent += ` · YEDEK UYARISI: ${y.uyari}`; } catch { /* uyarı alınamadıysa sessiz */ }
  }
  await firmalariYukle();
  const yonetici = ben.izinler.includes("kullanici.yonet");
  $("kullanicilar").hidden = !yonetici;
  if (yonetici) await kullanicilariYukle();
  $("yetki").hidden = !yonetici;
  $("genel").hidden = !yonetici;
  for (const id of ["sunucu", "veritabani", "isler", "ayarlar", "moduller", "baglantilar", "cihazlar"]) $(id).hidden = !yonetici;
  $("kayitlar").hidden = !yonetici || !ben.izinler.includes("sistem.gunluk");
  $("roller").hidden = !yonetici;
  if (yonetici) genelBaslat();
  if (yonetici) await yetkiYukle();
  $("denetim").hidden = !ben.izinler.includes("denetim.oku");
  if (!$("denetim").hidden) await denetimYukle(true);
  $("parametre").hidden = !ben.izinler.includes("parametre.yaz");
  if (!$("parametre").hidden) await parametreYukle();
  bordroHazirla();
  if (typeof duzenGuncelle === "function") duzenGuncelle();
  if (yonetici && typeof veritabaniRozeti === "function") veritabaniRozeti(); // sayı arkadan gelir, paneli bekletmez
  goster("panel");
}

async function firmalariYukle() {
  firmaListesi = await rpc("kayit:liste", "firma");
  const ul = $("firmalar");
  bos(ul);
  for (const f of firmaListesi) { const li = oge("li"); li.append(etiket(f.kod), oge("span", f.unvan)); ul.append(li); }
  if (!firmaListesi.length) ul.append(oge("li", "Henüz firma yok."));
  $("firma-ekle").hidden = !(ben.izinler.includes("parametre.yaz") && ben.tumFirmalar);
  firmaKutulariniDoldur();
  const sf = $("sube-firma");
  const onceki = sf.value;
  bos(sf);
  for (const f of firmaListesi) { const o = oge("option", `${f.kod} — ${f.unvan}`); o.value = f.id; sf.append(o); }
  if (onceki) sf.value = onceki;
  $("sube-ekle").hidden = !(ben.izinler.includes("parametre.yaz") && firmaListesi.length);
  if (typeof bordroHazirla === "function" && ben.izinler.includes("bordro.oku") && !$("bordro").hidden) bordroHazirla();
}

async function oturumuYukle() {
  try {
    ben = await api("GET", "/api/ben");
    csrf = ben.csrf;
    if (ben.parolaDegistirmeli) { goster("parola"); return; }
    await panelYukle();
  } catch {
    csrf = ""; ben = null;
    goster("giris");
  }
}

function formIsle(id, hataId, islem) {
  $(id).addEventListener("submit", async (e) => {
    e.preventDefault();
    const dugme = e.submitter || e.target.querySelector("button[type=submit]");
    $(hataId).textContent = "";
    dugme.disabled = true;
    try { await islem(Object.fromEntries(new FormData(e.target)), e.target); }
    catch (err) { $(hataId).textContent = hataMetni(err); }
    finally { dugme.disabled = false; }
  });
}

// Parola göster/gizle
for (const d of document.querySelectorAll("button.goster")) {
  d.addEventListener("click", () => {
    const girdi = d.parentElement.querySelector("input");
    const gizli = girdi.type === "password";
    girdi.type = gizli ? "text" : "password";
    d.textContent = gizli ? "Gizle" : "Göster";
  });
}

formIsle("giris", "giris-hata", async (g, form) => {
  await api("POST", "/api/oturum", { kullaniciAdi: g.kullaniciAdi, parola: g.parola });
  form.reset();
  await oturumuYukle();
});

formIsle("parola", "parola-hata", async (g, form) => {
  if (g.yeni !== g.tekrar) throw new Error("Yeni parolalar aynı değil.");
  if (g.yeni.length < 12) throw new Error("Yeni parola en az 12 karakter olmalı.");
  await api("POST", "/api/ben/parola", { eski: g.eski, yeni: g.yeni });
  form.reset();
  await oturumuYukle(); // bu oturum açık kalır; tekrar giriş istenmez
});

$("cikis").addEventListener("click", async () => {
  try { await api("DELETE", "/api/oturum"); } catch { /* oturum zaten kapalı olabilir */ }
  csrf = ""; ben = null;
  goster("giris");
});

formIsle("firma-ekle", "firma-hata", async (g, form) => {
  const id = await rpc("kayit:ekle", "firma", { kod: g.kod.trim(), unvan: g.unvan.trim(), vergi_no: g.vergi_no.trim() || null });
  if (form.merkez.checked) await rpc("kayit:ekle", "sube", { firma_id: id, kod: "01", ad: "Merkez" });
  form.reset();
  await firmalariYukle();
});

// ---- Kullanıcılar (yönetici) ----
function gecici(kim, parola) {
  $("gecici-parola").textContent = parola;
  $("gecici-kim").textContent = `Kullanıcı: ${kim}. İlk girişte parolasını değiştirmesi istenecek.`;
  $("gecici").hidden = false;
}
$("gecici-kapat").addEventListener("click", () => { $("gecici").hidden = true; $("gecici-parola").textContent = ""; });

function firmaKutulariniDoldur() {
  const secili = new Set([...$("firma-kutulari").querySelectorAll("input:checked")].map((c) => c.value));
  const kutu = $("firma-kutulari");
  bos(kutu);
  for (const f of firmaListesi) {
    const l = oge("label", undefined, "satir");
    const c = document.createElement("input"); c.type = "checkbox"; c.value = String(f.id); c.checked = secili.has(c.value);
    l.append(c, document.createTextNode(` ${f.kod} — ${f.unvan}`));
    kutu.append(l);
  }
  if (!firmaListesi.length) kutu.append(oge("p", "Önce firma ekleyin.", "ipucu"));
}

// Rol listesi her yüklemede yeniden kurulur (Roller sekmesinde eklenen/adı değişen rol sayfa yenilenmeden görünsün); seçili rol korunur.
function rolSeciminiDoldur(roller) {
  const sec = $("rol-sec"), onceki = sec.value;
  bos(sec);
  // Varsayılan "Rol seçin" (boş, zorunlu): yanlışlıkla Yönetici verilmesin. Eski roller: kullanan yoksa gizli; aynı adlı hazır rol varsa "(eski)" yazar.
  const bos0 = oge("option", "Rol seçin…"); bos0.value = ""; bos0.setAttribute("selected", ""); bos0.disabled = true; sec.append(bos0);
  const hazirAd = new Set(roller.filter((r) => r.hazir).map((r) => r.ad));
  for (const r of roller) {
    if (r.eski && !r.kullanici_sayisi && r.kod !== onceki) continue;
    const o = oge("option", r.eski && hazirAd.has(r.ad) ? `${r.ad} (eski)` : r.ad);
    o.value = r.kod; o.title = r.aciklama || ""; sec.append(o);
  }
  sec.value = roller.some((r) => r.kod === onceki) ? onceki : "";
}

async function kullanicilariYukle() {
  await kullaniciListesiniTazele();
  formuSifirla();
}
// Yalnız listeyi ve rol seçimini tazeler; açık kullanıcı kartına dokunmaz.
async function kullaniciListesiniTazele() {
  const [k, roller] = await Promise.all([api("GET", "/api/kullanicilar"), api("GET", "/api/roller")]);
  kullanicilar = k.kullanicilar;
  const rolAd = Object.fromEntries(roller.roller.map((r) => [r.kod, r.ad]));
  rolSeciminiDoldur(roller.roller);
  firmaKutulariniDoldur();
  const govde = $("kullanici-listesi");
  bos(govde);
  const firmaAd = Object.fromEntries(firmaListesi.map((f) => [String(f.id), f.kod]));
  for (const u of kullanicilar) {
    const tr = document.createElement("tr");
    const adHucre = oge("td", undefined, "ad"), kisi = oge("div", undefined, "kisi"), adlar = oge("div", u.ad_soyad);
    const resim = oge("span", basHarf(u.ad_soyad), "avatar"); resim.setAttribute("aria-hidden", "true");
    adlar.append(oge("small", u.kullanici_adi)); kisi.append(resim, adlar); adHucre.append(kisi);
    tr.append(adHucre, oge("td", rolAd[u.rol_kod] || u.rol_kod));
    tr.append(oge("td", u.tum_firmalar ? "Tümü" : (u.firmalar.map((id) => firmaAd[String(id)] || id).join(", ") || "—")));
    const kilitli = u.kilit_bitis && new Date(u.kilit_bitis) > new Date();
    const durum = oge("td"); tr.append(durum);
    durum.append(!u.aktif ? etiket("Pasif") : kilitli ? etiket("Kilitli", "kotu") : u.parola_degistirmeli ? etiket("Parola bekliyor", "dikkat") : etiket("Aktif", "iyi"));
    tr.classList.add("tikla"); tr.tabIndex = 0;
    const ac = () => duzenle(u);
    tr.addEventListener("click", ac);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter") ac(); });
    govde.append(tr);
  }
  kullaniciSuz();
}

function kullaniciSuz() {
  const a = $("k-ara").value.trim().toLocaleLowerCase("tr");
  for (const tr of $("kullanici-listesi").rows) tr.hidden = !!a && !tr.textContent.toLocaleLowerCase("tr").includes(a);
}
$("k-ara").addEventListener("input", kullaniciSuz);

async function kullaniciParolaSifirla(u) {
  if (!confirm(`${u.kullanici_adi} için yeni geçici parola üretilsin mi? Mevcut parolası geçersiz olur.`)) return;
  try { const r = await api("POST", `/api/kullanicilar/${u.id}/parola-sifirla`, {}); gecici(u.kullanici_adi, r.geciciParola); await kullanicilariYukle(); }
  catch (e) { alert(hataMetni(e)); }
}
async function kullaniciOturumKapat(u) {
  try { const r = await api("DELETE", `/api/kullanicilar/${u.id}/oturumlar`); alert(`${r.sonlandirilan} oturum kapatıldı.`); }
  catch (e) { alert(hataMetni(e)); }
}

function firmaKutulariniAyarla() {
  const tum = $("kullanici-form").elements.tumFirmalar.checked;
  $("firma-yetki").disabled = tum;
}
$("kullanici-form").elements.tumFirmalar.addEventListener("change", firmaKutulariniAyarla);

function formuSifirla() {
  duzenlenen = null;
  const f = $("kullanici-form");
  f.reset();
  f.elements.kullaniciAdi.disabled = false;
  f.elements.adSoyad.disabled = false;
  $("kullanici-form-baslik").textContent = "Yeni kullanıcı";
  $("kullanici-kaydet").textContent = "Kullanıcıyı oluştur";
  $("kullanici-iptal").hidden = true;
  $("aktif-satir").hidden = true;
  firmaKutulariniAyarla();
  if (typeof kullaniciListeGoster === "function") kullaniciListeGoster();
}
function duzenle(u) {
  duzenlenen = u;
  const f = $("kullanici-form");
  f.elements.kullaniciAdi.value = u.kullanici_adi; f.elements.kullaniciAdi.disabled = true;
  f.elements.adSoyad.value = u.ad_soyad; f.elements.adSoyad.disabled = false;
  f.elements.rol.value = u.rol_kod;
  f.elements.tumFirmalar.checked = u.tum_firmalar;
  f.elements.aktif.checked = u.aktif;
  for (const c of $("firma-kutulari").querySelectorAll("input")) c.checked = u.firmalar.map(String).includes(c.value);
  $("kullanici-form-baslik").textContent = `Düzenle: ${u.kullanici_adi}`;
  $("kullanici-kaydet").textContent = "Değişiklikleri kaydet";
  $("kullanici-iptal").hidden = false;
  $("aktif-satir").hidden = false;
  firmaKutulariniAyarla();
  if (typeof kullaniciKartiGoster === "function") kullaniciKartiGoster(u);
}
$("kullanici-iptal").addEventListener("click", formuSifirla);

formIsle("kullanici-form", "kullanici-hata", async (g, form) => {
  if (!g.rol) throw new Error("Önce bir rol seçin.");
  if (g.rol === "YONETICI" && (!duzenlenen || duzenlenen.rol_kod !== "YONETICI") && !confirm("Yönetici rolü her ekranı görür, her kaydı değiştirir ve kullanıcı yetkilerini yönetir. Bu kişiye Yönetici rolü verilsin mi?")) throw new Error("Vazgeçildi: rol verilmedi.");
  const tum = form.elements.tumFirmalar.checked;
  const firmalar = tum ? [] : [...$("firma-kutulari").querySelectorAll("input:checked")].map((c) => Number(c.value));
  if (duzenlenen) {
    await api("PUT", `/api/kullanicilar/${duzenlenen.id}`, { surum: duzenlenen.surum, adSoyad: g.adSoyad.trim(), rol: g.rol, tumFirmalar: tum, firmalar, aktif: form.elements.aktif.checked });
  } else {
    const r = await api("POST", "/api/kullanicilar", { kullaniciAdi: g.kullaniciAdi.trim().toLowerCase(), adSoyad: g.adSoyad.trim(), rol: g.rol, tumFirmalar: tum, firmalar });
    gecici(g.kullaniciAdi.trim().toLowerCase(), r.geciciParola);
  }
  await kullanicilariYukle();
});


// ---------------- Aylık Bordro ----------------
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
let bDonem = null; // { firmaId, yil, ay }
let bKilitZamanlayici = null;
const tl = (kurus) => (Number(kurus) / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tlMetin = (s) => Number(s).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Girişte "1.234,56" / "1234.56" → kuruş (yalnız metni sayıya çevirir; hesap sunucuda)
function kurusaCevir(metin) {
  const t = String(metin).trim().replace(/\s/g, "");
  if (!t) return 0;
  const binlik = /^\d{1,3}(\.\d{3})+$/.test(t);
  const n = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : binlik ? t.replace(/\./g, "") : t;
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) throw new Error("Geçerli bir tutar yazın");
  return Math.round(v * 100);
}

function bordroHazirla() {
  const goz = ben.izinler.includes("bordro.oku");
  $("bordro").hidden = !goz;
  if (!goz) return;
  const fs = $("b-firma"), onceki = fs.value;
  bos(fs);
  for (const f of firmaListesi) { const o = oge("option", `${f.kod} — ${f.unvan}`); o.value = f.id; fs.append(o); }
  if (onceki) fs.value = onceki;
  const ay = $("b-ay");
  if (!ay.options.length) AYLAR.forEach((a, i) => { const o = oge("option", a); o.value = i + 1; ay.append(o); });
  const yaziyor = ben.izinler.includes("bordro.yaz");
  $("b-ac").hidden = !yaziyor;
  $("b-personel-form").hidden = !(yaziyor && ben.izinler.includes("personel.yaz"));
  if (!yaziyor) { $("b-ac").textContent = "Görüntüle"; }
  $("b-ac").hidden = false;
  if (!yaziyor) $("b-ac").textContent = "Dönemi göster";
  if (typeof ciktiBolumuGoster === "function") { ciktiBolumuGoster(); ciktiSubeleriYukle(); }
}

function bHata(e) { $("b-sube-uyari").hidden = !(e && e.kod === "sube-yok"); $("b-hata").textContent = e && e.kod === "sube-yok" ? "" : e ? (e.durum === 423 ? "Bu dönem için düzenleme kilidiniz yok (başka biri düzenliyor olabilir)." : e.durum === 409 && e.kod === "ay-kilitli" ? "Bu ay kilitli; değiştirmek için önce kilidi açın." : e.durum === 409 && e.kod === "kilit-sirasi" ? e.message : hataMetni(e)) : ""; }

function bSecim() { return { firmaId: Number($("b-firma").value), yil: Number($("b-yil").value), ay: Number($("b-ay").value) }; }

async function bordroAc() {
  bHata(null);
  const d = bSecim();
  if (!d.firmaId) { bHata(new Error("Önce bir firma seçin (firma yoksa yukarıdan ekleyin).")); return; }
  try {
    if (ben.izinler.includes("bordro.yaz")) {
      await api("POST", "/api/kilit", d); // dönem düzenleme kilidi (tek düzenleyici)
      await rpc("bordro:donemAc", d.firmaId, d.yil, d.ay);
      clearInterval(bKilitZamanlayici);
      bKilitZamanlayici = setInterval(() => api("PUT", "/api/kilit", d).catch(() => {}), 4 * 60 * 1000);
    }
    bDonem = d;
    await bordroYukle();
  } catch (e) { bHata(e); }
}

async function bordroBirak() {
  clearInterval(bKilitZamanlayici);
  if (bDonem) { try { await api("DELETE", `/api/kilit?firmaId=${bDonem.firmaId}&yil=${bDonem.yil}&ay=${bDonem.ay}`); } catch { /* süre dolunca düşer */ } }
  bDonem = null;
  $("b-tablo").hidden = true; $("b-birak").hidden = true; $("b-kilitle").hidden = true; $("b-kilit-ac").hidden = true;
  $("b-durum").textContent = "";
}

async function bordroYukle() {
  const { firmaId, yil, ay } = bDonem;
  const g = await rpc("bordro:getir", firmaId, yil, ay);
  const kilitli = g.durum === "KİLİTLİ";
  const yazar = ben.izinler.includes("bordro.yaz");
  $("b-durum").textContent = `${AYLAR[ay - 1]} ${yil} · ${kilitli ? "KİLİTLİ" : "Taslak"} · motor ${g.motorSurumu} · parametre ${g.parametreOzeti}`;
  $("b-birak").hidden = !yazar;
  $("b-kilitle").hidden = !(yazar && ben.izinler.includes("bordro.kilitle") && !kilitli);
  $("b-kilit-ac").hidden = !(yazar && ben.izinler.includes("bordro.kilitle") && kilitli);
  const u = $("b-uyarilar");
  bos(u); u.hidden = !g.uyarilar.length;
  for (const m of g.uyarilar) u.append(oge("div", m));
  const ek = g.odemeTanimlari.includes("EK ÖDEME");
  const govde = $("b-satirlar");
  bos(govde);
  const tutarGor = ben.izinler.includes("alan.ucret");
  for (const s of g.satirlar) {
    const tr = document.createElement("tr");
    tr.append(oge("td", s.ad + " " + s.soyad, "ad"));
    tr.append(oge("td", tutarGor ? tl(s.ucretKurus) : "—", "tutar"));
    const yaz = yazar && tutarGor && !kilitli;
    const hucre = (deger, ad) => {
      const td = document.createElement("td");
      const i = document.createElement("input");
      i.className = "sayi"; i.value = deger; i.setAttribute("aria-label", ad); i.disabled = !yaz; i.inputMode = "decimal";
      td.append(i); tr.append(td); return i;
    };
    const gun = hucre(s.puantaj.primGunu, "Prim günü");
    const fm = hucre(s.puantaj.fm1Saat || "0", "Fazla mesai 1 saat");
    const eo = hucre(ek && s.puantaj.odemeler["EK ÖDEME"] ? tl(s.puantaj.odemeler["EK ÖDEME"]) : "", "Ek ödeme");
    if (!ek) eo.disabled = true;
    const kaydet = async () => {
      bHata(null);
      try {
        const odemeler = { ...s.puantaj.odemeler };
        if (ek) { const k = kurusaCevir(eo.value); if (k) odemeler["EK ÖDEME"] = k; else delete odemeler["EK ÖDEME"]; }
        const pu = { ...s.puantaj, primGunu: Math.round(Number(gun.value)), fm1Saat: String(fm.value || "0").replace(",", "."), odemeler, primGunuElle: true };
        await rpc("bordro:puantajKaydet", firmaId, yil, ay, [{ personelId: s.personelId, surum: s.kayitSurum, puantaj: pu }]);
      } catch (e) { bHata(e); }
      await bordroYukle();
    };
    for (const i of [gun, fm, eo]) i.addEventListener("change", kaydet);
    tr.append(oge("td", tutarGor && s.sonuc ? tlMetin(s.sonuc.brutToplam) : "—", "tutar"));
    tr.append(oge("td", tutarGor && s.sonuc ? tlMetin(s.sonuc.netOdenecek) : (s.hata || "—"), "tutar"));
    govde.append(tr);
  }
  if (!g.satirlar.length) { const tr = document.createElement("tr"); tr.append(oge("td", "Bu ayda personel yok. Aşağıdan deneme personeli ekleyin.")); govde.append(tr); }
  $("b-tablo").hidden = false;
  // satır başına izin/avans/uyarı notu
  [...govde.rows].forEach((tr, i) => {
    const sat = g.satirlar[i];
    if (!sat) return;
    const not = [];
    if (sat.izin) not.push(`izin: ${sat.izin.ozet || ""}${sat.izin.eksikGun ? ` (eksik gün ${sat.izin.eksikGun})` : ""}`);
    if (sat.avansKurus) not.push(`avans ${tl(sat.avansKurus)}`);
    const ic = Object.values(sat.icra || {}).reduce((a, v) => a + v, 0);
    if (ic) not.push(`icra/nafaka ${tl(ic)}`);
    if (sat.puantaj.kesintiler["BES KESİNTİSİ"]) not.push(`BES ${tl(sat.puantaj.kesintiler["BES KESİNTİSİ"])}`);
    if (sat.hata) not.push(`HATA: ${sat.hata}`);
    if (not.length) tr.cells[0].append(oge("small", not.join(" · ")));
  });
  const kisi = $("b-kisi"), once = kisi.value;
  bos(kisi);
  for (const s of g.satirlar) { const o = oge("option", `${s.ad} ${s.soyad}`); o.value = s.personelId; kisi.append(o); }
  if (once) kisi.value = once;
  $("b-deneme").hidden = !ben.izinler.includes("bordro.yaz");
}

async function bordroKilitIslemi(kanal) {
  bHata(null);
  try { await rpc(kanal, bDonem.firmaId, bDonem.yil, bDonem.ay); await bordroYukle(); } catch (e) { bHata(e); }
}

async function denemeGirisi(e, islem) {
  e.preventDefault();
  $("d-hata").textContent = ""; $("d-tamam").textContent = "";
  try {
    const personelId = Number($("b-kisi").value);
    if (!personelId) throw new Error("Önce personel seçin.");
    await islem(e.target, personelId);
    e.target.reset();
    $("d-tamam").textContent = "Kaydedildi.";
    if (bDonem) await bordroYukle();
  } catch (err) { $("d-hata").textContent = err.kod === "ay-kilitli" || err.kod === "izin-cakismasi" ? err.message : bHataMetni(err); }
}
function bHataMetni(e) { return e.durum === 423 ? "Düzenleme kilidiniz yok." : hataMetni(e); }
$("f-izin").addEventListener("submit", (e) => denemeGirisi(e, (f, personel_id) => rpc("kayit:ekle", "personel_izni", { personel_id, tur: f.tur.value, baslangic: f.b.value, bitis: f.s.value })));
$("f-avans").addEventListener("submit", (e) => denemeGirisi(e, (f, personel_id) => rpc("kayit:ekle", "avans", { personel_id, tarih: `${f.donem.value}-01`, tutar_kurus: kurusaCevir(f.tutar.value), kesinti_donemi: f.donem.value.trim() })));
$("f-tekrar").addEventListener("submit", (e) => denemeGirisi(e, (f) => rpc("kayit:ekle", "odeme_tanimi", { firma_id: bDonem ? bDonem.firmaId : Number($("b-firma").value), baslangic: "2026-01", ad: f.ad.value.trim().toLocaleUpperCase("tr"), tekrar: 1 })));
$("f-bes").addEventListener("submit", (e) => denemeGirisi(e, async (f, personelId) => {
  const k = await rpc("kayit:getir", "personel", personelId);
  const oran = f.sekil.value === "ORAN";
  await rpc("kayit:guncelle", "personel", personelId, { surum: k.surum, bes_uygula: 1, bes_sekli: f.sekil.value, bes_orani: oran ? f.deger.value.replace(",", ".") : null, bes_tutar_kurus: oran ? null : kurusaCevir(f.deger.value) });
}));
$("f-icra").addEventListener("submit", (e) => denemeGirisi(e, (f, personel_id) => rpc("kayit:ekle", "icra_dosyasi", {
  personel_id, tur: f.tur.value, baslangic: f.bas.value.trim(), toplam_borc_kurus: f.borc.value.trim() ? kurusaCevir(f.borc.value) : null, aylik_tutar_kurus: f.aylik.value.trim() ? kurusaCevir(f.aylik.value) : null,
})));
$("b-otomatik").addEventListener("change", async (e) => {
  if (!bDonem) return;
  try {
    const personelId = Number($("b-kisi").value);
    const g = await rpc("bordro:getir", bDonem.firmaId, bDonem.yil, bDonem.ay);
    const s = g.satirlar.find((x) => x.personelId === personelId);
    if (!s || !e.target.checked) return;
    await rpc("bordro:puantajKaydet", bDonem.firmaId, bDonem.yil, bDonem.ay, [{ personelId, surum: s.kayitSurum, puantaj: { ...s.puantaj, primGunuElle: false, avansElle: false } }]);
    e.target.checked = false;
    await bordroYukle();
  } catch (err) { bHata(err); }
});

$("b-ac").addEventListener("click", bordroAc);
$("b-sube-link").addEventListener("click", (e) => { e.preventDefault(); $("sube-ekle").scrollIntoView({ behavior: "smooth" }); $("sube-ekle").focus(); });
$("b-birak").addEventListener("click", bordroBirak);
$("b-kilitle").addEventListener("click", () => bordroKilitIslemi("bordro:kilitle"));
$("b-kilit-ac").addEventListener("click", () => bordroKilitIslemi("bordro:kilidiAc"));
$("b-personel-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("b-personel-hata").textContent = "";
  const f = e.target;
  try {
    const firmaId = Number($("b-firma").value);
    const subeler = await rpc("kayit:liste", "sube", { firma_id: firmaId });
    if (!subeler.length) throw new Error("Önce bu firmaya bir şube ekleyin.");
    const parcalar = f.ad.value.trim().split(/\s+/);
    const soyad = parcalar.length > 1 ? parcalar.pop() : "Örnek";
    await rpc("kayit:ekle", "personel", { firma_id: firmaId, sube_id: subeler[0].id, ad: parcalar.join(" "), soyad, ise_giris: f.giris.value, ucret_kurus: kurusaCevir(f.ucret.value) });
    f.reset();
    if (bDonem) await bordroYukle();
  } catch (err) { $("b-personel-hata").textContent = hataMetni(err); }
});

$("sube-ekle").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  $("sube-hata").textContent = ""; $("sube-tamam").textContent = "";
  try {
    const oran = f.oran.value.trim().replace(",", ".");
    if (!/^0(\.\d{1,4})?$/.test(oran) || Number(oran) > 0.25) throw new Error("Oran 0 ile 0.25 arasında olmalı (örnek 0.02)");
    await rpc("kayit:ekle", "sube", { firma_id: Number(f.firma.value), kod: f.kod.value.trim(), ad: f.ad.value.trim(), sgk_sicil_no: f.sicil.value.trim() || null, isveren_istisna_orani: oran });
    $("sube-tamam").textContent = "Şube eklendi. Artık Aylık Bordro bölümünden dönemi açabilirsiniz.";
  } catch (err) { $("sube-hata").textContent = err.kod === "tekrar-kayit" ? "Bu firmada bu şube kodu zaten var." : hataMetni(err); }
});

oturumuYukle();

// ---- Çıktılar ve beyannameler (sunucuda üretilir; bu sayfa yalnız ister ve indirir) ----
const CIKTI_ADLARI = { dokum: "Bordro dökümü", pusula: "Ücret pusulası", "icmal-sgk": "SGK icmali", "icmal-muhtasar": "Muhtasar icmali", "icmal-maliyet": "Maliyet icmali", banka: "Banka listesi", cikis: "Çıkış dökümü", "aphb-xml": "APHB beyannamesi", "muhsgk-xml": "MUHSGK beyannamesi" };
const DURUM_ADLARI = { BEKLIYOR: "Sırada", CALISIYOR: "Hazırlanıyor…", TAMAM: "Hazır", HATA: "Hata" };
let ciktiZamanlayici = null;

function ciktiBolumuGoster() {
  const goster = !!ben && ben.izinler.includes("bordro.oku") && ben.izinler.includes("rapor.oku") && ben.izinler.includes("alan.ucret");
  $("ciktilar").hidden = !goster || $("bordro").hidden;
  if (!$("ciktilar").hidden) ciktiListele();
}

async function ciktiSubeleriYukle() {
  const tur = $("c-tur").value.split("|")[0];
  $("c-sube-satir").hidden = tur !== "aphb-xml";
  if (tur !== "aphb-xml") return;
  const { firmaId, yil, ay } = bSecim();
  const sec = $("c-sube");
  bos(sec);
  try {
    const v = await rpc("beyanname:aphb", firmaId, yil, ay);
    for (const s of v.subeler) { const o = oge("option", `${s.subeKod} — ${s.subeAd}`); o.value = String(s.subeId); sec.append(o); }
    if (!v.subeler.length) $("c-hata").textContent = "Bu ayda bordrosu olan şube yok.";
  } catch (e) { $("c-hata").textContent = hataMetni(e); }
}

async function ciktiListele() {
  try {
    const liste = await rpc("cikti:liste");
    const tb = $("c-liste");
    bos(tb);
    $("c-tablo").hidden = !liste.length;
    for (const is of liste.slice(0, 10)) {
      const tr = document.createElement("tr");
      tr.append(oge("td", `${CIKTI_ADLARI[is.tur] || is.tur} (${is.bicim.toUpperCase()})${is.taslak ? " — TASLAK" : ""}`));
      tr.append(oge("td", DURUM_ADLARI[is.durum] || is.durum));
      const td = document.createElement("td");
      if (is.durum === "TAMAM" && is.indirilebilir) { const a = oge("a", "İndir"); a.href = `/api/cikti/${is.isId}/indir`; td.append(a); }
      else if (is.durum === "HATA") td.append(oge("small", is.hata || "Üretilemedi"));
      tr.append(td);
      tb.append(tr);
    }
    const bekleyen = liste.some((x) => x.durum === "BEKLIYOR" || x.durum === "CALISIYOR");
    clearTimeout(ciktiZamanlayici);
    if (bekleyen) ciktiZamanlayici = setTimeout(ciktiListele, 1500);
  } catch (e) { $("c-hata").textContent = hataMetni(e); }
}

$("c-tur").addEventListener("change", ciktiSubeleriYukle);
for (const id of ["b-firma", "b-yil", "b-ay"]) $(id).addEventListener("change", ciktiSubeleriYukle);
$("c-iste").addEventListener("click", async () => {
  $("c-hata").textContent = "";
  const [tur, bicim] = $("c-tur").value.split("|");
  const { firmaId, yil, ay } = bSecim();
  const secenek = tur === "aphb-xml" ? { subeId: Number($("c-sube").value) } : null;
  if (tur === "aphb-xml" && !secenek.subeId) { $("c-hata").textContent = "Şube seçin."; return; }
  $("c-iste").disabled = true;
  try { await rpc("cikti:baslat", firmaId, yil, ay, tur, bicim, secenek); await ciktiListele(); }
  catch (e) { $("c-hata").textContent = hataMetni(e); }
  finally { $("c-iste").disabled = false; }
});


// ---- Denetim izi görüntüleme (yalnız denetim.oku) ----
let denetimSon = null;
async function denetimYukle(bastan) {
  const f = new FormData($("denetim-form"));
  const q = new URLSearchParams({ limit: "50" });
  for (const [k, v] of f.entries()) if (String(v).trim()) q.set(k, String(v).trim());
  if (!bastan && denetimSon) q.set("once", String(denetimSon));
  $("denetim-hata").textContent = "";
  try {
    const r = await api("GET", `/api/denetim?${q}`);
    const govde = $("denetim-listesi");
    if (bastan) bos(govde);
    for (const k of r.kayitlar) {
      const tr = document.createElement("tr");
      tr.append(oge("td", new Date(k.zaman).toLocaleString("tr-TR")), oge("td", k.kullanici || "—"), olayHucre(k.olay, k.islem), oge("td", `${k.tablo}${k.kayit_id ? " #" + k.kayit_id : ""}`, "soluk"), oge("td", k.ip || ""));
      govde.append(tr);
    }
    if (r.kayitlar.length) denetimSon = r.kayitlar[r.kayitlar.length - 1].id;
    $("denetim-daha").hidden = r.kayitlar.length < 50;
    if (bastan && !r.kayitlar.length) $("denetim-hata").textContent = "Bu süzgece uyan kayıt yok.";
  } catch (e) { $("denetim-hata").textContent = hataMetni(e); }
}
for (const [kod, ad] of Object.entries(OLAY_ADLARI).sort((a, b) => a[1].localeCompare(b[1], "tr"))) { const o = oge("option", ad); o.value = kod; $("denetim-olay").append(o); }
$("denetim-form").addEventListener("submit", (e) => { e.preventDefault(); denetimYukle(true); });
$("denetim-daha").addEventListener("click", () => denetimYukle(false));

// ---- Parametre değişikliği: çift onay ----
async function parametreYukle() {
  const govde = $("parametre-listesi");
  try {
    const r = await api("GET", "/api/parametre-talepleri");
    bos(govde);
    for (const t of r.talepler) {
      const tr = document.createElement("tr");
      tr.append(oge("td", String(t.id)), oge("td", t.baslangic), oge("td", t.aciklama), oge("td", t.talep_eden), oge("td", { BEKLIYOR: "Onay bekliyor", ONAYLANDI: "Onaylandı", REDDEDILDI: "Reddedildi", IPTAL: "Geri çekildi" }[t.durum] || t.durum));
      const td = document.createElement("td");
      if (t.durum === "BEKLIYOR") {
        const dugme = (metin, yol, onay) => {
          const b = oge("button", metin, "ikincil"); b.type = "button";
          b.addEventListener("click", async () => {
            if (onay && !confirm(onay)) return;
            try { await api("POST", `/api/parametre-talepleri/${t.id}/${yol}`, {}); await parametreYukle(); } catch (e) { alert(hataMetni(e)); }
          });
          td.append(b);
        };
        if (t.talep_eden !== ben.kullaniciAdi) dugme("Onayla", "onayla", `Talep ${t.id} uygulansın mı? Parametre seti ${t.baslangic} ayından itibaren değişir.`);
        dugme(t.talep_eden === ben.kullaniciAdi ? "Geri çek" : "Reddet", "reddet");
      }
      tr.append(td);
      govde.append(tr);
    }
  } catch (e) { $("parametre-hata").textContent = hataMetni(e); }
}
$("parametre-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("parametre-hata").textContent = "";
  const f = new FormData($("parametre-form"));
  let veri;
  try { veri = JSON.parse(String(f.get("veri"))); } catch { $("parametre-hata").textContent = "Parametre verisi geçerli bir JSON değil."; return; }
  try {
    await api("POST", "/api/parametre-talepleri", { baslangic: String(f.get("baslangic")), firmaId: null, veri, aciklama: String(f.get("aciklama")) });
    $("parametre-form").reset();
    await parametreYukle();
  } catch (err) { $("parametre-hata").textContent = hataMetni(err); }
});

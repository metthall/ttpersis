"use strict";
// Yetki ekranları (yalnız kullanici.yonet): izin grupları, grup karşılaştırma, roller = gruplar, kişinin etkin izinleri + nedeni.
// uygulama.js'in yardımcılarını kullanır (api, oge, bos, hataMetni). Değerler textContent ile yazılır.
let yKatalog = [], yGruplar = [], yRoller = [], yDuzenlenenGrup = null, yDurum = {};
const yAcik = new Set();   // düzenleyicide açık kalan modül satırları (yeniden çizimde korunur)
// Kaydedilmemiş değişiklik var mı? (düzenleyici açıkken, kaydedilen izinlerle şimdiki seçim farklıysa)
function yDegisti() {
  if (!yDuzenlenenGrup || $("y-duzenleyici").hidden || yDuzenlenenGrup.sistem) return false;
  const norm = (o) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return norm(yDurum) !== norm(yDuzenlenenGrup.izinler);
}
function yDegisiklikSor() { return !yDegisti() || confirm("Kaydedilmemiş değişiklikler var; kaybolacak. Yine de devam edilsin mi?"); }
window.addEventListener("beforeunload", (e) => { if (yDegisti()) { e.preventDefault(); e.returnValue = ""; } });
const Y_ETIKET = { ver: "Verir", yasakla: "Yasaklar", "": "Belirtmez" };

async function yetkiYukle() {
  const [k, g, r] = await Promise.all([api("GET", "/api/yetki/katalog"), api("GET", "/api/izin-gruplari"), api("GET", "/api/roller-gruplu")]);
  yKatalog = k.agac; yGruplar = g.gruplar; yRoller = r.roller; rolSeciminiDoldur(yRoller);
  yGrupListesi(); yKarsilastirmaSecimleri(); yRolListesi(); yKisiSecimi();
  if (!yDuzenlenenGrup) $("y-duzenleyici").hidden = true;
  if (typeof duzenYenile === "function") duzenYenile();
}

function yGrupListesi() {
  const govde = $("y-grup-listesi"); bos(govde);
  for (const g of yGruplar) {
    const tr = document.createElement("tr");
    const ad = oge("td", g.ad); if (g.sistem) ad.append(oge("small", " (sistem)"));
    tr.append(ad, oge("td", String(Object.keys(g.izinler).length)), oge("td", String(g.roller.length)), oge("td", String(g.kisiSayisi)));
    const td = document.createElement("td");
    const dugme = (metin, tikla) => { const b = oge("button", metin, "ikincil"); b.type = "button"; b.addEventListener("click", tikla); td.append(b); };
    dugme(g.sistem ? "Görüntüle" : "Düzenle", () => yGrupAc(g));
    if (!g.sistem) dugme("Sil", async () => {
      if (!confirm(`"${g.ad}" grubu silinsin mi?`)) return;
      try { await api("DELETE", `/api/izin-gruplari/${g.id}`); yDuzenlenenGrup = null; await yetkiYukle(); } catch (e) { alert(hataMetni(e)); }
    });
    tr.append(td); govde.append(tr);
  }
}

// host: düzenleyicinin gösterileceği kutu (varsayılan: Gelişmiş > yetki grupları); rolModu: ad/açıklama alanları gizlenir (rol ve kişiye özel ekranları)
function yGrupAc(g, host, rolModu) {
  (host || $("y-grup-host")).append($("y-duzenleyici"));
  $("y-duzenleyici").classList.toggle("rol-modu", !!rolModu);
  $("y-kaydet").textContent = rolModu === "kisi" ? "Kişiye özel yetkileri kaydet" : rolModu ? "Rolü kaydet" : "Grubu kaydet";
  yDuzenlenenGrup = g || { id: null, ad: "", aciklama: "", izinler: {}, sistem: false };
  yDurum = { ...yDuzenlenenGrup.izinler };
  $("y-duzenleyici").hidden = false;
  $("y-grup-baslik").textContent = g ? `Grup: ${g.ad}${g.sistem ? " (sistem grubu — değiştirilemez)" : ""}` : "Yeni grup";
  const f = $("y-grup-form");
  f.elements.ad.value = yDuzenlenenGrup.ad; f.elements.ad.disabled = yDuzenlenenGrup.sistem;
  f.elements.aciklama.value = yDuzenlenenGrup.aciklama || ""; f.elements.aciklama.disabled = yDuzenlenenGrup.sistem;
  $("y-kaydet").hidden = yDuzenlenenGrup.sistem;
  $("y-ara").value = "";
  yAgacCiz();
  $("y-grup-hata").textContent = "";
  $("y-duzenleyici").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ── Yetki düzenleyici: her modül bir satır + düzey (Kapalı / Görür / Tam yetki / Özel); satır açılınca izinler tek tek ──
function ySutun(kod) {
  const son = kod.split(".").pop();
  if (kod.startsWith("cikti.") || /indir/i.test(son)) return "cikti";
  if (son === "oku" || kod === "motor.hesapla") return "gor";
  if (/^(ekle|iseGiris|donemAc)$/.test(son)) return "ekle";
  if (son === "sil") return "sil";
  if (/(onayla|geriAl|kirpmaOnayla|kilitle)$/i.test(son)) return "onay";
  if (/^(yaz|guncelle|kaydet|nakil|gecmisYaz|degistir)$/.test(son)) return "degistir";
  return "diger";
}
// Yan yana seçenek düğmeleri: secenekler = [[değer, metin, tür], ...]; seçili olan aria-pressed ile işaretlenir.
function ySecenek(etiket_, secenekler, deger, kilitli, sec) {
  const kutu = oge("div", undefined, "y-sec"); kutu.setAttribute("role", "group"); kutu.setAttribute("aria-label", etiket_);
  for (const [d, metin, tur] of secenekler) {
    const b = oge("button", metin); b.type = "button"; b.disabled = !!kilitli; b.dataset.tur = tur || "";
    b.setAttribute("aria-pressed", String(d === deger));
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); sec(d); });
    kutu.append(b);
  }
  return kutu;
}
const yAyarla = (kod, d) => { if (d) yDurum[kod] = d; else delete yDurum[kod]; };
function yModulDuzeyi(maddeler) {
  const v = maddeler.map((x) => yDurum[x.kod] || "");
  if (v.every((d) => !d)) return "kapali";
  if (v.every((d) => d === "ver")) return "tam";
  return maddeler.every((x, i) => v[i] === (ySutun(x.kod) === "gor" ? "ver" : "")) ? "gor" : "ozel";
}
function yModulAyarla(maddeler, duzey) {
  for (const x of maddeler) yAyarla(x.kod, duzey === "tam" || (duzey === "gor" && ySutun(x.kod) === "gor") ? "ver" : "");
}
const yKisaAd = (ad) => ad.replace(/ (görme|değiştirme)$/, "");
const yBasHarf = (s) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

// Hassas alan (ücret, TC, IBAN…): görme ve değiştirme izni tek satırda, dört seçenekle.
function yAlanSatiri(g, d, kilitli) {
  const vg = yDurum[g.kod] || "", vd = d ? yDurum[d.kod] || "" : "";
  const deger = vg === "yasakla" && !vd ? "yasakla" : vg === "ver" && vd === "ver" ? "degistir" : vg === "ver" && !vd ? "gor" : !vg && !vd ? "" : null;
  const satir = oge("div", undefined, "y-satir"), ad = oge("div", yBasHarf(yKisaAd(g.ad)), "y-ad");
  ad.append(oge("small", deger === null ? `Ayrı ayarlı: görme ${vg === "ver" ? "izinli" : vg ? "yasak" : "kapalı"}, değiştirme ${vd === "ver" ? "izinli" : vd ? "yasak" : "kapalı"}` : g.aciklama)); ad.title = g.kod;
  const secenekler = [["", "Kapalı"], ["gor", "Görür", "iyi"], ...(d ? [["degistir", "Değiştirir", "iyi"]] : []), ["yasakla", "Yasak", "kotu"]];
  satir.append(ad, ySecenek(g.ad, secenekler, deger, kilitli, (s) => {
    yAyarla(g.kod, s === "yasakla" ? "yasakla" : s ? "ver" : ""); if (d) yAyarla(d.kod, s === "degistir" ? "ver" : ""); yAgacCiz();
  }));
  return satir;
}
function yIzinSatiri(x, kilitli) {
  const satir = oge("div", undefined, "y-satir"), ad = oge("div", x.ad, "y-ad"); ad.append(oge("small", x.aciklama)); ad.title = x.kod;
  satir.append(ad, ySecenek(x.ad, [["", "Kapalı"], ["ver", "İzinli", "iyi"], ["yasakla", "Yasak", "kotu"]], yDurum[x.kod] || "", kilitli, (s) => { yAyarla(x.kod, s); yAgacCiz(); }));
  return satir;
}

function yAgacCiz() {
  const kutu = $("y-agac"), ara = $("y-ara").value.trim().toLocaleLowerCase("tr"), kilitli = yDuzenlenenGrup && yDuzenlenenGrup.sistem;
  const odak = document.activeElement && kutu.contains(document.activeElement) ? [document.activeElement.parentElement.getAttribute("aria-label"), document.activeElement.textContent] : null;
  bos(kutu);
  const bloklar = [];
  for (const m of yKatalog) {
    const normal = m.ekranlar.filter((e) => e.ekran !== "Hassas alanlar"), h = m.ekranlar.filter((e) => e.ekran === "Hassas alanlar");
    if (normal.length) bloklar.push({ modul: m.modul, ekranlar: normal, hassas: false });
    if (h.length) bloklar.push({ modul: `${m.modul}: hassas alanlar`, ekranlar: h, hassas: true });
  }
  for (const m of bloklar) {
    const uyar = (x, e) => !ara || `${x.ad} ${x.kod} ${x.aciklama} ${e.ekran} ${m.modul}`.toLocaleLowerCase("tr").includes(ara);
    const gorunen = m.ekranlar.map((e) => ({ ekran: e.ekran, maddeler: e.maddeler.filter((x) => uyar(x, e)) })).filter((e) => e.maddeler.length);
    if (!gorunen.length) continue;
    const tum = m.ekranlar.flatMap((e) => e.maddeler), duzey = yModulDuzeyi(tum);
    const blok = document.createElement("details"); blok.className = "y-modul"; blok.open = !!ara || yAcik.has(m.modul);
    const ozet = document.createElement("summary"), ad = oge("div", m.modul, "y-ad");
    const acik = tum.filter((x) => yDurum[x.kod] === "ver").length, yasak = tum.filter((x) => yDurum[x.kod] === "yasakla").length;
    ad.append(oge("small", `${tum.length} izinden ${acik} açık${yasak ? `, ${yasak} yasak` : ""}`));
    ozet.append(ad, ySecenek(`${m.modul} düzeyi`, [["kapali", "Kapalı"], ["gor", "Görür", "iyi"], ["tam", "Tam yetki", "iyi"], ["ozel", "Özel", "dikkat"]], duzey, kilitli, (s) => {
      // "Özel" bir ayar değildir: izinleri tek tek seçmek için satırı açar.
      if (s === "ozel") yAcik.add(m.modul); else yModulAyarla(tum, s);
      yAgacCiz();
    }));
    // Açık satırlar yeniden çizimde korunur (toggle olayı geç geldiği için tıklamada tutulur).
    ozet.addEventListener("click", () => { if (blok.open) yAcik.delete(m.modul); else yAcik.add(m.modul); });
    blok.append(ozet);
    for (const e of gorunen) {
      if (!m.hassas && m.ekranlar.length > 1) blok.append(oge("h4", e.ekran));
      if (m.hassas) {
        for (const g of e.maddeler.filter((x) => !x.kod.endsWith(".degistir") || !e.maddeler.some((k) => `${k.kod}.degistir` === x.kod))) {
          const temel = g.kod.replace(/\.degistir$/, ""), bul = (kod) => tum.find((x) => x.kod === kod);
          blok.append(yAlanSatiri(bul(temel) || g, bul(temel) ? bul(`${temel}.degistir`) : null, kilitli));
        }
      } else for (const x of e.maddeler) blok.append(yIzinSatiri(x, kilitli));
    }
    kutu.append(blok);
  }
  if (!kutu.childNodes.length) kutu.append(oge("p", "Aramaya uyan izin yok.", "ipucu"));
  if (odak) { const b = [...kutu.querySelectorAll(".y-sec")].find((s) => s.getAttribute("aria-label") === odak[0]); const d = b && [...b.children].find((x) => x.textContent === odak[1]); if (d) d.focus({ preventScroll: true }); }
  yKayitDurumu();
}
function yKayitDurumu() {
  const eski = (yDuzenlenenGrup && yDuzenlenenGrup.izinler) || {};
  const n = [...new Set([...Object.keys(eski), ...Object.keys(yDurum)])].filter((k) => (eski[k] || "") !== (yDurum[k] || "")).length;
  $("y-degisen").textContent = n ? `${n} izin değişti, henüz kaydedilmedi` : "Kaydedilmemiş değişiklik yok";
  $("y-kayit").dataset.degisti = n ? "evet" : "";
  $("y-geri").hidden = !n;
}
$("y-geri").addEventListener("click", () => { yDurum = { ...yDuzenlenenGrup.izinler }; yAgacCiz(); });
$("y-ara").addEventListener("input", yAgacCiz);
$("y-yeni-grup").addEventListener("click", () => yGrupAc(null));
$("y-iptal").addEventListener("click", () => { yDuzenlenenGrup = null; $("y-duzenleyici").hidden = true; });
$("y-grup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("y-grup-hata").textContent = "";
  const f = e.target;
  const govde = { ad: f.elements.ad.value.trim(), aciklama: f.elements.aciklama.value.trim(), izinler: yDurum };
  try {
    const r = yDuzenlenenGrup.id ? await api("PUT", `/api/izin-gruplari/${yDuzenlenenGrup.id}`, govde) : await api("POST", "/api/izin-gruplari", govde);
    yDuzenlenenGrup = null; await yetkiYukle();
    // Rol ekranında düzenleyici yeniden açılır; ileti ondan sonra yazılır ki silinmesin.
    $("y-grup-hata").textContent = r.uyarilar && r.uyarilar.length ? `Kaydedildi. Uyarı: ${r.uyarilar.join(" · ")}` : "";
    if (!$("y-duzenleyici").hidden && !(r.uyarilar && r.uyarilar.length)) $("y-degisen").textContent = "Kaydedildi";
  } catch (x) { $("y-grup-hata").textContent = hataMetni(x); }
});

function yKarsilastirmaSecimleri() {
  for (const id of ["y-k-a", "y-k-b"]) {
    const s = $(id), onceki = s.value; bos(s);
    for (const g of yGruplar) { const o = oge("option", g.ad); o.value = g.id; s.append(o); }
    if (onceki) s.value = onceki;
  }
  if (yGruplar.length > 1 && $("y-k-a").value === $("y-k-b").value) $("y-k-b").selectedIndex = 1;
}
$("y-karsilastir").addEventListener("click", async () => {
  const govde = $("y-k-liste"); bos(govde); $("y-k-hata").textContent = "";
  try {
    const r = await api("GET", `/api/yetki/karsilastir?a=${$("y-k-a").value}&b=${$("y-k-b").value}`);
    $("y-k-baslik-a").textContent = r.a.ad; $("y-k-baslik-b").textContent = r.b.ad;
    for (const f of r.fark) {
      const tr = document.createElement("tr");
      tr.append(oge("td", `${f.modul} › ${f.ekran} › ${f.ad}`), oge("td", Y_ETIKET[f.a || ""]), oge("td", Y_ETIKET[f.b || ""]));
      govde.append(tr);
    }
    if (!r.fark.length) { const tr = document.createElement("tr"); tr.append(oge("td", "İki grup aynı.")); govde.append(tr); }
  } catch (e) { $("y-k-hata").textContent = hataMetni(e); }
});

function yRolListesi() {
  const govde = $("y-rol-listesi");
  if ([...govde.querySelectorAll("input")].some((c) => c.checked !== c.defaultChecked)) return;   // kaydedilmemiş işaret varken arka plan yenilemesi silmesin
  bos(govde);
  for (const r of yRoller) {
    const tr = document.createElement("tr");
    tr.append(oge("td", `${r.ad} (${r.kod})`));
    const td = document.createElement("td");
    const sabit = r.kod === "YONETICI";
    for (const g of yGruplar) {
      const l = oge("label", undefined, "satir"); const c = document.createElement("input"); c.type = "checkbox"; c.value = g.id;
      c.checked = c.defaultChecked = r.gruplar.includes(g.id); c.disabled = sabit;
      l.append(c, document.createTextNode(` ${g.ad}`)); td.append(l);
    }
    tr.append(td);
    const son = document.createElement("td");
    if (!sabit) {
      const b = oge("button", "Kaydet", "ikincil"); b.type = "button";
      b.addEventListener("click", async () => {
        const secili = [...td.querySelectorAll("input:checked")].map((c) => Number(c.value));
        try { await api("PUT", `/api/roller/${encodeURIComponent(r.kod)}`, { gruplar: secili }); for (const c of td.querySelectorAll("input")) c.defaultChecked = c.checked; await yetkiYukle(); alert("Rol kaydedildi; bu roldeki kullanıcıların izinleri hemen değişti."); }
        catch (e) { alert(hataMetni(e)); }
      });
      son.append(b);
    } else son.append(oge("small", "Tüm yetkiler (değiştirilemez)"));
    tr.append(son); govde.append(tr);
  }
}
$("y-rol-form").addEventListener("submit", async (e) => {
  e.preventDefault(); $("y-rol-hata").textContent = "";
  const f = e.target;
  try {
    await api("POST", "/api/roller", { kod: f.elements.kod.value.trim().toUpperCase(), ad: f.elements.ad.value.trim(), gruplar: [] });
    f.reset(); await yetkiYukle();
  } catch (x) { $("y-rol-hata").textContent = hataMetni(x); }
});

function yKisiSecimi() {
  const s = $("y-kisi"), onceki = s.value; bos(s);
  for (const u of kullanicilar) { const o = oge("option", `${u.ad_soyad} (${u.kullanici_adi})`); o.value = u.id; s.append(o); }
  if (onceki) s.value = onceki;
}
async function yKisiGoster() {
  const id = $("y-kisi").value; const govde = $("y-kisi-izinler"); bos(govde); $("y-kisi-hata").textContent = "";
  if (!id) return;
  try {
    const [e, g] = await Promise.all([api("GET", `/api/kullanicilar/${id}/etkin-izinler`), api("GET", `/api/kullanicilar/${id}/gruplar`)]);
    const kutu = $("y-kisi-gruplar"); bos(kutu);
    for (const gr of yGruplar) {
      const l = oge("label", undefined, "satir"); const c = document.createElement("input"); c.type = "checkbox"; c.value = gr.id; c.checked = g.gruplar.includes(gr.id);
      l.append(c, document.createTextNode(` ${gr.ad}`)); kutu.append(l);
    }
    const ara = $("y-kisi-ara").value.trim().toLocaleLowerCase("tr");
    for (const x of e.izinler) {
      if (ara && !`${x.ad} ${x.kod} ${x.modul}`.toLocaleLowerCase("tr").includes(ara)) continue;
      const tr = document.createElement("tr");
      tr.append(oge("td", `${x.modul} › ${x.ekran} › ${x.ad}`), oge("td", x.acik ? "Açık" : "Kapalı"), oge("td", x.neden));
      govde.append(tr);
    }
  } catch (x) { $("y-kisi-hata").textContent = hataMetni(x); }
}
$("y-kisi").addEventListener("change", yKisiGoster);
$("y-kisi-ara").addEventListener("input", yKisiGoster);
$("y-kisi-getir").addEventListener("click", yKisiGoster);
$("y-kisi-gruplari-kaydet").addEventListener("click", async () => {
  const id = $("y-kisi").value; if (!id) return;
  const secili = [...$("y-kisi-gruplar").querySelectorAll("input:checked")].map((c) => Number(c.value));
  try { await api("PUT", `/api/kullanicilar/${id}/gruplar`, { gruplar: secili }); await yKisiGoster(); alert("Kaydedildi."); } catch (e) { alert(hataMetni(e)); }
});


// ── "Bu kişi ne görüyor?": etkin izinleri (kaydedilmemiş ek gruplar dahil) sade bir özet olarak gösterir ──
function yEtkinHesapla(grupIdleri) {
  // Tarayıcıdaki grup tanımlarından, sunucudaki çözücüyle aynı kural: yasak kazanır; en az bir "ver" varsa açık; "değiştirme" görmeye bağlıdır.
  const ver = new Set(), yasak = new Set();
  for (const id of grupIdleri) { const g = yGruplar.find((x) => x.id === id); if (!g) continue; for (const [k, d] of Object.entries(g.izinler)) (d === "ver" ? ver : yasak).add(k); }
  const acik = new Set([...ver].filter((k) => !yasak.has(k)));
  for (const m of yKatalog.flatMap((x) => x.ekranlar.flatMap((e) => e.maddeler))) if (m.gerektirir && acik.has(m.kod) && !acik.has(m.gerektirir)) acik.delete(m.kod);
  return acik;
}
function yOzetCiz(acik, kutu) {
  bos(kutu);
  for (const m of yKatalog) {
    const maddeler = m.ekranlar.flatMap((e) => e.maddeler.map((x) => ({ ...x, ekran: e.ekran })));
    const goruyor = maddeler.filter((x) => acik.has(x.kod) && ySutun(x.kod) === "gor" && !x.kod.startsWith("alan."));
    const yapar = maddeler.filter((x) => acik.has(x.kod) && !x.kod.startsWith("alan.") && ySutun(x.kod) !== "gor");
    const alanlar = maddeler.filter((x) => x.kod.startsWith("alan.") && !x.kod.endsWith(".degistir") && acik.has(x.kod));
    const alanYaz = maddeler.filter((x) => x.kod.endsWith(".degistir") && acik.has(x.kod));
    const alanKapali = maddeler.filter((x) => x.kod.startsWith("alan.") && !x.kod.endsWith(".degistir") && !acik.has(x.kod));
    if (!goruyor.length && !yapar.length && !alanlar.length) continue;
    const d = document.createElement("details"); d.append(oge("summary", `${m.modul} — görür: ${goruyor.length}, yapabilir: ${yapar.length}`));
    const satir = (baslik, liste) => { if (liste.length) d.append(oge("p", `${baslik}: ${liste.map((x) => x.ad.replace(/ (görme|değiştirme)$/, "")).join(", ")}`)); };
    satir("Görebilir", goruyor); satir("Yapabilir", yapar); satir("Hassas alanları görür", alanlar); satir("Hassas alanları değiştirir", alanYaz); satir("Göremez (hassas)", alanKapali);
    kutu.append(d);
  }
  if (!kutu.childNodes.length) kutu.append(oge("p", "Bu kişi hiçbir şey göremez ve yapamaz (rol/grup verilmemiş).", "ipucu"));
}
async function yOnizle() {
  const id = Number($("y-kisi").value); const kutu = $("y-onizleme"); if (!kutu) return;
  if (!id) { bos(kutu); return; }
  const u = kullanicilar.find((x) => x.id === id); if (!u) return;
  const rol = yRoller.find((r) => r.kod === u.rol_kod);
  const secili = [...$("y-kisi-gruplar").querySelectorAll("input:checked")].map((c) => Number(c.value));
  const hepsi = new Set([...(rol ? rol.gruplar : []), ...secili]);
  yOzetCiz(yEtkinHesapla([...hepsi]), kutu);
  const tablo = $("y-onizleme-not"); if (tablo) tablo.textContent = `Rol: ${rol ? rol.ad : u.rol_kod}. Kaydedilmemiş değişiklikler de hesaba katılır; kaydetmeden hiçbir şey değişmez.`;
}
$("y-kisi-gruplar").addEventListener("change", yOnizle);
$("y-kisi").addEventListener("change", () => setTimeout(yOnizle, 300));
$("y-kisi-getir").addEventListener("click", () => setTimeout(yOnizle, 300));

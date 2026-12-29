"use strict";
// Yönetim > Sunucu (yalnız kullanici.yonet, yalnız gösterir): hizmet, veritabanı, disk, yedek, Google Drive kopyası, sertifika, izleme grafikleri, kesintiler.
// Değerler textContent ile yazılır. Sekme görünürken 30 sn'de bir kendiliğinden yenilenir.
let sGun = 1, sIstekNo = 0;
const sZaman = (z) => (z ? new Date(z).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const sKisa = (z) => new Date(z).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace("/", ".");
const sSayi = (n, ondalik = 0) => n.toLocaleString("tr-TR", { maximumFractionDigits: ondalik });
const sBoyut = (b) => (b >= 1073741824 ? `${sSayi(b / 1073741824, 1)} GB` : b >= 1048576 ? `${sSayi(b / 1048576, 1)} MB` : `${sSayi(Math.ceil(b / 1024))} KB`);
const sOnce = (z) => sureMetni(Math.max(0, Math.round((Date.now() - new Date(z)) / 1000)));
function sKart(ad, durum, baslik, aciklama) { $(`s-k-${ad}`).dataset.durum = durum; $(`s-${ad}-b`).textContent = baslik; $(`s-${ad}`).textContent = aciklama; }

function sGoster(d) {
  const iyi = !d.uyarilar.length;
  $("s-ozet").dataset.durum = iyi ? "iyi" : "dikkat";
  $("s-ozet-b").textContent = iyi ? "Her şey yolunda" : d.uyarilar.length === 1 ? "Dikkat edilmesi gereken 1 konu var" : `Dikkat edilmesi gereken ${d.uyarilar.length} konu var`;
  $("s-uyarilar").replaceChildren(...d.uyarilar.map((u) => oge("li", u)));

  const s = d.sunucu, v = d.veritabani, y = d.yedek, g = d.drive;
  sKart("hizmet", "iyi", "Çalışıyor", `${sOnce(s.acilis)} önce başladı (${sKisa(s.acilis)}) · ${s.hizmet ? "Windows hizmeti" : "elle başlatılmış, hizmet değil"} · sürüm ${s.surum}`);
  sKart("vt", v.sema === v.beklenen ? "iyi" : "dikkat", "Çalışıyor", `${v.ms} ms'de yanıt verdi · ${sBoyut(v.boyut)} · tablolar ${v.sema}/${v.beklenen}`);
  if (d.disk) sKart("disk", d.disk.bosMb < 20480 ? "dikkat" : "iyi", `${sSayi(d.disk.bosMb / 1024)} GB boş`, `Toplam ${sSayi(d.disk.toplamMb / 1024)} GB`);
  else sKart("disk", "", "Bilinmiyor", "Disk bilgisi okunamadı");

  const saat = y.saatler.join(", ");
  if (y.suruyor) sKart("yedek", "iyi", "Alınıyor…", y.sonBasari ? `Önceki: ${sZaman(y.sonBasari)}` : "İlk yedek");
  else if (!y.acik) sKart("yedek", "kotu", y.sonBasari ? sKisa(y.sonBasari) : "Yok", "Otomatik yedek kapalı");
  else sKart("yedek", !y.sonBasari ? "kotu" : y.tamam === false ? "dikkat" : "iyi", y.sonBasari ? sKisa(y.sonBasari) : "Yok", y.tamam === false ? `Son deneme başarısız (${sKisa(y.sonDeneme)}): ${y.hata || "neden bilinmiyor"}` : `${y.sonBasari ? `${sOnce(y.sonBasari)} önce · ` : ""}her gün ${saat}`);

  // Görev yalnız Drive kullanıcısının oturumu açıkken çalışır; tek başarısız deneme değil, 2 gün yenilenmemek sorundur (sunucudaki kuralla aynı).
  const driveGuncel = g.sonBasari && Date.now() - new Date(g.sonBasari) <= 48 * 3600000;
  if (!g.acik) sKart("drive", "dikkat", "Kapalı", "Yedekler yalnız sunucu bilgisayarında");
  else if (!g.sonBasari) sKart("drive", "kotu", "Yok", g.hata || "İlk kopya bekleniyor");
  else sKart("drive", driveGuncel ? "iyi" : "dikkat", driveGuncel ? "Güncel" : "Eski", `Son kopya denetimi ${sZaman(g.sonBasari)}${g.adet ? ` · Drive klasöründe ${g.adet} yedek` : ""}${g.tamam === false && g.hata ? ` · Son deneme olmadı: ${g.hata}` : ""}`);

  if (d.sertifikaBitis) { const gun = Math.floor((new Date(d.sertifikaBitis) - Date.now()) / 86400000); sKart("sertifika", gun < 0 ? "kotu" : gun < 30 ? "dikkat" : "iyi", gun < 0 ? "Süresi doldu" : "Geçerli", `Bitiş ${new Date(d.sertifikaBitis).toLocaleDateString("tr-TR")}${gun >= 0 ? ` · ${sSayi(gun)} gün var` : ""}`); }
  else sKart("sertifika", "", "Yok", "Bağlantı şifresiz ya da sertifika okunamadı");

  gDoldur("s-yedekler", y.dosyalar.map((f) => [sZaman(f.zaman), sBoyut(f.boyut)]), "Bu bilgisayarda yedek yok.", 2);
  const k = d.gecmis.kesintiler;
  gDoldur("s-kesintiler", k.map((x) => {
    const sn = Math.max(0, Math.round((new Date(x.bitis) - new Date(x.baslangic)) / 1000));
    return [sZaman(x.baslangic), sn < 60 ? "1 dk'dan kısa" : `yaklaşık ${sureMetni(sn)}`, x.yenidenBasladi ? "Sunucu kapandı ve yeniden başladı" : "Ölçüm yazılamadı (veritabanı kapalı ya da bilgisayar uykuda)"];
  }), "Bu aralıkta kesinti yok.", 3);
  $("s-izleme-not").textContent = d.gecmis.ilk ? `Dakikada bir ölçülür, 30 gün saklanır. İlk ölçüm: ${sZaman(d.gecmis.ilk)}` : "Henüz ölçüm yok; ilk ölçüm bir dakika içinde yazılır.";
  sGrafikler(d.gecmis);
}

// ── Grafikler: her ölçü kendi küçük grafiğinde, tek renk; eksik ölçümde çizgi kopar. ──
const S_OLCULER = [
  { ad: "Ortalama yanıt süresi", alan: "yanitMs", birim: "ms" },
  { ad: "Veritabanı yanıtı", alan: "dbMs", birim: "ms", ondalik: 1 },
  { ad: "Bilgisayarın işlemci kullanımı", alan: "islemci", birim: "%", enAz: 100 },
  { ad: "Boş bellek", alan: "bosBellekMb", birim: "GB", ondalik: 1, bol: 1024 },
  { ad: "İstek sayısı", alan: "istek", birim: "", toplam: true },
  { ad: "Sunucu hatası", alan: "hata", birim: "", enAz: 1, toplam: true },
];
const svgOge = (ad, oz) => { const e = document.createElementNS("http://www.w3.org/2000/svg", ad); for (const [k, v] of Object.entries(oz)) e.setAttribute(k, v); return e; };
const sBirim = (n, o) => (o.birim === "%" ? `%${sSayi(n)}` : `${sSayi(n, o.ondalik || 0)}${o.birim ? ` ${o.birim}` : ""}`);
/** Eksenin üst değeri: 1, 2, 5 × 10ⁿ basamağına yuvarlanır. */
function sTavan(n) { if (!(n > 0)) return 1; const b = 10 ** Math.floor(Math.log10(n)); return [1, 2, 5, 10].map((k) => k * b).find((x) => x >= n); }

function sGrafikler(g) {
  const kutu = $("s-grafikler"); bos(kutu);
  const son = Date.now(), ilk = son - g.gun * 86400000, W = 320, H = 96;
  for (const o of S_OLCULER) {
    const p = g.noktalar.filter((n) => n[o.alan] !== null).map((n) => ({ t: new Date(n.zaman).getTime(), v: n[o.alan] / (o.bol || 1) }));
    const kart = oge("figure", undefined, "s-grafik"), bas = oge("figcaption"), deger = oge("b"), zaman = oge("span", undefined, "ipucu");
    bas.append(oge("span", o.toplam ? `${o.ad} (${g.aralikDk < 60 ? `${g.aralikDk} dakikada` : `${g.aralikDk / 60} saatte`})` : o.ad), deger); kart.append(bas);
    const sonDeger = () => { const n = p.at(-1); deger.textContent = n ? sBirim(n.v, o) : "—"; zaman.textContent = n ? `En yeni: ${sKisa(n.t)}` : "Ölçüm yok"; };
    sonDeger();
    const tavan = Math.max(o.enAz || 0, sTavan(Math.max(0, ...p.map((n) => n.v))));
    const x = (t) => Math.max(0, ((t - ilk) / (son - ilk)) * W), yy = (v) => H - 2 - (v / tavan) * (H - 6);
    const svg = svgOge("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": `${o.ad}: ${deger.textContent}` });
    for (const o2 of [0, 0.5, 1]) svg.append(svgOge("line", { x1: 0, x2: W, y1: yy(tavan * o2), y2: yy(tavan * o2), class: "s-izgara" }));
    let yol = "", onceki = null;
    for (const n of p) { yol += `${onceki !== null && n.t - onceki <= g.aralikDk * 90000 ? "L" : "M"}${x(n.t).toFixed(1)} ${yy(n.v).toFixed(1)}`; onceki = n.t; }
    if (yol) svg.append(svgOge("path", { d: p.length === 1 ? `${yol}h2` : yol, class: "s-cizgi" }));
    const isaret = svgOge("line", { x1: 0, x2: 0, y1: 0, y2: H, class: "s-isaret", visibility: "hidden" }); svg.append(isaret);
    svg.addEventListener("pointermove", (e) => {
      if (!p.length) return;
      const r = svg.getBoundingClientRect(), t = ilk + ((e.clientX - r.left) / r.width) * (son - ilk);
      const n = p.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
      isaret.setAttribute("x1", x(n.t)); isaret.setAttribute("x2", x(n.t)); isaret.setAttribute("visibility", "visible");
      deger.textContent = sBirim(n.v, o); zaman.textContent = sKisa(n.t);
    });
    svg.addEventListener("pointerleave", () => { isaret.setAttribute("visibility", "hidden"); sonDeger(); });
    const alt = oge("div", undefined, "s-alt"); alt.append(zaman, oge("span", `Üst çizgi: ${sBirim(tavan, o)}`, "ipucu"));
    kart.append(svg, alt); kutu.append(kart);
  }
}

async function sunucuYukle() {
  if (!ben || !ben.izinler.includes("kullanici.yonet")) return;
  const no = ++sIstekNo;
  try {
    const d = await api("GET", `/api/sunucu-durum?gun=${sGun}`);
    if (no !== sIstekNo) return; // arada başka aralık seçildi
    $("s-hata").textContent = "";
    sGoster(d);
    $("s-guncel").textContent = `Son yenileme: ${new Date().toLocaleTimeString("tr-TR")}`;
  } catch (e) {
    if (no !== sIstekNo) return;
    // Sayfa açıkken bir şey kapandıysa hangisi olduğunu söyle: sağlık ucu veritabanı olmadan da yanıt verir.
    let durum = null;
    try { durum = (await (await fetch("/api/saglik")).json()).durum; } catch { /* sunucuya ulaşılamıyor */ }
    if (no !== sIstekNo) return;
    $("s-ozet").dataset.durum = "kotu"; bos($("s-uyarilar"));
    if (durum === null) { $("s-ozet-b").textContent = "Sunucuya ulaşılamıyor"; sKart("hizmet", "kotu", "Yanıt yok", ""); }
    else if (durum === "veritabani-yok") { $("s-ozet-b").textContent = "Veritabanı kapalı"; sKart("vt", "kotu", "Yanıt yok", ""); }
    else $("s-ozet-b").textContent = "Durum okunamadı";
    $("s-hata").textContent = `${durum === "veritabani-yok" ? "Sunucu çalışıyor ama veritabanına bağlanamıyor." : hataMetni(e)} Aşağıdaki bilgiler son yenilemeden kalmadır.`;
  }
}
setInterval(() => { if (sekmeAktif === "sunucu" && !$("panel").hidden && !document.hidden) sunucuYukle(); }, 30000);
$("s-yenile").addEventListener("click", sunucuYukle);
$("s-aralik").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-gun]"); if (!b) return;
  sGun = Number(b.dataset.gun);
  for (const x of $("s-aralik").children) x.setAttribute("aria-pressed", String(x === b));
  sunucuYukle();
});

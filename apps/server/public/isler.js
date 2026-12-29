"use strict";
// Yönetim > İşler (yalnız kullanici.yonet): kendiliğinden çalışan işler, veri kaynakları, çıktı kuyruğu. Yalnız gösterir; tek eylem "Şimdi yedek al".
// Değerler textContent ile yazılır. Sekme görünürken 30 sn'de bir yenilenir.
const I_DURUM = { iyi: ["Yolunda", "iyi"], dikkat: ["Gecikti", "dikkat"], kotu: ["Başarısız", "kotu"], suruyor: ["Sürüyor", "dikkat"], bekliyor: ["Bekliyor", ""], kapali: ["Kapalı", ""] };
const I_TUR = { KLASOR: "Klasör", EXCEL_DOSYA: "Excel dosyası", HARICI_SQL: "Veritabanı", GOOGLE_SHEETS: "Google Sheets", REST_API: "REST API", EPOSTA_IMAP: "E-posta", SYNOLOGY_DSM: "Synology" };
const I_CIKTI = { dokum: "Bordro dökümü", pusula: "Ücret pusulası", "icmal-sgk": "SGK icmali", "icmal-muhtasar": "Muhtasar icmali", "icmal-maliyet": "Maliyet icmali", banka: "Banka listesi", cikis: "İşten çıkış dökümü", "aphb-xml": "e-Bildirge dosyası", "muhsgk-xml": "MuhSGK dosyası" };
const iSiklik = (dk) => (!dk ? "Elle" : dk < 60 ? `${dk} dakikada bir` : dk % 60 ? `${Math.floor(dk / 60)} saat ${dk % 60} dakikada bir` : dk === 1440 ? "Günde bir" : `${dk / 60} saatte bir`);
/** Ad + altında küçük açıklama/hata satırı. */
function iHucre(ad, ...alt) { const td = oge("td", ad); for (const a of alt) if (a) td.append(oge("small", a)); return td; }
const iKaynakEtiketi = (k) => (!k.aktif ? etiket("Kapalı") : k.durum === "HATA" ? etiket("Hata", "kotu") : k.durum === "BAGLI" ? etiket("Bağlı", "iyi") : etiket("Bekliyor"));
const iKaynakSatirlari = (l) => l.map((k) => [iHucre(k.ad, k.hata), I_TUR[k.tur] || k.tur, iSiklik(k.siklikDk), iKaynakEtiketi(k), sZaman(k.sonBasari)]);

let iYedekte = false;
async function islerYukle() {
  if (!ben || $("isler").hidden) return;
  try {
    const d = await api("GET", "/api/isler");
    $("i-hata").textContent = "";
    gDoldur("i-zamanli", d.zamanli.map((x) => [iHucre(x.ad, x.siklik), etiket(...I_DURUM[x.durum]), sZaman(x.son), iHucre(x.sonraki ? sZaman(x.sonraki) : "—"), iHucre(x.not || "")]), "İş yok.", 5);
    $("i-yedek").hidden = !d.yedekAlabilir;
    gDoldur("i-kaynaklar", iKaynakSatirlari(d.kaynaklar), "Tanımlı veri kaynağı yok. Programda Veri Aktarımı > Veri Kaynakları ekranından eklenir.", 5);
    const s = d.ciktiSayilari;
    $("i-cikti-ozet").textContent = `Şu an ${s.calisan} hazırlanıyor, ${s.bekleyen} sırada. Son 24 saatte ${s.tamam} tamamlandı, ${s.hatali} başarısız oldu.`;
    gDoldur("i-ciktilar", d.ciktilar.map((x) => [iHucre(`${I_CIKTI[x.tur] || x.tur} (${x.bicim.toUpperCase()})`, x.hata), x.kullanici, x.durum === "HATA" ? etiket("Başarısız", "kotu") : x.durum === "CALISIYOR" ? etiket("Hazırlanıyor", "dikkat") : etiket("Sırada"), sZaman(x.olusturma)]), "Bekleyen ya da son 7 günde başarısız olan çıktı yok.", 4);
    $("i-guncel").textContent = `Son yenileme: ${new Date().toLocaleTimeString("tr-TR")}`;
  } catch (e) { $("i-hata").textContent = hataMetni(e); }
}
$("i-yedek").addEventListener("click", async () => {
  if (iYedekte) return;
  iYedekte = true; $("i-yedek").disabled = true; $("i-yedek-durum").textContent = "Yedek alınıyor; veritabanının boyutuna göre birkaç dakika sürebilir."; $("i-hata").textContent = "";
  try { const y = await rpc("uygulama:yedekAl"); $("i-yedek-durum").textContent = `Yedek alındı ve doğrulandı (${sBoyut(y.boyut)}).`; }
  catch (e) { $("i-yedek-durum").textContent = `Yedek alınamadı: ${hataMetni(e)}`; }
  finally { iYedekte = false; $("i-yedek").disabled = false; islerYukle(); }
});
$("i-yenile").addEventListener("click", islerYukle);
setInterval(() => { if (sekmeAktif === "isler" && !$("panel").hidden && !document.hidden) islerYukle(); }, 30000);

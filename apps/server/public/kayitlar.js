"use strict";
// Yönetim > Kayıtlar (yalnız kullanici.yonet + sistem.gunluk, yalnız gösterir): sunucunun hata, uyarı ve olay kayıtları.
// Her okuma denetim izine yazıldığı için kendiliğinden yenilenmez. Değerler textContent ile yazılır.
let lGun = "1", lTur = "sorun", lVeri = null, lIstekNo = 0;
const L_TUR = { hata: ["Hata", "kotu"], uyari: ["Uyarı", "dikkat"], bilgi: ["Bilgi", ""] };
const L_ALAN = { hata: "Neden", sorun: "Neden", neden: "Neden", yontem: "Yöntem", yol: "Adres", durum: "Yanıt kodu", ms: "Süre (ms)", yer: "Kodda", saat: "Saat", cikisKodu: "Çıkış kodu", isId: "İş no", dosyalar: "Dosyalar", saatler: "Saatler", eskiSaat: "Eski sayılma süresi (saat)", sinyal: "Sinyal", tur: "Tür" };
const lZaman = (z) => new Date(z).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const lBuyuk = (m) => m.charAt(0).toLocaleUpperCase("tr") + m.slice(1);

function lCiz() {
  if (!lVeri) return;
  const ara = $("l-ara").value.trim().toLocaleLowerCase("tr"), s = lVeri.sayilar;
  const satirlar = lVeri.kayitlar.map((k) => ({ k, ayrinti: k.alanlar.map(([a, d]) => `${L_ALAN[a] || a}: ${d}`).join(" · ") }))
    .filter(({ k, ayrinti }) => !ara || `${k.ileti} ${ayrinti}`.toLocaleLowerCase("tr").includes(ara));
  $("l-ozet").textContent = lVeri.bulundu ? `${s.hata} hata, ${s.uyari} uyarı, ${s.bilgi} bilgi kaydı${ara ? ` · aramaya uyan ${satirlar.length} satır` : ""}` : "";
  const bosMetni = !lVeri.bulundu ? "Kayıt dosyası bulunamadı. Sunucu Windows hizmeti olarak değil, elle çalıştırılıyor olabilir."
    : ara ? "Aramaya uyan kayıt yok." : lTur === "sorun" ? "Bu aralıkta hata ya da uyarı yok." : "Bu aralıkta kayıt yok.";
  gDoldur("l-liste", satirlar.map(({ k, ayrinti }) => {
    const td = oge("td", lBuyuk(k.ileti));
    if (ayrinti) td.append(oge("small", ayrinti));
    if (k.adet > 1) td.append(oge("small", `Art arda ${k.adet} kez; ilki ${lZaman(k.ilkZaman)}`));
    return [lZaman(k.zaman), etiket(...L_TUR[k.seviye]), td];
  }), bosMetni, 3);
  const not = ["Olağan sayfa istekleri gösterilmez. Parola, TC, IBAN, e-posta, telefon, IP ve klasör yolları silinir. Bu ekranı açmak denetim izine yazılır."];
  if (lVeri.kesildi) not.unshift("Yalnız en yeni 500 satır gösteriliyor.");
  if (lVeri.enEski && Date.now() - new Date(lVeri.enEski) < Number(lGun) * 86400000) not.unshift(`Okunan en eski kayıt: ${lZaman(lVeri.enEski)}.`);
  $("l-not").textContent = not.join(" ");
}

async function kayitlarYukle() {
  if (!ben || $("kayitlar").hidden) return;
  const no = ++lIstekNo;
  $("l-hata").textContent = "";
  try {
    const d = await api("GET", `/api/sunucu-kayitlari?gun=${lGun}&tur=${lTur}`);
    if (no !== lIstekNo) return; // arada başka süzgeç seçildi
    lVeri = d; lCiz();
  } catch (e) { if (no === lIstekNo) $("l-hata").textContent = hataMetni(e); }
}
function lSecim(id, alan, ata) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    ata(b.dataset[alan]);
    for (const x of $(id).children) x.setAttribute("aria-pressed", String(x === b));
    kayitlarYukle();
  });
}
lSecim("l-tur", "tur", (d) => { lTur = d; });
lSecim("l-aralik", "gun", (d) => { lGun = d; });
$("l-yenile").addEventListener("click", kayitlarYukle);
$("l-ara").addEventListener("input", lCiz);

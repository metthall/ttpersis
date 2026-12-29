"use strict";
// Yönetim > Ayarlar (yalnız kullanici.yonet; değiştirmek yedek.yonet ister): yedek saati, saklama ve telafi süresi. Dosyadaki ayarlar yalnız gösterilir.
// Parola ve anahtarların değeri sunucudan hiç gelmez. Değerler textContent ile yazılır.
const A_ALANLAR = [["backup.time", "a-saat", ""], ["backup.keep_local_days", "a-gun", " gün"], ["backup.catchup_hours", "a-telafi", " saat"]];
const A_KAYNAK = { sayfa: "Bu sayfadan değiştirildi", dosya: "Sunucudaki ayar dosyasından", varsayilan: "Varsayılan değer" };
let aVeri = null;

function aCiz() {
  const d = aVeri;
  for (const [anahtar, id, birim] of A_ALANLAR) {
    const x = d.yedek[anahtar];
    $(id).value = x.deger; $(id).disabled = !d.degistirebilir;
    $(`${id}-k`).textContent = x.kaynak === "sayfa" ? `${A_KAYNAK.sayfa}; kaldırılırsa ${x.temel}${birim} olur.` : `${A_KAYNAK[x.kaynak]}.`;
  }
  $("a-kapali").hidden = d.yedekAcik;
  $("a-kaydet").hidden = !d.degistirebilir;
  $("a-don").hidden = !d.degistirebilir || !Object.values(d.yedek).some((x) => x.kaynak === "sayfa");
  $("a-izin").hidden = d.degistirebilir;
  $("a-dosya").replaceChildren(...d.dosya.map((g) => {
    const kutu = oge("div"), tablo = oge("table"), govde = oge("tbody");
    for (const [ad, deger] of g.satirlar) { const tr = oge("tr"); tr.append(oge("td", ad, "soluk"), oge("td", deger)); govde.append(tr); }
    tablo.append(govde); kutu.append(oge("h4", g.grup), tablo); return kutu;
  }));
}
async function ayarlarYukle() {
  if (!ben || $("ayarlar").hidden) return;
  $("a-hata").textContent = ""; $("a-tamam").textContent = "";
  try { aVeri = await api("GET", "/api/sunucu-ayarlari"); aCiz(); } catch (e) { $("a-hata").textContent = hataMetni(e); }
}
async function aGonder(govde, ileti) {
  $("a-hata").textContent = ""; $("a-tamam").textContent = "";
  $("a-kaydet").disabled = $("a-don").disabled = true;
  try { aVeri = await api("PUT", "/api/sunucu-ayarlari", govde); aCiz(); $("a-tamam").textContent = ileti; }
  catch (e) { $("a-hata").textContent = hataMetni(e); }
  finally { $("a-kaydet").disabled = $("a-don").disabled = false; }
}
$("a-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!aVeri) return;
  // Yalnız değişen alan gönderilir: dokunulmayan değer dosyadan gelmeye devam eder.
  const govde = {};
  for (const [anahtar, id] of A_ALANLAR) {
    const v = $(id).value.trim(), yeni = anahtar === "backup.time" ? v : v === "" ? NaN : Number(v);
    if (String(yeni) !== String(aVeri.yedek[anahtar].deger)) govde[anahtar] = Number.isNaN(yeni) ? "" : yeni;
  }
  if (!Object.keys(govde).length) { $("a-hata").textContent = ""; $("a-tamam").textContent = "Değişiklik yok."; return; }
  aGonder(govde, "Kaydedildi. Yeni değerler hemen geçerli; sunucuyu yeniden başlatmak gerekmez.");
});
$("a-don").addEventListener("click", () => {
  const l = A_ALANLAR.filter(([a]) => aVeri.yedek[a].kaynak === "sayfa").map(([a, id, birim]) => `${$(id).closest("label").firstChild.textContent.trim()}: ${aVeri.yedek[a].temel}${birim}`);
  if (confirm(`Bu sayfada yapılan değişiklikler kaldırılsın mı?\n\n${l.join("\n")}`)) aGonder(Object.fromEntries(A_ALANLAR.map(([a]) => [a, null])), "Bu sayfadaki değişiklikler kaldırıldı.");
});
$("a-yenile").addEventListener("click", ayarlarYukle);

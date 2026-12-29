"use strict";
// Yönetim > Bağlantılar (yalnız kullanici.yonet, yalnız gösterir): dış sistemlerin durumu ve son hatası. Parola, anahtar ve adres sunucudan hiç gelmez.
// Değerler textContent ile yazılır.
const C_DURUM = { bagli: ["Bağlı", "iyi"], dikkat: ["Dikkat", "dikkat"], hata: ["Hata", "kotu"], kapali: ["Kapalı", ""] };
const C_SON = { drive: "Son kopya", google: "Bağlandı", api: "Son istek" };

async function baglantilarYukle() {
  if (!ben || $("baglantilar").hidden) return;
  try {
    const d = await api("GET", "/api/baglantilar");
    $("ba-hata").textContent = "";
    $("c-kartlar").replaceChildren(...d.liste.map((b) => {
      const k = oge("div", undefined, "kart c-kart"), ust = oge("div", undefined, "c-ust");
      ust.append(oge("h3", b.ad), etiket(...C_DURUM[b.durum]));
      k.append(ust, oge("p", b.neIcin, "ipucu"));
      const l = [...b.ayrintilar, ...(b.son ? [`${C_SON[b.kod]}: ${sZaman(b.son)}`] : [])];
      if (l.length) { const ul = oge("ul"); ul.append(...l.map((x) => oge("li", x))); k.append(ul); }
      if (b.hata) k.append(oge("p", `Son hata: ${b.hata}`, "hata"));
      k.append(oge("p", `Ayarı: ${b.nereden}`, "ipucu c-alt")); return k;
    }));
    gDoldur("c-kaynaklar", iKaynakSatirlari(d.kaynaklar), "Tanımlı veri kaynağı yok.", 5);
    gDoldur("c-planli", d.planli.map((p) => [p.ad, p.neIcin, etiket("Planlı")]), "Yok.", 3);
  } catch (e) { $("ba-hata").textContent = hataMetni(e); }
}
$("c-yenile").addEventListener("click", baglantilarYukle);

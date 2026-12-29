"use strict";
// Yönetim > Modüller (yalnız kullanici.yonet): sunucunun isteğe bağlı parçaları, eklentiler, program modüllerinin durumu.
// Tek eylem Dış API'yi açıp kapatmaktır (api.yonet + tüm firmalar; program ekranıyla aynı kanal). Değerler textContent ile yazılır.
const mTon = (d) => (/^TAMAM/.test(d) ? "iyi" : /^(SÜRÜYOR|ÖNİZLEME|DENEME)/.test(d) ? "dikkat" : "");
const M_DURUM = { TAMAM: "Tamam", "SÜRÜYOR": "Sürüyor", "ÖNİZLEME": "Önizleme", DENEME: "Deneme", PLANLI: "Planlı", "ARŞİVDE": "Arşivde" };
const mDurumAdi = (d) => d.replace(/[A-ZÇĞİÖŞÜ]{4,}/g, (k) => M_DURUM[k] || k);

async function modullerYukle() {
  if (!ben || $("moduller").hidden) return;
  try {
    const d = await api("GET", "/api/moduller");
    $("m-hata").textContent = "";
    gDoldur("m-parcalar", d.parcalar.map((p) => {
      let son = p.nasil || "—";
      if (p.kod === "api" && d.apiDegistirebilir) {
        son = oge("button", p.acik ? "Kapat" : "Aç", "ikincil"); son.type = "button";
        son.addEventListener("click", () => mApi(!p.acik, son));
      }
      return [iHucre(p.ad, p.aciklama), etiket(p.kod === "python" || p.kod === "tarayici" ? (p.acik ? "Hazır" : "Yok") : p.acik ? "Açık" : "Kapalı", p.acik ? "iyi" : ""), son];
    }), "Parça yok.", 3);
    gDoldur("m-eklentiler", d.eklentiler.map((e) => [iHucre(e.ad, e.aciklama), e.surum || "—", etiket(e.gecerli ? "Çalışmıyor" : "Hatalı", e.gecerli ? "" : "kotu")]), "Kurulu eklenti yok.", 3);
    $("m-eklenti-not").hidden = !d.eklentiler.length;
    gDoldur("m-moduller", d.moduller.map((m) => [m.ad, etiket(mDurumAdi(m.durum), mTon(m.durum)), iHucre(m.not)]), "Modül listesi okunamadı.", 3);
  } catch (e) { $("m-hata").textContent = hataMetni(e); }
}
async function mApi(ac, dugme) {
  if (!confirm(ac ? "Dış API açılsın mı?\n\nGeçerli anahtarı olan programlar, izin verilen verileri yalnız okuyabilir. MCP bağlantısı da açılır."
    : "Dış API kapatılsın mı?\n\nBağlı bütün programların erişimi hemen kesilir. Anahtarlar silinmez.")) return;
  dugme.disabled = true;
  try { await rpc("api:ac", ac); await modullerYukle(); } catch (e) { $("m-hata").textContent = hataMetni(e); dugme.disabled = false; }
}
$("m-yenile").addEventListener("click", modullerYukle);

/** Yönetim sayfası > Kayıtlar: sunucunun hata, uyarı ve olay kayıtları. YALNIZ OKUR; kişisel ve gizli değerler silinmiş döner (gunluk.ts). */
import { denetimYaz } from "../denetim.js";
import { gunlukOku, type Seviye } from "../gunluk.js";
import { jsonYanit } from "../http.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import type { Rota } from "../sunucu.js";

const GUNLER = ["1", "7", "30"];
const EN_COK = 500;

export const kayitlarRotasi: Rota = {
  yontem: "GET", desen: "/api/sunucu-kayitlari", izin: "kullanici.yonet",
  async yurut(c) {
    if (!izinVar(c.kimlik!, "sistem.gunluk")) throw new HttpHatasi(403, "izin-yok", "Bu işlem için izniniz yok (sistem.gunluk)");
    const gun = c.sorgu.get("gun") ?? "1", tur = c.sorgu.get("tur") ?? "sorun";
    if (!GUNLER.includes(gun)) throw new HttpHatasi(422, "gecersiz-girdi", "gun 1, 7 ya da 30 olmalı");
    if (tur !== "sorun" && tur !== "tumu") throw new HttpHatasi(422, "gecersiz-girdi", "tur sorun ya da tumu olmalı");
    await denetimYaz(c.db, { kullanici: c.kimlik!.kullaniciAdi, tablo: "sistem", olay: "SUNUCU_GUNLUGU_GORULDU", ip: c.ip });
    const g = await gunlukOku(Number(gun));
    const sayi = (s: Seviye): number => g.kayitlar.reduce((t, k) => t + (k.seviye === s ? k.adet : 0), 0);
    const secili = tur === "sorun" ? g.kayitlar.filter((k) => k.seviye !== "bilgi") : g.kayitlar;
    jsonYanit(c.yanit, 200, {
      bulundu: g.bulundu, enEski: g.enEski, sayilar: { hata: sayi("hata"), uyari: sayi("uyari"), bilgi: sayi("bilgi") },
      kayitlar: secili.slice(0, EN_COK), kesildi: secili.length > EN_COK,
    });
  },
};

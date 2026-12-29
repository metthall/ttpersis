/** Cihaz onayı uçları. Kapı ve kurallar: ../cihaz.ts. `/api/cihaz/*` tanınmayan bilgisayara açıktır (kapı yalnız bunlara izin verir); `/api/cihazlar*` yöneticinindir. */
import { cihazAdi, cihazCerezi, cihazDurumu, cihazKaldir, cihazListesi, cihazOnayla, onayIste, sinirAcikMi, sinirAyarla } from "../cihaz.js";
import { cerezOku, jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

const ajan = (c: Ctx): string => String(c.istek.headers["user-agent"] ?? "");
/** Değişiklik veritabanına yazıldı; kapı şimdi okuyamazsa en geç 30 saniyede okur. */
const kapiyiTazele = (c: Ctx): Promise<void> => c.cihaz.kapi.yenile(c.db).catch(() => {});

async function listeYaz(c: Ctx): Promise<void> {
  const buId = c.cihaz.id;
  jsonYanit(c.yanit, 200, { acik: await sinirAcikMi(c.db), sunucuda: c.cihaz.kendisi, liste: (await cihazListesi(c.db)).map((x) => ({ ...x, bu: x.id === buId })) });
}

export const cihazRotalari: Rota[] = [
  {
    yontem: "GET", desen: "/api/cihaz/durum", oturum: false,
    async yurut(c) {
      const { kapi, kendisi } = c.cihaz, anahtar = cerezOku(c.istek, cihazCerezi.ad);
      if (kapi.gecer(kendisi, c.cihaz.id)) return jsonYanit(c.yanit, 200, { durum: "onayli" });
      const d = await cihazDurumu(c.db, anahtar);
      if (d.durum === "onayli") {
        // Konsoldan onaylandıysa kapı henüz bilmiyordur; sayfa yenilenmeden önce tazelenir.
        await kapi.yenile(c.db);
        if (!kapi.gecer(kendisi, kapi.cihazId(anahtar))) throw new HttpHatasi(503, "tekrar-deneyin");
      }
      jsonYanit(c.yanit, 200, d);
    },
  },
  {
    yontem: "POST", desen: "/api/cihaz/istek", oturum: false,
    async yurut(c) {
      const g = await c.govde(); // yalnız application/json: başka siteden form ile istek açılamaz
      if (c.cihaz.kapi.gecer(c.cihaz.kendisi, c.cihaz.id)) return jsonYanit(c.yanit, 200, { durum: "onayli" });
      const eski = await cihazDurumu(c.db, cerezOku(c.istek, cihazCerezi.ad));
      if (eski.durum !== "yok") return jsonYanit(c.yanit, 200, eski);
      const ad = cihazAdi(g.ad);
      const { anahtar, kod } = await onayIste(c.db, ad, c.ip, ajan(c));
      c.log("uyari", "cihaz onayı istendi", { istekId: c.istekId, ip: c.ip });
      c.yanit.appendHeader("set-cookie", cihazCerezi.yaz(anahtar, c.https));
      jsonYanit(c.yanit, 201, { durum: "bekliyor", kod, ad });
    },
  },
  { yontem: "GET", desen: "/api/cihazlar", izin: "kullanici.yonet", yurut: listeYaz },
  {
    // Gövde: { acik, ad? }. `ad`: açan kişinin tarayıcısı henüz onaylı değilse gerekir; aynı işlemde onaylanır, kişi kilitlenmez.
    yontem: "PUT", desen: "/api/cihazlar/ayar", izin: "kullanici.yonet",
    async yurut(c) {
      const g = await c.govde();
      if (typeof g.acik !== "boolean") throw new HttpHatasi(422, "gecersiz-girdi", "acik: true ya da false olmalı");
      const ekle = g.acik && !c.cihaz.kendisi && c.cihaz.id === null;
      const anahtar = await sinirAyarla(c.db, g.acik, c.kimlik!.kullaniciAdi, c.ip, ekle ? { ad: cihazAdi(g.ad), ajan: ajan(c), oturumId: c.kimlik!.oturumId } : undefined);
      await kapiyiTazele(c);
      if (anahtar) { c.yanit.appendHeader("set-cookie", cihazCerezi.yaz(anahtar, c.https)); c.cihaz.id = c.cihaz.kapi.cihazId(anahtar); }
      await listeYaz(c);
    },
  },
  {
    yontem: "POST", desen: "/api/cihazlar/:id/onayla", izin: "kullanici.yonet",
    async yurut(c) {
      const g = await c.govde();
      await cihazOnayla(c.db, { id: sayiParam(c.params.id) }, c.kimlik!.kullaniciAdi, c.ip, g.ad === undefined ? undefined : cihazAdi(g.ad));
      await kapiyiTazele(c);
      await listeYaz(c);
    },
  },
  {
    // Onaylı cihazı kaldırır ya da bekleyen isteği reddeder. `onay`: kişi kendi bilgisayarını kaldırıyorsa gerekir.
    yontem: "POST", desen: "/api/cihazlar/:id/kaldir", izin: "kullanici.yonet",
    async yurut(c) {
      const id = sayiParam(c.params.id), g = await c.govde();
      if (id === c.cihaz.id && g.onay !== true) throw new HttpHatasi(409, "kendi-cihazi", "Bu, şu an kullandığınız bilgisayar. Kaldırırsanız oturumunuz kapanır.");
      await cihazKaldir(c.db, id, c.kimlik!.kullaniciAdi, c.ip);
      await kapiyiTazele(c);
      await listeYaz(c);
    },
  },
];

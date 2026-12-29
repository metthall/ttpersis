import { HttpHatasi } from "../kimlik.js";
import { jsonYanit } from "../http.js";
import { cikisYap, girisYap, parolaDegistir } from "../kimlik-servisi.js";
import type { Rota } from "../sunucu.js";

const metin = (v: unknown, ad: string): string => {
  if (typeof v !== "string" || !v) throw new HttpHatasi(400, "eksik-alan", `${ad} gerekli`);
  return v;
};

export const kimlikRotalari: Rota[] = [
  {
    yontem: "POST", desen: "/api/oturum", oturum: false,
    async yurut(c) {
      const g = await c.govde();
      const s = await girisYap(c.db, c.ayar, metin(g.kullaniciAdi, "kullaniciAdi"), metin(g.parola, "parola"), c.ip, String(c.istek.headers["user-agent"] ?? ""), c.cihaz.id);
      c.cerezAyarla(s.belirtec, s.mutlakSn);
      // Belirteç gövdede de döner: Electron/istemci uygulamaları Bearer olarak kullanabilir (çerez gerekmez).
      jsonYanit(c.yanit, 200, { belirtec: s.belirtec, csrf: s.csrf, parolaDegistirmeli: s.parolaDegistirmeli });
    },
  },
  {
    yontem: "DELETE", desen: "/api/oturum", parolaGerekmez: true,
    async yurut(c) {
      await cikisYap(c.db, c.kimlik!, c.ip);
      c.cerezAyarla(null);
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "GET", desen: "/api/ben", parolaGerekmez: true,
    async yurut(c) {
      const k = c.kimlik!;
      const rolAd = (await c.db.query<{ ad: string }>("SELECT ad FROM rol WHERE kod = $1", [k.rol])).rows[0]?.ad ?? k.rol;
      jsonYanit(c.yanit, 200, {
        kullaniciId: k.kullaniciId, kullaniciAdi: k.kullaniciAdi, adSoyad: k.adSoyad, rol: k.rol, rolAd,
        izinler: [...k.izinler].sort(), tumFirmalar: k.tumFirmalar, firmalar: [...k.firmalar], parolaDegistirmeli: k.parolaDegistirmeli, csrf: k.csrf,
      });
    },
  },
  {
    yontem: "POST", desen: "/api/ben/parola", parolaGerekmez: true,
    async yurut(c) {
      const g = await c.govde();
      await parolaDegistir(c.db, c.ayar, c.kimlik!, metin(g.eski, "eski"), metin(g.yeni, "yeni"), c.ip);
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
];

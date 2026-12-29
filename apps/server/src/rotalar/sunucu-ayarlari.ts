/**
 * Yönetim sayfası > Ayarlar. Değiştirilebilen: yedek saati, saklama süresi, telafi süresi (`calisma-ayari.ts`); yazmak `yedek.yonet` ister ve denetim izine yazılır.
 * Port, veritabanı, sertifika ve parolalar YALNIZ GÖSTERİLİR (sunucuyu erişilemez yapabilir): parola ve anahtarın değeri de klasör yolu da dönmez, yalnız "tanımlı" yazar.
 */
import { islem } from "@bordro/db-pg";
import { hamYedekAyari, yedekAyari, yedekAyariT, YEDEK_ANAHTARLARI } from "../calisma-ayari.js";
import { denetimYaz } from "../denetim.js";
import { jsonYanit } from "../http.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";

const ORTAM_ADI: Record<string, string> = { production: "Gerçek kullanım", development: "Geliştirme", test: "Test" };

/** Dosyadan gelen ayarlar: [ad, değer]. Buraya parola, anahtar, kullanıcı adı ya da klasör yolu eklenmez. */
export function dosyaAyarlari(env: NodeJS.ProcessEnv = process.env): Array<{ grup: string; satirlar: Array<[string, string]> }> {
  const al = (a: string, v = "") => env[a]?.trim() || v;
  const tanimli = (a: string) => (al(a) ? "Tanımlı" : "Tanımlı değil");
  return [
    { grup: "Sunucu", satirlar: [
      ["Ortam", ORTAM_ADI[al("TT_ENV")] ?? "Belirtilmemiş"],
      ["Dinlenen adres ve port", `${al("TT_HOST", "127.0.0.1")}:${al("TT_PORT", "8443")}`],
      ["HTTPS sertifikası", tanimli("TT_TLS_CERT")],
      ["En düşük istemci sürümü", al("TT_MIN_CLIENT", "Denetlenmiyor")],
    ] },
    { grup: "Veritabanı", satirlar: [
      ["Adres", `${al("TT_DB_HOST", "127.0.0.1")}:${al("TT_DB_PORT", "5432")}`],
      ["Veritabanı adı", al("TT_DB_NAME", "—")],
      ["Parola", tanimli("TT_DB_PASSWORD")],
      ["Salt okunur rol (Database ekranı, Dış API)", al("TT_DB_READONLY_USER") && al("TT_DB_READONLY_PASSWORD") ? "Tanımlı" : "Tanımlı değil"],
    ] },
    { grup: "Yedek ve bağlantılar", satirlar: [
      ["Yedek klasörü", tanimli("TT_BACKUP_DIR")],
      ["Yedek parolası", tanimli("TT_BACKUP_PASSWORD")],
      ["Google gizli anahtarı (dosyada)", tanimli("TT_GOOGLE_CLIENT_SECRET")],
      ["Yapay zekâ API anahtarı (dosyada)", tanimli("TT_ANTHROPIC_API_KEY")],
      ["Claude üyelik belirteci (dosyada)", tanimli("TT_CLAUDE_OAUTH_TOKEN")],
    ] },
  ];
}

async function yanitla(c: Ctx): Promise<void> {
  const { saat, saklaGun, telafiSaat } = await yedekAyari(c.db);
  jsonYanit(c.yanit, 200, {
    degistirebilir: izinVar(c.kimlik!, "yedek.yonet"),
    yedekAcik: Boolean(process.env.TT_BACKUP_DIR?.trim() && process.env.TT_BACKUP_PASSWORD && process.env.TT_YEDEK_ZAMANLAYICI !== "0"),
    yedek: { "backup.time": saat, "backup.keep_local_days": saklaGun, "backup.catchup_hours": telafiSaat },
    dosya: dosyaAyarlari(),
  });
}

export const sunucuAyarRotalari: Rota[] = [
  { yontem: "GET", desen: "/api/sunucu-ayarlari", izin: "kullanici.yonet", yurut: yanitla },
  {
    yontem: "PUT", desen: "/api/sunucu-ayarlari", izin: "kullanici.yonet",
    async yurut(c) {
      if (!izinVar(c.kimlik!, "yedek.yonet")) throw new HttpHatasi(403, "izin-yok", "Yedek ayarlarını değiştirme izniniz yok");
      const s = yedekAyariT.safeParse(await c.govde());
      if (!s.success) throw new HttpHatasi(422, "gecersiz-girdi", s.error.issues[0]?.message ?? "Geçersiz girdi");
      await islem(c.db, async (q) => {
        await q.query("SELECT pg_advisory_xact_lock(hashtext('ayar.backup'))");
        const ham = await hamYedekAyari(q), eski: Record<string, string | null> = {}, yeni: Record<string, string | null> = {};
        for (const a of YEDEK_ANAHTARLARI) {
          const v = s.data[a];
          if (v === undefined) continue;
          const once = ham.get(a) ?? null, sonra = v === null ? null : String(v);
          if (once === sonra) continue;
          if (sonra === null) await q.query("DELETE FROM ayar WHERE anahtar = $1", [a]);
          else await q.query("INSERT INTO ayar (anahtar, deger) VALUES ($1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [a, sonra]);
          eski[a] = once; yeni[a] = sonra;
        }
        if (Object.keys(yeni).length) await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "ayar", islem: "GÜNCELLE", olay: "SUNUCU_AYARI_DEGISTI", eski, yeni, ip: c.ip });
      });
      await yanitla(c);
    },
  },
];

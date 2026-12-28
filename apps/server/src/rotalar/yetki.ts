/**
 * Yetki yönetimi uçları (izin: yetki.yonet; salt okuma kullanici.yonet da görebilir).
 * İzin grupları (verir / yasaklar), rol = gruplar, kullanıcıya ek gruplar, etkin izin + neden, iki grubu karşılaştırma.
 * Her değişiklik denetim izine yazılır; sistemde etkin yönetim yetkisi olan en az bir kullanıcı kalmıyorsa değişiklik REDDEDİLİR (409).
 * Açık oturumlara hemen yansır: izinler her istekte veritabanından çözülür (oturumda saklanmaz).
 */
import { islem, type Istemci, type Sorgulayici } from "@bordro/db-pg";
import { denetimYaz } from "../denetim.js";
import { jsonYanit, sayiParam } from "../http.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import type { Ctx, Rota } from "../sunucu.js";
import { KATALOG, KATALOG_KODLARI, katalogAgaci } from "../yetki/katalog.js";
import { etkinIzinleri } from "../yetki/servis.js";

const YONETIM_IZINLERI = ["kullanici.yonet", "yetki.yonet"] as const;
type Durum = "ver" | "yasakla";

function yetkiGerek(c: Ctx, yazma: boolean): void {
  const k = c.kimlik!;
  if (!(yazma ? izinVar(k, "yetki.yonet") : izinVar(k, "yetki.yonet") || izinVar(k, "kullanici.yonet"))) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${yazma ? "yetki.yonet" : "kullanici.yonet"})`);
}

/** Etkin yönetim yetkisi (kullanici.yonet + yetki.yonet) olan aktif kullanıcı sayısı; işlem içinde çağrılır. */
export async function yonetimYetkiliSayisi(q: Sorgulayici): Promise<number> {
  const aktifler = (await q.query<{ id: number }>("SELECT id FROM kullanici WHERE aktif")).rows;
  let n = 0;
  for (const u of aktifler) {
    const e = await etkinIzinleri(q, u.id);
    if (YONETIM_IZINLERI.every((i) => e.get(i)?.acik)) n++;
  }
  return n;
}
export async function sonYoneticiKorumasi(q: Sorgulayici): Promise<void> {
  if ((await yonetimYetkiliSayisi(q)) < 1) throw new HttpHatasi(409, "son-yonetici", "Bu değişiklik sonrası etkin yönetim yetkisi (kullanıcı + yetki yönetimi) olan hiçbir kullanıcı kalmıyor; değişiklik reddedildi");
}

function izinHaritasi(v: unknown): Array<[string, Durum]> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new HttpHatasi(422, "gecersiz-girdi", "izinler { kod: 'ver' | 'yasakla' } biçiminde olmalı (belirtmez = anahtar yok)");
  const sonuc: Array<[string, Durum]> = [];
  for (const [kod, d] of Object.entries(v)) {
    if (!KATALOG_KODLARI.has(kod)) throw new HttpHatasi(422, "bilinmeyen-izin", `Katalogda olmayan izin: ${kod}`);
    if (d !== "ver" && d !== "yasakla") throw new HttpHatasi(422, "gecersiz-girdi", `${kod}: durum 'ver' ya da 'yasakla' olmalı`);
    sonuc.push([kod, d]);
  }
  return sonuc;
}
const uyarilar = (liste: Array<[string, Durum]>): string[] => {
  const ver = new Set(liste.filter(([, d]) => d === "ver").map(([k]) => k));
  return KATALOG.filter((m) => m.gerektirir && ver.has(m.kod) && !ver.has(m.gerektirir)).map((m) => `"${m.ad}" verildi ama "${m.gerektirir}" (görme) bu grupta verilmedi; başka bir grup görmeyi vermezse değiştirme geçersiz sayılır`);
};

const kodUret = (ad: string): string => "g_" + ad.toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
const metin = (v: unknown, ad: string, en: number): string => {
  if (typeof v !== "string" || !v.trim() || v.length > en) throw new HttpHatasi(422, "gecersiz-girdi", `${ad} gerekli (en çok ${en} karakter)`);
  return v.trim();
};

interface GrupSatiri { id: number; kod: string; ad: string; aciklama: string | null; sistem: boolean }
async function grupIzinleri(q: Sorgulayici, grupId: number): Promise<Record<string, Durum>> {
  return Object.fromEntries((await q.query<{ izin_kod: string; durum: Durum }>("SELECT izin_kod, durum FROM izin_grubu_izin WHERE grup_id = $1 ORDER BY izin_kod", [grupId])).rows.map((r) => [r.izin_kod, r.durum]));
}
async function grupGetir(q: Sorgulayici, id: number): Promise<GrupSatiri> {
  const g = (await q.query<GrupSatiri>("SELECT id, kod, ad, aciklama, sistem FROM izin_grubu WHERE id = $1", [id])).rows[0];
  if (!g) throw new HttpHatasi(404, "bulunamadi", "İzin grubu bulunamadı");
  return g;
}
async function izinleriYaz(q: Istemci, grupId: number, liste: Array<[string, Durum]>): Promise<void> {
  await q.query("DELETE FROM izin_grubu_izin WHERE grup_id = $1", [grupId]);
  for (const [kod, durum] of liste) await q.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,$2,$3)", [grupId, kod, durum]);
}
async function oturumlariDusur(q: Sorgulayici): Promise<void> { void q; /* izinler her istekte çözülür; oturum düşürmek gerekmez */ }

export const yetkiRotalari: Rota[] = [
  { yontem: "GET", desen: "/api/yetki/katalog", async yurut(c) { yetkiGerek(c, false); jsonYanit(c.yanit, 200, { agac: katalogAgaci() }); } },

  {
    yontem: "GET", desen: "/api/izin-gruplari",
    async yurut(c) {
      yetkiGerek(c, false);
      const gruplar = (await c.db.query<GrupSatiri>("SELECT id, kod, ad, aciklama, sistem FROM izin_grubu ORDER BY sistem DESC, ad")).rows;
      const izinler = (await c.db.query<{ grup_id: number; izin_kod: string; durum: Durum }>("SELECT grup_id, izin_kod, durum FROM izin_grubu_izin")).rows;
      const roller = (await c.db.query<{ grup_id: number; rol_kod: string }>("SELECT grup_id, rol_kod FROM rol_grup")).rows;
      const kisiler = (await c.db.query<{ grup_id: number; n: number }>("SELECT grup_id, count(*)::int AS n FROM kullanici_grup GROUP BY grup_id")).rows;
      jsonYanit(c.yanit, 200, { gruplar: gruplar.map((g) => ({
        ...g, izinler: Object.fromEntries(izinler.filter((i) => i.grup_id === g.id).map((i) => [i.izin_kod, i.durum])),
        roller: roller.filter((r) => r.grup_id === g.id).map((r) => r.rol_kod), kisiSayisi: kisiler.find((k) => k.grup_id === g.id)?.n ?? 0,
      })) });
    },
  },
  {
    yontem: "POST", desen: "/api/izin-gruplari",
    async yurut(c) {
      yetkiGerek(c, true);
      const g = await c.govde();
      const ad = metin(g.ad, "Grup adı", 80);
      const liste = izinHaritasi(g.izinler ?? {});
      const id = await islem(c.db, async (q) => {
        let kod = kodUret(ad); if (kod.length < 4) kod = `g_grup_${Date.now() % 100000}`;
        for (let i = 2; (await q.query("SELECT 1 FROM izin_grubu WHERE kod = $1", [kod])).rowCount; i++) kod = `${kodUret(ad)}_${i}`;
        const yeni = (await q.query<{ id: number }>("INSERT INTO izin_grubu (kod, ad, aciklama) VALUES ($1,$2,$3) RETURNING id", [kod, ad, typeof g.aciklama === "string" ? g.aciklama.slice(0, 300) : null])).rows[0]!.id;
        await izinleriYaz(q, yeni, liste);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "izin_grubu", kayitId: yeni, islem: "EKLE", olay: "YETKI_GRUBU_DEGISTI", yeni: { kod, ad, izinler: Object.fromEntries(liste) }, ip: c.ip });
        await sonYoneticiKorumasi(q);
        return yeni;
      });
      jsonYanit(c.yanit, 201, { id, uyarilar: uyarilar(liste) });
    },
  },
  {
    yontem: "PUT", desen: "/api/izin-gruplari/:id",
    async yurut(c) {
      yetkiGerek(c, true);
      const id = sayiParam(c.params.id);
      const g = await c.govde();
      const liste = g.izinler === undefined ? null : izinHaritasi(g.izinler);
      await islem(c.db, async (q) => {
        const eski = await grupGetir(q, id);
        if (eski.sistem) throw new HttpHatasi(403, "sistem-grubu", "Sistem grubu arayüzden değiştirilemez");
        const eskiIzin = await grupIzinleri(q, id);
        const ad = g.ad === undefined ? eski.ad : metin(g.ad, "Grup adı", 80);
        await q.query("UPDATE izin_grubu SET ad = $2, aciklama = $3, guncelleme = now() WHERE id = $1", [id, ad, g.aciklama === undefined ? eski.aciklama : (typeof g.aciklama === "string" ? g.aciklama.slice(0, 300) : null)]);
        if (liste) await izinleriYaz(q, id, liste);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "izin_grubu", kayitId: id, islem: "GÜNCELLE", olay: "YETKI_GRUBU_DEGISTI", eski: { ad: eski.ad, izinler: eskiIzin }, yeni: { ad, izinler: liste ? Object.fromEntries(liste) : eskiIzin }, ip: c.ip });
        await sonYoneticiKorumasi(q);
        await oturumlariDusur(q);
      });
      jsonYanit(c.yanit, 200, { uyarilar: liste ? uyarilar(liste) : [] });
    },
  },
  {
    yontem: "DELETE", desen: "/api/izin-gruplari/:id",
    async yurut(c) {
      yetkiGerek(c, true);
      const id = sayiParam(c.params.id);
      await islem(c.db, async (q) => {
        const eski = await grupGetir(q, id);
        if (eski.sistem) throw new HttpHatasi(403, "sistem-grubu", "Sistem grubu silinemez");
        const kullanim = Number((await q.query<{ n: string }>("SELECT (SELECT count(*) FROM rol_grup WHERE grup_id=$1) + (SELECT count(*) FROM kullanici_grup WHERE grup_id=$1) AS n", [id])).rows[0]!.n);
        if (kullanim > 0) throw new HttpHatasi(409, "grup-kullanimda", "Grup bir role ya da kullanıcıya bağlı; önce bağlantıları kaldırın");
        const eskiIzin = await grupIzinleri(q, id);
        await q.query("DELETE FROM izin_grubu WHERE id = $1", [id]);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "izin_grubu", kayitId: id, islem: "SİL", olay: "YETKI_GRUBU_DEGISTI", eski: { kod: eski.kod, ad: eski.ad, izinler: eskiIzin }, ip: c.ip });
      });
      jsonYanit(c.yanit, 200, { silindi: true });
    },
  },

  // Roller: rol = bir veya daha çok grup
  {
    yontem: "GET", desen: "/api/roller-gruplu",
    async yurut(c) {
      yetkiGerek(c, false);
      const roller = (await c.db.query<{ kod: string; ad: string; aciklama: string | null; sistem: boolean; hazir: boolean; eski: boolean; kullanici_sayisi: number }>(
        `SELECT r.kod, r.ad, r.aciklama, r.sistem, r.kod LIKE 'HAZIR\\_%' AS hazir, r.kod IN ('BORDRO_SORUMLUSU','MUHASEBE','HUKUK','GORUNTULEYICI','FIRMA_GORUNTULEYICI') AS eski, (SELECT count(*)::int FROM kullanici k WHERE k.rol_kod = r.kod) AS kullanici_sayisi
           FROM rol r ORDER BY CASE r.kod WHEN 'YONETICI' THEN 0 ELSE 1 END, (r.kod LIKE 'HAZIR\\_%') DESC, r.ad`)).rows;
      const rg = (await c.db.query<{ rol_kod: string; grup_id: number }>("SELECT rol_kod, grup_id FROM rol_grup")).rows;
      jsonYanit(c.yanit, 200, { roller: roller.map((r) => ({ ...r, gruplar: rg.filter((x) => x.rol_kod === r.kod).map((x) => x.grup_id) })) });
    },
  },
  {
    yontem: "POST", desen: "/api/roller",
    async yurut(c) {
      yetkiGerek(c, true);
      const g = await c.govde();
      const kod = metin(g.kod, "Rol kodu", 40).toUpperCase();
      if (!/^[A-Z0-9_]{2,40}$/.test(kod)) throw new HttpHatasi(422, "gecersiz-girdi", "Rol kodu A-Z, 0-9 ve _ olabilir");
      const ad = metin(g.ad, "Rol adı", 80);
      const gruplar = grupDizisi(g.gruplar);
      await islem(c.db, async (q) => {
        if ((await q.query("SELECT 1 FROM rol WHERE kod = $1", [kod])).rowCount) throw new HttpHatasi(409, "rol-var", "Bu rol kodu kullanılıyor");
        await q.query("INSERT INTO rol (kod, ad, sistem) VALUES ($1,$2,FALSE)", [kod, ad]);
        await rolGruplariniYaz(q, kod, gruplar);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "rol", olay: "YETKI_ROLU_DEGISTI", islem: "EKLE", yeni: { kod, ad, gruplar }, ip: c.ip });
        await sonYoneticiKorumasi(q);
      });
      jsonYanit(c.yanit, 201, { kod });
    },
  },
  {
    yontem: "PUT", desen: "/api/roller/:kod",
    async yurut(c) {
      yetkiGerek(c, true);
      const kod = String(c.params.kod);
      const g = await c.govde();
      await islem(c.db, async (q) => {
        const eski = (await q.query<{ kod: string; ad: string }>("SELECT kod, ad FROM rol WHERE kod = $1", [kod])).rows[0];
        if (!eski) throw new HttpHatasi(404, "bulunamadi", "Rol bulunamadı");
        if (kod === "YONETICI") throw new HttpHatasi(403, "sistem-rolu", "YONETICI rolü değiştirilemez");
        const eskiGruplar = (await q.query<{ grup_id: number }>("SELECT grup_id FROM rol_grup WHERE rol_kod = $1 ORDER BY 1", [kod])).rows.map((x) => x.grup_id);
        const ad = g.ad === undefined ? eski.ad : metin(g.ad, "Rol adı", 80);
        const gruplar = g.gruplar === undefined ? eskiGruplar : grupDizisi(g.gruplar);
        await q.query("UPDATE rol SET ad = $2 WHERE kod = $1", [kod, ad]);
        await rolGruplariniYaz(q, kod, gruplar);
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "rol", olay: "YETKI_ROLU_DEGISTI", islem: "GÜNCELLE", eski: { kod, ad: eski.ad, gruplar: eskiGruplar }, yeni: { kod, ad, gruplar }, ip: c.ip });
        await sonYoneticiKorumasi(q);
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },

  // Kişiye özel ek gruplar
  {
    yontem: "GET", desen: "/api/kullanicilar/:id/gruplar",
    async yurut(c) {
      yetkiGerek(c, false);
      const r = await c.db.query<{ grup_id: number }>("SELECT grup_id FROM kullanici_grup WHERE kullanici_id = $1 ORDER BY 1", [sayiParam(c.params.id)]);
      jsonYanit(c.yanit, 200, { gruplar: r.rows.map((x) => x.grup_id) });
    },
  },
  {
    yontem: "PUT", desen: "/api/kullanicilar/:id/gruplar",
    async yurut(c) {
      yetkiGerek(c, true);
      const id = sayiParam(c.params.id);
      const gruplar = grupDizisi((await c.govde()).gruplar);
      await islem(c.db, async (q) => {
        if (!(await q.query("SELECT 1 FROM kullanici WHERE id = $1", [id])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Kullanıcı bulunamadı");
        const eski = (await q.query<{ grup_id: number }>("SELECT grup_id FROM kullanici_grup WHERE kullanici_id = $1 ORDER BY 1", [id])).rows.map((x) => x.grup_id);
        await q.query("DELETE FROM kullanici_grup WHERE kullanici_id = $1", [id]);
        for (const gid of gruplar) {
          await grupGetir(q, gid);
          await q.query("INSERT INTO kullanici_grup (kullanici_id, grup_id, yapan) VALUES ($1,$2,$3)", [id, gid, c.kimlik!.kullaniciAdi]);
        }
        await denetimYaz(q, { kullanici: c.kimlik!.kullaniciAdi, tablo: "kullanici", kayitId: id, islem: "GÜNCELLE", olay: "YETKI_KISIYE_OZEL_DEGISTI", eski: { gruplar: eski }, yeni: { gruplar }, ip: c.ip });
        await sonYoneticiKorumasi(q);
      });
      jsonYanit(c.yanit, 200, { tamam: true });
    },
  },
  {
    yontem: "GET", desen: "/api/kullanicilar/:id/etkin-izinler",
    async yurut(c) {
      yetkiGerek(c, false);
      const id = sayiParam(c.params.id);
      if (!(await c.db.query("SELECT 1 FROM kullanici WHERE id = $1", [id])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Kullanıcı bulunamadı");
      const e = await etkinIzinleri(c.db, id);
      jsonYanit(c.yanit, 200, { izinler: KATALOG.filter((m) => e.has(m.kod)).map((m) => ({ kod: m.kod, ad: m.ad, modul: m.modul, ekran: m.ekran, ...e.get(m.kod)! })) });
    },
  },
  {
    yontem: "GET", desen: "/api/yetki/karsilastir",
    async yurut(c) {
      yetkiGerek(c, false);
      const a = sayiParam(c.sorgu.get("a") ?? ""), b = sayiParam(c.sorgu.get("b") ?? "");
      const [ga, gb] = [await grupGetir(c.db, a), await grupGetir(c.db, b)];
      const [ia, ib] = [await grupIzinleri(c.db, a), await grupIzinleri(c.db, b)];
      const fark = KATALOG.filter((m) => (ia[m.kod] ?? null) !== (ib[m.kod] ?? null)).map((m) => ({ kod: m.kod, ad: m.ad, modul: m.modul, ekran: m.ekran, a: ia[m.kod] ?? null, b: ib[m.kod] ?? null }));
      jsonYanit(c.yanit, 200, { a: { id: ga.id, ad: ga.ad }, b: { id: gb.id, ad: gb.ad }, fark });
    },
  },
];

function grupDizisi(v: unknown): number[] {
  if (!Array.isArray(v) || v.some((x) => !Number.isSafeInteger(x))) throw new HttpHatasi(422, "gecersiz-girdi", "gruplar tam sayı dizisi olmalı");
  return [...new Set(v as number[])];
}
async function rolGruplariniYaz(q: Istemci, kod: string, gruplar: number[]): Promise<void> {
  await q.query("DELETE FROM rol_grup WHERE rol_kod = $1", [kod]);
  for (const gid of gruplar) {
    await grupGetir(q, gid);
    await q.query("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ($1,$2)", [kod, gid]);
  }
}

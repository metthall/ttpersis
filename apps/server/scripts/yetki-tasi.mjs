// Mevcut sunucu veritabanındaki kullanıcı, rol, yetki grubu ve firma yetkilerini YENİ taşınmış veritabanına aktarır (hesaplar yeniden açılmasın).
// Kurallar:
//  • Firma eşleştirme: VKN iki tarafta da varsa VKN eşitliği; yoksa firma kodu eşitliği. Kodu aynı ama VKN'leri farklı olan firma EŞLEŞMEZ (listelenir).
//  • Eşleşmeyen firma için hiçbir yetki verilmez; hangi firmaların kaç kullanıcıda kaldığı ekrana yazılır. "Tüm firmalar" yetkisi olanlar aynen kalır.
//  • Hazır (sistem) rol/gruplar yeni veritabanında zaten vardır, değişmez. Özel roller, özel gruplar ve hazır grupların (sistem olmayan) izin listesi kaynaktan alınır.
//  • Parola özetleri aynen taşınır (kimsenin parolası değişmez, ekrana yazılmaz). Açık oturumlar taşınmaz: herkes yeniden giriş yapar. Hatalı giriş sayacı sıfırlanır.
//  • "katalog_geri_doldur*" işaretleri de taşınır (yoksa sunucu ilk açılışta bilerek kaldırılmış izinleri geri doldururdu).
//  • Tek işlem: hata olursa hedefte hiçbir şey değişmez.
import pg from "pg";

export async function yetkiTasi(kaynakCfg, hedefCfg) {
  const k = new pg.Client({ ...kaynakCfg, connectionTimeoutMillis: 10_000 });
  const h = new pg.Client({ ...hedefCfg, connectionTimeoutMillis: 10_000 });
  await k.connect(); await h.connect();
  const S = (c, q, p = []) => c.query(q, p).then((r) => r.rows);
  const ozet = { kullanici: 0, rol: 0, grup: 0, firmaEslesen: 0, firmaEslesmeyen: [], yetkisizKalanKullanici: 0, kullaniciFirmaYetkisi: 0, kullaniciFirmaAtlanan: 0 };
  try {
    await h.query("BEGIN");
    if (Number((await S(h, "SELECT count(*)::int n FROM kullanici"))[0].n) > 0) throw new Error("Hedef veritabanında kullanıcı var; üzerine yazılmaz.");

    // firma eşleşmesi
    const kf = await S(k, "SELECT id, kod, unvan, vergi_no FROM firma");
    const hf = await S(h, "SELECT id, kod, vergi_no FROM firma");
    const norm = (v) => (v == null ? "" : String(v).replace(/\s+/g, ""));
    const firmaEs = new Map();   // kaynak firma id → hedef firma id
    for (const f of kf) {
      let bul = norm(f.vergi_no) ? hf.find((x) => norm(x.vergi_no) === norm(f.vergi_no)) : undefined;
      if (!bul) bul = hf.find((x) => x.kod === f.kod && (!norm(x.vergi_no) || !norm(f.vergi_no)));
      if (bul) firmaEs.set(String(f.id), bul.id);
    }
    ozet.firmaEslesen = firmaEs.size;

    // roller (yalnız hedefte olmayanlar) + gruplar
    const hRol = new Set((await S(h, "SELECT kod FROM rol")).map((r) => r.kod));
    for (const r of await S(k, "SELECT kod, ad, sistem, aciklama FROM rol ORDER BY kod")) {
      if (hRol.has(r.kod)) continue;
      await h.query("INSERT INTO rol (kod, ad, sistem, aciklama) VALUES ($1,$2,$3,$4)", [r.kod, r.ad, r.sistem, r.aciklama]); hRol.add(r.kod); ozet.rol++;
    }
    const grupEs = new Map();   // kaynak grup id → hedef grup id
    const hGrup = new Map((await S(h, "SELECT id, kod, sistem FROM izin_grubu")).map((g) => [g.kod, g]));
    const hIzin = new Set((await S(h, "SELECT kod FROM izin")).map((r) => r.kod));
    for (const g of await S(k, "SELECT id, kod, ad, aciklama, sistem FROM izin_grubu ORDER BY id")) {
      const var_ = hGrup.get(g.kod);
      let hid;
      if (var_) { hid = var_.id; if (var_.sistem || g.sistem) { grupEs.set(String(g.id), hid); continue; } }
      else { hid = (await S(h, "INSERT INTO izin_grubu (kod, ad, aciklama, sistem) VALUES ($1,$2,$3,FALSE) RETURNING id", [g.kod, g.ad, g.aciklama]))[0].id; ozet.grup++; }
      grupEs.set(String(g.id), hid);
      await h.query("DELETE FROM izin_grubu_izin WHERE grup_id = $1", [hid]);
      for (const z of await S(k, "SELECT izin_kod, durum FROM izin_grubu_izin WHERE grup_id = $1", [g.id]))
        if (hIzin.has(z.izin_kod)) await h.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,$2,$3)", [hid, z.izin_kod, z.durum]);
    }
    for (const rg of await S(k, "SELECT rol_kod, grup_id FROM rol_grup")) {
      const hid = grupEs.get(String(rg.grup_id));
      if (hid && hRol.has(rg.rol_kod)) await h.query("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [rg.rol_kod, hid]);
    }

    // kullanıcılar
    const kullEs = new Map();
    const kullFirmaSay = new Map();
    for (const u of await S(k, "SELECT * FROM kullanici ORDER BY id")) {
      if (!hRol.has(u.rol_kod)) throw new Error(`Rol bulunamadı: ${u.rol_kod}`);
      const id = (await S(h, `INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, rol_kod, tum_firmalar, aktif, parola_degistirmeli, basarisiz_deneme, kilit_bitis, son_giris, olusturma, guncelleme, surum)
        VALUES ($1,$2,$3,$4,$5,$6,$7,0,NULL,$8,$9,$10,$11) RETURNING id`,
        [u.kullanici_adi, u.ad_soyad, u.parola_ozeti, u.rol_kod, u.tum_firmalar, u.aktif, u.parola_degistirmeli, u.son_giris, u.olusturma, u.guncelleme, u.surum]))[0].id;
      kullEs.set(String(u.id), { id, tum: u.tum_firmalar });
      ozet.kullanici++;
    }
    for (const ug of await S(k, "SELECT kullanici_id, grup_id, yapan, zaman FROM kullanici_grup")) {
      const u = kullEs.get(String(ug.kullanici_id)), g = grupEs.get(String(ug.grup_id));
      if (u && g) await h.query("INSERT INTO kullanici_grup (kullanici_id, grup_id, yapan, zaman) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [u.id, g, ug.yapan, ug.zaman]);
    }
    const verilen = new Map();   // hedef kullanıcı → verilen firma sayısı
    const atlanan = new Map();   // kaynak firma id → kaç kullanıcıda atlandı
    for (const kf2 of await S(k, "SELECT kullanici_id, firma_id FROM kullanici_firma")) {
      const u = kullEs.get(String(kf2.kullanici_id)); if (!u) continue;
      const hedefFirma = firmaEs.get(String(kf2.firma_id));
      if (hedefFirma === undefined) { atlanan.set(String(kf2.firma_id), (atlanan.get(String(kf2.firma_id)) ?? 0) + 1); ozet.kullaniciFirmaAtlanan++; continue; }
      await h.query("INSERT INTO kullanici_firma (kullanici_id, firma_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [u.id, hedefFirma]);
      verilen.set(u.id, (verilen.get(u.id) ?? 0) + 1); ozet.kullaniciFirmaYetkisi++;
    }
    ozet.yetkisizKalanKullanici = [...kullEs.values()].filter((u) => !u.tum && !verilen.get(u.id)).length;
    for (const f of kf) if (!firmaEs.has(String(f.id))) ozet.firmaEslesmeyen.push({ kod: f.kod, unvan: f.unvan, kullanici: atlanan.get(String(f.id)) ?? 0 });

    // katalog geri doldurma işaretleri
    for (const a of await S(k, "SELECT anahtar, deger FROM ayar WHERE anahtar LIKE 'katalog_geri_doldur%'"))
      await h.query("INSERT INTO ayar (anahtar, deger) VALUES ($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [a.anahtar, a.deger]);
    await h.query("COMMIT");
    return ozet;
  } catch (e) { try { await h.query("ROLLBACK"); } catch { /* bağlantı kopmuş */ } throw e; }
  finally { await k.end().catch(() => undefined); await h.end().catch(() => undefined); }
}

/** Kaynak veritabanında taşınacak kullanıcı var mı? (şema yoksa ya da boşsa 0) */
export async function kaynakKullaniciSayisi(cfg) {
  const k = new pg.Client({ ...cfg, connectionTimeoutMillis: 10_000 });
  await k.connect();
  try {
    if (!(await k.query("SELECT to_regclass('public.kullanici') AS t")).rows[0].t) return 0;
    return Number((await k.query("SELECT count(*)::int AS n FROM kullanici")).rows[0].n);
  } catch { return 0; } finally { await k.end().catch(() => undefined); }
}

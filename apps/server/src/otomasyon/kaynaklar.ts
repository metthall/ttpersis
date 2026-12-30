/** "Veri getir" adımları: her gelen kayıt için modülün kayıtlarını okur. Hepsi akışın kimliğinin yetkisi ve firmalarıyla sınırlıdır; hiçbiri yazmaz. */
import { ayEkle, BAGLANTI_ISLEMLERI, baglantiIslemi, donemEkle, gunEkle, PERSONEL_ALANLARI, type Alan, type AlanTipi, type Oge } from "@bordro/db/akis";
import { hedefTanimi, type BelgeDenetimi, type BelgeHedef, type GelenBelge } from "@bordro/db/belge-okuyucu";
import type { FirmaAyOzeti, MesaiAyi, MutabakatOzeti, NormKadroOzeti, RaporTablosu, TaseronOzeti } from "@bordro/db/tipler";
import type { KayitliSorgu, ModelSonucu } from "@bordro/db/veri-modeli";
import { alanAdi } from "../baglanti/kayit.js";
import { baglantidanOku } from "../baglanti/otomasyon.js";
import { adiGizle } from "../belge-oku/gelen.js";
import { HttpHatasi } from "../kimlik.js";
import type { KontrolSonucu } from "../rpc/sistem.js";
import { bordroSatirlari, gorevler, kisiler, sgkRaporlari } from "./olaylar.js";
import { evet, firmaKapsami, firmaListesi, gerek, kanal, ogeYap, sayi, tl, type Ortam } from "./ortak.js";

type Ayar = Record<string, unknown>;
type Kaynak = (o: Ortam, a: Ayar, oge: Oge) => Promise<Oge[]>;
const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);
const T = (s: string) => `to_char(${s}, 'YYYY-MM-DD')`;
const F = (alan: string) => `($1::bigint[] IS NULL OR ${alan} = ANY($1))`;
const CALISAN = "(p.isten_cikis IS NULL OR p.isten_cikis >= $2::date)";

/** Ay ayarı: "bu", "gecen", "kayit" (kayıttaki dönem) ya da "YYYY-AA". */
export function donemCoz(o: Ortam, ayar: unknown, oge: Oge): string {
  const bu = o.bugun.slice(0, 7), v = ayar === "gecen" ? donemEkle(bu, -1) : ayar === "kayit" ? String(oge.donem ?? oge.kesintiDonemi ?? "") : !ayar || ayar === "bu" ? bu : String(ayar);
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) throw hata422(ayar === "kayit" ? "Kayıtta dönem (YYYY-AA) yok" : `Dönem geçersiz: ${v}`);
  return v;
}
const ayinAraligi = (donem: string): [string, string] => [`${donem}-01`, gunEkle(ayEkle(`${donem}-01`, 1), -1)];
export function personelNo(oge: Oge): number {
  const p = Number(oge.personelId);
  if (!Number.isSafeInteger(p) || p <= 0) throw hata422("Kayıtta personel yok");
  return p;
}
const kimin = (a: Ayar, oge: Oge): number | null => (a.kimin === "hepsi" ? null : personelNo(oge));
/** Kişi başına satırları kişi alanlarıyla birleştirir. */
async function kisiyle<S extends { personel_id: string | number }>(o: Ortam, satirlar: S[], ek: (s: S, i: number) => Oge): Promise<Oge[]> {
  if (!satirlar.length) return [];
  const m = await kisiler(o.c.db, "p.id = ANY($1)", [[...new Set(satirlar.map((s) => Number(s.personel_id)))]], o.bugun, o.c.kimlik!);
  return satirlar.flatMap((s, i) => { const p = m.get(Number(s.personel_id)); return p ? [{ ...p, ...ek(s, i) }] : []; });
}

/** Akış kaydına yazılabilen belge alanları; listede olmayan (sağlık, aile, iletişim, banka, serbest yazı) hiç verilmez. */
const ACIK_BELGE_ALANI = /^(_sicil|_adSoyad|sicil|sicil_no|ad|soyad|firma|sube|lokasyon|lokasyonAdi|magaza|departman|gorev|tarih|baslangic|bitis|isbasi|donem|odeme_donemi|kesinti_donemi|ise_giris|isten_cikis|giris|cikis|izinTuru|izinTipi|tur|kullanim|kalem|tutar|toplam_borc|aylik_tutar|fm_tutar|ucret|kota|oran|gun|sayi|miktar|fm1_saat|fm2_saat|prim_gunu|m2|norm_kadro|kod|tip|grup|belgeNo|saticiKodu|satici)$/;

async function belgeSatirlari(o: Ortam, id: number): Promise<Oge[]> {
  const d = await kanal<BelgeDenetimi>(o.c, "belgeoku:denetle", id, o.akisFirma, {}), k = o.c.kimlik!;
  const b = (await o.c.db.query<{ dosya_adi: string; hedef: BelgeHedef | null }>("SELECT g.dosya_adi, s.hedef FROM belge_gelen g LEFT JOIN belge_okuma_sablonu s ON s.id = g.sablon_id WHERE g.id = $1", [id])).rows[0]!;
  const kart = (await o.c.db.query<{ id: string; tc: string; firma: string }>(`SELECT p.id, p.tc_kimlik_no AS tc, f.kod AS firma FROM personel p JOIN firma f ON f.id = p.firma_id
    WHERE p.tc_kimlik_no = ANY($1) AND ${F("p.firma_id").replace(/\$1/g, "$2")} ORDER BY p.isten_cikis IS NULL DESC, p.ise_giris DESC`, [[...new Set(d.satirlar.map((x) => x.tc).filter(Boolean))], o.akisFirma !== null ? [o.akisFirma] : k.tumFirmalar ? null : [...k.firmalar]])).rows;
  const no = d.satirlar.map((x) => { const l = kart.filter((p) => p.tc === x.tc); return Number((x.firma ? l.find((p) => p.firma === x.firma) : l[0])?.id ?? 0); });
  const m = await kisiler(o.c.db, "p.id = ANY($1)", [no.filter(Boolean)], o.bugun, k), alanAdlari = new Map(d.alanlar.map((x) => [x.alan, x.ad]));
  const tarih = (x?: string) => { const t = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(x ?? ""); return t ? `${t[3]}-${t[2]}-${t[1]}` : null; };
  const tutar = (x?: string) => { const t = (x ?? "").replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, ""); return t && Number.isFinite(Number(t)) ? Number(t).toFixed(2) : null; };
  const bos = Object.fromEntries(PERSONEL_ALANLARI.map((x) => [x.ad, null]));
  return d.satirlar.map((x, i): Oge => ({
    ...bos, ...(m.get(no[i]!) ?? {}), belgeNo: id, dosya: adiGizle(b.dosya_adi), hedef: b.hedef ? hedefTanimi(b.hedef).ad : null, satirYeri: x.yer, satirDurumu: x.durum,
    // Hata metninde okunan değer geçebilir: uzun rakam dizileri (TC, IBAN, kart) yazılmaz
    sorun: [...x.hatalar, ...x.uyarilar].join(" · ").replace(/\d[\d ]{7,}\d/g, "…"),
    okunan: Object.entries(x.degerler).filter(([a, v]) => v && ACIK_BELGE_ALANI.test(a)).map(([a, v]) => `${alanAdlari.get(a) ?? a}: ${/^\d{2}\.\d{2}\.\d{4}$|,\d{2}$/.test(v) ? v : adiGizle(v)}`).join(", "),
    okunanBaslangic: tarih(x.degerler.baslangic), okunanBitis: tarih(x.degerler.bitis), okunanTarih: tarih(x.degerler.tarih), okunanTutar: tutar(x.degerler.tutar),
  }));
}

const KAYNAKLAR: Record<string, Kaynak> = {
  async personeller(o, a, oge) {
    const f = firmaKapsami(o, a.firma, oge), k = a.durum === "ayrilan" ? "p.isten_cikis < $2::date" : a.durum === "hepsi" ? "$2::date IS NOT NULL" : `${CALISAN} AND p.ise_giris <= $2::date`;
    return [...(await kisiler(o.c.db, `${F("p.firma_id")} AND ${k}`, [f, o.bugun], o.bugun, o.c.kimlik!)).values()];
  },
  personelKarti: async (o, _a, oge) => [...(await kisiler(o.c.db, "p.id = $1", [personelNo(oge)], o.bugun, o.c.kimlik!)).values()],
  async belgeKontrol(o, a, oge) {
    const p = kimin(a, oge), f = p === null ? firmaKapsami(o, a.firma, oge) : null;
    const m = await kisiler(o.c.db, `${F("p.firma_id")} AND ${CALISAN} AND ($3::bigint IS NULL OR p.id = $3)`, [f, o.bugun, p], o.bugun, o.c.kimlik!);
    const aranan = String(a.belge ?? "").trim().replace(/[\\%_]/g, "\\$&");
    const b = new Map((await o.c.db.query<{ id: string; tarih: string }>(
      `SELECT p.id, ${T("max(b.tarih)")} AS tarih FROM personel p JOIN personel_belgesi b ON b.personel_id = p.id OR (b.kisi_id IS NOT NULL AND b.kisi_id = p.kisi_id)
        WHERE p.id = ANY($1) AND lower(b.ad || ' ' || b.tur COLLATE "tr-TR-x-icu") LIKE '%' || lower($2::text COLLATE "tr-TR-x-icu") || '%' GROUP BY p.id`, [[...m.keys()], aranan])).rows.map((x) => [Number(x.id), x.tarih]));
    return [...m].map(([id, x]) => ({ ...x, belgeVar: evet(b.has(id)), belgeTarihi: b.get(id) ?? null }));
  },
  async izinler(o, a, oge) {
    const p = kimin(a, oge), [bas, son] = ayinAraligi(donemCoz(o, a.donem, oge));
    const r = (await o.c.db.query(`SELECT i.personel_id, i.tur, i.gun::float8 AS gun, ${T("i.baslangic")} AS bas, ${T("i.bitis")} AS bit FROM personel_izni i JOIN personel p ON p.id = i.personel_id
      WHERE ${F("p.firma_id")} AND i.baslangic <= $3::date AND i.bitis >= $2::date AND ($4::bigint IS NULL OR p.id = $4) AND ($5 = '' OR i.tur = $5) ORDER BY i.baslangic, i.id`, [p === null ? firmaKapsami(o, a.firma, oge) : null, bas, son, p, String(a.tur ?? "")])).rows;
    return kisiyle(o, r, (x) => ({ izinTuru: x.tur, izinGunu: x.gun, baslangic: x.bas, bitis: x.bit }));
  },
  async izinBakiyesi(o, a, oge) {
    const p = kimin(a, oge), l: Array<Record<string, unknown>> = [];
    const kapsam = p === null ? firmaKapsami(o, a.firma, oge) : null;
    for (const f of kapsam ?? [null]) l.push(...await kanal<Array<Record<string, unknown>>>(o.c, "izin:yillik", f, o.bugun, p));
    return kisiyle(o, l.map((x) => ({ ...x, personel_id: Number(x.personelId) })) as Array<Record<string, unknown> & { personel_id: number }>, (x) => {
      const hak = Number(x.hakEdilen ?? 0) + Number(x.devirGun ?? 0), kul = Number(x.kullanilan ?? 0);
      return { hakGun: hak, kullanilanGun: kul, kalanGun: x.kalan === undefined ? Math.round((hak - kul) * 100) / 100 : Number(x.kalan) };
    });
  },
  async avanslar(o, a, oge) {
    const p = kimin(a, oge), donem = donemCoz(o, a.donem, oge);
    const r = (await o.c.db.query(`SELECT v.personel_id, v.tutar_kurus, ${T("v.tarih")} AS tarih FROM avans v JOIN personel p ON p.id = v.personel_id WHERE ${F("p.firma_id")} AND v.kesinti_donemi = $2 AND ($3::bigint IS NULL OR p.id = $3) ORDER BY v.id`, [p === null ? firmaKapsami(o, a.firma, oge) : null, donem, p])).rows;
    return kisiyle(o, r, (x) => ({ avansTutari: tl(x.tutar_kurus), avansTarihi: x.tarih, kesintiDonemi: donem }));
  },
  async eksikGun(o, a, oge) {
    const donem = donemCoz(o, a.donem, oge), [y, m] = donem.split("-").map(Number), l: Oge[] = [], top = (x: Record<string, number>) => Object.values(x).reduce((t, v) => t + v, 0);
    for (const f of await firmaListesi(o, a.firma, oge)) {
      const s = (await kanal<MutabakatOzeti>(o.c, "eksikGun:ay", f.id, y, m)).satirlar.filter((x) => a.yalnizFark === false || !["ESIT", "ONAYLI"].includes(x.durum));
      l.push(...await kisiyle(o, s.map((x) => ({ personel_id: x.personelId, x })), ({ x }) => ({ donem, farkDurumu: x.durum, puantajEksik: top(x.puantaj as unknown as Record<string, number>), izinEksik: top(x.izin as unknown as Record<string, number>) })));
    }
    return l;
  },
  async mesailer(o, a, oge) {
    const donem = donemCoz(o, a.donem, oge), [y, m] = donem.split("-").map(Number), l: Oge[] = [], saat = (dk: number) => Math.round((dk / 60) * 100) / 100;
    for (const f of await firmaListesi(o, a.firma, oge)) {
      const s = (await kanal<MesaiAyi>(o.c, "mesai:ay", f.id, y, m)).satirlar.filter((x) => x.personelId !== null && (x.odenecekDk > 0 || x.tatilDk > 0));
      l.push(...await kisiyle(o, s.map((x) => ({ personel_id: x.personelId!, x })), ({ x }) => ({ donem, mesaiSaat: saat(x.odenecekDk), tatilSaat: saat(x.tatilDk), mesaiTutari: tl(x.tutarKurus), mesaiOnayli: evet(x.onay) })));
    }
    return l;
  },
  async normKadro(o, a, oge) {
    const donem = donemCoz(o, a.donem, oge), [y, m] = donem.split("-").map(Number);
    return (await kanal<NormKadroOzeti>(o.c, "puantaj:normKadro", y, m)).lokasyonlar.filter((x) => x.norm !== null).map((x) => ({ firma: x.firmaKod, donem, lokasyon: x.ad, norm: x.norm, fiili: x.fiili, kadroFarki: x.fark }));
  },
  async pdksDurumu(o, a, oge) {
    gerek(o.c.kimlik!, "puantaj.oku");
    return (await o.c.db.query(`SELECT DISTINCT ON (a.firma_id) f.id AS "firmaId", f.kod AS firma, ${T("a.son_tarih")} AS "sonGun", ($2::date - a.son_tarih) AS "gecenGun", a.dosya FROM pdks_aktarim a JOIN firma f ON f.id = a.firma_id
      WHERE ${F("a.firma_id")} AND f.aktif ORDER BY a.firma_id, a.son_tarih DESC, a.id DESC`, [firmaKapsami(o, a.firma, oge), o.bugun])).rows.map((x) => ogeYap({ ...x, firmaId: Number(x.firmaId) }));
  },
  async ayOzeti(o, a, oge) {
    const donem = donemCoz(o, a.donem, oge), [y, m] = donem.split("-").map(Number), f = firmaKapsami(o, a.firma, oge);
    return (await kanal<{ firmalar: FirmaAyOzeti[] }>(o.c, "ozet:ana", y, m)).firmalar.filter((x) => f === null || f.includes(Number(x.firmaId)))
      .map((x) => ({ firmaId: Number(x.firmaId), firma: x.kod, unvan: x.unvan, donem, bordroDurumu: x.durum, kisiSayisi: x.kisi, bordrosuOlan: x.kayitli, girisSayisi: x.giris, cikisSayisi: x.cikis, ibanEksik: x.ibanEksik, izinSayisi: x.izin, avansSayisi: x.avans }));
  },
  async bordrolar(o, a, oge) {
    const p = kimin(a, oge), k = o.c.kimlik!;
    return (await bordroSatirlari(o.c.db, p === null ? firmaKapsami(o, a.firma, oge) : null, donemCoz(o, a.donem, oge), { personelId: p, k })).map(({ _anahtar: _x, _tarih: _t, ...x }) => x);
  },
  async bordroOnerileri(o, a, oge) {
    const donem = donemCoz(o, a.donem, oge), [y, m] = donem.split("-").map(Number);
    const r = (await o.c.db.query(`SELECT personel_id, kaynak_modul, kalem, net_kurus FROM modul_onerisi WHERE ${F("firma_id")} AND yil = $2 AND ay = $3 AND durum = 'onerildi' ORDER BY id`, [firmaKapsami(o, a.firma, oge), y, m])).rows;
    return kisiyle(o, r, (x) => ({ donem, oneriModulu: x.kaynak_modul, kalem: x.kalem, oneriTutari: tl(x.net_kurus) }));
  },
  async icraDosyalari(o, a, oge) {
    const p = kimin(a, oge);
    const r = (await o.c.db.query(`SELECT i.personel_id, i.tur, i.icra_dairesi, i.dosya_no, i.toplam_borc_kurus AS borc, i.durum, ${T("i.cevap_son_tarihi")} AS cevap, COALESCE((SELECT sum(v.tutar_kurus) FROM v_icra_kesinti v WHERE v.dosya_id = i.id), 0) AS kesilen
      FROM icra_dosyasi i JOIN personel p ON p.id = i.personel_id WHERE ${F("p.firma_id")} AND i.aktif AND i.durum <> 'KAPANDI' AND ($2::bigint IS NULL OR p.id = $2) ORDER BY i.id`, [p === null ? firmaKapsami(o, a.firma, oge) : null, p])).rows;
    return kisiyle(o, r, (x) => ({ icraTuru: x.tur, icraDairesi: x.icra_dairesi, dosyaNo: x.dosya_no, borc: tl(x.borc), kesilen: tl(x.kesilen), kalanBorc: x.borc === null ? null : tl(Math.max(0, Number(x.borc) - Number(x.kesilen))), cevapSonTarihi: x.cevap, icraDurumu: x.durum }));
  },
  async arabuluculuklar(o, a, oge) {
    return (await o.c.db.query(`SELECT a.firma_id, f.kod, a.personel_id, COALESCE(a.basvurucu, p.ad || ' ' || p.soyad) AS kim, a.durum, ${T("a.toplanti_tarihi")} AS toplanti, a.anlasma_tutar_kurus AS tutar, ${T("a.odeme_vadesi")} AS vade
      FROM arabuluculuk a JOIN firma f ON f.id = a.firma_id LEFT JOIN personel p ON p.id = a.personel_id WHERE ${F("a.firma_id")} AND a.durum <> 'KAPANDI' ORDER BY a.id`, [firmaKapsami(o, a.firma, oge)])).rows
      .map((x) => ({ firmaId: Number(x.firma_id), firma: x.kod, personelId: sayi(x.personel_id), basvurucu: x.kim, durum: x.durum, toplantiTarihi: x.toplanti, anlasmaTutari: tl(x.tutar), vade: x.vade }));
  },
  async odemeler(o, a, oge) {
    const gun = a.gun === "" || a.gun === null || a.gun === undefined ? null : Number(a.gun);
    return (await o.c.db.query(`SELECT o.firma_id, f.kod, o.baslik, o.tur, o.alici, ${T("o.vade_tarihi")} AS vade, (o.vade_tarihi - $2::date) AS kalan, o.tutar_kurus AS tutar, o.odenen_kurus AS odenen FROM finans_odeme o JOIN firma f ON f.id = o.firma_id
      WHERE ${F("o.firma_id")} AND o.durum NOT IN ('ODENDI','IPTAL') AND ($3::int IS NULL OR o.vade_tarihi <= $2::date + $3::int) ORDER BY o.vade_tarihi, o.id LIMIT 10000`, [firmaKapsami(o, a.firma, oge), o.bugun, gun])).rows
      .map((x) => ({ firmaId: Number(x.firma_id), firma: x.kod, odemeBasligi: x.baslik, odemeTuru: x.tur, alici: x.alici, vade: x.vade, vadeyeGun: x.kalan, tutar: tl(x.tutar), kalanTutar: tl(Number(x.tutar) - Number(x.odenen)) }));
  },
  async sgkRaporlari(o, a, oge) {
    const f = firmaKapsami(o, a.firma, oge);
    return (await sgkRaporlari(o.c.db, `${F("p.firma_id")} AND r.eklenme > now() - make_interval(days => $2) AND (NOT $3 OR r.izin_id IS NULL)`, [f, Math.max(1, Math.round(Number(a.gun ?? 30)) || 30), a.yalnizYeni !== false]))
      .map(({ _anahtar: _x, _tarih: _t, ...x }) => x);
  },
  /** Kaydetmez: satırlar Belge Okuyucu ekranındaki denetimin aynısından geçer. TC, IBAN, kart ve iletişim bilgisi akışa verilmez. */
  async belgeOku(o, a, oge) {
    if (a.hangi === "bekleyen") {
      const l: Oge[] = [];
      for (const b of await kanal<GelenBelge[]>(o.c, "belgeoku:liste", false)) if (b.durum === "HAZIR" && (o.akisFirma === null || b.firmaId === null || b.firmaId === o.akisFirma)) l.push(...await belgeSatirlari(o, b.id));
      return l;
    }
    const id = Number(oge.belgeNo);
    if (!Number.isSafeInteger(id) || id <= 0) throw hata422("Kayıtta belge yok. Bu adımı \"Belge okundu\" tetikleyicisinden sonra kullanın ya da \"Onay bekleyen bütün belgeler\"i seçin");
    return belgeSatirlari(o, id);
  },
  async taseronDonem(o, a, oge) {
    const l: Oge[] = []; // yarım aylık dönemler; biten son döneme bakılır
    for (const f of await firmaListesi(o, a.firma, oge)) {
      const z = await kanal<TaseronOzeti>(o.c, "taseron:ozet", f.id, gunEkle(o.bugun, -15));
      l.push(...z.donemler.map((d): Oge => ({ firmaId: f.id, firma: f.kod, taseron: d.taseron, donemBasi: z.donem.bas, gunSayisi: d.gun, hesapTutari: tl(d.hesapMatrahKurus), faturaTutari: tl(d.fatura?.matrahKurus), kontrolDurumu: d.durum })));
    }
    return l;
  },
  async gorevler(o, a) {
    return (await gorevler(o.c.db, o.c.kimlik!, `g.durum <> 'BITTI' AND (NOT $2 OR g.son_tarih < $3::date)`, [a.geciken === true, o.bugun]))
      .map((x) => ({ ...x, gecikenGun: x.sonTarih ? Math.max(0, Math.round((Date.parse(o.bugun) - Date.parse(String(x.sonTarih))) / 86_400_000)) : 0 }));
  },
  async rapor(o, a, oge) {
    const donem = donemCoz(o, a.donem, oge), [bas, son] = ayinAraligi(donem), tur = String(a.rapor ?? "personel");
    const istek = tur === "personel" ? { tur, tarih: son } : tur === "maliyet" ? { tur, bas: donem, son: donem, grup: "PERSONEL" } : tur === "turnover" ? { tur, bas: donem, son: donem, grup: "LOKASYON" } : tur === "karsilik" || tur === "demografi" ? { tur, tarih: son } : { tur, bas, son };
    const l: Oge[] = [];
    for (const f of firmaKapsami(o, a.firma, oge) ?? [null]) {
      const t = await kanal<RaporTablosu>(o.c, "rapor:getir", f, istek);
      const kolon = t.kolonlar.map((x) => ({ ...x, ad: alanAdi(x.alan) }));
      l.push(...t.satirlar.map((s) => Object.assign(Object.fromEntries(kolon.map((x) => [x.ad, s[x.alan] ?? null])), { donem })));
    }
    return l;
  },
  async sorgu(o, a, oge) {
    const id = Number(a.sorguId), kapsam = firmaKapsami(o, a.firma, oge);
    const { sonuc } = await kanal<{ sorgu: KayitliSorgu; sonuc: ModelSonucu }>(o.c, "model:sorguCalistir", id, kapsam?.length === 1 ? kapsam[0] : null);
    const kolon = tekilAdlar(sonuc.kolonlar.map((x) => x.ad));
    return sonuc.satirlar.map((s) => Object.fromEntries(sonuc.kolonlar.map((x, i) => [kolon[i]!, s[x.anahtar] ?? null])));
  },
  veriKontrol: async (o) => (await kanal<KontrolSonucu[]>(o.c, "uygulama:veriKontrol")).filter((x) => x.adet > 0).map((x) => ({ kural: x.baslik, seviye: x.seviye, adet: x.adet })),
};

function tekilAdlar(l: string[]): string[] { const g = new Map<string, number>(); return l.map((x) => { const a = alanAdi(x), n = (g.get(a) ?? 0) + 1; g.set(a, n); return n > 1 ? `${a}_${n}` : a; }); }

/** Raporun ya da sorgunun sütunları, dönen kayıtlardan: ayar panelinde "Alanları getir". */
export function alanlariBul(ogeler: Oge[]): Alan[] {
  const m = new Map<string, Alan>();
  for (const o of ogeler.slice(0, 200)) for (const [ad, v] of Object.entries(o)) {
    if (ad.startsWith("_") || (v === null && m.has(ad))) continue;
    const tip: AlanTipi = typeof v === "number" ? "sayi" : /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? "tarih" : /^-?\d+\.\d{2}$/.test(String(v)) ? "para" : "metin";
    if (!m.has(ad) || m.get(ad)!.ornek === "") m.set(ad, { ad, etiket: ad.replace(/_/g, " "), tip, ornek: v === null ? "" : String(v).slice(0, 60) });
  }
  return [...m.values()];
}

const disKaynak = (tur: string) => { const x = baglantiIslemi(tur); return x && !x.yazan ? x : undefined; };
export const kaynakMi = (tur: string): boolean => Object.hasOwn(KAYNAKLAR, tur) || disKaynak(tur) !== undefined;
export const KAYNAK_KODLARI = [...Object.keys(KAYNAKLAR), ...BAGLANTI_ISLEMLERI.filter((x) => !x.yazan).map((x) => x.kod)];
/** Gelen kaydın alanları korunur; aynı adlı alan okunan değerle yenilenir. */
export async function kaynakCalistir(o: Ortam, tur: string, izinler: readonly string[], ayar: Ayar, oge: Oge): Promise<Oge[]> {
  gerek(o.c.kimlik!, ...izinler);
  const dis = disKaynak(tur), l = dis ? await baglantidanOku(o, dis, ayar, oge) : await KAYNAKLAR[tur]!(o, ayar, oge);
  if (tur === "personelKarti") return l.map((x) => ({ ...oge, ...x }));
  return l.map((x, i) => ({ ...oge, ...x, _id: `${oge._id ?? ""}/${i}` }));
}

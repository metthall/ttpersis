/**
 * Modül araçları: programın her ekranındaki veriyi asistana okutur. Kurallar `araclar.ts` ile aynıdır
 * (yalnız okuma kanalı, soranın yetkisi, `veriSuz`). Yeni bir modül eklenince okuma aracı da buraya eklenir.
 */
import { gizliAlan } from "@bordro/ai";
import { ayHesapla, dkMetni, GUN_KODLARI, gunHesapla, ISTISNA_ADI, YOK_SAYILAN_KODLAR } from "@bordro/db/puantaj-hesap";
import type { PrimCalismaOzeti, PrimCalismasi } from "@bordro/db/prim-calisma";
import type { YanHakAyi } from "@bordro/db/yan-hak-kayit";
import type {
  AnaOzetAyrinti, AphbVerisi, EksikGunler, FinansOzeti, HukukOzeti, MesaiAyi, MuhsgkVerisi, MutabakatOzeti, NormKadroOzeti, OdemeAyi, OzlukTakibi, PrimAyi, PuantajAyi, PuantajAyKisi,
  ReelMaliyetVerisi, SatisPerformansi, SatisUrunOzeti, TaseronDonemHesabi, TaseronOzeti,
} from "@bordro/db/tipler";
import { ayrilmaOrani, EKSIK_ADI, hazirAdayVar, HAZIRLIK_ADI, yedekGucu, type AyrilmaSatiri, type KariyerAdayi, type KariyerAdimi, type KritikGorev, type PerformansSatiri } from "@bordro/db/kariyer";
import { gecerliBant, type UcretYapisi } from "@bordro/db/ucret-bant";
import { ZAM_UYARILARI, type UcretKarari, type UcretKararOzeti } from "@bordro/db/ucret-zam";
import { z } from "zod";
import { HttpHatasi } from "../kimlik.js";
import { TABLOLAR } from "../rpc/kayit.js";
import { arac, atla, ay, daralt, derle, donem, donemi, firma, firmalarca, id, kanal, kurusTablosu, liste, saat, suz, tarih, tl, yil, type Arac, type Kayit } from "./arac-ortak.js";

const hatali = (m: string): HttpHatasi => new HttpHatasi(422, "gecersiz-girdi", m);
const toplaKurus = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
const oran = (a: number, b: number): number | null => (b ? Math.round((a / b) * 10_000) / 100 : null);

// ── Puantaj ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Bir günün puantaj tablosundaki hâli: "09:02-18:10", "Hİ", "09:02-? (Eksik basım)" */
function gunMetni(k: PuantajAyKisi, i: number, kurallar: PuantajAyi["kurallar"]): string | null {
  const g = k.gunler[i];
  if (!g) return null;
  const kod = g.kod && !YOK_SAYILAN_KODLAR.has(g.kod) ? g.kod : null, basim = g.giris || g.cikis ? `${g.giris ?? "?"}-${g.cikis ?? "?"}` : null, h = gunHesapla(g, kurallar);
  const ek = [g.lokasyon && g.lokasyon !== k.lokasyon ? g.lokasyon : null, h.istisna ? ISTISNA_ADI[h.istisna] : null, g.duzeltme ? "elle düzeltilmiş" : null].filter(Boolean);
  return [basim, kod, ek.length ? `(${ek.join(", ")})` : null].filter(Boolean).join(" ") || null;
}
const PUANTAJ_GUN_KISI = 60;

// ── Prim ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const PRIM_HUCRE: Record<string, string> = { sat: "satisCarpani", mud: "mudurCarpani", bol: "bolgeCarpani", kas: "kasa", bel: "belgePrimi", onl: "online", kam: "kampanya", ek: "ekPrim", say: "sayimKesintisi", kot: "kota", myz: "magazaYuzdesi" };
const PARA_HUCRESI = new Set(["kot", "kas", "bel", "onl", "kam", "ek", "say"]);
const primDegeri = (hucre: string, v: string | null | undefined): string | null => (v == null || v === "" ? null : PARA_HUCRESI.has(hucre) ? `${tl(v)} TL` : v);

const eksikMetni = (e: EksikGunler): string | null => Object.entries(e).filter(([, n]) => n).map(([t, n]) => `${t}: ${n}`).join(", ") || null;
const onAlti = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(01|16)$/).describe("Fatura döneminin ilk günü: ayın 1'i ya da 16'sı (YYYY-AA-GG)");

/** SQL'de adı geçmesi yasak kolonlar: sonuç adı değiştirilip süzgeçten kaçmasın. */
const GIZLI_SQL = /tc_?(kimlik|no)|\btckn?\b|iban|sgk_?sicil|kart_?no|not_?aciklamasi|u&["']/i;

export const MODUL_ARACLARI: Record<string, Arac> = {
  puantaj_tablosu: arac({
    modul: "Puantaj Tablosu", etiket: "Puantaj tablosu", sayfa: "puantaj",
    girdi: z.object({
      firmaId: firma, yil, ay, ...daralt, lokasyon: z.string().max(80).optional().describe("Mağaza ya da lokasyon adından parça"),
      gunler: z.boolean().optional().describe(`true: ayın her günü giriş-çıkış saatleriyle gelir (firma başına en çok ${PUANTAJ_GUN_KISI} kişi)`), gun: z.number().int().min(1).max(31).optional().describe("Yalnız bu gün: o gün kim geldi, kaçta girdi çıktı, kim izinliydi"),
    }),
    aciklama: "Puantaj Tablosu ekranı: PDKS kart basımları ve gün kodları. Kişi başına çalışılan gün, toplam saat, fazla ya da eksik saat, eksik basım ve kod sayıları (hafta tatili, yıllık izin, rapor, devamsız ve diğerleri) gelir. gunler: true ile gün gün giriş ve çıkış saatleri, gun ile tek günün listesi alınır. Buradaki fark puantajın ham sonucudur; ödenecek mesai için mesai_ayi kullan.",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => {
      const v = await kanal<PuantajAyi>(c, "puantaj:ay", f, g.yil, g.ay);
      const yer = (k: PuantajAyKisi) => k.kartLokasyonAd || k.lokasyon;
      const kisiler = v.kisiler.filter((k) => suz([{ ad: k.personelAd ?? k.ad, dosyaAdi: k.ad, sicil: k.sicil, lokasyon: yer(k), sube: k.subeAd, gorev: k.gorev, personelId: k.personelId }], g).length && (!g.lokasyon || suz([{ a: yer(k), b: k.lokasyon, c: k.subeAd }], { metin: g.lokasyon }).length));
      const kimlik = (k: PuantajAyKisi) => ({ personelId: k.personelId, ad: k.personelAd ?? k.ad, sicil: k.sicil, lokasyon: yer(k) });
      const ust = { donem: donemi(v.yil, v.ay), kodlar: GUN_KODLARI };
      if (!v.kisiler.length) return { ...ust, not: "Bu ayda puantaj kaydı yok.", puantajOlanAylar: v.donemler };
      if (g.gun) {
        if (g.gun > v.gunSayisi) throw hatali(`Bu ay ${v.gunSayisi} gün`);
        return { ...ust, gun: g.gun, kisiler: liste(kisiler.map((k) => ({ ...kimlik(k), kayit: gunMetni(k, g.gun! - 1, v.kurallar) ?? "kayıt yok" })), {}, 1500) };
      }
      const ozet = liste(kisiler.map((k) => {
        const s = ayHesapla(k.gunler, v.kurallar);
        return { ...kimlik(k), gorev: k.gorev, eslesmemis: k.personelId ? null : true, calisilanGun: s.cg, toplamSaat: saat(s.csDk), normSaat: saat(s.normDk), molaSaat: saat(s.molaDk), farkSaat: saat(s.mesaiDk), eksikBasim: s.eksikBasim || null, sorunluGun: s.istisna || null, kodlar: Object.entries(s.kodlar).filter(([x]) => !YOK_SAYILAN_KODLAR.has(x)).map(([x, n]) => `${x} ${n}`).join(", ") || null };
      }), {}, 600);
      if (!g.gunler) return { ...ust, gunSayisi: v.gunSayisi, kisiler: ozet };
      if (kisiler.length > PUANTAJ_GUN_KISI) throw hatali(`Gün gün döküm en çok ${PUANTAJ_GUN_KISI} kişi içindir (${kisiler.length} kişi çıktı). Kişi, ad ya da lokasyon ver.`);
      return { ...ust, kisiler: ozet, gunler: kisiler.map((k) => ({ ad: k.personelAd ?? k.ad, gunler: Object.fromEntries(k.gunler.flatMap((_, i) => { const m = gunMetni(k, i, v.kurallar); return m ? [[String(i + 1), m]] : []; })) })) };
    }),
  }),
  puantaj_sorunlari: arac({
    modul: "Puantaj Tablosu", etiket: "Puantaj önerileri ve sorunları", sayfa: "puantaj",
    girdi: z.object({ ne: z.enum(["sorunluGunler", "izinOnerileri", "kadroOnerileri", "aktarimlar"]), firmaId: firma, yil: yil.optional(), ay: ay.optional(), ...daralt }),
    aciklama: "sorunluGunler (yil ve ay ister): eksik basım, kısa gün, izin koduyla birlikte basım gibi düzeltilecek günler. izinOnerileri: puantajda görünüp İzin & Avans'a işlenmemiş yıllık ve alacak izinler. kadroOnerileri: puantaja göre kadro lokasyonu değişmesi gereken kişiler (bütün firmalar). aktarimlar: içe alınmış PDKS dosyaları.",
    async yurut(c, g) {
      if (g.ne === "izinOnerileri") return liste(await kanal<unknown[]>(c, "puantaj:izinOnerileri", g.firmaId), g);
      if (g.ne === "kadroOnerileri") return liste((await kanal<Array<{ firmaId?: number }>>(c, "puantaj:kadroOnerileri")).filter((o) => !g.firmaId || !o.firmaId || o.firmaId === g.firmaId), g);
      if (g.ne === "aktarimlar") return liste(await kanal<unknown[]>(c, "pdks:aktarimlar", g.firmaId), { metin: g.metin });
      if (!g.yil || !g.ay) throw hatali("sorunluGunler için yil ve ay gerekir");
      return firmalarca(c, g.firmaId, async (f) => {
        const v = await kanal<PuantajAyi>(c, "puantaj:ay", f, g.yil, g.ay);
        return liste(v.kisiler.flatMap((k) => k.gunler.flatMap((x, i) => {
          const ist = x ? gunHesapla(x, v.kurallar).istisna : null;
          return ist ? [{ personelId: k.personelId, ad: k.personelAd ?? k.ad, sicil: k.sicil, lokasyon: x!.lokasyon ?? k.lokasyon, gun: `${donemi(v.yil, v.ay)}-${String(i + 1).padStart(2, "0")}`, sorun: ISTISNA_ADI[ist], giris: x!.giris, cikis: x!.cikis, kod: x!.kod }] : [];
        })), g);
      });
    },
  }),
  eksik_gun: arac({
    modul: "Eksik Gün Mutabakatı", etiket: "Eksik gün mutabakatı", sayfa: "eksikGun", girdi: z.object({ firmaId: firma, yil, ay, ...daralt, yalnizFarkli: z.boolean().optional() }),
    aciklama: "Puantajdaki rapor, ücretsiz izin ve devamsız günleri ile İzin & Avans kayıtlarının karşılaştırması. fark = izin eksi puantaj.",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => {
      const v = await kanal<MutabakatOzeti>(c, "eksikGun:ay", f, g.yil, g.ay);
      return { sayilar: v.sayilar, puantajYok: v.puantajYok, satirlar: liste(v.satirlar.filter((s) => !g.yalnizFarkli || !["ESIT", "ONAYLI"].includes(s.durum)).map((s) => ({ ...s, puantaj: eksikMetni(s.puantaj), izin: eksikMetni(s.izin), fark: eksikMetni(s.fark), onay: s.onay ? `${s.onay.kullanici} ${s.onay.zaman}${s.onay.not ? `: ${s.onay.not}` : ""}` : null })), g) };
    }),
  }),
  norm_kadro: arac({
    modul: "Norm Kadro", etiket: "Norm kadro", sayfa: "normKadro", girdi: z.object({ yil, ay, metin: daralt.metin, kisiler: z.boolean().optional().describe("true: mağazalardaki kişilerin adları da gelir") }),
    aciklama: "Lokasyon başına norm kadro, fiilî ve etkin FTE sayısı, doluluk, fark (eksi: eksik kadro), gizli pozisyon açığı ve açık işe alım talebi. Kadro yeri olmayan ve sayılmayan kişiler de gelir. metin mağaza adını ya da firma kodunu süzer.",
    async yurut(c, g) {
      const v = await kanal<NormKadroOzeti>(c, "puantaj:normKadro", g.yil, g.ay), ad = (k: NormKadroOzeti["kadrosuz"][number]) => `${k.ad} ${k.soyad}${k.gorev ? ` (${k.gorev})` : ""}`;
      return {
        toplamNorm: v.toplamNorm,
        toplamFiili: v.toplamFiili,
        toplamEtkinFiili: v.toplamEtkinFiili ?? v.toplamFiili,
        dolulukOrani: v.dolulukOrani ?? null,
        acikTalepSayisi: v.acikTalepSayisi ?? 0,
        gizliAcikLokasyonSayisi: v.gizliAcikLokasyonSayisi ?? 0,
        lokasyonlar: liste(v.lokasyonlar.map((l) => ({
          id: l.id, firmaKod: l.firmaKod, kod: l.kod, ad: l.ad, birim: l.birim, bolge: l.bolge ?? null,
          norm: l.norm, fiili: l.fiili, etkinFiili: l.etkinFiili ?? l.fiili, fark: l.fark,
          dolulukOrani: l.dolulukOrani ?? null, gizliAcik: l.gizliAcik ?? false,
          netDestekGun: l.netDestekGun ?? 0, acikTalepSayisi: l.acikTalepSayisi ?? 0,
          kisiler: g.kisiler ? l.kisiler.map(ad).join("; ") : null,
        })), g),
        kadrosuz: v.kadrosuz.slice(0, 200).map(ad),
        sayilmayan: v.sayilmayan.slice(0, 200).map(ad),
      };
    },
  }),
  mesai_ayi: arac({
    modul: "Mesai Hesabı", etiket: "Mesai hesabı", sayfa: "mesai", girdi: z.object({ firmaId: firma, yil, ay, ...daralt }),
    aciklama: "Bir ayın fazla mesai hesabı: kişi başına çalışılan saat, fazla saat, mahsup, ödenecek saat ve tutar, bordrodaki mesai tutarı, onay durumu, eksi saat deposu ve uyarılar. Ay bitmeden hesaplanmaz.",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => {
      const v = await kanal<MesaiAyi>(c, "mesai:ay", f, g.yil, g.ay);
      if (!v.bitti) return { not: "Ay bitmediği için mesai henüz hesaplanmadı." };
      const l = suz(v.satirlar, g);
      return {
        bordroKilitli: v.bordroKilitli, mesaiAyiKapali: !!v.kapanis, kurallar: v.kurallar, toplam: { odenecekSaat: saat(toplaKurus(l.map((s) => s.odenecekDk))), tatilSaat: saat(toplaKurus(l.map((s) => s.tatilDk))), tutarKurus: toplaKurus(l.map((s) => s.tutarKurus)), bordrodakiKurus: toplaKurus(l.map((s) => s.bordroTutarKurus)) },
        satirlar: liste(l.map((s) => ({
          personelId: s.personelId, ad: s.ad, sicil: s.sicil, lokasyon: s.kartLokasyonAd ?? s.lokasyon, bicim: s.bicim, ozelKural: s.ozelKural ?? null, kaynak: s.kaynak, calisilanGun: s.cg, calismaSaat: saat(s.csDk), normSaat: saat(s.normDk), molaSaat: saat(s.molaDk), farkSaat: saat(s.mesaiDk), haftaTatiliSaat: saat(s.htDk) || null,
          mahsupSaat: saat(s.mahsupDk) || null, odenecekSaat: saat(s.odenecekDk), tatilSaat: saat(s.tatilDk) || null, tutarKurus: s.tutarKurus, bordroTutarKurus: s.bordroTutarKurus, onay: s.onay ? (s.onay.degisti ? "onaylı, sonra değişmiş" : "onaylı") : null, depoSaat: saat(s.bakiyeDk) || null, eksikBasim: s.eksikBasim || null, bekleyenKirpma: s.bekleyenKirpma || null, uyarilar: s.uyarilar.join("; ") || null,
        }))),
      };
    }),
  }),
  prim_ayi: arac({
    modul: "Prim / İkramiye", etiket: "Prim ayı", sayfa: "prim",
    girdi: z.object({ yil, ay, ne: z.enum(["ozet", "kisiler", "magazalar", "bolgeler", "odeme", "eslesmeyenler", "kurallar"]), ...daralt }),
    aciklama: "Bir ayın mağaza primi. kurallar: yalnız seçili ayın kaydedilmiş hesap parametreleri. ozet: durum, toplamlar, kontroller, müdürsüz mağazalar. kisiler: kişi başına satış, kota, başarı, prim; personelId ya da ada göre tek kişi seçilirse primin nasıl oluştuğu satır satır gelir. magazalar: ciro, kota, başarı yüzdesi. bolgeler: bölge müdürü primi. odeme: ödenecek ve sayım kesintisi. eslesmeyenler: dosyada olup kişisi ya da mağazası bulunamayanlar. Hak kazanılan prim net tutardır.",
    async yurut(c, g) {
      const v = await kanal<PrimAyi>(c, "prim:ay", g.yil, g.ay);
      const ust = { donem: donemi(v.yil, v.ay), durum: v.ozet.durum };
      if (g.ne === "kurallar") return { ...ust, ayModu: v.ayModu, parametre: v.parametre };
      if (g.ne === "ozet") return { ...ust, ayModu: v.ayModu, ozet: v.ozet, mudursuzMagazalar: v.mudursuzMagazalar, eslesmeyenSayisi: v.eslesmeyenler.length };
      if (g.ne === "magazalar") return { ...ust, magazalar: liste(v.magazalar.map((m) => atla(m, "adlar", "elleYuzdeKaydeden")), g) };
      if (g.ne === "bolgeler") return { ...ust, bolgeler: suz(v.bolgeler, g).map((b) => ({ ...b, reelMagazalar: liste(b.reelMagazalar), destekMagazalar: liste(b.destekMagazalar) })) };
      if (g.ne === "odeme") return { ...ust, odeme: liste(v.odemeTablosu.map((o) => ({ ...o, hedefler: o.hedefler.map((h) => `${h.firmaAd} ${h.subeAd} ${tl(h.tutarKurus)} TL${h.oneriDurumu ? ` (${h.oneriDurumu})` : ""}`).join("; ") })), g) };
      if (g.ne === "eslesmeyenler") return { ...ust, eslesmeyenler: liste(v.eslesmeyenler, { metin: g.metin }), onlineSatislar: liste(v.onlineSatislar, { metin: g.metin }), franchiseSatislar: liste(v.franchiseSatislar, { metin: g.metin }) };
      const magaza = new Map(v.magazalar.map((m) => [m.id, m.ad])), yer = (x: number | null) => (x === null ? null : magaza.get(x) ?? null);
      const satir = (k: PrimAyi["kisiler"][number]) => ({
        personelId: k.personelId, ad: k.adSoyad, sicil: k.sicil, firma: k.firmaAd, bordroda: k.bordroda ? null : false, gorevler: k.gorevler.map((x) => [x.unvan || x.gorev, yer(x.magazaId) ?? x.bolge, `${x.primGunu} gün`].filter(Boolean).join(" ")).join("; "),
        netSatisKurus: k.netKurus, kotaKurus: k.kotaKurus, basariYuzde: oran(k.netKurus, k.kotaKurus), primKurus: k.sonuc.toplamKurus, sayimKesintisiKurus: k.sonuc.sayimKurus, netPrimKurus: k.sonuc.netKurus, onayliKurus: k.onayliKurus, elleDegisen: k.degisiklikler.length || null, uyarilar: k.sonuc.uyarilar.join("; ") || null,
      });
      const kisiler = suz(v.kisiler.map((k) => ({ ...satir(k), k })), g);
      if (kisiler.length > 3) return { ...ust, kisiler: liste(kisiler.map((x) => atla(x, "k"))) };
      return { ...ust, kisiler: kisiler.map(({ k, ...x }) => ({
        ...x, hesap: k.sonuc.satirlar.map((s) => ({ ...s, magaza: yer(s.magazaId), magazaId: null })), degerler: Object.fromEntries(Object.entries(k.sonuc.hucreler).map(([h, d]) => [PRIM_HUCRE[h] ?? h, { deger: primDegeri(h, d!.deger), kural: d!.elle ? primDegeri(h, d!.kural) : null, elle: d!.elle || null }])),
        degisiklikler: k.degisiklikler.map((d) => ({ alan: PRIM_HUCRE[d.hucre] ?? d.hucre, magaza: yer(d.magazaId), verilen: primDegeri(d.hucre, d.verilen), kural: primDegeri(d.hucre, d.kural), sebep: d.sebep, kaydeden: d.kaydeden, zaman: d.zaman })),
        magazalar: k.magazalar.map((m) => ({ ...m, ad: yer(m.magazaId) })), calistigiYerler: k.rotasyonlar, iadeKendiKurus: k.iadeKendiKurus, iadeBaskaKurus: k.iadeBaskaKurus, onlineUrun: k.onlineUrun, sayimBorcKurus: k.sayimBorcKurus,
      })) };
    },
  }),
  ucret_kararlari: arac({
    modul: "Ücretlendirme", etiket: "Ücret kararları", sayfa: "ucretlendirme", girdi: z.object({ kararId: id.optional(), ...daralt }),
    aciklama: "Toplu zam kararları (Ücretlendirme > Ücret Kararları). kararId verilmezse kararların listesi: yürürlük, durum (TASLAK, UYGULANDI, GERI_ALINDI), kişi sayısı, aylık net ve brüt artış (ayrı ayrı; toplanmaz). kararId ile kişi başına eski ve yeni ücret, uyarılar (sıkışma, asgari ücretin altında gibi) ve kullanılan ayarlar gelir. TASLAK karar henüz ücrete yansımamıştır.",
    yurut: async (c, g) => {
      if (!g.kararId) return liste(await kanal<UcretKararOzeti[]>(c, "ucret:kararlar"), { metin: g.metin });
      const k = await kanal<UcretKarari>(c, "ucret:karar", g.kararId);
      return { ...atla(k, "girdi", "satirlar"), ayar: k.girdi.ayar, kisiler: liste(k.satirlar.map((x) => ({ ...x, uyarilar: x.uyarilar.map((u) => ZAM_UYARILARI[u]).join("; ") || null })), g) };
    },
  }),
  yan_haklar: arac({
    modul: "Yan Haklar", etiket: "Yan haklar", sayfa: "yhOzet", girdi: z.object({ yil, ay, ne: z.enum(["maliyet", "araclar", "gsm", "saglik", "yolLojman", "hediyeGiyim", "uyarilar"]), firmaId: firma, ...daralt }),
    aciklama: "Yan haklar bir ay için (Multinet kartı hariç). maliyet: tür ve kişi başına firma maliyeti, bordrodan ödenen kalem. araclar, gsm: araç ya da hat, zimmetli kişi, aylık tutar, limit. saglik: özel sağlık poliçesi hakları ve zeyiller (kapsam, poliçe no ve açıklama verilmez). yolLojman: yol ve lojman hakları. hediyeGiyim: hediye, giyim ve özel gün destekleri. uyarilar: çıkışta kapanmamış zimmet ve haklar, kurala göre hakkı dolup kaydı olmayanlar, limit aşımı ve cezalar (yalnız bilgi; ücretten kesilmez).",
    async yurut(c, g) {
      const v = await kanal<YanHakAyi>(c, "yanhak:ay", g.yil, g.ay);
      const kisi = new Map(v.kisiler.filter((k) => g.firmaId === null || k.firmaId === g.firmaId).map((k) => [k.personelId, k]));
      const kimin = (pid: number | null) => ({ personelId: pid, kisi: pid === null ? null : kisi.get(pid)?.ad ?? null });
      const gorunur = (pid: number | null) => pid !== null && kisi.has(pid);
      if (g.ne === "maliyet") {
        const l = v.satirlar.filter((s) => g.firmaId === null || s.firmaId === g.firmaId), tur = new Map<string, number>();
        for (const s of l) tur.set(s.tur, (tur.get(s.tur) ?? 0) + s.kurus - s.iadeKurus);
        return { turToplam: kurusTablosu(Object.fromEntries(tur)), satirlar: liste(l.map((s) => ({ tur: s.tur, ...kimin(s.personelId), birim: s.birim, konu: s.konu, gun: s.gun, tutarKurus: s.kurus, iadeKurus: s.iadeKurus || null, bordroKalemi: s.bordroKalemi, uyari: s.uyari })), g) };
      }
      if (g.ne === "araclar" || g.ne === "gsm") {
        const son = new Map(v.zimmetler.filter((z) => !z.bitis).map((z) => [z.varlik_id, z]));
        return liste(v.varliklar.filter((x) => (x.tur === "ARAÇ") === (g.ne === "araclar") && (g.firmaId === null || x.firma_id === g.firmaId)).map((x) => ({ ...atla(x, "id", "tur"), ...kimin(son.get(x.id)?.personel_id ?? null), zimmetBaslangic: son.get(x.id)?.baslangic ?? null })), g);
      }
      if (g.ne === "saglik" || g.ne === "yolLojman") {
        const haklar = liste(v.haklar.filter((h) => gorunur(h.personel_id) && (h.tur === "SAĞLIK") === (g.ne === "saglik")).map((h) => ({ ...atla(h, "id", "personel_id", ...(g.ne === "saglik" ? ["kapsam", "belge_no", "aciklama"] as const : [])), ...kimin(h.personel_id) })), g);
        return g.ne === "yolLojman" ? haklar : { haklar, zeyiller: liste(v.zeyiller.filter((x) => gorunur(x.personel_id)).map((x) => ({ ...atla(x, "id", "personel_id", "aciklama"), ...kimin(x.personel_id) })), g) };
      }
      if (g.ne === "hediyeGiyim") {
        const d = new Map(v.destekler.map((x) => [x.id, x]));
        return liste(v.destekKisileri.filter((x) => gorunur(x.personel_id)).map((x) => ({ tur: d.get(x.destek_id)?.tur, ad: d.get(x.destek_id)?.ad, tarih: d.get(x.destek_id)?.tarih, odeme: d.get(x.destek_id)?.odeme, ...kimin(x.personel_id), hakKurus: x.hak_kurus, kullanilanKurus: x.kullanilan_kurus, teslim: x.teslim })), g);
      }
      return {
        uyarilar: v.uyarilar, cikistaAcikKalan: liste(v.acikKalanlar.filter((x) => gorunur(x.personelId)).map((x) => ({ ...kimin(x.personelId), cikis: x.cikis, konu: x.konu, aylikKurus: x.aylikKurus })), g),
        hakkiDolanKaydiYok: liste(v.eksikler.filter((x) => gorunur(x.personelId)).map((x) => ({ ...kimin(x.personelId), tur: x.tur, tutarKurus: x.tutarKurus, dolum: x.dolum })), g),
        limitVeCeza: liste(v.yansitmalar.filter((x) => (x.personelId === null ? g.firmaId === null || v.varliklar.some((y) => y.id === x.varlikId && y.firma_id === g.firmaId) : gorunur(x.personelId))).map((x) => ({ ...kimin(x.personelId), konu: x.konu, tutarKurus: x.kurus })), g),
      };
    },
  }),
  eksik_evrak: arac({
    modul: "Belgeler", etiket: "Eksik özlük evrakı", sayfa: "belge", girdi: z.object({ firmaId: firma, hepsi: z.boolean().optional().describe("true: eksiği olmayanlar da gelir"), ...daralt }),
    aciklama: "Çalışanların özlük dosyasında zorunlu belgelerden (sözleşme, kimlik, sağlık raporu gibi; liste ayarlardan gelir) hangilerinin eksik olduğu. Belgenin içeriği okunmaz, yalnız türü bilinir.",
    yurut: async (c, g) => firmalarca(c, g.firmaId, async (f) => {
      const v = await kanal<OzlukTakibi>(c, "ozluk:takip", f), eksikli = v.satirlar.filter((s) => s.eksik.length);
      return { zorunlu: v.zorunlu, calisan: v.satirlar.length, eksigiOlan: eksikli.length, satirlar: liste((g.hepsi ? v.satirlar : eksikli).map(({ turler: _t, ...s }) => ({ ...s, eksik: s.eksik.join(", ") || null })), g) };
    }),
  }),
  prim_calismalari: arac({
    modul: "Prim / İkramiye", etiket: "İkramiye ve merkez/depo primi", sayfa: "prim", girdi: z.object({ tur: z.enum(["IKRAMIYE", "MERKEZ_DEPO"]), calismaId: id.optional(), ...daralt }),
    aciklama: "İkramiye ya da merkez ve depo primi çalışmaları (mağaza primleri prim_ayi aracındadır). calismaId verilmezse çalışmaların listesi: ay, yöntem, senaryo durumu, kurallar, kişi sayısı, net toplam, durum (TASLAK, GÖNDERİLDİ) ve bordro önerisinin sonucu. calismaId ile kişi kişi performans, hesap özeti ve tutar gelir. Gönderilen tutar öneridir; onaylanmadan bordroya girmez.",
    async yurut(c, g) {
      if (!g.calismaId) return liste((await kanal<PrimCalismaOzeti[]>(c, "prim:calismaListe", g.tur)).map(({ oneri, ...x }) => ({ ...x, oneriBekleyen: oneri.bekleyen, oneriOnayli: oneri.onayli, oneriReddedilen: oneri.reddedilen })), { metin: g.metin });
      const v = await kanal<PrimCalismasi>(c, "prim:calismaGetir", g.calismaId);
      return { ...atla(v, "kisiler"), kisiler: liste(v.kisiler, g) };
    },
  }),
  ucret_kademeleri: arac({
    modul: "Ücretlendirme", etiket: "Ücret kademeleri ve bantları", sayfa: "ucretlendirme", girdi: z.object({ tarih: tarih.describe("Bandın geçerli olduğu gün, YYYY-AA-GG"), metin: daralt.metin }),
    aciklama: "Kademeler, verilen günde geçerli net ve brüt bantları (alt, orta, üst; aylık) ve hangi görevin hangi kademede olduğu, çalışan sayısıyla. Net bant yalnız net ücretle, brüt bant yalnız brüt ücretle karşılaştırılır.",
    async yurut(c, g) {
      const y = await kanal<UcretYapisi>(c, "ucret:yapi");
      return {
        kademeler: y.kademeler.flatMap((k) => (["NET", "BRÜT"] as const).map((t) => ({ kod: k.kod, ad: k.ad, bicim: t, ...(gecerliBant(k, t, g.tarih) ?? { yururluk: null }) }))).filter((x) => x.yururluk || x.bicim === "NET"),
        gorevler: liste(y.gorevler.map((x) => ({ gorev: x.ad, calisan: x.kisi, kademe: y.kademeler.find((k) => k.id === x.kademeId)?.kod ?? null })), { metin: g.metin }),
      };
    },
  }),
  kariyer: arac({
    modul: "Kariyer ve Yedekleme", etiket: "Kariyer, yedekleme, ayrılma oranı", sayfa: "kariyer",
    girdi: z.object({ ne: z.enum(["notlar", "basamaklar", "adaylar", "yedekleme", "ayrilma"]), yil: yil.optional().describe("notlar için"), sonAy: donem.optional().describe("ayrilma için: 12 aylık dönemin son ayı"), firmaId: firma.optional(), ...daralt }),
    aciklama: "notlar: yılın performans notları (A en iyi, D en düşük). basamaklar: görevden göreve kariyer basamakları ve koşulları. adaylar: basamağı olan çalışanlar, eksik koşulları, terfi ücreti önerisi ve ayrılma riski. yedekleme: kritik görevler, görevdekiler, halef adayları ve yedek gücü. ayrilma: 12 aylık işten ayrılma oranı; firma, lokasyon, görev ve ay kırılımıyla (nakiller sayılmaz).",
    async yurut(c, g) {
      const suzgec = { metin: g.metin, personelId: g.personelId }, firmada = <T extends { firmaId: number }>(l: T[]): T[] => (g.firmaId ? l.filter((x) => x.firmaId === g.firmaId) : l);
      if (g.ne === "notlar") {
        if (!g.yil) throw hatali("notlar için yil verin");
        return liste(firmada(await kanal<PerformansSatiri[]>(c, "kariyer:notlar", g.yil)).map((x) => atla(x, "aciklama")), suzgec);   // yazılı değerlendirme modele gitmez
      }
      if (g.ne === "basamaklar") return liste((await kanal<KariyerAdimi[]>(c, "kariyer:adimlar")).map((x) => atla(x, "kaynakAnahtar", "hedefAnahtar")), { metin: g.metin });
      if (g.ne === "adaylar") return liste(firmada(await kanal<KariyerAdayi[]>(c, "kariyer:adaylar")).map(({ ucret, eksikler, ...x }) => ({ ...x, eksikler: eksikler.map((e) => EKSIK_ADI[e]).join("; ") || "Süre ve not tamam", ...(ucret ?? {}) })), suzgec);
      if (g.ne === "yedekleme") {
        const l = firmada(await kanal<KritikGorev[]>(c, "kariyer:yedekler"));
        return { yedekGucuYuzde: yedekGucu(l), gorevler: liste(l.map((k) => ({ firma: k.firmaKod, lokasyon: k.lokasyonAd, gorev: k.gorevAd, gorevdekiler: k.gorevdekiler.join(", ") || null, hazirYedekVar: hazirAdayVar(k), adaylar: k.adaylar.map((a) => `${a.ad} (${a.ayrildi ? "işten ayrıldı" : HAZIRLIK_ADI[a.hazirlik]})`).join("; ") || null })), { metin: g.metin }) };
      }
      if (!g.sonAy) throw hatali("ayrilma için sonAy verin");
      return liste((await kanal<AyrilmaSatiri[]>(c, "kariyer:ayrilma", g.sonAy, g.firmaId ?? null)).map((x) => ({ ...x, oranYuzde: ayrilmaOrani(x, x.ayrilan) })), { metin: g.metin });
    },
  }),
  prim_kurallari: arac({
    modul: "Prim / İkramiye", etiket: "Prim kuralları ve sayım", sayfa: "prim", girdi: z.object({ ne: z.enum(["kurallar", "sayim", "durum"]), ...daralt }),
    aciklama: "kurallar: yeni ay için başlangıç şablonları (geçerlilik dönemleriyle); seçili ayın kendi kuralları için prim_ayi aracında ne=kurallar kullanın. sayim: sayım açığı borcu olan kişiler ve hareketleri. durum: mağaza primi, ikramiye ve merkez/depo priminde son çalışılan ay ve toplamlar.",
    async yurut(c, g) {
      if (g.ne === "durum") return kanal(c, "prim:ozetler");
      if (g.ne === "sayim") return derle(await kanal(c, "prim:sayim"), g);
      return kanal(c, "prim:parametreler");
    },
  }),
  satis_performansi: arac({
    modul: "Satış Geçmişi", etiket: "Satış performansı", sayfa: "satisGecmisi",
    girdi: z.object({ bas: donem.nullable().describe("null: ilk aydan"), bit: donem.nullable().describe("null: son aya kadar"), ne: z.enum(["kisiler", "magazalar", "urunler"]), metin: daralt.metin, aylik: z.boolean().optional().describe("true: toplamın yanında ay ay döküm") }),
    aciklama: "Satış geçmişi: satıcıların ya da mağazaların net satışı, kotası ve başarı yüzdesi; urunler ürün grubuna göre adet ve tutar verir. En çok satandan aza sıralıdır. Satıcının gün gün satışları için buradaki kisi değeri satis_kisi aracına verilir.",
    async yurut(c, g) {
      if (g.ne === "urunler") {
        const u = await kanal<SatisUrunOzeti>(c, "satis:urunler", g.bas, g.bit);
        return { aylar: u.aylar, gruplar: liste(u.gruplar.map((x) => ({ grup: x.grup, cinsiyet: x.cinsiyet, adet: toplaKurus(x.adet), netKurus: toplaKurus(x.net), ...(g.aylik ? { aylikAdet: x.adet, aylikNetKurus: x.net } : {}) })).sort((a, b) => b.netKurus - a.netKurus), g) };
      }
      const v = await kanal<SatisPerformansi>(c, "satis:performans", g.bas, g.bit);
      const sayi = (x: { net: number[]; kota: number[]; kotaliNet?: number[] }) => { const net = toplaKurus(x.net), kota = toplaKurus(x.kota); return { netKurus: net, kotaKurus: kota, basariYuzde: oran(x.kotaliNet ? toplaKurus(x.kotaliNet) : net, kota), ...(g.aylik ? { aylikNetKurus: x.net, aylikKotaKurus: x.kota } : {}) }; };
      const satirlar = g.ne === "kisiler" ? v.kisiler.map((k) => ({ kisi: k.kisi, ad: k.ad, sicil: k.sicil, personelId: k.personelId, magaza: k.magaza, calisiyor: k.calisiyor, ...sayi(k) })) : v.magazalar.map((m) => ({ ad: m.ad, satici: m.satici, ...sayi(m) }));
      return { aylar: v.aylar, veriOlanAylar: v.tumAylar, satirlar: liste([...satirlar].sort((a, b) => b.netKurus - a.netKurus), g) };
    },
  }),
  satis_kisi: arac({
    modul: "Satış Geçmişi", etiket: "Satıcının satışları", sayfa: "satisGecmisi", girdi: z.object({ kisi: z.string().min(1).max(120).describe("satis_performansi sonucundaki kisi değeri"), donem: donem.optional().describe("Verilirse o ayın gün ve ürün dökümü gelir") }),
    aciklama: "Bir satıcının ay ay satışı, iadesi, kotası, belge ve ürün adedi. donem verilirse o ayda gün gün, ürün ürün satışlar.",
    yurut: async (c, g) => liste(g.donem ? await kanal<unknown[]>(c, "satis:kisiGunleri", g.kisi, g.donem) : await kanal<unknown[]>(c, "satis:kisi", g.kisi), {}, 800),
  }),
  modul_onerileri: arac({
    modul: "Aylık Bordro", etiket: "Bordroya gönderilen öneriler", sayfa: "bordro", girdi: z.object({ firmaId: firma, yil, ay, ...daralt }),
    aciklama: "Prim gibi modüllerin bordroya gönderdiği ödeme önerileri ve durumları (bekliyor, uygulandı, reddedildi).",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => liste((await kanal<object[]>(c, "oneri:liste", f, g.yil, g.ay)).map((o) => atla(o, "dokumBaglantisi")), g)),
  }),
  odeme_takibi: arac({
    modul: "Aylık Bordro", etiket: "Birinci ve ikinci ödeme", sayfa: "bordro", girdi: z.object({ firmaId: firma, yil, ay, ...daralt, yalnizSorunlu: z.boolean().optional() }),
    aciklama: "Maaşın birinci ve ikinci ödemeye bölünmesi: son net, birinci ödeme (sabitlenmişse), ikinci ödeme, eksi fark ve çözümü.",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => {
      const v = await kanal<OdemeAyi>(c, "odeme:ay", f, g.yil, g.ay);
      return { bordroKilitli: v.bordroKilitli, satirlar: liste(v.satirlar.filter((s) => !g.yalnizSorunlu || s.cozulmemisEksi).map((s) => ({ ...s, kalemler: s.kalemler.filter((k) => k.sira === 2 || k.degisti).map((k) => `${k.ad}: ${tl(k.netKurus)} TL (${k.sira}. ödeme)`).join("; ") || null })), g) };
    }),
  }),
  ay_ayrintisi: arac({
    modul: "Ana Sayfa", etiket: "Ay hareketleri", sayfa: "ana", girdi: z.object({ firmaId: firma, yil, ay }),
    aciklama: "Ana sayfadaki ay ayrıntısı: son ayların kişi, brüt ve net gidişi, şubelerin bordro durumu, ay içinde işe girenler, ayrılanlar ve izne çıkanlar.",
    async yurut(c, g) { const v = await kanal<AnaOzetAyrinti>(c, "ozet:ayrinti", g.yil, g.ay, g.firmaId); return derle(v); },
  }),
  hukuk: arac({
    modul: "Hukuk İşleri", etiket: "İcra ve arabuluculuk", sayfa: "hukuk", girdi: z.object({ firmaId: firma, ne: z.enum(["icralar", "arabuluculuklar", "sureler"]), ...daralt, yalnizAcik: z.boolean().optional() }),
    aciklama: "icralar: icra ve nafaka dosyaları (borç, kesilen, kalan, cevap süresi). arabuluculuklar: başvuru, toplantı, anlaşma tutarı, vadeler ve kalemler. sureler: yaklaşan cevap, toplantı ve ödeme tarihleri.",
    async yurut(c, g) {
      const v = await kanal<HukukOzeti>(c, "hukuk:ozet", g.firmaId);
      if (g.ne === "sureler") return { bugun: v.bugun, sureler: liste(v.sureler, g) };
      if (g.ne === "icralar") return { bugun: v.bugun, icralar: liste(v.icralar.filter((i) => !g.yalnizAcik || i.durum !== "KAPANDI"), g) };
      return { bugun: v.bugun, arabuluculuklar: suz(v.arabuluculuklar.filter((a) => !g.yalnizAcik || !["KAPANDI", "ANLAŞMAMA"].includes(a.durum)), g).slice(0, 100) };
    },
  }),
  icra_gecmisi: arac({
    modul: "Hukuk İşleri", etiket: "İcra kesinti geçmişi", sayfa: "hukuk", girdi: z.object({ personelId: id }),
    aciklama: "Bir çalışanın icra ve nafaka dosyaları, ay ay yapılan kesintiler ve kapama yazıları.",
    yurut: (c, g) => kanal(c, "icra:gecmis", g.personelId),
  }),
  finans_odemeleri: arac({
    modul: "Finans", etiket: "Ödeme planı", sayfa: "finans",
    girdi: z.object({ firmaId: firma, baslangic: tarih.optional(), bitis: tarih.optional(), donem: donem.optional(), tur: z.enum(["MAAS_1", "MAAS_2", "TAZMINAT", "ARABULUCULUK", "ARABULUCU_UCRET", "ICRA", "BES", "SGK", "MUHTASAR", "DIGER"]).optional(), sadeceAcik: z.boolean().optional(), hareketler: z.boolean().optional().describe("true: yapılmış ödemeler (banka, dekont) de gelir"), ...daralt }),
    aciklama: "Finans ödeme planı: maaş, tazminat, arabuluculuk, icra, BES, SGK, muhtasar ve diğer ödemelerin vadesi, tutarı, ödenen ve kalan; geciken ve bu haftaki toplamlar, tür ve ay kırılımı. baslangic ve bitis vade tarihidir.",
    async yurut(c, g) {
      const v = await kanal<FinansOzeti>(c, "finans:ozet", { firmaId: g.firmaId, baslangic: g.baslangic ?? null, bitis: g.bitis ?? null, donem: g.donem ?? null, tur: g.tur ?? null, sadeceAcik: g.sadeceAcik ?? false });
      const { satirlar, hareketler, ayAkisi, ...ust } = v;
      return { ...ust, ayAkisi: ayAkisi.map((a) => ({ ...a, dagilim: kurusTablosu(a.dagilim) })), satirlar: liste(satirlar.map((s) => atla(s, "kaynakAnahtar", "kaynakId", "firmaUnvan")), g), ...(g.hareketler ? { hareketler: liste(hareketler, { metin: g.metin }) } : {}) };
    },
  }),
  maas_listesi: arac({
    modul: "Maaş Listesi", etiket: "Maaş listesi", sayfa: "maasListesi", girdi: z.object({ firmaId: firma, yil, ay, odeme: z.enum(["TUMU", "BIRINCI", "IKINCI"]), ...daralt }),
    aciklama: "Bankaya gidecek maaş listesi: kişi başına ödenecek tutar, banka adı ve durum (hazır, IBAN eksik, IBAN hatalı, arabuluculuk nedeniyle hariç, eksi fark); banka ve şube toplamları. IBAN numarası gelmez.",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => {
      const { satirlar, bankaOzeti, subeOzeti, ...ust } = await kanal<{ satirlar: unknown[]; bankaOzeti: unknown[]; subeOzeti: unknown[] }>(c, "finans:maasListesi", f, g.yil, g.ay, g.odeme);
      return { ...ust, bankaOzeti: liste(bankaOzeti), subeOzeti: liste(subeOzeti), satirlar: liste(satirlar, g) };
    }),
  }),
  tahakkuk_kesinti: arac({
    modul: "Tahakkuk & Kesintiler", etiket: "Tahakkuk ve kesintiler", sayfa: "tahakkuk", girdi: z.object({ firmaId: firma, yil, ay, ...daralt }),
    aciklama: "Muhasebe için şube ve grup bazında tahakkuk icmali (brüt, SGK, vergi, damga, net, işveren maliyeti) ile kişi bazında avans, BES, nafaka, haciz ve diğer kesintiler. metin ve personelId yalnız kesinti listesini daraltır.",
    async yurut(c, g) { const { kesintiler, ...v } = await kanal<{ kesintiler: unknown[] }>(c, "muhasebe:tahakkuk", g.firmaId, g.yil, g.ay); return { ...derle(v) as Kayit, kesintiler: liste(kesintiler, g) }; },
  }),
  konsolide_maliyet: arac({
    modul: "Konsolide Maliyet", etiket: "Konsolide maliyet", sayfa: "konsolide", girdi: z.object({ firmaId: firma, yil, ay: ay.optional().describe("Verilmezse bütün yıl, ay ay ve departman kırılımıyla") }),
    aciklama: "Firmaların toplam personel maliyeti yan yana: bordro, SGK, vergi, yan haklar, tazminat, mesai, prim, ciro ve maliyet/ciro oranı. ay verilmezse yıllık gidiş ve departman maliyeti gelir.",
    yurut: async (c, g) => derle(g.ay ? await kanal(c, "muhasebe:konsolide", g.firmaId, g.yil, g.ay) : await kanal(c, "muhasebe:yillik", g.firmaId, g.yil)),
  }),
  magaza_reel_maliyet: arac({
    modul: "Mağaza Reel Maliyet", etiket: "Mağaza reel maliyet", sayfa: "reelMaliyet", girdi: z.object({ firmaId: firma, yil, ay, dagilim: z.enum(["FIILI", "KADRO"]).optional().describe("FIILI: çalışılan mağazaya göre (varsayılan) · KADRO: karttaki mağazaya göre"), metin: daralt.metin }),
    aciklama: "Mağaza başına personel maliyeti, ciro, kota, başarı, kişi sayısı, norm kadro, prim, mesai ve personel maliyeti/ciro oranı; bölge, il, konsept ve m2 bilgisiyle.",
    async yurut(c, g) { const { satirlar, ...v } = await kanal<ReelMaliyetVerisi>(c, "muhasebe:reel", g.firmaId, g.yil, g.ay, g.dagilim ?? "FIILI"); return { ...v, satirlar: liste(satirlar, g) }; },
  }),
  maliyet_girdileri: arac({
    modul: "Konsolide Maliyet", etiket: "Yan hak ve ciro girişleri", sayfa: "konsolide", girdi: z.object({ firmaId: firma, yil, ay, metin: daralt.metin }),
    aciklama: "Maliyet raporlarına elle girilen yan hak giderleri (yemek, yol ve benzeri) ile mağaza ve online ciro, kota ve satış adedi.",
    async yurut(c, g) { return { yanHaklar: liste(await kanal<unknown[]>(c, "muhasebe:yanHakListe", g.firmaId, g.yil, g.ay), g), ticari: liste(await kanal<unknown[]>(c, "muhasebe:ticariListe", g.firmaId, g.yil, g.ay), g) }; },
  }),
  beyanname_ozeti: arac({
    modul: "Beyannameler", etiket: "Beyanname özeti", sayfa: "beyanname", girdi: z.object({ firmaId: firma, yil, ay, ne: z.enum(["muhsgk", "aphb"]) }),
    aciklama: "muhsgk: muhtasar ve prim hizmet beyannamesinin gelir vergisi, damga, çalışan ve SGK özeti ile bordro karşılaştırması. aphb: şube, belge türü ve kanun numarasına göre bildirge toplamları (kişi, gün, prime esas kazanç, 14857 indirimi). Kişi listesi gelmez.",
    yurut: (c, g) => firmalarca(c, g.firmaId, async (f) => {
      if (g.ne === "muhsgk") return derle(atla(await kanal<MuhsgkVerisi>(c, "beyanname:muhsgk", f, g.yil, g.ay), "liste"));
      const v = await kanal<AphbVerisi>(c, "beyanname:aphb", f, g.yil, g.ay);
      return { durum: v.durum, unvan: v.unvan, uyarilar: v.uyarilar, subeler: v.subeler.map((s) => ({ kod: s.subeKod, ad: s.subeAd, isyeriSicili: s.isyeri ? "tanımlı" : "eksik", uyarilar: s.uyarilar, bildirgeler: s.bildirgeler.map((b) => ({ ...atla(b, "sigortalilar"), kisi: b.sigortalilar.length })) })) };
    }),
  }),
  taseron: arac({
    modul: "Taşeron Personel", etiket: "Taşeron", sayfa: "taseron",
    girdi: z.object({ ne: z.enum(["ozet", "donem", "faturalar", "sgkMutabakat"]), firmaId: firma.optional(), iliskiId: id.optional().describe("ozet sonucundaki iliskiId; ozet dışındakiler için gerekir"), bas: onAlti.optional().describe("ozet ve donem için: fatura döneminin ilk günü, ayın 1'i ya da 16'sı"), donem: donem.optional().describe("sgkMutabakat için"), ...daralt }),
    aciklama: "Taşeron firmalar. ozet: ilişkiler, sözleşmeler, fiyat sürümleri ve 15 günlük dönemlerin hesap/fatura durumu. donem: bir dönemin kişi başına gün, mesai, tutar hesabı ve faturayla farkı. faturalar: girilmiş faturalar. sgkMutabakat: puantaj günü ile SGK hizmet listesi karşılaştırması.",
    async yurut(c, g) {
      if (g.ne === "ozet") {
        if (!g.bas) throw hatali("ozet için bas gerekir (ayın 1'i ya da 16'sı)");
        return firmalarca(c, g.firmaId ?? null, async (f) => { const v = await kanal<TaseronOzeti>(c, "taseron:ozet", f, g.bas); return { ...v, sozlesmeler: v.sozlesmeler.map((s) => atla(s, "dosyaYolu")) }; });
      }
      if (!g.iliskiId) throw hatali("Bu bölüm için iliskiId gerekir; önce ozet ile bul");
      if (g.ne === "faturalar") return liste(await kanal<unknown[]>(c, "taseron:faturalar", g.iliskiId), {});
      if (g.ne === "donem") {
        if (!g.bas) throw hatali("donem için bas gerekir (ayın 1'i ya da 16'sı)");
        const v = await kanal<TaseronDonemHesabi>(c, "taseron:donem", g.iliskiId, g.bas);
        return { ...v, hesap: v.hesap ? { ...v.hesap, satirlar: liste(v.hesap.satirlar, g) } : null, satirlar: g.metin || g.personelId ? liste(v.satirlar, g) : { toplam: v.satirlar.length, not: "Gün gün kayıt için metin ya da personelId ver." } };
      }
      if (!g.donem) throw hatali("sgkMutabakat için donem gerekir");
      return derle(await kanal(c, "taseron:sgkMutabakat", g.iliskiId, g.donem), { metin: g.metin });
    },
  }),
  multinet: arac({
    modul: "Multinet / Yemek", etiket: "Multinet ve yemek", sayfa: "yhMultinet",
    girdi: z.object({ ne: z.enum(["yukleme", "ekler", "ayrilis", "defter", "kartlar", "siparisler", "yuklemeKontrol", "tarife"]), firmaId: firma, yil, ay: ay.optional().describe("yukleme, ekler, ayrilis ve yuklemeKontrol için gerekir"), ...daralt }),
    aciklama: "yukleme: ayın yemek ve yol yüklemesi (kişi başına gün, tutar, mahsup, yüklenecek). ekler: ek yüklemeler. ayrilis: ayrılanların geri çekilecek bakiyesi. defter: kişi ve ay bazında yüklenen, mahsup, geri çekim. kartlar: kimin kartı var (numara gelmez). siparisler: Multinet siparişleri ve faturaları. yuklemeKontrol: dosyaya girecek toplam ve kartı eksik kişiler. tarife: günlük tutarlar ve üst sınırlar.",
    async yurut(c, g) {
      if (g.ne === "tarife") return liste(await kanal<unknown[]>(c, "yemek:tarife"));
      const aylik = ["yukleme", "ekler", "ayrilis", "yuklemeKontrol"].includes(g.ne);
      if (aylik && !g.ay) throw hatali(`${g.ne} için ay gerekir`);
      return firmalarca(c, g.firmaId, async (f) => {
        const v = await (g.ne === "kartlar" ? kanal<unknown>(c, "yemek:kartlar", f) : aylik ? kanal<unknown>(c, `yemek:${g.ne}`, f, g.yil, g.ay) : kanal<unknown>(c, `yemek:${g.ne}`, f, g.yil));
        if (g.ne === "kartlar") return liste((v as Array<{ kartMaske: string | null }>).map((k) => ({ ...atla(k, "kartNo", "kartMaske"), kartVar: Boolean(k.kartMaske) })), g);
        return derle(v, g);
      });
    },
  }),
  organizasyon: arac({
    modul: "Organizasyon", etiket: "Organizasyon ve görevler", sayfa: "organizasyon", girdi: z.object({ ne: z.enum(["sema", "gorevTanimi", "eksikler"]), firmaId: firma.optional(), gorevId: id.optional().describe("gorevTanimi için; sema sonucundaki görev id'si"), metin: daralt.metin }),
    aciklama: "sema: departman, birim ve görev ağacı (bağlı olduğu görev, seviye, kişi sayısı). gorevTanimi: bir görevin tanımı, sorumlulukları ve yetkileri. eksikler: görevsiz personel, tanımı ya da SGK kodu olmayan görevler.",
    async yurut(c, g) {
      if (g.ne === "gorevTanimi") { if (!g.gorevId) throw hatali("gorevTanimi için gorevId gerekir"); return kanal(c, "org:tanimListe", g.gorevId); }
      if (g.ne === "eksikler") return derle(await kanal(c, "org:kontrol", g.firmaId ?? null));
      const v = await kanal<{ birimler: Array<Kayit & { id: number }>; gorevler: Array<Kayit & { id: number }> }>(c, "org:sema", g.firmaId ?? null), b = new Map(v.birimler.map((x) => [x.id, x.ad])), r = new Map(v.gorevler.map((x) => [x.id, x.ad]));
      return { birimler: liste(v.birimler.map((x) => ({ id: x.id, firma_id: x.firma_id, tip: x.tip, kod: x.kod, ad: x.ad, ust: b.get(x.ust_id as number), aktif: x.aktif ? null : false })), g), gorevler: liste(v.gorevler.map((x) => ({ id: x.id, kod: x.kod, ad: x.ad, birim: b.get(x.birim_id as number), bagliOldugu: r.get(x.bagli_gorev_id as number), seviye: x.seviye, sgkMeslekKodu: x.sgk_meslek_kodu, kisi: x.personel_sayisi, aktif: x.aktif ? null : false })), g) };
    },
  }),
  is_analizi: arac({
    modul: "İş Analizi", etiket: "İş analizi", sayfa: "isAnalizi", girdi: z.object({ ne: z.enum(["rapor", "surecler"]), firmaId: firma.optional(), birimId: id.optional(), surecId: id.optional(), gorevId: id.optional(), metin: daralt.metin }),
    aciklama: "rapor: görev başına iş yükü (saat, tam zamanlı kişi karşılığı, doluluk), iş sınıfı ve otomasyon payları, sahipsiz işler. surecler: süreçler, işler ve iş akışları.",
    async yurut(c, g) {
      if (g.ne === "rapor") return derle(await kanal(c, "isa:rapor", g.firmaId ?? null, { birimId: g.birimId ?? null, surecId: g.surecId ?? null, gorevId: g.gorevId ?? null }), { metin: g.metin });
      return derle(await kanal(c, "isa:ozet", g.firmaId ?? null), { metin: g.metin });
    },
  }),
  sgk_raporlari: arac({
    modul: "SGK Raporlu Günler", etiket: "SGK raporları", sayfa: "sgkRapor", girdi: z.object({ bas: tarih.optional(), bit: tarih.optional(), firmaId: firma.optional(), eslesmeyen: z.boolean().optional().describe("true: yalnız çalışanla eşleşmeyenler"), dosyalar: z.boolean().optional().describe("true: rapor yerine okunan dosyalar ve okuma sorunları"), ...daralt }),
    aciklama: "SGK'dan gelen iş göremezlik raporları: kişi, başlangıç, bitiş, gün, vaka türü ve izne işlenip işlenmediği.",
    async yurut(c, g) {
      if (g.dosyalar) return liste(await kanal<unknown[]>(c, "sgkrapor:dosyalar"), { metin: g.metin });
      const v = await kanal<{ kesildi: boolean; satirlar: Array<Kayit & { personel: Array<{ id: number; ad: string; subeAd?: string | null; lokasyonAd?: string | null }> }> }>(c, "sgkrapor:liste", { bas: g.bas ?? null, bit: g.bit ?? null, firmaId: g.firmaId ?? null, eslesmeyen: g.eslesmeyen ?? false });
      return { kesildi: v.kesildi, raporlar: liste(v.satirlar.map(({ personel, tesisKodu: _t, bransKodu: _b, ...s }) => ({ personelId: g.personelId && personel.some((p) => p.id === g.personelId) ? g.personelId : personel[0]?.id ?? null, ...s, lokasyon: personel[0]?.lokasyonAd ?? personel[0]?.subeAd ?? null })), g) };
    },
  }),
  kisi_gecmisi: arac({
    modul: "Personel", etiket: "Kişi geçmişi", sayfa: "personel", girdi: z.object({ personelId: id, ne: z.enum(["degisiklikler", "firmaGecisi", "belgeler", "cikis"]) }),
    aciklama: "Bir çalışanın degisiklikler: giriş, lokasyon, şube, görev, ücret ve çıkış hareketleri. firmaGecisi: önceki kart, kıdemin devam edip etmediği, çakışan kartlar. belgeler: özlük dosyasındaki belge adları. cikis: kaydedilmiş çıkış hesabı (kıdem, ihbar, izin ücreti); kaydı yoksa boş döner.",
    async yurut(c, g) {
      const k = { degisiklikler: "personel:gecmis", firmaGecisi: "personel:gecis", belgeler: "ozluk:liste", cikis: "cikis:getir" }[g.ne];
      return derle(await kanal(c, k, g.personelId)) ?? { not: "Kayıtlı çıkış hesabı yok." };
    },
  }),
  kisi_kartlari: arac({
    modul: "Kişi Kartları", etiket: "Kişi kartları", sayfa: "kisiler", girdi: z.object({ metin: daralt.metin, kisiId: id.optional().describe("Verilirse kişinin bütün firmalardaki çalışma dönemleri") }),
    aciklama: "Kişinin firmalardan bağımsız tek kartı: hangi firmalarda çalıştığı, son bordro dönemi. kisiId ile bütün çalışma dönemleri (firma, şube, giriş, çıkış, ücret) gelir.",
    yurut: async (c, g) => (g.kisiId ? liste(await kanal<unknown[]>(c, "kisi:istihdamlar", g.kisiId)) : liste((await kanal<object[]>(c, "kisi:liste")).map((k) => atla(k, "telefon", "eposta", "adres", "notlar")), g, 200)),
  }),
  lokasyonlar: arac({
    modul: "Parametreler", etiket: "Lokasyon kataloğu", sayfa: "parametreler", girdi: z.object({ firmaId: firma.optional(), metin: daralt.metin }),
    aciklama: "Mağaza, merkez ve depoların nitelikleri: birim, konsept, kategori, bölge, il, m2, norm kadro, durum ve lokasyon grupları.",
    yurut: async (c, g) => liste((await kanal<Array<{ firma_id: number; gruplar: Array<{ tipAd: string; grupAd: string }> }>>(c, "lokasyon:katalog")).filter((l) => !g.firmaId || l.firma_id === g.firmaId).map((l) => ({ ...l, gruplar: l.gruplar.map((x) => `${x.tipAd}: ${x.grupAd}`).join("; ") || null })), g, 500),
  }),
  belge_ve_dokumanlar: arac({
    modul: "Dokümanlar", etiket: "Belgeler ve dokümanlar", sayfa: "dokuman", girdi: z.object({ ne: z.enum(["dokumanlar", "sablonlar"]), firmaId: firma, metin: daralt.metin }),
    aciklama: "dokumanlar: ofis dokümanlarının klasörü, adı, sürümü ve son değişikliği. sablonlar: Belgeler ekranındaki sözleşme, yazı ve tutanak şablonları. Dosya içeriği okunmaz.",
    yurut: async (c, g) => liste(await kanal<unknown[]>(c, g.ne === "sablonlar" ? "sablon:liste" : "dokuman:liste", g.firmaId), g),
  }),
  takvim: arac({
    modul: "Takvim", etiket: "Takvim", sayfa: "ofisTakvim", girdi: z.object({ bas: tarih, son: tarih, metin: daralt.metin }),
    aciklama: "Ofis takvimi: etkinlik, görev, tatil, izin, ödeme vadesi, hukuki süre ve evrak bitişleri. Aralık en çok 400 gündür.",
    yurut: async (c, g) => liste((await kanal<object[]>(c, "takvim:ofis", { bas: g.bas, son: g.son })).map((o) => atla(o, "renk", "duzenlenebilir", "tumGun")), g),
  }),
  calisma_alanlari: arac({
    modul: "Çalışma Alanları", etiket: "Çalışma alanları", sayfa: "calismaAlanlari", girdi: z.object({ alanId: id.optional().describe("Verilirse alanın görevleri, notları, kararları ve formları") }),
    aciklama: "Kullanıcının çalışma alanları; alanId ile görevler (durum, son tarih, atanan), not başlıkları, dosya adları, kararlar ve formlar.",
    async yurut(c, g) {
      if (!g.alanId) return liste(await kanal<unknown[]>(c, "alan:liste"));
      const [a, i] = await Promise.all([kanal<object>(c, "alan:ac", g.alanId), kanal<{ kararlar: unknown; formlar: unknown }>(c, "alan:icerik", { alanId: g.alanId })]);
      return { ...derle(atla(a, "duzenle", "yonet")) as Kayit, kararlar: i.kararlar, formlar: i.formlar };
    },
  }),
  degisiklik_kayitlari: arac({
    modul: "Ayarlar", etiket: "Değişiklik kayıtları", sayfa: "ayarlar", girdi: z.object({ tablo: z.string().max(64).optional().describe("Tek kaydın geçmişi için tablo adı, ör. personel, avans, personel_izni"), kayitId: id.optional().describe("tablo ile birlikte"), adet: z.number().int().min(1).max(300).optional().describe("tablo verilmezse son kaç değişiklik (varsayılan 50)"), metin: daralt.metin }),
    aciklama: "Denetim izi: kim, ne zaman, neyi değiştirdi; eski ve yeni değerleriyle. tablo ve kayitId ile tek kaydın geçmişi, verilmezse programdaki son değişiklikler.",
    async yurut(c, g) {
      if (Boolean(g.tablo) !== Boolean(g.kayitId)) throw hatali("tablo ve kayitId birlikte verilmeli");
      // Performans ve halef açıklaması yazılı değerlendirmedir, modele gitmez.
      const coz = (v: unknown): unknown => { try { return JSON.parse(typeof v === "string" ? v : JSON.stringify(v ?? null), (a, x) => (a === "notAciklamasi" ? undefined : x)); } catch { return v; } };
      const l = await (g.tablo ? kanal<Kayit[]>(c, "denetim:kayit", g.tablo, g.kayitId) : kanal<Kayit[]>(c, "denetim:son", g.adet ?? 50));
      return suz(l.map((s) => ({ ...s, eski: coz(s.eski), yeni: coz(s.yeni) })), { metin: g.metin }).slice(0, 300);
    },
  }),
  veri_kaynaklari: arac({
    modul: "Veri Kaynakları", etiket: "Veri kaynakları", sayfa: "veriKaynaklari", girdi: z.object({}),
    aciklama: "Bağlı klasör ve dosyaların durumu: son çekim, satır sayısı, hata ve bekleyen dosyalar.",
    async yurut(c) { const v = await kanal<{ kaynaklar: Array<{ dosyalar: Array<{ ad: string; durum: string; degisim: string }> }> }>(c, "vk:liste"); return v.kaynaklar.map((k) => ({ ...atla(k, "klasor"), dosyalar: k.dosyalar.slice(0, 50).map((d) => `${d.ad} (${d.durum}, ${d.degisim})`) })); },
  }),
  kayitlar: arac({
    modul: "Tanımlar", etiket: "Program kayıtları", sayfa: "tanimlar", girdi: z.object({ tablo: z.enum(Object.keys(TABLOLAR) as [string, ...string[]]), suzgec: z.record(z.string().regex(/^[a-z_0-9]+$/), z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional().describe("Kolon eşitliği, ör. {\"firma_id\": 3}"), metin: daralt.metin }),
    aciklama: "Programın temel kayıtlarını ham hâliyle okur; başka araç yetmediğinde kullan. odeme_tanimi ve kesinti_tanimi: bordro ödeme ve kesinti kalemlerinin kuralları. istihdam_gecmisi: çalışma dönemleri. parametre_seti: yasal parametre kayıtları. Diğerleri: firma, şube, lokasyon, personel, izin, avans, icra, arabuluculuk ve taşeron kayıtları.",
    yurut: async (c, g) => liste(await kanal<unknown[]>(c, "kayit:liste", g.tablo, g.suzgec ?? {}, ["id"]), { metin: g.metin }),
  }),
  veritabani_semasi: arac({
    modul: "Database", etiket: "Veritabanı şeması", sayfa: null, girdi: z.object({ metin: z.string().max(60).optional().describe("Tablo adından parça; verilirse kolonları da gelir") }),
    aciklama: "Veritabanındaki tabloların adları; metin verilirse eşleşen tabloların kolonları ve bağlantıları. sql_sorgula aracından önce kullan.",
    async yurut(c, g) {
      const s = await kanal<{ tablolar: Array<{ ad: string; tur: string; satirSayisi: number | null; kolonlar: Array<{ ad: string; tip: string }>; iliskiler: Array<{ kolon: string; hedefTablo: string; hedefKolon: string }> }> }>(c, "db:sema");
      if (!g.metin) return s.tablolar.map((t) => `${t.ad}${t.tur === "GÖRÜNÜM" ? " (görünüm)" : ""}`);
      return s.tablolar.filter((t) => t.ad.includes(g.metin!.toLowerCase())).slice(0, 40).map((t) => ({ ad: t.ad, satir: t.satirSayisi, kolonlar: t.kolonlar.filter((k) => !gizliAlan(k.ad)).map((k) => `${k.ad} ${k.tip}`).join(", "), baglantilar: t.iliskiler.map((i) => `${i.kolon} → ${i.hedefTablo}.${i.hedefKolon}`) }));
    },
  }),
  sql_sorgula: arac({
    modul: "Database", etiket: "SQL sorgusu", sayfa: null, girdi: z.object({ sql: z.string().min(1).max(20_000), sinir: z.number().int().min(1).max(1000).optional().describe("En çok satır; varsayılan 200") }),
    aciklama: "Başka hiçbir araç yetmediğinde PostgreSQL'de tek bir SELECT çalıştırır (salt okunur, yalnız Database ekranı yetkisi olan kullanıcı). Önce veritabani_semasi ile kolonlara bak. Para kolonları kuruştur; sonuç kolonunun adı _kurus ile bitmeli ki TL'ye çevrilsin. TC, IBAN, SGK sicil ve kart numarası kolonları kullanılamaz.",
    async yurut(c, g) {
      if (GIZLI_SQL.test(g.sql)) throw hatali("TC, IBAN, SGK sicil ve kart numarası ile yazılı değerlendirme kolonları asistana kapalıdır; bu kolonlar olmadan yaz.");
      const r = await kanal<{ kolonlar: string[]; satirlar: unknown[][]; kesildi: boolean }>(c, "db:sorgu", g.sql, {}, g.sinir ?? 200);
      return { kesildi: r.kesildi, ...liste(r.satirlar.map((s) => Object.fromEntries(r.kolonlar.map((k, i) => [k, GIZLI_SQL.test(k) ? null : s[i]]))), {}, 1000) };
    },
  }),
  izin_gunu_hesapla: arac({
    modul: "İzin & Avans", etiket: "İzin günü hesabı", sayfa: "izin", girdi: z.object({ tur: z.string().max(40).describe("YILLIK, RAPOR, ÜCRETSİZ gibi izin türü"), baslangic: tarih, bitis: tarih.describe("İznin son günü") }),
    aciklama: "Verilen aralığın programın kuralıyla kaç izin günü ettiğini hesaplar (yıllık izinde hafta tatili ve bayramlar düşülür). Kayıt açmaz.",
    yurut: async (c, g) => ({ gun: await kanal(c, "izin:gunOner", g.tur, g.baslangic, g.bitis) }),
  }),
};

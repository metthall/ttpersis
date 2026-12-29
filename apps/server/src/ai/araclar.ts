/**
 * Asistanın araçları. Her araç programın var olan bir OKUMA kanalını, soruyu soran kullanıcının yetkisi ve firma kapsamıyla çağırır;
 * kullanıcının göremediğini asistan da göremez. Yazan kanal bu listeye eklenmez: değişiklik ileride öneri + onay yoluyla gelecek.
 * Sonuç modele gitmeden önce `veriSuz` ile TC ve IBAN'dan arındırılır.
 */
import { gizliAlan, veriSuz, type AjanAraci, type AracCagrisi, type AracSonucu, type AracTanimi, type Skill } from "@bordro/ai";
import { pivotla, TAM_MODEL, type ModelSonucu, type ModelSorgusu } from "@bordro/db/veri-modeli";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { sorguSema } from "../rpc/model.js";
import { raporIstegi } from "../rpc/rapor.js";
import { KANALLAR } from "../rotalar/rpc.js";
import type { Ctx } from "../sunucu.js";
import { KANAL_IZIN } from "../yetki/kanal-izin.js";

interface Arac {
  /** Ekrandaki kısa ad */
  etiket: string;
  /** Kaynağın açıldığı modül (moduller.ts kimliği) */
  sayfa: string | null;
  aciklama: string;
  girdi: z.ZodObject;
  yurut(c: Ctx, g: never, skiller: readonly Skill[]): Promise<unknown>;
  /** Araç başarılı olunca ekranda gösterilecek şey. Yalnız TARİF gider; ekran veriyi kullanıcının kendi yetkisiyle yeniden okur. */
  gorsel?(g: never): Gorsel;
}
/** grafik: sohbette çizilir · ekran: Veri Modeli bu sorguyla açılır (hiçbir şey kaydedilmez) */
export interface Gorsel { tur: "grafik" | "ekran"; baslik: string; gorunum: string; firmaId: number | null; sorgu: ModelSorgusu }
const arac = <S extends z.ZodObject>(a: { etiket: string; sayfa: string | null; aciklama: string; girdi: S; yurut(c: Ctx, g: z.infer<S>, skiller: readonly Skill[]): Promise<unknown>; gorsel?(g: z.infer<S>): Gorsel }): Arac => a as unknown as Arac;

/** Kanalı `rpcRotasi` ile aynı izin kapısından geçirerek çağırır. */
async function kanal<T>(c: Ctx, ad: string, ...a: unknown[]): Promise<T> {
  const izin = KANAL_IZIN[ad];
  if (!izin) throw new HttpHatasi(403, "izin-yok", `Bu kanal için yetki tanımı yok (${ad})`);
  for (const iz of izin.gerek) if (!izinVar(c.kimlik!, iz)) throw new HttpHatasi(403, "izin-yok", `Kullanıcının bu bilgi için izni yok (${iz})`);
  return await KANALLAR[ad]!(c, a) as T;
}

type Kayit = Record<string, unknown>;
const tl = (kurus: unknown): string => new Decimal(Number(kurus ?? 0)).div(100).toFixed(2);
/** `{ad: kuruş}` → `{ad: "TL"}`; sıfırlar atılır. */
const kurusTablosu = (o: unknown): Record<string, string> => Object.fromEntries(Object.entries((o ?? {}) as Record<string, number>).filter(([, v]) => v).map(([k, v]) => [k, tl(v)]));
/** Uzun listeler sütun adları tekrar etmeden gider. */
function tablo(satirlar: unknown[]): { kolonlar: string[]; satirlar: unknown[][] } {
  const temiz = satirlar.map((s) => veriSuz(s) as Kayit);
  const kolonlar = [...new Set(temiz.flatMap((s) => Object.keys(s)))];
  return { kolonlar, satirlar: temiz.map((s) => kolonlar.map((k) => s[k] ?? null)) };
}
const kucuk = (v: unknown): string => String(v ?? "").toLocaleLowerCase("tr");
/** İzin yoksa o bilgi olmadan sürdürülür (ör. şube adları). */
const varsa = <T>(s: Promise<T[]>): Promise<T[]> => s.catch((e) => { if (e instanceof HttpHatasi && e.durum === 403) return []; throw e; });

const id = z.number().int().positive();
const yil = z.number().int().min(2000).max(2100), ay = z.number().int().min(1).max(12);
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-AA-GG");
const tutar = z.number().min(0).max(1e10);

const modelSorgu = sorguSema.omit({ hesaplananlar: true });
const EN_COK_SERI = 40;
const SORGU_NOTU = "sorgu, veri_sorgula aracındaki gibidir; ayrıca sutunlar verilirse o alanın her değeri ayrı seri (çizgi, sütun grubu) olur.";

const PERSONEL_LISTE = ["id", "firma_id", "sube_id", "lokasyon_id", "ad", "soyad", "sicil_no", "grup", "ucret_kurus", "ucret_sekli", "tahakkuk_sekli", "ise_giris", "isten_cikis"];
interface BordroSatiri extends Kayit { personelId: number; subeId: number; lokasyonId: number | null; ucretKurus: number; avansKurus: number; puantaj: Kayit; sonuc: Record<string, string> | null; icra?: Kayit; tekrar: Record<string, { kurus: number; donem: string }>; sgkDevir?: Kayit }
interface BordroAyi extends Kayit { durum: string; uyarilar: string[]; satirlar: BordroSatiri[]; kullanilanOdemeler: string[]; kullanilanKesintiler: string[] }

const satirOzeti = (s: BordroSatiri, ucret: boolean): Kayit => ({
  personelId: s.personelId, istihdamId: s.istihdamId, ad: `${s.ad} ${s.soyad}`, sube: s.subeAdi, lokasyon: s.lokasyonAdi || null, grup: s.grup === "NORMAL" ? null : s.grup,
  iseGiris: s.iseGiris, istenCikis: s.istenCikis, primGunu: s.puantaj.primGunu, fm1Saat: Number(s.puantaj.fm1Saat) || null, fm2Saat: Number(s.puantaj.fm2Saat) || null,
  izin: s.izin ? JSON.stringify(s.izin) : null, kayitli: s.kayitli ? null : false, hata: s.hata,
  ...(ucret ? {
    ucretKurus: s.ucretKurus, ucretSekli: s.ucretSekli === "AYLIK" ? null : s.ucretSekli, devirMatrah: s.devirMatrah, devirKaynagi: s.devirKaynagi,
    odemeler: Object.entries(kurusTablosu(s.puantaj.odemeler)).map(([a, t]) => `${a}: ${t}`).join("; ") || null,
    kesintiler: Object.entries(kurusTablosu(s.puantaj.kesintiler)).map(([a, t]) => `${a}: ${t}`).join("; ") || null,
    brutToplam: s.sonuc?.brutToplam, sgkMatrahi: s.sonuc?.sgkMatrahi, netOdenecek: s.sonuc?.netOdenecek, toplamMaliyet: s.sonuc?.toplamMaliyet,
  } : {}),
});
function satirAyrintisi(s: BordroSatiri, ucret: boolean): Kayit {
  const { icra, tekrar, sgkDevir, puantaj, ...diger } = s;
  const { odemeler, kesintiler, ...puan } = puantaj;
  if (!ucret) { const { ucretKurus: _u, avansKurus: _a, sonuc: _s, devirMatrah: _d, auDevirMatrah: _m, ...acik } = diger; return { ...acik, puantaj: { ...puan, ucretKurus: null } }; }
  const bakiye = (l: unknown) => (l as Array<{ yil: number; ay: number; kurus: number }> | undefined)?.map((b) => ({ donem: `${b.yil}-${String(b.ay).padStart(2, "0")}`, tutar_tl: tl(b.kurus) }));
  return {
    ...diger, puantaj: { ...puan, odemeler: kurusTablosu(odemeler), kesintiler: kurusTablosu(kesintiler) },
    icraKesintileri: kurusTablosu(icra), tekrarEdenKalemler: Object.fromEntries(Object.entries(tekrar ?? {}).map(([k, v]) => [k, `${tl(v.kurus)} (${v.donem})`])),
    ...(sgkDevir ? { sgkTavanDevri: { gelen: bakiye(sgkDevir.gelen), kalan: bakiye(sgkDevir.kalan), kullanilanKurus: sgkDevir.kullanilanKurus, yeniKurus: sgkDevir.yeniKurus } } : {}),
  };
}

export const ARACLAR: Record<string, Arac> = {
  firmalar: arac({
    etiket: "Firmalar ve şubeler", sayfa: "firmalar", girdi: z.object({ yerler: z.boolean().optional().describe("true: şube ve lokasyonlar da gelir") }),
    aciklama: "Kullanıcının görebildiği firmaları kimlikleriyle listeler. Diğer araçların istediği firmaId buradan alınır. yerler: true verilirse şube ve lokasyonlar da gelir.",
    async yurut(c, g) {
      const sec = (l: Kayit[], ...a: string[]) => tablo(l.map((s) => Object.fromEntries(a.map((k) => [k, s[k]]))));
      const firmalar = sec(await kanal<Kayit[]>(c, "kayit:liste", "firma", {}, ["id"]), "id", "kod", "unvan");
      if (!g.yerler) return { firmalar };
      const [sube, lokasyon] = await Promise.all([kanal<Kayit[]>(c, "kayit:liste", "sube", {}, ["id"]), kanal<Kayit[]>(c, "kayit:liste", "lokasyon", {}, ["id"])]);
      return { firmalar, subeler: sec(sube, "id", "firma_id", "kod", "ad"), lokasyonlar: sec(lokasyon, "id", "firma_id", "kod", "ad") };
    },
  }),
  personel_ara: arac({
    etiket: "Personel listesi", sayfa: "personel",
    girdi: z.object({ metin: z.string().max(80).optional().describe("Ad, soyad ya da sicil numarasından parça"), firmaId: id.optional(), subeId: id.optional(), lokasyonId: id.optional(), durum: z.enum(["calisan", "ayrilan", "hepsi"]).optional().describe("Verilmezse çalışanlar") }),
    aciklama: "Çalışanları ada, sicile, firmaya, şubeye ya da lokasyona göre bulur; en çok 200 kişi döner, toplam sayı ayrıca verilir. Kişiyle ilgili diğer araçlar için personelId buradaki id'dir. TC ile arama yapılamaz.",
    async yurut(c, g) {
      const suzgec = { ...(g.firmaId ? { firma_id: g.firmaId } : {}), ...(g.subeId ? { sube_id: g.subeId } : {}), ...(g.lokasyonId ? { lokasyon_id: g.lokasyonId } : {}) };
      const bugun = istanbulGunu(), aranan = kucuk(g.metin).split(/\s+/).filter(Boolean), durum = g.durum ?? "calisan";
      const [ham, subeler, lokasyonlar] = await Promise.all([kanal<Kayit[]>(c, "kayit:liste", "personel", suzgec, ["ad", "soyad"]), varsa(kanal<Kayit[]>(c, "kayit:liste", "sube", {}, ["id"])), varsa(kanal<Kayit[]>(c, "kayit:liste", "lokasyon", {}, ["id"]))]);
      const adlar = (l: Kayit[]) => new Map(l.map((x) => [x.id, x.ad]));
      const s = adlar(subeler), l = adlar(lokasyonlar);
      const uyan = ham.filter((p) => {
        const ayrildi = Boolean(p.isten_cikis) && String(p.isten_cikis) < bugun;
        if (durum !== "hepsi" && ayrildi !== (durum === "ayrilan")) return false;
        const m = kucuk(`${p.ad} ${p.soyad} ${p.sicil_no ?? ""}`);
        return aranan.every((x) => m.includes(x));
      });
      return { toplam: uyan.length, gosterilen: Math.min(uyan.length, 200), personel: tablo(uyan.slice(0, 200).map((p) => ({ ...Object.fromEntries(PERSONEL_LISTE.map((k) => [k, p[k]])), sube: s.get(p.sube_id), lokasyon: l.get(p.lokasyon_id) }))) };
    },
  }),
  personel_karti: arac({
    etiket: "Personel kartı", sayfa: "personel", girdi: z.object({ personelId: id }),
    aciklama: "Bir çalışanın kart bilgileri (ücret, grup, giriş ve çıkış, görev, izin devri, BES ve benzeri) ile son altı ayın bordro özeti.",
    async yurut(c, g) {
      const kart = await kanal<Kayit>(c, "kayit:getir", "personel", g.personelId);
      const gecmis = await varsa(kanal<Kayit[]>(c, "bordro:gecmis", g.personelId));
      const ucret = izinVar(c.kimlik!, "alan.ucret");
      return { kart, sonBordrolar: ucret ? gecmis : gecmis.map(({ brutToplamKurus: _b, netOdenecekKurus: _n, ...s }) => s) };
    },
  }),
  ay_ozeti: arac({
    etiket: "Ay özeti", sayfa: "ana", girdi: z.object({ yil, ay }),
    aciklama: "Bir ayda firmaların durumu: çalışan sayısı, bordrosu kaydedilmiş kişi, bordro durumu (başlanmadı, taslak, kısmi, kilitli), giren, çıkan, eksik IBAN sayısı, izin ve avans kaydı sayısı.",
    yurut: (c, g) => kanal(c, "ozet:ana", g.yil, g.ay),
  }),
  bordro_ayi: arac({
    etiket: "Aylık bordro", sayfa: "bordro", girdi: z.object({ firmaId: id, yil, ay, personelId: id.optional().describe("Verilirse yalnız bu kişinin bütün kalemleri ayrıntılı gelir"), subeId: id.optional(), lokasyonId: id.optional() }),
    aciklama: "Bir firmanın bir aydaki bordrosu; tutarları programın bordro motoru hesaplar. personelId verilmezse kişi başına özet satır, toplamlar ve programın uyarıları gelir. personelId verilirse brüt, SGK, vergi, istisna, devir, izin, ödeme ve kesinti kalemlerinin tamamı gelir. Taslak ayın rakamları değişebilir.",
    async yurut(c, g) {
      const b = await kanal<BordroAyi>(c, "bordro:getir", g.firmaId, g.yil, g.ay), ucret = izinVar(c.kimlik!, "alan.ucret");
      const satirlar = b.satirlar.filter((s) => (!g.personelId || s.personelId === g.personelId) && (!g.subeId || s.subeId === g.subeId) && (!g.lokasyonId || s.lokasyonId === g.lokasyonId));
      const ust = { firmaId: g.firmaId, donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`, durum: b.durum, ...(ucret ? {} : { not: "Kullanıcının ücret görme izni yok; tutarlar verilmedi." }) };
      if (g.personelId) return { ...ust, satirlar: satirlar.map((s) => satirAyrintisi(s, ucret)) };
      const topla = (k: string) => satirlar.reduce((t, s) => t.plus(s.sonuc?.[k] ?? 0), new Decimal(0)).toFixed(2);
      return {
        ...ust, kisi: new Set(satirlar.map((s) => s.personelId)).size, satirSayisi: satirlar.length, hataliSatir: satirlar.filter((s) => s.hata).length, uyarilar: b.uyarilar,
        ...(ucret ? { toplam: Object.fromEntries(["brutToplam", "isciSgk", "isciIssizlik", "odenecekGv", "damga", "sairKesinti", "netOdenecek", "isverenSgk", "isverenIssizlik", "isverenIstisna", "toplamMaliyet"].map((k) => [k, topla(k)])) } : {}),
        satirlar: tablo(satirlar.map((s) => satirOzeti(s, ucret))),
      };
    },
  }),
  rapor: arac({
    etiket: "Rapor", sayfa: "rapor", girdi: z.object({ firmaId: id.nullable().describe("null: kullanıcının görebildiği bütün firmalar"), istek: raporIstegi }),
    aciklama: "Rapor Merkezi'ndeki hazır raporları çalıştırır. Türler: maliyet (ay, şube, lokasyon ya da kişi kırılımıyla toplam maliyet), karsilastirma (iki ayın bordrosu), turnover (giren, çıkan, devir oranı), kalem (ödeme ve kesinti kalemleri), mesaiDevamsizlik, tesvik, karsilik (kıdem ve izin karşılığı), izin, avans, ucret (ücret değişiklikleri), personel (liste), demografi, karne (bir kişinin yılı), fis (muhasebe fişi taslağı). bas ve son dönemleri YYYY-AA, tarihler YYYY-AA-GG biçimindedir. En çok 300 satır döner; toplam satırı her zaman tamdır.",
    async yurut(c, g) {
      if (g.istek.tur === "banka") throw new HttpHatasi(422, "gecersiz-girdi", "Banka listesi IBAN içerdiği için asistana kapalıdır; kullanıcı Rapor Merkezi'nden alabilir.");
      const r = await kanal<{ baslik: string; kolonlar: Array<{ alan: string; baslik: string }>; satirlar: Kayit[]; toplam: Kayit | null; uyarilar: string[] }>(c, "rapor:getir", g.firmaId, g.istek);
      const k = r.kolonlar.filter((x) => !gizliAlan(x.alan)), sec = (s: Kayit) => k.map((x) => s[x.alan] ?? null);
      return { baslik: r.baslik, satirSayisi: r.satirlar.length, kolonlar: k.map((x) => x.baslik), satirlar: r.satirlar.slice(0, 300).map(sec), toplam: r.toplam ? sec(r.toplam) : null, uyarilar: r.uyarilar, ...(r.satirlar.length > 300 ? { not: "İlk 300 satır gösteriliyor." } : {}) };
    },
  }),
  izin_durumu: arac({
    etiket: "Yıllık izin durumu", sayfa: "izin", girdi: z.object({ firmaId: id.nullable(), tarih, personelId: id.optional() }),
    aciklama: "Belirli bir tarihteki yıllık izin hakkı, devir, kullanılan ve kalan gün; program kuralıyla hesaplanır. personelId verilmezse firmadaki herkes gelir.",
    yurut: async (c, g) => tablo(await kanal<unknown[]>(c, "izin:yillik", g.firmaId, g.tarih, g.personelId)),
  }),
  izin_kayitlari: arac({
    etiket: "İzin kayıtları", sayfa: "izin", girdi: z.object({ firmaId: id.nullable(), yil, personelId: id.optional() }),
    aciklama: "Bir yılın izin, rapor ve ücretsiz izin kayıtları (tür, başlangıç, bitiş, gün, açıklama).",
    yurut: async (c, g) => tablo((await kanal<Kayit[]>(c, "izin:liste", g.firmaId, g.yil)).filter((s) => !g.personelId || Number(s.personel_id) === g.personelId)),
  }),
  avans_kayitlari: arac({
    etiket: "Avans kayıtları", sayfa: "izin", girdi: z.object({ firmaId: id.nullable(), yil, personelId: id.optional() }),
    aciklama: "Kesinti dönemi verilen yıla düşen avanslar (tarih, tutar, kesinti dönemi, açıklama).",
    yurut: async (c, g) => tablo((await kanal<Kayit[]>(c, "avans:liste", g.firmaId, g.yil)).filter((s) => !g.personelId || Number(s.personel_id) === g.personelId)),
  }),
  hizli_hesap: arac({
    etiket: "Bordro motoru", sayfa: "ana",
    girdi: z.object({
      yil, ay, ucret: tutar.optional().describe("Aylık net ücret (TL)"), aylikBrut: tutar.optional().describe("Aylık brüt ücret (TL); verilirse ucret yerine bu kullanılır"),
      primGunu: z.number().int().min(0).max(30).optional(), grup: z.enum(["NORMAL", "ENGELLİ", "EMEKLİ", "KAPICI", "ÇIRAK", "YÖNETİM"]).optional(), engelliDerece: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
      fm1Saat: z.number().min(0).max(300).optional().describe("%50 zamlı fazla mesai saati"), fm2Saat: z.number().min(0).max(300).optional().describe("%100 zamlı fazla mesai saati"),
      odemeler: z.array(z.object({ ad: z.string().max(60), tutar, brutMu: z.boolean(), sgkLi: z.boolean() })).max(20).optional(),
      sairKesinti: tutar.optional(), devirMatrah: tutar.optional().describe("Önceki ayların birikmiş gelir vergisi matrahı"), auDevirMatrah: tutar.optional().describe("Önceki ayların birikmiş asgari ücret matrahı"),
      isverenIstisnaOrani: z.enum(["0", "0.02", "0.05"]).optional().describe("İşveren SGK indirimi; verilmezse 0.02"),
    }),
    aciklama: "Programın bordro motoruyla tek kişilik hesap: netten brüte (ucret) ya da brütten nete (aylikBrut). Hiçbir şey kaydetmez. Yıl içi bir ayda doğru gelir vergisi için devirMatrah ve auDevirMatrah gerekir.",
    async yurut(c, g) {
      if (g.ucret === undefined && g.aylikBrut === undefined) throw new HttpHatasi(422, "gecersiz-girdi", "ucret ya da aylikBrut verilmeli");
      const m = (v: number | undefined) => String(v ?? 0);
      const girdi = { yil: g.yil, ay: g.ay, ucret: m(g.ucret ?? g.aylikBrut), aylikBrut: g.aylikBrut === undefined ? null : m(g.aylikBrut), grup: g.grup ?? "NORMAL", primGunu: g.primGunu ?? 30, engelliDerece: g.engelliDerece ?? null, fm1Saat: m(g.fm1Saat), fm2Saat: m(g.fm2Saat), odemeler: (g.odemeler ?? []).map((o) => ({ ...o, tutar: m(o.tutar) })), sairKesinti: m(g.sairKesinti), devirMatrah: m(g.devirMatrah), auDevirMatrah: m(g.auDevirMatrah), isverenIstisnaOrani: g.isverenIstisnaOrani ?? "0.02" };
      return { girdi, sonuc: await kanal(c, "motor:hesapla", girdi) };
    },
  }),
  yasal_parametreler: arac({
    etiket: "Yasal parametreler", sayfa: "parametreler", girdi: z.object({ yil, ay }),
    aciklama: "Programdaki yasal değerler: asgari ücret, SGK taban ve tavanı, gelir vergisi dilimleri, damga oranı, engelli indirimi, kıdem tavanı.",
    async yurut(c, g) {
      const p = await kanal<{ setler: Array<{ baslangic: string }>; kidemTavani: Array<[string, string]> }>(c, "motor:parametreler"), d = `${g.yil}-${String(g.ay).padStart(2, "0")}`;
      const set = p.setler.filter((s) => s.baslangic <= d).at(-1);
      if (!set) throw new HttpHatasi(422, "gecersiz-girdi", `Programda ${d} için yasal değer tanımlı değil`);
      return { donem: d, ...set, kidemTavani: p.kidemTavani.filter(([b]) => b <= d).at(-1) ?? "tanımlı değil" };
    },
  }),
  cikis_onizle: arac({
    etiket: "Çıkış hesabı", sayfa: "personel", girdi: z.object({ personelId: id, cikisTarihi: tarih, cikisKodu: z.string().max(10).describe("SGK çıkış kodu, ör. 03 istifa, 04 işveren feshi"), kidemHak: z.boolean().optional(), ihbarHak: z.boolean().optional() }),
    aciklama: "Çalışan verilen tarihte ayrılsaydı kıdem, ihbar ve izin ücretinin ne olacağını programın kuralıyla hesaplar. Hiçbir şey kaydetmez.",
    yurut: (c, { personelId, ...g }) => kanal(c, "cikis:onizle", personelId, g),
  }),
  veri_modeli: arac({
    etiket: "Veri modeli", sayfa: "veriModeli", girdi: z.object({}),
    aciklama: "Serbest sorgu için kullanılabilecek tabloları ve alanları listeler. veri_sorgula aracından önce çağrılır.",
    async yurut(c) {
      const t = await kanal<{ tablolar: Array<{ id: string; olgu: boolean; alanlar: string[] }> }>(c, "model:tanim");
      const tam = new Map(TAM_MODEL.map((x) => [x.id, x]));
      return t.tablolar.map((x) => { const m = tam.get(x.id)!; return { id: x.id, ad: m.ad, kaynakOlabilir: x.olgu, aciklama: m.aciklama, iliskili: m.iliskiler.map((i) => i.hedef), alanlar: m.alanlar.filter((a) => x.alanlar.includes(a.id)).map((a) => [a.id, a.ad, a.tur, a.veriTuru].join(" | ")) }; });
    },
  }),
  veri_sorgula: arac({
    etiket: "Veri sorgusu", sayfa: "veriModeli", girdi: z.object({ firmaId: id.nullable(), sorgu: sorguSema.omit({ sutunlar: true, hesaplananlar: true }) }),
    aciklama: "Hazır rapor yetmediğinde veri modelinde gruplama ve toplama yapar. kaynak bir olgu tablosudur; boyutlar kırılım, olculer toplanacak alanlardır. sirala.kolon: b0, b1 boyut sırası, o0, o1 ölçü sırası. Para değerleri TL'dir.",
    async yurut(c, g) {
      const r = await kanal<{ kolonlar: Array<{ anahtar: string; ad: string; alan?: string }>; satirlar: Kayit[]; kesildi: boolean }>(c, "model:sorgula", g.firmaId, { ...g.sorgu, limit: g.sorgu.limit ?? 500 });
      const k = r.kolonlar.filter((x) => !gizliAlan((x.alan ?? "").split(".").at(-1)!));
      return { kolonlar: k.map((x) => x.ad), satirlar: r.satirlar.map((s) => k.map((x) => s[x.anahtar] ?? null)), kesildi: r.kesildi };
    },
  }),
  grafik_goster: arac({
    etiket: "Grafik", sayfa: "veriModeli",
    girdi: z.object({
      baslik: z.string().min(1).max(120), tur: z.enum(["cizgi", "sutun", "sutunYigin", "cubuk", "pasta", "halka"]).describe("cizgi: zaman içinde değişim · sutun: karşılaştırma · sutunYigin: üst üste toplam · cubuk: uzun adlı sıralama · pasta, halka: tek ölçünün payları"),
      firmaId: id.nullable(), sorgu: modelSorgu,
    }),
    aciklama: `Veri modelinden okuduğu veriyi sohbette grafik olarak gösterir ve aynı rakamları sana döndürür. ${SORGU_NOTU} boyutlar yatay eksendir. Zaman içinde karşılaştırma örneği (her mağaza ayrı çizgi): kaynak bordro, boyutlar [bordro.donem], sutunlar [bordro.lokasyon], olculer [{alan: bordro.maliyet, toplama: toplam}], filtreler [{alan: bordro.donem, op: arasinda, deger: [2026-01, 2026-11]}, {alan: bordro.lokasyonIl, op: esit, deger: ...}]. Süzgeç değerlerinin programdaki yazımından emin değilsen önce veri_sorgula ile o alanın değerlerine bak.`,
    async yurut(c, g) {
      const payli = g.tur === "pasta" || g.tur === "halka";
      if (!g.sorgu.olculer.length || !g.sorgu.boyutlar.length) throw new HttpHatasi(422, "gecersiz-girdi", "Grafik için en az bir boyut ve bir ölçü gerekir");
      if (payli && (g.sorgu.olculer.length > 1 || g.sorgu.sutunlar?.length)) throw new HttpHatasi(422, "gecersiz-girdi", "Pasta ve halka tek ölçü ister, sutunlar almaz");
      const r = await kanal<ModelSonucu>(c, "model:sorgula", g.firmaId, grafikSorgusu(g.sorgu)), p = pivotla(r);
      if (!p.satirlar.length) throw new HttpHatasi(422, "bos", "Bu süzgeçlerle kayıt yok, grafik gösterilmedi. Dönemi ve süzgeç değerlerinin yazımını denetle.");
      const seri = p.kolonlar.filter((k) => k.tur !== "boyut").length;
      if (r.kesildi || seri > EN_COK_SERI || (payli && p.satirlar.length > EN_COK_SERI)) throw new HttpHatasi(422, "cok-buyuk", `Grafik okunamayacak kadar kalabalık (${seri} seri, ${p.satirlar.length} satır). Süzgeç ekle ya da daha geniş bir kırılım seç.`);
      return { gosterildi: true, kolonlar: p.kolonlar.map((k) => k.ad), satirlar: p.satirlar.slice(0, 400).map((s) => p.kolonlar.map((k) => s[k.anahtar] ?? null)), ...(p.satirlar.length > 400 ? { not: "Grafikte hepsi var, burada ilk 400 satır." } : {}) };
    },
    gorsel: (g) => ({ tur: "grafik", baslik: g.baslik, gorunum: g.tur, firmaId: g.firmaId, sorgu: grafikSorgusu(g.sorgu) }),
  }),
  veri_modeli_hazirla: arac({
    etiket: "Veri modeli", sayfa: "veriModeli",
    girdi: z.object({ baslik: z.string().min(1).max(120), gorunum: z.enum(["tablo", "bar", "line", "donut", "kpi"]).describe("bar: çubuk · line: çizgi · donut: halka"), firmaId: id.nullable().describe("null: Tüm firmalar"), sorgu: modelSorgu }),
    aciklama: `Kullanıcı Veri Modeli ekranının hazırlanmasını ya da değiştirilmesini isterse ekranı bu tablo, alan, süzgeç ve grafik türüyle açar. Hiçbir şey kaydetmez. ${SORGU_NOTU} Ekrandaki sorguyu değiştirirken <program> bölümündeki sorgudan başla, yalnız isteneni değiştir. Kullanıcı yalnız grafik görmek istiyorsa grafik_goster kullan.`,
    async yurut(c, g) {
      const r = await kanal<ModelSonucu>(c, "model:sorgula", g.firmaId, g.sorgu);
      return { hazirlandi: true, satirSayisi: pivotla(r).satirlar.length, kesildi: r.kesildi };
    },
    gorsel: (g) => ({ tur: "ekran", baslik: g.baslik, gorunum: g.gorunum, firmaId: g.firmaId, sorgu: g.sorgu }),
  }),
  veri_kontrol: arac({
    etiket: "Veri kontrolü", sayfa: "ayarlar", girdi: z.object({}),
    aciklama: "Programın tutarlılık kurallarını çalıştırır ve sorunlu kayıt sayılarını döndürür (yalnız yetkili kullanıcı).",
    async yurut(c) {
      if (!c.kimlik!.tumFirmalar) throw new HttpHatasi(403, "izin-yok", "Veri kontrolü bütün firmaları kapsar; tüm firmalara yetki gerekir");
      return kanal(c, "uygulama:veriKontrol");
    },
  }),
  skill_oku: arac({
    etiket: "Yöntem", sayfa: null, girdi: z.object({ ad: z.string().max(60) }),
    aciklama: "Listedeki bir skill'in yöntemini okur. Kullanıcının isteği bir skill'in açıklamasına uyuyorsa işe başlamadan önce çağır.",
    async yurut(_c, g, skiller) {
      const s = skiller.find((x) => x.ad === g.ad);
      if (!s) throw new HttpHatasi(422, "gecersiz-girdi", `Skill yok: ${g.ad}. Olanlar: ${skiller.map((x) => x.ad).join(", ")}`);
      return s.metin;
    },
  }),
};

const grafikSorgusu = (s: z.infer<typeof modelSorgu>): ModelSorgusu => ({ ...s, limit: s.limit ?? 5000 });

/** Aracın ekranda göstereceği şey; aracın görseli yoksa ya da girdi bozuksa null. */
export function aracGorseli(ad: string, girdi: unknown): Gorsel | null {
  const a = Object.hasOwn(ARACLAR, ad) ? ARACLAR[ad]! : null, g = a?.gorsel ? a.girdi.safeParse(girdi) : null;
  return g?.success ? a!.gorsel!(g.data as never) : null;
}

export const istanbulGunu = (d = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);

/** Modele verilen araç listesi; yetkiye göre DEĞİŞMEZ (değişirse geçmiş geçersiz olur), yetki çağrı anında denetlenir. */
export const ARAC_TANIMLARI: AracTanimi[] = Object.entries(ARACLAR).map(([ad, a]) => {
  const { $schema: _s, ...girdi } = z.toJSONSchema(a.girdi, { io: "input" }) as Kayit;
  return { ad, aciklama: a.aciklama, girdi };
});

/** Aynı liste, Claude Agent ve ChatGPT üyeliği için. */
export const AJAN_ARACLARI: AjanAraci[] = Object.entries(ARACLAR).map(([ad, a]) => ({ ad, aciklama: a.aciklama, sekil: a.girdi.shape, girdi: ARAC_TANIMLARI.find((x) => x.ad === ad)!.girdi }));

const EN_UZUN = 150_000;
export async function aracYurut(c: Ctx, skiller: readonly Skill[], cagri: AracCagrisi): Promise<AracSonucu> {
  const a = Object.hasOwn(ARACLAR, cagri.ad) ? ARACLAR[cagri.ad]! : null;
  if (!a) return { metin: `Bilinmeyen araç: ${cagri.ad}`, hata: true };
  const g = a.girdi.safeParse(cagri.girdi);
  if (!g.success) return { metin: `Geçersiz girdi: ${g.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "girdi"} ${i.message}`).join("; ")}`, hata: true };
  try {
    const ham = await a.yurut(c, g.data as never, skiller);
    const metin = typeof ham === "string" ? ham : JSON.stringify(veriSuz(ham) ?? null);
    if (metin.length > EN_UZUN) return { metin: `Sonuç çok büyük (${metin.length} karakter). Firma, şube, kişi ya da dönem vererek daraltın.`, hata: true };
    return { metin, hata: false };
  } catch (e) {
    if (e instanceof HttpHatasi) return { metin: String(veriSuz(e.message)), hata: true };
    c.log("hata", "asistan aracı çalışmadı", { istekId: c.istekId, arac: cagri.ad, hata: (e as Error).message });
    return { metin: "Bu bilgi şu an okunamadı (sunucu hatası).", hata: true };
  }
}

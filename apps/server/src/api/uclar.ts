/** Dış API uçları: yalnız okuma. Ad, TC ve ücret yalnız `bordro` grubundadır (varsayılan kapalı, Claude/MCP aracı yok); IBAN ve icra hiçbir uçta yok. Hesap yapılmaz; kayıtlı sonuç ve izin kuralları aynen kullanılır. */
import type { Istemci } from "@bordro/db-pg";
import { API_GRUPLARI, type ApiGrubu } from "@bordro/db/tipler";
import { PARAMETRE_SETLERI, type Decimal } from "@bordro/motor";
import { HttpHatasi, type Kimlik } from "../kimlik.js";
import { izinOzelKanallari } from "../rpc/izin-ozel.js";

export interface ApiAnahtari { id: number; ad: string; firmalar: number[] | null; gruplar: string[]; dakikaSiniri: number; bitis: string }
export interface UcGirdisi { q: Istemci; anahtar: ApiAnahtari; params: Record<string, string>; sorgu: URLSearchParams; kalan: number }
export interface UcYaniti { govde: Record<string, unknown>; kayit: number; firmaId?: number }
interface Uc { desen: string; grup: ApiGrubu | null; yurut(g: UcGirdisi): Promise<UcYaniti> }

const RAPORLAR: ReadonlyArray<readonly [string, string]> = [
  ["maliyet", "Maliyet Raporu"], ["karsilastirma", "Aydan Aya Karşılaştırma"], ["kalem", "Ek Ödeme & Kesinti"], ["karne", "Kişi 12 Ay Karnesi"], ["banka", "Banka Ödeme Listesi"], ["fis", "Muhasebe Fişi Taslağı"],
  ["personel", "Personel Listesi"], ["turnover", "Giriş/Çıkış & Turnover"], ["demografi", "Kadro & Demografi (%3)"], ["ucret", "Ücret Değişim Geçmişi"],
  ["izin", "İzin Dökümü"], ["mesaiDevamsizlik", "Fazla Mesai (270s) & Devam"], ["avans", "Avans Dökümü"], ["tazminat", "Tazminat Bordrosu"], ["karsilik", "Tazminat ve İzin Yükü"], ["tesvik", "SGK Teşvik Kazancı"],
];

const kimlikNo = (v: string | undefined, ad: string): number => {
  if (!/^[1-9]\d{0,14}$/.test(v ?? "")) throw new HttpHatasi(400, "gecersiz-parametre", `${ad} geçersiz`);
  return Number(v);
};
const firmaNo = (g: UcGirdisi): number => {
  const f = kimlikNo(g.params.firma, "firma");
  if (g.anahtar.firmalar && !g.anahtar.firmalar.includes(f)) throw new HttpHatasi(403, "firma-izni-yok", "Bu anahtarın firmaya erişimi yok", { firmaId: f });
  return f;
};
/** Sayfalı liste: `limit` (varsayılan 100, en çok 500) ve `imlec` (son kaydın kimliği). `kosul` $3'ten başlayan değerleri kullanır. */
async function liste(g: UcGirdisi, sutunlar: string, tablo: string, kosul: string, degerler: unknown[], firmaId?: number): Promise<UcYaniti> {
  const l = g.sorgu.get("limit") ?? "100", i = g.sorgu.get("imlec");
  if (!/^\d{1,3}$/.test(l) || Number(l) < 1 || Number(l) > 500) throw new HttpHatasi(400, "gecersiz-parametre", "limit 1 ile 500 arasında olmalı");
  const sinir = Number(l), bas = i === null ? 0 : kimlikNo(i, "imlec");
  const r = (await g.q.query<{ id: number }>(`SELECT ${sutunlar} FROM ${tablo} WHERE id > $1 AND ${kosul} ORDER BY id LIMIT $2`, [bas, sinir + 1, ...degerler])).rows;
  const veri = r.slice(0, sinir);
  return { govde: { veri, sonraki_imlec: r.length > sinir ? veri.at(-1)!.id : null }, kayit: veri.length, ...(firmaId ? { firmaId } : {}) };
}
async function firmaListesi(g: UcGirdisi, tablo: "sube" | "lokasyon", sutunlar: string): Promise<UcYaniti> {
  const f = firmaNo(g);
  if (!(await g.q.query("SELECT 1 FROM firma WHERE id = $1", [f])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  return liste(g, sutunlar, tablo, "firma_id = $3", [f], f);
}

const kurus = (d: Decimal): number => d.times(100).round().toNumber();
function parametreler(yilMetni: string | undefined): UcYaniti {
  if (!/^20\d\d$/.test(yilMetni ?? "")) throw new HttpHatasi(400, "gecersiz-parametre", "yil geçersiz");
  const setler = PARAMETRE_SETLERI.filter((s) => s.baslangic.startsWith(`${yilMetni}-`));
  if (!setler.length) throw new HttpHatasi(404, "bulunamadi", `${yilMetni} yılı için tanımlı parametre yok`);
  const veri = setler.map((s) => ({
    baslangic: s.baslangic, asgari_ucret_brut_kurus: kurus(s.asgariBrut), sgk_taban_kurus: kurus(s.sgkTaban), sgk_tavan_kurus: kurus(s.sgkTavan), damga_orani: s.damgaOrani.toString(),
    gelir_vergisi_dilimleri: s.gvDilimleri.map(([ust, oran], i, l) => ({ ust_sinir_kurus: i === l.length - 1 ? null : kurus(ust), oran: oran.toString() })),
    isci_sgk_orani: s.gruplar.NORMAL!.isciSgk.toString(), isci_issizlik_orani: s.gruplar.NORMAL!.isciIssizlik.toString(), kaynak: s.kaynak,
  }));
  return { govde: { yil: Number(yilMetni), para_birimi: "kuruş (100 kuruş = 1 TL)", veri }, kayit: veri.length };
}

/** İzin hesabı ekranla aynı işlevden gelir; anahtarın firması önce denetlenir. Yetkisiz personel "yok" gibi yanıtlanır (varlığı sızmasın). */
async function izinBakiye(g: UcGirdisi): Promise<UcYaniti> {
  const id = kimlikNo(g.params.personel, "personel");
  const p = (await g.q.query<{ firma_id: number; bugun: string }>("SELECT firma_id, to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS bugun FROM personel WHERE id = $1", [id])).rows[0];
  if (!p || (g.anahtar.firmalar && !g.anahtar.firmalar.includes(p.firma_id))) throw new HttpHatasi(404, "bulunamadi", "Personel bulunamadı");
  const k: Kimlik = { kullaniciId: 0, kullaniciAdi: "api", adSoyad: "", rol: "", izinler: new Set(["izin.oku"]), tumFirmalar: false, firmalar: new Set([p.firma_id]), oturumId: 0, csrf: "", parolaDegistirmeli: false };
  const y = (await izinOzelKanallari.izinYillik(g.q, k, [p.firma_id, p.bugun, id]))[0];
  if (!y) throw new HttpHatasi(404, "bulunamadi", "Personel çalışmıyor; izin bakiyesi yok");
  return { govde: { personel_id: id, firma_id: p.firma_id, tarih: p.bugun, kidem_yili: y.kidemYili, devir_gun: y.devirGun, hak_edilen_gun: y.hakEdilen, kullanilan_gun: y.kullanilan, kalan_gun: y.kalan }, kayit: 1, firmaId: p.firma_id };
}

const BORDRO_TUTARLARI = [
  ["aylik_brut", "aylikBrut"], ["fazla_mesai_brut", "fazlaMesaiBrut"], ["diger_odeme_brut", "sairOdemeBrut"], ["brut_toplam", "brutToplam"], ["sgk_matrahi", "sgkMatrahi"], ["isci_sgk", "isciSgk"], ["isci_issizlik", "isciIssizlik"],
  ["gv_matrahi", "gvMatrahi"], ["gelir_vergisi", "gelirVergisi"], ["asgari_ucret_istisnasi", "asgariIstisna"], ["odenecek_gelir_vergisi", "odenecekGv"], ["damga_vergisi", "damga"], ["diger_kesinti", "sairKesinti"], ["net_odenecek", "netOdenecek"],
  ["isveren_sgk", "isverenSgk"], ["isveren_issizlik", "isverenIssizlik"], ["isveren_istisnasi", "isverenIstisna"], ["toplam_maliyet", "toplamMaliyet"],
] as const;
const tutarSql = (alan: string) => `(b.sonuc->>'${alan}')::numeric`;
/** Maliyet saklanan kalemlerden toplanır (`maliyetiTazele` ile aynı kural: eski kilitli aylarda işsizlik ve istisna eksikti). */
const bordroTutarSql = (alan: string) => (alan === "toplamMaliyet"
  ? `COALESCE(${tutarSql("brutToplam")} + ${tutarSql("isverenSgk")} + COALESCE(${tutarSql("isverenIssizlik")}, 0) - COALESCE(${tutarSql("isverenIstisna")}, 0), ${tutarSql(alan)})`
  : tutarSql(alan));
/**
 * Bir firmanın bir ayı. Yalnız kilitli (kesinleşmiş) şubeler; `durum=hepsi` taslakları da verir (taslak satır son kayıttır, ekran açılınca yeniden hesaplanabilir).
 * Ücret: o aya özel girilmişse o, yoksa dönemin ya da kartın ücreti (`ucret_kaynagi`); kart ücreti GÜNCELDİR, geçmiş ayda farklı olabilir.
 */
async function bordro(g: UcGirdisi): Promise<UcYaniti> {
  const f = firmaNo(g), { yil = "", ay = "" } = g.params, durum = g.sorgu.get("durum") ?? "kilitli";
  if (!/^20\d\d$/.test(yil) || !/^([1-9]|1[0-2])$/.test(ay)) throw new HttpHatasi(400, "gecersiz-parametre", "yil ya da ay geçersiz (ör. 2026/11)");
  if (durum !== "kilitli" && durum !== "hepsi") throw new HttpHatasi(400, "gecersiz-parametre", "durum kilitli ya da hepsi olmalı");
  if (!(await g.q.query("SELECT 1 FROM firma WHERE id = $1", [f])).rowCount) throw new HttpHatasi(404, "bulunamadi", "Firma bulunamadı");
  const y = await liste(g, "*", `(SELECT b.id, p.id AS personel_id, p.sicil_no, p.tc_kimlik_no, p.ad, p.soyad, s.id AS sube_id, s.kod AS sube_kod, s.ad AS sube, CASE d.durum WHEN 'KİLİTLİ' THEN 'kilitli' ELSE 'taslak' END AS durum,
      (b.girdi->'puantaj'->>'primGunu')::numeric::float8 AS prim_gunu,
      COALESCE((b.girdi->'puantaj'->>'ucretKurus')::bigint, i.ucret_kurus, p.ucret_kurus) AS ucret_kurus, COALESCE(b.girdi->'puantaj'->>'ucretSekli', i.ucret_sekli, p.ucret_sekli) AS ucret_sekli,
      CASE WHEN b.girdi->'puantaj'->>'ucretKurus' IS NOT NULL THEN 'ay' WHEN i.ucret_kurus IS NOT NULL THEN 'donem' ELSE 'kart' END AS ucret_kaynagi,
      ${BORDRO_TUTARLARI.map(([ad, alan]) => `round(${bordroTutarSql(alan)} * 100)::bigint AS ${ad}_kurus`).join(", ")}
    FROM bordro_satiri b JOIN bordro_donemi d ON d.id = b.donem_id JOIN sube s ON s.id = d.sube_id JOIN personel p ON p.id = b.personel_id LEFT JOIN istihdam_gecmisi i ON i.id = b.istihdam_id
    WHERE s.firma_id = $3 AND d.yil = $4 AND d.ay = $5 AND ($6 OR d.durum = 'KİLİTLİ')) x`, "true", [f, Number(yil), Number(ay), durum === "hepsi"], f);
  return { ...y, govde: { firma_id: f, yil: Number(yil), ay: Number(ay), para_birimi: "kuruş (100 kuruş = 1 TL)", ...y.govde } };
}

export const UCLAR: readonly Uc[] = [
  { desen: "/anahtar/ben", grup: null, yurut: async ({ anahtar: a, kalan }) => ({ govde: { ad: a.ad, firmalar: a.firmalar ?? "tümü", gruplar: a.gruplar, bitis: a.bitis, dakika_siniri: a.dakikaSiniri, kalan_istek: kalan }, kayit: 1 }) },
  { desen: "/firmalar", grup: "firma", yurut: (g) => liste(g, "id, kod, unvan, aktif", "firma", "($3::bigint[] IS NULL OR id = ANY($3))", [g.anahtar.firmalar]) },
  { desen: "/firmalar/:firma/subeler", grup: "firma", yurut: (g) => firmaListesi(g, "sube", "id, kod, ad, il, ilce, aktif") },
  { desen: "/firmalar/:firma/lokasyonlar", grup: "firma", yurut: (g) => firmaListesi(g, "lokasyon", "id, kod, ad, birim, il, durum, aktif") },
  { desen: "/parametreler/:yil", grup: "parametre", yurut: async (g) => parametreler(g.params.yil) },
  { desen: "/personel/:personel/izin-bakiye", grup: "izin", yurut: izinBakiye },
  { desen: "/firmalar/:firma/bordro/:yil/:ay", grup: "bordro", yurut: bordro },
  { desen: "/raporlar", grup: "rapor", yurut: async () => ({ govde: { veri: RAPORLAR.map(([kod, ad]) => ({ kod, ad })), sonraki_imlec: null }, kayit: RAPORLAR.length }) },
];
export const GRUP_KODLARI: ReadonlySet<string> = new Set(API_GRUPLARI.map((g) => g.kod));
export const RAPOR_KODLARI = RAPORLAR.map(([kod]) => kod);

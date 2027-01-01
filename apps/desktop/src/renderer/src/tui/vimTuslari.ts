/**
 * İsteğe bağlı vim tuşlarının modül tablosu (saf veri): `g` + tuş ya da boşluk + tuş modülü açar.
 * Her modül en çok bir tuşa sahiptir; tuşlar tablo içinde tekildir (test/vim-kisayollar.test.ts denetler).
 */
export interface Kisayol {
  tus: string;
  modul: string;
}
export interface KisayolGrubu {
  baslik: string;
  kisayollar: readonly Kisayol[];
}

const k = (tus: string, modul: string): Kisayol => ({ tus, modul });

export const KISAYOL_GRUPLARI: readonly KisayolGrubu[] = [
  { baslik: "GENEL", kisayollar: [k("0", "ana"), k("o", "firmalar"), k("C", "calismaAlanlari"), k("J", "veriModeli")] },
  { baslik: "PERSONEL", kisayollar: [k("p", "personel"), k("k", "kisiler"), k("O", "organizasyon"), k("A", "isAnalizi"), k("5", "kariyer"), k("s", "taseron"), k("i", "izin"), k("l", "tanimlar")] },
  { baslik: "PUANTAJ", kisayollar: [k("t", "puantaj"), k("e", "eksikGun"), k("N", "normKadro"), k("M", "mesai"), k("T", "pdks")] },
  { baslik: "BORDRO", kisayollar: [k("b", "bordro"), k("7", "tazminat"), k("P", "prim"), k("S", "satisGecmisi"), k("u", "ucretlendirme")] },
  { baslik: "YASAL İŞLER", kisayollar: [k("n", "beyanname"), k("H", "hukuk")] },
  { baslik: "ÖDEMELER", kisayollar: [k("f", "finans"), k("F", "maasListesi"), k("a", "tahakkuk"), k("m", "konsolide"), k("R", "reelMaliyet")] },
  { baslik: "YAN HAKLAR", kisayollar: [k("y", "yhMultinet"), k("Y", "yhYolYakit"), k("G", "yhSaglik"), k("h", "yhHediye"), k("v", "yhAracGsm"), k("V", "yhOzet"), k("K", "yhKurallar")] },
  { baslik: "OFİS ARAÇLARI", kisayollar: [k("D", "dokuman"), k("B", "ofisTakvim"), k("L", "belgeStudyosu")] },
  { baslik: "AI", kisayollar: [k("1", "aiAgentlar"), k("2", "aiSkiller"), k("3", "aiAraclar"), k("8", "aiSablonlar"), k("Q", "otomasyon"), k("4", "aiBaglantilar"), k("c", "aiModeller")] },
  { baslik: "RAPOR · BELGE", kisayollar: [k("r", "rapor"), k("d", "belge")] },
  { baslik: "VERİ", kisayollar: [k("w", "veriKaynaklari"), k("6", "belgeOkuyucu"), k("X", "sgkRapor"), k("x", "iceaktar"), k("z", "aktarim"), k("Z", "karsilastirma"), k("q", "db")] },
  { baslik: "YÖNETİM", kisayollar: [k(",", "ayarlar"), k("W", "parametreler"), k("U", "kullaniciYetki"), k("I", "disApi"), k("E", "yardim")] },
];

export const TUM_KISAYOLLAR: readonly Kisayol[] = KISAYOL_GRUPLARI.flatMap((g) => g.kisayollar);

const TUSTAN_MODUL = new Map(TUM_KISAYOLLAR.map((x) => [x.tus, x.modul]));
const MODULDEN_TUS = new Map(TUM_KISAYOLLAR.map((x) => [x.modul, x.tus]));

export const tustanModul = (tus: string): string | undefined => TUSTAN_MODUL.get(tus);
export const modulTusu = (modul: string): string | undefined => MODULDEN_TUS.get(modul);

/** hjkl → ok tuşu karşılığı. */
export const OK_ESLEME: Readonly<Record<string, string>> = { h: "ArrowLeft", j: "ArrowDown", k: "ArrowUp", l: "ArrowRight" };

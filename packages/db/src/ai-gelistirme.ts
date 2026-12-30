/** AI > Agentlar, Skill'ler, Araçlar ekranlarının ve sunucudaki karşılıklarının ortak tipleri ve saf kuralları. */
import type { Girdi } from "./akis/denetim.js";
import { dugumTanimi, type AyarAlani } from "./akis/katalog.js";
import type { Kosullar } from "./akis/tipler.js";

/** yeni=true: listedekiler HARİÇ hepsi açık (sonradan eklenenler dahil) · yeni=false: YALNIZ listedekiler açık */
export interface AiSecimi { yeni: boolean; liste: string[] }
export const seciliMi = (s: AiSecimi, ad: string): boolean => s.yeni !== s.liste.includes(ad);
export function secimDegistir(s: AiSecimi, adlar: readonly string[], acik: boolean): AiSecimi {
  const l = new Set(s.liste);
  for (const ad of adlar) if (s.yeni !== acik) l.add(ad); else l.delete(ad);
  return { yeni: s.yeni, liste: [...l].sort() };
}
/** "Yeniler kendiliğinden açılsın" anahtarı: bugünkü seçim aynen kalır, yalnız ileride eklenecekler değişir. */
export const kipDegistir = (s: AiSecimi, yeni: boolean, adlar: readonly string[]): AiSecimi =>
  yeni === s.yeni ? s : { yeni, liste: adlar.filter((ad) => seciliMi(s, ad) !== yeni).sort() };

export type Serbestlik = "sor" | "yap" | "hazirla";
export const SERBESTLIKLER: Array<{ kod: Serbestlik; ad: string; aciklama: string }> = [
  { kod: "sor", ad: "Sorarak yapar", aciklama: "Yazan her işi Otomasyon > Onay kutusu'na koyar; siz onaylayınca yapılır." },
  { kod: "yap", ad: "Yapar, haber verir", aciklama: "Görev, takvim, not, ileti ve belgeyi kendisi yapar. E-posta, ödeme, izin, avans ve bordro yine onayınızı bekler." },
  { kod: "hazirla", ad: "Yalnız hazırlar", aciklama: "Hiçbir yere yazmaz; yapılacakları sonucunda anlatır." },
];

/** Kendi yazılan aracın tarifi */
export type AracTarifi =
  /** Otomasyonun "Veri getir" kaynaklarından biri. aiDoldurur: değerini her soruda yapay zekânın vereceği ayarlar; ötekiler sabittir. */
  | { tur: "veri"; kaynak: string; ayar: Record<string, unknown>; aiDoldurur: string[]; girdiler: Girdi[]; kosullar: Kosullar | null; sirala: { alan: string; yon: "artan" | "azalan" } | null; enCok: number; alanlar: string[] }
  /** Programla gelen bir aracın bazı girdileri sabitlenmiş hâli */
  | { tur: "hazir"; arac: string; sabit: Record<string, unknown> }
  /** "Elle ya da başka akıştan" başlayan otomasyon akışı */
  | { tur: "akis"; akisId: number };

/** Yapay zekâya verilebilecek kaynak ayarları ("kimin" ayrıca personelId girdisi olur) */
export const kaynakAyarlari = (kaynak: string): AyarAlani[] => (dugumTanimi(kaynak)?.ayarlar ?? []);
/** Kaynak kayıtta personel istiyor mu (araçta personelId girdisi olur) */
export const kisiIster = (t: Extract<AracTarifi, { tur: "veri" }>): "zorunlu" | "istege-bagli" | null =>
  dugumTanimi(t.kaynak)?.kisi ? "zorunlu" : !kaynakAyarlari(t.kaynak).some((x) => x.ad === "kimin") ? null
    : t.aiDoldurur.includes("kimin") ? "istege-bagli" : (t.ayar.kimin ?? "hepsi") === "kayit" ? "zorunlu" : null;

export interface AracGirdiOzeti { ad: string; tip: "metin" | "sayi" | "evet" | "secim" | "karisik"; zorunlu: boolean; aciklama: string; secenekler?: string[] }
/** kaynak: program (hazır) · eylem (yazan, yalnız agentlara) · kendi */
export interface AiAraci {
  ad: string; etiket: string; modul: string; aciklama: string; sayfa: string | null; kaynak: "program" | "eylem" | "kendi"; /** Dış bağlantıdan geliyor (AI > Bağlantılar) */ dis?: boolean; yazan: boolean; kapali: boolean; girdiler: AracGirdiOzeti[];
  id?: number; tanim?: AracTarifi; surum?: number;
  /** Kullanılamıyorsa nedeni (ör. dayandığı akış silinmiş) */
  sorun?: string;
  /** Son 30 gündeki çağrı sayısı */
  kullanim: number;
}
/** kaynak: program · kendi · degisik (programdakinin yerine geçen kopya) */
export interface AiSkilli { ad: string; baslik: string; aciklama: string; komut: string | null; metin: string; kaynak: "program" | "kendi" | "degisik"; kapali: boolean; araclar: string[]; id?: number; surum?: number }
export interface AiSkillGirdisi { ad: string; baslik: string; aciklama: string; komut: string | null; metin: string }
export interface AiAracGirdisi { ad: string; etiket: string; aciklama: string; tanim: AracTarifi }

export interface AiAgentGirdisi {
  ad: string; aciklama: string; yonerge: string; araclar: AiSecimi; skiller: AiSecimi; model: string | null; bicim: "hizli" | "ajan"; serbestlik: Serbestlik; enCokAdim: number;
  herkes: boolean; takvim: Record<string, unknown> | null; gorev: string; acik: boolean;
}
export interface AiAgenti extends AiAgentGirdisi { id: number; asistan: boolean; sahipId: number | null; sahip: string | null; benim: boolean; sonraki: string | null; surum: number; guncelleme: string }
export interface AiGelistirme { araclar: AiAraci[]; skiller: AiSkilli[]; agentlar: AiAgenti[] }

export type AiCalismaHali = "SIRADA" | "ÇALIŞIYOR" | "BİTTİ" | "HATA" | "DURDURULDU";
export interface AiCalismaAdimi { arac: string; etiket: string; girdi: string; sonuc: string; hata: boolean; ms: number }
export interface AiCalismaIsi { tur: string; metin: string; aciklama: string; ozet: Array<[string, string]>; durum: "yapildi" | "onayda" | "hazirlandi"; sonuc: string }
export interface AiCalismaOzeti { id: number; agentId: number | null; agentAdi: string; baslatan: "elle" | "zaman" | "akis" | "deneme"; durum: AiCalismaHali; gorev: string; model: string | null; hata: string | null; baslangic: string; bitis: string | null; isSayisi: number }
export interface AiCalismasi extends AiCalismaOzeti { sonuc: string | null; adimlar: AiCalismaAdimi[]; isler: AiCalismaIsi[]; girdi: number; cikti: number }
export interface AiSurumu { no: number; yazan: string; zaman: string; icerik: Record<string, unknown> }

/** Metinde adı geçen araçlar (skill yazısı hangi araçları istiyor) */
export const metindekiAraclar = (metin: string, adlar: readonly string[]): string[] => { const s = new Set(metin.match(/[a-z][a-z0-9_]{2,}/g) ?? []); return adlar.filter((a) => a.includes("_") ? s.has(a) : metin.includes(`\`${a}\``)); };

const HARF: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
/** "Mağaza maliyet yorumu" → "magaza-maliyet-yorumu" (skill) ya da alt çizgili (araç) */
export function kisaAd(s: string, ayrac: "-" | "_", enCok = 50): string {
  const x = s.toLocaleLowerCase("tr").replace(/[çğıöşüâîû]/g, (h) => HARF[h]!).normalize("NFKD").replace(/[^a-z0-9]+/g, ayrac).replace(/^[-_]+|[-_]+$/g, "").slice(0, enCok);
  return ayrac === "_" && /^\d/.test(x) ? `a_${x}`.slice(0, enCok) : x.replace(/[-_]+$/, "");
}

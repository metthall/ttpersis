/**
 * Otomasyon kuralları — saf çekirdek (DB'siz; arayüz `@bordro/db/otomasyon-hesap` ile simülasyonda, ana süreç gerçek
 * olaylarda aynı kodu kullanır). Kural = tetikleyici → koşul (evet/hayır) → eylem akışı. Motor yalnız ÖNERİ üretir;
 * uygulama kullanıcı onayıyla yapılır (otomasyon.ts).
 */

export type DegiskenTipi = "sayi" | "metin" | "tarih";
export interface Degisken { ad: string; etiket: string; tip: DegiskenTipi; ornek: string }

/** Personel olaylarında ortak değişkenler (otomasyon.ts `personelDegerleri` ile doldurulur). */
const PERSONEL: Degisken[] = [
  { ad: "adSoyad", etiket: "Ad soyad", tip: "metin", ornek: "Ali Yılmaz" },
  { ad: "grup", etiket: "Grup", tip: "metin", ornek: "NORMAL" },
  { ad: "sube", etiket: "Şube", tip: "metin", ornek: "01 Merkez" },
  { ad: "departman", etiket: "Departman", tip: "metin", ornek: "Satış" },
  { ad: "gorev", etiket: "Görev", tip: "metin", ornek: "Satış Danışmanı" },
  { ad: "yas", etiket: "Yaş", tip: "sayi", ornek: "32" },
  { ad: "kidemYili", etiket: "Kıdem (yıl)", tip: "sayi", ornek: "3" },
  { ad: "ucret", etiket: "Ücret (TL)", tip: "sayi", ornek: "33030" },
];

export const TETIK_KODLARI = ["giris", "cikis", "izin", "icra", "kilitKisi", "kilit"] as const;
export type TetikKodu = (typeof TETIK_KODLARI)[number];

export const TETIKLER: Record<TetikKodu, { ad: string; aciklama: string; kisi: boolean; degiskenler: Degisken[] }> = {
  giris: {
    ad: "İşe giriş (yeni personel)", aciklama: "Personel kartı eklenince ya da yeniden işe girişte", kisi: true,
    degiskenler: [...PERSONEL,
      { ad: "iseGiris", etiket: "İşe giriş tarihi", tip: "tarih", ornek: "2026-12-01" },
      { ad: "cinsiyet", etiket: "Cinsiyet (E/K)", tip: "metin", ornek: "K" }],
  },
  cikis: {
    ad: "İşten çıkış kaydedildi", aciklama: "Personel > İşten çıkış kaydedilince", kisi: true,
    degiskenler: [...PERSONEL,
      { ad: "cikisTarihi", etiket: "Çıkış tarihi", tip: "tarih", ornek: "2026-12-15" },
      { ad: "cikisKodu", etiket: "SGK çıkış kodu", tip: "metin", ornek: "04" },
      { ad: "kidemHakki", etiket: "Kıdem hakkı (EVET/HAYIR)", tip: "metin", ornek: "EVET" },
      { ad: "kidemTutari", etiket: "Kıdem tazminatı (TL)", tip: "sayi", ornek: "98500" },
      { ad: "ihbarTutari", etiket: "İhbar tazminatı (TL)", tip: "sayi", ornek: "21000" },
      { ad: "izinGunu", etiket: "Kullanılmayan izin (gün)", tip: "sayi", ornek: "6" },
      { ad: "izinUcreti", etiket: "İzin ücreti (TL)", tip: "sayi", ornek: "6600" }],
  },
  izin: {
    ad: "İzin kaydedildi", aciklama: "İzin & Avans ekranında izin eklenince", kisi: true,
    degiskenler: [...PERSONEL,
      { ad: "izinTuru", etiket: "İzin türü", tip: "metin", ornek: "RAPOR" },
      { ad: "izinGunu", etiket: "İzin günü", tip: "sayi", ornek: "3" },
      { ad: "baslangic", etiket: "Başlangıç", tip: "tarih", ornek: "2026-12-10" },
      { ad: "bitis", etiket: "Bitiş", tip: "tarih", ornek: "2026-12-12" }],
  },
  icra: {
    ad: "İcra / nafaka dosyası eklendi", aciklama: "Hukuk İşleri ya da personel kartında icra dosyası eklenince", kisi: true,
    degiskenler: [...PERSONEL,
      { ad: "icraTuru", etiket: "Tür (HACİZ/NAFAKA)", tip: "metin", ornek: "HACİZ" },
      { ad: "borc", etiket: "Toplam borç (TL)", tip: "sayi", ornek: "120000" },
      { ad: "tebligTarihi", etiket: "Tebliğ tarihi", tip: "tarih", ornek: "2026-12-10" },
      { ad: "dosyaNo", etiket: "Dosya no", tip: "metin", ornek: "2026/123" }],
  },
  kilitKisi: {
    ad: "Ay kilitlendi (her personel için)", aciklama: "Aylık Bordro kilitlenince bordrodaki her satır için", kisi: true,
    degiskenler: [...PERSONEL,
      { ad: "donem", etiket: "Dönem (YYYY-AA)", tip: "metin", ornek: "2026-12" },
      { ad: "net", etiket: "Net ödenecek (TL)", tip: "sayi", ornek: "28075.50" },
      { ad: "brut", etiket: "Brüt toplam (TL)", tip: "sayi", ornek: "33030" },
      { ad: "maliyet", etiket: "Toplam maliyet (TL)", tip: "sayi", ornek: "40000" },
      { ad: "primGunu", etiket: "Prim günü", tip: "sayi", ornek: "30" },
      { ad: "fmSaat", etiket: "Fazla mesai (saat)", tip: "sayi", ornek: "0" }],
  },
  kilit: {
    ad: "Ay kilitlendi (firma özeti)", aciklama: "Aylık Bordro kilitlenince firma için bir kez", kisi: false,
    degiskenler: [
      { ad: "donem", etiket: "Dönem (YYYY-AA)", tip: "metin", ornek: "2026-12" },
      { ad: "kisiSayisi", etiket: "Kişi sayısı", tip: "sayi", ornek: "42" },
      { ad: "toplamNet", etiket: "Toplam net (TL)", tip: "sayi", ornek: "1500000" },
      { ad: "toplamMaliyet", etiket: "Toplam maliyet (TL)", tip: "sayi", ornek: "2100000" }],
  },
};

export const EYLEM_KODLARI = ["uyari", "gorev", "belge", "finans", "eposta"] as const;
export type EylemKodu = (typeof EYLEM_KODLARI)[number];
export const EYLEMLER: Record<EylemKodu, { ad: string; aciklama: string; kisi: boolean }> = {
  uyari: { ad: "Uyarı göster", aciklama: "Öneriler kutusuna bilgi düşer; onay = okundu.", kisi: false },
  gorev: { ad: "Görev / hatırlatma", aciklama: "Onaylanınca çalışma alanının görev panosuna vadeli görev olarak yazılır.", kisi: false },
  belge: { ad: "Belge üret (özlük dosyasına)", aciklama: "Onaylanınca seçilen Word şablonundan belge üretilir ve personelin özlük dosyasına eklenir.", kisi: true },
  finans: { ad: "Ödeme planına ekle", aciklama: "Onaylanınca Finans > Ödeme Planı'na 'Diğer' türünde ödeme yazılır (bordro/çıkış senkronu ayrıca çalışır; çift kayıt açmayın).", kisi: false },
  eposta: { ad: "E-posta taslağı", aciklama: "Onaylanınca personelin e-posta adresine posta programında taslak açılır; gönderme sizdedir.", kisi: true },
};

export const OPERATORLER = ["=", "≠", ">", "≥", "<", "≤", "içerir", "boş", "dolu"] as const;
export type Operator = (typeof OPERATORLER)[number];

export interface Kosul { degisken: string; op: Operator; deger: string }
export interface EylemAyari {
  tur: EylemKodu;
  /** Uyarı/görev metni, belge açıklaması, ödeme başlığı ya da e-posta konusu. {degisken} yer tutucuları doldurulur. */
  metin: string;
  /** E-posta gövdesi / görev ayrıntısı. */
  aciklama?: string;
  /** Görev ve ödeme vadesi: olaydan kaç gün sonra. */
  gun?: number;
  /** Belge eylemi: belge_sablonu.id */
  sablonId?: number | null;
  sablonAdi?: string;
  /** Ödeme eylemi: tutarın alınacağı değişken (TL). */
  tutarDegiskeni?: string;
  /** Görev eylemi: görevin yazılacağı çalışma alanı (boşsa onaylayanın kişisel alanı). */
  alanId?: number | null;
}
export interface DugumVerisi {
  tur: "tetik" | "kosul" | "eylem";
  tetik?: TetikKodu;
  kosul?: Kosul;
  eylem?: EylemAyari;
  [k: string]: unknown;
}
export interface AkisDugumu { id: string; type?: string; position?: { x: number; y: number }; data: DugumVerisi }
export interface AkisKenari { id: string; source: string; target: string; sourceHandle?: string | null }
export interface Akis { nodes: AkisDugumu[]; edges: AkisKenari[] }

export const degiskenEtiketi = (tetik: TetikKodu | undefined, ad: string) =>
  (tetik ? TETIKLER[tetik]?.degiskenler.find((d) => d.ad === ad)?.etiket : undefined) ?? ad;

export const akisTetigi = (akis: Akis): TetikKodu | undefined => akis.nodes.find((n) => n.data.tur === "tetik")?.data.tetik;

const sayi = (s: string) => Number(s.trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));

/** Bir koşulu değerlendirir. Sayı alanında sayıya çevrilemeyen değer → yanlış. */
export function kosulDegerlendir(k: Kosul, degerler: Record<string, string>, tip: DegiskenTipi): boolean {
  const sol = (degerler[k.degisken] ?? "").trim();
  if (k.op === "boş") return sol === "";
  if (k.op === "dolu") return sol !== "";
  if (tip === "sayi") {
    const a = sayi(sol), b = sayi(k.deger);
    if (sol === "" || Number.isNaN(a) || Number.isNaN(b)) return false;
    switch (k.op) {
      case "=": return a === b;
      case "≠": return a !== b;
      case ">": return a > b;
      case "≥": return a >= b;
      case "<": return a < b;
      case "≤": return a <= b;
      default: return String(a).includes(String(b));
    }
  }
  const a = sol.toLocaleUpperCase("tr-TR"), b = k.deger.trim().toLocaleUpperCase("tr-TR");
  // Tarih ISO (YYYY-AA-GG) olduğundan metin karşılaştırması sırayı korur.
  const c = a < b ? -1 : a > b ? 1 : 0;
  switch (k.op) {
    case "=": return a === b;
    case "≠": return a !== b;
    case ">": return c > 0;
    case "≥": return c >= 0;
    case "<": return c < 0;
    case "≤": return c <= 0;
    default: return a.includes(b);
  }
}

/** "{adSoyad} için {kidemTutari} TL" → değerlerle doldurur; bilinmeyen yer tutucu olduğu gibi kalır. */
export function metinDoldur(sablon: string, degerler: Record<string, string>): string {
  return sablon.replace(/\{(\w+)\}/g, (m, ad: string) => (ad in degerler ? degerler[ad]! : m));
}

export interface UretilenEylem { dugumId: string; eylem: EylemAyari }
export interface CalismaSonucu { dugumler: string[]; kenarlar: string[]; gunluk: string[]; eylemler: UretilenEylem[] }

/** Akışı verilen olay değerleriyle çalıştırır (yan etkisiz): geçilen yol ve üretilecek eylemler. */
export function akisCalistir(akis: Akis, degerler: Record<string, string>): CalismaSonucu {
  const tetik = akisTetigi(akis);
  const degiskenler = tetik ? TETIKLER[tetik].degiskenler : [];
  const s: CalismaSonucu = { dugumler: [], kenarlar: [], gunluk: [], eylemler: [] };
  // Koşullar ham değerle (ISO tarih) karşılaştırılır; metne yazılırken tarihler GG.AA.YYYY görünür.
  const gosterim: Record<string, string> = { ...degerler };
  for (const v of degiskenler) {
    const m = v.tip === "tarih" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(degerler[v.ad] ?? "") : null;
    if (m) gosterim[v.ad] = `${m[3]}.${m[2]}.${m[1]}`;
  }
  const gorulen = new Set<string>();
  const kuyruk = akis.nodes.filter((n) => n.data.tur === "tetik").map((n) => n.id);
  while (kuyruk.length) {
    const id = kuyruk.shift()!;
    if (gorulen.has(id)) continue;
    gorulen.add(id);
    const n = akis.nodes.find((x) => x.id === id);
    if (!n) continue;
    s.dugumler.push(id);
    let cikislar = akis.edges.filter((e) => e.source === id);
    const d = n.data;
    if (d.tur === "tetik") s.gunluk.push(`⚡ ${d.tetik ? TETIKLER[d.tetik]?.ad : "Tetikleyici"}`);
    else if (d.tur === "kosul") {
      const k = d.kosul;
      const tip = degiskenler.find((v) => v.ad === k?.degisken)?.tip;
      const sonuc = !!k && !!tip && kosulDegerlendir(k, degerler, tip);
      if (k) {
        const deger = k.op === "boş" || k.op === "dolu" ? "" : ` ${k.deger}`;
        s.gunluk.push(`◆ ${degiskenEtiketi(tetik, k.degisken)} (${degerler[k.degisken] || "boş"}) ${k.op}${deger} → ${sonuc ? "EVET" : "HAYIR"}${tip ? "" : " (alan bu tetikleyicide yok)"}`);
      }
      cikislar = cikislar.filter((e) => e.sourceHandle === (sonuc ? "evet" : "hayir"));
    } else if (d.tur === "eylem" && d.eylem) {
      const eylem: EylemAyari = { ...d.eylem, metin: metinDoldur(d.eylem.metin ?? "", gosterim), aciklama: d.eylem.aciklama ? metinDoldur(d.eylem.aciklama, gosterim) : d.eylem.aciklama };
      s.eylemler.push({ dugumId: id, eylem });
      s.gunluk.push(`● ÖNERİ: ${EYLEMLER[eylem.tur]?.ad ?? eylem.tur}${eylemOzeti(eylem, degerler) ? ` — ${eylemOzeti(eylem, degerler)}` : ""}`);
    }
    for (const e of cikislar) { s.kenarlar.push(e.id); kuyruk.push(e.target); }
  }
  return s;
}

export function eylemOzeti(e: EylemAyari, degerler: Record<string, string> = {}): string {
  const parca: string[] = [];
  if (e.tur === "belge") parca.push(e.sablonAdi ?? "şablon seçilmedi");
  if (e.metin) parca.push(e.metin);
  if (e.tur === "finans" && e.tutarDegiskeni) {
    const v = degerler[e.tutarDegiskeni];
    const sayi = v != null && v !== "" ? Number(v) : NaN;
    parca.push(`${Number.isFinite(sayi) ? sayi.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : `{${e.tutarDegiskeni}}`} TL`);
  }
  if ((e.tur === "gorev" || e.tur === "finans") && e.gun) parca.push(`${e.gun} gün sonra`);
  return parca.join(" · ");
}

/** Kaydetmeden önce akış denetimi; boş dizi = kaydedilebilir. */
export function akisDenetle(akis: Akis): string[] {
  const s: string[] = [];
  const tetikler = akis.nodes.filter((n) => n.data.tur === "tetik");
  if (tetikler.length !== 1) s.push(tetikler.length ? "Tek tetikleyici olmalı." : "Tetikleyici yok.");
  const tetik = tetikler[0]?.data.tetik;
  if (tetikler.length && !tetik) s.push("Tetikleyici olayı seçilmedi.");
  const degiskenler = tetik ? TETIKLER[tetik].degiskenler : [];
  for (const n of akis.nodes) {
    const d = n.data;
    if (d.tur !== "tetik" && !akis.edges.some((e) => e.target === n.id)) s.push(`Bağlantısız kutu: ${d.tur === "kosul" ? "koşul" : EYLEMLER[d.eylem?.tur ?? "uyari"]?.ad ?? "eylem"}`);
    if (d.tur === "kosul") {
      if (!d.kosul?.degisken || !degiskenler.some((v) => v.ad === d.kosul!.degisken)) s.push("Koşul alanı bu tetikleyicide yok.");
      else if (d.kosul.op !== "boş" && d.kosul.op !== "dolu" && !d.kosul.deger.trim()) s.push("Değeri boş koşul var.");
      if (!akis.edges.some((e) => e.source === n.id)) s.push("Çıkışı olmayan koşul var.");
    }
    if (d.tur === "eylem") {
      const e = d.eylem;
      if (!e) { s.push("Ayarı olmayan eylem var."); continue; }
      if (EYLEMLER[e.tur]?.kisi && tetik && !TETIKLER[tetik].kisi) s.push(`"${EYLEMLER[e.tur].ad}" personel ister; "${TETIKLER[tetik].ad}" firma olayıdır.`);
      if (e.tur === "belge" && !e.sablonId) s.push("Belge eyleminde şablon seçilmedi.");
      if (e.tur === "finans" && (!e.tutarDegiskeni || !degiskenler.some((v) => v.ad === e.tutarDegiskeni && v.tip === "sayi"))) s.push("Ödeme eyleminde tutar alanı seçilmedi.");
      if ((e.tur === "uyari" || e.tur === "gorev" || e.tur === "finans" || e.tur === "eposta") && !e.metin.trim()) s.push(`"${EYLEMLER[e.tur].ad}" metni boş.`);
    }
  }
  // Döngü: geri dönen bağlantı aynı olayda eylemi tekrarlamaz ama kafa karıştırır.
  const komsu = new Map<string, string[]>();
  for (const e of akis.edges) komsu.set(e.source, [...(komsu.get(e.source) ?? []), e.target]);
  const durum = new Map<string, 1 | 2>();
  const dongu = (id: string): boolean => {
    durum.set(id, 1);
    for (const t of komsu.get(id) ?? []) {
      if (durum.get(t) === 1 || (!durum.has(t) && dongu(t))) return true;
    }
    durum.set(id, 2);
    return false;
  };
  if (akis.nodes.some((n) => !durum.has(n.id) && dongu(n.id))) s.push("Akışta döngü var.");
  return [...new Set(s)];
}

// ---------- Kayıt tipleri (arayüz ve ana süreç ortak) ----------
export interface OtomasyonKurali {
  id: number;
  firmaId: number | null;
  ad: string;
  tetik: TetikKodu;
  aktif: boolean;
  akis: Akis;
  guncelleme: string;
}
export interface OtomasyonKuralGirdi { id?: number; firmaId: number | null; ad: string; aktif: boolean; akis: Akis }

export type OneriDurumu = "BEKLİYOR" | "YAPILACAK" | "UYGULANDI" | "REDDEDİLDİ" | "HATA";
export interface OtomasyonOnerisi {
  id: number;
  kuralId: number | null;
  kuralAdi: string;
  firmaId: number;
  personelId: number | null;
  personelAdi: string | null;
  eposta: string | null;
  tetik: TetikKodu;
  olayTarihi: string;
  eylem: EylemAyari;
  degerler: Record<string, string>;
  durum: OneriDurumu;
  vade: string | null;
  sonuc: string | null;
  kararVeren: string | null;
  kararZamani: string | null;
  olusturma: string;
}

export type OneriKarari = "onayla" | "reddet" | "tamamla" | "geriAl";

/** Personel, kişi kartları, izin ve avans. */
import type { Avans, Izin, KisiIstihdamSatiri, KisiOzeti, Kisi, Lokasyon, Personel, PersonelBordroOzeti, PersonelGecmisSatiri, Sube } from "../../../../shared/api";
import { GRUPLAR, IZIN_KULLANIMI_ADI, IZIN_TURLERI, IZIN_TURU_ADI, KANUNLAR, KISI_DURUMLARI, SOZLESME_TURLERI } from "../../../../shared/api";
import { iseDonus } from "@bordro/db/tatil";
import { CIKIS_KODLARI, type CikisGirdi, type CikisHesabi, type PersonelBaglami, type YillikIzinDurumu } from "@bordro/db/tipler";
import { kullaniciIzinleri } from "@/moduller";
import { alanDurumu, yazilabilir } from "@/lib/alan-izin";
import { tl } from "@/lib/bicim";
import { ibanBicimle, ibanGecerli, tarihGoster, tcGecerli } from "@/lib/dogrulama";
import { bosNull, donemMetni, evetMi, ibanNull, kurusNull, sayiNull } from "../bicimle";
import { firmaIste, sekme, type Alan, type Baglam, type Bolum, type Ekran, type FormDegeri, type Islem } from "../tipler";
import { api, bolum, cift, degisenler, dosya, formKaydet, metin, onayla, para, personelSecenekleri, silIslemi } from "./ortak";
import { ozlukDosyasi } from "./ozluk";

const GRUP_ALAN = (l: Alan[]): Alan[] => l.filter((a) => alanDurumu(KOLON[a.ad] ?? a.ad) !== "gizli").map((a) => (alanDurumu(KOLON[a.ad] ?? a.ad) === "salt" ? { ...a, salt: true } : a));
/** Form alanı → tablo kolonu (adı farklı olanlar). */
const KOLON: Record<string, string> = { ucret: "ucret_kurus", devir: "ise_giris_devir_kurus", au_devir: "ise_giris_au_devir_kurus", bes_tutar: "bes_tutar_kurus" };
const eposta = (d: string) => (d && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d) ? "E-posta geçersiz" : null);
const iban = (d: string) => (d && !ibanGecerli(d) ? "IBAN geçersiz (kontrol basamağı tutmuyor)" : null);

const KIMLIK: Alan[] = [
  { ad: "sgk_sicil_no", etiket: "SGK sicil no", bolum: "Kimlik ve iletişim" }, { ad: "cinsiyet", etiket: "Cinsiyet", t: "secim", bosOlur: true, secenekler: [{ deger: "E", etiket: "Erkek" }, { deger: "K", etiket: "Kadın" }] },
  { ad: "dogum_tarihi", etiket: "Doğum tarihi", t: "tarih" }, { ad: "dogum_yeri", etiket: "Doğum yeri" }, { ad: "baba_adi", etiket: "Baba adı" }, { ad: "ana_adi", etiket: "Ana adı" }, { ad: "ogrenim", etiket: "Öğrenim" },
  { ad: "telefon", etiket: "Telefon" }, { ad: "eposta", etiket: "E-posta", denetle: eposta }, { ad: "adres", etiket: "Adres" }, { ad: "evli", etiket: "Evli", t: "evet" }, { ad: "cocuk_sayisi", etiket: "Çocuk sayısı", t: "sayi" }, { ad: "cocuk_0_6_sayisi", etiket: "0-6 yaş çocuk", t: "sayi", denetle: (d, t) => (Number(d || 0) > Number(t.cocuk_sayisi || 0) ? "Toplam çocuk sayısını aşamaz" : null) },
  { ad: "banka_adi", etiket: "Banka" , bolum: "Banka ve notlar" }, { ad: "iban", etiket: "IBAN", denetle: iban }, { ad: "notlar", etiket: "Notlar" },
];
const kimlikKaydi = (f: FormDegeri) => ({
  sgk_sicil_no: bosNull(f.sgk_sicil_no), cinsiyet: bosNull(f.cinsiyet) as "E" | "K" | null, dogum_tarihi: bosNull(f.dogum_tarihi), dogum_yeri: bosNull(f.dogum_yeri), baba_adi: bosNull(f.baba_adi), ana_adi: bosNull(f.ana_adi), ogrenim: bosNull(f.ogrenim),
  telefon: bosNull(f.telefon), eposta: bosNull(f.eposta), adres: bosNull(f.adres), evli: evetMi(f.evli), cocuk_sayisi: sayiNull(f.cocuk_sayisi) ?? 0, cocuk_0_6_sayisi: sayiNull(f.cocuk_0_6_sayisi) ?? 0, banka_adi: bosNull(f.banka_adi), iban: ibanNull(f.iban), notlar: bosNull(f.notlar),
});
const kimlikFormu = (k: Partial<Kisi> | Personel | null): FormDegeri => ({
  ...Object.fromEntries(KIMLIK.map((a) => [a.ad, metin((k as Record<string, unknown> | null)?.[a.ad])])), iban: k?.iban ? ibanBicimle(k.iban) : "", evli: k?.evli ? "1" : "0", cocuk_sayisi: String(k?.cocuk_sayisi ?? 0), cocuk_0_6_sayisi: String(k?.cocuk_0_6_sayisi ?? 0),
});

const personelAlanlari = (subeler: Sube[], loks: Lokasyon[], yeni: boolean): Alan[] => GRUP_ALAN([
  ...(yeni ? [{ ad: "tc_kimlik_no", etiket: "TC kimlik no", zorunlu: true, bolum: "Çalışma", denetle: (d: string) => (tcGecerli(d) ? null : "Geçerli 11 haneli TC kimlik no girin"), ipucu: "kayıtlı kişi varsa bilgileri gelir",
    degisince: async (d: string) => {
      if (!tcGecerli(d)) return;
      const k = await api()["kisi:tcAra"](d);
      return k ? { ad: k.kisi.ad, soyad: k.kisi.soyad, ...kimlikFormu(k.kisi) } : undefined;
    } } satisfies Alan] : []),
  { ad: "ad", etiket: "Ad", zorunlu: true, bolum: yeni ? undefined : "Çalışma" }, { ad: "soyad", etiket: "Soyad", zorunlu: true }, ...(yeni ? [] : [{ ad: "tc_kimlik_no", etiket: "TC kimlik no", denetle: (d: string) => (d && !tcGecerli(d) ? "TC kimlik no geçersiz" : null) }]),
  { ad: "sicil_no", etiket: "Sicil no" }, { ad: "sube_id", etiket: "SGK işyeri", t: "secim", zorunlu: true, secenekler: subeler.map((s) => ({ deger: String(s.id), etiket: `${s.kod} ${s.ad}` })) },
  { ad: "lokasyon_id", etiket: "Çalışma lokasyonu", t: "secim", bosOlur: true, secenekler: loks.map((l) => ({ deger: String(l.id), etiket: `${l.kod} ${l.ad}` })) },
  { ad: "ise_giris", etiket: "İşe giriş", t: "tarih", zorunlu: true }, ...(yeni ? [] : [{ ad: "isten_cikis", etiket: "İşten çıkış", t: "tarih", denetle: (d, t) => (d && d < t.ise_giris! ? "Çıkış, girişten önce olamaz" : null), ipucu: "tazminatlı çıkış: F2" } satisfies Alan]),
  { ad: "departman", etiket: "Departman" }, { ad: "gorev", etiket: "Görev" }, { ad: "meslek_kodu", etiket: "Meslek kodu" }, { ad: "sozlesme_turu", etiket: "Sözleşme", t: "secim", secenekler: SOZLESME_TURLERI }, { ad: "kidem_baslangic", etiket: "Kıdem başlangıcı", t: "tarih", ipucu: "tazminat hesabı" }, { ad: "hizmet_tarihi", etiket: "Hizmet tarihi", t: "tarih", ipucu: "yıllık izin hesabı" },
  { ad: "ucret", etiket: "Ücret", t: "kurus", zorunlu: true, bolum: "Ücret ve bordro" }, { ad: "ucret_sekli", etiket: "Ücret şekli", t: "secim", secenekler: ["AYLIK", "GÜNLÜK"] }, { ad: "tahakkuk_sekli", etiket: "Tahakkuk", t: "secim", secenekler: ["NET", "BRÜT"] }, { ad: "ucret_tipi", etiket: "Ücret tipi", t: "secim", secenekler: ["ASGARİ", "DİĞER"] },
  { ad: "grup", etiket: "Personel grubu", t: "secim", secenekler: GRUPLAR }, { ad: "engelli_derece", etiket: "Engelli derecesi", t: "secim", bosOlur: true, secenekler: ["1", "2", "3"], denetle: (d, t) => (t.grup === "ENGELLİ" && !d ? "Engelli derecesi seçin" : null) }, { ad: "kanun_no", etiket: "Kanun no", t: "secim", secenekler: KANUNLAR },
  { ad: "asgari_istisna_uygula", etiket: "Asgari ücret istisnası", t: "evet" }, { ad: "mesai_bicimi", etiket: "Mesai biçimi", t: "secim", secenekler: ["ÜCRET", "İZİN", "ALMAZ", "ÖZEL"] },
  { ad: "devir", etiket: "İşe giriş GV devri", t: "kurus" }, { ad: "au_devir", etiket: "İşe giriş A.Ü. devri", t: "kurus" }, { ad: "yillik_izin_devir_gun", etiket: "Yıllık izin devri (gün)", t: "sayi" }, { ad: "yillik_izin_devir_tarihi", etiket: "İzin devri tarihi", t: "tarih", denetle: (d, t) => (Number(t.yillik_izin_devir_gun || 0) && !d ? "Bakiyenin tarihini girin" : null) }, { ad: "norm_kadro_disi", etiket: "Norm kadro dışı", t: "evet" },
  { ad: "bes_uygula", etiket: "BES uygula", t: "evet", bolum: "BES" }, { ad: "bes_sekli", etiket: "BES şekli", t: "secim", bosOlur: true, secenekler: ["ORAN", "TUTAR"] }, { ad: "bes_orani", etiket: "BES oranı (%)", t: "sayi", denetle: (d, t) => (t.bes_sekli === "ORAN" && !(Number(d) >= 3 && Number(d) <= 100) ? "Oran %3 ile %100 arası olmalı" : null) }, { ad: "bes_tutar", etiket: "BES tutarı", t: "kurus", denetle: (d, t) => (t.bes_sekli === "TUTAR" && !kurusNull(d) ? "Kesinti tutarını girin" : null) }, { ad: "bes_cikis_tarihi", etiket: "BES çıkış tarihi", t: "tarih" },
  ...KIMLIK,
]);
const personelFormu = (p: Personel | null, sube: number | undefined, bugun: string): FormDegeri => ({
  ...kimlikFormu(p), ...Object.fromEntries(["ad", "soyad", "tc_kimlik_no", "sicil_no", "lokasyon_id", "isten_cikis", "departman", "gorev", "meslek_kodu", "kidem_baslangic", "hizmet_tarihi", "engelli_derece", "yillik_izin_devir_tarihi", "bes_sekli", "bes_orani", "bes_cikis_tarihi"].map((k) => [k, metin((p as unknown as Record<string, unknown> | null)?.[k])])),
  sube_id: metin(p?.sube_id ?? sube), ise_giris: p?.ise_giris ?? bugun, sozlesme_turu: p?.sozlesme_turu ?? "BELİRSİZ", ucret: para(p?.ucret_kurus), ucret_sekli: p?.ucret_sekli ?? "AYLIK", tahakkuk_sekli: p?.tahakkuk_sekli ?? "NET", ucret_tipi: p?.ucret_tipi ?? "DİĞER", grup: p?.grup ?? "NORMAL", kanun_no: p?.kanun_no ?? "05510",
  asgari_istisna_uygula: String(p?.asgari_istisna_uygula ?? 1), mesai_bicimi: p?.mesai_bicimi ?? "ÜCRET", devir: para(p?.ise_giris_devir_kurus ?? 0), au_devir: para(p?.ise_giris_au_devir_kurus ?? 0), yillik_izin_devir_gun: metin(p?.yillik_izin_devir_gun ?? 0), norm_kadro_disi: String(p?.norm_kadro_disi ?? 0), bes_uygula: String(p?.bes_uygula ?? 1), bes_tutar: para(p?.bes_tutar_kurus),
});
const personelKaydi = (f: FormDegeri): Partial<Personel> => ({
  ...kimlikKaydi(f), ad: f.ad!, soyad: f.soyad!, tc_kimlik_no: bosNull(f.tc_kimlik_no), sicil_no: bosNull(f.sicil_no), sube_id: Number(f.sube_id), lokasyon_id: sayiNull(f.lokasyon_id), ise_giris: f.ise_giris!, ...("isten_cikis" in f ? { isten_cikis: bosNull(f.isten_cikis) } : {}),
  departman: bosNull(f.departman), gorev: bosNull(f.gorev), meslek_kodu: bosNull(f.meslek_kodu), sozlesme_turu: f.sozlesme_turu as Personel["sozlesme_turu"], kidem_baslangic: bosNull(f.kidem_baslangic), ucret_kurus: kurusNull(f.ucret) ?? 0, ucret_sekli: f.ucret_sekli as Personel["ucret_sekli"], tahakkuk_sekli: f.tahakkuk_sekli as Personel["tahakkuk_sekli"], ucret_tipi: f.ucret_tipi as Personel["ucret_tipi"],
  grup: f.grup, engelli_derece: f.grup === "ENGELLİ" ? (sayiNull(f.engelli_derece) as 1 | 2 | 3 | null) : null, kanun_no: f.kanun_no, asgari_istisna_uygula: evetMi(f.asgari_istisna_uygula), mesai_bicimi: f.mesai_bicimi as Personel["mesai_bicimi"], ise_giris_devir_kurus: kurusNull(f.devir) ?? 0, ise_giris_au_devir_kurus: kurusNull(f.au_devir) ?? 0,
  yillik_izin_devir_gun: sayiNull(f.yillik_izin_devir_gun) ?? 0, yillik_izin_devir_tarihi: bosNull(f.yillik_izin_devir_tarihi), norm_kadro_disi: evetMi(f.norm_kadro_disi), bes_uygula: evetMi(f.bes_uygula), bes_sekli: bosNull(f.bes_sekli) as Personel["bes_sekli"], bes_orani: f.bes_sekli === "ORAN" ? bosNull(f.bes_orani) : null, bes_tutar_kurus: f.bes_sekli === "TUTAR" ? kurusNull(f.bes_tutar) : null, bes_cikis_tarihi: bosNull(f.bes_cikis_tarihi),
});
const tanimlar = (firmaId: number) => Promise.all([api()["kayit:liste"]("sube", { firma_id: firmaId }, ["kod"]), api()["kayit:liste"]("lokasyon", { firma_id: firmaId }, ["kod"])]);

export async function personelDuzenle(b: Baglam, id: number): Promise<boolean> {
  // Form her zaman kaydın güncel hâliyle açılır; sürüm de onunla gider (başkasının değişikliği ezilmez)
  const p = (await api()["kayit:liste"]("personel", { id }))[0];
  if (!p) throw new Error("Personel bulunamadı");
  const [subeler, loks] = await tanimlar(p.firma_id);
  return formKaydet(b, `${p.ad} ${p.soyad}`, personelAlanlari(subeler, loks, false), personelFormu(p, undefined, b.bugun), async (f) => {
    const fark = yazilabilir(degisenler(p, personelKaydi(f))) as Partial<Personel>;
    if (!Object.keys(fark).length) return;
    const surum = (p as unknown as { surum?: unknown }).surum;
    await api()["kayit:guncelle"]("personel", p.id, (typeof surum === "number" ? { ...fark, surum } : fark) as Partial<Personel>);
  });
}
async function personelEkle(b: Baglam): Promise<boolean> {
  if (!b.firmaId) { const b2 = await firmaIste(b); if (!b2) return false; b = b2; }
  const firmaId = b.firmaId!;
  const [subeler, loks] = await tanimlar(firmaId);
  if (!subeler.length) { b.arac.ileti("Önce Firmalar > SGK işyerleri sekmesinden bir işyeri ekleyin.", "uyari"); return false; }
  return formKaydet(b, "İşe giriş", personelAlanlari(subeler, loks, true), personelFormu(null, subeler.length === 1 ? subeler[0]!.id : undefined, b.bugun), async (f) => {
    const { ad, soyad, tc_kimlik_no: tc } = f as { ad: string; soyad: string; tc_kimlik_no: string };
    const k = await api()["kisi:tcAra"](tc);
    let karaListeOnay = false;
    if (k?.kisi.durum === "KARA_LİSTE") {
      karaListeOnay = await b.arac.onay("Bu kişi kara listede. Yine de işe alınsın mı?", { tehlike: true, aciklama: k.kisi.kara_liste_nedeni ?? undefined });
      if (!karaListeOnay) throw new Error("Kara listedeki kişi için onay verilmedi.");
    }
    const { notlar: _n, ...kimlik } = kimlikKaydi(f);
    await api()["personel:iseGiris"]({ firmaId, kisiId: k?.kisi.id ?? null, kisi: { tc_kimlik_no: tc, ad, soyad, ...kimlik }, personel: personelKaydi(f) as Record<string, string | number | null>, karaListeOnay });
  }, { bitti: "İşe giriş kaydedildi." });
}

// ── İşten çıkış ──
const cikisBolumleri = (h: CikisHesabi): Bolum[] => [
  bolum("Çıkış", [cift("Tarih", tarihGoster(h.girdi.cikisTarihi)), cift("Kod", `${h.girdi.cikisKodu} ${CIKIS_KODLARI.find((k) => k.kod === h.girdi.cikisKodu)?.ad ?? ""}`), cift("Hizmet süresi", `${h.hizmet.yil} yıl ${h.hizmet.ay} ay ${h.hizmet.gun} gün`)]),
  ...(h.kidem ? [bolum("Kıdem tazminatı", [cift("Esas ücret", tl(h.kidem.esasUcret)), cift("Tavan", tl(h.kidem.tavan)), cift("Brüt", tl(h.kidem.brut)), cift("Damga", tl(h.kidem.damga)), cift("Net", tl(h.kidem.net), "vurgu")])] : []),
  ...(h.ihbar ? [bolum("İhbar tazminatı", [cift("Gün", `${h.ihbar.gun} (yasal ${h.ihbar.yasalGun})`), cift("Brüt", tl(h.ihbar.brut), h.ihbar.vergi ? undefined : "vurgu"), ...(h.ihbar.vergi ? [cift("Gelir vergisi", tl(h.ihbar.vergi.gelirVergisi)), cift("Damga", tl(h.ihbar.vergi.damga)), cift("Net", tl(h.ihbar.vergi.net), "vurgu")] : [])])] : []),
  ...(h.izin ? [bolum("Kullanılmayan izin", [cift("Gün", h.izin.gun), cift(h.izin.netMi ? "Net tutar" : "Brüt tutar", tl(h.izin.tutar), "vurgu")])] : []),
  ...(h.bordro ? [bolum(`Son bordro ${h.bordro.donem} (${h.bordro.durum})`, [cift("Brüt", tl(h.bordro.brutToplam)), cift("Net ödenecek", tl(h.bordro.netOdenecek))])] : []),
  bolum("Toplam ödenecek", [cift("Net", tl(h.toplamOdenecek), "iyi")]),
  ...(h.uyarilar.length ? [bolum("Uyarılar", h.uyarilar.map((u) => cift("!", u, "uyari")))] : []),
];
/** Çıkış formu ve hesap dökümü; `yalnizHesap` kayıtlı çıkışı okumaz, istisnayı sormaz. */
async function cikisHesapla(b: Baglam, p: Personel, yalnizHesap: boolean) {
  const h = yalnizHesap ? null : await api()["cikis:getir"](p.id);
  const g = h?.girdi;
  const hak = [{ deger: "", etiket: "çıkış koduna göre" }, { deger: "1", etiket: "var" }, { deger: "0", etiket: "yok" }];
  const hakD = (x: boolean | null | undefined) => (x == null ? "" : x ? "1" : "0");
  const d = await b.arac.form(`${yalnizHesap ? "Tazminat hesabı" : "İşten çıkış"}: ${p.ad} ${p.soyad}`, [
    { ad: "tarih", etiket: "Çıkış tarihi", t: "tarih", zorunlu: true }, { ad: "kod", etiket: "SGK çıkış kodu", t: "secim", zorunlu: true, secenekler: CIKIS_KODLARI.map((k) => ({ deger: k.kod, etiket: `${k.kod} ${k.ad}` })) },
    { ad: "kidem", etiket: "Kıdem başlangıcı", t: "tarih", ipucu: "boş: işe giriş" }, { ad: "brut", etiket: "Giydirilmiş brüt", t: "kurus", ipucu: "boş: bordrodan" }, { ad: "kidemHak", etiket: "Kıdem hakkı", t: "secim", secenekler: hak }, { ad: "ihbarHak", etiket: "İhbar hakkı", t: "secim", secenekler: hak },
    { ad: "ihbarGun", etiket: "İhbar günü", t: "sayi", ipucu: "boş: yasal süre" }, { ad: "izinGun", etiket: "Kullanılmayan izin", t: "sayi", ipucu: "boş: bakiyeden" }, ...(yalnizHesap ? [] : [{ ad: "yaz", etiket: "İhbar nereye", t: "secim", secenekler: [{ deger: "0", etiket: "Tazminat Bordrosu" }, { deger: "1", etiket: "ücret bordrosu (istisna)" }] } satisfies Alan]), { ad: "aciklama", etiket: "Açıklama" },
  ], { tarih: g?.cikisTarihi ?? p.isten_cikis ?? b.bugun, kod: g?.cikisKodu ?? p.cikis_nedeni?.padStart(2, "0") ?? "", kidem: g?.kidemBaslangic ?? "", brut: para(g?.giydirilmisBrutKurus), kidemHak: hakD(g?.kidemHak), ihbarHak: hakD(g?.ihbarHak), ihbarGun: metin(g?.ihbarGun), izinGun: metin(g?.izinGun), yaz: g?.ihbarBordroyaYaz ? "1" : "0", aciklama: g?.aciklama ?? "" },
  { aciklama: yalnizHesap ? "Yalnız hesaplar; hiçbir şey kaydetmez." : "Önce hesap gösterilir; onaylarsanız kaydedilir.", dugme: "Hesapla" });
  if (!d) return null;
  const hakC = (x: string | undefined) => (x === "" || x === undefined ? null : x === "1");
  const girdi: CikisGirdi = { cikisTarihi: d.tarih!, cikisKodu: d.kod!, kidemBaslangic: bosNull(d.kidem), giydirilmisBrutKurus: kurusNull(d.brut), kidemHak: hakC(d.kidemHak), ihbarHak: hakC(d.ihbarHak), ihbarGun: sayiNull(d.ihbarGun), izinGun: bosNull(d.izinGun), aciklama: bosNull(d.aciklama), ihbarBordroyaYaz: d.yaz === "1" };
  const o = await api()["cikis:onizle"](p.id, girdi);
  await b.arac.bilgi(yalnizHesap ? "Tazminat hesabı (kaydedilmez)" : "Çıkış hesabı (henüz kaydedilmedi)", cikisBolumleri(o));
  return { g, girdi, o };
}
export async function tazminatHesabi(b: Baglam): Promise<void> {
  const { liste, secenekler } = await personelSecenekleri(b);
  const id = await b.arac.sec("Kimin tazminatı hesaplansın?", secenekler);
  const p = id ? liste.find((x) => String(x.id) === String(id)) : undefined;
  if (p) await cikisHesapla(b, p, true);
}
async function istenCikis(b: Baglam, p: Personel): Promise<boolean> {
  const s = await cikisHesapla(b, p, false);
  if (!s) return false;
  const { g, girdi, o } = s;
  return onayla(b, `${p.ad} ${p.soyad} için çıkış ${tarihGoster(girdi.cikisTarihi)} tarihiyle kaydedilsin mi?`, () => api()["cikis:kaydet"](p.id, { ...girdi, ihbarBordroyaYaz: g && g.ihbarBordroyaYaz === girdi.ihbarBordroyaYaz ? null : girdi.ihbarBordroyaYaz }), "İşten çıkış kaydedildi.", { aciklama: `Toplam ödenecek ${tl(o.toplamOdenecek)} TL. Personel kartına çıkış tarihi ve nedeni yazılır; kıdem${girdi.ihbarBordroyaYaz ? " Tazminat Bordrosu'na, ihbar ve izin ücreti" : " ve ihbar Tazminat Bordrosu'na, izin ücreti"} ücret bordrosuna girer.` });
}

const bordroGecmisi = (p: { id: number; ad: string; soyad: string }): Ekran => ({
  baslik: `${p.ad} ${p.soyad}`,
  sekmeler: [
    sekme<PersonelBordroOzeti>({ ad: "Bordro geçmişi", anahtar: (r) => `${r.yil}-${r.ay}-${r.istihdamId}`, yukle: async () => ({ satirlar: await api()["bordro:gecmis"](p.id) }), kolonlar: [{ b: "Dönem", d: (r) => donemMetni(r.yil, r.ay) }, { b: "Durum", d: (r) => r.durum, renk: (r) => (r.durum === "KİLİTLİ" ? "iyi" : "uyari") }, { b: "Gün", d: (r) => r.primGunu, t: "sayi" }, { b: "Brüt", d: (r) => r.brutToplamKurus, t: "kurus", top: true }, { b: "Net ödenecek", d: (r) => r.netOdenecekKurus, t: "kurus", top: true }] }),
    sekme<PersonelGecmisSatiri>({ ad: "Kart geçmişi", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["personel:gecmis"](p.id) }), kolonlar: [{ b: "Tarih", d: (r) => r.tarih, t: "tarih" }, { b: "Tür", d: (r) => r.tur }, { b: "Eski", d: (r) => r.eski_deger }, { b: "Yeni", d: (r) => r.yeni_deger }, { b: "Ücret", d: (r) => r.ucret_kurus, t: "kurus" }, { b: "Kaynak", d: (r) => r.kaynak }, { b: "Açıklama", d: (r) => r.aciklama }] }),
    sekme<YillikIzinDurumu>({ ad: "Yıllık izin", anahtar: (r) => String(r.personelId), yukle: async (b) => ({ satirlar: await api()["izin:yillik"](null, b.bugun, p.id) }), kolonlar: yillikKolon() }),
  ],
});

interface PersonelSatiri extends Personel { sube: string; lokasyon: string; firma: string }
export const personel: Ekran = {
  baslik: "Personel Listesi", firma: "hepsi",
  sekmeler: ([["Çalışanlar", (p: Personel, bugun: string) => !p.isten_cikis || p.isten_cikis >= bugun], ["Ayrılanlar", (p: Personel, bugun: string) => !!p.isten_cikis && p.isten_cikis < bugun], ["Tümü", () => true]] as const).map(([ad, suz]) => sekme<PersonelSatiri>({
    ad, anahtar: (r) => String(r.id),
    yukle: async (b) => {
      const f: Record<string, number> = b.firmaId ? { firma_id: b.firmaId } : {};
      const [l, s, k] = await Promise.all([api()["kayit:liste"]("personel", f, ["soyad", "ad"]), api()["kayit:liste"]("sube", f, ["kod"]), api()["kayit:liste"]("lokasyon", {}, ["kod"])]);
      return { satirlar: l.filter((p) => suz(p, b.bugun)).map((p) => ({ ...p, sube: s.find((x) => x.id === p.sube_id)?.ad ?? "", lokasyon: k.find((x) => x.id === p.lokasyon_id)?.ad ?? "", firma: b.firmalar.find((x) => x.id === p.firma_id)?.kod ?? "" })) };
    },
    kolonlar: [
      { b: "Ad Soyad", d: (r) => `${r.ad} ${r.soyad}` }, { b: "Firma", d: (r) => r.firma }, { b: "Sicil", d: (r) => r.sicil_no }, { b: "SGK işyeri", d: (r) => r.sube }, { b: "Lokasyon", d: (r) => r.lokasyon }, { b: "Görev", d: (r) => r.gorev }, ...(alanDurumu("ucret_kurus") === "gizli" ? [] : [{ b: "Ücret", d: (r: PersonelSatiri) => r.ucret_kurus, t: "kurus" as const, top: true }]), { b: "Giriş", d: (r) => r.ise_giris, t: "tarih" }, { b: "Çıkış", d: (r) => r.isten_cikis, t: "tarih", renk: () => "hata" as const },
      { b: "Tahakkuk", d: (r) => r.tahakkuk_sekli }, { b: "Grup", d: (r) => r.grup, renk: (r) => (r.grup === "NORMAL" ? "soluk" : "vurgu") }, { b: "Departman", d: (r) => r.departman }, { b: "Kanun", d: (r) => r.kanun_no },
    ],
    ayrinti: (r) => {
      const g = (k: string, e: string, d: unknown) => (alanDurumu(k) === "gizli" ? [] : [cift(e, d)]);
      return [
        bolum("Çalışma", [cift("Firma", r.firma), cift("SGK işyeri", r.sube), cift("Lokasyon", r.lokasyon), cift("Departman", r.departman), cift("Görev", r.gorev), cift("İşe giriş", tarihGoster(r.ise_giris)), ...(r.isten_cikis ? [cift("İşten çıkış", tarihGoster(r.isten_cikis), "hata"), cift("Çıkış nedeni", r.cikis_nedeni)] : []), cift("Sözleşme", r.sozlesme_turu)]),
        bolum("Ücret", [...g("ucret_kurus", "Ücret", `${para(r.ucret_kurus)} ${r.tahakkuk_sekli} ${r.ucret_sekli}`), cift("Grup", r.grup), cift("Kanun", r.kanun_no), cift("Mesai", r.mesai_bicimi), ...g("bes_uygula", "BES", r.bes_uygula ? r.bes_sekli ?? "evet" : "yok")]),
        bolum("Kimlik ve iletişim", [...g("tc_kimlik_no", "TC", r.tc_kimlik_no), ...g("dogum_tarihi", "Doğum", tarihGoster(r.dogum_tarihi)), ...g("telefon", "Telefon", r.telefon), ...g("eposta", "E-posta", r.eposta), ...g("banka_adi", "Banka", r.banka_adi), ...g("iban", "IBAN", r.iban ? ibanBicimle(r.iban) : "")]),
      ];
    },
    ac: (r, b) => (b.salt ? b.arac.ac(bordroGecmisi(r)) : personelDuzenle(b, r.id)),
    islemler: (r, _s, b): Islem[] => [
      { ad: "Yeni personel (işe giriş)", fn: "yeni", yazma: true, calis: () => personelEkle(b) },
      ...(r ? [
        { ad: `Kartı düzenle: ${r.ad} ${r.soyad}`, fn: "duzenle" as const, yazma: true, calis: () => personelDuzenle(b, r.id) },
        { ad: "Bordro, kart ve izin geçmişi", calis: () => b.arac.ac(bordroGecmisi(r)) },
        { ad: "İşten çıkış: kıdem, ihbar, izin", yazma: true, calis: () => istenCikis(b, r) },
        ...(r.isten_cikis ? [
          { ad: "Çıkış dökümü (PDF)", calis: () => dosya(b, () => api()["cikis:dokum"](r.id)) },
          { ad: "İşten çıkışı geri al", yazma: true, calis: () => onayla(b, `${r.ad} ${r.soyad} için kayıtlı çıkış geri alınsın mı?`, () => api()["cikis:sil"](r.id), "Çıkış geri alındı.", { tehlike: true, aciklama: "Kişi Tazminat Bordrosu'ndan düşer; bu kayıttan ücret bordrosuna yazılan izin ücreti (ve istisna ihbar) kaldırılır." }) },
          { ad: "Yeniden işe giriş", yazma: true, calis: () => formKaydet(b, "Yeniden işe giriş", [{ ad: "t", etiket: "Yeni giriş tarihi", t: "tarih", zorunlu: true }], { t: b.bugun }, (d) => api()["personel:yenidenGiris"](r.id, d.t!)) },
        ] : [{ ad: "Başka SGK işyerine nakil", yazma: true, calis: async () => {
          const [subeler, loks] = await tanimlar(r.firma_id);
          return formKaydet(b, `Nakil: ${r.ad} ${r.soyad}`, [{ ad: "c", etiket: "Çıkış tarihi", t: "tarih", zorunlu: true }, { ad: "g", etiket: "Giriş tarihi", t: "tarih", zorunlu: true }, { ad: "s", etiket: "Yeni SGK işyeri", t: "secim", zorunlu: true, secenekler: subeler.filter((x) => x.id !== r.sube_id).map((x) => ({ deger: String(x.id), etiket: `${x.kod} ${x.ad}` })) }, { ad: "l", etiket: "Yeni lokasyon", t: "secim", bosOlur: true, secenekler: loks.map((x) => ({ deger: String(x.id), etiket: `${x.kod} ${x.ad}` })) }],
            { c: b.bugun, g: b.bugun, s: "", l: metin(r.lokasyon_id) }, (d) => api()["personel:nakil"](r.id, { cikisTarihi: d.c!, girisTarihi: d.g!, subeId: Number(d.s), lokasyonId: sayiNull(d.l) }));
        } }]),
        silIslemi(b, "Personel kaydını sil", `${r.ad} ${r.soyad} silinsin mi? Bordrosu olan kayıt silinemez.`, () => api()["kayit:sil"]("personel", r.id)),
        { ad: "Özlük dosyası", calis: () => b.arac.ac(ozlukDosyasi(`${r.ad} ${r.soyad}`, { personelId: r.id })) },
      ] : []),
    ],
    bos: "Personel yok. F8 ile işe giriş yapın.",
  })),
};

// ── Kişi kartları ──
const KISI_ALAN = (): Alan[] => GRUP_ALAN([
  { ad: "tc_kimlik_no", etiket: "TC kimlik no", zorunlu: true, bolum: "Kişi", denetle: (d) => (tcGecerli(d) ? null : "TC kimlik no geçersiz") }, { ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "soyad", etiket: "Soyad", zorunlu: true },
  { ad: "durum", etiket: "Durum", t: "secim", secenekler: KISI_DURUMLARI }, { ad: "kara_liste_nedeni", etiket: "Kara liste nedeni", denetle: (d, t) => (t.durum === "KARA_LİSTE" && !d ? "Kara liste nedeni gerekli" : null) }, { ad: "kan_grubu", etiket: "Kan grubu" }, ...KIMLIK]);
const kisiForm = (b: Baglam, k: KisiOzeti | null) => formKaydet(b, k ? `${k.ad} ${k.soyad}` : "Yeni kişi", KISI_ALAN(), { ...kimlikFormu(k), tc_kimlik_no: k?.tc_kimlik_no ?? "", ad: k?.ad ?? "", soyad: k?.soyad ?? "", durum: k?.durum ?? "AKTİF", kara_liste_nedeni: k?.kara_liste_nedeni ?? "", kan_grubu: k?.kan_grubu ?? "" },
  (f) => api()["kisi:kaydet"](yazilabilir({ ...kimlikKaydi(f), tc_kimlik_no: f.tc_kimlik_no!, ad: f.ad!, soyad: f.soyad!, durum: f.durum as Kisi["durum"], kara_liste_nedeni: bosNull(f.kara_liste_nedeni), kan_grubu: bosNull(f.kan_grubu) }) as Partial<Kisi>, k?.id));
const istihdamlar = (k: KisiOzeti): Ekran => ({ baslik: `${k.ad} ${k.soyad}`, sekmeler: [sekme<KisiIstihdamSatiri>({ ad: "Çalışma dönemleri", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["kisi:istihdamlar"](k.id) }), kolonlar: [{ b: "Firma", d: (r) => r.firma_kod }, { b: "SGK işyeri", d: (r) => `${r.sube_kod} ${r.sube_ad}` }, { b: "Lokasyon", d: (r) => r.lokasyon_ad }, { b: "Giriş", d: (r) => r.ise_giris, t: "tarih" }, { b: "Çıkış", d: (r) => r.isten_cikis, t: "tarih" }, { b: "Görev", d: (r) => r.gorev }, { b: "Ücret", d: (r) => r.ucret_kurus, t: "kurus" }, { b: "Grup", d: (r) => r.grup }] })] });
export const kisiler: Ekran = {
  baslik: "Kişi Kartları",
  sekmeler: [sekme<KisiOzeti>({
    ad: "Kişiler", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await api()["kisi:liste"]() }),
    kolonlar: [{ b: "Ad Soyad", d: (r) => `${r.ad} ${r.soyad}` }, { b: "TC", d: (r) => r.tc_kimlik_no }, { b: "Durum", d: (r) => r.durum, renk: (r) => (r.durum === "KARA_LİSTE" ? "hata" : r.durum === "PASİF" ? "soluk" : "iyi") }, { b: "Çalıştığı firmalar", d: (r) => r.aktif_firmalar }, { b: "Aktif", d: (r) => r.aktif_personel_sayisi, t: "sayi" }, { b: "Dönem", d: (r) => r.toplam_personel_sayisi, t: "sayi" }, { b: "Belge", d: (r) => r.belge_sayisi, t: "sayi" }, { b: "Son bordro", d: (r) => r.son_bordro_donemi }, { b: "Telefon", d: (r) => r.telefon }],
    islemler: (r, _s, b) => [{ ad: "Yeni kişi", fn: "yeni", yazma: true, calis: () => kisiForm(b, null) }, ...(r ? [{ ad: `Kartı düzenle: ${r.ad} ${r.soyad}`, fn: "duzenle" as const, yazma: true, calis: () => kisiForm(b, r) }, { ad: "Çalışma dönemleri", calis: () => b.arac.ac(istihdamlar(r)) }, { ad: "Özlük dosyası", calis: () => b.arac.ac(ozlukDosyasi(`${r.ad} ${r.soyad}`, { kisiId: r.id })) }, silIslemi(b, "Kişiyi sil", `${r.ad} ${r.soyad} silinsin mi?`, () => api()["kisi:sil"](r.id))] : [])],
    bos: "Kişi kartı yok. İşe girişte otomatik açılır; F8 ile de eklenir.",
  })],
};

// ── İzin ve avans ──
type IzinSatiri = Izin & PersonelBaglami;
type AvansSatiri = Avans & PersonelBaglami;
const kisiKolon = <R extends Partial<Pick<PersonelBaglami, "firma_kod">> & Pick<PersonelBaglami, "ad" | "soyad">>() => [{ b: "Ad Soyad", d: (r: R) => `${r.ad} ${r.soyad}` }, { b: "Firma", d: (r: R) => r.firma_kod }];
async function izinForm(b: Baglam, r: IzinSatiri | null) {
  const { secenekler } = await personelSecenekleri(b);
  const web = kullaniciIzinleri() !== null; // ödeme ve işbaşı yalnız sunucu sürümünde
  const gunOner = async (_d: string, t: FormDegeri) => {
    if (!t.tur || !t.baslangic || t.kullanim === "ÖDEME") return;
    const bitis = t.bitis && t.bitis >= t.baslangic ? t.bitis : t.baslangic;
    return { bitis, gun: String(await api()["izin:gunOner"](t.tur, t.baslangic, bitis)).replace(".", ","), ...(web ? { isbasi: iseDonus(bitis) } : {}) };
  };
  return formKaydet(b, r ? `İzin: ${r.ad} ${r.soyad}` : "Yeni izin", [
    { ad: "p", etiket: "Personel", t: "secim", zorunlu: true, salt: !!r, secenekler }, { ad: "tur", etiket: "İzin türü", t: "secim", secenekler: IZIN_TURLERI.filter((t) => web || t !== "ALACAK").map((t) => ({ deger: t, etiket: IZIN_TURU_ADI[t] })), degisince: gunOner },
    ...(web ? [{ ad: "kullanim", etiket: "Kullanım tipi", t: "secim" as const, secenekler: Object.entries(IZIN_KULLANIMI_ADI).map(([deger, etiket]) => ({ deger, etiket })), ipucu: "Ödeme: yalnız yıllık izinde, tarih istenmez" },
      { ad: "odeme_donemi", etiket: "Ödeme ayı", t: "ay" as const, ipucu: "yalnız ödemede" }] : []),
    { ad: "baslangic", etiket: "Başlangıç", t: "tarih", zorunlu: !web, degisince: gunOner }, { ad: "bitis", etiket: "Bitiş", t: "tarih", zorunlu: !web, degisince: gunOner, denetle: (d, t) => (t.kullanim !== "ÖDEME" && d < t.baslangic! ? "Bitiş, başlangıçtan önce olamaz" : null) }, { ad: "gun", etiket: "Gün", t: "sayi", zorunlu: true, ipucu: "otomatik dolar, değiştirilebilir" }, ...(web ? [{ ad: "isbasi", etiket: "İşbaşı tarihi", t: "tarih" as const }] : []), { ad: "aciklama", etiket: "Açıklama" },
  ], { p: metin(r?.personel_id), tur: r?.tur ?? "YILLIK", kullanim: r?.kullanim ?? "İZİN", odeme_donemi: r?.odeme_donemi ?? b.donem, isbasi: r ? r.isbasi ?? "" : iseDonus(b.bugun), baslangic: r?.baslangic ?? b.bugun, bitis: r?.bitis ?? b.bugun, gun: metin(r?.gun ?? 1).replace(".", ","), aciklama: r?.aciklama ?? "" }, (d) => {
    const odeme = web && d.kullanim === "ÖDEME";
    const v = { personel_id: Number(d.p), tur: d.tur as Izin["tur"], baslangic: odeme ? null : bosNull(d.baslangic), bitis: odeme ? null : bosNull(d.bitis), gun: Number(d.gun), aciklama: bosNull(d.aciklama),
      ...(web ? { kullanim: d.kullanim as Izin["kullanim"], odeme_donemi: odeme ? bosNull(d.odeme_donemi) : null, isbasi: odeme ? null : bosNull(d.isbasi) } : {}) };
    return r ? api()["kayit:guncelle"]("izin", r.id, v) : api()["kayit:ekle"]("izin", v);
  }, { aciklama: "Ücretsiz izin, rapor ve devamsızlık o ayın prim gününü otomatik düşürür." });
}
async function avansForm(b: Baglam, r: AvansSatiri | null) {
  const { secenekler } = await personelSecenekleri(b);
  return formKaydet(b, r ? `Avans: ${r.ad} ${r.soyad}` : "Yeni avans", [
    { ad: "p", etiket: "Personel", t: "secim", zorunlu: true, salt: !!r, secenekler }, { ad: "tarih", etiket: "Tarih", t: "tarih", zorunlu: true, degisince: (d) => ({ ay: d.slice(0, 7) }) }, { ad: "tutar", etiket: "Tutar", t: "kurus", zorunlu: true, denetle: (d) => ((kurusNull(d) ?? 0) > 0 ? null : "Tutar sıfırdan büyük olmalı") }, { ad: "ay", etiket: "Kesileceği ay", t: "ay", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama" },
  ], { p: metin(r?.personel_id), tarih: r?.tarih ?? b.bugun, tutar: para(r?.tutar_kurus), ay: r?.kesinti_donemi ?? b.donem, aciklama: r?.aciklama ?? "" }, (d) => {
    const v = { personel_id: Number(d.p), tarih: d.tarih!, tutar_kurus: kurusNull(d.tutar)!, kesinti_donemi: d.ay!, aciklama: bosNull(d.aciklama) };
    return r ? api()["kayit:guncelle"]("avans", r.id, v) : api()["kayit:ekle"]("avans", v);
  });
}
function yillikKolon() {
  return [...kisiKolon<YillikIzinDurumu>(), { b: "Lokasyon", d: (r: YillikIzinDurumu) => r.lokasyon_ad }, { b: "Başlangıç", d: (r: YillikIzinDurumu) => r.baslangic, t: "tarih" as const }, { b: "Kıdem yılı", d: (r: YillikIzinDurumu) => r.kidemYili, t: "sayi" as const }, { b: "Devir", d: (r: YillikIzinDurumu) => r.devirGun, t: "sayi" as const }, { b: "Hak", d: (r: YillikIzinDurumu) => r.hakEdilen, t: "sayi" as const, top: true }, { b: "Kullanılan", d: (r: YillikIzinDurumu) => r.kullanilan, t: "sayi" as const, top: true },
    { b: "Kalan", d: (r: YillikIzinDurumu) => r.kalan, t: "sayi" as const, top: true, renk: (r: YillikIzinDurumu) => (r.kalan < 0 ? "hata" as const : "iyi" as const) }, { b: "Sonraki hak", d: (r: YillikIzinDurumu) => r.sonrakiHakTarihi, t: "tarih" as const }];
}
export const izin: Ekran = {
  baslik: "İzin & Avans", firma: "hepsi", donem: "yil",
  sekmeler: [
    sekme<IzinSatiri>({
      ad: "İzinler", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: await api()["izin:liste"](b.firmaId, b.yil) }),
      kolonlar: [...kisiKolon<IzinSatiri>(), { b: "Tür", d: (r) => IZIN_TURU_ADI[r.tur], renk: (r) => (r.tur === "YILLIK" || r.tur === "MAZERET" ? undefined : "uyari") }, { b: "Başlangıç", d: (r) => r.baslangic, t: "tarih" }, { b: "Bitiş", d: (r) => r.bitis, t: "tarih" }, { b: "İşbaşı", d: (r) => r.isbasi, t: "tarih" }, { b: "Kullanım", d: (r) => (r.kullanim === "ÖDEME" ? `Ödeme ${r.odeme_donemi}` : "İzin") }, { b: "Gün", d: (r) => r.gun, t: "sayi", top: true }, { b: "Form no", d: (r) => r.form_no }, { b: "Lokasyon", d: (r) => r.lokasyon_ad }, { b: "Açıklama", d: (r) => r.aciklama }],
      islemler: (r, _s, b) => [{ ad: "Yeni izin", fn: "yeni", yazma: true, calis: () => izinForm(b, null) }, ...(r ? [{ ad: "İzni düzenle", fn: "duzenle" as const, yazma: true, calis: () => izinForm(b, r) }, silIslemi(b, "İzni sil", `${r.ad} ${r.soyad}, ${r.baslangic ? `${tarihGoster(r.baslangic)} başlangıçlı izin` : `${r.odeme_donemi} izin ödemesi`} silinsin mi?`, () => api()["kayit:sil"]("izin", r.id))] : [])],
      bos: "Bu yıl izin kaydı yok. F8 ile ekleyin.",
    }),
    sekme<AvansSatiri>({
      ad: "Avanslar", anahtar: (r) => String(r.id), yukle: async (b) => ({ satirlar: await api()["avans:liste"](b.firmaId, b.yil) }),
      kolonlar: [...kisiKolon<AvansSatiri>(), { b: "Tarih", d: (r) => r.tarih, t: "tarih" }, { b: "Tutar", d: (r) => r.tutar_kurus, t: "kurus", top: true }, { b: "Kesileceği ay", d: (r) => r.kesinti_donemi }, { b: "Lokasyon", d: (r) => r.lokasyon_ad }, { b: "Açıklama", d: (r) => r.aciklama }],
      islemler: (r, _s, b) => [{ ad: "Yeni avans", fn: "yeni", yazma: true, calis: () => avansForm(b, null) }, ...(r ? [{ ad: "Avansı düzenle", fn: "duzenle" as const, yazma: true, calis: () => avansForm(b, r) }, silIslemi(b, "Avansı sil", `${r.ad} ${r.soyad}, ${para(r.tutar_kurus)} TL avans silinsin mi?`, () => api()["kayit:sil"]("avans", r.id))] : [])],
      bos: "Bu yıl avans kaydı yok. F8 ile ekleyin.",
    }),
    sekme<YillikIzinDurumu>({ ad: "Yıllık izin bakiyesi", anahtar: (r) => String(r.personelId), yukle: async (b) => ({ satirlar: await api()["izin:yillik"](b.firmaId, b.bugun) }), kolonlar: yillikKolon() }),
  ],
};

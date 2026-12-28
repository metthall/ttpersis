/**
 * Faz 9 (2. kısım) — Belgeler: Word şablonları (`belge_sablonu`), personel özlük dosyası (`personel_belgesi`) ve şablona giden
 * veri sözlüğü (`belgeVerisi`). Dosya içerikleri BLOB; denetim izine yalnız üst bilgi yazılır (içerik değil).
 * Doldurma Python işçisinde (docxtpl); bu modül yalnız veriyi hazırlar ve kayıtları tutar.
 */
import { D } from "@bordro/motor";
import { denetle } from "./kayitlar.js";
import { markaGetir } from "./marka.js";
import { CIKIS_KODLARI, type OzlukBelgesi, type SablonBilgisi } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export { BELGE_TURLERI, OZLUK_TURLERI, BELGE_ALANLARI, tarihTr, tlMetin, sayiYazi, tutarYazi } from "./belge-saf.js";
import { AYLAR, iban4, iseDonus, tarihTr, tlMetin, tutarYazi } from "./belge-saf.js";

/* ------------------------------------------------------------------ veri sözlüğü */

type Satir = Record<string, string | number | null>;
export type BelgeVerisi = Record<string, Record<string, string | number> | string>;

/** Şablona giden veri (tüm metinler biçimli). İzin/avans yalnız istenirse; çıkış kaydı varsa otomatik. */
export function belgeVerisi(
  vt: Veritabani, personelId: number, ek: { izinId?: number | null; avansId?: number | null; icraId?: number | null; arabuluculukId?: number | null } = {},
): BelgeVerisi {
  const p = vt.tek<Satir>("SELECT * FROM personel WHERE id = :id", { id: personelId });
  if (!p) throw new Error("Personel bulunamadı");
  const f = vt.tek<Satir>("SELECT * FROM firma WHERE id = :id", { id: p.firma_id as number })!;
  const s = vt.tek<Satir>("SELECT * FROM sube WHERE id = :id", { id: p.sube_id as number }) ?? {};
  const l = p.lokasyon_id ? vt.tek<Satir>("SELECT * FROM lokasyon WHERE id = :id", { id: p.lokasyon_id }) : undefined;
  const m = (v: unknown) => (v == null ? "" : String(v));
  const ucret = D(Number(p.ucret_kurus ?? 0)).div(100);
  const veri: BelgeVerisi = {
    bugun: tarihTr(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" })),
    firma: {
      unvan: m(f.unvan), adres: m(f.adres), vergi_dairesi: m(f.vergi_dairesi), vergi_no: m(f.vergi_no), telefon: m(f.telefon), eposta: m(f.eposta),
      alt_bilgi: markaGetir(vt, Number(f.id)).altBilgi ?? "",
    },
    sube: { ad: m(s.ad), kod: m(s.kod), sicil: m(s.sgk_sicil_no), il: m(s.il), ilce: m(s.ilce) },
    lokasyon: { ad: m(l?.ad), kod: m(l?.kod), adres: m(l?.adres) },
    personel: {
      sicil: m(p.sicil_no), ad: m(p.ad), soyad: m(p.soyad), ad_soyad: `${m(p.ad)} ${m(p.soyad)}`, tc: m(p.tc_kimlik_no),
      sgk_sicil: m(p.sgk_sicil_no), dogum_tarihi: tarihTr(p.dogum_tarihi as string), dogum_yeri: m(p.dogum_yeri),
      baba_adi: m(p.baba_adi), ana_adi: m(p.ana_adi), adres: m(p.adres), telefon: m(p.telefon), eposta: m(p.eposta),
      gorev: m(p.gorev), departman: m(p.departman), meslek_kodu: m(p.meslek_kodu),
      ise_giris: tarihTr(p.ise_giris as string), isten_cikis: tarihTr(p.isten_cikis as string),
      ucret: tlMetin(ucret.toString()), ucret_yazi: tutarYazi(ucret.toString()),
      ucret_turu: p.tahakkuk_sekli === "BRÜT" ? "brüt" : "net", ucret_sekli: p.ucret_sekli === "GÜNLÜK" ? "günlük" : "aylık",
      iban: iban4(p.iban as string | null), banka: m(p.banka_adi), sozlesme_turu: m(p.sozlesme_turu).toLocaleLowerCase("tr-TR"),
    },
  };
  if (ek.izinId) {
    const i = vt.tek<Satir>("SELECT * FROM izin WHERE id = :id AND personel_id = :p", { id: ek.izinId, p: personelId });
    if (!i) throw new Error("İzin kaydı bu personele ait değil");
    const tur = m(i.tur);
    veri.izin = {
      tur: tur.charAt(0) + tur.slice(1).toLocaleLowerCase("tr-TR"), baslangic: tarihTr(i.baslangic as string), bitis: tarihTr(i.bitis as string),
      gun: String(i.gun).replace(".", ","), ise_donus: tarihTr(iseDonus(i.bitis as string)), aciklama: m(i.aciklama),
    };
  }
  if (ek.avansId) {
    const a = vt.tek<Satir>("SELECT * FROM avans WHERE id = :id AND personel_id = :p", { id: ek.avansId, p: personelId });
    if (!a) throw new Error("Avans kaydı bu personele ait değil");
    const tutar = D(Number(a.tutar_kurus)).div(100).toString();
    const [ky, ka] = m(a.kesinti_donemi).split("-");
    veri.avans = {
      tarih: tarihTr(a.tarih as string), tutar: tlMetin(tutar), tutar_yazi: tutarYazi(tutar),
      kesinti_ayi: `${AYLAR[Number(ka) - 1] ?? ""} ${ky}`, aciklama: m(a.aciklama),
    };
  }
  const c = vt.tek<Satir>("SELECT * FROM cikis_kaydi WHERE personel_id = :p", { p: personelId });
  if (c) {
    const tl = (k: unknown) => D(Number(k ?? 0)).div(100);
    const toplam = tl(c.kidem_brut_kurus).minus(tl(c.kidem_damga_kurus)).plus(tl(c.ihbar_kurus)).plus(tl(c.izin_kurus));
    const kod = m(c.cikis_kodu);
    veri.cikis = {
      tarih: tarihTr(c.cikis_tarihi as string), kod, neden: (CIKIS_KODLARI.find((x) => x.kod === kod)?.ad ?? kod).toLocaleLowerCase("tr-TR"),
      kidem: tlMetin(tl(c.kidem_brut_kurus).toString()), kidem_damga: tlMetin(tl(c.kidem_damga_kurus).toString()),
      ihbar: tlMetin(tl(c.ihbar_kurus).toString()), ihbar_gun: c.ihbar_hak ? Number(c.ihbar_gun ?? 0) : 0,
      izin_ucreti: tlMetin(tl(c.izin_kurus).toString()), izin_gun: m(c.izin_gun).replace(".", ","),
      toplam: tlMetin(toplam.toString()), toplam_yazi: tutarYazi(toplam.toString()),
    };
  }
  if (ek.icraId) {
    const ic = vt.tek<Satir>("SELECT * FROM icra_dosyasi WHERE id = :id AND personel_id = :p", { id: ek.icraId, p: personelId });
    if (!ic) throw new Error("İcra dosyası bu personele ait değil");
    const kesilenKurus = vt.tek<{ t: number | null }>(
      `SELECT SUM(CAST(j.value AS INTEGER)) AS t FROM bordro_satiri b, json_each(b.girdi, '$.icra') j
       WHERE b.personel_id = :p AND j.key = :k`,
      { p: personelId, k: String(ek.icraId) })?.t ?? 0;
    const toplamTl = ic.toplam_borc_kurus == null ? null : D(Number(ic.toplam_borc_kurus)).div(100).toString();
    const kesilenTl = D(kesilenKurus).div(100).toString();
    const kalanTl = ic.toplam_borc_kurus == null ? null : D(Math.max(0, Number(ic.toplam_borc_kurus) - kesilenKurus)).div(100).toString();
    veri.icra = {
      tur: m(ic.tur), daire: m(ic.icra_dairesi), dosya_no: m(ic.dosya_no), alacakli: m(ic.alacakli), sira: Number(ic.sira ?? 1),
      toplam_borc: toplamTl ? tlMetin(toplamTl) : "", toplam_borc_yazi: toplamTl ? tutarYazi(toplamTl) : "",
      kesilen: tlMetin(kesilenTl), kalan: kalanTl ? tlMetin(kalanTl) : "", kalan_yazi: kalanTl ? tutarYazi(kalanTl) : "",
      teblig_tarihi: tarihTr(ic.teblig_tarihi as string), cevap_son_tarihi: tarihTr(ic.cevap_son_tarihi as string),
      cevap_tarihi: tarihTr(ic.cevap_tarihi as string), iban: iban4(ic.icra_iban as string | null), aciklama: m(ic.aciklama),
    };
  }
  if (ek.arabuluculukId) {
    const ar = vt.tek<Satir>("SELECT * FROM arabuluculuk WHERE id = :id AND personel_id = :p", { id: ek.arabuluculukId, p: personelId });
    if (!ar) throw new Error("Arabuluculuk kaydı bu personele ait değil");
    const kalemler = vt.tum<Satir>(
      "SELECT yon, ad, tutar_kurus, aciklama FROM arabuluculuk_kalem WHERE arabuluculuk_id = :id ORDER BY yon, sira, id",
      { id: ek.arabuluculukId });
    const vadeler = vt.tum<Satir>(
      "SELECT vade_tarihi, tutar_kurus, odeme_tarihi FROM arabuluculuk_vade WHERE arabuluculuk_id = :id ORDER BY vade_tarihi, sira, id",
      { id: ek.arabuluculukId });
    const payEtiket: Record<string, string> = { "İŞVEREN": "1/1 İşveren", ORTAK: "1/2 Ortak", PERSONEL: "1/1 Personel" };
    const tl = (k: unknown) => D(Number(k ?? 0)).div(100).toString();
    const tutarTl = ar.anlasma_tutar_kurus == null ? null : tl(ar.anlasma_tutar_kurus);
    const ucretTl = ar.arabulucu_ucret_kurus == null ? null : tl(ar.arabulucu_ucret_kurus);
    const hakedisTop = kalemler.filter((k) => k.yon === "HAKEDİŞ").reduce((t, k) => t + Number(k.tutar_kurus), 0);
    const kesintiTop = kalemler.filter((k) => k.yon === "KESİNTİ").reduce((t, k) => t + Number(k.tutar_kurus), 0);
    const kalemlerOzet = kalemler.map((k) => `${k.yon === "KESİNTİ" ? "Kesinti — " : ""}${k.ad}: ${tlMetin(tl(k.tutar_kurus))} TL${k.aciklama ? ` (${k.aciklama})` : ""}`).join(" | ");
    const vadelerOzet = vadeler.map((v) => `${tarihTr(v.vade_tarihi as string)}: ${tlMetin(tl(v.tutar_kurus))} TL${v.odeme_tarihi ? ` (Ödendi: ${tarihTr(v.odeme_tarihi as string)})` : ""}`).join(" | ");
    veri.arabuluculuk = {
      basvuru_tarihi: tarihTr(ar.basvuru_tarihi as string), arabulucu: m(ar.arabulucu), dosya_no: m(ar.buro_dosya_no),
      toplanti_tarihi: tarihTr(ar.toplanti_tarihi as string), durum: m(ar.durum),
      bordro_donemi: m(ar.bordro_donemi), ucret_payi: payEtiket[m(ar.arabulucu_ucret_payi)] ?? "",
      ucret: ucretTl ? tlMetin(ucretTl) : "",
      anlasma_tarihi: tarihTr(ar.anlasma_tarihi as string),
      hakedis_toplam: kalemler.length ? tlMetin(tl(hakedisTop)) : "",
      kesinti_toplam: kalemler.length ? tlMetin(tl(kesintiTop)) : "",
      anlasma_tutar: tutarTl ? tlMetin(tutarTl) : "", anlasma_tutar_yazi: tutarTl ? tutarYazi(tutarTl) : "",
      kalemler_ozet: kalemlerOzet, vadeler_ozet: vadelerOzet,
      odeme_vadesi: tarihTr(ar.odeme_vadesi as string), odeme_tarihi: tarihTr(ar.odeme_tarihi as string),
      aciklama: m(ar.aciklama),
    };
  }
  return veri;
}

/* ------------------------------------------------------------------ şablonlar */

/** Firmanın kullanabileceği şablonlar (genel + firmaya özel), içeriksiz. firmaId null = yalnız genel. */
export function sablonListe(vt: Veritabani, firmaId: number | null): SablonBilgisi[] {
  return vt.tum<SablonBilgisi>(
    `SELECT id, firma_id, ad, tur, dosya_adi, length(icerik) AS boyut, aciklama, aktif, guncelleme FROM belge_sablonu
     WHERE firma_id IS NULL OR firma_id = :f ORDER BY tur, ad`, { f: firmaId ?? -1 });
}

export function sablonIcerik(vt: Veritabani, id: number): { dosya_adi: string; icerik: Uint8Array } {
  const r = vt.tek<{ dosya_adi: string; icerik: Uint8Array }>("SELECT dosya_adi, icerik FROM belge_sablonu WHERE id = :id", { id });
  if (!r) throw new Error("Şablon bulunamadı");
  return r;
}

const sablonOzet = (vt: Veritabani, id: number) =>
  vt.tek<Satir>("SELECT id, firma_id, ad, tur, dosya_adi, length(icerik) AS boyut, aciklama, aktif FROM belge_sablonu WHERE id = :id", { id });

export function sablonEkle(vt: Veritabani, k: { firmaId: number | null; ad: string; tur: string; dosyaAdi: string; icerik: Uint8Array; aciklama?: string | null }): number {
  if (!k.ad.trim()) throw new Error("Şablon adı zorunlu");
  if (!/\.docx$/i.test(k.dosyaAdi)) throw new Error("Şablon Word (.docx) dosyası olmalı");
  return vt.islem(() => {
    const { sonId } = vt.calistir(
      "INSERT INTO belge_sablonu (firma_id, ad, tur, dosya_adi, icerik, aciklama) VALUES (:f, :a, :t, :d, :i, :c)",
      { f: k.firmaId, a: k.ad.trim(), t: k.tur, d: k.dosyaAdi, i: k.icerik, c: k.aciklama ?? null });
    denetle(vt, "belge_sablonu", sonId, "EKLE", undefined, sablonOzet(vt, sonId));
    return sonId;
  });
}

export function sablonGuncelle(vt: Veritabani, id: number, d: { ad?: string; tur?: string; aciklama?: string | null; aktif?: number; dosyaAdi?: string; icerik?: Uint8Array }): void {
  vt.islem(() => {
    const eski = sablonOzet(vt, id);
    if (!eski) throw new Error("Şablon bulunamadı");
    const alanlar: Array<[string, unknown]> = [["ad", d.ad?.trim()], ["tur", d.tur], ["aciklama", d.aciklama], ["aktif", d.aktif],
      ["dosya_adi", d.dosyaAdi], ["icerik", d.icerik]];
    const set = alanlar.filter(([, v]) => v !== undefined);
    if (!set.length) return;
    vt.calistir(`UPDATE belge_sablonu SET ${set.map(([k]) => `${k} = :${k}`).join(", ")},
      guncelleme = strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime') WHERE id = :id`,
      { id, ...Object.fromEntries(set) } as never);
    denetle(vt, "belge_sablonu", id, "GÜNCELLE", eski, sablonOzet(vt, id));
  });
}

export function sablonSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = sablonOzet(vt, id);
    if (!eski) return;
    vt.calistir("DELETE FROM belge_sablonu WHERE id = :id", { id });
    denetle(vt, "belge_sablonu", id, "SİL", eski);
  });
}

/* ------------------------------------------------------------------ özlük dosyası */

export function ozlukListe(vt: Veritabani, personelId: number): OzlukBelgesi[] {
  const p = vt.tek<{ kisi_id: number | null }>("SELECT kisi_id FROM personel WHERE id = :p", { p: personelId });
  if (p?.kisi_id != null) {
    return vt.tum<OzlukBelgesi>(
      `SELECT id, kisi_id, personel_id, ad, tur, tarih, dosya_adi, boyut, aciklama, olusturma FROM personel_belgesi
       WHERE kisi_id = :k OR personel_id = :p ORDER BY tarih DESC, id DESC`,
      { k: p.kisi_id, p: personelId },
    );
  }
  return vt.tum<OzlukBelgesi>(
    `SELECT id, kisi_id, personel_id, ad, tur, tarih, dosya_adi, boyut, aciklama, olusturma FROM personel_belgesi
     WHERE personel_id = :p ORDER BY tarih DESC, id DESC`, { p: personelId });
}

export function kisiOzlukListe(vt: Veritabani, kisiId: number): OzlukBelgesi[] {
  return vt.tum<OzlukBelgesi>(
    `SELECT id, kisi_id, personel_id, ad, tur, tarih, dosya_adi, boyut, aciklama, olusturma FROM personel_belgesi
     WHERE kisi_id = :k ORDER BY tarih DESC, id DESC`, { k: kisiId });
}

export function ozlukIcerik(vt: Veritabani, id: number): { dosya_adi: string; icerik: Uint8Array } {
  const r = vt.tek<{ dosya_adi: string; icerik: Uint8Array }>("SELECT dosya_adi, icerik FROM personel_belgesi WHERE id = :id", { id });
  if (!r) throw new Error("Belge bulunamadı");
  return r;
}

/** En çok 25 MB (DB şişmesin; taranmış belgeler için yeterli). */
export const OZLUK_AZAMI = 25 * 1024 * 1024;

export function kisiOzlukEkle(vt: Veritabani, k: {
  kisiId: number; personelId?: number | null; ad: string; tur: string; tarih: string;
  dosyaAdi: string; icerik: Uint8Array; aciklama?: string | null;
}): number {
  if (!vt.tek("SELECT 1 FROM kisi WHERE id = :k", { k: k.kisiId })) throw new Error("Kişi kartı bulunamadı");
  if (k.icerik.byteLength > OZLUK_AZAMI) throw new Error(`${k.dosyaAdi}: dosya 25 MB'tan büyük`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k.tarih)) throw new Error("Tarih YYYY-AA-GG olmalı");
  return vt.islem(() => {
    const { sonId } = vt.calistir(
      `INSERT INTO personel_belgesi (kisi_id, personel_id, ad, tur, tarih, dosya_adi, icerik, boyut, aciklama)
       VALUES (:k, :p, :a, :t, :tr, :d, :i, :b, :c)`,
      { k: k.kisiId, p: k.personelId ?? null, a: k.ad.trim() || k.dosyaAdi, t: k.tur, tr: k.tarih, d: k.dosyaAdi, i: k.icerik, b: k.icerik.byteLength, c: k.aciklama ?? null });
    denetle(vt, "personel_belgesi", sonId, "EKLE", undefined,
      { kisi_id: k.kisiId, personel_id: k.personelId ?? null, ad: k.ad, tur: k.tur, tarih: k.tarih, dosya_adi: k.dosyaAdi, boyut: k.icerik.byteLength });
    return sonId;
  });
}

export function ozlukEkle(vt: Veritabani, k: { personelId: number; ad: string; tur: string; tarih: string; dosyaAdi: string; icerik: Uint8Array; aciklama?: string | null }): number {
  const p = vt.tek<{ kisi_id: number | null }>("SELECT kisi_id FROM personel WHERE id = :p", { p: k.personelId });
  if (!p) throw new Error("Personel bulunamadı");
  if (k.icerik.byteLength > OZLUK_AZAMI) throw new Error(`${k.dosyaAdi}: dosya 25 MB'tan büyük`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k.tarih)) throw new Error("Tarih YYYY-AA-GG olmalı");
  return vt.islem(() => {
    const { sonId } = vt.calistir(
      `INSERT INTO personel_belgesi (kisi_id, personel_id, ad, tur, tarih, dosya_adi, icerik, boyut, aciklama)
       VALUES (:k, :p, :a, :t, :tr, :d, :i, :b, :c)`,
      { k: p.kisi_id, p: k.personelId, a: k.ad.trim() || k.dosyaAdi, t: k.tur, tr: k.tarih, d: k.dosyaAdi, i: k.icerik, b: k.icerik.byteLength, c: k.aciklama ?? null });
    denetle(vt, "personel_belgesi", sonId, "EKLE", undefined,
      { kisi_id: p.kisi_id, personel_id: k.personelId, ad: k.ad, tur: k.tur, tarih: k.tarih, dosya_adi: k.dosyaAdi, boyut: k.icerik.byteLength });
    return sonId;
  });
}

export function ozlukGuncelle(vt: Veritabani, id: number, d: { ad?: string; tur?: string; tarih?: string; aciklama?: string | null }): void {
  vt.islem(() => {
    const eski = vt.tek<Satir>("SELECT id, personel_id, ad, tur, tarih, aciklama FROM personel_belgesi WHERE id = :id", { id });
    if (!eski) throw new Error("Belge bulunamadı");
    const set = Object.entries({ ad: d.ad?.trim(), tur: d.tur, tarih: d.tarih, aciklama: d.aciklama }).filter(([, v]) => v !== undefined);
    if (!set.length) return;
    vt.calistir(`UPDATE personel_belgesi SET ${set.map(([k]) => `${k} = :${k}`).join(", ")} WHERE id = :id`, { id, ...Object.fromEntries(set) } as never);
    denetle(vt, "personel_belgesi", id, "GÜNCELLE", eski, vt.tek("SELECT id, personel_id, ad, tur, tarih, aciklama FROM personel_belgesi WHERE id = :id", { id }));
  });
}

export function ozlukSil(vt: Veritabani, id: number): void {
  vt.islem(() => {
    const eski = vt.tek<Satir>("SELECT id, personel_id, ad, tur, tarih, dosya_adi, boyut FROM personel_belgesi WHERE id = :id", { id });
    if (!eski) return;
    vt.calistir("DELETE FROM personel_belgesi WHERE id = :id", { id });
    denetle(vt, "personel_belgesi", id, "SİL", eski);
  });
}

/**
 * PDKS (Aylık Puantaj ve Passgage Dökümü) Excel aktarımı için alan tanımları,
 * otomatik sütun eşleştirme önerisi ve doğrulama yardımcıları.
 * Saf modüldür (DB ve motor bağımlılığı yok); arayüz `@bordro/db/pdks-alanlar` ile alır.
 */
import { sade } from "./ice-alanlar.js";
import type { PdksBicim, PdksEslesme, PdksGunGrubu } from "./tipler.js";

export { sade } from "./ice-alanlar.js";

export interface PdksAlanTanimi {
  alan: string;
  ad: string;
  grup: string;
  tur?: "sutun" | "gunGrubu";
  zorunlu?: boolean | "kosullu";
  varsayilanBaslik?: string;
  esAdlar?: string[];
  aciklama?: string;
  sabitOlur?: boolean;
  sabitYerTutucu?: string;
}

export const PDKS_AYLIK_ALANLARI: readonly PdksAlanTanimi[] = [
  {
    alan: "sicil",
    ad: "Sicil No",
    grup: "Personel Bilgileri",
    zorunlu: true,
    varsayilanBaslik: "Sicil No",
    esAdlar: ["sicil no", "sicil", "personel sicil", "personel sicil no", "kart no", "pdks sicil", "pdks no"],
  },
  {
    alan: "ad",
    ad: "Adı-Soyadı",
    grup: "Personel Bilgileri",
    varsayilanBaslik: "Adı-Soyadı",
    esAdlar: ["adi soyadi", "ad soyad", "personel", "personel adi soyadi", "ad ve soyad"],
  },
  {
    alan: "lokasyon_kod",
    ad: "Kadro lokasyonu kodu",
    grup: "Personel Bilgileri",
    zorunlu: "kosullu",
    varsayilanBaslik: "Lokasyon Kodu",
    sabitOlur: true,
    aciklama: "Günlük Lokasyon Kodu (1–31) yoksa zorunlu — ortak katalogdaki tekil kod",
    esAdlar: ["lokasyon kodu", "lokasyon kod", "magaza kodu", "sube kodu", "sube kod", "yer kodu", "birim kodu"],
  },
  {
    alan: "lokasyon",
    ad: "Kadro lokasyonu adı",
    grup: "Personel Bilgileri",
    varsayilanBaslik: "Lokasyon Adı",
    sabitOlur: true,
    aciklama: "Aylık dosyanın Lokasyon sütunu (B). Eşleşirse personel kartının kadrosunu günceller.",
    esAdlar: ["kadro lokasyonu", "lokasyon", "lokasyon adi", "sube", "magaza", "calisma lokasyonu", "subepuantaj"],
  },
  {
    alan: "gorev",
    ad: "Görevi",
    grup: "Personel Bilgileri",
    varsayilanBaslik: "Görevi",
    esAdlar: ["gorevi", "gorev", "unvan", "pozisyon"],
  },
  {
    alan: "gun_giris",
    ad: "Günlük Giriş (1–31)",
    grup: "Günlük Blok Sütunları (1–31)",
    tur: "gunGrubu",
    zorunlu: true,
    varsayilanBaslik: "GİRİŞ1..31",
    esAdlar: ["giris", "giris saati", "basim giris", "g"],
  },
  {
    alan: "gun_cikis",
    ad: "Günlük Çıkış (1–31)",
    grup: "Günlük Blok Sütunları (1–31)",
    tur: "gunGrubu",
    zorunlu: true,
    varsayilanBaslik: "ÇIKIŞ1..31",
    esAdlar: ["cikis", "cikis saati", "basim cikis", "c"],
  },
  {
    alan: "gun_tarih",
    ad: "Günlük Tarih (1–31)",
    grup: "Günlük Blok Sütunları (1–31)",
    tur: "gunGrubu",
    zorunlu: true,
    sabitOlur: true,
    sabitYerTutucu: "YYYY-AA (ör. 2026-12)",
    varsayilanBaslik: "TARİH1..31",
    aciklama: "Tarih sütunları yoksa Sabit değer ile YYYY-AA dönem girilebilir",
    esAdlar: ["tarih", "gun", "t"],
  },
  {
    alan: "gun_lokasyon_kod",
    ad: "Günlük Lokasyon Kodu (1–31)",
    grup: "Günlük Blok Sütunları (1–31)",
    tur: "gunGrubu",
    zorunlu: "kosullu",
    varsayilanBaslik: "LOKASYON KODU1..31",
    aciklama: "Varsayılan Lokasyon Kodu yoksa zorunlu",
    esAdlar: ["lokasyon kodu", "lokasyon kod", "magaza kodu", "sube kodu", "kod", "lk"],
  },
  {
    alan: "gun_lokasyon",
    ad: "Günlük Mağaza / Lokasyon Adı (1–31)",
    grup: "Günlük Blok Sütunları (1–31)",
    tur: "gunGrubu",
    varsayilanBaslik: "MAĞAZA1..31",
    esAdlar: ["magaza", "lokasyon", "lokasyon adi", "sube", "subepuantaj", "m"],
  },
];

export const PDKS_LISTE_ALANLARI: readonly PdksAlanTanimi[] = [
  {
    alan: "tarih",
    ad: "Tarih",
    grup: "Kimlik ve Tarih",
    zorunlu: true,
    varsayilanBaslik: "Tarih",
    esAdlar: ["tarih", "gun", "islem tarihi", "basim tarihi", "puantaj tarihi", "date"],
  },
  {
    alan: "sicil",
    ad: "Sicil No",
    grup: "Kimlik ve Tarih",
    zorunlu: true,
    varsayilanBaslik: "Sicil No",
    esAdlar: ["sicil no", "sicil", "personel sicil", "personel sicil no", "kart no", "pdks sicil", "pdks no"],
  },
  {
    alan: "ad",
    ad: "Ad Soyad / Personel",
    grup: "Kimlik ve Tarih",
    varsayilanBaslik: "Ad Soyad",
    esAdlar: ["personel", "ad soyad", "adi soyadi", "personel adi", "personel adi soyadi", "calisan", "ad ve soyad"],
  },
  {
    alan: "lokasyon_kod",
    ad: "Lokasyon Kodu",
    grup: "Kimlik ve Tarih",
    zorunlu: true,
    varsayilanBaslik: "Lokasyon Kodu",
    sabitOlur: true,
    aciklama: "Ortak lokasyon kataloğundaki tekil kod (ör. KT10, CK84)",
    esAdlar: ["lokasyon kodu", "lokasyon kod", "magaza kodu", "sube kodu", "sube kod", "yer kodu", "birim kodu", "kod"],
  },
  {
    alan: "lokasyon",
    ad: "Lokasyon Adı (opsiyonel)",
    grup: "Kimlik ve Tarih",
    varsayilanBaslik: "Lokasyon Adı",
    sabitOlur: true,
    aciklama: "Eşleştirme kod üzerinden yapılır; ad yalnız bilgilendirme içindir",
    esAdlar: ["lokasyon adi", "lokasyon", "subepuantaj", "sube", "sube adi", "sube lokasyon", "magaza", "magaza adi", "calisma lokasyonu"],
  },
  {
    alan: "gorev",
    ad: "Görevi",
    grup: "Kimlik ve Tarih",
    varsayilanBaslik: "Görevi",
    esAdlar: ["gorevi", "gorev", "unvan", "pozisyon"],
  },
  {
    alan: "giris",
    ad: "Giriş Saati",
    grup: "Basım Saatleri ve İzin",
    zorunlu: "kosullu",
    varsayilanBaslik: "Giriş Saati",
    aciklama: "Giriş, Çıkış, İzin Türü veya İzin Tipi alanlarından en az biri eşleştirilmeli",
    esAdlar: ["giris saati", "giris", "ilk giris", "basim giris", "giris zamani", "check in"],
  },
  {
    alan: "cikis",
    ad: "Çıkış Saati",
    grup: "Basım Saatleri ve İzin",
    zorunlu: "kosullu",
    varsayilanBaslik: "Çıkış Saati",
    esAdlar: ["cikis saati", "cikis", "son cikis", "basim cikis", "cikis zamani", "check out"],
  },
  {
    alan: "izin_turu",
    ad: "İzin Türü (hazır gün kodu)",
    grup: "Basım Saatleri ve İzin",
    varsayilanBaslik: "İzin Türü",
    aciklama: "Hİ, Yİ, R, Aİ, Gİ gibi kısa gün kodu",
    esAdlar: ["izin turu", "gun kodu", "kod", "puantaj kodu", "devam kodu"],
  },
  {
    alan: "izin_tipi",
    ad: "İzin Tipi (Passgage izin adı)",
    grup: "Basım Saatleri ve İzin",
    varsayilanBaslik: "İzin Tipi",
    aciklama: "Hafta Tatili, Yıllık İzin, Rapor gibi ham izin adı (otomatik koda çevrilir)",
    esAdlar: ["izin tipi", "izin adi", "izin", "izin aciklama", "mazeret"],
  },
  {
    alan: "vardiya",
    ad: "Vardiya",
    grup: "Basım Saatleri ve İzin",
    varsayilanBaslik: "Vardiya",
    aciklama: "Passgage ham raporunda Hafta Tatili altındaki Rapor/Günlük İzin ayrımı için",
    esAdlar: ["vardiya", "vardiya adi", "shift", "calisma plani"],
  },
];

const DONEM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function pdksAlanlari(bicim: PdksBicim): readonly PdksAlanTanimi[] {
  return bicim === "AYLIK" ? PDKS_AYLIK_ALANLARI : PDKS_LISTE_ALANLARI;
}

export function pdksOtomatikEslestir(
  bicim: PdksBicim,
  basliklar: readonly string[],
  gunGruplari: readonly PdksGunGrubu[] = [],
): PdksEslesme {
  const alanlar = pdksAlanlari(bicim);
  const eslesme: PdksEslesme = {};
  const normBasliklar = basliklar.map((b) => sade(b));
  const normGruplar = gunGruplari.map((g) => ({ onEk: g.onEk, norm: sade(g.onEk) }));
  const kullanilanSutun = new Set<number>();
  const kullanilanOnEk = new Set<string>();

  for (const a of alanlar) {
    const adaylar = (a.esAdlar ?? []).map((x) => sade(x));
    if (!adaylar.length) continue;

    if (a.tur === "gunGrubu") {
      for (const aday of adaylar) {
        const g = normGruplar.find((x) => x.norm === aday && !kullanilanOnEk.has(x.norm));
        if (g) {
          eslesme[a.alan] = { onEk: g.onEk };
          kullanilanOnEk.add(g.norm);
          break;
        }
      }
      continue;
    }

    for (const aday of adaylar) {
      const i = normBasliklar.findIndex((b, idx) => b === aday && !kullanilanSutun.has(idx));
      if (i >= 0) {
        eslesme[a.alan] = { sutun: i };
        kullanilanSutun.add(i);
        break;
      }
    }
  }
  return eslesme;
}

export function pdksZorunluEksikler(bicim: PdksBicim, eslesme: PdksEslesme, isimleEsle = false): string[] {
  const eksikler: string[] = [];
  for (const a of pdksAlanlari(bicim)) {
    if (isimleEsle && (a.alan === "lokasyon_kod" || a.alan === "gun_lokasyon_kod")) continue;
    const e = eslesme[a.alan];
    if (a.zorunlu === true) {
      if (!e) {
        eksikler.push(a.ad);
      } else if ("sabit" in e) {
        const v = e.sabit.trim();
        if (!v) {
          eksikler.push(`${a.ad} (sabit değer boş)`);
        } else if (bicim === "AYLIK" && a.alan === "gun_tarih" && !DONEM_RE.test(v)) {
          eksikler.push(`${a.ad} (YYYY-AA biçiminde olmalı)`);
        }
      }
    }
  }
  if (bicim === "AYLIK") {
    const alanlar = isimleEsle ? ["lokasyon", "gun_lokasyon"] : ["lokasyon_kod", "gun_lokasyon_kod"];
    const lokVar = alanlar.some((alan) => {
      const e = eslesme[alan];
      if (!e) return false;
      return "sabit" in e ? !!e.sabit.trim() : true;
    });
    if (!lokVar) {
      eksikler.push(
        isimleEsle
          ? "Lokasyon Adı (veya Günlük Mağaza / Lokasyon Adı 1–31)"
          : "Lokasyon Kodu (veya Günlük Lokasyon Kodu 1–31)",
      );
    }
  }
  if (bicim === "LISTE") {
    if (isimleEsle) {
      const e = eslesme.lokasyon;
      if (!e || ("sabit" in e && !e.sabit.trim())) {
        eksikler.push("Lokasyon Adı");
      }
    }
    const veriVar = ["giris", "cikis", "izin_turu", "izin_tipi"].some((alan) => {
      const e = eslesme[alan];
      if (!e) return false;
      return "sabit" in e ? !!e.sabit.trim() : true;
    });
    if (!veriVar) {
      eksikler.push("En az biri: Giriş Saati, Çıkış Saati, İzin Türü veya İzin Tipi");
    }
  }
  return eksikler;
}

/** Birden fazla alanın aynı sütun indeksine veya aynı gün grubu ön-ekine bağlandığı alan anahtarları. */
export function pdksCakisanSutunlar(eslesme: PdksEslesme): Set<string> {
  const sutunMap = new Map<number, string[]>();
  const onEkMap = new Map<string, string[]>();
  for (const [alan, e] of Object.entries(eslesme)) {
    if ("sutun" in e) {
      const list = sutunMap.get(e.sutun) ?? [];
      list.push(alan);
      sutunMap.set(e.sutun, list);
    } else if ("onEk" in e) {
      const k = sade(e.onEk);
      const list = onEkMap.get(k) ?? [];
      list.push(alan);
      onEkMap.set(k, list);
    }
  }
  const cakisan = new Set<string>();
  for (const list of sutunMap.values()) {
    if (list.length > 1) for (const a of list) cakisan.add(a);
  }
  for (const list of onEkMap.values()) {
    if (list.length > 1) for (const a of list) cakisan.add(a);
  }
  return cakisan;
}

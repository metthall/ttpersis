/**
 * Faz 9b — Rapor Merkezi (8 yeni İK, Bordro, Teşvik ve Karşılık raporu).
 * Tümü salt okunur `RaporTablosu` (+ `kpiler`, `grafikler`) döndürür; çoklu firma (`firmaId = null`) destekler.
 */
import { D, hesapla, hizmetSuresi, ihbarTazminati, izinUcreti, kidemTazminati, type Decimal } from "@bordro/motor";
import { bordroGetir } from "./bordro.js";
import { yillikIzinDurumlari } from "./izin.js";
import { baslikGrupEki, lokasyonGrupCoz, lokasyonTipGrubuCoz } from "./rapor.js";
import { tazminatBordrosuTablosu, tazminatKaydiSql, type TazminatKaydi } from "./tazminat-saf.js";
import { CIKIS_KODLARI, type RaporGrafik, type RaporKolonu, type RaporKpi, type RaporTablosu } from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const iki = (n: number) => String(n).padStart(2, "0");
const str = (v: unknown) => (v == null ? "0" : String(v));
const para = (d: Decimal) => d.toFixed(2);
const trPara = (v: string | number) =>
  `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))} TL`;
const maliyet = (r: Record<string, unknown>) =>
  D(str(r.brutToplam)).plus(str(r.isverenSgk)).plus(str(r.isverenIssizlik)).minus(str(r.isverenIstisna));
const ayinSonGunu = (ym: string) => {
  const [y, a] = ym.split("-").map(Number) as [number, number];
  return `${ym}-${iki(new Date(Date.UTC(y, a, 0)).getUTCDate())}`;
};

interface FirmaBilgi { id: number; kod: string; unvan: string }

function firmalar(vt: Veritabani, firmaId: number | null): FirmaBilgi[] {
  if (firmaId !== null) {
    const f = vt.tek<FirmaBilgi>("SELECT id, kod, unvan FROM firma WHERE id = :f", { f: firmaId });
    if (!f) throw new Error("Firma bulunamadı");
    return [f];
  }
  return vt.tum<FirmaBilgi>("SELECT id, kod, unvan FROM firma WHERE aktif = 1 ORDER BY kod, id");
}

function ayAraligi(bas: string, son: string): Array<[number, number]> {
  const [by, ba] = bas.split("-").map(Number) as [number, number];
  const [sy, sa] = son.split("-").map(Number) as [number, number];
  if (!by || !ba || !sy || !sa) throw new Error("Dönem YYYY-AA biçiminde olmalı");
  const b = by * 12 + ba - 1;
  const s = sy * 12 + sa - 1;
  if (s < b) throw new Error("Bitiş ayı başlangıçtan önce olamaz");
  if (s - b >= 36) throw new Error("En çok 36 aylık aralık seçilebilir");
  return Array.from({ length: s - b + 1 }, (_, i) => [Math.floor((b + i) / 12), ((b + i) % 12) + 1]);
}

function kayitliAylar(vt: Veritabani, firmaId: number, bas: string, son: string): Array<[number, number]> {
  const var_ = new Set(vt.tum<{ d: string }>(
    `SELECT DISTINCT printf('%04d-%02d', d.yil, d.ay) d FROM bordro_donemi d JOIN sube s ON s.id = d.sube_id WHERE s.firma_id = :f`,
    { f: firmaId }).map((r) => r.d));
  return ayAraligi(bas, son).filter(([y, a]) => var_.has(`${y}-${iki(a)}`));
}

function mesaiNetTutari(sonuc: Record<string, unknown>): Decimal {
  const kalemler = Array.isArray(sonuc.kalemler) ? (sonuc.kalemler as Array<{ ad?: string; net?: string }>) : [];
  let top = D(0);
  for (const k of kalemler) {
    const ad = k.ad ?? "";
    if (ad === "F.MESAİ 1" || ad === "F.MESAİ 2" || ad === "FAZLA MESAİ" || ad === "GEÇMİŞ DÖNEM FAZLA MESAİ") {
      top = top.plus(str(k.net));
    }
  }
  return top;
}

// ---------------------------------------------------------------------------
// 1. Aydan Aya Bordro Karşılaştırma (Fark & Anomali)
// ---------------------------------------------------------------------------
export function bordroKarsilastirma(
  vt: Veritabani, firmaId: number | null, yil1: number, ay1: number, yil2: number, ay2: number, lokasyonGrupId?: number | null,
): RaporTablosu {
  const hedef = firmalar(vt, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const uyarilar: string[] = [];
  let taslak = 0;

  interface KisiAy {
    firma: string; sicil: string; personel: string; sube: string;
    gun: number; net: Decimal; maliyet: Decimal; mesai: Decimal;
  }
  const topla = (yil: number, ay: number) => {
    const map = new Map<string, KisiAy>();
    for (const f of hedef) {
      const d = bordroGetir(vt, f.id, yil, ay);
      if (d.satirlar.some((x) => x.sonuc) && d.durum !== "KİLİTLİ") taslak++;
      for (const s of d.satirlar) {
        if (!s.sonuc) continue;
        if (grupFiltre && (s.lokasyonId == null || !grupFiltre.ids.has(s.lokasyonId))) continue;
        const key = `${f.id}:${s.personelId}`;
        const cur = map.get(key) ?? {
          firma: f.kod, sicil: s.sicilNo ?? "", personel: `${s.ad} ${s.soyad}`, sube: s.subeAdi,
          gun: 0, net: D(0), maliyet: D(0), mesai: D(0),
        };
        cur.sube = s.subeAdi;
        cur.gun += s.puantaj.primGunu;
        cur.net = cur.net.plus(str(s.sonuc.netOdenecek));
        cur.maliyet = cur.maliyet.plus(maliyet(s.sonuc));
        cur.mesai = cur.mesai.plus(mesaiNetTutari(s.sonuc));
        map.set(key, cur);
      }
    }
    return map;
  };

  const m1 = topla(yil1, ay1);
  const m2 = topla(yil2, ay2);
  if (taslak) uyarilar.push("Karşılaştırılan dönemlerden en az biri kilitli değil (taslak bordro).");

  const anahtarlar = new Set([...m1.keys(), ...m2.keys()]);
  type Satir = Record<string, string | number | null> & { _sira: number; _absFark: number };
  const satirlarHam: Satir[] = [];
  const subeFark = new Map<string, Decimal>();

  let anomali = 0, yeni = 0, cikis = 0;
  let topNet1 = D(0), topNet2 = D(0), topMal1 = D(0), topMal2 = D(0), topMesaiFark = D(0);

  for (const k of anahtarlar) {
    const a = m1.get(k);
    const b = m2.get(k);
    const net1 = a?.net ?? D(0), net2 = b?.net ?? D(0);
    const mal1 = a?.maliyet ?? D(0), mal2 = b?.maliyet ?? D(0);
    const gun1 = a?.gun ?? 0, gun2 = b?.gun ?? 0;
    const netFark = net2.minus(net1);
    const malFark = mal2.minus(mal1);
    const mesaiFark = (b?.mesai ?? D(0)).minus(a?.mesai ?? D(0));
    const gunFark = gun2 - gun1;

    topNet1 = topNet1.plus(net1); topNet2 = topNet2.plus(net2);
    topMal1 = topMal1.plus(mal1); topMal2 = topMal2.plus(mal2);
    topMesaiFark = topMesaiFark.plus(mesaiFark);

    let durum = "AYNI";
    let sira = 4;
    if (!a && b) { durum = "YENİ GİRİŞ"; sira = 1; yeni++; }
    else if (a && !b) { durum = "ÇIKIŞ"; sira = 2; cikis++; }
    else {
      const netOran = net1.gt(0) ? netFark.abs().div(net1).toNumber() : 0;
      const malOran = mal1.gt(0) ? malFark.abs().div(mal1).toNumber() : 0;
      if (netOran >= 0.15 || malOran >= 0.15 || Math.abs(gunFark) >= 5) {
        durum = "ANOMALİ"; sira = 0; anomali++;
      } else if (!netFark.isZero() || !malFark.isZero() || gunFark !== 0) {
        durum = "DEĞİŞTİ"; sira = 3;
      }
    }

    const ref = b ?? a!;
    const subeEtiket = coklu ? `${ref.firma} ${ref.sube}` : ref.sube;
    subeFark.set(subeEtiket, (subeFark.get(subeEtiket) ?? D(0)).plus(malFark));

    satirlarHam.push({
      ...(coklu ? { firma: ref.firma } : {}),
      sicil: ref.sicil, personel: ref.personel, sube: ref.sube, durum,
      gun1, gun2, gunFark,
      net1: para(net1), net2: para(net2), netFark: para(netFark),
      netYuzde: net1.gt(0) ? netFark.div(net1).times(100).toFixed(1) : null,
      maliyet1: para(mal1), maliyet2: para(mal2), maliyetFark: para(malFark),
      mesaiFark: para(mesaiFark),
      _sira: sira, _absFark: malFark.abs().toNumber(),
    });
  }

  satirlarHam.sort((x, y) => x._sira - y._sira || y._absFark - x._absFark || String(x.personel).localeCompare(String(y.personel), "tr"));
  const satirlar = satirlarHam.map(({ _sira: _, _absFark: __, ...rest }) => rest);
  const topMalFark = topMal2.minus(topMal1);
  const topNetFark = topNet2.minus(topNet1);
  const malYuzde = topMal1.gt(0) ? ` (%${topMalFark.div(topMal1).times(100).toFixed(1)})` : "";

  const grafikNoktalar = [...subeFark.entries()]
    .map(([etiket, v]) => ({ etiket, deger: Number(para(v)) }))
    .sort((a, b) => Math.abs(b.deger) - Math.abs(a.deger))
    .slice(0, 10);

  return {
    baslik: `Aydan aya bordro karşılaştırma${baslikGrupEki(grupFiltre?.etiket)} (${yil1}/${iki(ay1)} → ${yil2}/${iki(ay2)})`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" },
      { alan: "personel", baslik: "Personel", tur: "metin" },
      { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "durum", baslik: "Durum", tur: "metin" },
      { alan: "gun1", baslik: `${iki(ay1)} Gün`, tur: "sayi" },
      { alan: "gun2", baslik: `${iki(ay2)} Gün`, tur: "sayi" },
      { alan: "gunFark", baslik: "Gün Fark", tur: "sayi" },
      { alan: "net1", baslik: `${iki(ay1)} Net`, tur: "para" },
      { alan: "net2", baslik: `${iki(ay2)} Net`, tur: "para" },
      { alan: "netFark", baslik: "Net Fark", tur: "para" },
      { alan: "netYuzde", baslik: "Net %", tur: "sayi" },
      { alan: "maliyet1", baslik: `${iki(ay1)} Maliyet`, tur: "para" },
      { alan: "maliyet2", baslik: `${iki(ay2)} Maliyet`, tur: "para" },
      { alan: "maliyetFark", baslik: "Maliyet Fark", tur: "para" },
      { alan: "mesaiFark", baslik: "Mesai Fark", tur: "para" },
    ],
    satirlar,
    toplam: {
      personel: `${satirlar.length} kişi`,
      net1: para(topNet1), net2: para(topNet2), netFark: para(topNetFark),
      maliyet1: para(topMal1), maliyet2: para(topMal2), maliyetFark: para(topMalFark),
      mesaiFark: para(topMesaiFark),
    },
    uyarilar,
    kpiler: [
      { etiket: "Maliyet Farkı", deger: `${topMalFark.gte(0) ? "+" : ""}${trPara(para(topMalFark))}`, alt: `Önceki: ${trPara(para(topMal1))}${malYuzde}` },
      { etiket: "Net Ücret Farkı", deger: `${topNetFark.gte(0) ? "+" : ""}${trPara(para(topNetFark))}`, alt: `${yil2}/${iki(ay2)}: ${trPara(para(topNet2))}` },
      { etiket: "Hareket (Giriş / Çıkış)", deger: `+${yeni} / −${cikis}` },
      { etiket: "Anomali (≥%15 veya ≥5g)", deger: String(anomali), vurgu: anomali > 0 ? "uyari" : "iyi" },
    ],
    grafikler: grafikNoktalar.length
      ? [{ baslik: "Şube bazlı maliyet farkı (TL)", tur: "yatay", birim: "para", noktalar: grafikNoktalar }]
      : [],
  };
}

// ---------------------------------------------------------------------------
// 2. Giriş / Çıkış & Devir Hızı (Turnover)
// ---------------------------------------------------------------------------
export function turnoverRaporu(
  vt: Veritabani, firmaId: number | null, bas: string, son: string,
  grup: "AY" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "NEDEN" | "DETAY" = "AY",
  secenek?: { lokasyonTipId?: number | null; lokasyonGrupId?: number | null },
): RaporTablosu {
  const coklu = firmaId === null;
  const aylar = ayAraligi(bas, son);
  const aralikBas = `${bas}-01`;
  const aralikSon = ayinSonGunu(son);
  const grupFiltre = lokasyonGrupCoz(vt, secenek?.lokasyonGrupId);
  const tipCozum = grup === "LOKASYON_GRUP" ? lokasyonTipGrubuCoz(vt, secenek?.lokasyonTipId) : null;
  const uyarilar: string[] = [];

  interface DonemKaydi {
    firma: string; firmaId: number; personelId: number; sicil: string; adSoyad: string;
    subeId: number; sube: string; lokasyonId: number | null; lokasyon: string; departman: string; gorev: string;
    iseGiris: string; istenCikis: string | null; cikisNedeni: string | null;
  }

  const guncel = vt.tum<{
    firma: string; firma_id: number; id: number; sicil: string; ad_soyad: string; sube_id: number; sube: string;
    lokasyon_id: number | null; lokasyon: string | null;
    departman: string | null; gorev: string | null; ise_giris: string; isten_cikis: string | null; cikis_nedeni: string | null;
  }>(
    `SELECT f.kod AS firma, p.firma_id, p.id, COALESCE(p.sicil_no, '') AS sicil, p.ad || ' ' || p.soyad AS ad_soyad, p.sube_id, s.ad AS sube,
            p.lokasyon_id, COALESCE(l.ad, '') AS lokasyon,
            p.departman, p.gorev, p.ise_giris, p.isten_cikis, p.cikis_nedeni
     FROM personel p JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)`, { f: firmaId });

  const gecmis = vt.tum<{
    firma: string; firma_id: number; personel_id: number; sicil: string; ad_soyad: string; sube_id: number; sube: string;
    lokasyon_id: number | null; lokasyon: string | null;
    departman: string | null; gorev: string | null; ise_giris: string; isten_cikis: string; cikis_nedeni: string | null;
  }>(
    `SELECT f.kod AS firma, p.firma_id, p.id AS personel_id, COALESCE(p.sicil_no, '') AS sicil, p.ad || ' ' || p.soyad AS ad_soyad, p.sube_id, s.ad AS sube,
            p.lokasyon_id, COALESCE(l.ad, '') AS lokasyon,
            p.departman, p.gorev, g.ise_giris, g.isten_cikis, g.cikis_nedeni
     FROM istihdam_gecmisi g JOIN personel p ON p.id = g.personel_id JOIN firma f ON f.id = p.firma_id JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)`, { f: firmaId });

  const kayitlarHam: DonemKaydi[] = [
    ...guncel.map((r) => ({
      firma: r.firma, firmaId: r.firma_id, personelId: r.id, sicil: r.sicil, adSoyad: r.ad_soyad,
      subeId: r.sube_id, sube: r.sube, lokasyonId: r.lokasyon_id, lokasyon: r.lokasyon ?? "", departman: r.departman ?? "", gorev: r.gorev ?? "",
      iseGiris: r.ise_giris, istenCikis: r.isten_cikis, cikisNedeni: r.cikis_nedeni,
    })),
    ...gecmis.map((r) => ({
      firma: r.firma, firmaId: r.firma_id, personelId: r.personel_id, sicil: r.sicil, adSoyad: r.ad_soyad,
      subeId: r.sube_id, sube: r.sube, lokasyonId: r.lokasyon_id, lokasyon: r.lokasyon ?? "", departman: r.departman ?? "", gorev: r.gorev ?? "",
      iseGiris: r.ise_giris, istenCikis: r.isten_cikis, cikisNedeni: r.cikis_nedeni,
    })),
  ];
  const kayitlar = grupFiltre ? kayitlarHam.filter((r) => r.lokasyonId != null && grupFiltre.ids.has(r.lokasyonId)) : kayitlarHam;

  const tarihAktif = (k: DonemKaydi, t: string) => k.iseGiris <= t && (k.istenCikis === null || k.istenCikis >= t);
  const topGiren = kayitlar.filter((k) => k.iseGiris >= aralikBas && k.iseGiris <= aralikSon).length;
  const cikanlar = kayitlar.filter((k) => k.istenCikis && k.istenCikis >= aralikBas && k.istenCikis <= aralikSon);
  const topCikan = cikanlar.length;
  const basAktif = kayitlar.filter((k) => tarihAktif(k, aralikBas)).length;
  const sonAktif = kayitlar.filter((k) => tarihAktif(k, aralikSon)).length;
  const ortAktif = (basAktif + sonAktif) / 2;
  const genelDevir = ortAktif > 0 ? Number(((topCikan / ortAktif) * 100).toFixed(1)) : 0;

  const kpiler: RaporKpi[] = [
    { etiket: "Toplam Giriş", deger: String(topGiren), vurgu: "iyi" },
    { etiket: "Toplam Çıkış", deger: String(topCikan), vurgu: topCikan > topGiren ? "uyari" : "normal" },
    { etiket: "Net Değişim", deger: `${topGiren - topCikan >= 0 ? "+" : ""}${topGiren - topCikan}`, alt: `Dönem sonu: ${sonAktif}` },
    { etiket: "Devir Hızı (Turnover)", deger: `%${genelDevir.toFixed(1)}`, alt: `Ort. kadro: ${ortAktif.toFixed(0)}` },
  ];

  const kodAdi = new Map(CIKIS_KODLARI.map((c) => [c.kod, c.ad]));
  let kolonlar: RaporKolonu[] = [];
  let satirlar: Record<string, string | number | null>[] = [];
  let toplam: Record<string, string | number | null> | null = null;
  let grafikler: RaporGrafik[] = [];

  if (grup === "AY") {
    kolonlar = [
      { alan: "ay", baslik: "Ay", tur: "metin" },
      { alan: "bas", baslik: "Ay başı", tur: "sayi" },
      { alan: "giren", baslik: "Giren", tur: "sayi" },
      { alan: "cikan", baslik: "Çıkan", tur: "sayi" },
      { alan: "son", baslik: "Ay sonu", tur: "sayi" },
      { alan: "net", baslik: "Net değişim", tur: "sayi" },
      { alan: "devir", baslik: "Devir %", tur: "sayi" },
    ];
    for (const [y, a] of aylar) {
      const ym = `${y}-${iki(a)}`;
      const ayBas = `${ym}-01`;
      const aySon = ayinSonGunu(ym);
      const basSay = kayitlar.filter((k) => tarihAktif(k, ayBas)).length;
      const sonSay = kayitlar.filter((k) => tarihAktif(k, aySon)).length;
      const g = kayitlar.filter((k) => k.iseGiris >= ayBas && k.iseGiris <= aySon).length;
      const c = kayitlar.filter((k) => k.istenCikis && k.istenCikis >= ayBas && k.istenCikis <= aySon).length;
      const ort = (basSay + sonSay) / 2;
      satirlar.push({
        ay: ym, bas: basSay, giren: g, cikan: c, son: sonSay, net: g - c,
        devir: ort > 0 ? Number(((c / ort) * 100).toFixed(1)) : 0,
      });
    }
    toplam = { ay: "Toplam / Dönem", bas: basAktif, giren: topGiren, cikan: topCikan, son: sonAktif, net: topGiren - topCikan, devir: genelDevir };
    grafikler = [{ baslik: "Aylık işten çıkış sayısı", tur: "bar", birim: "sayi", noktalar: satirlar.map((s) => ({ etiket: String(s.ay), deger: Number(s.cikan) })) }];
  } else if (grup === "SUBE") {
    kolonlar = [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "aktif", baslik: "Dönem sonu", tur: "sayi" },
      { alan: "giren", baslik: "Giren", tur: "sayi" },
      { alan: "cikan", baslik: "Çıkan", tur: "sayi" },
      { alan: "devir", baslik: "Devir %", tur: "sayi" },
    ];
    const map = new Map<string, { firma: string; sube: string; bas: number; son: number; giren: number; cikan: number }>();
    for (const k of kayitlar) {
      const key = `${k.firmaId}:${k.subeId}`;
      const r = map.get(key) ?? { firma: k.firma, sube: k.sube, bas: 0, son: 0, giren: 0, cikan: 0 };
      if (tarihAktif(k, aralikBas)) r.bas++;
      if (tarihAktif(k, aralikSon)) r.son++;
      if (k.iseGiris >= aralikBas && k.iseGiris <= aralikSon) r.giren++;
      if (k.istenCikis && k.istenCikis >= aralikBas && k.istenCikis <= aralikSon) r.cikan++;
      map.set(key, r);
    }
    satirlar = [...map.values()]
      .sort((a, b) => a.firma.localeCompare(b.firma, "tr") || a.sube.localeCompare(b.sube, "tr"))
      .map((r) => {
        const ort = (r.bas + r.son) / 2;
        return {
          ...(coklu ? { firma: r.firma } : {}),
          sube: r.sube, aktif: r.son, giren: r.giren, cikan: r.cikan,
          devir: ort > 0 ? Number(((r.cikan / ort) * 100).toFixed(1)) : 0,
        };
      });
    toplam = { sube: "Toplam", aktif: sonAktif, giren: topGiren, cikan: topCikan, devir: genelDevir };
    grafikler = [{
      baslik: "Şube bazlı işten çıkış (ilk 12)", tur: "yatay", birim: "sayi",
      noktalar: [...satirlar].sort((a, b) => Number(b.cikan) - Number(a.cikan)).slice(0, 12)
        .map((s) => ({ etiket: coklu ? `${s.firma} ${s.sube}` : String(s.sube), deger: Number(s.cikan) })),
    }];
  } else if (grup === "LOKASYON") {
    kolonlar = [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sube", baslik: "Çalışma lokasyonu", tur: "metin" },
      { alan: "aktif", baslik: "Dönem sonu", tur: "sayi" },
      { alan: "giren", baslik: "Giren", tur: "sayi" },
      { alan: "cikan", baslik: "Çıkan", tur: "sayi" },
      { alan: "devir", baslik: "Devir %", tur: "sayi" },
    ];
    const map = new Map<string, { firma: string; sube: string; sira: string; bas: number; son: number; giren: number; cikan: number }>();
    for (const k of kayitlar) {
      const etiket = k.lokasyonId != null ? (k.lokasyon || `Lokasyon ${k.lokasyonId}`) : "(Lokasyon girilmemiş)";
      const sira = k.lokasyonId != null ? etiket : "\uFFFF";
      const key = `${coklu ? `${k.firmaId}:` : ""}l${k.lokasyonId ?? 0}`;
      const r = map.get(key) ?? { firma: k.firma, sube: etiket, sira: coklu ? `${k.firma}|${sira}` : sira, bas: 0, son: 0, giren: 0, cikan: 0 };
      if (tarihAktif(k, aralikBas)) r.bas++;
      if (tarihAktif(k, aralikSon)) r.son++;
      if (k.iseGiris >= aralikBas && k.iseGiris <= aralikSon) r.giren++;
      if (k.istenCikis && k.istenCikis >= aralikBas && k.istenCikis <= aralikSon) r.cikan++;
      map.set(key, r);
    }
    satirlar = [...map.values()]
      .sort((a, b) => a.sira.localeCompare(b.sira, "tr"))
      .map((r) => {
        const ort = (r.bas + r.son) / 2;
        return {
          ...(coklu ? { firma: r.firma } : {}),
          sube: r.sube, aktif: r.son, giren: r.giren, cikan: r.cikan,
          devir: ort > 0 ? Number(((r.cikan / ort) * 100).toFixed(1)) : 0,
        };
      });
    toplam = { sube: "Toplam", aktif: sonAktif, giren: topGiren, cikan: topCikan, devir: genelDevir };
    grafikler = [{
      baslik: "Lokasyon bazlı işten çıkış (ilk 12)", tur: "yatay", birim: "sayi",
      noktalar: [...satirlar].sort((a, b) => Number(b.cikan) - Number(a.cikan)).slice(0, 12)
        .map((s) => ({ etiket: coklu ? `${s.firma} ${s.sube}` : String(s.sube), deger: Number(s.cikan) })),
    }];
  } else if (grup === "LOKASYON_GRUP") {
    const tipBilgi = tipCozum!.tip;
    const harita = tipCozum!.harita;
    kolonlar = [
      { alan: "sube", baslik: tipBilgi.ad, tur: "metin" },
      { alan: "aktif", baslik: "Dönem sonu", tur: "sayi" },
      { alan: "giren", baslik: "Giren", tur: "sayi" },
      { alan: "cikan", baslik: "Çıkan", tur: "sayi" },
      { alan: "devir", baslik: "Devir %", tur: "sayi" },
    ];
    const map = new Map<string, { sube: string; sira: string; bas: number; son: number; giren: number; cikan: number }>();
    let cokluUyelik = false;
    for (const k of kayitlar) {
      const hedefler = k.lokasyonId != null ? harita.get(k.lokasyonId) : undefined;
      if (hedefler && hedefler.length > 1) cokluUyelik = true;
      const liste = hedefler?.length ? hedefler : [{ id: 0, etiket: "(Gruba atanmamış)", sira: "\uFFFF" }];
      for (const h of liste) {
        const key = `lg${h.id}`;
        const r = map.get(key) ?? { sube: h.etiket, sira: h.sira, bas: 0, son: 0, giren: 0, cikan: 0 };
        if (tarihAktif(k, aralikBas)) r.bas++;
        if (tarihAktif(k, aralikSon)) r.son++;
        if (k.iseGiris >= aralikBas && k.iseGiris <= aralikSon) r.giren++;
        if (k.istenCikis && k.istenCikis >= aralikBas && k.istenCikis <= aralikSon) r.cikan++;
        map.set(key, r);
      }
    }
    if (tipBilgi.coklu_uyelik === 1 && cokluUyelik) {
      uyarilar.push("Çoklu üyelikli lokasyon tipi: birden fazla gruba üye lokasyonlar her grupta yer alır; genel toplam tekil kayıtlardan hesaplanır.");
    }
    satirlar = [...map.values()]
      .sort((a, b) => a.sira.localeCompare(b.sira, "tr"))
      .map((r) => {
        const ort = (r.bas + r.son) / 2;
        return {
          sube: r.sube, aktif: r.son, giren: r.giren, cikan: r.cikan,
          devir: ort > 0 ? Number(((r.cikan / ort) * 100).toFixed(1)) : 0,
        };
      });
    toplam = { sube: "Toplam", aktif: sonAktif, giren: topGiren, cikan: topCikan, devir: genelDevir };
    grafikler = [{
      baslik: `${tipBilgi.ad} bazlı işten çıkış (ilk 12)`, tur: "yatay", birim: "sayi",
      noktalar: [...satirlar].sort((a, b) => Number(b.cikan) - Number(a.cikan)).slice(0, 12)
        .map((s) => ({ etiket: String(s.sube), deger: Number(s.cikan) })),
    }];
  } else if (grup === "NEDEN") {
    kolonlar = [
      { alan: "kod", baslik: "Kod", tur: "metin" },
      { alan: "neden", baslik: "SGK Çıkış Nedeni", tur: "metin" },
      { alan: "adet", baslik: "Çıkan", tur: "sayi" },
      { alan: "pay", baslik: "Pay %", tur: "sayi" },
    ];
    const map = new Map<string, number>();
    for (const c of cikanlar) {
      const k = c.cikisNedeni?.trim() || "BELİRTİLMEMİŞ";
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    satirlar = [...map.entries()].sort((a, b) => b[1] - a[1]).map(([kod, adet]) => ({
      kod,
      neden: kod === "BELİRTİLMEMİŞ" ? "(Çıkış kodu girilmemiş)" : (kodAdi.get(kod) ?? "Diğer"),
      adet,
      pay: topCikan > 0 ? Number(((adet / topCikan) * 100).toFixed(1)) : 0,
    }));
    toplam = { neden: "Toplam", adet: topCikan, pay: topCikan > 0 ? 100 : 0 };
    grafikler = [{
      baslik: "Çıkış nedenleri dağılımı", tur: "yatay", birim: "sayi",
      noktalar: satirlar.slice(0, 10).map((s) => ({ etiket: `${s.kod} — ${String(s.neden).slice(0, 28)}`, deger: Number(s.adet) })),
    }];
  } else {
    kolonlar = [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "islem", baslik: "İşlem", tur: "metin" },
      { alan: "tarih", baslik: "Tarih", tur: "tarih" },
      { alan: "sicil", baslik: "Sicil", tur: "metin" },
      { alan: "personel", baslik: "Ad Soyad", tur: "metin" },
      { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "departman", baslik: "Departman", tur: "metin" },
      { alan: "gorev", baslik: "Görev", tur: "metin" },
      { alan: "kod", baslik: "Çıkış Kodu", tur: "metin" },
    ];
    for (const k of kayitlar) {
      if (k.iseGiris >= aralikBas && k.iseGiris <= aralikSon) {
        satirlar.push({
          ...(coklu ? { firma: k.firma } : {}),
          islem: "GİRİŞ", tarih: k.iseGiris, sicil: k.sicil, personel: k.adSoyad,
          sube: k.sube, departman: k.departman, gorev: k.gorev, kod: "",
        });
      }
      if (k.istenCikis && k.istenCikis >= aralikBas && k.istenCikis <= aralikSon) {
        const acik = k.cikisNedeni ? `${k.cikisNedeni} — ${kodAdi.get(k.cikisNedeni) ?? ""}` : "";
        satirlar.push({
          ...(coklu ? { firma: k.firma } : {}),
          islem: "ÇIKIŞ", tarih: k.istenCikis, sicil: k.sicil, personel: k.adSoyad,
          sube: k.sube, departman: k.departman, gorev: k.gorev, kod: acik,
        });
      }
    }
    satirlar.sort((a, b) => String(b.tarih).localeCompare(String(a.tarih)));
    toplam = { personel: `${satirlar.length} hareket` };
  }

  return {
    baslik: `Giriş / Çıkış & Turnover${baslikGrupEki(grupFiltre?.etiket)} (${bas} – ${son})`,
    kolonlar, satirlar, toplam, uyarilar, kpiler, grafikler,
  };
}

// ---------------------------------------------------------------------------
// 3. Kıdem & Yıllık İzin Yükü (Karşılık Raporu)
// ---------------------------------------------------------------------------
export function kidemIzinKarsiligi(vt: Veritabani, firmaId: number | null, tarih: string, lokasyonGrupId?: number | null): RaporTablosu {
  const hedef = firmalar(vt, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const [y, a] = tarih.slice(0, 7).split("-").map(Number) as [number, number];
  const satirlar: Record<string, string | number | null>[] = [];
  const subeToplam = new Map<string, Decimal>();

  let topKidem = D(0);
  let topIzin = D(0);
  let topIhbar = D(0);
  let topIzinGun = 0;
  let hakKazanan = 0;

  for (const f of hedef) {
    const izinMap = new Map(yillikIzinDurumlari(vt, f.id, tarih).map((i) => [i.personelId, i.kalan]));
    const personeller = vt.tum<{
      id: number; sicil_no: string | null; ad: string; soyad: string; sube: string; lokasyon_id: number | null;
      ise_giris: string; kidem_baslangic: string | null; grup: string;
      ucret_kurus: number; ucret_sekli: "AYLIK" | "GÜNLÜK"; tahakkuk_sekli: "NET" | "BRÜT";
      kanun_no: string; engelli_derece: 1 | 2 | 3 | null; isveren_istisna_orani: string;
    }>(
      `SELECT p.id, p.sicil_no, p.ad, p.soyad, s.ad AS sube, p.lokasyon_id,
              p.ise_giris, p.kidem_baslangic, p.grup, p.ucret_kurus, p.ucret_sekli,
              p.tahakkuk_sekli, p.kanun_no, p.engelli_derece, s.isveren_istisna_orani
       FROM personel p JOIN sube s ON s.id = p.sube_id
       WHERE p.firma_id = :f AND p.ise_giris <= :t AND (p.isten_cikis IS NULL OR p.isten_cikis >= :t)
       ORDER BY p.ad, p.soyad`, { f: f.id, t: tarih });

    const sonBordrolar = new Map(vt.tum<{ personel_id: number; girdi: string; sonuc: string }>(
      `SELECT bs.personel_id, bs.girdi, bs.sonuc
       FROM bordro_satiri bs
       JOIN bordro_donemi bd ON bd.id = bs.donem_id
       JOIN sube s ON s.id = bd.sube_id
       WHERE s.firma_id = :f AND (bd.yil * 100 + bd.ay) <= :ya
       ORDER BY bd.yil ASC, bd.ay ASC, bs.id ASC`,
      { f: f.id, ya: y * 100 + a }).map((r) => [r.personel_id, r]));

    for (const p of personeller) {
      if (grupFiltre && (p.lokasyon_id == null || !grupFiltre.ids.has(p.lokasyon_id))) continue;
      let aylikBrut: Decimal;
      const sb = sonBordrolar.get(p.id);
      if (sb) {
        const g = JSON.parse(sb.girdi) as { primGunu?: number };
        const s = JSON.parse(sb.sonuc) as { aylikBrut?: string };
        const gun = g.primGunu ?? 30;
        aylikBrut = gun > 0 ? D(str(s.aylikBrut)).times(30).div(gun) : D(str(s.aylikBrut));
      } else if (p.tahakkuk_sekli === "BRÜT") {
        aylikBrut = p.ucret_sekli === "GÜNLÜK" ? D(p.ucret_kurus).div(100).times(30) : D(p.ucret_kurus).div(100);
      } else {
        aylikBrut = hesapla({
          yil: y, ay: a, ucret: D(p.ucret_kurus).div(100), grup: p.grup,
          ucretSekli: p.ucret_sekli, tahakkukSekli: p.tahakkuk_sekli, primGunu: 30,
          engelliDerece: p.engelli_derece, isverenIstisnaOrani: p.isveren_istisna_orani, kanunNo: p.kanun_no,
        }).aylikBrut;
      }

      const bas = p.kidem_baslangic || p.ise_giris;
      const sure = hizmetSuresi(bas, tarih);
      const kidemBrut = sure.yil >= 1 ? kidemTazminati(bas, tarih, aylikBrut).brut : D(0);
      if (sure.yil >= 1) hakKazanan++;

      const kalanGun = Math.max(0, izinMap.get(p.id) ?? 0);
      const izinTutar = izinUcreti(aylikBrut, kalanGun);
      const toplamKarsilik = kidemBrut.plus(izinTutar);
      const ihbarTutar = ihbarTazminati(hizmetSuresi(p.ise_giris, tarih), aylikBrut).tutar;
      topIhbar = topIhbar.plus(ihbarTutar);

      topKidem = topKidem.plus(kidemBrut);
      topIzin = topIzin.plus(izinTutar);
      topIzinGun += kalanGun;

      const sEtiket = coklu ? `${f.kod} ${p.sube}` : p.sube;
      subeToplam.set(sEtiket, (subeToplam.get(sEtiket) ?? D(0)).plus(toplamKarsilik));

      satirlar.push({
        ...(coklu ? { firma: f.kod } : {}),
        sicil: p.sicil_no ?? "", personel: `${p.ad} ${p.soyad}`, sube: p.sube,
        kidemBas: bas, sure: `${sure.yil}y ${sure.ay}a ${sure.gun}g`,
        aylikBrut: para(aylikBrut), kidemBrut: para(kidemBrut),
        izinGun: Number(kalanGun.toFixed(1)), izinTutar: para(izinTutar),
        toplam: para(toplamKarsilik), ihbarBrut: para(ihbarTutar), yuk: para(toplamKarsilik.plus(ihbarTutar)),
      });
    }
  }

  satirlar.sort((x, z) => Number(z.toplam) - Number(x.toplam));
  const genel = topKidem.plus(topIzin);
  const grafikNoktalar = [...subeToplam.entries()]
    .map(([etiket, v]) => ({ etiket, deger: Number(para(v)) }))
    .sort((x, z) => z.deger - x.deger)
    .slice(0, 12);

  return {
    baslik: `Tazminat ve izin yükü${baslikGrupEki(grupFiltre?.etiket)} (${tarih} itibarıyla)`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" },
      { alan: "personel", baslik: "Ad Soyad", tur: "metin" },
      { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "kidemBas", baslik: "Kıdem Başlangıcı", tur: "tarih" },
      { alan: "sure", baslik: "Hizmet Süresi", tur: "metin" },
      { alan: "aylikBrut", baslik: "Aylık Brüt", tur: "para" },
      { alan: "kidemBrut", baslik: "Kıdem Karşılığı", tur: "para" },
      { alan: "izinGun", baslik: "Kalan İzin (g)", tur: "sayi" },
      { alan: "izinTutar", baslik: "İzin Karşılığı", tur: "para" },
      { alan: "toplam", baslik: "Kıdem + İzin (ihbar hariç)", tur: "para" },
      { alan: "ihbarBrut", baslik: "İhbar (bildirimsiz çıkışta)", tur: "para" },
      { alan: "yuk", baslik: "İhbar Dahil Yük", tur: "para" },
    ],
    satirlar,
    toplam: {
      personel: `${satirlar.length} kişi`,
      kidemBrut: para(topKidem), izinGun: Number(topIzinGun.toFixed(1)),
      izinTutar: para(topIzin), toplam: para(genel), ihbarBrut: para(topIhbar), yuk: para(genel.plus(topIhbar)),
    },
    uyarilar: [
      "Hizmet süresi 1 yılın altındaki çalışanlarda kıdem karşılığı 0 TL gösterilir; yalnızca mevcut aylık brüt (giydirilmiş ek ödemesiz) ve kalan yıllık izin üzerinden tahmini yük hesaplanır.",
      "İhbar, kişi bugün bildirim süresi verilmeden çıkarılsa doğacak brüt tutardır; karşılık toplamına katılmaz, ayrı sütunda gösterilir.",
    ],
    kpiler: [
      { etiket: "İhbar dahil yük", deger: trPara(para(genel.plus(topIhbar))), alt: `${satirlar.length} çalışan` },
      { etiket: "Kıdem + izin karşılığı (ihbar hariç)", deger: trPara(para(genel)) },
      { etiket: "Kıdem karşılığı", deger: trPara(para(topKidem)), alt: `${hakKazanan} kişi ≥ 1 yıl` },
      { etiket: "Yıllık izin karşılığı", deger: trPara(para(topIzin)), alt: `${topIzinGun.toFixed(0)} gün bakiye` },
      { etiket: "İhbar (bildirimsiz çıkışta)", deger: trPara(para(topIhbar)) },
    ],
    grafikler: grafikNoktalar.length
      ? [{ baslik: "Şube bazlı toplam karşılık yükü (TL)", tur: "yatay", birim: "para", noktalar: grafikNoktalar }]
      : [],
  };
}

/** Tazminat Bordrosu: ayın kıdem ve ihbar tazminatları (tazminat-saf.ts). */
export function tazminatBordrosu(vt: Veritabani, firmaId: number | null, yil: number, ay: number, lokasyonGrupId?: number | null): RaporTablosu {
  const donem = `${yil}-${iki(ay)}`;
  const hedef = firmalar(vt, firmaId).flatMap((f) => {
    const kayitlar = vt.tum<TazminatKaydi>(tazminatKaydiSql(":f", ":d", "sqlite"), { f: f.id, d: donem });
    if (!kayitlar.length) return [];
    const b = bordroGetir(vt, f.id, yil, ay);
    return [{ kod: f.kod, durum: b.durum, kayitlar, satirlar: b.satirlar }];
  });
  return tazminatBordrosuTablosu(hedef, firmaId === null, donem, lokasyonGrupCoz(vt, lokasyonGrupId));
}

// ---------------------------------------------------------------------------
// 4. Kadro & Demografi + %3 Engelli Kota Kontrolü
// ---------------------------------------------------------------------------
export function demografiRaporu(vt: Veritabani, firmaId: number | null, tarih: string, lokasyonGrupId?: number | null): RaporTablosu {
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const hamRows = vt.tum<{
    firma_id: number; firma: string; lokasyon_id: number | null; cinsiyet: string | null; dogum_tarihi: string | null;
    ise_giris: string; kidem_baslangic: string | null; grup: string; kanun_no: string;
    engelli_derece: number | null; ogrenim: string | null; ucret_kurus: number;
  }>(
    `SELECT p.firma_id, f.kod AS firma, p.lokasyon_id, p.cinsiyet, p.dogum_tarihi, p.ise_giris, p.kidem_baslangic,
            p.grup, p.kanun_no, p.engelli_derece, p.ogrenim, p.ucret_kurus
     FROM personel p JOIN firma f ON f.id = p.firma_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND (f.aktif = 1 OR :f IS NOT NULL)
       AND p.ise_giris <= :t AND (p.isten_cikis IS NULL OR p.isten_cikis >= :t)`,
    { f: firmaId, t: tarih });
  const rows = grupFiltre ? hamRows.filter((r) => r.lokasyon_id != null && grupFiltre.ids.has(r.lokasyon_id)) : hamRows;

  const toplam = rows.length;
  const uyarilar: string[] = [];

  // Kota kontrolü (4857 m.30: 50+ çalışanı olan özel işyerlerinde %3)
  const firmaSayim = new Map<number, { kod: string; top: number; eng: number }>();
  let topEngelli = 0;
  let yasToplam = 0, yasAdet = 0;
  let kidemToplam = 0;
  let kadin = 0, erkek = 0;

  for (const r of rows) {
    const fs = firmaSayim.get(r.firma_id) ?? { kod: r.firma, top: 0, eng: 0 };
    fs.top++;
    const eng = r.grup === "ENGELLİ" || r.engelli_derece !== null || r.kanun_no === "14857";
    if (eng) { fs.eng++; topEngelli++; }
    firmaSayim.set(r.firma_id, fs);

    if (r.cinsiyet === "K") kadin++;
    else if (r.cinsiyet === "E") erkek++;

    if (r.dogum_tarihi) {
      const y = hizmetSuresi(r.dogum_tarihi, tarih).yil;
      if (y > 0 && y < 100) { yasToplam += y; yasAdet++; }
    }
    const ks = hizmetSuresi(r.kidem_baslangic || r.ise_giris, tarih);
    kidemToplam += ks.yil + ks.ay / 12;
  }

  let zorunluEngelli = 0;
  for (const fs of firmaSayim.values()) {
    if (fs.top >= 50) {
      const zor = Math.round(fs.top * 0.03);
      zorunluEngelli += zor;
      if (fs.eng < zor) {
        uyarilar.push(`${fs.kod}: ${fs.top} çalışan için %3 engelli kotası ${zor} kişi, mevcut ${fs.eng} (${zor - fs.eng} eksik).`);
      }
    }
  }

  type GrupMap = Map<string, { kisi: number; ucretTop: Decimal }>;
  const kateg = new Map<string, GrupMap>();
  const ekle = (kategori: string, grup: string, ucretKurus: number) => {
    let m = kateg.get(kategori);
    if (!m) kateg.set(kategori, (m = new Map()));
    const cur = m.get(grup) ?? { kisi: 0, ucretTop: D(0) };
    cur.kisi++;
    cur.ucretTop = cur.ucretTop.plus(D(ucretKurus).div(100));
    m.set(grup, cur);
  };

  for (const r of rows) {
    ekle("Cinsiyet", r.cinsiyet === "K" ? "Kadın" : r.cinsiyet === "E" ? "Erkek" : "Belirtilmemiş", r.ucret_kurus);
    let yasGrup = "Belirtilmemiş";
    if (r.dogum_tarihi) {
      const y = hizmetSuresi(r.dogum_tarihi, tarih).yil;
      yasGrup = y < 25 ? "< 25 yaş" : y < 35 ? "25–34 yaş" : y < 45 ? "35–44 yaş" : y < 55 ? "45–54 yaş" : "55+ yaş";
    }
    ekle("Yaş Grubu", yasGrup, r.ucret_kurus);

    const ky = hizmetSuresi(r.kidem_baslangic || r.ise_giris, tarih).yil;
    const kDilim = ky < 1 ? "< 1 yıl" : ky < 3 ? "1–3 yıl" : ky < 5 ? "3–5 yıl" : ky < 10 ? "5–10 yıl" : "10+ yıl";
    ekle("Kıdem Dilimi", kDilim, r.ucret_kurus);
    ekle("Personel Grubu", r.grup, r.ucret_kurus);
    ekle("Teşvik Kanunu", r.kanun_no || "00000", r.ucret_kurus);
    ekle("Öğrenim", r.ogrenim?.trim() || "Belirtilmemiş", r.ucret_kurus);
  }

  const satirlar: Record<string, string | number | null>[] = [];
  for (const [kat, m] of kateg.entries()) {
    for (const [grp, v] of [...m.entries()].sort((a, b) => b[1].kisi - a[1].kisi)) {
      satirlar.push({
        kategori: kat,
        grup: grp,
        kisi: v.kisi,
        pay: toplam > 0 ? Number(((v.kisi / toplam) * 100).toFixed(1)) : 0,
        ortUcret: v.kisi > 0 ? para(v.ucretTop.div(v.kisi)) : "0.00",
      });
    }
  }

  const kidemSirasi = ["< 1 yıl", "1–3 yıl", "3–5 yıl", "5–10 yıl", "10+ yıl"];
  const kidemMap = kateg.get("Kıdem Dilimi");
  const grupMap = kateg.get("Personel Grubu");
  const grafikler: RaporGrafik[] = [];
  if (kidemMap) {
    grafikler.push({
      baslik: "Kıdem dilimi dağılımı", tur: "bar", birim: "sayi",
      noktalar: kidemSirasi.map((k) => ({ etiket: k, deger: kidemMap.get(k)?.kisi ?? 0 })),
    });
  }
  if (grupMap) {
    grafikler.push({
      baslik: "Personel grubu dağılımı", tur: "yatay", birim: "sayi",
      noktalar: [...grupMap.entries()].map(([etiket, v]) => ({ etiket, deger: v.kisi })).sort((a, b) => b.deger - a.deger),
    });
  }

  const ortYas = yasAdet > 0 ? (yasToplam / yasAdet).toFixed(1) : "—";
  const ortKidem = toplam > 0 ? (kidemToplam / toplam).toFixed(1) : "0.0";
  const kadinYuzde = toplam > 0 ? `%${((kadin / toplam) * 100).toFixed(0)}` : "%0";
  const erkekYuzde = toplam > 0 ? `%${((erkek / toplam) * 100).toFixed(0)}` : "%0";

  return {
    baslik: `Kadro & Demografi${baslikGrupEki(grupFiltre?.etiket)} (${tarih} itibarıyla)`,
    kolonlar: [
      { alan: "kategori", baslik: "Kategori", tur: "metin" },
      { alan: "grup", baslik: "Alt Grup", tur: "metin" },
      { alan: "kisi", baslik: "Kişi", tur: "sayi" },
      { alan: "pay", baslik: "Pay %", tur: "sayi" },
      { alan: "ortUcret", baslik: "Ort. Kart Ücreti", tur: "para" },
    ],
    satirlar,
    toplam: { kategori: "Aktif Kadro", kisi: toplam, pay: toplam > 0 ? 100 : 0 },
    uyarilar,
    kpiler: [
      { etiket: "Aktif Çalışan", deger: String(toplam) },
      { etiket: "Kadın / Erkek", deger: `${kadinYuzde} / ${erkekYuzde}`, alt: `${kadin} K · ${erkek} E` },
      { etiket: "Ort. Yaş / Kıdem", deger: `${ortYas} yaş · ${ortKidem} yıl` },
      {
        etiket: "Engelli Kota (%3)",
        deger: zorunluEngelli > 0 ? `${topEngelli} / ${zorunluEngelli}` : `${topEngelli} (50 altı)`,
        vurgu: zorunluEngelli > 0 && topEngelli < zorunluEngelli ? "tehlike" : "iyi",
      },
    ],
    grafikler,
  };
}

// ---------------------------------------------------------------------------
// 5. SGK Teşvik Kazanç Raporu
// ---------------------------------------------------------------------------
export function tesvikRaporu(
  vt: Veritabani, firmaId: number | null, bas: string, son: string,
  grup: "KANUN" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "AY" = "KANUN",
  secenek?: { lokasyonTipId?: number | null; lokasyonGrupId?: number | null },
): RaporTablosu {
  const hedef = firmalar(vt, firmaId);
  const coklu = firmaId === null;
  const firmaKolonlu = coklu && grup !== "AY" && grup !== "LOKASYON_GRUP";
  const grupFiltre = lokasyonGrupCoz(vt, secenek?.lokasyonGrupId);
  const tipCozum = grup === "LOKASYON_GRUP" ? lokasyonTipGrubuCoz(vt, secenek?.lokasyonTipId) : null;
  const kanunHarita = new Map<string, string>();
  const pKanun = vt.tum<{ id: number; kanun_no: string }>("SELECT id, kanun_no FROM personel");
  for (const p of pKanun) kanunHarita.set(String(p.id), p.kanun_no);

  interface Birikim { firma: string; grup: string; kisiAy: number; gun: number; matrah: Decimal; isverenBrut: Decimal; istisna: Decimal }
  const map = new Map<string, Birikim>();
  const uyarilar: string[] = [];
  let taslak = 0;
  let cokluUyelik = false;
  let topKisiAy = 0, topGun = 0, topMatrah = D(0), topIsveren = D(0), topIstisna = D(0);

  for (const f of hedef) {
    for (const [y, a] of kayitliAylar(vt, f.id, bas, son)) {
      const d = bordroGetir(vt, f.id, y, a);
      if (d.durum !== "KİLİTLİ") taslak++;
      for (const s of d.satirlar) {
        if (!s.sonuc) continue;
        if (grupFiltre && (s.lokasyonId == null || !grupFiltre.ids.has(s.lokasyonId))) continue;
        const matrah = D(str(s.sonuc.sgkMatrahi));
        const isverenBrut = D(str(s.sonuc.isverenSgk)).plus(str(s.sonuc.isverenIssizlik));
        const istisna = D(str(s.sonuc.isverenIstisna));
        topKisiAy++; topGun += s.puantaj.primGunu;
        topMatrah = topMatrah.plus(matrah);
        topIsveren = topIsveren.plus(isverenBrut);
        topIstisna = topIstisna.plus(istisna);
        const ekle = (key: string, etiket: string) => {
          const cur = map.get(key) ?? { firma: f.kod, grup: etiket, kisiAy: 0, gun: 0, matrah: D(0), isverenBrut: D(0), istisna: D(0) };
          cur.kisiAy++;
          cur.gun += s.puantaj.primGunu;
          cur.matrah = cur.matrah.plus(matrah);
          cur.isverenBrut = cur.isverenBrut.plus(isverenBrut);
          cur.istisna = cur.istisna.plus(istisna);
          map.set(key, cur);
        };
        if (grup === "LOKASYON_GRUP") {
          const hedefler = s.lokasyonId != null ? tipCozum!.harita.get(s.lokasyonId) : undefined;
          if (hedefler && hedefler.length > 1) cokluUyelik = true;
          const liste = hedefler?.length ? hedefler : [{ id: 0, etiket: "(Gruba atanmamış)", sira: "\uFFFF" }];
          for (const h of liste) ekle(`lg${h.id}`, h.etiket);
        } else if (grup === "LOKASYON") {
          const etiket = s.lokasyonId ? (s.lokasyonAdi || `Lokasyon ${s.lokasyonId}`) : "(Lokasyon girilmemiş)";
          ekle(`${coklu ? `${f.id}:` : ""}l${s.lokasyonId ?? 0}`, etiket);
        } else {
          const kanun = kanunHarita.get(String(s.personelId)) ?? "00000";
          const key = grup === "AY"
            ? `${y}-${iki(a)}`
            : grup === "SUBE"
              ? (coklu ? `${f.id}:${s.subeId}` : String(s.subeId))
              : (coklu ? `${f.id}:${kanun}` : kanun);
          const etiket = grup === "AY" ? `${y}-${iki(a)}` : grup === "SUBE" ? s.subeAdi : kanun;
          ekle(key, etiket);
        }
      }
    }
  }
  if (!map.size) uyarilar.push("Seçilen aralıkta kayıtlı bordro yok.");
  if (taslak) uyarilar.push(`${taslak} ay kilitli değil; taslak bordrodan hesaplandı.`);
  if (tipCozum?.tip.coklu_uyelik === 1 && cokluUyelik) {
    uyarilar.push("Çoklu üyelikli lokasyon tipi: birden fazla gruba üye lokasyonlar her grupta yer alır; genel toplam tekil bordro satırlarından hesaplanır.");
  }

  const sirali = [...map.values()].sort((x, z) =>
    grup === "AY" ? x.grup.localeCompare(z.grup) : z.istisna.cmp(x.istisna));

  const satirlar = sirali.map((b) => ({
    ...(firmaKolonlu ? { firma: b.firma } : {}),
    grup: b.grup, kisiAy: b.kisiAy, gun: b.gun,
    matrah: para(b.matrah), isverenBrut: para(b.isverenBrut),
    istisna: para(b.istisna), netIsveren: para(b.isverenBrut.minus(b.istisna)),
    oran: b.matrah.gt(0) ? Number(b.istisna.div(b.matrah).times(100).toFixed(2)) : 0,
  }));

  const efektOran = topMatrah.gt(0) ? topIstisna.div(topMatrah).times(100).toFixed(2) : "0.00";
  const grupBaslik = grup === "AY" ? "Ay" : grup === "SUBE" ? "Şube" : grup === "LOKASYON" ? "Çalışma lokasyonu" : grup === "LOKASYON_GRUP" ? tipCozum!.tip.ad : "Kanun No";
  return {
    baslik: `SGK Teşvik Kazancı${baslikGrupEki(grupFiltre?.etiket)} (${bas} – ${son})`,
    kolonlar: [
      ...(firmaKolonlu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "grup", baslik: grupBaslik, tur: "metin" },
      { alan: "kisiAy", baslik: "Kişi-Ay", tur: "sayi" },
      { alan: "gun", baslik: "Prim Günü", tur: "sayi" },
      { alan: "matrah", baslik: "SGK Matrahı", tur: "para" },
      { alan: "isverenBrut", baslik: "İşv. SGK (Brüt)", tur: "para" },
      { alan: "istisna", baslik: "Teşvik İndirimi", tur: "para" },
      { alan: "netIsveren", baslik: "Net İşv. SGK", tur: "para" },
      { alan: "oran", baslik: "Efektif %", tur: "sayi" },
    ],
    satirlar,
    toplam: {
      grup: "Toplam", kisiAy: topKisiAy, gun: topGun,
      matrah: para(topMatrah), isverenBrut: para(topIsveren),
      istisna: para(topIstisna), netIsveren: para(topIsveren.minus(topIstisna)),
      oran: Number(efektOran),
    },
    uyarilar,
    kpiler: [
      { etiket: "Toplam Teşvik Kazancı", deger: trPara(para(topIstisna)), vurgu: "iyi" },
      { etiket: "Net İşveren SGK", deger: trPara(para(topIsveren.minus(topIstisna))), alt: `Brüt: ${trPara(para(topIsveren))}` },
      { etiket: "Teşvikli Kişi-Ay", deger: String(topKisiAy) },
      { etiket: "Efektif İndirim", deger: `%${efektOran}` },
    ],
    grafikler: satirlar.length ? [{
      baslik: "Teşvik kazancı dağılımı (TL)", tur: grup === "AY" ? "bar" : "yatay", birim: "para",
      noktalar: satirlar.slice(0, 12).map((s) => ({
        etiket: firmaKolonlu ? `${s.firma} ${s.grup}` : String(s.grup),
        deger: Number(s.istisna),
      })),
    }] : [],
  };
}

// ---------------------------------------------------------------------------
// 6. Ek Ödeme & Kesinti Analizi (Kalem Bazlı)
// ---------------------------------------------------------------------------
export function kalemAnalizi(
  vt: Veritabani, firmaId: number | null, bas: string, son: string, tur: "ODEME" | "KESINTI" = "ODEME", lokasyonGrupId?: number | null,
): RaporTablosu {
  const hedef = firmalar(vt, firmaId);
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const uyarilar: string[] = [];
  let taslak = 0;

  interface KalemBirikim { kalem: string; kisiler: Set<string>; kisiAy: number; net: Decimal; brut: Decimal }
  const map = new Map<string, KalemBirikim>();

  for (const f of hedef) {
    for (const [y, a] of kayitliAylar(vt, f.id, bas, son)) {
      const d = bordroGetir(vt, f.id, y, a);
      if (d.durum !== "KİLİTLİ") taslak++;
      for (const s of d.satirlar) {
        if (!s.sonuc) continue;
        if (grupFiltre && (s.lokasyonId == null || !grupFiltre.ids.has(s.lokasyonId))) continue;
        const kId = `${f.id}:${s.personelId}`;
        if (tur === "ODEME") {
          const kalemler = Array.isArray(s.sonuc.kalemler) ? (s.sonuc.kalemler as Array<{ ad?: string; net?: string; brut?: string }>) : [];
          for (const k of kalemler) {
            const ad = k.ad ?? "";
            const net = D(str(k.net));
            const brut = D(str(k.brut));
            if (net.isZero() && brut.isZero()) continue;
            const b = map.get(ad) ?? { kalem: ad, kisiler: new Set(), kisiAy: 0, net: D(0), brut: D(0) };
            b.kisiler.add(kId); b.kisiAy++;
            b.net = b.net.plus(net); b.brut = b.brut.plus(brut);
            map.set(ad, b);
          }
        } else {
          for (const [ad, kr] of Object.entries(s.puantaj.kesintiler)) {
            if (!kr) continue;
            const tutar = D(kr).div(100);
            const b = map.get(ad) ?? { kalem: ad, kisiler: new Set(), kisiAy: 0, net: D(0), brut: D(0) };
            b.kisiler.add(kId); b.kisiAy++;
            b.net = b.net.plus(tutar);
            map.set(ad, b);
          }
        }
      }
    }
  }
  if (!map.size) uyarilar.push("Seçilen aralıkta kalem kaydı yok.");
  if (taslak) uyarilar.push(`${taslak} ay kilitli değil; taslak bordrodan hesaplandı.`);

  const sirali = [...map.values()].sort((a, b) => b.net.cmp(a.net));
  let topNet = D(0), topBrut = D(0), topKayit = 0;
  const satirlar = sirali.map((b) => {
    topNet = topNet.plus(b.net); topBrut = topBrut.plus(b.brut); topKayit += b.kisiAy;
    return {
      kalem: b.kalem,
      kisi: b.kisiler.size,
      kisiAy: b.kisiAy,
      net: para(b.net),
      ...(tur === "ODEME" ? { brut: para(b.brut) } : {}),
      ortNet: b.kisiAy > 0 ? para(b.net.div(b.kisiAy)) : "0.00",
    };
  });

  return {
    baslik: `${tur === "ODEME" ? "Ek Ödeme" : "Kesinti"} Kalem Analizi${baslikGrupEki(grupFiltre?.etiket)} (${bas} – ${son})`,
    kolonlar: [
      { alan: "kalem", baslik: "Kalem Adı", tur: "metin" },
      { alan: "kisi", baslik: "Tekil Kişi", tur: "sayi" },
      { alan: "kisiAy", baslik: "Kayıt (Kişi-Ay)", tur: "sayi" },
      { alan: "net", baslik: tur === "ODEME" ? "Net Toplam" : "Kesinti Toplam", tur: "para" },
      ...(tur === "ODEME" ? [{ alan: "brut", baslik: "Brüt Toplam", tur: "para" as const }] : []),
      { alan: "ortNet", baslik: "Kişi-Ay Ort.", tur: "para" },
    ],
    satirlar,
    toplam: {
      kalem: "Toplam", kisiAy: topKayit, net: para(topNet),
      ...(tur === "ODEME" ? { brut: para(topBrut) } : {}),
    },
    uyarilar,
    kpiler: [
      { etiket: tur === "ODEME" ? "Toplam Net Ödeme" : "Toplam Kesinti", deger: trPara(para(topNet)) },
      ...(tur === "ODEME" ? [{ etiket: "Toplam Brüt", deger: trPara(para(topBrut)) }] : []),
      { etiket: "Kalem Çeşidi", deger: String(satirlar.length) },
      { etiket: "En Büyük Kalem", deger: satirlar[0] ? String(satirlar[0].kalem) : "—", alt: satirlar[0] ? trPara(String(satirlar[0].net)) : undefined },
    ],
    grafikler: satirlar.length ? [{
      baslik: `En yüksek 10 ${tur === "ODEME" ? "ek ödeme" : "kesinti"} kalemi (TL)`, tur: "yatay", birim: "para",
      noktalar: satirlar.slice(0, 10).map((s) => ({ etiket: String(s.kalem), deger: Number(s.net) })),
    }] : [],
  };
}

// ---------------------------------------------------------------------------
// 7. Fazla Mesai (270 Saat Sınırı) & Devamsızlık Raporu
// ---------------------------------------------------------------------------
export function mesaiDevamsizlikRaporu(
  vt: Veritabani, firmaId: number | null, yil: number, basAy = 1, sonAy = 12, lokasyonGrupId?: number | null,
): RaporTablosu {
  const hedef = firmalar(vt, firmaId);
  const coklu = firmaId === null;
  const grupFiltre = lokasyonGrupCoz(vt, lokasyonGrupId);
  const bas = `${yil}-${iki(basAy)}`;
  const son = `${yil}-${iki(sonAy)}`;
  const basTarih = `${bas}-01`;
  const sonTarih = ayinSonGunu(son);

  interface Kisi {
    firma: string; sicil: string; personel: string; sube: string;
    fm1: number; fm2: number; fmNet: Decimal;
    rapor: number; ucretsiz: number; devamsiz: number; yillik: number;
  }
  const map = new Map<string, Kisi>();
  const uyarilar: string[] = [];

  for (const f of hedef) {
    for (const [y, a] of kayitliAylar(vt, f.id, bas, son)) {
      const d = bordroGetir(vt, f.id, y, a);
      for (const s of d.satirlar) {
        if (!s.sonuc) continue;
        if (grupFiltre && (s.lokasyonId == null || !grupFiltre.ids.has(s.lokasyonId))) continue;
        const key = `${f.id}:${s.personelId}`;
        const cur = map.get(key) ?? {
          firma: f.kod, sicil: s.sicilNo ?? "", personel: `${s.ad} ${s.soyad}`, sube: s.subeAdi,
          fm1: 0, fm2: 0, fmNet: D(0), rapor: 0, ucretsiz: 0, devamsiz: 0, yillik: 0,
        };
        cur.fm1 += Number(s.puantaj.fm1Saat || 0) || 0;
        cur.fm2 += Number(s.puantaj.fm2Saat || 0) || 0;
        cur.fmNet = cur.fmNet.plus(mesaiNetTutari(s.sonuc));
        map.set(key, cur);
      }
    }

    const izinler = vt.tum<{ personel_id: number; lokasyon_id: number | null; sicil_no: string | null; ad_soyad: string; sube: string; tur: string; gun: number }>(
      `SELECT p.id AS personel_id, p.lokasyon_id, p.sicil_no, p.ad || ' ' || p.soyad AS ad_soyad, s.ad AS sube, i.tur, i.gun
       FROM izin i JOIN personel p ON p.id = i.personel_id JOIN sube s ON s.id = p.sube_id
       WHERE p.firma_id = :f AND i.baslangic <= :son AND i.bitis >= :bas`,
      { f: f.id, bas: basTarih, son: sonTarih });

    for (const iz of izinler) {
      if (grupFiltre && (iz.lokasyon_id == null || !grupFiltre.ids.has(iz.lokasyon_id))) continue;
      const key = `${f.id}:${iz.personel_id}`;
      const cur = map.get(key) ?? {
        firma: f.kod, sicil: iz.sicil_no ?? "", personel: iz.ad_soyad, sube: iz.sube,
        fm1: 0, fm2: 0, fmNet: D(0), rapor: 0, ucretsiz: 0, devamsiz: 0, yillik: 0,
      };
      if (iz.tur === "RAPOR") cur.rapor += iz.gun;
      else if (iz.tur === "ÜCRETSİZ") cur.ucretsiz += iz.gun;
      else if (iz.tur === "DEVAMSIZLIK") cur.devamsiz += iz.gun;
      else if (iz.tur === "YILLIK") cur.yillik += iz.gun;
      map.set(key, cur);
    }
  }

  let asan = 0, yaklasan = 0, topFmSaat = 0, topFmNet = D(0), topEksik = 0;
  const subeSaat = new Map<string, number>();

  const satirlar = [...map.values()]
    .filter((k) => k.fm1 > 0 || k.fm2 > 0 || k.fmNet.gt(0) || k.rapor > 0 || k.ucretsiz > 0 || k.devamsiz > 0 || k.yillik > 0)
    .map((k) => {
      const fmSaat = Number((k.fm1 + k.fm2).toFixed(2));
      const eksikGun = Number((k.rapor + k.ucretsiz + k.devamsiz).toFixed(1));
      const durum = fmSaat > 270 ? "AŞTI (>270s)" : fmSaat >= 220 ? "YAKLAŞTI (≥220s)" : "Normal";
      if (fmSaat > 270) asan++;
      else if (fmSaat >= 220) yaklasan++;
      topFmSaat += fmSaat;
      topFmNet = topFmNet.plus(k.fmNet);
      topEksik += eksikGun;
      const sEt = coklu ? `${k.firma} ${k.sube}` : k.sube;
      subeSaat.set(sEt, (subeSaat.get(sEt) ?? 0) + fmSaat);
      return {
        ...(coklu ? { firma: k.firma } : {}),
        sicil: k.sicil, personel: k.personel, sube: k.sube,
        fm1: Number(k.fm1.toFixed(1)), fm2: Number(k.fm2.toFixed(1)), fmSaat,
        sinirDurum: durum, fmNet: para(k.fmNet),
        rapor: k.rapor, ucretsiz: k.ucretsiz, devamsiz: k.devamsiz, yillik: k.yillik, eksikGun,
      };
    })
    .sort((a, b) => Number(b.fmSaat) - Number(a.fmSaat) || Number(b.eksikGun) - Number(a.eksikGun));

  if (asan > 0) uyarilar.push(`${asan} personel İş K. m.41 yıllık 270 saat fazla mesai sınırını aştı.`);

  const grafikNoktalar = [...subeSaat.entries()]
    .map(([etiket, deger]) => ({ etiket, deger: Number(deger.toFixed(1)) }))
    .filter((x) => x.deger > 0)
    .sort((a, b) => b.deger - a.deger)
    .slice(0, 10);

  return {
    baslik: `Fazla Mesai (270s) & Devamsızlık${baslikGrupEki(grupFiltre?.etiket)} (${bas} – ${son})`,
    kolonlar: [
      ...(coklu ? [{ alan: "firma", baslik: "Firma", tur: "metin" as const }] : []),
      { alan: "sicil", baslik: "Sicil", tur: "metin" },
      { alan: "personel", baslik: "Ad Soyad", tur: "metin" },
      { alan: "sube", baslik: "Şube", tur: "metin" },
      { alan: "fm1", baslik: "FM1 (s)", tur: "sayi" },
      { alan: "fm2", baslik: "FM2 (s)", tur: "sayi" },
      { alan: "fmSaat", baslik: "Toplam FM (s)", tur: "sayi" },
      { alan: "sinirDurum", baslik: "270s Sınırı", tur: "metin" },
      { alan: "fmNet", baslik: "FM Net Tutarı", tur: "para" },
      { alan: "rapor", baslik: "Rapor (g)", tur: "sayi" },
      { alan: "ucretsiz", baslik: "Ücretsiz (g)", tur: "sayi" },
      { alan: "devamsiz", baslik: "Devamsız (g)", tur: "sayi" },
      { alan: "yillik", baslik: "Yıllık İzin (g)", tur: "sayi" },
      { alan: "eksikGun", baslik: "Toplam Eksik (g)", tur: "sayi" },
    ],
    satirlar,
    toplam: {
      personel: `${satirlar.length} kişi`,
      fmSaat: Number(topFmSaat.toFixed(1)),
      fmNet: para(topFmNet),
      eksikGun: Number(topEksik.toFixed(1)),
    },
    uyarilar,
    kpiler: [
      { etiket: "270 Saati Aşan", deger: String(asan), vurgu: asan > 0 ? "tehlike" : "iyi" },
      { etiket: "220+ Saat Uyarı", deger: String(yaklasan), vurgu: yaklasan > 0 ? "uyari" : "normal" },
      { etiket: "Toplam FM", deger: `${topFmSaat.toFixed(1)} saat`, alt: trPara(para(topFmNet)) },
      { etiket: "Toplam Eksik Gün", deger: `${topEksik.toFixed(0)} gün` },
    ],
    grafikler: grafikNoktalar.length
      ? [{ baslik: "Şube bazlı fazla mesai saati", tur: "yatay", birim: "sayi", noktalar: grafikNoktalar }]
      : [],
  };
}

// ---------------------------------------------------------------------------
// 8. Kişi Bazlı 12 Aylık Bordro Karnesi
// ---------------------------------------------------------------------------
export function personelBordroKarnesi(vt: Veritabani, personelId: number, yil: number): RaporTablosu {
  const p = vt.tek<{ id: number; firma_id: number; ad: string; soyad: string; firma: string }>(
    `SELECT p.id, p.firma_id, p.ad, p.soyad, f.kod AS firma
     FROM personel p JOIN firma f ON f.id = p.firma_id WHERE p.id = :id`, { id: personelId });
  if (!p) throw new Error("Personel bulunamadı");

  const aylar = kayitliAylar(vt, p.firma_id, `${yil}-01`, `${yil}-12`);
  const satirlar: Record<string, string | number | null>[] = [];
  let topNet = D(0), topBrut = D(0), topMal = D(0), sonKumGv = "0.00";
  let topGv = D(0), topDamga = D(0), topSgk = D(0), topKes = D(0), topGun = 0;

  for (const [y, a] of aylar) {
    const d = bordroGetir(vt, p.firma_id, y, a);
    const sat = d.satirlar.filter((s) => s.personelId === personelId && s.sonuc);
    if (!sat.length) continue;

    let gun = 0, fmSaat = 0, aylikBrut = D(0), ekOdeme = D(0), brut = D(0), isciSgk = D(0),
      gvMat = D(0), kumGv = D(0), gv = D(0), damga = D(0), kes = D(0), net = D(0), mal = D(0);

    for (const s of sat) {
      const r = s.sonuc!;
      gun += s.puantaj.primGunu;
      fmSaat += (Number(s.puantaj.fm1Saat || 0) || 0) + (Number(s.puantaj.fm2Saat || 0) || 0);
      aylikBrut = aylikBrut.plus(str(r.aylikBrut));
      ekOdeme = ekOdeme.plus(str(r.fazlaMesaiBrut)).plus(str(r.sairOdemeBrut));
      brut = brut.plus(str(r.brutToplam));
      isciSgk = isciSgk.plus(str(r.isciSgk)).plus(str(r.isciIssizlik));
      gvMat = gvMat.plus(str(r.gvMatrahi));
      kumGv = D(str(r.devirMatrahSonra));
      gv = gv.plus(str(r.odenecekGv));
      damga = damga.plus(str(r.damga));
      kes = kes.plus(str(r.sairKesinti));
      net = net.plus(str(r.netOdenecek));
      mal = mal.plus(maliyet(r));
    }

    topGun += gun; topNet = topNet.plus(net); topBrut = topBrut.plus(brut);
    topMal = topMal.plus(mal); topGv = topGv.plus(gv); topDamga = topDamga.plus(damga);
    topSgk = topSgk.plus(isciSgk); topKes = topKes.plus(kes); sonKumGv = para(kumGv);

    satirlar.push({
      ay: `${y}-${iki(a)}`, durum: d.durum, gun, fmSaat: Number(fmSaat.toFixed(1)),
      aylikBrut: para(aylikBrut), ekOdeme: para(ekOdeme), brut: para(brut),
      isciSgk: para(isciSgk), gvMatrahi: para(gvMat), kumulatifGv: para(kumGv),
      odenecekGv: para(gv), damga: para(damga), kesinti: para(kes),
      net: para(net), maliyet: para(mal),
    });
  }

  return {
    baslik: `${p.ad} ${p.soyad} — ${yil} Bordro Karnesi`,
    kolonlar: [
      { alan: "ay", baslik: "Ay", tur: "metin" },
      { alan: "durum", baslik: "Durum", tur: "metin" },
      { alan: "gun", baslik: "Gün", tur: "sayi" },
      { alan: "fmSaat", baslik: "FM (s)", tur: "sayi" },
      { alan: "aylikBrut", baslik: "Maaş Brüt", tur: "para" },
      { alan: "ekOdeme", baslik: "FM+Ek Brüt", tur: "para" },
      { alan: "brut", baslik: "Brüt Toplam", tur: "para" },
      { alan: "isciSgk", baslik: "İşçi SGK", tur: "para" },
      { alan: "gvMatrahi", baslik: "GV Matrahı", tur: "para" },
      { alan: "kumulatifGv", baslik: "Küm. GV Matrah", tur: "para" },
      { alan: "odenecekGv", baslik: "Ödenecek GV", tur: "para" },
      { alan: "damga", baslik: "Damga", tur: "para" },
      { alan: "kesinti", baslik: "Kesintiler", tur: "para" },
      { alan: "net", baslik: "Net Ödenen", tur: "para" },
      { alan: "maliyet", baslik: "İşveren Maliyeti", tur: "para" },
    ],
    satirlar,
    toplam: {
      ay: "Yıl Toplamı", gun: topGun, brut: para(topBrut), isciSgk: para(topSgk),
      odenecekGv: para(topGv), damga: para(topDamga), kesinti: para(topKes),
      net: para(topNet), maliyet: para(topMal),
    },
    uyarilar: satirlar.length ? [] : [`${yil} yılında kayıtlı bordro ayı bulunamadı.`],
    kpiler: [
      { etiket: "Yıllık Net Ödenen", deger: trPara(para(topNet)), alt: `${satirlar.length} ay` },
      { etiket: "Yıllık Brüt Toplam", deger: trPara(para(topBrut)) },
      { etiket: "İşveren Maliyeti", deger: trPara(para(topMal)) },
      { etiket: "Son Küm. GV Matrahı", deger: trPara(sonKumGv) },
    ],
    grafikler: satirlar.length ? [{
      baslik: "Aylık net ödenen ücret (TL)", tur: "bar", birim: "para",
      noktalar: satirlar.map((s) => ({ etiket: String(s.ay).slice(5), deger: Number(s.net) })),
    }] : [],
  };
}

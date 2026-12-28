/**
 * Excel'den eşleştirmeli içe aktarma: personel, izin, avans, puantaj/mesai, ek ödeme/kesinti, icra dosyası.
 *
 * - `iceDenetle` yazmaz: her satırı (puantaj/kalemde kişi-ay grubunu) çözer, tip uyumsuzluklarını ve kuralları bildirir.
 * - Zorunlu alan çözülemezse satır HATA olur; isteğe bağlı alan çözülemezse uyarıyla atlanır.
 * - `iceUygula` aynı planı tek işlem içinde yeniden kurup seçilen kayıtları yazar (kayıt kuralları ve
 *   denetim izi elle girişle aynı).
 * - Aynı dosyayı ikinci kez aktarmak kayıt çoğaltmaz: aynı izin/avans/icra AYNI sayılır; puantaj ve kalem tutarları
 *   bordrodaki değerin yerine yazılır (eklenmez).
 */
import { Decimal, hesapla, parametre } from "@bordro/motor";
import { BES_KESINTISI, bordroGetir, puantajKaydet } from "./bordro.js";
import { yenidenIseGiris } from "./istihdam.js";
import { kurusa } from "./para.js";
import { HACIZ_KESINTISI, NAFAKA_KESINTISI, icraDosyasiKontrol } from "./icra.js";
import { acikFirma, bosMu, firmaCoz, hucreCoz, sade, turTanimi, type AlanTanimi, type FirmaAday, type FirmaBaglami } from "./ice-alanlar.js";
import { AVANS_KESINTISI, izinAvansKontrol, izinGunuOner } from "./izin.js";
import { denetle, ekle, guncelle, type Kayit } from "./kayitlar.js";
import { kisiDurumSenkronize, kisiKaydet, kisiSenkronizePersonelden, personelGuncelle } from "./kisi.js";
import { lokasyonHariciAdHaritasi } from "./lokasyon.js";
import type {
  BordroDonemi, BordroSatiri, IceAlanOzeti, IceDenetim, IceHucre, IceKaynak, IceSablon, IceSatir, IceSecim, IceSonuc, KisiGirdi, PuantajGirdi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

const CIKIS_ODEMELERI = ["İHBAR TAZMİNATI", "YILLIK İZİN ÜCRETİ", "YILLIK İZİN ÜCRETİ (BRÜT)"];
const FM_ODEMESI = "FAZLA MESAİ";

type AylikDegisiklik = { yil: number; ay: number; firmaId?: number; personelId: number; degistir: (p: PuantajGirdi, d: BordroDonemi) => PuantajGirdi };

interface Plan extends IceSatir {
  yaz?: () => void;
  /** Puantaj değişikliği: ay bazında toplanıp puantajKaydet ile yazılır */
  aylik?: AylikDegisiklik;
  /** Satırın yazılacağı firma (Tüm firmalar modunda satırdan çözülür) */
  firmaId?: number;
}

interface CozulenSatir {
  no: number;
  /** Çözülen değerler (hucreCoz tipleri) */
  v: Record<string, string | number>;
  ham: Record<string, string>;
  /** Çözülemeyen ya da boş zorunlu alanlar */
  hatali: Map<string, { alan: AlanTanimi; mesaj: string }>;
  uyarilar: string[];
}

type Cozulmus = ReturnType<typeof coz>;

const iki = (n: number) => String(n).padStart(2, "0");
const trTarih = (t: string) => t.slice(0, 10).split("-").reverse().join(".");
const trDonem = (d: string) => `${d.slice(5, 7)}.${d.slice(0, 4)}`;
const trTutar = (k: number) =>
  `${k < 0 ? "-" : ""}${String(Math.floor(Math.abs(k) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${iki(Math.abs(k) % 100)}`;
const trSayi = (n: string | number) => String(n).replace(".", ",");
const hamMetin = (h: IceHucre | undefined) => (h === null || h === undefined ? "" : String(h));

function goster(a: AlanTanimi, v: string | number): string {
  if (a.tip === "tarih") return trTarih(String(v));
  if (a.tip === "donem") return trDonem(String(v));
  if (a.tip === "tutar") return trTutar(Number(v));
  if (a.tip === "sayi" || a.tip === "saat" || a.tip === "oran") return trSayi(v);
  if (a.tip === "evethayir") return v ? "Evet" : "Hayır";
  return String(v);
}

function uyumsuz(o: IceAlanOzeti, no: number, ham: string, hata: string) {
  o.uyumsuz++;
  if (o.ornekler.length < 3) o.ornekler.push(`satır ${no}: «${ham}» — ${hata}`);
}

/** Eşleştirme eksikleri ve hücrelerin tipe çevrilmesi. */
function coz(kaynak: IceKaynak, secim: IceSecim) {
  const tanim = turTanimi(secim.tur);
  const eslesen = tanim.alanlar.filter((a) => secim.eslesme[a.alan]);
  const genelHatalar: string[] = [];
  for (const a of tanim.alanlar) {
    if (a.zorunlu === true && !secim.eslesme[a.alan]) genelHatalar.push(`Zorunlu alan eşleştirilmedi: ${a.ad}`);
  }
  if (tanim.enAzBiri && !tanim.enAzBiri.some((x) => secim.eslesme[x])) {
    genelHatalar.push(`Şu alanlardan en az biri eşleştirilmeli: ${tanim.enAzBiri.map((x) => tanim.alanlar.find((a) => a.alan === x)!.ad).join(", ")}`);
  }
  for (const a of eslesen) {
    const e = secim.eslesme[a.alan]!;
    if ("sutun" in e) {
      if (!(e.sutun >= 0 && e.sutun < kaynak.basliklar.length)) genelHatalar.push(`${a.ad}: seçilen sütun dosyada yok`);
    } else if (bosMu(e.sabit)) genelHatalar.push(`${a.ad}: sabit değer boş`);
    else {
      const c = hucreCoz(a, e.sabit);
      if (!c.tamam) genelHatalar.push(`${a.ad} sabit değeri «${e.sabit}»: ${c.hata}`);
    }
  }
  const ozet = new Map<string, IceAlanOzeti>(eslesen.map((a) => [a.alan, { alan: a.alan, dolu: 0, bos: 0, uyumsuz: 0, ornekler: [] }]));
  const satirlar: CozulenSatir[] = kaynak.satirlar.map((s) => {
    const r: CozulenSatir = { no: s.no, v: {}, ham: {}, hatali: new Map(), uyarilar: [] };
    for (const a of eslesen) {
      const e = secim.eslesme[a.alan]!;
      const h = "sutun" in e ? s.h[e.sutun] : e.sabit;
      const o = ozet.get(a.alan)!;
      if (bosMu(h)) {
        o.bos++;
        if (a.zorunlu) r.hatali.set(a.alan, { alan: a, mesaj: `${a.ad} boş` });
        continue;
      }
      o.dolu++;
      r.ham[a.alan] = hamMetin(h);
      const c = hucreCoz(a, h!);
      if (c.tamam) {
        r.v[a.alan] = c.deger;
        if (c.uyari) r.uyarilar.push(`${a.ad}: ${c.uyari}`);
      } else {
        uyumsuz(o, s.no, hamMetin(h), c.hata);
        r.hatali.set(a.alan, { alan: a, mesaj: `${a.ad} «${hamMetin(h)}»: ${c.hata}` });
      }
    }
    return r;
  });
  return { tanim, satirlar, ozet, genelHatalar };
}

function yeniPlan(s: CozulenSatir, alanlar: AlanTanimi[]): Plan {
  const degerler: Record<string, string> = {};
  for (const a of alanlar) {
    if (a.alan in s.v) degerler[a.alan] = goster(a, s.v[a.alan]!);
    else if (s.ham[a.alan] !== undefined) degerler[a.alan] = s.ham[a.alan]!;
  }
  return {
    id: s.no, satirlar: [s.no], durum: "YENİ", tc: String(s.v.tc ?? s.ham.tc ?? ""), kisi: "", ozet: "", degerler,
    hatalar: [], uyarilar: [...s.uyarilar],
  };
}

/** Zorunlu alan hataları satırı düşürür; diğer çözülemeyenler uyarıyla atlanır. */
function alanHatalari(p: Plan, s: CozulenSatir, yeniKayit: boolean) {
  for (const { alan, mesaj } of s.hatali.values()) {
    if (alan.zorunlu === true || (alan.zorunlu === "yeni" && yeniKayit)) p.hatalar.push(mesaj);
    else p.uyarilar.push(`${mesaj} (alan atlandı)`);
  }
}

function bitir(p: Plan): Plan {
  if (p.hatalar.length) {
    p.durum = "HATA";
    p.ozet = "Aktarılmayacak";
    delete p.yaz;
    delete p.aylik;
  }
  return p;
}

function ayni(p: Plan, neden: string): Plan {
  p.durum = "AYNI";
  p.ozet = neden;
  return bitir(p);
}

function dene(p: Plan, fn: () => void) {
  try {
    fn();
  } catch (e) {
    p.hatalar.push(e instanceof Error ? e.message : String(e));
  }
}

function kisiler(vt: Veritabani, firmaId: number) {
  const kartlar = new Map<string, Kayit[]>();
  for (const p of vt.tum<Kayit>(
    "SELECT * FROM personel WHERE firma_id = :f AND tc_kimlik_no IS NOT NULL ORDER BY (isten_cikis IS NULL) DESC, ise_giris DESC",
    { f: firmaId },
  )) {
    const tc = String(p.tc_kimlik_no);
    kartlar.set(tc, [...(kartlar.get(tc) ?? []), p]);
  }
  return kartlar;
}

/** Kod ya da ad ile şube/lokasyon bulur ("1" = "01"). */
function kodAdBul(liste: Array<{ id: number; kod: string; ad: string }>, deger: string) {
  const s = sade(deger);
  const sayi = /^\d+$/.test(deger) ? Number(deger) : null;
  return liste.find((x) => sade(x.kod) === s) ?? liste.find((x) => sade(x.ad) === s || sade(`${x.kod} ${x.ad}`) === s)
    ?? (sayi === null ? undefined : liste.find((x) => /^\d+$/.test(x.kod) && Number(x.kod) === sayi));
}

/* ---------------- SGK İşyeri, Çalışma Lokasyonu, Kişi Kartları ---------------- */

function kodluTabloPlani(
  vt: Veritabani,
  firmaId: number,
  tablo: "sube" | "lokasyon",
  secim: IceSecim,
  c: Cozulmus,
): Plan[] {
  const mevcutlar = new Map<string, Kayit>();
  const sorgu = tablo === "lokasyon" ? "SELECT * FROM lokasyon" : `SELECT * FROM ${tablo} WHERE firma_id = :f`;
  const kayitlar = tablo === "lokasyon" ? vt.tum<Kayit>(sorgu) : vt.tum<Kayit>(sorgu, { f: firmaId });
  for (const r of kayitlar) {
    mevcutlar.set(sade(String(r.kod ?? "")), r);
  }
  const gorulen = new Map<string, number>();
  const alanAdi = (kolon: string) => c.tanim.alanlar.find((a) => a.alan === kolon)?.ad ?? kolon;

  return c.satirlar.map((s) => {
    const p = yeniPlan(s, c.tanim.alanlar);
    const kod = s.v.kod === undefined ? "" : String(s.v.kod).trim();
    p.tc = kod || String(s.ham.kod ?? "");
    const anahtar = kod ? sade(kod) : "";
    const m = anahtar ? mevcutlar.get(anahtar) : undefined;
    alanHatalari(p, s, !m);
    if (!kod) return bitir(p);

    if (gorulen.has(anahtar)) p.hatalar.push(`Bu kod dosyada satır ${gorulen.get(anahtar)} ile tekrarlanıyor`);
    else gorulen.set(anahtar, s.no);

    const kayit: Kayit = {};
    for (const [alan, v] of Object.entries(s.v)) kayit[alan] = alan === "kod" ? kod : v;
    if (!m) {
      for (const a of c.tanim.alanlar) {
        if (a.zorunlu === "yeni" && !(a.alan in s.v) && !s.hatali.has(a.alan)) p.hatalar.push(`${a.ad} gerekli (yeni kayıt)`);
      }
      if (tablo === "sube" && kayit.isveren_istisna_orani === undefined) kayit.isveren_istisna_orani = "0.02";
      p.kisi = String(kayit.ad ?? "");
      p.ozet = tablo === "sube" ? "Yeni SGK işyeri" : "Yeni çalışma lokasyonu";
      p.yaz = () => void ekle(vt, tablo, { ...kayit, firma_id: firmaId });
      return bitir(p);
    }

    p.kisi = String(kayit.ad ?? m.ad ?? "");
    const fark: Kayit = Object.fromEntries(Object.entries(kayit).filter(([k, v]) => (m[k] ?? null) !== (v ?? null)));
    const adlar = Object.keys(fark).map(alanAdi);
    if (!adlar.length) return ayni(p, "Değişiklik yok");
    if (!secim.guncelle) return ayni(p, `Var olan kayıt güncellenmiyor (fark: ${adlar.join(", ")})`);
    p.durum = "GÜNCELLE";
    p.ozet = `Değişecek: ${adlar.join(", ")}`;
    p.yaz = () => guncelle(vt, tablo, Number(m.id), fark);
    return bitir(p);
  });
}

function kisiKartiPlani(vt: Veritabani, secim: IceSecim, c: Cozulmus): Plan[] {
  const mevcutlar = new Map(vt.tum<Kayit>("SELECT * FROM kisi").map((k) => [String(k.tc_kimlik_no), k]));
  const gorulen = new Map<string, number>();
  const alanAdi = (kolon: string) => c.tanim.alanlar.find((a) => (kolon === "tc_kimlik_no" ? "tc" : a.alan) === kolon)?.ad ?? kolon;

  return c.satirlar.map((s) => {
    const p = yeniPlan(s, c.tanim.alanlar);
    const tc = s.v.tc === undefined ? null : String(s.v.tc);
    const m = tc ? mevcutlar.get(tc) : undefined;
    alanHatalari(p, s, !m);
    if (!tc) return bitir(p);

    if (gorulen.has(tc)) p.hatalar.push(`Bu TC dosyada satır ${gorulen.get(tc)} ile tekrarlanıyor`);
    else gorulen.set(tc, s.no);

    const kayit: Kayit = {};
    for (const [alan, v] of Object.entries(s.v)) {
      kayit[alan === "tc" ? "tc_kimlik_no" : alan] = v;
    }
    if (!m) {
      for (const a of c.tanim.alanlar) {
        if (a.zorunlu === "yeni" && !(a.alan in s.v) && !s.hatali.has(a.alan)) p.hatalar.push(`${a.ad} gerekli (yeni kayıt)`);
      }
    }
    const son: Kayit = { ...(m ?? {}), ...kayit };
    if (Number(son.cocuk_0_6_sayisi ?? 0) > Number(son.cocuk_sayisi ?? 0)) {
      p.hatalar.push("0–6 yaş çocuk sayısı toplam çocuk sayısını aşamaz");
    }

    if (!m) {
      p.kisi = `${s.v.ad ?? ""} ${s.v.soyad ?? ""}`.trim();
      p.ozet = "Yeni kişi kartı";
      p.yaz = () => void kisiKaydet(vt, kayit as Partial<KisiGirdi>);
      return bitir(p);
    }

    p.kisi = `${String(m.ad)} ${String(m.soyad)}`;
    if (kayit.durum === "PASİF" && m.durum === "AKTİF") {
      delete kayit.durum;
      p.uyarilar.push("Kişinin aktif çalışması olduğu için durumu AKTİF olarak korundu");
    }
    const fark: Kayit = Object.fromEntries(Object.entries(kayit).filter(([k, v]) => (m[k] ?? null) !== (v ?? null)));
    const adlar = Object.keys(fark).map(alanAdi);
    if (!adlar.length) return ayni(p, "Değişiklik yok");
    if (!secim.guncelle) return ayni(p, `Var olan kişi kartı güncellenmiyor (fark: ${adlar.join(", ")})`);
    p.durum = "GÜNCELLE";
    p.ozet = `Değişecek: ${adlar.join(", ")}`;
    p.yaz = () => void kisiKaydet(vt, fark as Partial<KisiGirdi>, Number(m.id));
    return bitir(p);
  });
}

/* ---------------- Personel ---------------- */

const KOLON: Record<string, string> = {
  tc: "tc_kimlik_no", ucret: "ucret_kurus", sube: "sube_id", lokasyon: "lokasyon_id", aktarim_devir: "aktarim_devir_kurus",
  aktarim_au_devir: "aktarim_au_devir_kurus", ise_giris_devir: "ise_giris_devir_kurus", ise_giris_au_devir: "ise_giris_au_devir_kurus",
};

function asgariUcretAta(s: CozulenSatir, p: Plan) {
  // Uyumsuz hücreyi boş sanıp kendiliğinden ücret üretme.
  if (s.ham.ucret !== undefined || !s.v.ise_giris) return;
  const donem = String(s.v.ise_giris).slice(0, 7);
  dene(p, () => {
    const yil = Number(donem.slice(0, 4));
    const ay = Number(donem.slice(5));
    const set = parametre(yil, ay);
    if (!set.baslangic.startsWith(`${yil}-`)) throw new Error(`${yil} asgari ücreti henüz tanımlanmamış. Ücreti girin.`);
    if (s.v.ucret_tipi === "DİĞER") {
      throw new Error("Asgari ücret için Ücret tipi alanını kontrol edin veya ücret girin.");
    }
    if (["tahakkuk_sekli", "ucret_sekli", "ucret_tipi"].some(a => s.hatali.has(a))) {
      throw new Error("Asgari ücret uygulanmadan önce hatalı ücret alanlarını düzeltin.");
    }
    const gunluk = s.v.ucret_sekli === "GÜNLÜK";
    // 2026'dan itibaren aylık kart önerisi, standart net ücretin tam TL'ye yuvarlanmış halidir.
    // Excel'de açıkça seçilen net/brüt türü ile önceki yılların ve günlük kartların varsayılanı korunur.
    const net = s.v.tahakkuk_sekli === "NET" || (!s.v.tahakkuk_sekli && !gunluk && yil >= 2026);
    const aylik = net ? hesapla({ yil, ay, ucret: set.asgariBrut, tahakkukSekli: "BRÜT" }, set).netOdenecek : set.asgariBrut;
    const tutar = kurusa(gunluk ? aylik.div(30) : net && yil >= 2026 ? aylik.toDecimalPlaces(0, Decimal.ROUND_HALF_UP) : aylik);
    const alanlar = { tahakkuk_sekli: net ? "NET" : "BRÜT", ucret_tipi: "ASGARİ", ucret_sekli: gunluk ? "GÜNLÜK" : "AYLIK" };
    s.hatali.delete("ucret");
    Object.assign(s.v, alanlar, { ucret: tutar });
    Object.assign(p.degerler, alanlar, { ucret: trTutar(tutar) });
    p.asgariUygulandi = true;
  });
}

function personelPlani(vt: Veritabani, firmaId: number, secim: IceSecim, c: Cozulmus): Plan[] {
  const mevcutlar = kisiler(vt, firmaId);
  const mevcutIdMap = new Map<number, Kayit>();
  for (const r of vt.tum<Kayit>("SELECT * FROM personel WHERE firma_id = :f", { f: firmaId })) {
    mevcutIdMap.set(Number(r.id), r);
  }
  const subeler = vt.tum<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM sube WHERE firma_id = :f", { f: firmaId });
  const lokasyonlar = vt.tum<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM lokasyon ORDER BY id");
  const hariciLok = secim.lokasyonKaynakId ? lokasyonHariciAdHaritasi(vt, secim.lokasyonKaynakId) : null;
  const gorulen = new Map<string, number>();
  const tekrarlar = new Map<string, number>();
  for (const s of c.satirlar) {
    const tc = String(s.v.tc);
    tekrarlar.set(tc, (tekrarlar.get(tc) ?? 0) + 1);
  }
  const alanAdi = (kolon: string) => c.tanim.alanlar.find((a) => (KOLON[a.alan] ?? a.alan) === kolon)?.ad ?? kolon;

  return c.satirlar.map((s) => {
    // Şube / lokasyon metni -> id
    for (const [alan, liste, ne] of [["sube", subeler, "şube"], ["lokasyon", lokasyonlar, "lokasyon"]] as const) {
      if (!(alan in s.v)) continue;
      const degerStr = String(s.v[alan]);
      const bulunan = (alan === "lokasyon" && hariciLok ? hariciLok.get(sade(degerStr)) : undefined)
        ?? kodAdBul(liste, degerStr);
      if (bulunan) {
        s.v[alan] = bulunan.id;
        s.ham[alan] = `${bulunan.kod} ${bulunan.ad}`;
      } else {
        const a = c.tanim.alanlar.find((x) => x.alan === alan)!;
        const hata = alan === "lokasyon"
          ? (hariciLok
            ? "seçilen lokasyon eşleştirme sütununda bulunamadı (Parametreler > Lokasyon Tanım Eşleştirme)"
            : "sistemde böyle bir lokasyon yok (Parametreler > Lokasyon Tanımları'ndan açın)")
          : `firmada böyle bir ${ne} yok (önce Firmalar ekranında açın)`;
        uyumsuz(c.ozet.get(alan)!, s.no, degerStr, hata);
        s.hatali.set(alan, { alan: a, mesaj: `${a.ad} «${degerStr}»: ${hata}` });
        delete s.v[alan];
      }
    }
    const p = yeniPlan(s, c.tanim.alanlar.filter((a) => a.alan !== "sube" && a.alan !== "lokasyon"));
    for (const alan of ["sube", "lokasyon"]) if (s.ham[alan] !== undefined) p.degerler[alan] = s.ham[alan]!;
    const tc = s.v.tc === undefined ? null : String(s.v.tc);
    const kartId = s.v.kart_id == null ? null : Number(s.v.kart_id);
    const kartlar = tc ? mevcutlar.get(tc) ?? [] : [];
    const coklu = kartId === null && kartlar.filter(k => !k.isten_cikis).length > 1;
    const tekrarlanan = kartId === null && (tekrarlar.get(String(tc)) ?? 0) > 1;
    const m = kartId !== null ? mevcutIdMap.get(kartId) : (coklu || tekrarlanan ? kartlar.find(k => k.sube_id === s.v.sube) : kartlar[0]);
    if (kartId !== null && !m) p.hatalar.push(`Kart ID ${kartId} bu firmada bulunamadı`);
    if (coklu && !s.v.sube) p.hatalar.push("Aynı kişi birden fazla şubede çalışıyor. Şube belirtin.");
    const yeniden = !!(m?.isten_cikis && s.v.ise_giris && String(s.v.ise_giris) > String(m.isten_cikis));
    if (!m && secim.bosUcreteAsgari) asgariUcretAta(s, p);
    if (m && s.ham.ucret === undefined) {
      s.hatali.delete("ucret");
      if (yeniden) p.degerler.ucret = trTutar(Number(m.ucret_kurus));
    }
    if (m?.isten_cikis && s.ham.ise_giris !== undefined) {
      for (const alan of ["ise_giris", "sube", "isten_cikis", "ucret"]) {
        const hata = s.hatali.get(alan);
        if (hata && s.ham[alan] !== undefined) {
          p.hatalar.push(hata.mesaj);
          s.hatali.delete(alan);
        }
      }
    }
    alanHatalari(p, s, !m);
    if (!tc && kartId === null) return bitir(p);
    const anahtar = kartId !== null ? `id:${kartId}` : tc + ":" + (s.v.sube ?? "");
    if (tekrarlanan && (!s.v.sube || gorulen.has(tc + ":"))) p.hatalar.push("Bu TC tekrarlanıyor. Her satırda geçerli bir şube belirtin.");
    if (gorulen.has(anahtar)) p.hatalar.push(kartId !== null ? `Bu Kart ID (${kartId}) dosyada satır ${gorulen.get(anahtar)} ile tekrarlanıyor` : `Bu TC aynı şubede satır ${gorulen.get(anahtar)} ile tekrarlanıyor`);
    else gorulen.set(anahtar, s.no);

    const kayit: Kayit = {};
    for (const [alan, v] of Object.entries(s.v)) kayit[KOLON[alan] ?? alan] = alan === "engelli_derece" ? Number(v) : v;
    delete kayit.kart_id;
    if (yeniden && kayit.ucret_kurus == null) {
      // Eski tutar yeni birimle (ör. aylıktan günlüğe) yorumlanmasın.
      for (const alan of ["tahakkuk_sekli", "ucret_sekli", "ucret_tipi"]) {
        if (kayit[alan] != null && kayit[alan] !== m?.[alan]) {
          p.hatalar.push(`${alanAdi(alan)} değişiyorsa yeni ücreti de girin`);
        }
        p.degerler[alan] = String(m?.[alan] ?? "");
      }
    }
    if (!m) {
      for (const a of c.tanim.alanlar) {
        if (a.zorunlu === "yeni" && !(a.alan in s.v) && !s.hatali.has(a.alan)) p.hatalar.push(`${a.ad} gerekli (yeni kayıt)`);
      }
    }
    // Önceki çıkış ve devirler arşivlenecek. Karşılaştırmayı yeni dönemin ilk haliyle yap.
    const temel: Kayit = yeniden ? { ...m, ise_giris: String(kayit.ise_giris), isten_cikis: null, cikis_nedeni: null,
      ise_giris_devir_kurus: 0, ise_giris_au_devir_kurus: 0 } : m ?? {};
    const son: Kayit = { grup: "NORMAL", ...temel, ...kayit };
    if (son.engelli_derece != null && son.grup === "NORMAL" && !("grup" in kayit)) {
      kayit.grup = son.grup = "ENGELLİ";
      p.uyarilar.push("Engelli derecesi var; grup ENGELLİ yapılacak");
    }
    if (son.grup === "ENGELLİ" && son.engelli_derece == null) p.hatalar.push("ENGELLİ grubunda engelli derecesi gerekli");
    if (son.isten_cikis && son.ise_giris && String(son.isten_cikis) < String(son.ise_giris)) p.hatalar.push("Çıkış tarihi işe girişten önce olamaz");
    if (son.cikis_nedeni && !son.isten_cikis) p.hatalar.push("Çıkış nedeni var, çıkış tarihi yok");
    if (Number(son.cocuk_0_6_sayisi ?? 0) > Number(son.cocuk_sayisi ?? 0)) p.hatalar.push("0–6 yaş çocuk sayısı toplam çocuk sayısını aşamaz");
    if ("yillik_izin_devir_gun" in kayit && !son.yillik_izin_devir_tarihi) p.hatalar.push("Yıllık izin kalan günü için bakiye tarihi gerekli");
    if (("aktarim_devir_kurus" in kayit || "aktarim_au_devir_kurus" in kayit) && !son.aktarim_donemi) {
      p.uyarilar.push("Devir başlangıç ayı yok; devreden matrahlar kullanılmaz");
    }

    if (!m) {
      p.kisi = `${s.v.ad ?? ""} ${s.v.soyad ?? ""}`.trim();
      p.ozet = p.asgariUygulandi
        ? `Yeni kart · ${kayit.ucret_sekli === "GÜNLÜK" ? "Günlük" : "Aylık"} ${kayit.tahakkuk_sekli === "NET" ? "net" : "brüt"} ${p.degerler.ucret} TL`
        : "Yeni personel kartı";
      p.yaz = () => {
        const id = ekle(vt, "personel", { ...kayit, firma_id: firmaId });
        kisiSenkronizePersonelden(vt, id, "AKTARIM");
      };
      return bitir(p);
    }
    p.kisi = `${String(m.ad)} ${String(m.soyad)}`;
    const fark: Kayit = Object.fromEntries(Object.entries(kayit).filter(([k, v]) => (temel[k] ?? null) !== (v ?? null)));
    if (yeniden) {
      if (!secim.guncelle) return ayni(p, "Yeniden işe giriş için var olan kayıtları güncellemeyi açın");
      const id = Number(m.id);
      const giris = String(kayit.ise_giris);
      p.durum = "YENİDEN İŞE GİRİŞ";
      p.ozet = `Çıkış ${trTarih(String(m.isten_cikis))} → giriş ${trTarih(giris)}`
        + (kayit.ucret_kurus == null ? " · Ücret korunur" : "")
        + (Object.keys(fark).length ? ` · ${Object.keys(fark).map(alanAdi).join(", ")}` : "");
      p.yaz = () => {
        if (m.kisi_id == null) kisiSenkronizePersonelden(vt, id, "AKTARIM");
        yenidenIseGiris(vt, id, giris);
        if (Object.keys(fark).length) personelGuncelle(vt, id, fark, "AKTARIM");
        const kart = vt.tek<{ kisi_id: number; sube_id: number; lokasyon_id: number | null; ucret_kurus: number }>(
          "SELECT kisi_id, sube_id, lokasyon_id, ucret_kurus FROM personel WHERE id=:id", { id })!;
        kisiDurumSenkronize(vt, kart.kisi_id);
        ekle(vt, "personel_gecmis", { personel_id: id, tarih: giris, tur: "GİRİŞ", sube_id: kart.sube_id,
          lokasyon_id: kart.lokasyon_id, ucret_kurus: kart.ucret_kurus, kaynak: "AKTARIM",
          aciklama: "Excel aktarımıyla yeniden işe giriş", kullanici: vt.kullanici });
      };
      return bitir(p);
    }
    if ("ise_giris" in fark) {
      if (m.isten_cikis && !kayit.isten_cikis) {
        p.hatalar.push(`Yeni işe giriş, önceki çıkış tarihinden (${trTarih(String(m.isten_cikis))}) sonra olmalı`);
      } else {
        const onceki = vt.tek<{ c: string | null }>("SELECT max(isten_cikis) c FROM istihdam_gecmisi WHERE personel_id = :p", { p: Number(m.id) })?.c;
        if (onceki && String(fark.ise_giris) <= onceki) p.hatalar.push(`İşe giriş, önceki çalışma döneminin bitişinden (${trTarih(onceki)}) sonra olmalı`);
        else p.uyarilar.push(`İşe giriş tarihi değişiyor (${trTarih(String(m.ise_giris))} → ${trTarih(String(fark.ise_giris))})`);
      }
    }
    const adlar = Object.keys(fark).map(alanAdi);
    if (!adlar.length) return ayni(p, "Değişiklik yok");
    if (!secim.guncelle) return ayni(p, `Var olan kart güncellenmiyor (fark: ${adlar.join(", ")})`);
    p.durum = "GÜNCELLE";
    p.ozet = `Değişecek: ${adlar.join(", ")}`;
    p.yaz = () => {
      personelGuncelle(vt, Number(m.id), fark, "AKTARIM");
      if (m.kisi_id == null) kisiSenkronizePersonelden(vt, Number(m.id), "AKTARIM");
    };
    return bitir(p);
  });
}

/* ---------------- İzin, avans, icra ---------------- */

interface Kisi { id: number; ad: string; soyad: string; ise_giris: string; isten_cikis: string | null }

/** TC ile firmadaki personeli bulan ortak başlangıç. Aynı kişinin birden fazla aktif kaydı varsa "sube" (SGK lokasyon) sütunu kaydı seçer. */
function kisiPlani(
  s: CozulenSatir, alanlar: AlanTanimi[], mevcutlar: Map<string, Kayit[]>,
  subeler: Array<{ id: number; kod: string; ad: string }> = [],
): { p: Plan; k: Kisi | null } {
  const p = yeniPlan(s, alanlar);
  alanHatalari(p, s, true);
  if (s.v.tc === undefined) return { p, k: null };
  const kartlar = mevcutlar.get(String(s.v.tc)) ?? [];
  const aktifler = kartlar.filter((x) => !x.isten_cikis);
  const subeMetni = s.v.sube === undefined || s.v.sube === "" ? null : String(s.v.sube);
  const sube = subeMetni ? kodAdBul(subeler, subeMetni) : undefined;
  let k: Kisi | undefined;
  if (aktifler.length > 1) {
    if (!subeMetni) {
      p.hatalar.push("Birden fazla şubede aktif kayıt var. Satırda SGK lokasyon (şube) belirtin.");
      return { p, k: null };
    }
    const secilen = sube ? aktifler.filter((x) => x.sube_id === sube.id) : [];
    if (secilen.length !== 1) {
      p.hatalar.push(sube
        ? `Bu TC'nin «${sube.kod} ${sube.ad}» şubesinde ${secilen.length ? "birden fazla" : "aktif"} kaydı yok`
        : `SGK lokasyon «${subeMetni}» firmada bulunamadı`);
      return { p, k: null };
    }
    k = secilen[0] as unknown as Kisi;
  } else {
    k = (sube ? kartlar.find((x) => x.sube_id === sube.id) ?? kartlar[0] : kartlar[0]) as unknown as Kisi | undefined;
  }
  if (!k) {
    p.hatalar.push("Bu TC ile firmada personel yok (önce personeli aktarın)");
    return { p, k: null };
  }
  p.kisi = `${k.ad} ${k.soyad}`;
  return { p, k };
}

function izinPlani(vt: Veritabani, firmaId: number, c: Cozulmus): Plan[] {
  const mevcutlar = kisiler(vt, firmaId);
  const subeler = vt.tum<{ id: number; kod: string; ad: string }>("SELECT id, kod, ad FROM sube WHERE firma_id = :f", { f: firmaId });
  const dosyadaki: Array<{ personel_id: number; tur: string; baslangic: string; bitis: string; no: number }> = [];
  return c.satirlar.map((s) => {
    const { p, k } = kisiPlani(s, c.tanim.alanlar, mevcutlar, subeler);
    if (!k || p.hatalar.length) return bitir(p);
    if (s.v.tur === "ALACAK") {
      p.hatalar.push("Alacak izin yalnız sunucu sürümünde kaydedilir");
      return bitir(p);
    }
    if (s.v.kullanim === "ÖDEME") {
      p.hatalar.push("Yıllık izin ödemesi yalnız sunucu sürümünde kaydedilir");
      return bitir(p);
    }
    if (s.v.baslangic === undefined || s.v.bitis === undefined) {
      p.hatalar.push("Başlangıç ve bitiş tarihi gerekli");
      return bitir(p);
    }
    if (s.v.isbasi !== undefined) p.uyarilar.push("İşbaşı tarihi yalnız sunucu sürümünde kaydedilir");
    const tur = String(s.v.tur);
    const baslangic = String(s.v.baslangic);
    const bitis = String(s.v.bitis);
    if (bitis < baslangic) {
      p.hatalar.push("Bitiş tarihi başlangıçtan önce olamaz");
      return bitir(p);
    }
    const kayit = {
      personel_id: k.id, tur, baslangic, bitis, gun: s.v.gun === undefined ? izinGunuOner(tur, baslangic, bitis) : Number(s.v.gun),
      aciklama: s.v.aciklama === undefined ? null : String(s.v.aciklama),
    };
    p.degerler.gun = trSayi(kayit.gun);
    if (vt.tek("SELECT 1 FROM izin WHERE personel_id = :p AND tur = :t AND baslangic = :b AND bitis = :s",
      { p: k.id, t: tur, b: baslangic, s: bitis })) return ayni(p, "Bu izin zaten kayıtlı");
    const cakisan = dosyadaki.find((x) => x.personel_id === k.id && x.baslangic <= bitis && x.bitis >= baslangic);
    if (cakisan) {
      if (cakisan.tur === tur && cakisan.baslangic === baslangic && cakisan.bitis === bitis) return ayni(p, `Satır ${cakisan.no} ile aynı`);
      p.hatalar.push(`Dosyadaki satır ${cakisan.no} ile tarih çakışıyor`);
    }
    dene(p, () => izinAvansKontrol(vt, "izin", firmaId, kayit));
    if (baslangic < k.ise_giris || (k.isten_cikis && bitis > k.isten_cikis)) p.uyarilar.push("İzin çalışma dönemi dışına taşıyor");
    const takvim = (Date.parse(bitis) - Date.parse(baslangic)) / 86_400_000 + 1;
    if (kayit.gun > takvim) p.uyarilar.push(`Gün sayısı (${trSayi(kayit.gun)}) tarih aralığından (${takvim}) fazla`);
    if (!p.hatalar.length) dosyadaki.push({ ...kayit, no: s.no });
    p.ozet = `Yeni izin: ${tur}, ${trSayi(kayit.gun)} gün`;
    p.yaz = () => void ekle(vt, "izin", kayit);
    return bitir(p);
  });
}

function avansPlani(vt: Veritabani, firmaId: number, c: Cozulmus): Plan[] {
  const mevcutlar = kisiler(vt, firmaId);
  const gorulen = new Map<string, number>();
  return c.satirlar.map((s) => {
    const { p, k } = kisiPlani(s, c.tanim.alanlar, mevcutlar);
    if (!k || p.hatalar.length) return bitir(p);
    const kayit = {
      personel_id: k.id, tarih: String(s.v.tarih), tutar_kurus: Number(s.v.tutar),
      kesinti_donemi: String(s.v.kesinti_donemi ?? String(s.v.tarih).slice(0, 7)),
      aciklama: s.v.aciklama === undefined ? null : String(s.v.aciklama),
    };
    p.degerler.kesinti_donemi = trDonem(kayit.kesinti_donemi);
    if (kayit.tutar_kurus <= 0) p.hatalar.push("Tutar sıfırdan büyük olmalı");
    if (vt.tek("SELECT 1 FROM avans WHERE personel_id = :p AND tarih = :t AND tutar_kurus = :u AND kesinti_donemi = :d",
      { p: k.id, t: kayit.tarih, u: kayit.tutar_kurus, d: kayit.kesinti_donemi })) return ayni(p, "Bu avans zaten kayıtlı");
    const anahtar = [k.id, kayit.tarih, kayit.tutar_kurus, kayit.kesinti_donemi].join("|");
    if (gorulen.has(anahtar)) return ayni(p, `Satır ${gorulen.get(anahtar)} ile aynı; bir kez alınır`);
    dene(p, () => izinAvansKontrol(vt, "avans", firmaId, kayit));
    if (!p.hatalar.length) gorulen.set(anahtar, s.no);
    p.ozet = `Yeni avans: ${trTutar(kayit.tutar_kurus)} TL, kesinti ${trDonem(kayit.kesinti_donemi)}`;
    p.yaz = () => void ekle(vt, "avans", kayit);
    return bitir(p);
  });
}

const ICRA_KOLONLARI = [
  ["bitis", "bitis"], ["toplam_borc", "toplam_borc_kurus"], ["aylik_tutar", "aylik_tutar_kurus"], ["oran", "oran"], ["sira", "sira"],
  ["icra_dairesi", "icra_dairesi"], ["dosya_no", "dosya_no"], ["alacakli", "alacakli"], ["aciklama", "aciklama"],
] as const;

function icraPlani(vt: Veritabani, firmaId: number, c: Cozulmus): Plan[] {
  const mevcutlar = kisiler(vt, firmaId);
  const gorulen = new Map<string, number>();
  return c.satirlar.map((s) => {
    const { p, k } = kisiPlani(s, c.tanim.alanlar, mevcutlar);
    if (!k || p.hatalar.length) return bitir(p);
    const kayit: Kayit = { personel_id: k.id, tur: String(s.v.tur), baslangic: String(s.v.baslangic) };
    for (const [alan, kolon] of ICRA_KOLONLARI) if (s.v[alan] !== undefined) kayit[kolon] = s.v[alan]!;
    const anahtar = { p: k.id, t: String(kayit.tur), b: String(kayit.baslangic), n: String(kayit.dosya_no ?? ""), u: Number(kayit.toplam_borc_kurus ?? -1) };
    if (vt.tek(`SELECT 1 FROM icra_dosyasi WHERE personel_id = :p AND tur = :t AND baslangic = :b AND ifnull(dosya_no, '') = :n
                AND ifnull(toplam_borc_kurus, -1) = :u`, anahtar)) return ayni(p, "Bu dosya zaten kayıtlı");
    const metin = Object.values(anahtar).join("|");
    if (gorulen.has(metin)) return ayni(p, `Satır ${gorulen.get(metin)} ile aynı; bir kez alınır`);
    dene(p, () => icraDosyasiKontrol(vt, kayit));
    if (!p.hatalar.length) gorulen.set(metin, s.no);
    p.ozet = `Yeni ${kayit.tur === "NAFAKA" ? "nafaka" : "icra"} dosyası`;
    p.yaz = () => void ekle(vt, "icra_dosyasi", kayit);
    return bitir(p);
  });
}

/* ---------------- Puantaj / mesai ve ek ödeme / kesinti ---------------- */

/** Bir ödeme/kesinti tutarını elle girilmiş sayarak puantaja yazar. */
function kalemYaz(p: PuantajGirdi, d: BordroDonemi, tur: "o" | "k", ad: string, kurus: number): PuantajGirdi {
  const yeni: PuantajGirdi = { ...p, odemeler: { ...p.odemeler }, kesintiler: { ...p.kesintiler } };
  const hedef = tur === "o" ? yeni.odemeler : yeni.kesintiler;
  if (kurus) hedef[ad] = kurus;
  else delete hedef[ad];
  if (d.tekrarKalemleri.includes(`${tur}:${ad}`)) yeni.elleTekrar = [...new Set([...(yeni.elleTekrar ?? []), `${tur}:${ad}`])];
  if (ad === AVANS_KESINTISI) yeni.avansElle = true;
  if (ad === BES_KESINTISI) yeni.besElle = true;
  if (ad === HACIZ_KESINTISI || ad === NAFAKA_KESINTISI) yeni.icraElle = true;
  if (CIKIS_ODEMELERI.includes(ad)) yeni.cikisElle = true;
  return yeni;
}

type Degistir = AylikDegisiklik["degistir"];
interface AylikIs { p: Plan; grup: CozulenSatir[]; d: BordroDonemi; satir: BordroSatiri | undefined; degisiklikler: Degistir[]; notlar: string[] }

const toplam = (grup: CozulenSatir[], alan: string) => {
  const v = grup.filter((s) => s.v[alan] !== undefined).map((s) => Number(s.v[alan]));
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100 : undefined;
};

function kalemIsle(c: Cozulmus, { p, grup, d, satir, degisiklikler, notlar }: AylikIs) {
  const ad = String(grup[0]!.v.kalem);
  const odeme = d.odemeTanimlari.find((x) => sade(x) === sade(ad));
  const resmi = odeme ?? d.kesintiTanimlari.find((x) => sade(x) === sade(ad));
  if (!resmi) {
    const hata = "Tanımlar ekranında bu adla ödeme ya da kesinti yok";
    for (const s of grup) uyumsuz(c.ozet.get("kalem")!, s.no, ad, hata);
    p.hatalar.push(`«${ad}»: ${hata}`);
    return;
  }
  const kurus = toplam(grup, "tutar")!;
  const t = odeme ? "o" : "k";
  const eski = (odeme ? satir?.puantaj.odemeler : satir?.puantaj.kesintiler)?.[resmi] ?? 0;
  p.degerler.kalem = `${resmi} (${odeme ? "ödeme" : "kesinti"})`;
  p.degerler.tutar = trTutar(kurus);
  if (kurus !== eski) {
    notlar.push(`${resmi}: ${trTutar(eski)} → ${trTutar(kurus)}`);
    degisiklikler.push((x, dd) => kalemYaz(x, dd, t, resmi, kurus));
  }
}

function puantajIsle(c: Cozulmus, { p, grup, d, satir, degisiklikler, notlar }: AylikIs) {
  const gunler = [...new Set(grup.filter((s) => s.v.prim_gunu !== undefined).map((s) => Number(s.v.prim_gunu)))];
  if (gunler.length > 1) p.hatalar.push(`Aynı ay için farklı prim günleri: ${gunler.join(", ")}`);
  const gun = gunler[0];
  if (gun !== undefined) {
    p.degerler.prim_gunu = String(gun);
    if (gun > 30) p.hatalar.push("Prim günü 0–30 arası olmalı");
    else if (satir && gun !== satir.puantaj.primGunu) {
      notlar.push(`gün ${satir.puantaj.primGunu} → ${gun}`);
      degisiklikler.push((x) => ({ ...x, primGunu: gun, primGunuElle: true }));
    }
  }
  for (const [alan, kolon, ad] of [["fm1_saat", "fm1Saat", "FM1"], ["fm2_saat", "fm2Saat", "FM2"]] as const) {
    const saat = toplam(grup, alan);
    if (saat === undefined) continue;
    p.degerler[alan] = trSayi(saat);
    const eski = Number(satir?.puantaj[kolon] || 0);
    if (satir && saat !== eski) {
      notlar.push(`${ad} ${trSayi(eski)} → ${trSayi(saat)} saat`);
      degisiklikler.push((x) => ({ ...x, [kolon]: String(saat) }));
    }
  }
  const fm = toplam(grup, "fm_tutar");
  if (fm !== undefined) {
    p.degerler.fm_tutar = trTutar(fm);
    const eski = satir?.puantaj.odemeler[FM_ODEMESI] ?? 0;
    if (!d.odemeTanimlari.includes(FM_ODEMESI)) p.hatalar.push(`"${FM_ODEMESI}" ödeme tanımı yok`);
    else if (satir && fm !== eski) {
      notlar.push(`mesai tutarı ${trTutar(eski)} → ${trTutar(fm)}`);
      degisiklikler.push((x, dd) => kalemYaz(x, dd, "o", FM_ODEMESI, fm));
    }
  }
  if (!c.tanim.enAzBiri!.some((a) => p.degerler[a] !== undefined)) p.hatalar.push("Satırda aktarılacak değer yok");
}

function aylikPlan(vt: Veritabani, firmaId: number, tur: "puantaj" | "kalem", c: Cozulmus): Plan[] {
  const mevcutlar = kisiler(vt, firmaId);
  const donemler = new Map<string, BordroDonemi>();
  const donemGetir = (d: string) => {
    let v = donemler.get(d);
    if (!v) donemler.set(d, (v = bordroGetir(vt, firmaId, Number(d.slice(0, 4)), Number(d.slice(5, 7)))));
    return v;
  };
  const sonuc: Plan[] = [];
  const gruplar = new Map<string, CozulenSatir[]>();
  for (const s of c.satirlar) {
    if ([...s.hatali.values()].some((h) => h.alan.zorunlu === true)) {
      sonuc.push(bitir(kisiPlani(s, c.tanim.alanlar, mevcutlar).p));
      continue;
    }
    const anahtar = [s.v.tc, s.v.donem, tur === "kalem" ? sade(String(s.v.kalem)) : ""].join("|");
    const g = gruplar.get(anahtar);
    if (g) g.push(s);
    else gruplar.set(anahtar, [s]);
  }
  for (const grup of gruplar.values()) {
    const ilk = grup[0]!;
    const { p, k } = kisiPlani(ilk, c.tanim.alanlar, mevcutlar);
    p.satirlar = grup.map((s) => s.no);
    for (const s of grup.slice(1)) {
      p.uyarilar.push(...s.uyarilar);
      alanHatalari(p, s, true);
    }
    if (grup.length > 1) p.uyarilar.push(`${grup.length} satır toplandı (${p.satirlar.join(", ")})`);
    sonuc.push(p);
    if (!k) {
      bitir(p);
      continue;
    }
    const donem = String(ilk.v.donem);
    const d = donemGetir(donem);
    const satir = d.satirlar.find((x) => x.personelId === k.id && x.istihdamId === null);
    if (d.durum === "KİLİTLİ") p.hatalar.push(`${trDonem(donem)} bordrosu kilitli`);
    else if (!satir) p.hatalar.push(`Personel ${trDonem(donem)} bordrosunda yok (işe giriş / çıkış tarihine bakın)`);
    if (satir && d.satirlar.filter((x) => x.personelId === k.id).length > 1) p.uyarilar.push("Ayda iki çalışma dönemi var; son döneme yazılır");

    const is: AylikIs = { p, grup, d, satir, degisiklikler: [], notlar: [] };
    if (tur === "kalem") kalemIsle(c, is);
    else puantajIsle(c, is);
    if (!is.degisiklikler.length) {
      p.durum = "AYNI";
      p.ozet = "Bordrodaki değerle aynı";
    } else {
      p.durum = "GÜNCELLE";
      p.ozet = `${trDonem(donem)}: ${is.notlar.join(", ")}`;
      p.aylik = { yil: d.yil, ay: d.ay, personelId: k.id, degistir: (x, dd) => is.degisiklikler.reduce((a, f) => f(a, dd), x) };
    }
    bitir(p);
  }
  return sonuc.sort((a, b) => a.id - b.id);
}

/* ---------------- Satırdan firma çözümü (Tüm firmalar) ---------------- */

/** Çözüm kuralları saf `firmaCoz` içindedir (sunucu sürümüyle ortak); burada yalnız veritabanından bağlam kurulur. */
function firmaCozucu(vt: Veritabani, secim: IceSecim) {
  const baglam: FirmaBaglami = {
    firmalar: vt.tum<FirmaAday>("SELECT id, kod, kisa_kod, unvan FROM firma WHERE aktif = 1 ORDER BY kod"),
    subeler: vt.tum<{ firma_id: number; kod: string; ad: string }>("SELECT firma_id, kod, ad FROM sube"),
    tcFirmalari: new Map(),
    adlaEslestir: !!secim.adlaEslestir,
    satirFirma: secim.satirFirma,
  };
  for (const r of vt.tum<{ tc: string; firma_id: number; aktif: number }>(
    "SELECT tc_kimlik_no AS tc, firma_id, (isten_cikis IS NULL) AS aktif FROM personel WHERE tc_kimlik_no IS NOT NULL")) {
    const m = baglam.tcFirmalari.get(r.tc) ?? new Map<number, boolean>();
    m.set(r.firma_id, (m.get(r.firma_id) ?? false) || r.aktif === 1);
    baglam.tcFirmalari.set(r.tc, m);
  }
  return {
    firmalar: baglam.firmalar,
    acikFirma: (s: CozulenSatir) => acikFirma(baglam, s.v),
    coz: (s: CozulenSatir) => firmaCoz(baglam, s.no, s.v),
  };
}

/* ---------------- Denetle / uygula ---------------- */

function firmaliPlan(vt: Veritabani, firmaId: number, c: Cozulmus, secim: IceSecim): Plan[] {
  switch (secim.tur) {
    case "personel": return personelPlani(vt, firmaId, secim, c);
    case "izin": return izinPlani(vt, firmaId, c);
    case "avans": return avansPlani(vt, firmaId, c);
    case "icra": return icraPlani(vt, firmaId, c);
    case "puantaj":
    case "kalem": return aylikPlan(vt, firmaId, secim.tur, c);
    default: return [];
  }
}

/** Tüm firmalar: satırlar firmaya göre ayrılır, her firma kendi planlayıcısıyla işlenir. */
function cokFirmaliPlan(vt: Veritabani, secim: IceSecim, c: Cozulmus): Plan[] {
  const cozucu = firmaCozucu(vt, secim);
  const gruplar = new Map<number, { f: FirmaAday; satirlar: CozulenSatir[] }>();
  const belirsiz: Plan[] = [];
  for (const s of c.satirlar) {
    const r = cozucu.coz(s);
    if ("hata" in r) {
      const p = yeniPlan(s, c.tanim.alanlar);
      p.firmaAdaylari = r.adaylar.map((f) => ({ id: f.id, kod: f.kod }));
      p.hatalar.push(r.hata);
      belirsiz.push(bitir(p));
      continue;
    }
    delete s.v.firma; delete s.ham.firma; s.hatali.delete("firma");
    const g = gruplar.get(r.firma.id) ?? { f: r.firma, satirlar: [] };
    g.satirlar.push(s);
    gruplar.set(r.firma.id, g);
  }
  const plan: Plan[] = [...belirsiz];
  for (const { f, satirlar } of gruplar.values()) {
    for (const p of firmaliPlan(vt, f.id, { ...c, satirlar }, secim)) {
      p.firma = f.kod;
      p.firmaId = f.id;
      plan.push(p);
    }
  }
  return plan.sort((a, b) => a.id - b.id);
}

const FIRMA_SATIRDAN = new Set<string>(["personel", "izin", "avans", "icra", "puantaj", "kalem"]);

function planla(vt: Veritabani, firmaId: number | null, kaynak: IceKaynak, secim: IceSecim) {
  const cok = firmaId == null && FIRMA_SATIRDAN.has(secim.tur);
  if (secim.tur !== "kisi" && !cok && (firmaId == null || !vt.tek("SELECT 1 FROM firma WHERE id = :f", { f: firmaId }))) {
    throw new Error("Firma bulunamadı");
  }
  const c = coz(kaynak, secim);
  let planlar: Plan[] = [];
  const atlananlar: Plan[] = [];
  if (!c.genelHatalar.length && cok) {
    planlar = cokFirmaliPlan(vt, secim, c);
  } else if (!c.genelHatalar.length) {
    // Tek firma seçiliyken Firma sütunu başka firmayı gösteriyorsa o satır atlanır
    if (FIRMA_SATIRDAN.has(secim.tur) && firmaId != null) {
      const cozucu = firmaCozucu(vt, secim);
      const baskaFirma = new Map<number, string>();
      c.satirlar = c.satirlar.filter((s) => {
        const f = cozucu.acikFirma(s);
        delete s.v.firma; delete s.ham.firma; s.hatali.delete("firma");
        if (f && f.id !== firmaId) { baskaFirma.set(s.no, f.kod); return false; }
        return true;
      });
      for (const [no, kod] of baskaFirma) {
        const s = kaynak.satirlar.find((x) => x.no === no);
        if (s) atlananlar.push({ id: no, satirlar: [no], durum: "AYNI", tc: "", kisi: "", ozet: `Seçili firma değil (${kod}); atlandı`, degerler: {}, hatalar: [], uyarilar: [], firma: kod });
      }
    }
    switch (secim.tur) {
      case "sube": planlar = kodluTabloPlani(vt, firmaId!, "sube", secim, c); break;
      case "lokasyon": planlar = kodluTabloPlani(vt, firmaId!, "lokasyon", secim, c); break;
      case "kisi": planlar = kisiKartiPlani(vt, secim, c); break;
      case "personel": planlar = personelPlani(vt, firmaId!, secim, c); break;
      case "izin": planlar = izinPlani(vt, firmaId!, c); break;
      case "avans": planlar = avansPlani(vt, firmaId!, c); break;
      case "icra": planlar = icraPlani(vt, firmaId!, c); break;
      case "puantaj":
      case "kalem": planlar = aylikPlan(vt, firmaId!, secim.tur, c); break;
    }
  }
  return { planlar: [...atlananlar, ...planlar].sort((a, b) => a.id - b.id), alanlar: [...c.ozet.values()], genelHatalar: c.genelHatalar };
}

export function iceDenetle(vt: Veritabani, firmaId: number | null, kaynak: IceKaynak, secim: IceSecim): IceDenetim {
  const { planlar, alanlar, genelHatalar } = planla(vt, firmaId, kaynak, secim);
  return { satirlar: planlar.map(({ yaz: _y, aylik: _a, ...s }) => s), alanlar, genelHatalar };
}

export function iceUygula(vt: Veritabani, firmaId: number | null, kaynak: IceKaynak, secim: IceSecim, idler: readonly number[]): IceSonuc {
  const secilen = new Set(idler);
  return vt.islem(() => {
    const { planlar, genelHatalar } = planla(vt, firmaId, kaynak, secim);
    if (genelHatalar.length) throw new Error(genelHatalar.join(" · "));
    const yazilacak = planlar.filter((p) => secilen.has(p.id) && (p.durum === "YENİ" || p.durum === "GÜNCELLE" || p.durum === "YENİDEN İŞE GİRİŞ"));
    const sonuc: IceSonuc = { eklenen: 0, yenidenGiris: 0, guncellenen: 0, atlanan: secilen.size - yazilacak.length };
    for (const p of yazilacak) {
      p.yaz?.();
      if (p.durum === "YENİ") sonuc.eklenen++;
      else if (p.durum === "YENİDEN İŞE GİRİŞ") sonuc.yenidenGiris++;
      else sonuc.guncellenen++;
    }
    // Puantaj değişiklikleri aylar sırayla; her ay öncekinin yazılmış haline göre yeniden okunur
    const aylar = new Map<string, AylikDegisiklik[]>();
    for (const { aylik: d, firmaId: pf } of yazilacak) {
      if (!d) continue;
      const f = pf ?? firmaId!;
      const k = `${d.yil * 100 + d.ay}|${f}`;
      aylar.set(k, [...(aylar.get(k) ?? []), { ...d, firmaId: f }]);
    }
    for (const [, liste] of [...aylar].sort((a, b) => a[0].localeCompare(b[0]))) {
      const { yil, ay, firmaId: f } = liste[0]!;
      const d = bordroGetir(vt, f!, yil, ay);
      const kayitlar = new Map<number, PuantajGirdi>();
      for (const x of liste) {
        const mevcut = kayitlar.get(x.personelId)
          ?? d.satirlar.find((s) => s.personelId === x.personelId && s.istihdamId === null)!.puantaj;
        kayitlar.set(x.personelId, x.degistir(mevcut, d));
      }
      puantajKaydet(vt, f!, yil, ay, [...kayitlar].map(([personelId, puantaj]) => ({ personelId, puantaj })));
    }
    if (firmaId != null) {
      denetle(vt, "firma", firmaId, "GÜNCELLE", undefined, { excelAktarimi: { tur: secim.tur, dosya: kaynak.dosya, ...sonuc } });
    } else {
      denetle(vt, "kisi", 0, "GÜNCELLE", undefined, { excelAktarimi: { tur: secim.tur, dosya: kaynak.dosya, ...sonuc } });
    }
    return sonuc;
  });
}

/* ---------------- Kayıtlı eşleştirmeler (ayar tablosu) ---------------- */

const SABLON_ANAHTARI = "ice_aktarim_eslesmeleri";

export function iceSablonListe(vt: Veritabani): IceSablon[] {
  const r = vt.tek<{ deger: string }>("SELECT deger FROM ayar WHERE anahtar = :a", { a: SABLON_ANAHTARI });
  return r ? (JSON.parse(r.deger) as IceSablon[]) : [];
}

function sablonYaz(vt: Veritabani, liste: IceSablon[]) {
  vt.calistir("INSERT INTO ayar (anahtar, deger) VALUES (:a, :d) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger",
    { a: SABLON_ANAHTARI, d: JSON.stringify(liste) });
}

/** Aynı tür ve adla kayıtlı eşleştirmenin üzerine yazar. */
export function iceSablonKaydet(vt: Veritabani, s: IceSablon): void {
  const ad = s.ad.trim();
  if (!ad) throw new Error("Eşleştirme adı boş olamaz");
  turTanimi(s.tur);
  vt.islem(() => sablonYaz(vt, [...iceSablonListe(vt).filter((x) => !(x.tur === s.tur && x.ad === ad)), { ...s, ad }]));
}

export function iceSablonSil(vt: Veritabani, tur: string, ad: string): void {
  vt.islem(() => sablonYaz(vt, iceSablonListe(vt).filter((x) => !(x.tur === tur && x.ad === ad))));
}

/**
 * Zirve karşılaştırmasının saf mantığı (veritabanına dokunmaz): hem masaüstü (SQLite) hem sunucu (PostgreSQL) kullanır.
 * `karsilastirma.ts` veriyi okuyup bu çekirdeğe verir.
 */
import Decimal from "decimal.js";
import { kurusa } from "./para.js";
import type {
  BordroSatiri, KarsilastirmaAyi, KarsilastirmaSecenekleri, KarsilastirmaSonucu, PuantajGirdi, RaporKolonu, ZirveKarsilastirmaVerisi, ZirveKisiAy,
} from "./tipler.js";

/** Program (motor sonucu) alanı -> başlık. Sıra ekrandaki sıradır. */
export const KARSILASTIRMA_ALANLARI: Record<string, string> = {
  primGunu: "Prim günü",
  aylikBrut: "Aylık brüt",
  brutToplam: "Brüt toplam",
  sgkMatrahi: "SGK matrahı",
  isciSgk: "İşçi SGK",
  isciIssizlik: "İşçi işsizlik",
  gvMatrahi: "GV matrahı",
  gelirVergisi: "Gelir vergisi",
  asgariIstisna: "A.Ü. GV istisnası",
  damga: "Damga",
  sairKesinti: "Sair kesintiler",
  netOdenecek: "Net ödenecek",
  isverenSgk: "İşveren SGK",
  isverenIssizlik: "İşveren işsizlik",
  isverenIstisna: "İşveren istisnası",
};
/** Ayrıntı tablosunda Zirve / program / fark olarak gösterilen alanlar. */
export const AYRINTI = ["isverenIstisna", "brutToplam", "sgkMatrahi", "gvMatrahi", "gelirVergisi", "asgariIstisna", "damga", "netOdenecek", "isverenSgk"];
export const DONEM = /^\d{4}-(0[1-9]|1[0-2])$/;

export const tl = (kurus: number) => new Decimal(kurus).div(100).toFixed(2);

/**
 * Zirve satırını programın o ayki satırlarından biriyle eşler: çift bordroda (aynı ay iki dönem) işe giriş tarihiyle, yoksa
 * şube koduyla. Belirsiz eşleşmeler atlanır. Kullanılan satır işaretlenir.
 */
export function satirSec(adaylar: BordroSatiri[] | undefined, z: ZirveKisiAy, kullanilan: Set<BordroSatiri>): BordroSatiri | undefined {
  const bos = (adaylar ?? []).filter((s) => !kullanilan.has(s));
  const tarih = bos.filter(x => x.iseGiris === z.iseGiris);
  const sube = bos.filter(x => (x.subeKodu ?? x.subeAdi.split(" ")[0]) === z.subeKodu);
  const tam = tarih.filter(x => sube.includes(x));
  const s = tam.length === 1 ? tam[0] : sube.length === 1 ? sube[0] : tarih.length === 1 ? tarih[0]
    : adaylar?.length === 1 ? bos[0] : undefined;
  if (s) kullanilan.add(s);
  return s;
}

export function aylar(veri: ZirveKarsilastirmaVerisi, bas: string, son: string): string[] {
  if (!DONEM.test(bas) || !DONEM.test(son) || bas > son) throw new Error("Geçersiz ay aralığı");
  return veri.donemler.filter((d) => d >= bas && d <= son);
}

export function programDegeri(s: BordroSatiri, alan: string): number | null {
  if (alan === "primGunu") return s.puantaj.primGunu;
  const v = s.sonuc?.[alan];
  return v === undefined || v === null ? null : kurusa(String(v));
}

export function zirveDegeri(z: ZirveKisiAy, alan: string): number | null {
  if (alan === "primGunu") return z.puantaj ? z.puantaj.primGunu : null;
  return alan in z.zirve ? z.zirve[alan]! : null;
}

/** Farkın olası nedeni: önce girdi/veri farkları (kural dışı), yoksa hesap. */
function nedenBul(z: ZirveKisiAy, s: BordroSatiri, farkli: string[], tol: number, eksikAyVar: boolean): string {
  if (z.puantaj && z.puantaj.primGunu !== s.puantaj.primGunu) return "Prim günü farklı";
  if (z.grup && s.grup && z.grup !== s.grup) return "Personel grubu farklı";
  // Zirve'nin o ayki ücreti: net kimliğinden çözülen (Excel "Ücret" sütunu güncel ücrettir), yoksa sütun
  const zUcret = z.puantaj?.ayUcreti?.kurus ?? z.ucret;
  if (zUcret && Math.abs(zUcret - s.ucretKurus) > 100 && farkli.some((a) => a !== "isverenIstisna")) return "Ücret farklı (kart ↔ Zirve)";
  const devir = kurusa(s.devirMatrah || "0");
  if (Math.abs(devir - z.devir) > Math.max(tol, 100)) {
    return eksikAyVar ? "Devir farklı: önceki bir ay programda yok" : "Devir matrahı farklı (önceki aylardan)";
  }
  if (farkli.length === 1 && farkli[0] === "isverenIstisna") return "İşveren istisnası (teşvik/şube oranı)";
  if (farkli.every((a) => a === "damga" || a === "netOdenecek") ) return "Damga yuvarlaması";
  return "Hesap farkı";
}

export interface KarsilastirmaKarti {
  id: number; ise_giris: string; isten_cikis: string | null;
  /** Yalnız sunucu: kartın firması (Tüm firmalar karşılaştırması ve diğer firma nedenleri için) ve adı (Zirve satırında ad yoktur). */
  firmaId?: number; firmaKod?: string; ad?: string; soyad?: string;
}

/** Kart, ay içinde en az bir gün açıksa o ay "çalışıyor" sayılır. */
export const kartAyda = (k: { ise_giris: string; isten_cikis: string | null }, donem: string): boolean =>
  k.ise_giris <= `${donem}-31` && (!k.isten_cikis || k.isten_cikis >= `${donem}-01`);

/**
 * Seçili firmadan başka firmalardaki kartlar (yalnız tek firma seçiliyken): o ay seçili firmada kartı açık olmayan kişinin nerede çalıştığını
 * ve orada bordrosu olup olmadığını söyler. `bordroVar` anahtarı: `${dönem}|${personelId}`.
 */
export interface DigerFirmaBilgisi { kartlar: Map<string, KarsilastirmaKarti[]>; bordroVar: Set<string> }

/** Karşılaştırma mantığı (saf): veriyi çağıran okur (SQLite eşzamanlı, sunucu PostgreSQL eşzamansız); iki taraf aynı kodu kullanır. */
export function zirveKarsilastirCekirdek(
  tcler: Map<string, number[]>, kartlar: Map<number, KarsilastirmaKarti>, bordrolar: Map<string, { satirlar: BordroSatiri[] }>,
  veri: ZirveKarsilastirmaVerisi, sec: KarsilastirmaSecenekleri, diger?: DigerFirmaBilgisi,
): KarsilastirmaSonucu {
  const tol = Math.max(0, Math.round(sec.toleransKurus));
  const idTc = new Map([...tcler].flatMap(([tc, ids]) => ids.map(id => [id, tc] as const)));
  const alanlar = Object.keys(KARSILASTIRMA_ALANLARI).filter((a) => a === "primGunu" ? veri.puantajli : veri.alanlar.includes(a));
  const sayac = new Map(alanlar.map((a) => [a, { uyan: 0, toplam: 0 }]));
  const nedenler: Record<string, number> = {};
  const satirlar: Record<string, string | number | null>[] = [];
  const ayOzetleri: KarsilastirmaAyi[] = [];
  const uyarilar = [...veri.uyarilar];
  const zirveBuFirmada = new Set<string>();
  const baskaFirmada = new Set<string>();
  const eksikAy = new Set<string>();

  for (const donem of aylar(veri, sec.bas, sec.son)) {
    const b = bordrolar.get(donem)!;
    const program = new Map<string, BordroSatiri[]>();
    for (const s of b.satirlar) {
      const tc = idTc.get(s.personelId);
      if (tc) program.set(tc, [...(program.get(tc) ?? []), s]);
    }
    const kullanilan = new Set<BordroSatiri>();
    const o: KarsilastirmaAyi = { donem, eslesen: 0, ayni: 0, farkli: 0, yalnizZirve: 0, yalnizProgram: 0, hatali: 0 };
    for (const z of veri.satirlar.filter((x) => x.donem === donem)) {
      if (!tcler.has(z.tc)) continue; // başka firmanın personeli
      zirveBuFirmada.add(z.tc);
      const s = satirSec(program.get(z.tc), z, kullanilan);
      const kartAd = (k?: KarsilastirmaKarti) => (k?.ad || k?.soyad ? `${k.ad ?? ""} ${k.soyad ?? ""}`.trim() : null);
      const temel = { donem, tc: z.tc, sube: s?.subeAdi ?? `Zirve şube ${z.subeKodu}`, lokasyon: s?.lokasyonAdi || null, firma: s ? kartlar.get(s.personelId)?.firmaKod ?? null : null };
      if (!s) {
        const buKartlar = tcler.get(z.tc)!.map((id) => kartlar.get(id)!).filter(Boolean);
        const acik = buKartlar.find((k) => kartAyda(k, donem));
        const k = acik ?? buKartlar[0];
        // Bu firmada o ay açık kart yoksa ve kişi o ay başka firmada çalışıyorsa satır bu firmanın değildir: gösterilmez
        // ("Tüm firmalar"da o firmanın kartıyla karşılaştırılır).
        const digerAcik = acik ? undefined : (diger?.kartlar.get(z.tc) ?? []).find((x) => kartAyda(x, donem));
        if (digerAcik) { baskaFirmada.add(`${donem}|${z.tc}`); continue; }
        o.yalnizZirve++;
        eksikAy.add(z.tc);
        const neden = k && k.ise_giris > `${donem}-31` ? "Kartta işe giriş bu aydan sonra (yeniden giriş?)"
          : !acik && k?.isten_cikis && k.isten_cikis < `${donem}-01` ? "Kartta çıkış tarihi bu aydan önce" : "Programda bu ay bordrosu yok";
        nedenler[neden] = (nedenler[neden] ?? 0) + 1;
        satirlar.push({ ...temel, firma: k?.firmaKod ?? null, personel: kartAd(k), durum: "YALNIZ ZİRVE", neden,
          farkli: null, z_primGunu: zirveDegeri(z, "primGunu"), p_primGunu: null,
          ...Object.fromEntries(AYRINTI.flatMap((a) => [[`z_${a}`, a in z.zirve ? tl(z.zirve[a]!) : null], [`p_${a}`, null], [`f_${a}`, null]])) });
        continue;
      }
      o.eslesen++;
      const personel = `${s.ad} ${s.soyad}`;
      if (!s.sonuc) {
        o.hatali++;
        nedenler["Program hesap hatası"] = (nedenler["Program hesap hatası"] ?? 0) + 1;
        satirlar.push({ ...temel, personel, durum: "HATA", neden: s.hata, farkli: null });
        continue;
      }
      const farkli: string[] = [];
      for (const a of alanlar) {
        const zv = zirveDegeri(z, a);
        const pv = programDegeri(s, a);
        if (zv === null || pv === null) continue;
        const c = sayac.get(a)!;
        c.toplam++;
        if (Math.abs(zv - pv) <= (a === "primGunu" || a === "isverenIstisna" ? 0 : tol)) c.uyan++;
        else farkli.push(a);
      }
      const neden = farkli.length ? nedenBul(z, s, farkli, tol, eksikAy.has(z.tc)) : null;
      if (neden) nedenler[neden] = (nedenler[neden] ?? 0) + 1;
      farkli.length ? o.farkli++ : o.ayni++;
      const satir: Record<string, string | number | null> = {
        ...temel, personel, durum: farkli.length ? "FARK" : "AYNI", neden,
        farkli: farkli.map((a) => KARSILASTIRMA_ALANLARI[a]).join(", ") || null,
        z_primGunu: zirveDegeri(z, "primGunu"), p_primGunu: s.puantaj.primGunu,
      };
      for (const a of AYRINTI) {
        const zv = zirveDegeri(z, a);
        const pv = programDegeri(s, a);
        satir[`z_${a}`] = zv === null ? null : tl(zv);
        satir[`p_${a}`] = pv === null ? null : tl(pv);
        satir[`f_${a}`] = zv === null || pv === null ? null : tl(pv - zv);
      }
      satirlar.push(satir);
    }
    for (const [tc, s] of [...program].flatMap(([tc, l]) => l.map((s) => [tc, s] as const))) {
      if (kullanilan.has(s) || !s.sonuc) continue;
      o.yalnizProgram++;
      satirlar.push({ donem, tc, sube: s.subeAdi, lokasyon: s.lokasyonAdi || null, firma: kartlar.get(s.personelId)?.firmaKod ?? null, personel: `${s.ad} ${s.soyad}`, durum: "YALNIZ PROGRAM",
        neden: "Zirve Excel'inde bu ay satırı yok", farkli: null, p_primGunu: s.puantaj.primGunu,
        ...Object.fromEntries(AYRINTI.map((a) => [`p_${a}`, (() => { const v = programDegeri(s, a); return v === null ? null : tl(v); })()])) });
    }
    ayOzetleri.push(o);
  }
  const disarida = new Set(veri.satirlar.filter((z) => !tcler.has(z.tc)).map((z) => z.tc));
  if (disarida.size) uyarilar.push(`${disarida.size} kişi bu firmada kayıtlı değil (TC eşleşmedi); karşılaştırılmadı.`);
  if (baskaFirmada.size) uyarilar.push(`${baskaFirmada.size} kişi-ay, kişi o ay başka firmada çalıştığı için bu firmanın listesine alınmadı; "Tüm firmalar" seçilince o firmanın kartıyla karşılaştırılır.`);
  if (!zirveBuFirmada.size) uyarilar.push("Excel'deki hiçbir kişi bu firmada bulunamadı. Doğru firma mı seçili?");

  const kolonlar: RaporKolonu[] = [
    { alan: "donem", baslik: "Dönem", tur: "metin" },
    { alan: "personel", baslik: "Personel", tur: "metin" },
    { alan: "tc", baslik: "TC kimlik no", tur: "metin" },
    { alan: "firma", baslik: "Firma", tur: "metin" },
    { alan: "sube", baslik: "SGK şubesi", tur: "metin" },
    { alan: "lokasyon", baslik: "Kadro lokasyon", tur: "metin" },
    { alan: "durum", baslik: "Durum", tur: "metin" },
    { alan: "neden", baslik: "Olası neden", tur: "metin" },
    { alan: "farkli", baslik: "Farklı alanlar", tur: "metin" },
    { alan: "z_primGunu", baslik: "Gün (Zirve)", tur: "sayi" },
    { alan: "p_primGunu", baslik: "Gün (program)", tur: "sayi" },
    ...AYRINTI.flatMap((a): RaporKolonu[] => [
      { alan: `z_${a}`, baslik: `${KARSILASTIRMA_ALANLARI[a]} (Zirve)`, tur: "para" },
      { alan: `p_${a}`, baslik: `${KARSILASTIRMA_ALANLARI[a]} (program)`, tur: "para" },
      { alan: `f_${a}`, baslik: `${KARSILASTIRMA_ALANLARI[a]} farkı`, tur: "para" },
    ]),
  ];
  const sira = { FARK: 0, HATA: 1, "YALNIZ ZİRVE": 2, "YALNIZ PROGRAM": 3, AYNI: 4 } as Record<string, number>;
  satirlar.sort((x, y) => String(x.donem).localeCompare(String(y.donem)) || sira[String(x.durum)]! - sira[String(y.durum)]!
    || String(x.personel ?? "").localeCompare(String(y.personel ?? ""), "tr"));
  return {
    ozet: alanlar.map((a) => ({ alan: a, baslik: KARSILASTIRMA_ALANLARI[a]!, ...sayac.get(a)! })),
    aylar: ayOzetleri,
    nedenler,
    tablo: {
      baslik: `Zirve karşılaştırması ${sec.bas} – ${sec.son} (tolerans ${tl(tol)} TL)${veri.dosya ? ` — ${veri.dosya}` : ""}`,
      kolonlar, satirlar, toplam: null, uyarilar,
    },
    uyarilar,
  };
}

/** Zirve ay ücreti karttakinden farklıysa (1 TL'den fazla ya da şekil farklı) puantaja yazılacak özel ücret. */
export function ayaOzelUcret(
  ay: { kurus: number; sekil: "AYLIK" | "GÜNLÜK" } | null | undefined,
  kart: { ucret_kurus: number; ucret_sekli: "AYLIK" | "GÜNLÜK" } | undefined,
): Pick<PuantajGirdi, "ucretKurus" | "ucretSekli"> {
  if (!ay || ay.kurus <= 0) return {};
  if (!kart) return { ucretKurus: ay.kurus, ucretSekli: ay.sekil };
  if (ay.sekil === kart.ucret_sekli && Math.abs(ay.kurus - kart.ucret_kurus) <= 100) return {};
  return { ucretKurus: ay.kurus, ucretSekli: ay.sekil };
}

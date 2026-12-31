/** Akışın tek adımını çalıştırır. Gerçek çalışma ile deneme aynı kodu kullanır; denemede hiçbir yere yazılmaz, işlerin yalnız önizlemesi çıkar. */
import { beklemeSonu, doldur, dugumCikislari, dugumTanimi, safCalistir, varsayilanAyar, type AkisDugum, type Cikanlar, type Oge } from "@bordro/db/akis";
import { gorselRaporGirdiSema, gorselRaporMeta, gorselRaporUret, satirlardanGrafikSpec, ucretTespitEt } from "../ai/gorsel-rapor.js";
import { PythonHatasi } from "../cikti/isci.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { hazirla, metinCoz, uygula, type Eylem } from "./eylemler.js";
import { kaynakCalistir, kaynakMi } from "./kaynaklar.js";
import type { Ortam } from "./ortak.js";

export const KAYIT_AZAMI = 10_000;
export const ONERI_AZAMI = 1_000;

export interface OneriTaslagi { eylem: Eylem; oge: Oge; atanan: number | null; son: Date | null; /** Akış bu kaydı karara kadar tutar */ bekle: boolean }
export interface AdimSonucu {
  cikan: Cikanlar;
  hatalar: Array<{ oge: Oge; mesaj: string }>;
  oneriler: OneriTaslagi[];
  bekleyen: Array<{ uyanma: Date; ogeler: Oge[] }>;
  /** Başlatılacak alt çalışmalar */
  alt: Oge[][];
  onizleme: Eylem[];
}
export interface AdimSecenegi {
  deneme: boolean;
  akisAdi: string;
  /** Yazan adımda her biten kayıttan sonra çağrılır (yarıda kalma kaydı) */
  yapildi?(oge: Oge): Promise<void>;
  /** true dönerse kalan kayıtlar yapılmaz */
  dur?(): boolean;
}

/** Hata iletisi: programın verdiği iletiler olduğu gibi, veritabanı ve sistem hataları ayrıntısız. */
export function hataMetni(e: unknown): string {
  if (e instanceof HttpHatasi) return e.message;
  if (e instanceof PythonHatasi) return e.message.replace(/^\w+: /, "").slice(0, 300);
  const x = e as { code?: string; message?: string };
  if (typeof x?.code === "string") return x.code === "57014" ? "Veritabanı sorgusu çok uzun sürdü" : `Beklenmeyen veritabanı hatası (${x.code})`;
  return String(x?.message ?? e).slice(0, 300);
}
/** Ayarların varsayılanla tamamlanmış hâli */
export const tamAyarli = (d: AkisDugum): AkisDugum => ({ ...d, data: { ...d.data, ayar: { ...varsayilanAyar(d.data.tur), ...Object.fromEntries(Object.entries(d.data.ayar ?? {}).filter(([, v]) => v !== undefined)) } } });
/** Kapalı adımda ve denemede kayıtların gideceği çıkış */
const ilkCikis = (d: AkisDugum): string => dugumCikislari(d).find((x) => !x.olumsuz)?.kod ?? "cikis";
const kisiNo = (v: unknown): number | null => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };

export async function adimCalistir(o: Ortam, ham: AkisDugum, ogeler: Oge[], s: AdimSecenegi): Promise<AdimSonucu> {
  const d = tamAyarli(ham), a = d.data.ayar, tur = d.data.tur, t = dugumTanimi(tur);
  const r: AdimSonucu = { cikan: {}, hatalar: [], oneriler: [], bekleyen: [], alt: [], onizleme: [] };
  const ver = (cikis: string, ...l: Oge[]) => { (r.cikan[cikis] ??= []).push(...l); };
  if (!t) throw new Error(`Tanınmayan adım: ${tur}`);
  if (t.grup === "tetik") { ver("cikis", ...ogeler); return r; }
  if (d.data.kapali) { ver(ilkCikis(d), ...ogeler); return r; }
  /** Kaydı işler; hatası o kayda yazılır, ötekiler sürer. */
  const herBiri = async (f: (oge: Oge) => Promise<void>) => {
    for (const oge of ogeler) {
      if (s.dur?.()) return;
      try { await f(oge); } catch (e) { r.hatalar.push({ oge, mesaj: hataMetni(e) }); }
    }
  };

  const saf = safCalistir(d, ogeler, o.bugun, (oge, mesaj) => r.hatalar.push({ oge, mesaj }));
  if (saf) { r.cikan = saf; return r; }

  if (tur === "grafikRapor") {
    try {
      for (const iz of t.izin ?? []) {
        if (!izinVar(o.c.kimlik!, iz)) throw new HttpHatasi(403, "izin-yok", `Bu adım için yetkiniz yok (${iz})`);
      }
      const spec = satirlardanGrafikSpec(ogeler, a, o.bugun);
      const dogru = gorselRaporGirdiSema.safeParse(spec);
      if (!dogru.success) {
        const ilk = dogru.error.issues[0];
        throw new HttpHatasi(422, "gecersiz-girdi", `Görsel rapor girdisi geçersiz: ${ilk?.path.join(".") || "girdi"} ${ilk?.message ?? ""}`.trim());
      }
      if ((Boolean(dogru.data.ucretIcerir) || ucretTespitEt(dogru.data)) && !izinVar(o.c.kimlik!, "alan.ucret")) {
        throw new HttpHatasi(403, "izin-yok", "Ücret veya tutar içeren görsel rapor için alan.ucret izni gerekir.");
      }
      if (s.deneme) {
        ver("cikis", {
          ...ogeler[0],
          raporId: "deneme-onizleme",
          dosyaAdi: `onizleme.${dogru.data.bicim}`,
          bicim: dogru.data.bicim,
          tema: dogru.data.tema,
          baslik: dogru.data.baslik,
          kayitSayisi: ogeler.length,
        });
      } else {
        const uretilen = await gorselRaporUret(o.c, dogru.data);
        ver("cikis", {
          ...ogeler[0],
          raporId: uretilen.raporId,
          dosyaAdi: uretilen.dosyaAdi,
          bicim: uretilen.bicim,
          tema: uretilen.tema,
          baslik: uretilen.baslik,
          kayitSayisi: ogeler.length,
        });
      }
    } catch (e) {
      r.hatalar.push({ oge: ogeler[0] ?? {}, mesaj: hataMetni(e) });
    }
    return r;
  }

  if (kaynakMi(tur)) {
    let n = 0;
    await herBiri(async (oge) => {
      const l = await kaynakCalistir(o, tur, t.izin ?? [], a, oge);
      n += l.length;
      if (n > KAYIT_AZAMI) throw new HttpHatasi(422, "cok-kayit", `Bu adım ${KAYIT_AZAMI} kayıttan fazlasını getirdi; firma, ay ya da koşulla daraltın`);
      if (l.length) ver("cikis", ...l); else ver("yok", oge);
    });
    return r;
  }

  if (t.grup === "ai") {
    // Yapay zekâ parçaları kanalları, onlar da otomasyonu içeri alır; döngü olmasın diye burada yüklenir.
    const { aiAdimi } = await import("./yapay-zeka.js");
    await aiAdimi(o, d, ogeler, s, r);
    return r;
  }

  if (tur === "bekle") {
    const simdi = new Date(), gruplar = new Map<number, Oge[]>();
    await herBiri(async (oge) => {
      const z = beklemeSonu(a, oge[String(a.alan ?? "")], simdi).getTime();
      if (s.deneme || z <= simdi.getTime()) ver("cikis", oge); else gruplar.set(z, [...(gruplar.get(z) ?? []), oge]);
    });
    r.bekleyen = [...gruplar].map(([z, l]) => ({ uyanma: new Date(z), ogeler: l }));
    return r;
  }
  if (tur === "altAkis") {
    if (s.deneme) ver("cikis", ...ogeler);
    else { r.alt = a.bicim === "ayri" ? ogeler.map((x) => [x]) : [ogeler]; if (a.bekle === false) ver("cikis", ...ogeler); }
    return r;
  }

  const son = Number(a.sureGun) > 0 ? new Date(Date.now() + Number(a.sureGun) * 86_400_000) : null, atanan = kisiNo(a.atanan);
  if (tur === "onay" || tur === "sor") {
    await herBiri(async (oge) => {
      const eylem: Eylem = { tur, metin: metinCoz(a.baslik, oge, "Başlık"), aciklama: metinCoz(a.metin, oge, "Ayrıntı"), ozet: oge.adSoyad ? [["Personel", String(oge.adSoyad)]] : [], ...(tur === "sor" ? { secenekler: a.secenekler } : {}) };
      if (s.deneme) { r.onizleme.push(eylem); ver(ilkCikis(d), { ...oge, yanitlayan: o.c.kimlik!.adSoyad, yanitNotu: "", ...(tur === "sor" ? { cevap: String((a.secenekler as string[])[0] ?? "") } : {}) }); }
      else r.oneriler.push({ eylem, oge, atanan, son, bekle: true });
    });
  } else if (t.grup === "eylem") {
    let sorulur = t.onay === "daima" || (t.onay === "secilir" && a.onay === true);
    await herBiri(async (oge) => {
      const eylem = await hazirla(o, d, oge);
      let buKayitSorulur = sorulur;
      const tgRaporId = tur === "telegram_gonder" ? String((eylem.girdi as Record<string, unknown> | undefined)?.raporId ?? "").trim() : "";
      if (tgRaporId && !(s.deneme && tgRaporId === "deneme-onizleme")) {
        const meta = await gorselRaporMeta(o.c.db, tgRaporId, o.c.kimlik!);
        if (meta === null || meta.ucretIcerir) buKayitSorulur = true;
      }
      if (s.deneme) { r.onizleme.push(eylem); return ver("cikis", t.onay === "bilgi" ? oge : { ...oge, sonuc: "Deneme: yapılmadı" }); }
      if (t.onay === "bilgi" || (buKayitSorulur && a.bekleme === true)) { r.oneriler.push({ eylem, oge, atanan, son: null, bekle: false }); return ver("cikis", oge); }
      if (buKayitSorulur) { r.oneriler.push({ eylem, oge, atanan, son: null, bekle: true }); return; }
      const y = { ...oge, sonuc: (await uygula(o.c, eylem, s.akisAdi, 0)).sonuc };
      ver("cikis", y);
      await s.yapildi?.(y);
    });
  } else throw new Error(`Bu adımın çalıştırıcısı yok: ${tur}`);
  if (r.oneriler.length > ONERI_AZAMI) throw new HttpHatasi(422, "cok-kayit", `Bu adım ${r.oneriler.length} ayrı soru açacaktı (en çok ${ONERI_AZAMI}); önce süzün ya da “Listeye çevir” ile tek kayda toplayın`);
  return r;
}

/** Bilerek durdurma adımının iletisi */
export const durMesaji = (d: AkisDugum, oge: Oge | undefined): string => doldur(String(d.data.ayar.mesaj ?? "Akış durduruldu"), oge ?? {});

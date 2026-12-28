/**
 * Faz 10: Zirve bordro Excel'i ile programın bordrosunun kişi-ay bazında karşılaştırılması (fark raporu) ve
 * tam yıl doğrulaması için Zirve puantajının programa aktarılması. Eşleştirme firma içinde TC ile.
 * Karşılaştırma mantığı `karsilastirma-saf.ts` içindedir (sunucu da kullanır).
 */
import { bordroGetir, puantajKaydet, tanimlar } from "./bordro.js";
import { DONEM, aylar, ayaOzelUcret, satirSec, zirveKarsilastirCekirdek, type KarsilastirmaKarti } from "./karsilastirma-saf.js";
import type {
  BordroSatiri, KarsilastirmaSecenekleri, KarsilastirmaSonucu, PuantajAktarimSonucu, PuantajGirdi, ZirveKarsilastirmaVerisi,
} from "./tipler.js";
import type { Veritabani } from "./veritabani.js";

export { KARSILASTIRMA_ALANLARI } from "./karsilastirma-saf.js";

export function tcHaritasi(vt: Veritabani, firmaId: number): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const p of vt.tum<{ id: number; tc: string | null }>("SELECT id, tc_kimlik_no AS tc FROM personel WHERE firma_id = :f", { f: firmaId })) {
    if (p.tc) m.set(p.tc, [...(m.get(p.tc) ?? []), p.id]);
  }
  return m;
}


/** Zirve verisini programın kayıtlı/taslak bordrosuyla karşılaştırır (yazmaz). */
export function zirveKarsilastir(
  vt: Veritabani, firmaId: number, veri: ZirveKarsilastirmaVerisi, sec: KarsilastirmaSecenekleri,
): KarsilastirmaSonucu {
  const kartlar = new Map(vt.tum<KarsilastirmaKarti>(
    `SELECT p.id, p.ise_giris, p.isten_cikis, p.firma_id AS firmaId, f.kod AS firmaKod, p.ad, p.soyad
       FROM personel p JOIN firma f ON f.id = p.firma_id WHERE p.firma_id = :f`, { f: firmaId }).map((p) => [p.id, p]));
  const bordrolar = new Map<string, { satirlar: BordroSatiri[] }>();
  for (const donem of aylar(veri, sec.bas, sec.son)) {
    const [yil, ay] = donem.split("-").map(Number) as [number, number];
    bordrolar.set(donem, bordroGetir(vt, firmaId, yil, ay));
  }
  return zirveKarsilastirCekirdek(tcHaritasi(vt, firmaId), kartlar, bordrolar, veri, sec);
}

/**
 * Zirve puantajını (prim günü, FM saatleri, ödemeler, avans/icra/BES kesintileri) programa yazar; aylar sırayla işlenir,
 * böylece devirler programın kendi önceki ayından gelir (tam yıl doğrulaması). Kilitli aylar atlanır.
 * Tüm otomasyon bayrakları "elle" yapılır: sonuç yalnız Zirve girdisine dayanır.
 */
export function zirvePuantajAktar(
  vt: Veritabani, firmaId: number, veri: ZirveKarsilastirmaVerisi, donemler: string[],
): PuantajAktarimSonucu {
  if (!veri.puantajli) throw new Error("Excel'de prim günü / fazla mesai sütunları yok; puantaj aktarılamaz.");
  const tcler = tcHaritasi(vt, firmaId);
  const kartlar = new Map(vt.tum<{ id: number; ise_giris: string; ucret_kurus: number; ucret_sekli: "AYLIK" | "GÜNLÜK" }>(
    "SELECT id, ise_giris, ucret_kurus, ucret_sekli FROM personel WHERE firma_id = :f", { f: firmaId }).map((k) => [k.id, k]));
  const gecmisler = new Map<number, Array<{ ise_giris: string; ucret_kurus: number | null; ucret_sekli: "AYLIK" | "GÜNLÜK" | null }>>();
  for (const g of vt.tum<{ personel_id: number; ise_giris: string; ucret_kurus: number | null; ucret_sekli: "AYLIK" | "GÜNLÜK" | null }>(
    `SELECT g.personel_id, g.ise_giris, g.ucret_kurus, g.ucret_sekli
     FROM istihdam_gecmisi g
     JOIN personel p ON p.id = g.personel_id
     WHERE p.firma_id = :f`,
    { f: firmaId },
  )) {
    const l = gecmisler.get(g.personel_id) ?? [];
    l.push(g);
    gecmisler.set(g.personel_id, l);
  }
  const bazUcret = (id: number, s: BordroSatiri) => {
    if (s.istihdamId) return undefined;
    const kart = kartlar.get(id);
    if (!kart) return undefined;
    if (s.iseGiris !== kart.ise_giris) {
      const g = gecmisler.get(id)?.find((x) => x.ise_giris === s.iseGiris);
      if (g) {
        return {
          ucret_kurus: g.ucret_kurus ?? kart.ucret_kurus,
          ucret_sekli: g.ucret_sekli ?? kart.ucret_sekli,
        };
      }
    }
    return kart;
  };
  const sonuc: PuantajAktarimSonucu = { aylar: [], uyarilar: [] };
  const tanimsiz = new Set<string>();
  for (const donem of [...new Set(donemler)].filter((d) => DONEM.test(d)).sort()) {
    const [yil, ay] = donem.split("-").map(Number) as [number, number];
    const b = bordroGetir(vt, firmaId, yil, ay);
    if (b.durum === "KİLİTLİ") {
      sonuc.aylar.push({ donem, aktarilan: 0, atlanan: 0, durum: "Kilitli; atlandı" });
      continue;
    }
    const odemeT = tanimlar<{ ad: string; net_mi: number }>(vt, "odeme_tanimi", firmaId, donem);
    const kesintiT = tanimlar<{ ad: string }>(vt, "kesinti_tanimi", firmaId, donem);
    const satirlar = new Map<number, BordroSatiri[]>();
    for (const s of b.satirlar) satirlar.set(s.personelId, [...(satirlar.get(s.personelId) ?? []), s]);
    const kullanilan = new Set<BordroSatiri>();
    const kaynaklar = new Map<string, Pick<PuantajGirdi, "zirveIstisnaKurus">>();
    const kayitlar: Array<{ personelId: number; istihdamId: number | null; puantaj: PuantajGirdi }> = [];
    let atlanan = 0;
    for (const z of veri.satirlar) {
      if (z.donem !== donem || !z.puantaj) continue;
      const ids = tcler.get(z.tc);
      if (!ids) continue;
      const s = satirSec(ids.flatMap(id => satirlar.get(id) ?? []), z, kullanilan);
      if (!s) {
        atlanan++;
        continue;
      }
      const id = s.personelId;
      kaynaklar.set(s.anahtar, { zirveIstisnaKurus: z.zirve.isverenIstisna });
      const odemeler: Record<string, number> = {};
      for (const [ad, t] of Object.entries(z.puantaj.odemeler)) {
        const tanim = odemeT.get(ad);
        if (!tanim) {
          tanimsiz.add(`ödeme "${ad}"`);
          continue;
        }
        odemeler[ad] = tanim.net_mi === 0 && t.brut > 0 ? t.brut : t.net;
      }
      const kesintiler: Record<string, number> = {};
      for (const [ad, k] of Object.entries(z.puantaj.kesintiler)) {
        if (!kesintiT.has(ad)) tanimsiz.add(`kesinti "${ad}"`);
        else kesintiler[ad] = k;
      }
      kayitlar.push({
        personelId: id,
        istihdamId: s.istihdamId,
        puantaj: {
          primGunu: z.puantaj.primGunu, fm1Saat: z.puantaj.fm1Saat, fm2Saat: z.puantaj.fm2Saat, odemeler, kesintiler,
          primGunuElle: true, avansElle: true, besElle: true, icraElle: true, cikisElle: true,
          elleTekrar: [...b.tekrarKalemleri],
          ...(s.puantaj.istisnaGunu !== undefined ? { istisnaGunu: s.puantaj.istisnaGunu } : {}),
          // Geçmiş ayın ücreti/şekli o dönemin baz ücretinden farklıysa (Excel "Ücret" sütunu güncel ücrettir) o aya özel ücret
          // Çift bordronun önceki dönem satırında karşılaştırılacak baz ücret yok: Zirve ay ücreti doğrudan yazılır
          ...ayaOzelUcret(z.puantaj.ayUcreti, bazUcret(id, s)),
        },
      });
    }
    let hata = 0;
    try {
      puantajKaydet(vt, firmaId, yil, ay, kayitlar, kaynaklar);
    } catch {
      // Toplu kayıt bir kişide hesap hatasıyla düştü: kişi kişi dene, hatalıyı atla
      for (const k of kayitlar) {
        try {
          puantajKaydet(vt, firmaId, yil, ay, [k], kaynaklar);
        } catch (e) {
          hata++;
          if (hata <= 5) sonuc.uyarilar.push(`${donem}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    sonuc.aylar.push({ donem, aktarilan: kayitlar.length - hata, atlanan: atlanan + hata,
      durum: hata ? `${hata} kişi hesaplanamadı` : "Aktarıldı" });
  }
  if (tanimsiz.size) sonuc.uyarilar.push(`Programda tanımı olmayan kalemler aktarılmadı: ${[...tanimsiz].join(", ")}`);
  return sonuc;
}

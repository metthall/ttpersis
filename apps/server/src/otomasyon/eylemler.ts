/**
 * "Yap" adımları. `hazirla` kaydın alanlarını yerine koyup yapılacak işi çıkarır (onay kutusunda ve denemede bu görünür); `uygula` işi yapar.
 * İş her zaman `c.kimlik` yetkisiyle ve programın kendi kanallarıyla yapılır: onaysız adımda akışın sahibi, onaylı adımda onaylayan.
 * Bordroya doğrudan yazan adım yoktur; tutar, Aylık Bordro'nun modül önerilerine gider.
 */
import { ayarDegeri, baglantiIslemi, doldur, gunEkle, metindekiAlanlar, sayiOku, tlYaz, type AkisDugum, type Oge } from "@bordro/db/akis";
import { islem } from "@bordro/db-pg";
import { gorselRaporMeta } from "../ai/gorsel-rapor.js";
import { baglantiEylemi, baglantiyaYaz } from "../baglanti/otomasyon.js";
import { denetimYaz } from "../denetim.js";
import { oner } from "../bordro/modul-onerisi.js";
import { firmaErisimi, HttpHatasi } from "../kimlik.js";
import { donemKilidiAl, kilitSahibiMi } from "../rotalar/kilit.js";
import type { Ctx } from "../sunucu.js";
import { donemCoz, personelNo } from "./kaynaklar.js";
import { gerek, kanal, tl, type Ortam } from "./ortak.js";

const hata422 = (m: string) => new HttpHatasi(422, "gecersiz-girdi", m);

/** Yapılacak iş; `otomasyon_onerisi.eylem` olarak saklanır. `ozet` ekranda görünen satırlardır. */
export interface Eylem { tur: string; metin: string; aciklama?: string; ozet: Array<[string, string]>; [k: string]: unknown }

export function metinCoz(sablon: unknown, oge: Oge, ad: string): string {
  const s = String(sablon ?? ""), yok = [...new Set(metindekiAlanlar(s).filter((x) => !Object.hasOwn(oge, x)))];
  if (yok.length) throw hata422(`${ad}: doldurulamayan alan var: ${yok.map((x) => `{${x}}`).join(", ")}`);
  return doldur(s, oge).trim();
}
function tutarCoz(ad: unknown, oge: Oge): string {
  const v = sayiOku(oge[String(ad ?? "")]);
  if (!v || !v.gt(0)) throw hata422(`Tutar bulunamadı (${String(ad || "alan seçilmedi")} = ${oge[String(ad)] ?? "boş"})`);
  return v.toFixed(2, 4);
}
const tarihCoz = (ad: unknown, oge: Oge, etiket: string): string => {
  const t = String(oge[String(ad ?? "")] ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw hata422(`${etiket} boş ya da tarih değil`);
  return t;
};
const trTarih = (t: string) => t.split("-").reverse().join(".");
const kes = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function hazirla(o: Ortam, d: AkisDugum, oge: Oge): Promise<Eylem> {
  const dis = baglantiIslemi(d.data.tur);
  if (dis) return baglantiEylemi(o, dis, d, oge);
  const a = d.data.ayar, taban = String(oge._tarih ?? o.bugun), gun = Math.round(Number(a.gun ?? 0)) || 0;
  const metin = metinCoz(a.metin, oge, "Metin"), aciklama = metinCoz(a.aciklama, oge, "Ayrıntı"), kisi = oge.adSoyad ? [["Personel", String(oge.adSoyad)] as [string, string]] : [];
  switch (d.data.tur) {
    case "uyari": return { tur: "uyari", metin, aciklama, ozet: kisi };
    case "gorev": { const sonTarih = gunEkle(taban, gun); return { tur: "gorev", metin: kes(metin, 200), aciklama, alanId: Number(a.alanId) || null, gorevli: Number(a.gorevli) || null, sonTarih, ozet: [...kisi, ["Son tarih", trTarih(sonTarih)]] }; }
    case "takvim": { const tarih = gunEkle(a.tarih ? tarihCoz(a.tarih, oge, "Takvim tarihi") : o.bugun, gun); return { tur: "takvim", metin: kes(metin, 200), aciklama, tarih, ozet: [...kisi, ["Tarih", trTarih(tarih)]] }; }
    case "ileti": return { tur: "ileti", metin: kes(metin, 4000), kanalId: Number(a.kanalId) || null, ozet: kisi };
    case "not": return { tur: "not", metin: kes(metin, 200), aciklama, alanId: Number(a.alanId) || null, ozet: kisi };
    case "belge": {
      const sablonId = Number(a.sablonId) || null, personelId = personelNo(oge);
      const ad = sablonId ? (await o.c.db.query<{ ad: string }>("SELECT ad FROM belge_sablonu WHERE id = $1", [sablonId])).rows[0]?.ad : undefined;
      if (!ad) throw hata422("Belge şablonu bulunamadı");
      return { tur: "belge", metin: ad, sablonId, personelId, ozet: [...kisi, ["Şablon", ad]] };
    }
    case "eposta": {
      const adres = a.kime === "adres" ? String(ayarDegeri(String(a.adres ?? ""), oge) ?? "") : null, personelId = adres === null ? personelNo(oge) : null;
      const yol = a.yol === "gmail" ? "gmail" : "taslak";
      const hamRaporId = String(a.raporId ?? "").trim() ? metinCoz(a.raporId, oge, "Görsel rapor eki") : null;
      if (hamRaporId && yol !== "gmail") {
        throw hata422("Görsel rapor eki yalnız Gmail ile gönderimde desteklenir (taslak açılamaz).");
      }
      if (hamRaporId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(hamRaporId) && hamRaporId !== "deneme-onizleme") {
        throw hata422("Görsel rapor numarası geçersiz.");
      }
      const raporId = hamRaporId;
      let ekOzeti = raporId ? `Görsel rapor (${raporId})` : null;
      if (raporId && raporId !== "deneme-onizleme") {
        const meta = await gorselRaporMeta(o.c.db, raporId, o.c.kimlik!);
        if (meta) ekOzeti = meta.erisimVar ? `${meta.dosyaAdi} (${meta.baslik}${meta.ucretIcerir ? " · ücret içerir" : ""})` : meta.baslik;
      }
      return {
        tur: "eposta",
        metin,
        aciklama,
        adres,
        personelId,
        yol,
        ...(raporId ? { raporId } : {}),
        ozet: [
          ["Kime", adres ?? `${String(oge.adSoyad ?? "Personel")} (karttaki adres)`],
          ["Gönderim", yol === "gmail" ? "Bağlı Gmail hesabı" : "Posta programında taslak"],
          ...(ekOzeti ? [["Ek", ekOzeti] as [string, string]] : []),
        ],
      };
    }
    case "odeme": {
      const tutar = tutarCoz(a.tutar, oge), vade = gunEkle(taban, gun), firmaId = Number(oge.firmaId) || o.akisFirma;
      if (!firmaId) throw hata422("Ödeme için kayıtta firma yok");
      return { tur: "odeme", metin: kes(metin, 200), aciklama, tutar, vade, firmaId, personelId: Number(oge.personelId) || null, alici: oge.adSoyad ?? oge.alici ?? null, ozet: [...kisi, ["Tutar", tlYaz(tutar)], ["Vade", trTarih(vade)]] };
    }
    case "izinKaydi": {
      const bas = tarihCoz(a.baslangic, oge, "Başlangıç"), bit = tarihCoz(a.bitis, oge, "Bitiş");
      if (bit < bas) throw hata422("İzin bitişi başlangıçtan önce");
      return { tur: "izinKaydi", metin: `${String(a.tur)} izni`, aciklama, izinTuru: String(a.tur), baslangic: bas, bitis: bit, personelId: personelNo(oge), ozet: [...kisi, ["Tarih", `${trTarih(bas)} - ${trTarih(bit)}`]] };
    }
    case "avansKaydi": { const tutar = tutarCoz(a.tutar, oge), donem = donemCoz(o, a.donem, oge); return { tur: "avansKaydi", metin: "Avans", aciklama, tutar, donem, tarih: o.bugun, personelId: personelNo(oge), ozet: [...kisi, ["Tutar", tlYaz(tutar)], ["Kesileceği ay", donem]] }; }
    case "bordroKalemi": { const tutar = tutarCoz(a.tutar, oge), donem = donemCoz(o, a.donem, oge), kalem = String(a.kalem ?? "").trim(); return { tur: "bordroKalemi", metin: kalem, kalem, tutar, donem, personelId: personelNo(oge), ozet: [...kisi, ["Net tutar", tlYaz(tutar)], ["Ay", donem]] }; }
    default: throw hata422(`Bilinmeyen adım: ${d.data.tur}`);
  }
}

/** 0079 öncesinden bekleyen önerilerin biçimini bugünküne çevirir. */
export function eskiEylem(e: Record<string, unknown>, degerler: Oge, vade: string | null, personelId: number | null, firmaId: number | null): Eylem {
  if (Array.isArray(e.ozet)) return e as Eylem;
  const metin = String(e.metin ?? ""), aciklama = String(e.aciklama ?? ""), yok = metindekiAlanlar(`${metin} ${aciklama}`);
  if (yok.length) throw hata422(`Metinde doldurulamayan alan var: ${[...new Set(yok)].map((x) => `{${x}}`).join(", ")}`);
  const ortak = { metin, aciklama, personelId, ozet: [] };
  switch (e.tur) {
    case "gorev": return { tur: "gorev", ...ortak, alanId: e.alanId ?? null, sonTarih: vade };
    case "finans": return { tur: "odeme", ...ortak, tutar: tutarCoz(e.tutarDegiskeni, degerler), vade, firmaId, alici: degerler.adSoyad ?? null };
    case "belge": return { tur: "belge", ...ortak, sablonId: e.sablonId };
    case "eposta": return { tur: "eposta", ...ortak, adres: null, yol: "taslak" };
    default: return { tur: "uyari", ...ortak };
  }
}

const kurus = (s: unknown): number => sayiOku(String(s))!.mul(100).round().toNumber();
/** İşi yapacak kişinin kişisel çalışma alanı; yoksa açılır. */
async function kisiselAlan(c: Ctx): Promise<number> {
  const oku = async () => Number((await c.db.query<{ id: string }>("SELECT id FROM calisma_alani WHERE tur = 'KISISEL' AND sahip_id = $1 LIMIT 1", [c.kimlik!.kullaniciId])).rows[0]?.id ?? 0);
  const var_ = await oku();
  if (var_) return var_;
  await kanal(c, "alan:olustur", { tur: "KISISEL", ad: "Kişisel alanım" });
  return oku();
}
/** Personelin firmasında verilen ayların düzenleme kilidini alıp işi yapar; kilidi biz aldıysak bırakırız. */
async function kilitle<T>(c: Ctx, personelId: number, aylar: string[], is: () => Promise<T>): Promise<T> {
  const firmaId = Number((await c.db.query<{ firma_id: string }>("SELECT firma_id FROM personel WHERE id = $1", [personelId])).rows[0]?.firma_id ?? 0);
  if (!firmaId || !firmaErisimi(c.kimlik!, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu personelin firmasına erişim izniniz yok");
  gerek(c.kimlik!, "bordro.yaz");
  const alinan: Array<{ firmaId: number; yil: number; ay: number }> = [];
  try {
    for (const donem of new Set(aylar)) {
      const d = { firmaId, yil: Number(donem.slice(0, 4)), ay: Number(donem.slice(5, 7)) };
      if (await kilitSahibiMi(c.db, c.kimlik!, d.firmaId, d.yil, d.ay)) continue;
      await donemKilidiAl(c, false, d);
      alinan.push(d);
    }
    return await is();
  } finally {
    for (const d of alinan) await c.db.query("DELETE FROM donem_kilidi WHERE firma_id = $1 AND yil = $2 AND ay = $3 AND kullanici_id = $4", [d.firmaId, d.yil, d.ay, c.kimlik!.kullaniciId]);
  }
}
const aylar = (bas: string, bit: string): string[] => { const l: string[] = []; for (let d = bas.slice(0, 7); d <= bit.slice(0, 7) && l.length < 24; d = gunEkle(`${d}-28`, 7).slice(0, 7)) l.push(d); return l; };

/** İşi yapar; `kaynakId` bordro önerisinin tekil anahtarıdır. Dönen metin kayıtta `sonuc` alanı olur. */
export async function uygula(c: Ctx, e: Eylem, akisAdi: string, kaynakId: number): Promise<{ sonuc: string; baglanti?: string }> {
  const dis = baglantiIslemi(e.tur);
  if (dis) return baglantiyaYaz(c, dis, e);
  const k = c.kimlik!, not = `Otomasyon: ${akisAdi}`, aciklama = [e.aciklama, not].filter(Boolean).join("\n");
  switch (e.tur) {
    case "uyari": return { sonuc: "Okundu" };
    case "gorev": {
      const alanId = Number(e.alanId) || (await kisiselAlan(c));
      const g = await kanal<{ id: number }>(c, "alan:gorevKaydet", { alanId, baslik: kes(e.metin || akisAdi, 200), aciklama: kes(aciklama, 2000), durum: "YAPILACAK", sonTarih: e.sonTarih ?? null, atananId: Number(e.gorevli) || k.kullaniciId });
      return { sonuc: `Görev #${g.id}` };
    }
    case "takvim": { const t = await kanal<{ id: number }>(c, "takvim:ofisKaydet", { baslik: e.metin, baslangic: e.tarih, tumGun: true, aciklama: kes(aciklama, 2000) }); return { sonuc: `Takvim #${t.id}` }; }
    case "ileti": { if (!e.kanalId) throw hata422("Kanal seçilmedi"); const m = await kanal<{ id: number }>(c, "alan:mesajGonder", { kanalId: e.kanalId, metin: e.metin }); return { sonuc: `İleti #${m.id}` }; }
    case "not": { const n = await kanal<{ id: number }>(c, "alan:notKaydet", { alanId: Number(e.alanId) || (await kisiselAlan(c)), baslik: e.metin, icerik: aciklama }); return { sonuc: `Not #${n?.id ?? ""}` }; }
    case "belge": {
      const b = await kanal<{ dosyaAdi: string; hatalar: string[] }>(c, "belge:uret", { sablonId: e.sablonId, personelIdler: [e.personelId], pdf: false, ozluk: true });
      if (b.hatalar.length) throw hata422(b.hatalar[0]!);
      return { sonuc: `Özlük dosyasına eklendi (${b.dosyaAdi})` };
    }
    case "eposta": {
      let kime = String(e.adres ?? "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);
      if (e.adres === null || e.adres === undefined) {
        gerek(k, "personel.oku", "alan.iletisim");
        const p = (await c.db.query<{ eposta: string | null; firma_id: string }>("SELECT eposta, firma_id FROM personel WHERE id = $1", [e.personelId])).rows[0];
        if (!p || !firmaErisimi(k, Number(p.firma_id))) throw hata422("Personel bulunamadı");
        if (!p.eposta) throw hata422("Personelin e-posta adresi kayıtlı değil");
        kime = [p.eposta];
      }
      if (!kime.length) throw hata422("E-posta adresi boş");
      if (e.yol === "gmail") { await kanal(c, "google:gmailGonder", { kime, konu: kes(e.metin, 200), metin: e.aciklama || e.metin, ...(e.raporId ? { raporId: String(e.raporId) } : {}) }); return { sonuc: `E-posta gönderildi (${kime.join(", ")})` }; }
      return { sonuc: "E-posta taslağı açıldı (gönderme sizde)", baglanti: `mailto:${kime.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(e.metin)}&body=${encodeURIComponent(e.aciklama ?? "")}` };
    }
    case "odeme": {
      gerek(k, "finans.yaz");
      if (!firmaErisimi(k, Number(e.firmaId))) throw new HttpHatasi(403, "firma-izni-yok", "Bu firmaya erişim izniniz yok", { firmaId: e.firmaId });
      return islem(c.db, async (q) => {
        const yeni = { firma_id: e.firmaId, personel_id: e.personelId ?? null, tur: "DIGER", baslik: e.metin || akisAdi, alici: e.alici ?? null, vade_tarihi: e.vade, tutar_kurus: kurus(e.tutar), aciklama: `${not}${e.aciklama ? `. ${e.aciklama}` : ""}` };
        const id = Number((await q.query<{ id: string }>(
          "INSERT INTO finans_odeme (firma_id, personel_id, tur, baslik, alici, vade_tarihi, tutar_kurus, kaynak_turu, aciklama) VALUES ($1,$2,$3,$4,$5,$6,$7,'ELLE',$8) RETURNING id", Object.values(yeni))).rows[0]!.id);
        await denetimYaz(q, { kullanici: k.kullaniciAdi, tablo: "finans_odeme", kayitId: id, islem: "EKLE", yeni, ip: c.ip });
        return { sonuc: `Ödeme planı #${id}` };
      });
    }
    case "izinKaydi": {
      const id = await kilitle(c, Number(e.personelId), aylar(String(e.baslangic), String(e.bitis)), () => kanal<number>(c, "kayit:ekle", "personel_izni", { personel_id: e.personelId, tur: e.izinTuru, baslangic: e.baslangic, bitis: e.bitis, aciklama: kes(aciklama, 300) }));
      return { sonuc: `İzin kaydı #${id}` };
    }
    case "avansKaydi": {
      const id = await kilitle(c, Number(e.personelId), [String(e.donem)], () => kanal<number>(c, "kayit:ekle", "avans", { personel_id: e.personelId, tarih: e.tarih, tutar_kurus: kurus(e.tutar), kesinti_donemi: e.donem, aciklama: kes(aciklama, 300) }));
      return { sonuc: `Avans #${id}` };
    }
    case "bordroKalemi": {
      gerek(k, "bordro.yaz", "alan.ucret");
      const firmaId = Number((await c.db.query<{ firma_id: string }>("SELECT firma_id FROM personel WHERE id = $1", [e.personelId])).rows[0]?.firma_id ?? 0);
      if (!firmaErisimi(k, firmaId)) throw new HttpHatasi(403, "firma-izni-yok", "Bu personelin firmasına erişim izniniz yok");
      if (!(await c.db.query("SELECT 1 FROM odeme_tanimi WHERE ad = $1 AND (firma_id IS NULL OR firma_id = $2) AND net_mi AND baslangic <= $3", [e.kalem, firmaId, e.donem])).rowCount) throw hata422(`Bordroda “${String(e.kalem)}” adında net ödeme kalemi yok (Parametreler > Ödeme tanımları)`);
      const [yil, ay] = String(e.donem).split("-").map(Number) as [number, number];
      await islem(c.db, (q) => oner(q, { modul: "otomasyon", id: kaynakId, surum: 1 }, [{ firmaId, personelId: Number(e.personelId), yil, ay, kalem: String(e.kalem), netKurus: kurus(e.tutar), dokumBaglantisi: not }], { kullanici: k.kullaniciAdi, ip: c.ip }));
      return { sonuc: `Bordro önerisi gönderildi (${tl(kurus(e.tutar))} TL, ${String(e.donem)})` };
    }
    default: throw hata422(`Bilinmeyen eylem: ${e.tur}`);
  }
}

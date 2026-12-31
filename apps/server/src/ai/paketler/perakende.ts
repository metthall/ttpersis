/**
 * Perakende & 100 Mağaza Analitiği / Toplu Motor Simülasyonu araç paketi (32 araç).
 * Simülasyonlar `@bordro/motor` `hesapla()` fonksiyonuyla kuruşu kuruşuna yapılır; veritabanına yazmaz.
 */
import { D, Decimal, hesapla, parametre, r2 } from "@bordro/motor";
import { z } from "zod";
import { arac, ay, firma, id, kanal, tutar, yil, type Arac } from "../arac-ortak.js";

const MODUL = "Perakende & Simülasyon";

interface BordroSimSatir {
  ucretKurus: number;
  ucretSekli?: string;
  grup?: string;
  devirMatrah?: string | number;
  auDevirMatrah?: string | number;
  engelliDerece?: 1 | 2 | 3 | null;
  puantaj?: { primGunu?: number };
}

const satirAylikUcret = (s: BordroSimSatir): Decimal =>
  s.ucretSekli === "GÜNLÜK" ? D(s.ucretKurus).div(100).mul(30) : D(s.ucretKurus).div(100);

const satirOrtak = (s: BordroSimSatir) => ({
  grup: s.grup,
  primGunu: s.puantaj?.primGunu ?? 30,
  devirMatrah: D(s.devirMatrah ?? 0).toFixed(2),
  auDevirMatrah: D(s.auDevirMatrah ?? 0).toFixed(2),
  ...(s.engelliDerece ? { engelliDerece: s.engelliDerece } : {}),
});

export const PERAKENDE_ARACLARI: Record<string, Arac> = {
  toplu_zam_simulasyonu: arac({
    modul: MODUL, etiket: "Toplu zam maliyet simülatörü", sayfa: "ucretlendirme",
    girdi: z.object({ firmaId: id, yil, ay, zamYuzde: z.number().min(-30).max(200), istisnaOrani: z.enum(["0", "0.02", "0.05"]).default("0.02") }),
    aciklama: "Firmanın mevcut bordro/personel ücretlerine verilen oranda zam yapılsaydı toplam işveren maliyetinin ne olacağını TS bordro motoruyla kuruşu kuruşuna simüle eder. Hiçbir yere yazmaz.",
    async yurut(c, g) {
      const b = await kanal<{ satirlar: BordroSimSatir[] }>(c, "bordro:getir", g.firmaId, g.yil, g.ay);
      let eskiTop = D(0), yeniTop = D(0), kisi = 0, gunlukUcretliSayisi = 0;
      const carpan = D(1).plus(D(g.zamYuzde).div(100));
      for (const s of b.satirlar) {
        if (!s.ucretKurus || s.ucretKurus <= 0) continue;
        if (s.ucretSekli === "GÜNLÜK") gunlukUcretliSayisi++;
        const net = satirAylikUcret(s);
        const ortak = satirOrtak(s);
        const eski = hesapla({ yil: g.yil, ay: g.ay, ucret: net.toFixed(2), isverenIstisnaOrani: g.istisnaOrani, ...ortak });
        const yeni = hesapla({ yil: g.yil, ay: g.ay, ucret: net.mul(carpan).toFixed(2), isverenIstisnaOrani: g.istisnaOrani, ...ortak });
        eskiTop = eskiTop.plus(eski.toplamMaliyet);
        yeniTop = yeniTop.plus(yeni.toplamMaliyet);
        kisi++;
      }
      const fark = r2(yeniTop.minus(eskiTop));
      return {
        firmaId: g.firmaId,
        donem: `${g.yil}-${String(g.ay).padStart(2, "0")}`,
        kisiSayisi: kisi,
        gunlukUcretliSayisi,
        zamYuzde: g.zamYuzde,
        eskiAylikMaliyet: r2(eskiTop).toFixed(2),
        yeniAylikMaliyet: r2(yeniTop).toFixed(2),
        aylikFark: fark.toFixed(2),
        yillikTahminiFark: r2(fark.mul(12)).toFixed(2),
        ...(gunlukUcretliSayisi > 0 ? { acikNot: `Günlük ücretli ${gunlukUcretliSayisi} kişi ×30 aylık eşdeğeriyle simüle edildi.` } : {}),
      };
    },
  }),
  toplu_prim_simulasyonu: arac({
    modul: MODUL, etiket: "Toplu prim maliyet simülatörü", sayfa: "prim",
    girdi: z.object({ yil, ay, kisiSayisi: z.number().int().min(1).max(5000), ortalamaMevcutNet: tutar, kisiBasiNetPrim: tutar }),
    aciklama: "Belirtilen sayıda çalışana kişi başı net prim verilmesinin toplam işveren maliyetini TS motoruyla simüle eder.",
    async yurut(_c, g) {
      const baz = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ortalamaMevcutNet });
      const ek = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ortalamaMevcutNet, odemeler: [{ ad: "TEŞVİK PRİMİ", tutar: g.kisiBasiNetPrim, brutMu: false, sgkLi: true }] });
      const birim = r2(ek.toplamMaliyet.minus(baz.toplamMaliyet));
      return { kisiSayisi: g.kisiSayisi, toplamNetPrim: r2(D(g.kisiBasiNetPrim).mul(g.kisiSayisi)).toFixed(2), kisiBasiMaliyet: birim.toFixed(2), toplamIsverenMaliyeti: r2(birim.mul(g.kisiSayisi)).toFixed(2) };
    },
  }),
  tesvik_degisim_simulasyonu: arac({
    modul: MODUL, etiket: "Teşvik %2↔%5 değişim simülatörü", sayfa: "beyanname",
    girdi: z.object({ firmaId: id, yil, ay }),
    aciklama: "Firmadaki tüm çalışanlarda %2 ve %5 işveren SGK indirimi arasındaki aylık ve yıllık toplam farkı motorla hesaplar.",
    async yurut(c, g) {
      const b = await kanal<{ satirlar: BordroSimSatir[] }>(c, "bordro:getir", g.firmaId, g.yil, g.ay);
      let m2 = D(0), m5 = D(0), kisi = 0, gunlukUcretliSayisi = 0;
      for (const s of b.satirlar) {
        if (!s.ucretKurus || s.ucretKurus <= 0) continue;
        if (s.ucretSekli === "GÜNLÜK") gunlukUcretliSayisi++;
        const net = satirAylikUcret(s).toFixed(2);
        const ortak = satirOrtak(s);
        m2 = m2.plus(hesapla({ yil: g.yil, ay: g.ay, ucret: net, isverenIstisnaOrani: "0.02", ...ortak }).toplamMaliyet);
        m5 = m5.plus(hesapla({ yil: g.yil, ay: g.ay, ucret: net, isverenIstisnaOrani: "0.05", ...ortak }).toplamMaliyet);
        kisi++;
      }
      const fark = r2(m2.minus(m5));
      return {
        kisiSayisi: kisi,
        gunlukUcretliSayisi,
        maliyetYuzde2: r2(m2).toFixed(2),
        maliyetYuzde5: r2(m5).toFixed(2),
        aylikFark: fark.toFixed(2),
        yillikFark: r2(fark.mul(12)).toFixed(2),
        ...(gunlukUcretliSayisi > 0 ? { acikNot: `Günlük ücretli ${gunlukUcretliSayisi} kişi ×30 aylık eşdeğeriyle simüle edildi.` } : {}),
      };
    },
  }),
  asgari_ucret_artis_etkisi: arac({
    modul: MODUL, etiket: "Asgari ücret artış etkisi", sayfa: "ucretlendirme",
    girdi: z.object({ yil, ay, kisiSayisi: z.number().int().min(1), yeniAsgariBrut: tutar }),
    aciklama: "Yeni brüt asgari ücret senaryosunun mevcut SGK/asgari maliyetle farkını tahmin eder.",
    async yurut(_c, g) {
      const p = parametre(g.yil, g.ay);
      const eskiMaliyet = r2(p.asgariBrut.mul(D(1).plus(p.gruplar.NORMAL!.isverenSgk).plus(p.gruplar.NORMAL!.isverenIssizlik).minus("0.02")));
      const yeniMaliyet = r2(D(g.yeniAsgariBrut).mul(D(1).plus(p.gruplar.NORMAL!.isverenSgk).plus(p.gruplar.NORMAL!.isverenIssizlik).minus("0.02")));
      const fark = r2(yeniMaliyet.minus(eskiMaliyet));
      return { eskiAsgariBrut: p.asgariBrut.toFixed(2), yeniAsgariBrut: g.yeniAsgariBrut.toFixed(2), kisiBasiMaliyetFarki: fark.toFixed(2), toplamAylikFark: r2(fark.mul(g.kisiSayisi)).toFixed(2), acikNot: "AÇIK: Yasal parametre değişimlerinde kesin hesap için yeni yıl parametre seti girilir." };
    },
  }),
  kadro_ekleme_maliyet_simulasyonu: arac({
    modul: MODUL, etiket: "Yeni kadro ekleme maliyeti", sayfa: "normKadro",
    girdi: z.object({ yil, ay, kisiSayisi: z.number().int().min(1).max(500), aylikNetUcret: tutar, aySayisi: z.number().int().min(1).max(12).default(12) }),
    aciklama: "Mağaza/depo kadrosuna yeni çalışan eklemenin aylık ve dönemlik işveren maliyetini TS motoruyla verir.",
    async yurut(_c, g) {
      const s = hesapla({ yil: g.yil, ay: g.ay, ucret: g.aylikNetUcret });
      return { kisiBasiAylik: s.toplamMaliyet.toFixed(2), toplamAylik: r2(s.toplamMaliyet.mul(g.kisiSayisi)).toFixed(2), toplamDonem: r2(s.toplamMaliyet.mul(g.kisiSayisi).mul(g.aySayisi)).toFixed(2) };
    },
  }),
  mesai_azaltma_tasarruf_simulasyonu: arac({
    modul: MODUL, etiket: "Fazla mesai azaltma tasarrufu", sayfa: "mesai",
    girdi: z.object({ yil, ay, ortalamaNet: tutar, mevcutFmSaat: z.number().min(0), hedefFmSaat: z.number().min(0) }),
    aciklama: "Fazla mesai saatini düşürmenin işveren maliyetindeki tasarrufunu TS bordro motoruyla hesaplar.",
    async yurut(_c, g) {
      const a = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ortalamaNet, fm1Saat: g.mevcutFmSaat });
      const b = hesapla({ yil: g.yil, ay: g.ay, ucret: g.ortalamaNet, fm1Saat: g.hedefFmSaat });
      return { mevcutMaliyet: a.toplamMaliyet.toFixed(2), hedefMaliyet: b.toplamMaliyet.toFixed(2), aylikTasarruf: r2(a.toplamMaliyet.minus(b.toplamMaliyet)).toFixed(2) };
    },
  }),
  yan_hak_paket_simulasyonu: arac({
    modul: MODUL, etiket: "Yan hak paketi bütçe simülatörü", sayfa: "yhOzet",
    girdi: z.object({ kisiSayisi: z.number().int().min(1), yemekAylik: tutar.default(0), yolAylik: tutar.default(0), saglikAylik: tutar.default(0), digerAylik: tutar.default(0) }),
    aciklama: "Yemek, yol, TSS ve diğer yan hak paketinin kişi başı, aylık ve yıllık toplam maliyetini çıkarır.",
    async yurut(_c, g) {
      const kisiBasi = r2(D(g.yemekAylik).plus(g.yolAylik).plus(g.saglikAylik).plus(g.digerAylik));
      return { kisiBasiAylik: kisiBasi.toFixed(2), toplamAylik: r2(kisiBasi.mul(g.kisiSayisi)).toFixed(2), toplamYillik: r2(kisiBasi.mul(g.kisiSayisi).mul(12)).toFixed(2) };
    },
  }),
  yillik_butce_projeksiyonu: arac({
    modul: MODUL, etiket: "12 aylık personel bütçesi", sayfa: "konsolide",
    girdi: z.object({ yil, kisiSayisi: z.number().int().min(1), ortalamaNet: tutar, ikramiyeSayisi: z.number().min(0).max(4).default(0) }),
    aciklama: "12 ay boyunca artan vergi dilimlerini dikkate alarak kümülatif yıllık personel bütçesini motorla tahmin eder.",
    async yurut(_c, g) {
      let devir = D(0), auDevir = D(0), top = D(0);
      for (let m = 1; m <= 12; m++) {
        const s = hesapla({ yil: g.yil, ay: m, ucret: g.ortalamaNet, devirMatrah: devir, auDevirMatrah: auDevir });
        const p = parametre(g.yil, m);
        devir = devir.plus(s.gvMatrahi);
        auDevir = auDevir.plus(p.asgariGvMatrahi);
        top = top.plus(s.toplamMaliyet);
      }
      const aylikOrt = top.div(12);
      const ikramiyeEk = aylikOrt.mul(g.ikramiyeSayisi);
      return { kisiBasiYillik: r2(top.plus(ikramiyeEk)).toFixed(2), toplamYillikButce: r2(top.plus(ikramiyeEk).mul(g.kisiSayisi)).toFixed(2) };
    },
  }),
  magaza_maliyet_ciro_orani: arac({ modul: MODUL, etiket: "Mağaza maliyet/ciro oranı", sayfa: "reelMaliyet", girdi: z.object({ firmaId: firma, yil, ay }), aciklama: "Mağaza Reel Maliyet ekranından personel maliyeti / ciro oranlarını getirir.", yurut: (c, g) => kanal(c, "muhasebe:reel", g.firmaId, g.yil, g.ay) }),
  magaza_fte_basi_satis: arac({ modul: MODUL, etiket: "Mağaza FTE başı satış", sayfa: "satisGecmisi", girdi: z.object({ firmaId: firma, yil, ay }), aciklama: "Satış performansı ve kişi başı ciro verisini okur.", yurut: (c, g) => kanal(c, "satis:performans", g.firmaId, g.yil, g.ay) }),
  magaza_m2_verimlilik: arac({ modul: MODUL, etiket: "Mağaza m² / norm verimlilik", sayfa: "normKadro", girdi: z.object({ yil, ay }), aciklama: "Norm Kadro ekranından mağaza m², norm, fiili ve doluluk verilerini okur.", yurut: (c, g) => kanal(c, "puantaj:normKadro", g.yil, g.ay) }),
  bolge_kiyas_karnesi: arac({ modul: MODUL, etiket: "Bölge/mağaza maliyet kıyası", sayfa: "konsolide", girdi: z.object({ yil, ay }), aciklama: "Konsolide Maliyet verisini bölge ve firma kırılımıyla getirir.", yurut: (c, g) => kanal(c, "muhasebe:konsolide", null, g.yil, g.ay) }),
  magaza_en_karli_maliyetli: arac({ modul: MODUL, etiket: "En maliyetli / verimli mağazalar", sayfa: "reelMaliyet", girdi: z.object({ yil, ay }), aciklama: "Mağazaları personel maliyeti ve verimlilik oranlarıyla karşılaştırmak için reel maliyet verisini verir.", yurut: (c, g) => kanal(c, "muhasebe:reel", null, g.yil, g.ay) }),
  magaza_kota_dagilimi: arac({ modul: MODUL, etiket: "Mağaza kota dağılımı", sayfa: "prim", girdi: z.object({ firmaId: id, yil, ay }), aciklama: "Seçili firmanın prim ve kota gerçekleşme özetini getirir.", yurut: (c, g) => kanal(c, "prim:ay", g.firmaId, g.yil, g.ay) }),
  magaza_mesai_ciro_verimlilik: arac({
    modul: MODUL, etiket: "Mesai / ciro verimlilik oranı", sayfa: "reelMaliyet",
    girdi: z.object({ ciro: tutar, mesaiMaliyeti: tutar, mesaiSaat: z.number().min(0) }),
    aciklama: "Fazla mesai harcamasının mağaza cirosuna oranını ve saat başı ciro katkısını hesaplar.",
    async yurut(_c, g) { return { mesaiCiroOranYuzde: g.ciro > 0 ? r2(D(g.mesaiMaliyeti).div(g.ciro).mul(100)).toFixed(2) : "0", saatBasiCiro: g.mesaiSaat > 0 ? r2(D(g.ciro).div(g.mesaiSaat)).toFixed(2) : "0" }; },
  }),
  magaza_destek_isgucu_dengesi: arac({ modul: MODUL, etiket: "Mağazalar arası destek dengesi", sayfa: "normKadro", girdi: z.object({ yil, ay }), aciklama: "Norm Kadro içindeki mağazalar arası PDKS destek (ödünç işgücü) günlerini getirir.", yurut: (c, g) => kanal(c, "puantaj:normKadro", g.yil, g.ay) }),
  magaza_gizli_acik_etkisi: arac({ modul: MODUL, etiket: "Gizli pozisyon açığı taraması", sayfa: "normKadro", girdi: z.object({ yil, ay }), aciklama: "Toplam kadro tam görünse bile görev bazlı eksiği olan mağazaları listeler.", async yurut(c, g) { const v = await kanal<{ lokasyonlar: Array<{ ad: string; gizliAcik?: boolean; norm: number; fiili: number }> }>(c, "puantaj:normKadro", g.yil, g.ay); return { gizliAcikli: v.lokasyonlar.filter((x) => x.gizliAcik) }; } }),
  magaza_mevsimsel_kadro: arac({ modul: MODUL, etiket: "Mevsimsel kadro ihtiyacı", sayfa: "normKadro", girdi: z.object({ normalKadro: z.number().int().min(1), sezonCarpani: z.number().min(0.5).max(3).default(1.25) }), aciklama: "Kampanya/sezon yoğunluğuna göre önerilen geçici kadro sayısını hesaplar.", async yurut(_c, g) { const hedef = Math.ceil(g.normalKadro * g.sezonCarpani); return { normalKadro: g.normalKadro, sezonCarpani: g.sezonCarpani, hedefKadro: hedef, ekIhtiyac: Math.max(0, hedef - g.normalKadro) }; } }),
  magaza_acilis_kapanis_modeli: arac({
    modul: MODUL, etiket: "Yeni mağaza kadro bütçe modeli", sayfa: "reelMaliyet",
    girdi: z.object({ yil, ay, mudurSayisi: z.number().int().default(1), mudurNet: tutar, satisDanismaniSayisi: z.number().int().default(4), danismanNet: tutar }),
    aciklama: "Yeni açılacak mağazanın aylık ve yıllık toplam personel maliyetini TS motoruyla modeller.",
    async yurut(_c, g) {
      const m = hesapla({ yil: g.yil, ay: g.ay, ucret: g.mudurNet }).toplamMaliyet.mul(g.mudurSayisi);
      const d = hesapla({ yil: g.yil, ay: g.ay, ucret: g.danismanNet }).toplamMaliyet.mul(g.satisDanismaniSayisi);
      const top = r2(m.plus(d));
      return { aylikMudurMaliyeti: r2(m).toFixed(2), aylikDanismanMaliyeti: r2(d).toFixed(2), aylikToplam: top.toFixed(2), yillikToplam: r2(top.mul(12)).toFixed(2) };
    },
  }),
  merkez_depo_magaza_dagilimi: arac({ modul: MODUL, etiket: "Merkez/depo/mağaza dağılımı", sayfa: "organizasyon", girdi: z.object({ firmaId: firma }), aciklama: "Organizasyon ve birim dağılım özetini getirir.", yurut: (c, g) => kanal(c, "org:sema", g.firmaId) }),
  magaza_sepet_verimlilik: arac({
    modul: MODUL, etiket: "Belge/sepet ortalaması kıyası", sayfa: "satisGecmisi",
    girdi: z.object({ ciro: tutar, belgeSayisi: z.number().int().min(1), personelSayisi: z.number().int().min(1) }),
    aciklama: "Fiş/belge ortalaması ve kişi başı belge adedini hesaplar.",
    async yurut(_c, g) { return { belgeOrtalamasi: r2(D(g.ciro).div(g.belgeSayisi)).toFixed(2), kisiBasiBelge: r2(D(g.belgeSayisi).div(g.personelSayisi)).toFixed(1), kisiBasiCiro: r2(D(g.ciro).div(g.personelSayisi)).toFixed(2) }; },
  }),
  taseron_kadrolu_kiyas: arac({ modul: MODUL, etiket: "Taşeron vs kadrolu maliyet özeti", sayfa: "taseron", girdi: z.object({ firmaId: firma, yil, ay }), aciklama: "Taşeron dönemsel maliyet özetini getirir.", yurut: (c, g) => kanal(c, "taseron:ozet", g.firmaId, g.yil, g.ay) }),
  ucret_compa_ratio: arac({
    modul: MODUL, etiket: "Ücret bant Compa-Ratio hesabı", sayfa: "ucretlendirme",
    girdi: z.object({ ucret: tutar, bantOrta: tutar }),
    aciklama: "Çalışan ücretinin görev bandı ortasına oranını (compa-ratio) ve konum yorumunu verir.",
    async yurut(_c, g) {
      const oran = g.bantOrta > 0 ? r2(D(g.ucret).div(g.bantOrta)) : D(0);
      return { compaRatio: oran.toFixed(3), konum: oran.lt("0.9") ? "Bant altı (<0,90)" : oran.gt("1.1") ? "Bant üstü (>1,10)" : "Bant içi (0,90–1,10)" };
    },
  }),
  ucret_sikisma_radari: arac({ modul: MODUL, etiket: "Ücret sıkışması radarı", sayfa: "ucretlendirme", girdi: z.object({ yil, ay }), aciklama: "Ücretlendirme kademe ve bant yapısını getirir.", yurut: (c) => kanal(c, "ucret:yapi") }),
  ucret_denge_ozeti: arac({ modul: MODUL, etiket: "Ücret kararları özeti", sayfa: "ucretlendirme", girdi: z.object({}), aciklama: "Ücretlendirme ekranındaki zam/düzeltme kararlarını listeler.", yurut: (c) => kanal(c, "ucret:kararlar") }),
  turnover_kirilim_analizi: arac({ modul: MODUL, etiket: "Turnover (devir) kırılımı", sayfa: "rapor", girdi: z.object({ firmaId: firma, bas: z.string(), son: z.string() }), aciklama: "Rapor Merkezi turnover raporunu getirir.", yurut: (c, g) => kanal(c, "rapor:getir", g.firmaId, { tur: "turnover", bas: g.bas, son: g.son }) }),
  erken_ayrilma_90gun: arac({
    modul: MODUL, etiket: "90 gün erken ayrılma analizi", sayfa: "personel",
    girdi: z.object({ firmaId: firma }),
    aciklama: "İşe girişten sonraki ilk 90 gün içinde ayrılan çalışanların oranını ve listesini çıkarır.",
    async yurut(c, g) {
      const l = await kanal<Array<{ ad: string; soyad: string; ise_giris?: string | null; isten_cikis?: string | null }>>(c, "kayit:liste", "personel", g.firmaId ? { firma_id: g.firmaId } : {}, ["id"]);
      const ayrilan = l.filter((p) => p.ise_giris && p.isten_cikis);
      const erken = ayrilan.filter((p) => (new Date(`${p.isten_cikis}T12:00:00Z`).getTime() - new Date(`${p.ise_giris}T12:00:00Z`).getTime()) / 86_400_000 <= 90);
      return { toplamAyrilan: ayrilan.length, erken90Gun: erken.length, oranYuzde: ayrilan.length ? Math.round((erken.length / ayrilan.length) * 1000) / 10 : 0, ornek: erken.slice(0, 50).map((p) => ({ ad: `${p.ad} ${p.soyad}`, giris: p.ise_giris, cikis: p.isten_cikis })) };
    },
  }),
  turnover_maliyet_tahmini: arac({
    modul: MODUL, etiket: "İşten ayrılma maliyeti tahmini", sayfa: "kariyer",
    girdi: z.object({ ayrilanSayisi: z.number().int().min(1), ortalamaAylikMaliyet: tutar, yerineAlimKatsayisi: z.number().min(0.5).max(12).default(3) }),
    aciklama: "İşe alım, eğitim ve verim kaybını içeren tahmini yıllık turnover maliyetini hesaplar.",
    async yurut(_c, g) { const birim = r2(D(g.ortalamaAylikMaliyet).mul(g.yerineAlimKatsayisi)); return { kisiBasiTahmini: birim.toFixed(2), toplamTahmini: r2(birim.mul(g.ayrilanSayisi)).toFixed(2), acikNot: "AÇIK: Katsayı perakende sektörü varsayımıdır (tipik 1,5–4 aylık maliyet)." }; },
  }),
  kritik_gorev_yedekleme_riski: arac({ modul: MODUL, etiket: "Kritik görev yedekleme riski", sayfa: "kariyer", girdi: z.object({ firmaId: firma }), aciklama: "Kariyer ve Yedekleme ekranından kritik görev ve halef listesini okur.", yurut: (c) => kanal(c, "kariyer:yedekler") }),
  terfi_hareketlilik_ozeti: arac({ modul: MODUL, etiket: "Kariyer basamakları özeti", sayfa: "kariyer", girdi: z.object({}), aciklama: "Kariyer basamaklarını ve terfi yapısını getirir.", yurut: (c) => kanal(c, "kariyer:adimlar") }),
  performans_ucret_matrisi: arac({ modul: MODUL, etiket: "Performans-zam matrisi", sayfa: "ucretlendirme", girdi: z.object({}), aciklama: "Kariyer ve ücretlendirme yapılarını birlikte okur.", async yurut(c) { const [yapi, adaylar] = await Promise.all([kanal<unknown>(c, "ucret:yapi"), kanal<unknown>(c, "kariyer:adaylar")]); return { yapi, adaylar }; } }),
  kidem_yuku_projeksiyonu: arac({ modul: MODUL, etiket: "Kıdem karşılık yükü", sayfa: "tazminat", girdi: z.object({ firmaId: firma, yil, ay }), aciklama: "Tüm çalışanların bugünkü kıdem/ihbar/izin karşılık yükünü raporlar.", yurut: (c, g) => kanal(c, "rapor:getir", g.firmaId, { tur: "karsilik", bas: `${g.yil}-${String(g.ay).padStart(2, "0")}`, son: `${g.yil}-${String(g.ay).padStart(2, "0")}` }) }),
};

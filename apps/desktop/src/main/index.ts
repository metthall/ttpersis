import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ZirveExcelDosyaOzeti, ZirveKarsilastirmaVerisi, ZirveOnizleme } from "@bordro/db/tipler";
import { zirveOtomatikEslestir } from "@bordro/db/zirve-alanlar";
import { KIDEM_TAVANI, PARAMETRE_SETLERI, hesapla } from "@bordro/motor";
import {
  MIGRASYONLAR, Veritabani, veriKontrolu, istihdamKontrol, yenidenIseGiris, zirveKarsilastir, zirvePuantajAktar, aphbVerisi, aphbXml, aphbDosyalari, muhsgkDosyaAdiG, iso88599, muhsgkXml, cikisGetir, cikisKaydet, cikisOnizle, cikisSil, semaBilgisi, sorguCalistir, aktarimKarsilastir, izinAvansKontrol, icraDosyasiKontrol, arabuluculukBordrodanOner, arabuluculukKaydet, arabuluculukKontrol, taseronKontrol, izinGunuOner, yillikIzinDurumlari, aktarimUygula, anaOzet, anaOzetAyrinti, personelBordroGecmisi, donemKilidiAc, donemKilitle, yilKilidi, kisiKilitleri, kisiKilidi, ekle, getir, guncelle, listele, puantajKaydet, sil,
  zirveSablonKaydet, zirveSablonListe, zirveSablonSil,
  odemeBirinciAc, odemeBirinciSabitle, odemeEksiCoz, odemeEksiGeriAl, odemeKalemSirasiDegistir,
  finansDurumDegistir, finansHareketEkle, finansHareketSil, finansOdemeKaydet, finansOdemeSil, finansRaporTablosu, finansSenkronize, finansTopluOde, maasListesiRaporTablosu,
  yanHakTarifeListe, yemekBakiyeDefteri, yemekDonemleri, yemekMahsupKaydet, yemekMaliyeteAktar, yemekYuklemeHesapla, yemekYuklemeOnayGeriAl, yemekYuklemeOnayla,
  maliyetTicariKaydet, maliyetTicariListe, maliyetTicariTopluKaydet, maliyetYanHakKaydet, maliyetYanHakListe, maliyetYanHakSil,
  raporSablonKaydet, raporSablonSil, raporSablonlari,
  kisiIstihdamlari, kisiKaydet, kisiListe, kisiSenkronizePersonelden, kisiSil, kisiTcAra,
  personelGecmisEkle, personelGecmisListe, personelGecmisSil, personelGuncelle, personelIseGiris, personelNakil, personelSilSonrasi,
  type Kayit,
} from "@bordro/db";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from "electron";
import log from "electron-log/main";
import { YAZMA_KANALLARI, type Api, type Ayarlar, type Kanal, type TabloAdi } from "../shared/api";
import { belgeIsleyicileri, belgeleriUret } from "./belgeler";
import { bordroCiktisi } from "./cikti";
import { cikisDokumu } from "./cikti/cikis";
import { aylikKapanisExcel, yillikMaliyetExcel } from "./cikti/muhasebe";
import { raporExcel, raporPdf } from "./cikti/rapor";
import { terminalPdf } from "./cikti/terminal";
import { dumanTesti } from "./duman";
import { iceIsleyicileri } from "./ice-aktarim";
import { kopyaYayinla, sonKopya } from "./kopya";
import { lokasyonIsleyicileri } from "./lokasyon";
import { Okuyucu } from "./okuyucu";
import { maasListesiKaynagi } from "./maas-modul";
import { markaIsleyicileri } from "./marka";
import { mesaiIsleyicileri } from "./mesai";
import { pdksIsleyicileri } from "./pdks";
import { taseronIsleyicileri } from "./taseron";
import { PythonIsci } from "./python";
import { gunlukYedekGerekli, yedekAl, yedekleriListele, yukseltmeYedegi } from "./yedek";

app.setName("Bordro Modülü");
// npm run dev proje verilerini kullanır. Testler ayrı bir klasör seçebilir.
const veriKlasoru = process.env.BORDRO_VERI_KLASORU ||
  (!app.isPackaged && process.env.ELECTRON_RENDERER_URL
    ? join(app.getAppPath(), "..", "..", "data", "local")
    : undefined);
if (veriKlasoru) {
  mkdirSync(veriKlasoru, { recursive: true });
  app.setPath("userData", veriKlasoru);
}
log.initialize();
log.transports.file.level = "info";

const VARSAYILAN_AYAR: Ayarlar = { mod: "duzenle", kullanici: "yonetici", kopyaKlasoru: null, kopyaAraligiDk: 10, yedekSayisi: 30 };
const ayarDosyasi = () => join(app.getPath("userData"), "ayarlar.json");

function ayarDosyasiniOku(): Ayarlar {
  return existsSync(ayarDosyasi()) ? { ...VARSAYILAN_AYAR, ...JSON.parse(readFileSync(ayarDosyasi(), "utf8")) } : { ...VARSAYILAN_AYAR };
}

function etkinAyarlar(): Ayarlar {
  const ayar = ayarDosyasiniOku();
  // Komut satırı (dosyayı değiştirmez): --goruntule  --kopya-klasoru=Y:\Bordro
  if (process.argv.includes("--goruntule")) ayar.mod = "goruntule";
  const k = process.argv.find((a) => a.startsWith("--kopya-klasoru="));
  if (k) ayar.kopyaKlasoru = k.split("=")[1] ?? null;
  return ayar;
}

const ayarlar = etkinAyarlar();
const python = new PythonIsci();
/** Faz 10: okunan Zirve karşılaştırma verileri (dosya yolu -> veri; son 3 dosya). Kişisel veri, yalnız bellekte. */
const zirveVerileri = new Map<string, ZirveKarsilastirmaVerisi>();
const zirveVerisi = (anahtar: string) => {
  const v = zirveVerileri.get(anahtar);
  if (!v) throw new Error("Zirve dosyası yeniden okunmalı (uygulama yeniden başlatıldı).");
  return v;
};
const yedekKlasoru = () => join(app.getPath("userData"), "yedekler");
let vt: Veritabani;
let sonKopyaYolu: string | null = null;
/** Hesap ağırlıklı okumalar ayrı iş parçacığında; ana süreç donmaz. */
const okuyucu = new Okuyucu(() => vt);
/** Veritabanına yazan kanallar: süren okumalar bitince çalışır (okuyucu.yaz). */
const SIRALI_YAZMALAR: ReadonlySet<Kanal> = new Set([
  "kayit:ekle", "kayit:guncelle", "kayit:sil", "bordro:puantajKaydet", "bordro:kilitle", "bordro:kilidiAc", "bordro:yilKilidi", "bordro:kisiKilidi", "aktarim:uygula",
  "aktarim:eslesmeKaydet", "aktarim:eslesmeSil",
  "zirve:puantajAktar", "personel:yenidenGiris", "kisi:kaydet", "kisi:sil", "kisi:ozlukEkle", "personel:iseGiris", "personel:nakil", "personel:gecmisEkle", "personel:gecmisSil",
  "uygulama:geriYukle", "cikis:kaydet", "cikis:sil",
  "tazminat:eskiTaslak", "tazminat:sil", "tazminat:kaydet", "tazminat:durum",
  "ice:uygula", "ice:eslesmeKaydet", "ice:eslesmeSil", "marka:kaydet", "marka:logoSil",
  "pdks:uygula", "pdks:aktarimSil", "pdks:eslestir", "pdks:eslesmeKaydet", "pdks:eslesmeSil", "pdks:kadroTasi", "puantaj:normKadroAta", "puantaj:kadroKarar",
  "norm:hedefKaydet", "norm:donemKopyala", "norm:gorevKaydet", "norm:gorevSil", "norm:talepKaydet", "norm:talepSil", "norm:excelUygula",
  "lokasyon:tipKaydet", "lokasyon:tipSil", "lokasyon:grupKaydet", "lokasyon:grupSil", "lokasyon:grupUyeleri",
  "lokasyon:kaynakKaydet", "lokasyon:kaynakSil", "lokasyon:eslesmeHucreKaydet", "lokasyon:eslesmeTopluKaydet",
  "puantaj:kurallarKaydet", "puantaj:duzelt", "puantaj:duzeltmeSil", "puantaj:kirpmaKarar", "eksikGun:onayla", "eksikGun:geriAl",
  "mesai:kurallarKaydet", "mesai:depoyaYaz", "mesai:mahsup", "mesai:excelKaydet", "mesai:excelSil", "mesai:onayla", "mesai:onayGeriAl",
  "odeme:kalemSirasi", "odeme:birinciSabitle", "odeme:birinciAc", "odeme:eksiCoz", "odeme:eksiGeriAl",
  "hukuk:arabuluculukKaydet",
  "icra:kesintiKaydet", "icra:kesintiSil", "icra:kapamaYukle", "icra:kapamaSil", "icra:gecmisExcelUygula",
  "finans:senkronize", "finans:kaydet", "finans:sil", "finans:durum", "finans:hareketEkle", "finans:hareketSil", "finans:topluOde",
  "muhasebe:yanHakKaydet", "muhasebe:yanHakSil", "muhasebe:ticariKaydet", "muhasebe:ticariToplu",
  "rapor:sablonKaydet", "rapor:sablonSil",
]);

function veritabaniAc(): Veritabani {
  if (ayarlar.mod === "goruntule") {
    const yol = ayarlar.kopyaKlasoru ? sonKopya(ayarlar.kopyaKlasoru) : null;
    if (!yol) throw new Error("Görüntüleme modu: ortak klasörde yayınlanmış kopya bulunamadı (Ayarlar > Kopya klasörü).");
    return new Veritabani(yol, { saltOkunur: true, kullanici: ayarlar.kullanici });
  }
  const v = new Veritabani(join(app.getPath("userData"), "bordro.db"), { kullanici: ayarlar.kullanici });
  // Var olan veritabanında bekleyen şema yükseltmesi varsa önce yedek; yedek alınamazsa yükseltme yapılmaz.
  const hedefSurum = Math.max(...MIGRASYONLAR.map((m) => m.surum));
  if (v.surum > 0 && v.surum < hedefSurum) {
    const eski = v.surum;
    try {
      const yol = yukseltmeYedegi(v, yedekKlasoru(), hedefSurum);
      log.info(`şema yükseltmesi öncesi yedek (v${eski} → v${hedefSurum}): ${yol}`);
    } catch (e) {
      v.kapat();
      throw new Error(`Şema yükseltmesi öncesi yedek alınamadı, yükseltme yapılmadı: ${String(e)}`);
    }
  }
  const uygulanan = v.migrasyonUygula();
  if (uygulanan.length) log.info(`migration uygulandı: ${uygulanan.join(", ")}`);
  return v;
}

async function kopyaAl(): Promise<string | null> {
  if (ayarlar.mod !== "duzenle" || !ayarlar.kopyaKlasoru) return null;
  sonKopyaYolu = await kopyaYayinla(vt, ayarlar.kopyaKlasoru);
  log.info(`görüntüleyici kopyası: ${sonKopyaYolu}`);
  return sonKopyaYolu;
}

/** Tablo bazlı tutarlılık kuralları (DB kısıtlarının ifade edemediği). */
function kayitDogrula(tablo: TabloAdi, kayit: Kayit | null, id?: number): void {
  if (tablo === "izin" || tablo === "avans") {
    izinAvansKontrol(vt, tablo, null, kayit, id);
    return;
  }
  if (tablo === "icra_dosyasi") {
    icraDosyasiKontrol(vt, kayit, id);
    return;
  }
  if (tablo === "arabuluculuk") {
    arabuluculukKontrol(vt, kayit, id);
    return;
  }
  if (tablo.startsWith("taseron_")) {
    taseronKontrol(vt, tablo, kayit, id);
    return;
  }
  if (tablo === "istihdam_gecmisi") {
    istihdamKontrol(vt, kayit, id);
    return;
  }
  if (!kayit) return;
  if (tablo === "personel" && ("sube_id" in kayit || "firma_id" in kayit)) {
    const mevcut = id ? getir<Kayit>(vt, "personel", id) : undefined;
    const firmaId = kayit.firma_id ?? mevcut?.firma_id;
    const subeId = kayit.sube_id ?? mevcut?.sube_id;
    const sube = getir<{ firma_id: number }>(vt, "sube", Number(subeId));
    if (!sube || sube.firma_id !== Number(firmaId)) throw new Error("Seçilen şube bu firmaya ait değil");
  }
  if (tablo === "personel" && kayit.lokasyon_id != null) {
    const lok = getir<{ id: number }>(vt, "lokasyon", Number(kayit.lokasyon_id));
    if (!lok) throw new Error("Seçilen lokasyon bulunamadı");
  }
}

/** SQLite hata metinlerini kullanıcıya anlaşılır Türkçe mesaja çevirir. */
function hataCevir(e: unknown): Error {
  const m = e instanceof Error ? e.message : String(e);
  if (/FOREIGN KEY constraint failed/i.test(m)) return new Error("Bu kayda bağlı başka kayıtlar var (ör. şubenin personeli); önce onları kaldırın.");
  if (/UNIQUE constraint failed: kisi\.tc_kimlik_no/i.test(m)) return new Error("Bu TC kimlik numarasıyla zaten bir kişi kartı var.");
  if (/UNIQUE constraint failed: personel\.firma_id, (?:personel\.sube_id, )?personel\.(?:tc_kimlik_no|kisi_id)|ux_personel_tc|ux_personel_aktif_tc|ux_personel_aktif_kisi/i.test(m)) {
    return new Error("Bu kişi bu şubede zaten aktif çalışıyor.");
  }
  if (/UNIQUE constraint failed: firma\.kod/i.test(m)) return new Error("Bu tanıtıcı adla bir firma zaten var.");
  if (/UNIQUE constraint failed: sube\./i.test(m)) return new Error("Bu firmada aynı kodla bir şube zaten var.");
  if (/UNIQUE constraint failed: lokasyon\.|ux_lokasyon_kod/i.test(m)) return new Error("Bu kodla zaten bir lokasyon kayıtlı (kodlar tüm firmalar genelinde tekildir).");
  if (/UNIQUE constraint failed|ux_(odeme|kesinti)_tanimi/i.test(m)) return new Error("Aynı dönem ve adla bir tanım zaten var.");
  if (/CHECK constraint failed/i.test(m)) return new Error(`Geçersiz değer: ${m.replace(/.*CHECK constraint failed: ?/i, "")}`);
  return e instanceof Error ? e : new Error(m);
}

type Isleyiciler = {
  [K in Kanal]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

const sunucuyaOzgu = (ad: string): never => { throw new Error(`${ad} yalnız sunucu sürümünde kullanılabilir.`); };

const isleyiciler: Isleyiciler = {
  "maasOdeme:donemBloke": () => sunucuyaOzgu('Dönem maaş blokesi'),
  "finans:maasDagilimi": () => sunucuyaOzgu('Kişi bazında finans eşlemesi'),
  "tazminat:eskiTaslak": () => sunucuyaOzgu('Tazminat bordrosu'),
  "tazminat:sil": () => sunucuyaOzgu('Tazminat bordrosu'),
  "tazminat:onizle": () => sunucuyaOzgu('Tazminat bordrosu'),
  "tazminat:liste": () => sunucuyaOzgu('Tazminat bordrosu'),
  "tazminat:getir": () => sunucuyaOzgu('Tazminat bordrosu'),
  "tazminat:kaydet": () => sunucuyaOzgu('Tazminat bordrosu'),
  "tazminat:durum": () => sunucuyaOzgu('Tazminat bordrosu'),
  ...belgeIsleyicileri(() => vt, python, () => ayarlar.mod !== "goruntule"),
  ...markaIsleyicileri(() => vt),
  ...iceIsleyicileri(() => vt, python, async () => (await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi)).dosya),
  ...lokasyonIsleyicileri(() => vt, python),
  ...mesaiIsleyicileri(() => vt, python, okuyucu, async () => (await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi)).dosya),
  ...pdksIsleyicileri(() => vt, python, async () => (await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi)).dosya),
  ...taseronIsleyicileri(() => vt, python, async () => (await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi)).dosya),
  "uygulama:bilgi": () => ({
    surum: app.getVersion(), mod: ayarlar.mod, vtYolu: vt.yol, vtSurum: vt.surum, kullanici: ayarlar.kullanici,
    kopyaKlasoru: ayarlar.kopyaKlasoru, sonKopya: sonKopyaYolu,
    electron: process.versions.electron, node: process.versions.node,
  }),
  "uygulama:kopyaAl": () => kopyaAl(),
  "uygulama:yedekAl": () => yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi),
  "uygulama:yedekler": () => yedekleriListele(yedekKlasoru()),
  "ayar:oku": () => ayarDosyasiniOku(),
  "ayar:kaydet": (ayar) => {
    const temiz: Ayarlar = {
      ...VARSAYILAN_AYAR, ...ayar,
      kullanici: ayar.kullanici.trim() || "yonetici",
      kopyaAraligiDk: Math.max(1, Math.round(ayar.kopyaAraligiDk)),
      yedekSayisi: Math.max(1, Math.round(ayar.yedekSayisi)),
    };
    writeFileSync(ayarDosyasi(), JSON.stringify(temiz, null, 2));
  },
  "motor:hesapla": (girdi) => JSON.parse(JSON.stringify(hesapla(girdi))),
  "motor:parametreler": () => JSON.parse(JSON.stringify({ setler: PARAMETRE_SETLERI, kidemTavani: KIDEM_TAVANI })),
  "kayit:liste": ((tablo: TabloAdi, filtre = {}, sira = ["id"]) => listele(vt, tablo, filtre, sira)) as Isleyiciler["kayit:liste"],
  "kayit:ekle": ((tablo: TabloAdi, kayit: Kayit) => {
    kayitDogrula(tablo, kayit);
    const id = ekle(vt, tablo, kayit);
    if (tablo === "personel") kisiSenkronizePersonelden(vt, id, "ELLE");
    return id;
  }) as Isleyiciler["kayit:ekle"],
  "kayit:guncelle": ((tablo: TabloAdi, id: number, degisiklik: Kayit) => {
    kayitDogrula(tablo, degisiklik, id);
    if (tablo === "personel") personelGuncelle(vt, id, degisiklik, "ELLE");
    else guncelle(vt, tablo, id, degisiklik);
  }) as Isleyiciler["kayit:guncelle"],
  "kayit:sil": (tablo, id) => {
    kayitDogrula(tablo, null, id);
    const kisiId = tablo === "personel" ? (getir<{ kisi_id: number | null }>(vt, "personel", id)?.kisi_id ?? null) : null;
    sil(vt, tablo, id);
    if (tablo === "personel") personelSilSonrasi(vt, kisiId);
  },
  "izin:liste": (firmaId, yil) => vt.tum(
    `SELECT i.*, p.ad, p.soyad, f.kod AS firma_kod, s.kod AS sube_kod, l.ad AS lokasyon_ad
     FROM izin i JOIN personel p ON p.id = i.personel_id JOIN firma f ON f.id = p.firma_id
     LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND i.baslangic <= :son AND i.bitis >= :bas ORDER BY i.baslangic DESC, p.ad, p.soyad`,
    { f: firmaId, bas: `${yil}-01-01`, son: `${yil}-12-31` }),
  "avans:liste": (firmaId, yil) => vt.tum(
    `SELECT a.*, p.ad, p.soyad, f.kod AS firma_kod, s.kod AS sube_kod, l.ad AS lokasyon_ad
     FROM avans a JOIN personel p ON p.id = a.personel_id JOIN firma f ON f.id = p.firma_id
     LEFT JOIN sube s ON s.id = p.sube_id LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
     WHERE (:f IS NULL OR p.firma_id = :f) AND substr(a.kesinti_donemi, 1, 4) = :y ORDER BY a.kesinti_donemi DESC, a.tarih DESC, p.ad, p.soyad`,
    { f: firmaId, y: String(yil) }),
  "izin:yillik": (firmaId, tarih, personelId) => yillikIzinDurumlari(vt, firmaId, tarih, personelId),
  "izin:gunOner": (tur, baslangic, bitis) => izinGunuOner(tur, baslangic, bitis),
  "cikis:getir": (personelId) => cikisGetir(vt, personelId),
  "cikis:onizle": (personelId, girdi) => cikisOnizle(vt, personelId, girdi),
  "cikis:kaydet": (personelId, girdi) => cikisKaydet(vt, personelId, girdi),
  "cikis:sil": (personelId) => cikisSil(vt, personelId),
  "cikis:dokum": (personelId) => cikisDokumu(vt, personelId, { pencere: BrowserWindow.getFocusedWindow() }),
  "beyanname:aphb": (firmaId, yil, ay) => okuyucu.oku("aphb", firmaId, yil, ay),
  "beyanname:muhsgk": (firmaId, yil, ay) => okuyucu.oku("muhsgk", firmaId, yil, ay),
  "beyanname:aphbXml": async (firmaId, yil, ay, subeId) => {
    const v = await okuyucu.oku("aphb", firmaId, yil, ay);
    const subeler = v.subeler.filter((s) => subeId == null || s.subeId === subeId);
    if (!subeler.length) throw new Error("Bu ay bordrosu olan şube yok");
    const ops: Electron.OpenDialogOptions = { title: "e-Bildirge XML dosyalarının kaydedileceği klasör", properties: ["openDirectory", "createDirectory"] };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showOpenDialog(w, ops) : await dialog.showOpenDialog(ops);
    if (r.canceled || !r.filePaths[0]) return null;
    return aphbXmlYaz(vt, firmaId, v, subeler.map((s) => s.subeId), r.filePaths[0]);
  },
  "rapor:getir": (firmaId, i) => okuyucu.oku("rapor", firmaId, i),
  "rapor:excel": async (firmaId, rapor, seciliKolonlar) => {
    const f = firmaId != null
      ? vt.tek<{ kod: string; unvan: string }>("SELECT kod, unvan FROM firma WHERE id = :f", { f: firmaId })
      : null;
    const ops: Electron.SaveDialogOptions = {
      title: "Excel olarak kaydet", filters: [{ name: "Excel", extensions: ["xlsx"] }],
      defaultPath: `${f?.kod ?? "TumFirmalar"} ${rapor.baslik}.xlsx`.replace(/[\\/:*?"<>|]/g, "_"),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await raporExcel(rapor, f?.unvan ?? "Tüm Firmalar", seciliKolonlar));
    return r.filePath;
  },
  "rapor:pdf": async (firmaId, rapor, seciliKolonlar) => {
    const f = firmaId != null
      ? vt.tek<{ kod: string }>("SELECT kod FROM firma WHERE id = :f", { f: firmaId })
      : null;
    const ops: Electron.SaveDialogOptions = {
      title: "PDF olarak kaydet", filters: [{ name: "PDF", extensions: ["pdf"] }],
      defaultPath: `${f?.kod ?? "TumFirmalar"} ${rapor.baslik}.pdf`.replace(/[\\/:*?"<>|]/g, "_"),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await raporPdf(vt, firmaId, rapor, seciliKolonlar));
    return r.filePath;
  },
  "terminal:pdf": async (komut, satirlar, secenek) => {
    const ops: Electron.SaveDialogOptions = {
      title: "Terminal çıktısını PDF olarak kaydet", filters: [{ name: "PDF", extensions: ["pdf"] }],
      defaultPath: `terminal ${komut}.pdf`.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await terminalPdf(komut, satirlar, secenek));
    return r.filePath;
  },
  "rapor:sablonlar": () => raporSablonlari(vt),
  "rapor:sablonKaydet": (sablon) => raporSablonKaydet(vt, sablon),
  "rapor:sablonSil": (id) => raporSablonSil(vt, id),
  "beyanname:xmlToplu": async (firmaIdler, yil, ay) => {
    const ops: Electron.OpenDialogOptions = { title: "Resmi XML dosyalarının kaydedileceği klasör", properties: ["openDirectory", "createDirectory"] };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showOpenDialog(w, ops) : await dialog.showOpenDialog(ops);
    if (r.canceled || !r.filePaths[0]) return null;
    const dosyalar: string[] = []; const uyarilar: string[] = [];
    // Her firma kendi verisiyle ayrı okunur ve ayrı dosyalara yazılır; iki firmanın verisi hiçbir dosyada karışmaz
    for (const firmaId of firmaIdler) {
      const kod = vt.tek<{ kod: string }>("SELECT kod FROM firma WHERE id = :f", { f: firmaId })?.kod ?? String(firmaId);
      const v = await okuyucu.oku("aphb", firmaId, yil, ay);
      if (!v.subeler.length) { uyarilar.push(`${kod}: bu ay bordrosu olan işyeri yok, dosya üretilmedi`); continue; }
      dosyalar.push(...aphbXmlYaz(vt, firmaId, v, v.subeler.map((s) => s.subeId), r.filePaths[0]));
      try {
        const m = await okuyucu.oku("muhsgkXml", firmaId, yil, ay);
        const yol = join(r.filePaths[0], muhsgkDosyaAdi(vt, firmaId, yil, ay));
        writeFileSync(yol, iso88599(m.xml));
        dosyalar.push(yol);
        uyarilar.push(...m.uyarilar.map((u) => `${kod}: ${u}`));
      } catch (e) {
        // Bir firmanın eksik kartı (vergi dairesi kodu, telefon vb.) diğer firmaların dosyalarını engellemez
        uyarilar.push(`${kod}: MuhSGK XML üretilemedi: ${(e as Error).message}`);
      }
    }
    return { dosyalar, uyarilar };
  },
  "beyanname:muhsgkXml": async (firmaId, yil, ay) => {
    const sonuc = await okuyucu.oku("muhsgkXml", firmaId, yil, ay);
    const ops: Electron.SaveDialogOptions = { title: "MuhSGK XML", defaultPath: muhsgkDosyaAdi(vt, firmaId, yil, ay), filters: [{ name: "XML", extensions: ["xml"] }] };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, iso88599(sonuc.xml));
    return { yol: r.filePath, uyarilar: sonuc.uyarilar };
  },
  "db:sema": () => semaBilgisi(vt),
  "db:sorgu": (sql, parametreler, sinir) => sorguCalistir(vt.yol, sql, parametreler ?? {}, Math.min(sinir ?? 5000, 100_000)),
  "bordro:getir": (firmaId, yil, ay) => okuyucu.oku("bordro", firmaId, yil, ay),
  "ozet:ana": (yil, ay) => anaOzet(vt, yil, ay),
  "ozet:ayrinti": (yil, ay, firmaId) => anaOzetAyrinti(vt, yil, ay, firmaId ?? null),
  "ozet:duzenGetir": () => null,
  "ozet:duzenKaydet": (d) => d,
  "ozet:widgetTamamenSil": () => { throw new Error("Widget kütüphanesini yönetmek için sunuculu web arayüzünü kullanın."); },
  "ozet:widgetVeri": () => ({}),
  "bordro:gecmis": (personelId) => personelBordroGecmisi(vt, personelId),
  "bordro:puantajKaydet": (firmaId, yil, ay, kayitlar) => puantajKaydet(vt, firmaId, yil, ay, kayitlar),
  "bordro:yilKilidi": async (firmaId, yil, kilitle) => {
    await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi);
    return yilKilidi(vt, firmaId, yil, kilitle);
  },
  "bordro:kisiKilitleri": (firmaId, yil, ay) => kisiKilitleri(vt, firmaId, yil, ay),
  "bordro:kisiKilidi": (firmaId, yil, ay, idler, kilitle) => kisiKilidi(vt, firmaId, yil, ay, idler, kilitle),
  "bordro:kilitle": (firmaId, yil, ay) => donemKilitle(vt, firmaId, yil, ay),
  "bordro:kilidiAc": (firmaId, yil, ay) => donemKilidiAc(vt, firmaId, yil, ay),
  "bordro:cikti": (firmaId, yil, ay, tur, personelIdler, tasarim) =>
    bordroCiktisi(vt, firmaId, yil, ay, tur, { personelIdler, tasarim, pencere: BrowserWindow.getFocusedWindow() }),
  "odeme:ay": (firmaId, yil, ay) => okuyucu.oku("odeme", firmaId, yil, ay),
  "odeme:kalemSirasi": (firmaId, yil, ay, personelId, kalemAdi, sira) => odemeKalemSirasiDegistir(vt, firmaId, yil, ay, personelId, kalemAdi, sira),
  "odeme:birinciSabitle": (firmaId, yil, ay, kayitlar) => odemeBirinciSabitle(vt, firmaId, yil, ay, kayitlar),
  "odeme:birinciAc": (firmaId, yil, ay, personelIdler) => odemeBirinciAc(vt, firmaId, yil, ay, personelIdler),
  "odeme:eksiCoz": (firmaId, yil, ay, secim) => odemeEksiCoz(vt, firmaId, yil, ay, secim),
  "odeme:eksiGeriAl": (firmaId, yil, ay, personelIdler) => odemeEksiGeriAl(vt, firmaId, yil, ay, personelIdler),
  "hukuk:ozet": (firmaId) => okuyucu.oku("hukuk", firmaId),
  "hukuk:arabuluculukOner": (firmaId, personelId, bordroDonemi) => arabuluculukBordrodanOner(vt, firmaId, personelId, bordroDonemi),
  "hukuk:arabuluculukKaydet": (firmaId, girdi) => arabuluculukKaydet(vt, firmaId, girdi),
  "finans:ozet": (filtre) => okuyucu.oku("finans", filtre),
  "finans:senkronize": (firmaId, yil, ay) => finansSenkronize(vt, firmaId, yil, ay),
  "finans:kaydet": (girdi) => finansOdemeKaydet(vt, girdi),
  "finans:sil": (id) => finansOdemeSil(vt, id),
  "finans:durum": (idler, durum) => finansDurumDegistir(vt, idler, durum),
  "finans:hareketEkle": (odemeId, girdi) => finansHareketEkle(vt, odemeId, girdi),
  "finans:hareketSil": (hareketId) => finansHareketSil(vt, hareketId),
  "finans:topluOde": (idler, girdi) => finansTopluOde(vt, idler, girdi),
  "finans:excel": async (filtre) => {
    const rapor = finansRaporTablosu(vt, filtre);
    const f = filtre.firmaId != null
      ? vt.tek<{ kod: string; unvan: string }>("SELECT kod, unvan FROM firma WHERE id = :f", { f: filtre.firmaId })
      : null;
    const ops: Electron.SaveDialogOptions = {
      title: "Finans planını Excel olarak kaydet",
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
      defaultPath: `${f?.kod ?? "TumFirmalar"} Finans Odeme Plani.xlsx`.replace(/[\\/:*?"<>|]/g, "_"),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await raporExcel(rapor, f?.unvan ?? "Tüm Firmalar"));
    return r.filePath;
  },
  "finans:maasListesi": (firmaId, yil, ay, odeme) => okuyucu.oku("maasListesi", firmaId, yil, ay, odeme),
  "odemeKodu:liste": () => { throw new Error("Ödeme kodları yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "odemeKodu:kaydet": () => { throw new Error("Ödeme kodları yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "odemeKodu:sil": () => { throw new Error("Ödeme kodları yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:donem": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:sutunEkle": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:sutunSil": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:bloke": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:kilitle": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:kilidiAc": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:finansaGonder": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "maasOdeme:excel": () => { throw new Error("Esnek maaş ödeme listesi yalnızca sunucu (web) sürümünde kullanılabilir."); },
  "finans:maasListesiExcel": async (firmaId, yil, ay, odeme, secenek) => {
    const rapor = maasListesiRaporTablosu(vt, firmaId, yil, ay, odeme, secenek);
    const f = vt.tek<{ kod: string; unvan: string }>("SELECT kod, unvan FROM firma WHERE id = :f", { f: firmaId });
    const ops: Electron.SaveDialogOptions = {
      title: "Maaş listesini Excel olarak kaydet",
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
      defaultPath: `${f?.kod ?? firmaId} ${rapor.baslik}.xlsx`.replace(/[\\/:*?"<>|]/g, "_"),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await raporExcel(rapor, f?.unvan ?? ""));
    return r.filePath;
  },
  "yemek:tarife": () => yanHakTarifeListe(vt),
  "yemek:donemler": (firmaId) => yemekDonemleri(vt, firmaId),
  "yemek:yukleme": (firmaId, yil, ay) => yemekYuklemeHesapla(vt, firmaId, yil, ay),
  "yemek:mahsup": (firmaId, personelId, yil, ay, mahsupKurus) => yemekMahsupKaydet(vt, firmaId, personelId, yil, ay, mahsupKurus),
  "yemek:onayla": (firmaId, yil, ay, personelIdler) => yemekYuklemeOnayla(vt, firmaId, yil, ay, personelIdler),
  "yemek:onayGeriAl": (firmaId, yil, ay, personelIdler) => yemekYuklemeOnayGeriAl(vt, firmaId, yil, ay, personelIdler),
  "yemek:maliyeteAktar": (firmaId, yil, ay) => yemekMaliyeteAktar(vt, firmaId, yil, ay),
  "yemek:defter": (firmaId, yil) => yemekBakiyeDefteri(vt, firmaId, yil),
  // Multinet kart numarası ve yükleme Excel'i yalnız sunucu sürümündedir (masaüstü sürümünde kart numarası saklanmaz)
  "model:tanim": () => sunucuyaOzgu("Veri Modeli"),
  "model:sorgula": () => sunucuyaOzgu("Veri Modeli"),
  "model:sorgular": () => sunucuyaOzgu("Veri Modeli"),
  "model:sorguCalistir": () => sunucuyaOzgu("Veri Modeli"),
  "model:sorguKaydet": () => sunucuyaOzgu("Veri Modeli"),
  "model:sorguSil": () => sunucuyaOzgu("Veri Modeli"),
  "dokuman:liste": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:surumler": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:yukle": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:surumYukle": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:geriAl": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:guncelle": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:sil": () => sunucuyaOzgu("Dokümanlar"),
  "dokuman:indir": () => sunucuyaOzgu("Dokümanlar"),
  "model:degerler": () => sunucuyaOzgu("Veri Modeli"),
  "model:olculer": () => sunucuyaOzgu("Veri Modeli"),
  "model:olcuKaydet": () => sunucuyaOzgu("Veri Modeli"),
  "model:olcuSil": () => sunucuyaOzgu("Veri Modeli"),
  "model:panolar": () => sunucuyaOzgu("Veri Modeli"),
  "model:panoKaydet": () => sunucuyaOzgu("Veri Modeli"),
  "model:panoSil": () => sunucuyaOzgu("Veri Modeli"),
  "alan:liste": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:kullanicilar": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:ac": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:olustur": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:guncelle": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:sil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:uyeleriBelirle": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:kanalListe": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:kanalKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:mesajListe": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:mesajGonder": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:tuvalListe": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:tuvalAc": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:tuvalKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:tuvalSil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:ogeListe": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:ogeKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:ogeSil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:takvim": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:takvimKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:takvimSil": () => sunucuyaOzgu("Çalışma alanları"),
  "studyo:liste": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:ac": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:kaydet": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:kopyala": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:tarifListe": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:tarifKaydet": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:tarifSil": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:veriOnizle": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:belgeListe": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:belgeKaydet": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:belgeSil": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:belgeOnayla": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:icKontrol": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:evrakListe": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:evrakKaydet": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:semaListe": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:semaAc": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:semaKaydet": () => sunucuyaOzgu("Belge Stüdyosu"),
  "studyo:semaSil": () => sunucuyaOzgu("Belge Stüdyosu"),
  "otomasyon:akislar": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:akis": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:akisSurum": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:akisKaydet": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:akisYayimla": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:akisAc": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:akisSil": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:calistir": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:dene": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:alanBul": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:calismalar": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:calisma": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:surdur": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:calismaDurdur": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:listeler": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:oneriler": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:acikSayisi": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:karar": () => sunucuyaOzgu("Otomasyon"),
  "otomasyon:topluKarar": () => sunucuyaOzgu("Otomasyon"),
  "takvim:ofis": () => sunucuyaOzgu("Ofis takvimi"),
  "takvim:ofisKaydet": () => sunucuyaOzgu("Ofis takvimi"),
  "takvim:ofisSil": () => sunucuyaOzgu("Ofis takvimi"),
  "alan:icerik": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:kararKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:kararSil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:formKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:formSil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:formCevapla": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:formSonuc": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:gorevKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:gorevSil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:notGetir": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:notKaydet": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:notSil": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:dosyaEkle": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:dosyaAl": () => sunucuyaOzgu("Çalışma alanları"),
  "alan:dosyaSil": () => sunucuyaOzgu("Çalışma alanları"),
  "isa:ozet": () => sunucuyaOzgu("İş analizi"),
  "isa:rapor": () => sunucuyaOzgu("İş analizi"),
  "isa:surecKaydet": () => sunucuyaOzgu("İş analizi"),
  "isa:surecSil": () => sunucuyaOzgu("İş analizi"),
  "isa:threadKaydet": () => sunucuyaOzgu("İş analizi"),
  "isa:threadSil": () => sunucuyaOzgu("İş analizi"),
  "isa:pipelineKaydet": () => sunucuyaOzgu("İş analizi"),
  "isa:pipelineSil": () => sunucuyaOzgu("İş analizi"),
  "isa:adimKaydet": () => sunucuyaOzgu("İş analizi"),
  "vk:liste": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:kaydet": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:sil": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:durum": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:ayar": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:test": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:suruculer": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:yapi": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:gozat": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:cek": () => sunucuyaOzgu("Veri Kaynakları"),
  "personel:gecis": () => sunucuyaOzgu("Firma geçişi bilgisi"),
  "belgeoku:liste": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:yukle": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:icerik": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:sablonDene": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:sablonlar": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:sablonKaydet": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:sablonSil": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:sec": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:denetle": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:uygula": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:yoksay": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:yenidenAc": () => sunucuyaOzgu("Belge Okuyucu"),
  "belgeoku:dosya": () => sunucuyaOzgu("Belge Okuyucu"),
  "dosya:belgeSec": () => sunucuyaOzgu("Belge Okuyucu"),
  "sgkrapor:liste": () => sunucuyaOzgu("SGK Raporlu Günler"),
  "sgkrapor:dosyalar": () => sunucuyaOzgu("SGK Raporlu Günler"),
  "sgkrapor:yenidenOku": () => sunucuyaOzgu("SGK Raporlu Günler"),
  "sgkrapor:izneAktar": () => sunucuyaOzgu("SGK Raporlu Günler"),
  "sgkrapor:izinDuzelt": () => sunucuyaOzgu("SGK Raporlu Günler"),
  "icra:gecmis": () => sunucuyaOzgu("Haciz geçmişi"),
  "icra:kesintiKaydet": () => sunucuyaOzgu("Haciz geçmişi"),
  "icra:kesintiSil": () => sunucuyaOzgu("Haciz geçmişi"),
  "icra:kapamaYukle": () => sunucuyaOzgu("Haciz geçmişi"),
  "icra:kapamaSil": () => sunucuyaOzgu("Haciz geçmişi"),
  "icra:gecmisExcelOnizle": () => sunucuyaOzgu("Haciz geçmişi"),
  "icra:gecmisExcelUygula": () => sunucuyaOzgu("Haciz geçmişi"),
  "vk:detay": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:secilebilir": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:secimDosyalari": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:veriAl": () => sunucuyaOzgu("Veri Kaynakları"),
  "vk:dosyaAl": () => sunucuyaOzgu("Veri Kaynakları"),
  "ucret:yapi": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kademeKaydet": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kademeSil": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:bantKaydet": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:gorevKademe": () => sunucuyaOzgu("Ücretlendirme"),
  "kariyer:gorevler": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:notlar": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:adimlar": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:adaylar": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:yedekler": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:ayrilma": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:notKaydet": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:adimKaydet": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:adimSil": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:kritikKaydet": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:kritikSil": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "kariyer:adayKaydet": () => sunucuyaOzgu("Kariyer ve yedekleme"),
  "ucret:personel": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kararlar": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:karar": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kararKaydet": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kararSil": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kararUygula": () => sunucuyaOzgu("Ücretlendirme"),
  "ucret:kararGeriAl": () => sunucuyaOzgu("Ücretlendirme"),
  "org:sema": () => sunucuyaOzgu("Organizasyon"),
  "ozluk:takip": () => sunucuyaOzgu("Özlük takibi"),
  "ozluk:zorunluKaydet": () => sunucuyaOzgu("Özlük takibi"),
  "mesai:ozelKuralKaydet": () => sunucuyaOzgu("Kişiye özel mesai"),
  "mesai:ozelKuralSil": () => sunucuyaOzgu("Kişiye özel mesai"),
  "mesai:kapat": () => sunucuyaOzgu("Mesai ayı kapatma"),
  "mesai:ac": () => sunucuyaOzgu("Mesai ayı kapatma"),
  "prim:calismaListe": () => sunucuyaOzgu("Prim"),
  "prim:calismaGetir": () => sunucuyaOzgu("Prim"),
  "prim:calismaKaydet": () => sunucuyaOzgu("Prim"),
  "prim:calismaSil": () => sunucuyaOzgu("Prim"),
  "prim:calismaKisiEkle": () => sunucuyaOzgu("Prim"),
  "prim:calismaKisiYaz": () => sunucuyaOzgu("Prim"),
  "prim:calismaUcretYenile": () => sunucuyaOzgu("Prim"),
  "prim:calismaKisiCikar": () => sunucuyaOzgu("Prim"),
  "prim:calismaGonder": () => sunucuyaOzgu("Prim"),
  "prim:calismaGeriCek": () => sunucuyaOzgu("Prim"),
  "prim:calismaKopyala": () => sunucuyaOzgu("Prim"),
  "prim:calismaResmilestir": () => sunucuyaOzgu("Prim"),
  "prim:calismaSecenekler": () => sunucuyaOzgu("Prim"),
  "prim:calismaMaliyet": () => sunucuyaOzgu("Prim"),
  "prim:calismaKiyasla": () => sunucuyaOzgu("Prim"),
  "prim:calismaButceUygula": () => sunucuyaOzgu("Prim"),
  "prim:calismaSablon": () => sunucuyaOzgu("Prim"),
  "prim:calismaExcelOku": () => sunucuyaOzgu("Prim"),
  "prim:calismaExcelUygula": () => sunucuyaOzgu("Prim"),
  "prim:calismaCikti": () => sunucuyaOzgu("Prim"),
  "norm:hedefKaydet": () => sunucuyaOzgu("Norm Kadro"),
  "norm:donemKopyala": () => sunucuyaOzgu("Norm Kadro"),
  "norm:gorevKaydet": () => sunucuyaOzgu("Norm Kadro"),
  "norm:gorevSil": () => sunucuyaOzgu("Norm Kadro"),
  "norm:trend": () => sunucuyaOzgu("Norm Kadro"),
  "norm:talepListe": () => sunucuyaOzgu("Norm Kadro"),
  "norm:talepKaydet": () => sunucuyaOzgu("Norm Kadro"),
  "norm:talepSil": () => sunucuyaOzgu("Norm Kadro"),
  "norm:kararGecmisi": () => sunucuyaOzgu("Norm Kadro"),
  "norm:excelSablon": () => sunucuyaOzgu("Norm Kadro"),
  "norm:excelOnizle": () => sunucuyaOzgu("Norm Kadro"),
  "norm:excelUygula": () => sunucuyaOzgu("Norm Kadro"),
  "norm:raporCikti": () => sunucuyaOzgu("Norm Kadro"),
  "yanhak:ay": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:kaydet": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:sil": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:kapat": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:destekDoldur": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:destekTeslim": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:sablon": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:excelOku": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:excelUygula": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:maliyeteAktar": () => sunucuyaOzgu("Yan Haklar"),
  "yanhak:bordroyaOner": () => sunucuyaOzgu("Yan Haklar"),
  "org:sablon": () => sunucuyaOzgu("Organizasyon"),
  "org:excelOnizle": () => sunucuyaOzgu("Organizasyon"),
  "org:excelUygula": () => sunucuyaOzgu("Organizasyon"),
  "isa:sablon": () => sunucuyaOzgu("İş analizi"),
  "isa:excelOnizle": () => sunucuyaOzgu("İş analizi"),
  "isa:excelUygula": () => sunucuyaOzgu("İş analizi"),
  "org:birimKaydet": () => sunucuyaOzgu("Organizasyon"),
  "org:birimSil": () => sunucuyaOzgu("Organizasyon"),
  "org:gorevKaydet": () => sunucuyaOzgu("Organizasyon"),
  "org:gorevSil": () => sunucuyaOzgu("Organizasyon"),
  "org:tanimListe": () => sunucuyaOzgu("Organizasyon"),
  "org:tanimKaydet": () => sunucuyaOzgu("Organizasyon"),
  "org:tanimDurum": () => sunucuyaOzgu("Organizasyon"),
  "org:kontrol": () => sunucuyaOzgu("Organizasyon"),
  "org:personelEsle": () => sunucuyaOzgu("Organizasyon"),
  "yemek:kartlar": () => sunucuyaOzgu("Multinet kart numarası"),
  "yemek:kartGecmisi": () => sunucuyaOzgu("Multinet kart numarası"),
  "yemek:kartKaydet": () => sunucuyaOzgu("Multinet kart numarası"),
  "prim:ozetler": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:ay": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:onizle": () => sunucuyaOzgu("Prim"),
  "prim:ayModu": () => sunucuyaOzgu("Prim"),
  "prim:ayParametreKaydet": () => sunucuyaOzgu("Prim"),
  "prim:ayBorcYenile": () => sunucuyaOzgu("Prim"),
  "prim:bolgeGruplarindanAl": () => sunucuyaOzgu("Prim"),
  "prim:kadroYenile": () => sunucuyaOzgu("Prim"),
  "prim:kapsamSec": () => sunucuyaOzgu("Prim"),
  "prim:sablon": () => sunucuyaOzgu("Prim"),
  "prim:gecmis": () => sunucuyaOzgu("Prim"),
  "prim:gecmistenAl": () => sunucuyaOzgu("Prim"),
  "prim:hucre": () => sunucuyaOzgu("Prim"),
  "prim:sebep": () => sunucuyaOzgu("Prim"),
  "prim:gorev": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:mudurAta": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:mkdAta": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:mkdKaldir": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:bolgeReelGuncelle": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:bolgeDestekEkle": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:bolgeDestekSil": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:odemeDagitim": () => sunucuyaOzgu("Prim / İkramiye"),
  "prim:magaza": () => sunucuyaOzgu("Prim"),
  "prim:eslestir": () => sunucuyaOzgu("Prim"),
  "prim:yoksaymayiKaldir": () => sunucuyaOzgu("Prim"),
  "prim:sayimSecimi": () => sunucuyaOzgu("Prim"),
  "prim:gonder": () => sunucuyaOzgu("Prim"),
  "prim:geriCek": () => sunucuyaOzgu("Prim"),
  "prim:dosyaAktar": () => sunucuyaOzgu("Prim"),
  "prim:parametreler": () => sunucuyaOzgu("Prim"),
  "prim:parametreKaydet": () => sunucuyaOzgu("Prim"),
  "prim:sayim": () => sunucuyaOzgu("Prim"),
  "prim:sayimEkle": () => sunucuyaOzgu("Prim"),
  "api:ozet": () => sunucuyaOzgu("API yönetimi"),
  "api:ac": () => sunucuyaOzgu("API yönetimi"),
  "api:grupAc": () => sunucuyaOzgu("API yönetimi"),
  "api:anahtarEkle": () => sunucuyaOzgu("API yönetimi"),
  "api:anahtarGuncelle": () => sunucuyaOzgu("API yönetimi"),
  "api:anahtarYenile": () => sunucuyaOzgu("API yönetimi"),
  "api:anahtarIptal": () => sunucuyaOzgu("API yönetimi"),
  "api:gunluk": () => sunucuyaOzgu("API yönetimi"),
  "google:durum": () => sunucuyaOzgu("Google Workspace"),
  "google:yonetimOzet": () => sunucuyaOzgu("Google Workspace"),
  "google:ayarKaydet": () => sunucuyaOzgu("Google Workspace"),
  "google:baglantiBaslat": () => sunucuyaOzgu("Google Workspace"),
  "google:baglantiKes": () => sunucuyaOzgu("Google Workspace"),
  "google:test": () => sunucuyaOzgu("Google Workspace"),
  "google:gmailGonder": () => sunucuyaOzgu("Google Workspace"),
  "google:driveListe": () => sunucuyaOzgu("Google Workspace"),
  "google:driveDokumanAktar": () => sunucuyaOzgu("Google Workspace"),
  "google:takvimListe": () => sunucuyaOzgu("Google Workspace"),
  "google:takvimEtkinlikler": () => sunucuyaOzgu("Google Workspace"),
  "google:takvimEsitle": () => sunucuyaOzgu("Google Workspace"),
  "google:sheetsAktar": () => sunucuyaOzgu("Google Workspace"),
  "google:sheetsOku": () => sunucuyaOzgu("Google Workspace"),
  "satis:dosyaOku": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:dosyalar": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:dosyaMagazalari": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:onayla": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:sil": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:magazaBirlestir": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:performans": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:kisi": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:kisiGunleri": () => sunucuyaOzgu("Satış geçmişi"),
  "satis:urunler": () => sunucuyaOzgu("Satış geçmişi"),
  "dosya:excellerSec": () => sunucuyaOzgu("Satış geçmişi"),
  "dosya:icraSec": () => sunucuyaOzgu("Haciz geçmişi"),
  "dosya:kapamaSec": () => sunucuyaOzgu("Haciz geçmişi"),
  "oneri:liste": () => sunucuyaOzgu("Modül önerileri"),
  "oneri:onayla": () => sunucuyaOzgu("Modül önerileri"),
  "oneri:reddet": () => sunucuyaOzgu("Modül önerileri"),
  "oneri:geriAl": () => sunucuyaOzgu("Modül önerileri"),
  "yemek:ayrilis": () => sunucuyaOzgu("Multinet ayrılış uzlaştırma"),
  "yemek:ayrilisKaydet": () => sunucuyaOzgu("Multinet ayrılış uzlaştırma"),
  "yemek:ayrilisOnayla": () => sunucuyaOzgu("Multinet ayrılış uzlaştırma"),
  "yemek:ayrilisGeriAl": () => sunucuyaOzgu("Multinet ayrılış uzlaştırma"),
  "yemek:ayrilisAcikKapat": () => sunucuyaOzgu("Multinet ayrılış uzlaştırma"),
  "yemek:kartExcelOnizle": () => sunucuyaOzgu("Multinet kart numarası"),
  "yemek:kartExcelUygula": () => sunucuyaOzgu("Multinet kart numarası"),
  "yemek:ekler": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:ekEkle": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:ekSil": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:ekOnayla": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:farkOner": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:ekExcel": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:siparisler": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:siparisKaydet": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:siparisSil": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:bakiyeRaporu": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:tarifeKaydet": () => sunucuyaOzgu("Multinet ek yükleme ve siparişler"),
  "yemek:yuklemeKontrol": () => sunucuyaOzgu("Multinet yükleme Excel'i"),
  "yemek:yuklemeExcel": () => sunucuyaOzgu("Multinet yükleme Excel'i"),
  "muhasebe:tahakkuk": (firmaId, yil, ay) => okuyucu.oku("tahakkuk", firmaId, yil, ay),
  "muhasebe:konsolide": (firmaId, yil, ay) => okuyucu.oku("konsolide", firmaId, yil, ay),
  "muhasebe:yillik": (firmaId, yil) => okuyucu.oku("yillik", firmaId, yil),
  "muhasebe:reel": (firmaId, yil, ay, dagilim) => okuyucu.oku("reel", firmaId, yil, ay, dagilim ?? "FIILI"),
  "muhasebe:yanHakListe": (firmaId, yil, ay) => maliyetYanHakListe(vt, firmaId, yil, ay),
  "muhasebe:yanHakKaydet": (girdi) => maliyetYanHakKaydet(vt, girdi),
  "muhasebe:yanHakSil": (id) => maliyetYanHakSil(vt, id),
  "muhasebe:ticariListe": (firmaId, yil, ay) => maliyetTicariListe(vt, firmaId, yil, ay),
  "muhasebe:ticariKaydet": (girdi) => maliyetTicariKaydet(vt, girdi),
  "muhasebe:ticariToplu": (firmaId, yil, ay, satirlar) => maliyetTicariTopluKaydet(vt, firmaId, yil, ay, satirlar),
  "muhasebe:aylikExcel": async (firmaId, yil, ay) => {
    const f = firmaId != null
      ? vt.tek<{ kod: string }>("SELECT kod FROM firma WHERE id = :f", { f: firmaId })
      : null;
    const ops: Electron.SaveDialogOptions = {
      title: "Aylık Kapanış & Maliyet Paketi Excel",
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
      defaultPath: `${f?.kod ?? "TumFirmalar"} ${yil}-${String(ay).padStart(2, "0")} Aylik Kapanis.xlsx`.replace(/[\\/:*?"<>|]/g, "_"),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await aylikKapanisExcel(vt, firmaId, yil, ay));
    return r.filePath;
  },
  "muhasebe:yillikExcel": async (firmaId, yil) => {
    const f = firmaId != null
      ? vt.tek<{ kod: string }>("SELECT kod FROM firma WHERE id = :f", { f: firmaId })
      : null;
    const ops: Electron.SaveDialogOptions = {
      title: "Yıllık Personel Maliyet / Ciro Raporu Excel",
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
      defaultPath: `${f?.kod ?? "TumFirmalar"} ${yil} Yillik Maliyet Raporu.xlsx`.replace(/[\\/:*?"<>|]/g, "_"),
    };
    const w = BrowserWindow.getFocusedWindow();
    const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, await yillikMaliyetExcel(vt, firmaId, yil));
    return r.filePath;
  },
  "denetim:son": (adet) => vt.tum("SELECT * FROM denetim_izi ORDER BY id DESC LIMIT :adet", { adet }),
  "denetim:kayit": (tablo, id) => vt.tum("SELECT * FROM denetim_izi WHERE tablo = :tablo AND kayit_id = :id ORDER BY id DESC", { tablo, id }),
  "aktarim:dosyaOku": async (yol, sayfa, baslikSatiri) => {
    const r = await python.cagir<Omit<ZirveExcelDosyaOzeti, "anahtar" | "oneri">>(
      "zirve.dosyaOku",
      { yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 },
      300_000,
    );
    return {
      ...r,
      anahtar: `${yol}|${r.sayfa}|${r.baslikSatiri}`,
      oneri: zirveOtomatikEslestir("aktarim", r.basliklar),
    };
  },
  "aktarim:onizle": async (firmaId, yol, baslangic, secenek) => {
    if (firmaId === null) throw new Error("Masaüstü sürümünde Zirve aktarımı için bir firma seçin (Tüm firmalar yalnız web sürümünde).");
    return aktarimKarsilastir(
      vt,
      firmaId,
      await python.cagir<ZirveOnizleme>(
        "zirve.onizle",
        {
          yol,
          baslangic: baslangic ?? null,
          sayfa: secenek?.sayfa ?? null,
          baslik_satiri: secenek?.baslikSatiri ?? 1,
          eslesme: secenek?.eslesme ?? null,
        },
        300_000,
      ),
      secenek?.lokasyonKaynakId,
    );
  },
  "aktarim:uygula": async (firmaId, baslangic, subeler, personeller) => {
    if (firmaId === null) throw new Error("Masaüstü sürümünde Zirve aktarımı için bir firma seçin (Tüm firmalar yalnız web sürümünde).");
    const yedek = await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi);
    log.info("Zirve aktarımı öncesi yedek", yedek.dosya);
    return { ...aktarimUygula(vt, firmaId, baslangic, subeler, personeller), yedek: yedek.dosya };
  },
  "aktarim:eslesmeler": () => zirveSablonListe(vt),
  "aktarim:eslesmeKaydet": (s) => zirveSablonKaydet(vt, s),
  "aktarim:eslesmeSil": (tur, ad) => zirveSablonSil(vt, tur, ad),
  "uygulama:veriKontrol": () => veriKontrolu(vt),
  "uygulama:gunluk": (satir) => {
    const yol = log.transports.file.getFile().path;
    const metin = existsSync(yol) ? readFileSync(yol, "utf8") : "";
    return { yol, satirlar: metin.split(/\r?\n/).filter(Boolean).slice(-Math.min(Math.max(satir, 1), 5000)) };
  },
  "uygulama:gunlukGoster": () => shell.showItemInFolder(log.transports.file.getFile().path),
  "uygulama:temaModu": (mod) => { nativeTheme.themeSource = mod === "koyu" ? "dark" : mod === "sistem" ? "system" : "light"; },
  "uygulama:geriYukle": async (dosya) => {
    if (!yedekleriListele(yedekKlasoru()).some((y) => y.dosya === dosya)) throw new Error("Yedek bulunamadı");
    const t = new Veritabani(dosya, { saltOkunur: true });
    try {
      const ic = t.tum<{ integrity_check: string }>("PRAGMA integrity_check(1)")[0]?.integrity_check;
      if (ic !== "ok") throw new Error(`Yedek dosyası bozuk: ${ic}`);
      const enYeni = Math.max(...MIGRASYONLAR.map((m) => m.surum));
      if (t.surum > enYeni) throw new Error(`Yedek, programın daha yeni bir sürümüyle alınmış (şema ${t.surum} > ${enYeni})`);
      if (!t.tek("SELECT 1 FROM sqlite_master WHERE name = 'personel'")) throw new Error("Bu dosya bordro veritabanı değil");
    } finally {
      t.kapat();
    }
    const once = await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi + 1);
    const hedef = vt.yol;
    log.warn(`geri yükleme: ${dosya} -> ${hedef}; önceki hal ${once.dosya}`);
    vt.kapat();
    try {
      for (const ek of ["-wal", "-shm"]) rmSync(hedef + ek, { force: true });
      copyFileSync(dosya, hedef);
    } finally {
      vt = veritabaniAc();
    }
    zirveVerileri.clear();
    setTimeout(() => { for (const w of BrowserWindow.getAllWindows()) w.webContents.reload(); }, 300);
    return { oncekiYedek: once.dosya };
  },
  "personel:yenidenGiris": (personelId, yeniGiris) => yenidenIseGiris(vt, personelId, yeniGiris),
  "kisi:liste": () => kisiListe(vt),
  "kisi:tcAra": (tc) => kisiTcAra(vt, tc),
  "kisi:kaydet": (veri, id) => kisiKaydet(vt, veri, id),
  "kisi:sil": (id) => kisiSil(vt, id),
  "kisi:istihdamlar": (kisiId) => kisiIstihdamlari(vt, kisiId),
  "personel:iseGiris": (girdi) => personelIseGiris(vt, girdi),
  "personel:nakil": (personelId, girdi) => personelNakil(vt, personelId, girdi),
  "personel:gecmis": (personelId) => personelGecmisListe(vt, personelId),
  "personel:gecmisEkle": (personelId, girdi) => personelGecmisEkle(vt, personelId, girdi),
  "personel:gecmisSil": (id) => personelGecmisSil(vt, id),
  "zirve:dosyaOku": async (yol, sayfa, baslikSatiri) => {
    const r = await python.cagir<Omit<ZirveExcelDosyaOzeti, "anahtar" | "oneri">>(
      "zirve.dosyaOku",
      { yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 },
      300_000,
    );
    return {
      ...r,
      anahtar: `${yol}|${r.sayfa}|${r.baslikSatiri}`,
      oneri: zirveOtomatikEslestir("karsilastirma", r.basliklar),
    };
  },
  "zirve:oku": async (yol, secenek) => {
    const v = await python.cagir<ZirveKarsilastirmaVerisi>(
      "zirve.karsilastirma",
      {
        yol,
        sayfa: secenek?.sayfa ?? null,
        baslik_satiri: secenek?.baslikSatiri ?? 1,
        eslesme: secenek?.eslesme ?? null,
      },
      300_000,
    );
    zirveVerileri.delete(yol);
    zirveVerileri.set(yol, v);
    while (zirveVerileri.size > 3) zirveVerileri.delete(zirveVerileri.keys().next().value!);
    return { anahtar: yol, dosya: v.dosya ?? yol, donemler: v.donemler, alanlar: v.alanlar, puantajli: v.puantajli,
      satirSayisi: v.satirlar.length, kisiSayisi: new Set(v.satirlar.map((s) => s.tc)).size, uyarilar: v.uyarilar };
  },
  "zirve:karsilastir": (firmaId, anahtar, sec) => {
    // "Tüm firmalar" yalnız web/sunucu sürümünde var; masaüstünde yanlış firmayla karşılaştırmamak için açık hata
    if (firmaId === null) throw new Error("Masaüstü sürümünde Zirve karşılaştırması için bir firma seçin (Tüm firmalar yalnız web sürümünde).");
    return zirveKarsilastir(vt, firmaId, zirveVerisi(anahtar), sec);
  },
  "zirve:puantajAktar": async (firmaId, anahtar, donemler) => {
    const veri = zirveVerisi(anahtar);
    const yedek = await yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi);
    log.info("Zirve puantaj aktarımı öncesi yedek", yedek.dosya);
    return { ...zirvePuantajAktar(vt, firmaId, veri, donemler), yedek: yedek.dosya };
  },
  "python:ping": () => python.cagir("ping"),
  "python:excelOzet": (yol) => python.cagir("excel.ozet", { yol }),
  "python:tabloOku": (yol) => python.cagir("tablo.oku", { yol }),
  "python:betikCalistir": (kod, kaynaklar, maas) => python.cagir("betik.calistir", { kod, kaynaklar, maas }),
  "python:betikBicimle": (kod, o) => python.cagir("betik.bicimle", { kod, satir_uzunlugu: o.satirUzunlugu, tirnak_duzenle: o.tirnakDuzenle, sondaki_virgul: o.sondakiVirgul }),
  "dosya:excelSec": async () => {
    const r = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Excel", extensions: ["xlsx", "xlsm"] }] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  },
  "maas:modulVeri": async (tur, firmaId, yil, ay, odeme) => {
    if (tur !== "maasListesi") throw new Error(`Bilinmeyen modül verisi: ${tur}`);
    return maasListesiKaynagi(await okuyucu.oku("maasListesi", firmaId, yil, ay, odeme));
  },
  "maas:oku": () => {
    const y = join(app.getPath("userData"), "maas-calisma-alanlari.json");
    return existsSync(y) ? readFileSync(y, "utf8") : null;
  },
  "maas:yaz": (json: string) => {
    const y = join(app.getPath("userData"), "maas-calisma-alanlari.json");
    writeFileSync(y + ".tmp", json, "utf8");
    renameSync(y + ".tmp", y);
  },
  "dosya:tabloSec": async () => {
    const r = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Tablo (xlsx, xls, csv, tsv)", extensions: ["xlsx", "xlsm", "xls", "csv", "tsv", "txt"] }] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  },
  "dosya:klasorSec": async () => {
    const r = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  },
};

/** Şube başına bir e-Bildirge XML'i yazar (dosya adında kişisel veri yok). */
function aphbXmlYaz(v0: Veritabani, firmaId: number, v: ReturnType<typeof aphbVerisi>, subeIdler: number[], klasor: string): string[] {
  const kod = v0.tek<{ kod: string }>("SELECT kod FROM firma WHERE id = :f", { f: firmaId })?.kod ?? String(firmaId);
  return aphbDosyalari(kod, v, subeIdler).map((d) => {
    const yol = join(klasor, d.ad);
    writeFileSync(yol, d.icerik, "utf-8");
    return yol;
  });
}

/** GİB yüklemesi için dosya adında Türkçe karakter ve kişisel veri yok. */
function muhsgkDosyaAdi(v0: Veritabani, firmaId: number, yil: number, ay: number): string {
  const kod = v0.tek<{ kod: string }>("SELECT kod FROM firma WHERE id = :f", { f: firmaId })?.kod ?? String(firmaId);
  return muhsgkDosyaAdiG(kod, yil, ay);
}

function ipcKaydet(): void {
  for (const [kanal, fn] of Object.entries(isleyiciler) as Array<[Kanal, (...a: unknown[]) => unknown]>) {
    ipcMain.handle(kanal, async (_e, ...a) => {
      if (ayarlar.mod === "goruntule" && YAZMA_KANALLARI.has(kanal)) {
        throw new Error("Görüntüleme modunda kayıt değiştirilemez");
      }
      try {
        return await (SIRALI_YAZMALAR.has(kanal) ? okuyucu.yaz(() => fn(...a)) : fn(...a));
      } catch (e) {
        log.error(`ipc ${kanal}`, e);
        throw hataCevir(e);
      }
    });
  }
}

function pencereAc(): void {
  const w = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, show: false,
    title: ayarlar.mod === "goruntule" ? "TT Persis — Görüntüleme" : "TT Persis",
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, "../preload/index.js"), contextIsolation: true, sandbox: true },
  });
  w.once("ready-to-show", () => w.show());
  if (process.env.BORDRO_DUMAN) {
    const klasor = process.env.BORDRO_DUMAN;
    w.webContents.on("console-message", (e) => {
      if (e.level === "error") log.error(`[arayüz] ${e.message}`);
    });
    w.webContents.once("did-finish-load", () => void dumanTesti(w, klasor,
      (tur, hedef, firmaId = 1) => bordroCiktisi(vt, firmaId, 2026, 11, tur, { hedef, ac: false }),
      (personelId, hedef) => cikisDokumu(vt, personelId, { hedef, ac: false }),
      (firmaId, yil, ay, hedef) => {
        const v = aphbVerisi(vt, firmaId, yil, ay);
        return aphbXmlYaz(vt, firmaId, v, v.subeler.map((s) => s.subeId), hedef);
      },
      (firmaId, yil, ay, hedef) => {
        const sonuc = muhsgkXml(vt, firmaId, yil, ay);
        const yol = join(hedef, muhsgkDosyaAdi(vt, firmaId, yil, ay));
        writeFileSync(yol, iso88599(sonuc.xml));
        return yol;
      },
      (istek, hedef) => belgeleriUret(vt, python, istek, hedef)));
  }
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void w.loadFile(join(__dirname, "../renderer/index.html"));
}

app.whenReady().then(() => {
  try {
    vt = veritabaniAc();
  } catch (e) {
    dialog.showErrorBox("Veritabanı açılamadı", String(e instanceof Error ? e.message : e));
    app.quit();
    return;
  }
  log.info(`başladı: mod=${ayarlar.mod} vt=${vt.yol}`);
  ipcKaydet();
  pencereAc();
  if (ayarlar.mod === "duzenle") {
    if (gunlukYedekGerekli(yedekKlasoru())) {
      void yedekAl(vt, yedekKlasoru(), ayarlar.yedekSayisi)
        .then((y) => log.info(`günlük yedek: ${y.dosya}`), (e) => log.error("günlük yedek", e));
    }
    if (ayarlar.kopyaKlasoru) {
      setInterval(() => void kopyaAl().catch((e) => log.error("kopya", e)), ayarlar.kopyaAraligiDk * 60_000);
    }
  }
});

let kapaniyor = false;
app.on("before-quit", (e) => {
  if (kapaniyor) return;
  kapaniyor = true;
  python.durdur();
  okuyucu.durdur();
  if (ayarlar.mod === "duzenle" && ayarlar.kopyaKlasoru) {
    e.preventDefault();
    void kopyaAl().catch((err) => log.error("kapanış kopyası", err)).finally(() => {
      vt.kapat();
      app.quit();
    });
  } else {
    vt?.kapat();
  }
});

app.on("window-all-closed", () => app.quit());

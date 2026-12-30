/**
 * Belgeler (Faz 9, 2. kısım) IPC işleyicileri: Word şablonları, belge üretme (Python docxtpl), personel özlük dosyası, PDF araçları.
 * Dosya içerikleri DB'de; açmak/dışa aktarmak için geçici klasöre ya da kullanıcının seçtiği yere yazılır.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import {
  BELGE_ALANLARI, belgeVerisi, kisiOzlukEkle, kisiOzlukListe, ozlukEkle, ozlukGuncelle, ozlukIcerik, ozlukListe, ozlukSil, sablonEkle, sablonGuncelle, sablonIcerik,
  sablonListe, sablonSil, markaGetir, type Veritabani,
} from "@bordro/db";
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import log from "electron-log/main";
import type { Api, BelgeIstegi, Kanal } from "../shared/api";
import type { PythonIsci } from "./python";

// Özlük takibi yalnız sunucudadır (index.ts içinde sunucuyaOzgu)
type BelgeKanali = Exclude<Extract<Kanal, `sablon:${string}` | `belge:${string}` | `ozluk:${string}` | `kisi:ozluk${string}` | `pdf:${string}`>, "ozluk:takip" | "ozluk:zorunluKaydet">;
type Isleyiciler = {
  [K in BelgeKanali]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

const VARSAYILAN_AYARI = "sablon.varsayilan_yuklendi";

/** Dosya adında kullanılamayan karakterleri temizler. */
export const dosyaAdiTemizle = (s: string) => s.replace(/[\\/:*?"<>|\r\n\t]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120);

const geciciKlasor = (alt: string) => {
  const k = join(app.getPath("temp"), "bordro-modulu", alt);
  mkdirSync(k, { recursive: true });
  return k;
};

async function ac(o: OpenDialogOptions) {
  const w = BrowserWindow.getFocusedWindow();
  return w ? dialog.showOpenDialog(w, o) : dialog.showOpenDialog(o);
}
async function kaydet(o: SaveDialogOptions) {
  const w = BrowserWindow.getFocusedWindow();
  return w ? dialog.showSaveDialog(w, o) : dialog.showSaveDialog(o);
}

/** Geçici kopyayı yazar ve varsayılan uygulamayla açar (Word, PDF görüntüleyici…). */
async function geciciAc(dosyaAdi: string, icerik: Uint8Array, alt: string): Promise<void> {
  const yol = join(geciciKlasor(alt), `${Date.now()}_${dosyaAdiTemizle(dosyaAdi)}`);
  writeFileSync(yol, icerik);
  const hata = await shell.openPath(yol);
  if (hata) throw new Error(`Dosya açılamadı: ${hata}`);
}

async function disaAktar(dosyaAdi: string, icerik: Uint8Array): Promise<string | null> {
  const r = await kaydet({ title: "Farklı kaydet", defaultPath: dosyaAdiTemizle(dosyaAdi) });
  if (r.canceled || !r.filePath) return null;
  writeFileSync(r.filePath, icerik);
  return r.filePath;
}

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

/** Şablonu her personel için doldurur ve klasöre yazar; ozluk = üretileni özlük dosyasına da ekler. */
export async function belgeleriUret(vt: Veritabani, python: PythonIsci, istek: BelgeIstegi, klasor: string) {
  const sablon = vt.tek<{ ad: string }>("SELECT ad FROM belge_sablonu WHERE id = :id", { id: istek.sablonId });
  if (!sablon) throw new Error("Şablon bulunamadı");
  const s0 = sablonIcerik(vt, istek.sablonId);
  const sablonYolu = join(geciciKlasor("sablon"), `${istek.sablonId}_${Date.now()}.docx`);
  writeFileSync(sablonYolu, s0.icerik);
  const dosyalar: string[] = [];
  const hatalar: string[] = [];
  const logolar = new Map<number, string>();
  /** Firmanın logosunu bir kez geçici dosyaya yazar (Python dosya yoluyla çalışır); logo yoksa "". */
  const logoYolu = (firmaId: number) => {
    let yol = logolar.get(firmaId);
    if (yol === undefined) {
      const m = markaGetir(vt, firmaId);
      yol = "";
      if (m.logo) {
        yol = join(geciciKlasor("sablon"), `logo_${firmaId}_${Date.now()}.${m.logoTuru}`);
        writeFileSync(yol, m.logo);
      }
      logolar.set(firmaId, yol);
    }
    return yol;
  };
  for (const id of istek.personelIdler) {
    const p = vt.tek<{ ad: string; soyad: string; firma_id: number }>("SELECT ad, soyad, firma_id FROM personel WHERE id = :id", { id });
    const kim = p ? `${p.ad} ${p.soyad}` : `#${id}`;
    try {
      const tek = istek.personelIdler.length === 1;
      const veri = belgeVerisi(vt, id, {
        izinId: tek ? istek.izinId : null,
        avansId: tek ? istek.avansId : null,
        icraId: tek ? istek.icraId : null,
        arabuluculukId: tek ? istek.arabuluculukId : null,
      });
      if (p) (veri.firma as Record<string, string | number>).logo_yolu = logoYolu(p.firma_id);
      const cikti = join(klasor, `${dosyaAdiTemizle(`${sablon.ad} - ${kim}`)}.docx`);
      const s = await python.cagir<{ docx: string; pdf: string | null }>("belge.doldur", { sablon: sablonYolu, veri, cikti, pdf: istek.pdf }, 180_000);
      const yol = s.pdf ?? s.docx;
      dosyalar.push(yol);
      if (istek.ozluk) {
        ozlukEkle(vt, { personelId: id, ad: sablon.ad, tur: "ÜRETİLEN BELGE", tarih: bugun(), dosyaAdi: basename(yol), icerik: readFileSync(yol) });
      }
    } catch (e) {
      hatalar.push(`${kim}: ${e instanceof Error ? e.message.replace(/^\w+Error: /, "") : String(e)}`);
    }
  }
  return { klasor, dosyalar, hatalar };
}

export function belgeIsleyicileri(vtAl: () => Veritabani, python: PythonIsci, duzenlemeModu: () => boolean): Isleyiciler {
  /** Şablonu geçici .docx'e yazar (Python dosya yoluyla çalışır). */
  const sablonDosyasi = (id: number) => {
    const s = sablonIcerik(vtAl(), id);
    const yol = join(geciciKlasor("sablon"), `${id}_${Date.now()}.docx`);
    writeFileSync(yol, s.icerik);
    return yol;
  };
  const alanlar = (yol: string) => python.cagir<{ degiskenler: string[]; hata: string | null }>("belge.alanlar", { sablon: yol });

  /** İlk kullanımda örnek şablonları ekler (bir kez; kullanıcı silerse geri gelmez). */
  const varsayilanlariYukle = async () => {
    const vt = vtAl();
    if (!duzenlemeModu() || vt.tek("SELECT 1 FROM ayar WHERE anahtar = :a", { a: VARSAYILAN_AYARI })) return;
    const liste = await python.cagir<Array<{ dosya: string; ad: string; tur: string; yol: string }>>(
      "sablon.varsayilanlar", { klasor: geciciKlasor(`varsayilan_${Date.now()}`) });
    vt.islem(() => {
      for (const s of liste) sablonEkle(vt, { firmaId: null, ad: s.ad, tur: s.tur, dosyaAdi: s.dosya, icerik: readFileSync(s.yol), aciklama: "Örnek şablon" });
      vt.calistir("INSERT OR REPLACE INTO ayar (anahtar, deger) VALUES (:a, :d)", { a: VARSAYILAN_AYARI, d: bugun() });
    });
    log.info(`belgeler: ${liste.length} örnek şablon yüklendi`);
  };

  return {
    "sablon:liste": async (firmaId) => {
      try {
        await varsayilanlariYukle();
      } catch (e) {
        log.warn(`örnek şablonlar yüklenemedi: ${String(e)}`);
      }
      return sablonListe(vtAl(), firmaId);
    },
    "sablon:ekle": async (firmaId) => {
      const r = await ac({ title: "Word şablonu seç", properties: ["openFile"], filters: [{ name: "Word", extensions: ["docx"] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const yol = r.filePaths[0];
      const a = await alanlar(yol);
      if (a.hata) throw new Error(`Şablonda yazım hatası: ${a.hata}`);
      return sablonEkle(vtAl(), { firmaId, ad: basename(yol, extname(yol)), tur: "DİĞER", dosyaAdi: basename(yol), icerik: readFileSync(yol) });
    },
    "sablon:guncelle": (id, d) => sablonGuncelle(vtAl(), id, d),
    "sablon:dosyaDegistir": async (id) => {
      const r = await ac({ title: "Yeni Word dosyası", properties: ["openFile"], filters: [{ name: "Word", extensions: ["docx"] }] });
      if (r.canceled || !r.filePaths[0]) return false;
      const a = await alanlar(r.filePaths[0]);
      if (a.hata) throw new Error(`Şablonda yazım hatası: ${a.hata}`);
      sablonGuncelle(vtAl(), id, { dosyaAdi: basename(r.filePaths[0]), icerik: readFileSync(r.filePaths[0]) });
      return true;
    },
    "sablon:ac": async (id) => {
      const s = sablonIcerik(vtAl(), id);
      await geciciAc(s.dosya_adi, s.icerik, "acilan");
    },
    "sablon:disaAktar": (id) => {
      const s = sablonIcerik(vtAl(), id);
      return disaAktar(s.dosya_adi, s.icerik);
    },
    "sablon:sil": (id) => sablonSil(vtAl(), id),
    "sablon:alanlar": (id) => alanlar(sablonDosyasi(id)),
    "belge:alanlar": () => BELGE_ALANLARI,

    "belge:uret": async (istek) => {
      if (!istek.personelIdler.length) throw new Error("Personel seçin");
      const r = await ac({ title: "Belgelerin kaydedileceği klasör", properties: ["openDirectory", "createDirectory"] });
      if (r.canceled || !r.filePaths[0]) return null;
      return belgeleriUret(vtAl(), python, istek, r.filePaths[0]);
    },

    "ozluk:liste": (personelId) => ozlukListe(vtAl(), personelId),
    "ozluk:ekle": async (personelId, tur, tarih) => {
      const r = await ac({
        title: "Özlük dosyasına eklenecek belgeler", properties: ["openFile", "multiSelections"],
        filters: [{ name: "Belgeler", extensions: ["pdf", "jpg", "jpeg", "png", "tif", "tiff", "docx", "doc", "xlsx"] }, { name: "Tümü", extensions: ["*"] }],
      });
      if (r.canceled) return 0;
      const vt = vtAl();
      vt.islem(() => {
        for (const yol of r.filePaths) {
          ozlukEkle(vt, { personelId, ad: basename(yol, extname(yol)), tur, tarih, dosyaAdi: basename(yol), icerik: readFileSync(yol) });
        }
      });
      return r.filePaths.length;
    },
    "kisi:ozlukListe": (kisiId) => kisiOzlukListe(vtAl(), kisiId),
    "kisi:ozlukEkle": async (kisiId, tur, tarih) => {
      const r = await ac({
        title: "Kişi özlük dosyasına eklenecek belgeler", properties: ["openFile", "multiSelections"],
        filters: [{ name: "Belgeler", extensions: ["pdf", "jpg", "jpeg", "png", "tif", "tiff", "docx", "doc", "xlsx"] }, { name: "Tümü", extensions: ["*"] }],
      });
      if (r.canceled) return 0;
      const vt = vtAl();
      vt.islem(() => {
        for (const yol of r.filePaths) {
          kisiOzlukEkle(vt, { kisiId, ad: basename(yol, extname(yol)), tur, tarih, dosyaAdi: basename(yol), icerik: readFileSync(yol) });
        }
      });
      return r.filePaths.length;
    },
    "ozluk:guncelle": (id, d) => ozlukGuncelle(vtAl(), id, d),
    "ozluk:ac": async (id) => {
      const b = ozlukIcerik(vtAl(), id);
      await geciciAc(b.dosya_adi, b.icerik, "ozluk");
    },
    "ozluk:disaAktar": (id) => {
      const b = ozlukIcerik(vtAl(), id);
      return disaAktar(b.dosya_adi, b.icerik);
    },
    "ozluk:sil": (id) => ozlukSil(vtAl(), id),

    "pdf:sec": async () => {
      const r = await ac({ title: "PDF seç", properties: ["openFile", "multiSelections"], filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (r.canceled) return [];
      const sonuc = [];
      for (const yol of r.filePaths) {
        const b = await python.cagir<{ sayfa: number }>("pdf.bilgi", { yol });
        sonuc.push({ yol, ad: basename(yol), sayfa: b.sayfa });
      }
      return sonuc;
    },
    "pdf:birlestir": async (yollar) => {
      const r = await kaydet({ title: "Birleştirilmiş PDF", defaultPath: "birlestirilmis.pdf", filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (r.canceled || !r.filePath) return null;
      return (await python.cagir<{ pdf: string }>("pdf.birlestir", { yollar, cikti: r.filePath })).pdf;
    },
    "pdf:bol": async (yol, araliklar) => {
      const r = await ac({ title: "Parçaların kaydedileceği klasör", properties: ["openDirectory", "createDirectory"] });
      if (r.canceled || !r.filePaths[0]) return null;
      return (await python.cagir<{ dosyalar: string[] }>("pdf.bol", { yol, klasor: r.filePaths[0], araliklar })).dosyalar;
    },
  };
}

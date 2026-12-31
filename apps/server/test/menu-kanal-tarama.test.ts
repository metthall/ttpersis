/**
 * Menüde görünen her ekran, açılırken çağırdığı OKUMA kanallarında 403 almamalı: "menü görünüyor ama ekran boş" hatasını önler.
 * Her hazır rol × her görünür modül için, o modülün sayfa dosyasındaki window.api çağrılarından (yazma olmayanlar) her birinin kapısı
 * rolün izinleriyle geçilebilmeli. Kayıt tabloları (kayit:*) ayrı denetlenir (tablo okuma izni).
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KANALLAR } from "../src/rotalar/rpc.js";
import { KANAL_IZIN } from "../src/yetki/kanal-izin.js";
import { hazirRoller } from "../src/yetki/hazir-roller.js";
import { YAZMA_KANALLARI } from "../../desktop/src/shared/api.js";

const KOK = fileURLToPath(new URL("../../desktop/src/renderer/src/", import.meta.url));
/** Ekranın açılışında zorunlu olmayan, yalnız bilinçli kullanıcı işlemiyle çağrılan okuma kanalları (menü görünse de bu işlem ayrı izin ister). */
const ISLEM_ISTEGE_BAGLI = new Set<string>([
  "dosya:excelSec", "dosya:tabloSec", "dosya:klasorSec", "python:ping", "python:excelOzet", "python:tabloOku", "python:betikCalistir", "python:betikBicimle",
  "maas:oku", "maas:yaz", "maas:modulVeri", "uygulama:bilgi",
]);

function modulIzinleri(): Record<string, string> {
  const blok = /const MODUL_IZNI[^{]*\{([\s\S]*?)\n\};/.exec(readFileSync(`${KOK}moduller.ts`, "utf8"))![1]!;
  return Object.fromEntries([...blok.matchAll(/(\w+):\s*"([a-zA-Z.]+)"/g)].map((m) => [m[1]!, m[2]!]));
}
/** Sayfa kaynağında islemIzni("x") / izinli("x") ile korunan izinler: o izin yoksa çağrı arayüzde hiç yapılmaz. */
const korumalar: Record<string, Set<string>> = {};
function ekIzinler(): Record<string, string[]> {
  const blok = /const MODUL_EK_IZIN[^{]*\{([\s\S]*?)\n\};/.exec(readFileSync(`${KOK}moduller.ts`, "utf8"))![1]!;
  return Object.fromEntries([...blok.matchAll(/(\w+):\s*\[([^\]]*)\]/g)].map((m) => [m[1]!, [...m[2]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!)]));
}
function sayfaCagrilari(): Record<string, string[]> {
  const m = readFileSync(`${KOK}moduller.ts`, "utf8");
  const sonuc: Record<string, string[]> = {};
  for (const x of m.matchAll(/id: "(\w+)",[^\n]*?import\("\.\/sayfalar\/([\w/]+)"\)/g)) {
    let kaynak = "";
    try { kaynak = readFileSync(`${KOK}sayfalar/${x[2]}.tsx`, "utf8"); } catch { continue; }
    korumalar[x[1]!] = new Set([...kaynak.matchAll(/(?:islemIzni|izinli)\("([a-zA-Z.]+)"\)/g)].map((y) => y[1]!));
    sonuc[x[1]!] = [...new Set([...kaynak.matchAll(/window\.api\["([\w:]+)"\]/g)].map((y) => y[1]!))];
  }
  return sonuc;
}

describe("menü × rol: görünen ekranın okuma kanalları 403 almaz", () => {
  const izinler = modulIzinleri(), cagrilar = sayfaCagrilari(), ek = ekIzinler();
  it("tarama çalışıyor (modül ve çağrı sayısı)", () => {
    expect(Object.keys(izinler).length).toBeGreaterThan(15);
    expect(Object.keys(cagrilar).length).toBeGreaterThan(20);
  });
  for (const rol of hazirRoller()) {
    it(`${rol.kod}`, () => {
      const k = new Set(rol.izinler);
      const ihlal: string[] = [];
      for (const [modul, kanallar] of Object.entries(cagrilar)) {
        const gerek = izinler[modul];
        if ((gerek && !k.has(gerek)) || (ek[modul] ?? []).some((e) => !k.has(e))) continue; // menüde görünmez
        if (modul === "ayarlar") continue; // her kart kendi izniyle açılır (Ayarlar.tsx)
        for (const ch of kanallar) {
          if (YAZMA_KANALLARI.has(ch as never) || ISLEM_ISTEGE_BAGLI.has(ch) || ch.startsWith("kayit:")) continue;
          if (!(ch in KANALLAR)) continue; // yalnız masaüstü kanalı (sunucuda yok; web adaptörü karşılar)
          const kayit = KANAL_IZIN[ch];
          if (!kayit) { ihlal.push(`${modul}: ${ch} kapı kaydı yok`); continue; }
          const eksik = kayit.gerek.filter((g) => !k.has(g) && !korumalar[modul]!.has(g));
          if (eksik.length) ihlal.push(`${modul}: ${ch} → eksik: ${eksik.join(", ")}`);
        }
      }
      expect(ihlal).toEqual([]);
    });
  }
});

describe("yazma kanalı çağıran her sayfa izne/salt okunur duruma bakar", () => {
  // Bu dosyalar yazma çağrısı yapar ama kendi içinde salt okunur/izin denetimi taşımaz; gerekçeleri:
  const ISTISNA: Record<string, string> = {
    "Onizleme.tsx": "BelgeOkuyucu yazma iznini (salt okunur + belgeoku.yaz + TC/ücret) hesaplayıp `yazar` ile verir; yoksa onay düğmesi görünmez",
    "SablonTanimla.tsx": "BelgeOkuyucu izinleri hesaplayıp `yazar` (belgeoku.sablon) ve `secebilir` (belgeoku.yaz) ile verir; yoksa alan ve düğmeler kapalı",
    "Ayarlar.tsx": "kartlar izin anahtarlarıyla açılır (yedek.yonet, sistem.*); geriYukle yalnız masaüstü",
    "ArabuluculukPenceresi.tsx": "pencereyi açan Hukuk ekranı salt okunurken düğmeyi göstermez",
    "Formlar.tsx": "finans/hukuk formları: açan ekran salt okunurken düğmeleri göstermez",
    "OnayPenceresi.tsx": "Mesai onay penceresi: açan düğme salt okunurken kapalı",
    "NakilDialog.tsx": "Personel nakil penceresi: açan ekran izne bağlı",
    "Duzeltme.tsx": "Puantaj düzeltme penceresi: açan ekran izne bağlı",
    "PrimTablosu.tsx": "PrimSayfa yazma iznini (salt okunur + izin) hesaplayıp `yaz` ile verir; `yaz` yoksa alan ve düğmeler kapalı",
    "PrimMkd.tsx": "PrimSayfa yazma iznini (salt okunur + izin) hesaplayıp `yaz` ile verir; `yaz` yoksa alan ve düğmeler kapalı",
    "PrimOdemeTablosu.tsx": "PrimSayfa yazma/gönderme iznini hesaplayıp `yaz`/`gonderir` ile verir; yetki yoksa alan ve düğmeler kapalı",
    "ApiYonetim.tsx": "ekran yalnız api.yonet ile menüde görünür; okuma ve yazma aynı tek izindir, her kanal sunucuda da onu arar", "AnahtarPenceresi.tsx": "yalnız ApiYonetim içinden açılır (aynı izin)",
    "ExcelAktar.tsx": "SatisGecmisi yazma iznini (salt okunur + izin) hesaplayıp `yaz` ile verir; `yaz` yoksa düğmeler görünmez",
    "KisiselKotalar.tsx": "PrimSayfa yazma iznini (salt okunur + izin) hesaplayıp `yaz` ile verir; `yaz` yoksa alan ve düğmeler kapalı",
    "PrimSekmeleri.tsx": "PrimSayfa yazma iznini (salt okunur + izin) hesaplayıp `yaz` ile verir; `yaz` yoksa alan ve düğmeler kapalı",
    "PrimParametreleri.tsx": "PrimSayfa yazma iznini (salt okunur + izin) hesaplayıp `yaz` ile verir; `yaz` yoksa alan ve düğmeler kapalı",
    "CalismaFormu.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) denetleyerek açar",
    "KisiEkleModal.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) denetleyerek açar",
    "TopluDuzenleModal.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) denetleyerek açar",
    "CalismaExcelModal.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) denetleyerek açar",
    "ButceHedefModal.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) denetleyerek açar",
    "KurallarSekmesi.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) hesaplayıp `yaz` ile verir; `yaz` yoksa alanlar ve kaydet düğmesi kapalı",
    "KiyasSekmesi.tsx": "PrimCalismalari yazma iznini (salt okunur + prim.yaz) hesaplayıp `yaz` ile verir; `yaz` yoksa resmîleştirme düğmesi görünmez",
    "NormHedefModal.tsx": "NormKadro yazma iznini (salt okunur + puantaj.yaz) denetleyerek açar; kalıcı norm için sunucu ayrıca lokasyon.yaz arar",
    "NormExcelModal.tsx": "NormKadro yazma iznini (salt okunur + puantaj.yaz) denetleyerek açar; kalıcı norm için sunucu ayrıca lokasyon.yaz arar",
    "TalepModal.tsx": "NormKadro / TalepSekmesi yazma iznini (salt okunur + puantaj.yaz) denetleyerek açar",
    "Calismalar.tsx": "Otomasyon ekranı yazma iznini (salt okunur + otomasyon.yaz) hesaplayıp `yazar` ile verir; yoksa düğmeler görünmez",
    "Duzenleyici.tsx": "Otomasyon ekranı yazma iznini (salt okunur + otomasyon.yaz) hesaplayıp `yazar` ile verir; yoksa düğmeler görünmez, alanlar kapalı",
    "YanHakFormu.tsx": "YanHakEkrani salt okunurken (yanhak.yaz yok) pencereyi açmaz", "OzelKuralPenceresi.tsx": "Mesai.tsx yalnız salt okunur değilken açar",
    "YanHakExcel.tsx": "YanHakEkrani salt okunurken (yanhak.yaz yok) pencereyi açmaz",
    "MaasCalismalariSayfa.tsx": "yalnız okuma + dosya seçimi (bordro.oku); yazma kanalı yok",
  };
  function dosyalar(d: string): string[] {
    return readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dosyalar(`${d}/${e.name}`) : e.name.endsWith(".tsx") ? [`${d}/${e.name}`] : []));
  }
  it("izin denetimsiz yazma sayfası yok (istisnalar gerekçeli)", () => {
    const yazmalar = [...YAZMA_KANALLARI].filter((k) => !String(k).startsWith("kayit:"));
    const eksik: string[] = [];
    for (const f of dosyalar(`${KOK}sayfalar`)) {
      const kaynak = readFileSync(f, "utf8");
      const yazar = yazmalar.some((k) => kaynak.includes(`window.api["${k}"]`));
      if (!yazar) continue;
      if (/saltOkunur|useSaltOkunur|islemIzni\(|izinli\(/.test(kaynak)) continue;
      const ad = f.slice(f.lastIndexOf("/") + 1);
      if (!ISTISNA[ad]) eksik.push(ad);
    }
    expect(eksik).toEqual([]);
  });
});

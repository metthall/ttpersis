/** Yönetim (yalnız sunucu sürümü): kullanıcılar, roller, izin grupları, oturumlar, denetim izi, parametre onayı ve dış API anahtarları. */
import type { ApiAnahtarSatiri, ApiGunlukSatiri, ApiOzeti } from "../../../../shared/api";
import { kullaniciIzinleri } from "../../moduller";
import { sekme, type Alan, type Baglam, type Bolum, type Ekran, type FormDegeri, type Islem, type Renk } from "../tipler";
import { api, bolum, cift, formKaydet, metin, onayla, silIslemi } from "./ortak";

/** Sunucunun yönetim uçları. Masaüstünde sunucu istemcisi yüklenmez. */
async function istek<T = unknown>(yontem: "GET" | "POST" | "PUT" | "DELETE", yol: string, govde?: unknown): Promise<T> {
  if (kullaniciIzinleri() === null) throw new Error("Bu ekran yalnız sunucu sürümünde çalışır.");
  return (await import("../../web/api-istemci")).istek<T>(yontem, `/api/${yol}`, govde);
}
const zaman = (z: string | null | undefined): string => (z ? new Date(z).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

/** Bir kez gösterilen gizli metin: kutudan seçilip kopyalanabilir. İletiye ve günlüğe yazılmaz. */
async function birKezGoster(b: Baglam, baslik: string, alanlar: [string, string][], aciklama: string): Promise<void> {
  const d = await b.arac.form(baslik, alanlar.map(([etiket, _], i) => ({ ad: String(i), etiket })), Object.fromEntries(alanlar.map(([, m], i) => [String(i), m])), {
    aciklama, dugme: `${alanlar[0]![0]}: kopyala ve kapat`,
    kaydet: async () => { try { await navigator.clipboard.writeText(alanlar[0]![1]); } catch { throw new Error("Panoya yazılamadı. Metin seçiliyken Ctrl C ile kopyalayın, sonra Esc ile kapatın."); } },
  });
  b.arac.ileti(d ? "Kopyalandı." : "Kapatıldı.", "iyi");
}

/** Çoklu seçim, formda [x] alanlarıyla. */
const cokluAlan = (onEk: string, l: { deger: string; etiket: string }[], bolumAdi: string): Alan[] => l.map((x, i) => ({ ad: `${onEk}${x.deger}`, etiket: x.etiket, t: "evet", bolum: i ? undefined : bolumAdi }));
const cokluIlk = (onEk: string, l: { deger: string }[], secili: readonly (string | number)[]): FormDegeri => Object.fromEntries(l.map((x) => [`${onEk}${x.deger}`, secili.some((s) => String(s) === x.deger) ? "1" : "0"]));
const cokluOku = (onEk: string, d: FormDegeri): string[] => Object.keys(d).filter((k) => k.startsWith(onEk) && d[k] === "1").map((k) => k.slice(onEk.length));

interface Kullanici { id: number; kullanici_adi: string; ad_soyad: string; rol_kod: string; tum_firmalar: boolean; aktif: boolean; parola_degistirmeli: boolean; kilit_bitis: string | null; son_giris: string | null; surum: number; firmalar: (number | string)[] }
interface Rol { kod: string; ad: string; aciklama: string | null; sistem: boolean; hazir: boolean; eski: boolean; kullanici_sayisi: number; gruplar: number[] }
type Durum = "ver" | "yasakla";
interface Grup { id: number; kod: string; ad: string; aciklama: string | null; sistem: boolean; izinler: Record<string, Durum>; roller: string[]; kisiSayisi: number }
interface Madde { kod: string; ad: string; aciklama: string; modul: string; ekran: string; ima?: string }
interface EtkinIzin { kod: string; ad: string; modul: string; ekran: string; acik: boolean; neden: string; veren: string[]; yasaklayan: string[] }
interface Oturum { id: number; kullanici_adi: string; olusturma: string; son_etkinlik: string; bitis: string; ip: string | null; ajan: string | null }
interface Kayit { id: number; zaman: string; kullanici: string | null; tablo: string; kayit_id: number | null; islem: string | null; olay: string | null; ip: string | null; eski: unknown; yeni: unknown }
interface Talep { id: number; baslangic: string; firma_id: number | null; veri: unknown; aciklama: string; talep_eden: string; talep_zamani: string; durum: string; karar_veren: string | null; karar_zamani: string | null; karar_notu: string | null }
interface GenelDurum {
  sunucu: { surum: string | null; sema: number; calismaSuresiSn: number; veritabaniMs: number; node: string }; yedek: { tanimli: boolean; zaman: string | null; tamam: boolean; uyari: string | null; kopyaVar: boolean | null };
  aktifKullanicilar: { kullanici_adi: string; ad_soyad: string; rol_kod: string; son_etkinlik: string; oturum: number }[]; aylar: { firma_kod: string; yil: number; ay: number; sube: number; kilitli: number }[];
  bekleyenTalepler: { id: number; baslangic: string; aciklama: string; talep_eden: string }[]; sonIslemler: { zaman: string; kullanici: string | null; tablo: string; islem: string | null; olay: string | null }[];
}
const roller = async () => (await istek<{ roller: Rol[] }>("GET", "roller-gruplu")).roller;
const gruplar = async () => (await istek<{ gruplar: Grup[] }>("GET", "izin-gruplari")).gruplar;
const grupSec = (l: Grup[]) => l.map((g) => ({ deger: String(g.id), etiket: g.ad }));

/* ---- Kullanıcılar ---- */
async function kullaniciFormu(b: Baglam, k: Kullanici | null, rl: Rol[]): Promise<boolean> {
  const firmalar = b.firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} ${f.unvan}`.slice(0, 32) }));
  const alanlar: Alan[] = [
    k ? { ad: "kullaniciAdi", etiket: "Kullanıcı adı", salt: true } : { ad: "kullaniciAdi", etiket: "Kullanıcı adı", zorunlu: true, ipucu: "küçük harf, örnek: ad.soyad" },
    { ad: "adSoyad", etiket: "Ad soyad", zorunlu: true },
    { ad: "rol", etiket: "Rol", t: "secim", zorunlu: true, secenekler: rl.filter((r) => !r.eski || r.kullanici_sayisi || r.kod === k?.rol_kod).map((r) => ({ deger: r.kod, etiket: r.ad })) },
    ...(k ? [{ ad: "aktif", etiket: "Hesap açık", t: "evet" as const }] : []),
    { ad: "tum", etiket: "Tüm firmaları görür", t: "evet", ipucu: "sonradan eklenenler dahil" },
    ...cokluAlan("f", firmalar, "Göreceği firmalar (yukarısı hayırsa)"),
  ];
  let gecici = "";
  const oldu = await formKaydet(b, k ? k.ad_soyad : "Yeni kullanıcı", alanlar, { kullaniciAdi: k?.kullanici_adi ?? "", adSoyad: k?.ad_soyad ?? "", rol: k?.rol_kod ?? "", aktif: k?.aktif === false ? "0" : "1", tum: k?.tum_firmalar ? "1" : "0", ...cokluIlk("f", firmalar, k?.firmalar ?? []) }, async (d) => {
    const tumFirmalar = d.tum === "1", secili = tumFirmalar ? [] : cokluOku("f", d).map(Number);
    if (!tumFirmalar && !secili.length) throw new Error("En az bir firma seçin ya da tüm firmaları işaretleyin.");
    const g = { adSoyad: d.adSoyad!.trim(), rol: d.rol, tumFirmalar, firmalar: secili };
    if (k) await istek("PUT", `kullanicilar/${k.id}`, { ...g, surum: k.surum, aktif: d.aktif === "1" });
    else gecici = (await istek<{ geciciParola: string }>("POST", "kullanicilar", { ...g, kullaniciAdi: d.kullaniciAdi!.trim().toLowerCase() })).geciciParola;
  }, { aciklama: k ? "Rolü, firmaları ya da hesabı kısıtlarsanız kişinin açık oturumları kapanır." : "Kaydedince geçici parola bir kez gösterilir; kişi ilk girişte değiştirir." });
  if (gecici) await birKezGoster(b, "Geçici parola", [["Parola", gecici]], "Yalnız şimdi gösterilir. Kişiye güvenli bir yoldan iletin.");
  return oldu;
}
const etkinIzinler = (k: Kullanici): Ekran => ({
  baslik: `Etkin izinler: ${k.ad_soyad}`,
  sekmeler: [sekme<EtkinIzin>({
    ad: "İzinler", anahtar: (r) => r.kod, sabit: 1,
    yukle: async () => { const l = (await istek<{ izinler: EtkinIzin[] }>("GET", `kullanicilar/${k.id}/etkin-izinler`)).izinler; return { satirlar: l, ozet: [["Açık", String(l.filter((x) => x.acik).length), "iyi"], ["Kapalı", String(l.filter((x) => !x.acik).length)]] }; },
    kolonlar: [{ b: "İzin", d: (r) => r.ad, g: 46 }, { b: "Durum", d: (r) => (r.acik ? "açık" : "kapalı"), renk: (r) => (r.acik ? "iyi" : r.yasaklayan.length ? "hata" : "soluk") }, { b: "Bölüm", d: (r) => r.modul }, { b: "Ekran", d: (r) => r.ekran, g: 30 }, { b: "Neden", d: (r) => r.neden, g: 60 }],
    ayrinti: (r) => [bolum(r.ad, [cift("Durum", r.acik ? "açık" : "kapalı", r.acik ? "iyi" : "hata"), cift("Neden", r.neden), cift("Veren", r.veren.join(", ")), cift("Yasaklayan", r.yasaklayan.join(", ")), cift("Kod", r.kod)])],
  })],
});
const kullaniciSekmesi = sekme<Kullanici>({
  ad: "Kullanıcılar", anahtar: (r) => String(r.id),
  yukle: async () => { const [k, rl] = await Promise.all([istek<{ kullanicilar: Kullanici[] }>("GET", "kullanicilar"), roller()]); return { satirlar: k.kullanicilar, ek: rl, ozet: [["Hesap", String(k.kullanicilar.length)], ["Açık", String(k.kullanicilar.filter((x) => x.aktif).length)]] }; },
  kolonlar: (ek) => { const ad = new Map((ek as Rol[] | undefined)?.map((r) => [r.kod, r.ad])); return [{ b: "Kullanıcı adı", d: (r) => r.kullanici_adi, g: 30 }, { b: "Ad soyad", d: (r) => r.ad_soyad, g: 34 }, { b: "Rol", d: (r) => ad.get(r.rol_kod) ?? r.rol_kod, g: 30 }, { b: "Firmalar", d: (r) => (r.tum_firmalar ? "Tümü" : `${r.firmalar.length} firma`) },
    { b: "Durum", d: (r) => (!r.aktif ? "kapalı" : r.kilit_bitis && new Date(r.kilit_bitis) > new Date() ? "kilitli" : r.parola_degistirmeli ? "parola bekliyor" : "açık"), renk: (r) => (!r.aktif ? "soluk" : r.kilit_bitis && new Date(r.kilit_bitis) > new Date() ? "hata" : r.parola_degistirmeli ? "uyari" : "iyi") }, { b: "Son giriş", d: (r) => zaman(r.son_giris) }]; },
  ayrinti: (r, ek) => [bolum(r.ad_soyad, [cift("Kullanıcı adı", r.kullanici_adi), cift("Rol", (ek as Rol[]).find((x) => x.kod === r.rol_kod)?.ad ?? r.rol_kod), cift("Hesap", r.aktif ? "açık" : "kapalı", r.aktif ? "iyi" : "soluk"), cift("Son giriş", zaman(r.son_giris) || "hiç"), cift("Kilit bitişi", zaman(r.kilit_bitis))])],
  ac: async (r, b) => kullaniciFormu(b, r, await roller()),
  islemler: (r, _s, b, ek) => [
    { ad: "Yeni kullanıcı", fn: "yeni", yazma: true, calis: () => kullaniciFormu(b, null, (ek as Rol[]) ?? []) },
    ...(r ? [
      { ad: `Düzenle: ${r.ad_soyad}`, fn: "duzenle", yazma: true, calis: () => kullaniciFormu(b, r, (ek as Rol[]) ?? []) },
      { ad: "Etkin izinlerini gör", calis: () => b.arac.ac(etkinIzinler(r)) },
      { ad: "Kişiye özel ek izin grupları", yazma: true, calis: async () => {
        const [l, var_] = await Promise.all([gruplar(), istek<{ gruplar: number[] }>("GET", `kullanicilar/${r.id}/gruplar`)]);
        return formKaydet(b, `Ek gruplar: ${r.ad_soyad}`, cokluAlan("g", grupSec(l), "Rolüne ek olarak"), cokluIlk("g", grupSec(l), var_.gruplar), (d) => istek("PUT", `kullanicilar/${r.id}/gruplar`, { gruplar: cokluOku("g", d).map(Number) }), { aciklama: "Bir grup yasaklıyorsa, başka grup verse de o izin kapalıdır." });
      } },
      { ad: "Parolasını sıfırla", yazma: true, calis: async () => {
        if (!(await b.arac.onay(`${r.ad_soyad} için yeni geçici parola üretilsin mi?`, { aciklama: "Eski parola hemen geçersiz olur ve açık oturumları kapanır.", tehlike: true }))) return false;
        const s = await istek<{ geciciParola: string }>("POST", `kullanicilar/${r.id}/parola-sifirla`, {});
        await birKezGoster(b, "Geçici parola", [["Parola", s.geciciParola]], `${r.kullanici_adi} için. Yalnız şimdi gösterilir; ilk girişte değiştirilir.`);
        return true;
      } },
      { ad: "Bütün oturumlarını kapat", yazma: true, calis: () => onayla(b, `${r.ad_soyad} her yerden çıkarılsın mı?`, () => istek("DELETE", `kullanicilar/${r.id}/oturumlar`), "Oturumlar kapatıldı.", { tehlike: true }) },
    ] satisfies Islem[] : []),
  ],
});

/* ---- Roller ---- */
async function rolFormu(b: Baglam, r: Rol | null): Promise<boolean> {
  const l = grupSec(await gruplar());
  return formKaydet(b, r ? `Rol: ${r.ad}` : "Yeni rol", [
    { ad: "kod", etiket: "Kod", zorunlu: true, salt: !!r, denetle: (d) => (/^[A-Za-z0-9_]{2,40}$/.test(d) ? null : "Kod İngilizce harf, rakam ve _ olabilir (2-40)") }, { ad: "ad", etiket: "Ad", zorunlu: true }, ...cokluAlan("g", l, "İzin grupları"),
  ], { kod: r?.kod ?? "", ad: r?.ad ?? "", ...cokluIlk("g", l, r?.gruplar ?? []) }, (d) => {
    const g = { ad: d.ad!.trim(), gruplar: cokluOku("g", d).map(Number) };
    return r ? istek("PUT", `roller/${encodeURIComponent(r.kod)}`, g) : istek("POST", "roller", { ...g, kod: d.kod!.toUpperCase() });
  }, r?.kullanici_sayisi ? { aciklama: `Bu rolde ${r.kullanici_sayisi} kullanıcı var; değişiklik hemen geçerli olur.` } : undefined);
}
const rolAc = (b: Baglam, r: Rol) => { if (r.kod !== "YONETICI") return rolFormu(b, r); b.arac.ileti("Yönetici rolü değiştirilemez.", "uyari"); return false; };
const rolSekmesi = sekme<Rol>({
  ad: "Roller", anahtar: (r) => r.kod,
  yukle: async () => { const [l, g] = await Promise.all([roller(), gruplar()]); return { satirlar: l.filter((r) => !r.eski || r.kullanici_sayisi), ek: new Map(g.map((x) => [x.id, x.ad])) }; },
  kolonlar: (ek) => [{ b: "Rol", d: (r) => r.ad, g: 34 }, { b: "Kullanıcı", d: (r) => r.kullanici_sayisi, t: "sayi" }, { b: "Tür", d: (r) => (r.sistem ? "sistem" : r.hazir ? "hazır" : "özel"), renk: () => "soluk" }, { b: "İzin grupları", d: (r) => r.gruplar.map((g) => (ek as Map<number, string> | undefined)?.get(g) ?? g).join(", "), g: 70 }],
  ayrinti: (r) => [bolum(r.ad, [cift("Kod", r.kod), cift("Açıklama", r.aciklama)])],
  ac: (r, b) => rolAc(b, r),
  islemler: (r, _s, b) => [{ ad: "Yeni rol", fn: "yeni", yazma: true, calis: () => rolFormu(b, null) }, ...(r ? [{ ad: `Düzenle: ${r.ad}`, fn: "duzenle" as const, yazma: true, calis: () => rolAc(b, r) }] : [])],
});

/* ---- İzin grupları ---- */
const DURUM_ADI: Record<string, [string, Renk]> = { ver: ["verir", "iyi"], yasakla: ["yasaklar", "hata"], "": ["", "soluk"] };
const grupIzinleri = (id: number, ad: string): Ekran => {
  let g: Grup;
  const yaz = async (b: Baglam, l: Madde[], d: Durum | "") => {
    if (g.sistem) { b.arac.ileti("Hazır yönetici grubu değiştirilemez; kopyasını oluşturun.", "uyari"); return false; }
    const izinler = { ...g.izinler };
    for (const m of l) if (d) izinler[m.kod] = d; else delete izinler[m.kod];
    const s = await istek<{ uyarilar?: string[] }>("PUT", `izin-gruplari/${id}`, { izinler });
    b.arac.ileti(s.uyarilar?.length ? s.uyarilar.join(" ") : `${l.length} izin kaydedildi.`, s.uyarilar?.length ? "uyari" : "iyi");
    return true;
  };
  return {
    baslik: `İzin grubu: ${ad}`,
    sekmeler: [sekme<Madde>({
      ad: "İzinler", anahtar: (r) => r.kod, sabit: 1,
      yukle: async () => {
        const [k, l] = await Promise.all([istek<{ agac: { modul: string; ekranlar: { ekran: string; maddeler: Madde[] }[] }[] }>("GET", "yetki/katalog"), gruplar()]);
        g = l.find((x) => x.id === id)!;
        const d = Object.values(g.izinler);
        return { satirlar: k.agac.flatMap((m) => m.ekranlar.flatMap((e) => e.maddeler)), ozet: [["Verdiği", String(d.filter((x) => x === "ver").length), "iyi"], ["Yasakladığı", String(d.filter((x) => x === "yasakla").length), "hata"]], uyarilar: g.sistem ? ["Hazır grup: yalnız görülebilir."] : [] };
      },
      kolonlar: [{ b: "İzin", d: (r) => r.ad, g: 46 }, { b: "Durum", d: (r) => DURUM_ADI[g.izinler[r.kod] ?? ""]![0], renk: (r) => DURUM_ADI[g.izinler[r.kod] ?? ""]![1] }, { b: "Bölüm", d: (r) => r.modul }, { b: "Ekran", d: (r) => r.ekran, g: 30 }, { b: "Açıklama", d: (r) => r.aciklama, g: 80 }],
      ayrinti: (r) => [bolum(r.ad, [cift("Açıklama", r.aciklama), cift("Kod", r.kod), cift("Yanında gelir", r.ima)])],
      ac: async (r, b) => { const d = g.sistem ? "" : await b.arac.sec(r.ad, [{ deger: "ver", etiket: "Verir" }, { deger: "yasakla", etiket: "Yasaklar (başka grup verse de kapalı)" }, { deger: "", etiket: "Boş (bu grup karışmaz)" }], g.izinler[r.kod] ?? ""); return d === null ? false : yaz(b, [r], d as Durum | ""); },
      islemler: (_r, s, b) => (["ver", "yasakla", ""] as const).map((d): Islem => ({ ad: `${{ ver: "Ver", yasakla: "Yasakla", "": "Boş bırak" }[d]} (${s.length} izin)`, yazma: true, calis: () => yaz(b, s, d) })),
    })],
  };
};
async function grupFormu(b: Baglam, g: Grup | null, kopya: boolean): Promise<boolean> {
  return formKaydet(b, !g ? "Yeni izin grubu" : kopya ? `Kopyala: ${g.ad}` : g.ad, [{ ad: "ad", etiket: "Ad", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama" }], { ad: !g ? "" : kopya ? `${g.ad} (kopya)` : g.ad, aciklama: g?.aciklama ?? "" },
    (d) => (g && !kopya ? istek("PUT", `izin-gruplari/${g.id}`, { ad: d.ad, aciklama: d.aciklama || null }) : istek("POST", "izin-gruplari", { ad: d.ad, aciklama: d.aciklama || null, izinler: g?.izinler ?? {} })), { bitti: "Kaydedildi. İzinlerini görmek için Enter." });
}
const grupSekmesi = sekme<Grup>({
  ad: "İzin grupları", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: await gruplar() }),
  kolonlar: [{ b: "Grup", d: (r) => r.ad, g: 40 }, { b: "Verdiği", d: (r) => Object.values(r.izinler).filter((x) => x === "ver").length, t: "sayi" }, { b: "Yasakladığı", d: (r) => Object.values(r.izinler).filter((x) => x === "yasakla").length || null, t: "sayi", renk: () => "hata" }, { b: "Rol", d: (r) => r.roller.length, t: "sayi" }, { b: "Kişiye özel", d: (r) => r.kisiSayisi || null, t: "sayi" }, { b: "Tür", d: (r) => (r.sistem ? "hazır" : "özel"), renk: () => "soluk" }, { b: "Açıklama", d: (r) => r.aciklama, g: 70 }],
  ac: (r, b) => b.arac.ac(grupIzinleri(r.id, r.ad)),
  islemler: (r, _s, b) => [
    { ad: "Yeni izin grubu", fn: "yeni", yazma: true, calis: () => grupFormu(b, null, false) },
    ...(r ? [{ ad: `İzinleri: ${r.ad}`, calis: () => b.arac.ac(grupIzinleri(r.id, r.ad)) }, { ad: "Kopyasını oluştur", yazma: true, calis: () => grupFormu(b, r, true) }] : []),
    ...(r && !r.sistem ? [{ ad: "Adını ve açıklamasını düzenle", fn: "duzenle" as const, yazma: true, calis: () => grupFormu(b, r, false) }, silIslemi(b, "Grubu sil", `"${r.ad}" izin grubu silinsin mi?`, () => istek("DELETE", `izin-gruplari/${r.id}`))] : []),
  ],
});

/* ---- Oturumlar, denetim izi, durum, parametre onayı ---- */
const oturumSekmesi = sekme<Oturum>({
  ad: "Açık oturumlar", anahtar: (r) => String(r.id), yukle: async () => ({ satirlar: (await istek<{ oturumlar: Oturum[] }>("GET", "oturumlar")).oturumlar }),
  kolonlar: [{ b: "Kullanıcı", d: (r) => r.kullanici_adi, g: 30 }, { b: "Son hareket", d: (r) => zaman(r.son_etkinlik) }, { b: "Giriş", d: (r) => zaman(r.olusturma) }, { b: "Bitiş", d: (r) => zaman(r.bitis) }, { b: "Adres", d: (r) => r.ip }, { b: "Tarayıcı", d: (r) => r.ajan, g: 50 }],
  islemler: (r, s, b) => (r ? [{ ad: `Oturumu kapat (${s.length})`, fn: "sil", yazma: true, calis: () => onayla(b, `${s.length} oturum kapatılsın mı?`, async () => { for (const x of s) await istek("DELETE", `oturumlar/${x.id}`); }, "Kapatıldı.", { tehlike: true, aciklama: "Kendi oturumunuzu kapatırsanız yeniden giriş yaparsınız." }) }] : []),
});

const OLAY: Record<string, string> = {
  GIRIS: "Giriş yaptı", CIKIS: "Çıkış yaptı", GIRIS_BASARISIZ: "Hatalı giriş denemesi", GIRIS_ENGELLENDI: "Giriş engellendi", HESAP_KILITLENDI: "Hesap kilitlendi", IZIN_YOK: "Yetkisiz deneme", PAROLA_DEGISTI: "Parola değişti",
  PAROLA_DEGISTIRME_BASARISIZ: "Parola değiştirilemedi", PAROLA_SIFIRLANDI: "Parola sıfırlandı", OTURUM_SONLANDIRILDI: "Oturum kapatıldı", TUM_OTURUMLAR_SONLANDIRILDI: "Bütün oturumlar kapatıldı", KULLANICI_OLUSTURULDU: "Kullanıcı oluşturuldu",
  ILK_YONETICI: "İlk yönetici oluşturuldu", KULLANICI_ADI_DEGISTI: "Kullanıcı adı değişti", YETKI_DEGISTI: "Yetki değişti", YETKI_GRUBU_DEGISTI: "Yetki grubu değişti", YETKI_ROLU_DEGISTI: "Rol değişti", YETKI_KISIYE_OZEL_DEGISTI: "Kişiye özel yetki değişti", AY_KILITLENDI: "Ay kilitlendi",
  AY_KILIDI_ACILDI: "Ay kilidi açıldı", DONEM_ACILDI: "Dönem açıldı", DONEM_KILIDI_ALINDI: "Düzenlemeye başladı", DONEM_KILIDI_BIRAKILDI: "Düzenlemeyi bıraktı", PARAMETRE_TALEBI: "Parametre talebi açıldı", PARAMETRE_ONAYLANDI: "Parametre onaylandı",
  PARAMETRE_REDDEDILDI: "Parametre reddedildi", PARAMETRE_TALEBI_IPTAL: "Parametre talebi geri çekildi", DOSYA_YUKLENDI: "Dosya yüklendi", DOSYA_SILINDI: "Dosya silindi", CIKTI_ISTENDI: "Çıktı istendi", CIKTI_INDIRILDI: "Çıktı indirildi",
  BELGE_URETILDI: "Belge üretildi", OZLUK_INDIRILDI: "Özlük belgesi indirildi", EXCEL_AKTARIMI: "Excel aktarımı", ZIRVE_AKTARIMI: "Zirve aktarımı", ZIRVE_PUANTAJ_AKTARIMI: "Zirve puantaj aktarımı", VERI_KONTROLU: "Veri kontrolü",
};
const ISLEM: Record<string, string> = { EKLE: "Eklendi", GUNCELLE: "Değiştirildi", "GÜNCELLE": "Değiştirildi", SIL: "Silindi", "SİL": "Silindi" };
const olayAdi = (k: { olay: string | null; islem: string | null }) => (k.olay ? OLAY[k.olay] ?? k.olay : ISLEM[k.islem ?? ""] ?? metin(k.islem));
const TEHLIKE = new Set(["GIRIS_BASARISIZ", "GIRIS_ENGELLENDI", "HESAP_KILITLENDI", "IZIN_YOK", "PAROLA_DEGISTIRME_BASARISIZ"]);
const nesne = (v: unknown): Bolum["s"] => (v && typeof v === "object" ? Object.entries(v).map(([k, d]) => cift(k, d && typeof d === "object" ? JSON.stringify(d) : d)) : []);
const denetimSuzgeci: FormDegeri = { kullanici: "", olay: "", tablo: "", baslangic: "", bitis: "" };
let denetimAdet = 100;
const denetimSekmesi = sekme<Kayit>({
  ad: "Denetim izi", anahtar: (r) => String(r.id), bos: "Bu süzgece uyan kayıt yok.",
  yukle: async () => {
    const s = Object.entries(denetimSuzgeci).filter(([, v]) => v);
    const l = (await istek<{ kayitlar: Kayit[] }>("GET", `denetim?${new URLSearchParams([...s, ["limit", String(denetimAdet)]] as [string, string][])}`)).kayitlar;
    return { satirlar: l, ozet: [["Gösterilen", `son ${l.length} kayıt`], ["Süzgeç", s.map(([k, v]) => (k === "olay" ? OLAY[v] ?? v : v)).join(", ") || "yok"]] };
  },
  kolonlar: [{ b: "Zaman", d: (r) => zaman(r.zaman) }, { b: "Kullanıcı", d: (r) => r.kullanici, g: 28 }, { b: "Olay", d: olayAdi, g: 34, renk: (r) => (TEHLIKE.has(r.olay ?? "") ? "hata" : undefined) }, { b: "Kayıt", d: (r) => `${r.tablo}${r.kayit_id ? ` #${r.kayit_id}` : ""}`, g: 34 }, { b: "Adres", d: (r) => r.ip }],
  ayrinti: (r) => [bolum(olayAdi(r), [cift("Zaman", zaman(r.zaman)), cift("Kullanıcı", r.kullanici), cift("Kayıt", `${r.tablo} ${metin(r.kayit_id)}`)]), ...(r.eski ? [bolum("Önce", nesne(r.eski))] : []), ...(r.yeni ? [bolum("Sonra", nesne(r.yeni))] : [])],
  islemler: (_r, _s, b) => [
    { ad: "Süz: kullanıcı, olay, tarih", fn: "duzenle", calis: async () => {
      const d = await b.arac.form("Denetim izini süz", [{ ad: "kullanici", etiket: "Kullanıcı adı" }, { ad: "olay", etiket: "Olay", t: "secim", bosOlur: true, secenekler: Object.entries(OLAY).map(([deger, etiket]) => ({ deger, etiket })).sort((x, y) => x.etiket.localeCompare(y.etiket, "tr")) }, { ad: "tablo", etiket: "Tablo" }, { ad: "baslangic", etiket: "İlk gün", t: "tarih" }, { ad: "bitis", etiket: "Son gün", t: "tarih" }], denetimSuzgeci, { dugme: "Süz" });
      if (!d) return false;
      Object.assign(denetimSuzgeci, d);
      return true;
    } },
    ...(Object.values(denetimSuzgeci).some(Boolean) ? [{ ad: "Süzgeci kaldır", calis: () => { for (const k of Object.keys(denetimSuzgeci)) denetimSuzgeci[k] = ""; return true; } }] : []),
    { ad: denetimAdet === 100 ? "Son 500 kaydı göster" : "Son 100 kaydı göster", calis: () => { denetimAdet = denetimAdet === 100 ? 500 : 100; return true; } },
  ],
});

const durumSekmesi = sekme<{ b: string; ad: string; d: string; renk?: Renk }>({
  ad: "Genel durum", anahtar: (r) => `${r.b}|${r.ad}|${r.d}`, sabit: 2,
  yukle: async () => {
    const g = await istek<GenelDurum>("GET", "genel-durum"), sn = g.sunucu.calismaSuresiSn;
    return { satirlar: [
      { b: "Sunucu", ad: "Çalışma süresi", d: sn < 3600 ? `${Math.round(sn / 60)} dakika` : `${Math.floor(sn / 3600)} saat ${Math.round((sn % 3600) / 60)} dakika` }, { b: "Sunucu", ad: "Şema sürümü", d: String(g.sunucu.sema) }, { b: "Sunucu", ad: "Veritabanı yanıtı", d: `${g.sunucu.veritabaniMs} ms` },
      { b: "Yedek", ad: "Son yedek", d: g.yedek.uyari ?? zaman(g.yedek.zaman), renk: g.yedek.tamam ? "iyi" : "hata" },
      ...g.aktifKullanicilar.map((k) => ({ b: "Şu an bağlı", ad: k.ad_soyad || k.kullanici_adi, d: `son hareket ${zaman(k.son_etkinlik)}, ${k.oturum} oturum`, renk: "iyi" as const })),
      ...g.bekleyenTalepler.map((t) => ({ b: "Onay bekliyor", ad: `Parametre ${t.baslangic}`, d: `${t.aciklama} (${t.talep_eden})`, renk: "uyari" as const })),
      ...g.aylar.map((a) => ({ b: "Bordro ayı", ad: `${a.firma_kod} ${String(a.ay).padStart(2, "0")}.${a.yil}`, d: a.kilitli === a.sube ? "kilitli" : a.kilitli ? `${a.kilitli}/${a.sube} şube kilitli` : "taslak", renk: a.kilitli === a.sube ? "iyi" as const : "uyari" as const })),
      ...g.sonIslemler.map((x) => ({ b: "Son işlem", ad: x.zaman, d: `${x.kullanici ?? ""}  ${olayAdi(x)}  ${x.tablo}` })),
    ] };
  },
  kolonlar: [{ b: "Bölüm", d: (r) => r.b, renk: () => "soluk" }, { b: "Ad", d: (r) => r.ad, g: 40 }, { b: "Durum", d: (r) => r.d, g: 90, renk: (r) => r.renk }],
});

const TALEP: Record<string, [string, Renk]> = { BEKLIYOR: ["onay bekliyor", "uyari"], ONAYLANDI: ["onaylandı", "iyi"], REDDEDILDI: ["reddedildi", "hata"], IPTAL: ["geri çekildi", "soluk"] };
const talepSekmesi = sekme<Talep>({
  ad: "Parametre onayı", anahtar: (r) => String(r.id), bos: "Parametre değişikliği talebi yok.",
  yukle: async () => { const [t, ben] = await Promise.all([istek<{ talepler: Talep[] }>("GET", "parametre-talepleri"), istek<{ kullaniciAdi: string }>("GET", "ben")]); return { satirlar: t.talepler, ek: ben.kullaniciAdi, ozet: [["Bekleyen", String(t.talepler.filter((x) => x.durum === "BEKLIYOR").length)]], uyarilar: ["Yasal parametreyi bir yönetici ister, başka bir yönetici onaylar."] }; },
  kolonlar: [{ b: "No", d: (r) => r.id, t: "sayi" }, { b: "Geçerlilik", d: (r) => r.baslangic }, { b: "Açıklama", d: (r) => r.aciklama, g: 60 }, { b: "İsteyen", d: (r) => r.talep_eden, g: 28 }, { b: "Durum", d: (r) => TALEP[r.durum]?.[0] ?? r.durum, renk: (r) => TALEP[r.durum]?.[1] }, { b: "Karar veren", d: (r) => r.karar_veren, g: 28 }],
  ayrinti: (r) => [bolum(`Talep ${r.id}`, [cift("Zaman", zaman(r.talep_zamani)), cift("Karar", zaman(r.karar_zamani)), cift("Not", r.karar_notu)]), bolum("Parametreler", nesne(r.veri))],
  islemler: (r, _s, b, ek) => [
    { ad: "Yeni talep", fn: "yeni", yazma: true, calis: () => formKaydet(b, "Parametre değişikliği iste", [{ ad: "baslangic", etiket: "Geçerli olduğu ay", t: "ay", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama", zorunlu: true, ipucu: "kaynağıyla, en az 5 harf" }, { ad: "veri", etiket: "Parametreler (JSON)", t: "uzun", zorunlu: true }], { baslangic: b.donem, aciklama: "", veri: "" }, async (d) => {
      let veri: unknown;
      try { veri = JSON.parse(d.veri!); } catch { throw new Error("Parametre verisi geçerli bir JSON değil."); }
      await istek("POST", "parametre-talepleri", { baslangic: d.baslangic, firmaId: null, veri, aciklama: d.aciklama });
    }, { bitti: "Talep açıldı; başka bir yönetici onaylamalı." }) },
    ...(r?.durum === "BEKLIYOR" ? [
      ...(r.talep_eden !== ek ? [{ ad: `Onayla: ${r.baslangic}`, fn: "duzenle" as const, yazma: true, calis: () => onayla(b, `Talep ${r.id} uygulansın mı?`, () => istek("POST", `parametre-talepleri/${r.id}/onayla`, {}), "Onaylandı ve uygulandı.", { aciklama: `Yasal parametreler ${r.baslangic} ayından başlayarak değişir. Kilitli aylar değişmez.`, tehlike: true }) }] : []),
      { ad: r.talep_eden === ek ? "Talebi geri çek" : "Reddet", yazma: true, calis: () => onayla(b, r.talep_eden === ek ? "Talep geri çekilsin mi?" : "Talep reddedilsin mi?", () => istek("POST", `parametre-talepleri/${r.id}/reddet`, {}), "Kaydedildi.", { tehlike: true }) },
    ] : []),
  ],
});
export const kullaniciYetki: Ekran = { baslik: "Kullanıcılar", sekmeler: [kullaniciSekmesi, rolSekmesi, grupSekmesi, oturumSekmesi, denetimSekmesi, durumSekmesi, talepSekmesi] };

/* ---- Dış API ---- */
const adres = () => `${window.location.origin}/api/v1`;
const claudeKomutu = (anahtar: string) => `claude mcp add --transport http hrstudio ${adres()}/mcp --header "Authorization: Bearer ${anahtar}"`;
const ANAHTAR: Record<ApiAnahtarSatiri["durum"], [string, Renk]> = { ETKIN: ["etkin", "iyi"], BITIYOR: ["yakında bitiyor", "uyari"], BITTI: ["süresi doldu", "soluk"], IPTAL: ["iptal", "soluk"] };
const ozetAl = () => { if (kullaniciIzinleri() === null) throw new Error("API yönetimi yalnız sunucu sürümünde çalışır."); return api()["api:ozet"](); };
const anahtarGoster = (b: Baglam, a: string) => birKezGoster(b, "Anahtar hazır", [["Anahtar", a], ["Claude komutu", claudeKomutu(a)]], "Yalnız şimdi gösterilir. Mesajla ya da e-postayla göndermeyin; başkasının eline geçerse iptal edin.");
async function anahtarFormu(b: Baglam, a: ApiAnahtarSatiri | null, o: ApiOzeti): Promise<boolean> {
  const firmalar = b.firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} ${f.unvan}`.slice(0, 32) })), gr = o.gruplar.map((g) => ({ deger: g.kod, etiket: g.ad }));
  let yeni = "";
  const bitis = new Intl.DateTimeFormat("sv-SE").format(new Date(Date.now() + 30 * 86_400_000));
  const oldu = await formKaydet(b, a ? a.ad : "Yeni anahtar", [
    { ad: "ad", etiket: "Uygulama adı", zorunlu: true }, { ad: "bitis", etiket: "Son kullanım", t: "tarih", zorunlu: true }, { ad: "sinir", etiket: "Dakikada en çok istek", t: "secim", secenekler: ["30", "60", "120", "600"] },
    ...cokluAlan("g", gr, "Okuyabileceği veriler"), { ad: "tum", etiket: "Tüm firmalar", t: "evet", bolum: "Görebileceği firmalar", ipucu: "sonradan eklenenler dahil" }, ...cokluAlan("f", firmalar, "Ya da tek tek"),
  ], { ad: a?.ad ?? "", bitis: a?.bitis ?? bitis, sinir: String(a?.dakikaSiniri ?? 30), tum: a && a.firmalar === null ? "1" : "0", ...cokluIlk("g", gr, a?.gruplar ?? ["firma", "parametre", "rapor"]), ...cokluIlk("f", firmalar, a?.firmalar ?? []) }, async (d) => {
    const g = { ad: d.ad!, firmalar: d.tum === "1" ? null : cokluOku("f", d).map(Number), gruplar: cokluOku("g", d) as ApiAnahtarSatiri["gruplar"], dakikaSiniri: Number(d.sinir), bitis: d.bitis! };
    if (a) await api()["api:anahtarGuncelle"](a.id, g); else yeni = (await api()["api:anahtarEkle"](g)).anahtar;
  }, { aciklama: "Her uygulamaya ayrı anahtar verin; birini diğerlerini bozmadan iptal edersiniz.", dugme: a ? "Kaydet" : "Anahtarı üret" });
  if (yeni) await anahtarGoster(b, yeni);
  return oldu;
}
const acKapat = (b: Baglam, o: ApiOzeti): Islem => (o.acik
  ? { ad: "API'yi hemen kapat", yazma: true, calis: () => onayla(b, "API kapatılsın mı?", () => api()["api:ac"](false), "API kapatıldı.", { aciklama: "Bağlı programlar o anda okuyamaz olur." }) }
  : { ad: "API'yi aç", yazma: true, calis: () => (o.baglanti === "yok" ? b.arac.ileti("Salt okunur veritabanı bağlantısı kurulu değil; önce sunucuda database-kur.cmd çalıştırılmalı.", "uyari") : onayla(b, "API açılsın mı?", () => api()["api:ac"](true), "API açıldı.", { aciklama: "Etkin anahtarı olan programlar, anahtarın kapsamındaki verileri okuyabilir." })) });
const gunlukSuzgeci = { id: null as number | null, hatali: false };
export const disApi: Ekran = {
  baslik: "Dış API",
  sekmeler: [
    sekme<ApiAnahtarSatiri>({
      ad: "Anahtarlar", anahtar: (r) => String(r.id), bos: "Henüz anahtar yok. API açık olsa bile anahtarsız kimse veri okuyamaz. F8 ile üretin.",
      yukle: async () => { const o = await ozetAl(); return { satirlar: o.anahtarlar, ek: o, uyarilar: o.baglanti === "yok" ? ["API açılamaz: salt okunur veritabanı bağlantısı kurulu değil. Sunucuda database-kur.cmd bir kez çalıştırılmalı."] : [], ozet: [["API", o.acik ? "AÇIK" : "KAPALI", o.acik ? "iyi" : "soluk"], ["Adres", adres()], ["Son 24 saat", `${o.son24.istek} istek`], ["Geri çevrilen", String(o.son24.engel)], ["Hata", String(o.son24.hata), o.son24.hata ? "hata" : undefined]] }; },
      kolonlar: (ek) => [{ b: "Uygulama", d: (r) => r.ad, g: 34 }, { b: "Başlangıcı", d: (r) => `${r.onek}…` }, { b: "Durum", d: (r) => ANAHTAR[r.durum][0], renk: (r) => ANAHTAR[r.durum][1] }, { b: "Firmalar", d: (r) => (r.firmalar === null ? "Tümü" : `${r.firmalar.length} firma`) }, { b: "Veriler", d: (r) => r.gruplar.map((g) => (ek as ApiOzeti | undefined)?.gruplar.find((x) => x.kod === g)?.ad ?? g).join(", "), g: 60 }, { b: "Son kullanım", d: (r) => r.bitis, t: "tarih" }, { b: "Son istek", d: (r) => zaman(r.sonIstek) || "hiç" }, { b: "Dk. sınırı", d: (r) => r.dakikaSiniri, t: "sayi" }],
      ayrinti: (r, ek) => { const o = ek as ApiOzeti; return [bolum(r.ad, [cift("Oluşturan", r.olusturan), cift("Başlangıcı", `${r.onek}…`)]), bolum("Güvenlik", [cift("Veritabanı", { ayri: "ayrı, salt okunur", deneme: "deneme verisi", yok: "kurulu değil" }[o.baglanti]), cift("Ağ", o.https ? "şifreli (HTTPS)" : "şifresiz"), cift("Ad, TC, IBAN, ücret", "hiçbir uçta yok")])]; },
      ac: async (r, b) => { if (r.durum !== "IPTAL") return anahtarFormu(b, r, await ozetAl()); b.arac.ileti("İptal edilmiş anahtar değiştirilemez.", "uyari"); return false; },
      islemler: (r, _s, b, ek) => { const o = ek as ApiOzeti | undefined; return !o ? [] : [
        { ad: "Yeni anahtar", fn: "yeni", yazma: true, calis: () => anahtarFormu(b, null, o) }, acKapat(b, o),
        ...(r && r.durum !== "IPTAL" ? [
          { ad: `Kapsamını düzenle: ${r.ad}`, fn: "duzenle", yazma: true, calis: () => anahtarFormu(b, r, o) },
          { ad: "Anahtarı yenile", yazma: true, calis: async () => { if (!(await b.arac.onay(`"${r.ad}" yenilensin mi?`, { aciklama: "Kapsam aynı kalır; eski anahtar o anda geçersiz olur.", tehlike: true }))) return false; await anahtarGoster(b, (await api()["api:anahtarYenile"](r.id)).anahtar); return true; } },
          { ad: "Anahtarı iptal et", fn: "sil", yazma: true, calis: () => onayla(b, `"${r.ad}" iptal edilsin mi?`, () => api()["api:anahtarIptal"](r.id), "Anahtar iptal edildi.", { aciklama: "Bu anahtarı kullanan program o anda okuyamaz olur. Geri alınamaz.", tehlike: true }) },
        ] satisfies Islem[] : []),
        { ad: "Claude bağlantı komutunu göster", calis: () => b.arac.bilgi("Claude bağlantısı", [bolum("", [cift("1", "Claude için ayrı bir anahtar üretin."), cift("2", "Claude Code yüklü bilgisayarda şu komutu bir kez çalıştırın:"), cift("", claudeKomutu("ANAHTAR"), "vurgu"), cift("Not", "Claude'un okuduğu veri, yanıt üretmek için Anthropic'e gider ve günlükte görünür.")])]) },
      ]; },
    }),
    sekme<ApiOzeti["gruplar"][number]>({
      ad: "Açık veriler", anahtar: (r) => r.kod, yukle: async () => ({ satirlar: (await ozetAl()).gruplar, uyarilar: ["Kapattığınız grubu hiçbir anahtar okuyamaz. Enter ile açıp kapatın."] }),
      kolonlar: [{ b: "Veri", d: (r) => r.ad, g: 34 }, { b: "Açık", d: (r) => r.acik, t: "evet", renk: (r) => (r.acik ? "iyi" : "hata") }, { b: "İçerik", d: (r) => r.aciklama, g: 66 }, { b: "Adresler", d: (r) => r.uclar.join("  "), g: 80 }],
      ac: (r, b) => { if (b.salt) return false; return onayla(b, `${r.ad} ${r.acik ? "kapatılsın" : "açılsın"} mı?`, () => api()["api:grupAc"](r.kod, !r.acik), "Kaydedildi."); },
    }),
    sekme<ApiGunlukSatiri>({
      ad: "İstek günlüğü", anahtar: (r) => String(r.id), bos: "Kayıt yok.",
      yukle: async () => { const o = await ozetAl(); return { satirlar: await api()["api:gunluk"](gunlukSuzgeci.id, gunlukSuzgeci.hatali), ek: o, ozet: [["Uygulama", o.anahtarlar.find((a) => a.id === gunlukSuzgeci.id)?.ad ?? "tümü"], ["Gösterilen", gunlukSuzgeci.hatali ? "yalnız sorunlular" : "son 200 istek"]] }; },
      kolonlar: [{ b: "Zaman", d: (r) => zaman(r.zaman) }, { b: "Uygulama", d: (r) => r.uygulama ?? "tanınmayan anahtar", g: 34 }, { b: "Okunan", d: (r) => r.uc, g: 44 }, { b: "Firma", d: (r) => r.firma }, { b: "Kayıt", d: (r) => r.kayit, t: "sayi" }, { b: "ms", d: (r) => r.ms, t: "sayi" }, { b: "Sonuç", d: (r) => (r.kod < 400 ? "tamam" : `hata ${r.kod}`), renk: (r) => (r.kod < 400 ? "iyi" : "hata") }],
      islemler: (_r, _s, b, ek) => [{ ad: gunlukSuzgeci.hatali ? "Hepsini göster" : "Yalnız sorunluları göster", calis: () => { gunlukSuzgeci.hatali = !gunlukSuzgeci.hatali; return true; } }, { ad: "Uygulamaya göre süz", calis: async () => { const s = await b.arac.sec("Uygulama", [{ deger: "", etiket: "(tümü)" }, ...((ek as ApiOzeti | undefined)?.anahtarlar ?? []).map((a) => ({ deger: String(a.id), etiket: a.ad }))], metin(gunlukSuzgeci.id)); if (s === null) return false; gunlukSuzgeci.id = s ? Number(s) : null; return true; } }],
    }),
  ],
};

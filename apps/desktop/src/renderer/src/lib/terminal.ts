/**
 * Uygulama içi terminal: komut kaydı ve çalıştırıcı. Tüm komutlar arayüzle AYNI IPC kanallarından (window.api) geçer:
 * yazma komutları ana süreçte denetim izine yazılır, hesabı yalnız motor yapar. Yazma komutları her zaman onay ister.
 */
import type { Firma, Personel } from "../../../shared/api";
import { tl } from "@/lib/bicim";
import { temaDegistir } from "@/lib/tema";
import { ekKomutlar, komutBulBagla } from "./terminal-ek";

export type SatirTuru = "komut" | "cikti" | "uyari" | "ok" | "ipucu";
export interface Satir { t: SatirTuru; m: string }
export type Tur = "Okuma" | "Hesap" | "Yazma";

export interface Ortam {
  firma: Firma | null;
  firmalar: Firma[];
  firmaSec: (id: number | null) => void;
  personelAc: (id: number | null) => void;
}
export interface Cikti { satirlar: Satir[]; onay?: { metin: string; calistir: () => Promise<Satir[]> } }
interface Arg { poz: string[]; bayrak: Record<string, string | true> }
export interface Bayrak { ad: string; a: string; deger?: string[] }
export interface KomutTanim {
  ad: string;
  grup: string;
  parametre: string;
  ornek: string;
  aciklama: string;
  tur: Tur;
  onay: boolean;
  bayraklar?: Bayrak[];
  /** Konumsal ilk parametre dönem mi (öneri için) */
  donem?: boolean;
  calistir: (a: Arg, o: Ortam) => Promise<Cikti>;
}

const ok = (m: string): Satir => ({ t: "ok", m });
const cikti = (m: string): Satir => ({ t: "cikti", m });
const uyari = (m: string): Satir => ({ t: "uyari", m });
const ipucu = (m: string): Satir => ({ t: "ipucu", m });
const hepsi = (s: Satir[]): Cikti => ({ satirlar: s });

/** Ham metni konumsal ve --bayrak parçalarına ayırır (tek/çift tırnak desteklenir). */
export function ayristir(girdi: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(girdi))) out.push(m[1] ?? m[2] ?? m[3] ?? "");
  return out;
}
function argAl(parcalar: string[]): Arg {
  const poz: string[] = []; const bayrak: Record<string, string | true> = {};
  for (let i = 0; i < parcalar.length; i++) {
    const p = parcalar[i]!;
    if (p.startsWith("--")) {
      const sonraki = parcalar[i + 1];
      if (p === "--firma" || p === "--sube") {
        // Ad boşluk içerebilir: bir sonraki --bayrağa kadar olan sözcükler birleşir
        const kelime: string[] = [];
        while (parcalar[i + 1] !== undefined && !parcalar[i + 1]!.startsWith("--")) { kelime.push(parcalar[i + 1]!); i++; }
        bayrak[p] = kelime.length ? kelime.join(" ") : true;
      } else if (sonraki !== undefined && !sonraki.startsWith("--")) { bayrak[p] = sonraki; i++; } else bayrak[p] = true;
    } else poz.push(p);
  }
  return { poz, bayrak };
}

function tablo(basliklar: string[], satirlar: string[][], en = 38): Satir[] {
  const gen = basliklar.map((b, i) => Math.min(en, Math.max(b.length, ...satirlar.map((s) => (s[i] ?? "").length))));
  const bic = (s: string[]) => s.map((h, i) => (h ?? "").slice(0, gen[i]).padEnd(gen[i]!)).join("  ").trimEnd();
  return [{ t: "ipucu", m: bic(basliklar) }, ...satirlar.map((s) => cikti(bic(s)))];
}
let VARSAYILAN_DONEM: string | null = null;
function donemAl(a: Arg): { yil: number; ay: number; etiket: string } {
  const g = a.poz.find((p) => /^\d{4}-\d{1,2}$/.test(p)) ?? VARSAYILAN_DONEM ?? undefined;
  const bugun = new Date();
  const [y, m] = g ? g.split("-").map(Number) : [bugun.getFullYear(), bugun.getMonth() + 1];
  if (!m || m < 1 || m > 12) throw new Error("Dönem biçimi: 2026-12");
  return { yil: y!, ay: m, etiket: `${y}-${String(m).padStart(2, "0")}` };
}
function firmaGerek(o: Ortam): Firma {
  if (!o.firma) throw new Error("Önce firma seçin: firma sec <kod> (ya da üst çubuktan).");
  return o.firma;
}
const kurusTl = (k: number | null | undefined) => (k === null || k === undefined ? "" : tl(k / 100));
const maske = (tc: string | null) => (tc ? `***${tc.slice(-4)}` : "");

async function personelBul(o: Ortam, anahtar: string): Promise<Personel> {
  const f = firmaGerek(o);
  const liste = await window.api["kayit:liste"]("personel", { firma_id: f.id }, ["soyad", "ad"]);
  const q = anahtar.toLocaleLowerCase("tr");
  const tam = liste.filter((p) => [p.sicil_no, p.bordro_no, String(p.id)].some((x) => x && x.toLocaleLowerCase("tr") === q));
  const adaylar = tam.length ? tam : liste.filter((p) => `${p.ad} ${p.soyad}`.toLocaleLowerCase("tr").includes(q) || (p.tc_kimlik_no ?? "").endsWith(anahtar));
  if (!adaylar.length) throw new Error(`Personel bulunamadı: ${anahtar}`);
  if (adaylar.length > 1) throw new Error(`${adaylar.length} personel eşleşti, sicil veya bordro no verin: ${adaylar.slice(0, 5).map((p) => p.sicil_no ?? p.bordro_no ?? p.id).join(", ")}`);
  return adaylar[0]!;
}

const DONEM_BAYRAK: Bayrak[] = [];

export const KOMUTLAR: KomutTanim[] = [
  { ad: "durum", grup: "Genel", parametre: "[dönem]", ornek: "durum 2026-12", aciklama: "Seçili firma, dönem ve bordro durumu", tur: "Okuma", onay: false, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      const oz = await window.api["ozet:ana"](d.yil, d.ay);
      const s = oz.firmalar.find((x) => x.firmaId === f.id);
      return hepsi([cikti(`${f.kod} — ${f.unvan} · ${d.etiket}`), s ? cikti(`  durum: ${s.durum}   çalışan: ${s.kisi}   kayıtlı puantaj: ${s.kayitli}   giriş: ${s.giris}   çıkış: ${s.cikis}   IBAN eksik: ${s.ibanEksik}`) : uyari("Bu dönem için özet yok.")]);
    } },
  { ad: "firma listele", grup: "Firma ve şube", parametre: "", ornek: "firma listele", aciklama: "Firmalar", tur: "Okuma", onay: false,
    async calistir(_a, o) { return hepsi(tablo(["Kod", "Ünvan"], o.firmalar.map((f) => [f.kod, f.unvan]))); } },
  { ad: "firma sec", grup: "Firma ve şube", parametre: "<kod>", ornek: "firma sec A", aciklama: "Çalışılan firmayı değiştirir (üst çubukla aynı)", tur: "Okuma", onay: false,
    async calistir(a, o) {
      const k = a.poz[0]; if (!k) throw new Error("Kullanım: firma sec <kod>");
      const q = a.poz.join(" ").toLocaleLowerCase("tr");
      const f = o.firmalar.find((x) => x.kod.toLocaleLowerCase("tr") === q)
        ?? (o.firmalar.filter((x) => x.unvan.toLocaleLowerCase("tr").includes(q)).length === 1 ? o.firmalar.find((x) => x.unvan.toLocaleLowerCase("tr").includes(q)) : undefined);
      if (!f) throw new Error(`Firma bulunamadı veya birden fazla eşleşti: ${a.poz.join(" ")}. 'firma listele' ile bakın.`);
      o.firmaSec(f.id);
      return hepsi([ok(`✓ Çalışılan firma: ${f.kod} — ${f.unvan}`)]);
    } },
  { ad: "personel listele", grup: "Personel", parametre: "[--cikanlar]", ornek: "personel listele", aciklama: "Seçili firmanın personeli (varsayılan: çalışanlar)", tur: "Okuma", onay: false,
    bayraklar: [{ ad: "--cikanlar", a: "İşten çıkanları da göster" }],
    async calistir(a, o) {
      const f = firmaGerek(o);
      const l = (await window.api["kayit:liste"]("personel", { firma_id: f.id }, ["soyad", "ad"])).filter((p) => a.bayrak["--cikanlar"] || !p.isten_cikis);
      return hepsi([...tablo(["Sicil", "Ad Soyad", "Grup", "İşe giriş", "TC"], l.map((p) => [p.sicil_no ?? "", `${p.ad} ${p.soyad}`, p.grup, p.ise_giris, maske(p.tc_kimlik_no)])), ipucu(`${l.length} kişi`)]);
    } },
  { ad: "personel ara", grup: "Personel", parametre: "<metin>", ornek: "personel ara ahmet", aciklama: "Ad, sicil veya TC son 4 hane ile arar", tur: "Okuma", onay: false,
    async calistir(a, o) {
      const f = firmaGerek(o); const q = (a.poz[0] ?? "").toLocaleLowerCase("tr"); if (!q) throw new Error("Kullanım: personel ara <metin>");
      const l = (await window.api["kayit:liste"]("personel", { firma_id: f.id }, ["soyad", "ad"])).filter((p) => `${p.ad} ${p.soyad} ${p.sicil_no ?? ""} ${p.bordro_no ?? ""}`.toLocaleLowerCase("tr").includes(q) || (p.tc_kimlik_no ?? "").endsWith(a.poz[0]!));
      return hepsi(l.length ? tablo(["Sicil", "Ad Soyad", "Grup"], l.slice(0, 30).map((p) => [p.sicil_no ?? "", `${p.ad} ${p.soyad}`, p.grup])) : [uyari("Eşleşen personel yok.")]);
    } },
  { ad: "personel goster", grup: "Personel", parametre: "<sicil|bordro no|ad>", ornek: "personel goster BR-2026-0001", aciklama: "Kart özeti (ücret, grup, devir)", tur: "Okuma", onay: false,
    async calistir(a, o) {
      if (!a.poz[0]) throw new Error("Kullanım: personel goster <sicil>");
      const p = await personelBul(o, a.poz.join(" "));
      return hepsi([cikti(`${p.ad} ${p.soyad}   (${p.bordro_no ?? "—"}, sicil ${p.sicil_no ?? "—"})`), cikti(`  TC ${maske(p.tc_kimlik_no)}   grup ${p.grup}   ${p.ucret_sekli} ${p.tahakkuk_sekli}   ücret ${kurusTl(p.ucret_kurus)}`), cikti(`  işe giriş ${p.ise_giris}${p.isten_cikis ? `   işten çıkış ${p.isten_cikis}` : ""}   kanun ${p.kanun_no}`), ipucu("Kartı açmak için: personel ac <sicil>")]);
    } },
  { ad: "personel ac", grup: "Personel", parametre: "<sicil>", ornek: "personel ac P-0001", aciklama: "Personel kartını arayüzde açar", tur: "Okuma", onay: false,
    async calistir(a, o) { const p = await personelBul(o, a.poz.join(" ")); o.personelAc(p.id); return hepsi([ok(`✓ Kart açılıyor: ${p.ad} ${p.soyad}`)]); } },
  { ad: "bordro hesapla", grup: "Bordro", parametre: "[dönem]", ornek: "bordro hesapla 2026-12", aciklama: "Dönem bordrosunu motorla hesaplar; hiçbir şey yazmaz", tur: "Hesap", onay: false, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      const b = await window.api["bordro:getir"](f.id, d.yil, d.ay);
      const topla = (k: string) => b.satirlar.reduce((s, r) => s + Number((r.sonuc as Record<string, unknown> | null)?.[k] ?? 0), 0);
      const hata = b.satirlar.filter((r) => r.hata || !r.sonuc).length;
      return hepsi([cikti(`${f.unvan} · ${d.etiket} · ${b.durum}`), cikti(`  personel: ${b.satirlar.length}   brüt: ${tl(topla("brutToplam"))}   net: ${tl(topla("netOdenecek"))}`),
        cikti(`  GV: ${tl(topla("odenecekGv"))}   damga: ${tl(topla("damga"))}   işveren SGK: ${tl(topla("isverenSgk"))}   maliyet: ${tl(topla("toplamMaliyet"))}`),
        ...(hata ? [uyari(`! ${hata} satırda hesap hatası`)] : []), ...b.uyarilar.slice(0, 5).map((u) => uyari(`! ${u}`)), ok("✓ Hesaplandı. Hiçbir kayıt yazılmadı.")]);
    } },
  { ad: "bordro goster", grup: "Bordro", parametre: "<sicil> [dönem]", ornek: "bordro goster P-0001 2026-12", aciklama: "Bir personelin hesap dökümü", tur: "Hesap", onay: false, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      const anahtar = a.poz.find((p) => !/^\d{4}-\d{1,2}$/.test(p)); if (!anahtar) throw new Error("Kullanım: bordro goster <sicil> [dönem]");
      const p = await personelBul(o, anahtar);
      const b = await window.api["bordro:getir"](f.id, d.yil, d.ay);
      const r = b.satirlar.find((x) => x.personelId === p.id);
      if (!r?.sonuc) return hepsi([uyari(r?.hata ?? "Bu dönemde satır yok.")]);
      const s = r.sonuc as Record<string, string>;
      return hepsi([cikti(`${r.ad} ${r.soyad} · ${d.etiket} · prim günü ${r.puantaj.primGunu ?? ""}`), ...(["aylikBrut", "brutToplam", "isciSgk", "isciIssizlik", "gvMatrahi", "odenecekGv", "asgariIstisna", "damga", "sairKesinti", "netOdenecek", "isverenSgk"] as const).map((k) => cikti(`  ${k.padEnd(14)} ${tl(s[k])}`))]);
    } },
  { ad: "bordro kilitle", grup: "Bordro", parametre: "[dönem]", ornek: "bordro kilitle 2026-12", aciklama: "Ayı kilitler (önceki ay taslaksa reddedilir)", tur: "Yazma", onay: true, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      return { satirlar: [uyari(`${f.unvan} ${d.etiket} kilitlenecek (yazma).`)], onay: { metin: `bordro kilitle ${d.etiket}`, calistir: async () => { await window.api["bordro:kilitle"](f.id, d.yil, d.ay); return [ok(`✓ ${d.etiket} kilitlendi. Denetim izine yazıldı.`)]; } } };
    } },
  { ad: "bordro ac", grup: "Bordro", parametre: "[dönem]", ornek: "bordro ac 2026-12", aciklama: "Kilidi açar (sonraki ay kilitliyse reddedilir)", tur: "Yazma", onay: true, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      return { satirlar: [uyari(`${f.unvan} ${d.etiket} kilidi açılacak (yazma).`)], onay: { metin: `bordro ac ${d.etiket}`, calistir: async () => { await window.api["bordro:kilidiAc"](f.id, d.yil, d.ay); return [ok(`✓ ${d.etiket} kilidi açıldı. Denetim izine yazıldı.`)]; } } };
    } },
  { ad: "izin listele", grup: "İzin ve avans", parametre: "[yıl]", ornek: "izin listele 2026", aciklama: "Yıl içindeki izin kayıtları", tur: "Okuma", onay: false,
    async calistir(a, o) {
      const f = firmaGerek(o); const yil = Number(a.poz[0] ?? new Date().getFullYear());
      const l = await window.api["izin:liste"](f.id, yil);
      return hepsi([...tablo(["Ad Soyad", "Tür", "Başlangıç", "Bitiş", "Gün"], l.map((i) => [`${i.ad} ${i.soyad}`, i.kullanim === "ÖDEME" ? `${i.tur} (ödeme ${i.odeme_donemi})` : i.tur, i.baslangic ?? "", i.bitis ?? "", String(i.gun)])), ipucu(`${l.length} kayıt`)]);
    } },
  { ad: "avans listele", grup: "İzin ve avans", parametre: "[yıl]", ornek: "avans listele 2026", aciklama: "Yıl içindeki avans kayıtları", tur: "Okuma", onay: false,
    async calistir(a, o) {
      const f = firmaGerek(o); const yil = Number(a.poz[0] ?? new Date().getFullYear());
      const l = await window.api["avans:liste"](f.id, yil);
      return hepsi([...tablo(["Ad Soyad", "Tarih", "Tutar", "Kesinti ayı"], l.map((v) => [`${v.ad} ${v.soyad}`, v.tarih, kurusTl(v.tutar_kurus), v.kesinti_donemi])), ipucu(`${l.length} kayıt`)]);
    } },
  { ad: "rapor aphb", grup: "Rapor", parametre: "[dönem]", ornek: "rapor aphb 2026-12", aciklama: "APHB şube özeti (dosya yazmaz)", tur: "Hesap", onay: false, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      const v = await window.api["beyanname:aphb"](f.id, d.yil, d.ay);
      return hepsi([cikti(`APHB · ${v.unvan} · ${d.etiket} · ${v.durum}`), ...tablo(["Şube", "Ad", "Bildirge"], v.subeler.map((s) => [s.subeKod, s.subeAd, String(s.bildirgeler.length)])), ...v.uyarilar.slice(0, 5).map((u) => uyari(`! ${u}`))]);
    } },
  { ad: "beyanname muhsgk", grup: "Beyanname", parametre: "[dönem]", ornek: "beyanname muhsgk 2026-12", aciklama: "MUHSGK özeti (XML için Beyannameler ekranı)", tur: "Hesap", onay: false, donem: true,
    async calistir(a, o) {
      const d = donemAl(a); const f = firmaGerek(o);
      const v = await window.api["beyanname:muhsgk"](f.id, d.yil, d.ay);
      return hepsi([cikti(`MUHSGK · ${d.etiket} · ${v.durum}`), cikti(`  GV: hesaplanan ${v.ucret.hesaplananGv}   ödenecek ${v.ucret.odenecekGv}   damga ${v.damga.toplam}`), cikti(`  çalışan: ${v.calisanlar.toplam} (asgari ${v.calisanlar.asgariUcretli}, diğer ${v.calisanlar.diger})`), ...v.uyarilar.slice(0, 5).map((u) => uyari(`! ${u}`))]);
    } },
  { ad: "ucret parametre", grup: "Hesap", parametre: "", ornek: "ucret parametre", aciklama: "Yasal parametre setleri (asgari ücret, tavan, dilimler)", tur: "Okuma", onay: false,
    async calistir() {
      const p = await window.api["motor:parametreler"]();
      return hepsi(p.setler.flatMap((s) => [cikti(`${s.baslangic}   asgari brüt ${tl(s.asgariBrut)}   SGK tavan ${tl(s.sgkTavan)}   damga ${s.damgaOrani}`), ipucu(`  GV dilimleri: ${s.gvDilimleri.map(([e, o]) => `${tl(e)}→%${Number(o) * 100}`).join(" · ")}`)]));
    } },
  { ad: "yedek al", grup: "Sistem", parametre: "", ornek: "yedek al", aciklama: "Veritabanı yedeği alır", tur: "Yazma", onay: false,
    async calistir() { const y = await window.api["uygulama:yedekAl"](); return hepsi([ok(`✓ Yedek alındı: ${y.dosya} (${(y.boyut / 1048576).toFixed(1)} MB)`)]); } },
  { ad: "yedek listele", grup: "Sistem", parametre: "", ornek: "yedek listele", aciklama: "Mevcut yedekler", tur: "Okuma", onay: false,
    async calistir() { const l = await window.api["uygulama:yedekler"](); return hepsi(tablo(["Dosya", "Zaman", "MB"], l.slice(0, 20).map((y) => [y.dosya.split(/[\\/]/).pop() ?? y.dosya, y.zaman, (y.boyut / 1048576).toFixed(1)]))); } },
  { ad: "kontrol", grup: "Sistem", parametre: "", ornek: "kontrol", aciklama: "Veri kontrolü: tutarsız kayıtları raporlar", tur: "Okuma", onay: false,
    async calistir() {
      const l = await window.api["uygulama:veriKontrol"]();
      return hepsi(l.map((k) => (k.adet ? uyari(`${k.seviye === "HATA" ? "✗" : "!"} ${k.baslik}: ${k.adet}`) : ok(`✓ ${k.baslik}`))));
    } },
  { ad: "gunluk", grup: "Sistem", parametre: "[--satir n]", ornek: "gunluk --satir 30", aciklama: "Uygulama günlüğünün son satırları", tur: "Okuma", onay: false, bayraklar: [{ ad: "--satir", a: "Satır sayısı", deger: ["20", "50", "100"] }],
    async calistir(a) { const g = await window.api["uygulama:gunluk"](Number(a.bayrak["--satir"]) || 30); return hepsi(g.satirlar.map(cikti)); } },
  { ad: "denetim", grup: "Sistem", parametre: "[--adet n]", ornek: "denetim --adet 20", aciklama: "Denetim izinin son kayıtları (eski ve yeni değer)", tur: "Okuma", onay: false, bayraklar: [{ ad: "--adet", a: "Kayıt sayısı", deger: ["10", "20", "50"] }],
    async calistir(a) {
      const l = await window.api["denetim:son"](Number(a.bayrak["--adet"]) || 15);
      return hepsi(tablo(["Zaman", "Kullanıcı", "Tablo", "Kayıt", "İşlem"], l.map((d) => [d.zaman, d.kullanici, d.tablo, String(d.kayit_id), d.islem])));
    } },
  { ad: "sql", grup: "Veritabanı", parametre: "<SELECT ...>", ornek: "sql SELECT COUNT(*) FROM personel", aciklama: "Salt okunur sorgu (tek ifade, en çok 200 satır gösterilir)", tur: "Okuma", onay: false,
    async calistir(a) {
      const sorgu = a.poz.join(" ").trim(); if (!sorgu) throw new Error("Kullanım: sql SELECT ...");
      const r = await window.api["db:sorgu"](sorgu, {}, 200);
      return hepsi([...tablo(r.kolonlar, r.satirlar.map((s) => s.map((h) => (h === null ? "∅" : String(h))))), ipucu(`${r.satirlar.length} satır · ${r.sureMs} ms${r.kesildi ? " · kesildi" : ""}`)]);
    } },
  { ad: "tema", grup: "Ayarlar", parametre: "<acik|koyu>", ornek: "tema koyu", aciklama: "Açık ya da koyu mod", tur: "Okuma", onay: false, bayraklar: [],
    async calistir(a) {
      const m = a.poz[0]; if (m !== "acik" && m !== "koyu") throw new Error("Kullanım: tema acik|koyu");
      temaDegistir({ mod: m }); return hepsi([ok(`✓ ${m === "koyu" ? "Koyu" : "Açık"} mod`)]);
    } },
];
KOMUTLAR.push({ ad: "yardim", grup: "Genel", parametre: "[komut]", ornek: "yardim bordro", aciklama: "Komut listesi veya bir komutun ayrıntısı", tur: "Okuma", onay: false,
  async calistir(a) {
    const q = a.poz.join(" ").toLocaleLowerCase("tr");
    if (q) {
      const l = KOMUTLAR.filter((k) => k.ad.startsWith(q) || k.ad.split(" ")[0] === q);
      if (!l.length) return hepsi([uyari(PLANLI.some((p) => p.startsWith(q)) ? "Bu komut planlı, henüz bağlı değil. Yardım > Terminal sayfasında listesi var." : `Bilinmeyen komut: ${q}`)]);
      return hepsi(l.flatMap((k) => [cikti(`${k.ad} ${k.parametre}`), ipucu(`  ${k.aciklama}  [${k.tur}${k.onay ? ", onay ister" : ""}]`), ipucu(`  örnek: ${k.ornek}`)]));
    }
    const grup = new Map<string, string[]>();
    KOMUTLAR.forEach((k) => grup.set(k.grup, [...(grup.get(k.grup) ?? []), k.ad]));
    return hepsi([ipucu("Çalışan komutlar:"), ...[...grup].map(([g, l]) => cikti(`  ${g.padEnd(14)} ${l.join(", ")}`)), ipucu(`${PLANLI.length} komut daha planlı. Ayrıntı: yardim <komut> ya da Yardım > Terminal.`)]);
  } });
KOMUTLAR.push({ ad: "temizle", grup: "Genel", parametre: "", ornek: "temizle", aciklama: "Ekranı temizler", tur: "Okuma", onay: false, async calistir() { return hepsi([]); } });

/** Planlanan (henüz bağlı olmayan) komutlar: öneride görünür, çalıştırınca "planlı" der. Tam liste: Yardım > Terminal. */
export const PLANLI: string[] = [
  "firma ekle", "sube listele", "sube ekle", "lokasyon listele", "lokasyon ekle", "lokasyon eslestir", "kisi goster",
  "donem sec", "bordro karsilastir", "bordro devir", "bordro odeme", "bordro satir-duzenle",
  "personel ise-giris", "personel isten-cikis", "personel duzenle", "personel sil",
  "izin ekle", "izin duzenle", "izin sil", "avans ekle", "avans duzenle", "avans sil",
  "puantaj ice-aktar", "puantaj kaydet", "puantaj duzenle", "mesai hesapla", "mesai onayla",
  "rapor maliyet", "rapor banka", "rapor liste", "rapor calistir", "beyanname aphb",
  "aktar excel", "aktar uygula", "aktar zirve", "icra listele", "icra goster", "icra ekle", "icra kapat",
  "bes listele", "bes oran", "bes kontrol", "cikis hesapla", "cikis kidem", "cikis ihbar", "cikis izin", "cikis sil",
  "tanim odeme listele", "tanim odeme ekle", "tanim kesinti listele", "tanim kesinti ekle", "parametre goster", "parametre gecmis",
  "multinet tarife", "multinet yukle", "multinet bakiye", "multinet rapor",
  "belge sablon listele", "belge uret", "belge ozluk", "belge sablon ekle",
  "muhasebe fis", "muhasebe maliyet", "muhasebe kapanis", "muhasebe reel",
  "finans maas", "finans banka-dosyasi", "finans odeme-ekle", "finans iban-duzelt", "finans plan", "finans odendi",
  "hukuk icra", "hukuk arabuluculuk", "hukuk vade-ekle", "hukuk getir", "hukuk sureler",
  "kullanici listele", "kullanici ekle", "rol ata", "yetki goster", "ayar goster", "ayar mod", "ayar kopya-klasoru", "kopya yayinla",
  "tatil listele", "tatil ekle", "ay kapat", "yedek geri-yukle", "sql kaydet", "python", "python aktar", "hesap netbrut", "hesap brutnet", "hesap kisi", "ucret simule",
];

KOMUTLAR.push({ ad: "donem sec", grup: "Genel", parametre: "<yyyy-aa|bugun>", ornek: "donem sec 2026-11", aciklama: "Bu oturumda dönem verilmeyen komutlar için varsayılan dönem", tur: "Okuma", onay: false,
  async calistir(a) {
    const d = a.poz[0]; if (!d) throw new Error("Kullanım: donem sec <yyyy-aa|bugun>");
    if (d === "bugun") { VARSAYILAN_DONEM = null; return hepsi([ok("✓ Varsayılan dönem: bu ay")]); }
    if (!/^\d{4}-\d{1,2}$/.test(d)) throw new Error("Dönem biçimi: 2026-12");
    VARSAYILAN_DONEM = d; return hepsi([ok(`✓ Varsayılan dönem: ${d}`)]);
  } });
KOMUTLAR.push(...ekKomutlar({ donemAl, firmaGerek, personelBul, tablo, maske }));
komutBulBagla((ad) => KOMUTLAR.find((k) => k.ad === ad));
// Bağlanan komutları planlı listeden çıkar
{
  const bagli = new Set(KOMUTLAR.map((k) => k.ad));
  for (let i = PLANLI.length - 1; i >= 0; i--) if (bagli.has(PLANLI[i]!)) PLANLI.splice(i, 1);
}

/** --firma bayrağı almayan komutlar */
export const FIRMASIZ = ["firma listele", "firma sec", "ucret parametre", "parametre goster", "parametre gecmis", "ayar goster", "kopya yayinla", "yedek geri-yukle", "donem sec", "yedek al", "yedek listele", "kontrol", "gunluk", "denetim", "sql", "tema", "yardim", "temizle", "kisi goster", "tanim odeme listele", "tanim kesinti listele", "multinet tarife"];

export async function komutCalistir(girdi: string, o: Ortam): Promise<Cikti> {
  const parcalar = ayristir(girdi.trim());
  if (!parcalar.length) return hepsi([]);
  const dusuk = parcalar.map((p) => p.toLocaleLowerCase("tr"));
  // En uzun eşleşen komut adı (iki, sonra tek sözcük)
  for (const n of [3, 2, 1]) {
    const ad = dusuk.slice(0, n).join(" ");
    const k = KOMUTLAR.find((x) => x.ad === ad);
    if (k) {
      const kalan = k.ad === "sql" ? [parcalar.slice(1).join(" ")] : parcalar.slice(n);
      const arg = argAl(kalan);
      let ort = o;
      const fk = arg.bayrak["--firma"];
      if (typeof fk === "string" && FIRMASIZ.indexOf(k.ad) < 0) {
        const q = fk.toLocaleLowerCase("tr");
        const f = o.firmalar.find((x) => x.kod.toLocaleLowerCase("tr") === q)
          ?? (o.firmalar.filter((x) => x.unvan.toLocaleLowerCase("tr") === q).length === 1 ? o.firmalar.find((x) => x.unvan.toLocaleLowerCase("tr") === q) : undefined)
          ?? (o.firmalar.filter((x) => x.unvan.toLocaleLowerCase("tr").includes(q)).length === 1 ? o.firmalar.find((x) => x.unvan.toLocaleLowerCase("tr").includes(q)) : undefined);
        if (!f) return hepsi([uyari(`✗ Firma bulunamadı veya birden fazla eşleşti: ${fk}. Kod ya da ünvanın ayırt edici kısmını yazın (firma listele).`)]);
        ort = { ...o, firma: f };
      }
      const pdfIste = kalan.includes("--termoutfile");
      const pdfSecenek = { dikey: kalan.includes("dikey"), acik: kalan.includes("light") || kalan.includes("acik") || (!kalan.includes("dark") && !document.documentElement.classList.contains("dark")) };
      delete arg.bayrak["--termoutfile"];
      arg.poz = arg.poz.filter((p) => !["dikey", "yatay", "light", "acik", "dark", "koyu"].includes(p));
      try {
        const sonuc = await k.calistir(arg, ort);
        if (pdfIste && k.tur !== "Yazma") {
          const yol = await window.api["terminal:pdf"](girdi.trim(), [{ t: "komut", m: girdi.trim() }, ...sonuc.satirlar], pdfSecenek);
          if (yol) sonuc.satirlar.push({ t: "ok", m: `✓ Terminal PDF: ${yol}` });
        } else if (pdfIste) sonuc.satirlar.push({ t: "uyari", m: "! --termoutfile yazma komutlarında kullanılmaz." });
        return sonuc;
      } catch (e) { return hepsi([uyari(`✗ ${e instanceof Error ? e.message : String(e)}`)]); }
    }
  }
  const ad2 = dusuk.slice(0, 2).join(" ");
  if (PLANLI.some((p) => p === ad2 || p === dusuk[0])) return hepsi([uyari(`'${ad2}' planlı bir komut, henüz bağlı değil. Çalışan komutlar için: yardim`)]);
  return hepsi([uyari(`Bilinmeyen komut: ${girdi}. 'yardim' yazın.`)]);
}
void DONEM_BAYRAK;
